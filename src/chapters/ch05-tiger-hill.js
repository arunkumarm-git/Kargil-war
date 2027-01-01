/* Chapter 5: Tiger Hill (the night of 3 to 4 July 1999)
   18 Grenadiers attack tonight. Their commando platoon goes up the steep side in a snowstorm, and Lieutenant
   Rao's men put up a second rope beside theirs, because of the ropes they fixed on Point 5140.
   Phases: climb (first rope) → ledge (a machine gun our own guns have to silence) → rope (Naik Negi puts up
   the second) → edge (the post above it) → negi → peak → the flag, and a radio that nobody answers.
   - The cold (features/cold-meter.js): stoves warm Arjun, rocks keep the wind off him.
   - The snow comes in waves. While it is thick nobody can see further than a few steps (_updateSnow).
   - [Y]: Arjun points out a target, Imran passes it on, and our guns fire at it.
   The Grenadiers, the storm, the cliff and the hour are real. The squad, its rope and the three posts are not. */
import { THREE } from '../core/three-global.js';
import { say } from '../core/dom.js';
import { flicker } from '../core/flashes.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';
import { ColdMeterFeature } from '../features/cold-meter.js';
import { ArtillerySystem, aimedAt } from '../features/artillery.js';
import { RopeClimbFeature } from '../features/rope-climb.js';
import { SquadOrdersFeature } from '../features/squad-orders.js';
import { MedicKitFeature } from '../features/medic.js';
import { BriefingMap } from '../features/briefing-map.js';
import { NotebookCard } from '../features/notebook-card.js';
import { MachineGunNest } from '../features/strongpoint.js';
import { FarBattle } from '../features/far-battle.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const at = (x, y, z) => new THREE.Vector3(x, y, z);
const between = (a, b) => a + Math.random() * (b - a);

const ARJUN = 'Sepoy Arjun Singh';
const THAPA = 'Havildar Thapa';
const RAO = 'Lt. Sameer Rao';
const IMRAN = 'Imran';
const IMRAN_RADIO = 'Imran (Radio)';
const NEGI = 'Naik Negi';
const RAWAT = 'Sepoy Rawat';

const BOUNDS = { minX: -30, maxX: 30, minZ: -58, maxZ: 122 }; // Where the player can go
// z of the two ends of each rope: ours, and beyond the gully the Grenadiers'
const ROPES = [{ x: 0, bot: 71.4, top: 58.4 }, { x: -6, bot: 21.4, top: 9.4 }];
const THEIR_ROPES = [{ x: 24, bot: 71.4, top: 58.4 }, { x: 24, bot: 21.4, top: 9.4 }];

/* The three posts. yaw: where the gun looks; 0 is south, down the way the squad came. */
const LEDGE_GUN = { x: -22, z: 34, yaw: 1.12 }; // Along the ledge, at the top of the Grenadiers' first rope
const EDGE_GUN = { x: 10, z: -8, yaw: 0.62 }; // At the top of their second
const PEAK_GUN = { x: 0, z: -50, yaw: 0 };

const ROCKS = [
  [-8.6, 104, 2.3], // Imran's: the wind comes from the left
  [-3.6, 53.4, 2.3], [-0.3, 50, 2.1], [4.8, 46.2, 1.9], [-1.4, 41.6, 1.8], [-11.5, 45.5, 1.7], [5.2, 34.5, 1.6], [-4.5, 31.5, 1.5], // On the ledge
  [22, 51.5, 1.8], [27.5, 50.5, 1.7], // The Grenadiers' side of it
  [-3.4, 3.6, 1.5], [-12.5, 1.5, 1.7], [0.5, -4.2, 1.6], [-7, -9, 1.8], [17.5, -2.5, 1.6], [3.8, -15.5, 1.7], // Above the second rope
  [-13.5, -18, 1.9], [-20, -24, 2], [-9, -26.5, 1.8], [13, -24, 1.9], [-16.5, -34.5, 2], [-8.4, -37.5, 1.6], [10.5, -35, 1.8], [-13.6, -45.5, 1.8], [19, -42, 1.9], [3, -30, 1.4],
];
const FACE_ROCKS = [[-9, 66, 2.8], [8.5, 64.5, 2.5], [-15, 62.5, 3.2], [17, 63, 2.6], [33, 65, 3], [1.5, 15.5, 2.3], [-14.5, 15, 3], [-21, 12.5, 2.6], [31, 15, 2.8]]; // Only to be looked at

// Small stoves: Imran's, the one Thapa carries up to the ledge, and the enemy's in the post above it
const STOVES = [{ x: -5.6, z: 104.4, r: 3.4 }, { x: -0.5, z: 53.4, r: 3 }, { x: 0, z: 0, r: 4.2 }];

// Where the men wait: at the foot of the first rope, out of sight on the ledge, at the foot of the second, on top
const FOOT = [
  { negi: [0.2, 72.8], thapa: [1.7, 73.4], rao: [-1.8, 73.6], rawat: [2.9, 75] },
  { negi: [-6, 22.6], thapa: [-4.4, 23], rao: [-7.8, 23.4], rawat: [-5.6, 24.6] },
];
const AT_ROPE = 2.8; // Near enough to its foot to start. A man stops up to 0.7 m short of his spot, more if somebody stands there
const LEDGE = { negi: [-3.4, 56.9], thapa: [-1.9, 55.6], rao: [1.9, 54.6], rawat: [1.4, 52.4] };
const ROPE_HEAD = [-4.4, 6.6]; // Negi stays here until the last man is up
const NEGI_AT = { x: -1.5, z: 3.7 }; // In the lee of the rock beside the rope

const THEIR_LEDGE = [[24.4, 52.4], [25.8, 51.8], [29.8, 51]];
const THEIR_STOPS = [0.72, 0.5, 0.28]; // How far up the second rope they hang while the gun above is firing
const THEIR_TOP = [[16.4, -4.6], [19.4, -5.4], [14.6, -10.6]];
const THEIR_ADVANCE = [[14.2, -22], [11.4, -25.6], [16, -26.4]];
const THEIR_LAST = [[7, -44], [10, -46], [4.6, -45]];

const LIP = [-13, -1, 5.5]; // x of the men behind the edge above the ledge
const LIP_Z = [5, 8.5]; // Down behind it, and up to fire

// Seconds of clear air and of thick snow, in turn
const SNOW = { ledge: [15, 5], rope: [15, 5], edge: [10, 6], negi: [12, 5], peak: [9, 7] };
// How far the storm has turned into night
const LIGHT = { climb: 0.6, ledge: 0.7, rope: 0.7, edge: 0.66, negi: 0.6, peak: 0.52 };

const GUNS = [at(-62, 6, 141), at(12, 6, 146), at(74, 6, 139)]; // Three of the 120 behind us
const SUMMIT = { x: [-22, 22], z: [-52, -18] };
// 8 Sikh on the western ridge
const WEST = [
  { from: { x: [-124, -98], z: [-34, 0] }, to: { x: [-112, -88], z: [28, 52] }, theirs: true },
  { from: { x: [-112, -88], z: [28, 52] }, to: { x: [-124, -98], z: [-34, 0] }, theirs: false },
];

const PASSED_ON = [
  '[STATIC] I have it, Arjun. Three rounds on the way. Heads down.',
  '[STATIC] Passed on. They have fired. Wait for it.',
  '[STATIC] Three more on the way. Count to three.',
];

/* How far up a rock face of `wide` metres, whose foot is at z `foot`, this is: 0 to 1. */
const face = (z, foot, wide) => {
  const u = clamp((foot - z) / wide, 0, 1);
  return u * (0.75 + 0.25 * u);
};

function createTigerHeightFn() {
  return (x, z) => {
    // The foot, a ledge halfway, and the top
    let h = 2.6 + face(z, 70, 10) * 17 + face(z, 20, 9) * 15.8;
    h += 3.4 * (1 - smoothstep(Math.hypot(x - LEDGE_GUN.x, z - LEDGE_GUN.z), 5.5, 10)); // A step for the first gun
    h -= 7 * Math.exp(-(((x - 13) / 2.8) ** 2)) * smoothstep(z, 3, 14) * (1 - smoothstep(z, 58, 68)); // The gully between the two lines
    h += smoothstep(-z, -6, 4) * (4.4 * smoothstep(-z, 4, 46) - 16 * smoothstep(Math.abs(x), 25, 52)); // The ridge climbs to the peak
    // Uneven, except along the ropes and round the posts
    const lane = (r) => smoothstep(Math.max(Math.abs(x - r.x) - 4.5, r.top - 6 - z, z - r.bot - 10), 0, 5);
    const round = (p) => smoothstep(Math.hypot(x - p.x, z - p.z), 8, 14);
    h += Math.sin(x * 0.1 + z * 0.08) * 0.8 * Math.min(...[...ROPES, ...THEIR_ROPES].map(lane), ...[LEDGE_GUN, EDGE_GUN, PEAK_GUN].map(round));
    h += smoothstep(Math.abs(x), 36, 72) * (5 * Math.sin(x * 0.07 + 1) + 4 * Math.sin(z * 0.06));
    if (z < -60) h -= (-60 - z) * 0.9;
    if (z > 126) h -= (z - 126) * 0.8;
    return h;
  };
}

