/* Weapon models built from side profiles and merged into one mesh each.
   Gun space: +Z = muzzle, +Y = up, origin = top of the pistol grip. */
import { THREE } from './three-global.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const STEEL = 0x25282a;
const BLACK = 0x15171a;
const RUST = 0x4a2f1c; // INSAS furniture: dark orange-brown polymer
const AMBER = 0x8a4a1c; // INSAS translucent magazine
const WALNUT = 0x57341c;
const OLIVE = 0x47523a;

function finish(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const n = g.attributes.position.count;
  const c = new THREE.Color(color);
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/* Side profile given as [z, y] points, extruded to `width` with softened edges. */
function slab(points, width, color, bevel = 0.004) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const depth = Math.max(0.001, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelOffset: -bevel * 0.8, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);
  return finish(g, color);
}

function rod(r0, r1, z0, z1, y, color, x = 0, sides = 10) {
  const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, sides);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, (z0 + z1) / 2);
  return finish(g, color);
}

function block(w, h, d, x, y, z, color) {
  return finish(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

const gripShape = [[-0.012, 0.004], [0.034, 0.004], [0.012, -0.095], [-0.036, -0.092]];
const guard = [
  block(0.007, 0.004, 0.075, 0, -0.034, 0.072, BLACK),
  block(0.007, 0.036, 0.004, 0, -0.017, 0.108, BLACK),
  block(0.005, 0.022, 0.005, 0, -0.012, 0.062, BLACK),
];

/* mag: the magazine, which the player's rifle can let go of; magHand: where the left hand holds it. */
const SPECS = {
  insas: {
    muzzle: [0.055, 0.645],
    fore: [0.012, 0.29],
    magHand: [0.012, -0.1, 0.15],
    mag: () => [slab([[0.108, 0.004], [0.168, 0.004], [0.176, -0.075], [0.198, -0.158], [0.142, -0.176], [0.117, -0.082]], 0.026, AMBER, 0.004)],
    parts: () => [
      slab([[-0.055, 0.062], [-0.055, 0.002], [-0.15, -0.012], [-0.315, -0.072], [-0.322, 0.046], [-0.2, 0.056]], 0.036, RUST, 0.007),
      block(0.034, 0.112, 0.012, 0, -0.013, -0.325, BLACK),
      slab([[-0.06, 0.05], [0.2, 0.05], [0.2, 0.0], [-0.06, 0.0]], 0.04, STEEL, 0.003),
      slab([[-0.06, 0.05], [-0.045, 0.082], [0.17, 0.082], [0.19, 0.05]], 0.034, STEEL, 0.009),
      slab(gripShape, 0.03, RUST, 0.006),
      slab([[0.2, 0.062], [0.425, 0.058], [0.425, 0.022], [0.38, 0.012], [0.2, 0.004]], 0.05, RUST, 0.009),
      ...[0.24, 0.275, 0.31, 0.345, 0.38].map((z) => block(0.0515, 0.018, 0.012, 0, 0.034, z, BLACK)),
      rod(0.011, 0.011, 0.2, 0.47, 0.083, STEEL),
      rod(0.0095, 0.0085, 0.42, 0.59, 0.055, BLACK),
      rod(0.0135, 0.0135, 0.585, 0.645, 0.055, BLACK),
      slab([[0.455, 0.045], [0.49, 0.045], [0.482, 0.118], [0.464, 0.118]], 0.018, STEEL, 0.002),
      block(0.004, 0.022, 0.004, 0, 0.128, 0.473, BLACK),
      block(0.024, 0.018, 0.03, 0, 0.09, 0.0, BLACK),
      // Folding carrying handle, the clearest INSAS feature after its magazine
      block(0.01, 0.03, 0.01, 0, 0.1, 0.2, STEEL),
      rod(0.0085, 0.0085, 0.11, 0.205, 0.118, BLACK),
      block(0.03, 0.007, 0.018, -0.022, 0.06, 0.075, BLACK),
      ...guard,
    ],
  },
  slr: {
    muzzle: [0.05, 0.79],
    fore: [0.004, 0.32],
    magHand: [0.012, -0.085, 0.155],
    mag: () => [slab([[0.112, 0.004], [0.194, 0.004], [0.196, -0.135], [0.12, -0.125]], 0.028, BLACK, 0.003)],
    parts: () => [
      slab([[-0.05, 0.058], [-0.05, 0.0], [-0.13, -0.022], [-0.325, -0.085], [-0.33, 0.034], [-0.17, 0.052]], 0.04, WALNUT, 0.008),
      block(0.036, 0.116, 0.014, 0, -0.026, -0.335, BLACK),
      slab([[-0.06, 0.062], [0.215, 0.062], [0.215, 0.0], [-0.06, 0.0]], 0.042, STEEL, 0.004),
      slab(gripShape, 0.032, WALNUT, 0.006),
      slab([[0.215, 0.064], [0.49, 0.056], [0.49, 0.022], [0.215, -0.004]], 0.046, WALNUT, 0.009),
      rod(0.01, 0.0088, 0.48, 0.74, 0.05, BLACK),
      rod(0.0085, 0.0085, 0.48, 0.565, 0.076, STEEL),
      slab([[0.55, 0.036], [0.58, 0.036], [0.572, 0.118], [0.558, 0.118]], 0.016, STEEL, 0.002),
      rod(0.0125, 0.0125, 0.715, 0.79, 0.05, BLACK),
      // 4x sight
      rod(0.017, 0.017, -0.045, 0.13, 0.112, BLACK),
      rod(0.017, 0.024, 0.13, 0.185, 0.112, BLACK),
      rod(0.022, 0.017, -0.085, -0.045, 0.112, BLACK),
      block(0.018, 0.034, 0.03, 0, 0.08, 0.02, STEEL),
      block(0.018, 0.034, 0.03, 0, 0.08, 0.11, STEEL),
      ...guard,
    ],
  },
  carbine: {
    muzzle: [0.05, 0.375],
    fore: [0.026, 0.215],
    magHand: [0.15, 0.045, 0.125],
    mag: () => [block(0.16, 0.03, 0.022, 0.1, 0.045, 0.125, BLACK)],
    parts: () => [
      rod(0.0205, 0.0205, -0.13, 0.15, 0.05, STEEL, 0, 14),
      rod(0.0195, 0.0195, 0.15, 0.345, 0.05, STEEL, 0, 14),
      ...[0, 1, 2, 3, 4, 5].flatMap((i) => [-1, 1].map((s) => block(0.006, 0.011, 0.014, s * 0.0175, 0.05, 0.175 + i * 0.028, 0x050506))),
      rod(0.0085, 0.0085, 0.34, 0.375, 0.05, BLACK),
      rod(0.0225, 0.0225, -0.15, -0.128, 0.05, BLACK, 0, 14),
      // The side magazine is what identifies this gun at a distance
      block(0.05, 0.036, 0.034, 0.03, 0.048, 0.125, STEEL),
      slab(gripShape, 0.03, BLACK, 0.006),
      slab([[-0.02, 0.034], [0.11, 0.034], [0.11, 0.0], [-0.02, 0.0]], 0.026, STEEL, 0.003),
      // Extended skeleton stock
      rod(0.006, 0.006, -0.33, -0.12, 0.034, STEEL, 0.012, 6),
      rod(0.006, 0.006, -0.33, -0.12, 0.034, STEEL, -0.012, 6),
      slab([[-0.335, 0.05], [-0.325, 0.05], [-0.325, -0.07], [-0.335, -0.07]], 0.03, STEEL, 0.001),
      slab([[-0.33, -0.062], [-0.32, -0.062], [-0.14, 0.024], [-0.15, 0.03]], 0.01, STEEL, 0.001),
      block(0.004, 0.03, 0.006, 0, 0.08, 0.325, BLACK),
      block(0.014, 0.02, 0.006, 0, 0.078, -0.1, BLACK),
      ...guard,
    ],
  },
  launcher: {
    muzzle: [0, 0.98],
    fore: [-0.085, 0.3],
    parts: () => [
      rod(0.05, 0.05, -0.62, 0.62, 0, OLIVE, 0, 18),
      rod(0.075, 0.052, -0.74, -0.6, 0, 0x2c3327, 0, 18),
      rod(0.056, 0.056, 0.58, 0.63, 0, BLACK, 0, 18),
      rod(0.056, 0.056, -0.16, -0.1, 0, BLACK, 0, 18),
      rod(0.044, 0.05, 0.62, 0.74, 0, 0x5d5a38, 0, 16),
      rod(0.05, 0.006, 0.74, 0.96, 0, 0x5d5a38, 0, 16),
      rod(0.0065, 0.0065, 0.95, 0.985, 0, 0x8a6f35),
      slab([[-0.01, -0.045], [0.034, -0.045], [0.014, -0.15], [-0.032, -0.148]], 0.032, BLACK, 0.006),
      slab([[0.28, -0.045], [0.32, -0.045], [0.31, -0.13], [0.275, -0.13]], 0.03, WALNUT, 0.006),
      block(0.035, 0.07, 0.15, 0.075, 0.045, 0.12, BLACK),
      slab([[-0.42, -0.045], [-0.2, -0.045], [-0.23, -0.085], [-0.4, -0.085]], 0.045, WALNUT, 0.008),
    ],
  },
};
SPECS.smg = SPECS.carbine;

const geoCache = new Map();
let material = null;

function weaponMaterial() {
  if (!material) {
    material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35, envMapIntensity: 0.9 });
    material.userData.shared = true;
  }
  return material;
}

