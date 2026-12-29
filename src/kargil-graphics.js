/* Mountain graphics for Kargil: Ridge & Resolve (Three.js 0.160.0).
   Tuned for laptop integrated GPUs with KTX2 2K GPU-compressed textures + 1K JPG fallbacks:
   - Analytic ray-integrated exponential height fog + dual haze colors + Mie sun in-scattering
   - True world-space Whiteout triplanar PBR rock/gravel/snow shader with height-based blending,
     packed ARMH (AO/Rough/Height), strata banding, dual-scale macro break-up, snow glint & SSS
   - Layered 2K KTX2 NH-1D asphalt highway shader & unified glacial water shader
   - Multi-ring distant Himalayan horizon massifs, multi-variant PBR scree rocks,
     curved gradient grass, alpha-cutout juniper cards, soft mist & contact AO blobs
   - Cached procedural seamless PBR normal/albedo generators (fabric, burlap, wood, sandstone, plaster) */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

const T = THREE;
const G = {
  time: { value: 0 },
  wind: { value: 1.0 },
  maxAnisotropy: 4,
  fogUniforms: {
    uFogBaseY: { value: 0.0 },
    uFogHeightFalloff: { value: 0.062 },
    uFogGroundColor: { value: new T.Color(0xdfb285) },
    uFogHorizonColor: { value: new T.Color(0x899cb8) },
    uSunDir: { value: new T.Vector3(0.4, 0.25, -0.88).normalize() },
    uSunScatterColor: { value: new T.Color(0xffbe74) },
    uSunScatterPower: { value: 5.2 },
    uSunScatterStrength: { value: 0.65 },
    fogDensity: { value: 0.0052 },
  },
};

let fogPatched = false;
let ktx2Loader = null;
const texLoader = new T.TextureLoader();
const sharedTexCache = new Map();
const matSetListeners = new Set(); // Track uniforms so KTX2 swaps cleanly once transcoded

G.initRenderer = (renderer) => {
  if (!renderer) return;
  // 4x: the ground covers most of the screen, and 8x costs far more there than it shows
  G.maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy() || 4);
  for (const tex of sharedTexCache.values()) {
    if (tex && tex.isTexture && tex.wrapS === T.RepeatWrapping) {
      tex.anisotropy = G.maxAnisotropy;
      tex.needsUpdate = true;
    }
  }
  try {
    if (!ktx2Loader) {
      ktx2Loader = new KTX2Loader();
      ktx2Loader.setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/basis/');
      ktx2Loader.detectSupport(renderer);
    }
  } catch (err) {
    console.warn('KTX2Loader unavailable, using 1K JPG fallback:', err?.message || err);
    ktx2Loader = null;
  }
};

function configureRepeatTex(t, isColor = true) {
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = G.maxAnisotropy;
  if (isColor) t.colorSpace = T.SRGBColorSpace;
  else t.colorSpace = T.NoColorSpace;
  t.userData.shared = true;
  return t;
}

function loadRepeatTex(url, isColor = true) {
  if (sharedTexCache.has(url)) return sharedTexCache.get(url);
  const t = texLoader.load(url, () => {}, undefined, () => {});
  configureRepeatTex(t, isColor);
  sharedTexCache.set(url, t);
  return t;
}

function makeSolidTex(r, g, b, isColor = false) {
  const key = `__solid_${r}_${g}_${b}_${isColor}`;
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const data = new Uint8Array([r, g, b, 255]);
  const t = new T.DataTexture(data, 1, 1, T.RGBAFormat);
  configureRepeatTex(t, isColor);
  t.needsUpdate = true;
  sharedTexCache.set(key, t);
  return t;
}

function makeFallbackArmhFromRough(roughUrl) {
  const key = `__armh_fb_${roughUrl}`;
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const roughTex = loadRepeatTex(roughUrl, false);
  // Also create a default ARMH placeholder texture (AO=1, Rough=0.82, Height=0.5)
  sharedTexCache.set(key, roughTex);
  return roughTex;
}

/* Load a 2K KTX2 GPU-compressed map asynchronously while displaying 1K JPG instantly! */
function loadTerrainMapPair(name, kind, isColor) {
  const ktxUrl = `assets/textures/${name}/${kind}_2k.ktx2`;
  const fbUrl =
    kind === 'armh'
      ? `assets/textures/${name}/Rough.jpg`
      : `assets/textures/${name}/${kind}.jpg`;
  const ktxKey = `__ktx_${ktxUrl}`;
  const isArmh = kind === 'armh';

  const existing = sharedTexCache.get(ktxKey);
  if (existing && existing.texture) return existing;

  const fallback = isArmh ? makeFallbackArmhFromRough(fbUrl) : loadRepeatTex(fbUrl, isColor);
  const slot = {
    texture: fallback,
    isKtx: false,
    isArmhFallback: isArmh,
    subscribers: new Set(),
  };
  sharedTexCache.set(ktxKey, slot);

  if (ktx2Loader) {
    ktx2Loader.load(
      ktxUrl,
      (tex) => {
        configureRepeatTex(tex, isColor);
        tex.flipY = false;
        slot.texture = tex;
        slot.isKtx = true;
        slot.isArmhFallback = false;
        for (const cb of slot.subscribers) cb(tex, true);
      },
      undefined,
      () => {
        /* 1K JPG fallback stays active gracefully */
      }
    );
  }
  return slot;
}

function subscribeMap(slot, cb) {
  slot.subscribers.add(cb);
  cb(slot.texture, slot.isKtx);
}

const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const noise = (x, y) => {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const f = x - i;
  const g = y - j;
  const u = f * f * (3 - 2 * f);
  const v = g * g * (3 - 2 * g);
  return (
    (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) +
    (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
  );
};

const ridged = (x, y) => {
  let a = 0.5;
  let s = 0;
  let w = 1;
  for (let o = 0; o < 6; o++) {
    let n = 1 - Math.abs(noise(x, y) * 2 - 1);
    n *= n * w;
    w = Math.min(1, n * 2);
    s += n * a;
    a *= 0.5;
    x *= 2.03;
    y *= 2.03;
  }
  return s;
};

/* Shared GLSL snippet for analytic ray-integrated exponential height fog + Mie sun scattering */
G.heightFogGLSL = () => `
  uniform float uFogBaseY, uFogHeightFalloff, uSunScatterPower, uSunScatterStrength;
  uniform vec3 uFogGroundColor, uFogHorizonColor, uSunDir, uSunScatterColor;
  vec3 kargilApplyHeightFog(vec3 rgb, vec3 worldPos, float density) {
    vec3 ray = worldPos - cameraPosition;
    float rayLen = length(ray);
    vec3 viewDir = ray / max(rayLen, 0.0001);
    float y0 = max(cameraPosition.y - uFogBaseY, -8.0);
    float y1 = max(worldPos.y - uFogBaseY, -8.0);
    float dy = y1 - y0;
    float k = max(uFogHeightFalloff, 0.001);
    float avgH = abs(k * dy) > 0.0025
      ? (exp(-k * y0) - exp(-k * y1)) / (k * dy)
      : exp(-k * 0.5 * (y0 + y1));
    avgH = clamp(avgH, 0.0, 2.2);
    float opticalDepth = rayLen * density * (0.24 + 1.52 * avgH);
    float fogAmt = 1.0 - exp(-opticalDepth);
    float hMix = clamp(1.0 - avgH * 0.68, 0.0, 1.0);
    vec3 baseFog = mix(uFogGroundColor, uFogHorizonColor, hMix);
    float sunDot = max(dot(viewDir, uSunDir), 0.0);
    float scatter = pow(sunDot, uSunScatterPower) * uSunScatterStrength * (0.28 + 0.72 * fogAmt);
    vec3 finalFog = mix(baseFog, uSunScatterColor, clamp(scatter, 0.0, 0.92));
    return mix(rgb, finalFog, clamp(fogAmt, 0.0, 1.0));
  }
`;

G.bindLiveFog = (shader) => {
  if (!shader || !shader.uniforms) return;
  const fu = G.fogUniforms;
  shader.uniforms.uFogBaseY = fu.uFogBaseY;
  shader.uniforms.uFogHeightFalloff = fu.uFogHeightFalloff;
  shader.uniforms.uFogGroundColor = fu.uFogGroundColor;
  shader.uniforms.uFogHorizonColor = fu.uFogHorizonColor;
  shader.uniforms.uSunDir = fu.uSunDir;
  shader.uniforms.uSunScatterColor = fu.uSunScatterColor;
  shader.uniforms.uSunScatterPower = fu.uSunScatterPower;
  shader.uniforms.uSunScatterStrength = fu.uSunScatterStrength;
};

/* Analytic ray-integrated height fog patch (NO inverse(viewMatrix), supports InstancedMesh, SkinnedMesh & Sprite!). */
G.heightFog = () => {
  if (fogPatched) return;
  fogPatched = true;
  const C = T.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogW;\n#endif';
  C.fog_vertex = `#ifdef USE_FOG
    vec3 _kFogT = mvPosition.xyz - viewMatrix[3].xyz;
    vFogW = vec3(
      dot(_kFogT, viewMatrix[0].xyz),
      dot(_kFogT, viewMatrix[1].xyz),
      dot(_kFogT, viewMatrix[2].xyz)
    );
  #endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor;
    uniform float fogDensity;
    uniform float uFogBaseY, uFogHeightFalloff, uSunScatterPower, uSunScatterStrength;
    uniform vec3 uFogGroundColor, uFogHorizonColor, uSunDir, uSunScatterColor;
    varying vec3 vFogW;
  #endif`;
  C.fog_fragment = `#ifdef USE_FOG
    vec3 _kFogRay = vFogW - cameraPosition;
    float _kFogLen = length(_kFogRay);
    vec3 _kFogDir = _kFogRay / max(_kFogLen, 0.0001);
    float _kFogY0 = max(cameraPosition.y - uFogBaseY, -8.0);
    float _kFogY1 = max(vFogW.y - uFogBaseY, -8.0);
    float _kFogDy = _kFogY1 - _kFogY0;
    float _kFogK = max(uFogHeightFalloff, 0.001);
    float _kFogAvgH = abs(_kFogK * _kFogDy) > 0.0025
      ? (exp(-_kFogK * _kFogY0) - exp(-_kFogK * _kFogY1)) / (_kFogK * _kFogDy)
      : exp(-_kFogK * 0.5 * (_kFogY0 + _kFogY1));
    _kFogAvgH = clamp(_kFogAvgH, 0.0, 2.2);
    float _kFogDepth = _kFogLen * fogDensity * (0.24 + 1.52 * _kFogAvgH);
    float _kFogAmt = clamp(1.0 - exp(-_kFogDepth), 0.0, 1.0);
    float _kFogHMix = clamp(1.0 - _kFogAvgH * 0.68, 0.0, 1.0);
    vec3 _kFogBase = mix(uFogGroundColor, uFogHorizonColor, _kFogHMix);
    float _kFogSun = max(dot(_kFogDir, uSunDir), 0.0);
    float _kFogScat = pow(_kFogSun, uSunScatterPower) * uSunScatterStrength * (0.28 + 0.72 * _kFogAmt);
    vec3 _kFogCol = mix(_kFogBase, uSunScatterColor, clamp(_kFogScat, 0.0, 0.92));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, _kFogCol, _kFogAmt);
  #endif`;

  // Declare fog uniforms in UniformsLib.fog so every built-in material compiles cleanly
  Object.assign(T.UniformsLib.fog, {
    uFogBaseY: G.fogUniforms.uFogBaseY,
    uFogHeightFalloff: G.fogUniforms.uFogHeightFalloff,
    uFogGroundColor: G.fogUniforms.uFogGroundColor,
    uFogHorizonColor: G.fogUniforms.uFogHorizonColor,
    uSunDir: G.fogUniforms.uSunDir,
    uSunScatterColor: G.fogUniforms.uSunScatterColor,
    uSunScatterPower: G.fogUniforms.uSunScatterPower,
    uSunScatterStrength: G.fogUniforms.uSunScatterStrength,
  });

  // Ensure built-in materials re-bind LIVE fogUniforms references (UniformsUtils.clone breaks Color/Vector3 sharing!)
  for (const Cls of [T.MeshStandardMaterial, T.MeshBasicMaterial, T.MeshLambertMaterial, T.PointsMaterial, T.SpriteMaterial]) {
    if (Cls && Cls.prototype) {
      const prev = Cls.prototype.onBeforeCompile;
      Cls.prototype.onBeforeCompile = function (shader, renderer) {
        G.bindLiveFog(shader);
        if (typeof prev === 'function') prev.call(this, shader, renderer);
      };
    }
  }
};

/* ---------- Cached Seamless Procedural PBR Texture Generators (0 KB download!) ---------- */

function makeTileableHeightNormal(size, heightFn, strength = 2.2) {
  const nc = document.createElement('canvas');
  nc.width = nc.height = size;
  const ctx = nc.getContext('2d');
  const img = ctx.createImageData(size, size);
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      h[y * size + x] = heightFn(x / size, y / size);
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = h[y * size + ((x - 1 + size) % size)];
      const hR = h[y * size + ((x + 1) % size)];
      const hD = h[((y - 1 + size) % size) * size + x];
      const hU = h[((y + 1) % size) * size + x];
      const nx = (hL - hR) * strength;
      const ny = (hD - hU) * strength;
      const inv = 1 / Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      img.data[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new T.CanvasTexture(nc);
  return configureRepeatTex(tex, false);
}

G.fabricNormalMap = () => {
  const key = '__proc_fabric_nor__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const tex = makeTileableHeightNormal(
    256,
    (u, v) => {
      const warp = Math.sin(u * Math.PI * 64) * 0.5 + 0.5;
      const weft = Math.sin(v * Math.PI * 64 + Math.floor(u * 32) * Math.PI) * 0.5 + 0.5;
      const crease = Math.sin(u * Math.PI * 6 + Math.sin(v * Math.PI * 4)) * 0.25;
      return warp * 0.4 + weft * 0.4 + crease;
    },
    1.8
  );
  sharedTexCache.set(key, tex);
  return tex;
};

G.burlapNormalMap = () => {
  const key = '__proc_burlap_nor__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const tex = makeTileableHeightNormal(
    256,
    (u, v) => {
      const wx = Math.sin(u * Math.PI * 44);
      const wy = Math.sin(v * Math.PI * 44);
      return (wx * wy) * 0.45 + 0.5 + Math.sin(u * Math.PI * 10 + v * Math.PI * 6) * 0.1;
    },
    2.8
  );
  sharedTexCache.set(key, tex);
  return tex;
};

