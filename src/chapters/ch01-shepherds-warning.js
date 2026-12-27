/* Chapter 1: The Shepherd's Warning (May 1999)
   Complete 5-scene flow:
   1. Opening Cutscene — Local Shepherd warns Thapa, Rao, Imran & Arjun at village trailhead (with grazing goats!)
   2. Patrol Climb — Switchback mountain ascent with Thapa leading & loose rolling physics pebbles
   3. Overlook & Spotting (New feature: Binoculars [B]) — Mark 3 fortified enemy positions
   4. Ambush & Radio Reinforcement Call — Micro-cutscene flare, suppression, tactical cover/crouch/flank combat
   5. Fighting Retreat & Ending Cutscene — "Those bunkers were not built in a day." */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, placeOnTerrain } from '../core/model-loader.js';
import { createTacticalSoldier, createShepherd, createMountainGoat } from '../core/characters.js';
import { SpottingFeature } from '../features/spotting.js';

function createChapter1HeightFn() {
  return (x, z, ridged) => {
    // Village trailhead terrace at z = +34..+46 -> switchback climb -> overlook at z = +4 -> valley gap -> bunker ridge at z = -34
    let base = 0;
    if (z > 28) {
      base = 1.4;
    } else if (z > 4) {
      const t = (28 - z) / 24;
      base = 1.4 + t * t * 6.4;
    } else if (z > -10) {
      // Slight saddle dip before enemy ridge
      const s = (4 - z) / 14;
      base = 7.8 - Math.sin(s * Math.PI) * 1.4;
    } else {
      const r = Math.min(1, (-10 - z) / 28);
      base = 7.8 + r * 8.2;
    }

    const trailFlat = Math.exp(-Math.pow(x - Math.sin(z * 0.08) * 5.0, 2) / 130);
    const walls = Math.pow(Math.max(0, Math.abs(x) - 22) / 30, 2) * 20;
    const farPeaks = z < -36 ? Math.pow((-36 - z) / 24, 1.7) * 28 : 0;
    const backWall = z > 46 ? Math.pow((z - 46) / 16, 2) * 12 : 0;
    const crags = (ridged(x * 0.04 + 6.2, z * 0.04 + 2.8) - 0.32) * (3.8 * (1 - trailFlat * 0.65));
    return Math.max(0, base + walls + farPeaks + backWall + crags);
  };
}

