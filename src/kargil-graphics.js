/* Mountain graphics for the Kargil game (Three.js 0.160.0).
   Features:
   - Triplanar PBR rock/gravel/snow shader using CC0 Poly Haven Diffuse, Rough & Normal maps
   - Screen-space derivative normal mapping (crisp raking sunlight on slopes)
   - Baked terrain slope/cavity ambient occlusion (aAO attribute)
   - 360-degree distant snow-capped Himalayan horizon ring
   - Instanced angular scree stones & animated mountain stream water shader
   - Shared fluffy soft-smoke sprite texture for explosions/dust/camp smoke */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const T = THREE;
const G = { time: { value: 0 }, wind: { value: 1.0 } };
let fogPatched = false;

const texLoader = new T.TextureLoader();
const sharedTexCache = new Map();

function loadRepeatTex(url, isColor = true) {
  if (sharedTexCache.has(url)) return sharedTexCache.get(url);
  const t = texLoader.load(url, () => {}, undefined, () => {});
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  if (isColor) t.colorSpace = T.SRGBColorSpace;
  t.userData.shared = true;
  sharedTexCache.set(url, t);
  return t;
}

const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const noise = (x, y) => {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const f = x - i;
  const g = y - j;
  const u = f * f * (3 - 2 * f);
  const v = g * g * (3 - 2 * g);
  return (
    (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) +
    (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
  );
};

const ridged = (x, y) => {
  let a = 0.5;
  let s = 0;
  let w = 1;
  for (let o = 0; o < 6; o++) {
    let n = 1 - Math.abs(noise(x, y) * 2 - 1);
    n *= n * w;
    w = Math.min(1, n * 2);
    s += n * a;
    a *= 0.5;
    x *= 2.03;
    y *= 2.03;
  }
  return s;
};

/* Height fog: thick low down. Safe to call repeatedly; patches ShaderChunk once. */
G.heightFog = () => {
  if (fogPatched) return;
  fogPatched = true;
  const C = T.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogW;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\nvFogW=(inverse(viewMatrix)*mvPosition).xyz;\n#endif';
  C.fog_pars_fragment =
    '#ifdef USE_FOG\nuniform vec3 fogColor;uniform float fogDensity;varying vec3 vFogW;\n#endif';
  C.fog_fragment =
    '#ifdef USE_FOG\nfloat fd=length(vFogW-cameraPosition)*fogDensity*(.32+1.65*exp(-max(vFogW.y,0.)*.14));\ngl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-fd));\n#endif';
};

/* Shared fluffy cloud/smoke sprite texture (zero external image needed). */
G.softSmokeTexture = () => {
  const key = '__soft_smoke__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 6; i++) {
    const ox = 64 + (Math.random() - 0.5) * 32;
    const oy = 64 + (Math.random() - 0.5) * 32;
    const r = 34 + Math.random() * 20;
    const grad = ctx.createRadialGradient(ox, oy, 2, ox, oy, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.42)');
    grad.addColorStop(0.55, 'rgba(230,226,220,0.22)');
    grad.addColorStop(1, 'rgba(200,200,200,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

/* Crisp soft round snowflake texture for realistic layered snowfall. */
G.snowflakeTexture = () => {
  const key = '__snowflake__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(240,248,255,0.85)');
  g.addColorStop(1, 'rgba(220,235,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

/* Two-layer procedural snowfall whipped dynamically by wind gusts. */
G.snowfallHeavy = (n = 1800, area = 68) => {
  const group = new T.Group();
  const tex = G.snowflakeTexture();
  const height = 28;

  const makeLayer = (count, size, fallSpeed, driftMult, opacity) => {
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * area;
      pos[i * 3 + 1] = Math.random() * height;
      pos[i * 3 + 2] = (Math.random() - 0.5) * area;
      seed[i] = Math.random() * Math.PI * 2;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    const mat = new T.PointsMaterial({
      map: tex,
      color: 0xf4f8ff,
      size,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const pts = new T.Points(geo, mat);
    pts.frustumCulled = false;
    group.add(pts);
    return { pos, seed, geo, count, fallSpeed, driftMult };
  };

  const nearCount = Math.round(n * 0.42);
  const farCount = Math.max(100, n - nearCount);
  const near = makeLayer(nearCount, 0.22, 3.2, 1.0, 0.9);
  const spindrift = makeLayer(farCount, 0.11, 1.9, 1.85, 0.62);
  const half = area * 0.5;
  let elapsed = 0;

  group.userData.update = (dt, windX = 5.5, windZ = 1.8) => {
    elapsed += dt;
    for (const L of [near, spindrift]) {
      const a = L.pos;
      for (let i = 0; i < L.count; i++) {
        const s = L.seed[i];
        const swirl = Math.sin(elapsed * 2.1 + s) * 1.1;
        a[i * 3] += (windX * L.driftMult + swirl) * dt;
        a[i * 3 + 1] -= (L.fallSpeed + Math.sin(elapsed * 1.5 + s) * 0.5) * dt;
        a[i * 3 + 2] += (windZ * L.driftMult + Math.cos(elapsed * 1.7 + s) * 0.6) * dt;

        if (a[i * 3 + 1] < -2) a[i * 3 + 1] = height;
        if (a[i * 3] > half) a[i * 3] -= area;
        else if (a[i * 3] < -half) a[i * 3] += area;
        if (a[i * 3 + 2] > half) a[i * 3 + 2] -= area;
        else if (a[i * 3 + 2] < -half) a[i * 3 + 2] += area;
      }
      L.geo.attributes.position.needsUpdate = true;
    }
  };
  return group;
};

/* Procedural sweeping translucent air / wind ribbons across the mountains. */
G.windStreaks = (n = 36, area = 72) => {
  const group = new T.Group();
  const matBase = new T.MeshBasicMaterial({
    color: 0xe8f2fa,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const streaks = [];
  const half = area * 0.5;
  for (let i = 0; i < n; i++) {
    const len = 5.5 + Math.random() * 8.5;
    const h = 0.08 + Math.random() * 0.16;
    const geo = new T.PlaneGeometry(len, h);
    const mat = matBase.clone();
    const m = new T.Mesh(geo, mat);
    m.position.set(
      (Math.random() - 0.5) * area,
      1.0 + Math.random() * 14,
      (Math.random() - 0.5) * area
    );
    m.rotation.y = -0.25 + (Math.random() - 0.5) * 0.25;
    group.add(m);
    streaks.push({
      mesh: m,
      speedMult: 0.75 + Math.random() * 0.7,
      phase: Math.random() * Math.PI * 2,
      baseY: m.position.y,
    });
  }
  let t = 0;
  group.userData.update = (dt, windX = 7.0, windZ = 2.0, gust = 1.0) => {
    t += dt;
    for (const st of streaks) {
      st.mesh.position.x += windX * 2.1 * st.speedMult * dt;
      st.mesh.position.z += windZ * 2.1 * st.speedMult * dt;
      st.mesh.position.y = st.baseY + Math.sin(t * 2.2 + st.phase) * 0.55;
      st.mesh.material.opacity = Math.min(0.32, (0.08 + 0.16 * gust) * (0.65 + 0.35 * Math.sin(t * 3 + st.phase)));
      if (st.mesh.position.x > half) st.mesh.position.x -= area;
      if (st.mesh.position.z > half) st.mesh.position.z -= area;
    }
  };
  return group;
};

/* Shared glowing 4-point star flare texture (for glints & muzzle flashes). */
G.starFlareTexture = () => {
  const key = '__star_flare__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 1, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,244,210,0.75)');
  g.addColorStop(0.55, 'rgba(255,220,160,0.16)');
  g.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  // Crisp horizontal & vertical spikes
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(4, 62, 120, 4);
  ctx.fillRect(62, 4, 4, 120);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.userData.shared = true;
  sharedTexCache.set(key, tex);
  return tex;
};

function makeFallbackRockTexture() {
  const key = '__fallback_rock__';
  if (sharedTexCache.has(key)) return sharedTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  const img = x.createImageData(256, 256);
  for (let i = 0; i < 65536; i++) {
    const u = i % 256;
    const v = i >> 8;
    const n = noise(u / 16, v / 16) * 0.5 + noise(u / 4, v / 4) * 0.3 + hash(u, v) * 0.2;
    const k = 70 + n * 130;
    img.data.set([k * 1.07, k, k * 0.89, 255], i * 4);
  }
  x.putImageData(img, 0, 0);
  const map = new T.CanvasTexture(c);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.colorSpace = T.SRGBColorSpace;
  map.userData.shared = true;
  sharedTexCache.set(key, map);
  return map;
}

/* Triplanar PBR rock + gravel + snow shader backed by CC0 Poly Haven 1K Diffuse, Rough & Normal maps. */
G.rockMaterial = (snowLine = 12, usePbr = true) => {
  const m = new T.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 });
  m.userData.isSharedTex = true;

  if (!usePbr) {
    const map = makeFallbackRockTexture();
    m.onBeforeCompile = (s) => {
      s.uniforms.rockMap = { value: map };
      s.uniforms.snowLine = { value: snowLine };
      s.vertexShader =
        'attribute float aAO;\nvarying vec3 vW,vN;\nvarying float vAO;\n' +
        s.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;vN=normalize(mat3(modelMatrix)*objectNormal);vAO=aAO;'
        );
      s.fragmentShader =
        'uniform sampler2D rockMap;uniform float snowLine;varying vec3 vW,vN;varying float vAO;\n' +
        s.fragmentShader
          .replace(
            '#include <map_fragment>',
            'vec3 b=pow(abs(vN),vec3(4.));b/=b.x+b.y+b.z;\nvec3 rc=texture2D(rockMap,vW.yz*.18).rgb*b.x+texture2D(rockMap,vW.xz*.18).rgb*b.y+texture2D(rockMap,vW.xy*.18).rgb*b.z;\nfloat snow=smoothstep(-2.,3.,vW.y-snowLine+rc.r*5.)*smoothstep(.55,.82,vN.y);\ndiffuseColor.rgb=mix(rc,vec3(.84,.88,.93),snow)*clamp(vAO,0.55,1.0);'
          )
          .replace(
            '#include <roughnessmap_fragment>',
            'float roughnessFactor=mix(.95,.46,snow);'
          );
    };
    return m;
  }

  const rockDiff = loadRepeatTex('assets/textures/rock/Diffuse.jpg', true);
  const rockRough = loadRepeatTex('assets/textures/rock/Rough.jpg', false);
  const rockNor = loadRepeatTex('assets/textures/rock/nor_gl.jpg', false);
  const snowDiff = loadRepeatTex('assets/textures/snow/Diffuse.jpg', true);
  const snowRough = loadRepeatTex('assets/textures/snow/Rough.jpg', false);
  const snowNor = loadRepeatTex('assets/textures/snow/nor_gl.jpg', false);
  const gravelDiff = loadRepeatTex('assets/textures/gravel/Diffuse.jpg', true);
  const gravelRough = loadRepeatTex('assets/textures/gravel/Rough.jpg', false);
  const gravelNor = loadRepeatTex('assets/textures/gravel/nor_gl.jpg', false);

  m.onBeforeCompile = (s) => {
    s.uniforms.rockMap = { value: rockDiff };
    s.uniforms.rockRough = { value: rockRough };
    s.uniforms.rockNor = { value: rockNor };
    s.uniforms.snowMap = { value: snowDiff };
    s.uniforms.snowRough = { value: snowRough };
    s.uniforms.snowNor = { value: snowNor };
    s.uniforms.gravelMap = { value: gravelDiff };
    s.uniforms.gravelRough = { value: gravelRough };
    s.uniforms.gravelNor = { value: gravelNor };
    s.uniforms.snowLine = { value: snowLine };

    s.vertexShader =
      'attribute float aAO;\nvarying vec3 vW,vN;\nvarying float vAO;\n' +
      s.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;vN=normalize(mat3(modelMatrix)*objectNormal);vAO=aAO;'
      );

    s.fragmentShader =
      `uniform sampler2D rockMap,rockRough,rockNor,snowMap,snowRough,snowNor,gravelMap,gravelRough,gravelNor;
       uniform float snowLine;
       varying vec3 vW,vN;
       varying float vAO;\n` +
      s.fragmentShader
        .replace(
          '#include <map_fragment>',
          `vec3 b=pow(abs(vN),vec3(4.));b/=max(b.x+b.y+b.z,0.0001);
           vec3 rc=texture2D(rockMap,vW.yz*.14).rgb*b.x+texture2D(rockMap,vW.xz*.14).rgb*b.y+texture2D(rockMap,vW.xy*.14).rgb*b.z;
           vec3 gc=texture2D(gravelMap,vW.xz*.24).rgb;
           vec3 sc=texture2D(snowMap,vW.xz*.16).rgb;
           float flatMask=smoothstep(.66,.92,vN.y);
           float gravelMix=flatMask*smoothstep(snowLine-4.,1.5,vW.y+rc.g*2.5);
           vec3 groundCol=mix(rc*0.92,gc*0.85,gravelMix*0.72);
           float snow=smoothstep(-2.4,3.2,vW.y-snowLine+rc.r*4.8)*smoothstep(.50,.80,vN.y);
           float aoShade=clamp(vAO,0.52,1.0);
           diffuseColor.rgb=mix(groundCol,sc*vec3(0.95,0.97,1.03),snow)*aoShade;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float rRock=texture2D(rockRough,vW.xz*.14).r;
           float rGrav=texture2D(gravelRough,vW.xz*.24).r;
           float rSnow=texture2D(snowRough,vW.xz*.16).r;
           float baseR=mix(rRock,rGrav,flatMask*0.5);
           float roughnessFactor=clamp(mix(0.66+baseR*0.32,0.34+rSnow*0.28,snow),0.28,0.98);`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `vec3 rnX=texture2D(rockNor,vW.yz*.14).xyz*2.-1.;
           vec3 rnY=texture2D(rockNor,vW.xz*.14).xyz*2.-1.;
           vec3 rnZ=texture2D(rockNor,vW.xy*.14).xyz*2.-1.;
           vec3 gNor=texture2D(gravelNor,vW.xz*.24).xyz*2.-1.;
           vec3 sNor=texture2D(snowNor,vW.xz*.16).xyz*2.-1.;
           vec3 triN=normalize(vec3(rnX.x*b.x+rnY.x*b.y+rnZ.x*b.z,rnX.y*b.x+rnY.y*b.y+rnZ.y*b.z,1.0));
           vec3 blendedN=mix(mix(triN,gNor,flatMask*0.55),sNor,snow*0.75);
           vec3 viewPerturb=normalize(vec3(blendedN.xy*0.65,1.0));
           vec3 q0=dFdx(-vViewPosition.xyz),q1=dFdy(-vViewPosition.xyz);
           vec2 st0=dFdx(vW.xz),st1=dFdy(vW.xz);
           float det=st0.x*st1.y-st1.x*st0.y;
           if(abs(det)>1e-6){
             vec3 t=normalize((q0*st1.y-q1*st0.y)/det);
             vec3 bt=normalize((-q0*st1.x+q1*st0.x)/det);
             normal=normalize(t*viewPerturb.x+bt*viewPerturb.y+normal*viewPerturb.z);
           }`
        );
  };
  return m;
};

/* Ridged fractal mountains with thermal erosion & baked crevice/slope AO (aAO). */
G.terrain = (size = 160, height = 30, N = 144, options = {}) => {
  const {
    seedX = 3,
    seedZ = 7,
    snowLine = height * 0.4,
    erosionSteps = 18,
    heightFn = null,
    usePbr = true,
  } = options;

  const W = N + 1;
  const h = new Float32Array(W * W);
  for (let j = 0; j < W; j++) {
    for (let i = 0; i < W; i++) {
      const xNorm = i / N;
      const zNorm = j / N;
      if (heightFn) {
        const wx = (xNorm - 0.5) * size;
        const wz = (zNorm - 0.5) * size;
        h[j * W + i] = heightFn(wx, wz, ridged);
      } else {
        const d = Math.hypot(xNorm - 0.5, zNorm - 0.6);
        h[j * W + i] =
          ridged(xNorm * 4 + seedX, zNorm * 4 + seedZ) *
          height *
          Math.min(1, Math.max(0.08, (d - 0.08) * 2.6));
      }
    }
  }
  const talus = (size / N) * 0.9;
  for (let k = 0; k < erosionSteps; k++) {
    for (let j = 1; j < N; j++) {
      for (let i = 1; i < N; i++) {
        const a = j * W + i;
        for (const b of [a - 1, a + 1, a - W, a + W]) {
          const d = h[a] - h[b];
          if (d > talus) {
            const m = (d - talus) * 0.12;
            h[a] -= m;
            h[b] += m;
          }
        }
      }
    }
  }

  // Compute subtle crevice/valley ambient occlusion
  const ao = new Float32Array(W * W);
  for (let j = 0; j < W; j++) {
    for (let i = 0; i < W; i++) {
      const a = j * W + i;
      const center = h[a];
      const l = h[j * W + Math.max(0, i - 2)];
      const r = h[j * W + Math.min(N, i + 2)];
      const u = h[Math.max(0, j - 2) * W + i];
      const d = h[Math.min(N, j + 2) * W + i];
      const avg = (l + r + u + d) * 0.25;
      const cavity = Math.max(0, avg - center) * 0.18;
      ao[a] = Math.max(0.55, Math.min(1.0, 1.0 - cavity));
    }
  }

  const geo = new T.PlaneGeometry(size, size, N, N).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, h[i]);
  geo.setAttribute('aAO', new T.BufferAttribute(ao, 1));
  geo.computeVertexNormals();
  const mat = G.rockMaterial(snowLine, usePbr);
  const mesh = new T.Mesh(geo, mat);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.heightAt = (x, z) => {
    const clamp = (v) => Math.max(0, Math.min(N - 0.001, (v / size + 0.5) * N));
    const u = clamp(x);
    const v = clamp(z);
    const i = u | 0;
    const j = v | 0;
    const f = u - i;
    const g = v - j;
    const a = j * W + i;
    return (h[a] * (1 - f) + h[a + 1] * f) * (1 - g) + (h[a + W] * (1 - f) + h[a + W + 1] * f) * g;
  };
  return mesh;
};

/* 360-degree distant snow-capped Himalayan mountain backdrop ring (hides world edges!). */
G.horizonPeaks = (radius = 330, peakHeight = 140) => {
  const segs = 128;
  const rows = 4;
  const geo = new T.CylinderGeometry(radius, radius + 35, peakHeight, segs, rows, true);
  const p = geo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const col = new T.Color();

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const ang = Math.atan2(z, x);
    const ny = (y + peakHeight * 0.5) / peakHeight; // 0 bottom -> 1 top
    const ridge = ridged(Math.cos(ang) * 2.8 + 5.1, Math.sin(ang) * 2.8 + 2.3);
    const finalY = ny * peakHeight * (0.45 + ridge * 0.9) - 18;
    const radialScale = 1 + (1 - ny) * 0.14;
    p.setXYZ(i, x * radialScale, finalY, z * radialScale);

    // Rock dark blue-grey low down, snowy white peaks above
    const snowMix = Math.max(0, Math.min(1, (ny - 0.55 + ridge * 0.25) * 2.5));
    col.setRGB(
      0.34 + snowMix * 0.52,
      0.37 + snowMix * 0.52,
      0.44 + snowMix * 0.5
    );
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new T.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    side: T.BackSide,
    fog: true,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
};

/* Displaced boulder with safe aAO attribute so rockMaterial stays valid! */
G.boulder = (r = 1, mat = null) => {
  const geo = new T.IcosahedronGeometry(r, 3);
  const p = geo.attributes.position;
  const ao = new Float32Array(p.count);
  const v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.7 + 0.6 * ridged((v.x / r) * 1.7 + v.z / r + 5, (v.y / r) * 1.7 - v.z / r);
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, v.y * 0.72, v.z);
    ao[i] = Math.max(0.62, Math.min(1.0, 0.75 + (v.y / r) * 0.25));
  }
  geo.setAttribute('aAO', new T.BufferAttribute(ao, 1));
  geo.computeVertexNormals();
  const m = new T.Mesh(geo, mat || G.rockMaterial(14, true));
  m.castShadow = m.receiveShadow = true;
  return m;
};

