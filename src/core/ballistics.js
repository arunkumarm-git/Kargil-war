/* Sub-stepped physical ballistics (Three.js enhanced):
   - 3D glowing tapered tracer beam meshes (clearly visible on Windows/ANGLE unlike 1px lines!)
   - Gravity drop + wind drift
   - Hit zones (head/torso/limb)
   - Soft billowing Sprite dust/smoke impacts + additive sparks
   - COD-style bullet whiz suppression */
import { THREE } from './three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';

const SHARED_TRACER_GEO = new THREE.CylinderGeometry(0.022, 0.008, 1.0, 5);
SHARED_TRACER_GEO.rotateX(Math.PI / 2); // Align axis along +Z for lookAt()

export class BallisticsSystem {
  constructor(worldGroup, audio, physics) {
    this.worldGroup = worldGroup;
    this.audio = audio;
    this.physics = physics;
    this.projectiles = [];
    this.particles = [];
    this.heightAt = () => 0;
    this.obstacles = [];
    this.windX = 0;

    this._prev = new THREE.Vector3();
    this._seg = new THREE.Vector3();
    this._mid = new THREE.Vector3();
  }

  configure({ heightAt, obstacles = [], windX = 0 }) {
    this.heightAt = heightAt || (() => 0);
    this.obstacles = obstacles;
    this.windX = windX;
  }

  fire({
    origin,
    visualOrigin = origin,
    direction,
    speed = 195,
    damage = 28,
    gravityScale = 0.45,
    owner = 'player',
    color = 0xffe49c,
    effectiveRange = 100,
    maxDist = 140,
  }) {
    const dir = direction.clone().normalize();
    const vel = dir.multiplyScalar(speed);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(SHARED_TRACER_GEO, mat);
    beam.position.copy(visualOrigin);
    this.worldGroup.add(beam);

    this.projectiles.push({
      pos: origin.clone(),
      originPos: origin.clone(),
      tail: visualOrigin.clone(),
      vel,
      damage,
      gravityScale,
      owner,
      dist: 0,
      effectiveRange,
      maxDist,
      beam,
      suppressedPlayer: false,
      suppressedEnemies: new Set(),
    });
  }

