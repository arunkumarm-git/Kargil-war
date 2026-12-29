/* Sun shafts rendered at quarter resolution. The colour grade adds the result with one
   filtered texture read, instead of taking 16 samples for every full-resolution pixel. */
import { THREE } from './three-global.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const SCALE = 0.25;

export class SunRaysPass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        sunUv: { value: new THREE.Vector2(0.5, 0.5) },
      },
      vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `uniform sampler2D tDiffuse;
        uniform vec2 sunUv;
        varying vec2 v;
        vec3 hi(vec2 p){
          return min(max(texture2D(tDiffuse, clamp(p, 0.001, 0.999)).rgb - 1.1, 0.0), vec3(3.5));
        }
        void main(){
          vec2 dir = (sunUv - v) / 20.0;
          vec2 p = v;
          vec3 r = vec3(0.0);
          float w = 0.8;
          for(int i = 0; i < 20; i++){
            p += dir;
            r += hi(p) * w;
            w *= 0.93;
          }
          float falloff = 1.0 - smoothstep(0.0, 1.15, length(sunUv - v));
          gl_FragColor = vec4(r * (0.022 + 0.018 * falloff), 1.0);
        }`,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setSize(w, h) {
    this.target.setSize(Math.max(1, Math.round(w * SCALE)), Math.max(1, Math.round(h * SCALE)));
  }

  render(renderer, writeBuffer, readBuffer) {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}
