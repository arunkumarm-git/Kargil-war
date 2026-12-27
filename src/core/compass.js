/* COD-style Top Horizontal Compass Bar & Acoustic Blip Tracker.
   Shows cardinal bearings, objective diamond + distance, fading red enemy gunshot
   blips, orange Radio Caller alerts, and friendly squad dots. */
import { THREE } from './three-global.js';

const CARDINALS = [
  { deg: 0, label: 'N' },
  { deg: 45, label: 'NE' },
  { deg: 90, label: 'E' },
  { deg: 135, label: 'SE' },
  { deg: 180, label: 'S' },
  { deg: 225, label: 'SW' },
  { deg: 270, label: 'W' },
  { deg: 315, label: 'NW' },
];

function wrapDeg180(a) {
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  return a;
}

export class CompassBar {
  constructor(mountEl) {
    this.mountEl = mountEl;
    this.gunshotBlips = []; // { x, z, age, life }
    this.objective = null; // { label, x, z }
    this._dir = new THREE.Vector3();

    this.el = document.createElement('div');
    this.el.id = 'compass-bar';
    this.el.innerHTML = `
      <div class="compass-track" id="compass-track"></div>
      <div class="compass-center-notch"></div>
      <div class="compass-deg" id="compass-deg">000°</div>
    `;
    this.mountEl.appendChild(this.el);
    this.track = this.el.querySelector('#compass-track');
    this.degEl = this.el.querySelector('#compass-deg');
  }

  setVisible(flag) {
    this.el.classList.toggle('hidden', !flag);
  }

  setObjective(obj) {
    // obj: { label, x, z } | null
    this.objective = obj;
  }

  addGunshotBlip(x, z) {
    this.gunshotBlips.push({ x, z, age: 0, life: 2.3 });
    if (this.gunshotBlips.length > 16) this.gunshotBlips.shift();
  }

  clear() {
    this.gunshotBlips = [];
    this.objective = null;
  }

  _bearingTo(fromX, fromZ, toX, toZ) {
    let deg = (Math.atan2(toX - fromX, -(toZ - fromZ)) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    return deg;
  }

  update(dt, camera, player, enemies = [], allies = []) {
    if (this.el.classList.contains('hidden')) return;

    camera.getWorldDirection(this._dir);
    let heading = (Math.atan2(this._dir.x, -this._dir.z) * 180) / Math.PI;
    if (heading < 0) heading += 360;
    this.degEl.textContent = `${String(Math.round(heading)).padStart(3, '0')}°`;

    const halfFovDeg = 68;
    const toPct = (bearing) => {
      const diff = wrapDeg180(bearing - heading);
      if (Math.abs(diff) > halfFovDeg) return null;
      return 50 + (diff / halfFovDeg) * 50;
    };

    let html = '';

    // Cardinal & degree ticks
    for (const c of CARDINALS) {
      const x = toPct(c.deg);
      if (x !== null) {
        html += `<span class="cp-card" style="left:${x.toFixed(1)}%">${c.label}</span>`;
      }
    }
    for (let d = 0; d < 360; d += 15) {
      if (d % 45 === 0) continue;
      const x = toPct(d);
      if (x !== null) {
        html += `<span class="cp-tick" style="left:${x.toFixed(1)}%"></span>`;
      }
    }

    const px = player.position.x;
    const pz = player.position.z;

    // Friendly squad dots
    for (const a of allies) {
      if (!a.mesh || !a.mesh.visible) continue;
      const x = toPct(this._bearingTo(px, pz, a.mesh.position.x, a.mesh.position.z));
      if (x !== null) {
        html += `<span class="cp-ally" style="left:${x.toFixed(1)}%"></span>`;
      }
    }

    // Active radio callers pulsing orange
    for (const e of enemies) {
      if (!e.alive || e.state !== 'callingBackup') continue;
      const x = toPct(this._bearingTo(px, pz, e.mesh.position.x, e.mesh.position.z));
      if (x !== null) {
        html += `<span class="cp-radio" style="left:${x.toFixed(1)}%"></span>`;
      }
    }

    // Fading red acoustic gunshot blips
    for (let i = this.gunshotBlips.length - 1; i >= 0; i--) {
      const b = this.gunshotBlips[i];
      b.age += dt;
      if (b.age >= b.life) {
        this.gunshotBlips.splice(i, 1);
        continue;
      }
      const x = toPct(this._bearingTo(px, pz, b.x, b.z));
      if (x !== null) {
        const op = Math.max(0, 1 - b.age / b.life).toFixed(2);
        html += `<span class="cp-shot" style="left:${x.toFixed(1)}%;opacity:${op}"></span>`;
      }
    }

    // Objective diamond pip + distance
    if (this.objective) {
      const bearing = this._bearingTo(px, pz, this.objective.x, this.objective.z);
      const dist = Math.round(Math.hypot(this.objective.x - px, this.objective.z - pz));
      let x = toPct(bearing);
      if (x === null) {
        x = wrapDeg180(bearing - heading) > 0 ? 97 : 3;
      }
      html += `<span class="cp-obj" style="left:${x.toFixed(1)}%">◆ ${dist}m</span>`;
    }

    this.track.innerHTML = html;
  }

  dispose() {
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}
