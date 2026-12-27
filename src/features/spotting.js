/* Upgraded Binoculars Spotting & Recon Feature:
   - True SVG double-lens cutout mask (crystal clear lenses, dark matte surround!)
   - Switches camera smoothly to Arjun's eye height & hides Arjun's mesh so his head NEVER blocks the view!
   - Non-overlapping top compass, exposure meter, and bottom hint. */
import { THREE } from '../core/three-global.js';

export class SpottingFeature {
  constructor(mountEl, camera, player, input, hud, audio) {
    this.mountEl = mountEl;
    this.camera = camera;
    this.player = player;
    this.input = input;
    this.hud = hud;
    this.audio = audio;

    this.enabled = false;
    this.active = false;
    this.targets = [];
    this.lockTime = 1.1;
    this.onAllSpotted = null;
    this.onExposed = null;
    this.allFired = false;
    this.exposure = 0;
    this.exposureEnabled = false;
    this.exposureRate = 11;

    this._proj = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._buildDom();
  }

  _buildDom() {
    this.wrap = document.createElement('div');
    this.wrap.id = 'spot-layer';
    this.wrap.innerHTML = `
      <div id="bino-overlay" class="hidden">
        <svg class="bino-svg-mask" viewBox="0 0 1000 562" preserveAspectRatio="xMidYMid slice">
          <defs>
            <mask id="bino-holes">
              <rect width="1000" height="562" fill="white" />
              <circle cx="388" cy="281" r="205" fill="black" />
              <circle cx="612" cy="281" r="205" fill="black" />
            </mask>
            <radialGradient id="bino-edge" cx="50%" cy="50%" r="55%">
              <stop offset="68%" stop-color="rgba(0,0,0,0)" />
              <stop offset="100%" stop-color="rgba(0,0,0,0.65)" />
            </radialGradient>
          </defs>
          <rect width="1000" height="562" fill="rgba(5,7,10,0.96)" mask="url(#bino-holes)" />
          <circle cx="388" cy="281" r="205" fill="url(#bino-edge)" stroke="rgba(180,210,175,0.22)" stroke-width="3" />
          <circle cx="612" cy="281" r="205" fill="url(#bino-edge)" stroke="rgba(180,210,175,0.22)" stroke-width="3" />
        </svg>
        <div id="bino-compass">HDG 000° N</div>
        <div class="bino-reticle">
          <div class="bino-h"></div>
          <div class="bino-v"></div>
          <div class="bino-ring"></div>
          <div id="bino-lock-bar" class="hidden"><span id="bino-lock-fill"></span></div>
          <div id="bino-range">RNG ---m · 10×</div>
        </div>
        <div id="bino-hint">Scan ridge for smoke, antenna &amp; glint · Toggle crouch (<kbd>C</kbd>) · Press <kbd>B</kbd> to lower</div>
      </div>
      <div id="exposure-hud" class="hidden">
        <div class="alt-row"><span>SPOTTED RISK</span><span id="exp-pct">0%</span></div>
        <div class="alt-track"><div id="exp-fill"></div></div>
      </div>
      <div id="spot-markers"></div>
    `;
    this.mountEl.appendChild(this.wrap);
    this.overlay = this.wrap.querySelector('#bino-overlay');
    this.compassEl = this.wrap.querySelector('#bino-compass');
    this.rangeEl = this.wrap.querySelector('#bino-range');
    this.lockBar = this.wrap.querySelector('#bino-lock-bar');
    this.lockFill = this.wrap.querySelector('#bino-lock-fill');
    this.markersEl = this.wrap.querySelector('#spot-markers');
    this.expHud = this.wrap.querySelector('#exposure-hud');
    this.expPct = this.wrap.querySelector('#exp-pct');
    this.expFill = this.wrap.querySelector('#exp-fill');
  }

  setTargets(list, { onAllSpotted = null, onExposed = null, exposureEnabled = true, exposureRate = 11 } = {}) {
    this.targets = list.map((t) => ({
      id: t.id,
      label: t.label,
      pos: t.pos.clone(),
      progress: 0,
      spotted: false,
    }));
    this.onAllSpotted = onAllSpotted;
    this.onExposed = onExposed;
    this.exposureEnabled = exposureEnabled;
    this.exposureRate = exposureRate;
    this.exposure = 0;
    this.allFired = false;
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    if (!this.enabled) {
      this.setActive(false);
      this.expHud.classList.add('hidden');
    }
  }

  setActive(flag) {
    this.active = !!flag && this.enabled;
    this.overlay.classList.toggle('hidden', !this.active);
    this.hud.setCrosshairVisible(!this.active);
    this.player.overrideFov = this.active ? 19 : null;
    this.player.overrideHideMesh = this.active;
    this.player.firstPersonEye = this.active; // Moves camera forward to Arjun's eye height!
    this.player.mesh.visible = !this.active;
    this.player.lookSensScale = this.active ? 0.34 : 1;
    this.player.canShoot = !this.active;
  }

