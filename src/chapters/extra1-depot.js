/* Extra 1's enemy depot: shells and fuel in connected tunnels. Indian engineers cut them years ago, for a road
   that was never finished, and bombs cannot reach what is inside.

   The plan below is a grid of 1.5 m squares (column, row, width, height); row 0 is north.
   South door -> guardroom -> three tunnels that all end in the command room:
     east   the right one: long but nearly empty, marked only by the red telephone wire
     north  through the ammunition store, a dead end that joins the barracks
     west   through the barracks, the most heavily manned
   A back tunnel leads north from the command room and out on the far side of the hill. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, placeOnTerrain } from '../core/model-loader.js';
import { Kit, along, box, panel, rod } from '../core/scenery-props.js';

const { smoothstep } = THREE.MathUtils;

export const FLOOR = 4; // Height of the depot floor and the yard
const CELL = 1.5;
const ROWS = 38;
const COLS = 36;
const CEILING = 3.2;
const WALL_R = 1.2; // Walls are rows of overlapping circles just behind the visible face

export const colX = (c) => (c - 21.5) * CELL; // West edge of a column
export const rowZ = (r) => (r - ROWS) * CELL; // North edge of a row
export const NORTH = rowZ(0);
export const EXIT_X = colX(26.5);

const PLAN = {
  exitOut: [25, 0, 3, 3],
  exitLink: [19, 3, 9, 3],
  exitIn: [19, 6, 3, 2],
  command: [18, 8, 9, 6],
  eastTop: [27, 10, 7, 3],
  eastRun: [31, 13, 3, 20],
  eastDoor: [26, 30, 5, 3],
  guardroom: [17, 28, 9, 6],
  entry: [20, 34, 3, 4],
  northDoor: [20, 25, 3, 3],
  ammo: [15, 18, 13, 7],
  ammoLink: [11, 20, 4, 3],
  barracks: [2, 16, 9, 10],
  westRun: [5, 26, 3, 7],
  westDoor: [8, 30, 9, 3],
  westUp: [5, 10, 3, 6],
  westTop: [8, 10, 10, 3],
};

/* The room or tunnel a point is in, or null. */
export function roomAt(x, z) {
  const c = x / CELL + 21.5, r = z / CELL + ROWS;
  for (const [name, [c0, r0, w, h]] of Object.entries(PLAN)) if (c >= c0 && c < c0 + w && r >= r0 && r < r0 + h) return name;
  return null;
}

/* Ground: a valley floor with the hill's flanks on both sides. The hill over the tunnels is a separate mesh. */
export function depotHeight(x, z) {
  const inHill = smoothstep(z, -NORTHSIDE, -NORTHSIDE + 6) * (1 - smoothstep(z, -4, 6));
  const flank = Math.max(smoothstep(-x, 37, 60), smoothstep(x, 24, 48)) * 17 * inHill;
  const valley = smoothstep(Math.abs(x), 34, 74) * 24 * (1 - inHill);
  // Broken ground south of the wire, where the player starts
  const wild = smoothstep(z, 32, 46);
  const south = wild * (Math.sin(x * 0.13 + 1.2) * 0.7 + Math.sin(z * 0.17 + x * 0.05) * 0.8 + 1.4) + smoothstep(z, 50, 90) * 4;
  // The track the player leaves by drops gently to the north
  const north = -smoothstep(-z, -NORTH + 6, -NORTH + 50) * 3 + smoothstep(-z, 120, 145) * 16;
  return FLOOR + flank + valley + south + north;
}
const NORTHSIDE = -NORTH + 6;

