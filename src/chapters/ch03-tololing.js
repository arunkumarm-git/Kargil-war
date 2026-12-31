/* Chapter 3: Tololing (June 1999)
   Moonlit night stealth ascent, reusable Stealth & Noise Meter (src/features/stealth.js),
   sweeping bunker searchlights, silent rear takedowns (+12 ammo), limited ammunition,
   3 sealed fortified bunkers (zero bullet leaks), rising illumination flare,
   and emotional Naik Joseph wounded ending handing the medic kit to Arjun for Ch 4,
   flown out from the summit by a Cheetah at dawn. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';
import { StealthFeature } from '../features/stealth.js';
import { NightVisionFeature } from '../features/night-vision.js';
import { AltitudeStamina } from '../features/altitude.js';
import { BriefingMap } from '../features/briefing-map.js';
import { AirSupport } from '../features/air-support.js';
import { flicker } from '../core/flashes.js';

function trailX(z) {
  if (z > 98) return 0;
  if (z > 10) return Math.sin((z - 10) * 0.055) * 11.5;
  return 0;
}

function createTololingHeightFn() {
  return (x, z) => {
    const cx = trailX(z);
    // Steady steep climb from South Base Hollow (z=+120, y=2) north to Summit (z=-72, y=32)
    let h = 2.0 + Math.max(0, Math.min(1, (120 - z) / 192)) * 30.0;

    // Flatten South Base Hollow (z ~ 108..122)
    if (z > 104 && Math.abs(x) < 18) h = 2.6;
    // Flatten Stealth Approach Ledge (z ~ 14..26)
    if (z > 10 && z < 26 && Math.abs(x) < 18) h = 17.5;
    // Flatten West Bunker 1 terrace (-24, -18)
    if (Math.hypot(x + 24, z + 18) < 11) h = 23.2;
    // Flatten East Bunker 2 terrace (+24, -22)
    if (Math.hypot(x - 24, z + 22) < 11) h = 23.8;
    // Flatten Summit Command Bunker 3 plateau (0, -64)
    if (Math.hypot(x, z + 64) < 14) h = 32.0;

    // Subtle trail groove & rugged Himalayan basalt shoulders
    const offTrail = Math.max(0, Math.abs(x - cx) - 5.2);
    h += Math.sin(x * 0.11 + z * 0.09) * 1.1 + Math.min(12, offTrail * 0.22);

    // Drop cliff behind south staging hollow toward distant glowing Dras highway far below
    if (z > 124) h -= (z - 124) * 1.25;
    // Drop slightly behind north summit crest
    if (z < -78) h -= (-78 - z) * 0.72;
    return h;
  };
}

function createSearchlightCone(world, x, y, z, baseYaw, range = 34, sweepAmp = 0.45, sweepSpeed = 0.52, phase = 0) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y + 2.4, z);

  const halfAngle = 0.22;
  const rEnd = Math.tan(halfAngle) * range;
  const geo = new THREE.ConeGeometry(rEnd, range, 18, 1, true);
  // Orient cone pointing OUT along +Z and tilted cleanly DOWN onto the snowy switchback trail!
  geo.translate(0, -range * 0.5, 0);
  geo.rotateX(Math.PI * 0.5 - 0.24);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffd584,
    transparent: true,
    opacity: 0.13,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const cone = new THREE.Mesh(geo, mat);
  pivot.add(cone);

  const lamp = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: KargilGraphics.starFlareTexture(),
      color: 0xffe4a0,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  lamp.scale.setScalar(1.8);
  pivot.add(lamp);

  world.add(pivot);
  return {
    pivot,
    origin: new THREE.Vector3(x, y, z),
    baseYaw,
    currentYaw: baseYaw,
    sweepAmp,
    sweepSpeed,
    range,
    halfAngle,
    phase,
    active: true,
  };
}

function addBrazier(world, x, y, z) {
  const fire = placeOnTerrain(createAsset('bonfire'), () => y, x, z, 0);
  world.add(fire);
  const light = new THREE.PointLight(0xff8e36, 7.5, 22);
  light.position.set(x, y + 1.0, z);
  world.add(light);
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: KargilGraphics.starFlareTexture(),
      color: 0xff9a38,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  glow.position.set(x, y + 0.65, z);
  glow.scale.setScalar(1.65);
  world.add(glow);
  return { light, glow };
}

function addSealedBunker(world, obstacles, H, x, z, ry = 0, name = 'bunker') {
  const y = H(x, z);
  const mesh = placeOnTerrain(createAsset('bunker'), H, x, z, ry);
  world.add(mesh);

  // Solid side walls + front sandbag parapet + overhead roof AABB (zero bullet leaks!)
  obstacles.push(
    { x: x - 2.0, z, r: 1.35, h: 2.0, y, blocksLOS: true, material: 'dirt' },
    { x: x + 2.0, z, r: 1.35, h: 2.0, y, blocksLOS: true, material: 'dirt' },
    { x, z: z + 1.25, r: 1.65, h: 1.35, y, blocksLOS: true, material: 'dirt' },
    { x, z, halfW: 2.4, halfD: 2.0, yMin: y + 1.85, yMax: y + 2.9, isRoof: true, blocksLOS: true, material: 'rock' }
  );
  return { name, x, y, z };
}

const CH3_MAP_SVG = `
  <defs>
    <pattern id="bmap-grid3" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(130,165,210,0.16)" stroke-width="0.9"/>
    </pattern>
    <marker id="bmap-arr3" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#ff744d"/>
    </marker>
  </defs>
  <rect width="680" height="390" fill="#182230"/>
  <rect width="680" height="390" fill="url(#bmap-grid3)"/>
  <g fill="none" stroke="rgba(130,170,220,0.32)" stroke-width="1.2">
    <path d="M 60 320 Q 340 270, 620 320"/>
    <path d="M 90 250 Q 340 190, 590 250"/>
    <path d="M 130 175 Q 340 120, 550 175"/>
    <path d="M 190 100 Q 340 52, 490 100"/>
  </g>
  <!-- Stealth Climb Route -->
  <path d="M 340 342 C 300 295, 385 265, 340 220 C 310 195, 225 185, 210 165" fill="none" stroke="#85d8a8" stroke-width="2.6" stroke-dasharray="7 5" marker-end="url(#bmap-arr3)"/>
  <path d="M 340 220 C 390 195, 455 185, 470 165" fill="none" stroke="#ff744d" stroke-width="2" stroke-dasharray="5 5" opacity="0.8"/>
  <path d="M 215 155 L 328 96" fill="none" stroke="#ff744d" stroke-width="2" stroke-dasharray="5 4"/>
  <path d="M 465 155 L 352 96" fill="none" stroke="#ff744d" stroke-width="2" stroke-dasharray="5 4"/>
  <!-- 3 Fortified Bunkers -->
  <circle cx="205" cy="158" r="18" fill="rgba(255,140,60,0.22)" stroke="#ffb04d" stroke-width="1.8"/>
  <text x="120" y="136" font-family="monospace" font-size="10" fill="#ffd28a" font-weight="bold">BUNKER 1 (SEARCHLIGHT)</text>
  <circle cx="475" cy="158" r="18" fill="rgba(255,90,60,0.22)" stroke="#ff6b4d" stroke-width="1.8"/>
  <text x="415" y="136" font-family="monospace" font-size="10" fill="#ffb09e" font-weight="bold">BUNKER 2 (EAST MG)</text>
  <circle cx="340" cy="88" r="22" fill="rgba(255,68,52,0.28)" stroke="#ff543d" stroke-width="2"/>
  <text x="275" y="54" font-family="monospace" font-size="11" fill="#ffc4ba" font-weight="bold">BUNKER 3 — SUMMIT FLAG</text>
  <!-- Starting Staging Hollow -->
  <rect x="295" y="336" width="90" height="22" rx="3" fill="#2c4a3c" stroke="#9be2be"/>
  <text x="340" y="351" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#e6fff2" font-weight="bold">NIGHT BASE</text>
  <text x="25" y="368" font-family="monospace" font-size="9.5" fill="#88a2c2">NH-1D DRAS HIGHWAY (BELOW)</text>
`;

const BOUNDS = { minX: -36, maxX: 36, minZ: -74, maxZ: 120 }; // Where the player can go

export default {
  id: 'ch03-tololing',
  label: 'CH 3',
  title: 'Tololing',
  date: 'June 1999',
  atmosphere: 'night',
  fogDensityOverride: 0.0068,
  windLevel: 0.072,
  windFreq: 400,
  allowEnemyFire: false, // Holds all distant fire until player breaks stealth or gets spotted!
  endingLine: 'Naik Joseph: "Take my medic kit, Arjun… keep them alive on Point 5140."',
  historicalNote:
    'Historical Context: After costly daylight failures, Indian infantry assaulted the towering Tololing ridge overlooking NH-1D under cover of darkness in mid-June 1999, clearing fortified bunkers rock by rock. Its recapture reopened the Dras highway and marked the turning point of Operation Vijay. HAL Cheetah helicopters lifted the wounded from high, improvised landing spots and are credited with rescuing over 700 soldiers from the front lines. The squad shown here is fictional.',

  surfaceAt(x, z) {
    return this._screeZones.some((s) => Math.hypot(x - s.x, z - s.z) < s.r) ? 'gravel' : null;
  },

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, cutscene, featureHud, input, audio } = ctx;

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
    });

    // Moonlit silhouettes, scree rocks & distant twinkling NH-1D lights far down the south cliff!
    world.add(KargilGraphics.horizonPeaks(340, 165));
    world.add(KargilGraphics.screeRocks(H, quality === 'low' ? 120 : 320, 180, (x, z) => Math.abs(x - trailX(z)) < 5.5));
    world.add(KargilGraphics.crags(H, { inner: BOUNDS, area: 280, n: quality === 'low' ? 14 : 44, mat: KargilGraphics.rockMaterial(19.0, quality !== 'low') }));
    const drasLights = new THREE.Group();
    for (let i = -8; i <= 8; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: KargilGraphics.starFlareTexture(),
          color: i % 2 === 0 ? 0xffd27a : 0xff8c48,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sp.position.set(i * 11, -18, 152 + Math.sin(i) * 6);
      sp.scale.setScalar(2.4);
      drasLights.add(sp);
    }
    world.add(drasLights);

    const obstacles = [];
    // Switchback boulder cover along the stealth climb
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
      const bm = placeOnTerrain(KargilGraphics.boulder(b.r, KargilGraphics.rockMaterial(19.0, quality !== 'low')), H, b.x, b.z, b.z * 0.2, b.r * 0.25);
      world.add(bm);
      obstacles.push({ x: b.x, z: b.z, r: b.r * 0.85, h: b.r * 1.15, y: H(b.x, b.z), blocksLOS: true, material: 'rock', mesh: bm });
    });

    // Crunchy loose gravel noise zones along switchbacks (shown as dense rubble)
    const screeZones = [
      { x: trailX(74), z: 74, r: 6.5 },
      { x: trailX(42), z: 42, r: 6.2 },
    ];
    this._screeZones = screeZones;
    screeZones.forEach((sc) => {
      const local = (x, z) => H(x + sc.x, z + sc.z);
      const rubble = KargilGraphics.screeRocks(local, quality === 'low' ? 60 : 150, sc.r * 2, (x, z) => Math.hypot(x, z) > sc.r);
      rubble.position.set(sc.x, 0, sc.z);
      world.add(rubble);
    });

    // 3 Sealed Fortified Bunkers (West Searchlight, East Gunner, Summit Command)
    this._bunkers = [
      addSealedBunker(world, obstacles, H, -24, -18, 0.35, 'West Searchlight Bunker'),
      addSealedBunker(world, obstacles, H, 24, -22, -0.35, 'East Gunner Bunker'),
      addSealedBunker(world, obstacles, H, 0, -64, 0, 'Summit Command Bunker'),
    ];
    this._braziers = [
      addBrazier(world, -19.5, H(-19.5, -14), -14),
      addBrazier(world, 19.5, H(19.5, -18), -18),
      addBrazier(world, -4.5, H(-4.5, -58), -58),
      addBrazier(world, 4.5, H(4.5, -58), -58),
      addBrazier(world, trailX(60) + 2.8, H(trailX(60) + 2.8, 60), 60),
    ];

    // 2 Sweeping Bunker Searchlights (Searchlight 1 shuts off when West Bunker clears!)
    this._searchlights = [
      createSearchlightCone(world, -24, H(-24, -18), -16.5, 0.42, 36, 0.55, 0.48, 0.2),
      createSearchlightCone(world, 24, H(24, -22), -20.5, -0.42, 36, 0.55, 0.52, 1.8),
    ];

    // Scavenge Ammo Crates inside Bunkers 1 & 2 (vital because starting ammo is tight!)
    this._ammoCrates = [
      { pos: new THREE.Vector3(-24, H(-24, -14.2), -14.2), used: false },
      { pos: new THREE.Vector3(24, H(24, -18.2), -18.2), used: false },
      { pos: new THREE.Vector3(0, H(0, 18), 18), used: false },
    ].map((c) => {
      const mesh = placeOnTerrain(createAsset('crate'), H, c.pos.x, c.pos.z, 0.2);
      const ring = new THREE.Mesh(
        KargilGraphics.markerGeometry(1.1).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0x7fd89f, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })
      );
      ring.position.set(c.pos.x, c.pos.y + 0.14, c.pos.z);
      world.add(mesh, ring);
      return { ...c, ring };
    });

    // Summit Indian Flag (hidden/lowered until Bunker 3 clears!)
    const summitFlag = placeOnTerrain(createAsset('flag'), H, 4.2, -62.5, 0);
    summitFlag.visible = false;
    world.add(summitFlag);
    this._summitFlag = summitFlag;

    // Illumination flare light
    this._illumLight = new THREE.PointLight(0xffe19c, 0, 140);
    this._illumLight.position.set(0, 62, -32);
    world.add(this._illumLight);
    this._illumTimer = 0;

    // Squad & Base Cast
    const rao = placeOnTerrain(createSoldier('rao', 'insas'), H, -2.6, 114, 0.2);
    const imran = placeOnTerrain(createSoldier('imran', 'insas'), H, 3.0, 115, -0.3);
    world.add(rao, imran);
    this._rao = rao;
    this._imran = imran;

    // Limited Night-Raid Loadout (rewards silent takedowns & scavenging!)
    if (quality !== 'low') world.add(KargilGraphics.snowDrifts(H, obstacles, { minY: 14, bounds: BOUNDS }));

    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: BOUNDS,
      maxHealth: 100,
      magSize: 20,
      reserve: 20, // Tight ammo!
      grenades: 2,
    });
    player.weapons[1].ammo = 10;
    player.weapons[1].reserve = 10;
    player.smokeGrenades = 2;
    player.reset({ x: 0, z: 116, yaw: 0.0 });
    player.smokeGrenades = 2;

    // Keep Thapa & Joseph strictly silent & crouched/prone behind Arjun until stealth breaks!
    squad.setStealthMode(true);
    this.allowEnemyFire = false;

    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    squad.configure({ heightAt: H, obstacles, coverNodes });
    const thapaAlly = squad.spawnAlly({ id: 'thapa', role: 'thapa', x: 1.8, z: 113, ry: Math.PI, followOffset: { x: 2.0, z: -3.0 } });
    const josephAlly = squad.spawnAlly({ id: 'joseph', role: 'joseph', x: -1.6, z: 112.5, ry: Math.PI, followOffset: { x: -2.0, z: -3.5 } });
    this._thapaAlly = thapaAlly;
    this._josephAlly = josephAlly;
    this._thapa = thapaAlly.mesh;
    this._joseph = josephAlly.mesh;

    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => combat.applyExplosionDamage(pos, radius, dmg, player),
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

    // 2 Patrolling Stealth Sentries on switchbacks (prime [E] silent takedown targets!)
    const s1 = combat.spawnEnemy({
      id: 't-s1',
      role: 'rifleman',
      x: trailX(64),
      z: 64,
      range: 85,
      patrolPoints: [{ x: trailX(64) - 4, z: 64 }, { x: trailX(64) + 4, z: 64 }],
    });
    const s2 = combat.spawnEnemy({
      id: 't-s2',
      role: 'rifleman',
      x: trailX(36),
      z: 36,
      range: 85,
      patrolPoints: [{ x: trailX(36) - 4, z: 36 }, { x: trailX(36) + 4, z: 36 }],
    });
    // Bunker 1 defenders (West Searchlight)
    const b1a = combat.spawnEnemy({ id: 't-b1a', role: 'rifleman', x: -24, z: -15.5, range: 105 });
    const b1b = combat.spawnEnemy({ id: 't-b1b', role: 'flanker', x: -21.2, z: -19.5, range: 100 });
    // Bunker 2 defenders (East Gunner)
    const b2a = combat.spawnEnemy({ id: 't-b2a', role: 'gunner', x: 24, z: -19.5, range: 115 });
    const b2b = combat.spawnEnemy({ id: 't-b2b', role: 'caller', x: 21.2, z: -23.5, range: 105 });
    // Bunker 3 Summit defenders
    const b3a = combat.spawnEnemy({ id: 't-b3a', role: 'gunner', x: 0, z: -61.5, range: 120 });
    const b3b = combat.spawnEnemy({ id: 't-b3b', role: 'rifleman', x: -4.2, z: -65, range: 110 });
    const b3c = combat.spawnEnemy({ id: 't-b3c', role: 'flanker', x: 4.5, z: -65, range: 105 });
    this._bunkerGroups = [[b1a, b1b], [b2a, b2b], [b3a, b3b, b3c]];
    this._bunkerCleared = [false, false, false];
    void s1; void s2;

    // Chain enemy gunshot noise spikes onto StealthFeature while keeping compass blips intact!
    this._origOnEnemyShot = combat.onEnemyShot;
    combat.onEnemyShot = (pos) => {
      if (this._origOnEnemyShot) this._origOnEnemyShot(pos);
      if (this.stealth) {
        const d = Math.hypot(player.position.x - pos.x, player.position.z - pos.z);
        const spike = Math.max(0.28, Math.min(0.95, 1.0 - d / 145));
        this.stealth.addNoiseSpike(spike, 1.1);
      }
    };

    // Features: Stealth & Noise Meter + Altitude Breath + BriefingMap!
    this.stealth = new StealthFeature(featureHud, player, input, hud, audio);
    this.stealth.configure({
      searchlights: this._searchlights,
      screeZones,
      onSpotted: () => {
        this.allowEnemyFire = true;
        squad.setStealthMode(false);
        this._launchIlluminationFlare(ctx);
        combat.alertAll(player.position);
        hud.queueSubtitle('Imran (Radio)', '[STATIC] Illumination flare up! They have seen the squad — go loud! Smoke and grenades!', 4.0);
        hud.showToast('SPOTTED! Illumination flare up — take cover & clear the bunkers!', 3.6);
      },
      onTakedown: () => {
        if (ctx.stats) ctx.stats.kills += 1;
      },
    });
    this.altitude = new AltitudeStamina(featureHud, player, audio);
    this.nvg = new NightVisionFeature(featureHud, { engine: ctx.engine, atmosphere, input, audio, hud, camera: ctx.camera });
    this.briefingMap = new BriefingMap(featureHud, input, audio);

    // Checkpoints
    checkpoints.add({ id: 'cp-tololing-base', label: 'Night Base Hollow', x: 0, z: 106, heightAt: H, isStart: true });
    checkpoints.add({ id: 'cp-bunker-approach', label: 'Bunker Approach Ledge', x: 0, z: 16, radius: 6.0, heightAt: H });
    checkpoints.captureSnapshot('cp-tololing-base', player, combat, this.getCheckpointData());

    // State
    this.phase = 'intro'; // intro | stealth | assault | ending | done
    this.takedownHintShown = false;
    this.summitFlareLaunched = false;
    this.endingTriggered = false;
    this.time = 0;

    hud.setChapterMeta('CH 3 · TOLOLING', 'Moonlit Ridge Above NH-1D — June 1999', '');
    compass.setObjective({ label: 'BUNKER 1', x: -24, z: -18 });

    // === ACT I: MIDNIGHT BRIEFING (with Animated Night Tactical Map!) ===
    const sy = H(0, 114);
    cutscene.play(
      [
        {
          duration: 5.4,
          fov: 48,
          fromPos: new THREE.Vector3(10.5, sy + 5.2, 122),
          toPos: new THREE.Vector3(6.2, sy + 3.6, 115),
          fromLook: new THREE.Vector3(0, sy + 1.8, 108),
          toLook: new THREE.Vector3(0, sy + 12.0, -32),
          speaker: 'Battalion HQ (Radio)',
          text: '[STATIC] Daylight assaults on Tololing have failed. Move under midnight cloud cover, stay quiet, and take all three bunkers before dawn.',
          onStart: () => {
            audio.play('radioCall');
            this.briefingMap.showCutsceneOverlay({
              kicker: 'TOLOLING RIDGE · JUNE 1999 (NIGHT)',
              title: 'OPERATION VIJAY — NIGHT ASSAULT PLAN',
              svgInner: CH3_MAP_SVG,
              steps: [
                'Press <strong>[N]</strong> to flip down <strong>Night Vision Goggles</strong> (watch battery & flares).',
                'Climb quietly — watch the <strong>Noise Meter</strong> & gravel!',
                'Dodge bunker searchlights; use <strong>[E] silent takedown</strong> (+12 ammo).',
                'Clear <strong>Bunker 1</strong> (West), <strong>Bunker 2</strong> (East), & summit <strong>Bunker 3</strong>!',
              ],
            });
          },
        },
        {
          duration: 4.6,
          fov: 42,
          fromPos: new THREE.Vector3(5.6, sy + 1.95, 117.4),
          toPos: new THREE.Vector3(4.3, sy + 1.75, 116.0),
          fromLook: new THREE.Vector3(1.8, sy + 1.4, 113),
          toLook: new THREE.Vector3(1.8, sy + 1.45, 113),
          speaker: 'Havildar Thapa',
          text: 'Since the Mi-17 went down, no helicopter comes near this ridge. Tonight it is only us, on our own feet.',
        },
        {
          duration: 4.8,
          fov: 44,
          fromPos: new THREE.Vector3(-6.2, sy + 2.1, 118),
          toPos: new THREE.Vector3(-4.4, sy + 1.8, 115.5),
          fromLook: new THREE.Vector3(-2.6, sy + 1.4, 114),
          toLook: new THREE.Vector3(0, sy + 1.6, 106),
          speaker: 'Lt. Sameer Rao',
          text: 'Ammunition is tight tonight. Stay crouched or prone on the gravel, dodge the searchlights, and use silent takedowns on the sentries.',
        },
        {
          duration: 4.2,
          fov: 44,
          fromPos: new THREE.Vector3(2.8, sy + 1.8, 116.5),
          toPos: new THREE.Vector3(1.6, sy + 1.65, 114.8),
          fromLook: new THREE.Vector3(-1.6, sy + 1.35, 112.5),
          toLook: new THREE.Vector3(-1.6, sy + 1.35, 112.5),
          speaker: 'Naik Joseph',
          text: 'I am right behind you, Arjun. Keep low and watch the braziers — light gives us away faster than footsteps.',
        },
      ],
      {
        onComplete: () => {
          this.briefingMap.hideCutsceneOverlay();
          this.phase = 'stealth';
          this.stealth.setEnabled(true);
          this.nvg.setEnabled(true);
          hud.showToast('Press [N] to toggle Night Vision Goggles', 3.4);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _launchIlluminationFlare(ctx) {
    this._illumTimer = 18.0;
    ctx.audio.play('illuminationFlare');
    ctx.combat.spawnFlare(new THREE.Vector3(0, this._H(0, -32) + 8, -32));
  },

  _playEndingScene(ctx) {
    if (this.endingTriggered) return;
    this.endingTriggered = true;
    this.phase = 'ending';
    this.stealth.setEnabled(false);
    if (this.nvg) this.nvg.setEnabled(false);
    this._summitFlag.visible = true;

    const { cutscene, atmosphere, audio } = ctx;
    const fy = this._H(0, -62);
    const jx = -1.2;
    const jz = -60.5;
    const jy = this._H(jx, jz);

    if (this._josephAlly) this._josephAlly.active = false;
    this._joseph.position.set(jx, jy, jz);
    this._joseph.rotation.set(0, 0, 0);
    this._joseph.userData.setPose('idle', 0, 0.1);

    // The Cheetah sets down on the clear shelf east of the flag
    const pad = new THREE.Vector3(11.5, this._H(11.5, -56.5) + 0.12, -56.5);
    const inbound = new THREE.Vector3(50, pad.y + 13, -18);
    const homeward = new THREE.Vector3(44, pad.y + 15, 34);
    const { patient } = this._cheetah.mesh.userData;

    cutscene.play(
      [
        {
          duration: 3.4,
          fov: 46,
          fromPos: new THREE.Vector3(9.5, fy + 3.2, -52),
          toPos: new THREE.Vector3(6.8, fy + 2.4, -56),
          fromLook: new THREE.Vector3(2.8, fy + 2.0, -62.5),
          toLook: new THREE.Vector3(jx, jy + 1.2, jz),
          speaker: 'Lt. Sameer Rao',
          text: 'Tololing crest is ours! Hold the top while Imran calls in the flag!',
        },
        {
          duration: 3.0,
          fov: 40,
          fromPos: new THREE.Vector3(jx + 4.4, jy + 1.8, jz + 4.8),
          toPos: new THREE.Vector3(jx + 2.8, jy + 1.35, jz + 3.2),
          fromLook: new THREE.Vector3(jx, jy + 1.25, jz),
          toLook: new THREE.Vector3(jx, jy + 0.85, jz),
          speaker: 'Havildar Thapa',
          text: 'SNIPER ON THE LAST LEDGE — JOSEPH, GET DOWN!',
          onStart: () => {
            audio.play('enemyShot');
            setTimeout(() => {
              audio.play('hurt');
              this._joseph.userData.setPose('wounded', 0, 0.25);
            }, 650);
          },
          onUpdate: (_t, lt) => {
            if (lt > 0.65) this._joseph.userData.setPose('wounded', lt, 0.03);
          },
        },
        {
          duration: 3.2,
          fov: 38,
          fromPos: new THREE.Vector3(jx + 2.6, jy + 1.15, jz + 2.8),
          toPos: new THREE.Vector3(jx + 2.0, jy + 1.0, jz + 2.2),
          fromLook: new THREE.Vector3(jx, jy + 0.72, jz),
          toLook: new THREE.Vector3(jx, jy + 0.75, jz),
          speaker: 'Sepoy Arjun Singh',
          text: 'JOSEPH!! Hold still — I have the dressing, stay with me!',
          onUpdate: (_t, lt) => this._joseph.userData.setPose('wounded', lt, 0.03),
        },
        {
          duration: 4.8,
          fov: 38,
          fromPos: new THREE.Vector3(jx - 2.2, jy + 1.1, jz + 2.4),
          toPos: new THREE.Vector3(jx - 1.6, jy + 0.95, jz + 1.9),
          fromLook: new THREE.Vector3(jx, jy + 0.75, jz),
          toLook: new THREE.Vector3(jx, jy + 0.78, jz),
          speaker: 'Naik Joseph',
          text: 'My hands are shaking, Arjun… take my medic kit. You have to keep them alive on Point 5140.',
          onUpdate: (_t, lt) => this._joseph.userData.setPose('wounded', lt, 0.03),
        },
        {
          duration: 3.4,
          fov: 40,
          fromPos: new THREE.Vector3(jx - 1.6, jy + 0.95, jz + 1.9),
          toPos: new THREE.Vector3(jx + 0.8, jy + 1.4, jz + 2.8),
          fromLook: new THREE.Vector3(jx, jy + 0.78, jz),
          toLook: new THREE.Vector3(0, fy + 1.2, -64),
          speaker: 'Sepoy Arjun Singh',
          text: 'I will bring you down first, Naik sahib. I promise.',
          onUpdate: (_t, lt) => this._joseph.userData.setPose('wounded', lt, 0.03),
        },
        {
          duration: 4.2,
          fov: 48,
          fromPos: new THREE.Vector3(jx + 4.5, jy + 2.8, jz + 5.5),
          toPos: new THREE.Vector3(6.5, fy + 4.4, -54),
          fromLook: new THREE.Vector3(4.2, fy + 2.2, -62.5),
          toLook: new THREE.Vector3(-12, fy + 12, -160),
          speaker: 'Havildar Thapa',
          text: 'Dawn is breaking over Dras. Get him on the litter — 5140 is next.',
          onUpdate: (_t, lt) => {
            atmosphere.blendTo('dawn', THREE.MathUtils.smoothstep(lt, 0, 4.2) * 0.45); // First light only
            this._joseph.userData.setPose('wounded', lt, 0.03);
          },
        },
        {
          duration: 6.4,
          fov: 50,
          fromPos: new THREE.Vector3(1.6, fy + 2.3, -51.2),
          toPos: new THREE.Vector3(2.4, fy + 2.0, -51.8),
          fromLook: new THREE.Vector3(26, pad.y + 7, -42),
          toLook: new THREE.Vector3(11.5, pad.y + 1.6, -56.5),
          speaker: 'Cheetah Pilot (Radio)',
          text: '[STATIC] Cheetah coming in to your flag. There is hardly any air up here, so I cannot shut down. Bring him to me quickly!',
          onStart: () => audio.play('radioCall'),
          onUpdate: (_t, lt) => {
            this._cheetah.fly(inbound, pad, lt, 6, 'arrive');
            this._joseph.userData.setPose('wounded', lt, 0.03);
          },
        },
        {
          duration: 6.2,
          fov: 48,
          fromPos: new THREE.Vector3(3.0, fy + 2.0, -50.5),
          toPos: new THREE.Vector3(3.4, fy + 2.4, -50.0),
          fromLook: new THREE.Vector3(11.5, pad.y + 1.5, -56.0),
          toLook: new THREE.Vector3(30, pad.y + 9, -14),
          speaker: 'Sepoy Arjun Singh',
          text: 'Fly safe, Naik sahib. I will look after your kit until you come back for it.',
          onStart: () => {
            this._joseph.visible = false; // Strapped to the litter now
            patient.visible = true;
          },
          onUpdate: (_t, lt) => this._cheetah.fly(pad, homeward, Math.max(0, lt - 1.4), 6.2, 'leave'),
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
    const { player, hud, combat, cutscene, input, audio, compass, checkpoints } = ctx;
    this.time += dt;
    this.air.update(dt);
    if (this._summitFlag?.visible && this._summitFlag.userData.wave) this._summitFlag.userData.wave(this.time);
    for (const br of this._braziers) {
      const f = flicker(this.time, br.light.position.x);
      br.light.intensity = 7.5 * f;
      br.glow.scale.setScalar(1.45 + f * 0.28);
    }
    if (this._illumTimer > 0) {
      this._illumTimer -= dt;
      this._illumLight.intensity = Math.max(0, Math.min(1, this._illumTimer / 4) * 32);
    }

    if (this.altitude) {
      this.altitude.update(dt, { active: !cutscene.active && this.phase !== 'ending' });
    }
    if (this.nvg) {
      this.nvg.update(dt, { flareActive: this._illumTimer > 0 });
    }
    if (cutscene.active) return;

    // Active smoke concealment lowers detection inside StealthFeature
    const clouds = ctx.physics.getActiveSmokeClouds ? ctx.physics.getActiveSmokeClouds() : [];
    const inSmoke = clouds.some((sc) => Math.hypot(sc.x - player.position.x, sc.z - player.position.z) < sc.radius + 8.0);
    hud.setSmokeConcealed(inSmoke);

    let prompt = this.stealth.update(dt, combat.enemies, inSmoke);

    // If Arjun fires loudly or alerts any bunker enemy, immediately transition comrades & bunkers to combat!
    if (!this.stealth.compromised && (player.muzzleTimer > 0 || combat.blackboard.squadAlerted)) {
      this.stealth.compromised = true;
      this.stealth.awareness = 100;
      this.allowEnemyFire = true;
      ctx.squad.setStealthMode(false);
      this._launchIlluminationFlare(ctx);
      combat.alertAll(player.position);
      hud.queueSubtitle('Imran (Radio)', '[STATIC] Illumination flare up! They have seen the squad — go loud! Smoke and grenades!', 4.0);
    }

    // Early silent takedown tutorial cue
    if (!this.takedownHintShown && player.position.z < 76) {
      this.takedownHintShown = true;
      hud.queueSubtitle('Havildar Thapa', 'Quiet now. Creep behind that lantern sentry and press E to drop him without a shot.', 4.4);
    }

    // Check ammo crate scavenging
    for (const cr of this._ammoCrates) {
      if (!cr.used) {
        cr.ring.scale.setScalar(1 + Math.sin(this.time * 4.5) * 0.1);
        if (!prompt && Math.hypot(player.position.x - cr.pos.x, player.position.z - cr.pos.z) < 3.0) {
          prompt = '[E] Scavenge Ammo Cache (+24 rounds, +1 frag, +1 smoke)';
          if (input.consumeJustPressed('KeyE')) {
            cr.used = true;
            cr.ring.visible = false;
            player.addAmmo(24);
            player.grenades += 1;
            player.smokeGrenades += 1;
            audio.play('reload');
            hud.showToast('Ammo scavenged (+24 rounds, +1 frag, +1 smoke)', 2.4);
          }
        }
      }
    }

    // Trigger summit illumination flare once pushing close to Bunker 3
    if (!this.summitFlareLaunched && player.position.z < -36) {
      this.summitFlareLaunched = true;
      this._launchIlluminationFlare(ctx);
    }

    // Check bunker clearing status
    this._bunkerGroups.forEach((grp, idx) => {
      if (!this._bunkerCleared[idx] && grp.every((e) => !e.alive)) {
        this._bunkerCleared[idx] = true;
        if (idx === 0) {
          this._searchlights[0].active = false;
          hud.queueSubtitle('Havildar Thapa', 'Searchlight down! Scavenge the crate and move on the next bunker.', 3.6);
        } else if (idx === 1) {
          this._searchlights[1].active = false;
          checkpoints.captureSnapshot('cp-summit-push', player, combat, this.getCheckpointData());
          hud.queueSubtitle('Havildar Thapa', 'Two down! Only the summit command bunker left — stay together!', 3.6);
        }
      }
    });

    const clearedCount = this._bunkerCleared.filter(Boolean).length;
    if (clearedCount < 3) {
      const nextIdx = this._bunkerCleared.findIndex((c) => !c);
      const nb = this._bunkers[nextIdx];
      compass.setObjective({ label: `BUNKER ${nextIdx + 1}`, x: nb.x, z: nb.z });
      hud.setObjective(
        player.position.z > 24
          ? 'Stealth climb Tololing! [N] Night Vision · Watch Noise Meter · [E] takedowns.'
          : `Clear all 3 fortified bunkers (${nb.name} ahead · [N] NVG).`,
        `BUNKERS: ${clearedCount} / 3 · HOSTILES: ${combat.aliveCount()}`
      );
    } else {
      hud.setSmokeConcealed(false);
      this._playEndingScene(ctx);
      return;
    }

    hud.setPrompt(prompt);
  },

  getCheckpointData() {
    return {
      phase: this.phase,
      bunkerCleared: [...this._bunkerCleared],
      summitFlareLaunched: this.summitFlareLaunched,
      stealth: this.stealth ? this.stealth.getState() : null,
      nvg: this.nvg ? this.nvg.getState() : null,
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this.phase = data.phase || 'stealth';
    if (Array.isArray(data.bunkerCleared)) {
      this._bunkerCleared = [...data.bunkerCleared];
      this._searchlights.forEach((sl, idx) => {
        if (this._bunkerCleared[idx]) sl.active = false;
      });
    }
    this.summitFlareLaunched = !!data.summitFlareLaunched;
    if (this.stealth) {
      this.stealth.restoreState(data.stealth);
      this.stealth.setEnabled(this.phase !== 'intro' && this.phase !== 'ending');
      this.allowEnemyFire = !!this.stealth.compromised;
      if (this._lastCtx?.squad) this._lastCtx.squad.setStealthMode(!this.stealth.compromised);
    }
    if (this.nvg) {
      this.nvg.setEnabled(this.phase !== 'intro' && this.phase !== 'ending');
      this.nvg.restoreState(data.nvg);
    }
    if (this.altitude) this.altitude.reset();
  },

  dispose() {
    if (this._lastCtx?.combat && this._origOnEnemyShot !== undefined) {
      this._lastCtx.combat.onEnemyShot = this._origOnEnemyShot;
    }
    if (this._lastCtx?.squad) {
      this._lastCtx.squad.setStealthMode(false);
    }
    if (this.air) {
      this.air.dispose();
      this.air = null;
    }
    if (this.stealth) {
      this.stealth.dispose();
      this.stealth = null;
    }
    if (this.nvg) {
      this.nvg.dispose();
      this.nvg = null;
    }
    if (this.altitude) {
      this.altitude.dispose();
      this.altitude = null;
    }
    if (this.briefingMap) {
      this.briefingMap.dispose();
      this.briefingMap = null;
    }
    this._bunkers = [];
    this._braziers = [];
    this._searchlights = [];
    this._ammoCrates = [];
    this._bunkerGroups = [];
    this._summitFlag = null;
    this._illumLight = null;
    this._H = null;
  },
};