/* Instanced sharp Himalayan scree rocks & pebbles (1 draw call!). */
G.screeRocks = (heightAt, n = 420, area = 170, excludeFn = null) => {
  const geo = new T.IcosahedronGeometry(0.28, 0);
  const p = geo.attributes.position;
  const v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    p.setXYZ(i, v.x * 1.25, v.y * 0.55, v.z * 0.95);
  }
  geo.computeVertexNormals();
  const mat = new T.MeshStandardMaterial({ color: 0x766e64, roughness: 0.96, flatShading: true });
  const mesh = new T.InstancedMesh(geo, mat, n);
  const o = new T.Object3D();
  let c = 0;
  for (let t = 0; c < n && t < n * 4; t++) {
    const x = (Math.random() - 0.5) * area;
    const z = (Math.random() - 0.5) * area;
    if (excludeFn && excludeFn(x, z)) continue;
    const y = heightAt(x, z);
    o.position.set(x, y + 0.02, z);
    o.rotation.set(Math.random() * 3, Math.random() * 6, Math.random() * 3);
    o.scale.setScalar(0.55 + Math.random() * 1.65);
    o.updateMatrix();
    mesh.setMatrixAt(c++, o.matrix);
  }
  mesh.count = c;
  mesh.receiveShadow = true;
  return mesh;
};

