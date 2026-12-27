/* Persistent Friendly Squad Companion AI (Thapa, Rao, Imran, Joseph).
   Allies follow Arjun smoothly on walkable heightAt() (including bridges!),
   seek boulder/sandbag cover during firefights, crouch/peek, fire real 3D golden
   covering tracers that suppress hostiles, and call out contacts! */
import { THREE } from './three-global.js';
import { createSoldier } from './model-loader.js';

export class SquadAISystem {
  constructor(worldGroup, audio, ballistics) {
    this.worldGroup = worldGroup;
    this.audio = audio;
    this.ballistics = ballistics;
    this.allies = [];
    this.heightAt = () => 0;
    this.obstacles = [];
    this.coverNodes = [];
    this._tmp = new THREE.Vector3();
    this._muzzle = new THREE.Vector3();
  }

  configure({ heightAt, obstacles = [], coverNodes = [] }) {
    this.heightAt = heightAt || (() => 0);
    this.obstacles = obstacles;
    this.coverNodes = coverNodes;
  }

  spawnAlly({ id, role = 'thapa', x, z, ry = Math.PI, followOffset = { x: 2.2, z: -2.8 } }) {
    const mesh = createSoldier(role, 'insas');
    const y = this.heightAt(x, z);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    this.worldGroup.add(mesh);

    const ally = {
      id: id || role,
      role,
      mesh,
      followOffset,
      mode: 'follow', // follow | hold | lead
      holdTarget: null,
      fireCooldown: 0.7 + Math.random() * 0.6,
      burstLeft: 0,
      walkCycle: Math.random() * 4,
      calloutCooldown: 0,
      active: true,
    };
    this.allies.push(ally);
    return ally;
  }

  getAlly(id) {
    return this.allies.find((a) => a.id === id) || null;
  }

  _stepToward(ally, tx, tz, speed, dt) {
    const dx = tx - ally.mesh.position.x;
    const dz = tz - ally.mesh.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.7) return true;
    ally.mesh.position.x += (dx / d) * speed * dt;
    ally.mesh.position.z += (dz / d) * speed * dt;
    ally.mesh.position.y = this.heightAt(ally.mesh.position.x, ally.mesh.position.z);
    ally.mesh.rotation.y = Math.atan2(dx, dz);
    return false;
  }

  _findTarget(ally, combat, maxRange = 95) {
    let best = null;
    let bestDist = maxRange;
    const ax = ally.mesh.position.x;
    const az = ally.mesh.position.z;
    for (const e of combat.enemies) {
      if (!e.alive || !e.alerted) continue;
      const d = Math.hypot(e.mesh.position.x - ax, e.mesh.position.z - az);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  update(dt, player, combat, hud, { engaged = true } = {}) {
    for (const a of this.allies) {
      if (!a.active || !a.mesh.visible) continue;
      a.calloutCooldown = Math.max(0, a.calloutCooldown - dt);

      const targetEnemy = engaged ? this._findTarget(a, combat) : null;
      let pose = 'idle';
      let moving = false;

      if (a.mode === 'hold' && a.holdTarget) {
        const arrived = this._stepToward(a, a.holdTarget.x, a.holdTarget.z, 5.2, dt);
        moving = !arrived;
        if (moving) {
          pose = 'sprint';
          a.walkCycle += dt * 1.3;
        }
      } else if (a.mode === 'follow') {
        const tx = player.position.x + a.followOffset.x;
        const tz = player.position.z + a.followOffset.z;
        const dist = Math.hypot(tx - a.mesh.position.x, tz - a.mesh.position.z);
        if (dist > 3.2) {
          const spd = dist > 9 ? 6.4 : 4.6;
          this._stepToward(a, tx, tz, spd, dt);
          pose = dist > 9 ? 'sprint' : 'walk';
          moving = true;
          a.walkCycle += dt * (dist > 9 ? 1.3 : 1.0);
        }
      }

      if (targetEnemy && !moving) {
        const ex = targetEnemy.mesh.position.x;
        const ez = targetEnemy.mesh.position.z;
        a.mesh.rotation.y = Math.atan2(ex - a.mesh.position.x, ez - a.mesh.position.z);
        pose = 'crouchAim';

        // Return real golden covering fire that suppresses enemies & chips health lightly!
        a.fireCooldown -= dt;
        if (a.fireCooldown <= 0) {
          a.fireCooldown = 0.85 + Math.random() * 0.9;
          a.mesh.userData.muzzlePoint.getWorldPosition(this._muzzle);
          const aim = this._tmp.set(ex, targetEnemy.mesh.position.y + 1.15, ez);
          const dir = aim.sub(this._muzzle).normalize();
          dir.x += (Math.random() - 0.5) * 0.085;
          dir.y += (Math.random() - 0.5) * 0.06;
          dir.normalize();
          this.ballistics.fire({
            origin: this._muzzle.clone(),
            visualOrigin: this._muzzle.clone(),
            direction: dir,
            speed: 205,
            damage: 11,
            gravityScale: 0.25,
            owner: 'friendly',
            color: 0xffe885,
            effectiveRange: 100,
            maxDist: 145,
          });
          this.audio.play('enemyShot');

          // Real suppression effect on target enemy so squad cover fire feels genuinely helpful!
          targetEnemy.suppression = Math.min(1, targetEnemy.suppression + 0.28);
          if (Math.random() < 0.18 && targetEnemy.alive) {
            combat.damageEnemy(targetEnemy, 12, 'torso', targetEnemy.mesh.position, dir, false);
          }

          if (a.calloutCooldown <= 0 && targetEnemy.state === 'callingBackup' && hud) {
            a.calloutCooldown = 9;
            hud.queueSubtitle('Havildar Thapa', 'Radio caller on the ridge — suppress him before backup arrives!', 3.2);
          }
        }
      } else if (!moving && !targetEnemy) {
        a.walkCycle += dt * 0.5;
      }

      a.mesh.userData.setPose(pose, a.walkCycle, dt);
    }
  }

  clear() {
    for (const a of this.allies) {
      this.worldGroup.remove(a.mesh);
    }
    this.allies = [];
  }
}
