/* Indian helicopters in the story: Cheetah, Chetak, Mi-17 and Mi-26 flown through cutscenes.
   A shot calls bird.fly() from onUpdate. When nobody is flying a helicopter any more (the shot ended or
   was skipped) it climbs away by itself, so it never hangs frozen in the sky. */
import { THREE } from '../core/three-global.js';
import { createAircraft } from '../core/aircraft.js';
import { impactOf } from '../core/particles.js';

const SPECS = {
  cheetah: { spin: 26, chop: 0.12, pitch: 1.35, vol: 0.75, wash: 5 },
  chetak: { spin: 25, chop: 0.125, pitch: 1.25, vol: 0.8, wash: 5 },
  mi17: { spin: 17, chop: 0.15, pitch: 1, vol: 1, wash: 9 },
  mi26: { spin: 12, chop: 0.17, pitch: 0.75, vol: 1.25, wash: 14 },
};
const CRUISE = 17; // m/s
const GONE = 300; // Metres from where it was first seen before it is taken away
const ROCKET_SMOKE = { colour: 0xd6d3cc, alpha: 0.42, size: 0.32, life: 1.5 };
const MISSILE_SMOKE = { colour: 0xdedcd6, alpha: 0.55, size: 0.36, life: 3.2 };
const BURNING = { colour: 0x1e1a18, alpha: 0.8, size: 1.1, life: 3.4, heat: 1.1 };

const _v = new THREE.Vector3();
const _to = new THREE.Vector3();
const _was = new THREE.Vector3();

class Bird {
  constructor(kind, mesh) {
    this.mesh = mesh;
    this.spec = SPECS[kind];
    this.last = new THREE.Vector3();
    this.home = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.flown = false; // Placed by a shot since the last update
    this.downed = false; // Shot down: no longer under a shot's control
    this.falling = 0; // Seconds since then
    this.trailed = 0; // Metres since the last puff of smoke
    this.chop = 0;
    this.wash = 0;
    mesh.visible = false;
  }

  get position() {
    return this.mesh.position;
  }

  /* Places it on the way from `from` to `to` at time t of `dur`.
     mode: 'pass' keeps a steady speed, 'arrive' slows into a hover, 'leave' lifts off and picks up speed. */
  fly(from, to, t, dur, mode = 'pass') {
    if (this.downed) return;
    const x = Math.max(0, t / dur);
    let s = x, pitch = 0.1;
    if (mode === 'arrive') {
      const c = Math.min(1, x);
      s = 1 - (1 - c) ** 2;
      pitch = -0.17 * Math.sin(Math.PI * c); // Nose up to brake
    } else if (mode === 'leave') {
      s = x * x;
      pitch = Math.min(0.22, x * 0.3); // Nose down to gain speed
    }
    const m = this.mesh;
    m.position.copy(from).addScaledVector(_v.subVectors(to, from), s);
    m.position.y += Math.sin(t * 1.7) * 0.07;
    m.rotation.set(pitch, Math.atan2(to.x - from.x, to.z - from.z), Math.sin(t * 1.1) * 0.025);
    if (!m.visible) {
      m.visible = true;
      this.last.copy(m.position);
      this.home.copy(m.position);
      this.vel.set(0, 0, 0);
    }
    this.flown = true;
  }

  hide() {
    this.mesh.visible = false;
  }
}

export class AirSupport {
  constructor(world, audio, combat, heightAt) {
    this.world = world;
    this.audio = audio;
    this.combat = combat;
    this.particles = combat.particles;
    this.heightAt = heightAt;
    this.birds = [];
    this.shots = []; // Rockets and missiles in the air
    this.time = 0;
  }

  /* kind: 'cheetah' | 'chetak' | 'mi17' | 'mi26'. Hidden until it is flown. */
  add(kind, options) {
    const bird = new Bird(kind, createAircraft(kind, options));
    this.world.add(bird.mesh);
    this.birds.push(bird);
    return bird;
  }

  /* Turns a shot's camera to a helicopter, or to where it was last seen. `beside` pulls the view towards a point. */
  watch(camera, bird, beside = null, pull = 0) {
    _to.copy(bird.position);
    _to.y += 2;
    if (beside) _to.lerp(beside, pull);
    camera.lookAt(_to);
  }

  /* One unguided rocket from a pod to a point. `solid` is scenery that can stop it early. */
  fireRocket(bird, pod, aim, solid = null) {
    const pods = bird.mesh.userData.pods;
    bird.mesh.updateMatrixWorld();
    const from = bird.mesh.localToWorld(pods[pod % pods.length].clone());
    const to = aim.clone();
    if (solid) {
      const dir = _v.subVectors(aim, from).normalize();
      const hit = new THREE.Raycaster(from, dir.clone(), 1, 400).intersectObject(solid, true)[0];
      if (hit) to.copy(hit.point);
    }
    this.audio.play('rocketFire', { pos: from, rate: 1.25 });
    this._launch(from, 95, { to, onHit: () => this._burst(to, 2.4) });
  }

