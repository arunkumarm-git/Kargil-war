/* Reusable high-altitude breath/stamina mechanic for mountain climbs.
   Drains when sprinting uphill above base elevation, slows sprint when exhausted,
   and triggers subtle heavy breathing audio cues. */
export class AltitudeStamina {
  constructor(mountEl, player, audio) {
    this.mountEl = mountEl;
    this.player = player;
    this.audio = audio;

    this.stamina = 1.0; // 0..1
    this.exhausted = false;
    this.breathTimer = 0;

    this.el = document.createElement('div');
    this.el.id = 'altitude-hud';
    this.el.innerHTML = `
      <div class="alt-row"><span>ALTITUDE BREATH</span><span id="alt-elev">14,200 ft</span></div>
      <div class="alt-track"><div id="alt-fill"></div></div>
    `;
    this.mountEl.appendChild(this.el);
    this.fill = this.el.querySelector('#alt-fill');
    this.elevEl = this.el.querySelector('#alt-elev');
  }

  update(dt, { baseFeet = 13200, feetPerMeter = 42, active = true } = {}) {
    this.el.classList.toggle('hidden', !active);
    if (!active) {
      this.player.speedMultiplier = 1;
      return;
    }

    const elevFt = Math.round(baseFeet + Math.max(0, this.player.position.y) * feetPerMeter);
    this.elevEl.textContent = `${elevFt.toLocaleString()} ft`;

    const altFactor = Math.min(1.65, 1 + Math.max(0, this.player.position.y - 8) * 0.025);
    if (this.player.sprinting && !this.exhausted) {
      this.stamina = Math.max(0, this.stamina - dt * 0.22 * altFactor);
      if (this.stamina <= 0.01) {
        this.exhausted = true;
        this.breathTimer = 0.2;
      }
    } else {
      const recRate = this.player.crouching ? 0.34 : 0.22;
      this.stamina = Math.min(1, this.stamina + dt * recRate);
      if (this.exhausted && this.stamina >= 0.4) {
        this.exhausted = false;
      }
    }

    if (this.exhausted || this.stamina < 0.25) {
      this.breathTimer -= dt;
      if (this.breathTimer <= 0) {
        this.audio.play('breath');
        this.breathTimer = this.exhausted ? 1.05 : 1.55;
      }
    }

    this.player.speedMultiplier = this.exhausted ? 0.68 : 1.0;
    this.fill.style.width = `${Math.round(this.stamina * 100)}%`;
    this.fill.style.background = this.exhausted ? '#e2563a' : this.stamina < 0.35 ? '#e6a84c' : '#85c7de';
  }

  reset() {
    this.stamina = 1.0;
    this.exhausted = false;
    this.breathTimer = 0;
    this.player.speedMultiplier = 1;
  }

  dispose() {
    this.player.speedMultiplier = 1;
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}
