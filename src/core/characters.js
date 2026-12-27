/* Articulated procedural characters: tactical soldiers (with crouch, peek, sprint,
   kneel-radio, grenade throw, flinch), local Kargil shepherd, and mountain goats.
   Units: metres, +Z forward. */
import { THREE } from './three-global.js';

const texCache = new Map();

function camoMaterial(key, base, spots, n = 90, size = 26) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < n; i++) {
    g.fillStyle = spots[i % spots.length];
    g.beginPath();
    g.ellipse(
      Math.random() * 256,
      Math.random() * 256,
      Math.random() * size + 2,
      Math.random() * size * 0.5 + 1,
      Math.random() * 3,
      0,
      7
    );
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.92, metalness: 0.04 });
  texCache.set(key, m);
  return m;
}

const solidMatCache = new Map();
function smat(color, roughness = 0.85, metalness = 0.05) {
  const key = `${color}_${roughness}_${metalness}`;
  if (solidMatCache.has(key)) return solidMatCache.get(key);
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
  solidMatCache.set(key, m);
  return m;
}

function addMesh(parent, geo, mat, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, typeof mat === 'number' ? smat(mat) : mat);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
}

function box(p, w, h, d, m, x = 0, y = 0, z = 0) {
  return addMesh(p, new THREE.BoxGeometry(w, h, d), m, x, y, z);
}

function cyl(p, r, h, m, x = 0, y = 0, z = 0, r2 = r, s = 10) {
  return addMesh(p, new THREE.CylinderGeometry(r, r2, h, s), m, x, y, z);
}

function ball(p, r, m, x = 0, y = 0, z = 0) {
  return addMesh(p, new THREE.SphereGeometry(r, 10, 8), m, x, y, z);
}

function grp(p, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (p) p.add(g);
  return g;
}

export function createRifle(weaponId = 'insas') {
  const g = grp();
  const metal = smat(0x202326, 0.36, 0.78);
  const gunDark = smat(0x141618, 0.32, 0.85);
  const wood = smat(0x633c1f, 0.78, 0.06);
  const oliveWood = smat(0x4f5434, 0.82, 0.05);
  const orangeMag = smat(0xd4712a, 0.48, 0.08); // Iconic INSAS translucent amber-orange 5.56 mag!

  let muzzleZ = 0.76;
  let muzzleY = 0.025;

  if (weaponId === 'slr') {
    // L1A1 SLR 7.62 Marksman Rifle: LONG walnut wood stock/foregrip + slim extended barrel + 4x scope!
    box(g, 0.062, 0.105, 0.5, metal, 0, 0, 0.02);
    box(g, 0.055, 0.145, 0.36, wood, 0, -0.025, -0.39); // Long walnut stock
    box(g, 0.068, 0.085, 0.34, wood, 0, -0.005, 0.36); // Long wood handguard
    const barrel = cyl(g, 0.015, 0.74, gunDark, 0, 0.022, 0.62, 0.014, 8);
    barrel.rotation.x = Math.PI / 2;
    box(g, 0.042, 0.16, 0.095, gunDark, 0, -0.11, 0.06); // Straight 7.62 box mag
    // Top optic mount & 4x scope!
    box(g, 0.026, 0.045, 0.18, metal, 0, 0.075, 0.02);
    const scope = cyl(g, 0.028, 0.28, gunDark, 0, 0.115, 0.04, 0.032, 10);
    scope.rotation.x = Math.PI / 2;
    muzzleZ = 1.0;
  } else if (weaponId === 'smg' || weaponId === 'carbine') {
    // 9mm Carbine: compact close-quarters body + perforated barrel shroud + folded wire stock + short straight mag!
    box(g, 0.068, 0.095, 0.28, metal, 0, 0, -0.02);
    box(g, 0.048, 0.04, 0.2, gunDark, 0, 0.01, -0.25); // Compact folded wire stock
    const shroud = cyl(g, 0.028, 0.28, metal, 0, 0.015, 0.24, 0.028, 8);
    shroud.rotation.x = Math.PI / 2;
    const mag = box(g, 0.035, 0.2, 0.052, gunDark, 0, -0.13, 0.05);
    mag.rotation.x = 0.04;
    box(g, 0.02, 0.042, 0.02, gunDark, 0, 0.052, 0.36);
    muzzleZ = 0.42;
    muzzleY = 0.015;
  } else {
    // INSAS 5.56 Assault Rifle: dark steel receiver + olive-tan foregrip + unmistakable orange curved mag!
    box(g, 0.068, 0.115, 0.44, metal, 0, 0, 0);
    box(g, 0.056, 0.13, 0.29, oliveWood, 0, -0.02, -0.35);
    box(g, 0.072, 0.09, 0.24, orangeMag, 0, -0.005, 0.28); // Iconic orange-tan INSAS handguard
    const barrel = cyl(g, 0.017, 0.56, gunDark, 0, 0.022, 0.48, 0.016, 8);
    barrel.rotation.x = Math.PI / 2;
    const mag = box(g, 0.048, 0.23, 0.08, orangeMag, 0, -0.145, 0.08);
    mag.rotation.x = 0.3;
    box(g, 0.024, 0.065, 0.024, gunDark, 0, 0.082, 0.66); // Tall front sight post
    muzzleZ = 0.78;
  }

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, muzzleY, muzzleZ);
  g.add(muzzlePoint);
  g.userData.muzzlePoint = muzzlePoint;
  return g;
}

