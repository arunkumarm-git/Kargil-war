/* Falling snow, mist lying in the valleys, and snow or dust running before the wind.
   All of it stays put in the world and wraps round the camera, so walking through it feels right. */
import { THREE } from './three-global.js';
import { AIR, SKY_GLSL } from './sky.js';
import { noiseTexture } from './ground.js';

const CORNERS = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);

function quads(count, attributes) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.instanceCount = count;
  geo.setAttribute('position', new THREE.BufferAttribute(CORNERS, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [name, [data, size]] of Object.entries(attributes)) geo.setAttribute(name, new THREE.InstancedBufferAttribute(data, size));
  return geo;
}

function layer(geo, uniforms, vertexShader, fragmentShader, extra = {}) {
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...AIR, ...uniforms }, vertexShader, fragmentShader, ...extra,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

/* Flakes stretch along their path the way a camera shutter smears them. */
export function createSnowfall(count = 1800, area = 56) {
  const height = 26;
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) seed[i] = Math.random();
  const wind = { value: new THREE.Vector3(5, 0, 1.6) };
  const drift = { value: new THREE.Vector3() };
  const mesh = layer(quads(count, { aSeed: [seed, 4] }), { uWind: wind, uDrift: drift }, `
    attribute vec4 aSeed;
    uniform vec3 uWind, uDrift;
    uniform float uTime, uPixels;
    varying vec2 vAt;
    varying float vAlpha;
    varying vec3 vWorld;
    const vec3 BOX = vec3(${area.toFixed(1)}, ${height.toFixed(1)}, ${area.toFixed(1)});
    void main() {
      float fall = 1.3 + aSeed.w * 1.5;
      float turn = uTime * (1.1 + aSeed.x) + aSeed.y * 6.283;
      vec3 velocity = vec3(uWind.x, -fall, uWind.z) + vec3(cos(turn), 0.0, -sin(turn)) * 0.7;
      vec3 p = aSeed.xyz * BOX + uDrift + vec3(sin(turn), -fall * uTime, cos(turn)) * vec3(0.55, 1.0, 0.55);
      p = mod(p - cameraPosition, BOX) - BOX * 0.5; // From the camera
      float away = length(p);
      vWorld = cameraPosition + p;
      vec4 at = viewMatrix * vec4(vWorld, 1.0);

      vec2 along = (viewMatrix * vec4(velocity, 0.0)).xy;
      float speed = length(along);
      along = speed > 0.01 ? along / speed : vec2(0.0, 1.0);
      float size = 0.010 + 0.011 * aSeed.w * aSeed.w;
      // Never thinner than a pixel: far flakes fade instead of flickering
      float pixel = 2.0 * -at.z / (projectionMatrix[1][1] * uPixels);
      float wide = max(size, pixel * 0.8);
      float smear = min(speed * 0.011, 0.16);
      at.xy += along * position.y * (wide + smear) + vec2(-along.y, along.x) * position.x * wide;
      vAt = position.xy;
      vAlpha = (size / wide) * mix(1.0, 0.45, smear / 0.16) * smoothstep(0.35, 1.4, away) * (1.0 - smoothstep(BOX.x * 0.34, BOX.x * 0.5, max(abs(p.x), abs(p.z))))
        * (1.0 - smoothstep(BOX.y * 0.36, BOX.y * 0.5, abs(p.y)));
      gl_Position = projectionMatrix * at;
    }`, `
    ${SKY_GLSL}
    uniform vec3 uSkyLight, uSunLight;
    varying vec2 vAt;
    varying float vAlpha;
    varying vec3 vWorld;
    void main() {
      float r = dot(vAt, vAt);
      if (r > 1.0) discard;
      vec3 toward = normalize(vWorld - cameraPosition);
      float glow = pow(max(dot(toward, uSunDir), 0.0), 5.0); // Flakes light up in front of the sun
      vec3 c = uSkyLight * 1.05 + uSunLight * (0.08 + 0.42 * glow);
      gl_FragColor = vec4(throughAir(c, vWorld), vAlpha * (1.0 - r) * 0.95);
    }`);
  mesh.userData.update = (dt, windX = 5.5, windZ = 1.8) => {
    wind.value.set(windX * 0.75, 0, windZ * 0.75);
    drift.value.addScaledVector(wind.value, dt);
  };
  return mesh;
}

/* Soft sheets that ride over the ground: tall and slow for mist, low and fast for spindrift. They stay
   within `radius` of the viewer and never show an edge. */
