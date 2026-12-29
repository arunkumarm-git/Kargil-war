/* Chapter lifecycle orchestrator: wires engine, physics, ballistics, tactical AI,
   cutscenes, player, checkpoints, HUD, and isolated chapter modules. */
import { THREE } from './three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { GameEngine } from './engine.js';
import { InputSystem } from './input.js';
import { AudioSystem } from './audio.js';
import { VoiceSystem } from './voice.js';
import { PhysicsSystem } from './physics.js';
import { BallisticsSystem } from './ballistics.js';
import { PlayerController } from './player.js';
import { setSoldierGround } from './soldier-rig.js';
import { CombatSystem } from './combat.js';
import { SquadAISystem } from './squad-ai.js';
import { NavGrid } from './nav.js';
import { CompassBar } from './compass.js';
import { DecalSystem } from './decals.js';
import { OcclusionCuller } from './culling.js';
import { StatsTracker } from './stats.js';
import { CutscenePlayer } from './cutscene.js';
import { RollOfHonourOverlay } from '../features/roll-of-honour.js';
import { CheckpointSystem, loadProgress, saveProgress } from './checkpoints.js';
import { HudSystem } from './hud.js';
import { SettingsPanel } from './settings.js';
import { createAsset, createSoldier, preloadRuntimeModels, placeOnTerrain } from './model-loader.js';
import { CHAPTER_REGISTRY } from '../chapters/registry.js';

