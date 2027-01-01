/* Skinned soldiers: one merged mesh per outfit (three detail levels), clip-driven legs,
   and a procedural upper body whose hands are placed on the rifle with IK.
   Built from models/characters/soldier.glb, see scripts/build-soldier.py.
   Everything is evaluated in the soldier's own space: metres, +Z forward, right hand at -X. */
import { THREE } from './three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { bindLight } from './ground.js';
import { createWeapon } from './weapon-models.js';

const BONES = ['root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head',
  'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
  'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];
export const BONE = Object.fromEntries(BONES.map((n, i) => [n, i]));
const N = BONES.length;
const LOD_DISTANCE = [11, 30];
const GUN_SCALE = 0.94;

const OUTFITS = {
  arjun: { tex: 'indian', gear: ['belt', 'webbing', 'pack', 'helmet', 'scarf'] },
  thapa: { tex: 'indian', gear: ['collar', 'belt', 'webbing', 'smallpack', 'helmet', 'moustache'], scale: 0.97 },
  rao: { tex: 'indian', gear: ['collar', 'belt', 'webbing', 'pack', 'helmet', 'goggles'], scale: 1.01 },
  joseph: { tex: 'indian', gear: ['collar', 'belt', 'webbing', 'pack', 'helmet', 'medic'], scale: 0.99 },
  imran: { tex: 'indian', gear: ['collar', 'belt', 'webbing', 'pack', 'radio', 'helmet'], scale: 0.98 },
  major: { tex: 'indian', gear: ['collar', 'belt', 'webbing', 'beret', 'moustache'], unarmed: true, scale: 1.02 },
  general: { tex: 'indian', gear: ['collar', 'belt', 'beret', 'scarf', 'moustache'], unarmed: true, scale: 1.01 },
  asPorter: { tex: 'shepherd', gear: ['belt', 'pack', 'scarf', 'beanie', 'moustache'], unarmed: true, scale: 1.01 }, // The general, hidden among the porters
  disguise: { tex: 'enemy', gear: ['belt', 'rig', 'scarf', 'pakol'] }, // Arjun in a sentry's uniform
  driver: { tex: 'driver', gear: ['collar', 'belt', 'beret', 'moustache'], unarmed: true },
  sepoy: { tex: 'indian', gear: ['belt', 'webbing'], heads: [['pack', 'helmet'], ['collar', 'smallpack', 'helmet', 'moustache'], ['pack', 'helmet', 'scarf'], ['collar', 'pack', 'helmet']] }, // Men of other sections and battalions
  porter: { tex: 'shepherd', gear: ['belt', 'pack', 'scarf'], heads: [['beanie'], ['pakol', 'beard'], ['beanie', 'moustache']], unarmed: true, scale: 0.97 }, // Villagers who carry for the army
  enemy: { tex: 'enemy', gear: ['belt', 'rig', 'smallpack', 'scarf'], heads: [['helmet'], ['pakol', 'beard'], ['helmet', 'moustache'], ['beanie']] },
  caller: { tex: 'enemy', gear: ['collar', 'belt', 'rig', 'pack', 'radio', 'helmet'] },
  flanker: { tex: 'flanker', gear: ['belt', 'rig', 'scarf', 'beanie'], scale: 0.97 },
  gunner: { tex: 'enemy', gear: ['collar', 'belt', 'rig', 'bandolier', 'pack', 'helmet', 'beard'], scale: 1.05 },
  shepherd: { tex: 'shepherd', gear: ['robe', 'belt', 'scarf', 'pakol', 'beard'], unarmed: true, scale: 0.96 },
};
const ENEMY_ROLES = ['enemy', 'caller', 'flanker', 'gunner'];
const HELMET_COLOR = { caller: 0x6b6048, flanker: 0x4b473a, driver: 0x4d4b32 };

/* ------------------------------------------------------------------ shared asset */
let asset = null; // { parts, clips, rest, restWorld, inverses, materials }

export const soldierReady = () => asset !== null;

/* Terrain height (x, z) => y, used to place feet. Null leaves every soldier on flat ground. */
let groundAt = null;
export const setSoldierGround = (fn) => { groundAt = fn; };

/* Weeks in the field: faded cloth, and dust that lies thickest on the boots and trousers. The sky behind a
   man also lights the edge of his clothes, which lifts him off dark ground. */
function weathered(shader) {
  bindLight(shader);
  shader.vertexShader = `varying float vStanding;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vStanding = position.y; // Height on a man standing up')}`;
  shader.fragmentShader = `uniform vec3 uSkyLight;\nvarying float vStanding;\n${shader.fragmentShader
    .replace('#include <map_fragment>', `#include <map_fragment>
      vec3 faded = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, 0.68);
      diffuseColor.rgb = mix(faded, vec3(0.27, 0.23, 0.175), 0.08 + 0.24 * (1.0 - smoothstep(0.04, 0.8, vStanding)));`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      float edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      reflectedLight.indirectDiffuse += uSkyLight * (0.012 + 0.2 * edge * edge * edge);`)}`;
}

/* Copies the piece geometries out of the glTF; index lists are kept per detail level. */
export function registerSoldierAsset(gltf, textures, normalMap) {
  const parts = {};
  const nodes = {};
  gltf.scene.traverse((o) => {
    nodes[o.name] = o;
    if (!o.isSkinnedMesh) return;
    const [, name, lod] = o.name.match(/^(.*)_(\d)$/);
    (parts[name] ||= { attributes: o.geometry.attributes, index: [] }).index[lod] = o.geometry.index.array;
  });
  const rest = BONES.map((n) => ({ p: nodes[n].position.clone(), q: nodes[n].quaternion.clone(), parent: BONES.indexOf(nodes[n].parent.name) }));
  const inverses = gltf.scene.getObjectByProperty('isSkinnedMesh', true).skeleton.boneInverses.map((m) => m.clone());
  const materials = {};
  for (const [name, map] of Object.entries(textures)) {
    const m = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.7, side: THREE.DoubleSide });
    m.userData.shared = true;
    m.onBeforeCompile = weathered;
    materials[name] = m;
  }
  asset = { parts, rest, inverses, materials, clips: {}, restWorld: null };

  for (const a of gltf.animations) {
    const frames = a.tracks[0].times.length;
    const clip = { frames, q: new Float32Array(frames * N * 4), hip: new Float32Array(frames * 3), loop: true };
    for (let f = 0; f < frames; f++) for (let b = 0; b < N; b++) rest[b].q.toArray(clip.q, (f * N + b) * 4);
    for (const t of a.tracks) {
      const [bone, path] = t.name.split('.');
      if (path === 'position') clip.hip.set(t.values);
      else for (let f = 0; f < frames; f++) for (let k = 0; k < 4; k++) clip.q[(f * N + BONE[bone]) * 4 + k] = t.values[f * 4 + k];
    }
    asset.clips[a.name] = clip;
  }
  authorClips();
}

const geometryCache = new Map();

function outfitGeometry(gear) {
  const key = gear.join();
  if (geometryCache.has(key)) return geometryCache.get(key);
  const parts = ['body', 'hem', ...gear].map((n) => asset.parts[n]);
  const count = parts.reduce((s, p) => s + p.attributes.position.count, 0);
  const attrs = {
    position: new THREE.BufferAttribute(new Float32Array(count * 3), 3),
    normal: new THREE.BufferAttribute(new Int8Array(count * 4), 4, true),
    uv: new THREE.BufferAttribute(new Uint16Array(count * 2), 2, true),
    skinIndex: new THREE.BufferAttribute(new Uint8Array(count * 4), 4),
    skinWeight: new THREE.BufferAttribute(new Uint8Array(count * 4), 4, true),
  };
  const lods = [[], [], []];
  let base = 0;
  for (const p of parts) {
    const a = p.attributes;
    const n = a.position.count;
    attrs.position.array.set(a.position.array, base * 3);
    attrs.uv.array.set(a.uv.array, base * 2);
    attrs.skinIndex.array.set(a.skinIndex.array, base * 4);
    attrs.skinWeight.array.set(a.skinWeight.array, base * 4);
    for (let i = 0; i < n; i++) attrs.normal.setXYZW(base + i, a.normal.getX(i), a.normal.getY(i), a.normal.getZ(i), 0);
    p.index.forEach((idx, l) => { for (const i of idx) lods[l].push(i + base); });
    base += n;
  }
  const geos = lods.map((idx) => {
    const g = new THREE.BufferGeometry();
    for (const [n, a] of Object.entries(attrs)) g.setAttribute(n, a);
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
    g.userData.shared = true; // disposeObject leaves cached geometry alone
    return g;
  });
  geometryCache.set(key, geos);
  return geos;
}

/* ------------------------------------------------------------------ maths */
const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const RAD = Math.PI / 180;
const clamp = THREE.MathUtils.clamp;
const ramp = (a, b, x) => clamp((x - a) / (b - a), 0, 1);
const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _x = V(), _y = V(), _z = V();
const _q = Q(), _q2 = Q(), _q3 = Q(), _footQ = Q(), _m = new THREE.Matrix4(), _euler = new THREE.Euler();

const eulerQ = (out, pitch, yaw, roll) => out.setFromEuler(_euler.set(pitch, yaw, roll, 'YXZ'));

/* Limb bones run along +Y and bend towards +Z, so the elbow or knee points to -Z. */
export function limbQuat(out, dir, pole) {
  _y.copy(dir).normalize();
  _z.copy(pole).addScaledVector(_y, -pole.dot(_y));
  if (_z.lengthSq() < 1e-8) _z.set(_y.y, _y.z, _y.x).addScaledVector(_y, -(_y.y * _y.x + _y.z * _y.y + _y.x * _y.z));
  _z.normalize().negate();
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

/* A pose being evaluated: local rotations plus soldier-space results. */
class Skeleton {
  constructor() {
    this.lq = asset.rest.map((r) => r.q.clone());
    this.hip = asset.rest[1].p.clone();
    this.wq = BONES.map(Q);
    this.wp = BONES.map(V);
  }

  fk(from = 0, to = N) {
    for (let i = from; i < to; i++) this.fkBone(i);
  }

  fkBone(i) {
    const r = asset.rest[i];
    const t = i === 1 ? this.hip : r.p;
    if (r.parent < 0) {
      this.wq[i].copy(this.lq[i]);
      this.wp[i].copy(t);
    } else {
      this.wq[i].multiplyQuaternions(this.wq[r.parent], this.lq[i]);
      this.wp[i].copy(t).applyQuaternion(this.wq[r.parent]).add(this.wp[r.parent]);
    }
  }

  /* Set a bone's soldier-space rotation; optionally keep part of its current one. */
  setWorld(i, q, weight = 1) {
    const p = asset.rest[i].parent;
    _q3.copy(this.wq[p]).invert().multiply(q);
    if (weight >= 1) this.lq[i].copy(_q3);
    else this.lq[i].slerp(_q3, weight);
    this.fkBone(i);
  }

  /* Two-bone reach. `first` is the upper limb bone; lower limb and end follow it in the list. */
  reach(first, target, pole, endQ, weight = 1) {
    const l1 = asset.rest[first + 1].p.length();
    const l2 = asset.rest[first + 2].p.length();
    const from = _a.copy(this.wp[first]);
    const to = _b.subVectors(target, from);
    const d = clamp(to.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.998);
    to.normalize();
    const cos = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const side = _c.copy(pole).addScaledVector(to, -pole.dot(to)).normalize();
    const elbow = _d.copy(to).multiplyScalar(cos * l1).addScaledVector(side, Math.sqrt(1 - cos * cos) * l1);
    const lower = _e.copy(to).multiplyScalar(d).sub(elbow);
    this.setWorld(first, limbQuat(_q, elbow, side), weight);
    limbQuat(_q, lower, side);
    if (endQ) { // Share the wrist twist with the forearm
      _a.copy(Z).applyQuaternion(endQ).negate();
      _q.slerp(limbQuat(_q2, lower, _a), 0.45);
    }
    this.setWorld(first + 1, _q, weight);
    if (endQ) this.setWorld(first + 2, endQ, weight);
    else {
      this.lq[first + 2].slerp(asset.rest[first + 2].q, weight);
      this.fkBone(first + 2);
    }
  }

  /* Move a foot by `offset` and tilt it, bending the knee but keeping the clip's own twist. */
  shiftFoot(first, offset, tilt) {
    const l1 = asset.rest[first + 1].p.length();
    const l2 = asset.rest[first + 2].p.length();
    const [hip, knee, foot] = [this.wp[first], this.wp[first + 1], this.wp[first + 2]];
    _footQ.multiplyQuaternions(tilt, this.wq[first + 2]);
    const upper = _a.subVectors(knee, hip).normalize();
    const lower = _b.subVectors(foot, knee).normalize();
    const to = _c.copy(foot).add(offset).sub(hip);
    const d = clamp(to.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.998);
    to.normalize();
    const cos = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const side = _d.copy(upper);
    side.z += 0.05; // A straight leg still bends forward
    side.addScaledVector(to, -side.dot(to)).normalize();
    const newUpper = _e.copy(to).multiplyScalar(cos * l1).addScaledVector(side, Math.sqrt(1 - cos * cos) * l1);
    const newLower = _x.copy(to).multiplyScalar(d).sub(newUpper).normalize();
    _q.setFromUnitVectors(upper, newUpper.normalize());
    lower.applyQuaternion(_q);
    this.setWorld(first, _q2.multiplyQuaternions(_q, this.wq[first]));
    this.fkBone(first + 1);
    _q.setFromUnitVectors(lower, newLower);
    this.setWorld(first + 1, _q2.multiplyQuaternions(_q, this.wq[first + 1]));
    this.fkBone(first + 2);
    this.setWorld(first + 2, _footQ);
    this.fkBone(first + 3);
  }
}

/* ------------------------------------------------------------------ authored body poses
   The clip library has no rifle, prone or casualty poses, so these are posed here. */
function authorClips() {
  const s = new Skeleton();
  s.fk();
  asset.restWorld = { q: s.wq.map((q) => q.clone()), p: s.wp.map((p) => p.clone()) };

  const author = (name, frames, fn) => {
    const clip = { frames, q: new Float32Array(frames * N * 4), hip: new Float32Array(frames * 3) };
    for (let f = 0; f < frames; f++) {
      const o = { spine: 0, roll: 0, yaw: 0, toe: [0, 0], turnout: 8, poles: null, ...fn((f / Math.max(1, frames - 1)) * Math.PI * 2) };
      asset.rest.forEach((r, i) => s.lq[i].copy(r.q));
      s.fk(0, 1);
      s.hip.set(...o.hip).applyQuaternion(_q.copy(s.wq[0]).invert());
      s.fkBone(1);
      s.setWorld(1, _q.multiplyQuaternions(eulerQ(_q2, o.pitch * RAD, o.yaw * RAD, o.roll * RAD), asset.restWorld.q[1]));
      for (let i = 2; i <= 4; i++) {
        s.fkBone(i);
        s.setWorld(i, _q.multiplyQuaternions(_q2.setFromAxisAngle(X, (o.spine / 3) * RAD), s.wq[i]));
      }
      s.fk(5);
      [['thigh_l', 1], ['thigh_r', -1]].forEach(([bone, side], k) => {
        const i = BONE[bone];
        eulerQ(_q2, o.toe[k] * RAD, side * o.turnout * RAD, 0).multiply(asset.restWorld.q[i + 2]);
        const pole = o.poles ? new THREE.Vector3(...o.poles[k]) : new THREE.Vector3(side * 0.22, 0.25, 1);
        s.reach(i, new THREE.Vector3(...o.feet[k]), pole, new THREE.Quaternion().copy(_q2));
        s.fkBone(i + 3);
      });
      s.lq.forEach((q, i) => q.toArray(clip.q, (f * N + i) * 4));
      s.hip.toArray(clip.hip, f * 3);
    }
    asset.clips[name] = clip;
  };

  author('Kneel', 1, () => ({ hip: [0, 0.5, -0.06], pitch: 4, spine: 10, feet: [[0.15, 0.088, 0.29], [-0.13, 0.13, -0.47]], toe: [0, 62] }));
  author('Air', 1, () => ({ hip: [0, 0.95, 0], pitch: 8, spine: 8, feet: [[0.12, 0.27, 0.18], [-0.12, 0.33, -0.26]], toe: [14, 48] }));
  author('Prone', 1, () => ({ hip: [0, 0.135, -0.34], pitch: 84, spine: -30, feet: [[0.26, 0.12, -1.17], [-0.24, 0.12, -1.18]], toe: [75, 75], turnout: 25, poles: [[0.4, -1, 0], [-0.4, -1, 0]] }));
  author('Crawl', 13, (a) => {
    const c = Math.sin(a);
    return { hip: [0, 0.145, -0.34], pitch: 84, spine: -28, yaw: c * 7, feet: [[0.27, 0.12, -1.02 + c * 0.2], [-0.27, 0.12, -1.02 - c * 0.2]], toe: [75, 75], turnout: 25, poles: [[1, -0.25, 0.2], [-1, -0.25, 0.2]] };
  });
  author('Wounded', 1, () => ({ hip: [0, 0.13, -0.1], pitch: -34, spine: 34, roll: 5, feet: [[0.17, 0.075, 0.72], [-0.14, 0.09, 0.42]], toe: [-22, 0], turnout: 18 }));
  // Afloat: the root hangs about 1.4 m under the surface
  author('Swim', 13, (a) => {
    const c = Math.sin(a * 2);
    return { hip: [0, 1.2, -0.25], pitch: 74, spine: -16, yaw: Math.sin(a) * 6, feet: [[0.13, 1.0 + c * 0.15, -1.03], [-0.13, 1.0 - c * 0.15, -1.03]], toe: [75, 75], poles: [[0.3, -1, 0], [-0.3, -1, 0]] };
  });
  // Draped over the carrier's shoulders; coordinates are the carrier's
  author('Carried', 1, () => ({ hip: [-0.27, 1.60, -0.14], pitch: 90, yaw: 90, spine: 0, feet: [[-0.66, 1.03, 0.1], [-0.6, 1.0, -0.06]], turnout: 0, toe: [60, 60], poles: [[-1, 0.1, 0.4], [-1, 0.1, -0.2]] }));
}

/* ------------------------------------------------------------------ upper body
   gun: [x, y, z] from the chest joint, rot: [pitch, yaw, roll] degrees (+pitch = muzzle down, +yaw = to his left)
   spine: [pitch, yaw]; hands: 'grip' | 'fore' | 'mag' | [x, y, z] from the chest | null = clip */
const HOLD = {
  ready: { gun: [-0.12, -0.07, 0.23], rot: [28, 42, -8], spine: [2, -14] },
  walk: { gun: [-0.12, -0.05, 0.23], rot: [24, 44, -8], spine: [5, -12] },
  sprint: { gun: [-0.13, -0.05, 0.22], rot: [-36, 52, -12], spine: [9, -8] },
  aim: { gun: [-0.085, 0.158, 0.315], rot: [0, 1, 0], spine: [7, -34], look: 1 },
  prone: { gun: [-0.075, 0.13, 0.37], rot: [0, 0, 0], spine: [0, -8], look: 1 },
  reload: { gun: [-0.11, -0.01, 0.25], rot: [-22, 28, 24], spine: [9, -10], l: 'mag' },
  proneReload: { gun: [-0.09, 0.05, 0.3], rot: [-16, 20, 30], spine: [0, -8], l: 'mag' },
  throw: { gun: [0.09, -0.09, 0.22], rot: [-30, 55, 0], spine: [-4, 22], r: 'throw', look: 1 },
  radio: { gun: [-0.16, -0.16, 0.24], rot: [18, 34, 0], spine: [12, 0], l: [0.115, 0.27, 0.12] },
  up: { gun: [0.10, -0.14, 0.2], rot: [35, 30, 0], spine: [-3, 8], r: [-0.26, 0.42, 0.34], l: 'fore' },
  wave: { gun: [0.10, -0.14, 0.2], rot: [35, 30, 0], spine: [2, 6], r: 'wave', l: 'fore' },
  brace: { gun: [-0.05, -0.2, 0.2], rot: [40, 40, 0], spine: [24, 0], r: 'helmet', l: 'helmet' },
  launcher: { gun: [-0.13, 0.20, 0.13], rot: [0, 0, 0], spine: [4, -14], look: 1 },
  wounded: { gun: null, spine: [0, 0], r: [-0.36, -0.29, -0.13], l: [0.03, -0.19, 0.17] },
  carried: { gun: null, spine: [0, 0], r: [0.08, -0.42, -0.16], l: [0.14, -0.43, 0.06], still: true },
  carrying: { gun: [-0.02, -0.12, 0.2], rot: [62, 60, 0], spine: [13, 0], r: [-0.27, 0.14, 0.2], l: [0.3, 0.14, 0.2] },
  point: { gun: null, spine: [4, 14], r: [-0.17, 0.22, 0.56] },
  warn: { gun: null, spine: [9, 0], r: [-0.2, 0.08, 0.42] },
  salute: { gun: null, spine: [-2, 0], r: [-0.13, 0.37, 0.1] },
  write: { gun: null, spine: [14, 0], r: 'write', l: [0.1, -0.09, 0.27] },
  climb: { gun: null, spine: [16, 0], l: 'rope', r: 'rope' },
  empty: { gun: null, spine: [1, 0] },
  swim: { gun: null, spine: [-4, 0], l: 'stroke', r: 'stroke' },
  swimTow: { gun: null, spine: [-4, 0], l: 'stroke', r: [-0.24, -0.1, -0.42] },
  tread: { gun: null, spine: [4, 0], l: 'scull', r: 'scull' },
  drown: { gun: null, spine: [-8, 0], l: 'flail', r: 'flail' },
};
const POLE = { l: new THREE.Vector3(0.55, -1, -0.12), r: new THREE.Vector3(-0.5, -1, -0.12) };

/* Hand rotations in gun space (palm faces, fingers wrap) and where the fist closes. */
const basisQ = (y, z) => Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(y, z), y, z));
const GRIP_Q = basisQ(new THREE.Vector3(0, -0.34, 0.94).normalize(), new THREE.Vector3(0, 0.94, 0.34).normalize());
const foreY = new THREE.Vector3(-0.62, 0.22, 0.75).normalize();
const foreX = new THREE.Vector3(0.1, 1, -0.2).addScaledVector(foreY, -new THREE.Vector3(0.1, 1, -0.2).dot(foreY)).normalize();
const FORE_Q = basisQ(foreY, V().crossVectors(foreX, foreY));
const STAFF_Q = basisQ(new THREE.Vector3(-0.35, 0, 0.94).normalize(), Y);
const FIST_R = new THREE.Vector3(-0.032, 0.082, 0.0); // hand_r palm is local -X
const FIST_L = new THREE.Vector3(0.036, 0.085, 0.0); // hand_l palm is local +X

const CADENCE = [[0, 0.45], [1, 0.8], [2, 1.05], [3.5, 1.24], [5.4, 1.42], [8.6, 1.78], [12, 2]];
function cadence(v) {
  for (let i = 1; i < CADENCE.length; i++) {
    if (v <= CADENCE[i][0]) return THREE.MathUtils.mapLinear(v, CADENCE[i - 1][0], CADENCE[i][0], CADENCE[i - 1][1], CADENCE[i][1]);
  }
  return 2;
}

const bump = (x, at, width) => Math.exp(-(((x - at) / width) ** 2));

/* Where a reload has got to. through: 0 to 1. away: the magazine, 0 in the rifle to 1 at the pouch.
   onBolt: 1 with the left hand on the cocking handle. bolt: 1 with the handle held back.
   seat: the slap that drives the magazine home. */
function reloadStage(through) {
  const smooth = (x) => x * x * (3 - 2 * x);
  return {
    away: smooth(ramp(0.13, 0.36, through)) * (1 - smooth(ramp(0.48, 0.7, through))),
    onBolt: smooth(ramp(0.735, 0.8, through)),
    bolt: smooth(ramp(0.8, 0.86, through)) * (1 - ramp(0.87, 0.89, through)),
    seat: bump(through, 0.71, 0.025),
    done: through >= 0.94,
  };
}

/* The right hand through a throw, from the chest: back behind the head, over the top, and down across him. */
const THROW = [[0, -0.2, 0.02, 0.24], [0.4, -0.31, 0.32, -0.24], [0.52, -0.25, 0.53, 0.08], [0.64, -0.12, 0.34, 0.5], [1, 0.05, -0.06, 0.36]];
function throwHand(out, through) {
  const i = Math.max(1, THROW.findIndex(([at]) => at >= through));
  const [a, b] = [THROW[i - 1], THROW[i]];
  const u = ramp(a[0], b[0], through);
  return out.set(a[1], a[2], a[3]).lerp(_e.set(b[1], b[2], b[3]), u * u * (3 - 2 * u));
}

const LAYERS = ['Idle_Loop', 'Idle_Talking_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Kneel', 'Prone', 'Crawl', 'Wounded', 'Carried', 'Air', 'Swim'];
const AFLOAT = new Set(['swim', 'swimTow', 'tread', 'drown']);
const lyingDown = (hold) => hold === 'prone' || hold === 'proneReload';
const L = Object.fromEntries(LAYERS.map((n, i) => [n, i]));
const LOCOMOTION = new Set([L.Walk_Loop, L.Jog_Fwd_Loop, L.Sprint_Loop, L.Crouch_Fwd_Loop, L.Crawl, L.Swim]);
let variety = 0;

/* ------------------------------------------------------------------ the soldier */
export function createSkinnedSoldier(who = 'arjun', weaponId = 'insas') {
  const outfit = OUTFITS[who] || OUTFITS.enemy;
  const isEnemy = ENEMY_ROLES.includes(who);
  const heads = outfit.heads ? outfit.heads[variety++ % outfit.heads.length] : [];
  const geos = outfitGeometry([...outfit.gear, ...heads]);

  const root = new THREE.Group();
  root.scale.setScalar(outfit.scale || 1);
  const bones = BONES.map((name, i) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.copy(asset.rest[i].p);
    return b;
  });
  bones.forEach((b, i) => (i === 0 ? root : bones[asset.rest[i].parent]).add(b));
  const mesh = new THREE.SkinnedMesh(geos[1], asset.materials[outfit.tex]);
  mesh.name = 'soldier-body';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.bind(new THREE.Skeleton(bones, asset.inverses), new THREE.Matrix4());
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.7);
  mesh.onBeforeRender = (_r, _s, camera) => { // Takes effect from the next frame
    const e = mesh.matrixWorld.elements;
    const c = camera.matrixWorld.elements;
    const d = (Math.hypot(e[12] - c[12], e[13] + 1 - c[13], e[14] - c[14]) * 1.8) / camera.projectionMatrix.elements[5];
    mesh.geometry = geos[d < LOD_DISTANCE[0] ? 0 : d < LOD_DISTANCE[1] ? 1 : 2];
  };
  root.add(mesh);
  const blob = KargilGraphics.createContactShadow(0.6, 0.8);
  root.add(blob);

  const s = new Skeleton();
  const rifle = new THREE.Group();
  const muzzlePoint = new THREE.Object3D();
  rifle.add(muzzlePoint);
  rifle.visible = !outfit.unarmed;
  root.add(rifle);
  let gun = null;
  const setGun = (id) => {
    if (gun) rifle.remove(gun);
    gun = createWeapon(id === 'rl1' ? 'insas' : id, { looseMag: who === 'arjun' || who === 'disguise' });
    gun.scale.setScalar(GUN_SCALE);
    rifle.add(gun);
    muzzlePoint.position.copy(gun.userData.muzzle).multiplyScalar(GUN_SCALE);
  };
  if (!outfit.unarmed) setGun(weaponId);

  // Only the player ever shoulders the rocket launcher
  let launcher = null;
  const launcherMuzzle = new THREE.Object3D();
  if (who === 'arjun') {
    launcher = createWeapon('launcher');
    launcherMuzzle.position.copy(launcher.userData.muzzle);
    launcher.add(launcherMuzzle);
    launcher.visible = false;
    root.add(launcher);
  }

  const inHand = (hand, geo, color) => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.75 }));
    m.castShadow = true;
    bones[BONE[hand]].add(m);
    return m;
  };
  let grenade = null; // In his hand while it cooks
  if (who === 'arjun' || who === 'disguise') {
    grenade = inHand('hand_r', new THREE.SphereGeometry(0.036, 10, 8).scale(1, 1.25, 1), 0x3d4a2f);
    grenade.position.set(-0.03, 0.085, 0.01);
    grenade.visible = false;
  }
  let handset = null;
  if (who === 'caller' || who === 'imran') {
    handset = inHand('hand_l', new THREE.CapsuleGeometry(0.019, 0.14, 3, 8), 0x1d1f21);
    handset.position.set(0.035, 0.085, 0);
    handset.rotation.x = Math.PI / 2;
    handset.visible = false;
  }
  let notebook = null; // Thapa's, and later Arjun's
  if (who === 'thapa' || who === 'arjun') {
    const slab = (w, h, d, color) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
    notebook = new THREE.Group();
    notebook.add(slab(0.2, 0.008, 0.14, 0x4e3722), slab(0.188, 0.016, 0.128, 0xeadfc2));
    notebook.visible = false;
    root.add(notebook);
  }
  let staff = null;
  if (who === 'shepherd') {
    staff = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 1.55, 7), new THREE.MeshStandardMaterial({ color: 0x523926, roughness: 0.9 }));
    staff.castShadow = true;
    staff.position.set(0.31, 0.775, 0.27);
    root.add(staff);
  }
  let radioBeacon = null;
  if (who === 'caller') {
    radioBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffa833 }));
    radioBeacon.position.set(-0.1, 2.22, -0.44).sub(asset.restWorld.p[4]).applyQuaternion(_q.copy(asset.restWorld.q[4]).invert()); // Aerial tip
    bones[BONE.spine_03].add(radioBeacon);
  }

  /* ---------------- animation state */
  const weights = new Float32Array(LAYERS.length);
  const goals = new Float32Array(LAYERS.length);
  const gunP = V(), gunQ = Q(), aimQ = Q();
  const wantP = V(), wantQ = Q();
  const hands = {
    l: { i: BONE.upperarm_l, w: 0, p: V(), q: Q(), from: V(), fromQ: Q(), left: 0, mode: null, tq: Q() },
    r: { i: BONE.upperarm_r, w: 0, p: V(), q: Q(), from: V(), fromQ: Q(), left: 0, mode: null, tq: Q() },
  };
  const last = V();
  let started = false;
  let phase = Math.random();
  let idleClock = Math.random() * 10;
  let speed = 0, heading = 0, hipYaw = 0, spinePitch = 0, spineYaw = 0, aimPitch = 0;
  let flinch = 0, flinchSide = 1, crouched = false;
  let kick = 0, kickSide = 1;
  let slowAhead = 0, slowAside = 0, surge = 0, sway = 0; // How he leans into a start, a stop or a turn
  let lastYaw = 0, turning = 0;
  let plant = 0, hipDrop = 0; // How far the feet follow the terrain, and how low the hips sit for it
  const slopeQ = Q(), _footTilt = Q(), footOffset = V();

  const sample = () => {
    let total = 0;
    let first = true;
    s.hip.set(0, 0, 0);
    for (let l = 0; l < LAYERS.length; l++) {
      const w = weights[l];
      if (w < 0.004) continue;
      total += w;
      const clip = asset.clips[LAYERS[l]];
      const span = clip.frames - 1;
      const at = span ? (LOCOMOTION.has(l) ? phase : (idleClock / (span / 24)) % 1) * span : 0;
      const f0 = Math.min(span, Math.floor(at));
      const f1 = Math.min(span, f0 + 1);
      const k = at - f0;
      const mix = w / total;
      for (let i = 1; i < N; i++) {
        _q.fromArray(clip.q, (f0 * N + i) * 4);
        if (k > 0.001) {
          _q2.fromArray(clip.q, (f1 * N + i) * 4);
          _q.slerp(_q2, k);
        }
        if (first) s.lq[i].copy(_q);
        else s.lq[i].slerp(_q, mix);
      }
      const h = clip.hip;
      _a.set(h[f0 * 3] + (h[f1 * 3] - h[f0 * 3]) * k, h[f0 * 3 + 1] + (h[f1 * 3 + 1] - h[f0 * 3 + 1]) * k, h[f0 * 3 + 2] + (h[f1 * 3 + 2] - h[f0 * 3 + 2]) * k);
      s.hip.lerp(_a, mix);
      first = false;
    }
  };

  const setPose = (pose = 'idle', t = 0, dt = 0.016) => {
    const data = root.userData;
    const afloat = AFLOAT.has(pose);
    data.ragdolled = false;
    mesh.boundingSphere.center.set(0, 0.9, 0); // A ragdoll moves it to where he lies
    // One-off calls from cutscenes pass a large dt and expect the finished pose
    const snap = !started || dt >= 0.1;
    const ease = (rate) => (snap ? 1 : 1 - Math.exp(-dt * rate));
    idleClock += Math.min(dt, 0.25);

    /* Legs follow the real ground speed, whatever moves the soldier */
    let vx = 0, vz = 0;
    if (started && dt > 0) {
      vx = (root.position.x - last.x) / dt;
      vz = (root.position.z - last.z) / dt;
      if (Math.hypot(vx, vz) > 14) vx = vz = 0; // Teleported
    }
    last.copy(root.position);
    const v = Math.hypot(vx, vz);
    const rate = started && dt >= 0.1 ? 1 : ease(14);
    speed += (v - speed) * rate;
    let run = speed;
    if (!started && pose === 'sprint') run = speed = 6;
    const facing = root.rotation.y;
    if (started && dt > 0 && !snap) {
      const c = Math.cos(facing), sn = Math.sin(facing);
      const ahead = vx * sn + vz * c, aside = vx * c - vz * sn;
      slowAhead += (ahead - slowAhead) * ease(6);
      slowAside += (aside - slowAside) * ease(6);
      surge += (clamp((ahead - slowAhead) * 0.045, -0.14, 0.16) - surge) * ease(12);
      sway += (clamp((aside - slowAside) * 0.04, -0.14, 0.14) - sway) * ease(12);
      // Turning on the spot, he steps round instead of spinning like a statue
      const spin = Math.abs(Math.atan2(Math.sin(facing - lastYaw), Math.cos(facing - lastYaw))) / dt;
      turning += (Math.min(0.9, spin * 0.24) - turning) * ease(9);
      if (speed < 0.6) run = Math.max(run, turning);
    } else slowAhead = slowAside = surge = sway = turning = 0;
    lastYaw = facing;
    started = true;
    if (v > 0.4 && !afloat) { // A current moves him without turning his hips
      const c = Math.cos(root.rotation.y), sn = Math.sin(root.rotation.y);
      let a = Math.atan2(vx * c - vz * sn, vx * sn + vz * c);
      const back = Math.abs(a) > 1.85;
      if (back) a -= Math.sign(a) * Math.PI;
      heading = back ? -1 : 1;
      hipYaw += (clamp(a, -1.05, 1.05) - hipYaw) * ease(10);
    } else hipYaw += -hipYaw * ease(8);
    const crawling = pose === 'proneCrawl';
    phase += Math.min(dt, 0.1) * (crawling ? clamp(run / 1.65, 0.4, 1.4) : cadence(run)) * (heading || 1);
    phase -= Math.floor(phase);
    data.gait = phase;

    /* Which clips */
    goals.fill(0);
    if (pose === 'crouch' || pose === 'crouchAim' || pose === 'brace' || pose === 'climb') crouched = true;
    else if (pose !== 'reload' && pose !== 'throw') crouched = false;
    let hold = 'ready';
    if (pose === 'wounded') {
      const carried = !!root.parent?.userData.carrying;
      goals[carried ? L.Carried : L.Wounded] = 1;
      hold = carried ? 'carried' : 'wounded';
    } else if (afloat) {
      goals[pose === 'swim' || pose === 'swimTow' ? L.Swim : L.Air] = 1;
      hold = pose;
    } else if (pose === 'prone' || crawling) {
      goals[crawling ? L.Crawl : L.Prone] = 1;
      hold = 'prone';
    } else if (pose === 'radio' || pose === 'write') {
      goals[L.Kneel] = 1;
      hold = pose;
    } else {
      const move = ramp(0.12, 0.7, run);
      if (data.airborne) goals[L.Air] = 1;
      else if (crouched) {
        goals[L.Crouch_Idle_Loop] = 1 - move;
        goals[L.Crouch_Fwd_Loop] = move;
      } else {
        const jog = ramp(1.6, 4.4, run);
        const fast = ramp(5.8, 7.8, run);
        goals[pose === 'point' || pose === 'warn' ? L.Idle_Talking_Loop : L.Idle_Loop] = 1 - move;
        goals[L.Walk_Loop] = move * (1 - jog);
        goals[L.Jog_Fwd_Loop] = move * jog * (1 - fast);
        goals[L.Sprint_Loop] = move * jog * fast;
      }
      hold = { crouchAim: 'aim', aim: 'aim', peekLeft: 'aim', peekRight: 'aim', reload: 'reload', throw: 'throw', shoulderLauncher: 'launcher', brace: 'brace', climb: 'climb', wave: 'wave', pointUp: 'up', point: 'point', warn: 'warn', salute: 'salute', sprint: run > 5.2 ? 'sprint' : 'walk' }[pose] || (run > 0.7 ? 'walk' : 'ready');
    }
    if (data.carrying) hold = 'carrying';
    const reload = data.reload ?? (hold === 'reload' ? (idleClock * 0.62) % 1 : null);
    const stage = reload === null ? null : reloadStage(reload);
    if (hold === 'prone' && stage) hold = 'proneReload';
    const throwing = data.throw ?? null;
    const showLauncher = pose === 'shoulderLauncher' && launcher;
    if (launcher) {
      launcher.visible = !!showLauncher;
      if (showLauncher) rifle.visible = false;
    }
    const armed = showLauncher || rifle.visible;
    if (!armed && !['wounded', 'carried', 'carrying', 'point', 'warn', 'salute', 'brace', 'climb', 'radio', 'write', 'wave', ...AFLOAT].includes(hold)) hold = 'empty';
    const H = HOLD[hold];
    for (let i = 0; i < weights.length; i++) weights[i] += (goals[i] - weights[i]) * ease(11);
    sample();

    /* Hips face the direction of travel, chest keeps facing the target */
    flinch = Math.max(0, flinch - Math.min(dt, 0.1) * 4.5);
    if ((data.kick || 0) > kick + 0.3) kickSide = Math.random() < 0.5 ? -1 : 1;
    kick = Math.max(data.kick || 0, kick * Math.exp(-dt * 16));
    const jolt = kick * Math.min(1.7, data.kickPower ?? 1); // A shot drives back through the shoulder and chest
    const lean = (pose === 'peekLeft' ? 0.2 : pose === 'peekRight' ? -0.2 : 0) + (data.lean || 0) * 0.36 - sway;
    const wantAim = H.look && Number.isFinite(data.aimPitch) ? clamp(data.aimPitch, -0.9, 0.9) : 0;
    aimPitch += (wantAim - aimPitch) * ease(18);
    // Winding up turns the throwing shoulder back; letting go brings it round
    const wound = throwing === null ? 0 : 1 - 2 * ramp(0.4, 0.66, throwing);
    const spine = throwing === null || lyingDown(hold) ? H.spine : [5 - wound * 13, 6 - wound * 30];
    spinePitch += (spine[0] * RAD - spinePitch) * ease(throwing === null ? 11 : 18);
    spineYaw += (spine[1] * RAD - spineYaw) * ease(throwing === null ? 11 : 18);
    const still = H.still ? 0 : 1;
    const breath = Math.sin(idleClock * 1.9) * 0.012 * still;
    // The crouch clips hunch forward for a pistol; straighten the back to shoulder a rifle
    const upright = (weights[L.Crouch_Idle_Loop] + weights[L.Crouch_Fwd_Loop]) * 0.5;
    const pitch = spinePitch - upright + breath + surge - aimPitch * 0.45 - flinch * 0.32 - jolt * 0.04 + (hold === 'wounded' ? Math.sin(t * 3) * 0.035 : 0);

    /* Feet follow the terrain, and a lying body tilts with the slope. Far soldiers skip this. */
    const { x: rx, y: ry, z: rz } = root.position;
    const size = root.scale.x;
    const cosY = Math.cos(root.rotation.y), sinY = Math.sin(root.rotation.y);
    const onGround = !!groundAt && !afloat && !data.airborne && hold !== 'carried' && mesh.geometry !== geos[2] && Math.abs(groundAt(rx, rz) - ry) < 0.3;
    _q.identity();
    if (onGround) {
      const gx = (groundAt(rx + 0.4, rz) - groundAt(rx - 0.4, rz)) / 0.8;
      const gz = (groundAt(rx, rz + 0.4) - groundAt(rx, rz - 0.4)) / 0.8;
      const limit = Math.min(1, 1 / Math.max(0.001, Math.hypot(gx, gz))); // At most 45 degrees
      _q.setFromUnitVectors(Y, _a.set(-(gx * cosY - gz * sinY) * limit, 1, -(gx * sinY + gz * cosY) * limit).normalize());
    }
    slopeQ.slerp(_q, ease(9));
    plant += ((onGround ? 1 : 0) - plant) * ease(12);
    const lying = Math.min(1, weights[L.Prone] + weights[L.Crawl] + weights[L.Wounded]);
    const planted = groundAt ? plant * (1 - lying) : 0;
    const drop = (hipDrop + (data.landing || 0) * 0.24) * planted;
    const shift = -(data.lean || 0) * 0.13 * planted;

    s.lq[0].copy(asset.rest[0].q);
    if (lying > 0.01) s.lq[0].premultiply(_q.identity().slerp(slopeQ, lying));
    s.fk(0, 1);
    s.hip.add(_a.set(shift, -drop, 0).applyQuaternion(_q.copy(s.wq[0]).invert()));
    if (Math.abs(hipYaw) > 0.001) s.lq[1].premultiply(_q.setFromAxisAngle(Z, hipYaw));
    s.fkBone(1);
    for (let i = 2; i <= 4; i++) {
      s.fkBone(i);
      if (still) s.setWorld(i, _q.multiplyQuaternions(eulerQ(_q2, pitch / 3, (spineYaw - hipYaw + flinch * 0.35 * flinchSide - jolt * 0.035) / 3, lean / 3), s.wq[i]));
    }
    s.fk(5);
    if (planted > 0.01) {
      let lowest = 0;
      for (const thigh of [BONE.thigh_l, BONE.thigh_r]) {
        const foot = s.wp[thigh + 2];
        const wx = rx + (foot.x * cosY + foot.z * sinY) * size;
        const wz = rz + (foot.z * cosY - foot.x * sinY) * size;
        const rise = clamp((groundAt(wx, wz) - ry) / size, -0.35, 0.35);
        lowest = Math.min(lowest, rise);
        s.shiftFoot(thigh, footOffset.set(-shift, rise * planted + drop, 0), _footTilt.identity().slerp(slopeQ, planted * 0.85));
      }
      hipDrop += (-lowest - hipDrop) * ease(10);
    }

    /* Head looks where he is facing, with an idle scan */
    if (still) {
      const scan = pose === 'idle' && run < 0.5 ? Math.sin(idleClock * 0.72) * 0.35 : 0;
      const nod = hold === 'aim' || hold === 'prone' ? 0.06 : hold === 'brace' ? 0.7 : hold === 'wounded' ? 0.3 + Math.sin(t * 1.3) * 0.06 : (hold === 'reload' && stage.onBolt < 0.5) || hold === 'radio' ? 0.28 : hold === 'write' ? 0.44 : hold === 'climb' ? -0.3 : 0.04;
      eulerQ(_q2, nod - aimPitch * 0.8, scan, hold === 'aim' ? 0.13 : lean * 0.4);
      s.setWorld(6, _q.multiplyQuaternions(_q2, asset.restWorld.q[6]), 0.85);
    }

    /* Weapon */
    const chest = s.wp[4];
    const blend = ease(hold === 'aim' || stage ? 20 : 13); // Up to the shoulder faster than it comes down
    if (H.gun) {
      wantP.set(...H.gun);
      eulerQ(wantQ, H.rot[0] * RAD, H.rot[1] * RAD, H.rot[2] * RAD);
      if (stage) { // Dips as the magazine comes out, jumps as the new one is slapped home
        wantP.y += stage.seat * 0.045 - stage.away * 0.012;
        wantP.z -= stage.bolt * 0.02;
        wantQ.multiply(_q.setFromAxisAngle(X, -stage.seat * 0.17 + stage.away * 0.06));
        if (showLauncher) wantQ.premultiply(_q.setFromAxisAngle(X, 0.42 * Math.sin(Math.PI * reload)));
      }
      if (hold === 'sprint' || hold === 'walk') {
        const swing = Math.sin(phase * Math.PI * 2) * (hold === 'sprint' ? 1 : 0.4);
        wantP.x += swing * 0.028;
        wantP.y += Math.abs(swing) * 0.02;
        wantQ.multiply(_q.setFromAxisAngle(Y, swing * 0.07));
      }
      gunP.lerp(wantP, blend);
      gunQ.slerp(wantQ, blend);
    }
    const held = showLauncher ? launcher : rifle;
    aimQ.setFromAxisAngle(X, -aimPitch);
    held.position.copy(gunP).applyQuaternion(aimQ).add(chest);
    held.position.z -= flinch * 0.04 + jolt * 0.045;
    held.position.y += jolt * 0.006;
    held.quaternion.multiplyQuaternions(aimQ, gunQ).multiply(eulerQ(_q, -jolt * 0.055, jolt * 0.012 * kickSide, jolt * 0.045 * kickSide));
    if (gun) gun.visible = !!H.gun;
    if (notebook) {
      notebook.visible = hold === 'write';
      notebook.position.set(0.02, -0.03, 0.37).add(chest);
      notebook.rotation.x = -0.55; // The page towards his face
    }

    /* Arms */
    const spec = showLauncher ? launcher.userData : gun?.userData;
    const scale = showLauncher ? 1 : GUN_SCALE;
    for (const side of ['l', 'r']) {
      const h = hands[side];
      const fist = side === 'l' ? FIST_L : FIST_R;
      let mode = staff && side === 'l' ? 'staff' : H[side] ?? (H.gun && armed ? (side === 'l' ? 'fore' : 'grip') : null);
      if (mode === 'mag' && stage?.done) mode = 'fore';
      if (side === 'r' && throwing !== null && H.gun) mode = 'throw';
      if (typeof mode === 'string' && !armed && !['wave', 'write', 'rope', 'staff', 'helmet', 'stroke', 'scull', 'flail'].includes(mode)) mode = null;
      let oriented = false;
      if (mode === 'grip' || mode === 'fore' || mode === 'mag') {
        h.tq.multiplyQuaternions(held.quaternion, mode === 'grip' ? GRIP_Q : FORE_Q);
        if (mode === 'grip') _a.set(0, -0.042, 0.002);
        else _a.copy(spec.fore);
        if (mode === 'mag') { // Magazine out to the pouch and back, then the cocking handle
          _a.copy(spec.magHand).lerp(_e.set(0.032, 0.066, 0.12 - stage.bolt * 0.075), stage.onBolt);
          _b.copy(_a).multiplyScalar(scale).applyQuaternion(held.quaternion).add(held.position);
          _c.set(0.13, -0.2, 0.17).add(chest);
          h.p.copy(_b).lerp(_c, stage.away);
          if (spec.mag) spec.mag.position.copy(h.p).sub(_b).applyQuaternion(_q.copy(held.quaternion).invert()).divideScalar(scale);
        } else h.p.copy(_a).multiplyScalar(scale).applyQuaternion(held.quaternion).add(held.position);
        if (mode === 'fore' && !showLauncher) h.p.y -= 0.012;
        h.p.sub(_b.copy(fist).applyQuaternion(h.tq));
        oriented = true;
      } else if (mode === 'staff') {
        h.tq.copy(STAFF_Q);
        h.p.set(0.31, 1.12, 0.27).sub(_b.copy(fist).applyQuaternion(h.tq));
        oriented = true;
      } else if (mode === 'throw') {
        const k = 0.5 + 0.5 * Math.sin(t * 14);
        if (throwing === null) h.p.set(-0.32 + k * 0.1, 0.36 + k * 0.1, -0.18 + k * 0.5).add(chest);
        else throwHand(h.p, throwing).add(chest);
      } else if (mode === 'helmet') {
        h.p.set(side === 'l' ? 0.1 : -0.1, 0.12, -0.03).add(s.wp[6]);
      } else if (mode === 'stroke') { // Over the water going forward, under it pulling back
        const a = t * 5.2 + (side === 'l' ? 0 : Math.PI);
        h.p.set(side === 'l' ? 0.22 : -0.22, 0.02 - Math.sin(a) * 0.24, 0.22 + Math.cos(a) * 0.4).add(chest);
      } else if (mode === 'scull') {
        h.p.set((0.4 + Math.cos(t * 5) * 0.1) * (side === 'l' ? 1 : -1), -0.1, 0.22 + Math.sin(t * 5) * 0.1).add(chest);
      } else if (mode === 'flail') { // One arm grabs at the surface; the wounded one barely moves
        if (side === 'l') h.p.set(0.24 + Math.cos(t * 5) * 0.12, 0.3 + Math.sin(t * 8) * 0.24, 0.22).add(chest);
        else h.p.set(-0.2, -0.14 + Math.sin(t * 3) * 0.04, 0.2).add(chest);
      } else if (mode === 'wave') {
        h.p.set(-0.3 + Math.sin(t * 8.5) * 0.12, 0.5, 0.14).add(chest);
      } else if (mode === 'rope') { // Hand over hand
        h.p.set(side === 'l' ? 0.04 : -0.04, 0.32 + Math.sin(t * 4.4 + (side === 'l' ? 0 : Math.PI)) * 0.17, 0.3).add(chest);
      } else if (mode === 'write') { // Along the line, then back to the start of the next
        const u = (t * 0.45) % 1;
        h.p.set(-0.02 - 0.1 * (u < 0.85 ? u / 0.85 : (1 - u) / 0.15), 0.01 + Math.sin(t * 21) * 0.004, 0.28).add(chest);
      } else if (mode) {
        h.p.set(...mode).add(chest);
        if (hold === 'point' || hold === 'warn') h.p.y += Math.sin(t * 4) * 0.035;
      }
      const goal = mode ? 1 : 0;
      if (mode !== h.mode) { // Ease from wherever the hand is now
        h.mode = mode;
        h.left = 1;
      }
      h.left *= 1 - ease(12);
      const blendP = _x.copy(h.p);
      if (h.left > 0.01 && h.w > 0.05) blendP.lerp(h.from, h.left);
      h.from.copy(blendP);
      h.w += (goal - h.w) * ease(12);
      if (h.w > 0.01) {
        const target = _y.copy(blendP).clone();
        if (oriented && h.left > 0.01) h.q.slerp(h.tq, 1 - h.left);
        else h.q.copy(h.tq);
        s.reach(h.i, target, hold === 'brace' ? _z.set(side === 'l' ? 1 : -1, -0.3, 0.5).clone() : POLE[side], oriented ? h.q : null, h.w);
      }
    }

    for (let i = 0; i < N; i++) bones[i].quaternion.copy(s.lq[i]);
    bones[1].position.copy(s.hip);
    blob.visible = hold !== 'carried' && !afloat;

    if (spec?.mag && !stage) spec.mag.position.set(0, 0, 0);
    if (grenade) grenade.visible = throwing !== null && throwing <= 0.4;
    if (handset) handset.visible = pose === 'radio';
    if (radioBeacon) {
      const on = pose === 'radio';
      const pulse = on ? 0.5 + 0.5 * Math.sin(t * 16) : 0.25;
      radioBeacon.material.color.setHex(on ? (pulse > 0.5 ? 0xff4422 : 0xffcc44) : 0xffa833);
      radioBeacon.scale.setScalar(on ? 1.15 + pulse * 0.65 : 0.8);
    }
  };

  root.userData = {
    parts: { rifle, launcher, launcherMuzzle },
    muzzlePoint,
    helmetColor: HELMET_COLOR[who] || (isEnemy ? 0x867e67 : 0x434a2a),
    isEnemy,
    role: who,
    aimPitch: null, // Optional: radians, + = up
    lean: 0, // -1 left to 1 right
    landing: 0, // 1 = knees fully bent after a heavy landing
    airborne: false,
    kick: 0, // 1 = weapon fully back against the shoulder after a shot
    kickPower: 1, // How hard the weapon kicks; 1 is the INSAS
    reload: null, // 0 to 1 through a reload; without it the 'reload' pose repeats
    throw: null, // 0 to 1 through a throw: it leaves the hand at 0.4
    gait: 0, // Read only: walk cycle position, a foot lands at 0 and 0.5
    setPose,
    triggerFlinch: (amount = 1) => {
      flinch = Math.min(1.2, flinch + amount);
      flinchSide = Math.random() < 0.5 ? -1 : 1;
    },
    swapWeaponModel: (id) => { if (!outfit.unarmed) setGun(id); },
    walk: (t) => setPose(Math.abs(t) > 0.001 ? 'walk' : 'idle', t, 0.03),
    rig: { bones, skeleton: s, body: mesh, blob, rest: asset.rest, restWorld: asset.restWorld },
  };
  setPose('idle', 0, 0.1);
  return root;
}
