/* Natural Neural Voice Acting System with runtime Military Radio EQ + strict Male-Only fallback.
   Primary path: plays the recorded MP3 clips (scripts/generate-voices-google.py) from assets/voice/manifest.json
   via Web Audio API (with realistic radio bandpass + static for "(Radio)" speakers).
   Fallback path: Web Speech API with strict gender filtering so male characters NEVER get female voices. */
const SPEAKER_PROFILES = {
  'local shepherd': { pitch: 0.86, rate: 0.9, preferMale: true, lang: 'en-IN' },
  'havildar thapa': { pitch: 0.94, rate: 0.98, preferMale: true, lang: 'en-US' },
  'lt. sameer rao': { pitch: 0.96, rate: 1.0, preferMale: true, lang: 'en-GB' },
  'imran (radio)': { pitch: 1.04, rate: 1.06, preferMale: true, lang: 'en-US' },
  'battalion hq (radio)': { pitch: 0.84, rate: 0.96, preferMale: true, lang: 'en-GB' },
  'sepoy arjun singh': { pitch: 0.94, rate: 1.0, preferMale: true, lang: 'en-US' },
  'naik joseph': { pitch: 0.9, rate: 0.96, preferMale: true, lang: 'en-AU' },
  'convoy driver': { pitch: 0.92, rate: 1.02, preferMale: true, lang: 'en-IE' },
  'cheetah pilot (radio)': { pitch: 1.0, rate: 1.02, preferMale: true, lang: 'en-GB' },
  'chetak pilot (radio)': { pitch: 0.92, rate: 1.04, preferMale: true, lang: 'en-IE' },
  'mi-17 pilot (radio)': { pitch: 0.86, rate: 1.0, preferMale: true, lang: 'en-AU' },
  'major kabir sen': { pitch: 0.88, rate: 0.97, preferMale: true, lang: 'en-GB' },
  'major general khanna': { pitch: 0.8, rate: 0.92, preferMale: true, lang: 'en-GB' },
  'imran': { pitch: 1.04, rate: 1.04, preferMale: true, lang: 'en-US' },
  'enemy sentry': { pitch: 0.9, rate: 1.0, preferMale: true, lang: 'en-US' },
  'enemy guard': { pitch: 0.84, rate: 0.98, preferMale: true, lang: 'en-US' },
  'enemy operator': { pitch: 1.0, rate: 1.08, preferMale: true, lang: 'en-US' },
  'enemy hq (radio)': { pitch: 0.8, rate: 1.0, preferMale: true, lang: 'en-US' },
  'enemy observer (radio)': { pitch: 0.96, rate: 1.08, preferMale: true, lang: 'en-US' },
  'naik negi': { pitch: 0.88, rate: 0.96, preferMale: true, lang: 'en-AU' },
  'sepoy rawat': { pitch: 1.0, rate: 1.02, preferMale: true, lang: 'en-GB' },
  'porter': { pitch: 0.86, rate: 0.9, preferMale: true, lang: 'en-IN' },
  'gun position (radio)': { pitch: 0.9, rate: 1.04, preferMale: true, lang: 'en-GB' },
  'enemy soldier': { pitch: 0.94, rate: 1.02, preferMale: true, lang: 'en-US' },
  'priya (note)': { pitch: 1.02, rate: 0.94, preferMale: false, lang: 'en-US' },
};

/* Unpacked clips kept ready. All of them together would take several hundred MB. */
const KEEP_DECODED = 12;

const FEMALE_VOICE_RE =
  /\b(zira|samantha|victoria|karen|moira|tessa|fiona|heera|neerja|priya|veena|susan|hazel|libby|sonia|aria|jenny|ava|emma|michelle|eva|linda|catherine|martha|female|woman|girl|siri|cortana|swara|ananya|kavya)\b/i;

const MALE_VOICE_RE =
  /\b(david|mark|george|daniel|rishi|prabhat|madhur|ravi|oliver|ryan|thomas|james|richard|guy|andrew|brian|christopher|eric|roger|steffan|liam|connor|wayne|william|mitchell|luke|abeo|chilemba|male|man)\b/i;

