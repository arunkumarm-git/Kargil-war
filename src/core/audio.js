/* Gesture-safe Web Audio: gunfire, impacts, footsteps, radio, wind and music.
   Sounds given a position are placed in 3D: they pan, fade and dull with distance, arrive
   late when far away, and are muffled behind a ridge. Loud ones echo off the mountains. */
import { buildMountainEcho, buildSounds } from './sound-bank.js';

/* ref: metres at which a sound has full volume. max: metres beyond which it is not played.
   echo: how much is sent to the mountain echo. */
const RANGES = {
  gun: { ref: 14, max: 260, echo: 0.55 },
  smg: { ref: 9, max: 180, echo: 0.35 },
  blast: { ref: 22, max: 500, echo: 0.8 },
  impact: { ref: 3.5, max: 60, echo: 0.05 },
  step: { ref: 2, max: 24, echo: 0 },
  far: { ref: 25, max: 350, echo: 0.15 },
  voice: { ref: 6, max: 80, echo: 0.05 },
};
const SOUND_RANGE = {
  shotInsas: 'gun', shotSlr: 'gun', shotSmg: 'smg', rocketFire: 'gun',
  explosion: 'blast', grenadeBoom: 'blast', heliCrash: 'blast', flare: 'far',
  mortarWhistle: 'far', heliChop: 'far', waveHorn: 'far', illuminationFlare: 'far',
  impactRock: 'impact', impactWood: 'impact', impactMetal: 'impact', impactDirt: 'impact', impactSnow: 'impact',
  bulletWhiz: 'impact', crateBreak: 'voice', grenadeBounce: 'impact', shell: 'step', smokeHiss: 'voice',
  stepSnow: 'step', stepGravel: 'step', stepRock: 'step', stepWood: 'step',
  splash: 'voice', bigSplash: 'blast', swimStroke: 'step', gasp: 'voice',
  radioCall: 'voice', hurt: 'voice', reload: 'step',
};
const ALIAS = { shot: 'shotInsas', enemyShot: 'shotInsas', step: 'stepGravel' };
const STEP_SOUND = { snow: 'stepSnow', gravel: 'stepGravel', rock: 'stepRock', road: 'stepRock', wood: 'stepWood', water: 'swimStroke' };
const SPEED_OF_SOUND = 343;
const MAX_VOICES = 36;
const ECHO_LEVEL = 2.4;

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.windGain = null;
    this.windFilter = null;
    this.howlGain = null;
    this.howlFilter = null;
    this.windTarget = 0.055;
    this.menuMusicActive = false;
    this.menuMusicGain = null;
    this._menuNodes = [];
    this._menuMotifTimer = null;
    this._menuMotifIdx = 0;
    this.endingMusicActive = false;
    this.endingMusicGain = null;
    this._endingNodes = [];
    this._endingTimer = null;
    this._endingStep = 0;
    this.unlocked = false;
    this.buses = null; // { master, sfx, music, voice } GainNodes, created with the context
    this.volumes = { master: 1, sfx: 1, music: 1, voice: 1 };
    this.onChange = null;
    this.samples = new Map(); // name -> interchangeable AudioBuffers (sound-bank.js and assets/audio/)
    this._samplesProbed = false;
    this.isBlocked = null; // (pos) => true when a ridge is between the listener and pos
    this.surfaceAt = null; // (x, z) => 'snow' | 'gravel' | 'rock' | 'road' | 'wood'
    this._listener = { x: 0, y: 0, z: 0 };
    this._voices = []; // End times of positioned sounds
    this._out = null; // Set by play(): where the sound being started connects, and its delay
    this._when = 0;
    this._rate = 1;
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
      this._createBuses();
      this.samples = buildSounds(this.ctx);
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      this._startWindLoop();
      this._startMenuMusic();
      this.unlocked = true;
      this._probeSamples();
    } catch {
      /* Audio blocked or unavailable */
    }
  }

  _createBuses() {
    const mk = (dest) => {
      const g = this.ctx.createGain();
      g.connect(dest);
      return g;
    };
    const master = mk(this.ctx.destination);
    // Effects run through a low-pass (closed briefly by nearby blasts) and a limiter
    const trim = mk(master);
    trim.gain.value = 0.5; // Undoes the compressor's built-in make-up gain
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 12;
    limiter.ratio.value = 4;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    limiter.connect(trim);
    this._muffle = this.ctx.createBiquadFilter();
    this._muffle.type = 'lowpass';
    this._muffle.frequency.value = 20000;
    this._muffle.connect(limiter);
    this.buses = { master, sfx: mk(this._muffle), music: mk(master), voice: mk(master) };

    this._echo = this.ctx.createConvolver();
    this._echo.buffer = buildMountainEcho(this.ctx);
    const echoOut = mk(this.buses.sfx);
    echoOut.gain.value = ECHO_LEVEL;
    this._echo.connect(echoOut);
    for (const [name, bus] of Object.entries(this.buses)) bus.gain.value = this.volumes[name] ** 2;
  }

  /* Slider positions 0..1; squared so loudness feels even across the slider. */
  setVolumes({ master = 1, sfx = 1, music = 1, voice = 1 } = {}) {
    this.volumes = { master, sfx, music, voice };
    if (!this.buses) return;
    for (const [name, bus] of Object.entries(this.buses)) {
      bus.gain.setTargetAtTime(this.volumes[name] ** 2, this.ctx.currentTime, 0.03);
    }
  }

  async _probeSamples() {
    if (this._samplesProbed || !this.ctx) return;
    this._samplesProbed = true;
    // Load shipped layered .wav clips first (zero 404 console spam!); swap .wav files in assets/audio/ anytime.
    const manifest = {
      impactRock: ['assets/audio/impact_rock.wav'],
      impactWood: ['assets/audio/impact_wood.wav'],
      impactMetal: ['assets/audio/impact_metal.wav'],
      impactDirt: ['assets/audio/impact_dirt.wav'],
      explosion: ['assets/audio/explosion.wav'],
      grenadeBoom: ['assets/audio/explosion.wav'],
      reload: ['assets/audio/reload.wav'],
    };
    for (const [key, urls] of Object.entries(manifest)) {
      for (const url of urls) {
        try {
          const head = await fetch(url, { method: 'HEAD' });
          if (!head.ok) continue;
          const res = await fetch(url);
          const buf = await res.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(buf);
          this.samples.set(key, [decoded]);
          break;
        } catch {
          /* Silently stay on procedural synth fallback */
        }
      }
    }
  }

  _playSample(name, vol = 0.85) {
    if (!this.ctx || !this.samples.has(name) || this.muted) return false;
    try {
      const src = this.ctx.createBufferSource();
      const takes = this.samples.get(name);
      src.buffer = takes[Math.floor(Math.random() * takes.length)];
      src.playbackRate.value = (0.95 + Math.random() * 0.1) * this._rate;
      const g = this.ctx.createGain();
      g.gain.value = vol;
      src.connect(g).connect(this._out || this.buses.sfx);
      src.start(this.ctx.currentTime + this._when);
      return true;
    } catch {
      return false;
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

    src.connect(filter).connect(gain).connect(this.buses.sfx);
    src.start();
    this.windFilter = filter;
    this.windGain = gain;

    // Secondary high-altitude whistling howl driven dynamically by wind gusts
    const hSrc = this.ctx.createBufferSource();
    hSrc.buffer = buffer;
    hSrc.loop = true;
    const hFilter = this.ctx.createBiquadFilter();
    hFilter.type = 'bandpass';
    hFilter.frequency.value = 820;
    hFilter.Q.value = 7.5;
    const hGain = this.ctx.createGain();
    hGain.gain.value = 0;
    hSrc.connect(hFilter).connect(hGain).connect(this.buses.sfx);
    hSrc.start();
    this.howlFilter = hFilter;
    this.howlGain = hGain;
  }

  _startMenuMusic() {
    if (!this.ctx || this.menuMusicGain) return;
    const now = this.ctx.currentTime;
    const master = this.ctx.createGain();
    master.gain.value = 0;
    master.connect(this.buses.music);
    this.menuMusicGain = master;

    // Breathing lowpass filter for a warm, distant ridge drone
    const padFilter = this.ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 310;
    padFilter.Q.value = 0.6;
    padFilter.connect(master);

    const filterLfo = this.ctx.createOscillator();
    const filterLfoGain = this.ctx.createGain();
    filterLfo.type = 'sine';
    filterLfo.frequency.value = 0.085;
    filterLfoGain.gain.value = 95;
    filterLfo.connect(filterLfoGain).connect(padFilter.frequency);
    filterLfo.start(now);

    const droneSpecs = [
      { freq: 73.42, type: 'sine', detune: 0, gain: 0.22 },     // D2
      { freq: 110.0, type: 'triangle', detune: 4, gain: 0.1 },  // A2
      { freq: 146.83, type: 'sine', detune: -4, gain: 0.11 },   // D3
      { freq: 220.0, type: 'sine', detune: 3, gain: 0.055 },    // A3 shimmer
    ];

    const nodes = [filterLfo];
    for (const spec of droneSpecs) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = spec.type;
      osc.frequency.value = spec.freq;
      osc.detune.value = spec.detune;
      g.gain.value = spec.gain;
      osc.connect(g).connect(padFilter);
      osc.start(now);
      nodes.push(osc);
    }

    // Slow swell on the upper harmonic shimmer
    const shimmerOsc = this.ctx.createOscillator();
    const shimmerGain = this.ctx.createGain();
    const shimmerLfo = this.ctx.createOscillator();
    const shimmerLfoGain = this.ctx.createGain();
    shimmerOsc.type = 'sine';
    shimmerOsc.frequency.value = 174.61; // F3 minor third color
    shimmerGain.gain.value = 0.035;
    shimmerLfo.type = 'sine';
    shimmerLfo.frequency.value = 0.06;
    shimmerLfoGain.gain.value = 0.028;
    shimmerLfo.connect(shimmerLfoGain).connect(shimmerGain.gain);
    shimmerOsc.connect(shimmerGain).connect(padFilter);
    shimmerOsc.start(now);
    shimmerLfo.start(now);
    nodes.push(shimmerOsc, shimmerLfo);

    this._menuNodes = nodes;
    this._applyMenuMusicGain();
    this._scheduleMenuMotif(1400);
  }

  _scheduleMenuMotif(delayMs = 3600) {
    if (this._menuMotifTimer) clearTimeout(this._menuMotifTimer);
    this._menuMotifTimer = setTimeout(() => {
      this._menuMotifTimer = null;
      if (!this.ctx || !this.menuMusicGain) return;
      if (this.menuMusicActive && !this.muted && this.ctx.state === 'running') {
        // Solemn D-minor Himalayan flute-like motif with gentle echo
        const phrase = [293.66, 349.23, 392.0, 440.0, 392.0, 349.23, 329.63, 293.66, 261.63, 293.66];
        const freq = phrase[this._menuMotifIdx % phrase.length];
        this._menuMotifIdx += 1;
        this._playMenuNote(freq, 0, 0.065, 3.6);
        this._playMenuNote(freq, 0.68, 0.02, 2.8);
      }
      const nextMs = 3400 + Math.random() * 2200;
      this._scheduleMenuMotif(nextMs);
    }, delayMs);
  }

  _playMenuNote(freq, delay, peakVol, dur) {
    if (!this.ctx || !this.menuMusicGain || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 1.002, t);

    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(1150, t);
    flt.Q.value = 0.8;

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peakVol, t + 0.42);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(flt);
    osc2.connect(flt);
    flt.connect(g).connect(this.menuMusicGain);

    osc.start(t);
    osc2.start(t);
    osc.stop(t + dur + 0.05);
    osc2.stop(t + dur + 0.05);
  }

  _applyMenuMusicGain() {
    if (!this.ctx || !this.menuMusicGain) return;
    const target = this.menuMusicActive && !this.muted ? 0.55 : 0;
    const tc = target > 0 ? 0.75 : 0.4;
    this.menuMusicGain.gain.setTargetAtTime(target, this.ctx.currentTime, tc);
  }

  setMenuMusic(active) {
    this.menuMusicActive = !!active;
    if (this.menuMusicActive && this.unlocked && !this.menuMusicGain) {
      this._startMenuMusic();
    }
    this._applyMenuMusicGain();
  }

  /* Solemn Vande Mataram (Raag Desh, Key of D) instrumental tribute for the Epilogue Memorial & Credits.
     Features a warm tanpura drone, soft pad swells, and an expressive bansuri-style flute melody. */
  _startEndingMusic() {
    if (!this.ctx || this.endingMusicGain) return;
    const now = this.ctx.currentTime;
    const master = this.ctx.createGain();
    master.gain.value = 0;
    master.connect(this.buses.music);
    this.endingMusicGain = master;

    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 380;
    droneFilter.Q.value = 0.7;
    droneFilter.connect(master);

    const nodes = [];
    for (const [freq, type, gainVal] of [[73.42, 'sine', 0.16], [110.0, 'triangle', 0.085], [146.83, 'sine', 0.095]]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      g.gain.value = gainVal;
      osc.connect(g).connect(droneFilter);
      osc.start(now);
      nodes.push(osc);
    }
    this._endingNodes = nodes;
    this._endingStep = 0;
    this._applyEndingMusicGain();
    this._scheduleVandeMataramVerse(450);
  }

  _playBansuriNote(freq, delay, dur, peakVol = 0.11) {
    if (!this.ctx || !this.endingMusicGain || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const harm = this.ctx.createOscillator();
    const vib = this.ctx.createOscillator();
    const vibGain = this.ctx.createGain();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    harm.type = 'triangle';
    harm.frequency.setValueAtTime(freq * 2.0, t);

    vib.type = 'sine';
    vib.frequency.value = 4.9;
    vibGain.gain.setValueAtTime(0.0, t);
    vibGain.gain.linearRampToValueAtTime(freq * 0.0085, t + Math.min(0.45, dur * 0.4));
    vib.connect(vibGain);
    vibGain.connect(osc.frequency);

    const harmGain = this.ctx.createGain();
    harmGain.gain.value = 0.14;
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(1650, t);
    flt.Q.value = 0.9;

    const atk = Math.min(0.24, dur * 0.28);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peakVol, t + atk);
    g.gain.setValueAtTime(peakVol * 0.88, t + Math.max(atk, dur * 0.65));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.35);

    osc.connect(flt);
    harm.connect(harmGain).connect(flt);
    flt.connect(g).connect(this.endingMusicGain);

    osc.start(t);
    harm.start(t);
    vib.start(t);
    const stopAt = t + dur + 0.45;
    osc.stop(stopAt);
    harm.stop(stopAt);
    vib.stop(stopAt);
  }

  _playPadChord(freqs, delay, dur, peakVol = 0.032) {
    if (!this.ctx || !this.endingMusicGain || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 680;
    flt.connect(this.endingMusicGain);
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peakVol, t + 1.1);
      g.gain.setValueAtTime(peakVol * 0.9, t + Math.max(1.1, dur - 1.2));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.4);
      osc.connect(g).connect(flt);
      osc.start(t);
      osc.stop(t + dur + 0.5);
    }
  }

  _scheduleVandeMataramVerse(delayMs = 200) {
    if (this._endingTimer) clearTimeout(this._endingTimer);
    // Traditional solemn Raag Desh notes in D (Sa=D4=293.66 Hz)
    const VM_PHRASES = [
      // "Vande Mataram"
      { chord: [146.83, 220.0, 293.66], notes: [[293.66, 0.72], [329.63, 0.65], [392.0, 0.85], [440.0, 1.05], [392.0, 0.6], [440.0, 1.35]] },
      // "Vande Mataram" (higher lift)
      { chord: [196.0, 246.94, 293.66], notes: [[392.0, 0.72], [440.0, 0.65], [554.37, 0.85], [587.33, 1.05], [554.37, 0.6], [587.33, 1.45]] },
      // "Sujalam, suphalam"
      { chord: [146.83, 220.0, 369.99], notes: [[659.25, 0.75], [587.33, 0.62], [554.37, 0.62], [493.88, 0.7], [440.0, 1.15], [440.0, 0.52], [493.88, 0.58], [392.0, 0.7], [369.99, 0.62], [329.63, 0.65], [293.66, 1.25]] },
      // "Malayaja sheetalam"
      { chord: [220.0, 277.18, 329.63], notes: [[329.63, 0.58], [369.99, 0.55], [392.0, 0.58], [440.0, 0.88], [392.0, 0.55], [369.99, 0.55], [329.63, 0.95], [329.63, 0.52], [369.99, 0.52], [392.0, 0.62], [369.99, 0.55], [329.63, 0.62], [293.66, 1.35]] },
      // "Shasyashyamalam Mataram"
      { chord: [196.0, 246.94, 293.66], notes: [[293.66, 0.62], [329.63, 0.58], [392.0, 0.65], [440.0, 0.95], [392.0, 0.55], [369.99, 0.55], [329.63, 0.85], [392.0, 0.58], [440.0, 0.62], [554.37, 0.78], [587.33, 1.45]] },
      // Closing "Vande Mataram"
      { chord: [146.83, 220.0, 293.66], notes: [[554.37, 0.78], [493.88, 0.65], [440.0, 1.05], [392.0, 0.68], [440.0, 0.78], [392.0, 0.58], [369.99, 0.62], [329.63, 0.68], [293.66, 2.2]] },
    ];

    this._endingTimer = setTimeout(() => {
      this._endingTimer = null;
      if (!this.endingMusicActive || !this.ctx || !this.endingMusicGain) return;
      if (this.ctx.state !== 'running') {
        this._scheduleVandeMataramVerse(1000);
        return;
      }
      const phrase = VM_PHRASES[this._endingStep % VM_PHRASES.length];
      let t = 0;
      for (const [freq, dur] of phrase.notes) {
        this._playBansuriNote(freq, t, dur * 0.96, 0.125);
        this._playBansuriNote(freq, t + 0.52, dur * 0.65, 0.022);
        t += dur;
      }
      this._playPadChord(phrase.chord, 0, t + 0.5, 0.036);

      const isVerseEnd = (this._endingStep % VM_PHRASES.length) === VM_PHRASES.length - 1;
      this._endingStep += 1;
      this._scheduleVandeMataramVerse(Math.round((t + (isVerseEnd ? 2.6 : 0.45)) * 1000));
    }, delayMs);
  }

  _applyEndingMusicGain() {
    if (!this.ctx || !this.endingMusicGain) return;
    const target = this.endingMusicActive && !this.muted ? 0.68 : 0;
    const tc = target > 0 ? 0.8 : 0.35;
    this.endingMusicGain.gain.setTargetAtTime(target, this.ctx.currentTime, tc);
  }

  setEndingMusic(active) {
    this.endingMusicActive = !!active;
    if (this.endingMusicActive) {
      this.setMenuMusic(false);
      this.unlock();
      if (!this.endingMusicGain) this._startEndingMusic();
      else if (!this._endingTimer) this._scheduleVandeMataramVerse(350);
    } else if (this._endingTimer) {
      clearTimeout(this._endingTimer);
      this._endingTimer = null;
    }
    this._applyEndingMusicGain();
  }

  dispose() {
    if (this._menuMotifTimer) {
      clearTimeout(this._menuMotifTimer);
      this._menuMotifTimer = null;
    }
    for (const node of this._menuNodes) {
      try {
        node.stop();
      } catch {
        /* ignore */
      }
    }
    this._menuNodes = [];
    this.menuMusicGain = null;

    if (this._endingTimer) {
      clearTimeout(this._endingTimer);
      this._endingTimer = null;
    }
    for (const node of this._endingNodes) {
      try {
        node.stop();
      } catch {
        /* ignore */
      }
    }
    this._endingNodes = [];
    this.endingMusicGain = null;
  }

  updateGust(gust = 0.5) {
    if (!this.ctx || !this.windGain || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = this.windTarget * (0.65 + gust * 1.15);
    this.windGain.gain.setTargetAtTime(vol, now, 0.25);
    if (this.windFilter) {
      this.windFilter.frequency.setTargetAtTime(240 + gust * 460, now, 0.25);
    }
    if (this.howlGain && this.howlFilter) {
      const howl = Math.max(0, gust - 0.52) * this.windTarget * 0.9;
      this.howlGain.gain.setTargetAtTime(howl, now, 0.22);
      this.howlFilter.frequency.setTargetAtTime(640 + gust * 540, now, 0.28);
    }
  }

  setWind(level = 0.04, freq = 320) {
    this.windTarget = level;
    if (!this.ctx || !this.windGain) return;
    const now = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(this.muted ? 0 : level, now, 0.35);
    if (this.windFilter) this.windFilter.frequency.setTargetAtTime(freq, now, 0.35);
  }

  setMuted(flag) {
    this.muted = !!flag;
    if (this.windGain && this.ctx) {
      this.windGain.gain.setTargetAtTime(this.muted ? 0 : this.windTarget, this.ctx.currentTime, 0.1);
    }
    if (this.howlGain && this.ctx && this.muted) {
      this.howlGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
    this._applyMenuMusicGain();
    this._applyEndingMusicGain();
    if (this.onChange) this.onChange(this.muted);
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  _noise(dur, freq, vol, power = 2.5, filterType = 'lowpass') {
    if (this.muted || !this.ctx) return;
    const count = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, count, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < count; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / count, power);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(flt).connect(g).connect(this._out || this.buses.sfx);
    src.start(this.ctx.currentTime + this._when);
  }

  _tone(f1, f2, dur, vol, type = 'sine', delay = 0) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + this._when + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f1, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(this._out || this.buses.sfx);
    osc.start(t);
    osc.stop(t + dur);
  }

  /* Call every frame; sounds are placed relative to the camera. */
  setListener(camera) {
    const m = camera.matrixWorld.elements;
    this._listener.x = m[12];
    this._listener.y = m[13];
    this._listener.z = m[14];
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      const set = (param, v) => { if (param.value !== v) param.value = v; };
      set(l.positionX, m[12]); set(l.positionY, m[13]); set(l.positionZ, m[14]);
      set(l.forwardX, -m[8]); set(l.forwardY, -m[9]); set(l.forwardZ, -m[10]);
      set(l.upX, m[4]); set(l.upY, m[5]); set(l.upZ, m[6]);
    } else { // Firefox
      l.setPosition(m[12], m[13], m[14]);
      l.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6]);
    }
  }

  /* Builds the chain a sound plays through. Returns false if it would not be heard. */
  _route(name, pos, vol) {
    const range = RANGES[SOUND_RANGE[name]];
    this._out = null;
    this._when = 0;
    if (!pos && vol === 1 && !range?.echo) return true;
    const ac = this.ctx;
    const now = ac.currentTime;
    const { ref = 5, max = 80, echo = 0 } = range || {};
    const input = ac.createGain();
    let level = vol;
    let distance = 0;
    if (pos) {
      const l = this._listener;
      distance = Math.hypot(pos.x - l.x, pos.y - l.y, pos.z - l.z);
      if (!(distance < max)) return false;
      this._voices = this._voices.filter((end) => end > now);
      if (this._voices.length >= MAX_VOICES && distance > ref) return false;
      this._when = Math.min(0.5, distance / SPEED_OF_SOUND);
      this._voices.push(now + this._when + 0.5);
      level *= Math.min(1, (max - distance) / (max * 0.3)); // Fade out before the cut-off
      const air = ac.createBiquadFilter();
      air.type = 'lowpass';
      air.frequency.value = Math.max(900, 20000 * Math.exp(-distance / 70));
      if (distance > 6 && this.isBlocked?.(pos)) {
        air.frequency.value = Math.max(450, air.frequency.value * 0.3);
        level *= 0.65;
      }
      const panner = ac.createPanner();
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'inverse';
      panner.refDistance = ref;
      panner.positionX.value = pos.x;
      panner.positionY.value = pos.y;
      panner.positionZ.value = pos.z;
      input.connect(air).connect(panner).connect(this.buses.sfx);
    } else {
      input.connect(this.buses.sfx);
    }
    if (echo > 0) {
      const send = ac.createGain();
      send.gain.value = echo / (1 + distance / 120); // Echoes fade less with distance than the shot does
      input.connect(send).connect(this._echo);
    }
    input.gain.value = level;
    this._out = input;
    return true;
  }

  /* A boot landing at (x, y, z). own: the player's, heard without direction. */
  step(x, y, z, { vol = 1, own = false } = {}) {
    const sound = STEP_SOUND[this.surfaceAt?.(x, z)] || 'stepGravel';
    this.play(sound, own ? { vol } : { pos: { x, y, z }, vol });
  }

  /* A close blast (amount 0..1) dulls hearing for a moment and leaves a ring. */
  concuss(amount) {
    if (!this.ctx || this.muted || !(amount > 0)) return;
    const a = Math.min(1, amount);
    const now = this.ctx.currentTime;
    const f = this._muffle.frequency;
    f.cancelScheduledValues(now);
    f.setValueAtTime(3200 - a * 2700, now);
    f.exponentialRampToValueAtTime(20000, now + 0.9 + a * 2.4);
    this._out = this.buses.master; // The ring is in his ears, so it is not muffled
    this._tone(3900, 3700, 0.8 + a * 2, (0.008 + a * 0.025) * this.volumes.sfx ** 2);
    this._out = null;
  }

  /* pos: { x, y, z } in the world; leave it out for the player's own and interface sounds. */
  play(name, { pos = null, vol = 1, rate = 1 } = {}) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    if (name === 'enemyShot' && !pos) vol *= 0.5; // Cutscenes
    name = ALIAS[name] || name;
    if (this._route(name, pos, vol)) {
      this._rate = rate;
      if (!this._playSample(name)) this._synth(name);
    }
    this._out = null;
    this._when = 0;
    this._rate = 1;
  }

  _synth(name) {
    switch (name) {
      case 'bulletWhiz':
        // Supersonic snap past Arjun's head
        this._noise(0.075, 5200, 0.18, 2.8, 'highpass');
        this._tone(2100, 420, 0.09, 0.08, 'sawtooth');
        break;
      case 'headshot':
        // Crisp metallic helmet ping + confirmation tick
        this._tone(2400, 1450, 0.08, 0.13, 'triangle');
        this._tone(1100, 1650, 0.06, 0.09, 'sine', 0.02);
        break;
      case 'hit':
        this._tone(1150, 740, 0.055, 0.1, 'triangle');
        break;
      case 'impactRock':
        this._noise(0.08, 2800, 0.11, 3.0, 'bandpass');
        this._tone(1450, 620, 0.05, 0.04, 'sine');
        break;
      case 'impactWood':
        this._noise(0.09, 1400, 0.14, 2.6);
        this._tone(340, 140, 0.07, 0.08, 'square');
        break;
      case 'impactMetal':
        this._tone(1950, 980, 0.11, 0.08, 'triangle');
        break;
      case 'impactDirt':
        this._noise(0.11, 650, 0.12, 2.2);
        break;
      case 'impactSnow':
        this._noise(0.12, 1500, 0.13, 2.4);
        break;
      case 'weaponSwap':
        // Sling and stock, then a hand closing on the grip
        this._noise(0.09, 1300, 0.09, 2.2, 'bandpass');
        this._tone(420, 260, 0.04, 0.05, 'triangle', 0.09);
        break;
      case 'crateBreak':
        this._noise(0.26, 1600, 0.24, 1.8);
        this._tone(260, 78, 0.14, 0.16, 'sawtooth');
        break;
      case 'dryFire':
        this._tone(920, 320, 0.04, 0.08, 'square');
        break;
      case 'reload':
        this._tone(440, 520, 0.06, 0.06, 'triangle');
        this._tone(580, 760, 0.08, 0.07, 'triangle', 0.26);
        break;
      case 'shell':
        this._tone(3800, 2900, 0.03, 0.025, 'sine');
        break;
      case 'vault':
        this._noise(0.14, 520, 0.16, 2.0);
        this._tone(140, 60, 0.1, 0.1, 'sine');
        break;
      case 'grenadePin':
        this._tone(1800, 2600, 0.05, 0.08, 'triangle');
        break;
      case 'grenadeBounce':
        this._tone(950, 520, 0.045, 0.09, 'triangle');
        break;
      case 'grenadeBoom':
        this._noise(1.5, 420, 0.58, 1.8);
        this._noise(0.65, 2200, 0.28, 2.4, 'bandpass');
        this._tone(100, 24, 0.72, 0.36, 'sawtooth');
        this._tone(3800, 3400, 0.32, 0.035, 'sine', 0.08); // Subtle ear ring
        break;
      case 'radioCall':
        this._noise(0.26, 2600, 0.12, 2.0, 'bandpass');
        this._tone(960, 960, 0.09, 0.06, 'square');
        this._tone(1280, 1280, 0.09, 0.05, 'square', 0.13);
        break;
      case 'flare':
        this._noise(0.95, 3200, 0.14, 1.2, 'bandpass');
        this._tone(550, 1750, 0.75, 0.07, 'sine');
        break;
      case 'spotTick':
        this._tone(900, 1180, 0.06, 0.06, 'sine');
        break;
      case 'spotLock':
        this._tone(740, 740, 0.08, 0.08, 'triangle');
        this._tone(1108, 1108, 0.14, 0.09, 'triangle', 0.08);
        break;
      case 'hurt':
        this._noise(0.22, 650, 0.24, 2.2);
        this._tone(120, 52, 0.18, 0.16, 'sine');
        break;
      case 'checkpoint':
        this._tone(523, 523, 0.14, 0.09, 'sine');
        this._tone(659, 659, 0.18, 0.09, 'sine', 0.11);
        break;
      case 'uiClick':
        this._tone(620, 420, 0.045, 0.05, 'sine');
        break;
      case 'radio':
        this._noise(0.22, 2400, 0.09, 2.0, 'bandpass');
        this._tone(880, 880, 0.08, 0.05, 'sine');
        break;
      case 'explosion':
        this._noise(1.3, 460, 0.45, 2.0);
        this._tone(95, 28, 0.65, 0.3, 'sawtooth');
        break;
      case 'whistle':
        this._tone(2200, 500, 1.3, 0.12, 'sine');
        break;
      case 'breath':
        this._noise(0.38, 920, 0.12, 1.6, 'bandpass');
        break;
      case 'splash':
        this._noise(0.5, 1500, 0.24, 2.0, 'bandpass');
        this._noise(0.28, 420, 0.2, 2.2);
        break;
      case 'bigSplash':
        // Shell bursting under water, then the column falling back
        this._noise(0.7, 260, 0.42, 1.8);
        this._noise(1.5, 1900, 0.2, 1.2, 'bandpass');
        this._tone(80, 30, 0.4, 0.26, 'sine');
        break;
      case 'swimStroke':
        this._noise(0.3, 1100, 0.13, 1.6, 'bandpass');
        break;
      case 'gasp':
        this._noise(0.34, 1500, 0.15, 0.9, 'bandpass');
        this._noise(0.16, 700, 0.12, 1.8, 'bandpass');
        break;
      case 'mortarWhistle':
        this._tone(1950, 360, 1.55, 0.13, 'sine');
        break;
      case 'smokeHiss':
        this._noise(2.2, 2400, 0.16, 1.1, 'bandpass');
        break;
      case 'pickup':
        this._tone(580, 880, 0.09, 0.09, 'triangle');
        this._tone(880, 1180, 0.1, 0.08, 'triangle', 0.07);
        break;
      case 'bandage':
        // Crisp field-dressing cloth tear & wrapping rustle
        this._noise(0.18, 2200, 0.13, 1.8, 'bandpass');
        this._noise(0.24, 1500, 0.11, 1.6, 'bandpass');
        break;
      case 'heartbeat':
        // Rhythmic low-HP lub-dub pulse
        this._tone(68, 38, 0.14, 0.24, 'sine');
        this._tone(58, 32, 0.16, 0.18, 'sine', 0.21);
        break;
      case 'shutter':
        // Binocular recon sketch / shutter tick
        this._noise(0.055, 3600, 0.14, 3.0, 'bandpass');
        this._tone(1650, 920, 0.045, 0.08, 'triangle', 0.015);
        break;
      case 'bunkerChatter':
        // Subtle muffled distant VHF radio murmur when aiming directly at the bunker mast
        this._noise(0.45, 1650, 0.045, 1.1, 'bandpass');
        this._tone(420, 310, 0.14, 0.025, 'triangle', 0.06);
        this._tone(360, 490, 0.18, 0.022, 'triangle', 0.22);
        this._tone(2100, 1850, 0.04, 0.03, 'square', 0.42);
        break;
      case 'rocketFire':
        // Shoulder-fired RL-1 backblast WHOOSH + deep launch thump
        this._noise(0.75, 1150, 0.48, 1.35, 'bandpass');
        this._noise(0.28, 3400, 0.25, 2.2, 'highpass');
        this._tone(160, 42, 0.26, 0.34, 'sawtooth');
        break;
      case 'heliChop':
        // Rhythmic helicopter blade thump
        this._noise(0.085, 280, 0.22, 1.5, 'lowpass');
        this._tone(74, 48, 0.075, 0.11, 'sine');
        break;
      case 'heliCrash':
        // Massive tearing metal + fireball explosion
        this._noise(2.1, 380, 0.68, 1.4);
        this._noise(1.1, 1950, 0.34, 2.0, 'bandpass');
        this._tone(110, 22, 1.15, 0.42, 'sawtooth');
        break;
      case 'takedown':
        // Quiet muffled stealth takedown thud
        this._noise(0.14, 420, 0.24, 2.5);
        this._tone(95, 36, 0.14, 0.22, 'sine');
        break;
      case 'alertSting':
        // Tense low-brass discovery hit
        this._tone(145, 72, 0.55, 0.22, 'sawtooth');
        this._tone(218, 108, 0.48, 0.12, 'triangle', 0.04);
        break;
      case 'illuminationFlare':
        // Soft mortar pop + long faint descending hiss
        this._noise(0.24, 900, 0.2, 2.0);
        this._noise(1.4, 2600, 0.12, 1.0, 'bandpass');
        this._tone(420, 960, 0.65, 0.08, 'sine');
        break;
      case 'ropeGrab':
        // Brisk leather glove grip on hemp climbing rope
        this._noise(0.09, 1400, 0.14, 2.4, 'bandpass');
        this._tone(180, 90, 0.06, 0.07, 'sine');
        break;
      case 'healKit':
        // Soft gauze zip + comforting harmonic chime
        this._noise(0.18, 2200, 0.11, 1.8, 'bandpass');
        this._tone(523, 659, 0.22, 0.09, 'sine', 0.06);
        break;
      case 'orderPing':
        // Crisp tactical squad-command whistle/beep
        this._tone(880, 1180, 0.07, 0.07, 'triangle');
        break;
      case 'artyCall':
        // Friendly Bofors artillery fire-mission confirmation tone
        this._tone(660, 880, 0.12, 0.08, 'sine');
        this._tone(880, 1320, 0.18, 0.09, 'sine', 0.11);
        break;
      case 'radioDead':
        // Sudden chilling VHF channel drop into dead static hiss
        this._tone(1180, 220, 0.12, 0.1, 'square');
        this._noise(1.9, 1800, 0.12, 0.4, 'bandpass');
        break;
      case 'waveHorn':
        // Distant low brass counterattack alert horn across the saddle
        this._tone(110, 92, 0.85, 0.2, 'sawtooth');
        this._tone(164, 138, 0.72, 0.11, 'triangle', 0.08);
        break;
      case 'penWrite':
        // Soft ink-nib scratch across ruled paper
        this._noise(0.11, 3100, 0.055, 2.8, 'bandpass');
        this._noise(0.14, 2450, 0.045, 2.4, 'bandpass');
        break;
      case 'memorialChord':
        // Warm, slow, quiet tribute chord (D-A-D-F# gentle sine pad)
        this._tone(146.83, 146.83, 3.6, 0.065, 'sine', 0.0);
        this._tone(220.0, 220.0, 3.4, 0.05, 'sine', 0.12);
        this._tone(293.66, 293.66, 3.2, 0.042, 'sine', 0.28);
        this._tone(369.99, 369.99, 2.9, 0.032, 'sine', 0.45);
        break;
      default:
        break;
    }
  }
}
