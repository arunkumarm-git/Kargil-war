/* Bullets with travel time, drop and wind. Each frame they are moved in one step and tested along the whole
   path, so fast rounds never pass through thin cover. What they look like is in particles.js. */
import { THREE } from './three-global.js';
import { ObstacleGrid } from './culling.js';
import { hitCover, hitSoldier } from './hitbox.js';
import { impactOf, linear } from './particles.js';

const MAX_ROUNDS = 64;
const ZONE_DAMAGE = { head: 2.5, torso: 1, limb: 0.65 };
const RICOCHETS = 0.14; // Share of the rounds striking stone or metal that glance off and are heard to
const UP = new THREE.Vector3(0, 1, 0);
const JOIN = 26; // The player's rounds fly from his eye; their tracers leave the gun and join the path by here

export class BallisticsSystem {
  constructor(audio, physics, particles) {
    this.audio = audio;
    this.physics = physics;
    this.particles = particles;
    this.decals = null; // Set by the chapter manager
    this.projectiles = [];
    this.heightAt = () => 0;
    this.obstacles = [];
    this.grid = new ObstacleGrid(16);
    this.windX = 0;
    this.surfaceAt = null; // (x, z) => ground material, set per chapter

    this._shots = 0;
    this._spare = [];
    this._prev = new THREE.Vector3();
    this._seg = new THREE.Vector3();
    this._pCenter = new THREE.Vector3();
    this._cCenter = new THREE.Vector3();
    this._velDir = new THREE.Vector3();
    this._hit = new THREE.Vector3();
    this._normal = new THREE.Vector3();
    this._faceNormal = new THREE.Vector3();
    this._tail = new THREE.Vector3();
    this._head = new THREE.Vector3();
  }

  configure({ heightAt, obstacles = [], windX = 0 }) {
    this.heightAt = heightAt || (() => 0);
    this.obstacles = obstacles;
    this.grid.rebuild(obstacles);
    this.windX = windX;
    this.particles.configure({ heightAt });
  }