export class ChapterManager {
  constructor(canvasHost, hudRoot) {
    this.progress = loadProgress();
    this.engine = new GameEngine(canvasHost);
    this.engine.applyQuality(this.progress.quality);

    this.input = new InputSystem(this.engine.renderer.domElement);
    this.audio = new AudioSystem();
    this.voice = new VoiceSystem(this.audio);
    this.audio.setMuted(this.progress.muted);
    this.voice.setMuted(this.progress.muted);
    this.input.onAnyGesture = () => {
      this.audio.unlock();
      this.voice.unlock();
    };
    this._onGlobalGesture = () => {
      this.audio.unlock();
      this.voice.unlock();
    };
    window.addEventListener('pointerdown', this._onGlobalGesture, { passive: true });
    window.addEventListener('keydown', this._onGlobalGesture, { passive: true });
    this.audio.unlock();

    this.physics = new PhysicsSystem(this.engine.worldGroup, this.audio);
    this.physics.setQuality(this.engine.quality);
    this.ballistics = new BallisticsSystem(this.engine.worldGroup, this.audio, this.physics);

    this.player = new PlayerController(this.engine.scene, this.engine.camera, this.input, this.audio);
    this.combat = new CombatSystem(this.engine.worldGroup, this.audio, this.physics, this.ballistics);
    this.combat.setDifficulty(this.progress.difficulty);
    this.squad = new SquadAISystem(this.engine.worldGroup, this.audio, this.ballistics);
    this.nav = new NavGrid();
    this.combat.nav = this.squad.nav = this.nav;
    this.decals = new DecalSystem(this.engine.worldGroup);
    this.decals.setQuality(this.engine.quality);
    this.occluder = new OcclusionCuller();
    this._menuTarget = new THREE.Vector3();
    this.stats = new StatsTracker();
    this.checkpoints = new CheckpointSystem(this.engine.worldGroup, this.audio);

    this.hud = new HudSystem(hudRoot, {
      onSelectChapter: (id) => this.startChapter(id),
      onCycleQuality: () => this.cycleQuality(),
      onToggleMute: () => this.toggleMute(),
      onToggleFullscreen: () => this.toggleFullscreen(),
      onToggleDifficulty: () => this.toggleDifficulty(),
      onOpenSettings: () => this.settingsPanel.open(),
      onOpenCredits: () => {
        this.audio.unlock();
        this.honourOverlay.open();
      },
      onSpeak: (speaker, text) => this.voice.speak(speaker, text),
      onStopVoice: () => this.voice.stop(),
      isSpeaking: () => this.voice.isSpeaking(),
      onPause: () => this.pause(),
      onResume: () => this.resume(),
      onRestartCheckpoint: () => this.restartCheckpoint(),
      onRestartChapter: () => this.restartChapter(),
      onOpenMenu: () => this.openMenu(),
      onNextChapter: () => this.startNextPlayable(),
    });

    this.combat.attachTagsContainer(this.hud.getAiTagsContainer());
    this.compass = new CompassBar(hudRoot);
    this.compass.setVisible(false);
    this.honourOverlay = new RollOfHonourOverlay(hudRoot, this.audio);
    this.player.lookSettings = this.progress.settings;
    this.audio.setVolumes(this.progress.settings);
    this.settingsPanel = new SettingsPanel(hudRoot, this.progress.settings, (s) => {
      this.audio.setVolumes(s);
      saveProgress(this.progress);
    });
    this.cutscene = new CutscenePlayer(this.engine.camera, this.hud, this.player, this.input);
    const origPlay = this.cutscene.play.bind(this.cutscene);
    this.cutscene.play = (shots, opts = {}) =>
      origPlay(shots, { ...opts, isSpeakingFn: () => this.voice.isSpeaking() });

    this.hud.setQualityLabel(this.engine.quality);
    this.hud.setMuteLabel(this.audio.muted);
    this.hud.setDifficultyLabel(this.progress.difficulty);

    // Wire combat <-> physics <-> player <-> compass <-> decals <-> stats callbacks
    this.player.onShot = (origin, dir, muzzlePos, weapon) => {
      this.stats.shotsFired += 1;
      return this.combat.handlePlayerShot(origin, dir, muzzlePos, weapon);
    };
    // Boots leave prints in snow and loose ground, not on rock, tarmac or planks
    this.player.onFootstep = this.squad.onFootstep = (x, z, yaw, isLeft) => {
      if (['snow', 'gravel'].includes(this.audio.surfaceAt?.(x, z))) this.decals.stampFootprint(x, z, yaw, isLeft);
    };
    this.audio.isBlocked = (pos) => {
      const cam = this.engine.camera.position;
      for (let t = 0.2; t < 0.95; t += 0.15) {
        const ground = this.player.heightAt(cam.x + (pos.x - cam.x) * t, cam.z + (pos.z - cam.z) * t);
        if (ground > cam.y + (pos.y - cam.y) * t + 0.6) return true;
      }
      return false;
    };
    this.squad.onAutoSmoke = ({ origin, velocity, fuse, kind }) => {
      this.physics.spawnGrenade({ origin, velocity, fuse, owner: 'friendly', kind });
    };
    this.player.onShellEject = (pos, rightDir) => this.physics.spawnShellCasing(pos, rightDir);
    this.player.onGrenadeThrow = ({ origin, velocity, fuse, kind = 'frag' }) => {
      this.physics.spawnGrenade({ origin, velocity, fuse, owner: 'player', kind });
      if (kind === 'frag') {
        this.stats.fragsUsed += 1;
        this.combat.alertInRadius(origin, 26, this.player.position);
      } else {
        this.stats.smokeUsed += 1;
        this.hud.showToast('Smoke deployed — breaks enemy line of sight!', 2.0);
      }
    };
    this.combat.onHitStats = ({ isHead, killed }) => {
      this.stats.shotsHit += 1;
      if (isHead) this.stats.headshots += 1;
      if (killed) this.stats.kills += 1;
    };
    this.combat.onCrater = (x, z, scale = 1.0) => {
      this.decals.stampCrater(x, z, scale);
    };
    this.player.onDamageTaken = (attackerPos) => {
      if (!attackerPos) return;
      const fwd = new THREE.Vector3();
      this.engine.camera.getWorldDirection(fwd);
      const camYaw = Math.atan2(fwd.x, -fwd.z);
      const atkYaw = Math.atan2(attackerPos.x - this.player.position.x, -(attackerPos.z - this.player.position.z));
      const relDeg = ((atkYaw - camYaw) * 180) / Math.PI;
      this.hud.triggerHitArc(relDeg);
    };
    this.combat.onEnemyShot = (pos) => {
      if (this.compass) this.compass.addGunshotBlip(pos.x, pos.z);
    };
    this.player.onDeath = () => {
      this.cutscene.stop(false);
      this.mode = 'death';
      this.input.setEnabled(false);
      this.input.exitPointerLock();
      this.hud.showScreen('death');
    };

    this.combat.onReinforcementEvent = (type, info) => {
      if (type === 'calling') {
        this.hud.showToast('Enemy Radio Caller requesting backup — stop him!', 3.2);
        this.hud.queueSubtitle('Havildar Thapa', 'Radio man! Drop him before the flare brings reinforcements!', 3.2);
      } else if (type === 'cancelled') {
        this.stats.reinforcementsCancelled += 1;
        this.hud.showToast('Reinforcement call cancelled!', 2.4);
      } else if (type === 'arrived') {
        this.hud.showToast(`Enemy reinforcements arriving (${info.count})!`, 3.0);
        this.hud.queueSubtitle('Havildar Thapa', 'Backup on the ridge! Use cover and grenades!', 3.2);
      }
    };

    this.engine.renderer.domElement.addEventListener('click', () => {
      if (this.mode === 'playing' && !this.cutscene.active) this.input.requestPointerLock();
    });

    this.mode = 'menu';
    this.activeMeta = null;
    this.activeChapter = null;
    this.menuBackdrop = null;
    this.menuAngle = 0.25;
    this.lastTime = performance.now();
    this.loading = false;

    this.modelsReady = false;
    preloadRuntimeModels().then(() => {
      this.modelsReady = true;
      this.player.rebuildMesh();
      if (this.mode === 'menu') this._buildMenuBackdrop();
    });
    this.openMenu();
    this.engine.renderer.setAnimationLoop(() => this._tick());
  }