/* Articulated soldier supporting roles:
   arjun, thapa, rao, joseph, imran, enemy, caller, flanker, gunner */
export function createTacticalSoldier(who = 'arjun', weaponId = 'insas') {
  const isEnemy = who === 'enemy' || who === 'caller' || who === 'flanker' || who === 'gunner';
  const isDriver = who === 'driver';
  const cloth = isEnemy
    ? camoMaterial(
        who === 'flanker' ? 'foe_flank' : 'foe_std',
        who === 'flanker' ? '#665f4d' : '#78705d',
        ['#565041', '#8b836d', '#494538']
      )
    : isDriver
    ? camoMaterial('ind_drv', '#6e6a4a', ['#575439', '#7d7857', '#44422c'])
    : camoMaterial('ind_std', '#636c42', ['#444d2a', '#85774b', '#2f351e']);
  const rigColor = isEnemy ? 0x4b4639 : isDriver ? 0x564d36 : 0x444729;
  const skin = who === 'thapa' ? 0xb47e56 : 0xa86f48;
  const boot = 0x221c17;
  const helmetCol =
    who === 'caller' ? 0x6b6048 : who === 'flanker' ? 0x4b473a : isEnemy ? 0x867e67 : isDriver ? 0x4d4b32 : 0x434a2a;

  const root = grp();
  const hip = grp(root, 0, 0.9, 0);

  // Legs with hip + knee pivots
  const buildLeg = (side) => {
    const thighPivot = grp(hip, side * 0.13, 0, 0);
    box(thighPivot, 0.175, 0.39, 0.185, cloth, 0, -0.195, 0);
    const knee = grp(thighPivot, 0, -0.39, 0);
    box(knee, 0.155, 0.37, 0.165, cloth, 0, -0.185, 0);
    box(knee, 0.175, 0.13, 0.25, boot, 0, -0.41, 0.045);
    return { thigh: thighPivot, knee };
  };
  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  // Torso (waist pivot so crouching/peeking/hunching tilts cleanly)
  const torso = grp(hip, 0, 0.02, 0);
  box(torso, 0.46, 0.56, 0.27, cloth, 0, 0.3, 0);
  box(torso, 0.48, 0.09, 0.29, 0x35311e, 0, 0.04, 0); // Belt
  box(torso, 0.42, 0.34, 0.3, rigColor, 0, 0.31, 0.01); // Tactical vest/webbing
  // Magazine pouches, shoulder straps & winter collar/scarf for crisp high-altitude silhouette
  const pouchCol = isEnemy ? 0x3b362b : 0x373c22;
  [-0.12, 0, 0.12].forEach((px) => box(torso, 0.09, 0.14, 0.07, pouchCol, px, 0.22, 0.175));
  [-0.14, 0.14].forEach((sx) => box(torso, 0.065, 0.32, 0.05, pouchCol, sx, 0.42, 0.155));
  cyl(torso, 0.165, 0.11, isEnemy ? 0x3f3930 : 0x4b422d, 0, 0.59, 0, 0.155, 8); // Neck scarf / gaiter

  if (who === 'gunner') {
    box(torso, 0.56, 0.14, 0.3, 0x5c5540, 0, 0.53, 0); // Heavy shoulder pauldrons
    box(torso, 0.36, 0.1, 0.06, 0x9b8244, 0, 0.3, 0.17); // Ammo bandolier
  }

  // Backpack & role markers
  const pack = box(torso, 0.36, 0.42, 0.18, isEnemy ? 0x565041 : 0x50532c, 0, 0.34, -0.22);
  let radioBeacon = null;
  if (who === 'imran' || who === 'caller') {
    box(torso, 0.24, 0.3, 0.12, smat(0x232629, 0.45, 0.65), 0, 0.38, -0.35);
    cyl(torso, 0.008, 0.85, smat(0x111111, 0.4, 0.8), 0.1, 0.9, -0.35);
    if (who === 'caller') {
      radioBeacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xffa833 })
      );
      radioBeacon.position.set(0.1, 1.33, -0.35);
      torso.add(radioBeacon);
    }
  }
  if (who === 'joseph') {
    box(torso, 0.14, 0.04, 0.02, 0xc0262c, 0, 0.36, -0.32);
    box(torso, 0.04, 0.14, 0.02, 0xc0262c, 0, 0.36, -0.32);
  }

  // Head + removable helmet (pops off on headshot!)
  const head = grp(torso, 0, 0.61, 0);
  ball(head, 0.145, skin, 0, 0.14, 0);
  const helmet = ball(head, 0.175, helmetCol, 0, 0.2, 0);
  helmet.scale.y = 0.72;
  // Tactical helmet goggle band + dark tinted ski/dust goggles rim
  box(head, 0.32, 0.055, 0.04, 0x1e2022, 0, 0.21, 0.145);
  box(head, 0.13, 0.048, 0.03, smat(0x283640, 0.25, 0.65), -0.07, 0.21, 0.165);
  box(head, 0.13, 0.048, 0.03, smat(0x283640, 0.25, 0.65), 0.07, 0.21, 0.165);
  if (who === 'rao' || who === 'driver') box(head, 0.28, 0.03, 0.13, 0x31361e, 0, 0.18, 0.16);
  if (who === 'thapa') box(head, 0.14, 0.028, 0.03, 0x2a2019, 0, 0.095, 0.138);
  if (who === 'flanker') box(head, 0.26, 0.06, 0.26, 0x352e27, 0, 0.11, 0);

  // Arms
  const buildArm = (side) => {
    const sh = grp(torso, side * 0.3, 0.52, 0);
    box(sh, 0.125, 0.48, 0.125, cloth, 0, -0.24, 0);
    box(sh, 0.11, 0.11, 0.11, skin, 0, -0.52, 0);
    return sh;
  };
  const armL = buildArm(-1);
  const armR = buildArm(1);

  // Rifle anchored to torso right hand space (hidden for unarmed convoy driver)
  let rifle = createRifle(weaponId);
  rifle.position.set(0.11, 0.31, 0.31);
  rifle.rotation.y = -0.06;
  if (isDriver) rifle.visible = false;
  torso.add(rifle);

  // Shoulder-fired RL-1 rocket launcher tube (large, unmistakable, bright warhead cone + optic!)
  const launcher = grp(torso, 0.24, 0.56, 0.18);
  cyl(launcher, 0.072, 1.38, smat(0x47523a, 0.62, 0.32), 0, 0, 0.05, 0.072, 10).rotation.x = Math.PI / 2;
  cyl(launcher, 0.088, 0.22, smat(0x1f221f, 0.5, 0.65), 0, 0, 0.64, 0.072, 10).rotation.x = Math.PI / 2; // front collar
  // Iconic protruding anti-armor warhead cone in matte rust-orange so it pops clearly on shoulder!
  cyl(launcher, 0.082, 0.28, smat(0xc95a2a, 0.48, 0.22), 0, 0, 0.86, 0.022, 10).rotation.x = Math.PI / 2;
  cyl(launcher, 0.092, 0.18, smat(0x1d201d, 0.5, 0.6), 0, 0, -0.66, 0.074, 10).rotation.x = Math.PI / 2; // rear venturi flare
  box(launcher, 0.055, 0.16, 0.09, 0x1a1c1a, 0, -0.11, 0.18); // pistol grip
  box(launcher, 0.06, 0.11, 0.22, 0x222628, -0.09, 0.08, 0.2); // side optical sight
  const launcherMuzzle = new THREE.Object3D();
  launcherMuzzle.position.set(0, 0, 1.0);
  launcher.add(launcherMuzzle);
  launcher.visible = false;
  const muzzlePoint = rifle.userData.muzzlePoint;

  // Handset prop for radio callers
  let handset = null;
  if (who === 'caller' || who === 'imran') {
    handset = box(armL, 0.06, 0.16, 0.04, 0x1d1f21, 0, -0.52, 0.06);
    handset.visible = false;
  }

  root.userData.parts = { hip, torso, head, helmet, armL, armR, legL, legR, rifle, launcher, launcherMuzzle, pack, radioBeacon, handset };
  root.userData.muzzlePoint = muzzlePoint;
  root.userData.helmetColor = helmetCol;
  root.userData.isEnemy = isEnemy;
  root.userData.role = who;

  // Allows model-loader to replace the visual gun with real Quaternius FBX rifle while keeping muzzlePoint!
  root.userData.attachWeaponVisual = (meshObj) => {
    if (!meshObj) return;
    torso.remove(rifle);
    const holder = new THREE.Group();
    holder.position.set(0.11, 0.34, 0.33);
    holder.rotation.y = -0.05;
    holder.add(meshObj);
    // Re-attach muzzle anchor at tip of new barrel
    const box3 = new THREE.Box3().setFromObject(meshObj);
    muzzlePoint.position.set(0, 0.03, Math.max(0.45, box3.max.z));
    holder.add(muzzlePoint);
    torso.add(holder);
    rifle = holder;
    root.userData.parts.rifle = holder;
  };

  let currentCrouch = 0;
  let currentLean = 0;
  let flinchVal = 0;

  root.userData.triggerFlinch = (amt = 1) => {
    flinchVal = Math.min(1.2, flinchVal + amt);
  };

  root.userData.setPose = (pose = 'idle', t = 0, dt = 0.016) => {
    flinchVal = Math.max(0, flinchVal - dt * 6);
    const lerpRate = Math.min(1, dt * 11);

    const isCrouch = pose === 'crouch' || pose === 'crouchAim' || pose === 'radio' || pose === 'reload';
    const isProne = pose === 'prone' || pose === 'proneCrawl';
    const isWounded = pose === 'wounded';
    const targetCrouch = isWounded ? 0.56 : isProne ? 0.62 : isCrouch ? (pose === 'radio' ? 0.34 : 0.27) : 0;
    const targetLean = pose === 'peekLeft' ? 0.22 : pose === 'peekRight' ? -0.22 : 0;

    currentCrouch += (targetCrouch - currentCrouch) * lerpRate;
    currentLean += (targetLean - currentLean) * lerpRate;

    hip.position.y = 0.9 - currentCrouch;
    hip.rotation.z = isWounded ? -0.22 : currentLean;
    hip.rotation.x = isProne ? 1.42 : isWounded ? -0.35 : 0;

    let torsoPitch = -flinchVal * 0.28;
    let legSwing = 0;
    let kneeBendL = 0;
    let kneeBendR = 0;
    let armLPitch = -0.82;
    let armRPitch = -0.82;
    let armLRoll = 0.42;
    let armRRoll = -0.06;

    if (isWounded) {
      torsoPitch = 0.22 + Math.sin(t * 3.0) * 0.05;
      legL.thigh.rotation.x = -1.35;
      legR.thigh.rotation.x = -1.15;
      kneeBendL = 0.45;
      kneeBendR = 0.95;
      armLPitch = -0.85;
      armLRoll = 0.55; // Clutching chest/wound
      armRPitch = -0.25;
      armRRoll = -0.45;
    } else if (isProne) {
      const crawl = pose === 'proneCrawl' ? Math.sin(t * 6.0) : 0;
      legSwing = crawl * 0.28;
      kneeBendL = 0.15 + Math.max(0, crawl) * 0.35;
      kneeBendR = 0.15 + Math.max(0, -crawl) * 0.35;
      torsoPitch = -0.18;
      armLPitch = -1.6 + crawl * 0.35;
      armRPitch = -1.55 - crawl * 0.35;
      rifle.position.set(0.11, 0.42, 0.28);
    } else if (pose === 'walk') {
      legSwing = Math.sin(t * 7.2) * 0.48;
      kneeBendL = Math.max(0, -Math.sin(t * 7.2)) * 0.52;
      kneeBendR = Math.max(0, Math.sin(t * 7.2)) * 0.52;
      torsoPitch += 0.08;
      hip.position.y += Math.abs(Math.sin(t * 7.2)) * 0.035;
    } else if (pose === 'sprint') {
      legSwing = Math.sin(t * 12.2) * 0.85;
      kneeBendL = Math.max(0, -Math.sin(t * 12.2)) * 0.95;
      kneeBendR = Math.max(0, Math.sin(t * 12.2)) * 0.95;
      torsoPitch += 0.32;
      hip.position.y += Math.abs(Math.sin(t * 12.2)) * 0.06;
      armLPitch = -0.45 + Math.sin(t * 12.2) * 0.35;
      armRPitch = -0.58 - Math.sin(t * 12.2) * 0.3;
    } else if (pose === 'crouch' || pose === 'crouchAim') {
      torsoPitch += pose === 'crouchAim' ? 0.16 : 0.28;
      legL.thigh.rotation.x = -0.85;
      legR.thigh.rotation.x = -0.7;
      kneeBendL = 1.05;
      kneeBendR = 0.95;
      if (pose === 'crouchAim') {
        armLPitch = -1.25;
        armRPitch = -1.25;
      }
    } else if (pose === 'aim' || pose === 'peekLeft' || pose === 'peekRight') {
      torsoPitch += 0.06;
      armLPitch = -1.28;
      armRPitch = -1.28;
      rifle.position.set(0.11, 0.37, 0.35);
    } else if (pose === 'reload') {
      torsoPitch += 0.24;
      armLPitch = -0.9 + Math.sin(t * 9) * 0.22;
      armRPitch = -0.65;
      legL.thigh.rotation.x = -0.75;
      legR.thigh.rotation.x = -0.5;
      kneeBendL = 0.95;
      kneeBendR = 0.85;
    } else if (pose === 'radio') {
      torsoPitch += 0.26;
      legL.thigh.rotation.x = -1.1;
      legR.thigh.rotation.x = -0.35;
      kneeBendL = 1.3;
      kneeBendR = 1.1;
      armLPitch = -1.65;
      armLRoll = 0.15;
      armRPitch = -0.45;
    } else if (pose === 'throw') {
      torsoPitch -= 0.12;
      armRPitch = -2.2 + Math.sin(t * 14) * 0.4;
      armLPitch = -0.9;
    } else if (pose === 'pointUp') {
      armRPitch = -1.95;
      armRRoll = -0.25;
      armLPitch = -0.3;
      torsoPitch += -0.05;
    } else if (pose === 'shoulderLauncher') {
      // Bracing RL-1 rocket launcher over right shoulder!
      torsoPitch += 0.06;
      armRPitch = -1.52;
      armRRoll = -0.18;
      armLPitch = -1.35;
      armLRoll = 0.45;
      head.rotation.y = -0.08;
    } else if (pose === 'brace') {
      // Ducking/shielding helmet from incoming artillery whistle!
      hip.position.y -= 0.24;
      torsoPitch = 0.58 + Math.sin(t * 9) * 0.04;
      armLPitch = -2.25;
      armRPitch = -2.25;
      legL.thigh.rotation.x = -0.65;
      legR.thigh.rotation.x = -0.5;
      kneeBendL = 0.85;
      kneeBendR = 0.72;
    } else if (pose === 'wave') {
      // Beckoning wave (Naik Joseph calling Arjun into Culvert 3!)
      armRPitch = -2.35;
      armRRoll = -0.35 + Math.sin(t * 8.5) * 0.42;
      armLPitch = -0.35;
      torsoPitch = 0.04;
    } else {
      // Idle breath sway + natural head look-around scan
      torsoPitch += Math.sin(t * 2.1) * 0.025;
      head.rotation.y = Math.sin(t * 0.72) * 0.22;
      rifle.position.set(0.11, 0.31, 0.31);
    }

    if (launcher) {
      const showLauncher = pose === 'shoulderLauncher';
      launcher.visible = showLauncher;
      if (!isDriver) rifle.visible = !showLauncher;
    }

    if (!isWounded && !isProne && pose !== 'crouch' && pose !== 'crouchAim' && pose !== 'radio' && pose !== 'reload') {
      legL.thigh.rotation.x = legSwing;
      legR.thigh.rotation.x = -legSwing;
    } else if (isProne) {
      legL.thigh.rotation.x = legSwing;
      legR.thigh.rotation.x = -legSwing;
    }
    legL.knee.rotation.x = kneeBendL;
    legR.knee.rotation.x = kneeBendR;
    torso.rotation.x = torsoPitch;
    armL.rotation.x = armLPitch;
    armL.rotation.z = armLRoll;
    armR.rotation.x = armRPitch;
    armR.rotation.z = armRRoll;

    if (handset) handset.visible = pose === 'radio';
    if (radioBeacon) {
      const pulse = pose === 'radio' ? 0.5 + 0.5 * Math.sin(t * 16) : 0.25;
      radioBeacon.material.color.setHex(pose === 'radio' ? (pulse > 0.5 ? 0xff4422 : 0xffcc44) : 0xffa833);
      radioBeacon.scale.setScalar(pose === 'radio' ? 1.15 + pulse * 0.65 : 0.8);
    }
  };

  // Backwards compatibility with older walk() calls
  root.userData.walk = (s) => {
    root.userData.setPose(Math.abs(s) > 0.001 ? 'walk' : 'idle', s, 0.03);
  };

  return root;
}

