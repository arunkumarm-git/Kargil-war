/* Upgraded Kargil procedural assets with smooth shading, procedural PBR normal/albedo maps,
   higher-segment silhouettes & soft contact AO blobs (zero flatShading blockiness!).
   Units are metres, +Z is forward. */
import { KargilGraphics } from './kargil-graphics.js';

(function () {
  const T = window.THREE;
  const A = {};
  const mats = {};

  function getMat(c, opts = {}) {
    const key = `${c}_${opts.r ?? 0.85}_${opts.m ?? 0.04}_${opts.kind || 'solid'}`;
    if (mats[key]) return mats[key];
    const params = {
      color: c,
      roughness: opts.r ?? 0.85,
      metalness: opts.m ?? 0.04,
      envMapIntensity: opts.env ?? 0.72,
    };
    if (opts.kind === 'burlap') {
      params.normalMap = KargilGraphics.burlapNormalMap();
      params.normalScale = new T.Vector2(1.15, 1.15);
      params.roughness = 0.96;
    } else if (opts.kind === 'fabric') {
      params.normalMap = KargilGraphics.fabricNormalMap();
      params.normalScale = new T.Vector2(0.8, 0.8);
      params.roughness = 0.92;
    } else if (opts.kind === 'wood') {
      const w = KargilGraphics.woodTextures();
      params.normalMap = w.normalMap;
      params.normalScale = new T.Vector2(0.95, 0.95);
      params.roughness = 0.88;
    } else if (opts.kind === 'steel') {
      const s = KargilGraphics.paintedSteelTextures(c);
      params.color = 0xffffff;
      params.map = s.map;
      params.normalMap = s.normalMap;
      params.normalScale = new T.Vector2(0.65, 0.65);
      params.roughness = opts.r ?? 0.52;
      params.metalness = opts.m ?? 0.42;
      params.envMapIntensity = 1.0;
    } else if (opts.kind === 'rubber') {
      params.roughness = 0.9;
      params.metalness = 0.05;
      params.envMapIntensity = 0.5;
    } else if (opts.kind === 'glass') {
      params.roughness = 0.12;
      params.metalness = 0.85;
      params.envMapIntensity = 1.4;
    }
    const m = new T.MeshStandardMaterial(params);
    m.userData.shared = true;
    mats[key] = m;
    return m;
  }

  function texCamo(base, spots, n, size, repeat) {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = base;
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < n; i++) {
      g.fillStyle = spots[i % spots.length];
      g.beginPath();
      g.ellipse(Math.random() * 512, Math.random() * 512, Math.random() * size * 2 + 2, Math.random() * size + 2, Math.random() * 3, 0, 7);
      g.fill();
    }
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.colorSpace = T.SRGBColorSpace;
    t.userData.shared = true;
    const m = new T.MeshStandardMaterial({
      map: t,
      normalMap: KargilGraphics.fabricNormalMap(),
      normalScale: new T.Vector2(0.75, 0.75),
      roughness: 0.92,
      metalness: 0.02,
    });
    m.userData.shared = true;
    return m;
  }

  function add(p, geo, m, x = 0, y = 0, z = 0) {
    const o = new T.Mesh(geo, typeof m === 'number' ? getMat(m) : m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    p.add(o);
    return o;
  }
  const box = (p, w, h, d, m, x, y, z) => add(p, new T.BoxGeometry(w, h, d), m, x, y, z);
  const cyl = (p, r, h, m, x, y, z, r2 = r, s = 14) => add(p, new T.CylinderGeometry(r, r2, h, s), m, x, y, z);
  const ball = (p, r, m, x, y, z, ws = 14, hs = 10) => add(p, new T.SphereGeometry(r, ws, hs), m, x, y, z);
  const grp = (p, x = 0, y = 0, z = 0) => {
    const g = new T.Group();
    g.position.set(x, y, z);
    if (p) p.add(g);
    return g;
  };

  A.rifle = () => {
    const g = grp();
    const steel = getMat(0x202326, { kind: 'steel', r: 0.36, m: 0.82 });
    const dark = getMat(0x141618, { r: 0.34, m: 0.86 });
    const wood = getMat(0x5a3b22, { kind: 'wood' });
    box(g, 0.068, 0.115, 0.45, steel, 0, 0, 0);
    box(g, 0.056, 0.135, 0.29, wood, 0, -0.025, -0.34);
    cyl(g, 0.017, 0.52, dark, 0, 0.02, 0.46, 0.015, 12).rotation.x = Math.PI / 2;
    box(g, 0.048, 0.21, 0.08, dark, 0, -0.14, 0.08).rotation.x = 0.25;
    box(g, 0.02, 0.055, 0.02, dark, 0, 0.072, 0.64);
    return g;
  };

  A.soldier = (who = 'arjun') => {
    const foe = who === 'enemy';
    const cloth = foe
      ? texCamo('#77705c', ['#5d5848', '#8d8670'], 110, 26, 1)
      : texCamo('#6b7044', ['#4a4f2c', '#8a7a4c', '#343820'], 110, 26, 1);
    const g = grp();
    const skin = who === 'thapa' ? 0xb27c55 : 0xa86f48;
    const boot = getMat(0x25201a, { r: 0.78 });
    add(g, new T.CapsuleGeometry(0.18, 0.34, 6, 14), cloth, 0, 1.24, 0).scale.set(1.25, 1.0, 0.82);
    box(g, 0.49, 0.08, 0.31, getMat(0x39351f, { kind: 'burlap' }), 0, 0.94, 0);
    ball(g, 0.145, skin, 0, 1.68, 0, 14, 12);
    const hat = ball(g, 0.172, getMat(foe ? 0x8d8670 : 0x454d2b, { r: 0.68, m: 0.14 }), 0, 1.73, 0, 16, 12);
    hat.scale.set(1.0, 0.74, 1.04);
    const limb = (x, y, len, r, endCol) => {
      const j = grp(g, x, y, 0);
      add(j, new T.CapsuleGeometry(r, len * 0.68, 5, 12), cloth, 0, -len / 2, 0);
      add(j, new T.CapsuleGeometry(r * 0.95, 0.1, 4, 10), endCol, 0, -len - 0.04, 0.03).rotation.x = Math.PI / 2;
      return j;
    };
    const legL = limb(-0.13, 0.9, 0.76, 0.085, boot);
    const legR = limb(0.13, 0.9, 0.76, 0.085, boot);
    const armL = limb(-0.31, 1.48, 0.54, 0.062, getMat(skin));
    const armR = limb(0.31, 1.48, 0.54, 0.062, getMat(skin));
    const r = A.rifle();
    r.position.set(0.08, 1.14, 0.3);
    r.rotation.y = -0.45;
    g.add(r);
    armL.rotation.x = armR.rotation.x = -0.7;
    armL.rotation.z = 0.35;
    g.add(KargilGraphics.createContactShadow(0.58, 0.78));
    g.userData.walk = (t) => {
      const s = Math.sin(t * 7) * 0.6;
      legL.rotation.x = s;
      legR.rotation.x = -s;
    };
    return g;
  };

  A.binoculars = () => {
    const g = grp();
    const body = getMat(0x22251c, { kind: 'rubber' });
    const lens = getMat(0x284b68, { kind: 'glass' });
    [-0.06, 0.06].forEach((x) => {
      cyl(g, 0.044, 0.17, body, x, 0, 0, 0.056, 16).rotation.x = Math.PI / 2;
      cyl(g, 0.048, 0.014, lens, x, 0, 0.088, 0.048, 16).rotation.x = Math.PI / 2;
    });
    box(g, 0.06, 0.032, 0.07, body);
    return g;
  };

  A.radio = () => {
    const g = grp();
    const steel = getMat(0x3d4228, { kind: 'steel', r: 0.6, m: 0.35 });
    box(g, 0.3, 0.4, 0.16, steel, 0, 0.2, 0);
    cyl(g, 0.008, 0.72, getMat(0x16181a, { r: 0.35, m: 0.85 }), 0.1, 0.71, 0, 0.005, 8);
    [-0.07, 0.03].forEach((x) => (cyl(g, 0.03, 0.03, getMat(0xaaaaaa, { r: 0.28, m: 0.85 }), x, 0.3, 0.09, 0.028, 14).rotation.x = Math.PI / 2));
    return g;
  };

  A.medkit = () => {
    const g = grp();
    box(g, 0.4, 0.28, 0.2, getMat(0x4a4f2c, { kind: 'fabric' }), 0, 0.14, 0);
    const cross = getMat(0xc0262c, { r: 0.62 });
    box(g, 0.16, 0.05, 0.012, cross, 0, 0.14, 0.105);
    box(g, 0.05, 0.16, 0.012, cross, 0, 0.14, 0.105);
    return g;
  };

  A.notebook = () => {
    const g = grp();
    box(g, 0.22, 0.04, 0.3, getMat(0x5a3b22, { kind: 'fabric' }), 0, 0.02, 0);
    box(g, 0.2, 0.025, 0.28, getMat(0xe8dfc4, { r: 0.9 }), 0.012, 0.022, 0);
    return g;
  };

  A.crate = () => {
    const g = grp();
    const wood = getMat(0x5f5539, { kind: 'wood' });
    const strap = getMat(0x282b22, { kind: 'steel', r: 0.48, m: 0.72 });
    box(g, 0.82, 0.46, 0.52, wood, 0, 0.23, 0);
    [-0.29, 0.29].forEach((x) => box(g, 0.065, 0.48, 0.54, strap, x, 0.235, 0));
    box(g, 0.84, 0.05, 0.54, wood, 0, 0.46, 0); // beveled lid rim
    g.add(KargilGraphics.createContactShadow(0.62, 0.68));
    return g;
  };

  // Upgraded Indian Army Shaktiman/Stallion-style convoy truck (beveled cab, headlights, treads, burlap canvas!)
  A.truck = () => {
    const g = grp();
    const green = getMat(0x4b5434, { kind: 'steel', r: 0.68, m: 0.28 });
    const chassis = getMat(0x24261f, { kind: 'steel', r: 0.55, m: 0.52 });
    const canvas = getMat(0x766e49, { kind: 'burlap' });
    const glass = getMat(0x698da0, { kind: 'glass' });
    const tyre = getMat(0x18191a, { kind: 'rubber' });
    const hub = getMat(0x4e5444, { kind: 'steel', r: 0.5, m: 0.45 });
    const lamp = new T.MeshStandardMaterial({ color: 0xffeec2, emissive: 0xffc864, emissiveIntensity: 0.35, roughness: 0.2 });

    // Frame rails + front bumper
    box(g, 2.15, 0.32, 5.15, chassis, 0, 0.85, 0);
    box(g, 2.42, 0.26, 0.22, chassis, 0, 0.78, 2.58);
    // Beveled cab + sloping hood + recessed windshield
    box(g, 2.28, 1.18, 1.38, green, 0, 1.62, 1.56);
    box(g, 1.98, 0.78, 0.92, green, 0, 1.36, 2.32);
    box(g, 2.02, 0.52, 0.06, glass, 0, 1.92, 2.27);
    // Headlights
    [-0.78, 0.78].forEach((hx) => (cyl(g, 0.11, 0.08, lamp, hx, 1.24, 2.79, 0.11, 12).rotation.x = Math.PI / 2));
    // Side mirror struts
    [-1.22, 1.22].forEach((mx) => box(g, 0.14, 0.26, 0.06, chassis, mx, 1.88, 2.05));
    // Cargo bed + ribbed arched canvas tarp
    box(g, 2.34, 0.54, 3.12, green, 0, 1.26, -0.92);
    const tarp = cyl(g, 1.18, 3.06, canvas, 0, 1.72, -0.92, 1.18, 12);
    tarp.rotation.x = Math.PI / 2;
    tarp.scale.set(1.0, 1.0, 0.78);
    // Front wheel arches + 6 heavy hub-detailed tyres
    const wheels = [];
    [-1.18, 1.18].forEach((x) => {
      [1.72, -0.45, -1.85].forEach((z) => {
        const w = grp(g, x, 0.56, z);
        cyl(w, 0.56, 0.42, tyre, 0, 0, 0, 0.56, 20).rotation.z = Math.PI / 2;
        cyl(w, 0.28, 0.45, hub, 0, 0, 0, 0.28, 12).rotation.z = Math.PI / 2;
        box(w, 0.46, 0.44, 0.1, chassis);
        wheels.push(w);
      });
    });
    g.add(KargilGraphics.createContactShadow(2.85, 0.72));
    g.userData.roll = (d) => wheels.forEach((w) => (w.rotation.x += d / 0.56));
    return g;
  };

  // Upgraded Bofors-style split-trail field howitzer
  A.artillery = () => {
    const g = grp();
    const steel = getMat(0x4b5338, { kind: 'steel', r: 0.62, m: 0.38 });
    const dark = getMat(0x212420, { kind: 'steel', r: 0.42, m: 0.68 });
    const tyre = getMat(0x161718, { kind: 'rubber' });
    [-0.86, 0.86].forEach((x) => {
      cyl(g, 0.56, 0.28, tyre, x, 0.56, 0, 0.56, 20).rotation.z = Math.PI / 2;
      cyl(g, 0.26, 0.31, steel, x, 0.56, 0, 0.26, 12).rotation.z = Math.PI / 2;
      box(g, 0.16, 0.16, 2.25, steel, x * 0.65, 0.26, -1.18).rotation.y = x * 0.3;
    });
    box(g, 1.55, 0.82, 0.12, steel, 0, 1.04, 0.34).rotation.x = -0.22;
    const breech = box(g, 0.38, 0.34, 0.72, dark, 0, 1.08, -0.02);
    breech.rotation.x = -0.32;
    const barrel = cyl(g, 0.095, 3.25, dark, 0, 1.38, 1.15, 0.145, 16);
    barrel.rotation.x = 1.24;
    const brake = box(g, 0.34, 0.24, 0.34, dark, 0, 1.88, 2.66);
    brake.rotation.x = -0.32;
    g.add(KargilGraphics.createContactShadow(1.65, 0.7));
    return g;
  };

  // Upgraded textured rock fallback (uses real 2K rock map when available!)
  A.rock = (size = 1) => {
    const g = grp();
    const m = KargilGraphics.boulder(size, KargilGraphics.rockMaterial(16, true));
    m.position.y = size * 0.38;
    g.add(m);
    return g;
  };

  // Smooth burlap-textured sandbag wall (1 InstancedMesh draw call instead of 18-35 meshes!)
  A.sandbagWall = (bags = 6, rows = 3) => {
    const g = grp();
    const total = bags * rows;
    const geo = new T.SphereGeometry(0.32, 12, 8);
    const mat = getMat(0xffffff, { kind: 'burlap' });
    const im = new T.InstancedMesh(geo, mat, total);
    im.castShadow = true;
    im.receiveShadow = true;
    const d = new T.Object3D();
    const cA = new T.Color(0x9a8962);
    const cB = new T.Color(0x887954);
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < bags - (r % 2); i++) {
        d.position.set(
          (i - (bags - 1) / 2) * 0.56 + (r % 2) * 0.28,
          0.14 + r * 0.24,
          Math.sin(i * 3.1 + r * 2.2) * 0.03
        );
        d.rotation.set(0, Math.sin(i * 2.3 + r) * 0.08, 0);
        d.scale.set(1.06, 0.44, 0.66);
        d.updateMatrix();
        im.setMatrixAt(idx, d.matrix);
        im.setColorAt(idx, (i + r) % 2 ? cA : cB);
        idx++;
      }
    }
    im.count = idx;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    g.add(im);
    return g;
  };

  A.bunker = () => {
    const g = grp();
    const f = A.sandbagWall(7, 4);
    f.position.z = 1.2;
    g.add(f);
    [-1.9, 1.9].forEach((x) => {
      const s = A.sandbagWall(5, 5);
      s.rotation.y = Math.PI / 2;
      s.position.x = x;
      g.add(s);
    });
    const slabMat = getMat(0x5a564f, { kind: 'burlap', r: 0.96 });
    box(g, 4.45, 0.26, 3.05, slabMat, 0, 1.4, 0);
    // Timber roof beam braces
    const beamMat = getMat(0x4f3b26, { kind: 'wood' });
    [-1.4, 0, 1.4].forEach((x) => box(g, 0.16, 1.32, 0.16, beamMat, x, 0.66, -1.15));
    // Overhead sandbag/rock ballast
    const topBags = A.sandbagWall(5, 1);
    topBags.position.set(0, 1.52, 0.25);
    g.add(topBags);
    [-1.4, 1.3].forEach((x) => {
      const r = KargilGraphics.boulder(0.45, KargilGraphics.rockMaterial(16, true));
      r.position.set(x, 1.68, -0.35);
      g.add(r);
    });
    g.add(KargilGraphics.createContactShadow(2.85, 0.72));
    return g;
  };

  A.tent = () => {
    const g = grp();
    const fabric = getMat(0x646b42, { kind: 'burlap' });
    const t = cyl(g, 0, 1.55, fabric, 0, 0.77, 0, 1.85, 4);
    t.rotation.y = Math.PI / 4;
    box(g, 0.62, 0.82, 0.06, getMat(0x2d2e20, { kind: 'fabric' }), 0, 0.41, 0.98);
    g.add(KargilGraphics.createContactShadow(2.0, 0.7));
    return g;
  };

  A.rope = (len = 8) => {
    const g = grp();
    const ropeMat = getMat(0xc2a870, { kind: 'burlap' });
    cyl(g, 0.025, len, ropeMat, 0, len / 2, 0, 0.025, 10);
    for (let y = 0.5; y < len; y += 0.6) ball(g, 0.045, getMat(0xa48b58, { kind: 'burlap' }), 0, y, 0, 10, 8);
    return g;
  };

  A.checkpoint = () => {
    const g = grp();
    cyl(g, 0.04, 1.6, getMat(0x2c2f32, { kind: 'steel' }), 0, 0.8, 0, 0.04, 10);
    box(g, 0.5, 0.3, 0.03, getMat(0xffb000, { r: 0.6 }), 0.27, 1.45, 0);
    return g;
  };

  /* Indian flag, 3:2, fabric normal-mapped wave! */
  A.flag = () => {
    const c = document.createElement('canvas');
    c.width = 300;
    c.height = 200;
    const x = c.getContext('2d');
    ['#ff9933', '#ffffff', '#138808'].forEach((col, i) => {
      x.fillStyle = col;
      x.fillRect(0, (i * 200) / 3, 300, 67);
    });
    x.strokeStyle = '#000080';
    x.lineWidth = 3;
    x.beginPath();
    x.arc(150, 100, 29, 0, 7);
    x.stroke();
    x.lineWidth = 1.5;
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      x.beginPath();
      x.moveTo(150, 100);
      x.lineTo(150 + 29 * Math.cos(a), 100 + 29 * Math.sin(a));
      x.stroke();
    }
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.userData.shared = true;
    const g = grp();
    cyl(g, 0.036, 3.25, getMat(0xbcc2c8, { r: 0.28, m: 0.88 }), 0, 1.625, 0, 0.046, 12);
    ball(g, 0.065, getMat(0xd4a448, { r: 0.26, m: 0.9 }), 0, 3.29, 0, 12, 10);
    const geo = new T.PlaneGeometry(1.5, 1, 22, 10);
    add(
      g,
      geo,
      new T.MeshStandardMaterial({
        map: t,
        normalMap: KargilGraphics.fabricNormalMap(),
        normalScale: new T.Vector2(0.55, 0.55),
        roughness: 0.88,
        side: T.DoubleSide,
      }),
      0.79,
      2.7,
      0
    );
    const p = geo.attributes.position;
    g.userData.wave = (s) => {
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) + 0.75;
        p.setZ(i, Math.sin(u * 5 - s * 6) * 0.085 * u + Math.cos(p.getY(i) * 4 + s * 4) * 0.015 * u);
      }
      p.needsUpdate = true;
      geo.computeVertexNormals();
    };
    return g;
  };

  A.terrain = (size = 120, height = 18, snow = false) => {
    const h = (x, z) => {
      const r = Math.max(0, -z / size + 0.5);
      return r * r * height + (Math.sin(x * 0.13) * Math.cos(z * 0.11) * 1.6 + Math.sin(x * 0.37 + z * 0.29) * 0.5) * r;
    };
    const geo = new T.PlaneGeometry(size, size, 96, 96);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, h(p.getX(i), p.getZ(i)));
    geo.computeVertexNormals();
    const m = snow
      ? texCamo('#e8eef2', ['#d3dde6', '#ffffff', '#8c8a88'], 450, 6, 12)
      : texCamo('#8a7a66', ['#736454', '#9d8e78', '#5f574d'], 800, 6, 12);
    const g = grp();
    add(g, geo, m);
    g.userData.heightAt = h;
    return g;
  };

  A.snowfall = (n = 1500, area = 40) => {
    const a = new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? Math.random() * 15 : (Math.random() - 0.5) * area));
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(a, 3));
    const g = grp();
    g.add(new T.Points(geo, new T.PointsMaterial({ map: KargilGraphics.snowflakeTexture(), color: 0xffffff, size: 0.12, transparent: true, depthWrite: false })));
    g.userData.update = (dt) => {
      for (let i = 0; i < n; i++) {
        a[i * 3] += dt * 1.5;
        a[i * 3 + 1] -= dt * 2;
        if (a[i * 3 + 1] < 0) a[i * 3 + 1] = 15;
        if (a[i * 3] > area / 2) a[i * 3] -= area;
      }
      geo.attributes.position.needsUpdate = true;
    };
    return g;
  };

  A.explosion = () => {
    const g = grp();
    const bits = [];
    for (let i = 0; i < 30; i++) {
      const m = new T.Mesh(
        new T.IcosahedronGeometry(0.15 + Math.random() * 0.2, 1),
        new T.MeshBasicMaterial({ color: [0xffb000, 0xd9531e, 0x555048][i % 3], transparent: true })
      );
      g.add(m);
      bits.push({ m, v: new T.Vector3(Math.random() - 0.5, Math.random(), Math.random() - 0.5).multiplyScalar(9) });
    }
    let age = 0;
    g.userData.update = (dt) => {
      age += dt;
      bits.forEach((b) => {
        b.v.y -= 9 * dt;
        b.m.position.addScaledVector(b.v, dt);
        b.m.material.opacity = Math.max(0, 1 - age / 1.2);
      });
      g.userData.done = age > 1.2;
    };
    return g;
  };

  let ac;
  function noise(dur, freq, vol) {
    ac = ac || new AudioContext();
    ac.resume();
    const b = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const s = ac.createBufferSource();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    s.buffer = b;
    f.type = 'lowpass';
    f.frequency.value = freq;
    g.gain.value = vol;
    s.connect(f).connect(g).connect(ac.destination);
    s.start();
  }
  function tone(f1, f2, dur, vol) {
    ac = ac || new AudioContext();
    ac.resume();
    const o = ac.createOscillator();
    const g = ac.createGain();
    const t = ac.currentTime;
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(ac.destination);
    o.start();
    o.stop(t + dur);
  }
  A.sound = {
    shot: () => noise(0.25, 3500, 0.6),
    explosion: () => { noise(1.6, 500, 1); tone(90, 30, 0.8, 0.5); },
    whistle: () => tone(2200, 500, 1.4, 0.2),
    radio: () => { noise(0.3, 2500, 0.2); tone(900, 900, 0.15, 0.1); },
    step: () => noise(0.08, 900, 0.25),
  };
  window.KargilAssets = A;
})();