export default {
  id: 'ch01-shepherds-warning',
  label: 'CH 1',
  title: "The Shepherd's Warning",
  date: 'May 1999',
  atmosphere: 'sunset',
  windLevel: 0.05,
  windFreq: 340,
  allowEnemyFire: false,
  endingLine: 'Havildar Thapa: "Those bunkers were not built in a day."',

  init(ctx) {
    const { world, player, combat, physics, checkpoints, hud, atmosphere, quality, cutscene, featureHud, camera, input, audio } = ctx;

    const segs = quality === 'low' ? 100 : quality === 'high' ? 168 : 136;
    const land = KargilGraphics.terrain(170, 30, segs, {
      snowLine: 14.5,
      erosionSteps: quality === 'low' ? 8 : 18,
      heightFn: createChapter1HeightFn(),
      usePbr: quality !== 'low',
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._H = H;

    atmosphere.apply('sunset', { heightAt: H, quality });

    const obstacles = [];
    const addObstacle = (x, z, r, h = 2.0, blocksLOS = true, material = 'rock') => {
      obstacles.push({ x, z, r, h, y: H(x, z), blocksLOS, material });
    };

    const excludeTrail = (x, z) => Math.abs(x - Math.sin(z * 0.08) * 5.0) < 6.5 && z > -34 && z < 44;
    const grassCount = quality === 'low' ? 500 : quality === 'medium' ? 1500 : 2600;
    const treeCount = quality === 'low' ? 20 : quality === 'medium' ? 40 : 58;
    world.add(KargilGraphics.grass(H, grassCount, 105, 8.5, excludeTrail));
    world.add(KargilGraphics.junipers(H, treeCount, 118, 7.5, excludeTrail));

    // === SCENE 1 PROPS: Village edge / trailhead (z ~ +34..+41) ===
    const truck = placeOnTerrain(createAsset('truck'), H, 7.2, 39.5, -2.15);
    world.add(truck);
    addObstacle(7.2, 39.5, 2.3, 2.4, true, 'metal');
    world.add(placeOnTerrain(createAsset('tent'), H, -8.0, 40.5, 0.7));
    addObstacle(-8.0, 40.5, 2.0, 2.1, true, 'dirt');
    world.add(placeOnTerrain(createAsset('sandbagWall', 6, 2), H, -3.5, 34.0, 0.2));
    addObstacle(-3.5, 34.0, 1.5, 0.85, true, 'dirt');

    // Cast at trailhead
    const shepherd = placeOnTerrain(createShepherd(), H, -1.8, 35.8, 2.3);
    world.add(shepherd);
    this._shepherd = shepherd;

    const thapa = placeOnTerrain(createTacticalSoldier('thapa'), H, 1.4, 36.2, -1.2);
    world.add(thapa);
    this._thapa = thapa;

    const rao = placeOnTerrain(createTacticalSoldier('rao'), H, 3.3, 38.2, -2.5);
    rao.userData.setPose('idle', 0.4, 0.1);
    world.add(rao);
    const imran = placeOnTerrain(createTacticalSoldier('imran'), H, 5.0, 37.8, -2.3);
    imran.userData.setPose('idle', 1.1, 0.1);
    world.add(imran);

    // Shepherd's grazing mountain goat herd!
    this._goats = [];
    const goatSpots = [
      { x: -5.4, z: 36.5, ry: 0.9, col: 0xd9d2c4 },
      { x: -6.8, z: 35.2, ry: 2.1, col: 0xb7aa98 },
      { x: -4.2, z: 37.8, ry: -0.4, col: 0xe3dcd0 },
      { x: -7.5, z: 37.5, ry: 0.4, col: 0x8b7e70 },
    ];
    goatSpots.forEach((g, idx) => {
      const goat = placeOnTerrain(createMountainGoat(g.col), H, g.x, g.z, g.ry);
      world.add(goat);
      this._goats.push({ mesh: goat, seed: idx * 1.7 });
    });

    // Subtle trail cairns & cover boulders ascending from z=32 to z=4 (Overlook)
    const rockMat = KargilGraphics.rockMaterial(14.5, quality !== 'low');
    const coverLayout = [
      { x: 2.5, z: 26.0, r: 1.5 },
      { x: -3.2, z: 20.5, r: 1.7 },
      { x: 4.5, z: 14.5, r: 1.8 },
      { x: -4.8, z: 9.0, r: 1.6 },
      { x: 1.5, z: 4.8, r: 1.2 }, // Overlook rock
      { x: -2.4, z: 4.2, r: 1.1 }, // Overlook rock
      // Saddle & retreat cover
      { x: 5.5, z: -2.5, r: 1.7 },
      { x: -6.0, z: -5.5, r: 1.8 },
      { x: 0.8, z: -11.0, r: 1.5 },
      // Flank rocks near enemy bunkers
      { x: -13.5, z: -17.5, r: 2.1 },
      { x: 13.8, z: -16.5, r: 2.2 },
    ];
    for (const b of coverLayout) {
      world.add(placeOnTerrain(KargilGraphics.boulder(b.r, rockMat), H, b.x, b.z, b.x * 0.4, b.r * 0.28));
      addObstacle(b.x, b.z, b.r * 0.85, b.r * 1.1, true, 'rock');
    }

    // Overlook sandbag ledge
    world.add(placeOnTerrain(createAsset('sandbagWall', 6, 2), H, -0.5, 5.2, 0.05));
    addObstacle(-0.5, 5.2, 1.5, 0.9, true, 'dirt');

    // === ENEMY FORTIFIED POSITIONS (z ~ -18..-27) ===
    // Position 1: Left Sentry Nest
    world.add(placeOnTerrain(createAsset('sandbagWall', 5, 3), H, -10.5, -19.5, 0.28));
    addObstacle(-10.5, -19.5, 1.4, 1.0, true, 'dirt');
    // Position 2: Center Command Bunker (Radio Caller + Gunner!)
    world.add(placeOnTerrain(createAsset('bunker'), H, 0.0, -24.5, 0));
    addObstacle(-1.9, -24.5, 1.3, 1.8, true, 'dirt');
    addObstacle(1.9, -24.5, 1.3, 1.8, true, 'dirt');
    // Position 3: Right Ridge Watch Post
    world.add(placeOnTerrain(createAsset('sandbagWall', 5, 3), H, 10.2, -21.0, -0.32));
    addObstacle(10.2, -21.0, 1.4, 1.0, true, 'dirt');

    // Physics world + destructible crates on both trail & enemy ridge
    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => combat.applyExplosionDamage(pos, radius, dmg, player),
    });
    [
      { id: 'c1-1', x: -10.0, z: -21.2, ry: 0.2 },
      { id: 'c1-2', x: 2.8, z: -23.5, ry: -0.3 },
      { id: 'c1-3', x: 9.0, z: -22.2, ry: 0.15 },
      { id: 'c1-4', x: -1.4, z: 35.0, ry: 0.4 },
    ].forEach((c) => physics.addDestructibleCrate(c));

    // Player spawn facing up the ridge
    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: { minX: -24, maxX: 24, minZ: -32, maxZ: 44 },
      maxHealth: 100,
      magSize: 20,
      reserve: 120,
      grenades: 2,
    });
    player.reset({ x: 0.0, z: 37.8, yaw: 0.08 });

    // Configure Tactical AI + Reinforcement Flanks
    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    combat.configure({
      heightAt: H,
      obstacles,
      coverNodes,
      reinforcementSpawns: [
        { x: -14, z: -29 },
        { x: 14, z: -29 },
        { x: 0, z: -30 },
      ],
      maxReinforcementWaves: 2,
    });

    // Enemy squad living naturally before ambush!
    combat.spawnEnemy({
      id: 'ch1-l1',
      role: 'rifleman',
      x: -10.5,
      z: -21.4,
      ry: 0.25,
      patrolPoints: [
        { x: -12.0, z: -21.4 },
        { x: -8.6, z: -21.4 },
      ],
    });
    combat.spawnEnemy({ id: 'ch1-c1', role: 'caller', x: 0.0, z: -22.6, ry: 0 });
    combat.spawnEnemy({ id: 'ch1-c2', role: 'gunner', x: -1.2, z: -26.2, ry: 0 });
    combat.spawnEnemy({ id: 'ch1-r1', role: 'flanker', x: 10.2, z: -22.6, ry: -0.25 });
    combat.spawnEnemy({ id: 'ch1-r2', role: 'rifleman', x: 8.6, z: -23.5, ry: -0.2 });

    // Binoculars spotting feature
    this.spotting = new SpottingFeature(featureHud, camera, player, input, hud, audio);
    this.spotting.setTargets(
      [
        { id: 'spot-left', label: 'LEFT SENTRY NEST', pos: new THREE.Vector3(-10.5, H(-10.5, -20.5) + 1.5, -20.5) },
        { id: 'spot-center', label: 'CENTER BUNKER & RADIO', pos: new THREE.Vector3(0.0, H(0, -23.8) + 1.7, -23.8) },
        { id: 'spot-right', label: 'RIGHT WATCH POST', pos: new THREE.Vector3(10.2, H(10.2, -21.8) + 1.5, -21.8) },
      ],
      {
        onAllSpotted: () => this._triggerAmbush(ctx),
      }
    );

    // Checkpoints
    checkpoints.add({ id: 'cp-trailhead', label: 'Village Trailhead', x: 0, z: 37.8, heightAt: H, isStart: true });
    checkpoints.add({ id: 'cp-overlook', label: 'Ridge Overlook', x: -0.5, z: 7.2, radius: 4.0, heightAt: H });
    this._retreatCp = checkpoints.add({ id: 'cp-retreat', label: 'Ambush Overlook', x: -0.5, z: 6.2, radius: 0.1, heightAt: H });
    checkpoints.captureSnapshot('cp-trailhead', player, combat, this.getCheckpointData());

    // State
    this.phase = 'intro'; // intro | climb | spot | ambush | retreat | ending | done
    this.allowEnemyFire = false;
    this.time = 0;
    this.pebbleTimer = 2.0;
    this.shepherdPose = 'point';

    hud.setChapterMeta('CH 1 · THE SHEPHERD\'S WARNING', 'Follow the trail up to the ridge overlook.', '');

    // === SCENE 1: OPENING SHEPHERD WARNING CUTSCENE ===
    const sy = H(-1.8, 35.8);
    const ty = H(1.4, 36.2);
    cutscene.play(
      [
        {
          duration: 4.2,
          fov: 48,
          fromPos: new THREE.Vector3(-8.5, sy + 2.8, 41.5),
          toPos: new THREE.Vector3(-3.2, sy + 2.1, 39.2),
          fromLook: new THREE.Vector3(-4.2, sy + 0.9, 36.2),
          toLook: new THREE.Vector3(-1.4, sy + 1.4, 35.8),
          speaker: 'Local Shepherd',
          text: 'Huzoor — stop your patrol. Men with heavy rifles are up above the snow line.',
          onStart: () => {
            this.shepherdPose = 'warn';
            audio.setWind(0.085, 420);
          },
        },
        {
          duration: 4.4,
          fov: 46,
          fromPos: new THREE.Vector3(2.8, ty + 2.0, 39.5),
          toPos: new THREE.Vector3(1.2, ty + 1.9, 38.6),
          fromLook: new THREE.Vector3(-1.8, sy + 1.5, 35.8),
          toLook: new THREE.Vector3(-1.8, sy + 1.6, 30.0),
          speaker: 'Local Shepherd',
          text: 'I saw them before dawn while grazing the herd. Not lost hunters — they are digging stone walls.',
          onStart: () => {
            this.shepherdPose = 'point';
            shepherd.rotation.y = Math.PI; // Points straight up the ridge!
          },
        },
        {
          duration: 3.8,
          fov: 44,
          fromPos: new THREE.Vector3(-0.2, ty + 2.2, 34.4),
          toPos: new THREE.Vector3(0.5, ty + 2.1, 35.0),
          fromLook: new THREE.Vector3(0.8, ty + 1.5, 36.2),
          toLook: new THREE.Vector3(1.4, ty + 1.5, 36.2),
          speaker: 'Havildar Thapa',
          text: 'Stay here with the herd, baba. Rao, hold the radio down here with Imran.',
          onStart: () => {
            thapa.userData.setPose('aim', 0, 0.1);
            thapa.rotation.y = -2.2;
          },
        },
        {
          duration: 3.8,
          fov: 52,
          fromPos: new THREE.Vector3(2.2, ty + 2.3, 41.2),
          toPos: new THREE.Vector3(0.4, ty + 2.35, 42.2),
          fromLook: new THREE.Vector3(0.0, ty + 1.5, 30.0),
          toLook: new THREE.Vector3(0.0, H(0, 6) + 2.2, 6.0),
          speaker: 'Havildar Thapa',
          text: 'Arjun — grab your binoculars. We climb, count how many, and fall back. Move!',
          onStart: () => {
            thapa.rotation.y = Math.PI;
          },
        },
      ],
      {
        onComplete: () => {
          this.phase = 'climb';
          this.shepherdPose = 'idle';
          hud.showIntro('CH 1', "The Shepherd's Warning", 'May 1999');
          hud.setObjective('Climb the ridge with Havildar Thapa to the Overlook.', '');
        },
      }
    );
  },

  _triggerAmbush(ctx) {
    const { combat, cutscene, hud, player, checkpoints, audio } = ctx;
    this.phase = 'ambush';
    this.allowEnemyFire = true;
    const by = this._H(0, -24);

    // Capture retreat checkpoint safely before bullets start flying
    checkpoints.captureSnapshot('cp-retreat', player, combat, {
      phase: 'retreat',
      allowEnemyFire: true,
      spotting: { allFired: true, spottedIds: ['spot-left', 'spot-center', 'spot-right'] },
    });

    cutscene.play(
      [
        {
          duration: 2.6,
          fov: 38,
          fromPos: new THREE.Vector3(0.6, this._H(0, 6) + 2.4, 7.2),
          toPos: new THREE.Vector3(-0.2, by + 3.8, -14.5),
          fromLook: new THREE.Vector3(0, by + 1.8, -24.5),
          toLook: new THREE.Vector3(0, by + 1.6, -24.0),
          speaker: 'Havildar Thapa',
          text: 'Lens glint! DOWN, ARJUN — they have heavy bunkers and a radio caller!',
          onStart: () => {
            audio.play('enemyShot');
            combat.spawnFlare(new THREE.Vector3(0, by, -22.6));
            combat.alertAll(player.position);
          },
        },
      ],
      {
        onComplete: () => {
          this.phase = 'retreat';
          this.allowEnemyFire = true;
          this.spotting.setEnabled(false);
          hud.setObjective(
            'FALL BACK under fire to the extraction truck! (Suppress the Radio Caller or use G grenades)',
            'DISTANCE TO TRUCK'
          );
          hud.showToast('AMBUSH! Retreat downhill to the truck!', 3.2);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _playEndingScene(ctx) {
    if (this.phase === 'ending' || this.phase === 'done') return;
    this.phase = 'ending';
    this.allowEnemyFire = false;
    const { cutscene, hud, combat } = ctx;
    const ey = this._H(0, 35.5);

    this._thapa.position.set(1.8, this._H(1.8, 35.8), 35.8);
    this._thapa.rotation.y = Math.PI;
    this._thapa.userData.setPose('aim', 0, 0.1);

    cutscene.play(
      [
        {
          duration: 4.5,
          fov: 46,
          fromPos: new THREE.Vector3(3.5, ey + 2.4, 39.2),
          toPos: new THREE.Vector3(1.2, ey + 2.9, 41.2),
          fromLook: new THREE.Vector3(0, this._H(0, -24) + 2.0, -24.0),
          toLook: new THREE.Vector3(0, this._H(0, -24) + 3.0, -26.0),
          speaker: 'Sepoy Arjun Singh',
          text: 'How many were up there, Havildar sahib? That was not a handful of men.',
          onStart: () => {
            combat.spawnFlare(new THREE.Vector3(0, this._H(0, -24), -24));
          },
        },
        {
          duration: 4.5,
          fov: 42,
          fromPos: new THREE.Vector3(0.1, ey + 1.85, 34.4),
          toPos: new THREE.Vector3(0.8, ey + 1.9, 34.0),
          fromLook: new THREE.Vector3(1.8, ey + 1.55, 35.8),
          toLook: new THREE.Vector3(1.8, ey + 1.55, 35.8),
          speaker: 'Havildar Thapa',
          text: 'Those bunkers were not built in a day.',
        },
      ],
      {
        onComplete: () => {
          this.phase = 'done';
          ctx.completeChapter(this.endingLine);
        },
      }
    );
  },

  update(dt, ctx) {
    const { player, hud, physics, combat, cutscene } = ctx;
    this.time += dt;

    // Animate shepherd & grazing mountain goats
    if (this._shepherd) this._shepherd.userData.setPose(this.shepherdPose, this.time);
    for (const g of this._goats) g.mesh.userData.update(this.time, g.seed);

    // Loose mountain pebbles rolling downhill for atmosphere & physics life
    this.pebbleTimer -= dt;
    if (this.pebbleTimer <= 0 && !cutscene.active && player.position.z < 30 && player.position.z > -10) {
      this.pebbleTimer = 3.2 + Math.random() * 2.5;
      physics.spawnLoosePebble(
        player.position.x + (Math.random() > 0.5 ? 5 : -5),
        player.position.z - 6,
        { x: (Math.random() - 0.5) * 1.4, y: 0.4, z: 3.2 }
      );
    }

    // Thapa dynamically leads Arjun up to the overlook during climb!
    if (this._thapa && !cutscene.active && this.phase === 'climb') {
      const targetZ = Math.max(7.2, Math.min(34, player.position.z - 3.6));
      const targetX = Math.sin(targetZ * 0.08) * 3.0 + 1.4;
      const dx = targetX - this._thapa.position.x;
      const dz = targetZ - this._thapa.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.5) {
        this._thapa.position.x += (dx / d) * 4.4 * dt;
        this._thapa.position.z += (dz / d) * 4.4 * dt;
        this._thapa.position.y = this._H(this._thapa.position.x, this._thapa.position.z);
        this._thapa.rotation.y = Math.atan2(dx, dz);
        this._thapa.userData.setPose('sprint', this.time * 1.1, dt);
      } else {
        this._thapa.rotation.y = Math.PI;
        this._thapa.userData.setPose('crouchAim', this.time, dt);
      }
    }

    if (this.spotting && !cutscene.active) this.spotting.update(dt);

    // Phase transitions
    if (this.phase === 'climb' && player.position.z <= 11.5) {
      this.phase = 'spot';
      this.spotting.setEnabled(true);
      hud.setObjective('Press [B] for Binoculars. Mark all 3 enemy positions on the heights.', 'MARKED: 0 / 3');
      hud.showToast('Press B to raise Binoculars', 3.4);
      hud.queueSubtitle('Havildar Thapa', 'Heads down. Use your binoculars — count their positions before anyone sees us.', 4.6);
    } else if (this.phase === 'spot') {
      const count = this.spotting.spottedCount();
      hud.setObjective(
        'Press [B] for Binoculars. Mark all 3 fortified positions.',
        `MARKED: ${count} / 3`
      );
      // If player opens fire early before spotting all 3, ambush triggers immediately!
      if (combat.blackboard.squadAlerted && !this.spotting.allFired) {
        this.spotting.allFired = true;
        this._triggerAmbush(ctx);
      }
    } else if (this.phase === 'retreat' && !cutscene.active) {
      const dist = Math.round(Math.hypot(player.position.x - 2.0, player.position.z - 35.5));
      hud.setObjective('FALL BACK under fire to the extraction truck!', `EXTRACT: ${dist}m · HOSTILES: ${combat.aliveCount()}`);
      if (player.position.z >= 32.5) {
        this._playEndingScene(ctx);
      }
    }
  },

  getCheckpointData() {
    return {
      phase: this.phase,
      allowEnemyFire: this.allowEnemyFire,
      spotting: this.spotting ? this.spotting.getState() : null,
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this.phase = data.phase || 'climb';
    this.allowEnemyFire = !!data.allowEnemyFire || this.phase === 'retreat';
    if (this.spotting) {
      this.spotting.restoreState(data.spotting);
      this.spotting.setEnabled(this.phase === 'spot');
    }
  },

  dispose() {
    if (this.spotting) {
      this.spotting.dispose();
      this.spotting = null;
    }
    this._shepherd = null;
    this._thapa = null;
    this._goats = [];
    this._H = null;
  },
};
