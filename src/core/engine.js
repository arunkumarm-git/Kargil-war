/* Renderer, camera and frame pacing. What happens to the picture after the 3D scene is in post-fx.js. */
import { THREE } from './three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { PostFx } from './post-fx.js';
import { FrameGovernor } from './frame-governor.js';
import { AtmosphereSystem } from './atmosphere.js';
import { AIR } from './sky.js';
import { Flashes } from './flashes.js';
import { Particles } from './particles.js';
import { disposeObject } from './model-loader.js';

/* pixels: the most the 3D scene is drawn at (menus and text stay at screen resolution).
   floor: how small a share of that is allowed when the machine misses frames. */
const TIERS = {
  low: { pixels: 0.8e6, floor: 0.7, full: false, shadows: false },
  medium: { pixels: 1.35e6, floor: 0.62, full: false, shadows: true },
  high: { pixels: 2.4e6, floor: 0.55, full: true, shadows: true },
};
export const QUALITY_TIERS = Object.keys(TIERS);

export class GameEngine {
  constructor(container) {
    KargilGraphics.patchMaterials();

    this.container = container;
    this.quality = 'high';
    this.fps = 60;

    // The scene is drawn into the pipeline's own buffer, so the canvas needs no depth or smoothing
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.NoToneMapping; // PostFx applies toneMappingExposure and the film curve
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap; // Its filter is replaced in sunlight.js
    this.container.appendChild(this.renderer.domElement);
    KargilGraphics.initRenderer(this.renderer);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.12, 1800);

    this.worldGroup = new THREE.Group();
    this.worldGroup.name = 'chapter-world';
    this.scene.add(this.worldGroup);

    this.flashes = new Flashes(this.scene);
    this.particles = new Particles(this.scene, this.camera, this.flashes);
    this.atmosphere = new AtmosphereSystem(this.renderer, this.scene);
    this.post = new PostFx(this.renderer);
    this.governor = new FrameGovernor(this.renderer.getContext());
    this.drsEnabled = true;

    this.nvgStrength = 0;
    this.nvgGlare = 0;
    this.body = new THREE.Vector4(); // Low health, fresh hit, suppression, shock wave: each 0 to 1
    this.focus = 0; // Metres to the subject of a cutscene shot; what lies far behind it blurs. 0: all sharp
    this._soft = 0;
    this._view = { warm: false };
    this._size = new THREE.Vector2();
    this._lastRender = 0;