G.woodTextures = () => {
  const key = '__proc_wood_set__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = c.height = sz;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(sz, sz);
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const u = x / sz;
      const v = y / sz;
      const ring = Math.sin((u * 12 + Math.sin(v * Math.PI * 2) * 0.6 + noise(u * 6, v * 6) * 0.8) * Math.PI * 2) * 0.5 + 0.5;
      const grain = hash(x, y >> 2) * 0.15;
      const k = 0.68 + ring * 0.26 - grain * 0.2;
      const i = (y * sz + x) * 4;
      img.data[i] = Math.round(Math.min(255, k * 145));
      img.data[i + 1] = Math.round(Math.min(255, k * 102));
      img.data[i + 2] = Math.round(Math.min(255, k * 66));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = configureRepeatTex(new T.CanvasTexture(c), true);
  const normalMap = makeTileableHeightNormal(
    sz,
    (u, v) => Math.sin((u * 12 + Math.sin(v * Math.PI * 2) * 0.6) * Math.PI * 2) * 0.35 + noise(u * 24, v * 6) * 0.2,
    1.6
  );
  const set = { map, normalMap };
  sharedTexCache.set(key, set);
  return set;
};

G.sandstoneTextures = () => {
  const key = '__proc_sandstone_set__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = c.height = sz;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(sz, sz);
  const h = (u, v) => {
    const gx = Math.floor(u * 4);
    const gy = Math.floor(v * 4);
    const fx = (u * 4) % 1;
    const fy = (v * 4) % 1;
    const grout = fx < 0.03 || fx > 0.97 || fy < 0.03 || fy > 0.97 ? -0.35 : 0;
    const blockTint = (hash(gx, gy) - 0.5) * 0.14;
    return 0.5 + grout + blockTint + (noise(u * 22, v * 22) - 0.5) * 0.18;
  };
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const k = Math.max(0.25, Math.min(1.0, h(x / sz, y / sz) + 0.4));
      const i = (y * sz + x) * 4;
      img.data[i] = Math.round(k * 212);
      img.data[i + 1] = Math.round(k * 178);
      img.data[i + 2] = Math.round(k * 136);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = configureRepeatTex(new T.CanvasTexture(c), true);
  map.repeat.set(6, 6);
  const normalMap = makeTileableHeightNormal(sz, h, 2.5);
  normalMap.repeat.set(6, 6);
  const set = { map, normalMap };
  sharedTexCache.set(key, set);
  return set;
};

G.plasterTextures = () => {
  const key = '__proc_plaster_set__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = c.height = sz;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(sz, sz);
  const h = (u, v) => noise(u * 8, v * 8) * 0.5 + noise(u * 24, v * 24) * 0.3 + hash(u * 256, v * 256) * 0.08;
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const k = 0.86 + (h(x / sz, y / sz) - 0.45) * 0.2;
      const i = (y * sz + x) * 4;
      img.data[i] = Math.round(Math.min(255, k * 238));
      img.data[i + 1] = Math.round(Math.min(255, k * 224));
      img.data[i + 2] = Math.round(Math.min(255, k * 204));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = configureRepeatTex(new T.CanvasTexture(c), true);
  map.repeat.set(3, 1.5);
  const normalMap = makeTileableHeightNormal(sz, h, 1.4);
  normalMap.repeat.set(3, 1.5);
  const set = { map, normalMap };
  sharedTexCache.set(key, set);
  return set;
};

/* Value noise that repeats every `p` cells, for textures that tile without a seam. */
const tileNoise = (x, y, p) => {
  const i = Math.floor(x), j = Math.floor(y);
  const f = x - i, g = y - j;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  const at = (a, b) => hash(((a % p) + p) % p, ((b % p) + p) % p);
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
};

/* Weathered cast concrete: board marks, tie holes, pitting and rain streaks. */
G.concreteTextures = () => {
  const key = '__proc_concrete_set__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const sz = 512;
  const height = (u, v) => {
    const board = (v * 4) % 1;
    const joint = board < 0.025 ? -0.35 : 0;
    const hole = Math.hypot(((u * 2) % 1) - 0.5, (((v * 2) % 1) - 0.5)) < 0.022 ? -0.6 : 0;
    const pits = tileNoise(u * 64, v * 64, 64) > 0.86 ? -0.25 : 0;
    return joint + hole + pits + tileNoise(u * 12, v * 12, 12) * 0.3 + tileNoise(u * 48, v * 48, 48) * 0.16;
  };
  const c = document.createElement('canvas');
  c.width = c.height = sz;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(sz, sz);
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const u = x / sz, v = y / sz;
      const streak = Math.max(0, tileNoise(u * 26, v * 2, 26) - 0.52) * 0.5;
      const board = (hash(Math.floor(v * 4), 3) - 0.5) * 0.06;
      const k = 0.55 + board + (tileNoise(u * 6, v * 6, 6) - 0.5) * 0.2 + height(u, v) * 0.16 - streak + (hash(x, y) - 0.5) * 0.05;
      const i = (y * sz + x) * 4;
      img.data[i] = Math.max(0, Math.min(255, k * 255));
      img.data[i + 1] = Math.max(0, Math.min(255, k * 250));
      img.data[i + 2] = Math.max(0, Math.min(255, k * 238));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const set = { map: configureRepeatTex(new T.CanvasTexture(c), true), normalMap: makeTileableHeightNormal(sz, height, 2.4) };
  sharedTexCache.set(key, set);
  return set;
};

