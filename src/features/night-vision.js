/* Tactical Dual-Tube Night Vision Goggles (NVG) Feature — Chapter 3 (Tololing Night Raid).
   - Toggle with [N] (authentic P22/P43 phosphor green mode, zero external audio/image assets!)
   - Drives Engine gradePass phosphor shader + scintillation grain on High tier,
     and clean CSS phosphor fallback on Low/Medium tiers.
   - Real scene illumination lift (exposure, moonlight/hemi boost, subtle IR camera light, fog pullback)
     plus authentic battery drain/recharge and flare auto-gate glare warning! */
import { THREE } from '../core/three-global.js';

export class NightVisionFeature {
  constructor(mountEl, { engine, atmosphere, input, audio, hud, camera }) {
    this.mountEl = mountEl;
    this.engine = engine;
    this.atmosphere = atmosphere;
    this.input = input;
    this.audio = audio;
    this.hud = hud;
    this.camera = camera;

    this.enabled = false;
    this.active = false;
    this.battery = 100;
    this.strength = 0; // Smooth 0 -> 1 flip-down transition
    this.flash = 0;
    this._baseState = null;
    this._irLight = null;
    this._flareWarnShown = false;
    this._fwd = new THREE.Vector3();

    this._buildDom();
  }

  _buildDom() {
    this.wrap = document.createElement('div');
    this.wrap.id = 'nvg-layer';
    this.wrap.innerHTML = `
      <div id="nvg-overlay" class="hidden">
        <div id="nvg-css-tint"></div>
        <div id="nvg-scanlines"></div>
        <svg class="nvg-svg-mask" viewBox="0 0 1000 562" preserveAspectRatio="xMidYMid slice">
          <defs>
            <mask id="nvg-holes">
              <rect width="1000" height="562" fill="white" />
              <circle cx="348" cy="281" r="248" fill="black" />
              <circle cx="652" cy="281" r="248" fill="black" />
            </mask>
            <radialGradient id="nvg-tube-vig" cx="50%" cy="50%" r="54%">
              <stop offset="68%" stop-color="rgba(0,0,0,0)" />
              <stop offset="94%" stop-color="rgba(8,36,16,0.42)" />
              <stop offset="100%" stop-color="rgba(0,0,0,0.88)" />
            </radialGradient>
          </defs>
          <rect width="1000" height="562" fill="rgba(2,6,3,0.92)" mask="url(#nvg-holes)" />
          <circle cx="348" cy="281" r="248" fill="url(#nvg-tube-vig)" stroke="rgba(120,255,155,0.22)" stroke-width="2.5" />
          <circle cx="652" cy="281" r="248" fill="url(#nvg-tube-vig)" stroke="rgba(120,255,155,0.22)" stroke-width="2.5" />
        </svg>
        <div id="nvg-flash"></div>
        <div id="nvg-hdg">HDG 000° N</div>
        <div id="nvg-gate-warn" class="hidden">AUTO-GATE · HIGH LIGHT</div>
      </div>
      <div id="nvg-hud" class="hidden">
        <div class="nvg-row">
          <span id="nvg-state-label">NVG <kbd>N</kbd></span>
          <span id="nvg-batt-pct">100%</span>
        </div>
        <div class="nvg-track"><div id="nvg-batt-fill"></div></div>
      </div>
    `;
    this.mountEl.appendChild(this.wrap);

    this.overlay = this.wrap.querySelector('#nvg-overlay');
    this.cssTint = this.wrap.querySelector('#nvg-css-tint');
    this.flashEl = this.wrap.querySelector('#nvg-flash');
    this.hdgEl = this.wrap.querySelector('#nvg-hdg');
    this.gateWarnEl = this.wrap.querySelector('#nvg-gate-warn');
    this.hudEl = this.wrap.querySelector('#nvg-hud');
    this.stateLabel = this.wrap.querySelector('#nvg-state-label');
    this.battPct = this.wrap.querySelector('#nvg-batt-pct');
    this.battFill = this.wrap.querySelector('#nvg-batt-fill');
  }

