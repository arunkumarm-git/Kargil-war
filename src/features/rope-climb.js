/* Fixed ropes on a rock face (Chapters 4 and 5).
   - A hemp rope through a row of iron pegs, at the height of a climber's hands, with a ring on the ground
     where it starts.
   - [E] takes hold of it, [W] climbs, [S] goes down again, and [E] on the rope slides back to its foot.
   - The other men go up the same rope one after another (sendUp). Only one man is on a rope at a time.
   - A rope can also be put up during play (build), or belong to somebody else (ready: false). */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';

const CLIMB = 2.1; // Metres of rope a second
const SLIDE = 8; // The same, sliding down
const TURN = 1.2; // Seconds between two men
const PEGS = 7;
const HAND = 0.62; // How high above the rock the pegs hold the rope

const _p = new THREE.Vector3();

export class RopeClimbFeature {
  constructor(worldGroup, player, input, hud, audio) {
    this.worldGroup = worldGroup;
    this.player = player;
    this.input = input;
    this.hud = hud;
    this.audio = audio;

    this.ropes = [];
    this.climbers = []; // Men on their way up: { ally, rope, wait, t, onTop, gap }
    this.pace = 1; // How fast Arjun climbs: less than 1 with numb hands
    this.activeRope = null;
    this.progress = 0; // 0..1
    this.sliding = false;
    this.stepTick = 0;
    this._t = 0;
  }

  /* The spot on the rock `share` of the way up: 0..1. */
  along({ bot, top }, share, out) {
    out.lerpVectors(bot, top, share);
    out.y = this.player.heightAt(out.x, out.z);
    return out;
  }