/* Ground marker for things to use or reach: a thin soft ring with a faint fill. */
G.markerTexture = () => {
  const key = '__marker_ring__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 127);
  for (const [at, a] of [[0, 0], [0.55, 0.03], [0.82, 0.16], [0.9, 0.85], [0.93, 0.85], [1, 0]]) g.addColorStop(at, `rgba(255,255,255,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new T.CanvasTexture(c);
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};
G.markerGeometry = (radius) => new T.PlaneGeometry(radius * 2, radius * 2, 10, 10);

G.paintedSteelTextures = (hexBase = 0x4b5336) => {
  const key = `__proc_steel_${hexBase}`;
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const base = new T.Color(hexBase);
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = c.height = sz;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(sz, sz);
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const u = x / sz;
      const v = y / sz;
      const wear = noise(u * 10, v * 10) * 0.2 + noise(u * 32, v * 32) * 0.1;
      const k = 0.84 + wear * 0.34;
      const i = (y * sz + x) * 4;
      img.data[i] = Math.round(Math.min(255, base.r * 255 * k));
      img.data[i + 1] = Math.round(Math.min(255, base.g * 255 * k));
      img.data[i + 2] = Math.round(Math.min(255, base.b * 255 * k));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = configureRepeatTex(new T.CanvasTexture(c), true);
  const normalMap = makeTileableHeightNormal(sz, (u, v) => noise(u * 18, v * 18) * 0.5 + hash(u * 256, v * 256) * 0.08, 1.1);
  const set = { map, normalMap };
  sharedTexCache.set(key, set);
  return set;
};

/* Soft radial contact-shadow AO blob texture (grounds soldiers, crates, vehicles & props!). */
G.contactShadowTexture = () => {
  const key = '__contact_shadow__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(0,0,0,0.48)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(c);
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

G.createContactShadow = (radius = 0.65, opacity = 0.85) => {
  const geo = new T.PlaneGeometry(radius * 2, radius * 2).rotateX(-Math.PI / 2);
  const mat = new T.MeshBasicMaterial({
    map: G.contactShadowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const m = new T.Mesh(geo, mat);
  m.position.y = 0.035;
  m.renderOrder = 1;
  return m;
};

/* Shared fluffy cloud/smoke sprite texture. */
G.softSmokeTexture = () => {
  const key = '__soft_smoke__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 6; i++) {
    const ox = 64 + (Math.random() - 0.5) * 32;
    const oy = 64 + (Math.random() - 0.5) * 32;
    const r = 34 + Math.random() * 20;
    const grad = ctx.createRadialGradient(ox, oy, 2, ox, oy, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.44)');
    grad.addColorStop(0.55, 'rgba(232,228,222,0.24)');
    grad.addColorStop(1, 'rgba(200,200,200,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

/* Crisp soft round snowflake texture. */
G.snowflakeTexture = () => {
  const key = '__snowflake__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(240,248,255,0.85)');
  g.addColorStop(1, 'rgba(220,235,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

/* GPU-driven two-layer snowfall (ZERO JS per-flake loop, ZERO buffer re-upload per frame!). */
G.snowfallHeavy = (n = 1800, area = 68) => {
  const group = new T.Group();
  const tex = G.snowflakeTexture();
  const height = 28;
  const uDrift = { value: new T.Vector3() };

  const makeLayer = (count, size, fallSpeed, driftMult, opacity) => {
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * area;
      pos[i * 3 + 1] = Math.random() * height;
      pos[i * 3 + 2] = (Math.random() - 0.5) * area;
      seed[i] = Math.random() * Math.PI * 2;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new T.BufferAttribute(seed, 1));
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMap: { value: tex },
        uTime: G.time,
        uDrift,
        uSize: { value: size * 240.0 },
        uArea: { value: area },
        uHeight: { value: height },
        uFall: { value: fallSpeed },
        uDriftMult: { value: driftMult },
        uOpacity: { value: opacity },
        uColor: { value: new T.Color(0xf4f8ff) },
      },
      vertexShader: `
        attribute float aSeed;
        uniform float uTime, uSize, uArea, uHeight, uFall, uDriftMult;
        uniform vec3 uDrift;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          float swirlX = sin(uTime * 1.9 + aSeed) * 1.15;
          float swirlZ = cos(uTime * 1.6 + aSeed * 1.3) * 0.95;
          p.x = mod(p.x + uDrift.x * uDriftMult + swirlX + uArea * 0.5, uArea) - uArea * 0.5;
          p.y = mod(p.y - uTime * (uFall + sin(aSeed) * 0.45), uHeight);
          p.z = mod(p.z + uDrift.z * uDriftMult + swirlZ + uArea * 0.5, uArea) - uArea * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = max(-mv.z, 0.5);
          gl_PointSize = clamp(uSize / dist, 1.5, 18.0);
          vAlpha = smoothstep(0.0, 2.0, p.y) * smoothstep(uHeight, uHeight - 2.5, p.y);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(uMap, gl_PointCoord);
          if (t.a < 0.04) discard;
          gl_FragColor = vec4(uColor * t.rgb, t.a * uOpacity * vAlpha);
        }
      `,
    });
    const pts = new T.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 3;
    group.add(pts);
    return pts;
  };

  const nearCount = Math.round(n * 0.42);
  const farCount = Math.max(100, n - nearCount);
  makeLayer(nearCount, 0.24, 3.2, 1.0, 0.88);
  makeLayer(farCount, 0.12, 1.9, 1.85, 0.58);

  group.userData.update = (dt, windX = 5.5, windZ = 1.8) => {
    uDrift.value.x += windX * dt;
    uDrift.value.z += windZ * dt;
  };
  return group;
};

/* 1-draw-call GPU-driven wind ribbons (replaces up to 54 cloned-material meshes!). */
G.windStreaks = (n = 32, area = 72) => {
  const geo = new T.PlaneGeometry(1.0, 1.0);
  const seeds = new Float32Array(n * 4);
  const offs = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    seeds[i * 4] = (Math.random() - 0.5) * area;
    seeds[i * 4 + 1] = 1.2 + Math.random() * 14.0;
    seeds[i * 4 + 2] = (Math.random() - 0.5) * area;
    seeds[i * 4 + 3] = Math.random() * Math.PI * 2;
    offs[i * 4] = 5.5 + Math.random() * 8.5;      // length
    offs[i * 4 + 1] = 0.08 + Math.random() * 0.15; // height
    offs[i * 4 + 2] = 0.75 + Math.random() * 0.7;  // speedMult
    offs[i * 4 + 3] = -0.25 + (Math.random() - 0.5) * 0.25; // yaw
  }
  geo.setAttribute('aBase', new T.InstancedBufferAttribute(seeds, 4));
  geo.setAttribute('aMeta', new T.InstancedBufferAttribute(offs, 4));

  const uWindOffset = { value: new T.Vector2() };
  const uGust = { value: 0.7 };
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: {
      uTime: G.time,
      uWindOffset,
      uGust,
      uArea: { value: area },
    },
    vertexShader: `
      attribute vec4 aBase;
      attribute vec4 aMeta;
      uniform float uTime, uArea;
      uniform vec2 uWindOffset;
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        vUv = uv;
        vPhase = aBase.w;
        float len = aMeta.x, h = aMeta.y, spd = aMeta.z, yaw = aMeta.w;
        float cy = cos(yaw), sy = sin(yaw);
        vec3 local = vec3(position.x * len, position.y * h, 0.0);
        vec3 rot = vec3(local.x * cy - local.z * sy, local.y, local.x * sy + local.z * cy);
        vec3 pos = aBase.xyz;
        pos.x = mod(pos.x + uWindOffset.x * spd + uArea * 0.5, uArea) - uArea * 0.5;
        pos.z = mod(pos.z + uWindOffset.y * spd + uArea * 0.5, uArea) - uArea * 0.5;
        pos.y += sin(uTime * 2.2 + vPhase) * 0.55;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos + rot, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime, uGust;
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        float fade = smoothstep(0.0, 0.45, vUv.x) * (1.0 - smoothstep(0.55, 1.0, vUv.x)) * sin(vUv.y * 3.14159);
        float a = min(0.14, (0.03 + 0.07 * uGust) * (0.65 + 0.35 * sin(uTime * 3.0 + vPhase))) * fade;
        gl_FragColor = vec4(0.91, 0.95, 0.98, a);
      }
    `,
  });
  const mesh = new T.InstancedMesh(geo, mat, n);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.userData.update = (dt, windX = 7.0, windZ = 2.0, gust = 1.0) => {
    uWindOffset.value.x += windX * 2.1 * dt;
    uWindOffset.value.y += windZ * 2.1 * dt;
    uGust.value = gust;
  };
  return mesh;
};

/* Muzzle flash: a hot core with uneven tongues of flame. */
G.muzzleFlashTexture = () => {
  const key = '__muzzle_flash__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.translate(64, 64);
  ctx.globalCompositeOperation = 'lighter';
  for (const [turn, len, width] of [[0.1, 60, 9], [1.15, 42, 8], [2.3, 56, 10], [3.3, 36, 7], [4.25, 58, 9], [5.4, 45, 8]]) {
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, 'rgba(255,236,190,0.95)');
    g.addColorStop(0.45, 'rgba(255,176,84,0.55)');
    g.addColorStop(1, 'rgba(255,110,30,0)');
    ctx.save();
    ctx.rotate(turn);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -width);
    ctx.quadraticCurveTo(len * 0.5, -width * 0.7, len, 0);
    ctx.quadraticCurveTo(len * 0.5, width * 0.7, 0, width);
    ctx.fill();
    ctx.restore();
  }
  const core = ctx.createRadialGradient(0, 0, 1, 0, 0, 30);
  core.addColorStop(0, 'rgba(255,255,240,1)');
  core.addColorStop(0.4, 'rgba(255,220,150,0.7)');
  core.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = core;
  ctx.fillRect(-64, -64, 128, 128);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

/* Shared glowing 4-point star flare texture. */
G.starFlareTexture = () => {
  const key = '__star_flare__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 1, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,244,210,0.75)');
  g.addColorStop(0.55, 'rgba(255,220,160,0.16)');
  g.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(4, 62, 120, 4);
  ctx.fillRect(62, 4, 4, 120);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

function makeFallbackRockTexture() {
  const key = '__fallback_rock__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  const img = x.createImageData(256, 256);
  for (let i = 0; i < 65536; i++) {
    const u = i % 256;
    const v = i >> 8;
    const n = noise(u / 16, v / 16) * 0.5 + noise(u / 4, v / 4) * 0.3 + hash(u, v) * 0.2;
    const k = 70 + n * 130;
    img.data.set([k * 1.07, k, k * 0.89, 255], i * 4);
  }
  x.putImageData(img, 0, 0);
  const map = new T.CanvasTexture(c);
  return configureRepeatTex(map, true);
}

const WORLD_MATRIX_GLSL = `
#ifdef USE_INSTANCING
  mat4 kWorld = modelMatrix * instanceMatrix;
#else
  mat4 kWorld = modelMatrix;
#endif`;

