/* Reusable Cold / Frostbite Meter (Ch 5 Tiger Hill, reusable in Ch 6).
   - Warmth drains continuously in exposed blizzard winds.
   - Sheltered fire braziers & leeward bunkers rapidly restore warmth (+36%/s).
   - Drives HUD frost screen vignette, mild chill slowdown (<30%), and frostbite HP drain (<10%). */
export class ColdMeterFeature {
  constructor(mountEl, player, hud, audio) {
    this.mountEl = mountEl;
    this.player = player;
    this.hud = hud;
    this.audio = audio;

    this.warmth = 100; // 0..100
    this.heatSources = []; // [{ x, z, r }]
    this.enabled = false;
    this._tick = 0;
    this._chilled = false;

    this._buildDom();
  }

  _buildDom() {
    this.el = document.createElement('div');
    this.el.id = 'cold-hud';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <div class="alt-row"><span id="cold-lbl">BODY WARMTH</span><span id="cold-pct">100%</span></div>
      <div class="alt-track"><div id="cold-fill"></div></div>
    `;
    this.mountEl.appendChild(this.el);
    this.lblEl = this.el.querySelector('#cold-lbl');
    this.pctEl = this.el.querySelector('#cold-pct');
    this.fillEl = this.el.querySelector('#cold-fill');
  }

  configure({ heatSources = [] }) {
    this.heatSources = heatSources;
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    this.el.classList.toggle('hidden', !this.enabled);
    if (!this.enabled) {
      if (this.hud) this.hud.setFrostLevel(0);
      if (this._chilled && this.player) {
        this.player.speedMultiplier = 1;
        this._chilled = false;
      }
    }
  }

  reset() {
    this.warmth = 100;
    this._tick = 0;
    if (this._chilled && this.player) {
      this.player.speedMultiplier = 1;
      this._chilled = false;
    }
  }

  isNearFire() {
    const px = this.player.position.x;
    const pz = this.player.position.z;
    for (const hs of this.heatSources) {
      if (Math.hypot(px - hs.x, pz - hs.z) <= hs.r) return true;
    }
    return false;
  }

  update(dt) {
    if (!this.enabled || this.player.dead) return;
    const nearFire = this.isNearFire();
    if (nearFire) {
      this.warmth = Math.min(100, this.warmth + dt * 36);
    } else {
      const drain = this.player.prone ? 2.4 : this.player.crouching ? 2.9 : 3.6;
      this.warmth = Math.max(0, this.warmth - dt * drain);
    }

    const w = Math.round(this.warmth);
    this.pctEl.textContent = nearFire ? `WARMING ${w}%` : `${w}%`;
    this.fillEl.style.width = `${w}%`;

    if (w <= 15) {
      this.lblEl.textContent = 'FROSTBITE!';
      this.fillEl.style.background = '#55b8ff';
    } else if (w <= 35) {
      this.lblEl.textContent = 'FREEZING';
      this.fillEl.style.background = '#66c2e8';
    } else if (nearFire) {
      this.lblEl.textContent = 'BY FIRE';
      this.fillEl.style.background = '#ff9e44';
    } else {
      this.lblEl.textContent = 'BODY WARMTH';
      this.fillEl.style.background = '#8dd4f2';
    }

    // Drive creeping icy frost vignette
    if (this.hud) {
      const frost = Math.max(0, (70 - this.warmth) / 70) * 0.72;
      this.hud.setFrostLevel(frost);
    }

    // Mild chill penalty when freezing (restored on warm-up!) + critical frostbite health chip
    if (this.warmth < 28) {
      this._chilled = true;
      this.player.speedMultiplier = Math.min(this.player.speedMultiplier || 1, 0.78);
    } else if (this._chilled && this.warmth >= 30) {
      this._chilled = false;
      if ((this.player.speedMultiplier || 1) === 0.78) this.player.speedMultiplier = 1;
    }
    if (this.warmth <= 8) {
      this._tick += dt;
      if (this._tick >= 1.4) {
        this._tick = 0;
        this.player.damage(5, 0.08);
      }
    } else {
      this._tick = 0;
    }
  }

  dispose() {
    if (this.hud) this.hud.setFrostLevel(0);
    if (this._chilled && this.player) {
      this.player.speedMultiplier = 1;
      this._chilled = false;
    }
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}
