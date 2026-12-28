/* Core Three.js engine tuned for crisp quality on laptop integrated GPUs.
   - HalfFloat HDR EffectComposer + half-res UnrealBloomPass + IGN-dithered god rays + FXAA
   - Preset-driven color grading & anti-banding dither
   - Initializes max anisotropy and KTX2 GPU-compressed texture support */
import { THREE } from './three-global.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { AtmosphereSystem } from './atmosphere.js';
import { disposeObject } from './model-loader.js';

export const QUALITY_TIERS = ['low', 'medium', 'high'];

export class GameEngine {
  constructor(container) {
    KargilGraphics.heightFog();

    this.container = container;
    this.quality = 'high';
    this.fps = 60;
    this._fpsAccum = 0;
    this._fpsFrames = 0;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.68;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    // Initialize max anisotropy (capped iGPU-friendly at 8x) & KTX2loader
    KargilGraphics.initRenderer(this.renderer);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.12, 1800);

    this.worldGroup = new THREE.Group();
    this.worldGroup.name = 'chapter-world';
    this.scene.add(this.worldGroup);

    this.atmosphere = new AtmosphereSystem(this.renderer, this.scene);

    // Laptop-iGPU-optimized HDR post-processing pipeline:
    // HalfFloat RT (preserves HDR > 1.0 for bloom/rays) + half-res Bloom + dithered 16-tap rays + FXAA
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this._composerRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.composer = new EffectComposer(this.renderer, this._composerRT);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    // Half-resolution bloom (4x cheaper fill-rate on integrated GPUs with identical soft glow!)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, w >> 1), Math.max(1, h >> 1)),
      0.28,
      0.42,
      1.25
    );
    this.composer.addPass(this.bloomPass);

    this.gradePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        sunUv: { value: new THREE.Vector2(0.5, 0.5) },
        rays: { value: 0 },
        uSunRayColor: { value: new THREE.Color(1.0, 0.85, 0.65) },
        uShadowTint: { value: new THREE.Color(0.92, 0.96, 1.05) },
        uHighlightTint: { value: new THREE.Color(1.06, 1.0, 0.92) },
        uContrast: { value: 1.04 },
        uSaturation: { value: 1.06 },
        uVignette: { value: 0.34 },
        uTime: { value: 0 },
        uNvgStrength: { value: 0 },
        uNvgGlare: { value: 0 },
      },
      vertexShader:
        'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform sampler2D tDiffuse;
        uniform vec2 sunUv;
        uniform float rays, uContrast, uSaturation, uVignette, uTime, uNvgStrength, uNvgGlare;
        uniform vec3 uSunRayColor, uShadowTint, uHighlightTint;
        varying vec2 v;
        float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715))));}
        vec3 hi(vec2 p){
          vec2 cp = clamp(p, 0.001, 0.999);
          return min(max(texture2D(tDiffuse, cp).rgb - 1.1, 0.0), vec3(3.5));
        }
        void main(){
          vec3 c = texture2D(tDiffuse, v).rgb;
          // 16 IGN-dithered radial god-ray taps (smoother & 43% cheaper than 28 un-dithered taps)
          if(rays > 0.005){
            vec2 dir = (sunUv - v) / 16.0;
            float j = ign(gl_FragCoord.xy + fract(uTime) * 13.7);
            vec2 p = v + dir * j;
            vec3 r = vec3(0.0);
            float w = 1.0;
            for(int i = 0; i < 16; i++){
              p += dir;
              r += hi(p) * w;
              w *= 0.91;
            }
            float falloff = 1.0 - smoothstep(0.0, 1.15, length(sunUv - v));
            c += r * uSunRayColor * rays * (0.022 + 0.018 * falloff);
          }
          // Soft preset-driven split tone + contrast + saturation
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c *= mix(uShadowTint, uHighlightTint, smoothstep(0.0, 0.95, l));
          c = max(vec3(0.0), mix(vec3(l), c, uSaturation));
          c = max(vec3(0.0), (c - 0.18) * uContrast + 0.18);
          // Tactical P22/P43 phosphor Night Vision Goggle mode (zero cost when uNvgStrength == 0!)
          if(uNvgStrength > 0.005){
            float nvL = dot(c, vec3(0.24, 0.66, 0.10));
            // Intensifier curve lifts deep shadows cleanly while letting bright flares/searchlights bloom!
            float boosted = pow(max(nvL * (1.85 + uNvgGlare * 1.4), 0.0), 0.62);
            float nGrain = (ign(gl_FragCoord.xy + vec2(fract(uTime * 19.3) * 131.0, fract(uTime * 7.1) * 97.0)) - 0.5) * 0.14;
            float scan = 0.95 + 0.05 * sin(gl_FragCoord.y * 1.75);
            float gVal = max(0.0, (boosted + nGrain * 0.45) * scan);
            vec3 nvgCol = mix(vec3(0.03, 0.18, 0.06), vec3(0.32, 1.08, 0.44), min(1.0, gVal));
            nvgCol += vec3(0.55, 0.85, 0.62) * max(0.0, gVal - 0.85) * 1.45;
            c = mix(c, nvgCol, uNvgStrength);
          }
          // Subtle cinematic vignette
          vec2 vc = v - 0.5;
          c *= 1.0 - uVignette * dot(vc, vc);
          // Anti-banding dither (eliminates 8-bit sky gradients)
          c += (ign(gl_FragCoord.xy) - 0.5) * 0.003;
          gl_FragColor = vec4(max(vec3(0.0), c), 1.0);
        }`,
    });
    this.composer.addPass(this.gradePass);
    this.composer.addPass(new OutputPass());

    // Restore crisp antialiasing on High tier (EffectComposer disables native MSAA!)
    this.fxaaPass = new ShaderPass(FXAAShader);
    this.composer.addPass(this.fxaaPass);

    this._sunProj = new THREE.Vector3();
    this._camFwd = new THREE.Vector3();

    // Dynamic Resolution Scaling (DRS) for smooth laptop integrated GPU frame pacing
    this.drsEnabled = true;
    this.drsScale = 1.0;
    this._drsLowTimer = 0;
    this._drsHighTimer = 0;
    this._frameMs = 16.6;
    this.nvgStrength = 0;
    this.nvgGlare = 0;
    this.showPerfOverlay = false;
    this._perfEl = null;
    this._perfTimer = 0;
    this._onPerfKey = (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        this.togglePerfOverlay();
      }
    };
    window.addEventListener('keydown', this._onPerfKey);

    this.applyQuality('high');

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this.resize();
  }

  togglePerfOverlay() {
    this.showPerfOverlay = !this.showPerfOverlay;
    if (this.showPerfOverlay && !this._perfEl) {
      const el = document.createElement('div');
      el.id = 'kargil-perf-overlay';
      el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9999;padding:6px 10px;background:rgba(10,14,20,0.78);color:#b8f0c8;font:11px/1.4 monospace;border:1px solid rgba(184,240,200,0.28);border-radius:4px;pointer-events:none;white-space:pre;';
      document.body.appendChild(el);
      this._perfEl = el;
    }
    if (this._perfEl) this._perfEl.style.display = this.showPerfOverlay ? 'block' : 'none';
  }

  /* Pull camera.far tightly to fog visibility ceiling (99.4% fogged = invisible!). */
  syncFarPlaneToFog(fogDensity = 0.005) {
    const fogFar = Math.min(1800, Math.max(240, -Math.log(0.006) / Math.max(0.0005, fogDensity * 0.24)));
    if (Math.abs(this.camera.far - fogFar) > 10) {
      this.camera.far = fogFar;
      this.camera.updateProjectionMatrix();
    }
  }

  /* Pre-compile all visible scene shaders on chapter load to eliminate first-shot stutter! */
  warmup() {
    try {
      this.renderer.compile(this.scene, this.camera);
    } catch {}
  }

  _baseDpr() {
    return this.quality === 'low'
      ? 1
      : this.quality === 'medium'
      ? Math.min(window.devicePixelRatio || 1, 1.25)
      : Math.min(window.devicePixelRatio || 1, 1.5);
  }

  applyQuality(tier) {
    if (!QUALITY_TIERS.includes(tier)) return this.quality;
    this.quality = tier;
    this.drsScale = 1.0;
    this._drsLowTimer = 0;
    this._drsHighTimer = 0;
    this.renderer.setPixelRatio(this._baseDpr() * this.drsScale);
    const shadowsOn = tier !== 'low';
    if (this.renderer.shadowMap.enabled !== shadowsOn) {
      this.renderer.shadowMap.enabled = shadowsOn;
      this.scene.traverse((o) => {
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => (m.needsUpdate = true));
          else o.material.needsUpdate = true;
        }
      });
    }
    this.resize();
    return this.quality;
  }

  cycleQuality() {
    const idx = (QUALITY_TIERS.indexOf(this.quality) + 1) % QUALITY_TIERS.length;
    return this.applyQuality(QUALITY_TIERS[idx]);
  }

  resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const dpr = this.renderer.getPixelRatio();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(Math.max(1, (w * dpr) >> 1), Math.max(1, (h * dpr) >> 1));
    this.fxaaPass.material.uniforms.resolution.value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
  }

  clearWorld() {
    while (this.worldGroup.children.length > 0) {
      const child = this.worldGroup.children.pop();
      disposeObject(child);
    }
    this.atmosphere.clear();
  }

  render(dt, occludedCount = 0) {
    KargilGraphics.time.value += dt;
    this._frameMs = this._frameMs * 0.9 + dt * 1000 * 0.1;
    this._fpsAccum += dt;
    this._fpsFrames += 1;
    if (this._fpsAccum >= 0.4) {
      this.fps = Math.round(this._fpsFrames / this._fpsAccum);
      this._fpsAccum = 0;
      this._fpsFrames = 0;
    }

    // Gentle Dynamic Resolution Scaling on High tier for laptop iGPU stability
    if (this.drsEnabled && this.quality === 'high') {
      if (this.fps > 0 && this.fps < 48) {
        this._drsLowTimer += dt;
        this._drsHighTimer = 0;
        if (this._drsLowTimer > 1.5 && this.drsScale > 0.85) {
          this.drsScale = Math.max(0.85, Math.round((this.drsScale - 0.15) * 100) / 100);
          this._drsLowTimer = 0;
          this.renderer.setPixelRatio(Math.max(0.75, this._baseDpr() * this.drsScale));
          this.resize();
        }
      } else if (this.fps > 58) {
        this._drsHighTimer += dt;
        this._drsLowTimer = 0;
        if (this._drsHighTimer > 3.0 && this.drsScale < 1.0) {
          this.drsScale = Math.min(1.0, Math.round((this.drsScale + 0.15) * 100) / 100);
          this._drsHighTimer = 0;
          this.renderer.setPixelRatio(Math.max(0.75, this._baseDpr() * this.drsScale));
          this.resize();
        }
      }
    }

    this.atmosphere.update(dt);

    if (this.quality === 'high') {
      this.camera.updateMatrixWorld();
      this._sunProj
        .copy(this.camera.position)
        .addScaledVector(this.atmosphere.sunDir, 500)
        .project(this.camera);
      const gu = this.gradePass.uniforms;
      gu.sunUv.value.set(this._sunProj.x * 0.5 + 0.5, this._sunProj.y * 0.5 + 0.5);
      const forwardDot = this.camera.getWorldDirection(this._camFwd).dot(this.atmosphere.sunDir);
      const rayGate = this.atmosphere.sunRaysStrength ?? 1.0;
      gu.rays.value = Math.max(0, forwardDot) * rayGate;
      gu.uTime.value = KargilGraphics.time.value;
      gu.uNvgStrength.value = this.nvgStrength || 0;
      gu.uNvgGlare.value = this.nvgGlare || 0;

      const grade = this.atmosphere.activeGrade;
      if (grade) {
        gu.uShadowTint.value.setHex(grade.shadowTint);
        gu.uHighlightTint.value.setHex(grade.highlightTint);
        gu.uContrast.value = grade.contrast;
        gu.uSaturation.value = grade.saturation;
        gu.uVignette.value = grade.vignette;
      }
      gu.uSunRayColor.value.copy(this.atmosphere.sunRayColor);
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.showPerfOverlay && this._perfEl) {
      this._perfTimer += dt;
      if (this._perfTimer >= 0.25) {
        this._perfTimer = 0;
        const ri = this.renderer.info;
        this._perfEl.textContent =
          `FPS: ${this.fps} (${this._frameMs.toFixed(1)} ms)  DRS: ${(this.drsScale * 100).toFixed(0)}%\n` +
          `Calls: ${ri.render.calls}  Tris: ${ri.render.triangles}\n` +
          `Geoms: ${ri.memory.geometries}  Tex: ${ri.memory.textures}  Prog: ${ri.programs?.length ?? 0}\n` +
          `Occluded: ${occludedCount}  Far: ${Math.round(this.camera.far)}m`;
      }
    }
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onPerfKey);
    if (this._perfEl?.parentNode) this._perfEl.parentNode.removeChild(this._perfEl);
    this.clearWorld();
    this.atmosphere.dispose();
    this.composer.dispose();
    this._composerRT.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
