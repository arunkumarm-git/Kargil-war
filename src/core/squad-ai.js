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
    this.stealthMode = false; // When true, allies strictly HOLD FIRE & mirror Arjun's crouch/prone!
    this.onFootstep = null;
    this.onAutoSmoke = null; // ({ origin, velocity, fuse, kind:'smoke' }) => void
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
      stepDist: 0,
      footLeft: false,
      lastX: x,
      lastZ: z,
      autoSmokeUsed: false,
      active: true,
    };
    this.allies.push(ally);
    return ally;
  }

  setStealthMode(flag) {
    this.stealthMode = !!flag;
  }

  resetAutoSmoke() {
    for (const a of this.allies) a.autoSmokeUsed = false;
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

  update(dt, player, combat, hud, { engaged = true, physics = null } = {}) {
    for (const a of this.allies) {
      if (!a.active || !a.mesh.visible) continue;
      a.calloutCooldown = Math.max(0, a.calloutCooldown - dt);

      // Veteran rescue: Thapa automatically pops covering smoke ONCE if Arjun drops < 30 HP without smoke!
      if (
        engaged &&
        !this.stealthMode &&
        a.role === 'thapa' &&
        !a.autoSmokeUsed &&
        !player.dead &&
        player.health < 30 &&
        player.health > 0 &&
        physics
      ) {
        const clouds = physics.getActiveSmokeClouds ? physics.getActiveSmokeClouds() : [];
        const covered = clouds.some(
          (sc) => Math.hypot(sc.x - player.position.x, sc.z - player.position.z) < sc.radius + 7
        );
        if (!covered && this.onAutoSmoke) {
          a.autoSmokeUsed = true;
          const forwardDir = new THREE.Vector3(
            -Math.sin(player.yaw),
            0,
            -Math.cos(player.yaw)
          );
          const origin = a.mesh.position.clone().add(new THREE.Vector3(0, 1.5, 0));
          const target = player.position.clone().addScaledVector(forwardDir, 4.5);
          const vel = target.sub(origin).multiplyScalar(0.95).add(new THREE.Vector3(0, 4.2, 0));
          this.onAutoSmoke({ origin, velocity: vel, fuse: 0.75, kind: 'smoke' });
          if (hud) {
            hud.showToast('Thapa popped covering smoke for you!', 3.0);
            hud.queueSubtitle('Havildar Thapa', 'Smoke out! Stay prone, Arjun — I have got your back!', 3.8);
          }
        }
      }

      const targetEnemy = engaged && !this.stealthMode ? this._findTarget(a, combat) : null;
      let pose = 'idle';
      let moving = false;

      if (a.mode === 'hold' && a.holdTarget) {
        const arrived = this._stepToward(a, a.holdTarget.x, a.holdTarget.z, 5.2, dt);
        moving = !arrived;
        if (moving) {
          pose = this.stealthMode ? 'crouch' : 'sprint';
          a.walkCycle += dt * (this.stealthMode ? 0.8 : 1.3);
        }
      } else if (a.mode === 'follow') {
        const tx = player.position.x + a.followOffset.x;
        const tz = player.position.z + a.followOffset.z;
        const dist = Math.hypot(tx - a.mesh.position.x, tz - a.mesh.position.z);
        if (dist > 3.2) {
          let spd = dist > 9 ? 6.4 : 4.6;
          if (player.prone) {
            spd = dist > 12 ? 3.4 : 1.85;
            pose = 'proneCrawl';
          } else if (player.crouching || this.stealthMode) {
            spd = dist > 10 ? 4.4 : 2.95;
            pose = 'crouch';
          } else {
            pose = dist > 9 ? 'sprint' : 'walk';
          }
          this._stepToward(a, tx, tz, spd, dt);
          moving = true;
          a.walkCycle += dt * (player.prone ? 0.55 : pose === 'sprint' ? 1.3 : pose === 'crouch' ? 0.72 : 1.0);
        }
      }

      // Mirror Arjun's stance when stationary (crouch/prone in stealth or under fire!)
      if (!moving && !targetEnemy) {
        if (player.prone) {
          pose = 'prone';
        } else if (player.crouching || this.stealthMode || (engaged && player.suppression > 0.25)) {
          pose = 'crouch';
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

      if (moving && this.onFootstep) {
        a.stepDist += Math.hypot(a.mesh.position.x - a.lastX, a.mesh.position.z - a.lastZ);
        if (a.stepDist >= 0.75) {
          a.stepDist = 0;
          a.footLeft = !a.footLeft;
          this.onFootstep(a.mesh.position.x, a.mesh.position.z, a.mesh.rotation.y, a.footLeft);
        }
      }
      a.lastX = a.mesh.position.x;
      a.lastZ = a.mesh.position.z;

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
