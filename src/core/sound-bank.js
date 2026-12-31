/* Every generated sound: gunfire, blasts, what rounds strike, boots, the handling of a rifle, water, wind, the
   interface and the mountain echo. They are rendered once, in the background (sound-worker.js), when audio is
   first allowed to start. Whatever is heard often has several takes. `sr` is the sample rate throughout. */

const TAU = Math.PI * 2;
const { exp, random, sin, tanh } = Math;
const rand = () => random() * 2 - 1;
const vary = (spread) => 1 + rand() * spread; // 1, give or take the spread

/* ------------------------------------------------------------------ building blocks */
/* Takes sample(t) from start to end, then scales the result to a peak. In stereo, sample returns the middle of
   the picture; what it leaves in `wide` is added on the left and taken away on the right, so tails open out
   around him. */
let wide = 0;
function render(sr, seconds, sample, { peak = 0.95, stereo = false } = {}) {
  const n = Math.ceil(seconds * sr);
  const left = new Float32Array(n);
  const right = stereo ? new Float32Array(n) : left;
  const channels = stereo ? [left, right] : [left];
  let max = 1e-6;
  for (let i = 0; i < n; i++) {
    wide = 0;
    const middle = sample(i / sr);
    const side = stereo ? wide : 0;
    right[i] = middle - side;
    left[i] = middle + side;
    max = Math.max(max, Math.abs(middle) + Math.abs(side));
  }
  const fadeFrom = n * 0.8;
  for (const data of channels) {
    for (let i = 0; i < n; i++) data[i] *= (peak / max) * (i > fadeFrom ? (n - i) / (n - fadeFrom) : 1);
  }
  return { rate: sr, channels };
}

/* One-pole low-pass; call with the input and the cutoff in Hz. */
function lowpass(sr) {
  let y = 0;
  return (x, hz) => {
    const a = (TAU * hz) / sr;
    return (y += ((x - y) * a) / (1 + a * (0.5 + a / 12))); // Very nearly 1 - exp(-a), and much quicker
  };
}

/* Band-pass; call with the input, the middle of the band in Hz, and how narrow it is. */
function bandpass(sr) {
  let low = 0, band = 0;
  return (x, hz, q) => {
    const a = (Math.PI * Math.min(hz, sr / 6)) / sr;
    const f = 2 * a * (1 - (a * a) / 6);
    low += f * band;
    band += f * (x - low - band / q);
    return band / q;
  };
}

/* Noise in a narrow band is quiet; this brings it back to about the loudness it had. */
const loud = (sr, hz, q = 1) => Math.sqrt((sr * q) / (hz * 6));

/* Many small things falling, sliding or cracking between two moments. */
function grains(sr, count, { from = 0, to, time, hz, early = 1.6 }) {
  const list = Array.from({ length: count }, () => ({
    at: from + random() ** early * (to - from),
    level: 0.25 + random() ** 2 * 0.75,
    time: time * (0.5 + random()),
    hz: hz * (0.6 + random() * 0.9),
    band: bandpass(sr),
    pan: rand() * 0.7,
  })).sort((a, b) => a.at - b.at);
  return (t) => {
    let out = 0;
    for (const g of list) {
      const s = t - g.at;
      if (s < 0) break;
      if (s > g.time * 6) continue;
      const x = g.band(rand(), g.hz, 1.3) * exp(-s / g.time) * g.level * 2.6;
      out += x;
      wide += x * g.pan;
    }
    return out;
  };
}

/* Two hard things meeting: a click, a short ring, and the weight behind it.
   [when, pitch of the ring, how long it rings, pitch of the thud, level] */
function clack(sr, [at, hz, life, weight, level]) {
  const grit = bandpass(sr);
  const f = hz * vary(0.05), w = weight * vary(0.06);
  const late = at * vary(0.06);
  return (t) => {
    const s = t - late;
    if (s < 0 || s > life * 8 + 0.12) return 0;
    const tone = sin(s * TAU * f) * exp(-s / life) + sin(s * TAU * f * 1.63) * exp(-s / (life * 0.7)) * 0.6 + sin(s * TAU * f * 2.47) * exp(-s / (life * 0.5)) * 0.45;
    return level * (grit(rand(), f * 1.7, 1.2) * exp(-s / 0.0035) * 2.6 + tone * 0.4 + sin(s * TAU * w) * exp(-s / 0.016) * 0.7);
  };
}

