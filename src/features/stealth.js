/* Moving unseen at night (Chapter 3 and Extra 1).
   - A loudness bar driven by stance, loose gravel and gunshots.
   - Light: sweeping lamps, and parachute flares. Under a flare whoever moves is seen, whoever lies still is not.
   - Each man on watch sees and hears for himself (core/senses.js). Lying down hides Arjun from far off, not from
     close by. A man who is not sure yet goes to look, and one who finds a dead comrade raises the alarm.
   - The bar shows the man who has noticed most (HIDDEN / CAUTION / SPOTTED), with a callback once he is sure.
   - [E] close behind a man who has not noticed him: a kill nobody hears. */
import { THREE } from '../core/three-global.js';
import { HEARD_MOST, hearingRate, offFront, sightRate } from '../core/senses.js';

const CURIOUS = 0.35; // From here on he goes to look
const FORGETS = 0.1; // Per second, with nothing to see or hear
const BODY_SEEN = 9; // Metres at which a dead man is made out in the dark
const BEHIND = 1.2; // Radians off his front from which he can be taken silently

const _eye = new THREE.Vector3();
const _body = new THREE.Vector3();

export class StealthFeature {
  constructor(mountEl, player, input, hud, audio, combat) {
    this.combat = combat;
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
    this._bodies = new Set(); // Dead men who have been found
    this._lookForBodies = 0;
    this._warnAgain = 0;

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

  /* alertness: 1 for men on their guard, less for a tired one. */
  configure({ searchlights = [], screeZones = [], alertness = 1, onSpotted = null, onTakedown = null }) {
    this.alertness = alertness;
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
    this._bodies.clear();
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

  /* How far Arjun is from the way this man looks, 0 to PI. */
  _off(e) {
    const { x, z } = e.mesh.position;
    return offFront(e.mesh.rotation.y, this.player.position.x - x, this.player.position.z - z);
  }

  _notice(e, dt, { noise, lit, inSmoke }) {
    const p = this.player;
    const { x, z } = e.mesh.position;
    const away = Math.hypot(p.position.x - x, p.position.z - z);
    const seen = !e.canSee || inSmoke || p.dead ? 0 : sightRate({
      away,
      off: this._off(e),
      stance: p.prone ? 'prone' : p.crouching ? 'crouch' : 'stand',
      moving: Math.hypot(p.velocity.x, p.velocity.z) > 0.4,
      lit,
    });
    const heard = p.dead ? 0 : hearingRate({ away, noise });
    const sharp = this.combat.getDifficultyScale().senses * this.alertness;
    if (seen > 0) e.awareness = Math.min(1, e.awareness + seen * sharp * dt);
    if (heard > 0 && e.awareness < HEARD_MOST) e.awareness = Math.min(HEARD_MOST, e.awareness + heard * sharp * dt);
    if (!seen && !heard) e.awareness = Math.max(0, e.awareness - FORGETS * dt);

    if (e.bodyFound) { // He is on his way to a dead comrade, or bending over him
      e.bodyFound -= dt;
      if (e.bodyFound <= 0) e.awareness = 1;
      return;
    }
    if (e.awareness < CURIOUS || (!seen && !heard)) return;
    if (e.state !== 'search') {
      this.combat.goLook(e, p.position.x, p.position.z, { shout: seen ? 'WHO IS THERE?' : 'WHAT WAS THAT?' });
      if (this._t > this._warnAgain) {
        this._warnAgain = this._t + 14;
        this.hud.showToast(seen ? 'He has seen something. Get out of his sight' : 'He has heard you. Move away and keep still', 2.6);
      }
    } else if (e.search && Math.hypot(e.search.sx - p.position.x, e.search.sz - p.position.z) > 2) {
      const { wait, time } = e.search; // He follows what he notices, without stopping again each time
      this.combat.goLook(e, p.position.x, p.position.z);
      Object.assign(e.search, { wait, time });
    }
    if (e.search) Object.assign(e.search, { sx: p.position.x, sz: p.position.z });
  }

  /* A few times a second: does anybody see one of the dead? */
  _findBodies(dt, enemies) {
    this._lookForBodies -= dt;
    if (this._lookForBodies > 0) return;
    this._lookForBodies = 0.4;
    for (const dead of enemies) {
      if (dead.alive || !dead.mesh.visible || this._bodies.has(dead)) continue;
      const at = dead.mesh.position;
      for (const e of enemies) {
        if (!e.alive || e.bodyFound) continue;
        const { x, y, z } = e.mesh.position;
        const away = Math.hypot(at.x - x, at.z - z);
        if (away > BODY_SEEN || offFront(e.mesh.rotation.y, at.x - x, at.z - z) > 1) continue;
        if (!this.combat.hasLineOfSight(_eye.set(x, y + 1.45, z), _body.set(at.x, at.y + 0.4, at.z))) continue;
        this._bodies.add(dead);
        e.bodyFound = Math.max(3.5, 1.5 + away / 1.7);
        e.awareness = Math.max(e.awareness, 0.6);
        this.combat.goLook(e, at.x, at.z, { shout: 'GET UP! WHAT IS IT?' });
        this.hud.showToast('He has found the body. Stop him before he raises the alarm', 3);
        break;
      }
    }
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
    const lit = inLamp || inFlare;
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
        if (d < 2.65 && (!this.compromised || !e.alerted) && this._off(e) > BEHIND) {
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

    if (!this.compromised) {
      let most = 0;
      for (const e of enemies) {
        if (!e.alive) continue;
        if (!e.watch) this.combat.putOnWatch(e);
        this._notice(e, dt, { noise: effNoise, lit, inSmoke });
        most = Math.max(most, e.awareness);
      }
      this._findBodies(dt, enemies);
      this.awareness = most * 100;
      if (this.awareness > 30) this.player.heart.raise(0.15 + this.awareness * 0.007);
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
