/* Chapter 6: Point 4875 (the night of 6 to 7 July 1999)
   13 JAK Rifles hold the top, and the enemy keeps coming back for it. Four tired men shut the saddle behind
   them for one night, with three boxes of ammunition. At first light the ledge above has to be cleared:
   Arjun and Lieutenant Rao climb up to it, and Havildar Thapa stays behind with the machine gun.
   Phases: waves (three attacks, features/wave-defense.js) → the count → box → push (Negi's rope and two
   bunkers) → down → the notebook.
   - The machine gun is Thapa's throughout. It can be heard from the ledge, until it stops (_serveGun).
   - [Y] calls our guns, on the radio set that was Imran's.
   The two battalions, the counterattacks, the ledge and the date are real. The squad, the saddle and the two
   bunkers are not. */
import { THREE } from '../core/three-global.js';
import { say } from '../core/dom.js';
import { flicker } from '../core/flashes.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';
import { Kit, along, panel, rod } from '../core/scenery-props.js';
import { ArtillerySystem, aimedAt } from '../features/artillery.js';
import { BriefingMap } from '../features/briefing-map.js';
import { ColdMeterFeature } from '../features/cold-meter.js';
import { FarBattle } from '../features/far-battle.js';
import { GUN_MUZZLE, createHeavyGun } from '../features/heavy-gun.js';
import { MedicKitFeature } from '../features/medic.js';
import { NotebookCard } from '../features/notebook-card.js';
import { ParachuteFlare } from '../features/parachute-flare.js';
import { RopeClimbFeature } from '../features/rope-climb.js';
import { SquadOrdersFeature } from '../features/squad-orders.js';
import { MachineGunNest } from '../features/strongpoint.js';
import { WaveDefenseFeature } from '../features/wave-defense.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const at = (x, y, z) => new THREE.Vector3(x, y, z);
const between = (a, b) => a + Math.random() * (b - a);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const ARJUN = 'Sepoy Arjun Singh';
const THAPA = 'Havildar Thapa';
const RAO = 'Lt. Sameer Rao';
const RAWAT = 'Sepoy Rawat';
const PORTER = 'Porter';
const GUNS_RADIO = 'Gun Position (Radio)';

const BOUNDS = { minX: -28, maxX: 28, minZ: -44, maxZ: 60 }; // Where the player can go
const ROPE = { x: 13, bot: 5.4, top: -7.6 }; // z of its two ends
const ROCK = { x: 7.2, foot: 4.6, top: -6.4 }; // East of this x, and between these z, it is too steep to walk
const GUN = { x: -14.6, z: 34.5 }; // Thapa's. It looks west, down the lower trail
const PIVOT = 0.87; // Metres above the ground. Its legs are dug in, so that a kneeling man can fire it
const BEHIND_GUN = 1.12;

/* The two bunkers on the ledge. yaw: where the gun looks; 0 is south, down at the saddle. */
const FIRST = { x: -5, z: -18, yaw: -0.25 };
const SECOND = { x: 9, z: -33, yaw: -1.7 }; // West along the ledge, at 13 JAK Rifles
const TOP = { x: -88, z: -42 }; // The top of Point 4875, beyond the playable area
const FLAG = { x: -80, z: -38 };
const PIMPLE = { x: -96, z: 78 }; // Pimple Two, where 17 Jat are fighting tonight

const WALLS = [ // Sandbags: x, z, turn, bags, rows
  [-7.2, 31.5, 0.28, 6, 4], [0, 30.2, 0, 6, 4], [7.2, 31.5, -0.28, 6, 4], // Facing the slope
  [-16.6, 34.6, Math.PI / 2, 5, 2], [-14, 32.2, 0, 6, 4], // Round the machine gun
  [13.4, 30.8, -0.45, 4, 3], // Rawat's
];
const ROCKS = [
  [-12, 14.5, 1.8], [-5.5, 13.5, 1.5], [4.5, 13, 1.6], [17.5, 15.5, 1.8], [-21, 22.5, 2], [21, 21, 2], // Below the slope
  [-26, 31.5, 1.7], [-23, 39.5, 1.5], [-33, 38, 1.9], // On the lower trail
  [11, -15.5, 1.6], [2.5, -14.5, 1.5], [-12.5, -15, 1.7], [-1, -23.5, 1.7], [15.5, -24, 1.8], [4.5, -27.5, 1.6], // On the ledge
  [-8, -29, 1.8], [-15.5, -24, 1.9], [-20.5, -30.5, 1.9], [-23, -23, 1.8], [1, -38, 1.7], [15.5, -38, 1.8],
];
const GRAVES = [[12.5, 39.4], [14.4, 39.7], [16.3, 39.5]];

const RAWAT_AT = [12.7, 32.3];
const RAWAT_YAW = 2.75; // Towards the slope, over his sandbags
const THAPA_AT = [-13.4, 33.3]; // Where he sits down at the end, against the sandbags
const STOVE = { x: -2.5, z: 36.6, r: 3.4 };
const BELTS = { x: -0.6, z: 38.7 }; // The last box of belts for the machine gun
const BELTS_TO = { x: -12.9, z: 35.7 };

// 13 JAK Rifles on the ledge: behind rocks while the second bunker fires, and once it is silent
const JAK_WAIT = [[-25.1, -22.4], [-25.7, -24.2], [-22.9, -29.8], [-23.6, -31.5]];
const JAK_ON = [[-16.5, -27.2], [-12.6, -32], [-11, -25.6], [-18.5, -33.2]];
// Where the men who came up the lower trail are found in the morning
const FALLEN = [[-20.4, 33.4, 1.9], [-22.6, 36.2, 1.2], [-25, 34.2, 1.7], [-27.7, 36.8, 0.8], [-30.2, 33, 2.2], [-24.2, 31.4, 1.4]];

// An attacker: where he starts, how long he waits, and where he stops running and begins to fight
const man = (role, x, z, delay, toX, toZ) => ({ role, x, z, delay, approach: { x: toX, z: toZ } });
const ATTACKS = [
  {
    label: '2130 HRS',
    breather: 24,
    enemies: [
      man('rifleman', -6, -7, 0, -7, 16.5), man('rifleman', 4, -9, 0.4, 3.5, 16.4), man('rifleman', -15, -3, 1.6, -14, 18),
      man('flanker', 29, 6, 3, 18, 22.5), man('rifleman', 26, 3, 4, 16, 19),
    ],
  },
  {
    label: '0110 HRS',
    breather: 22,
    enemies: [
      man('gunner', -8, -10, 0, -9, 16), man('caller', 2, -11, 0.6, 1.5, 15.6), man('rifleman', -3, -7, 1.6, -2.6, 16.4),
      man('rifleman', -46, 33, 2.4, -21, 34), man('rifleman', -49, 36, 3.4, -22, 37), man('flanker', -52, 34, 6, -20.6, 29.8),
    ],
  },
  {
    label: '0340 HRS',
    breather: 0,
    enemies: [
      man('gunner', -11, -10, 0, -9.5, 16), man('caller', 3, -11, 0.5, 2, 15.6), man('rifleman', -2, -8, 1.4, -2, 16.6),
      man('flanker', 32, 6, 2.6, 19, 23.5), man('rifleman', 27, 3, 3.4, 16.4, 19.6),
      man('rifleman', -47, 35, 5, -21.4, 35.2), man('rifleman', -51, 33, 7, -21, 31.4), man('rifleman', 30, 9, 9, 18.6, 26),
    ],
  },
];
const THIRD = 2; // Index of the last attack, in which Thapa is hit

// The men on the ledge, beside those at the two guns
const ON_LEDGE = [
  { id: 'first-1', role: 'rifleman', x: -9.6, z: -15.6, ry: 0 }, { id: 'first-2', role: 'rifleman', x: 0.6, z: -20.6, ry: 0 },
  { id: 'second-1', role: 'flanker', x: 12.6, z: -26.2, ry: -1.6 }, { id: 'second-2', role: 'caller', x: 5.2, z: -37.4, ry: -1.6 },
  { id: 'second-3', role: 'rifleman', x: 15, z: -33.4, ry: -1.6 }, { id: 'second-4', role: 'rifleman', x: 2.4, z: -31.2, ry: -1.6 },
];

// 17 Jat on the next height
const FAR = [
  { from: { x: [-106, -90], z: [60, 74] }, to: { x: [-84, -62], z: [80, 104] }, theirs: true },
  { from: { x: [-84, -62], z: [80, 104] }, to: { x: [-106, -90], z: [60, 74] }, theirs: false },
];

// The night: 0 is dusk, 1 the darkest hour, 2 first light
const LIGHT = { waves: [0.42, 0.82, 1], box: 1.14, push: 1.34, ledge: 1.52, down: 1.72 };

const PASSED_ON = [
  '[STATIC] We knew his voice. Three rounds on the way, Arjun.',
  '[STATIC] Three rounds on the way. Heads down.',
  '[STATIC] Three more. After these the barrels have to cool.',
];
const CALLS = PASSED_ON.length;

/* How far up a rock face of `wide` metres, whose foot is at z `foot`, this is: 0 to 1. */
const face = (z, foot, wide) => {
  const u = clamp((foot - z) / wide, 0, 1);
  return u * (0.75 + 0.25 * u);
};

function create4875HeightFn() {
  return (x, z) => {
    // From our side up to the saddle. North of it a slope of scree, and to the east of that a rock face
    let h = 6 + 4.5 * smoothstep(-z, -52, -44);
    const u = clamp((14 - z) / 26, 0, 1);
    h += lerp(u * u * 16, 1.2 * clamp((14 - z) / 9, 0, 1) + face(z, 4, 10) * 14.8, smoothstep(x, 5.5, 8.5));
    // The ground rises on both sides, except where the lower trail comes up from the west
    const trail = Math.exp(-(((z - 35) / 8.5) ** 4)) * smoothstep(-x, 14, 22);
    h += 11 * smoothstep(Math.abs(x), 19, 46) * smoothstep(-z, -44, -30) * (1 - trail);
    h -= trail * clamp((-x - 16) * 0.33, 0, 14);
    h += 26 * Math.exp(-((x - TOP.x) ** 2) / 900 - ((z - TOP.z) ** 2) / 1300);
    h += 22 * Math.exp(-((x - PIMPLE.x) ** 2) / 500 - ((z - PIMPLE.z) ** 2) / 500);
    // Uneven, except on the saddle, along the rope and round the bunkers
    const flat = Math.min(
      smoothstep(Math.max(Math.abs(x) - 19, 16 - z, z - 44), 0, 5),
      smoothstep(Math.max(Math.abs(x - ROPE.x) - 5, ROPE.top - 6 - z, z - ROPE.bot - 10), 0, 5),
      ...[FIRST, SECOND].map((p) => smoothstep(Math.hypot(x - p.x, z - p.z), 8, 14))
    );
    h += Math.sin(x * 0.11 + z * 0.09) * 0.9 * flat;
    if (z < -46) h -= (-46 - z) * 0.8;
    if (z > 76) h -= (z - 76) * 0.8;
    return h;
  };
}

