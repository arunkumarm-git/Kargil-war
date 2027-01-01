/* Epilogue: 26 July 1999 (Vijay Diwas)
   Arjun's home, a village near Kharar in Punjab. His sister was married on the 21st. He went to two other houses first,
   Imran's and Thapa's, so he comes five days late:
   - Morning sun through the courtyard tree, marigold garlands swinging from the veranda, a table with an oil lamp,
     Priya's saved plate of sweets (laddoos & barfi), folded note, Thapa's cloth notebook and his pencil.
   - Completely unarmed & calm (isPeaceful: true — hides combat HUD, crosshair, and rifle).
   - Interactive [E] to read Priya's note & open Thapa's notebook, write in Imran & Thapa's names,
     and linger on the quiet glowing-diya memorial screen. */
import { THREE } from '../core/three-global.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { KargilGraphics as KG } from '../kargil-graphics.js';
import { flicker } from '../core/flashes.js';
import { bindLight, groundTexture, noiseTexture } from '../core/ground.js';
import { Kit, box, panel, rod } from '../core/scenery-props.js';
import { NotebookMemorialFeature } from '../features/notebook-memorial.js';

const PILLARS = [-6.8, -2.4, 2.4, 6.8];
const PILLAR_Z = -2.25;
const EAVE = 3.62; // Where the garlands hang from
const TREE = { x: -6.8, z: 2.8 };
const POTS = [[5.4, 0, -0.4], [-7.5, 0.24, -2.75], [7.5, 0.24, -2.75], [-3.1, 0, 8.5], [3.1, 0, 8.5]];
const DIYA = new THREE.Vector3(0.1, 1.02, -4.36);

const paint = (color, roughness = 0.9, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...more });

/* Green fields and the path to the gate, for ground that is only seen over the wall. */
function fieldMaterial() {
  const m = new THREE.MeshLambertMaterial();
  const uniforms = { noiseMap: noiseTexture(), soilMap: groundTexture('gravel', 'Diffuse') };
  m.customProgramCacheKey = () => 'kargil-field';
  m.onBeforeCompile = (s) => {
    bindLight(s);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = `varying vec2 vAt;\n${s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vAt = (modelMatrix * vec4(transformed, 1.0)).xz;')}`;
    s.fragmentShader = `uniform sampler2D noiseMap, soilMap;
      varying vec2 vAt;
      ${s.fragmentShader.replace('#include <map_fragment>', `
        vec3 soil = texture2D(soilMap, vAt * 0.3).rgb * vec3(0.86, 0.74, 0.58);
        vec2 broad = texture2D(noiseMap, vAt * 0.0083).rg, fine = texture2D(noiseMap, vAt * 0.13).rg;
        vec3 crop = mix(vec3(0.058, 0.098, 0.026), vec3(0.150, 0.165, 0.050), broad.r * 0.7 + fine.g * 0.3) * (0.55 + 0.9 * fine.r);
        float path = (1.0 - smoothstep(1.1, 2.0, abs(vAt.x - sin(vAt.y * 0.06 - 0.55) * 3.0) + (fine.g - 0.5) * 1.6)) * step(0.0, vAt.y);
        diffuseColor.rgb = mix(crop, soil, max(path, smoothstep(0.66, 0.8, broad.g * 0.6 + fine.g * 0.4) * 0.8));`)}`;
  };
  return m;
}

