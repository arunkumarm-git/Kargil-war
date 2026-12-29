/* Generated sounds: one gunshot per weapon, footsteps per surface, and the mountain echo.
   Rendered to buffers once, when audio is first unlocked. */

const rand = () => Math.random() * 2 - 1;

/* Fills a mono buffer from sample(t, i), then scales it to a common peak. */
function render(ctx, seconds, sample, peak = 0.95) {
  const sr = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(seconds * sr), sr);
  const data = buffer.getChannelData(0);
  let max = 1e-6;
  for (let i = 0; i < data.length; i++) {
    data[i] = sample(i / sr, i);
    max = Math.max(max, Math.abs(data[i]));
  }
  const fadeFrom = data.length * 0.8;
  for (let i = 0; i < data.length; i++) {
    data[i] *= (peak / max) * (i > fadeFrom ? (data.length - i) / (data.length - fadeFrom) : 1);
  }
  return buffer;
}

/* One-pole low-pass; call with the input and cutoff in Hz. */
function lowpass(sr) {
  let y = 0;
  return (x, hz) => (y += (x - y) * (1 - Math.exp((-2 * Math.PI * hz) / sr)));
}

/* Supersonic crack, muzzle blast, chest thump, then the action cycling. */
function gunshot(ctx, { seconds, crack, crackTime, blast, blastTime, thump, thumpTime, action, drive }) {
  const crackLow = lowpass(ctx.sampleRate);
  const blastLow = lowpass(ctx.sampleRate);
  const tailLow = lowpass(ctx.sampleRate);
  let phase = 0;
  return render(ctx, seconds, (t) => {
    const n = rand();
    const snap = (n - crackLow(n, 1800)) * Math.exp(-t / crackTime) * crack;
    const boom = blastLow(rand(), blast[1] + (blast[0] - blast[1]) * Math.exp(-t / 0.03)) * Math.exp(-t / blastTime) * 2.4;
    phase += ((thump[1] + (thump[0] - thump[1]) * Math.exp(-t / 0.025)) * 2 * Math.PI) / ctx.sampleRate;
    const body = Math.sin(phase) * Math.exp(-t / thumpTime) * 0.9;
    let metal = 0;
    for (const at of [0.042, 0.071]) {
      const s = t - at;
      if (s > 0) metal += (Math.sin(s * 16300) + Math.sin(s * 24900) * 0.6 + rand() * 0.5) * Math.exp(-s / 0.005) * action;
    }
    const tail = tailLow(rand(), 420) * Math.exp(-t / (seconds * 0.3)) * 0.5;
    return Math.tanh((snap + boom + body + tail) * drive) * (1 - Math.exp(-t / 0.0004)) + metal;
  });
}

/* Heel then toe, each a thump with grains of snow or stone moving under the boot. */
function footstep(ctx, { seconds, thump, thumpHz, click = 0, grains, grainTime, grainHz, scuff }) {
  const sr = ctx.sampleRate;
  const toe = 0.075 + Math.random() * 0.03;
  const list = Array.from({ length: grains }, () => ({
    at: (Math.random() < 0.6 ? 0 : toe) + Math.random() ** 1.6 * seconds * 0.55,
    level: 0.25 + Math.random() ** 2 * 0.75,
    time: grainTime * (0.5 + Math.random()),
    low: lowpass(sr),
    high: lowpass(sr),
    hz: grainHz * (0.6 + Math.random() * 0.9),
  }));
  const scuffLow = lowpass(sr);
  return render(ctx, seconds, (t) => {
    let out = 0;
    for (const [at, level] of [[0, 1], [toe, 0.55]]) {
      const s = t - at;
      if (s < 0) continue;
      out += Math.sin(s * 2 * Math.PI * thumpHz) * Math.exp(-s / 0.03) * thump * level;
      out += rand() * Math.exp(-s / 0.004) * click * level;
    }
    for (const g of list) {
      const s = t - g.at;
      if (s < 0 || s > g.time * 6) continue;
      const n = g.low(rand(), g.hz * 1.6);
      out += (n - g.high(n, g.hz * 0.6)) * Math.exp(-s / g.time) * g.level;
    }
    return out + scuffLow(rand(), grainHz) * Math.exp(-t / (seconds * 0.25)) * scuff;
  });
}

const STEPS = {
  stepSnow: { seconds: 0.3, thump: 0.25, thumpHz: 68, grains: 60, grainTime: 0.005, grainHz: 1900, scuff: 0.3 },
  stepGravel: { seconds: 0.28, thump: 0.3, thumpHz: 80, click: 0.15, grains: 24, grainTime: 0.004, grainHz: 3600, scuff: 0.16 },
  stepRock: { seconds: 0.2, thump: 0.45, thumpHz: 95, click: 0.5, grains: 4, grainTime: 0.003, grainHz: 3000, scuff: 0.14 },
  stepWood: { seconds: 0.26, thump: 0.9, thumpHz: 124, click: 0.3, grains: 2, grainTime: 0.004, grainHz: 1400, scuff: 0.06 },
};

/* name -> array of interchangeable AudioBuffers */
export function buildSounds(ctx) {
  const sounds = new Map([
    ['shotInsas', [gunshot(ctx, { seconds: 0.55, crack: 1.1, crackTime: 0.016, blast: [3600, 620], blastTime: 0.065, thump: [160, 56], thumpTime: 0.05, action: 0.07, drive: 1.7 })]],
    ['shotSlr', [gunshot(ctx, { seconds: 0.85, crack: 1.0, crackTime: 0.023, blast: [2500, 340], blastTime: 0.12, thump: [118, 42], thumpTime: 0.09, action: 0.05, drive: 2.3 })]],
    ['shotSmg', [gunshot(ctx, { seconds: 0.36, crack: 0.5, crackTime: 0.008, blast: [2000, 560], blastTime: 0.042, thump: [195, 82], thumpTime: 0.032, action: 0.14, drive: 1.3 })]],
  ]);
  for (const [name, spec] of Object.entries(STEPS)) sounds.set(name, Array.from({ length: 4 }, () => footstep(ctx, spec)));
  return sounds;
}

/* Slaps coming back off separate rock faces, over a faint wash. */
export function buildMountainEcho(ctx) {
  const sr = ctx.sampleRate;
  const buffer = ctx.createBuffer(2, Math.ceil(sr * 2.6), sr);
  const slaps = [[0.19, 1, 0.7], [0.33, 0.8, -0.8], [0.52, 0.55, 0.35], [0.78, 0.42, -0.5], [1.12, 0.28, 0.8], [1.55, 0.17, -0.2]]; // seconds, level, pan
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    const low = lowpass(sr);
    for (let i = 0; i < data.length; i++) {
      const t = i / sr;
      let level = 0.03 * Math.exp(-t / 0.75);
      for (const [at, gain, pan] of slaps) {
        const s = t - at;
        if (s < 0) continue;
        const width = 0.02 + at * 0.045; // Later returns are more smeared
        level += Math.min(1, s / 0.004) * Math.exp(-s / width) * gain * (0.6 + (ch ? pan : -pan) * 0.4);
      }
      data[i] = low(rand(), 3400 * Math.exp(-t / 0.9) + 350) * level; // The far ones are duller
    }
  }
  return buffer;
}
