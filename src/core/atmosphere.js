/* Light, air and weather for each time of day. */
import { THREE } from './three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { disposeObject } from './model-loader.js';
import { AIR, createClouds, createDome, createStars, createSurroundings, projectSky } from './sky.js';
import { SUNLIGHT } from './sunlight.js';
import { createMist, createSnowfall, createSpindrift } from './weather.js';

/* Colours are light, not paint: linear red, green, blue, and they can go over 1.
     sun      what falls on a surface facing it; divide by 3.14 for the brightness of white paper there
     zenith, horizon, glow    the sky overhead, along the skyline, and on the skyline under the sun
     halo     extra light around the sun;  disc  the sun or moon itself
     valley   haze lying in low ground
     density, thinning        how thick the haze is, and how fast it thins with height
     shafts   strength of light shafts;  cloudShade  how much passing clouds dim the sun
   grade works on the film's own even scale: slope, offset and power for red, green and blue.
   Azimuth 180 is the way most missions walk. The mountains hide a badly placed sun completely, so before
   moving one, work out how much of the map it still reaches (bakeSunMap gives the shadow over any ground). */
const NEUTRAL = { slope: [1, 1, 1], offset: [0, 0, 0], power: [1.1, 1.1, 1.1], saturation: 1.12, vignette: 0.24, bloom: 1, occlusion: 1 };

