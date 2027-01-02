/* Persistent Friendly Squad Companion AI (Thapa, Rao, Imran, Joseph).
   Allies follow Arjun on walkable heightAt() (including bridges!), walking around obstacles,
   seek boulder/sandbag cover during firefights, crouch/peek, and fire real 3D golden
   covering tracers that suppress hostiles. Whoever is nearest shouts the warnings. */
import { THREE } from './three-global.js';
import { createSoldier } from './model-loader.js';
import { turnTo } from './nav.js';

const ALLY_RADIUS = 0.42;
const EARSHOT = 45; // Metres within which one of them can warn Arjun
const NAMES = { thapa: 'Havildar Thapa', rao: 'Lt. Sameer Rao', joseph: 'Naik Joseph' };

export class SquadAISystem {
  constructor(worldGroup, audio, ballistics) {
    this.worldGroup = worldGroup;
    this.audio = audio;
    this.ballistics = ballistics;
    this.nav = null; // NavGrid, set by the chapter manager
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

  /* covering: he keeps the enemy's heads down but hardly ever hits one, so the fight stays Arjun's. */
  spawnAlly({ id, role = 'thapa', x, z, ry = Math.PI, followOffset = { x: 2.2, z: -2.8 }, covering = false }) {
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
      stepDist: 0,
      footLeft: false,
      lastX: x,
      lastZ: z,
      autoSmokeUsed: false,
      covering,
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

  /* A saved game begins with everybody at the start of the chapter. Whoever belongs beside Arjun or at a post is there at once. */
  gather(player) {
    for (const a of this.allies) {
      if (!a.active) continue;
      const { x, z } = player.position;
      const goal = a.mode === 'follow' ? { x: x + a.followOffset.x, z: z + a.followOffset.z } : a.holdTarget;
      const p = a.mesh.position;
      if (!goal || Math.hypot(goal.x - p.x, goal.z - p.z) < 25) continue;
      p.set(goal.x, 0, goal.z);
      this.nav.pushOut(p, ALLY_RADIUS);
      p.y = this.heightAt(p.x, p.z);
      a.lastX = p.x;
      a.lastZ = p.z;
      a.route = null;
    }
  }

  getAlly(id) {
    return this.allies.find((a) => a.id === id) || null;
  }

  /* Name of the man nearest to Arjun, who shouts the warnings. Null when he is alone. */
  speakerNear(player) {
    let name = null;
    let nearest = EARSHOT;
    for (const a of this.allies) {
      const d = Math.hypot(a.mesh.position.x - player.position.x, a.mesh.position.z - player.position.z);
      if (!a.active || !a.mesh.visible || !NAMES[a.role] || d >= nearest) continue;
      nearest = d;
      name = NAMES[a.role];
    }
    return name;
  }

  /* Returns true once he is there. */
  _stepToward(ally, tx, tz, speed, dt, player) {
    const p = ally.mesh.position;
    const fromX = p.x, fromZ = p.z;
    const wp = this.nav.steer(ally, p.x, p.z, tx, tz);
    const dx = wp.x - p.x;
    const dz = wp.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.7 && wp.last) return true;
    const step = speed * dt;
    p.x += (dx / Math.max(d, 0.001)) * step;
    p.z += (dz / Math.max(d, 0.001)) * step;

    // Give the player and the other men room
    for (const o of [player.position, ...this.allies.filter((a) => a !== ally && a.active).map((a) => a.mesh.position)]) {
      const sx = p.x - o.x, sz = p.z - o.z;
      const sd = Math.hypot(sx, sz);
      if (sd < 0.9 && sd > 0.01) {
        p.x += (sx / sd) * (0.9 - sd) * 0.5;
        p.z += (sz / sd) * (0.9 - sd) * 0.5;
      }
    }

    ally.ghost = Math.max(0, (ally.ghost || 0) - dt);
    if (ally.ghost === 0) {
      const wall = this.nav.pushOut(p, ALLY_RADIUS);
      const moved = Math.hypot(p.x - fromX, p.z - fromZ);
      if (wall && moved < step * 0.5) { // Slide around it, on the side nearer the goal
        const side = -wall.z * dx + wall.x * dz >= 0 ? 1 : -1;
        p.x += -wall.z * side * step * 0.8;
        p.z += wall.x * side * step * 0.8;
      }
      const progress = Math.hypot(p.x - fromX, p.z - fromZ);
      ally.stuck = progress < step * 0.4 ? (ally.stuck || 0) + dt : Math.max(0, (ally.stuck || 0) - dt);
      if (ally.stuck > 2.5) { // Boxed in: better to clip through once than be left behind
        ally.stuck = 0;
        ally.ghost = 1.2;
        ally.route = null;
      }
    }
    p.y = this.heightAt(p.x, p.z);
    turnTo(ally.mesh, Math.atan2(dx, dz), dt, 10);
    return false;
  }

  _findTarget(ally, combat, maxRange = 95) {
    let best = null;
    let bestDist = maxRange;
    const ax = ally.mesh.position.x;
    const az = ally.mesh.position.z;
    const eye = { x: ax, y: ally.mesh.position.y + 1.5, z: az };
    for (const e of combat.enemies) {
      if (!e.alive || !e.alerted) continue;
      const d = Math.hypot(e.mesh.position.x - ax, e.mesh.position.z - az);
      if (d < bestDist && combat.hasLineOfSight(eye, { x: e.mesh.position.x, y: e.mesh.position.y + 1.45, z: e.mesh.position.z })) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  /* The nearest enemy he can see, checked a few times a second. */
  _visibleTarget(ally, combat, dt) {
    ally.lookTimer = (ally.lookTimer || 0) - dt;
    if (ally.lookTimer <= 0 || (ally.target && !ally.target.alive)) {
      ally.lookTimer = 0.3 + Math.random() * 0.15;
      ally.target = this._findTarget(ally, combat);
    }
    return ally.target;
  }

  update(dt, player, combat, hud, { engaged = true, physics = null } = {}) {
    for (const a of this.allies) {
      if (!a.active || !a.mesh.visible) continue;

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
            hud.showToast('Thapa has thrown smoke in front of you', 3.0);
            hud.queueSubtitle('Havildar Thapa', 'You are hit. Stay down, Arjun. I have put smoke in front of you.', 3.8);
          }
        }
      }

      const targetEnemy = engaged && !this.stealthMode ? this._visibleTarget(a, combat, dt) : null;
      let pose = 'idle';
      let moving = false;

      if (a.mode === 'hold' && a.holdTarget) {
        const arrived = this._stepToward(a, a.holdTarget.x, a.holdTarget.z, 5.2, dt, player);
        moving = !arrived;
        if (moving) {
          pose = this.stealthMode ? 'crouch' : 'sprint';
          a.walkCycle += dt * (this.stealthMode ? 0.8 : 1.3);
        }
      } else if (a.mode === 'follow') {
        const tx = player.position.x + a.followOffset.x;
        const tz = player.position.z + a.followOffset.z;
        const dist = Math.hypot(tx - a.mesh.position.x, tz - a.mesh.position.z);
        // Sets off once he falls behind, and keeps going until he has caught up
        a.catchingUp = dist > (a.catchingUp ? 1.4 : 3.2);
        if (a.catchingUp) {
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
          moving = !this._stepToward(a, tx, tz, spd, dt, player);
          if (!moving) {
            a.catchingUp = false;
            pose = 'idle';
          }
          a.walkCycle += dt * (player.prone ? 0.55 : pose === 'sprint' ? 1.3 : pose === 'crouch' ? 0.72 : 1.0);
        }
      }

      // Mirror Arjun's stance when stationary (crouch/prone in stealth or under fire!)
      if (!moving && !targetEnemy) {
        if (player.prone) {
          pose = 'prone';
        } else if (player.crouching || this.stealthMode || (engaged && (a.mode === 'hold' || player.suppression > 0.25))) {
          pose = 'crouch';
        }
      }

      if (targetEnemy && !moving) {
        const ex = targetEnemy.mesh.position.x;
        const ez = targetEnemy.mesh.position.z;
        turnTo(a.mesh, Math.atan2(ex - a.mesh.position.x, ez - a.mesh.position.z), dt);
        pose = 'crouchAim';

        // Return real golden covering fire that suppresses enemies & chips health lightly!
        a.fireCooldown -= dt;
        if (a.fireCooldown <= 0) {
          a.fireCooldown = (a.covering ? 1.6 : 0.85) + Math.random() * 0.9;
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
            damage: a.covering ? 3 : 11,
            gravityScale: 0.25,
            owner: 'friendly',
            color: 0xffe885,
            effectiveRange: 100,
            maxDist: 145,
          });
          this.audio.play('shotInsas', { pos: this._muzzle, vol: 0.8 });

          // Real suppression effect on target enemy so squad cover fire feels genuinely helpful!
          targetEnemy.suppression = Math.min(1, targetEnemy.suppression + 0.28);
          if (!a.covering && Math.random() < 0.18 && targetEnemy.alive) {
            combat.damageEnemy(targetEnemy, 12, 'torso', targetEnemy.mesh.position, dir, false);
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
          this.audio.step(a.mesh.position.x, a.mesh.position.y, a.mesh.position.z, { vol: pose === 'sprint' ? 0.7 : pose === 'walk' ? 0.5 : 0.25 });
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