/* Something dragged over something else: [when, how long, first pitch, last pitch, level] */
function scrape(sr, [at, time, from, to, level]) {
  const band = bandpass(sr);
  const rough = lowpass(sr);
  return (t) => {
    const s = (t - at) / time;
    if (s < 0 || s > 1) return 0;
    const grip = 0.7 + rough(rand(), 90) * 9; // It catches and slips
    return level * band(rand(), from + (to - from) * s, 1.4) * sin(Math.PI * s) * grip * 2.2;
  };
}

/* ------------------------------------------------------------------ gunfire */
const WEAPONS = {
  shotInsas: { seconds: 1.5, crack: 1.1, crackTime: 0.014, blast: [3800, 620], blastTime: 0.06, bark: 980, thump: [165, 58], thumpTime: 0.055, cycle: [0.036, 0.068], action: 0.1, drive: 1.9 },
  shotSlr: { seconds: 2, crack: 1.05, crackTime: 0.02, blast: [2700, 340], blastTime: 0.105, bark: 560, thump: [122, 43], thumpTime: 0.1, cycle: [0.045, 0.086], action: 0.07, drive: 2.5 },
  shotSmg: { seconds: 0.9, crack: 0.5, crackTime: 0.007, blast: [2200, 560], blastTime: 0.04, bark: 1250, thump: [198, 84], thumpTime: 0.034, cycle: [0.03, 0.061], action: 0.17, drive: 1.5 },
};

/* The round breaking the sound barrier, the gas behind it, the bolt running back and forward,
   then the ground around him and the open air beyond. */
function gunshot(sr, w) {
  const [crackLow, blastLow, groundLow, airLow, sideLow] = Array.from({ length: 5 }, () => lowpass(sr));
  const bark = bandpass(sr), grit = bandpass(sr);
  const pitch = vary(0.05), bite = vary(0.12), late = vary(0.07);
  let phase = 0;
  return render(sr, w.seconds, (t) => {
    const n = rand();
    const snap = ((n - crackLow(n, 1800)) * exp(-t / w.crackTime) + (t < 0.0004 ? 1.6 - t * 8000 : 0)) * w.crack * bite;
    const boom = blastLow(rand(), w.blast[1] + (w.blast[0] - w.blast[1]) * exp(-t / 0.03)) * exp(-t / w.blastTime) * 2.4;
    const voice = bark(rand(), w.bark * pitch, 2.2) * exp(-t / (w.blastTime * 0.7)) * 3.4;
    phase += ((w.thump[1] + (w.thump[0] - w.thump[1]) * exp(-t / 0.025)) * pitch * TAU) / sr;
    const body = sin(phase) * exp(-t / w.thumpTime) * 0.95;

    let metal = 0;
    for (const at of w.cycle) {
      const s = t - at * late;
      if (s > 0 && s < 0.028) metal += (grit(rand(), 4100 * pitch, 2) * 5 + sin(s * 16300) + sin(s * 24900) * 0.6) * exp(-s / 0.006) * w.action;
    }
    const ground = exp(-t / 0.12) * (1 - exp(-t / 0.01));
    const air = exp(-t / (w.seconds * 0.23)) * (1 - exp(-t / 0.04));
    const tail = groundLow(rand(), 300 + 2100 * exp(-t / 0.09)) * ground * 1.1 + airLow(rand(), 190 + 620 * exp(-t / 0.3)) * air * 1.5;
    wide = sideLow(rand(), 380 + 1700 * exp(-t / 0.14)) * (ground * 0.8 + air * 0.75);
    return tanh((snap + boom + voice + body + tail) * w.drive) * (1 - exp(-t / 0.0003)) + metal;
  }, { stereo: true });
}

