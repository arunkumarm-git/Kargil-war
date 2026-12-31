/* Marks left on the world: boot prints, bullet holes and scorched ground. One draw call for each kind.
   When a kind reaches its limit, the newest mark takes the place of the oldest. */
import { THREE } from './three-global.js';

const TIERS = {
  low: { prints: 96, holes: 48, craters: 12 },
  medium: { prints: 220, holes: 96, craters: 20 },
  high: { prints: 380, holes: 160, craters: 32 },
};
const CELLS = 10; // Quads along each side of a crater, so that it follows the ground
const PER_CRATER = (CELLS + 1) ** 2;
const CRATER_SIZE = 4.8; // Metres across, for size 1

/* What a round leaves behind, see impactOf in particles.js. */
const HOLES = {
  stone: { colour: 0xd2cabd, size: 0.13 },
  earth: { colour: 0x5a4833, size: 0.17 },
  snow: { colour: 0xb4c4d8, size: 0.14 },
};

const { random } = Math;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/* Smooth noise, 0 to 1. wrap: repeats after this many steps along x, for going round a circle. */
const noise = (x, y, wrap = 1e9) => {
  const i = Math.floor(x), j = Math.floor(y);
  const u = ease(0, 1, x - i), v = ease(0, 1, y - j);
  const at = (a, b) => hash(((a % wrap) + wrap) % wrap, b);
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
};