/* Animated glacial mountain stream ribbon flowing under bridges / ravines. */
G.mountainStream = (heightAt, xMin = -90, xMax = 90, zCenter = 68, width = 8.5) => {
  const segX = 48;
  const geo = new T.PlaneGeometry(xMax - xMin, width, segX, 4).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  const cx = (xMin + xMax) * 0.5;
  for (let i = 0; i < p.count; i++) {
    const wx = p.getX(i) + cx;
    const wz = p.getZ(i) + zCenter + Math.sin(wx * 0.06) * 2.2;
    p.setXYZ(i, wx, heightAt(wx, wz) + 0.14, wz);
  }
  geo.computeVertexNormals();

  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: G.time },
    vertexShader: `varying vec2 vUv; varying vec3 vW;
      void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vW;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      void main() {
        float flow = noise(vW.xz * vec2(0.45, 0.9) + vec2(uTime * 1.4, 0.0));
        float foam = smoothstep(0.58, 0.85, flow) + smoothstep(0.38, 0.05, abs(vUv.y - 0.5) * 2.0) * 0.0;
        vec3 deep = vec3(0.18, 0.34, 0.44);
        vec3 bright = vec3(0.76, 0.87, 0.94);
        vec3 col = mix(deep, bright, clamp(foam * 0.72 + flow * 0.25, 0.0, 1.0));
        float edgeAlpha = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
        gl_FragColor = vec4(col, 0.78 * edgeAlpha);
      }`,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return mesh;
};