/* ---------- 5-Layer Height-Blended World-Space Triplanar PBR Terrain Shader (2K KTX2 + JPG Fallback) ---------- */
G.rockMaterial = (snowLine = 12, usePbr = true) => {
  const m = new T.MeshStandardMaterial({ roughness: 0.9, metalness: 0.02, envMapIntensity: 0.72 });
  m.userData.isSharedTex = true;
  m.customProgramCacheKey = () => (usePbr ? 'kargil-triplanar-pbr-v4' : 'kargil-fallback-v3');

  if (!usePbr) {
    const map = makeFallbackRockTexture();
    m.onBeforeCompile = (s) => {
      G.bindLiveFog(s);
      s.uniforms.rockMap = { value: map };
      s.uniforms.snowLine = { value: snowLine };
      s.vertexShader =
        'attribute float aAO;\nvarying vec3 vW,vN;\nvarying float vAO;\n' +
        s.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
${WORLD_MATRIX_GLSL}
vW=(kWorld*vec4(transformed,1.)).xyz;vN=normalize(mat3(kWorld)*objectNormal);vAO=aAO;`
        );
      s.fragmentShader =
        'uniform sampler2D rockMap;uniform float snowLine;varying vec3 vW,vN;varying float vAO;\n' +
        s.fragmentShader
          .replace(
            '#include <map_fragment>',
            `vec3 b=pow(abs(vN),vec3(4.));b/=max(b.x+b.y+b.z,0.0001);
             vec3 rc=texture2D(rockMap,vW.yz*.16).rgb*b.x+texture2D(rockMap,vW.xz*.16).rgb*b.y+texture2D(rockMap,vW.xy*.16).rgb*b.z;
             float strata=0.88+0.12*sin(vW.y*0.85+rc.r*2.4);
             float snow=smoothstep(-2.2,3.2,vW.y-snowLine+rc.r*4.8)*smoothstep(.52,.80,vN.y);
             diffuseColor.rgb=mix(rc*strata,vec3(.86,.90,.95),snow)*clamp(vAO,0.48,1.0);`
          )
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.94,.44,snow);');
    };
    return m;
  }

  const rDiff = loadTerrainMapPair('rock', 'Diffuse', true);
  const rNor = loadTerrainMapPair('rock', 'nor_gl', false);
  const rArmh = loadTerrainMapPair('rock', 'armh', false);
  const sDiff = loadTerrainMapPair('snow', 'Diffuse', true);
  const sNor = loadTerrainMapPair('snow', 'nor_gl', false);
  const sArmh = loadTerrainMapPair('snow', 'armh', false);
  const gDiff = loadTerrainMapPair('gravel', 'Diffuse', true);
  const gNor = loadTerrainMapPair('gravel', 'nor_gl', false);
  const gArmh = loadTerrainMapPair('gravel', 'armh', false);

  const uniforms = {
    rockMap: { value: rDiff.texture },
    rockNor: { value: rNor.texture },
    rockArmh: { value: rArmh.texture },
    snowMap: { value: sDiff.texture },
    snowNor: { value: sNor.texture },
    snowArmh: { value: sArmh.texture },
    gravelMap: { value: gDiff.texture },
    gravelNor: { value: gNor.texture },
    gravelArmh: { value: gArmh.texture },
    uRockNorFlip: { value: rNor.isKtx ? -1.0 : 1.0 },
    uSnowNorFlip: { value: sNor.isKtx ? -1.0 : 1.0 },
    uGravelNorFlip: { value: gNor.isKtx ? -1.0 : 1.0 },
    uRockHasArmh: { value: rArmh.isKtx ? 1.0 : 0.0 },
    uSnowHasArmh: { value: sArmh.isKtx ? 1.0 : 0.0 },
    uGravelHasArmh: { value: gArmh.isKtx ? 1.0 : 0.0 },
    snowLine: { value: snowLine },
    uSunDirMat: G.fogUniforms.uSunDir,
  };

  subscribeMap(rDiff, (tex) => { uniforms.rockMap.value = tex; });
  subscribeMap(rNor, (tex, isKtx) => { uniforms.rockNor.value = tex; uniforms.uRockNorFlip.value = isKtx ? -1.0 : 1.0; });
  subscribeMap(rArmh, (tex, isKtx) => { uniforms.rockArmh.value = tex; uniforms.uRockHasArmh.value = isKtx ? 1.0 : 0.0; });
  subscribeMap(sDiff, (tex) => { uniforms.snowMap.value = tex; });
  subscribeMap(sNor, (tex, isKtx) => { uniforms.snowNor.value = tex; uniforms.uSnowNorFlip.value = isKtx ? -1.0 : 1.0; });
  subscribeMap(sArmh, (tex, isKtx) => { uniforms.snowArmh.value = tex; uniforms.uSnowHasArmh.value = isKtx ? 1.0 : 0.0; });
  subscribeMap(gDiff, (tex) => { uniforms.gravelMap.value = tex; });
  subscribeMap(gNor, (tex, isKtx) => { uniforms.gravelNor.value = tex; uniforms.uGravelNorFlip.value = isKtx ? -1.0 : 1.0; });
  subscribeMap(gArmh, (tex, isKtx) => { uniforms.gravelArmh.value = tex; uniforms.uGravelHasArmh.value = isKtx ? 1.0 : 0.0; });
  matSetListeners.add(uniforms);

  m.onBeforeCompile = (s) => {
    G.bindLiveFog(s);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader =
      'attribute float aAO;\nvarying vec3 vW, vNW;\nvarying float vAO;\n' +
      s.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
${WORLD_MATRIX_GLSL}
vW = (kWorld * vec4(transformed, 1.0)).xyz;
vNW = normalize(mat3(kWorld) * objectNormal);
vAO = aAO;`
      );

    s.fragmentShader =
      `uniform sampler2D rockMap, rockNor, rockArmh, snowMap, snowNor, snowArmh, gravelMap, gravelNor, gravelArmh;
       uniform float uRockNorFlip, uSnowNorFlip, uGravelNorFlip, uRockHasArmh, uSnowHasArmh, uGravelHasArmh, snowLine;
       uniform vec3 uSunDirMat;
       varying vec3 vW, vNW;
       varying float vAO;
       float kHash2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
       float kNoise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(kHash2(i),kHash2(i+vec2(1,0)),f.x),mix(kHash2(i+vec2(0,1)),kHash2(i+vec2(1,1)),f.x),f.y);}\n` +
      s.fragmentShader
        .replace(
          '#include <map_fragment>',
          `vec3 nw = normalize(vNW);
           vec3 bw = pow(abs(nw), vec3(4.0));
           bw = max(bw / max(bw.x + bw.y + bw.z, 0.0001) - 0.06, 0.0); // Drop projections too faint to see
           bw /= bw.x + bw.y + bw.z;

           vec2 uvX = vW.zy * 0.13;
           vec2 uvY = vW.xz * 0.13;
           vec2 uvZ = vW.xy * 0.13;
           vec2 gUv = vW.xz * 0.22;
           vec2 sUv = vW.xz * 0.15;
           // Layers are read only where they show. Reads inside branches need explicit gradients.
           vec3 gx = dFdx(vW), gy = dFdy(vW);

           // Macro break-up noise kills repeating tiling across 340m ridges!
           float macroN = kNoise2(vW.xz * 0.026) * 0.65 + kNoise2(vW.xz * 0.071 + 4.3) * 0.35;
           float macroTint = 0.80 + 0.38 * macroN;

           float flatMask = smoothstep(0.60, 0.90, nw.y);
           float sunLit = max(dot(nw, uSunDirMat), 0.0);
           float northBias = clamp(-nw.z * 0.28 + (1.0 - sunLit) * 0.14, -0.15, 0.35);
           float snowBase = smoothstep(-2.6, 3.0, vW.y - snowLine + macroN * 4.2 + northBias * 6.0) * smoothstep(0.46, 0.78, nw.y);
           // Wind-blown patches of snow on flat ground below the snow line
           float belowLine = vW.y - snowLine;
           if (belowLine > -13.0 && nw.y > 0.72) {
             float patchN = kNoise2(vW.xz * 0.11 + 17.0) * 0.65 + kNoise2(vW.xz * 0.31) * 0.35;
             snowBase = max(snowBase, smoothstep(0.54, 0.72, patchN) * smoothstep(-13.0, -3.0, belowLine) * smoothstep(0.72, 0.92, nw.y) * 0.8);
           }
           bool hasRock = snowBase < 0.99; // At 0.99 the snow blend below has reached full cover
           bool hasSnow = snowBase > 0.01;

           // Layer 1: True triplanar rock albedo + sedimentary Himalayan strata banding
           // ARMH packs R=AO, G=Rough, B=Height
           vec3 rc = vec3(0.35), rArm = vec3(1.0, 0.9, 0.5);
           if (hasRock) {
             rc = vec3(0.0);
             rArm = vec3(0.0);
             if (bw.x > 0.0) {
               rc += textureGrad(rockMap, uvX, gx.zy * 0.13, gy.zy * 0.13).rgb * bw.x;
               rArm += textureGrad(rockArmh, uvX, gx.zy * 0.13, gy.zy * 0.13).rgb * bw.x;
             }
             if (bw.y > 0.0) {
               rc += textureGrad(rockMap, uvY, gx.xz * 0.13, gy.xz * 0.13).rgb * bw.y;
               rArm += textureGrad(rockArmh, uvY, gx.xz * 0.13, gy.xz * 0.13).rgb * bw.y;
             }
             if (bw.z > 0.0) {
               rc += textureGrad(rockMap, uvZ, gx.xy * 0.13, gy.xy * 0.13).rgb * bw.z;
               rArm += textureGrad(rockArmh, uvZ, gx.xy * 0.13, gy.xy * 0.13).rgb * bw.z;
             }
           }
           float strata = 0.84 + 0.18 * sin(vW.y * 0.92 + macroN * 6.5) + 0.06 * sin(vW.y * 2.4 + macroN * 11.0);
           vec3 rockCol = rc * macroTint * strata;
           float rAO = uRockHasArmh > 0.5 ? mix(0.45, 1.0, rArm.r) : 1.0;
           float rRough = uRockHasArmh > 0.5 ? rArm.g : rArm.r;
           float rHeight = uRockHasArmh > 0.5 ? rArm.b : rc.r;

           // Layer 2: Scree/gravel + sparse dry alpine dirt on flatter lower terrain
           float gravBias = flatMask * (1.0 - smoothstep(2.5, max(snowLine - 2.0, 2.6), vW.y + macroN * 3.0));
           vec3 gc = vec3(0.35), gArm = vec3(1.0, 0.9, 0.5);
           if (hasRock && gravBias > 0.004) {
             gc = textureGrad(gravelMap, gUv, gx.xz * 0.22, gy.xz * 0.22).rgb;
             gArm = textureGrad(gravelArmh, gUv, gx.xz * 0.22, gy.xz * 0.22).rgb;
           }
           float gRough = uGravelHasArmh > 0.5 ? gArm.g : gArm.r;
           float gHeight = uGravelHasArmh > 0.5 ? gArm.b : gc.r;
           float gAO = uGravelHasArmh > 0.5 ? mix(0.55, 1.0, gArm.r) : 1.0;
           float gravH = smoothstep(0.05, 0.95, gravBias + (gHeight - rHeight) * 0.42);
           float gravelMix = clamp(gravBias * gravH * 0.88, 0.0, 1.0);

           // Layer 3: Subtle dry alpine grass/moss tint in low flat valleys
           float alpineGrass = flatMask * smoothstep(snowLine - 5.5, 2.2, vW.y) * smoothstep(0.35, 0.78, macroN) * 0.34;
           vec3 groundCol = mix(rockCol * 0.94, gc * vec3(0.92, 0.90, 0.86) * (0.9 + 0.2 * macroN), gravelMix);
           groundCol = mix(groundCol, vec3(0.36, 0.35, 0.21), alpineGrass);

           // Layer 4: Subtle damp darkening near low valley streams/snowmelt lines
           float dampMask = (1.0 - smoothstep(1.2, 6.2, vW.y)) * smoothstep(0.45, 0.95, nw.y);
           groundCol *= mix(1.0, 0.76, dampMask * 0.55);

           // Layer 5: Height-blended wind/north-aspect snowpack (settles into crevices first!)
           vec3 sc = vec3(0.85), sArm = vec3(1.0, 0.6, 0.5);
           if (hasSnow) {
             sc = textureGrad(snowMap, sUv, gx.xz * 0.15, gy.xz * 0.15).rgb;
             sArm = textureGrad(snowArmh, sUv, gx.xz * 0.15, gy.xz * 0.15).rgb;
           }
           float sRough = uSnowHasArmh > 0.5 ? sArm.g : sArm.r;
           float sHeight = uSnowHasArmh > 0.5 ? sArm.b : sc.r;
           float sAO = uSnowHasArmh > 0.5 ? mix(0.75, 1.0, sArm.r) : 1.0;

           float snowBlend = hasSnow ? smoothstep(0.08, 0.92, snowBase * 1.42 + (sHeight - rHeight) * 0.35 - 0.12) : 0.0;
           if (!hasRock) snowBlend = 1.0;

           // Cool blue ice-bounce shadow lift inside snowpack (fake SSS!)
           vec3 snowCol = sc * mix(vec3(0.76, 0.84, 0.98), vec3(1.02, 1.0, 0.96), smoothstep(0.05, 0.75, sunLit));

           float microAO = mix(mix(rAO, gAO, gravelMix), sAO, snowBlend);
           float aoShade = clamp(vAO, 0.48, 1.0) * microAO;
           diffuseColor.rgb = mix(groundCol, snowCol, snowBlend) * aoShade;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float baseR = mix(rRough, gRough, gravelMix);
           float rockR = clamp(0.62 + baseR * 0.36 - dampMask * 0.24, 0.32, 0.98);
           float snowR = clamp(0.28 + sRough * 0.26, 0.24, 0.62);
           // Micro-sparkle snow crystal glint under direct sunlight!
           float glSeed = kHash2(floor(vW.xz * 26.0));
           vec3 vDirG = normalize(cameraPosition - vW);
           vec3 hVecG = normalize(vDirG + uSunDirMat);
           float sparkle = step(0.986, glSeed) * pow(max(dot(nw, hVecG), 0.0), 18.0) * snowBlend * sunLit;
           float roughnessFactor = mix(rockR, max(0.08, snowR - sparkle * 0.45), snowBlend);`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `// GPU-Gems Whiteout world-space triplanar normal blend (ZERO cliff stretching or dFdx singularities!)
           // Bumps are smaller than a pixel far away, so distant slopes use the mesh normal
           float bump = 1.0 - smoothstep(55.0, 105.0, distance(cameraPosition, vW));
           vec3 worldN = nw;
           if (bump > 0.0) {
             if (hasRock) {
               vec3 rn = vec3(0.0);
               if (bw.x > 0.0) {
                 vec3 t = textureGrad(rockNor, uvX, gx.zy * 0.13, gy.zy * 0.13).xyz * 2.0 - 1.0;
                 t.y *= uRockNorFlip;
                 t = vec3(t.xy * 0.85 + nw.zy, abs(t.z) * nw.x);
                 rn += t.zyx * bw.x;
               }
               if (bw.y > 0.0) {
                 vec3 t = textureGrad(rockNor, uvY, gx.xz * 0.13, gy.xz * 0.13).xyz * 2.0 - 1.0;
                 t.y *= uRockNorFlip;
                 t = vec3(t.xy * 0.85 + nw.xz, abs(t.z) * nw.y);
                 rn += t.xzy * bw.y;
               }
               if (bw.z > 0.0) {
                 vec3 t = textureGrad(rockNor, uvZ, gx.xy * 0.13, gy.xy * 0.13).xyz * 2.0 - 1.0;
                 t.y *= uRockNorFlip;
                 t = vec3(t.xy * 0.85 + nw.xy, abs(t.z) * nw.z);
                 rn += t * bw.z;
               }
               worldN = normalize(rn);
               if (gravelMix > 0.02) {
                 vec3 gn = textureGrad(gravelNor, gUv, gx.xz * 0.22, gy.xz * 0.22).xyz * 2.0 - 1.0;
                 gn.y *= uGravelNorFlip;
                 vec3 gWorld = normalize(vec3(gn.x * 0.72 + nw.x, abs(gn.z) * max(nw.y, 0.25), gn.y * 0.72 + nw.z));
                 worldN = normalize(mix(worldN, gWorld, gravelMix * 0.75));
               }
             }
             if (snowBlend > 0.02) {
               vec3 sn = textureGrad(snowNor, sUv, gx.xz * 0.15, gy.xz * 0.15).xyz * 2.0 - 1.0;
               sn.y *= uSnowNorFlip;
               vec3 sWorld = normalize(vec3(sn.x * 0.52 + nw.x, abs(sn.z) * max(nw.y, 0.3), sn.y * 0.52 + nw.z));
               worldN = normalize(mix(worldN, sWorld, snowBlend * 0.78));
             }
             worldN = normalize(mix(nw, worldN, bump));
           }
           normal = normalize(mat3(viewMatrix) * worldN);`
        );
  };
  return m;
};