  /* bot, top: where it is fixed, on the ground. onReached: once, when Arjun is up. ready: he may use it. */
  addRope({ id, bot, top, onReached = null, ready = true }) {
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xb09668, roughness: 0.96 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.55, metalness: 0.72 });

    const line = new THREE.Group();
    const pegGeo = new THREE.CylinderGeometry(0.03, 0.04, HAND + 0.4, 6);
    const partGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 7); // One metre, stretched between two pegs
    const up = new THREE.Vector3(0, 1, 0);
    let length = 0, last = null;
    for (let i = 0; i < PEGS; i++) {
      const p = this.along({ bot, top }, i / (PEGS - 1), new THREE.Vector3());
      const peg = new THREE.Mesh(pegGeo, ironMat);
      peg.position.set(p.x, p.y + HAND / 2 - 0.17, p.z);
      line.add(peg);
      p.y += HAND;
      if (last) {
        const dir = new THREE.Vector3().subVectors(p, last);
        const part = new THREE.Mesh(partGeo, ropeMat);
        part.position.addVectors(p, last).multiplyScalar(0.5);
        part.scale.y = dir.length();
        part.quaternion.setFromUnitVectors(up, dir.normalize());
        line.add(part);
        length += part.scale.y;
      }
      last = p;
    }
    this.worldGroup.add(line);

    const ring = new THREE.Mesh(
      KargilGraphics.markerGeometry(1.35).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0xffc668, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.position.set(bot.x, bot.y + 0.16, bot.z);
    ring.visible = ready;
    this.worldGroup.add(ring);

    const rope = { id, bot: bot.clone(), top: top.clone(), length, yaw: Math.atan2(top.x - bot.x, top.z - bot.z), line, ring, onReached, ready, completed: false };
    this.ropes.push(rope);
    return rope;
  }

  isClimbing() {
    return !!this.activeRope;
  }

  /* `share` of the rope has been put up, from its foot. It can be used once all of it is there. */
  build(rope, share) {
    rope.ready = share >= 1;
    rope.ring.visible = rope.ready && !rope.completed;
    rope.line.children.forEach((part, i, all) => { part.visible = i < share * all.length; });
  }

  /* Puts a man on the rock beside the rope, on his way up. */
  poseOn(rope, mesh, share, dt) {
    this.along(rope, share, mesh.position);
    mesh.rotation.set(0, rope.yaw, 0);
    mesh.userData.setPose('climb', share * rope.length * 0.48, dt);
  }

  /* Sends men up one after another. Until his turn each goes where the squad's rules take him; then he walks to
     the foot of the rope. onTop(ally): what he does once he is over the edge. gap: how far up one man is
     before the next starts. */
  sendUp(rope, allies, onTop, gap = 0.9) {
    allies.forEach((ally, i) => this.climbers.push({ ally, rope, wait: i * TURN, t: 0, from: null, onTop, gap }));
  }

  /* Somebody else is on this rope. */
  _taken(rope) {
    return this.activeRope === rope || this.climbers.some((c) => c.rope === rope && c.from && c.t < c.gap);
  }

  _moveClimbers(dt) {
    for (const c of this.climbers) {
      const { ally, rope } = c;
      const m = ally.mesh;
      if (!c.from) {
        const next = this.climbers.find((o) => o.rope === rope && !o.from); // They keep their order
        if (next !== c || this._taken(rope)) continue;
        c.wait -= dt;
        if (c.wait > 0) continue;
        if (Math.hypot(m.position.x - rope.bot.x, m.position.z - rope.bot.z) > 3) { // Still walking to it
          c.foot ||= { x: rope.bot.x - Math.sin(rope.yaw) * 0.8, z: rope.bot.z - Math.cos(rope.yaw) * 0.8 };
          if (ally.mode !== 'hold' || ally.holdTarget !== c.foot) Object.assign(ally, { mode: 'hold', holdTarget: c.foot, route: null }); // Also after a hand signal
          continue;
        }
        c.from = m.position.clone();
        ally.active = false;
      }
      c.t = Math.min(1, c.t + (CLIMB * dt) / rope.length);
      this.poseOn(rope, m, c.t, dt);
      if (c.t < 0.08) m.position.lerpVectors(c.from, _p.copy(m.position), c.t / 0.08);
      if (c.t < 1) continue;
      m.position.copy(rope.top);
      Object.assign(ally, { active: true, route: null, catchingUp: false });
      c.onTop?.(ally);
    }
    this.climbers = this.climbers.filter((c) => c.t < 1);
  }

  /* After a restart from a checkpoint: the first `done` ropes are behind him. */
  restore(done) {
    this._letGo();
    this.climbers = [];
    this.ropes.forEach((r, i) => {
      r.completed = i < done;
      r.ring.visible = r.ready && !r.completed;
    });
  }

  _letGo() {
    this.activeRope = null;
    this.sliding = false;
    this.player.climb = null;
    this.player.canShoot = true;
  }

  update(dt) {
    this._t += dt;
    for (const r of this.ropes) r.ring.scale.setScalar(1 + Math.sin(this._t * 4.5) * 0.1);
    this._moveClimbers(dt);
    const { player } = this;

    if (this.activeRope) {
      const r = this.activeRope;
      if (this.input.consumeJustPressed('KeyE')) this.sliding = true;
      const move = this.sliding ? -SLIDE / CLIMB : this.input.getMoveAxes().z;
      const moving = Math.abs(move) > 0.1;
      if (moving) {
        this.progress = THREE.MathUtils.clamp(this.progress + (move * CLIMB * (this.sliding ? 1 : this.pace) * dt) / r.length, 0, 1);
        this.stepTick -= dt;
        if (this.stepTick <= 0) {
          this.stepTick = 0.7;
          this.audio.play('ropeGrab');
        }
      }

      this.along(r, this.progress, player.position);
      player.velocity.set(0, 0, 0);
      player.grounded = true;
      player.canShoot = false;
      player.climb = { yaw: r.yaw, moving: moving && !this.sliding };
      player.mesh.position.copy(player.position);

      if (this.progress >= 0.99) {
        const x = r.top.x + Math.sin(r.yaw) * 2.2, z = r.top.z + Math.cos(r.yaw) * 2.2;
        player.position.set(x, player.heightAt(x, z), z);
        this._letGo();
        this.audio.play('vault');
        if (!r.completed) {
          r.completed = true;
          r.ring.visible = false;
          r.onReached?.();
        }
        return '';
      }
      if (this.progress <= 0.01 && move < -0.2) {
        const x = r.bot.x - Math.sin(r.yaw) * 1.4, z = r.bot.z - Math.cos(r.yaw) * 1.4;
        player.position.set(x, player.heightAt(x, z), z);
        this._letGo();
        return '';
      }
      return `${Math.ceil((1 - this.progress) * r.length)} m to the top · [W] up · [S] down · [E] slide down`;
    }

    for (const r of this.ropes) {
      if (!r.ready || Math.hypot(player.position.x - r.bot.x, player.position.z - r.bot.z) >= 3.4) continue;
      if (this._taken(r)) return 'Wait. One man on the rope at a time';
      if (!this.input.consumeJustPressed('KeyE')) return '[E] Take hold of the rope';
      this.activeRope = r;
      this.progress = 0.04;
      player.crouchToggled = player.proneToggled = player.crouching = player.prone = false;
      player.canShoot = false;
      this.audio.play('ropeGrab');
      this.hud.showToast('Hold [W] to climb', 2.2);
      return '';
    }
    return '';
  }

  dispose() {
    this._letGo();
    this.climbers = [];
    for (const r of this.ropes) {
      this.worldGroup.remove(r.line, r.ring);
      r.line.children.forEach((part) => part.geometry.dispose());
      r.ring.geometry.dispose();
      r.ring.material.dispose();
    }
    this.ropes = [];
  }
}
