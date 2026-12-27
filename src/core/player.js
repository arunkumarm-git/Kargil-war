/* Upgraded third-person player controller for Sepoy Arjun Singh.
   COD-style feel: ADS + sway, progressive recoil, brass shell ejection,
   cooked frag grenades (G) with arc preview, low-cover vaulting, suppression flinch,
   and clean checkpoint reset. */
import { THREE } from './three-global.js';
import { createSoldier } from './model-loader.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { WEAPON_LIST } from './weapons.js';

const GRAVITY = 22;

export class PlayerController {
  constructor(scene, camera, input, audio) {
    this.scene = scene;
    this.camera = camera;
    this.input = input;
    this.audio = audio;

    this.mesh = createSoldier('arjun', 'insas');
    this.mesh.name = 'player-arjun';
    this.scene.add(this.mesh);

    // Additive star-flare muzzle flash + dynamic PointLight illuminating nearby cover!
    this.muzzle = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: KargilGraphics.starFlareTexture(),
        color: 0xffd275,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.muzzle.scale.setScalar(0.75);
    this.mesh.userData.muzzlePoint.add(this.muzzle);

    this.muzzleLight = new THREE.PointLight(0xffb452, 0, 10);
    this.mesh.userData.muzzlePoint.add(this.muzzleLight);

    // Grenade throw arc preview line
    const arcGeo = new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: 22 }, () => new THREE.Vector3())
    );
    this.arcLine = new THREE.Line(
      arcGeo,
      new THREE.LineBasicMaterial({ color: 0xffc866, transparent: true, opacity: 0.72 })
    );
    this.arcLine.visible = false;
    this.scene.add(this.arcLine);

    // State
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.knockback = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0.14;
    this.bodyYaw = Math.PI;
    this.camDist = 4.6;
    this.grounded = true;
    this.crouching = false;
    this.crouchToggled = false;
    this.prone = false;
    this.proneToggled = false;
    this.carrying = false; // True when carrying a wounded soldier
    this.sprinting = false;
    this.aiming = false;
    this.firstPersonEye = false; // True when binoculars are raised!
    this.vaultTimer = 0;
    this.vaultDir = new THREE.Vector3();

    // Multi-weapon loadout (INSAS 5.56 / L1A1 SLR 7.62 / 9mm Carbine)
    this.weapons = WEAPON_LIST.map((def) => ({
      def,
      ammo: def.magSize,
      reserve: def.reserveDefault,
      unlocked: !def.requiresPickup,
    }));
    this.weaponIndex = 0;

    // Combat & Gunfeel
    this.maxHealth = 100;
    this.health = 100;
    this.dead = false;
    this.dizzyLevel = 0;
    this._limpPhase = 0;
    this._heartbeatTimer = 0;
    this.magSize = this.weapons[0].def.magSize;
    this.ammo = this.weapons[0].ammo;
    this.reserve = this.weapons[0].reserve;
    this.grenades = 3;
    this.maxGrenades = 3;
    this.smokeGrenades = 2;
    this.maxSmokeGrenades = 2;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.muzzleTimer = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.screenShake = 0;
    this.damageFlash = 0;
    this.suppression = 0; // Builds when bullets whiz near Arjun
    this.hitMarker = 0;
    this.hitMarkerHead = false;
    this.walkCycle = 0;
    this.stepTimer = 0;
    this.noiseLevel = 0;
    this.cookingGrenade = false;
    this.cookTime = 0;
    this.throwAnimTimer = 0;
    this.regenDelay = 0;
    this.hitstopTimer = 0;
    this.overrideFov = null;
    this.overrideHideMesh = false;
    this.lookSensScale = 1;
    this.cameraLock = false; // True during cutscenes

    // World hooks
    this.heightAt = () => 0;
    this.obstacles = [];
    this.bounds = { minX: -65, maxX: 65, minZ: -65, maxZ: 65 };
    this.speedMultiplier = 1;
    this.canShoot = true;
    this.onShot = null;
    this.onRocketFire = null; // (origin, dir, weapon) => void for RL-1 Launcher!
    this.onGrenadeThrow = null;
    this.onDamageTaken = null; // (attackerPos) => void for Hit-Direction Arc!
    this.onFootstep = null; // (x, z, yaw, isLeft) => void for snow footprints!
    this._footLeft = false;
    this.onShellEject = null;
    this.onDeath = null;

    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._move = new THREE.Vector3();
    this._camTarget = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._aimOrigin = new THREE.Vector3();
    this._aimDir = new THREE.Vector3();
    this._muzzleWorld = new THREE.Vector3();
  }

  getActiveWeapon() {
    return this.weapons[this.weaponIndex]?.def || WEAPON_LIST[0];
  }

  _syncWeaponToFields() {
    const slot = this.weapons[this.weaponIndex];
    this.magSize = slot.def.magSize;
    this.ammo = slot.ammo;
    this.reserve = slot.reserve;
  }

  rebuildMesh() {
    const pos = this.mesh.position.clone();
    const rot = this.mesh.rotation.clone();
    this.scene.remove(this.mesh);
    this.mesh = createSoldier('arjun', this.getActiveWeapon().id);
    this.mesh.name = 'player-arjun';
    this.mesh.position.copy(pos);
    this.mesh.rotation.copy(rot);
    this.mesh.userData.muzzlePoint.add(this.muzzle);
    this.mesh.userData.muzzlePoint.add(this.muzzleLight);
    this.scene.add(this.mesh);
  }

  switchWeapon(index) {
    if (index < 0 || index >= this.weapons.length || index === this.weaponIndex || this.dead) return;
    if (!this.weapons[index].unlocked) return;
    this.weapons[this.weaponIndex].ammo = this.ammo;
    this.weapons[this.weaponIndex].reserve = this.reserve;
    this.weaponIndex = index;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0.2;
    this._syncWeaponToFields();
    if (this.mesh.userData.swapWeaponModel) {
      this.mesh.userData.swapWeaponModel(this.getActiveWeapon().id);
    }
    this.audio.play('uiClick');
  }

  unlockWeapon(id, ammoTotal = 4) {
    const idx = this.weapons.findIndex((s) => s.def.id === id);
    if (idx < 0) return false;
    const slot = this.weapons[idx];
    slot.unlocked = true;
    slot.ammo = Math.min(slot.def.magSize, ammoTotal);
    slot.reserve = Math.max(slot.reserve, ammoTotal - slot.ammo);
    this.switchWeapon(idx);
    return true;
  }

  configureWorld({
    heightAt,
    obstacles = [],
    bounds = null,
    maxHealth = 100,
    magSize = 20,
    reserve = 80,
    grenades = 3,
  }) {
    this.heightAt = heightAt || (() => 0);
    this.obstacles = obstacles;
    this.bounds = bounds || { minX: -65, maxX: 65, minZ: -65, maxZ: 65 };
    this.maxHealth = maxHealth;
    this.weapons = WEAPON_LIST.map((def, i) => ({
      def,
      ammo: i === 0 ? magSize : def.magSize,
      reserve: i === 0 ? reserve : def.reserveDefault,
      unlocked: !def.requiresPickup,
    }));
    this.weaponIndex = 0;
    this._syncWeaponToFields();
    this.maxGrenades = grenades;
    this.grenades = grenades;
    this.smokeGrenades = 2;
  }

  setVisible(flag) {
    this.mesh.visible = !!flag && !this.overrideHideMesh;
    if (!flag) this.arcLine.visible = false;
  }

  reset({
    x = 0,
    z = 0,
    y = null,
    yaw = 0,
    health = this.maxHealth,
    ammo = this.magSize,
    reserve = this.reserve,
    grenades = this.maxGrenades,
  } = {}) {
    const gy = y !== null ? y : this.heightAt(x, z);
    this.position.set(x, gy, z);
    this.velocity.set(0, 0, 0);
    this.knockback.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0.14;
    this.bodyYaw = yaw + Math.PI;
    this.camDist = 4.6;
    this.grounded = true;
    this.crouching = false;
    this.crouchToggled = false;
    this.prone = false;
    this.proneToggled = false;
    this.carrying = false;
    this.sprinting = false;
    this.aiming = false;
    this.firstPersonEye = false;
    this.vaultTimer = 0;
    this.health = health;
    this.dead = false;
    this.dizzyLevel = 0;
    this._limpPhase = 0;
    this._heartbeatTimer = 0;
    this.weaponIndex = 0;
    this.weapons.forEach((slot, i) => {
      slot.ammo = i === 0 ? ammo : slot.def.magSize;
      slot.reserve = i === 0 ? reserve : slot.def.reserveDefault;
    });
    this._syncWeaponToFields();
    if (this.mesh.userData.swapWeaponModel) {
      this.mesh.userData.swapWeaponModel(this.getActiveWeapon().id);
    }
    this.grenades = grenades;
    this.smokeGrenades = 2;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.muzzleTimer = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.screenShake = 0;
    this.damageFlash = 0;
    this.suppression = 0;
    this.hitMarker = 0;
    this.hitMarkerHead = false;
    this.cookingGrenade = false;
    this.cookTime = 0;
    this.throwAnimTimer = 0;
    this.regenDelay = 0;
    this.hitstopTimer = 0;
    this.overrideFov = null;
    this.overrideHideMesh = false;
    this.lookSensScale = 1;
    this.cameraLock = false;
    this.arcLine.visible = false;

    this.mesh.visible = true;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, this.bodyYaw, 0);
    this.mesh.userData.setPose('idle', 0, 0.1);
    this.updateCamera(0, true);
  }

  getSnapshot() {
    return {
      x: this.position.x,
      y: this.position.y,
      z: this.position.z,
      yaw: this.yaw,
      health: this.health,
      ammo: this.ammo,
      reserve: this.reserve,
      grenades: this.grenades,
    };
  }

  applyKnockback(vec) {
    this.knockback.add(vec);
  }

  addSuppression(amount = 0.45) {
    this.suppression = Math.min(1, this.suppression + amount);
    this.screenShake = Math.min(0.65, this.screenShake + amount * 0.14);
  }

  triggerHitMarker(isHead = false) {
    this.hitMarker = 1;
    this.hitMarkerHead = !!isHead;
    if (isHead) {
      this.hitstopTimer = 0.032; // Crisp COD headshot micro-hitstop
      this.audio.play('headshot');
    } else {
      this.audio.play('hit');
    }
  }

  damage(amount, shake = 0.25, attackerPos = null) {
    if (this.dead) return;
    this.health = Math.max(0, this.health - amount);
    this.damageFlash = Math.min(1, this.damageFlash + 0.65);
    this.suppression = Math.min(1, this.suppression + 0.28);
    this.screenShake = Math.min(0.9, this.screenShake + shake);
    this.regenDelay = 4.2;
    this.mesh.userData.triggerFlinch(0.8);
    if (this.onDamageTaken && attackerPos) this.onDamageTaken(attackerPos);
    this.audio.play('hurt');
    if (this.health <= 0) {
      this.dead = true;
      this.cookingGrenade = false;
      this.arcLine.visible = false;
      this.mesh.rotation.x = -Math.PI / 2.2;
      if (this.onDeath) this.onDeath();
    }
  }

  heal(amount) {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  addAmmo(amount) {
    this.reserve += amount;
    this.weapons[this.weaponIndex].reserve = this.reserve;
    // Also top off secondary guns slightly for convenience
    this.weapons.forEach((slot, i) => {
      if (i !== this.weaponIndex) slot.reserve += Math.round(amount * 0.5);
    });
  }

  addShake(amount) {
    this.screenShake = Math.min(1, this.screenShake + amount);
  }

  startReload() {
    if (this.reloading || this.dead) return false;
    if (this.ammo >= this.magSize || this.reserve <= 0) return false;
    this.reloading = true;
    this.reloadTimer = this.getActiveWeapon().reloadTime;
    this.audio.play('reload');
    return true;
  }

  getAimRay() {
    this.camera.getWorldPosition(this._aimOrigin);
    this.camera.getWorldDirection(this._aimDir);
    return { origin: this._aimOrigin.clone(), direction: this._aimDir.clone() };
  }

  getCenterWorldPos(target = new THREE.Vector3()) {
    const h = this.prone ? 0.36 : this.crouching ? 0.85 : 1.15;
    return target.set(this.position.x, this.position.y + h, this.position.z);
  }

  _findVaultableCover(moveDir) {
    for (const o of this.obstacles) {
      if ((o.h || 1.6) > 1.28) continue;
      const dx = o.x - this.position.x;
      const dz = o.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > o.r + 1.15 || dist < 0.2) continue;
      const dot = (dx * moveDir.x + dz * moveDir.z) / dist;
      if (dot > 0.55) return o;
    }
    return null;
  }

  _computeGrenadeThrow() {
    const ray = this.getAimRay();
    const start = new THREE.Vector3(
      this.position.x + Math.cos(this.yaw) * 0.35,
      this.position.y + 1.52,
      this.position.z - Math.sin(this.yaw) * 0.35
    );
    const speed = 15.5 + Math.min(this.cookTime, 1.0) * 5.5;
    const vel = ray.direction.clone().multiplyScalar(speed);
    vel.y += 4.8;
    return { origin: start, velocity: vel };
  }

  _updateGrenadeArc() {
    if (!this.cookingGrenade) {
      this.arcLine.visible = false;
      return;
    }
    this.arcLine.visible = true;
    const { origin, velocity } = this._computeGrenadeThrow();
    const attr = this.arcLine.geometry.attributes.position;
    const g = -18.5;
    for (let i = 0; i < 22; i++) {
      const t = i * 0.08;
      const px = origin.x + velocity.x * t;
      const py = origin.y + velocity.y * t + 0.5 * g * t * t;
      const pz = origin.z + velocity.z * t;
      const gy = this.heightAt(px, pz) + 0.08;
      attr.setXYZ(i, px, Math.max(py, gy), pz);
    }
    attr.needsUpdate = true;
  }

  update(dt) {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.0);
    this.suppression = Math.max(0, this.suppression - dt * 0.52);
    this.hitMarker = Math.max(0, this.hitMarker - dt * 5.2);
    this.screenShake = Math.max(0, this.screenShake - dt * 2.6);
    this.recoilPitch = Math.max(0, this.recoilPitch - dt * 0.4);
    this.recoilYaw *= Math.pow(0.05, dt);

    // Subtle COD-style breathing recovery behind cover
    if (!this.dead && this.health < this.maxHealth) {
      this.regenDelay -= dt;
      if (this.regenDelay <= 0 && this.suppression < 0.25) {
        this.health = Math.min(this.maxHealth, this.health + dt * 9);
      }
    }

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      const on = this.muzzleTimer > 0;
      this.muzzle.material.opacity = on ? 0.95 : 0;
      this.muzzle.material.rotation = Math.random() * Math.PI;
      this.muzzleLight.intensity = on ? 5.5 : 0;
    }

    if (this.dead) {
      if (!this.cameraLock) this.updateCamera(dt);
      return;
    }

    // Look input (widened vertical range so Arjun can look all the way up at towering Kargil peaks!)
    const look = this.input.consumeLook();
    const sens = (this.aiming ? 0.0017 : 0.0029) * this.lookSensScale;
    this.yaw -= look.dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.dy * sens, -0.78, 1.05);
    if (look.wheel && this.overrideFov === null) {
      this.camDist = THREE.MathUtils.clamp(this.camDist + look.wheel * 0.55, 2.7, 9.0);
    }

    // Subtle ADS sway (reduced when holding Shift breath steady)
    const swayMult = this.aiming ? (this.input.isDown('ShiftLeft') ? 0.25 : 0.7) : 0;
    if (swayMult > 0) {
      const t = performance.now() * 0.001;
      this.yaw += Math.sin(t * 1.1) * 0.00025 * swayMult;
      this.pitch += Math.cos(t * 1.7) * 0.0002 * swayMult;
    }

    // Weapon switching (1: INSAS 5.56, 2: L1A1 SLR 7.62, 3: 9mm Carbine, 4: RL-1 Launcher once picked up!)
    if (this.input.consumeJustPressed('Digit1')) this.switchWeapon(0);
    if (this.input.consumeJustPressed('Digit2')) this.switchWeapon(1);
    if (this.input.consumeJustPressed('Digit3')) this.switchWeapon(2);
    if (this.input.consumeJustPressed('Digit4')) this.switchWeapon(3);

    // Crouch TOGGLE with C; Prone/Crawl TOGGLE with Z (blocked while carrying wounded ally).
    if (this.carrying) {
      this.proneToggled = false;
      this.crouchToggled = false;
      this.input.consumeJustPressed('KeyZ');
      this.input.consumeJustPressed('KeyC');
    } else {
      if (this.input.consumeJustPressed('KeyZ')) {
        this.proneToggled = !this.proneToggled;
        if (this.proneToggled) this.crouchToggled = false;
      }
      if (this.input.consumeJustPressed('KeyC')) {
        this.crouchToggled = !this.crouchToggled;
        if (this.crouchToggled) this.proneToggled = false;
      }
    }
    const wantsSprintKey = this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight');
    if (wantsSprintKey && this.input.getMoveAxes().z > 0.25) {
      this.crouchToggled = false;
      this.proneToggled = false;
    }
    this.prone = !this.carrying && this.proneToggled;
    this.crouching = !this.carrying && !this.prone && (this.crouchToggled || this.input.isDown('ControlLeft'));
    this.aiming = this.input.isAiming();

    // Movement axes
    const axes = this.input.getMoveAxes();
    this._fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this._move.set(0, 0, 0);
    this._move.addScaledVector(this._fwd, axes.z);
    this._move.addScaledVector(this._right, axes.x);

    // Low-health dizziness, heartbeat & struggle to walk!
    const lowHpTarget = !this.dead && this.health > 0 && this.health < 38
      ? THREE.MathUtils.clamp((38 - this.health) / 28, 0, 1)
      : 0;
    this.dizzyLevel += (lowHpTarget - this.dizzyLevel) * Math.min(1, dt * 3.5);
    if (this.dizzyLevel > 0.12 && !this.dead) {
      this._heartbeatTimer -= dt;
      if (this._heartbeatTimer <= 0) {
        this.audio.play('heartbeat');
        this._heartbeatTimer = THREE.MathUtils.lerp(1.35, 0.72, this.dizzyLevel);
      }
    }

    const isMoving = this._move.lengthSq() > 0.01;
    this.sprinting =
      isMoving &&
      !this.carrying &&
      !this.prone &&
      !this.crouching &&
      !this.aiming &&
      !this.cookingGrenade &&
      this.health >= 24 &&
      (this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight')) &&
      axes.z > 0.2;

    let baseSpeed = 5.4;
    if (this.carrying) baseSpeed = 3.55;
    else if (this.prone) baseSpeed = 1.65;
    else if (this.crouching) baseSpeed = 2.9;
    else if (this.aiming) baseSpeed = 3.5;
    else if (this.sprinting) baseSpeed = 8.6;
    if (this.dizzyLevel > 0.08 && isMoving) {
      this._limpPhase += dt * (4.4 + this.dizzyLevel * 1.4);
      const stagger = 0.74 + Math.sin(this._limpPhase) * 0.14; // Uneven struggling gait!
      baseSpeed *= THREE.MathUtils.lerp(1.0, stagger, this.dizzyLevel);
    }
    baseSpeed *= this.speedMultiplier;

    // Cover vaulting active
    if (this.vaultTimer > 0) {
      this.vaultTimer -= dt;
      this.position.x += this.vaultDir.x * 7.2 * dt;
      this.position.z += this.vaultDir.z * 7.2 * dt;
      this.position.y = Math.max(this.heightAt(this.position.x, this.position.z) + 0.65 * Math.sin((this.vaultTimer / 0.28) * Math.PI), this.position.y);
    } else {
      if (isMoving) {
        const hNow = this.heightAt(this.position.x, this.position.z);
        const hAhead = this.heightAt(this.position.x + this._move.x * 0.8, this.position.z + this._move.z * 0.8);
        const slope = (hAhead - hNow) / 0.8;
        if (slope > 0.35) {
          baseSpeed *= THREE.MathUtils.clamp(1 - (slope - 0.35) * 0.55, 0.38, 1);
        }
        this.position.x += this._move.x * baseSpeed * dt;
        this.position.z += this._move.z * baseSpeed * dt;
      }

      // Apply explosion knockback
      if (this.knockback.lengthSq() > 0.01) {
        this.position.addScaledVector(this.knockback, dt);
        this.knockback.multiplyScalar(Math.pow(0.01, dt));
      }

      // Circle obstacle collisions
      const pRadius = 0.42;
      for (let i = 0; i < this.obstacles.length; i++) {
        const o = this.obstacles[i];
        if (o.isRoof) continue;
        if (o.h !== undefined && this.position.y > (o.y || 0) + o.h) continue;
        const dx = this.position.x - o.x;
        const dz = this.position.z - o.z;
        const minD = pRadius + o.r;
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD) {
          const d = Math.sqrt(dSq) || 0.001;
          const push = minD - d;
          this.position.x += (dx / d) * push;
          this.position.z += (dz / d) * push;
        }
      }

      // Jump or vault low sandbag cover!
      const groundY = this.heightAt(this.position.x, this.position.z);
      if (this.grounded && this.input.consumeJustPressed('Space')) {
        if (this.crouching || this.prone) {
          this.crouchToggled = false;
          this.proneToggled = false;
          this.crouching = false;
          this.prone = false;
        }
        const vaultObj = isMoving ? this._findVaultableCover(this._move) : null;
        if (vaultObj) {
          this.vaultTimer = 0.28;
          this.vaultDir.copy(this._move).normalize();
          this.audio.play('vault');
        } else {
          this.velocity.y = 7.4;
          this.grounded = false;
        }
      }
      this.velocity.y -= GRAVITY * dt;
      this.position.y += this.velocity.y * dt;
      if (this.position.y <= groundY) {
        this.position.y = groundY;
        this.velocity.y = 0;
        this.grounded = true;
      }
    }

    // Clamp to chapter bounds
    this.position.x = THREE.MathUtils.clamp(this.position.x, this.bounds.minX, this.bounds.maxX);
    this.position.z = THREE.MathUtils.clamp(this.position.z, this.bounds.minZ, this.bounds.maxZ);

    // Facing & articulated animation pose
    const targetYaw =
      this.aiming || this.fireCooldown > 0.02 || this.cookingGrenade
        ? this.yaw + Math.PI
        : isMoving
        ? Math.atan2(this._move.x, this._move.z)
        : this.bodyYaw;
    let diff = targetYaw - this.bodyYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.bodyYaw += diff * Math.min(1, dt * 12);

    this.mesh.visible = !this.overrideHideMesh;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, this.bodyYaw, 0);

    if (this.throwAnimTimer > 0) this.throwAnimTimer -= dt;
    const isRocket = !!this.getActiveWeapon().isRocket;
    let pose = 'idle';
    if (isRocket && !this.prone) pose = 'shoulderLauncher';
    else if (this.throwAnimTimer > 0) pose = 'throw';
    else if (this.reloading) pose = 'reload';
    else if (this.prone) pose = isMoving ? 'proneCrawl' : 'prone';
    else if (this.crouching) pose = this.aiming ? 'crouchAim' : 'crouch';
    else if (this.aiming) pose = 'aim';
    else if (this.sprinting) pose = 'sprint';
    else if (isMoving) pose = 'walk';

    if (isMoving && this.grounded) {
      const rate = this.prone ? 0.52 : this.sprinting ? 1.5 : this.crouching ? 0.65 : 1.0;
      this.walkCycle += dt * rate;
      this.stepTimer -= dt * rate;
      if (this.stepTimer <= 0) {
        this.audio.play('step');
        if (this.onFootstep && !this.prone) {
          this._footLeft = !this._footLeft;
          this.onFootstep(this.position.x, this.position.z, this.bodyYaw, this._footLeft);
        }
        this.stepTimer = 0.4;
      }
    } else {
      this.walkCycle += dt * 0.5;
      this.stepTimer = 0.1;
    }
    this.mesh.userData.setPose(pose, this.walkCycle, dt);
    // Hard-enforce weapon visibility every frame so RL-1 Launcher ALWAYS replaces rifle on shoulder!
    const parts = this.mesh.userData.parts;
    if (parts?.launcher) {
      parts.launcher.visible = isRocket;
      if (parts.rifle) parts.rifle.visible = !isRocket;
    }

    const targetNoise = !isMoving ? 0.05 : this.prone ? 0.09 : this.crouching ? 0.18 : this.sprinting ? 0.92 : 0.48;
    this.noiseLevel += (targetNoise - this.noiseLevel) * Math.min(1, dt * 6);

    // Smoke grenade quick-toss (T)
    if (this.input.consumeJustPressed('KeyT') && this.smokeGrenades > 0 && this.canShoot) {
      this.smokeGrenades -= 1;
      this.throwAnimTimer = 0.35;
      const { origin, velocity } = this._computeGrenadeThrow();
      if (this.onGrenadeThrow) {
        this.onGrenadeThrow({ origin, velocity, fuse: 1.4, kind: 'smoke' });
      }
    }

    // Grenade cook & release (G)
    const gHeld = this.input.isDown('KeyG');
    if (gHeld && this.grenades > 0 && this.canShoot) {
      if (!this.cookingGrenade) {
        this.cookingGrenade = true;
        this.cookTime = 0;
        this.audio.play('grenadePin');
      }
      this.cookTime += dt;
      if (this.cookTime >= 2.15) {
        this._releaseGrenade();
      }
    } else if (this.cookingGrenade && !gHeld) {
      this._releaseGrenade();
    }
    this._updateGrenadeArc();

    // Reloading & firing
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.input.consumeJustPressed('KeyR')) this.startReload();
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const needed = this.magSize - this.ammo;
        const take = Math.min(needed, this.reserve);
        this.ammo += take;
        this.reserve -= take;
        this.weapons[this.weaponIndex].ammo = this.ammo;
        this.weapons[this.weaponIndex].reserve = this.reserve;
        this.reloading = false;
      }
    }

    const wantsShot = this.input.consumeShot() || this.input.isFiringHeld();
    if (wantsShot && this.canShoot && !this.carrying && !this.cookingGrenade && !this.reloading && this.fireCooldown <= 0) {
      this._tryShoot();
    }

    if (!this.cameraLock) this.updateCamera(dt);
  }

  _releaseGrenade() {
    this.cookingGrenade = false;
    this.arcLine.visible = false;
    if (this.grenades <= 0) return;
    this.grenades -= 1;
    this.throwAnimTimer = 0.35;
    const { origin, velocity } = this._computeGrenadeThrow();
    const fuse = Math.max(0.65, 2.5 - this.cookTime * 0.65);
    this.cookTime = 0;
    if (this.onGrenadeThrow) {
      this.onGrenadeThrow({ origin, velocity, fuse });
    }
  }

  _tryShoot() {
    if (this.ammo <= 0) {
      this.fireCooldown = 0.25;
      this.audio.play('dryFire');
      if (this.reserve > 0) this.startReload();
      return;
    }
    const wep = this.getActiveWeapon();
    this.ammo -= 1;
    this.weapons[this.weaponIndex].ammo = this.ammo;
    this.fireCooldown = wep.fireRate;
    this.muzzleTimer = 0.055;
    this.recoilPitch = Math.min(0.14, this.recoilPitch + (this.aiming ? wep.recoilPitch : wep.recoilPitch * 1.45));
    this.recoilYaw += (Math.random() - 0.5) * (this.aiming ? wep.recoilYaw : wep.recoilYaw * 1.7);
    this.screenShake = Math.min(0.5, this.screenShake + 0.045);
    this.noiseLevel = 1.0;

    this.bodyYaw = this.yaw + Math.PI;
    this.mesh.rotation.y = this.bodyYaw;
    this.audio.play(wep.sfx || 'shot');

    if (this.onShellEject) {
      const ejectPos = new THREE.Vector3();
      this.mesh.userData.muzzlePoint.getWorldPosition(ejectPos);
      this.onShellEject(ejectPos, this._right.clone());
    }

    if (wep.isRocket) {
      const ray = this.getAimRay();
      const originNode = this.mesh.userData.parts?.launcherMuzzle || this.mesh.userData.muzzlePoint;
      originNode.getWorldPosition(this._muzzleWorld);
      if (this.onRocketFire) this.onRocketFire(this._muzzleWorld.clone(), ray.direction.clone(), wep);
      return;
    }

    if (this.onShot) {
      const ray = this.getAimRay();
      const spread = this.aiming ? wep.adsSpread : wep.hipSpread;
      ray.direction.x += (Math.random() - 0.5) * spread;
      ray.direction.y += (Math.random() - 0.5) * spread;
      ray.direction.z += (Math.random() - 0.5) * spread;
      ray.direction.normalize();
      this.mesh.userData.muzzlePoint.getWorldPosition(this._muzzleWorld);
      this.onShot(ray.origin, ray.direction, this._muzzleWorld.clone(), wep);
    }
  }

  updateCamera(dt, instant = false) {
    const wep = this.getActiveWeapon();
    const headHeight = this.prone ? 0.62 : this.crouching ? 1.24 : 1.64;
    const targetFov =
      this.overrideFov !== null
        ? this.overrideFov
        : this.aiming
        ? wep.adsFov
        : this.sprinting
        ? 65
        : 58;

    this.camera.fov += (targetFov - this.camera.fov) * (instant ? 1 : Math.min(1, dt * 11));
    this.camera.updateProjectionMatrix();

    const effPitch = this.pitch - this.recoilPitch;
    const effYaw = this.yaw + this.recoilYaw;
    const fwdX = -Math.sin(effYaw);
    const fwdZ = -Math.cos(effYaw);

    // First-person eye view when binoculars are raised (never clips behind helmet!)
    if (this.firstPersonEye) {
      this._camPos.set(
        this.position.x + fwdX * 0.25,
        this.position.y + headHeight,
        this.position.z + fwdZ * 0.25
      );
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(
        this._camPos.x + fwdX * 50,
        this._camPos.y - Math.sin(effPitch) * 32,
        this._camPos.z + fwdZ * 50
      );
      return;
    }

    const desiredDist = this.aiming ? 2.25 : this.camDist;
    const shoulder = this.aiming ? 0.68 : 0.48;
    const horiz = Math.cos(effPitch) * desiredDist;
    const vert = Math.sin(effPitch) * desiredDist;

    const rightX = Math.cos(effYaw);
    const rightZ = -Math.sin(effYaw);

    const bob =
      this.grounded && !this.aiming && this.input.getMoveAxes().z !== 0
        ? Math.sin(this.walkCycle * (this.sprinting ? 11.5 : 7.0)) * (this.sprinting ? 0.055 : 0.025)
        : 0;

    this._camTarget.set(
      this.position.x + rightX * shoulder,
      this.position.y + headHeight + bob,
      this.position.z + rightZ * shoulder
    );

    const sx = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake * 0.25 : 0;
    const sy = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake * 0.25 : 0;

    this._camPos.set(
      this._camTarget.x - fwdX * horiz + sx,
      this._camTarget.y + vert + 0.34 + sy,
      this._camTarget.z - fwdZ * horiz
    );

    const camGround = this.heightAt(this._camPos.x, this._camPos.z) + 0.65;
    if (this._camPos.y < camGround) this._camPos.y = camGround;

    if (instant) this.camera.position.copy(this._camPos);
    else this.camera.position.lerp(this._camPos, Math.min(1, dt * 16));

    const lookAtPoint = this._camTarget
      .clone()
      .addScaledVector(new THREE.Vector3(fwdX, -Math.sin(effPitch) * 0.65, fwdZ), 18);
    if (this.dizzyLevel > 0.04) {
      const swayT = this.walkCycle * 1.1 + performance.now() * 0.0022;
      lookAtPoint.x += Math.sin(swayT * 1.25) * 1.45 * this.dizzyLevel;
      lookAtPoint.y += Math.cos(swayT * 0.92) * 0.85 * this.dizzyLevel;
    }
    this.camera.lookAt(lookAtPoint);
    if (this.dizzyLevel > 0.04) {
      const swayT = performance.now() * 0.0018;
      this.camera.rotation.z += Math.sin(swayT) * 0.068 * this.dizzyLevel;
    }
  }
}
