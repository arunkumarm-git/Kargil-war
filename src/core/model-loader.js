/* Unified Quaternius GLB / GLTF / FBX + Procedural Fallback Asset Loader.
   - Soldiers come from soldier-rig.js, weapons from weapon-models.js.
   - Falls back cleanly to articulated procedural rigs if any file is absent or still loading. */
import { THREE } from './three-global.js';
import '../kargil-assets.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { createTacticalSoldier, createShepherd, createMountainGoat, createYak } from './characters.js';
import { createSkinnedSoldier, registerSoldierAsset, soldierReady } from './soldier-rig.js';
import { createWeapon } from './weapon-models.js';
import { createBunker, createCampfire, createSandbagWall, createStove, createTruck } from './scenery-props.js';

const BUILT_PROPS = { bunker: createBunker, bonfire: createCampfire, sandbagWall: createSandbagWall, stove: createStove, truck: createTruck };

const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
const fbxLoader = new FBXLoader();

let manifestSet = null;
let manifestPromise = null;
const glbCache = new Map(); // path -> { scene, animations }
const fbxCache = new Map(); // path -> Group
let preloadPromise = null;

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

function hasAsset(path) {
  return manifestSet && manifestSet.has(path);
}

async function loadGltfCached(path) {
  if (glbCache.has(path)) return glbCache.get(path);
  try {
    const gltf = await gltfLoader.loadAsync(path);
    const entry = { scene: gltf.scene, animations: gltf.animations || [] };
    glbCache.set(path, entry);
    return entry;
  } catch (err) {
    console.warn('GLTF load failed:', path, err?.message || err);
    return null;
  }
}

async function loadFbxCached(path) {
  if (fbxCache.has(path)) return fbxCache.get(path);
  try {
    const obj = await fbxLoader.loadAsync(path);
    fbxCache.set(path, obj);
    return obj;
  } catch (err) {
    console.warn('FBX load failed:', path, err?.message || err);
    return null;
  }
}

const SOLDIER_TEXTURES = ['indian', 'driver', 'enemy', 'flanker', 'shepherd'];

async function loadSoldier() {
  try {
    const loader = new THREE.TextureLoader();
    const texture = async (name) => {
      const t = await loader.loadAsync(`models/characters/soldier_${name}.jpg`);
      t.flipY = false; // glTF UV convention
      t.anisotropy = 4;
      t.userData.shared = true;
      return t;
    };
    const [gltf, normalMap, ...maps] = await Promise.all([
      gltfLoader.loadAsync('models/characters/soldier.glb'),
      texture('normal'),
      ...SOLDIER_TEXTURES.map(texture),
    ]);
    maps.forEach((t) => (t.colorSpace = THREE.SRGBColorSpace));
    registerSoldierAsset(gltf, Object.fromEntries(SOLDIER_TEXTURES.map((n, i) => [n, maps[i]])), normalMap);
  } catch (err) {
    console.warn('Soldier model failed to load, using the simple figures:', err?.message || err);
  }
}

/* Preload our selected Quaternius runtime assets once during app startup. */
export async function preloadRuntimeModels() {
  if (preloadPromise) return preloadPromise;
  preloadPromise = (async () => {
    await loadManifest();
    const tasks = [];
    const gltfs = [
      'models/props/yak.glb',
      'models/props/goat.glb',
      'models/props/yak.gltf',
      'models/props/goat.gltf',
    ];
    tasks.push(loadSoldier());
    for (const p of gltfs) if (hasAsset(p)) tasks.push(loadGltfCached(p));
    const fbxs = [
      'models/equipment/radio.fbx',
      'models/equipment/backpack.fbx',
      'models/equipment/canteen.fbx',
      'models/equipment/bandages.fbx',
      'models/equipment/first_aid_hard.fbx',
      'models/equipment/compass.fbx',
      'models/equipment/scope.fbx',
      'models/equipment/bipod.fbx',
      'models/structures/tent.fbx',
      'models/props/ration_can.fbx',
      'models/props/gas_can.fbx',
      'models/props/wood_log.fbx',
      'models/props/propane_tank.fbx',
      'models/props/can_closed.fbx',
      'models/props/pot.fbx',
      'models/equipment/medkit.fbx',
      'models/equipment/flaregun.fbx',
    ];
    for (const p of fbxs) if (hasAsset(p)) tasks.push(loadFbxCached(p));
    await Promise.allSettled(tasks);
  })();
  return preloadPromise;
}

export function getKargilAssets() {
  return globalThis.KargilAssets;
}

function normalizeToHeight(obj, targetHeight) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  if (size.y > 0.001) {
    const scale = targetHeight / size.y;
    obj.scale.multiplyScalar(scale);
  }
  obj.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(obj);
  obj.position.y -= box2.min.y;
}

