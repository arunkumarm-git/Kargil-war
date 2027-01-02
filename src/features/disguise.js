/* Walking among the enemy in one of their uniforms (Extra 1).
   Nobody shoots. A suspicion meter fills when someone who can see Arjun sees him behave oddly:
   running, crouching, aiming or standing too close. An enemy with `knowsFaces` set recognises
   strangers from a distance, whatever they wear. A full meter calls onBlown once. */
import { THREE } from '../core/three-global.js';

const SIGHT = 15; // Metres at which anyone takes notice
const OFFICER_SIGHT = 9;

const _eye = new THREE.Vector3();
const _him = new THREE.Vector3();

export class DisguiseFeature {
  constructor(mountEl, player, combat, audio) {
    this.player = player;
    this.combat = combat;
    this.audio = audio;
    this.enabled = false;
    this.suspicion = 0; // 0..100
    this.reason = '';
    this.onBlown = null;
    this._blown = false;

    this.el = document.createElement('div');
    this.el.id = 'disguise-hud';
    this.el.className = 'side-panel hidden';
    this.el.innerHTML = `
      <div class="st-row"><span class="st-badge is-hidden">BLENDING IN</span></div>
      <div class="alt-row"><span>SUSPICION</span><span class="dg-pct">0%</span></div>
      <div class="alt-track"><div class="panel-fill"></div></div>
      <div class="dg-why"></div>
    `;
    mountEl.appendChild(this.el);
    this.badge = this.el.querySelector('.st-badge');
    this.pct = this.el.querySelector('.dg-pct');
    this.fill = this.el.querySelector('.panel-fill');
    this.why = this.el.querySelector('.dg-why');
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    this.el.classList.toggle('hidden', !this.enabled);
  }

  reset() {
    this.suspicion = 0;
    this._blown = false;
  }

  _sees(e, dist) {
    const p = this.player.position;
    const m = e.mesh.position;
    const yaw = e.mesh.rotation.y;
    const front = ((p.x - m.x) * Math.sin(yaw) + (p.z - m.z) * Math.cos(yaw)) / Math.max(0.01, dist);
    if (front < 0.15 && dist > 1.8) return false;
    return this.combat.hasLineOfSight(_eye.copy(m).setY(m.y + 1.5), this.player.getCenterWorldPos(_him));
  }

  update(dt, enemies) {
    if (!this.enabled || this._blown) return;
    const p = this.player;
    let worst = 0;
    let reason = '';
    const note = (rate, why) => { if (rate > worst) { worst = rate; reason = why; } };
    for (const e of enemies) {
      if (!e.alive || !e.mesh.visible) continue;
      const d = Math.hypot(p.position.x - e.mesh.position.x, p.position.z - e.mesh.position.z);
      if (d > SIGHT || !this._sees(e, d)) continue;
      if (e.knowsFaces && d < OFFICER_SIGHT) note(20 + (OFFICER_SIGHT - d) * 9, 'The officer knows his men. Stay behind him or far away');
      if (p.sprinting) note(46, 'Do not run');
      if (p.crouching || p.prone) note(46, 'Walk upright');
      if (p.aiming) note(40, 'Lower your rifle');
      if (d < 1.9) note(22, 'Too close. He will see your face');
    }
    this.suspicion = THREE.MathUtils.clamp(this.suspicion + (worst || -15) * dt, 0, 100);
    if (worst) this.reason = reason;
    if (this.suspicion > 20) p.heart.raise(0.25 + this.suspicion * 0.007);

    const s = Math.round(this.suspicion);
    this.pct.textContent = `${s}%`;
    this.fill.style.width = `${s}%`;
    this.fill.style.background = s > 60 ? '#ff5a36' : s > 25 ? '#e6a84c' : '#7ec99b';
    this.badge.textContent = s > 60 ? 'ALMOST CAUGHT' : s > 25 ? 'WATCHED' : 'BLENDING IN';
    this.badge.className = `st-badge ${s > 60 ? 'is-spotted' : s > 25 ? 'is-caution' : 'is-hidden'}`;
    this.why.textContent = worst ? this.reason : '';

    if (this.suspicion >= 100) {
      this._blown = true;
      this.audio.play('alertSting');
      this.onBlown?.();
    }
  }

  dispose() {
    this.el.remove();
  }
}
