/* Smoke, dust, flying stone, sparks, flame and tracers, all in one draw call.
   They are drawn from back to front. Smoke and dust cover what is behind them; flame only adds light, so a
   fireball can cool into smoke without changing how it is drawn. */
import { THREE } from './three-global.js';
import { AIR, SKY_GLSL } from './sky.js';
import { SUNLIGHT, SUN_GLSL } from './sunlight.js';
import { noiseTexture } from './ground.js';

const MAX = 720;
const STRIDE = 19;
const [PUFF, CHIP, STREAK, BURST, JET, HALO] = [0, 1, 2, 3, 4, 5];

/* How each kind moves and ages.
     grow     final size, as a multiple of the first; most of the growth comes early
     gravity  metres per second squared, negative floats up;  drag  how fast the air stops it
     wind     share of the wind it is carried by;  spin  turns per second
     rise     share of its life spent appearing;  hold  higher keeps it solid for longer;  fade  how sharply it goes
     cool     share of its life for which it glows;  smear  seconds of travel drawn as a streak
     bounce   speed kept when it hits the ground;  hug  follows the slope of the ground;  still  never moves */
const BASE = { grow: 1, gravity: 0, drag: 0, wind: 0, spin: 0, rise: 0, hold: 1, fade: 1, cool: 0, smear: 0, bounce: 0, hug: false, still: false };
const style = (shape, options) => ({ ...BASE, shape, ...options });
const STYLES = {
  dust: style(PUFF, { grow: 3.6, gravity: 0.8, drag: 4.4, wind: 0.16, spin: 0.35, rise: 0.04, fade: 1.5 }),
  haze: style(PUFF, { grow: 3, gravity: 0.1, drag: 2.2, wind: 0.3, spin: 0.08, rise: 0.12, fade: 1.6 }),
  clod: style(PUFF, { grow: 2.8, gravity: 9, drag: 1, wind: 0.05, spin: 0.5, rise: 0.03, fade: 1.3 }),
  skirt: style(PUFF, { grow: 4, gravity: 0, drag: 3.6, wind: 0.12, spin: 0.15, rise: 0.04, fade: 1.4, hug: true }),
  smoke: style(PUFF, { grow: 3.4, gravity: -0.9, drag: 1.8, wind: 0.32, spin: 0.14, rise: 0.05, fade: 1.3 }),
  fire: style(PUFF, { grow: 3.2, gravity: -2.4, drag: 4, wind: 0.2, spin: 0.3, rise: 0.02, fade: 1.15, cool: 0.5 }),
  veil: style(PUFF, { grow: 2.1, gravity: -0.02, drag: 1.3, wind: 0.03, spin: 0.04, rise: 0.09, hold: 7 }),
  chip: style(CHIP, { gravity: 9.8, drag: 0.12, spin: 4, hold: 9, bounce: 0.3 }),
  drop: style(CHIP, { gravity: 9.8, drag: 0.5, spin: 1, hold: 3, wind: 0.1 }),
  spark: style(STREAK, { grow: 0.4, gravity: 7, drag: 1, fade: 0.8, smear: 0.02, bounce: 0.45 }),
  burst: style(BURST, { grow: 1.25, still: true, fade: 0.7 }),
  jet: style(JET, { grow: 1.15, still: true, fade: 0.7 }),
  halo: style(HALO, { grow: 1.2, still: true, fade: 1.4 }),
};

/* What a round throws up. hole: how the mark it leaves looks, see decals.js. */
const IMPACTS = {
  rock: { dust: 0xb3a99b, chip: 0x7d766c, puffs: 5, chips: 6, sparks: 2, speed: 1, sfx: 'impactRock', hole: 'stone' },
  dirt: { dust: 0x927b5e, chip: 0x54452f, puffs: 6, chips: 7, sparks: 0, speed: 0.85, sfx: 'impactDirt', hole: 'earth' },
  snow: { dust: 0xe9eef4, chip: 0xdfe6ee, puffs: 7, chips: 7, sparks: 0, speed: 0.9, sfx: 'impactSnow', hole: 'snow' },
  wood: { dust: 0x9a7c52, chip: 0x8c6a3e, puffs: 3, chips: 8, sparks: 0, speed: 0.8, sfx: 'impactWood', hole: 'earth' },
  metal: { dust: 0x8d8d8a, chip: 0x3b3d3f, puffs: 1, chips: 1, sparks: 11, speed: 0.7, sfx: 'impactMetal', hole: 'stone' },
  water: { dust: 0xdfeaf0, chip: 0xd4e4ec, puffs: 5, chips: 10, sparks: 0, speed: 0.9, sfx: 'splash', hole: null },
  flesh: { dust: 0x5e1a14, chip: 0x43100c, puffs: 2, chips: 2, sparks: 0, speed: 0.5, sfx: null, hole: null },
};
export const impactOf = (surface) => IMPACTS[surface] || IMPACTS.dirt;