function createSheets(heightAt, { count, radius, width, height, lift, opacity, speed, streaky, tint }) {
  const place = new Float32Array(count * 4); // Position, turn of the noise
  const shape = new Float32Array(count * 4); // Half width, half height, opacity, tilt along the wind
  const sheets = Array.from({ length: count }, () => ({
    x: (Math.random() * 2 - 1) * radius, z: (Math.random() * 2 - 1) * radius, size: 0.7 + Math.random() * 0.6, pace: 0.75 + Math.random() * 0.5, y: null,
  }));
  sheets.forEach((s, i) => {
    place[i * 4 + 3] = Math.random();
    shape.set([(width / 2) * s.size, (height / 2) * (0.8 + Math.random() * 0.4), 0.65 + Math.random() * 0.35, 0], i * 4);
  });
  const geo = quads(count, { aPlace: [place, 4], aShape: [shape, 4] });
  geo.attributes.aPlace.setUsage(THREE.DynamicDrawUsage);
  geo.attributes.aShape.setUsage(THREE.DynamicDrawUsage);
  const uniforms = {
    noiseMap: noiseTexture(), uAlong: { value: new THREE.Vector2(1, 0.3).normalize() }, uAlpha: { value: opacity }, uRadius: { value: radius },
    uTint: { value: new THREE.Color(...tint) },
  };
  const mesh = layer(geo, uniforms, `
    attribute vec4 aPlace, aShape;
    uniform vec2 uAlong;
    uniform float uRadius;
    varying vec2 vAt;
    varying vec3 vWorld;
    varying float vAlpha, vTurn;
    void main() {
      vec3 right = ${streaky ? 'vec3(uAlong.x, aShape.w, uAlong.y)' : 'vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0])'};
      vec3 up = ${streaky ? 'normalize(vec3(-uAlong.y * 0.9, 0.55, uAlong.x * 0.9))' : 'vec3(0.0, 1.0, 0.0)'};
      vWorld = aPlace.xyz + right * position.x * aShape.x + up * position.y * aShape.y;
      float away = distance(aPlace.xz, cameraPosition.xz);
      vAt = position.xy;
      vTurn = aPlace.w;
      vAlpha = aShape.z * smoothstep(${streaky ? '1.5, 6.0' : '7.0, 24.0'}, away) * (1.0 - smoothstep(uRadius * 0.7, uRadius, away));
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`, `
    ${SKY_GLSL}
    uniform sampler2D noiseMap;
    uniform vec3 uSkyLight, uSunLight, uTint;
    uniform float uTime, uAlpha;
    varying vec2 vAt;
    varying vec3 vWorld;
    varying float vAlpha, vTurn;
    void main() {
      vec2 edge = 1.0 - vAt * vAt;
      vec2 p = vAt * ${streaky ? 'vec2(0.10, 0.34)' : 'vec2(0.20, 0.07)'} + vec2(vTurn * 7.0 - uTime * ${streaky ? '0.45' : '0.006'}, vTurn * 3.0);
      float n = texture2D(noiseMap, p).r * 0.6 + texture2D(noiseMap, p * 2.3 + 0.4).g * 0.4;
      float a = edge.x * edge.y * edge.y * smoothstep(${streaky ? '0.42, 0.80' : '0.25, 0.80'}, n) * vAlpha * uAlpha;
      if (a < 0.003) discard;
      float glow = pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 4.0);
      vec3 c = (uSkyLight * 0.95 + uSunLight * (0.09 + 0.24 * glow)) * uTint;
      gl_FragColor = vec4(throughAir(c, vWorld), a);
    }`, { side: THREE.DoubleSide });

  const centre = new THREE.Vector3();
  mesh.userData.follow = (p) => centre.copy(p);
  mesh.userData.update = (dt, windX = 5, windZ = 1.6, gust = 0.7) => {
    const flat = Math.hypot(windX, windZ) || 1;
    uniforms.uAlong.value.set(windX / flat, windZ / flat);
    uniforms.uAlpha.value = opacity * (streaky ? 0.35 + gust * 0.8 : 1);
    sheets.forEach((s, i) => {
      s.x += windX * speed * s.pace * dt;
      s.z += windZ * speed * s.pace * dt;
      // Carried out of range, it starts again on the far side
      const dx = s.x - centre.x, dz = s.z - centre.z;
      if (Math.abs(dx) > radius) s.x -= Math.sign(dx) * radius * 2 * Math.ceil((Math.abs(dx) - radius) / (radius * 2));
      if (Math.abs(dz) > radius) s.z -= Math.sign(dz) * radius * 2 * Math.ceil((Math.abs(dz) - radius) / (radius * 2));
      const ground = heightAt(s.x, s.z) + lift;
      const jumped = s.y === null || Math.abs(ground - s.y) > 12;
      s.y = jumped ? ground : s.y + (ground - s.y) * Math.min(1, dt * (streaky ? 9 : 1.2));
      place[i * 4] = s.x;
      place[i * 4 + 1] = s.y;
      place[i * 4 + 2] = s.z;
      if (streaky) {
        const reach = width * 0.4;
        const ahead = heightAt(s.x + (windX / flat) * reach, s.z + (windZ / flat) * reach) + lift;
        shape[i * 4 + 3] = THREE.MathUtils.clamp((ahead - s.y) / reach, -0.9, 0.9);
      }
    });
    geo.attributes.aPlace.needsUpdate = true;
    if (streaky) geo.attributes.aShape.needsUpdate = true;
  };
  return mesh;
}

export const createMist = (heightAt, count = 30) =>
  createSheets(heightAt, { count, radius: 90, width: 34, height: 7, lift: 1.9, opacity: 0.34, speed: 0.1, streaky: false, tint: [1, 1, 1] });

/* tint: white for snow, ochre for dust */
export const createSpindrift = (heightAt, count = 22, tint = [1, 1, 1]) =>
  createSheets(heightAt, { count, radius: 42, width: 13, height: 1.9, lift: 0.32, opacity: 0.42, speed: 0.95, streaky: true, tint });
