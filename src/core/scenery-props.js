/* Built props: trucks, howitzers, a mortar, bunkers, sandbags, campfires, stoves and the Dras road furniture.
   Each prop collects its pieces per material and merges them, so it costs a few draw calls.
   Units are metres, +Z is forward, y = 0 is the ground. */
import { THREE } from './three-global.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { KargilGraphics as KG } from '../kargil-graphics.js';

/* ------------------------------------------------------------------ materials (shared, made on first use) */
const cache = new Map();
function material(name) {
  if (cache.has(name)) return cache.get(name);
  const std = (o) => new THREE.MeshStandardMaterial({ envMapIntensity: 0.7, ...o });
  const tint = (set, o) => std({ map: set.map, normalMap: set.normalMap, ...o });
  const steel = (color, o) => tint(KG.paintedSteelTextures(0xffffff), { color, roughness: 0.66, metalness: 0.25, ...o });
  const cloth = (color) => std({ color, map: KG.plasterTextures().map, normalMap: KG.burlapNormalMap(), roughness: 0.97 });
  const m = {
    olive: () => steel(0x4a5236),
    gunmetal: () => steel(0x3d433a, { roughness: 0.55, metalness: 0.45 }),
    dark: () => steel(0x24262a, { roughness: 0.7, metalness: 0.4 }),
    rust: () => steel(0x6a5140, { roughness: 0.9, metalness: 0.2 }),
    galvanised: () => steel(0x767c80, { roughness: 0.58, metalness: 0.5, side: THREE.DoubleSide }),
    rubber: () => std({ color: 0x1a1a1b, normalMap: KG.fabricNormalMap(), roughness: 0.93 }),
    glass: () => std({ color: 0x1d2930, roughness: 0.12, metalness: 0.6, envMapIntensity: 1.3 }),
    lamp: () => std({ color: 0xfff1d0, emissive: 0xffdca0, emissiveIntensity: 0.9, roughness: 0.25 }),
    tail: () => std({ color: 0x8c1d16, emissive: 0x7a1208, emissiveIntensity: 0.5, roughness: 0.4 }),
    wood: () => tint(KG.woodTextures(), { color: 0xfff0dc, roughness: 0.9 }),
    log: () => tint(KG.woodTextures(), { color: 0xcbb9a4, roughness: 0.95 }),
    char: () => tint(KG.woodTextures(), { color: 0x2a2320, roughness: 1 }),
    ember: () => new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.62, 0.12) }),
    stone: () => std({ color: 0x6f6a62, normalMap: KG.plasterTextures().normalMap, roughness: 0.95 }),
    concrete: () => tint(KG.concreteTextures(), { roughness: 0.93, metalness: 0 }),
    concreteDark: () => tint(KG.concreteTextures(), { color: 0x8c8c88, roughness: 0.95, metalness: 0 }),
    hazard: () => tint(KG.concreteTextures(), { color: 0xf0b42e, roughness: 0.85 }),
    plaster: () => tint(KG.plasterTextures(), { color: 0xc9bda8, roughness: 0.95 }),
    limewash: () => tint(KG.limewashTextures(), { roughness: 0.95 }),
    paving: () => tint(KG.sandstoneTextures(), { roughness: 0.9 }),
    terracotta: () => tint(KG.plasterTextures(), { color: 0xc77f5a, roughness: 0.88 }),
    void: () => new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 1, envMapIntensity: 0 }),
    white: () => std({ color: 0xcfcabd, normalMap: KG.burlapNormalMap(), roughness: 0.95 }),
    red: () => std({ color: 0x9e2422, normalMap: KG.burlapNormalMap(), roughness: 0.95 }),
    canvas_ammo: () => cloth(0x5d613f),
    canvas_med: () => cloth(0x8f8d79),
    canvas_mail: () => cloth(0x74684e),
    // Aircraft (aircraft.js)
    airForce: () => steel(0x59623f, { roughness: 0.6 }),
    armyAir: () => steel(0x3f4a2f, { roughness: 0.55 }),
    gunship: () => steel(0x3a403b, { roughness: 0.58 }),
    saffron: () => std({ color: 0xe07a1f, roughness: 0.7 }),
    flagGreen: () => std({ color: 0x1f7a3a, roughness: 0.7 }),
    blur: () => new THREE.MeshBasicMaterial({ color: 0x14161a, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }),
    earth: () => KG.earthMaterial(16, true),
    sandbag: () => std({ color: 0xffffff, normalMap: KG.burlapNormalMap(), normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.97, vertexColors: true }),
  }[name]();
  m.userData.shared = true;
  cache.set(name, m);
  return m;
}

