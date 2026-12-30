/* Route finding around cover for enemies and squadmates.
   A grid over the playable area holds which cells are solid and how high the ground is.
   Agents walk straight when nothing is in the way, otherwise they follow an A* route that
   prefers gentle slopes. At most one search runs per frame. */
const CELL = 0.75;
const MARGIN = 8; // Metres covered beyond the player's bounds
const CLEARANCE = 0.42;
const MAX_CELLS_SEARCHED = 6000;
const NEIGHBOURS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

export class NavGrid {
  constructor() {
    this.ready = false;
    this.time = 0;
    this._budget = 0;
    this._out = { x: 0, z: 0, last: true };
  }

  clear() {
    this.ready = false;
    this.obstacles = [];
  }

  build({ heightAt, obstacles, bounds, water = null }) {
    this.obstacles = obstacles;
    this.heightAt = heightAt;
    this.x0 = bounds.minX - MARGIN;
    this.z0 = bounds.minZ - MARGIN;
    this.w = Math.ceil((bounds.maxX - bounds.minX + MARGIN * 2) / CELL);
    this.h = Math.ceil((bounds.maxZ - bounds.minZ + MARGIN * 2) / CELL);
    const n = this.w * this.h;
    this.blocked = new Uint8Array(n);
    this.deep = new Uint8Array(n); // Water too deep to wade
    this.ground = new Float32Array(n);
    this.cost = new Float32Array(n);
    this.from = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.stamp = 0;
    for (let i = 0; i < n; i++) {
      this.ground[i] = heightAt(this._x(i), this._z(i));
      if (water && water.levelAt(this._x(i), this._z(i)) - this.ground[i] > 0.9) this.blocked[i] = this.deep[i] = 1;
    }
    for (const o of obstacles) {
      if (o.isRoof || o.moving || !o.r) continue;
      const r = o.r + CLEARANCE;
      const [i0, j0] = this._cell(o.x - r, o.z - r);
      const [i1, j1] = this._cell(o.x + r, o.z + r);
      for (let j = Math.max(0, j0); j <= Math.min(this.h - 1, j1); j++) {
        for (let i = Math.max(0, i0); i <= Math.min(this.w - 1, i1); i++) {
          const c = j * this.w + i;
          if (Math.hypot(this._x(c) - o.x, this._z(c) - o.z) < r) this.blocked[c] = 1;
        }
      }
    }
    this.ready = true;
  }

  update(dt) {
    this.time += dt;
    this._budget = 1;
  }

  _x(c) { return this.x0 + ((c % this.w) + 0.5) * CELL; }
  _z(c) { return this.z0 + (Math.floor(c / this.w) + 0.5) * CELL; }
  _cell(x, z) { return [Math.floor((x - this.x0) / CELL), Math.floor((z - this.z0) / CELL)]; }

