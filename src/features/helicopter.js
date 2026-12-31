/* The enemy gunship over the Dras gorge (Chapter 2), and the rockets Arjun fires at it.
   It circles east of the road with its nose towards him, fires bursts from the gun under its chin, smokes
   once it is hit, and spins down into the gorge when it is finished. A rocket curves towards it if it was
   aimed close enough. */
import { THREE } from '../core/three-global.js';
import { createAircraft } from '../core/aircraft.js';
import { Kit, along, box, rod } from '../core/scenery-props.js';

const HULL = 2; // Height of the middle of the hull above its skids
const STROBE = [14, 1, 0.6]; // Light given off: red, green, blue
const ROCKET_SMOKE = { colour: 0xd2cfc8, alpha: 0.46, size: 0.27, life: 1.9 };
const HIT_SMOKE = { colour: 0x2b2724, alpha: 0.6, size: 0.6, life: 2.6 };
const BURNING = { colour: 0x1e1a18, alpha: 0.8, size: 0.9, life: 3, heat: 1.1 };

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _dir = new THREE.Vector3();

/* The 84 mm round in flight, nose along +Z. Built once and copied for each shot. */
let round = null;
function createRound() {
  if (!round) {
    const kit = new Kit();
    kit.add('olive', rod(0.055, 0.5, 14), 0, 0, 0, along.z);
    kit.add('dark', rod(0.055, 0.2, 14, 0.012), 0, 0, 0.35, along.z);
    kit.add('dark', box(0.3, 0.006, 0.14), 0, 0, -0.2);
    kit.add('dark', box(0.006, 0.3, 0.14), 0, 0, -0.2);
    round = kit.build();
    for (const m of round.children) m.geometry.userData.shared = true;
  }
  return round.clone();
}

export class HelicopterFeature {
  constructor(mountEl, worldGroup, player, audio, ballistics) {
    this.mountEl = mountEl;
    this.worldGroup = worldGroup;
    this.player = player;
    this.audio = audio;
    this.ballistics = ballistics;
    this.particles = ballistics.particles;

    this.state = 'idle'; // idle | active | crashing | wreck | destroyed
    this.hp = 200;
    this.maxHp = 200;
    this.mesh = null;
    this.rockets = [];
    this.roadXFn = () => 0;
    this.heightAt = () => 0;
    this.onDestroyed = null; // (where) => void, once the wreck has burned for a moment
    this.onFirstHit = null;
    this.onRocketImpact = null; // (pos, radius, dmg) => void for Howitzers & ground splash!
    this._buildDom();
  }

