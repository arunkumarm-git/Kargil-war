/* Chapter 5: Tiger Hill (Early July 1999)
   Blizzard storm climb featuring:
   - Cold / Frostbite Meter (src/features/cold-meter.js) with 4 glowing warming braziers!
   - Player-Called Friendly Bofors Artillery Strikes ([Y] -> 3-round whistling salvo!)
   - Vertical storm rope climbing (rope-climb.js), Squad Orders [V/X/N], Medic Kit [H]
   - Iconic Tiger Hill flag raise & heartbreaking Imran radio-silence ending (teasing Ch 6!). */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, placeOnTerrain } from '../core/model-loader.js';
import { ColdMeterFeature } from '../features/cold-meter.js';
import { ArtillerySystem } from '../features/artillery.js';
import { RopeClimbFeature } from '../features/rope-climb.js';
import { SquadOrdersFeature } from '../features/squad-orders.js';
import { MedicKitFeature } from '../features/medic.js';
import { BriefingMap } from '../features/briefing-map.js';

function createTigerHeightFn() {
  return (x, z) => {
    let h = 2.4;
    if (z > 70) h = 2.4;
    else if (z > 50) {
      const u = (70 - z) / 20;
      h = 2.4 + u * u * 16.0;
    } else if (z > 14) {
      h = 18.4; // Mid Ledge (Artillery Overlook!)
    } else if (z > -4) {
      const u = (14 - z) / 18;
      h = 18.4 + u * u * 16.6;
    } else {
      h = 35.0; // Tiger Hill Summit Ridge (~16,600 ft)
    }

    const onRope = (Math.abs(x) < 6 && z > 46 && z < 78) || (Math.abs(x - 12) < 6 && z > -10 && z < 20);
    const onPos = Math.hypot(x + 18, z + 30) < 10 || Math.hypot(x - 18, z + 34) < 10 || Math.hypot(x, z + 58) < 12;
    if (!onRope && !onPos) h += Math.sin(x * 0.1 + z * 0.08) * 1.1;
    if (z < -76) h -= (-76 - z) * 0.85;
    if (z > 124) h -= (z - 124) * 0.9;
    return h;
  };
}