/* ------------------------------------------------------------------ geometry helpers (UVs in metres, so textures keep their scale) */
export const UV_SCALE = 0.45;

export function box(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i++) {
    const [a, b] = faces[i >> 2];
    uv.setXY(i, uv.getX(i) * a * UV_SCALE, uv.getY(i) * b * UV_SCALE);
  }
  return g;
}

/* Extrudes an outline [[x, y], ...] along Z, centred, with a small bevel to catch the light. */
function extrude(points, depth, bevel = 0) {
  const shape = points instanceof THREE.Shape ? points : new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
    curveSegments: 10,
  });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * UV_SCALE, uv.getY(i) * UV_SCALE);
  return g;
}
export const panel = (w, h, d, bevel = 0.03) => extrude([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], d, bevel);
/* The same outline read as (z, y) and extruded across X: side profiles of vehicles. */
export const profile = (points, width, bevel) => extrude(points, width, bevel).rotateY(-Math.PI / 2);
export const rod = (r, len, segs = 12, r2 = r) => new THREE.CylinderGeometry(r2, r, len, segs);
export const along = { x: [0, 0, Math.PI / 2], z: [Math.PI / 2, 0, 0], y: [0, 0, 0] };

/* Collects pieces per material, then merges each list into one mesh. A material is one of the names above, or
   any three.js material. */
export class Kit {
  constructor() {
    this.lists = new Map();
    this.o = new THREE.Object3D();
  }

  add(mat, geo, x = 0, y = 0, z = 0, rot = along.y) {
    this.o.position.set(x, y, z);
    this.o.rotation.set(...rot);
    this.o.updateMatrix();
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.applyMatrix4(this.o.matrix);
    if (!this.lists.has(mat)) this.lists.set(mat, []);
    this.lists.get(mat).push(g);
    return this;
  }

  /* Same piece on both sides. */
  pair(mat, geo, x, y, z, rot) {
    return this.add(mat, geo, x, y, z, rot).add(mat, geo, -x, y, z, rot);
  }