/* ------------------------------------------------------------------ blasts */
/* A crack, a wall of air, the ground shaking, then what it threw up coming down again. deep: 1 is a grenade. */
function explosion(sr, { seconds, deep, stones }) {
  const [crackLow, wall, wall2, roll, roll2, sideLow, sway] = Array.from({ length: 7 }, () => lowpass(sr));
  const debris = grains(sr, stones, { from: 0.25, to: seconds * 0.8, time: 0.007, hz: 2500, early: 1.35 });
  const pitch = vary(0.07);
  let phase = 0;
  return render(sr, seconds, (t) => {
    const n = rand();
    const crack = (n - crackLow(n, 900)) * exp(-t / 0.02) * 1.1;
    const cut = 300 + 4600 * exp(-t / 0.06);
    const push = wall2(wall(rand(), cut), cut * 1.4) * exp(-t / (0.26 * deep)) * 5.5;
    phase += ((30 + (66 / deep) * exp(-t / 0.1)) * pitch * TAU) / sr;
    const punch = sin(phase) * exp(-t / (0.34 * deep)) * 1.3;
    const uneven = Math.max(0, 0.65 + sway(rand(), 8) * 22);
    const rumble = roll2(roll(rand(), 230), 230) * uneven * exp(-t / (0.62 * deep)) * (1 - exp(-t / 0.06)) * 13;
    wide = sideLow(rand(), 260 + 2200 * exp(-t / 0.16)) * exp(-t / (0.5 * deep)) * 2.2;
    return tanh((crack + push + punch + rumble) * 1.5) + debris(t) * 0.17;
  }, { peak: 0.98, stereo: true });
}

/* The motor lighting, then the rocket tearing away. */
function rocket(sr) {
  const [crackLow, wall, sideLow] = [lowpass(sr), lowpass(sr), lowpass(sr)];
  const jet = bandpass(sr);
  let phase = 0;
  return render(sr, 1.9, (t) => {
    const n = rand();
    const crack = (n - crackLow(n, 1200)) * exp(-t / 0.025);
    const push = wall(rand(), 260 + 3000 * exp(-t / 0.08)) * exp(-t / 0.2) * 2.8;
    phase += ((38 + 90 * exp(-t / 0.05)) * TAU) / sr;
    const away = 700 + 2100 * exp(-t / 0.4);
    const rush = jet(rand(), away, 0.8) * exp(-t / 0.4) * (1 - exp(-t / 0.03)) * 3;
    wide = sideLow(rand(), 400 + 1800 * exp(-t / 0.3)) * exp(-t / 0.35) * 1.3;
    return tanh((crack + push + sin(phase) * exp(-t / 0.14) + rush) * 1.5);
  }, { peak: 0.92, stereo: true });
}

/* A shell on its way down: air tearing past something that falls in pitch and grows louder. */
function whistle(sr) {
  const [tone, air] = [bandpass(sr), bandpass(sr)];
  const seconds = 2.3, high = 1700 * vary(0.08);
  let phase = 0;
  return render(sr, seconds, (t) => {
    const u = t / seconds;
    const hz = high * 0.36 ** (u ** 1.3) * (1 + sin(t * 34) * 0.007);
    phase += (hz * TAU) / sr;
    return (tone(rand(), hz, 16) * loud(sr, hz, 16) * 0.8 + sin(phase) * 0.24 + air(rand(), hz * 0.6, 1.2) * loud(sr, hz) * 0.6) * (0.28 + 0.72 * u ** 1.4) * (1 - exp(-t / 0.1));
  }, { peak: 0.6 });
}

/* A round that passes close by: the snap, then the air closing behind it. */
function nearMiss(sr) {
  const [zip, air] = [bandpass(sr), bandpass(sr)];
  const from = 3600 * vary(0.2), to = 950 * vary(0.2);
  return render(sr, 0.32, (t) => {
    const snap = t < 0.0005 ? 1.4 - t * 5600 : rand() * exp(-t / 0.003);
    const hz = to + (from - to) * exp(-t / 0.045);
    return snap + zip(rand(), hz, 5) * loud(sr, hz, 5) * exp(-(((t - 0.04) / 0.045) ** 2)) * 0.6 + air(rand(), 1500, 0.8) * exp(-t / 0.07) * 1.1;
  }, { peak: 0.34 });
}

