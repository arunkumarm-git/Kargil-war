/* What the land is made of: scanned rock, scree, snow and tarmac, and the shaders that lay them.
   The scans are built by scripts/build-terrain-textures.py: height in the colour's alpha, bottom row first. */
import { THREE } from './three-global.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { AIR, bindAir } from './sky.js';
import { bindSunlight } from './sunlight.js';

export const bindLight = (shader) => {
  bindAir(shader);
  bindSunlight(shader);
};

/* ---------- Loading ---------- */

const AVERAGE = { rock: 0x89806f, gravel: 0x9c9280, snow: 0xe3e6eb, asphalt: 0x5a5955 };
const slots = new Map();
const loading = [];
const imageLoader = new THREE.TextureLoader();
let compressed = null;
let anisotropy = 4;

export function initGround(renderer) {
  anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy() || 1);
  try {
    compressed = new KTX2Loader().setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/basis/').detectSupport(renderer);
  } catch (err) {
    console.warn('Compressed textures unavailable, using the 1K images:', err?.message || err);
  }
}

export function tiled(texture, isColour) {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  texture.colorSpace = isColour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.userData.shared = true;
  return texture;
}

function flat(r, g, b, a, isColour) {
  const t = tiled(new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1), isColour);
  t.needsUpdate = true;
  return t;
}

/* Shaders hold the slot, not the texture: it shows the layer's average colour until the photo is in. */
export function groundTexture(layer, kind) {
  const url = `assets/textures/${layer}/${kind}`;
  let slot = slots.get(url);
  if (slot) return slot;
  const isColour = kind === 'Diffuse';
  const c = AVERAGE[layer];
  slot = { value: isColour ? flat(c >> 16, (c >> 8) & 255, c & 255, 128, true) : flat(128, 128, 255, 255, false) };
  slots.set(url, slot);
  const small = () => imageLoader.loadAsync(`${url}.webp`);
  const job = (compressed ? compressed.loadAsync(`${url}_2k.ktx2`).catch(small) : small())
    .then((texture) => (slot.value = tiled(texture, isColour)))
    .catch((err) => console.warn(`${url} did not load:`, err?.message || err));
  loading.push(job);
  return slot;
}

/* Resolves once every photo asked for so far is in, or after `limit` milliseconds. */
export function groundReady(limit = 15000) {
  return Promise.race([Promise.all(loading), new Promise((done) => setTimeout(done, limit))]);
}

/* ---------- Noise ---------- */

let noiseSlot = null;

/* One tileable image used wherever the land, water or sky needs something irregular.
   Red and green: two unrelated patterns, 0 to 1 around 0.5. Blue and alpha: which way red slopes. */
