/* The sky, the air and the light they give. One small set of colours drives the sky, the haze that far things
   fade into, skylight on every surface, reflections and weather, so they always belong together. */
import { THREE } from './three-global.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const colour = () => ({ value: new THREE.Color(0, 0, 0) });

/* Live values. Every material in the game reads these same objects; see bindAir. */
export const AIR = {
  uZenith: colour(),
  uHorizon: colour(), // Away from the sun
  uGlow: colour(), // Horizon under the sun
  uHalo: colour(), // Extra light around the sun
  uValley: colour(), // Haze lying in the low ground
  uSunLight: colour(), // What reaches a surface facing the sun
  uSkyLight: colour(), // How bright skylight makes a white, level surface
  uSunDir: { value: new THREE.Vector3(0.4, 0.3, -0.87).normalize() },
  uSunSide: { value: new THREE.Vector2(0.42, -0.91) }, // The sun's compass direction
  uHaze: { value: new THREE.Vector3(0, 0.06, 0.003) }, // Height it lies at, how fast it thins above that, density
  uTime: { value: 0 },
  uPixels: { value: 900 }, // Height of the drawn picture, for things sized in pixels
};

export function bindAir(shader) {
  if (shader?.uniforms) Object.assign(shader.uniforms, AIR);
}

export const SKY_GLSL = `
  uniform vec3 uZenith, uHorizon, uGlow, uHalo, uValley, uSunDir;
  uniform vec2 uSunSide;
  uniform vec3 uHaze;
  vec3 skyRim(vec3 d) {
    float around = 0.5 + 0.5 * dot(d.xz, uSunSide) / max(length(d.xz), 0.001);
    return mix(uHorizon, uGlow, around * around);
  }
  vec3 skyHalo(vec3 d) {
    float s = max(dot(d, uSunDir), 0.0);
    s *= s; s *= s; s *= s;
    float tight = s * s;
    tight *= tight;
    return uHalo * (0.3 * s + 0.7 * tight * tight);
  }
  vec3 skyColor(vec3 d) {
    return mix(skyRim(d), uZenith, 1.0 - exp(-max(d.y, 0.0) * 3.4)) + skyHalo(d);
  }
  /* Haze thins with height. Near things stay clear; far ones fade into the sky behind them. */
  vec3 throughAir(vec3 rgb, vec3 world) {
    vec3 ray = world - cameraPosition;
    float len = length(ray);
    vec3 d = ray / max(len, 0.0001);
    float y0 = max(cameraPosition.y - uHaze.x, -8.0);
    float y1 = max(world.y - uHaze.x, -8.0);
    float rise = uHaze.y * (y1 - y0);
    float low = abs(rise) > 0.0025 ? (exp(-uHaze.y * y0) - exp(-uHaze.y * y1)) / rise : exp(-uHaze.y * 0.5 * (y0 + y1));
    low = min(low, 2.2);
    float depth = len * len / (len + 60.0) * uHaze.z * (0.24 + 1.52 * low);
    vec3 clear = exp(-depth * vec3(0.9, 1.0, 1.12));
    float valley = min(low * 0.62, 0.92);
    vec3 air = mix(skyRim(d), uValley, valley) + skyHalo(d) * (1.0 - 0.45 * valley);
    return rgb * clear + air * (1.0 - clear);
  }
`;

/* Replaces three.js's fog in every built-in material. */
export function patchFog() {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n  varying vec3 vFogW;\n#endif';
  C.fog_vertex = `#ifdef USE_FOG
    vec3 kEye = mvPosition.xyz - viewMatrix[3].xyz; // View space back to world space
    vFogW = vec3(dot(kEye, viewMatrix[0].xyz), dot(kEye, viewMatrix[1].xyz), dot(kEye, viewMatrix[2].xyz));
  #endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG\n  varying vec3 vFogW;\n  ${SKY_GLSL}\n#endif`;
  C.fog_fragment = '#ifdef USE_FOG\n  gl_FragColor.rgb = throughAir(gl_FragColor.rgb, vFogW);\n#endif';
  // Skylight comes from the light probe below. The environment map only adds reflections.
  C.lights_fragment_maps = C.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', '');
}

