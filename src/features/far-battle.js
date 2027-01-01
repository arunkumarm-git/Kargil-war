/* The battle round the squad's own small part of it: tracers on a far slope, and shells from our guns down in
   the valley. It can only be seen and heard; nothing here hits anybody. The chapter sets `fights` and `shelling`. */
import { THREE } from '../core/three-global.js';

const GUNFIRE = [14, 7.5, 3]; // Light given off: red, green, blue
const OURS = [8, 6, 2.6];
const THEIRS = [9, 3, 1.2];
const SPEED = 170; // Of a tracer, metres per second
const between = ([a, b]) => a + Math.random() * (b - a);

export class FarBattle {
  constructor(combat, audio, heightAt) {
    this.combat = combat;
    this.audio = audio;
    this.heightAt = heightAt;
    this.fights = []; // [{ from, to, theirs }]: who fires from where. A place is { x: [a, b], z: [a, b] }
    this.shelling = null; // { guns: [Vector3], on: place }
    this.clear();
  }

  clear() {
    this._bursts = [];
    this._shells = [];
    this._wait = 1;
    this._reload = 2;
  }

  _spot({ x, z }, up) {
    const sx = between(x), sz = between(z);
    return new THREE.Vector3(sx, this.heightAt(sx, sz) + up, sz);
  }

  /* Five rounds of tracer from one point towards another, and past it. */
  burst(from, to, theirs) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const reach = dir.length() + between([0, 30]);
    this._bursts.push({ from, dir: dir.normalize(), reach, t: 0, rgb: theirs ? THEIRS : OURS });
    this.audio.play(theirs ? 'shotSlr' : 'shotInsas', { pos: from, vol: 0.7 });
  }

  update(dt) {
    const { combat, audio } = this;
    const { particles } = combat;
    this._wait -= dt;
    if (this.fights.length && this._wait <= 0) {
      this._wait = between([0.3, 1.5]);
      const f = this.fights[Math.floor(Math.random() * this.fights.length)];
      this.burst(this._spot(f.from, 1.2), this._spot(f.to, 1), f.theirs);
    }
    this._reload -= dt;
    if (this.shelling && this._reload <= 0) {
      this._reload = between([4, 8]);
      const { guns, on } = this.shelling;
      const gun = guns[Math.floor(Math.random() * guns.length)];
      this._shells.push({ gun, fall: this._spot(on, 0.3), t: 0 });
      audio.play('explosion', { pos: gun, vol: 0.4 });
    }

    for (const s of this._shells) {
      s.t += dt;
      if (s.t < 0.22) particles.glow(s.gun.x, s.gun.y, s.gun.z, 9, GUNFIRE, 1 - s.t / 0.22);
      if (s.t < 2.6) continue;
      s.fallen = true;
      combat.spawnExplosion(s.fall.x, s.fall.y, s.fall.z, 2);
      audio.play('explosion', { pos: s.fall, vol: 0.8 });
    }
    this._shells = this._shells.filter((s) => !s.fallen);
    for (const b of this._bursts) {
      b.t += dt;
      if (b.t < 0.5) particles.glow(b.from.x, b.from.y, b.from.z, 0.7, b.rgb, Math.random());
      for (let i = 0; i < 5; i++) {
        const flown = (b.t - i * 0.1) * SPEED;
        if (flown <= 0 || flown > b.reach) continue;
        const head = b.from.clone().addScaledVector(b.dir, flown);
        particles.streak(head.clone().addScaledVector(b.dir, -Math.min(flown, 6)), head, 0.06, b.rgb, 1);
      }
    }
    this._bursts = this._bursts.filter((b) => b.t < b.reach / SPEED + 0.5);
  }
}