  /* visualOrigin: the muzzle, for the flash, the smoke and the start of the tracer. flash: its size, 0 for none. */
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
    flash = 1,
  }) {
    if (this.projectiles.length >= MAX_ROUNDS) this._spare.push(this.projectiles.shift());
    const pr = this._spare.pop() || { pos: new THREE.Vector3(), originPos: new THREE.Vector3(), offset: new THREE.Vector3(), vel: new THREE.Vector3(), suppressedEnemies: new Set() };
    pr.pos.copy(origin);
    pr.originPos.copy(origin);
    pr.offset.subVectors(visualOrigin, origin);
    pr.vel.copy(direction).normalize().multiplyScalar(speed);
    pr.damage = damage;
    pr.gravityScale = gravityScale;
    pr.owner = owner;
    pr.color = color;
    pr.dist = 0;
    pr.effectiveRange = effectiveRange;
    pr.maxDist = maxDist;
    pr.suppressedPlayer = false;
    pr.suppressedEnemies.clear();
    // One of his rounds in three is a tracer; the rest leave only a faint line. Enemy fire always shows where it is from
    this._shots += 1;
    pr.glow = owner !== 'player' ? 7 : this._shots % 3 === 0 ? 8 : 1.6;
    this.projectiles.push(pr);

    if (flash > 0) this.particles.muzzle(visualOrigin, this._velDir.copy(pr.vel).normalize(), flash);
  }

  /* normal: the way the surface faces; debris flies off along it. */
  spawnImpact(pos, surface = 'rock', normal = UP) {
    const { sfx } = impactOf(surface);
    if (sfx) this.audio.play(sfx, { pos });
    if ((sfx === 'impactRock' || sfx === 'impactMetal') && Math.random() < RICOCHETS) this.audio.play('ricochet', { pos });
    this.particles.impact(pos, surface, normal);
  }

  /* A column of water thrown up; size 1 is a man falling in, 3 a shell. */
  splash(x, y, z, size = 1) {
    this.particles.splash(x, y, z, size);
  }

  /* An explosion; size 1 is a hand grenade. */
  blast(x, y, z, size = 1) {
    this.particles.blast(x, y, z, size, this.groundSurface(x, z));
  }

  groundSurface(x, z) {
    const s = this.surfaceAt?.(x, z) || 'dirt';
    return s === 'gravel' ? 'dirt' : s === 'road' ? 'rock' : s;
  }

  _groundNormal(x, z) {
    const e = 0.4;
    return this._normal.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize();
  }

  /* How far along a-b (0..1) it goes into the ground, or Infinity. Looks every 0.8 m, so a
     fast round cannot skip through a crest. */
  _hitGround(a, b) {
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.8));
    let last = Math.max(0, a.y - this.heightAt(a.x, a.z));
    for (let k = 1; k <= n; k++) {
      this._seg.lerpVectors(a, b, k / n);
      const gap = this._seg.y - this.heightAt(this._seg.x, this._seg.z);
      if (gap <= 0) return (k - 1 + last / Math.max(0.001, last - gap)) / n;
      last = gap;
    }
    return Infinity;
  }

  _distToSegmentSq(p, a, b) {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abz = b.z - a.z;
    const lenSq = abx * abx + aby * aby + abz * abz;
    if (lenSq < 1e-6) return p.distanceToSquared(a);
    let t = ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / lenSq;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = p.x - (a.x + abx * t);
    const dy = p.y - (a.y + aby * t);
    const dz = p.z - (a.z + abz * t);
    return dx * dx + dy * dy + dz * dz;
  }

  update(dt, { player, enemies, onEnemyHit, onPlayerHit, onNearPlayerMiss, onNearEnemyMiss }) {
    const pCenter = player.getCenterWorldPos(this._pCenter);

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      this._prev.copy(pr.pos);

      pr.vel.x += this.windX * dt;
      pr.vel.y -= 9.81 * pr.gravityScale * dt;
      pr.pos.addScaledVector(pr.vel, dt);
      pr.dist += this._prev.distanceTo(pr.pos);

      let dead = pr.dist >= pr.maxDist;

      // Shorten this frame's path to the first solid thing on it; only soldiers in front of
      // that can be hit
      let stop = null; // 'ground', 'cover' or 'crate'
      let cover = null;
      let crate = null;
      if (!dead) {
        const ground = this._hitGround(this._prev, pr.pos);
        if (ground <= 1) {
          stop = 'ground';
          pr.pos.lerpVectors(this._prev, pr.pos, ground);
          pr.pos.y = this.heightAt(pr.pos.x, pr.pos.z) + 0.02;
          this._groundNormal(pr.pos.x, pr.pos.z);
        }

        let first = Infinity;
        for (const o of this.grid.querySegment(this._prev.x, this._prev.z, pr.pos.x, pr.pos.z)) {
          if (!o.blocksLOS) continue;
          const t = hitCover(o, this._prev, pr.pos, this._faceNormal);
          if (t >= first) continue;
          first = t;
          cover = o;
          this._normal.copy(this._faceNormal);
        }
        if (cover) {
          stop = 'cover';
          pr.pos.lerpVectors(this._prev, pr.pos, first);
        }

        for (const cr of this.physics?.crates || []) {
          if (!cr.alive) continue;
          this._cCenter.set(cr.x, cr.y + 0.34, cr.z);
          if (this._distToSegmentSq(this._cCenter, this._prev, pr.pos) >= 0.3136) continue;
          stop = 'crate';
          crate = cr;
          break;
        }
      }

      this._velDir.copy(pr.vel).normalize();
      if (!dead && pr.owner === 'player') {
        let struck = null;
        let first = Infinity;
        let zone = null;
        for (const e of enemies) {
          if (!e.alive) continue;
          const hit = hitSoldier(e.mesh, this._prev, pr.pos, e.crouchFactor || 0);
          if (hit) {
            if (hit.t < first) {
              struck = e;
              first = hit.t;
              zone = hit.zone;
            }
          } else if (!pr.suppressedEnemies.has(e.id)) {
            this._cCenter.copy(e.mesh.position).y += 1;
            if (this._distToSegmentSq(this._cCenter, this._prev, pr.pos) < 6.76) {
              pr.suppressedEnemies.add(e.id);
              if (onNearEnemyMiss) onNearEnemyMiss(e);
            }
          }
        }
        if (struck) {
          let rangeMult = 1.0;
          if (pr.dist > pr.effectiveRange) {
            const over = (pr.dist - pr.effectiveRange) / Math.max(1, pr.maxDist - pr.effectiveRange);
            rangeMult = Math.max(0.32, 1.0 - over * 0.68);
          }
          const point = new THREE.Vector3().lerpVectors(this._prev, pr.pos, first);
          pr.pos.copy(point);
          point.addScaledVector(this._velDir, -0.12);
          this._normal.copy(this._velDir).negate();
          this.spawnImpact(point, 'flesh', this._normal);
          if (onEnemyHit) onEnemyHit(struck, pr.damage * ZONE_DAMAGE[zone] * rangeMult, zone, point, this._velDir);
          dead = true;
          stop = null;
        }
      } else if (!dead && pr.owner === 'enemy' && !player.dead) {
        const hit = hitSoldier(player.mesh, this._prev, pr.pos, player.crouching ? 1 : 0);
        if (hit) {
          this._hit.lerpVectors(this._prev, pr.pos, hit.t);
          pr.pos.copy(this._hit);
          this._normal.copy(this._velDir).negate();
          this.spawnImpact(this._hit, 'flesh', this._normal);
          if (onPlayerHit) onPlayerHit(pr.damage, this._velDir, pr.originPos);
          dead = true;
          stop = null;
        } else if (!pr.suppressedPlayer && this._distToSegmentSq(pCenter, this._prev, pr.pos) < 5.29) {
          pr.suppressedPlayer = true;
          this.audio.play('bulletWhiz', { pos: pr.pos });
          if (onNearPlayerMiss) onNearPlayerMiss();
        }
      }

      if (!dead && stop) {
        if (stop === 'crate') {
          this.physics.damageCrate(crate, pr.damage, pr.pos, this._velDir);
          this.spawnImpact(pr.pos, 'wood');
        } else {
          const surface = stop === 'cover' ? cover.material || 'rock' : this.groundSurface(pr.pos.x, pr.pos.z);
          this.spawnImpact(pr.pos, surface, this._normal);
          // Only where the exact surface is known: other cover is a rough cylinder, and a mark would hang in the air
          if (stop === 'ground' || cover.mesh) this.decals?.stampBullet(pr.pos, this._normal, impactOf(surface).hole);
        }
        dead = true;
      }

      this._drawTracer(pr, dt);
      if (dead) {
        this.projectiles.splice(i, 1);
        this._spare.push(pr);
      }
    }
  }

  /* As long as the distance it covers in a frame, so the streaks join up into a line. */
  _drawTracer(pr, dt) {
    const s = pr.dist;
    const length = Math.min(s, THREE.MathUtils.clamp(pr.vel.length() * dt * 1.25, 3, 8));
    const pull = (d) => Math.max(0, 1 - d / JOIN) ** 2;
    this._head.copy(pr.pos).addScaledVector(pr.offset, pull(s));
    this._tail.copy(pr.pos).addScaledVector(this._velDir, -length).addScaledVector(pr.offset, pull(s - length));
    this.particles.streak(this._tail, this._head, 0.011, linear(pr.color), pr.glow);
  }

  clear() {
    this._spare.push(...this.projectiles);
    this.projectiles.length = 0;
    this.particles.clear();
  }
}