export function noiseTexture() {
  if (noiseSlot) return noiseSlot;
  const S = 256;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pattern = () => {
    const h = new Float32Array(S * S);
    for (let period = 4, amp = 1; period <= 64; period *= 2, amp *= 0.52) {
      const gx = new Float32Array(period * period), gy = new Float32Array(period * period);
      for (let i = 0; i < gx.length; i++) {
        const a = random() * Math.PI * 2;
        gx[i] = Math.cos(a);
        gy[i] = Math.sin(a);
      }
      const cell = S / period;
      for (let y = 0; y < S; y++) {
        const j = Math.floor(y / cell), v = y / cell - j;
        const sv = v * v * v * (v * (v * 6 - 15) + 10);
        const row = j * period, next = ((j + 1) % period) * period;
        for (let x = 0; x < S; x++) {
          const i = Math.floor(x / cell), u = x / cell - i;
          const su = u * u * u * (u * (u * 6 - 15) + 10);
          const i2 = (i + 1) % period;
          const a = gx[row + i] * u + gy[row + i] * v, b = gx[row + i2] * (u - 1) + gy[row + i2] * v;
          const c = gx[next + i] * u + gy[next + i] * (v - 1), d = gx[next + i2] * (u - 1) + gy[next + i2] * (v - 1);
          h[y * S + x] += amp * ((a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv);
        }
      }
    }
    let mean = 0, spread = 0;
    for (const v of h) mean += v / h.length;
    for (const v of h) spread += (v - mean) ** 2 / h.length;
    const scale = 0.2 / Math.sqrt(spread);
    return h.map((v) => 0.5 + (v - mean) * scale);
  };
  const a = pattern(), b = pattern();
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  const data = new Uint8Array(S * S * 4);
  for (let y = 0, k = 0; y < S; y++) {
    for (let x = 0; x < S; x++, k += 4) {
      const dx = a[y * S + ((x + 1) % S)] - a[y * S + ((x + S - 1) % S)];
      const dy = a[((y + 1) % S) * S + x] - a[((y + S - 1) % S) * S + x];
      data[k] = byte(a[y * S + x]);
      data[k + 1] = byte(b[y * S + x]);
      data[k + 2] = byte(0.5 + dx * 4);
      data[k + 3] = byte(0.5 + dy * 4);
    }
  }
  const texture = tiled(new THREE.DataTexture(data, S, S), false);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  noiseSlot = { value: texture };
  return noiseSlot;
}

/* ---------- Rock, scree and snow ---------- */

const WORLD_POSITION = `#include <project_vertex>
  #ifdef USE_INSTANCING
    mat4 kWorld = modelMatrix * instanceMatrix;
  #else
    mat4 kWorld = modelMatrix;
  #endif
  vW = (kWorld * vec4(transformed, 1.0)).xyz;
  vNW = mat3(kWorld) * objectNormal;`;

const PHOTO = `
  /* The same photo five times larger and turned, for ground far enough away to show the repeats */
  const mat2 LARGE = mat2(0.1517, 0.1143, -0.1143, 0.1517);
  void photo(sampler2D colours, sampler2D bumps, vec2 uv, vec2 dx, vec2 dy, float share, float large, inout vec4 colour, out vec2 lean) {
    lean = vec2(0.0);
    if (large < 1.0) {
      float k = share * (1.0 - large);
      colour += textureGrad(colours, uv, dx, dy) * k;
      #ifndef LITE
        lean += (textureGrad(bumps, uv, dx, dy).xy * 2.0 - 1.0) * k;
      #endif
    }
    if (large > 0.0) {
      float k = share * large;
      colour += textureGrad(colours, LARGE * uv, LARGE * dx, LARGE * dy) * k;
      #ifndef LITE
        lean += ((textureGrad(bumps, LARGE * uv, LARGE * dx, LARGE * dy).xy * 2.0 - 1.0) * LARGE) * (k * 5.26);
      #endif
    }
  }
`;

const LAYERS = `
  vec3 nw = normalize(vNW);
  float away = distance(cameraPosition, vW);
  vec3 gx = dFdx(vW), gy = dFdy(vW); // Reads inside branches need their gradients handed to them
  float large = smoothstep(15.0, 80.0, away);
  vec2 wide = texture2D(noiseMap, vW.xz * 0.0061).rg; // Whole hillsides
  vec2 near = texture2D(noiseMap, vW.zx * 0.041 + 0.37).rg; // Patches a few steps across
  float patches = wide.r * 0.6 + near.r * 0.4;

  // Snow lies above the snow line, lower on slopes the sun misses, and in wind-blown patches further down
  float above = vW.y - snowLine;
  float shaded = clamp(-nw.z * 0.28 + (1.0 - max(dot(nw, toSun), 0.0)) * 0.14, -0.15, 0.35);
  float snow = smoothstep(-2.6, 3.0, above + patches * 4.2 + shaded * 6.0) * smoothstep(0.46, 0.78, nw.y);
  if (above > -13.0 && nw.y > 0.72) {
    snow = max(snow, smoothstep(0.55, 0.72, near.g * 0.7 + wide.g * 0.3) * smoothstep(-13.0, -3.0, above) * smoothstep(0.72, 0.92, nw.y) * 0.85);
  }

  vec4 ground = vec4(0.0, 0.0, 0.0, 0.5); // Colour, height
  vec3 lean = vec3(0.0); // How the bumps tilt the surface
  float gloss = 0.03;
  if (snow < 0.985) {
    vec4 stone = vec4(0.0), loose = vec4(0.0);
    vec3 stoneLean = vec3(0.0);
    vec2 t = vec2(0.0);
    #ifdef BARE
      float scree = 0.0;
    #else
      float scree = smoothstep(0.62, 0.84, nw.y + (near.g - 0.5) * 0.36);
    #endif
    if (scree < 0.995) {
      vec3 w = pow(abs(nw), vec3(5.0));
      w = max(w / (w.x + w.y + w.z) - 0.12, 0.0); // Sides too faint to see are skipped
      w /= w.x + w.y + w.z;
      if (w.x > 0.0) { photo(rockMap, rockNor, vW.zy * 0.2, gx.zy * 0.2, gy.zy * 0.2, w.x, large, stone, t); stoneLean.zy += t; }
      if (w.y > 0.0) { photo(rockMap, rockNor, vW.xz * 0.2, gx.xz * 0.2, gy.xz * 0.2, w.y, large, stone, t); stoneLean.xz += t; }
      if (w.z > 0.0) { photo(rockMap, rockNor, vW.xy * 0.2, gx.xy * 0.2, gy.xy * 0.2, w.z, large, stone, t); stoneLean.xy += t; }
      // Beds of darker and paler stone, never quite level
      float beds = texture2D(noiseMap, vec2(vW.y * 0.023 + wide.g * 0.16, dot(vW.xz, vec2(0.0019, 0.0023)))).r;
      stone.rgb *= mix(0.76, 1.2, smoothstep(0.28, 0.72, beds));
    }
    vec2 looseLean = vec2(0.0);
    if (scree > 0.005) photo(gravelMap, gravelNor, vW.xz * 0.34, gx.xz * 0.34, gy.xz * 0.34, 1.0, large, loose, looseLean);
    // Stones stand proud of the dust around them
    float mixed = clamp(scree * 1.5 - 0.25 + (loose.a - stone.a) * 3.2 * scree * (1.0 - scree), 0.0, 1.0);
    ground = mix(stone, loose, mixed);
    lean = mix(stoneLean, vec3(looseLean.x, 0.0, looseLean.y), mixed);

    ground.rgb *= mix(vec3(0.88, 0.95, 1.05), vec3(1.14, 1.0, 0.82), smoothstep(0.25, 0.75, wide.r)); // Grey stone to ochre dust
    ground.rgb *= 0.80 + 0.40 * patches;
    #ifndef BARE
      float dry = mixed * smoothstep(0.52, 0.78, near.r) * (1.0 - smoothstep(-12.0, -4.0, above));
      ground.rgb = mix(ground.rgb, vec3(0.21, 0.175, 0.09) * (0.55 + 0.9 * ground.a), dry * 0.45); // Dead grass
      float damp = (1.0 - smoothstep(1.2, 6.2, vW.y)) * mixed;
      ground.rgb *= 1.0 - 0.14 * damp;
      gloss += 0.05 * damp;
    #endif
  }
  float cover = 0.0;
  if (snow > 0.004) {
    vec4 powder = vec4(0.0);
    vec2 t = vec2(0.0);
    photo(snowMap, snowNor, vW.xz * 0.21, gx.xz * 0.21, gy.xz * 0.21, 1.0, large, powder, t);
    // It fills the hollows first, and leaves the highest stones bare
    cover = snow < 0.985 ? smoothstep(0.34, 0.60, snow * 1.2 + (powder.a - ground.a) * 0.34) : 1.0;
    ground = mix(ground, powder, cover);
    lean = mix(lean, vec3(t.x, 0.0, t.y) * 0.8, cover);
    gloss = mix(gloss, 0.16, cover);
  }
  diffuseColor.rgb = ground.rgb;
  vec3 worldNormal = normalize(nw + lean * (1.0 - smoothstep(130.0, 260.0, away)));
  float open = clamp(vAO * mix(0.74, 1.06, ground.a), 0.0, 1.0); // How much sky the spot can see
`;

/* After the lights: skylight is kept out of crevices, and the sun glances off snow and wet stone.
   The game has one directional light, so directLight still holds the sun, shadows included. */
const GLANCE = `
  reflectedLight.indirectDiffuse *= open;
  #if NUM_DIR_LIGHTS > 0
    vec3 halfway = normalize(geometryViewDir + directLight.direction);
    float glance = pow(max(dot(normal, halfway), 0.0), 34.0) * gloss;
    #ifndef LITE
      if (cover > 0.6 && away < 20.0) { // Single crystals
        vec2 at = vW.xz * 38.0;
        vec3 r = fract(floor(at).xyx * vec3(0.1031, 0.1030, 0.0973));
        r += dot(r, r.yzx + 33.33);
        r = fract((r.xxy + r.yzz) * r.zyx);
        vec3 facet = normalize(normal + (r - 0.5) * 1.1);
        glance += step(0.9, r.x) * (1.0 - smoothstep(0.1, 0.42, length(fract(at) - 0.5))) * pow(max(dot(facet, halfway), 0.0), 120.0) * 7.0 * (1.0 - away / 20.0);
      }
    #endif
    reflectedLight.directDiffuse += directLight.color * glance;
  #endif
`;

const grounds = new Map();

/* bare: stone only, for boulders and crags. Otherwise level ground is covered in scree. */
export function groundMaterial(snowLine = 12, { bare = false, lite = false } = {}) {
  const key = `${snowLine}|${bare}|${lite}`;
  if (grounds.has(key)) return grounds.get(key);
  const m = new THREE.MeshLambertMaterial();
  m.userData.shared = true;
  if (bare) m.defines = { ...m.defines, BARE: 1 };
  if (lite) m.defines = { ...m.defines, LITE: 1 };
  const uniforms = {
    snowLine: { value: snowLine },
    toSun: AIR.uSunDir,
    noiseMap: noiseTexture(),
    rockMap: groundTexture('rock', 'Diffuse'), rockNor: groundTexture('rock', 'nor_gl'),
    gravelMap: groundTexture('gravel', 'Diffuse'), gravelNor: groundTexture('gravel', 'nor_gl'),
    snowMap: groundTexture('snow', 'Diffuse'), snowNor: groundTexture('snow', 'nor_gl'),
  };
  m.customProgramCacheKey = () => 'kargil-ground';
  m.onBeforeCompile = (s) => {
    bindLight(s);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = `attribute float aAO;\nvarying vec3 vW, vNW;\nvarying float vAO;\n${s.vertexShader.replace('#include <project_vertex>', `${WORLD_POSITION}\n  vAO = aAO > 0.0 ? aAO : 1.0; // Shapes without it count as open`)}`;
    s.fragmentShader = `uniform sampler2D noiseMap, rockMap, rockNor, gravelMap, gravelNor, snowMap, snowNor;
      uniform float snowLine;
      uniform vec3 toSun;
      varying vec3 vW, vNW;
      varying float vAO;
      ${PHOTO}
      ${s.fragmentShader
        .replace('#include <map_fragment>', LAYERS)
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(worldNormal, 0.0)).xyz);')
        .replace('#include <aomap_fragment>', GLANCE)}`;
  };
  grounds.set(key, m);
  return m;
}

/* ---------- Tarmac ---------- */

/* Expects u across the road (0 to 1) and v along it in metres. */
export function asphaltMaterial() {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const uniforms = {
    noiseMap: noiseTexture(),
    roadMap: groundTexture('asphalt', 'Diffuse'), roadNor: groundTexture('asphalt', 'nor_gl'),
    gravelMap: groundTexture('gravel', 'Diffuse'), gravelNor: groundTexture('gravel', 'nor_gl'),
  };
  m.customProgramCacheKey = () => 'kargil-asphalt';
  m.onBeforeCompile = (s) => {
    bindLight(s);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = `varying vec2 vRoad;\nvarying vec3 vW;\n${s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vRoad = uv;\n  vW = (modelMatrix * vec4(transformed, 1.0)).xyz;')}`;
    s.fragmentShader = `uniform sampler2D noiseMap, roadMap, roadNor, gravelMap, gravelNor;
      varying vec2 vRoad;
      varying vec3 vW;
      ${s.fragmentShader
        .replace('#include <map_fragment>', `
          vec2 uv = vW.xz * 0.22;
          vec4 tar = texture2D(roadMap, uv);
          vec4 grit = texture2D(gravelMap, vW.xz * 0.34);
          vec2 blot = texture2D(noiseMap, vW.xz * 0.031).rg;
          float side = abs(vRoad.x - 0.5) * 2.0;
          vec3 road = tar.rgb * (0.72 + 0.62 * blot.r); // Patched and sun-bleached unevenly
          float rut = exp(-pow((abs(vRoad.x - 0.5) - 0.22) * 11.0, 2.0));
          road *= 1.0 - 0.2 * rut;
          // Worn paint: a broken centre line and faint edges
          float worn = smoothstep(0.42, 0.62, tar.a * 0.5 + blot.g * 0.55);
          float dash = (1.0 - smoothstep(0.010, 0.013, abs(vRoad.x - 0.5))) * step(0.45, fract(vRoad.y * 0.085));
          float line = (1.0 - smoothstep(0.008, 0.012, abs(side - 0.82)));
          road = mix(road, vec3(0.62, 0.52, 0.22), dash * worn * 0.75);
          road = mix(road, vec3(0.58, 0.57, 0.54), line * worn * 0.5);
          // Grit blown in from the verges, lying where the tarmac is low
          float dust = clamp(smoothstep(0.66, 1.0, side) * 1.5 + smoothstep(0.5, 0.8, blot.g) * 0.42 - 0.1 + (grit.a - tar.a) * 0.4, 0.0, 1.0);
          diffuseColor.rgb = mix(road, grit.rgb * 0.92, dust);
          vec2 lean = mix(texture2D(roadNor, uv).xy, texture2D(gravelNor, vW.xz * 0.34).xy, dust) * 2.0 - 1.0;
          float gloss = mix(0.05 + 0.05 * rut, 0.02, dust);`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(lean.x * 0.7, 1.0, lean.y * 0.7, 0.0)).xyz);')
        .replace('#include <aomap_fragment>', `
          #if NUM_DIR_LIGHTS > 0
            reflectedLight.directDiffuse += directLight.color * pow(max(dot(normal, normalize(geometryViewDir + directLight.direction)), 0.0), 24.0) * gloss;
          #endif`)}`;
  };
  return m;
}

/* ---------- Mountains on the skyline ---------- */

/* Too far for photos of pebbles: the rock scan at the scale of a cliff, and snow placed by height and slope. */
export function mountainMaterial(snowY) {
  const m = new THREE.MeshLambertMaterial();
  const uniforms = { uSnowY: { value: snowY }, noiseMap: noiseTexture(), rockMap: groundTexture('rock', 'Diffuse') };
  m.customProgramCacheKey = () => 'kargil-mountain';
  m.onBeforeCompile = (s) => {
    bindLight(s);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = `varying vec3 vW, vNW;\n${s.vertexShader.replace('#include <project_vertex>', WORLD_POSITION)}`;
    s.fragmentShader = `uniform float uSnowY;
      uniform sampler2D noiseMap, rockMap;
      varying vec3 vW, vNW;
      ${s.fragmentShader
        .replace('#include <map_fragment>', `
          vec3 nw = normalize(vNW);
          vec4 broad = texture2D(noiseMap, vW.xz * 0.0034);
          vec4 fine = texture2D(noiseMap, (vW.xz + vW.y * vec2(0.62, 0.41)) * 0.0135);
          nw = normalize(nw + vec3(fine.b - 0.5, 0.0, fine.a - 0.5) * 1.1 + vec3(broad.b - 0.5, 0.0, broad.a - 0.5) * 0.5);
          float side = step(abs(nw.x), abs(nw.z));
          vec4 cliff = texture2D(rockMap, mix(vW.zy, vW.xy, side) * vec2(0.021, 0.030));
          float beds = texture2D(noiseMap, vec2(vW.y * 0.0085 + broad.g * 0.22, broad.r * 0.3)).g;
          vec3 stone = cliff.rgb * mix(0.62, 1.15, smoothstep(0.25, 0.75, beds)) * mix(vec3(0.86, 0.94, 1.04), vec3(1.10, 1.0, 0.86), broad.r);
          float ledge = nw.y + (fine.r - 0.5) * 0.45 + (cliff.a - 0.5) * 0.25;
          float snow = smoothstep(uSnowY - 18.0, uSnowY + 14.0, vW.y + (broad.g - 0.5) * 70.0) * smoothstep(0.50, 0.68, ledge);
          diffuseColor.rgb = mix(stone, vec3(0.74, 0.77, 0.82), snow);`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);')
        .replace('#include <aomap_fragment>', 'reflectedLight.directDiffuse *= cloudSun();')}`;
  };
  return m;
}
