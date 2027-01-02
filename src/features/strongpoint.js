/* Enemy weapons that are dug in: a heavy machine gun in a bunker (Chapters 2 and 4) and a mortar in a pit (2).
   Each is worked by men who can be hit. It is out of action once its crew is dead, or once a rocket or a
   grenade goes off on it, thrown or put in by hand. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, placeOnTerrain } from '../core/model-loader.js';
import { createMortar } from '../core/scenery-props.js';
import { GUN_MUZZLE, createHeavyGun } from './heavy-gun.js';

const HAND = 3.6; // Metres from which a man can put a grenade in
const GUN = { range: 80, arc: 0.8, pivot: 1.32, rounds: 8, gap: 0.09, rest: 3.4, speed: 150, damage: 4 };
const RED = [9, 3, 1.2]; // Light given off by a tracer: red, green, blue

const _from = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _dir = new THREE.Vector3();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

class Strongpoint {
  /* yaw: which way it faces, 0 looks along +Z. crew: [{ id, role, side, back }], metres from its middle. */
  constructor({ world, heightAt, x, z, yaw, size, crew }) {
    this.pos = new THREE.Vector3(x, heightAt(x, z), z);
    this.yaw = yaw;
    this.size = size;
    this.alive = true;
    this.charge = 0; // How far Arjun has got with putting a grenade in, 0 to 1
    this.time = 0;
    this._posts = crew;
    this.crew = [];
    this.ring = new THREE.Mesh(
      KargilGraphics.markerGeometry(2.6).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0xff5a36, transparent: true, opacity: 0.4, depthWrite: false })
    );
    KargilGraphics.drapeMarker(this.ring, x, z, heightAt, 0.12);
    world.add(this.ring);
  }

  /* From its own space (side to its right, ahead of it) to the world. */
  at(side, ahead, up = 0) {
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    return new THREE.Vector3(this.pos.x + side * cos + ahead * sin, this.pos.y + up, this.pos.z - side * sin + ahead * cos);
  }

  spawnCrew(combat) {
    this.crew = this._posts.map(({ id, role, side, back }) => {
      const post = this.at(side, -back);
      const man = combat.spawnEnemy({ id, role, x: post.x, z: post.z, range: 60 });
      return { man, post, freed: false };
    });
  }

  /* Finds the crew among the enemies after a restart or in a saved game. Nobody, if they had not shown themselves yet. */
  bindCrew(combat) {
    this.crew = this._posts.flatMap(({ id, side, back }) => {
      const man = combat.enemies.find((e) => e.id === id);
      return man ? [{ man, post: this.at(side, -back), freed: false }] : [];
    });
  }

  /* Keeps the crew at the weapon, whatever combat.js would have them do. Returns how many serve it. */
  _holdCrew(dt, pose) {
    let serving = 0;
    for (const { man, post, freed } of this.crew) {
      if (!man.alive || freed) continue;
      serving += 1;
      man.ignoreGlobalAlert = true;
      man.alerted = false;
      man.awareness = 0;
      man.state = 'guard';
      man._poseAccum = -1; // Posed here, not in combat.js
      man.mesh.position.copy(post);
      man.mesh.rotation.y = this.yaw;
      man.mesh.userData.setPose(pose, this.time, dt);
    }
    return serving;
  }

  /* The crew leave the weapon and fight as riflemen. */
  _freeCrew(combat, player) {
    for (const c of this.crew) {
      if (!c.man.alive || c.freed) continue;
      c.freed = true;
      c.man.ignoreGlobalAlert = false;
      c.man._poseAccum = 0;
      combat.alertInRadius(c.man.mesh.position, 0.5, player.position);
    }
  }

  get manned() {
    return this.crew.some((c) => c.man.alive);
  }

  /* Holding [E] beside it. Returns 'done' when the grenade is in, otherwise the prompt, or '' when he is too far. */
  handGrenade(dt, player, input) {
    if (!this.alive || player.dead || Math.hypot(player.position.x - this.pos.x, player.position.z - this.pos.z) > HAND) return '';
    if (!input.isDown('KeyE')) {
      this.charge = Math.max(0, this.charge - dt * 0.4);
      return 'Hold [E] to put a grenade in';
    }
    this.charge = Math.min(1, this.charge + dt / 1.2);
    return this.charge >= 1 ? 'done' : `Hold [E]. Pin out… ${Math.round(this.charge * 100)}%`;
  }

  /* blown: something went off on it. Otherwise it only stops, because nobody is left to work it. */
  silence(combat, blown) {
    if (!this.alive) return;
    this.alive = false;
    this.ring.visible = false;
    if (!blown) return;
    const { x, y, z } = this.pos;
    combat.spawnExplosion(x, y + 0.9, z, 1.5);
    combat.audio.play('grenadeBoom', { pos: this.pos });
    for (const { man } of this.crew) {
      if (man.alive && Math.hypot(man.mesh.position.x - x, man.mesh.position.z - z) < 5) {
        combat.damageEnemy(man, 999, 'torso', man.mesh.position, _dir.set(man.mesh.position.x - x, 1, man.mesh.position.z - z).normalize(), true);
      }
    }
    combat.addSmokeWisp(new THREE.Vector3(x, y + 1.4, z), { burning: true });
    this._smoke = combat.smokeWisps.at(-1);
  }

  /* After a restart from a checkpoint. */
  restore(alive, combat) {
    this.alive = alive;
    this.charge = 0;
    this.ring.visible = alive;
    for (const c of this.crew) c.freed = false;
    if (alive && this._smoke) {
      combat.smokeWisps = combat.smokeWisps.filter((w) => w !== this._smoke);
      this._smoke = null;
    }
  }
}

