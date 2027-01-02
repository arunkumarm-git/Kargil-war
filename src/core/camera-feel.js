/* What the camera feels: the kick of a shot, blasts, landings, hits, his own footsteps and his racing heart.
   Shots only push it back, roll it and widen the view, so they never spoil the aim: bullets go exactly
   where the camera points. Only heavy shaking turns it a little. */
const STEP = 0.008; // Springs move in small steps, so they feel the same at any frame rate
const TAU = Math.PI * 2;
const { sin, random } = Math;

/* A weight on a spring. hz: how fast it swings; damping: 1 settles without swinging past. */
class Spring {
  constructor(hz, damping) {
    this.stiff = (hz * TAU) ** 2;
    this.drag = 2 * damping * hz * TAU;
    this.push = hz * TAU * Math.exp((damping * Math.acos(damping)) / Math.sqrt(1 - damping * damping));
    this.x = this.v = 0;
  }

  /* Throws it out by about this much. */
  kick(distance) {
    this.v += distance * this.push;
  }

  update(dt) {
    for (let left = dt; left > 0; left -= STEP) {
      const h = Math.min(left, STEP);
      this.v -= (this.stiff * this.x + this.drag * this.v) * h;
      this.x += this.v * h;
    }
  }
}

/* Restless motion between -1 and 1. tremble: shaking hands. jitter: a blast. */
export const tremble = (t, seed) => sin(t * 53 + seed) * 0.45 + sin(t * 31 + seed * 1.7) * 0.35 + sin(t * 9 + seed * 3.1) * 0.2;
const jitter = (t, seed) => sin(t * 41 + seed) * 0.5 + sin(t * 67 + seed * 2.3) * 0.32 + sin(t * 101 + seed * 4.1) * 0.18;
const eitherSide = () => (random() < 0.5 ? -1 : 1);

export class CameraFeel {
  constructor() {
    this._roll = new Spring(6.5, 0.42);
    this._back = new Spring(5.5, 0.55);
    this._zoom = new Spring(7, 0.62);
    this._dip = new Spring(2.5, 0.6);
    this.reset();
  }

  reset() {
    for (const s of [this._roll, this._back, this._zoom, this._dip]) s.x = s.v = 0;
    this.time = random() * 100;
    this.walk = this.tilt = 0;
    this.x = this.y = this.back = 0; // Metres to the right, up, and away from him
    this.pitch = this.yaw = this.roll = 0; // Radians
    this.fov = 0; // Degrees
  }

  /* power: how far the weapon climbs, in radians. */
  shot(power) {
    this._roll.kick(eitherSide() * power * (0.25 + random() * 0.4));
    this._back.kick(power * 2);
    this._zoom.kick(power * 42);
  }

  /* impact: 0 for a hop, 1 for a long drop. */
  land(impact) {
    this._dip.kick(0.03 + impact * 0.27);
    this._roll.kick((random() - 0.5) * 0.03 * impact);
  }

  /* side: where the round came from, -1 left to 1 right. */
  hurt(side, amount) {
    const k = Math.min(1, 0.45 + amount / 40);
    this._roll.kick((side || (random() - 0.5) * 0.6) * 0.04 * k);
    this._zoom.kick(-1.8 * k);
    this._back.kick(-0.05 * k);
  }

  /* amount: 0 to 1, by how close it was. */
  blast(amount) {
    this._zoom.kick(5 * amount);
    this._back.kick(0.14 * amount);
    this._roll.kick(eitherSide() * 0.045 * amount);
  }

  /* gait: his walk cycle, a foot lands at 0 and 0.5. pace: metres per second over the ground, 0 in the air.
     strafe: metres per second to the right. aim, shake, tremor and beat (see heart.js): 0 to 1. */
  update(dt, { gait, pace, strafe, aim, shake, tremor, beat }) {
    for (const s of [this._roll, this._back, this._zoom, this._dip]) s.update(dt);
    this.time += dt;
    const t = this.time;
    const ease = 1 - Math.exp(-dt * 7);
    this.walk += (pace * (1 - aim) - this.walk) * ease;
    this.tilt += (strafe * (1 - aim) * 0.0016 - this.tilt) * ease;

    const { walk } = this;
    const stride = sin(gait * TAU), fall = sin(gait * TAU * 2);
    const rest = Math.max(0, 1 - walk) * (1 - aim * 0.7);
    const s = Math.min(1, shake) ** 2; // Small knocks stay small, a near miss from a shell throws the view about
    this.x = stride * Math.min(0.035, walk * 0.0042) + jitter(t, 1) * s * 0.13;
    this.y = fall * Math.min(0.045, walk * 0.005) + sin(t * 1.7) * 0.007 * rest - this._dip.x + jitter(t, 7) * s * 0.13;
    const hands = tremor * (1 - aim * 0.6); // Less while he aims, so that he can still hit something
    this.x += tremble(t, 3) * hands * 0.014;
    this.y += tremble(t, 11) * hands * 0.012 - beat * hands * 0.01;
    this.back = this._back.x;
    this.pitch = jitter(t, 13) * s * 0.012;
    this.yaw = jitter(t, 19) * s * 0.01;
    this.roll = this._roll.x - this.tilt + stride * walk * 0.0004 + jitter(t, 23) * s * 0.035 + tremble(t, 29) * hands * 0.0035;
    this.fov = this._zoom.x - beat * (1 - aim * 0.5) * 0.7;
  }
}