const UP = new THREE.Vector3(0, 1, 0);
const _colour = new THREE.Color();
const colours = new Map();
/* Screen colour to light, remembered */
export function linear(hex) {
  let c = colours.get(hex);
  if (!c) {
    _colour.setHex(hex);
    colours.set(hex, (c = [_colour.r, _colour.g, _colour.b]));
  }
  return c;
}
/* Light given off, so it can be brighter than white */
const FLASH = [15, 8.6, 3.6];
const SPARK = [16, 7.4, 2.1];

const { random } = Math;
const vary = (spread) => 1 + (random() - 0.5) * spread; // 1, give or take half the spread

const VERTEX = `
  #define USE_FOG
  ${SKY_GLSL}
  vec3 vFogW; // The lookup below reads the place from here
  ${SUN_GLSL}
  attribute vec4 iAt; // Centre, radius
  attribute vec4 iTint; // Colour, opacity
  attribute vec4 iLook; // Shape, turn, share of its life gone, heat
  attribute vec4 iPath; // Streak from tail to head, seed
  attribute vec3 iLand; // Height of the ground below it, and how that changes along x and z
  uniform vec3 uSunLight, uSkyLight, uFlashAt[3], uFlashLight[3];
  uniform float uPixels;
  varying vec2 vAt, vTurned, vTurn;
  varying vec4 vTint, vLook;
  varying vec3 vSun, vSky, vSunV, vClear, vAir;
  varying float vRise, vGlow, vLod;
  void main() {
    vTint = iTint;
    vLook = vec4(iLook.x, iLook.z, iLook.w, iPath.w);
    vAt = position.xy;
    vTurn = vec2(cos(iLook.y), sin(iLook.y));
    vTurned = vec2(vAt.x * vTurn.x - vAt.y * vTurn.y, vAt.x * vTurn.y + vAt.y * vTurn.x);
    vRise = 1.0;

    vec4 view = viewMatrix * vec4(iAt.xyz, 1.0);
    float pixel = 2.0 / (projectionMatrix[1][1] * uPixels); // Size of a pixel one metre away
    if (iLook.x > 1.5 && iLook.x < 2.5 || iLook.x > 3.5 && iLook.x < 4.5) {
      // A ribbon from tail to head that always faces the viewer
      vec3 path = (viewMatrix * vec4(iPath.xyz, 0.0)).xyz;
      vec3 dir = path / max(length(path), 0.00001);
      view.xyz -= path * (0.5 - 0.5 * vAt.x);
      vec3 side = cross(dir, view.xyz);
      side /= max(length(side), 0.00001);
      // Never thinner than a pixel: far ones fade instead of flickering
      float wide = max(iAt.w, max(-view.z, 0.0) * pixel * 0.8);
      vTint.a *= mix(iAt.w / wide, 1.0, 0.35);
      view.xyz += side * vAt.y * wide + dir * vAt.x * iAt.w;
    } else {
      float size = max(iAt.w, -view.z * pixel * 0.7);
      vTint.a *= iAt.w / size;
      view.xy += vAt * size;
      // Nothing soft shows a hard edge where it meets the ground
      vec3 corner = (vec4(view.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;
      vRise = (corner.y - iLand.x - dot(iLand.yz, corner.xz - iAt.xz)) / (iAt.w * 0.45 + 0.04);
      if (iLook.x < 0.5) {
        vTint.a *= smoothstep(iAt.w * 0.15, iAt.w * 0.9 + 0.3, -view.z); // Thins out right in front of the lens
        vLod = max(0.0, log2(56.0 * -view.z * pixel / iAt.w));
      }
    }
    if (vTint.a < 0.003) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    gl_Position = projectionMatrix * view;

    vFogW = iAt.xyz;
    vSun = uSunLight * 0.3183 * farSun() * cloudSun();
    vSunV = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
    vSky = uSkyLight;
    for (int i = 0; i < 3; i++) {
      vec3 to = uFlashAt[i] - iAt.xyz;
      vSky += min(uFlashLight[i] * 0.3183 / (dot(to, to) + 0.4), vec3(5.0));
    }
    float ahead = max(dot(normalize(iAt.xyz - cameraPosition), uSunDir), 0.0);
    vGlow = ahead * ahead * ahead * ahead * 0.8; // Thin smoke in front of the sun lights up
    vec3 air = throughAir(vec3(0.0), iAt.xyz);
    vClear = throughAir(vec3(1.0), iAt.xyz) - air;
    vAir = air;
  }`;

