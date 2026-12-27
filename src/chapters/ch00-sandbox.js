/* Updated Shared Base Range (Phase 0.5):
   Demonstrates CC0 Poly Haven PBR terrain/HDRI, destructible crates,
   frag grenades (G), cover-node squad AI (crouch/peek/sprint/flank),
   and a Radio Caller requesting flank reinforcements! */
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, placeOnTerrain } from '../core/model-loader.js';

function createHeightFn() {
  return (x, z, ridged) => {
    const climb = Math.max(0, Math.min(1, (24 - z) / 56));
    const ridgeBase = climb * climb * 9.8;
    const laneFlat = Math.exp(-(x * x) / 380);
    const sideWalls = Math.pow(Math.max(0, Math.abs(x) - 19) / 35, 2) * 18;
    const backWall = z > 32 ? Math.pow((z - 32) / 18, 2) * 14 : 0;
    const farPeak = z < -30 ? Math.pow((-30 - z) / 28, 1.8) * 26 : 0;
    const detail = (ridged(x * 0.045 + 3.1, z * 0.045 + 7.4) - 0.35) * (3.2 * (1 - laneFlat * 0.72));
    return Math.max(0, ridgeBase + sideWalls + backWall + farPeak + detail);
  };
}

export default {
  id: 'ch00-sandbox',
  label: 'BASE',
  title: 'Shared Base Range',
  date: 'Tactical Verification Range',
  atmosphere: 'sunset',
  windLevel: 0.075,
  windFreq: 380,
  allowEnemyFire: true,
  endingLine: 'Tactical AI, cover, ragdolls, destructible crates, grenades, and reinforcements verified.',

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality } = ctx;
    const segs = quality === 'low' ? 96 : quality === 'high' ? 160 : 128;
    const land = KargilGraphics.terrain(150, 26, segs, {
      snowLine: 11.0,
      erosionSteps: quality === 'low' ? 8 : 18,
      heightFn: createHeightFn(),
      usePbr: quality !== 'low',
    });
    world.add(land);
    const H = land.userData.heightAt;

    atmosphere.apply('sunset', { heightAt: H, quality });

    const obstacles = [];
    const addObstacle = (x, z, r, h = 2.0, blocksLOS = true, material = 'rock') => {
      obstacles.push({ x, z, r, h, y: H(x, z), blocksLOS, material });
    };

    const excludeLane = (x, z) => Math.abs(x) < 6.5 && z > -32 && z < 32;
    const grassCount = quality === 'low' ? 500 : quality === 'medium' ? 1400 : 2500;
    const treeCount = quality === 'low' ? 20 : quality === 'medium' ? 40 : 58;
    world.add(KargilGraphics.grass(H, grassCount, 95, 9, excludeLane));
    world.add(KargilGraphics.junipers(H, treeCount, 110, 8, excludeLane));
    world.add(KargilGraphics.horizonPeaks(290, 125));
    world.add(KargilGraphics.screeRocks(H, quality === 'low' ? 120 : 320, 110));

    // Base camp props
    world.add(placeOnTerrain(createAsset('tent'), H, -6.5, 22, 0.8));
    addObstacle(-6.5, 22, 1.9, 2.0, true, 'dirt');
    world.add(placeOnTerrain(createAsset('truck'), H, 7.5, 21.5, -2.55));
    addObstacle(7.5, 21.5, 2.2, 2.3, true, 'metal');

    // Cover walls & boulders (enemies sprint & crouch behind these!)
    const sandbags = [
      { x: -3.2, z: 11.5, ry: 0.15 },
      { x: 3.4, z: 5.5, ry: -0.2 },
      { x: -4.4, z: -2.5, ry: 0.22 },
      { x: 4.5, z: -5.2, ry: -0.18 },
      { x: 2.2, z: -11.5, ry: -0.1 },
      { x: -6.2, z: -13.0, ry: 0.35 },
    ];
    for (const s of sandbags) {
      world.add(placeOnTerrain(createAsset('sandbagWall', 5, 3), H, s.x, s.z, s.ry));
      addObstacle(s.x, s.z, 1.35, 1.0, true, 'dirt');
    }

    const rockMat = KargilGraphics.rockMaterial(11.0, quality !== 'low');
    const boulders = [
      { x: 8.6, z: 9, r: 1.55 },
      { x: -9.5, z: 6, r: 1.8 },
      { x: 9.2, z: -6, r: 1.9 },
      { x: -10.5, z: -12, r: 1.6 },
      { x: 0.0, z: 1.2, r: 1.0 },
    ];
    for (const b of boulders) {
      world.add(placeOnTerrain(KargilGraphics.boulder(b.r, rockMat), H, b.x, b.z, b.x * 0.5, b.r * 0.3));
      addObstacle(b.x, b.z, b.r * 0.85, b.r * 1.1, true, 'rock');
    }

    // Upper bunker + flag objective
    world.add(placeOnTerrain(createAsset('bunker'), H, 0, -24.5, 0));
    addObstacle(-1.9, -24.5, 1.35, 1.95, true, 'dirt');
    addObstacle(1.9, -24.5, 1.35, 1.95, true, 'dirt');
    addObstacle(0, -23.3, 1.65, 1.35, true, 'dirt'); // Front sandbag bunker wall
    const flag = placeOnTerrain(createAsset('flag'), H, 4.4, -24.5, 0);
    world.add(flag);
    this._flag = flag;

    // Physics world + destructible supply crates
    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => combat.applyExplosionDamage(pos, radius, dmg, player),
    });
    const crateCoords = [
      { id: 'cr-1', x: -1.8, z: 10.6, ry: 0.3 },
      { id: 'cr-2', x: 2.3, z: 4.4, ry: -0.2 },
      { id: 'cr-3', x: -3.1, z: -3.6, ry: 0.45 },
      { id: 'cr-4', x: 1.2, z: -12.4, ry: 0.1 },
      { id: 'cr-5', x: 3.1, z: -18.5, ry: -0.3 },
    ];
    for (const c of crateCoords) physics.addDestructibleCrate(c);

    // Player setup
    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: { minX: -24, maxX: 24, minZ: -29, maxZ: 30 },
      maxHealth: 100,
      magSize: 20,
      reserve: 140,
      grenades: 3,
    });
    player.reset({ x: 0, z: 22.5, yaw: 0 });

    // Tactical AI cover nodes + ridge flank reinforcement spawns
    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    combat.configure({
      heightAt: H,
      obstacles,
      coverNodes,
      reinforcementSpawns: [
        { x: -11, z: -26 },
        { x: 10, z: -26 },
        { x: 0, z: -27 },
      ],
      maxReinforcementWaves: 2,
    });

    // Squad mix: Rifleman, Flanker, Radio Caller, Bunker Gunner
    combat.spawnEnemy({
      id: 'rng-1',
      role: 'rifleman',
      x: 1.8,
      z: 3.8,
      patrolPoints: [
        { x: -3.0, z: 3.5 },
        { x: 4.0, z: 3.5 },
      ],
    });
    combat.spawnEnemy({ id: 'rng-2', role: 'flanker', x: -5.4, z: -4.2, ry: 0.2 });
    combat.spawnEnemy({ id: 'rng-3', role: 'caller', x: 5.0, z: -13.0, ry: -0.2 });
    combat.spawnEnemy({ id: 'rng-4', role: 'gunner', x: 0.0, z: -21.8, ry: 0 });

    // Register Havildar Thapa as a live fighting Squad Companion AI!
    squad.configure({ heightAt: H, obstacles, coverNodes });
    squad.spawnAlly({ id: 'thapa', role: 'thapa', x: -2.2, z: 19.5, followOffset: { x: -2.4, z: -2.0 } });

    compass.setObjective({ label: 'BUNKER RIDGE', x: 4.4, z: -24.5 });

    checkpoints.add({ id: 'cp-start', label: 'Forward Base', x: 0, z: 22.5, heightAt: H, isStart: true });
    checkpoints.add({ id: 'cp-mid', label: 'Mid-Ridge Cover', x: -2.0, z: -1.5, radius: 3.6, heightAt: H });
    checkpoints.captureSnapshot('cp-start', player, combat, this.getCheckpointData());

    this.time = 0;
    this.reachedFlag = false;
    this.midLinePlayed = false;

    hud.setChapterMeta(
      'BASE · TACTICAL VERIFICATION RANGE',
      'Eliminate the hostile squad (watch for the Radio Caller!) and reach the flag.',
      `HOSTILES: ${combat.aliveCount()}`
    );
    hud.queueSubtitle(
      'Havildar Thapa',
      'They dig in, crouch, and flank now. Hold G to cook a frag grenade, Space to vault low sandbags.',
      5.2
    );
    hud.queueSubtitle(
      'Havildar Thapa',
      'Stop the Radio Caller before his flare finishes — or backup hits the ridge!',
      4.8
    );
  },

  update(dt, ctx) {
    const { player, combat, hud, compass } = ctx;
    this.time += dt;
    if (this._flag) this._flag.userData.wave(this.time);
    compass.setObjective({ label: 'SUMMIT FLAG', x: 4.4, z: -24.5 });

    const alive = combat.aliveCount();
    if (!this.midLinePlayed && player.position.z < 5) {
      this.midLinePlayed = true;
      hud.queueSubtitle('Havildar Thapa', 'Crate cover splinters under fire. Flank right or flush the bunker with G.', 4.4);
    }

    if (alive > 0) {
      hud.setObjective(
        'Eliminate the hostile squad (stop the Radio Caller!) and reach the flag.',
        `HOSTILES: ${alive}`
      );
      hud.setPrompt('');
    } else {
      hud.setObjective('Ridge clear! Move up to the Indian flag to complete the range.', 'HOSTILES: 0');
      const dFlag = Math.hypot(player.position.x - 4.4, player.position.z - -24.5);
      if (dFlag < 5.0 && !this.reachedFlag) {
        this.reachedFlag = true;
        hud.queueSubtitle('Havildar Thapa', 'Sharp work, Arjun. Ready for the shepherd patrol.', 3.0);
        ctx.completeChapter(this.endingLine);
      } else if (dFlag < 11) hud.setPrompt('Approach the flag to finish');
      else hud.setPrompt('');
    }
  },

  getCheckpointData() {
    return { midLinePlayed: !!this.midLinePlayed, reachedFlag: !!this.reachedFlag };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this.midLinePlayed = !!data.midLinePlayed;
    this.reachedFlag = !!data.reachedFlag;
  },

  dispose() {
    this._flag = null;
    this._thapa = null;
  },
};
