/* What bullets and sight lines run into.
   Soldiers are capsules around the bones of their current pose. Boulders are their own
   triangles; other cover is an upright cylinder, and roofs are boxes. */
import { THREE } from './three-global.js';
import { BONE } from './soldier-rig.js';

const { clamp } = THREE.MathUtils;

/* ------------------------------------------------------------------ soldiers */

/* [from bone, to bone, radius], most serious zone first: a round that goes through an arm
   into the chest counts as a chest hit. */
const ZONES = [
  ['head', [['Head', null, 0.15]]],
  ['torso', [['pelvis', 'neck_01', 0.18], ['upperarm_l', 'upperarm_r', 0.11], ['thigh_l', 'thigh_r', 0.13]]],
  ['limb', [
    ['upperarm_l', 'lowerarm_l', 0.075], ['lowerarm_l', 'hand_l', 0.065], ['upperarm_r', 'lowerarm_r', 0.075], ['lowerarm_r', 'hand_r', 0.065],
    ['thigh_l', 'calf_l', 0.105], ['calf_l', 'foot_l', 0.085], ['thigh_r', 'calf_r', 0.105], ['calf_r', 'foot_r', 0.085],
  ]],
];
const HEAD_CENTRE = 0.11; // Above the head joint, along the head
const REACH = 1.6; // No part of a soldier is further than this from his middle

const _p = new THREE.Vector3(), _q = new THREE.Vector3();
const _hit = { t: 0, zone: 'torso' };

/* Closest approach of the segments a-b and p-q. Returns the distance squared; the place
   along a-b goes in closest.t. */
const closest = { t: 0 };
function segmentGapSq(a, b, p, q) {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = q.x - p.x, vy = q.y - p.y, vz = q.z - p.z;
  const wx = a.x - p.x, wy = a.y - p.y, wz = a.z - p.z;
  const uu = ux * ux + uy * uy + uz * uz;
  const vv = vx * vx + vy * vy + vz * vz;
  const uw = ux * wx + uy * wy + uz * wz;
  const vw = vx * wx + vy * wy + vz * wz;
  let s = 0, t = 0;
  if (uu < 1e-9) t = vv < 1e-9 ? 0 : clamp(vw / vv, 0, 1);
  else if (vv < 1e-9) s = clamp(-uw / uu, 0, 1);
  else {
    const uv = ux * vx + uy * vy + uz * vz;
    const denom = uu * vv - uv * uv;
    s = denom > 1e-9 ? clamp((uv * vw - uw * vv) / denom, 0, 1) : 0;
    t = (uv * s + vw) / vv;
    if (t < 0) { t = 0; s = clamp(-uw / uu, 0, 1); }
    else if (t > 1) { t = 1; s = clamp((uv - uw) / uu, 0, 1); }
  }
  closest.t = s;
  const dx = wx + ux * s - vx * t, dy = wy + uy * s - vy * t, dz = wz + uz * s - vz * t;
  return dx * dx + dy * dy + dz * dz;
}

/* Where the segment a-b hits a soldier: { t: 0..1 along it, zone }, or null.
   The result object is reused by the next call. crouch (0..1) only matters for the old
   box figures, which have no bones to follow. */