  spottedCount() {
    let n = 0;
    for (const t of this.targets) if (t.spotted) n++;
    return n;
  }

  getState() {
    return {
      allFired: this.allFired,
      exposure: this.exposure,
      spottedIds: this.targets.filter((t) => t.spotted).map((t) => t.id),
    };
  }

  restoreState(state) {
    if (!state) return;
    this.allFired = !!state.allFired;
    this.exposure = state.exposure || 0;
    const set = new Set(state.spottedIds || []);
    for (const t of this.targets) {
      t.spotted = set.has(t.id);
      t.progress = t.spotted ? 1 : 0;
    }
  }

  _compassLabel() {
    this.camera.getWorldDirection(this._dir);
    let deg = Math.round((Math.atan2(this._dir.x, -this._dir.z) * 180) / Math.PI);
    if (deg < 0) deg += 360;
    const cardinals = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const c = cardinals[Math.round(deg / 45) % 8];
    return `HDG ${String(deg).padStart(3, '0')}° ${c}`;
  }

  update(dt, { isExposedZone = true } = {}) {
    if (this.enabled && this.input.consumeJustPressed('KeyB')) {
      this.setActive(!this.active);
      this.audio.play('uiClick');
    }

    if (this.enabled && this.exposureEnabled && !this.allFired) {
      this.expHud.classList.remove('hidden');
      const rate = isExposedZone
        ? this.player.prone
          ? this.active
            ? -6
            : -12
          : this.player.crouching
          ? this.active
            ? -2.5
            : -8
          : this.active
          ? this.exposureRate * 1.1
          : this.exposureRate * 0.65
        : -14;
      this.exposure = Math.max(0, Math.min(100, this.exposure + rate * dt));
      const pct = Math.round(this.exposure);
      this.expPct.textContent = `${pct}%`;
      this.expFill.style.width = `${pct}%`;
      this.expFill.style.background = pct > 70 ? '#e2563a' : pct > 35 ? '#e6a84c' : '#7fc97f';

      if (this.exposure >= 100 && !this.allFired) {
        this.allFired = true;
        this.setActive(false);
        this.expHud.classList.add('hidden');
        if (this.onExposed) this.onExposed();
        return;
      }
    } else {
      this.expHud.classList.add('hidden');
    }

    let lockingTarget = null;
    const w = window.innerWidth;
    const h = window.innerHeight;
    let markerHtml = '';

    for (const t of this.targets) {
      this._proj.copy(t.pos).project(this.camera);
      const inFront = this._proj.z >= -1 && this._proj.z <= 1;
      const sx = (this._proj.x * 0.5 + 0.5) * w;
      const sy = (-this._proj.y * 0.5 + 0.5) * h;

      if (this.active && inFront && !t.spotted) {
        const distPx = Math.hypot(sx - w * 0.5, sy - h * 0.5);
        if (distPx < 105) lockingTarget = t;
      }

      if (inFront && t.spotted) {
        const distM = Math.round(this.camera.position.distanceTo(t.pos));
        markerHtml += `<div class="spot-diamond is-locked" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px">
          <span class="spot-shape"></span>
          <span class="spot-label">${t.label} · ${distM}m</span>
        </div>`;
      }
    }
    this.markersEl.innerHTML = markerHtml;

    if (this.active) {
      this.compassEl.textContent = this._compassLabel();
      if (lockingTarget) {
        const distM = Math.round(this.camera.position.distanceTo(lockingTarget.pos));
        this.rangeEl.textContent = `RNG ${distM}m · LOCKING`;
        const prev = lockingTarget.progress;
        lockingTarget.progress = Math.min(1, lockingTarget.progress + dt / this.lockTime);
        if (Math.floor(prev * 4) !== Math.floor(lockingTarget.progress * 4)) {
          this.audio.play('spotTick');
        }
        this.lockBar.classList.remove('hidden');
        this.lockFill.style.width = `${lockingTarget.progress * 100}%`;

        if (lockingTarget.progress >= 1 && !lockingTarget.spotted) {
          lockingTarget.spotted = true;
          this.audio.play('spotLock');
          this.hud.showToast(
            `Located: ${lockingTarget.label} (${this.spottedCount()}/${this.targets.length})`,
            2.2
          );
          if (this.spottedCount() === this.targets.length && !this.allFired) {
            this.allFired = true;
            this.setActive(false);
            this.expHud.classList.add('hidden');
            if (this.onAllSpotted) this.onAllSpotted();
          }
        }
      } else {
        this.rangeEl.textContent = 'RNG ---m · 10×';
        this.lockBar.classList.add('hidden');
      }
    }
  }

  dispose() {
    this.setActive(false);
    if (this.wrap && this.wrap.parentNode) this.wrap.parentNode.removeChild(this.wrap);
  }
}
