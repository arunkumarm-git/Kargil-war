/* Unified asset loader: uses GLB from models/manifest.json when present,
   otherwise falls back cleanly to procedural KargilAssets. */
import { THREE } from './three-global.js';
import '../kargil-assets.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
let manifestSet = null;
let manifestPromise = null;
const glbCache = new Map();

const ASSET_TO_GLB_HINT = {
  arjun: 'characters/arjun.glb',
  thapa: 'characters/thapa.glb',
  rao: 'characters/rao.glb',
  joseph: 'characters/joseph.glb',
  imran: 'characters/imran.glb',
  enemy: 'characters/enemy.glb',
  rifle: 'weapons/rifle.glb',
  truck: 'vehicles/truck.glb',
  artillery: 'weapons/artillery.glb',
  bunker: 'structures/bunker.glb',
  tent: 'structures/tent.glb',
  crate: 'props/crate.glb',
  binoculars: 'equipment/binoculars.glb',
  radio: 'equipment/radio.glb',
  medkit: 'equipment/medkit.glb',
  notebook: 'props/notebook.glb',
};

export async function loadManifest() {
  if (manifestPromise) return manifestPromise;
  manifestPromise = fetch('models/manifest.json')
    .then((res) => (res.ok ? res.json() : []))
    .then((list) => {
      manifestSet = new Set(Array.isArray(list) ? list : []);
      return manifestSet;
    })
    .catch(() => {
      manifestSet = new Set();
      return manifestSet;
    });
  return manifestPromise;
}

export function getKargilAssets() {
  return globalThis.KargilAssets;
}

function tuneMetals(root) {
  root.traverse((o) => {
    const m = o.material;
    if (m && m.color && [0x151515, 0x222426, 0x2b2d22].includes(m.color.getHex())) {
      m.metalness = 0.72;
      m.roughness = 0.42;
    }
  });
}

export function createSoldier(who = 'arjun') {
  const A = getKargilAssets();
  const mesh = A.soldier(who);
  tuneMetals(mesh);
  return mesh;
}

export function createAsset(kind, ...args) {
  const A = getKargilAssets();
  if (!A || typeof A[kind] !== 'function') {
    throw new Error(`Unknown asset kind: ${kind}`);
  }
  const obj = A[kind](...args);
  tuneMetals(obj);
  return obj;
}

export async function tryLoadGlb(key) {
  const set = await loadManifest();
  const rel = ASSET_TO_GLB_HINT[key];
  if (!rel) return null;
  const fullPath = `models/${rel}`;
  if (!set.has(fullPath) && !set.has(rel)) return null;
  if (glbCache.has(fullPath)) return glbCache.get(fullPath).clone(true);
  try {
    const gltf = await loader.loadAsync(fullPath);
    glbCache.set(fullPath, gltf.scene);
    return gltf.scene.clone(true);
  } catch {
    return null;
  }
}

export function placeOnTerrain(obj, heightAt, x, z, ry = 0, yOffset = 0) {
  const y = heightAt ? heightAt(x, z) : 0;
  obj.position.set(x, y + yOffset, z);
  obj.rotation.y = ry;
  return obj;
}

export function disposeObject(root) {
  if (!root) return;
  const disposedGeos = new Set();
  const disposedMats = new Set();
  const disposedTexs = new Set();

  root.traverse((obj) => {
    if (obj.geometry && !disposedGeos.has(obj.geometry)) {
      disposedGeos.add(obj.geometry);
      obj.geometry.dispose();
    }
    const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
    for (const mat of mats) {
      if (!mat || disposedMats.has(mat)) continue;
      disposedMats.add(mat);
      for (const value of Object.values(mat)) {
        if (value && value.isTexture && !value.userData?.shared && !disposedTexs.has(value)) {
          disposedTexs.add(value);
          value.dispose();
        }
      }
      if (mat.userData?.rockTexture && !disposedTexs.has(mat.userData.rockTexture)) {
        disposedTexs.add(mat.userData.rockTexture);
        mat.userData.rockTexture.dispose();
      }
      mat.dispose();
    }
  });
}

export { THREE };