export const ATMOSPHERE_PRESETS = {
  // Clear mountain day
  day: {
    elevation: 48, azimuth: 52, disc: 0.9, cover: 0.45,
    mist: 14, snow: 0, drift: 10, dust: [0.92, 0.80, 0.62], ground: [0.27, 0.24, 0.20],
    look: {
      sun: [5.5, 4.95, 4.15], zenith: [0.085, 0.175, 0.395], horizon: [0.47, 0.59, 0.75], glow: [0.86, 0.85, 0.81], halo: [1.7, 1.45, 1.1],
      disc: [55, 48, 38], valley: [0.58, 0.65, 0.73], density: 0.0029, thinning: 0.05, exposure: 1, shafts: 0.55, cloudShade: 0.55, stars: 0,
      grade: { ...NEUTRAL, slope: [1.01, 1, 0.985], offset: [-0.004, 0, 0.006] },
    },
  },
  // Low warm sun, long shadows
  goldenHour: {
    elevation: 19, azimuth: 272, disc: 1.1, cover: 0.48,
    mist: 22, snow: 0, drift: 12, dust: [1.0, 0.84, 0.62], ground: [0.27, 0.24, 0.20],
    look: {
      sun: [6.2, 4.1, 2.25], zenith: [0.085, 0.145, 0.29], horizon: [0.37, 0.41, 0.50], glow: [1.12, 0.80, 0.53], halo: [2.6, 1.55, 0.78],
      disc: [70, 44, 22], valley: [0.60, 0.53, 0.48], density: 0.0032, thinning: 0.055, exposure: 1.12, shafts: 0.85, cloudShade: 0.4, stars: 0,
      grade: { ...NEUTRAL, slope: [1.02, 1, 0.97], offset: [-0.008, 0, 0.012], saturation: 1.08, vignette: 0.28 },
    },
  },
  // First sun over the ridges, air still cold
  dawn: {
    elevation: 25, azimuth: 36, disc: 1.1, cover: 0.46,
    mist: 30, snow: 900, drift: 14, dust: [1, 1, 1], ground: [0.33, 0.31, 0.28],
    look: {
      sun: [5.5, 4.05, 2.7], zenith: [0.09, 0.16, 0.32], horizon: [0.38, 0.45, 0.56], glow: [1.0, 0.81, 0.63], halo: [2.2, 1.5, 0.9],
      disc: [62, 44, 27], valley: [0.52, 0.55, 0.61], density: 0.0034, thinning: 0.055, exposure: 1.12, shafts: 0.8, cloudShade: 0.35, stars: 0,
      grade: { ...NEUTRAL, slope: [1, 1, 0.99], offset: [-0.010, -0.002, 0.012], saturation: 1.05, vignette: 0.28 },
    },
  },
  // Light enough to see by, the sun still behind the ridges
  firstLight: {
    elevation: 25, azimuth: 118, disc: 1.1, cover: 0.46,
    mist: 26, snow: 650, drift: 14, dust: [1, 1, 1], ground: [0.33, 0.31, 0.28],
    look: {
      sun: [1.5, 1.42, 1.4], zenith: [0.060, 0.105, 0.215], horizon: [0.25, 0.305, 0.40], glow: [0.86, 0.60, 0.42], halo: [0.30, 0.20, 0.13],
      disc: [0, 0, 0], valley: [0.27, 0.31, 0.38], density: 0.0036, thinning: 0.055, exposure: 1.3, shafts: 0.15, cloudShade: 0.3, stars: 0.1,
      grade: { ...NEUTRAL, slope: [1, 1, 1.01], offset: [-0.010, -0.001, 0.014], saturation: 1.0, vignette: 0.30 },
    },
  },
  // Last light, with the first stars out
  dusk: {
    elevation: 17, azimuth: 274, disc: 1.15, cover: 0.48,
    mist: 26, snow: 700, drift: 16, dust: [1, 1, 1], ground: [0.33, 0.31, 0.28],
    look: {
      sun: [5.0, 2.75, 1.4], zenith: [0.050, 0.085, 0.185], horizon: [0.20, 0.225, 0.32], glow: [0.86, 0.48, 0.30], halo: [2.0, 0.95, 0.42],
      disc: [60, 28, 11], valley: [0.31, 0.29, 0.34], density: 0.0036, thinning: 0.05, exposure: 1.4, shafts: 0.8, cloudShade: 0.3, stars: 0.35,
      grade: { ...NEUTRAL, slope: [1.02, 1, 0.985], offset: [-0.012, -0.002, 0.018], saturation: 1.04, vignette: 0.32 },
    },
  },
  // High moon on snow
  night: {
    elevation: 42, azimuth: 118, disc: 1.3, moon: true, cover: 0.40,
    mist: 22, snow: 650, drift: 14, dust: [1, 1, 1], ground: [0.33, 0.31, 0.28],
    look: {
      sun: [0.41, 0.51, 0.66], zenith: [0.018, 0.033, 0.072], horizon: [0.056, 0.083, 0.128], glow: [0.078, 0.104, 0.148], halo: [0.12, 0.15, 0.19],
      disc: [1.7, 1.75, 1.7], valley: [0.064, 0.089, 0.128], density: 0.0046, thinning: 0.05, exposure: 1.55, shafts: 0.25, cloudShade: 0.35, stars: 1,
      grade: { ...NEUTRAL, slope: [0.98, 1, 1.03], offset: [-0.008, 0, 0.014], power: [1.06, 1.06, 1.06], saturation: 0.92, vignette: 0.34 },
    },
  },
  // Blowing snow, no real sun
  storm: {
    elevation: 34, azimuth: 280, disc: 2.2, cover: 0.68,
    mist: 34, snow: 2600, drift: 30, dust: [1, 1, 1], ground: [0.48, 0.48, 0.48],
    look: {
      sun: [1.45, 1.5, 1.55], zenith: [0.27, 0.30, 0.345], horizon: [0.40, 0.44, 0.485], glow: [0.47, 0.50, 0.53], halo: [0.16, 0.165, 0.17],
      disc: [0.5, 0.5, 0.5], valley: [0.43, 0.47, 0.51], density: 0.0076, thinning: 0.036, exposure: 1, shafts: 0.1, cloudShade: 0.25, stars: 0,
      grade: { ...NEUTRAL, slope: [0.99, 1, 1.01], offset: [-0.006, 0, 0.008], saturation: 0.9, vignette: 0.32 },
    },
  },
  // A warm, quiet morning at home. The sun comes past the courtyard tree and in under the veranda roof
  memorial: {
    elevation: 27, azimuth: 302, disc: 1.0, cover: 0.42,
    mist: 0, snow: 0, drift: 0, dust: [1, 0.9, 0.74], ground: [0.38, 0.31, 0.23],
    look: {
      sun: [5.4, 4.25, 2.95], zenith: [0.105, 0.195, 0.40], horizon: [0.47, 0.56, 0.68], glow: [1.08, 0.90, 0.69], halo: [1.9, 1.4, 0.9],
      disc: [55, 42, 27], valley: [0.66, 0.65, 0.63], density: 0.0019, thinning: 0.08, exposure: 1.06, shafts: 0.6, cloudShade: 0.2, stars: 0,
      grade: { ...NEUTRAL, slope: [1.02, 1, 0.975], saturation: 1.1, vignette: 0.26 },
    },
  },
};

