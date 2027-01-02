/* Chapter 3: Tololing (the night of 12 to 13 June 1999)
   2 Rajputana Rifles will attack the top tonight. Rao's men climb first and silence three machine guns on
   the shoulder below it, unheard for as long as they can (features/stealth.js). Now and then a parachute
   flare lights the slope, and whoever moves is seen. When the guns are quiet the Rajputana Rifles come
   through, the enemy shells the position he has lost, and Joseph is hit while he helps one of their men.
   Arjun dresses the wound and carries him in. Ends with the top taken, the Cheetah and the notebook.
   The two battalions, their losses and the hour are real. The three guns and the squad are not. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';
import { flicker } from '../core/flashes.js';
import { StealthFeature } from '../features/stealth.js';
import { NightVisionFeature } from '../features/night-vision.js';
import { AltitudeStamina } from '../features/altitude.js';
import { BriefingMap } from '../features/briefing-map.js';
import { CarryFeature } from '../features/carry.js';
import { NotebookCard } from '../features/notebook-card.js';
import { FarBattle } from '../features/far-battle.js';
import { ParachuteFlare } from '../features/parachute-flare.js';
import { createHeavyGun } from '../features/heavy-gun.js';
import { AirSupport } from '../features/air-support.js';

const { clamp, smoothstep } = THREE.MathUtils;
const at = (x, y, z) => new THREE.Vector3(x, y, z);
const between = (a, b) => a + Math.random() * (b - a);

const ARJUN = 'Sepoy Arjun Singh';
const THAPA = 'Havildar Thapa';
const RAO = 'Lt. Sameer Rao';
const JOSEPH = 'Naik Joseph';
const IMRAN = 'Imran';
const RADIO = 'Imran (Radio)';

const BOUNDS = { minX: -36, maxX: 36, minZ: -74, maxZ: 120 }; // Where the player can go

/* The three guns on the shoulder. yaw: where they look, 0 is straight down the slope. y, flat: the level
   ground round them, its height and its radius. */
const GUNS = [
  { x: -24, z: -18, yaw: 0.35, y: 28.3, flat: 8.5, label: 'LEFT GUN' },
  { x: 24, z: -22, yaw: -0.35, y: 28.6, flat: 8.5, label: 'RIGHT GUN' },
  { x: 0, z: -64, yaw: 0, y: 32.4, flat: 16, label: 'UPPER GUN' },
];
const LEDGE = { z: 20, y: 18.2 }; // Level ground below the guns, out of their sight
const PAD = { x: -7.5, z: 20 }; // Where the Cheetah sets down on it
const TOP = { x: 4, z: -128 }; // The top of Tololing, beyond the playable area
const FALLEN = { x: 12, z: -53.6 }; // Where Joseph is hit
const CASUALTY = { x: 13.3, z: -54.6 }; // The rifleman he ran out to
const SHELTER = { x: 0.9, z: -67.4 }; // Behind the wall of the upper gun
const CORNER = { x: 4.8, z: -62.6 }; // Where Arjun watches from

// Rao, then the three men with him: at the start, on the ledge, and round the upper gun
const POSTS = [
  [[-1.3, 112.3], [-4.6, 116.6], [4.9, 116.2], [5.6, 113.1]],
  [[1.5, 15.2], [-13, 15.4], [-6.5, 15], [11.5, 15.3]],
  [[6.4, -65.8], [-6.4, -57.6], [-2.8, -56.6], [4.6, -57.2]],
];
// The way the Rajputana Rifles come: past the upper gun and on up the ridge
const FILE = [[8, -28], [12.5, -40], [13.2, -52], [12, -62], [9, -74], [6, -88], [4, -102]];
const APART = 3.6; // Metres between two men

// Our guns at Dras shell the top until the Rajputana Rifles are on their way up. Then the two sides fire at each other
const SHELLING = { guns: [0, 1, 2, 3, 4, 5].map((i) => at(-60 + i * 24, -19, 158)), on: { x: [-24, 32], z: [-126, -98] } };
const STORMING = [
  { from: { x: [-20, 28], z: [-124, -112] }, to: { x: [-26, 34], z: [-98, -88] }, theirs: true },
  { from: { x: [-20, 28], z: [-100, -90] }, to: { x: [-26, 34], z: [-126, -116] }, theirs: false },
];

/* The path up to the ledge, in bends. */
function trailX(z) {
  if (z < 10) return 0;
  return Math.sin((z - 10) * 0.055) * 11.5 * (1 - smoothstep(z, 86, 104));
}

function createTololingHeightFn() {
  return (x, z) => {
    // A steady climb from the hollow at the bottom to the shoulder
    let h = 2 + clamp((120 - z) / 192, 0, 1) * 30;
    h += Math.sin(x * 0.11 + z * 0.09) * 1.1 + Math.min(12, Math.max(0, Math.abs(x - trailX(z)) - 5.2) * 0.22);
    // Level ground, with a bank round it. away: metres outside its edge
    const level = (y, away, bank) => { h = y + (h - y) * smoothstep(away, 0, bank); };
    level(2.6, Math.max(Math.abs(x) - 17, 104 - z), 5);
    level(LEDGE.y, Math.max(Math.abs(x) - 17, Math.abs(z - LEDGE.z) - 6.5), 4);
    for (const g of GUNS) level(g.y, Math.hypot(x - g.x, z - g.z) - g.flat, 4.5);
    // Behind them the valley of Dras; in front, past the upper gun, the last slope to the top
    if (z > 124) h -= (z - 124) * 1.25;
    return h + smoothstep(-z, 80, 126) * 29 * (0.35 + 0.65 * Math.exp(-((x - TOP.x) ** 2) / 1800));
  };
}

/* A machine gun in a bunker that is open at the back, with a stove behind the wall. */
function addGunPost(world, obstacles, H, { x, z, yaw }) {
  const y = H(x, z);
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const from = (side, ahead) => ({ x: x + side * cos + ahead * sin, z: z - side * sin + ahead * cos, y });
  world.add(placeOnTerrain(createAsset('bunker'), H, x, z, yaw));
  const { root } = createHeavyGun();
  root.position.set(x, y, z);
  root.rotation.y = yaw;
  world.add(root);

  // Side walls, the wall in front of the gun, and the roof
  obstacles.push(
    { ...from(-2, 0), r: 1.35, h: 2, blocksLOS: true, material: 'dirt' },
    { ...from(2, 0), r: 1.35, h: 2, blocksLOS: true, material: 'dirt' },
    { ...from(0, 1.25), r: 1.65, h: 1.35, blocksLOS: true, material: 'dirt' },
    { x, z, halfW: 2.4, halfD: 2, yMin: y + 1.85, yMax: y + 2.9, isRoof: true, blocksLOS: true, material: 'rock' }
  );

  const at = from(-0.9, -0.8);
  world.add(placeOnTerrain(createAsset('stove'), H, at.x, at.z, yaw));
  const light = new THREE.PointLight(0xff9a48, 2.6, 9);
  light.position.set(at.x, y + 0.7, at.z);
  world.add(light);
  return { x, y, z, light };
}

