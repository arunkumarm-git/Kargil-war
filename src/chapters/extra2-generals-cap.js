/* Extra 2: The General's Cap (a morning in late June 1999, invented)
   The fire plan found in Extra 1: at 0600 General Khanna lands, and every mortar the enemy has left is laid on the base.
   - run him to the bunker under shellfire (vip-escort.js, artillery.js)
   - hold the base against three companies with a heavy machine gun and two Bofors, beside Thapa and Rao (heavy-gun.js)
   - an observer on the ridge puts the mortars on anything that leaves, so he is given a car to look at: the general's
     cap and coat roll down the road with the brake off, while the general goes down the gully as a porter
   - fight down the gully, hold the landing ground, and get him on a Cheetah */
import { THREE } from '../core/three-global.js';
import { say } from '../core/dom.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';
import { Kit, along, box, createHowitzer, fireHowitzer, panel, recoilHowitzer, rod } from '../core/scenery-props.js';
import { AirSupport } from '../features/air-support.js';
import { ArtillerySystem, aimedAt } from '../features/artillery.js';
import { BigBlast } from '../features/big-blast.js';
import { BriefingMap } from '../features/briefing-map.js';
import { HeavyGun } from '../features/heavy-gun.js';
import { InteractiveScene } from '../features/interactive-scene.js';
import { MissionTimer } from '../features/mission-timer.js';
import { VipEscort } from '../features/vip-escort.js';
import { WaveDefenseFeature } from '../features/wave-defense.js';
import { Actor } from './ch01-sheepfold.js';

const { smoothstep } = THREE.MathUtils;
const ARJUN = 'Sepoy Arjun Singh';
const THAPA = 'Havildar Thapa';
const RAO = 'Lt. Sameer Rao';
const MAJOR = 'Major Kabir Sen';
const GENERAL = 'Major General Khanna';
const IMRAN = 'Imran (Radio)';
const PORTER = 'Porter';
const OBSERVER = 'Enemy Observer (Radio)';
const HQ = 'Enemy HQ (Radio)';
const PILOT = 'Cheetah Pilot (Radio)';

const BASE_Y = 6;
const FULL = { minX: -34, maxX: 34, minZ: -78, maxZ: 120 };
const GUN = { x: 0, z: -9 };
const PAD = { x: 18, z: 25 }; // Helipad
const BUNKER = { x: -10, z: 13 };
const JEEP = { x: -21, z: 24 };
const LZ = { x: 12, z: 107 }; // Landing ground at the end of the gully
const DECOY_TIME = { standard: 110, kargil: 85 };
const STAND_TIME = 42;

const v = (x, y, z) => new THREE.Vector3(x, y, z);
export const gullyX = (z) => 12 + Math.sin((z - 40) * 0.082) * 8.5 * smoothstep(z, 40, 54) * (1 - smoothstep(z, 90, 102));

function heightFn(x, z) {
  let h = BASE_Y;
  const road = x < 0 ? 1 - smoothstep(Math.abs(z - JEEP.z), 4.5, 13) : 0;
  // North: a shallow dip in front of the guns, then the ridge the enemy comes over
  h -= smoothstep(-z, 13, 30) * 1.5 * (1 - smoothstep(-z, 44, 62));
  h += smoothstep(-z, 48, 96) * 19;
  h -= smoothstep(-x, 20, 60) * 4 * road; // Downhill, so that a car without a brake rolls
  h += Math.sin(x * 0.17 + z * 0.09) * 0.5 * smoothstep(-z, 18, 30);
  // Hills east and west of the base, with a road out to the west
  h += smoothstep(Math.abs(x), 31, 72) * 15 * (1 - road) * (1 - smoothstep(z, 34, 48));
  // South: the gully winds down between steep banks to the landing ground
  h -= smoothstep(z, 36, 104) * 4;
  const bank = smoothstep(Math.abs(x - gullyX(z)), 4.2, 10.5) * smoothstep(z, 37, 50);
  const open = 1 - smoothstep(Math.hypot(x - LZ.x, z - LZ.z), 13, 24);
  h += bank * (7 + Math.sin(x * 0.21 + z * 0.13) * 0.8) * (1 - open * 0.95);
  h += smoothstep(z, 122, 146) * 13;
  return h;
}

/* ------------------------------------------------------------------ props made for this chapter */
function createStaffCar() {
  const car = new Kit();
  car.add('olive', panel(1.5, 0.42, 3.5, 0.05), 0, 0.72, 0);
  car.add('olive', panel(1.36, 0.34, 1.15, 0.05), 0, 1.02, 1.1); // Bonnet
  car.pair('olive', panel(0.34, 0.1, 0.95, 0.03), 0.72, 0.98, 1.15); // Wings
  car.pair('olive', panel(0.34, 0.1, 0.95, 0.03), 0.72, 0.98, -1.1);
  car.add('dark', box(1.4, 0.05, 0.05), 0, 1.72, 0.52).pair('dark', box(0.04, 0.72, 0.04), 0.68, 1.4, 0.5);
  car.add('glass', box(1.32, 0.56, 0.02), 0, 1.42, 0.52);
  car.pair('canvas_ammo', panel(0.52, 0.5, 0.12, 0.04), 0.35, 1.18, -0.42);
  car.pair('canvas_ammo', panel(0.52, 0.12, 0.5, 0.04), 0.35, 0.95, -0.14);
  car.add('dark', rod(0.17, 0.025, 18), 0.35, 1.28, 0.32, [1.1, 0, 0]);
  car.add('dark', rod(0.32, 0.16, 18), 0, 1.0, -1.86, along.z);
  for (const z of [1.12, -1.12]) car.pair('rubber', rod(0.36, 0.22, 20), 0.72, 0.36, z, along.x).pair('galvanised', rod(0.17, 0.24, 14), 0.72, 0.36, z, along.x);
  car.pair('lamp', rod(0.1, 0.03, 14), 0.5, 1.0, 1.7, along.z);
  car.add('red', box(0.42, 0.15, 0.02), 0, 0.72, 1.79); // General's plate
  for (const s of [-1, 1]) car.add('saffron', box(0.06, 0.06, 0.02), s * 0.09, 0.72, 1.805, [0, 0, 0.78]);
  car.add('dark', rod(0.012, 0.8, 6), 0.66, 1.45, 1.55).add('red', box(0.02, 0.2, 0.34), 0.66, 1.72, 1.37); // Pennant
  return car.build();
}

function createCap() {
  const k = new Kit();
  k.add('olive', rod(0.125, 0.07, 20, 0.15), 0, 0.03, 0);
  k.add('olive', rod(0.17, 0.035, 20, 0.15), 0, 0.085, 0);
  k.add('red', rod(0.128, 0.03, 20), 0, 0.012, 0);
  k.add('dark', box(0.19, 0.012, 0.09), 0, 0.0, 0.15, [0.25, 0, 0]);
  k.add('saffron', box(0.035, 0.035, 0.01), 0, 0.06, 0.145);
  return k.build();
}

function createDummy() {
  const k = new Kit();
  k.add('canvas_mail', panel(0.44, 0.58, 0.3, 0.09), 0, 1.3, -0.24); // Flour sacks in the general's coat
  k.add('olive', panel(0.47, 0.4, 0.33, 0.08), 0, 1.4, -0.24);
  k.pair('olive', rod(0.065, 0.5, 8), 0.25, 1.34, -0.02, [1.2, 0, 0]);
  k.add('canvas_mail', new THREE.SphereGeometry(0.135, 14, 10), 0, 1.74, -0.22);
  k.add('red', box(0.06, 0.014, 0.09), 0.18, 1.61, -0.24).add('red', box(0.06, 0.014, 0.09), -0.18, 1.61, -0.24);
  const g = k.build();
  const cap = createCap();
  cap.position.set(0, 1.85, -0.21);
  g.add(cap);
  g.position.x = 0.35;
  return g;
}

const COUNCIL_SVG = `
  <rect width="680" height="390" fill="#262118"/>
  <g fill="none" stroke="rgba(235,205,160,0.24)" stroke-width="1.2"><path d="M 20 70 Q 340 20, 660 70"/><path d="M 20 105 Q 340 60, 660 105"/><path d="M 60 240 Q 60 160, 90 130"/><path d="M 620 240 Q 620 160, 590 130"/></g>
  <g stroke="#ff7a52" stroke-width="2.6" fill="none"><path d="M 220 60 L 290 150"/><path d="M 340 48 L 340 146"/><path d="M 460 60 L 390 150"/></g>
  <text x="262" y="38" font-family="monospace" font-size="11" fill="#ffc4b0" font-weight="bold">0610 HRS ONWARDS</text>
  <rect x="270" y="160" width="140" height="62" fill="rgba(143,211,166,0.12)" stroke="#8fd3a6" stroke-width="2"/>
  <text x="318" y="196" font-family="monospace" font-size="12" fill="#bff0cf" font-weight="bold">BASE</text>
  <path d="M 268 205 H 70" stroke="#c7b893" stroke-width="6" opacity="0.6"/><circle cx="130" cy="205" r="24" fill="none" stroke="#ff5c42" stroke-width="2.4"/>
  <text x="76" y="250" font-family="monospace" font-size="10.5" fill="#ffc4b0">ROAD: MORTARS</text>
  <circle cx="462" cy="206" r="24" fill="none" stroke="#ff5c42" stroke-width="2.4"/><text x="450" y="212" font-family="monospace" font-size="17" fill="#e8dcc2">H</text>
  <text x="496" y="250" font-family="monospace" font-size="10.5" fill="#ffc4b0">HELIPAD: MORTARS</text>
  <path d="M 350 224 Q 400 262, 340 296 T 372 360" fill="none" stroke="#e8dcc2" stroke-width="2.4" stroke-dasharray="6 6"/>
  <text x="388" y="330" font-family="monospace" font-size="10.5" fill="#e8dcc2">OLD GULLY: PORTERS</text>`;

