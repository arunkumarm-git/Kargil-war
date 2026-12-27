/* Gesture-safe Web Audio manager wrapping KargilAssets.sound with wind ambience. */
import { getKargilAssets } from './model-loader.js';

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.windGain = null;
    this.windFilter = null;
    this.windTarget = 0.04;
    this.unlocked = false;
    this.onChange = null;
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      this._startWindLoop();
      this.unlocked = true;
    } catch {
      /* Audio blocked or unavailable */
    }
  }

  _startWindLoop() {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 3;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.0;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 320;
    filter.Q.value = 0.7;

    const gain = this.ctx.createGain();
    gain.gain.value = this.muted ? 0 : this.windTarget;

    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start();
    this.windFilter = filter;
    this.windGain = gain;
  }

  setWind(level = 0.04, freq = 320) {
    this.windTarget = level;
    if (!this.ctx || !this.windGain) return;
    const now = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(this.muted ? 0 : level, now, 0.35);
    if (this.windFilter) {
      this.windFilter.frequency.setTargetAtTime(freq, now, 0.35);
    }
  }

  setMuted(flag) {
    this.muted = !!flag;
    if (this.windGain && this.ctx) {
      this.windGain.gain.setTargetAtTime(this.muted ? 0 : this.windTarget, this.ctx.currentTime, 0.1);
    }
    if (this.onChange) this.onChange(this.muted);
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  _noise(dur, freq, vol, power = 2.5) {
    if (this.muted || !this.ctx) return;
    const count = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, count, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < count; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / count, power);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(flt).connect(g).connect(this.ctx.destination);
    src.start();
  }

  _tone(f1, f2, dur, vol, type = 'sine') {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f1, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur);
  }

  play(name) {
    if (this.muted) return;
    this.unlock();
    const A = getKargilAssets();
    switch (name) {
      case 'shot':
        this._noise(0.18, 3400, 0.28, 3.0);
        this._tone(160, 48, 0.08, 0.16, 'triangle');
        break;
      case 'enemyShot':
        this._noise(0.16, 2300, 0.14, 3.0);
        this._tone(140, 55, 0.07, 0.08, 'triangle');
        break;
      case 'dryFire':
        this._tone(900, 320, 0.04, 0.08, 'square');
        break;
      case 'reload':
        this._tone(420, 520, 0.07, 0.06, 'triangle');
        setTimeout(() => this._tone(560, 740, 0.08, 0.07, 'triangle'), 280);
        break;
      case 'hit':
        this._tone(1250, 780, 0.06, 0.1, 'triangle');
        break;
      case 'hurt':
        this._noise(0.22, 650, 0.24, 2.2);
        this._tone(120, 52, 0.18, 0.16, 'sine');
        break;
      case 'step':
        this._noise(0.07, 780, 0.08, 2.5);
        break;
      case 'checkpoint':
        this._tone(523, 523, 0.14, 0.09, 'sine');
        setTimeout(() => this._tone(659, 659, 0.18, 0.09, 'sine'), 110);
        break;
      case 'uiClick':
        this._tone(620, 420, 0.045, 0.05, 'sine');
        break;
      case 'radio':
        if (A?.sound?.radio && this.ctx) {
          this._noise(0.22, 2400, 0.09, 2.0);
          this._tone(880, 880, 0.08, 0.05, 'sine');
        }
        break;
      case 'explosion':
        this._noise(1.3, 460, 0.45, 2.0);
        this._tone(95, 28, 0.65, 0.3, 'sawtooth');
        break;
      case 'whistle':
        this._tone(2200, 500, 1.3, 0.12, 'sine');
        break;
      default:
        break;
    }
  }
}
