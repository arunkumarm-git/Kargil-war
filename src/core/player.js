/* Third-person player controller for Sepoy Arjun Singh.
   Handles movement, terrain-following, slope damping, cover collision, jump/crouch,
   camera-relative aim/shoot/reload, footsteps, and clean checkpoint reset. */
import { THREE } from './three-global.js';
import { createSoldier } from './model-loader.js';

const GRAVITY = 22;

export class PlayerController {
  constructor(scene, camera, input, audio) {
    this.scene = scene;
    this.camera = camera;
    this.input = input;
    this.audio = audio;

    this.mesh = createSoldier('arjun');
    this.mesh.name = 'player-arjun';
    this.scene.add(this.mesh);

    // Muzzle flash sprite/mesh attached near rifle barrel
    this.muzzle = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd175, transparent: true, opacity: 0 })
    );
    this.muzzle.position.set(0.08, 1.16, 1.05);
    this.mesh.add(this.muzzle);

    // State
    this.position = new THREE.Vector3(0, 0, 0);
    this.velocity = new THREE.Vector3();
    this.yaw = 0; // Camera horizontal angle (0 looks toward -Z)
    this.pitch = 0.14; // Vertical angle
    this.bodyYaw = Math.PI; // Soldier +Z facing angle
    this.camDist = 4.6;
    this.grounded = true;
    this.crouching = false;
    this.sprinting = false;
    this.aiming = false;

    // Health & Combat
    this.maxHealth = 100;
    this.health = 100;
    this.dead = false;
    this.magSize = 20;
    this.ammo = 20;
    this.reserve = 120;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.muzzleTimer = 0;
    this.recoilPitch = 0;
    this.screenShake = 0;
    this.damageFlash = 0;
    this.hitMarker = 0;
    this.walkCycle = 0;
    this.stepTimer = 0;
    this.noiseLevel = 0; // Exposed for Chapter 3 stealth meter

    // World hooks set by active chapter
    this.heightAt = () => 0;
    this.obstacles = []; // [{ x, z, r, h }]
    this.bounds = { minX: -65, maxX: 65, minZ: -65, maxZ: 65 };
    this.speedMultiplier = 1;
    this.canShoot = true;
    this.onShot = null; // (origin, dir) => hitResult
    this.onDeath = null;

    // Scratch vectors
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._move = new THREE.Vector3();
    this._camTarget = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._aimOrigin = new THREE.Vector3();
    this._aimDir = new THREE.Vector3();
    this._raycaster = new THREE.Raycaster();
  }

  configureWorld({ heightAt, obstacles = [], bounds = null, maxHealth = 100, magSize = 20, reserve = 120 }) {
    this.heightAt = heightAt || (() => 0);
    this.obstacles = obstacles;
    this.bounds = bounds || { minX: -65, maxX: 65, minZ: -65, maxZ: 65 };
    this.maxHealth = maxHealth;
    this.magSize = magSize;
    this.reserve = reserve;
  }

  setVisible(flag) {
    this.mesh.visible = !!flag;
  }

  reset({ x = 0, z = 0, y = null, yaw = 0, health = this.maxHealth, ammo = this.magSize, reserve = this.reserve } = {}) {
    const groundY = y !== null ? y : this.heightAt(x, z);
    this.position.set(x, groundY, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0.14;
    this.bodyYaw = yaw + Math.PI;
    this.camDist = 4.6;
    this.grounded = true;
    this.crouching = false;
    this.sprinting = false;
    this.aiming = false;
    this.health = health;
    this.dead = false;
    this.ammo = ammo;
    this.reserve = reserve;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.muzzleTimer = 0;
    this.recoilPitch = 0;
    this.screenShake = 0;
    this.damageFlash = 0;
    this.hitMarker = 0;
    this.walkCycle = 0;
    this.noiseLevel = 0;
    this.mesh.visible = true;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, this.bodyYaw, 0);
    this.mesh.scale.set(1, 1, 1);
    this.mesh.userData.walk(0);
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
    };
  }

  damage(amount, shake = 0.25) {
    if (this.dead) return;
    this.health = Math.max(0, this.health - amount);
    this.damageFlash = Math.min(1, this.damageFlash + 0.65);
    this.screenShake = Math.min(0.8, this.screenShake + shake);
    this.audio.play('hurt');
    if (this.health <= 0) {
      this.dead = true;
      this.mesh.rotation.x = -Math.PI / 2.2;
      if (this.onDeath) this.onDeath();
    }
  }

  heal(amount) {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  addAmmo(amount) {
    this.reserve += amount;
  }

  addShake(amount) {
    this.screenShake = Math.min(1, this.screenShake + amount);
  }

  startReload() {
    if (this.reloading || this.dead) return false;
    if (this.ammo >= this.magSize || this.reserve <= 0) return false;
    this.reloading = true;
    this.reloadTimer = 1.25;
    this.audio.play('reload');
    return true;
  }

  getAimRay() {
    this.camera.getWorldPosition(this._aimOrigin);
    this.camera.getWorldDirection(this._aimDir);
    return { origin: this._aimOrigin.clone(), direction: this._aimDir.clone() };
  }

  getCenterWorldPos(target = new THREE.Vector3()) {
    return target.set(this.position.x, this.position.y + (this.crouching ? 0.85 : 1.15), this.position.z);
  }

  update(dt) {
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.1);
    this.hitMarker = Math.max(0, this.hitMarker - dt * 5.0);
    this.screenShake = Math.max(0, this.screenShake - dt * 2.4);
    this.recoilPitch = Math.max(0, this.recoilPitch - dt * 0.45);

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      this.muzzle.material.opacity = this.muzzleTimer > 0 ? 0.95 : 0;
    }

    if (this.dead) {
      this.updateCamera(dt);
      return;
    }

    // Look input
    const look = this.input.consumeLook();
    const sens = this.aiming ? 0.0018 : 0.0029;
    this.yaw -= look.dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.dy * sens, -0.35, 0.92);
    if (look.wheel) {
      this.camDist = THREE.MathUtils.clamp(this.camDist + look.wheel * 0.55, 2.8, 9.0);
    }

    // Stance
    this.crouching = this.input.isDown('KeyC') || this.input.isDown('ControlLeft');
    this.aiming = this.input.isAiming();

    // Movement axes relative to camera yaw
    const axes = this.input.getMoveAxes();
    this._fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this._move.set(0, 0, 0);
    this._move.addScaledVector(this._fwd, axes.z);
    this._move.addScaledVector(this._right, axes.x);

    const isMoving = this._move.lengthSq() > 0.01;
    this.sprinting =
      isMoving &&
      !this.crouching &&
      !this.aiming &&
      (this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight')) &&
      axes.z > 0.2;

    let baseSpeed = 5.4;
    if (this.crouching) baseSpeed = 2.8;
    else if (this.aiming) baseSpeed = 3.4;
    else if (this.sprinting) baseSpeed = 8.4;
    baseSpeed *= this.speedMultiplier;

    // Gentle slope slowdown when climbing uphill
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

    // Clamp to chapter bounds
    this.position.x = THREE.MathUtils.clamp(this.position.x, this.bounds.minX, this.bounds.maxX);
    this.position.z = THREE.MathUtils.clamp(this.position.z, this.bounds.minZ, this.bounds.maxZ);

    // Resolve circle obstacle collisions (bunkers, boulders, trucks, crates)
    const pRadius = 0.42;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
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

    // Vertical physics + ground follow
    const groundY = this.heightAt(this.position.x, this.position.z);
    if (this.grounded && this.input.consumeJustPressed('Space') && !this.crouching) {
      this.velocity.y = 7.4;
      this.grounded = false;
    }
    this.velocity.y -= GRAVITY * dt;
    this.position.y += this.velocity.y * dt;
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      this.velocity.y = 0;
      this.grounded = true;
    }

    // Soldier facing & crouch visual
    const targetYaw =
      this.aiming || this.fireCooldown > 0.02
        ? this.yaw + Math.PI
        : isMoving
        ? Math.atan2(this._move.x, this._move.z)
        : this.bodyYaw;
    let diff = targetYaw - this.bodyYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.bodyYaw += diff * Math.min(1, dt * 12);

    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, this.bodyYaw, 0);
    const targetScaleY = this.crouching ? 0.76 : 1;
    this.mesh.scale.y += (targetScaleY - this.mesh.scale.y) * Math.min(1, dt * 12);

    // Walk animation + footsteps
    if (isMoving && this.grounded) {
      const rate = this.sprinting ? 1.55 : this.crouching ? 0.55 : 1.0;
      this.walkCycle += dt * rate;
      this.mesh.userData.walk(this.walkCycle);
      this.stepTimer -= dt * rate;
      if (this.stepTimer <= 0) {
        this.audio.play('step');
        this.stepTimer = 0.42;
      }
    } else {
      this.mesh.userData.walk(0);
      this.stepTimer = 0.1;
    }

    // Noise level for stealth systems
    const targetNoise = !isMoving ? 0.05 : this.crouching ? 0.18 : this.sprinting ? 0.92 : 0.48;
    this.noiseLevel += (targetNoise - this.noiseLevel) * Math.min(1, dt * 6);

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
        this.reloading = false;
      }
    }

    const wantsShot = this.input.consumeShot() || this.input.isFiringHeld();
    if (wantsShot && this.canShoot && !this.reloading && this.fireCooldown <= 0) {
      this._tryShoot();
    }

    this.updateCamera(dt);
  }

  _tryShoot() {
    if (this.ammo <= 0) {
      this.fireCooldown = 0.25;
      this.audio.play('dryFire');
      if (this.reserve > 0) this.startReload();
      return;
    }
    this.ammo -= 1;
    this.fireCooldown = 0.19;
    this.muzzleTimer = 0.06;
    this.recoilPitch = Math.min(0.08, this.recoilPitch + 0.022);
    this.screenShake = Math.min(0.4, this.screenShake + 0.045);
    this.noiseLevel = 1.0;

    // Face aim direction immediately for accurate muzzle origin
    this.bodyYaw = this.yaw + Math.PI;
    this.mesh.rotation.y = this.bodyYaw;
    this.audio.play('shot');

    if (this.onShot) {
      const ray = this.getAimRay();
      const muzzlePos = new THREE.Vector3();
      this.muzzle.getWorldPosition(muzzlePos);
      const hit = this.onShot(ray.origin, ray.direction, muzzlePos);
      if (hit && hit.hitEnemy) {
        this.hitMarker = 1;
        this.audio.play('hit');
      }
    }
  }

  updateCamera(dt, instant = false) {
    const desiredDist = this.aiming ? 2.45 : this.camDist;
    const shoulder = this.aiming ? 0.62 : 0.45;
    const headHeight = this.crouching ? 1.25 : 1.62;
    const targetFov = this.aiming ? 42 : this.sprinting ? 64 : 58;

    this.camera.fov += (targetFov - this.camera.fov) * (instant ? 1 : Math.min(1, dt * 10));
    this.camera.updateProjectionMatrix();

    const effPitch = this.pitch - this.recoilPitch;
    const horiz = Math.cos(effPitch) * desiredDist;
    const vert = Math.sin(effPitch) * desiredDist;

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    this._camTarget.set(
      this.position.x + rightX * shoulder,
      this.position.y + headHeight,
      this.position.z + rightZ * shoulder
    );

    const sx = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake * 0.25 : 0;
    const sy = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake * 0.25 : 0;

    this._camPos.set(
      this._camTarget.x - fwdX * horiz + sx,
      this._camTarget.y + vert + 0.35 + sy,
      this._camTarget.z - fwdZ * horiz
    );

    // Keep camera above terrain
    const camGround = this.heightAt(this._camPos.x, this._camPos.z) + 0.65;
    if (this._camPos.y < camGround) this._camPos.y = camGround;

    if (instant) {
      this.camera.position.copy(this._camPos);
    } else {
      this.camera.position.lerp(this._camPos, Math.min(1, dt * 16));
    }

    const lookAtPoint = this._camTarget
      .clone()
      .addScaledVector(new THREE.Vector3(fwdX, -Math.sin(effPitch) * 0.65, fwdZ), 18);
    this.camera.lookAt(lookAtPoint);
  }
}
