/* The land and everything that grows or lies on it, plus the small textures that props share.
   Sky, sunlight, weather and the ground photos have files of their own in core/. */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIR, SKY_GLSL, patchFog } from './core/sky.js';
import { SUNLIGHT, SUN_GLSL, bakeSunMap, clearSunMap, patchSunlight } from './core/sunlight.js';
import { asphaltMaterial, bindLight, groundMaterial, groundReady, groundTexture, initGround, mountainMaterial, noiseTexture, tiled } from './core/ground.js';

const T = THREE;
const G = {
  time: AIR.uTime,
  wind: { value: 1.0 },
  initRenderer: initGround,
  texturesReady: groundReady,
  noiseTexture,
  asphaltMaterial,
};
const sharedTexCache = new Map();

/* Teaches every built-in material the game's haze and sunlight. */
let patched = false;
G.patchMaterials = () => {
  if (patched) return;
  patched = true;
  patchFog();
  patchSunlight();
  for (const { prototype } of [T.MeshStandardMaterial, T.MeshLambertMaterial, T.MeshBasicMaterial, T.PointsMaterial, T.SpriteMaterial]) {
    const before = prototype.onBeforeCompile;
    prototype.onBeforeCompile = function (shader, renderer) {
      bindLight(shader);
      before.call(this, shader, renderer);
    };
  }
};

const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/* Value noise that repeats every `p` cells across and `q` down, for textures that tile without a seam.
   x and y are 0 or more. */
const lattices = new Map();
const tileNoise = (x, y, p, q = p) => {
  let cells = lattices.get(p * 4096 + q);
  if (!cells) lattices.set(p * 4096 + q, (cells = Float32Array.from({ length: p * q }, (_, k) => hash(k % p, Math.floor(k / p)))));
  const i = Math.floor(x), j = Math.floor(y);
  const f = x - i, g = y - j;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  const i0 = i % p, i1 = (i + 1) % p, j0 = (j % q) * p, j1 = ((j + 1) % q) * p;
  return (cells[j0 + i0] * (1 - u) + cells[j0 + i1] * u) * (1 - v) + (cells[j1 + i0] * (1 - u) + cells[j1 + i1] * u) * v;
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

/* Noise that also gives its slope: [value, d/dx, d/dy]. */
const sloped = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y);
  const f = x - i, g = y - j;
  const u = f * f * f * (f * (f * 6 - 15) + 10), v = g * g * g * (g * (g * 6 - 15) + 10);
  const du = 30 * f * f * (f * (f - 2) + 1), dv = 30 * g * g * (g * (g - 2) + 1);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  const k1 = b - a, k2 = c - a, k3 = a - b - c + d;
  return [a + k1 * u + k2 * v + k3 * u * v, du * (k1 + k3 * v), dv * (k2 + k3 * u)];
};

/* Mountain shapes: detail fades where the ground is already steep, as ice and water leave it, so ridges
   stay sharp and slopes run down clean. About 0 to 1. */
const eroded = (x, y, octaves = 8) => {
  let sum = 0, amp = 0.5, sx = 0, sy = 0;
  for (let o = 0; o < octaves; o++) {
    const [n, dx, dy] = sloped(x, y);
    sx += dx * 0.75;
    sy += dy * 0.75;
    sum += (amp * n) / (1 + sx * sx + sy * sy);
    amp *= 0.52;
    const t = 1.6 * x - 1.2 * y;
    y = 1.2 * x + 1.6 * y;
    x = t;
  }
  return sum * 1.55;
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
  return tiled(tex, false);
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

/* Sawn timber, the grain running up the image: growth rings, fine fibres and open pores. */
G.woodTextures = () => {
  const ring = (u, v) => {
    const r = (u * 18 + (tileNoise(u * 4, v * 2, 4, 2) - 0.5) * 5 + (tileNoise(u * 13, v * 5, 13, 5) - 0.5) * 1.1) % 1;
    return (r < 0 ? r + 1 : r) ** 2.5; // Each ring darkens slowly, then ends sharply
  };
  const fibre = (u, v) => tileNoise(u * 170, v * 7, 170, 7) * 0.65 + tileNoise(u * 60, v * 3, 60, 3) * 0.35;
  const pore = (u, v) => (tileNoise(u * 256, v * 34, 256, 34) > 0.86 ? 1 : 0);
  return surfaceTextures('__proc_wood_set__', 512, (u, v) => {
    const k = 0.97 - ring(u, v) * 0.2 + (fibre(u, v) - 0.5) * 0.36 + (tileNoise(u * 5, v * 2, 5, 2) - 0.5) * 0.26 - pore(u, v) * 0.1;
    return [138 * k, 109 * k ** 1.08, 80 * k ** 1.16];
  }, (u, v) => (1 - ring(u, v)) * 0.1 + fibre(u, v) * 0.34 - pore(u, v) * 0.14, 1.5);
};

/* A colour and a bump image from paint(u, v) => [red, green, blue] (0 to 255) and height(u, v). */
function surfaceTextures(key, size, paint, height, strength) {
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0, i = 0; y < size; y++) {
    for (let x = 0; x < size; x++, i += 4) img.data.set([...paint(x / size, y / size), 255], i);
  }
  ctx.putImageData(img, 0, 0);
  const set = { map: tiled(new T.CanvasTexture(c), true), normalMap: makeTileableHeightNormal(size, height, strength) };
  sharedTexCache.set(key, set);
  return set;
}

