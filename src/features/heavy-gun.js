/* A belt-fed heavy machine gun on a tripod. The player can man it in Extra 2; in Chapter 2 the same gun is
   the enemy's (strongpoint.js).
   [E] takes and leaves the grips. The barrel follows the camera inside a fixed arc and overheats
   if the trigger is held too long. Rounds go through the normal ballistics. */
import { THREE } from '../core/three-global.js';
import { Kit, along, box, panel, rod } from '../core/scenery-props.js';

const ROUND = { // Same fields as a weapon in weapons.js
  id: 'hmg', damage: 62, speed: 290, gravityScale: 0.16, effectiveRange: 170, maxRange: 230, tracerColor: 0xffb45a, flash: 1.7,
};
const FIRE_RATE = 0.092;
const SPREAD = 0.012;
const HEAT_PER_SHOT = 0.021; // About five seconds of continuous fire
const COOLING = 0.3;
const ARC = 1.15; // Radians to each side
const REACH = 2.6;
const GRIPS = 1.15; // How far behind the pivot the gunner stands
const PIVOT_Y = 1.32;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/* Muzzle towards +Z. gun is the part that turns, GUN_MUZZLE is in its space. */
export const GUN_MUZZLE = new THREE.Vector3(0, 0.02, 1.75);
export function createHeavyGun() {
  const base = new Kit();
  for (const a of [0, 2.3, -2.3]) {
    base.add('gunmetal', rod(0.035, 1.45, 8), Math.sin(a) * 0.42, 0.6, Math.cos(a) * 0.42, [Math.cos(a) * -0.62, 0, Math.sin(a) * 0.62]);
  }
  base.add('dark', rod(0.07, 0.3, 12), 0, 1.14, 0);
  base.add('olive', panel(0.34, 0.26, 0.24, 0.015), 0.62, 0.13, -0.1); // Spare belts
  base.add('olive', panel(0.34, 0.26, 0.24, 0.015), 0.66, 0.39, -0.12);
  const root = base.build();

  const top = new Kit();
  top.add('dark', panel(0.15, 0.17, 0.72, 0.015), 0, 0, -0.1); // Receiver
  top.add('gunmetal', rod(0.052, 0.62, 14), 0, 0.02, 0.55, along.z); // Barrel jacket
  top.add('dark', rod(0.026, 0.85, 12), 0, 0.02, 1.15, along.z);
  top.add('dark', rod(0.045, 0.16, 12), 0, 0.02, 1.62, along.z); // Muzzle brake
  top.add('olive', panel(0.2, 0.26, 0.32, 0.015), 0.2, -0.08, 0.02); // Belt box
  top.pair('dark', rod(0.018, 0.16, 8), 0.07, 0.02, -0.52); // Spade grips
  top.pair('gunmetal', panel(0.36, 0.52, 0.02, 0.006), 0.27, 0.06, 0.3, [-0.14, 0, 0]); // Shield, open in the middle
  top.add('gunmetal', box(0.18, 0.12, 0.02), 0, -0.17, 0.3);
  top.add('dark', rod(0.006, 0.09, 6), 0, 0.14, 0.22);
  const gun = top.build();
  gun.position.y = PIVOT_Y;
  gun.rotation.order = 'YXZ';
  root.add(gun);
  return { root, gun };
}

export class HeavyGun {
  /* yaw: which way the middle of its arc faces, as a player yaw (0 looks along -Z). */
  constructor({ mountEl, world, player, input, hud, audio, x, y, z, yaw = 0 }) {
    Object.assign(this, { player, input, hud, audio, x, y, z, yaw });
    const { root, gun } = createHeavyGun();
    this.gun = gun;
    root.position.set(x, y, z);
    root.rotation.y = yaw + Math.PI;
    world.add(root);
    this.root = root;

    this.manned = false;
    this.heat = 0;
    this.jammed = false; // Overheated, waiting to cool
    this.enabled = true;
    this._cooldown = 0;
    this._kick = 0; // How far it has been pushed back on its mount, 0 to 1
    this._muzzle = new THREE.Vector3();
    this._aim = new THREE.Vector3();
    this._side = new THREE.Vector3();

    this.el = document.createElement('div');
    this.el.id = 'gun-hud';
    this.el.className = 'side-panel hidden';
    this.el.innerHTML = '<div class="alt-row"><span>HEAVY MACHINE GUN</span><span class="gun-state">READY</span></div><div class="alt-track"><div class="panel-fill"></div></div>';
    mountEl.appendChild(this.el);
    this.state = this.el.querySelector('.gun-state');
    this.fill = this.el.querySelector('.panel-fill');
  }

  get reach() {
    return Math.hypot(this.player.position.x - this.x, this.player.position.z - this.z);
  }

  man() {
    if (this.manned) return;
    this.manned = true;
    const p = this.player;
    p.yaw = this.yaw;
    p.pitch = 0.05;
    p.crouchToggled = p.proneToggled = false;
    this.el.classList.remove('hidden');
    this.audio.play('weaponSwap');
    this.hold();
  }

