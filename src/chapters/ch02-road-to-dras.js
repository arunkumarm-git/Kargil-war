/* Chapter 2: The Road to Dras (May 1999)
   Fixed terrain/culvert collisions, sculpted Dras River valley & eastern peaks,
   broad sniper terraces with sandbags, detailed military convoy trucks,
   plus Enemy Gunship Helicopter climax & pickupable RL-1 Rocket Launcher! */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { createAsset, createSoldier, placeOnTerrain } from '../core/model-loader.js';
import { ArtillerySystem } from '../features/artillery.js';
import { CarryFeature } from '../features/carry.js';
import { BriefingMap } from '../features/briefing-map.js';
import { HelicopterFeature } from '../features/helicopter.js';

function roadCenterX(z) {
  return Math.sin((z + 10) * 0.02) * 7.2 + Math.cos(z * 0.01) * 2.2;
}

function roadSlopeY(z) {
  const u = Math.max(0, Math.min(1, (140 - z) / 270));
  return 2.2 + u * 11.4 + Math.sin(u * Math.PI * 2.0) * 0.35;
}

const CULVERT_ZS = [88, 36, -16, -68];
const LEDGE_ZS = [50, -14];
const BATTERY_ZS = [-79, -91];

function createHowitzerGun() {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4036, roughness: 0.72, metalness: 0.45 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.65, metalness: 0.55 });
  const shieldMat = new THREE.MeshStandardMaterial({ color: 0x4b5142, roughness: 0.82, metalness: 0.3 });

  // Split-trail steel carriage + 2 heavy rubber wheels
  [-0.78, 0.78].forEach((side) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 2.3), steelMat);
    leg.position.set(side * 0.8, 0.34, -0.9);
    leg.rotation.y = side * 0.36;
    leg.castShadow = true;
    g.add(leg);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.28, 12).rotateZ(Math.PI / 2), darkMat);
    wheel.position.set(side * 1.15, 0.58, 0.2);
    wheel.castShadow = true;
    g.add(wheel);
  });

  // Angled armored gun shield
  const shield = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.35, 0.14), shieldMat);
  shield.position.set(0, 1.18, 0.65);
  shield.rotation.x = -0.25;
  shield.castShadow = true;
  g.add(shield);

  // Elevating breech + long heavy steel barrel (+Z pointing East down onto highway!)
  const barrelPivot = new THREE.Group();
  barrelPivot.position.set(0, 1.12, 0.35);
  barrelPivot.rotation.x = -0.24; // Elevated firing angle!
  const breech = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.46, 0.95), darkMat);
  breech.position.set(0, 0, -0.25);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 3.85, 10).rotateX(Math.PI / 2), steelMat);
  tube.position.set(0, 0, 1.85);
  tube.castShadow = true;
  const brake = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.36), darkMat);
  brake.position.set(0, 0, 3.78);
  barrelPivot.add(breech, tube, brake);
  g.add(barrelPivot);

  const flash = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: KargilGraphics.starFlareTexture(),
      color: 0xffaa38,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  flash.position.set(0, 1.95, 4.15);
  flash.scale.setScalar(4.6);
  g.add(flash);

  g.userData = { barrelPivot, flash };
  return g;
}

function createHighwayHeightFn() {
  return (x, z) => {
    const rx = roadCenterX(z);
    const ry = roadSlopeY(z);
    const dx = x - rx;

    // Wide flat NH-1D roadbed (13 m wide)
    if (Math.abs(dx) <= 6.5) return ry;

    // West side (left): wide flat culvert bays & sniper terraces before steep cliff rises!
    if (dx < -6.5) {
      const dist = -6.5 - dx; // distance west past road edge

      // Carve generous flat bay for each concrete blast culvert so cliff NEVER clips roof/player!
      for (const cz of CULVERT_ZS) {
        const dz = Math.abs(z - cz);
        if (dz < 7.8 && dist < 8.5) {
          return ry;
        }
      }

      // Broad flat West Battery Terrace at z=-79..-91 for the 2 enemy howitzers + walkable ramp!
      if (z <= -72 && z >= -98 && dist >= 7.5 && dist <= 20.5) {
        return ry + 3.6;
      }
      if (z <= -72 && z >= -98 && dist < 7.5) {
        return ry + (dist / 7.5) * 3.6;
      }

      // Broad flat rocky terraces for visible roadside ambushers & spotter sangars
      for (const lz of LEDGE_ZS) {
        const dz = Math.abs(z - lz);
        if (dz < 11.0 && dist > 6.5 && dist < 17.5) {
          return ry + 4.4;
        }
        if (dz < 11.0 && dist <= 6.5) {
          const u = dist / 6.5;
          return ry + u * 4.4;
        }
      }

      // Push steep cliff wall smoothly back behind culvert bays
      const effectiveDist = Math.max(0, dist - 2.2);
      let wall = ry + Math.pow(effectiveDist, 1.15) * 0.88;
      wall += Math.sin(x * 0.14 + z * 0.09) * 1.1;
      return wall;
    }

    // East side (right): real Dras River gorge valley dropping to riverbed then rising into East Peaks!
    const eDist = dx - 6.5;
    let h = ry;
    if (eDist < 24) {
      const u = eDist / 24;
      h = ry - u * u * (ry + 11.5);
    } else if (eDist < 42) {
      // Dras River gorge floor
      h = -11.5 + Math.sin(z * 0.08 + x * 0.11) * 0.6;
    } else {
      // Opposite eastern snow-dusted mountain wall (eliminates bright white empty void!)
      const rise = eDist - 42;
      h = -11.5 + Math.pow(rise, 1.16) * 0.78 + Math.sin(z * 0.075) * 4.5 + Math.cos(x * 0.09 + z * 0.05) * 2.8;
    }

    // Gentle distant valley backdrop curving north of Dras Camp
    if (z < -134) {
      const nz = -134 - z;
      h = Math.max(h, ry + nz * 0.42 + Math.sin(x * 0.05) * 5.0);
    }
    return h;
  };
}

function createSculptedTololingMassif(world) {
  const g = new THREE.Group();
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.94, flatShading: true });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xc8d2da, roughness: 0.82, flatShading: true });

  const peaks = [
    { x: -64, z: -205, r: 58, h: 68 },
    { x: -16, z: -222, r: 66, h: 86 },
    { x: 34, z: -214, r: 54, h: 72 },
    { x: 88, z: -198, r: 62, h: 60 },
    { x: -102, z: -186, r: 52, h: 56 },
  ];
  peaks.forEach((p, idx) => {
    const base = new THREE.Mesh(new THREE.ConeGeometry(p.r, p.h, 7), rockMat);
    base.position.set(p.x, p.h * 0.42, p.z);
    base.rotation.y = idx * 0.7;
    base.scale.set(1.25, 1.0, 0.78);
    g.add(base);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(p.r * 0.44, p.h * 0.36, 7), snowMat);
    cap.position.set(p.x, p.h * 0.76, p.z);
    cap.rotation.y = idx * 0.7;
    cap.scale.set(1.22, 1.0, 0.75);
    g.add(cap);
  });
  world.add(g);
}