/* A round that glances off and spins away. */
function ricochet(sr) {
  const air = bandpass(sr);
  const hz = 2900 * vary(0.25), drop = 0.35 + random() * 0.3, spin = 38 + random() * 34;
  let phase = 0;
  return render(sr, 0.75, (t) => {
    const f = hz * (1 - drop * (1 - exp(-t / 0.28)));
    phase += (f * TAU) / sr;
    const hum = 0.62 + 0.38 * sin(t * TAU * spin * (1 - t * 0.4));
    return rand() * exp(-t / 0.002) + (sin(phase) + sin(phase * 1.5) * 0.3 + air(rand(), f, 9) * 5) * hum * exp(-t / 0.2) * (1 - exp(-t / 0.006)) * 0.55;
  }, { peak: 0.3 });
}

/* ------------------------------------------------------------------ what rounds strike */
/* band: [pitch, how narrow, how long]; thud: [pitch, how long, level]; bits: [how many, over how long, pitch, level] */
const IMPACTS = {
  impactRock: { seconds: 0.45, click: 0.6, band: [2300, 1.1, 0.014], thud: [185, 0.02, 0.9], bits: [16, 0.36, 3000, 0.4] },
  impactDirt: { seconds: 0.4, click: 0.3, band: [640, 0.8, 0.032], thud: [92, 0.04, 1], bits: [24, 0.32, 1400, 0.3] },
  impactSnow: { seconds: 0.36, click: 0.12, band: [1200, 0.7, 0.036], thud: [78, 0.03, 0.4], bits: [34, 0.3, 2000, 0.26] },
  impactWood: { seconds: 0.32, click: 0.6, band: [860, 3, 0.024], thud: [225, 0.03, 1.1], bits: [8, 0.22, 2500, 0.35] },
  impactMetal: { seconds: 0.7, click: 1, band: [3700, 1.6, 0.009], thud: [310, 0.014, 0.5], bits: [3, 0.2, 4200, 0.2], ring: [[735, 1], [1337, 0.8], [2003, 0.7], [2870, 0.5], [4130, 0.4]] },
};
function impact(sr, { seconds, click, band: [hz, q, time], thud, bits, ring = [] }) {
  const band = bandpass(sr);
  const [count, over, bitHz, bitLevel] = bits;
  const falling = grains(sr, count, { from: 0.015, to: over, time: 0.004, hz: bitHz });
  const pitch = vary(0.12);
  return render(sr, seconds, (t) => {
    let out = rand() * exp(-t / 0.0015) * click;
    out += band(rand(), hz * pitch, q) * loud(sr, hz, q) * exp(-t / time) * 0.9;
    out += sin(t * TAU * thud[0] * pitch) * exp(-t / thud[1]) * thud[2];
    for (const [f, level] of ring) out += sin(t * TAU * f * pitch) * exp((-t * f) / 130) * level * 0.6;
    return out + falling(t) * bitLevel;
  }, { peak: 0.8 });
}

/* Planks giving way: one break after another. */
function splinter(sr) {
  const breaks = Array.from({ length: 7 }, (_, i) => clack(sr, [i * 0.035 + random() * 0.03, 520 + random() * 700, 0.012, 150 + random() * 90, i ? 0.3 + random() * 0.5 : 1.2]));
  const bits = grains(sr, 40, { to: 0.5, time: 0.005, hz: 2100 });
  return render(sr, 0.7, (t) => breaks.reduce((sum, b) => sum + b(t), 0) + bits(t) * 0.5, { peak: 0.5 });
}