/* Sandstone flags laid in staggered rows, their edges worn round. */
G.sandstoneTextures = () => {
  const flag = (u, v) => {
    const row = Math.floor(v * 4), x = u * 4 + (row % 2) * 0.5, y = v * 4;
    const fx = x % 1, fy = y % 1;
    const edge = Math.min(fx, 1 - fx, fy, 1 - fy) + (tileNoise(u * 48, v * 48, 48) - 0.5) * 0.03;
    return { tone: hash((Math.floor(x) % 4) + 3, row + 11), hue: hash((Math.floor(x) % 4) + 7, row + 2), stone: T.MathUtils.smoothstep(edge, 0.004, 0.05) };
  };
  const worn = (u, v) => tileNoise(u * 14, v * 14, 14) * 0.5 + tileNoise(u * 40, v * 40, 40) * 0.3 + tileNoise(u * 128, v * 128, 128) * 0.2;
  return surfaceTextures('__proc_sandstone_set__', 512, (u, v) => {
    const { tone, hue, stone } = flag(u, v);
    const k = (0.8 + tone * 0.22 + (worn(u, v) - 0.5) * 0.4) * (0.5 + 0.5 * stone);
    return [182 * k, (146 + hue * 14) * k, (108 + hue * 22) * k];
  }, (u, v) => {
    const { tone, stone } = flag(u, v);
    return stone * (0.55 + tone * 0.1) + worn(u, v) * 0.4;
  }, 2.6);
};

/* Fresh whitewash brushed over mud plaster, a little thin in places. */
G.limewashTextures = () => {
  const thin = (u, v) => T.MathUtils.smoothstep(tileNoise(u * 5, v * 5, 5) * 0.55 + tileNoise(u * 19, v * 19, 19) * 0.3 + tileNoise(u * 60, v * 60, 60) * 0.15, 0.62, 0.74);
  return surfaceTextures('__proc_limewash_set__', 512, (u, v) => {
    const streak = Math.max(0, tileNoise(u * 40, v * 3, 40, 3) - 0.6) * 0.12;
    const k = 0.92 + (tileNoise(u * 3, v * 3, 3) - 0.5) * 0.12 + (tileNoise(u * 24, v * 24, 24) - 0.5) * 0.06 - streak;
    const bare = thin(u, v) * 0.1;
    return [238 * k * (1 - bare * 0.22), 228 * k * (1 - bare * 0.34), 209 * k * (1 - bare * 0.5)];
  }, (u, v) => {
    const brush = tileNoise(u * 9 + tileNoise(u * 4, v * 4, 4) * 2, v * 70, 9, 70); // Broad strokes, side to side
    return brush * 0.3 + tileNoise(u * 16, v * 16, 16) * 0.55 - thin(u, v) * 0.18 + tileNoise(u * 128, v * 128, 128) * 0.08;
  }, 2);
};