/* ------------------------------------------------------------------ walls */
function wallRuns() {
  const open = new Set();
  for (const [c0, r0, w, h] of Object.values(PLAN)) for (let r = r0; r < r0 + h; r++) for (let c = c0; c < c0 + w; c++) open.add(`${c},${r}`);
  const isOpen = (c, r) => open.has(`${c},${r}`);
  const runs = [];
  // Along x: walls north (side -1) and south (side 1) of a row; along z the same for columns
  for (const axis of ['x', 'z']) {
    const [nLine, nCell] = axis === 'x' ? [ROWS, COLS] : [COLS, ROWS];
    const cell = (line, i) => (axis === 'x' ? isOpen(i, line) : isOpen(line, i));
    for (let line = 0; line < nLine; line++) {
      for (const side of [-1, 1]) {
        if (axis === 'x' && (line + side < 0 || line + side >= ROWS)) continue; // The two doors to the outside
        for (let i = 0; i < nCell; i++) {
          const wall = (k) => cell(line, k) && !cell(line + side, k);
          if (!wall(i)) continue;
          let j = i;
          while (wall(j + 1)) j++;
          runs.push({
            axis,
            side, // Which way the solid part lies
            at: line + (side > 0 ? 1 : 0),
            from: i,
            to: j + 1,
            corner0: cell(line + side, i - 1) || (axis === 'z' && i === 0), // Sticks out at this end
            corner1: cell(line + side, j + 1) || (axis === 'z' && j === ROWS - 1),
          });
          i = j;
        }
      }
    }
  }
  return runs;
}

/* A painted board. */
function sign(text, w = 1.7, color = '#e9dfc4', back = '#3b2f22') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = back;
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = color;
  g.lineWidth = 6;
  g.strokeRect(10, 10, 492, 108);
  g.fillStyle = color;
  g.font = 'bold 58px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 66, 460);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.BoxGeometry(w, w / 4, 0.05), new THREE.MeshStandardMaterial({ map, roughness: 0.9 }));
}

/* ------------------------------------------------------------------ the hill */
const HILL = { x0: -45, x1: 33, z0: NORTH, z1: 0 };
const SOUTH_FACE = 9; // Half width of the concrete front

function hillHeight(x, z) {
  const n = KargilGraphics.ridged(x * 0.05 + 3.1, z * 0.05 + 8.4);
  const rise = Math.min(smoothstep(-z, 0, 20), smoothstep(z - NORTH, 0, 16));
  let h = FLOOR + CEILING + 1 + n * 1.3 + rise * (4 + n * 5);
  // Slopes down to the ground in front, except at the two concrete fronts
  h -= smoothstep(z, 0, 6) * 5.6 + smoothstep(NORTH - z, 0, 6) * 5.6;
  h -= (smoothstep(x, 22, 33) + smoothstep(-x, 33, 45)) * 13; // Runs into the flanks
  return h;
}

function buildHill(mat) {
  const step = 1.5;
  const zMin = NORTH - 6, zMax = 6;
  const nx = Math.round((HILL.x1 - HILL.x0) / step), nz = Math.round((zMax - zMin) / step);
  const pos = [], ao = [], index = [];
  const xs = (i) => HILL.x0 + i * step;
  const zs = (j) => zMin + j * step;
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      pos.push(xs(i), hillHeight(xs(i), zs(j)), zs(j));
      ao.push(0.92);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = xs(i + 0.5), z = zs(j + 0.5);
      if (z > 0 && Math.abs(x) < SOUTH_FACE) continue;
      if (z < NORTH && Math.abs(x - EXIT_X) < SOUTH_FACE - 2) continue;
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aAO', new THREE.Float32BufferAttribute(ao, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const hill = new THREE.Mesh(geo, mat);
  hill.castShadow = hill.receiveShadow = true;
  return hill;
}

/* Concrete front around a door. dir: 1 faces south, -1 faces north. */
function front(kit, x, z, half, dir) {
  const top = CEILING + 1.9;
  const side = half - 2.25;
  for (const s of [-1, 1]) {
    kit.add('concrete', box(side, top, 0.5), x + s * (2.25 + side / 2), FLOOR + top / 2, z + dir * 0.2);
    kit.add('concreteDark', box(0.7, top + 0.3, 7), x + s * (half + 0.2), FLOOR + top / 2, z + dir * 3.2); // Wing wall
  }
  kit.add('concrete', box(4.5, top - CEILING, 0.5), x, FLOOR + (top + CEILING) / 2, z + dir * 0.2);
  kit.add('concreteDark', panel(5.6, 0.45, 0.9), x, FLOOR + CEILING + 0.22, z + dir * 0.5);
}