const model = (key, parts) => {
  if (!geoCache.has(key)) {
    const geo = mergeGeometries(parts());
    geo.userData.shared = true;
    geoCache.set(key, geo);
  }
  const mesh = new THREE.Mesh(geoCache.get(key), weaponMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};

/* One draw call, or two with looseMag, whose magazine can be moved on its own (userData.mag).
   userData.muzzlePoint, .fore, .muzzle and .magHand are in gun space. */
export function createWeapon(id = 'insas', { looseMag = false } = {}) {
  const spec = SPECS[id] || SPECS.insas;
  const name = Object.keys(SPECS).find((k) => SPECS[k] === spec);
  const g = new THREE.Group();
  let mag = null;
  if (looseMag && spec.mag) {
    mag = model(`${name}|mag`, spec.mag);
    g.add(model(`${name}|body`, spec.parts), mag);
  } else {
    g.add(model(name, () => [...spec.parts(), ...(spec.mag?.() || [])]));
  }
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, spec.muzzle[0], spec.muzzle[1]);
  g.add(muzzlePoint);
  g.userData = {
    muzzlePoint, mag, muzzle: muzzlePoint.position.clone(), fore: new THREE.Vector3(0, spec.fore[0], spec.fore[1]),
    magHand: new THREE.Vector3(...(spec.magHand || [0, -0.1, 0.15])),
  };
  return g;
}