G.plasterTextures = () => {
  const key = '__proc_plaster_set__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = c.height = sz;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(sz, sz);
  const h = (u, v) => tileNoise(u * 8, v * 8, 8) * 0.5 + tileNoise(u * 24, v * 24, 24) * 0.3 + hash(u * 256, v * 256) * 0.08;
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
  const map = tiled(new T.CanvasTexture(c), true);
  map.repeat.set(3, 1.5);
  const normalMap = makeTileableHeightNormal(sz, h, 1.4);
  normalMap.repeat.set(3, 1.5);
  const set = { map, normalMap };
  sharedTexCache.set(key, set);
  return set;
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
  const set = { map: tiled(new T.CanvasTexture(c), true), normalMap: makeTileableHeightNormal(sz, height, 2.4) };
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

/* Lays a marker that already faces up over the ground, so slopes do not cut through it. */
G.drapeMarker = (mesh, x, z, heightAt, lift = 0.07) => {
  const p = mesh.geometry.attributes.position;
  const y = heightAt(x, z);
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(x + p.getX(i), z + p.getZ(i)) - y);
  p.needsUpdate = true;
  mesh.position.set(x, y + lift, z);
};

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
      const wear = tileNoise(u * 10, v * 10, 10) * 0.2 + tileNoise(u * 32, v * 32, 32) * 0.1;
      const k = 0.84 + wear * 0.34;
      const i = (y * sz + x) * 4;
      img.data[i] = Math.round(Math.min(255, base.r * 255 * k));
      img.data[i + 1] = Math.round(Math.min(255, base.g * 255 * k));
      img.data[i + 2] = Math.round(Math.min(255, base.b * 255 * k));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = tiled(new T.CanvasTexture(c), true);
  const normalMap = makeTileableHeightNormal(sz, (u, v) => tileNoise(u * 18, v * 18, 18) * 0.5 + hash(u * 256, v * 256) * 0.08, 1.1);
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