    this._perfEl = null;
    this._perfTimer = 0;
    this._onPerfKey = (e) => {
      if (e.code !== 'F3') return;
      e.preventDefault();
      this.togglePerfOverlay();
    };
    window.addEventListener('keydown', this._onPerfKey);
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this.applyQuality('high');
  }

  get drsScale() {
    return this.post.scale;
  }

  togglePerfOverlay() {
    if (this._perfEl) {
      this._perfEl.remove();
      this._perfEl = null;
      return;
    }
    this._perfEl = document.createElement('div');
    this._perfEl.id = 'perf-overlay';
    document.body.appendChild(this._perfEl);
  }

  /* Compiles every shader in the scene and uploads its textures, hidden objects included, so the first
     shot, blast or snowfall does not stall. Call it behind a loading screen.
     wanted: false once the scene is being replaced, as when a chapter starts while the menu is still loading. */
  async warmup(wanted = () => true) {
    const { renderer, scene, camera, post } = this;
    try {
      renderer.setRenderTarget(post.scene); // Shaders are built for the target they draw into
      const materials = [...renderer.compile(scene, camera)];
      renderer.setRenderTarget(null);
      // Not compileAsync, which throws and never finishes if a material is disposed of while it waits
      const compiling = (m) => renderer.properties.get(m).currentProgram?.isReady() === false;
      const limit = performance.now() + 30000;
      while (wanted() && materials.some(compiling) && performance.now() < limit) await new Promise((resume) => setTimeout(resume, 10));
    } catch (err) {
      console.warn('Shader warm-up:', err?.message || err);
    }
    if (!wanted()) return;

    // Drivers finish their work on first use, so everything is drawn once, very small
    const before = [];
    const reveal = (object, shown) => {
      before.push([object, object.visible, object.frustumCulled]);
      shown = shown && object.visible;
      object.visible = object.isLight ? shown : true; // The number of lights is part of every shader
      object.frustumCulled = false;
      for (const child of object.children) reveal(child, shown);
    };
    const scale = post.scale;
    reveal(scene, true);
    post.setScale(0.05);
    this._view.warm = true;
    try {
      post.render(scene, camera, this._updateView(0));
    } finally {
      this._view.warm = false;
      post.setScale(scale);
      for (const [object, visible, culled] of before) {
        object.visible = visible;
        object.frustumCulled = culled;
      }
    }
    this.governor.rest();
  }

  applyQuality(tier) {
    if (!TIERS[tier]) return this.quality;
    this.quality = tier;
    const { shadows } = TIERS[tier];
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.scene.traverse((o) => {
        for (const m of [o.material].flat()) if (m) m.needsUpdate = true;
      });
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.post.occlusion = true;
    this.governor.reset(TIERS[tier].floor);
    this.resize();
    return this.quality;
  }

  cycleQuality() {
    return this.applyQuality(QUALITY_TIERS[(QUALITY_TIERS.indexOf(this.quality) + 1) % QUALITY_TIERS.length]);
  }

  resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    const { x, y } = this.renderer.getDrawingBufferSize(this._size);
    const { pixels, full } = TIERS[this.quality];
    const share = Math.min(1, Math.sqrt(pixels / (x * y)));
    this.post.setSize(x * share, y * share, full);
    this.governor.rest(0.5);
  }

  clearWorld() {
    while (this.worldGroup.children.length > 0) disposeObject(this.worldGroup.children.pop());
    this.atmosphere.clear();
    this.flashes.clear();
    this.particles.clear();
    this.particles.configure();
    KargilGraphics.clearLand();
  }

  _updateView(dt) {
    const { atmosphere, _view: view } = this;
    if (this.focus > 0) view.focus = this.focus;
    this._soft += ((this.focus > 0 ? 1 : 0) - this._soft) * Math.min(1, dt * 6);
    view.soft = this._soft;
    view.exposure = this.renderer.toneMappingExposure;
    view.grade = atmosphere.activeGrade;
    view.sunDir = atmosphere.sunDir;
    view.shaftColor = atmosphere.sunRayColor;
    view.shaftStrength = atmosphere.sunRaysStrength;
    view.night = this.nvgStrength;
    view.glare = this.nvgGlare;
    view.body = this.body;
    return view;
  }

  /* worldDt: time for smoke and debris, which slow down with the rest in slow motion. 0 while paused. */
  render(dt, occludedCount = 0, worldDt = dt) {
    AIR.uTime.value += dt;
    const now = performance.now();
    const ms = now - this._lastRender;
    this._lastRender = now;

    const { atmosphere, particles } = this;
    this.camera.updateMatrixWorld(); // Particles are sorted by their distance from where it is now
    atmosphere.update(dt);
    particles.windX = atmosphere.currentWindX;
    particles.windZ = atmosphere.currentWindZ;
    if (worldDt > 0) particles.update(worldDt);
    this.flashes.update(dt);

    const { governor, post } = this;
    governor.update(ms);
    this.fps = Math.round(1000 / governor.frameMs);
    if (this.drsEnabled) {
      if (Math.abs(governor.scale - post.scale) > 0.005) post.setScale(governor.scale);
      if (governor.struggling) post.occlusion = false;
    } else if (post.scale !== 1) {
      post.setScale(1);
    }

    AIR.uPixels.value = post.usedHeight;
    governor.begin();
    post.render(this.scene, this.camera, this._updateView(dt));
    governor.end();

    this._perfTimer += dt;
    if (this._perfEl && this._perfTimer >= 0.25) {
      this._perfTimer = 0;
      const { memory, programs } = this.renderer.info;
      this._perfEl.textContent =
        `${this.fps} fps  ${governor.frameMs.toFixed(1)} ms  gpu ${governor.gpuMs ? `${governor.gpuMs.toFixed(1)} ms` : 'n/a'}\n` +
        `${post.usedWidth}x${post.usedHeight} (${Math.round(post.scale * 100)}%)  ${this.quality}${post.full && !post.occlusion ? ', no occlusion' : ''}\n` +
        `calls ${post.sceneCalls}  tris ${Math.round(post.sceneTriangles / 1000)}k  culled ${occludedCount}\n` +
        `geo ${memory.geometries}  tex ${memory.textures}  prog ${programs?.length ?? 0}  far ${Math.round(this.camera.far)} m`;
    }
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onPerfKey);
    this._perfEl?.remove();
    this.clearWorld();
    this.atmosphere.dispose();
    this.governor.dispose();
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
