/* Built Indian helicopters of 1999: Mi-17, Cheetah, Chetak and Mi-26, and the enemy gunship of Chapter 2.
   Units are metres, +Z is the nose, +X is the left (port) side, y = 0 is under the wheels or skids,
   and the main rotor turns about x = z = 0. Fly them with features/air-support.js; the gunship flies itself,
   in features/helicopter.js. */
import { THREE } from './three-global.js';
import { Kit, UV_SCALE, along, box, createHowitzer, panel, profile, rod } from './scenery-props.js';

const PI = Math.PI;

/* ------------------------------------------------------------------ hulls */
/* Skins a hull over cross-sections [z, halfWidth, halfHeight, centreY], listed tail to nose.
   a0..a1 limits the sweep around it (0 = left side, PI/2 = top) and `out` lifts the skin off the hull. */
function skin(sections, { a0 = 0, a1 = PI * 2, segs = 22, out = 0, square = 2.5 } = {}) {
  const closed = a1 - a0 > PI * 1.99;
  if (closed) { // Cap the ends
    const point = ([z, , , y]) => [z, 0.01, 0.01, y];
    sections = [point(sections[0]), ...sections, point(sections[sections.length - 1])];
  }
  const pos = [], uv = [], index = [];
  const bulge = (v) => Math.sign(v) * Math.pow(Math.abs(v), 2 / square);
  for (const [z, w, h, y] of sections) {
    for (let j = 0; j <= segs; j++) {
      const a = a0 + ((a1 - a0) * j) / segs;
      pos.push((w + out) * bulge(Math.cos(a)), y + (h + out) * bulge(Math.sin(a)), z);
      uv.push(z * UV_SCALE, a * Math.max(w, h) * UV_SCALE);
    }
  }
  const row = segs + 1;
  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * row + j;
      index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  if (closed) { // Hide the seam
    const n = g.attributes.normal;
    const v = new THREE.Vector3(), w = new THREE.Vector3();
    for (let i = 0; i < sections.length; i++) {
      const a = i * row, b = a + segs;
      v.fromBufferAttribute(n, a).add(w.fromBufferAttribute(n, b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}

/* The hull's cross-sections between two stations, for windows that follow its curve. */
function slice(sections, z0, z1, steps = 6) {
  const list = [];
  for (let i = 0; i <= steps; i++) {
    const z = z0 + ((z1 - z0) * i) / steps;
    let k = 0;
    while (k < sections.length - 2 && sections[k + 1][0] < z) k++;
    const a = sections[k], b = sections[k + 1];
    const t = THREE.MathUtils.clamp((z - a[0]) / (b[0] - a[0]), 0, 1);
    list.push(a.map((v, n) => (n === 0 ? z : v + (b[n] - v) * t)));
  }
  return list;
}

/* Glass on both sides of the hull. Angles are for the left side, in half turns from it. */
function windows(kit, sections, z0, z1, from, to) {
  const s = slice(sections, z0, z1);
  kit.add('glass', skin(s, { a0: from * PI, a1: to * PI, segs: 8, out: 0.02 }));
  kit.add('glass', skin(s, { a0: (1 - to) * PI, a1: (1 - from) * PI, segs: 8, out: 0.02 }));
}

/* A straight tube between two points. */
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
function strut(kit, mat, a, b, r = 0.04) {
  _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _dir.length();
  _e.setFromQuaternion(_q.setFromUnitVectors(_up, _dir.divideScalar(len)));
  kit.add(mat, rod(r, len, 6), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, [_e.x, _e.y, _e.z]);
}

/* Saffron, white and green roundels on both sides. */
function roundels(kit, x, y, z, r) {
  kit.pair('saffron', rod(r, 0.02, 24), x, y, z, along.x);
  kit.pair('white', rod(r * 0.68, 0.03, 24), x, y, z, along.x);
  kit.pair('flagGreen', rod(r * 0.36, 0.04, 20), x, y, z, along.x);
}

function wheels(kit, x, z, r, width) {
  kit.pair('rubber', rod(r, width, 16), x, r, z, along.x);
  kit.pair('galvanised', rod(r * 0.5, width + 0.03, 12), x, r, z, along.x);
}

function rotor(blades, radius, chord) {
  const kit = new Kit();
  kit.add('dark', rod(radius * 0.035 + 0.06, 0.3, 12));
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * PI * 2;
    const mid = radius * 0.54;
    kit.add('dark', box(chord, 0.05, radius * 0.92), Math.sin(a) * mid, 0.08, Math.cos(a) * mid, [0, a, 0]);
  }
  kit.add('blur', new THREE.CircleGeometry(radius, 40).rotateX(-PI / 2), 0, 0.08, 0);
  return kit.build();
}

/* Tail rotors are the same thing stood on edge; the holder keeps the spin axis on local Y. */
function mount(g, blades, radius, chord, x, y, z) {
  const spin = rotor(blades, radius, chord);
  const holder = new THREE.Group();
  holder.add(spin);
  holder.position.set(x, y, z);
  holder.rotation.z = PI / 2;
  g.add(holder);
  return spin;
}

function finish(kit, { blades, radius, chord, hubY, tail }) {
  const g = kit.build();
  const main = rotor(blades, radius, chord);
  main.position.y = hubY;
  g.add(main);
  g.rotation.order = 'YXZ';
  g.userData = { rotor: main, tailRotor: mount(g, ...tail), pods: [] };
  return g;
}

/* ------------------------------------------------------------------ the aircraft */
const MI17 = [
  [-11.6, 0.22, 0.3, 2.75], [-10, 0.3, 0.38, 2.75], [-6.2, 0.55, 0.62, 2.6], [-4.6, 0.95, 0.95, 2.3],
  [-3, 1.22, 1.2, 1.95], [0, 1.25, 1.25, 1.9], [3, 1.25, 1.25, 1.9], [4.2, 1.15, 1.12, 1.82],
  [4.9, 0.9, 0.85, 1.65], [5.3, 0.5, 0.5, 1.5], [5.42, 0.02, 0.02, 1.45],
];

/* Medium lift; `armed` adds the 57 mm rocket pods. */
function createMi17({ armed = false } = {}) {
  const kit = new Kit();
  kit.add('airForce', skin(MI17));
  kit.add('airForce', skin([[-2.6, 0.25, 0.2, 3.2], [-1.6, 0.7, 0.45, 3.35], [0.6, 0.85, 0.58, 3.4], [1.8, 0.8, 0.5, 3.35], [2.3, 0.68, 0.36, 3.3]]));
  kit.pair('dark', new THREE.SphereGeometry(0.32, 14, 10), 0.4, 3.32, 2.28); // Dust covers on the intakes
  kit.pair('dark', rod(0.24, 0.5, 14), 0.92, 3.3, -0.9, along.x); // Exhausts
  kit.add('dark', rod(0.24, 0.8, 12), 0, 4.15, 0);
  windows(kit, MI17, 3.55, 4.85, 0.27, 0.48);
  windows(kit, MI17, 3.3, 4.3, 0.02, 0.22);
  windows(kit, MI17, 4.45, 5.1, -0.24, -0.04);
  for (const z of [-2.2, -1.1, 0, 1.1, 2.2]) kit.pair('glass', rod(0.2, 0.04, 16), 1.23, 2.25, z, along.x);
  kit.pair('airForce', new THREE.CapsuleGeometry(0.34, 2.5, 6, 14).rotateX(PI / 2), 1.42, 1.15, 0.3); // Fuel tanks
  kit.add('airForce', profile([[-10.7, 2.8], [-11.9, 4.95], [-12.65, 4.95], [-12, 2.6]], 0.2, 0.03));
  kit.add('airForce', panel(2.8, 0.1, 0.7), 0, 2.9, -10.2);
  roundels(kit, 1.21, 2, -3.1, 0.42);
  wheels(kit, 2.15, -1.1, 0.43, 0.26);
  wheels(kit, 0.2, 3.6, 0.3, 0.16);
  for (const s of [-1, 1]) {
    strut(kit, 'dark', [s * 1, 1, -0.7], [s * 2.1, 0.43, -1.1], 0.07);
    strut(kit, 'dark', [s * 1.15, 2.1, -1.1], [s * 2.1, 0.43, -1.1], 0.06);
  }
  strut(kit, 'dark', [0, 0.9, 3.6], [0, 0.3, 3.6], 0.08);
  const pods = [];
  if (armed) {
    kit.add('dark', rod(0.08, 6.4, 8), 0, 1.65, 0.3, along.x);
    for (const x of [-3, -2.3, 2.3, 3]) {
      kit.add('gunmetal', rod(0.25, 1.7, 16), x, 1.3, 0.4, along.z);
      kit.add('void', rod(0.21, 0.02, 16), x, 1.3, 1.26, along.z);
      kit.add('dark', box(0.06, 0.2, 0.7), x, 1.56, 0.4);
      pods.push(new THREE.Vector3(x, 1.3, 1.5));
    }
  }
  const g = finish(kit, { blades: 5, radius: 10.6, chord: 0.52, hubY: 4.55, tail: [3, 1.95, 0.27, 0.45, 4.7, -12.3] });
  g.userData.pods = pods;
  return g;
}

const CHEETAH = [
  [-0.1, 0.7, 0.72, 1.32], [0.5, 0.8, 0.85, 1.35], [1.5, 0.82, 0.87, 1.35], [2.2, 0.66, 0.7, 1.3],
  [2.65, 0.36, 0.4, 1.2], [2.82, 0.02, 0.02, 1.15],
];

/* Bubble cockpit, bare engine and an open lattice tail. `litter` carries a casualty on each skid. */
function createCheetah({ litter = false } = {}) {
  const kit = new Kit();
  kit.add('armyAir', skin(CHEETAH, { square: 2.1 }));
  windows(kit, CHEETAH, 0.62, 2.78, -0.06, 0.47);
  kit.add('armyAir', panel(1.15, 0.95, 1), 0, 1.15, -0.55); // Fuel tank
  kit.add('gunmetal', rod(0.3, 1.4, 14), 0, 2, -0.95, along.z); // Engine
  kit.add('galvanised', rod(0.22, 0.7, 14, 0.18), 0, 2.08, -1.95, [PI / 2 + 0.25, 0, 0]);
  kit.add('dark', rod(0.12, 1.3, 10), 0, 2.2, 0);
  kit.pair('gunmetal', box(0.08, 0.5, 0.08), 0.28, 1.75, -0.4);

  // Lattice tail: two rails above, one below, with bracing between
  const rail = (n) => {
    const t = n / 7;
    const z = -1 - t * 5.8;
    const half = 0.34 - t * 0.24;
    return { l: [half, 1.72 + t * 0.2, z], r: [-half, 1.72 + t * 0.2, z], b: [0, 0.95 + t * 0.7, z] };
  };
  for (let n = 0; n < 7; n++) {
    const a = rail(n), b = rail(n + 1);
    for (const k of ['l', 'r', 'b']) strut(kit, 'armyAir', a[k], b[k], 0.035);
    strut(kit, 'armyAir', a.b, b.l, 0.022);
    strut(kit, 'armyAir', a.b, b.r, 0.022);
    strut(kit, 'armyAir', a.l, b.r, 0.022);
    strut(kit, 'armyAir', b.l, b.r, 0.022);
    strut(kit, 'armyAir', b.b, b.l, 0.022);
    strut(kit, 'armyAir', b.b, b.r, 0.022);
  }
  kit.add('armyAir', panel(1.7, 0.05, 0.4, 0.01), 0, 1.92, -5.4);
  strut(kit, 'dark', [0, 1.65, -6.7], [0, 0.9, -7.2], 0.03); // Tail rotor guard
  strut(kit, 'dark', [0, 0.9, -7.2], [0, 1.2, -7.8], 0.03);
  roundels(kit, 0.59, 1.2, -0.55, 0.26);

  for (const s of [-1, 1]) {
    kit.add('dark', rod(0.05, 3.3, 8), s * 0.98, 0.05, 0.4, along.z);
    strut(kit, 'dark', [s * 0.98, 0.05, 2.05], [s * 0.98, 0.3, 2.4], 0.045);
    for (const z of [-0.6, 1.3]) strut(kit, 'dark', [s * 0.98, 0.05, z], [s * 0.45, 0.65, z], 0.045);
  }
  if (litter) {
    kit.pair('canvas_med', panel(0.56, 0.08, 2), 1.2, 0.5, 0.35);
    kit.pair('dark', box(0.05, 0.4, 0.05), 0.98, 0.28, 1.1);
    kit.pair('dark', box(0.05, 0.4, 0.05), 0.98, 0.28, -0.4);
  }
  const g = finish(kit, { blades: 3, radius: 5.5, chord: 0.35, hubY: 2.85, tail: [3, 0.95, 0.16, -0.24, 1.95, -6.85] });
  if (litter) {
    const man = new Kit(); // A casualty under a blanket, strapped down
    man.add('canvas_mail', skin([[-0.6, 0.12, 0.08, 0.6], [-0.4, 0.22, 0.16, 0.62], [0.5, 0.26, 0.18, 0.64], [0.95, 0.2, 0.12, 0.62]], { segs: 12 }), -1.2, 0, 0.15);
    man.add('white', new THREE.SphereGeometry(0.13, 12, 8), -1.2, 0.66, 1.22);
    man.add('dark', box(0.56, 0.03, 0.06), -1.2, 0.82, 0.55);
    g.userData.patient = man.build();
    g.userData.patient.visible = false;
    g.add(g.userData.patient);
  }
  return g;
}

const CHETAK = [
  [-6.4, 0.12, 0.16, 1.85], [-4, 0.2, 0.25, 1.75], [-1.6, 0.34, 0.42, 1.6], [-0.9, 0.7, 0.72, 1.4],
  [-0.3, 1, 0.85, 1.35], [1.2, 1.05, 0.9, 1.35], [2, 0.95, 0.8, 1.3], [2.6, 0.6, 0.55, 1.15],
  [2.9, 0.25, 0.25, 1.02], [2.95, 0.02, 0.02, 1],
];

/* The Cheetah's bigger sister: closed cabin and tail, on wheels. `medical` adds red crosses. */
function createChetak({ medical = false } = {}) {
  const kit = new Kit();
  kit.add('armyAir', skin(CHETAK));
  windows(kit, CHETAK, 1.55, 2.72, 0.08, 0.48);
  windows(kit, CHETAK, 0.35, 1.4, 0.04, 0.24);
  kit.add('gunmetal', rod(0.32, 1.5, 14), 0, 2.35, -0.95, along.z); // Engine
  kit.add('galvanised', rod(0.24, 0.7, 14, 0.2), 0, 2.42, -2, [PI / 2 + 0.2, 0, 0]);
  kit.add('armyAir', panel(0.7, 0.35, 1), 0, 2.32, 0.1);
  kit.add('dark', rod(0.13, 0.7, 10), 0, 2.7, 0);
  kit.add('armyAir', panel(1.9, 0.06, 0.45, 0.01), 0, 1.85, -5.3);
  kit.pair('armyAir', profile([[-5.05, 1.5], [-5.4, 2.5], [-5.85, 2.5], [-5.6, 1.5]], 0.06, 0.01), 0.95, 0, 0);
  strut(kit, 'dark', [0, 1.75, -6.3], [0, 0.95, -6.7], 0.03);
  strut(kit, 'dark', [0, 0.95, -6.7], [0, 1.2, -7.4], 0.03);
  if (medical) {
    kit.pair('white', box(0.02, 0.66, 0.66), 1.04, 1.12, 0.02);
    kit.pair('red', box(0.03, 0.5, 0.16), 1.045, 1.12, 0.02);
    kit.pair('red', box(0.03, 0.16, 0.5), 1.045, 1.12, 0.02);
  } else roundels(kit, 1.03, 1.15, 0.02, 0.3);
  wheels(kit, 1.15, -0.8, 0.26, 0.15);
  kit.add('rubber', rod(0.2, 0.14, 14), 0, 0.2, 2, along.x);
  strut(kit, 'dark', [0, 0.2, 2], [0, 0.65, 2], 0.05);
  for (const s of [-1, 1]) strut(kit, 'dark', [s * 0.7, 0.9, -0.5], [s * 1.1, 0.26, -0.8], 0.05);
  return finish(kit, { blades: 3, radius: 5.5, chord: 0.35, hubY: 3.05, tail: [3, 0.95, 0.16, -0.26, 1.95, -6.5] });
}

const MI26 = [
  [-20, 0.35, 0.45, 5], [-14, 0.6, 0.8, 4.7], [-9, 1.3, 1.4, 4.1], [-6, 1.85, 1.95, 3.35],
  [6, 1.95, 2.05, 3.1], [10, 1.9, 1.95, 3], [12, 1.5, 1.5, 2.7], [13.2, 0.7, 0.75, 2.35], [13.5, 0.03, 0.03, 2.25],
];

/* Heavy lift, eight blades. `sling` hangs a Bofors howitzer under it. */
function createMi26({ sling = false } = {}) {
  const kit = new Kit();
  kit.add('airForce', skin(MI26, { segs: 28 }));
  kit.add('airForce', skin([[-5, 0.3, 0.3, 5.3], [-3.5, 1.2, 0.7, 5.45], [2.5, 1.5, 0.9, 5.5], [4.5, 1.35, 0.78, 5.45], [5.2, 1, 0.5, 5.4]]));
  for (const [x, y] of [[-0.78, 5.35], [0.78, 5.35], [0, 6]]) kit.add('dark', new THREE.SphereGeometry(0.46, 16, 10), x, y, 5);
  kit.pair('dark', rod(0.42, 0.7, 16), 1.6, 5.4, -1.2, along.x);
  kit.add('dark', rod(0.42, 1.2, 14), 0, 6.75, 0);
  windows(kit, MI26, 10.7, 12.7, 0.24, 0.47);
  windows(kit, MI26, 10.4, 12, 0.02, 0.19);
  windows(kit, MI26, 12.1, 13, -0.24, -0.05);
  for (const z of [-3, 0, 3, 6]) kit.pair('glass', rod(0.24, 0.04, 16), 1.92, 3.6, z, along.x);
  kit.add('airForce', profile([[-18.6, 4.9], [-21.4, 9.5], [-22.9, 9.5], [-21.4, 4.5]], 0.4, 0.05));
  kit.add('airForce', panel(5.8, 0.16, 1.5), 0, 6.6, -20.4);
  roundels(kit, 1.72, 3.5, -6.8, 0.7);
  for (const z of [-2.4, -1]) wheels(kit, 2.75, z, 0.56, 0.4);
  wheels(kit, 0.3, 9.2, 0.45, 0.26);
  for (const s of [-1, 1]) {
    strut(kit, 'dark', [s * 1.5, 1.5, -1.7], [s * 2.7, 0.56, -1.7], 0.12);
    strut(kit, 'dark', [s * 1.85, 3, -1.7], [s * 2.7, 0.56, -1.7], 0.1);
  }
  strut(kit, 'dark', [0, 1.3, 9.2], [0, 0.45, 9.2], 0.14);
  const g = finish(kit, { blades: 8, radius: 16, chord: 0.8, hubY: 7.35, tail: [5, 3.8, 0.45, -0.7, 9, -22] });
  if (sling) {
    const load = new THREE.Group();
    load.position.set(0, 1.05, 0);
    const DROP = 13, SIZE = 1.45;
    const ropes = new Kit();
    for (const [x, z] of [[-1, 1], [1, 1], [-0.75, -2.2], [0.75, -2.2]]) {
      strut(ropes, 'dark', [0, 0, 0], [x * SIZE, 0.8 * SIZE - DROP, z * SIZE], 0.035);
    }
    ropes.build(load);
    const gun = createHowitzer();
    gun.remove(gun.children[gun.children.length - 1]); // Its contact shadow belongs on the ground
    gun.scale.setScalar(SIZE);
    gun.position.y = -DROP;
    load.add(gun);
    g.add(load);
    g.userData.sling = load;
  }
  return g;
}

const GUNSHIP = [
  [-9.4, 0.13, 0.2, 2.5], [-6, 0.2, 0.3, 2.3], [-3.2, 0.32, 0.46, 2.1], [-2, 0.46, 0.72, 1.95],
  [0.6, 0.5, 0.84, 1.85], [2.6, 0.48, 0.7, 1.7], [4.4, 0.4, 0.46, 1.5], [5.3, 0.24, 0.27, 1.4], [5.6, 0.02, 0.02, 1.36],
];
const GUNSHIP_CANOPY = [
  [0.5, 0.05, 0.05, 2.5], [0.8, 0.36, 0.42, 2.55], [2.1, 0.4, 0.5, 2.5], [3.3, 0.38, 0.42, 2.2], [4.3, 0.26, 0.24, 1.86], [4.7, 0.03, 0.03, 1.72],
];

/* Attack helicopter: narrow hull, one man behind the other, rockets and missiles under stub wings.
   userData.turret is the chin gun, which points along its own +Z. */
function createGunship() {
  const kit = new Kit();
  kit.add('gunship', skin(GUNSHIP));
  kit.add('glass', skin(GUNSHIP_CANOPY, { square: 2.3 }));
  for (const z of [0.95, 2.15, 3.3]) kit.add('gunship', skin(slice(GUNSHIP_CANOPY, z - 0.04, z + 0.04, 1), { a1: PI, segs: 14, out: 0.014, square: 2.3 })); // Canopy frames
  kit.add('gunship', skin(slice(GUNSHIP_CANOPY, 0.7, 4.4), { a0: PI * 0.47, a1: PI * 0.53, segs: 2, out: 0.014, square: 2.3 }));
  kit.add('gunship', skin([[-2.9, 0.2, 0.2, 2.9], [-2, 0.42, 0.36, 2.95], [-0.4, 0.5, 0.42, 3], [0.4, 0.4, 0.34, 2.98], [0.8, 0.2, 0.2, 2.9]])); // Engine
  kit.pair('dark', rod(0.15, 0.3, 14), 0.36, 3, 0.42, along.z);
  kit.add('dark', rod(0.24, 0.7, 14, 0.2), 0, 2.95, -3.1, along.z);
  kit.add('dark', rod(0.11, 0.9, 12), 0, 3.65, 0);

  kit.add('gunship', panel(3.4, 0.12, 0.85, 0.02), 0, 1.95, -0.1);
  kit.pair('dark', rod(0.2, 1.5, 18), 1.02, 1.6, 0.05, along.z);
  kit.pair('void', rod(0.165, 0.02, 18), 1.02, 1.6, 0.805, along.z);
  kit.pair('gunship', panel(0.36, 0.34, 1.35, 0.02), 1.56, 1.64, 0);
  for (const x of [1.48, 1.64]) for (const y of [1.56, 1.72]) kit.pair('void', rod(0.058, 0.02, 12), x, y, 0.68, along.z);

  kit.add('gunship', profile([[-8.3, 2.5], [-9.5, 4.6], [-10.1, 4.6], [-9.6, 2.4]], 0.13, 0.02));
  kit.add('gunship', panel(2.2, 0.07, 0.55, 0.015), 0, 2.28, -5.6);
  kit.add('red', skin(slice(GUNSHIP, -7.7, -7.1, 2), { out: 0.012 }));
  strut(kit, 'dark', [0, 2.35, -9.1], [0, 1.55, -9.9], 0.04);
  for (const s of [-1, 1]) {
    kit.add('dark', rod(0.05, 3.6, 8), s * 1.05, 0.05, 0.5, along.z);
    strut(kit, 'dark', [s * 1.05, 0.05, 2.3], [s * 1.05, 0.28, 2.65], 0.045);
    for (const z of [-0.7, 1.5]) strut(kit, 'dark', [s * 1.05, 0.05, z], [s * 0.35, 1.25, z], 0.05);
  }
  kit.add('dark', rod(0.24, 0.16, 16), 0, 1.13, 4.35);
  const g = finish(kit, { blades: 2, radius: 6.7, chord: 0.72, hubY: 4, tail: [2, 1.3, 0.22, 0.32, 4.3, -9.85] });

  const gun = new Kit();
  gun.add('dark', new THREE.SphereGeometry(0.25, 14, 10));
  for (const [x, y] of [[-0.05, -0.03], [0.05, -0.03], [0, 0.055]]) gun.add('gunmetal', rod(0.026, 1.1, 8), x, y, 0.65, along.z);
  gun.add('dark', rod(0.095, 0.06, 12), 0, 0, 1.02, along.z);
  const turret = gun.build();
  turret.position.set(0, 1, 4.35);
  g.add(turret);
  g.userData.turret = turret;
  return g;
}

const BUILDERS = { mi17: createMi17, cheetah: createCheetah, chetak: createChetak, mi26: createMi26, gunship: createGunship };

export function createAircraft(kind, options) {
  return BUILDERS[kind](options);
}