/* A puff of smoke: lumpy inside, gone well before the edge of the image. */
G.softSmokeTexture = () => {
  const key = '__soft_smoke__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  for (let y = 0, i = 0; y < S; y++) {
    for (let x = 0; x < S; x++, i += 4) {
      const r = Math.hypot(x - S / 2 + 0.5, y - S / 2 + 0.5) / (S / 2);
      const lumps = noise(x / 21 + 3, y / 21) * 0.55 + noise(x / 9, y / 9 + 7) * 0.3 + noise(x / 4 + 5, y / 4) * 0.15;
      const body = T.MathUtils.smoothstep(1.02 - r - (1 - lumps) * 0.55, 0, 0.62);
      const shade = 190 + 65 * noise(x / 15 + 11, y / 15 + 2);
      img.data.set([shade, shade, shade, 255 * body * (1 - T.MathUtils.smoothstep(r, 0.72, 0.98)) * 0.85], i);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

/* A small round dot for motes and sparks. */
G.snowflakeTexture = () => {
  const key = '__snowflake__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 15);
  for (const [at, a] of [[0, 1], [0.4, 0.7], [1, 0]]) g.addColorStop(at, `rgba(255,255,255,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new T.CanvasTexture(c);
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

/* The glow around a fire, lamp or flare: bright in the middle, with a long soft fall-off. */
G.starFlareTexture = () => {
  const key = '__star_flare__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 63);
  for (let i = 0; i <= 16; i++) {
    const r = i / 16;
    g.addColorStop(r, `rgba(255,${Math.round(255 - 40 * r)},${Math.round(255 - 95 * r)},${((1 - r) ** 2 / (1 + 26 * r * r)).toFixed(4)})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

/* Bare stone, for anything that stands on the ground. Snow settles on it above the snow line. */
G.rockMaterial = (snowLine = 12, detailed = true) => groundMaterial(snowLine, { bare: true, lite: !detailed });
/* Rock that turns to scree and dust where it is level. */
G.earthMaterial = (snowLine = 12, detailed = true) => groundMaterial(snowLine, { lite: !detailed });

/* The land the game is being played on, for things that need to know its shape. */
let land = null;
G.clearLand = () => (land = null);

/* Works out which ground the mountains keep in shadow. Call it whenever the sun has moved. */
G.bakeSunlight = (sunDir) => (land ? bakeSunMap(land.heightAt, land, sunDir) : clearSunMap());

/* The playable land, cut into chunks so those out of view are skipped. */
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

  const sampleH = (i, j) => h[Math.max(0, Math.min(NZ, j)) * W + Math.max(0, Math.min(N, i))];
  // How much of the sky each point sees, from the skyline in eight directions
  const aoQ = new Uint8Array(W * WZ);
  const AROUND = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  for (let j = 0; j < WZ; j++) {
    for (let i = 0; i < W; i++) {
      const here = h[j * W + i];
      let hidden = 0;
      for (const [di, dj] of AROUND) {
        const stride = cell * Math.hypot(di, dj);
        let steepest = 0;
        for (const s of [1, 2, 4, 8, 14]) steepest = Math.max(steepest, (sampleH(i + di * s, j + dj * s) - here) / (s * stride));
        hidden += steepest / Math.sqrt(1 + steepest * steepest) / AROUND.length;
      }
      aoQ[j * W + i] = Math.round(T.MathUtils.clamp(1.04 - hidden * 1.15, 0.38, 1) * 255);
    }
  }

  // Normals from the whole map, so chunks meet without a seam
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

  const mat = groundMaterial(snowLine, { lite: !usePbr });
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
  /* What a boot or bullet meets here; follows the layers in ground.js. */
  group.userData.surfaceAt = (x, z) => {
    const at = group.userData.heightAt;
    const y = at(x, z);
    const flat = 1 / Math.hypot(1, at(x + 0.5, z) - at(x - 0.5, z), at(x, z + 0.5) - at(x, z - 0.5));
    if (y > snowLine - 1 && flat > 0.62) return 'snow';
    return flat > 0.73 ? 'gravel' : 'rock';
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
  land = { heightAt: group.userData.heightAt, minX: -size / 2, minZ: -size / 2, width: size, depth: (NZ / N) * size, snowLine };
  return group;
};

/* ---------- Mountains around the map ---------- */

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

/* Two rings of peaks around the map, cut into wedges so those behind the camera are skipped. They dip towards
   the sun, so a low sun clears the skyline. */
G.horizonPeaks = (radius = 330, peakHeight = 140) => {
  const group = new T.Group();
  const WEDGES = 6;
  const sun = AIR.uSunDir.value;
  for (const [inner, outer, peak, seed, base] of [
    [radius * 0.74, radius * 1.06, peakHeight * 0.62, 4.7, -24],
    [radius * 1.02, radius * 1.5, peakHeight * 1.22, 11.3, -30],
  ]) {
    const material = mountainMaterial(base + peak * 0.5);
    const heightAt = (x, z) => {
      const far = Math.hypot(x, z);
      const t = (far - inner) / (outer - inner);
      const envelope = T.MathUtils.smoothstep(t, 0, 0.55) * (1 - 0.35 * T.MathUtils.smoothstep(t, 0.7, 1));
      const toSun = (x * sun.x + z * sun.z) / (far * Math.max(Math.hypot(sun.x, sun.z), 0.01));
      const pass = 1 - 0.55 * T.MathUtils.smoothstep(toSun, 0.78, 0.99);
      const range = noise(x * 0.0075 + seed, z * 0.0075 - seed); // Where the big summits stand
      const crest = ridged(x * 0.0085 + seed, z * 0.0085 + seed * 0.6);
      return base + peak * envelope * pass * (0.1 + range * range * 0.75 + crest * 0.42 * (0.4 + range) + eroded(x * 0.016 + seed * 3, z * 0.016 - seed) * 0.55);
    };
    for (let w = 0; w < WEDGES; w++) {
      const place = (u, v) => {
        const a = (-(w + u) / WEDGES) * Math.PI * 2;
        const r = inner + (outer - inner) * v;
        return [Math.cos(a) * r, Math.sin(a) * r];
      };
      group.add(mountainPatch(84, 30, place, heightAt, material));
    }
  }
  return group;
};

/* A named mountain in the middle distance. peaks: [{ x, z, r, h }] */
G.massif = (peaks, { snowY = 45, seed = 0, cell = 2.6 } = {}) => {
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
    return top * (0.55 + rough * 0.42 + eroded(x * 0.03 + seed, z * 0.03 - seed) * 0.6) + rough * 6 - 14;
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
  const mat = new T.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  const snow = { snowMap: groundTexture('snow', 'Diffuse'), snowNor: groundTexture('snow', 'nor_gl'), noiseMap: noiseTexture() };
  mat.customProgramCacheKey = () => 'kargil-drift';
  mat.onBeforeCompile = (s) => {
    bindLight(s);
    Object.assign(s.uniforms, snow);
    s.vertexShader = `varying vec2 vAt;\n${s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vAt = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xz;')}`;
    s.fragmentShader = `uniform sampler2D snowMap, snowNor, noiseMap;\nvarying vec2 vAt;\n${s.fragmentShader
      .replace('#include <map_fragment>', 'diffuseColor.rgb = texture2D(snowMap, vAt * 0.21).rgb;')
      .replace('#include <color_fragment>', 'diffuseColor.a *= smoothstep(0.28, 0.62, vColor.a + (texture2D(noiseMap, vAt * 0.11).r - 0.5) * 0.7);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(texture2D(snowNor, vAt * 0.21).xy * 2.0 - 1.0, 0.0, 0.0).xzyw).xyz * 0.6);')}`;
  };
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
/* Loose stones on the slopes, in four quarters so those out of view are skipped. */
G.screeRocks = (heightAt, n = 420, area = 170, excludeFn = null) => {
  const group = new T.Group();
  const mat = G.rockMaterial(land?.snowLine ?? 14);

  const variants = [0, 1, 2].map((seed) => G.rockGeometry(0.34, 2, 60 + seed, 0.5 + seed * 0.12));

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

/* Cold, fast meltwater: silt-blue where it runs deep, white where it breaks.
   `geo` lies flat with v across the stream. The pattern moves against flowDir. */
G.glacialWater = (geo, { flowDir = new T.Vector2(1.0, 0.0), speed = 1.35, deepColor = 0x1a384a, shallowColor = 0x5c96ab } = {}) => {
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    defines: { USE_FOG: 1 },
    uniforms: {
      ...AIR,
      ...SUNLIGHT,
      noiseMap: noiseTexture(),
      uFlow: { value: flowDir.clone().normalize().multiplyScalar(speed * 2.4) },
      uDeep: { value: new T.Color(deepColor) },
      uShallow: { value: new T.Color(shallowColor) },
    },
    vertexShader: `varying vec2 vUv;
      varying vec3 vFogW;
      void main() {
        vUv = uv;
        vec4 p = modelMatrix * vec4(position, 1.0);
        vFogW = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `varying vec2 vUv;
      varying vec3 vFogW;
      ${SKY_GLSL}
      ${SUN_GLSL}
      uniform sampler2D noiseMap;
      uniform vec3 uSunLight, uSkyLight, uDeep, uShallow;
      uniform vec2 uFlow;
      uniform float uTime;
      void main() {
        vec3 v = cameraPosition - vFogW;
        float away = length(v);
        v /= away;
        // Two sheets of ripples, one finer, faster and turned
        const mat2 TURN = mat2(0.809, 0.588, -0.588, 0.809);
        vec4 a = texture2D(noiseMap, (vFogW.xz + uFlow * uTime * 0.8) * 0.085);
        vec4 b = texture2D(noiseMap, TURN * (vFogW.xz + uFlow * uTime * 1.2) * 0.23);
        vec2 slope = (a.ba - 0.5) * 1.1 + ((b.ba - 0.5) * TURN) * 0.9;
        vec3 n = normalize(vec3(-slope.x, 1.0 + away * 0.012, -slope.y));

        float bank = min(vUv.y, 1.0 - vUv.y) * 2.0;
        float sun = farSun() * cloudSun();
        vec3 light = uSkyLight + uSunLight * max(uSunDir.y, 0.0) * 0.32 * sun;
        vec3 body = mix(uShallow, uDeep, smoothstep(0.05, 0.75, bank)) * light * (0.75 + 0.5 * a.r);

        vec3 r = reflect(-v, n);
        r.y = abs(r.y);
        vec3 hills = mix(uSkyLight * vec3(0.24, 0.21, 0.18), skyRim(r), 0.3); // Slopes stand between the water and the low sky
        vec3 mirror = mix(hills, skyColor(r), smoothstep(0.05, 0.34, r.y));
        float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 c = mix(body, mirror, fresnel);
        float glint = max(dot(n, normalize(v + uSunDir)), 0.0);
        c += uSunLight * sun * (pow(glint, 420.0) * 9.0 + pow(glint, 50.0) * 0.16);

        float broken = a.r * 0.55 + b.g * 0.45;
        float foam = smoothstep(0.60, 0.80, broken + 0.16 * (1.0 - smoothstep(0.0, 0.5, bank))) * 0.85;
        c = mix(c, light * 0.82, foam);
        float alpha = smoothstep(0.0, 0.16, bank + (b.r - 0.5) * 0.12) * (0.84 + 0.14 * fresnel);
        gl_FragColor = vec4(throughAir(c, vFogW), alpha);
      }`,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return mesh;
};

/* ---------- Plants ---------- */

/* Leaves and blades: they sway with the gusts, let the sun shine through, and are lit as one soft mass
   rather than as flat cards. `reach`: how much a point one metre up moves. */
function foliage(mat, reach) {
  mat.customProgramCacheKey = () => `kargil-foliage-${reach}`;
  mat.onBeforeCompile = (s) => {
    bindLight(s);
    s.uniforms.uWind = G.wind;
    s.uniforms.uClock = AIR.uTime;
    s.vertexShader = `uniform float uClock, uWind;\nvarying float vUp;\n${s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vUp = clamp(position.y * ${(0.55 / reach).toFixed(2)}, 0.0, 1.0);
      vec2 kAt = instanceMatrix[3].xz;
      float kGust = sin(uClock * 1.9 - kAt.x * 0.33 - kAt.y * 0.12) * 0.55 + sin(uClock * 4.7 + kAt.x * 1.7 + kAt.y) * 0.22 + 0.5;
      vec3 kBlow = (vec4(0.95, 0.0, 0.31, 0.0) * instanceMatrix).xyz; // The wind as this plant sees it
      transformed += kBlow * kGust * uWind * position.y * position.y * ${reach.toFixed(3)};`)}`;
    s.fragmentShader = `varying float vUp;\n${s.fragmentShader
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\n  vec3 nonPerturbedNormal = normal;')
      .replace('#include <normal_fragment_maps>', '')
      .replace('#include <aomap_fragment>', `
        reflectedLight.indirectDiffuse *= mix(0.45, 1.0, vUp);
        #if NUM_DIR_LIGHTS > 0
          float kThrough = pow(max(-dot(geometryViewDir, directLight.direction), 0.0), 4.0);
          reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * kThrough * vUp * 0.3;
        #endif`)}`;
  };
  return mat;
}

function makeJuniperCardTexture() {
  const key = '__juniper_card__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const rnd = seededRandom(9);
  ctx.lineCap = 'round';
  // Sprays of needles, dark inside and paler at the tips
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 0; i < 150; i++) {
      const t = rnd();
      const cy = 114 - t * 92;
      const span = (1 - t * 0.62) * (30 + rnd() * 24) * (1 - layer * 0.16);
      const angle = (rnd() < 0.5 ? -1 : 1) * (0.45 + rnd() * 0.95);
      const x = 64 + (rnd() - 0.5) * 10;
      const tone = 0.5 + layer * 0.24 + rnd() * 0.2;
      ctx.strokeStyle = `rgb(${(62 * tone) | 0},${(70 * tone) | 0},${(46 * tone) | 0})`;
      ctx.lineWidth = 1.5 + rnd() * 1.3;
      ctx.beginPath();
      ctx.moveTo(x, cy);
      ctx.quadraticCurveTo(x + Math.sin(angle) * span * 0.6, cy - Math.cos(angle) * span * 0.2, x + Math.sin(angle) * span, cy - Math.cos(angle) * span * 0.6);
      ctx.stroke();
    }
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

/* Alpine tussocks: leaning blades of mixed height, growing in clumps, in culled tiles. lush: 0 is dry straw,
   1 the green of the plains in the rains. */
G.grass = (heightAt, n = 3000, area = 90, maxY = 8, excludeFn = null, lush = 0) => {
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
      cols[k * 3] = 0.09 + t * 0.33;
      cols[k * 3 + 1] = 0.08 + t * 0.27;
      cols[k * 3 + 2] = 0.045 + t * 0.125;
    }
    g.setAttribute('color', new T.BufferAttribute(cols, 3));
    const a = (i / 8) * Math.PI * 2 + rnd() * 0.6;
    g.rotateY(a);
    g.translate(Math.sin(a) * 0.05, 0, Math.cos(a) * 0.05);
    // Lit like the ground it grows from, leaning a little its own way
    for (let k = 0; k < pos.count; k++) g.attributes.normal.setXYZ(k, Math.sin(a) * 0.4, 0.9, Math.cos(a) * 0.4);
    return g;
  });
  const geo = mergeGeometries(blades);
  const mat = foliage(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), 0.3);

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
      im.setColorAt(i, c.setRGB(v * (1.05 - green * 0.3) * (1 - lush * 0.68), v * (1 - lush * 0.46), v * (0.95 - green * 0.15) * (1 - lush * 0.7)));
    });
    im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  return group;
};