function windy(color) {
  const m = new T.MeshStandardMaterial({ color, roughness: 1, side: T.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = G.time;
    s.uniforms.uWind = G.wind;
    s.vertexShader =
      'uniform float uTime;\nuniform float uWind;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nfloat wAmt=(sin(uTime*2.8+instanceMatrix[3][0]*.7+instanceMatrix[3][2]*.5)+.55)*uWind;\ntransformed.x+=wAmt*position.y*position.y*.22;'
      );
  };
  return m;
}

function scatter(geo, mat, n, area, heightAt, maxY, s0, s1, excludeFn = null) {
  const mesh = new T.InstancedMesh(geo, mat, n);
  const o = new T.Object3D();
  let c = 0;
  for (let t = 0; c < n && t < n * 6; t++) {
    const x = (Math.random() - 0.5) * area;
    const z = (Math.random() - 0.5) * area;
    const y = heightAt(x, z);
    if (y > maxY) continue;
    if (excludeFn && excludeFn(x, z, y)) continue;
    o.position.set(x, y - 0.03, z);
    o.rotation.y = Math.random() * 7;
    o.scale.setScalar(s0 + Math.random() * (s1 - s0));
    o.updateMatrix();
    mesh.setMatrixAt(c++, o.matrix);
  }
  mesh.count = c;
  mesh.castShadow = true;
  return mesh;
}

