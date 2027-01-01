/* The cold of a night storm (Chapter 5).
   - Arjun loses warmth in the wind, and much less behind a rock.
   - A small stove, always lit where the wind and the enemy do not reach, warms him again.
   - Frost creeps in from the edges of the picture. Below 28% he is slower, below 8% it takes his health. */
const WARMING = 30; // Per second beside a stove
const LEE = 0.25; // Share of the loss that is left behind a rock

export class ColdMeterFeature {
  constructor(mountEl, player, hud, audio) {
    this.mountEl = mountEl;
    this.player = player;
    this.hud = hud;
    this.audio = audio;

    this.warmth = 100; // 0..100
    this.heatSources = []; // [{ x, z, r, lit }]
    this.shelters = [];
    this.loss = 1.4; // Per second, standing in the wind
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

  /* shelters: the chapter's obstacles. Whatever is solid and tall enough keeps the wind off. */
  configure({ heatSources = [], shelters = [], loss = 1.4 }) {
    this.heatSources = heatSources;
    this.shelters = shelters.filter((o) => o.r && !o.isRoof && (o.h || 0) >= 1);
    this.loss = loss;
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
    return this.heatSources.some((hs) => hs.lit !== false && Math.hypot(px - hs.x, pz - hs.z) <= hs.r);
  }

  /* The wind blows towards +X (atmosphere.js), so he is out of it on that side of a rock. */
  isInLee() {
    const { x, y, z } = this.player.position;
    return this.shelters.some((o) => {
      const past = x - o.x;
      return past > 0 && past < o.r + 2.2 && Math.abs(z - o.z - past * 0.2) < o.r + 0.2 && Math.abs((o.y ?? y) - y) < 2.5;
    });
  }

  update(dt) {
    if (!this.enabled || this.player.dead) return;
    const nearFire = this.isNearFire();
    const lee = !nearFire && this.isInLee();
    if (nearFire) {
      this.warmth = Math.min(100, this.warmth + dt * WARMING);
    } else {
      const low = this.player.prone ? 0.7 : this.player.crouching ? 0.85 : 1;
      this.warmth = Math.max(0, this.warmth - dt * this.loss * low * (lee ? LEE : 1));
    }

    const w = Math.round(this.warmth);
    this.pctEl.textContent = nearFire ? `WARMING ${w}%` : `${w}%`;
    this.fillEl.style.width = `${w}%`;

    if (w <= 15) {
      this.lblEl.textContent = 'FROSTBITE';
      this.fillEl.style.background = '#55b8ff';
    } else if (w <= 35) {
      this.lblEl.textContent = 'FREEZING';
      this.fillEl.style.background = '#66c2e8';
    } else if (nearFire) {
      this.lblEl.textContent = 'BY THE STOVE';
      this.fillEl.style.background = '#ff9e44';
    } else {
      this.lblEl.textContent = lee ? 'OUT OF THE WIND' : 'BODY WARMTH';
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
