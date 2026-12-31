/* A long cinematic explosion: rolling fireballs, black smoke and flying rock, with bursts set off
   one after another. It runs on the dt it is given, so a slow-motion shot slows it down too. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';

const CHUNK_SMOKE = { colour: 0x4a433c, alpha: 0.42, size: 0.3, life: 0.95 };
const _was = new THREE.Vector3();

export class BigBlast {
  constructor(world, combat, audio, heightAt, { chunks = 34 } = {}) {
    Object.assign(this, { world, combat, audio, heightAt });
    this.queue = []; // Bursts still to come
    this.chunks = [];
    const mat = new THREE.MeshStandardMaterial({ color: 0x4b443c, roughness: 1 });
    const shapes = [23, 41, 58].map((seed) => KargilGraphics.rockGeometry(1, 2, seed, 0.8));
    for (let i = 0; i < chunks; i++) {
      const mesh = new THREE.Mesh(shapes[i % shapes.length], mat);
      mesh.visible = false;
      mesh.castShadow = true;
      world.add(mesh);
      this.chunks.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), flying: false, smoking: i % 3 === 0, trailed: 0 });
    }
  }

  /* bursts: [{ at: seconds from now, x, y, z, size }] */
  start(bursts) {
    this.queue = bursts.map((b) => ({ ...b }));
  }

  _burst({ x, y, z, size }) {
    this.combat.spawnExplosion(x, y, z, Math.min(size, 2.6));
    this.combat.particles.fireball(x, y, z, size);

    for (const c of this.chunks.filter((k) => !k.mesh.visible).slice(0, Math.ceil(5 * size / 2))) {
      const a = Math.random() * 6.28;
      c.flying = true;
      c.trailed = 0;
      c.mesh.visible = true;
      c.mesh.scale.setScalar(c.smoking ? 0.4 + Math.random() * 0.35 : 0.14 + Math.random() * 0.4);
      c.mesh.position.set(x + Math.cos(a) * size, y + 1, z + Math.sin(a) * size);
      c.vel.set(Math.cos(a) * (4 + Math.random() * 9), 10 + Math.random() * 11, Math.sin(a) * (4 + Math.random() * 9));
      c.spin.set(Math.random() * 8, Math.random() * 8, Math.random() * 8);
    }
  }

  update(dt) {
    for (const b of [...this.queue]) {
      b.at -= dt;
      if (b.at > 0) continue;
      this.queue.splice(this.queue.indexOf(b), 1);
      this._burst(b);
    }
    for (const c of this.chunks) {
      if (!c.flying) continue;
      const m = c.mesh;
      _was.copy(m.position);
      c.vel.y -= 9.81 * dt;
      m.position.addScaledVector(c.vel, dt);
      m.rotation.x += c.spin.x * dt;
      m.rotation.y += c.spin.y * dt;
      if (c.smoking) c.trailed = this.combat.particles.wake(_was, m.position, c.trailed, 1.3, CHUNK_SMOKE);
      const ground = this.heightAt(m.position.x, m.position.z);
      if (m.position.y < ground && c.vel.y < 0) {
        m.position.y = ground;
        c.flying = false; // Lies where it fell
      }
    }
  }

  dispose() {
    this.queue = [];
    this.chunks = []; // The world disposes of the meshes
  }
}