/* Halfway points between two looks: numbers, lists and objects of them. */
const blend = (a, b, share) => {
  if (typeof a === 'number') return a + (b - a) * share;
  if (Array.isArray(a)) return a.map((v, i) => blend(v, b[i], share));
  return Object.fromEntries(Object.keys(a).map((k) => [k, blend(a[k], b[k], share)]));
};

const FOG_SCALE = 0.65; // Chapters give densities for haze that starts at the lens; this haze starts further out
const SUN_REACH = 160; // How far towards the sun something can stand and still throw its shadow here
const SHADOWS = { medium: { half: 42, size: 1024, ahead: 13 }, high: { half: 46, size: 2048, ahead: 15 } };

export class AtmosphereSystem {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'atmosphere';
    this.scene.add(this.group);
    this.pmrem = new THREE.PMREMGenerator(renderer);

    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.sunRayColor = new THREE.Color();
    this.sunRaysStrength = 0;
    this.activeGrade = { ...NEUTRAL };
    this.currentPreset = 'goldenHour';
    this.sunLight = null; // Sun or moon
    this.skyLight = null; // Everything else the sky gives
    this.dome = this.stars = this.clouds = null;
    this.mist = this.snow = this.spindrift = null;
    this.reflections = null;
    this.gloom = 0; // 1 deep inside a tunnel
    this.whiteout = 0; // 1 when the snow blows as thick as it can

