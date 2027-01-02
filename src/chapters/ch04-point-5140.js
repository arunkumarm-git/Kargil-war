/* Chapter 4: Point 5140 (the night of 19 to 20 June 1999)
   13 JAK Rifles attack the top from two sides tonight. One of their companies has to pass below a side
   shoulder with two enemy posts on it, and those two are left to Lieutenant Rao: the first attack he plans
   and leads himself. His men go up the east face on ropes (features/rope-climb.js), where nobody looks for
   them, and move on Arjun's hand signals (features/squad-orders.js), because the enemy listens to the radio.
   The first post falls quietly. Rao stands up too soon and the second machine gun hits him in the leg.
   Arjun dresses it from Joseph's bag, and Rao leads the rest of the attack from where he lies.
   The two companies, their signal and the hour are real. The shoulder, the two posts and the squad are not. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';
import { RopeClimbFeature } from '../features/rope-climb.js';
import { SquadOrdersFeature } from '../features/squad-orders.js';
import { MedicKitFeature } from '../features/medic.js';
import { AltitudeStamina } from '../features/altitude.js';
import { BriefingMap } from '../features/briefing-map.js';
import { NotebookCard } from '../features/notebook-card.js';
import { MachineGunNest } from '../features/strongpoint.js';
import { FarBattle } from '../features/far-battle.js';
import { ParachuteFlare } from '../features/parachute-flare.js';
import { AirSupport } from '../features/air-support.js';

const { clamp, smoothstep } = THREE.MathUtils;
const at = (x, y, z) => new THREE.Vector3(x, y, z);
const between = (a, b) => a + Math.random() * (b - a);

const ARJUN = 'Sepoy Arjun Singh';
const THAPA = 'Havildar Thapa';
const RAO = 'Lt. Sameer Rao';
const IMRAN = 'Imran';
const NEGI = 'Naik Negi';

const BOUNDS = { minX: -28, maxX: 28, minZ: -68, maxZ: 120 }; // Where the player can go
const ROPES = [{ x: 10, bot: 62.4, top: 49.4 }, { x: 14, bot: 14.4, top: 1.4 }]; // z of the two ends
const TOP = { x: -88, z: -64 }; // The top of Point 5140, beyond the playable area
const FLAG = { x: -78, z: -61 }; // On its near edge, so that it can be seen from the shoulder

/* The two posts. yaw: where the gun looks; 0 is south, down the way the squad came, and -PI / 2 is west. */
const FIRST = { x: -6, z: -34, yaw: -1.1 }; // Fires down the west slope
const SECOND = { x: 4, z: -58, yaw: -0.4 }; // Covers the first post, and has kept quiet until now
const SENTRY_WALK = [{ x: 1.5, z: -30.5 }, { x: 1.5, z: -38.5 }]; // Behind the first post
const ROCKS = [
  [4, 32, 1.6], [19.5, 29, 1.8], // On the ledge
  [-12.2, -29.6, 1.8], [-3.2, -28.2, 1.3], [2, -20, 1.5], [12, -18, 1.7], [-12, -20, 1.6], [21, -26, 1.6],
  [16.5, -36, 1.9], [13.5, -47, 1.7], [-14, -44, 1.8],
];

// Where people are once the second gun has opened up. All of it out of its sight
const CORNER = { x: -5.8, z: -30.2 }; // Arjun, against the wall of the first post
const HIT = { x: -13.4, z: -27.2 }; // Rao, behind the big rock
const FIRING = { x: -15, z: -28.6 }; // Beside that rock, where he can see the second gun
const AIM = Math.atan2(SECOND.x - FIRING.x, SECOND.z - FIRING.z);
const BEHIND_FIRST = { thapa: [-9.2, -28.3], negi: [-9.9, -23.8], rawat: [-6.4, -24.2] };

// Waiting for their turn: at the foot of each rope, and at the top of the second
const FOOT = [
  { thapa: [10.6, 63.6], rao: [8.2, 64], negi: [11.9, 64.2], rawat: [9.6, 65.1] },
  { thapa: [14.6, 15.4], rao: [12.4, 16], negi: [15.9, 16.4], rawat: [13.2, 17] },
];
const REAR = { negi: [18.6, -5.2], rawat: [9.2, -4.2] };

// The slope below the top, where one company of 13 JAK Rifles is fighting its way up
const LOWER = [
  { from: { x: [-98, -80], z: [-60, -48] }, to: { x: [-88, -62], z: [-4, 24] }, theirs: true },
  { from: { x: [-88, -62], z: [2, 28] }, to: { x: [-98, -80], z: [-64, -50] }, theirs: false },
];
const UPPER = [
  { from: { x: [-98, -80], z: [-66, -56] }, to: { x: [-88, -64], z: [-34, -14] }, theirs: true },
  { from: { x: [-88, -64], z: [-30, -8] }, to: { x: [-98, -80], z: [-66, -56] }, theirs: false },
];
// How far the night has turned towards first light
const LIGHT = { climb: 0.18, posts: 0.24, rao: 0.32, gun: 0.46 };

/* How far up a rock face of `wide` metres, whose foot is at z `foot`, this is: 0 to 1. */
const face = (z, foot, wide) => {
  const u = clamp((foot - z) / wide, 0, 1);
  return u * (0.75 + 0.25 * u);
};

function create5140HeightFn() {
  return (x, z) => {
    // Three levels with a rock face between each two: the camp, a ledge, and the shoulder
    let h = 2.4 + clamp((118 - z) * 0.02, 0, 0.9) + face(z, 61, 10) * 14.9 + face(z, 13, 10) * 15.8;
    // Uneven, except along the ropes and round the posts
    const lane = (r) => smoothstep(Math.max(Math.abs(x - r.x) - 5, r.top - 7 - z, z - r.bot - 12), 0, 5);
    const round = (p) => smoothstep(Math.hypot(x - p.x, z - p.z), 11, 17);
    h += Math.sin(x * 0.1 + z * 0.09) * 0.85 * Math.min(...ROPES.map(lane), round(FIRST), round(SECOND));
    // To the west one long slope, and the top
    const slope = 2.4 + clamp((112 - z) / 124, 0, 1) * 31;
    h += (slope - h) * smoothstep(-x, 31, 54);
    h += 31 * Math.exp(-((x - TOP.x) ** 2) / 800 - ((z - TOP.z) ** 2) / 1200);
    if (z < -76) h -= (-76 - z) * 0.65;
    if (z > 126) h -= (z - 126) * 0.8;
    return h;
  };
}

