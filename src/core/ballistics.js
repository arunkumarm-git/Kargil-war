/* Sub-stepped physical ballistics (Zero-GC, Pooled InstancedMesh, O(1) Spatial Hash Grid):
   - 1 draw call for up to 64 active glowing 3D tracers (no per-shot material alloc/dispose!)
   - 2 draw calls for up to 144 billboard impact smoke/spark particles (no SpriteMaterial churn!)
   - 16m x 16m ObstacleGrid spatial hash for O(1) ray-segment cover tests */
import { THREE } from './three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { ObstacleGrid } from './culling.js';

const MAX_TRACERS = 64;
const MAX_SMOKE = 96;
const MAX_SPARK = 48;

const SHARED_TRACER_GEO = new THREE.CylinderGeometry(0.022, 0.008, 1.0, 5);
SHARED_TRACER_GEO.rotateX(Math.PI / 2);

const QUAD_GEO = new THREE.PlaneGeometry(1, 1);

function makeParticlePoolMaterial(tex, additive = false) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uMap: { value: tex },
    },
    vertexShader: `
      attribute vec4 aInstData; // xyz = worldPos, w = scale
      attribute vec4 aInstCol;  // rgb = color, a = opacity
      varying vec2 vUv;
      varying vec4 vCol;
      void main() {
        vUv = uv;
        vCol = aInstCol;
        if (aInstCol.a <= 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec4 mv = viewMatrix * vec4(aInstData.xyz, 1.0);
        mv.xy += position.xy * aInstData.w;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying vec4 vCol;
      void main() {
        vec4 t = texture2D(uMap, vUv);
        gl_FragColor = vec4(t.rgb * vCol.rgb, t.a * vCol.a);
      }
    `,
  });
  mat.userData.shared = true;
  return mat;
}

class BillboardPool {
  constructor(worldGroup, maxCount, tex, additive = false) {
    this.worldGroup = worldGroup;
    this.maxCount = maxCount;
    this.geo = QUAD_GEO.clone();
    this.data = new Float32Array(maxCount * 4);
    this.col = new Float32Array(maxCount * 4);
    this.geo.setAttribute('aInstData', new THREE.InstancedBufferAttribute(this.data, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aInstCol', new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.mat = makeParticlePoolMaterial(tex, additive);
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, maxCount);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 5 : 4;
    this.mesh.count = maxCount;

    this.items = Array.from({ length: maxCount }, () => ({
      active: false,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      r: 1, g: 1, b: 1,
      baseAlpha: 0.72,
      baseScale: 0.5,
      age: 0,
      life: 0.5,
      isSpark: additive,
    }));
    this.cursor = 0;
    this.activeCount = 0;
    this._ensureAttached();
  }

  _ensureAttached() {
    if (!this.mesh.parent) this.worldGroup.add(this.mesh);
  }

  spawn(x, y, z, vx, vy, vz, colorHex, baseAlpha, baseScale, life, isSpark) {
    this._ensureAttached();
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxCount;
    const it = this.items[idx];
    if (!it.active) this.activeCount++;
    it.active = true;
    it.x = x; it.y = y; it.z = z;
    it.vx = vx; it.vy = vy; it.vz = vz;
    it.r = ((colorHex >> 16) & 255) / 255;
    it.g = ((colorHex >> 8) & 255) / 255;
    it.b = (colorHex & 255) / 255;
    it.baseAlpha = baseAlpha;
    it.baseScale = baseScale;
    it.age = 0;
    it.life = life;
    it.isSpark = isSpark;
  }

  update(dt) {
    if (this.activeCount === 0) return;
    this._ensureAttached();
    let dirty = false;
    for (let i = 0; i < this.maxCount; i++) {
      const it = this.items[i];
      if (!it.active) continue;
      dirty = true;
      it.age += dt;
      if (it.age >= it.life) {
        it.active = false;
        this.activeCount--;
        this.col[i * 4 + 3] = 0;
        continue;
      }
      it.vy -= (it.isSpark ? 14 : 2.5) * dt;
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.z += it.vz * dt;
      const u = it.age / it.life;
      const d4 = i * 4;
      this.data[d4] = it.x;
      this.data[d4 + 1] = it.y;
      this.data[d4 + 2] = it.z;
      this.data[d4 + 3] = it.baseScale * (it.isSpark ? 1 - u * 0.5 : 1 + u * 2.4);
      this.col[d4] = it.r;
      this.col[d4 + 1] = it.g;
      this.col[d4 + 2] = it.b;
      this.col[d4 + 3] = Math.max(0, it.baseAlpha * (1 - u));
    }
    if (dirty) {
      this.geo.attributes.aInstData.needsUpdate = true;
      this.geo.attributes.aInstCol.needsUpdate = true;
    }
  }

  clear() {
    for (let i = 0; i < this.maxCount; i++) {
      this.items[i].active = false;
      this.col[i * 4 + 3] = 0;
    }
    this.activeCount = 0;
    this.geo.attributes.aInstCol.needsUpdate = true;
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
  }
}

export class BallisticsSystem {
  constructor(worldGroup, audio, physics) {
    this.worldGroup = worldGroup;
    this.audio = audio;
    this.physics = physics;
    this.projectiles = [];
    this.heightAt = () => 0;
    this.obstacles = [];
    this.grid = new ObstacleGrid(16);
    this.windX = 0;

    // 1-draw-call InstancedMesh pool for ALL active tracers!
    this._tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._tracerMat.userData.shared = true;
    this._tracerMesh = new THREE.InstancedMesh(SHARED_TRACER_GEO, this._tracerMat, MAX_TRACERS);
    this._tracerMesh.count = 0;
    this._tracerMesh.frustumCulled = false;
    this._tracerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._tracerColor = new THREE.Color();
    this._tracerDummy = new THREE.Object3D();

    // 2-draw-call pooled billboard impact particles (smoke + sparks)
    this._smokePool = new BillboardPool(worldGroup, MAX_SMOKE, KargilGraphics.softSmokeTexture(), false);
    this._sparkPool = new BillboardPool(worldGroup, MAX_SPARK, KargilGraphics.starFlareTexture(), true);

    // Zero-GC scratch vectors
    this._prev = new THREE.Vector3();
    this._seg = new THREE.Vector3();
    this._mid = new THREE.Vector3();
    this._pCenter = new THREE.Vector3();
    this._cCenter = new THREE.Vector3();
    this._headPos = new THREE.Vector3();
    this._torsoPos = new THREE.Vector3();
    this._legPos = new THREE.Vector3();
    this._shotDir = new THREE.Vector3();
    this._velDir = new THREE.Vector3();
    this._projPool = [];
  }