const lerp = THREE.MathUtils.lerp;

/* skyColor above, in JavaScript. look: { zenith, horizon, glow, halo } as linear [r, g, b]. */
export function skyRadiance(look, sunDir, d, out) {
  const flat = Math.max(Math.hypot(d.x, d.z), 0.001) * Math.max(Math.hypot(sunDir.x, sunDir.z), 0.001);
  const around = (0.5 + (0.5 * (d.x * sunDir.x + d.z * sunDir.z)) / flat) ** 2;
  const up = 1 - Math.exp(-Math.max(d.y, 0) * 3.4);
  const s = Math.max(d.dot(sunDir), 0) ** 8;
  const halo = 0.3 * s + 0.7 * s ** 8;
  const at = (i) => lerp(lerp(look.horizon[i], look.glow[i], around), look.zenith[i], up) + look.halo[i] * halo;
  return out.set(at(0), at(1), at(2));
}

/* Skylight as nine spherical-harmonic terms, with the ground's own bounce coming from below.
   Returns probe: nine [r, g, b]; up: what a white, level surface looks like in it; bounce: the lit ground. */
export function projectSky(look, sunDir, ground = [0.27, 0.24, 0.2]) {
  const N = 600;
  const dir = new THREE.Vector3();
  const radiance = new THREE.Vector3();
  const basis = new Array(9).fill(0);
  const probe = Array.from({ length: 9 }, () => [0, 0, 0]);
  const up = [0, 0, 0];
  const eachDirection = (from, to, visit) => {
    for (let i = from; i < to; i++) {
      const y = 1 - ((i + 0.5) * 2) / N;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.399963;
      visit(dir.set(Math.cos(a) * r, y, Math.sin(a) * r));
    }
  };
  const add = () => {
    THREE.SphericalHarmonics3.getBasisAt(dir, basis);
    probe.forEach((c, j) => {
      const w = (basis[j] * 4 * Math.PI) / N;
      c[0] += radiance.x * w;
      c[1] += radiance.y * w;
      c[2] += radiance.z * w;
    });
  };
  eachDirection(0, N / 2, () => {
    skyRadiance(look, sunDir, dir, radiance);
    [radiance.x, radiance.y, radiance.z].forEach((c, i) => (up[i] += (c * dir.y * 4) / N));
    add();
  });
  const sunlit = (Math.max(sunDir.y, 0) * 0.8) / Math.PI;
  const bounce = ground.map((g, i) => g * (up[i] + look.sun[i] * sunlit));
  eachDirection(N / 2, N, () => {
    radiance.fromArray(bounce);
    add();
  });
  return { probe, up, bounce };
}

/* Centred on the camera, at the far plane. */
const DOME_VERTEX = `varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position.z = gl_Position.w * 0.99999;
  }`;

/* disc: { size: degrees across, moon: true for a marked grey face } */
export function createDome(noise, { size = 1.1, moon = false } = {}) {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(10, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      defines: moon ? { MOON: 1 } : {},
      uniforms: {
        ...AIR,
        uDisc: { value: new THREE.Color(0, 0, 0) },
        uEdge: { value: Math.cos(THREE.MathUtils.degToRad(size / 2)) },
        uStars: { value: 0 },
        uNoise: { value: noise },
      },
      vertexShader: DOME_VERTEX,
      fragmentShader: `${SKY_GLSL}
        uniform vec3 uDisc;
        uniform float uEdge, uStars;
        uniform sampler2D uNoise;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = skyColor(d);
          c = mix(c, uValley, (1.0 - smoothstep(-0.25, 0.0, d.y)) * 0.7);
          if (uStars > 0.01 && d.y > 0.0) { // The Milky Way
            float off = dot(d, vec3(0.62, 0.42, 0.66));
            float dust = textureLod(uNoise, vec2(atan(d.z, d.x) * 0.4774648, off * 1.3), 0.0).r;
            c += vec3(0.50, 0.60, 0.85) * exp(-off * off * 26.0) * smoothstep(0.25, 0.95, dust) * smoothstep(0.0, 0.35, d.y) * uStars * 0.030;
          }
          float turn = dot(d, uSunDir);
          float wide = fwidth(turn) + 0.0000004;
          float disc = smoothstep(uEdge - wide, uEdge + wide, turn);
          #ifdef MOON
            if (disc > 0.0) {
              vec3 side = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0)));
              vec2 face = vec2(dot(d, side), dot(d, cross(side, uSunDir))) / sqrt(max(1.0 - uEdge * uEdge, 0.0000001));
              disc *= mix(0.55, 1.0, smoothstep(0.25, 0.7, texture2D(uNoise, face * 0.16 + 0.3).r));
            }
          #endif
          gl_FragColor = vec4(c + uDisc * disc, 1.0);
        }`,
    })
  );
  dome.frustumCulled = false;
  dome.renderOrder = 10; // Last of the solid objects, so sky hidden by ridges costs nothing
  return dome;
}