/* Local Kargil shepherd for Chapter 1 opening scene. */
export function createShepherd() {
  const g = grp();
  const phiran = smat(0x7c6852, 0.96, 0.02); // Warm wool cloak
  const shawl = smat(0xa89274, 0.95, 0.02);
  const turban = smat(0xddd2be, 0.92, 0.02);
  const skin = 0x9c6b49;

  // Lower robe / legs
  cyl(g, 0.2, 0.85, phiran, 0, 0.43, 0, 0.28, 10);
  const torso = grp(g, 0, 0.85, 0);
  box(torso, 0.46, 0.56, 0.3, phiran, 0, 0.28, 0);
  box(torso, 0.52, 0.16, 0.34, shawl, 0, 0.48, 0); // Wrapped shawl over shoulders

  const head = grp(torso, 0, 0.6, 0);
  ball(head, 0.145, skin, 0, 0.14, 0);
  box(head, 0.16, 0.08, 0.08, 0xd9d4cc, 0, 0.05, 0.11); // Grey beard
  const cap = cyl(head, 0.175, 0.12, turban, 0, 0.24, 0, 0.165, 10);
  cap.rotation.x = -0.08;

  const armL = grp(torso, -0.28, 0.48, 0);
  box(armL, 0.12, 0.48, 0.12, phiran, 0, -0.22, 0);
  // Walking staff in left hand
  cyl(armL, 0.022, 1.55, smat(0x523926, 0.9), -0.04, -0.08, 0.18, 0.018, 6);

  const armR = grp(torso, 0.28, 0.48, 0);
  box(armR, 0.12, 0.48, 0.12, phiran, 0, -0.22, 0);

  g.userData.setPose = (pose = 'idle', t = 0) => {
    if (pose === 'point') {
      armR.rotation.x = -1.75 + Math.sin(t * 4) * 0.12;
      armR.rotation.z = -0.25;
      torso.rotation.x = 0.08 + Math.sin(t * 3) * 0.04;
    } else if (pose === 'warn') {
      armR.rotation.x = -1.35 + Math.sin(t * 6) * 0.25;
      armL.rotation.x = -0.35;
      torso.rotation.x = 0.12;
    } else {
      armR.rotation.x = -0.15;
      armR.rotation.z = 0;
      armL.rotation.x = -0.1;
      torso.rotation.x = Math.sin(t * 1.8) * 0.03;
    }
  };
  return g;
}