function addWarmBrazier(world, H, x, z) {
  const y = H(x, z);
  const mesh = placeOnTerrain(createAsset('bonfire'), H, x, z, 0);
  world.add(mesh);
  const light = new THREE.PointLight(0xff9238, 11.0, 26);
  light.position.set(x, y + 1.2, z);
  world.add(light);
  const ring = new THREE.Mesh(
    KargilGraphics.markerGeometry(4.8).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0xff9e44, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.position.set(x, y + 0.16, z);
  world.add(ring);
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
  glow.position.set(x, y + 0.8, z);
  glow.scale.setScalar(2.1);
  world.add(glow);
  return { x, z, r: 6.2, light, glow, ring };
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

const CH5_MAP_SVG = `
  <defs>
    <pattern id="bmap-grid5" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(160,195,220,0.18)" stroke-width="0.9"/>
    </pattern>
    <marker id="bmap-arr5" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#ffba5a"/>
    </marker>
  </defs>
  <rect width="680" height="390" fill="#1e2a36"/>
  <rect width="680" height="390" fill="url(#bmap-grid5)"/>
  <g fill="none" stroke="rgba(180,210,235,0.32)" stroke-width="1.2">
    <path d="M 30 320 Q 340 270, 650 320"/>
    <path d="M 80 220 Q 340 175, 600 220"/>
    <path d="M 150 115 Q 340 70, 530 115"/>
  </g>
  <path d="M 340 342 L 340 245 L 405 182 L 345 100" fill="none" stroke="#ffba5a" stroke-width="2.8" stroke-dasharray="7 5" marker-end="url(#bmap-arr5)"/>
  <circle cx="340" cy="308" r="7" fill="#ff9642"/>
  <circle cx="340" cy="235" r="7" fill="#ff9642"/>
  <circle cx="340" cy="145" r="7" fill="#ff9642"/>
  <text x="358" y="239" font-family="monospace" font-size="10" fill="#ffd89c" font-weight="bold">BRAZIERS (WARM UP)</text>
  <circle cx="240" cy="142" r="18" fill="rgba(255,100,60,0.22)" stroke="#ff8252" stroke-width="1.8"/>
  <circle cx="445" cy="134" r="18" fill="rgba(255,100,60,0.22)" stroke="#ff8252" stroke-width="1.8"/>
  <circle cx="340" cy="76" r="22" fill="rgba(255,68,52,0.28)" stroke="#ff5c42" stroke-width="2"/>
  <text x="275" y="46" font-family="monospace" font-size="11" fill="#ffe2d8" font-weight="bold">TIGER HILL SUMMIT</text>
  <text x="95" y="148" font-family="monospace" font-size="10" fill="#ffd08a" font-weight="bold">CALL BOFORS [Y]</text>
`;

const BOUNDS = { minX: -34, maxX: 34, minZ: -70, maxZ: 122 }; // Where the player can go

export default {
  id: 'ch05-tiger-hill',
  label: 'CH 5',
  title: 'Tiger Hill',
  date: 'Early July 1999',
  atmosphere: 'storm',
  fogDensityOverride: 0.0115,
  windLevel: 0.125,
  windFreq: 520,
  allowEnemyFire: true,
  endingLine: 'Imran’s radio dropped into dead static during the descent from Tiger Hill.',
  historicalNote:
    'Historical Context: In early July 1999, Indian infantry scaled the towering, steep rock faces of Tiger Hill in freezing night storms backed by massive Bofors artillery barrages. Its capture on 4–8 July became the defining symbol of Operation Vijay. The squad depicted here is fictional.',

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, cutscene, featureHud, input, audio, decals, camera } = ctx;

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

    atmosphere.apply('storm', { heightAt: H, quality, fogDensityOverride: this.fogDensityOverride, fogBaseY: 6.0 });
    world.add(KargilGraphics.horizonPeaks(360, 185));
    world.add(KargilGraphics.screeRocks(H, quality === 'low' ? 120 : 280, 190, (x, z) => Math.abs(x) < 6 && z > 42));
    world.add(KargilGraphics.crags(H, { inner: BOUNDS, area: 300, n: quality === 'low' ? 14 : 44, mat: KargilGraphics.rockMaterial(11.5, quality !== 'low') }));
    const obstacles = [];
    // Hero snow-dusted rock outcrops framing Tiger Hill climb approaches
    const tigerRockMat = KargilGraphics.rockMaterial(11.5, quality !== 'low');
    [
      [-11, 96, 2.2], [11.5, 92, 2.4], [-14, 34, 2.3], [14, 30, 2.1],
      [-24, -18, 2.5], [24, -22, 2.6], [-12, -46, 2.0], [14, -48, 2.1],
    ].forEach(([bx, bz, br]) => {
      const rock = placeOnTerrain(KargilGraphics.boulder(br, tigerRockMat), H, bx, bz, bx * 0.25, br * 0.22);
      world.add(rock);
      obstacles.push({ x: bx, z: bz, r: br * 0.85, h: br * 1.1, y: H(bx, bz), blocksLOS: true, material: 'rock', mesh: rock });
    });

    // 4 Glowing Warming Braziers guiding Arjun through the howling blizzard!
    this._braziers = [
      addWarmBrazier(world, H, 3.8, 108),
      addWarmBrazier(world, H, -3.6, 38),
      addWarmBrazier(world, H, 0, -20),
      addWarmBrazier(world, H, -5.8, -50),
    ];

    // 3 Sealed Summit Positions (West Trench, East Sangar, Peak Command Bunker)
    this._bunkers = [
      addSealedBunker(world, obstacles, H, -18, -30, 0.35, 'West Ice Trench'),
      addSealedBunker(world, obstacles, H, 18, -34, -0.35, 'East Heavy Sangar'),
      addSealedBunker(world, obstacles, H, 0, -58, 0, 'Tiger Hill Command Bunker'),
    ];
    // Entrenched cliff nest right ahead on mid ledge (tutorial target for Bofors [Y]!)
    world.add(placeOnTerrain(createAsset('sandbagWall', 6, 2), H, -10, 24, 0.25));
    obstacles.push({ x: -10, z: 24, r: 1.6, h: 1.2, y: H(-10, 24), blocksLOS: true, material: 'dirt' });

    // Indian Flag atop Tiger Hill (raised upon capture!)
    const flag = placeOnTerrain(createAsset('flag'), H, 4.6, -56.5, 0);
    flag.visible = false;
    world.add(flag);
    this._flag = flag;

    // Player & Squad
    if (quality !== 'low') world.add(KargilGraphics.snowDrifts(H, obstacles, { minY: 1, bounds: BOUNDS }));

    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: BOUNDS,
      maxHealth: 100,
      magSize: 20,
      reserve: 100,
      grenades: 3,
    });
    player.smokeGrenades = 3;
    player.reset({ x: 0, z: 112, yaw: 0.0 });
    player.smokeGrenades = 3;

    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    squad.configure({ heightAt: H, obstacles, coverNodes });
    const thapaAlly = squad.spawnAlly({ id: 'thapa', role: 'thapa', x: 2.2, z: 108, ry: Math.PI, followOffset: { x: 2.2, z: -2.8 } });
    const raoAlly = squad.spawnAlly({ id: 'rao', role: 'rao', x: -2.2, z: 108.5, ry: Math.PI, followOffset: { x: -2.2, z: -3.2 } });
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
      reinforcementSpawns: [{ x: 0, z: -65 }],
      maxReinforcementWaves: 1,
    });
    combat.setDifficulty(ctx.difficulty || 'kargil');

    // Mid ledge gun nest defenders (blast with Bofors [Y]!)
    const n1 = combat.spawnEnemy({ id: 'th-n1', role: 'gunner', x: -10, z: 22.5, range: 90 });
    const n2 = combat.spawnEnemy({ id: 'th-n2', role: 'rifleman', x: -12.5, z: 21.5, range: 85 });
    // Summit defenders
    const s1 = combat.spawnEnemy({ id: 'th-s1', role: 'rifleman', x: -18, z: -27.5, range: 110 });
    const s2 = combat.spawnEnemy({ id: 'th-s2', role: 'flanker', x: -14.8, z: -31.5, range: 100 });
    const s3 = combat.spawnEnemy({ id: 'th-s3', role: 'gunner', x: 18, z: -31.5, range: 115 });
    const s4 = combat.spawnEnemy({ id: 'th-s4', role: 'caller', x: 15, z: -35.5, range: 105 });
    const s5 = combat.spawnEnemy({ id: 'th-s5', role: 'gunner', x: 0, z: -55.5, range: 120 });
    const s6 = combat.spawnEnemy({ id: 'th-s6', role: 'rifleman', x: -4.2, z: -59, range: 110 });
    const s7 = combat.spawnEnemy({ id: 'th-s7', role: 'flanker', x: 4.4, z: -59, range: 105 });
    this._bunkerGroups = [[s1, s2], [s3, s4], [s5, s6, s7]];
    this._bunkerCleared = [false, false, false];
    void n1; void n2;

    // Features: Cold Meter + Player-Called Friendly Bofors Artillery + Ropes + Squad Orders + Medic + Map!
    this.cold = new ColdMeterFeature(featureHud, player, hud, audio);
    this.cold.configure({ heatSources: this._braziers });

    this.artillery = new ArtillerySystem(featureHud, world, player, audio, decals);
    this.artillery.configure({
      heightAt: H,
      shelters: [],
      barriers: obstacles,
      onImpact: (pos, radius) => {
        // Friendly Bofors salvo shreds entrenched enemy nests & bunkers!
        combat.applyExplosionDamage(pos, radius + 3.5, 145, player);
      },
    });

    this.artyCallsLeft = 3;
    this.artyCooldown = 0;
    this.artyPill = document.createElement('div');
    this.artyPill.id = 'arty-call-hud';
    this.artyPill.textContent = 'BOFORS [Y]: 3';
    featureHud.appendChild(this.artyPill);

    this.ropes = new RopeClimbFeature(world, player, input, hud, audio);
    this.ropes.addRope({
      id: 'tiger-pitch-1',
      bot: new THREE.Vector3(0, H(0, 74), 74),
      top: new THREE.Vector3(0, H(0, 48), 48),
      onReached: () => {
        this._thapa.position.set(2.4, H(2.4, 44), 44);
        this._rao.position.set(-2.4, H(-2.4, 44), 44);
        checkpoints.captureSnapshot('cp-tiger-ledge', player, combat, this.getCheckpointData());
        hud.queueSubtitle('Havildar Thapa', 'Too dug-in to rush! Aim straight at that cliff nest and press Y for a Bofors salvo!', 4.6);
      },
    });
    this.ropes.addRope({
      id: 'tiger-pitch-2',
      bot: new THREE.Vector3(12, H(12, 16), 16),
      top: new THREE.Vector3(12, H(12, -8), -8),
      onReached: () => {
        this._thapa.position.set(14.2, H(14.2, -12), -12);
        this._rao.position.set(9.8, H(9.8, -12), -12);
        this.phase = 'summit';
        this.orders.setEnabled(true);
        checkpoints.captureSnapshot('cp-tiger-summit', player, combat, this.getCheckpointData());
        hud.queueSubtitle('Havildar Thapa', 'Three summit positions left — call fire on the bunker and move together!', 4.2);
      },
    });

    this.orders = new SquadOrdersFeature(featureHud, world, squad, input, hud, audio);
    this.medic = new MedicKitFeature(featureHud, player, input, hud, audio, { charges: 3 });
    this.briefingMap = new BriefingMap(featureHud, input, audio);

    checkpoints.add({ id: 'cp-tiger-base', label: 'Leeward Base Brazier', x: 0, z: 112, heightAt: H, isStart: true });
    checkpoints.captureSnapshot('cp-tiger-base', player, combat, this.getCheckpointData());

    this.phase = 'intro'; // intro | climb | summit | ending | done
    this.artyHitOnce = false;
    this.endingTriggered = false;
    this._timers = [];
    this.time = 0;
    this._camDir = new THREE.Vector3();
    void camera;

    hud.setChapterMeta('CH 5 · TIGER HILL', 'Storm Ascent — Early July 1999', '');
    compass.setObjective({ label: 'STORM ROPE 1', x: 0, z: 74 });

    // === ACT I: STORM BRIEFING ===
    const sy = H(0, 110);
    cutscene.play(
      [
        {
          duration: 5.0,
          fov: 48,
          fromPos: new THREE.Vector3(9.5, sy + 3.2, 116),
          toPos: new THREE.Vector3(6.2, sy + 2.4, 112),
          fromLook: new THREE.Vector3(0, sy + 1.5, 108),
          toLook: new THREE.Vector3(0, sy + 1.4, 108),
          speaker: 'Lt. Sameer Rao',
          text: 'A frontal assault on Tiger Hill would cost half the company. We take the sheer side in this storm.',
          onStart: () => {
            this.briefingMap.showCutsceneOverlay({
              kicker: 'TIGER HILL · EARLY JULY 1999 (BLIZZARD)',
              title: 'STEEP SIDE CLIMB & BOFORS ASSAULT',
              svgInner: CH5_MAP_SVG,
              steps: [
                'Stay warm near orange <strong>Fire Braziers</strong> (Cold Meter).',
                'Scale <strong>2 storm ropes [E + W]</strong> up the steep ice side.',
                'Aim at bunkers & press <strong>[Y] for Bofors Artillery</strong>!',
                'Command squad <strong>[V/X/N]</strong> & capture Tiger Hill!',
              ],
            });
          },
        },
        {
          duration: 4.5,
          fov: 44,
          fromPos: new THREE.Vector3(5.8, sy + 2.0, 111.5),
          toPos: new THREE.Vector3(3.8, sy + 1.8, 109.5),
          fromLook: new THREE.Vector3(0, sy + 1.4, 108),
          toLook: new THREE.Vector3(0, sy + 2.2, 92),
          speaker: 'Imran (Radio)',
          text: '[STATIC] Save a cup of chai for me at the top, Arjun — I am holding the relay down below!',
          onStart: () => audio.play('radioCall'),
        },
        {
          duration: 4.2,
          fov: 46,
          fromPos: new THREE.Vector3(6.4, sy + 2.2, 110.2),
          toPos: new THREE.Vector3(4.8, sy + 2.0, 109.0),
          fromLook: new THREE.Vector3(3.8, sy + 1.1, 108),
          toLook: new THREE.Vector3(0, sy + 3.0, 74),
          speaker: 'Havildar Thapa',
          text: 'Keep moving between the fire braziers or the cold will take your hands before their rifles do.',
        },
      ],
      {
        onComplete: () => {
          this.briefingMap.hideCutsceneOverlay();
          this.phase = 'climb';
          this.cold.setEnabled(true);
          this.artillery.setEnabled(true);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _callFriendlyArtillery(ctx) {
    if (this.artyCallsLeft <= 0 || this.artyCooldown > 0) return;
    const { camera, audio, hud } = ctx;
    camera.getWorldDirection(this._camDir);
    // Project crosshair ray forward to terrain target (~18..105 m ahead)
    let hitPos = null;
    for (let dist = 16; dist <= 105; dist += 2.5) {
      const px = camera.position.x + this._camDir.x * dist;
      const py = camera.position.y + this._camDir.y * dist;
      const pz = camera.position.z + this._camDir.z * dist;
      if (py <= this._H(px, pz) + 1.2) {
        hitPos = new THREE.Vector3(px, this._H(px, pz), pz);
        break;
      }
    }
    if (!hitPos) {
      hitPos = new THREE.Vector3(
        ctx.player.position.x + this._camDir.x * 42,
        this._H(ctx.player.position.x + this._camDir.x * 42, ctx.player.position.z + this._camDir.z * 42),
        ctx.player.position.z + this._camDir.z * 42
      );
    }

    this.artyCallsLeft -= 1;
    this.artyCooldown = 12.0;
    audio.play('artyCall');
    this.artillery.spawnBracket({
      centerX: hitPos.x,
      centerZ: hitPos.z,
      count: 3,
      spacing: 8.5,
      dirX: 1,
      dirZ: 0,
      stagger: 0.75,
      fuse: 2.8,
      radius: 9.0,
      damage: 14, // Mild splash on player if too close; massive 145 dmg on enemies via onImpact!
    });
    hud.queueSubtitle('Imran (Radio)', '[STATIC] Fire mission received — Bofors battery firing! Splash in three!', 3.2);
    hud.showToast(`Bofors salvo inbound! (${this.artyCallsLeft} calls left)`, 2.8);
    if (!this.artyHitOnce) {
      this.artyHitOnce = true;
      const tid = setTimeout(() => {
        if (this.phase !== 'done' && this.phase !== 'ending') {
          hud.queueSubtitle('Lt. Sameer Rao', 'Direct strike on the ridge! Push up Pitch Two while they are stunned!', 3.8);
        }
      }, 4200);
      this._timers.push(tid);
    }
  },

  _playEndingScene(ctx) {
    if (this.endingTriggered) return;
    this.endingTriggered = true;
    this.phase = 'ending';
    this.cold.setEnabled(false);
    this.orders.setEnabled(false);
    this.artillery.setEnabled(false);
    this.artillery.clearShells();
    this._flag.visible = true;

    const { cutscene, atmosphere, audio } = ctx;
    const fy = this._H(0, -56);
    const startBg = atmosphere.scene.background ? atmosphere.scene.background.clone() : new THREE.Color(0x8e9fae);
    const goldBg = new THREE.Color(0xcab69c);

    cutscene.play(
      [
        {
          duration: 4.4,
          fov: 48,
          fromPos: new THREE.Vector3(14.0, fy + 3.8, -46),
          toPos: new THREE.Vector3(10.5, fy + 3.2, -50.5),
          fromLook: new THREE.Vector3(4.6, fy + 2.6, -56.5),
          toLook: new THREE.Vector3(4.6, fy + 2.8, -56.5),
          speaker: 'Lt. Sameer Rao',
          text: 'Summit is ours! Raise the flag — let the whole Dras valley see it!',
          onUpdate: (_t, lt) => {
            const u = Math.min(1, lt / 4.0);
            if (atmosphere.scene.background?.isColor) atmosphere.scene.background.copy(startBg).lerp(goldBg, u);
            if (atmosphere.clouds) atmosphere.clouds.material.uniforms.uOpacity.value = 1 - 0.7 * u;
          },
        },
        {
          duration: 4.2,
          fov: 44,
          fromPos: new THREE.Vector3(8.5, fy + 2.0, -52),
          toPos: new THREE.Vector3(6.8, fy + 1.8, -53.5),
          fromLook: new THREE.Vector3(4.6, fy + 2.2, -56.5),
          toLook: new THREE.Vector3(2.2, fy + 1.5, -55),
          speaker: 'Imran (Radio)',
          text: '[STATIC] I can see the tricolor through the cloud break! Tell Thapa he owes me—',
          onStart: () => {
            audio.play('radioCall');
            const tid = setTimeout(() => {
              if (this.phase === 'ending') audio.play('radioDead');
            }, 3200);
            this._timers.push(tid);
          },
        },
        {
          duration: 3.4,
          fov: 40,
          fromPos: new THREE.Vector3(5.6, fy + 1.8, -52.5),
          toPos: new THREE.Vector3(4.8, fy + 1.7, -53.2),
          fromLook: new THREE.Vector3(-2.0, fy + 1.4, -55),
          toLook: new THREE.Vector3(-2.0, fy + 1.4, -55),
          speaker: 'Lt. Sameer Rao',
          text: 'Imran? Copy, Imran! You are breaking up — respond!',
          onStart: () => audio.play('radioDead'),
        },
        {
          duration: 3.0,
          fov: 40,
          fromPos: new THREE.Vector3(-5.2, fy + 1.9, -52),
          toPos: new THREE.Vector3(-4.2, fy + 1.8, -53),
          fromLook: new THREE.Vector3(2.0, fy + 1.4, -55),
          toLook: new THREE.Vector3(2.0, fy + 1.4, -55),
          speaker: 'Havildar Thapa',
          text: 'Try the lower relay… Imran?',
        },
        {
          duration: 4.0,
          fov: 46,
          fromPos: new THREE.Vector3(8.5, fy + 3.2, -50),
          toPos: new THREE.Vector3(12.5, fy + 5.8, -46),
          fromLook: new THREE.Vector3(4.6, fy + 2.4, -56.5),
          toLook: new THREE.Vector3(0, fy + 1.0, -25),
          speaker: 'Sepoy Arjun Singh',
          text: '…Only static.',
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
    const { player, hud, combat, cutscene, input, compass } = ctx;
    this.time += dt;
    if (this._flag?.visible && this._flag.userData.wave) this._flag.userData.wave(this.time);
    for (const br of this._braziers) {
      const f = 0.85 + Math.sin(this.time * 13 + br.x) * 0.14;
      br.light.intensity = 11.0 * f;
      br.glow.scale.setScalar(1.9 + f * 0.35);
      br.ring.scale.setScalar(1 + Math.sin(this.time * 3.5 + br.z) * 0.04);
    }

    if (this.phase === 'ending' || this.phase === 'done' || cutscene.active) return;

    this.cold.update(dt);
    this.artillery.update(dt);
    this.orders.update(dt, player, this._H);
    const ropePrompt = this.ropes.update(dt);
    const medPrompt = this.medic.update(dt);

    // Friendly Bofors Artillery Call [Y]
    this.artyCooldown = Math.max(0, this.artyCooldown - dt);
    if (this.artyPill) {
      this.artyPill.textContent =
        this.artyCallsLeft <= 0
          ? 'BOFORS [Y]: EMPTY'
          : this.artyCooldown > 0
          ? `BOFORS: ${Math.ceil(this.artyCooldown)}s`
          : `BOFORS [Y]: ${this.artyCallsLeft}`;
    }
    if (input.consumeJustPressed('KeyY')) {
      this._callFriendlyArtillery(ctx);
    }

    // Track summit bunker clearing
    this._bunkerGroups.forEach((grp, idx) => {
      if (!this._bunkerCleared[idx] && grp.every((e) => !e.alive)) {
        this._bunkerCleared[idx] = true;
      }
    });
    const cleared = this._bunkerCleared.filter(Boolean).length;

    if (this.phase === 'climb') {
      const rIdx = this.ropes.ropes[0].completed ? 1 : 0;
      const t = this.ropes.ropes[rIdx].bot;
      compass.setObjective({ label: `STORM ROPE ${rIdx + 1}`, x: t.x, z: t.z });
      hud.setObjective(
        `Warm at Braziers, call Bofors [Y] on Cliff Nest & climb Rope ${rIdx + 1} ([E] + [W]).`,
        `WARMTH: ${Math.round(this.cold.warmth)}%`
      );
    } else if (cleared < 3) {
      const nextIdx = this._bunkerCleared.findIndex((c) => !c);
      const nb = this._bunkers[nextIdx];
      this.orders.setFlankTarget(new THREE.Vector3(nb.x, nb.y, nb.z));
      compass.setObjective({ label: `SUMMIT ${nextIdx + 1}`, x: nb.x, z: nb.z });
      hud.setObjective(
        'Clear all 3 Tiger Hill positions! ([Y] Bofors · [V/X/N] Orders · [H] Medic)',
        `POSITIONS: ${cleared} / 3 · HOSTILES: ${combat.aliveCount()}`
      );
    } else {
      this._playEndingScene(ctx);
      return;
    }

    hud.setPrompt(ropePrompt || medPrompt || '');
  },

  getCheckpointData() {
    return {
      phase: this.phase,
      bunkerCleared: [...this._bunkerCleared],
      artyCallsLeft: this.artyCallsLeft,
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this.phase = data.phase || 'climb';
    if (Array.isArray(data.bunkerCleared)) this._bunkerCleared = [...data.bunkerCleared];
    this.artyCallsLeft = data.artyCallsLeft ?? 3;
    if (this.cold) this.cold.reset();
    if (this.orders) this.orders.setEnabled(this.phase === 'summit');
  },

  dispose() {
    if (this._timers) {
      for (const tid of this._timers) clearTimeout(tid);
      this._timers = [];
    }
    if (this.cold) { this.cold.dispose(); this.cold = null; }
    if (this.artillery) { this.artillery.dispose(); this.artillery = null; }
    if (this.ropes) { this.ropes.dispose(); this.ropes = null; }
    if (this.orders) { this.orders.dispose(); this.orders = null; }
    if (this.medic) { this.medic.dispose(); this.medic = null; }
    if (this.briefingMap) { this.briefingMap.dispose(); this.briefingMap = null; }
    if (this.artyPill && this.artyPill.parentNode) this.artyPill.parentNode.removeChild(this.artyPill);
    this._braziers = [];
    this._bunkers = [];
    this._bunkerGroups = [];
    this._flag = null;
    this._H = null;
  },
};
