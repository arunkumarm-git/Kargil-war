/* Extra 1: The Borrowed Uniform (late June 1999, fictional)
   Major Kabir Sen sends Arjun into the depot that feeds the enemy guns:
   - stalk a lone sentry, take his uniform (stealth.js) and bluff past the gate (disguise.js)
   - at the door one guard sees through it; the other warns HQ, and a countdown starts
   - three connected tunnels, one of them right: follow the red telephone wire (extra1-depot.js)
   - find the plan, set the charges, leave by the back tunnel
   - walk away in slow motion while the hill goes up (big-blast.js)
   The stolen plan is what starts Extra 2. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, disposeObject, placeOnTerrain } from '../core/model-loader.js';
import { StealthFeature } from '../features/stealth.js';
import { DisguiseFeature } from '../features/disguise.js';
import { MissionTimer } from '../features/mission-timer.js';
import { BigBlast } from '../features/big-blast.js';
import { BriefingMap } from '../features/briefing-map.js';
import { InteractiveScene } from '../features/interactive-scene.js';
import { Actor, Gunfire } from './ch01-sheepfold.js';
import { EXIT_X, FLOOR, NORTH, buildDepot, colX, depotHeight, roomAt, rowZ } from './extra1-depot.js';

const ARJUN = 'Sepoy Arjun Singh';
const THAPA = 'Havildar Thapa';
const RAO = 'Lt. Sameer Rao';
const MAJOR = 'Major Kabir Sen';
const SENTRY = 'Enemy Sentry';
const GUARD = 'Enemy Guard';
const HQ = 'Enemy HQ (Radio)';

const TIME = { standard: 270, kargil: 225 }; // Seconds before the relief company arrives
const FUSE = 50;
const FULL = { minX: -31, maxX: 26, minZ: -112, maxZ: 84 };
const INSIDE = ['inside', 'armed', 'escape'];

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const inHill = (x, z) => z > NORTH - 9 && z < 9 && x > -47 && x < 35;

const GRID = `
  <defs><pattern id="x1-grid" width="34" height="34" patternUnits="userSpaceOnUse"><path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(170,190,220,0.14)" stroke-width="0.9"/></pattern></defs>
  <rect width="680" height="390" fill="#1b2230"/><rect width="680" height="390" fill="url(#x1-grid)"/>`;

const DEPOT_SVG = `${GRID}
  <g fill="none" stroke="rgba(170,190,220,0.3)" stroke-width="1.2">
    <path d="M 130 210 Q 340 40, 550 210"/><path d="M 170 205 Q 340 85, 510 205"/><path d="M 215 200 Q 340 125, 465 200"/>
  </g>
  <rect x="310" y="196" width="60" height="22" fill="#10151e" stroke="#ff7a52" stroke-width="1.8"/>
  <text x="380" y="212" font-family="monospace" font-size="11" fill="#ffc4b0" font-weight="bold">DEPOT 9</text>
  <text x="290" y="162" font-family="monospace" font-size="11" fill="#ffd9a0">TUNNELS: UNKNOWN</text>
  <path d="M 120 268 H 318 M 362 268 H 560" stroke="#c7ced8" stroke-width="2" stroke-dasharray="3 6"/>
  <text x="566" y="272" font-family="monospace" font-size="10" fill="#c7ced8">WIRE</text>
  <circle cx="262" cy="306" r="7" fill="#ff7a52"/><text x="150" y="311" font-family="monospace" font-size="10" fill="#ffc4b0">LONE SENTRY</text>
  <path d="M 345 364 Q 300 330, 270 312 M 275 298 Q 320 284, 340 270 L 340 224" fill="none" stroke="#8fd3a6" stroke-width="2.6" stroke-dasharray="7 5"/>
  <text x="358" y="368" font-family="monospace" font-size="10" fill="#bff0cf" font-weight="bold">YOU</text>
  <path d="M 380 100 L 430 52" fill="none" stroke="#8fd3a6" stroke-width="2" stroke-dasharray="4 4"/>
  <text x="438" y="52" font-family="monospace" font-size="10" fill="#bff0cf">MEET HERE AFTER</text>`;

const PLAN_SVG = `
  <rect width="680" height="390" fill="#e2d3ae"/>
  <g fill="none" stroke="rgba(96,74,46,0.4)" stroke-width="1.2"><path d="M 20 90 Q 340 30, 660 90"/><path d="M 20 130 Q 340 80, 660 130"/><path d="M 20 340 Q 340 300, 660 340"/></g>
  <rect x="270" y="196" width="140" height="74" fill="none" stroke="#33402a" stroke-width="2.4"/>
  <text x="283" y="238" font-family="monospace" font-size="12" fill="#33402a" font-weight="bold">INDIAN BASE</text>
  <circle cx="340" cy="233" r="66" fill="none" stroke="#a3261b" stroke-width="3"/>
  <g stroke="#a3261b" stroke-width="3" fill="none"><path d="M 190 90 L 292 184"/><path d="M 340 62 L 340 164"/><path d="M 490 90 L 388 184"/><path d="M 278 176 L 292 184 L 288 168 M 334 150 L 340 164 L 346 150 M 402 176 L 388 184 L 392 168"/></g>
  <text x="54" y="300" font-family="monospace" font-size="11" fill="#7c1f16">ROAD: MORTARS</text>
  <text x="470" y="300" font-family="monospace" font-size="11" fill="#7c1f16">HELIPAD: MORTARS</text>
  <text x="196" y="366" font-family="monospace" font-size="15" fill="#7c1f16" font-weight="bold">FALCON · 1600 HRS · NO SURVIVORS</text>`;

export default {
  id: 'extra-borrowed-uniform',
  label: 'EXTRA 1',
  title: 'The Borrowed Uniform',
  date: 'Late June 1999',
  atmosphere: 'night',
  fogDensityOverride: 0.0062,
  windLevel: 0.05,
  windFreq: 360,
  allowEnemyFire: false,
  endingLine: 'Falcon is not a place. Falcon is a man, and he lands at our base tomorrow.',
  historicalNote:
    'This extra mission is fictional. Depot 9, Major Kabir Sen and General Khanna are invented and do not depict real people, places or events of the Kargil War.',

  surfaceAt: (x, z) => (roomAt(x, z) ? 'road' : null),

  /* ================================================================== setup */
  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, featureHud, input, audio } = ctx;
    this._ctx = ctx;
    this._easy = ctx.difficulty === 'standard';
    this.phase = 'intro'; // intro | stalk | gate | yard | inside | armed | escape | ending | done
    this.time = 0;
    this.found = []; // Documents found
    this.charges = []; // Charges set
    this.lostTime = 0; // Seconds the enemy gains from mistakes
    this.heardPassword = false;
    this._busy = false; // A scene is starting or running
    this.allowEnemyFire = false;

    const low = quality === 'low';
    const land = KargilGraphics.terrain(300, 40, low ? 128 : quality === 'high' ? 200 : 160, {
      snowLine: 24,
      erosionSteps: low ? 5 : 10,
      heightFn: depotHeight,
      usePbr: !low,
      crags: { ...FULL, height: 11, quiet: inHill },
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._H = H;
    atmosphere.apply('night', { heightAt: H, quality, fogDensityOverride: this.fogDensityOverride, fogBaseY: 2 });
    this._gloom = 0; // 1 inside the tunnels

    const rockMat = KargilGraphics.rockMaterial(24, !low);
    const clear = (x, z) => inHill(x, z) || (z < 32 && z > 0 && Math.abs(x) < 26) || (z < NORTH && Math.abs(x - EXIT_X) < 6) || (z > 70 && Math.abs(x) < 9);
    world.add(KargilGraphics.horizonPeaks(330, 140));
    world.add(KargilGraphics.screeRocks(H, low ? 110 : 260, 190, clear));
    world.add(KargilGraphics.crags(H, { inner: FULL, area: 290, n: low ? 14 : 40, mat: rockMat, exclude: inHill }));

    const obstacles = [];
    this.depot = buildDepot({ world, H, obstacles, rockMat, quality });
    // Rocks to creep between on the way down, and at the meeting point
    for (const [x, z, r] of [[-3, 63, 1.5], [6, 57, 1.8], [-11, 57.5, 1.6], [-20, 52, 1.9], [-3.5, 50, 1.4], [-18.5, 43.5, 1.5], [9, 45, 1.7], [-9, 38, 1.4], [14, 60, 2], [-22, 64, 2], [EXIT_X + 6, -96, 2.1], [EXIT_X - 7, -98, 1.9]]) {
      const rock = placeOnTerrain(KargilGraphics.boulder(r, rockMat), H, x, z, x * 0.4, r * 0.22);
      world.add(rock);
      obstacles.push({ x, z, r: r * 0.85, h: r * 1.1, y: H(x, z), blocksLOS: true, material: 'rock', mesh: rock });
    }

    // The major's post in the rocks above the depot
    for (const [kind, x, z, ry] of [['tent', 8.6, 80, -0.6], ['radio', 5.7, 76.6, 0.5], ['crate', 6.4, 77.2, 0.2]]) world.add(placeOnTerrain(createAsset(kind), H, x, z, ry));
    this._team = {};
    for (const [who, x, z, look] of [['major', 1.9, 76.4, [0, 74]], ['rao', 3.9, 77.6, [0, 74]], ['thapa', -2.2, 76.6, [0, 74]], ['imran', 5.0, 75.6, [0, 74]]]) {
      const mesh = createSoldier(who, who === 'thapa' ? 'slr' : 'insas');
      world.add(mesh);
      this._team[who] = new Actor(mesh, H, audio);
      this._team[who].pose = 'idle';
      this._team[who].place(x, z, v(look[0], H(...look) + 1.3, look[1]));
    }

    // Walls of the tunnels are solid for grenades too; roofs have no cylinder
    this._bounds = { ...FULL };
    player.configureWorld({ heightAt: H, obstacles, bounds: this._bounds, maxHealth: 100, magSize: 20, reserve: 100, grenades: 3 });
    player.reset({ x: 0, z: 74, yaw: 0 });
    const props = obstacles.filter((o) => !o.isRoof && o.r < 1.19); // Not the walls: nobody hides against those
    const coverNodes = combat.autoCoverFromObstacles(props, 1).filter((n) => roomAt(n.x, n.z));
    squad.configure({ heightAt: H, obstacles, coverNodes });
    physics.configure({
      heightAt: H,
      obstacles: obstacles.filter((o) => !o.isRoof),
      onExplosion: (pos, radius, dmg) => combat.applyExplosionDamage(pos, radius, dmg, player),
    });
    combat.configure({ heightAt: H, obstacles, coverNodes, reinforcementSpawns: [], maxReinforcementWaves: 0 });
    combat.setDifficulty(ctx.difficulty || 'kargil');
    this._spawnEnemies(combat);

    /* Features */
    this.stealth = new StealthFeature(featureHud, player, input, hud, audio);
    this.stealth.configure({
      onSpotted: () => this._fail(ctx, 'The sentry shouted. The whole depot is awake.'),
      onTakedown: () => this._takeUniform(ctx),
    });
    this.disguise = new DisguiseFeature(featureHud, player, combat, audio);
    this.disguise.onBlown = () => this._fail(ctx, 'They saw through the disguise.');
    this.timer = new MissionTimer(featureHud, audio);
    this.timer.onExpire = () => {
      if (this.phase === 'escape') this._blownUp(ctx);
      else this._fail(ctx, 'The relief company reached the depot and sealed the tunnels.');
    };
    this.blast = new BigBlast(world, combat, audio, H);
    this.briefingMap = new BriefingMap(featureHud, input, audio);

    /* Things to search and places for charges */
    const spot = (id, c, r, label, extra) => ({ id, label, x: colX(c), z: rowZ(r), hold: 0, ...extra });
    this._papers = [
      spot('log', 21.2, 13.4, 'Read the radio log', { line: 'The radio log. “Falcon lands at sixteen hundred.” So Falcon is a person.' }),
      spot('photos', 25.6, 8.9, 'Force the filing cabinet', { line: 'Photographs of our own base. The helipad, the road, the bunker. Someone has been watching us for weeks.' }),
      spot('map', 22.4, 10.7, 'Study the map table', { line: 'Every gun they have, pointed at one small base.' }),
    ];
    this._mounts = [
      spot('fuel', 24.4, 13.2, 'Set a charge on the fuel drums'),
      spot('hoist', 18.5, 8.9, 'Drop a charge down the shell hoist'),
    ];
    for (const m of this._mounts) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.24), new THREE.MeshStandardMaterial({ color: 0x4a4a33, roughness: 0.8 }));
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3322 }));
      led.position.y = 0.13;
      box.add(led);
      box.position.set(m.x, FLOOR + (m.id === 'fuel' ? 1.02 : 0.95), m.id === 'fuel' ? rowZ(13.6) : m.z);
      box.visible = false;
      world.add(box);
      m.mesh = box;
      m.led = led;
    }

    checkpoints.add({ id: 'cp-x1-start', label: 'Above the depot', x: 0, z: 74, heightAt: H, isStart: true });
    hud.setChapterMeta('EXTRA 1 · THE BORROWED UNIFORM', 'Depot 9, late June 1999', '');
    compass.setObjective({ label: 'LONE SENTRY', x: -12, z: 47 });
    this._playBriefing(ctx);
  },

  _spawnEnemies(combat) {
    const add = (id, role, x, z, ry, extra = {}) => {
      const e = combat.spawnEnemy({ id, role, x, z, ry, range: 34, ...extra });
      e.ignoreGlobalAlert = true; // Each group is woken by _wakeGroups
      return e;
    };
    this._sentry = add('x1-sentry', 'rifleman', -14, 49, 0, { patrolPoints: [{ x: -15, z: 49 }, { x: -7.5, z: 46 }, { x: -14.5, z: 41.5 }] });

    const officer = add('x1-officer', 'caller', 7, 21, Math.PI, { patrolPoints: [{ x: 7, z: 21 }, { x: 4, z: 7 }, { x: -6, z: 6 }, { x: -3, z: 20 }] });
    officer.knowsFaces = true;
    this._officer = officer;
    this._outside = [
      add('x1-gate-a', 'rifleman', -1.9, 26.9, 0),
      add('x1-gate-b', 'rifleman', 2.5, 26.4, 0),
      add('x1-fire-a', 'rifleman', -10.6, 14.6, Math.PI / 2),
      add('x1-fire-b', 'flanker', -8.4, 12.3, 0),
      add('x1-truck', 'rifleman', 9.2, 12.6, 0.6),
      add('x1-door-a', 'rifleman', -3.4, 1.9, 0.3),
      add('x1-door-b', 'rifleman', 3.4, 1.9, -0.3),
      officer,
    ];

    // The right tunnel is nearly empty; the others are not
    const S = 0, W = -Math.PI / 2, E = Math.PI / 2;
    const at = (c, r) => [colX(c), rowZ(r)];
    this._groups = {
      east: [add('x1-east-1', 'rifleman', ...at(32.4, 20), S)],
      ammo: [
        add('x1-ammo-1', 'gunner', ...at(21.4, 19.6), S),
        add('x1-ammo-2', 'rifleman', ...at(17.6, 21.6), E),
        add('x1-ammo-3', 'rifleman', ...at(25.4, 21.4), W),
        add('x1-ammo-4', 'flanker', ...at(24.6, 19), S),
      ],
      barracks: [
        add('x1-bar-1', 'rifleman', ...at(6.4, 24.4), S),
        add('x1-bar-2', 'flanker', ...at(8.6, 21.6), S),
        add('x1-bar-3', 'rifleman', ...at(4.6, 19.6), E),
        add('x1-bar-4', 'gunner', ...at(7.4, 17.2), S),
        add('x1-bar-5', 'flanker', ...at(4.2, 22.4), E),
      ],
      west: [
        add('x1-west-1', 'gunner', ...at(6.5, 11.4), S),
        add('x1-west-2', 'rifleman', ...at(13.4, 11.9), W),
      ],
      command: [
        add('x1-cmd-1', 'rifleman', ...at(24.2, 11.4), E),
        add('x1-cmd-2', 'flanker', ...at(20.2, 9.4), W),
      ],
      back: [
        add('x1-back-1', 'rifleman', ...at(23.4, 4.6), W),
        add('x1-back-2', 'flanker', ...at(26.4, 4.4), W),
        add('x1-back-3', 'rifleman', ...at(26.6, 1.2), S),
      ],
    };
    this._notice = {};
  },

  /* ================================================================== story scenes */
  _playBriefing(ctx) {
    const { cutscene, hud, checkpoints, player, combat, audio } = ctx;
    const y = this._H(0, 75);
    const map = this.briefingMap;
    player.mesh.rotation.y = Math.atan2(1.9, 2.4); // Facing the major
    const shot = (o) => ({ fov: 44, ...o, toPos: o.toPos || o.fromPos, toLook: o.toLook || o.fromLook });
    cutscene.play(
      [
        shot({
          duration: 6.5, fov: 48,
          fromPos: v(-7, y + 5.5, 86), toPos: v(-4, y + 4.2, 81),
          fromLook: v(0, FLOOR + 5, 5), toLook: v(0, FLOOR + 3, 5),
          speaker: MAJOR,
          text: 'That is Depot Nine. Every shell that lands on our highway comes out of that hill.',
        }),
        shot({
          duration: 6,
          fromPos: v(3.4, y + 1.9, 72.6), toPos: v(3.0, y + 1.8, 73.2),
          fromLook: v(2.0, y + 1.45, 76.4),
          speaker: MAJOR,
          text: 'Now their radio repeats one word, day and night. Falcon. Something big is planned, and I need a man inside to find out what.',
          onStart: () => { this._team.major.pose = 'point'; },
        }),
        shot({
          duration: 3.4, fov: 40,
          fromPos: v(1.4, y + 1.8, 74.4), toPos: v(1.7, y + 1.75, 74.8), fromLook: v(3.9, y + 1.5, 77.6),
          speaker: RAO, text: 'They check every man at the gate, sir.',
          onStart: () => { this._team.major.pose = 'idle'; },
        }),
        shot({
          duration: 4.4, fov: 40,
          fromPos: v(-0.9, y + 1.75, 73.2), toPos: v(-1.1, y + 1.7, 73.7), fromLook: v(-2.2, y + 1.5, 76.6),
          speaker: THAPA, text: 'At midnight a tired guard checks the uniform, sahib. Never the face.',
        }),
        shot({
          duration: 7.5,
          fromPos: v(-1.4, y + 2.0, 78.6), toPos: v(-0.9, y + 1.9, 78), fromLook: v(0, y + 1.45, 74),
          speaker: MAJOR,
          text: 'Sepoy Arjun Singh. You keep your head when others lose theirs. Take a sentry’s uniform, find that plan, and leave nothing of the hill behind you.',
          onStart: () => map.showCutsceneOverlay({
            kicker: 'DEPOT 9 · LATE JUNE 1999 · MIDNIGHT',
            title: 'THE BORROWED UNIFORM',
            svgInner: DEPOT_SVG,
            steps: [
              'Creep up on the lone sentry <strong>[C]</strong> and take his uniform <strong>[E]</strong>.',
              'Walk in like you belong there. <strong>Do not run, crouch or aim.</strong>',
              'Find the plan, set the charges, leave by another way.',
            ],
          }),
        }),
        shot({
          duration: 3, fov: 38,
          fromPos: v(-0.2, y + 1.75, 77.0), toPos: v(-0.1, y + 1.7, 76.6), fromLook: v(0, y + 1.5, 74),
          speaker: ARJUN, text: 'Yes, sir. And if they catch me?',
          onStart: () => map.hideCutsceneOverlay(),
        }),
        shot({
          duration: 3.6, fov: 38,
          fromPos: v(1.2, y + 1.8, 73.0), toPos: v(1.3, y + 1.75, 73.5), fromLook: v(1.9, y + 1.5, 76.4),
          speaker: MAJOR, text: 'Then tonight we never met. So do not get caught.',
        }),
        shot({
          duration: 5,
          fromPos: v(1.9, y + 1.8, 73.4), toPos: v(2.4, y + 1.7, 73.8), fromLook: v(5.0, y + 1.45, 75.6),
          speaker: 'Imran', text: 'Arjun, one thing from a radio man. Every command room has a telephone. Find the wire, follow the wire.',
          onStart: () => audio.play('radio'),
        }),
      ],
      {
        onComplete: () => {
          map.hideCutsceneOverlay();
          this._setPhase('stalk');
          checkpoints.captureSnapshot('cp-x1-start', player, combat, this.getCheckpointData());
          hud.queueSubtitle(THAPA, 'He walks alone, down by the rocks. Stay low and come from behind.', 3.8);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  /* Runs an interactive scene; done() also runs when it is skipped. */
  _play(ctx, script, done, onTick = null, onEnd = null) {
    const { featureHud, camera, input, hud, audio, player, cutscene } = ctx;
    this._busy = true;
    const s = new InteractiveScene({ mountEl: featureHud, camera, input, hud, audio, player, heightAt: this._H, patience: this._easy ? 1.4 : 1 });
    s.onTick = onTick;
    s.onDispose = (completed) => {
      this._busy = false;
      onEnd?.(completed);
    };
    cutscene.runScene(s, script, () => {
      done();
      input.requestPointerLock();
    });
  },

  _placePlayer(ctx, x, z, yaw) {
    const p = ctx.player;
    p.position.set(x, this._H(x, z), z);
    p.velocity.set(0, 0, 0);
    p.yaw = yaw;
    p.pitch = 0.12;
    p.bodyYaw = yaw + Math.PI;
    p.crouchToggled = p.proneToggled = false;
    p.mesh.position.copy(p.position);
    p.mesh.rotation.set(0, p.bodyYaw, 0);
    p.mesh.userData.setPose('idle', 0, 0.1);
  },

  _wear(player, outfit) {
    if (this._outfit === outfit) return;
    this._outfit = outfit;
    const old = player.mesh;
    player.rebuildMesh(outfit);
    if (old !== player.mesh) disposeObject(old);
  },

  _takeUniform(ctx) {
    const { player, checkpoints, combat, hud } = ctx;
    const { x, z } = this._sentry.mesh.position;
    if (!this.heardPassword) {
      this.heardPassword = true;
      hud.showToast('A note in his pocket: “Password: CHINAR”', 4);
    }
    this._play(ctx, async (s) => {
      await s.fade(1, 0.6);
      this._sentry.mesh.visible = false;
      this._wear(player, 'disguise');
      this._placePlayer(ctx, x, z, 0);
      const me = player.mesh.position;
      s.view({ from: v(x + 1.6, me.y + 1.1, z - 3.4), to: v(x + 1.1, me.y + 1.6, z - 2.7), look: v(x, me.y + 1.4, z), time: 6, fov: 40 });
      await s.wait(0.5);
      await s.fade(0, 0.7);
      await s.say(ARJUN, 'His paybook says Rashid. Tonight, so do I.');
      s.view({ from: v(x + 1.4, me.y + 2.1, z + 3.2), look: v(0, FLOOR + 2, 26), fov: 46 });
      await s.say(ARJUN, 'Walk slowly. Stand straight. I live here.');
    }, () => {
      this._sentry.mesh.visible = false;
      this._setPhase('gate');
      this._placePlayer(ctx, x, z, Math.atan2(x, z - 30));
      checkpoints.captureSnapshot('cp-x1-uniform', player, combat, this.getCheckpointData());
      hud.showToast('Weapons slung. Walk to the gate and act normal', 3.4);
    }, (dt) => player.mesh.userData.setPose('idle', this.time, dt));
  },

  _gateScene(ctx) {
    const { player, checkpoints, combat, hud } = ctx;
    const [a, b] = this._outside;
    const me = new Actor(player.mesh, this._H, ctx.audio);
    me.pose = 'idle';
    me.gait = 'walk';
    let answer = null;
    this._play(ctx, async (s) => {
      me.place(-0.4, 31.4, v(-1.4, FLOOR + 1.4, 27)).run([[-0.6, 29.3]], 1.5);
      s.view({ from: v(3.4, FLOOR + 1.9, 31.6), to: v(2.7, FLOOR + 1.8, 31), look: v(-1.2, FLOOR + 1.4, 27.8), time: 5, fov: 44 });
      await s.say(GUARD, 'Halt! You are early, Rashid. Password.');
      s.view({ from: v(-2.7, FLOOR + 1.8, 26), to: v(-2.4, FLOOR + 1.75, 26.3), look: () => me.point(1.45), time: 6, fov: 38 });
      answer = await s.choice({
        prompt: 'He is looking at your uniform, not at your face.',
        time: 9,
        silent: 'none',
        options: [
          { id: 'falcon', label: '“Falcon.”' },
          { id: 'chinar', label: '“Chinar.”' },
          { id: 'deodar', label: '“Deodar.”' },
        ],
      });
      s.view({ from: v(1.5, FLOOR + 1.8, 29.9), look: v(-1.9, FLOOR + 1.5, 26.9), fov: 38 });
      if (answer === 'chinar') {
        await s.say(GUARD, 'Chinar. Go on, the tea is still hot. Watch out for the captain, he is in a mood.');
      } else if (answer === 'falcon') {
        await s.say(GUARD, 'Falcon? That word is for officers. Who told you about Falcon?');
        await s.say(ARJUN, 'Everyone is talking about it, brother. I am too cold to think.');
        await s.say(GUARD, 'Get inside. But I am telling the captain about this.');
      } else {
        await s.say(GUARD, 'That was yesterday’s word. What is wrong with you tonight?');
        await s.say(ARJUN, 'Three hours in that wind, brother. I have forgotten my own name.');
        await s.say(GUARD, 'Get inside, then. But I am writing this down.');
      }
      this.depot.barrier.rotation.z = 1.25;
      me.run([[0, 26.2]], 1.6);
      await s.wait(1.2);
    }, () => {
      if (answer !== 'chinar') {
        this.lostTime += 35;
        hud.showToast('He is suspicious. You will have less time inside', 3.6);
      }
      this._setPhase('yard');
      this._placePlayer(ctx, 0, 25.4, 0);
      checkpoints.captureSnapshot('cp-x1-yard', player, combat, this.getCheckpointData());
      hud.queueSubtitle(ARJUN, 'That is the captain, walking his rounds. He would know I am not one of his. Keep behind him.', 4.6);
    }, (dt) => {
      me.tick(dt);
      a.mesh.userData.setPose('idle', this.time, dt);
      b.mesh.userData.setPose('idle', this.time + 2, dt);
    });
  },

  _doorScene(ctx) {
    const { player, world, audio, physics, checkpoints, combat, hud } = ctx;
    const H = this._H;
    const F = FLOOR;
    const guns = new Gunfire(ctx, H);
    const actor = (role, weapon) => {
      const mesh = createSoldier(role, weapon);
      world.add(mesh);
      const a = new Actor(mesh, H, audio);
      a.pose = 'idle';
      a.gait = 'walk';
      return a;
    };
    const me = new Actor(player.mesh, H, audio);
    me.pose = 'idle';
    me.gait = 'walk';
    const guard = actor('enemy', 'insas');
    const operator = actor('caller', 'smg');
    const down = (who, from) => {
      if (who.dead) return;
      who.dead = true;
      const dir = who.pos.clone().sub(from.pos).setY(0).normalize().multiplyScalar(4.5);
      physics.spawnRagdoll(who.pos, who.mesh.rotation.y, dir, false, true, who.mesh);
    };
    let late = false;
    let hurt = 0;

    this._play(ctx, async (s) => {
      this.depot.frontDoor.visible = false;
      const gx = colX(20.6), gz = rowZ(30.6);
      const ox = colX(24.4), oz = rowZ(29.7);
      me.place(0, rowZ(37), v(gx, F + 1.4, gz)).run([[0, rowZ(33.4)]], 1.5);
      operator.place(ox, oz, v(ox, F + 1, rowZ(28)));
      guard.place(gx, gz, v(0, F + 1.4, rowZ(36)));
      s.view({ from: v(colX(18.4), F + 2.3, rowZ(29.2)), to: v(colX(18.8), F + 2.1, rowZ(29.6)), look: () => me.point(1.3), time: 5, fov: 50 });
      await s.wait(1.6);
      await s.say(GUARD, 'Rashid! Shut the door, you are letting the cold in.');
      s.view({ from: v(colX(23), F + 1.8, rowZ(32.6)), to: v(colX(22.7), F + 1.75, rowZ(32.2)), look: () => guard.point(1.45), time: 5, fov: 40 });
      await s.say(GUARD, 'Wait. That is my brother’s scarf. Where is my brother?');
      const lie = await s.choice({
        prompt: 'His hand moves to his rifle. Behind him, the operator looks up.',
        time: 5,
        silent: 'none',
        options: [
          { id: 'behind', label: '“Right behind you.”' },
          { id: 'asleep', label: '“Asleep at his post, as usual.”' },
          { id: 'cards', label: '“I won it from him at cards.”' },
        ],
      });
      if (lie === 'behind') {
        s.line(ARJUN, 'Right behind you.');
        guard.look = v(gx, F + 1.3, gz - 5);
        await s.wait(1.1);
      } else {
        s.line(GUARD, 'You are not one of us!');
        guard.pose = 'aim';
        guard.look = me.point();
        await s.wait(0.5);
      }
      guard.pose = 'aim';

      s.playAs('ARJUN', 'Strike before he shouts');
      me.gait = 'sprint';
      me.run([[gx + 0.6, gz + 0.9]], 6);
      s.timeScale = 0.3;
      s.view({ from: v(gx + 2.7, F + 1.5, gz + 1.6), to: v(gx + 2.4, F + 1.45, gz + 1.2), look: v(gx, F + 1.25, gz + 0.3), time: 2, fov: 44 });
      const quick = await s.qte({ key: 'KeyE', label: 'STRIKE', time: lie === 'behind' ? 1.9 : 1.15 });
      s.timeScale = 1;
      me.look = guard.point(1);
      if (!quick) {
        guns.burst(guard, me.point(1), { rounds: 2, spread: 0.4, friendly: false });
        hurt += 22;
        player.damage(this._easy ? 12 : 22, 0.4, guard.pos);
        if (!(await s.mash({ key: 'KeyE', label: 'WRESTLE THE RIFLE AWAY', count: this._easy ? 8 : 12, time: 3.6 }))) {
          player.damage(this._easy ? 10 : 18, 0.4, guard.pos);
        }
      }
      me.pose = 'throw';
      audio.play('takedown');
      await s.wait(0.2);
      down(guard, me);
      await s.wait(0.5);
      me.pose = 'aim';

      // The other one is already on the radio
      operator.pose = 'radio';
      me.look = operator.point(1.2);
      s.view({ from: v(gx - 1.5, F + 1.75, gz + 2.2), look: () => operator.point(1.2), fov: 36 });
      s.line('Enemy Operator', 'Headquarters! There is a man in our uniform! He is inside the depot!');
      await s.wait(0.9);
      late = (await s.target({ pos: () => operator.point(1.35), label: 'Operator', time: 2.4 })) !== 'hit';
      if (late) await s.wait(0.9);
      guns.burst(me, operator.point(1.1), { rounds: 3, spread: 0.2, sound: 'shotInsas' });
      await s.wait(0.25);
      down(operator, me);
      await s.wait(0.9);
      s.view({ from: v(ox - 1.3, F + 1.5, oz + 1.9), to: v(ox - 1.1, F + 1.35, oz + 1.3), look: v(ox, F + 0.9, rowZ(28.6)), time: 5, fov: 38 });
      audio.play('radioCall');
      await s.say(HQ, '[STATIC] Depot Nine, message received. Seal the doors. The relief company will be there in minutes.');
      this.depot.frontDoor.visible = true;
      audio.play('crateBreak');
      player.screenShake = 0.35;
      me.pose = 'idle';
      me.look = v(colX(21.5), F + 1.4, rowZ(24));
      s.view({ from: v(colX(21.8), F + 1.9, rowZ(33.5)), to: v(colX(21.6), F + 2.0, rowZ(32.6)), look: v(colX(21.5), F + 1.5, rowZ(26)), time: 6, fov: 62 });
      await s.say(ARJUN, 'Locked in. Three tunnels, and only one of them is quick. Think, Arjun. What did Imran say?');
    }, () => {
      if (late) this.lostTime += 20;
      if (hurt) player.health = Math.max(player.health, 60);
      this._setPhase('inside');
      this._placePlayer(ctx, 0, rowZ(31.6), 0);
      const seconds = Math.max(120, TIME[this._easy ? 'standard' : 'kargil'] - this.lostTime);
      this.timer.start(seconds, 'RELIEF COMPANY ARRIVES IN');
      checkpoints.captureSnapshot('cp-x1-inside', player, combat, this.getCheckpointData());
      hud.showToast('Find the command room', 3);
    }, (dt) => {
      me.tick(dt);
      guard.tick(dt);
      operator.tick(dt);
      guns.tick(dt);
    }, (completed) => {
      guns.dispose();
      for (const a of [guard, operator]) {
        if (completed && a.dead) continue; // They lie where they fell
        world.remove(a.mesh);
        disposeObject(a.mesh);
      }
    });
  },

  _planFound(ctx) {
    const { cutscene, hud, checkpoints, player, combat, audio } = ctx;
    this._busy = true;
    const x = colX(22.4), z = rowZ(10.7), F = FLOOR;
    this._placePlayer(ctx, x, z + 1.25, 0);
    cutscene.play(
      [
        {
          duration: 7, fov: 42,
          fromPos: v(x + 2, F + 2.2, z - 1.3), toPos: v(x + 1.5, F + 2.0, z - 1.1),
          fromLook: v(x, F + 1.1, z + 0.8),
          speaker: ARJUN,
          text: 'Falcon is Major General Khanna. He visits our base tomorrow, and they are going to wipe it off the map to kill him.',
          onStart: () => {
            audio.play('shutter');
            this.briefingMap.showCutsceneOverlay({
              kicker: 'CAPTURED DOCUMENT · DEPOT 9',
              title: 'OPERATION FALCON',
              svgInner: PLAN_SVG,
              steps: ['Target: <strong>Major General D. Khanna</strong>.', 'He lands tomorrow at <strong>1600 hours</strong>.', 'Mortars are aimed at <strong>both ways out</strong>: road and helipad.'],
            });
          },
        },
        {
          duration: 3.4, fov: 46,
          fromPos: v(colX(19.4), F + 1.9, rowZ(12.6)), toPos: v(colX(19.8), F + 1.8, rowZ(12.2)),
          fromLook: v(colX(24.5), F + 0.9, rowZ(13.2)),
          speaker: ARJUN,
          text: 'Not with these shells. Time to burn the shop down.',
          onStart: () => this.briefingMap.hideCutsceneOverlay(),
        },
      ],
      {
        onComplete: () => {
          this.briefingMap.hideCutsceneOverlay();
          this._busy = false;
          this._setPhase('armed');
          this.timer.left = Math.max(this.timer.left, 45); // Never ends the mission before the charges can be set
          checkpoints.captureSnapshot('cp-x1-plan', player, combat, this.getCheckpointData());
          hud.showToast('Set two charges in this room', 3);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _startEscape(ctx) {
    const { combat, player, checkpoints, hud, audio } = ctx;
    this._setPhase('escape');
    this.timer.start(FUSE, 'CHARGES BLOW IN');
    audio.play('waveHorn');
    audio.play('crateBreak', { pos: v(colX(20.5), FLOOR + 1, rowZ(7.3)) });
    // Men from the other tunnels run to the command room
    for (const [i, c, r] of [[1, 9.5, 11.5], [2, 32.5, 15]]) {
      const e = combat.spawnEnemy({ id: `x1-chase-${i}`, role: 'flanker', x: colX(c), z: rowZ(r), range: 34, alerted: true });
      e.ignoreGlobalAlert = true;
      combat.sendInterceptOrder(e, colX(21), rowZ(10));
    }
    checkpoints.captureSnapshot('cp-x1-escape', player, combat, this.getCheckpointData());
    hud.queueSubtitle(ARJUN, 'The hatch behind the command room! That is my way out!', 3.2);
  },

  _playEnding(ctx) {
    const { cutscene, player, audio, camera, combat } = ctx;
    this._setPhase('ending');
    this.timer.stop();
    for (const e of combat.enemies) {
      e.alive = false;
      e.mesh.visible = false;
    }
    const F = FLOOR;
    const me = new Actor(player.mesh, this._H, audio);
    this._walker = me;
    me.pose = 'idle';
    me.gait = 'walk';
    me.place(EXIT_X, NORTH - 5, v(EXIT_X, F, -100)).run([[EXIT_X, -104]], 1.5);
    const at = (dx, dy, dz) => me.pos.clone().add(v(dx, dy, dz));
    const film = (from, look, shake = 0) => {
      camera.position.copy(from);
      if (shake > 0.002) {
        const t = performance.now() * 0.001;
        camera.position.x += Math.sin(t * 47) * shake;
        camera.position.y += Math.sin(t * 39 + 1) * shake;
      }
      camera.lookAt(look);
    };
    const boom = (rate, vol) => audio.play('explosion', { rate, vol });
    const bursts = [
      { at: 0.02, x: 2, y: F + 6, z: -34, size: 4.6 },
      { at: 0.16, x: EXIT_X, y: F + 1.6, z: NORTH + 1, size: 2.8 }, // Out of the tunnel he has just left
      { at: 0.34, x: -15, y: F + 7, z: -40, size: 5 },
      { at: 0.55, x: 17, y: F + 6, z: -36, size: 4.6 },
      { at: 0.8, x: -3, y: F + 8, z: -46, size: 5.6 },
      { at: 1.1, x: 12, y: F + 6, z: -48, size: 4.4 },
      { at: 1.45, x: -24, y: F + 6, z: -44, size: 5 },
      { at: 1.9, x: 4, y: F + 7, z: -42, size: 5.8 },
      { at: 2.5, x: -12, y: F + 5, z: -50, size: 4.8 },
      { at: 3.2, x: 16, y: F + 5, z: -44, size: 4.6 },
    ];
    const cues = [[0.02, 0.5, 1], [1.0, 0.62, 0.9], [2.6, 0.45, 1], [4.4, 0.55, 0.9], [6.2, 0.42, 1]]; // Real seconds, pitch, volume
    let cue = 0;
    const meet = -97;

    cutscene.play(
      [
        {
          duration: 3.6, fov: 40,
          fromPos: at(1.8, 1.3, -6), fromLook: at(0, 1.4, 0),
          speaker: ARJUN, text: 'Three. Two. One.',
          onUpdate: (_t, lt) => film(at(1.7 - lt * 0.12, 1.25, -5.2), at(0, 1.35, 1)),
        },
        { // The shot: he walks towards us and never looks back
          duration: 8.6, fov: 34, slow: 0.2,
          fromPos: at(0, 1, -6), fromLook: at(0, 1.4, 0),
          onStart: () => {
            this.blast.start(bursts);
            this._collapse = 0;
          },
          onUpdate: (_t, lt) => {
            while (cue < cues.length && lt >= cues[cue][0]) {
              boom(cues[cue][1], cues[cue][2]);
              cue++;
            }
            film(at(0.95 - lt * 0.09, 0.82, -5.6 + lt * 0.16), at(-0.35, 1.75, 2.5), 0.05 * Math.exp(-lt * 0.45) + 0.008);
          },
        },
        { // From the side, fire filling the frame behind him
          duration: 4.6, fov: 30, slow: 0.3,
          fromPos: at(4, 1, -2), fromLook: at(0, 1.4, 0),
          onStart: () => boom(0.5, 0.9),
          onUpdate: (_t, lt) => film(at(4.4, 1.15, -4.4 + lt * 0.25), at(0, 1.4, 0.7), 0.012),
        },
        {
          duration: 4.6, fov: 42,
          fromPos: v(EXIT_X + 3.4, this._H(EXIT_X + 3.4, meet - 2.4) + 1.9, meet - 2.4),
          toPos: v(EXIT_X + 2.9, this._H(EXIT_X + 2.9, meet - 2) + 1.8, meet - 2),
          fromLook: v(EXIT_X - 0.6, this._H(EXIT_X, meet) + 1.35, meet + 0.8),
          speaker: THAPA,
          text: 'The Major asked for a plan, Arjun. He did not ask you to move the mountain.',
          onStart: () => {
            this._regroup(meet);
            boom(0.8, 0.5);
          },
        },
        {
          duration: 5, fov: 38,
          fromPos: v(EXIT_X + 0.1, this._H(EXIT_X, meet) + 1.75, meet - 2.1),
          toPos: v(EXIT_X + 0.15, this._H(EXIT_X, meet) + 1.7, meet - 1.7),
          fromLook: v(EXIT_X, this._H(EXIT_X, meet) + 1.5, meet + 1.2),
          speaker: ARJUN,
          text: 'The plan is in my pocket, Havildar sahib. Falcon is a man. It is our own general, and they know the hour he lands.',
        },
        {
          duration: 4, fov: 40,
          fromPos: v(EXIT_X - 1.6, this._H(EXIT_X, meet) + 1.8, meet + 1.6),
          fromLook: v(EXIT_X + 1.7, this._H(EXIT_X, meet) + 1.5, meet - 1),
          speaker: RAO,
          text: 'Then we have until four o’clock tomorrow. Move!',
        },
      ],
      {
        skipAfter: 1,
        onComplete: () => {
          this.phase = 'done';
          ctx.completeChapter(this.endingLine, this.historicalNote);
        },
      }
    );
  },

  _regroup(z) {
    const { major, imran, thapa, rao } = this._team;
    major.mesh.visible = imran.mesh.visible = false;
    const face = v(EXIT_X, this._H(EXIT_X, z) + 1.4, z + 1.2);
    thapa.place(EXIT_X - 1.5, z - 0.6, face);
    rao.place(EXIT_X + 1.7, z - 1, face);
    this._walker.path = [];
    this._walker.place(EXIT_X, z + 1.2, v(EXIT_X, this._H(EXIT_X, z) + 1.4, z - 1));
  },

  /* ================================================================== rules */
  /* Everything a phase needs, so that restoring a checkpoint gives the same state as playing to it. */
  _setPhase(phase) {
    this.phase = phase;
    const { player, combat } = this._ctx;
    const inside = INSIDE.includes(phase) || phase === 'ending';
    this._wear(player, phase === 'stalk' ? 'arjun' : 'disguise');
    this.allowEnemyFire = INSIDE.includes(phase);
    player.canShoot = this.allowEnemyFire;
    this.stealth.setEnabled(phase === 'stalk');
    this.disguise.setEnabled(phase === 'gate' || phase === 'yard');
    this.disguise.reset();

    const b = this._bounds;
    b.minZ = { stalk: 30, gate: 30, yard: 0.5, inside: rowZ(8) + 0.5, armed: rowZ(8) + 0.5 }[phase] ?? FULL.minZ;
    b.maxZ = phase === 'stalk' || phase === 'gate' ? FULL.maxZ : phase === 'yard' ? 27 : rowZ(37) - 0.6;

    this.depot.frontDoor.visible = inside;
    this.depot.hatch.visible = phase !== 'escape' && phase !== 'ending';
    this.depot.barrier.rotation.z = phase === 'stalk' || phase === 'gate' ? 0 : 1.25;
    if (inside) { // The door is shut: the men in the yard are out of the story
      for (const e of this._outside) {
        e.alive = false;
        e.mesh.visible = false;
        combat._releaseCover(e);
      }
    }
    if (phase === 'yard') { // His round always starts the same way, moving off from the gate
      const o = this._officer;
      o.mesh.position.set(7, FLOOR, 21);
      o.mesh.rotation.y = Math.PI;
      o.patrolIdx = 1;
      o.route = null;
    }
    this._officer.barkText = 'CAPTAIN';
    this._officer.barkTimer = phase === 'yard' ? 1e6 : 0;
    for (const m of this._mounts) m.mesh.visible = this.charges.includes(m.id);
    this._notice = {};
  },

  _fail(ctx, why) {
    if (this._failing) return;
    this._failing = why; // Carried out at the end of update, not in the middle of a feature's own
  },

  _restart(ctx) {
    const why = this._failing;
    this._failing = null;
    ctx.audio.play('alertSting');
    ctx.checkpoints.restore(ctx.player, ctx.combat, (data) => this.restoreCheckpointData(data));
    ctx.hud.showToast(`${why} Back to the last checkpoint`, 4.2);
  },

  _blownUp(ctx) {
    const p = ctx.player.position;
    this.blast.start([{ at: 0, x: p.x, y: p.y + 1, z: p.z, size: 3 }, { at: 0.15, x: p.x + 3, y: p.y + 1, z: p.z - 3, size: 3 }]);
    this.blast.update(0.001);
    ctx.audio.play('explosion');
    ctx.player.damage(999, 0.9, p.clone());
  },

  /* Tunnels carry no alarm: a group fights once one of its men sees Arjun, is hit, or hears a shot close by. */
  _wakeGroups(dt, ctx) {
    const { player, combat } = ctx;
    const eye = v(0, 0, 0);
    const him = player.getCenterWorldPos();
    for (const [name, men] of Object.entries(this._groups)) {
      if (this._notice[name] === true) continue;
      let wake = false;
      for (const e of men) {
        if (!e.alive) continue;
        if (e.alerted) { wake = true; break; }
        const d = Math.hypot(e.mesh.position.x - him.x, e.mesh.position.z - him.z);
        if (player.muzzleTimer > 0 && d < 12) wake = true;
        if (d < 17 && combat.hasLineOfSight(eye.copy(e.mesh.position).setY(e.mesh.position.y + 1.5), him)) {
          this._notice[name] = (this._notice[name] || 0) + dt; // The uniform buys half a second
          if (this._notice[name] > 0.55) wake = true;
        }
      }
      if (!wake) continue;
      this._notice[name] = true;
      combat.blackboard.lastKnownPlayerPos = him.clone();
      combat._unseen = 0;
      for (const e of men) {
        if (!e.alive) continue;
        e.alerted = true;
        e.awareness = 1;
        if (e.state === 'guard' || e.state === 'patrol') e.state = 'seekCover';
      }
      const first = men.find((e) => e.alive);
      if (first) combat._say(first, 'IMPOSTOR!', 1.8);
    }
  },

  /* Hold [E] at one of the spots. Returns a prompt. */
  _work(dt, ctx, spots, done, onDone) {
    const { player, input, audio } = ctx;
    for (const s of spots) {
      if (done.includes(s.id)) continue;
      if (Math.hypot(player.position.x - s.x, player.position.z - s.z) > 2.2) {
        s.hold = 0;
        continue;
      }
      if (!input.isDown('KeyE') || input.isAiming()) {
        s.hold = 0;
        return `[Hold E] ${s.label}`;
      }
      s.hold += dt;
      if (s.hold < 1.3) return `${s.label} … ${Math.round((s.hold / 1.3) * 100)}%`;
      done.push(s.id);
      audio.play('pickup');
      onDone(s);
      return '';
    }
    return '';
  },

  _updateGloom(dt, ctx) {
    const { atmosphere, cutscene, camera, player } = ctx;
    const eye = cutscene.active ? camera.position : player.position;
    const goal = roomAt(eye.x, eye.z) && eye.y < FLOOR + 4 ? 1 : 0;
    this._gloom += (goal - this._gloom) * Math.min(1, dt * 5);
    atmosphere.setGloom(this._gloom);
    this.depot.updateLights(dt, eye);
  },

  update(dt, ctx) {
    const { player, hud, combat, cutscene, compass } = ctx;
    this.time += dt;
    this.blast.update(dt);
    this._updateGloom(dt, ctx);
    for (const m of this._mounts) if (m.mesh.visible) m.led.visible = Math.sin(this.time * 9) > 0;
    for (const a of Object.values(this._team)) {
      if (Math.abs(a.pos.z - (cutscene.active ? ctx.camera.position.z : player.position.z)) < 60) a.tick(dt);
    }
    if (this.phase === 'ending') {
      this._walker?.tick(dt);
      if (this._collapse !== undefined) { // The hill caves in
        this._collapse += dt;
        const u = Math.min(1, this._collapse / 3);
        this.depot.hillGroup.position.y = -4.2 * u * u;
        if (this._collapse > 0.2) this.depot.group.visible = this.depot.frontDoor.visible = false;
      }
    }
    if (cutscene.active || this.phase === 'ending' || this.phase === 'done') return;

    player.canShoot = this.allowEnemyFire; // Cutscenes switch it back on
    this.timer.update(dt);
    if (player.dead) return;
    const p = player.position;
    let prompt = '';

    if (this.phase === 'stalk') {
      const s = this._sentry.mesh.position;
      if (!this.heardPassword && Math.hypot(p.x - s.x, p.z - s.z) < 20) {
        this.heardPassword = true;
        hud.queueSubtitle(SENTRY, 'Chinar. Tonight’s password is Chinar. Three hours in the cold, guarding rocks.', 4.4);
      }
      compass.setObjective({ label: 'LONE SENTRY', x: s.x, z: s.z });
      hud.setObjective('Creep up behind the lone sentry and take his uniform. No shooting.', 'STAY LOW [C]');
      prompt = this.stealth.update(dt, [this._sentry]);
    } else if (this.phase === 'gate') {
      compass.setObjective({ label: 'GATE', x: 0, z: 28 });
      hud.setObjective('Walk to the gate. Remember the password.', 'ACT NORMAL');
      this.disguise.update(dt, this._outside);
      if (p.z < 32.5 && Math.abs(p.x) < 5 && !this._busy && !this._failing) this._gateScene(ctx);
    } else if (this.phase === 'yard') {
      compass.setObjective({ label: 'DEPOT DOOR', x: 0, z: 0 });
      hud.setObjective('Cross the yard to the depot door. Keep out of the captain’s sight.', 'WALK, DO NOT RUN');
      this.disguise.update(dt, this._outside);
      if (p.z < 1.6 && Math.abs(p.x) < 2.3 && !this._busy && !this._failing) this._doorScene(ctx);
    } else if (this.phase === 'inside') {
      this._wakeGroups(dt, ctx);
      compass.setObjective({ label: 'COMMAND ROOM', x: colX(22.5), z: rowZ(11) });
      const room = roomAt(p.x, p.z);
      if (!this._hinted && (room === 'ammo' || room === 'westRun' || room === 'westDoor')) {
        this._hinted = true;
        hud.queueSubtitle(ARJUN, 'No telephone wire on these walls. This is the long way round.', 3.4);
      } else if (!this._wired && room === 'eastDoor') {
        this._wired = true;
        hud.queueSubtitle(ARJUN, 'Red telephone wire. Good man, Imran.', 2.8);
      }
      const n = this.found.length;
      hud.setObjective(room === 'command' ? 'Search the command room for the plan.' : 'Find the command room. A command room needs a telephone.', `PAPERS: ${n} / 3`);
      prompt = this._work(dt, ctx, this._papers, this.found, (s) => {
        hud.queueSubtitle(ARJUN, s.line, 4.4);
        if (this.found.length === 3) this._planAt = this.time + 2.6; // Let him finish the sentence
      });
      if (this.found.length === 3 && this.time >= (this._planAt || 0) && !this._busy && !this._failing) this._planFound(ctx);
    } else if (this.phase === 'armed') {
      this._wakeGroups(dt, ctx);
      const next = this._mounts.find((m) => !this.charges.includes(m.id));
      if (next) compass.setObjective({ label: 'SET CHARGE', x: next.x, z: next.z });
      hud.setObjective('Set charges on the fuel drums and in the shell hoist.', `CHARGES: ${this.charges.length} / 2`);
      prompt = this._work(dt, ctx, this._mounts, this.charges, (m) => {
        m.mesh.visible = true;
        if (this.charges.length === 2) this._startEscape(ctx);
      });
    } else if (this.phase === 'escape') {
      this._wakeGroups(dt, ctx);
      compass.setObjective({ label: 'WAY OUT', x: EXIT_X, z: NORTH });
      hud.setObjective('Out through the back tunnel before the charges blow!', 'RUN');
      if (p.z < NORTH - 3) {
        this._playEnding(ctx);
        return;
      }
    }
    hud.setPrompt(prompt || '');
    if (this._failing) this._restart(ctx);
  },

  /* ================================================================== checkpoints */
  getCheckpointData() {
    return {
      phase: this.phase,
      found: [...this.found],
      charges: [...this.charges],
      lostTime: this.lostTime,
      timeLeft: this.timer.running ? this.timer.left : 0,
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this.found = [...data.found];
    this.charges = [...data.charges];
    this.lostTime = data.lostTime;
    this._busy = false;
    this._failing = null;
    this.stealth.reset();
    this._setPhase(data.phase === 'intro' ? 'stalk' : data.phase);
    if (this.phase !== 'stalk') this._sentry.mesh.visible = false;
    if (this.phase === 'escape') this.timer.start(FUSE, 'CHARGES BLOW IN');
    else if (data.timeLeft) this.timer.start(Math.max(data.timeLeft, 75), 'RELIEF COMPANY ARRIVES IN');
    else this.timer.stop();
  },

  dispose() {
    const { player } = this._ctx || {};
    if (player) this._wear(player, 'arjun');
    for (const f of ['stealth', 'disguise', 'timer', 'blast', 'briefingMap']) {
      this[f]?.dispose();
      this[f] = null;
    }
    this._collapse = this._planAt = this._walker = undefined;
    this._hinted = this._wired = false;
    this._failing = null;
    this._outfit = undefined;
    this._team = {};
    this._groups = {};
    this._outside = [];
    this.depot = this._H = this._ctx = null;
  },
};