function createConvoyTruck(variant = 'ammo') {
  const g = new THREE.Group();
  const oliveMat = new THREE.MeshStandardMaterial({ color: 0x424a32, roughness: 0.86, metalness: 0.16 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x2a2f22, roughness: 0.78, metalness: 0.3 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.72, metalness: 0.4 });
  // Muted military canvas (no glowing pure white box!)
  const canvasCol = variant === 'med' ? 0x8e8d7e : variant === 'mail' ? 0x675d48 : 0x55583c;
  const canvasMat = new THREE.MeshStandardMaterial({ color: canvasCol, roughness: 0.96 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x263540, roughness: 0.22, metalness: 0.65 });

  // Heavy chassis + front steel bumper & bullbar
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.52, 6.4), darkMat);
  chassis.position.set(0, 0.84, 0);
  chassis.castShadow = chassis.receiveShadow = true;
  g.add(chassis);

  const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.28, 0.32), trimMat);
  bumper.position.set(0, 0.88, 3.16);
  g.add(bumper);

  // Hood + grille slats + side mirrors
  const hood = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.84, 1.52), oliveMat);
  hood.position.set(0, 1.44, 2.28);
  hood.castShadow = true;
  g.add(hood);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.52, 0.08), darkMat);
  grille.position.set(0, 1.42, 3.06);
  g.add(grille);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.28, 1.58), oliveMat);
  cab.position.set(0, 1.78, 0.95);
  cab.castShadow = true;
  g.add(cab);
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.14, 1.66), trimMat);
  cabRoof.position.set(0, 2.46, 0.95);
  g.add(cabRoof);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.58, 0.08), glassMat);
  windshield.position.set(0, 2.0, 1.74);
  g.add(windshield);

  [-1.24, 1.24].forEach((mx) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.22), darkMat);
    mirror.position.set(mx, 1.98, 1.52);
    g.add(mirror);
  });

  // Exhaust smokestack
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.1, 8), darkMat);
  exhaust.position.set(1.18, 2.05, 0.08);
  g.add(exhaust);

  // Rear cargo wood bed + ribbed canvas canopy
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.62, 3.78), trimMat);
  bed.position.set(0, 1.32, -1.25);
  g.add(bed);
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.32, 1.56, 3.68), canvasMat);
  cargo.position.set(0, 2.16, -1.25);
  cargo.castShadow = cargo.receiveShadow = true;
  g.add(cargo);

  // Canvas hoop ribs for silhouette detail
  [-2.6, -1.7, -0.8, 0.1].forEach((rz) => {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(2.38, 1.62, 0.12), trimMat);
    rib.position.set(0, 2.16, rz);
    rib.material = canvasMat;
    g.add(rib);
  });

  // Rear tailgate slats + brake taillights
  const tailgate = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.72, 0.12), trimMat);
  tailgate.position.set(0, 1.52, -3.14);
  g.add(tailgate);
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xb83024 });
  [-0.92, 0.92].forEach((lx) => {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.06), tailMat);
    tl.position.set(lx, 1.0, -3.21);
    g.add(tl);
  });

  // Muted military Red-Cross emblem panel for medical/ration truck
  if (variant === 'med') {
    const badgeMat = new THREE.MeshBasicMaterial({ color: 0xd4cfc2 });
    const red = new THREE.MeshBasicMaterial({ color: 0x9e2422 });
    [-1.18, 1.18].forEach((sx) => {
      const sq = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.86, 0.86), badgeMat);
      sq.position.set(sx, 2.18, -1.25);
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.62), red);
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.62, 0.18), red);
      hBar.position.set(sx, 2.18, -1.25);
      vBar.position.set(sx, 2.18, -1.25);
      g.add(sq, hBar, vBar);
    });
  }

  // Headlight glow discs
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffdf9a });
  [-0.78, 0.78].forEach((lx) => {
    const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.17, 10), lampMat);
    lamp.position.set(lx, 1.32, 3.06);
    g.add(lamp);
  });

  // 4 rotating wheels + fenders
  const wheelGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.36, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  [
    [-1.22, 0.54, 2.0],
    [1.22, 0.54, 2.0],
    [-1.22, 0.54, -1.7],
    [1.22, 0.54, -1.7],
  ].forEach(([wx, wy, wz]) => {
    const w = new THREE.Mesh(wheelGeo, darkMat);
    w.position.set(wx, wy, wz);
    w.castShadow = true;
    g.add(w);
    wheels.push(w);
    const fender = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 1.24), trimMat);
    fender.position.set(wx, wy + 0.56, wz);
    g.add(fender);
  });

  g.userData.wheels = wheels;
  g.userData.exhaust = exhaust;
  g.userData.cargo = cargo;
  return g;
}

/* Reinforced concrete walk-in blast culvert with REAL obstacle colliders on back/end walls
   so the player enters smoothly from the road and NEVER clips into concrete roofs or cliffs! */
function createBlastCulvert(world, obstacles, x, y, z, label) {
  const g = new THREE.Group();
  const concMat = new THREE.MeshStandardMaterial({ color: 0x6e726e, roughness: 0.94, metalness: 0.04 });
  const darkConc = new THREE.MeshStandardMaterial({ color: 0x4f534f, roughness: 0.96 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xc99c38, roughness: 0.8 });

  // Raised concrete pad floor flush with highway
  const floor = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.24, 11.4), darkConc);
  floor.position.set(0, 0.02, 0);
  floor.receiveShadow = true;
  g.add(floor);

  // Tall 4.35 m concrete roof (keeps third-person camera clean inside!)
  const roof = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.72, 11.4), concMat);
  roof.position.set(0, 4.35, 0);
  roof.castShadow = roof.receiveShadow = true;
  g.add(roof);

  // Back concrete retaining wall
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.75, 4.2, 11.4), concMat);
  backWall.position.set(-2.82, 2.1, 0);
  backWall.castShadow = backWall.receiveShadow = true;
  g.add(backWall);

  // North & south side pillars (leaving wide open East face facing road!)
  [-5.1, 5.1].forEach((sz) => {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(6.0, 4.15, 0.65), concMat);
    pillar.position.set(0, 2.08, sz);
    pillar.castShadow = true;
    g.add(pillar);
    // Corner blast sandbags on road edge
    const sb = createAsset('sandbagWall', 3, 2);
    sb.position.set(2.55, 0.08, sz > 0 ? sz - 1.2 : sz + 1.2);
    sb.rotation.y = Math.PI * 0.5;
    g.add(sb);
  });

  // Yellow hazard stripe along front fascia
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 11.4), stripeMat);
  stripe.position.set(3.18, 4.28, 0);
  g.add(stripe);

  // Red-Cross banner strip on Culvert 3 Aid Station
  if (label.includes('AID')) {
    const tarp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.75, 2.8), new THREE.MeshBasicMaterial({ color: 0xc8c2b4 }));
    tarp.position.set(3.2, 3.65, 0);
    const rh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.56), new THREE.MeshBasicMaterial({ color: 0xa42422 }));
    const rv = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 0.16), new THREE.MeshBasicMaterial({ color: 0xa42422 }));
    rh.position.set(3.2, 3.65, 0);
    rv.position.set(3.2, 3.65, 0);
    g.add(tarp, rh, rv);
  }

  // Interior warm beacon lamp
  const lamp = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: KargilGraphics.starFlareTexture(),
      color: label.includes('AID') ? 0xffb866 : 0xffdf99,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  lamp.position.set(0.4, 3.65, 0);
  lamp.scale.setScalar(1.45);
  g.add(lamp);

  g.position.set(x, y, z);
  world.add(g);

  // Solid overlapping wall colliders on back wall & end pillars (ZERO bullet gaps!) + overhead concrete roof!
  for (let oz = -4.5; oz <= 4.5; oz += 1.5) {
    obstacles.push({ x: x - 2.82, z: z + oz, r: 1.05, h: 4.8, y, blocksLOS: true, material: 'rock' });
  }
  [-5.1, 5.1].forEach((sz) => {
    for (let ox = -2.2; ox <= 2.5; ox += 1.15) {
      obstacles.push({ x: x + ox, z: z + sz, r: 0.95, h: 4.8, y, blocksLOS: true, material: 'rock' });
    }
  });
  obstacles.push({
    x,
    z,
    halfW: 3.3,
    halfD: 5.8,
    yMin: y + 3.9,
    yMax: y + 4.9,
    isRoof: true,
    blocksLOS: true,
    material: 'rock',
  });

  return { x, z, halfW: 3.1, halfD: 5.0, label, lamp };
}