export class MachineGunNest extends Strongpoint {
  constructor(o) {
    super({ ...o, size: 2.6, crew: [{ id: `${o.id || 'nest'}-gunner`, role: 'gunner', side: 0, back: 1.15 }] });
    const bunker = placeOnTerrain(createAsset('bunker'), o.heightAt, o.x, o.z, o.yaw);
    const { root, gun } = createHeavyGun();
    root.position.copy(this.pos);
    root.rotation.y = o.yaw;
    o.world.add(bunker, root);
    this.gun = gun;
    this.left = 0; // Rounds left in the burst
    this.wait = 1.5;
    this.next = 0;
  }

  /* Walls that stop bullets. The front one is lower than the barrel, and the back is open. */
  colliders() {
    const wall = (side, ahead, r, h) => {
      const { x, y, z } = this.at(side, ahead);
      return { x, y, z, r, h, blocksLOS: true, material: 'dirt' };
    };
    const { x, y, z } = this.pos;
    return [
      wall(-1.95, 0, 0.85, 2.1), wall(1.95, 0, 0.85, 2.1), wall(0, 1.2, 0.95, 1.0),
      { x, z, halfW: 2.1, halfD: 2.1, yMin: y + 1.95, yMax: y + 2.9, isRoof: true, blocksLOS: true, material: 'rock' },
    ];
  }

  _point(target) {
    const y = this.pos.y + GUN.pivot;
    const dx = target.x - this.pos.x, dz = target.z - this.pos.z;
    this.gun.rotation.y = THREE.MathUtils.clamp(wrap(Math.atan2(dx, dz) - this.yaw), -GUN.arc, GUN.arc);
    this.gun.rotation.x = -Math.atan2(target.y - y, Math.hypot(dx, dz));
    this.gun.updateWorldMatrix(true, false);
    return this.gun.localToWorld(_from.copy(GUN_MUZZLE));
  }

  spawnCrew(combat) {
    super.spawnCrew(combat);
    this._showRifle(false);
  }

  /* The gunner's own rifle is out of sight while his hands are on the gun. */
  _showRifle(shown) {
    this.crew[0]?.man.mesh.userData.parts?.rifle?.scale.setScalar(shown ? 1 : 0.001);
  }

  _freeCrew(combat, player) {
    super._freeCrew(combat, player);
    this._showRifle(true);
  }

  restore(alive, combat) {
    super.restore(alive, combat);
    this._showRifle(false);
    this.gun.rotation.x = alive ? 0 : 0.34;
  }

