/* Atmosphere & lighting presets shared across all chapters. */
import { THREE } from './three-global.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { getKargilAssets, disposeObject } from './model-loader.js';

export const ATMOSPHERE_PRESETS = {
  day: {
    elevationDeg: 42,
    azimuthDeg: 215,
    turbidity: 4.5,
    rayleigh: 1.6,
    mie: 0.005,
    sunColor: 0xfff3dc,
    sunIntensity: 3.1,
    hemiSky: 0xaad0ff,
    hemiGround: 0x6f6250,
    hemiIntensity: 1.15,
    fogColor: 0xb8c3cc,
    fogDensity: 0.0055,
    exposure: 0.62,
    mistCount: 30,
    snowCount: 0,
    stars: false,
    nightFactor: 0,
    useSky: true,
    bgColor: 0x8ca4bc,
  },
  sunset: {
    elevationDeg: 12,
    azimuthDeg: 205,
    turbidity: 6.5,
    rayleigh: 2.2,
    mie: 0.007,
    sunColor: 0xffc58a,
    sunIntensity: 3.3,
    hemiSky: 0xd9a88f,
    hemiGround: 0x52463d,
    hemiIntensity: 0.9,
    fogColor: 0xa99aa0,
    fogDensity: 0.0062,
    exposure: 0.58,
    mistCount: 40,
    snowCount: 450,
    stars: false,
    nightFactor: 0.15,
    useSky: true,
    bgColor: 0x8c7278,
  },
  dawn: {
    elevationDeg: 9,
    azimuthDeg: 110,
    turbidity: 5.0,
    rayleigh: 2.5,
    mie: 0.008,
    sunColor: 0xffd2a8,
    sunIntensity: 2.7,
    hemiSky: 0x9cb4d6,
    hemiGround: 0x454148,
    hemiIntensity: 0.95,
    fogColor: 0x9ca5b8,
    fogDensity: 0.0068,
    exposure: 0.6,
    mistCount: 48,
    snowCount: 250,
    stars: false,
    nightFactor: 0.25,
    useSky: true,
    bgColor: 0x6f7f9e,
  },
  dusk: {
    elevationDeg: 6,
    azimuthDeg: 255,
    turbidity: 7.5,
    rayleigh: 2.4,
    mie: 0.009,
    sunColor: 0xff9f68,
    sunIntensity: 2.1,
    hemiSky: 0x6f7c9e,
    hemiGround: 0x3b3532,
    hemiIntensity: 0.78,
    fogColor: 0x6e6a78,
    fogDensity: 0.0075,
    exposure: 0.62,
    mistCount: 45,
    snowCount: 200,
    stars: true,
    nightFactor: 0.45,
    useSky: true,
    bgColor: 0x3b4052,
  },
  night: {
    elevationDeg: 28,
    azimuthDeg: 145,
    turbidity: 2,
    rayleigh: 0.25,
    mie: 0.002,
    sunColor: 0x9cbcff,
    sunIntensity: 1.15,
    hemiSky: 0x364a72,
    hemiGround: 0x161a24,
    hemiIntensity: 0.62,
    fogColor: 0x141d2c,
    fogDensity: 0.011,
    exposure: 0.85,
    mistCount: 30,
    snowCount: 280,
    stars: true,
    nightFactor: 1,
    useSky: false,
    bgColor: 0x0d1522,
  },
  storm: {
    elevationDeg: 22,
    azimuthDeg: 200,
    turbidity: 10,
    rayleigh: 0.8,
    mie: 0.012,
    sunColor: 0xc8d8e8,
    sunIntensity: 1.35,
    hemiSky: 0x8da0b3,
    hemiGround: 0x525b66,
    hemiIntensity: 1.05,
    fogColor: 0x9fb0bf,
    fogDensity: 0.018,
    exposure: 0.68,
    mistCount: 65,
    snowCount: 1800,
    stars: false,
    nightFactor: 0.2,
    useSky: false,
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
    exposure: 0.64,
    mistCount: 22,
    snowCount: 0,
    stars: false,
    nightFactor: 0,
    useSky: true,
    bgColor: 0xc7a582,
  },
};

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
    this.hemiLight = null;
    this.mist = null;
    this.snow = null;
    this.clouds = null;
    this.envRT = null;
    this.currentPreset = 'sunset';
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();
  }

  apply(presetName = 'sunset', { heightAt = () => 0, quality = 'medium', snowOverride = null } = {}) {
    this.clear();
    const p = ATMOSPHERE_PRESETS[presetName] || ATMOSPHERE_PRESETS.sunset;
    this.currentPreset = presetName;

    this.sunDir.setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - p.elevationDeg),
      THREE.MathUtils.degToRad(p.azimuthDeg)
    );

    this.renderer.toneMappingExposure = p.exposure;
    this.scene.background = new THREE.Color(p.bgColor);
    this.scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);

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
      } else {
        this.scene.environment = null;
      }
      this.group.add(sky);
    } else {
      this.scene.environment = null;
    }

    if (p.stars) {
      this.group.add(createStars());
    }

    this.hemiLight = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity);
    this.group.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(p.sunColor, p.sunIntensity);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(75);
    this.sunLight.castShadow = quality !== 'low';
    const shadowSize = quality === 'high' ? 2048 : 1024;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    Object.assign(this.sunLight.shadow.camera, {
      left: -48,
      right: 48,
      top: 48,
      bottom: -48,
      near: 10,
      far: 180,
    });
    this.sunLight.shadow.normalBias = 0.05;
    this.sunLight.shadow.bias = -0.0005;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    if (quality === 'high' && p.useSky) {
      this.clouds = KargilGraphics.clouds(this.sunDir);
      this.group.add(this.clouds);
    }

    const mistMult = quality === 'low' ? 0.45 : quality === 'medium' ? 0.75 : 1;
    const mistCount = Math.round(p.mistCount * mistMult);
    if (mistCount > 0) {
      this.mist = KargilGraphics.mist(heightAt, mistCount, 120);
      this.group.add(this.mist);
    }

    const rawSnow = snowOverride !== null ? snowOverride : p.snowCount;
    const snowMult = quality === 'low' ? 0.35 : quality === 'medium' ? 0.7 : 1;
    const snowCount = Math.round(rawSnow * snowMult);
    if (snowCount > 0) {
      const A = getKargilAssets();
      this.snow = A.snowfall(snowCount, 55);
      this.group.add(this.snow);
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
      this.snow.position.set(targetPos.x, targetPos.y - 2, targetPos.z);
    }
  }

  update(dt) {
    if (this.mist) this.mist.userData.update(dt);
    if (this.snow) this.snow.userData.update(dt);
  }

  clear() {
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
    this.hemiLight = null;
    this.mist = null;
    this.snow = null;
    this.clouds = null;
  }

  dispose() {
    this.clear();
    this.pmrem.dispose();
    this.scene.remove(this.group);
  }
}