const CH6_MAP_SVG = `
  <defs>
    <pattern id="bmap-grid6" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(220,185,150,0.16)" stroke-width="0.9"/>
    </pattern>
    <marker id="bmap-arr6" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#ff744d"/>
    </marker>
    <marker id="bmap-arr6b" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#7fa8d8"/>
    </marker>
  </defs>
  <rect width="680" height="390" fill="#231c1e"/>
  <rect width="680" height="390" fill="url(#bmap-grid6)"/>
  <g fill="none" stroke="rgba(235,195,160,0.28)" stroke-width="1.2">
    <ellipse cx="118" cy="82" rx="42" ry="28"/>
    <ellipse cx="132" cy="92" rx="92" ry="58"/>
    <path d="M 206 60 Q 360 40, 560 62 Q 630 84, 610 128 Q 470 158, 300 150 Q 232 146, 214 128"/>
    <path d="M 60 214 Q 200 190, 330 214 Q 470 226, 640 206"/>
    <ellipse cx="104" cy="322" rx="54" ry="34"/>
  </g>
  <path d="M 100 86 L 118 64 L 136 86 Z" fill="#7fa8d8"/>
  <text x="118" y="54" text-anchor="middle" font-family="monospace" font-size="12" fill="#ffe4d8" font-weight="bold">POINT 4875</text>
  <text x="62" y="112" font-family="monospace" font-size="10" fill="#b9d2f0" font-weight="bold">13 JAK RIFLES</text>
  <!-- The ledge, to be cleared at first light -->
  <text x="392" y="48" text-anchor="middle" font-family="monospace" font-size="10" fill="#d8b9a0">THE LEDGE</text>
  <path d="M 178 96 C 240 86, 300 92, 372 96" fill="none" stroke="#7fa8d8" stroke-width="2.6" stroke-dasharray="7 5" marker-end="url(#bmap-arr6b)"/>
  <circle cx="452" cy="128" r="11" fill="rgba(255,90,60,0.22)" stroke="#ff6b4d" stroke-width="1.8"/>
  <circle cx="520" cy="86" r="11" fill="rgba(255,90,60,0.22)" stroke="#ff6b4d" stroke-width="1.8"/>
  <!-- The saddle, and how they come at it -->
  <rect x="392" y="236" width="172" height="78" rx="12" fill="rgba(127,168,216,0.16)" stroke="#7fa8d8" stroke-dasharray="6 4"/>
  <text x="478" y="270" text-anchor="middle" font-family="monospace" font-size="11" fill="#eaf2ff" font-weight="bold">THE SADDLE</text>
  <text x="478" y="286" text-anchor="middle" font-family="monospace" font-size="10" fill="#b9d2f0">FOUR MEN</text>
  <g fill="none" stroke="#ff744d" stroke-width="2.6">
    <path d="M 470 148 L 474 224" marker-end="url(#bmap-arr6)"/>
    <path d="M 196 268 C 260 276, 320 280, 380 278" marker-end="url(#bmap-arr6)"/>
    <path d="M 628 168 C 616 206, 598 230, 574 246" marker-end="url(#bmap-arr6)"/>
  </g>
  <text x="212" y="260" font-family="monospace" font-size="10" fill="#ffb09e" font-weight="bold">LOWER TRAIL</text>
  <!-- 17 Jat -->
  <text x="104" y="318" text-anchor="middle" font-family="monospace" font-size="10" fill="#ffe4d8">PIMPLE TWO</text>
  <text x="104" y="334" text-anchor="middle" font-family="monospace" font-size="10" fill="#b9d2f0" font-weight="bold">17 JAT</text>
  <path d="M 478 372 L 478 322" fill="none" stroke="#7fa8d8" stroke-width="2.2" marker-end="url(#bmap-arr6b)"/>
  <text x="490" y="366" font-family="monospace" font-size="10" fill="#b9d2f0">porters</text>
`;

