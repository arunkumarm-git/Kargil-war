/* Unified Quaternius GLB / GLTF / FBX + Procedural Fallback Asset Loader.
   - Shares one cached download across many soldiers using SkeletonUtils.clone().
   - Drives all 43 embedded skeletal animations in models/characters/soldier_ual.glb.
   - Attaches real Quaternius FBX rifles onto the hand_r bone!
   - Falls back cleanly to articulated procedural rigs if any file is absent or still loading. */
import { THREE } from './three-global.js';
import '../kargil-assets.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { createTacticalSoldier, createShepherd, createMountainGoat, createYak, createRifle } from './characters.js';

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
    for (const role of ['arjun', 'thapa', 'rao', 'joseph', 'imran', 'enemy', 'shepherd']) {
      const p = `models/characters/${role}.glb`;
      if (hasAsset(p)) gltfs.push(p);
    }
    for (const p of gltfs) if (hasAsset(p)) tasks.push(loadGltfCached(p));
    const fbxs = [
      'models/weapons/insas.fbx',
      'models/weapons/slr.fbx',
      'models/weapons/carbine.fbx',
      'models/equipment/radio.fbx',
      'models/equipment/backpack.fbx',
      'models/equipment/canteen.fbx',
      'models/equipment/bandages.fbx',
      'models/equipment/first_aid_hard.fbx',
      'models/equipment/compass.fbx',
      'models/equipment/scope.fbx',
      'models/equipment/bipod.fbx',
      'models/structures/tent.fbx',
      'models/props/bonfire.fbx',
      'models/props/bonfire_fire.fbx',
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

function normalizeToLength(obj, targetLength) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim > 0.001) obj.scale.multiplyScalar(targetLength / maxDim);
}

/* Instantiate a real Quaternius FBX gun scaled cleanly in meters! */
export function createWeaponModel(weaponId = 'insas') {
  const map = {
    insas: { path: 'models/weapons/insas.fbx', len: 0.92 },
    slr: { path: 'models/weapons/slr.fbx', len: 1.08 },
    smg: { path: 'models/weapons/carbine.fbx', len: 0.62 },
    carbine: { path: 'models/weapons/carbine.fbx', len: 0.62 },
  };
  const spec = map[weaponId] || map.insas;
  const cached = fbxCache.get(spec.path);
  if (!cached) return null;
  const clone = cached.clone(true);
  normalizeToLength(clone, spec.len);
  // Orient FBX gun so barrel points cleanly along +Z forward (handles X-aligned Quaternius exports!)
  clone.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(clone);
  const sz = b.getSize(new THREE.Vector3());
  if (sz.x > sz.z) {
    clone.rotation.y = -Math.PI * 0.5;
  }
  // Center gun nicely at grip height
  clone.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(clone);
  const c2 = b2.getCenter(new THREE.Vector3());
  clone.position.sub(new THREE.Vector3(c2.x, c2.y, c2.z - sz.x * 0.12));

  clone.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      const m = o.material;
      if (m && m.clone) {
        const cm = m.clone();
        cm.metalness = 0.58;
        cm.roughness = 0.45;
        o.material = cm;
      }
    }
  });
  return clone;
}