/* Mountain goat for the shepherd's herd in Chapter 1. */
export function createMountainGoat(colorHex = 0xd9d2c5) {
  const g = grp();
  const coat = smat(colorHex, 0.95, 0.02);
  const dark = smat(0x3a322b, 0.88, 0.05);

  const body = box(g, 0.34, 0.32, 0.68, coat, 0, 0.48, 0);
  const head = grp(body, 0, 0.16, 0.38);
  box(head, 0.18, 0.18, 0.26, coat, 0, 0.05, 0.08);
  const hornL = cyl(head, 0.015, 0.18, dark, -0.06, 0.19, -0.02, 0.008, 6);
  hornL.rotation.x = -0.55;
  hornL.rotation.z = 0.25;
  const hornR = cyl(head, 0.015, 0.18, dark, 0.06, 0.19, -0.02, 0.008, 6);
  hornR.rotation.x = -0.55;
  hornR.rotation.z = -0.25;

  const legs = [
    [-0.12, 0.28, 0.22],
    [0.12, 0.28, 0.22],
    [-0.12, 0.28, -0.22],
    [0.12, 0.28, -0.22],
  ].map(([x, y, z]) => box(g, 0.075, 0.36, 0.075, dark, x, y - 0.08, z));

  g.userData.update = (t, seed = 0) => {
    head.rotation.x = 0.45 + Math.sin(t * 1.4 + seed) * 0.22;
    body.position.y = 0.48 + Math.sin(t * 2.2 + seed) * 0.012;
    legs[0].rotation.x = Math.sin(t * 0.8 + seed) * 0.04;
  };
  return g;
}