G.grass = (heightAt, n = 3000, area = 90, maxY = 8, excludeFn = null) => {
  const blades = [0, 1, 2, 3, 4].map((i) =>
    new T.ConeGeometry(0.025, 0.4, 3, 2, true)
      .translate(0, 0.2, 0)
      .rotateZ((i - 2) * 0.25)
      .rotateY(i * 1.3)
  );
  return scatter(mergeGeometries(blades), windy(0x88844c), n, area, heightAt, maxY, 0.5, 1.3, excludeFn);
};

G.junipers = (heightAt, n = 60, area = 110, maxY = 7, excludeFn = null) => {
  const wood = [];
  const leaf = [];
  (function branch(m, len, r, d) {
    wood.push(new T.CylinderGeometry(r * 0.6, r, len, 5).translate(0, len / 2, 0).applyMatrix4(m));
    const tip = m.clone().multiply(new T.Matrix4().makeTranslation(0, len, 0));
    if (!d) {
      leaf.push(new T.IcosahedronGeometry(0.28, 0).applyMatrix4(tip));
      return;
    }
    for (let i = 0; i < 3; i++) {
      branch(
        tip
          .clone()
          .multiply(new T.Matrix4().makeRotationY(i * 2.1))
          .multiply(new T.Matrix4().makeRotationZ(0.7)),
        len * 0.75,
        r * 0.6,
        d - 1
      );
    }
  })(new T.Matrix4(), 0.7, 0.1, 3);

  const g = new T.Group();
  const origRand = Math.random;
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [geo, col] of [
    [mergeGeometries(wood), 0x5a4330],
    [mergeGeometries(leaf), 0x3b4e30],
  ]) {
    seed = 1;
    Math.random = rnd;
    g.add(scatter(geo, windy(col), n, area, heightAt, maxY, 0.5, 1.15, excludeFn));
    Math.random = origRand;
  }
  return g;
};