/* ------------------------------------------------------------------ boots */
/* Heel then toe, each a thump with grains of snow or stone moving under the boot. */
const STEPS = {
  stepSnow: { seconds: 0.3, thump: 0.25, thumpHz: 68, bits: 60, bitTime: 0.005, bitHz: 1900, scuff: 0.3 },
  stepGravel: { seconds: 0.28, thump: 0.3, thumpHz: 80, click: 0.15, bits: 24, bitTime: 0.004, bitHz: 3600, scuff: 0.16 },
  stepRock: { seconds: 0.2, thump: 0.45, thumpHz: 95, click: 0.5, bits: 4, bitTime: 0.003, bitHz: 3000, scuff: 0.14 },
  stepWood: { seconds: 0.26, thump: 0.9, thumpHz: 124, click: 0.3, bits: 2, bitTime: 0.004, bitHz: 1400, scuff: 0.06 },
};
function footstep(sr, { seconds, thump, thumpHz, click = 0, bits, bitTime, bitHz, scuff }) {
  const toe = 0.075 + random() * 0.03;
  const list = Array.from({ length: bits }, () => ({
    at: (random() < 0.6 ? 0 : toe) + random() ** 1.6 * seconds * 0.55,
    level: 0.25 + random() ** 2 * 0.75,
    time: bitTime * (0.5 + random()),
    low: lowpass(sr),
    high: lowpass(sr),
    hz: bitHz * (0.6 + random() * 0.9),
  }));
  const scuffLow = lowpass(sr);
  return render(sr, seconds, (t) => {
    let out = 0;
    for (const [at, level] of [[0, 1], [toe, 0.55]]) {
      const s = t - at;
      if (s < 0) continue;
      out += sin(s * TAU * thumpHz) * exp(-s / 0.03) * thump * level;
      out += rand() * exp(-s / 0.004) * click * level;
    }
    for (const g of list) {
      const s = t - g.at;
      if (s < 0 || s > g.time * 6) continue;
      const n = g.low(rand(), g.hz * 1.6);
      out += (n - g.high(n, g.hz * 0.6)) * exp(-s / g.time) * g.level;
    }
    return out + scuffLow(rand(), bitHz) * exp(-t / (seconds * 0.25)) * scuff;
  });
}

/* ------------------------------------------------------------------ handling: see clack() and scrape() for the numbers */
const HANDLING = {
  magOut: { seconds: 0.26, clacks: [[0, 2300, 0.01, 260, 0.7]], scrapes: [[0.02, 0.13, 1700, 2900, 0.5]], peak: 0.16 },
  magIn: { seconds: 0.28, clacks: [[0.075, 1500, 0.014, 185, 1]], scrapes: [[0, 0.08, 2600, 1800, 0.45]], peak: 0.24 },
  boltBack: { seconds: 0.24, clacks: [[0.07, 2100, 0.016, 210, 0.8]], scrapes: [[0, 0.08, 1900, 3300, 0.7]], peak: 0.2 },
  boltHome: { seconds: 0.26, clacks: [[0.012, 1750, 0.02, 165, 1.2], [0.03, 2900, 0.01, 260, 0.3]], scrapes: [[0, 0.03, 3000, 2200, 0.4]], peak: 0.28 },
  reload: { seconds: 0.8, clacks: [[0, 2300, 0.01, 260, 0.6], [0.36, 1500, 0.014, 185, 1], [0.56, 1750, 0.02, 165, 1.1]], scrapes: [[0.02, 0.12, 1700, 2900, 0.5], [0.28, 0.08, 2600, 1800, 0.45], [0.48, 0.08, 1900, 3300, 0.6]], peak: 0.22 },
  weaponSwap: { seconds: 0.36, clacks: [[0.17, 1300, 0.012, 230, 0.6]], scrapes: [[0, 0.15, 700, 1300, 0.6], [0.13, 0.09, 1500, 900, 0.4]], peak: 0.17 },
  dryFire: { seconds: 0.14, clacks: [[0, 2600, 0.006, 420, 0.8], [0.014, 1800, 0.008, 300, 0.4]], peak: 0.16 },
  grenadePin: { seconds: 0.4, clacks: [[0, 3300, 0.05, 620, 0.5], [0.1, 4100, 0.07, 800, 0.35]], scrapes: [[0, 0.05, 3800, 5200, 0.3]], peak: 0.13 },
  grenadeBounce: { seconds: 0.3, clacks: [[0, 780, 0.03, 160, 1], [0.11, 860, 0.025, 170, 0.45]], peak: 0.4 },
  shell: { seconds: 0.4, clacks: [[0, 4300, 0.03, 1400, 0.6], [0.1, 4600, 0.026, 1400, 0.35], [0.17, 4450, 0.02, 1400, 0.2]], peak: 0.11, takes: 3 },
  pickup: { seconds: 0.3, clacks: [[0.08, 1900, 0.012, 260, 0.6], [0.14, 2300, 0.01, 280, 0.45]], scrapes: [[0, 0.12, 900, 1600, 0.6]], peak: 0.18 },
  vault: { seconds: 0.34, clacks: [[0.03, 300, 0.012, 85, 0.9]], scrapes: [[0, 0.2, 480, 950, 0.9]], peak: 0.26 },
  ropeGrab: { seconds: 0.24, clacks: [[0, 420, 0.008, 120, 0.5]], scrapes: [[0, 0.13, 1100, 1700, 0.8]], peak: 0.17 },
  shutter: { seconds: 0.16, clacks: [[0, 3000, 0.005, 700, 0.6], [0.045, 2500, 0.006, 600, 0.5]], peak: 0.14 },
  uiClick: { seconds: 0.06, clacks: [[0, 1700, 0.004, 520, 1]], peak: 0.07 },
  // What he hears when a round strikes home
  hit: { seconds: 0.09, clacks: [[0, 1850, 0.007, 760, 1]], peak: 0.17, takes: 3 },
  headshot: { seconds: 0.32, clacks: [[0, 1850, 0.007, 760, 1], [0.004, 2380, 0.055, 1100, 0.8]], peak: 0.24 },
};
function handle(sr, { seconds, clacks, scrapes = [], peak }) {
  const parts = [...clacks.map((c) => clack(sr, c)), ...scrapes.map((s) => scrape(sr, s))];
  return render(sr, seconds, (t) => parts.reduce((sum, part) => sum + part(t), 0), { peak });
}