const FRAGMENT = `
  uniform sampler2D noiseMap;
  varying vec2 vAt, vTurned, vTurn;
  varying vec4 vTint, vLook;
  varying vec3 vSun, vSky, vSunV, vClear, vAir;
  varying float vRise, vGlow, vLod;

  vec3 flame(float t) { return vec3(1.0, 0.2 + 0.36 * t, 0.025 + 0.24 * t * t) * t * t * 8.0; }

  void main() {
    vec3 lit = vec3(0.0), glow = vec3(0.0);
    float cover = 0.0;
    float r2 = dot(vAt, vAt);
    if (vLook.x < 0.5) { // A puff: ragged from the rim inwards, and more so as it ages
      if (r2 >= 1.0) discard;
      vec2 p = vTurned * 0.22 + vLook.w * vec2(7.31, 3.17);
      vec4 a = textureLod(noiseMap, p, vLod);
      vec4 b = textureLod(noiseMap, p * 2.7 + vLook.y * 0.2, vLod + 1.4);
      float lumps = a.r * 0.62 + b.g * 0.38;
      float thick = 1.0 - r2;
      float body = thick - mix(0.14, 0.66, vLook.y) + (lumps - 0.5) * 1.7;
      body = smoothstep(0.0, 0.55, body) * smoothstep(0.0, 0.32, thick);
      cover = body * vTint.a * smoothstep(0.0, 1.0, vRise);
      if (cover < 0.004) discard;
      vec2 slope = a.ba - 0.5;
      slope = vec2(slope.x * vTurn.x + slope.y * vTurn.y, slope.y * vTurn.x - slope.x * vTurn.y);
      vec3 n = normalize(vec3(vAt * 1.05 - slope * 1.7, sqrt(thick) + 0.3));
      float sun = clamp(dot(n, vSunV) * 0.64 + 0.36, 0.0, 1.0);
      lit = vSky * (0.74 + 0.26 * dot(n, viewMatrix[1].xyz)) + vSun * (sun + vGlow * (1.4 - body));
      lit *= vTint.rgb * (0.62 + 0.76 * lumps);
      if (vLook.z > 0.0) { // Still burning inside
        float t = vLook.z * (0.2 + 1.5 * mix(a.g, b.r, 0.45)) * (0.6 + 0.4 * thick);
        lit *= 1.0 - smoothstep(0.15, 0.6, t);
        glow = flame(min(t, 1.2)) * cover;
      }
    } else if (vLook.x < 1.5) { // A chip with two faces, one of them catching the sun
      vec2 p = vTurned;
      float s = vLook.w;
      if (max(abs(p.x * (0.95 + s * 0.5) + p.y * 0.35), abs(p.y * (1.5 - s * 0.5) - p.x * 0.3)) > 0.85) discard;
      cover = vTint.a;
      lit = vTint.rgb * (vSky * 0.8 + vSun * (0.22 + 0.62 * step(0.0, p.x * 0.7 + p.y)));
    } else if (vLook.x < 2.5) { // A streak, brightest at its head
      float across = max(1.0 - vAt.y * vAt.y, 0.0), along = 0.5 + 0.5 * vAt.x;
      glow = vTint.rgb * vTint.a * across * across * along * along * (1.0 - smoothstep(0.9, 1.0, along));
    } else if (vLook.x < 3.5) { // Tongues of flame of uneven length around a hot core
      float r = sqrt(r2);
      if (r >= 1.0) discard;
      float around = atan(vTurned.y, vTurned.x) * 0.15915 + vLook.w;
      float n = textureLod(noiseMap, vec2(around * 2.0, vLook.w * 3.7), 1.0).r * 0.75 + textureLod(noiseMap, vec2(around * 5.0, vLook.w * 9.1 + r * 0.05), 1.0).g * 0.35;
      float reach = 0.16 + 0.84 * smoothstep(0.38, 0.86, n);
      float tongue = max(1.0 - r / reach, 0.0);
      float core = exp(-r2 * 26.0);
      glow = (vTint.rgb * tongue * tongue * 0.95 + vec3(1.0, 0.86, 0.62) * vTint.r * core) * vTint.a * smoothstep(0.0, 1.0, vRise);
    } else if (vLook.x < 4.5) { // Flame thrown along the barrel
      float u = 0.5 + 0.5 * vAt.x;
      float n = textureLod(noiseMap, vec2(u * 0.35 + vLook.w, vAt.y * 0.12 + vLook.w * 5.3), 1.0).r;
      float wide = (1.0 - u) * (0.3 + 1.5 * sqrt(u)) * (0.45 + 1.1 * n) * smoothstep(0.0, 0.16, u);
      float f = max(1.0 - abs(vAt.y) / max(wide, 0.02), 0.0);
      glow = vTint.rgb * vTint.a * f * sqrt(f) * (1.2 - u);
    } else { // Glow around something hot
      float f = max(1.0 - sqrt(r2), 0.0);
      glow = vTint.rgb * vTint.a * f * f / (1.0 + 22.0 * r2) * smoothstep(0.0, 1.0, vRise);
    }
    gl_FragColor = vec4((lit * vClear + vAir) * cover + glow * vClear, cover);
  }`;