function addHighwayRoadAndDetails(world, H, usePbr = true) {
  const roadMat = usePbr
    ? KargilGraphics.asphaltMaterial()
    : new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.92, metalness: 0.04, side: THREE.DoubleSide });
  const steelTex = KargilGraphics.paintedSteelTextures(0x5d646b);
  const railMat = new THREE.MeshStandardMaterial({
    map: steelTex.map,
    normalMap: steelTex.normalMap,
    roughness: 0.72,
    metalness: 0.38,
    side: THREE.DoubleSide,
  });
  const barrierMat = new THREE.MeshStandardMaterial({
    color: 0x9aa09a,
    normalMap: KargilGraphics.burlapNormalMap(),
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.92,
  });
  const postMat = new THREE.MeshStandardMaterial({ color: 0xd8d5cc, roughness: 0.85 });

  // Build ONE continuous curved asphalt ribbon WITH UVs (layered 2K KTX2 tarmac + worn lane dashes!)
  const roadVerts = [];
  const roadUvs = [];
  const roadIdx = [];
  const railVerts = [];
  const railIdx = [];
  const halfW = 6.0;
  const step = 2.5;
  let vRoad = 0;
  let vRail = 0;
  let sampleIdx = 0;
  let roadLen = 0;

  // Batch all guardrail support posts into 1 InstancedMesh!
  const postPositions = [];
  for (let z = 144; z >= -132; z -= step) {
    const cx = roadCenterX(z);
    const cy = roadSlopeY(z) + 0.09; // flush cleanly just above terrain mesh
    roadVerts.push(cx - halfW, cy, z, cx + halfW, cy, z);
    roadUvs.push(0, roadLen, 1, roadLen);
    roadLen += step;
    if (vRoad > 0) {
      const a = vRoad - 2;
      const b = vRoad - 1;
      const c = vRoad;
      const d = vRoad + 1;
      roadIdx.push(a, c, b, b, c, d);
    }
    vRoad += 2;

    const rx = cx + 5.95;
    railVerts.push(rx, cy + 0.62, z, rx, cy + 0.92, z);
    if (vRail > 0) {
      const a = vRail - 2;
      const b = vRail - 1;
      const c = vRail;
      const d = vRail + 1;
      railIdx.push(a, c, b, b, c, d);
    }
    vRail += 2;

    if (sampleIdx % 3 === 0) postPositions.push([rx, cy + 0.44, z]);
    sampleIdx++;
  }
  const postIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.95, 0.16), postMat, postPositions.length);
  const pd = new THREE.Object3D();
  postPositions.forEach(([px, py, pz], i) => {
    pd.position.set(px, py, pz);
    pd.rotation.set(0, 0, 0);
    pd.scale.set(1, 1, 1);
    pd.updateMatrix();
    postIM.setMatrixAt(i, pd.matrix);
  });
  postIM.count = postPositions.length;
  postIM.computeBoundingSphere();
  world.add(postIM);

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  world.add(roadMesh);

  const railGeo = new THREE.BufferGeometry();
  railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railVerts, 3));
  railGeo.setIndex(railIdx);
  railGeo.computeVertexNormals();
  world.add(new THREE.Mesh(railGeo, railMat));

  // Batch concrete jersey blast barriers into 1 InstancedMesh!
  const barriers = [];
  const barrierZs = [110, 68, 52, 16, 2, -32, -50, -86, -100];
  const barrierIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1.05, 1.15, 3.6), barrierMat, barrierZs.length);
  barrierIM.castShadow = barrierIM.receiveShadow = true;
  barrierZs.forEach((bz, i) => {
    const side = i % 2 === 0 ? -4.0 : 3.4;
    const rotY = i % 2 === 0 ? 0.12 : -0.15;
    const bx = roadCenterX(bz) + side;
    const by = H(bx, bz);
    pd.position.set(bx, by + 0.55, bz);
    pd.rotation.set(0, rotY, 0);
    pd.scale.set(1, 1, 1);
    pd.updateMatrix();
    barrierIM.setMatrixAt(i, pd.matrix);
    const sx = Math.sin(rotY);
    const cz = Math.cos(rotY);
    [-1.15, 0, 1.15].forEach((off) => {
      barriers.push({ x: bx + sx * off, z: bz + cz * off, r: 0.58, h: 1.15 });
    });
  });
  barrierIM.count = barrierZs.length;
  barrierIM.computeBoundingSphere();
  world.add(barrierIM);

  // Batch painted milepost stones into 1 InstancedMesh!
  const mileZs = [120, 48, -42, -118];
  const mileIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 1.1, 0.35), postMat, mileZs.length);
  mileIM.castShadow = true;
  mileZs.forEach((mz, i) => {
    const mx = roadCenterX(mz) + 5.2;
    pd.position.set(mx, H(mx, mz) + 0.5, mz);
    pd.rotation.set(0, 0, 0);
    pd.scale.set(1, 1, 1);
    pd.updateMatrix();
    mileIM.setMatrixAt(i, pd.matrix);
  });
  mileIM.count = mileZs.length;
  mileIM.computeBoundingSphere();
  world.add(mileIM);

  return barriers;
}

