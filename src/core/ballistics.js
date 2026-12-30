/* Sub-stepped physical ballistics (Zero-GC, Pooled InstancedMesh, O(1) Spatial Hash Grid):
   - 1 draw call for up to 64 active glowing 3D tracers (no per-shot material alloc/dispose!)
   - 2 draw calls for up to 144 billboard impact smoke/spark particles (no SpriteMaterial churn!)
   - 16m x 16m ObstacleGrid spatial hash for O(1) ray-segment cover tests */
import { THREE } from './three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';
import { ObstacleGrid } from './culling.js';
import { hitCover, hitSoldier } from './hitbox.js';

const MAX_TRACERS = 64;
const MAX_SMOKE = 320;
const MAX_SPARK = 160;

/* How a particle moves: growth over its life, gravity (negative rises), and air drag. */
const STYLE = {
  dust: { grow: 2.4, gravity: 2.5, drag: 1.5 },
  spark: { grow: -0.5, gravity: 14, drag: 0 },
  chip: { grow: 0, gravity: 16, drag: 0 },
  fire: { grow: 1.5, gravity: -3, drag: 4 },
  smoke: { grow: 2.4, gravity: -1.4, drag: 2.2 },
};
const toLinear = (v) => Math.pow(v / 255, 2.2);

const SHARED_TRACER_GEO = new THREE.CylinderGeometry(0.022, 0.008, 1.0, 5);
SHARED_TRACER_GEO.rotateX(Math.PI / 2);

const QUAD_GEO = new THREE.PlaneGeometry(1, 1);