const CH5_MAP_SVG = `
  <defs>
    <pattern id="bmap-grid5" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(160,195,220,0.16)" stroke-width="0.9"/>
    </pattern>
    <marker id="bmap-arr5" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#ffba5a"/>
    </marker>
    <marker id="bmap-arr5b" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#7fa8d8"/>
    </marker>
  </defs>
  <rect width="680" height="390" fill="#1e2a36"/>
  <rect width="680" height="390" fill="url(#bmap-grid5)"/>
  <g fill="none" stroke="rgba(180,210,235,0.32)" stroke-width="1.2">
    <ellipse cx="350" cy="112" rx="46" ry="30"/>
    <ellipse cx="338" cy="126" rx="104" ry="62"/>
    <path d="M 40 214 Q 150 176, 232 186 Q 330 212, 438 200 Q 540 190, 640 214"/>
    <path d="M 40 286 Q 190 254, 340 266 Q 500 278, 640 262"/>
  </g>
  <!-- The steep side -->
  <g stroke="rgba(220,235,250,0.55)" stroke-width="1.3">
    <path d="M 400 172 L 470 162 M 408 180 L 472 171 M 414 236 L 492 226 M 418 245 L 494 235"/>
  </g>
  <path d="M 332 116 L 350 94 L 368 116 Z" fill="#ff744d"/>
  <text x="350" y="82" text-anchor="middle" font-family="monospace" font-size="12" fill="#ffe2d8" font-weight="bold">TIGER HILL</text>
  <!-- The others -->
  <g fill="none" stroke="#7fa8d8" stroke-width="2.8">
    <path d="M 250 340 C 262 280, 296 214, 338 134" marker-end="url(#bmap-arr5b)"/>
    <path d="M 84 262 C 110 214, 150 168, 206 146" marker-end="url(#bmap-arr5b)"/>
    <path d="M 500 330 L 484 232 L 462 164 L 376 122" marker-end="url(#bmap-arr5b)"/>
  </g>
  <text x="196" y="358" font-family="monospace" font-size="10" fill="#b9d2f0" font-weight="bold">18 GRENADIERS</text>
  <text x="50" y="282" font-family="monospace" font-size="10" fill="#b9d2f0" font-weight="bold">8 SIKH</text>
  <text x="508" y="322" font-family="monospace" font-size="10" fill="#b9d2f0" font-weight="bold">THEIR COMMANDOS</text>
  <!-- Ours, beside them -->
  <path d="M 440 334 L 432 238 L 424 172 L 362 128" fill="none" stroke="#ffba5a" stroke-width="2.8" stroke-dasharray="7 5" marker-end="url(#bmap-arr5)"/>
  <rect x="394" y="334" width="92" height="20" rx="3" fill="#323d4f" stroke="#a8c4e8"/>
  <text x="440" y="348" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#eaf2ff" font-weight="bold">OUR ROPE</text>
  <!-- Our guns -->
  <g fill="#a8c4e8"><circle cx="610" cy="360" r="4"/><circle cx="626" cy="354" r="4"/><circle cx="642" cy="360" r="4"/></g>
  <text x="626" y="378" text-anchor="middle" font-family="monospace" font-size="10" fill="#b9d2f0">GUNS</text>
`;

