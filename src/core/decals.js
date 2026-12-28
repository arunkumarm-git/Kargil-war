/* Instanced PBR terrain decals: 2 draw calls total (down from up to 422!).
   - Lit MeshStandardMaterial so footprints & craters shade naturally at night/golden hour.
   - Procedural indented boot-print & charred blast-crater normal/albedo textures. */
import { THREE } from './three-global.js';

const FOOT_GEO = new THREE.PlaneGeometry(0.24, 0.38);
FOOT_GEO.rotateX(-Math.PI / 2);

const CRATER_GEO = new THREE.PlaneGeometry(4.6, 4.6);
CRATER_GEO.rotateX(-Math.PI / 2);

const TIER_CAPS = {
  low: { footprints: 96, craters: 14 },
  medium: { footprints: 220, craters: 26 },
  high: { footprints: 380, craters: 42 },
};

function makeFootprintMaps() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  // Boot sole + heel tread silhouette
  ctx.clearRect(0, 0, 64, 64);
  const drawOval = (cx, cy, rx, ry, alpha) => {
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, `rgba(42,48,58,${alpha})`);
    g.addColorStop(0.7, `rgba(52,58,68,${alpha * 0.72})`);
    g.addColorStop(1, 'rgba(65,72,82,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  drawOval(32, 22, 16, 17, 0.75); // forefoot
  drawOval(32, 47, 13, 12, 0.68); // heel
  ctx.fillStyle = 'rgba(28,32,38,0.45)';
  for (let y = 12; y <= 32; y += 6) ctx.fillRect(21, y, 22, 2);
  for (let y = 41; y <= 51; y += 5) ctx.fillRect(23, y, 18, 2);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.userData.shared = true;

  // Simple depressed rim normal map for crisp raking golden-hour sunlight
  const nc = document.createElement('canvas');
  nc.width = nc.height = 64;
  const nctx = nc.getContext('2d');
  const img = nctx.createImageData(64, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const dx = (x - 32) / 22;
      const dy = (y - 32) / 28;
      const d = Math.hypot(dx, dy);
      const edge = Math.exp(-Math.pow((d - 0.85) * 4.0, 2));
      const nx = (-dx / Math.max(0.2, d)) * edge * 0.45;
      const ny = (dy / Math.max(0.2, d)) * edge * 0.45;
      const i = (y * 64 + x) * 4;
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[i + 2] = 235;
      img.data[i + 3] = 255;
    }
  }
  nctx.putImageData(img, 0, 0);
  const normalMap = new THREE.CanvasTexture(nc);
  normalMap.userData.shared = true;
  return { map, normalMap };
}

function makeCraterMaps() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  g.addColorStop(0, 'rgba(14,12,10,0.95)');
  g.addColorStop(0.38, 'rgba(32,27,22,0.82)');
  g.addColorStop(0.68, 'rgba(66,56,46,0.48)');
  g.addColorStop(1, 'rgba(84,74,64,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  // Radial ejecta streaks
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
    ctx.strokeStyle = `rgba(22,18,14,${0.25 + Math.random() * 0.35})`;
    ctx.lineWidth = 1.5 + Math.random() * 3.5;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 14, 64 + Math.sin(a) * 14);
    ctx.lineTo(64 + Math.cos(a) * (42 + Math.random() * 18), 64 + Math.sin(a) * (42 + Math.random() * 18));
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.userData.shared = true;

  const nc = document.createElement('canvas');
  nc.width = nc.height = 128;
  const nctx = nc.getContext('2d');
  const img = nctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const dx = (x - 64) / 56;
      const dy = (y - 64) / 56;
      const r = Math.hypot(dx, dy);
      const slope = r < 0.52 ? -Math.sin((r / 0.52) * Math.PI) * 0.65 : r < 0.85 ? Math.sin(((r - 0.52) / 0.33) * Math.PI) * 0.35 : 0;
      const invR = r > 0.001 ? 1 / r : 0;
      const nx = dx * invR * slope;
      const ny = -dy * invR * slope;
      const i = (y * 128 + x) * 4;
      img.data[i] = Math.round(Math.max(0, Math.min(255, (nx * 0.5 + 0.5) * 255)));
      img.data[i + 1] = Math.round(Math.max(0, Math.min(255, (ny * 0.5 + 0.5) * 255)));
      img.data[i + 2] = 228;
      img.data[i + 3] = 255;
    }
  }
  nctx.putImageData(img, 0, 0);
  const normalMap = new THREE.CanvasTexture(nc);
  normalMap.userData.shared = true;
  return { map, normalMap };
}