/* What hangs from the beam swings, more the further down it is. petals: draws the rows of a marigold's petals. */
function hanging(mat, petals = false) {
  mat.customProgramCacheKey = () => `kargil-garland-${petals}`;
  mat.onBeforeCompile = (s) => {
    bindLight(s);
    s.uniforms.uClock = KG.time;
    s.uniforms.uWind = KG.wind;
    if (petals) s.fragmentShader = `varying vec3 vHead;\n${s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 kHead = normalize(vHead);
      float kRow = (1.0 - kHead.y) * 4.7;
      float kSide = fract(atan(kHead.z, kHead.x) * 1.7507 + floor(kRow) * 0.41) - 0.5; // 11 petals to a row
      float kTip = 1.0 - 3.1 * kSide * kSide; // Rounded ends, over the shadowed roots of the next row
      float kOut = fract(kRow) / kTip;
      diffuseColor.rgb *= kOut < 1.0 ? 0.6 + 0.62 * kOut * kOut - 0.5 * kSide * kSide : 0.36;`)}`;
    s.vertexShader = `uniform float uClock, uWind;\nvarying vec3 vHead;\n${s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vHead = position;
      vec3 kAt = instanceMatrix[3].xyz;
      float kDrop = max(0.0, ${EAVE.toFixed(2)} - kAt.y) * uWind * 0.05;
      vec3 kSwing = vec3(sin(uClock * 1.1 + kAt.x * 0.8) * 0.5, 0.0, sin(uClock * 1.5 + kAt.x * 1.7)) * kDrop;
      transformed += (vec4(kSwing, 0.0) * instanceMatrix).xyz / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);`)}`;
  };
  return mat;
}

/* items: [{ x, y, z, size, turn: [x, y, z], color }] */
function many(geometry, material, items) {
  const im = new THREE.InstancedMesh(geometry, material, items.length);
  const o = new THREE.Object3D();
  items.forEach(({ x, y, z, size = 1, turn = [0, 0, 0], color }, i) => {
    o.position.set(x, y, z);
    o.rotation.set(...turn);
    o.scale.setScalar(size);
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
    if (color) im.setColorAt(i, color);
  });
  im.castShadow = im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

/* A ball with an uneven surface, darker in its hollows. */
function lumpyBall(detail, depth, shade) {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  const ball = mergeVertices(geo);
  const p = ball.attributes.position;
  const colours = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const out = KG.hash(i * 0.37, 4.1);
    const r = 1 - depth * (1 - out);
    p.setXYZ(i, p.getX(i) * r, p.getY(i) * r, p.getZ(i) * r);
    colours.fill(1 - shade * (1 - out), i * 3, i * 3 + 3);
  }
  ball.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  ball.computeVertexNormals();
  return ball;
}

