/* Atmosphere, Golden Hour lighting, texel-snapped shadows & analytic height-fog presets.
   Tuned for strong warm-key / cool-fill separation on laptop integrated GPUs. */
import { THREE } from './three-global.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { disposeObject } from './model-loader.js';

export const ATMOSPHERE_PRESETS = {
  // Crisp late-afternoon Himalayan daylight (warm sun vs deep cobalt mountain shadows)
  day: {
    elevationDeg: 26,
    azimuthDeg: 215,
    turbidity: 4.8,
    rayleigh: 1.75,
    mie: 0.0055,
    sunColor: 0xffe4bc,
    sunIntensity: 3.3,
    hemiSky: 0x99c4f5,
    hemiGround: 0x6c5d4a,
    hemiIntensity: 1.02,
    rimColor: 0x8eb8f0,
    rimIntensity: 0.52,
    fogColor: 0xbdcad4,
    fogGroundColor: 0xd8cdb8,
    fogHorizonColor: 0x9fb8d4,
    fogDensity: 0.0044,
    fogFalloff: 0.055,
    fogBaseY: 0,
    sunScatterColor: 0xffd59c,
    sunScatterPower: 5.5,
    sunScatterStrength: 0.42,
    sunRayColor: 0xffe2b0,
    sunRaysStrength: 0.72,
    grade: { shadowTint: 0xdfe9fb, highlightTint: 0xfff3de, contrast: 1.06, saturation: 1.08, vignette: 0.28 },
    exposure: 0.65,
    mistCount: 28,
    snowCount: 0,
    stars: false,
    useSky: true,
    useHdri: false,
    bgColor: 0x87a3c2,
    clouds: { cover: 0.47 },
  },
  // Signature Himalayan Golden Hour preset (low amber sun, cool lavender-blue shadows, glowing valley mist)
  goldenHour: {
    elevationDeg: 11,
    azimuthDeg: 212,
    turbidity: 6.2,
    rayleigh: 2.35,
    mie: 0.0075,
    sunColor: 0xffbc78,
    sunIntensity: 3.55,
    hemiSky: 0x8aa8d6,
    hemiGround: 0x564436,
    hemiIntensity: 0.88,
    rimColor: 0x88ace8,
    rimIntensity: 0.64,
    fogColor: 0xc2a898,
    fogGroundColor: 0xdfb285,
    fogHorizonColor: 0x899cb8,
    fogDensity: 0.0052,
    fogFalloff: 0.068,
    fogBaseY: 0,
    sunScatterColor: 0xffbe74,
    sunScatterPower: 5.0,
    sunScatterStrength: 0.72,
    sunRayColor: 0xffcc88,
    sunRaysStrength: 1.05,
    grade: { shadowTint: 0xd4e2fb, highlightTint: 0xffefd4, contrast: 1.08, saturation: 1.12, vignette: 0.34 },
    exposure: 0.71,
    mistCount: 36,
    snowCount: 0,
    streakCount: 26,
    stars: false,
    useSky: true,
    useHdri: true,
    hdriUrl: 'assets/hdri/qwantani_sunset_1k.hdr',
    bgColor: 0x997c74,
    clouds: { cover: 0.49 },
  },
  sunset: {
    elevationDeg: 12,
    azimuthDeg: 205,
    turbidity: 6.6,
    rayleigh: 2.4,
    mie: 0.0075,
    sunColor: 0xffbf80,
    sunIntensity: 3.45,
    hemiSky: 0xc8a6b0,
    hemiGround: 0x4f4036,
    hemiIntensity: 0.9,
    rimColor: 0x8aaee8,
    rimIntensity: 0.62,
    fogColor: 0xb0989a,
    fogGroundColor: 0xdca982,
    fogHorizonColor: 0x7e8ea8,
    fogDensity: 0.0054,
    fogFalloff: 0.065,
    fogBaseY: 0,
    sunScatterColor: 0xffb870,
    sunScatterPower: 5.2,
    sunScatterStrength: 0.7,
    sunRayColor: 0xffc680,
    sunRaysStrength: 1.05,
    grade: { shadowTint: 0xd8dff5, highlightTint: 0xffebd0, contrast: 1.08, saturation: 1.1, vignette: 0.34 },
    exposure: 0.72,
    mistCount: 36,
    snowCount: 1500,
    streakCount: 32,
    stars: false,
    useSky: true,
    useHdri: true,
    hdriUrl: 'assets/hdri/qwantani_sunset_1k.hdr',
    bgColor: 0x8c7278,
    clouds: { cover: 0.5 },
  },
  dawn: {
    elevationDeg: 9.5,
    azimuthDeg: 112,
    turbidity: 5.4,
    rayleigh: 2.55,
    mie: 0.0085,
    sunColor: 0xffc992,
    sunIntensity: 3.15,
    hemiSky: 0x8caad4,
    hemiGround: 0x484044,
    hemiIntensity: 0.92,
    rimColor: 0x90b4e8,
    rimIntensity: 0.58,
    fogColor: 0xa4abbd,
    fogGroundColor: 0xdcb99a,
    fogHorizonColor: 0x7e95b8,
    fogDensity: 0.0058,
    fogFalloff: 0.065,
    fogBaseY: 2.0,
    sunScatterColor: 0xffc486,
    sunScatterPower: 5.2,
    sunScatterStrength: 0.68,
    sunRayColor: 0xffd09a,
    sunRaysStrength: 1.0,
    grade: { shadowTint: 0xd6e2f8, highlightTint: 0xfff0d8, contrast: 1.07, saturation: 1.09, vignette: 0.33 },
    exposure: 0.68,
    mistCount: 40,
    snowCount: 1700,
    streakCount: 36,
    stars: false,
    useSky: true,
    useHdri: true,
    hdriUrl: 'assets/hdri/qwantani_sunset_1k.hdr',
    bgColor: 0x6f7f9e,
    clouds: { cover: 0.47 },
  },
  dusk: {
    elevationDeg: 10,
    azimuthDeg: 252,
    turbidity: 7.4,
    rayleigh: 2.6,
    mie: 0.009,
    sunColor: 0xffa870,
    sunIntensity: 3.3,
    hemiSky: 0x8a9cc4,
    hemiGround: 0x54483f,
    hemiIntensity: 1.55,
    rimColor: 0x7c9fd4,
    rimIntensity: 0.65,
    fogColor: 0x807c92,
    fogGroundColor: 0xb8917e,
    fogHorizonColor: 0x66759a,
    fogDensity: 0.0064,
    fogFalloff: 0.058,
    fogBaseY: 6.0,
    sunScatterColor: 0xff9f60,
    sunScatterPower: 4.8,
    sunScatterStrength: 0.62,
    sunRayColor: 0xffa86a,
    sunRaysStrength: 0.9,
    grade: { shadowTint: 0xcddaf5, highlightTint: 0xffe4c4, contrast: 1.09, saturation: 1.1, vignette: 0.38 },
    exposure: 0.76,
    mistCount: 38,
    snowCount: 1250,
    streakCount: 28,
    stars: true,
    useSky: true,
    useHdri: true,
    hdriUrl: 'assets/hdri/qwantani_sunset_1k.hdr',
    bgColor: 0x3b4052,
    clouds: { cover: 0.49, light: 0.85, shade: 0.85 },
  },
  night: {
    elevationDeg: 28,
    azimuthDeg: 145,
    turbidity: 2,
    rayleigh: 0.25,
    mie: 0.002,
    sunColor: 0xb4c8f0,
    sunIntensity: 1.7,
    hemiSky: 0x5a7099,
    hemiGround: 0x252c38,
    hemiIntensity: 1.45,
    rimColor: 0x6a90c8,
    rimIntensity: 0.7,
    fogColor: 0x1a2638,
    fogGroundColor: 0x26364c,
    fogHorizonColor: 0x1c2a40,
    fogDensity: 0.0095,
    fogFalloff: 0.055,
    fogBaseY: 2.0,
    sunScatterColor: 0x6080b8,
    sunScatterPower: 7.0,
    sunScatterStrength: 0.28,
    sunRayColor: 0x8cb4ff,
    sunRaysStrength: 0.35,
    grade: { shadowTint: 0xc8d8f5, highlightTint: 0xe6efff, contrast: 1.06, saturation: 0.82, vignette: 0.38 },
    exposure: 0.92,
    mistCount: 26,
    snowCount: 1100,
    streakCount: 24,
    stars: true,
    useSky: false,
    useHdri: false,
    bgColor: 0x0a1122,
    skyDisc: 0xe8f0ff,
    clouds: { cover: 0.42, light: 0.09, shade: 0.07 },
  },
  storm: {
    elevationDeg: 22,
    azimuthDeg: 200,
    turbidity: 10,
    rayleigh: 0.8,
    mie: 0.012,
    sunColor: 0xcbdbe8,
    sunIntensity: 1.55,
    hemiSky: 0x8ca0b5,
    hemiGround: 0x4d5662,
    hemiIntensity: 1.08,
    rimColor: 0x9cb8cf,
    rimIntensity: 0.42,
    fogColor: 0x98aab9,
    fogGroundColor: 0xb5c3cf,
    fogHorizonColor: 0x7e91a3,
    fogDensity: 0.013,
    fogFalloff: 0.042,
    fogBaseY: 6.0,
    sunScatterColor: 0xd0e0ed,
    sunScatterPower: 4.0,
    sunScatterStrength: 0.25,
    sunRayColor: 0xc8dce8,
    sunRaysStrength: 0.22,
    grade: { shadowTint: 0xd6e2ed, highlightTint: 0xedf4fa, contrast: 1.05, saturation: 0.86, vignette: 0.4 },
    exposure: 0.72,
    mistCount: 52,
    snowCount: 3100,
    streakCount: 54,
    stars: false,
    useSky: false,
    useHdri: false,
    bgColor: 0x6c7d8f,
    clouds: { cover: 0.62, light: 0.4, shade: 0.9 },
  },
  memorial: {
    elevationDeg: 13.5,
    azimuthDeg: 196,
    turbidity: 5.8,
    rayleigh: 2.1,
    mie: 0.0068,
    sunColor: 0xffcd94,
    sunIntensity: 2.95,
    hemiSky: 0xffdfb8,
    hemiGround: 0x5c4a38,
    hemiIntensity: 0.98,
    rimColor: 0xd6bfa2,
    rimIntensity: 0.42,
    fogColor: 0xccbaa2,
    fogGroundColor: 0xe6c89e,
    fogHorizonColor: 0xb0a5a8,
    fogDensity: 0.0044,
    fogFalloff: 0.08,
    fogBaseY: 0,
    sunScatterColor: 0xffd092,
    sunScatterPower: 5.0,
    sunScatterStrength: 0.6,
    sunRayColor: 0xffd699,
    sunRaysStrength: 0.85,
    grade: { shadowTint: 0xeae0d8, highlightTint: 0xfff0d4, contrast: 1.06, saturation: 1.1, vignette: 0.3 },
    exposure: 0.7,
    mistCount: 16,
    snowCount: 0,
    stars: false,
    useSky: true,
    useHdri: true,
    hdriUrl: 'assets/hdri/qwantani_sunset_1k.hdr',
    bgColor: 0xc7a582,
    clouds: { cover: 0.44 },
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
  const stars = new THREE.Points(geo, mat);
  stars.renderOrder = -2; // Behind the clouds
  return stars;
}

function makeFallbackEnvDome(topHex, midHex, botHex) {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 16, 10),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uTop: { value: new THREE.Color(topHex) },
        uMid: { value: new THREE.Color(midHex) },
        uBot: { value: new THREE.Color(botHex) },
      },
      vertexShader: 'varying vec3 vD;void main(){vD=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'uniform vec3 uTop,uMid,uBot;varying vec3 vD;void main(){float y=vD.y;vec3 c=y>0.?mix(uMid,uTop,pow(y,0.7)):mix(uMid,uBot,pow(-y,0.8));gl_FragColor=vec4(c,1.);}',
    })
  );
  const envScene = new THREE.Scene();
  envScene.add(dome);
  return { envScene, dome };
}

