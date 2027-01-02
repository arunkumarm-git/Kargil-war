/* Chapter 1 v2: The Shepherd's Warning (May 1999)
   Based on what Tashi Namgyal saw above Garkhon, Batalik, on 3 May 1999 (men breaking stones and
   clearing snow) and on the first patrols, which expected a handful of men and met dug-in soldiers.
   The squad and the shepherd in the game are invented. Thapa and Arjun are the two scouts who go
   ahead; Rao, Imran and the rest hold the outpost and the bridge behind them.

   5-Act Real-Scale Mission (340m x 510m mountain map):
   Act I   — Opening Cutscene: Shepherd with yak & goats arrives at valley outpost (zero enemies visible!)
   Act II  — Battalion HQ Radio Order Cutscene + Interactive Outpost Prep ([E] Radio/Map & Ammo/Binos)
   Act III — Long Switchback Ascent with Altitude Stamina & 2 Inspectable Clues (north-only tracks & ration tin)
   Act IV  — High Recon Spur: Long-range Binoculars [B] across 58m gorge to locate 4 hidden positions
   Act V   — Plunging Fire Ambush, the Sheepfold interactive movie (ch01-sheepfold.js), Shells
             bring down the Jubbar bridge, Thapa is swept away and pulled out of the river
             (features/river-rescue.js), Friendly Covering Fire & Ending with a Cheetah over the ridge */
import { THREE } from '../core/three-global.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, createYakAsset, createGoatAsset, placeOnTerrain } from '../core/model-loader.js';
import {
  createPrayerCairn,
  createClueMarker,
} from '../core/characters.js';
import { SpottingFeature } from '../features/spotting.js';
import { AltitudeStamina } from '../features/altitude.js';
import { CarryFeature } from '../features/carry.js';
import { BriefingMap } from '../features/briefing-map.js';
import { NotebookCard } from '../features/notebook-card.js';
import { RiverRescue } from '../features/river-rescue.js';
import { AirSupport } from '../features/air-support.js';
import { flicker } from '../core/flashes.js';
import { buildSheepfold, foldMask, playSheepfoldScene } from './ch01-sheepfold.js';

function trailCenterX(z) {
  if (z > 211 || z < -26) return 0;
  return Math.sin(((z - 211) / 121) * Math.PI * 2) * 10.5;
}

/* The Jubbar, in spring flood. It runs towards +X, under the bridge and on to the rapids. */
const RIVER = { level: 3.0, half: 6.8, depth: 2.6, current: 1.1, rapidsX: 38 };
const RIVER_BEND = 0.06;
const THAPA_ON_SPUR = { x: 2.4, z: -16.5 }; // Where he waits while Arjun searches the ridge
const BRIDGE_X = trailCenterX(189);
const BRIDGE_GAP = 4.4; // Half the length of deck the shell brings down
const riverZ = (x) => 189 + Math.sin((x - BRIDGE_X) * RIVER_BEND) * 2.2;
const riverDistance = (x, z) => Math.abs(z - riverZ(x));

/* What PlayerController, NavGrid and RiverRescue need to know about the river. */
function createRiverWater(ballistics) {
  return {
    level: RIVER.level,
    half: RIVER.half,
    centerZ: riverZ,
    levelAt: (x, z) => (riverDistance(x, z) < RIVER.half + 2 ? RIVER.level : -Infinity),
    flowAt(x, z, out) {
      const d = Math.min(1, riverDistance(x, z) / RIVER.half);
      const bend = 2.2 * RIVER_BEND * Math.cos((x - BRIDGE_X) * RIVER_BEND);
      out.x = RIVER.current * (1 - d * d * 0.65); // Slower along the banks
      out.z = out.x * bend;
      return out;
    },
    onSplash: (x, y, z, size) => ballistics.splash(x, y, z, size),
  };
}

function createRiverMesh() {
  const geo = new THREE.PlaneGeometry(330, (RIVER.half + 1) * 2, 110, 6).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), RIVER.level, p.getZ(i) + riverZ(p.getX(i)));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  // The ripple pattern travels against flowDir
  return KargilGraphics.glacialWater(geo, { flowDir: new THREE.Vector2(-1, 0), speed: RIVER.current * 0.69 });
}

function createRealScaleHeightFn() {
  return (x, z, ridged) => {
    // 1. Base elevation profile (valley outpost -> stream ravine -> long lower valley -> switchback climb
    //    -> recon spur -> deep gorge -> fortified heights)
    let base = 2.0;
    if (z >= 217) {
      base = 2.0;
    } else if (z >= 62) {
      // The lower valley crosses a rise that hides the outpost from the slopes above
      const rise = (at) => 8.0 + Math.pow(Math.sin(((at - 62) / 121) * Math.PI), 2) * 6.0;
      if (z >= 196) base = 2.0 + ((217 - z) / 21) * 1.9; // Low home bank of the Jubbar
      else if (z >= 166) base = 3.9 + ((196 - z) / 30) * (rise(166) - 3.9);
      else base = rise(z);
    } else if (z >= -10) {
      const t = (62 - z) / 72;
      base = 8.0 + Math.pow(t, 1.08) * 23.0;
    } else if (z >= -26) {
      base = 31.2; // High Recon Spur plateau
    } else if (z >= -78) {
      // Dramatic 52m mountain gorge separating Arjun from the enemy heights!
      const s = (-26 - z) / 52;
      base = 31.2 - Math.sin(s * Math.PI) * 15.5 + s * 11.5;
    } else if (z >= -126) {
      const r = (-78 - z) / 48;
      base = 42.7 + r * 14.5;
    } else {
      const back = (-126 - z) / 44;
      base = 57.2 + Math.pow(back, 1.2) * 26.0;
    }

    // 2. Flatten walkable trail & overlook & outpost terrace
    const tx = trailCenterX(z);
    const onTrail = z > -26 && z < 251 ? Math.exp(-Math.pow(x - tx, 2) / 140) : 0;
    const onOutpost = z > 217 && z < 253 ? Math.exp(-(x * x) / 360) : 0;
    const onRidge = z < -78 && z > -120 ? Math.exp(-(x * x) / 1800) : 0;

    // 3. Natural valley walls framing the climb & high flank ledges
    const sideStart = z > 216 ? 26 : z < -70 ? 48 : 34;
    const fold = foldMask(x, z); // Open slope for the sheepfold, cut into the western wall
    const sideWalls = Math.pow(Math.max(0, Math.abs(x) - sideStart) / 42, 2) * 26 * (1 - fold);
    const backWall = z > 253 ? Math.min(46, Math.pow((z - 253) / 24, 2) * 18) : 0;

    // 4. Visual blind shoulder obscuring the heights from the lower outpost
    const blindShoulder = Math.exp(-Math.pow((z - 32) / 14, 2)) * Math.exp(-Math.pow((x - 16) / 18, 2)) * 8.5;

    const toRiver = riverDistance(x, z);
    const onBank = 1 - THREE.MathUtils.smoothstep(toRiver, 10, 22);
    const crags =
      (ridged(x * 0.028 + 4.1, z * 0.028 + 9.2) - 0.34) *
      (7.5 * (1 - Math.max(onTrail * 0.85, onOutpost * 0.92, onRidge * 0.6, fold * 0.93, onBank)));

    const land = Math.max(0, base + sideWalls + backWall + blindShoulder + crags);
    // The river has cut its bed through everything, valley walls included
    const channel = toRiver < RIVER.half
      ? RIVER.level - RIVER.depth * THREE.MathUtils.smoothstep(RIVER.half - toRiver, 0, RIVER.half * 0.7)
      : RIVER.level + (toRiver - RIVER.half) * 0.75;
    return Math.min(land, channel);
  };
}

function getBridgeSpec(H) {
  const bx = trailCenterX(189);
  const zNorth = 180.0;
  const zSouth = 198.0;
  const halfW = 2.4;
  const yNorth = H(bx, zNorth);
  const ySouth = H(bx, zSouth);
  const deckY = Math.max(yNorth, ySouth) + 0.55;
  return { bx, zNorth, zSouth, halfW, yNorth, ySouth, deckY, broken: false };
}

function makeWalkableHeight(rawH, b) {
  return (x, z) => {
    const terrainY = rawH(x, z);
    if (b.broken && Math.abs(z - 189) < BRIDGE_GAP) return terrainY;
    if (Math.abs(x - b.bx) <= b.halfW && z >= b.zNorth && z <= b.zSouth) {
      // Smoothly ramp onto both banks so player walks ON TOP of the planks!
      const rampLen = 3.2;
      let y = b.deckY;
      if (z < b.zNorth + rampLen) {
        const u = Math.max(0, (z - b.zNorth) / rampLen);
        y = b.yNorth + (b.deckY - b.yNorth) * u;
      } else if (z > b.zSouth - rampLen) {
        const u = Math.max(0, (b.zSouth - z) / rampLen);
        y = b.ySouth + (b.deckY - b.ySouth) * u;
      }
      return Math.max(terrainY, y);
    }
    return terrainY;
  };
}

const timberFlow = { x: 0, z: 0 };

