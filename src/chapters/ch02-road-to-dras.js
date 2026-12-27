/* Chapter 2: The Road to Dras (May 1999)
   Isolated chapter module — reuses shared engine, combat, squad AI, decals, weapons,
   voice acting, briefing-map.js, carry.js (2s bandage + shoulder carry), and adds
   the reusable whistling artillery & overhead hard-cover system (src/features/artillery.js). */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';
import { ArtillerySystem } from '../features/artillery.js';
import { CarryFeature } from '../features/carry.js';
import { BriefingMap } from '../features/briefing-map.js';

function roadCenterX(z) {
  return Math.sin((z + 10) * 0.022) * 8.2 + Math.cos(z * 0.011) * 2.8;
}

function roadSlopeY(z) {
  // Steady climb from South Staging Post (z=+140, y=2.0) north to Dras Camp (z=-130, y=14.2)
  const u = Math.max(0, Math.min(1, (140 - z) / 270));
  return 2.0 + u * 12.2 + Math.sin(u * Math.PI * 2.0) * 0.4;
}

function createHighwayHeightFn() {
  return (x, z) => {
    const rx = roadCenterX(z);
    const ry = roadSlopeY(z);
    const dx = x - rx;
    const absDx = Math.abs(dx);

    // Flat graded asphalt NH-1D roadbed (12.4 m wide)
    if (absDx <= 6.2) return ry;

    // West side (left): steep rocky Himalayan wall with two natural spotter ledges
    if (dx < -6.2) {
      const dist = -6.2 - dx;
      let wall = ry + Math.pow(dist, 1.18) * 1.12;
      // Carve small flat pockets for the 4 blast culverts on the west shoulder
      for (const cz of [88, 36, -16, -68]) {
        const dz = Math.abs(z - cz);
        if (dz < 6.0 && dist < 5.5) {
          return ry + 0.08;
        }
      }
      // Subtle flat ambush ledges at z=48 and z=-14
      if ((Math.abs(z - 48) < 10 || Math.abs(z + 14) < 10) && dist > 6.5 && dist < 13.5) {
        wall = ry + 6.8 + Math.sin(z * 0.19) * 0.4;
      }
      wall += Math.sin(x * 0.14 + z * 0.09) * 1.4;
      return wall;
    }

    // East side (right): steep icy drop into the Dras River ravine
    const dropDist = dx - 6.2;
    let slope = ry - Math.pow(dropDist, 1.12) * 0.72 + Math.sin(z * 0.11 + x * 0.15) * 0.85;
    // Far Tololing massif silhouette rising dramatically north of Dras camp
    if (z < -136) {
      const nz = -136 - z;
      slope = Math.max(slope, ry + nz * 0.85 + Math.cos(x * 0.04) * 9.0);
    }
    return slope;
  };
}

function createConvoyTruck(variant = 'ammo') {
  const g = new THREE.Group();
  const oliveMat = new THREE.MeshStandardMaterial({ color: 0x454e34, roughness: 0.88, metalness: 0.15 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.72, metalness: 0.35 });
  const canvasCol = variant === 'med' ? 0xc8c2b2 : variant === 'mail' ? 0x6b6049 : 0x5c5e42;
  const canvasMat = new THREE.MeshStandardMaterial({ color: canvasCol, roughness: 0.96 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x3b4d5a, roughness: 0.25, metalness: 0.6 });

  // Chassis + cab
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.55, 6.2), darkMat);
  chassis.position.set(0, 0.82, 0);
  chassis.castShadow = chassis.receiveShadow = true;
  g.add(chassis);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.85, 1.45), oliveMat);
  hood.position.set(0, 1.42, 2.25);
  hood.castShadow = true;
  g.add(hood);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.25, 1.55), oliveMat);
  cab.position.set(0, 1.75, 0.95);
  cab.castShadow = true;
  g.add(cab);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.58, 0.08), glassMat);
  windshield.position.set(0, 1.98, 1.74);
  g.add(windshield);

  // Rear cargo canopy
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.32, 1.85, 3.65), canvasMat);
  cargo.position.set(0, 2.02, -1.25);
  cargo.castShadow = cargo.receiveShadow = true;
  g.add(cargo);

  // Red Cross emblem for Medical/Ration truck
  if (variant === 'med') {
    const red = new THREE.MeshBasicMaterial({ color: 0xc42828 });
    [-1.18, 1.18].forEach((sx) => {
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.8), red);
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.8, 0.24), red);
      hBar.position.set(sx, 2.15, -1.2);
      vBar.position.set(sx, 2.15, -1.2);
      g.add(hBar, vBar);
    });
  }

  // Headlight glow discs (faint warm beam in cold haze)
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe4a8 });
  [-0.78, 0.78].forEach((lx) => {
    const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.18, 10), lampMat);
    lamp.position.set(lx, 1.32, 3.01);
    g.add(lamp);
  });

  // 4 rotating wheels
  const wheelGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.34, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  [
    [-1.18, 0.52, 1.95],
    [1.18, 0.52, 1.95],
    [-1.18, 0.52, -1.65],
    [1.18, 0.52, -1.65],
  ].forEach(([wx, wy, wz]) => {
    const w = new THREE.Mesh(wheelGeo, darkMat);
    w.position.set(wx, wy, wz);
    w.castShadow = true;
    g.add(w);
    wheels.push(w);
  });

  g.userData.wheels = wheels;
  g.userData.cargo = cargo;
  g.userData.hood = hood;
  return g;
}

