/* Phase 0: Shared Base verification range.
   Exercises terrain, foliage, cover collision, rifle combat, checkpoints,
   subtitles, death/respawn, and chapter completion. */
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';

function createHeightFn() {
  return (x, z, ridged) => {
    // Gentle valley floor around z = +24 rising toward a ridge crest around z = -26
    const climb = Math.max(0, Math.min(1, (24 - z) / 56));
    const ridgeBase = climb * climb * 9.5;
    const laneFlat = Math.exp(-(x * x) / 360);
    const sideWalls = Math.pow(Math.max(0, Math.abs(x) - 18) / 36, 2) * 18;
    const backWall = z > 32 ? Math.pow((z - 32) / 18, 2) * 14 : 0;
    const farPeak = z < -30 ? Math.pow((-30 - z) / 28, 1.8) * 26 : 0;
    const detail = (ridged(x * 0.045 + 3.1, z * 0.045 + 7.4) - 0.35) * (3.2 * (1 - laneFlat * 0.7));
    return Math.max(0, ridgeBase + sideWalls + backWall + farPeak + detail);
  };
}

export default {
  id: 'ch00-sandbox',
  label: 'BASE',
  title: 'Shared Base Range',
  date: 'Verification Range',
  atmosphere: 'sunset',
  windLevel: 0.045,
  windFreq: 310,
  endingLine: 'All core systems checked: movement, combat, cover, checkpoints, subtitles, and graphics tiers.',

  init(ctx) {
    const { world, player, combat, checkpoints, hud, atmosphere, quality } = ctx;
    const terrainSize = 150;
    const segs = quality === 'low' ? 96 : quality === 'high' ? 160 : 128;

    const land = KargilGraphics.terrain(terrainSize, 26, segs, {
      snowLine: 15,
      erosionSteps: quality === 'low' ? 8 : 18,
      heightFn: createHeightFn(),
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._heightAt = H;

    atmosphere.apply('sunset', { heightAt: H, quality });

    const obstacles = [];
    const addObstacle = (x, z, r, h = 2.0, blocksLOS = true) => {
      obstacles.push({ x, z, r, h, y: H(x, z), blocksLOS });
    };

    // Decorative foliage away from the main combat lane
    const excludeLane = (x, z) => Math.abs(x) < 6 && z > -32 && z < 32;
    const grassCount = quality === 'low' ? 600 : quality === 'medium' ? 1600 : 2800;
    const treeCount = quality === 'low' ? 22 : quality === 'medium' ? 42 : 60;
    world.add(KargilGraphics.grass(H, grassCount, 95, 9, excludeLane));
    world.add(KargilGraphics.junipers(H, treeCount, 110, 8, excludeLane));

    // Forward base camp around spawn (z = 22)
    const tent = placeOnTerrain(createAsset('tent'), H, -6.5, 22, 0.8);
    world.add(tent);
    addObstacle(-6.5, 22, 1.9, 2.0, true);

    const truck = placeOnTerrain(createAsset('truck'), H, 7.5, 21.5, -2.55);
    world.add(truck);
    addObstacle(7.5, 21.5, 2.2, 2.3, true);

    const crate1 = placeOnTerrain(createAsset('crate'), H, -2.6, 20.4, 0.25);
    world.add(crate1);
    addObstacle(-2.6, 20.4, 0.65, 0.8, false);

    // Friendly Havildar Thapa near spawn
    const thapa = placeOnTerrain(createSoldier('thapa'), H, -2.1, 18.8, 0.4);
    world.add(thapa);
    this._thapa = thapa;

    // Cover walls and boulders along the uphill lane
    const sandbags = [
      { x: -3.2, z: 11.5, ry: 0.15 },
      { x: 3.4, z: 5.5, ry: -0.2 },
      { x: -4.2, z: -2.8, ry: 0.22 },
      { x: 2.2, z: -10.5, ry: -0.1 },
    ];
    for (const s of sandbags) {
      const wall = placeOnTerrain(createAsset('sandbagWall', 5, 3), H, s.x, s.z, s.ry);
      world.add(wall);
      addObstacle(s.x, s.z, 1.35, 1.0, true);
    }

    const rockMat = KargilGraphics.rockMaterial(15);
    const boulders = [
      { x: 8.5, z: 9, r: 1.5 },
      { x: -9.5, z: 6, r: 1.8 },
      { x: 9.2, z: -6, r: 1.9 },
      { x: -10.5, z: -12, r: 1.6 },
      { x: 0.2, z: 1.2, r: 0.95 },
    ];
    for (const b of boulders) {
      const rock = placeOnTerrain(KargilGraphics.boulder(b.r, rockMat), H, b.x, b.z, b.x * 0.5, b.r * 0.3);
      world.add(rock);
      addObstacle(b.x, b.z, b.r * 0.85, b.r * 1.1, true);
    }

    // Upper bunker + flag objective at crest (z = -24)
    const bunker = placeOnTerrain(createAsset('bunker'), H, 0, -24.5, 0);
    world.add(bunker);
    addObstacle(-1.9, -24.5, 1.3, 1.8, true);
    addObstacle(1.9, -24.5, 1.3, 1.8, true);

    const flag = placeOnTerrain(createAsset('flag'), H, 4.4, -24.5, 0);
    world.add(flag);
    this._flag = flag;

    // Configure player & combat
    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: { minX: -24, maxX: 24, minZ: -29, maxZ: 30 },
      maxHealth: 100,
      magSize: 20,
      reserve: 120,
    });
    player.reset({ x: 0, z: 22.5, yaw: 0 });
    combat.configure({ heightAt: H, obstacles });

    // Spawn 4 riflemen (1 patrolling lower lane, 2 mid-slope, 1 defending bunker)
    combat.spawnEnemy({
      id: 'rng-1',
      x: 1.5,
      z: 3.5,
      ry: 0,
      hp: 56,
      range: 36,
      fireRate: 1.9,
      damage: 8,
      accuracy: 0.38,
      patrolPoints: [
        { x: -3.0, z: 3.5 },
        { x: 4.0, z: 3.5 },
      ],
    });
    combat.spawnEnemy({
      id: 'rng-2',
      x: -5.4,
      z: -6.5,
      ry: 0.25,
      hp: 56,
      range: 40,
      fireRate: 1.8,
      damage: 9,
      accuracy: 0.42,
    });
    combat.spawnEnemy({
      id: 'rng-3',
      x: 5.5,
      z: -12.5,
      ry: -0.25,
      hp: 56,
      range: 42,
      fireRate: 1.7,
      damage: 9,
      accuracy: 0.45,
    });
    combat.spawnEnemy({
      id: 'rng-4',
      x: 0.0,
      z: -21.8,
      ry: 0,
      hp: 75,
      range: 44,
      fireRate: 1.5,
      damage: 10,
      accuracy: 0.45,
    });

    // Checkpoints
    checkpoints.add({
      id: 'cp-start',
      label: 'Forward Base',
      x: 0,
      z: 22.5,
      heightAt: H,
      isStart: true,
    });
    checkpoints.add({
      id: 'cp-mid',
      label: 'Mid-Ridge Cover',
      x: -2.0,
      z: -1.5,
      radius: 3.6,
      heightAt: H,
    });
    checkpoints.captureSnapshot('cp-start', player, combat, this.getCheckpointData());

    // Chapter state
    this.time = 0;
    this.reachedFlag = false;
    this.midLinePlayed = false;

    hud.setChapterMeta(
      'BASE · VERIFICATION RANGE',
      'Clear the four ridge targets, then reach the flag.',
      `TARGETS LEFT: ${combat.aliveCount()} / ${combat.totalCount()}`
    );
    hud.queueSubtitle(
      'Havildar Thapa',
      'Test your footing, Arjun. Move with WASD, aim with Right-Click, fire with Left-Click.',
      5.0
    );
    hud.queueSubtitle(
      'Havildar Thapa',
      'Use sandbags for cover, reload with R, and watch for the yellow checkpoint beacons.',
      5.0
    );
  },

  update(dt, ctx) {
    const { player, combat, hud } = ctx;
    this.time += dt;

    if (this._flag) this._flag.userData.wave(this.time);
    if (this._thapa) {
      // Thapa turns subtly to watch Arjun
      const dx = player.position.x - this._thapa.position.x;
      const dz = player.position.z - this._thapa.position.z;
      this._thapa.rotation.y = Math.atan2(dx, dz);
    }

    const alive = combat.aliveCount();
    const total = combat.totalCount();

    if (!this.midLinePlayed && player.position.z < 5) {
      this.midLinePlayed = true;
      hud.queueSubtitle(
        'Havildar Thapa',
        'Good. Crouch with C behind cover when they return fire. Clear the bunker ridge.',
        4.2
      );
    }

    if (alive > 0) {
      hud.setObjective(
        'Clear the four ridge targets, then reach the flag.',
        `TARGETS LEFT: ${alive} / ${total}`
      );
      hud.setPrompt('');
    } else {
      hud.setObjective('Ridge clear! Move up to the Indian flag to complete the range.', 'TARGETS: 0 / 4');
      const distToFlag = Math.hypot(player.position.x - 4.4, player.position.z - -24.5);
      if (distToFlag < 5.0 && !this.reachedFlag) {
        this.reachedFlag = true;
        hud.queueSubtitle('Havildar Thapa', 'Clean work. You are ready for the patrol.', 3.0);
        ctx.completeChapter(this.endingLine);
      } else if (distToFlag < 11) {
        hud.setPrompt('Approach the flag to finish');
      } else {
        hud.setPrompt('');
      }
    }
  },

  getCheckpointData() {
    return {
      midLinePlayed: !!this.midLinePlayed,
      reachedFlag: !!this.reachedFlag,
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this.midLinePlayed = !!data.midLinePlayed;
    this.reachedFlag = !!data.reachedFlag;
  },

  dispose() {
    this._flag = null;
    this._thapa = null;
    this._heightAt = null;
  },
};
