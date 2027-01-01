/* Moving unseen at night (Chapter 3 and Extra 1).
   - A loudness bar driven by stance, loose gravel and gunshots.
   - Light: sweeping lamps, and parachute flares. Under a flare whoever moves is seen, whoever lies still is not.
   - How far the enemy has noticed Arjun (HIDDEN / CAUTION / SPOTTED), with a callback once they have.
   - [E] close behind a man who has not noticed him: a kill nobody hears. */
import { THREE } from '../core/three-global.js';

export class StealthFeature {
  constructor(mountEl, player, input, hud, audio) {
    this.mountEl = mountEl;
    this.player = player;
    this.input = input;
    this.hud = hud;
    this.audio = audio;

    this.enabled = false;
    this.compromised = false; // True once spotted / loud alarm triggered
    this.awareness = 0; // 0..100
    this.noiseDisplay = 0;
    this._noisePeak = 0;
    this._noiseHold = 0;
    this.inLight = false;
    this.flare = false; // A parachute flare is burning. The chapter sets it
    this.onScree = false;

    this.searchlights = []; // { mesh, coneOrigin, baseYaw, sweepAmp, sweepSpeed, range, halfAngle, active }
    this.screeZones = []; // { x, z, r }
    this.onSpotted = null;
    this.onTakedown = null; // (enemy) => void
    this._t = 0;

    this._buildDom();
  }