    this.gustTime = 0;
    this.currentGust = 0.65;
    this.currentWindX = 5.5;
    this.currentWindZ = 1.6;
    this._shadow = SHADOWS.high;
    this._looks = {};
    this._axes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]; // The sun's right, up and forward
    this._centre = new THREE.Vector3();
    this._ahead = new THREE.Vector3();
  }

  /* A preset's look, with the skylight it gives when the sun stands where it does now. */
  _resolve(name, density = null) {
    const { look, ground, moon } = ATMOSPHERE_PRESETS[name];
    const seen = { ...look, density: density ?? look.density, ...projectSky(look, this.sunDir, ground) };
    if (moon && this._request[1].moonless) Object.assign(seen, { disc: [0, 0, 0], halo: [0, 0, 0], sun: look.sun.map((c) => c * 0.8) });
    return seen;
  }

  /* moonless: a night lit by the stars alone. */
  apply(presetName = 'goldenHour', options = {}) {
    const { heightAt = () => 0, quality = 'high', snowOverride = null, fogDensityOverride = null, fogBaseY = 0 } = options;
    this.clear();
    this._request = [presetName, options];
    const name = ATMOSPHERE_PRESETS[presetName] ? presetName : 'goldenHour';
    const p = ATMOSPHERE_PRESETS[name];
    this.currentPreset = name;
    this.sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - p.elevation), THREE.MathUtils.degToRad(p.azimuth));
    AIR.uSunDir.value.copy(this.sunDir);
    AIR.uSunSide.value.set(this.sunDir.x, this.sunDir.z).normalize();
    AIR.uHaze.value.x = fogBaseY ?? 0;
    this._looks = {};
    this._base = this._resolve(name, fogDensityOverride === null ? null : fogDensityOverride * FOG_SCALE);
    this.scene.background = new THREE.Color().fromArray(p.look.horizon);
    this.scene.fog = new THREE.FogExp2(0, this._base.density); // Switches haze on in the shaders; its values are in sky.js

    const detailed = quality !== 'low';
    const noise = KargilGraphics.noiseTexture().value;
    this.sunLight = new THREE.DirectionalLight(0xffffff, 1);
    this.sunLight.castShadow = detailed;
    this._shadow = SHADOWS[quality] || SHADOWS.high;
    const { half, size } = this._shadow;
    this.sunLight.shadow.mapSize.set(size, size);
    Object.assign(this.sunLight.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: SUN_REACH + 85 });
    this.sunLight.shadow.normalBias = 0.045;
    this.sunLight.shadow.bias = -0.0003;
    this.skyLight = new THREE.LightProbe();
    this.dome = createDome(noise, { size: p.disc, moon: p.moon });
    this.stars = createStars();
    this.group.add(this.sunLight, this.sunLight.target, this.skyLight, this.dome, this.stars);
    this._show(this._base);

    if (detailed) {
      const room = new THREE.Scene();
      room.add(createSurroundings(this._base.bounce));
      this.reflections = this.pmrem.fromScene(room);
      this.scene.environment = this.reflections.texture;
      disposeObject(room);
      this.clouds = createClouds(this.renderer, { cover: p.cover, size: quality === 'high' ? 1024 : 640 });
      this.group.add(this.clouds);
    }
    SUNLIGHT.uCloudMap.value = noise;
    KargilGraphics.bakeSunlight(this.sunDir);

    const share = { low: 0.45, medium: 0.75 }[quality] ?? 1;
    const add = (count, make) => {
      const n = Math.round(count * share);
      if (!n) return null;
      const object = make(n);
      this.group.add(object);
      return object;
    };
    this.snow = add(snowOverride ?? p.snow, (n) => createSnowfall(n));
    this.mist = add(p.mist, (n) => createMist(heightAt, n));
    this.spindrift = add(p.drift, (n) => createSpindrift(heightAt, n, p.dust));
    this._axes[2].copy(this.sunDir).negate();
    this._axes[0].crossVectors(new THREE.Vector3(0, 1, 0), this._axes[2]).normalize();
    this._axes[1].crossVectors(this._axes[2], this._axes[0]).normalize();
    this.followTarget(this._centre.set(0, heightAt(0, 0), 0));
  }

  /* The same air again at another quality tier. */
  setQuality(quality) {
    if (this._request) this.apply(this._request[0], { ...this._request[1], quality });
  }

  _show(look) {
    for (const [uniform, key] of [['uZenith', 'zenith'], ['uHorizon', 'horizon'], ['uGlow', 'glow'], ['uHalo', 'halo'], ['uValley', 'valley'], ['uSunLight', 'sun'], ['uSkyLight', 'up']]) {
      AIR[uniform].value.fromArray(look[key]);
    }
    AIR.uHaze.value.y = look.thinning;
    this._density = look.density;
    this.setWhiteout(this.whiteout);
    SUNLIGHT.uCloudShade.value.z = look.cloudShade;
    this._power = Math.max(...look.sun);
    this.sunLight.color.fromArray(look.sun).multiplyScalar(1 / this._power);
    this.skyLight.sh.coefficients.forEach((c, i) => c.fromArray(look.probe[i]));
    this.setGloom(this.gloom);
    this.sunRayColor.copy(this.sunLight.color);
    this.sunRaysStrength = look.shafts;
    this.activeGrade = look.grade;
    this.renderer.toneMappingExposure = look.exposure;
    this.dome.material.uniforms.uDisc.value.fromArray(look.disc);
    this.dome.material.uniforms.uStars.value = look.stars;
    this.stars.material.uniforms.uStars.value = look.stars;
    this.stars.visible = look.stars > 0;
    // Clouds were lit once, by the preset itself
    const lit = (l, i) => l.sun[i] * 0.12 + l.horizon[i] * 0.6;
    this.clouds?.material.uniforms.uTint.value.setRGB(...[0, 1, 2].map((i) => lit(look, i) / lit(this._base, i)));
  }

  /* Turns the light part of the way (0 to 1) to another preset's, as when dawn breaks: from the one the chapter
     applied, or from `from`. The sun stays put. */
  blendTo(presetName, share, from = null) {
    if (!this._base) return;
    const look = (name) => (this._looks[name] ??= this._resolve(name));
    this._show(blend(from ? look(from) : this._base, look(presetName), THREE.MathUtils.clamp(share, 0, 1)));
  }

  /* Shuts out daylight and weather as the viewer goes underground: 0 outside, 1 deep inside. */
  setGloom(gloom) {
    this.gloom = gloom;
    this.sunLight.intensity = this._power * (1 - gloom * 0.6);
    this.skyLight.intensity = 1 - gloom * 0.7;
    for (const o of [this.snow, this.mist, this.spindrift]) if (o) o.visible = gloom < 0.5;
  }

  /* Snow blown so thick that a man sees twenty metres: 0 none, 1 the worst of it. The wind rises with it. */
  setWhiteout(share) {
    this.whiteout = share;
    AIR.uHaze.value.z = this._density + share * share * 0.36;
  }

  /* Keeps the shadow map over what the camera sees: around the target and some way ahead. */
  followTarget(target, camera = null) {
    if (!this.sunLight) return;
    const { half, size, ahead } = this._shadow;
    const centre = this._centre.copy(target);
    if (camera) {
      const forward = camera.getWorldDirection(this._ahead);
      forward.y = 0;
      if (forward.lengthSq() > 0.02) centre.addScaledVector(forward.normalize(), ahead);
    }
    // Moves in whole shadow-map pixels, so edges do not crawl
    const [right, up, forward] = this._axes;
    const texel = (half * 2) / size;
    const x = Math.floor(centre.dot(right) / texel) * texel;
    const y = Math.floor(centre.dot(up) / texel) * texel;
    const z = centre.dot(forward);
    this.sunLight.target.position.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(forward, z);
    this.sunLight.position.copy(this.sunLight.target.position).addScaledVector(this.sunDir, SUN_REACH);
    this.mist?.userData.follow(target);
    this.spindrift?.userData.follow(target);
  }

  update(dt) {
    this.gustTime += dt;
    const t = this.gustTime;
    this.currentGust = THREE.MathUtils.clamp(0.52 + 0.34 * Math.sin(t * 0.42) + 0.28 * Math.sin(t * 1.13) * Math.sin(t * 0.27), 0.18, 1.35) + this.whiteout * 0.6;
    this.currentWindX = 3.2 + this.currentGust * 8.4;
    this.currentWindZ = 0.8 + this.currentGust * 2.6;
    KargilGraphics.wind.value = 0.45 + this.currentGust * 0.9;
    const shade = SUNLIGHT.uCloudShade.value;
    shade.x -= dt * 0.012; // Cloud shadows cross the valley at a walking horse's pace
    shade.y -= dt * 0.004;
    for (const o of [this.snow, this.mist, this.spindrift]) {
      if (o?.visible) o.userData.update(dt, this.currentWindX, this.currentWindZ, this.currentGust);
    }
  }

  clear() {
    this.clouds?.userData.dispose();
    while (this.group.children.length) disposeObject(this.group.children.pop());
    this.reflections?.dispose();
    this.sunLight?.dispose();
    this.scene.environment = null;
    this.reflections = this.sunLight = this.skyLight = null;
    this.dome = this.stars = this.clouds = null;
    this.mist = this.snow = this.spindrift = null;
    this.gloom = this.whiteout = 0;
    this._base = this._request = null;
  }

  dispose() {
    this.clear();
    this.pmrem.dispose();
    this.scene.remove(this.group);
  }
}