/* ------------------------------------------------------------------ one of a kind */
/* A low, short push that says a man is down, without a word on the screen. */
function kill(sr) {
  let phase = 0;
  return render(sr, 0.32, (t) => {
    phase += ((74 + 96 * exp(-t / 0.03)) * TAU) / sr;
    return tanh(sin(phase) * exp(-t / 0.07) * 5) + rand() * exp(-t / 0.002) * 0.25; // Driven hard, so small speakers carry it too
  }, { peak: 0.32 });
}

/* Something hitting him, and the breath going out of him. */
function hurt(sr) {
  const [low, breath] = [lowpass(sr), bandpass(sr)];
  let phase = 0;
  return render(sr, 0.42, (t) => {
    phase += ((58 + 80 * exp(-t / 0.03)) * TAU) / sr;
    return tanh((sin(phase) * exp(-t / 0.06) + low(rand(), 700) * exp(-t / 0.03) * 3) * 1.6) + breath(rand(), 760 - t * 700, 1.8) * exp(-(((t - 0.13) / 0.07) ** 2)) * 1.6;
  }, { peak: 0.42 });
}

function heartbeat(sr) {
  const beat = (s, hz) => (s < 0 ? 0 : tanh(sin(s * TAU * hz * (1 - s * 1.6)) * exp(-s / 0.05) * 4.5));
  return render(sr, 0.5, (t) => beat(t, 62) + beat(t - 0.22, 54) * 0.75, { peak: 0.36 });
}

/* Someone pressing the key of a field radio, and the hiss before he speaks. */
function radioKey(sr) {
  const [hiss, crackle] = [bandpass(sr), lowpass(sr)];
  const key = clack(sr, [0, 1500, 0.006, 380, 1.2]), release = clack(sr, [0.25, 1300, 0.006, 340, 0.8]);
  return render(sr, 0.36, (t) => {
    const open = t < 0.25 ? 1 - exp(-t / 0.008) : exp(-(t - 0.25) / 0.012);
    const spit = crackle(rand(), 260) > 0.09 ? 1.9 : 0.8;
    return tanh(hiss(rand(), 1750, 0.9) * open * spit * 2.6 + key(t) + release(t));
  }, { peak: 0.17 });
}

/* Two soft bells */
function chime(sr, notes, peak) {
  return render(sr, 1.6, (t) => {
    let out = 0;
    for (const [at, hz] of notes) {
      const s = t - at;
      if (s > 0) out += (sin(s * TAU * hz) * exp(-s / 0.42) + sin(s * TAU * hz * 2.002) * exp(-s / 0.2) * 0.3 + sin(s * TAU * hz * 3.01) * exp(-s / 0.08) * 0.14) * (1 - exp(-s / 0.004));
    }
    return out;
  }, { peak });
}

