/* Mountain graphics for the Kargil game.
   Uses CC0 Poly Haven PBR textures (rocky_terrain_02, snow_02, gravel) when available,
   falling back gracefully to procedural textures. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const T = THREE;
const G = { time: { value: 0 } };
let fogPatched = false;

const texLoader = new T.TextureLoader();
const sharedTexCache = new Map();

function loadRepeatTex(url, isColor = true) {
  if (sharedTexCache.has(url)) return sharedTexCache.get(url);
  const t = texLoader.load(
    url,
    () => {},
    undefined,
    () => {
      /* Keep fallback texture silently if missing */
    }
  );
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  if (isColor) t.colorSpace = T.SRGBColorSpace;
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
    '#ifdef USE_FOG\nfloat fd=length(vFogW-cameraPosition)*fogDensity*(.32+1.65*exp(-max(vFogW.y,0.)*.16));\ngl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-fd));\n#endif';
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
  sharedTexCache.set(key, map);
  return map;
}

/* Triplanar PBR rock + gravel + snow shader backed by CC0 Poly Haven 1K maps. */
G.rockMaterial = (snowLine = 12, usePbr = true) => {
  const m = new T.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 });
  m.userData.isSharedTex = true;

  if (!usePbr) {
    const map = makeFallbackRockTexture();
    m.onBeforeCompile = (s) => {
      s.uniforms.rockMap = { value: map };
      s.uniforms.snowLine = { value: snowLine };
      s.vertexShader =
        'varying vec3 vW,vN;\n' +
        s.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;vN=normalize(mat3(modelMatrix)*objectNormal);'
        );
      s.fragmentShader =
        'uniform sampler2D rockMap;uniform float snowLine;varying vec3 vW,vN;\n' +
        s.fragmentShader
          .replace(
            '#include <map_fragment>',
            'vec3 b=pow(abs(vN),vec3(4.));b/=b.x+b.y+b.z;\nvec3 rc=texture2D(rockMap,vW.yz*.18).rgb*b.x+texture2D(rockMap,vW.xz*.18).rgb*b.y+texture2D(rockMap,vW.xy*.18).rgb*b.z;\nfloat snow=smoothstep(-2.,3.,vW.y-snowLine+rc.r*5.)*smoothstep(.55,.82,vN.y);\ndiffuseColor.rgb=mix(rc,vec3(.84,.88,.93),snow);'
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
  const snowDiff = loadRepeatTex('assets/textures/snow/Diffuse.jpg', true);
  const snowRough = loadRepeatTex('assets/textures/snow/Rough.jpg', false);
  const gravelDiff = loadRepeatTex('assets/textures/gravel/Diffuse.jpg', true);
  const gravelRough = loadRepeatTex('assets/textures/gravel/Rough.jpg', false);

  m.onBeforeCompile = (s) => {
    s.uniforms.rockMap = { value: rockDiff };
    s.uniforms.rockRough = { value: rockRough };
    s.uniforms.snowMap = { value: snowDiff };
    s.uniforms.snowRough = { value: snowRough };
    s.uniforms.gravelMap = { value: gravelDiff };
    s.uniforms.gravelRough = { value: gravelRough };
    s.uniforms.snowLine = { value: snowLine };

    s.vertexShader =
      'varying vec3 vW,vN;\n' +
      s.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;vN=normalize(mat3(modelMatrix)*objectNormal);'
      );

    s.fragmentShader =
      `uniform sampler2D rockMap,rockRough,snowMap,snowRough,gravelMap,gravelRough;
       uniform float snowLine;
       varying vec3 vW,vN;\n` +
      s.fragmentShader
        .replace(
          '#include <map_fragment>',
          `vec3 b=pow(abs(vN),vec3(4.));b/=max(b.x+b.y+b.z,0.0001);
           vec3 rc=texture2D(rockMap,vW.yz*.14).rgb*b.x+texture2D(rockMap,vW.xz*.14).rgb*b.y+texture2D(rockMap,vW.xy*.14).rgb*b.z;
           vec3 gc=texture2D(gravelMap,vW.xz*.24).rgb;
           vec3 sc=texture2D(snowMap,vW.xz*.16).rgb;
           float flatMask=smoothstep(.66,.92,vN.y);
           float gravelMix=flatMask*smoothstep(snowLine-4.,1.5,vW.y+rc.g*2.5);
           vec3 groundCol=mix(rc*0.92,gc*0.86,gravelMix*0.72);
           float snow=smoothstep(-2.4,3.2,vW.y-snowLine+rc.r*4.8)*smoothstep(.50,.80,vN.y);
           float cragShade=0.78+0.28*smoothstep(0.3,0.95,vN.y);
           diffuseColor.rgb=mix(groundCol*cragShade,sc*vec3(0.95,0.97,1.02),snow);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float rRock=texture2D(rockRough,vW.xz*.14).r;
           float rGrav=texture2D(gravelRough,vW.xz*.24).r;
           float rSnow=texture2D(snowRough,vW.xz*.16).r;
           float baseR=mix(rRock,rGrav,flatMask*0.5);
           float roughnessFactor=clamp(mix(0.68+baseR*0.3,0.38+rSnow*0.28,snow),0.3,0.98);`
        );
  };
  return m;
};

/* Ridged fractal mountains with thermal erosion. userData.heightAt(x,z) */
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

  const geo = new T.PlaneGeometry(size, size, N, N).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, h[i]);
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

/* Displaced boulder */
G.boulder = (r = 1, mat = null) => {
  const geo = new T.IcosahedronGeometry(r, 3);
  const p = geo.attributes.position;
  const v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(
      0.7 + 0.6 * ridged((v.x / r) * 1.7 + v.z / r + 5, (v.y / r) * 1.7 - v.z / r)
    );
    p.setXYZ(i, v.x, v.y * 0.72, v.z);
  }
  geo.computeVertexNormals();
  const m = new T.Mesh(geo, mat || G.rockMaterial(14, true));
  m.castShadow = m.receiveShadow = true;
  return m;
};

function windy(color) {
  const m = new T.MeshStandardMaterial({ color, roughness: 1, side: T.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = G.time;
    s.vertexShader =
      'uniform float uTime;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed.x+=sin(uTime*2.+instanceMatrix[3][0]+instanceMatrix[3][2])*position.y*position.y*.12;'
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
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,.5)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = r;
  x.fillRect(0, 0, 64, 64);
  const tex = new T.CanvasTexture(c);
  const mat = new T.SpriteMaterial({ map: tex, opacity: 0.2, depthWrite: false });
  const g = new T.Group();
  const half = area / 2;
  for (let i = 0; i < n; i++) {
    const s = new T.Sprite(mat);
    const px = (Math.random() - 0.5) * area;
    const pz = (Math.random() - 0.5) * area;
    s.position.set(px, heightAt(px, pz) + 1.5 + Math.random() * 1.6, pz);
    s.scale.set(9 + Math.random() * 4, 4, 1);
    g.add(s);
  }
  g.userData.update = (dt) => {
    for (const s of g.children) {
      s.position.x += dt * 0.65;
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