  _playToggleSfx(on) {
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

  _captureBaseline() {
    if (this._baseState) return;
    this._baseState = {
      exposure: this.engine.renderer.toneMappingExposure,
      hemiIntensity: this.atmosphere.hemiLight ? this.atmosphere.hemiLight.intensity : 0.68,
      sunIntensity: this.atmosphere.sunLight ? this.atmosphere.sunLight.intensity : 1.35,
      rimIntensity: this.atmosphere.rimLight ? this.atmosphere.rimLight.intensity : 0.48,
      fogDensity: this.atmosphere.scene.fog ? this.atmosphere.scene.fog.density : 0.0095,
    };
  }

  _ensureIrLight() {
    if (this._irLight) return;
    this._irLight = new THREE.PointLight(0x88ffaa, 0, 44, 1.35);
    this.engine.scene.add(this._irLight);
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    if (this.hudEl) this.hudEl.classList.toggle('hidden', !this.enabled);
    if (!this.enabled && this.active) {
      this.setActive(false, { silent: true });
    }
    if (this.enabled) this._captureBaseline();
  }

  setActive(flag, { silent = false } = {}) {
    const next = !!flag && this.enabled && (!flag || this.battery > 4);
    if (next === this.active) return;
    this._captureBaseline();
    this._ensureIrLight();
    this.active = next;
    this.flash = next ? 0.9 : 0.0;
    if (!silent) {
      this._playToggleSfx(next);
      this.hud?.showToast(next ? 'Night Vision ON — watch bright flares & battery' : 'Night Vision OFF', 1.7);
    }
    if (!next && this.engine) {
      this.engine.nvgStrength = 0;
    }
  }

  toggle() {
    if (!this.enabled) return;
    if (!this.active && this.battery <= 4) {
      this.hud?.showToast('NVG battery recharging…', 1.4);
      return;
    }
    this.setActive(!this.active);
  }

  _applySceneLighting(s, flareActive) {
    if (!this._baseState) return;
    const b = this._baseState;
    // Slight glare clamp when an illumination flare bursts overhead!
    const glareBoost = flareActive ? 0.28 : 0.0;
    this.engine.renderer.toneMappingExposure = b.exposure + s * (0.58 + glareBoost);
    if (this.atmosphere.hemiLight) {
      this.atmosphere.hemiLight.intensity = b.hemiIntensity + s * 0.4;
    }
    if (this.atmosphere.sunLight) {
      this.atmosphere.sunLight.intensity = b.sunIntensity + s * 0.6;
    }
    if (this.atmosphere.rimLight) {
      this.atmosphere.rimLight.intensity = b.rimIntensity + s * 0.55;
    }
    if (this.atmosphere.scene.fog) {
      this.atmosphere.scene.fog.density = b.fogDensity * (1.0 - s * 0.36);
    }
    if (this._irLight) {
      this._irLight.intensity = s * 3.8;
      if (this.camera) this._irLight.position.copy(this.camera.position);
    }
    if (this.engine) {
      this.engine.nvgStrength = s;
      this.engine.nvgGlare = flareActive ? s * 0.55 : 0.0;
    }
  }

  update(dt, { flareActive = false } = {}) {
    if (!this.enabled) return;

    if (this.input.consumeJustPressed('KeyN')) {
      this.toggle();
    }

    // Battery drains gently while ON, recharges cleanly when flipped OFF
    if (this.active) {
      this.battery = Math.max(0, this.battery - dt * 1.65);
      if (this.battery <= 0.1) {
        this.setActive(false, { silent: false });
        this.hud?.showToast('NVG battery depleted — recharging…', 2.2);
      }
    } else {
      this.battery = Math.min(100, this.battery + dt * 5.2);
    }

    const target = this.active ? 1 : 0;
    this.strength += (target - this.strength) * Math.min(1, dt * 10.5);
    if (Math.abs(target - this.strength) < 0.005) this.strength = target;

    this.flash = Math.max(0, this.flash - dt * 2.8);

    this._applySceneLighting(this.strength, flareActive);

    const showOverlay = this.strength > 0.02;
    this.overlay.classList.toggle('hidden', !showOverlay);
    if (showOverlay) {
      this.overlay.style.opacity = this.strength.toFixed(3);
      // On Low/Medium (no EffectComposer gradePass), turn on the CSS phosphor tint fallback!
      const useCssFallback = this.engine.quality !== 'high';
      this.cssTint.style.opacity = useCssFallback ? '1' : '0';
      this.flashEl.style.opacity = (this.flash * 0.65).toFixed(2);
      this.gateWarnEl.classList.toggle('hidden', !flareActive);

      if (this.camera) {
        this.camera.getWorldDirection(this._fwd);
        let deg = Math.round((Math.atan2(this._fwd.x, -this._fwd.z) * 180) / Math.PI);
        if (deg < 0) deg += 360;
        const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
        const card = dirs[Math.round(deg / 45) % 8];
        this.hdgEl.textContent = `HDG ${String(deg).padStart(3, '0')}° ${card}`;
      }
    }

    if (flareActive && this.active && !this._flareWarnShown) {
      this._flareWarnShown = true;
      this.hud?.showToast('Flare overhead — press [N] to flip off NVGs if glare blinds you!', 3.0);
    } else if (!flareActive) {
      this._flareWarnShown = false;
    }

    const pct = Math.round(this.battery);
    this.battPct.textContent = `${pct}%`;
    this.battFill.style.width = `${pct}%`;
    this.battFill.style.background = this.active
      ? (pct < 20 ? '#ff6b4a' : '#72ff98')
      : '#5c9874';
    this.hudEl.classList.toggle('is-on', this.active);
    this.stateLabel.innerHTML = this.active ? 'NVG ON <kbd>N</kbd>' : 'NVG <kbd>N</kbd>';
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
    this._flareWarnShown = false;
    this.setActive(false, { silent: true });
  }

  dispose() {
    if (this._baseState) {
      this._applySceneLighting(0, false);
    }
    if (this.engine) {
      this.engine.nvgStrength = 0;
      this.engine.nvgGlare = 0;
    }
    if (this._irLight?.parent) {
      this._irLight.parent.remove(this._irLight);
      this._irLight = null;
    }
    if (this.wrap?.parentNode) this.wrap.parentNode.removeChild(this.wrap);
    this._baseState = null;
  }
}
