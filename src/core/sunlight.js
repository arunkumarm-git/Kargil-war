/* Direct sunlight on every surface: a soft filter for the shadow map near the camera, the shadows of whole
   mountains beyond it, and clouds passing over. */
import { THREE } from './three-global.js';

/* Live values shared by every lit material; see bindSunlight. */
export const SUNLIGHT = {
  uSunMap: { value: new THREE.DataTexture(new Float32Array([-1e4]), 1, 1, THREE.RedFormat, THREE.FloatType) },
  uSunMapRect: { value: new THREE.Vector4(0, 0, -1, -1) }, // World x, z to map: scale, then offset
  uCloudMap: { value: null },
  uCloudShade: { value: new THREE.Vector3(0, 0, 0) }, // Drift x, drift z, how much they dim the sun
};
SUNLIGHT.uSunMap.value.needsUpdate = true;

export function bindSunlight(shader) {
  if (shader?.uniforms) Object.assign(shader.uniforms, SUNLIGHT);
}

/* Expects a world position in vFogW. */
export const SUN_GLSL = `
#ifdef USE_FOG
  uniform highp sampler2D uSunMap;
  uniform sampler2D uCloudMap;
  uniform vec4 uSunMapRect;
  uniform vec3 uCloudShade;
  /* The map holds the height that the mountains' shadow reaches above each point. */
  float farSun() {
    vec2 p = vFogW.xz * uSunMapRect.xy + uSunMapRect.zw;
    vec2 inside = step(vec2(0.0), p) * step(p, vec2(1.0));
    float top = texture2D(uSunMap, p).r;
    return mix(1.0, smoothstep(top - 0.5, top + 1.3, vFogW.y), inside.x * inside.y);
  }
  float cloudSun() {
    return 1.0 - uCloudShade.z * smoothstep(0.42, 0.72, texture2D(uCloudMap, vFogW.xz * 0.0031 + uCloudShade.xy).g);
  }
#else
  float farSun() { return 1.0; }
  float cloudSun() { return 1.0; }
#endif
`;

const FILTER = `
  float lit(sampler2D map, vec2 at, float z) { return step(z, unpackRGBAToDepth(textureLod(map, at, 0.0))); }

  /* Four by four reads, but only where a shadow has an edge. If the corners and the middle agree, so do the rest. */
  float getShadow(sampler2D shadowMap, vec2 shadowMapSize, float shadowBias, float shadowRadius, vec4 shadowCoord) {
    vec3 c = shadowCoord.xyz / shadowCoord.w;
    vec2 q = abs(c.xy * 2.0 - 1.0);
    float rim = max(q.x, q.y); // 0 in the middle of the map, 1 at its border
    if (rim >= 1.0 || c.z >= 1.0) return farSun();
    float z = c.z + shadowBias;
    vec2 texel = 1.0 / shadowMapSize;
    vec2 p = c.xy * shadowMapSize - 0.5;
    vec2 f = fract(p);
    vec2 base = (floor(p) + 0.5) * texel;
    float sum = lit(shadowMap, base - texel, z) + lit(shadowMap, base + texel * 2.0, z)
      + lit(shadowMap, base + texel * vec2(2.0, -1.0), z) + lit(shadowMap, base + texel * vec2(-1.0, 2.0), z)
      + lit(shadowMap, c.xy, z);
    float shadow = sum * 0.2;
    if (sum > 0.5 && sum < 4.5) {
      vec4 wx = vec4(1.0 - f.x, 1.0, 1.0, f.x), wy = vec4(1.0 - f.y, 1.0, 1.0, f.y);
      shadow = 0.0;
      for (int y = 0; y < 4; y++) {
        for (int x = 0; x < 4; x++) shadow += wx[x] * wy[y] * lit(shadowMap, base + texel * vec2(float(x - 1), float(y - 1)), z);
      }
      shadow /= 9.0;
    }
    return rim > 0.86 ? mix(shadow, farSun(), smoothstep(0.86, 1.0, rim)) : shadow;
  }
`;

/* Replaces three.js's shadow lookup in every built-in material. */
export function patchSunlight() {
  const C = THREE.ShaderChunk;
  const chunk = C.shadowmap_pars_fragment;
  const from = chunk.indexOf('float getShadow(');
  const to = chunk.indexOf('vec2 cubeToUV(');
  const pars = chunk.slice(0, from) + FILTER + chunk.slice(to);
  C.shadowmap_pars_fragment = `${SUN_GLSL}\n${pars}`;

  const start = C.lights_fragment_begin.indexOf('getDirectionalLightInfo( directionalLight, directLight );');
  const end = C.lights_fragment_begin.indexOf('RE_Direct( directLight', start);
  C.lights_fragment_begin = `${C.lights_fragment_begin.slice(0, start)}getDirectionalLightInfo( directionalLight, directLight );
    #if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
    directionalLightShadow = directionalLightShadows[ i ];
    if ( receiveShadow ) directLight.color *= cloudSun() * getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] );
    #else
    directLight.color *= cloudSun() * farSun();
    #endif

    ${C.lights_fragment_begin.slice(end)}`;
}

/* Works out where the mountains keep the sun off the ground. heightAt covers `width` by `depth` metres
   with its corner at (minX, minZ). reach: how far away a ridge can still throw its shadow. */
export function bakeSunMap(heightAt, { minX, minZ, width, depth }, sunDir, { cells = 160, reach = 210 } = {}) {
  const cell = Math.max(width, depth) / cells;
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(depth / cell);
  const flat = Math.max(Math.hypot(sunDir.x, sunDir.z), 0.001);
  const dx = sunDir.x / flat, dz = sunDir.z / flat;
  const climb = Math.max(sunDir.y, 0.02) / flat; // How far a ray rises per metre along the ground

  // Heights once on a grid; the marches below read them back
  const h = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) h[j * cols + i] = heightAt(minX + (i + 0.5) * cell, minZ + (j + 0.5) * cell);
  }
  const top = new Float32Array(cols * rows);
  const steps = Math.ceil(reach / cell);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let shade = -1e4;
      for (let s = 1; s <= steps; s++) {
        const u = i + dx * s, v = j + dz * s;
        const a = Math.floor(u), b = Math.floor(v);
        if (a < 0 || b < 0 || a >= cols - 1 || b >= rows - 1) break;
        const f = u - a, g = v - b, k = b * cols + a;
        const ground = (h[k] * (1 - f) + h[k + 1] * f) * (1 - g) + (h[k + cols] * (1 - f) + h[k + cols + 1] * f) * g;
        shade = Math.max(shade, ground - s * cell * climb);
      }
      // Never far below the ground, so blending between neighbours stays sharp
      top[j * cols + i] = Math.max(shade, h[j * cols + i] - 6);
    }
  }
  const map = new THREE.DataTexture(Uint16Array.from(top, THREE.DataUtils.toHalfFloat), cols, rows, THREE.RedFormat, THREE.HalfFloatType);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const old = SUNLIGHT.uSunMap.value;
  SUNLIGHT.uSunMap.value = map;
  SUNLIGHT.uSunMapRect.value.set(1 / (cols * cell), 1 / (rows * cell), -minX / (cols * cell), -minZ / (rows * cell));
  old.dispose();
  return { top, cols, rows, cell };
}

/* No mountains around, as in the walled courtyard. */
export function clearSunMap() {
  SUNLIGHT.uSunMapRect.value.set(0, 0, -1, -1);
}