/* A pointed leaf hanging by its stalk, folded a little along the middle. */
function hangingLeaf() {
  const pos = [], idx = [];
  const ROWS = 6;
  for (let j = 0; j <= ROWS; j++) {
    const t = j / ROWS;
    const half = 0.026 * Math.sin(Math.PI * t ** 0.7);
    for (const s of [-1, 0, 1]) pos.push(s * half, -t * 0.17, (s ? 0.009 : 0) + t * t * 0.02);
    if (j < ROWS) for (const k of [0, 1]) idx.push(j * 3 + k, j * 3 + k + 3, j * 3 + k + 1, j * 3 + k + 1, j * 3 + k + 3, j * 3 + k + 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildHouse() {
  const k = new Kit();
  const { map, normalMap } = KG.woodTextures();
  const frame = paint(0xcbb196, 0.85, { map, normalMap });
  const leaf = paint(0x4d827c, 0.72, { normalMap }); // Old blue-green paint
  const soil = paint(0x4b3626, 1);

  k.add('paving', box(19.6, 0.4, 18.2), 0, -0.2, 0.3);
  k.add('paving', box(16, 0.24, 6.5), 0, 0.12, -5.2);
  k.add('stone', panel(16.1, 0.08, 0.3, 0.015), 0, 0.21, -2.06);

  // The house, with a flat roof behind the veranda's
  k.add('limewash', box(16, 4.7, 5), 0, 2.35, -10.4);
  k.add('limewash', box(16.3, 0.55, 5.3), 0, 4.95, -10.4);
  k.add('terracotta', panel(16.5, 0.12, 5.5, 0.03), 0, 5.28, -10.4);
  k.add('terracotta', box(16.03, 0.62, 5.04), 0, 0.55, -10.4);

  const wall = -7.9;
  k.add('void', box(2, 2.75, 0.02), 0, 1.6, wall + 0.01);
  k.pair(frame, panel(0.17, 2.95, 0.26, 0.02), 1.05, 1.7, wall + 0.06);
  k.add(frame, panel(2.6, 0.2, 0.32, 0.03), 0, 3.2, wall + 0.08);
  k.pair(leaf, box(0.95, 2.76, 0.06), 0.485, 1.62, wall + 0.05);
  for (const y of [0.72, 1.62, 2.52]) k.pair(leaf, panel(0.66, 0.66, 0.05, 0.02), 0.485, y, wall + 0.09);
  k.pair('gunmetal', new THREE.TorusGeometry(0.05, 0.009, 8, 18), 0.09, 1.5, wall + 0.12);
  for (const x of [-4.9, 4.9]) {
    k.add('void', box(1.24, 1.44, 0.02), x, 2.1, wall + 0.01);
    for (let i = -2; i <= 2; i++) k.add('gunmetal', rod(0.011, 1.44, 6), x + i * 0.22, 2.1, wall + 0.06);
    for (const s of [-1, 1]) {
      k.add(frame, panel(0.1, 1.64, 0.16, 0.015), x + s * 0.67, 2.1, wall + 0.05);
      k.add(frame, panel(1.44, 0.1, 0.16, 0.015), x, 2.1 + s * 0.77, wall + 0.05);
      k.add(leaf, box(0.62, 1.44, 0.045), x + s * 1.06, 2.1, wall + 0.05); // Shutters folded back against the wall
      for (const y of [-0.34, 0.34]) k.add(leaf, panel(0.42, 0.52, 0.04, 0.015), x + s * 1.06, 2.1 + y, wall + 0.08);
    }
    k.add('stone', panel(1.7, 0.08, 0.26, 0.015), x, 1.24, wall + 0.1);
  }

  // Veranda: pillars, beam, rafters, and a tiled roof that falls towards the yard
  const fall = [0.085, 0, 0];
  for (const x of PILLARS) {
    k.add('limewash', new THREE.CylinderGeometry(0.17, 0.2, 2.95, 12), x, 2.06, PILLAR_Z);
    k.add('terracotta', panel(0.54, 0.36, 0.54, 0.03), x, 0.42, PILLAR_Z);
    k.add('terracotta', panel(0.44, 0.1, 0.44, 0.02), x, 3.5, PILLAR_Z);
    k.add('limewash', panel(0.56, 0.16, 0.56, 0.03), x, 3.63, PILLAR_Z);
  }
  k.add(frame, box(16.4, 0.26, 0.24), 0, 3.84, PILLAR_Z);
  for (let i = 0; i < 15; i++) k.add(frame, box(0.09, 0.13, 6.95), (i - 7) * 1.13, 4.13, -4.9, fall);
  k.add('terracotta', box(16.6, 0.1, 7), 0, 4.25, -4.9, fall);
  k.add(frame, box(16.6, 0.17, 0.04), 0, 3.93, -1.4);

  // Yard walls and the gate
  k.pair('limewash', box(0.45, 1.55, 18), 9.5, 0.775, 0.4);
  k.pair('terracotta', panel(0.62, 0.14, 18.2, 0.03), 9.5, 1.62, 0.4);
  k.pair('limewash', box(6.6, 1.2, 0.45), 6.2, 0.6, 9.2);
  k.pair('terracotta', panel(6.7, 0.13, 0.6, 0.03), 6.2, 1.26, 9.2);
  k.pair('limewash', box(0.6, 1.9, 0.6), 2.6, 0.95, 9.2);
  k.pair('terracotta', panel(0.78, 0.15, 0.78, 0.03), 2.6, 1.97, 9.2);
  k.pair('limewash', new THREE.SphereGeometry(0.2, 14, 10), 2.6, 2.2, 9.2);

  for (const [x, y, z] of POTS) {
    const pot = [[0, 0], [0.24, 0], [0.33, 0.3], [0.37, 0.44], [0.41, 0.45], [0.41, 0.54], [0.36, 0.54], [0.34, 0.46], [0, 0.46]];
    k.add('terracotta', new THREE.LatheGeometry(pot.map(([r, h]) => new THREE.Vector2(r, h)), 20), x, y, z);
    k.add(soil, new THREE.CircleGeometry(0.345, 16).rotateX(-Math.PI / 2), x, y + 0.47, z);
  }

  // The table
  for (let i = 0; i < 5; i++) {
    const board = panel(0.266, 0.06, 2.3, 0.008);
    for (let j = 0, { uv } = board.attributes; j < uv.count; j++) uv.setXY(j, uv.getX(j) + i * 0.171, uv.getY(j) + i * 0.29); // No two alike
    k.add('wood', board, 0, 0.99, -4.1 + (i - 2) * 0.27, [0, Math.PI / 2, 0]);
  }
  k.pair('wood', box(0.05, 0.12, 1.1), 0.97, 0.89, -4.1);
  for (const z of [-0.54, 0.54]) {
    k.add('wood', box(1.94, 0.12, 0.05), 0, 0.89, -4.1 + z);
    k.pair('wood', rod(0.034, 0.72, 10, 0.05), 0.98, 0.6, -4.1 + z);
  }
  return k.build();
}

/* Half-round tiles along the edge of the veranda roof, no two fired quite alike. */
function roofTiles() {
  const tile = new THREE.CylinderGeometry(0.115, 0.128, 1.2, 8, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
  const mat = paint(0xffffff, 0.9, { side: THREE.DoubleSide, normalMap: KG.plasterTextures().normalMap });
  return many(tile, mat, Array.from({ length: 68 }, (_, i) => ({
    x: (i - 33.5) * 0.245, y: 4.0, z: -1.96, turn: [0.085, 0, 0],
    color: new THREE.Color(0xb4613b).multiplyScalar(0.72 + KG.hash(i, 2.7) * 0.5),
  })));
}

/* Wedding garlands: swags between the pillars, strings hanging beside them, and mango leaves over the door. */
function flowers() {
  const COLOURS = [0xf39a12, 0xee6a0c, 0xf7bb23].map((hex) => new THREE.Color(hex));
  const heads = [], leaves = [];
  const head = (x, y, z, size = 0.045) => {
    const i = heads.length;
    heads.push({ x, y, z, size: size * (0.88 + KG.hash(i, 1.3) * 0.24), turn: [i * 1.7, i * 2.3, i], color: COLOURS[Math.floor(i / 5) % 3] });
  };
  const leaf = (x, y, z, turn = 0, tilt = 0) => {
    const i = leaves.length;
    leaves.push({ x, y, z, size: 0.9 + KG.hash(i, 5.1) * 0.35, turn: [0, turn, tilt], color: new THREE.Color(0x4f7a2c).multiplyScalar(0.7 + KG.hash(i, 8.2) * 0.5) });
  };
  const z = PILLAR_Z + 0.24;
  for (let s = 1; s < PILLARS.length; s++) {
    const [from, to] = [PILLARS[s - 1] + 0.26, PILLARS[s] - 0.26];
    const n = Math.round((to - from) / 0.07);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      head(from + (to - from) * u, EAVE - 0.06 - 4 * u * (1 - u) * 0.56, z);
    }
  }
  for (const x of PILLARS) {
    for (const side of [-0.29, 0.29]) {
      const n = 14 + Math.round(KG.hash(x, side) * 5);
      for (let i = 0; i < n; i++) head(x + side, EAVE - 0.06 - i * 0.075, z);
      for (const tilt of [-0.45, 0, 0.45]) leaf(x + side, EAVE - 0.08 - n * 0.075, z, tilt, tilt);
    }
  }
  for (let i = 0; i <= 36; i++) {
    const x = (i / 36 - 0.5) * 2.5, y = 3.02 - (0.5 - Math.abs(i / 36 - 0.5)) * 0.16;
    head(x, y, -7.68, 0.042);
    if (i % 2) leaf(x, y - 0.03, -7.67);
  }
  // A few in bloom in every pot
  POTS.forEach(([x, y, pz], p) => {
    for (let i = 0; i < 17; i++) {
      const a = i * 2.4 + p, lift = 0.25 + KG.hash(i, p + 0.5) * 0.75, r = 0.42 * Math.sqrt(1 - lift * lift * 0.7);
      head(x + Math.cos(a) * r, y + 0.7 + lift * 0.32, pz + Math.sin(a) * r, 0.04);
    }
  });
  const petals = hanging(new THREE.MeshLambertMaterial({ vertexColors: true }), true);
  const green = hanging(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }));
  return [many(lumpyBall(2, 0.24, 0.5), petals, heads), many(hangingLeaf(), green, leaves)];
}

/* A teardrop of flame, pale inside. */
function flameTexture() {
  const W = 64, H = 128;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0, i = 0; y < H; y++) {
    const up = (y + 0.5) / H;
    const half = 0.62 * Math.sin(Math.PI * up ** 0.62);
    for (let x = 0; x < W; x++, i += 4) {
      const off = Math.abs((x + 0.5) / W - 0.5) * 2 / Math.max(half, 0.001);
      const body = 1 - THREE.MathUtils.smoothstep(off, 0.35, 1);
      const core = (1 - THREE.MathUtils.smoothstep(off, 0, 0.7)) * (1 - THREE.MathUtils.smoothstep(up, 0.55, 0.95));
      const base = THREE.MathUtils.smoothstep(up, 0.02, 0.24); // Bluish and faint at the wick
      data.set([255 * (0.35 + 0.65 * base), 255 * (0.36 + 0.24 * base + 0.36 * core), 255 * (0.62 - 0.5 * base + 0.5 * core * base), 255 * body * (0.25 + 0.75 * base)], i);
    }
  }
  const tex = new THREE.DataTexture(data, W, H);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/* Priya's handwriting, too small to read. */
function letterTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 176;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f6ecd6';
  ctx.fillRect(0, 0, 256, 176);
  ctx.strokeStyle = 'rgba(38,46,92,0.8)';
  ctx.lineWidth = 1.6;
  for (let line = 0; line < 8; line++) {
    ctx.beginPath();
    for (let x = 22, end = line === 7 ? 90 : 214 + KG.hash(line, 3) * 20; x < end; x += 3) {
      const gap = KG.hash(Math.floor(x / 19), line) < 0.16;
      const y = 26 + line * 18 + Math.sin(x * 0.9 + line) * 3 * KG.hash(x, line) - Math.abs(Math.sin(x * 0.31)) * 2;
      if (gap || x === 22) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* On the table: the sweets she kept for him, her letter, Thapa's notebook, and the lamp. */
function buildTable() {
  const k = new Kit();
  const top = 1.02;
  const lathe = (points, segments = 32) => new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), segments);
  const steel = paint(0xd2d7dc, 0.26, { metalness: 0.9, side: THREE.DoubleSide });
  const brass = paint(0xc8953c, 0.34, { metalness: 0.85, side: THREE.DoubleSide });
  const cloth = paint(0x6d6146, 0.96, { normalMap: KG.fabricNormalMap() }); // Faded khaki
  const pages = paint(0xe9dcbd, 0.95);

  k.add(steel, lathe([[0, 0.004], [0.2, 0.004], [0.235, 0.034], [0.25, 0.036], [0.236, 0.028], [0.202, 0], [0, 0]]), -0.48, top, -4.05);
  const barfi = paint(0xf0e4c6, 0.75);
  const silver = paint(0xe4e6ea, 0.3, { metalness: 0.8 }); // Barfi is finished with silver leaf
  [[0.1, 0.05, 0.3], [0.13, -0.05, -0.2], [0.05, -0.02, 0.9]].forEach(([x, z, turn]) => {
    k.add(barfi, panel(0.075, 0.024, 0.075, 0.004), -0.48 + x, top + 0.017, -4.05 + z, [0, turn, 0]);
    k.add(silver, box(0.066, 0.002, 0.066), -0.48 + x, top + 0.03, -4.05 + z, [0, turn, 0]);
  });

  const book = [0.34, -4.06], turn = [0, -0.18, 0];
  k.add(cloth, panel(0.23, 0.008, 0.31, 0.003), book[0], top + 0.004, book[1], turn);
  k.add(pages, box(0.216, 0.03, 0.296), book[0], top + 0.023, book[1], turn);
  k.add(cloth, panel(0.23, 0.008, 0.31, 0.003), book[0], top + 0.042, book[1], turn);
  k.add(cloth, rod(0.0225, 0.31, 12), book[0] - 0.113, top + 0.0225, book[1] - 0.0206, [Math.PI / 2, 0, 0.18]);
  k.add(paint(0x8a3324, 0.6), rod(0.0045, 0.1, 6), 0.55, top + 0.005, -3.98, [Math.PI / 2, 0, -0.5]); // Pencil. Ink runs

  k.add(brass, lathe([[0, 0.012], [0.024, 0.012], [0.046, 0.03], [0.06, 0.046], [0.056, 0.047], [0.04, 0.034], [0, 0.03], [0, 0]], 24), DIYA.x, top, DIYA.z);
  k.add(brass, lathe([[0, 0], [0.038, 0], [0.034, 0.008], [0.02, 0.014], [0, 0.014]], 24), DIYA.x, top, DIYA.z);
  k.add('char', rod(0.0035, 0.022, 6), DIYA.x, top + 0.05, DIYA.z);
  const group = k.build();

  // Laddoos, piled up: seven below, three on top
  const ball = [];
  for (let i = 0; i < 10; i++) {
    const upper = i > 6, a = upper ? i * 2.09 + 0.4 : i * 1.047, r = i === 6 ? 0 : upper ? 0.042 : 0.074;
    ball.push({ x: -0.55 + Math.cos(a) * r, y: top + (upper ? 0.098 : 0.04), z: -4.05 + Math.sin(a) * r, size: 0.037, turn: [i, i * 2, 0] });
  }
  group.add(many(lumpyBall(4, 0.09, 0.4), paint(0xe59a2c, 0.75, { vertexColors: true }), ball));

  // Folded once, so it does not lie quite flat
  const letter = new THREE.PlaneGeometry(0.21, 0.145, 2, 1).rotateX(-Math.PI / 2);
  const p = letter.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, 0.003 + (Math.abs(p.getX(i)) > 0.01 ? 0.016 : 0));
  letter.computeVertexNormals();
  const note = new THREE.Mesh(letter, paint(0xffffff, 0.95, { map: letterTexture(), side: THREE.DoubleSide }));
  note.position.set(-0.08, top, -3.72);
  note.rotation.y = 0.22;
  note.castShadow = note.receiveShadow = true;
  group.add(note);
  return group;
}

