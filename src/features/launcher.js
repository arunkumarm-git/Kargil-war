/* The rounds of the 84 mm Carl Gustaf, from the tube to whatever they hit (Chapter 2).
   targets: [{ alive, pos, size }], things standing on the ground that a round can strike on its way. */
import { THREE } from '../core/three-global.js';
import { hitCover } from '../core/hitbox.js';
import { Kit, along, box, rod } from '../core/scenery-props.js';

const SPEED = 68; // m/s: slow enough to follow with the eye
const LIFE = 4.5; // Seconds before it goes off by itself
const SMOKE = { colour: 0xd2cfc8, alpha: 0.46, size: 0.27, life: 1.9 };

const _from = new THREE.Vector3();
const _ahead = new THREE.Vector3();
const _dir = new THREE.Vector3();

/* Nose along +Z. Built once and copied for each shot. */
let model = null;
function createRound() {
  if (!model) {
    const kit = new Kit();
    kit.add('olive', rod(0.055, 0.5, 14), 0, 0, 0, along.z);
    kit.add('dark', rod(0.055, 0.2, 14, 0.012), 0, 0, 0.35, along.z);
    kit.add('dark', box(0.3, 0.006, 0.14), 0, 0, -0.2);
    kit.add('dark', box(0.006, 0.3, 0.14), 0, 0, -0.2);
    model = kit.build();
    for (const m of model.children) m.geometry.userData.shared = true;
  }
  return model.clone();
}

export class RocketLauncher {
  constructor({ world, player, audio, ballistics, heightAt, targets = [], onImpact }) {
    this.world = world;
    this.player = player;
    this.audio = audio;
    this.ballistics = ballistics;
    this.particles = ballistics.particles;
    this.heightAt = heightAt;
    this.targets = targets;
    this.onImpact = onImpact;
    this.rounds = [];
  }

  fire(origin, dir) {
    const mesh = createRound();
    mesh.position.copy(origin);
    mesh.lookAt(_ahead.copy(origin).add(dir));
    this.world.add(mesh);
    this.rounds.push({ mesh, vel: dir.clone().normalize().multiplyScalar(SPEED), age: 0, flown: 0 });
    this.player.screenShake = Math.min(0.8, (this.player.screenShake || 0) + 0.25);
  }

  /* Whether something was struck between the last two frames: a wall, the ground or a target. */
  _strikes(from, p) {
    let first = Infinity;
    for (const o of this.ballistics.grid.querySegment(from.x, from.z, p.x, p.z)) if (o.blocksLOS) first = Math.min(first, hitCover(o, from, p));
    if (first <= 1) {
      p.lerpVectors(from, p, first);
      return true;
    }
    if (p.y <= this.heightAt(p.x, p.z)) return true;
    return this.targets.some((t) => t.alive && Math.hypot(p.x - t.pos.x, p.z - t.pos.z) < t.size && Math.abs(p.y - t.pos.y - 1) < t.size);
  }

  update(dt) {
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const r = this.rounds[i];
      const p = r.mesh.position;
      r.age += dt;
      _from.copy(p);
      p.addScaledVector(r.vel, dt);
      const struck = this._strikes(_from, p);
      r.flown = this.particles.wake(_from, p, r.flown, 1.2, SMOKE);
      _dir.copy(r.vel).normalize();
      this.particles.motor(_from.copy(p).addScaledVector(_dir, -0.3), _dir);
      this.particles.flashes.hold(r, p.x, p.y, p.z, { color: 0xffa050, power: 26, range: 24 });

      if (!struck && r.age < LIFE) continue;
      this._drop(i);
      this.audio.play('grenadeBoom', { pos: p });
      this.onImpact(p.clone());
    }
  }

  _drop(i) {
    const [r] = this.rounds.splice(i, 1);
    this.world.remove(r.mesh);
    this.particles.flashes.release(r);
  }

  clear() {
    while (this.rounds.length) this._drop(0);
  }

  dispose() {
    this.clear();
  }
}