  /* Nearest open cell within about 9 m, or -1. */
  _openCell(x, z) {
    const [ci, cj] = this._cell(x, z);
    let best = -1, bestD = Infinity;
    for (let ring = 0; ring <= 12; ring++) {
      for (let j = cj - ring; j <= cj + ring; j++) {
        for (let i = ci - ring; i <= ci + ring; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== ring) continue;
          if (i < 0 || j < 0 || i >= this.w || j >= this.h) continue;
          const c = j * this.w + i;
          if (this.blocked[c]) continue;
          const d = Math.hypot(this._x(c) - x, this._z(c) - z);
          if (d < bestD) { bestD = d; best = c; }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  _insideObstacle(x, z) {
    const [i, j] = this._cell(x, z);
    if (i >= 0 && j >= 0 && i < this.w && j < this.h && this.deep[j * this.w + i]) return true;
    return this.obstacles.some((o) => !o.isRoof && Math.hypot(o.x - x, o.z - z) < o.r + 0.3);
  }

  /* Straight walk check. The ends are skipped, since agents start and stop against cover. */
  _clearLine(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (let d = 0.9; d < len - 0.9; d += 0.4) {
      const [i, j] = this._cell(x0 + ((x1 - x0) * d) / len, z0 + ((z1 - z0) * d) / len);
      if (i >= 0 && j >= 0 && i < this.w && j < this.h && this.blocked[j * this.w + i]) return false;
    }
    return true;
  }

  /* Where to walk next to reach (gx, gz). `last` is true when that is the end of the route.
     threat { x, z, dx, dz }: someone to go around, and the way they are looking.
     The result object is reused by the next call. */
  steer(agent, x, z, gx, gz, threat = null) {
    const out = this._out;
    out.last = true;
    if (this.ready && this._insideObstacle(gx, gz)) {
      const c = this._openCell(gx, gz);
      if (c >= 0) { gx = this._x(c); gz = this._z(c); }
    }
    out.x = gx;
    out.z = gz;
    if (!this.ready) return out;
    if (!threat && this._clearLine(x, z, gx, gz)) {
      agent.route = null;
      return out;
    }

    let r = agent.route;
    let stale = !r || Math.hypot(r.gx - gx, r.gz - gz) > 1.5;
    if (stale && this._budget > 0 && this.time >= (agent.nextRouteAt || 0)) {
      this._budget -= 1;
      agent.nextRouteAt = this.time + 0.5;
      stale = false;
      r = agent.route = { gx, gz, i: 0, points: this._search(x, z, gx, gz, threat) };
    }
    if (!r?.points) return out;
    const p = r.points;
    while (r.i < p.length - 1 && Math.hypot(p[r.i].x - x, p[r.i].z - z) < 0.7) r.i++;
    if (Math.hypot(p[r.i].x - x, p[r.i].z - z) > 16) agent.route = null; // Moved by a checkpoint or cutscene
    out.x = p[r.i].x;
    out.z = p[r.i].z;
    out.last = !stale && r.i === p.length - 1;
    return out;
  }

  _search(sx, sz, gx, gz, threat) {
    const start = this._openCell(sx, sz);
    const goal = this._openCell(gx, gz);
    if (start < 0 || goal < 0) return null;
    const { w, h, blocked, ground, cost, from, seen, closed } = this;
    const stamp = ++this.stamp;
    const gi = goal % w, gj = Math.floor(goal / w);
    const heap = []; // [priority, cell], smallest first
    const push = (item) => {
      let k = heap.push(item) - 1;
      while (k > 0) {
        const up = (k - 1) >> 1;
        if (heap[up][0] <= item[0]) break;
        heap[k] = heap[up];
        k = up;
      }
      heap[k] = item;
    };
    const pop = () => {
      const top = heap[0];
      const item = heap.pop();
      if (heap.length) {
        let k = 0;
        for (;;) {
          let kid = k * 2 + 1;
          if (kid >= heap.length) break;
          if (kid + 1 < heap.length && heap[kid + 1][0] < heap[kid][0]) kid++;
          if (heap[kid][0] >= item[0]) break;
          heap[k] = heap[kid];
          k = kid;
        }
        heap[k] = item;
      }
      return top[1];
    };
    cost[start] = 0;
    from[start] = -1;
    seen[start] = stamp;
    push([0, start]);

    let found = false;
    for (let count = 0; heap.length && count < MAX_CELLS_SEARCHED;) {
      const c = pop();
      if (closed[c] === stamp) continue;
      closed[c] = stamp;
      count++;
      if (c === goal) { found = true; break; }
      const i = c % w, j = Math.floor(c / w);
      for (const [di, dj, len] of NEIGHBOURS) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
        const n = nj * w + ni;
        if (blocked[n] || closed[n] === stamp) continue;
        if (di && dj && (blocked[j * w + ni] || blocked[nj * w + i])) continue; // No cutting corners
        const slope = Math.abs(ground[n] - ground[c]) / (len * CELL);
        const g = cost[c] + len * (1 + slope * slope * 1.5) * (threat ? this._danger(n, threat) : 1);
        if (seen[n] === stamp && g >= cost[n]) continue;
        seen[n] = stamp;
        cost[n] = g;
        from[n] = c;
        push([g + Math.hypot(ni - gi, nj - gj) * 1.2, n]);
      }
    }
    if (!found) { // Wait on this side rather than walk along a river bed
      const len = Math.hypot(gx - sx, gz - sz);
      for (let d = 0; d < len; d += CELL) {
        const [i, j] = this._cell(sx + ((gx - sx) * d) / len, sz + ((gz - sz) * d) / len);
        if (i >= 0 && j >= 0 && i < w && j < h && this.deep[j * w + i]) return [{ x: sx, z: sz }];
      }
      return null;
    }

    const cells = [];
    for (let c = goal; c >= 0; c = from[c]) cells.push({ x: this._x(c), z: this._z(c) });
    cells.reverse();
    if (!this._insideObstacle(gx, gz)) cells[cells.length - 1] = { x: gx, z: gz };

    // Drop points that a straight walk can skip; short spans keep the shape of a detour
    const span = threat ? 4 : 12;
    const points = [];
    for (let i = 0; i < cells.length - 1;) {
      let k = i + 1;
      while (k + 1 < cells.length) {
        const a = cells[i], b = cells[k + 1];
        if (Math.hypot(b.x - a.x, b.z - a.z) > span || !this._clearLine(a.x, a.z, b.x, b.z)) break;
        k++;
      }
      points.push(cells[k]);
      i = k;
    }
    return points.length ? points : [cells[0]];
  }

  _danger(c, t) {
    const dx = this._x(c) - t.x, dz = this._z(c) - t.z;
    const d = Math.hypot(dx, dz);
    if (d < 12) return 3;
    return d < 45 && dx * t.dx + dz * t.dz > d * 0.85 ? 2 : 1;
  }

  /* Moves pos out of any obstacle; returns the push direction, or null. */
  pushOut(pos, radius) {
    let hit = null;
    for (const o of this.ready ? this.obstacles : []) {
      if (o.isRoof) continue;
      const dx = pos.x - o.x, dz = pos.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d >= o.r + radius || d < 0.01) continue;
      if (pos.y > (o.y ?? this.heightAt(o.x, o.z)) + (o.h || 1.6)) continue;
      hit = { x: dx / d, z: dz / d };
      pos.x = o.x + hit.x * (o.r + radius);
      pos.z = o.z + hit.z * (o.r + radius);
    }
    return hit;
  }
}

/* Turns a mesh towards a heading without snapping. */
export function turnTo(mesh, yaw, dt, rate = 12) {
  const diff = Math.atan2(Math.sin(yaw - mesh.rotation.y), Math.cos(yaw - mesh.rotation.y));
  mesh.rotation.y += diff * (1 - Math.exp(-dt * rate));
}