  _ensureTracerMesh() {
    if (!this._tracerMesh.parent) this.worldGroup.add(this._tracerMesh);
  }

  configure({ heightAt, obstacles = [], windX = 0 }) {
    this.heightAt = heightAt || (() => 0);
    this.obstacles = obstacles;
    this.grid.rebuild(obstacles);
    this.windX = windX;
    this._ensureTracerMesh();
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
    if (this.projectiles.length >= MAX_TRACERS) {
      const oldest = this.projectiles.shift();
      this._projPool.push(oldest);
    }
    this._ensureTracerMesh();
    const pr = this._projPool.pop() || {
      pos: new THREE.Vector3(),
      originPos: new THREE.Vector3(),
      tail: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      damage: 0,
      gravityScale: 0.45,
      owner: 'player',
      color: 0xffe49c,
      dist: 0,
      effectiveRange: 100,
      maxDist: 140,
      suppressedPlayer: false,
      suppressedEnemies: new Set(),
    };
    pr.pos.copy(origin);
    pr.originPos.copy(origin);
    pr.tail.copy(visualOrigin);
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
    this.projectiles.push(pr);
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
    for (let i = 0; i < conf.n; i++) {
      const isSpark = !!conf.spark && i < 2;
      const pool = isSpark ? this._sparkPool : this._smokePool;
      pool.spawn(
        pos.x, pos.y, pos.z,
        (Math.random() - 0.5) * (isSpark ? 7.5 : 3.2),
        (isSpark ? 2.5 : 1.4) + Math.random() * 2.8,
        (Math.random() - 0.5) * (isSpark ? 7.5 : 3.2),
        isSpark ? conf.spark : conf.col,
        isSpark ? 0.95 : 0.72,
        isSpark ? 0.45 : 0.65,
        isSpark ? 0.16 : 0.42 + Math.random() * 0.28,
        isSpark
      );
    }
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
    const tracerDummy = this._tracerDummy;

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

      if (!dead && this.physics?.crates?.length) {
        const crates = this.physics.crates;
        for (let k = 0; k < crates.length; k++) {
          const cr = crates[k];
          if (!cr.alive) continue;
          this._cCenter.set(cr.x, cr.y + 0.34, cr.z);
          if (this._distToSegmentSq(this._cCenter, this._prev, pr.pos) < 0.3136) {
            this._velDir.copy(pr.vel).normalize();
            this.physics.damageCrate(cr, pr.damage, pr.pos, this._velDir);
            this.spawnImpact(pr.pos, 'wood');
            dead = true;
            break;
          }
        }
      }

      // O(1) spatial-hash obstacle query along segment!
      let bestObs = null;
      let bestObsDist = Infinity;
      if (!dead) {
        const segX = pr.pos.x - this._prev.x;
        const segY = pr.pos.y - this._prev.y;
        const segZ = pr.pos.z - this._prev.z;
        const segLenSq = segX * segX + segY * segY + segZ * segZ;
        const nearObs = this.grid.querySegment(this._prev.x, this._prev.z, pr.pos.x, pr.pos.z);
        for (let j = 0; j < nearObs.length; j++) {
          const o = nearObs[j];
          if (!o.blocksLOS) continue;

          if (o.isRoof) {
            const minX = o.x - o.halfW, maxX = o.x + o.halfW;
            const minZ = o.z - o.halfD, maxZ = o.z + o.halfD;
            const minY = o.yMin, maxY = o.yMax;
            let t0 = 0, t1 = 1;
            let miss = false;
            const checkAxis = (p0, dp, lo, hi) => {
              if (Math.abs(dp) < 1e-6) return p0 >= lo && p0 <= hi;
              let ta = (lo - p0) / dp;
              let tb = (hi - p0) / dp;
              if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
              t0 = Math.max(t0, ta);
              t1 = Math.min(t1, tb);
              return t0 <= t1;
            };
            if (!checkAxis(this._prev.x, segX, minX, maxX) || !checkAxis(this._prev.y, segY, minY, maxY) || !checkAxis(this._prev.z, segZ, minZ, maxZ)) {
              miss = true;
            }
            if (!miss && t0 <= 1) {
              const hitDist = Math.sqrt(segLenSq) * t0;
              if (hitDist < bestObsDist) {
                bestObs = o;
                bestObsDist = hitDist;
              }
            }
            continue;
          }

          const base = o.y ?? this.heightAt(o.x, o.z);
          const h = o.h || 1.6;
          if (pr.pos.y > base + h + 0.15 && this._prev.y > base + h + 0.15) continue;
          if (pr.pos.y < base - 0.1 && this._prev.y < base - 0.1) continue;

          const xzLenSq = segX * segX + segZ * segZ;
          const tXZ = xzLenSq > 1e-6
            ? Math.max(0, Math.min(1, ((o.x - this._prev.x) * segX + (o.z - this._prev.z) * segZ) / xzLenSq))
            : 0;
          const cx = this._prev.x + segX * tXZ;
          const cy = this._prev.y + segY * tXZ;
          const cz = this._prev.z + segZ * tXZ;
          if (cy >= base - 0.1 && cy <= base + h + 0.15) {
            const dx = cx - o.x;
            const dz = cz - o.z;
            if (dx * dx + dz * dz <= o.r * o.r) {
              const hitDist = Math.max(0, Math.hypot(cx - this._prev.x, cz - this._prev.z) - o.r * 0.5);
              if (hitDist < bestObsDist) {
                bestObs = o;
                bestObsDist = hitDist;
              }
            }
          }
        }
      }

      if (!dead && pr.owner === 'player') {
        this._shotDir.copy(pr.vel).normalize();
        let bestEnemyHit = null;
        let bestEnemyDist = Infinity;
        for (let ei = 0; ei < enemies.length; ei++) {
          const e = enemies[ei];
          if (!e.alive) continue;
          const ex = e.mesh.position.x;
          const ey = e.mesh.position.y;
          const ez = e.mesh.position.z;
          const crouchOffset = e.crouchFactor ? e.crouchFactor * 0.35 : 0;

          this._headPos.set(ex, ey + 1.66 - crouchOffset, ez);
          this._torsoPos.set(ex, ey + 1.12 - crouchOffset * 0.6, ez);
          this._legPos.set(ex, ey + 0.45, ez);

          let zone = null;
          let mult = 1;
          if (this._distToSegmentSq(this._headPos, this._prev, pr.pos) < 0.1024) {
            zone = 'head'; mult = 2.5;
          } else if (this._distToSegmentSq(this._torsoPos, this._prev, pr.pos) < 0.2704) {
            zone = 'torso'; mult = 1.0;
          } else if (this._distToSegmentSq(this._legPos, this._prev, pr.pos) < 0.1764) {
            zone = 'limb'; mult = 0.65;
          }

          if (zone) {
            const dEnemy = Math.hypot(ex - this._prev.x, ez - this._prev.z);
            if (dEnemy < bestEnemyDist) {
              bestEnemyHit = { e, zone, mult };
              bestEnemyDist = dEnemy;
            }
          } else if (
            !pr.suppressedEnemies.has(e.id) &&
            this._distToSegmentSq(this._torsoPos, this._prev, pr.pos) < 6.76
          ) {
            pr.suppressedEnemies.add(e.id);
            if (onNearEnemyMiss) onNearEnemyMiss(e);
          }
        }

        if (bestEnemyHit && bestEnemyDist <= bestObsDist + 0.15) {
          let rangeMult = 1.0;
          if (pr.dist > pr.effectiveRange) {
            const over = (pr.dist - pr.effectiveRange) / Math.max(1, pr.maxDist - pr.effectiveRange);
            rangeMult = Math.max(0.32, 1.0 - over * 0.68);
          }
          this.spawnImpact(pr.pos, 'flesh');
          if (onEnemyHit) onEnemyHit(bestEnemyHit.e, pr.damage * bestEnemyHit.mult * rangeMult, bestEnemyHit.zone, pr.pos, this._shotDir);
          dead = true;
        } else if (bestObs) {
          this.spawnImpact(pr.pos, bestObs.material || (bestObs.r > 1.4 ? 'rock' : 'dirt'));
          dead = true;
        }
      } else if (!dead && pr.owner === 'enemy' && !player.dead) {
        const hitRadius = player.prone ? 0.28 : player.crouching ? 0.42 : 0.54;
        const dPlayer = Math.hypot(pCenter.x - this._prev.x, pCenter.z - this._prev.z);
        if (bestObs && bestObsDist < dPlayer - 0.15) {
          this.spawnImpact(pr.pos, bestObs.material || (bestObs.r > 1.4 ? 'rock' : 'dirt'));
          dead = true;
        } else {
          const dSq = this._distToSegmentSq(pCenter, this._prev, pr.pos);
          if (dSq < hitRadius * hitRadius) {
            this.spawnImpact(pr.pos, 'flesh');
            this._velDir.copy(pr.vel).normalize();
            if (onPlayerHit) onPlayerHit(pr.damage, this._velDir, pr.originPos);
            dead = true;
          } else if (!pr.suppressedPlayer && dSq < 5.29) {
            pr.suppressedPlayer = true;
            this.audio.play('bulletWhiz');
            if (onNearPlayerMiss) onNearPlayerMiss();
          }
        }
      } else if (!dead && bestObs) {
        this.spawnImpact(pr.pos, bestObs.material || (bestObs.r > 1.4 ? 'rock' : 'dirt'));
        dead = true;
      }

      if (dead) {
        this.projectiles.splice(i, 1);
        this._projPool.push(pr);
      }
    }