/* Stars keep their size in pixels whatever the resolution. */
export function createStars(count = 1300) {
  const pos = new Float32Array(count * 3);
  const look = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const y = 0.02 + Math.random() * 0.98;
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
    const bright = 0.12 + 0.88 * Math.random() ** 7; // Few bright ones among many faint
    const warm = Math.random();
    look.set([0.75 + warm * 0.25, 0.86, 1.05 - warm * 0.35, bright], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aStar', new THREE.BufferAttribute(look, 4));
  const stars = new THREE.Points(geo, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: AIR.uTime, uPixels: AIR.uPixels, uStars: { value: 0 } },
    vertexShader: `attribute vec4 aStar;
      uniform float uTime, uPixels, uStars;
      varying vec3 vCol;
      void main() {
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position.z = gl_Position.w * 0.99998;
        gl_PointSize = max(2.0, uPixels * (0.0021 + 0.0026 * aStar.w));
        float twinkle = 1.0 - 0.45 * (1.0 - position.y) * (0.5 + 0.5 * sin(uTime * (2.0 + aStar.x * 5.0) + position.x * 400.0));
        vCol = aStar.rgb * aStar.w * twinkle * smoothstep(0.02, 0.28, position.y) * uStars;
      }`,
    fragmentShader: `varying vec3 vCol;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vCol * exp(-r * r * 4.5), 1.0);
      }`,
  }));
  stars.frustumCulled = false;
  stars.renderOrder = -2; // Behind the clouds
  return stars;
}

