/* Atmosphere & lighting presets with CC0 Poly Haven HDRI support (RGBELoader). */
import { THREE } from './three-global.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { getKargilAssets, disposeObject } from './model-loader.js';

export const ATMOSPHERE_PRESETS = {
  day: {
    elevationDeg: 40,
    azimuthDeg: 215,
    turbidity: 4.5,
    rayleigh: 1.6,
    mie: 0.005,
    sunColor: 0xfff3dc,
    sunIntensity: 3.1,
    hemiSky: 0xaad0ff,
    hemiGround: 0x6f6250,
    hemiIntensity: 1.1,
    fogColor: 0xb8c3cc,
    fogDensity: 0.0052,
    exposure: 0.64,
    mistCount: 28,
    snowCount: 0,
    stars: false,
    useSky: true,
    useHdri: false,
    bgColor: 0x8ca4bc,
  },
  sunset: {
    elevationDeg: 13,
    azimuthDeg: 205,
    turbidity: 6.5,
    rayleigh: 2.2,
    mie: 0.007,
    sunColor: 0xffc68c,
    sunIntensity: 3.25,
    hemiSky: 0xd9a88f,
    hemiGround: 0x4f443c,
    hemiIntensity: 0.92,
    fogColor: 0xa99aa0,
    fogDensity: 0.0058,
    exposure: 0.72,
    mistCount: 38,
    snowCount: 1650,
    streakCount: 34,
    stars: false,
    useSky: true,
    useHdri: true,
    hdriUrl: 'assets/hdri/qwantani_sunset_1k.hdr',
    bgColor: 0x8c7278,
  },
  dawn: {
    elevationDeg: 10,
    azimuthDeg: 112,
    turbidity: 5.0,
    rayleigh: 2.4,
    mie: 0.008,
    sunColor: 0xffd2a8,
    sunIntensity: 2.75,
    hemiSky: 0x9cb4d6,
    hemiGround: 0x454148,
    hemiIntensity: 0.95,
    fogColor: 0x9ca5b8,
    fogDensity: 0.0064,
    exposure: 0.66,
    mistCount: 44,
    snowCount: 1900,
    streakCount: 40,
    stars: false,
    useSky: true,
    useHdri: true,
    hdriUrl: 'assets/hdri/qwantani_sunset_1k.hdr',
    bgColor: 0x6f7f9e,
  },
  dusk: {
    elevationDeg: 6,
    azimuthDeg: 255,
    turbidity: 7.5,
    rayleigh: 2.4,
    mie: 0.009,
    sunColor: 0xff9f68,
    sunIntensity: 2.2,
    hemiSky: 0x6f7c9e,
    hemiGround: 0x3b3532,
    hemiIntensity: 0.8,
    fogColor: 0x6e6a78,
    fogDensity: 0.0072,
    exposure: 0.68,
    mistCount: 42,
    snowCount: 1350,
    streakCount: 30,
    stars: true,
    useSky: true,
    useHdri: false,
    bgColor: 0x3b4052,
  },
  night: {
    elevationDeg: 28,
    azimuthDeg: 145,
    turbidity: 2,
    rayleigh: 0.25,
    mie: 0.002,
    sunColor: 0x9cbcff,
    sunIntensity: 1.2,
    hemiSky: 0x364a72,
    hemiGround: 0x161a24,
    hemiIntensity: 0.65,
    fogColor: 0x141d2c,
    fogDensity: 0.011,
    exposure: 0.88,
    mistCount: 28,
    snowCount: 1200,
    streakCount: 26,
    stars: true,
    useSky: false,
    useHdri: false,
    bgColor: 0x0d1522,
  },
  storm: {
    elevationDeg: 22,
    azimuthDeg: 200,
    turbidity: 10,
    rayleigh: 0.8,
    mie: 0.012,
    sunColor: 0xc8d8e8,
    sunIntensity: 1.4,
    hemiSky: 0x8da0b3,
    hemiGround: 0x525b66,
    hemiIntensity: 1.05,
    fogColor: 0x9fb0bf,
    fogDensity: 0.017,
    exposure: 0.7,
    mistCount: 60,
    snowCount: 3600,
    streakCount: 64,
    stars: false,
    useSky: false,
    useHdri: false,
    bgColor: 0x8e9fae,
  },
  memorial: {
    elevationDeg: 15,
    azimuthDeg: 195,
    turbidity: 5.5,
    rayleigh: 1.9,
    mie: 0.006,
    sunColor: 0xffd7a3,
    sunIntensity: 2.6,
    hemiSky: 0xffe4c4,
    hemiGround: 0x5a4c3e,
    hemiIntensity: 1.0,
    fogColor: 0xc8b5a0,
    fogDensity: 0.0048,
    exposure: 0.68,
    mistCount: 20,
    snowCount: 0,
    stars: false,
    useSky: true,
    useHdri: true,
    hdriUrl: 'assets/hdri/qwantani_sunset_1k.hdr',
    bgColor: 0xc7a582,
  },
};