/* Dark woolly Ladakhi yak for Chapter 1 shepherd opening scene. */
export function createYak() {
  const g = grp();
  const wool = smat(0x2d241e, 0.96, 0.02);
  const skirt = smat(0x1f1914, 0.98, 0.02);
  const hornMat = smat(0xcbc0aa, 0.65, 0.1);

  const body = box(g, 0.78, 0.68, 1.48, wool, 0, 0.95, 0);
  box(body, 0.84, 0.34, 1.38, skirt, 0, -0.32, 0); // Long shaggy belly skirt
  box(body, 0.66, 0.24, 0.52, wool, 0, 0.4, 0.28); // Shoulder hump

  const head = grp(body, 0, 0.08, 0.84);
  box(head, 0.42, 0.38, 0.46, wool, 0, 0, 0.12);
  const muzzle = box(head, 0.28, 0.22, 0.2, smat(0x40362e, 0.9), 0, -0.06, 0.36);
  muzzle.rotation.x = 0.2;
  const hL = cyl(head, 0.04, 0.44, hornMat, -0.25, 0.18, 0.04, 0.015, 7);
  hL.rotation.z = 0.95;
  hL.rotation.x = -0.35;
  const hR = cyl(head, 0.04, 0.44, hornMat, 0.25, 0.18, 0.04, 0.015, 7);
  hR.rotation.z = -0.95;
  hR.rotation.x = -0.35;

  const tail = cyl(body, 0.045, 0.52, skirt, 0, -0.1, -0.82, 0.09, 6);
  tail.rotation.x = 0.35;

  [
    [-0.28, 0.36, 0.48],
    [0.28, 0.36, 0.48],
    [-0.28, 0.36, -0.48],
    [0.28, 0.36, -0.48],
  ].forEach(([x, y, z]) => box(g, 0.16, 0.68, 0.16, skirt, x, y, z));

  g.userData.update = (t, seed = 0) => {
    head.rotation.x = 0.25 + Math.sin(t * 0.9 + seed) * 0.14;
    tail.rotation.z = Math.sin(t * 2.1 + seed) * 0.18;
    body.position.y = 0.95 + Math.sin(t * 1.6 + seed) * 0.015;
  };
  return g;
}