function addBridge(world, rawH, b) {
  const g = new THREE.Group();
  const woodTex = KargilGraphics.woodTextures();
  const plankMat = new THREE.MeshStandardMaterial({ color: 0x6b4d2e, map: woodTex.map, normalMap: woodTex.normalMap, roughness: 0.94 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3b2b1a, normalMap: woodTex.normalMap, roughness: 0.95 });
  const walkable = makeWalkableHeight(rawH, b);

  // Merged into 1 draw call each: planks, and pilings + handrails. The middle span is kept
  // apart from the two ends, because a shell brings it down.
  const span = new THREE.Group();
  g.add(span);
  const inSpan = (z) => Math.abs(z - 189) < BRIDGE_GAP;
  const addBatch = (parent, geos, mat) => {
    const batch = new THREE.Mesh(mergeGeometries(geos.map((e) => e.geo)), mat);
    batch.castShadow = batch.receiveShadow = true;
    geos.forEach((e) => e.geo.dispose());
    parent.add(batch);
  };
  const plankGeos = [];
  for (let z = b.zNorth; z <= b.zSouth; z += 0.95) {
    const y = walkable(b.bx, z);
    const pg = new THREE.BoxGeometry(b.halfW * 2.0, 0.22, 0.88);
    pg.translate(b.bx, y - 0.11, z);
    plankGeos.push({ geo: pg, z });
  }
  addBatch(g, plankGeos.filter((e) => !inSpan(e.z)), plankMat);
  addBatch(span, plankGeos.filter((e) => inSpan(e.z)), plankMat);

  const postGeos = [];
  [-b.halfW + 0.16, b.halfW - 0.16].forEach((ox) => {
    for (let z = b.zNorth; z <= b.zSouth; z += 3.6) {
      const topY = walkable(b.bx, z);
      const bedY = rawH(b.bx + ox, z) - 0.8;
      const pileH = Math.max(1.2, topY + 1.08 - bedY);
      const pg = new THREE.BoxGeometry(0.18, pileH, 0.18);
      pg.translate(b.bx + ox, bedY + pileH * 0.5, z);
      postGeos.push({ geo: pg, z });
    }
    for (let z = b.zNorth; z < b.zSouth; z += 3.6) {
      const z2 = Math.min(b.zSouth, z + 3.6);
      const y1 = walkable(b.bx, z) + 1.02;
      const y2 = walkable(b.bx, z2) + 1.02;
      const segLen = Math.hypot(z2 - z, y2 - y1);
      const rg = new THREE.BoxGeometry(0.13, 0.12, segLen);
      rg.rotateX(Math.atan2(y1 - y2, z2 - z));
      rg.translate(b.bx + ox, (y1 + y2) * 0.5, (z + z2) * 0.5);
      postGeos.push({ geo: rg, z: (z + z2) * 0.5 });
    }
  });
  addBatch(g, postGeos.filter((e) => !inSpan(e.z)), postMat);
  addBatch(span, postGeos.filter((e) => inSpan(e.z)), postMat);

  // Timbers blown off the bridge: they fall, then go down the river
  const timberGeo = new THREE.BoxGeometry(2.6, 0.16, 0.5);
  const timbers = Array.from({ length: 12 }, () => {
    const mesh = new THREE.Mesh(timberGeo, plankMat);
    mesh.castShadow = true;
    mesh.visible = false;
    g.add(mesh);
    return { mesh, v: new THREE.Vector3(), spin: new THREE.Vector3(), afloat: false };
  });

  // Batch all 20 wind-reactive Himalayan prayer flags into 1 InstancedMesh (down from 20 meshes + 20 materials!)
  const flagColors = [0x3b6ea5, 0xd8d3c8, 0xb83c32, 0x457d50, 0xd8a832].map((h) => new THREE.Color(h));
  const flagEntries = [];
  const ropeMat = new THREE.LineBasicMaterial({ color: 0x3a2f22 });
  const fGeo = new THREE.PlaneGeometry(0.28, 0.34, 1, 2);
  fGeo.translate(0, -0.17, 0);
  const fMat = new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide });
  const flagIM = new THREE.InstancedMesh(fGeo, fMat, 24);
  const fDummy = new THREE.Object3D();
  let fIdx = 0;

  [-b.halfW + 0.16, b.halfW - 0.16].forEach((ox, sideIdx) => {
    const startZ = b.zNorth + 0.4;
    const endZ = b.zSouth - 0.4;
    const count = 11;
    const pts = [];
    for (let i = 0; i <= count; i++) {
      const u = i / count;
      const z = startZ + (endZ - startZ) * u;
      const sag = Math.sin(u * Math.PI) * 0.28;
      pts.push(new THREE.Vector3(b.bx + ox, walkable(b.bx, z) + 1.48 - sag, z));
    }
    span.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ropeMat));
    for (let i = 1; i < count; i++) {
      const p = pts[i];
      flagEntries.push({ idx: fIdx, px: p.x, py: p.y, pz: p.z, phase: i * 0.7 + sideIdx * 1.4 });
      fDummy.position.copy(p);
      fDummy.rotation.set(0, Math.PI * 0.5, 0.4);
      fDummy.updateMatrix();
      flagIM.setMatrixAt(fIdx, fDummy.matrix);
      flagIM.setColorAt(fIdx, flagColors[(i + sideIdx * 2) % flagColors.length]);
      fIdx++;
    }
  });
  flagIM.count = fIdx;
  if (flagIM.instanceColor) flagIM.instanceColor.needsUpdate = true;
  flagIM.computeBoundingSphere();
  span.add(flagIM);

  world.add(g);
  return {
    group: g,
    /* debris: false when a checkpoint is restored after the fact. */
    collapse(debris = true) {
      if (b.broken) return;
      b.broken = true;
      span.visible = false;
      if (!debris) return;
      for (const p of timbers) {
        p.mesh.visible = true;
        p.afloat = false;
        p.mesh.position.set(b.bx + (Math.random() - 0.5) * 4, b.deckY + Math.random() * 0.5, 189 + (Math.random() - 0.5) * 8);
        p.mesh.scale.set(0.5 + Math.random() * 0.6, 1, 0.6 + Math.random() * 0.8);
        p.mesh.rotation.set(Math.random() * 3, Math.random() * 6, Math.random() * 3);
        p.v.set((Math.random() - 0.4) * 7, 4 + Math.random() * 7, (Math.random() - 0.5) * 5);
        p.spin.set(Math.random() * 8 - 4, Math.random() * 6 - 3, Math.random() * 8 - 4);
      }
    },
    repair() {
      b.broken = false;
      span.visible = true;
      for (const p of timbers) p.mesh.visible = false;
    },
    updateTimbers(dt, t, water) {
      for (const [i, p] of timbers.entries()) {
        if (!p.mesh.visible) continue;
        const m = p.mesh;
        if (!p.afloat) {
          p.v.y -= 14 * dt;
          m.position.addScaledVector(p.v, dt);
          m.rotation.x += p.spin.x * dt;
          m.rotation.y += p.spin.y * dt;
          m.rotation.z += p.spin.z * dt;
          const floor = Math.max(water.levelAt(m.position.x, m.position.z), rawH(m.position.x, m.position.z));
          if (m.position.y > floor) continue;
          if (floor > water.level + 0.05) { // Came down on the bank
            m.position.y = floor + 0.08;
            m.rotation.set(0, m.rotation.y, 0);
            p.v.set(0, 0, 0);
            p.spin.set(0, 0, 0);
            continue;
          }
          p.afloat = true;
          water.onSplash(m.position.x, water.level, m.position.z, 0.6);
        }
        const flow = water.flowAt(m.position.x, m.position.z, timberFlow);
        m.position.x += flow.x * dt;
        m.position.z += (flow.z + (riverZ(m.position.x) - m.position.z) * 0.05) * dt;
        m.position.y = water.level + Math.sin(t * 1.7 + i) * 0.05;
        m.rotation.x = Math.sin(t * 1.3 + i * 2) * 0.08;
        m.rotation.z = Math.cos(t * 1.1 + i) * 0.08;
        m.rotation.y += Math.sin(i * 3.1) * 0.35 * dt;
        if (m.position.x > 70) m.visible = false;
      }
    },
    update(t, gust = 0.5) {
      if (!span.visible) return;
      for (const fe of flagEntries) {
        const amp = 0.32 + gust * 0.72;
        fDummy.position.set(fe.px, fe.py, fe.pz);
        fDummy.rotation.set(0, Math.PI * 0.5 + Math.cos(t * 3.8 + fe.phase) * 0.16 * gust, amp + Math.sin(t * (5.2 + gust * 6.5) + fe.phase) * (0.18 + gust * 0.22));
        fDummy.updateMatrix();
        flagIM.setMatrixAt(fe.idx, fDummy.matrix);
      }
      flagIM.instanceMatrix.needsUpdate = true;
    },
  };
}

/* Boulders and white water at the end of the swim. */
function addRapids(world, rawH, rockMat) {
  const foamMat = new THREE.SpriteMaterial({ map: KargilGraphics.softSmokeTexture(), color: 0xe8f1f5, transparent: true, opacity: 0.5, depthWrite: false });
  for (let i = 0; i < 9; i++) {
    const x = RIVER.rapidsX + 3 + (i % 5) * 2.6 + Math.random();
    const z = riverZ(x) + (i / 8 - 0.5) * RIVER.half * 1.7;
    const r = 0.9 + Math.random() * 0.7;
    const rock = KargilGraphics.boulder(r, rockMat);
    rock.position.set(x, Math.max(rawH(x, z), RIVER.level - r * 0.5), z);
    rock.rotation.y = i * 1.9;
    world.add(rock);
    for (const dx of [-r, -r * 0.3]) {
      const foam = new THREE.Sprite(foamMat);
      foam.position.set(x + dx, RIVER.level + 0.15, z + (Math.random() - 0.5) * r);
      foam.scale.set(r * 2.4, r * 0.9, 1);
      foam.renderOrder = 3;
      world.add(foam);
    }
  }
}

function createBreathPool(world) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx2d = c.getContext('2d');
  const grad = ctx2d.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(235,244,252,0.55)');
  grad.addColorStop(0.55, 'rgba(218,232,244,0.2)');
  grad.addColorStop(1, 'rgba(218,232,244,0)');
  ctx2d.fillStyle = grad;
  ctx2d.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  const puffs = [];
  for (let i = 0; i < 12; i++) {
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false });
    const sp = new THREE.Sprite(mat);
    sp.visible = false;
    world.add(sp);
    puffs.push({ sp, age: 0, life: 1.2, vx: 0, vy: 0, vz: 0 });
  }
  let cursor = 0;
  return {
    spawn(pos, windX = 0.35, windZ = 0.15) {
      const p = puffs[cursor++ % puffs.length];
      p.age = 0;
      p.life = 1.05 + Math.random() * 0.45;
      p.vx = windX + (Math.random() - 0.5) * 0.12;
      p.vy = 0.28 + Math.random() * 0.1;
      p.vz = windZ + (Math.random() - 0.5) * 0.12;
      p.sp.position.copy(pos);
      p.sp.scale.setScalar(0.18);
      p.sp.material.opacity = 0.48;
      p.sp.visible = true;
    },
    update(dt) {
      for (const p of puffs) {
        if (!p.sp.visible) continue;
        p.age += dt;
        if (p.age >= p.life) {
          p.sp.visible = false;
          continue;
        }
        const u = p.age / p.life;
        p.sp.position.x += p.vx * dt;
        p.sp.position.y += p.vy * dt;
        p.sp.position.z += p.vz * dt;
        p.sp.scale.setScalar(0.18 + u * 0.55);
        p.sp.material.opacity = 0.48 * (1 - u) * (1 - u * 0.4);
      }
    },
    dispose() {
      for (const p of puffs) {
        world.remove(p.sp);
        p.sp.material.dispose();
      }
      tex.dispose();
    },
  };
}

const BOUNDS = { minX: -66, maxX: 40, minZ: -120, maxZ: 249 }; // Where the player can go
const nearStream = (x, z) => riverDistance(x, z) < 16;

const ARJUN = 'Sepoy Arjun Singh';
const THAPA = 'Havildar Thapa';

/* What they talk about on the way up: [speaker, line, seconds]. Each part starts once, when Arjun passes z. */
const WALK = [
  { z: 222.5, lines: [
    ['Imran (Radio)', 'Radio check. If you need anything, say my name. I am always listening.', 4],
    [ARJUN, 'Why do you need the name of my village, ustad?', 3],
    [THAPA, 'So that I know where to send the letter. Let us keep that page empty.', 4.4],
  ] },
  { z: 196, lines: [
    [THAPA, 'Remember this bridge. It is the only way over the Jubbar.', 3.6],
    [ARJUN, 'And if it goes, ustad?', 2.2],
    [THAPA, 'Then you swim. I never learned.', 2.8],
  ] },
  { z: 130, lines: [
    [ARJUN, 'My sister is getting married on the twenty-first of July, ustad. I have asked for leave.', 4.6],
    [THAPA, 'July is a long way off. Do this properly and I will put you on the bus myself.', 4.4],
  ] },
  { z: 64, lines: [[THAPA, 'Pace your breathing up the switchbacks. Keep eyes on the snow.', 4.2]] },
];

/* Said as each position is found, whichever comes first. The fourth starts the retreat. */
const FOUND = [
  [ARJUN, 'There. A stone wall, and men behind it.', 3],
  [THAPA, 'A second one. That is more than a few men with rifles. Keep looking.', 4],
  [ARJUN, 'Another. Ustad, how many are there?', 3],
];