  _buildMenuBackdrop() {
    this._clearAll();
    this.player.setVisible(false);

    const land = KargilGraphics.terrain(150, 28, 120, {
      snowLine: 13,
      usePbr: this.engine.quality !== 'low',
    });
    this.engine.worldGroup.add(land);
    const H = land.userData.heightAt;
    const Z = 16;

    this.engine.atmosphere.apply('goldenHour', { heightAt: H, quality: this.engine.quality, fogBaseY: 0.0 });
    this.audio.setWind(0.03, 280);

    const grassN = this.engine.quality === 'low' ? 400 : 1400;
    this.engine.worldGroup.add(KargilGraphics.grass(H, grassN, 85, 8));
    this.engine.worldGroup.add(KargilGraphics.junipers(H, 32, 95, 7));
    this.engine.worldGroup.add(KargilGraphics.horizonPeaks(290, 125));
    this.engine.worldGroup.add(KargilGraphics.screeRocks(H, this.engine.quality === 'low' ? 120 : 280, 95));

    const flag = placeOnTerrain(createAsset('flag'), H, 4.2, Z - 2);
    this.engine.worldGroup.add(flag);
    this.engine.worldGroup.add(placeOnTerrain(createAsset('bunker'), H, 7.2, Z - 6.5, -0.4));
    this.engine.worldGroup.add(placeOnTerrain(createAsset('truck'), H, -7.5, Z - 2, 2.5));
    this.engine.worldGroup.add(placeOnTerrain(createAsset('tent'), H, -4.8, Z + 4.5, 1.0));

    ['arjun', 'thapa', 'rao', 'joseph', 'imran'].forEach((name, idx) => {
      const s = placeOnTerrain(createSoldier(name, idx === 1 ? 'slr' : 'insas'), H, (idx - 2) * 1.25, Z + Math.abs(idx - 2) * 0.6, Math.PI);
      s.userData.setPose(idx === 1 ? 'aim' : 'idle', idx * 0.7, 0.1);
      this.engine.worldGroup.add(s);
    });

    this.menuBackdrop = { H, Z, flag };
  }