/* ---------- Layered 2K KTX2 Asphalt Highway Material (for Ch 2 NH-1D) ---------- */
G.asphaltMaterial = () => {
  const m = new T.MeshStandardMaterial({ roughness: 0.88, metalness: 0.04, side: T.DoubleSide, envMapIntensity: 0.85 });
  m.userData.isSharedTex = true;
  m.customProgramCacheKey = () => 'kargil-asphalt-pbr-v1';

  const aDiff = loadTerrainMapPair('asphalt', 'Diffuse', true);
  const aNor = loadTerrainMapPair('asphalt', 'nor_gl', false);
  const aArmh = loadTerrainMapPair('asphalt', 'armh', false);
  const gDiff = loadTerrainMapPair('gravel', 'Diffuse', true);

  const uniforms = {
    asphaltMap: { value: aDiff.texture },
    asphaltNor: { value: aNor.texture },
    asphaltArmh: { value: aArmh.texture },
    shoulderMap: { value: gDiff.texture },
    uAsphNorFlip: { value: aNor.isKtx ? -1.0 : 1.0 },
    uHasAsphArmh: { value: aArmh.isKtx ? 1.0 : 0.0 },
  };
  subscribeMap(aDiff, (tex) => { uniforms.asphaltMap.value = tex; });
  subscribeMap(aNor, (tex, isKtx) => { uniforms.asphaltNor.value = tex; uniforms.uAsphNorFlip.value = isKtx ? -1.0 : 1.0; });
  subscribeMap(aArmh, (tex, isKtx) => { uniforms.asphaltArmh.value = tex; uniforms.uHasAsphArmh.value = isKtx ? 1.0 : 0.0; });
  subscribeMap(gDiff, (tex) => { uniforms.shoulderMap.value = tex; });

  m.onBeforeCompile = (s) => {
    G.bindLiveFog(s);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader =
      'varying vec2 vRoadUv;\nvarying vec3 vRoadW;\n' +
      s.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvRoadUv = uv;\nvRoadW = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    s.fragmentShader =
      `uniform sampler2D asphaltMap, asphaltNor, asphaltArmh, shoulderMap;
       uniform float uAsphNorFlip, uHasAsphArmh;
       varying vec2 vRoadUv;
       varying vec3 vRoadW;
       float rHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\n` +
      s.fragmentShader
        .replace(
          '#include <map_fragment>',
          `vec2 tUv = vec2(vRoadUv.x * 2.2, vRoadUv.y * 0.24);
           vec3 ac = texture2D(asphaltMap, tUv).rgb * 0.72;
           vec3 sh = texture2D(shoulderMap, tUv * 1.4).rgb;
           vec3 arm = texture2D(asphaltArmh, tUv).rgb;
           float roadAO = uHasAsphArmh > 0.5 ? mix(0.6, 1.0, arm.r) : 1.0;
           float aRough = uHasAsphArmh > 0.5 ? arm.g : arm.r;
           // Dusty gravel shoulder drift on outer 18% of road edges
           float edgeDist = abs(vRoadUv.x - 0.5) * 2.0;
           float dirtEdge = smoothstep(0.68, 0.99, edgeDist);
           // Worn darker wheel-rut tracks inside each lane
           float rut = exp(-pow((abs(vRoadUv.x - 0.5) - 0.22) * 11.0, 2.0));
           vec3 col = mix(ac * (1.0 - rut * 0.16), sh * 0.9, dirtEdge * 0.82) * roadAO;
           // Weathered painted yellow center dashes + faint white edge lines (lit by scene & fog!)
           float dashMask = smoothstep(0.025, 0.012, abs(vRoadUv.x - 0.5)) * step(0.45, fract(vRoadUv.y * 0.085));
           float sideLine = smoothstep(0.024, 0.01, abs(edgeDist - 0.82));
           float paintWear = smoothstep(0.18, 0.65, rHash(floor(vRoadUv * vec2(80.0, 14.0))) * 0.4 + ac.r * 1.2);
           col = mix(col, vec3(0.84, 0.68, 0.26), dashMask * paintWear * 0.85);
           col = mix(col, vec3(0.82, 0.80, 0.76), sideLine * paintWear * 0.45);
           diffuseColor.rgb = col;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = clamp(mix(0.48 + aRough * 0.42 - rut * 0.14, 0.94, dirtEdge), 0.32, 0.98);`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `vec3 rn = texture2D(asphaltNor, tUv).xyz * 2.0 - 1.0;
           rn.y *= uAsphNorFlip;
           normal = normalize(mat3(viewMatrix) * normalize(vec3(rn.x * 0.55, abs(rn.z), rn.y * 0.55)));`
        );
  };
  return m;
};

/* ---------- Quantized 4x4 Chunked Seamless Mountains (Frustum Culling + Early-Z + 4x smaller normals/AO!) ---------- */
G.terrain = (size = 160, height = 30, rawN = 144, options = {}) => {
  const {
    seedX = 3,
    seedZ = 7,
    snowLine = height * 0.4,
    erosionSteps = 18,
    heightFn = null,
    usePbr = true,
    chunksPerSide = 4,
    extraRowsZ = 0, // Rows of chunks added on the +Z side; the origin stays where it was
    crags = null, // { minX, maxX, minZ, maxZ, height?, quiet?(x, z) }: rough rock outside this rectangle
  } = options;

  const N = Math.ceil(rawN / chunksPerSide) * chunksPerSide;
  const W = N + 1;
  const NZ = N + (N / chunksPerSide) * extraRowsZ;
  const WZ = NZ + 1;
  const cell = size / N;
  const h = new Float32Array(W * WZ);
  for (let j = 0; j < WZ; j++) {
    for (let i = 0; i < W; i++) {
      const xNorm = i / N;
      const zNorm = j / N;
      if (heightFn) {
        h[j * W + i] = heightFn((xNorm - 0.5) * size, (zNorm - 0.5) * size, ridged);
      } else {
        const d = Math.hypot(xNorm - 0.5, zNorm - 0.6);
        h[j * W + i] =
          ridged(xNorm * 4 + seedX, zNorm * 4 + seedZ) *
          height *
          Math.min(1, Math.max(0.08, (d - 0.08) * 2.6));
      }
    }
  }
  const talus = cell * 0.9;
  for (let k = 0; k < erosionSteps; k++) {
    for (let j = 1; j < NZ; j++) {
      for (let i = 1; i < N; i++) {
        const a = j * W + i;
        for (const b of [a - 1, a + 1, a - W, a + W]) {
          const d = h[a] - h[b];
          if (d > talus) {
            const m = (d - talus) * 0.12;
            h[a] -= m;
            h[b] += m;
          }
        }
      }
    }
  }

  if (crags) {
    const { minX, maxX, minZ, maxZ, height: rise = 9, quiet = null } = crags;
    for (let j = 0; j < WZ; j++) {
      for (let i = 0; i < W; i++) {
        const x = (i / N - 0.5) * size;
        const z = (j / N - 0.5) * size;
        const outside = Math.hypot(Math.max(0, minX - x, x - maxX), Math.max(0, minZ - z, z - maxZ));
        if (outside < 3 || (quiet && quiet(x, z))) continue;
        const fade = T.MathUtils.smoothstep(outside, 3, 20);
        h[j * W + i] += (ridged(x * 0.034 + 7.3, z * 0.034 + 2.9) - 0.32) * rise * fade;
      }
    }
  }

  // Multi-scale baked valley/crevice AO quantized to Uint8Array (4x smaller VRAM!)
  const aoQ = new Uint8Array(W * WZ);
  const sampleH = (i, j) => h[Math.max(0, Math.min(NZ, j)) * W + Math.max(0, Math.min(N, i))];
  for (let j = 0; j < WZ; j++) {
    for (let i = 0; i < W; i++) {
      const center = h[j * W + i];
      let occ = 0;
      for (const [r, w] of [[1, 0.16], [3, 0.11], [6, 0.065]]) {
        const avg = (sampleH(i - r, j) + sampleH(i + r, j) + sampleH(i, j - r) + sampleH(i, j + r)) * 0.25;
        occ += Math.max(0, avg - center) * w;
      }
      const val = Math.max(0.46, Math.min(1.0, 1.0 - occ));
      aoQ[j * W + i] = Math.round(val * 255);
    }
  }

  // Compute exact seamless world normals across FULL heightmap & quantize to Int8Array (4x smaller!)
  const norQ = new Int8Array(W * WZ * 3);
  for (let j = 0; j < WZ; j++) {
    for (let i = 0; i < W; i++) {
      const nx = sampleH(i - 1, j) - sampleH(i + 1, j);
      const ny = 2.0 * cell;
      const nz = sampleH(i, j - 1) - sampleH(i, j + 1);
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (j * W + i) * 3;
      norQ[idx] = Math.max(-127, Math.min(127, Math.round(nx * inv * 127)));
      norQ[idx + 1] = Math.max(-127, Math.min(127, Math.round(ny * inv * 127)));
      norQ[idx + 2] = Math.max(-127, Math.min(127, Math.round(nz * inv * 127)));
    }
  }

  const mat = G.rockMaterial(snowLine, usePbr);
  const group = new T.Group();
  group.name = 'chunked-terrain';
  const segsPerChunk = N / chunksPerSide;
  const cw = segsPerChunk + 1;
  const chunks = [];

  for (let cj = 0; cj < chunksPerSide + extraRowsZ; cj++) {
    for (let ci = 0; ci < chunksPerSide; ci++) {
      const startI = ci * segsPerChunk;
      const startJ = cj * segsPerChunk;
      const pos = new Float32Array(cw * cw * 3);
      const nor = new Int8Array(cw * cw * 3);
      const ao = new Uint8Array(cw * cw);
      const indices = new Uint16Array(segsPerChunk * segsPerChunk * 6);

      for (let lj = 0; lj < cw; lj++) {
        const gj = startJ + lj;
        const wz = (gj / N - 0.5) * size;
        for (let li = 0; li < cw; li++) {
          const gi = startI + li;
          const wx = (gi / N - 0.5) * size;
          const lIdx = lj * cw + li;
          const gIdx = gj * W + gi;
          pos[lIdx * 3] = wx;
          pos[lIdx * 3 + 1] = h[gIdx];
          pos[lIdx * 3 + 2] = wz;
          nor[lIdx * 3] = norQ[gIdx * 3];
          nor[lIdx * 3 + 1] = norQ[gIdx * 3 + 1];
          nor[lIdx * 3 + 2] = norQ[gIdx * 3 + 2];
          ao[lIdx] = aoQ[gIdx];
        }
      }

      let ptr = 0;
      for (let lj = 0; lj < segsPerChunk; lj++) {
        for (let li = 0; li < segsPerChunk; li++) {
          const a = lj * cw + li;
          const b = a + 1;
          const c = a + cw;
          const d = c + 1;
          indices[ptr++] = a;
          indices[ptr++] = c;
          indices[ptr++] = b;
          indices[ptr++] = b;
          indices[ptr++] = c;
          indices[ptr++] = d;
        }
      }

      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new T.BufferAttribute(nor, 3, true));
      geo.setAttribute('aAO', new T.BufferAttribute(ao, 1, true));
      geo.setIndex(new T.BufferAttribute(indices, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();

      const mesh = new T.Mesh(geo, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      group.add(mesh);
      chunks.push(mesh);
    }
  }

  group.userData.chunks = chunks;
  /* What a boot or bullet meets here; follows the layers in rockMaterial. */
  group.userData.surfaceAt = (x, z) => {
    const at = group.userData.heightAt;
    const y = at(x, z);
    const flat = 1 / Math.hypot(1, at(x + 0.5, z) - at(x - 0.5, z), at(x, z + 0.5) - at(x, z - 0.5));
    if (y > snowLine - 1 && flat > 0.62) return 'snow';
    return flat > 0.75 && y < snowLine * 0.6 ? 'gravel' : 'rock';
  };
  group.userData.heightAt = (x, z) => {
    const clamp = (v, n) => Math.max(0, Math.min(n - 0.001, (v / size + 0.5) * N));
    const u = clamp(x, N);
    const v = clamp(z, NZ);
    const i = u | 0;
    const j = v | 0;
    const f = u - i;
    const g = v - j;
    const a = j * W + i;
    return (h[a] * (1 - f) + h[a + 1] * f) * (1 - g) + (h[a + W] * (1 - f) + h[a + W + 1] * f) * g;
  };
  return group;
};

/* ---------- Distant mountains: real ridged slopes, with snow placed per pixel by height and steepness ---------- */
function mountainMaterial(snowY) {
  const m = new T.MeshStandardMaterial({ roughness: 0.95, metalness: 0, envMapIntensity: 0.5 });
  m.customProgramCacheKey = () => 'kargil-mountain-v1';
  m.onBeforeCompile = (s) => {
    G.bindLiveFog(s);
    s.uniforms.uSnowY = { value: snowY };
    s.vertexShader = 'varying vec3 vPW, vPN;\n' + s.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvPW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPN = mat3(modelMatrix) * objectNormal;'
    );
    s.fragmentShader = `uniform float uSnowY;
      varying vec3 vPW, vPN;
      float pHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float pNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(pHash(i),pHash(i+vec2(1,0)),f.x),mix(pHash(i+vec2(0,1)),pHash(i+vec2(1,1)),f.x),f.y);}
      ` + s.fragmentShader.replace(
      '#include <map_fragment>',
      `vec2 pq = vPW.xz + vPW.y * vec2(0.6, 0.35);
       float pn = pNoise(pq * 0.05) * 0.5 + pNoise(pq * 0.13) * 0.3 + pNoise(pq * 0.37) * 0.2;
       float steep = normalize(vPN).y + (pn - 0.5) * 0.5;
       float snow = smoothstep(uSnowY - 16.0, uSnowY + 16.0, vPW.y + (pn - 0.5) * 60.0) * smoothstep(0.42, 0.66, steep);
       float bands = 0.88 + 0.12 * sin(vPW.y * 0.34 + pn * 7.0);
       vec3 stone = mix(vec3(0.17, 0.17, 0.19), vec3(0.34, 0.31, 0.29), pn) * bands;
       diffuseColor.rgb = mix(stone, vec3(0.82, 0.86, 0.93), snow);`
    );
  };
  return m;
}

const packNormal = (out, k, hL, hR, hD, hU, step) => {
  const nx = hL - hR, ny = 2 * step, nz = hD - hU;
  const inv = 127 / Math.hypot(nx, ny, nz);
  out[k] = Math.round(nx * inv);
  out[k + 1] = Math.round(ny * inv);
  out[k + 2] = Math.round(nz * inv);
};

/* (cols+1) x (rows+1) patch; place(u, v) returns [x, z] and must turn anticlockwise seen from above. */
function mountainPatch(cols, rows, place, heightAt, material) {
  const count = (cols + 1) * (rows + 1);
  const pos = new Float32Array(count * 3);
  const nor = new Int8Array(count * 3);
  const idx = [];
  for (let j = 0, k = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++, k += 3) {
      const [x, z] = place(i / cols, j / rows);
      pos[k] = x;
      pos[k + 1] = heightAt(x, z);
      pos[k + 2] = z;
      packNormal(nor, k, heightAt(x - 2.5, z), heightAt(x + 2.5, z), heightAt(x, z - 2.5), heightAt(x, z + 2.5), 2.5);
      if (i < cols && j < rows) {
        const a = j * (cols + 1) + i;
        const c = a + cols + 1;
        idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new T.BufferAttribute(nor, 3, true));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return new T.Mesh(geo, material);
}

/* Two rings of peaks around the map, cut into wedges so those behind the camera are skipped. */
G.horizonPeaks = (radius = 330, peakHeight = 140) => {
  const group = new T.Group();
  const WEDGES = 6;
  for (const [inner, outer, peak, seed, base] of [
    [radius * 0.74, radius * 1.06, peakHeight * 0.74, 4.7, -24],
    [radius * 1.02, radius * 1.5, peakHeight * 1.28, 11.3, -30],
  ]) {
    const material = mountainMaterial(base + peak * 0.42);
    const heightAt = (x, z) => {
      const t = (Math.hypot(x, z) - inner) / (outer - inner);
      const envelope = T.MathUtils.smoothstep(t, 0, 0.6) * (1 - 0.3 * T.MathUtils.smoothstep(t, 0.75, 1));
      const massif = noise(x * 0.008 + seed, z * 0.008 - seed);
      return base + peak * envelope * (0.18 + massif * 0.42 + ridged(x * 0.011 + seed, z * 0.011 + seed * 0.6) * 0.8);
    };
    for (let w = 0; w < WEDGES; w++) {
      const place = (u, v) => {
        const a = (-(w + u) / WEDGES) * Math.PI * 2;
        const r = inner + (outer - inner) * v;
        return [Math.cos(a) * r, Math.sin(a) * r];
      };
      group.add(mountainPatch(44, 20, place, heightAt, material));
    }
  }
  return group;
};

/* A named mountain in the middle distance. peaks: [{ x, z, r, h }] */
G.massif = (peaks, { snowY = 45, seed = 0, cell = 3.2 } = {}) => {
  const DEPTH = 0.75; // Narrower along Z, as a ridge seen from the front
  const minX = Math.min(...peaks.map((p) => p.x - p.r)), maxX = Math.max(...peaks.map((p) => p.x + p.r));
  const minZ = Math.min(...peaks.map((p) => p.z - p.r * DEPTH)), maxZ = Math.max(...peaks.map((p) => p.z + p.r * DEPTH));
  const heightAt = (x, z) => {
    let top = 0;
    for (const p of peaks) {
      const d = Math.hypot(x - p.x, (z - p.z) / DEPTH) / p.r;
      if (d < 1) top = Math.max(top, p.h * Math.pow(1 - d, 1.12));
    }
    const rough = ridged(x * 0.021 + seed, z * 0.021 + seed * 1.7);
    return top * (0.72 + rough * 0.6) + rough * 6 - 14;
  };
  const cols = Math.ceil((maxX - minX) / cell), rows = Math.ceil((maxZ - minZ) / cell);
  return mountainPatch(cols, rows, (u, v) => [minX + (maxX - minX) * u, minZ + (maxZ - minZ) * v], heightAt, mountainMaterial(snowY));
};

const seededRandom = (seed) => {
  let v = (Math.floor(seed) * 7919 + 17) % 2147483647;
  return () => (v = (v * 16807) % 2147483647) / 2147483647;
};

/* A rock split along flat faces, like frost-shattered granite. */
G.rockGeometry = (r = 1, detail = 8, seed = 1, flatten = 0.74) => {
  let geo = new T.IcosahedronGeometry(1, detail);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo);
  const rnd = seededRandom(seed);
  for (let i = 0; i < 6; i++) rnd();
  const cuts = Array.from({ length: 13 }, () => {
    const y = rnd() * 2 - 1;
    const a = rnd() * Math.PI * 2;
    const k = Math.sqrt(1 - y * y);
    return { n: new T.Vector3(Math.cos(a) * k, y, Math.sin(a) * k), d: 0.68 + rnd() * 0.26 };
  });
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const ao = new Uint8Array(p.count);
  const v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (let pass = 0; pass < 2; pass++) {
      for (const c of cuts) {
        const over = v.dot(c.n) - c.d;
        if (over > 0) v.addScaledVector(c.n, -over);
      }
    }
    v.multiplyScalar(1.06 + (ridged(v.x * 1.7 + seed, v.y * 1.7 + v.z * 1.3 + 4.1) - 0.35) * 0.17);
    ao[i] = Math.round(T.MathUtils.clamp(0.76 + v.y * 0.3, 0.52, 1) * 255);
    v.set(v.x * r, v.y * r * flatten, v.z * r);
    p.setXYZ(i, v.x, v.y, v.z);
    uv[i * 2] = (v.x + v.z * 0.6) * 0.8;
    uv[i * 2 + 1] = (v.y + v.z * 0.6) * 0.8;
  }
  geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
  geo.setAttribute('aAO', new T.BufferAttribute(ao, 1, true));
  geo.computeVertexNormals();
  return geo;
};