function buildCourtyard(world, quality) {
  const group = new THREE.Group();
  group.add(buildHouse(), buildTable(), roofTiles(), ...flowers());
  group.add(KG.trees([[TREE.x, 0, TREE.z, 1, 0.4]], { shadows: true }));
  group.add(KG.bushes(POTS.map(([x, y, z], i) => [x, y + 0.3, z, 1, i * 1.9])));

  // Fields, with rows of trees fading into the morning haze
  const field = new THREE.Mesh(new THREE.CircleGeometry(900, 48).rotateX(-Math.PI / 2), fieldMaterial());
  field.position.y = -0.05;
  field.receiveShadow = true;
  group.add(field);
  const far = [];
  for (let i = 0; far.length < 120 && i < 900; i++) {
    const a = KG.hash(i, 1.7) * 6.283, d = 36 + KG.hash(i, 9.2) * 110;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (KG.noise(x * 0.035 + 5, z * 0.035 + 9) < 0.5 || (z > 0 && Math.abs(x) < 7)) continue; // In groves, clear of the path
    far.push([x, -0.05, z, 1.15 + KG.hash(i, 4.4) * 1.1, i]);
  }
  group.add(KG.trees(far, { far: true }));
  if (quality !== 'low') {
    const nearby = (x, z) => (Math.abs(x) < 10.2 && z > -13.6 && z < 9.9) || (z > 0 && Math.abs(x - Math.sin(z * 0.06 - 0.55) * 3) < 1.8);
    group.add(KG.grass(() => -0.05, quality === 'high' ? 2600 : 1500, 92, 1, nearby, 1));
  }

  const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTexture(), color: new THREE.Color(3.4, 2.5, 1.7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  flame.center.set(0.5, 0.06);
  flame.position.set(DIYA.x, DIYA.y + 0.056, DIYA.z);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: KG.starFlareTexture(), color: 0xffb050, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.position.set(DIYA.x, DIYA.y + 0.1, DIYA.z);
  glow.scale.setScalar(0.42);
  const light = new THREE.PointLight(0xffa550, 1, 7);
  light.position.set(DIYA.x, DIYA.y + 0.24, DIYA.z + 0.05);
  group.add(flame, glow, light);

  // Dust turning slowly in the sunlight
  const COUNT = 110;
  const at = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) at.set([(Math.random() - 0.5) * 18, 0.4 + Math.random() * 4.4, -6 + Math.random() * 14], i * 3);
  const dust = new THREE.BufferGeometry();
  dust.setAttribute('position', new THREE.BufferAttribute(at, 3));
  const motes = new THREE.Points(dust, new THREE.PointsMaterial({ map: KG.snowflakeTexture(), color: 0xffdf99, size: 0.035, transparent: true, opacity: 0.7, depthWrite: false }));
  group.add(motes);

  world.add(group);
  return { flame, glow, light, motes };
}

