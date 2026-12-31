/* Holds 60 frames a second by choosing how large the scene is drawn.
   A dropped frame alone proves nothing: when the processor is the slow part, a smaller picture is only an
   uglier one. So it asks the graphics chip how long it worked, and where the browser hides that timer it
   tries smaller pictures and goes back to the old size if they did not help. */
const BUDGET = 12.5; // Graphics work that fits a 60 Hz frame with some room for the browser, ms
const MISSED = 18.2; // Average time between frames that shows some were dropped, ms
const WINDOW = 500; // Each decision looks at this much play, ms
const PATIENCE = 4; // Smooth seconds before trying a larger picture
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class FrameGovernor {
  constructor(gl) {
    this.gl = gl;
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this._waiting = [];
    this._free = [];
    this._open = null;
    this.gpuMs = 0; // 0: unknown
    this.frameMs = 16.7;
    this.reset(1);
  }

  /* floor: the smallest share of full size that still looks fine */
  reset(floor) {
    this.floor = floor;
    this.scale = 1;
    this.struggling = false; // Still missing frames at the smallest size
    this._patience = PATIENCE;
    this._hold = PATIENCE;
    this._raised = false;
    this._trial = null;
    this._blocked = 0;
    this.rest();
  }

  /* Ignores the next moments, while something loads. */
  rest(seconds = 1.5) {
    this._settle = seconds * 1000;
    this._sum = this._count = 0;
  }

  begin() {
    if (!this.timer || this._open || this._waiting.length > 3) return;
    this._open = this._free.pop() || this.gl.createQuery();
    this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT, this._open);
  }

  end() {
    const { gl, timer, _waiting: waiting } = this;
    if (this._open) {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      waiting.push(this._open);
      this._open = null;
    }
    if (!waiting.length || !gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) return;
    const query = waiting.shift();
    this._free.push(query);
    if (gl.getParameter(timer.GPU_DISJOINT_EXT)) return; // The clock was interrupted
    const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
    if (ms > 0 && ms < 200) this.gpuMs = this.gpuMs ? this.gpuMs + (ms - this.gpuMs) * 0.12 : ms;
  }

  /* ms: time since the last frame. Afterwards, scale says how large to draw. */
  update(ms) {
    if (ms > 250) return this.rest(0.5); // The tab was hidden, or something loaded
    if (this._settle > 0) {
      this._settle -= ms;
      return;
    }
    this._sum += ms;
    this._count += 1;
    if (this._sum < WINDOW) return;
    this.frameMs = this._sum / this._count;
    this._sum = this._count = 0;
    this._blocked -= WINDOW / 1000;

    const known = this.gpuMs > 0;
    if (this.frameMs > MISSED && (known ? this.gpuMs > BUDGET : this._blocked <= 0)) this._lower(known);
    else if (this.frameMs <= MISSED || known) this._raise(known);
  }

  _lower(known) {
    if (this._raised) this._patience = Math.min(60, this._patience * 2); // The last raise was too much
    this._raised = false;
    this._hold = this._patience;

    if (!known) {
      this._trial ||= { scale: this.scale, ms: this.frameMs, steps: 0 };
      if (++this._trial.steps > 3 && this.frameMs > this._trial.ms * 0.93) {
        this.scale = this._trial.scale; // Smaller did not help: the processor is the slow part
        this._trial = null;
        this._blocked = 40;
        return;
      }
    }
    if (this.scale <= this.floor) this.struggling = true;
    const cut = known ? clamp(Math.sqrt(BUDGET / this.gpuMs), 0.8, 0.96) : 0.92;
    this.scale = Math.max(this.floor, this.scale * cut);
  }

  _raise(known) {
    this._trial = null;
    this._hold -= WINDOW / 1000;
    if (this._hold > 0 || this.scale >= 1) return;
    if (known && this.gpuMs > BUDGET * 0.8) return;
    this.scale = Math.min(1, this.scale + 0.05);
    this._hold = known ? 1 : this._patience;
    this._raised = true;
  }

  dispose() {
    for (const query of [...this._waiting, ...this._free]) this.gl.deleteQuery(query);
    this._waiting.length = this._free.length = 0;
  }
}
