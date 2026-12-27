/* Sub-stepped physical ballistics: velocity + gravity drop + tracer tails,
   hit zones (head/torso/limb), surface-aware impacts, and COD-style suppression. */
import { THREE } from './three-global.js';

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

    this._p = new THREE.Vector3();
    this._prev = new THREE.Vector3();
    this._seg = new THREE.Vector3();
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
    maxDist = 140,
  }) {
    const dir = direction.clone().normalize();
    const vel = dir.multiplyScalar(speed);
    const geo = new THREE.BufferGeometry().setFromPoints([visualOrigin.clone(), visualOrigin.clone()]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 });
    const line = new THREE.Line(geo, mat);
    this.worldGroup.add(line);

    this.projectiles.push({
      pos: origin.clone(),
      tail: visualOrigin.clone(),
      vel,
      damage,
      gravityScale,
      owner,
      dist: 0,
      maxDist,
      line,
      suppressedPlayer: false,
      suppressedEnemies: new Set(),
    });
  }

  spawnImpact(pos, surface = 'rock') {
    const conf = {
      rock: { col: 0x999084, spark: 0xffd088, n: 4, sfx: 'impactRock' },
      dirt: { col: 0x8d7656, spark: null, n: 5, sfx: 'impactDirt' },
      wood: { col: 0x7c5c36, spark: null, n: 5, sfx: 'impactWood' },
      metal: { col: 0xffcc66, spark: 0xfff0aa, n: 5, sfx: 'impactMetal' },
      flesh: { col: 0xc24832, spark: null, n: 3, sfx: null },
    }[surface] || { col: 0x999084, spark: null, n: 3, sfx: null };

    if (conf.sfx) this.audio.play(conf.sfx);
    for (let i = 0; i < conf.n; i++) {
      const mesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(surface === 'dirt' ? 0.14 : 0.085, 0),
        new THREE.MeshBasicMaterial({
          color: conf.spark && i === 0 ? conf.spark : conf.col,
          transparent: true,
          opacity: 0.92,
        })
      );
      mesh.position.copy(pos);
      this.worldGroup.add(mesh);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 4.5,
        vy: 1.5 + Math.random() * 3.5,
        vz: (Math.random() - 0.5) * 4.5,
        age: 0,
        life: 0.25 + Math.random() * 0.22,
      });
    }
  }

  /* Distance squared between point C and segment A→B */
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

      // 1. Check terrain impact
      const gy = this.heightAt(pr.pos.x, pr.pos.z);
      if (!dead && pr.pos.y <= gy) {
        pr.pos.y = gy + 0.04;
        this.spawnImpact(pr.pos, gy > 10 ? 'rock' : 'dirt');
        dead = true;
      }

      // 2. Check destructible wooden crates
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

      // 3. Check static cover obstacles
      if (!dead) {
        for (let j = 0; j < this.obstacles.length; j++) {
          const o = this.obstacles[j];
          if (!o.blocksLOS) continue;
          const base = o.y ?? this.heightAt(o.x, o.z);
          const h = o.h || 1.6;
          if (pr.pos.y > base + h + 0.2 && this._prev.y > base + h + 0.2) continue;
          const mid = new THREE.Vector3(o.x, Math.min(base + h, Math.max(base, pr.pos.y)), o.z);
          if (this._distToSegmentSq(mid, this._prev, pr.pos) < (o.r * 0.92) ** 2) {
            this.spawnImpact(pr.pos, o.material || (o.r > 1.4 ? 'rock' : 'dirt'));
            dead = true;
            break;
          }
        }
      }

      // 4. Hit & suppression checks
      if (!dead && pr.owner === 'player') {
        const shotDir = pr.vel.clone().normalize();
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
          if (this._distToSegmentSq(headPos, this._prev, pr.pos) < 0.28 * 0.28) {
            zone = 'head';
            mult = 2.5;
          } else if (this._distToSegmentSq(torsoPos, this._prev, pr.pos) < 0.46 * 0.46) {
            zone = 'torso';
            mult = 1.0;
          } else if (this._distToSegmentSq(legPos, this._prev, pr.pos) < 0.38 * 0.38) {
            zone = 'limb';
            mult = 0.65;
          }

          if (zone) {
            this.spawnImpact(pr.pos, 'flesh');
            if (onEnemyHit) onEnemyHit(e, pr.damage * mult, zone, pr.pos, shotDir);
            dead = true;
            break;
          } else if (
            !pr.suppressedEnemies.has(e.id) &&
            this._distToSegmentSq(torsoPos, this._prev, pr.pos) < 2.6 * 2.6
          ) {
            pr.suppressedEnemies.add(e.id);
            if (onNearEnemyMiss) onNearEnemyMiss(e);
          }
        }
      } else if (!dead && pr.owner === 'enemy' && !player.dead) {
        const hitRadius = player.crouching ? 0.42 : 0.54;
        const dSq = this._distToSegmentSq(pCenter, this._prev, pr.pos);
        if (dSq < hitRadius * hitRadius) {
          this.spawnImpact(pr.pos, 'flesh');
          if (onPlayerHit) onPlayerHit(pr.damage, pr.vel.clone().normalize());
          dead = true;
        } else if (!pr.suppressedPlayer && dSq < 2.3 * 2.3) {
          pr.suppressedPlayer = true;
          this.audio.play('bulletWhiz');
          if (onNearPlayerMiss) onNearPlayerMiss();
        }
      }

      // Update glowing tracer segment
      const tailLen = Math.min(pr.dist, 8.5);
      const dirN = this._seg.copy(pr.vel).normalize();
      pr.tail.copy(pr.pos).addScaledVector(dirN, -tailLen);
      const attr = pr.line.geometry.attributes.position;
      attr.setXYZ(0, pr.tail.x, pr.tail.y, pr.tail.z);
      attr.setXYZ(1, pr.pos.x, pr.pos.y, pr.pos.z);
      attr.needsUpdate = true;

      if (dead) {
        this.worldGroup.remove(pr.line);
        pr.line.geometry.dispose();
        pr.line.material.dispose();
        this.projectiles.splice(i, 1);
      }
    }

    // Update impact dust/sparks
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      pt.vy -= 12 * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.scale.setScalar(1 + pt.age * 3.5);
      pt.mesh.material.opacity = Math.max(0, 1 - pt.age / pt.life);
      if (pt.age >= pt.life) {
        this.worldGroup.remove(pt.mesh);
        pt.mesh.geometry.dispose();
        pt.mesh.material.dispose();
        this.particles.splice(i, 1);
      }
    }
  }

  clear() {
    for (const pr of this.projectiles) {
      this.worldGroup.remove(pr.line);
      pr.line.geometry.dispose();
      pr.line.material.dispose();
    }
    this.projectiles = [];
    for (const pt of this.particles) {
      this.worldGroup.remove(pt.mesh);
      pt.mesh.geometry.dispose();
      pt.mesh.material.dispose();
    }
    this.particles = [];
  }
}
