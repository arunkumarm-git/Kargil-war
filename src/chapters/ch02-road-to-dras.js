/* Chapter 2: The Road to Dras (28 May 1999)
   Three trucks go up the Srinagar–Leh highway in daylight, under the eyes of the enemy on Tololing.
   The first is hit and the squad gets its driver out. An enemy party above the road, with a machine gun
   and a mortar (features/strongpoint.js), then has to be silenced before the others can pass.
   Ends with the Mi-17 that was shot down over Tololing on this day, and with a letter from home.
   The convoy and the fight on the road are invented. The helicopter and its four men are not. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';
import { createBarriers, createCulvert, createGuardRail, createHowitzer, createHut, createMilestones, createTruck, fireHowitzer, recoilHowitzer } from '../core/scenery-props.js';
import { flicker } from '../core/flashes.js';
import { ArtillerySystem } from '../features/artillery.js';
import { CarryFeature } from '../features/carry.js';
import { BriefingMap } from '../features/briefing-map.js';
import { NotebookCard } from '../features/notebook-card.js';
import { RocketLauncher } from '../features/launcher.js';
import { MachineGunNest, MortarPit } from '../features/strongpoint.js';
import { AirSupport } from '../features/air-support.js';

const { clamp, smoothstep } = THREE.MathUtils;
const at = (x, y, z) => new THREE.Vector3(x, y, z);

const ARJUN = 'Sepoy Arjun Singh';
const THAPA = 'Havildar Thapa';
const RAO = 'Lt. Sameer Rao';
const JOSEPH = 'Naik Joseph';
const IMRAN = 'Imran (Radio)';

function roadCenterX(z) {
  return Math.sin((z + 10) * 0.02) * 7.2 + Math.cos(z * 0.01) * 2.2;
}

function roadSlopeY(z) {
  const u = Math.max(0, Math.min(1, (140 - z) / 270));
  return 2.2 + u * 11.4 + Math.sin(u * Math.PI * 2.0) * 0.35;
}

const CULVERT_ZS = [88, 36, -16, -68];
const LEDGE_ZS = [50, -14];

function createHighwayHeightFn() {
  return (x, z) => {
    const rx = roadCenterX(z);
    const ry = roadSlopeY(z);
    const dx = x - rx;

    // Flat roadbed, 13 m wide
    if (Math.abs(dx) <= 6.5) return ry;

    // West side (left): flat bays for the culverts and terraces in the rock, then the cliff
    if (dx < -6.5) {
      const dist = -6.5 - dx; // distance west past road edge

      // A flat bay for each culvert
      for (const cz of CULVERT_ZS) {
        const dz = Math.abs(z - cz);
        if (dz < 7.8 && dist < 8.5) {
          return ry;
        }
      }

      // The shelf above the fourth culvert, climbing to the north, with a bank down to the road
      if (z <= -72 && z >= -102 && dist <= 20.5) {
        const top = 3.6 + 5 * clamp((-82 - z) / 10, 0, 1);
        return ry + Math.min(1, dist / 7.5) * top;
      }

      // Flat terraces in the rock for the observers and their men
      for (const lz of LEDGE_ZS) {
        const dz = Math.abs(z - lz);
        if (dz < 11.0 && dist > 6.5 && dist < 17.5) {
          return ry + 4.4;
        }
        if (dz < 11.0 && dist <= 6.5) {
          const u = dist / 6.5;
          return ry + u * 4.4;
        }
      }

      // Push steep cliff wall smoothly back behind culvert bays
      const effectiveDist = Math.max(0, dist - 2.2);
      let wall = ry + Math.pow(effectiveDist, 1.15) * 0.88;
      wall += Math.sin(x * 0.14 + z * 0.09) * 1.1;
      return wall;
    }

    // East side (right): the gorge of the Dras River, then the mountains beyond it
    const eDist = dx - 6.5;
    let h = ry;
    if (eDist < 24) {
      const u = eDist / 24;
      h = ry - u * u * (ry + 11.5);
    } else if (eDist < 42) {
      // Floor of the gorge
      h = -11.5 + Math.sin(z * 0.08 + x * 0.11) * 0.6;
    } else {
      // The far wall
      const rise = eDist - 42;
      h = -11.5 + Math.pow(rise, 1.16) * 0.78 + Math.sin(z * 0.075) * 4.5 + Math.cos(x * 0.09 + z * 0.05) * 2.8;
    }

    // Gentle distant valley backdrop curving north of Dras Camp
    if (z < -134) {
      const nz = -134 - z;
      h = Math.max(h, ry + nz * 0.42 + Math.sin(x * 0.05) * 5.0);
    }
    return h;
  };
}

/* A concrete culvert to shelter in, open to the road, with walls and a roof that stop bullets. */
function createBlastCulvert(world, obstacles, x, y, z, label) {
  const g = createCulvert(label.includes('AID'));

  // Lamp inside
  const lamp = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: KargilGraphics.starFlareTexture(),
      color: label.includes('AID') ? 0xffb866 : 0xffdf99,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  lamp.position.set(0.4, 3.65, 0);
  lamp.scale.setScalar(1.45);
  g.add(lamp);

  g.position.set(x, y, z);
  world.add(g);

  // Walls that overlap, so nothing gets through between them
  for (let oz = -4.5; oz <= 4.5; oz += 1.5) {
    obstacles.push({ x: x - 2.82, z: z + oz, r: 1.05, h: 4.8, y, blocksLOS: true, material: 'rock' });
  }
  [-5.1, 5.1].forEach((sz) => {
    for (let ox = -2.2; ox <= 2.5; ox += 1.15) {
      obstacles.push({ x: x + ox, z: z + sz, r: 0.95, h: 4.8, y, blocksLOS: true, material: 'rock' });
    }
  });
  obstacles.push({
    x,
    z,
    halfW: 3.3,
    halfD: 5.8,
    yMin: y + 3.9,
    yMax: y + 4.9,
    isRoof: true,
    blocksLOS: true,
    material: 'rock',
  });

  return { x, z, halfW: 3.1, halfD: 5.0, label, lamp };
}

function addHighwayRoadAndDetails(world, H, usePbr = true) {
  const roadMat = usePbr
    ? KargilGraphics.asphaltMaterial()
    : new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.92, metalness: 0.04, side: THREE.DoubleSide });
  // One ribbon of tarmac along the whole road
  const roadVerts = [];
  const roadUvs = [];
  const roadIdx = [];
  const halfW = 6.0;
  const step = 2.5;
  let vRoad = 0;
  let roadLen = 0;

  const railPoints = [];
  for (let z = 144; z >= -132; z -= step) {
    const cx = roadCenterX(z);
    const cy = roadSlopeY(z) + 0.09; // flush cleanly just above terrain mesh
    roadVerts.push(cx - halfW, cy, z, cx + halfW, cy, z);
    roadUvs.push(0, roadLen, 1, roadLen);
    roadLen += step;
    if (vRoad > 0) {
      const a = vRoad - 2;
      const b = vRoad - 1;
      const c = vRoad;
      const d = vRoad + 1;
      roadIdx.push(a, c, b, b, c, d);
    }
    vRoad += 2;

    railPoints.push([cx + 5.95, cy, z]);
  }
  world.add(createGuardRail(railPoints));

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  world.add(roadMesh);

  const barriers = [];
  const barrierZs = [110, 68, 52, 16, 2, -32, -50, -86, -100];
  world.add(createBarriers(barrierZs.map((z, i) => {
    const ry = i % 2 === 0 ? 0.12 : -0.15;
    const x = roadCenterX(z) + (i % 2 === 0 ? -4.0 : 3.4);
    for (const off of [-1.15, 0, 1.15]) {
      barriers.push({ x: x + Math.sin(ry) * off, z: z + Math.cos(ry) * off, r: 0.58, h: 1.15 });
    }
    return { x, y: H(x, z) + 0.05, z, ry };
  })));

  world.add(createMilestones([120, 48, -42, -118].map((z) => {
    const x = roadCenterX(z) + 5.2;
    return { x, y: H(x, z), z, rz: Math.sin(z) * 0.05 };
  })));

  return barriers;
}

function syncTruckColliders(t, H) {
  if (!t || !t.colliders) return;
  const yaw = t.mesh.rotation.y;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const offsets = [2.1, 0.0, -2.0]; // Front cab, mid cargo, rear bed
  t.colliders.forEach((col, i) => {
    const off = offsets[i];
    col.x = t.mesh.position.x + fx * off;
    col.z = t.mesh.position.z + fz * off;
    col.y = H(col.x, col.z);
  });
}