/* Ray-marched cloud layer (used on High graphics tier). */
G.clouds = (sunDir) => {
  const m = new T.ShaderMaterial({
    side: T.BackSide,
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: G.time, sun: { value: sunDir.clone() } },
    vertexShader:
      'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
    fragmentShader: `uniform float uTime;uniform vec3 sun;varying vec3 w;
    float h(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
    float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1)),f.x),f.y),f.z);}
    float dens(vec3 p){vec3 q=p*.06+vec3(uTime*.04,0,0);float v=n(q)*.57+n(q*2.7)*.29+n(q*6.1)*.14;return smoothstep(.52,.75,v)*smoothstep(40.,46.,p.y)*smoothstep(60.,50.,p.y);}
    void main(){vec3 d=normalize(w-cameraPosition);if(d.y<.02)discard;
      float a=(40.-cameraPosition.y)/d.y,b=min((60.-cameraPosition.y)/d.y,a+120.),st=(b-a)/24.,t=a+st*h(d*99.),al=0.;vec3 c=vec3(0);
      for(int i=0;i<24;i++){vec3 p=cameraPosition+d*t;float q=dens(p);if(q>.01){float lit=clamp((q-dens(p+sun*4.))*1.5+.5,0.,1.);float s=1.-exp(-q*st*.18);c+=(1.-al)*s*mix(vec3(.3,.34,.45),vec3(1.2,.95,.75),lit);al+=(1.-al)*s;}t+=st;if(al>.95)break;}
      gl_FragColor=vec4(c/max(al,.001),al*smoothstep(.02,.15,d.y));}`,
  });
  const mesh = new T.Mesh(new T.BoxGeometry(600, 200, 600), m);
  mesh.renderOrder = 1;
  return mesh;
};

/* Drifting mist puffs */
G.mist = (heightAt, n = 40, area = 110) => {
  const mat = new T.SpriteMaterial({
    map: G.softSmokeTexture(),
    opacity: 0.16,
    depthWrite: false,
    color: 0xeaf0f5,
  });
  const g = new T.Group();
  const half = area / 2;
  for (let i = 0; i < n; i++) {
    const s = new T.Sprite(mat);
    const px = (Math.random() - 0.5) * area;
    const pz = (Math.random() - 0.5) * area;
    s.position.set(px, heightAt(px, pz) + 1.8 + Math.random() * 2.2, pz);
    s.scale.set(11 + Math.random() * 5, 4.5, 1);
    g.add(s);
  }
  g.userData.update = (dt) => {
    for (const s of g.children) {
      s.position.x += dt * 0.72;
      if (s.position.x > half) s.position.x = -half;
    }
  };
  return g;
};

G.ridged = ridged;
G.noise = noise;
G.hash = hash;

window.KargilGraphics = G;
export const KargilGraphics = G;
export default G;
