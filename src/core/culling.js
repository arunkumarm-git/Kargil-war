/* Zero-stall Spatial Hash Grid & Conservative CPU Terrain-Crest Occlusion Culler.
   Designed specifically for Himalayan ridge combat on laptop integrated GPUs:
   - O(1) obstacle queries for ballistics & AI line-of-sight (16m x 16m buckets)
   - Terrain-horizon occlusion ray-march with 2-frame hysteresis & shadow safety (0 ms GPU stall!) */
import { THREE } from './three-global.js';

export class ObstacleGrid {
  constructor(cellSize = 16) {
    this.cellSize = cellSize;
    this.cells = new Map();
    this.all = [];
    this._queryStamp = 0;
    this._seen = [];
    this._result = [];
  }

  _key(cx, cz) {
    return (cx + 1024) * 2048 + (cz + 1024);
  }

  rebuild(obstacles = []) {
    this.cells.clear();
    this.all = obstacles;
    this._seen = new Int32Array(obstacles.length);
    this._queryStamp = 0;
    const cs = this.cellSize;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      const rx = o.isRoof ? (o.halfW || 2) : (o.r || 1) * (o.mesh ? 1.5 : 1); // A rock is wider than its walking circle
      const rz = o.isRoof ? (o.halfD || 2) : (o.r || 1) * (o.mesh ? 1.5 : 1);
      const minX = Math.floor((o.x - rx) / cs);
      const maxX = Math.floor((o.x + rx) / cs);
      const minZ = Math.floor((o.z - rz) / cs);
      const maxZ = Math.floor((o.z + rz) / cs);
      for (let cz = minZ; cz <= maxZ; cz++) {
        for (let cx = minX; cx <= maxX; cx++) {
          const k = this._key(cx, cz);
          let arr = this.cells.get(k);
          if (!arr) {
            arr = [];
            this.cells.set(k, arr);
          }
          arr.push(i);
        }
      }
    }
  }

  /* Returns reusable array of unique obstacles overlapping segment [x0,z0] -> [x1,z1]. Zero GC!
     Whoever may ask while another loop is still reading the last answer brings an array of his own. */
  querySegment(x0, z0, x1, z1, out = this._result) {
    out.length = 0;
    if (this.all.length === 0) return out;
    if (this._seen.length < this.all.length) {
      this._seen = new Int32Array(this.all.length);
    }
    const stamp = ++this._queryStamp;
    if (stamp > 1e9) {
      this._seen.fill(0);
      this._queryStamp = 1;
    }
    const cs = this.cellSize;
    const minX = Math.floor(Math.min(x0, x1) / cs);
    const maxX = Math.floor(Math.max(x0, x1) / cs);
    const minZ = Math.floor(Math.min(z0, z1) / cs);
    const maxZ = Math.floor(Math.max(z0, z1) / cs);
    for (let cz = minZ; cz <= maxZ; cz++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const bucket = this.cells.get(this._key(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          if (this._seen[idx] !== this._queryStamp) {
            this._seen[idx] = this._queryStamp;
            out.push(this.all[idx]);
          }
        }
      }
    }
    return out;
  }
}

/* Conservative terrain-crest occlusion culler for distant world objects & chunks. */
export class OcclusionCuller {
  constructor() {
    this.heightAt = null;
    this.items = []; // { obj, cx, cy, cz, topY, radius, occludedCount, baseVisible, isChunk }
    this.frame = 0;
    this.lastCamPos = new THREE.Vector3(1e9, 1e9, 1e9);
    this.lastCamDir = new THREE.Vector3();
    this._camDir = new THREE.Vector3();
    this._box = new THREE.Box3();
    this._center = new THREE.Vector3();
    this._size = new THREE.Vector3();
    this.maxFogDist = 420;
    this.occludedCount = 0;
  }

  configure(heightAt, maxFogDist = 420) {
    this.heightAt = heightAt || null;
    this.maxFogDist = Math.max(120, maxFogDist);
    this.items.length = 0;
    this.frame = 0;
    this.lastCamPos.set(1e9, 1e9, 1e9);
    this.occludedCount = 0;
  }

  registerObject(obj, { marginTop = 0.8, isChunk = false, cullByFog = true } = {}) {
    if (!obj) return;
    obj.updateMatrixWorld(true);
    this._box.setFromObject(obj);
    if (this._box.isEmpty()) return;
    this._box.getCenter(this._center);
    this._box.getSize(this._size);
    const radius = this._size.length() * 0.5;
    this.items.push({
      obj,
      cx: this._center.x,
      cy: this._center.y,
      cz: this._center.z,
      topY: this._box.max.y + marginTop,
      radius,
      hiddenCount: 0,
      isChunk,
      cullByFog,
      occluded: false,
    });
  }

  _isRidgeBlocking(camPos, tx, ty, tz, distXZ) {
    const H = this.heightAt;
    if (!H || distXZ < 24) return false;
    const steps = distXZ > 110 ? 7 : 5;
    const dx = tx - camPos.x;
    const dy = ty - camPos.y;
    const dz = tz - camPos.z;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = camPos.x + dx * t;
      const sz = camPos.z + dz * t;
      const rayY = camPos.y + dy * t;
      // Require a solid 1.8m ridge margin so tops/silhouettes never falsely pop!
      if (H(sx, sz) > rayY + 1.8) return true;
    }
    return false;
  }

  update(camera) {
    if (!this.heightAt || this.items.length === 0) return;
    this.frame++;
    camera.getWorldDirection(this._camDir);
    const moved = this.lastCamPos.distanceToSquared(camera.position) > 0.64;
    const turned = this.lastCamDir.dot(this._camDir) < 0.996;
    if (!moved && !turned && this.frame % 4 !== 0) return;

    this.lastCamPos.copy(camera.position);
    this.lastCamDir.copy(this._camDir);

    const cx = camera.position.x;
    const cz = camera.position.z;
    const fogSq = (this.maxFogDist + 18) * (this.maxFogDist + 18);
    let hidden = 0;

    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (!it.obj.parent) continue;
      const dx = it.cx - cx;
      const dz = it.cz - cz;
      const distSq = dx * dx + dz * dz;

      // Never hide very close objects or objects whose bounding sphere intersects the camera area
      if (distSq < Math.max(625, (it.radius + 14) * (it.radius + 14))) {
        it.hiddenCount = 0;
        if (it.occluded) {
          it.occluded = false;
          it.obj.visible = true;
        }
        continue;
      }

      // Fog-threshold distance cull (invisible > 99.4% fogged objects!)
      const rPad = it.radius;
      const distXZ = Math.sqrt(distSq);
      let blocked = false;
      if (it.cullByFog && !it.isChunk && distSq - rPad * rPad > fogSq) {
        blocked = true;
      } else if (!it.isChunk && it.radius <= 18 && distXZ > 28) {
        blocked = this._isRidgeBlocking(camera.position, it.cx, it.topY, it.cz, distXZ);
      }

      if (blocked) {
        it.hiddenCount = Math.min(4, it.hiddenCount + 1);
        if (it.hiddenCount >= 2 && !it.occluded) {
          it.occluded = true;
          it.obj.visible = false;
        }
      } else {
        it.hiddenCount = 0;
        if (it.occluded) {
          it.occluded = false;
          it.obj.visible = true;
        }
      }
      if (it.occluded) hidden++;
    }
    this.occludedCount = hidden;
  }

  clear() {
    this.items.length = 0;
    this.occludedCount = 0;
    this.heightAt = null;
  }
}
