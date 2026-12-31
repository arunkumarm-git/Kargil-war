/* Upgraded Binoculars Spotting & Recon Feature:
   - True SVG double-lens cutout mask (crystal clear lenses, dark matte surround!)
   - Switches camera smoothly to Arjun's eye height & hides Arjun's mesh so his head NEVER blocks the view!
   - Non-overlapping top compass, exposure meter, and bottom hint. */
import { THREE } from '../core/three-global.js';
import { say } from '../core/dom.js';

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
    this._chatterCooldown = 1.5;
    this._flashTimer = 0;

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
      <div id="bino-flash" class="hidden"></div>
      <div id="recon-cards"></div>
      <div id="spot-markers"></div>
    `;
    this.mountEl.appendChild(this.wrap);
    this.overlay = this.wrap.querySelector('#bino-overlay');
    this.compassEl = this.wrap.querySelector('#bino-compass');
    this.rangeEl = this.wrap.querySelector('#bino-range');
    this.lockBar = this.wrap.querySelector('#bino-lock-bar');
    this.lockFill = this.wrap.querySelector('#bino-lock-fill');
    this.markersEl = this.wrap.querySelector('#spot-markers');
    this.flashEl = this.wrap.querySelector('#bino-flash');
    this.reconCardsEl = this.wrap.querySelector('#recon-cards');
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
    this.markersEl.innerHTML = '';
    if (this.reconCardsEl) this.reconCardsEl.innerHTML = '';
  }

  _addMark() {
    const el = document.createElement('div');
    el.className = 'spot-diamond';
    el.innerHTML = '<span class="spot-shape"></span><span class="spot-label"></span>';
    return this.markersEl.appendChild(el);
  }

  _reconIconSvg(id) {
    if (id.includes('left')) return '<svg viewBox="0 0 28 20"><path d="M2 16 L8 11 L18 11 L24 16 Z" fill="#8f291c" opacity=".5"/><path d="M10 11 Q9 7 12 4 Q14 2 13 0" fill="none" stroke="#d8cfc0" stroke-width="1.8"/></svg>';
    if (id.includes('center')) return '<svg viewBox="0 0 28 20"><rect x="5" y="10" width="14" height="7" fill="#5e4934"/><line x1="21" y1="17" x2="21" y2="3" stroke="#e8c882" stroke-width="1.5"/><circle cx="21" cy="3" r="1.8" fill="#ff7340"/></svg>';
    if (id.includes('right')) return '<svg viewBox="0 0 28 20"><path d="M3 16 L11 12 L25 16 Z" fill="#6b5c43"/><path d="M15 7 L17 9 L19 7 L17 5 Z" fill="#fff4c4"/><line x1="17" y1="2" x2="17" y2="12" stroke="#ffe7a0" stroke-width="1"/></svg>';
    return '<svg viewBox="0 0 28 20"><polygon points="2,18 14,4 26,18" fill="#b8c4ce" opacity=".6"/><rect x="10" y="9" width="8" height="4" fill="#8f291c"/></svg>';
  }

  _addReconCard(t, distM) {
    if (!this.reconCardsEl) return;
    if (this.reconCardsEl.querySelector(`[data-rid="${t.id}"]`)) return;
    const dx = t.pos.x - this.player.position.x;
    const dz = t.pos.z - this.player.position.z;
    let brg = Math.round((Math.atan2(dx, -dz) * 180) / Math.PI);
    if (brg < 0) brg += 360;
    const card = document.createElement('div');
    card.className = 'recon-card';
    card.dataset.rid = t.id;
    card.innerHTML = `${this._reconIconSvg(t.id)}<div><strong>${t.label}</strong><span>BRG ${String(brg).padStart(3, '0')}° · ${distM}m</span></div>`;
    this.reconCardsEl.appendChild(card);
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
    if (this.reconCardsEl) this.reconCardsEl.innerHTML = '';
    for (const t of this.targets) {
      t.spotted = set.has(t.id);
      t.progress = t.spotted ? 1 : 0;
      if (t.spotted) this._addReconCard(t, Math.round(this.camera.position.distanceTo(t.pos)));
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

    for (const t of this.targets) {
      this._proj.copy(t.pos).project(this.camera);
      const inFront = this._proj.z >= -1 && this._proj.z <= 1;
      const sx = (this._proj.x * 0.5 + 0.5) * w;
      const sy = (-this._proj.y * 0.5 + 0.5) * h;

      if (this.active && inFront && !t.spotted) {
        const distPx = Math.hypot(sx - w * 0.5, sy - h * 0.5);
        if (distPx < 105) lockingTarget = t;
      }

      const shown = inFront && t.spotted;
      if (shown) {
        t.mark ||= this._addMark();
        t.mark.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
        say(t.mark.lastElementChild, `${t.label} · ${Math.round(this.camera.position.distanceTo(t.pos))} m`);
      }
      t.mark?.classList.toggle('hidden', !shown);
    }

    if (this._flashTimer > 0) {
      this._flashTimer -= dt;
      if (this._flashTimer <= 0 && this.flashEl) this.flashEl.classList.add('hidden');
    }

    if (this.active) {
      this.compassEl.textContent = this._compassLabel();

      // Subtle muffled radio chatter when binoculars focus near the enemy command bunker!
      this._chatterCooldown -= dt;
      const centerTarget = this.targets.find((tg) => tg.id.includes('center'));
      if (centerTarget && this._chatterCooldown <= 0) {
        this._proj.copy(centerTarget.pos).project(this.camera);
        if (this._proj.z >= -1 && this._proj.z <= 1) {
          const sx = (this._proj.x * 0.5 + 0.5) * w;
          const sy = (-this._proj.y * 0.5 + 0.5) * h;
          if (Math.hypot(sx - w * 0.5, sy - h * 0.5) < 110) {
            this.audio.play('bunkerChatter');
            this._chatterCooldown = 5.4;
          }
        }
      }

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
          this.audio.play('shutter');
          this.audio.play('spotLock');
          this._addReconCard(lockingTarget, distM);
          if (this.flashEl) {
            this.flashEl.classList.remove('hidden');
            this._flashTimer = 0.14;
          }
          this.hud.showToast(
            `Photo Logged: ${lockingTarget.label} (${this.spottedCount()}/${this.targets.length})`,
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
