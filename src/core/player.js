/* Upgraded third-person player controller for Sepoy Arjun Singh.
   COD-style feel: ADS + sway, learnable recoil with bloom, brass shell ejection,
   cooked frag grenades (G) with arc preview, suppression flinch and clean checkpoint reset.
   Movement has momentum, steep slopes slide, falls hurt, low cover is vaulted, and the
   camera swaps shoulder, leans and stays out of solid objects. How the camera reacts to shots, blasts
   and footsteps is in camera-feel.js. */
import { THREE } from './three-global.js';
import { CameraFeel } from './camera-feel.js';
import { Heart } from './heart.js';
import { createSoldier } from './model-loader.js';
import { Ragdoll } from './ragdoll.js';
import { WEAPON_LIST } from './weapons.js';
import { setSoldierGround } from './soldier-rig.js';

const GRAVITY = 22;
const STEP_SNAP = 0.12; // Height difference always treated as still standing on the ground
const MAX_STICK_SLOPE = 1.8; // Steepest descent (rise/run) Arjun's feet follow before he is falling
const COYOTE_TIME = 0.1; // Grace period to still jump just after leaving an edge
const BODY_RADIUS = 0.42;
const VAULT_HEIGHT = 1.28;
const SLIDE_SLOPE = 1.3; // Rise/run (about 52 degrees) where boots start to slip
const SAFE_LANDING = 12; // m/s, a drop of about 3.3 m
const FALL_DAMAGE = 9; // Health lost per m/s above that
const CAMERA_MARGIN = 0.22;
const SWIM_IN = 1.35; // Water deeper than this lifts him off his feet
const SWIM_OUT = 1.15; // He stands again once it is shallower than this
const FLOAT_DEPTH = 1.42; // How far his feet hang below the surface
const TAP_MEMORY = 0.15; // A click this long before the weapon is ready still fires
const READY_TIME = 1.2; // How long he keeps the rifle shouldered after a shot
const THROW_TIME = 0.45;
// How far through a reload each part is heard. They go with reloadStage() in soldier-rig.js
const RELOAD_CUES = [[0.15, 'magOut'], [0.67, 'magIn'], [0.8, 'boltBack'], [0.88, 'boltHome']];
const ARC_DOTS = 26;
const GRENADE_GRAVITY = -18.5; // As in physics.js
const GLIDE_REACH = 16; // From farther than this the camera cuts out of a cutscene instead of gliding

const { clamp, lerp } = THREE.MathUtils;
const smooth = (x) => x * x * (3 - 2 * x);

