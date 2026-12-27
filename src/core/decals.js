/* Lightweight pooled terrain decals: alternating snow boot prints behind Arjun & Thapa
   plus scorched craters from grenades & mortar impacts. */
import { THREE } from './three-global.js';

const FOOT_GEO = new THREE.CircleGeometry(0.14, 7);
FOOT_GEO.rotateX(-Math.PI / 2);
FOOT_GEO.scale(0.68, 1, 1.35);

const CRATER_GEO = new THREE.CircleGeometry(2.3, 18);
CRATER_GEO.rotateX(-Math.PI / 2);

const TIER_CAPS = {
  low: { footprints: 90, craters: 12 },
  medium: { footprints: 220, craters: 26 },
  high: { footprints: 380, craters: 42 },
};

function makeCraterTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(18,16,14,0.92)');
  g.addColorStop(0.45, 'rgba(38,33,28,0.72)');
  g.addColorStop(0.75, 'rgba(72,62,52,0.34)');
  g.addColorStop(1, 'rgba(90,80,70,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.shared = true;
  return t;
}

export class DecalSystem {
  constructor(worldGroup) {
    this.worldGroup = worldGroup;
    this.quality = 'medium';
    this.heightAt = () => 0;
    this.footprints = [];
    this.craters = [];
    this.footMat = new THREE.MeshBasicMaterial({
      color: 0x3b444f,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.craterMat = new THREE.MeshBasicMaterial({
      map: makeCraterTexture(),
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this._normal = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  setQuality(tier) {
    this.quality = TIER_CAPS[tier] ? tier : 'medium';
  }

  configure({ heightAt }) {
    this.heightAt = heightAt || (() => 0);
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
    const cap = TIER_CAPS[this.quality].footprints;
    while (this.footprints.length >= cap) {
      const old = this.footprints.shift();
      this.worldGroup.remove(old.mesh);
    }
    const side = isLeft ? -0.17 : 0.17;
    const fx = x + Math.cos(yaw) * side;
    const fz = z - Math.sin(yaw) * side;
    const gy = this.heightAt(fx, fz);

    const mesh = new THREE.Mesh(FOOT_GEO, this.footMat);
    mesh.position.set(fx, gy + 0.045, fz);
    mesh.quaternion.setFromUnitVectors(this._up, this._groundNormal(fx, fz));
    mesh.rotateY(yaw);
    this.worldGroup.add(mesh);
    this.footprints.push({ mesh, age: 0 });
  }

  stampCrater(x, z, radiusScale = 1.0) {
    const cap = TIER_CAPS[this.quality].craters;
    while (this.craters.length >= cap) {
      const old = this.craters.shift();
      this.worldGroup.remove(old.mesh);
    }
    const gy = this.heightAt(x, z);
    const mesh = new THREE.Mesh(CRATER_GEO, this.craterMat);
    mesh.scale.setScalar(radiusScale);
    mesh.position.set(x, gy + 0.06, z);
    mesh.quaternion.setFromUnitVectors(this._up, this._groundNormal(x, z));
    mesh.rotateY(Math.random() * Math.PI * 2);
    this.worldGroup.add(mesh);
    this.craters.push({ mesh, age: 0 });
  }

  clear() {
    for (const f of this.footprints) this.worldGroup.remove(f.mesh);
    this.footprints = [];
    for (const c of this.craters) this.worldGroup.remove(c.mesh);
    this.craters = [];
  }
}