/* ------------------------------------------------------------------ everything together */
export function buildDepot({ world, H, obstacles, rockMat, quality }) {
  const kit = new Kit();
  const solid = (x, z, r, h = CEILING, extra = {}) => obstacles.push({ x, z, r, h, y: FLOOR, blocksLOS: true, material: 'rock', ...extra });

  for (const w of wallRuns()) {
    const f = w.axis === 'x' ? rowZ(w.at) : colX(w.at);
    const edge = w.axis === 'x' ? colX : rowZ;
    const a = edge(w.from), b = edge(w.to);
    const put = (along_, depth, fn) => (w.axis === 'x' ? fn(along_, f + w.side * depth) : fn(f + w.side * depth, along_));
    const len = b - a - (w.corner0 ? 0.012 : 0) - (w.corner1 ? 0.012 : 0);
    const mid = (a + b + (w.corner0 ? 0.012 : 0) - (w.corner1 ? 0.012 : 0)) / 2;
    put(mid, 0.1, (x, z) => {
      const [sx, sz] = w.axis === 'x' ? [len, 0.2] : [0.2, len];
      kit.add('concrete', box(sx, CEILING, sz), x, FLOOR + CEILING / 2, z);
    });
    put(mid, -0.02, (x, z) => {
      const [sx, sz] = w.axis === 'x' ? [len, 0.05] : [0.05, len];
      kit.add('concreteDark', box(sx, 0.5, sz), x, FLOOR + 0.25, z); // Stained foot of the wall
    });
    const from = a + (w.corner0 ? WALL_R : 0), to = b - (w.corner1 ? WALL_R : 0);
    const n = Math.max(1, Math.ceil((to - from) / 1.25));
    for (let k = 0; k <= n; k++) put(from + ((to - from) * k) / n, WALL_R - 0.05, (x, z) => solid(x, z, WALL_R));
    if (w.corner0) put(a + 0.38, 0.38, (x, z) => solid(x, z, 0.38));
    if (w.corner1) put(b - 0.38, 0.38, (x, z) => solid(x, z, 0.38));
  }

  for (const [c, r, w, h] of Object.values(PLAN)) {
    const x = colX(c + w / 2), z = rowZ(r + h / 2);
    kit.add('concreteDark', box(w * CELL, 0.2, h * CELL), x, FLOOR + CEILING + 0.1, z);
    kit.add('concreteDark', box(w * CELL, 0.06, h * CELL), x, FLOOR - 0.005, z);
    obstacles.push({ x, z, halfW: (w * CELL) / 2 + 0.7, halfD: (h * CELL) / 2 + 0.7, yMin: FLOOR + CEILING, yMax: FLOOR + CEILING + 1, isRoof: true, blocksLOS: true, material: 'rock' });
  }

  // Timber frames along the tunnels
  const frame = (x, z, across) => {
    const half = CELL * 1.5 - 0.1;
    for (const s of [-1, 1]) kit.add('log', rod(0.1, CEILING, 8), x + (across === 'x' ? s * half : 0), FLOOR + CEILING / 2, z + (across === 'z' ? s * half : 0));
    kit.add('log', rod(0.11, CELL * 3, 8), x, FLOOR + CEILING - 0.12, z, across === 'x' ? along.x : along.z);
  };
  for (const name of ['entry', 'northDoor', 'eastRun', 'westRun', 'westUp', 'exitOut', 'exitIn']) {
    const [c, r, w, h] = PLAN[name];
    for (let k = 1; k < h; k += 3) frame(colX(c + w / 2), rowZ(r + k), 'x');
  }
  for (const name of ['eastDoor', 'eastTop', 'westDoor', 'westTop', 'exitLink', 'ammoLink']) {
    const [c, r, w, h] = PLAN[name];
    for (let k = 1.5; k < w; k += 3) frame(colX(c + k), rowZ(r + h / 2), 'z');
  }

  /* Red telephone wire: guardroom -> east tunnel -> command room */
  const wire = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0) + 0.06;
    for (const y of [2.32, 2.4, 2.48]) kit.add('red', rod(0.026, len, 6), (x0 + x1) / 2, FLOOR + y, (z0 + z1) / 2, Math.abs(x1 - x0) > Math.abs(z1 - z0) ? along.x : along.z);
  };
  const d = 0.12;
  wire(colX(26) - d, rowZ(28.7), colX(26) - d, rowZ(30) + d);
  wire(colX(26) - d, rowZ(30) + d, colX(31) + d, rowZ(30) + d);
  wire(colX(31) + d, rowZ(30) + d, colX(31) + d, rowZ(13) - d);
  wire(colX(31) + d, rowZ(13) - d, colX(26.2), rowZ(13) - d);
  kit.add('red', rod(0.03, 1.5, 6), colX(26) - d, FLOOR + 1.65, rowZ(28.7)); // Down to the guardroom telephone

  /* Fronts, and rock you cannot walk through beside them */
  front(kit, 0, 0, SOUTH_FACE, 1);
  front(kit, EXIT_X, NORTH, SOUTH_FACE - 2, -1);
  for (const s of [-1, 1]) {
    for (let k = 0; k < 6; k++) solid(s * (2.25 + 1.15 + k * 1.15), -0.75, 1.2, CEILING + 1.5);
    for (let k = 0; k < 4; k++) solid(s * (SOUTH_FACE + 0.2), 1 + k * 1.5, 0.75);
    for (let k = 0; k < 5; k++) solid(EXIT_X + s * (2.25 + 1.15 + k * 1.15), NORTH + 0.75, 1.2, CEILING + 1.5);
    for (let k = 0; k < 4; k++) solid(EXIT_X + s * (SOUTH_FACE - 1.8), NORTH - 1 - k * 1.5, 0.75);
  }
  for (let x = SOUTH_FACE + 2; x < 36; x += 2.4) for (const s of [-1, 1]) solid(s * x, 3.4, 1.7, 3);

  const hillGroup = new THREE.Group(); // Moves as one when it collapses
  hillGroup.add(buildHill(rockMat));
  world.add(hillGroup);

  /* ---- furniture ---- */
  const crate = (x, z, ry = 0, stack = 1) => {
    for (let i = 0; i < stack; i++) {
      const c = createAsset('crate');
      c.position.set(x, FLOOR + i * 0.74, z);
      c.rotation.y = ry + i * 0.14;
      world.add(c);
    }
    solid(x, z, 0.62, 0.8 * stack, { material: 'wood' });
  };
  const shells = (x, z, ry = 0) => { // Pallet of artillery shells
    const g = new Kit();
    g.add('wood', box(1.9, 0.12, 1.1), 0, 0.06, 0);
    for (let i = 0; i < 6; i++) for (let k = 0; k < 3; k++) {
      g.add(k % 2 ? 'olive' : 'gunmetal', rod(0.13, 0.62, 10), -0.75 + i * 0.3, 0.45, -0.34 + k * 0.34);
      g.add('hazard', rod(0.13, 0.26, 10, 0.03), -0.75 + i * 0.3, 0.89, -0.34 + k * 0.34);
    }
    const m = g.build();
    m.position.set(x, FLOOR, z);
    m.rotation.y = ry;
    world.add(m);
    const c = Math.cos(ry) * 0.5, s = Math.sin(ry) * 0.5;
    solid(x - c, z + s, 0.62, 1.05, { material: 'metal' });
    solid(x + c, z - s, 0.62, 1.05, { material: 'metal' });
  };
  const bunk = (x, z, ry = 0) => {
    const g = new Kit();
    for (const sx of [-0.45, 0.45]) for (const sz of [-0.95, 0.95]) g.add('wood', box(0.08, 1.7, 0.08), sx, 0.85, sz);
    for (const y of [0.45, 1.3]) g.add('wood', box(0.95, 0.07, 1.95), 0, y, 0).add('canvas_mail', panel(0.84, 0.13, 1.8, 0.04), 0, y + 0.1, 0);
    const m = g.build();
    m.position.set(x, FLOOR, z);
    m.rotation.y = ry;
    world.add(m);
    const c = Math.cos(ry) * 0.5, s = Math.sin(ry) * 0.5;
    solid(x - s, z - c, 0.55, 1.6, { material: 'wood' });
    solid(x + s, z + c, 0.55, 1.6, { material: 'wood' });
  };
  const table = (x, z, w, dd, top = 'wood') => {
    kit.add(top, box(w, 0.08, dd), x, FLOOR + 0.82, z);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.add('wood', box(0.08, 0.8, 0.08), x + sx * (w / 2 - 0.1), FLOOR + 0.4, z + sz * (dd / 2 - 0.1));
    const n = Math.max(1, Math.round(w / 1.0));
    for (let i = 0; i < n; i++) solid(x + ((i + 0.5) / n - 0.5) * w, z, Math.max(0.5, dd / 2), 0.9, { material: 'wood', blocksLOS: false });
  };
  const drum = (x, z) => {
    kit.add('red', rod(0.3, 0.9, 16), x, FLOOR + 0.45, z);
    kit.add('dark', rod(0.31, 0.04, 16), x, FLOOR + 0.3, z).add('dark', rod(0.31, 0.04, 16), x, FLOOR + 0.62, z);
    solid(x, z, 0.34, 0.95, { material: 'metal' });
  };
  const radio = (x, y, z, ry) => {
    const r = createAsset('radio');
    r.position.set(x, FLOOR + y, z);
    r.rotation.y = ry;
    world.add(r);
  };

  // Guardroom
  table(colX(24.4), rowZ(28.7), 1.7, 0.8);
  radio(colX(24.4), 0.86, rowZ(28.6), Math.PI);
  crate(colX(17.7), rowZ(28.7), 0.2, 2);
  crate(colX(17.8), rowZ(33.3), 0.5);
  crate(colX(25.2), rowZ(33.2), -0.3, 2);
  // Ammunition store: rows of pallets to fight through
  shells(colX(17.2), rowZ(19.2));
  shells(colX(17.4), rowZ(23.8), 0.1);
  shells(colX(20.4), rowZ(20.6), Math.PI / 2);
  shells(colX(23.4), rowZ(22.4), Math.PI / 2);
  shells(colX(25.9), rowZ(19.3), 0.05);
  shells(colX(25.8), rowZ(23.7));
  crate(colX(21.4), rowZ(18.8), 0.3, 2);
  // Barracks
  for (const r of [17.2, 19, 23.2, 24.9]) bunk(colX(2.6), rowZ(r));
  for (const r of [17.2, 24.6]) bunk(colX(10.3), rowZ(r));
  table(colX(6.5), rowZ(20.8), 2.2, 1.0);
  crate(colX(4.6), rowZ(18), 0.4, 2);
  crate(colX(8.6), rowZ(23.4), 0.9, 2);
  crate(colX(14.2), rowZ(10.7), 0.2, 2);
  crate(colX(7.4), rowZ(14.6), 0.6);
  // East tunnel, all but empty
  crate(colX(33.5), rowZ(24), 0.2);
  crate(colX(33.4), rowZ(11), 0.5, 2);
  // Back tunnel
  crate(colX(27.4), rowZ(5.4), 0.1, 2);
  crate(colX(19.6), rowZ(3.6), 0.3);

  // Command room. The spots are used by the chapter.
  table(colX(22.4), rowZ(10.7), 2.6, 1.3);
  kit.add('white', box(1.7, 0.012, 0.95), colX(22.4), FLOOR + 0.87, rowZ(10.7)); // Map sheet
  kit.add('red', box(0.5, 0.014, 0.04), colX(22.3), FLOOR + 0.875, rowZ(10.6), [0, 0.6, 0]);
  table(colX(21), rowZ(13.4), 2.0, 0.8);
  radio(colX(21.2), 0.86, rowZ(13.45), 0);
  kit.add('olive', panel(1.0, 1.7, 0.5), colX(25.9), FLOOR + 0.85, rowZ(8.3)); // Filing cabinet
  for (const y of [0.35, 0.85, 1.35]) kit.add('dark', box(0.3, 0.04, 0.04), colX(25.9), FLOOR + y, rowZ(8.3) + 0.27);
  solid(colX(25.9), rowZ(8.35), 0.55, 1.7, { material: 'metal' });
  for (const [c, r] of [[24.2, 13.6], [24.75, 13.6], [24.5, 13.15]]) drum(colX(c), rowZ(r));
  kit.add('dark', panel(1.9, 1.5, 0.12), colX(18.05), FLOOR + 0.95, rowZ(8.9), [0, Math.PI / 2, 0]); // Shell hoist to the store
  kit.add('hazard', box(0.1, 0.14, 1.9), colX(18.05) + 0.05, FLOOR + 1.78, rowZ(8.9));

  // Things on the ceiling: lamps
  const lamps = [];
  const lamp = (c, r) => {
    const x = colX(c), z = rowZ(r);
    kit.add('dark', rod(0.012, 0.3, 5), x, FLOOR + CEILING - 0.15, z);
    kit.add('dark', rod(0.19, 0.09, 14, 0.06), x, FLOOR + CEILING - 0.32, z);
    kit.add('lamp', new THREE.SphereGeometry(0.075, 12, 8), x, FLOOR + CEILING - 0.38, z);
    lamps.push(new THREE.Vector3(x, FLOOR + CEILING - 0.5, z));
  };
  for (const [c, r] of [[21.5, 36], [19.5, 31], [23.5, 30], [21.5, 26], [18, 21.5], [23, 20], [26.5, 21.5], [12.5, 21.5], [4.5, 19], [8.5, 23], [6.5, 29], [11, 31.5], [6.5, 12.5], [13, 11.5], [20, 11.5], [24.5, 11.5], [32.5, 11.5], [32.5, 19], [32.5, 27], [28.5, 31.5], [21, 4.5], [26.5, 3.2]]) lamp(c, r);

  const group = kit.build();
  world.add(group);

  // Signs
  const board = (text, x, z, ry, y = 2.62) => {
    const s = sign(text);
    s.position.set(x, FLOOR + y, z);
    s.rotation.y = ry;
    world.add(s);
  };
  board('BARRACKS', colX(17) + 0.16, rowZ(29.4), Math.PI / 2, 2.0);
  board('AMMUNITION', colX(18.7), rowZ(28) + 0.16, 0, 2.0);
  board('GENERATOR', colX(26) - 0.16, rowZ(33.3) - 0.1, -Math.PI / 2, 2.0);
  board('DEPOT 9', 0, 0.75, 0, CEILING + 1.05);

  // Steel doors: [closed when visible]
  const door = (x, z) => {
    const k = new Kit();
    k.add('gunmetal', panel(4.45, CEILING - 0.06, 0.14), 0, CEILING / 2, 0);
    for (const s of [-1.1, 0, 1.1]) k.add('dark', box(0.12, CEILING - 0.3, 0.2), s, CEILING / 2, 0);
    k.add('hazard', box(4.3, 0.18, 0.18), 0, 1.25, 0);
    const m = k.build();
    m.position.set(x, FLOOR, z);
    world.add(m);
    return m;
  };
  const frontDoor = door(0, rowZ(37));
  frontDoor.visible = false;
  const hatch = door(colX(20.5), rowZ(7.3));

  /* ---- the yard outside ---- */
  const yard = (kind, x, z, ry, r, h, args = []) => {
    world.add(placeOnTerrain(createAsset(kind, ...args), H, x, z, ry));
    if (r) solid(x, z, r, h, { y: H(x, z), material: kind === 'truck' ? 'metal' : 'dirt' });
  };
  yard('tent', -13, 19, 0.5, 1.9, 2.4);
  yard('tent', -17, 11.5, 0.9, 1.9, 2.4);
  yard('stove', -8.6, 14.5, 0, 0.5, 0.5);
  for (const [x, z] of [[-8.6, 15.7], [-7.5, 14.1]]) yard('crate', x + 2.2, z + 2.4, x, 0.6, 0.8);
  // Stores under tarpaulins. No truck gets up here: men and mules have carried all of it
  for (const [x, z, ry] of [[12, 15, 2.7], [17, 9, 2.4]]) {
    const stack = new Kit();
    stack.add('wood', box(2.3, 0.14, 4.7), 0, 0.07, 0);
    stack.add('canvas_mail', panel(2.2, 1.45, 4.5, 0.16), 0, 0.86, 0).add('canvas_ammo', panel(1.5, 0.42, 2.7, 0.14), 0.1, 1.76, -0.5);
    for (const along_ of [-1.5, 0, 1.5]) stack.pair('dark', rod(0.014, 1.5, 5), 1.13, 0.82, along_).add('dark', rod(0.014, 2.2, 5), 0, 1.6, along_, along.x);
    world.add(placeOnTerrain(stack.build(), H, x, z, ry));
    for (const k of [-1.7, 0, 1.7]) solid(x + Math.sin(ry) * k, z + Math.cos(ry) * k, 1.25, 1.8, { material: 'dirt' });
  }
  for (const [x, z, ry] of [[-4.6, 26.6, 0], [4.6, 26.6, 0]]) {
    world.add(placeOnTerrain(createAsset('sandbagWall', 6, 4), H, x, z, ry));
    for (const k of [-1.2, 0, 1.2]) solid(x + k, z, 0.62, 1.05, { material: 'dirt' });
  }

  const fence = new Kit();
  for (let x = -33; x <= 33; x += 3) {
    if (Math.abs(x) < 3) continue;
    fence.add('log', rod(0.05, 1.7, 7), x, FLOOR + 0.85, 28);
    const next = x + 3;
    if (next > 33 || Math.abs(next) < 3) continue;
    for (const up of [0.45, 0.9, 1.4]) fence.add('galvanised', rod(0.012, 3.02, 4), x + 1.5, FLOOR + up, 28, along.x);
  }
  fence.add('log', rod(0.07, 2.2, 8), -3.1, FLOOR + 1.1, 28).add('log', rod(0.07, 2.2, 8), 3.1, FLOOR + 1.1, 28);
  world.add(fence.build());
  const bar = new Kit();
  bar.add('log', rod(0.05, 6.1, 9), 3.05, 0, 0, along.x);
  const barrier = bar.build();
  barrier.position.set(-3.1, FLOOR + 1.05, 28);
  world.add(barrier);

  // Two shaded lamps, at the gate and near the door. Since the air strikes nothing here shines upwards
  const posts = new Kit();
  for (const [x, z] of [[-3.6, 25], [6.5, 6]]) {
    posts.add('log', rod(0.06, 2.6, 8), x, FLOOR + 1.3, z);
    posts.add('dark', rod(0.2, 0.16, 14, 0.07), x, FLOOR + 2.62, z);
    posts.add('lamp', new THREE.SphereGeometry(0.07, 12, 8), x, FLOOR + 2.53, z);
    lamps.push(new THREE.Vector3(x, FLOOR + 2.35, z));
  }
  world.add(posts.build());

  /* A few real lights that move to the lamps nearest the player. power: weaker for the shaded ones outside */
  const lights = Array.from({ length: quality === 'low' ? 2 : 4 }, () => {
    const l = new THREE.PointLight(0xffc27a, 0, 15, 1.5);
    world.add(l);
    return l;
  });
  let flicker = 0;
  const updateLights = (dt, pos, power = 1) => {
    flicker += dt;
    const near = lamps.map((p) => [p, p.distanceToSquared(pos)]).sort((a, b) => a[1] - b[1]);
    lights.forEach((l, i) => {
      const p = near[i]?.[0];
      if (!p) return;
      if (l.position.distanceToSquared(p) > 0.01) {
        l.position.copy(p);
        l.intensity = 0; // Fades in, so a change of lamp is not a jump
      }
      const goal = 26 * power * (0.94 + Math.sin(flicker * 11 + p.x) * 0.04);
      l.intensity += (goal - l.intensity) * Math.min(1, dt * 7);
    });
  };

  return { group, hillGroup, frontDoor, hatch, barrier, lamps, updateLights };
}
