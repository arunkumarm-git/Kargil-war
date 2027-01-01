/* Holding a position against several attacks with what is there (Chapter 6 and Extra 2).
   - Each attack is a list of enemies who come down to a point near the line and fight from there.
   - The boxes of supplies can be opened once ([E]). Nothing is brought up later.
   - Counts the quiet time between two attacks, and warns when the player wanders off. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, placeOnTerrain } from '../core/model-loader.js';

export class WaveDefenseFeature {
  constructor(mountEl, world, player, combat, input, hud, audio) {
    this.mountEl = mountEl;
    this.world = world;
    this.player = player;
    this.combat = combat;
    this.input = input;
    this.hud = hud;
    this.audio = audio;

    this.waves = [];
    this.crates = [];
    this.heightAt = () => 0;
    this.perimeter = null; // { x, z, radius }
    this.onWaveStart = null;
    this.onWaveClear = null;
    this.onAllWavesClear = null;
    this.onCrateUsed = null;

    this.enabled = false;
    this.waveIndex = -1; // -1 not started, 0..N-1 active/breather, N finished
    this.waveActive = false;
    this.allDone = false;
    this.breatherTimer = 0;
    this.breather = 10; // How long the quiet lasts
    this.activeEnemies = [];
    this._pendingSpawns = [];
    this._waveTotal = 0;
    this._crateObjs = [];
    this._time = 0;
    this._warnCooldown = 0;

    this._buildDom();
  }

  _buildDom() {
    this.el = document.createElement('div');
    this.el.id = 'wave-hud';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <div class="wave-row">
        <span id="wave-lbl">ATTACK 1 OF 3</span>
        <span id="wave-state">HOLD</span>
      </div>
      <div class="wave-bar"><div id="wave-fill"></div></div>
      <div class="wave-sub">
        <span id="wave-rem">ENEMY: 0</span>
        <span id="wave-crates">BOXES: 0</span>
      </div>
    `;
    this.mountEl.appendChild(this.el);
    this.lblEl = this.el.querySelector('#wave-lbl');
    this.stateEl = this.el.querySelector('#wave-state');
    this.fillEl = this.el.querySelector('#wave-fill');
    this.remEl = this.el.querySelector('#wave-rem');
    this.cratesEl = this.el.querySelector('#wave-crates');
  }

  configure({
    waves = [],
    crates = [],
    heightAt = () => 0,
    perimeter = null,
    onWaveStart = null,
    onWaveClear = null,
    onAllWavesClear = null,
    onCrateUsed = null,
    heldLabel = 'SADDLE HELD',
    perimeterHint = 'Stay with the others at the sandbags',
  }) {
    this.heldLabel = heldLabel;
    this.perimeterHint = perimeterHint;
    this.waves = waves;
    this.crates = crates.map((c, idx) => ({ ...c, id: c.id || `crate-${idx}`, used: false }));
    this.heightAt = heightAt;
    this.perimeter = perimeter;
    this.onWaveStart = onWaveStart;
    this.onWaveClear = onWaveClear;
    this.onAllWavesClear = onAllWavesClear;
    this.onCrateUsed = onCrateUsed;

    this._clearCrateMeshes();
    for (const c of this.crates) {
      const y = this.heightAt(c.x, c.z);
      const mesh = placeOnTerrain(createAsset('crate'), this.heightAt, c.x, c.z, c.ry || 0);
      this.world.add(mesh);

      const bandMat = new THREE.MeshBasicMaterial({
        color: c.medic ? 0xdc4a40 : c.frag ? 0xf59d38 : 0x7bc2e8,
        side: THREE.DoubleSide,
      });
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.95), bandMat);
      band.position.set(c.x, y + 0.56, c.z);
      this.world.add(band);

      const ring = new THREE.Mesh(
        KargilGraphics.markerGeometry(1.4).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(),
          color: c.medic ? 0xff6b62 : c.frag ? 0xffb84d : 0x85d3ff,
          transparent: true,
          opacity: 0.4,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ring.position.set(c.x, y + 0.12, c.z);
      this.world.add(ring);

      this._crateObjs.push({ id: c.id, mesh, band, ring });
    }
    this._refreshCrateVisuals();
  }

  _clearCrateMeshes() {
    for (const obj of this._crateObjs) {
      this.world.remove(obj.mesh, obj.band, obj.ring);
      obj.band.geometry.dispose();
      obj.band.material.dispose();
      obj.ring.geometry.dispose();
      obj.ring.material.dispose();
    }
    this._crateObjs = [];
  }

  _refreshCrateVisuals() {
    for (const c of this.crates) {
      const obj = this._crateObjs.find((o) => o.id === c.id);
      if (!obj) continue;
      obj.ring.visible = !c.used;
      obj.band.material.color.setHex(
        c.used ? 0x3b3834 : c.medic ? 0xdc4a40 : c.frag ? 0xf59d38 : 0x7bc2e8
      );
    }
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    this.el.classList.toggle('hidden', !this.enabled);
  }

  /* quiet: seconds before the first attack. */
  start(quiet = 0) {
    this.waveIndex = -1;
    this.waveActive = false;
    this.allDone = false;
    this.activeEnemies = [];
    this.setEnabled(true);
    this._rest(quiet);
    if (!quiet) this._launchNextWave();
  }

  _rest(seconds) {
    this.breatherTimer = this.breather = seconds;
  }

  _launchNextWave() {
    this.waveIndex += 1;
    if (this.waveIndex >= this.waves.length) {
      this.waveActive = false;
      this.allDone = true;
      this.lblEl.textContent = this.heldLabel;
      this.stateEl.textContent = 'CLEAR';
      this.fillEl.style.width = '100%';
      this.remEl.textContent = 'ENEMY: 0';
      if (this.onAllWavesClear) this.onAllWavesClear();
      return;
    }

    const w = this.waves[this.waveIndex];
    this.waveActive = true;
    this.activeEnemies = [];
    this._pendingSpawns = w.enemies.map((spec, idx) => ({
      spec,
      id: `w${this.waveIndex + 1}-e${idx + 1}`,
      delay: Math.max(0, spec.delay || 0),
    }));
    this._waveTotal = w.enemies.length;
    if (this.audio) this.audio.play('officerWhistle');

    // Spawn immediate (delay === 0) enemies right away; staggered squads crest the ridges shortly after
    this._flushPendingSpawns(0);
    if (this.onWaveStart) this.onWaveStart(this.waveIndex, w);
  }

  _spawnWaveEnemy(item) {
    const { spec, id } = item;
    const e = this.combat.spawnEnemy({
      id,
      role: spec.role || 'rifleman',
      x: spec.x,
      z: spec.z,
      range: spec.range || 120,
      alerted: false,
    });
    // Face downhill toward the player's defensive line
    e.mesh.rotation.y = Math.atan2(
      this.player.position.x - spec.x,
      this.player.position.z - spec.z
    );
    if (spec.approach) {
      // Hold off combat state switching until this attacker descends past the crest approach waypoint
      e._waveApproach = {
        x: spec.approach.x,
        z: spec.approach.z,
        speed: spec.speed || (spec.role === 'flanker' ? 5.6 : spec.role === 'gunner' ? 4.1 : 4.7),
      };
      e.state = 'waveAdvance';
      e.alerted = false;
    } else {
      e.alerted = true;
      e.state = 'seekCover';
      this.combat.blackboard.lastKnownPlayerPos = this.player.position.clone();
    }
    this.activeEnemies.push(e);
  }

  _flushPendingSpawns(dt) {
    for (let i = this._pendingSpawns.length - 1; i >= 0; i--) {
      const item = this._pendingSpawns[i];
      item.delay -= dt;
      if (item.delay <= 0) {
        this._pendingSpawns.splice(i, 1);
        this._spawnWaveEnemy(item);
      }
    }
  }

  _stepWaveApproaches(dt) {
    for (const e of this.activeEnemies) {
      if (!e.alive || !e._waveApproach) continue;
      // If the player fires at / damages them mid-descent, snap immediately into combat!
      if (e.alerted || e.hp < e.maxHp) {
        e._waveApproach = null;
        e.alerted = true;
        e.state = 'seekCover';
        this.combat.blackboard.lastKnownPlayerPos = this.player.position.clone();
        continue;
      }
      const ap = e._waveApproach;
      const dx = ap.x - e.mesh.position.x;
      const dz = ap.z - e.mesh.position.z;
      const d = Math.hypot(dx, dz);
      if (d <= 2.2) {
        e._waveApproach = null;
        e.alerted = true;
        e.state = 'seekCover';
        this.combat.blackboard.lastKnownPlayerPos = this.player.position.clone();
        continue;
      }
      this.combat.stepToward(e, ap.x, ap.z, ap.speed, dt);
      if (e.state !== 'waveAdvance') { // Held up by an obstacle: fight from there
        e._waveApproach = null;
        e.alerted = true;
        continue;
      }
      e.walkCycle = (e.walkCycle || 0) + dt * 1.25;
      e.mesh.userData.setPose?.('sprint', e.walkCycle, dt);
    }
  }

  remainingCrates() {
    return this.crates.filter((c) => !c.used).length;
  }

  _updateCrates() {
    let prompt = '';
    const px = this.player.position.x;
    const pz = this.player.position.z;
    for (const c of this.crates) {
      const obj = this._crateObjs.find((o) => o.id === c.id);
      if (obj && !c.used) {
        const pulse = 1 + Math.sin(this._time * 3.8 + c.x) * 0.06;
        obj.ring.scale.set(pulse, pulse, 1);
      }
      if (c.used) continue;
      if (Math.hypot(px - c.x, pz - c.z) <= 3.1) {
        prompt = `[E] Open the box: ${c.label || 'supplies'}`;
        if (this.input.consumeJustPressed('KeyE')) {
          c.used = true;
          this._refreshCrateVisuals();
          if (c.ammo) this.player.addAmmo(c.ammo);
          if (c.frag) this.player.grenades = Math.min(this.player.maxGrenades + 2, this.player.grenades + c.frag);
          if (c.smoke) this.player.smokeGrenades = Math.min(this.player.maxSmokeGrenades + 2, this.player.smokeGrenades + c.smoke);
          if (this.audio) this.audio.play('pickup');
          this.hud.showToast(`${c.label}. Boxes left: ${this.remainingCrates()}`, 2.8);
          if (this.onCrateUsed) this.onCrateUsed(c);
          prompt = '';
        }
        break;
      }
    }
    return prompt;
  }

  update(dt) {
    this._time += dt;
    if (!this.enabled) return '';

    const cratePrompt = this._updateCrates();
    this.cratesEl.textContent = `BOXES: ${this.remainingCrates()}`;

    if (this.allDone) return cratePrompt;

    // Gentle perimeter reminder if player drifts far off the saddle during active wave
    if (this.waveActive && this.perimeter) {
      this._warnCooldown = Math.max(0, this._warnCooldown - dt);
      const dist = Math.hypot(this.player.position.x - this.perimeter.x, this.player.position.z - this.perimeter.z);
      if (dist > this.perimeter.radius && this._warnCooldown <= 0) {
        this._warnCooldown = 4.5;
        this.hud.showToast(this.perimeterHint, 2.2);
      }
    }

    if (this.waveActive) {
      this._flushPendingSpawns(dt);
      this._stepWaveApproaches(dt);
      const aliveSpawned = this.activeEnemies.filter((e) => e.alive).length;
      const alive = aliveSpawned + this._pendingSpawns.length;
      const w = this.waves[this.waveIndex];
      this.lblEl.textContent = `ATTACK ${this.waveIndex + 1} OF ${this.waves.length}`;
      this.stateEl.textContent = w?.label || 'HOLD';
      this.remEl.textContent = `ENEMY: ${alive}`;
      const pct = this._waveTotal > 0 ? Math.max(0, Math.min(100, (alive / this._waveTotal) * 100)) : 0;
      this.fillEl.style.width = `${pct}%`;
      this.fillEl.style.background = '#e99a4d';

      if (alive === 0) {
        this.waveActive = false;
        const clearedIdx = this.waveIndex;
        if (clearedIdx >= this.waves.length - 1) {
          this.allDone = true;
          this.lblEl.textContent = this.heldLabel;
          this.stateEl.textContent = 'CLEAR';
          this.fillEl.style.width = '100%';
          this.remEl.textContent = 'ENEMY: 0';
          if (this.onWaveClear) this.onWaveClear(clearedIdx, true);
          if (this.onAllWavesClear) this.onAllWavesClear();
        } else {
          this._rest(w?.breather ?? 10);
          if (this.onWaveClear) this.onWaveClear(clearedIdx, false);
        }
      }
    } else if (this.breatherTimer > 0) {
      this.breatherTimer = Math.max(0, this.breatherTimer - dt);
      const sec = Math.ceil(this.breatherTimer);
      this.lblEl.textContent = `QUIET FOR ${sec}s`;
      this.stateEl.textContent = 'RELOAD';
      this.remEl.textContent = 'AMMUNITION BOXES [E]';
      this.fillEl.style.width = `${Math.min(100, (this.breatherTimer / this.breather) * 100)}%`;
      this.fillEl.style.background = '#87cc8d';
      if (this.breatherTimer <= 0) {
        this._launchNextWave();
      }
    }

    return cratePrompt;
  }

  getCheckpointData() {
    return {
      waveIndex: this.waveIndex,
      waveActive: this.waveActive,
      allDone: this.allDone,
      usedCrates: this.crates.filter((c) => c.used).map((c) => c.id),
    };
  }

  restoreCheckpointData(data) {
    if (!data) return;
    const usedSet = new Set(data.usedCrates || []);
    for (const c of this.crates) c.used = usedSet.has(c.id);
    this._refreshCrateVisuals();
    this.allDone = !!data.allDone;
    this.activeEnemies = [];
    this._pendingSpawns = [];
    this.waveActive = false;
    if (this.allDone) {
      this.breatherTimer = 0;
      this.waveIndex = this.waves.length;
      this.lblEl.textContent = this.heldLabel;
      this.stateEl.textContent = 'CLEAR';
      this.fillEl.style.width = '100%';
    } else {
      // If snapshot was saved right after clearing wave N (waveActive:false), advance to N+1;
      // if saved mid-wave or at start, replay that wave cleanly.
      const savedIdx = data.waveIndex ?? -1;
      this.waveIndex = data.waveActive ? Math.max(-1, savedIdx - 1) : savedIdx;
      this._rest(3.5);
    }
  }

  dispose() {
    this._clearCrateMeshes();
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
    this.activeEnemies = [];
    this._pendingSpawns = [];
  }
}
