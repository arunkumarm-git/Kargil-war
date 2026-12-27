/* Shared combat system: single enemy archetype (rifleman), tracers, impacts, explosions. */
import { THREE } from './three-global.js';
import { createSoldier, getKargilAssets, disposeObject } from './model-loader.js';

export class CombatSystem {
  constructor(worldGroup, audio) {
    this.worldGroup = worldGroup;
    this.audio = audio;
    this.enemies = [];
    this.tracers = [];
    this.explosions = [];
    this.sparks = [];
    this.heightAt = () => 0;
    this.obstacles = [];
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
  }

  configure({ heightAt, obstacles = [] }) {
    this.heightAt = heightAt || (() => 0);
    this.obstacles = obstacles;
  }

  spawnEnemy({
    id,
    x,
    z,
    y = null,
    ry = 0,
    hp = 60,
    range = 48,
    fireRate = 1.65,
    damage = 9,
    accuracy = 0.48,
    stationary = true,
    patrolPoints = null,
    alerted = false,
  }) {
    const mesh = createSoldier('enemy');
    const gy = y !== null ? y : this.heightAt(x, z);
    mesh.position.set(x, gy, z);
    mesh.rotation.y = ry;
    this.worldGroup.add(mesh);

    const muzzle = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffa838, transparent: true, opacity: 0 })
    );
    muzzle.position.set(0.08, 1.18, 1.0);
    mesh.add(muzzle);

    // Subtle HP bar floating above wounded enemy
    const barBg = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.08),
      new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
    );
    const barFill = new THREE.Mesh(
      new THREE.PlaneGeometry(0.58, 0.05),
      new THREE.MeshBasicMaterial({ color: 0xe2563a, side: THREE.DoubleSide })
    );
    barFill.position.z = 0.005;
    barBg.add(barFill);
    barBg.position.set(0, 2.18, 0);
    barBg.visible = false;
    mesh.add(barBg);

    const enemy = {
      id: id || `enemy-${this.enemies.length + 1}`,
      mesh,
      muzzle,
      barBg,
      barFill,
      hp,
      maxHp: hp,
      alive: true,
      alerted,
      range,
      fireRate,
      damage,
      accuracy,
      stationary,
      patrolPoints,
      patrolIdx: 0,
      cooldown: 0.6 + Math.random() * fireRate,
      muzzleTimer: 0,
      hitFlashTimer: 0,
      baseX: x,
      baseY: gy,
      baseZ: z,
      baseRy: ry,
      walkCycle: 0,
      awareness: alerted ? 1 : 0, // Used by Chapter 3 stealth
    };
    this.enemies.push(enemy);
    return enemy;
  }

  hasLineOfSight(a, b) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) return true;
    const nx = dx / len;
    const nz = dz / len;
    // Terrain crest occlusion check
    const steps = Math.min(18, Math.max(4, Math.floor(len / 4)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const sx = a.x + dx * t;
      const sz = a.z + dz * t;
      const sy = a.y + (b.y - a.y) * t;
      if (this.heightAt(sx, sz) > sy + 0.35) return false;
    }
    // Obstacle occlusion check
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (!o.blocksLOS) continue;
      const ox = o.x - a.x;
      const oz = o.z - a.z;
      const proj = ox * nx + oz * nz;
      if (proj <= 0.4 || proj >= len - 0.6) continue;
      const perpSq = ox * ox + oz * oz - proj * proj;
      if (perpSq < o.r * o.r) {
        const rayY = a.y + (b.y - a.y) * (proj / len);
        if (rayY < (o.y || this.heightAt(o.x, o.z)) + (o.h || 1.6)) return false;
      }
    }
    return true;
  }

  spawnTracer(from, to, color = 0xffdd88, duration = 0.085) {
    const geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 });
    const line = new THREE.Line(geo, mat);
    this.worldGroup.add(line);
    this.tracers.push({ line, age: 0, duration });
  }

  spawnSpark(pos, color = 0xffb85c) {
    const mesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.12, 0),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 })
    );
    mesh.position.copy(pos);
    this.worldGroup.add(mesh);
    this.sparks.push({ mesh, age: 0, duration: 0.22 });
  }

  spawnExplosion(x, y, z) {
    const A = getKargilAssets();
    const exp = A.explosion();
    exp.position.set(x, y, z);
    this.worldGroup.add(exp);
    this.explosions.push(exp);
    this.audio.play('explosion');
  }

  /* Resolve player hitscan shot against alive enemies and return hit info. */
  handlePlayerShot(origin, direction, muzzlePos, maxDist = 115, damage = 28) {
    // Find closest enemy capsule hit along ray
    let bestEnemy = null;
    let bestT = maxDist;
    let hitPoint = origin.clone().addScaledVector(direction, maxDist);

    // Check terrain intersection approximation
    for (let d = 2; d < maxDist; d += 1.5) {
      const px = origin.x + direction.x * d;
      const py = origin.y + direction.y * d;
      const pz = origin.z + direction.z * d;
      if (py <= this.heightAt(px, pz)) {
        bestT = d;
        hitPoint.set(px, py, pz);
        break;
      }
    }

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;
      const center = this._v.set(e.mesh.position.x, e.mesh.position.y + 1.0, e.mesh.position.z);
      const toC = this._v2.subVectors(center, origin);
      const proj = toC.dot(direction);
      if (proj < 1.0 || proj > bestT) continue;
      const closest = this._v3.copy(origin).addScaledVector(direction, proj);
      const horizDist = Math.hypot(closest.x - center.x, closest.z - center.z);
      const vertDist = Math.abs(closest.y - center.y);
      if (horizDist <= 0.62 && vertDist <= 1.05) {
        bestT = proj;
        bestEnemy = e;
        hitPoint = closest.clone();
      }
    }

    this.spawnTracer(muzzlePos, hitPoint, 0xffe099, 0.08);
    this.spawnSpark(hitPoint, bestEnemy ? 0xff6b44 : 0xd9cbb8);

    if (bestEnemy) {
      bestEnemy.hp -= damage;
      bestEnemy.alerted = true;
      bestEnemy.awareness = 1;
      bestEnemy.hitFlashTimer = 0.14;
      bestEnemy.barBg.visible = true;
      const ratio = Math.max(0, bestEnemy.hp / bestEnemy.maxHp);
      bestEnemy.barFill.scale.x = Math.max(0.01, ratio);
      bestEnemy.barFill.position.x = -0.29 * (1 - ratio);

      if (bestEnemy.hp <= 0) {
        bestEnemy.alive = false;
        bestEnemy.barBg.visible = false;
        bestEnemy.muzzle.material.opacity = 0;
        bestEnemy.mesh.rotation.x = Math.PI / 2;
        bestEnemy.mesh.position.y = this.heightAt(bestEnemy.mesh.position.x, bestEnemy.mesh.position.z) + 0.18;
      }
      return { hitEnemy: true, killed: !bestEnemy.alive, enemy: bestEnemy, point: hitPoint };
    }

    return { hitEnemy: false, killed: false, enemy: null, point: hitPoint };
  }

  alertInRadius(pos, radius = 32) {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.mesh.position.distanceTo(pos) <= radius) {
        e.alerted = true;
        e.awareness = 1;
      }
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

  update(dt, player, camera, { allowEnemyFire = true } = {}) {
    const pPos = player.getCenterWorldPos(this._v);

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;

      if (e.muzzleTimer > 0) {
        e.muzzleTimer -= dt;
        e.muzzle.material.opacity = e.muzzleTimer > 0 ? 0.95 : 0;
      }
      if (e.hitFlashTimer > 0) {
        e.hitFlashTimer -= dt;
        e.mesh.scale.setScalar(e.hitFlashTimer > 0 ? 1.05 : 1.0);
      }
      if (e.barBg.visible && camera) {
        e.barBg.lookAt(camera.position);
      }

      const ex = e.mesh.position.x;
      const ez = e.mesh.position.z;
      const ey = e.mesh.position.y + 1.45;
      const dist = Math.hypot(pPos.x - ex, pPos.z - ez);

      if (!player.dead && dist <= e.range) {
        const eEye = new THREE.Vector3(ex, ey, ez);
        const los = this.hasLineOfSight(eEye, pPos);
        if (los && !e.alerted && dist < e.range * 0.72) {
          e.alerted = true;
          e.awareness = 1;
        }

        if (e.alerted) {
          const targetYaw = Math.atan2(pPos.x - ex, pPos.z - ez);
          e.mesh.rotation.y = targetYaw;

          if (allowEnemyFire && los && !player.dead) {
            e.cooldown -= dt;
            if (e.cooldown <= 0) {
              e.cooldown = e.fireRate * (0.75 + Math.random() * 0.5);
              e.muzzleTimer = 0.08;
              const muzzlePos = new THREE.Vector3();
              e.muzzle.getWorldPosition(muzzlePos);
              const spread = player.crouching ? 0.55 : 0.3;
              const end = new THREE.Vector3(
                pPos.x + (Math.random() - 0.5) * spread * 2.4,
                pPos.y + (Math.random() - 0.5) * 0.9,
                pPos.z + (Math.random() - 0.5) * spread * 2.4
              );
              this.spawnTracer(muzzlePos, end, 0xff8c5a, 0.11);
              this.audio.play('enemyShot');

              const hitChance = e.accuracy * (player.crouching ? 0.6 : 1) * (player.sprinting ? 0.72 : 1);
              if (Math.random() < hitChance) {
                player.damage(e.damage, 0.16);
              }
            }
          }
        }
      }

      // Simple patrol when unaware
      if (!e.alerted && e.patrolPoints && e.patrolPoints.length > 1) {
        const pt = e.patrolPoints[e.patrolIdx];
        const dx = pt.x - ex;
        const dz = pt.z - ez;
        const d = Math.hypot(dx, dz);
        if (d < 0.6) {
          e.patrolIdx = (e.patrolIdx + 1) % e.patrolPoints.length;
        } else {
          const spd = 1.8;
          e.mesh.position.x += (dx / d) * spd * dt;
          e.mesh.position.z += (dz / d) * spd * dt;
          e.mesh.position.y = this.heightAt(e.mesh.position.x, e.mesh.position.z);
          e.mesh.rotation.y = Math.atan2(dx, dz);
          e.walkCycle += dt;
          e.mesh.userData.walk(e.walkCycle);
        }
      } else {
        e.mesh.userData.walk(0);
      }
    }

    // Update tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.age += dt;
      tr.line.material.opacity = Math.max(0, 1 - tr.age / tr.duration);
      if (tr.age >= tr.duration) {
        this.worldGroup.remove(tr.line);
        tr.line.geometry.dispose();
        tr.line.material.dispose();
        this.tracers.splice(i, 1);
      }
    }

    // Update sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.age += dt;
      const k = 1 + sp.age * 4;
      sp.mesh.scale.setScalar(k);
      sp.mesh.material.opacity = Math.max(0, 1 - sp.age / sp.duration);
      if (sp.age >= sp.duration) {
        this.worldGroup.remove(sp.mesh);
        sp.mesh.geometry.dispose();
        sp.mesh.material.dispose();
        this.sparks.splice(i, 1);
      }
    }

    // Update explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const exp = this.explosions[i];
      exp.userData.update(dt);
      if (exp.userData.done) {
        this.worldGroup.remove(exp);
        disposeObject(exp);
        this.explosions.splice(i, 1);
      }
    }
  }

  getSnapshot() {
    return this.enemies.map((e) => ({
      id: e.id,
      hp: e.hp,
      alive: e.alive,
      alerted: e.alerted,
      awareness: e.awareness,
      x: e.mesh.position.x,
      y: e.mesh.position.y,
      z: e.mesh.position.z,
      ry: e.mesh.rotation.y,
    }));
  }

  restoreSnapshot(snap) {
    if (!Array.isArray(snap)) return;
    const byId = new Map(snap.map((s) => [s.id, s]));
    for (const e of this.enemies) {
      const s = byId.get(e.id);
      if (!s) continue;
      e.hp = s.hp;
      e.alive = s.alive;
      e.alerted = s.alerted;
      e.awareness = s.awareness;
      e.mesh.position.set(s.x, s.y, s.z);
      e.mesh.rotation.set(e.alive ? 0 : Math.PI / 2, s.ry, 0);
      e.muzzle.material.opacity = 0;
      e.barBg.visible = e.alive && e.hp < e.maxHp;
      const ratio = Math.max(0.01, e.hp / e.maxHp);
      e.barFill.scale.x = ratio;
      e.barFill.position.x = -0.29 * (1 - ratio);
    }
  }

  clear() {
    for (const e of this.enemies) {
      this.worldGroup.remove(e.mesh);
      disposeObject(e.mesh);
    }
    this.enemies = [];
    for (const tr of this.tracers) {
      this.worldGroup.remove(tr.line);
      tr.line.geometry.dispose();
      tr.line.material.dispose();
    }
    this.tracers = [];
    for (const sp of this.sparks) {
      this.worldGroup.remove(sp.mesh);
      sp.mesh.geometry.dispose();
      sp.mesh.material.dispose();
    }
    this.sparks = [];
    for (const exp of this.explosions) {
      this.worldGroup.remove(exp);
      disposeObject(exp);
    }
    this.explosions = [];
  }
}