export default {
  id: 'epilogue-memorial',
  label: 'EPILOGUE',
  title: '26 July 1999',
  date: '26 July 1999',
  atmosphere: 'memorial',
  isPeaceful: true,
  lockPlayer: false,
  windLevel: 0.015,
  windFreq: 210,
  allowEnemyFire: false,
  endingLine: 'He opens Thapa’s notebook and writes in the names of those who did not return.',

  init(ctx) {
    const { world, player, hud, atmosphere, quality, cutscene, featureHud, audio, input } = ctx;

    const H = (x, z) => (Math.abs(x) < 8 && z < -2 && z > -8.4 ? 0.24 : 0);
    this._H = H;
    atmosphere.apply('memorial', { heightAt: H, quality, snowOverride: 0, fogBaseY: 0.0 });
    this._courtyard = buildCourtyard(world, quality);

    const obstacles = [
      { x: 0, z: -4.1, r: 1.3, h: 1.1, y: 0.24, blocksLOS: false },
      { x: TREE.x, z: TREE.z, r: 0.5, h: 3.0, y: 0, blocksLOS: false },
      ...POTS.map(([x, y, z]) => ({ x, z, r: 0.45, h: 1.3, y, blocksLOS: false })),
    ];
    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: { minX: -8.6, maxX: 8.6, minZ: -1.8, maxZ: 8.2 },
      maxHealth: 100,
      magSize: 20,
      reserve: 0,
      grenades: 0,
    });
    player.smokeGrenades = 0;
    player.canShoot = false;
    player.reset({ x: 0.2, z: 4.6, yaw: 0 });
    this._hideWeapons(player);

    this.lockPlayer = false;
    this.time = 0;
    this.noteRead = false;
    this.notebookOpened = false;
    this.memorialDone = false;

    this.notebook = new NotebookMemorialFeature(featureHud, audio, {
      onEntryWritten: (_entry, step) => {
        if (step === 2) {
          hud.queueSubtitle('Sepoy Arjun Singh', 'Rest easy, Imran. Rest easy, Havildar sahib.', 3.8);
        }
      },
      onMemorialShown: () => {
        this.memorialDone = true;
        this.lockPlayer = true;
        ctx.markChapterCompleted('epilogue-memorial');
      },
      onReturnMenu: () => ctx.openMenu(),
      onReplay: () => ctx.restartChapter(),
    });

    hud.setChapterMeta('EPILOGUE · 26 JULY 1999', 'Punjab', '');

    const at = (x, y, z) => new THREE.Vector3(x, y, z);
    cutscene.play(
      [
        {
          duration: 8,
          fov: 46,
          fromPos: at(6.8, 2.8, 3.8),
          toPos: at(3.6, 2.1, 0.2),
          fromLook: at(0, 2.2, -3.5),
          toLook: at(-0.2, 1.3, -4.1),
          speaker: 'Priya (Note)',
          text: 'Arjun. You said you would be here for the wedding, and I kept a chair for you until the end. That was five days ago.',
          onStart: () => {
            this.noteRead = true;
          },
        },
        {
          duration: 7,
          fov: 40,
          fromPos: at(-1.5, 1.8, -2.75),
          toPos: at(-1.25, 1.66, -3.0),
          fromLook: at(-0.4, 1.05, -4.0),
          toLook: at(-0.36, 1.05, -3.95),
          speaker: 'Priya (Note)',
          text: 'I live at the other house now. The sweets are for you. I told Mother they were for the neighbours, or there would be none left.',
        },
        {
          duration: 7.4,
          fov: 40,
          fromPos: at(1.4, 1.75, -2.85),
          toPos: at(1.15, 1.62, -3.1),
          fromLook: at(0.34, 1.04, -4.06),
          speaker: 'Sepoy Arjun Singh',
          text: 'I had two other houses to go to first. Imran’s mother would not take the ten rupees. She made me sit down and eat.',
        },
        {
          duration: 7,
          fov: 44,
          fromPos: at(0.95, 1.85, -5.7), // From behind the table, out to the yard, where he stands
          toPos: at(0.75, 1.8, -5.4),
          fromLook: at(0.1, 1.35, 4.6),
          speaker: 'Sepoy Arjun Singh',
          text: 'And Thapa’s wife asked me only one thing. Was he alone? I told her no. He had all of them with him, in the book.',
        },
        {
          duration: 5.4,
          fov: 44,
          fromPos: at(2.4, 1.85, -1.0),
          toPos: at(1.1, 1.65, -2.2),
          fromLook: at(-0.3, 1.1, -4.05),
          toLook: at(0.32, 1.1, -4.08),
          speaker: 'Sepoy Arjun Singh',
          text: 'I promised I would be home for the wedding. At least I brought their names back.',
        },
      ],
      {
        onComplete: () => {
          hud.setPeacefulMode(true);
          hud.setObjective('Thapa’s notebook is on the veranda table.', '');
          input.exitPointerLock();
        },
      }
    );
  },

  _hideWeapons(player) {
    const parts = player.mesh?.userData?.parts;
    if (parts?.rifle) parts.rifle.visible = false;
    if (parts?.launcher) parts.launcher.visible = false;
  },

  /* What his boots sound like here. */
  surfaceAt: () => 'road',

  update(dt, ctx) {
    const { player, hud, cutscene, input } = ctx;
    this.time += dt;
    this._hideWeapons(player);

    // A small flame that is never quite still, and dust hanging in the sun
    if (this._courtyard) {
      const { flame, glow, light, motes } = this._courtyard;
      const lick = flicker(this.time * 0.6);
      light.intensity = 0.9 * lick;
      glow.material.opacity = 0.4 * lick;
      flame.scale.set(0.034 * (1.5 - lick * 0.5), 0.085 * lick, 1);
      motes.position.y = Math.sin(this.time * 0.45) * 0.16;
      motes.position.x = Math.sin(this.time * 0.17) * 0.5;
    }

    if (cutscene.active || this.memorialDone || this.notebookOpened) {
      hud.setPrompt('');
      return;
    }

    const distTable = Math.hypot(player.position.x, player.position.z - -4.1);
    if (distTable <= 4.3) {
      hud.setPrompt('[E] Open Thapa’s notebook');
      if (input.consumeJustPressed('KeyE')) {
        this.notebookOpened = true;
        this.lockPlayer = true;
        hud.setPrompt('');
        this.notebook.openNotebook();
      }
    } else {
      hud.setPrompt('');
    }
  },

  dispose() {
    if (this.notebook) {
      this.notebook.dispose();
      this.notebook = null;
    }
    this._courtyard = null;
    this._H = null;
  },
};
