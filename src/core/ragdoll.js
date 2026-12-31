/* Position-based ragdoll that drives the soldier's own skeleton, so the fallen body is the
   same one that was standing. Works in world space; needs only a ground height function. */
import { THREE } from './three-global.js';
import { BONE, limbQuat } from './soldier-rig.js';

const JOINTS = ['pelvis', 'neck_01', 'Head', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
const [PELVIS, NECK, HEAD, SH_L, EL_L, HA_L, SH_R, EL_R, HA_R, HI_L, KN_L, FO_L, HI_R, KN_R, FO_R] = JOINTS.keys();
const RADIUS = [0.12, 0.09, 0.12, 0.08, 0.05, 0.045, 0.08, 0.05, 0.045, 0.1, 0.065, 0.07, 0.1, 0.065, 0.07];
const TORSO = [PELVIS, NECK, SH_L, SH_R, HI_L, HI_R];
const LINKS = [[NECK, HEAD], [SH_L, EL_L], [EL_L, HA_L], [SH_R, EL_R], [EL_R, HA_R], [HI_L, KN_L], [KN_L, FO_L], [HI_R, KN_R], [KN_R, FO_R]];
TORSO.forEach((a, i) => TORSO.slice(i + 1).forEach((b) => LINKS.push([a, b])));
// Joints that may move apart but not fold through each other: [a, b, share of rest distance]
const LIMITS = [[HEAD, SH_L, 0.8], [HEAD, SH_R, 0.8], [HEAD, PELVIS, 0.85], [HA_L, SH_L, 0.45], [HA_R, SH_R, 0.45], [FO_L, HI_L, 0.5], [FO_R, HI_R, 0.5], [KN_L, KN_R, 0.6], [KN_L, NECK, 0.55], [KN_R, NECK, 0.55], [HA_L, PELVIS, 0.35], [HA_R, PELVIS, 0.35]];
const STEP = 1 / 60;

const V = () => new THREE.Vector3();
const _a = V(), _b = V(), _x = V(), _y = V(), _z = V();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _root = new THREE.Quaternion();

export class Ragdoll {
  constructor(mesh, velocity, hitHead = false) {
    this.mesh = mesh;
    this.rig = mesh.userData.rig;
    mesh.userData.ragdolled = true;
    mesh.userData.parts.rifle.visible = false; // Physics drops a separate weapon
    this.rig.blob.visible = false;
    mesh.updateWorldMatrix(true, true);
    mesh.getWorldQuaternion(_root);
    this.p = JOINTS.map((n) => V().setFromMatrixPosition(this.rig.bones[BONE[n]].matrixWorld));
    this.p[HEAD].addScaledVector(_a.set(0, 1, 0).applyQuaternion(this.rig.bones[BONE.Head].getWorldQuaternion(_q)), 0.1);
    const span = ([a, b]) => this.p[a].distanceTo(this.p[b]);
    this.links = LINKS.map((l) => [...l, span(l)]);
    const rest = this.rig.restWorld.p;
    const at = (i) => rest[BONE[JOINTS[i]]];
    this.limits = LIMITS.map(([a, b, k]) => [a, b, Math.min(span([a, b]), at(a).distanceTo(at(b)) * k)]);
    // Upper body takes most of the hit, so he topples instead of sliding
    this.prev = this.p.map((p, i) => {
      const k = i === HEAD ? (hitHead ? 1.5 : 0.9) : TORSO.includes(i) && i !== HI_L && i !== HI_R ? 0.8 : i >= HI_L ? 0.25 : 0.55;
      return p.clone().addScaledVector(velocity, -k * STEP);
    });
    this.poles = [SH_L, SH_R, HI_L, HI_R].map(() => V());
    this.age = 0;
    this.still = 0;
    this.spare = 0;
  }

  /* Explosion: `strength` is metres per second at the centre. */
  push(center, radius, strength) {
    for (let i = 0; i < this.p.length; i++) {
      const d = _a.subVectors(this.p[i], center).length();
      if (d > radius || d < 0.01) continue;
      const f = (1 - d / radius) * strength * STEP;
      _a.divideScalar(d);
      _a.y += 0.55;
      this.prev[i].addScaledVector(_a, -f);
      this.still = 0;
    }
  }

  /* Adds to the speed of the whole body, in metres per second. */
  shove(velocity) {
    for (const p of this.prev) p.addScaledVector(velocity, -STEP);
    this.still = 0;
  }

  update(dt, heightAt) {
    this.age += dt;
    if (this.still > 0.6) return;
    this.spare = Math.min(this.spare + dt, STEP * 4);
    while (this.spare >= STEP) {
      this.spare -= STEP;
      this.step(heightAt);
    }
    this.pose();
  }

  step(heightAt) {
    let fastest = 0;
    this.p.forEach((p, i) => {
      _a.subVectors(p, this.prev[i]);
      const v = _a.length();
      if (v > 0.25) _a.multiplyScalar(0.25 / v); // 15 m/s cap
      fastest = Math.max(fastest, v);
      this.prev[i].copy(p);
      p.addScaledVector(_a, 0.985);
      p.y -= 9.81 * STEP * STEP;
    });
    const solve = (a, b, rest, onlyApart) => {
      _a.subVectors(this.p[b], this.p[a]);
      const d = _a.length() || 1e-4;
      if (onlyApart && d >= rest) return;
      _a.multiplyScalar(((d - rest) / d) * 0.5);
      this.p[a].add(_a);
      this.p[b].sub(_a);
    };
    for (let k = 0; k < 8; k++) {
      for (const [a, b, r] of this.links) solve(a, b, r, false);
      for (const [a, b, r] of this.limits) solve(a, b, r, true);
      this.p.forEach((p, i) => {
        const floor = heightAt(p.x, p.z) + RADIUS[i];
        if (p.y >= floor) return;
        p.y = floor;
        const grip = k === 7 ? 0.45 : 0; // Friction once per step
        this.prev[i].x += (p.x - this.prev[i].x) * grip;
        this.prev[i].z += (p.z - this.prev[i].z) * grip;
        if (k === 7) this.prev[i].y = p.y;
      });
    }
    this.still = fastest < 0.0045 || this.age > 9 ? this.still + STEP : 0;
  }

  /* World rotation of a body section from its left and up directions, relative to the T-pose. */
  frame(out, left, up) {
    _y.copy(up).normalize();
    _x.copy(left).addScaledVector(_y, -left.dot(_y)).normalize();
    _z.crossVectors(_x, _y);
    return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  }

  setBone(i, worldQ) {
    const parent = i === BONE.pelvis ? this.wq[0] : this.wq[this.rig.rest[i].parent];
    this.rig.bones[i].quaternion.copy(parent).invert().multiply(worldQ);
    this.wq[i].copy(worldQ);
  }

  pose() {
    const { bones, rest, restWorld } = this.rig;
    const p = this.p;
    this.wq ||= bones.map(() => new THREE.Quaternion());
    this.mesh.getWorldQuaternion(_root);
    bones[0].quaternion.copy(rest[0].q); // The rig tilts it when lying on a slope
    this.wq[0].multiplyQuaternions(_root, rest[0].q);

    // Hip joints sit beside the pelvis bone, so its position comes straight from its particle
    this.mesh.worldToLocal(_a.copy(p[PELVIS]));
    this.rig.body.boundingSphere.center.copy(_a); // Drawn wherever he has been thrown, not only near where he stood
    bones[BONE.pelvis].position.copy(_a).applyQuaternion(_q.copy(rest[0].q).invert());
    const hips = this.frame(new THREE.Quaternion(), _a.subVectors(p[HI_L], p[HI_R]), _b.subVectors(p[NECK], p[PELVIS]));
    const chest = this.frame(new THREE.Quaternion(), _a.subVectors(p[SH_L], p[SH_R]), _b.subVectors(p[NECK], p[PELVIS]));
    const section = (i, k) => this.setBone(i, _q.slerpQuaternions(hips, chest, k).multiply(restWorld.q[i]));
    section(BONE.pelvis, 0);
    section(BONE.spine_01, 0.35);
    section(BONE.spine_02, 0.7);
    section(BONE.spine_03, 1);
    const head = this.frame(new THREE.Quaternion(), _a.subVectors(p[SH_L], p[SH_R]), _b.subVectors(p[HEAD], p[NECK]));
    this.setBone(BONE.neck_01, _q.slerpQuaternions(chest, head, 0.5).multiply(restWorld.q[BONE.neck_01]));
    this.setBone(BONE.Head, _q.multiplyQuaternions(head, restWorld.q[BONE.Head]));
    section(BONE.clavicle_l, 1);
    section(BONE.clavicle_r, 1);

    [[SH_L, 'upperarm_l', chest, -1], [SH_R, 'upperarm_r', chest, -1], [HI_L, 'thigh_l', hips, 1], [HI_R, 'thigh_r', hips, 1]].forEach(([j, name, body, front], k) => {
      const i = BONE[name];
      // The joint bends in the plane of its three points; nearly straight limbs keep the previous plane
      _a.addVectors(p[j], p[j + 2]).multiplyScalar(0.5).sub(p[j + 1]).negate();
      const bend = Math.min(1, _a.length() / 0.06);
      const pole = this.poles[k];
      if (pole.lengthSq() === 0) pole.set(0, 0, front).applyQuaternion(body);
      if (bend > 0.3) pole.lerp(_a.normalize(), bend * 0.25).normalize();
      limbQuat(_q2, _a.subVectors(p[j + 1], p[j]), pole);
      this.setBone(i, _q2);
      limbQuat(_q2, _a.subVectors(p[j + 2], p[j + 1]), pole);
      this.setBone(i + 1, _q2);
      this.wq[i + 2].multiplyQuaternions(this.wq[i + 1], rest[i + 2].q);
      bones[i + 2].quaternion.copy(rest[i + 2].q);
    });
  }

  /* The owner may stand him up again after a checkpoint; only hide him if he is still down. */
  release() {
    if (this.mesh.userData.ragdolled) this.mesh.visible = false;
    this.mesh.userData.ragdolled = false;
  }
}