  build(group = new THREE.Group()) {
    for (const [mat, list] of this.lists) {
      const mesh = new THREE.Mesh(mergeGeometries(list), typeof mat === 'string' ? material(mat) : mat);
      mesh.castShadow = !['glass', 'lamp', 'tail', 'ember', 'void', 'blur'].includes(mat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

function groundShadow(width, length, opacity = 0.7) {
  const s = KG.createContactShadow(1, opacity);
  s.scale.set(width / 2, 1, length / 2);
  return s;
}

/* ------------------------------------------------------------------ sandbags */
let bagGeometry = null;
function getBagGeometry() {
  if (bagGeometry) return bagGeometry;
  const g = new THREE.SphereGeometry(1, 14, 8);
  const p = g.attributes.position;
  const color = new Float32Array(p.count * 3);
  const full = (v, k) => Math.sign(v) * Math.pow(Math.abs(v), k);
  for (let i = 0; i < p.count; i++) {
    const x = full(p.getX(i), 0.6);
    const tie = 1 - 0.3 * Math.pow(Math.abs(x), 6); // Flattened, stitched ends
    const y = full(p.getY(i), 0.8) * tie;
    p.setXYZ(i, x * 0.335, y * 0.14, full(p.getZ(i), 0.7) * tie * 0.21);
    const shade = 0.62 + 0.38 * THREE.MathUtils.smoothstep(y, -0.9, 0.35); // Dirt and shade in the joints
    color.fill(shade, i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.computeVertexNormals();
  g.userData.shared = true;
  bagGeometry = g;
  return g;
}

const BAG_COLORS = [0x9c8b66, 0x8a7a57, 0xa3936f, 0x7f7355].map((c) => new THREE.Color(c));

/* walls: [{ bags, rows, x, y, z, ry }], drawn together. */
function bagWalls(walls) {
  const mats = [];
  const wall = new THREE.Matrix4();
  const o = new THREE.Object3D();
  for (const { bags, rows, x = 0, y = 0, z = 0, ry = 0 } of walls) {
    wall.makeRotationY(ry).setPosition(x, y, z);
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < bags - (r % 2); i++) {
        const j = Math.sin(i * 12.9 + r * 78.2 + x * 3.1); // Repeatable jitter
        o.position.set((i - (bags - 1) / 2) * 0.56 + (r % 2) * 0.28, 0.13 + r * 0.24, j * 0.035);
        o.rotation.set(j * 0.05, Math.sin(i * 2.3 + r) * 0.1, j * 0.05);
        o.scale.set(1, 1 + j * 0.08, 1 + j * 0.08);
        o.updateMatrix();
        mats.push(wall.clone().multiply(o.matrix));
      }
    }
  }
  const im = new THREE.InstancedMesh(getBagGeometry(), material('sandbag'), mats.length);
  mats.forEach((m, i) => {
    im.setMatrixAt(i, m);
    im.setColorAt(i, BAG_COLORS[(i * 7 + (i >> 2)) % BAG_COLORS.length]);
  });
  im.castShadow = im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

export function createSandbagWall(bags = 6, rows = 3) {
  return new THREE.Group().add(bagWalls([{ bags, rows }]));
}

/* ------------------------------------------------------------------ bunker: sandbag walls, log roof, earth cover; open at the back */
export function createBunker() {
  const kit = new Kit();
  kit.pair('log', rod(0.09, 1.95, 9), 1.5, 0.97, -1.4);
  kit.pair('log', rod(0.08, 1.95, 9), 1.45, 0.97, 0.98);
  kit.add('log', rod(0.11, 4.3, 9), 0, 1.78, 1.22, along.x); // Lintel over the firing slit
  kit.add('log', rod(0.11, 4.3, 9), 0, 1.78, -1.4, along.x);
  for (let i = 0; i < 13; i++) kit.add('log', rod(0.085, 3.5 + Math.sin(i * 5.1) * 0.18, 8), -2.1 + i * 0.35, 1.97, 0, along.z);
  kit.add('rust', box(4.55, 0.05, 3.35), 0, 2.08, 0);
  kit.add('void', box(3.4, 0.02, 2.3), 0, 0.03, 0); // Dark floor
  const g = kit.build();

  g.add(bagWalls([
    { bags: 7, rows: 5, z: 1.25 },
    { bags: 5, rows: 8, x: 1.95, ry: Math.PI / 2 },
    { bags: 5, rows: 8, x: -1.95, ry: Math.PI / 2 },
    { bags: 8, rows: 1, y: 2.1, z: 1.5 },
    { bags: 5, rows: 1, x: 2.05, y: 2.1, z: -0.05, ry: Math.PI / 2 },
    { bags: 5, rows: 1, x: -2.05, y: 2.1, z: -0.05, ry: Math.PI / 2 },
  ]));

  const mound = KG.rockGeometry(1, 5, 7, 1);
  const p = mound.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, Math.max(0, p.getY(i))); // Flat underneath, so it stays above the ceiling
  const cover = new THREE.Mesh(mound, material('earth'));
  cover.position.y = 2.09;
  cover.scale.set(2.25, 0.4, 1.65);
  cover.castShadow = cover.receiveShadow = true;
  g.add(cover, groundShadow(6, 5.4));
  return g;
}

/* ------------------------------------------------------------------ campfire */
let flameMaterial = null;
function getFlameMaterial() {
  if (flameMaterial) return flameMaterial;
  flameMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: KG.time },
    vertexShader: `varying vec2 vUv;
      varying float vSeed;
      void main(){
        vUv = uv;
        vec3 base = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vSeed = base.x * 0.37 + base.z * 0.61;
        vec2 toCam = normalize(cameraPosition.xz - base.xz + 1e-4);
        // Turns to face the camera but stays upright
        vec3 world = base + vec3(toCam.y, 0.0, -toCam.x) * position.x + vec3(0.0, position.y, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }`,
    fragmentShader: `uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){
        float t = uTime + vSeed * 9.0;
        vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
        float turb = n(vec2(p.x * 2.6, p.y * 2.4 - t * 2.3)) * 0.65 + n(vec2(p.x * 6.0, p.y * 5.0 - t * 4.1)) * 0.35;
        p.x += (turb - 0.5) * 0.75 * p.y;
        float width = 0.62 * pow(max(1.0 - p.y, 0.0), 0.8) * smoothstep(-0.12, 0.16, p.y);
        float body = 1.0 - smoothstep(width * 0.35, width + 0.02, abs(p.x));
        float a = body * smoothstep(0.22, 0.6, turb + (1.0 - p.y) * 0.5) * (1.0 - smoothstep(0.6, 0.98, p.y));
        float heat = clamp(a * (1.25 - p.y), 0.0, 1.0);
        vec3 c = mix(vec3(0.9, 0.1, 0.01), vec3(2.4, 0.95, 0.16), smoothstep(0.1, 0.6, heat));
        c = mix(c, vec3(3.0, 2.2, 1.0), smoothstep(0.65, 1.0, heat));
        gl_FragColor = vec4(c, a * 0.85);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  flameMaterial.userData.shared = true;
  return flameMaterial;
}

export function createCampfire() {
  const kit = new Kit();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    kit.add('stone', KG.rockGeometry(0.14 + Math.sin(i * 4.7) * 0.025, 2, 70 + i), Math.cos(a) * 0.5, 0.06, Math.sin(a) * 0.5, [0, i, 0]);
  }
  kit.add('ember', new THREE.CircleGeometry(0.26, 12).rotateX(-Math.PI / 2), 0, 0.05, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const log = rod(0.045, 0.72, 7).rotateZ(0.75).rotateY(-a); // Leaning in to the middle
    kit.add('char', log, Math.cos(a) * 0.2, 0.25, Math.sin(a) * 0.2);
  }
  const g = kit.build();
  const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.15).translate(0, 0.62, 0), getFlameMaterial());
  flame.frustumCulled = false; // Turned in the shader
  flame.renderOrder = 2;
  g.add(flame);
  return g;
}

/* ------------------------------------------------------------------ kerosene stove with a pot on it, and its can */
export function createStove() {
  const kit = new Kit();
  kit.add('galvanised', rod(0.115, 0.1, 20, 0.105), 0, 0.08, 0); // Tank
  kit.add('galvanised', rod(0.014, 0.12, 8), 0, 0.18, 0);
  kit.add('dark', rod(0.05, 0.035, 14, 0.035), 0, 0.245, 0); // Burner
  kit.add('ember', new THREE.TorusGeometry(0.042, 0.008, 6, 18).rotateX(Math.PI / 2), 0, 0.27, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    kit.add('gunmetal', rod(0.006, 0.31, 6), Math.cos(a) * 0.115, 0.16, Math.sin(a) * 0.115);
  }
  kit.add('gunmetal', new THREE.TorusGeometry(0.115, 0.006, 6, 24).rotateX(Math.PI / 2), 0, 0.315, 0);
  kit.add('dark', rod(0.1, 0.13, 20, 0.11), 0, 0.385, 0); // Pot
  kit.add('galvanised', rod(0.112, 0.012, 20), 0, 0.455, 0);
  kit.add('olive', panel(0.17, 0.27, 0.1, 0.012), 0.34, 0.135, 0.05);
  const g = kit.build();
  const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.15).translate(0, 0.32, 0), getFlameMaterial());
  flame.frustumCulled = false; // Turned in the shader
  flame.renderOrder = 2;
  g.add(flame);
  return g;
}

/* ------------------------------------------------------------------ wheels */
const WHEEL_R = 0.54;
let wheelParts = null;
function createWheel() {
  if (!wheelParts) {
    const tyre = new Kit();
    tyre.add('rubber', rod(WHEEL_R - 0.03, 0.26, 24), 0, 0, 0, along.x);
    tyre.pair('rubber', new THREE.TorusGeometry(WHEEL_R - 0.13, 0.09, 8, 24), 0.1, 0, 0, [0, Math.PI / 2, 0]);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      tyre.add('rubber', box(0.3, 0.05, 0.07), 0, Math.cos(a) * (WHEEL_R - 0.025), Math.sin(a) * (WHEEL_R - 0.025), [a, 0, 0]);
    }
    const hub = new Kit();
    hub.add('olive', rod(0.27, 0.3, 16), 0, 0, 0, along.x);
    hub.add('olive', rod(0.1, 0.4, 10), 0, 0, 0, along.x);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      hub.pair('olive', box(0.05, 0.05, 0.05), 0.165, Math.cos(a) * 0.18, Math.sin(a) * 0.18);
    }
    wheelParts = [tyre, hub].map((k) => k.build().children[0]);
    wheelParts.forEach((m) => (m.geometry.userData.shared = true));
  }
  return new THREE.Group().add(...wheelParts.map((m) => m.clone()));
}

/* ------------------------------------------------------------------ army truck. variant: 'ammo' | 'med' | 'mail' */
export function createTruck(variant = 'ammo') {
  const kit = new Kit();
  // Frame, bumper, fuel tank and tool box
  kit.pair('dark', box(0.14, 0.24, 6.1), 0.48, 0.84, 0);
  for (const z of [-2.9, -1.4, 0.1, 1.6, 2.9]) kit.add('dark', box(0.96, 0.14, 0.12), 0, 0.84, z);
  for (const z of [2.0, -1.35, -2.5]) kit.add('dark', rod(0.08, 2.0, 8), 0, WHEEL_R, z, along.x);
  kit.add('olive', panel(2.36, 0.28, 0.16), 0, 0.78, 3.22);
  kit.pair('dark', box(0.09, 0.09, 0.2), 0.7, 0.8, 3.38);
  kit.add('olive', rod(0.25, 0.95, 16), -0.98, 0.8, 0.1, along.z);
  kit.add('olive', panel(0.36, 0.4, 0.7), 0.98, 0.82, 0.1);

  // Cab and bonnet, drawn as side profiles
  kit.add('olive', profile([[0.18, 1.02], [1.74, 1.02], [1.74, 1.94], [1.46, 2.64], [1.32, 2.74], [0.3, 2.74], [0.18, 2.62]], 2.22, 0.05));
  kit.add('olive', profile([[1.6, 1.02], [3.02, 1.02], [3.06, 1.68], [2.96, 1.8], [1.6, 1.95]], 1.72, 0.05));
  const slope = -Math.atan2(0.28, 0.7);
  kit.pair('glass', box(0.92, 0.56, 0.03), 0.5, 2.27, 1.625, [slope, 0, 0]);
  kit.pair('glass', box(0.03, 0.5, 0.78), 1.105, 2.26, 0.85);
  for (const z of [0.36, 1.42]) kit.pair('dark', box(0.012, 1.1, 0.018), 1.112, 1.5, z); // Door gaps
  kit.pair('dark', box(0.05, 0.03, 0.16), 1.13, 1.78, 0.55);
  kit.pair('dark', box(0.34, 0.03, 0.03), 1.26, 2.3, 1.6);
  kit.pair('dark', panel(0.2, 0.32, 0.05, 0.015), 1.42, 2.26, 1.6);
  kit.pair('dark', box(0.32, 0.05, 0.5), 1.0, 0.62, 0.85); // Step

  // Grille and lights
  kit.add('void', box(1.2, 0.5, 0.03), 0, 1.38, 3.06);
  for (let i = 0; i < 9; i++) kit.add('olive', box(0.05, 0.52, 0.05), -0.56 + i * 0.14, 1.38, 3.08);
  kit.pair('dark', rod(0.17, 0.12, 16), 0.72, 1.36, 3.08, along.z);
  kit.pair('lamp', rod(0.135, 0.03, 16), 0.72, 1.36, 3.145, along.z);
  kit.pair('tail', box(0.2, 0.12, 0.04), 0.92, 1.0, -3.3);

  // Mudguards
  const arch = new THREE.Shape();
  arch.absarc(0, 0, 0.72, 0, Math.PI, false);
  arch.absarc(0, 0, 0.66, Math.PI, 0, true);
  kit.pair('olive', extrude(arch, 0.44).rotateY(Math.PI / 2), 1.0, WHEEL_R, 2.0);
  kit.pair('dark', box(0.4, 0.04, 2.5), 1.0, 1.13, -1.92);
  kit.pair('rubber', box(0.36, 0.5, 0.03), 1.0, 0.72, -3.12);

  // Planked cargo bed
  kit.add('wood', box(2.34, 0.1, 3.86), 0, 1.2, -1.3);
  for (const y of [1.38, 1.6, 1.82]) {
    kit.pair('wood', box(0.05, 0.19, 3.84), 1.15, y, -1.3);
    kit.add('wood', box(2.24, 0.19, 0.05), 0, y, -3.22);
  }
  kit.add('olive', panel(2.3, 0.8, 0.06, 0.015), 0, 1.6, 0.62);
  for (const z of [-3.15, -2.2, -1.25, -0.3, 0.55]) kit.pair('olive', box(0.05, 0.78, 0.08), 1.19, 1.58, z);

  // Canvas cover stretched over hoops
  const cover = (grow) => {
    const w = 1.14 + grow;
    const s = new THREE.Shape();
    s.moveTo(-w, 1.9);
    s.lineTo(-w, 2.42);
    s.bezierCurveTo(-w, 2.86 + grow, -0.6, 3.0 + grow, 0, 3.0 + grow);
    s.bezierCurveTo(0.6, 3.0 + grow, w, 2.86 + grow, w, 2.42);
    s.lineTo(w, 1.9);
    s.closePath();
    return s;
  };
  const canvas = `canvas_${variant}`;
  kit.add(canvas, extrude(cover(0), 3.8), 0, 0, -1.3);
  for (const z of [-3.16, -2.23, -1.3, -0.37, 0.56]) kit.add(canvas, extrude(cover(0.03), 0.09), 0, 0, z);
  kit.add('void', box(1.8, 0.86, 0.02), 0, 2.32, -3.215); // Open back
  if (variant === 'med') {
    kit.pair('white', box(0.02, 0.62, 0.8), 1.16, 2.24, -1.3);
    kit.pair('red', box(0.03, 0.16, 0.5), 1.165, 2.24, -1.3);
    kit.pair('red', box(0.03, 0.5, 0.16), 1.165, 2.24, -1.3);
  }
  const g = kit.build();

  const wheels = [];
  for (const z of [2.0, -1.35, -2.5]) {
    for (const x of [-1.0, 1.0]) {
      const w = createWheel();
      w.position.set(x, WHEEL_R, z);
      g.add(w);
      wheels.push(w);
    }
  }
  g.add(groundShadow(4, 8.4));
  g.userData.wheels = wheels;
  return g;
}

/* ------------------------------------------------------------------ field howitzer */
const BARREL_Z = 0.35;
const _muzzle = new THREE.Vector3();
const _aim = new THREE.Vector3();

/* Flash, smoke and dust, and the start of the recoil. */
export function fireHowitzer(gun, particles) {
  const { barrelPivot } = gun.userData;
  barrelPivot.updateWorldMatrix(true, false);
  barrelPivot.localToWorld(_muzzle.set(0, 0, 4.1));
  particles.cannon(_muzzle, _aim.set(0, 0, 1).transformDirection(barrelPivot.matrixWorld));
  gun.userData.sinceShot = 0;
}

/* Call every frame: the barrel jumps back and slowly runs out again. */
export function recoilHowitzer(gun, dt) {
  const u = gun.userData;
  u.sinceShot += dt;
  const { smoothstep } = THREE.MathUtils;
  u.barrelPivot.position.z = BARREL_Z - 0.85 * smoothstep(u.sinceShot, 0, 0.07) * (1 - smoothstep(u.sinceShot, 0.12, 1.4));
}

export function createHowitzer() {
  const kit = new Kit();
  for (const side of [-1, 1]) {
    kit.add('gunmetal', panel(0.2, 0.24, 2.5, 0.02), side * 0.72, 0.36, -1.15, [-0.08, side * -0.3, 0]);
    kit.add('gunmetal', box(0.42, 0.34, 0.07), side * 1.1, 0.18, -2.38, [0.3, side * -0.3, 0]); // Spade
    kit.add('gunmetal', panel(0.92, 1.25, 0.05, 0.015), side * 0.66, 1.2, 0.72, [-0.22, side * 0.12, 0]);
  }
  kit.add('gunmetal', rod(0.1, 2.1, 10), 0, WHEEL_R, 0.2, along.x);
  kit.add('gunmetal', panel(0.62, 0.5, 0.8), 0, 0.72, 0.15);
  kit.pair('dark', rod(0.16, 0.05, 14), 0.42, 1.0, 0.1, along.x); // Aiming handwheels
  const g = kit.build();
  for (const x of [-1.12, 1.12]) {
    const w = createWheel();
    w.position.set(x, WHEEL_R, 0.2);
    g.add(w);
  }

  const gun = new Kit();
  gun.add('dark', panel(0.42, 0.42, 0.8), 0, 0, -0.25);
  gun.add('gunmetal', panel(0.34, 0.16, 2.1), 0, -0.2, 0.7);
  gun.add('gunmetal', rod(0.07, 1.7, 10), 0, 0.2, 0.75, along.z); // Recoil cylinder
  gun.add('gunmetal', rod(0.17, 0.9, 16, 0.14), 0, 0, 0.55, along.z);
  gun.add('gunmetal', rod(0.13, 2.8, 16, 0.095), 0, 0, 2.3, along.z);
  gun.add('dark', rod(0.15, 0.3, 14), 0, 0, 3.7, along.z);
  gun.add('dark', rod(0.15, 0.12, 14), 0, 0, 3.98, along.z);
  gun.add('dark', rod(0.1, 0.4, 12), 0, 0, 3.85, along.z);
  gun.add('void', rod(0.065, 0.01, 12), 0, 0, 4.045, along.z);
  const barrelPivot = gun.build();
  barrelPivot.position.set(0, 1.12, BARREL_Z);
  barrelPivot.rotation.x = -0.24;
  g.add(barrelPivot, groundShadow(4, 5));
  g.userData = { barrelPivot, sinceShot: 9 };
  return g;
}

/* ------------------------------------------------------------------ heavy mortar, barrel leaning up towards +Z */
const TUBE = { length: 1.7, lean: 0.42, z: -0.35 }; // Radians off the vertical
export function createMortar() {
  const up = (d) => [0, 0.06 + Math.cos(TUBE.lean) * d, TUBE.z + Math.sin(TUBE.lean) * d]; // A point d metres along the barrel
  const lean = [TUBE.lean, 0, 0];
  const kit = new Kit();
  kit.add('gunmetal', rod(0.38, 0.07, 18), 0, 0.04, TUBE.z); // Base plate
  kit.add('gunmetal', rod(0.08, TUBE.length, 16, 0.072), ...up(TUBE.length / 2), lean);
  kit.add('dark', rod(0.092, 0.1, 16), ...up(TUBE.length - 0.05), lean);
  kit.add('void', rod(0.062, 0.01, 12), ...up(TUBE.length + 0.001), lean);
  kit.add('dark', rod(0.1, 0.09, 16), ...up(1.15), lean); // Collar for the two legs
  for (const side of [-1, 1]) kit.add('gunmetal', rod(0.022, 1.37, 8), side * 0.21, 0.56, 0.46, [-0.55, 0, side * 0.312]);
  kit.add('dark', rod(0.014, 0.5, 6), 0, 0.42, 0.63, along.x); // Chain between them
  kit.add('olive', panel(0.7, 0.3, 0.42, 0.02), -1.05, 0.16, -0.7, [0, 0.3, 0]); // Box of bombs
  for (let i = 0; i < 4; i++) kit.add('olive', rod(0.058, 0.4, 10, 0.02), -0.95 + i * 0.16, 0.22, 0.05 + (i % 2) * 0.1, [0.1, 0, 0.08]);
  const g = kit.build();
  g.add(groundShadow(2, 2.4));
  g.userData.muzzle = new THREE.Vector3(...up(TUBE.length + 0.05));
  g.userData.dir = new THREE.Vector3(0, Math.cos(TUBE.lean), Math.sin(TUBE.lean));
  return g;
}

/* ------------------------------------------------------------------ Dras road */
/* Concrete shelter, open to the east (+X). Walls match the colliders in chapter 2. */
export function createCulvert(aidPost = false) {
  const kit = new Kit();
  kit.add('concreteDark', box(6.2, 0.24, 11.4), 0, -0.09, 0, [0.042, 0, 0]); // Floor, climbing with the road
  kit.add('concrete', panel(6.4, 0.72, 11.4, 0.05), 0, 4.35, 0);
  kit.add('concrete', box(0.75, 4.2, 11.4), -2.82, 2.1, 0);
  for (const z of [-5.1, 5.1]) kit.add('concrete', box(6.0, 4.15, 0.65), 0, 2.08, z);
  for (const z of [-3.4, -1.7, 0, 1.7, 3.4]) kit.add('concreteDark', panel(5.7, 0.3, 0.34), 0, 3.86, z); // Roof beams
  for (const z of [-3.4, 0, 3.4]) kit.add('concrete', panel(0.3, 3.7, 0.5), -2.36, 1.95, z);
  for (let i = 0; i < 12; i++) if (i % 2 === 0) kit.add('hazard', box(0.02, 0.34, 0.9), 3.21, 4.35, -4.95 + i * 0.9);
  for (const z of [-4.2, -1.1, 2.3]) kit.add('rust', rod(0.04, 0.5, 7), 3.2, 4.0, z, [0, 0, 0.5]); // Bare reinforcing bars
  if (aidPost) {
    kit.add('white', box(0.04, 0.95, 2.8), 3.24, 3.6, 0);
    kit.add('red', box(0.05, 0.18, 0.62), 3.245, 3.6, 0);
    kit.add('red', box(0.05, 0.62, 0.18), 3.245, 3.6, 0);
  }
  const g = kit.build();
  g.add(bagWalls([
    { bags: 3, rows: 3, x: 2.55, y: 0.14, z: 3.9, ry: Math.PI / 2 },
    { bags: 3, rows: 3, x: 2.55, y: 0.14, z: -3.9, ry: Math.PI / 2 },
  ]));
  return g;
}

/* Low concrete road walls, 3.6 m long, 1.1 m high. spots: [{ x, y, z, ry }] */
export function createBarriers(spots) {
  const outline = [[-0.42, 0], [0.42, 0], [0.42, 0.12], [0.24, 0.42], [0.13, 1.1], [-0.13, 1.1], [-0.24, 0.42], [-0.42, 0.12]];
  return instances(extrude(outline, 3.6, 0.03), material('concrete'), spots);
}

function instances(geo, mat, spots) {
  const im = new THREE.InstancedMesh(geo, mat, spots.length);
  const o = new THREE.Object3D();
  spots.forEach(({ x, y, z, ry = 0, rx = 0, rz = 0 }, i) => {
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz, 'YXZ');
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
  });
  im.castShadow = im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

/* Highway stones: white with a yellow top, lettering on the side facing +Z. */
export function createMilestones(spots) {
  const s = new THREE.Shape();
  s.moveTo(-0.3, -0.3);
  s.lineTo(0.3, -0.3);
  s.lineTo(0.3, 0.72);
  s.absarc(0, 0.72, 0.3, 0, Math.PI, false);
  s.closePath();
  const geo = extrude(s, 0.26, 0.02);
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 0.64 + 0.5, (p.getY(i) + 0.3) / 1.34);

  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#cfcabb';
  g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#c99a22';
  g.fillRect(0, 0, 128, 100);
  g.fillStyle = '#1d1b17';
  g.textAlign = 'center';
  g.font = 'bold 30px sans-serif';
  g.fillText('NH 1D', 64, 84);
  g.font = 'bold 34px sans-serif';
  g.fillText('DRAS', 64, 146);
  for (let i = 0; i < 260; i++) { // Chips and grime
    g.fillStyle = `rgba(70,58,44,${Math.random() * 0.22})`;
    g.fillRect(Math.random() * 128, 256 - Math.pow(Math.random(), 1.7) * 256, 1 + Math.random() * 5, 1 + Math.random() * 5);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return instances(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.9 }), spots);
}

/* W-beam guard rail on posts through points [[x, y, z], ...], bulging towards the road (-X). */
export function createGuardRail(points) {
  const beam = [[0, 0.52], [-0.05, 0.57], [-0.05, 0.63], [0, 0.68], [-0.05, 0.73], [-0.05, 0.79], [0, 0.84]];
  const pos = [], uv = [], idx = [];
  points.forEach(([x, y, z], i) => {
    beam.forEach(([bx, by], k) => {
      pos.push(x + bx, y + by, z);
      uv.push(i * 1.1, k * 0.08);
      if (i > 0 && k > 0) {
        const d = i * beam.length + k;
        const b = d - beam.length;
        idx.push(b - 1, d - 1, b, b, d - 1, d);
      }
    });
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const rail = new THREE.Mesh(geo, material('galvanised'));
  rail.castShadow = rail.receiveShadow = true;
  const posts = points.filter((_, i) => i % 2 === 0).map(([x, y, z]) => ({ x: x + 0.07, y: y + 0.35, z }));
  return new THREE.Group().add(rail, instances(box(0.12, 1.1, 0.09), material('galvanised'), posts));
}

/* Flat-roofed Dras house, 6 x 4.4 m, door facing +Z. The stone base goes 1.6 m down for sloping ground. */
export function createHut(seed = 0) {
  const kit = new Kit();
  kit.add('stone', panel(6.3, 2.1, 4.7, 0.05), 0, -0.55, 0);
  kit.add('plaster', panel(6, 2.5, 4.4, 0.05), 0, 1.7, 0);
  for (let i = 0; i < 9; i++) kit.add('log', rod(0.075, 5.1, 7), -2.7 + i * 0.675, 2.95, 0.05, along.z);
  kit.add('stone', panel(6.5, 0.24, 4.9, 0.06), 0, 3.14, 0); // Mud roof
  const door = seed % 2 ? 1.6 : -1.5;
  kit.add('wood', box(1.0, 1.95, 0.06), door, 1.45, 2.21);
  for (const x of [-door * 0.35, -door * 1.35]) {
    kit.add('glass', box(0.8, 0.8, 0.04), x, 1.85, 2.19);
    kit.add('wood', box(1.0, 0.1, 0.14), x, 1.4, 2.22);
    kit.add('wood', box(1.0, 0.12, 0.14), x, 2.31, 2.22);
    for (const e of [-0.45, 0, 0.45]) kit.add('wood', box(0.08, 0.86, 0.1), x + e, 1.85, 2.22);
  }
  for (let i = 0; i < 14; i++) { // Firewood drying on the roof
    kit.add('log', rod(0.07, 0.9, 6), -1.9 + (i % 7) * 0.16 + (i > 6 ? 0.08 : 0), 3.33 + (i > 6 ? 0.13 : 0), -0.8, along.z);
  }
  return kit.build();
}
