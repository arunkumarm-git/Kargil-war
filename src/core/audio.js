/* Gesture-safe Web Audio: gunfire, impacts, footsteps, radio, wind and music.
   Sounds given a position are placed in 3D. With headphones (the default, see settings.js) each goes through
   the browser's model of a human head (HRTF), so front, back, above and below can be told apart, not only left
   and right. They fade and dull with distance, arrive late when far away, and are muffled behind a ridge, a wall
   or a rock. Loud ones echo off the mountains. */
import { loadSounds } from './sound-bank.js';

/* ref: metres at which a sound has full volume. max: metres beyond which it is not played.
   echo: how much is sent to the mountain echo. */
const RANGES = {
  gun: { ref: 14, max: 260, echo: 0.55 },
  smg: { ref: 9, max: 180, echo: 0.35 },
  blast: { ref: 22, max: 500, echo: 0.8 },
  impact: { ref: 3.5, max: 60, echo: 0.05 },
  step: { ref: 3, max: 34, echo: 0 }, // Steps give a man away before he is seen
  far: { ref: 25, max: 350, echo: 0.15 },
  voice: { ref: 6, max: 80, echo: 0.05 },
};
const SOUND_RANGE = {
  shotInsas: 'gun', shotSlr: 'gun', shotSmg: 'smg', rocketFire: 'gun',
  explosion: 'blast', grenadeBoom: 'blast', heliCrash: 'blast', flare: 'far',
  mortarWhistle: 'far', heliChop: 'far', officerWhistle: 'far', illuminationFlare: 'far',
  impactRock: 'impact', impactWood: 'impact', impactMetal: 'impact', impactDirt: 'impact', impactSnow: 'impact',
  bulletWhiz: 'impact', ricochet: 'voice', crateBreak: 'voice', grenadeBounce: 'impact', shell: 'step', smokeHiss: 'voice',
  stepSnow: 'step', stepGravel: 'step', stepRock: 'step', stepWood: 'step',
  splash: 'voice', bigSplash: 'blast', swimStroke: 'step', gasp: 'voice',
  radioCall: 'voice', hurt: 'voice', reload: 'step',
};
/* Recordings to play instead of the generated sounds, by name: shotSlr: 'assets/audio/shot_slr.wav' */
const RECORDINGS = {};
const ALIAS = { shot: 'shotInsas', enemyShot: 'shotInsas', step: 'stepGravel' };
const STEP_SOUND = { snow: 'stepSnow', gravel: 'stepGravel', rock: 'stepRock', road: 'stepRock', wood: 'stepWood', water: 'swimStroke' };
const SPEED_OF_SOUND = 343;
const MAX_VOICES = 36;
const MAX_HEAD_VOICES = 28; // The head model is work for the processor, so in a big fight the rest only go left and right
const BEHIND = 0.6; // How much of the treble is lost directly behind him. Helps to tell back from front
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
    this.samples = new Map(); // name -> interchangeable AudioBuffers, from sound-bank.js
    this.recordings = new Map(); // The same, from RECORDINGS; these come first
    this.isBlocked = null; // (pos, ear) => how much of a sound something between them takes away: 0 nothing, 1 a ridge
    this.headphones = true;
    this.surfaceAt = null; // (x, z) => 'snow' | 'gravel' | 'rock' | 'road' | 'wood'
    this._listener = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: -1 }; // Where his head is, and which way it faces
    this._voices = []; // Positioned sounds: { pos, air, clear, head, busy, end }
    this._voice = null; // The one being started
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
      loadSounds(this.ctx, this.samples, {
        mountainEcho: (echo) => (this._echo.buffer = echo),
        wind: (wind) => this._startWind(wind),
      });
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      this._startMenuMusic();
      this.unlocked = true;
      this._loadRecordings();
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

    this._hiss = this.ctx.createBuffer(1, this.ctx.sampleRate * 3, this.ctx.sampleRate);
    const hiss = this._hiss.getChannelData(0);
    for (let i = 0; i < hiss.length; i++) hiss[i] = Math.random() * 2 - 1;

    // The browser reads its head model when it is first asked for. Until then such sounds would be silent
    this._headModel = this.ctx.createPanner();
    this._headModel.panningModel = 'HRTF';

    this._echo = this.ctx.createConvolver();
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

  async _loadRecordings() {
    await Promise.all(Object.entries(RECORDINGS).map(async ([name, url]) => {
      try {
        const response = await fetch(url);
        if (response.ok) this.recordings.set(name, [await this.ctx.decodeAudioData(await response.arrayBuffer())]);
      } catch {
        /* The generated sound stays */
      }
    }));
  }

  _playSample(name, vol = 0.85) {
    const takes = this.recordings.get(name) || this.samples.get(name);
    if (!this.ctx || !takes || this.muted) return false;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = takes[Math.floor(Math.random() * takes.length)];
      src.playbackRate.value = (0.95 + Math.random() * 0.1) * this._rate;
      const g = this.ctx.createGain();
      g.gain.value = vol;
      src.connect(g).connect(this._out || this.buses.sfx);
      src.start(this.ctx.currentTime + this._when);
      if (this._voice) this._voice.end = this.ctx.currentTime + this._when + src.buffer.duration / src.playbackRate.value;
      return true;
    } catch {
      return false;
    }
  }

  /* Two layers of the same wind: a low body, and a howl that rises with the gusts. */
  _startWind(buffer) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 320;
    filter.Q.value = 0.7;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(this.muted ? 0 : this.windTarget, this.ctx.currentTime, 0.6);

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

  /* Hiss that dies away; the higher the power, the sooner. */
  _noise(dur, freq, vol, power = 2.5, filterType = 'lowpass') {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + this._when;
    const src = this.ctx.createBufferSource();
    src.buffer = this._hiss;
    src.loop = true;
    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueCurveAtTime(Float32Array.from({ length: 24 }, (_, i) => vol * (1 - i / 23) ** power), t, dur);
    src.connect(flt).connect(g).connect(this._out || this.buses.sfx);
    src.start(t, Math.random() * 2);
    src.stop(t + dur);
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

  /* Call every frame. Sounds are heard the way the camera faces, from `ear`: Arjun's head while he is played,
     so that whoever stands beside him is heard beside him. Without it, from the camera itself. */
  setListener(camera, ear = null) {
    const m = camera.matrixWorld.elements;
    const at = this._listener;
    at.x = ear ? ear.x : m[12];
    at.y = ear ? ear.y : m[13];
    at.z = ear ? ear.z : m[14];
    at.fx = -m[8];
    at.fy = -m[9];
    at.fz = -m[10];
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this._voices = this._voices.filter((v) => v.end > now);
    for (const v of this._voices) v.air.frequency.setTargetAtTime(this._treble(v), now, 0.04); // He may have turned round
    const l = this.ctx.listener;
    if (l.positionX) {
      const set = (param, v) => { if (param.value !== v) param.value = v; };
      set(l.positionX, at.x); set(l.positionY, at.y); set(l.positionZ, at.z);
      set(l.forwardX, -m[8]); set(l.forwardY, -m[9]); set(l.forwardZ, -m[10]);
      set(l.upX, m[4]); set(l.upY, m[5]); set(l.upZ, m[6]);
    } else { // Firefox
      l.setPosition(at.x, at.y, at.z);
      l.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6]);
    }
  }

  /* Up to which frequency a positioned sound is heard now. */
  _treble({ pos, clear }) {
    const l = this._listener;
    const dx = pos.x - l.x, dy = pos.y - l.y, dz = pos.z - l.z;
    const ahead = (dx * l.fx + dy * l.fy + dz * l.fz) / Math.max(0.5, Math.hypot(dx, dy, dz));
    return Math.max(450, clear * (1 - Math.max(0, -ahead) * BEHIND));
  }

  /* Builds the chain a sound plays through. Returns false if it would not be heard. */
  _route(name, pos, vol) {
    const range = RANGES[SOUND_RANGE[name]];
    this._out = null;
    this._voice = null;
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
      let busy = 0, heads = 0;
      for (const v of this._voices) {
        if (v.busy > now) busy += 1;
        if (v.head && v.end > now) heads += 1;
      }
      if (busy >= MAX_VOICES && distance > ref) return false;
      this._when = Math.min(0.5, distance / SPEED_OF_SOUND);
      level *= Math.min(1, (max - distance) / (max * 0.3)); // Fade out before the cut-off
      const blocked = (distance > 2 && this.isBlocked?.(pos, l)) || 0;
      level *= 1 - blocked * 0.35;
      const air = ac.createBiquadFilter();
      air.type = 'lowpass';
      const head = this.headphones && (heads < MAX_HEAD_VOICES || distance < ref);
      const start = now + this._when;
      const voice = this._voice = {
        pos: { x: pos.x, y: pos.y, z: pos.z },
        air,
        clear: Math.max(900, 20000 * Math.exp(-distance / 70)) * (1 - blocked * 0.7), // Before he turns his back on it
        head,
        busy: start + 0.5,
        end: start + 2.5, // _playSample knows better
      };
      this._voices.push(voice);
      air.frequency.value = this._treble(voice);
      const panner = ac.createPanner();
      panner.panningModel = head ? 'HRTF' : 'equalpower';
      panner.channelCount = 1; // A sound from one place. The stereo takes of guns and blasts would blur where that is
      panner.channelCountMode = 'explicit';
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
    this.onConcuss?.(amount);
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
    this._voice = null;
    this._when = 0;
    this._rate = 1;
  }

  /* Sounds simple enough to make as they are played. Everything else comes from sound-bank.js. */
  _synth(name) {
    switch (name) {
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
      case 'radio':
        this._noise(0.22, 2400, 0.09, 2.0, 'bandpass');
        this._tone(880, 880, 0.08, 0.05, 'sine');
        break;
      case 'whistle':
        this._tone(2200, 500, 1.3, 0.12, 'sine');
        break;
      case 'breath':
        this._noise(0.38, 920, 0.12, 1.6, 'bandpass');
        break;
      case 'swimStroke':
        this._noise(0.3, 1100, 0.13, 1.6, 'bandpass');
        break;
      case 'gasp':
        this._noise(0.34, 1500, 0.15, 0.9, 'bandpass');
        this._noise(0.16, 700, 0.12, 1.8, 'bandpass');
        break;
      case 'smokeHiss':
        this._noise(2.2, 2400, 0.16, 1.1, 'bandpass');
        break;
      case 'bandage':
        // Crisp field-dressing cloth tear & wrapping rustle
        this._noise(0.18, 2200, 0.13, 1.8, 'bandpass');
        this._noise(0.24, 1500, 0.11, 1.6, 'bandpass');
        break;
      case 'bunkerChatter':
        // Subtle muffled distant VHF radio murmur when aiming directly at the bunker mast
        this._noise(0.45, 1650, 0.045, 1.1, 'bandpass');
        this._tone(420, 310, 0.14, 0.025, 'triangle', 0.06);
        this._tone(360, 490, 0.18, 0.022, 'triangle', 0.22);
        this._tone(2100, 1850, 0.04, 0.03, 'square', 0.42);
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
      case 'officerWhistle':
        // Two blasts on a whistle, far away: the enemy starts an attack
        for (const at of [0, 0.58]) {
          this._tone(2480, 2390, 0.4, 0.05, 'sine', at);
          this._tone(2610, 2520, 0.4, 0.035, 'sine', at);
        }
        break;
      case 'penWrite':
        // A pencil on ruled paper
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
