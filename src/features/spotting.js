/* Chapter 1 Feature Module: Binoculars zoom, mil-dot overlay, rangefinder,
   and enemy-position spotting/marking with persistent diamond tags. */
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
    this.active = false; // Binoculars up
    this.targets = []; // { id, label, pos: Vector3, progress, spotted }
    this.lockTime = 1.05;
    this.onAllSpotted = null;
    this.allFired = false;

    this._proj = new THREE.Vector3();
    this._buildDom();
  }

  _buildDom() {
    this.wrap = document.createElement('div');
    this.wrap.id = 'spot-layer';
    this.wrap.innerHTML = `
      <div id="bino-overlay" class="hidden">
        <div class="bino-mask"></div>
        <div class="bino-reticle">
          <div class="bino-h"></div>
          <div class="bino-v"></div>
          <div class="bino-ring"></div>
          <div id="bino-lock-bar"><span id="bino-lock-fill"></span></div>
          <div id="bino-range">RNG ---m · 10×</div>
        </div>
        <div id="bino-hint">Hold crosshair on enemy position to mark · Press <kbd>B</kbd> to lower</div>
      </div>
      <div id="spot-markers"></div>
    `;
    this.mountEl.appendChild(this.wrap);
    this.overlay = this.wrap.querySelector('#bino-overlay');
    this.rangeEl = this.wrap.querySelector('#bino-range');
    this.lockBar = this.wrap.querySelector('#bino-lock-bar');
    this.lockFill = this.wrap.querySelector('#bino-lock-fill');
    this.markersEl = this.wrap.querySelector('#spot-markers');
  }

  setTargets(list, { onAllSpotted = null } = {}) {
    this.targets = list.map((t) => ({
      id: t.id,
      label: t.label,
      pos: t.pos.clone(),
      progress: 0,
      spotted: false,
    }));
    this.onAllSpotted = onAllSpotted;
    this.allFired = false;
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    if (!this.enabled) this.setActive(false);
  }

  setActive(flag) {
    this.active = !!flag && this.enabled;
    this.overlay.classList.toggle('hidden', !this.active);
    this.hud.setCrosshairVisible(!this.active);
    this.player.overrideFov = this.active ? 19 : null;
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
      spottedIds: this.targets.filter((t) => t.spotted).map((t) => t.id),
    };
  }

  restoreState(state) {
    if (!state) return;
    this.allFired = !!state.allFired;
    const set = new Set(state.spottedIds || []);
    for (const t of this.targets) {
      t.spotted = set.has(t.id);
      t.progress = t.spotted ? 1 : 0;
    }
  }

  update(dt) {
    if (this.enabled && this.input.consumeJustPressed('KeyB')) {
      this.setActive(!this.active);
      this.audio.play('uiClick');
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
        if (distPx < 95) {
          lockingTarget = t;
        }
      }

      if (inFront && (t.spotted || this.active)) {
        const distM = Math.round(this.camera.position.distanceTo(t.pos));
        if (t.spotted) {
          markerHtml += `<div class="spot-diamond is-locked" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px">
            <span class="spot-shape"></span>
            <span class="spot-label">${t.label} · ${distM}m</span>
          </div>`;
        } else if (this.active) {
          markerHtml += `<div class="spot-diamond is-unmarked" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px">
            <span class="spot-shape"></span>
          </div>`;
        }
      }
    }
    this.markersEl.innerHTML = markerHtml;

    if (this.active) {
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
          this.hud.showToast(`Marked: ${lockingTarget.label} (${this.spottedCount()}/${this.targets.length})`, 2.0);
          if (this.spottedCount() === this.targets.length && !this.allFired) {
            this.allFired = true;
            this.setActive(false);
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
    if (this.wrap && this.wrap.parentNode) {
      this.wrap.parentNode.removeChild(this.wrap);
    }
  }
}
