/* Someone important who has to be kept alive (Extra 2).
   He follows the player and stops close behind. Enemies who can see him from near by wear his
   health down, and so do shells that land beside him. He recovers slowly when nobody threatens him.
   The chapter owns the mesh, so he can change clothes half way. */
import { THREE } from '../core/three-global.js';
import { turnTo } from '../core/nav.js';

const DANGER = 21; // Metres from which an enemy can hit him
const _eye = new THREE.Vector3();
const _him = new THREE.Vector3();

export class VipEscort {
  constructor({ mountEl, player, combat, nav, heightAt, audio, name, easy = false }) {
    Object.assign(this, { player, combat, nav, H: heightAt, audio, easy });
    this.mesh = null;
    this.active = false;
    this.health = 100;
    this.holdAt = null; // { x, z } to stay at, instead of following
    this.onLost = null;
    this._catching = false;
    this._t = 0;
    this._threat = 0;
    this._look = 0;
    this._step = 0;

    this.el = document.createElement('div');
    this.el.id = 'vip-hud';
    this.el.className = 'side-panel hidden';
    this.el.innerHTML = `<div class="alt-row"><span>${name}</span><span class="vip-pct">100%</span></div><div class="alt-track"><div class="panel-fill"></div></div><div class="dg-why"></div>`;
    mountEl.appendChild(this.el);
    this.pct = this.el.querySelector('.vip-pct');
    this.fill = this.el.querySelector('.panel-fill');
    this.note = this.el.querySelector('.dg-why');
  }

  start(mesh, x, z) {
    this.mesh = mesh;
    this.active = true;
    this.health = 100;
    this.holdAt = null;
    this.route = null; // Used by NavGrid.steer, which keeps its state on the agent
    this._threat = 0;
    mesh.visible = true;
    mesh.position.set(x, this.H(x, z), z);
    this.el.classList.remove('hidden');
  }

  stop() {
    this.active = false;
    this.el.classList.add('hidden');
  }

  /* A shell or grenade going off. */
  blast(pos, radius, damage = 46) {
    if (!this.active) return;
    const d = this.mesh.position.distanceTo(pos);
    if (d < radius) this.hit(damage * (1 - d / radius));
  }

  hit(amount) {
    if (!this.active || amount <= 0) return;
    this.health = Math.max(0, this.health - amount * (this.easy ? 0.6 : 1));
    this._calm = 0;
    if (this.health <= 0) {
      this.stop();
      this.onLost?.();
    }
  }

  _countThreats() {
    const m = this.mesh.position;
    _him.copy(m).setY(m.y + 1.2);
    let n = 0;
    for (const e of this.combat.enemies) {
      if (!e.alive || !e.alerted || e.suppression > 0.7) continue;
      const p = e.mesh.position;
      if (Math.hypot(p.x - m.x, p.z - m.z) > DANGER) continue;
      if (this.combat.hasLineOfSight(_eye.copy(p).setY(p.y + 1.5), _him)) n += 1;
    }
    return n;
  }

  update(dt) {
    if (!this.active) return;
    const p = this.mesh.position;
    const goal = this.holdAt || this.player.position;
    const dist = Math.hypot(goal.x - p.x, goal.z - p.z);
    const near = this.holdAt ? 0.8 : 2.6;
    this._catching = dist > (this._catching ? near : near + 1.6);

    this._look -= dt;
    if (this._look <= 0) {
      this._look = 0.3;
      this._threat = this._countThreats();
    }
    let pose = this._threat || this.player.crouching ? 'crouch' : 'idle';
    this._t += dt;
    if (this._catching) {
      const speed = dist > 8 ? 6.6 : 4.6;
      const wp = this.nav.steer(this, p.x, p.z, goal.x, goal.z);
      const dx = wp.x - p.x, dz = wp.z - p.z;
      const d = Math.max(0.001, Math.hypot(dx, dz));
      const step = Math.min(d, speed * dt);
      p.x += (dx / d) * step;
      p.z += (dz / d) * step;
      this.nav.pushOut(p, 0.4);
      p.y = this.H(p.x, p.z);
      turnTo(this.mesh, Math.atan2(dx, dz), dt, 9);
      pose = speed > 5 ? 'sprint' : 'walk';
      this._step += step;
      if (this._step > 1.3) {
        this._step = 0;
        this.audio.step(p.x, p.y, p.z, { vol: 0.5 });
      }
    }
    this.mesh.userData.setPose(pose, this._t, dt);

    this._calm = (this._calm || 0) + dt;
    if (this._threat) this.hit(Math.min(3, this._threat) * 3.2 * dt);
    else if (this._calm > 4) this.health = Math.min(100, this.health + 3 * dt);

    const h = Math.ceil(this.health);
    this.pct.textContent = `${h}%`;
    this.fill.style.width = `${h}%`;
    this.fill.style.background = h > 55 ? '#7ec99b' : h > 28 ? '#e6a84c' : '#ff5a36';
    this.note.textContent = this._threat ? 'Under fire! Drop them or lay smoke [T]' : dist > 14 && !this.holdAt ? 'Too far behind you' : '';
  }

  dispose() {
    this.el.remove();
  }
}