/* Instantiate an optional Quaternius Survival/Animal asset scaled cleanly. */
export function tryCreateProp(name, targetHeight = 1.2) {
  const fbxMap = {
    tent: 'models/structures/tent.fbx',
    radio: 'models/equipment/radio.fbx',
    medkit: 'models/equipment/medkit.fbx',
    ration_can: 'models/props/ration_can.fbx',
    flaregun: 'models/equipment/flaregun.fbx',
    backpack: 'models/equipment/backpack.fbx',
    canteen: 'models/equipment/canteen.fbx',
    bandages: 'models/equipment/bandages.fbx',
    first_aid_hard: 'models/equipment/first_aid_hard.fbx',
    compass: 'models/equipment/compass.fbx',
    scope: 'models/equipment/scope.fbx',
    bipod: 'models/equipment/bipod.fbx',
    gas_can: 'models/props/gas_can.fbx',
    wood_log: 'models/props/wood_log.fbx',
    propane_tank: 'models/props/propane_tank.fbx',
    can_closed: 'models/props/can_closed.fbx',
    pot: 'models/props/pot.fbx',
  };
  if (fbxMap[name] && fbxCache.has(fbxMap[name])) {
    const clone = fbxCache.get(fbxMap[name]).clone(true);
    normalizeToHeight(clone, targetHeight);
    clone.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = o.receiveShadow = true;
      }
    });
    return clone;
  }

  const gltfMap = {
    yak: { path: hasAsset('models/props/yak.glb') ? 'models/props/yak.glb' : 'models/props/yak.gltf', tint: 0x3b2d24, h: 1.48 },
    goat: { path: hasAsset('models/props/goat.glb') ? 'models/props/goat.glb' : 'models/props/goat.gltf', tint: null, h: 0.96 },
  };
  if (gltfMap[name] && glbCache.has(gltfMap[name].path)) {
    const entry = glbCache.get(gltfMap[name].path);
    const clone = SkeletonUtils.clone(entry.scene);
    normalizeToHeight(clone, targetHeight || gltfMap[name].h);
    clone.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = o.receiveShadow = true;
        if (gltfMap[name].tint && o.material?.color) {
          o.material = o.material.clone();
          o.material.color.lerp(new THREE.Color(gltfMap[name].tint), 0.72);
        }
      }
    });
    const mixer = entry.animations.length ? new THREE.AnimationMixer(clone) : null;
    if (mixer) {
      // EXACT clip names first! (Previous /eat/i regex accidentally matched "dEATh"!)
      const idleClip =
        entry.animations.find((c) => c.name === 'Idle') ||
        entry.animations.find((c) => c.name === 'Eating') ||
        entry.animations.find((c) => c.name === 'Idle_2') ||
        entry.animations.find((c) => c.name === 'Idle_Headlow') ||
        entry.animations.find((c) => !/death|attack|kick|hit|jump/i.test(c.name));
      if (idleClip) {
        const action = mixer.clipAction(idleClip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.time = Math.random() * Math.max(0.5, idleClip.duration || 1);
        action.play();
      }
    }
    let lastClock = null;
    clone.userData.update = (dtOrT) => {
      if (!mixer) return;
      if (typeof dtOrT === 'number' && dtOrT <= 0.12) {
        mixer.update(dtOrT);
      } else {
        const now = typeof dtOrT === 'number' ? dtOrT : performance.now() * 0.001;
        const delta = lastClock === null ? 0.016 : Math.min(0.05, Math.max(0.001, now - lastClock));
        lastClock = now;
        mixer.update(delta);
      }
    };
    return clone;
  }

  return null;
}

/* Soldiers use the skinned rig; the older articulated figures remain only as a fallback
   for when models/characters/soldier.glb could not be loaded. */
export function createSoldier(who = 'arjun', weaponId = 'insas') {
  if (soldierReady()) return createSkinnedSoldier(who, weaponId);
  if (who === 'shepherd') return createShepherd();
  const soldier = createTacticalSoldier(who, weaponId);
  const swap = (id) => {
    if (id === 'rl1') soldier.userData.parts.rifle.visible = false;
    else if (who !== 'driver') soldier.userData.attachWeaponVisual(createWeapon(id));
  };
  swap(weaponId);
  soldier.userData.swapWeaponModel = swap;
  return soldier;
}

export function createAsset(kind, ...args) {
  if (BUILT_PROPS[kind]) return BUILT_PROPS[kind](...args);
  const propHeights = {
    tent: 2.8,
    radio: 0.55,
    medkit: 0.35,
    backpack: 0.55,
    canteen: 0.32,
    bandages: 0.24,
    first_aid_hard: 0.32,
    compass: 0.22,
    gas_can: 0.48,
    wood_log: 0.34,
    propane_tank: 0.72,
    can_closed: 0.18,
    pot: 0.28,
  };
  if (propHeights[kind] !== undefined) {
    const real = tryCreateProp(kind, args[0] && typeof args[0] === 'number' ? args[0] : propHeights[kind]);
    if (real) return real;
  }
  const A = getKargilAssets();
  if (!A || typeof A[kind] !== 'function') {
    throw new Error(`Unknown asset kind: ${kind}`);
  }
  const obj = A[kind](...args);
  obj.traverse((o) => {
    const m = o.material;
    if (m && !m.userData?.shared && m.color && [0x151515, 0x222426, 0x2b2d22].includes(m.color.getHex())) {
      m.metalness = 0.72;
      m.roughness = 0.42;
    }
  });
  return obj;
}

export function createYakAsset() {
  return tryCreateProp('yak', 1.48) || createYak();
}

export function createGoatAsset(colorHex = 0xd9d2c5) {
  return tryCreateProp('goat', 0.96) || createMountainGoat(colorHex);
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
    if (obj.isSkinnedMesh) obj.skeleton.dispose();
    if (obj.geometry && !obj.geometry.userData.shared && !disposedGeos.has(obj.geometry)) {
      disposedGeos.add(obj.geometry);
      obj.geometry.dispose();
    }
    const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
    for (const mat of mats) {
      if (!mat || mat.userData?.shared || disposedMats.has(mat)) continue;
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