export function hitSoldier(mesh, a, b, crouch = 0) {
  _p.copy(mesh.position);
  _p.y += 0.85;
  if (segmentGapSq(a, b, _p, _p) > REACH * REACH) return null;

  const bones = mesh.userData.rig?.bones;
  if (!bones) {
    const { x, y, z } = mesh.position;
    const drop = crouch * 0.35;
    for (const [zone, low, high, r] of [['head', 1.62 - drop, 1.7 - drop, 0.17], ['torso', 0.95 - drop * 0.6, 1.4 - drop, 0.24], ['limb', 0.1, 0.9 - drop * 0.6, 0.2]]) {
      if (segmentGapSq(a, b, _p.set(x, y + low, z), _q.set(x, y + high, z)) > r * r) continue;
      _hit.t = closest.t;
      _hit.zone = zone;
      return _hit;
    }
    return null;
  }

  const size = mesh.scale.x;
  for (const [zone, capsules] of ZONES) {
    for (const [from, to, r] of capsules) {
      const m = bones[BONE[from]].matrixWorld.elements;
      _p.set(m[12], m[13], m[14]);
      if (to) _q.setFromMatrixPosition(bones[BONE[to]].matrixWorld);
      else {
        _p.x += m[4] * HEAD_CENTRE; // Bones point along their own Y
        _p.y += m[5] * HEAD_CENTRE;
        _p.z += m[6] * HEAD_CENTRE;
        _q.copy(_p);
      }
      if (segmentGapSq(a, b, _p, _q) > (r * size) ** 2) continue;
      _hit.t = closest.t;
      _hit.zone = zone;
      return _hit;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ cover */

const triangles = new WeakMap(); // geometry -> Float32Array of [corner, edge, edge]
function trianglesOf(geo) {
  let out = triangles.get(geo);
  if (out) return out;
  const p = geo.attributes.position;
  const index = geo.index;
  const n = index ? index.count : p.count;
  out = new Float32Array(n * 3);
  for (let i = 0, k = 0; i < n; i += 3) {
    const [v0, v1, v2] = [0, 1, 2].map((c) => (index ? index.getX(i + c) : i + c));
    for (const f of ['getX', 'getY', 'getZ']) out[k++] = p[f](v0);
    for (const f of ['getX', 'getY', 'getZ']) out[k++] = p[f](v1) - p[f](v0);
    for (const f of ['getX', 'getY', 'getZ']) out[k++] = p[f](v2) - p[f](v0);
  }
  triangles.set(geo, out);
  return out;
}

const _a = new THREE.Vector3(), _d = new THREE.Vector3();

function hitRock(o, a, b, normal) {
  const { mesh } = o;
  if (!o.toLocal) { // Rocks never move
    mesh.updateWorldMatrix(true, false);
    o.toLocal = mesh.matrixWorld.clone().invert();
    mesh.geometry.computeBoundingSphere();
  }
  _a.set(a.x, a.y, a.z).applyMatrix4(o.toLocal);
  _d.set(b.x, b.y, b.z).applyMatrix4(o.toLocal);
  const { center, radius } = mesh.geometry.boundingSphere;
  if (segmentGapSq(_a, _d, center, center) > radius * radius) return Infinity;
  _d.sub(_a);

  const tri = trianglesOf(mesh.geometry);
  const dx = _d.x, dy = _d.y, dz = _d.z;
  let best = Infinity;
  let bestAt = 0;
  for (let i = 0; i < tri.length; i += 9) {
    const e1x = tri[i + 3], e1y = tri[i + 4], e1z = tri[i + 5];
    const e2x = tri[i + 6], e2y = tri[i + 7], e2z = tri[i + 8];
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det < 1e-9) continue; // Facing away
    const sx = _a.x - tri[i], sy = _a.y - tri[i + 1], sz = _a.z - tri[i + 2];
    const u = sx * px + sy * py + sz * pz;
    if (u < 0 || u > det) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = dx * qx + dy * qy + dz * qz;
    if (v < 0 || u + v > det) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (t >= 0 && t <= 1 && t < best) {
      best = t;
      bestAt = i;
    }
  }
  if (best <= 1 && normal) {
    const i = bestAt;
    normal.set(
      tri[i + 4] * tri[i + 8] - tri[i + 5] * tri[i + 7],
      tri[i + 5] * tri[i + 6] - tri[i + 3] * tri[i + 8],
      tri[i + 3] * tri[i + 7] - tri[i + 4] * tri[i + 6]
    ).transformDirection(mesh.matrixWorld);
  }
  return best;
}

/* Where the segment a-b enters an obstacle, 0..1 along it, or Infinity if it misses.
   A segment that starts inside does not count as entering. normal, if given, receives the
   way the surface faces. */
export function hitCover(o, a, b, normal = null) {
  if (o.mesh) return hitRock(o, a, b, normal);
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  let near = -Infinity, far = Infinity;
  let face = 0; // 1 = X, 2 = Y, 3 = Z, 4 = round side
  const slab = (p, d, lo, hi, id) => {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) far = -Infinity;
      return;
    }
    const t0 = ((d > 0 ? lo : hi) - p) / d;
    if (t0 > near) { near = t0; face = id; }
    far = Math.min(far, ((d > 0 ? hi : lo) - p) / d);
  };
  if (o.isRoof) {
    slab(a.x, dx, o.x - o.halfW, o.x + o.halfW, 1);
    slab(a.y, dy, o.yMin, o.yMax, 2);
    slab(a.z, dz, o.z - o.halfD, o.z + o.halfD, 3);
  } else {
    const fx = a.x - o.x, fz = a.z - o.z;
    const flat = dx * dx + dz * dz;
    const c = fx * fx + fz * fz - o.r * o.r;
    if (flat < 1e-9) {
      if (c > 0) return Infinity;
    } else {
      const half = fx * dx + fz * dz;
      const disc = half * half - flat * c;
      if (disc <= 0) return Infinity;
      const root = Math.sqrt(disc);
      near = (-half - root) / flat;
      far = (-half + root) / flat;
      face = 4;
    }
    // Reaches below its centre's ground height, or shots would pass under it on a slope
    slab(a.y, dy, o.y - o.r * 1.2, o.y + (o.h || 1.6), 2);
  }
  if (near > far || near < 0 || near > 1) return Infinity;
  if (normal) {
    if (face === 4) normal.set(a.x + dx * near - o.x, 0, a.z + dz * near - o.z).normalize();
    else normal.set(face === 1 ? -Math.sign(dx) : 0, face === 2 ? -Math.sign(dy) : 0, face === 3 ? -Math.sign(dz) : 0);
  }
  return near;
}