export default {
  id: 'ch01-shepherds-warning',
  label: 'CH 1',
  title: "The Shepherd's Warning",
  date: '3 May 1999',
  atmosphere: 'dawn',
  fogDensityOverride: 0.0038,
  windLevel: 0.085,
  windFreq: 420,
  allowEnemyFire: false,
  endingLine: 'Havildar Thapa: "Those bunkers were not built in a day."',
  historicalNote:
    'What really happened: on 3 May 1999 Tashi Namgyal, a shepherd from Garkhon in the Batalik sector, was looking for a lost yak when he saw men breaking stones and clearing snow on the heights. He told the soldiers of 3 Punjab. Both armies used to leave their highest posts empty in winter, and about 130 of them had been occupied. The first patrols expected a handful of men. Captain Saurabh Kalia and five men of 4 Jat were captured on patrol near Kaksar in the middle of May. Their bodies were returned on 9 June. Invented for the game: Arjun and his squad, the shepherd shown here, the bridge and the fight on the way down.',

  surfaceAt(x, z) {
    const b = this._bridge;
    const deck = Math.abs(x - b.bx) <= b.halfW && z >= b.zNorth && z <= b.zSouth && !(b.broken && Math.abs(z - 189) < BRIDGE_GAP);
    if (deck) return 'wood';
    return this._water.levelAt(x, z) > this._H(x, z) + 0.1 ? 'water' : null;
  },

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, cutscene, featureHud, camera, input, audio } = ctx;
    this._lastCtx = ctx;
    const water = createRiverWater(ctx.ballistics);
    this._water = water;

    const segs = quality === 'low' ? 112 : quality === 'high' ? 184 : 148;
    const land = KargilGraphics.terrain(340, 62, segs, {
      snowLine: 15.5,
      erosionSteps: quality === 'low' ? 6 : 14,
      heightFn: createRealScaleHeightFn(),
      extraRowsZ: 2, // The valley and outpost run on to the south
      usePbr: quality !== 'low',
      crags: { ...BOUNDS, quiet: nearStream },
    });
    world.add(land);
    const rawH = land.userData.heightAt;
    water.bedAt = rawH; // Swimmers pass under the bridge deck
    const bridgeSpec = getBridgeSpec(rawH);
    const H = makeWalkableHeight(rawH, bridgeSpec);
    this._bridge = bridgeSpec;
    this._H = H;
    this.air = new AirSupport(world, audio, ctx.combat, rawH);
    this._cheetah = this.air.add('cheetah');

    atmosphere.apply('dawn', {
      heightAt: rawH,
      quality,
      fogDensityOverride: this.fogDensityOverride,
      fogBaseY: 2.0,
    });

    const obstacles = [];
    const addObstacle = (x, z, r, h = 2.0, blocksLOS = true, material = 'rock', mesh = null) => {
      obstacles.push({ x, z, r, h, y: H(x, z), blocksLOS, material, mesh });
    };

    // Foliage kept down in the lower valley & ravine (barren rocky heights above snowline!)
    const excludeTrail = (x, z) =>
      Math.abs(x - trailCenterX(z)) < 8.5 || z < 26 || (z > 219 && Math.abs(x) < 18) || riverDistance(x, z) < 8.5;
    const inStream = (x, z) => riverDistance(x, z) < 7.5;
    const grassCount = quality === 'low' ? 450 : quality === 'medium' ? 1200 : 2100;
    const treeCount = quality === 'low' ? 18 : quality === 'medium' ? 38 : 56;
    const screeCount = quality === 'low' ? 160 : 480;
    const cragCount = quality === 'low' ? 14 : 50;
    const cragMat = KargilGraphics.rockMaterial(15.5, quality !== 'low');
    // These scatter around their own origin: once for the climb, once for the valley south of it
    for (const [z0, share] of [[0, 0.5], [165, 0.75]]) {
      const h = (x, z) => rawH(x, z + z0);
      const from = (skip) => (x, z) => skip(x, z + z0);
      const patches = [
        KargilGraphics.grass(h, Math.round(grassCount * share), 180, 14, from(excludeTrail)),
        KargilGraphics.junipers(h, Math.round(treeCount * share), 195, 13, from((x, z) => excludeTrail(x, z) || foldMask(x, z) > 0.1)),
        KargilGraphics.screeRocks(h, Math.round(screeCount * (z0 ? 0.6 : 1)), z0 ? 180 : 240, from(inStream)),
        KargilGraphics.crags(h, {
          inner: { ...BOUNDS, minZ: BOUNDS.minZ - z0, maxZ: BOUNDS.maxZ - z0 },
          area: 340, n: Math.round(cragCount * (z0 ? 0.6 : 1)), mat: cragMat, exclude: from(nearStream),
        }),
      ];
      for (const p of patches) {
        p.position.z = z0;
        world.add(p);
      }
    }
    const peaks = KargilGraphics.horizonPeaks(360, 165);
    peaks.position.z = 60;
    world.add(peaks);
    world.add(createRiverMesh());
    addRapids(world, rawH, cragMat);

    // === ACT I & II: VALLEY OUTPOST (z ~ +229..+243, zero sightline to enemy!) ===
    const truck = placeOnTerrain(createAsset('truck'), H, 10.5, 239, -2.05);
    world.add(truck);
    addObstacle(10.5, 239, 2.4, 2.4, true, 'metal');

    world.add(placeOnTerrain(createAsset('tent'), H, -9.8, 238.5, 0.95));
    addObstacle(-9.8, 238.5, 2.0, 2.1, true, 'dirt');

    // Warm flickering outpost campfire/brazier
    const fireX = -5.8;
    const fireZ = 236.6;
    const fireY = H(fireX, fireZ);
    const brazier = placeOnTerrain(createAsset('bonfire'), H, fireX, fireZ, 0);
    world.add(brazier);
    // Promoted Survival Pack storytelling props around the valley outpost camp!
    const safeProp = (kind, x, z, ry = 0, scaleH = undefined) => {
      try {
        world.add(placeOnTerrain(createAsset(kind, scaleH), H, x, z, ry));
      } catch {}
    };
    safeProp('wood_log', fireX + 1.05, fireZ + 0.55, 0.7, 0.28);
    safeProp('pot', fireX + 0.45, fireZ - 0.15, 0.3, 0.26);
    safeProp('gas_can', 8.2, 237.8, -0.5, 0.48);
    safeProp('backpack', -8.1, 237.0, 1.2, 0.52);
    safeProp('canteen', -4.0, 235.6, 0.4, 0.26);
    const ember = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: KargilGraphics.starFlareTexture(),
        color: 0xff8c2b,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ember.position.set(fireX, fireY + 0.48, fireZ);
    ember.scale.setScalar(1.3);
    world.add(ember);
    const fireLight = new THREE.PointLight(0xff8e36, 5.5, 14);
    fireLight.position.set(fireX, fireY + 0.75, fireZ);
    world.add(fireLight);
    this._fireLight = fireLight;
    this._ember = ember;
    combat.addSmokeWisp(new THREE.Vector3(fireX, fireY + 0.55, fireZ));

    // Outpost perimeter sandbag wall (where Rao & Imran fire covering bursts in Act V!)
    world.add(placeOnTerrain(createAsset('sandbagWall', 8, 3), H, -3.5, 225.5, 0.08));
    addObstacle(-3.5, 225.5, 2.2, 1.0, true, 'dirt');
    world.add(placeOnTerrain(createAsset('sandbagWall', 7, 3), H, 4.8, 225.2, -0.1));
    addObstacle(4.8, 225.2, 1.9, 1.0, true, 'dirt');

    // Field Radio & Briefing Table (interactive prep prop #1)
    const radioTable = placeOnTerrain(createAsset('crate'), H, -4.4, 235.2, 0.15);
    const radioProp = placeOnTerrain(createAsset('radio'), H, -4.4, 235.2, 0.15, 0.45);
    world.add(radioTable, radioProp);
    this._radioPos = new THREE.Vector3(-4.4, H(-4.4, 235.2), 235.2);

    // Supply Crate for Binoculars & Extra Ammo (interactive prep prop #2)
    const kitCrate = placeOnTerrain(createAsset('crate'), H, 3.6, 234.4, -0.3);
    const binoProp = placeOnTerrain(createAsset('binoculars'), H, 3.6, 234.4, -0.3, 0.52);
    world.add(kitCrate, binoProp);
    this._kitPos = new THREE.Vector3(3.6, H(3.6, 234.4), 234.4);

    // Cast at Outpost (Quaternius rigged GLB/FBX characters + animated Yak/Goats!)
    const shepherd = placeOnTerrain(createSoldier('shepherd'), H, -1.6, 232.5, 2.5);
    world.add(shepherd);
    this._shepherd = shepherd;

    const rao = placeOnTerrain(createSoldier('rao', 'insas'), H, -2.9, 234.2, -0.8);
    world.add(rao);
    this._rao = rao;

    const imran = placeOnTerrain(createSoldier('imran', 'insas'), H, -5.1, 234.9, 0.6);
    world.add(imran);
    this._imran = imran;

    // The rest of the section, watching the valley from behind the sandbags
    this._section = [[-4.6, 226.9], [-2.4, 227.0], [5.6, 226.6]].map(([x, z]) => {
      const man = placeOnTerrain(createSoldier('sepoy', 'insas'), H, x, z, Math.PI);
      world.add(man);
      return man;
    });

    // Herd: Quaternius Bull (tinted Yak) + Alpaca (mountain goats)!
    this._animals = [];
    const yak = placeOnTerrain(createYakAsset(), H, -6.2, 231.2, 1.1);
    world.add(yak);
    this._animals.push({ mesh: yak, seed: 0.4 });
    [
      { x: -8.2, z: 232.8, ry: 0.6, col: 0xd9d2c4 },
      { x: -7.1, z: 229.5, ry: 2.3, col: 0xb7aa98 },
      { x: -9.0, z: 230.6, ry: -0.5, col: 0xe3dcd0 },
    ].forEach((g, idx) => {
      const goat = placeOnTerrain(createGoatAsset(g.col), H, g.x, g.z, g.ry);
      world.add(goat);
      this._animals.push({ mesh: goat, seed: idx * 1.9 + 1.0 });
    });

    // === ACT III: JUBBAR STREAM BRIDGE, CAIRNS, CLUES & CLIMB COVER ===
    this._prayerFlags = addBridge(world, rawH, bridgeSpec);
    this._breath = createBreathPool(world);
    this._breathTimer = 0.8;
    const bridgeAmmo = placeOnTerrain(createAsset('crate'), H, trailCenterX(199) + 2.8, 199.5, 0.25);
    world.add(bridgeAmmo);
    this._bridgeAmmoPos = new THREE.Vector3(trailCenterX(199) + 2.8, H(trailCenterX(199) + 2.8, 199.5), 199.5);

    this._cairns = [];
    [
      { x: trailCenterX(207) - 4.2, z: 207 },
      { x: trailCenterX(152) - 4.6, z: 152 },
      { x: trailCenterX(106) + 4.8, z: 106 },
      { x: trailCenterX(48) + 4.8, z: 48 },
      { x: trailCenterX(16) - 4.5, z: 16 },
      { x: trailCenterX(-12) + 5.2, z: -12 },
    ].forEach((cp) => {
      const cairn = placeOnTerrain(createPrayerCairn(), H, cp.x, cp.z, cp.z * 0.1);
      world.add(cairn);
      this._cairns.push(cairn);
    });

    // Inspectable Environmental Clues
    this._clues = [
      {
        id: 'clue-tracks',
        label: 'Boot prints',
        pos: new THREE.Vector3(trailCenterX(28) + 1.8, H(trailCenterX(28) + 1.8, 28), 28),
        inspected: false,
        mesh: createClueMarker('tracks'),
        line: 'Boot prints, down from the north crest. They turned west here, towards the old sheepfold. Not one set goes up from our side.',
      },
      {
        id: 'clue-ration',
        label: 'Ration tin and climbing stake',
        pos: new THREE.Vector3(trailCenterX(2) - 2.0, H(trailCenterX(2) - 2.0, 2), 2),
        inspected: false,
        mesh: createClueMarker('ration'),
        line: 'The tin has rusted through, and the stake has stood in old snow. They have been up here for weeks, not days.',
      },
    ];
    this._clues.forEach((c) => {
      c.mesh.position.copy(c.pos);
      world.add(c.mesh);
    });

    // Cover boulders lining the switchback & gorge spur
    const rockMat = KargilGraphics.rockMaterial(15.5, quality !== 'low');
    const coverLayout = [
      { x: trailCenterX(205) + 3.2, z: 205, r: 1.8 },
      { x: trailCenterX(181) - 4.4, z: 181, r: 2.0 },
      // The long lower valley
      { x: trailCenterX(166) + 4.4, z: 166, r: 1.9 },
      { x: trailCenterX(146) - 4.6, z: 146, r: 2.1 },
      { x: trailCenterX(130) + 4.2, z: 130, r: 1.8 },
      { x: trailCenterX(114) - 4.4, z: 114, r: 2.2 },
      { x: trailCenterX(97) + 4.6, z: 97, r: 2.0 },
      { x: trailCenterX(80) - 4.2, z: 80, r: 1.9 },
      { x: trailCenterX(64) + 4.4, z: 64, r: 1.8 },
      { x: trailCenterX(44) + 4.2, z: 44, r: 1.9 },
      { x: trailCenterX(30) - 4.2, z: 30, r: 2.1 },
      { x: trailCenterX(14) + 4.0, z: 14, r: 2.0 },
      { x: -3.5, z: -8.0, r: 1.8 },
      { x: 4.5, z: -12.0, r: 1.9 },
      // Recon Spur low rocks for crouched spotting
      { x: -3.2, z: -21.0, r: 1.35 },
      { x: 3.4, z: -21.5, r: 1.45 },
      // Flank ravine cover
      { x: -24, z: 48, r: 2.2 },
      { x: 24, z: 46, r: 2.2 },
    ];
    for (const b of coverLayout) {
      const rock = placeOnTerrain(KargilGraphics.boulder(b.r, rockMat), H, b.x, b.z, b.x * 0.3, b.r * 0.28);
      world.add(rock);
      addObstacle(b.x, b.z, b.r * 0.85, b.r * 1.1, true, 'rock', rock);
    }

    buildSheepfold({ world, H, rockMat, addObstacle });

    // Overlook low sandbag parapet
    world.add(placeOnTerrain(createAsset('sandbagWall', 7, 2), H, 0, -21.8, 0));
    addObstacle(0, -21.8, 1.9, 0.9, true, 'dirt');

    // === ACT IV & V: FORTIFIED ENEMY HEIGHTS (z = -84..-118, ~70-95m across gorge!) ===
    // 1. Left Sangar (smoke plume!)
    world.add(placeOnTerrain(createAsset('sandbagWall', 6, 3), H, -26, -86, 0.22));
    addObstacle(-26, -86, 1.7, 1.1, true, 'dirt');
    // 2. Center Command Bunker & Radio Mast
    world.add(placeOnTerrain(createAsset('bunker'), H, 0, -91, 0));
    const enemyRadio = placeOnTerrain(createAsset('radio'), H, 1.5, -91.9, 0, 2.3);
    world.add(enemyRadio);
    addObstacle(-2.0, -91, 1.35, 1.95, true, 'dirt');
    addObstacle(2.0, -91, 1.35, 1.95, true, 'dirt');
    addObstacle(0, -89.8, 1.65, 1.35, true, 'dirt'); // Front sandbag bunker wall
    // 3. Right Overwatch Trench (binocular glint!)
    world.add(placeOnTerrain(createAsset('sandbagWall', 6, 3), H, 25, -85, -0.25));
    addObstacle(25, -85, 1.7, 1.1, true, 'dirt');
    // 4. Upper Hidden Nest on snow crest
    world.add(placeOnTerrain(createAsset('bunker'), H, -8, -111, 0.08));
    addObstacle(-9.8, -111, 1.35, 1.95, true, 'dirt');
    addObstacle(-6.2, -111, 1.35, 1.95, true, 'dirt');
    addObstacle(-8, -109.8, 1.65, 1.35, true, 'dirt');

    // Physics + destructible crates
    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => combat.applyExplosionDamage(pos, radius, dmg, player),
    });
    [
      { id: 'c1-b1', x: -24.5, z: -87.5, ry: 0.2 },
      { id: 'c1-b2', x: 3.1, z: -90.2, ry: -0.3 },
      { id: 'c1-b3', x: 23.6, z: -86.5, ry: 0.1 },
      { id: 'c1-o1', x: -1.8, z: -20.5, ry: 0.4 },
    ].forEach((c) => physics.addDestructibleCrate(c));

    if (quality !== 'low') world.add(KargilGraphics.snowDrifts(rawH, obstacles, { minY: 13, bounds: BOUNDS }));

    // Player recon loadout (tighter ammo to reward disciplined bursts & headshots!)
    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: BOUNDS,
      water,
      maxHealth: 100,
      magSize: 20,
      reserve: 40, // +20 picked up during Outpost Prep!
      grenades: 1, // +1 picked up during Outpost Prep!
    });
    player.smokeGrenades = 3; // Essential for breaking plunging ridge fire!
    player.reset({ x: 0, z: 233.8, yaw: 0.08 });
    player.smokeGrenades = 3;

    // Configure Tactical AI + Flank Intercepts + Ambient Ridge Tells (Smoke & Glint!)
    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    combat.configure({
      heightAt: H,
      obstacles,
      coverNodes,
      reinforcementSpawns: [
        { x: -30, z: -98 },
        { x: 28, z: -96 },
        { x: -6, z: -116 },
      ],
      maxReinforcementWaves: 2,
    });
    combat.setDifficulty(ctx.difficulty || 'kargil');

    // Visual reconnaissance clues across the gorge!
    combat.addSmokeWisp(new THREE.Vector3(-26, H(-26, -88) + 0.6, -88));
    combat.addGlintPoint(new THREE.Vector3(25, H(25, -85) + 1.9, -85), 3.6, 0.2);
    combat.addGlintPoint(new THREE.Vector3(-8, H(-8, -110) + 2.2, -110), 4.8, 1.5);

    // 9 Base Hostiles (outnumbered!)
    combat.spawnEnemy({
      id: 'ch1-l1',
      role: 'rifleman',
      x: -26,
      z: -88,
      range: 115,
      patrolPoints: [
        { x: -29, z: -88 },
        { x: -23, z: -88 },
      ],
    });
    combat.spawnEnemy({ id: 'ch1-l2', role: 'rifleman', x: -24, z: -89, range: 115 });
    combat.spawnEnemy({ id: 'ch1-c1', role: 'caller', x: 0, z: -89.5, range: 115 });
    combat.spawnEnemy({ id: 'ch1-c2', role: 'gunner', x: -1.4, z: -92.5, range: 120 });
    combat.spawnEnemy({ id: 'ch1-c3', role: 'rifleman', x: 2.0, z: -90, range: 115 });
    combat.spawnEnemy({ id: 'ch1-r1', role: 'flanker', x: 25, z: -87, range: 115 });
    combat.spawnEnemy({ id: 'ch1-r2', role: 'rifleman', x: 23, z: -87.8, range: 115 });
    combat.spawnEnemy({ id: 'ch1-u1', role: 'gunner', x: -8, z: -109.5, range: 130 });
    const flankA = combat.spawnEnemy({ id: 'ch1-f1', role: 'flanker', x: -32, z: -74, range: 105 });
    const flankB = combat.spawnEnemy({ id: 'ch1-f2', role: 'flanker', x: 32, z: -74, range: 105 });
    this._flankers = [flankA, flankB];

    // Live Squad Companion AI: Havildar Thapa walks ON TOP of the bridge, takes cover, and returns fire!
    squad.configure({ heightAt: H, obstacles, coverNodes });
    const thapaAlly = squad.spawnAlly({
      id: 'thapa',
      role: 'thapa',
      x: 1.5,
      z: 232.8,
      ry: -1.6,
      followOffset: { x: 2.0, z: -3.2 },
    });
    thapaAlly.mode = 'hold';
    thapaAlly.holdTarget = { x: 1.5, z: 232.8 };
    this._thapa = thapaAlly.mesh;
    this._thapaAlly = thapaAlly;
    const thapa = this._thapa;

    compass.setObjective({ label: 'OUTPOST', x: -4.4, z: 235.2 });

    // Features: Altitude Stamina + Upgraded Spotting Recon + Carry-the-Wounded + Tactical Map Briefing!
    this.altitude = new AltitudeStamina(featureHud, player, audio);
    this.spotting = new SpottingFeature(featureHud, camera, player, input, hud, audio);
    this.carry = new CarryFeature(world, player, input, hud, audio);
    this.briefingMap = new BriefingMap(featureHud, input, audio);
    this.notebook = new NotebookCard(featureHud, audio);
    this.river = new RiverRescue({ mountEl: featureHud, world, player, input, hud, audio, water, rapidsX: RIVER.rapidsX });
    this.spotting.setTargets(
      [
        { id: 'spot-left', label: 'LEFT SANGAR (SMOKE)', pos: new THREE.Vector3(-26, H(-26, -86) + 1.8, -86) },
        { id: 'spot-center', label: 'CENTER BUNKER & RADIO', pos: new THREE.Vector3(0, H(0, -91) + 2.2, -91) },
        { id: 'spot-right', label: 'RIGHT TRENCH (GLINT)', pos: new THREE.Vector3(25, H(25, -85) + 1.9, -85) },
        { id: 'spot-upper', label: 'UPPER CREST NEST', pos: new THREE.Vector3(-8, H(-8, -111) + 2.2, -111) },
      ],
      {
        exposureEnabled: true,
        exposureRate: ctx.difficulty === 'standard' ? 7 : 11,
        onAllSpotted: () => this._triggerAmbush(ctx, false),
        onExposed: () => this._triggerAmbush(ctx, true),
      }
    );

    // Checkpoints
    checkpoints.add({ id: 'cp-outpost', label: 'Valley Outpost', x: 0, z: 223, heightAt: H, isStart: true });
    checkpoints.add({ id: 'cp-switchback', label: 'Switchback Cairns', x: trailCenterX(32), z: 32, radius: 4.5, heightAt: H });
    checkpoints.add({ id: 'cp-spur', label: 'High Recon Spur', x: 0, z: -12, radius: 4.5, heightAt: H });
    checkpoints.add({ id: 'cp-bridge', label: 'Jubbar Stream Bridge', x: trailCenterX(200), z: 200.5, radius: 4.5, heightAt: H });

    // State
    this.phase = 'intro'; // intro | prep | climb | spot | ambush | retreat | ending | done
    this.walked = 0; // Parts of WALK already said
    this.found = 0; // Positions already talked about
    this.prepDone = { radio: false, kit: false };
    this.bridgeAmmoUsed = false;
    this.smokeDeployedOnEscape = false;
    this.foldDone = false; // The sheepfold scene has been played
    this.thapaHitTriggered = false;
    this.riverDone = false; // Thapa has been pulled out of the river
    this._bankPos = null; // Where he lies
    this.thapaRescued = false;
    this.bandageShoutPlayed = false;
    this.allowEnemyFire = false;
    this.time = 0;
    this.pebbleTimer = 2.8;
    this.mortarTimer = 4.5;
    this.mortarShoutCooldown = 0;
    this.coverFireTimer = 0.35;
    this.shepherdPose = 'warn';
    checkpoints.captureSnapshot('cp-outpost', player, combat, { ...this.getCheckpointData(), phase: 'prep' });

    hud.setChapterMeta('CH 1 · THE SHEPHERD\'S WARNING', 'Outpost above Batalik, 3 May 1999', '');

    // === ACT I + ACT II: OPENING SHEPHERD + HQ RADIO ORDER CUTSCENES ===
    const sy = H(-1.6, 232.5);
    const ry = H(-4.4, 235.2);
    cutscene.play(
      [
        {
          duration: 4.5,
          fov: 50,
          fromPos: new THREE.Vector3(-10.2, sy + 2.8, 236.2),
          toPos: new THREE.Vector3(-4.2, sy + 2.2, 235.5),
          fromLook: new THREE.Vector3(-6.2, sy + 1.0, 231.2),
          toLook: new THREE.Vector3(-1.4, sy + 1.5, 232.5),
          speaker: 'Local Shepherd',
          text: 'Sahib, I lost a yak. I climbed above the Jubbar stream to look for him, and there are men up there. Six of them, breaking stones and clearing the snow.',
          onStart: () => {
            this.shepherdPose = 'warn';
            audio.setWind(0.07, 360);
          },
        },
        {
          duration: 4.4,
          fov: 46,
          fromPos: new THREE.Vector3(2.8, sy + 2.1, 235.4),
          toPos: new THREE.Vector3(1.1, sy + 2.0, 234.8),
          fromLook: new THREE.Vector3(-1.6, sy + 1.5, 232.5),
          toLook: new THREE.Vector3(-1.6, sy + 2.5, 213.0),
          speaker: 'Local Shepherd',
          text: 'They carry rifles, and they are not your men. There is not one footprint going up from our side.',
          onStart: () => {
            this.shepherdPose = 'point';
            shepherd.rotation.y = Math.PI;
          },
        },
        {
          // Thapa has done this for twenty years
          duration: 4.6,
          fov: 42,
          fromPos: new THREE.Vector3(-0.7, sy + 1.72, 231.3),
          toPos: new THREE.Vector3(-0.4, sy + 1.66, 231.5),
          fromLook: new THREE.Vector3(1.5, sy + 1.45, 232.8),
          toLook: new THREE.Vector3(1.5, sy + 1.45, 232.8),
          speaker: THAPA,
          text: 'Every winter both armies come down from the high posts. Every spring we go back up. This year somebody went up first.',
          onUpdate: (_t, localT) => thapa.userData.setPose('idle', localT, 0.03),
        },
        {
          duration: 4.6,
          fov: 42,
          fromPos: new THREE.Vector3(-6.5, ry + 1.9, 237.8),
          toPos: new THREE.Vector3(-3.8, ry + 1.95, 237.2),
          fromLook: new THREE.Vector3(-4.6, ry + 1.2, 234.9),
          toLook: new THREE.Vector3(-3.4, ry + 1.35, 234.5),
          speaker: 'Battalion HQ (Radio)',
          text: '[STATIC] Understood. Most likely four or five men who crossed over in the winter. Send a patrol to find them and count them. Do not start a fight.',
          onStart: () => {
            audio.play('radioCall');
            imran.userData.setPose('radio', 0, 0.1);
            rao.rotation.y = -1.2;
            if (this.briefingMap) {
              this.briefingMap.showCutsceneOverlay({
                kicker: 'BATALIK SECTOR · 3 MAY 1999',
                title: 'PATROL TO THE JUBBAR SPUR',
                steps: [
                  'Study the map and collect the binoculars.',
                  'Cross the Jubbar and climb to the spur.',
                  'Search the ridge across the gorge <strong>[B]</strong>.',
                  'Come back and report. If they see you, use <strong>smoke [T]</strong>.',
                ],
              });
            }
          },
        },
        {
          duration: 4.0,
          fov: 48,
          fromPos: new THREE.Vector3(1.8, sy + 2.2, 238.5),
          toPos: new THREE.Vector3(0.4, sy + 2.35, 239.2),
          fromLook: new THREE.Vector3(0.0, sy + 1.6, 223.0),
          toLook: new THREE.Vector3(0.0, sy + 7.5, 179.0),
          speaker: 'Lt. Sameer Rao',
          text: 'Thapa, take Arjun and go ahead. Two men are harder to see than ten. I will hold the outpost and the bridge with the rest.',
          onStart: () => {
            this.briefingMap?.hideCutsceneOverlay();
            imran.userData.setPose('idle', 0, 0.1);
            rao.rotation.y = 0.2;
          },
        },
        {
          // Over Arjun's shoulder. The notebook goes through the whole story
          duration: 3.8,
          fov: 42,
          fromPos: new THREE.Vector3(-0.2, sy + 1.74, 235.2),
          toPos: new THREE.Vector3(0.1, sy + 1.68, 235.0),
          fromLook: new THREE.Vector3(1.4, sy + 1.4, 232.9),
          toLook: new THREE.Vector3(1.45, sy + 1.42, 232.85),
          speaker: THAPA,
          text: 'Blood group and village, Arjun. Every man I take up goes in this notebook.',
          onStart: () => {
            thapa.rotation.y = -0.98;
            this.notebook.open('Lt. Rao’s men, May 1999', [['Nk Joseph', 'B+ · Alappuzha, Kerala'], ['Imran', 'O+ · Malerkotla, Punjab']]);
          },
          onUpdate: (_t, localT) => {
            thapa.userData.setPose('idle', localT, 0.03);
            this.notebook.writeOver([['Sep Arjun Singh', 'O+ · near Kharar, Punjab']], localT, 2.2);
          },
        },
      ],
      {
        onComplete: () => {
          if (this.briefingMap) this.briefingMap.hideCutsceneOverlay();
          this.notebook.close();
          this.phase = 'prep';
          this.shepherdPose = 'idle';
          hud.showIntro('CH 1', "The Shepherd's Warning", '3 May 1999 · Batalik Sector');
          hud.setObjective('Get ready: study the map at the radio, and collect your binoculars', 'READY: 0 / 2');
        },
      }
    );
  },

  _triggerAmbush(ctx, wasExposed) {
    if (this.phase === 'ambush' || this.phase === 'retreat' || this.phase === 'ending' || this.phase === 'done') return;
    const { combat, cutscene, hud, player, checkpoints, audio } = ctx;
    this.phase = 'ambush';
    this.allowEnemyFire = true;
    this.spotting.setEnabled(false);

    const by = this._H(0, -91);
    checkpoints.captureSnapshot('cp-spur-retreat', player, combat, {
      phase: 'retreat',
      allowEnemyFire: true,
      prepDone: this.prepDone,
      spotting: { allFired: true, spottedIds: ['spot-left', 'spot-center', 'spot-right', 'spot-upper'] },
    });

    cutscene.play(
      [
        {
          duration: 3.1,
          fov: 32,
          fromPos: new THREE.Vector3(0.6, this._H(0, -18) + 2.6, -15.5),
          toPos: new THREE.Vector3(-0.4, by + 4.8, -68.0),
          fromLook: new THREE.Vector3(0, by + 2.2, -91.0),
          toLook: new THREE.Vector3(0, by + 2.0, -91.0),
          speaker: THAPA,
          text: wasExposed
            ? 'They have seen us. Down the hill, Arjun. Now!'
            : 'Four positions, each one covering the next. These are soldiers, not a few raiders. We go down, now.',
          onStart: () => {
            audio.play('enemyShot', { pos: { x: 0, y: by, z: -90 } });
            combat.spawnFlare(new THREE.Vector3(0, by, -90));
            combat.alertAll(player.position);
            // Send flankers down the canyon to cut the trail in the lower valley, well short of the bridge
            this._flankers.forEach((f, i) => {
              if (f && f.alive) combat.sendInterceptOrder(f, trailCenterX(108) + (i === 0 ? -4 : 4), 108);
            });
          },
        },
      ],
      {
        onComplete: () => {
          this.phase = 'retreat';
          this.allowEnemyFire = true;
          this.smokeDeployedOnEscape = false;
          combat.blackboard.exposedDeadlyFire = true; // Deadly accurate ridge fire until you pop SMOKE [T]!
          this.mortarTimer = 2.4;
          hud.showToast('They can see you. Press [T] to throw smoke', 4.5);
          hud.queueSubtitle(THAPA, 'Smoke, Arjun! Put it between us and the ridge, then run!', 4);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  /* One shoots, one runs: the interactive movie half-way down. */
  _playSheepfold(ctx) {
    const { player, checkpoints, combat, hud } = ctx;
    // Dying in the scene restarts it from here
    checkpoints.captureSnapshot('cp-sheepfold', player, combat, this.getCheckpointData());
    hud.setPrompt('');
    hud.setSmokeConcealed(false);
    playSheepfoldScene(ctx, {
      H: this._H,
      thapaMesh: this._thapa,
      trailX: trailCenterX(12),
      onDone: ({ foundAmmo }) => {
        this.foldDone = true;
        const x = -31, z = 46;
        const downhill = Math.atan2(-(trailCenterX(84) - x), -(84 - z)); // Back to the trail
        player.position.set(x, this._H(x, z), z);
        player.velocity.set(0, 0, 0);
        player.yaw = downhill;
        player.pitch = 0.14;
        player.bodyYaw = downhill + Math.PI;
        player.mesh.position.copy(player.position);
        player.mesh.rotation.set(0, player.bodyYaw, 0);
        player.mesh.userData.setPose('idle', 0, 0.1);
        player.health = Math.max(player.health, 70);
        player.damageFlash = player.suppression = player.screenShake = 0;
        if (foundAmmo) player.addAmmo(20);

        const ally = this._thapaAlly;
        ally.mesh.position.set(x + 2.5, this._H(x + 2.5, z + 1.5), z + 1.5);
        ally.mesh.rotation.set(0, downhill + Math.PI, 0);
        ally.mesh.userData.setPose('idle', 0, 0.1);
        ally.route = null;
        ally.lastX = ally.mesh.position.x;
        ally.lastZ = ally.mesh.position.z;

        this.mortarTimer = 5;
        combat.blackboard.exposedDeadlyFire = false;
        checkpoints.captureSnapshot('cp-sheepfold-clear', player, combat, this.getCheckpointData());
        hud.showToast('The patrol has gone. Get down the valley to the bridge', 3.5);
        hud.queueSubtitle('Imran (Radio)', 'I can hear the firing, ustad. Lieutenant sahib has every rifle on the bridge. Come home.', 4.8);
        ctx.input.requestPointerLock();
      },
    });
  },

  /* One man at a time on the bridge, and Thapa goes first. A mortar shell lands on it. */
  _playThapaHitCutscene(ctx) {
    if (this.thapaHitTriggered) return;
    this.thapaHitTriggered = true;
    const { cutscene, ballistics, audio, combat, checkpoints, player } = ctx;
    const water = this._water;

    const bx = trailCenterX(189);
    const bz = 187.5;
    const by = this._H(bx, bz);
    const thapa = this._thapa;
    if (this._thapaAlly) this._thapaAlly.active = false;
    thapa.position.set(bx, this._H(bx, 181.4), 181.4);
    thapa.rotation.set(0, 0, 0); // Facing the river
    thapa.userData.setPose('crouch', 0, 0.1);

    // Arjun waits on the enemy side for his turn
    const north = new THREE.Vector3(bx + 1.0, this._H(bx + 1.0, 180.6), 180.6);
    const edge = new THREE.Vector3(bx + 1.2, this._bridge.deckY, 184.0);
    const arjun = player.mesh;
    const standArjun = (at, pose) => {
      arjun.position.copy(at);
      arjun.rotation.set(0, 0, 0);
      arjun.userData.setPose(pose, 0, 0.1);
    };
    standArjun(north, 'crouch');
    let shellLanded = false;
    let thapaHitWater = false;
    let dived = false;
    const shotGround = new THREE.Vector3(bx, by, bz);
    const fallTo = new THREE.Vector3(bx + 3.0, water.level - 1.5, 189);

    cutscene.play(
      [
        {
          duration: 3.8,
          fov: 40,
          fromPos: new THREE.Vector3(bx - 1.3, by + 1.6, 194.2),
          toPos: new THREE.Vector3(bx - 1.1, by + 1.4, 192.6),
          fromLook: new THREE.Vector3(bx + 0.2, by + 1.0, 181.8),
          toLook: new THREE.Vector3(bx, by + 1.2, bz),
          speaker: THAPA,
          text: 'One man at a time on the bridge. I go first. Cover me.',
          onUpdate: (_total, localT) => {
            const z = THREE.MathUtils.clamp(181.4 + (localT - 1.6) * 3.4, 181.4, bz);
            thapa.position.set(bx, this._H(bx, z), z);
            thapa.userData.setPose(z > 181.4 && z < bz ? 'sprint' : 'crouch', localT, 0.03);
            arjun.userData.setPose('crouchAim', localT, 0.03);
          },
        },
        {
          // The shell: seen from downstream
          duration: 3.8,
          fov: 50,
          fromPos: new THREE.Vector3(bx + 13, water.level + 2.6, 194.0),
          toPos: new THREE.Vector3(bx + 11.5, water.level + 2.1, 193.4),
          fromLook: new THREE.Vector3(bx, by + 0.6, 187.5),
          toLook: new THREE.Vector3(bx + 1.5, by - 0.8, 188.2),
          speaker: THAPA,
          text: 'Shell! Stay back, Arjun!',
          onStart: () => {
            thapa.position.copy(shotGround);
            thapa.rotation.y = Math.PI; // Towards Arjun
            audio.play('mortarWhistle');
          },
          onUpdate: (_total, localT) => {
            if (!shellLanded && localT > 1.5) {
              shellLanded = true;
              combat.spawnExplosion(bx - 0.6, by, 190.2, 1.3);
              ballistics.splash(bx + 0.5, water.level, 190.5, 3);
              audio.play('grenadeBoom', { pos: { x: bx, y: by, z: 190 } });
              audio.play('crateBreak');
              audio.play('hurt');
              this._breakBridge(ctx, true);
            }
            if (!shellLanded) {
              thapa.userData.setPose('crouch', localT, 0.03);
              return;
            }
            const u = Math.min(1, (localT - 1.5) / 0.9);
            thapa.position.lerpVectors(shotGround, fallTo, u);
            thapa.position.y += Math.sin(u * Math.PI) * 1.6;
            thapa.rotation.y += 0.05;
            thapa.userData.setPose('drown', localT, 0.03);
            if (u >= 1) {
              if (!thapaHitWater) {
                thapaHitWater = true;
                ballistics.splash(fallTo.x, water.level, fallTo.z, 1.4);
                audio.play('splash');
              }
              const t = localT - 2.4;
              thapa.position.x = fallTo.x + t * RIVER.current;
              thapa.position.y = water.level - 1.5 - Math.sin(Math.min(1, t) * Math.PI) * 0.6;
            }
            const shake = 0.16 * Math.max(0, 1 - (localT - 1.5));
            ctx.camera.position.x += Math.sin(localT * 61) * shake;
            ctx.camera.position.y += Math.sin(localT * 47) * shake;
          },
        },
        {
          // The current takes him
          duration: 3.8,
          fov: 40,
          fromPos: new THREE.Vector3(bx + 12.5, water.level + 0.9, 192.2),
          toPos: new THREE.Vector3(bx + 16.5, water.level + 0.8, 192.6),
          fromLook: new THREE.Vector3(bx + 6, water.level + 0.1, 189.4),
          toLook: new THREE.Vector3(bx + 11.5, water.level + 0.1, 190.2),
          speaker: THAPA,
          text: 'My arm… Arjun! I cannot swim!',
          onUpdate: (_total, localT) => {
            const x = bx + 6 + localT * RIVER.current;
            thapa.position.set(x, water.level - 1.5 - Math.max(0, Math.sin(localT * 1.9)) * 0.28, riverZ(x));
            thapa.rotation.y += 0.006;
            thapa.userData.setPose('drown', localT, 0.02);
          },
        },
        {
          // Arjun goes in after him
          duration: 2.8,
          fov: 46,
          fromPos: new THREE.Vector3(bx + 8.5, water.level + 1.9, 191.0),
          toPos: new THREE.Vector3(bx + 7.5, water.level + 1.3, 190.4),
          fromLook: new THREE.Vector3(edge.x, edge.y + 0.8, edge.z),
          toLook: new THREE.Vector3(bx + 3, water.level + 0.2, 187.5),
          speaker: ARJUN,
          text: 'Hold on, ustad! I am coming!',
          onStart: () => standArjun(edge, 'crouch'),
          onUpdate: (_total, localT) => {
            const u = THREE.MathUtils.clamp((localT - 0.9) / 0.75, 0, 1);
            if (u === 0) return;
            arjun.position.set(edge.x + u * 2.2, THREE.MathUtils.lerp(edge.y, water.level - 1.7, u) + Math.sin(u * Math.PI) * 0.9, edge.z + u * 3.4);
            arjun.rotation.y = 0.6 * u;
            arjun.userData.airborne = u < 1;
            arjun.userData.setPose(u < 1 ? 'sprint' : 'swim', localT, 0.02);
            if (u === 1) {
              arjun.position.x += (localT - 1.65) * 1.8;
              if (!dived) {
                dived = true;
                ballistics.splash(arjun.position.x, water.level, arjun.position.z, 1.2);
                audio.play('splash');
              }
            }
          },
        },
      ],
      {
        onComplete: () => {
          arjun.userData.airborne = false;
          this._beginRiverRescue(ctx);
          checkpoints.captureSnapshot('cp-river', player, combat, this.getCheckpointData());
        },
      }
    );
  },

  _breakBridge(ctx, debris) {
    if (this._bridge.broken) return;
    this._prayerFlags.collapse(debris);
    ctx.squad.nav?.build(ctx.player); // Nobody can cross now
  },

  /* Arjun is in the water and Thapa is being carried off. Also where a death here restarts. */
  _beginRiverRescue(ctx) {
    const { player, hud, combat } = ctx;
    this._breakBridge(ctx, false);
    if (this._thapaAlly) this._thapaAlly.active = false;
    combat.blackboard.exposedDeadlyFire = false;
    hud.setSmokeConcealed(false);

    const x = BRIDGE_X + 4;
    player.position.set(x, this._water.level - 1.4, riverZ(x) - 1.2);
    player.velocity.set(0, 0, 0);
    player.knockback.set(0, 0, 0);
    player.yaw = -Math.PI / 2; // Looking downstream
    player.pitch = 0.12;
    player.bodyYaw = player.yaw + Math.PI;
    player.crouchToggled = player.proneToggled = false;
    player.health = Math.max(player.health, 80);

    const tx = BRIDGE_X + 16;
    this.river.start({
      mesh: this._thapa,
      x: tx,
      z: riverZ(tx),
      easy: ctx.difficulty === 'standard',
      onGrab: () => {
        hud.queueSubtitle(ARJUN, 'I have you, ustad. Stop fighting me and breathe.', 3);
        hud.showToast('Pull him to the south bank. Tap [SPACE] to keep his head up', 4);
      },
      onSaved: (sx) => this._playBankScene(ctx, sx),
      onLost: () => player.damage(9999, 0),
    });
    hud.showToast('Swim to Thapa with [W]. Hold [Shift] for stronger strokes', 4.5);
    ctx.input.requestPointerLock();
  },

  /* Coughing on the south bank, then the dressing and the carry. */
  _playBankScene(ctx, x) {
    const { cutscene, player, combat, checkpoints, hud, audio } = ctx;
    const z = riverZ(x) + RIVER.half + 2.6;
    const at = (dx, dz, up = 0) => new THREE.Vector3(x + dx, this._H(x + dx, z + dz) + up, z + dz);
    this.riverDone = true;
    this._bankPos = { x, z };
    hud.setPrompt('');
    hud.setFrostLevel(0);

    const thapa = this._thapa;
    thapa.position.copy(at(0, 0));
    thapa.rotation.set(0, 0, 0);
    thapa.userData.setPose('wounded', 0, 0.1);
    player.position.copy(at(-1.1, 0.4));
    player.velocity.set(0, 0, 0);
    player.swimming = false;
    player.grounded = true;
    player.crouchToggled = true;
    player.yaw = Math.atan2(-1.1, 0.4); // Towards Thapa
    player.bodyYaw = player.yaw + Math.PI;
    player.mesh.position.copy(player.position);
    player.mesh.rotation.set(0, player.bodyYaw, 0);
    player.mesh.userData.setPose('crouch', 0, 0.1);
    const breathe = (_t, localT) => {
      thapa.userData.setPose('wounded', localT * 1.6, 0.03);
      player.mesh.userData.setPose('crouch', localT, 0.03);
    };

    cutscene.play(
      [
        {
          duration: 2.8,
          fov: 42,
          fromPos: at(2.6, 2.4, 1.3),
          toPos: at(2.0, 2.1, 1.1),
          fromLook: at(-0.4, 0, 0.7),
          toLook: at(-0.4, 0, 0.6),
          speaker: ARJUN,
          text: 'Breathe, ustad. Cough it out. We are on our side.',
          onStart: () => audio.play('gasp'),
          onUpdate: breathe,
        },
        {
          duration: 3.2,
          fov: 36,
          fromPos: at(1.5, 1.7, 0.95),
          toPos: at(1.2, 1.5, 0.9),
          fromLook: at(0, 0, 0.6),
          toLook: at(0, 0, 0.6),
          speaker: THAPA,
          text: 'I gave you an order. I said stay back.',
          onUpdate: breathe,
        },
        {
          duration: 3.2,
          fov: 48,
          fromPos: at(-2.2, -2.4, 2.0),
          toPos: at(-1.6, -1.6, 2.1),
          fromLook: at(0, 0, 0.9),
          toLook: new THREE.Vector3(0, this._H(0, 225) + 1.6, 225),
          speaker: 'Lt. Sameer Rao',
          text: 'Arjun! Can you carry him? We will cover you from here. Go!',
          onStart: () => audio.play('radioCall'),
          onUpdate: breathe,
        },
      ],
      {
        skipAfter: 1.5, // He was tapping Space a moment ago
        onComplete: () => {
          this._startThapaCarry(ctx);
          checkpoints.captureSnapshot('cp-bridge-rescue', player, combat, this.getCheckpointData());
          hud.queueSubtitle(ARJUN, 'I did not hear it, ustad.', 2.4);
          hud.showToast('He is bleeding. Hold [E] beside him to tie a dressing, then carry him', 4.5);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _startThapaCarry(ctx) {
    const { hud } = ctx;
    const { x, z } = this._bankPos;
    if (this._thapaAlly) this._thapaAlly.active = false;
    this.bandageShoutPlayed = false;
    this.mortarTimer = 5;
    this.carry.complete(); // Off Arjun's shoulders, if he died carrying him
    this.carry.start({
      mesh: this._thapa,
      pos: new THREE.Vector3(x, this._H(x, z), z),
      label: 'Havildar Thapa',
      dropoffPos: new THREE.Vector3(0, this._H(0, 224.5), 224.5),
      dropoffRadius: 6.0,
      requireBandage: true,
      bandageDuration: 2.0,
      onBandaged: () => hud.showToast('The dressing is tied', 2.2),
      onPickedUp: () => {
        hud.queueSubtitle(THAPA, 'Slowly. The stones are wet. Use smoke if they find the range.', 4.0);
      },
      onDelivered: () => {
        this.thapaRescued = true;
        hud.setSmokeConcealed(false);
        this._playEndingScene(ctx);
      },
    });
  },

  /* Arjun reports, Thapa asks for his notebook, and a Cheetah comes for him. */
  _playEndingScene(ctx) {
    if (this.phase === 'ending' || this.phase === 'done') return;
    this.phase = 'ending';
    this.allowEnemyFire = false;
    const { cutscene, combat, player } = ctx;
    const ey = this._H(0, 227.5);

    this.carry.complete();
    const thapa = this._thapa;
    thapa.position.set(1.6, this._H(1.6, 227.5), 227.5);
    thapa.rotation.set(0, Math.PI, 0);
    thapa.userData.setPose('wounded', 0, 0.1);
    const arjun = player.mesh; // Kneeling beside him
    arjun.position.set(2.9, this._H(2.9, 227.7), 227.7);
    arjun.rotation.set(0, -1.72, 0);
    arjun.userData.setPose('crouch', 0, 0.1);
    const together = (_t, localT) => {
      thapa.userData.setPose('wounded', localT, 0.03);
      arjun.userData.setPose('crouch', localT, 0.03);
    };
    const flyIn = new THREE.Vector3(14, ey + 24, 262);
    const hover = new THREE.Vector3(-1, this._H(-1, 214) + 1.2, 214);

    cutscene.play(
      [
        {
          duration: 4.5,
          fov: 48,
          fromPos: new THREE.Vector3(4.5, ey + 2.8, 233.5),
          toPos: new THREE.Vector3(1.5, ey + 3.6, 236.0),
          fromLook: new THREE.Vector3(0, this._H(0, -91) + 2.0, -91),
          toLook: new THREE.Vector3(0, this._H(0, -91) + 5.0, -95),
          speaker: ARJUN,
          text: 'Not six men, sir. Four bunkers that we could see, with machine guns, and a mortar behind the crest.',
          onStart: () => {
            combat.spawnFlare(new THREE.Vector3(0, this._H(0, -91), -91));
          },
          onUpdate: together,
        },
        {
          duration: 3.2,
          fov: 42,
          fromPos: new THREE.Vector3(-0.2, ey + 1.5, 225.2),
          toPos: new THREE.Vector3(0.1, ey + 1.45, 225.0),
          fromLook: new THREE.Vector3(1.9, ey + 0.95, 227.5),
          toLook: new THREE.Vector3(1.9, ey + 0.95, 227.5),
          speaker: THAPA,
          text: 'My notebook… is it ruined?',
          onUpdate: together,
        },
        {
          duration: 3.0,
          fov: 36,
          fromPos: new THREE.Vector3(0.6, ey + 1.35, 226.0),
          toPos: new THREE.Vector3(0.7, ey + 1.3, 226.1),
          fromLook: new THREE.Vector3(2.9, ey + 1.05, 227.7),
          toLook: new THREE.Vector3(2.9, ey + 1.05, 227.7),
          speaker: ARJUN,
          text: 'Wet through, ustad. But I can read every name.',
          onUpdate: together,
        },
        {
          duration: 3.0,
          fov: 38,
          fromPos: new THREE.Vector3(0.4, ey + 1.2, 225.8),
          toPos: new THREE.Vector3(0.5, ey + 1.15, 225.9),
          fromLook: new THREE.Vector3(1.6, ey + 0.9, 227.5),
          toLook: new THREE.Vector3(1.6, ey + 0.9, 227.5),
          speaker: THAPA,
          text: 'Pencil. Ink runs. Remember that.',
          onUpdate: together,
        },
        {
          duration: 4.6,
          fov: 44,
          fromPos: new THREE.Vector3(-6.8, this._H(-4.4, 235.2) + 1.85, 231.2),
          toPos: new THREE.Vector3(-5.2, this._H(-4.4, 235.2) + 1.65, 232.4),
          fromLook: new THREE.Vector3(-4.4, this._H(-4.4, 235.2) + 1.25, 235.2),
          toLook: new THREE.Vector3(-3.8, this._H(-4.4, 235.2) + 1.3, 234.8),
          speaker: 'Lt. Sameer Rao',
          text: 'Battalion, this is Rao. They are dug in, with machine guns and mortars. These are soldiers, sir. Check every height we left for the winter.',
          onStart: () => {
            ctx.audio.play('radioCall');
            if (this._rao) {
              this._rao.position.set(-4.0, this._H(-4.0, 234.6), 234.6);
              this._rao.rotation.set(0, -0.6, 0);
            }
          },
          onUpdate: (_t, localT) => {
            if (this._rao) this._rao.userData.setPose('radio', localT, 0.03);
            together(_t, localT);
          },
        },
        {
          // A Cheetah comes in over the outpost for Thapa
          duration: 7.0,
          fov: 52,
          fromPos: new THREE.Vector3(4.2, ey + 1.9, 235.0),
          toPos: new THREE.Vector3(3.4, ey + 2.2, 233.6),
          fromLook: new THREE.Vector3(4, ey + 11, 218),
          toLook: new THREE.Vector3(-0.5, ey + 3, 214),
          speaker: 'Cheetah Pilot (Radio)',
          text: '[STATIC] Cheetah for your wounded man, landing now. I came along the ridges. There are fresh stone walls on nearly every one.',
          onStart: () => ctx.audio.play('radioCall'),
          onUpdate: (_t, localT) => {
            this._cheetah.fly(flyIn, hover, localT, 7, 'arrive');
            together(_t, localT);
          },
        },
        {
          duration: 5.0,
          fov: 42,
          fromPos: new THREE.Vector3(-0.2, ey + 1.5, 225.2),
          toPos: new THREE.Vector3(0.4, ey + 1.45, 224.6),
          fromLook: new THREE.Vector3(1.6, ey + 0.95, 227.5),
          toLook: new THREE.Vector3(1.6, ey + 0.95, 227.5),
          speaker: THAPA,
          text: 'Those bunkers were not built in a day.',
          onUpdate: (_t, localT) => {
            this._cheetah.fly(flyIn, hover, 7 + localT, 7, 'arrive');
            together(_t, localT);
          },
        },
      ],
      {
        onComplete: () => {
          this.phase = 'done';
          ctx.completeChapter(this.endingLine, this.historicalNote);
        },
      }
    );
  },

  update(dt, ctx) {
    this._lastCtx = ctx;
    const { player, hud, physics, combat, cutscene, input, audio } = ctx;
    this.time += dt;
    this.air.update(dt);

    if (this._shepherd) {
      if (this.phase === 'prep' || (this.phase === 'climb' && player.position.z > 211)) {
        // Living outpost cast: shepherd watches Arjun leave and points north!
        this.shepherdPose = player.position.z < 230 ? 'point' : 'idle';
        this._shepherd.rotation.y = Math.atan2(player.position.x - this._shepherd.position.x, player.position.z - this._shepherd.position.z);
      }
      this._shepherd.userData.setPose(this.shepherdPose, this.time, dt);
    }
    if (this._rao && this.phase !== 'retreat' && this.phase !== 'ending') {
      // Rao scans north toward the gorge instead of idling stiffly
      this._rao.rotation.y = Math.PI + Math.sin(this.time * 0.42) * 0.35;
      this._rao.userData.setPose(this.phase === 'intro' ? 'idle' : 'aim', this.time, dt);
    }
    if (this._imran && this.phase !== 'retreat') {
      this._imran.rotation.y = Math.PI * 0.88 + Math.cos(this.time * 0.35) * 0.25;
      this._imran.userData.setPose(this.phase === 'intro' || this.phase === 'spot' ? 'radio' : 'idle', this.time, dt);
    }
    for (const m of this._section) m.userData.setPose(this.phase === 'retreat' ? 'crouchAim' : 'crouch', this.time, dt);
    for (const a of this._animals) a.mesh.userData.update(this.time, a.seed);
    for (const c of this._cairns) c.userData.update(this.time);
    const gustWave = 0.5 + 0.5 * Math.sin(this.time * 0.42 + Math.cos(this.time * 0.19) * 1.4);
    if (this._prayerFlags) {
      this._prayerFlags.update(this.time, gustWave);
      this._prayerFlags.updateTimbers(dt, this.time, this._water);
    }

    // Cold dawn breath vapor puffs from squad, shepherd & yak!
    if (this._breath) {
      this._breathTimer -= dt;
      if (this._breathTimer <= 0) {
        this._breathTimer = 1.65 + Math.random() * 0.9;
        const windX = 0.28 + gustWave * 0.55;
        if (!this._breathPool) this._breathPool = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
        const emitters = [];
        if (!player.firstPersonEye && !cutscene.active) {
          emitters.push(this._breathPool[0].set(
            player.position.x - Math.sin(player.yaw) * 0.22,
            player.position.y + (player.prone ? 0.52 : player.crouching ? 1.15 : 1.52),
            player.position.z - Math.cos(player.yaw) * 0.22
          ));
        }
        if (this._thapa && !this.carry?.carrying && this._thapa.parent === ctx.world) {
          emitters.push(this._breathPool[1].set(this._thapa.position.x, this._thapa.position.y + 1.48, this._thapa.position.z + 0.2));
        }
        if (this._shepherd && player.position.z > 209) {
          emitters.push(this._breathPool[2].set(this._shepherd.position.x, this._shepherd.position.y + 1.42, this._shepherd.position.z + 0.18));
        }
        if (this._animals.length > 0 && player.position.z > 209) {
          const ap = this._animals[0].mesh.position;
          emitters.push(this._breathPool[3].set(ap.x + 0.45, ap.y + 0.95, ap.z + 0.65));
        }
        if (emitters.length) {
          const pick = emitters[Math.floor(Math.random() * emitters.length)];
          this._breath.spawn(pick, windX, 0.12);
        }
      }
      this._breath.update(dt);
    }

    if (this._fireLight) {
      const f = flicker(this.time);
      this._fireLight.intensity = 5.5 * f;
      if (this._ember) this._ember.scale.setScalar(1.15 + f * 0.3);
    }
    for (const cl of this._clues) {
      if (!cl.inspected) cl.mesh.userData.ring.scale.setScalar(1 + Math.sin(this.time * 4) * 0.1);
    }

    if (this.altitude) {
      this.altitude.update(dt, {
        active: !cutscene.active && (this.phase === 'climb' || this.phase === 'retreat'),
      });
      // Frost edge intensifies with high-altitude fatigue & gust peaks!
      const elevFrost = Math.max(0, (player.position.y - 8) / 26) * 0.36;
      const fatigueFrost = (1 - this.altitude.stamina) * 0.52;
      const soaked = player.swimming ? 0.55 : 0; // Snowmelt
      hud.setFrostLevel(!cutscene.active ? Math.max(elevFrost * gustWave, fatigueFrost, soaked) : 0);
    }

    // Loose mountain pebbles on climb
    this.pebbleTimer -= dt;
    if (this.pebbleTimer <= 0 && !cutscene.active && player.position.z < 196 && player.position.z > -18) {
      this.pebbleTimer = 3.5 + Math.random() * 2.5;
      physics.spawnLoosePebble(player.position.x + (Math.random() > 0.5 ? 6 : -6), player.position.z - 8, {
        x: (Math.random() - 0.5) * 1.4,
        y: 0.4,
        z: 3.8,
      });
    }

    // Let Squad AI drive Thapa during prep/climb/retreat (only keep him holding in outpost intro!)
    if (this._thapaAlly && !cutscene.active) {
      if (this.phase === 'prep') {
        this._thapaAlly.mode = 'hold';
        this._thapaAlly.holdTarget = { x: 1.5, z: 222.5 };
      } else if (this.phase === 'climb' || this.phase === 'retreat') {
        this._thapaAlly.mode = 'follow';
      } else if (this.phase === 'spot') {
        this._thapaAlly.mode = 'hold';
        this._thapaAlly.holdTarget = THAPA_ON_SPUR;
      }
    }

    if (cutscene.active) return;

    // Pause gameplay smoothly while inspecting the tactical contour briefing map!
    if (this.briefingMap && this.briefingMap.update(dt)) return;

    // Update top horizontal compass objective pip for each act!
    if (this.phase === 'prep') {
      if (!this.prepDone.radio) ctx.compass.setObjective({ label: 'RADIO MAP', x: this._radioPos.x, z: this._radioPos.z });
      else if (!this.prepDone.kit) ctx.compass.setObjective({ label: 'RECON KIT', x: this._kitPos.x, z: this._kitPos.z });
      else ctx.compass.setObjective({ label: 'GATE NORTH', x: 0, z: 221 });
    } else if (this.phase === 'climb') {
      ctx.compass.setObjective({ label: 'RECON SPUR', x: 0, z: -14 });
    } else if (this.phase === 'spot') {
      ctx.compass.setObjective({ label: 'ENEMY RIDGE', x: 0, z: -91 });
    } else if (this.phase === 'retreat') {
      if (this.river.active) {
        ctx.compass.setObjective(this.river.towing
          ? { label: 'SOUTH BANK', x: player.position.x, z: riverZ(player.position.x) + RIVER.half + 3 }
          : { label: 'THAPA', x: this.river.pos.x, z: this.river.pos.z });
      } else if (this.carry && this.carry.active && !this.carry.carrying) {
        ctx.compass.setObjective({
          label: 'RESCUE THAPA',
          x: this.carry.woundedPos.x,
          z: this.carry.woundedPos.z,
        });
      } else {
        ctx.compass.setObjective(
          player.position.z < 196 && !this.thapaHitTriggered
            ? { label: 'STREAM BRIDGE', x: trailCenterX(189), z: 187.5 }
            : { label: 'VALLEY OUTPOST', x: 0, z: 225 }
        );
      }
    }

    // === ACT II: OUTPOST PREP ===
    if (this.phase === 'prep') {
      const dRadio = Math.hypot(player.position.x - this._radioPos.x, player.position.z - this._radioPos.z);
      const dKit = Math.hypot(player.position.x - this._kitPos.x, player.position.z - this._kitPos.z);
      let prompt = '';
      if (!this.prepDone.radio && dRadio < 3.0) {
        prompt = '[E] Study the map';
        if (input.consumeJustPressed('KeyE')) {
          this.prepDone.radio = true;
          audio.play('radioCall');
          if (this.briefingMap) {
            player.canShoot = false;
            this.briefingMap.show({
              onClose: () => {
                player.canShoot = true;
                hud.showToast('The spur is north, across the Jubbar', 2.6);
                hud.queueSubtitle('Lt. Sameer Rao', 'From the spur you can see the whole ridge across the gorge. Stay low, and mark everything you find.', 4.6);
              },
            });
          }
        }
      } else if (!this.prepDone.kit && dKit < 3.0) {
        prompt = '[E] Take binoculars, 20 rounds and a grenade';
        if (input.consumeJustPressed('KeyE')) {
          this.prepDone.kit = true;
          player.addAmmo(20);
          player.grenades = Math.min(player.maxGrenades + 1, player.grenades + 1);
          audio.play('reload');
          hud.showToast('Binoculars, 20 rounds and a grenade', 2.4);
        }
      }
      hud.setPrompt(prompt);
      const doneCount = (this.prepDone.radio ? 1 : 0) + (this.prepDone.kit ? 1 : 0);
      hud.setObjective(
        doneCount < 2
          ? 'Get ready: study the map at the radio, and collect your binoculars'
          : 'Go out past the sandbags with Thapa',
        `READY: ${doneCount} / 2`
      );
      if (player.position.z < 222.5) {
        this.phase = 'climb';
        hud.setPrompt('');
      }
      return;
    }

    // === ACT III: ASCENT & CLUES ===
    if (this.phase === 'climb') {
      const next = WALK[this.walked];
      if (next && player.position.z < next.z) {
        this.walked += 1;
        for (const line of next.lines) hud.queueSubtitle(...line);
      }
      let prompt = '';
      for (const cl of this._clues) {
        if (!cl.inspected && Math.hypot(player.position.x - cl.pos.x, player.position.z - cl.pos.z) < 3.4) {
          prompt = `[E] Look at: ${cl.label}`;
          if (input.consumeJustPressed('KeyE')) {
            cl.inspected = true;
            cl.mesh.userData.ring.visible = false;
            audio.play('spotLock');
            hud.queueSubtitle(THAPA, cl.line, 4.8);
          }
        }
      }
      hud.setPrompt(prompt);
      const distSpur = Math.max(0, Math.round(player.position.z - -15));
      const found = this._clues.filter((c) => c.inspected).length;
      hud.setObjective(`Climb to the spur with Thapa. Look for signs of who came this way (${found} of 2)`, `SPUR: ${distSpur}m`);

      if (player.position.z <= -10) {
        this.phase = 'spot';
        this.spotting.setEnabled(true);
        hud.setPrompt('');
        hud.showToast('[B] Binoculars · [C] Crouch behind the stones', 3.8);
        hud.queueSubtitle(THAPA, 'Down behind the stones. Look for smoke, a mast, the flash of a lens.', 4.4);
      }
      return;
    }

    // === ACT IV: LONG-RANGE BINOCULAR RECON ===
    if (this.phase === 'spot') {
      this.spotting.update(dt, { isExposedZone: player.position.z < -15 });
      const count = this.spotting.spottedCount();
      if (ctx.stats) ctx.stats.positionsSpotted = Math.max(ctx.stats.positionsSpotted, count);
      while (this.found < Math.min(count, FOUND.length)) hud.queueSubtitle(...FOUND[this.found++]);
      hud.setObjective('Search the ridge across the gorge with binoculars [B]. Stay crouched', `FOUND: ${count}`);
      if (combat.blackboard.squadAlerted && !this.spotting.allFired) {
        this.spotting.allFired = true;
        this._triggerAmbush(ctx, true);
      }
      return;
    }

    // === ACT V: PLUNGING FIRE, MOVIE THAPA HIT SCENE, CARRY RESCUE & COVERING FIRE ===
    if (this.phase === 'retreat') {
      if (!this.foldDone && !this.thapaHitTriggered && !player.dead && player.position.z >= 10 && player.position.z < 50) {
        this._playSheepfold(ctx);
        return;
      }

      // Trigger dramatic slow-mo movie cutscene as Arjun approaches the Jubbar Stream Bridge!
      if (!this.thapaHitTriggered && player.position.z >= 177.5) {
        this._playThapaHitCutscene(ctx);
        return;
      }

      // In the water with Thapa
      if (this.river.active) {
        hud.setPrompt(this.river.update(dt));
        if (this.river.active) {
          hud.setObjective(
            this.river.towing
              ? 'Pull Thapa to the south bank. Tap [SPACE] to keep his head above water'
              : 'Thapa cannot swim. Reach him and take hold with [E]',
            `RAPIDS: ${Math.max(0, Math.round(RIVER.rapidsX - this.river.pos.x))}m`
          );
        }
        return;
      }

      // Check active smoke concealment breaking deadly exposed ridge fire!
      const clouds = physics.getActiveSmokeClouds ? physics.getActiveSmokeClouds() : [];
      const inSmokeCover = clouds.some(
        (sc) => Math.hypot(sc.x - player.position.x, sc.z - player.position.z) < sc.radius + 9.5
      );
      hud.setSmokeConcealed(inSmokeCover);

      if (inSmokeCover) {
        if (!this.smokeDeployedOnEscape) {
          this.smokeDeployedOnEscape = true;
          hud.queueSubtitle(THAPA, 'Good smoke. They have lost us. Down to the bridge.', 3.4);
        }
        combat.blackboard.exposedDeadlyFire = false;
      } else if (!this.smokeDeployedOnEscape && player.position.z < 18) {
        combat.blackboard.exposedDeadlyFire = true;
      } else {
        combat.blackboard.exposedDeadlyFire = false;
      }

      // Carry-the-wounded update (with 2s field-bandage beat before lift)!
      const carryPrompt = this.carry ? this.carry.update(dt, this._H) : '';
      if (this.carry && this.carry.bandaging && !this.bandageShoutPlayed) {
        this.bandageShoutPlayed = true;
        hud.queueSubtitle(ARJUN, this.foldDone ? 'You came back for me, ustad. Now it is my turn.' : 'Hold still, ustad. I am tying the dressing.', 3.2);
      }

      // Fallback ammo crate at Jubbar Stream Bridge
      let prompt = carryPrompt;
      if (!prompt && !this.smokeDeployedOnEscape && player.position.z < 10) {
        prompt = '[T] Throw smoke. They can see you from the ridge';
      }
      if (!prompt && !this.bridgeAmmoUsed && Math.hypot(player.position.x - this._bridgeAmmoPos.x, player.position.z - this._bridgeAmmoPos.z) < 3.4) {
        prompt = '[E] Take 40 rounds, a grenade and smoke';
        if (input.consumeJustPressed('KeyE')) {
          this.bridgeAmmoUsed = true;
          player.addAmmo(40);
          player.grenades += 1;
          player.smokeGrenades += 1;
          audio.play('reload');
          hud.showToast('+40 rounds, a grenade and smoke', 2.2);
        }
      }
      hud.setPrompt(prompt);

      // Periodic incoming mortar warnings on open trail (+ shouted warning)!
      this.mortarTimer -= dt;
      this.mortarShoutCooldown = Math.max(0, (this.mortarShoutCooldown || 0) - dt);
      if (this.mortarTimer <= 0 && player.position.z < 213) {
        this.mortarTimer = ctx.difficulty === 'standard' ? 6.8 : 4.6;
        const aheadZ = player.position.z + 5.5 + Math.random() * 6.0;
        const aheadX = player.position.x + (Math.random() - 0.5) * 6.5;
        combat.spawnIncomingMortar(new THREE.Vector3(aheadX, 0, aheadZ), 2.15, player);
        if (this.mortarShoutCooldown <= 0) {
          this.mortarShoutCooldown = 8.5;
          hud.queueSubtitle(THAPA, 'Shell! Get down!', 2.4);
        }
      }

      // Friendly covering fire from Rao & Imran as Arjun carries Thapa into the outpost!
      if ((player.position.z > 177 || this.carry.carrying) && this._rao && this._imran) {
        this.coverFireTimer -= dt;
        this._rao.rotation.y = Math.PI;
        this._rao.userData.setPose('crouchAim', this.time, dt);
        this._imran.rotation.y = Math.PI;
        this._imran.userData.setPose('aim', this.time, dt);
        if (this.coverFireTimer <= 0) {
          this.coverFireTimer = 0.25 + Math.random() * 0.2;
          const shooter = Math.random() > 0.5 ? this._rao : this._imran;
          const from = shooter.position.clone().add(new THREE.Vector3(0, 1.35, -0.8));
          const to = new THREE.Vector3(
            (Math.random() - 0.5) * 28,
            this._H(0, -88) + 2 + Math.random() * 6,
            -88
          );
          combat.spawnFriendlyTracer(from, to);
        }
      }

      const distOutpost = Math.max(0, Math.round(player.position.z < 224 ? 224 - player.position.z : 0));
      let objText = 'Get back down the valley to the bridge';
      if (this.carry.active && !this.carry.carrying) {
        objText = 'Thapa is bleeding. Hold [E] beside him to tie a dressing and lift him';
      } else if (this.carry.carrying) {
        objText = 'Carry Thapa to the outpost. Smoke [T] still works';
      } else if (!this.smokeDeployedOnEscape && player.position.z < 14) {
        objText = 'They can see you. Throw smoke [T], then get down the hill';
      } else if (player.position.z > 177) {
        objText = 'Get behind the outpost wall';
      }
      hud.setObjective(objText, `OUTPOST: ${distOutpost}m`);

      if (player.position.z >= 223.5 && (!this.carry.active || this.thapaRescued)) {
        hud.setSmokeConcealed(false);
        this._playEndingScene(ctx);
      }
    }
  },

  getCheckpointData() {
    return {
      phase: this.phase,
      walked: this.walked,
      found: this.found,
      allowEnemyFire: this.allowEnemyFire,
      prepDone: { ...this.prepDone },
      bridgeAmmoUsed: this.bridgeAmmoUsed,
      smokeDeployedOnEscape: this.smokeDeployedOnEscape,
      foldDone: this.foldDone,
      thapaHitTriggered: this.thapaHitTriggered,
      riverDone: this.riverDone,
      bankPos: this._bankPos,
      thapaRescued: this.thapaRescued,
      clues: this._clues ? this._clues.map((c) => c.inspected) : [],
      spotting: this.spotting ? this.spotting.getState() : null,
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this.notebook.close();
    this.phase = data.phase || 'climb';
    this.walked = data.walked ?? WALK.length;
    this.found = data.found ?? FOUND.length;
    this.allowEnemyFire = !!data.allowEnemyFire || this.phase === 'retreat';
    this.prepDone = data.prepDone || { radio: false, kit: false };
    this.bridgeAmmoUsed = !!data.bridgeAmmoUsed;
    this.smokeDeployedOnEscape = !!data.smokeDeployedOnEscape;
    this.foldDone = !!data.foldDone;
    this.thapaHitTriggered = !!data.thapaHitTriggered;
    this.thapaRescued = !!data.thapaRescued;
    this.riverDone = !!data.riverDone;
    this._bankPos = data.bankPos || null;
    this.river.stop();
    const ctx = this._lastCtx;
    if (this.thapaHitTriggered) {
      this._breakBridge(ctx, false);
      if (!this.riverDone) this._beginRiverRescue(ctx);
      else if (!this.thapaRescued) this._startThapaCarry(ctx);
    } else if (this._bridge.broken) {
      this._prayerFlags.repair();
      ctx.squad.nav?.build(ctx.player);
      if (this._thapaAlly) this._thapaAlly.active = true;
    }
    this._thapaAlly.mode = this.phase === 'climb' || this.phase === 'retreat' ? 'follow' : 'hold';
    if (this.phase === 'spot') this._thapaAlly.holdTarget = THAPA_ON_SPUR;
    this.shepherdPose = 'idle';
    if (Array.isArray(data.clues) && this._clues) {
      this._clues.forEach((c, idx) => {
        c.inspected = !!data.clues[idx];
        c.mesh.userData.ring.visible = !c.inspected;
      });
    }
    if (this.altitude) this.altitude.reset();
    if (this.spotting) {
      this.spotting.restoreState(data.spotting);
      this.spotting.setEnabled(this.phase === 'spot');
    }
  },

  dispose() {
    if (this._lastCtx && this._lastCtx.hud) this._lastCtx.hud.setFrostLevel(0);
    if (this.briefingMap) {
      this.briefingMap.dispose();
      this.briefingMap = null;
    }
    this.notebook?.dispose();
    this.notebook = null;
    if (this.air) {
      this.air.dispose();
      this.air = null;
    }
    if (this._breath) {
      this._breath.dispose();
      this._breath = null;
    }
    this._prayerFlags = null;
    if (this.carry) {
      this.carry.dispose();
      this.carry = null;
    }
    if (this.spotting) {
      this.spotting.dispose();
      this.spotting = null;
    }
    if (this.altitude) {
      this.altitude.dispose();
      this.altitude = null;
    }
    this._shepherd = null;
    this._section = [];
    this._thapa = null;
    this._rao = null;
    this._imran = null;
    this._animals = [];
    this._cairns = [];
    this._clues = [];
    this._flankers = [];
    this._fireLight = null;
    this._ember = null;
    if (this.river) {
      this.river.dispose();
      this.river = null;
    }
    this._H = null;
    this._water = null;
  },
};
