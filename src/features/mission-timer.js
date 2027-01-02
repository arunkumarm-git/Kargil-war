/* A countdown panel. start(seconds, label) runs it; onExpire is called once at zero.
   In the last half minute Arjun's heart races. */
export class MissionTimer {
  constructor(mountEl, audio, player) {
    this.audio = audio;
    this.player = player;
    this.left = 0;
    this.running = false;
    this.onExpire = null;
    this.el = document.createElement('div');
    this.el.id = 'mission-timer';
    this.el.className = 'side-panel hidden';
    this.el.innerHTML = '<div class="alt-row"><span></span></div><b></b>';
    mountEl.appendChild(this.el);
    this.label = this.el.querySelector('span');
    this.clock = this.el.querySelector('b');
  }

  start(seconds, label) {
    this.left = seconds;
    this.running = true;
    this.label.textContent = label;
    this.el.classList.remove('hidden');
    this._draw();
  }

  stop() {
    this.running = false;
    this.el.classList.add('hidden');
  }

  _draw() {
    const s = Math.max(0, Math.ceil(this.left));
    this.clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    this.el.classList.toggle('is-urgent', s <= 30);
  }

  update(dt) {
    if (!this.running) return;
    const before = Math.ceil(this.left);
    this.left -= dt;
    if (this.left < 30) this.player.heart.raise(0.85 - this.left * 0.018);
    if (Math.ceil(this.left) !== before) {
      this._draw();
      if (this.left < 10.5) this.audio.play('spotTick');
    }
    if (this.left <= 0) {
      this.stop();
      this.onExpire?.();
    }
  }

  dispose() {
    this.el.remove();
  }
}