let boulderSeed = 0;
G.boulder = (r = 1, mat = null) => {
  const m = new T.Mesh(G.rockGeometry(r, 8, ++boulderSeed % 40), mat || G.rockMaterial(14, true));
  m.castShadow = m.receiveShadow = true;
  return m;
};

/* Large outcrops on the slopes around the map. They have no collision, so `inner` must be
   the playable rectangle. */
G.crags = (heightAt, { inner, area, n = 44, mat, exclude = null }) => {
  const group = new T.Group();
  const lists = [[], []];
  const half = area / 2 - 6;
  const o = new T.Object3D();
  let placed = 0;
  for (let t = 0; placed < n && t < n * 14; t++) {
    const x = (Math.random() * 2 - 1) * half;
    const z = (Math.random() * 2 - 1) * half;
    const s = 1.8 + Math.random() * Math.random() * 4.4;
    const gap = s * 1.6 + 2; // Clear of anyone standing at the edge
    if (x > inner.minX - gap && x < inner.maxX + gap && z > inner.minZ - gap && z < inner.maxZ + gap) continue;
    if (exclude && exclude(x, z)) continue;
    const y = heightAt(x, z);
    const slope = Math.hypot(heightAt(x + 1.5, z) - y, heightAt(x, z + 1.5) - y) / 1.5;
    if (slope < 0.3 && Math.random() < 0.7) continue;
    o.position.set(x, y - s * 0.12, z);
    o.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * 6.28, (Math.random() - 0.5) * 0.5);
    o.scale.set(s * (0.9 + Math.random() * 0.5), s * (0.8 + Math.random() * 0.9), s);
    o.updateMatrix();
    lists[placed % 2].push(o.matrix.clone());
    placed++;
  }
  lists.forEach((list, k) => {
    if (!list.length) return;
    const im = new T.InstancedMesh(G.rockGeometry(1, 6, 51 + k, 0.9), mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  });
  return group;
};