/* Water thrown up, then falling back in drops. size: 1 is a man, 3 a shell. */
function splash(sr, { seconds, size, peak }) {
  const [mass, spray, side] = [lowpass(sr), bandpass(sr), bandpass(sr)];
  const drops = Array.from({ length: Math.round(26 * size) }, () => ({ at: 0.08 + random() ** 1.2 * seconds * 0.8, hz: 700 + random() * 1900, time: 0.006 + random() * 0.012, level: 0.1 + random() ** 2 * 0.4, pan: rand() }));
  for (const d of drops) d.level *= exp(-d.at / (0.5 * size));
  let phase = 0;
  return render(sr, seconds, (t) => {
    phase += ((40 + 70 * exp(-t / 0.06)) * TAU) / sr;
    const fall = exp(-t / (0.16 * size)) + 0.45 * exp(-(((t - 0.28 * size) / (0.16 * size)) ** 2));
    let out = mass(rand(), 260 + 900 * exp(-t / 0.05)) * exp(-t / (0.09 * size)) * 2.6 + sin(phase) * exp(-t / (0.07 * size)) * 0.5;
    out += spray(rand(), 1500 + 900 * exp(-t / 0.2), 0.7) * fall * 2.2;
    wide = side(rand(), 2100, 0.7) * fall * 1.2;
    for (const d of drops) {
      const s = t - d.at;
      if (s < 0 || s > d.time * 6) continue;
      const x = sin(s * TAU * d.hz * (1 + s * 9)) * exp(-s / d.time) * d.level;
      out += x;
      wide += x * d.pan;
    }
    return out;
  }, { peak, stereo: true });
}

/* One blade going round */
function rotorBeat(sr) {
  const [low, slap] = [lowpass(sr), bandpass(sr)];
  return render(sr, 0.17, (t) => {
    const push = sin(Math.PI * Math.min(1, t / 0.13)) ** 1.5;
    return tanh((sin(t * TAU * 58) * exp(-t / 0.05) + low(rand(), 210) * push * 5 + slap(rand(), 640, 1.1) * exp(-(((t - 0.03) / 0.022) ** 2)) * 1.6) * 1.3);
  }, { peak: 0.34 });
}

/* Metal tearing, then the fuel going up */
function wreck(sr) {
  const [low, wall, sideLow, shake] = Array.from({ length: 4 }, () => lowpass(sr));
  const groans = [310, 467, 742, 1130, 1810].map((hz) => ({ hz: hz * vary(0.1), phase: 0, level: 200 / hz + 0.2 }));
  const debris = grains(sr, 46, { from: 0.05, to: 2.2, time: 0.008, hz: 2300, early: 1.2 });
  return render(sr, 2.8, (t) => {
    const bend = 1 + shake(rand(), 24) * 7;
    let tear = 0;
    for (const g of groans) {
      g.phase += (g.hz * bend * (1 - t * 0.12) * TAU) / sr;
      tear += sin(g.phase + sin(g.phase * 1.41) * 1.6) * g.level;
    }
    const s = Math.max(0, t - 0.16);
    const blast = s ? wall(rand(), 180 + 3400 * exp(-s / 0.09)) * exp(-s / 0.45) * 4 + low(rand(), 150) * exp(-s / 0.8) * 5 : 0;
    wide = sideLow(rand(), 300 + 1500 * exp(-t / 0.3)) * exp(-t / 0.6) * 1.5;
    return tanh((tear * 0.4 * exp(-t / 0.5) + blast) * 1.5) + debris(t) * 0.3;
  }, { peak: 0.95, stereo: true });
}

/* Slaps coming back off separate rock faces, over a faint wash. */
function mountainEcho(sr) {
  const slaps = [[0.19, 1, 0.7], [0.33, 0.8, -0.8], [0.52, 0.55, 0.35], [0.78, 0.42, -0.5], [1.12, 0.28, 0.8], [1.55, 0.17, -0.2]]; // seconds, level, pan
  const channels = [-1, 1].map((side) => {
    const data = new Float32Array(Math.ceil(sr * 2.6));
    const low = lowpass(sr);
    for (let i = 0; i < data.length; i++) {
      const t = i / sr;
      let level = 0.03 * exp(-t / 0.75);
      for (const [at, gain, pan] of slaps) {
        const s = t - at;
        if (s < 0) break;
        const width = 0.02 + at * 0.045; // Later returns are more smeared
        level += Math.min(1, s / 0.004) * exp(-s / width) * gain * (0.6 + side * pan * 0.4);
      }
      data[i] = low(rand(), 3400 * exp(-t / 0.9) + 350) * level; // The far ones are duller
    }
    return data;
  });
  return { rate: sr, channels };
}