function createBlastCulvert(world, x, y, z, label) {
  const g = new THREE.Group();
  const concMat = new THREE.MeshStandardMaterial({ color: 0x7b7e7a, roughness: 0.94, metalness: 0.05 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xc99c38, roughness: 0.8 });

  // Thick concrete overhead roof + back/side walls (open on East side facing road!)
  const roof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.85, 10.6), concMat);
  roof.position.set(0, 3.55, 0);
  roof.castShadow = roof.receiveShadow = true;
  g.add(roof);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.75, 3.6, 10.6), concMat);
  backWall.position.set(-2.45, 1.75, 0);
  backWall.castShadow = backWall.receiveShadow = true;
  g.add(backWall);

  [-4.9, 4.9].forEach((sz) => {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(5.4, 3.4, 0.72), concMat);
    pillar.position.set(0, 1.65, sz);
    pillar.castShadow = true;
    g.add(pillar);
  });

  // Safety hazard yellow/black stripe on front fascia so player spots shelter fast in heavy shelling!
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.35, 10.6), stripeMat);
  stripe.position.set(2.74, 3.48, 0);
  g.add(stripe);

  // Small hanging shelter lantern sprite inside
  const lamp = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: KargilGraphics.starFlareTexture(),
      color: 0xffd088,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  lamp.position.set(0.6, 2.85, 0);
  lamp.scale.setScalar(1.3);
  g.add(lamp);

  g.position.set(x, y, z);
  world.add(g);
  return { x, z, halfW: 2.9, halfD: 4.9, label };
}

function addHighwayRoadAndDetails(world, H) {
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.92, metalness: 0.04 });
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xd8bd68 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x8b9296, roughness: 0.55, metalness: 0.55 });
  const barrierMat = new THREE.MeshStandardMaterial({ color: 0x9aa09a, roughness: 0.9 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0xd8d5cc, roughness: 0.85 });

  const barriers = [];
  const step = 4.5;
  for (let z = 142; z >= -132; z -= step) {
    const zNext = z - step;
    const x1 = roadCenterX(z);
    const x2 = roadCenterX(zNext);
    const y1 = roadSlopeY(z);
    const y2 = roadSlopeY(zNext);
    const midX = (x1 + x2) * 0.5;
    const midZ = (z + zNext) * 0.5;
    const midY = (y1 + y2) * 0.5;
    const segLen = Math.hypot(x2 - x1, zNext - z) + 0.35;
    const yaw = Math.atan2(x2 - x1, zNext - z);

    const slab = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.22, segLen), roadMat);
    slab.position.set(midX, midY - 0.08, midZ);
    slab.rotation.y = yaw;
    slab.rotation.x = -Math.atan2(y2 - y1, segLen);
    slab.receiveShadow = true;
    world.add(slab);

    // Center dashed yellow line every other segment
    if (Math.abs(Math.round(z)) % 9 < 4) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.24, segLen * 0.52), dashMat);
      dash.rotation.x = -Math.PI / 2;
      dash.rotation.z = -yaw;
      dash.position.set(midX, midY + 0.05, midZ);
      world.add(dash);
    }

    // East-side steel crash guardrail posts overlooking Dras River gorge
    if (Math.round(z) % 9 < 5) {
      const rx = x1 + 5.75;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.16), railMat);
      post.position.set(rx, y1 + 0.5, z);
      world.add(post);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, segLen), railMat);
    rail.position.set(midX + 5.75, midY + 0.85, midZ);
    rail.rotation.y = yaw;
    world.add(rail);
  }

  // Concrete jersey blast barriers staggered along road for crouched/prone cover
  const barrierZs = [110, 68, 52, 16, 2, -32, -50, -86, -100];
  barrierZs.forEach((bz, i) => {
    const side = i % 2 === 0 ? -3.8 : 3.2;
    const bx = roadCenterX(bz) + side;
    const by = H(bx, bz);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.15, 3.6), barrierMat);
    bar.position.set(bx, by + 0.55, bz);
    bar.rotation.y = i % 2 === 0 ? 0.12 : -0.15;
    bar.castShadow = bar.receiveShadow = true;
    world.add(bar);
    barriers.push({ x: bx, z: bz, r: 1.55, h: 1.15 });
  });

  // Painted BRO-style milepost stones
  [120, 48, -42, -118].forEach((mz) => {
    const mx = roadCenterX(mz) + 5.1;
    const stone = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 0.35), postMat);
    stone.position.set(mx, H(mx, mz) + 0.5, mz);
    stone.castShadow = true;
    world.add(stone);
  });

  return barriers;
}