  _buildDom() {
    this.el = document.createElement('div');
    this.el.id = 'stealth-hud';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <div class="st-row">
        <span id="st-badge" class="st-badge is-hidden">HIDDEN</span>
        <span id="st-light" class="st-tag hidden">IN LIGHT</span>
        <span id="st-scree" class="st-tag hidden">GRAVEL</span>
      </div>
      <div class="alt-row"><span>NOISE LEVEL</span><span id="st-noise-pct">12%</span></div>
      <div class="alt-track"><div id="st-noise-fill"></div></div>
      <div class="alt-row" style="margin-top:4px"><span>DETECTION</span><span id="st-det-pct">0%</span></div>
      <div class="alt-track"><div id="st-det-fill"></div></div>
    `;
    this.mountEl.appendChild(this.el);
    this.badgeEl = this.el.querySelector('#st-badge');
    this.lightTag = this.el.querySelector('#st-light');
    this.screeTag = this.el.querySelector('#st-scree');
    this.noisePct = this.el.querySelector('#st-noise-pct');
    this.noiseFill = this.el.querySelector('#st-noise-fill');
    this.detPct = this.el.querySelector('#st-det-pct');
    this.detFill = this.el.querySelector('#st-det-fill');
  }

  configure({ searchlights = [], screeZones = [], onSpotted = null, onTakedown = null }) {
    this.searchlights = searchlights;
    this.screeZones = screeZones;
    this.onSpotted = onSpotted;
    this.onTakedown = onTakedown;
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    this.el.classList.toggle('hidden', !this.enabled);
  }

  addNoiseSpike(level = 0.95, holdSec = 1.25) {
    this._noisePeak = Math.max(this._noisePeak, Math.min(1.0, level));
    this._noiseHold = Math.max(this._noiseHold, holdSec);
  }

  reset() {
    this.compromised = false;
    this.awareness = 0;
    this.noiseDisplay = 0;
    this._noisePeak = 0;
    this._noiseHold = 0;
    this.inLight = false;
    this.flare = false;
    this.onScree = false;
  }

  _checkInSearchlight() {
    const px = this.player.position.x;
    const pz = this.player.position.z;
    for (const sl of this.searchlights) {
      if (!sl.active) continue;
      const dx = px - sl.origin.x;
      const dz = pz - sl.origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > sl.range || dist < 1.5) continue;
      const yawToP = Math.atan2(dx, dz);
      let diff = yawToP - sl.currentYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) <= sl.halfAngle) return true;
    }
    return false;
  }

  _checkOnScree() {
    const px = this.player.position.x;
    const pz = this.player.position.z;
    for (const z of this.screeZones) {
      if (Math.hypot(px - z.x, pz - z.z) <= z.r) return true;
    }
    return false;
  }

  /* Returns optional [E] prompt string when behind an unaware sentry for silent takedown! */
  update(dt, enemies = [], inSmoke = false) {
    this._t += dt;

    // Sweep active searchlight cones smoothly back and forth
    for (const sl of this.searchlights) {
      if (!sl.pivot) continue;
      sl.pivot.visible = sl.active;
      if (!sl.active) continue;
      sl.currentYaw = sl.baseYaw + Math.sin(this._t * sl.sweepSpeed + sl.phase) * sl.sweepAmp;
      sl.pivot.rotation.y = sl.currentYaw;
    }

    if (!this.enabled) return '';

    // Check crunchy loose-gravel patches (louder footsteps if standing/sprinting!)
    this.onScree = this._checkOnScree();
    const inLamp = !inSmoke && this._checkInSearchlight();
    const inFlare = this.flare && !inSmoke && enemies.some((e) => e.alive && e.canSee);
    this.inLight = inLamp || inFlare;

    // Real gunshot noise spikes! Firing a rifle rockets noise to 100% immediately!
    if (this.player.muzzleTimer > 0) {
      this.addNoiseSpike(1.0, 1.5);
    }
    if (this._noiseHold > 0) {
      this._noiseHold -= dt;
    } else {
      this._noisePeak = Math.max(0, this._noisePeak - dt * 0.65);
    }

    const baseNoise = this.player.noiseLevel || 0.08;
    const screeMult = this.onScree && !this.player.prone ? (this.player.crouching ? 1.3 : 1.75) : 1.0;
    const effNoise = Math.max(this._noisePeak, Math.min(1.0, baseNoise * screeMult));
    this.noiseDisplay += (effNoise - this.noiseDisplay) * Math.min(1, dt * (effNoise > this.noiseDisplay ? 18 : 6));

    // Check silent close-range takedown behind unaware enemy!
    let prompt = '';
    if (!this.player.carrying && !this.player.dead) {
      for (const e of enemies) {
        if (!e.alive) continue;
        const d = Math.hypot(
          this.player.position.x - e.mesh.position.x,
          this.player.position.z - e.mesh.position.z
        );
        if (d < 2.65 && (!this.compromised || !e.alerted)) {
          prompt = '[E] Take him silently, from behind';
          if (this.input.consumeJustPressed('KeyE')) {
            this.audio.play('takedown');
            e.alive = false;
            e.hp = 0;
            e.mesh.rotation.x = Math.PI * 0.48;
            e.mesh.position.y -= 0.1;
            this.player.addAmmo(12);
            this.hud.showToast('He is down, and nobody heard. +12 rounds', 2.2);
            if (this.onTakedown) this.onTakedown(e);
            return '';
          }
          break;
        }
      }
    }

    // Update enemy awareness meter while still in stealth!
    if (!this.compromised) {
      let delta = -16; // Smoothly cools off in shadow & silence
      if (inSmoke) {
        delta = -24;
      } else {
        if (inLamp) delta += this.player.prone ? 18 : this.player.crouching ? 32 : 58;
        if (inFlare) {
          const moving = Math.hypot(this.player.velocity.x, this.player.velocity.z) > 0.4;
          if (moving) delta += this.player.prone ? 26 : this.player.crouching ? 44 : 70;
          else delta += this.player.prone ? 2 : this.player.crouching ? 9 : 40;
        }
        if (effNoise > 0.65) delta += 52 * effNoise;
        else if (effNoise > 0.4 && !this.player.crouching && !this.player.prone) delta += 16;

        // Direct proximity to any alertable enemy within sight cone
        for (const e of enemies) {
          if (!e.alive) continue;
          const d = Math.hypot(
            this.player.position.x - e.mesh.position.x,
            this.player.position.z - e.mesh.position.z
          );
          if (d < 13 && !this.player.prone) {
            delta += (13 - d) * (this.player.crouching ? 2.1 : 4.2);
          }
        }
      }

      this.awareness = Math.max(0, Math.min(100, this.awareness + delta * dt));
      if (this.awareness >= 100) {
        this.compromised = true;
        this.audio.play('alertSting');
        if (this.onSpotted) this.onSpotted();
      }
    } else {
      this.awareness = 100;
    }

    const nPct = Math.round(this.noiseDisplay * 100);
    const dPct = Math.round(this.awareness);
    this.noisePct.textContent = `${nPct}%`;
    this.noiseFill.style.width = `${nPct}%`;
    this.noiseFill.style.background = nPct > 70 ? '#ff5a36' : nPct > 38 ? '#e6a84c' : '#7ec99b';

    this.detPct.textContent = `${dPct}%`;
    this.detFill.style.width = `${dPct}%`;
    this.detFill.style.background = this.compromised ? '#ff4433' : dPct > 45 ? '#f0a83c' : '#7fa8d8';

    this.lightTag.classList.toggle('hidden', !this.inLight);
    this.lightTag.textContent = inFlare ? 'FLARE: LIE STILL' : 'IN LIGHT';
    this.screeTag.classList.toggle('hidden', !this.onScree);

    if (this.compromised) {
      this.badgeEl.textContent = 'SPOTTED';
      this.badgeEl.className = 'st-badge is-spotted';
    } else if (dPct >= 28) {
      this.badgeEl.textContent = 'CAUTION';
      this.badgeEl.className = 'st-badge is-caution';
    } else {
      this.badgeEl.textContent = 'HIDDEN';
      this.badgeEl.className = 'st-badge is-hidden';
    }
    return prompt;
  }

  getState() {
    return { compromised: this.compromised, awareness: this.awareness };
  }

  restoreState(s) {
    if (!s) return;
    this.compromised = !!s.compromised;
    this.awareness = s.awareness || 0;
  }

  dispose() {
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}