/* A twig of long pointed leaves, growing up from the middle of the bottom edge. */
function leafTexture() {
  const key = '__leaves__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const S = 512;
  const data = new Uint8Array(S * S * 4);
  for (let i = 0; i < data.length; i += 4) data.set([66, 84, 38, 0], i); // Green under the gaps too, so edges stay clean
  const rnd = seededRandom(21);
  const leaves = [];
  const shoot = (x, y, heading, length, count) => {
    const alongX = Math.sin(heading), alongY = Math.cos(heading);
    for (let n = 0; n < count; n++) {
      const up = n / (count - 1); // Lower leaves stand out sideways, the last ones point ahead
      leaves.push([x + alongX * length * up, y + alongY * length * up, heading + (n % 2 ? 1 : -1) * (1.35 - up * 1.1 + (rnd() - 0.5) * 0.5)]);
    }
  };
  for (const [up, lean, length] of [[0.04, -1.15, 0.3], [0.1, 1.2, 0.3], [0.2, -0.95, 0.32], [0.27, 0.9, 0.3], [0.38, -0.62, 0.3], [0.42, 0.55, 0.28]]) shoot(S / 2, up * S, lean, length * S, 14);
  shoot(S / 2, S * 0.3, 0, S * 0.42, 18);
  for (const [x0, y0, a] of leaves) {
    const dx = Math.sin(a), dy = Math.cos(a);
    const length = S * (0.12 + rnd() * 0.055), width = length * (0.12 + rnd() * 0.04), droop = length * 0.16 * Math.sign(dx);
    const tone = 0.68 + rnd() * 0.5, young = rnd() ** 3;
    for (let y = Math.max(0, Math.floor(y0 - length)); y < Math.min(S, y0 + length); y++) {
      for (let x = Math.max(0, Math.floor(x0 - length)); x < Math.min(S, x0 + length); x++) {
        const along = ((x - x0) * dx + (y - y0) * dy) / length;
        if (along <= 0 || along >= 1) continue;
        const across = (x - x0) * dy - (y - y0) * dx - droop * along * along;
        const half = width * Math.sin(Math.PI * along ** 0.72);
        if (Math.abs(across) > half) continue;
        const k = tone * (Math.abs(across) < 0.8 ? 1.25 : across > 0 ? 1.06 : 0.88) * (0.8 + 0.3 * along); // Rib, and a fold along it
        data.set([Math.min(255, (70 + young * 62) * k), Math.min(255, (98 + young * 34) * k), Math.min(255, (40 + young * 8) * k), 255], (y * S + x) * 4);
      }
    }
  }
  const tex = tiled(new T.DataTexture(data, S, S), true);
  tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  sharedTexCache.set(key, tex);
  return tex;
}