    // Write all live tracers into 1 InstancedMesh buffer (1 draw call!)
    this._ensureTracerMesh();
    const count = this.projectiles.length;
    this._tracerMesh.count = count;
    for (let i = 0; i < count; i++) {
      const pr = this.projectiles[i];
      const tailLen = Math.min(pr.dist, 9.5);
      this._seg.copy(pr.vel).normalize();
      pr.tail.copy(pr.pos).addScaledVector(this._seg, -tailLen);
      this._mid.lerpVectors(pr.tail, pr.pos, 0.5);
      tracerDummy.position.copy(this._mid);
      tracerDummy.scale.set(1.0, 1.0, Math.max(0.5, tailLen));
      tracerDummy.lookAt(pr.pos);
      tracerDummy.updateMatrix();
      this._tracerMesh.setMatrixAt(i, tracerDummy.matrix);
      this._tracerColor.setHex(pr.color);
      this._tracerMesh.setColorAt(i, this._tracerColor);
    }
    if (count > 0) {
      this._tracerMesh.instanceMatrix.needsUpdate = true;
      if (this._tracerMesh.instanceColor) this._tracerMesh.instanceColor.needsUpdate = true;
    }

    this._smokePool.update(dt);
    this._sparkPool.update(dt);
  }

  clear() {
    while (this.projectiles.length > 0) {
      this._projPool.push(this.projectiles.pop());
    }
    this._tracerMesh.count = 0;
    if (this._tracerMesh.parent) this._tracerMesh.parent.remove(this._tracerMesh);
    this._smokePool.clear();
    this._sparkPool.clear();
  }
}