const UP = new THREE.Vector3(0, 1, 0);
const ZONE_DAMAGE = { head: 2.5, torso: 1, limb: 0.65 };
const IMPACTS = {
  rock: { color: 0xa69d92, chip: 0x5d574f, dust: 4, chips: 4, sparks: 2, sfx: 'impactRock' },
  dirt: { color: 0x998060, chip: 0x4d3f2f, dust: 5, chips: 5, sparks: 0, sfx: 'impactDirt' },
  snow: { color: 0xe3eaf2, chip: 0xd5dde8, dust: 6, chips: 5, sparks: 0, sfx: 'impactSnow' },
  wood: { color: 0x8a673c, chip: 0x7a5a34, dust: 3, chips: 6, sparks: 0, sfx: 'impactWood' },
  metal: { color: 0x8d8d8a, chip: 0x3b3d3f, dust: 1, chips: 1, sparks: 8, sfx: 'impactMetal' },
  water: { color: 0xdfeaf0, chip: 0xc4d8e2, dust: 5, chips: 8, sparks: 0, sfx: 'splash' },
  flesh: { color: 0x7a2018, chip: 0x5a120d, dust: 3, chips: 3, sparks: 0, sfx: null },
};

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
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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
    this.glow = additive ? 2.2 : 1;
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
      style: STYLE.dust,
    }));
    this.cursor = 0;
    this.activeCount = 0;
    this._ensureAttached();
  }

  _ensureAttached() {
    if (!this.mesh.parent) this.worldGroup.add(this.mesh);
  }

  spawn(x, y, z, vx, vy, vz, colorHex, baseAlpha, baseScale, life, style) {
    this._ensureAttached();
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxCount;
    const it = this.items[idx];
    if (!it.active) this.activeCount++;
    it.active = true;
    it.x = x; it.y = y; it.z = z;
    it.vx = vx; it.vy = vy; it.vz = vz;
    it.r = toLinear((colorHex >> 16) & 255) * this.glow;
    it.g = toLinear((colorHex >> 8) & 255) * this.glow;
    it.b = toLinear(colorHex & 255) * this.glow;
    it.baseAlpha = baseAlpha;
    it.baseScale = baseScale;
    it.age = 0;
    it.life = life;
    it.style = style;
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
      const { grow, gravity, drag } = it.style;
      if (drag > 0) {
        const k = Math.exp(-drag * dt);
        it.vx *= k; it.vy *= k; it.vz *= k;
      }
      it.vy -= gravity * dt;
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.z += it.vz * dt;
      const u = it.age / it.life;
      const d4 = i * 4;
      this.data[d4] = it.x;
      this.data[d4 + 1] = it.y;
      this.data[d4 + 2] = it.z;
      this.data[d4 + 3] = it.baseScale * (1 + u * grow);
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
    this.surfaceAt = null; // (x, z) => ground material, set per chapter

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
    this._sparkPool = new BillboardPool(worldGroup, MAX_SPARK, KargilGraphics.softSmokeTexture(), true);

    // Zero-GC scratch vectors
    this._prev = new THREE.Vector3();
    this._seg = new THREE.Vector3();
    this._mid = new THREE.Vector3();
    this._pCenter = new THREE.Vector3();
    this._cCenter = new THREE.Vector3();
    this._velDir = new THREE.Vector3();
    this._hit = new THREE.Vector3();
    this._normal = new THREE.Vector3();
    this._faceNormal = new THREE.Vector3();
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

    // Powder smoke drifting off the muzzle
    const v = visualOrigin;
    this._smokePool.spawn(v.x, v.y, v.z, direction.x * 1.6, 0.25, direction.z * 1.6, 0xb9b6ae, 0.2, 0.16, 0.5 + Math.random() * 0.3, STYLE.smoke);
  }

  /* normal: the way the surface faces; dust and chips fly off along it. */
  spawnImpact(pos, surface = 'rock', normal = UP) {
    const conf = IMPACTS[surface] || IMPACTS.dirt;
    if (conf.sfx) this.audio.play(conf.sfx, { pos });
    const kick = (speed, spread, axis) => normal[axis] * speed * (0.5 + Math.random()) + (Math.random() - 0.5) * spread;
    const { x, y, z } = pos;
    for (let i = 0; i < conf.dust; i++) {
      this._smokePool.spawn(x, y, z, kick(3.2, 1.8, 'x'), kick(3.2, 1.8, 'y') + 0.4, kick(3.2, 1.8, 'z'),
        conf.color, 0.6, 0.22 + Math.random() * 0.2, 0.45 + Math.random() * 0.45, STYLE.dust);
    }
    for (let i = 0; i < conf.chips; i++) {
      this._smokePool.spawn(x, y, z, kick(4.5, 4, 'x'), kick(4.5, 4, 'y') + 1.5, kick(4.5, 4, 'z'),
        conf.chip, 1, 0.05 + Math.random() * 0.06, 0.5 + Math.random() * 0.3, STYLE.chip);
    }
    for (let i = 0; i < conf.sparks; i++) {
      this._sparkPool.spawn(x, y, z, kick(6, 6, 'x'), kick(6, 6, 'y') + 1, kick(6, 6, 'z'),
        0xffc46a, 0.95, 0.1 + Math.random() * 0.12, 0.12 + Math.random() * 0.2, STYLE.spark);
    }
  }

  /* A column of water thrown up; size 1 is a man falling in, 3 a shell. */
  splash(x, y, z, size = 1) {
    const n = Math.round(10 + size * 10);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const out = (0.4 + Math.random() * 1.6) * size;
      this._smokePool.spawn(x, y, z, Math.cos(a) * out, (2 + Math.random() * 3.4) * Math.sqrt(size) * 1.3, Math.sin(a) * out,
        0xd5e5ee, 0.9, (0.06 + Math.random() * 0.09) * Math.sqrt(size), 0.7 + Math.random() * 0.5, STYLE.chip);
      if (i % 3 === 0) {
        this._smokePool.spawn(x, y, z, Math.cos(a) * out, (1 + Math.random() * 2.6) * Math.sqrt(size) * 1.2, Math.sin(a) * out,
          0xe6eff4, 0.55, (0.3 + Math.random() * 0.3) * Math.sqrt(size), 0.6 + Math.random() * 0.6, STYLE.dust);
      }
    }
  }

  /* Explosion: fireball, rolling smoke, a skirt of dust, thrown earth and embers. */
  blast(x, y, z, size = 1) {
    const dust = IMPACTS[this._groundSurface(x, z)];
    const spray = (pool, n, out, up, color, alpha, scale, life, style) => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const speed = out * (0.4 + Math.random() * 0.6) * size;
        pool.spawn(x, y + 0.3, z, Math.cos(a) * speed, up[0] + Math.random() * (up[1] - up[0]), Math.sin(a) * speed,
          Array.isArray(color) ? color[i % color.length] : color, alpha, scale * (0.7 + Math.random() * 0.6) * size, life * (0.7 + Math.random() * 0.6), style);
      }
    };
    spray(this._sparkPool, 9, 6, [2, 9], [0xff7a26, 0xffb347, 0xff5a18], 0.85, 1.5, 0.45, STYLE.fire);
    spray(this._sparkPool, 14, 11, [5, 15], 0xffb45a, 1, 0.16, 0.7, STYLE.spark);
    spray(this._smokePool, 9, 4, [3, 9], [0x34312e, 0x4a4641], 0.75, 1.5, 2.6, STYLE.smoke);
    spray(this._smokePool, 8, 13, [0.6, 2], dust.color, 0.5, 1.2, 1.4, STYLE.dust);
    spray(this._smokePool, 16, 6, [6, 14], dust.chip, 1, 0.17, 1.4, STYLE.chip);
  }

  _groundSurface(x, z) {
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
    const tracerDummy = this._tracerDummy;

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
          pr.pos.y = this.heightAt(pr.pos.x, pr.pos.z) + 0.04;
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
          const point = new THREE.Vector3().lerpVectors(this._prev, pr.pos, first).addScaledVector(this._velDir, -0.12);
          this._normal.copy(this._velDir).negate();
          this.spawnImpact(point, 'flesh', this._normal);
          if (onEnemyHit) onEnemyHit(struck, pr.damage * ZONE_DAMAGE[zone] * rangeMult, zone, point, this._velDir);
          dead = true;
        }
      } else if (!dead && pr.owner === 'enemy' && !player.dead) {
        const hit = hitSoldier(player.mesh, this._prev, pr.pos, player.crouching ? 1 : 0);
        if (hit) {
          this._hit.lerpVectors(this._prev, pr.pos, hit.t);
          this._normal.copy(this._velDir).negate();
          this.spawnImpact(this._hit, 'flesh', this._normal);
          if (onPlayerHit) onPlayerHit(pr.damage, this._velDir, pr.originPos);
          dead = true;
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
          this.spawnImpact(pr.pos, stop === 'cover' ? cover.material || 'rock' : this._groundSurface(pr.pos.x, pr.pos.z), this._normal);
        }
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

    this.updateParticles(dt);
  }

  updateParticles(dt) {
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