export class DecalSystem {
  constructor(worldGroup) {
    this.worldGroup = worldGroup;
    this.quality = 'high';
    this.heightAt = () => 0;

    this._footMaps = makeFootprintMaps();
    this._craterMaps = makeCraterMaps();

    this.footMat = new THREE.MeshStandardMaterial({
      map: this._footMaps.map,
      normalMap: this._footMaps.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.92,
      metalness: 0.0,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.footMat.userData.shared = true;

    this.craterMat = new THREE.MeshStandardMaterial({
      map: this._craterMaps.map,
      normalMap: this._craterMaps.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.craterMat.userData.shared = true;

    this._maxFoot = TIER_CAPS.high.footprints;
    this._maxCrater = TIER_CAPS.high.craters;
    this._footMesh = null;
    this._craterMesh = null;
    this._footCursor = 0;
    this._footCount = 0;
    this._craterCursor = 0;
    this._craterCount = 0;

    this._normal = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._dummy = new THREE.Object3D();
    this._qSlope = new THREE.Quaternion();
    this._qYaw = new THREE.Quaternion();
  }

  // Dynamic lazy bounding sphere so decals frustum-cull instead of staying frustumCulled=false forever
  _expandSphere(kind, x, y, z, pad = 2.6) {
    const mesh = kind === 'foot' ? this._footMesh : this._craterMesh;
    const st = kind === 'foot' ? this._footBounds : this._craterBounds;
    if (!mesh || !st) return;
    if (st.empty) {
      st.minX = x - pad; st.maxX = x + pad;
      st.minY = y - pad; st.maxY = y + pad;
      st.minZ = z - pad; st.maxZ = z + pad;
      st.empty = false;
    } else {
      if (x - pad < st.minX) st.minX = x - pad;
      if (x + pad > st.maxX) st.maxX = x + pad;
      if (y - pad < st.minY) st.minY = y - pad;
      if (y + pad > st.maxY) st.maxY = y + pad;
      if (z - pad < st.minZ) st.minZ = z - pad;
      if (z + pad > st.maxZ) st.maxZ = z + pad;
    }
    if (!mesh.boundingSphere) mesh.boundingSphere = new THREE.Sphere();
    const cx = (st.minX + st.maxX) * 0.5;
    const cy = (st.minY + st.maxY) * 0.5;
    const cz = (st.minZ + st.maxZ) * 0.5;
    mesh.boundingSphere.center.set(cx, cy, cz);
    mesh.boundingSphere.radius = Math.hypot(st.maxX - cx, st.maxY - cy, st.maxZ - cz);
  }

  _ensureMeshes() {
    if (!this._footMesh || !this._footMesh.parent) {
      this._footMesh = new THREE.InstancedMesh(FOOT_GEO, this.footMat, this._maxFoot);
      this._footMesh.count = 0;
      this._footMesh.receiveShadow = true;
      this._footMesh.castShadow = false;
      this._footMesh.frustumCulled = true;
      this._footMesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.5);
      this._footMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this._footBounds = { empty: true, minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
      this.worldGroup.add(this._footMesh);
    }
    if (!this._craterMesh || !this._craterMesh.parent) {
      this._craterMesh = new THREE.InstancedMesh(CRATER_GEO, this.craterMat, this._maxCrater);
      this._craterMesh.count = 0;
      this._craterMesh.receiveShadow = true;
      this._craterMesh.castShadow = false;
      this._craterMesh.frustumCulled = true;
      this._craterMesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.5);
      this._craterMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this._craterBounds = { empty: true, minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
      this.worldGroup.add(this._craterMesh);
    }
  }

  setQuality(tier) {
    this.quality = TIER_CAPS[tier] ? tier : 'high';
  }

  configure({ heightAt }) {
    this.heightAt = heightAt || (() => 0);
    this._ensureMeshes();
  }

  _groundNormal(x, z) {
    const e = 0.5;
    const hL = this.heightAt(x - e, z);
    const hR = this.heightAt(x + e, z);
    const hD = this.heightAt(x, z - e);
    const hU = this.heightAt(x, z + e);
    return this._normal.set(hL - hR, 2 * e, hD - hU).normalize();
  }

  stampFootprint(x, z, yaw, isLeft = false) {
    this._ensureMeshes();
    const cap = TIER_CAPS[this.quality].footprints;
    const idx = this._footCursor % cap;
    this._footCursor = (this._footCursor + 1) % cap;
    this._footCount = Math.min(cap, this._footCount + 1);

    const side = isLeft ? -0.17 : 0.17;
    const fx = x + Math.cos(yaw) * side;
    const fz = z - Math.sin(yaw) * side;
    const gy = this.heightAt(fx, fz);

    this._dummy.position.set(fx, gy + 0.04, fz);
    this._qSlope.setFromUnitVectors(this._up, this._groundNormal(fx, fz));
    this._qYaw.setFromAxisAngle(this._up, yaw);
    this._dummy.quaternion.copy(this._qSlope).multiply(this._qYaw);
    this._dummy.scale.set(1, 1, 1);
    this._dummy.updateMatrix();
    this._footMesh.setMatrixAt(idx, this._dummy.matrix);
    this._footMesh.count = this._footCount;
    this._footMesh.instanceMatrix.needsUpdate = true;
    this._expandSphere('foot', fx, gy, fz, 0.5);
  }

  stampCrater(x, z, radiusScale = 1.0) {
    this._ensureMeshes();
    const cap = TIER_CAPS[this.quality].craters;
    const idx = this._craterCursor % cap;
    this._craterCursor = (this._craterCursor + 1) % cap;
    this._craterCount = Math.min(cap, this._craterCount + 1);

    const gy = this.heightAt(x, z);
    this._dummy.position.set(x, gy + 0.06, z);
    this._qSlope.setFromUnitVectors(this._up, this._groundNormal(x, z));
    this._qYaw.setFromAxisAngle(this._up, Math.random() * Math.PI * 2);
    this._dummy.quaternion.copy(this._qSlope).multiply(this._qYaw);
    this._dummy.scale.setScalar(radiusScale);
    this._dummy.updateMatrix();
    this._craterMesh.setMatrixAt(idx, this._dummy.matrix);
    this._craterMesh.count = this._craterCount;
    this._craterMesh.instanceMatrix.needsUpdate = true;
    this._expandSphere('crater', x, gy, z, 2.5 * radiusScale);
  }

  clear() {
    if (this._footMesh) {
      if (this._footMesh.parent) this._footMesh.parent.remove(this._footMesh);
      this._footMesh = null;
    }
    if (this._craterMesh) {
      if (this._craterMesh.parent) this._craterMesh.parent.remove(this._craterMesh);
      this._craterMesh = null;
    }
    this._footCursor = 0;
    this._footCount = 0;
    this._craterCursor = 0;
    this._craterCount = 0;
  }
}
