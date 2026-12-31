/* Reusable in-engine cinematic cutscene controller.
   Supports multi-shot camera interpolation, lookAt tracking, actor pose updates,
   synced subtitles, and [Space]/[E] skip. Also runs interactive scenes (interactive-scene.js). */
import { THREE } from './three-global.js';

const SKIP_SHOTS = 'Press <kbd>Space</kbd> or <kbd>E</kbd> to skip';
const SKIP_SCENE = 'Hold <kbd>Enter</kbd> to skip the scene';

export class CutscenePlayer {
  constructor(camera, hud, player, input) {
    this.camera = camera;
    this.hud = hud;
    this.player = player;
    this.input = input;

    this.active = false;
    this.scene = null; // InteractiveScene being played, if any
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

  /* shot: { duration, fromPos, toPos, fromLook, toLook, fov?, speaker?, text?, slow?, onStart?, onUpdate?(t, localT) }
     slow: 0.25 runs the world at a quarter speed; the camera and the voices keep real time. */
  play(shots, { onComplete = null, hidePlayer = false, isSpeakingFn = null, skipAfter = 0 } = {}) {
    if (!shots || shots.length === 0) {
      if (onComplete) onComplete();
      return;
    }
    this.shots = shots;
    this.shotIdx = 0;
    this.shotTime = 0;
    this.totalTime = 0;
    this.postSpeechGrace = 0;
    this.hasWaitedSpeech = false;
    this.isSpeakingFn = isSpeakingFn;
    this.skipAfter = skipAfter; // Seconds before a key press can skip it
    this._begin(onComplete, hidePlayer, SKIP_SHOTS);
    this._waiting = true; // The first shot starts with the next frame, not behind the loading screen
  }

  /* Metres from the camera to what the shot is about, for soft focus; 0 when nothing should blur. */
  get focus() {
    if (!this.active || this.scene || this._waiting) return 0;
    return this._curPos.distanceTo(this._curLook);
  }

  /* Plays an InteractiveScene in place of a list of shots. */
  runScene(scene, script, onComplete = null) {
    this._begin(onComplete, false, SKIP_SCENE);
    this.scene = scene;
    scene._end = () => this.stop(true);
    scene.start(script);
  }

  _begin(onComplete, hidePlayer, skipHint) {
    this.active = true;
    this.onComplete = onComplete;
    this.player.cameraLock = true;
    this.player.canShoot = false;
    this.player.overrideHideMesh = hidePlayer;
    this.player.mesh.visible = !hidePlayer;

    this.hud.clearSubtitles();
    this.hud.setCutsceneMode(true, skipHint);
  }

  /* How fast the world runs behind the current shot. */
  get worldSpeed() {
    return (this.active && this.shots[this.shotIdx]?.slow) || 1;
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
    const scene = this.scene;
    this.scene = null;
    scene?.dispose(runCallback);

    this.player.cameraLock = false;
    this.player.canShoot = true;
    this.player.overrideHideMesh = false;
    this.player.mesh.visible = true;
    this.player.takeCamera();
    this.hud.clearSubtitles();
    this.hud.setCutsceneMode(false);
    this.input.consumeLook();
    this.input.consumeShot();

    if (runCallback && cb) cb();
  }

  update(dt) {
    if (!this.active) return false;
    if (this.scene) {
      this.scene.update(dt);
      return true;
    }

    if (
      this.totalTime >= this.skipAfter &&
      (this.input.consumeGlobalJustPressed('Space') ||
      this.input.consumeGlobalJustPressed('KeyE'))
    ) {
      this.stop(true);
      return true;
    }

    if (this._waiting) {
      this._waiting = false;
      this._enterShot(0);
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