const CH4_MAP_SVG = `
  <defs>
    <pattern id="bmap-grid4" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(160,150,180,0.16)" stroke-width="0.9"/>
    </pattern>
    <marker id="bmap-arr4" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#ff9854"/>
    </marker>
    <marker id="bmap-arr4b" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#7fa8d8"/>
    </marker>
  </defs>
  <rect width="680" height="390" fill="#231f2e"/>
  <rect width="680" height="390" fill="url(#bmap-grid4)"/>
  <g fill="none" stroke="rgba(175,165,195,0.32)" stroke-width="1.2">
    <ellipse cx="196" cy="118" rx="42" ry="28"/>
    <ellipse cx="212" cy="128" rx="96" ry="62"/>
    <path d="M 40 250 Q 120 214, 230 212 Q 360 214, 452 250 Q 520 268, 640 232"/>
    <path d="M 40 306 Q 170 282, 330 286 Q 480 292, 640 288"/>
    <path d="M 330 96 Q 470 70, 520 130 Q 540 176, 500 222"/>
  </g>
  <text x="430" y="28" text-anchor="middle" font-family="monospace" font-size="10" fill="#a99fc0">TIGER HILL ↑</text>
  <path d="M 178 122 L 196 102 L 214 122 Z" fill="#ff744d"/>
  <text x="196" y="92" text-anchor="middle" font-family="monospace" font-size="12" fill="#ffc4ba" font-weight="bold">POINT 5140</text>
  <!-- The two companies -->
  <g fill="none" stroke="#7fa8d8" stroke-width="2.8">
    <path d="M 150 350 C 140 290, 176 210, 190 136" marker-end="url(#bmap-arr4b)"/>
    <path d="M 420 92 C 360 70, 290 80, 226 108" marker-end="url(#bmap-arr4b)"/>
  </g>
  <text x="40" y="338" font-family="monospace" font-size="10" fill="#b9d2f0" font-weight="bold">13 JAK RIFLES</text>
  <text x="312" y="62" font-family="monospace" font-size="10" fill="#b9d2f0" font-weight="bold">13 JAK RIFLES</text>
  <!-- The two posts, and where the first can fire -->
  <g stroke="rgba(255,116,77,0.55)" stroke-width="1.3" stroke-dasharray="3 4">
    <path d="M 384 176 L 190 226"/><path d="M 384 176 L 176 180"/>
  </g>
  <circle cx="390" cy="174" r="12" fill="rgba(255,90,60,0.22)" stroke="#ff6b4d" stroke-width="1.8"/>
  <text x="390" y="202" text-anchor="middle" font-family="monospace" font-size="10" fill="#ffb09e" font-weight="bold">FIRST POST</text>
  <circle cx="436" cy="128" r="12" fill="rgba(255,90,60,0.22)" stroke="#ff6b4d" stroke-width="1.8"/>
  <text x="456" y="132" font-family="monospace" font-size="10" fill="#ffb09e" font-weight="bold">SECOND POST</text>
  <!-- Ours, up the east face -->
  <path d="M 566 344 L 552 296 L 546 236 L 496 196 L 414 180" fill="none" stroke="#ff9854" stroke-width="2.8" stroke-dasharray="7 5" marker-end="url(#bmap-arr4)"/>
  <text x="566" y="298" font-family="monospace" font-size="10" fill="#ffd29c">rope</text>
  <text x="558" y="232" font-family="monospace" font-size="10" fill="#ffd29c">rope</text>
  <rect x="520" y="344" width="92" height="20" rx="3" fill="#323d4f" stroke="#a8c4e8"/>
  <text x="566" y="358" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#eaf2ff" font-weight="bold">EAST BASE</text>
`;

