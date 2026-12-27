/* Reusable in-engine cinematic cutscene controller.
   Supports multi-shot camera interpolation, lookAt tracking, actor pose updates,
   synced subtitles, and [Space]/[E] skip. */
import { THREE } from './three-global.js';

export class CutscenePlayer {
  constructor(camera, hud, player, input) {
    this.camera = camera;
    this.hud = hud;
    this.player = player;
    this.input = input;

    this.active = false;
    this.shots = [];
    this.shotIdx = 0;
    this.shotTime = 0;
    this.totalTime = 0;
    this.postSpeechGrace = 0;
    this.hasWaitedSpeech = false;
    this.isSpeakingFn = null;
    this.onComplete = null;
    this.onUpdateShot = null;

    this._fromPos = new THREE.Vector3();
    this._toPos = new THREE.Vector3();
    this._fromLook = new THREE.Vector3();
    this._toLook = new THREE.Vector3();
    this._curPos = new THREE.Vector3();
    this._curLook = new THREE.Vector3();
  }

  /* shot: { duration, fromPos, toPos, fromLook, toLook, fov?, speaker?, text?, onStart?, onUpdate?(t, localT) } */
  play(shots, { onComplete = null, hidePlayer = false, isSpeakingFn = null } = {}) {
    if (!shots || shots.length === 0) {
      if (onComplete) onComplete();
      return;
    }
    this.active = true;
    this.shots = shots;
    this.shotIdx = 0;
    this.shotTime = 0;
    this.totalTime = 0;
    this.postSpeechGrace = 0;
    this.hasWaitedSpeech = false;
    this.isSpeakingFn = isSpeakingFn;
    this.onComplete = onComplete;

    this.player.cameraLock = true;
    this.player.canShoot = false;
    this.player.overrideHideMesh = hidePlayer;
    if (hidePlayer) this.player.mesh.visible = false;

    this.hud.clearSubtitles();
    this.hud.setCutsceneMode(true);
    this._enterShot(0);
  }

  _enterShot(idx) {
    const s = this.shots[idx];
    if (!s) return;
    this._fromPos.copy(s.fromPos);
    this._toPos.copy(s.toPos || s.fromPos);
    this._fromLook.copy(s.fromLook);
    this._toLook.copy(s.toLook || s.fromLook);
    if (s.fov) {
      this.camera.fov = s.fov;
      this.camera.updateProjectionMatrix();
    }
    if (s.text) {
      // Pass long display timeout; cutscene controller clears/advances cleanly after voice finishes!
      this.hud.setImmediateSubtitle(s.speaker || '', s.text, 22);
    }
    this.postSpeechGrace = 0;
    if (typeof s.onStart === 'function') s.onStart();
  }

  skip() {
    if (!this.active) return;
    this.stop(true);
  }

  stop(runCallback = true) {
    if (!this.active) return;
    this.active = false;
    const cb = this.onComplete;
    this.onComplete = null;
    this.shots = [];

    this.player.cameraLock = false;
    this.player.canShoot = true;
    this.player.overrideHideMesh = false;
    this.player.mesh.visible = true;
    this.hud.clearSubtitles();
    this.hud.setCutsceneMode(false);
    this.input.consumeLook();
    this.input.consumeShot();

    if (runCallback && cb) cb();
  }

  update(dt) {
    if (!this.active) return false;

    if (
      this.input.consumeGlobalJustPressed('Space') ||
      this.input.consumeGlobalJustPressed('KeyE')
    ) {
      this.stop(true);
      return true;
    }

    const s = this.shots[this.shotIdx];
    if (!s) {
      this.stop(true);
      return true;
    }

    this.shotTime += dt;
    this.totalTime += dt;
    const rawU = Math.min(1, this.shotTime / Math.max(0.01, s.duration));
    // Smoothstep ease for cinematic glide
    const u = rawU * rawU * (3 - 2 * rawU);

    this._curPos.lerpVectors(this._fromPos, this._toPos, u);
    this._curLook.lerpVectors(this._fromLook, this._toLook, u);
    this.camera.position.copy(this._curPos);
    this.camera.lookAt(this._curLook);

    if (typeof s.onUpdate === 'function') {
      s.onUpdate(this.totalTime, this.shotTime, u);
    }

    // Wait until BOTH minimum shot duration AND character speech finish (+0.45s breath pause!)
    const voiceBusy =
      s.text &&
      this.isSpeakingFn &&
      this.isSpeakingFn() &&
      this.shotTime < 18.0; // hard safety cap

    if (this.shotTime >= s.duration) {
      if (voiceBusy) {
        this.postSpeechGrace = 0;
      } else {
        this.postSpeechGrace += dt;
        if (this.postSpeechGrace >= 0.42) {
          this.shotIdx += 1;
          this.shotTime = 0;
          this.postSpeechGrace = 0;
          if (this.shotIdx >= this.shots.length) {
            this.stop(true);
            return true;
          }
          this._enterShot(this.shotIdx);
        }
      }
    }
    return true;
  }
}