export default {
  id: 'ch05-tiger-hill',
  label: 'CH 5',
  title: 'Tiger Hill',
  date: '3–4 July 1999',
  atmosphere: 'storm',
  fogDensityOverride: 0.0105,
  windLevel: 0.125,
  windFreq: 520,
  allowEnemyFire: true,
  endingLine: 'Tiger Hill was taken on the morning of 4 July. On the way down, nobody answered the radio.',
  historicalNote:
    'What really happened: on the evening of 3 July 1999 about 120 guns opened fire on Tiger Hill, and 18 Grenadiers attacked it in bad weather while 8 Sikh kept the enemy busy on its western side. The commando platoon of the Grenadiers climbed a cliff that the defenders had left almost unguarded. Grenadier Yogendra Singh Yadav, 19 years old, went up first to fix the rope. He was hit again and again, still reached the first bunker, and lived to receive the Param Vir Chakra. The top was reached on the morning of 4 July and the whole hill was held by 8 July. On the other side Captain Karnal Sher Khan fought so bravely that an Indian brigadier praised him in a note sent back with his body, and Pakistan gave him its highest award. Invented for the game: the squad, the second rope, the three posts and Naik Negi.',

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, featureHud, input, audio, decals } = ctx;
    this._ctx = ctx;

    const segs = quality === 'low' ? 112 : quality === 'high' ? 180 : 148;
    const land = KargilGraphics.terrain(300, 62, segs, {
      snowLine: 11.5,
      erosionSteps: quality === 'low' ? 6 : 12,
      heightFn: createTigerHeightFn(),
      usePbr: quality !== 'low',
      crags: { ...BOUNDS },
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._H = H;

    // The moon is behind the clouds. The night and the morning are blended in (_turnLight, _dawn)
    atmosphere.apply('storm', { heightAt: H, quality, fogDensityOverride: this.fogDensityOverride, fogBaseY: 6, moonless: true });
    const rocky = quality !== 'low';
    const rockMat = KargilGraphics.rockMaterial(11.5, rocky);
    const clear = [...ROPES, ...THEIR_ROPES].map(({ x, bot, top }) => ({ x, z: (bot + top) / 2, r: 9 }));
    clear.push(...[LEDGE_GUN, EDGE_GUN, PEAK_GUN].map(({ x, z }) => ({ x, z, r: 7 })));
    world.add(KargilGraphics.horizonPeaks(360, 185));
    world.add(KargilGraphics.screeRocks(H, rocky ? 280 : 120, 190, (x, z) => clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)));
    world.add(KargilGraphics.crags(H, { inner: BOUNDS, area: 300, n: rocky ? 44 : 14, mat: rockMat }));

    const obstacles = [];
    for (const [x, z, r] of ROCKS) {
      const mesh = placeOnTerrain(KargilGraphics.boulder(r, rockMat), H, x, z, z * 0.15, r * 0.25);
      world.add(mesh);
      obstacles.push({ x, z, r: r * 0.85, h: r * 1.15, y: H(x, z), blocksLOS: true, material: 'rock', mesh });
    }
    for (const [x, z, r] of FACE_ROCKS) world.add(placeOnTerrain(KargilGraphics.boulder(r, rockMat), H, x, z, x * 0.3, r * 0.4));

    const post = (id, { x, z, yaw }) => {
      const nest = new MachineGunNest({ world, heightAt: H, id, x, z, yaw });
      obstacles.push(...nest.colliders());
      nest.ring.visible = false;
      return nest;
    };
    this._ledgeGun = post('ledge', LEDGE_GUN);
    this._edgeGun = post('edge', EDGE_GUN);
    this._peakGun = post('peak', PEAK_GUN);
    this._posts = [this._ledgeGun, this._edgeGun, this._peakGun];

    const behind = this._edgeGun.at(-0.95, -0.9);
    this._stoves = STOVES.map(({ x, z, r }, i) => this._makeStove(world, H, i === 2 ? behind.x : x, i === 2 ? behind.z : z, r));

    this._flag = placeOnTerrain(createAsset('flag'), H, 4.8, -53.6, 0);
    this._flag.visible = false;
    world.add(this._flag);
    if (rocky) world.add(KargilGraphics.snowDrifts(H, obstacles, { minY: 1, bounds: BOUNDS }));

    player.configureWorld({ heightAt: H, obstacles, bounds: BOUNDS, maxHealth: 100, magSize: 20, reserve: 100, grenades: 4 });
    player.reset({ x: -2.7, z: 105.4, yaw: 0 });
    player.smokeGrenades = 3;

    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    squad.configure({ heightAt: H, obstacles, coverNodes });
    const ally = (id, role, side, back) => {
      const [x, z] = FOOT[0][id];
      return squad.spawnAlly({ id, role, x, z, followOffset: { x: side, z: back }, covering: role === 'sepoy' });
    };
    this._team = { thapa: ally('thapa', 'thapa', 2.2, 2.6), rao: ally('rao', 'rao', -2.2, 3.2), negi: ally('negi', 'sepoy', -2.4, 3.4), rawat: ally('rawat', 'sepoy', 0.4, 5) };
    // Three men of 18 Grenadiers: { ally, rope, share, stop, wait, spot }
    this._theirs = THEIR_LEDGE.map((_, i) => ({
      ally: squad.spawnAlly({ id: `gren-${i + 1}`, role: 'sepoy', x: 22.6 + i * 1.5, z: 73 + i, covering: true }),
      rope: null, share: 0, stop: 0, wait: 0, spot: null,
    }));
    this._imran = createSoldier('imran', 'insas');
    world.add(this._imran);

    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => {
        combat.applyExplosionDamage(pos, radius, dmg, player);
        this._hitPosts(pos, 4.5);
      },
    });
    combat.configure({ heightAt: H, obstacles, coverNodes, reinforcementSpawns: [{ x: 4, z: -57 }], maxReinforcementWaves: 1 });
    combat.setDifficulty(ctx.difficulty || 'kargil');
    // The enemy keeps to his own level: no running down the cliff to a rock on the ledge
    this._cover = { ledge: combat.coverNodes.filter((n) => n.z > 20), top: combat.coverNodes.filter((n) => n.z < 8) };

    this._ledgeGun.spawnCrew(combat);
    const beside = this._ledgeGun.at(-3.4, 0.2);
    combat.spawnEnemy({ id: 'ledge-1', role: 'rifleman', x: beside.x, z: beside.z, ry: LEDGE_GUN.yaw, range: 85 });

    this.ropes = new RopeClimbFeature(world, player, input, hud, audio);
    const rope = (id, { x, bot, top }, options) => this.ropes.addRope({ id, bot: at(x, H(x, bot), bot), top: at(x, H(x, top), top), ...options });
    this._ropes = [
      rope('ours-1', ROPES[0], { onReached: () => this._onLedge() }),
      rope('ours-2', ROPES[1], { onReached: () => this._onTop() }),
    ];
    this._theirRopes = THEIR_ROPES.map((r, i) => rope(`theirs-${i + 1}`, r, { ready: false }));

    this.cold = new ColdMeterFeature(featureHud, player, hud, audio);
    this.cold.configure({ heatSources: this._stoves, shelters: obstacles });
    this.artillery = new ArtillerySystem(featureHud, world, player, audio, decals);
    this.artillery.configure({
      heightAt: H,
      barriers: obstacles,
      onImpact: (pos, radius) => {
        combat.applyExplosionDamage(pos, radius + 3.5, 145, player);
        this._hitPosts(pos, 6);
      },
    });
    this.gunsPill = document.createElement('div');
    this.gunsPill.id = 'arty-call-hud';
    featureHud.appendChild(this.gunsPill);

    this.battle = new FarBattle(combat, audio, H);
    this.orders = new SquadOrdersFeature(featureHud, world, squad, input, hud, audio);
    this.medic = new MedicKitFeature(featureHud, player, input, hud, audio, { charges: 3 });
    this.briefingMap = new BriefingMap(featureHud, input, audio);
    this.notebook = new NotebookCard(featureHud, audio);

    this.phase = 'intro'; // intro | climb | ledge | rope | edge | negi | peak | ending | done
    this.up = 0; // Ropes behind Arjun
    this.time = 0;
    this.light = 0;
    this.shownLight = -1;
    this.calls = 4; // How often he may still call the guns
    this.reload = 0; // Seconds until they can fire again
    this.white = 0; // How thick the snow is
    this.thick = false;
    this.snowLeft = 8;
    this.told = new Set(); // Things that are only said once
    this.built = 0; // How much of the second rope Negi has put up
    this.lull = 0;
    this.nextBurst = 3;
    this.nextBomb = 0;
    this.endingTriggered = false;
    this.struck = null; // Where a shell has hit, once it has
    this.puff = 0;
    this._lip = [];
    this._setStage();

    checkpoints.add({ id: 'cp-tiger-base', label: 'Foot of Tiger Hill', x: -2.7, z: 105.4, heightAt: H, isStart: true });
    checkpoints.captureSnapshot('cp-tiger-base', player, combat, { ...this.getCheckpointData(), phase: 'climb' });

    hud.setChapterMeta('CH 5 · TIGER HILL', 'Above Dras, the night of 3 July 1999', '');
    compass.setObjective({ label: 'ROPE', x: ROPES[0].x, z: ROPES[0].bot });
    this._playIntro(ctx);
  },

  _makeStove(world, H, x, z, r) {
    const y = H(x, z);
    const mesh = placeOnTerrain(createAsset('stove'), H, x, z, x);
    const light = new THREE.PointLight(0xff9238, 0, 13);
    light.position.set(x, y + 0.7, z);
    const ring = new THREE.Mesh(
      KargilGraphics.markerGeometry(r).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0xff9e44, transparent: true, opacity: 0.16, depthWrite: false })
    );
    KargilGraphics.drapeMarker(ring, x, z, H, 0.1);
    world.add(mesh, light, ring);
    return { x, z, r, mesh, light, ring, lit: false };
  },

  _lightStove(i, lit) {
    const s = this._stoves[i];
    s.lit = s.mesh.visible = s.ring.visible = lit;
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

  /* spot: [x, z] */
  _hold(ally, spot) {
    const [x, z] = spot;
    const to = ally.holdTarget;
    if (ally.active && ally.mode === 'hold' && to?.x === x && to.z === z) return; // Asked every frame: he keeps his way round the rocks
    Object.assign(ally, { active: true, mode: 'hold', holdTarget: { x, z }, route: null });
  },

  _follow(ally) {
    Object.assign(ally, { active: true, mode: 'follow', route: null, catchingUp: false });
  },

  _stand(ally, spot) {
    this._put(ally.mesh, spot[0], spot[1], Math.PI, 'crouch');
    ally.mesh.userData.stance = null;
    ally.route = null;
    this._hold(ally, spot);
  },

  /* Everybody in the place he has in this phase. */
  _setStage() {
    const { player, combat } = this._ctx;
    const { thapa, rao, negi, rawat } = this._team;
    const { x: px, z: pz } = player.position;
    const { phase, up } = this;
    const [first, second] = this._ropes;
    const after = (...phases) => phases.includes(phase);
    const behind = (ally) => {
      this._stand(ally, [px + ally.followOffset.x, pz + ally.followOffset.z]);
      this._follow(ally);
    };
    this.ropes.restore(up);
    this.ropes.build(second, up > 1 ? 1 : 0);
    this.built = up > 1 ? 1 : 0;
    this.orders.setEnabled(after('edge', 'peak'));
    this.cold.setEnabled(!after('intro', 'ending', 'done'));
    combat.coverNodes = up > 1 ? this._cover.top : this._cover.ledge;
    this._flag.visible = false;
    this._put(this._imran, -6.3, 106.2, 2.8, 'radio');
    this._lightStove(0, true);
    this._lightStove(1, after('rope', 'edge', 'negi', 'peak'));
    this._lightStove(2, true);

    if (up === 0) {
      for (const [id, spot] of Object.entries(FOOT[0])) this._stand(this._team[id], spot);
      if (phase === 'climb') this.ropes.sendUp(first, [negi], () => this._hold(negi, LEDGE.negi));
    } else if (phase === 'ledge') {
      this._stand(negi, LEDGE.negi);
      for (const a of [thapa, rao, rawat]) this._stand(a, FOOT[0][a.id]);
      this._comeUp();
    } else if (phase === 'rope') {
      for (const [id, spot] of Object.entries(LEDGE)) this._stand(this._team[id], spot);
    } else if (phase === 'edge') {
      this._stand(negi, ROPE_HEAD);
      for (const a of [thapa, rao, rawat]) this._stand(a, FOOT[1][a.id]);
      this._comeOver();
    } else if (up > 1) {
      negi.active = false;
      this._put(negi.mesh, NEGI_AT.x, NEGI_AT.z, Math.PI / 2, 'wounded');
      if (phase === 'peak') negi.mesh.userData.stance = null; // He does not move any more
      this._stand(rawat, phase === 'peak' ? [-2.6, 6.2] : [-2.8, 6.4]);
      if (phase === 'peak') [thapa, rao].forEach(behind);
      else {
        this._stand(thapa, [0.7, 2.4]);
        this._stand(rao, [2.2, 4.6]);
      }
    }
    if (after('edge', 'peak')) {
      this.orders.setMen(['thapa', 'rao'], 'THAPA AND RAO');
      this.orders.setFlankTarget(phase === 'edge' ? at(-2, 0, -17) : at(-15, 0, -52));
    }

    this._theirs.forEach((man, i) => {
      man.rope = man.spot = null;
      if (up === 0) {
        this._stand(man.ally, [22.6 + i * 1.5, 73 + i]);
        this._sendTheirs(man, this._theirRopes[0], 1, THEIR_LEDGE[i], 1.5 + i * 4.5);
      } else if (after('ledge', 'rope')) this._stand(man.ally, THEIR_LEDGE[i]);
      else if (phase === 'edge') {
        this._sendTheirs(man, this._theirRopes[1], THEIR_STOPS[i], THEIR_TOP[i]);
        man.share = THEIR_STOPS[i];
      } else this._stand(man.ally, (phase === 'peak' ? THEIR_ADVANCE : THEIR_TOP)[i]);
    });
  },

  /* Thapa, Rao and Rawat come up the first rope behind Arjun. Thapa has the stove. */
  _comeUp() {
    const { thapa, rao, rawat } = this._team;
    this.ropes.sendUp(this._ropes[0], [thapa, rao, rawat], (ally) => {
      this._hold(ally, LEDGE[ally.id]);
      if (ally === thapa) this._lightStove(1, true);
      if (ally === rao && this.phase === 'ledge' && this._ledgeGun.alive) this._say('point', RAO, 'We cannot rush that. Arjun, you have pointed out bunkers before. Do it again.', 4.4);
    }, 0.3);
  },

  /* The same on the second. Rawat waits below with the ammunition until the gun is silent. */
  _comeOver() {
    const { thapa, rao } = this._team;
    this.ropes.sendUp(this._ropes[1], [thapa, rao], (ally) => {
      this._follow(ally);
      if (ally === thapa && this.phase === 'edge') this._say('side', THAPA, 'Take that gun from the side. The Grenadiers are hanging on the rope under it.', 4.2);
    }, 0.3);
  },

  /* A Grenadier goes to the foot of a rope and up as far as `stop`; at the top he goes to `spot`. */
  _sendTheirs(man, rope, stop, spot, wait = 0) {
    Object.assign(man, { rope, stop, spot, wait, share: 0 });
  },

  _moveTheirs(dt) {
    for (const man of this._theirs) {
      const { ally, rope } = man;
      if (!rope) continue;
      man.wait -= dt;
      if (man.wait > 0) continue;
      const { x, z } = ally.mesh.position;
      if (man.share === 0 && Math.hypot(x - rope.bot.x, z - rope.bot.z) > AT_ROPE) {
        this._hold(ally, [rope.bot.x, rope.bot.z + 0.7]);
        continue;
      }
      ally.active = false;
      man.share = Math.min(man.stop, man.share + (1.9 * dt) / rope.length);
      this.ropes.poseOn(rope, ally.mesh, man.share, dt);
      if (man.share < 1) continue;
      man.rope = null;
      this._hold(ally, man.spot);
    }
  },

  _posePeople(dt, inScene, player) {
    const men = [this._imran, this._team.negi.mesh];
    if (inScene) men.push(player.mesh, this._team.thapa.mesh, this._team.rao.mesh, this._team.rawat.mesh, ...this._theirs.map((m) => m.ally.mesh));
    for (const m of men) if (m.visible && m.userData.stance) m.userData.setPose(m.userData.stance, this.time, dt);
  },

  _playScene(ctx, shots, onComplete) {
    ctx.cutscene.play(shots, {
      onComplete: () => {
        for (const m of [ctx.player.mesh, ...[...Object.values(this._team), ...this._theirs.map((t) => t.ally)].map((a) => a.mesh)]) m.userData.stance = null;
        this.notebook.close();
        this.briefingMap.hideCutsceneOverlay();
        onComplete();
      },
    });
  },

  /* The faces can only be climbed on the ropes, and nobody runs on past the fight. */
  _fence(player) {
    let { minZ, maxZ, maxX } = BOUNDS;
    if (this.up === 0) minZ = 70.8;
    else if (this.up === 1) [minZ, maxZ, maxX] = [20.6, 57.6, 8];
    else [minZ, maxZ] = [this.phase === 'peak' ? BOUNDS.minZ : -24, 8.6];
    player.bounds = this.ropes.isClimbing() ? BOUNDS : { ...BOUNDS, minZ, maxZ, maxX };
  },

  _say(key, speaker, text, seconds) {
    if (this.told.has(key)) return;
    this.told.add(key);
    this._ctx.hud.queueSubtitle(speaker, text, seconds);
  },

  /* How many of the enemies whose name begins like this are alive. */
  _alive(prefix) {
    return this._ctx.combat.enemies.filter((e) => e.alive && e.id.startsWith(prefix)).length;
  },

  /* ---------------------------------------------------------------- night, snow and the bigger fight */

  /* 0 is the storm by day, 1 the middle of the night. */
  _turnLight(share) {
    this.light = share;
    if (Math.abs(share - this.shownLight) < 0.004) return;
    this.shownLight = share;
    this._ctx.atmosphere.blendTo('night', share);
  },

  /* Morning, while the clouds open. */
  _dawn(share) {
    const { atmosphere } = this._ctx;
    this.shownLight = -1;
    atmosphere.blendTo('firstLight', share);
    if (atmosphere.clouds) atmosphere.clouds.material.uniforms.uOpacity.value = 1 - 0.65 * share;
  },

  /* The snow comes in waves. While it is thick nobody sees further than a few steps, so then he can move. */
  _updateSnow(dt, inScene) {
    const { combat, atmosphere } = this._ctx;
    const waves = !inScene && SNOW[this.phase];
    this.snowLeft -= dt;
    if (!waves) this.thick = false;
    else if (this.snowLeft <= 0) {
      this.thick = !this.thick;
      this.snowLeft = waves[this.thick ? 1 : 0] * between(0.85, 1.15);
    }
    this.white += clamp((this.thick ? 1 : 0) - this.white, -dt / 2, dt / 2);
    atmosphere.setWhiteout(this.white * 0.9);
    combat.sight = lerp(95, 12, smoothstep(this.white, 0.2, 0.9));
  },

  /* A gun that has nobody of the squad to shoot at keeps firing at the Grenadiers. */
  _fireAtTheirs(nest, x, z) {
    const { combat } = this._ctx;
    const dx = x - nest.pos.x, dz = z - nest.pos.z;
    const off = Math.atan2(dx, dz) - nest.yaw;
    const muzzle = nest.at(Math.sin(off) * 1.4, 1.75, 1.34);
    const aim = at(x, this._H(x, z) + 0.8, z);
    combat.particles.muzzle(muzzle, aim.clone().sub(muzzle).normalize(), 1.8);
    this.battle.burst(muzzle, aim, true);
  },

  _updateBattle(dt) {
    const { phase, up } = this;
    const on = !this.endingTriggered;
    this.battle.fights = on && phase !== 'intro' ? WEST : [];
    this.battle.shelling = on && up < 2 ? { guns: GUNS, on: SUMMIT } : null; // They stop when our own men are up there
    this.battle.update(dt);
    if (!on || this._ctx.cutscene.active) return;

    this.nextBurst -= dt;
    if (this.nextBurst > 0) return;
    this.nextBurst = between(1.5, 3.2);
    const busy = (nest) => nest.alive && nest.manned && nest.left === 0; // left: rounds it is firing at Arjun
    if (up < 2 && busy(this._ledgeGun) && this._theirs[0].ally.mesh.position.y > 14) this._fireAtTheirs(this._ledgeGun, between(21, 28), between(49, 56));
    else if (phase === 'edge' && busy(this._edgeGun)) this._fireAtTheirs(this._edgeGun, between(22.6, 25.4), between(9, 12));
    else if (phase === 'peak' && busy(this._peakGun)) this._fireAtTheirs(this._peakGun, between(9, 17), between(-26, -20));
  },

  /* ---------------------------------------------------------------- our guns */

  _callGuns(ctx) {
    const { camera, audio, hud, player } = ctx;
    if (this.up > 1) {
      hud.showToast('The guns are silent. Our own men are on the top now', 2.4);
      return;
    }
    if (this.phase !== 'ledge' && this.phase !== 'rope') {
      hud.showToast('From here you cannot see a target', 2);
      return;
    }
    if (this.calls <= 0 || this.reload > 0) return;
    const spot = aimedAt(camera, this._H, this._posts);
    if (!spot) {
      hud.showToast('Aim at a target first', 2);
      return;
    }
    const ours = [player.position, ...Object.values(this._team).map((a) => a.mesh.position), ...this._theirs.map((m) => m.ally.mesh.position)];
    if (ours.some((p) => p.y > 14 && Math.hypot(p.x - spot.x, p.z - spot.z) < 16.5)) {
      audio.play('radioCall');
      hud.queueSubtitle(IMRAN_RADIO, '[STATIC] That is too close to you, Arjun. Find me another one.', 3);
      return;
    }
    const line = PASSED_ON[(4 - this.calls) % PASSED_ON.length];
    this.calls -= 1;
    this.reload = 13;
    audio.play('artyCall');
    hud.queueSubtitle(IMRAN_RADIO, line, 3.2);
    this.artillery.spawnBracket({ centerX: spot.x, centerZ: spot.z, count: 3, spacing: 7, dirX: 1, dirZ: 0, stagger: 0.7, fuse: 3, radius: 9, damage: 14 });
  },

  _showCalls() {
    const usable = this.phase === 'ledge' || this.phase === 'rope';
    this.gunsPill.style.display = usable ? '' : 'none';
    if (!usable) return;
    say(this.gunsPill, this.calls <= 0 ? 'Our guns: no more calls' : this.reload > 0 ? `Our guns: ${Math.ceil(this.reload)} s` : `Our guns [Y] ${this.calls}`);
  },

  /* Something went off here. */
  _hitPosts(pos, reach) {
    for (const nest of this._posts) if (nest.alive && nest.pos.distanceTo(pos) < reach) this._silence(nest, true);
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
    const { hud, player, audio } = ctx;
    const y = this._H(-4, 104.4);
    const { thapa, rao, negi, rawat } = this._team;
    this._put(player.mesh, -2.7, 105.4, -1.9, 'crouch');
    this._put(thapa.mesh, -4.1, 106.4, -2.5, 'crouch');
    this._put(rao.mesh, -3.2, 103.4, -1.2);
    this._put(negi.mesh, -5, 102.2, -0.2, 'crouch');
    this._put(rawat.mesh, -6.9, 102.6, 0.63, 'crouch');
    this._turnLight(0.42);

    this._playScene(ctx, [
      {
        duration: 8.0,
        fov: 50,
        fromPos: at(4.6, y + 1.5, 112),
        toPos: at(3.4, y + 1.7, 110.6),
        fromLook: at(-1.5, y + 6, 84),
        toLook: at(-0.5, y + 12, 72),
        speaker: RAO,
        text: 'A frontal assault on Tiger Hill would cost half the company. We take the sheer side in this storm.',
      },
      {
        duration: 9.4,
        fov: 44,
        fromPos: at(1.4, y + 1.7, 107.6),
        toPos: at(1.0, y + 1.6, 107.2),
        fromLook: at(-2.4, y + 1.1, 102.6),
        toLook: at(-2.4, y + 1.1, 102.6),
        speaker: RAO,
        text: '18 Grenadiers go for the top tonight, and 8 Sikh keep the western ridge busy. Their commandos climb this cliff in the dark. We put up a second rope beside theirs.',
        onStart: () => {
          this._put(rao.mesh, -3.2, 103.4, 0.5, 'point');
          this.briefingMap.showCutsceneOverlay({
            kicker: 'TIGER HILL · NIGHT OF 3 JULY 1999',
            title: 'THE STEEP SIDE',
            svgInner: CH5_MAP_SVG,
            steps: [
              'Two ropes up the cliff, beside the Grenadiers’ own.',
              'The cold is an enemy too. Warm your hands at a stove, or keep behind a rock.',
              'Point out targets. Imran passes them on to our guns.',
            ],
          });
        },
      },
      {
        duration: 6.0,
        fov: 36,
        fromPos: at(-1.2, y + 1.55, 105.9),
        toPos: at(-1.4, y + 1.5, 105.6),
        fromLook: at(-3.2, y + 1.4, 103.4),
        toLook: at(-3.2, y + 1.4, 103.4),
        speaker: RAO,
        text: 'And do not look at my leg, all of you. The bullet only went through the flesh. It holds.',
        onStart: () => {
          this.briefingMap.hideCutsceneOverlay();
          this._put(rao.mesh, -3.2, 103.4, 0.7);
        },
      },
      {
        duration: 7.4,
        fov: 36,
        fromPos: at(-3.9, y + 1.15, 104.9),
        toPos: at(-4.1, y + 1.1, 104.6),
        fromLook: at(-5, y + 1.05, 102.2),
        toLook: at(-5, y + 1.05, 102.2),
        speaker: NEGI,
        text: 'At home in Garhwal we cut grass on cliffs like this one. My mother still does, and she never had a rope.',
        onStart: () => {
          this.briefingMap.hideCutsceneOverlay();
          this._put(negi.mesh, -5, 102.2, 0.35, 'crouch');
          this._put(rao.mesh, -1.4, 101.6, Math.PI);
        },
      },
      {
        duration: 9.0,
        fov: 38,
        fromPos: at(-4.3, y + 1.2, 103.8),
        toPos: at(-4.5, y + 1.15, 104.0),
        fromLook: at(-6.1, y + 0.95, 106.1),
        toLook: at(-6.1, y + 0.95, 106.1),
        speaker: IMRAN,
        text: 'Your small set does not reach the guns. It reaches me, and I reach them. And ustad, if I can see our flag from here in the morning, you owe me ten rupees.',
      },
      {
        duration: 7.0,
        fov: 36,
        fromPos: at(-5.4, y + 1.2, 104.2),
        toPos: at(-5.3, y + 1.15, 104.4),
        fromLook: at(-4.1, y + 0.98, 106.4),
        toLook: at(-4.1, y + 0.98, 106.4),
        speaker: THAPA,
        text: 'In this weather you will not see your own hand. Ask somebody to sit with you. Never be alone up here.',
      },
      {
        duration: 5.0,
        fov: 34,
        fromPos: at(-4.6, y + 1.1, 104.2),
        toPos: at(-4.8, y + 1.05, 104.4),
        fromLook: at(-6.2, y + 0.95, 106.2),
        toLook: at(-6.2, y + 0.95, 106.2),
        speaker: IMRAN,
        text: 'I am not alone, ustad. I have all of you in my ear.',
      },
      {
        duration: 5.4,
        fov: 36,
        fromPos: at(-5.0, y + 1.15, 104.0),
        toPos: at(-4.8, y + 1.1, 104.2),
        fromLook: at(-2.7, y + 0.95, 105.4),
        toLook: at(-2.7, y + 0.95, 105.4),
        speaker: ARJUN,
        text: 'It is July, ustad. Eighteen days to the wedding.',
      },
      {
        duration: 7.6,
        fov: 38,
        fromPos: at(-2.0, y + 1.25, 103.2),
        toPos: at(-2.2, y + 1.2, 103.5),
        fromLook: at(-3.7, y + 0.95, 106.0),
        toLook: at(-3.7, y + 0.95, 106.0),
        speaker: THAPA,
        text: 'I can count. A bus leaves Dras on the eighteenth, and you will be on it. Now warm your hands. The cold takes them first.',
        onStart: () => {
          this._put(thapa.mesh, -4.1, 106.4, 2.2, 'crouch');
          this._put(player.mesh, -2.7, 105.4, -1.5, 'crouch');
        },
      },
    ], () => {
      this.phase = 'climb';
      this._turnLight(LIGHT.climb);
      this._setStage();
      audio.play('radioCall');
      hud.queueSubtitle(IMRAN_RADIO, '[STATIC] Radio check, Arjun. I am putting the tea on. It will be ready when you come down.', 4.8);
      ctx.input.requestPointerLock();
    });
  },

  /* Up the first rope. A machine gun at the end of the ledge holds the Grenadiers down. */
  _onLedge() {
    const { player, combat, checkpoints, hud, audio } = this._ctx;
    this.up = 1;
    this.phase = 'ledge';
    this._comeUp();
    checkpoints.captureSnapshot('cp-tiger-ledge', player, combat, this.getCheckpointData());
    this._say('gun', NEGI, 'Stay behind the rock, Arjun. There is a machine gun at the end of the ledge, and it has the Grenadiers pinned.', 5);
    audio.play('radioCall');
    this._say('where', IMRAN_RADIO, '[STATIC] I can hear a machine gun. Where is it, Arjun? You point, I pass it on.', 4);
    hud.showToast('Look at the gun and press [Y]. Do not stand up in front of it', 4.5);
  },

  /* That gun is silent. Negi can put up the second rope once nobody fires down at the wall. */
  _startRope() {
    const { player, combat, checkpoints } = this._ctx;
    this.phase = 'rope';
    this.lull = 6;
    checkpoints.captureSnapshot('cp-tiger-rope', player, combat, this.getCheckpointData());
    this._say('silent', RAO, 'That is the gun gone. The Grenadiers are moving again.', 3.2);
    this._say('hands', THAPA, 'Come to the stove, Arjun. Hands first. You cannot hold a rope with dead fingers.', 4);
  },

  _showLip() {
    const { combat } = this._ctx;
    this._lip = LIP.map((x, i) => ({
      man: combat.spawnEnemy({ id: `lip-${i + 1}`, role: 'rifleman', x, z: LIP_Z[0], range: 80 }),
      x, rise: 0, up: false, left: 0.6 + i * 1.1, shots: 0, next: 0,
    }));
    this._say('lip', NEGI, 'There are men on the edge above us. I am not climbing into that.', 3.2);
    this._say('wall', RAO, 'Nobody goes near the wall until that edge is quiet. Use the guns again, Arjun, or your rifle.', 4.2);
  },

  /* They come up over the edge, fire two or three rounds down at the ledge, and drop behind it again. */
  _updateLip(dt, player, combat) {
    for (const m of this._lip) {
      const { man } = m;
      if (!man.alive) continue;
      m.left -= dt;
      if (m.left <= 0) {
        m.up = !m.up;
        m.left = m.up ? between(2, 3) : between(1.4, 2.8);
        m.shots = 3;
        m.next = 0.5;
      }
      m.rise += clamp((m.up ? 1 : 0) - m.rise, -dt * 2.6, dt * 2.6);
      const z = lerp(LIP_Z[0], LIP_Z[1], m.rise);
      const him = player.getCenterWorldPos(at(0, 0, 0));
      const { mesh } = man;
      Object.assign(man, { ignoreGlobalAlert: true, alerted: m.up, awareness: 0, state: 'guard', _poseAccum: -1 }); // Posed and moved here, not in combat.js
      mesh.position.set(m.x, this._H(m.x, z), z);
      mesh.rotation.y = Math.atan2(him.x - m.x, him.z - z);
      mesh.userData.aimPitch = Math.atan2(him.y - mesh.position.y - 1.2, Math.hypot(him.x - m.x, him.z - z));
      mesh.userData.setPose(m.up ? 'crouchAim' : 'crouch', this.time, dt);
      m.next -= dt;
      if (m.rise < 1 || !m.shots || m.next > 0 || !man.canSee || player.dead) continue;
      m.shots -= 1;
      m.next = 0.34;
      combat._fireEnemyRound(man, him);
    }
  },

  /* Up the second. The Grenadiers' rope ends in front of a gun, and it has to be taken from the side. */
  _onTop() {
    const { player, combat, checkpoints, hud, audio } = this._ctx;
    this.up = 2;
    this.phase = 'edge';
    this.lull = 0;
    this._setStage();
    combat.alertAll(player.position);
    checkpoints.captureSnapshot('cp-tiger-top', player, combat, this.getCheckpointData());
    audio.play('radioCall');
    this._say('lift', IMRAN_RADIO, '[STATIC] You are up. I am telling the guns to stop. From here on it is our own men on the top.', 4.6);
    this._say('snow', NEGI, 'When the snow comes thick they cannot see us. Move then.', 3);
    hud.showToast('Hand signals: [V] come up to me, [X] stay and cover me, [N] go round the side', 5);
  },

  /* The rope head, a mortar bomb, and the man who was pulling the others up. */
  _playHit(ctx) {
    const { audio, combat, player, checkpoints, hud } = ctx;
    const { negi, rawat, thapa, rao } = this._team;
    this.orders.setEnabled(false);
    hud.setPrompt('');
    this.ropes.restore(2);
    this._theirs.forEach((man, i) => {
      man.rope = null;
      this._stand(man.ally, THEIR_TOP[i]);
    });
    const y = this._H(-6, 7.5);
    const [, second] = this._ropes;
    let burst = false;
    this._put(negi.mesh, -6.1, 7.6, 0, 'point');
    this._put(thapa.mesh, 2.4, -1.4, -0.6, 'crouch');
    this._put(rao.mesh, 6.6, -2.4, 0.4, 'crouch');
    rawat.active = false;
    this.ropes.poseOn(second, rawat.mesh, 0.9, 0.2);
    rawat.mesh.userData.stance = 'climb';
    player.mesh.visible = false;

    this._playScene(ctx, [
      {
        duration: 4.6,
        fov: 40,
        fromPos: at(-0.6, y + 1.35, 11.0),
        toPos: at(-1.0, y + 1.25, 10.8),
        fromLook: at(-6.1, y + 0.5, 9.0),
        toLook: at(-6.1, y + 0.5, 9.0),
        speaker: NEGI,
        text: 'Your hand, Rawat. That is the last step.',
        onUpdate: (_t, lt) => {
          if (lt < 3 || burst) return;
          burst = true;
          audio.play('mortarWhistle', { pos: at(-8.4, y, 5.4) });
        },
      },
      {
        duration: 4.4,
        fov: 46,
        fromPos: at(6.4, y + 2.1, 1.0),
        toPos: at(5.6, y + 2.0, 1.4),
        fromLook: at(-3, y + 0.7, 4.6),
        toLook: at(-3, y + 0.7, 4.6),
        speaker: THAPA,
        text: 'Negi is hit! Arjun, the bag. Quickly.',
        onStart: () => {
          combat.spawnExplosion(-8.4, this._H(-8.4, 5.4), 5.4, 1.7);
          audio.play('grenadeBoom', { pos: at(-8.4, y, 5.4) });
          this._put(negi.mesh, NEGI_AT.x, NEGI_AT.z, Math.PI / 2, 'wounded');
          this._put(rawat.mesh, -4.6, 7.4, 1.9, 'prone');
          this._put(thapa.mesh, 1.5, 5.3, 2.2, 'crouch');
        },
      },
    ], () => {
      this.phase = 'negi';
      this._setStage();
      this._wound();
      checkpoints.captureSnapshot('cp-tiger-negi', player, combat, this.getCheckpointData());
      ctx.input.requestPointerLock();
    });
  },

  _wound() {
    this.nextBomb = 1.5;
    this.medic.setWoundedAlly({
      mesh: this._team.negi.mesh, pos: at(NEGI_AT.x, this._H(NEGI_AT.x, NEGI_AT.z), NEGI_AT.z), name: 'Naik Negi', quiet: true,
      onRevived: () => this._playNegi(this._ctx),
    });
  },

  /* Everything was done right, and it was not enough. */
  _playNegi(ctx) {
    const { player, combat, checkpoints, hud, audio } = ctx;
    const { negi, thapa, rao, rawat } = this._team;
    const { x, z } = NEGI_AT;
    const y = this._H(x, z);
    combat.clearMortars();
    hud.setPrompt('');
    this._put(player.mesh, x + 0.5, z + 1.25, -2.5, 'crouch');
    this._put(rawat.mesh, -2.7, 6.6, 2.7, 'crouch');
    this._put(rao.mesh, 2.8, 1.6, -1.1, 'crouch');
    this._put(thapa.mesh, 1.4, 5.4, -1.9, 'crouch');

    this._playScene(ctx, [
      {
        duration: 5.0,
        fov: 34,
        fromPos: at(x + 2.6, y + 0.95, z + 0.2),
        toPos: at(x + 2.3, y + 0.85, z + 0.2),
        fromLook: at(x - 0.1, y + 0.6, z + 0.1),
        toLook: at(x - 0.1, y + 0.6, z + 0.1),
        speaker: NEGI,
        text: 'The rope, Arjun. Did it hold?',
      },
      {
        duration: 5.0,
        fov: 36,
        fromPos: at(x + 0.1, y + 1.2, z - 1.7),
        toPos: at(x + 0.15, y + 1.15, z - 1.5),
        fromLook: at(x + 0.5, y + 0.92, z + 1.25),
        toLook: at(x + 0.5, y + 0.92, z + 1.25),
        speaker: ARJUN,
        text: 'It held, Negi bhai. Every man came up on it.',
      },
      {
        duration: 7.4,
        fov: 40,
        fromPos: at(x + 1.5, y + 1.55, z - 3.0),
        toPos: at(x + 1.6, y + 1.65, z - 3.5),
        fromLook: at(x + 1.35, y + 0.75, z + 1.4),
        toLook: at(x + 1.35, y + 0.8, z + 1.4),
        speaker: THAPA,
        text: 'You did it right, Arjun. Press first, then tie. It was not your hands.',
        onStart: () => {
          negi.mesh.userData.stance = null; // He does not move any more
          audio.play('heartbeat');
        },
      },
      {
        duration: 4.2,
        fov: 38,
        fromPos: at(x + 0.6, y + 1.3, z + 0.2),
        toPos: at(x + 0.4, y + 1.25, z + 0.5),
        fromLook: at(-2.7, y + 0.95, 6.6),
        toLook: at(-2.7, y + 0.95, 6.6),
        speaker: RAWAT,
        text: 'I will carry his rope, ustad.',
        onStart: () => {
          player.mesh.visible = false;
          this._put(rawat.mesh, -2.7, 6.6, 2.2, 'crouch');
        },
      },
    ], () => {
      this.phase = 'peak';
      player.position.set(-4.1, this._H(-4.1, 6), 6);
      player.velocity.set(0, 0, 0);
      player.yaw = 0.35;
      player.bodyYaw = player.yaw + Math.PI;
      this.medic.setCharges(Math.max(1, this.medic.charges)); // Rao and Thapa hand over their own dressings
      this._setStage();
      checkpoints.captureSnapshot('cp-tiger-peak', player, combat, this.getCheckpointData()); // Before the last men show themselves
      this._startPeak();
      ctx.input.requestPointerLock();
    });
  },

  _startPeak() {
    const { combat, player } = this._ctx;
    this._peakGun.spawnCrew(combat);
    const men = [['rifleman', -6.5, -46.5], ['rifleman', 7, -45.5], ['flanker', -3, -55], ['caller', 4.5, -55.5], ['rifleman', -11, -51]];
    men.forEach(([role, x, z], i) => combat.spawnEnemy({ id: `peak-${i + 1}`, role, x, z, range: 105 }));
    combat.alertAll(player.position);
    this.thick = false;
    this.snowLeft = 5;
    this._say('last', RAO, 'One bunker left, on the very top. The Grenadiers go straight at it, and we go round by the left.', 4.6);
    this._say('wait', RAO, 'It covers all this ground. So wait behind a rock until the snow comes thick, and then run.', 4.4);
  },

  /* The flag, the page, the last thing Imran said, and the way down. */
  _playEnding(ctx) {
    if (this.endingTriggered) return;
    this.endingTriggered = true;
    this.phase = 'ending';
    const { audio, combat, player, hud } = ctx;
    this.orders.setEnabled(false);
    this.cold.setEnabled(false);
    hud.setPrompt('');
    combat.clearMortars();
    for (const e of combat.enemies) if (e.alive) e.mesh.visible = false; // Whoever is left has run
    const { thapa, rao, negi, rawat } = this._team;
    const y = this._H(3, -50);
    const base = this._H(-6.3, 106.2);
    const rim = this._H(-3.6, 7.6);
    const ledge = this._H(0, 56);
    this._flag.visible = true;
    negi.mesh.visible = false;
    [[4.2, -52.7, 2.6], [6.3, -53.2, -1.2], [3.2, -54.9, 0.9]].forEach(([x, z, yaw], i) => {
      this._theirs[i].rope = null;
      this._theirs[i].ally.active = false;
      this._put(this._theirs[i].ally.mesh, x, z, yaw, i ? 'idle' : 'wave');
    });
    this._put(rao.mesh, 6.6, -48.6, -2.7);
    this._put(player.mesh, 8.2, -48.9, -2.6);
    this._put(thapa.mesh, 9.4, -46.6, -2.4, 'crouch');
    this._put(rawat.mesh, 11, -48.2, -2.0, 'crouch');
    let whistled = false;

    this._playScene(ctx, [
      {
        duration: 7.0,
        fov: 44,
        fromPos: at(9.4, y + 1.5, -44.6),
        toPos: at(9.0, y + 1.6, -45.2),
        fromLook: at(5.4, y + 1.9, -52.6),
        toLook: at(5.2, y + 2.2, -52.8),
        speaker: RAO,
        text: 'That is the Grenadiers’ flag. Let the whole Dras valley see it.',
        onUpdate: (_t, lt) => this._dawn(0.45 + 0.2 * smoothstep(lt, 0, 7)),
      },
      {
        duration: 8.6,
        fov: 38,
        fromPos: at(6.6, y + 1.4, -47.4),
        toPos: at(6.9, y + 1.3, -47.2),
        fromLook: at(9.4, y + 1.0, -45.4),
        toLook: at(9.4, y + 1.0, -45.4),
        speaker: THAPA,
        text: 'The first man on their rope was hit again and again, and he still reached the bunker. He is nineteen years old. They have carried him down, and he is alive.',
        onStart: () => {
          this._put(thapa.mesh, 9.4, -45.4, -2.2);
          this._put(player.mesh, 7.9, -45.0, 1.8);
          this._put(rao.mesh, 10.8, -46.8, -1.8);
        },
        onUpdate: (_t, lt) => this._dawn(0.65 + 0.08 * smoothstep(lt, 0, 8)),
      },
      {
        duration: 7.6,
        fov: 34,
        fromPos: at(11.6, y + 1.3, -42.6),
        toPos: at(11.2, y + 1.2, -42.9),
        fromLook: at(9.0, y + 0.95, -44.4),
        toLook: at(9.0, y + 0.92, -44.4),
        speaker: THAPA,
        text: 'Naik Negi. Every man came up on his rope. That is what I will write to his mother.',
        onStart: () => {
          this._put(thapa.mesh, 9.0, -44.5, 0.9, 'write');
          this._put(rao.mesh, 6.8, -46.4, 0.9, 'crouch');
          this._put(player.mesh, 7.4, -43.6, 1.8, 'crouch');
          this.notebook.open('Tiger Hill, 4 July 1999');
        },
        onUpdate: (_t, lt) => {
          this._dawn(0.73 + 0.07 * smoothstep(lt, 0, 7));
          this.notebook.writeOver([['Nk R. Negi', 'Uttarkashi'], ['The rope held.', '']], lt, 1.2, 2);
        },
      },
      {
        duration: 7.6,
        fov: 36,
        fromPos: at(-4.0, base + 1.0, 103.6),
        toPos: at(-4.3, base + 1.05, 104.0),
        fromLook: at(-6.0, base + 1.0, 106.0),
        toLook: at(-6.1, base + 1.0, 106.1),
        speaker: IMRAN_RADIO,
        text: '[STATIC] I can see the tricolor through the cloud break! Tell Thapa he owes me—',
        onStart: () => {
          this.notebook.close();
          audio.play('radioCall');
          this._put(this._imran, -6.3, 106.2, 2.55, 'radio');
        },
        onUpdate: (_t, lt) => {
          this._dawn(0.82);
          if (whistled || lt < 5.2) return;
          whistled = true;
          audio.play('mortarWhistle', { pos: this._imran.position });
        },
      },
      {
        duration: 6.4,
        fov: 38,
        fromPos: at(4.6, y + 1.3, -42.2),
        toPos: at(4.8, y + 1.2, -42.6),
        fromLook: at(6.2, y + 0.95, -45.2),
        toLook: at(6.2, y + 0.95, -45.2),
        speaker: RAO,
        text: 'Imran, say that again. … Imran?',
        onStart: () => {
          audio.play('explosion', { pos: this._imran.position, vol: 0.9 });
          audio.play('radioDead');
          this.struck = at(-6, base + 0.5, 106);
          this._imran.visible = false;
          this._lightStove(0, false);
          this._put(rao.mesh, 6.2, -45.4, -0.4, 'radio');
          this._put(thapa.mesh, 8.4, -46.4, -0.5);
          this._put(player.mesh, 4.4, -46.6, 0.5);
        },
        onUpdate: () => this._dawn(0.84),
      },
      {
        duration: 6.6,
        fov: 44,
        fromPos: at(-0.6, rim + 1.75, 3.2),
        toPos: at(-1.0, rim + 1.8, 4.0),
        fromLook: at(-3.4, rim - 0.4, 16),
        toLook: at(-3.6, rim - 1.6, 20),
        speaker: THAPA,
        text: 'It is the weather. We will call him again from lower down.',
        onStart: () => {
          this._put(thapa.mesh, -3.0, 7.6, 0.1);
          this._put(rao.mesh, -4.9, 7.2, 0.3);
          this._put(player.mesh, -0.3, 8.0, -0.3);
          this._put(rawat.mesh, -6.6, 6.4, 0.4);
        },
        onUpdate: () => this._dawn(0.88),
      },
      {
        duration: 8.4,
        fov: 42,
        fromPos: at(2.4, ledge + 1.7, 62.6),
        toPos: at(2.0, ledge + 1.6, 61.4),
        fromLook: at(0.9, ledge + 1.05, 55.4),
        toLook: at(0.9, ledge + 1.1, 55.4),
        speaker: THAPA,
        text: 'Rao sahib. Rawat. Arjun. And me. … Four.',
        onStart: () => {
          this._put(thapa.mesh, 0.5, 55.6, 0.5);
          this._put(rao.mesh, 2.2, 54.2, 0.1);
          this._put(rawat.mesh, -1.3, 55.0, 0.7);
          this._put(player.mesh, 3.5, 55.8, -0.6);
        },
        onUpdate: (_t, lt) => this._dawn(0.92 + 0.05 * smoothstep(lt, 0, 8)),
      },
      {
        duration: 9.6,
        fov: 34,
        fromPos: at(1.9, ledge + 1.0, 60.0),
        toPos: at(1.6, ledge + 1.0, 59.4),
        fromLook: at(0.3, ledge + 0.95, 56.9),
        toLook: at(0.3, ledge + 0.95, 56.9),
        speaker: ARJUN,
        text: 'Imran bhai, we are on our way down. … You told me to say your name. I am saying it.',
        onStart: () => {
          audio.play('radioDead');
          this._put(player.mesh, 0.3, 56.8, 0.4, 'radio');
          this._put(thapa.mesh, -1.4, 55.2, 0.5);
          this._put(rao.mesh, 2.6, 54.4, -0.3);
          this._put(rawat.mesh, 4.2, 53.6, -0.4, 'crouch');
        },
        onUpdate: () => this._dawn(0.98),
      },
      {
        duration: 5.6,
        fov: 50,
        fromPos: at(1.4, ledge + 1.7, 53.2),
        toPos: at(1.8, ledge + 2.6, 51.6),
        fromLook: at(-1.0, ledge - 1.2, 66),
        toLook: at(-1.4, ledge - 1.6, 68),
        onStart: () => {
          audio.play('radioDead');
          this._put(rao.mesh, 4.4, 55.6, -0.5);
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
    if (this._flag.visible) this._flag.userData.wave?.(this.time);
    this._stoves.forEach((s, i) => { s.light.intensity = s.lit ? 6 * flicker(this.time, i * 7) : 0; });
    this._updateSnow(dt, cutscene.active);
    this._updateBattle(dt);
    this._posePeople(dt, cutscene.active, player);
    if (this.struck) this._smoke(dt);
    if (cutscene.active) return;

    this._turnLight(this.light + ((LIGHT[this.phase] ?? this.light) - this.light) * Math.min(1, dt * 0.08));
    const { phase } = this;
    this._ledgeGun.update(dt, player, combat, phase === 'climb' || phase === 'ledge');
    this._edgeGun.update(dt, player, combat, phase === 'edge');
    this._peakGun.update(dt, player, combat, phase === 'peak');
    [['ledge', this._ledgeGun], ['edge', this._edgeGun], ['peak', this._peakGun]].forEach(([when, nest]) => {
      nest.ring.visible = nest.alive && phase === when;
      nest.ring.scale.setScalar(1 + Math.sin(this.time * 4.5) * 0.08);
      if (nest.alive && nest.crew.length && !nest.manned) this._silence(nest, false);
    });
    this._moveTheirs(dt);
    this.artillery.update(dt);
    this.cold.update(dt);
    this.ropes.pace = this.cold.warmth < 28 ? 0.55 : 1;
    if (this.cold.warmth < 28 && this.ropes.isClimbing()) this._numb(hud);

    this.reload = Math.max(0, this.reload - dt);
    this._showCalls();
    if (input.consumeJustPressed('KeyY')) this._callGuns(ctx);

    let prompt = this.ropes.update(dt);
    this._fence(player);
    if (this.phase === 'climb') this._updateClimb(ctx);
    else if (this.phase === 'ledge') prompt = this._updateLedge(dt, ctx) || prompt;
    else if (this.phase === 'rope') this._updateRope(dt, ctx);
    else if (this.phase === 'edge') prompt = this._updateEdge(dt, ctx) || prompt;
    else if (this.phase === 'negi') this._updateNegi(dt, ctx);
    else if (this.phase === 'peak') prompt = this._updatePeak(dt, ctx) || prompt;
    if (cutscene.active) return;
    const dressing = this.medic.update(dt);
    if (cutscene.active) return;
    this.orders.update(dt, player, this._H);
    hud.setPrompt(prompt || dressing);
  },

  /* Black smoke that can be seen from the top of the cliff. */
  _smoke(dt) {
    this.puff -= dt;
    if (this.puff > 0) return;
    this.puff = 0.14;
    const { x, y, z } = this.struck;
    const up = between(0, 5);
    this._ctx.combat.particles.trail(x + up * 0.35, y + up, z, { colour: 0x33302d, alpha: 0.55, size: 0.7 + up * 0.18, life: 5 });
  },

  _numb(hud) {
    if (this.told.has('numb')) return;
    this.told.add('numb');
    hud.showToast('Your fingers are numb. With warm hands you climb faster', 3.2);
  },

  _updateClimb({ player, hud, compass }) {
    const { x, bot } = ROPES[0];
    compass.setObjective({ label: 'ROPE', x, z: bot });
    hud.setObjective('Climb the first rope. Negi goes in front');
    if (player.position.z < 90) this._say('nineteen', RAO, 'See them, on the other rope? 18 Grenadiers. The man in front is nineteen years old.', 4.4);
  },

  _updateLedge(dt, { player, input, hud, combat, compass }) {
    compass.setObjective({ label: 'MACHINE GUN', x: LEDGE_GUN.x, z: LEDGE_GUN.z });
    hud.setObjective('Point out the machine gun to our guns', this.reload > 9 ? 'SHELLS ON THE WAY' : '');
    const state = this._ledgeGun.handGrenade(dt, player, input);
    if (state === 'done') this._silence(this._ledgeGun, true);
    if (!this._ledgeGun.alive && !this._alive('ledge-') && !combat.mortars.length) this._startRope();
    return state === 'done' ? '' : state;
  },

  _updateRope(dt, ctx) {
    const { player, hud, combat, compass } = ctx;
    const [, second] = this._ropes;
    const { negi, thapa } = this._team;
    const { x, bot } = ROPES[1];
    if (!this._lip.length) {
      hud.setObjective('Warm your hands at the stove');
      this.lull -= dt;
      if (this.lull <= 0) this._showLip();
      return;
    }
    this._updateLip(dt, player, combat);
    const left = this._alive('lip-');
    if (left) {
      compass.setObjective({ label: 'EDGE', x: LIP[1], z: LIP_Z[1] });
      hud.setObjective('Clear the edge above the ledge', `ENEMY: ${left}`);
      return;
    }
    compass.setObjective({ label: 'ROPE', x, z: bot });
    if (this.built >= 1) {
      hud.setObjective('Climb the second rope');
      return;
    }
    // Negi goes up with it on his shoulder, putting in the pegs
    hud.setObjective('Wait until Negi has put up the rope. Stay warm');
    this._say('quiet', NEGI, 'Quiet enough. Give me the rope. When it jerks twice, you come.', 3.6);
    const p = negi.mesh.position;
    if (this.built === 0 && Math.hypot(p.x - second.bot.x, p.z - second.bot.z) > AT_ROPE) {
      this._hold(negi, FOOT[1].negi);
      return;
    }
    if (this.built === 0) {
      this._theirs.forEach((man, i) => this._sendTheirs(man, this._theirRopes[1], THEIR_STOPS[i], THEIR_TOP[i], i * 2));
      negi.active = false;
    }
    this.built = Math.min(1, this.built + (1.7 * dt) / second.length);
    this.ropes.build(second, this.built);
    this.ropes.poseOn(second, negi.mesh, this.built, dt);
    if (this.built < 1) return;
    this._hold(negi, ROPE_HEAD);
    for (const a of [thapa, this._team.rao, this._team.rawat]) this._hold(a, FOOT[1][a.id]);
    this._say('jerks', THAPA, 'Two jerks. The rope holds. Go, Arjun.', 2.8);
    // The men of the post above. The one at the gun has only eyes for the Grenadiers
    this._edgeGun.spawnCrew(combat);
    [['rifleman', 6.4, -10.8], ['rifleman', 1.6, -14.4], ['flanker', 13.8, -11.4]].forEach(([role, ex, ez], i) =>
      combat.spawnEnemy({ id: `edge-${i + 1}`, role, x: ex, z: ez, ry: EDGE_GUN.yaw, range: 80 }));
  },

  _updateEdge(dt, ctx) {
    const { player, input, hud, compass } = ctx;
    compass.setObjective({ label: 'POST', x: EDGE_GUN.x, z: EDGE_GUN.z });
    const left = this._alive('edge-');
    hud.setObjective('Silence the post before the Grenadiers’ rope', left ? `ENEMY: ${left}` : '');
    const state = this._edgeGun.handGrenade(dt, player, input);
    if (state === 'done') this._silence(this._edgeGun, true);
    if (!this._edgeGun.alive && !left) {
      if (!this.lull) {
        this.lull = 6;
        for (const man of this._theirs) man.stop = 1;
        this._say('comeup', RAO, 'That is the gun. Now they can come up.', 2.8);
        this._say('rawat', NEGI, 'Rawat, now you. Bring the rest of the ammunition.', 2.8);
      }
      this.lull -= dt;
      if (this.lull <= 0) this._playHit(ctx);
    }
    return state === 'done' ? '' : state;
  },

  _updateNegi(dt, { player, hud, combat, compass }) {
    compass.setObjective({ label: 'NEGI', x: NEGI_AT.x, z: NEGI_AT.z });
    hud.setObjective('Get to Negi and dress his wound');
    if (this.medic.reviveProg > 0.1) this._say('press', ARJUN, 'Press first, then tie. In that order. Look at me, Negi bhai.', 3.4);
    // More bombs, none of them on top of the wounded man
    this.nextBomb -= dt;
    if (this.nextBomb > 0 || player.dead) return;
    this.nextBomb = between(3.2, 4.6);
    const x = between(4, 18), z = between(-20, -6);
    if (Math.hypot(x - player.position.x, z - player.position.z) > 6) combat.spawnIncomingMortar(at(x, 0, z), 2, player);
  },

  _updatePeak(dt, ctx) {
    const { player, input, hud, compass } = ctx;
    compass.setObjective({ label: 'LAST BUNKER', x: PEAK_GUN.x, z: PEAK_GUN.z });
    const left = this._alive('peak-');
    const { alive } = this._peakGun;
    const now = !alive ? `THE GUN IS SILENT · ENEMY: ${left}` : this.white > 0.55 ? 'THICK SNOW: RUN' : 'CLEAR AIR: STAY IN COVER';
    hud.setObjective('Go round the last bunker by the left', now);
    const state = this._peakGun.handGrenade(dt, player, input);
    if (state === 'done') this._silence(this._peakGun, true);
    if (!alive) this._theirs.forEach((man, i) => {
      if (man.spot === THEIR_LAST[i]) return;
      man.spot = THEIR_LAST[i];
      this._hold(man.ally, man.spot);
    });
    if (!this._peakGun.alive && !left) this._playEnding(ctx);
    return state === 'done' ? '' : state;
  },

  /* ---------------------------------------------------------------- checkpoints */

  getCheckpointData() {
    return { phase: this.phase, up: this.up, calls: this.calls, dressings: this.medic.charges, told: [...this.told] };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    const { combat } = this._ctx;
    this.phase = data.phase || 'climb';
    this.up = data.up || 0;
    this.calls = data.calls ?? 4;
    this.told = new Set(data.told || []);
    this.reload = 0;
    this.lull = this.phase === 'rope' ? 2.5 : 0;
    this.endingTriggered = false;
    this.white = 0;
    this.thick = false;
    this.snowLeft = 6;
    this.nextBurst = 3;
    this._lip = [];
    this.shownLight = -1;
    this._turnLight(LIGHT[this.phase] ?? LIGHT.climb);
    this.battle.clear();
    this.artillery.clearShells();
    combat.clearMortars();
    this.notebook.close();
    this.briefingMap.hideCutsceneOverlay();
    this.medic.setWoundedAlly(null);
    this.medic.setCharges(data.dressings ?? 3);
    this.cold.reset();
    // A post whose men were not there yet when the checkpoint was saved is empty again
    const { up, phase } = this;
    const before = (nest) => combat.enemies.some((e) => e === nest.crew[0]?.man);
    for (const nest of this._posts) if (!before(nest)) nest.crew = [];
    this._ledgeGun.restore(up === 0 || phase === 'ledge', combat);
    this._edgeGun.restore(up < 2 || phase === 'edge', combat);
    this._peakGun.restore(true, combat);
    this._setStage();
    if (phase === 'negi') this._wound();
    if (phase === 'peak') this._startPeak();
  },

  dispose() {
    const { player, combat, atmosphere } = this._ctx || {};
    if (player) player.mesh.userData.stance = null;
    if (combat) combat.sight = Infinity;
    atmosphere?.setWhiteout(0);
    for (const part of ['cold', 'artillery', 'ropes', 'orders', 'medic', 'briefingMap', 'notebook']) {
      this[part]?.dispose();
      this[part] = null;
    }
    this.gunsPill?.remove();
    this._stoves = [];
    this._posts = [];
    this._theirs = [];
    this._ropes = [];
    this._theirRopes = [];
    this._lip = [];
    for (const key of ['_ctx', '_H', '_team', '_cover', 'battle', 'gunsPill', '_ledgeGun', '_edgeGun', '_peakGun', '_flag', '_imran']) this[key] = null;
  },
};