/* Low snow banks on the sheltered side of cover, plus `n` loose ones. Ground below minY stays bare. */
G.snowDrifts = (heightAt, obstacles, { minY = 0, n = 24, bounds }) => {
  const spots = obstacles
    .filter((o) => !o.isRoof && heightAt(o.x, o.z) > minY)
    .map((o) => ({ x: o.x + o.r * 0.75, z: o.z + o.r * 0.3, r: o.r * (1.1 + Math.random() * 0.4) }));
  for (let i = 0; i < n; i++) {
    const x = T.MathUtils.lerp(bounds.minX, bounds.maxX, Math.random());
    const z = T.MathUtils.lerp(bounds.minZ, bounds.maxZ, Math.random());
    if (heightAt(x, z) > minY) spots.push({ x, z, r: 1.2 + Math.random() * 2.2 });
  }

  const RINGS = 6, SEGS = 18;
  const pos = [], col = [], idx = [];
  for (let j = 0; j <= RINGS; j++) {
    const d = j / RINGS;
    for (let i = 0; i <= SEGS; i++) {
      const a = (-i / SEGS) * Math.PI * 2;
      pos.push(Math.cos(a) * d, Math.pow(1 - d * d, 2) * 0.24, Math.sin(a) * d);
      col.push(1, 1, 1, 1 - Math.pow(d, 2.2));
      if (j < RINGS && i < SEGS) {
        const p = j * (SEGS + 1) + i;
        const q = p + SEGS + 1;
        idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(col, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new T.MeshStandardMaterial({
    color: 0xdde4ee,
    roughness: 0.7,
    envMapIntensity: 0.6,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const im = new T.InstancedMesh(geo, mat, Math.max(1, spots.length));
  const o = new T.Object3D();
  const up = new T.Vector3(0, 1, 0);
  const normal = new T.Vector3();
  const tilt = new T.Quaternion();
  spots.forEach((s, i) => {
    normal.set(heightAt(s.x - 0.8, s.z) - heightAt(s.x + 0.8, s.z), 1.6, heightAt(s.x, s.z - 0.8) - heightAt(s.x, s.z + 0.8)).normalize();
    o.position.set(s.x, heightAt(s.x, s.z) + 0.02, s.z);
    o.quaternion.setFromAxisAngle(up, Math.random() * 0.6 - 0.3).premultiply(tilt.setFromUnitVectors(up, normal));
    o.scale.set(s.r * 1.5, s.r * 0.8, s.r);
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
  });
  im.count = spots.length;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
};

/* ---------- Quadrant-Chunked 3-Variant PBR Scree Rocks (Frustum-Culled!) ---------- */
G.screeRocks = (heightAt, n = 420, area = 170, excludeFn = null) => {
  const group = new T.Group();
  const rDiff = loadTerrainMapPair('rock', 'Diffuse', true);
  const rNor = loadTerrainMapPair('rock', 'nor_gl', false);
  const mat = new T.MeshStandardMaterial({
    color: 0xa2988c,
    map: rDiff.texture,
    normalMap: rNor.texture,
    normalScale: new T.Vector2(0.85, 0.85),
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });
  mat.userData.isSharedTex = true;
  subscribeMap(rDiff, (tex) => { mat.map = tex; mat.needsUpdate = true; });
  subscribeMap(rNor, (tex) => { mat.normalMap = tex; mat.needsUpdate = true; });

  const variants = [0, 1, 2].map((seed) => G.rockGeometry(0.34, 2, 60 + seed, 0.5 + seed * 0.12));

  // 4 spatial quadrants -> frustum culls ~65% of scree rocks automatically!
  const qBuckets = Array.from({ length: 4 }, () => [[], [], []]);
  const o = new T.Object3D();
  let placed = 0;
  for (let t = 0; placed < n && t < n * 5; t++) {
    const x = (Math.random() - 0.5) * area;
    const z = (Math.random() - 0.5) * area;
    if (excludeFn && excludeFn(x, z)) continue;
    const y = heightAt(x, z);
    const q = (x >= 0 ? 1 : 0) + (z >= 0 ? 2 : 0);
    const vi = placed % variants.length;
    qBuckets[q][vi].push({
      x, y: y + 0.015, z,
      rx: (Math.random() - 0.5) * 0.8,
      ry: Math.random() * Math.PI * 2,
      rz: (Math.random() - 0.5) * 0.8,
      s: 0.4 + Math.pow(Math.random(), 3) * 2.6, // Mostly rubble, a few big stones
      tint: 0.78 + Math.random() * 0.34,
    });
    placed++;
  }

  const c = new T.Color();
  for (let q = 0; q < 4; q++) {
    for (let vi = 0; vi < variants.length; vi++) {
      const list = qBuckets[q][vi];
      if (!list.length) continue;
      const im = new T.InstancedMesh(variants[vi], mat, list.length);
      im.receiveShadow = true;
      im.castShadow = false;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        o.position.set(it.x, it.y, it.z);
        o.rotation.set(it.rx, it.ry, it.rz);
        o.scale.setScalar(it.s);
        o.updateMatrix();
        im.setMatrixAt(i, o.matrix);
        c.setRGB(it.tint, it.tint * 0.98, it.tint * 0.94);
        im.setColorAt(i, c);
      }
      im.count = list.length;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    }
  }
  return group;
};

/* Helper for callers expecting flat list */
G._unusedPlaceholder = [];

/* ---------- Unified Glacial Water Shader (Fresnel sky reflection, sun glint, foam & height fog!) ---------- */
G.glacialWater = (geo, { flowDir = new T.Vector2(1.0, 0.0), speed = 1.35, deepColor = 0x1a384a, shallowColor = 0x5c96ab } = {}) => {
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: G.time,
      uFlowDir: { value: flowDir.clone().normalize() },
      uSpeed: { value: speed },
      uDeepCol: { value: new T.Color(deepColor) },
      uShallowCol: { value: new T.Color(shallowColor) },
      fogDensity: G.fogUniforms.fogDensity,
      uFogBaseY: G.fogUniforms.uFogBaseY,
      uFogHeightFalloff: G.fogUniforms.uFogHeightFalloff,
      uFogGroundColor: G.fogUniforms.uFogGroundColor,
      uFogHorizonColor: G.fogUniforms.uFogHorizonColor,
      uSunDir: G.fogUniforms.uSunDir,
      uSunScatterColor: G.fogUniforms.uSunScatterColor,
      uSunScatterPower: G.fogUniforms.uSunScatterPower,
      uSunScatterStrength: G.fogUniforms.uSunScatterStrength,
    },
    vertexShader: `varying vec2 vUv; varying vec3 vW;
      void main(){
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `uniform float uTime, uSpeed, fogDensity;
      uniform vec2 uFlowDir;
      uniform vec3 uDeepCol, uShallowCol;
      varying vec2 vUv; varying vec3 vW;
      ${G.heightFogGLSL()}
      float wHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float wNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(wHash(i),wHash(i+vec2(1,0)),f.x),mix(wHash(i+vec2(0,1)),wHash(i+vec2(1,1)),f.x),f.y);}
      float fbmW(vec2 p){return wNoise(p)*0.55 + wNoise(p*2.17 + 3.4)*0.30 + wNoise(p*4.41 - 1.2)*0.15;}
      void main(){
        vec2 t1 = uFlowDir * (uTime * uSpeed);
        vec2 t2 = uFlowDir * (uTime * uSpeed * 0.65) + vec2(0.0, uTime * 0.22);
        vec2 p = vW.xz * 0.42;
        float hC = fbmW(p + t1) + 0.55 * fbmW(p * 1.4 - t2);
        float hX = fbmW(p + vec2(0.12, 0.0) + t1) + 0.55 * fbmW(p * 1.4 + vec2(0.12, 0.0) - t2);
        float hZ = fbmW(p + vec2(0.0, 0.12) + t1) + 0.55 * fbmW(p * 1.4 + vec2(0.0, 0.12) - t2);
        vec3 n = normalize(vec3((hC - hX) * 2.4, 1.0, (hC - hZ) * 2.4));

        vec3 vDir = normalize(cameraPosition - vW);
        float ndv = max(dot(n, vDir), 0.02);
        float fresnel = pow(1.0 - ndv, 3.2);
        vec3 reflDir = reflect(-vDir, n);
        vec3 skyRefl = mix(uFogGroundColor, uFogHorizonColor, clamp(reflDir.y * 1.4 + 0.25, 0.0, 1.0));
        vec3 hVec = normalize(vDir + uSunDir);
        float sunSpec = pow(max(dot(n, hVec), 0.0), 110.0) * 1.45;
        float wideGlint = pow(max(dot(n, hVec), 0.0), 18.0) * 0.22;

        float edgeDist = min(vUv.y, 1.0 - vUv.y) * 2.0;
        float shoreFoam = smoothstep(0.32, 0.02, edgeDist) * smoothstep(0.42, 0.78, hC);
        float crestFoam = smoothstep(0.95, 1.28, hC) * 0.75;
        vec3 waterCol = mix(uDeepCol, uShallowCol, clamp(1.0 - edgeDist * 0.55, 0.0, 1.0));
        waterCol = mix(waterCol, skyRefl, clamp(fresnel * 0.68, 0.0, 0.72));
        waterCol = mix(waterCol, vec3(0.86, 0.92, 0.97), clamp(shoreFoam + crestFoam, 0.0, 0.85));
        waterCol += uSunScatterColor * (sunSpec + wideGlint);

        waterCol = kargilApplyHeightFog(waterCol, vW, fogDensity);
        float alpha = smoothstep(0.0, 0.18, edgeDist) * (0.76 + 0.18 * fresnel + shoreFoam * 0.15);
        gl_FragColor = vec4(waterCol, clamp(alpha, 0.0, 0.95));
      }`,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return mesh;
};

/* Animated glacial mountain stream ribbon flowing under bridges / ravines. */
G.mountainStream = (heightAt, xMin = -90, xMax = 90, zCenter = 68, width = 8.5) => {
  const segX = 56;
  const geo = new T.PlaneGeometry(xMax - xMin, width, segX, 6).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  const cx = (xMin + xMax) * 0.5;
  for (let i = 0; i < p.count; i++) {
    const wx = p.getX(i) + cx;
    const wz = p.getZ(i) + zCenter + Math.sin(wx * 0.06) * 2.2;
    p.setXYZ(i, wx, heightAt(wx, wz) + 0.16, wz);
  }
  geo.computeVertexNormals();
  return G.glacialWater(geo, { flowDir: new T.Vector2(1.0, 0.0), speed: 1.4 });
};

/* ---------- Wind-Swaying Curved Grass & Alpha-Cutout Juniper Foliage Cards ---------- */
function windy(mat) {
  mat.onBeforeCompile = (s) => {
    G.bindLiveFog(s);
    s.uniforms.uTime = G.time;
    s.uniforms.uWind = G.wind;
    s.uniforms.uSunDirGrass = G.fogUniforms.uSunDir;
    s.vertexShader =
      'uniform float uTime;\nuniform float uWind;\nvarying float vBladeH;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vBladeH = clamp(position.y * 2.2, 0.0, 1.0);
         float wAmt = (sin(uTime * 2.7 + instanceMatrix[3][0] * 0.65 + instanceMatrix[3][2] * 0.45) + 0.52) * uWind;
         transformed.x += wAmt * position.y * position.y * 0.24;`
      );
  };
  return mat;
}

function makeJuniperCardTexture() {
  const key = '__juniper_card__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  // Crisp layered evergreen conifer needles radiating from twig center
  ctx.strokeStyle = '#3e3322';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(64, 118);
  ctx.lineTo(64, 24);
  ctx.stroke();
  for (let i = 0; i < 64; i++) {
    const t = i / 64;
    const cy = 108 - t * 84;
    const span = (1 - t * 0.68) * 52;
    const side = i % 2 === 0 ? 1 : -1;
    const angle = side * (0.65 + Math.random() * 0.55);
    ctx.strokeStyle = i % 3 === 0 ? '#4d6138' : i % 3 === 1 ? '#364a2b' : '#5f6f3e';
    ctx.lineWidth = 2.6 + Math.random() * 1.4;
    ctx.beginPath();
    ctx.moveTo(64, cy);
    ctx.lineTo(64 + Math.sin(angle) * span, cy - Math.cos(angle) * span * 0.42);
    ctx.stroke();
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
}

function scatter(geo, mat, n, area, heightAt, maxY, s0, s1, excludeFn = null, castShadow = true) {
  const mesh = new T.InstancedMesh(geo, mat, n);
  const o = new T.Object3D();
  const c = new T.Color();
  let count = 0;
  for (let t = 0; count < n && t < n * 6; t++) {
    const x = (Math.random() - 0.5) * area;
    const z = (Math.random() - 0.5) * area;
    const y = heightAt(x, z);
    if (y > maxY) continue;
    if (excludeFn && excludeFn(x, z, y)) continue;
    o.position.set(x, y - 0.03, z);
    o.rotation.y = Math.random() * Math.PI * 2;
    o.scale.setScalar(s0 + Math.random() * (s1 - s0));
    o.updateMatrix();
    mesh.setMatrixAt(count, o.matrix);
    const v = 0.85 + Math.random() * 0.28;
    c.setRGB(v, v * (0.95 + Math.random() * 0.08), v * 0.9);
    mesh.setColorAt(count, c);
    count++;
  }
  mesh.count = count;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

/* Dry alpine tussocks: leaning blades of mixed height, growing in clumps, in culled tiles. */
G.grass = (heightAt, n = 3000, area = 90, maxY = 8, excludeFn = null) => {
  const rnd = seededRandom(5);
  const blades = Array.from({ length: 8 }, (_, i) => {
    const tall = 0.24 + rnd() * 0.3;
    const lean = 0.08 + rnd() * 0.2;
    const g = new T.PlaneGeometry(0.05, tall, 1, 3);
    const pos = g.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k) + tall / 2;
      const t = y / tall;
      pos.setXYZ(k, pos.getX(k) * (1 - t * 0.9), y, t * t * lean);
      // Dark root to straw tip
      cols[k * 3] = 0.16 + t * 0.6;
      cols[k * 3 + 1] = 0.16 + t * 0.48;
      cols[k * 3 + 2] = 0.09 + t * 0.2;
    }
    g.setAttribute('color', new T.BufferAttribute(cols, 3));
    const a = (i / 8) * Math.PI * 2 + rnd() * 0.6;
    g.rotateY(a);
    g.translate(Math.sin(a) * 0.05, 0, Math.cos(a) * 0.05);
    g.computeVertexNormals();
    return g;
  });
  const geo = mergeGeometries(blades);
  const mat = windy(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: T.DoubleSide, envMapIntensity: 0.5 }));

  const TILES = 4;
  const tiles = Array.from({ length: TILES * TILES }, () => []);
  for (let t = 0, count = 0; count < n && t < n * 10; t++) {
    const x = (Math.random() - 0.5) * area;
    const z = (Math.random() - 0.5) * area;
    if (noise(x * 0.16 + 40, z * 0.16 + 40) < 0.45 + Math.random() * 0.15) continue;
    const y = heightAt(x, z);
    if (y > maxY || (excludeFn && excludeFn(x, z, y))) continue;
    const i = Math.min(TILES - 1, Math.floor((x / area + 0.5) * TILES));
    const j = Math.min(TILES - 1, Math.floor((z / area + 0.5) * TILES));
    tiles[j * TILES + i].push([x, y, z]);
    count++;
  }
  const group = new T.Group();
  const o = new T.Object3D();
  const c = new T.Color();
  for (const tile of tiles) {
    if (!tile.length) continue;
    const im = new T.InstancedMesh(geo, mat, tile.length);
    tile.forEach(([x, y, z], i) => {
      o.position.set(x, y - 0.03, z);
      o.rotation.y = Math.random() * Math.PI * 2;
      const s = 0.7 + Math.random() * 0.9;
      o.scale.set(s, s * (0.75 + Math.random() * 0.5), s);
      o.updateMatrix();
      im.setMatrixAt(i, o.matrix);
      const green = noise(x * 0.05 + 9, z * 0.05 + 3); // Greener hollows, straw elsewhere
      const v = 0.8 + Math.random() * 0.35;
      im.setColorAt(i, c.setRGB(v * (1.05 - green * 0.3), v, v * (0.95 - green * 0.15)));
    });
    im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  return group;
};