export default {
  id: 'ch04-point-5140',
  label: 'CH 4',
  title: 'Point 5140',
  date: '19–20 June 1999',
  atmosphere: 'night',
  fogDensityOverride: 0.0056,
  windLevel: 0.088,
  windFreq: 440,
  allowEnemyFire: false, // Nobody fires at them until they have been noticed
  endingLine: 'Point 5140 was taken before dawn on 20 June. Lt. Rao led his first attack, and every man he took up came down again.',
  historicalNote:
    'What really happened: 13 JAK Rifles, under Lieutenant Colonel Y.K. Joshi, took Point 5140 in the early hours of 20 June 1999. Two companies climbed from two sides, led by Vikram Batra and Sanjeev Jamwal, and neither lost a man. At 4.35 in the morning Batra sent his signal that the top was taken, a line from a cola advertisement: “Yeh dil maange more”, this heart wants more. The enemy knew his code name, Sher Shah, from listening to the radio. In 2022 the peak was renamed Gun Hill, after the gunners who helped to win it. Mi-26 helicopters did lift Bofors guns forward during the war, and the World Cup semi-final of 17 June did end in a tie. Invented for the game: the squad, the shoulder with its ropes, and the two posts.',

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, featureHud, input, audio } = ctx;
    this._ctx = ctx;

    const segs = quality === 'low' ? 112 : quality === 'high' ? 180 : 148;
    const land = KargilGraphics.terrain(290, 58, segs, {
      snowLine: 20.5,
      erosionSteps: quality === 'low' ? 6 : 12,
      heightFn: create5140HeightFn(),
      usePbr: quality !== 'low',
      crags: { ...BOUNDS },
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._H = H;

    // The moon has set. The evening and the dawn are blended in (_turnLight)
    atmosphere.apply('night', { heightAt: H, quality, fogDensityOverride: this.fogDensityOverride, fogBaseY: 2.4, moonless: true });
    const rocky = quality !== 'low';
    const rockMat = KargilGraphics.rockMaterial(20.5, rocky);
    world.add(KargilGraphics.horizonPeaks(360, 175));
    world.add(KargilGraphics.screeRocks(H, rocky ? 320 : 120, 190, (x, z) => Math.abs(x - 12) < 6 || Math.hypot(x - FIRST.x, z - FIRST.z) < 8 || Math.hypot(x - SECOND.x, z - SECOND.z) < 8));
    world.add(KargilGraphics.crags(H, { inner: BOUNDS, area: 290, n: rocky ? 44 : 14, mat: rockMat }));
    // Tiger Hill, to the north
    world.add(KargilGraphics.massif([
      { x: 8, z: -190, r: 112, h: 140 },
      { x: -56, z: -186, r: 74, h: 84 },
      { x: 74, z: -188, r: 80, h: 92 },
    ], { snowY: 62, seed: 2.4 }));

    this.air = new AirSupport(world, audio, combat, H);
    this._chetak = this.air.add('chetak');
    this._mi26 = this.air.add('mi26', { sling: true });
    this.flare = new ParachuteFlare(world, combat, audio, H, { strength: 2600, reach: 170 });
    this.battle = new FarBattle(combat, audio, H);

    const obstacles = [];
    // What the Chetak has brought
    [[16.4, 100.6, 0.3], [17.7, 101.4, -0.2], [16.9, 102.1, 0.9]].forEach(([x, z, ry]) => {
      world.add(placeOnTerrain(createAsset('crate'), H, x, z, ry));
      obstacles.push({ x, z, r: 0.6, h: 0.8, y: H(x, z), blocksLOS: false, material: 'wood' });
    });
    for (const [x, z, r] of ROCKS) {
      const mesh = placeOnTerrain(KargilGraphics.boulder(r, rockMat), H, x, z, z * 0.15, r * 0.25);
      world.add(mesh);
      obstacles.push({ x, z, r: r * 0.85, h: r * 1.15, y: H(x, z), blocksLOS: true, material: 'rock', mesh });
    }

    // The posts: a gun in a bunker, and a stove behind its wall
    const post = (id, { x, z, yaw }) => {
      const nest = new MachineGunNest({ world, heightAt: H, id, x, z, yaw });
      obstacles.push(...nest.colliders());
      const stove = nest.at(-0.95, -0.9);
      world.add(placeOnTerrain(createAsset('stove'), H, stove.x, stove.z, yaw));
      return nest;
    };
    this._first = post('first', FIRST);
    this._second = post('second', SECOND);

    this._flag = placeOnTerrain(createAsset('flag'), H, FLAG.x, FLAG.z, 0);
    this._flag.scale.setScalar(1.4);
    this._flag.visible = false;
    world.add(this._flag);
    this._kit = placeOnTerrain(createAsset('medkit'), H, 8, 107.1, 0.6);
    world.add(this._kit);

    if (rocky) world.add(KargilGraphics.snowDrifts(H, obstacles, { minY: 16.5, bounds: BOUNDS }));

    player.configureWorld({ heightAt: H, obstacles, bounds: BOUNDS, maxHealth: 100, magSize: 20, reserve: 80, grenades: 4 });
    player.reset({ x: 8.6, z: 103, yaw: 0.0 });
    player.smokeGrenades = 3;

    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    squad.configure({ heightAt: H, obstacles, coverNodes });
    const ally = (id, role, side, back) => {
      const [x, z] = FOOT[0][id];
      return squad.spawnAlly({ id, role, x, z, followOffset: { x: side, z: back }, covering: role === 'sepoy' });
    };
    this._team = { thapa: ally('thapa', 'thapa', 2.2, 2.6), rao: ally('rao', 'rao', -2.2, 3.2), negi: ally('negi', 'sepoy', -2.4, 3.4), rawat: ally('rawat', 'sepoy', 0.4, 5) };
    this._rao = this._team.rao.mesh;

    const person = (who) => {
      const mesh = createSoldier(who, 'insas');
      mesh.visible = false;
      world.add(mesh);
      return mesh;
    };
    this._imran = person('imran');
    this._onTop = [person('sepoy'), person('sepoy'), person('sepoy')]; // Men of 13 JAK Rifles, seen from far away
    this._people = [this._imran, ...this._onTop];

    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => {
        combat.applyExplosionDamage(pos, radius, dmg, player);
        for (const nest of [this._first, this._second]) if (nest.alive && nest.pos.distanceTo(pos) < 4.5) this._silence(nest, true);
      },
    });
    combat.configure({ heightAt: H, obstacles, coverNodes, reinforcementSpawns: [{ x: -16, z: -62 }], maxReinforcementWaves: 1 });
    combat.setDifficulty(ctx.difficulty || 'kargil');

    // The first post. The men of the second are not seen until it opens up (_openSecond)
    this._first.spawnCrew(combat);
    const beside = this._first.at(3.2, 0.4);
    this._firstMen = [
      combat.spawnEnemy({ id: 'p51-a1', role: 'rifleman', x: beside.x, z: beside.z, ry: FIRST.yaw, range: 95 }),
      combat.spawnEnemy({ id: 'p51-a2', role: 'flanker', ...SENTRY_WALK[0], range: 95, patrolPoints: SENTRY_WALK }),
    ];
    this._secondMen = [];

    this.ropes = new RopeClimbFeature(world, player, input, hud, audio);
    this._ropes = ROPES.map(({ x, bot, top }, i) => this.ropes.addRope({
      id: `rope-${i + 1}`,
      bot: at(x, H(x, bot), bot),
      top: at(x, H(x, top), top),
      onReached: () => (i ? this._onShoulder() : this._onLedge()),
    }));
    this.orders = new SquadOrdersFeature(featureHud, world, squad, input, hud, audio);
    this.medic = new MedicKitFeature(featureHud, player, input, hud, audio, { charges: 3 });
    this.altitude = new AltitudeStamina(featureHud, player, audio);
    this.briefingMap = new BriefingMap(featureHud, input, audio);
    this.notebook = new NotebookCard(featureHud, audio);

    this.phase = 'intro'; // intro | climb | posts | rao | gun | ending | done
    this.up = 0; // Ropes behind Arjun
    this.time = 0;
    this.light = this.shownLight = -1;
    this.greeted = false;
    this.bandaged = false; // Arjun has said Joseph's words while he ties Rao's leg
    this.covering = false; // Rao is firing at the second gun
    this.coverLeft = 0; // Seconds until that changes
    this.shouts = 0;
    this.nextFlare = 4;
    this.nextBurst = 1;
    this.crawl = null;
    this.endingTriggered = false;
    this.allowEnemyFire = false;
    this._setStage();

    checkpoints.add({ id: 'cp-5140-base', label: 'East Base', x: 8.6, z: 103, heightAt: H, isStart: true });
    checkpoints.captureSnapshot('cp-5140-base', player, combat, { ...this.getCheckpointData(), phase: 'climb' });

    hud.setChapterMeta('CH 4 · POINT 5140', 'Above Dras, the night of 19 June 1999', '');
    compass.setObjective({ label: 'ROPE', x: ROPES[0].x, z: ROPES[0].bot });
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

  /* spot: [x, z] */
  _hold(ally, spot) {
    const [x, z] = spot;
    Object.assign(ally, { active: true, mode: 'hold', holdTarget: { x, z }, route: null });
  },

  _follow(ally) {
    Object.assign(ally, { active: true, mode: 'follow', route: null, catchingUp: false });
  },

  /* Everybody in the place he has in this phase. */
  _setStage() {
    const { player, squad } = this._ctx;
    const { thapa, rao, negi, rawat } = this._team;
    const { x: px, z: pz } = player.position;
    const stand = (ally, spot) => {
      this._put(ally.mesh, spot[0], spot[1], Math.PI, 'crouch');
      ally.mesh.userData.stance = null;
      this._hold(ally, spot);
    };
    const behind = (ally) => {
      stand(ally, [px + ally.followOffset.x, pz + ally.followOffset.z]);
      this._follow(ally);
    };
    const [first, second] = this._ropes;
    this.ropes.restore(this.up);
    this.orders.setEnabled(this.phase === 'posts' || this.phase === 'gun');
    for (const m of this._onTop) m.visible = false;
    this._flag.visible = false;
    this._kit.visible = this.phase === 'intro';
    if (this.up === 0) this._put(this._imran, 3, 108.2, 1.98, 'radio');
    else this._imran.visible = false;

    if (this.up === 0) {
      for (const [id, spot] of Object.entries(FOOT[0])) stand(this._team[id], spot);
      if (this.phase === 'climb') this.ropes.sendUp(first, [thapa], () => this._hold(thapa, [12.4, 45.6]));
    } else if (this.up === 1) {
      for (const [id, spot] of Object.entries(FOOT[1])) stand(this._team[id], spot);
      this.ropes.sendUp(second, [thapa], () => this._hold(thapa, [11.4, -3.2]));
    } else if (this.phase === 'posts') {
      behind(thapa);
      behind(rao);
      stand(negi, REAR.negi);
      stand(rawat, REAR.rawat);
      this.orders.setMen(['thapa', 'rao'], 'THAPA AND RAO');
    } else {
      stand(rawat, BEHIND_FIRST.rawat);
      stand(negi, BEHIND_FIRST.negi);
      stand(thapa, BEHIND_FIRST.thapa);
      rao.active = false;
      if (this.phase === 'rao') this._put(this._rao, HIT.x, HIT.z, 0.46, 'wounded');
      else {
        if (!this.crawl) this._put(this._rao, FIRING.x, FIRING.z, AIM, 'prone');
        this._follow(thapa);
        this._follow(negi);
        this.orders.setMen(['thapa', 'negi'], 'THAPA AND NEGI');
        this.orders.setFlankTarget(at(-12, 0, -57));
      }
    }
    squad.setStealthMode(this.phase === 'intro' || this.phase === 'climb' || (this.phase === 'posts' && !this.allowEnemyFire));
  },

  _posePeople(dt, inScene, player) {
    for (const m of [...this._people, this._rao]) if (m.visible && m.userData.stance) m.userData.setPose(m.userData.stance, this.time, dt);
    if (!inScene) return;
    const { thapa, negi, rawat } = this._team;
    for (const m of [thapa.mesh, negi.mesh, rawat.mesh, player.mesh]) if (m.visible && m.userData.stance) m.userData.setPose(m.userData.stance, this.time, dt);
  },

  /* The squad and Arjun belong to the scene until it ends. */
  _playScene(ctx, shots, onComplete) {
    ctx.cutscene.play(shots, {
      onComplete: () => {
        for (const m of [ctx.player.mesh, ...Object.values(this._team).map((a) => a.mesh)]) m.userData.stance = null;
        this.notebook.close();
        this.briefingMap.hideCutsceneOverlay();
        onComplete();
      },
    });
  },

  /* 0 is the middle of the night, 1 is first light. */
  _turnLight(share) {
    this.light = share;
    if (Math.abs(share - this.shownLight) < 0.004) return;
    this.shownLight = share;
    this._ctx.atmosphere.blendTo('firstLight', share);
  },

  /* The faces can only be climbed on the ropes, and the first post cannot be passed. */
  _fence(player) {
    let { minZ, maxZ } = BOUNDS;
    if (this.up === 0) minZ = 61.8;
    else if (this.up === 1) [minZ, maxZ] = [13.8, 48.6];
    else [minZ, maxZ] = [this.phase === 'posts' ? -45 : BOUNDS.minZ, 0.6];
    player.bounds = this.ropes.isClimbing() ? BOUNDS : { ...BOUNDS, minZ, maxZ };
  },

  /* ---------------------------------------------------------------- the bigger fight */

  _updateBattle(dt) {
    const { combat } = this._ctx;
    this.flare.update(dt);
    // It begins while they are on the ledge
    const on = this.up > 0 && !this.endingTriggered;
    this.battle.fights = !on ? [] : this.phase === 'gun' ? UPPER : LOWER;
    this.battle.update(dt);
    if (!on) return;
    this.nextFlare -= dt;
    if (this.nextFlare <= 0) {
      this.nextFlare = between(17, 25);
      this.flare.burn(between(-66, -54), between(-12, 10), 11);
    }
    // The first gun fires at them too, as long as nobody disturbs its crew
    if (this.phase === 'rao' || this.phase === 'gun' || !this._first.alive || this.allowEnemyFire) return;
    this.nextBurst -= dt;
    if (this.nextBurst > 0) return;
    this.nextBurst = between(1.4, 3.2);
    const x = between(-82, -58), z = between(-6, 22);
    const muzzle = this._first.at(0, 1.9, 1.34);
    combat.particles.muzzle(muzzle, at(x, 0, z).sub(muzzle).setY(-4).normalize(), 1.8);
    this.battle.burst(muzzle, at(x, this._H(x, z) + 1, z), true);
  },

  /* ---------------------------------------------------------------- the story */

  _playIntro(ctx) {
    const { audio, hud, player } = ctx;
    const y = this._H(7, 105);
    const foot = this._H(10, 66);
    const pad = at(21.5, this._H(21.5, 96) + 0.05, 96);
    const away = at(74, pad.y + 26, 142);
    const { thapa, rao, negi, rawat } = this._team;
    this._put(player.mesh, 8.6, 106.4, Math.PI, 'crouch');
    this._put(thapa.mesh, 4.1, 105.4, 2.5, 'crouch');
    this._put(rao.mesh, 6.2, 103.6, Math.PI);
    this._put(negi.mesh, 15.2, 100, 0.9, 'brace');
    this._put(rawat.mesh, 18.6, 103, 2.5, 'brace');
    this._turnLight(0.95); // The last light of the evening

    this._playScene(ctx, [
      {
        duration: 6.6,
        fov: 50,
        fromPos: at(11.8, y + 1.9, 104.6),
        toPos: at(12.2, y + 2.3, 105.4),
        fromLook: at(20.5, y + 1.5, 96.8),
        toLook: at(38, y + 9, 111),
        speaker: 'Chetak Pilot (Radio)',
        text: '[STATIC] Ropes, rations and dressings are off, East Base. I cannot stay in air this thin. Good luck up there.',
        onStart: () => audio.play('radioCall'),
        onUpdate: (_t, lt) => this._chetak.fly(pad, away, Math.max(0, lt - 1.3), 6, 'leave'),
      },
      {
        duration: 9.0,
        fov: 44,
        fromPos: at(7.6, y + 1.6, 98.6),
        toPos: at(7.0, y + 1.55, 99.4),
        fromLook: at(5.0, y + 1.35, 104.6),
        toLook: at(4.9, y + 1.35, 104.6),
        speaker: RAO,
        text: '13 JAK Rifles go for the top tonight, two companies from two sides. One of them has to pass below this shoulder, and there are two posts on it. Those two are ours.',
        onStart: () => {
          this._put(rao.mesh, 6.2, 103.6, Math.PI, 'point');
          this._put(negi.mesh, 10.4, 105.4, -2.6, 'crouch');
          this._put(rawat.mesh, 6.6, 107.2, Math.PI, 'crouch');
          this.briefingMap.showCutsceneOverlay({
            kicker: 'POINT 5140 · NIGHT OF 19 JUNE 1999',
            title: 'UP THE EAST FACE',
            svgInner: CH4_MAP_SVG,
            steps: [
              'Two ropes up the east face. Nobody watches it.',
              'No radio and no shouting. Move on Arjun’s hand signals.',
              'Silence both posts before 13 JAK Rifles pass below them.',
            ],
          });
        },
      },
      {
        duration: 8.4,
        fov: 38,
        fromPos: at(10.4, y + 1.4, 107.6),
        toPos: at(10.0, y + 1.35, 107.2),
        fromLook: at(6.9, y + 1.32, 104.2),
        toLook: at(6.8, y + 1.34, 104.1),
        speaker: RAO,
        text: 'They listen to our radio. They already know one company commander by his code name, Sher Shah. So up there we do not talk. Arjun goes in front, and we move on his hand signals.',
        onStart: () => {
          this.briefingMap.hideCutsceneOverlay();
          this._put(rao.mesh, 6.2, 103.6, 0.72);
        },
      },
      {
        duration: 9.2,
        fov: 38,
        fromPos: at(5.6, y + 1.2, 106.6),
        toPos: at(5.2, y + 1.12, 106.8),
        fromLook: at(3.2, y + 0.98, 108.1),
        toLook: at(3.1, y + 0.98, 108.1),
        speaker: IMRAN,
        text: 'News from the hospital in Srinagar. They have operated on Joseph, and he is awake. He asks two things. Has Arjun counted the dressings, and who won the semi-final.',
      },
      {
        duration: 5.2,
        fov: 36,
        fromPos: at(6.5, y + 1.15, 107.9),
        toPos: at(6.7, y + 1.08, 107.7),
        fromLook: at(8.5, y + 0.92, 106.5),
        toLook: at(8.5, y + 0.92, 106.5),
        speaker: ARJUN,
        text: 'Three dressings. I counted twice. And nobody won, Imran bhai. It was a tie.',
        onStart: () => this._put(player.mesh, 8.6, 106.4, -1.2, 'crouch'),
      },
      {
        duration: 6.6,
        fov: 42,
        fromPos: at(7.0, foot + 1.5, 69.2),
        toPos: at(7.4, foot + 1.45, 68.6),
        fromLook: at(9.3, foot + 1.7, 64.8),
        toLook: at(9.3, foot + 1.6, 64.8),
        speaker: RAO,
        text: 'Tololing is ours, Havildar… but I have never led a peak assault without a senior officer beside me.',
        onStart: () => {
          this._put(rao.mesh, 8.6, 64.9, 0.3);
          this._put(thapa.mesh, 10.5, 65.2, -0.8);
          negi.mesh.visible = rawat.mesh.visible = false;
        },
        onUpdate: (_t, lt) => this._turnLight(0.95 - 0.35 * smoothstep(lt, 0, 6.6)),
      },
      {
        duration: 6.4,
        fov: 40,
        fromPos: at(9.6, foot + 1.5, 68.2),
        toPos: at(9.8, foot + 1.5, 68.6),
        fromLook: at(10.4, foot + 1.5, 65.2),
        toLook: at(10.2, foot + 7.5, 57),
        speaker: THAPA,
        text: 'Trust your men, sahib. We climb the east rock face on ropes — hit them from the side they never watched.',
        onUpdate: (_t, lt) => this._turnLight(0.6 - 0.42 * smoothstep(lt, 0.5, 6.4)),
      },
    ], () => {
      this.phase = 'climb';
      this._turnLight(LIGHT.climb);
      this._setStage();
      hud.showToast('Joseph’s bag: [H] dresses your own wound. Hold [E] beside a wounded man to dress his', 5);
      ctx.input.requestPointerLock();
    });
  },

  /* Up the first rope. Thapa goes on to the next one, the others follow. */
  _onLedge() {
    const { player, combat, checkpoints, hud } = this._ctx;
    const { thapa, rao, negi, rawat } = this._team;
    const [first, second] = this._ropes;
    this.up = 1;
    this._hold(thapa, FOOT[1].thapa);
    this.ropes.sendUp(second, [thapa], () => this._hold(thapa, [11.4, -3.2]));
    this.ropes.sendUp(first, [rao, negi, rawat], (ally) => this._hold(ally, FOOT[1][ally.id]));
    checkpoints.captureSnapshot('cp-ledge', player, combat, this.getCheckpointData());
    hud.queueSubtitle(THAPA, 'The sahib comes next, then Negi and Rawat. Five of us go up, Arjun. Five come down.', 4.8);
    hud.queueSubtitle(THAPA, 'Hear that? 13 JAK Rifles have started. Now nobody is listening for us.', 4.4);
  },

  /* Up the second. From here they move on his signals. */
  _onShoulder() {
    const { player, combat, checkpoints, hud } = this._ctx;
    const { thapa, rao, negi, rawat } = this._team;
    this.up = 2;
    this.phase = 'posts';
    this._follow(thapa);
    this.orders.setMen(['thapa', 'rao'], 'THAPA AND RAO');
    this.ropes.sendUp(this._ropes[1], [rao, negi, rawat], (ally) => {
      if (ally !== rao) {
        this._hold(ally, REAR[ally.id]);
        return;
      }
      this._follow(rao);
      this.orders.setEnabled(true);
      if (this.phase !== 'posts' || this.allowEnemyFire) return;
      hud.queueSubtitle(RAO, 'You go in front, Arjun. We move when you signal.', 3.2);
      hud.showToast('Hand signals: [V] come up to me, [X] stay and cover me, [N] go round the side', 5);
    });
    checkpoints.captureSnapshot('cp-shoulder', player, combat, this.getCheckpointData());
    hud.queueSubtitle(THAPA, 'Look at that gun. It is firing down the other side, at 13 JAK Rifles. Nobody watches this one.', 4.8);
  },

  /* In the dark, with their own gun hammering beside them, they notice a man who is in front of them or close by.
     A shot is noticed by everybody. */
  _noticed(player, combat) {
    if (player.muzzleTimer > 0 || combat.blackboard.squadAlerted) return true;
    const low = player.prone ? 0 : player.crouching ? 1 : 2;
    return combat.enemies.some((e) => {
      if (!e.alive || !e.canSee) return false;
      const dx = player.position.x - e.mesh.position.x, dz = player.position.z - e.mesh.position.z;
      const away = Math.hypot(dx, dz);
      const { y: yaw } = e.mesh.rotation;
      const inFront = dx * Math.sin(yaw) + dz * Math.cos(yaw) > 0.3 * away;
      return away < (inFront ? [8, 17, 30][low] : player.sprinting ? 12 : [1.2, 2, 6][low]);
    });
  },

  _alarm() {
    const { squad, combat, player, hud } = this._ctx;
    this.allowEnemyFire = true;
    squad.setStealthMode(false);
    combat.alertAll(player.position);
    this._first._freeCrew(combat, player);
    hud.queueSubtitle(THAPA, 'They know. Now be quick, before the others wake up.', 3.2);
  },

  _silence(nest, blown) {
    if (nest === this._second && !this._secondMen.length) return; // Nobody has shown himself there yet
    const { combat, decals, player } = this._ctx;
    nest.silence(combat, blown);
    if (!blown) return;
    decals.stampCrater(nest.pos.x, nest.pos.z, 2);
    player.addShake(0.4);
  },

  /* The first post is taken. Rao stands up to call the others, and the second gun has waited for that. */
  _openSecond(ctx) {
    const { audio, combat, player, hud, checkpoints } = ctx;
    const { thapa, rao, negi, rawat } = this._team;
    this.phase = 'rao';
    this.orders.setEnabled(false);
    hud.setPrompt('');
    this.ropes.restore(2); // Whoever is still on the rope is up
    this._second.spawnCrew(combat);
    const men = [['p51-b1', 'caller', 3.8, -0.8], ['p51-b2', 'rifleman', -4.2, -2.4], ['p51-b3', 'flanker', 1.4, -4.6]];
    this._secondMen = men.map(([id, role, side, ahead]) => {
      const { x, z } = this._second.at(side, ahead);
      return combat.spawnEnemy({ id, role, x, z, ry: SECOND.yaw, range: 105 });
    });
    const y = this._H(FIRST.x, FIRST.z);
    const line = [at(1, y + 0.2, -38), at(-5, y + 1.2, -30.5)]; // What the gun sweeps
    let shown = -1;
    const sweep = (t) => {
      if (t < 0) return;
      this._second.show(line[0], line[1], t, shown, combat);
      shown = t;
    };
    this._put(player.mesh, -4.9, -36.6, 1.2, 'crouch');
    this._put(rao.mesh, -2.4, -31.6, 0.7, 'wave');
    this._put(thapa.mesh, 1.5, -30.9, -1.8, 'crouch');
    this._put(negi.mesh, 3.6, -25.4, -2.6, 'crouch');
    this._put(rawat.mesh, 5.4, -23.6, -2.6, 'crouch');

    this._playScene(ctx, [
      {
        duration: 4.8,
        fov: 40,
        fromPos: at(1.4, y + 1.6, -27.6),
        toPos: at(1.0, y + 1.5, -28.0),
        fromLook: at(-2.7, y + 1.4, -31.8),
        toLook: at(-2.7, y + 1.4, -31.8),
        speaker: RAO,
        text: 'That is the first one! Come up, all of you, come up!',
      },
      {
        duration: 3.4,
        fov: 44,
        fromPos: at(-1.0, y + 1.5, -25.6),
        toPos: at(-0.9, y + 1.3, -26.1),
        fromLook: at(0.5, y + 1.35, -36),
        toLook: at(0.5, y + 1.3, -36),
        speaker: THAPA,
        text: 'Down, sahib! Get down!',
        onUpdate: (_t, lt) => sweep(lt - 0.5),
      },
      {
        duration: 5.2,
        fov: 38,
        fromPos: at(-11.4, y + 1.25, -23.9),
        toPos: at(-11.7, y + 1.1, -24.4),
        fromLook: at(HIT.x, y + 0.62, HIT.z),
        toLook: at(HIT.x, y + 0.66, HIT.z),
        speaker: RAO,
        text: 'I stood up too soon. It is my leg.',
        onStart: () => {
          audio.play('hurt');
          this._put(rao.mesh, HIT.x, HIT.z, 0.46, 'wounded');
          this._put(thapa.mesh, ...BEHIND_FIRST.thapa, 1.9, 'crouch');
          this._put(player.mesh, CORNER.x, CORNER.z, -1.3, 'crouch');
          this._put(negi.mesh, ...BEHIND_FIRST.negi, -2.4, 'crouch');
          this._put(rawat.mesh, ...BEHIND_FIRST.rawat, -2.9, 'crouch');
          shown = -1;
        },
        onUpdate: (_t, lt) => sweep(lt - 0.3),
      },
      {
        duration: 5.0,
        fov: 38,
        fromPos: at(-6.6, y + 1.3, -26.9),
        toPos: at(-6.9, y + 1.2, -27.1),
        fromLook: at(-9.0, y + 0.95, -28.3),
        toLook: at(-9.0, y + 0.95, -28.3),
        speaker: THAPA,
        text: 'You carry the bag, Arjun. Go to him. Keep the rocks between you and that gun.',
      },
    ], () => {
      player.position.set(CORNER.x, this._H(CORNER.x, CORNER.z), CORNER.z);
      player.velocity.set(0, 0, 0);
      player.yaw = Math.atan2(CORNER.x - HIT.x, CORNER.z - HIT.z);
      player.bodyYaw = player.yaw + Math.PI;
      this._startRao();
      checkpoints.captureSnapshot('cp-rao', player, combat, this.getCheckpointData());
      ctx.input.requestPointerLock();
    });
  },

  /* Rao is behind the rock with a wound in his leg. */
  _startRao() {
    const { combat, player } = this._ctx;
    this.phase = 'rao';
    this.allowEnemyFire = true;
    this.bandaged = false;
    this._setStage();
    combat.alertAll(player.position);
    this.medic.setWoundedAlly({ mesh: this._rao, pos: at(HIT.x, this._H(HIT.x, HIT.z), HIT.z), name: 'Lt. Rao', onRevived: () => this._startGun() });
  },

  /* He leads from where he lies: he keeps the gun's head down, the others go round it. */
  _startGun() {
    const { player, combat, checkpoints, hud } = this._ctx;
    this.phase = 'gun';
    this.covering = false;
    this.coverLeft = 9.5;
    this.shouts = 0;
    this.crawl = { from: this._rao.position.clone(), t: 0 }; // Out to the side of the rock
    this._setStage();
    checkpoints.captureSnapshot('cp-gun', player, combat, this.getCheckpointData());
    hud.queueSubtitle(RAO, 'Good. Now listen. I can see that gun from here, and I will keep its head down. Havildar, go left with Negi. Arjun, go right. Move when I fire.', 7.4);
    hud.queueSubtitle(THAPA, 'You heard the sahib.', 2);
    hud.showToast('[N] sends Thapa and Negi round the left', 3.6);
  },

  /* First light on the captured post, the signal from the top, and the page without a name on it. */
  _playEnding(ctx) {
    if (this.endingTriggered) return;
    this.endingTriggered = true;
    this.phase = 'ending';
    this.orders.setEnabled(false);
    this.flare.out();
    const { audio, combat, player } = ctx;
    combat.clearMortars();
    for (const e of combat.enemies) if (e.alive) e.mesh.visible = false; // Whoever is left has run
    const { thapa, rao, negi, rawat } = this._team;
    const y = this._H(SECOND.x, SECOND.z);
    const edge = this._H(10, 0);
    const topY = this._H(FLAG.x, FLAG.z);
    this._flag.visible = true;
    [[1.9, 1.8, 1.3], [1.2, -2.2, 1.9], [2.6, 4.4, 1.1]].forEach(([dx, dz, yaw], i) => this._put(this._onTop[i], FLAG.x + dx, FLAG.z + dz, yaw, i ? 'idle' : 'wave'));
    // Rao sits against the side of the bunker, facing the morning
    this._put(rao.mesh, 6.9, -56.8, 1.17, 'wounded');
    this._put(this._imran, 8.5, -57.9, -0.97, 'radio');
    this._put(player.mesh, 8.6, -55.7, -2.2, 'crouch');
    this._put(thapa.mesh, 7.6, -54.2, 3.0);
    this._put(negi.mesh, 1.2, -52.4, -0.6, 'crouch');
    this._put(rawat.mesh, -1.6, -54.6, -1.2, 'crouch');

    this._playScene(ctx, [
      {
        duration: 8.0,
        fov: 42,
        fromPos: at(9.8, y + 1.5, -54.4),
        toPos: at(9.6, y + 1.35, -54.8),
        fromLook: at(7.7, y + 0.85, -57.4),
        toLook: at(7.7, y + 0.85, -57.4),
        speaker: IMRAN,
        text: 'Did you hear that, sir? “Yeh dil maange more!” That is Batra sahib’s signal. Both companies are on the top, and they have not lost one man.',
        onStart: () => {
          audio.play('radioCall');
          this._put(thapa.mesh, 5.6, -53.6, 2.6);
          this._put(player.mesh, 11.6, -57.6, -1.4, 'crouch');
        },
        onUpdate: (_t, lt) => this._turnLight(0.62 + 0.14 * smoothstep(lt, 0, 8)),
      },
      {
        duration: 7.0,
        fov: 34,
        fromPos: at(9.5, y + 1.05, -55.2),
        toPos: at(9.1, y + 0.95, -55.4),
        fromLook: at(6.9, y + 0.62, -56.7),
        toLook: at(6.9, y + 0.62, -56.7),
        speaker: RAO,
        text: 'Battalion, this is Rao. Both posts on the east shoulder are ours. One man wounded, and not badly. It is me.',
        onUpdate: (_t, lt) => this._turnLight(0.76 + 0.12 * smoothstep(lt, 0, 7)),
      },
      {
        duration: 5.4,
        fov: 14,
        fromPos: at(-15, y + 2.2, -47),
        toPos: at(-16, y + 2.4, -47),
        fromLook: at(FLAG.x, topY + 1.6, FLAG.z),
        toLook: at(FLAG.x, topY + 2.4, FLAG.z),
        speaker: ARJUN,
        text: 'There is the flag, ustad. I will put that in my letter.',
        onUpdate: (_t, lt) => this._turnLight(0.88 + 0.12 * smoothstep(lt, 0, 5)),
      },
      {
        duration: 7.4,
        fov: 36,
        fromPos: at(11.4, y + 1.35, -53.2),
        toPos: at(11.0, y + 1.2, -53.5),
        fromLook: at(8.7, y + 0.95, -54.8),
        toLook: at(8.7, y + 0.92, -54.8),
        speaker: THAPA,
        text: 'Five went up, and five are going down. That is how I like a page.',
        onStart: () => {
          this._turnLight(1);
          this._put(thapa.mesh, 8.7, -54.9, 1.0, 'write');
          this._put(player.mesh, 10.2, -56.4, -0.6, 'crouch');
          this.notebook.open('Point 5140, 20 June 1999');
        },
        onUpdate: (_t, lt) => this.notebook.writeOver([['Five up. Five down.', '']], lt, 1.2),
      },
      {
        duration: 7.6,
        fov: 46,
        fromPos: at(9.8, edge + 2.0, -4.6),
        toPos: at(9.7, edge + 2.05, -4.2),
        fromLook: at(11, edge - 5, 60),
        toLook: at(8.5, edge - 5, 60),
        speaker: IMRAN,
        text: 'Look down there. The big one, with a gun hanging under it. They are bringing everything up the valley now.',
        onStart: () => {
          this.notebook.close();
          this._put(this._imran, 8, 0.4, 0.2, 'point');
          this._put(player.mesh, 11.6, 0.2, -0.1);
        },
        onUpdate: (_t, lt) => this._mi26.fly(at(86, edge - 7, 116), at(-58, edge - 4, 126), lt, 9),
      },
      {
        duration: 6.2,
        fov: 46,
        fromPos: at(8.4, y + 1.05, -52.6),
        toPos: at(8.5, y + 1.0, -52.9),
        fromLook: at(8.0, y + 1.6, -56.8),
        toLook: at(8.1, y + 1.95, -56.8),
        speaker: RAO,
        text: 'For that one. Tiger Hill. From up there they can still count every truck on our road.',
        onStart: () => {
          this._put(thapa.mesh, 9.8, -57.2, Math.PI + 0.2);
          this._put(player.mesh, 11.0, -56.4, Math.PI, 'crouch');
          this._imran.visible = false;
        },
      },
      {
        duration: 6.0,
        fov: 38,
        fromPos: at(9.9, y + 1.2, -58.9),
        toPos: at(9.75, y + 1.15, -58.6),
        fromLook: at(7.9, y + 0.85, -56.0),
        toLook: at(7.9, y + 0.85, -56.0),
        speaker: THAPA,
        text: 'There was no senior officer beside you last night, sahib. Nobody noticed.',
        onStart: () => {
          this._put(thapa.mesh, 8.9, -55.3, -2.3, 'crouch');
          player.mesh.visible = false;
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
    const { player, hud, combat, cutscene } = ctx;
    this.time += dt;
    this.air.update(dt);
    if (this._flag.visible) this._flag.userData.wave?.(this.time);
    this._updateBattle(dt);
    this._posePeople(dt, cutscene.active, player);
    this.altitude.update(dt, { baseFeet: 15200, feetPerMeter: 46, active: !cutscene.active });
    if (cutscene.active) return;
    this._turnLight(this.light + ((LIGHT[this.phase] ?? this.light) - this.light) * Math.min(1, dt * 0.05));

    this._first.update(dt, player, combat, false);
    this._second.update(dt, player, combat, (this.phase === 'rao' || this.phase === 'gun') && !this.covering);
    for (const nest of [this._first, this._second]) {
      nest.ring.visible = nest.alive && (nest === this._first ? this.phase === 'posts' : this.phase === 'gun');
      nest.ring.scale.setScalar(1 + Math.sin(this.time * 4.5) * 0.08);
      if (nest.alive && nest.crew.length && !nest.manned) this._silence(nest, false);
    }

    let prompt = this.ropes.update(dt);
    this._fence(player);
    const { phase } = this;
    if (phase === 'climb') this._updateClimb(ctx);
    else if (phase === 'posts') prompt = this._updatePosts(dt, ctx) || prompt;
    else if (phase === 'gun') prompt = this._updateGun(dt, ctx) || prompt;
    if (cutscene.active) return;
    const dressing = this.medic.update(dt);
    if (this.phase === 'rao') this._updateRao(ctx);
    this.orders.update(dt, player, this._H);
    hud.setPrompt(prompt || dressing);
  },

  _updateClimb({ player, hud, compass }) {
    const rope = ROPES[this.up];
    compass.setObjective({ label: 'ROPE', x: rope.x, z: rope.bot });
    hud.setObjective(this.up ? 'Cross the ledge to the second rope' : 'Climb the east face on the rope', `ROPE: ${this.up + 1} OF 2`);
    if (!this.greeted && player.position.z < 80) {
      this.greeted = true;
      hud.queueSubtitle(NEGI, 'The Havildar and I put the pegs in last night. If they hold me, they will hold you.', 4.4);
    }
  },

  _updatePosts(dt, ctx) {
    const { player, input, hud, combat, compass } = ctx;
    const unseen = !this.allowEnemyFire;
    if (unseen && this._noticed(player, combat)) this._alarm();
    compass.setObjective({ label: 'FIRST POST', x: FIRST.x, z: FIRST.z });
    const left = this._firstMen.filter((e) => e.alive).length + (this._first.manned ? 1 : 0);
    hud.setObjective(unseen ? 'Get behind the first post. They are looking the other way' : 'Silence the first post', `ENEMY: ${left}`);
    const state = this._first.handGrenade(dt, player, input);
    if (state === 'done') this._silence(this._first, true);
    if (!this._first.alive && !this._firstMen.some((e) => e.alive)) this._openSecond(ctx);
    return state === 'done' ? '' : state;
  },

  _updateRao({ player, hud, compass }) {
    compass.setObjective({ label: 'RAO', x: HIT.x, z: HIT.z });
    hud.setObjective('Get to Rao and dress his leg. Keep the rocks between you and the gun');
    if (this.bandaged || this.medic.reviveProg < 0.1 || player.dead) return;
    this.bandaged = true;
    hud.queueSubtitle(ARJUN, 'Press first, then tie. In that order. Hold still, sir.', 3);
  },

  _updateGun(dt, ctx) {
    const { player, input, hud, combat, compass, audio } = ctx;
    if (this.crawl) {
      const c = this.crawl;
      c.t = Math.min(1, c.t + dt / 2.2);
      const x = c.from.x + (FIRING.x - c.from.x) * c.t, z = c.from.z + (FIRING.z - c.from.z) * c.t;
      this._rao.position.set(x, this._H(x, z), z);
      const turn = AIM - this._rao.rotation.y;
      this._rao.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 5);
      this._rao.userData.stance = c.t < 1 ? 'proneCrawl' : 'prone';
      if (c.t >= 1) this.crawl = null;
    }

    const { alive } = this._second;
    this.coverLeft -= dt;
    if (this.coverLeft <= 0) {
      this.covering = !this.covering;
      this.coverLeft = this.covering ? 5 : between(4.5, 6);
      this.nextRound = 0;
      if (this.covering && alive && this.shouts < 2) hud.queueSubtitle(RAO, this.shouts++ ? 'Again. Go!' : 'Now! Go!', 1.6);
    }
    if (this.covering && alive) this._raoFires(dt, combat, audio);

    const left = this._secondMen.filter((e) => e.alive).length;
    compass.setObjective({ label: 'SECOND POST', x: SECOND.x, z: SECOND.z });
    hud.setObjective('Go round the second post while Rao fires at its gun', !alive ? `THE GUN IS SILENT · ENEMY: ${left}` : this.covering ? 'RAO IS FIRING: MOVE' : 'THE GUN IS FIRING: STAY DOWN');
    const state = this._second.handGrenade(dt, player, input);
    if (state === 'done') this._silence(this._second, true);
    if (!this._second.alive && left === 0) this._playEnding(ctx);
    return state === 'done' ? '' : state;
  },

  /* Three rounds a second at the slot of the bunker. */
  _raoFires(dt, combat, audio) {
    this.nextRound -= dt;
    if (this.nextRound > 0) return;
    this.nextRound = 0.34;
    const from = this._rao.userData.muzzlePoint.getWorldPosition(at(0, 0, 0));
    const aim = this._second.at(between(-0.7, 0.7), 1.3, between(1.1, 1.7));
    combat.ballistics.fire({ origin: from, direction: aim.sub(from).normalize(), speed: 205, damage: 1, gravityScale: 0.2, owner: 'friendly', color: 0xffe885, effectiveRange: 100, maxDist: 120 });
    audio.play('shotInsas', { pos: from, vol: 0.8 });
  },

  /* ---------------------------------------------------------------- checkpoints */

  getCheckpointData() {
    return { phase: this.phase, up: this.up, greeted: this.greeted, known: this.allowEnemyFire, dressings: this.medic.charges };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    const { combat } = this._ctx;
    this.phase = data.phase || 'climb';
    this.up = data.up || 0;
    this.greeted = !!data.greeted;
    this.allowEnemyFire = !!data.known;
    this.endingTriggered = false;
    this.crawl = null;
    this.shownLight = -1;
    this._turnLight(LIGHT[this.phase] ?? LIGHT.climb);
    this.flare.out();
    this.battle.clear();
    this.notebook.close();
    this.briefingMap.hideCutsceneOverlay();
    combat.clearMortars();
    this.medic.setWoundedAlly(null);
    this.medic.setCharges(data.dressings ?? 3);
    this.altitude.reset();
    const later = this.phase === 'rao' || this.phase === 'gun';
    this._first.restore(!later, combat);
    // Before the first post falls nobody is at the second
    this._second.bindCrew(combat);
    this._second.restore(true, combat);
    this._secondMen = combat.enemies.filter((e) => e.id.startsWith('p51-b'));
    if (this.phase === 'rao') this._startRao();
    else this._setStage();
    if (this.phase === 'gun') {
      this.covering = false;
      this.coverLeft = 4;
      this.shouts = 0;
    }
  },

  dispose() {
    const { squad, player } = this._ctx || {};
    squad?.setStealthMode(false);
    if (player) player.mesh.userData.stance = null;
    for (const part of ['air', 'ropes', 'orders', 'medic', 'altitude', 'briefingMap', 'notebook']) {
      this[part]?.dispose();
      this[part] = null;
    }
    this._firstMen = [];
    this._secondMen = [];
    this._people = [];
    this._onTop = [];
    this._ropes = [];
    this._team = null;
    for (const key of ['_ctx', '_H', 'flare', 'battle', 'crawl', '_chetak', '_mi26', '_first', '_second', '_flag', '_kit', '_rao', '_imran']) this[key] = null;
  },
};