/* Sky and ground for the reflections in metal, glass and water. */
export function createSurroundings(ground) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { ...AIR, uGround: { value: new THREE.Color().fromArray(ground) } },
      vertexShader: 'varying vec3 vDir;\nvoid main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${SKY_GLSL}
        uniform vec3 uGround;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          gl_FragColor = vec4(mix(uGround, skyColor(d), smoothstep(-0.03, 0.05, d.y)), 1.0);
        }`,
    })
  );
}

/* Clouds are marched through once, into a map of the sky; after that they cost one read per pixel. */
export function createClouds(renderer, { cover = 0.48, size = 1024 } = {}) {
  const target = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false });
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { ...AIR, uCover: { value: cover } },
    vertexShader: 'varying vec2 vMap;\nvoid main() { vMap = uv * 2.0 - 1.0; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `${SKY_GLSL}
      uniform vec3 uSunLight;
      uniform float uCover;
      varying vec2 vMap;
      float hash(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.zyx + 31.32);
        return fract((p.x + p.y) * p.z);
      }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1)), f.x), f.y), f.z);
      }
      const float BASE = 38.0, DEEP = 30.0;
      float shape(vec3 p, bool fine) {
        float h = (p.y - BASE) / DEEP;
        float layer = smoothstep(0.0, 0.16, h) * (1.0 - smoothstep(0.35, 1.0, h));
        if (layer <= 0.0) return 0.0;
        vec3 q = p * vec3(0.036, 0.055, 0.036) + 31.7;
        float n = noise(q) * 0.56 + noise(q * 2.3 + 5.2) * 0.27;
        n += fine ? noise(q * 5.1 + 9.1) * 0.12 + noise(q * 11.3 + 2.3) * 0.05 : 0.085;
        return smoothstep(1.0 - uCover, 1.22 - uCover, n + 0.05) * layer;
      }
      void main() {
        // The middle of the map is overhead and the unit circle is the horizon
        float r2 = dot(vMap, vMap);
        if (r2 > 1.0) { gl_FragColor = vec4(0.0); return; }
        vec3 d = vec3(2.0 * vMap.x, 1.0 - r2, 2.0 * vMap.y) / (1.0 + r2);

        float toSun = dot(d, uSunDir);
        float g = 0.7;
        float forward = min((1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * toSun, 0.02), 1.5), 9.0);
        vec3 lit = uSunLight * (0.17 + 0.07 * forward);
        vec3 shade = mix(uZenith, skyRim(d), 0.55) * 0.9;

        float rise = d.y + 0.07; // Brings the layer down to the horizon, like a curved sky
        float a = BASE / rise, b = min((BASE + DEEP) / rise, BASE / rise + 110.0);
        float stride = (b - a) / 30.0;
        float t = a + stride * 0.5, solid = 0.0;
        vec3 c = vec3(0.0);
        for (int i = 0; i < 30; i++) {
          vec3 p = vec3(d.x * t, rise * t, d.z * t);
          float q = shape(p, true);
          if (q > 0.01) {
            float above = shape(p + uSunDir * 3.5 + vec3(0.0, 1.0, 0.0), false) * 3.5 + shape(p + uSunDir * 10.0 + vec3(0.0, 2.5, 0.0), false) * 6.0;
            float s = 1.0 - exp(-q * stride * 0.22);
            vec3 col = shade * (0.62 + 0.5 * clamp((p.y - BASE) / DEEP, 0.0, 1.0)) + lit * (exp(-above * 0.42) * 0.85 + exp(-above * 0.1) * 0.15);
            c += (1.0 - solid) * s * col;
            solid += (1.0 - solid) * s;
          }
          t += stride;
          if (solid > 0.98) break;
        }
        // High ice cloud, drawn out by the wind
        vec2 u = d.xz / (d.y + 0.14) * vec2(0.75, 2.1);
        u += 0.6 * vec2(noise(vec3(u * 0.9, 4.0)), noise(vec3(u * 0.9, 8.0)));
        float ice = noise(vec3(u, 1.7)) * 0.52 + noise(vec3(u * 2.9, 3.1)) * 0.3 + noise(vec3(u * 7.7, 7.7)) * 0.18;
        ice = smoothstep(0.46, 0.86, ice) * 0.5 * smoothstep(0.04, 0.3, d.y);
        c += (1.0 - solid) * ice * (shade * 0.7 + uSunLight * (0.13 + 0.05 * forward));
        solid += ice * (1.0 - solid);
        gl_FragColor = vec4(c, solid);
      }`,
  });
  const quad = new FullScreenQuad(material);
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  quad.render(renderer);
  renderer.setRenderTarget(previous);
  quad.dispose();
  material.dispose();

  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(10, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      uniforms: { ...AIR, uMap: { value: target.texture }, uOpacity: { value: 1 }, uTint: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: DOME_VERTEX,
      fragmentShader: `${SKY_GLSL}
        uniform sampler2D uMap;
        uniform float uTime, uOpacity;
        uniform vec3 uTint;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          if (d.y < 0.005) discard;
          float a = uTime * 0.0004; // Slow drift around the point overhead
          vec2 p = vec2(d.x * cos(a) - d.z * sin(a), d.x * sin(a) + d.z * cos(a)) / (1.0 + d.y);
          vec4 c = texture2D(uMap, p * 0.5 + 0.5);
          vec3 rgb = c.rgb / max(c.a, 0.001) * uTint;
          // Low clouds are far away, so they sink into the haze
          gl_FragColor = vec4(mix(skyColor(d), rgb, smoothstep(0.0, 0.3, d.y)), c.a * smoothstep(0.005, 0.12, d.y) * uOpacity);
        }`,
    })
  );
  clouds.frustumCulled = false;
  clouds.renderOrder = -1; // After solid ground, before water and weather
  clouds.userData.dispose = () => target.dispose();
  return clouds;
}
