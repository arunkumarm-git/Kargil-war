/* Chapter 4: Point 5140 (June 1999)
   Pre-dawn East-flank peak assault featuring:
   - Fixed Assault Rope Climbing (src/features/rope-climb.js) — 2 sheer cliff pitches!
   - Tactical Squad Commands (src/features/squad-orders.js) — [V] Follow / [X] Hold / [N] Flank!
   - Joseph's Field Medic Kit (src/features/medic.js) — [H] self-heal & [E] revive wounded Lt. Rao!
   - Lt. Rao's growth from self-doubt to securing the peak at golden dawn, teasing Tiger Hill (Ch 5).
   - A Chetak drops the ropes and rations; a Mi-26 carries a Bofors forward for Tiger Hill. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';
import { RopeClimbFeature } from '../features/rope-climb.js';
import { SquadOrdersFeature } from '../features/squad-orders.js';
import { MedicKitFeature } from '../features/medic.js';
import { AltitudeStamina } from '../features/altitude.js';
import { BriefingMap } from '../features/briefing-map.js';
import { AirSupport } from '../features/air-support.js';

function create5140HeightFn() {
  return (x, z) => {
    // 3 distinct stepped Himalayan rock tiers connected by sheer cliffs & East assault ropes!
    let h = 2.4;
    if (z > 64) {
      h = 2.4 + Math.max(0, (118 - z) * 0.02); // South Staging Shelf
    } else if (z > 48) {
      // Sheer Pitch 1 Cliff Face (+15.5 m vertical rise!)
      const u = (64 - z) / 16;
      h = 3.2 + u * u * 15.0;
    } else if (z > 12) {
      h = 18.2; // Mid Rock Traverse Ledge
    } else if (z > -4) {
      // Sheer Pitch 2 Cliff Face (+15.8 m vertical rise!)
      const u = (12 - z) / 16;
      h = 18.2 + u * u * 15.8;
    } else {
      h = 34.0; // Summit Ridge Plateau (~17,000 ft)
    }

    // Subtle rocky crag variation keeping rope bases & bunker flats crisp
    const onRope = (Math.abs(x - 10) < 6 && z > 44 && z < 78) || (Math.abs(x - 14) < 6 && z > -10 && z < 24);
    const onBunker = Math.hypot(x + 6, z + 34) < 10 || Math.hypot(x - 4, z + 58) < 11;
    if (!onRope && !onBunker) {
      h += Math.sin(x * 0.1 + z * 0.09) * 0.85;
    }
    if (z < -76) h -= (-76 - z) * 0.65;
    if (z > 126) h -= (z - 126) * 0.8;
    return h;
  };
}

function addSealedBunker(world, obstacles, H, x, z, ry = 0, name = 'bunker') {
  const y = H(x, z);
  world.add(placeOnTerrain(createAsset('bunker'), H, x, z, ry));
  obstacles.push(
    { x: x - 2.0, z, r: 1.35, h: 2.0, y, blocksLOS: true, material: 'dirt' },
    { x: x + 2.0, z, r: 1.35, h: 2.0, y, blocksLOS: true, material: 'dirt' },
    { x, z: z + 1.25, r: 1.65, h: 1.35, y, blocksLOS: true, material: 'dirt' },
    { x, z, halfW: 2.4, halfD: 2.0, yMin: y + 1.85, yMax: y + 2.9, isRoof: true, blocksLOS: true, material: 'rock' }
  );
  return { name, x, y, z };
}

const CH4_MAP_SVG = `
  <defs>
    <pattern id="bmap-grid4" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(160,150,180,0.16)" stroke-width="0.9"/>
    </pattern>
    <marker id="bmap-arr4" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#ff9854"/>
    </marker>
  </defs>
  <rect width="680" height="390" fill="#231f2e"/>
  <rect width="680" height="390" fill="url(#bmap-grid4)"/>
  <g fill="none" stroke="rgba(175,165,195,0.3)" stroke-width="1.2">
    <path d="M 40 310 Q 340 280, 640 310"/>
    <path d="M 70 220 Q 340 190, 610 220"/>
    <path d="M 120 120 Q 340 85, 560 120"/>
  </g>
  <!-- Unexpected East Flank Rope Ascent -->
  <path d="M 380 342 L 420 265 L 445 190 L 385 125" fill="none" stroke="#ff9854" stroke-width="2.8" stroke-dasharray="7 5" marker-end="url(#bmap-arr4)"/>
  <text x="458" y="275" font-family="monospace" font-size="10" fill="#ffd29c" font-weight="bold">ROPE PITCH 1 [E]</text>
  <text x="462" y="200" font-family="monospace" font-size="10" fill="#ffd29c" font-weight="bold">ROPE PITCH 2 [E]</text>
  <!-- Enemy Western Facing Arc -->
  <text x="112" y="132" font-family="monospace" font-size="10" fill="#c09ca8">GUNS FACING WEST ←</text>
  <!-- 2 Summit Bunkers -->
  <circle cx="290" cy="130" r="18" fill="rgba(255,100,60,0.25)" stroke="#ff7a52" stroke-width="1.8"/>
  <text x="242" y="106" font-family="monospace" font-size="10" fill="#ffc4b0" font-weight="bold">BUNKER A</text>
  <circle cx="365" cy="76" r="20" fill="rgba(255,72,52,0.28)" stroke="#ff5c42" stroke-width="2"/>
  <text x="315" y="48" font-family="monospace" font-size="11" fill="#ffd2c8" font-weight="bold">BUNKER B — POINT 5140</text>
  <rect x="330" y="336" width="100" height="22" rx="3" fill="#323d4f" stroke="#a8c4e8"/>
  <text x="380" y="351" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#eaf2ff" font-weight="bold">EAST BASE</text>
`;

const BOUNDS = { minX: -28, maxX: 28, minZ: -68, maxZ: 120 }; // Where the player can go

export default {
  id: 'ch04-point-5140',
  label: 'CH 4',
  title: 'Point 5140',
  date: 'June 1999',
  atmosphere: 'dusk',
  fogDensityOverride: 0.0056,
  windLevel: 0.088,
  windFreq: 440,
  allowEnemyFire: true,
  endingLine: 'Imran (Radio): "Battalion HQ, this is Rao — Point 5140 is secured!"',
  historicalNote:
    'Historical Context: On 19–20 June 1999, Indian infantry captured Point 5140 — the highest peak in the Dras sector — by scaling unexpected sheer rock approaches to hit entrenched positions from behind. Its fall paved the way for the final Tiger Hill offensive. Chetak helicopters delivered light cargo to forward positions, while the huge Mi-26 flew day and night to airlift heavy equipment, including Bofors howitzers, to forward bases. The squad shown here is fictional.',

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, cutscene, featureHud, input, audio } = ctx;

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

    atmosphere.apply('dusk', { heightAt: H, quality, fogDensityOverride: this.fogDensityOverride, fogBaseY: 2.4 });
    world.add(KargilGraphics.horizonPeaks(360, 175));
    world.add(KargilGraphics.screeRocks(H, quality === 'low' ? 120 : 320, 190, (x, z) => Math.abs(x - 12) < 6));
    world.add(KargilGraphics.crags(H, { inner: BOUNDS, area: 290, n: quality === 'low' ? 14 : 44, mat: KargilGraphics.rockMaterial(20.5, quality !== 'low') }));
    // Tiger Hill behind the summit
    world.add(KargilGraphics.massif([
      { x: 8, z: -190, r: 112, h: 140 },
      { x: -56, z: -186, r: 74, h: 84 },
      { x: 74, z: -188, r: 80, h: 92 },
    ], { snowY: 62, seed: 2.4 }));

    // Chetak on the base shelf, with the stores it has just put down
    this.air = new AirSupport(world, audio, combat, H);
    this._chetak = this.air.add('chetak');
    this._mi26 = this.air.add('mi26', { sling: true });

    const obstacles = [];
    [[16.4, 100.6, 0.3], [17.7, 101.4, -0.2], [16.9, 102.1, 0.9]].forEach(([x, z, ry]) => {
      world.add(placeOnTerrain(createAsset('crate'), H, x, z, ry));
      obstacles.push({ x, z, r: 0.6, h: 0.8, y: H(x, z), blocksLOS: false, material: 'wood' });
    });
    // Ridge boulder cover on mid ledge & summit flank
    [
      { x: 4, z: 32, r: 1.6 },
      { x: 18, z: 28, r: 1.8 },
      { x: 12, z: -18, r: 1.7 },
      { x: -12, z: -22, r: 1.8 },
      { x: 10, z: -42, r: 1.9 },
      { x: -10, z: -48, r: 1.7 },
    ].forEach((b) => {
      const rock = placeOnTerrain(KargilGraphics.boulder(b.r, KargilGraphics.rockMaterial(20.5, quality !== 'low')), H, b.x, b.z, b.z * 0.15, b.r * 0.25);
      world.add(rock);
      obstacles.push({ x: b.x, z: b.z, r: b.r * 0.85, h: b.r * 1.15, y: H(b.x, b.z), blocksLOS: true, material: 'rock', mesh: rock });
    });

    // 2 Sealed Summit Bunkers (caught from the unexpected East flank!)
    this._bunkers = [
      addSealedBunker(world, obstacles, H, -6, -34, 1.35, 'Bunker A (West Overwatch)'),
      addSealedBunker(world, obstacles, H, 4, -58, 1.1, 'Bunker B (Peak 5140 Summit)'),
    ];

    // Summit Indian Flag (raised on capture!)
    const flag = placeOnTerrain(createAsset('flag'), H, 8.2, -56.5, 0);
    flag.visible = false;
    world.add(flag);
    this._flag = flag;

    // Staging Radio & Imran (remains at south staging radio relay)
    const imran = placeOnTerrain(createSoldier('imran', 'insas'), H, 4.2, 108, -0.4);
    world.add(imran);
    this._imran = imran;

    // Player setup (carrying Joseph's Medic Kit!)
    if (quality !== 'low') world.add(KargilGraphics.snowDrifts(H, obstacles, { minY: 16.5, bounds: BOUNDS }));

    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: BOUNDS,
      maxHealth: 100,
      magSize: 20,
      reserve: 80,
      grenades: 3,
    });
    player.smokeGrenades = 3;
    player.reset({ x: 8.5, z: 108, yaw: 0.05 });
    player.smokeGrenades = 3;

    // Live Squadmates: Havildar Thapa & Lt. Sameer Rao (commandable via V / X / N!)
    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    squad.configure({ heightAt: H, obstacles, coverNodes });
    const thapaAlly = squad.spawnAlly({ id: 'thapa', role: 'thapa', x: 11.2, z: 104, ry: Math.PI, followOffset: { x: 2.2, z: -2.8 } });
    const raoAlly = squad.spawnAlly({ id: 'rao', role: 'rao', x: 6.2, z: 104.5, ry: Math.PI, followOffset: { x: -2.2, z: -3.2 } });
    this._thapaAlly = thapaAlly;
    this._raoAlly = raoAlly;
    this._thapa = thapaAlly.mesh;
    this._rao = raoAlly.mesh;

    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => combat.applyExplosionDamage(pos, radius, dmg, player),
    });
    combat.configure({
      heightAt: H,
      obstacles,
      coverNodes,
      reinforcementSpawns: [{ x: -16, z: -62 }],
      maxReinforcementWaves: 1,
    });
    combat.setDifficulty(ctx.difficulty || 'kargil');

    // Summit Defenders (positioned facing WEST so East rope ascent surprises them!)
    const d1 = combat.spawnEnemy({ id: 'p51-a1', role: 'rifleman', x: -6, z: -31.5, range: 95 });
    const d2 = combat.spawnEnemy({ id: 'p51-a2', role: 'flanker', x: -2.8, z: -36, range: 95 });
    const d3 = combat.spawnEnemy({ id: 'p51-b1', role: 'gunner', x: 4, z: -55.5, range: 115 });
    const d4 = combat.spawnEnemy({ id: 'p51-b2', role: 'caller', x: 1.0, z: -60, range: 105 });
    const d5 = combat.spawnEnemy({ id: 'p51-b3', role: 'rifleman', x: 7.2, z: -59, range: 105 });
    this._bunkerGroups = [[d1, d2], [d3, d4, d5]];
    this._bunkerCleared = [false, false];

    // Features: Fixed Assault Rope Climbing + Squad Orders + Joseph's Medic Kit + Altitude Breath + BriefingMap!
    this.ropes = new RopeClimbFeature(world, player, input, hud, audio);
    this.ropes.addRope({
      id: 'pitch-1',
      bot: new THREE.Vector3(10, H(10, 68), 68),
      top: new THREE.Vector3(10, H(10, 44), 44),
      onReached: () => {
        // Move Thapa & Rao cleanly onto mid ledge behind Arjun!
        this._thapa.position.set(12.2, H(12.2, 41), 41);
        this._rao.position.set(7.8, H(7.8, 41), 41);
        checkpoints.captureSnapshot('cp-ledge-mid', player, combat, this.getCheckpointData());
        hud.queueSubtitle('Lt. Sameer Rao', 'Second pitch takes us behind their guns. Ready the squad — issue orders when we crest.', 4.4);
      },
    });
    this.ropes.addRope({
      id: 'pitch-2',
      bot: new THREE.Vector3(14, H(14, 16), 16),
      top: new THREE.Vector3(14, H(14, -8), -8),
      onReached: () => {
        this._thapa.position.set(16.2, H(16.2, -12), -12);
        this._rao.position.set(11.6, H(11.6, -12), -12);
        this.phase = 'assault';
        this.orders.setEnabled(true);
        this.orders.setFlankTarget(new THREE.Vector3(-6, H(-6, -34), -34));
        checkpoints.captureSnapshot('cp-flank-top', player, combat, this.getCheckpointData());
        hud.queueSubtitle('Havildar Thapa', 'We are behind them! Use V to follow, X to hold cover, and N to send us flanking!', 4.6);
      },
    });

    this.orders = new SquadOrdersFeature(featureHud, world, squad, input, hud, audio);
    this.medic = new MedicKitFeature(featureHud, player, input, hud, audio, { charges: 3 });
    this.altitude = new AltitudeStamina(featureHud, player, audio);
    this.briefingMap = new BriefingMap(featureHud, input, audio);

    // Checkpoints
    checkpoints.add({ id: 'cp-5140-base', label: 'East Base Shelf', x: 8.5, z: 108, heightAt: H, isStart: true });
    checkpoints.captureSnapshot('cp-5140-base', player, combat, this.getCheckpointData());

    // State
    this.phase = 'intro'; // intro | climb | assault | ending | done
    this.raoWoundedTriggered = false;
    this.raoRevived = false;
    this.endingTriggered = false;
    this.time = 0;

    hud.setChapterMeta('CH 4 · POINT 5140', 'East Flank Assault — June 1999', '');
    compass.setObjective({ label: 'ROPE PITCH 1', x: 10, z: 68 });

    // === ACT I: RAO'S DOUBT + ANIMATED BRIEFING MAP ===
    const sy = H(8.5, 106);
    const shelf = new THREE.Vector3(21.5, H(21.5, 96) + 0.05, 96);
    const away = new THREE.Vector3(74, shelf.y + 26, 142);
    cutscene.play(
      [
        {
          duration: 6.0,
          fov: 50,
          fromPos: new THREE.Vector3(12.2, sy + 1.9, 104.2),
          toPos: new THREE.Vector3(12.6, sy + 2.3, 105.0),
          fromLook: new THREE.Vector3(20.5, sy + 1.5, 96.8),
          toLook: new THREE.Vector3(38, sy + 9, 111),
          speaker: 'Chetak Pilot (Radio)',
          text: '[STATIC] Ropes, rations and dressings are on the ground, East Base. The air is too thin to wait around. Good luck up there!',
          onStart: () => audio.play('radioCall'),
          onUpdate: (_t, lt) => this._chetak.fly(shelf, away, Math.max(0, lt - 1.3), 6, 'leave'),
        },
        {
          duration: 5.0,
          fov: 46,
          fromPos: new THREE.Vector3(14.5, sy + 2.8, 114),
          toPos: new THREE.Vector3(11.5, sy + 2.1, 110),
          fromLook: new THREE.Vector3(7.0, sy + 1.4, 104.5),
          toLook: new THREE.Vector3(8.5, sy + 1.45, 104.5),
          speaker: 'Lt. Sameer Rao',
          text: 'Tololing is ours, Havildar… but I have never led a peak assault without a senior officer beside me.',
          onStart: () => {
            this.briefingMap.showCutsceneOverlay({
              kicker: 'POINT 5140 · ~17,000 FT (JUNE 1999)',
              title: 'EAST FLANK ROPE ASSAULT PLAN',
              svgInner: CH4_MAP_SVG,
              steps: [
                'Climb <strong>2 fixed ropes [E + W]</strong> up the East cliff.',
                'Surprise defenders facing west.',
                'Order squad: <strong>[V] Follow · [X] Hold · [N] Flank</strong>.',
                'Carry Joseph’s <strong>Medic Kit [H / E]</strong> — take Point 5140!',
              ],
            });
          },
        },
        {
          duration: 4.5,
          fov: 46,
          fromPos: new THREE.Vector3(14.2, sy + 2.1, 109.5),
          toPos: new THREE.Vector3(12.2, sy + 1.85, 107.8),
          fromLook: new THREE.Vector3(11.2, sy + 1.4, 104),
          toLook: new THREE.Vector3(10.0, sy + 4.8, 52),
          speaker: 'Havildar Thapa',
          text: 'Trust your men, sahib. We climb the East rock face on ropes — hit them from the side they never watched.',
        },
        {
          duration: 4.8,
          fov: 48,
          fromPos: new THREE.Vector3(11.2, sy + 2.4, 112),
          toPos: new THREE.Vector3(8.8, sy + 2.0, 109.5),
          fromLook: new THREE.Vector3(4.2, sy + 1.35, 108),
          toLook: new THREE.Vector3(10, sy + 3.0, 68),
          speaker: 'Imran (Radio)',
          text: '[STATIC] Joseph is stable at Dras aid post. Arjun, you are carrying the medic kit now — press H if you take hits.',
          onStart: () => audio.play('radioCall'),
        },
      ],
      {
        onComplete: () => {
          this.briefingMap.hideCutsceneOverlay();
          this.phase = 'climb';
          hud.queueSubtitle('Havildar Thapa', 'First rope anchor ahead! Latch on with E and climb straight up to the ledge.', 4.0);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _playEndingScene(ctx) {
    if (this.endingTriggered) return;
    this.endingTriggered = true;
    this.phase = 'ending';
    this.orders.setEnabled(false);
    this._flag.visible = true;

    const { cutscene, atmosphere, audio } = ctx;
    const fy = this._H(4, -56);
    const liftFrom = new THREE.Vector3(-78, fy + 19, -132);
    const liftTo = new THREE.Vector3(66, fy + 25, -112);

    const fadeDawn = (t) => atmosphere.blendTo('dawn', THREE.MathUtils.smoothstep(t, 0, 5.5));

    cutscene.play(
      [
        {
          duration: 4.8,
          fov: 48,
          fromPos: new THREE.Vector3(14.5, fy + 3.8, -48),
          toPos: new THREE.Vector3(11.2, fy + 2.8, -51.5),
          fromLook: new THREE.Vector3(8.2, fy + 2.4, -56.5),
          toLook: new THREE.Vector3(6.2, fy + 1.8, -56),
          speaker: 'Imran (Radio)',
          text: '[STATIC] Battalion HQ, this is Rao — Point 5140 is secured! Flag is going up at dawn!',
          onStart: () => audio.play('radioCall'),
          onUpdate: (t) => fadeDawn(t),
        },
        {
          duration: 3.4,
          fov: 42,
          fromPos: new THREE.Vector3(11.2, fy + 2.2, -52),
          toPos: new THREE.Vector3(9.4, fy + 1.8, -53.5),
          fromLook: new THREE.Vector3(6.2, fy + 1.4, -56),
          toLook: new THREE.Vector3(6.2, fy + 1.4, -56),
          speaker: 'Havildar Thapa',
          text: 'Well led, sahib. Joseph would be proud.',
          onUpdate: (t) => fadeDawn(t),
        },
        {
          // Heavy lift crosses the valley between the peak and Tiger Hill
          duration: 7.0,
          fov: 52,
          fromPos: new THREE.Vector3(10.8, fy + 2.8, -50),
          toPos: new THREE.Vector3(10.2, fy + 3.2, -50.5),
          fromLook: new THREE.Vector3(-34, fy + 15, -124),
          toLook: new THREE.Vector3(22, fy + 17, -118),
          speaker: 'Imran (Radio)',
          text: '[STATIC] Look at that! A Mi-26 with a Bofors gun slung under it! They have been flying them forward day and night!',
          onStart: () => audio.play('radioCall'),
          onUpdate: (t, lt) => {
            fadeDawn(t);
            this._mi26.fly(liftFrom, liftTo, lt, 9);
          },
        },
        {
          duration: 4.4,
          fov: 50,
          fromPos: new THREE.Vector3(10.5, fy + 3.2, -49),
          toPos: new THREE.Vector3(8.2, fy + 5.2, -52),
          fromLook: new THREE.Vector3(8, fy + 12, -165),
          toLook: new THREE.Vector3(8, fy + 34, -185),
          speaker: 'Lt. Sameer Rao',
          text: 'Look north into the storm. Tiger Hill is waiting.',
          onUpdate: (t) => fadeDawn(t),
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

  update(dt, ctx) {
    this._lastCtx = ctx;
    const { player, hud, combat, cutscene, compass, checkpoints } = ctx;
    this.time += dt;
    this.air.update(dt);
    if (this._flag?.visible && this._flag.userData.wave) this._flag.userData.wave(this.time);
    if (this._imran) this._imran.userData.setPose('radio', this.time, dt);
    if (this._rao && this.raoWoundedTriggered && !this.raoRevived) {
      this._rao.userData.setPose('wounded', this.time, dt);
    }

    if (this.altitude) {
      this.altitude.update(dt, { baseFeet: 15200, feetPerMeter: 52, active: !cutscene.active && this.phase !== 'ending' });
    }
    if (cutscene.active) return;

    const ropePrompt = this.ropes.update(dt);
    const medPrompt = this.medic.update(dt);
    this.orders.update(dt, player, this._H);

    // Check bunker clear progression
    this._bunkerGroups.forEach((grp, idx) => {
      if (!this._bunkerCleared[idx] && grp.every((e) => !e.alive)) {
        this._bunkerCleared[idx] = true;
        if (idx === 0 && !this.raoWoundedTriggered) {
          // Dramatic medic-duty beat: Rao takes a round on the summit flank!
          this.raoWoundedTriggered = true;
          this._raoAlly.active = false;
          this._rao.position.set(this._rao.position.x, this._H(this._rao.position.x, this._rao.position.z), this._rao.position.z);
          this._rao.userData.setPose('wounded', 0, 0.1);
          this.orders.setFlankTarget(new THREE.Vector3(4, this._H(4, -58), -58));
          hud.queueSubtitle('Lt. Sameer Rao', "I am hit — leg is pinned! Arjun, bring Joseph's kit!", 3.8);
          this.medic.setWoundedAlly({
            mesh: this._rao,
            pos: this._rao.position.clone(),
            name: 'Lt. Sameer Rao',
            onRevived: () => {
              this.raoRevived = true;
              this._raoAlly.active = true;
              hud.queueSubtitle('Sepoy Arjun Singh', 'Got you, sahib! Holding pressure — you are getting up!', 2.6);
              hud.queueSubtitle('Lt. Sameer Rao', 'Thank you, Arjun… Take the final bunker together!', 3.2);
              checkpoints.captureSnapshot('cp-summit-5140', player, combat, this.getCheckpointData());
            },
          });
        }
      }
    });

    const clearedCount = this._bunkerCleared.filter(Boolean).length;
    if (this.phase === 'climb') {
      const rIdx = this.ropes.ropes[0].completed ? 1 : 0;
      const target = this.ropes.ropes[rIdx].bot;
      compass.setObjective({ label: `ROPE PITCH ${rIdx + 1}`, x: target.x, z: target.z });
      hud.setObjective(
        `Scale the East cliff using Fixed Assault Rope ${rIdx + 1} ([E] + [W]).`,
        `PITCH: ${rIdx + 1} / 2`
      );
    } else if (clearedCount < 2) {
      const nextIdx = this._bunkerCleared.findIndex((c) => !c);
      const nb = this._bunkers[nextIdx];
      this.orders.setFlankTarget(new THREE.Vector3(nb.x, nb.y, nb.z));
      if (this.raoWoundedTriggered && !this.raoRevived) {
        compass.setObjective({ label: 'REVIVE RAO', x: this._rao.position.x, z: this._rao.position.z });
      } else {
        compass.setObjective({ label: `BUNKER ${nextIdx === 0 ? 'A' : 'B'}`, x: nb.x, z: nb.z });
      }
      hud.setObjective(
        'Issue orders ([V] Follow, [X] Hold, [N] Flank) & clear Point 5140 bunkers!',
        `BUNKERS: ${clearedCount} / 2 · HOSTILES: ${combat.aliveCount()}`
      );
    } else if (!this.raoWoundedTriggered || this.raoRevived) {
      this._playEndingScene(ctx);
      return;
    } else {
      hud.setObjective("Revive wounded Lt. Rao with Joseph's Medic Kit [E]!", 'REVIVE RAO');
    }

    hud.setPrompt(ropePrompt || medPrompt || '');
  },

  getCheckpointData() {
    return {
      phase: this.phase,
      bunkerCleared: [...this._bunkerCleared],
      raoWoundedTriggered: this.raoWoundedTriggered,
      raoRevived: this.raoRevived,
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this.phase = data.phase || 'climb';
    if (Array.isArray(data.bunkerCleared)) this._bunkerCleared = [...data.bunkerCleared];
    this.raoWoundedTriggered = !!data.raoWoundedTriggered;
    this.raoRevived = !!data.raoRevived;
    if (this.orders) this.orders.setEnabled(this.phase === 'assault');
    if (this.altitude) this.altitude.reset();
  },

  dispose() {
    if (this.air) { this.air.dispose(); this.air = null; }
    if (this.ropes) { this.ropes.dispose(); this.ropes = null; }
    if (this.orders) { this.orders.dispose(); this.orders = null; }
    if (this.medic) { this.medic.dispose(); this.medic = null; }
    if (this.altitude) { this.altitude.dispose(); this.altitude = null; }
    if (this.briefingMap) { this.briefingMap.dispose(); this.briefingMap = null; }
    this._bunkers = [];
    this._bunkerGroups = [];
    this._flag = null;
    this._H = null;
  },
};
