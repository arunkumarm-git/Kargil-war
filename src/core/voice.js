/* Browser-native per-character voice synthesis (Web Speech API).
   Gives each character distinct pitch/rate/voice selection without external MP3 files.
   Respects mute state and cancels cleanly on skip/pause/menu transitions. */
const SPEAKER_PROFILES = {
  'local shepherd': { pitch: 0.84, rate: 0.9, preferMale: true, lang: 'en-IN' },
  'havildar thapa': { pitch: 0.76, rate: 0.93, preferMale: true, lang: 'en-IN' },
  'lt. sameer rao': { pitch: 1.02, rate: 1.03, preferMale: true, lang: 'en-IN' },
  'imran (radio)': { pitch: 1.12, rate: 1.08, preferMale: true, lang: 'en-IN' },
  'battalion hq (radio)': { pitch: 0.86, rate: 0.98, preferMale: true, lang: 'en-GB' },
  'sepoy arjun singh': { pitch: 0.98, rate: 0.99, preferMale: true, lang: 'en-IN' },
  'naik joseph': { pitch: 0.9, rate: 0.96, preferMale: true, lang: 'en-IN' },
};

export class VoiceSystem {
  constructor() {
    this.supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    this.muted = false;
    this.voices = [];
    this.unlocked = false;

    if (this.supported) {
      this._refreshVoices = () => {
        this.voices = window.speechSynthesis.getVoices() || [];
      };
      this._refreshVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', this._refreshVoices);
    }
  }

  unlock() {
    this.unlocked = true;
    if (this.supported && this.voices.length === 0) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }
  }

  setMuted(flag) {
    this.muted = !!flag;
    if (this.muted) this.stop();
  }

  _pickVoice(speakerKey, profile) {
    if (!this.voices.length) return null;
    const enVoices = this.voices.filter((v) => /^en/i.test(v.lang));
    const pool = enVoices.length ? enVoices : this.voices;

    // Prefer matching locale first (e.g. Indian English for squad!)
    const byLang = pool.filter((v) => v.lang.toLowerCase().startsWith(profile.lang.toLowerCase()));
    const candidates = byLang.length ? byLang : pool;

    // Deterministically spread different characters across available voices when multiple exist
    let hash = 0;
    for (let i = 0; i < speakerKey.length; i++) hash = (hash * 31 + speakerKey.charCodeAt(i)) >>> 0;
    return candidates[hash % candidates.length];
  }

  speak(speaker = '', text = '') {
    if (!this.supported || this.muted || !text) return;
    const clean = text.replace(/\[STATIC\]/gi, '').trim();
    if (!clean) return;

    this.stop();
    const key = speaker.trim().toLowerCase();
    const profile = SPEAKER_PROFILES[key] || { pitch: 0.95, rate: 1.0, lang: 'en-IN' };

    try {
      const utter = new SpeechSynthesisUtterance(clean);
      const voice = this._pickVoice(key, profile);
      if (voice) utter.voice = voice;
      utter.lang = voice?.lang || profile.lang || 'en-IN';
      utter.pitch = profile.pitch;
      utter.rate = profile.rate;
      utter.volume = key.includes('radio') ? 0.85 : 0.95;
      window.speechSynthesis.speak(utter);
    } catch {
      /* Gracefully ignore blocked speech synthesis */
    }
  }

  stop() {
    if (!this.supported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
}