function syncTruckColliders(t, H) {
  if (!t || !t.colliders) return;
  const yaw = t.mesh.rotation.y;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const offsets = [2.1, 0.0, -2.0]; // Front cab, mid cargo, rear bed
  t.colliders.forEach((col, i) => {
    const off = offsets[i];
    col.x = t.mesh.position.x + fx * off;
    col.z = t.mesh.position.z + fz * off;
    col.y = H(col.x, col.z);
  });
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
  <path d="M 480 0 Q 505 160, 445 260 T 520 390" fill="none" stroke="#3c7394" stroke-width="14" opacity="0.55"/>
  <text x="515" y="210" font-family="monospace" font-size="11" fill="#214f6b" font-weight="bold">DRAS RIVER + GUNSHIP</text>
  <path d="M 330 355 C 350 285, 290 215, 345 145 C 375 105, 330 65, 340 35" fill="none" stroke="#3d3e3f" stroke-width="12" stroke-linecap="round"/>
  <path d="M 330 355 C 350 285, 290 215, 345 145 C 375 105, 330 65, 340 35" fill="none" stroke="#d8bd68" stroke-width="1.6" stroke-dasharray="6 5"/>
  <rect x="296" y="294" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <text x="195" y="305" font-family="monospace" font-size="10" fill="#2c2419" font-weight="bold">CULVERT 1 (SHELTER)</text>
  <rect x="292" y="220" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <text x="190" y="231" font-family="monospace" font-size="10" fill="#2c2419" font-weight="bold">CULVERT 2 (SHELTER)</text>
  <rect x="308" y="148" width="22" height="14" fill="#6b706b" stroke="#222"/>
  <text x="128" y="159" font-family="monospace" font-size="10" fill="#8f291c" font-weight="bold">CULVERT 3 — AID + RL-1 CRATE</text>
  <rect x="306" y="88" width="22" height="14" fill="#6b706b" stroke="#222"/>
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
  fogDensityOverride: 0.0041,
  windLevel: 0.068,
  windFreq: 380,
  allowEnemyFire: true,
  endingLine: 'Arjun finds a letter from his sister Priya waiting in the mailbag: "Come home soon."',
  historicalNote:
    'Historical Context: Throughout May 1999, enemy artillery positioned on Tololing and surrounding ridges directly overlooked NH-1D (the Srinagar–Leh highway), the sole lifeline carrying food, ammunition, and mail to Dras and Kargil. Convoys pushed through under constant shell warnings before Indian forces recaptured the heights in June. The squad and gunship skirmish depicted here are fictionalized for gameplay.',

  init(ctx) {
    const { world, player, combat, squad, compass, physics, checkpoints, hud, atmosphere, quality, cutscene, featureHud, input, audio, decals, ballistics } = ctx;

    const segs = quality === 'low' ? 112 : quality === 'high' ? 184 : 156;
    const land = KargilGraphics.terrain(320, 48, segs, {
      snowLine: 18.0,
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
      fogBaseY: 0.0,
    });

    // Real Dras River shimmering in the east gorge + sculpted Tololing massif + flurries!
    world.add(KargilGraphics.horizonPeaks(360, 175));
    world.add(KargilGraphics.screeRocks(H, quality === 'low' ? 140 : 380, 220, (x, z) => Math.abs(x - roadCenterX(z)) < 13));
    world.add(KargilGraphics.junipers(H, quality === 'low' ? 12 : 34, 150, 12, (x, z) => Math.abs(x - roadCenterX(z)) < 14 || x < roadCenterX(z) - 8));
    // Animated glacial Dras River flowing N-S through east gorge floor (x ~ +34m)
    const riverGeo = new THREE.PlaneGeometry(340, 26, 56, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
    const river = KargilGraphics.glacialWater(riverGeo, {
      flowDir: new THREE.Vector2(0.0, 1.0),
      speed: 1.15,
      deepColor: 0x163242,
      shallowColor: 0x4f8aa0,
    });
    river.position.set(34, -10.8, 0);
    world.add(river);
    createSculptedTololingMassif(world);

    // Light mountain snow flurries in a tight player-following box (fixes unused 3rd arg!)
    this._snow = KargilGraphics.snowfallHeavy(quality === 'low' ? 420 : 1050, 72);
    world.add(this._snow);

    // Layered 2K KTX2 highway + jersey blast barriers + guardrails
    const barrierObs = addHighwayRoadAndDetails(world, H, quality !== 'low');
    // Promoted Survival Pack convoy props at staging shoulder
    try {
      const sx = roadCenterX(124);
      world.add(placeOnTerrain(createAsset('gas_can', 0.5), H, sx - 4.8, 124, 0.35));
      world.add(placeOnTerrain(createAsset('propane_tank', 0.72), H, sx - 4.1, 125.2, -0.4));
    } catch {}
    const obstacles = barrierObs.map((b) => ({
      x: b.x,
      z: b.z,
      r: b.r,
      h: b.h,
      y: H(b.x, b.z),
      blocksLOS: true,
      material: 'rock',
    }));

    // 4 concrete blast culverts with real wall colliders & wide open east doorways!
    this._culverts = CULVERT_ZS.map((cz, idx) => {
      const label = idx === 2 ? 'CULVERT 3 (AID)' : `CULVERT ${idx + 1}`;
      const cx = roadCenterX(cz) - 7.8;
      return createBlastCulvert(world, obstacles, cx, H(cx, cz), cz, label);
    });
    this._aidStationPos = new THREE.Vector3(this._culverts[2].x + 0.5, H(this._culverts[2].x + 0.5, this._culverts[2].z), this._culverts[2].z);

    // RL-1 Rocket Launcher Pickup Crates (inside Culvert 3 AND Culvert 4!)
    this._rlCrates = [this._culverts[2], this._culverts[3]].map((cv) => {
      const rx = cv.x + 1.1;
      const rz = cv.z + (cv.label.includes('AID') ? -2.2 : 1.6);
      const ry = H(rx, rz);
      const crate = placeOnTerrain(createAsset('crate'), H, rx, rz, 0.2);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.25, 24),
        new THREE.MeshBasicMaterial({ color: 0xff9f38, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(rx, ry + 0.14, rz);
      world.add(crate, ring);
      return { pos: new THREE.Vector3(rx, ry, rz), ring, used: false };
    });

    // Sandbag sangar parapets perched visibly on both sniper terraces (NO hidden cliff clipping!)
    LEDGE_ZS.forEach((lz) => {
      const lx = roadCenterX(lz) - 16.5;
      world.add(placeOnTerrain(createAsset('sandbagWall', 6, 2), H, lx + 1.8, lz, Math.PI * 0.5));
    });

    // Staging post props (South) & Dras Transit Camp (North)
    const mapCratePos = new THREE.Vector3(roadCenterX(132) - 4.8, H(roadCenterX(132) - 4.8, 132), 132);
    world.add(placeOnTerrain(createAsset('crate'), H, mapCratePos.x, mapCratePos.z, 0.2));
    world.add(placeOnTerrain(createAsset('radio'), H, mapCratePos.x, mapCratePos.z, 0.2, 0.45));
    this._mapPos = mapCratePos;

    world.add(placeOnTerrain(createAsset('tent'), H, roadCenterX(-124) - 8.5, -124, 1.3));
    world.add(placeOnTerrain(createAsset('sandbagWall', 8, 3), H, roadCenterX(-118) + 3.2, -118, 0.1));
    const flag = placeOnTerrain(createAsset('flag'), H, roadCenterX(-123) + 5.8, -123, 0);
    world.add(flag);
    this._flag = flag;
    // Warm camp lantern light so Dras Transit Camp tent & flag stay warmly lit at sunset!
    const campLamp = new THREE.PointLight(0xffb86c, 9.5, 24);
    campLamp.position.set(roadCenterX(-122) - 4.2, H(roadCenterX(-122) - 4.2, -122) + 2.6, -122);
    world.add(campLamp);
    this._campLamp = campLamp;

    // 3 Active Detailed Convoy Trucks WITH solid metal collision & bullet/LOS-blocking colliders!
    const variants = ['ammo', 'med', 'mail'];
    this._trucks = variants.map((v, idx) => {
      const mesh = createConvoyTruck(v);
      const zStart = 122 + idx * 11.5;
      const xStart = roadCenterX(zStart);
      mesh.position.set(xStart, H(xStart, zStart), zStart);
      mesh.rotation.y = Math.PI;
      world.add(mesh);

      // 3 overlapping metal cylinder colliders per truck (front cab, mid cargo, rear bed)
      const colliders = [0, 1, 2].map(() => {
        const col = { x: xStart, z: zStart, r: 1.48, h: 3.15, y: H(xStart, zStart), blocksLOS: true, material: 'metal' };
        obstacles.push(col);
        return col;
      });
      const truckObj = {
        id: `truck-${idx}`,
        variant: v,
        mesh,
        z: zStart,
        speed: 0,
        disabled: false,
        wheelSpin: 0,
        colliders,
      };
      syncTruckColliders(truckObj, H);
      return truckObj;
    });
    this._convoyIntegrity = 100;

    // Cast: Joseph, Rao, Imran, Driver, live Thapa!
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
    driver.visible = false;
    world.add(driver);
    this._driver = driver;

    // Player & Squad AI (widened west bound so Arjun can climb up onto the Howitzer Battery Terrace!)
    player.configureWorld({
      heightAt: H,
      obstacles,
      bounds: { minX: -32, maxX: 18, minZ: -130, maxZ: 144 },
      maxHealth: 100,
      magSize: 20,
      reserve: 80,
      grenades: 2,
    });
    player.smokeGrenades = 3;
    // Spawn clearly on open highway shoulder beside Rao & Imran (NOT inside Truck 2!)
    player.reset({ x: roadCenterX(136) + 3.8, z: 136, yaw: 0.08 });
    player.smokeGrenades = 3;

    // 2 Sculpted Enemy Field Howitzers overlooking NH-1D on West Battery Terrace!
    this._howitzers = BATTERY_ZS.map((bz, idx) => {
      const hx = roadCenterX(bz) - 18.0;
      const hy = H(hx, bz);
      const mesh = createHowitzerGun();
      mesh.position.set(hx, hy, bz);
      mesh.rotation.y = Math.PI * 0.44; // Aimed east-southeast across NH-1D highway!
      world.add(mesh);
      world.add(placeOnTerrain(createAsset('sandbagWall', 5, 2), H, hx + 2.4, bz, Math.PI * 0.5));
      world.add(placeOnTerrain(createAsset('crate'), H, hx - 1.6, bz + 1.8, 0.3));
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.9, 2.35, 28),
        new THREE.MeshBasicMaterial({ color: 0xff5a36, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(hx, hy + 0.16, bz);
      world.add(ring);
      return {
        id: `howitzer-${idx}`,
        mesh,
        ring,
        pos: new THREE.Vector3(hx, hy, bz),
        alive: true,
        fireCd: 2.2 + idx * 2.1,
        flashTimer: 0,
        chargeProg: 0,
      };
    });

    // Wire RL-1 Rocket Launcher firing & ground-splash damage (hits Gunship AND Howitzers!)
    player.onRocketFire = (origin, dir, wep) => {
      if (this.heli) this.heli.spawnRocket(origin, dir, wep.damage || 160);
    };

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
      onExplosion: (pos, radius, dmg) => {
        combat.applyExplosionDamage(pos, radius, dmg, player);
        this._checkHowitzerSplash(pos, radius + 2.5, ctx);
      },
    });

    combat.configure({
      heightAt: H,
      obstacles,
      coverNodes,
      reinforcementSpawns: [
        { x: roadCenterX(50) - 18.2, z: 50 },
        { x: roadCenterX(-14) - 18.2, z: -14 },
      ],
      maxReinforcementWaves: 2,
    });
    combat.setDifficulty(ctx.difficulty || 'kargil');

    // Visible enemies standing cleanly ON TOP of broad flattened rock terraces behind sangars!
    combat.spawnEnemy({ id: 'ch2-a1', role: 'caller', x: roadCenterX(50) - 18.2, z: 50, range: 110 });
    combat.spawnEnemy({ id: 'ch2-a2', role: 'rifleman', x: roadCenterX(55) - 18.2, z: 55, range: 105 });
    combat.spawnEnemy({ id: 'ch2-a3', role: 'flanker', x: roadCenterX(42) - 4.2, z: 42, range: 95 });

    combat.spawnEnemy({ id: 'ch2-b1', role: 'caller', x: roadCenterX(-14) - 18.2, z: -14, range: 110 });
    combat.spawnEnemy({ id: 'ch2-b2', role: 'gunner', x: roadCenterX(-19) - 18.2, z: -19, range: 115 });
    combat.spawnEnemy({ id: 'ch2-b3', role: 'rifleman', x: roadCenterX(-5) - 4.2, z: -5, range: 95 });
    combat.spawnEnemy({ id: 'ch2-b4', role: 'flanker', x: roadCenterX(-38) - 4.2, z: -38, range: 95 });

    // Features: Artillery + Carry + BriefingMap + NEW Enemy Gunship Helicopter!
    this.artillery = new ArtillerySystem(featureHud, world, player, audio, decals);
    this.artillery.configure({
      heightAt: H,
      shelters: this._culverts,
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
    this.heli = new HelicopterFeature(featureHud, world, player, audio, ballistics);
    this.heli.onRocketImpact = (pos, radius) => {
      this._checkHowitzerSplash(pos, radius, ctx);
      combat.applyExplosionDamage(pos, radius * 0.85, 110, player);
    };

    // Checkpoints
    checkpoints.add({ id: 'cp-convoy-start', label: 'NH-1D Staging Post', x: roadCenterX(128), z: 128, heightAt: H, isStart: true });
    checkpoints.add({ id: 'cp-culvert-mid', label: 'Culvert 2 Straightaway', x: roadCenterX(40), z: 40, radius: 5.5, heightAt: H });
    checkpoints.captureSnapshot('cp-convoy-start', player, combat, this.getCheckpointData());

    // State
    this.phase = 'intro'; // intro | escort | rescue | heli | push | ending | done
    this.mapChecked = false;
    this.truckHitTriggered = false;
    this.driverRescued = false;
    this.rlPickedUp = false;
    this.heliSpawned = false;
    this.heliDestroyed = false;
    this.artyRevealed = false;
    this.artyCleared = false;
    this.bandageShoutPlayed = false;
    this.barrageTimer = 7.0;
    this.coverShoutCd = 0;
    this.spotterShoutPlayed = false;
    this.clearShoutPlayed = false;
    this.time = 0;
    this._truckFireLight = new THREE.PointLight(0xff7722, 0, 16);
    world.add(this._truckFireLight);

    hud.setChapterMeta('CH 2 · THE ROAD TO DRAS', 'NH-1D Supply Highway — May 1999', '');
    compass.setObjective({ label: 'DRAS CAMP', x: roadCenterX(-122), z: -122 });

    // === ACT I: STAGING POINT BRIEFING (wide elevated angles completely clear of convoy trucks!) ===
    const rx = roadCenterX(132);
    const sy = H(rx, 132);
    cutscene.play(
      [
        {
          duration: 5.2,
          fov: 48,
          fromPos: new THREE.Vector3(rx + 16.0, sy + 6.8, 146),
          toPos: new THREE.Vector3(rx + 13.5, sy + 5.4, 134),
          fromLook: new THREE.Vector3(rx, sy + 2.0, 126),
          toLook: new THREE.Vector3(rx, sy + 1.8, 122),
          speaker: 'Battalion HQ (Radio)',
          text: '[STATIC] Supply convoy cleared for the Dras highway. Enemy guns on Tololing are bracketing the road. Deliver ammo and rations before nightfall.',
          onStart: () => {
            audio.play('radioCall');
            if (this.briefingMap) {
              this.briefingMap.showCutsceneOverlay({
                kicker: 'NH-1D CONVOY BRIEFING · MAY 1999',
                title: 'THE ROAD TO DRAS — MISSION PLAN',
                svgInner: CH2_MAP_SVG,
                steps: [
                  'Escort 3 supply trucks north along NH-1D highway.',
                  'When shells whistle, dive into concrete <strong>Culverts 1–4</strong>.',
                  'Clear radio spotters on the west rock terraces.',
                  'Rescue wounded driver → grab <strong>RL-1 [4]</strong> → shoot down Gunship!',
                ],
              });
            }
          },
        },
        {
          duration: 4.5,
          fov: 44,
          fromPos: new THREE.Vector3(rx - 5.4, sy + 2.0, 137.0),
          toPos: new THREE.Vector3(rx - 4.6, sy + 1.75, 135.4),
          fromLook: new THREE.Vector3(rx - 3.2, sy + 1.35, 132),
          toLook: new THREE.Vector3(rx - 3.2, sy + 1.38, 132),
          speaker: 'Naik Joseph',
          text: 'Stay close to the concrete culverts when those shells whistle, Arjun. I will set up triage behind the trucks if anyone drops.',
        },
        {
          duration: 4.2,
          fov: 44,
          fromPos: new THREE.Vector3(rx + 6.6, sy + 2.15, 136.5),
          toPos: new THREE.Vector3(rx + 5.4, sy + 1.85, 134.8),
          fromLook: new THREE.Vector3(rx + 2.8, sy + 1.45, 133),
          toLook: new THREE.Vector3(rx + 2.8, sy + 1.48, 133),
          speaker: 'Lt. Sameer Rao',
          text: 'Keep pace with the convoy! Take out the spotters on the west rock wall before they walk shells onto our tires.',
        },
      ],
      {
        onComplete: () => {
          if (this.briefingMap) this.briefingMap.hideCutsceneOverlay();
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

    if (this._joseph) {
      this._joseph.position.set(this._aidStationPos.x, this._aidStationPos.y, this._aidStationPos.z);
      this._joseph.rotation.set(0, Math.PI * 0.5, 0);
    }

    cutscene.play(
      [
        {
          duration: 3.4,
          fov: 46,
          fromPos: new THREE.Vector3(tx + 15.0, ty + 5.6, tz + 8.5),
          toPos: new THREE.Vector3(tx + 11.8, ty + 4.2, tz + 4.0),
          fromLook: new THREE.Vector3(tx, ty + 1.8, tz),
          toLook: new THREE.Vector3(tx, ty + 1.5, tz),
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
          fromPos: new THREE.Vector3(dx + 5.2, dy + 1.55, dz + 2.8),
          toPos: new THREE.Vector3(dx + 3.8, dy + 1.25, dz + 2.1),
          fromLook: new THREE.Vector3(dx, dy + 0.7, dz),
          toLook: new THREE.Vector3(dx, dy + 0.75, dz),
          speaker: 'Convoy Driver',
          text: 'Axle is gone — I cannot move my leg! Help, someone!',
          onUpdate: (_t, lt) => this._driver.userData.setPose('wounded', lt, 0.03),
        },
        {
          duration: 3.8,
          fov: 46,
          fromPos: new THREE.Vector3(this._aidStationPos.x + 8.0, this._aidStationPos.y + 2.8, this._aidStationPos.z + 4.0),
          toPos: new THREE.Vector3(this._aidStationPos.x + 6.0, this._aidStationPos.y + 2.1, this._aidStationPos.z + 2.2),
          fromLook: new THREE.Vector3(this._aidStationPos.x, this._aidStationPos.y + 1.4, this._aidStationPos.z),
          toLook: new THREE.Vector3(dx, dy + 0.9, dz),
          speaker: 'Naik Joseph',
          text: 'Get smoke on the road, Arjun! Bandage his leg and bring him into Culvert Three — I am right here!',
          onStart: () => audio.play('radioCall'),
          onUpdate: (_t, lt) => {
            if (this._joseph) this._joseph.userData.setPose('wave', lt, 0.03);
          },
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

  _checkHowitzerSplash(pos, radius, ctx) {
    if (!this._howitzers) return;
    for (const hz of this._howitzers) {
      if (!hz.alive) continue;
      if (Math.hypot(hz.pos.x - pos.x, hz.pos.z - pos.z) <= radius) {
        this._destroyHowitzer(hz, ctx);
      }
    }
  },

  _destroyHowitzer(hz, ctx) {
    if (!hz.alive) return;
    hz.alive = false;
    hz.ring.visible = false;
    hz.mesh.userData.barrelPivot.rotation.x = 0.55; // Broken drooping barrel!
    hz.mesh.rotation.z = 0.24;
    ctx.audio.play('heliCrash');
    ctx.combat.spawnExplosion(hz.pos.x, hz.pos.y + 1.1, hz.pos.z);
    ctx.combat.addSmokeWisp(new THREE.Vector3(hz.pos.x, hz.pos.y + 1.8, hz.pos.z));
    if (ctx.decals) ctx.decals.stampCrater(hz.pos.x, hz.pos.z, 2.2);
    ctx.player.screenShake = Math.max(ctx.player.screenShake || 0, 0.7);
    if (ctx.stats) ctx.stats.kills += 1;

    const left = this._howitzers.filter((h) => h.alive).length;
    if (left > 0) {
      ctx.hud.showToast(`Howitzer destroyed! ${left} remaining on the West Ridge!`, 3.0);
    } else if (!this.artyCleared) {
      this.artyCleared = true;
      this.artillery.clearShells();
      this.phase = 'push';
      ctx.audio.play('checkpoint');
      ctx.hud.queueSubtitle(
        'Imran (Radio)',
        '[STATIC] Both howitzers neutralized! No more shells on the highway — push into Dras Camp!',
        4.2
      );
      ctx.hud.showToast('BATTERY SILENCED! Escort the convoy safely into Dras Camp!', 4.2);
    }
  },

  _playArtyRevealCutscene(ctx) {
    if (this.artyRevealed || this.artyCleared) {
      this.phase = 'push';
      return;
    }
    this.artyRevealed = true;
    const h0 = this._howitzers[0];
    const h1 = this._howitzers[1];
    ctx.cutscene.play(
      [
        {
          duration: 4.4,
          fov: 44,
          fromPos: new THREE.Vector3(roadCenterX(-78) + 8.5, h0.pos.y + 2.8, -74),
          toPos: new THREE.Vector3(roadCenterX(-84) + 5.2, h0.pos.y + 2.4, -82),
          fromLook: new THREE.Vector3(h0.pos.x, h0.pos.y + 1.5, h0.pos.z),
          toLook: new THREE.Vector3(h1.pos.x, h1.pos.y + 1.4, h1.pos.z),
          speaker: 'Havildar Thapa',
          text: 'Look above Culvert Four! Those are the two howitzers shelling our highway! Silence them before we roll into Dras!',
          onStart: () => {
            ctx.audio.play('explosion');
            if (h0.alive) h0.flashTimer = 0.25;
          },
          onUpdate: () => {
            if (h0.mesh.userData.flash) h0.mesh.userData.flash.material.opacity = Math.max(0, h0.flashTimer * 3.5);
          },
        },
        {
          duration: 3.8,
          fov: 48,
          fromPos: new THREE.Vector3(roadCenterX(-76) + 7.0, h0.pos.y + 3.2, -72),
          toPos: new THREE.Vector3(roadCenterX(-84) + 9.0, h0.pos.y + 4.4, -86),
          fromLook: new THREE.Vector3(h0.pos.x, h0.pos.y + 1.2, -85),
          toLook: new THREE.Vector3(h1.pos.x, h1.pos.y + 1.2, h1.pos.z),
          speaker: 'Lt. Sameer Rao',
          text: 'Blast both guns with the RL-1 launcher — or push up the rock ramp and blow them with charges!',
        },
      ],
      {
        onComplete: () => {
          this.phase = 'arty';
          ctx.hud.showToast('Destroy both Howitzers [RL-1 / Grenade / hold E charge]!', 4.2);
          ctx.input.requestPointerLock();
        },
      }
    );
  },

  _spawnEnemyGunship(ctx) {
    if (this.heliSpawned || !this.heli) return;
    this.heliSpawned = true;
    this.phase = 'heli';
    ctx.hud.queueSubtitle('Havildar Thapa', 'Gunship inbound from the east gorge! Get under the culvert roof!', 3.6);
    ctx.hud.queueSubtitle('Naik Joseph', 'Arjun! Grab the rocket launcher from my crate — slot four! Bring that gunship down!', 4.5);
    ctx.hud.showToast('GRAB RL-1 LAUNCHER [E] inside Culvert 3 to shoot down the Gunship!', 5.0);

    this.heli.spawn({
      roadXFn: roadCenterX,
      heightAt: this._H,
      centerZ: -44,
      onFirstHit: () => {
        ctx.hud.queueSubtitle('Lt. Sameer Rao', 'Rocket away — direct hit! Keep tracking it!', 2.8);
      },
      onDestroyed: () => {
        this.heliDestroyed = true;
        ctx.audio.play('checkpoint');
        ctx.hud.queueSubtitle('Imran (Radio)', '[STATIC] Gunship is going down! Clear the east rail — move, move!', 3.2);
        ctx.hud.queueSubtitle('Havildar Thapa', 'Nice shot, Arjun! Sky is clear — get the trucks into Dras!', 4.0);
        this._playArtyRevealCutscene(ctx);
      },
    });
  },

  _startDriverCarry(ctx, pos) {
    this._driver.visible = true;
    this.carry.start({
      mesh: this._driver,
      pos,
      label: 'Convoy Driver',
      dropoffPos: this._aidStationPos.clone(),
      dropoffRadius: 5.2,
      requireBandage: true,
      bandageDuration: 2.0,
      onBandaged: () => {
        ctx.hud.showToast('Bandage tied — carry Driver into Culvert 3!', 2.4);
      },
      onDelivered: () => {
        this.driverRescued = true;
        ctx.audio.play('checkpoint');
        this._driver.position.set(this._aidStationPos.x - 0.8, this._aidStationPos.y, this._aidStationPos.z);
        this._driver.userData.setPose('wounded', 0, 0.1);
        ctx.hud.queueSubtitle(
          'Naik Joseph',
          'Good pull, Arjun. Pressure is holding — I have him. Escort the remaining trucks into Dras!',
          4.0
        );
        this._spawnEnemyGunship(ctx);
      },
    });
  },

  _playEndingScene(ctx) {
    if (this.phase === 'ending' || this.phase === 'done') return;
    this.phase = 'ending';
    this.artillery.clearShells();
    this.artillery.setEnabled(false);
    const { cutscene, atmosphere } = ctx;

    // Smooth gradual golden-hour sunset fade (NO abrupt black night snap!)
    const startSunCol = atmosphere.sunLight ? atmosphere.sunLight.color.clone() : new THREE.Color(0xfff3dc);
    const endSunCol = new THREE.Color(0xffb478);
    const startFogCol = atmosphere.scene.fog ? atmosphere.scene.fog.color.clone() : new THREE.Color(0xb8c3cc);
    const endFogCol = new THREE.Color(0x8a7d90);
    const startBgCol = atmosphere.scene.background ? atmosphere.scene.background.clone() : new THREE.Color(0x8ca4bc);
    const endBgCol = new THREE.Color(0x5b5d74);
    const startSunInt = atmosphere.sunLight ? atmosphere.sunLight.intensity : 3.1;
    const startHemiInt = atmosphere.hemiLight ? atmosphere.hemiLight.intensity : 1.1;

    const fadeLighting = (totalT) => {
      const u = Math.min(1, totalT / 6.5);
      const s = u * u * (3 - 2 * u);
      if (atmosphere.sunLight) {
        atmosphere.sunLight.color.copy(startSunCol).lerp(endSunCol, s);
        atmosphere.sunLight.intensity = THREE.MathUtils.lerp(startSunInt, 2.05, s);
      }
      if (atmosphere.hemiLight) {
        atmosphere.hemiLight.intensity = THREE.MathUtils.lerp(startHemiInt, 0.88, s);
      }
      if (atmosphere.scene.fog) {
        atmosphere.scene.fog.color.copy(startFogCol).lerp(endFogCol, s);
      }
      if (atmosphere.scene.background && atmosphere.scene.background.isColor) {
        atmosphere.scene.background.copy(startBgCol).lerp(endBgCol, s);
      }
    };

    const gx = roadCenterX(-122);
    const gy = this._H(gx, -122);

    cutscene.play(
      [
        {
          duration: 4.5,
          fov: 48,
          fromPos: new THREE.Vector3(gx + 14.5, gy + 5.8, -108),
          toPos: new THREE.Vector3(gx + 11.2, gy + 4.2, -116),
          fromLook: new THREE.Vector3(gx, gy + 1.8, -123),
          toLook: new THREE.Vector3(gx, gy + 1.5, -123),
          speaker: 'Imran (Radio)',
          text: '[STATIC] Convoy is inside Dras! Ammunition and rations unloaded — mailbag came through too, Arjun.',
          onStart: () => ctx.audio.play('radioCall'),
          onUpdate: (totalT) => fadeLighting(totalT),
        },
        {
          duration: 3.8,
          fov: 38,
          fromPos: new THREE.Vector3(gx - 4.8, gy + 1.9, -115.5),
          toPos: new THREE.Vector3(gx - 3.9, gy + 1.65, -117.2),
          fromLook: new THREE.Vector3(gx - 1.5, gy + 1.25, -120.5),
          toLook: new THREE.Vector3(gx - 1.5, gy + 1.25, -120.5),
          speaker: 'Sepoy Arjun Singh',
          text: 'A letter… from Chandigarh. Priya tied it with red thread.',
          onUpdate: (totalT) => fadeLighting(totalT),
        },
        {
          duration: 4.4,
          fov: 42,
          fromPos: new THREE.Vector3(gx + 5.2, gy + 2.2, -117.5),
          toPos: new THREE.Vector3(gx + 4.4, gy + 2.8, -118.8),
          fromLook: new THREE.Vector3(gx, gy + 1.5, -122.0),
          toLook: new THREE.Vector3(-14, 34, -205),
          speaker: 'Sepoy Arjun Singh',
          text: 'Everything is ready for the wedding. Come home soon, Arjun.',
          onUpdate: (totalT) => fadeLighting(totalT),
        },
        {
          duration: 4.6,
          fov: 46,
          fromPos: new THREE.Vector3(gx + 6.5, gy + 3.2, -116.5),
          toPos: new THREE.Vector3(gx + 5.2, gy + 4.6, -118.0),
          fromLook: new THREE.Vector3(-14, 38, -210),
          toLook: new THREE.Vector3(-16, 56, -220),
          speaker: 'Havildar Thapa',
          text: 'Keep it dry, lad. Look up there — Tololing is next.',
          onUpdate: (totalT) => fadeLighting(totalT),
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
    if (this._snow && this._snow.userData.update) this._snow.userData.update(dt, 4.2, 1.4, 0.7);
    if (this._flag && this._flag.userData.wave) this._flag.userData.wave(this.time);
    for (const cv of this._culverts) {
      if (cv.lamp) cv.lamp.scale.setScalar(1.35 + Math.sin(this.time * 4.5 + cv.z) * 0.16);
    }
    for (const cr of this._rlCrates) {
      if (!cr.used) cr.ring.scale.setScalar(1 + Math.sin(this.time * 5.2) * 0.1);
    }

    // More living animations: Joseph waves during rescue, Rao/Imran brace during shells!
    const shellActive = this.artillery && this.artillery.shells.length > 0;
    if (this._joseph) {
      const jPose = this.phase === 'rescue' ? 'wave' : this.driverRescued ? 'radio' : 'idle';
      this._joseph.userData.setPose(jPose, this.time, dt);
    }
    if (this._rao) this._rao.userData.setPose(shellActive ? 'brace' : 'idle', this.time, dt);
    if (this._imran) this._imran.userData.setPose(shellActive ? 'brace' : 'radio', this.time, dt);
    if (this._driver && this._driver.visible && !this.carry.carrying) {
      this._driver.userData.setPose('wounded', this.time, dt);
    }
    if (this._truckFireLight && this._trucks[0].disabled) {
      this._truckFireLight.intensity = 10 + Math.sin(this.time * 17) * 4;
    }

    if (cutscene.active) return;
    if (this.briefingMap && this.briefingMap.update(dt)) return;

    this.artillery.update(dt);

    // Update convoy truck rolling + subtle suspension bounce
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
      const bounce = t.speed > 0 ? Math.sin(this.time * 11 + idx * 1.4) * 0.04 : 0;
      t.mesh.position.set(nx, this._H(nx, t.z) + bounce, t.z);
      t.mesh.rotation.y = Math.atan2(nx2 - nx, -2.0);
      syncTruckColliders(t, this._H);
      if (t.speed > 0 && t.mesh.userData.wheels) {
        t.wheelSpin += t.speed * dt * 1.9;
        for (const w of t.mesh.userData.wheels) w.rotation.x = t.wheelSpin;
      }
    });

    // Smoke cover check hides Arjun from ridge fire & gunship!
    const clouds = ctx.physics.getActiveSmokeClouds ? ctx.physics.getActiveSmokeClouds() : [];
    const inSmoke = clouds.some(
      (sc) => Math.hypot(sc.x - player.position.x, sc.z - player.position.z) < sc.radius + 9.0
    );
    hud.setSmokeConcealed(inSmoke);
    const sh = this.artillery.isPlayerSheltered(player);

    // Update Enemy Gunship Helicopter & smoke-trailing rockets!
    if (this.heli) {
      this.heli.update(dt, { isSheltered: sh.hard, inSmoke });
    }

    // Rolling whistling artillery barrages (STOP completely once both howitzers are neutralized!)
    if (!this.artyCleared && (this.phase === 'escort' || this.phase === 'rescue' || this.phase === 'arty')) {
      this.barrageTimer -= dt;
      this.coverShoutCd = Math.max(0, this.coverShoutCd - dt);
      if (this.barrageTimer <= 0 && player.position.z < 112 && player.position.z > -108) {
        this.barrageTimer = ctx.difficulty === 'standard' ? 10.0 : 7.2;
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
          ctx.audio.play('mortarWhistle');
          hud.queueSubtitle('Havildar Thapa', 'Get down! Inside the culvert NOW — under the concrete roof!', 3.2);
        }
      }
    }

    // Update live Enemy Howitzers (firing flashes, pulsing rings, recoil)
    if (this._howitzers) {
      for (const hz of this._howitzers) {
        if (!hz.alive) continue;
        hz.ring.scale.setScalar(1 + Math.sin(this.time * 4.5) * 0.08);
        if (hz.flashTimer > 0) {
          hz.flashTimer -= dt;
          hz.mesh.userData.flash.material.opacity = Math.max(0, hz.flashTimer * 4.5);
          hz.mesh.userData.barrelPivot.position.z = 0.35 - Math.max(0, hz.flashTimer) * 1.4;
        } else {
          hz.mesh.userData.flash.material.opacity = 0;
          hz.mesh.userData.barrelPivot.position.z = 0.35;
        }
        hz.fireCd -= dt;
        if (!this.artyCleared && hz.fireCd <= 0 && !cutscene.active && player.position.z < 110) {
          hz.fireCd = 5.2 + Math.random() * 2.5;
          hz.flashTimer = 0.22;
          if (Math.abs(player.position.z - hz.pos.z) < 95) ctx.audio.play('explosion');
        }
      }
    }

    let prompt = '';
    // Hold [E] satchel charge directly beside either Howitzer!
    if (this._howitzers && !prompt) {
      for (const hz of this._howitzers) {
        if (!hz.alive) continue;
        if (Math.hypot(player.position.x - hz.pos.x, player.position.z - hz.pos.z) < 4.2) {
          if (input.isDown('KeyE')) {
            hz.chargeProg = Math.min(1, hz.chargeProg + dt / 1.5);
            prompt = `Planting charge on Howitzer… ${Math.round(hz.chargeProg * 100)}% (Hold [E])`;
            if (hz.chargeProg >= 1) this._destroyHowitzer(hz, ctx);
          } else {
            hz.chargeProg = Math.max(0, hz.chargeProg - dt * 0.3);
            prompt = '[E] Hold (1.5s) to blow Howitzer (or blast with RL-1 [4] / Grenade!)';
          }
          break;
        }
      }
    }

    // RL-1 Rocket Launcher pickup / refill crates inside Culvert 3 & 4!
    for (const cr of this._rlCrates) {
      if (Math.hypot(player.position.x - cr.pos.x, player.position.z - cr.pos.z) < 3.2) {
        if (!this.rlPickedUp || !cr.used) {
          prompt = !this.rlPickedUp
            ? '[E] Take RL-1 Rocket Launcher (4 Rockets — Slot 4!)'
            : '[E] Refill +3 Rockets for RL-1 Launcher';
          if (input.consumeJustPressed('KeyE')) {
            cr.used = true;
            cr.ring.visible = false;
            if (!this.rlPickedUp) {
              this.rlPickedUp = true;
              player.unlockWeapon('rl1', 4);
              hud.showToast('RL-1 Rocket Launcher equipped (Slot 4)! Shoot down the Gunship!', 3.8);
            } else {
              const slot = player.weapons.find((s) => s.def.id === 'rl1');
              if (slot) slot.reserve += 3;
              if (player.getActiveWeapon().id === 'rl1') player.reserve += 3;
              hud.showToast('+3 RL-1 Rockets loaded!', 2.4);
            }
            ctx.audio.play('reload');
          }
          break;
        }
      }
    }

    // Optional Hood Map briefing at Staging Post
    if (!prompt && !this.mapChecked && Math.hypot(player.position.x - this._mapPos.x, player.position.z - this._mapPos.z) < 3.4) {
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
            <div><strong>SHELTER:</strong> Dive inside concrete <strong>Culverts (1–4)</strong> on the west wall when shells whistle!</div>
            <div><strong>ANTI-AIR:</strong> An RL-1 Rocket Launcher crate is staged inside <strong>Culvert 3</strong>.</div>
          `,
          onClose: () => {
            player.canShoot = true;
            hud.showToast('Route logged — watch for Culverts 1–4!', 2.4);
          },
        });
      }
    }

    if (this.phase === 'escort') {
      compass.setObjective({ label: 'DRAS CONVOY', x: this._trucks[0].mesh.position.x, z: this._trucks[0].mesh.position.z });
      const distGoal = Math.max(0, Math.round(player.position.z - -118));
      hud.setObjective(
        player.position.z > 20
          ? 'Escort convoy north along NH-1D. Dive into Culverts 1–2 when shells whistle!'
          : 'Lead truck approaching straightaway — clear spotters on the west rock terrace!',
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
    } else if (this.phase === 'rescue') {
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
    } else if (this.phase === 'heli') {
      if (this.heli && this.heli.mesh) {
        compass.setObjective({ label: 'GUNSHIP', x: this.heli.mesh.position.x, z: this.heli.mesh.position.z });
      }
      hud.setObjective(
        this.rlPickedUp
          ? 'Aim RL-1 Rocket Launcher [4] at the Enemy Gunship over the east gorge!'
          : 'Grab the RL-1 Rocket Launcher [E] inside Culvert 3 to shoot down the Gunship!',
        this.heli ? `GUNSHIP: ${Math.max(0, Math.round((this.heli.hp / this.heli.maxHp) * 100))}%` : ''
      );
    } else if (this.phase === 'arty') {
      const aliveHz = this._howitzers ? this._howitzers.filter((h) => h.alive) : [];
      if (aliveHz.length > 0) {
        compass.setObjective({ label: 'HOWITZER', x: aliveHz[0].pos.x, z: aliveHz[0].pos.z });
      }
      hud.setObjective(
        'Neutralize BOTH enemy howitzers above Culvert 4 (RL-1 [4], Grenades, or hold [E] charge)!',
        `HOWITZERS: ${aliveHz.length} / 2`
      );
    } else if (this.phase === 'push') {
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
      rlPickedUp: this.rlPickedUp,
      heliSpawned: this.heliSpawned,
      heliDestroyed: this.heliDestroyed,
      artyRevealed: this.artyRevealed,
      artyCleared: this.artyCleared,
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
    this.rlPickedUp = !!data.rlPickedUp;
    this.heliSpawned = !!data.heliSpawned;
    this.heliDestroyed = !!data.heliDestroyed;
    this.artyRevealed = !!data.artyRevealed;
    this.artyCleared = !!data.artyCleared;
    this._convoyIntegrity = data.convoyIntegrity ?? 100;
    if (Array.isArray(data.truckZs) && this._trucks) {
      this._trucks.forEach((t, i) => {
        t.z = data.truckZs[i] ?? t.z;
        const nx = roadCenterX(t.z);
        t.mesh.position.set(nx, this._H(nx, t.z), t.z);
        syncTruckColliders(t, this._H);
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
      if (this._joseph) this._joseph.position.set(this._aidStationPos.x, this._aidStationPos.y, this._aidStationPos.z);
      const dx = roadCenterX(-18) + 2.4;
      const dz = -18;
      this._startDriverCarry(this._lastCtx, new THREE.Vector3(dx, this._H(dx, dz), dz));
    }
  },

  dispose() {
    if (this._lastCtx?.player) this._lastCtx.player.onRocketFire = null;
    if (this.heli) {
      this.heli.dispose();
      this.heli = null;
    }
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
    this._culverts = [];
    this._rlCrates = [];
    this._howitzers = [];
    this._snow = null;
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