const CH2_MAP_SVG = `
  <defs>
    <pattern id="bmap-grid2" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(68,54,34,0.16)" stroke-width="0.9"/>
    </pattern>
    <marker id="bmap-arr2" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#8f291c"/>
    </marker>
  </defs>
  <rect width="680" height="390" fill="#dccda8"/>
  <rect width="680" height="390" fill="url(#bmap-grid2)"/>
  <g fill="none" stroke="rgba(96,74,46,0.4)" stroke-width="1.2">
    <path d="M 20 70 Q 120 120, 140 240 T 90 360"/>
    <path d="M 70 40 Q 170 110, 190 230 T 145 365"/>
    <path d="M 520 55 Q 480 180, 560 350"/>
  </g>
  <!-- Dras River gorge east -->
  <path d="M 480 0 Q 505 160, 445 260 T 520 390" fill="none" stroke="#3c7394" stroke-width="14" opacity="0.55"/>
  <text x="515" y="210" font-family="monospace" font-size="11" fill="#214f6b" font-weight="bold">DRAS RIVER GORGE</text>
  <!-- NH-1D Supply Highway -->
  <path d="M 330 355 C 350 285, 290 215, 345 145 C 375 105, 330 65, 340 35" fill="none" stroke="#3d3e3f" stroke-width="12" stroke-linecap="round"/>
  <path d="M 330 355 C 350 285, 290 215, 345 145 C 375 105, 330 65, 340 35" fill="none" stroke="#d8bd68" stroke-width="1.6" stroke-dasharray="6 5"/>
  <!-- 4 Blast Culverts -->
  <rect x="296" y="294" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <text x="195" y="305" font-family="monospace" font-size="10" fill="#2c2419" font-weight="bold">CULVERT 1 (SHELTER)</text>
  <rect x="292" y="220" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <text x="190" y="231" font-family="monospace" font-size="10" fill="#2c2419" font-weight="bold">CULVERT 2 (SHELTER)</text>
  <rect x="308" y="148" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <text x="155" y="159" font-family="monospace" font-size="10" fill="#8f291c" font-weight="bold">CULVERT 3 — AID STATION</text>
  <rect x="306" y="88" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <!-- Spotter markers -->
  <circle cx="210" cy="200" r="14" fill="rgba(165,42,30,0.18)" stroke="#8f291c" stroke-width="1.5" stroke-dasharray="3 3"/>
  <text x="115" y="198" font-family="monospace" font-size="9.5" fill="#7c1f16" font-weight="bold">ARTY SPOTTERS</text>
  <circle cx="340" cy="36" r="24" fill="rgba(48,66,76,0.22)" stroke="#3e3120" stroke-width="1.5"/>
  <text x="380" y="42" font-family="monospace" font-size="11" fill="#2c2419" font-weight="bold">DRAS TRANSIT CAMP (GOAL)</text>
  <rect x="300" y="348" width="60" height="18" rx="3" fill="#3a4c28"/>
  <text x="330" y="361" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#eef1d8" font-weight="bold">STAGING</text>
  <path d="M 380 345 L 365 280" stroke="#8f291c" stroke-width="2" stroke-dasharray="4 3" marker-end="url(#bmap-arr2)"/>
  <text x="415" y="95" font-family="monospace" font-size="11" fill="#4f3e26" font-weight="bold">TOLOLING HEIGHTS ↑</text>
`;

