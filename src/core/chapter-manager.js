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
import { hitCover } from './hitbox.js';
import { StatsTracker } from './stats.js';
import { CutscenePlayer } from './cutscene.js';
import { RollOfHonourOverlay } from '../features/roll-of-honour.js';
import { CheckpointSystem, loadProgress, saveProgress } from './checkpoints.js';
import { HudSystem } from './hud.js';
import { SettingsPanel } from './settings.js';
import { createAsset, createSoldier, preloadRuntimeModels, placeOnTerrain } from './model-loader.js';
import { CHAPTER_REGISTRY } from '../chapters/registry.js';

/* Resolves once the browser has drawn what is on the page now, so a long job does not hide it. */
const painted = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
const IDLE_REDRAW = 400; // While paused, milliseconds between redraws

/* Full screen, with Esc left to the game: a short press pauses, holding it still leaves full screen. */
function goFullscreen() {
  document.documentElement.requestFullscreen?.()
    .then(() => navigator.keyboard?.lock?.(['Escape']))
    .catch(() => {});
}

export class ChapterManager {
  constructor(canvasHost, hudRoot) {
    this.progress = loadProgress();
    this.engine = new GameEngine(canvasHost);
    this.engine.applyQuality(this.progress.quality);

    this.input = new InputSystem(this.engine.renderer.domElement);
    this.input.wantRaw = this.progress.settings.rawMouse;
    this.input.onLockLost = () => { // Esc outside full screen, or another window came to the front
      if (!this.cutscene.active && !this.activeChapter?.isPeaceful) this.pause();
    };
    this.audio = new AudioSystem();
    this.voice = new VoiceSystem(this.audio);
    this.audio.setMuted(this.progress.muted);
    this.voice.setMuted(this.progress.muted);
    this.input.onAnyGesture = () => {
      this.audio.unlock();
      this.voice.unlock();
    };
    this._onGlobalGesture = this.input.onAnyGesture;
    window.addEventListener('pointerdown', this._onGlobalGesture, { passive: true });
    window.addEventListener('keydown', this._onGlobalGesture, { passive: true });
    this.audio.unlock();

    this.physics = new PhysicsSystem(this.engine.worldGroup, this.audio);
    this.physics.setQuality(this.engine.quality);
    this.physics.particles = this.engine.particles;
    this.ballistics = new BallisticsSystem(this.audio, this.physics, this.engine.particles);

    this.player = new PlayerController(this.engine.scene, this.engine.camera, this.input, this.audio);
    this.player.particles = this.engine.particles;
    this.audio.onConcuss = (amount) => this.player.feelBlast(amount);
    this.combat = new CombatSystem(this.engine.worldGroup, this.audio, this.physics, this.ballistics);
    this.combat.setDifficulty(this.progress.difficulty);
    this.squad = new SquadAISystem(this.engine.worldGroup, this.audio, this.ballistics);
    this.nav = new NavGrid();
    this.combat.nav = this.squad.nav = this.nav;
    this.decals = this.ballistics.decals = new DecalSystem(this.engine.worldGroup);
    this.decals.setQuality(this.engine.quality);
    this.occluder = new OcclusionCuller();
    this._menuTarget = new THREE.Vector3();
    this.stats = new StatsTracker();
    this.checkpoints = new CheckpointSystem(this.engine.worldGroup, this.audio);
    this.checkpoints.onCapture = (save) => this._keepSave(save);

    this.hud = new HudSystem(hudRoot, {
      onSelectChapter: (id, resume) => this.startChapter(id, { resume }),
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
    const useSound = (s) => {
      this.audio.setVolumes(s);
      this.audio.headphones = s.headphones;
    };
    useSound(this.progress.settings);
    this.settingsPanel = new SettingsPanel(hudRoot, this.progress.settings, (s) => {
      useSound(s);
      this.input.wantRaw = s.rawMouse;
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
      this.hud.onShot(weapon);
      return this.combat.handlePlayerShot(origin, dir, muzzlePos, weapon);
    };
    // Boots leave prints in snow and loose ground, not on rock, tarmac or planks. pace: how fast he is going
    this.player.onFootstep = this.squad.onFootstep = (x, z, yaw, isLeft, pace = 0) => {
      const ground = this.audio.surfaceAt?.(x, z);
      if (ground !== 'snow' && ground !== 'gravel') return;
      this.decals.stampFootprint(x, z, yaw, isLeft);
      if (pace < 6) return;
      const snow = ground === 'snow';
      this.engine.particles.scuff(x, z, Math.sin(yaw) * pace * 0.22, Math.cos(yaw) * pace * 0.22, snow ? 0xeef3f8 : 0x9c8a70, snow ? 0.34 : 0.2, 0.1, snow ? 0.7 : 0.9);
    };
    // A ridge takes more of a sound away than a wall or a rock, which it gets round
    const between = []; // Of its own, because a bullet may be looking for its target when it makes a sound
    this.audio.isBlocked = (pos, ear) => {
      for (let t = 0.2; t < 0.95; t += 0.15) {
        const ground = this.player.heightAt(ear.x + (pos.x - ear.x) * t, ear.z + (pos.z - ear.z) * t);
        if (ground > ear.y + (pos.y - ear.y) * t + 0.6) return 1;
      }
      // Not what the sound itself comes from, such as a bullet hitting a rock
      const wall = (o) => o.blocksLOS && hitCover(o, ear, pos) < 0.94;
      return this.ballistics.grid.querySegment(ear.x, ear.z, pos.x, pos.z, between).some(wall) ? 0.6 : 0;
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
        this.hud.showToast('Smoke out. They cannot see through it', 2.0);
      }
    };
    this.combat.onHitStats = ({ isHead, killed }) => {
      this.stats.shotsHit += 1;
      if (isHead) this.stats.headshots += 1;
      if (killed) this.stats.kills += 1;
      this.player.confirmHit(isHead, killed);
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
      const { rifle } = this.player.mesh.userData.parts || {};
      if (rifle) this.physics.dropWeapon(this.player.getActiveWeapon().id, rifle.getWorldPosition(new THREE.Vector3()), rifle.getWorldQuaternion(new THREE.Quaternion()));
      this.input.setEnabled(false);
      this.input.exitPointerLock();
      this.hud.showScreen('death');
    };

    this.combat.onReinforcementEvent = (type, info) => {
      const who = this.squad.speakerNear(this.player);
      if (type === 'calling') {
        this.hud.showToast('Their radio man is calling for more men. Stop him', 3.2);
        if (who) this.hud.queueSubtitle(who, 'That one has a radio. Stop him before he calls for more men.', 3.2);
      } else if (type === 'cancelled') {
        this.stats.reinforcementsCancelled += 1;
        this.hud.showToast('The call did not get through', 2.4);
      } else if (type === 'arrived') {
        this.hud.showToast(`More enemy soldiers coming: ${info.count}`, 3.0);
        if (who) this.hud.queueSubtitle(who, 'More of them are coming. Stay behind cover.', 3.2);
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
    this._drawnAt = 0;
    this.loading = false;

    this.modelsReady = false; // Read by scripts/visual-check.mjs
    this._models = preloadRuntimeModels().then(() => {
      this.player.rebuildMesh();
      this.modelsReady = true;
    });
    this.openMenu();
    this._frameErrors = new Set();
    this.engine.renderer.setAnimationLoop((now) => {
      try {
        this._tick(now);
      } catch (err) {
        this._onFrameError(err);
      }
    });
  }

  /* three.js stops drawing for good after an error, so one bad frame would end the game.
     Each error is reported once, not sixty times a second. */
  _onFrameError(err) {
    this.input.endFrame();
    const what = String(err?.stack || err);
    if (this._frameErrors.has(what)) return;
    this._frameErrors.add(what);
    console.error('Error in a frame:', err);
  }

  /* The scene behind the menu. It fades in once everything in it is ready to draw. */
  async _openMenuBackdrop() {
    const build = (this._menuBuild = {});
    const current = () => this._menuBuild === build && this.mode === 'menu' && !this.loading;
    this.hud.setBackdropReady(false);
    this._clearAll();
    this.player.setVisible(false);
    await this._models;
    await painted();
    if (!current()) return;
    const backdrop = this._buildMenuBackdrop();
    await KargilGraphics.texturesReady();
    if (!current()) return;
    await this.engine.warmup(current);
    if (!current()) return;
    this.menuBackdrop = backdrop;
    this.hud.setBackdropReady(true);
  }

  _buildMenuBackdrop() {
    const land = KargilGraphics.terrain(150, 28, 120, {
      snowLine: 13,
      usePbr: this.engine.quality !== 'low',
    });
    this.engine.worldGroup.add(land);
    const H = land.userData.heightAt;
    const Z = 16;

    this.engine.atmosphere.apply('goldenHour', { heightAt: H, quality: this.engine.quality, fogBaseY: 0 });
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

    return { H, Z, flag };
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

  /* Everything a chapter or feature may use. The same object every time, so frames leave no litter. */
  _createContext() {
    const { engine, progress } = this;
    return (this._context ||= {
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
      get quality() { return engine.quality; },
      completeChapter: (endingLine, historicalNote = '') => this.completeChapter(endingLine, historicalNote),
      markChapterCompleted: (id) => this.markChapterCompleted(id),
      openMenu: () => this.openMenu(),
      restartChapter: () => this.restartChapter(),
      get difficulty() { return progress.difficulty; },
    });
  }

  openMenu() {
    this.audio.play('uiClick');
    this.mode = 'menu';
    this.activeMeta = null;
    this.input.setEnabled(false);
    this.input.exitPointerLock();
    this.audio.setMenuMusic(true);
    this.hud.renderChapterGrid(CHAPTER_REGISTRY, this.progress);
    this.hud.showScreen('menu');
    this._openMenuBackdrop().catch((err) => console.error('Menu scene:', err));
  }

  toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else goFullscreen();
  }

  /* resume: go on from the last saved checkpoint. */
  async startChapter(id, { resume = false } = {}) {
    if (this.loading) return;
    const meta = CHAPTER_REGISTRY.find((c) => c.id === id);
    if (!meta || !meta.playable || !meta.loader) return;

    this.loading = true;
    this.honourOverlay?.close();
    this.audio.unlock();
    this.audio.setMenuMusic(false);
    this.audio.play('uiClick');
    // Launch straight into fullscreen while still inside the user's click gesture!
    if (!document.fullscreenElement) goFullscreen();

    this.input.setEnabled(false);
    this.hud.showLoading(meta);

    try {
      await painted();
      await this._models;
      const mod = await meta.loader();
      const chapter = mod.default || mod.chapter;
      this.hud.setLoading(0.6);
      await painted(); // The next part keeps the page busy for a second or two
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
      this._registerOccluded();
      if (resume && !this._openSave(id)) {
        this.loading = false;
        await this.startChapter(id);
        this.hud.showToast('The saved game could not be opened. Starting the chapter from the beginning', 5);
        return;
      }

      this.hud.setLoading(0.85);
      await KargilGraphics.texturesReady();
      await this.engine.warmup();
      this.hud.setLoading(1);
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
      this.loading = false;
      this.openMenu();
    } finally {
      this.loading = false;
      this.hud.hideLoading();
    }
  }

  /* Terrain chunks and groups of scattered stones are skipped while a ridge hides them. */
  _registerOccluded() {
    this.occluder.configure(this.player.heightAt, 480);
    for (const child of this.engine.worldGroup.children) {
      if (child.name === 'chunked-terrain' && child.userData?.chunks) {
        for (const chunk of child.userData.chunks) this.occluder.registerObject(chunk, { marginTop: 2.2, isChunk: true, cullByFog: false });
      } else if (child.isGroup && child.children[0]?.isInstancedMesh && child.children.length <= 12) {
        this.occluder.registerObject(child, { marginTop: 1.0, cullByFog: true });
      }
    }
  }

  restartChapter() {
    if (!this.activeMeta) return;
    this.startChapter(this.activeMeta.id);
  }

  /* Every checkpoint is kept in the browser, except the one a chapter sets while it is being built: opening a
     chapter must not replace what was saved in it. */
  _keepSave(save) {
    if (this.loading || !this.activeMeta) return;
    this.progress.saves[this.activeMeta.id] = { ...save, stats: { ...this.stats } };
    if (saveProgress(this.progress)) this.hud.showSaved();
  }

  _dropSave(id) {
    delete this.progress.saves[id];
    saveProgress(this.progress);
  }

  /* Takes a chapter that has just been built to where it was saved. Returns false when that fails. */
  _openSave(id) {
    const save = this.progress.saves[id];
    if (!save) return false;
    try {
      this.cutscene.stop(false); // The opening
      this.checkpoints.adopt(save);
      this._toCheckpoint();
      this.stats.restore(save.stats);
      this.squad.gather(this.player);
      return true;
    } catch (err) {
      console.error('Saved game:', err);
      this._dropSave(id);
      return false;
    }
  }

  /* Returns false when there is no checkpoint yet. */
  _toCheckpoint() {
    const restored = this.checkpoints.restore(this.player, this.combat, (data) => this.activeChapter.restoreCheckpointData?.(data));
    if (!restored) return false;
    this.player.grenades = Math.max(2, this.checkpoints.activeSnapshot.player.grenades ?? 2);
    this.squad.resetAutoSmoke();
    this.decals.clear();
    return true;
  }

  restartCheckpoint() {
    if (!this.activeChapter) return;
    this.audio.play('uiClick');
    this.cutscene.stop(false);
    if (!this._toCheckpoint()) {
      this.restartChapter();
      return;
    }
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
    if (!this.progress.completed.includes(id)) this.progress.completed.push(id);
    this._dropSave(id); // Nothing left to continue
  }

  completeChapter(endingLine, historicalNote = '') {
    if (this.mode === 'complete') return;
    this.cutscene.stop(false);
    this.mode = 'complete';
    this.input.setEnabled(false);
    this.input.exitPointerLock();
    this.markChapterCompleted(this.activeMeta?.id);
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

    this.engine.atmosphere.setQuality(tier);
    this.hud.showToast(`Graphics: ${tier}`, 1.5);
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

  /* now: the time the browser gives this frame. It is steadier than the clock, so motion is smoother. */
  _tick(now = performance.now()) {
    const dt = Math.min(Math.max(0, now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    if (this.loading) { // The loading screen covers everything
      this.input.endFrame();
      return;
    }

    const { input, player, engine, cutscene, hud, activeChapter: chapter } = this;
    // While aiming, Q leans left instead
    if (!(this.mode === 'playing' && input.isAiming()) && input.consumeGlobalJustPressed('KeyQ')) this.cycleQuality();
    if (input.consumeGlobalJustPressed('KeyM')) this.toggleMute();
    if (input.consumeGlobalJustPressed('KeyF')) this.toggleFullscreen();
    if (input.consumeGlobalJustPressed('Escape') || input.consumeGlobalJustPressed('KeyP')) {
      if (this.settingsPanel.isOpen) this.settingsPanel.close();
      else if (this.honourOverlay?.isOpen) this.honourOverlay.close();
      else if (chapter?.notebook?.honour?.isOpen) chapter.notebook.honour.close();
      else if (this.mode === 'playing' && !chapter?.memorialDone) this.pause();
      else if (this.mode === 'pause') this.resume();
    }

    // Nothing moves while paused, and before the menu scene is ready there is nothing to show
    const still = this.mode === 'pause' || (this.mode === 'menu' && !this.menuBackdrop);
    if (still && (this.mode === 'menu' || now - this._drawnAt < IDLE_REDRAW)) {
      input.endFrame();
      return;
    }
    this._drawnAt = now;

    let playing = false;
    if (this.mode === 'menu') this._updateMenuScene(dt, now);
    else if (this.mode === 'playing' && chapter) {
      playing = true;
      this._updateChapter(dt, chapter);
    } else if (this.mode !== 'pause' && chapter) {
      const worldDt = this.mode === 'death' ? dt * player.fallSpeed : dt;
      this.physics.step(worldDt);
      this.combat.updateEffectsOnly(worldDt);
      player.updateDown(dt);
      hud.update(dt, player, false);
    }
    document.body.classList.toggle('aim-active', playing && !cutscene.active && !chapter.isPeaceful);

    if (playing && !chapter.isPeaceful) this.occluder.update(engine.camera);
    // What Arjun feels reaches the picture through the colour grade in post-fx.js
    if (this.mode === 'death' || (playing && !cutscene.active && !chapter.isPeaceful)) {
      engine.body.set(player.dizzyLevel * (0.8 + Math.sin(now * 0.0062) * 0.2), player.damageFlash, player.suppression, player.shock);
    } else {
      engine.body.multiplyScalar(Math.exp(-dt * 5));
    }
    engine.focus = cutscene.focus;
    this.audio.setListener(engine.camera, playing && !cutscene.active ? player.ear : null);
    this.audio.updateGust(engine.atmosphere.currentGust);
    const paused = this.mode === 'pause';
    const pace = this.mode === 'death' ? player.fallSpeed : playing ? cutscene.worldSpeed : 1;
    engine.render(paused ? 0 : dt, this.occluder.occludedCount, paused ? 0 : dt * pace);
    input.endFrame();
  }

  _updateMenuScene(dt, now) {
    this.menuAngle += dt * 0.08;
    const { H, Z, flag } = this.menuBackdrop;
    const { camera, atmosphere } = this.engine;
    flag.userData.wave((now / 1000) * (0.9 + atmosphere.currentGust * 0.7));
    const cy = H(0, Z) + 1.9;
    const dist = 13.5;
    const x = Math.sin(this.menuAngle) * dist;
    const z = Z + Math.cos(this.menuAngle) * dist;
    camera.position.set(x, Math.max(cy + 3.2, H(x, z) + 1.6), z);
    camera.lookAt(0, cy + 0.5, Z);
    atmosphere.followTarget(this._menuTarget.set(0, cy, Z));
  }

  /* What makes Arjun's heart race in any chapter. The features add their own: a river, a countdown, a guard who
     is about to notice him. */
  _feelDanger() {
    const { player, combat, physics } = this;
    const { heart, position: p } = player;
    const near = (o, reach) => Math.hypot(o.x - p.x, o.z - p.z) < reach;
    if (player.dizzyLevel > 0.1) heart.raise(0.3 + player.dizzyLevel * 0.6);
    if (player.suppression > 0.55) heart.raise(player.suppression * 0.8);
    if (combat.blackboard.exposedDeadlyFire) heart.raise(0.6); // In the open, and they can see him
    if (player.carrying && combat.enemies.some((e) => e.alive && e.alerted)) heart.raise(0.45);
    const live = (g) => g.kind !== 'smoke' && (g.owner === 'enemy' || g.age > 0.8) && near(g.body.position, 8); // His own count once they should be gone
    if (combat.mortars.some((m) => near(m.pos, 9)) || physics.grenades.some(live)) heart.raise(0.95);
  }

  _updateChapter(dt, chapter) {
    const { player, engine, cutscene, hud, combat, compass } = this;
    const { atmosphere, camera } = engine;
    const peaceful = !!chapter.isPeaceful;
    const ctx = this._createContext();
    this.ballistics.windX = atmosphere.currentWindX * 0.14;
    const worldDt = dt * cutscene.worldSpeed; // Slow-motion shots
    if (!peaceful) this.physics.step(worldDt);
    this.nav.update(dt);
    if (!cutscene.active && !peaceful) this._feelDanger();
    player.heart.update(dt);

    if (cutscene.active) {
      compass.setVisible(false);
      cutscene.update(dt);
      camera.updateMatrixWorld();
      if (!peaceful) combat.updateEffectsOnly(worldDt);
      hud.update(dt, player, false);
      atmosphere.followTarget(camera.position, camera);
      chapter.update(worldDt, ctx);
      return;
    }
    if (peaceful) {
      compass.setVisible(false);
      hud.setCrosshairVisible(false);
      player.canShoot = false;
      if (!chapter.lockPlayer) player.update(dt);
      atmosphere.followTarget(player.position, camera);
      chapter.update(dt, ctx);
      hud.update(dt, player, this.input.pointerLocked);
      return;
    }

    compass.setVisible(!player.firstPersonEye);
    this.stats.tick(dt);
    player.update(dt);
    camera.updateMatrixWorld(); // Markers over the picture are placed with it below
    atmosphere.followTarget(player.position, camera);
    this.physics.updatePickups(player, (drop) => {
      player.addAmmo(drop.ammo);
      if (drop.grenade) player.grenades += drop.grenade;
      if (drop.smoke) player.smokeGrenades += drop.smoke;
      const extras = [drop.grenade && `${drop.grenade} grenade`, drop.smoke && `${drop.smoke} smoke`].filter(Boolean);
      hud.showToast([`+${drop.ammo} rounds`, ...extras].join(', '), 1.9);
    });
    const engaged = chapter.allowEnemyFire !== false;
    combat.update(dt, player, camera, { allowEnemyFire: engaged });
    this.squad.update(dt, player, combat, hud, { engaged, physics: this.physics });
    compass.update(dt, camera, player, combat.enemies, this.squad.allies);
    this.checkpoints.update(dt, player, combat, {
      getChapterData: () => (chapter.getCheckpointData ? chapter.getCheckpointData() : null),
      onActivated: (cp) => hud.showToast(`Checkpoint: ${cp.label}`, 2.2),
    });
    chapter.update(dt, ctx);
    hud.grenades = this.physics.getActiveGrenadeThreats();
    hud.update(dt, player, this.input.pointerLocked);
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
