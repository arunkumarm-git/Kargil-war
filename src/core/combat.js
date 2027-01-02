/* COD-style Tactical Squad AI + Physics Ragdolls + Ballistics Combat System.
   Supports:
   - Men on watch (features/stealth.js): they look about, go and see what they noticed, then return
   - Cover node graph (low crouch cover vs high peek cover, capacity-limited)
   - States: patrol, guard, search, goBack, seekCover, inCover (crouched!), peek (burst fire),
             flank, evadeGrenade, callingBackup (kneeling radio + 8s flare!), dead (ragdoll!)
   - Roles: rifleman, flanker, caller (radio operator), gunner
   - Shared squad blackboard (lastKnownPlayerPos, grenade threats, reinforcement waves)
   - 2D screen-space AI callout barks & cancelable reinforcement countdown rings */
import { THREE } from './three-global.js';
import { createSoldier, disposeObject } from './model-loader.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { turnTo } from './nav.js';
import { hitCover } from './hitbox.js';
import { writer } from './dom.js';

const EYE_HEIGHT = 1.45;
const CALM = new Set(['guard', 'patrol', 'search', 'goBack']); // Not fighting
const CLOSE = 15; // Metres at which he shoots at once instead of running for cover
const LEASH = 12; // How far a man on watch strays from his post

const ENEMY_SHOT = { gunner: 'shotSlr', flanker: 'shotSmg' };

/* Light given off: red, green, blue */
const GLINT = [9, 9, 8.4];
const EMBER = [9, 3.2, 0.7];
const FLARE = [22, 3.6, 1.7];

export class CombatSystem {
  constructor(worldGroup, audio, physics, ballistics) {
    this.worldGroup = worldGroup;
    this.audio = audio;
    this.physics = physics;
    this.ballistics = ballistics;
    this.particles = ballistics.particles;
    this.flashes = ballistics.particles.flashes;
    this.nav = null; // NavGrid, set by the chapter manager
    this._threat = { x: 0, z: 0, dx: 0, dz: -1 }; // Where the player is and looks

    this.enemies = [];
    this.coverNodes = []; // { id, x, z, y, normalX, normalZ, type:'low'|'high', occupant }
    this.reinforcementSpawns = []; // [{ x, z, role }]
    this.flares = []; // Rising red signal flares
    this.smokeWisps = []; // Camp fires and burning wrecks
    this.glintPoints = []; // Periodic binocular glint flashes
    this.mortars = []; // Incoming plunging shell warnings
    this.difficulty = 'kargil'; // standard | kargil

    this.heightAt = () => 0;
    this.obstacles = [];

    // Shared squad blackboard
    this.blackboard = {
      lastKnownPlayerPos: null,
      squadAlerted: false,
      reinforcementWavesUsed: 0,
      maxReinforcementWaves: 2,
      reinforcementCooldown: 6,
      reinforcementActiveId: null,
      grenadeThrowCooldown: 9,
      exposedDeadlyFire: false, // True when Arjun is spotted without smoke cover!
    };

    this.onReinforcementEvent = null; // (type, info) => void
    this.onEnemyShot = null; // (pos) => void (used by Compass acoustic blips)
    this.onHitStats = null; // ({ isHead, killed }) => void for Debrief stats
    this.onCrater = null; // (x, z, scale) => void for persistent shell craters
    this.onTagData = null; // callback optional

    this._unseen = 0; // Seconds since any enemy saw the player
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._eye = new THREE.Vector3();
    this._proj = new THREE.Vector3();
    this.tagsContainer = null;
  }

  attachTagsContainer(el) {
    this.tagsContainer = el;
  }

  setDifficulty(mode) {
    this.difficulty = mode === 'standard' ? 'standard' : 'kargil';
  }

  getDifficultyScale() {
    return this.difficulty === 'kargil'
      ? { dmg: 1.45, spread: 0.72, speed: 1.18, grenadeCd: 0.78, senses: 1 }
      : { dmg: 1.0, spread: 1.0, speed: 1.0, grenadeCd: 1.0, senses: 0.65 };
  }

  configure({
    heightAt,
    obstacles = [],
    coverNodes = [],
    reinforcementSpawns = [],
    maxReinforcementWaves = 2,
    windX = 0,
  }) {
    this._unseen = 0;
    this.sight = Infinity; // Metres anybody can see. Less in thick snow (Chapter 5)
    this.heightAt = heightAt || (() => 0);
    this.obstacles = obstacles;
    this.reinforcementSpawns = reinforcementSpawns;
    this.blackboard = {
      lastKnownPlayerPos: null,
      squadAlerted: false,
      reinforcementWavesUsed: 0,
      maxReinforcementWaves,
      reinforcementCooldown: 4.5,
      reinforcementActiveId: null,
      grenadeThrowCooldown: 11,
    };

    this.coverNodes = coverNodes.map((n, i) => ({
      id: n.id || `cov-${i}`,
      x: n.x,
      z: n.z,
      y: this.heightAt(n.x, n.z),
      normalX: n.normalX ?? 0,
      normalZ: n.normalZ ?? 1, // Points toward enemy threat / player
      type: n.type || 'low',
      occupant: null,
    }));

    if (this.ballistics) {
      this.ballistics.configure({ heightAt: this.heightAt, obstacles, windX });
    }
  }

  /* Helper: automatically generate cover nodes slightly uphill/behind obstacles (skip nodes inside neighbors!) */
  autoCoverFromObstacles(obsList, towardPlayerZ = 1) {
    const out = [];
    const isClear = (x, z) => {
      for (const other of obsList) {
        if (Math.hypot(x - other.x, z - other.z) < (other.r || 0.8) + 0.55) return false;
      }
      return true;
    };
    obsList.forEach((o, i) => {
      if (o.isRoof || (o.h || 1.6) < 0.85 || !o.blocksLOS) return;
      const cand = [
        { id: `auto-${i}`, x: o.x, z: o.z - towardPlayerZ * (o.r + 0.95), normalX: 0, normalZ: towardPlayerZ, type: (o.h || 1.6) < 1.35 ? 'low' : 'high' },
      ];
      if (o.r >= 1.2) {
        cand.push(
          { id: `auto-${i}-l`, x: o.x - (o.r + 0.78), z: o.z - towardPlayerZ * 0.4, normalX: -0.5, normalZ: towardPlayerZ, type: 'high' },
          { id: `auto-${i}-r`, x: o.x + (o.r + 0.78), z: o.z - towardPlayerZ * 0.4, normalX: 0.5, normalZ: towardPlayerZ, type: 'high' }
        );
      }
      for (const n of cand) if (isClear(n.x, n.z)) out.push(n);
    });
    return out;
  }

