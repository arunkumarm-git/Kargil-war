/* Core Three.js engine with quality tiers (low | medium | high) and proper cleanup. */
import { THREE } from './three-global.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { AtmosphereSystem } from './atmosphere.js';
import { disposeObject } from './model-loader.js';

export const QUALITY_TIERS = ['low', 'medium', 'high'];

export class GameEngine {
  constructor(container) {
    KargilGraphics.heightFog();

    this.container = container;
    this.quality = 'medium';
    this.fps = 60;
    this._fpsAccum = 0;
    this._fpsFrames = 0;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.6;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.12, 1800);

    this.worldGroup = new THREE.Group();
    this.worldGroup.name = 'chapter-world';
    this.scene.add(this.worldGroup);

    this.atmosphere = new AtmosphereSystem(this.renderer, this.scene);

    // High-tier cinematic post-processing stack (matches scene.html)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.32,
      0.4,
      1.35
    );
    this.composer.addPass(this.bloomPass);
    this.gradePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        sunUv: { value: new THREE.Vector2(0.5, 0.5) },
        rays: { value: 0 },
      },
      vertexShader:
        'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform sampler2D tDiffuse;uniform vec2 sunUv;uniform float rays;varying vec2 v;
        vec3 hi(vec2 p){return min(max(texture2D(tDiffuse,p).rgb-1.15,0.),vec3(4.));}
        void main(){
          vec3 c=texture2D(tDiffuse,v).rgb;
          vec2 p=v,d=(sunUv-v)/28.;vec3 r=vec3(0);float w=1.;
          for(int i=0;i<28;i++){p+=d;r+=hi(p)*w;w*=.94;}
          c+=r*rays*.022;
          float l=dot(c,vec3(.21,.72,.07));
          c*=mix(vec3(.9,.96,1.06),vec3(1.07,1.,.93),smoothstep(0.,1.,l));
          c*=1.-.38*dot(v-.5,v-.5);
          gl_FragColor=vec4(c,1.);
        }`,
    });
    this.composer.addPass(this.gradePass);
    this.composer.addPass(new OutputPass());

    this._sunProj = new THREE.Vector3();
    this._camFwd = new THREE.Vector3();

    this.applyQuality('medium');

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this.resize();
  }

  applyQuality(tier) {
    if (!QUALITY_TIERS.includes(tier)) return this.quality;
    this.quality = tier;
    const dpr =
      tier === 'low' ? 1 : tier === 'medium' ? Math.min(window.devicePixelRatio || 1, 1.5) : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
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
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  }

  clearWorld() {
    while (this.worldGroup.children.length > 0) {
      const child = this.worldGroup.children.pop();
      disposeObject(child);
    }
    this.atmosphere.clear();
  }

  render(dt) {
    KargilGraphics.time.value += dt;
    this._fpsAccum += dt;
    this._fpsFrames += 1;
    if (this._fpsAccum >= 0.4) {
      this.fps = Math.round(this._fpsFrames / this._fpsAccum);
      this._fpsAccum = 0;
      this._fpsFrames = 0;
    }

    this.atmosphere.update(dt);

    if (this.quality === 'high') {
      this.camera.updateMatrixWorld();
      this._sunProj
        .copy(this.camera.position)
        .addScaledVector(this.atmosphere.sunDir, 500)
        .project(this.camera);
      this.gradePass.uniforms.sunUv.value.set(
        this._sunProj.x * 0.5 + 0.5,
        this._sunProj.y * 0.5 + 0.5
      );
      this.gradePass.uniforms.rays.value = Math.max(
        0,
        this.camera.getWorldDirection(this._camFwd).dot(this.atmosphere.sunDir)
      );
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this.clearWorld();
    this.atmosphere.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
