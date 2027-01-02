/* Arjun's heart in tight moments. Whatever is dangerous calls raise(level) in every frame it lasts: a grenade
   at his feet, a knife at his throat, a clock running out. The loudest of them counts. The level jumps up
   quickly and settles slowly, and gives the beat, and the trembling in camera-feel.js and interactive-scene.js. */
import { THREE } from './three-global.js';

const QUIET = 0.14; // Below this nothing is heard or felt
const { clamp, lerp } = THREE.MathUtils;

export class Heart {
  constructor(audio) {
    this.audio = audio;
    this.reset();
  }

  reset() {
    this.level = 0; // 0 calm, 1 as bad as it gets
    this.beat = 0; // 1 at a beat, fades to 0 before the next
    this._goal = 0;
    this._next = 0;
  }

  raise(level) {
    this._goal = Math.max(this._goal, Math.min(1, level));
  }

  /* How much his hands shake, 0 to 1. */
  get tremor() {
    return clamp((this.level - QUIET) / (1 - QUIET), 0, 1);
  }

  /* Once a frame, for whatever was raised since the last one. */
  update(dt) {
    const goal = this._goal;
    this._goal = 0;
    this.level += (goal - this.level) * (1 - Math.exp(-dt * (goal > this.level ? 3 : 0.5)));
    this.beat *= Math.exp(-dt * 7);
    if (this.level < QUIET) {
      this._next = 0;
      return;
    }
    this._next -= dt;
    if (this._next > 0) return;
    this._next = lerp(1.15, 0.5, this.tremor); // 52 to 120 beats a minute
    this.beat = lerp(0.35, 1, this.tremor);
    this.audio.play('heartbeat', { vol: lerp(0.55, 1.35, this.tremor), rate: lerp(0.95, 1.12, this.tremor) });
  }
}