export class AtmosphereSystem {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'atmosphere';
    this.scene.add(this.group);

    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.sunRayColor = new THREE.Color(0xffcc88);
    this.sunRaysStrength = 0.8;
    this.activeGrade = ATMOSPHERE_PRESETS.sunset.grade;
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

    // Scratch vectors for texel-snapped directional shadows (zero shimmering!)
    this._shadowHalfSize = 46;
    this._shadowMapSize = 2048;
    this._lightFwd = new THREE.Vector3();
    this._lightRight = new THREE.Vector3();
    this._lightUp = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);
    this._snappedTarget = new THREE.Vector3();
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

  apply(
    presetName = 'goldenHour',
    {
      heightAt = () => 0,
      quality = 'high',
      snowOverride = null,
      fogDensityOverride = null,
      fogBaseY = null,
    } = {}
  ) {
    this.clear();
    const token = ++this._applyToken;
    const p = ATMOSPHERE_PRESETS[presetName] || ATMOSPHERE_PRESETS.goldenHour;
    this.currentPreset = presetName;

    this.sunDir.setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - p.elevationDeg),
      THREE.MathUtils.degToRad(p.azimuthDeg)
    );
    this.sunRayColor.setHex(p.sunRayColor || p.sunColor);
    this.sunRaysStrength = p.sunRaysStrength ?? 0.85;
    this.activeGrade = p.grade || ATMOSPHERE_PRESETS.goldenHour.grade;

    this.renderer.toneMappingExposure = p.exposure;
    this.scene.background = new THREE.Color(p.bgColor);
    this.scene.fog = new THREE.FogExp2(
      p.fogColor,
      fogDensityOverride !== null ? fogDensityOverride : p.fogDensity
    );

    // Sync analytic ray-integrated height fog uniforms with this chapter & preset!
    const fu = KargilGraphics.fogUniforms;
    fu.uFogBaseY.value = fogBaseY !== null ? fogBaseY : (p.fogBaseY ?? 0);
    fu.uFogHeightFalloff.value = p.fogFalloff ?? 0.06;
    fu.uFogGroundColor.value.setHex(p.fogGroundColor || p.fogColor);
    fu.uFogHorizonColor.value.setHex(p.fogHorizonColor || p.fogColor);
    fu.uSunDir.value.copy(this.sunDir);
    fu.uSunScatterColor.value.setHex(p.sunScatterColor || p.sunColor);
    fu.uSunScatterPower.value = p.sunScatterPower ?? 5.5;
    fu.uSunScatterStrength.value = p.sunScatterStrength ?? 0.45;
    fu.fogDensity.value = fogDensityOverride !== null ? fogDensityOverride : p.fogDensity;

    if (p.useSky) {
      const sky = new Sky();
      sky.scale.setScalar(1000);
      const su = sky.material.uniforms;
      su.sunPosition.value.copy(this.sunDir);
      su.turbidity.value = p.turbidity;
      su.rayleigh.value = p.rayleigh;
      su.mieCoefficient.value = p.mie;
      su.mieDirectionalG.value = 0.82;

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
    } else if (quality !== 'low') {
      // Grounded IBL PMREM even for night/storm so metals, goggles & water reflect sky properly
      const { envScene, dome } = makeFallbackEnvDome(p.hemiSky, p.fogColor, p.hemiGround);
      this.envRT = this.pmrem.fromScene(envScene);
      this.scene.environment = this.envRT.texture;
      dome.geometry.dispose();
      dome.material.dispose();
    } else {
      this.scene.environment = null;
    }

    // Shares the background colour object, so cutscenes that fade scene.background also fade this sky
    if (!p.useSky) this.group.add(KargilGraphics.gradientSky(this.scene.background, p.skyDisc));
    if (p.stars) this.group.add(createStars());

    this.hemiLight = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity);
    this.group.add(this.hemiLight);

    // Texel-snapped tight PCFSoft shadow frustum (sharp & fast single-pass for laptop iGPUs!)
    this._shadowHalfSize = quality === 'high' ? 46 : 42;
    this._shadowMapSize = quality === 'high' ? 2048 : 1024;
    this.sunLight = new THREE.DirectionalLight(p.sunColor, p.sunIntensity);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(75);
    this.sunLight.castShadow = quality !== 'low';
    this.sunLight.shadow.mapSize.set(this._shadowMapSize, this._shadowMapSize);
    Object.assign(this.sunLight.shadow.camera, {
      left: -this._shadowHalfSize,
      right: this._shadowHalfSize,
      top: this._shadowHalfSize,
      bottom: -this._shadowHalfSize,
      near: 10,
      far: 185,
    });
    this.sunLight.shadow.normalBias = 0.045;
    this.sunLight.shadow.bias = -0.0004;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Preset-driven cool/warm bounce rim light separating silhouettes from rocky ridges
    this.rimLight = new THREE.DirectionalLight(p.rimColor || 0x8cb4eb, p.rimIntensity ?? 0.55);
    this.rimLight.position.set(-this.sunDir.x * 55, 26, -this.sunDir.z * 55);
    this.rimLight.castShadow = false;
    this.group.add(this.rimLight);

    if (quality !== 'low' && p.clouds) {
      this.clouds = KargilGraphics.clouds(this.sunDir, p.clouds);
      this.group.add(this.clouds);
    }

    const mistMult = quality === 'low' ? 0.45 : quality === 'medium' ? 0.72 : 1;
    const mistCount = Math.round(p.mistCount * mistMult);
    if (mistCount > 0) {
      this.mist = KargilGraphics.mist(heightAt, mistCount, 125, p.fogGroundColor || p.fogColor);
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
      // Snap shadow camera center to exact texel increments in light space (eliminates edge crawl!)
      const texelSize = (this._shadowHalfSize * 2) / this._shadowMapSize;
      this._lightFwd.copy(this.sunDir).negate().normalize();
      const upRef = Math.abs(this._lightFwd.y) > 0.96 ? new THREE.Vector3(0, 0, 1) : this._worldUp;
      this._lightRight.crossVectors(upRef, this._lightFwd).normalize();
      this._lightUp.crossVectors(this._lightFwd, this._lightRight).normalize();

      const rx = Math.floor(targetPos.dot(this._lightRight) / texelSize) * texelSize;
      const ry = Math.floor(targetPos.dot(this._lightUp) / texelSize) * texelSize;
      const rz = targetPos.dot(this._lightFwd);

      this._snappedTarget
        .set(0, 0, 0)
        .addScaledVector(this._lightRight, rx)
        .addScaledVector(this._lightUp, ry)
        .addScaledVector(this._lightFwd, rz);

      this.sunLight.target.position.copy(this._snappedTarget);
      this.sunLight.position
        .copy(this._snappedTarget)
        .addScaledVector(this.sunDir, 75);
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
    this.clouds?.userData.dispose();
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
    this.windStreaks = null;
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