const CH2_MAP_SVG = `
  <defs>
    <pattern id="bmap-grid2" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(68,54,34,0.16)" stroke-width="0.9"/>
    </pattern>
    <marker id="bmap-arr2" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#8f291c"/>
    </marker>
  </defs>
  <rect width="680" height="390" fill="#dccda8"/>
  <rect width="680" height="390" fill="url(#bmap-grid2)"/>
  <g fill="none" stroke="rgba(96,74,46,0.4)" stroke-width="1.2">
    <path d="M 20 70 Q 120 120, 140 240 T 90 360"/>
    <path d="M 70 40 Q 170 110, 190 230 T 145 365"/>
    <path d="M 520 55 Q 480 180, 560 350"/>
  </g>
  <path d="M 480 0 Q 505 160, 445 260 T 520 390" fill="none" stroke="#3c7394" stroke-width="14" opacity="0.55"/>
  <text x="515" y="210" font-family="monospace" font-size="11" fill="#214f6b" font-weight="bold">DRAS RIVER</text>
  <path d="M 330 355 C 350 285, 290 215, 345 145 C 375 105, 330 65, 340 35" fill="none" stroke="#3d3e3f" stroke-width="12" stroke-linecap="round"/>
  <path d="M 330 355 C 350 285, 290 215, 345 145 C 375 105, 330 65, 340 35" fill="none" stroke="#d8bd68" stroke-width="1.6" stroke-dasharray="6 5"/>
  <rect x="296" y="294" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <text x="288" y="305" text-anchor="end" font-family="monospace" font-size="10" fill="#2c2419" font-weight="bold">CULVERT 1</text>
  <rect x="292" y="220" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <text x="284" y="231" text-anchor="end" font-family="monospace" font-size="10" fill="#2c2419" font-weight="bold">CULVERT 2</text>
  <rect x="308" y="148" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <text x="300" y="159" text-anchor="end" font-family="monospace" font-size="10" fill="#2c2419" font-weight="bold">CULVERT 3 (ROAD POST, AID)</text>
  <rect x="306" y="88" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <text x="298" y="99" text-anchor="end" font-family="monospace" font-size="10" fill="#2c2419" font-weight="bold">CULVERT 4</text>
  <ellipse cx="182" cy="196" rx="46" ry="22" fill="rgba(165,42,30,0.14)" stroke="#8f291c" stroke-width="1.5" stroke-dasharray="4 3"/>
  <text x="182" y="200" text-anchor="middle" font-family="monospace" font-size="10" fill="#7c1f16" font-weight="bold">OBSERVERS?</text>
  <circle cx="340" cy="36" r="24" fill="rgba(48,66,76,0.22)" stroke="#3e3120" stroke-width="1.5"/>
  <text x="376" y="40" font-family="monospace" font-size="11" fill="#2c2419" font-weight="bold">DRAS</text>
  <rect x="300" y="348" width="60" height="18" rx="3" fill="#3a4c28"/>
  <text x="330" y="361" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#eef1d8" font-weight="bold">START</text>
  <path d="M 380 345 L 365 280" stroke="#8f291c" stroke-width="2" stroke-dasharray="4 3" marker-end="url(#bmap-arr2)"/>
  <text x="414" y="76" font-family="monospace" font-size="11" fill="#7c1f16" font-weight="bold">TOLOLING (ENEMY) ↑</text>
`;

const BOUNDS = { minX: -32, maxX: 18, minZ: -130, maxZ: 144 }; // Where the player can go
const GUARD = ['escort', 'rescue', 'guns']; // While the enemy party above the road is still at work
const WRECK_Z = -26; // Where the first truck ends up
const FIRST_AID = { side: 2.4, z: -18 }; // Its driver, beside the road
const NEST = { side: -16, z: -96, yaw: 0.95 }; // Sees the whole road except the strip along the left wall
const PIT = { side: -17, z: -78, yaw: 0.35 };
const DRAS_Z = -104; // Where the second truck stops

/* Said on the way up, once the player is past z. about: an enemy who has to be alive for it. */
const TALK = [
  { z: 122, lines: [
    [IMRAN, '[STATIC] Still nothing from the 4 Jat patrol near Kaksar, ustad. Six men, and it is two weeks now.', 5.4],
    [THAPA, 'Keep calling them.', 2.4],
  ] },
  { z: 96, lines: [
    [ARJUN, 'How do their shells find us, ustad? The guns are behind the mountain.', 4],
    [THAPA, 'Somebody up there is watching us, with a radio. Take him away and the guns are blind.', 4.6],
  ] },
  { z: 66, about: 'ch2-a1', lines: [[THAPA, 'On the rocks to the left. The one with the radio. Stop him first.', 3.8]] },
];

const DEAD_CREW = [ // Of the Mi-17 lost on 28 May 1999
  ['Sqn Ldr R. Pundir', 'Air Force'],
  ['Flt Lt S. Muhilan', 'Air Force'],
  ['Sgt P.N.V.R. Prasad', 'Air Force'],
  ['Sgt R. Sahu', 'Air Force'],
];