const CH3_MAP_SVG = `
  <defs>
    <pattern id="bmap-grid3" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(130,165,210,0.16)" stroke-width="0.9"/>
    </pattern>
    <marker id="bmap-arr3" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#85d8a8"/>
    </marker>
  </defs>
  <rect width="680" height="390" fill="#182230"/>
  <rect width="680" height="390" fill="url(#bmap-grid3)"/>
  <g fill="none" stroke="rgba(130,170,220,0.32)" stroke-width="1.2">
    <path d="M 60 330 Q 340 280, 620 330"/>
    <path d="M 90 268 Q 340 212, 590 268"/>
    <path d="M 130 200 Q 340 150, 550 200"/>
    <path d="M 190 130 Q 340 88, 490 130"/>
    <path d="M 250 70 Q 340 34, 430 70"/>
  </g>
  <text x="340" y="26" text-anchor="middle" font-family="monospace" font-size="10" fill="#88a2c2">POINT 5140 ↑</text>
  <path d="M 322 54 L 340 40 L 358 54 Z" fill="#ff744d"/>
  <text x="368" y="54" font-family="monospace" font-size="11" fill="#ffc4ba" font-weight="bold">TOLOLING TOP</text>
  <!-- Ours up to the guns, then the Rajputana Rifles through them -->
  <path d="M 340 350 C 300 310, 385 285, 340 246 C 305 226, 235 214, 214 196" fill="none" stroke="#85d8a8" stroke-width="2.6" stroke-dasharray="7 5" marker-end="url(#bmap-arr3)"/>
  <path d="M 440 352 C 470 280, 410 190, 392 140 C 384 112, 366 84, 352 64" fill="none" stroke="#7fa8d8" stroke-width="2.6" marker-end="url(#bmap-arr3)"/>
  <text x="452" y="290" font-family="monospace" font-size="10" fill="#b9d2f0" font-weight="bold">2 RAJPUTANA RIFLES, LATER</text>
  <!-- The guns and where they can fire -->
  <g stroke="rgba(255,116,77,0.5)" stroke-width="1.3" stroke-dasharray="3 4">
    <path d="M 205 180 L 380 150"/><path d="M 475 180 L 400 160"/><path d="M 340 122 L 384 112"/>
  </g>
  <circle cx="205" cy="180" r="13" fill="rgba(255,90,60,0.22)" stroke="#ff6b4d" stroke-width="1.8"/>
  <text x="188" y="184" text-anchor="end" font-family="monospace" font-size="10" fill="#ffb09e" font-weight="bold">LEFT GUN</text>
  <circle cx="475" cy="180" r="13" fill="rgba(255,90,60,0.22)" stroke="#ff6b4d" stroke-width="1.8"/>
  <text x="494" y="184" font-family="monospace" font-size="10" fill="#ffb09e" font-weight="bold">RIGHT GUN</text>
  <circle cx="340" cy="122" r="13" fill="rgba(255,90,60,0.22)" stroke="#ff6b4d" stroke-width="1.8"/>
  <text x="322" y="126" text-anchor="end" font-family="monospace" font-size="10" fill="#ffb09e" font-weight="bold">UPPER GUN</text>
  <rect x="266" y="240" width="148" height="12" rx="6" fill="rgba(133,216,168,0.18)" stroke="#9be2be" stroke-width="1"/>
  <text x="258" y="250" text-anchor="end" font-family="monospace" font-size="10" fill="#c8f0da">LEDGE</text>
  <rect x="295" y="344" width="90" height="20" rx="3" fill="#2c4a3c" stroke="#9be2be"/>
  <text x="340" y="358" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#e6fff2" font-weight="bold">START</text>
  <text x="25" y="376" font-family="monospace" font-size="9.5" fill="#88a2c2">DRAS AND THE HIGHWAY ↓</text>
`;

/* Said in a low voice on the way up, once the player is past z. about: a sentry who has to be alive for it. */
const TALK = [
  { z: 109, lines: [[THAPA, 'Slowly. Keep off the loose stones. Our guns are shelling the top, and that covers a little noise. Only a little.', 5.6]] },
  { z: 78, about: 't-s1', lines: [[THAPA, 'One sentry, by the bend. Go round and get close behind him. No shot.', 4]] },
  { z: 57, lines: [
    [ARJUN, 'Whose pack is that, ustad?', 2.4],
    [THAPA, 'A Grenadier’s. They have been on this slope for three weeks. The path under your boots is theirs.', 5.4],
  ] },
];

const OUR_MEN = 'Lt. Rao’s men, May 1999'; // The page Thapa began in Chapter 1
const JOSEPHS_LINE = ['Nk Joseph, B+', 'Alappuzha, Kerala'];