  leave() {
    if (!this.manned) return;
    this.manned = false;
    const p = this.player;
    p.speedMultiplier = 1;
    p.canShoot = true;
    p.mesh.userData.parts?.rifle?.scale.setScalar(1);
    p.overrideFov = null;
    this.el.classList.add('hidden');
  }

  /* Keeps the gunner behind the grips. */
  hold() {
    const p = this.player;
    p.speedMultiplier = 0;
    p.canShoot = false;
    p.velocity.set(0, 0, 0);
    p.knockback.set(0, 0, 0);
    p.position.x = this.x + Math.sin(p.yaw) * GRIPS;
    p.position.z = this.z + Math.cos(p.yaw) * GRIPS;
    p.bodyYaw = p.yaw + Math.PI;
    p.mesh.position.copy(p.position);
    p.mesh.rotation.y = p.bodyYaw;
    p.mesh.userData.parts?.rifle?.scale.setScalar(0.001); // Slung. Hiding it outright would drop his arms to his sides
  }

  _fire() {
    const p = this.player;
    this._cooldown = FIRE_RATE;
    this.heat += HEAT_PER_SHOT;
    if (this.heat >= 1) {
      this.heat = 1;
      this.jammed = true;
      this.audio.play('smokeHiss', { pos: this.root.position });
      this.hud.showToast('The barrel is too hot. Let it cool', 2);
    }
    const ray = p.getAimRay();
    for (const k of ['x', 'y', 'z']) ray.direction[k] += (Math.random() - 0.5) * SPREAD;
    ray.direction.normalize();
    this.gun.updateWorldMatrix(true, false);
    this.gun.localToWorld(this._muzzle.copy(GUN_MUZZLE));
    p.onShot?.(ray.origin, ray.direction, this._muzzle.clone(), ROUND);
    this._side.set(-1, 0, 0).transformDirection(this.gun.matrixWorld); // Empty cases go out to the right
    p.onShellEject?.(this.gun.localToWorld(this._muzzle.set(-0.12, 0, -0.05)), this._side);
    this._kick = 1;
    p.feel.shot(0.011);
    p.screenShake = Math.max(p.screenShake, 0.16);
    p.pitch -= 0.0016;
    p.yaw += (Math.random() - 0.5) * 0.004;
    this.audio.play('shotSlr', { rate: 0.72, vol: 0.9 });
  }

  /* Call after the player's own update. Returns a prompt. */
  update(dt) {
    this._cooldown -= dt;
    this._kick *= Math.exp(-dt * 26);
    const firing = this.manned && !this.jammed && !this.player.dead && this.input.isFiringHeld();
    if (!firing) this.heat = Math.max(0, this.heat - COOLING * dt);
    if (this.jammed && this.heat < 0.3) this.jammed = false;

    if (!this.manned) {
      if (!this.enabled || this.player.dead || this.player.carrying || this.reach > REACH) return '';
      if (this.input.consumeJustPressed('KeyE')) {
        this.man();
        return '';
      }
      return '[E] Man the heavy machine gun';
    }
    if (!this.enabled || this.player.dead || this.input.consumeJustPressed('KeyE')) {
      this.leave();
      return '';
    }

    const p = this.player;
    p.yaw = this.yaw + THREE.MathUtils.clamp(wrap(p.yaw - this.yaw), -ARC, ARC);
    p.pitch = THREE.MathUtils.clamp(p.pitch, -0.35, 0.45);
    p.overrideFov = this.input.isAiming() ? 34 : 54;
    this.hold();

    // Point the barrel at whatever the crosshair is over, 60 m out
    const ray = p.getAimRay();
    this._aim.copy(ray.origin).addScaledVector(ray.direction, 60);
    const dx = this._aim.x - this.x, dy = this._aim.y - this.y - PIVOT_Y, dz = this._aim.z - this.z;
    this.gun.rotation.y = wrap(Math.atan2(dx, dz) - this.root.rotation.y);
    this.gun.rotation.x = -Math.atan2(dy, Math.hypot(dx, dz));
    this.gun.position.set(0, PIVOT_Y, 0);
    this.gun.translateZ(-0.03 * this._kick);

    if (firing && this._cooldown <= 0) this._fire();

    this.fill.style.width = `${Math.round(this.heat * 100)}%`;
    this.fill.style.background = this.jammed ? '#ff4433' : this.heat > 0.65 ? '#e6a84c' : '#7ec99b';
    this.state.textContent = this.jammed ? 'OVERHEATED' : this.heat > 0.65 ? 'HOT' : 'READY';
    return '[LMB] Fire in bursts · [RMB] Zoom · [E] Leave the gun';
  }

  dispose() {
    this.leave();
    this.player.speedMultiplier = 1;
    this.el.remove();
  }
}