export default {
  id: 'extra-generals-cap',
  label: 'EXTRA 2',
  title: 'The General’s Cap',
  date: 'Late June 1999',
  atmosphere: 'dawn',
  fogDensityOverride: 0.0046,
  windLevel: 0.055,
  windFreq: 340,
  allowEnemyFire: true,
  endingLine: 'Nobody salutes a porter. Today a general did.',
  historicalNote:
    'What really happened: Ammunition, food and water went up to the peaks on the backs of villagers from Ladakh and Kargil, and they carried wounded men down. In June 1999 the announcers of All India Radio in Leh asked on the air for volunteers, and men came forward to carry on the Batalik side. Cheetah helicopters fetched the wounded from small landing grounds within reach of the guns. On 13 June shells fell in Kargil while Prime Minister Vajpayee was visiting. Invented for the game: this mission, the attack on the base and the trick with the car. Major General Khanna, Major Kabir Sen and Stanzin are fictional and do not depict real people.',

  /* ================================================================== setup */
  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, featureHud, input, audio, decals } = ctx;
    this._ctx = ctx;
    this._easy = ctx.difficulty === 'standard';
    this.phase = 'intro'; // intro | shelter | gun | decoy | gully | stand | ending | done
    this.time = 0;
    this.allowEnemyFire = false;
    this.decoy = []; // Steps done: cap, sacks, car
    this.bofors = 3;
    this.boforsWait = 0;
    this.ambush = 0; // Groups met in the gully
    this._shellIn = 3;
    this._busy = false;
    this._failing = null;

    const low = quality === 'low';
    const land = KargilGraphics.terrain(300, 44, low ? 128 : quality === 'high' ? 200 : 160, {
      snowLine: 21,
      erosionSteps: low ? 5 : 10,
      heightFn,
      usePbr: !low,
      crags: { ...FULL, height: 10, quiet: (x, z) => x < 0 && Math.abs(z - JEEP.z) < 14 },
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._H = H;
    const at = (x, z, up = 0) => v(x, H(x, z) + up, z);
    this._at = at;
    atmosphere.apply('dawn', { heightAt: H, quality, fogDensityOverride: this.fogDensityOverride, fogBaseY: 2 });

    const rockMat = KargilGraphics.rockMaterial(21, !low);
    const inBase = (x, z) => Math.abs(x) < 28 && z > -13 && z < 38;
    const onWay = (x, z) => inBase(x, z) || (x < 0 && Math.abs(z - JEEP.z) < 5) || (z > 34 && Math.abs(x - gullyX(z)) < 4.5) || Math.hypot(x - LZ.x, z - LZ.z) < 13;
    world.add(KargilGraphics.horizonPeaks(350, 165));
    world.add(KargilGraphics.screeRocks(H, low ? 120 : 300, 200, onWay));
    world.add(KargilGraphics.crags(H, { inner: FULL, area: 290, n: low ? 14 : 42, mat: rockMat }));
    if (!low) world.add(KargilGraphics.grass(H, 1300, 100, 7, onWay));

    this.air = new AirSupport(world, audio, combat, H);
    this._visitor = this.air.add('cheetah');
    this._rescue = this.air.add('cheetah');

    /* ---- scenery ---- */
    const obstacles = [];
    const solid = (x, z, r, h, extra = {}) => obstacles.push({ x, z, r, h, y: H(x, z), blocksLOS: true, material: 'rock', ...extra });
    const north = [], south = [];
    const boulder = (x, z, r, list) => {
      const rock = placeOnTerrain(KargilGraphics.boulder(r, rockMat), H, x, z, x * 0.37, r * 0.22);
      world.add(rock);
      solid(x, z, r * 0.85, r * 1.12, { mesh: rock });
      list.push(obstacles[obstacles.length - 1]);
    };
    for (const b of [[-19, -24, 1.6], [-11, -29, 1.5], [-3, -26, 1.4], [6, -29.5, 1.6], [14, -25, 1.5], [21, -30, 1.7], [-23, -38, 1.9], [-14, -42, 1.7], [-5, -39, 1.8], [4, -44, 1.6], [12, -40, 1.8], [20, -45, 1.9], [-9, -54, 2], [8, -56, 2.1], [25, -57, 2]]) boulder(...b, north);
    for (const [z, side, r] of [[53, -1, 1.3], [59, 1, 1.4], [66, -1, 1.4], [73, 1, 1.3], [80, -1, 1.5], [87, 1, 1.4]]) boulder(gullyX(z) + side * 2.9, z, r, south);
    for (const b of [[5, 101, 1.5], [18.5, 100.5, 1.5], [3.5, 109, 1.6], [20.5, 110, 1.5]]) boulder(...b, south);

    const bags = (x, z, ry, n = 5, rows = 4) => {
      world.add(placeOnTerrain(createAsset('sandbagWall', n, rows), H, x, z, ry));
      const half = (n * 0.56) / 2 - 0.35;
      const count = Math.ceil((half * 2) / 0.9);
      for (let i = 0; i <= count; i++) {
        const d = -half + (half * 2 * i) / count;
        solid(x + Math.cos(ry) * d, z - Math.sin(ry) * d, 0.5, rows * 0.25, { material: 'dirt' });
      }
    };
    bags(GUN.x, GUN.z - 1.9, 0, 6, 3); // In front of the gun
    bags(-3.1, GUN.z - 0.6, 1.0, 4, 4);
    bags(3.1, GUN.z - 0.6, -1.0, 4, 4);
    for (const x of [-8, -14.5, 8, 14.5]) bags(x, GUN.z + (Math.abs(x) > 10 ? 1.6 : 0.2), x > 0 ? -0.16 : 0.16, 7, 3);
    bags(-21, -4.5, 0.5, 6, 3);
    bags(21, -4.5, -0.5, 6, 3);

    const prop = (kind, x, z, ry, r = 0, h = 1, args = []) => {
      const m = placeOnTerrain(createAsset(kind, ...args), H, x, z, ry);
      world.add(m);
      if (r) solid(x, z, r, h, { material: kind === 'tent' ? 'dirt' : 'wood' });
      return m;
    };
    prop('tent', -20, 9, 1.2, 1.9, 2.4); // Cook tent
    prop('tent', 11, 9, -0.7, 1.9, 2.4);
    prop('tent', 20, 6, -1.0, 1.9, 2.4);
    prop('stove', -16.6, 11.6, 0, 0.4, 0.5);
    prop('flag', 4, 18, 0);
    prop('radio', -5.4, 15.5, 0.5);
    prop('crate', -5.4, 14.5, 0.3, 0.6, 0.8);
    for (const [x, z] of [[-18.2, 14.6], [-17.2, 15.2], [6.5, 21], [7.4, 21.6]]) prop('crate', x, z, x, 0.6, 0.8);
    world.add(placeOnTerrain(createAsset('truck', 'ammo'), H, 8.5, 29.5, 1.9));
    for (const k of [-2.1, 0, 2.1]) solid(8.5 + Math.sin(1.9) * k, 29.5 + Math.cos(1.9) * k, 1.25, 2.6, { material: 'metal' });

    // Command bunker: firing slit north, open at the back
    prop('bunker', BUNKER.x, BUNKER.z, Math.PI);
    for (const s of [-1, 1]) for (const d of [-0.9, 0, 0.9]) solid(BUNKER.x + s * 2, BUNKER.z + d, 0.42, 2, { material: 'dirt' });
    for (const d of [-1.2, -0.4, 0.4, 1.2]) solid(BUNKER.x + d, BUNKER.z - 1.3, 0.42, 1.3, { material: 'dirt' });
    obstacles.push({ x: BUNKER.x, z: BUNKER.z, halfW: 2.3, halfD: 1.7, yMin: BASE_Y + 1.9, yMax: BASE_Y + 2.8, isRoof: true, blocksLOS: true, material: 'rock' });

    // Two Bofors behind the base
    this._guns = [[-14, 30.5], [-7, 32]].map(([x, z]) => {
      const m = placeOnTerrain(createHowitzer(), H, x, z, Math.PI);
      world.add(m);
      solid(x, z, 1.6, 1.8, { material: 'metal' });
      return { mesh: m, x, z, fireIn: 0 };
    });

    // Helipad and landing ground
    for (const p of [PAD, LZ]) {
      const ring = new THREE.Mesh(
        KargilGraphics.markerGeometry(4.4).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0xf2efe4, transparent: true, opacity: 0.55, depthWrite: false })
      );
      ring.position.copy(at(p.x, p.z, 0.08));
      world.add(ring);
    }

    // The general's car, the coat and cap that will sit in it, and what is left afterwards
    this._car = createStaffCar();
    this._car.rotation.y = -Math.PI / 2; // Facing the road out
    this._car.position.copy(at(JEEP.x, JEEP.z));
    world.add(this._car);
    solid(JEEP.x - 1, JEEP.z, 0.85, 1.2, { material: 'metal' });
    solid(JEEP.x + 1, JEEP.z, 0.85, 1.2, { material: 'metal' });
    this._dummy = createDummy();
    this._car.add(this._dummy);
    const wreck = new Kit();
    wreck.add('char', panel(1.5, 0.4, 3.3, 0.05), 0, 0.5, 0, [0.06, 0, 0.16]).add('char', panel(1.3, 0.3, 1.0, 0.05), 0.1, 0.86, 1.0, [-0.3, 0, 0.1]);
    wreck.pair('char', rod(0.34, 0.2, 16), 0.75, 0.32, -1.1, along.x).add('ember', box(0.7, 0.05, 1.1), 0, 0.74, -0.4);
    this._wreck = wreck.build();
    this._wreck.visible = false;
    world.add(this._wreck);
    this._flyingCap = createCap();
    this._flyingCap.scale.setScalar(1.15);
    this._flyingCap.visible = false;
    world.add(this._flyingCap);
    this._capOnPost = createCap(); // Hangs at the bunker until it is wanted
    this._capOnPost.position.copy(at(BUNKER.x + 2.5, BUNKER.z + 1.9, 1.5));
    world.add(this._capOnPost);
    const post = new Kit();
    post.add('log', rod(0.05, 1.5, 7), 0, 0.75, 0).add('olive', panel(0.5, 0.8, 0.16, 0.06), 0, 1.02, 0.06);
    const stand = post.build();
    stand.position.copy(at(BUNKER.x + 2.5, BUNKER.z + 1.9));
    world.add(stand);
    this._coat = stand;

    /* ---- people ---- */
    const person = (who, x, z, weapon = 'insas') => {
      const mesh = createSoldier(who, weapon);
      world.add(mesh);
      const a = new Actor(mesh, H, audio);
      a.pose = 'idle';
      a.gait = 'walk';
      a.place(x, z);
      return a;
    };
    this._people = {
      general: person('general', PAD.x - 3, PAD.z - 1),
      disguised: person('asPorter', BUNKER.x, BUNKER.z + 3), // The general again, in the porter's cap and pack
      bearer: person('porter', BUNKER.x + 5.6, BUNKER.z + 5.4),
      wounded: person('sepoy', LZ.x - 6, LZ.z + 1),
      major: person('major', PAD.x - 5.6, PAD.z - 2.6),
      imran: person('imran', -4.7, 16.3),
    };
    this._people.wounded.mesh.userData.parts?.rifle?.scale.setScalar(0.001);
    this._stretcher = new Kit()
      .pair('log', rod(0.03, 2.3, 7), 0.29, 0, 0, along.z)
      .add('olive', panel(0.54, 0.03, 1.85, 0.01), 0, 0, 0)
      .build();
    world.add(this._stretcher);

    this._bounds = { ...FULL };
    player.configureWorld({ heightAt: H, obstacles, bounds: this._bounds, maxHealth: 100, magSize: 20, reserve: 120, grenades: 3 });
    player.reset({ x: PAD.x - 7.2, z: PAD.z + 1.6, yaw: 0.9 });
    player.smokeGrenades = 3;

    const coverNodes = [...combat.autoCoverFromObstacles(north, 1), ...combat.autoCoverFromObstacles(south, -1), ...combat.autoCoverFromObstacles(south, 1)].map((n, i) => ({ ...n, id: `x2-${i}` }));
    squad.configure({ heightAt: H, obstacles, coverNodes });
    this._thapa = squad.spawnAlly({ id: 'thapa', role: 'thapa', x: PAD.x - 7.5, z: PAD.z - 1, ry: 1.4, followOffset: { x: 2.0, z: -2.2 } });
    this._rao = squad.spawnAlly({ id: 'rao', role: 'rao', x: PAD.x - 6.8, z: PAD.z - 4.2, ry: 1.0, followOffset: { x: -2.4, z: 2.4 } });
    for (const [ally, x] of [[this._thapa, -8], [this._rao, 8]]) {
      ally.mode = 'hold';
      ally.holdTarget = { x, z: GUN.z + 1.7 };
    }
    physics.configure({
      heightAt: H,
      obstacles: obstacles.filter((o) => !o.isRoof),
      onExplosion: (pos, radius, dmg) => {
        combat.applyExplosionDamage(pos, radius, dmg, player);
        this.vip.blast(pos, radius);
      },
    });
    combat.configure({ heightAt: H, obstacles, coverNodes, reinforcementSpawns: [], maxReinforcementWaves: 0 });
    combat.setDifficulty(ctx.difficulty || 'kargil');

    /* ---- features ---- */
    this.artillery = new ArtillerySystem(featureHud, world, player, audio, decals);
    this.artillery.configure({
      heightAt: H,
      shelters: [{ x: BUNKER.x, z: BUNKER.z + 0.3, halfW: 2.2, halfD: 2, label: 'BUNKER' }],
      barriers: obstacles.filter((o) => !o.isRoof && o.r < 1.7),
      onImpact: (pos, radius, damage) => {
        if (damage < 20) combat.applyExplosionDamage(pos, radius + 3.5, 150, player); // Ours
        else {
          combat.spawnExplosion(pos.x, pos.y, pos.z);
          this.vip.blast(pos, radius);
        }
      },
    });
    this.pill = document.createElement('div');
    this.pill.id = 'arty-call-hud';
    this.pill.className = 'hidden';
    featureHud.appendChild(this.pill);
    this.gun = new HeavyGun({ mountEl: featureHud, world, player, input, hud, audio, x: GUN.x, y: H(GUN.x, GUN.z), z: GUN.z });
    this.timer = new MissionTimer(featureHud, audio, player);
    this.vip = new VipEscort({ mountEl: featureHud, player, combat, nav: squad.nav, heightAt: H, audio, name: 'GENERAL KHANNA', easy: this._easy });
    this.vip.onLost = () => this._fail('The general was hit.');
    this.blast = new BigBlast(world, combat, audio, H, { chunks: 20 });
    this.briefingMap = new BriefingMap(featureHud, input, audio);
    this.waves = new WaveDefenseFeature(featureHud, world, player, combat, input, hud, audio);
    this._configureWaves(ctx);

    checkpoints.add({ id: 'cp-x2-start', label: 'Forward base', x: PAD.x - 7.2, z: PAD.z + 1.6, heightAt: H, isStart: true });
    hud.setChapterMeta('EXTRA 2 · THE GENERAL’S CAP', 'Forward base, 0600 hrs, late June 1999', '');
    compass.setObjective({ label: 'BUNKER', x: BUNKER.x, z: BUNKER.z + 2 });
    this._playArrival(ctx);
  },

  _configureWaves(ctx) {
    const { hud, player, combat, checkpoints } = ctx;
    const man = (role, x, delay, ax, az, speed) => ({ role, x, z: -72 - Math.abs(x) * 0.08, delay, approach: { x: ax, z: az }, speed, range: 110 });
    const R = 'rifleman', F = 'flanker', G = 'gunner';
    this.waves.configure({
      heightAt: this._H,
      heldLabel: 'THEY ARE GOING BACK',
      perimeter: { x: 0, z: 6, radius: 34 },
      perimeterHint: 'Go back to the sandbags',
      crates: [
        { id: 'x2-ammo', x: -5.2, z: -4.6, ammo: 60, frag: 2, label: '60 rounds and 2 grenades' },
        { id: 'x2-smoke', x: 5.2, z: -4.6, ammo: 40, smoke: 2, label: '40 rounds and 2 smoke grenades' },
      ],
      waves: [
        {
          label: '0612 HRS',
          breather: 9,
          enemies: [man(R, -10, 0, -11, -33), man(R, 2, 0.3, -2, -31), man(R, 12, 0.8, 13, -32), man(F, -22, 2.4, -20, -29), man(R, 6, 4, 6, -34), man(F, 24, 5, 21, -34), man(R, -4, 7, -6, -43)],
        },
        {
          label: '0625 HRS',
          breather: 9,
          enemies: [man(G, -6, 0, -9, -43), man(R, 4, 0.4, 4, -33), man(R, -14, 1, -14, -32), man(F, 20, 1.6, 20, -34), man(R, 9, 3.2, 11, -31), man(G, 15, 4.4, 12, -44), man(F, -24, 6, -21, -28), man(R, 0, 8, -3, -30), man(R, -10, 10, -12, -33)],
        },
        {
          label: '0640 HRS',
          breather: 0,
          enemies: [man(R, -16, 0, -18, -28), man(R, -6, 0.2, -4, -30), man(G, 3, 0.6, 4, -48), man(R, 12, 1, 13, -29), man(F, 24, 1.8, 22, -34), man(F, -25, 3.4, -20, -28), man(R, 6, 5, 6, -33), man(G, -9, 6.5, -14, -46), man(R, 16, 8, 20, -49), man(R, -2, 10, -5, -43), man(F, 10, 12, 8, -33)],
        },
      ],
      onWaveStart: (i) => {
        const lines = [
          [THAPA, 'There, on the ridge. They come down behind their own bombs. Take the heavy gun, Arjun.', 4],
          [RAO, 'A second company, and they have brought machine guns. Short bursts, or the barrel will not last.', 4],
          [THAPA, 'Here they come again. Let them get close, and then do not stop.', 3.2],
        ];
        hud.queueSubtitle(...lines[i]);
      },
      onWaveClear: (i, last) => {
        if (last) return;
        checkpoints.captureSnapshot(`cp-x2-wave${i + 1}`, player, combat, this.getCheckpointData());
        hud.queueSubtitle(...(i === 0
          ? [IMRAN, '[STATIC] The two Bofors behind you are ready. Show them the place, Arjun.', 3.6]
          : [RAO, 'Load again, and pour water on that barrel. They have not finished.', 3.2]));
        if (i === 0) hud.showToast('[Y] The Bofors fire at the place you look at', 4);
      },
      onAllWavesClear: () => this._playCouncil(ctx),
    });
  },

  /* ================================================================== story scenes */
  _playArrival(ctx) {
    const { cutscene, audio, checkpoints, player, combat, hud } = ctx;
    const { general, major } = this._people;
    const at = this._at;
    const pad = at(PAD.x, PAD.z, 0.05);
    const inbound = v(84, BASE_Y + 34, 120);
    const away = v(70, BASE_Y + 30, 138);
    general.mesh.visible = false;
    major.look = at(PAD.x - 2.6, PAD.z - 1, 1.4);
    general.look = at(PAD.x - 5.6, PAD.z - 2.6, 1.4);
    let hit = false;
    const landing = (t) => this._visitor.fly(inbound, pad, t, 7.6, 'arrive');
    const watching = (t) => {
      landing(t);
      this.air.watch(ctx.camera, this._visitor, at(PAD.x, PAD.z, 2), Math.min(1, t / 8.4) * 0.6);
    };
    const wide = { fov: 52, fromPos: at(PAD.x - 11, PAD.z - 7, 2.2), toPos: at(PAD.x - 9.6, PAD.z - 5.6, 2.0), fromLook: at(PAD.x, PAD.z, 6) };
    cutscene.play(
      [
        {
          ...wide, duration: 4.4,
          speaker: IMRAN,
          text: '[STATIC] Cheetah, do not land here. They know about your passenger. Do you hear me? Do not land.',
          onStart: () => audio.play('radioCall'),
          onUpdate: watching,
        },
        {
          ...wide, duration: 4,
          speaker: PILOT,
          text: '[STATIC] You are breaking up, base. I have your smoke. Coming in.',
          onUpdate: watching,
        },
        {
          duration: 5.8, fov: 40,
          fromPos: at(PAD.x - 1.4, PAD.z - 4.2, 1.85), toPos: at(PAD.x - 1.9, PAD.z - 3.8, 1.8), fromLook: at(PAD.x - 5.6, PAD.z - 2.6, 1.45),
          speaker: MAJOR,
          text: 'They know the hour, sir, and they know it is you. Every mortar they have left is laid on this helipad.',
          onStart: () => { general.mesh.visible = true; },
          onUpdate: landing,
        },
        {
          duration: 4.6, fov: 36,
          fromPos: at(PAD.x - 5.2, PAD.z + 1.4, 1.8), toPos: at(PAD.x - 4.9, PAD.z + 1.1, 1.75), fromLook: at(PAD.x - 3, PAD.z - 1, 1.55),
          speaker: GENERAL,
          text: 'If my men can sit under those guns every day, Major, I can visit them for an hour.',
          onUpdate: landing,
        },
        {
          duration: 5.2, fov: 54,
          fromPos: at(PAD.x - 12, PAD.z + 1, 2.3), toPos: at(PAD.x - 12.6, PAD.z + 0.4, 2.2), fromLook: at(PAD.x + 1, PAD.z, 2.4),
          speaker: RAO,
          text: 'Mortars! Get that helicopter off the ground!',
          onStart: () => audio.play('mortarWhistle', { pos: pad }),
          onUpdate: (_t, lt) => {
            if (lt > 1.1 && !hit) {
              hit = true;
              const p = at(PAD.x + 9, PAD.z + 7);
              combat.spawnExplosion(p.x, p.y, p.z, 1.3);
              audio.play('grenadeBoom', { pos: p });
              general.pose = major.pose = 'crouch';
            }
            this._visitor.fly(pad, away, Math.max(0, lt - 1.2), 5.4, 'leave');
          },
        },
        {
          duration: 3.6, fov: 40,
          fromPos: at(PAD.x - 6, PAD.z + 1.9, 1.9), toPos: at(PAD.x - 6.1, PAD.z + 1.3, 1.8), fromLook: at(PAD.x - 5, PAD.z - 1.6, 1.3),
          speaker: MAJOR,
          text: 'Arjun, take the general to the bunker. Go!',
          onStart: () => {
            const p = at(PAD.x + 6, PAD.z - 8);
            combat.spawnExplosion(p.x, p.y, p.z, 1.3);
            audio.play('grenadeBoom', { pos: p });
          },
          onUpdate: (_t, lt) => this._visitor.fly(pad, away, 4 + lt, 5.4, 'leave'),
        },
      ],
      {
        onComplete: () => {
          this._setPhase('shelter');
          this._startVip('general', PAD.x - 3, PAD.z - 1);
          checkpoints.captureSnapshot('cp-x2-start', player, combat, this.getCheckpointData());
          hud.showToast('A red ring is where a bomb will fall. Keep the general close', 3.4);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _startVip(who, x, z) {
    for (const k of ['general', 'disguised']) this._people[k].mesh.visible = k === who;
    this.vip.start(this._people[who].mesh, x, z);
  },

  _reachBunker(ctx) {
    const { checkpoints, player, combat, hud } = ctx;
    this.vip.stop();
    this._setPhase('gun');
    checkpoints.captureSnapshot('cp-x2-gun', player, combat, this.getCheckpointData());
    this.waves.start();
    hud.queueSubtitle(GENERAL, 'Do not stand here guarding me. Your friends need you at that wall.', 3.2);
    hud.queueSubtitle(MAJOR, 'You burned most of their shells last night, Arjun. What is left is enough for one morning.', 4);
  },

  /* The people around the general behind the bunker, for the scenes there. */
  _gather() {
    const { general, disguised, major, bearer } = this._people;
    const x = BUNKER.x, z = BUNKER.z + 5;
    const mid = this._at(x, z, 1.35);
    const cast = { me: new Actor(this._ctx.player.mesh, this._H, this._ctx.audio), thapa: new Actor(this._thapa.mesh, this._H, this._ctx.audio), rao: new Actor(this._rao.mesh, this._H, this._ctx.audio), general, disguised, major, bearer };
    for (const a of Object.values(cast)) {
      a.pose = 'idle';
      a.gait = 'walk';
      a.path = [];
    }
    cast.general.place(x, z - 1.7, mid);
    cast.major.place(x + 1.7, z - 0.9, mid);
    cast.rao.place(x - 1.7, z - 0.7, mid);
    cast.thapa.place(x - 1.5, z + 1.3, mid);
    cast.me.place(x + 0.9, z + 1.6, mid);
    cast.bearer.place(x + 2.9, z + 1.7, mid);
    cast.disguised.mesh.visible = false;
    return { cast, x, z, mid };
  },

  _playCouncil(ctx) {
    if (this._busy) return;
    this._busy = true;
    const { featureHud, camera, input, hud, audio, player, cutscene, checkpoints, combat } = ctx;
    this.gun.leave();
    this.artillery.clearShells();
    const { cast, x, z } = this._gather();
    const at = this._at;
    const s = new InteractiveScene({ mountEl: featureHud, camera, input, hud, audio, player, heightAt: this._H, patience: this._easy ? 1.4 : 1 });
    s.onTick = (dt) => { for (const k of ['me', 'thapa', 'rao']) cast[k].tick(dt); }; // The others are moved by update
    s.onDispose = () => {
      this._busy = false;
      this.briefingMap.hideCutsceneOverlay();
    };
    const on = (who, from, to = from, fov = 38) => s.view({ from: at(...from), to: at(...to), look: () => cast[who].point(1.5), time: 7, fov });
    cutscene.runScene(s, async () => {
      s.view({ from: at(x + 5.6, z + 5.4, 2.9), to: at(x + 4.6, z + 4.6, 2.5), look: at(x, z, 1.2), time: 9, fov: 46 });
      await s.say(IMRAN, '[STATIC] They are going back over the ridge. But they are still talking, sir. The next company is on its way down.');
      this.briefingMap.showCutsceneOverlay({
        kicker: 'FORWARD BASE · 0655 HRS',
        title: 'TWO WAYS OUT, BOTH CLOSED',
        svgInner: COUNCIL_SVG,
        steps: ['The <strong>road</strong> is under their mortars.', 'The <strong>helipad</strong> is under their mortars.', 'An <strong>observer</strong> on the ridge sees everything that leaves.'],
      });
      on('rao', [x + 0.4, z + 2.9, 1.8], [x + 0.1, z + 2.5, 1.75]);
      await s.say(RAO, 'Their observer sits up there with a radio. Whatever drives out of here, or flies out of here, he puts the mortars on it.');
      this.briefingMap.hideCutsceneOverlay();
      on('general', [x - 0.4, z + 2.4, 1.75], [x - 0.3, z + 1.7, 1.7], 34);
      await s.say(GENERAL, 'Then I stay, and somebody gives me a rifle. The first helicopter that gets through is for your wounded.');
      on('major', [x - 0.8, z + 2, 1.8], [x - 0.6, z + 1.7, 1.75]);
      await s.say(MAJOR, 'As long as you are here they will keep coming, sir. I cannot hold this base three more times.');

      let ideas = [
        { id: 'dark', label: '“We wait for the dark.”', who: MAJOR, reply: 'It is seven in the morning, Arjun. They will be here in two minutes.' },
        { id: 'dash', label: '“One fast run to the helipad.”', who: RAO, reply: 'They have the range of that helipad to the metre. They need one bomb.' },
        { id: 'give', label: '“They are waiting for a general. Let us give them one.”' },
      ];
      const onMe = () => on('me', [x - 0.6, z - 0.5, 1.75], [x - 0.3, z - 0.1, 1.7], 36);
      onMe();
      for (;;) {
        const pick = await s.choice({ prompt: 'How does a general leave, when the whole ridge is waiting for him?', options: ideas, time: 14, silent: 'give' });
        const idea = ideas.find((i) => i.id === pick);
        if (!idea.reply) break;
        const who = idea.who === MAJOR ? 'major' : 'rao';
        on(who, who === 'major' ? [x - 0.8, z + 2, 1.8] : [x, z + 2.4, 1.8]);
        await s.say(idea.who, idea.reply);
        ideas = ideas.filter((i) => i !== idea);
        onMe();
      }
      await s.say(ARJUN, 'They have never seen his face, sir. Last night they looked at my coat and let me in. Nobody looked at me.');
      await s.say(ARJUN, 'That man up there is waiting for a car, a flag and a cap with a red band. We could send him those, with nobody inside.');
      on('thapa', [x + 1.1, z - 0.2, 1.75], [x + 0.7, z + 0.1, 1.7]);
      await s.say(THAPA, 'The road falls away straight from the gate. Let the brake off, and the car goes by itself.');
      on('major', [x - 0.8, z + 2, 1.8], [x - 0.6, z + 1.7, 1.75]);
      await s.say(MAJOR, 'And the general?');
      s.view({ from: at(x - 0.6, z - 0.5, 1.75), to: at(x - 0.2, z + 0.1, 1.7), look: () => cast.bearer.point(1.4), time: 7, fov: 40 });
      await s.say(ARJUN, 'Down the gully, sir. The porters go up and down it all day with their loads. Nobody shoots at a load of rice from a mile away.');
      on('general', [x + 0.6, z + 2.0, 1.75], [x + 0.5, z + 1.2, 1.7], 32);
      await s.say(GENERAL, 'Will you lend me your cap, brother? And your load.');
      on('bearer', [x + 0.3, z - 0.4, 1.7], [x + 0.6, z - 0.1, 1.65], 32);
      await s.say(PORTER, 'The load is heavy, sahib.');
      on('general', [x - 0.3, z + 1.5, 1.75], [x - 0.2, z + 1.0, 1.7], 30);
      await s.say(GENERAL, 'Good. Then I will walk the way you do.');
      on('rao', [x + 0.4, z + 2.9, 1.8], [x + 0.1, z + 2.5, 1.75]);
      await s.say(RAO, 'I stay with the guns, sir. My leg can stand. It cannot walk that far.');
    }, () => {
      this._setPhase('decoy');
      const p = at(BUNKER.x + 1, BUNKER.z + 5.6);
      player.position.copy(p);
      player.velocity.set(0, 0, 0);
      player.yaw = 0.6;
      player.bodyYaw = player.yaw + Math.PI;
      player.mesh.position.copy(p);
      this.timer.start(DECOY_TIME[this._easy ? 'standard' : 'kargil'], 'NEXT ATTACK IN');
      checkpoints.captureSnapshot('cp-x2-decoy', player, combat, this.getCheckpointData());
      hud.queueSubtitle(THAPA, 'You see to the car, Arjun. I will see to the general.', 3);
      input.requestPointerLock();
    });
  },

  _playDecoy(ctx) {
    const { cutscene, audio, combat, player, checkpoints, hud, camera } = ctx;
    this._busy = true;
    this.timer.stop();
    this.artillery.clearShells();
    this._setPhase('jeep');
    const at = this._at;
    const car = this._car;
    const cap = { vel: v(0, 0, 0), flying: false, rest: false };
    this._capFlight = cap;
    const hitX = -58;
    const drive = (t) => { // Pulls away, then holds its speed
      const x = Math.max(hitX, JEEP.x - 0.9 * t * t * (t < 4 ? 1 : 0) - (t < 4 ? 0 : 14.4 + (t - 4) * 7.2));
      car.position.copy(at(x, JEEP.z + Math.sin(x * 0.2) * 0.35));
      const dy = this._H(x - 1.2, JEEP.z) - this._H(x + 1.2, JEEP.z);
      car.rotation.set(-Math.atan2(dy, 2.4) + Math.sin(t * 9) * 0.008, -Math.PI / 2 + Math.cos(x * 0.2) * 0.06, Math.sin(t * 7) * 0.012, 'YXZ');
    };
    let blown = false;
    let cue = 0;
    const gx = BUNKER.x, gz = BUNKER.z + 5;
    cutscene.play(
      [
        {
          duration: 5.6, fov: 40,
          fromPos: at(JEEP.x - 5, JEEP.z + 2.6, 1.7), toPos: at(JEEP.x - 4.2, JEEP.z + 2.0, 1.8), fromLook: at(JEEP.x, JEEP.z, 1.5),
          speaker: IMRAN,
          text: '[STATIC] All stations, our visitor is leaving by road. I say again, by road. Keep it clear for him.',
          onStart: () => audio.play('radioCall'),
        },
        {
          duration: 4.4, fov: 44,
          fromPos: at(-32, JEEP.z + 7.5, 2.2), fromLook: at(-30, JEEP.z, 1.2),
          speaker: OBSERVER,
          text: '[STATIC] One car on the road, with a flag. A man with a red band on his cap. All mortars on the road.',
          onStart: () => audio.play('radioCall'),
          onUpdate: (_t, lt) => {
            drive(lt);
            camera.lookAt(car.position.x, car.position.y + 1.2, car.position.z);
          },
        },
        {
          duration: 5, fov: 38, slow: 0.4,
          fromPos: at(hitX + 9, JEEP.z + 5.5, 1.3), toPos: at(hitX + 8, JEEP.z + 5.2, 1.5), fromLook: at(hitX, JEEP.z, 1.6),
          onStart: () => {
            drive(60);
            audio.play('mortarWhistle', { rate: 0.6 });
          },
          onUpdate: (_t, lt) => {
            if (lt > 0.7 && !blown) {
              blown = true;
              this._destroyCar();
              const p = at(hitX, JEEP.z, 1.1);
              this.blast.start([
                { at: 0, x: p.x + 0.6, y: p.y, z: p.z, size: 1.7 },
                { at: 0.45, x: p.x + 4, y: p.y, z: p.z - 5, size: 1.4 },
                { at: 1.0, x: p.x - 5, y: p.y, z: p.z - 3, size: 1.5 },
              ]);
              cap.flying = true;
              this._flyingCap.visible = true;
              this._flyingCap.position.copy(at(hitX, JEEP.z, 2));
              cap.vel.set(2.6, 5.4, 1.9);
            }
            while (cue < 3 && lt > [0.7, 1.8, 3.2][cue]) {
              audio.play('explosion', { rate: [0.5, 0.65, 0.48][cue] });
              cue += 1;
            }
            if (blown) {
              const k = 0.09 * Math.exp(-(lt - 0.7) * 0.8);
              camera.position.x += Math.sin(lt * 47) * k;
              camera.position.y += Math.sin(lt * 39) * k;
              const c = this._flyingCap.position; // Follow the cap up out of the fire
              camera.lookAt((c.x + hitX) / 2, (c.y + this._H(hitX, JEEP.z) + 1.4) / 2, (c.z + JEEP.z) / 2);
            }
          },
        },
        {
          duration: 4.4, fov: 34,
          fromPos: at(hitX + 9.6, JEEP.z + 7.4, 0.55), toPos: at(hitX + 9.2, JEEP.z + 7.0, 0.5), fromLook: at(hitX + 5, JEEP.z + 3.6, 0.25),
          speaker: OBSERVER,
          text: '[STATIC] The car is burning. Nobody got out. Stop firing.',
          onStart: () => {
            cap.flying = false;
            this._flyingCap.position.copy(at(hitX + 5.6, JEEP.z + 4.2, 0.03));
            this._flyingCap.rotation.set(0.12, 0.7, -0.1);
            audio.play('radioCall');
          },
        },
        {
          duration: 5.6, fov: 36,
          fromPos: at(gx + 0.8, gz + 2.7, 1.75), toPos: at(gx + 0.6, gz + 2.1, 1.7), fromLook: at(gx, gz - 0.6, 1.4),
          speaker: GENERAL,
          text: 'There would have been a driver in that car. … Good. Now show me how I should walk.',
          onStart: () => this._dressPorter(),
        },
        {
          duration: 3.6, fov: 38,
          fromPos: at(gx - 0.6, gz + 0.3, 1.75), toPos: at(gx - 0.4, gz + 0.4, 1.7), fromLook: at(gx + 1.3, gz + 1.0, 1.5),
          speaker: ARJUN,
          text: 'Not so straight, sir. He has carried loads since he was a boy.',
        },
        {
          duration: 4.4, fov: 36,
          fromPos: at(gx + 0.4, gz - 1.4, 1.7), toPos: at(gx + 0.6, gz - 1.2, 1.68), fromLook: at(gx + 2.6, gz + 0.2, 1.4),
          speaker: PORTER,
          text: 'Look at your feet, sahib. We never look up.',
        },
      ],
      {
        onComplete: () => {
          this._busy = false;
          this._destroyCar();
          this._setPhase('gully');
          const p = at(gullyX(38) - 1, 35);
          player.position.copy(p);
          player.velocity.set(0, 0, 0);
          player.yaw = Math.PI;
          player.pitch = 0.12;
          player.bodyYaw = 0;
          player.mesh.position.copy(p);
          this._thapa.mesh.position.copy(at(p.x + 3, 34));
          this._thapa.route = null;
          this._startVip('disguised', p.x - 1.4, 32.5);
          checkpoints.captureSnapshot('cp-x2-gully', player, combat, this.getCheckpointData());
          hud.queueSubtitle(THAPA, 'Down the gully, and keep together. From far away we are two soldiers and a porter.', 4);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _destroyCar() {
    this._car.visible = false;
    this._wreck.visible = true;
    this._wreck.position.copy(this._at(-58, JEEP.z));
    this._wreck.rotation.y = -Math.PI / 2 + 0.3;
  },

  _dressPorter() {
    const { cast, x, z, mid } = this._gather();
    cast.general.mesh.visible = false;
    cast.major.mesh.visible = false;
    cast.disguised.place(x, z - 0.6, this._at(x + 1.2, z + 1, 1.5));
    cast.disguised.mesh.visible = true;
    cast.bearer.place(x + 2.6, z + 0.2, this._at(x, z - 0.6, 1.4));
    cast.me.place(x + 1.3, z + 1.0, this._at(x, z - 0.6, 1.5));
    cast.thapa.place(x - 1.4, z + 0.6, mid);
    cast.rao.mesh.visible = false;
    cast.me.mesh.userData.setPose('idle', this.time, 0.1);
    cast.thapa.mesh.userData.setPose('idle', this.time, 0.1);
  },

  _playEnding(ctx) {
    const { cutscene, audio, combat, player, camera } = ctx;
    this._setPhase('ending');
    this.timer.stop();
    this.vip.stop();
    for (const e of combat.enemies) {
      if (!e.alive) continue;
      e.alive = false;
      e.mesh.visible = false;
    }
    const at = this._at;
    const { disguised, general, bearer, wounded } = this._people;
    const me = new Actor(player.mesh, this._H, audio);
    const thapa = new Actor(this._thapa.mesh, this._H, audio);
    this._last = [me, thapa];
    const pad = at(LZ.x, LZ.z, 0.05);
    const inbound = v(LZ.x + 62, pad.y + 34, LZ.z + 66);
    const home = v(LZ.x - 74, pad.y + 36, LZ.z + 58);
    const cx = LZ.x - 3.6, cz = LZ.z - 2.4;
    for (const a of [me, thapa, disguised, general, bearer]) {
      a.pose = 'idle';
      a.gait = 'walk';
      a.path = [];
    }
    // Porters have brought a wounded man down the gully behind them
    const bx = cx - 0.4, bz = cz - 2.3;
    me.place(cx - 2.7, cz - 1.0, at(cx, cz, 1.5));
    thapa.place(cx - 2.6, cz + 0.5, at(cx, cz, 1.5));
    disguised.place(cx, cz, at(bx, bz, 1.5));
    general.place(cx, cz, at(bx, bz, 1.5));
    general.mesh.visible = false;
    bearer.place(bx, bz, at(cx, cz, 1.5));
    disguised.mesh.visible = bearer.mesh.visible = wounded.mesh.visible = this._stretcher.visible = true;
    const sx = cx + 1.7, sz = cz - 2.6;
    wounded.pose = 'wounded';
    wounded.place(sx, sz + 0.3, at(sx, sz + 6, 0.6));
    this._stretcher.position.copy(at(sx, sz, 0.09));
    this._stretcher.rotation.y = 0;
    const wait = (t) => this._rescue.fly(inbound, pad, t, 7.6, 'arrive');
    const onGeneral = { fov: 34, fromPos: at(cx - 1.0, cz - 2.5, 1.7), toPos: at(cx - 0.95, cz - 2.2, 1.68), fromLook: at(cx, cz, 1.5) };
    const onPorter = { fov: 34, fromPos: at(cx - 1.1, cz - 0.1, 1.65), toPos: at(cx - 1.0, cz - 0.3, 1.62), fromLook: at(bx, bz, 1.45) };
    cutscene.play(
      [
        {
          duration: 8, fov: 50,
          fromPos: at(cx - 4.4, cz - 8.5, 2.2), toPos: at(cx - 3.8, cz - 7.8, 2.1), fromLook: at(LZ.x, LZ.z, 6),
          speaker: PILOT,
          text: '[STATIC] I was told to look for a general. I see two soldiers, a stretcher and two porters.',
          onStart: () => audio.play('radioCall'),
          onUpdate: (_t, lt) => {
            wait(lt);
            this.air.watch(camera, this._rescue, at(LZ.x, LZ.z, 2), Math.min(1, lt / 8) * 0.7);
          },
        },
        {
          duration: 4.4, fov: 42,
          fromPos: at(cx + 0.2, cz - 5.6, 1.6), toPos: at(cx + 0.3, cz - 5.2, 1.55), fromLook: at(cx + 0.7, cz - 1, 1.0),
          speaker: GENERAL, text: 'He goes in first. I can sit on the floor.',
          onStart: () => { disguised.look = wounded.point(0.6); },
          onUpdate: wait,
        },
        {
          ...onGeneral, duration: 4,
          speaker: GENERAL, text: 'Your cap. Thank you. … What is your name?',
          onStart: () => { disguised.look = bearer.point(1.5); },
          onUpdate: wait,
        },
        {
          ...onPorter, duration: 3,
          speaker: PORTER, text: 'Stanzin, sahib. From Hanu.',
          onUpdate: wait,
        },
        { // His own beret again
          ...onGeneral, duration: 6.4,
          speaker: GENERAL, text: 'Thirty-one years in uniform, Stanzin, and this morning nobody up here looked at me. Is it always like that?',
          onStart: () => {
            disguised.mesh.visible = false;
            general.mesh.visible = true;
          },
          onUpdate: wait,
        },
        {
          ...onPorter, duration: 3.2,
          speaker: PORTER, text: 'Every day, sahib.',
          onUpdate: wait,
        },
        {
          duration: 4.4, fov: 36,
          fromPos: at(cx - 3.4, cz - 1.7, 1.75), toPos: at(cx - 3.2, cz - 1.6, 1.72), fromLook: at(cx, cz, 1.45),
          speaker: GENERAL, text: 'Does anybody up here write down their names?',
          onStart: () => { general.look = thapa.point(1.5); },
          onUpdate: wait,
        },
        {
          duration: 4, fov: 34,
          fromPos: at(cx - 0.7, cz - 0.6, 1.7), toPos: at(cx - 0.9, cz - 0.5, 1.7), fromLook: at(cx - 2.6, cz + 0.5, 1.5),
          speaker: THAPA, text: 'I do, sahib. He is the twelfth.',
          onUpdate: wait,
        },
        { // The general salutes first
          duration: 6, fov: 40,
          fromPos: at(cx + 3.6, cz - 0.4, 1.5), toPos: at(cx + 3.2, cz - 0.5, 1.5), fromLook: at(cx - 0.6, cz - 1.1, 1.35),
          onStart: () => {
            general.look = me.look = thapa.look = bearer.point(1.5);
            general.pose = 'salute';
          },
          onUpdate: (t, lt) => {
            wait(t);
            if (lt > 1.6) me.pose = thapa.pose = 'salute';
          },
        },
        {
          duration: 6.4, fov: 50,
          fromPos: at(cx - 5.2, cz - 0.3, 1.7), toPos: at(cx - 5.0, cz - 0.4, 1.8), fromLook: at(LZ.x, LZ.z, 3),
          speaker: ARJUN, text: 'I have walked past him every morning for a month, ustad. I never asked him his name.',
          onStart: () => { // On board
            general.mesh.visible = wounded.mesh.visible = this._stretcher.visible = false;
            me.pose = thapa.pose = 'idle';
            me.look = thapa.look = bearer.look = at(LZ.x, LZ.z, 4);
          },
          onUpdate: (_t, lt) => {
            this._rescue.fly(pad, home, Math.max(0, lt - 0.8), 6.4, 'leave');
            this.air.watch(camera, this._rescue, me.point(1.4), 0.35);
          },
        },
        {
          duration: 5, fov: 38,
          fromPos: at(cx - 0.2, cz + 0.3, 1.7), toPos: at(cx - 0.4, cz + 0.2, 1.7), fromLook: at(cx - 2.6, cz - 0.1, 1.45),
          speaker: THAPA, text: 'Then ask the others. They come up again tonight.',
          onStart: () => {
            me.look = thapa.point(1.5);
            thapa.look = me.point(1.5);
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

  /* ================================================================== rules */
  /* Everything a phase needs, so that restoring a checkpoint gives the same state as playing to it. */
  _setPhase(phase) {
    this.phase = phase;
    const { player } = this._ctx;
    const inGully = phase === 'gully' || phase === 'stand';
    const over = inGully || phase === 'ending';
    this.allowEnemyFire = phase !== 'ending' && phase !== 'jeep';
    Object.assign(this._bounds, FULL, over ? { minX: -6, maxX: 28, minZ: 30, maxZ: 118 } : { minX: -27, maxX: 27, minZ: -12.6, maxZ: 35 });

    this.gun.leave();
    this.gun.enabled = phase === 'gun';
    player.speedMultiplier = 1;
    this.waves.setEnabled(phase === 'gun');
    this.artillery.setEnabled(phase === 'shelter' || phase === 'gun' || phase === 'decoy');
    this.pill.classList.toggle('hidden', phase !== 'gun');
    this._shellIn = 2.5;

    const { general, disguised, major, imran, bearer, wounded } = this._people;
    wounded.mesh.visible = this._stretcher.visible = false; // Both come down the gully at the very end
    bearer.mesh.visible = !over;
    bearer.pose = 'idle';
    if (!over) {
      bearer.place(BUNKER.x + 0.9, BUNKER.z + 2.2, this._at(BUNKER.x, BUNKER.z + 6, 1.4)); // Out of the shelling
      disguised.mesh.visible = false;
      general.mesh.visible = true;
      general.pose = 'idle';
      if (phase !== 'shelter') {
        general.place(BUNKER.x - 0.3, BUNKER.z + 0.4, this._at(BUNKER.x, BUNKER.z + 6, 1.4));
        major.place(BUNKER.x + 1.1, BUNKER.z + 0.9, this._at(BUNKER.x, BUNKER.z + 6, 1.4));
      } else major.place(PAD.x - 5.6, PAD.z - 2.6);
      major.pose = phase === 'shelter' ? 'crouch' : 'idle';
      major.mesh.visible = imran.mesh.visible = true;
    } else {
      general.mesh.visible = false;
      disguised.mesh.visible = true;
    }
    imran.pose = 'radio';

    // Thapa comes along to the landing ground; Rao keeps the base
    this._rao.mesh.visible = this._rao.active = !over;
    this._thapa.mesh.visible = this._thapa.active = true;
    this._thapa.mode = over ? 'follow' : 'hold';

    const has = (id) => this.decoy.includes(id);
    if (phase !== 'jeep') {
      this._car.visible = !over;
      this._wreck.visible = over;
      this._car.position.copy(this._at(JEEP.x, JEEP.z));
      this._car.rotation.set(0, -Math.PI / 2, 0);
      if (over) this._destroyCar();
      this._flyingCap.visible = over;
    }
    this._dummy.visible = has('car');
    this._capOnPost.visible = this._coat.visible = !has('cap');
  },

  _fail(why) {
    this._failing ||= why; // Carried out at the end of update
  },

  _restart(ctx) {
    const why = this._failing;
    this._failing = null;
    ctx.audio.play('alertSting');
    ctx.checkpoints.restore(ctx.player, ctx.combat, (data) => this.restoreCheckpointData(data));
    ctx.hud.showToast(`${why} Back to the last checkpoint`, 4.2);
  },

  /* Enemy shells: near the player and the general on the run, at the gun while it is firing. */
  _shell(dt, ctx) {
    this._shellIn -= dt;
    if (this._shellIn > 0) return;
    const p = ctx.player.position;
    const spread = (n) => (Math.random() - 0.5) * 2 * n;
    const easy = this._easy;
    if (this.phase === 'shelter') {
      this._shellIn = easy ? 2.4 : 1.7;
      this.artillery.spawnShell({ x: p.x - 4 + spread(8), z: p.z - 2 + spread(8), fuse: 2.6, radius: 5.4, damage: 34 });
    } else if (this.phase === 'gun') {
      this._shellIn = (easy ? 21 : 15) + Math.random() * 5;
      if (this.waves.waveIndex < 1) return; // The first wave is for learning the gun
      if (this.gun.manned) {
        this.artillery.spawnShell({ x: GUN.x + spread(1.5), z: GUN.z + 1 + spread(1.5), fuse: easy ? 4.4 : 3.6, radius: 6, damage: 52 });
        ctx.hud.queueSubtitle(THAPA, 'Bomb! Leave the gun, Arjun, move!', 2);
      } else this.artillery.spawnShell({ x: p.x + spread(6), z: Math.max(-6, p.z + spread(6)), fuse: 3, radius: 5.5, damage: 40 });
    } else if (this.phase === 'decoy') {
      this._shellIn = easy ? 6 : 4.2;
      this.artillery.spawnShell({ x: p.x + spread(10), z: p.z + spread(9), fuse: 2.8, radius: 5.4, damage: 34 });
    }
  },

  _callBofors(ctx) {
    if (this.bofors <= 0 || this.boforsWait > 0) return;
    const { camera, audio, hud } = ctx;
    const hit = aimedAt(camera, this._H);
    if (!hit) {
      hud.showToast('Look at the ground where the shells should fall', 2.2);
      return;
    }
    if (hit.z > -18) {
      hud.showToast('Too close to our own line. Aim further out', 2.2);
      return;
    }
    this.bofors -= 1;
    this.boforsWait = 12;
    audio.play('artyCall');
    this._guns.forEach((g, i) => { g.fireIn = 0.35 + i * 0.4; });
    this.artillery.spawnBracket({ centerX: hit.x, centerZ: hit.z, count: 4, spacing: 7.5, dirX: 1, dirZ: 0, stagger: 0.45, fuse: 2.3, radius: 9, damage: 14 });
    hud.showToast('Bofors firing', 2);
  },

  _updateGuns(dt, ctx) {
    for (const g of this._guns) {
      if (g.fireIn > 0) {
        g.fireIn -= dt;
        if (g.fireIn <= 0) {
          fireHowitzer(g.mesh, ctx.combat.particles);
          ctx.audio.play('grenadeBoom', { pos: g.mesh.position, rate: 1.3 });
        }
      }
      recoilHowitzer(g.mesh, dt);
    }
  },

  /* Enemies in the gully arrive as Arjun gets there, so one fight does not wake the next. */
  _updateGully(ctx) {
    const { combat, player, hud, checkpoints } = ctx;
    const z = player.position.z;
    const add = (id, role, x, ez, alerted = false) => combat.spawnEnemy({ id, role, x, z: ez, ry: alerted ? 0 : Math.PI, range: 46, alerted });
    if (this.ambush === 0 && z > 38) {
      this.ambush = 1;
      add('x2-g1', 'rifleman', gullyX(63) - 1.4, 63);
      add('x2-g2', 'rifleman', gullyX(65) + 1.6, 65);
      add('x2-g3', 'flanker', gullyX(68), 68);
      hud.queueSubtitle(THAPA, 'Three men ahead, searching the gully. They will want to see his load. Smoke or bullets, Arjun?', 4.4);
    } else if (this.ambush === 1 && z > 67) {
      checkpoints.captureSnapshot('cp-x2-gully-2', player, combat, this.getCheckpointData()); // Before the next group, so it comes again
      this.ambush = 2;
      add('x2-h1', 'gunner', gullyX(88), 88);
      add('x2-h2', 'rifleman', gullyX(85) - 1.6, 85);
      add('x2-h3', 'rifleman', gullyX(91) + 1.8, 91);
      add('x2-h4', 'flanker', gullyX(93) - 1, 93);
      hud.queueSubtitle(HQ, '[STATIC] There was nobody in the car. He is on foot. Search the gully, and look at every face.', 4.2);
      hud.queueSubtitle(GENERAL, 'So now they look.', 2.4);
    }
  },

  _startStand(ctx) {
    const { player, checkpoints, combat, hud } = ctx;
    this._setPhase('stand');
    player.addAmmo(40);
    player.grenades = Math.max(player.grenades, 2);
    player.smokeGrenades = Math.max(player.smokeGrenades, 1);
    this.vip.holdAt = { x: LZ.x + 1, z: LZ.z + 3 };
    this.standWave = 0;
    this.timer.start(STAND_TIME, 'CHEETAH LANDS IN');
    checkpoints.captureSnapshot('cp-x2-stand', player, combat, this.getCheckpointData());
    hud.queueSubtitle(IMRAN, '[STATIC] The Cheetah is on its way to you. Less than a minute. Keep that landing ground clear.', 3.6);
  },

  _updateStand(ctx) {
    const { combat } = ctx;
    const due = [40, 28, 15];
    if (this.standWave >= due.length || this.timer.left > due[this.standWave]) return;
    const n = this.standWave;
    this.standWave += 1;
    const spots = [
      [['rifleman', gullyX(80) - 1, 80], ['rifleman', gullyX(78) + 1, 78], ['flanker', gullyX(76), 76]],
      [['rifleman', gullyX(80), 80], ['gunner', -2, 92], ['rifleman', 25, 93]],
      [['flanker', gullyX(80), 80], ['rifleman', gullyX(77) + 1, 77], ['rifleman', 25, 96], ...(this._easy ? [] : [['flanker', -2, 97]])],
    ][n];
    spots.forEach(([role, x, z], i) => {
      const e = combat.spawnEnemy({ id: `x2-s${n}-${i}`, role, x, z, range: 60, alerted: true });
      combat.sendInterceptOrder(e, LZ.x + (i - 1) * 5, 96);
    });
  },

  _updateDecoy(dt, ctx) {
    const { player, input, audio, hud, compass } = ctx;
    const jobs = [
      { id: 'cap', label: 'Take the general’s cap and coat', x: BUNKER.x + 2.5, z: BUNKER.z + 1.9, tag: 'CAP AND COAT' },
      { id: 'sacks', label: 'Take two flour sacks', x: -17.7, z: 14.9, tag: 'FLOUR SACKS' },
      { id: 'car', label: 'Put the coat on the seat and let the brake off', x: JEEP.x, z: JEEP.z, tag: 'CAR' },
    ];
    const next = jobs.find((j) => !this.decoy.includes(j.id));
    if (!next) return '';
    compass.setObjective({ label: next.tag, x: next.x, z: next.z });
    hud.setObjective(
      ['Fetch the general’s cap and coat.', 'Fetch two flour sacks from the cook tent.', 'Put cap, coat and sacks into the car and let it roll.'][jobs.indexOf(next)],
      `READY: ${this.decoy.length} OF 3`
    );
    const p = player.position;
    if (Math.hypot(p.x - next.x, p.z - next.z) > (next.id === 'car' ? 3.2 : 2.3)) {
      this._hold = 0;
      return '';
    }
    if (!input.isDown('KeyE') || input.isAiming()) {
      this._hold = 0;
      return `[Hold E] ${next.label}`;
    }
    this._hold = (this._hold || 0) + dt;
    const need = next.id === 'car' ? 2 : 1.1;
    if (this._hold < need) return `${next.label} … ${Math.round((this._hold / need) * 100)}%`;
    this._hold = 0;
    this.decoy.push(next.id);
    audio.play('pickup');
    if (next.id === 'cap') {
      this._capOnPost.visible = this._coat.visible = false;
      hud.queueSubtitle(GENERAL, 'There is a letter in the pocket. Give me that first.', 2.8);
    } else if (next.id === 'sacks') {
      hud.queueSubtitle(ARJUN, 'Under the coat they will do for shoulders. From the ridge, at least.', 3);
    } else {
      this._dummy.visible = true;
      this._playDecoy(ctx);
    }
    return '';
  },

  update(dt, ctx) {
    const { player, hud, combat, cutscene, compass, input } = ctx;
    this.time += dt;
    this.air.update(dt);
    this.blast.update(dt);
    this._updateGuns(dt, ctx);
    if (!this.vip.active) for (const k of ['general', 'disguised']) this._people[k].tick(dt);
    this._people.major.tick(dt);
    this._people.imran.tick(dt);
    this._people.bearer.tick(dt);
    if (this._people.wounded.mesh.visible) this._people.wounded.tick(dt);
    if (this.phase === 'ending') for (const a of this._last || []) a.tick(dt);

    const cap = this._capFlight;
    if (cap?.flying) {
      const m = this._flyingCap;
      cap.vel.y -= 9.81 * dt;
      m.position.addScaledVector(cap.vel, dt);
      m.rotation.x += dt * 5;
      m.rotation.z += dt * 3.2;
      m.position.y = Math.max(m.position.y, this._H(m.position.x, m.position.z) + 0.05);
    }
    if (cutscene.active || this.phase === 'ending' || this.phase === 'done') return;

    this.artillery.update(dt);
    this.timer.update(dt);
    this.vip.update(dt);
    if (player.dead) return;
    this._shell(dt, ctx);
    const p = player.position;
    let prompt = '';

    if (this.phase === 'shelter') {
      compass.setObjective({ label: 'BUNKER', x: BUNKER.x, z: BUNKER.z + 2 });
      hud.setObjective('Lead the general to the bunker. Keep out of the red rings.', 'STAY TOGETHER');
      const g = this.vip.mesh.position;
      const close = (q) => Math.hypot(q.x - BUNKER.x, q.z - BUNKER.z - 1.6) < 5;
      if (close(p) && close(g)) this._reachBunker(ctx);
    } else if (this.phase === 'gun') {
      const gunPrompt = this.gun.update(dt);
      if (this.gun.manned) player.heal(dt * (this._easy ? 9 : 6)); // Behind the shield and the bags
      const cratePrompt = this.waves.update(dt);
      if (cutscene.active) return; // The last wave fell
      this.boforsWait = Math.max(0, this.boforsWait - dt);
      say(this.pill, this.bofors <= 0 ? 'Bofors: no calls left' : this.boforsWait > 0 ? `Bofors ready in ${Math.ceil(this.boforsWait)} s` : `Bofors [Y] ${this.bofors}`);
      if (input.consumeJustPressed('KeyY')) this._callBofors(ctx);
      compass.setObjective({ label: this.gun.manned ? 'RIDGE' : 'HEAVY GUN', x: 0, z: this.gun.manned ? -60 : GUN.z });
      hud.setObjective('Hold the base. Heavy gun [E], Bofors [Y].', `ENEMY: ${combat.aliveCount()}`);
      prompt = this.gun.manned ? gunPrompt : cratePrompt || gunPrompt;
    } else if (this.phase === 'decoy') {
      prompt = this._updateDecoy(dt, ctx);
      if (cutscene.active) return;
    } else if (this.phase === 'gully') {
      this._updateGully(ctx);
      compass.setObjective({ label: 'LANDING GROUND', x: LZ.x, z: LZ.z });
      hud.setObjective('Bring the general down the gully to the landing ground.', `ENEMY: ${combat.aliveCount()}`);
      const g = this.vip.mesh.position;
      if (p.z > 99 && g.z > 92 && !this._failing) this._startStand(ctx);
    } else if (this.phase === 'stand') {
      this._updateStand(ctx);
      compass.setObjective({ label: 'GENERAL', x: LZ.x + 1, z: LZ.z + 3 });
      hud.setObjective('Hold the landing ground until the Cheetah is down.', `ENEMY: ${combat.aliveCount()}`);
      if (!this.timer.running && !this._failing) {
        this._playEnding(ctx);
        return;
      }
    }
    if (this.phase === 'decoy' && !this.timer.running) this._fail('The next company reached the base.');
    hud.setPrompt(prompt || '');
    if (this._failing) this._restart(ctx);
  },

  /* ================================================================== checkpoints */
  getCheckpointData() {
    return {
      phase: this.phase,
      decoy: [...this.decoy],
      bofors: this.bofors,
      ambush: this.ambush,
      timeLeft: this.timer.running ? this.timer.left : 0,
      waves: this.waves.getCheckpointData(),
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this._busy = false;
    this._failing = null;
    this.decoy = [...data.decoy];
    this.bofors = data.bofors;
    this.boforsWait = 0;
    this.ambush = data.ambush;
    this.standWave = 0;
    this._capFlight = null;
    this.artillery.clearShells();
    this.vip.stop();
    this.waves.restoreCheckpointData(data.waves);
    this._setPhase(data.phase === 'intro' ? 'shelter' : data.phase);
    const { player } = this._ctx;
    const { x, z } = player.position;
    if (this.phase === 'shelter') this._startVip('general', PAD.x - 3, PAD.z - 1);
    if (this.phase === 'gully') this._startVip('disguised', x - 1, z - 2);
    if (this.phase === 'stand') {
      this._startVip('disguised', LZ.x + 1, LZ.z + 1);
      this.vip.holdAt = { x: LZ.x + 1, z: LZ.z + 3 };
    }
    if (this.phase === 'gully' || this.phase === 'stand') {
      this._thapa.mesh.position.copy(this._at(x + 1.6, z - 1.4));
      this._thapa.route = null;
    }
    if (this.phase === 'decoy') this.timer.start(Math.max(data.timeLeft, 70), 'NEXT ATTACK IN');
    else if (this.phase === 'stand') this.timer.start(STAND_TIME, 'CHEETAH LANDS IN');
    else this.timer.stop();
  },

  dispose() {
    for (const f of ['gun', 'waves', 'artillery', 'timer', 'vip', 'blast', 'briefingMap', 'air']) {
      this[f]?.dispose();
      this[f] = null;
    }
    this.pill?.remove();
    this._people = {};
    this._guns = [];
    this._last = this._capFlight = this._stretcher = null;
    this._thapa = this._rao = this._H = this._at = this._ctx = null;
  },
};
