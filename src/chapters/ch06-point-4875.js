/* Chapter 6: Point 4875 (July 1999)
   Exhausted final battle featuring:
   - Escalating 3-wave counterattack defence (src/features/wave-defense.js)
   - Limited single-use supply crates (3 total — NO infinite respawns!), flown in by a Mi-17
   - All learned systems together: cold meter (mild), squad orders [V/X/N], medic kit [H],
     optional flanking rope [E+W], and 2 final friendly Bofors artillery shells [Y].
   - Mid-chapter cutscene: Thapa stays behind on the saddle to hold the rear.
   - Final push up Point 4875 & ending cutscene where Thapa hands Arjun his notebook of names. */
import { THREE } from '../core/three-global.js';
import { say } from '../core/dom.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, placeOnTerrain } from '../core/model-loader.js';
import { WaveDefenseFeature } from '../features/wave-defense.js';
import { ColdMeterFeature } from '../features/cold-meter.js';
import { ArtillerySystem } from '../features/artillery.js';
import { RopeClimbFeature } from '../features/rope-climb.js';
import { SquadOrdersFeature } from '../features/squad-orders.js';
import { MedicKitFeature } from '../features/medic.js';
import { BriefingMap } from '../features/briefing-map.js';
import { AirSupport } from '../features/air-support.js';
import { flicker } from '../core/flashes.js';