/* Stacked Ladakhi stone prayer cairn with wind-whipped cloth flags. */
export function createPrayerCairn() {
  const g = grp();
  const stoneCols = [0x787066, 0x676057, 0x898074];
  let y = 0;
  [0.42, 0.32, 0.24, 0.17, 0.11].forEach((r, i) => {
    const s = cyl(g, r * 0.85, 0.16, stoneCols[i % 3], (i % 2 ? 0.02 : -0.02), y + 0.08, 0, r, 7);
    s.rotation.y = i * 1.1;
    y += 0.14;
  });
  cyl(g, 0.018, 1.35, smat(0x523c28, 0.9), 0, y + 0.55, 0, 0.012, 5);

  const colors = [0x2f6cb0, 0xebe6d9, 0xba382e, 0x3b7a45, 0xe0b53f];
  const flags = colors.map((col, idx) => {
    const f = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.22),
      new THREE.MeshStandardMaterial({ color: col, side: THREE.DoubleSide, roughness: 0.92 })
    );
    f.position.set(0.12 + idx * 0.19, y + 1.05 - idx * 0.05, 0);
    g.add(f);
    return f;
  });
  g.userData.update = (t) => {
    flags.forEach((f, i) => {
      f.rotation.y = 0.25 + Math.sin(t * 5.2 + i * 0.8) * 0.38;
      f.rotation.z = Math.cos(t * 3.8 + i) * 0.12;
    });
  };
  return g;
}