/* Colour and relief of a mark. look(u, v) gives [red, green, blue, opacity, height] with u and v from -1 to 1. */
function marks(size, steepness, look) {
  const map = new Uint8Array(size * size * 4);
  const relief = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const place = (i) => ((i + 0.5) / size) * 2 - 1;
  for (let y = 0, k = 0; y < size; y++) {
    for (let x = 0; x < size; x++, k++) {
      const [r, g, b, a, h] = look(place(x), place(y));
      map.set([r, g, b, a * 255], k * 4);
      height[k] = h;
    }
  }
  const at = (x, y) => height[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))];
  for (let y = 0, k = 0; y < size; y++) {
    for (let x = 0; x < size; x++, k++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * size * 0.25 * steepness;
      const ny = (at(x, y - 1) - at(x, y + 1)) * size * 0.25 * steepness;
      const inv = 1 / Math.hypot(nx, ny, 1);
      relief.set([(nx * inv * 0.5 + 0.5) * 255, (ny * inv * 0.5 + 0.5) * 255, (inv * 0.5 + 0.5) * 255, 255], k * 4);
    }
  }
  const texture = (data, colorSpace) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.colorSpace = colorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    t.userData.shared = true;
    return t;
  };
  const material = new THREE.MeshLambertMaterial({
    map: texture(map, THREE.SRGBColorSpace),
    normalMap: texture(relief, THREE.NoColorSpace),
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  material.userData.shared = true;
  return material;
}

/* A sole and a heel with their tread pressed in, toes towards the lower edge of the picture. */
const printMaterial = () => marks(64, 0.05, (u, v) => {
  const sole = Math.hypot(u / 0.62, (v + 0.32) / 0.6);
  const heel = Math.hypot(u / 0.5, (v - 0.62) / 0.33);
  const inside = 1 - Math.min(sole, heel);
  const pressed = ease(-0.12, 0.16, inside);
  const tread = ease(0.1, 0.3, inside) * (Math.sin(v * 26) > 0.25 ? 1 : 0);
  const shade = 78 - pressed * 26 + tread * 12;
  return [shade, shade * 1.02, shade * 1.1, pressed * 0.6, -pressed + tread * 0.3 + ease(0.3, 0, Math.abs(inside + 0.14)) * 0.35];
});

/* A dark pit in a chipped, uneven patch. White, so that each mark can be given its own colour. */
const holeMaterial = () => marks(64, 0.07, (u, v) => {
  const r = Math.hypot(u, v);
  const round = Math.atan2(v, u) / (Math.PI * 2) + 0.5;
  const edge = 0.48 + noise(round * 9, 3.7, 9) * 0.34 + noise(round * 21, 9.1, 21) * 0.14;
  const chipped = ease(edge, edge - 0.14, r);
  const pit = ease(0.24, 0.1, r);
  const grain = 0.86 + noise(u * 11 + 40, v * 11 + 40) * 0.28;
  const shade = Math.min(255, 235 * grain * (1 - pit * 0.86));
  return [shade, shade, shade, chipped * 0.95, -chipped * 0.5 - pit];
});

/* Turned earth in the middle, soot around it, and streaks where the ground was thrown out. */
const craterMaterial = () => marks(256, 0.05, (u, v) => {
  const r = Math.hypot(u, v);
  const round = Math.atan2(v, u) / (Math.PI * 2) + 0.5;
  const ray = noise(round * 17, 2.3, 17) * 0.6 + noise(round * 47, 7.7, 47) * 0.4;
  const reach = 0.42 + ray * 0.62;
  const grain = noise(u * 34 + 90, v * 34 + 90) * 0.6 + noise(u * 79 + 50, v * 79 + 50) * 0.4;
  const soot = Math.pow(clamp01(1 - r / reach), 0.75) * ease(1, 0.8, r);
  const turned = ease(0.32, 0.12, r + (grain - 0.5) * 0.12);
  const speck = ease(0.62, 0.78, grain) * ease(0.95, 0.5, r) * 0.5; // Clods lying about
  const shade = 17 + grain * 16;
  const bowl = r < 0.3 ? -Math.cos((r / 0.3) * Math.PI * 0.5) : 0;
  const rim = Math.exp(-(((r - 0.36) / 0.07) ** 2)) * (0.35 + ray * 0.5);
  return [
    shade + turned * 44, shade * 0.93 + turned * 33, shade * 0.86 + turned * 22,
    clamp01(soot * (0.62 + grain * 0.6) + speck * 0.6), bowl + rim + grain * 0.12,
  ];
});

const PRINT = new THREE.PlaneGeometry(0.15, 0.33).rotateX(-Math.PI / 2);
const HOLE = new THREE.PlaneGeometry(1, 1);
PRINT.userData.shared = HOLE.userData.shared = true;

/* Every crater the tier allows, in one mesh; each is laid over the ground when it is needed. */
function craterGeometry(count) {
  const geo = new THREE.BufferGeometry();
  const uv = new Float32Array(count * PER_CRATER * 2);
  const index = [];
  for (let c = 0, k = 0; c < count; c++) {
    for (let j = 0; j <= CELLS; j++) {
      for (let i = 0; i <= CELLS; i++, k++) {
        uv[k * 2] = i / CELLS;
        uv[k * 2 + 1] = j / CELLS;
        if (i === CELLS || j === CELLS) continue;
        index.push(k, k + 1, k + CELLS + 2, k, k + CELLS + 2, k + CELLS + 1);
      }
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * PER_CRATER * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * PER_CRATER * 3), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  return geo;
}

export class DecalSystem {
  constructor(worldGroup) {
    this.worldGroup = worldGroup;
    this.heightAt = () => 0;
    this.limits = TIERS.high;
    this.layers = null;
    this.materials = { prints: printMaterial(), holes: holeMaterial(), craters: craterMaterial() };

    this._normal = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._out = new THREE.Vector3(0, 0, 1);
    this._spot = new THREE.Object3D();
    this._turn = new THREE.Quaternion();
    this._colour = new THREE.Color();
  }

  setQuality(tier) {
    this.limits = TIERS[tier] || TIERS.high;
  }

  configure({ heightAt }) {
    this.heightAt = heightAt || (() => 0);
    this._ensure();
  }

  _ensure() {
    if (this.layers) return this.layers;
    const most = TIERS.high;
    const layer = (mesh) => {
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = -1; // Before anything else that is see-through
      this.worldGroup.add(mesh);
      return { mesh, next: 0, used: 0 };
    };
    const repeated = (geometry, material, count) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      return mesh;
    };
    const holes = repeated(HOLE, this.materials.holes, most.holes);
    holes.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(most.holes * 3).fill(1), 3);
    const craters = new THREE.Mesh(craterGeometry(most.craters), this.materials.craters);
    craters.geometry.setDrawRange(0, 0);
    this.layers = {
      prints: layer(repeated(PRINT, this.materials.prints, most.prints)),
      holes: layer(holes),
      craters: layer(craters),
    };
    return this.layers;
  }

  /* The next place to use in a layer. */
  _next(name) {
    const layer = this._ensure()[name];
    const slot = layer.next % this.limits[name];
    layer.next = slot + 1;
    layer.used = Math.max(layer.used, layer.next);
    return [layer.mesh, slot, layer.used];
  }

  _place([mesh, slot, used]) {
    this._spot.updateMatrix();
    mesh.setMatrixAt(slot, this._spot.matrix);
    mesh.count = used;
    mesh.instanceMatrix.needsUpdate = true;
  }

  _groundNormal(x, z, reach = 0.4) {
    const { heightAt } = this;
    return this._normal.set(heightAt(x - reach, z) - heightAt(x + reach, z), 2 * reach, heightAt(x, z - reach) - heightAt(x, z + reach)).normalize();
  }

  stampFootprint(x, z, yaw, isLeft = false) {
    const side = isLeft ? 0.13 : -0.13;
    const px = x + Math.cos(yaw) * side;
    const pz = z - Math.sin(yaw) * side;
    const { position, quaternion, scale } = this._spot;
    position.set(px, this.heightAt(px, pz) + 0.025, pz);
    quaternion.setFromUnitVectors(this._up, this._groundNormal(px, pz));
    quaternion.multiply(this._turn.setFromAxisAngle(this._up, yaw + (isLeft ? 0.12 : -0.12)));
    scale.setScalar(1);
    this._place(this._next('prints'));
  }

  /* normal: the way the surface faces. kind: 'stone', 'earth' or 'snow'; anything else leaves no mark. */
  stampBullet(pos, normal, kind) {
    const look = HOLES[kind];
    if (!look) return;
    const { position, quaternion, scale } = this._spot;
    position.copy(pos).addScaledVector(normal, 0.012);
    quaternion.setFromUnitVectors(this._out, normal);
    quaternion.multiply(this._turn.setFromAxisAngle(this._out, random() * 6.283));
    scale.setScalar(look.size * (0.75 + random() * 0.6));
    const place = this._next('holes');
    const [mesh, slot] = place;
    mesh.setColorAt(slot, this._colour.setHex(look.colour).multiplyScalar(0.85 + random() * 0.3));
    mesh.instanceColor.needsUpdate = true;
    this._place(place);
  }

  stampCrater(x, z, size = 1) {
    const [{ geometry }, slot, used] = this._next('craters');
    const { position, normal } = geometry.attributes;
    const turn = random() * 6.283;
    const c = Math.cos(turn) * size * CRATER_SIZE * 0.5, s = Math.sin(turn) * size * CRATER_SIZE * 0.5;
    let k = slot * PER_CRATER;
    for (let j = 0; j <= CELLS; j++) {
      for (let i = 0; i <= CELLS; i++, k++) {
        const u = (i / CELLS) * 2 - 1, v = (j / CELLS) * 2 - 1;
        const px = x + u * c + v * s, pz = z + u * s - v * c;
        position.setXYZ(k, px, this.heightAt(px, pz) + 0.04, pz);
        const n = this._groundNormal(px, pz);
        normal.setXYZ(k, n.x, n.y, n.z);
      }
    }
    for (const attribute of [position, normal]) {
      attribute.addUpdateRange(slot * PER_CRATER * 3, PER_CRATER * 3);
      attribute.needsUpdate = true;
    }
    geometry.setDrawRange(0, used * CELLS * CELLS * 6);
  }

  clear() {
    if (!this.layers) return;
    for (const { mesh } of Object.values(this.layers)) {
      mesh.parent?.remove(mesh);
      if (mesh.isInstancedMesh) mesh.dispose();
      else mesh.geometry.dispose();
    }
    this.layers = null;
  }
}