/* The weapon seen from its side, muzzle to the left, drawn from the model itself. pixels: canvas width of one metre. */
export function weaponIcon(id, pixels = 300) {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  const points = [];
  createWeapon(id === 'rl1' ? 'launcher' : id).traverse(({ geometry }) => {
    if (!geometry) return;
    const { position } = geometry.attributes;
    const count = geometry.index ? geometry.index.count : position.count;
    for (let i = 0; i < count; i++) {
      const at = geometry.index ? geometry.index.getX(i) : i;
      points.push(-position.getZ(at), -position.getY(at));
    }
  });
  const min = [Infinity, Infinity];
  const max = [-Infinity, -Infinity];
  points.forEach((v, i) => {
    min[i % 2] = Math.min(min[i % 2], v);
    max[i % 2] = Math.max(max[i % 2], v);
  });
  const pad = 2;
  canvas.width = Math.ceil((max[0] - min[0]) * pixels) + pad * 2;
  canvas.height = Math.ceil((max[1] - min[1]) * pixels) + pad * 2;
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineWidth = 0.7; // Closes the hairline gaps between triangles
  g.beginPath();
  for (let i = 0; i < points.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = points.slice(i, i + 6).map((v, k) => (v - min[k % 2]) * pixels + pad);
    g.moveTo(ax, ay);
    // All triangles run the same way round, or the near and far sides would cancel out
    if ((bx - ax) * (cy - ay) > (by - ay) * (cx - ax)) {
      g.lineTo(bx, by);
      g.lineTo(cx, cy);
    } else {
      g.lineTo(cx, cy);
      g.lineTo(bx, by);
    }
    g.closePath();
  }
  g.fill();
  g.stroke();
  return canvas;
}