export default {
  id: 'ch06-point-4875',
  label: 'CH 6',
  title: 'Point 4875',
  date: '6–7 July 1999',
  atmosphere: 'dusk',
  fogDensityOverride: 0.0058,
  windLevel: 0.068,
  windFreq: 390,
  allowEnemyFire: true,
  endingLine: 'Havildar Thapa kept the saddle shut until the ledge was clear, on the morning of 7 July. The notebook is with Arjun now.',
  historicalNote:
    'What really happened: Point 4875 looks down on the road in the Mushkoh valley. 13 JAK Rifles took it between 4 and 7 July 1999, while 17 Jat fought for the heights beside it. Men of 28 Rashtriya Rifles helped to carry the ammunition up, and all along the front porters from the villages did the same. On Area Flat Top, Rifleman Sanjay Kumar charged a machine-gun post although he had been hit, and turned its gun on the next one. He lived to receive the Param Vir Chakra. The enemy counterattacked at night. On 7 July Captain Vikram Batra, still weak from a fever, volunteered to clear the ledge north of the top and was killed there. He was given the Param Vir Chakra after his death, and the peak now carries his name. Captain Anuj Nayyar of 17 Jat was killed the same day on Pimple Two, and received the Maha Vir Chakra. Indian soldiers buried many of the enemy’s dead with the prayers of their own faith. Invented for the game: the squad, the saddle, the two bunkers, and the deaths of Rawat and Thapa.',

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, featureHud, input, audio, decals } = ctx;
    this._ctx = ctx;

    const segs = quality === 'low' ? 104 : quality === 'high' ? 168 : 136;
    const land = KargilGraphics.terrain(240, 56, segs, {
      snowLine: 18,
      erosionSteps: quality === 'low' ? 6 : 12,
      heightFn: create4875HeightFn(),
      usePbr: quality !== 'low',
      crags: { ...BOUNDS },
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._H = H;

    // The sun is setting. The night and the morning are blended in (_setLight)
    atmosphere.apply('dusk', { heightAt: H, quality, fogDensityOverride: this.fogDensityOverride, fogBaseY: 6, moonless: true });
    const rocky = quality !== 'low';
    const rockMat = KargilGraphics.rockMaterial(18, rocky);
    world.add(KargilGraphics.horizonPeaks(320, 155));
    const clear = [{ ...ROPE, z: -1, r: 9 }, { ...FIRST, r: 7 }, { ...SECOND, r: 7 }];
    world.add(KargilGraphics.screeRocks(H, rocky ? 260 : 110, 165, (x, z) => (Math.abs(x) < 19 && z > 14 && z < 46) || clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)));
    world.add(KargilGraphics.crags(H, { inner: BOUNDS, area: 240, n: rocky ? 44 : 14, mat: rockMat }));

    const obstacles = [];
    for (const [x, z, r] of ROCKS) {
      const mesh = placeOnTerrain(KargilGraphics.boulder(r, rockMat), H, x, z, z * 0.15, r * 0.25);
      world.add(mesh);
      obstacles.push({ x, z, r: r * 0.85, h: r * 1.15, y: H(x, z), blocksLOS: true, material: 'rock', mesh });
    }
    for (const [x, z, turn, bags, rows] of WALLS) {
      world.add(placeOnTerrain(createAsset('sandbagWall', bags, rows), H, x, z, turn));
      const half = bags * 0.28;
      for (let side = 0.5 - half; side < half - 0.3; side += 0.85) {
        obstacles.push({ x: x + side * Math.cos(turn), z: z - side * Math.sin(turn), r: 0.5, h: rows * 0.26, y: H(x, z), blocksLOS: true, material: 'dirt' });
      }
    }
    // The enemy soldiers they have buried, each under a heap of stones with a bigger one at the head
    for (const [x, z] of GRAVES) {
      const mound = placeOnTerrain(KargilGraphics.boulder(0.5, rockMat), H, x, z, 0, -0.06);
      mound.scale.set(0.9, 0.55, 2);
      world.add(mound, placeOnTerrain(KargilGraphics.boulder(0.22, rockMat), H, x, z - 1.2, x));
      obstacles.push({ x, z, r: 0.7, h: 0.4, y: H(x, z), blocksLOS: false, material: 'rock' });
    }

    const post = (id, { x, z, yaw }) => {
      const nest = new MachineGunNest({ world, heightAt: H, id, x, z, yaw });
      obstacles.push(...nest.colliders());
      nest.ring.visible = false;
      return nest;
    };
    this._first = post('first', FIRST);
    this._second = post('second', SECOND);
    this._bunkers = [this._first, this._second];

    // Thapa's machine gun, a captured one
    const { root, gun } = createHeavyGun();
    root.position.set(GUN.x, H(GUN.x, GUN.z) + PIVOT - gun.position.y, GUN.z);
    root.rotation.y = -Math.PI / 2;
    world.add(root);
    this._gun = { barrel: gun, aim: at(-34, H(-34, 35) + 1, 35), target: null, look: 0, left: 0, wait: 2, next: 0 };

    this._stove = this._makeStove(world, H);
    world.add(placeOnTerrain(createAsset('radio'), H, 0.2, 37.1, -2.4)); // The set that was Imran's
    this._belts = new Kit()
      .add('olive', panel(0.48, 0.3, 0.28, 0.015), 0, 0.15, 0)
      .add('dark', panel(0.5, 0.04, 0.3, 0.01), 0, 0.31, 0)
      .add('gunmetal', rod(0.012, 0.2, 6), 0, 0.38, 0, along.x)
      .build();
    this._stretcher = new Kit()
      .pair('wood', rod(0.022, 2.4, 8), 0.29, 0, 0, along.z)
      .add('canvas_med', panel(0.58, 0.03, 1.85, 0.01), 0, -0.01, 0)
      .build();
    this._beltsRing = this._ring(world, H, BELTS, 1.1);
    this._gunRing = this._ring(world, H, BELTS_TO, 1.1);
    world.add(this._belts, this._stretcher);

    this._flag = placeOnTerrain(createAsset('flag'), H, FLAG.x, FLAG.z, 0);
    this._flag.scale.setScalar(1.5);
    world.add(this._flag);
    if (rocky) world.add(KargilGraphics.snowDrifts(H, obstacles, { minY: 13.5, bounds: BOUNDS }));

    player.configureWorld({ heightAt: H, obstacles, bounds: BOUNDS, maxHealth: 100, magSize: 20, reserve: 60, grenades: 3 });
    player.reset({ x: 1.8, z: 34.4, yaw: 0 });
    player.smokeGrenades = 2;

    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    squad.configure({ heightAt: H, obstacles, coverNodes });
    const ally = (id, role, spot, covering = false) => squad.spawnAlly({ id, role, x: spot[0], z: spot[1], followOffset: { x: 2.2, z: 2.8 }, covering });
    this._team = { thapa: ally('thapa', 'thapa', THAPA_AT), rao: ally('rao', 'rao', [3.6, 34]), rawat: ally('rawat', 'sepoy', RAWAT_AT) };
    this._jak = JAK_WAIT.map((spot, i) => ally(`jak-${i + 1}`, 'sepoy', spot, true)); // Four men of 13 JAK Rifles
    const person = (who) => {
      const mesh = createSoldier(who, 'insas');
      mesh.visible = false;
      world.add(mesh);
      return mesh;
    };
    this._porters = [person('porter'), person('porter')];
    this._comers = FALLEN.map(() => person('enemy')); // Those who come up the lower trail at the end of the night

    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => {
        combat.applyExplosionDamage(pos, radius, dmg, player);
        this._hitBunkers(pos, 4.5);
      },
    });
    combat.configure({ heightAt: H, obstacles, coverNodes, reinforcementSpawns: [], maxReinforcementWaves: 0 }); // They come as the attacks below say, and no others
    combat.setDifficulty(ctx.difficulty || 'kargil');
    this._cover = { saddle: combat.coverNodes.filter((n) => n.z > 11), ledge: combat.coverNodes.filter((n) => n.z < -10) };

    this.ropes = new RopeClimbFeature(world, player, input, hud, audio);
    this._rope = this.ropes.addRope({
      id: 'negi', ready: false, onReached: () => this._onLedge(),
      bot: at(ROPE.x, H(ROPE.x, ROPE.bot), ROPE.bot), top: at(ROPE.x, H(ROPE.x, ROPE.top), ROPE.top),
    });

    this.cold = new ColdMeterFeature(featureHud, player, hud, audio);
    this.cold.configure({ heatSources: [this._stove], shelters: obstacles, loss: 0.5 });
    this.artillery = new ArtillerySystem(featureHud, world, player, audio, decals);
    this.artillery.configure({
      heightAt: H,
      barriers: obstacles,
      onImpact: (pos, radius) => {
        combat.applyExplosionDamage(pos, radius + 3.5, 140, player);
        this._hitBunkers(pos, 6);
      },
    });
    this.gunsPill = document.createElement('div');
    this.gunsPill.id = 'arty-call-hud';
    featureHud.appendChild(this.gunsPill);

    this.battle = new FarBattle(combat, audio, H);
    this.flare = new ParachuteFlare(world, combat, audio, H, { strength: 2400, reach: 150 });
    this.orders = new SquadOrdersFeature(featureHud, world, squad, input, hud, audio);
    this.medic = new MedicKitFeature(featureHud, player, input, hud, audio, { charges: 3 });
    this.briefingMap = new BriefingMap(featureHud, input, audio);
    this.notebook = new NotebookCard(featureHud, audio);

    this.waveDefense = new WaveDefenseFeature(featureHud, world, player, combat, input, hud, audio);
    this.waveDefense.configure({
      heightAt: H,
      perimeter: { x: 0, z: 33, radius: 21 },
      crates: [
        { id: 'box-smoke', x: -8.8, z: 35.6, ammo: 30, smoke: 2, label: '30 rounds and 2 smoke grenades' },
        { id: 'box-frag', x: 0.4, z: 33.4, ammo: 30, frag: 2, label: '30 rounds and 2 grenades' },
        { id: 'box-med', x: 8.6, z: 35.4, ammo: 25, medic: true, label: '25 rounds and a dressing' },
      ],
      waves: ATTACKS,
      onCrateUsed: (c) => { if (c.medic) this.medic.setCharges(this.medic.charges + 1); },
      onWaveStart: (i) => this._onAttack(i),
      onWaveClear: (i, last) => this._onQuiet(i, last),
    });

    this.phase = 'intro'; // intro | waves | box | push | down | ending | done
    this.up = false; // Arjun is on the ledge
    this.time = 0;
    this.light = 0;
    this.shownLight = -1;
    this.calls = CALLS; // How often he may still call the guns
    this.reload = 0;
    this.built = 0; // How much of the rope Rao has put up
    this.lull = 0;
    this.stuck = 0; // Seconds for which Thapa's gun is silent
    this.nextBurst = 3;
    this.nextBomb = 6;
    this.nextFlare = 0;
    this.carrying = false; // The box of belts
    this.told = new Set(); // Things that are only said once
    this.endingTriggered = false;
    this._setStage();

    checkpoints.add({ id: 'cp-4875-start', label: 'The saddle', x: 1.8, z: 34.4, heightAt: H, isStart: true });
    checkpoints.captureSnapshot('cp-4875-start', player, combat, { ...this.getCheckpointData(), phase: 'waves' });

    hud.setChapterMeta('CH 6 · POINT 4875', 'Mushkoh valley, the evening of 6 July 1999', '');
    compass.setObjective({ label: 'SADDLE', x: 0, z: 24 });
    this._playIntro(ctx);
  },

  _makeStove(world, H) {
    const { x, z, r } = STOVE;
    const mesh = placeOnTerrain(createAsset('stove'), H, x, z, 0.6);
    const light = new THREE.PointLight(0xff9238, 0, 13);
    light.position.set(x, H(x, z) + 0.7, z);
    world.add(mesh, light);
    return { x, z, r, mesh, light, lit: true };
  },

  _ring(world, H, { x, z }, r) {
    const ring = new THREE.Mesh(
      KargilGraphics.markerGeometry(r).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0xffc668, transparent: true, opacity: 0.5, depthWrite: false })
    );
    KargilGraphics.drapeMarker(ring, x, z, H, 0.1);
    ring.visible = false;
    world.add(ring);
    return ring;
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

  /* The same for a man who will not move any more. */
  _lay(mesh, x, z, yaw) {
    this._put(mesh, x, z, yaw, 'prone');
    mesh.userData.stance = null;
  },

  _hold(ally, [x, z]) {
    Object.assign(ally, { active: true, mode: 'hold', holdTarget: { x, z }, route: null });
  },

  _follow(ally) {
    Object.assign(ally, { active: true, mode: 'follow', route: null, catchingUp: false });
  },

  _stand(ally, spot) {
    this._put(ally.mesh, spot[0], spot[1], Math.PI, 'crouch');
    ally.mesh.userData.stance = null;
    this._hold(ally, spot);
  },

  _rifle(mesh, shown) {
    mesh.userData.parts?.rifle?.scale.setScalar(shown ? 1 : 0.001); // Hiding it outright would drop his arms
  },

  /* Thapa takes his hands off the gun, for a scene or for good. */
  _thapaAt(x, z, yaw, stance) {
    this.gunManned = false;
    this._rifle(this._team.thapa.mesh, true);
    this._put(this._team.thapa.mesh, x, z, yaw, stance);
  },

  _thapaMansGun() {
    this.gunManned = true;
    const { mesh } = this._team.thapa;
    mesh.visible = true;
    mesh.userData.stance = null;
    this._rifle(mesh, false);
    this._pointGun();
    mesh.userData.setPose('crouchAim', this.time, 0.2);
  },

  /* The box of belts on the ground, or nowhere. */
  _boxAt(spot) {
    this._belts.visible = !!spot;
    if (spot) placeOnTerrain(this._belts, this._H, spot.x, spot.z, 0.4);
  },

  /* Everybody in the place he has in this phase. */
  _setStage() {
    const { player, combat } = this._ctx;
    const { thapa, rao, rawat } = this._team;
    const { x: px, z: pz } = player.position;
    const { phase, up } = this;
    const above = phase === 'push' || phase === 'down';
    this.ropes.restore(up ? 1 : 0);
    this.built = up || phase === 'down' ? 1 : 0;
    this.ropes.build(this._rope, this.built);
    combat.coverNodes = above ? this._cover.ledge : this._cover.saddle;
    this.cold.setEnabled(phase === 'waves');
    this.waveDefense.setEnabled(phase === 'waves' || phase === 'box');
    this.orders.setMen(['rao'], 'RAO');
    this.orders.setEnabled(phase === 'waves' || (phase === 'push' && up));
    this.orders.setFlankTarget(above ? at(2, 0, -26) : at(10, 0, 22));
    this._stove.lit = !above;
    this._carry(false);
    this._boxAt(above ? BELTS_TO : BELTS);
    this._beltsRing.visible = phase === 'box';
    this._gunRing.visible = false;
    this._stretcher.visible = false;
    this.flare.out();
    this.lull = 0;
    this.stuck = 0;

    thapa.active = false; // He does not leave the gun
    if (phase === 'down') this._thapaAt(THAPA_AT[0], THAPA_AT[1], 0.1, 'wounded');
    else this._thapaMansGun();

    if (phase === 'intro' || phase === 'waves') this._stand(rawat, RAWAT_AT);
    else {
      rawat.active = false;
      this._lay(rawat.mesh, RAWAT_AT[0], RAWAT_AT[1], RAWAT_YAW);
    }

    if (phase === 'push') this._stand(rao, up ? [14.6, -10] : [ROPE.x + 1.6, ROPE.bot + 1.4]);
    else if (phase === 'down') this._stand(rao, [-0.6, -15.4]);
    else this._stand(rao, [px + 2.2, pz + 0.6]);
    if (phase === 'waves' || (phase === 'push' && up)) this._follow(rao);

    this._jak.forEach((a, i) => {
      if (above) this._stand(a, (phase === 'push' ? JAK_WAIT : JAK_ON)[i]);
      else a.active = a.mesh.visible = false;
    });
    this._porters.forEach((m) => { m.visible = false; });
    this._comers.forEach((m, i) => {
      if (phase === 'down') this._lay(m, ...FALLEN[i]);
      else m.visible = false;
    });
  },

  _posePeople(dt, inScene, player) {
    if (this.gunManned) {
      this._pointGun();
      this._team.thapa.mesh.userData.setPose('crouchAim', this.time * 0.3, dt);
    }
    const men = [this._team.thapa.mesh];
    if (inScene) men.push(player.mesh, this._team.rao.mesh, this._team.rawat.mesh, ...this._jak.map((a) => a.mesh), ...this._porters, ...this._comers);
    for (const m of men) if (m.visible && m.userData.stance) m.userData.setPose(m.userData.stance, this.time, dt);
  },

  _playScene(ctx, shots, onComplete) {
    ctx.cutscene.play(shots, {
      onComplete: () => {
        for (const m of [ctx.player.mesh, ...this._jak.map((a) => a.mesh), ...Object.values(this._team).map((a) => a.mesh)]) {
          m.userData.stance = null;
          this._rifle(m, true);
        }
        this.notebook.close();
        this.briefingMap.hideCutsceneOverlay();
        onComplete();
      },
    });
  },

  /* The rock face can only be climbed on the rope, and nobody leaves the saddle before the morning. */
  _fence(player) {
    let { minX, maxX, minZ, maxZ } = BOUNDS;
    if (!this.ropes.isClimbing()) {
      const { x, z } = player.position;
      if (this.phase === 'waves' || this.phase === 'box') [minZ, maxZ] = [11, 48];
      else if (x > ROCK.x) z > -1 ? (minZ = ROCK.foot) : (maxZ = ROCK.top);
      else if (z < ROCK.foot && z > ROCK.top) maxX = ROCK.x;
    }
    player.bounds = { minX, maxX, minZ, maxZ };
  },

  _say(key, speaker, text, seconds) {
    if (this.told.has(key)) return;
    this.told.add(key);
    this._ctx.hud.queueSubtitle(speaker, text, seconds);
  },

  /* How many of the enemies whose name begins like this are alive. */
  _alive(...prefixes) {
    return this._ctx.combat.enemies.filter((e) => e.alive && prefixes.some((p) => e.id.startsWith(p))).length;
  },

  /* Moves Arjun after a scene. yaw 0 looks north, up the slope. */
  _place(player, x, z, yaw) {
    player.position.set(x, this._H(x, z), z);
    player.velocity.set(0, 0, 0);
    player.yaw = yaw;
    player.bodyYaw = yaw + Math.PI;
  },

  /* ---------------------------------------------------------------- the night, and the bigger fight */

  /* 0 dusk, 1 the middle of the night, 2 first light. */
  _setLight(hour) {
    this.light = hour;
    if (Math.abs(hour - this.shownLight) < 0.004) return;
    this.shownLight = hour;
    const { atmosphere } = this._ctx;
    if (hour <= 1) atmosphere.blendTo('night', hour);
    else atmosphere.blendTo('firstLight', hour - 1, 'night');
  },

  _passTime(dt) {
    let hour = LIGHT[this.phase] ?? this.light;
    if (this.phase === 'waves') hour = hour[Math.max(0, this.waveDefense.waveIndex)];
    if (this.phase === 'push' && !this._first.alive) hour = LIGHT.ledge;
    this._setLight(this.light + clamp(hour - this.light, -dt * 0.035, dt * 0.035));
  },

  _updateBattle(dt) {
    const { phase } = this;
    const quiet = phase === 'down' || phase === 'ending' || phase === 'done';
    this.battle.fights = quiet ? [] : FAR;
    this.battle.update(dt);
    if (phase !== 'push' || this._ctx.cutscene.active) return;

    // The two bunkers, as long as they have nobody of the squad to shoot at
    this.nextBurst -= dt;
    if (this.nextBurst > 0) return;
    this.nextBurst = between(1.2, 2.6);
    const busy = (nest) => nest.alive && nest.manned && nest.left === 0; // left: rounds it is firing at Arjun
    if (busy(this._first) && Math.random() < 0.6) this._fireAt(this._first, GUN.x + between(-2, 3), GUN.z + between(-3, 2));
    if (busy(this._second)) this._fireAt(this._second, between(-27, -21), between(-32, -22));
    if (this._second.alive && Math.random() < 0.5) {
      const [x, z] = JAK_WAIT[Math.floor(Math.random() * JAK_WAIT.length)];
      this.battle.burst(at(x, this._H(x, z) + 1.1, z), this._second.at(0, 0, 1.3), false);
    }
  },

  _fireAt(nest, x, z) {
    const off = Math.atan2(x - nest.pos.x, z - nest.pos.z) - nest.yaw;
    const muzzle = nest.at(Math.sin(off) * 1.4, 1.75, 1.34);
    const aim = at(x, this._H(x, z) + 0.6, z);
    this._ctx.combat.particles.muzzle(muzzle, aim.clone().sub(muzzle).normalize(), 1.8);
    this.battle.burst(muzzle, aim, true);
  },

  /* ---------------------------------------------------------------- Thapa's machine gun */

  /* Turns the gun towards what it is aimed at, and Thapa with it. Returns where its muzzle is. */
  _pointGun() {
    const { barrel, aim } = this._gun;
    const dx = aim.x - GUN.x, dz = aim.z - GUN.z;
    const ground = this._H(GUN.x, GUN.z);
    barrel.rotation.y = clamp(wrap(Math.atan2(dx, dz) + Math.PI / 2), -1.15, 1.15);
    barrel.rotation.x = -Math.atan2(aim.y - ground - PIVOT, Math.hypot(dx, dz));
    barrel.updateWorldMatrix(true, false);
    const yaw = barrel.rotation.y - Math.PI / 2;
    const { mesh } = this._team.thapa;
    mesh.position.set(GUN.x - Math.sin(yaw) * BEHIND_GUN, ground, GUN.z - Math.cos(yaw) * BEHIND_GUN);
    mesh.rotation.set(0, yaw, 0);
    return barrel.localToWorld(GUN_MUZZLE.clone());
  },

  /* The nearest enemy he can see from the gun. */
  _onTrail(muzzle) {
    const { combat } = this._ctx;
    let best = null, nearest = 70;
    for (const e of combat.enemies) {
      if (!e.alive) continue;
      const { x, y, z } = e.mesh.position;
      const away = Math.hypot(x - GUN.x, z - GUN.z);
      if (away > nearest || Math.abs(wrap(Math.atan2(x - GUN.x, z - GUN.z) + Math.PI / 2)) > 1.1) continue;
      if (!combat.hasLineOfSight(muzzle, at(x, y + 1.2, z))) continue;
      nearest = away;
      best = e;
    }
    return best;
  },

  /* During the attacks he fires at whoever comes up the lower trail. While Arjun is on the ledge the bursts are
     only seen and heard, and there are fewer of them the longer it takes. */
  _serveGun(dt) {
    if (!this.gunManned || this.phase === 'box') return;
    const { combat, audio } = this._ctx;
    const g = this._gun;
    const alone = this.phase === 'push';
    const muzzle = this._pointGun();
    g.look -= dt;
    g.wait -= dt;
    g.next -= dt;
    if (!alone && g.look <= 0) {
      g.look = 0.35;
      g.target = this._onTrail(muzzle);
    }
    if (g.target?.alive) g.aim.copy(g.target.mesh.position).setY(g.target.mesh.position.y + 1.1);
    if (g.left === 0) {
      if (g.wait > 0 || this.stuck > 0 || (!alone && !g.target)) return;
      if (alone) {
        const x = between(-40, -23), z = between(31, 39);
        g.aim.set(x, this._H(x, z) + 0.9, z);
        this.battle.burst(g.aim.clone(), at(GUN.x, muzzle.y, GUN.z), true); // They fire back
      }
      g.left = 7;
    }
    if (g.next > 0) return;
    g.next = 0.09;
    g.left -= 1;
    const dir = g.aim.clone().sub(muzzle).normalize();
    combat.ballistics.fire({
      origin: muzzle, visualOrigin: muzzle.clone(), direction: at(dir.x + between(-0.02, 0.02), dir.y + between(-0.012, 0.012), dir.z + between(-0.02, 0.02)).normalize(),
      speed: 205, damage: 0, gravityScale: 0.2, owner: 'friendly', color: 0xffe885, effectiveRange: 120, maxDist: 160, flash: 1.6,
    });
    audio.play('shotSlr', { pos: muzzle, rate: 0.78 });
    if (g.left > 0) return;
    g.wait = !alone ? between(1.5, 2.6) : this._first.alive ? between(1.8, 3.6) : between(3.5, 6.5);
    if (!g.target?.alive) return;
    g.target.suppression = 1;
    if (Math.random() < 0.6) combat.damageEnemy(g.target, 34, 'torso', g.target.mesh.position, dir, false);
  },

  /* ---------------------------------------------------------------- our guns */

  _callGuns(ctx) {
    const { camera, audio, hud, player } = ctx;
    if (this.phase !== 'waves' && this.phase !== 'push') return;
    if (this.calls <= 0 || this.reload > 0) return;
    const spot = aimedAt(camera, this._H, this._bunkers);
    if (!spot) {
      hud.showToast('Aim at a target first', 2);
      return;
    }
    const ours = [player.position, ...Object.values(this._team).map((a) => a.mesh.position), ...this._jak.filter((a) => a.active).map((a) => a.mesh.position)];
    if (ours.some((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < 14.5)) {
      audio.play('radioCall');
      hud.queueSubtitle(GUNS_RADIO, '[STATIC] No. That is too close to your own men.', 2.8);
      return;
    }
    const first = this.calls === CALLS;
    if (first) hud.queueSubtitle(ARJUN, 'Guns, this is Arjun. I am on Imran’s set.', 2.8);
    hud.queueSubtitle(GUNS_RADIO, PASSED_ON[CALLS - this.calls], 3.4);
    this.calls -= 1;
    this.reload = 14;
    audio.play('artyCall');
    this.artillery.spawnBracket({ centerX: spot.x, centerZ: spot.z, count: 3, spacing: 7, dirX: 1, dirZ: 0, stagger: 0.7, fuse: 3, radius: 9, damage: 14 });
  },

  _showCalls() {
    const usable = this.phase === 'waves' || this.phase === 'push';
    this.gunsPill.style.display = usable ? '' : 'none';
    if (usable) say(this.gunsPill, this.calls <= 0 ? 'Our guns: no more calls' : this.reload > 0 ? `Our guns: ${Math.ceil(this.reload)} s` : `Our guns [Y] ${this.calls}`);
  },

  /* Something went off here. */
  _hitBunkers(pos, reach) {
    for (const nest of this._bunkers) if (nest.alive && nest.pos.distanceTo(pos) < reach) this._silence(nest, true);
  },

  _silence(nest, blown) {
    if (!nest.crew.length) return; // Nobody has shown himself there yet
    const { combat, decals, player } = this._ctx;
    nest.silence(combat, blown);
    if (!blown) return;
    decals.stampCrater(nest.pos.x, nest.pos.z, 2);
    if (player.position.distanceTo(nest.pos) < 25) player.addShake(0.4);
  },

  /* ---------------------------------------------------------------- the story */

  _playIntro(ctx) {
    const { hud, player } = ctx;
    const { thapa, rao, rawat } = this._team;
    const y = this._H(0, 36);
    const [teacher, ...mourners] = this._jak.map((a) => a.mesh);
    const [porter, tired] = this._porters;
    const west = -Math.PI / 2;
    this._put(teacher, 17.5, 39.6, west);
    this._rifle(teacher, false);
    mourners.forEach((m, i) => this._put(m, 19 + (i % 2) * 0.3, 38 + i * 1.6, west + (i - 1) * 0.12));
    this._put(rao.mesh, 15.2, 36.8, -0.2);
    this._put(player.mesh, 10, 41.3, 1.9);
    this._put(rawat.mesh, 13, 36.5, 0.2);
    this._put(porter, 9.7, 36.9, -1.5);
    this._put(tired, 11.2, 35.2, -1.4, 'crouch');

    this._playScene(ctx, [
      {
        duration: 7.6,
        fov: 46,
        fromPos: at(22, y + 2.1, 43.6),
        toPos: at(21.4, y + 1.8, 42.8),
        fromLook: at(12, y + 0.8, 38.4),
        toLook: at(12, y + 1.0, 38.2),
        speaker: RAO,
        text: 'Nobody came for them, so we have buried them. The maulvi from the battalion read the prayer.',
      },
      {
        duration: 4.8,
        fov: 36,
        fromPos: at(12.7, y + 1.5, 40.7),
        toPos: at(12.4, y + 1.5, 40.8),
        fromLook: at(10, y + 1.5, 41.3),
        toLook: at(10, y + 1.5, 41.3),
        speaker: ARJUN,
        text: 'Imran would have known the words.',
      },
      {
        duration: 10.4,
        fov: 38,
        fromPos: at(-3.4, y + 1.0, 35.6),
        toPos: at(-3.0, y + 0.95, 35.9),
        fromLook: at(-0.8, y + 0.85, 37.6),
        toLook: at(-0.8, y + 0.85, 37.6),
        speaker: ARJUN,
        text: 'Priya, do not read this to Mother. Imran was killed at his radio. The headset was still on, and the tea he had made for us was warm.',
        onStart: () => this._put(player.mesh, -1.0, 37.8, -2.4, 'write'),
      },
      {
        duration: 9.4,
        fov: 38,
        fromPos: at(-1.4, y + 1.15, 35.8),
        toPos: at(-1.6, y + 1.1, 36.1),
        fromLook: at(-3.7, y + 0.95, 37.8),
        toLook: at(-3.9, y + 0.95, 38.05),
        speaker: THAPA,
        text: 'I owed him ten rupees. He could see the flag. … I have not put him in the book yet. My hand would not do it.',
        onStart: () => {
          this._put(player.mesh, -1.0, 37.8, -1.6, 'crouch');
          this._thapaAt(-3.4, 38.2, 2.3, 'write');
          this.notebook.open('Tiger Hill, 4 July 1999', [['Nk R. Negi', 'Uttarkashi'], ['The rope held.', '']]);
        },
        onUpdate: (_t, lt) => {
          if (this.told.has('rupees') || lt < 2.4) return;
          this.told.add('rupees');
          this.notebook.tuckNote();
        },
      },
      {
        duration: 8.6,
        fov: 40,
        fromPos: at(-1.8, y + 1.4, 37.2),
        toPos: at(-1.5, y + 1.4, 37.0),
        fromLook: at(0.9, y + 1.4, 35.6),
        toLook: at(0.9, y + 1.4, 35.6),
        speaker: RAO,
        text: 'We are four. Joseph is in hospital, and Negi and Imran are gone. I told the colonel that. He asked us for one more climb.',
        onStart: () => {
          this.notebook.close();
          this._put(rao.mesh, 0.9, 35.6, -0.75);
          this._put(thapa.mesh, -3.4, 38.2, 2.2);
        },
      },
      {
        duration: 11.8,
        fov: 44,
        fromPos: at(-2.2, y + 1.5, 34.0),
        toPos: at(-1.9, y + 1.5, 34.2),
        fromLook: at(0.6, y + 1.45, 36.2),
        toLook: at(0.65, y + 1.45, 36.15),
        speaker: RAO,
        text: '13 JAK Rifles hold the top of Point 4875. The enemy wants it back, and this saddle is his way in behind them. We keep it shut tonight. At first light they clear the ledge above us.',
        onStart: () => {
          this._put(rao.mesh, 0.9, 35.6, -2.05, 'pointUp'); // At the top of Point 4875
          this.briefingMap.showCutsceneOverlay({
            kicker: 'POINT 4875 · EVENING OF 6 JULY 1999',
            title: 'KEEP THE SADDLE SHUT',
            svgInner: CH6_MAP_SVG,
            steps: [
              'They will come down the slope, up the lower trail, and round the right side.',
              'There are three boxes of ammunition. Nobody can bring more tonight.',
              'At first light 13 JAK Rifles clear the ledge.',
            ],
          });
        },
      },
      {
        duration: 5.0,
        fov: 40,
        fromPos: at(6.8, y + 1.45, 38.7),
        toPos: at(7.0, y + 1.4, 38.5),
        fromLook: at(9.9, y + 1.25, 36.5),
        toLook: at(9.9, y + 1.25, 36.5),
        speaker: PORTER,
        text: 'Three boxes, sahib. Five of us started.',
        onStart: () => {
          this.briefingMap.hideCutsceneOverlay();
          this._put(rawat.mesh, 12.2, 36.7, -1.9);
        },
      },
      {
        duration: 5.6,
        fov: 36,
        fromPos: at(-1.2, y + 1.45, 36.0),
        toPos: at(-0.9, y + 1.4, 35.8),
        fromLook: at(1.7, y + 1.45, 34.6),
        toLook: at(1.7, y + 1.45, 34.6),
        speaker: THAPA,
        text: 'Three supply crates on the ridge — no more coming up. Count every round, Arjun.',
        onStart: () => {
          this._put(thapa.mesh, 1.7, 34.6, -1.1);
          this._put(player.mesh, -0.6, 37.4, 2.4);
          this._put(rao.mesh, 5, 35.6, 2.9);
        },
      },
    ], () => {
      this.phase = 'waves';
      this._place(player, 1.8, 34.4, 0);
      this._setStage();
      this.waveDefense.start(15);
      this._say('places', THAPA, 'I have the lower trail, with the gun. Rawat, the right side. Rao sahib and Arjun, the slope.', 4.8);
      this._say('rawat', RAWAT, 'Nobody gets past me, ustad.', 2.4);
      hud.showToast('[Y] calls our guns, three times at most. [E] opens a box', 5);
      ctx.input.requestPointerLock();
    });
  },

  _onAttack(i) {
    if (i === 0) this._say('one', THAPA, 'There they are, on the slope. Let them come close.', 3.2);
    else if (i === 1) this._say('two', RAO, 'This time they are on the lower trail as well. That is yours, Thapa.', 3.8);
    else {
      this.nextBomb = 5;
      this._say('three', THAPA, 'This is the big one. Nobody leaves his place.', 3.2);
      this._say('right', RAWAT, 'They are on my side. I see them.', 2.6);
    }
  },

  _onQuiet(i, last) {
    const { player, combat, checkpoints, hud } = this._ctx;
    combat.clearMortars();
    this.nextFlare = 6;
    if (last) {
      this.lull = 5.6;
      this.stuck = 0;
      this._gunIsSilent(); // Both lines have to be said before the count
      this._beltWasStuck();
      return;
    }
    checkpoints.captureSnapshot(`cp-4875-w${i + 1}`, player, combat, this.getCheckpointData());
    if (i === 0) {
      hud.queueSubtitle(THAPA, 'Breathe. Load your magazines. They will come again.', 3.4);
      hud.queueSubtitle(RAWAT, 'When we go home I will take this rope to Negi bhai’s mother. She never had one.', 4.8);
      hud.queueSubtitle(THAPA, 'She will be out on the cliff with it the next morning.', 3.6);
    } else {
      hud.queueSubtitle(THAPA, 'What is the date, Arjun?', 2.2);
      hud.queueSubtitle(ARJUN, 'The seventh, ustad. Since midnight.', 2.8);
      hud.queueSubtitle(THAPA, 'Eleven days to the bus, then.', 3);
    }
  },

  _gunIsSilent() {
    this._say('stuck', RAO, 'Thapa? Your gun has stopped.', 2.6);
  },

  /* What he says when his gun fires again. It is not true. */
  _beltWasStuck() {
    this._say('belt', THAPA, 'It is nothing. The belt was stuck.', 2.8);
  },

  /* The last attack is over. Thapa calls the names, and one man does not answer. */
  _playCount(ctx) {
    this.phase = 'box';
    const { player, combat, checkpoints, hud } = ctx;
    const { rao, rawat } = this._team;
    const y = this._H(0, 34);
    this.orders.setEnabled(false);
    this.flare.out();
    this.artillery.clearShells();
    hud.setPrompt('');
    this._thapaAt(-13.4, 34.6, 1.35, 'crouch');
    rawat.active = false;
    this._lay(rawat.mesh, RAWAT_AT[0], RAWAT_AT[1], RAWAT_YAW);
    this._put(rao.mesh, 3.9, 32.9, -1.3, 'crouch');
    this._put(player.mesh, 2.3, 33.3, -1.0, 'crouch');

    this._playScene(ctx, [
      {
        duration: 4.2,
        fov: 36,
        fromPos: at(-10.7, y + 1.15, 35.6),
        toPos: at(-11.0, y + 1.1, 35.5),
        fromLook: at(-13.4, y + 0.95, 34.6),
        toLook: at(-13.4, y + 0.95, 34.6),
        speaker: THAPA,
        text: 'Count. Rao sahib? … Arjun?',
      },
      {
        duration: 3.2,
        fov: 38,
        fromPos: at(0.2, y + 1.2, 35.2),
        toPos: at(0.4, y + 1.2, 35.0),
        fromLook: at(3.0, y + 0.95, 33.0),
        toLook: at(3.0, y + 0.95, 33.0),
        speaker: ARJUN,
        text: 'Here, ustad. Both of us.',
      },
      {
        duration: 4.4,
        fov: 34,
        fromPos: at(-11.0, y + 1.1, 35.5),
        toPos: at(-11.4, y + 1.05, 35.35),
        fromLook: at(-13.4, y + 0.95, 34.6),
        toLook: at(-13.4, y + 0.95, 34.6),
        speaker: THAPA,
        text: 'Rawat? … Rawat.',
      },
      {
        duration: 5.4,
        fov: 40,
        fromPos: at(10.4, y + 1.7, 35.8),
        toPos: at(11.0, y + 1.2, 34.8),
        fromLook: at(12.8, y + 0.4, 32.0),
        toLook: at(12.8, y + 0.35, 31.9),
        onStart: () => {
          rao.mesh.visible = false;
          player.mesh.visible = false;
        },
      },
      {
        duration: 4.8,
        fov: 38,
        fromPos: at(14.6, y + 1.15, 33.9),
        toPos: at(14.3, y + 1.1, 33.7),
        fromLook: at(11.5, y + 0.8, 32.8),
        toLook: at(11.5, y + 0.8, 32.8),
        speaker: RAO,
        text: 'He did not leave his place.',
        onStart: () => {
          this._put(rao.mesh, 11.4, 32.9, 1.7, 'crouch');
          this._put(player.mesh, 9.4, 33.5, 1.8, 'crouch');
        },
      },
      {
        duration: 7.6,
        fov: 36,
        fromPos: at(-11.3, y + 1.15, 37.1),
        toPos: at(-11.6, y + 1.1, 36.8),
        fromLook: at(-13.05, y + 0.85, 34.8),
        toLook: at(-13.05, y + 0.85, 34.9),
        speaker: THAPA,
        text: 'Pauri, in Garhwal. A mother and two sisters. I will write to them.',
        onStart: () => {
          this._thapaAt(-13.2, 35.2, 0.85, 'write');
          this.notebook.open('Point 4875, 7 July 1999');
        },
        onUpdate: (_t, lt) => this.notebook.writeOver([['Sep H. Rawat', 'Pauri, Garhwal'], ['He did not leave his place.', '']], lt, 0.9, 2.2),
      },
    ], () => {
      this._place(player, 2.6, 36.2, 0.9);
      this._setStage();
      checkpoints.captureSnapshot('cp-4875-box', player, combat, this.getCheckpointData());
      this._askForBelts();
      ctx.input.requestPointerLock();
    });
  },

  _askForBelts() {
    this._ctx.hud.queueSubtitle(THAPA, 'Arjun. The last box of belts is by the stove. Bring it to me.', 3.8);
  },

  /* Two have to go up, and one has to stay. */
  _playParting(ctx) {
    this._carry(false);
    this._boxAt(BELTS_TO);
    this._gunRing.visible = false;
    this.waveDefense.setEnabled(false);
    const { player, combat, checkpoints, hud, audio } = ctx;
    const { rao } = this._team;
    const y = this._H(GUN.x, GUN.z);
    hud.setPrompt('');
    this._thapaMansGun();
    this._gun.aim.set(-34, this._H(-34, 35) + 1, 35);
    this._put(player.mesh, -12.0, 36.6, -2.6, 'crouch');
    this._put(rao.mesh, -10.9, 32.4, -0.45, 'radio');
    // They are far down the trail, and coming on
    const climb = (t) => this._comers.forEach((m, i) => {
      const x = -32.5 - i * 1.5 + t * 0.9, z = 34.6 + Math.sin(i * 2.4) * 2.2;
      m.visible = true;
      m.position.set(x, this._H(x, z), z);
      m.rotation.set(0, Math.PI / 2, 0);
      m.userData.stance = 'crouch';
    });
    let shots = 0;

    this._playScene(ctx, [
      {
        duration: 3.8,
        fov: 44,
        fromPos: at(-15.4, y + 1.4, 38.0),
        toPos: at(-15.3, y + 1.35, 37.8),
        fromLook: at(-12.9, y + 0.75, 35.2),
        toLook: at(-12.9, y + 0.75, 35.2),
        speaker: THAPA,
        text: 'Closer. … There.',
      },
      {
        duration: 10.6,
        fov: 42,
        fromPos: at(-12.4, y + 1.15, 35.8),
        toPos: at(-12.3, y + 1.15, 35.5),
        fromLook: at(-11.2, y + 1.5, 32.6),
        toLook: at(-11.1, y + 1.5, 32.3),
        speaker: RAO,
        text: '13 JAK Rifles go along the ledge now. There are two bunkers at this end. One fires into their side, and the other one down at us. We have to be up there first.',
        onStart: () => { player.mesh.visible = false; },
        onUpdate: (_t, lt) => {
          if (lt < 1.5 + shots * 1.9) return;
          shots += 1;
          this._fireAt(this._first, GUN.x + between(7, 12), GUN.z + between(-5, -2));
        },
      },
      {
        duration: 7.6,
        fov: 34,
        fromPos: at(-10.2, y + 2.7, 35.0),
        toPos: at(-10.5, y + 2.6, 34.9),
        fromLook: at(-26, y - 2.6, 34.6),
        toLook: at(-26, y - 2.6, 34.6),
        speaker: THAPA,
        text: 'More coming up the lower trail. You and Rao sahib take the ledge. I will hold the gun here.',
        onStart: () => audio.play('officerWhistle', { pos: at(-46, 0, 35) }),
        onUpdate: (_t, lt) => climb(lt),
      },
      {
        duration: 3.4,
        fov: 36,
        fromPos: at(-13.6, y + 1.2, 34.9),
        toPos: at(-13.5, y + 1.2, 35.0),
        fromLook: at(-12.0, y + 0.95, 36.8),
        toLook: at(-12.0, y + 0.95, 36.8),
        speaker: ARJUN,
        text: 'Havildar sahib — come with us!',
        onStart: () => {
          this._put(player.mesh, -12.0, 36.8, -2.5, 'crouch');
          this._thapaAt(-13.5, 33.9, 0.45, 'crouch');
        },
      },
      {
        duration: 4.6,
        fov: 34,
        fromPos: at(-12.1, y + 1.2, 36.2),
        toPos: at(-12.2, y + 1.15, 36.0),
        fromLook: at(-13.5, y + 0.95, 33.9),
        toLook: at(-13.5, y + 0.95, 33.9),
        speaker: ARJUN,
        text: 'You said it yourself. Never be alone up here.',
        onStart: () => { player.mesh.visible = false; },
      },
      {
        duration: 4.0,
        fov: 30,
        fromPos: at(-12.2, y + 1.15, 36.0),
        toPos: at(-12.3, y + 1.1, 35.8),
        fromLook: at(-13.5, y + 0.95, 33.9),
        toLook: at(-13.5, y + 0.95, 33.9),
        speaker: THAPA,
        text: 'I am not alone. They are all in the book.',
      },
      {
        duration: 4.2,
        fov: 36,
        fromPos: at(-12.9, y + 1.2, 34.6),
        toPos: at(-12.8, y + 1.2, 34.5),
        fromLook: at(-10.4, y + 0.95, 33.6),
        toLook: at(-10.4, y + 0.95, 33.6),
        speaker: RAO,
        text: 'We will be back before that belt is empty.',
        onStart: () => this._put(rao.mesh, -10.4, 33.6, -1.2, 'crouch'),
      },
      {
        duration: 5.4,
        fov: 42,
        fromPos: at(-17.6, y + 1.1, 36.9),
        toPos: at(-17.8, y + 1.15, 36.7),
        fromLook: at(-13.2, y + 0.85, 34.6),
        toLook: at(-13.2, y + 0.85, 34.6),
        speaker: THAPA,
        text: 'Go. Somebody has to keep this saddle shut.',
        onStart: () => {
          this._comers.forEach((m) => { m.visible = false; });
          this._thapaMansGun();
          this._put(player.mesh, -10.6, 35.4, 1.7, 'sprint');
          this._put(rao.mesh, -9.4, 34.0, 1.7, 'sprint');
        },
        onUpdate: (_t, lt) => {
          const x = Math.max(0, lt - 1.2) * 4.2;
          player.mesh.position.x = -10.6 + x;
          rao.mesh.position.x = -9.4 + x;
        },
      },
    ], () => {
      this.phase = 'push';
      this._place(player, 11.6, 8.4, 0);
      this._setStage();
      checkpoints.captureSnapshot('cp-4875-push', player, combat, this.getCheckpointData()); // Before the men on the ledge are there
      this._startPush();
      ctx.input.requestPointerLock();
    });
  },

  _startPush() {
    const { combat } = this._ctx;
    for (const nest of this._bunkers) nest.spawnCrew(combat);
    for (const o of ON_LEDGE) combat.spawnEnemy({ ...o, range: 90 });
    this.lull = 2.6;
    this._say('rope', RAO, 'Negi’s rope. Rawat carried it this far.', 3.2);
    this._say('under', RAO, 'Keep under the rock while I put it up. That gun cannot see us here.', 3.8);
  },

  _onLedge() {
    if (this.up || this.phase !== 'push') return;
    const { player, combat, checkpoints } = this._ctx;
    this.up = true;
    if (this.built >= 1) this._raoFollows();
    combat.alertAll(player.position);
    checkpoints.captureSnapshot('cp-4875-ledge', player, combat, this.getCheckpointData());
    this._say('near', RAO, 'The near one is firing into the saddle, at Thapa. That one first.', 3.6);
  },

  _raoFollows() {
    this._follow(this._team.rao);
    this.orders.setEnabled(true);
  },

  /* Morning on the ledge, and a gun that has stopped. */
  _playLedge(ctx) {
    this.phase = 'down';
    this.up = true;
    const { player, combat, checkpoints, hud, audio } = ctx;
    const { rao } = this._team;
    this.orders.setEnabled(false);
    this.artillery.clearShells();
    combat.clearMortars();
    hud.setPrompt('');
    const y = this._H(2, -31.5);
    const rim = this._H(-3.6, -12.8);
    const flagY = this._H(FLAG.x, FLAG.z);
    const saddle = this._H(GUN.x, GUN.z);
    const men = this._jak.map((a) => a.mesh);
    for (const a of this._jak) a.active = false;
    [[-6.5, -31.6], [-8.6, -33.4], [-10.4, -31.2], [-12.6, -34]].forEach(([x, z], i) => this._put(men[i], x, z, Math.PI / 2, 'walk'));
    this._put(rao.mesh, 3.2, -31.4, -1.6);
    this._put(player.mesh, 2.2, -33, -1.5);

    this._playScene(ctx, [
      {
        duration: 6.8,
        fov: 46,
        fromPos: at(6.6, y + 1.9, -29.6),
        toPos: at(6.2, y + 1.9, -29.7),
        fromLook: at(-13.2, y + 5.6, -33.8),
        toLook: at(-13.2, y + 4.4, -33.8),
        speaker: RAO,
        text: 'That is 13 JAK Rifles. The ledge is clear, from the top to here.',
        onUpdate: (_t, lt) => {
          this._setLight(1.56 + 0.1 * smoothstep(lt, 0, 6));
          men.forEach((m, i) => { m.position.x = [-6.5, -8.6, -10.4, -12.6][i] + lt * 0.9; m.position.y = this._H(m.position.x, m.position.z); });
        },
      },
      {
        duration: 9.2,
        fov: 38,
        fromPos: at(1.2, y + 1.5, -29.4),
        toPos: at(1.4, y + 1.5, -29.6),
        fromLook: at(3.1, y + 1.5, -31.6),
        toLook: at(3.1, y + 1.5, -31.6),
        speaker: RAO,
        text: 'Captain Batra led them along here. He had a fever, and he asked to go all the same. They are carrying him down now.',
        onStart: () => {
          this._put(rao.mesh, 3.1, -31.6, -0.75);
          [[4.4, -36.2, -0.6], [6.4, -32.5, -1.2], [3.2, -35.3, 0.9], [-1.8, -32.8, 1.4]].forEach(([x, z, yaw], i) => this._put(men[i], x, z, yaw, i ? 'idle' : 'crouch'));
          player.mesh.visible = false;
        },
        onUpdate: (_t, lt) => this._setLight(1.66 + 0.05 * smoothstep(lt, 0, 8)),
      },
      {
        duration: 3.8,
        fov: 40,
        fromPos: at(3.3, y + 1.3, -33.0),
        toPos: at(3.15, y + 1.3, -33.0),
        fromLook: at(0.9, y + 1.6, -32.6),
        toLook: at(0.9, y + 1.6, -32.6),
        speaker: ARJUN,
        text: 'Sher Shah.',
        onStart: () => this._put(player.mesh, 0.9, -32.6, 1.7),
      },
      {
        duration: 5.8,
        fov: 36,
        fromPos: at(-2.2, rim + 1.1, -9.6),
        toPos: at(-2.4, rim + 1.15, -9.8),
        fromLook: at(-4.0, rim + 1.4, -12.8),
        toLook: at(-4.0, rim + 1.4, -12.8),
        speaker: RAO,
        text: 'Listen. … The gun has stopped.',
        onStart: () => {
          this._put(rao.mesh, -3.4, -12.8, 0.1);
          this._put(player.mesh, -4.9, -13, -0.1);
        },
      },
      {
        duration: 5.2,
        fov: 22,
        fromPos: at(-3, rim + 0.8, -10.6),
        toPos: at(-3.4, rim + 0.6, -9.9),
        fromLook: at(GUN.x, saddle + 0.8, GUN.z),
        toLook: at(GUN.x, saddle + 0.8, GUN.z),
        speaker: ARJUN,
        text: 'Ustad?',
        onStart: () => {
          audio.play('breath');
          rao.mesh.visible = false;
          player.mesh.visible = false;
          this._thapaAt(THAPA_AT[0], THAPA_AT[1], 0.1, 'wounded');
          this._comers.forEach((m, i) => this._lay(m, ...FALLEN[i]));
        },
      },
      {
        duration: 4.0,
        fov: 36,
        fromPos: at(-4.9, rim + 1.35, -10.5),
        toPos: at(-4.8, rim + 1.35, -10.6),
        fromLook: at(-3.2, rim + 1.5, -12.8),
        toLook: at(-3.2, rim + 1.5, -12.8),
        speaker: RAO,
        text: 'Go to him. I will bring the stretcher.',
        onStart: () => this._put(rao.mesh, -3.2, -12.8, -0.6),
      },
    ], () => {
      this._place(player, -3.6, -11.2, Math.PI - 0.24);
      this._setStage();
      checkpoints.captureSnapshot('cp-4875-down', player, combat, this.getCheckpointData());
      this._waitForArjun();
      ctx.input.requestPointerLock();
    });
  },

  _waitForArjun() {
    const [x, z] = THAPA_AT;
    this.medic.setWoundedAlly({ mesh: this._team.thapa.mesh, pos: at(x, this._H(x, z), z), name: THAPA, quiet: true, onRevived: null });
  },

  /* The bag does not help this time. */
  _playNotebook(ctx) {
    if (this.endingTriggered) return;
    this.endingTriggered = true;
    this.phase = 'ending';
    this.medic.setWoundedAlly(null);
    const { player, hud } = ctx;
    const { rao, thapa } = this._team;
    const [x, z] = THAPA_AT;
    const y = this._H(x, z);
    hud.setPrompt('');
    this._thapaAt(x, z, 0.1, 'wounded');
    this._put(player.mesh, x + 0.95, z + 1.5, -2.5, 'crouch');
    rao.active = false;
    rao.mesh.visible = false;
    for (const a of this._jak) a.active = a.mesh.visible = false;
    const [front, back] = this._jak.map((a) => a.mesh);

    this._playScene(ctx, [
      {
        duration: 4.6,
        fov: 42,
        fromPos: at(x - 1.5, y + 1.25, z + 3.4),
        toPos: at(x - 1.35, y + 1.15, z + 3.2),
        fromLook: at(x + 0.4, y + 0.65, z + 0.6),
        toLook: at(x + 0.4, y + 0.65, z + 0.6),
        speaker: THAPA,
        text: 'Leave the bag, Arjun. Sit down.',
      },
      {
        duration: 5.6,
        fov: 36,
        fromPos: at(x - 0.5, y + 1.15, z - 0.4),
        toPos: at(x - 0.45, y + 1.1, z - 0.3),
        fromLook: at(x + 0.95, y + 0.95, z + 1.5),
        toLook: at(x + 0.95, y + 0.95, z + 1.5),
        speaker: ARJUN,
        text: 'You were hit before we left. The belt was never stuck.',
      },
      {
        duration: 3.8,
        fov: 34,
        fromPos: at(x + 0.5, y + 0.95, z + 2.5),
        toPos: at(x + 0.45, y + 0.9, z + 2.35),
        fromLook: at(x, y + 0.6, z),
        toLook: at(x, y + 0.6, z),
        speaker: THAPA,
        text: 'You would not have gone.',
        onStart: () => { player.mesh.visible = false; },
      },
      {
        duration: 5.2,
        fov: 40,
        fromPos: at(-12.4, y + 2.6, 34.9),
        toPos: at(-12.8, y + 2.9, 34.9),
        fromLook: at(-24, y - 2.3, 34.4),
        toLook: at(-24, y - 2.3, 34.4),
        speaker: THAPA,
        text: 'Nobody came past me.',
      },
      {
        duration: 9.0,
        fov: 34,
        fromPos: at(x + 0.3, y + 0.9, z + 2.5),
        toPos: at(x + 0.25, y + 0.85, z + 2.25),
        fromLook: at(x + 0.35, y + 0.6, z),
        toLook: at(x + 0.3, y + 0.6, z),
        speaker: THAPA,
        text: 'Here, Arjun… my notebook of names. Keep it going. Don\'t let any of them become just a number.',
        onStart: () => this.notebook.open('Point 4875, 7 July 1999', [['Sep H. Rawat', 'Pauri, Garhwal'], ['He did not leave his place.', '']]),
      },
      {
        duration: 5.8,
        fov: 36,
        fromPos: at(x - 0.5, y + 1.1, z - 0.3),
        toPos: at(x - 0.4, y + 1.1, z - 0.2),
        fromLook: at(x + 0.95, y + 0.95, z + 1.5),
        toLook: at(x + 0.95, y + 0.95, z + 1.5),
        speaker: THAPA,
        text: 'Imran is not in it yet. I could not do it. You write him.',
        onStart: () => {
          this.notebook.close();
          this._put(player.mesh, x + 0.95, z + 1.5, -2.5, 'crouch');
        },
      },
      {
        duration: 6.0,
        fov: 32,
        fromPos: at(x + 0.35, y + 0.9, z + 2.4),
        toPos: at(x + 0.3, y + 0.85, z + 2.1),
        fromLook: at(x, y + 0.6, z),
        toLook: at(x, y + 0.6, z),
        speaker: THAPA,
        text: 'The bus is on the eighteenth. You will have to find it yourself.',
        onStart: () => { player.mesh.visible = false; },
      },
      {
        duration: 8.4,
        fov: 34,
        fromPos: at(x - 0.6, y + 1.1, z - 0.2),
        toPos: at(x - 0.3, y + 1.05, z + 0.1),
        fromLook: at(x + 0.95, y + 0.95, z + 1.5),
        toLook: at(x + 0.95, y + 0.95, z + 1.5),
        speaker: ARJUN,
        text: 'Rao sahib. Me. And you. … That is three, ustad. I count three.',
        onStart: () => {
          thapa.mesh.userData.stance = null; // He does not move any more
          this._put(player.mesh, x + 0.95, z + 1.5, -2.5, 'crouch');
        },
      },
      {
        duration: 9.0,
        fov: 44,
        fromPos: at(-8.6, y + 2.2, 40.2),
        toPos: at(-7.6, y + 3.4, 41.8),
        fromLook: at(-9.4, y + 0.9, 33.2),
        toLook: at(-9.3, y + 1.3, 32.9),
        onStart: () => {
          this._put(rao.mesh, -8.6, 34.6, -1.5);
          this._put(front, -7.0, 33.0, -1.5);
          this._put(back, -4.9, 33.0, -1.5);
          this._stretcher.visible = true;
          this._stretcher.position.set(-5.95, y + 0.8, 33.0);
          this._stretcher.rotation.y = Math.PI / 2;
        },
        onUpdate: (_t, lt) => this._setLight(1.86 + 0.14 * smoothstep(lt, 0, 8)),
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
    this._stove.light.intensity = this._stove.lit ? 6 * flicker(this.time, 3) : 0;
    this.flare.update(dt);
    this._updateBattle(dt);
    this._posePeople(dt, cutscene.active, player);
    if (cutscene.active) return;

    this._passTime(dt);
    this._serveGun(dt);
    for (const nest of this._bunkers) {
      nest.update(dt, player, combat, this.phase === 'push');
      if (nest.alive && nest.crew.length && !nest.manned) this._silence(nest, false);
      nest.ring.visible = nest.alive && this.up && this.phase === 'push';
      nest.ring.scale.setScalar(1 + Math.sin(this.time * 4.5) * 0.08);
    }
    this.artillery.update(dt);
    this.cold.update(dt);
    this.reload = Math.max(0, this.reload - dt);
    this._showCalls();
    if (input.consumeJustPressed('KeyY')) this._callGuns(ctx);

    const climbing = this.ropes.update(dt);
    this._fence(player);
    const boxes = this.waveDefense.update(dt);
    let prompt = climbing;
    if (this.phase === 'waves') this._updateWaves(dt, ctx);
    else if (this.phase === 'box') prompt = this._updateBox(ctx) || prompt;
    else if (this.phase === 'push') prompt = this._updatePush(dt, ctx) || prompt;
    else if (this.phase === 'down') this._updateDown(ctx);
    if (cutscene.active) return;
    const dressing = this.medic.update(dt);
    this.orders.update(dt, player, this._H);
    hud.setPrompt(prompt || boxes || dressing);
  },

  _updateWaves(dt, ctx) {
    const { player, hud, combat, compass } = ctx;
    const w = this.waveDefense;
    compass.setObjective({ label: 'SADDLE', x: 0, z: 24 });
    hud.setObjective(w.waveActive ? 'Keep the saddle shut' : 'Load, and get your breath back');
    if (w.allDone) {
      this.lull -= dt;
      if (this.lull <= 0) this._playCount(ctx);
      return;
    }
    if (!w.waveActive) return;

    this.nextFlare -= dt;
    if (this.light > 0.5 && this.nextFlare <= 0) {
      this.nextFlare = 19;
      this.flare.burn(between(-8, 8), between(-4, 6), 12);
      this._say('light', RAO, 'That light is ours. Use it.', 2.4);
    }
    if (w.waveIndex !== THIRD) return;

    // Mortar bombs on the saddle, and the moment in which Thapa is hit
    this.nextBomb -= dt;
    if (this.nextBomb <= 0 && !player.dead) {
      this.nextBomb = between(5, 8);
      const x = between(-11, 11), z = between(22, 42);
      if (Math.hypot(x - player.position.x, z - player.position.z) > 6.5) combat.spawnIncomingMortar(at(x, 0, z), 2.1, player);
    }
    if (!this.told.has('stuck') && w.activeEnemies.filter((e) => !e.alive).length >= 2) {
      this.stuck = 6;
      this._gunIsSilent();
    }
    if (this.stuck <= 0) return;
    this.stuck -= dt;
    if (this.stuck <= 0) this._beltWasStuck();
  },

  _updateBox({ player, hud, input, compass, audio }) {
    const goal = this.carrying ? BELTS_TO : BELTS;
    compass.setObjective({ label: this.carrying ? 'THAPA' : 'BELTS', x: goal.x, z: goal.z });
    hud.setObjective(this.carrying ? 'Put the box down beside Thapa' : 'Bring Thapa the last box of belts');
    if (this.carrying) { // In front of him, at the height of his hands
      const yaw = player.mesh.rotation.y;
      this._belts.position.set(player.position.x + Math.sin(yaw) * 0.5, player.position.y + (player.crouching ? 0.5 : 0.82), player.position.z + Math.cos(yaw) * 0.5);
      this._belts.rotation.y = yaw;
    }
    if (Math.hypot(player.position.x - goal.x, player.position.z - goal.z) > 2.1) return '';
    if (!input.consumeJustPressed('KeyE')) return this.carrying ? '[E] Put the box down' : '[E] Pick up the box of belts';
    audio.play('pickup');
    if (this.carrying) this._playParting(this._ctx);
    else this._carry(true);
    return '';
  },

  _carry(on) {
    if (this.carrying === on) return;
    const { player } = this._ctx;
    this.carrying = on;
    player.speedMultiplier = on ? 0.7 : 1;
    player.canShoot = !on;
    this._rifle(player.mesh, !on);
    this._beltsRing.visible = !on && this.phase === 'box';
    this._gunRing.visible = on;
  },

  _updatePush(dt, ctx) {
    const { player, input, hud, compass } = ctx;
    const { rao } = this._team;
    this.lull -= dt;
    if (this.built < 1 && this.lull <= 0) {
      rao.active = false;
      this.built = Math.min(1, this.built + (1.9 * dt) / this._rope.length);
      this.ropes.build(this._rope, this.built);
      this.ropes.poseOn(this._rope, rao.mesh, this.built, dt);
      if (this.built >= 1) {
        this._hold(rao, [14.6, -10]);
        this._say('holds', RAO, 'It holds. Come up, Arjun.', 2.4);
        if (this.up) this._raoFollows();
      }
    }
    if (!this.up && player.position.z < -11) this._onLedge(); // He has come up the scree

    let prompt = '';
    for (const nest of this._bunkers) {
      const state = nest.handGrenade(dt, player, input);
      if (state === 'done') this._silence(nest, true);
      else prompt ||= state;
    }
    const left = this._alive('first-', 'second-');
    const next = this._bunkers.find((n) => n.alive);
    if (!this.up) {
      compass.setObjective({ label: 'ROPE', x: ROPE.x, z: ROPE.bot });
      hud.setObjective(this.built < 1 ? 'Stay under the rock while Rao puts up the rope' : 'Climb Negi’s rope');
      return prompt;
    }
    if (!this._first.alive) this._say('hear', RAO, 'Listen. Thapa is still firing. As long as we hear that gun, the saddle is shut.', 4.4);
    if (next) compass.setObjective({ label: 'BUNKER', x: next.pos.x, z: next.pos.z });
    hud.setObjective(
      this._first.alive ? 'Silence the bunker that fires into the saddle' : next ? 'Silence the bunker that fires along the ledge' : 'Clear the rest of the ledge',
      `BUNKERS: ${this._bunkers.filter((n) => !n.alive).length} OF 2 · ENEMY: ${left}`
    );
    if (!next && !left) this._playLedge(ctx);
    return prompt;
  },

  _updateDown(ctx) {
    const { player, hud, compass } = ctx;
    const [x, z] = THAPA_AT;
    compass.setObjective({ label: 'THAPA', x, z });
    hud.setObjective('Go down to Thapa');
    const away = Math.hypot(player.position.x - x, player.position.z - z);
    if (away < 27) this._say('call', ARJUN, 'Ustad!', 1.6);
    if (away < 13) this._say('slowly', THAPA, 'Slowly, Arjun. There is nobody left to run from.', 3.4);
    if (this.medic.reviveProg > 0.45) this._playNotebook(ctx);
  },

  /* ---------------------------------------------------------------- checkpoints */

  getCheckpointData() {
    return {
      phase: this.phase, up: this.up, calls: this.calls, light: this.light, dressings: this.medic.charges, told: [...this.told],
      bunkers: this._bunkers.map((n) => n.alive), wave: this.waveDefense.getCheckpointData(),
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    const { combat } = this._ctx;
    this.phase = data.phase || 'waves';
    this.up = !!data.up;
    this.calls = data.calls ?? CALLS;
    this.told = new Set(data.told || []);
    this.reload = 0;
    this.nextBurst = 3;
    this.nextFlare = 0;
    this.endingTriggered = false;
    this.shownLight = -1;
    this._setLight(data.light ?? 0);
    this.battle.clear();
    this.artillery.clearShells();
    combat.clearMortars();
    this.notebook.close();
    this.briefingMap.hideCutsceneOverlay();
    this.medic.setWoundedAlly(null);
    this.medic.setCharges(data.dressings ?? 3);
    this.cold.reset();
    // A bunker whose men were not there yet when the checkpoint was saved is empty again
    this._bunkers.forEach((nest, i) => {
      if (!combat.enemies.some((e) => e === nest.crew[0]?.man)) nest.crew = [];
      nest.restore(data.bunkers?.[i] ?? true, combat);
      nest.ring.visible = false;
    });
    this.waveDefense.restoreCheckpointData(data.wave);
    this._setStage();
    if (this.phase === 'waves' && data.wave.waveIndex < 0) this.waveDefense.start(8);
    if (this.phase === 'box') this._askForBelts();
    if (this.phase === 'push' && !this.up) this._startPush();
    if (this.phase === 'down') this._waitForArjun();
  },

  dispose() {
    const { player } = this._ctx || {};
    if (player) {
      player.mesh.userData.stance = null;
      this._rifle(player.mesh, true);
      player.speedMultiplier = 1;
    }
    for (const part of ['waveDefense', 'cold', 'artillery', 'ropes', 'orders', 'medic', 'briefingMap', 'notebook']) {
      this[part]?.dispose();
      this[part] = null;
    }
    this.gunsPill?.remove();
    this._bunkers = [];
    this._jak = [];
    this._porters = [];
    this._comers = [];
    for (const key of ['_ctx', '_H', '_team', '_cover', '_gun', '_rope', '_stove', '_belts', '_beltsRing', '_gunRing', '_stretcher', 'battle', 'flare', 'gunsPill', '_first', '_second', '_flag']) this[key] = null;
  },
};