function normalizeKey(speaker = '', text = '') {
  const clean = String(text)
    .replace(/\[STATIC\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return `${String(speaker).trim().toLowerCase()}|${clean}`;
}

function makeSoftClipCurve(amount = 18) {
  const n = 256;
  const curve = new Float32Array(n);
  const k = amount;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

export class VoiceSystem {
  constructor(audioSystem = null) {
    this.audioSystem = audioSystem;
    this._ownCtx = null;
    this.supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    this.muted = false;
    this.voices = [];
    this.unlocked = false;
    this.speaking = false;

    this.manifest = null;
    this._manifestLoading = null;
    this._files = new Map(); // url -> Promise<ArrayBuffer | null>, the small MP3 as downloaded
    this._bufferCache = new Map(); // url -> Promise<AudioBuffer | null>, the last few played
    this._activeSource = null;
    this._activeStatic = null;
    this._activeNodes = [];
    this._radioCurve = makeSoftClipCurve(12);
    this._staticBuffer = null;

    this._reqId = 0;
    this._onEndCb = null;
    this._safetyTimer = null;

    if (this.supported) {
      this._refreshVoices = () => {
        this.voices = window.speechSynthesis.getVoices() || [];
      };
      this._refreshVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', this._refreshVoices);
    }
    this._loadManifest();
  }

  _getCtx() {
    if (this.audioSystem && this.audioSystem.ctx) return this.audioSystem.ctx;
    if (this._ownCtx) return this._ownCtx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this._ownCtx = new AC();
    return this._ownCtx;
  }

  /* Voice volume bus (falls back to the raw output if we had to open our own context). */
  _out(ctx) {
    const bus = this.audioSystem?.buses?.voice;
    return bus && bus.context === ctx ? bus : ctx.destination;
  }

  _loadManifest() {
    if (this._manifestLoading) return this._manifestLoading;
    this._manifestLoading = fetch('assets/voice/manifest.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data === 'object') {
          this.manifest = data;
          if (this.unlocked) this._prefetchAll();
        }
        return this.manifest;
      })
      .catch(() => null);
    return this._manifestLoading;
  }

  _fetchFile(url) {
    if (this._files.has(url)) return this._files.get(url);
    const p = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null)
      .then((file) => {
        if (!file) this._files.delete(url); // try again the next time it is needed
        return file;
      });
    this._files.set(url, p);
    return p;
  }

  _fetchBuffer(url) {
    const ctx = this._getCtx();
    if (!ctx) return Promise.resolve(null);
    let p = this._bufferCache.get(url);
    this._bufferCache.delete(url); // put back at the end: the one not played for longest goes first
    // decodeAudioData empties what it is given, so it gets a copy.
    p ||= this._fetchFile(url)
      .then((file) => (file ? ctx.decodeAudioData(file.slice(0)) : null))
      .catch(() => null)
      .then((buffer) => {
        if (!buffer) this._bufferCache.delete(url);
        return buffer;
      });
    this._bufferCache.set(url, p);
    if (this._bufferCache.size > KEEP_DECODED) this._bufferCache.delete(this._bufferCache.keys().next().value);
    return p;
  }

  _prefetchAll() {
    if (!this.manifest || this._prefetching) return;
    this._prefetching = true;
    // Download the clips one by one once sound is allowed (about 9 MB), so that no line starts late.
    const urls = [...new Set(Object.values(this.manifest))];
    urls.forEach((url, idx) => {
      setTimeout(() => {
        this._fetchFile(url);
      }, idx * 80);
    });
  }

  unlock() {
    this.unlocked = true;
    const ctx = this._getCtx();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (this.supported && this.voices.length === 0) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }
    if (this.manifest) this._prefetchAll();
    else this._loadManifest();
  }

  setMuted(flag) {
    this.muted = !!flag;
    if (this.muted) this.stop();
  }

  _getStaticBuffer(ctx) {
    if (this._staticBuffer && this._staticBuffer.sampleRate === ctx.sampleRate) {
      return this._staticBuffer;
    }
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._staticBuffer = buf;
    return buf;
  }

  _playClipBuffer(buffer, isRadio, reqId, finish) {
    const ctx = this._getCtx();
    if (!ctx || reqId !== this._reqId || this.muted) {
      finish();
      return;
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const nodes = [];

    if (isRadio) {
      // Authentic military VHF radio chain: tight bandpass + mid presence + subtle grit + static bed
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 360;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2800;

      const peak = ctx.createBiquadFilter();
      peak.type = 'peaking';
      peak.frequency.value = 1480;
      peak.Q.value = 1.2;
      peak.gain.value = 4.5;

      const shaper = ctx.createWaveShaper();
      shaper.curve = this._radioCurve;

      const gain = ctx.createGain();
      gain.gain.value = 0.88;

      src.connect(hp).connect(lp).connect(peak).connect(shaper).connect(gain).connect(this._out(ctx));
      nodes.push(hp, lp, peak, shaper, gain);

      // Subtle gated static hiss underneath the radio voice
      const staticSrc = ctx.createBufferSource();
      staticSrc.buffer = this._getStaticBuffer(ctx);
      staticSrc.loop = true;
      const sFilter = ctx.createBiquadFilter();
      sFilter.type = 'bandpass';
      sFilter.frequency.value = 1950;
      sFilter.Q.value = 0.8;
      const sGain = ctx.createGain();
      sGain.gain.value = 0.018;
      staticSrc.connect(sFilter).connect(sGain).connect(this._out(ctx));
      staticSrc.start();
      this._activeStatic = staticSrc;
      nodes.push(sFilter, sGain);
    } else {
      // Clean warm close-mic soldier voice
      const gain = ctx.createGain();
      gain.gain.value = 1.0;
      src.connect(gain).connect(this._out(ctx));
      nodes.push(gain);
    }

    this._activeSource = src;
    this._activeNodes = nodes;

    src.onended = () => {
      if (reqId === this._reqId) finish();
    };
    const estMs = Math.max(2000, Math.min(20000, Math.ceil(buffer.duration * 1000) + 1200));
    this._safetyTimer = setTimeout(() => {
      if (reqId === this._reqId) finish();
    }, estMs);

    try {
      src.start();
    } catch {
      finish();
    }
  }

  _pickFallbackVoice(speakerKey, profile) {
    if (!this.voices.length) return null;
    const enVoices = this.voices.filter((v) => /^en/i.test(v.lang));
    let pool = enVoices.length ? enVoices : this.voices;

    // Strictly enforce gender: NEVER assign a female voice (e.g. Zira) to a male soldier!
    if (profile.preferMale) {
      const explicitMale = pool.filter((v) => MALE_VOICE_RE.test(v.name) && !FEMALE_VOICE_RE.test(v.name));
      const nonFemale = pool.filter((v) => !FEMALE_VOICE_RE.test(v.name));
      if (explicitMale.length) pool = explicitMale;
      else if (nonFemale.length) pool = nonFemale;
    }

    const byLang = pool.filter((v) => v.lang.toLowerCase().startsWith((profile.lang || 'en').toLowerCase()));
    const candidates = byLang.length ? byLang : pool;
    let hash = 0;
    for (let i = 0; i < speakerKey.length; i++) hash = (hash * 31 + speakerKey.charCodeAt(i)) >>> 0;
    return candidates[hash % candidates.length];
  }

  _speakFallback(speakerKey, profile, cleanText, finish) {
    if (!this.supported || !cleanText) {
      finish();
      return;
    }
    try {
      const utter = new SpeechSynthesisUtterance(cleanText);
      const voice = this._pickFallbackVoice(speakerKey, profile);
      if (voice) utter.voice = voice;
      utter.lang = voice?.lang || profile.lang || 'en-US';
      utter.pitch = profile.pitch;
      utter.rate = profile.rate;
      const vol = this.audioSystem?.volumes;
      utter.volume = (speakerKey.includes('radio') ? 0.85 : 0.95) * (vol ? (vol.master * vol.voice) ** 2 : 1);

      utter.onend = finish;
      utter.onerror = finish;
      const estMaxMs = Math.max(4000, Math.min(18000, cleanText.length * 145 + 2500));
      this._safetyTimer = setTimeout(finish, estMaxMs);
      window.speechSynthesis.speak(utter);
    } catch {
      finish();
    }
  }

  speak(speaker = '', text = '', onEnd = null) {
    if (this.muted || !text) {
      this.speaking = false;
      if (onEnd) onEnd();
      return;
    }
    const clean = text.replace(/\[STATIC\]/gi, '').trim();
    if (!clean) {
      this.speaking = false;
      if (onEnd) onEnd();
      return;
    }

    this.stop();
    const reqId = ++this._reqId;
    const key = speaker.trim().toLowerCase();
    const profile = SPEAKER_PROFILES[key] || { pitch: 0.9, rate: 0.98, preferMale: true, lang: 'en-US' };
    const isRadio = key.includes('radio');

    this.speaking = true;
    this._onEndCb = onEnd;

    const finish = () => {
      if (reqId !== this._reqId) return;
      this._cleanupActive();
      this.speaking = false;
      const cb = this._onEndCb;
      this._onEndCb = null;
      if (cb) cb();
    };

    const lookup = normalizeKey(speaker, text);
    const run = async () => {
      if (!this.manifest) await this._loadManifest();
      if (reqId !== this._reqId || this.muted) return;

      const url = this.manifest ? this.manifest[lookup] : null;
      if (url) {
        const buffer = await this._fetchBuffer(url);
        if (reqId !== this._reqId || this.muted) return;
        if (buffer) {
          this._playClipBuffer(buffer, isRadio, reqId, finish);
          return;
        }
      }
      // Fallback only when a clip isn't in manifest.json yet (male-only filtered!)
      this._speakFallback(key, profile, clean, finish);
    };

    run();
  }

  _cleanupActive() {
    if (this._safetyTimer) {
      clearTimeout(this._safetyTimer);
      this._safetyTimer = null;
    }
    if (this._activeSource) {
      try {
        this._activeSource.onended = null;
        this._activeSource.stop();
        this._activeSource.disconnect();
      } catch {
        /* ignore already stopped */
      }
      this._activeSource = null;
    }
    if (this._activeStatic) {
      try {
        this._activeStatic.stop();
        this._activeStatic.disconnect();
      } catch {
        /* ignore */
      }
      this._activeStatic = null;
    }
    for (const n of this._activeNodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
    this._activeNodes = [];
  }

  isSpeaking() {
    if (this.speaking) return true;
    if (!this.supported) return false;
    return !!window.speechSynthesis.speaking;
  }

  stop() {
    this._reqId += 1;
    this._cleanupActive();
    this.speaking = false;
    this._onEndCb = null;
    if (!this.supported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
}