  _buildDom() {
    this.el = document.createElement('div');
    this.el.id = 'heli-hud';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <div class="alt-row"><span>ENEMY GUNSHIP</span><span id="heli-hp-txt">ARMORED</span></div>
      <div class="alt-track"><div id="heli-hp-fill"></div></div>
    `;
    this.mountEl.appendChild(this.el);
    this.hpFill = this.el.querySelector('#heli-hp-fill');
    this.hpTxt = this.el.querySelector('#heli-hp-txt');
  }

  spawn({ roadXFn, heightAt, centerZ = -46, onFirstHit = null, onDestroyed = null }) {
    this.stop();
    this.roadXFn = roadXFn || (() => 0);
    this.heightAt = heightAt || (() => 0);
    this.centerZ = centerZ;
    this.onFirstHit = onFirstHit;
    this.onDestroyed = onDestroyed;
    this.hp = this.maxHp;
    this.state = 'active';
    this.orbitAngle = -0.5;
    this.fireTimer = 3;
    this.burst = 0; // Rounds left in the burst
    this.nextRound = 0;
    this.chopTimer = 0;
    this.smokeTimer = 0;
    this.time = 0;
    this._hitOnce = false;

    const model = createAircraft('gunship');
    model.position.y = -HULL; // So that it turns about the hull, not the skids
    this.model = model.userData;
    this.mesh = new THREE.Group();
    this.mesh.rotation.order = 'YXZ';
    this.mesh.add(model);
    const startX = this.roadXFn(centerZ) + 34;
    const startY = this.heightAt(this.roadXFn(centerZ), centerZ) + 21;
    this.mesh.position.set(startX, startY, centerZ - 42);
    this.mesh.rotation.y = Math.atan2(this.player.position.x - startX, this.player.position.z - this.mesh.position.z);
    this.worldGroup.add(this.mesh);
    this.el.classList.remove('hidden');
    this._updateBar();
  }

  /* Takes the gunship away, as if it had never come. */
  stop() {
    if (this.mesh) this.worldGroup.remove(this.mesh);
    this.mesh = null;
    this.state = 'idle';
    this.el.classList.add('hidden');
  }

  _updateBar() {
    const pct = Math.max(0, Math.min(100, (this.hp / this.maxHp) * 100));
    this.hpFill.style.width = `${pct}%`;
    this.hpTxt.textContent = pct > 55 ? 'ARMORED' : pct > 0 ? 'SMOKING' : 'DOWN';
  }

  /* ------------------------------------------------------------------ rockets */
  spawnRocket(origin, dir, damage = 115) {
    const mesh = createRound();
    mesh.position.copy(origin);
    mesh.lookAt(_a.copy(origin).add(dir));
    this.worldGroup.add(mesh);
    this.rockets.push({ mesh, vel: dir.clone().normalize().multiplyScalar(68), age: 0, life: 4.5, damage, flown: 0 });
    this.player.screenShake = Math.min(0.8, (this.player.screenShake || 0) + 0.25);
  }

  _updateRockets(dt) {
    const fx = this.particles;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      const p = r.mesh.position;
      r.age += dt;
      _dir.copy(r.vel).normalize();
      if (this.state === 'active') {
        const away = _b.subVectors(this.mesh.position, p).length();
        _b.divideScalar(away);
        if (_dir.dot(_b) > 0.72 || away < 16) r.vel.copy(_dir.lerp(_b, Math.min(1, dt * 4.2)).normalize()).multiplyScalar(74);
        if (away < 6.8) {
          this._dropRocket(i);
          this._damageHeli(r.damage, _b);
          continue;
        }
      }
      _a.copy(p);
      p.addScaledVector(r.vel, dt);
      r.mesh.lookAt(_b.copy(p).add(r.vel));
      r.flown = fx.wake(_a, p, r.flown, 1.2, ROCKET_SMOKE);
      fx.motor(_a.copy(p).addScaledVector(_dir, -0.3), _dir);
      fx.flashes.hold(r, p.x, p.y, p.z, { color: 0xffa050, power: 26, range: 24 });

      if (p.y <= this.heightAt(p.x, p.z) || r.age >= r.life) {
        this._dropRocket(i);
        this.audio.play('grenadeBoom', { pos: p });
        this.onRocketImpact?.(p.clone(), 10.5, r.damage);
      }
    }
  }

  _dropRocket(i) {
    const [r] = this.rockets.splice(i, 1);
    this.worldGroup.remove(r.mesh);
    this.particles.flashes.release(r);
  }

  /* ------------------------------------------------------------------ gunship */
  /* from: the way the rocket was flying */
  _damageHeli(dmg, from) {
    if (this.state !== 'active') return;
    const p = this.mesh.position;
    this.hp = Math.max(0, this.hp - dmg);
    this._updateBar();
    if (!this._hitOnce) {
      this._hitOnce = true;
      this.onFirstHit?.();
    }
    this.audio.play('grenadeBoom', { pos: p });
    this.player.screenShake = Math.max(this.player.screenShake || 0, 0.55);
    this.ballistics.blast(p.x - from.x * 1.2, p.y - from.y * 1.2, p.z - from.z * 1.2, 1.7);

    if (this.hp <= 0) {
      this.state = 'crashing';
      this.falling = 0; // Seconds since
      this.flown = 0; // Metres since the last puff of smoke
      this.crashVel = new THREE.Vector3(9.5, -1.5, -4);
      this.el.classList.add('hidden');
      this.particles.fireball(p.x, p.y, p.z, 1.3);
      this.audio.play('heliCrash', { pos: p });
    }
  }

  update(dt, { isSheltered = false, inSmoke = false } = {}) {
    if (dt <= 0) return;
    this._updateRockets(dt);
    if (this.state === 'wreck') {
      this.wreckLeft -= dt;
      if (this.wreckLeft > 0) return;
      this.state = 'destroyed';
      this.onDestroyed?.(this.wreckAt);
      return;
    }
    if (!this.mesh) return;

    this.time += dt;
    const { rotor, tailRotor } = this.model;
    rotor.rotation.y -= dt * (this.state === 'crashing' ? 11 : 26);
    tailRotor.rotation.y += dt * (this.state === 'crashing' ? 3 : 55);
    if (this.state === 'active') this._fly(dt, !isSheltered && !inSmoke && !this.player.dead);
    else this._crash(dt);
  }

  _fly(dt, seesHim) {
    const m = this.mesh;
    const p = m.position;
    const him = this.player.position;
    this.orbitAngle += dt * 0.28;
    const anchorZ = Math.max(-92, Math.min(-8, him.z - 22));
    this.centerZ += (anchorZ - this.centerZ) * dt * 0.5;
    const targetX = this.roadXFn(this.centerZ) + 27 + Math.sin(this.orbitAngle * 1.3) * 9;
    const targetZ = this.centerZ + Math.sin(this.orbitAngle) * 28;
    const targetY = this.heightAt(this.roadXFn(targetZ), targetZ) + 19.5 + Math.cos(this.orbitAngle * 2) * 2.5;
    const was = _a.copy(p);
    p.x += (targetX - p.x) * Math.min(1, dt * 1.6);
    p.y += (targetY - p.y) * Math.min(1, dt * 1.4);
    p.z += (targetZ - p.z) * Math.min(1, dt * 1.6);

    // Nose towards him, leaning into the way it moves
    const vx = (p.x - was.x) / dt, vz = (p.z - was.z) / dt;
    const want = Math.atan2(him.x - p.x, him.z - p.z);
    const turn = Math.atan2(Math.sin(want - m.rotation.y), Math.cos(want - m.rotation.y));
    const ease = 1 - Math.exp(-dt * 2.6);
    m.rotation.y += turn * ease;
    const sin = Math.sin(m.rotation.y), cos = Math.cos(m.rotation.y);
    const clamp = THREE.MathUtils.clamp;
    m.rotation.x += (clamp(0.1 + (vx * sin + vz * cos) * 0.022, -0.12, 0.34) - m.rotation.x) * ease;
    m.rotation.z += (clamp((vx * cos - vz * sin) * -0.034, -0.42, 0.42) - m.rotation.z) * ease;
    m.updateMatrixWorld();

    const fx = this.particles;
    if (this.time % 1.1 < 0.09) {
      _b.set(0, 4.7 - HULL, -9.9).applyMatrix4(m.matrixWorld);
      fx.glow(_b.x, _b.y, _b.z, 1.1, STROBE, 1);
    }
    this.chopTimer -= dt;
    if (this.chopTimer <= 0) {
      this.chopTimer = 0.145;
      this.audio.play('heliChop', { pos: p });
    }
    this.smokeTimer -= dt;
    if (this.hp < this.maxHp && this.smokeTimer <= 0) {
      this.smokeTimer = 0.07;
      _b.set(0, 3 - HULL, -2.4).applyMatrix4(m.matrixWorld); // Out of the engine
      fx.trail(_b.x, _b.y, _b.z, HIT_SMOKE);
    }

    // A burst every few seconds, as long as it can see him. The first rounds fall short and walk up to him
    this.fireTimer -= dt;
    if (this.fireTimer <= 0 && seesHim) {
      this.fireTimer = 3.2 + Math.random() * 1.6;
      this.burst = 7;
      this.nextRound = 0;
    }
    const { turret } = this.model;
    turret.lookAt(him.x, him.y + 0.8, him.z);
    this.nextRound -= dt;
    if (this.burst > 0 && this.nextRound <= 0) {
      this.nextRound = 0.075;
      this.burst -= 1;
      turret.updateWorldMatrix(true, false);
      const from = turret.localToWorld(new THREE.Vector3(0, 0, 1.25));
      const back = Math.max(0, this.burst - 2) * 1.2;
      const flat = Math.hypot(from.x - him.x, from.z - him.z) || 1;
      const aim = _b.set(
        him.x + ((from.x - him.x) / flat) * back + (Math.random() - 0.5) * 1.8,
        him.y + (back ? 0 : 0.8),
        him.z + ((from.z - him.z) / flat) * back + (Math.random() - 0.5) * 1.8
      );
      this.ballistics.fire({
        origin: from,
        direction: _dir.subVectors(aim, from).normalize(),
        speed: 145,
        damage: 3,
        gravityScale: 0.12,
        owner: 'enemy',
        color: 0xff4632,
        effectiveRange: 120,
        maxDist: 160,
        flash: 1.8,
      });
      this.audio.play('shotSlr', { pos: from, rate: 0.82 });
    }
  }

  /* Spins out of control until it meets the ground. */
  _crash(dt) {
    const m = this.mesh;
    const p = m.position;
    this.falling += dt;
    this.crashVel.y -= 6.5 * dt;
    _a.copy(p);
    p.addScaledVector(this.crashVel, dt);
    m.rotation.y += Math.min(5.5, 1 + this.falling * 2.6) * dt;
    m.rotation.z = Math.min(0.7, m.rotation.z + dt * 0.4);
    m.rotation.x = Math.min(0.5, m.rotation.x + dt * 0.25);
    this.flown = this.particles.wake(_a, p, this.flown, 0.8, BURNING);
    if (p.y > this.heightAt(p.x, p.z) + 1 && this.falling < 6) return;

    this.ballistics.blast(p.x, p.y, p.z, 3);
    this.particles.fireball(p.x, p.y, p.z, 3.4);
    this.ballistics.decals?.stampCrater(p.x, p.z, 2.6);
    this.audio.play('explosion', { pos: p, vol: 1.2 });
    this.player.addShake(0.5);
    this.worldGroup.remove(m);
    this.mesh = null;
    this.wreckAt = p.clone();
    this.wreckLeft = 2;
    this.state = 'wreck';
  }

  dispose() {
    this.stop();
    while (this.rockets.length) this._dropRocket(0);
    this.el.remove();
  }
}
