/* cannon-es rigid-body physics synced to exact terrain heightAt(x,z).
   Handles ragdolls, destructible crates, frag grenades, dropped helmets/rifles,
   debris, and brass casings with per-quality-tier pooling caps. */
import * as CANNON from 'cannon-es';
import { THREE } from './three-global.js';
import { disposeObject } from './model-loader.js';
import { createWeapon } from './weapon-models.js';
import { Ragdoll } from './ragdoll.js';
import { KargilGraphics } from '../kargil-graphics.js';

const TIER_LIMITS = {
  low: { ragdolls: 2, debris: 12, casings: 8 },
  medium: { ragdolls: 8, debris: 32, casings: 22 },
  high: { ragdolls: 14, debris: 64, casings: 42 },
};

export class PhysicsSystem {
  constructor(worldGroup, audio) {
    this.worldGroup = worldGroup;
    this.audio = audio;
    this.quality = 'high';
    this.heightAt = () => 0;
    this.obstacles = [];

    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -18.5, 0),
    });
    this.world.allowSleep = true;
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.solver.iterations = 6;

    // Shared pooled geometries/materials (zero mid-combat shader/geometry churn!)
    this._plankGeo = new THREE.BoxGeometry(1, 1, 1);
    this._plankMats = [
      new THREE.MeshStandardMaterial({ color: 0x6f5333, roughness: 0.92 }),
      new THREE.MeshStandardMaterial({ color: 0x563f24, roughness: 0.92 }),
    ];
    this._plankMats.forEach((m) => (m.userData.shared = true));
    this._helmetGeo = new THREE.SphereGeometry(0.175, 10, 8);
    this._helmetGeo.scale(1, 0.7, 1);
    this._helmetMatCache = new Map();
    this._pebbleGeo = new THREE.IcosahedronGeometry(1, 0);
    this._pebbleMat = new THREE.MeshStandardMaterial({ color: 0x7b7166, roughness: 0.95 });
    this._pebbleMat.userData.shared = true;
    this._ragMats = {
      enemy: new THREE.MeshStandardMaterial({ color: 0x726a57, roughness: 0.94 }),
      ally: new THREE.MeshStandardMaterial({ color: 0x5f6840, roughness: 0.94 }),
      skin: new THREE.MeshStandardMaterial({ color: 0xa86f48, roughness: 0.85 }),
    };
    Object.values(this._ragMats).forEach((m) => (m.userData.shared = true));

    // 1-draw-call InstancedMesh brass shell casing pool
    this._maxCasings = TIER_LIMITS.high.casings;
    this._casingGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.045, 5);
    this._casingMat = new THREE.MeshStandardMaterial({ color: 0xd9b355, metalness: 0.85, roughness: 0.28 });
    this._casingMat.userData.shared = true;
    this._casingMesh = new THREE.InstancedMesh(this._casingGeo, this._casingMat, this._maxCasings);
    this._casingMesh.count = 0;
    this._casingMesh.frustumCulled = false;
    this._casingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._casingDummy = new THREE.Object3D();

    this.dynamicItems = []; // { body, mesh, radius, restitution, age, maxAge, bounceSfx }
    this.ragdolls = []; // { bodies, meshes, constraints, age, maxAge }
    this.crates = []; // { id, mesh, x, y, z, ry, hp, alive, maxHp }
    this.grenades = []; // { body, mesh, ring, led, fuse, owner, age, lastBounce, kind:'frag'|'smoke' }
    this.smokeClouds = []; // { pos:Vector3, radius, age, maxAge, sprites:[] }
    this.pickups = []; // { body, mesh, ring, ammo, grenade, smoke, age, maxAge }
    this.casings = []; // lightweight non-cannon visual shells
    this.staticBodies = [];

    this._accum = 0;
    this._onExplosion = null;
    this._scratchNormal = new THREE.Vector3();
  }

  setQuality(tier) {
    this.quality = TIER_LIMITS[tier] ? tier : 'high';
  }

  configure({ heightAt, obstacles = [], onExplosion = null }) {
    this.clear();
    this.heightAt = heightAt || (() => 0);
    this.obstacles = obstacles;
    this._onExplosion = onExplosion;

    // Register major solid obstacles as static cannon bodies for grenades/debris bounce
    for (const o of obstacles) {
      const h = o.h || 1.6;
      const body = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Cylinder(o.r, o.r, h, 8),
        position: new CANNON.Vec3(o.x, (o.y ?? this.heightAt(o.x, o.z)) + h * 0.5, o.z),
      });
      this.world.addBody(body);
      this.staticBodies.push(body);
    }
  }

  _groundNormal(x, z) {
    const e = 0.45;
    const hL = this.heightAt(x - e, z);
    const hR = this.heightAt(x + e, z);
    const hD = this.heightAt(x, z - e);
    const hU = this.heightAt(x, z + e);
    return this._scratchNormal.set(hL - hR, 2 * e, hD - hU).normalize();
  }

  _constrainToTerrain(body, radius, restitution = 0.25, friction = 0.82) {
    const gy = this.heightAt(body.position.x, body.position.z);
    if (body.position.y - radius < gy) {
      body.position.y = gy + radius;
      const n = this._groundNormal(body.position.x, body.position.z);
      const vn = body.velocity.x * n.x + body.velocity.y * n.y + body.velocity.z * n.z;
      if (vn < 0) {
        const bounce = Math.abs(vn) > 1.4 ? restitution : 0;
        body.velocity.x -= (1 + bounce) * vn * n.x;
        body.velocity.y -= (1 + bounce) * vn * n.y;
        body.velocity.z -= (1 + bounce) * vn * n.z;
        body.velocity.x *= friction;
        body.velocity.z *= friction;
        body.angularVelocity.scale(friction * 0.9, body.angularVelocity);
        return Math.abs(vn);
      }
    }
    return 0;
  }

  /* Destructible wooden crate that shatters into tumbling planks! */
  addDestructibleCrate({ id, x, z, ry = 0, hp = 35 }) {
    const gy = this.heightAt(x, z);
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b5234, roughness: 0.9 });
    const strap = new THREE.MeshStandardMaterial({ color: 0x2b2d22, roughness: 0.5, metalness: 0.65 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, 0.68), wood);
    body.position.y = 0.31;
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    [-0.32, 0.32].forEach((ox) => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.64, 0.7), strap);
      s.position.set(ox, 0.31, 0);
      s.castShadow = true;
      g.add(s);
    });
    g.position.set(x, gy, z);
    g.rotation.y = ry;
    this.worldGroup.add(g);

    const crate = { id: id || `crate-${this.crates.length}`, mesh: g, x, y: gy, z, ry, hp, maxHp: hp, alive: true };
    this.crates.push(crate);
    return crate;
  }

  damageCrate(crate, amount, hitPoint = null, dir = null) {
    if (!crate || !crate.alive) return false;
    crate.hp -= amount;
    if (crate.hp <= 0) {
      crate.alive = false;
      crate.mesh.visible = false;
      this.audio.play('crateBreak', { pos: crate.mesh.position });
      const cx = crate.x;
      const cy = crate.y + 0.35;
      const cz = crate.z;
      const planks = this.quality === 'low' ? 4 : 8;
      for (let i = 0; i < planks; i++) {
        const w = 0.22 + Math.random() * 0.45;
        const h = 0.06 + Math.random() * 0.06;
        const d = 0.14 + Math.random() * 0.16;
        const mesh = new THREE.Mesh(this._plankGeo, this._plankMats[i & 1]);
        mesh.scale.set(w, h, d);
        mesh.castShadow = true;
        const ix = (dir ? dir.x * 4 : 0) + (Math.random() - 0.5) * 6;
        const iy = 2.6 + Math.random() * 4.5;
        const iz = (dir ? dir.z * 4 : 0) + (Math.random() - 0.5) * 6;
        this._spawnDebrisBody(
          mesh,
          hitPoint ? hitPoint.x : cx,
          cy + Math.random() * 0.2,
          hitPoint ? hitPoint.z : cz,
          { x: ix, y: iy, z: iz },
          0.12,
          0.32,
          7.5
        );
      }
      return true;
    }
    return false;
  }

  _spawnDebrisBody(mesh, x, y, z, vel, radius = 0.12, restitution = 0.3, maxAge = 8) {
    const cap = TIER_LIMITS[this.quality].debris;
    while (this.dynamicItems.length >= cap) {
      const old = this.dynamicItems.shift();
      this.world.removeBody(old.body);
      this.worldGroup.remove(old.mesh);
      disposeObject(old.mesh);
    }

    mesh.position.set(x, y, z);
    this.worldGroup.add(mesh);

    const body = new CANNON.Body({
      mass: 0.8,
      shape: new CANNON.Sphere(radius),
      position: new CANNON.Vec3(x, y, z),
      velocity: new CANNON.Vec3(vel.x, vel.y, vel.z),
      angularVelocity: new CANNON.Vec3(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14
      ),
      linearDamping: 0.18,
      angularDamping: 0.25,
    });
    this.world.addBody(body);
    this.dynamicItems.push({ body, mesh, radius, restitution, age: 0, maxAge });
  }

  spawnHelmetPop(pos, impulseDir, colorHex = 0x867e67) {
    if (!this._helmetMatCache.has(colorHex)) {
      const hm = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.65, metalness: 0.2 });
      hm.userData.shared = true;
      this._helmetMatCache.set(colorHex, hm);
    }
    const mesh = new THREE.Mesh(this._helmetGeo, this._helmetMatCache.get(colorHex));
    mesh.castShadow = true;
    this._spawnDebrisBody(
      mesh,
      pos.x,
      pos.y + 0.1,
      pos.z,
      {
        x: impulseDir.x * 5 + (Math.random() - 0.5) * 2.5,
        y: 5.5 + Math.random() * 2.2,
        z: impulseDir.z * 5 + (Math.random() - 0.5) * 2.5,
      },
      0.16,
      0.38,
      10
    );
  }

  spawnLoosePebble(x, z, vel = { x: 0, y: 0, z: 1.5 }) {
    const r = 0.08 + Math.random() * 0.12;
    const mesh = new THREE.Mesh(this._pebbleGeo, this._pebbleMat);
    mesh.scale.setScalar(r);
    this._spawnDebrisBody(mesh, x, this.heightAt(x, z) + r + 0.1, z, vel, r, 0.35, 6);
  }

  /* Pooled 1-draw-call InstancedMesh brass shell casing ejected from Arjun's rifle */
  spawnShellCasing(pos, rightDir) {
    const cap = TIER_LIMITS[this.quality].casings;
    if (this.casings.length >= cap) this.casings.shift();
    if (!this._casingMesh.parent) this.worldGroup.add(this._casingMesh);
    this.casings.push({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rxA: 0,
      rzA: 0,
      vx: rightDir.x * (2.6 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.6,
      vy: 2.1 + Math.random() * 0.9,
      vz: rightDir.z * (2.6 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.6,
      rx: (Math.random() - 0.5) * 18,
      rz: (Math.random() - 0.5) * 18,
      age: 0,
      bounced: false,
    });
  }

  /* Ragdoll on death. A rigged soldier falls with his own body; the simple fallback
     figures are replaced by six boxes. */
  spawnRagdoll(pos, yaw, impulseVec, isHeadshot = false, isEnemy = true, soldier = null) {
    const cap = TIER_LIMITS[this.quality].ragdolls;
    while (this.ragdolls.length >= cap) {
      const old = this.ragdolls.shift();
      this._removeRagdoll(old);
    }

    if (soldier?.userData.rig) {
      const velocity = new THREE.Vector3(impulseVec.x, Math.max(0.6, impulseVec.y * 0.7), impulseVec.z).multiplyScalar(0.8);
      this.ragdolls.push({ body: new Ragdoll(soldier, velocity, isHeadshot), parts: [], constraints: [], age: 0, maxAge: 40 });
      return;
    }
    if (soldier) soldier.visible = false;

    const clothMat = isEnemy ? this._ragMats.enemy : this._ragMats.ally;
    const skinMat = this._ragMats.skin;

    const mkPart = (w, h, d, mass, lx, ly, lz, mat) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.castShadow = true;
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      const wx = pos.x + lx * cos + lz * sin;
      const wy = pos.y + ly;
      const wz = pos.z - lx * sin + lz * cos;
      mesh.position.set(wx, wy, wz);
      this.worldGroup.add(mesh);

      const body = new CANNON.Body({
        mass,
        shape: new CANNON.Sphere(Math.max(w, d) * 0.55),
        position: new CANNON.Vec3(wx, wy, wz),
        linearDamping: 0.25,
        angularDamping: 0.35,
      });
      this.world.addBody(body);
      return { body, mesh, radius: Math.max(w, d) * 0.55 };
    };

    const torso = mkPart(0.44, 0.56, 0.26, 28, 0, 1.15, 0, clothMat);
    const head = mkPart(0.26, 0.26, 0.26, 5, 0, 1.62, 0, skinMat);
    const armL = mkPart(0.13, 0.52, 0.13, 4, -0.32, 1.18, 0, clothMat);
    const armR = mkPart(0.13, 0.52, 0.13, 4, 0.32, 1.18, 0, clothMat);
    const legL = mkPart(0.17, 0.72, 0.17, 8, -0.14, 0.52, 0, clothMat);
    const legR = mkPart(0.17, 0.72, 0.17, 8, 0.14, 0.52, 0, clothMat);

    const constraints = [
      new CANNON.DistanceConstraint(torso.body, head.body, 0.48),
      new CANNON.DistanceConstraint(torso.body, armL.body, 0.4),
      new CANNON.DistanceConstraint(torso.body, armR.body, 0.4),
      new CANNON.DistanceConstraint(torso.body, legL.body, 0.68),
      new CANNON.DistanceConstraint(torso.body, legR.body, 0.68),
    ];
    constraints.forEach((c) => this.world.addConstraint(c));

    // Apply dramatic knockback impulse!
    const ix = impulseVec.x;
    const iy = Math.max(1.2, impulseVec.y);
    const iz = impulseVec.z;
    const hitBody = isHeadshot ? head.body : torso.body;
    hitBody.velocity.set(ix * (isHeadshot ? 1.45 : 1.0), iy + 1.5, iz * (isHeadshot ? 1.45 : 1.0));
    torso.body.velocity.x += ix * 0.6;
    torso.body.velocity.z += iz * 0.6;
    torso.body.angularVelocity.set(iz * 1.4, (Math.random() - 0.5) * 4, -ix * 1.4);

    this.ragdolls.push({
      parts: [torso, head, armL, armR, legL, legR],
      constraints,
      age: 0,
      maxAge: 20,
    });
  }

  _removeRagdoll(rag) {
    rag.body?.release();
    for (const c of rag.constraints) this.world.removeConstraint(c);
    for (const p of rag.parts) {
      this.world.removeBody(p.body);
      this.worldGroup.remove(p.mesh);
      disposeObject(p.mesh);
    }
  }

  /* Frag or Smoke grenade with bouncing physics & warning ring */
  spawnGrenade({ origin, velocity, fuse = 2.6, owner = 'player', kind = 'frag' }) {
    const mesh = new THREE.Group();
    const isSmoke = kind === 'smoke';
    const bodyMesh = new THREE.Mesh(
      isSmoke ? new THREE.CylinderGeometry(0.08, 0.08, 0.24, 8) : new THREE.IcosahedronGeometry(0.11, 1),
      new THREE.MeshStandardMaterial({
        color: isSmoke ? 0xcfd6dc : 0x3a4a33,
        roughness: 0.55,
        metalness: 0.55,
      })
    );
    bodyMesh.castShadow = true;
    mesh.add(bodyMesh);

    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 6, 6),
      new THREE.MeshBasicMaterial({ color: isSmoke ? 0x6be0ff : 0xff3b2f })
    );
    led.position.y = 0.14;
    mesh.add(led);
    mesh.position.copy(origin);
    this.worldGroup.add(mesh);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.52, 24),
      new THREE.MeshBasicMaterial({
        color: isSmoke ? 0xd9e8f5 : owner === 'player' ? 0xffb84d : 0xff3b2f,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    this.worldGroup.add(ring);

    const body = new CANNON.Body({
      mass: 0.45,
      shape: new CANNON.Sphere(0.12),
      position: new CANNON.Vec3(origin.x, origin.y, origin.z),
      velocity: new CANNON.Vec3(velocity.x, velocity.y, velocity.z),
      angularVelocity: new CANNON.Vec3(6, 3, -5),
      linearDamping: 0.1,
      angularDamping: 0.15,
    });
    this.world.addBody(body);

    if (owner === 'player') this.audio.play('grenadePin');
    this.grenades.push({ body, mesh, ring, led, fuse, age: 0, owner, kind, lastBounce: 0 });
  }

  deploySmokeCloud(pos, radius = 6.5, maxAge = 11.0) {
    this.audio.play('smokeHiss', { pos });
    const tex = KargilGraphics.softSmokeTexture();
    const sprites = [];
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const dist = Math.random() * radius * 0.65;
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: tex,
          color: 0xe6edf2,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
        })
      );
      sp.position.set(
        pos.x + Math.cos(ang) * dist,
        pos.y + 1.1 + Math.random() * 2.8,
        pos.z + Math.sin(ang) * dist
      );
      sp.scale.setScalar(2.2);
      this.worldGroup.add(sp);
      sprites.push({ sp, baseX: sp.position.x, baseY: sp.position.y, baseZ: sp.position.z, phase: Math.random() * 6 });
    }
    this.smokeClouds.push({ pos: pos.clone(), radius, age: 0, maxAge, sprites });
  }

  getActiveSmokeClouds() {
    return this.smokeClouds.map((s) => ({ x: s.pos.x, y: s.pos.y + 1.5, z: s.pos.z, radius: s.radius }));
  }

  /* Spinning dropped weapon + ammo pouch on enemy death! */
  spawnAmmoDrop(pos, dir = new THREE.Vector3(0, 0, 1), weaponId = 'insas', bonusGrenade = false) {
    const group = new THREE.Group();
    const gun = createWeapon(weaponId);
    gun.rotation.set(0, Math.PI * 0.5, Math.PI * 0.5); // Lying on its side
    gun.position.set(-0.1, 0.0, 0);
    group.add(gun);
    const pouch = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.16, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x9b8248, roughness: 0.85 })
    );
    pouch.position.set(0.14, 0.04, 0.1);
    group.add(pouch);

    const ring = new THREE.Mesh(
      KargilGraphics.markerGeometry(0.48),
      new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(),
        color: bonusGrenade ? 0xffcf5c : 0xe09a4a,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    this.worldGroup.add(ring);
    group.position.set(pos.x, pos.y + 0.9, pos.z);
    this.worldGroup.add(group);

    const body = new CANNON.Body({
      mass: 2.5,
      shape: new CANNON.Sphere(0.18),
      position: new CANNON.Vec3(pos.x, pos.y + 0.9, pos.z),
      velocity: new CANNON.Vec3(
        dir.x * 2.5 + (Math.random() - 0.5) * 2.0,
        3.2 + Math.random() * 1.4,
        dir.z * 2.5 + (Math.random() - 0.5) * 2.0
      ),
      angularVelocity: new CANNON.Vec3(4, 6, -3),
      linearDamping: 0.35,
      angularDamping: 0.4,
    });
    this.world.addBody(body);

    this.pickups.push({
      body,
      mesh: group,
      ring,
      ammo: 18 + Math.floor(Math.random() * 8),
      grenade: bonusGrenade ? 1 : 0,
      smoke: bonusGrenade && Math.random() > 0.45 ? 1 : 0,
      age: 0,
      maxAge: 42,
    });
  }

  updatePickups(player, onCollect) {
    if (!player || player.dead) return;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      const d = Math.hypot(player.position.x - p.body.position.x, player.position.z - p.body.position.z);
      if (d < 2.5) {
        this.audio.play('pickup');
        if (onCollect) onCollect(p);
        this.world.removeBody(p.body);
        this.worldGroup.remove(p.mesh);
        this.worldGroup.remove(p.ring);
        disposeObject(p.mesh);
        disposeObject(p.ring);
        this.pickups.splice(i, 1);
      }
    }
  }

  applyRadialImpulse(center, radius, strength) {
    // Push ragdolls & debris dramatically outward!
    const pushBody = (b) => {
      const dx = b.position.x - center.x;
      const dy = b.position.y - center.y;
      const dz = b.position.z - center.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > radius || d < 0.01) return;
      const f = (1 - d / radius) * strength;
      b.velocity.x += (dx / d) * f;
      b.velocity.y += (dy / d + 0.55) * f;
      b.velocity.z += (dz / d) * f;
    };
    for (const item of this.dynamicItems) pushBody(item.body);
    for (const rag of this.ragdolls) {
      rag.body?.push(center, radius, strength);
      for (const p of rag.parts) pushBody(p.body);
    }
  }

  getActiveGrenadeThreats() {
    return this.grenades.map((g) => ({
      x: g.body.position.x,
      y: g.body.position.y,
      z: g.body.position.z,
      owner: g.owner,
      timeLeft: Math.max(0, g.fuse - g.age),
    }));
  }

  resetCrates() {
    for (const c of this.crates) {
      c.alive = true;
      c.hp = c.maxHp;
      c.mesh.visible = true;
    }
  }

  step(dt) {
    const fixed = 1 / 60;
    this._accum = Math.min(0.05, this._accum + dt);
    let steps = 0;
    while (this._accum >= fixed && steps < 3) {
      this.world.step(fixed);
      this._accum -= fixed;
      steps++;
    }

    // Update debris
    for (let i = this.dynamicItems.length - 1; i >= 0; i--) {
      const item = this.dynamicItems[i];
      item.age += dt;
      if (item.body.sleepState !== CANNON.Body.SLEEPING) {
        this._constrainToTerrain(item.body, item.radius, item.restitution, 0.8);
        item.mesh.position.set(item.body.position.x, item.body.position.y, item.body.position.z);
        item.mesh.quaternion.set(
          item.body.quaternion.x,
          item.body.quaternion.y,
          item.body.quaternion.z,
          item.body.quaternion.w
        );
      }
      if (item.age >= item.maxAge) {
        this.world.removeBody(item.body);
        this.worldGroup.remove(item.mesh);
        disposeObject(item.mesh);
        this.dynamicItems.splice(i, 1);
      }
    }

    // Update ragdolls (skip transform sync when all 6 parts sleep!)
    for (let i = this.ragdolls.length - 1; i >= 0; i--) {
      const rag = this.ragdolls[i];
      rag.age += dt;
      rag.body?.update(dt, this.heightAt);
      for (const p of rag.parts) {
        if (p.body.sleepState === CANNON.Body.SLEEPING) continue;
        this._constrainToTerrain(p.body, p.radius, 0.14, 0.78);
        p.mesh.position.set(p.body.position.x, p.body.position.y, p.body.position.z);
        p.mesh.quaternion.set(
          p.body.quaternion.x,
          p.body.quaternion.y,
          p.body.quaternion.z,
          p.body.quaternion.w
        );
      }
      if (rag.age >= rag.maxAge) {
        this._removeRagdoll(rag);
        this.ragdolls.splice(i, 1);
      }
    }

    // Update frag grenades
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.age += dt;
      const impact = this._constrainToTerrain(g.body, 0.12, 0.42, 0.76);
      if (impact > 1.8 && g.age - g.lastBounce > 0.15) {
        g.lastBounce = g.age;
        this.audio.play('grenadeBounce', { pos: g.body.position });
      }
      g.mesh.position.set(g.body.position.x, g.body.position.y, g.body.position.z);
      g.mesh.quaternion.set(
        g.body.quaternion.x,
        g.body.quaternion.y,
        g.body.quaternion.z,
        g.body.quaternion.w
      );
      const gy = this.heightAt(g.body.position.x, g.body.position.z);
      g.ring.position.set(g.body.position.x, gy + 0.12, g.body.position.z);
      const pulse = 1 + Math.sin(g.age * 20) * 0.18;
      g.ring.scale.set(pulse, pulse, 1);
      g.led.visible = Math.sin(g.age * 24) > 0;

      if (g.age >= g.fuse) {
        const pos = new THREE.Vector3(g.body.position.x, g.body.position.y, g.body.position.z);
        const kind = g.kind;
        const owner = g.owner;
        this.world.removeBody(g.body);
        this.worldGroup.remove(g.mesh);
        this.worldGroup.remove(g.ring);
        disposeObject(g.mesh);
        disposeObject(g.ring);
        this.grenades.splice(i, 1);
        if (kind === 'smoke') {
          this.deploySmokeCloud(pos, 6.5, 11.0);
        } else {
          this.audio.play('grenadeBoom', { pos });
          this.applyRadialImpulse(pos, 9.5, 13.5);
          if (this._onExplosion) this._onExplosion(pos, 8.0, 120, owner);
        }
      }
    }

    // Update smoke clouds (billowing opaque LOS screen drifting gently with wind!)
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      const sc = this.smokeClouds[i];
      sc.age += dt;
      const fadeIn = Math.min(1, sc.age / 1.4);
      const fadeOut = sc.age > sc.maxAge - 2.6 ? Math.max(0, (sc.maxAge - sc.age) / 2.6) : 1;
      const alpha = fadeIn * fadeOut;
      for (const s of sc.sprites) {
        s.sp.position.x = s.baseX + Math.sin(sc.age * 0.7 + s.phase) * 1.1 + sc.age * 0.25;
        s.sp.position.y = s.baseY + Math.sin(sc.age * 0.9 + s.phase) * 0.45 + sc.age * 0.08;
        s.sp.scale.setScalar(2.6 + fadeIn * 4.4);
        s.sp.material.opacity = alpha * 0.84;
      }
      if (sc.age >= sc.maxAge) {
        for (const s of sc.sprites) {
          this.worldGroup.remove(s.sp);
          s.sp.material.dispose();
        }
        this.smokeClouds.splice(i, 1);
      }
    }

    // Update weapon / ammo pickups
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.age += dt;
      this._constrainToTerrain(p.body, 0.18, 0.28, 0.72);
      p.mesh.position.set(p.body.position.x, p.body.position.y, p.body.position.z);
      p.mesh.quaternion.set(
        p.body.quaternion.x,
        p.body.quaternion.y,
        p.body.quaternion.z,
        p.body.quaternion.w
      );
      const gy = this.heightAt(p.body.position.x, p.body.position.z);
      p.ring.position.set(p.body.position.x, gy + 0.12, p.body.position.z);
      p.ring.scale.setScalar(1 + Math.sin(p.age * 4) * 0.14);
      if (p.age >= p.maxAge) {
        this.world.removeBody(p.body);
        this.worldGroup.remove(p.mesh);
        this.worldGroup.remove(p.ring);
        disposeObject(p.mesh);
        disposeObject(p.ring);
        this.pickups.splice(i, 1);
      }
    }

    // Update pooled brass shell casings (1 InstancedMesh draw call!)
    const cd = this._casingDummy;
    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i];
      c.age += dt;
      c.vy -= 14 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rxA += c.rx * dt;
      c.rzA += c.rz * dt;
      const gy = this.heightAt(c.x, c.z) + 0.025;
      if (c.y < gy) {
        c.y = gy;
        c.vy = Math.abs(c.vy) * 0.35;
        c.vx *= 0.5;
        c.vz *= 0.5;
        if (!c.bounced) {
          c.bounced = true;
          this.audio.play('shell', { pos: c });
        }
      }
      if (c.age > 3.5) {
        this.casings.splice(i, 1);
      }
    }
    if (this.casings.length > 0 && !this._casingMesh.parent) this.worldGroup.add(this._casingMesh);
    this._casingMesh.count = this.casings.length;
    for (let i = 0; i < this.casings.length; i++) {
      const c = this.casings[i];
      cd.position.set(c.x, c.y, c.z);
      cd.rotation.set(c.rxA, 0, c.rzA);
      cd.scale.set(1, 1, 1);
      cd.updateMatrix();
      this._casingMesh.setMatrixAt(i, cd.matrix);
    }
    if (this.casings.length > 0) this._casingMesh.instanceMatrix.needsUpdate = true;
  }

  clearDynamic() {
    for (const item of this.dynamicItems) {
      this.world.removeBody(item.body);
      this.worldGroup.remove(item.mesh);
      disposeObject(item.mesh);
    }
    this.dynamicItems = [];
    for (const rag of this.ragdolls) this._removeRagdoll(rag);
    this.ragdolls = [];
    for (const g of this.grenades) {
      this.world.removeBody(g.body);
      this.worldGroup.remove(g.mesh);
      this.worldGroup.remove(g.ring);
      disposeObject(g.mesh);
      disposeObject(g.ring);
    }
    this.grenades = [];
    for (const sc of this.smokeClouds) {
      for (const s of sc.sprites) {
        this.worldGroup.remove(s.sp);
        s.sp.material.dispose();
      }
    }
    this.smokeClouds = [];
    for (const p of this.pickups) {
      this.world.removeBody(p.body);
      this.worldGroup.remove(p.mesh);
      this.worldGroup.remove(p.ring);
      disposeObject(p.mesh);
      disposeObject(p.ring);
    }
    this.pickups = [];
    this.casings = [];
    this._casingMesh.count = 0;
    if (this._casingMesh.parent) this._casingMesh.parent.remove(this._casingMesh);
  }

  clear() {
    this.clearDynamic();
    for (const b of this.staticBodies) this.world.removeBody(b);
    this.staticBodies = [];
    for (const cr of this.crates) {
      this.worldGroup.remove(cr.mesh);
      disposeObject(cr.mesh);
    }
    this.crates = [];
  }
}