export class Particles {
  constructor(scene, camera, flashes) {
    this.camera = camera;
    this.flashes = flashes;
    this.live = [];
    this.once = []; // Things drawn for a single frame
    this.spare = Array.from({ length: MAX }, () => ({ rgb: [0, 0, 0], seed: random() }));
    this.heightAt = () => 0;
    this.windX = this.windZ = 0;

    this.data = new Float32Array(MAX * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    [['iAt', 4], ['iTint', 4], ['iLook', 4], ['iPath', 4], ['iLand', 3]].reduce((offset, [name, size]) => {
      geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, offset));
      return offset + size;
    }, 0);

    this.uniforms = {
      ...AIR, ...SUNLIGHT, noiseMap: noiseTexture(),
      uFlashAt: { value: flashes.slots.map(() => new THREE.Vector3()) },
      uFlashLight: { value: flashes.slots.map(() => new THREE.Vector3()) },
    };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    }));
    this.mesh.name = 'particles';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
    this.clear();
  }

  configure({ heightAt = null } = {}) {
    this.heightAt = heightAt || (() => 0);
  }

  /* One particle. colour: a hex number, or [r, g, b] in light, which may go over 1. alpha: opacity, or strength
     for things that only glow. size: radius in metres. For bursts of flame along a barrel the velocity is
     the flame itself, from its root to its tip. delay: seconds before it appears. */
  emit(kind, x, y, z, vx, vy, vz, colour, alpha, size, life, { heat = 0, delay = 0 } = {}) {
    const p = this.spare.pop() || this._weakest();
    const s = STYLES[kind];
    p.style = s;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    const [r, g, b] = typeof colour === 'number' ? linear(colour) : colour;
    p.rgb[0] = r; p.rgb[1] = g; p.rgb[2] = b;
    p.alpha = alpha;
    p.size = size;
    p.age = -delay;
    p.fresh = true;
    p.life = life;
    p.heat = heat;
    p.turn = random() * 6.283;
    p.spin = s.spin * (random() - 0.5) * 12.57;
    p.land = -1e4;
    p.slopeX = p.slopeZ = 0;
    if ((s.shape === PUFF || size > 1) && (s.hug || y - size * s.grow * 1.3 < this.heightAt(x, z))) {
      p.land = this.heightAt(x, z);
      p.slopeX = this.heightAt(x + 0.6, z) - this.heightAt(x - 0.6, z);
      p.slopeZ = this.heightAt(x, z + 0.6) - this.heightAt(x, z - 0.6);
      p.slopeX /= 1.2;
      p.slopeZ /= 1.2;
    }
    this.live.push(p);
    return p;
  }

  /* All in use: takes the one that will be missed least. */
  _weakest() {
    const { live } = this;
    let at = 0;
    for (let k = 0, best = -1; k < 24; k++) {
      const i = Math.floor(random() * live.length);
      const gone = live[i].age / live[i].life;
      if (gone > best) [best, at] = [gone, i];
    }
    const [p] = live.splice(at, 1);
    return p;
  }

  /* A line of light for this frame only, such as a tracer. rgb: light, see linear(). */
  streak(tail, head, width, rgb, strength) {
    this.once.push([head.x, head.y, head.z, width, rgb[0] * strength, rgb[1] * strength, rgb[2] * strength, 1, STREAK, 0, 0, 0, head.x - tail.x, head.y - tail.y, head.z - tail.z, 0, -1e4, 0, 0]);
  }

  /* A soft glow for this frame only, such as a flare or a rocket motor. */
  glow(x, y, z, size, rgb, strength) {
    this.once.push([x, y, z, size, rgb[0] * strength, rgb[1] * strength, rgb[2] * strength, 1, HALO, 0, 0, 0, 0, 0, 0, 0, -1e4, 0, 0]);
  }

  distanceTo(x, y, z) {
    const c = this.camera.position;
    return Math.hypot(x - c.x, y - c.y, z - c.z);
  }

  /* Flash and gun smoke. at: the muzzle; dir: where the barrel points; size 1 is a rifle. */
  muzzle(at, dir, size = 1) {
    const { x, y, z } = at;
    const s = size * vary(0.5);
    const life = 0.034 + random() * 0.02;
    this.emit('jet', x + dir.x * 0.52 * s, y + dir.y * 0.52 * s, z + dir.z * 0.52 * s, dir.x * 0.56 * s, dir.y * 0.56 * s, dir.z * 0.56 * s, FLASH, 1, 0.1 * s, life);
    this.emit('burst', x + dir.x * 0.05, y + dir.y * 0.05, z + dir.z * 0.05, 0, 0, 0, FLASH, 0.85, 0.31 * s, life);
    this.flashes.flash(x + dir.x * 0.35, y + dir.y * 0.35 + 0.04, z + dir.z * 0.35, { power: 7 * size, range: 11, life: 0.06 });
    if (this.distanceTo(x, y, z) > 50) return;
    for (let i = 0; i < 3; i++) {
      const v = (1.1 + i * 1.7) * vary(0.5);
      this.emit('smoke', x + dir.x * 0.08, y + dir.y * 0.08, z + dir.z * 0.08, dir.x * v + (random() - 0.5) * 0.4, dir.y * v + 0.12, dir.z * v + (random() - 0.5) * 0.4,
        0xb9b4aa, 0.16, 0.05 * size * vary(0.6), 0.5 + random() * 0.5);
    }
    if (random() < 0.45) {
      const v = 7 + random() * 8;
      this.emit('spark', x, y, z, (dir.x + (random() - 0.5) * 0.5) * v, (dir.y + (random() - 0.4) * 0.5) * v, (dir.z + (random() - 0.5) * 0.5) * v, SPARK, 0.7, 0.004, 0.08 + random() * 0.1);
    }
  }

  /* A round striking something. normal: the way the surface faces; debris flies off along it. */
  impact({ x, y, z }, surface = 'rock', normal = UP) {
    const conf = impactOf(surface);
    const far = this.distanceTo(x, y, z) > 48;
    // Thrown up the slope as well as out from it
    const nx = normal.x, ny = normal.y * 0.85 + 0.25, nz = normal.z;
    const off = (spread) => (random() - 0.5) * spread;
    for (let i = 0; i < conf.puffs; i++) {
      const v = conf.speed * (1.2 + 5.5 * (i / conf.puffs)) * vary(0.4); // The quick ones run ahead, which draws a plume
      this.emit('dust', x + nx * 0.05, y + ny * 0.05, z + nz * 0.05, nx * v + off(1), ny * v + off(0.6), nz * v + off(1),
        conf.dust, 0.62, (far ? 0.13 : 0.085) * vary(0.6), 0.4 + random() * 0.45);
    }
    if (conf.puffs > 1) this.emit('haze', x, y + 0.1, z, nx * 0.7, 0.35, nz * 0.7, conf.dust, 0.24, 0.2, 1.1 + random() * 0.8);
    if (far) return;
    for (let i = 0; i < conf.chips; i++) {
      const v = conf.speed * (2 + random() * 4.5);
      this.emit(surface === 'water' ? 'drop' : 'chip', x, y, z, nx * v + off(3), ny * v + off(1.6) + 0.8, nz * v + off(3), conf.chip, 1, 0.007 + random() * random() * 0.02, 0.6 + random() * 0.5);
    }
    for (let i = 0; i < conf.sparks; i++) {
      const v = 4 + random() * 7;
      this.emit('spark', x, y, z, nx * v + off(9), ny * v + off(7), nz * v + off(9), SPARK, 1, 0.005, 0.12 + random() * 0.28);
    }
    if (conf.sparks > 6) this.emit('burst', x + nx * 0.04, y + ny * 0.04, z + nz * 0.04, 0, 0, 0, FLASH, 0.5, 0.12, 0.05);
  }

  /* A column of water thrown up; size 1 is a man falling in, 3 a shell. */
  splash(x, y, z, size = 1) {
    const tall = Math.sqrt(size);
    const n = Math.round(10 + size * 10);
    for (let i = 0; i < n; i++) {
      const a = random() * 6.283;
      const out = (0.3 + random() * 1.5) * size;
      this.emit('drop', x, y, z, Math.cos(a) * out, (2.4 + random() * 4) * tall, Math.sin(a) * out, 0xd9e8ef, 0.85, (0.014 + random() * 0.03) * tall, 0.7 + random() * 0.6);
      if (i % 2) continue;
      this.emit('clod', x + Math.cos(a) * 0.2 * size, y, z + Math.sin(a) * 0.2 * size, Math.cos(a) * out * 0.6, (1.4 + random() * 4) * tall, Math.sin(a) * out * 0.6,
        0xe6eff4, 0.6, (0.12 + random() * 0.14) * tall, 0.6 + random() * 0.6);
    }
    for (let i = 0; i < 4 * tall; i++) this.emit('haze', x, y + 0.3 * tall, z, (random() - 0.5) * 2, 0.8 * tall, (random() - 0.5) * 2, 0xe6eff4, 0.28, 0.35 * tall, 1.2 + random());
  }

  /* An explosion; size 1 is a hand grenade. A flash, flame that cools into smoke, earth thrown up,
     dust racing outwards along the ground, and haze that hangs about. */
  blast(x, y, z, size = 1, surface = 'dirt') {
    const { dust, chip } = impactOf(surface);
    const inAir = y - this.heightAt(x, z) > 2.2 * size;
    const root = Math.sqrt(size);
    const near = this.distanceTo(x, y, z) < 90;
    const around = (n, visit) => {
      for (let i = 0; i < n; i++) {
        const a = (i + random()) * (6.283 / n);
        visit(Math.cos(a), Math.sin(a), i);
      }
    };
    this.flashes.flash(x, y + 0.9 * root, z, { color: 0xff9c52, power: 150 * size, range: 34 * root, life: 0.34 });
    this.emit('burst', x, y + 0.5 * size, z, 0, 0, 0, FLASH, 1, 2 * size, 0.075);
    this.emit('halo', x, y + 0.6 * size, z, 0, 0, 0, FLASH, 0.17, 5 * size, 0.16);

    around(10, (c, s, i) => {
      const v = (2 + random() * 4.5) * root;
      this.emit('fire', x + c * 0.2 * size, y + 0.35 * size, z + s * 0.2 * size, c * v, (inAir ? (random() - 0.5) * 6 : 1.5 + random() * 6) * root, s * v,
        0x2f2a26, 0.92, 0.36 * size * vary(0.5), (0.75 + random() * 0.6) * root, { heat: 1.15 - (i % 3) * 0.14 });
    });
    around(8, (c, s) => {
      this.emit('smoke', x + c * 0.4 * size, y + 0.6 * size, z + s * 0.4 * size, c * (1 + random() * 2.4) * root, (inAir ? random() * 2 : 1.6 + random() * 3.4) * root, s * (1 + random() * 2.4) * root,
        random() < 0.5 ? 0x47423d : 0x5f5850, 0.64, 0.62 * size * vary(0.5), (2.6 + random() * 2) * root, { delay: 0.06 + random() * 0.12 });
    });
    if (near) {
      around(16, (c, s) => {
        const v = 6 + random() * 13;
        this.emit('spark', x, y + 0.4, z, c * v, (inAir ? (random() - 0.5) * 16 : 3 + random() * 12), s * v, SPARK, 1, 0.009 * root, 0.25 + random() * 0.6);
      });
    }
    if (inAir) return;

    around(7, (c, s) => {
      const v = 0.8 + random() * 1.8;
      this.emit('clod', x + c * 0.25 * size, y + 0.1, z + s * 0.25 * size, c * v * root, (6 + random() * 7) * root, s * v * root, chip, 0.9, 0.24 * size * vary(0.6), (0.9 + random() * 0.6) * root);
    });
    around(12, (c, s) => {
      const v = (7 + random() * 6) * root;
      this.emit('skirt', x + c * 0.4 * size, y + 0.3 * size, z + s * 0.4 * size, c * v, 0.25, s * v, dust, 0.5, 0.34 * size * vary(0.5), (1 + random() * 0.9) * root);
    });
    if (near) {
      around(18, (c, s) => {
        const v = (2 + random() * 6) * root;
        this.emit('chip', x, y + 0.2, z, c * v, (5 + random() * 9) * root, s * v, chip, 1, (0.018 + random() * random() * 0.06) * root, 1.2 + random() * 0.8);
      });
    }
    around(4, (c, s) => this.emit('haze', x + c * size, y + 0.8 * size, z + s * size, c * 0.8, 0.35, s * 0.8, dust, 0.26, 1.2 * size, (4 + random() * 2.5) * root, { delay: 0.3 }));
  }

  /* The cloud from a smoke grenade: fills in about two seconds and stays thick until it goes. */
  screen(x, y, z, radius, seconds) {
    const n = 26;
    for (let i = 0; i < n; i++) {
      const a = i * 2.4, out = Math.sqrt((i + 0.5) / n) * radius * 0.72;
      const delay = (i / n) * 1.5;
      const px = x + Math.cos(a) * out * 0.35, pz = z + Math.sin(a) * out * 0.35;
      const middle = 1 - out / radius; // Tallest in the middle
      this.emit('veil', px, this.heightAt(px, pz) + 0.45 + random() * 0.4, pz, Math.cos(a) * out * 0.85, 0.3 + middle * middle * (2 + random() * 3.2), Math.sin(a) * out * 0.85,
        0xd7dcdf, 0.72, radius * (0.14 + middle * 0.09 + random() * 0.05), seconds - delay, { delay });
    }
  }

  /* Burning fuel: flame that rolls upwards for a second or two and ends in black smoke. Goes with a blast. */
  fireball(x, y, z, size = 1) {
    this.flashes.flash(x, y + size * 1.5, z, { color: 0xff8a3a, power: 380 * size, range: 95, life: 1.1 });
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4 + random();
      const out = size * (1.5 + random() * 3.6);
      this.emit('fire', x, y + size * 0.4, z, Math.cos(a) * out, size * (1.6 + random() * 4.2), Math.sin(a) * out, 0x1d1917, 0.95, size * 0.52 * vary(0.5), 1.6 + random() * 1.1, { heat: 1.35 - (i % 3) * 0.12 });
    }
    for (let i = 0; i < 4; i++) {
      this.emit('smoke', x + (random() - 0.5) * size, y + size * 1.4, z + (random() - 0.5) * size, (random() - 0.5) * 2 * size, size * (1.2 + random()), (random() - 0.5) * 2 * size,
        0x1f1b19, 0.8, size * 0.7 * vary(0.4), 4.5 + random() * 2, { delay: 0.3 + random() * 0.4 });
    }
  }

  /* A field gun. at: the muzzle; dir: where the barrel points. Flame forwards and out of both sides of the
     muzzle brake, a cloud that rolls out in front, and dust beaten off the ground. */
  cannon(at, dir) {
    const { x, y, z } = at;
    const life = 0.075;
    const side = Math.hypot(dir.x, dir.z) || 1;
    const sx = dir.z / side, sz = -dir.x / side;
    this.emit('jet', x + dir.x * 1.9, y + dir.y * 1.9, z + dir.z * 1.9, dir.x * 2.1, dir.y * 2.1, dir.z * 2.1, FLASH, 1, 0.42, life);
    for (const s of [-1, 1]) {
      const vx = sx * s * 1.2 - dir.x * 0.4, vz = sz * s * 1.2 - dir.z * 0.4;
      this.emit('jet', x + vx, y, z + vz, vx, 0, vz, FLASH, 0.8, 0.26, life);
      for (let i = 0; i < 3; i++) this.emit('smoke', x + vx * 0.3, y, z + vz * 0.3, vx * (2 + i * 3), 0.3, vz * (2 + i * 3), 0xc6c1b6, 0.4, 0.26 * vary(0.5), 1.6 + random());
    }
    this.emit('burst', x, y, z, 0, 0, 0, FLASH, 0.9, 1.5, life);
    this.emit('halo', x, y, z, 0, 0, 0, FLASH, 0.12, 5, 0.12);
    this.flashes.flash(x + dir.x, y + dir.y + 0.5, z + dir.z, { power: 190, range: 45, life: 0.16 });
    for (let i = 0; i < 12; i++) {
      const v = 3 + i * 1.7;
      this.emit(i < 4 ? 'fire' : 'smoke', x, y, z, dir.x * v + (random() - 0.5) * 3, dir.y * v + (random() - 0.5) * 2, dir.z * v + (random() - 0.5) * 3,
        0xbdb8ad, 0.5, 0.36 * vary(0.5), 1.8 + random() * 1.8, { heat: i < 4 ? 0.8 : 0 });
    }
    const dust = impactOf('dirt').dust;
    for (let i = 0; i < 9; i++) {
      const a = Math.atan2(dir.x, dir.z) + (i / 8 - 0.5) * 4;
      const v = 5 + random() * 5;
      this.scuff(x + Math.sin(a) * 0.8, z + Math.cos(a) * 0.8, Math.sin(a) * v, Math.cos(a) * v, dust, 0.36, 0.4 * vary(0.5), 1.1 + random() * 0.9);
    }
  }

  /* The flame behind a rocket, for this frame only. dir: the way it flies. */
  motor(at, dir, size = 1) {
    const long = 1.7 * size * vary(0.5);
    this.streak({ x: at.x - dir.x * long, y: at.y - dir.y * long, z: at.z - dir.z * long }, at, 0.075 * size, FLASH, 1.3);
    this.glow(at.x, at.y, at.z, 1.3 * size * vary(0.3), FLASH, 0.5);
  }

  /* Smoke left behind by a rocket or a burning engine. */
  trail(x, y, z, { colour = 0xcfccc5, alpha = 0.42, size = 0.3, life = 1.6, heat = 0 } = {}) {
    this.emit(heat ? 'fire' : 'smoke', x, y, z, (random() - 0.5) * 0.7, (random() - 0.5) * 0.7, (random() - 0.5) * 0.7, colour, alpha, size * vary(0.4), life * vary(0.4), { heat });
  }

  /* The same along the way something flew since the last call, as dense at any frame rate.
     gap: metres between puffs; flown: what the last call returned, 0 to begin with. */
  wake(from, to, flown, gap, options) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const length = Math.hypot(dx, dy, dz);
    let at = gap - flown;
    for (; at <= length; at += gap) {
      const k = at / length;
      this.trail(from.x + dx * k, from.y + dy * k, from.z + dz * k, options);
    }
    return length - at + gap;
  }

  /* Loose snow or dust kicked up along the ground: a boot, or the wind under a helicopter. */
  scuff(x, z, vx, vz, colour, alpha, size, life) {
    this.emit('skirt', x, this.heightAt(x, z) + size * 0.5, z, vx, 0.2, vz, colour, alpha, size, life);
  }

  update(dt) {
    const { live, spare } = this;
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i];
      if (p.fresh) { // Shown once as it was made, or a flash could be over before anyone saw it
        p.fresh = false;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        spare.push(p);
        live[i] = live[live.length - 1];
        live.pop();
        continue;
      }
      if (p.age < 0 || p.style.still) continue;
      const s = p.style;
      if (s.drag > 0) {
        const k = Math.exp(-s.drag * dt);
        const wx = this.windX * s.wind, wz = this.windZ * s.wind;
        p.vx = wx + (p.vx - wx) * k;
        p.vy *= k;
        p.vz = wz + (p.vz - wz) * k;
      }
      p.vy -= s.gravity * dt;
      const dx = p.vx * dt, dz = p.vz * dt;
      p.x += dx;
      p.y += p.vy * dt;
      p.z += dz;
      p.turn += p.spin * dt;
      if (p.land > -1e3) {
        const lift = p.slopeX * dx + p.slopeZ * dz;
        p.land += lift;
        if (s.hug) p.y += lift;
      }
      if (s.bounce > 0 && p.vy < 0) {
        const ground = this.heightAt(p.x, p.z) + 0.01;
        if (p.y < ground) {
          p.y = ground;
          p.vy *= -s.bounce;
          p.vx *= 0.55;
          p.vz *= 0.55;
          p.spin *= 0.4;
        }
      }
    }
    this._write();
    this.once.length = 0;
  }

  _write() {
    const { live, once, data, camera, uniforms } = this;
    const m = camera.matrixWorld.elements;
    const { x: cx, y: cy, z: cz } = camera.position;
    for (const p of live) p.depth = (cx - p.x) * m[8] + (cy - p.y) * m[9] + (cz - p.z) * m[10];
    live.sort((a, b) => b.depth - a.depth);

    let n = 0;
    for (const p of live) {
      if (p.age < 0 || p.depth < -p.size * p.style.grow) continue; // Yet to appear, or behind the viewer
      const s = p.style;
      const u = p.age / p.life;
      const k = n * STRIDE;
      data[k] = p.x;
      data[k + 1] = p.y;
      data[k + 2] = p.z;
      data[k + 3] = p.size * (1 + (s.grow - 1) * (1 - (1 - u) ** 2.6));
      data[k + 4] = p.rgb[0];
      data[k + 5] = p.rgb[1];
      data[k + 6] = p.rgb[2];
      data[k + 7] = p.alpha * (u < s.rise ? u / s.rise : 1) * (1 - u ** s.hold) ** s.fade;
      data[k + 8] = s.shape;
      data[k + 9] = p.turn;
      data[k + 10] = u;
      data[k + 11] = s.cool ? p.heat * Math.max(0, 1 - u / s.cool) : 0;
      const smear = s.still ? 1 : s.smear;
      data[k + 12] = p.vx * smear;
      data[k + 13] = p.vy * smear;
      data[k + 14] = p.vz * smear;
      data[k + 15] = p.seed;
      data[k + 16] = p.land;
      data[k + 17] = p.slopeX;
      data[k + 18] = p.slopeZ;
      n++;
    }
    for (const row of once) {
      if (n >= MAX) break;
      data.set(row, n * STRIDE);
      n++;
    }

    this.mesh.visible = n > 0;
    if (!n) return;
    this.mesh.geometry.instanceCount = n;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, n * STRIDE);
    this.buffer.needsUpdate = true;
    this.flashes.slots.forEach(({ light }, i) => {
      uniforms.uFlashAt.value[i].copy(light.position);
      uniforms.uFlashLight.value[i].set(light.color.r, light.color.g, light.color.b).multiplyScalar(light.intensity);
    });
  }

  clear() {
    this.spare.push(...this.live);
    this.live.length = this.once.length = 0;
    this.data.fill(0, 0, STRIDE);
    this.mesh.geometry.instanceCount = 1; // One empty particle, so the loading screen can warm the shader up
    this.buffer.needsUpdate = true;
    this.mesh.visible = false;
  }
}