/* Instantiate an optional Quaternius Survival/Animal asset scaled cleanly. */
export function tryCreateProp(name, targetHeight = 1.2) {
  const fbxMap = {
    tent: 'models/structures/tent.fbx',
    bonfire: 'models/props/bonfire.fbx',
    bonfire_fire: 'models/props/bonfire_fire.fbx',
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

/* Role-tinted cloth palette for Quaternius UAL1_Standard.glb humanoid soldiers */
function roleTint(who) {
  switch (who) {
    case 'arjun':
    case 'thapa':
    case 'rao':
    case 'joseph':
    case 'imran':
      return 0x5c663b; // Indian Army olive drab
    case 'shepherd':
      return 0x876f56; // Warm Ladakhi wool phiran
    case 'caller':
      return 0x6a5c44; // Enemy radio operator
    case 'flanker':
      return 0x4f493d; // Dark recon flanker
    case 'gunner':
      return 0x5e5440; // Heavy gunner
    default:
      return 0x7b715c; // Enemy drab tan
  }
}

/* Map our tactical pose names -> actual clip names inside UAL1_Standard.glb! */
const POSE_TO_CLIP = {
  idle: ['Idle_Loop'],
  walk: ['Walk_Loop'],
  sprint: ['Sprint_Loop', 'Jog_Fwd_Loop'],
  crouch: ['Crouch_Idle_Loop'],
  crouchAim: ['Crouch_Idle_Loop'],
  peekLeft: ['Pistol_Aim_Neutral', 'Idle_Loop'],
  peekRight: ['Pistol_Aim_Neutral', 'Idle_Loop'],
  aim: ['Pistol_Aim_Neutral', 'Pistol_Idle_Loop'],
  reload: ['Pistol_Reload', 'Interact'],
  radio: ['Fixing_Kneeling', 'Crouch_Idle_Loop'],
  throw: ['Pistol_Shoot', 'Interact'],
  pointUp: ['Idle_Talking_Loop', 'Idle_Loop'],
  warn: ['Idle_Talking_Loop', 'Idle_Loop'],
  point: ['Idle_Talking_Loop', 'Idle_Loop'],
  flinch: ['Hit_Chest', 'Hit_Head'],
  dead: ['Death01'],
};

/* Primary character factory:
   - Uses a named clothed GLB ONLY when present (e.g. models/characters/arjun.glb, enemy.glb).
   - Otherwise uses our clothed, camo-textured, brown-skinned articulated tactical soldiers
     equipped with REAL Quaternius FBX rifles (insas.fbx / slr.fbx / carbine.fbx)!
   - Avoids using the bare green UAL1 mannequin mesh as a soldier skin. */
export function createSoldier(who = 'arjun', weaponId = 'insas') {
  const namedPath = `models/characters/${who}.glb`;
  const entry = hasAsset(namedPath) ? glbCache.get(namedPath) : null;
  if (!entry) {
    if (who === 'shepherd') return createShepherd();
    const soldier = createTacticalSoldier(who, weaponId);
    // Use preloaded sculpted Quaternius FBX rifles when available; fall back to procedural createRifle!
    const attachRealOrFallback = (wId) => {
      if (wId === 'rl1') {
        if (soldier.userData.parts?.rifle) soldier.userData.parts.rifle.visible = false;
        return;
      }
      if (who === 'driver') return;
      const realGun = createWeaponModel(wId);
      if (realGun && soldier.userData.attachWeaponVisual) {
        soldier.userData.attachWeaponVisual(realGun);
        return;
      }
      const nextGun = createRifle(wId);
      if (nextGun && soldier.userData.attachWeaponVisual) {
        soldier.userData.attachWeaponVisual(nextGun);
      }
    };
    attachRealOrFallback(weaponId);
    soldier.userData.swapWeaponModel = attachRealOrFallback;
    return soldier;
  }

  const root = new THREE.Group();
  const rig = SkeletonUtils.clone(entry.scene);
  normalizeToHeight(rig, 1.76);
  root.add(rig);

  const isEnemy = ['enemy', 'caller', 'flanker', 'gunner'].includes(who);
  const tint = new THREE.Color(roleTint(who));
  let headBone = null;
  let rightHandBone = null;
  let spineBone = null;

  rig.traverse((o) => {
    if (o.isBone || o.type === 'Bone') {
      const n = o.name.toLowerCase();
      if (n === 'head') headBone = o;
      else if (n === 'hand_r') rightHandBone = o;
      else if (n === 'spine_03') spineBone = o;
    }
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      const mat = o.material ? o.material.clone() : new THREE.MeshStandardMaterial({ roughness: 0.85 });
      if (mat.color) mat.color.copy(tint);
      mat.roughness = 0.88;
      mat.metalness = 0.05;
      o.material = mat;
    }
  });

  // Attach recognizable silhouette gear onto bones!
  const helmetColor = who === 'caller' ? 0x6b6048 : who === 'flanker' ? 0x454135 : isEnemy ? 0x867e67 : 0x3f4726;
  if (headBone) {
    if (who === 'shepherd') {
      const turban = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.16, 0.14, 10),
        new THREE.MeshStandardMaterial({ color: 0xe3d8c3, roughness: 0.94 })
      );
      turban.position.set(0, 0.16, 0);
      headBone.add(turban);
    } else {
      const helmet = new THREE.Mesh(
        new THREE.SphereGeometry(0.165, 10, 8),
        new THREE.MeshStandardMaterial({ color: helmetColor, roughness: 0.72, metalness: 0.15 })
      );
      helmet.scale.set(1.0, 0.78, 1.05);
      helmet.position.set(0, 0.15, 0);
      helmet.castShadow = true;
      headBone.add(helmet);
    }
  }

  let radioBeacon = null;
  if (spineBone && who !== 'shepherd') {
    const pack = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.38, 0.16),
      new THREE.MeshStandardMaterial({ color: isEnemy ? 0x524c3e : 0x444729, roughness: 0.92 })
    );
    pack.position.set(0, 0.08, -0.2);
    pack.castShadow = true;
    spineBone.add(pack);
    if (who === 'imran' || who === 'caller') {
      const ant = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.008, 0.85, 6),
        new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4, metalness: 0.8 })
      );
      ant.position.set(0.1, 0.48, -0.26);
      spineBone.add(ant);
      if (who === 'caller') {
        radioBeacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.055, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xffa833 })
        );
        radioBeacon.position.set(0.1, 0.92, -0.26);
        spineBone.add(radioBeacon);
      }
    }
    if (who === 'joseph') {
      const rMat = new THREE.MeshBasicMaterial({ color: 0xc8262b });
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.02), rMat);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.02), rMat);
      c1.position.set(0, 0.08, -0.29);
      c2.position.set(0, 0.08, -0.29);
      spineBone.add(c1, c2);
    }
  }

  // Attach real Quaternius FBX rifle onto right hand (or fallback muzzle anchor)
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0.15, 1.32, 0.72);
  root.add(muzzlePoint);

  let attachedWeapon = null;
  if (who !== 'shepherd' && rightHandBone) {
    attachedWeapon = createWeaponModel(weaponId);
    if (attachedWeapon) {
      attachedWeapon.position.set(0.04, 0.02, 0.12);
      attachedWeapon.rotation.set(0, Math.PI, Math.PI * 0.5);
      rightHandBone.add(attachedWeapon);
    }
  } else if (who === 'shepherd' && rightHandBone) {
    const staff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.016, 1.5, 6),
      new THREE.MeshStandardMaterial({ color: 0x523926, roughness: 0.9 })
    );
    staff.position.set(0.02, 0.2, 0.02);
    rightHandBone.add(staff);
  }

  // AnimationMixer wiring all 43 clips!
  const mixer = new THREE.AnimationMixer(rig);
  const clipByName = new Map(entry.animations.map((c) => [c.name, c]));
  let currentAction = null;
  let currentPoseName = '';
  let flinchTimer = 0;

  const playPoseClip = (pose) => {
    const candidates = POSE_TO_CLIP[pose] || POSE_TO_CLIP.idle;
    let clip = null;
    for (const c of candidates) {
      if (clipByName.has(c)) {
        clip = clipByName.get(c);
        break;
      }
    }
    if (!clip) clip = entry.animations[0];
    if (!clip) return;
    const nextAction = mixer.clipAction(clip);
    if (pose === 'dead') {
      nextAction.setLoop(THREE.LoopOnce, 1);
      nextAction.clampWhenFinished = true;
    } else {
      nextAction.setLoop(THREE.LoopRepeat, Infinity);
    }
    if (currentAction && currentAction !== nextAction) {
      nextAction.reset().fadeIn(0.16).play();
      currentAction.fadeOut(0.16);
    } else if (!currentAction) {
      nextAction.reset().play();
    }
    currentAction = nextAction;
  };

  playPoseClip('idle');
  currentPoseName = 'idle';

  root.userData.isRiggedGlb = true;
  root.userData.muzzlePoint = muzzlePoint;
  root.userData.helmetColor = helmetColor;
  root.userData.isEnemy = isEnemy;
  root.userData.role = who;

  root.userData.triggerFlinch = () => {
    flinchTimer = 0.25;
  };

  root.userData.setPose = (pose = 'idle', t = 0, dt = 0.016) => {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    let effectivePose = pose;
    if (flinchTimer > 0 && pose !== 'dead') {
      flinchTimer -= safeDt;
      effectivePose = 'flinch';
    }
    if (effectivePose !== currentPoseName) {
      currentPoseName = effectivePose;
      playPoseClip(effectivePose);
    }
    mixer.update(safeDt);

    if (radioBeacon) {
      const pulse = pose === 'radio' ? 0.5 + 0.5 * Math.sin(t * 16) : 0.25;
      radioBeacon.material.color.setHex(
        pose === 'radio' ? (pulse > 0.5 ? 0xff4422 : 0xffcc44) : 0xffa833
      );
      radioBeacon.scale.setScalar(pose === 'radio' ? 1.15 + pulse * 0.65 : 0.8);
    }
  };

  root.userData.swapWeaponModel = (newWeaponId) => {
    if (!rightHandBone || who === 'shepherd') return;
    if (attachedWeapon) {
      rightHandBone.remove(attachedWeapon);
      disposeObject(attachedWeapon);
      attachedWeapon = null;
    }
    attachedWeapon = createWeaponModel(newWeaponId);
    if (attachedWeapon) {
      attachedWeapon.position.set(0.04, 0.02, 0.12);
      attachedWeapon.rotation.set(0, Math.PI, Math.PI * 0.5);
      rightHandBone.add(attachedWeapon);
    }
  };

  root.userData.walk = (s) => {
    root.userData.setPose(Math.abs(s) > 0.001 ? 'walk' : 'idle', s, 0.025);
  };

  return root;
}

export function createAsset(kind, ...args) {
  const propHeights = {
    tent: 2.8,
    radio: 0.55,
    medkit: 0.35,
    bonfire: 0.65,
    bonfire_fire: 0.9,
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
    if (obj.geometry && !disposedGeos.has(obj.geometry)) {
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