  _clearAll() {
    this.cutscene.stop(false);
    if (this.activeChapter && typeof this.activeChapter.dispose === 'function') {
      try {
        this.activeChapter.dispose(this._createContext());
      } catch (err) {
        console.error('Chapter dispose error:', err);
      }
    }
    this.activeChapter = null;
    this.menuBackdrop = null;
    this.squad.clear();
    this.nav.clear();
    this.audio.surfaceAt = this.ballistics.surfaceAt = null;
    this.decals.clear();
    this.occluder.clear();
    this.compass.clear();
    this.compass.setVisible(false);
    this.physics.clear();
    this.combat.clear();
    this.checkpoints.clear();
    this.engine.clearWorld();
    this.hud.clearFeatureContainer();
    this.hud.clearSubtitles();
    this.hud.setPrompt('');
    this.hud.setCrosshairVisible(true);
    this.hud.setPeacefulMode(false);
    this.player.overrideHideMesh = false;
    this.player.canShoot = true;
    setSoldierGround(null);
  }

  _createContext() {
    return {
      engine: this.engine,
      scene: this.engine.scene,
      world: this.engine.worldGroup,
      camera: this.engine.camera,
      atmosphere: this.engine.atmosphere,
      input: this.input,
      audio: this.audio,
      physics: this.physics,
      ballistics: this.ballistics,
      player: this.player,
      combat: this.combat,
      squad: this.squad,
      decals: this.decals,
      stats: this.stats,
      compass: this.compass,
      cutscene: this.cutscene,
      checkpoints: this.checkpoints,
      hud: this.hud,
      featureHud: this.hud.getFeatureContainer(),
      quality: this.engine.quality,
      completeChapter: (endingLine, historicalNote = '') => this.completeChapter(endingLine, historicalNote),
      markChapterCompleted: (id) => this.markChapterCompleted(id),
      openMenu: () => this.openMenu(),
      restartChapter: () => this.restartChapter(),
      difficulty: this.progress.difficulty,
    };
  }

  openMenu() {
    this.audio.play('uiClick');
    this.mode = 'menu';
    this.activeMeta = null;
    this.input.setEnabled(false);
    this.input.exitPointerLock();
    this.audio.setMenuMusic(true);
    this._buildMenuBackdrop();
    this.hud.renderChapterGrid(CHAPTER_REGISTRY, this.progress);
    this.hud.showScreen('menu');
  }

  toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }

  async startChapter(id) {
    if (this.loading) return;
    const meta = CHAPTER_REGISTRY.find((c) => c.id === id);
    if (!meta || !meta.playable || !meta.loader) return;

    this.loading = true;
    this.honourOverlay?.close();
    this.audio.unlock();
    this.audio.setMenuMusic(false);
    this.audio.play('uiClick');
    // Launch straight into fullscreen while still inside the user's click gesture!
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }

    try {
      await preloadRuntimeModels();
      if (!this.player.mesh.userData.isRiggedGlb) this.player.rebuildMesh();
      const mod = await meta.loader();
      const chapter = mod.default || mod.chapter;
      this._clearAll();
      this.activeMeta = meta;
      this.activeChapter = chapter;

      this.player.setVisible(true);
      this.stats.reset();
      this.audio.setWind(chapter.windLevel ?? 0.04, chapter.windFreq ?? 320);

      chapter.init(this._createContext());
      this.decals.configure({ heightAt: this.player.heightAt });
      this.nav.build(this.player);
      const land = this.engine.worldGroup.children.find((c) => c.userData.surfaceAt);
      this.audio.surfaceAt = this.ballistics.surfaceAt = (x, z) =>
        chapter.surfaceAt?.(x, z) || land?.userData.surfaceAt(x, z) || 'gravel';
      // Pull camera.far tightly to fog extinction ceiling (zero quality loss, saves vertex/depth work!)
      const fogDensity = this.engine.scene.fog?.density ?? 0.0052;
      this.engine.syncFarPlaneToFog(fogDensity);
      const maxFogDist = Math.min(480, -Math.log(0.006) / Math.max(0.0005, fogDensity * 0.24));
      this.occluder.configure(this.player.heightAt, maxFogDist);
      // Register static world children (terrain chunks, boulders, bunkers, scree groups) for ridge occlusion
      for (const child of this.engine.worldGroup.children) {
        if (child.name === 'chunked-terrain' && child.userData?.chunks) {
          for (const chunk of child.userData.chunks) {
            this.occluder.registerObject(chunk, { marginTop: 2.2, isChunk: true, cullByFog: false });
          }
        } else if (child.isGroup && child.children.length > 0 && child.children[0].isInstancedMesh) {
          // Scree / sandbag / prop groups (skip sky/horizon groups by radius guard inside culler)
          if (child.children.length <= 12) this.occluder.registerObject(child, { marginTop: 1.0, cullByFog: true });
        }
      }
      // Pre-compile all active scene shaders to avoid first-shot/explosion stutter!
      this.engine.warmup();
      this.hud.setPeacefulMode(!!chapter.isPeaceful);

      this.mode = 'playing';
      this.input.setEnabled(true);
      this.hud.showScreen('playing');
      if (this.cutscene.active) {
        this.hud.setCutsceneMode(true);
      } else {
        this.hud.showIntro(meta.label, meta.title, meta.date);
        this.input.requestPointerLock();
      }
    } catch (err) {
      console.error('Failed to start chapter:', err);
      this.hud.showToast('Failed to load chapter. Check console.', 4);
      this.openMenu();
    } finally {
      this.loading = false;
    }
  }

  restartChapter() {
    if (!this.activeMeta) return;
    this.startChapter(this.activeMeta.id);
  }

  restartCheckpoint() {
    if (!this.activeChapter) return;
    this.audio.play('uiClick');
    this.cutscene.stop(false);
    const restored = this.checkpoints.restore(this.player, this.combat, (data) => {
      if (this.activeChapter.restoreCheckpointData) {
        this.activeChapter.restoreCheckpointData(data);
      }
    });
    if (!restored) {
      this.restartChapter();
      return;
    }
    if (this.checkpoints.activeSnapshot?.player?.grenades !== undefined) {
      this.player.grenades = Math.max(2, this.checkpoints.activeSnapshot.player.grenades);
    }
    this.squad.resetAutoSmoke();
    this.decals.clear();
    this.mode = 'playing';
    this.input.setEnabled(true);
    this.hud.showScreen('playing');
    this.hud.showToast('Checkpoint restored', 1.8);
    this.input.requestPointerLock();
  }

  pause() {
    if (this.mode !== 'playing') return;
    this.voice.stop();
    this.mode = 'pause';
    this.input.setEnabled(false);
    this.input.exitPointerLock();
    const title = this.activeMeta ? `${this.activeMeta.label}: ${this.activeMeta.title}` : 'Paused';
    this.hud.showPause(title);
  }

  resume() {
    if (this.mode !== 'pause') return;
    this.audio.play('uiClick');
    this.mode = 'playing';
    this.input.setEnabled(true);
    this.hud.showScreen('playing');
    if (this.cutscene.active) this.hud.setCutsceneMode(true);
    else this.input.requestPointerLock();
  }

  markChapterCompleted(id) {
    if (!id) return;
    if (!this.progress.completed.includes(id)) {
      this.progress.completed.push(id);
      saveProgress(this.progress);
    }
  }

  completeChapter(endingLine, historicalNote = '') {
    if (this.mode === 'complete') return;
    this.cutscene.stop(false);
    this.mode = 'complete';
    this.input.setEnabled(false);
    this.input.exitPointerLock();
    if (this.activeMeta && !this.progress.completed.includes(this.activeMeta.id)) {
      this.progress.completed.push(this.activeMeta.id);
      saveProgress(this.progress);
    }
    this.audio.play('checkpoint');
    const hasNext = !!this._findNextPlayable();
    const title = this.activeMeta ? `${this.activeMeta.label}: ${this.activeMeta.title}` : 'Complete';
    this.hud.showComplete(
      title,
      endingLine,
      hasNext,
      historicalNote || this.activeChapter?.historicalNote || '',
      this.stats.toSummary()
    );
  }

  _findNextPlayable() {
    if (!this.activeMeta) return null;
    const idx = CHAPTER_REGISTRY.findIndex((c) => c.id === this.activeMeta.id);
    for (let i = idx + 1; i < CHAPTER_REGISTRY.length; i++) {
      if (CHAPTER_REGISTRY[i].playable) return CHAPTER_REGISTRY[i];
    }
    return null;
  }

  startNextPlayable() {
    const next = this._findNextPlayable();
    if (next) this.startChapter(next.id);
    else this.openMenu();
  }

  cycleQuality() {
    const tier = this.engine.cycleQuality();
    this.physics.setQuality(tier);
    this.decals.setQuality(tier);
    this.progress.quality = tier;
    saveProgress(this.progress);
    this.hud.setQualityLabel(tier);

    const heightAt = this.menuBackdrop ? this.menuBackdrop.H : this.player.heightAt || (() => 0);
    const preset = this.activeChapter?.atmosphere || 'sunset';
    this.engine.atmosphere.apply(preset, {
      heightAt,
      quality: tier,
      fogDensityOverride: this.activeChapter?.fogDensityOverride ?? null,
    });
    this.hud.showToast(`Graphics: ${tier.toUpperCase()}`, 1.5);
  }

  toggleDifficulty() {
    this.progress.difficulty = this.progress.difficulty === 'kargil' ? 'standard' : 'kargil';
    saveProgress(this.progress);
    this.combat.setDifficulty(this.progress.difficulty);
    this.hud.setDifficultyLabel(this.progress.difficulty);
    this.audio.play('uiClick');
  }

  toggleMute() {
    const muted = this.audio.toggleMute();
    this.voice.setMuted(muted);
    this.progress.muted = muted;
    saveProgress(this.progress);
    this.hud.setMuteLabel(muted);
  }

  _tick() {
    const now = performance.now();
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    // While aiming, Q leans left instead
    if (!(this.mode === 'playing' && this.input.isAiming()) && this.input.consumeGlobalJustPressed('KeyQ')) this.cycleQuality();
    if (this.input.consumeGlobalJustPressed('KeyM')) this.toggleMute();
    if (this.input.consumeGlobalJustPressed('KeyF')) this.toggleFullscreen();
    if (
      this.input.consumeGlobalJustPressed('Escape') ||
      this.input.consumeGlobalJustPressed('KeyP')
    ) {
      if (this.settingsPanel.isOpen) this.settingsPanel.close();
      else if (this.honourOverlay?.isOpen) this.honourOverlay.close();
      else if (this.activeChapter?.notebook?.honour?.isOpen) this.activeChapter.notebook.honour.close();
      else if (this.mode === 'playing' && !this.activeChapter?.memorialDone) this.pause();
      else if (this.mode === 'pause') this.resume();
    }

    if (this.mode === 'pause') {
      // Freeze shadow-map redraws while paused (zero idle GPU waste on laptop iGPUs!)
      this.engine.renderer.shadowMap.autoUpdate = false;
    } else if (!this.engine.renderer.shadowMap.autoUpdate && this.engine.quality !== 'low') {
      this.engine.renderer.shadowMap.autoUpdate = true;
    }

    if (this.mode === 'menu' && this.menuBackdrop) {
      document.body.classList.remove('aim-active');
      this.menuAngle += dt * 0.08;
      const { H, Z, flag } = this.menuBackdrop;
      flag.userData.wave(now / 1000 * (0.9 + this.engine.atmosphere.currentGust * 0.7));
      const cy = H(0, Z) + 1.9;
      const dist = 13.5;
      const camX = Math.sin(this.menuAngle) * dist;
      const camZ = Z + Math.cos(this.menuAngle) * dist;
      const camY = Math.max(cy + 3.2, H(camX, camZ) + 1.6);
      this.engine.camera.position.set(camX, camY, camZ);
      this.engine.camera.lookAt(0, cy + 0.5, Z);
      this.engine.atmosphere.followTarget(this._menuTarget.set(0, cy, Z));
    } else if (this.mode === 'playing' && this.activeChapter) {
      const peaceful = !!this.activeChapter.isPeaceful;
      document.body.classList.toggle('aim-active', !this.cutscene.active && !peaceful);
      this.ballistics.windX = this.engine.atmosphere.currentWindX * 0.14;
      if (!peaceful) this.physics.step(dt);
      this.nav.update(dt);

      if (this.cutscene.active) {
        this.compass.setVisible(false);
        this.cutscene.update(dt);
        if (!peaceful) this.combat.updateEffectsOnly(dt);
        this.hud.update(dt, this.player, this.engine.fps, false);
        this.engine.atmosphere.followTarget(this.engine.camera.position);
        this.activeChapter.update(dt, this._createContext());
      } else if (peaceful) {
        this.compass.setVisible(false);
        this.hud.setCrosshairVisible(false);
        this.player.canShoot = false;
        if (!this.activeChapter.lockPlayer) this.player.update(dt);
        this.engine.atmosphere.followTarget(this.player.position);
        this.activeChapter.update(dt, this._createContext());
        this.hud.update(dt, this.player, this.engine.fps, false);
      } else {
        this.compass.setVisible(!this.player.firstPersonEye);
        this.stats.tick(dt);
        this.player.update(dt);
        this.engine.atmosphere.followTarget(this.player.position);
        this.physics.updatePickups(this.player, (drop) => {
          this.player.addAmmo(drop.ammo);
          if (drop.grenade) this.player.grenades += drop.grenade;
          if (drop.smoke) this.player.smokeGrenades += drop.smoke;
          const extras = [
            drop.grenade ? `+${drop.grenade} Frag` : '',
            drop.smoke ? `+${drop.smoke} Smoke` : '',
          ].filter(Boolean).join(' ');
          this.hud.showToast(`Picked up +${drop.ammo} ammo ${extras}`, 1.9);
        });
        this.combat.update(dt, this.player, this.engine.camera, {
          allowEnemyFire: this.activeChapter.allowEnemyFire !== false,
        });
        this.squad.update(dt, this.player, this.combat, this.hud, {
          engaged: this.activeChapter.allowEnemyFire !== false,
          physics: this.physics,
        });
        this.compass.update(dt, this.engine.camera, this.player, this.combat.enemies, this.squad.allies);
        this.checkpoints.update(dt, this.player, this.combat, {
          getChapterData: () =>
            this.activeChapter.getCheckpointData ? this.activeChapter.getCheckpointData() : null,
          onActivated: (cp) => {
            this.hud.showToast(`Checkpoint saved: ${cp.label}`, 2.2);
          },
        });
        this.activeChapter.update(dt, this._createContext());
        this.hud.update(dt, this.player, this.engine.fps, this.input.pointerLocked);
      }
    } else if (
      (this.mode === 'death' || this.mode === 'complete' || this.mode === 'pause') &&
      this.activeChapter
    ) {
      document.body.classList.remove('aim-active');
      this.physics.step(dt);
      this.hud.update(dt, this.player, this.engine.fps, false);
    }

    if (this.mode === 'playing' && !this.activeChapter?.isPeaceful) {
      this.occluder.update(this.engine.camera);
    }
    this.audio.setListener(this.engine.camera);
    this.audio.updateGust(this.engine.atmosphere.currentGust);
    this.engine.render(dt, this.occluder.occludedCount);
    this.input.endFrame();
  }

  dispose() {
    window.removeEventListener('pointerdown', this._onGlobalGesture);
    window.removeEventListener('keydown', this._onGlobalGesture);
    this.audio.dispose();
    this.engine.renderer.setAnimationLoop(null);
    this.honourOverlay?.dispose();
    this._clearAll();
    this.input.dispose();
    this.engine.dispose();
  }
}