export class PlayerController {
  constructor(scene, camera, input, audio) {
    this.scene = scene;
    this.camera = camera;
    this.input = input;
    this.audio = audio;

    this.mesh = createSoldier('arjun', 'insas');
    this.mesh.name = 'player-arjun';
    this.scene.add(this.mesh);

    this.particles = null; // Set by the chapter manager
    this.feel = new CameraFeel();
    this.heart = new Heart(audio); // Run by the chapter manager, because it beats in scenes too

    // Where a grenade would go: a row of dots that keep their size on screen
    this.arc = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.1, 1.5), transparent: true, opacity: 0.85, depthWrite: false, fog: false }),
      ARC_DOTS
    );
    this.arc.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    this.scene.add(this.arc);

    // State
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.knockback = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0.1;
    this.bodyYaw = Math.PI;
    this.camDist = 4; // The mouse wheel changes it
    this.grounded = true;
    this.coyoteTimer = 0;
    this.crouching = false;
    this.crouchToggled = false;
    this.prone = false;
    this.proneToggled = false;
    this.carrying = false; // True when carrying a wounded soldier
    this.swimming = false;
    this.towing = false; // Pulling a casualty through the water
    this._flow = { x: 0, z: 0 };
    this.sprinting = false;
    this.aiming = false;
    this.aim = 0; // How far the rifle and camera have come up to aim, 0 to 1
    this._raise = 0;
    this.firstPersonEye = false; // True when binoculars are raised!
    this.vault = null; // The vault in progress, see _planVault
    this.slide = new THREE.Vector3(); // Slipping down a steep slope
    this.airTime = 0;
    this.landing = 0; // 1 right after a heavy landing, fades to 0
    this.lean = 0; // -1 left to 1 right
    this.shoulderSide = 1; // 1 = camera over the right shoulder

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
    this._resetRecoil();
    this.screenShake = 0;
    this.damageFlash = 0;
    this.shock = 0; // 1 right after a blast close by, fades to 0
    this.suppression = 0; // Builds when bullets whiz near Arjun
    this.hits = { count: 0, head: false, killed: false }; // His latest hit, for the marker on screen
    this.ragdoll = null; // His own body once he has fallen
    this.fallTime = 0;
    this._tap = 0; // Seconds for which a click is still remembered
    this._reloadCue = 0; // Which of RELOAD_CUES comes next
    this.walkCycle = 0;
    this._gaitHalf = 0;
    this.noiseLevel = 0;
    this.cookingGrenade = false;
    this.cookTime = 0;
    this.throwAnimTimer = 0;
    this.regenDelay = 0;
    this.overrideFov = null;
    this.overrideHideMesh = false;
    this.lookSensScale = 1;
    this.lookSettings = { sens: 1, aimSens: 1, fov: 90, shake: 1, invertY: false }; // Player preferences (settings.js)
    this.cameraLock = false; // True during cutscenes

    // World hooks
    this.heightAt = () => 0;
    this.water = null; // { levelAt(x, z), flowAt(x, z, out), bedAt?(x, z), onSplash?(x, y, z, size) }
    this.obstacles = [];
    this.bounds = { minX: -65, maxX: 65, minZ: -65, maxZ: 65 };
    this.speedMultiplier = 1;
    this.canShoot = true;
    this.onShot = null;
    this.onRocketFire = null; // (origin, dir, weapon) => void for Carl Gustaf launcher!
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
    this._camHead = new THREE.Vector3();
    this._ear = new THREE.Vector3();
    this._pivot = new THREE.Vector3(); // Smoothed point the camera orbits
    this._cam = { eye: 1.64, dist: 4, shoulder: 1, clear: 1, sideClear: 1, lift: 0, run: 0, fixed: 0, fixedFov: 58 }; // Smoothed values
    this._glide = { left: 0, fresh: false, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 58 }; // Out of a cutscene
    this._look = new THREE.Vector3();
    this._aimOrigin = new THREE.Vector3();
    this._aimDir = new THREE.Vector3();
    this._muzzleWorld = new THREE.Vector3();
  }

  /* recoilPitch/Yaw are what the camera shows; they chase the goal, which settles between shots. */
  _resetRecoil() {
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this._recoilGoal = { pitch: 0, yaw: 0 };
    this._sinceShot = 9;
    this._burst = 0; // Shots in the current burst
    this.bloom = 0; // Loss of accuracy from sustained fire, 0 to 1
    this.kick = 0; // Rifle driven back into the shoulder, 1 at the shot
  }

  _updateRecoil(dt) {
    const g = this._recoilGoal;
    this._sinceShot += dt;
    const settle = Math.exp(-dt * (this._sinceShot > 0.08 ? 9 : 3)); // Holds for a moment, then comes back down
    g.pitch *= settle;
    g.yaw *= settle;
    const chase = 1 - Math.exp(-dt * 38);
    this.recoilPitch += (g.pitch - this.recoilPitch) * chase;
    this.recoilYaw += (g.yaw - this.recoilYaw) * chase;
    this.bloom = Math.max(0, this.bloom - dt * 2.2);
    this.kick *= Math.exp(-dt * 16);
  }

  _addRecoil(wep) {
    if (this._sinceShot > 0.35) this._burst = 0;
    this._sinceShot = 0;
    const hold = (this.prone ? 0.55 : this.crouching ? 0.78 : 1) * (this.aiming ? 1 : 1.4);
    const up = wep.recoilPitch * hold * (0.9 + Math.random() * 0.2);
    // Drifts one way, then the other, so a burst can be learned and corrected
    const drift = Math.sin(this._burst * 0.8 + 0.6) * 0.7 + (Math.random() - 0.5) * 0.8;
    const g = this._recoilGoal;
    g.pitch = Math.min(0.12, g.pitch + up);
    g.yaw += wep.recoilYaw * hold * drift;
    this.pitch = Math.max(-0.78, this.pitch - up * 0.15); // A little climb stays; pull down to correct it
    this._burst += 1;
    this.bloom = Math.min(1, this.bloom + 0.1 + wep.recoilPitch * 3);
    this.kick = 1;
    this.feel.shot(wep.recoilPitch * hold);
  }

  /* How far off a round can go to each side, in radians. The crosshair shows the same. */
  get spread() {
    const wep = this.getActiveWeapon();
    const pace = Math.hypot(this.velocity.x, this.velocity.z);
    return lerp(wep.hipSpread, wep.adsSpread, this.aim) * 0.5
      * (1 + this.bloom * 1.5)
      * (this.prone ? 0.6 : this.crouching ? 0.8 : 1)
      * (1 + 0.4 * clamp(pace - 0.5, 0, 1));
  }

  /* Where he hears from. */
  get ear() {
    return this._ear.set(this.position.x, this.position.y + this._cam.eye, this.position.z);
  }

  /* Rifle shouldered: while he aims and for a moment after each shot. */
  get shouldered() {
    return this.aiming || this._sinceShot < READY_TIME;
  }

  /* Up-and-down view from the setting, which is the usual side-to-side angle on a 16:9 screen. */
  get openFov() {
    return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad((this.lookSettings.fov || 90) / 2)) * (9 / 16)));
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

  /* outfit: any soldier-rig outfit, e.g. 'disguise'. Whoever changes it changes it back to 'arjun'. */
  rebuildMesh(outfit = 'arjun') {
    const pos = this.mesh.position.clone();
    const rot = this.mesh.rotation.clone();
    this.ragdoll = null;
    this.scene.remove(this.mesh);
    this.mesh = createSoldier(outfit, this.getActiveWeapon().id);
    this.mesh.name = 'player-arjun';
    this.mesh.position.copy(pos);
    this.mesh.rotation.copy(rot);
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
    this.audio.play('weaponSwap');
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
    water = null,
  }) {
    this.heightAt = heightAt || (() => 0);
    this.water = water;
    this.swimming = false;
    this.towing = false;
    setSoldierGround(this.heightAt);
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
    if (!flag) this.arc.visible = false;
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
    this.pitch = 0.1;
    this.bodyYaw = yaw + Math.PI;
    this.grounded = true;
    this.coyoteTimer = 0;
    this.crouching = false;
    this.crouchToggled = false;
    this.prone = false;
    this.proneToggled = false;
    this.carrying = false;
    this.swimming = false;
    this.towing = false;
    this.sprinting = false;
    this.aiming = false;
    this.aim = this._raise = 0;
    this.firstPersonEye = false;
    this.vault = null;
    this.slide.set(0, 0, 0);
    this.airTime = 0;
    this.landing = 0;
    this.lean = 0;
    this.health = health;
    this.dead = false;
    this._standUp();
    this.dizzyLevel = 0;
    this._limpPhase = 0;
    this.heart.reset();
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
    this._resetRecoil();
    this.screenShake = 0;
    this.damageFlash = 0;
    this.shock = 0;
    this.suppression = 0;
    this._tap = 0;
    this.feel.reset();
    this.cookingGrenade = false;
    this.cookTime = 0;
    this.throwAnimTimer = 0;
    this.regenDelay = 0;
    this.overrideFov = null;
    this.overrideHideMesh = false;
    this.lookSensScale = 1;
    this.cameraLock = false;
    this.climb = null;
    this.arc.visible = false;
    this._glide.left = 0;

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
    this.ragdoll?.shove(vec);
  }

  addSuppression(amount = 0.45) {
    this.suppression = Math.min(1, this.suppression + amount);
    this.screenShake = Math.min(0.65, this.screenShake + amount * 0.3);
  }

  /* One of his rounds struck home. */
  confirmHit(isHead = false, killed = false) {
    this.hits.count += 1;
    this.hits.head = !!isHead;
    this.hits.killed = !!killed;
    this.audio.play(isHead ? 'headshot' : 'hit');
    if (killed) this.audio.play('kill');
  }

  /* A blast nearby. amount: 0 to 1, by how close it was. */
  feelBlast(amount) {
    if (this.dead || !(amount > 0)) return;
    this.shock = Math.max(this.shock, Math.min(1, amount));
    this.feel.blast(Math.min(1, amount));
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
    const away = new THREE.Vector3();
    if (attackerPos) away.set(this.position.x - attackerPos.x, 0, this.position.z - attackerPos.z).normalize();
    this.feel.hurt(-(away.x * Math.cos(this.yaw) - away.z * Math.sin(this.yaw)), amount);
    this.audio.play('hurt');
    if (this.health <= 0) {
      this.dead = true;
      this.cookingGrenade = false;
      this.arc.visible = false;
      if (!this.overrideHideMesh) this.mesh.visible = true; // Hidden if the camera was pressed against him
      this._fall(away.multiplyScalar(2.4).addScaledVector(this.velocity, 0.7).setY(0.8));
      if (this.onDeath) this.onDeath();
    }
  }

  /* He goes down with his own body. velocity: metres per second. */
  _fall(velocity) {
    this.fallTime = 0;
    this._look.copy(this.camera.position).addScaledVector(this.camera.getWorldDirection(this._aimDir), 5);
    if (this.mesh.userData.rig) this.ragdoll = new Ragdoll(this.mesh, velocity);
    else this.mesh.rotation.x = -Math.PI / 2.2;
  }

  _standUp() {
    if (!this.ragdoll) return;
    this.ragdoll = null;
    const data = this.mesh.userData;
    data.ragdolled = false;
    data.parts.rifle.visible = true;
    data.rig.blob.visible = true;
  }

  /* The world slows down for a moment as he falls. */
  get fallSpeed() {
    return this.dead ? clamp(0.28 + (this.fallTime - 0.6) * 0.8, 0.28, 1) : 1;
  }

  /* While the game-over and chapter-complete screens are up. */
  updateDown(dt) {
    this.damageFlash = Math.max(0, this.damageFlash - dt * 0.8);
    this.suppression = Math.max(0, this.suppression - dt);
    this.shock = Math.max(0, this.shock - dt * 0.6);
    this.screenShake = Math.max(0, this.screenShake - dt * 2);
    if (!this.dead) return;
    this.fallTime += dt;
    this.ragdoll?.update(dt * this.fallSpeed, this.heightAt);
    this.dizzyLevel += (1 - this.dizzyLevel) * (1 - Math.exp(-dt * 1.4)); // Drains the colour, see post-fx.js

    // The camera sinks back and drifts round him
    const { camera, _pivot: pivot, _camPos: goal } = this;
    pivot.lerp(this.ragdoll?.p[0] || this.position, 1 - Math.exp(-dt * 6));
    const around = this.yaw + 0.35 + this.fallTime * 0.05;
    const head = this._camHead.set(pivot.x, Math.max(pivot.y, this.heightAt(pivot.x, pivot.z)) + 0.7, pivot.z);
    goal.set(head.x + Math.sin(around) * 3.1, head.y + 0.95, head.z + Math.cos(around) * 3.1);
    goal.lerpVectors(head, goal, this._clearFraction(head, goal));
    goal.y = Math.max(goal.y, this.heightAt(goal.x, goal.z) + 0.45);
    camera.position.lerp(goal, 1 - Math.exp(-dt * 1.7));
    this._look.lerp(pivot, 1 - Math.exp(-dt * 3.5));
    this.feel.update(dt, { gait: 0, pace: 0, strafe: 0, aim: 0, shake: this.screenShake });
    camera.fov += (48 - camera.fov) * (1 - Math.exp(-dt * 1.2));
    camera.updateProjectionMatrix();
    camera.lookAt(this._look);
    camera.rotateZ(this.feel.roll + Math.min(0.06, this.fallTime * 0.03));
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
    this._reloadCue = 0;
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
      if (o.isRoof || (o.h || 1.6) > VAULT_HEIGHT) continue;
      const dx = o.x - this.position.x;
      const dz = o.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > o.r + 1.15 || dist < 0.2) continue;
      const dot = (dx * moveDir.x + dz * moveDir.z) / dist;
      if (dot > 0.55) return o;
    }
    return null;
  }

  /* Path over the low cover ahead: null if there is none, or no clear ground behind it. */
  _planVault(moveDir) {
    const dir = moveDir.clone().normalize();
    if (!this._findVaultableCover(dir)) return null;
    let top = null;
    for (let d = 0.2; d <= 3.6; d += 0.15) {
      const x = this.position.x + dir.x * d;
      const z = this.position.z + dir.z * d;
      let blocked = false;
      for (const o of this.obstacles) {
        if (o.isRoof || Math.hypot(o.x - x, o.z - z) >= o.r + BODY_RADIUS) continue;
        if ((o.h || 1.6) > VAULT_HEIGHT) return null;
        blocked = true;
        top = Math.max(top ?? -Infinity, (o.y ?? this.heightAt(o.x, o.z)) + (o.h || 1.6));
      }
      if (blocked || top === null) continue;
      const y = this.heightAt(x, z);
      const b = this.bounds;
      if (Math.abs(y - this.position.y) > 2 || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return null;
      const rise = THREE.MathUtils.clamp(top + 0.08 - (this.position.y + y) / 2, 0.35, 1.6);
      return { from: this.position.clone(), to: new THREE.Vector3(x, y, z), dir, rise, time: 0, duration: 0.3 + d * 0.11 };
    }
    return null;
  }

  _updateVault(dt) {
    const v = this.vault;
    v.time += dt;
    const k = Math.min(1, v.time / v.duration);
    this.position.lerpVectors(v.from, v.to, k);
    this.position.y += Math.sin(k * Math.PI) * v.rise;
    if (k < 1) return;
    this.vault = null;
    this.grounded = true;
    this.airTime = 0;
    this.velocity.set(v.dir.x * 3.5, 0, v.dir.z * 3.5);
    this.landing = 0.35;
    this.feel.land(0.2);
    this.audio.step(this.position.x, this.position.y, this.position.z, { own: true });
  }

  /* Deep water: he floats at the surface and the current carries him. Returns true while swimming. */
  _updateSwim(dt, isMoving) {
    const p = this.position;
    const v = this.velocity;
    const level = this.water ? this.water.levelAt(p.x, p.z) : -Infinity;
    const was = this.swimming;
    const bed = was && this.water?.bedAt ? this.water.bedAt : this.heightAt; // A bridge overhead is not the bottom
    const ground = bed(p.x, p.z);
    this.swimming = level - ground > (was ? SWIM_OUT : SWIM_IN) && (was || p.y < level - 0.9);
    if (!this.swimming) {
      if (was) { // Feet back on the bottom
        this.grounded = true;
        v.y = 0;
        p.y = ground;
      }
      return false;
    }
    if (!was) {
      this.audio.play('splash', { vol: Math.min(1, 0.35 - v.y * 0.06) });
      this.water.onSplash?.(p.x, level, p.z, v.y < -3 ? 1 : 0.4);
      this.cookingGrenade = false;
    }
    this.grounded = false;
    this.coyoteTimer = 0;
    this.airTime = 0;
    this.slide.set(0, 0, 0);

    const speed = (this.towing || this.carrying ? 1 : this.sprinting ? 3.2 : 2.3) * this.speedMultiplier;
    const k = 1 - Math.exp(-dt * 3);
    v.x += (this._move.x * speed - v.x) * k;
    v.z += (this._move.z * speed - v.z) * k;
    const flow = this.water.flowAt(p.x, p.z, this._flow);
    p.x += (v.x + flow.x + this.knockback.x) * dt;
    p.z += (v.z + flow.z + this.knockback.z) * dt;
    this.knockback.multiplyScalar(Math.pow(0.05, dt));

    // A dive carries him under for a moment, then he bobs back up
    v.y *= Math.exp(-dt * 5);
    const bob = Math.sin(performance.now() * 0.0021) * 0.05;
    p.y += v.y * dt + (level - FLOAT_DEPTH + bob - p.y) * (1 - Math.exp(-dt * 4));
    p.y = Math.max(p.y, bed(p.x, p.z));
    return true;
  }

  /* Returns the damage caused by the fall. */
  _land() {
    const impact = -this.velocity.y;
    this.grounded = true;
    if (impact < 3) return 0;
    this.landing = Math.max(this.landing, THREE.MathUtils.clamp((impact - 3) / 11, 0, 1));
    this.feel.land(this.landing);
    const keep = 1 - this.landing * 0.55; // A heavy landing costs momentum
    this.velocity.x *= keep;
    this.velocity.z *= keep;
    this.audio.step(this.position.x, this.position.y, this.position.z, { own: true, vol: 0.8 + this.landing * 0.5 });
    return Math.max(0, Math.round((impact - SAFE_LANDING) * FALL_DAMAGE));
  }

  /* How far along a-b (0..1) the camera can travel before a solid object. */
  _clearFraction(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const flat = dx * dx + dz * dz;
    let best = 1;
    if (flat < 1e-6) return best;
    for (const o of this.obstacles) {
      if (o.isRoof) {
        let near = 0, far = best;
        for (const [p, d, lo, hi] of [
          [a.x, dx, o.x - o.halfW, o.x + o.halfW],
          [a.y, dy, o.yMin, o.yMax],
          [a.z, dz, o.z - o.halfD, o.z + o.halfD],
        ]) {
          const t0 = (lo - CAMERA_MARGIN * 0.5 - p) / (d || 1e-9);
          const t1 = (hi + CAMERA_MARGIN * 0.5 - p) / (d || 1e-9);
          near = Math.max(near, Math.min(t0, t1));
          far = Math.min(far, Math.max(t0, t1));
        }
        if (near > 0 && near < far) best = near;
        continue;
      }
      const fx = a.x - o.x, fz = a.z - o.z;
      const r = o.r + CAMERA_MARGIN;
      const c = fx * fx + fz * fz - r * r;
      if (c <= 0) continue; // Already against it
      const half = fx * dx + fz * dz;
      const disc = half * half - flat * c;
      if (half >= 0 || disc <= 0) continue;
      const root = Math.sqrt(disc);
      const enter = (-half - root) / flat;
      if (enter >= best) continue;
      const exit = Math.min(1, (-half + root) / flat);
      const base = o.y ?? this.heightAt(o.x, o.z);
      const top = base + (o.h || 1.6) + 0.15;
      const yIn = a.y + dy * enter;
      const yOut = a.y + dy * exit;
      if (Math.max(yIn, yOut) < base - 0.3) continue;
      if (yIn < top) best = enter;
      else if (yOut < top) best = Math.min(best, (top - a.y) / dy); // Comes down onto it
    }
    return best;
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
    const show = this.cookingGrenade;
    this.arc.visible = show;
    if (!show) return;
    const { origin, velocity } = this._computeGrenadeThrow();
    const eye = this.camera.position;
    const perPixel = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / (window.innerHeight / 2);
    const m = new THREE.Matrix4();
    let n = 0;
    let landed = false;
    // Evenly spaced along the way, from the hand to where it first touches the ground
    const speed = velocity.length();
    for (let t = 0.05; n < ARC_DOTS && !landed; t += 0.75 / Math.max(6, Math.hypot(speed, GRENADE_GRAVITY * t))) {
      const x = origin.x + velocity.x * t, z = origin.z + velocity.z * t;
      let y = origin.y + velocity.y * t + 0.5 * GRENADE_GRAVITY * t * t;
      const ground = this.heightAt(x, z) + 0.05;
      landed = y <= ground;
      if (landed) y = ground;
      const size = Math.hypot(x - eye.x, y - eye.y, z - eye.z) * perPixel * (landed ? 6 : 2.2);
      m.makeScale(size, landed ? size * 0.35 : size, size).setPosition(x, y, z);
      this.arc.setMatrixAt(n++, m);
    }
    this.arc.count = n;
    this.arc.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.0);
    this.shock = Math.max(0, this.shock - dt * 0.6);
    this.suppression = Math.max(0, this.suppression - dt * 0.52);
    this.screenShake = Math.max(0, this.screenShake - dt * 2.0);
    this._updateRecoil(dt);

    // Subtle COD-style breathing recovery behind cover
    if (!this.dead && this.health < this.maxHealth) {
      this.regenDelay -= dt;
      if (this.regenDelay <= 0 && this.suppression < 0.25) {
        this.health = Math.min(this.maxHealth, this.health + dt * 9);
      }
    }
    if (this.muzzleTimer > 0) this.muzzleTimer -= dt; // Read by stealth.js
    if (this.dead) return;

    // Look input (widened vertical range so Arjun can look all the way up at towering Kargil peaks!)
    const look = this.input.consumeLook();
    const prefs = this.lookSettings;
    const sens = lerp(0.0029 * prefs.sens, 0.0017 * prefs.aimSens, this.aim) * this.lookSensScale;
    this.yaw -= look.dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.dy * sens * (prefs.invertY ? -1 : 1), -0.78, 1.05);
    if (look.wheel && this.overrideFov === null) {
      this.camDist = THREE.MathUtils.clamp(this.camDist + look.wheel * 0.55, 2.7, 9.0);
    }

    // Subtle ADS sway (reduced when holding Shift breath steady)
    const swayMult = this.aiming ? (this.input.isDown('ShiftLeft') ? 0.25 : 0.7) : 0;
    if (swayMult > 0) {
      const t = performance.now() * 0.001;
      this.yaw += Math.sin(t * 1.1) * 0.015 * dt * swayMult;
      this.pitch += Math.cos(t * 1.7) * 0.012 * dt * swayMult;
    }

    // Weapon switching (1: INSAS 5.56, 2: L1A1 SLR 7.62, 3: 9mm Carbine, 4: Carl Gustaf launcher once picked up!)
    if (this.input.consumeJustPressed('Digit1')) this.switchWeapon(0);
    if (this.input.consumeJustPressed('Digit2')) this.switchWeapon(1);
    if (this.input.consumeJustPressed('Digit3')) this.switchWeapon(2);
    if (this.input.consumeJustPressed('Digit4')) this.switchWeapon(3);

    // Crouch TOGGLE with C; Prone/Crawl TOGGLE with Z (blocked while carrying wounded ally).
    if (this.carrying || this.swimming) {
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
    this.crouching = !this.carrying && !this.swimming && !this.prone && (this.crouchToggled || this.input.isDown('ControlLeft'));
    this.aiming = this.input.isAiming() && !this.swimming;
    const raiseTime = this.getActiveWeapon().aimTime;
    this._raise = clamp(this._raise + (this.aiming ? dt : -dt * 1.2) / raiseTime, 0, 1);
    this.aim = smooth(this._raise);
    if (this.input.consumeJustPressed('MouseMiddle') || this.input.consumeJustPressed('KeyJ')) this.shoulderSide *= -1;
    // Lean around cover while aiming: Q left, E right
    const wantLean = this.aiming && !this.prone && !this.carrying && !this.firstPersonEye
      ? Number(this.input.isDown('KeyE')) - Number(this.input.isDown('KeyQ'))
      : 0;
    this.lean += (wantLean - this.lean) * Math.min(1, dt * 10);

    // Movement axes
    const axes = this.input.getMoveAxes();
    this._fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this._move.set(0, 0, 0);
    this._move.addScaledVector(this._fwd, axes.z);
    this._move.addScaledVector(this._right, axes.x);

    // Low-health dizziness & struggle to walk!
    const lowHpTarget = !this.dead && this.health > 0 && this.health < 38
      ? THREE.MathUtils.clamp((38 - this.health) / 28, 0, 1)
      : 0;
    this.dizzyLevel += (lowHpTarget - this.dizzyLevel) * Math.min(1, dt * 3.5);

    const isMoving = this._move.lengthSq() > 0.01;
    this.sprinting =
      isMoving &&
      !this.carrying &&
      !this.towing &&
      !this.prone &&
      !this.crouching &&
      !this.aiming &&
      !this.cookingGrenade &&
      this._sinceShot > 0.3 && // Firing breaks his sprint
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

    this.landing *= Math.exp(-dt * 6);
    let fallDamage = 0;
    if (this.vault) {
      this._updateVault(dt);
    } else if (!this._updateSwim(dt, isMoving)) {
      const startX = this.position.x;
      const startZ = this.position.z;
      const v = this.velocity;
      if (isMoving) {
        const hNow = this.heightAt(this.position.x, this.position.z);
        const hAhead = this.heightAt(this.position.x + this._move.x * 0.8, this.position.z + this._move.z * 0.8);
        const slope = (hAhead - hNow) / 0.8;
        if (slope > 0.35) {
          baseSpeed *= THREE.MathUtils.clamp(1 - (slope - 0.35) * 0.55, 0.38, 1);
        }
      }

      // Speed up and brake instead of starting and stopping instantly
      const goalX = this._move.x * baseSpeed;
      const goalZ = this._move.z * baseSpeed;
      const gap = Math.hypot(goalX - v.x, goalZ - v.z);
      let accel; // m/s per second
      if (!this.grounded) accel = isMoving ? 8 : 2;
      else if (this.prone) accel = 10;
      else if (Math.hypot(goalX, goalZ) < Math.hypot(v.x, v.z)) accel = 30;
      else accel = this.sprinting ? 16 : 28;
      if (gap > 0) {
        const k = Math.min(1, (accel * dt) / gap);
        v.x += (goalX - v.x) * k;
        v.z += (goalZ - v.z) * k;
      }

      // Boots slip on very steep ground, but pushing uphill always still gains height
      const gx = (this.heightAt(startX + 0.4, startZ) - this.heightAt(startX - 0.4, startZ)) / 0.8;
      const gz = (this.heightAt(startX, startZ + 0.4) - this.heightAt(startX, startZ - 0.4)) / 0.8;
      const steep = Math.hypot(gx, gz);
      let slip = 0;
      if (this.grounded && steep > SLIDE_SLOPE) {
        slip = Math.min(5, (steep - SLIDE_SLOPE) * 6) * (this.prone || this.crouching ? 0.5 : 1);
        if (gx * this._move.x + gz * this._move.z > 0) slip = Math.min(slip, baseSpeed * 0.35);
      }
      const settle = Math.min(1, dt * 6);
      this.slide.x += ((slip ? (-gx / steep) * slip : 0) - this.slide.x) * settle;
      this.slide.z += ((slip ? (-gz / steep) * slip : 0) - this.slide.z) * settle;

      this.position.x += (v.x + this.slide.x) * dt;
      this.position.z += (v.z + this.slide.z) * dt;

      // Apply explosion knockback
      if (this.knockback.lengthSq() > 0.01) {
        this.position.addScaledVector(this.knockback, dt);
        this.knockback.multiplyScalar(Math.pow(0.01, dt));
      }

      // Circle obstacle collisions
      for (let i = 0; i < this.obstacles.length; i++) {
        const o = this.obstacles[i];
        if (o.isRoof) continue;
        if (o.h !== undefined && this.position.y > (o.y || 0) + o.h) continue;
        const dx = this.position.x - o.x;
        const dz = this.position.z - o.z;
        const minD = BODY_RADIUS + o.r;
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD) {
          const d = Math.sqrt(dSq) || 0.001;
          const nx = dx / d;
          const nz = dz / d;
          this.position.x += nx * (minD - d);
          this.position.z += nz * (minD - d);
          const into = v.x * nx + v.z * nz;
          if (into < 0) { // Slide along it instead of pushing on
            v.x -= nx * into;
            v.z -= nz * into;
          }
        }
      }

      // Space: vault low cover, get up, or jump
      const groundY = this.heightAt(this.position.x, this.position.z);
      this.coyoteTimer = this.grounded ? COYOTE_TIME : Math.max(0, this.coyoteTimer - dt);
      if (this.coyoteTimer > 0 && this.input.consumeJustPressed('Space')) {
        const wasLow = this.crouching || this.prone;
        this.crouchToggled = false;
        this.proneToggled = false;
        this.crouching = false;
        this.prone = false;
        this.vault = isMoving ? this._planVault(this._move) : null;
        if (this.vault) {
          this.audio.play('vault');
        } else if (!wasLow) {
          v.y = 7.4;
          this.grounded = false;
          this.coyoteTimer = 0;
        }
      }
      if (this.grounded && !this.vault) {
        // Follow walkable descents; a bigger drop than that means he has left the edge
        const moved = Math.hypot(this.position.x - startX, this.position.z - startZ);
        if (this.position.y - groundY > STEP_SNAP + moved * MAX_STICK_SLOPE) this.grounded = false;
      }
      if (!this.grounded) {
        v.y -= GRAVITY * dt;
        this.position.y += v.y * dt;
        this.airTime += dt;
        if (this.position.y <= groundY) fallDamage = this._land();
      }
      if (this.grounded) {
        if (!this.vault) this.position.y = groundY;
        v.y = 0;
        this.airTime = 0;
      }
    }
    const speed = this.vault ? 0 : Math.hypot(this.velocity.x, this.velocity.z);
    const travelling = speed > 0.35;

    // Clamp to chapter bounds
    const { x: freeX, z: freeZ } = this.position;
    this.position.x = THREE.MathUtils.clamp(freeX, this.bounds.minX, this.bounds.maxX);
    this.position.z = THREE.MathUtils.clamp(freeZ, this.bounds.minZ, this.bounds.maxZ);
    if (this.position.x !== freeX) this.velocity.x = 0;
    if (this.position.z !== freeZ) this.velocity.z = 0;

    // Facing & articulated animation pose
    const facesTarget = this.shouldered || this.cookingGrenade || this.throwAnimTimer > 0;
    const targetYaw = this.climb
      ? this.climb.yaw
      : facesTarget
        ? this.yaw + Math.PI
        : isMoving
        ? Math.atan2(this._move.x, this._move.z)
        : this.bodyYaw;
    let diff = targetYaw - this.bodyYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.bodyYaw += diff * (1 - Math.exp(-dt * (facesTarget ? 20 : 11)));

    this.mesh.visible = !this.overrideHideMesh;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, this.bodyYaw, 0);

    if (this.throwAnimTimer > 0) this.throwAnimTimer -= dt;
    const isRocket = !!this.getActiveWeapon().isRocket;
    let pose = 'idle';
    if (this.climb) pose = 'climb';
    else if (this.swimming) pose = this.towing ? 'swimTow' : isMoving ? 'swim' : 'tread';
    else if (isRocket && !this.prone) pose = 'shoulderLauncher';
    else if (this.prone) pose = travelling ? 'proneCrawl' : 'prone'; // He throws and reloads lying down
    else if (this.throwAnimTimer > 0 || this.cookingGrenade) pose = 'throw';
    else if (this.reloading) pose = 'reload';
    else if (this.crouching) pose = this.shouldered ? 'crouchAim' : 'crouch';
    else if (this.shouldered) pose = 'aim';
    else if (this.sprinting) pose = 'sprint';
    else if (travelling) pose = 'walk';

    this.walkCycle += dt * (this.climb ? (this.climb.moving ? 1 : 0) : !travelling ? 0.5 : this.prone ? 0.52 : this.sprinting ? 1.5 : this.crouching ? 0.65 : 1.0);
    const rig = this.mesh.userData;
    rig.aimPitch = this.recoilPitch - this.pitch; // The rifle kicks with the camera
    rig.lean = this.lean;
    rig.kick = this.kick;
    rig.kickPower = this.getActiveWeapon().recoilPitch / 0.017;
    rig.reload = this.reloading ? 1 - this.reloadTimer / this.getActiveWeapon().reloadTime : null;
    // The arm goes back while the grenade cooks and comes over as it leaves his hand
    rig.throw = this.cookingGrenade ? Math.min(0.4, this.cookTime * 1.8) : this.throwAnimTimer > 0 ? 1 - 0.6 * (this.throwAnimTimer / THROW_TIME) : null;
    rig.landing = this.landing;
    rig.airborne = !!this.vault || this.airTime > 0.1;
    rig.setPose(pose, this.walkCycle, dt);

    // A step sounds each time a boot lands in the animation
    this._gait = rig.gait ?? (this.walkCycle * 1.25) % 1;
    const gaitHalf = Math.floor(this._gait * 2);
    if (gaitHalf !== this._gaitHalf) {
      this._gaitHalf = gaitHalf;
      if (this.swimming && isMoving) this.audio.play('swimStroke', { vol: this.sprinting ? 0.8 : 0.5 });
      if (speed > 0.6 && this.grounded) {
        this.audio.step(this.position.x, this.position.y, this.position.z, {
          own: true,
          vol: this.prone ? 0.18 : this.crouching ? 0.26 : this.sprinting ? 0.7 : 0.45,
        });
        if (this.onFootstep && !this.prone) {
          this._footLeft = !this._footLeft;
          this.onFootstep(this.position.x, this.position.z, this.bodyYaw, this._footLeft, speed);
        }
      }
    }
    // Hard-enforce weapon visibility every frame so Carl Gustaf launcher ALWAYS replaces rifle on shoulder!
    const parts = this.mesh.userData.parts;
    if (parts?.launcher) {
      parts.launcher.visible = isRocket && !this.swimming;
      if (parts.rifle) parts.rifle.visible = !isRocket || this.swimming;
    }

    const targetNoise = !travelling ? 0.05 : this.prone ? 0.09 : this.crouching ? 0.18 : this.sprinting ? 0.92 : 0.48;
    this.noiseLevel += (targetNoise - this.noiseLevel) * Math.min(1, dt * 6);

    // Smoke grenade quick-toss (T)
    if (this.input.consumeJustPressed('KeyT') && this.smokeGrenades > 0 && this.canShoot && !this.swimming) {
      this.smokeGrenades -= 1;
      this.throwAnimTimer = THROW_TIME;
      const { origin, velocity } = this._computeGrenadeThrow();
      if (this.onGrenadeThrow) {
        this.onGrenadeThrow({ origin, velocity, fuse: 1.4, kind: 'smoke' });
      }
    }

    // Grenade cook & release (G)
    const gHeld = this.input.isDown('KeyG');
    if (gHeld && this.grenades > 0 && this.canShoot && !this.swimming) {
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
    this.fireCooldown = Math.max(-0.02, this.fireCooldown - dt);
    if (this.input.consumeJustPressed('KeyR')) this.startReload();
    if (this.reloading) {
      this.reloadTimer -= dt;
      const { reloadTime, isRocket } = this.getActiveWeapon();
      const [at, sound] = RELOAD_CUES[this._reloadCue] || [Infinity];
      if (1 - this.reloadTimer / reloadTime >= at) {
        this._reloadCue += 1;
        this.audio.play(sound, { rate: isRocket ? 0.8 : 1 });
      }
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

    this._tap = this.input.consumeShot() ? TAP_MEMORY : this._tap - dt;
    const wantsShot = this._tap > 0 || this.input.isFiringHeld();
    if (wantsShot && this.canShoot && !this.carrying && !this.towing && !this.swimming && !this.cookingGrenade && !this.reloading && this.fireCooldown <= 0) {
      this._tryShoot();
    }

    if (!this.cameraLock) this.updateCamera(dt);
    if (fallDamage > 0) this.damage(fallDamage, 0.6); // Last, because it can end the chapter
  }

  _releaseGrenade() {
    this.cookingGrenade = false;
    this.arc.visible = false;
    if (this.grenades <= 0) return;
    this.grenades -= 1;
    this.throwAnimTimer = THROW_TIME;
    const { origin, velocity } = this._computeGrenadeThrow();
    const fuse = Math.max(0.65, 2.5 - this.cookTime * 0.65);
    this.cookTime = 0;
    if (this.onGrenadeThrow) {
      this.onGrenadeThrow({ origin, velocity, fuse });
    }
  }

  _tryShoot() {
    this._tap = 0;
    if (this.ammo <= 0) {
      this.fireCooldown = 0.25;
      this.audio.play('dryFire');
      if (this.reserve > 0) this.startReload();
      return;
    }
    const wep = this.getActiveWeapon();
    this.ammo -= 1;
    this.weapons[this.weaponIndex].ammo = this.ammo;
    // In a burst, what this frame overran comes off the next wait, so the rate of fire is the same at any frame rate
    const late = this._sinceShot < wep.fireRate + 0.05 ? this.fireCooldown : 0;
    this.fireCooldown = wep.fireRate + late;
    const spread = this.spread * 2;
    this.muzzleTimer = 0.045;
    this._addRecoil(wep);
    this.noiseLevel = 1.0;

    // From the hip he swings round to face the shot
    const turn = Math.atan2(Math.sin(this.yaw + Math.PI - this.bodyYaw), Math.cos(this.yaw + Math.PI - this.bodyYaw));
    this.bodyYaw += turn * 0.7;
    this.mesh.rotation.y = this.bodyYaw;
    this.audio.play(wep.sfx || 'shot');

    const { rifle, launcherMuzzle } = this.mesh.userData.parts || {};
    if (this.onShellEject && !wep.isRocket) {
      const port = new THREE.Vector3(-0.03, 0.06, 0.09);
      if (rifle) rifle.localToWorld(port);
      else this.mesh.userData.muzzlePoint.getWorldPosition(port);
      this.onShellEject(port, this._right.clone());
    }

    const ray = this.getAimRay();
    if (wep.isRocket) {
      (launcherMuzzle || this.mesh.userData.muzzlePoint).getWorldPosition(this._muzzleWorld);
      this._backblast(this._muzzleWorld, ray.direction);
      this.onRocketFire?.(this._muzzleWorld.clone(), ray.direction.clone(), wep);
      return;
    }

    if (this.onShot) {
      ray.direction.x += (Math.random() - 0.5) * spread;
      ray.direction.y += (Math.random() - 0.5) * spread;
      ray.direction.z += (Math.random() - 0.5) * spread;
      ray.direction.normalize();
      this.mesh.userData.muzzlePoint.getWorldPosition(this._muzzleWorld);
      this.onShot(ray.origin, ray.direction, this._muzzleWorld.clone(), wep);
    }
  }

  /* Flame and smoke out of both ends of the rocket launcher. */
  _backblast(muzzle, dir) {
    const fx = this.particles;
    if (!fx) return;
    fx.muzzle(muzzle, dir, 1.6);
    const rear = muzzle.clone().addScaledVector(dir, -1.7);
    fx.muzzle(rear, dir.clone().negate(), 3);
    for (let i = 0; i < 9; i++) {
      const v = 2 + i * 1.6;
      fx.emit('smoke', rear.x, rear.y, rear.z, -dir.x * v + (Math.random() - 0.5) * 1.6, -dir.y * v + (Math.random() - 0.3), -dir.z * v + (Math.random() - 0.5) * 1.6,
        0xc6c0b4, 0.5, 0.2 + i * 0.025, 1.4 + Math.random());
    }
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * 6.283;
      fx.scuff(rear.x, rear.z, Math.cos(a) * 3 - dir.x * 4, Math.sin(a) * 3 - dir.z * 4, 0xa89a84, 0.4, 0.28, 1.2);
    }
  }

  /* The camera now belongs to him again. It glides over from where a cutscene left it. */
  takeCamera() {
    const { _glide: glide, camera } = this;
    glide.left = 1;
    glide.fresh = true;
    glide.position.copy(camera.position);
    glide.quaternion.copy(camera.quaternion);
    glide.fov = camera.fov;
  }

  updateCamera(dt, instant = false) {
    const wep = this.getActiveWeapon();
    const cam = this._cam;
    const { feel } = this;
    const ease = (rate) => (instant ? 1 : 1 - Math.exp(-dt * rate));

    // Binoculars and mounted guns set a view of their own
    if (this.overrideFov !== null) cam.fixedFov = this.overrideFov;
    cam.fixed += ((this.overrideFov !== null ? 1 : 0) - cam.fixed) * ease(11);
    cam.run += ((this.sprinting ? 1 : 0) - cam.run) * ease(6);
    const view = lerp(lerp(this.openFov + cam.run * 6, wep.adsFov, this.aim), cam.fixedFov, cam.fixed);
    this.camera.fov = view + (feel.fov * view) / 58;
    this.camera.updateProjectionMatrix();

    // Standing, crouching and lying down change the eye height gradually
    cam.eye += ((this.swimming ? 1.95 : this.prone ? 0.62 : this.crouching ? 1.24 : 1.64) - cam.eye) * ease(8);

    const effPitch = this.pitch - this.recoilPitch;
    const effYaw = this.yaw + this.recoilYaw;
    const fwdX = -Math.sin(effYaw);
    const fwdZ = -Math.cos(effYaw);

    // The camera trails his movement a little but turns exactly with the mouse
    if (instant || this._pivot.distanceToSquared(this.position) > 16) this._pivot.copy(this.position);
    else {
      this._pivot.x += (this.position.x - this._pivot.x) * ease(16);
      this._pivot.y += (this.position.y - this._pivot.y) * ease(13);
      this._pivot.z += (this.position.z - this._pivot.z) * ease(16);
    }

    // First-person eye view when binoculars are raised (never clips behind helmet!)
    if (this.firstPersonEye) {
      this._camPos.set(
        this.position.x + fwdX * 0.25,
        this.position.y + cam.eye,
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

    const wantLean = Math.abs(this.lean) > 0.15 ? Math.sign(this.lean) : 0; // Look past the side he leans to
    cam.dist += (this.camDist - cam.dist) * ease(13);
    cam.shoulder += ((wantLean || this.shoulderSide) - cam.shoulder) * ease(10);

    const { x: vx, z: vz } = this.velocity;
    feel.update(dt, {
      gait: this._gait || 0,
      pace: this.grounded && !this.swimming ? Math.hypot(vx, vz) : 0,
      strafe: vx * Math.cos(this.yaw) - vz * Math.sin(this.yaw),
      aim: this.aim,
      shake: this.screenShake * this.lookSettings.shake,
      tremor: this.heart.tremor * this.lookSettings.shake,
      beat: this.heart.beat * this.lookSettings.shake,
    });
    const head = this._camHead.set(this._pivot.x, this._pivot.y + cam.eye, this._pivot.z);

    // Move out to the shoulder, then back, stopping short of anything solid.
    // Pulls in fast so it does not show the inside of a wall, and eases back out.
    const approach = (now, goal) => now + (goal - now) * ease(goal < now ? 32 : 5);
    const side = cam.shoulder * lerp(0.52, 0.66, this.aim) + this.lean * 0.4;
    this._camTarget.set(head.x + Math.cos(effYaw) * side, head.y, head.z - Math.sin(effYaw) * side);
    cam.sideClear = approach(cam.sideClear, this._clearFraction(head, this._camTarget));
    this._camTarget.lerpVectors(head, this._camTarget, cam.sideClear);

    const dist = lerp(cam.dist, 2.15, this.aim) + feel.back;
    const horiz = Math.cos(effPitch) * dist;
    this._camPos.set(
      this._camTarget.x - fwdX * horiz,
      this._camTarget.y + Math.sin(effPitch) * dist + 0.34,
      this._camTarget.z - fwdZ * horiz
    );
    cam.clear = approach(cam.clear, this._clearFraction(this._camTarget, this._camPos));
    this._camPos.lerpVectors(this._camTarget, this._camPos, cam.clear);

    // Rise over ground behind him
    let ground = this.heightAt(this._camPos.x, this._camPos.z);
    if (this.water) ground = Math.max(ground, this.water.levelAt(this._camPos.x, this._camPos.z)); // Never under water
    cam.lift += (Math.max(0, ground + 0.65 - this._camPos.y) - cam.lift) * ease(12);
    this._camPos.y = Math.max(this._camPos.y + cam.lift, ground + 0.3);

    this._camPos.x += Math.cos(effYaw) * feel.x;
    this._camPos.y += feel.y;
    this._camPos.z -= Math.sin(effYaw) * feel.x;
    this.camera.position.copy(this._camPos);
    // Pressed against a wall the camera would sit inside him
    if (!this.dead && this._camPos.distanceToSquared(head) < 0.55) this.mesh.visible = false;

    const lookAtPoint = this._look.copy(this._camTarget);
    lookAtPoint.x += fwdX * 18;
    lookAtPoint.y -= Math.sin(effPitch) * 11.7;
    lookAtPoint.z += fwdZ * 18;
    // His steps move his head, not what he is looking at
    lookAtPoint.x += Math.cos(effYaw) * feel.x * 0.5;
    lookAtPoint.y += feel.y * 0.8;
    lookAtPoint.z -= Math.sin(effYaw) * feel.x * 0.5;
    if (this.dizzyLevel > 0.04) {
      const swayT = this.walkCycle * 1.1 + performance.now() * 0.0022;
      lookAtPoint.x += Math.sin(swayT * 1.25) * 1.45 * this.dizzyLevel;
      lookAtPoint.y += Math.cos(swayT * 0.92) * 0.85 * this.dizzyLevel;
    }
    this.camera.lookAt(lookAtPoint);
    const dizzyRoll = this.dizzyLevel > 0.04 ? Math.sin(performance.now() * 0.0018) * 0.068 * this.dizzyLevel : 0;
    this.camera.rotateX(feel.pitch);
    this.camera.rotateY(feel.yaw);
    this.camera.rotateZ(feel.roll - this.lean * 0.07 + dizzyRoll);

    if (this._glide.left > 0) this._glideCamera(dt);
  }

  _glideCamera(dt) {
    const { _glide: glide, camera } = this;
    if (glide.fresh && glide.position.distanceTo(camera.position) > GLIDE_REACH) glide.left = 0;
    glide.fresh = false;
    glide.left = Math.max(0, glide.left - dt / 0.7);
    const k = smooth(glide.left);
    camera.position.lerp(glide.position, k);
    camera.quaternion.slerp(glide.quaternion, k);
    camera.fov = lerp(camera.fov, glide.fov, k);
    camera.updateProjectionMatrix();
  }
}