export default {
  id: 'ch02-road-to-dras',
  label: 'CH 2',
  title: 'The Road to Dras',
  date: '28 May 1999',
  atmosphere: 'day',
  fogDensityOverride: 0.0041,
  snowOverride: 900, // A few flurries off the ridges
  windLevel: 0.068,
  windFreq: 380,
  allowEnemyFire: true,
  endingLine: 'Priya’s letter came up with the convoy. The wedding is on the twenty-first of July, and the date cannot be moved.',
  historicalNote:
    'What really happened: from the heights around Tololing the enemy could see the Srinagar–Leh highway and direct shells on to it. The ammunition dump at Kargil was hit on 9 May, and convoys drove at night without headlights. Air strikes began on 26 May. On 28 May 1999 a Mi-17 helicopter was shot down near Tololing by a missile fired from the shoulder. Squadron Leader Rajiv Pundir, Flight Lieutenant S. Muhilan, Sergeant P.N.V.R. Prasad and Sergeant Rajkishore Sahu were killed, and armed helicopters were taken out of the battle. The 4 Jat patrol that Imran keeps calling was real too. Invented for the game: the squad, this convoy, and the enemy party above the road.',

  surfaceAt(x, z) {
    return Math.abs(x - roadCenterX(z)) <= 6 ? 'road' : null;
  },

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, featureHud, input, audio, decals, ballistics } = ctx;
    this._ctx = ctx;

    const segs = quality === 'low' ? 112 : quality === 'high' ? 184 : 156;
    const land = KargilGraphics.terrain(320, 48, segs, {
      snowLine: 18.0,
      erosionSteps: quality === 'low' ? 6 : 12,
      heightFn: createHighwayHeightFn(),
      usePbr: quality !== 'low',
      crags: { ...BOUNDS, maxX: 62 },
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._H = H;

    atmosphere.apply('day', {
      heightAt: H,
      quality,
      fogDensityOverride: this.fogDensityOverride,
      fogBaseY: 0.0,
      snowOverride: this.snowOverride,
    });

    world.add(KargilGraphics.horizonPeaks(360, 175));
    world.add(KargilGraphics.screeRocks(H, quality === 'low' ? 140 : 380, 220, (x, z) => Math.abs(x - roadCenterX(z)) < 13));
    world.add(KargilGraphics.junipers(H, quality === 'low' ? 12 : 34, 150, 12, (x, z) => Math.abs(x - roadCenterX(z)) < 14 || x < roadCenterX(z) - 8));
    // The Dras River in the gorge to the east
    const riverGeo = new THREE.PlaneGeometry(340, 26, 56, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
    const river = KargilGraphics.glacialWater(riverGeo, {
      flowDir: new THREE.Vector2(0.0, 1.0),
      speed: 1.15,
      deepColor: 0x163242,
      shallowColor: 0x4f8aa0,
    });
    river.position.set(34, -10.8, 0);
    world.add(river);
    // Tololing beyond Dras
    this._tololing = KargilGraphics.massif([
      { x: -64, z: -212, r: 78, h: 78 },
      { x: -14, z: -232, r: 92, h: 104 },
      { x: 38, z: -222, r: 76, h: 86 },
      { x: 92, z: -206, r: 80, h: 70 },
      { x: -108, z: -196, r: 70, h: 64 },
    ], { snowY: 48, seed: 1.3 });
    world.add(this._tololing);
    this.air = new AirSupport(world, audio, combat, H);
    this._chetak = this.air.add('chetak', { medical: true });
    this._mi17 = this.air.add('mi17', { armed: true });
    // Boulders and grass either side of the valley, clear of the road, shelters and river
    const riverside = { minX: BOUNDS.minX, maxX: 62, minZ: BOUNDS.minZ, maxZ: BOUNDS.maxZ };
    world.add(KargilGraphics.crags(H, { inner: riverside, area: 320, n: quality === 'low' ? 14 : 44, mat: KargilGraphics.rockMaterial(18.0, quality !== 'low') }));
    if (quality !== 'low') {
      world.add(KargilGraphics.grass(H, quality === 'high' ? 1500 : 800, 230, 17, (x, z, y) => Math.abs(x - roadCenterX(z)) < 7.5 || x < roadCenterX(z) - 12 || y < -9));
    }

    const barrierObs = addHighwayRoadAndDetails(world, H, quality !== 'low');
    try {
      const sx = roadCenterX(124);
      world.add(placeOnTerrain(createAsset('gas_can', 0.5), H, sx - 4.8, 124, 0.35));
      world.add(placeOnTerrain(createAsset('propane_tank', 0.72), H, sx - 4.1, 125.2, -0.4));
    } catch {}
    const obstacles = barrierObs.map((b) => ({
      x: b.x,
      z: b.z,
      r: b.r,
      h: b.h,
      y: H(b.x, b.z),
      blocksLOS: true,
      material: 'rock',
    }));

    this._culverts = CULVERT_ZS.map((cz, idx) => {
      const label = idx === 2 ? 'CULVERT 3 (AID)' : `CULVERT ${idx + 1}`;
      const cx = roadCenterX(cz) - 7.8;
      return createBlastCulvert(world, obstacles, cx, H(cx, cz), cz, label);
    });
    this._aidPos = at(this._culverts[2].x + 0.5, H(this._culverts[2].x + 0.5, this._culverts[2].z), this._culverts[2].z);

    // The road post's launcher and four rounds in the third culvert, more rounds in the fourth
    this._crates = [[this._culverts[2], -2.2], [this._culverts[3], 1.6]].map(([cv, dz]) => {
      const x = cv.x + 1.1;
      const z = cv.z + dz;
      const ring = new THREE.Mesh(
        KargilGraphics.markerGeometry(1.3).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0xff9f38, transparent: true, opacity: 0.5, depthWrite: false })
      );
      ring.position.set(x, H(x, z) + 0.12, z);
      world.add(placeOnTerrain(createAsset('crate'), H, x, z, 0.2), ring);
      return { x, z, ring, used: false };
    });

    // Low stone walls for the enemy on the two rock terraces
    LEDGE_ZS.forEach((lz) => {
      const lx = roadCenterX(lz) - 16.5;
      world.add(placeOnTerrain(createAsset('sandbagWall', 6, 2), H, lx + 1.8, lz, Math.PI * 0.5));
    });

    const mapX = roadCenterX(132) - 4.8;
    world.add(placeOnTerrain(createAsset('crate'), H, mapX, 132, 0.2));
    world.add(placeOnTerrain(createAsset('radio'), H, mapX, 132, 0.2, 0.45));
    this._mapPos = at(mapX, H(mapX, 132), 132);

    world.add(placeOnTerrain(createAsset('tent'), H, roadCenterX(-124) - 8.5, -124, 1.3));
    // Village houses behind the camp, past the edge of the playable area
    [[-15, -139, 0.12], [-6.5, -142, -0.06], [9.5, -140, -0.16]].forEach(([dx, z, ry], i) => {
      const x = roadCenterX(z) + dx;
      world.add(placeOnTerrain(createHut(i), H, x, z, ry, 0.35));
    });
    world.add(placeOnTerrain(createAsset('sandbagWall', 8, 3), H, roadCenterX(-118) + 3.2, -118, 0.1));
    this._flag = placeOnTerrain(createAsset('flag'), H, roadCenterX(-123) + 5.8, -123, 0);
    world.add(this._flag);
    const campLamp = new THREE.PointLight(0xffb86c, 9.5, 24);
    campLamp.position.set(roadCenterX(-122) - 4.2, H(roadCenterX(-122) - 4.2, -122) + 2.6, -122);
    world.add(campLamp);

    // Our two guns at Dras, pointed at Tololing. They wait for the shells on the second truck
    this._guns = [[3.6, -127], [-3.4, -128.5]].map(([side, z]) => {
      const x = roadCenterX(z) + side;
      const gun = placeOnTerrain(createHowitzer(), H, x, z, Math.PI);
      gun.userData.barrelPivot.rotation.x = -0.72;
      world.add(gun);
      obstacles.push({ x, z, r: 1.3, h: 1.6, y: H(x, z), blocksLOS: true, material: 'metal' });
      return gun;
    });

    // Rations, shells, and medical stores with the mail
    this._trucks = ['mail', 'ammo', 'med'].map((variant, i) => {
      const mesh = createTruck(variant);
      world.add(mesh);
      const z = 122 + i * 11.5;
      const colliders = [0, 1, 2].map(() => { // Cab, middle and rear
        const col = { x: 0, z, r: 1.48, h: 3.15, y: 0, blocksLOS: true, material: 'metal', moving: true };
        obstacles.push(col);
        return col;
      });
      return { mesh, z, speed: 0, disabled: false, colliders };
    });
    this.truckHit = false;
    for (const t of this._trucks) this._placeTruck(t);
    this._convoyIntegrity = 100;
    this._truckFireLight = new THREE.PointLight(0xff7722, 0, 16);
    world.add(this._truckFireLight);
    this._fire = null;

    // The party above the road
    const dugIn = (Kind, { side, z, yaw }) => new Kind({ world, heightAt: H, x: roadCenterX(z) + side, z, yaw });
    this._nest = dugIn(MachineGunNest, NEST);
    this._pit = dugIn(MortarPit, PIT);
    obstacles.push(...this._nest.colliders());

    // People. The officer, the radio man and the medic ride on the trucks once they start
    const person = (who, weapon) => {
      const mesh = createSoldier(who, weapon);
      mesh.visible = false;
      world.add(mesh);
      return mesh;
    };
    this._joseph = person('joseph', 'insas');
    this._rao = person('rao', 'insas');
    this._imran = person('imran', 'insas');
    this._driver = person('driver');
    this._gunners = [person('sepoy', 'insas'), person('sepoy', 'insas'), person('sepoy', 'insas')];
    this._people = [this._joseph, this._rao, this._imran, this._driver, ...this._gunners];
    this.time = 0;
    this._put(this._joseph, roadCenterX(132) - 3.2, 132, 0.3);
    this._put(this._rao, roadCenterX(133) + 2.8, 133, 0.45);
    this._put(this._imran, roadCenterX(131) + 3.8, 131, -0.5, 'radio');

    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: BOUNDS,
      maxHealth: 100,
      magSize: 20,
      reserve: 80,
      grenades: 2,
    });
    player.reset({ x: roadCenterX(136) + 3.8, z: 136, yaw: 0.08 });
    player.smokeGrenades = 3;

    this.launcher = new RocketLauncher({
      world, player, audio, ballistics, heightAt: H,
      targets: [this._nest, this._pit],
      onImpact: (pos) => {
        combat.applyExplosionDamage(pos, 9, 110, player, 1.7);
        this._blastAt(pos, 5);
      },
    });
    player.onRocketFire = (origin, dir) => this.launcher.fire(origin, dir);

    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    squad.configure({ heightAt: H, obstacles, coverNodes });
    const thapaAlly = squad.spawnAlly({
      id: 'thapa',
      role: 'thapa',
      x: roadCenterX(131) + 1.8,
      z: 131,
      ry: Math.PI,
      followOffset: { x: 2.2, z: -3.2 },
    });
    thapaAlly.mode = 'follow';
    this._thapa = thapaAlly.mesh;

    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => {
        combat.applyExplosionDamage(pos, radius, dmg, player);
        this._blastAt(pos, 4.5);
      },
    });

    combat.configure({
      heightAt: H,
      obstacles,
      coverNodes,
      reinforcementSpawns: [
        { x: roadCenterX(50) - 18.2, z: 50 },
        { x: roadCenterX(-14) - 18.2, z: -14 },
      ],
      maxReinforcementWaves: 2,
    });
    combat.setDifficulty(ctx.difficulty || 'kargil');

    // Two observers with radios, each with men to protect him
    combat.spawnEnemy({ id: 'ch2-a1', role: 'caller', x: roadCenterX(50) - 18.2, z: 50, range: 110 });
    combat.spawnEnemy({ id: 'ch2-a2', role: 'rifleman', x: roadCenterX(55) - 18.2, z: 55, range: 105 });
    combat.spawnEnemy({ id: 'ch2-a3', role: 'flanker', x: roadCenterX(42) - 4.2, z: 42, range: 95 });
    combat.spawnEnemy({ id: 'ch2-b1', role: 'caller', x: roadCenterX(-14) - 18.2, z: -14, range: 110 });
    combat.spawnEnemy({ id: 'ch2-b2', role: 'gunner', x: roadCenterX(-19) - 18.2, z: -19, range: 115 });
    combat.spawnEnemy({ id: 'ch2-b3', role: 'rifleman', x: roadCenterX(-5) - 4.2, z: -5, range: 95 });
    combat.spawnEnemy({ id: 'ch2-b4', role: 'flanker', x: roadCenterX(-38) - 4.2, z: -38, range: 95 });
    this._nest.spawnCrew(combat);
    this._pit.spawnCrew(combat);

    this.artillery = new ArtillerySystem(featureHud, world, player, audio, decals);
    this.artillery.configure({
      heightAt: H,
      shelters: this._culverts,
      barriers: barrierObs,
      onImpact: (pos, radius) => {
        combat.spawnExplosion(pos.x, pos.y, pos.z, 1.35);
        for (const t of this._trucks) {
          if (t.disabled || Math.hypot(t.mesh.position.x - pos.x, t.mesh.position.z - pos.z) > radius + 4.5) continue;
          this._convoyIntegrity = Math.max(18, this._convoyIntegrity - (ctx.difficulty === 'standard' ? 6 : 11));
          this.artillery.setConvoyIntegrity(this._convoyIntegrity);
        }
      },
    });
    this.carry = new CarryFeature(world, player, input, hud, audio);
    this.briefingMap = new BriefingMap(featureHud, input, audio);
    this.notebook = new NotebookCard(featureHud, audio);

    this.phase = 'intro'; // intro | escort | rescue | guns | push | ending | done
    this.mapChecked = false;
    this.driverRescued = false;
    this.armed = false; // Arjun has the launcher
    this.talked = 0; // How much of TALK has been said
    this.barrageTimer = 7;
    this.warnCd = 0;
    this.eyes = null; // Observers still alive
    this.nearDras = false;
    this._setStage();

    checkpoints.add({ id: 'cp-convoy-start', label: 'Start of the convoy', x: roadCenterX(128), z: 128, heightAt: H, isStart: true });
    checkpoints.add({ id: 'cp-culvert-mid', label: 'Culvert 2', x: roadCenterX(40), z: 40, radius: 5.5, heightAt: H });
    checkpoints.captureSnapshot('cp-convoy-start', player, combat, { ...this.getCheckpointData(), phase: 'escort' });

    hud.setChapterMeta('CH 2 · THE ROAD TO DRAS', 'Srinagar–Leh highway, 28 May 1999', '');
    compass.setObjective({ label: 'DRAS', x: roadCenterX(-122), z: -122 });
    this._playIntro(ctx);
  },

  /* ---------------------------------------------------------------- who and what is where */

  /* Puts somebody somewhere, in a pose he keeps until he is moved again. */
  _put(mesh, x, z, yaw, stance = 'idle') {
    mesh.visible = true;
    mesh.position.set(x, this._H(x, z), z);
    mesh.rotation.set(0, yaw, 0);
    mesh.userData.stance = stance;
    mesh.userData.setPose(stance, this.time, 0.2); // Straight into it
  },

  /* The line the trucks drive on. They swing out to the left round the wreck. */
  _laneX(z) {
    return roadCenterX(z) - (this.truckHit ? 1.7 * (1 - smoothstep(Math.abs(z - WRECK_Z), 6, 16)) : 0);
  },

  _placeTruck(t) {
    const x = this._laneX(t.z);
    t.mesh.position.set(x, this._H(x, t.z) + 0.09, t.z); // On the tarmac, which lies above the ground
    t.mesh.rotation.set(0, Math.atan2(this._laneX(t.z - 2) - x, -2), 0);
    syncTruckColliders(t, this._H);
  },

  /* The first truck swings off the road into the barrier. k: how far through that it is, 0 to 1. */
  _swerve(k, z = WRECK_Z + 3.3 * (1 - k)) {
    const lead = this._trucks[0];
    const x = roadCenterX(z) + 2.9 * k * k;
    lead.z = z;
    lead.mesh.position.set(x, this._H(x, z) + 0.09, z);
    lead.mesh.rotation.set(-0.05 * k, Math.atan2(roadCenterX(z - 2) - roadCenterX(z), -2) - 0.34 * k, -0.18 * k);
    syncTruckColliders(lead, this._H);
  },

  _wreckFirstTruck(combat) {
    this._swerve(1);
    if (this._fire) return;
    const { mesh } = this._trucks[0];
    mesh.updateWorldMatrix(true, false);
    const engine = mesh.localToWorld(at(0, 1.7, 2.3));
    combat.addSmokeWisp(engine, { burning: true });
    this._fire = combat.smokeWisps.at(-1);
    this._truckFireLight.position.copy(engine).y += 0.7;
  },

  /* Everybody and every marker in the place they have in this phase. */
  _setStage() {
    const cv = this._culverts[2];
    const waiting = this.phase === 'push' && this._trucks[2].z > -14;
    if (this.phase !== 'intro') for (const m of this._people) m.visible = false; // On the trucks
    if (this.phase === 'rescue') this._put(this._joseph, this._aidPos.x, this._aidPos.z, Math.PI / 2, 'wave');
    if (this.phase === 'guns' || waiting) {
      this._put(this._driver, cv.x - 0.7, cv.z + 0.7, 1.4, 'wounded');
      this._put(this._joseph, cv.x + 0.3, cv.z + 1.7, -2.3, 'crouch');
      this._put(this._rao, cv.x + 1.9, cv.z - 3.7, 2.2, 'crouch');
    }
    const found = this.phase === 'guns';
    for (const p of [this._nest, this._pit]) p.ring.visible = found && p.alive;
    for (const c of this._crates) c.ring.visible = found && !c.used;
  },

  _posePeople(dt, inScene, player) {
    for (const m of this._people) {
      if (!m.visible || (m === this._driver && this.carry.carrying)) continue;
      m.userData.setPose(m.userData.stance, this.time, dt);
    }
    if (!inScene) return;
    for (const m of [this._thapa, player.mesh]) if (m.userData.stance) m.userData.setPose(m.userData.stance, this.time, dt);
  },

  /* Thapa and Arjun belong to the scene until it ends. */
  _playScene(ctx, shots, onComplete) {
    ctx.cutscene.play(shots, {
      onComplete: () => {
        this._thapa.userData.stance = ctx.player.mesh.userData.stance = null;
        this.notebook.close();
        onComplete();
      },
    });
  },

  /* ---------------------------------------------------------------- the story */

  _playIntro(ctx) {
    const { audio, hud } = ctx;
    const rx = roadCenterX(132);
    const sy = this._H(rx, 132);
    const tx = this._thapa.position.x;
    this._playScene(ctx, [
      {
        duration: 6.4,
        fov: 48,
        fromPos: at(rx + 16.0, sy + 6.8, 146),
        toPos: at(rx + 13.5, sy + 5.4, 134),
        fromLook: at(rx, sy + 2.0, 126),
        toLook: at(rx, sy + 1.8, 122),
        speaker: 'Battalion HQ (Radio)',
        text: '[STATIC] The dump at Kargil was hit on the ninth, and the guns at Dras are nearly out of shells. Three trucks are ready. They have to reach Dras today.',
        onStart: () => {
          audio.play('radioCall');
          this.briefingMap.showCutsceneOverlay({
            kicker: 'SRINAGAR–LEH HIGHWAY · 28 MAY 1999',
            title: 'THREE TRUCKS TO DRAS',
            svgInner: CH2_MAP_SVG,
            steps: [
              'Walk up the road with the trucks: rations, shells, medical stores.',
              'When a shell whistles, get into a <strong>culvert</strong>.',
              'Somebody above the road is directing the shells. Find his radio.',
            ],
          });
        },
      },
      {
        duration: 6.4,
        fov: 44,
        fromPos: at(rx + 6.6, sy + 2.15, 136.5),
        toPos: at(rx + 5.4, sy + 1.85, 134.8),
        fromLook: at(rx + 2.8, sy + 1.45, 133),
        toLook: at(rx + 2.8, sy + 1.48, 133),
        speaker: RAO,
        text: 'Convoys on this road move at night, with their lamps off. We cannot wait for night. Their observers on Tololing will see us, and they will call shells on to the road.',
      },
      {
        duration: 4.4,
        fov: 40,
        fromPos: at(tx + 1.5, sy + 1.7, 128.1),
        toPos: at(tx + 1.2, sy + 1.62, 128.4),
        fromLook: at(tx, sy + 1.45, 131),
        toLook: at(tx, sy + 1.47, 131),
        speaker: THAPA,
        text: 'The doctor gave me thirty days. I took twenty. They needed the bed.',
        onStart: () => {
          this.briefingMap.hideCutsceneOverlay();
          this._thapa.userData.stance = 'idle';
          ctx.player.mesh.userData.stance = 'idle';
        },
      },
      {
        duration: 4.5,
        fov: 44,
        fromPos: at(rx - 5.4, sy + 2.0, 137.0),
        toPos: at(rx - 4.6, sy + 1.75, 135.4),
        fromLook: at(rx - 3.2, sy + 1.35, 132),
        toLook: at(rx - 3.2, sy + 1.38, 132),
        speaker: JOSEPH,
        text: 'Stay close to the concrete culverts when those shells whistle, Arjun. I will set up triage behind the trucks if anyone drops.',
      },
    ], () => {
      this.briefingMap.hideCutsceneOverlay();
      this.phase = 'escort';
      this._setStage();
      this.artillery.setEnabled(true);
      this.artillery.setConvoyIntegrity(this._convoyIntegrity);
      hud.queueSubtitle(THAPA, 'Keep to the left, close to the wall. When you hear a shell coming, get into a culvert.', 4.4);
      ctx.input.requestPointerLock();
    });
  },

  _playTruckHit(ctx) {
    const { audio, hud, combat, checkpoints, player } = ctx;
    this.truckHit = true;
    this.artillery.clearShells();
    const lead = this._trucks[0];
    lead.disabled = true;
    const tx = roadCenterX(WRECK_Z);
    const ty = this._H(tx, WRECK_Z);
    const dx = roadCenterX(FIRST_AID.z) + FIRST_AID.side;
    const dz = FIRST_AID.z;
    const dy = this._H(dx, dz);
    const aid = this._aidPos;
    let burst = false;
    let shown = 0;

    this._playScene(ctx, [
      {
        duration: 3.8,
        fov: 46,
        fromPos: at(tx + 15.0, ty + 5.6, WRECK_Z + 10),
        toPos: at(tx + 11.8, ty + 4.2, WRECK_Z + 5),
        fromLook: at(tx, ty + 1.8, WRECK_Z + 4),
        toLook: at(tx + 1.5, ty + 1.5, WRECK_Z),
        speaker: IMRAN,
        text: '[STATIC] First truck is hit. It is on fire.',
        onStart: () => audio.play('mortarWhistle'),
        onUpdate: (_t, lt) => {
          if (lt < 0.9) { // Still rolling
            this._swerve(0, WRECK_Z + 6 - lt * 3);
            return;
          }
          if (!burst) {
            burst = true;
            const x = tx + 0.6;
            audio.play('grenadeBoom', { pos: { x, y: ty, z: WRECK_Z - 2 } });
            combat.spawnExplosion(x, ty + 0.4, WRECK_Z - 2, 1.4);
          }
          const k = Math.min(1, (lt - 0.9) / 1.1);
          if (k < 1) this._swerve(1 - (1 - k) ** 2);
          else this._wreckFirstTruck(combat);
        },
      },
      {
        duration: 5.0,
        fov: 40,
        fromPos: at(dx + 3.4, dy + 1.5, dz + 3.2),
        toPos: at(dx + 2.7, dy + 1.2, dz + 2.5),
        fromLook: at(dx, dy + 0.55, dz),
        toLook: at(dx - 0.1, dy + 0.6, dz),
        speaker: 'Convoy Driver',
        text: 'My leg… I cannot stand on it. Is the next truck all right? That one has the shells.',
        onStart: () => {
          this._wreckFirstTruck(combat);
          this._put(this._driver, dx, dz, 0.9, 'wounded');
        },
        onUpdate: (_t, lt) => { // Tracers strike the road behind him
          const t = lt - 2.4;
          if (t >= 0) this._nest.show(at(dx - 5.4, dy + 0.1, dz - 4.4), at(dx - 1.6, dy + 0.1, dz - 2.6), t, shown, combat);
          shown = Math.max(0, t);
        },
      },
      {
        duration: 5.0,
        fov: 42,
        fromPos: at(aid.x + 6.9, aid.y + 1.75, aid.z - 4.6),
        toPos: at(aid.x + 5.4, aid.y + 1.6, aid.z - 3.2),
        fromLook: at(aid.x + 0.3, aid.y + 1.35, aid.z),
        toLook: at(aid.x + 0.2, aid.y + 1.35, aid.z),
        speaker: JOSEPH,
        text: 'Smoke first, Arjun. Then tie his leg and bring him to me, in the third culvert.',
        onStart: () => this._put(this._joseph, aid.x, aid.z, 1.9, 'wave'),
      },
    ], () => {
      this.phase = 'rescue';
      this._wreckFirstTruck(combat);
      this._setStage();
      this._startDriverCarry(ctx);
      checkpoints.captureSnapshot('cp-driver', player, combat, this.getCheckpointData());
      hud.showToast('Throw smoke [T]. Then hold [E] beside the driver to tie his leg', 4.8);
      ctx.input.requestPointerLock();
    });
  },

  _startDriverCarry(ctx) {
    const x = roadCenterX(FIRST_AID.z) + FIRST_AID.side;
    this._driver.visible = true;
    this.carry.start({
      mesh: this._driver,
      pos: at(x, this._H(x, FIRST_AID.z), FIRST_AID.z),
      label: 'the driver',
      dropoffPos: this._aidPos.clone(),
      dropoffRadius: 5.2,
      requireBandage: true,
      bandageDuration: 2.0,
      onBandaged: () => ctx.hud.queueSubtitle(ARJUN, 'I have you, brother. Hold on to my collar.', 3),
      onDelivered: () => {
        this.driverRescued = true;
        ctx.audio.play('checkpoint');
        ctx.hud.queueSubtitle(JOSEPH, 'Good. The bleeding has stopped. He goes on the medical truck as soon as the road is open.', 4.4);
        if (this._nest.alive || this._pit.alive) this._playGunsFound(ctx);
        else this._openRoad(ctx);
      },
    });
  },

  /* Thapa finds the machine gun and Rao the mortar. */
  _playGunsFound(ctx) {
    const { combat, player, checkpoints } = ctx;
    const nest = this._nest.pos;
    const pit = this._pit.pos;
    const cv = this._culverts[2];
    const cy = this._H(cv.x, cv.z);
    this.phase = 'guns';
    this._setStage();
    for (const p of [this._nest, this._pit]) p.ring.visible = false; // Not in the picture

    // Thapa at the outer corner of the culvert, looking up the road; Arjun inside, by the crate
    const tx = cv.x + 4.3;
    const tz = cv.z - 5.6;
    this._put(this._thapa, tx, tz, Math.atan2(nest.x - tx, nest.z - tz), 'crouch');
    this._put(player.mesh, cv.x + 0.1, cv.z - 1.5, 0.9, 'crouch');
    const eastX = roadCenterX(-84) + 7.6;
    const burst = [at(roadCenterX(-50) + 3, this._H(roadCenterX(-50), -50) + 0.1, -50), at(roadCenterX(-36) + 1, this._H(roadCenterX(-36), -36) + 0.1, -36)];
    let shown = 0;
    let bombs = 0;

    this._playScene(ctx, [
      {
        duration: 5.6,
        fov: 38,
        fromPos: at(tx + 1.7, cy + 1.75, tz + 4.0),
        toPos: at(tx + 1.5, cy + 1.6, tz + 3.2),
        fromLook: at(tx - 0.6, cy + 1.7, tz - 4),
        toLook: at(tx - 2.6, cy + 3.0, tz - 14),
        speaker: THAPA,
        text: 'There, above the fourth culvert. A heavy machine gun. They came down from the ridge in the night.',
        onUpdate: (_t, lt) => {
          const t = lt - 2;
          if (t >= 0) this._nest.show(burst[0], burst[1], t, shown, combat);
          shown = Math.max(0, t);
        },
      },
      {
        duration: 6.4,
        fov: 36,
        fromPos: at(eastX, nest.y + 1.6, -86),
        toPos: at(eastX + 1, nest.y + 0.6, -82),
        fromLook: at(nest.x, nest.y + 1.1, nest.z),
        toLook: at(pit.x, pit.y + 0.8, pit.z),
        speaker: RAO,
        text: 'And the mortar that hit the truck. Nothing gets past until both are gone, and no helicopter can land for the driver.',
        onStart: () => { shown = 0; },
        onUpdate: (_t, lt) => {
          const t = lt - 0.3;
          if (t >= 0 && t < 2) this._nest.show(burst[1], burst[0], t, shown, combat);
          shown = Math.max(0, t);
          if (bombs < 2 && lt > 3.4 + bombs * 1.3) {
            bombs += 1;
            this._pit.flash(combat);
          }
        },
      },
      {
        duration: 5.0,
        fov: 44,
        fromPos: at(cv.x + 6.6, cy + 1.75, cv.z - 0.9),
        toPos: at(cv.x + 6.0, cy + 1.6, cv.z - 0.7),
        fromLook: at(cv.x + 0.4, cy + 0.85, cv.z + 1.2),
        toLook: at(cv.x + 0.5, cy + 0.8, cv.z + 0.1),
        speaker: JOSEPH,
        text: 'The road post left a rocket launcher in this culvert. Take it, Arjun. I stay with him.',
      },
    ], () => {
      this._setStage();
      checkpoints.captureSnapshot('cp-guns', player, combat, this.getCheckpointData());
      ctx.hud.showToast('Take the rocket launcher [E]', 3.6);
      ctx.input.requestPointerLock();
    });
  },

  /* Anything of theirs within `reach` metres of an explosion is finished. */
  _blastAt(pos, reach) {
    for (const p of [this._nest, this._pit]) if (p.alive && p.pos.distanceTo(pos) < reach) this._silence(p, true);
  },

  _silence(p, blown) {
    const { combat, decals, player, hud } = this._ctx;
    p.silence(combat, blown);
    if (blown) {
      decals.stampCrater(p.pos.x, p.pos.z, 2);
      player.addShake(0.4);
    }
    if (this._nest.alive || this._pit.alive) {
      hud.queueSubtitle(THAPA, p === this._nest ? 'The machine gun has stopped. Now the mortar.' : 'That is the mortar. Now the machine gun.', 3.4);
    } else if (this.phase === 'guns') this._openRoad(this._ctx);
  },

  _openRoad(ctx) {
    this.phase = 'push';
    this.artillery.clearShells();
    this._setStage();
    ctx.audio.play('checkpoint');
    ctx.hud.queueSubtitle(IMRAN, '[STATIC] The road is open. The trucks are moving.', 3.6);
    ctx.checkpoints.captureSnapshot('cp-road-open', ctx.player, ctx.combat, this.getCheckpointData());
  },

  /* Afternoon and evening in Dras, 28 May: the shells arrive, the Mi-17 is lost, the letter comes. */
  _playEndingScene(ctx) {
    if (this.phase === 'ending' || this.phase === 'done') return;
    this.phase = 'ending';
    this.artillery.clearShells();
    this.artillery.setEnabled(false);
    const { atmosphere, audio, combat, player } = ctx;
    const gx = roadCenterX(-122);
    const gy = this._H(gx, -122);
    this._setStage();
    this._trucks.forEach((t, i) => {
      if (t.disabled) return;
      t.z = DRAS_Z + (i - 1) * 10.5;
      this._placeTruck(t);
    });
    this._put(this._thapa, gx - 5.6, -119.5, 0.8);
    this._put(player.mesh, gx - 4.6, -120.9, 0.5);
    this._put(this._rao, gx - 3.0, -121.4, 0.4);
    this._put(this._imran, gx - 7.2, -122.4, 0.9, 'radio');
    this._put(this._joseph, gx + 8.2, -109.2, 1.2, 'wave');
    this._put(this._gunners[0], roadCenterX(-126) + 5.6, -125.6, Math.PI);
    this._put(this._gunners[1], roadCenterX(-126) + 1.9, -125.2, 2.8, 'brace');
    this._put(this._gunners[2], roadCenterX(-127) - 5.4, -127, 2.4, 'brace');

    // The Chetak off the road shoulder, out over the gorge
    const liftFrom = at(gx + 15, gy + 1.6, -112);
    const liftTo = at(gx + 62, gy + 25, -84);
    // The Mi-17's run at the crest, and the missile that finds it
    const runFrom = at(62, gy + 32, -128.4);
    const runTo = at(12.6, gy + 36, -169.6);
    const crest = at(-14, gy + 32, -192);
    const missileFrom = at(-46, gy + 20, -176);
    let fired = 0;
    let rockets = 0;
    let missileAway = false;
    const strikeRun = (t) => {
      this._mi17.fly(runFrom, runTo, t, 7.5);
      while (rockets < 12 && t > 1.6 + rockets * 0.24) {
        const spread = at((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 9, 0);
        this.air.fireRocket(this._mi17, rockets, spread.add(crest), this._tololing);
        rockets += 1;
      }
    };
    let strikeT = 0; // Carries the run across the cut
    const evening = () => atmosphere.blendTo('goldenHour', 1);

    this._playScene(ctx, [
      {
        duration: 5.0,
        fov: 48,
        fromPos: at(gx + 12.5, gy + 5.4, -109),
        toPos: at(gx + 10.4, gy + 4.2, -113),
        fromLook: at(gx + 0.5, gy + 1.8, -125),
        toLook: at(gx, gy + 1.8, -127),
        speaker: IMRAN,
        text: '[STATIC] The shells are off the truck. Dras has its guns back.',
        onStart: () => audio.play('radioCall'),
        onUpdate: (_t, lt) => {
          while (fired < 2 && lt > 1.8 + fired * 1.1) {
            const gun = this._guns[fired];
            fireHowitzer(gun, combat.particles);
            audio.play('explosion', { pos: gun.position });
            fired += 1;
          }
        },
      },
      {
        duration: 5.4,
        fov: 52,
        fromPos: at(gx + 4.4, gy + 2.1, -102.5),
        toPos: at(gx + 4.0, gy + 2.5, -101.5),
        fromLook: at(gx + 15, gy + 3.2, -112),
        toLook: at(gx + 34, gy + 12, -101),
        speaker: JOSEPH,
        text: 'There goes the Chetak with our driver. He will be in a hospital bed before dark, and he will keep that leg.',
        onUpdate: (_t, lt) => this._chetak.fly(liftFrom, liftTo, Math.max(0, lt - 0.8), 5.4, 'leave'),
      },
      {
        duration: 5.6,
        fov: 46,
        fromPos: at(gx + 10.5, gy + 3.4, -106),
        toPos: at(gx + 9.0, gy + 3.8, -107.5),
        fromLook: at(48, gy + 29, -124),
        toLook: at(8, gy + 36, -168),
        speaker: IMRAN,
        text: '[STATIC] Look up. The Air Force is going in on Tololing.',
        onStart: () => audio.play('radioCall'),
        onUpdate: (_t, lt) => {
          strikeT = lt;
          strikeRun(lt);
          this.air.watch(ctx.camera, this._mi17, crest, 0.2 + 0.25 * Math.min(1, lt / 5));
        },
      },
      {
        duration: 6.4,
        fov: 40,
        fromPos: at(gx + 9.0, gy + 3.8, -107.5),
        toPos: at(gx + 8.4, gy + 4.0, -108.5),
        fromLook: at(6, gy + 36, -166),
        toLook: at(2, gy + 28, -172),
        speaker: RAO,
        text: 'Missile! Break off, break off!',
        onUpdate: (_t, lt) => {
          strikeRun(strikeT + lt);
          if (!missileAway) {
            missileAway = true;
            this.air.fireMissile(missileFrom, this._mi17);
          }
          this.air.watch(ctx.camera, this._mi17);
        },
      },
      {
        duration: 4.2,
        fov: 44,
        fromPos: at(gx + 7.4, gy + 2.6, -110),
        toPos: at(gx + 7.0, gy + 2.8, -110.8),
        fromLook: at(-8, gy + 24, -180),
        toLook: at(-12, gy + 28, -190),
        speaker: RAO,
        text: 'There were four men in that helicopter.',
        onUpdate: () => this.air.watch(ctx.camera, this._mi17),
      },
      {
        duration: 5.6,
        fov: 40,
        fromPos: at(gx - 0.9, gy + 1.7, -117.3),
        toPos: at(gx - 1.3, gy + 1.62, -118.0),
        fromLook: at(gx - 3.1, gy + 1.45, -121.4),
        toLook: at(gx - 3.1, gy + 1.45, -121.4),
        speaker: RAO,
        text: 'The Air Force has sent the names. And no more helicopters over Tololing. From now on the infantry climbs.',
        onStart: () => {
          evening();
          this._mi17.hide();
          this._put(this._thapa, gx - 5.6, -119.5, 0.8, 'write');
        },
      },
      {
        duration: 7.4,
        fov: 38,
        fromPos: at(gx - 2.6, gy + 1.5, -116.6),
        toPos: at(gx - 3.1, gy + 1.35, -117.1),
        fromLook: at(gx - 5.0, gy + 0.95, -119.6),
        toLook: at(gx - 4.9, gy + 0.9, -119.6),
        speaker: THAPA,
        text: 'Squadron Leader Pundir. Flight Lieutenant Muhilan. Sergeant Prasad. Sergeant Sahu.',
        onStart: () => this.notebook.open('Tololing, 28 May 1999'),
        onUpdate: (_t, lt) => this.notebook.writeOver(DEAD_CREW, lt, 0.5, 1.5),
      },
      {
        duration: 3.2,
        fov: 38,
        fromPos: at(gx - 6.6, gy + 1.8, -117.8),
        toPos: at(gx - 6.4, gy + 1.75, -118.0),
        fromLook: at(gx - 4.6, gy + 1.45, -120.9),
        toLook: at(gx - 4.6, gy + 1.45, -120.9),
        speaker: ARJUN,
        text: 'They were not our men, ustad.',
        onStart: () => this._put(player.mesh, gx - 4.6, -120.9, -0.6),
      },
      {
        duration: 5.0,
        fov: 34,
        fromPos: at(gx - 3.4, gy + 1.4, -117.2),
        toPos: at(gx - 3.7, gy + 1.3, -117.6),
        fromLook: at(gx - 5.5, gy + 0.95, -119.5),
        toLook: at(gx - 5.5, gy + 0.95, -119.5),
        speaker: THAPA,
        text: 'They were over that ridge because of us. That makes them ours.',
      },
      {
        duration: 3.8,
        fov: 38,
        fromPos: at(gx - 4.8, gy + 1.9, -115.5),
        toPos: at(gx - 3.9, gy + 1.65, -117.2),
        fromLook: at(gx - 1.5, gy + 1.35, -120.5),
        toLook: at(gx - 1.5, gy + 1.35, -120.5),
        speaker: ARJUN,
        text: 'A letter… from Chandigarh. Priya tied it with red thread.',
        onStart: () => {
          this.notebook.close();
          this._rao.visible = false;
          this._put(player.mesh, gx - 1.5, -120.5, -0.5);
        },
      },
      {
        duration: 4.4,
        fov: 34,
        fromPos: at(gx + 0.6, gy + 1.6, -117.6),
        toPos: at(gx + 0.2, gy + 1.58, -118.1),
        fromLook: at(gx - 1.5, gy + 1.45, -120.5),
        toLook: at(gx - 1.5, gy + 1.47, -120.5),
        speaker: ARJUN,
        text: 'Everything is ready for the wedding. Come home soon, Arjun.',
        onStart: () => this._put(player.mesh, gx - 1.5, -120.5, 0.6),
      },
      {
        duration: 5.2,
        fov: 42,
        fromPos: at(gx - 0.2, gy + 1.75, -116.4),
        toPos: at(gx - 0.8, gy + 1.7, -116.7),
        fromLook: at(gx - 2.7, gy + 1.3, -120.2),
        toLook: at(gx - 2.9, gy + 1.3, -120.2),
        speaker: ARJUN,
        text: 'They cannot move the date, she says. After the twenty-first there is no good day until winter.',
        onStart: () => {
          this._put(player.mesh, gx - 1.9, -120.6, -0.9);
          this._put(this._thapa, gx - 4.0, -119.9, 0.9);
        },
      },
      {
        duration: 4.8,
        fov: 46,
        fromPos: at(gx + 3.4, gy + 1.9, -115.0),
        toPos: at(gx + 2.8, gy + 2.6, -115.6),
        fromLook: at(gx - 2.8, gy + 2.0, -121),
        toLook: at(-14, 52, -216),
        speaker: THAPA,
        text: 'Keep it dry, lad. Look up there — Tololing is next.',
        onStart: () => {
          this._thapa.rotation.y = Math.PI;
          player.mesh.rotation.y = Math.PI;
        },
      },
    ], () => {
      this.phase = 'done';
      ctx.completeChapter(this.endingLine, this.historicalNote);
    });
  },

  /* ---------------------------------------------------------------- every frame */

  update(dt, ctx) {
    this._ctx = ctx;
    const { player, hud, combat, cutscene, input } = ctx;
    this.time += dt;
    this._flag.userData.wave?.(this.time);
    this.air.update(dt);
    for (const cv of this._culverts) cv.lamp.scale.setScalar(1.35 + Math.sin(this.time * 4.5 + cv.z) * 0.16);
    for (const gun of this._guns) recoilHowitzer(gun, dt);
    this._posePeople(dt, cutscene.active, player);
    if (this._fire) this._truckFireLight.intensity = 11 * flicker(this.time);

    if (cutscene.active) return;
    if (this.briefingMap.update(dt)) return;

    this.artillery.update(dt);
    this.launcher.update(dt);
    this._driveTrucks(dt, player);

    const clouds = ctx.physics.getActiveSmokeClouds?.() || [];
    hud.setSmokeConcealed(clouds.some((sc) => Math.hypot(sc.x - player.position.x, sc.z - player.position.z) < sc.radius + 9.0));

    this._nest.update(dt, player, combat, this.phase === 'rescue' || this.phase === 'guns');
    this._pit.update(dt, player, combat);
    this._updateShells(dt, ctx);
    for (const p of [this._nest, this._pit]) {
      if (!p.alive) continue;
      p.ring.scale.setScalar(1 + Math.sin(this.time * 4.5) * 0.08);
      if (!p.manned) this._silence(p, false);
    }

    let prompt = '';
    for (const p of [this._nest, this._pit]) {
      const state = p.handGrenade(dt, player, input);
      if (state === 'done') this._silence(p, true);
      else if (state) prompt = state;
    }
    if (!prompt && this.phase === 'guns') prompt = this._updateCrates(ctx);
    if (!prompt) prompt = this._updateMap(ctx);

    if (this.phase === 'escort') this._updateEscort(ctx);
    else if (this.phase === 'rescue') prompt = this._updateRescue(dt, ctx) || prompt;
    else if (this.phase === 'guns') this._updateGuns(ctx);
    else if (this.phase === 'push') this._updatePush(ctx);
    if (cutscene.active) return;
    hud.setPrompt(prompt);
  },

  /* They keep to the road and to their distance, and stop for a man in front of them. */
  _driveTrucks(dt, player) {
    const escort = this.phase === 'escort';
    if (!escort && this.phase !== 'push') return;
    const { x: px, z: pz } = player.position;
    this._trucks.forEach((t, i) => {
      if (t.disabled) return;
      const ahead = this._trucks[i - 1];
      const goal = escort ? WRECK_Z + 6 + i * 11 : DRAS_Z + (i - 1) * 10.5;
      const inTheWay = t.z - pz > 0 && t.z - pz < 8.5 && Math.abs(px - this._laneX(pz)) < 2;
      const close = ahead && !ahead.disabled && t.z - ahead.z < 9.5;
      const go = t.z > goal && !inTheWay && !close && (!escort || Math.abs(pz - t.z) < 34);
      const want = go ? Math.min(escort ? 4.2 : 8, 0.4 + (t.z - goal) * 0.9) : 0;
      t.speed += clamp(want - t.speed, -9 * dt, 2.8 * dt);
      if (t.z > goal) t.z = Math.max(goal, t.z - t.speed * dt);
      this._placeTruck(t);
      t.mesh.position.y += t.speed > 0.3 ? Math.sin(this.time * 11 + i * 1.4) * 0.03 : 0;
      for (const w of t.mesh.userData.wheels || []) w.rotation.x += t.speed * dt * 1.9;
    });
    // The medical truck picks the driver up as it passes
    if (!escort && this._driver.visible && this._trucks[2].z < -14) this._setStage();
  },

  /* Their shells come while the party above the road is at work, and more slowly for each observer lost. */
  _updateShells(dt, ctx) {
    const { player, hud, combat } = ctx;
    const easy = ctx.difficulty === 'standard';
    const eyes = combat.enemies.filter((e) => e.alive && e.role === 'caller').length;
    if (this.eyes !== null && eyes < this.eyes && this.phase === 'escort') {
      hud.queueSubtitle(THAPA, 'That was their observer. The next shells will come more slowly.', 3.8);
    }
    this.eyes = eyes;
    if (!this._pit.alive || !GUARD.includes(this.phase)) return;
    this.barrageTimer -= dt;
    this.warnCd = Math.max(0, this.warnCd - dt);
    if (this.barrageTimer > 0 || player.position.z > 112 || player.position.z < -108) return;
    this.barrageTimer = (easy ? 10 : 7.2) * (1 + (2 - Math.min(2, eyes)) * 0.6);
    const cz = player.position.z - (4 + Math.random() * 14);
    const count = easy ? 2 : 3;
    this.artillery.spawnBracket({
      centerX: roadCenterX(cz),
      centerZ: cz,
      count,
      spacing: 12,
      stagger: 1.15,
      fuse: easy ? 3.2 : 2.45,
      radius: 7.4,
      damage: easy ? 34 : 46,
    });
    this._pit.fire(count);
    if (this.warnCd > 0) return;
    this.warnCd = 18;
    hud.queueSubtitle(THAPA, 'Shells! Into the culvert, Arjun. Under the concrete.', 3);
  },

  _updateCrates(ctx) {
    const { player, input, hud, audio } = ctx;
    const crate = this._crates.find((c) => !c.used && Math.hypot(player.position.x - c.x, player.position.z - c.z) < 2.8);
    if (!crate) return '';
    if (!input.consumeJustPressed('KeyE')) return this.armed ? '[E] Take three more rounds' : '[E] Take the rocket launcher';
    crate.used = true;
    crate.ring.visible = false;
    audio.play('reload');
    if (this.armed) {
      const slot = player.weapons.find((s) => s.def.id === 'rl1');
      slot.reserve += 3;
      if (player.getActiveWeapon().id === 'rl1') player.reserve += 3;
      hud.showToast('Three more rounds for the launcher', 2.4);
    } else {
      this.armed = true;
      player.unlockWeapon('rl1', 4);
      hud.showToast('Rocket launcher, four rounds. [1] for the rifle, [4] for the launcher', 4.4);
    }
    return '';
  },

  _updateMap(ctx) {
    const { player, input, hud } = ctx;
    if (this.mapChecked || Math.hypot(player.position.x - this._mapPos.x, player.position.z - this._mapPos.z) > 3.4) return '';
    if (!input.consumeJustPressed('KeyE')) return '[E] Look at the map';
    this.mapChecked = true;
    player.canShoot = false;
    this.briefingMap.show({
      kicker: 'SRINAGAR–LEH HIGHWAY · 28 MAY 1999',
      title: 'THREE TRUCKS TO DRAS',
      svgInner: CH2_MAP_SVG,
      notesHtml: `
        <div><strong>THE TRUCKS:</strong> Rations, then shells for the guns at Dras, then medical stores and the mail.</div>
        <div><strong>SHELLS:</strong> Get under the concrete of a culvert. There are four, all on the left.</div>
        <div><strong>THEIR OBSERVERS:</strong> Men with radios on the rocks above the road. Without them the guns cannot aim.</div>
      `,
      onClose: () => {
        player.canShoot = true;
        hud.showToast('Four culverts, all on the left', 2.4);
      },
    });
    return '';
  },

  _updateEscort(ctx) {
    const { player, hud, combat, compass } = ctx;
    const lead = this._trucks[0].mesh.position;
    compass.setObjective({ label: 'TRUCKS', x: lead.x, z: lead.z });
    hud.setObjective('Walk up the road with the trucks. When a shell whistles, get into a culvert', `DRAS: ${Math.round(player.position.z + 118)} m · ENEMY: ${combat.enemies.filter((e) => e.alive && e.id.startsWith('ch2-')).length}`);
    const next = TALK[this.talked];
    if (next && player.position.z < next.z && !this.artillery.shells.length) {
      this.talked += 1;
      const said = !next.about || combat.enemies.some((e) => e.id === next.about && e.alive);
      if (said) for (const [who, text, seconds] of next.lines) hud.queueSubtitle(who, text, seconds);
    }
    if (player.position.z <= -8) this._playTruckHit(ctx);
  },

  _updateRescue(dt, ctx) {
    const { hud, compass } = ctx;
    const prompt = this.carry.update(dt, this._H);
    if (this.phase !== 'rescue') return prompt; // Delivered this frame
    if (this.carry.carrying) {
      compass.setObjective({ label: 'JOSEPH', x: this._aidPos.x, z: this._aidPos.z });
      hud.setObjective('Carry the driver to Joseph in Culvert 3');
    } else {
      compass.setObjective({ label: 'DRIVER', x: this.carry.woundedPos.x, z: this.carry.woundedPos.z });
      hud.setObjective('Throw smoke [T], then tie the driver\'s leg');
    }
    return prompt;
  },

  _updateGuns(ctx) {
    const { hud, compass } = ctx;
    const left = [this._nest, this._pit].filter((p) => p.alive);
    const crate = this._crates[0];
    if (this.armed) {
      const [p] = left;
      if (p) compass.setObjective({ label: p === this._nest ? 'MACHINE GUN' : 'MORTAR', x: p.pos.x, z: p.pos.z });
      hud.setObjective('Silence the machine gun and the mortar: rocket, grenade [G], or go up and put one in by hand', `LEFT: ${left.length} OF 2`);
    } else {
      compass.setObjective({ label: 'ROCKET LAUNCHER', x: crate.x, z: crate.z });
      hud.setObjective('Take the rocket launcher in Culvert 3', `LEFT: ${left.length} OF 2`);
    }
  },

  _updatePush(ctx) {
    const { player, hud, compass } = ctx;
    const far = Math.round(player.position.z + 108);
    compass.setObjective({ label: 'DRAS', x: roadCenterX(-116), z: -116 });
    if (far > 0) hud.setObjective('Go into Dras with the trucks', `DRAS: ${far} m`);
    else hud.setObjective('Wait for the trucks');
    if (!this.nearDras && this._trucks[1].z < -62) {
      this.nearDras = true;
      hud.queueSubtitle(RAO, 'Dras Transit Camp ahead! Get those trucks past the barrier gate!', 3.6);
    }
    if (far <= 0 && this._trucks[1].z < -97) {
      hud.setSmokeConcealed(false);
      hud.setPrompt('');
      this._playEndingScene(ctx);
    }
  },

  /* ---------------------------------------------------------------- checkpoints */

  getCheckpointData() {
    return {
      phase: this.phase,
      mapChecked: this.mapChecked,
      truckHit: this.truckHit,
      driverRescued: this.driverRescued,
      armed: this.armed,
      talked: this.talked,
      nest: this._nest.alive,
      pit: this._pit.alive,
      crates: this._crates.map((c) => c.used),
      convoyIntegrity: this._convoyIntegrity,
      truckZs: this._trucks.map((t) => t.z),
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    const { player, combat } = this._ctx;
    this.phase = data.phase || 'escort';
    this.mapChecked = !!data.mapChecked;
    this.truckHit = !!data.truckHit;
    this.driverRescued = !!data.driverRescued;
    this.armed = !!data.armed;
    this.talked = data.talked || 0;
    this.nearDras = false;
    this.eyes = null;
    this.barrageTimer = 7;
    this._convoyIntegrity = data.convoyIntegrity ?? 100;
    this._thapa.userData.stance = player.mesh.userData.stance = null;
    this.launcher.clear();
    this.notebook.close();
    this.briefingMap.hideCutsceneOverlay();
    this._nest.restore(data.nest !== false, combat);
    this._pit.restore(data.pit !== false, combat);
    this._crates.forEach((c, i) => { c.used = !!data.crates?.[i]; });
    const launcher = player.weapons.find((s) => s.def.id === 'rl1');
    if (launcher) launcher.unlocked = this.armed;

    this._trucks[0].disabled = this.truckHit;
    this._trucks.forEach((t, i) => {
      t.z = data.truckZs?.[i] ?? t.z;
      t.speed = 0;
      if (!t.disabled) this._placeTruck(t);
    });
    if (this.truckHit) this._wreckFirstTruck(combat);
    else if (this._fire) {
      combat.smokeWisps = combat.smokeWisps.filter((w) => w !== this._fire);
      this._fire = null;
      this._truckFireLight.intensity = 0;
    }

    this.artillery.clearShells();
    this.artillery.setEnabled(this.phase !== 'intro' && this.phase !== 'ending');
    this.artillery.setConvoyIntegrity(this._convoyIntegrity);
    this.carry.complete();
    this._setStage();
    if (this.phase === 'rescue') this._startDriverCarry(this._ctx);
  },

  dispose() {
    const player = this._ctx?.player;
    if (player) {
      player.onRocketFire = null;
      player.mesh.userData.stance = null;
    }
    for (const part of ['launcher', 'air', 'artillery', 'carry', 'briefingMap', 'notebook']) {
      this[part]?.dispose();
      this[part] = null;
    }
    this._trucks = [];
    this._culverts = [];
    this._crates = [];
    this._guns = [];
    this._gunners = [];
    this._people = [];
    for (const key of ['_ctx', '_H', '_tololing', '_chetak', '_mi17', '_nest', '_pit', '_fire', '_flag', '_joseph', '_rao', '_imran', '_driver', '_thapa', '_truckFireLight']) this[key] = null;
  },
};