export default {
  id: 'ch03-tololing',
  label: 'CH 3',
  title: 'Tololing',
  date: '12–13 June 1999',
  atmosphere: 'night',
  fogDensityOverride: 0.0068,
  windLevel: 0.072,
  windFreq: 400,
  allowEnemyFire: false, // Nobody fires until the squad has been noticed
  endingLine: 'Tololing was taken at six in the morning. Arjun carries Joseph’s medical bag now, and the next peak is Point 5140.',
  historicalNote:
    'What really happened: 18 Grenadiers attacked Tololing from late May and lost many men, Major Rajesh Adhikari and Lieutenant Colonel R. Vishwanathan among them. In the night of 12 June 1999 2 Rajputana Rifles went up, with the Grenadiers giving covering fire, and by six in the morning on 13 June the top was theirs. Major Vivek Gupta was killed at the head of his company, and Naik Digendra Kumar, who had been hit several times, silenced a machine gun. Both received the Maha Vir Chakra. The bodies of the 4 Jat patrol, Captain Saurabh Kalia and five men, had been handed back on 9 June. India did beat Pakistan at cricket on 8 June. Invented for the game: the squad, and the three guns on the shoulder.',

  surfaceAt(x, z) {
    return this._screeZones.some((s) => Math.hypot(x - s.x, z - s.z) < s.r) ? 'gravel' : null;
  },

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, featureHud, input, audio } = ctx;
    this._ctx = ctx;

    const segs = quality === 'low' ? 112 : quality === 'high' ? 180 : 148;
    const land = KargilGraphics.terrain(280, 56, segs, {
      snowLine: 19.0,
      erosionSteps: quality === 'low' ? 6 : 12,
      heightFn: createTololingHeightFn(),
      usePbr: quality !== 'low',
      crags: { ...BOUNDS },
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._H = H;
    this.air = new AirSupport(world, audio, combat, H);
    this._cheetah = this.air.add('cheetah', { litter: true });

    atmosphere.apply('night', {
      heightAt: H,
      quality,
      fogDensityOverride: this.fogDensityOverride,
      fogBaseY: 2.0,
      moonless: true, // New moon on 13 June 1999
    });

    const rocky = quality !== 'low';
    const rockMat = KargilGraphics.rockMaterial(19.0, rocky);
    world.add(KargilGraphics.horizonPeaks(340, 165));
    world.add(KargilGraphics.screeRocks(H, rocky ? 320 : 120, 180, (x, z) => Math.abs(x - trailX(z)) < 5.5 || Math.hypot(x, z + 64) < 17 || (Math.abs(x) < 18 && Math.abs(z - LEDGE.z) < 7)));
    world.add(KargilGraphics.crags(H, { inner: BOUNDS, area: 280, n: rocky ? 44 : 14, mat: rockMat }));

    const obstacles = [];
    // Boulders to hide behind on the way up
    [
      { x: trailX(90) - 4.2, z: 90, r: 1.7 },
      { x: trailX(68) + 4.4, z: 68, r: 1.9 },
      { x: trailX(46) - 4.1, z: 46, r: 1.8 },
      { x: trailX(28) + 3.8, z: 28, r: 1.6 },
      { x: -12, z: -2, r: 1.8 },
      { x: 12, z: -4, r: 1.8 },
      { x: -6, z: -42, r: 1.9 },
      { x: 7, z: -44, r: 1.9 },
    ].forEach((b) => {
      const mesh = placeOnTerrain(KargilGraphics.boulder(b.r, rockMat), H, b.x, b.z, b.z * 0.2, b.r * 0.25);
      world.add(mesh);
      obstacles.push({ x: b.x, z: b.z, r: b.r * 0.85, h: b.r * 1.15, y: H(b.x, b.z), blocksLOS: true, material: 'rock', mesh });
    });

    // Loose stones that give a man away
    this._screeZones = [
      { x: trailX(74), z: 74, r: 6.5 },
      { x: trailX(42), z: 42, r: 6.2 },
    ];
    this._screeZones.forEach((sc) => {
      const local = (x, z) => H(x + sc.x, z + sc.z);
      const rubble = KargilGraphics.screeRocks(local, rocky ? 150 : 60, sc.r * 2, (x, z) => Math.hypot(x, z) > sc.r);
      rubble.position.set(sc.x, 0, sc.z);
      world.add(rubble);
    });

    this._posts = GUNS.map((g) => addGunPost(world, obstacles, H, g));

    // What the Grenadiers left behind: a pack beside the path, and a crate on the ledge
    const packX = trailX(51) + 3.2;
    world.add(placeOnTerrain(createAsset('backpack'), H, packX, 51, 0.9));
    world.add(placeOnTerrain(createAsset('canteen'), H, packX - 0.5, 51.4, 2.1));

    // theirs: from the enemy's guns, otherwise the Grenadiers'
    this._crates = [
      { x: -23.4, z: -13.6, theirs: true },
      { x: 23.4, z: -17.6, theirs: true },
      { x: 0, z: 18, theirs: false },
    ].map((c) => {
      const ring = new THREE.Mesh(
        KargilGraphics.markerGeometry(1.1).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0x7fd89f, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })
      );
      ring.position.set(c.x, H(c.x, c.z) + 0.14, c.z);
      world.add(placeOnTerrain(createAsset('crate'), H, c.x, c.z, 0.2), ring);
      return { ...c, ring, used: false };
    });

    this._flag = placeOnTerrain(createAsset('flag'), H, TOP.x, TOP.z, 0);
    this._flag.scale.setScalar(1.7); // It has to be seen from far below
    this._flag.visible = false;
    world.add(this._flag);
    this._kit = placeOnTerrain(createAsset('medkit'), H, SHELTER.x - 0.6, SHELTER.z + 0.5, 0.5);
    this._kit.visible = false;
    world.add(this._kit);

    this.flare = new ParachuteFlare(world, combat, audio, H);
    this.battle = new FarBattle(combat, audio, H);

    if (rocky) world.add(KargilGraphics.snowDrifts(H, obstacles, { minY: 14, bounds: BOUNDS }));

    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: BOUNDS,
      maxHealth: 100,
      magSize: 20,
      reserve: 20, // Everything here was carried up on somebody's back
      grenades: 2,
    });
    player.weapons[1].ammo = 10;
    player.weapons[1].reserve = 10;
    player.reset({ x: 0.3, z: 116, yaw: 0.0 });
    player.smokeGrenades = 2;

    // The squad copies Arjun's stance and holds its fire until they are noticed
    squad.setStealthMode(true);
    this.allowEnemyFire = false;
    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    squad.configure({ heightAt: H, obstacles, coverNodes });
    this._thapaAlly = squad.spawnAlly({ id: 'thapa', role: 'thapa', x: 1.5, z: 112.2, followOffset: { x: 2.0, z: 3.0 } });
    this._josephAlly = squad.spawnAlly({ id: 'joseph', role: 'joseph', x: -2.1, z: 114.6, followOffset: { x: -2.0, z: 3.5 } });
    this._thapa = this._thapaAlly.mesh;
    this._joseph = this._josephAlly.mesh;
    // Rao and three of his men follow later and give covering fire
    this._platoon = ['rao', 'sepoy', 'sepoy', 'sepoy'].map((role, i) => {
      const [x, z] = POSTS[0][i];
      const ally = squad.spawnAlly({ id: i ? `sepoy-${i}` : 'rao', role, x, z, covering: true });
      ally.mode = 'hold';
      ally.active = false;
      return ally;
    });
    this._rao = this._platoon[0].mesh;

    const person = (who) => {
      const mesh = createSoldier(who, 'insas');
      mesh.visible = false;
      world.add(mesh);
      return mesh;
    };
    this._imran = person('imran');
    this._file = Array.from({ length: 6 }, () => person('sepoy')); // Men of the Rajputana Rifles
    this._people = [this._imran, ...this._file];

    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => {
        combat.applyExplosionDamage(pos, radius, dmg, player);
        if (this.phase === 'climb' || this.phase === 'guns') combat.alertInRadius(pos, 70, player.position); // Nobody sleeps through a grenade
      },
    });
    combat.configure({
      heightAt: H,
      obstacles,
      coverNodes,
      reinforcementSpawns: [
        { x: -10, z: -69 },
        { x: 10, z: -69 },
      ],
      maxReinforcementWaves: 1,
    });
    combat.setDifficulty(ctx.difficulty || 'kargil');

    // Two sentries on the bends below the ledge
    for (const [id, z] of [['t-s1', 64], ['t-s2', 36]]) {
      const x = trailX(z);
      const man = combat.spawnEnemy({ id, role: 'rifleman', x, z, range: 85, patrolPoints: [{ x: x - 4, z }, { x: x + 4, z }] });
      man.outlook = 0; // At each end he looks down the slope
    }
    // The men at each gun. One looks down the slope, the others to the sides: nobody watches the way from the top
    this._crews = [
      [['t-b1a', 'rifleman', -24, -15.5, 105, 0.35], ['t-b1b', 'flanker', -21.2, -19.5, 100, 1.2]],
      [['t-b2a', 'gunner', 24, -19.5, 115, -0.35], ['t-b2b', 'caller', 21.2, -23.5, 105, -1.2]],
      [['t-b3a', 'gunner', 0, -61.5, 120, 0], ['t-b3b', 'rifleman', -4.2, -65, 110, -1.2], ['t-b3c', 'flanker', 4.5, -65, 105, 1.2]],
    ].map((crew) => crew.map(([id, role, x, z, range, ry]) => combat.spawnEnemy({ id, role, x, z, range, ry })));

    // Their shots are noise too
    this._onEnemyShot = combat.onEnemyShot;
    combat.onEnemyShot = (pos) => {
      this._onEnemyShot?.(pos);
      const away = Math.hypot(player.position.x - pos.x, player.position.z - pos.z);
      this.stealth?.addNoiseSpike(clamp(1 - away / 145, 0.28, 0.95), 1.1);
    };

    this.stealth = new StealthFeature(featureHud, player, input, hud, audio, combat);
    this.stealth.configure({
      screeZones: this._screeZones,
      onSpotted: () => this._alarm(),
      onTakedown: () => { if (ctx.stats) ctx.stats.kills += 1; },
    });
    this.altitude = new AltitudeStamina(featureHud, player, audio);
    this.nvg = new NightVisionFeature(featureHud, { engine: ctx.engine, input, audio, hud, camera: ctx.camera });
    this.carry = new CarryFeature(world, player, input, hud, audio);
    this.briefingMap = new BriefingMap(featureHud, input, audio);
    this.notebook = new NotebookCard(featureHud, audio);

    this.phase = 'intro'; // intro | climb | guns | joseph | ending | done
    this.time = 0;
    this.gunDown = [false, false, false];
    this.talked = 0; // How much of TALK has been said
    this.platoonUp = false; // Rao and his men are on the ledge
    this.flareSeen = false;
    this.nextFlare = 0;
    this.nextBomb = 0;
    this.told = false; // Joseph has told Arjun what to do
    this.storming = false; // The Rajputana Rifles are fighting for the top, so our guns have stopped
    this.quiet = false; // Six in the morning: the firing has stopped
    this.endingTriggered = false;
    this._setStage();

    checkpoints.add({ id: 'cp-tololing-base', label: 'Below the ridge', x: 0, z: 106, heightAt: H, isStart: true });
    checkpoints.add({ id: 'cp-bunker-approach', label: 'The ledge', x: 2, z: 18, radius: 6.0, heightAt: H });
    checkpoints.captureSnapshot('cp-tololing-base', player, combat, { ...this.getCheckpointData(), phase: 'climb' });

    hud.setChapterMeta('CH 3 · TOLOLING', 'Above Dras, the night of 12 June 1999', '');
    compass.setObjective({ label: GUNS[0].label, x: GUNS[0].x, z: GUNS[0].z });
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

  /* Everybody in the place he has in this phase. */
  _setStage() {
    const { player } = this._ctx;
    const { x: px, z: pz } = player.position;
    const follow = (ally, dx, dz) => {
      Object.assign(ally, { active: true, mode: 'follow', catchingUp: false, route: null });
      this._put(ally.mesh, px + dx, pz + dz, player.yaw + Math.PI, 'crouch');
      ally.mesh.userData.stance = null;
    };
    const resting = this.phase === 'intro' || this.phase === 'climb'; // Rao's group has not set off yet
    if (this.phase !== 'intro') {
      follow(this._thapaAlly, 1.9, 2.4);
      if (this.phase === 'joseph') this._josephAlly.active = false; // carry.js has him
      else follow(this._josephAlly, -1.8, 2.8);
    }
    const posts = POSTS[this.phase === 'joseph' ? 2 : this.platoonUp ? 1 : 0];
    this._platoon.forEach((ally, i) => {
      const [x, z] = posts[i];
      ally.active = this.platoonUp;
      ally.holdTarget = { x, z };
      this._put(ally.mesh, x, z, this.platoonUp ? (this.phase === 'joseph' ? 0.4 : Math.PI) : Math.atan2(-x, 113.6 - z), 'crouch');
      if (this.platoonUp) ally.mesh.userData.stance = null;
    });
    for (const m of this._file) m.visible = false;
    if (resting) this._put(this._imran, 2.3, 114.4, -1.9, 'radio');
    else this._imran.visible = false;
    for (const c of this._crates) c.ring.visible = !c.used;
    this._kit.visible = false;
  },

  _posePeople(dt, inScene, player) {
    for (const m of [...this._people, ...this._platoon.map((a) => a.mesh)]) {
      if (!m.visible || !m.userData.stance) continue;
      if (!inScene && m.position.distanceTo(player.position) > 45) continue; // Left far behind in the dark
      m.userData.setPose(m.userData.stance, this.time, dt);
    }
    if (!inScene) return;
    for (const m of [this._thapa, this._joseph, player.mesh]) if (m.userData.stance) m.userData.setPose(m.userData.stance, this.time, dt);
  },

  /* The squad and Arjun belong to the scene until it ends. */
  _playScene(ctx, shots, onComplete) {
    ctx.cutscene.play(shots, {
      onComplete: () => {
        for (const m of [this._thapa, this._joseph, ctx.player.mesh, ...this._platoon.map((a) => a.mesh)]) m.userData.stance = null;
        this.notebook.close();
        this.briefingMap.hideCutsceneOverlay();
        onComplete();
      },
    });
  },

  /* The file of Rajputana Rifles. d: how far along its way the first man is, in metres. */
  _march(d) {
    this._file.forEach((m, i) => {
      let left = d - i * APART;
      if (left < 0) {
        m.visible = false;
        return;
      }
      for (let k = 0; k < FILE.length - 1; k++) {
        const [x0, z0] = FILE[k], [x1, z1] = FILE[k + 1];
        const long = Math.hypot(x1 - x0, z1 - z0);
        if (left > long && k < FILE.length - 2) {
          left -= long;
          continue;
        }
        const u = Math.min(1, left / long);
        const x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * u;
        m.visible = true;
        m.userData.stance = 'walk';
        m.position.set(x, this._H(x, z), z);
        m.rotation.set(0, Math.atan2(x1 - x0, z1 - z0), 0);
        break;
      }
    });
  },

  /* ---------------------------------------------------------------- the story */

  _playIntro(ctx) {
    const { audio, hud, player } = ctx;
    const y = this._H(0, 114);
    this._put(this._thapa, 1.5, 112.2, -0.75, 'crouch');
    this._put(this._joseph, -2.1, 114.6, 1.95, 'crouch');
    this._put(player.mesh, 0.3, 116, Math.PI, 'crouch');
    this._playScene(ctx, [
      {
        duration: 6.4,
        fov: 48,
        fromPos: at(7.6, y + 4.4, 124.6),
        toPos: at(5.2, y + 3.4, 122.4),
        fromLook: at(0.6, y + 2.2, 108),
        toLook: at(0.8, y + 6.4, 92),
        speaker: 'Battalion HQ (Radio)',
        text: '[STATIC] Daylight assaults on Tololing have failed. Move under midnight cloud cover, stay quiet, and take all three bunkers before dawn.',
        onStart: () => {
          audio.play('radioCall');
          this.briefingMap.showCutsceneOverlay({
            kicker: 'TOLOLING · NIGHT OF 12 JUNE 1999',
            title: 'THREE GUNS ON THE SHOULDER',
            svgInner: CH3_MAP_SVG,
            steps: [
              'Climb without a sound. Keep off the loose stones.',
              'When a flare goes up, lie still until it has burned out.',
              'Silence the three machine guns. Then the Rajputana Rifles attack the top.',
            ],
          });
        },
      },
      {
        duration: 8.6,
        fov: 38,
        fromPos: at(1.0, y + 1.42, 115.3),
        toPos: at(0.6, y + 1.28, 114.8),
        fromLook: at(-1.2, y + 0.98, 112.3),
        toLook: at(-1.25, y + 1.0, 112.3),
        speaker: RAO,
        text: 'The Rajputana Rifles go for the top tonight. Three machine guns on this shoulder can fire into their side. We go up first, and we put those three out of action.',
      },
      {
        duration: 7.8,
        fov: 38,
        fromPos: at(0.1, y + 1.35, 112.9),
        toPos: at(0.4, y + 1.2, 113.2),
        fromLook: at(2.2, y + 0.95, 114.4),
        toLook: at(2.25, y + 0.95, 114.4),
        speaker: IMRAN,
        text: 'On Tuesday we beat Pakistan at cricket, and the whole camp danced. On Wednesday 4 Jat got their patrol back. Six bodies.',
        onStart: () => this.briefingMap.hideCutsceneOverlay(),
      },
      {
        duration: 3.8,
        fov: 34,
        fromPos: at(0.1, y + 1.3, 114.5),
        toPos: at(0.25, y + 1.22, 114.3),
        fromLook: at(1.45, y + 1.0, 112.2),
        toLook: at(1.45, y + 1.0, 112.2),
        speaker: THAPA,
        text: 'Then you can stop calling them now, Imran.',
      },
      {
        duration: 4.6,
        fov: 34,
        fromPos: at(-0.5, y + 1.25, 113.2),
        toPos: at(-0.35, y + 1.2, 113.5),
        fromLook: at(0.3, y + 1.02, 116),
        toLook: at(0.3, y + 1.02, 116),
        speaker: ARJUN,
        text: 'One of them was called Arjun, ustad. A sepoy, like me.',
      },
      {
        duration: 7.0,
        fov: 38,
        fromPos: at(0.4, y + 1.35, 113.4),
        toPos: at(0.1, y + 1.2, 113.6),
        fromLook: at(-2.05, y + 0.98, 114.6),
        toLook: at(-2.05, y + 0.98, 114.6),
        speaker: JOSEPH,
        text: 'I am right behind you, Arjun. If my hands are full, open the bag yourself. Press first, then tie. In that order.',
      },
      {
        duration: 5.8,
        fov: 42,
        fromPos: at(-0.6, y + 1.5, 115.2),
        toPos: at(-1.0, y + 1.7, 115.9),
        fromLook: at(1.4, y + 1.0, 112.2),
        toLook: at(1.5, y + 3.2, 104),
        speaker: THAPA,
        text: 'No helicopter comes near this ridge since the Mi-17. Whoever is hit goes down on somebody’s back. So do not get hit.',
      },
    ], () => {
      this.phase = 'climb';
      this._setStage();
      this.stealth.setEnabled(true);
      this.nvg.setEnabled(true);
      hud.showToast('[C] crouch, [Z] lie down. Night vision [N]: the platoon has one set, and tonight you carry it', 5);
      ctx.input.requestPointerLock();
    });
  },

  /* They know. From here on it is an ordinary fight. */
  _alarm() {
    if (this.allowEnemyFire) return;
    const { squad, combat, player, hud } = this._ctx;
    this.allowEnemyFire = true;
    this.stealth.compromised = true;
    this.stealth.awareness = 100;
    squad.setStealthMode(false);
    combat.alertAll(player.position);
    this.flare.burn(player.position.x + 5, player.position.z - 14, 14);
    hud.queueSubtitle(THAPA, 'They have seen us. Smoke first, then move. No more whispering.', 3.8);
    hud.showToast('They have seen you. Get behind a rock. Smoke [T], grenade [G]', 3.4);
  },

  /* Rao comes up with his men while Arjun is still on the bend below the ledge. */
  _bringUpPlatoon() {
    this.platoonUp = true;
    this._imran.visible = false;
    this._platoon.forEach((ally, i) => {
      const z = 54 + i * 2.2;
      this._put(ally.mesh, trailX(z) + (i % 2 ? 1.2 : -1.2), z, Math.PI, 'crouch');
      ally.mesh.userData.stance = null;
      ally.active = true;
      const [x, hz] = POSTS[1][i];
      ally.holdTarget = { x, z: hz };
    });
    this._ctx.hud.queueSubtitle(RAO, 'We are right behind you, Havildar. Negi, go left. Rawat, right. Nobody fires until they do.', 4.8);
  },

  /* The guns are silent and the Rajputana Rifles come through. Then the enemy shells his lost position. */
  _playShelled(ctx) {
    const { audio, combat, player, hud, checkpoints } = ctx;
    this.phase = 'ending'; // Until the scene is over
    this.stealth.setEnabled(false);
    this.nvg.setEnabled(false);
    hud.setSmokeConcealed(false);
    hud.setPrompt('');
    this.platoonUp = true;
    this.storming = true;
    this.flare.out();
    const y = this._H(0, -64);
    const toFile = (x, z) => Math.atan2(CASUALTY.x - x, CASUALTY.z - z);
    this._put(player.mesh, CORNER.x - 0.5, CORNER.z - 0.4, toFile(CORNER.x, CORNER.z), 'crouch');
    this._put(this._thapa, 5.1, -61.0, toFile(5.1, -61), 'crouch');
    this._put(this._joseph, 5.7, -63.7, toFile(5.7, -63.7), 'crouch');
    this._put(this._rao, 6.8, -59.4, 1.1, 'wave');
    this._platoon.slice(1).forEach((ally, i) => this._put(ally.mesh, ...POSTS[2][i + 1], 0.2, 'crouch'));
    this._imran.visible = false;
    let bombs = 0;
    const bomb = (n, x, z) => {
      if (bombs >= n) return;
      bombs = n;
      const gy = this._H(x, z);
      combat.spawnExplosion(x, gy + 0.2, z, 1.4);
      audio.play('grenadeBoom', { pos: { x, y: gy, z } });
    };

    this._playScene(ctx, [
      {
        duration: 5.8,
        fov: 44,
        fromPos: at(17.6, y + 2.1, -55.4),
        toPos: at(17.0, y + 1.9, -57.0),
        fromLook: at(8.6, y + 1.2, -58.2),
        toLook: at(7.6, y + 1.2, -60.0),
        speaker: RAO,
        text: 'That was the last of the three. The Rajputana Rifles are coming through.',
        onStart: () => this.flare.burn(26, -40, 7),
        onUpdate: (_t, lt) => this._march(32 + lt * 1.3),
      },
      {
        duration: 6.0,
        fov: 38,
        fromPos: at(8.4, y + 1.35, -57.6),
        toPos: at(8.0, y + 1.25, -58.0),
        fromLook: at(4.9, y + 0.95, -61.6),
        toLook: at(4.9, y + 0.95, -61.6),
        speaker: THAPA,
        text: 'Look at them, Arjun. They can walk up there because these guns are quiet.',
        onStart: () => this._put(this._rao, 9.6, -62.0, -1.7, 'wave'),
        onUpdate: (_t, lt) => this._march(38 + lt * 1.3),
      },
      {
        duration: 4.2,
        fov: 46,
        fromPos: at(2.7, y + 2.3, -66.9),
        toPos: at(3.0, y + 2.1, -66.4),
        fromLook: at(11.5, y + 0.6, -55.5),
        toLook: at(12, y + 0.5, -55),
        speaker: RAO,
        text: 'Mortar! Get down!',
        onStart: () => {
          audio.play('mortarWhistle');
          this.flare.burn(20, -44, 24);
          this._put(this._rao, 9.6, -62.0, -1.9, 'warn');
        },
        onUpdate: (_t, lt) => {
          if (lt < 1.5) {
            this._march(27.4 + 3 * APART + (lt - 1.5) * 1.3); // The fourth man is where the bomb falls
            return;
          }
          bomb(1, CASUALTY.x + 2.2, CASUALTY.z + 1.4);
          this._file.forEach((m, i) => {
            if (i === 3) this._put(m, CASUALTY.x, CASUALTY.z, -0.9, 'wounded');
            else m.userData.stance = 'prone';
          });
          this._rao.userData.stance = 'crouch';
        },
      },
      {
        duration: 5.0,
        fov: 42,
        fromPos: at(16.2, y + 1.5, -50.2),
        toPos: at(15.6, y + 1.3, -50.9),
        fromLook: at(9.6, y + 0.9, -58),
        toLook: at(12, y + 0.6, -54.2),
        speaker: JOSEPH,
        text: 'Stay in cover, Arjun. This one is my work.',
        onStart: () => {
          bomb(1, CASUALTY.x + 2.2, CASUALTY.z + 1.4);
          this._file.forEach((m, i) => { if (i !== 3) m.visible = false; }); // The rest have run on, out of the bombs
          this._put(this._file[3], CASUALTY.x, CASUALTY.z, -0.9, 'wounded');
        },
        onUpdate: (_t, lt) => {
          const from = [5.7, -63.7];
          const way = [FALLEN.x - from[0], FALLEN.z - from[1]];
          const u = Math.min(1, lt / 2.7);
          const m = this._joseph;
          m.position.set(from[0] + way[0] * u, 0, from[1] + way[1] * u);
          m.position.y = this._H(m.position.x, m.position.z);
          m.rotation.y = u < 1 ? Math.atan2(way[0], way[1]) : Math.atan2(CASUALTY.x - FALLEN.x, CASUALTY.z - FALLEN.z);
          m.userData.stance = u < 1 ? 'sprint' : 'crouch';
        },
      },
      {
        duration: 4.6,
        fov: 42,
        fromPos: at(7.6, y + 1.9, -58.9),
        toPos: at(8.2, y + 1.6, -58.0),
        fromLook: at(12.2, y + 0.6, -53.9),
        toLook: at(12.0, y + 0.5, -53.8),
        speaker: ARJUN,
        text: 'Joseph!! Hold still — I have the dressing, stay with me!',
        onStart: () => {
          audio.play('mortarWhistle');
          this._put(this._joseph, FALLEN.x, FALLEN.z, 2.2, 'crouch');
          this._put(this._file[3], CASUALTY.x, CASUALTY.z, -0.9, 'wounded');
          this._put(this._file[4], CASUALTY.x + 1, CASUALTY.z - 0.9, -0.8, 'crouch'); // Two of his friends have come back for him
          this._put(this._file[5], CASUALTY.x + 1.2, CASUALTY.z + 0.5, -1.4, 'crouch');
        },
        onUpdate: (_t, lt) => {
          if (lt < 1) return;
          bomb(2, FALLEN.x + 1.4, FALLEN.z + 3);
          if (this._joseph.userData.stance !== 'wounded') {
            audio.play('hurt');
            this._put(this._joseph, FALLEN.x, FALLEN.z, -2.5, 'wounded');
          }
        },
      },
    ], () => {
      this.phase = 'joseph';
      this._startRescue(ctx);
      checkpoints.captureSnapshot('cp-joseph', player, combat, this.getCheckpointData());
      hud.queueSubtitle(RAO, 'His friends have the rifleman. Get Joseph out of the open, Arjun.', 3.8);
      ctx.input.requestPointerLock();
    });
  },

  /* Arjun at the corner of the upper gun, Joseph out in the open. */
  _startRescue(ctx) {
    const { player } = ctx;
    player.position.set(CORNER.x, this._H(CORNER.x, CORNER.z), CORNER.z);
    player.velocity.set(0, 0, 0);
    player.yaw = Math.atan2(CORNER.x - FALLEN.x, CORNER.z - FALLEN.z);
    player.bodyYaw = player.yaw + Math.PI;
    this.platoonUp = true;
    this.storming = true;
    this.told = false;
    this.nextBomb = 3;
    this.nextFlare = 7;
    this.allowEnemyFire = true;
    ctx.squad.setStealthMode(false);
    this.stealth.setEnabled(false);
    this.nvg.setEnabled(true);
    this._setStage();
    this._joseph.visible = true;
    this.carry.start({
      mesh: this._joseph,
      pos: at(FALLEN.x, this._H(FALLEN.x, FALLEN.z), FALLEN.z),
      label: 'Joseph',
      dropoffPos: at(SHELTER.x, this._H(SHELTER.x, SHELTER.z), SHELTER.z),
      dropoffRadius: 3.2,
      requireBandage: true,
      bandageDuration: 3.2,
      onPickedUp: () => ctx.hud.queueSubtitle(JOSEPH, 'You remembered.', 2.4),
      onDelivered: () => this._playEnding(ctx),
    });
  },

  /* Before dawn behind the captured gun, six in the morning, and the Cheetah on the ledge. */
  _playEnding(ctx) {
    if (this.endingTriggered) return;
    this.endingTriggered = true;
    this.phase = 'ending';
    this.nvg.setEnabled(false);
    const { atmosphere, audio, combat, player } = ctx;
    combat.clearMortars();
    this.flare.out();
    const y = this._H(0, -66);
    const { x: jx, z: jz } = SHELTER;
    this._josephAlly.active = false;
    this._put(this._joseph, jx, jz, 2.6, 'wounded');
    this._put(player.mesh, jx - 1.25, jz - 0.6, 1.12, 'crouch');
    this._put(this._thapa, jx + 1.7, jz - 1.1, -0.95, 'crouch');
    this._put(this._rao, -3.4, -70.6, Math.PI);
    this._put(this._imran, -4.9, -69.6, 2.7, 'radio');
    this._platoon.slice(1).forEach((ally, i) => this._put(ally.mesh, ...POSTS[2][i + 1], 0.2, 'crouch'));
    for (const m of this._file) m.visible = false;
    this._kit.visible = true;

    const ly = LEDGE.y;
    const pad = at(PAD.x, this._H(PAD.x, PAD.z) + 0.12, PAD.z);
    const inbound = at(-52, pad.y + 12, 62);
    const homeward = at(-34, pad.y + 15, 92);
    const { patient } = this._cheetah.mesh.userData;
    const light = (share) => atmosphere.blendTo('firstLight', share);

    this._playScene(ctx, [
      {
        duration: 5.8,
        fov: 36,
        fromPos: at(jx + 1.3, y + 1.2, jz - 3.1),
        toPos: at(jx + 1.1, y + 1.05, jz - 2.75),
        fromLook: at(jx - 0.42, y + 0.68, jz - 0.15),
        toLook: at(jx - 0.36, y + 0.7, jz - 0.12),
        speaker: JOSEPH,
        text: 'My hands are shaking, Arjun… take my medic kit. You have to keep them alive on Point 5140.',
      },
      {
        duration: 4.0,
        fov: 36,
        fromPos: at(jx + 1.35, y + 1.2, jz + 0.75),
        toPos: at(jx + 1.1, y + 1.15, jz + 0.6),
        fromLook: at(jx - 1.25, y + 0.98, jz - 0.6),
        toLook: at(jx - 1.25, y + 0.95, jz - 0.6),
        speaker: ARJUN,
        text: 'I will bring you down first, Naik sahib. I promise.',
      },
      {
        duration: 7.0,
        fov: 40,
        fromPos: at(-1.7, y + 1.5, -65.9),
        toPos: at(-1.5, y + 1.6, -66.4),
        fromLook: at(-4.2, y + 1.3, -70.4),
        toLook: at(TOP.x - 1, this._H(TOP.x, TOP.z) - 3, TOP.z),
        speaker: IMRAN,
        text: 'The Rajputana Rifles are on the top, sir. Zero six hundred. Tololing is ours.',
        onStart: () => {
          audio.play('radioCall');
          this.quiet = true;
          this._flag.visible = true;
          [[2.2, -1], [6.4, -0.4], [8, -2.4]].forEach(([dx, dz], i) => this._put(this._file[i], TOP.x - 3 + dx, TOP.z + 3 + dz, 0.2));
        },
        onUpdate: (_t, lt) => light(0.45 + 0.55 * smoothstep(lt, 0, 6)),
      },
      {
        duration: 6.2,
        fov: 38,
        fromPos: at(-2.2, y + 1.75, -73.8),
        toPos: at(-2.5, y + 1.68, -73.3),
        fromLook: at(-3.4, y + 1.48, -70.6),
        toLook: at(-3.4, y + 1.48, -70.6),
        speaker: RAO,
        text: 'They lost Major Gupta near the top. And more men than anybody has counted yet.',
        onStart: () => light(1),
      },
      {
        duration: 5.0,
        fov: 42,
        fromPos: at(jx + 3.4, y + 1.85, jz - 5.2),
        toPos: at(jx + 3.0, y + 1.9, jz - 5.0),
        fromLook: at(jx + 1.7, y + 1.4, jz - 1.6),
        toLook: at(jx + 0.8, y + 1.3, jz + 2),
        speaker: THAPA,
        text: 'Dawn is breaking over Dras. Get him on the litter — 5140 is next.',
        onStart: () => this._put(this._thapa, jx + 1.7, jz - 1.7, 2.7),
      },
      {
        duration: 7.0,
        fov: 50,
        fromPos: at(5.4, ly + 2.1, 26.4),
        toPos: at(4.6, ly + 1.9, 25.4),
        fromLook: at(-24, pad.y + 8, 36),
        toLook: at(PAD.x, pad.y + 1.5, PAD.z),
        speaker: 'Cheetah Pilot (Radio)',
        text: '[STATIC] Cheetah coming in to your ledge. There is hardly any air up here, so I cannot shut down. Bring him to me quickly.',
        onStart: () => {
          audio.play('radioCall');
          light(1);
          this._kit.visible = false;
          this._rao.visible = this._imran.visible = false;
          this._put(this._joseph, 0.6, 21.8, -1.2, 'wounded');
          this._put(player.mesh, 0.2, 20.5, 0.3, 'crouch');
          this._put(this._thapa, 1.9, 22.6, -1.8);
        },
        onUpdate: (_t, lt) => this._cheetah.fly(inbound, pad, lt, 6, 'arrive'),
      },
      {
        duration: 5.8,
        fov: 46,
        fromPos: at(-1.4, ly + 1.75, 19.0),
        toPos: at(-1.8, ly + 1.68, 19.3),
        fromLook: at(-6.0, ly + 1.35, 21.5),
        toLook: at(-6.0, ly + 1.35, 21.5),
        speaker: THAPA,
        text: 'His blood group is B positive! Tell the doctor that before anything else!',
        onStart: () => {
          this._joseph.visible = false; // Strapped to the litter
          patient.visible = true;
          this._put(player.mesh, -5.9, 21.9, -2.4, 'crouch'); // At the litter
          this._put(this._thapa, -4.5, 22.7, -2.3);
          this.notebook.open(OUR_MEN, [JOSEPHS_LINE]);
        },
        onUpdate: (_t, lt) => this._cheetah.fly(inbound, pad, 6 + lt, 6, 'arrive'),
      },
      {
        duration: 6.6,
        fov: 48,
        fromPos: at(2.4, ly + 1.9, 26.2),
        toPos: at(2.9, ly + 2.1, 26.0),
        fromLook: at(PAD.x + 1.5, pad.y + 1.6, PAD.z + 1),
        toLook: at(-22, pad.y + 9, 58),
        speaker: ARJUN,
        text: 'I will look after your bag until you come back for it, Joseph bhai.',
        onStart: () => {
          this.notebook.close();
          this._joseph.visible = false;
          patient.visible = true;
          this._put(player.mesh, -1.2, 23.4, -1.1);
          this._put(this._thapa, 0.4, 22.2, -1.1);
        },
        onUpdate: (_t, lt) => this._cheetah.fly(pad, homeward, Math.max(0, lt - 1.2), 6.4, 'leave'),
      },
      {
        duration: 6.6,
        fov: 36,
        fromPos: at(2.7, ly + 1.45, 19.6),
        toPos: at(2.4, ly + 1.3, 20.0),
        fromLook: at(0.9, ly + 0.95, 22.1),
        toLook: at(0.9, ly + 0.92, 22.1),
        speaker: THAPA,
        text: 'Wounded. Alive. That is a good line to write.',
        onStart: () => {
          this.notebook.open(OUR_MEN, [JOSEPHS_LINE]);
          this._put(this._thapa, 0.9, 22.2, 2.5, 'write');
          this._put(player.mesh, -0.6, 22.9, 2.2);
        },
        onUpdate: (_t, lt) => this.notebook.writeOver([['Wounded, 13 June. Alive.', '']], lt, 1),
      },
    ], () => {
      this.phase = 'done';
      ctx.completeChapter(this.endingLine, this.historicalNote);
    });
  },

  /* ---------------------------------------------------------------- every frame */

  update(dt, ctx) {
    this._ctx = ctx;
    const { player, hud, combat, cutscene } = ctx;
    this.time += dt;
    this.air.update(dt);
    if (this._flag.visible) this._flag.userData.wave?.(this.time);
    this._posts.forEach((p, i) => { p.light.intensity = 2.6 * flicker(this.time, i * 7); });
    this.flare.update(dt);
    this.battle.shelling = this.storming ? null : SHELLING;
    this.battle.fights = this.storming && !this.quiet ? STORMING : [];
    this.battle.update(dt);
    this._posePeople(dt, cutscene.active, player);
    this.altitude.update(dt, { active: !cutscene.active });
    this.nvg.update(dt, { flareActive: this.flare.lit });
    if (cutscene.active) return;

    const clouds = ctx.physics.getActiveSmokeClouds?.() || [];
    const inSmoke = clouds.some((sc) => Math.hypot(sc.x - player.position.x, sc.z - player.position.z) < sc.radius + 8);
    hud.setSmokeConcealed(inSmoke);

    let prompt;
    if (this.phase === 'joseph') prompt = this._updateRescue(dt, ctx);
    else {
      this.stealth.flare = this.flare.lit && this.flare.t > this.grace;
      prompt = this.stealth.update(dt, combat.enemies, inSmoke);
      // A shot is heard by everybody
      if (player.muzzleTimer > 0 || combat.blackboard.squadAlerted) this._alarm();
      this._sendFlares(dt, player, hud);
      this._updateClimb(ctx);
      this._updateGuns(ctx);
      if (!prompt) prompt = this._updateCrates(ctx);
    }
    if (cutscene.active) return;
    hud.setPrompt(prompt);
  },

  /* Every half minute or so, whether or not they have noticed anything. The first is a lesson. */
  _sendFlares(dt, player, hud) {
    const { x, z } = player.position;
    const first = !this.flareSeen;
    if (first) {
      if (z > 93) return;
      this.flareSeen = true;
      hud.queueSubtitle(THAPA, 'Flare. Down, and lie still until it has burned out.', 3.6);
    } else {
      this.nextFlare -= dt;
      if (this.nextFlare > 0 || this.flare.burning) return;
    }
    this.grace = first ? 3 : 1.3; // Seconds to get down before it gives a moving man away
    this.nextFlare = this.allowEnemyFire ? between(15, 20) : between(22, 31);
    this.flare.burn(x + between(-6, 8), z - between(8, 16), this.allowEnemyFire ? 11 : 9);
  },

  _updateClimb(ctx) {
    const { player, hud, combat } = ctx;
    const { z } = player.position;
    const next = TALK[this.talked];
    if (next && z < next.z) {
      this.talked += 1;
      const said = !this.allowEnemyFire && (!next.about || combat.enemies.some((e) => e.id === next.about && e.alive));
      if (said) for (const [who, text, seconds] of next.lines) hud.queueSubtitle(who, text, seconds);
    }
    if (!this.platoonUp && z < 34) this._bringUpPlatoon();
    if (this.phase === 'climb' && z < 26) {
      this.phase = 'guns';
      if (!this.allowEnemyFire) hud.showToast('They watch the slope below them. Go round and come from behind. Close by, lying down does not hide you', 6);
      if (!this.allowEnemyFire) hud.queueSubtitle(THAPA, 'See that glow? A stove, behind their wall. They think nobody comes up here in the dark.', 4.8);
    }
  },

  /* Which guns are silent, and where to go next. */
  _updateGuns(ctx) {
    const { player, hud, combat, compass, checkpoints } = ctx;
    this._crews.forEach((crew, i) => {
      if (this.gunDown[i] || crew.some((e) => e.alive)) return;
      this.gunDown[i] = true;
      const down = this.gunDown.filter(Boolean).length;
      if (down === 3) return;
      hud.queueSubtitle(THAPA, down === 1 ? 'That is one gun. Take what they left, Arjun, and go on.' : 'Two. One more, and the Rajputana Rifles can go.', 3.8);
      if (down === 2) hud.queueSubtitle(RADIO, '[STATIC] The Rajputana Rifles are on their way up. They will be at your last gun before long.', 5);
      checkpoints.captureSnapshot(`cp-gun-${down}`, player, combat, this.getCheckpointData());
    });

    const next = this.gunDown.indexOf(false);
    if (next < 0) {
      this._playShelled(ctx);
      return;
    }
    const g = GUNS[next];
    compass.setObjective({ label: g.label, x: g.x, z: g.z });
    const down = this.gunDown.filter(Boolean).length;
    if (this.phase === 'climb') hud.setObjective('Climb without being heard. Under a flare, lie still', `LEDGE: ${Math.max(0, Math.round(player.position.z - 26))} m`);
    else hud.setObjective('Silence the three machine guns', `GUNS: ${down} OF 3 · ENEMY: ${combat.aliveCount()}`);
  },

  _updateCrates(ctx) {
    const { player, input, hud, audio } = ctx;
    const crate = this._crates.find((c) => !c.used && Math.hypot(player.position.x - c.x, player.position.z - c.z) < 3);
    for (const c of this._crates) if (!c.used) c.ring.scale.setScalar(1 + Math.sin(this.time * 4.5) * 0.1);
    if (!crate) return '';
    if (!input.consumeJustPressed('KeyE')) return crate.theirs ? '[E] Take their grenades and rounds' : '[E] Take ammunition. The Grenadiers left it here';
    crate.used = true;
    crate.ring.visible = false;
    audio.play('reload');
    if (crate.theirs) {
      // Their rifles and the SLR fire the same 7.62 mm round
      const slr = player.weapons.find((s) => s.def.id === 'slr');
      slr.reserve += 20;
      if (player.getActiveWeapon().id === 'slr') player.reserve = slr.reserve;
      player.grenades += 2;
      hud.showToast('+2 grenades, +20 rounds for the SLR [2]. Their rifles fire the same round', 3.6);
    } else {
      player.addAmmo(24);
      player.grenades += 1;
      player.smokeGrenades += 1;
      hud.showToast('+24 rounds, +1 grenade, +1 smoke', 2.4);
    }
    return '';
  },

  _updateRescue(dt, ctx) {
    const { player, hud, compass } = ctx;
    const prompt = this.carry.update(dt, this._H);
    if (this.phase !== 'joseph') return ''; // Brought in this frame
    if (this.carry.bandaging && !this.told) {
      this.told = true;
      hud.queueSubtitle(JOSEPH, 'Press first. Then tie it. In that order.', 3.2);
    }
    if (this.carry.carrying) {
      compass.setObjective({ label: 'BEHIND THE GUN', x: SHELTER.x, z: SHELTER.z });
      hud.setObjective('Carry Joseph behind the wall of the upper gun');
    } else {
      const { x, z } = this.carry.woundedPos;
      compass.setObjective({ label: 'JOSEPH', x, z });
      hud.setObjective(this.carry.bandaged ? 'Pick Joseph up' : 'Get to Joseph and dress the wound');
    }

    this.nextFlare -= dt;
    if (this.nextFlare <= 0) {
      this.nextFlare = 15;
      this.flare.burn(14, -42, 13);
    }
    this.nextBomb -= dt;
    if (this.nextBomb <= 0 && !player.dead) this._dropBomb(ctx);
    return prompt;
  },

  /* A mortar bomb near Arjun, never on Joseph or behind the gun. */
  _dropBomb(ctx) {
    const { x: px, z: pz } = ctx.player.position;
    const easy = ctx.difficulty === 'standard';
    this.nextBomb = between(3.2, 4.8) + (easy ? 1.6 : 0);
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = between(6.5, 13);
      const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
      const near = (p, d) => Math.hypot(x - p.x, z - p.z) < d;
      if (near(SHELTER, 8.5) || near(this.carry.carrying ? SHELTER : this.carry.woundedPos, 5.5)) continue;
      ctx.combat.spawnIncomingMortar(at(x, 0, z), easy ? 2.5 : 2.1, ctx.player);
      return;
    }
  },

  /* ---------------------------------------------------------------- checkpoints */

  getCheckpointData() {
    return {
      phase: this.phase,
      gunDown: [...this.gunDown],
      crates: this._crates.map((c) => c.used),
      talked: this.talked,
      platoonUp: this.platoonUp,
      flareSeen: this.flareSeen,
      stealth: this.stealth.getState(),
      nvg: this.nvg.getState(),
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    const { squad, combat } = this._ctx;
    this.phase = data.phase || 'climb';
    this.gunDown = [0, 1, 2].map((i) => !!data.gunDown?.[i]);
    this._crates.forEach((c, i) => { c.used = !!data.crates?.[i]; });
    this.talked = data.talked || 0;
    this.platoonUp = !!data.platoonUp;
    this.flareSeen = !!data.flareSeen;
    this.nextFlare = 12;
    this.flare.out();
    this.battle.clear();
    this.quiet = this.storming = this.endingTriggered = false;
    this._flag.visible = false;
    this.carry.complete();
    this.notebook.close();
    this.briefingMap.hideCutsceneOverlay();
    combat.clearMortars();
    this.stealth.reset();
    this.stealth.restoreState(data.stealth);
    this.stealth.setEnabled(this.phase === 'climb' || this.phase === 'guns');
    this.allowEnemyFire = this.stealth.compromised;
    squad.setStealthMode(!this.allowEnemyFire);
    this.nvg.setEnabled(true);
    this.nvg.restoreState(data.nvg);
    this.altitude.reset();
    if (this.phase === 'joseph') this._startRescue(this._ctx);
    else this._setStage();
  },

  dispose() {
    const { combat, squad, player } = this._ctx || {};
    if (combat && this._onEnemyShot !== undefined) combat.onEnemyShot = this._onEnemyShot;
    squad?.setStealthMode(false);
    if (player) player.mesh.userData.stance = null;
    for (const part of ['air', 'stealth', 'nvg', 'altitude', 'carry', 'briefingMap', 'notebook']) {
      this[part]?.dispose();
      this[part] = null;
    }
    this.quiet = this.endingTriggered = false;
    this._posts = [];
    this._crates = [];
    this._crews = [];
    this._platoon = [];
    this._people = [];
    this._file = [];
    for (const key of ['_ctx', '_H', 'flare', 'battle', '_cheetah', '_flag', '_kit', '_thapa', '_joseph', '_rao', '_imran', '_thapaAlly', '_josephAlly', '_onEnemyShot']) this[key] = null;
  },
};