const rgbeLoader = new RGBELoader();
const hdriEnvCache = new Map();

function createStars() {
  const count = 900;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.15 + Math.random() * 0.85);
    const r = 420;
    pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
    pos[i * 3 + 1] = Math.cos(phi) * r;
    pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xe6eeff,
    size: 1.5,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  return new THREE.Points(geo, mat);
}

export class AtmosphereSystem {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'atmosphere';
    this.scene.add(this.group);

    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.sunLight = null;
    this.rimLight = null;
    this.hemiLight = null;
    this.mist = null;
    this.snow = null;
    this.windStreaks = null;
    this.clouds = null;
    this.envRT = null;
    this.currentPreset = 'sunset';
    this.gustTime = 0;
    this.currentGust = 0.65;
    this.currentWindX = 5.5;
    this.currentWindZ = 1.6;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();
    this._applyToken = 0;
  }

  _loadHdriEnv(url, token) {
    if (hdriEnvCache.has(url)) {
      const cached = hdriEnvCache.get(url);
      if (this._applyToken === token) {
        this.scene.environment = cached.texture;
      }
      return;
    }
    rgbeLoader.load(
      url,
      (hdr) => {
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        const rt = this.pmrem.fromEquirectangular(hdr);
        hdr.dispose();
        hdriEnvCache.set(url, rt);
        if (this._applyToken === token) {
          this.scene.environment = rt.texture;
        }
      },
      undefined,
      () => {
        /* Fallback Sky PMREM stays active */
      }
    );
  }

  apply(presetName = 'sunset', { heightAt = () => 0, quality = 'medium', snowOverride = null, fogDensityOverride = null } = {}) {
    this.clear();
    const token = ++this._applyToken;
    const p = ATMOSPHERE_PRESETS[presetName] || ATMOSPHERE_PRESETS.sunset;
    this.currentPreset = presetName;

    this.sunDir.setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - p.elevationDeg),
      THREE.MathUtils.degToRad(p.azimuthDeg)
    );

    this.renderer.toneMappingExposure = p.exposure;
    this.scene.background = new THREE.Color(p.bgColor);
    this.scene.fog = new THREE.FogExp2(p.fogColor, fogDensityOverride !== null ? fogDensityOverride : p.fogDensity);

    if (p.useSky) {
      const sky = new Sky();
      sky.scale.setScalar(1000);
      const su = sky.material.uniforms;
      su.sunPosition.value.copy(this.sunDir);
      su.turbidity.value = p.turbidity;
      su.rayleigh.value = p.rayleigh;
      su.mieCoefficient.value = p.mie;
      su.mieDirectionalG.value = 0.8;

      if (quality !== 'low') {
        const envScene = new THREE.Scene();
        envScene.add(sky);
        this.envRT = this.pmrem.fromScene(envScene);
        this.scene.environment = this.envRT.texture;
        if (p.useHdri && p.hdriUrl) {
          this._loadHdriEnv(p.hdriUrl, token);
        }
      } else {
        this.scene.environment = null;
      }
      this.group.add(sky);
    } else {
      this.scene.environment = null;
    }

    if (p.stars) this.group.add(createStars());

    this.hemiLight = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity);
    this.group.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(p.sunColor, p.sunIntensity);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(75);
    this.sunLight.castShadow = quality !== 'low';
    const shadowSize = quality === 'high' ? 2048 : 1024;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    Object.assign(this.sunLight.shadow.camera, {
      left: -52,
      right: 52,
      top: 52,
      bottom: -52,
      near: 10,
      far: 190,
    });
    this.sunLight.shadow.normalBias = 0.05;
    this.sunLight.shadow.bias = -0.0005;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Subtle cool sky-bounce rim light separating silhouettes cleanly from rocky slopes
    this.rimLight = new THREE.DirectionalLight(0x8cb4eb, 0.62);
    this.rimLight.position.set(-this.sunDir.x * 55, 28, -this.sunDir.z * 55);
    this.rimLight.castShadow = false;
    this.group.add(this.rimLight);

    if (quality === 'high' && p.useSky) {
      this.clouds = KargilGraphics.clouds(this.sunDir);
      this.group.add(this.clouds);
    }

    const mistMult = quality === 'low' ? 0.45 : quality === 'medium' ? 0.72 : 1;
    const mistCount = Math.round(p.mistCount * mistMult);
    if (mistCount > 0) {
      this.mist = KargilGraphics.mist(heightAt, mistCount, 125);
      this.group.add(this.mist);
    }

    const rawSnow = snowOverride !== null ? snowOverride : p.snowCount;
    const snowMult = quality === 'low' ? 0.42 : quality === 'medium' ? 0.78 : 1;
    const snowCount = Math.round(rawSnow * snowMult);
    if (snowCount > 0) {
      this.snow = KargilGraphics.snowfallHeavy(snowCount, 72);
      this.group.add(this.snow);
    }

    const rawStreaks = p.streakCount || 20;
    const streakCount = Math.round(rawStreaks * (quality === 'low' ? 0.45 : quality === 'medium' ? 0.8 : 1));
    if (streakCount > 0) {
      this.windStreaks = KargilGraphics.windStreaks(streakCount, 74);
      this.group.add(this.windStreaks);
    }
  }

  followTarget(targetPos) {
    if (this.sunLight) {
      this.sunLight.position.set(
        targetPos.x + this.sunDir.x * 75,
        targetPos.y + this.sunDir.y * 75,
        targetPos.z + this.sunDir.z * 75
      );
      this.sunLight.target.position.copy(targetPos);
    }
    if (this.snow) {
      this.snow.position.set(targetPos.x, targetPos.y - 4, targetPos.z);
    }
    if (this.windStreaks) {
      this.windStreaks.position.set(targetPos.x, targetPos.y - 2, targetPos.z);
    }
  }

  update(dt) {
    this.gustTime += dt;
    const rawGust =
      0.52 +
      0.34 * Math.sin(this.gustTime * 0.42) +
      0.28 * Math.sin(this.gustTime * 1.13) * Math.sin(this.gustTime * 0.27);
    this.currentGust = Math.max(0.18, Math.min(1.35, rawGust));
    this.currentWindX = 3.2 + this.currentGust * 8.4;
    this.currentWindZ = 0.8 + this.currentGust * 2.6;
    KargilGraphics.wind.value = 0.7 + this.currentGust * 1.4;

    if (this.mist) {
      this.mist.userData.update(dt * (0.8 + this.currentGust * 1.6));
    }
    if (this.snow) this.snow.userData.update(dt, this.currentWindX, this.currentWindZ);
    if (this.windStreaks) {
      this.windStreaks.userData.update(dt, this.currentWindX, this.currentWindZ, this.currentGust);
    }
  }

  clear() {
    this._applyToken++;
    while (this.group.children.length > 0) {
      const child = this.group.children.pop();
      disposeObject(child);
    }
    if (this.envRT) {
      this.envRT.dispose();
      this.envRT = null;
    }
    this.scene.environment = null;
    this.sunLight = null;
    this.rimLight = null;
    this.hemiLight = null;
    this.mist = null;
    this.snow = null;
    this.clouds = null;
  }

  dispose() {
    this.clear();
    for (const rt of hdriEnvCache.values()) rt.dispose();
    hdriEnvCache.clear();
    this.pmrem.dispose();
    this.scene.remove(this.group);
  }
}