function createPoint4875HeightFn() {
  return (x, z) => {
    let h = 6.0;
    if (z > 48) {
      h = 6.0;
    } else if (z > 42) {
      const u = (48 - z) / 6;
      h = 6.0 + u * 4.5;
    } else if (z > 14) {
      h = 10.5; // Fortified Saddle Defense Ring
    } else if (z > -12) {
      const u = (14 - z) / 26;
      h = 10.5 + u * u * 16.0; // Final Steep Ridge Climb!
    } else {
      h = 26.5; // Point 4875 Crest (~16,000 ft)
    }

    const onSaddle = Math.abs(x) < 20 && z > 16 && z < 44;
    const onRope = Math.abs(x - 12) < 5 && z > -15 && z < 17;
    const onCrest = Math.hypot(x + 11, z + 24) < 9 || Math.hypot(x - 7, z + 30) < 9 || Math.hypot(x, z + 34) < 7;
    if (!onSaddle && !onRope && !onCrest) h += Math.sin(x * 0.11 + z * 0.09) * 0.9;
    // Rising West & East rocky flank shoulders so counterattacks crest over high ridges & draws!
    if (Math.abs(x) > 19 && z < 36) {
      h += Math.min(11.5, (Math.abs(x) - 19) * 0.42);
    }
    if (z < -48) h -= (-48 - z) * 0.8;
    if (z > 76) h -= (z - 76) * 0.8;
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

function addSandbagArc(world, obstacles, H, x, z, ry = 0) {
  world.add(placeOnTerrain(createAsset('sandbagWall', 5, 2), H, x, z, ry));
  const y = H(x, z);
  obstacles.push(
    { x: x - 1.2 * Math.cos(ry), z: z + 1.2 * Math.sin(ry), r: 0.95, h: 1.15, y, blocksLOS: true, material: 'dirt' },
    { x, z, r: 0.95, h: 1.15, y, blocksLOS: true, material: 'dirt' },
    { x: x + 1.2 * Math.cos(ry), z: z - 1.2 * Math.sin(ry), r: 0.95, h: 1.15, y, blocksLOS: true, material: 'dirt' }
  );
}

function addWarmBrazier(world, H, x, z) {
  const y = H(x, z);
  world.add(placeOnTerrain(createAsset('bonfire'), H, x, z, 0));
  const light = new THREE.PointLight(0xff9238, 9.0, 22);
  light.position.set(x, y + 1.1, z);
  world.add(light);
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: KargilGraphics.starFlareTexture(),
      color: 0xffa042,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  glow.position.set(x, y + 0.78, z);
  glow.scale.setScalar(1.75);
  world.add(glow);
  return { x, z, r: 6.0, light, glow };
}

const CH6_MAP_SVG = `
  <defs>
    <pattern id="bmap-grid6" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(220,185,150,0.16)" stroke-width="0.9"/>
    </pattern>
    <marker id="bmap-arr6" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#ffbe68"/>
    </marker>
  </defs>
  <rect width="680" height="390" fill="#231c1e"/>
  <rect width="680" height="390" fill="url(#bmap-grid6)"/>
  <g fill="none" stroke="rgba(235,195,160,0.28)" stroke-width="1.2">
    <path d="M 40 315 Q 340 270, 640 315"/>
    <path d="M 90 215 Q 340 175, 590 215"/>
    <path d="M 165 110 Q 340 70, 515 110"/>
  </g>
  <rect x="235" y="232" width="210" height="44" rx="10" fill="rgba(240,175,85,0.14)" stroke="#f0af55" stroke-dasharray="6 4"/>
  <text x="272" y="258" font-family="monospace" font-size="10.5" fill="#ffe1ad" font-weight="bold">SADDLE DEFENCE (3 WAVES)</text>
  <circle cx="255" cy="268" r="5" fill="#7bc2e8"/>
  <circle cx="340" cy="272" r="5" fill="#f59d38"/>
  <circle cx="425" cy="268" r="5" fill="#dc4a40"/>
  <path d="M 340 226 L 340 120" fill="none" stroke="#ffbe68" stroke-width="2.6" stroke-dasharray="7 5" marker-end="url(#bmap-arr6)"/>
  <path d="M 435 226 L 455 140 L 380 96" fill="none" stroke="#96d6ff" stroke-width="2" stroke-dasharray="4 4" marker-end="url(#bmap-arr6)"/>
  <text x="458" y="182" font-family="monospace" font-size="9.5" fill="#b8e4ff">EAST ROPE</text>
  <circle cx="275" cy="96" r="18" fill="rgba(255,95,62,0.22)" stroke="#ff7a52" stroke-width="1.8"/>
  <circle cx="385" cy="84" r="20" fill="rgba(255,70,52,0.28)" stroke="#ff5c42" stroke-width="2"/>
  <text x="285" y="48" font-family="monospace" font-size="11.5" fill="#ffe4d8" font-weight="bold">POINT 4875 CREST</text>
`;

const BOUNDS = { minX: -28, maxX: 28, minZ: -44, maxZ: 60 }; // Where the player can go

export default {
  id: 'ch06-point-4875',
  label: 'CH 6',
  title: 'Point 4875',
  date: 'July 1999',
  atmosphere: 'dusk',
  fogDensityOverride: 0.0068,
  windLevel: 0.068,
  windFreq: 390,
  allowEnemyFire: true,
  endingLine: 'Thapa hands Arjun his notebook of names and tells him to keep it going.',
  historicalNote:
    'Historical Context: In early July 1999, Indian soldiers fought exhaustingly up Point 4875 (later renamed Batra Top) against heavy counterattacks, sealing victory in the Mushkoh Valley before the final ceasefire. Mi-17 helicopters, no longer flying as gunships, kept carrying supplies and troops to the front throughout the war. The squad depicted here is fictional.',

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, cutscene, featureHud, input, audio, decals } = ctx;

    const segs = quality === 'low' ? 104 : quality === 'high' ? 168 : 136;
    const land = KargilGraphics.terrain(240, 56, segs, {
      snowLine: 18.0,
      erosionSteps: quality === 'low' ? 6 : 12,
      heightFn: createPoint4875HeightFn(),
      usePbr: quality !== 'low',
      crags: { ...BOUNDS },
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._H = H;

    atmosphere.apply('dusk', { heightAt: H, quality, fogDensityOverride: this.fogDensityOverride, fogBaseY: 6.0 });
    world.add(KargilGraphics.horizonPeaks(320, 155));
    world.add(KargilGraphics.screeRocks(H, quality === 'low' ? 110 : 250, 165, (x, z) => Math.abs(x) < 12 && z > 14 && z < 46));
    world.add(KargilGraphics.crags(H, { inner: BOUNDS, area: 240, n: quality === 'low' ? 14 : 44, mat: KargilGraphics.rockMaterial(18.0, quality !== 'low') }));

    this.air = new AirSupport(world, audio, combat, H);
    this._mi17 = this.air.add('mi17');

    const obstacles = [];
    // Fortified Saddle horseshoe sandbag walls
    addSandbagArc(world, obstacles, H, -7.2, 31.5, 0.28);
    addSandbagArc(world, obstacles, H, 0, 30.2, 0);
    addSandbagArc(world, obstacles, H, 7.2, 31.5, -0.28);

    // Warm brazier behind the center parapet
    this._braziers = [addWarmBrazier(world, H, -2.5, 36.5)];
    // Field radio mast for atmosphere
    world.add(placeOnTerrain(createAsset('radio'), H, 3.6, 36.8, -0.4));

    // Hillside boulders framing the upper approach draws (enemies descend from behind these!)
    const ridgeRocks = [
      [-15, 14.5, 1.8],
      [-5.5, 13.5, 1.5],
      [4.5, 13.0, 1.6],
      [15.5, 14.5, 1.8],
      [-21, 20.5, 2.0],
      [21, 20.5, 2.0],
    ];
    const ridgeRockMat = KargilGraphics.rockMaterial(18.0, quality !== 'low');
    for (const [rx, rz, rr] of ridgeRocks) {
      const rock = placeOnTerrain(KargilGraphics.boulder(rr * 0.9, ridgeRockMat), H, rx, rz, rx * 0.37, rr * 0.22);
      world.add(rock);
      obstacles.push({ x: rx, z: rz, r: rr * 0.8, h: rr * 0.95, y: H(rx, rz), blocksLOS: true, material: 'rock', mesh: rock });
    }

    // 2 Final Crest Sealed Bunkers (Point 4875 Push)
    this._bunkers = [
      addSealedBunker(world, obstacles, H, -11, -24, 0.22, 'West Crest Sangar'),
      addSealedBunker(world, obstacles, H, 7, -30, -0.25, 'Point 4875 Command Bunker'),
    ];
    this._crestGroups = [];
    this._crestCleared = [false, false];

    const flag = placeOnTerrain(createAsset('flag'), H, 0, -34, 0);
    flag.visible = false;
    world.add(flag);
    this._flag = flag;

    // Player — deliberately tight starting supplies!
    if (quality !== 'low') world.add(KargilGraphics.snowDrifts(H, obstacles, { minY: 13.5, bounds: BOUNDS }));

    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: BOUNDS,
      maxHealth: 100,
      magSize: 20,
      reserve: 60,
      grenades: 2,
    });
    player.smokeGrenades = 2;
    player.reset({ x: 0, z: 38.5, yaw: 0 });
    player.smokeGrenades = 2;

    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    squad.configure({ heightAt: H, obstacles, coverNodes });
    this._thapaAlly = squad.spawnAlly({ id: 'thapa', role: 'thapa', x: 2.6, z: 34.0, ry: Math.PI, followOffset: { x: 2.4, z: -2.6 } });
    this._raoAlly = squad.spawnAlly({ id: 'rao', role: 'rao', x: -2.8, z: 34.5, ry: Math.PI, followOffset: { x: -2.4, z: -3.0 } });

    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => combat.applyExplosionDamage(pos, radius, dmg, player),
    });
    combat.configure({
      heightAt: H,
      obstacles,
      coverNodes,
      reinforcementSpawns: [{ x: 0, z: 16.5 }],
      maxReinforcementWaves: 1,
    });
    combat.setDifficulty(ctx.difficulty || 'kargil');

    // Crest defenders (ignoreGlobalAlert keeps them holding Point 4875 until Act IV Final Push!)
    const c1 = combat.spawnEnemy({ id: 'p4875-c1', role: 'rifleman', x: -11, z: -21.5, range: 50 });
    const c2 = combat.spawnEnemy({ id: 'p4875-c2', role: 'flanker', x: -8.0, z: -25.2, range: 50 });
    const c3 = combat.spawnEnemy({ id: 'p4875-c3', role: 'gunner', x: 7, z: -27.5, range: 52 });
    const c4 = combat.spawnEnemy({ id: 'p4875-c4', role: 'caller', x: 4.5, z: -31.8, range: 50 });
    const c5 = combat.spawnEnemy({ id: 'p4875-c5', role: 'rifleman', x: 10.2, z: -31.5, range: 50 });
    this._crestGroups = [[c1, c2], [c3, c4, c5]];
    for (const grp of this._crestGroups) {
      for (const e of grp) e.ignoreGlobalAlert = true;
    }

    // Reused systems
    this.cold = new ColdMeterFeature(featureHud, player, hud, audio);
    this.cold.configure({ heatSources: this._braziers });

    this.artillery = new ArtillerySystem(featureHud, world, player, audio, decals);
    this.artillery.configure({
      heightAt: H,
      shelters: [],
      barriers: obstacles,
      onImpact: (pos, radius) => {
        combat.applyExplosionDamage(pos, radius + 3.5, 140, player);
      },
    });
    this.artyCallsLeft = 2;
    this.artyCooldown = 0;
    this.artyPill = document.createElement('div');
    this.artyPill.id = 'arty-call-hud';
    featureHud.appendChild(this.artyPill);

    this.ropes = new RopeClimbFeature(world, player, input, hud, audio);
    this.ropes.addRope({
      id: 'p4875-east-rope',
      bot: new THREE.Vector3(12, H(12, 15), 15),
      top: new THREE.Vector3(12, H(12, -13), -13),
      onReached: () => {
        if (this._raoAlly?.active) this._raoAlly.mesh.position.set(10.0, H(10.0, -15), -15);
        hud.showToast('Flanked Point 4875 via the East rock face!', 2.8);
      },
    });

    this.orders = new SquadOrdersFeature(featureHud, world, squad, input, hud, audio);
    this.medic = new MedicKitFeature(featureHud, player, input, hud, audio, { charges: 2 });
    this.briefingMap = new BriefingMap(featureHud, input, audio);

    // Wave Defence + 3 Finite Supply Crates
    this.waveDefense = new WaveDefenseFeature(featureHud, world, player, combat, input, hud, audio);
    this.waveDefense.configure({
      heightAt: H,
      perimeter: { x: 0, z: 32.5, radius: 19 },
      crates: [
        { id: 'cr-smoke', x: -8.8, z: 35.6, ammo: 30, smoke: 2, label: '+30 Ammo · +2 Smoke' },
        { id: 'cr-frag', x: 0.4, z: 33.4, ammo: 30, frag: 2, label: '+30 Ammo · +2 Frag' },
        { id: 'cr-med', x: 8.6, z: 35.4, ammo: 25, medic: true, label: '+25 Ammo · +1 Medic Charge' },
      ],
      waves: [
        {
          label: 'SCOUT PROBE',
          breather: 10,
          enemies: [
            // First point scouts descend the upper Point 4875 slope (36-46m uphill!)
            { role: 'rifleman', x: -6, z: -7, delay: 0, approach: { x: -7, z: 16.5 } },
            { role: 'rifleman', x: 4, z: -9, delay: 0.4, approach: { x: 3.5, z: 16.0 } },
            { role: 'rifleman', x: -16, z: -3, delay: 1.6, approach: { x: -14, z: 17.5 } },
            // Staggered flankers cresting West & East high shoulders!
            { role: 'flanker', x: -29, z: 6, delay: 2.8, approach: { x: -18, z: 22.0 } },
            { role: 'rifleman', x: 28, z: 5, delay: 3.6, approach: { x: 17, z: 21.0 } },
          ],
        },
        {
          label: 'HEAVY PUSH',
          breather: 10,
          enemies: [
            { role: 'gunner', x: -8, z: -10, delay: 0, approach: { x: -10, z: 15.5 } },
            { role: 'caller', x: 2, z: -11, delay: 0.6, approach: { x: 2, z: 14.5 } },
            { role: 'rifleman', x: -19, z: -1, delay: 1.8, approach: { x: -14, z: 17.5 } },
            { role: 'rifleman', x: 17, z: -2, delay: 2.4, approach: { x: 13, z: 16.5 } },
            { role: 'flanker', x: 31, z: 7, delay: 3.8, approach: { x: 19, z: 22.5 } },
            { role: 'rifleman', x: -30, z: 7, delay: 4.5, approach: { x: -18, z: 22.5 } },
          ],
        },
        {
          label: 'FINAL SURGE',
          breather: 0,
          enemies: [
            { role: 'gunner', x: -11, z: -10, delay: 0, approach: { x: -11, z: 15.5 } },
            { role: 'caller', x: 3, z: -11, delay: 0.4, approach: { x: 4, z: 14.5 } },
            { role: 'rifleman', x: -2, z: -8, delay: 1.2, approach: { x: -2, z: 16.0 } },
            { role: 'gunner', x: 14, z: -7, delay: 2.0, approach: { x: 11, z: 16.0 } },
            { role: 'flanker', x: -32, z: 6, delay: 3.2, approach: { x: -19, z: 23.0 } },
            { role: 'flanker', x: 32, z: 6, delay: 3.8, approach: { x: 19, z: 23.0 } },
            { role: 'rifleman', x: 22, z: -1, delay: 5.0, approach: { x: 15, z: 19.0 } },
          ],
        },
      ],
      onCrateUsed: (c) => {
        if (c.medic && this.medic) {
          this.medic.setCharges(this.medic.charges + 1);
        }
      },
      onWaveStart: (idx) => {
        if (idx === 0) hud.queueSubtitle('Havildar Thapa', 'First wave coming down from the upper ridge! Watch the crest and both shoulders!', 4.2);
        else if (idx === 1) hud.queueSubtitle('Lt. Sameer Rao', 'Heavy push from the north! Drop the radio caller before he flares!', 4.0);
        else if (idx === 2) hud.queueSubtitle('Havildar Thapa', 'Final wave — everything we have left!', 3.4);
      },
      onWaveClear: (idx, isFinal) => {
        checkpoints.captureSnapshot(`cp-4875-w${idx + 1}`, player, combat, this.getCheckpointData());
        if (!isFinal) {
          hud.queueSubtitle('Havildar Thapa', 'Breathe. Ten seconds — grab what you need from the crates.', 3.8);
        }
      },
      onAllWavesClear: () => {
        this._playThapaStayCutscene(ctx);
      },
    });

    checkpoints.add({ id: 'cp-4875-start', label: 'Point 4875 Saddle', x: 0, z: 38.5, heightAt: H, isStart: true });
    checkpoints.captureSnapshot('cp-4875-start', player, combat, this.getCheckpointData());

    this.phase = 'intro'; // intro | waves | thapa_cut | push | ending | done
    this.time = 0;
    this._timers = [];
    this._camDir = new THREE.Vector3();
    this.endingTriggered = false;

    hud.setChapterMeta('CH 6 · POINT 4875', 'Hold the saddle against three waves.', '');
    compass.setObjective({ label: 'SADDLE LINE', x: 0, z: 24 });

    // === ACT I: EXHAUSTED BRIEFING ===
    const sy = H(0, 35);
    const hover = new THREE.Vector3(4, sy + 1.4, 61);
    const valley = new THREE.Vector3(-34, sy + 20, 142);
    cutscene.play(
      [
        {
          duration: 6.0,
          fov: 52,
          fromPos: new THREE.Vector3(-5.5, sy + 2.0, 40.5),
          toPos: new THREE.Vector3(-4.6, sy + 2.4, 39.8),
          fromLook: new THREE.Vector3(3, sy + 3.6, 60),
          toLook: new THREE.Vector3(-14, sy + 9, 100),
          speaker: 'Mi-17 Pilot (Radio)',
          text: '[STATIC] Three crates on the saddle, Point 4875. That is all this thin air will let me lift. Make them last!',
          onStart: () => audio.play('radioCall'),
          onUpdate: (_t, lt) => this._mi17.fly(hover, valley, Math.max(0, lt - 1.3), 6.4, 'leave'),
        },
        {
          duration: 5.0,
          fov: 48,
          fromPos: new THREE.Vector3(11.5, sy + 3.6, 44),
          toPos: new THREE.Vector3(7.4, sy + 2.5, 40),
          fromLook: new THREE.Vector3(0, sy + 1.5, 33),
          toLook: new THREE.Vector3(0, sy + 1.4, 32),
          speaker: 'Lt. Sameer Rao',
          text: 'We are short three men and running on fumes. Battalion needs Point 4875 before dawn.',
          onStart: () => {
            this.briefingMap.showCutsceneOverlay({
              kicker: 'POINT 4875 · JULY 1999 (DUSK)',
              title: 'HOLD THE SADDLE · FINAL PUSH',
              svgInner: CH6_MAP_SVG,
              steps: [
                'Hold the sandbag line against <strong>3 escalating waves</strong>.',
                'Only <strong>3 finite supply crates [E]</strong> — no respawns!',
                'Use everything learned: <strong>[Y] Bofors (2) · [V/X/N] · [H] Medic</strong>.',
                'Take the crest scree or <strong>East Rope [E+W]</strong> for the final push.',
              ],
            });
          },
        },
        {
          duration: 4.4,
          fov: 45,
          fromPos: new THREE.Vector3(-6.2, sy + 2.2, 39.5),
          toPos: new THREE.Vector3(-3.8, sy + 1.9, 36.8),
          fromLook: new THREE.Vector3(2.6, sy + 1.3, 33.8),
          toLook: new THREE.Vector3(0, sy + 1.2, 26),
          speaker: 'Havildar Thapa',
          text: 'Three supply crates on the ridge — no more coming up. Count every round, Arjun.',
        },
      ],
      {
        onComplete: () => {
          this.briefingMap.hideCutsceneOverlay();
          this.phase = 'waves';
          this.cold.setEnabled(true);
          this.artillery.setEnabled(true);
          this.orders.setEnabled(true);
          this.waveDefense.start();
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _callFriendlyArtillery(ctx) {
    if (this.artyCallsLeft <= 0 || this.artyCooldown > 0) return;
    const { camera, audio, hud } = ctx;
    camera.getWorldDirection(this._camDir);
    let hitPos = null;
    for (let dist = 16; dist <= 95; dist += 2.5) {
      const px = camera.position.x + this._camDir.x * dist;
      const py = camera.position.y + this._camDir.y * dist;
      const pz = camera.position.z + this._camDir.z * dist;
      if (py <= this._H(px, pz) + 1.2) {
        hitPos = new THREE.Vector3(px, this._H(px, pz), pz);
        break;
      }
    }
    if (!hitPos) {
      const px = ctx.player.position.x + this._camDir.x * 38;
      const pz = ctx.player.position.z + this._camDir.z * 38;
      hitPos = new THREE.Vector3(px, this._H(px, pz), pz);
    }

    this.artyCallsLeft -= 1;
    this.artyCooldown = 14.0;
    audio.play('artyCall');
    this.artillery.spawnBracket({
      centerX: hitPos.x,
      centerZ: hitPos.z,
      count: 3,
      spacing: 8.0,
      dirX: 1,
      dirZ: 0,
      stagger: 0.72,
      fuse: 2.6,
      radius: 9.0,
      damage: 14,
    });
    hud.showToast(`Final Bofors salvo inbound! (${this.artyCallsLeft} left)`, 2.8);
  },

  _playThapaStayCutscene(ctx) {
    if (this.phase === 'thapa_cut' || this.phase === 'push' || this.phase === 'ending' || this.phase === 'done') return;
    this.phase = 'thapa_cut';
    const { cutscene, checkpoints, player, combat, hud, audio } = ctx;

    // Lock Thapa behind the sandbag wall as rear guard
    this._thapaAlly.active = false;
    this._thapaAlly.mode = 'hold';
    this._thapaAlly.mesh.visible = true;
    this._thapaAlly.mesh.position.set(0.8, this._H(0.8, 32.8), 32.8);
    this._thapaAlly.mesh.rotation.y = 0; // Facing south/downhill watching the counterattack trail
    this._thapaAlly.mesh.userData.setPose('crouchAim', 0, 0.1);

    const ty = this._H(0.8, 32.8);
    cutscene.play(
      [
        {
          duration: 4.8,
          fov: 44,
          fromPos: new THREE.Vector3(6.0, ty + 2.2, 36.2),
          toPos: new THREE.Vector3(4.0, ty + 1.9, 34.4),
          fromLook: new THREE.Vector3(0.8, ty + 1.3, 32.8),
          toLook: new THREE.Vector3(0.8, ty + 1.2, 32.8),
          speaker: 'Havildar Thapa',
          text: 'More coming up the lower trail. You and Rao take the crest — I will hold the gun here.',
          onStart: () => audio.play('waveHorn'),
        },
        {
          duration: 2.6,
          fov: 42,
          fromPos: new THREE.Vector3(-4.2, ty + 1.9, 36.5),
          toPos: new THREE.Vector3(-3.0, ty + 1.8, 35.0),
          fromLook: new THREE.Vector3(0.4, ty + 1.3, 33.2),
          toLook: new THREE.Vector3(0.4, ty + 1.3, 33.2),
          speaker: 'Sepoy Arjun Singh',
          text: 'Havildar sahib — come with us!',
        },
        {
          duration: 3.4,
          fov: 44,
          fromPos: new THREE.Vector3(3.6, ty + 1.8, 30.8),
          toPos: new THREE.Vector3(2.8, ty + 1.9, 29.8),
          fromLook: new THREE.Vector3(0.8, ty + 1.2, 32.8),
          toLook: new THREE.Vector3(0.8, ty + 1.2, 32.8),
          speaker: 'Havildar Thapa',
          text: 'Go. Somebody has to keep this saddle shut.',
        },
      ],
      {
        onComplete: () => {
          this.phase = 'push';
          // Wake Point 4875 crest defenders now that the Final Push begins!
          for (const grp of this._crestGroups) {
            for (const e of grp) {
              e.ignoreGlobalAlert = false;
              e.range = 78;
            }
          }
          hud.showToast('Final Push! Take Point 4875 with Rao (scree path or East Rope [E+W]).', 3.4);
          checkpoints.captureSnapshot('cp-4875-push', player, combat, this.getCheckpointData());
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _playNotebookEnding(ctx) {
    if (this.endingTriggered) return;
    this.endingTriggered = true;
    this.phase = 'ending';
    this.cold.setEnabled(false);
    this.orders.setEnabled(false);
    this.waveDefense.setEnabled(false);
    this.artillery.setEnabled(false);
    this.artillery.clearShells();
    this._flag.visible = true;

    const { cutscene, atmosphere, player } = ctx;
    const fy = this._H(0, -30);
    const ty = this._H(0.8, 32.8);
    // Bring Thapa up against the stone parapet beside the crest just after the fight clears
    this._thapaAlly.mesh.visible = true;
    this._thapaAlly.mesh.position.set(1.6, fy, -27.5);
    this._thapaAlly.mesh.rotation.y = Math.PI * 0.8;
    this._thapaAlly.mesh.userData.setPose('wounded', 0, 0.1);
    player.mesh.visible = true;
    player.mesh.position.set(-0.2, fy, -26.8);
    player.mesh.rotation.y = -Math.PI * 0.18;
    void ty;

    cutscene.play(
      [
        {
          duration: 4.0,
          fov: 48,
          fromPos: new THREE.Vector3(10.5, fy + 3.4, -22),
          toPos: new THREE.Vector3(7.6, fy + 2.8, -25),
          fromLook: new THREE.Vector3(0, fy + 2.2, -34),
          toLook: new THREE.Vector3(0, fy + 2.2, -34),
          speaker: 'Lt. Sameer Rao',
          text: 'Point 4875 is ours! Watch our backs on the descent!',
          onUpdate: (_t, lt) => atmosphere.blendTo('dawn', THREE.MathUtils.smoothstep(lt, 0, 3.9)),
        },
        {
          duration: 6.2,
          fov: 40,
          fromPos: new THREE.Vector3(4.8, fy + 1.85, -24.2),
          toPos: new THREE.Vector3(2.9, fy + 1.55, -25.6),
          fromLook: new THREE.Vector3(1.1, fy + 1.0, -27.2),
          toLook: new THREE.Vector3(1.1, fy + 0.95, -27.2),
          speaker: 'Havildar Thapa',
          text: "Here, Arjun… my notebook of names. Keep it going. Don't let any of them become just a number.",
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
    const { player, hud, combat, cutscene, input, compass } = ctx;
    this.time += dt;
    this.air.update(dt);
    if (this._flag?.visible && this._flag.userData.wave) this._flag.userData.wave(this.time);
    for (const br of this._braziers) {
      const f = flicker(this.time, br.x);
      br.light.intensity = 9.0 * f;
      br.glow.scale.setScalar(1.6 + f * 0.3);
    }

    if (this.phase === 'ending' || this.phase === 'done' || cutscene.active) return;

    // Keep Thapa visibly braced at the saddle during the Final Push
    if (this.phase === 'push' && !this._thapaAlly.active) {
      this._thapaAlly.mesh.userData.setPose('crouchAim', this.time * 0.3, dt);
    }

    this.cold.update(dt);
    this.artillery.update(dt);
    this.orders.update(dt, player, this._H);
    const wavePrompt = this.waveDefense.update(dt);
    const ropePrompt = this.ropes.update(dt);
    const medPrompt = this.medic.update(dt);

    // Friendly Bofors Artillery [Y]
    this.artyCooldown = Math.max(0, this.artyCooldown - dt);
    if (this.artyPill) {
      say(this.artyPill, this.artyCallsLeft <= 0
        ? 'Bofors: no calls left'
        : this.artyCooldown > 0
        ? `Bofors ready in ${Math.ceil(this.artyCooldown)} s`
        : `Bofors [Y] ${this.artyCallsLeft}`);
    }
    if (input.consumeJustPressed('KeyY')) {
      this._callFriendlyArtillery(ctx);
    }

    if (this.phase === 'waves') {
      compass.setObjective({ label: 'SADDLE LINE', x: 0, z: 24 });
      hud.setObjective(
        'Hold the saddle! Count every round — open the 3 finite crates [E] between waves.',
        `CRATES: ${this.waveDefense.remainingCrates()} · HOSTILES: ${combat.aliveCount()}`
      );
    } else if (this.phase === 'push') {
      this._crestGroups.forEach((grp, idx) => {
        if (!this._crestCleared[idx] && grp.every((e) => !e.alive)) {
          this._crestCleared[idx] = true;
        }
      });
      const cleared = this._crestCleared.filter(Boolean).length;
      if (cleared < 2) {
        const nextIdx = this._crestCleared.findIndex((c) => !c);
        const nb = this._bunkers[nextIdx];
        this.orders.setFlankTarget(new THREE.Vector3(nb.x, nb.y, nb.z));
        compass.setObjective({ label: `CREST ${nextIdx + 1}`, x: nb.x, z: nb.z });
        hud.setObjective(
          'Final Push! Take both Point 4875 bunkers (East Rope [E+W] or scree ridge).',
          `BUNKERS: ${cleared} / 2 · HOSTILES: ${this._crestGroups.flat().filter((e) => e.alive).length}`
        );
      } else {
        this._playNotebookEnding(ctx);
        return;
      }
    }

    hud.setPrompt(ropePrompt || wavePrompt || medPrompt || '');
  },

  getCheckpointData() {
    return {
      phase: this.phase,
      artyCallsLeft: this.artyCallsLeft,
      medicCharges: this.medic ? this.medic.charges : 2,
      crestCleared: [...this._crestCleared],
      wave: this.waveDefense ? this.waveDefense.getCheckpointData() : null,
      thapaHolding: !this._thapaAlly?.active,
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this.phase = data.phase || 'waves';
    this.artyCallsLeft = data.artyCallsLeft ?? 2;
    if (this.medic && typeof data.medicCharges === 'number') this.medic.setCharges(data.medicCharges);
    if (Array.isArray(data.crestCleared)) this._crestCleared = [...data.crestCleared];
    if (this.waveDefense && data.wave) this.waveDefense.restoreCheckpointData(data.wave);
    if (this.cold) this.cold.reset();
    if (this._thapaAlly && data.thapaHolding) {
      this._thapaAlly.active = false;
      this._thapaAlly.mesh.position.set(0.8, this._H(0.8, 32.8), 32.8);
      this._thapaAlly.mesh.rotation.y = 0;
    }
    if (this.phase === 'push') {
      for (const grp of this._crestGroups) {
        for (const e of grp) {
          e.ignoreGlobalAlert = false;
          e.range = 78;
        }
      }
    }
    if (this.orders) this.orders.setEnabled(this.phase === 'waves' || this.phase === 'push');
  },

  dispose() {
    for (const tid of this._timers) clearTimeout(tid);
    this._timers = [];
    if (this.air) { this.air.dispose(); this.air = null; }
    if (this.waveDefense) { this.waveDefense.dispose(); this.waveDefense = null; }
    if (this.cold) { this.cold.dispose(); this.cold = null; }
    if (this.artillery) { this.artillery.dispose(); this.artillery = null; }
    if (this.ropes) { this.ropes.dispose(); this.ropes = null; }
    if (this.orders) { this.orders.dispose(); this.orders = null; }
    if (this.medic) { this.medic.dispose(); this.medic = null; }
    if (this.briefingMap) { this.briefingMap.dispose(); this.briefingMap = null; }
    if (this.artyPill && this.artyPill.parentNode) this.artyPill.parentNode.removeChild(this.artyPill);
    this._braziers = [];
    this._bunkers = [];
    this._crestGroups = [];
    this._flag = null;
    this._H = null;
  },
};
