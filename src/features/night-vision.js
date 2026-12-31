/* Night vision goggles, Chapter 3. The green picture itself is drawn in post-fx.js; this file runs the
   switch, the battery, the infrared lamp and the readouts. */
import { THREE } from '../core/three-global.js';
import { writer } from '../core/dom.js';

const DRAIN = 1.65; // Battery, percent per second
const CHARGE = 5.2;
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export class NightVisionFeature {
  constructor(mountEl, { engine, input, audio, hud, camera }) {
    Object.assign(this, { engine, input, audio, hud, camera });
    this.enabled = false;
    this.active = false;
    this.battery = 100;
    this.strength = 0; // 0 to 1 as the goggles come down
    this.flash = 0;
    this._flareWarned = false;
    this._forward = new THREE.Vector3();

    this.wrap = document.createElement('div');
    this.wrap.id = 'nvg-layer';
    this.wrap.innerHTML = `
      <div id="nvg-overlay" class="hidden">
        <div id="nvg-flash"></div>
        <div id="nvg-hdg"></div>
        <div id="nvg-gate-warn" class="hidden">Bright light</div>
      </div>
      <div id="nvg-hud" class="side-panel hidden">
        <div class="alt-row"><span>Night vision <kbd>N</kbd></span><span id="nvg-batt-pct"></span></div>
        <div class="alt-track"><div id="nvg-batt-fill" class="panel-fill"></div></div>
      </div>`;
    mountEl.appendChild(this.wrap);
    this.dom = writer(this.wrap, ['nvg-overlay', 'nvg-flash', 'nvg-hdg', 'nvg-gate-warn', 'nvg-hud', 'nvg-batt-pct', 'nvg-batt-fill']);
  }

  /* The whine of the tube starting up, or its short fall when switched off. */
  _playSwitch(on) {
    if (!this.audio || this.audio.muted) return;
    try {
      this.audio.unlock?.();
      const ac = this.audio.ctx;
      if (!ac) return;
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      if (on) {
        osc.frequency.setValueAtTime(620, now);
        osc.frequency.exponentialRampToValueAtTime(4200, now + 0.22);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.045, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      } else {
        osc.frequency.setValueAtTime(2100, now);
        osc.frequency.exponentialRampToValueAtTime(280, now + 0.14);
        gain.gain.setValueAtTime(0.03, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      }
      osc.connect(gain).connect(this.audio.buses.sfx);
      osc.start(now);
      osc.stop(now + (on ? 0.36 : 0.18));
    } catch {}
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    this.dom.show('nvg-hud', this.enabled);
    if (this.enabled) return;
    if (this.active) this.setActive(false, { silent: true });
    this._apply(0, false);
  }

  setActive(flag, { silent = false } = {}) {
    const next = !!flag && this.enabled && this.battery > 4;
    if (next === this.active) return;
    this.active = next;
    this.flash = next ? 0.9 : 0;
    if (!silent) this._playSwitch(next);
  }

  toggle() {
    if (!this.enabled) return;
    if (!this.active && this.battery <= 4) this.hud?.showToast('Night vision battery is charging', 1.4);
    else this.setActive(!this.active);
  }

  /* The goggles carry a small infrared lamp, so nearby ground shows even in deep shade. */
  _apply(strength, flareActive) {
    const { engine } = this;
    this.strength = strength;
    engine.nvgStrength = strength;
    engine.nvgGlare = flareActive ? strength * 0.55 : 0;
    if (strength > 0.01) {
      const { x, y, z } = this.camera.position;
      engine.flashes.hold(this, x, y, z, { color: 0x88ffaa, power: strength * 1.6, range: 38 });
    } else {
      engine.flashes.release(this);
    }
    this.dom.show('nvg-overlay', strength > 0.02);
  }

  update(dt, { flareActive = false } = {}) {
    if (!this.enabled) return;
    if (this.input.consumeJustPressed('KeyN')) this.toggle();

    if (this.active) {
      this.battery = Math.max(0, this.battery - dt * DRAIN);
      if (this.battery <= 0.1) {
        this.setActive(false);
        this.hud?.showToast('Night vision battery is empty', 2.2);
      }
    } else {
      this.battery = Math.min(100, this.battery + dt * CHARGE);
    }

    const target = this.active ? 1 : 0;
    const next = this.strength + (target - this.strength) * Math.min(1, dt * 10.5);
    this._apply(Math.abs(target - next) < 0.005 ? target : next, flareActive);
    this.flash = Math.max(0, this.flash - dt * 2.8);

    const { dom } = this;
    if (this.strength > 0.02) {
      dom.style('nvg-flash', 'opacity', (this.flash * 0.65).toFixed(2));
      dom.show('nvg-gate-warn', flareActive);
      this.camera.getWorldDirection(this._forward);
      const deg = (Math.round((Math.atan2(this._forward.x, -this._forward.z) * 180) / Math.PI) + 360) % 360;
      dom.text('nvg-hdg', `${String(deg).padStart(3, '0')}° ${DIRS[Math.round(deg / 45) % 8]}`);
    }

    if (flareActive && this.active && !this._flareWarned) {
      this._flareWarned = true;
      this.hud?.showToast('Flare overhead. Press N to lift the goggles if it blinds you', 3.0);
    } else if (!flareActive) {
      this._flareWarned = false;
    }

    const pct = Math.round(this.battery);
    dom.text('nvg-batt-pct', `${pct}%`);
    dom.style('nvg-batt-fill', 'transform', `scaleX(${pct / 100})`);
    dom.toggle('nvg-batt-fill', 'is-low', pct < 20);
    dom.toggle('nvg-hud', 'is-on', this.active);
  }

  getState() {
    return { active: this.active, battery: this.battery };
  }

  restoreState(state) {
    if (!state) return;
    this.battery = typeof state.battery === 'number' ? state.battery : 100;
    this.setActive(!!state.active, { silent: true });
  }

  reset() {
    this.battery = 100;
    this._flareWarned = false;
    this.setActive(false, { silent: true });
  }

  dispose() {
    this._apply(0, false);
    this.wrap.remove();
  }
}