G.junipers = (heightAt, n = 60, area = 110, maxY = 7, excludeFn = null) => {
  const wood = [];
  const cards = [];
  (function branch(m, len, r, d) {
    const cyl = new T.CylinderGeometry(r * 0.6, r, len, 6).translate(0, len / 2, 0).applyMatrix4(m);
    wood.push(cyl);
    const tip = m.clone().multiply(new T.Matrix4().makeTranslation(0, len, 0));
    if (!d) {
      // Crossed alpha-cutout needle branch cards instead of icosahedron blobs!
      for (let k = 0; k < 2; k++) {
        const card = new T.PlaneGeometry(0.68, 0.68);
        card.rotateY((k * Math.PI) / 2);
        card.rotateX(-0.25);
        card.translate(0, 0.12, 0);
        card.applyMatrix4(tip);
        cards.push(card);
      }
      return;
    }
    for (let i = 0; i < 3; i++) {
      branch(
        tip
          .clone()
          .multiply(new T.Matrix4().makeRotationY(i * 2.1 + d * 0.4))
          .multiply(new T.Matrix4().makeRotationZ(0.68)),
        len * 0.74,
        r * 0.62,
        d - 1
      );
    }
  })(new T.Matrix4(), 0.72, 0.105, 3);

  const g = new T.Group();
  const woodTex = G.woodTextures();
  const woodMat = windy(
    new T.MeshStandardMaterial({
      color: 0x6b523b,
      map: woodTex.map,
      normalMap: woodTex.normalMap,
      roughness: 0.96,
    })
  );
  const leafMat = windy(
    new T.MeshStandardMaterial({
      map: makeJuniperCardTexture(),
      alphaTest: 0.38,
      side: T.DoubleSide,
      roughness: 0.92,
      envMapIntensity: 0.45,
    })
  );

  const origRand = Math.random;
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [geo, mat, doShadow] of [
    [mergeGeometries(wood), woodMat, true],
    [mergeGeometries(cards), leafMat, true],
  ]) {
    seed = 1;
    Math.random = rnd;
    g.add(scatter(geo, mat, n, area, heightAt, maxY, 0.55, 1.2, excludeFn, doShadow));
    Math.random = origRand;
  }
  return g;
};

/* Places a dome at the far plane, centred on the camera. */
const SKY_VERTEX = `varying vec3 vDir;
  void main(){
    vDir = position;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position.z = gl_Position.w * 0.99999;
  }`;

/* ---------- Cloud Dome: ray-marched once into a sky map, then a single texture read per pixel ---------- */
G.clouds = (sunDir, { cover = 0.48, light = 1, shade = 1 } = {}) => {
  const SIZE = 1024;
  const target = new T.WebGLRenderTarget(SIZE, SIZE, { type: T.HalfFloatType, depthBuffer: false });
  let baked = false;

  const bake = (renderer) => {
    const material = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        sun: { value: sunDir.clone() },
        uSunCol: G.fogUniforms.uSunScatterColor,
        uSkyCol: G.fogUniforms.uFogHorizonColor,
        uCover: { value: cover },
        uLight: { value: light },
        uShade: { value: shade },
      },
      vertexShader: 'varying vec2 v;void main(){v=uv*2.-1.;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `uniform vec3 sun, uSunCol, uSkyCol;
        uniform float uCover, uLight, uShade;
        varying vec2 v;
        float h3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
        float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
          return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1)),f.x),f.y),f.z);}
        float layer(float y){
          float h = (y - 38.0) / 28.0;
          return smoothstep(0.0, 0.22, h) * (1.0 - smoothstep(0.45, 1.0, h));
        }
        float dens(vec3 p){
          float env = layer(p.y);
          if(env <= 0.0) return 0.0;
          vec3 q = p * vec3(0.052, 0.075, 0.052) + 31.7;
          float n = n3(q) * 0.52 + n3(q * 2.1 + 5.2) * 0.26 + n3(q * 4.3 + 9.1) * 0.14 + n3(q * 8.7 + 2.3) * 0.08;
          return smoothstep(1.0 - uCover, 1.26 - uCover, n) * env;
        }
        float densCoarse(vec3 p){
          vec3 q = p * vec3(0.052, 0.075, 0.052) + 31.7;
          return smoothstep(1.0 - uCover, 1.26 - uCover, n3(q) * 0.64 + n3(q * 2.1 + 5.2) * 0.36) * layer(p.y);
        }
        void main(){
          // Stereographic map of the upper hemisphere: centre = zenith, unit circle = horizon
          float r2 = dot(v, v);
          if(r2 > 1.0){ gl_FragColor = vec4(0.0); return; }
          vec3 d = vec3(2.0 * v.x, 1.0 - r2, 2.0 * v.y) / (1.0 + r2);

          float cosT = dot(d, sun);
          float g = 0.62;
          float hg = (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * cosT, 0.05), 1.5);
          float phase = 0.4 + min(hg * 0.32, 1.35);
          vec3 shadowCol = mix(vec3(0.28, 0.32, 0.44), uSkyCol * 0.75, 0.45) * uShade;
          vec3 litCol = mix(vec3(1.05, 0.94, 0.80), uSunCol * 1.28, 0.65) * uLight;

          float a = 38.0 / (d.y + 0.06);
          float b = min(66.0 / (d.y + 0.06), a + 95.0);
          float rise = (d.y + 0.06); // Flattens the layer near the horizon, like a curved sky
          float st = (b - a) / 28.0;
          float t = a + st * 0.5;
          float al = 0.0;
          vec3 c = vec3(0.0);
          for(int i = 0; i < 28; i++){
            vec3 p = vec3(d.x * t, rise * t, d.z * t);
            float q = dens(p);
            if(q > 0.01){
              float depth = densCoarse(p + sun * 3.0 + vec3(0.0, 1.0, 0.0)) * 3.0 + densCoarse(p + sun * 8.0 + vec3(0.0, 2.5, 0.0)) * 5.0;
              float lit = exp(-depth * 0.34) * (0.55 + 0.45 * q);
              float s = 1.0 - exp(-q * st * 0.2);
              vec3 col = shadowCol * (0.75 + 0.5 * clamp((p.y - 38.0) / 28.0, 0.0, 1.0)) + litCol * phase * lit;
              c += (1.0 - al) * s * col;
              al += (1.0 - al) * s;
            }
            t += st;
            if(al > 0.97) break;
          }
          // High, thin cirrus
          vec2 cuv = d.xz / (d.y + 0.15) * vec2(0.9, 2.2);
          float wisps = n3(vec3(cuv, 1.7)) * 0.6 + n3(vec3(cuv * 2.7, 3.1)) * 0.28 + n3(vec3(cuv * 6.1, 7.7)) * 0.12;
          float cirrus = smoothstep(0.52, 0.86, wisps) * 0.3 * smoothstep(0.05, 0.35, d.y);
          c += (1.0 - al) * cirrus * mix(uSkyCol * uShade, uSunCol * uLight, clamp(cosT * 0.5 + 0.5, 0.0, 1.0));
          al += cirrus * (1.0 - al);
          gl_FragColor = vec4(c, al);
        }`,
    });
    const quad = new FullScreenQuad(material);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    quad.render(renderer);
    renderer.setRenderTarget(previous);
    quad.dispose();
    material.dispose();
  };

  const mesh = new T.Mesh(
    new T.SphereGeometry(10, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      transparent: true,
      depthWrite: false,
      uniforms: { uMap: { value: target.texture }, uTime: G.time, uOpacity: { value: 1 } },
      vertexShader: SKY_VERTEX,
      fragmentShader: `uniform sampler2D uMap;
        uniform float uTime, uOpacity;
        varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          if(d.y < 0.01) discard;
          float a = uTime * 0.0004; // Slow drift around the zenith
          vec2 p = vec2(d.x * cos(a) - d.z * sin(a), d.x * sin(a) + d.z * cos(a)) / (1.0 + d.y);
          vec4 c = texture2D(uMap, p * 0.5 + 0.5);
          gl_FragColor = vec4(c.rgb / max(c.a, 0.001), c.a * smoothstep(0.01, 0.16, d.y) * uOpacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -1; // After opaque terrain, before water and particles
  mesh.onBeforeRender = (renderer) => {
    if (baked) return;
    baked = true;
    bake(renderer);
  };
  mesh.userData.dispose = () => target.dispose();
  return mesh;
};

/* ---------- Plain gradient sky for night and storm, matched to the fog colour at the horizon ---------- */
G.gradientSky = (topColor, disc = 0x000000) => {
  const mesh = new T.Mesh(
    new T.SphereGeometry(10, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: topColor },
        uDisc: { value: new T.Color(disc) },
        uHorizon: G.fogUniforms.uFogHorizonColor,
        uSunDir: G.fogUniforms.uSunDir,
        uSunCol: G.fogUniforms.uSunScatterColor,
        uPower: G.fogUniforms.uSunScatterPower,
        uStrength: G.fogUniforms.uSunScatterStrength,
      },
      vertexShader: SKY_VERTEX,
      fragmentShader: `uniform vec3 uTop, uDisc, uHorizon, uSunDir, uSunCol;
        uniform float uPower, uStrength;
        varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float toSun = max(dot(d, uSunDir), 0.0);
          vec3 c = mix(uHorizon, uTop, pow(clamp(d.y, 0.0, 1.0), 0.55));
          c = mix(c, uSunCol, clamp(pow(toSun, uPower) * uStrength, 0.0, 0.92));
          c += uDisc * smoothstep(0.99984, 0.99992, toSun);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 10; // Last of the opaque objects, so hidden sky costs nothing
  return mesh;
};

/* Drifting valley mist puffs tinted to preset fog ground color */
G.mist = (heightAt, n = 36, area = 115, tintHex = 0xeaf0f5) => {
  const mat = new T.SpriteMaterial({
    map: G.softSmokeTexture(),
    opacity: 0.14,
    depthWrite: false,
    color: tintHex,
  });
  mat.userData.shared = false;
  const g = new T.Group();
  const half = area / 2;
  for (let i = 0; i < n; i++) {
    const s = new T.Sprite(mat);
    const px = (Math.random() - 0.5) * area;
    const pz = (Math.random() - 0.5) * area;
    s.position.set(px, heightAt(px, pz) + 1.6 + Math.random() * 2.4, pz);
    s.scale.set(12 + Math.random() * 6, 4.2 + Math.random() * 1.4, 1);
    g.add(s);
  }
  g.userData.update = (dt) => {
    for (const s of g.children) {
      s.position.x += dt * 0.72;
      if (s.position.x > half) s.position.x = -half;
    }
  };
  return g;
};

G.ridged = ridged;
G.noise = noise;
G.hash = hash;

window.KargilGraphics = G;
export const KargilGraphics = G;
export default G;