  /* While `firing`, it shoots at the player whenever it can see him: a burst, then a rest. The first rounds
     fall short and walk up to him. */
  update(dt, player, combat, firing) {
    this.time += dt;
    const serving = this._holdCrew(dt, 'aim');
    if (!this.alive || !serving || !firing) return;

    const him = player.position;
    _aim.set(him.x, him.y + 0.9, him.z);
    const turn = Math.abs(wrap(Math.atan2(him.x - this.pos.x, him.z - this.pos.z) - this.yaw));
    const away = Math.hypot(him.x - this.pos.x, him.z - this.pos.z);
    this.wait -= dt;
    this.next -= dt;
    if (turn > GUN.arc || away > GUN.range || player.dead) return;
    const muzzle = this._point(_aim);
    if (this.left === 0) {
      if (this.wait > 0 || !combat.hasLineOfSight(muzzle, _aim)) return;
      this.left = GUN.rounds;
    }
    if (this.next > 0) return;
    this.next = GUN.gap;
    this.left -= 1;
    if (this.left === 0) this.wait = GUN.rest + Math.random() * 1.4;
    const short = (Math.max(0, this.left - 3) * 1.3) / Math.max(1, away);
    _aim.x += (this.pos.x - him.x) * short + (Math.random() - 0.5) * 1.8;
    _aim.y += short ? -0.9 : (Math.random() - 0.5) * 0.5;
    _aim.z += (this.pos.z - him.z) * short + (Math.random() - 0.5) * 1.8;
    combat.ballistics.fire({
      origin: muzzle, direction: _dir.subVectors(_aim, muzzle).normalize(), speed: GUN.speed, damage: GUN.damage,
      gravityScale: 0.12, owner: 'enemy', color: 0xff4632, effectiveRange: 120, maxDist: 160, flash: 1.8,
    });
    combat.audio.play('shotSlr', { pos: muzzle, rate: 0.74 });
    combat.onEnemyShot?.(this.pos);
  }

  /* For cutscenes, where no bullets fly: one burst across a stretch of road. t: seconds since it began,
     was: the same at the last call. */
  show(from, to, t, was, combat) {
    this._holdCrew(0.03, 'aim');
    for (let i = 0; i < 14; i++) {
      const left = i * GUN.gap;
      if (t < left) break;
      _aim.lerpVectors(from, to, i / 13);
      const muzzle = this._point(_aim);
      const flown = (t - left) * GUN.speed;
      const far = muzzle.distanceTo(_aim);
      _dir.subVectors(_aim, muzzle).divideScalar(far);
      if (was < left) {
        combat.particles.muzzle(muzzle, _dir, 1.8);
        combat.audio.play('shotSlr', { pos: muzzle, rate: 0.74 });
      }
      if (flown < far) {
        const head = muzzle.clone().addScaledVector(_dir, flown);
        combat.particles.streak(head.clone().addScaledVector(_dir, -Math.min(flown, 4)), head, 0.04, RED, 1);
      } else if ((was - left) * GUN.speed < far) combat.ballistics.spawnImpact(_aim, 'rock');
    }
  }

  silence(combat, blown) {
    super.silence(combat, blown);
    this.gun.rotation.x = 0.34; // The barrel drops
  }
}

export class MortarPit extends Strongpoint {
  constructor(o) {
    super({ ...o, size: 2, crew: [
      { id: 'mortar-1', role: 'rifleman', side: -0.95, back: 0.7 },
      { id: 'mortar-2', role: 'rifleman', side: 1, back: 0.75 },
    ] });
    this.tube = createMortar();
    this.tube.position.copy(this.pos);
    this.tube.rotation.y = o.yaw;
    o.world.add(this.tube);
    for (const [side, ahead, turn] of [[0, 2, 0], [-2, 0, Math.PI / 2], [2, 0, Math.PI / 2]]) {
      const p = this.at(side, ahead);
      o.world.add(placeOnTerrain(createAsset('sandbagWall', 6, 2), o.heightAt, p.x, p.z, o.yaw + turn));
    }
    this.left = 0; // Bombs still to be fired
    this.wait = 0;
  }

  /* The chapter says where the bombs land (features/artillery.js); this only shows them leaving. */
  fire(bombs) {
    this.left = bombs;
  }

  /* The crew leave it when Arjun is close or has hit one of them. */
  update(dt, player, combat) {
    this.time += dt;
    const near = Math.hypot(player.position.x - this.pos.x, player.position.z - this.pos.z) < 17;
    if (near || this.crew.some(({ man }) => man.alive && man.hp < man.maxHp)) this._freeCrew(combat, player);
    const serving = this._holdCrew(dt, 'crouch');
    this.wait -= dt;
    if (!this.alive || !serving || !this.left || this.wait > 0) return;
    this.left -= 1;
    this.wait = 1.1;
    this.flash(combat);
  }

  /* One bomb leaves the barrel. */
  flash(combat) {
    this.tube.updateWorldMatrix(true, false);
    const at = this.tube.localToWorld(this.tube.userData.muzzle.clone());
    combat.particles.muzzle(at, _dir.copy(this.tube.userData.dir).transformDirection(this.tube.matrixWorld), 2.6);
    combat.audio.play('grenadeBoom', { pos: at, rate: 1.8, vol: 0.5 });
  }
}