/* Leafy twigs as crossed cards, gathered into one round mass around `centre`: the light falls on it as on a ball,
   and less of it gets inside. twigs: [{ at, dir, size }] */
function leafMass(twigs, centre, radius, rnd) {
  const rand = (k) => (rnd() * 2 - 1) * k;
  const side = new T.Vector3(), face = new T.Vector3(), grow = new T.Vector3(), m = new T.Matrix4(), scale = new T.Vector3();
  const geo = mergeGeometries(twigs.map(({ at, dir, size }) => {
    grow.copy(dir).add(face.set(rand(0.8), rand(0.5) - 0.15, rand(0.8))).normalize();
    face.copy(at).sub(centre).normalize().add(side.set(rand(0.7), rand(0.7) + 0.2, rand(0.7)));
    side.crossVectors(grow, face).normalize();
    face.crossVectors(side, grow);
    m.makeBasis(side, grow, face).scale(scale.setScalar(size)).setPosition(at);
    return new T.PlaneGeometry(1, 1).translate(0, 0.46, 0).applyMatrix4(m);
  }));
  const { position: p, normal: nor } = geo.attributes;
  const colours = new Float32Array(p.count * 3);
  const v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).sub(centre);
    const lit = (0.4 + 0.6 * T.MathUtils.smoothstep(v.length() / radius, 0.25, 0.95)) * (0.78 + 0.22 * T.MathUtils.smoothstep(v.y / radius, -0.6, 0.3));
    colours.fill(lit, i * 3, i * 3 + 3);
    v.y = v.y * 1.2 + radius * 0.25;
    v.normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
  }
  geo.setAttribute('color', new T.BufferAttribute(colours, 3));
  return geo;
}