  spawnEnemy({
    id,
    role = 'rifleman', // rifleman | flanker | caller | gunner
    x,
    z,
    y = null,
    ry = 0,
    hp = null,
    range = 56,
    damage = null,
    accuracy = null,
    patrolPoints = null,
    alerted = false,
    isReinforcement = false,
  }) {
    const visualWho =
      role === 'caller' ? 'caller' : role === 'flanker' ? 'flanker' : role === 'gunner' ? 'gunner' : 'enemy';
    const wepId = role === 'gunner' ? 'slr' : role === 'flanker' ? 'smg' : 'insas';
    const mesh = createSoldier(visualWho, wepId);
    const gy = y !== null ? y : this.heightAt(x, z);
    mesh.position.set(x, gy, z);
    mesh.rotation.y = ry;
    this.worldGroup.add(mesh);

    const roleHp = hp ?? (role === 'gunner' ? 105 : role === 'caller' ? 75 : role === 'flanker' ? 58 : 65);
    const roleDmg = damage ?? (role === 'gunner' ? 8 : 10);
    const roleAcc = accuracy ?? (role === 'gunner' ? 0.25 : 0.42);

    const enemy = {
      id: id || `${role}-${this.enemies.length + 1}`,
      role,
      isReinforcement,
      mesh,
      hp: roleHp,
      maxHp: roleHp,
      alive: true,
      alerted,
      state: alerted ? 'seekCover' : patrolPoints && patrolPoints.length > 1 ? 'patrol' : 'guard',
      stateTimer: 1.5 + Math.random() * 1.5,
      coverNode: null,
      moveTarget: null,
      peekSide: Math.random() > 0.5 ? 1 : -1,
      crouchFactor: 0,
      suppression: 0,
      ammo: role === 'gunner' ? 24 : 10,
      maxAmmo: role === 'gunner' ? 24 : 10,
      burstLeft: 0,
      burstCooldown: 0,
      fireCooldown: 0.7 + Math.random() * 1.0,
      muzzleTimer: 0,
      radioTimer: 0,
      radioDuration: 8.0,
      range,
      damage: roleDmg,
      accuracy: roleAcc,
      patrolPoints,
      patrolIdx: 0,
      walkCycle: Math.random() * 6,
      barkText: '',
      barkTimer: 0,
      spotted: false,
      awareness: alerted ? 1 : 0,
      losTimer: Math.random() * 0.1,
      canSee: false,
      hurtTimer: 0,
    };

    this.enemies.push(enemy);
    return enemy;
  }

  _say(enemy, text, duration = 2.0) {
    enemy.barkText = text;
    enemy.barkTimer = duration;
  }

  _releaseCover(enemy) {
    if (enemy.coverNode && enemy.coverNode.occupant === enemy.id) {
      enemy.coverNode.occupant = null;
    }
    enemy.coverNode = null;
  }

  _pickBestCover(enemy, playerPos, flank = false) {
    const { x: ex, z: ez } = enemy.mesh.position;
    const { x: px, z: pz } = playerPos;
    const py = this.heightAt(px, pz);
    const ideal = flank ? 17 : enemy.role === 'gunner' ? 32 : 24;

    // Direction from the player to the rest of the squad; a flanker wants a different one
    let sx = 0, sz = 0;
    for (const o of this.enemies) {
      if (o === enemy || !o.alive || !o.alerted) continue;
      const d = Math.hypot(o.mesh.position.x - px, o.mesh.position.z - pz) || 1;
      sx += (o.mesh.position.x - px) / d;
      sz += (o.mesh.position.z - pz) / d;
    }
    const squad = Math.hypot(sx, sz);

    let best = null;
    let bestScore = -Infinity;
    for (const node of this.coverNodes) {
      if (node.occupant && node.occupant !== enemy.id) continue;
      const run = Math.hypot(node.x - ex, node.z - ez);
      const range = Math.hypot(node.x - px, node.z - pz);
      if (range < 6 || range > 52) continue;

      let score = -run * 0.35 - Math.abs(range - ideal) * 0.35;
      score += THREE.MathUtils.clamp(node.y - py, -3, 6) * 0.9; // High ground, within reason
      if (this._hidesFrom(node, playerPos)) score += 12;
      if (this.coverNodes.some((o) => o !== node && o.occupant && o.occupant !== enemy.id && Math.hypot(o.x - node.x, o.z - node.z) < 3)) score -= 6;
      // Don't run across in front of him to get there
      const t = run > 0.1 ? THREE.MathUtils.clamp(((px - ex) * (node.x - ex) + (pz - ez) * (node.z - ez)) / (run * run), 0, 1) : 0;
      const pass = Math.hypot(ex + (node.x - ex) * t - px, ez + (node.z - ez) * t - pz);
      if (pass < 9) score -= (9 - pass) * 1.5;
      if (flank && squad > 0.1) {
        const same = ((node.x - px) * sx + (node.z - pz) * sz) / (range * squad); // 1 = beside the others
        score += (1 - Math.max(same, -0.3)) * 9;
      }
      if (enemy.coverNode === node && enemy.suppression > 0.5) score -= 9;

      if (score > bestScore) {
        bestScore = score;
        best = node;
      }
    }
    return best;
  }