  /* A shoulder-fired missile that follows the helicopter and brings it down. */
  fireMissile(from, bird, onHit = null) {
    this.audio.play('rocketFire', { pos: from });
    this._launch(from.clone(), 52, {
      bird,
      onHit: () => {
        this._burst(bird.position, 1.5);
        bird.downed = true;
        onHit?.();
      },
    });
  }

  _launch(from, speed, { to = null, bird = null, onHit }) {
    this.shots.push({ pos: from, speed, to, bird, onHit, trailed: 0 });
  }

  _burst(pos, size) {
    this.combat.spawnExplosion(pos.x, pos.y, pos.z, size);
    this.audio.play('grenadeBoom', { pos });
  }

  update(dt) {
    if (dt <= 0) return;
    this.time += dt;
    for (const b of this.birds) if (b.mesh.visible) this._updateBird(b, dt);

    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      const p = s.pos;
      _to.copy(s.bird ? s.bird.position : s.to);
      if (s.bird) _to.y += 2.6; // The engines
      const left = _v.subVectors(_to, p).length();
      const step = s.speed * dt;
      if (left <= step + 0.5) {
        this.shots.splice(i, 1);
        s.onHit();
        continue;
      }
      _v.divideScalar(left);
      _was.copy(p);
      p.addScaledVector(_v, step);
      s.trailed = this.particles.wake(_was, p, s.trailed, s.bird ? 1.1 : 2.1, s.bird ? MISSILE_SMOKE : ROCKET_SMOKE);
      this.particles.motor(p, _v, s.bird ? 1.7 : 1.3);
    }
  }

  _updateBird(b, dt) {
    const m = b.mesh;
    const { rotor, tailRotor, sling } = m.userData;
    rotor.rotation.y -= b.spec.spin * dt;
    tailRotor.rotation.y += b.spec.spin * 2.2 * dt;
    if (sling) sling.rotation.set(0.05 + Math.sin(this.time * 0.8) * 0.025, 0, Math.sin(this.time * 0.63) * 0.03);

    if (b.downed) this._fall(b, dt);
    else if (b.flown) b.vel.subVectors(m.position, b.last).divideScalar(dt);
    else this._climbAway(b, dt);
    b.flown = false;
    b.last.copy(m.position);
    if (!m.visible) return;

    b.chop -= dt;
    if (b.chop <= 0) {
      b.chop = b.spec.chop;
      this.audio.play('heliChop', { pos: m.position, rate: b.spec.pitch, vol: b.spec.vol });
    }

    // Snow and dust blown out from under it, more of it the lower it is
    b.wash -= dt;
    const { x, y, z } = m.position;
    const near = 1 - (y - this.heightAt(x, z)) / b.spec.wash;
    if (b.wash > 0 || near <= 0 || this.particles.distanceTo(x, y, z) > 150) return;
    b.wash = 0.028;
    const a = Math.random() * Math.PI * 2;
    const cos = Math.cos(a), sin = Math.sin(a);
    const r = b.spec.wash * (0.25 + Math.random() * 0.55);
    const out = (6 + b.spec.wash * 0.7) * (0.6 + Math.random() * 0.7);
    const ground = this.combat.ballistics.groundSurface(x, z);
    this.particles.scuff(x + cos * r, z + sin * r, cos * out, sin * out, impactOf(ground).dust, Math.min(0.42, near * 0.7), 0.5 + Math.random() * 0.5, 1 + Math.random() * 0.8);
  }

  _climbAway(b, dt) {
    const m = b.mesh;
    const k = 1 - Math.exp(-dt * 0.9);
    const yaw = m.rotation.y;
    const low = m.position.y - this.heightAt(m.position.x, m.position.z) < 14;
    b.vel.lerp(_v.set(Math.sin(yaw) * CRUISE, low ? 7 : 2.5, Math.cos(yaw) * CRUISE), k);
    m.position.addScaledVector(b.vel, dt);
    m.rotation.x += (0.12 - m.rotation.x) * k;
    m.rotation.z += -m.rotation.z * k;
    if (m.position.distanceTo(b.home) > GONE) b.hide();
  }

  /* Trails smoke, turns and sinks out of sight behind the ridge. */
  _fall(b, dt) {
    const m = b.mesh;
    b.falling += dt;
    b.vel.y -= 4.2 * dt;
    m.position.addScaledVector(b.vel, dt);
    m.rotation.y += Math.min(1.7, b.falling * 0.8) * dt;
    m.rotation.x = Math.min(0.5, m.rotation.x + dt * 0.12);
    m.rotation.z = Math.min(0.4, m.rotation.z + dt * 0.12);
    const engines = _v.copy(m.position).setY(m.position.y + 3);
    b.trailed = this.particles.wake(_was.copy(engines).addScaledVector(b.vel, -dt), engines, b.trailed, 0.9, BURNING);
    if (m.position.y < this.heightAt(m.position.x, m.position.z) + 1) {
      b.hide();
      this._burst(m.position, 2);
      this.particles.fireball(m.position.x, m.position.y, m.position.z, 3);
      this.combat.addSmokeWisp(m.position, { burning: true });
    } else if (b.falling > 9) b.hide();
  }

  dispose() {
    this.shots = [];
    this.birds = []; // The world disposes of the models
  }
}