const leafMaterial = (reach) => foliage(new T.MeshLambertMaterial({ map: leafTexture(), alphaTest: 0.38, side: T.DoubleSide, vertexColors: true }), reach);

/* spots: [[x, y, z, size, turn], ...] */
function plantAt(geo, mat, spots, shadows, varied = false) {
  const im = new T.InstancedMesh(geo, mat, spots.length);
  const o = new T.Object3D(), c = new T.Color();
  spots.forEach(([x, y, z, size = 1, turn = 0], i) => {
    o.position.set(x, y, z);
    o.rotation.y = turn;
    o.scale.setScalar(size);
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
    if (varied) im.setColorAt(i, c.setRGB(0.88 + hash(x, z) * 0.3, 0.9 + hash(z, x) * 0.2, 0.85));
  });
  im.castShadow = shadows;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

/* Broad shade trees, all grown to one plan and about six metres tall at size 1. far: a light version, for trees
   that are never seen from close by. */
const treePlans = {};
G.trees = (spots, { shadows = false, far = false } = {}) => {
  if (!treePlans[far]) {
    const rnd = seededRandom(12);
    const up = new T.Vector3(0, 1, 0);
    const centre = new T.Vector3(0, 4.1, 0);
    const limbs = [], twigs = [];
    const limb = (from, dir, length, radius, order) => {
      const to = from.clone().addScaledVector(dir, length);
      if (!far || order < 2) limbs.push(new T.CylinderGeometry(radius * 0.7, radius, length * 1.05, far ? 5 : order ? 6 : 10, 1, true)
        .translate(0, length / 2, 0).applyQuaternion(new T.Quaternion().setFromUnitVectors(up, dir)).translate(from.x, from.y, from.z));
      for (let i = far ? [0, 0, 0, 1][order] : [0, 0, 3, 7][order]; i > 0; i--) {
        twigs.push({ at: from.clone().lerp(to, 0.5 + rnd() * 0.5), dir, size: (0.9 + rnd() * 0.5) * (far ? 2.1 : 1) });
      }
      if (order === 3) return;
      const side = new T.Vector3(1, 0, 0).cross(dir).normalize(), other = side.clone().cross(dir);
      const forks = order ? 3 : 5, turn = rnd() * 6.28;
      for (let i = 0; i < forks; i++) {
        const a = turn + (i / forks) * Math.PI * 2 + rnd() * 0.7, spread = (order ? 0.6 : 0.85) + rnd() * 0.25;
        const next = dir.clone().multiplyScalar(Math.cos(spread)).addScaledVector(side, Math.cos(a) * Math.sin(spread)).addScaledVector(other, Math.sin(a) * Math.sin(spread));
        next.y += 0.14;
        limb(to, next.normalize(), length * (0.62 + rnd() * 0.2), radius * (order ? 0.58 : 0.5), order + 1);
      }
    };
    limb(new T.Vector3(0, -0.15, 0), new T.Vector3(0.06, 1, 0.04).normalize(), 2.15, 0.27, 0);
    limbs.push(new T.CylinderGeometry(0.26, 0.42, 0.5, 10, 1, true).translate(0, 0.1, 0)); // Where the roots leave the trunk
    treePlans[far] = { wood: mergeGeometries(limbs), crown: leafMass(twigs, centre, 3.3, rnd) };
    for (const geo of Object.values(treePlans[far])) geo.userData.shared = true;
  }
  const { wood, crown } = treePlans[far];
  const g = new T.Group();
  g.add(plantAt(wood, new T.MeshLambertMaterial({ color: 0x9c8b78, map: G.woodTextures().map }), spots, shadows));
  g.add(plantAt(crown, leafMaterial(0.003), spots, shadows, true));
  return g;
};

/* Round leafy bushes about a metre across at size 1, growing from where they are put. */
G.bushes = (spots, { shadows = true } = {}) => {
  const rnd = seededRandom(31);
  const centre = new T.Vector3(0, 0.42, 0);
  const twigs = Array.from({ length: 46 }, () => {
    const a = rnd() * 6.28, lift = rnd() * 1.5 - 0.35;
    const dir = new T.Vector3(Math.cos(a), lift, Math.sin(a)).normalize();
    return { at: centre.clone().addScaledVector(dir, 0.08 + rnd() * 0.2), dir, size: 0.3 + rnd() * 0.16 };
  });
  return plantAt(leafMass(twigs, centre, 0.55, rnd), leafMaterial(0.03), spots, shadows, true);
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
  const woodMat = foliage(new T.MeshLambertMaterial({ color: 0x6b5a48, map: woodTex.map }), 0.02);
  const leafMat = foliage(new T.MeshLambertMaterial({ map: makeJuniperCardTexture(), alphaTest: 0.4, side: T.DoubleSide }), 0.02);
  // Needles are lit as one rounded crown
  for (const card of cards) {
    const { position: p, normal: nor } = card.attributes;
    const v = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), (p.getY(i) - 1.1) * 0.9, p.getZ(i)).normalize();
      nor.setXYZ(i, v.x, v.y + 0.35, v.z);
    }
  }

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

G.ridged = ridged;
G.noise = noise;
G.hash = hash;

window.KargilGraphics = G;
export const KargilGraphics = G;
export default G;