  hasLineOfSight(a, b) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) return true;
    if (len > this.sight) return false;
    const nx = dx / len;
    const nz = dz / len;
    const steps = Math.min(48, Math.max(4, Math.floor(len / 1.5)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const sx = a.x + dx * t;
      const sz = a.z + dz * t;
      const sy = a.y + (b.y - a.y) * t;
      if (this.heightAt(sx, sz) > sy + 0.05) return false;
    }
    // The same test bullets use, so whoever is seen can be hit and the other way round
    const obsList = this.ballistics?.grid?.all?.length
      ? this.ballistics.grid.querySegment(a.x, a.z, b.x, b.z)
      : this.obstacles;
    for (const o of obsList) {
      if (o.blocksLOS && hitCover(o, a, b) <= 1) return false;
    }
    // Active smoke grenade clouds genuinely break enemy line of sight!
    if (this.physics?.getActiveSmokeClouds) {
      const clouds = this.physics.getActiveSmokeClouds();
      for (const sc of clouds) {
        const sx = sc.x - a.x;
        const sz = sc.z - a.z;
        const proj = sx * nx + sz * nz;
        if (proj <= 0.2 || proj >= len - 0.2) continue;
        const perpSq = sx * sx + sz * sz - proj * proj;
        if (perpSq < sc.radius * sc.radius) return false;
      }
    }
    return true;
  }

  spawnExplosion(x, y, z, size = 1) {
    this.ballistics.blast(x, y, z, size);
  }

  spawnFlare(pos) {
    const at = new THREE.Vector3(pos.x, pos.y + 1.8, pos.z);
    this.flares.push({ pos: at, age: 0, vy: 13.5, maxAge: 5.5, puff: 0 });
    this.audio.play('flare', { pos: at });
  }

  /* Smoke that keeps rising from a place. burning: a wreck, with flames and black smoke. */
  addSmokeWisp(pos, { burning = false } = {}) {
    this.smokeWisps.push({ x: pos.x, y: pos.y, z: pos.z, burning, smoke: 0, flame: 0 });
  }

  addGlintPoint(pos, period = 4.2, phase = 0) {
    this.glintPoints.push({ pos: pos.clone(), period, time: phase });
  }

  spawnFriendlyTracer(from, to) {
    this.ballistics.fire({
      origin: from.clone(),
      visualOrigin: from.clone(),
      direction: to.clone().sub(from).normalize(),
      speed: 200,
      damage: 0,
      gravityScale: 0.25,
      owner: 'friendly',
      color: 0xffe885,
      maxDist: 160,
    });
    this.audio.play('shotInsas', { pos: from });
  }

  spawnIncomingMortar(targetPos, warningSec = 2.1, player = null) {
    const gy = this.heightAt(targetPos.x, targetPos.z);
    const ring = new THREE.Mesh(
      KargilGraphics.markerGeometry(4.6).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0xff5a40, transparent: true, opacity: 0.4, depthWrite: false })
    );
    KargilGraphics.drapeMarker(ring, targetPos.x, targetPos.z, this.heightAt);
    this.worldGroup.add(ring);
    this.audio.play('mortarWhistle', { pos: ring.position });
    this.mortars.push({
      pos: new THREE.Vector3(targetPos.x, gy + 0.2, targetPos.z),
      ring,
      age: 0,
      warningSec,
      player,
    });
  }

  /* Takes away the shells that are still on their way, as when a scene begins. */
  clearMortars() {
    for (const m of this.mortars) {
      this.worldGroup.remove(m.ring);
      m.ring.geometry.dispose();
      m.ring.material.dispose();
    }
    this.mortars = [];
  }

  /* How many others are running between cover. */
  _runners(enemy) {
    return this.enemies.filter((o) => o !== enemy && o.alive && o.state === 'seekCover').length;
  }

  /* Leave this cover for a better one. One rifleman at a time may also try the flank. */
  _relocate(e, flank = false) {
    this._releaseCover(e);
    e.state = 'seekCover';
    e.seekTimer = 0;
    e.route = null;
    e.flanking = flank || e.role === 'flanker'
      || (e.role === 'rifleman' && Math.random() < 0.5 && !this.enemies.some((o) => o !== e && o.alive && o.flanking));
  }

  /* Would a man crouching at this cover be out of sight from there? */
  _hidesFrom(node, from) {
    return !this.hasLineOfSight(
      { x: from.x, y: this.heightAt(from.x, from.z) + 1.4, z: from.z },
      { x: node.x, y: node.y + 0.75, z: node.z }
    );
  }

  /* A man on watch: he looks about, and his post is where he comes back to. */
  putOnWatch(e) {
    const { x, z } = e.mesh.position;
    e.watch = { x, z, yaw: e.mesh.rotation.y, look: e.mesh.rotation.y, next: 1 + Math.random() * 3, pause: 0 };
  }

  /* He has seen or heard something there: he turns to it, waits, and goes to look. hunting: in a fight, after
     they have lost sight of Arjun. */
  goLook(e, x, z, { shout = '', hunting = false } = {}) {
    const from = e.mesh.position;
    if (!hunting && e.watch) { // Somebody stays at the gun; the others do not stray far
      const far = Math.hypot(x - e.watch.x, z - e.watch.z);
      const most = e.role === 'gunner' ? 0 : LEASH;
      if (e.role === 'gunner' || far > most) {
        e.search = { x: e.watch.x + ((x - e.watch.x) / (far || 1)) * most, z: e.watch.z + ((z - e.watch.z) / (far || 1)) * most };
      } else e.search = { x, z };
    } else e.search = { x, z };
    Object.assign(e.search, { yaw: Math.atan2(x - from.x, z - from.z), wait: hunting ? 0.2 : 1.3, look: 4, time: 0, there: false, hunting });
    this._releaseCover(e);
    e.state = 'search';
    e.route = null;
    if (shout) this._say(e, shout, 2.2);
  }

  /* He shoots from where he stands. wait: until the first round. */
  _standAndFire(e, wait = 0.45 + Math.random() * 0.3) {
    this._releaseCover(e);
    e.state = 'peek';
    e.stateTimer = 2.2;
    e.burstLeft = e.role === 'gunner' ? 6 : 4;
    e.burstCooldown = wait;
    e.closeCd = 5;
    e.seekTimer = 0;
    e.flanking = false;
  }

  /* He has just learned that they are here. */
  _wake(e, playerPos, shout = 'CONTACT!') {
    e.alerted = true;
    e.awareness = 1;
    e.search = null;
    const away = Math.hypot(playerPos.x - e.mesh.position.x, playerPos.z - e.mesh.position.z);
    if (e.canSee && away < CLOSE && e.ammo > 0) this._standAndFire(e);
    else e.state = 'seekCover';
    this._say(e, shout, 1.9);
  }

  sendInterceptOrder(enemy, tx, tz) {
    if (!enemy || !enemy.alive) return;
    this._releaseCover(enemy);
    enemy.alerted = true;
    enemy.state = 'intercept';
    enemy.moveTarget = { x: tx, z: tz };
    this._say(enemy, 'CUT THEM OFF!', 2.2);
  }

  /* size: how big it looks, 1 for a grenade. Shells reach further, and look it. */
  applyExplosionDamage(center, radius, maxDamage, player, size = Math.max(1, radius / 8) ** 1.4) {
    this.spawnExplosion(center.x, center.y, center.z, size);
    if (this.onCrater) this.onCrater(center.x, center.z, Math.max(0.75, radius / 7.2));

    // Damage enemies + launch physics ragdolls!
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const ex = e.mesh.position.x;
      const ey = e.mesh.position.y + 0.9;
      const ez = e.mesh.position.z;
      const d = Math.hypot(ex - center.x, ey - center.y, ez - center.z);
      if (d <= radius) {
        const falloff = 1 - d / radius;
        const dir = new THREE.Vector3(ex - center.x, 0.7, ez - center.z).normalize();
        this.damageEnemy(e, maxDamage * falloff, falloff > 0.65 ? 'head' : 'torso', new THREE.Vector3(ex, ey, ez), dir, true);
      } else if (d <= radius * 2.2) {
        e.suppression = 1;
        this._say(e, 'TAKE COVER!', 1.8);
      }
    }

    // Damage destructible crates
    if (this.physics?.crates) {
      for (const cr of this.physics.crates) {
        if (!cr.alive) continue;
        const d = Math.hypot(cr.x - center.x, cr.y - center.y, cr.z - center.z);
        if (d <= radius * 0.95) {
          const dir = new THREE.Vector3(cr.x - center.x, 0.5, cr.z - center.z).normalize();
          this.physics.damageCrate(cr, 120, new THREE.Vector3(cr.x, cr.y + 0.4, cr.z), dir);
        }
      }
    }

    // Damage & knock back player
    const pd = player.position.distanceTo(center);
    if (!player.dead) this.audio.concuss(1 - pd / (radius * 1.5));
    if (pd <= radius && !player.dead) {
      const f = 1 - pd / radius;
      player.damage(Math.round(58 * f), 0.75 * f, center);
      const push = player.position.clone().sub(center).setY(0).normalize().multiplyScalar(11 * f);
      player.applyKnockback(push);
    } else if (pd <= radius * 2.1) {
      player.addShake(0.35 * (1 - pd / (radius * 2.1)));
    }
  }

  damageEnemy(enemy, amount, zone = 'torso', hitPoint = null, shotDir = new THREE.Vector3(0, 0, -1), isBlast = false) {
    if (!enemy.alive) return false;
    enemy.hp -= amount;
    enemy.alerted = true;
    enemy.awareness = 1;
    enemy.suppression = Math.min(1, enemy.suppression + 0.45);
    enemy.hurtTimer = 2.4;
    enemy.mesh.userData.triggerFlinch(zone === 'head' ? 1.2 : 0.7);
    this.blackboard.squadAlerted = true;

    if (enemy.hp <= 0) {
      const wasCalling = enemy.state === 'callingBackup';
      enemy.alive = false;
      enemy.state = 'dead';
      this._releaseCover(enemy);

      if (wasCalling) {
        this.blackboard.reinforcementActiveId = null;
        this.blackboard.reinforcementCooldown = 14;
        if (this.onReinforcementEvent) this.onReinforcementEvent('cancelled', { enemy });
      }

      if (!this.physics) enemy.mesh.visible = false;
      else {
        const power = isBlast ? 12.5 : zone === 'head' ? 7.5 : 5.2;
        const imp = shotDir.clone().multiplyScalar(power);
        this.physics.spawnRagdoll(
          enemy.mesh.position,
          enemy.mesh.rotation.y,
          imp,
          zone === 'head',
          true,
          enemy.mesh
        );
        if (!enemy.mesh.userData.rig && (zone === 'head' || isBlast)) {
          this.physics.spawnHelmetPop(
            new THREE.Vector3(enemy.mesh.position.x, enemy.mesh.position.y + 1.65, enemy.mesh.position.z),
            shotDir,
            enemy.mesh.userData.helmetColor || 0x867e67
          );
        }
        // Drop weapon + ammo pouch on death!
        const dropWep = enemy.role === 'gunner' ? 'slr' : enemy.role === 'flanker' ? 'smg' : 'insas';
        const hasBonus = enemy.role === 'caller' || enemy.role === 'gunner' || Math.random() < 0.25;
        this.physics.spawnAmmoDrop(enemy.mesh.position, shotDir, dropWep, hasBonus);
      }
      return true;
    }

    // Hurt enemies try to relocate or duck behind cover!
    if (enemy.state !== 'callingBackup' && enemy.hp < enemy.maxHp * 0.45) {
      enemy.state = 'seekCover';
      this._say(enemy, 'MOVING!', 1.5);
    }
    return false;
  }

  /* Player fires a physical ballistic round respecting weapon range & falloff */
  handlePlayerShot(origin, direction, muzzlePos, weapon = null) {
    this.ballistics.fire({
      origin,
      visualOrigin: muzzlePos,
      direction,
      speed: weapon?.speed ?? 225,
      damage: weapon?.damage ?? 28,
      gravityScale: weapon?.gravityScale ?? 0.38,
      owner: 'player',
      color: weapon?.tracerColor ?? 0xffe296,
      effectiveRange: weapon?.effectiveRange ?? 100,
      maxDist: weapon?.maxRange ?? 145,
      flash: weapon?.flash ?? 1,
    });
    this.alertInRadius(origin, 38, origin);
    return { fired: true };
  }

  alertInRadius(pos, radius = 36, playerPos = pos) {
    this.blackboard.lastKnownPlayerPos = playerPos.clone();
    this._unseen = 0;
    let alertedAny = false;
    for (const e of this.enemies) {
      if (!e.alive || e.alerted || e.ignoreGlobalAlert) continue;
      if (e.mesh.position.distanceTo(pos) <= radius) {
        this._wake(e, playerPos);
        alertedAny = true;
      }
    }
    if (alertedAny) this.blackboard.squadAlerted = true;
  }

  alertAll(playerPos) {
    this.blackboard.squadAlerted = true;
    this.blackboard.lastKnownPlayerPos = playerPos.clone();
    this._unseen = 0;
    for (const e of this.enemies) {
      if (!e.alive || e.ignoreGlobalAlert || e._waveApproach) continue;
      if (CALM.has(e.state)) this._wake(e, playerPos);
      e.alerted = true;
      e.awareness = 1;
    }
  }

  _spawnReinforcementWave(callerPos) {
    if (this.reinforcementSpawns.length === 0) return;
    this.blackboard.reinforcementWavesUsed += 1;
    const count = Math.min(3, this.reinforcementSpawns.length);
    for (let i = 0; i < count; i++) {
      const sp = this.reinforcementSpawns[i];
      const e = this.spawnEnemy({
        role: i === 0 ? 'flanker' : 'rifleman',
        x: sp.x + (Math.random() - 0.5) * 2.5,
        z: sp.z + (Math.random() - 0.5) * 2.5,
        alerted: true,
        isReinforcement: true,
      });
      e.state = 'seekCover';
      this._say(e, 'OVER HERE!', 2.2);
    }
    if (this.onReinforcementEvent) {
      this.onReinforcementEvent('arrived', { count, wave: this.blackboard.reinforcementWavesUsed, callerPos });
    }
  }

  aliveCount() {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  totalCount() {
    return this.enemies.length;
  }

  stepToward(e, tx, tz, speed, dt) {
    const prevX = e.mesh.position.x;
    const prevZ = e.mesh.position.z;
    const wp = this.nav.steer(e, prevX, prevZ, tx, tz, e.flanking && e.state === 'seekCover' ? this._threat : null);
    const dx = wp.x - prevX;
    const dz = wp.z - prevZ;
    const d = Math.hypot(dx, dz);
    if (d < 0.35 && wp.last) {
      e.stuckTimer = 0;
      return true;
    }
    const nx = dx / Math.max(d, 0.001);
    const nz = dz / Math.max(d, 0.001);
    e.mesh.position.x += nx * speed * dt;
    e.mesh.position.z += nz * speed * dt;
    for (const other of this.enemies) { // Don't run through each other
      if (other === e || !other.alive) continue;
      const sx = e.mesh.position.x - other.mesh.position.x;
      const sz = e.mesh.position.z - other.mesh.position.z;
      const sd = Math.hypot(sx, sz);
      if (sd < 0.8 && sd > 0.01) {
        e.mesh.position.x += (sx / sd) * (0.8 - sd) * 0.5;
        e.mesh.position.z += (sz / sd) * (0.8 - sd) * 0.5;
      }
    }

    // Physically push enemies OUT of solid barriers, trucks, sandbags & culvert walls!
    // Plus smooth tangent slide steering so enemies steer around cover instead of running forever!
    const eRad = 0.44;
    let blockedObs = null;
    // O(1) spatial hash obstacle lookup around the enemy's new position
    const exNow = e.mesh.position.x;
    const ezNow = e.mesh.position.z;
    const obsList = this.ballistics?.grid?.all?.length
      ? this.ballistics.grid.querySegment(exNow - 1.2, ezNow - 1.2, exNow + 1.2, ezNow + 1.2)
      : this.obstacles;
    for (let i = 0; i < obsList.length; i++) {
      const o = obsList[i];
      if (o.isRoof) continue;
      const base = o.y ?? this.heightAt(o.x, o.z);
      if (e.mesh.position.y > base + (o.h || 1.6)) continue;
      const ox = e.mesh.position.x - o.x;
      const oz = e.mesh.position.z - o.z;
      const minD = eRad + o.r;
      const dSq = ox * ox + oz * oz;
      if (dSq < minD * minD && dSq > 0.0001) {
        const dd = Math.sqrt(dSq);
        e.mesh.position.x = o.x + (ox / dd) * minD;
        e.mesh.position.z = o.z + (oz / dd) * minD;
        blockedObs = { ox: ox / dd, oz: oz / dd };
      }
    }

    const moved = Math.hypot(e.mesh.position.x - prevX, e.mesh.position.z - prevZ);
    if (blockedObs && moved < speed * dt * 0.45) {
      // Slide cleanly left/right along barrier tangent toward the goal
      const t1x = -blockedObs.oz;
      const t1z = blockedObs.ox;
      const side = t1x * nx + t1z * nz >= 0 ? 1 : -1;
      e.mesh.position.x += t1x * side * speed * dt * 0.85;
      e.mesh.position.z += t1z * side * speed * dt * 0.85;
      e.stuckTimer = (e.stuckTimer || 0) + dt;
      if (e.stuckTimer > 1.05) {
        // Break out of infinite run: dig into cover/peek & engage instead of running in place!
        e.stuckTimer = 0;
        if (CALM.has(e.state)) return true; // Nobody to hide from: he goes no further
        e.state = 'inCover';
        e.stateTimer = 1.6;
        e.mesh.position.y = this.heightAt(e.mesh.position.x, e.mesh.position.z);
        e.mesh.rotation.y = Math.atan2(dx, dz);
        return true;
      }
    } else {
      e.stuckTimer = Math.max(0, (e.stuckTimer || 0) - dt * 1.8);
    }

    e.mesh.position.y = this.heightAt(e.mesh.position.x, e.mesh.position.z);
    turnTo(e.mesh, Math.atan2(e.mesh.position.x - prevX || dx, e.mesh.position.z - prevZ || dz), dt);
    e.stepDist = (e.stepDist || 0) + Math.hypot(e.mesh.position.x - prevX, e.mesh.position.z - prevZ);
    if (e.stepDist > (speed > 4 ? 1.45 : 0.8)) {
      e.stepDist = 0;
      this.audio.step(e.mesh.position.x, e.mesh.position.y, e.mesh.position.z, { vol: speed > 4 ? 0.9 : 0.6 });
    }
    return false;
  }

  /* On watch he never stares at one spot: every few seconds he looks somewhere else. */
  _lookAbout(e, dt) {
    const w = e.watch;
    w.next -= dt;
    if (w.next <= 0) {
      w.next = 2.5 + Math.random() * 3.5;
      w.look = w.yaw + (Math.random() * 2 - 1) * (e.role === 'gunner' ? 0.45 : 0.75);
    }
    turnTo(e.mesh, w.look, dt, 2.2);
  }

  _fireEnemyRound(e, pPos) {
    const diff = this.getDifficultyScale();
    const deadlyMult = this.blackboard.exposedDeadlyFire ? 1.85 : 1.0;
    const spreadMult = this.blackboard.exposedDeadlyFire ? 0.52 : 1.0;
    e.ammo -= 1;
    e.muzzleTimer = 0.055;
    e.mesh.userData.muzzlePoint.getWorldPosition(this._v2);
    const spread = (e.role === 'gunner' ? 0.082 : 0.062) * diff.spread * spreadMult;
    // The round leaves from his eye, not the muzzle, which can poke through his own cover
    const from = e.mesh.position.clone();
    from.y += EYE_HEIGHT;
    const dir = pPos.clone().sub(from).normalize();
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread * 0.7;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    this.ballistics.fire({
      origin: from,
      visualOrigin: this._v2.clone(),
      direction: dir,
      speed: 175,
      damage: Math.round(e.damage * diff.dmg * deadlyMult),
      gravityScale: 0.28,
      owner: 'enemy',
      color: this.blackboard.exposedDeadlyFire ? 0xff4c38 : 0xff8552,
      maxDist: 165,
      flash: e.role === 'gunner' ? 1.35 : 1.1,
    });
    if (this.onEnemyShot) this.onEnemyShot(e.mesh.position);
    this.audio.play(ENEMY_SHOT[e.role] || 'shotInsas', { pos: this._v2 });
  }

  update(dt, player, camera, { allowEnemyFire = true } = {}) {
    const pPos = player.getCenterWorldPos(this._v);
    Object.assign(this._threat, { x: pPos.x, z: pPos.z, dx: -Math.sin(player.yaw), dz: -Math.cos(player.yaw) });
    this._unseen += dt;
    const threats = this.physics ? this.physics.getActiveGrenadeThreats() : [];

    // Update ballistics projectiles + hit resolution
    if (this.ballistics) {
      this.ballistics.update(dt, {
        player,
        enemies: this.enemies,
        onEnemyHit: (enemy, dmg, zone, hitPoint, shotDir) => {
          const killed = this.damageEnemy(enemy, dmg, zone, hitPoint, shotDir, false);
          if (this.onHitStats) this.onHitStats({ isHead: zone === 'head', killed });
        },
        onPlayerHit: (dmg, _dir, attackerPos) => {
          player.damage(dmg, 0.22, attackerPos);
        },
        onNearPlayerMiss: () => {
          player.addSuppression(0.42);
        },
        onNearEnemyMiss: (enemy) => {
          enemy.suppression = Math.min(1, enemy.suppression + 0.36);
          enemy.alerted = true;
          this.blackboard.squadAlerted = true;
          this.blackboard.lastKnownPlayerPos = player.position.clone();
          this._unseen = 0;
          if (enemy.state === 'peek') {
            enemy.state = 'inCover';
            enemy.stateTimer = 1.4;
          }
        },
      });
    }

    this.blackboard.reinforcementCooldown = Math.max(0, this.blackboard.reinforcementCooldown - dt);
    this.blackboard.grenadeThrowCooldown = Math.max(0, this.blackboard.grenadeThrowCooldown - dt);

    const aliveEnemies = this.enemies.filter((e) => e.alive);

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;

      if (e.muzzleTimer > 0) e.muzzleTimer -= dt;
      if (e.barkTimer > 0) e.barkTimer -= dt;
      if (e.hurtTimer > 0) e.hurtTimer -= dt;
      e.suppression = Math.max(0, e.suppression - dt * 0.28);

      const ex = e.mesh.position.x;
      const ez = e.mesh.position.z;
      const distToPlayer = Math.hypot(pPos.x - ex, pPos.z - ez);
      // Each looks about ten times a second, in turn
      e.losTimer -= dt;
      if (e.losTimer <= 0) {
        e.losTimer = 0.08 + Math.random() * 0.04;
        e.canSee = distToPlayer <= e.range && this.hasLineOfSight(this._eye.set(ex, e.mesh.position.y + EYE_HEIGHT, ez), pPos);
      }
      const los = !player.dead && e.canSee && distToPlayer <= e.range;

      if (los) {
        this._unseen = 0;
        this.blackboard.lastKnownPlayerPos = pPos.clone();
        if (!e.alerted && !e.ignoreGlobalAlert && !e._waveApproach && distToPlayer < e.range * 0.78 && allowEnemyFire) {
          this.alertAll(pPos);
        }
      }
      // Hit or shot at before anybody saw where it came from
      if (e.alerted && allowEnemyFire && CALM.has(e.state) && !e.search?.hunting && !e.ignoreGlobalAlert && !e._waveApproach) this._wake(e, pPos);
      e.closeCd = Math.max(0, (e.closeCd || 0) - dt);

      // Check incoming player grenade threat -> evade & sprint!
      let dangerGrenade = null;
      for (const th of threats) {
        if (th.owner === 'player' && Math.hypot(th.x - ex, th.z - ez) < 7.8) {
          dangerGrenade = th;
          break;
        }
      }
      if (dangerGrenade && e.state !== 'evadeGrenade') {
        this._releaseCover(e);
        e.state = 'evadeGrenade';
        e.stateTimer = 1.6;
        const awayX = ex - dangerGrenade.x;
        const awayZ = ez - dangerGrenade.z;
        const ad = Math.hypot(awayX, awayZ) || 1;
        e.moveTarget = { x: ex + (awayX / ad) * 9.5, z: ez + (awayZ / ad) * 9.5 };
        this._say(e, 'GRENADE!', 2.0);
      }

      let pose = 'idle';
      let targetCrouch = 0;

      // State Machine
      switch (e.state) {
        case 'waveAdvance': {
          pose = 'sprint';
          break;
        }
        case 'guard': {
          pose = e.role === 'gunner' ? 'crouchAim' : 'idle';
          targetCrouch = e.role === 'gunner' ? 1 : 0;
          if (e.watch) this._lookAbout(e, dt);
          break;
        }
        case 'search': {
          const s = e.search;
          if (!s) { // From a saved game
            e.state = 'goBack';
            break;
          }
          pose = 'aim';
          e.walkCycle += dt;
          if (s.hunting && allowEnemyFire && los) {
            this._standAndFire(e, 0.3);
            break;
          }
          if (s.hunting && e.suppression > 0.6) {
            e.state = 'seekCover';
            break;
          }
          s.time += dt;
          if (s.wait > 0) {
            s.wait -= dt;
            turnTo(e.mesh, s.yaw, dt, 6);
          } else if (!s.there) {
            s.there = s.time > 15 || Math.hypot(s.x - ex, s.z - ez) < 1.6 || this.stepToward(e, s.x, s.z, s.hunting ? 3 : 1.7, dt);
            if (s.there && Math.hypot(s.x - ex, s.z - ez) > 1) s.yaw = e.mesh.rotation.y;
          } else {
            s.look -= dt;
            turnTo(e.mesh, s.yaw + Math.sin((4 - s.look) * 1.6) * 1.1, dt, 4);
            if (s.look <= 0) {
              e.state = s.hunting ? 'seekCover' : 'goBack';
              e.search = null;
            }
          }
          break;
        }
        case 'goBack': {
          pose = 'walk';
          e.walkCycle += dt;
          e.backTimer = (e.backTimer || 0) + dt;
          if (e.patrolPoints?.length > 1) e.state = 'patrol';
          else if (!e.watch || e.backTimer > 14 || this.stepToward(e, e.watch.x, e.watch.z, 1.7, dt)) e.state = 'guard';
          if (e.state !== 'goBack') e.backTimer = 0;
          break;
        }
        case 'patrol': {
          pose = 'walk';
          if (e.watch?.pause > 0) { // At each end of his round he stops and looks out
            pose = 'idle';
            e.watch.pause -= dt;
            this._lookAbout(e, dt);
            break;
          }
          if (e.patrolPoints && e.patrolPoints.length > 1) {
            const pt = e.patrolPoints[e.patrolIdx];
            if (this.stepToward(e, pt.x, pt.z, 1.9, dt)) {
              e.patrolIdx = (e.patrolIdx + 1) % e.patrolPoints.length;
              if (e.watch) {
                e.watch.pause = 2 + Math.random() * 2.5;
                e.watch.yaw = e.outlook ?? e.mesh.rotation.y;
                e.watch.next = 0;
              }
            }
            e.walkCycle += dt;
          }
          break;
        }
        case 'evadeGrenade': {
          pose = 'sprint';
          e.walkCycle += dt * 1.4;
          e.stateTimer -= dt;
          if (e.moveTarget) {
            this.stepToward(e, e.moveTarget.x, e.moveTarget.z, 6.2 * this.getDifficultyScale().speed, dt);
          }
          if (e.stateTimer <= 0) e.state = 'seekCover';
          break;
        }
        case 'intercept': {
          pose = 'sprint';
          e.walkCycle += dt * 1.5;
          if (e.moveTarget) {
            const arrived = this.stepToward(
              e,
              e.moveTarget.x,
              e.moveTarget.z,
              6.2 * this.getDifficultyScale().speed,
              dt
            );
            if (arrived || distToPlayer < 14) {
              e.state = 'seekCover';
            }
          } else {
            e.state = 'seekCover';
          }
          break;
        }
        case 'seekCover': {
          pose = 'sprint';
          e.walkCycle += dt * 1.3;
          e.seekTimer = (e.seekTimer || 0) + dt;
          // Arjun turns up right in front of him: no more running
          if (los && allowEnemyFire && distToPlayer < CLOSE * 0.65 && e.closeCd <= 0 && e.ammo > 0) {
            this._standAndFire(e, 0.35);
            break;
          }
          if (!e.coverNode) {
            const node = this._pickBestCover(
              e,
              this.blackboard.lastKnownPlayerPos || pPos,
              e.flanking || e.role === 'flanker'
            );
            if (node) {
              node.occupant = e.id;
              e.coverNode = node;
            }
          }
          // Give up on a run that takes too long and fight from here
          if (e.seekTimer > (e.flanking ? 9 : 5.5)) {
            e.seekTimer = 0;
            e.flanking = false;
            e.state = 'peek';
            e.stateTimer = 2.0;
            e.burstLeft = e.role === 'gunner' ? 5 : 3;
            e.burstCooldown = 0.22;
            break;
          }
          if (e.coverNode) {
            const arrived = this.stepToward(e, e.coverNode.x, e.coverNode.z, e.role === 'flanker' ? 5.6 : 4.8, dt);
            if (arrived) {
              e.seekTimer = 0;
              e.flanking = false;
              e.state = 'inCover';
              e.stateTimer = 0.6 + Math.random() * 0.8;
            }
          } else {
            e.seekTimer = 0;
            e.state = 'peek';
            e.stateTimer = 1.6;
            e.burstLeft = 3;
            e.burstCooldown = 0.2;
          }
          break;
        }
        case 'inCover': {
          pose = e.ammo <= 0 ? 'reload' : 'crouch';
          targetCrouch = 1;
          e.stateTimer -= dt;
          e.repositionCd = Math.max(0, (e.repositionCd || 0) - dt);
          turnTo(e.mesh, Math.atan2(
            (this.blackboard.lastKnownPlayerPos?.x ?? pPos.x) - ex,
            (this.blackboard.lastKnownPlayerPos?.z ?? pPos.z) - ez
          ), dt);
          if (e.ammo <= 0 && !e.reloadHeard) {
            e.reloadHeard = true;
            this.audio.play('reload', { pos: e.mesh.position });
          }

          // Radio Caller initiates reinforcement call from cover!
          if (
            allowEnemyFire &&
            e.role === 'caller' &&
            this.reinforcementSpawns.length > 0 &&
            this.blackboard.reinforcementActiveId === null &&
            this.blackboard.reinforcementCooldown <= 0 &&
            this.blackboard.reinforcementWavesUsed < this.blackboard.maxReinforcementWaves &&
            (aliveEnemies.length <= 4 || e.hp < e.maxHp)
          ) {
            e.state = 'callingBackup';
            e.radioTimer = e.radioDuration;
            this.blackboard.reinforcementActiveId = e.id;
            this._say(e, 'SEND MORE MEN!', 3.0);
            this.audio.play('radioCall', { pos: e.mesh.position });
            this.spawnFlare(e.mesh.position);
            if (this.onReinforcementEvent) this.onReinforcementEvent('calling', { enemy: e });
            break;
          }

          if ((e.stateTimer <= 0 && e.suppression < 0.72) || (distToPlayer < 9.5 && e.repositionCd <= 0)) {
            if (e.ammo <= 0) e.ammo = e.maxAmmo;
            e.reloadHeard = false;
            // Lost sight of the player: riflemen and flankers go looking, one at a time
            if (this._unseen > 7 && allowEnemyFire && (e.role === 'rifleman' || e.role === 'flanker') && this._runners(e) === 0) {
              this._unseen = 3;
              const last = this.blackboard.lastKnownPlayerPos;
              const walk = last ? Math.hypot(last.x - ex, last.z - ez) : Infinity;
              const climb = last ? Math.abs(this.heightAt(last.x, last.z) - e.mesh.position.y) : 0;
              if (walk < 38 && climb < 7 && Math.random() < 0.5 && !this.enemies.some((o) => o.alive && o.state === 'search')) {
                this.goLook(e, last.x, last.z, { hunting: true, shout: 'GO AND LOOK!' });
              } else this._relocate(e, true);
              break;
            }
            e.state = 'peek';
            e.repositionCd = 5.5; // Prevents infinite inCover <-> seekCover ping-pong!
            e.stateTimer = e.role === 'gunner' ? 2.6 : 1.7 + Math.random() * 0.8;
            e.burstLeft = e.role === 'gunner' ? 5 : 2 + Math.floor(Math.random() * 2);
            e.burstCooldown = 0.25;
            e.peekSide = Math.random() > 0.5 ? 1 : -1;
          }
          break;
        }
        case 'callingBackup': {
          pose = 'radio';
          targetCrouch = 1;
          e.radioTimer -= dt;
          e.walkCycle += dt;
          turnTo(e.mesh, Math.atan2(pPos.x - ex, pPos.z - ez), dt);
          if (e.radioTimer <= 0) {
            this.blackboard.reinforcementActiveId = null;
            this.blackboard.reinforcementCooldown = 16;
            e.state = 'inCover';
            e.stateTimer = 1.0;
            this._spawnReinforcementWave(e.mesh.position);
          }
          break;
        }
        case 'peek': {
          const isLow = e.coverNode?.type === 'low';
          pose = isLow ? 'crouchAim' : e.peekSide < 0 ? 'peekLeft' : 'peekRight';
          targetCrouch = isLow ? 0.55 : 0.1;
          e.stateTimer -= dt;
          const aimTarget = this.blackboard.lastKnownPlayerPos || pPos;
          turnTo(e.mesh, Math.atan2(aimTarget.x - ex, aimTarget.z - ez), dt);

          // Without sight of him they keep his last position under fire for a few seconds only
          if (allowEnemyFire && !player.dead && (los || (this.blackboard.lastKnownPlayerPos && this._unseen < 5))) {
            e.burstCooldown -= dt;
            if (e.burstLeft > 0 && e.burstCooldown <= 0 && e.ammo > 0) {
              e.burstLeft -= 1;
              e.burstCooldown = (e.role === 'gunner' ? 0.18 : 0.24) * (this.blackboard.exposedDeadlyFire ? 0.62 : 1);
              this._fireEnemyRound(e, los ? pPos : this.blackboard.lastKnownPlayerPos);
            }
            // Occasional tactical enemy grenade flush if player holds position!
            if (
              !e.isReinforcement &&
              e.role !== 'caller' &&
              this.blackboard.grenadeThrowCooldown <= 0 &&
              distToPlayer > 11 &&
              distToPlayer < 26 &&
              this.physics
            ) {
              this.blackboard.grenadeThrowCooldown = 14 + Math.random() * 6;
              this._say(e, 'THROWING!', 2.0);
              const start = new THREE.Vector3(ex, e.mesh.position.y + 1.55, ez);
              const toP = new THREE.Vector3(pPos.x - ex, 0, pPos.z - ez);
              const vel = toP.multiplyScalar(0.55).add(new THREE.Vector3(0, 7.2, 0));
              this.physics.spawnGrenade({ origin: start, velocity: vel, fuse: 2.9, owner: 'enemy' });
            }
          }

          if (e.stateTimer <= 0 || e.ammo <= 0 || e.suppression > 0.78) {
            if (e.suppression > 0.78) this._say(e, 'STAY DOWN!', 1.4);
            e.state = 'inCover';
            e.stateTimer = 1.1 + Math.random() * 1.1;
            // Move only while others keep firing: when this cover no longer hides him, or now
            // and then when the player is looking elsewhere
            if (e.suppression <= 0.78 && this._runners(e) < 2) {
              const exposed = !e.coverNode || !this._hidesFrom(e.coverNode, aimTarget);
              const t = this._threat;
              const watched = los && (ex - t.x) * t.dx + (ez - t.z) * t.dz > distToPlayer * 0.97;
              if (exposed || (!watched && Math.random() < (e.role === 'flanker' ? 0.75 : 0.2))) this._relocate(e);
            }
          }
          break;
        }
        default:
          break;
      }

      e.crouchFactor += (targetCrouch - e.crouchFactor) * Math.min(1, dt * 8);
      // Far away, fewer poses a second are enough
      e._poseAccum = (e._poseAccum || 0) + dt;
      const poseInterval = distToPlayer < 36 ? 0 : distToPlayer < 70 ? 0.03 : 0.06;
      if (e._poseAccum >= poseInterval || pose === 'dead') {
        e.mesh.userData.kick = e.muzzleTimer > 0 ? 1 : 0;
        e.mesh.userData.aimPitch = Math.atan2(pPos.y - e.mesh.position.y, Math.max(3, distToPlayer));
        e.mesh.userData.setPose(pose, e.walkCycle + performance.now() * 0.001, e._poseAccum);
        e._poseAccum = 0;
      }
    }

    this._updateEffects(dt);
    this._updateAmbientTells(dt, player);
    this._renderWorldTags(camera);
  }

  _updateAmbientTells(dt, player) {
    for (const s of this.smokeWisps) this._smoulder(s, dt);

    // The sun catching a scope or binoculars far off
    for (const gl of this.glintPoints) {
      gl.time += dt;
      const at = gl.time % gl.period;
      if (at < 0.3) this.particles.glow(gl.pos.x, gl.pos.y, gl.pos.z, 1.6, GLINT, Math.sin((at / 0.3) * Math.PI));
    }

    // Incoming mortar shell warnings
    for (let i = this.mortars.length - 1; i >= 0; i--) {
      const m = this.mortars[i];
      m.age += dt;
      const u = Math.min(1, m.age / m.warningSec);
      m.ring.material.opacity = (0.3 + u * 0.5) * (0.8 + Math.sin(m.age * 18) * 0.2);
      if (m.age >= m.warningSec) {
        this.worldGroup.remove(m.ring);
        m.ring.geometry.dispose();
        m.ring.material.dispose();
        this.mortars.splice(i, 1);
        this.audio.play('grenadeBoom', { pos: m.pos });
        if (this.physics) this.physics.applyRadialImpulse(m.pos, 10, 14);
        this.applyExplosionDamage(m.pos, 7.2, 85, m.player || player);
      }
    }
  }

  /* One fire or wreck. Far ones need fewer, larger puffs. */
  _smoulder(s, dt) {
    const p = this.particles;
    const away = p.distanceTo(s.x, s.y, s.z);
    if (away > 320) return;
    const far = away > 90;
    const near = (spread) => (Math.random() - 0.5) * spread;
    s.smoke -= dt;
    if (s.smoke <= 0) {
      s.smoke = (s.burning ? 0.2 : 0.3) * (far ? 2 : 1);
      if (s.burning) p.emit('smoke', s.x + near(0.6), s.y + 0.5, s.z + near(0.6), near(0.8), 2.6 + Math.random(), near(0.8), 0x24211f, 0.62, far ? 1.1 : 0.7, 4.5 + Math.random() * 2);
      else p.emit('smoke', s.x + near(0.2), s.y, s.z + near(0.2), near(0.3), 1.5 + Math.random() * 0.6, near(0.3), 0xa7a59f, 0.2, far ? 0.55 : 0.24, 4 + Math.random() * 1.6);
    }
    if (far) return;
    s.flame -= dt;
    if (s.flame > 0) return;
    s.flame = 0.06;
    const size = s.burning ? 0.42 : 0.15;
    p.emit('fire', s.x + near(size * 2), s.y - (s.burning ? 0.2 : 0.3), s.z + near(size * 2), near(0.5), s.burning ? 2.6 : 1.5, near(0.5), 0x2a2523, 0.75, size, 0.55 + Math.random() * 0.35, { heat: 0.95 });
    if (Math.random() < 0.12) p.emit('spark', s.x, s.y, s.z, near(1.4), 2 + Math.random() * 2.5, near(1.4), EMBER, 0.7, 0.005, 0.6 + Math.random() * 0.7);
  }

  /* During cutscenes nobody thinks or shoots, but smoke and fire carry on. */
  updateEffectsOnly(dt) {
    this._updateAmbientTells(dt, { position: new THREE.Vector3(0, -999, 0), dead: true, damage() {}, addShake() {}, applyKnockback() {} });
    this._updateEffects(dt);
  }

  _updateEffects(dt) {
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const fl = this.flares[i];
      const { x, y, z } = fl.pos;
      fl.age += dt;
      if (fl.age >= fl.maxAge) {
        this.flashes.release(fl);
        this.flares.splice(i, 1);
        continue;
      }
      fl.vy -= 3.2 * dt;
      fl.pos.y += Math.max(-2.5, fl.vy) * dt;
      const burn = (0.85 + Math.sin(fl.age * 43) * 0.08 + Math.random() * 0.07) * Math.min(1, (fl.maxAge - fl.age) * 1.5);
      this.particles.glow(x, y, z, 1.8, FLARE, burn);
      this.flashes.hold(fl, x, y, z, { color: 0xff4a30, power: 110 * burn, range: 80 });
      fl.puff -= dt;
      if (fl.puff <= 0) {
        fl.puff = 0.05;
        this.particles.trail(x, y, z, { colour: 0xb9a8a2, alpha: 0.3, size: 0.12, life: 2 });
      }
    }
  }

  /* Above enemies' heads: what they shout, their health just after a hit, and the radio man's countdown. */
  _renderWorldTags(camera) {
    if (!this.tagsContainer || !camera) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const e of this.enemies) {
      const radio = e.state === 'callingBackup';
      const shout = e.barkTimer > 0 ? e.barkText : '';
      const hurt = e.hurtTimer > 0 && e.hp < e.maxHp;
      let shown = e.alive && (radio || shout || hurt || (e.role === 'caller' && e.alerted));
      if (shown) {
        this._proj.set(e.mesh.position.x, e.mesh.position.y + 2.15 - e.crouchFactor * 0.4, e.mesh.position.z).project(camera);
        shown = Math.abs(this._proj.z) < 1 && Math.abs(this._proj.x) < 1.05 && Math.abs(this._proj.y) < 1.05;
      }
      if (!shown) {
        if (e.tag) e.tag.show('tag', false);
        continue;
      }
      if (!e.tag) {
        const root = document.createElement('div');
        root.id = 'tag';
        root.className = 'ai-tag';
        root.innerHTML = '<div id="shout" class="ai-shout"></div><div id="radio" class="ai-radio"><b>Radio</b><i><s id="call"></s></i></div><div id="hp" class="ai-hp"><s id="left"></s></div>';
        this.tagsContainer.appendChild(root);
        e.tag = writer(root, ['tag', 'shout', 'radio', 'call', 'hp', 'left']);
      }
      const { tag } = e;
      tag.show('tag', true);
      tag.style('tag', 'transform', `translate(${((this._proj.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((0.5 - this._proj.y * 0.5) * h).toFixed(1)}px)`);
      tag.text('shout', shout);
      tag.show('radio', e.role === 'caller');
      tag.toggle('radio', 'is-calling', radio);
      if (radio) tag.style('call', 'transform', `scaleX(${(1 - e.radioTimer / e.radioDuration).toFixed(3)})`);
      tag.show('hp', hurt);
      if (hurt) tag.style('left', 'transform', `scaleX(${Math.max(0, e.hp / e.maxHp).toFixed(3)})`);
    }
  }

  getSnapshot() {
    return {
      enemies: this.enemies.map((e) => ({
        id: e.id,
        role: e.role,
        hp: e.hp,
        alive: e.alive,
        alerted: e.alerted,
        state: e.state,
        x: e.mesh.position.x,
        y: e.mesh.position.y,
        z: e.mesh.position.z,
        ry: e.mesh.rotation.y,
        isReinforcement: e.isReinforcement,
        maxHp: e.maxHp,
        range: e.range,
        damage: e.damage,
        accuracy: e.accuracy,
        patrolPoints: e.patrolPoints,
        moveTarget: e.moveTarget,
        ignoreGlobalAlert: !!e.ignoreGlobalAlert,
      })),
      blackboard: {
        ...this.blackboard,
        lastKnownPlayerPos: null,
        reinforcementActiveId: null,
      },
    };
  }

  restoreSnapshot(snap) {
    if (!snap) return;
    const list = Array.isArray(snap) ? snap : snap.enemies || [];
    const byId = new Map(list.map((s) => [s.id, s]));

    // Remove reinforcement enemies spawned after snapshot
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!byId.has(e.id)) {
        this._releaseCover(e);
        this.worldGroup.remove(e.mesh);
        disposeObject(e.mesh);
        e.tag?.els.tag.remove();
        this.enemies.splice(i, 1);
      }
    }

    // In a saved game: men who only turn up later in the chapter. The dead too, because a gun falls silent with its crew
    const here = new Set(this.enemies.map((e) => e.id));
    for (const s of list) if (!here.has(s.id)) this.spawnEnemy({ ...s, hp: s.maxHp });

    for (const e of this.enemies) {
      const s = byId.get(e.id);
      if (!s) continue;
      this._releaseCover(e);
      e.hp = s.hp;
      e.alive = s.alive;
      e.alerted = s.alerted;
      e.awareness = s.alerted ? 1 : 0;
      e.watch = e.search = null; // stealth.js puts him on watch again
      e.bodyFound = 0;
      const state = s.state === 'callingBackup' ? 'inCover' : s.state === 'search' ? (s.alerted ? 'seekCover' : 'goBack') : s.state || 'guard';
      e.state = s.alive ? state : 'dead';
      e.mesh.visible = e.alive;
      if (e.alive && e.mesh.userData.rig) { // He may have fallen since the snapshot
        e.mesh.userData.ragdolled = false;
        e.mesh.userData.parts.rifle.visible = true;
      }
      e.mesh.position.set(s.x, s.y, s.z);
      e.mesh.rotation.set(0, s.ry, 0);
      e.moveTarget = s.moveTarget ? { ...s.moveTarget } : null; // Where he was sent
      e.ignoreGlobalAlert = s.ignoreGlobalAlert;
      e.radioTimer = 0;
      e.suppression = 0;
      e.barkTimer = 0;
      e.hurtTimer = 0;
    }

    if (snap.blackboard) {
      this.blackboard = {
        ...this.blackboard,
        ...snap.blackboard,
        reinforcementActiveId: null,
      };
    }
    if (this.physics) {
      this.physics.clearDynamic();
      this.physics.resetCrates();
    }
    if (this.ballistics) this.ballistics.clear();
  }

  clear() {
    for (const e of this.enemies) {
      this.worldGroup.remove(e.mesh);
      disposeObject(e.mesh);
    }
    this.enemies = [];
    this.coverNodes = [];
    this.reinforcementSpawns = [];
    for (const fl of this.flares) this.flashes.release(fl);
    this.flares = [];
    this.smokeWisps = [];
    this.glintPoints = [];
    this.clearMortars();
    if (this.ballistics) this.ballistics.clear();
    if (this.tagsContainer) this.tagsContainer.innerHTML = '';
  }
}