/* Eight seconds of wind, different in each ear. The end runs into the beginning, so the loop is never heard. */
function wind(sr) {
  const length = Math.round(sr * 8), join = Math.round(sr * 0.5);
  const channels = [0, 1].map(() => {
    const low = lowpass(sr);
    const data = Float32Array.from({ length: length + join }, () => low(rand(), 150) * 2.1);
    for (let i = 0; i < join; i++) data[i] = data[i] * Math.sqrt(i / join) + data[length + i] * Math.sqrt(1 - i / join);
    return data.slice(0, length);
  });
  return { rate: sr, channels };
}

/* ------------------------------------------------------------------ the whole bank */
/* [name, how many takes, how to make one], what is needed soonest first. dull: it holds nothing high enough to
   need the full sample rate. */
const dull = (make) => (sr) => make(sr / 2);
const BANK = [
  ...Object.entries(HANDLING).reverse().map(([name, spec]) => [name, spec.takes || 2, (sr) => handle(sr, spec)]),
  ['wind', 1, dull(wind)],
  ['mountainEcho', 1, mountainEcho],
  ['kill', 1, dull(kill)],
  ['checkpoint', 1, dull((sr) => chime(sr, [[0, 440], [0.13, 659.3]], 0.15))],
  ['radioCall', 3, dull(radioKey)],
  ...Object.entries(WEAPONS).map(([name, spec]) => [name, 3, (sr) => gunshot(sr, spec)]),
  ...Object.entries(STEPS).map(([name, spec]) => [name, 4, (sr) => footstep(sr, spec)]),
  ...Object.entries(IMPACTS).map(([name, spec]) => [name, 3, (sr) => impact(sr, spec)]),
  ['bulletWhiz', 4, nearMiss],
  ['ricochet', 3, ricochet],
  ['grenadeBoom', 2, dull((sr) => explosion(sr, { seconds: 2.6, deep: 1, stones: 46 }))],
  ['explosion', 2, dull((sr) => explosion(sr, { seconds: 3.6, deep: 1.7, stones: 60 }))],
  ['mortarWhistle', 2, dull(whistle)],
  ['hurt', 2, dull(hurt)],
  ['heartbeat', 1, dull(heartbeat)],
  ['crateBreak', 2, splinter],
  ['rocketFire', 2, rocket],
  ['heliChop', 3, dull(rotorBeat)],
  ['heliCrash', 1, dull(wreck)],
  ['splash', 2, (sr) => splash(sr, { seconds: 1, size: 1, peak: 0.42 })],
  ['bigSplash', 1, (sr) => splash(sr, { seconds: 2.6, size: 2.6, peak: 0.85 })],
];

/* Every take in turn: [name, { rate, channels }] */
export function* renderBank(sr) {
  for (const [name, takes, make] of BANK) for (let i = 0; i < takes; i++) yield [name, make(sr)];
}

/* Fills `sounds` (name -> interchangeable AudioBuffers) as they are made. special: { name: (buffer) => ... } for
   those that are not played like the rest. */
export function loadSounds(ctx, sounds, special) {
  const add = ([name, { rate, channels }]) => {
    const buffer = ctx.createBuffer(channels.length, channels[0].length, rate);
    channels.forEach((data, i) => buffer.copyToChannel(data, i));
    if (special[name]) special[name](buffer);
    else if (sounds.has(name)) sounds.get(name).push(buffer);
    else sounds.set(name, [buffer]);
  };
  const onThisThread = async () => {
    for (const sound of renderBank(ctx.sampleRate)) {
      add(sound);
      await new Promise((resume) => setTimeout(resume, 8));
    }
  };
  try {
    const worker = new Worker(new URL('./sound-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => add(data);
    worker.onerror = () => { // Browsers without module workers
      worker.terminate();
      if (!sounds.size) onThisThread();
    };
    worker.postMessage(ctx.sampleRate);
  } catch {
    onThisThread();
  }
}