/* Environmental clue props for Chapter 1 ascent (north-only footprints & discarded ration tin). */
export function createClueMarker(kind = 'tracks') {
  const g = grp();
  if (kind === 'tracks') {
    const bootPrintMat = new THREE.MeshBasicMaterial({
      color: 0x3a322c,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Mesh(new THREE.CircleGeometry(0.14, 8), bootPrintMat);
      p.scale.set(0.75, 1.4, 1);
      p.rotation.x = -Math.PI / 2;
      p.position.set((i % 2 ? 0.18 : -0.18), 0.05, -i * 0.55 + 1.2);
      g.add(p);
    }
  } else {
    // Discarded ration tin + coiled climbing stake
    cyl(g, 0.11, 0.12, smat(0x707578, 0.45, 0.7), -0.22, 0.06, 0.1, 0.11, 10);
    cyl(g, 0.09, 0.08, smat(0x885c3a, 0.65, 0.35), 0.18, 0.04, -0.1, 0.09, 8);
    const rope = cyl(g, 0.025, 0.65, smat(0xbda16a, 0.9), 0, 0.03, 0.26, 0.025, 6);
    rope.rotation.z = Math.PI / 2;
  }

  // Subtle glowing amber ground ring so clue is clearly readable
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.65, 0.82, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffc866,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  g.add(ring);
  g.userData.ring = ring;
  return g;
}