export default {
  id: 'ch02-road-to-dras',
  label: 'CH 2',
  title: 'The Road to Dras',
  date: 'May 1999',
  atmosphere: 'day',
  fogDensityOverride: 0.0048,
  windLevel: 0.065,
  windFreq: 380,
  allowEnemyFire: true,
  endingLine: 'Arjun finds a letter from his sister Priya waiting in the mailbag: "Come home soon."',
  historicalNote:
    'Historical Context: Throughout May 1999, enemy artillery positioned on Tololing and surrounding ridges directly overlooked NH-1D (the Srinagar–Leh highway), the sole lifeline carrying food, ammunition, and mail to Dras and Kargil. Convoys pushed through under constant shell warnings before Indian forces recaptured the heights in June. The squad depicted here is fictional.',

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, cutscene, featureHud, input, audio, decals } = ctx;

    const segs = quality === 'low' ? 112 : quality === 'high' ? 180 : 148;
    const land = KargilGraphics.terrain(320, 48, segs, {
      snowLine: 18.5,
      erosionSteps: quality === 'low' ? 6 : 12,
      heightFn: createHighwayHeightFn(),
      usePbr: quality !== 'low',
    });
    world.add(land);
    const H = land.userData.heightAt;
    this._H = H;

    atmosphere.apply('day', {
      heightAt: H,
      quality,
      fogDensityOverride: this.fogDensityOverride,
    });

    // Subtle mountain flurries & river gorge below
    world.add(KargilGraphics.horizonPeaks(360, 175));
    world.add(KargilGraphics.screeRocks(H, quality === 'low' ? 150 : 420, 220, (x, z) => Math.abs(x - roadCenterX(z)) < 7.8));
    world.add(KargilGraphics.junipers(H, quality === 'low' ? 12 : 34, 150, 12, (x, z) => Math.abs(x - roadCenterX(z)) < 10.5 || x < roadCenterX(z) - 8));

    // Add distant Tololing dark silhouette peak looming north of Dras Camp
    const tolMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.96, flatShading: true });
    const tolGeo = new THREE.ConeGeometry(88, 92, 9);
    const tol = new THREE.Mesh(tolGeo, tolMat);
    tol.position.set(-14, 42, -210);
    tol.scale.set(1.4, 1.0, 0.72);
    world.add(tol);

    // Painted highway + jersey blast barriers + guardrails
    const barrierObs = addHighwayRoadAndDetails(world, H);
    const obstacles = barrierObs.map((b) => ({
      x: b.x,
      z: b.z,
      r: b.r,
      h: b.h,
      y: H(b.x, b.z),
      blocksLOS: true,
      material: 'rock',
    }));

    // 4 concrete blast culverts along west shoulder (overhead hard cover against artillery!)
    const shelters = [
      createBlastCulvert(world, roadCenterX(88) - 7.1, H(roadCenterX(88) - 7.1, 88), 88, 'CULVERT 1'),
      createBlastCulvert(world, roadCenterX(36) - 7.1, H(roadCenterX(36) - 7.1, 36), 36, 'CULVERT 2'),
      createBlastCulvert(world, roadCenterX(-16) - 7.1, H(roadCenterX(-16) - 7.1, -16), -16, 'CULVERT 3 (AID)'),
      createBlastCulvert(world, roadCenterX(-68) - 7.1, H(roadCenterX(-68) - 7.1, -68), -68, 'CULVERT 4'),
    ];
    this._aidStationPos = new THREE.Vector3(shelters[2].x, H(shelters[2].x, shelters[2].z), shelters[2].z);

    // Staging post props (South, z = +134) & Dras Transit Camp (North, z = -124)
    const mapCratePos = new THREE.Vector3(roadCenterX(132) - 4.8, H(roadCenterX(132) - 4.8, 132), 132);
    world.add(placeOnTerrain(createAsset('crate'), H, mapCratePos.x, mapCratePos.z, 0.2));
    world.add(placeOnTerrain(createAsset('radio'), H, mapCratePos.x, mapCratePos.z, 0.2, 0.45));
    this._mapPos = mapCratePos;

    world.add(placeOnTerrain(createAsset('tent'), H, roadCenterX(-124) - 8.5, -124, 1.3));
    world.add(placeOnTerrain(createAsset('sandbagWall', 8, 3), H, roadCenterX(-118) + 3.2, -118, 0.1));
    const flag = placeOnTerrain(createAsset('flag'), H, roadCenterX(-123) + 5.8, -123, 0);
    world.add(flag);
    this._flag = flag;

    // 3 Active Convoy Trucks (Ammo Lead, Red-Cross Med/Rations, Fuel/Mail Rear)
    const variants = ['ammo', 'med', 'mail'];
    this._trucks = variants.map((v, idx) => {
      const mesh = createConvoyTruck(v);
      const zStart = 122 + idx * 11.5;
      const xStart = roadCenterX(zStart);
      mesh.position.set(xStart, H(xStart, zStart), zStart);
      mesh.rotation.y = Math.PI;
      world.add(mesh);
      return {
        id: `truck-${idx}`,
        variant: v,
        mesh,
        z: zStart,
        speed: 0,
        disabled: false,
        wheelSpin: 0,
      };
    });
    this._convoyIntegrity = 100;

    // Cast: Lt. Rao, Imran, Naik Joseph (Medic!), Convoy Driver, and live AI Havildar Thapa!
    const joseph = placeOnTerrain(createSoldier('joseph', 'insas'), H, roadCenterX(132) - 3.2, 132, 0.3);
    world.add(joseph);
    this._joseph = joseph;

    const rao = placeOnTerrain(createSoldier('rao', 'insas'), H, roadCenterX(133) + 2.8, 133, -0.4);
    world.add(rao);
    this._rao = rao;

    const imran = placeOnTerrain(createSoldier('imran', 'insas'), H, roadCenterX(131) + 3.8, 131, -0.5);
    world.add(imran);
    this._imran = imran;

    const driver = placeOnTerrain(createSoldier('driver'), H, roadCenterX(122) + 2.2, 122, 0.2);
    driver.visible = false; // Appears thrown clear on asphalt after Act IV lead truck hit!
    world.add(driver);
    this._driver = driver;

    // Player & Squad AI
    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: { minX: -24, maxX: 24, minZ: -130, maxZ: 144 },
      maxHealth: 100,
      magSize: 20,
      reserve: 80,
      grenades: 2,
    });
    player.smokeGrenades = 3;
    player.reset({ x: roadCenterX(134), z: 134, yaw: 0.0 });
    player.smokeGrenades = 3;

    const coverNodes = combat.autoCoverFromObstacles(obstacles, 1);
    squad.configure({ heightAt: H, obstacles, coverNodes });
    const thapaAlly = squad.spawnAlly({
      id: 'thapa',
      role: 'thapa',
      x: roadCenterX(131) + 1.8,
      z: 131,
      ry: Math.PI,
      followOffset: { x: 2.2, z: -3.2 },
    });
    thapaAlly.mode = 'follow';
    this._thapaAlly = thapaAlly;
    this._thapa = thapaAlly.mesh;

    physics.configure({
      heightAt: H,
      obstacles,
      onExplosion: (pos, radius, dmg) => combat.applyExplosionDamage(pos, radius, dmg, player),
    });

    // Hostile spotters & roadside ambushers on the western ledges!
    combat.configure({
      heightAt: H,
      obstacles,
      coverNodes,
      reinforcementSpawns: [
        { x: roadCenterX(48) - 14.5, z: 48 },
        { x: roadCenterX(-18) - 14.5, z: -18 },
      ],
      maxReinforcementWaves: 2,
    });
    combat.setDifficulty(ctx.difficulty || 'kargil');

    // Ambush Pocket 1 (z ~ 50)
    combat.spawnEnemy({ id: 'ch2-a1', role: 'caller', x: roadCenterX(48) - 13.5, z: 48, range: 110 });
    combat.spawnEnemy({ id: 'ch2-a2', role: 'rifleman', x: roadCenterX(54) - 12.2, z: 54, range: 105 });
    combat.spawnEnemy({ id: 'ch2-a3', role: 'flanker', x: roadCenterX(42) - 5.2, z: 42, range: 95 });
    // Ambush Pocket 2 (z ~ -14, overlooking the disabled truck & rescue zone!)
    combat.spawnEnemy({ id: 'ch2-b1', role: 'caller', x: roadCenterX(-14) - 13.5, z: -14, range: 110 });
    combat.spawnEnemy({ id: 'ch2-b2', role: 'gunner', x: roadCenterX(-20) - 13.2, z: -20, range: 115 });
    combat.spawnEnemy({ id: 'ch2-b3', role: 'rifleman', x: roadCenterX(-6) - 4.8, z: -6, range: 95 });
    combat.spawnEnemy({ id: 'ch2-b4', role: 'flanker', x: roadCenterX(-38) - 4.5, z: -38, range: 95 });

    // Features: ArtillerySystem (NEW!) + CarryFeature (reused!) + BriefingMap (reused!)
    this.artillery = new ArtillerySystem(featureHud, world, player, audio, decals);
    this.artillery.configure({
      heightAt: H,
      shelters,
      barriers: barrierObs,
      onImpact: (pos, radius) => {
        for (const t of this._trucks) {
          if (t.disabled) continue;
          const d = Math.hypot(t.mesh.position.x - pos.x, t.mesh.position.z - pos.z);
          if (d < radius + 4.5) {
            this._convoyIntegrity = Math.max(18, this._convoyIntegrity - (ctx.difficulty === 'standard' ? 6 : 11));
            this.artillery.setConvoyIntegrity(this._convoyIntegrity);
          }
        }
      },
    });
    this.carry = new CarryFeature(world, player, input, hud, audio);
    this.briefingMap = new BriefingMap(featureHud, input, audio);

    // Checkpoints
    checkpoints.add({ id: 'cp-convoy-start', label: 'NH-1D Staging Post', x: roadCenterX(128), z: 128, heightAt: H, isStart: true });
    checkpoints.add({ id: 'cp-culvert-mid', label: 'Culvert 2 Straightaway', x: roadCenterX(40), z: 40, radius: 5.5, heightAt: H });
    checkpoints.captureSnapshot('cp-convoy-start', player, combat, this.getCheckpointData());

    // State
    this.phase = 'intro'; // intro | escort | rescue | push | ending | done
    this.mapChecked = false;
    this.truckHitTriggered = false;
    this.driverRescued = false;
    this.bandageShoutPlayed = false;
    this.barrageTimer = 6.5;
    this.coverShoutCd = 0;
    this.spotterShoutPlayed = false;
    this.clearShoutPlayed = false;
    this.time = 0;
    this.coverFireTimer = 0.4;
    this._truckFireLight = new THREE.PointLight(0xff7722, 0, 16);
    world.add(this._truckFireLight);

    hud.setChapterMeta('CH 2 · THE ROAD TO DRAS', 'NH-1D Supply Highway — May 1999', '');
    compass.setObjective({ label: 'DRAS CAMP', x: roadCenterX(-122), z: -122 });

    // === ACT I: STAGING POINT BRIEFING ===
    const sy = H(roadCenterX(132), 132);
    cutscene.play(
      [
        {
          duration: 5.2,
          fov: 50,
          fromPos: new THREE.Vector3(roadCenterX(138) + 8.5, sy + 3.2, 138),
          toPos: new THREE.Vector3(roadCenterX(132) + 4.5, sy + 2.4, 132),
          fromLook: new THREE.Vector3(roadCenterX(122), sy + 1.8, 122),
          toLook: new THREE.Vector3(roadCenterX(122), sy + 1.6, 122),
          speaker: 'Battalion HQ (Radio)',
          text: '[STATIC] Supply convoy cleared for the Dras highway. Enemy guns on Tololing are bracketing the road. Deliver ammo and rations before nightfall.',
          onStart: () => audio.play('radioCall'),
        },
        {
          duration: 4.5,
          fov: 46,
          fromPos: new THREE.Vector3(roadCenterX(132) + 1.2, sy + 1.7, 135.5),
          toPos: new THREE.Vector3(roadCenterX(132) - 0.5, sy + 1.6, 134.8),
          fromLook: new THREE.Vector3(roadCenterX(132) - 3.2, sy + 1.35, 132),
          toLook: new THREE.Vector3(roadCenterX(132) - 3.2, sy + 1.35, 132),
          speaker: 'Naik Joseph',
          text: 'Stay close to the concrete culverts when those shells whistle, Arjun. I will set up triage behind the trucks if anyone drops.',
        },
        {
          duration: 4.2,
          fov: 48,
          fromPos: new THREE.Vector3(roadCenterX(133) - 2.2, sy + 2.1, 127.5),
          toPos: new THREE.Vector3(roadCenterX(133) - 1.5, sy + 1.9, 129.0),
          fromLook: new THREE.Vector3(roadCenterX(133) + 2.8, sy + 1.4, 133),
          toLook: new THREE.Vector3(roadCenterX(133) + 2.8, sy + 1.4, 133),
          speaker: 'Lt. Sameer Rao',
          text: 'Keep pace with the convoy! Take out the spotters on the west rock wall before they walk shells onto our tires.',
        },
      ],
      {
        onComplete: () => {
          this.phase = 'escort';
          this.artillery.setEnabled(true);
          this.artillery.setConvoyIntegrity(this._convoyIntegrity);
          hud.queueSubtitle(
            'Havildar Thapa',
            'Highway is open! Stay off the center lane — stick near the retaining wall and jersey barriers!',
            4.2
          );
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _playTruckHitCutscene(ctx) {
    if (this.truckHitTriggered) return;
    this.truckHitTriggered = true;
    this.artillery.clearShells();

    const { cutscene, audio, hud, combat, checkpoints, player } = ctx;
    const lead = this._trucks[0];
    const tx = lead.mesh.position.x;
    const tz = lead.mesh.position.z;
    const ty = this._H(tx, tz);

    const dx = roadCenterX(-18) + 2.4;
    const dz = -18;
    const dy = this._H(dx, dz);

    // Move Naik Joseph straight into Culvert 3 Aid Station waiting to receive the driver!
    if (this._joseph) {
      this._joseph.position.set(this._aidStationPos.x + 0.6, this._aidStationPos.y, this._aidStationPos.z);
      this._joseph.rotation.set(0, Math.PI * 0.5, 0);
    }

    cutscene.play(
      [
        {
          duration: 3.4,
          fov: 42,
          fromPos: new THREE.Vector3(tx + 7.5, ty + 2.4, tz + 9.0),
          toPos: new THREE.Vector3(tx + 5.8, ty + 1.85, tz + 6.5),
          fromLook: new THREE.Vector3(tx, ty + 1.7, tz),
          toLook: new THREE.Vector3(tx, ty + 1.4, tz),
          speaker: 'Imran (Radio)',
          text: '[STATIC] Lead truck took a near miss on the straight! Watch the smoke — engine is going up!',
          onStart: () => {
            audio.play('mortarWhistle');
            setTimeout(() => {
              audio.play('grenadeBoom');
              lead.disabled = true;
              lead.mesh.rotation.z = -0.18;
              lead.mesh.rotation.x = 0.08;
              this._truckFireLight.position.set(tx, ty + 2.5, tz + 2.0);
              this._truckFireLight.intensity = 14;
              combat.addSmokeWisp(new THREE.Vector3(tx, ty + 2.6, tz + 2.1));
              this._driver.visible = true;
              this._driver.position.set(dx, dy, dz);
              this._driver.userData.setPose('wounded', 0, 0.1);
            }, 900);
          },
        },
        {
          duration: 3.2,
          fov: 40,
          fromPos: new THREE.Vector3(dx + 3.2, dy + 1.1, dz + 3.4),
          toPos: new THREE.Vector3(dx + 2.4, dy + 0.9, dz + 2.5),
          fromLook: new THREE.Vector3(dx, dy + 0.7, dz),
          toLook: new THREE.Vector3(dx, dy + 0.75, dz),
          speaker: 'Convoy Driver',
          text: 'Axle is gone — I cannot move my leg! Help, someone!',
          onUpdate: (_t, lt) => {
            this._driver.userData.setPose('wounded', lt, 0.03);
          },
        },
        {
          duration: 3.8,
          fov: 46,
          fromPos: new THREE.Vector3(this._aidStationPos.x + 5.8, this._aidStationPos.y + 2.0, this._aidStationPos.z + 4.5),
          toPos: new THREE.Vector3(this._aidStationPos.x + 4.2, this._aidStationPos.y + 1.65, this._aidStationPos.z + 2.8),
          fromLook: new THREE.Vector3(this._aidStationPos.x, this._aidStationPos.y + 1.2, this._aidStationPos.z),
          toLook: new THREE.Vector3(dx, dy + 0.9, dz),
          speaker: 'Naik Joseph',
          text: 'Get smoke on the road, Arjun! Bandage his leg and bring him into Culvert Three — I am right here!',
          onStart: () => audio.play('radioCall'),
        },
      ],
      {
        onComplete: () => {
          this.phase = 'rescue';
          this.bandageShoutPlayed = false;
          this._startDriverCarry(ctx, new THREE.Vector3(dx, dy, dz));
          checkpoints.captureSnapshot('cp-driver-rescue', player, combat, this.getCheckpointData());
          hud.showToast('Pop SMOKE [T], hold [E] (2s) to bandage Driver & carry to Culvert 3!', 4.8);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _startDriverCarry(ctx, pos) {
    this._driver.visible = true;
    this.carry.start({
      mesh: this._driver,
      pos,
      label: 'Convoy Driver',
      dropoffPos: this._aidStationPos.clone(),
      dropoffRadius: 4.8,
      requireBandage: true,
      bandageDuration: 2.0,
      onBandaged: () => {
        ctx.hud.showToast('Bandage tied — carry Driver into Culvert 3!', 2.4);
      },
      onDelivered: () => {
        this.driverRescued = true;
        this.phase = 'push';
        ctx.audio.play('checkpoint');
        this._driver.position.set(this._aidStationPos.x - 0.6, this._aidStationPos.y, this._aidStationPos.z);
        this._driver.userData.setPose('wounded', 0, 0.1);
        ctx.hud.queueSubtitle(
          'Naik Joseph',
          'Good pull, Arjun. Pressure is holding — I have him. Escort the remaining trucks into Dras!',
          4.4
        );
        ctx.hud.showToast('Driver safe! Escort Trucks 2 & 3 into Dras Camp!', 3.2);
      },
    });
  },

  _playEndingScene(ctx) {
    if (this.phase === 'ending' || this.phase === 'done') return;
    this.phase = 'ending';
    this.artillery.clearShells();
    this.artillery.setEnabled(false);
    const { cutscene, atmosphere, quality } = ctx;

    // Emotional dusk transition as convoy arrives safely in Dras!
    atmosphere.apply('dusk', { heightAt: this._H, quality, fogDensityOverride: 0.0042 });
    const gx = roadCenterX(-122);
    const gy = this._H(gx, -122);

    cutscene.play(
      [
        {
          duration: 4.5,
          fov: 48,
          fromPos: new THREE.Vector3(gx + 6.5, gy + 2.4, -114),
          toPos: new THREE.Vector3(gx + 3.2, gy + 2.0, -118),
          fromLook: new THREE.Vector3(gx, gy + 1.5, -123),
          toLook: new THREE.Vector3(gx, gy + 1.4, -123),
          speaker: 'Imran (Radio)',
          text: '[STATIC] Convoy is inside Dras! Ammunition and rations unloaded — mailbag came through too, Arjun.',
          onStart: () => ctx.audio.play('radioCall'),
        },
        {
          duration: 3.8,
          fov: 38,
          fromPos: new THREE.Vector3(gx - 2.4, gy + 1.5, -119.5),
          toPos: new THREE.Vector3(gx - 1.6, gy + 1.42, -120.2),
          fromLook: new THREE.Vector3(gx, gy + 1.15, -121.5),
          toLook: new THREE.Vector3(gx, gy + 1.15, -121.5),
          speaker: 'Sepoy Arjun Singh',
          text: 'A letter… from Chandigarh. Priya tied it with red thread.',
        },
        {
          duration: 4.4,
          fov: 42,
          fromPos: new THREE.Vector3(gx + 1.2, gy + 1.5, -119.8),
          toPos: new THREE.Vector3(gx + 0.6, gy + 1.6, -120.6),
          fromLook: new THREE.Vector3(gx, gy + 1.2, -121.5),
          toLook: new THREE.Vector3(-12, 34, -205),
          speaker: 'Sepoy Arjun Singh',
          text: 'Everything is ready for the wedding. Come home soon, Arjun.',
        },
        {
          duration: 4.6,
          fov: 46,
          fromPos: new THREE.Vector3(gx + 2.2, gy + 2.1, -118.5),
          toPos: new THREE.Vector3(gx + 1.0, gy + 3.2, -119.5),
          fromLook: new THREE.Vector3(-12, 36, -205),
          toLook: new THREE.Vector3(-14, 48, -210),
          speaker: 'Havildar Thapa',
          text: 'Keep it dry, lad. Look up there — Tololing is next.',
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
    const { player, hud, combat, cutscene, input, audio, compass } = ctx;
    this.time += dt;
    if (this._flag && this._flag.userData.wave) this._flag.userData.wave(this.time);
    if (this._joseph) this._joseph.userData.setPose(this.driverRescued ? 'radio' : 'idle', this.time, dt);
    if (this._driver && this._driver.visible && !this.carry.carrying) {
      this._driver.userData.setPose('wounded', this.time, dt);
    }
    if (this._truckFireLight && this._trucks[0].disabled) {
      this._truckFireLight.intensity = 10 + Math.sin(this.time * 17) * 4;
    }

    if (cutscene.active) return;
    if (this.briefingMap && this.briefingMap.update(dt)) return;

    this.artillery.update(dt);

    // Update convoy truck movement along NH-1D highway spline!
    const targetSpeed = this.phase === 'escort' ? 4.2 : this.phase === 'push' ? 5.6 : 0;
    this._trucks.forEach((t, idx) => {
      if (t.disabled) return;
      const goalZ = this.phase === 'escort' ? -24 + idx * 11.5 : -122 + (idx - 1) * 10.5;
      if (targetSpeed > 0 && t.z > goalZ && Math.abs(player.position.z - t.z) < 34) {
        t.speed = targetSpeed;
        t.z -= t.speed * dt;
      } else {
        t.speed = 0;
      }
      const nx = roadCenterX(t.z);
      const nx2 = roadCenterX(t.z - 2.0);
      t.mesh.position.set(nx, this._H(nx, t.z), t.z);
      t.mesh.rotation.y = Math.atan2(nx2 - nx, -2.0);
      if (t.speed > 0 && t.mesh.userData.wheels) {
        t.wheelSpin += t.speed * dt * 1.9;
        for (const w of t.mesh.userData.wheels) w.rotation.x = t.wheelSpin;
      }
    });

    // Rolling whistling artillery barrages during escort & rescue!
    if (this.phase === 'escort' || this.phase === 'rescue' || this.phase === 'push') {
      this.barrageTimer -= dt;
      this.coverShoutCd = Math.max(0, this.coverShoutCd - dt);
      if (this.barrageTimer <= 0 && player.position.z < 112 && player.position.z > -108) {
        this.barrageTimer = ctx.difficulty === 'standard' ? 9.6 : 6.8;
        const cz = player.position.z - (4 + Math.random() * 14);
        this.artillery.spawnBracket({
          centerX: roadCenterX(cz),
          centerZ: cz,
          count: ctx.difficulty === 'standard' ? 2 : 3,
          spacing: 12,
          stagger: 1.15,
          fuse: ctx.difficulty === 'standard' ? 3.2 : 2.45,
          radius: 7.4,
          damage: ctx.difficulty === 'standard' ? 34 : 46,
        });
        if (this.coverShoutCd <= 0) {
          this.coverShoutCd = 16;
          hud.queueSubtitle('Havildar Thapa', 'Whistle! Inside the culvert NOW — get under the concrete roof!', 3.2);
        }
      }
    }

    // Smoke cover check hides Arjun from ridge fire during rescue & push
    const clouds = ctx.physics.getActiveSmokeClouds ? ctx.physics.getActiveSmokeClouds() : [];
    const inSmoke = clouds.some(
      (sc) => Math.hypot(sc.x - player.position.x, sc.z - player.position.z) < sc.radius + 9.0
    );
    hud.setSmokeConcealed(inSmoke);

    // Optional Hood Map briefing at Staging Post
    let prompt = '';
    if (!this.mapChecked && Math.hypot(player.position.x - this._mapPos.x, player.position.z - this._mapPos.z) < 3.4) {
      prompt = '[E] Inspect NH-1D Convoy Route Map';
      if (input.consumeJustPressed('KeyE')) {
        this.mapChecked = true;
        player.canShoot = false;
        this.briefingMap.show({
          kicker: 'NH-1D SUPPLY LIFELINE · DRAS SECTOR',
          title: 'OPERATION CONVOY — ROAD TO DRAS',
          svgInner: CH2_MAP_SVG,
          notesHtml: `
            <div><strong>MISSION:</strong> Escort 3 trucks north to Dras Transit Camp under Tololing artillery.</div>
            <div><strong>SHELTER:</strong> When shells whistle, dive inside the concrete <strong>Culverts (1–4)</strong> on the west wall or crouch/prone behind jersey barriers.</div>
            <div><strong>RESCUE:</strong> If a truck goes down, pop smoke (<kbd>T</kbd>), hold <kbd>E</kbd> (2s) to bandage the driver, and carry him to Culvert 3.</div>
          `,
          onClose: () => {
            player.canShoot = true;
            hud.showToast('Route logged — watch for Culverts 1–4!', 2.4);
          },
        });
      }
    }

    // === ACT II & III: ESCORT ===
    if (this.phase === 'escort') {
      compass.setObjective({ label: 'DRAS CONVOY', x: this._trucks[0].mesh.position.x, z: this._trucks[0].mesh.position.z });
      const distGoal = Math.max(0, Math.round(player.position.z - -118));
      hud.setObjective(
        player.position.z > 20
          ? 'Escort convoy north along NH-1D. Dive into Culverts 1–2 when shells whistle!'
          : 'Lead truck approaching straightaway — clear spotters on the west wall!',
        `DRAS: ${distGoal}m · HOSTILES: ${combat.aliveCount()}`
      );
      if (!this.spotterShoutPlayed && player.position.z < 64) {
        this.spotterShoutPlayed = true;
        hud.queueSubtitle('Havildar Thapa', 'Spotter with a radio on the ledge — drop him before the barrage tightens!', 3.8);
      }
      if (!this.truckHitTriggered && player.position.z <= -8) {
        this._playTruckHitCutscene(ctx);
        return;
      }
    }

    // === ACT IV: WOUNDED DRIVER RESCUE ===
    if (this.phase === 'rescue') {
      const carryPrompt = this.carry.update(dt, this._H);
      if (carryPrompt) prompt = carryPrompt;
      if (this.carry.bandaging && !this.bandageShoutPlayed) {
        this.bandageShoutPlayed = true;
        hud.queueSubtitle('Sepoy Arjun Singh', 'Got you, brother — hold on! Smoke out, covering me!', 3.2);
      }
      if (this.carry.carrying) {
        compass.setObjective({ label: 'CULVERT 3 AID', x: this._aidStationPos.x, z: this._aidStationPos.z });
        hud.setObjective('Carry the wounded driver into Culvert 3 (Naik Joseph)!', 'RESCUE IN PROGRESS');
      } else {
        compass.setObjective({ label: 'WOUNDED DRIVER', x: this.carry.woundedPos.x, z: this.carry.woundedPos.z });
        hud.setObjective('Pop Smoke [T], hold [E] (2s) beside Driver to bandage & lift!', 'DRIVER DOWN');
      }
    }

    // === ACT V: FINAL PUSH INTO DRAS CAMP ===
    if (this.phase === 'push') {
      compass.setObjective({ label: 'DRAS CAMP GATE', x: roadCenterX(-118), z: -118 });
      const distGoal = Math.max(0, Math.round(player.position.z - -118));
      hud.setObjective('Escort surviving trucks into Dras Transit Camp!', `CAMP GATE: ${distGoal}m`);
      if (!this.clearShoutPlayed && player.position.z < -76) {
        this.clearShoutPlayed = true;
        hud.queueSubtitle('Lt. Sameer Rao', 'Dras Transit Camp ahead! Get those trucks past the barrier gate!', 3.6);
      }
      if (player.position.z <= -114) {
        hud.setSmokeConcealed(false);
        this._playEndingScene(ctx);
        return;
      }
    }

    hud.setPrompt(prompt);
  },

  getCheckpointData() {
    return {
      phase: this.phase,
      mapChecked: this.mapChecked,
      truckHitTriggered: this.truckHitTriggered,
      driverRescued: this.driverRescued,
      convoyIntegrity: this._convoyIntegrity,
      truckZs: this._trucks ? this._trucks.map((t) => t.z) : null,
    };
  },

  restoreCheckpointData(data) {
    if (!data) return;
    this.phase = data.phase || 'escort';
    this.mapChecked = !!data.mapChecked;
    this.truckHitTriggered = !!data.truckHitTriggered;
    this.driverRescued = !!data.driverRescued;
    this._convoyIntegrity = data.convoyIntegrity ?? 100;
    if (Array.isArray(data.truckZs) && this._trucks) {
      this._trucks.forEach((t, i) => {
        t.z = data.truckZs[i] ?? t.z;
        const nx = roadCenterX(t.z);
        t.mesh.position.set(nx, this._H(nx, t.z), t.z);
      });
    }
    if (this.artillery) {
      this.artillery.clearShells();
      this.artillery.setEnabled(this.phase !== 'intro' && this.phase !== 'ending');
      this.artillery.setConvoyIntegrity(this._convoyIntegrity);
    }
    if (this.truckHitTriggered && !this.driverRescued && this._lastCtx) {
      this._trucks[0].disabled = true;
      this._trucks[0].mesh.rotation.z = -0.18;
      if (this._joseph) this._joseph.position.set(this._aidStationPos.x + 0.6, this._aidStationPos.y, this._aidStationPos.z);
      const dx = roadCenterX(-18) + 2.4;
      const dz = -18;
      this._startDriverCarry(this._lastCtx, new THREE.Vector3(dx, this._H(dx, dz), dz));
    }
  },

  dispose() {
    if (this.artillery) {
      this.artillery.dispose();
      this.artillery = null;
    }
    if (this.carry) {
      this.carry.dispose();
      this.carry = null;
    }
    if (this.briefingMap) {
      this.briefingMap.dispose();
      this.briefingMap = null;
    }
    this._trucks = [];
    this._joseph = null;
    this._rao = null;
    this._imran = null;
    this._driver = null;
    this._thapa = null;
    this._thapaAlly = null;
    this._truckFireLight = null;
    this._H = null;
  },
};