  spawnImpact(pos, surface = 'rock') {
    const conf = {
      rock: { col: 0xa69d92, spark: 0xffd27a, n: 4, sfx: 'impactRock' },
      dirt: { col: 0x998060, spark: null, n: 5, sfx: 'impactDirt' },
      wood: { col: 0x8a673c, spark: null, n: 4, sfx: 'impactWood' },
      metal: { col: 0xffcc66, spark: 0xfff3ba, n: 5, sfx: 'impactMetal' },
      flesh: { col: 0xba4530, spark: null, n: 3, sfx: null },
    }[surface] || { col: 0x999084, spark: null, n: 3, sfx: null };

    if (conf.sfx) this.audio.play(conf.sfx);
    const smokeTex = KargilGraphics.softSmokeTexture();

    for (let i = 0; i < conf.n; i++) {
      const isSpark = !!conf.spark && i < 2;
      const mat = new THREE.SpriteMaterial({
        map: isSpark ? KargilGraphics.starFlareTexture() : smokeTex,
        color: isSpark ? conf.spark : conf.col,
        transparent: true,
        opacity: isSpark ? 0.95 : 0.72,
        blending: isSpark ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(pos);
      const baseScale = isSpark ? 0.45 : 0.65;
      sprite.scale.setScalar(baseScale);
      this.worldGroup.add(sprite);
      this.particles.push({
        mesh: sprite,
        vx: (Math.random() - 0.5) * (isSpark ? 7.5 : 3.2),
        vy: (isSpark ? 2.5 : 1.4) + Math.random() * 2.8,
        vz: (Math.random() - 0.5) * (isSpark ? 7.5 : 3.2),
        age: 0,
        life: isSpark ? 0.16 : 0.42 + Math.random() * 0.28,
        baseScale,
        isSpark,
      });
    }
  }

  _distToSegmentSq(p, a, b) {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abz = b.z - a.z;
    const lenSq = abx * abx + aby * aby + abz * abz;
    if (lenSq < 1e-6) return p.distanceToSquared(a);
    let t = ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const cx = a.x + abx * t;
    const cy = a.y + aby * t;
    const cz = a.z + abz * t;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const dz = p.z - cz;
    return dx * dx + dy * dy + dz * dz;
  }

  update(dt, { player, enemies, onEnemyHit, onPlayerHit, onNearPlayerMiss, onNearEnemyMiss }) {
    const pCenter = player.getCenterWorldPos(new THREE.Vector3());

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      this._prev.copy(pr.pos);

      pr.vel.x += this.windX * dt;
      pr.vel.y -= 9.81 * pr.gravityScale * dt;
      pr.pos.addScaledVector(pr.vel, dt);
      pr.dist += this._prev.distanceTo(pr.pos);

      let dead = pr.dist >= pr.maxDist;

      const gy = this.heightAt(pr.pos.x, pr.pos.z);
      if (!dead && pr.pos.y <= gy) {
        pr.pos.y = gy + 0.04;
        this.spawnImpact(pr.pos, gy > 10 ? 'rock' : 'dirt');
        dead = true;
      }

      if (!dead && this.physics?.crates) {
        for (const cr of this.physics.crates) {
          if (!cr.alive) continue;
          const cCenter = new THREE.Vector3(cr.x, cr.y + 0.34, cr.z);
          if (this._distToSegmentSq(cCenter, this._prev, pr.pos) < 0.56 * 0.56) {
            this.physics.damageCrate(cr, pr.damage, pr.pos, pr.vel.clone().normalize());
            this.spawnImpact(pr.pos, 'wood');
            dead = true;
            break;
          }
        }
      }

      // Ray-ordered obstacle vs enemy hit test (supports overhead roofs/boxes + full-radius solid cylinders!)
      let bestObs = null;
      if (!dead) {
        const segX = pr.pos.x - this._prev.x;
        const segY = pr.pos.y - this._prev.y;
        const segZ = pr.pos.z - this._prev.z;
        const segLenSq = segX * segX + segY * segY + segZ * segZ;
        for (let j = 0; j < this.obstacles.length; j++) {
          const o = this.obstacles[j];
          if (!o.blocksLOS) continue;

          if (o.isRoof) {
            // Exact AABB slab test for culvert concrete roofs & overhangs (blocks Gunship overhead fire!)
            const minX = o.x - o.halfW, maxX = o.x + o.halfW;
            const minZ = o.z - o.halfD, maxZ = o.z + o.halfD;
            const minY = o.yMin, maxY = o.yMax;
            let t0 = 0, t1 = 1;
            const axes = [
              [this._prev.x, segX, minX, maxX],
              [this._prev.y, segY, minY, maxY],
              [this._prev.z, segZ, minZ, maxZ],
            ];
            let miss = false;
            for (const [p0, dp, lo, hi] of axes) {
              if (Math.abs(dp) < 1e-6) {
                if (p0 < lo || p0 > hi) { miss = true; break; }
              } else {
                let ta = (lo - p0) / dp;
                let tb = (hi - p0) / dp;
                if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
                t0 = Math.max(t0, ta);
                t1 = Math.min(t1, tb);
                if (t0 > t1) { miss = true; break; }
              }
            }
            if (!miss && t0 <= 1) {
              const hitDist = Math.sqrt(segLenSq) * t0;
              if (!bestObs || hitDist < bestObs.dist) {
                bestObs = { o, dist: hitDist };
              }
            }
            continue;
          }

          const base = o.y ?? this.heightAt(o.x, o.z);
          const h = o.h || 1.6;
          if (pr.pos.y > base + h + 0.15 && this._prev.y > base + h + 0.15) continue;
          if (pr.pos.y < base - 0.1 && this._prev.y < base - 0.1) continue;

          // Closest point in XZ along bullet segment against FULL obstacle radius o.r (zero 12% shrink gaps!)
          const xzLenSq = segX * segX + segZ * segZ;
          const tXZ = xzLenSq > 1e-6
            ? THREE.MathUtils.clamp(((o.x - this._prev.x) * segX + (o.z - this._prev.z) * segZ) / xzLenSq, 0, 1)
            : 0;
          const cx = this._prev.x + segX * tXZ;
          const cy = this._prev.y + segY * tXZ;
          const cz = this._prev.z + segZ * tXZ;
          if (cy >= base - 0.1 && cy <= base + h + 0.15) {
            const dx = cx - o.x;
            const dz = cz - o.z;
            if (dx * dx + dz * dz <= o.r * o.r) {
              const hitDist = Math.max(0, Math.hypot(cx - this._prev.x, cz - this._prev.z) - o.r * 0.5);
              if (!bestObs || hitDist < bestObs.dist) {
                bestObs = { o, dist: hitDist };
              }
            }
          }
        }
      }

      if (!dead && pr.owner === 'player') {
        const shotDir = pr.vel.clone().normalize();
        let bestEnemyHit = null;
        for (const e of enemies) {
          if (!e.alive) continue;
          const ex = e.mesh.position.x;
          const ey = e.mesh.position.y;
          const ez = e.mesh.position.z;
          const crouchOffset = e.crouchFactor ? e.crouchFactor * 0.35 : 0;

          const headPos = new THREE.Vector3(ex, ey + 1.66 - crouchOffset, ez);
          const torsoPos = new THREE.Vector3(ex, ey + 1.12 - crouchOffset * 0.6, ez);
          const legPos = new THREE.Vector3(ex, ey + 0.45, ez);

          let zone = null;
          let mult = 1;
          if (this._distToSegmentSq(headPos, this._prev, pr.pos) < 0.32 * 0.32) {
            zone = 'head';
            mult = 2.5;
          } else if (this._distToSegmentSq(torsoPos, this._prev, pr.pos) < 0.52 * 0.52) {
            zone = 'torso';
            mult = 1.0;
          } else if (this._distToSegmentSq(legPos, this._prev, pr.pos) < 0.42 * 0.42) {
            zone = 'limb';
            mult = 0.65;
          }

          if (zone) {
            const dEnemy = Math.hypot(ex - this._prev.x, ez - this._prev.z);
            if (!bestEnemyHit || dEnemy < bestEnemyHit.dist) {
              bestEnemyHit = { e, zone, mult, dist: dEnemy };
            }
          } else if (
            !pr.suppressedEnemies.has(e.id) &&
            this._distToSegmentSq(torsoPos, this._prev, pr.pos) < 2.6 * 2.6
          ) {
            pr.suppressedEnemies.add(e.id);
            if (onNearEnemyMiss) onNearEnemyMiss(e);
          }
        }

        if (bestEnemyHit && (!bestObs || bestEnemyHit.dist <= bestObs.dist + 0.15)) {
          let rangeMult = 1.0;
          if (pr.dist > pr.effectiveRange) {
            const over = (pr.dist - pr.effectiveRange) / Math.max(1, pr.maxDist - pr.effectiveRange);
            rangeMult = Math.max(0.32, 1.0 - over * 0.68);
          }
          this.spawnImpact(pr.pos, 'flesh');
          if (onEnemyHit) onEnemyHit(bestEnemyHit.e, pr.damage * bestEnemyHit.mult * rangeMult, bestEnemyHit.zone, pr.pos, shotDir);
          dead = true;
        } else if (bestObs) {
          this.spawnImpact(pr.pos, bestObs.o.material || (bestObs.o.r > 1.4 ? 'rock' : 'dirt'));
          dead = true;
        }
      } else if (!dead && pr.owner === 'enemy' && !player.dead) {
        const hitRadius = player.prone ? 0.28 : player.crouching ? 0.42 : 0.54;
        const dPlayer = Math.hypot(pCenter.x - this._prev.x, pCenter.z - this._prev.z);
        if (bestObs && bestObs.dist < dPlayer - 0.15) {
          this.spawnImpact(pr.pos, bestObs.o.material || (bestObs.o.r > 1.4 ? 'rock' : 'dirt'));
          dead = true;
        } else {
          const dSq = this._distToSegmentSq(pCenter, this._prev, pr.pos);
          if (dSq < hitRadius * hitRadius) {
            this.spawnImpact(pr.pos, 'flesh');
            if (onPlayerHit) onPlayerHit(pr.damage, pr.vel.clone().normalize(), pr.originPos);
            dead = true;
          } else if (!pr.suppressedPlayer && dSq < 2.3 * 2.3) {
            pr.suppressedPlayer = true;
            this.audio.play('bulletWhiz');
            if (onNearPlayerMiss) onNearPlayerMiss();
          }
        }
      } else if (!dead && bestObs) {
        this.spawnImpact(pr.pos, bestObs.o.material || (bestObs.o.r > 1.4 ? 'rock' : 'dirt'));
        dead = true;
      }

      // Position & stretch 3D tracer beam along flight direction
      const tailLen = Math.min(pr.dist, 9.5);
      const dirN = this._seg.copy(pr.vel).normalize();
      pr.tail.copy(pr.pos).addScaledVector(dirN, -tailLen);
      this._mid.lerpVectors(pr.tail, pr.pos, 0.5);
      pr.beam.position.copy(this._mid);
      pr.beam.scale.set(1.0, 1.0, Math.max(0.5, tailLen));
      pr.beam.lookAt(pr.pos);

      if (dead) {
        this.worldGroup.remove(pr.beam);
        pr.beam.material.dispose();
        this.projectiles.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      pt.vy -= (pt.isSpark ? 14 : 2.5) * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      const u = pt.age / pt.life;
      pt.mesh.scale.setScalar(pt.baseScale * (pt.isSpark ? 1 - u * 0.5 : 1 + u * 2.4));
      pt.mesh.material.opacity = Math.max(0, (pt.isSpark ? 0.95 : 0.72) * (1 - u));
      if (pt.age >= pt.life) {
        this.worldGroup.remove(pt.mesh);
        pt.mesh.material.dispose();
        this.particles.splice(i, 1);
      }
    }
  }

  clear() {
    for (const pr of this.projectiles) {
      this.worldGroup.remove(pr.beam);
      pr.beam.material.dispose();
    }
    this.projectiles = [];
    for (const pt of this.particles) {
      this.worldGroup.remove(pt.mesh);
      pt.mesh.material.dispose();
    }
    this.particles = [];
  }
}
