/* The compass at the top of the screen, and the marker over the objective in the world.
   The strip is laid out once and only slides; marks on it are reused. Nothing is rebuilt during play. */
import { THREE } from './three-global.js';

const REM_PER_DEGREE = 0.25;
const REACH = 68; // Degrees shown to each side
const FROM = -90; // The strip runs from here to TO, so it never shows an end
const TO = 450;
const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const BLIP_LIFE = 2.3;

const wrap = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;
const bearing = (dx, dz) => THREE.MathUtils.radToDeg(Math.atan2(dx, -dz)); // Clockwise from north, which is -z

export class CompassBar {
  constructor(mountEl) {
    this.gunshotBlips = []; // { x, z, age }
    this.objective = null; // { label, x, z }
    this._dir = new THREE.Vector3();
    this._marks = {}; // kind: list of { el, x, opacity }
    this._visible = true;

    this.el = document.createElement('div');
    this.el.id = 'compass-bar';
    const labels = [];
    for (let d = FROM; d <= TO; d += 15) {
      const at = (d - FROM) * REM_PER_DEGREE;
      const name = d % 45 === 0 ? CARDINALS[(((d / 45) % 8) + 8) % 8] : (d + 360) % 360;
      labels.push(`<span class="${d % 45 ? '' : 'is-cardinal'}" style="left:${at}rem">${name}</span>`);
    }
    this.el.innerHTML = `
      <div class="compass-view"><div class="compass-strip" style="width:${(TO - FROM) * REM_PER_DEGREE}rem">${labels.join('')}</div></div>
      <div class="compass-marks"></div>
      <i class="compass-notch"></i>
      <b class="compass-heading"></b>
      <div class="cp-goal"><i></i><span></span></div>
    `;
    mountEl.appendChild(this.el);
    const q = (name) => this.el.querySelector(name);
    this._strip = q('.compass-strip');
    this._markBox = q('.compass-marks');
    this._headingEl = q('.compass-heading');
    this._goal = q('.cp-goal');
    this._goalText = q('.cp-goal span');

    this.worldEl = document.createElement('div');
    this.worldEl.id = 'goal-marker';
    this.worldEl.innerHTML = '<i></i><b></b><span></span>';
    mountEl.appendChild(this.worldEl);
    this._worldName = this.worldEl.querySelector('b');
    this._worldText = this.worldEl.querySelector('span');

    this._measure = () => {
      this._rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      this._w = window.innerWidth;
      this._h = window.innerHeight;
    };
    this._measure();
    window.addEventListener('resize', this._measure);
    this.setVisible(false);
  }

  setVisible(flag) {
    if (flag === this._visible) return;
    this._visible = flag;
    this.el.classList.toggle('hidden', !flag);
    this.worldEl.classList.toggle('hidden', !flag);
  }

  /* objective: { label, x, z } or null */
  setObjective(objective) {
    this.objective = objective;
  }

  addGunshotBlip(x, z) {
    this.gunshotBlips.push({ x, z, age: 0 });
    if (this.gunshotBlips.length > 16) this.gunshotBlips.shift();
  }

  clear() {
    this.gunshotBlips = [];
    this.objective = null;
  }

  /* Puts the next unused mark of this kind on the strip. off: degrees from straight ahead. */
  _mark(kind, off, opacity = 1) {
    if (Math.abs(off) > REACH) return;
    const list = (this._marks[kind] ||= []);
    const n = (this._used[kind] = (this._used[kind] || 0) + 1);
    let mark = list[n - 1];
    if (!mark) {
      const el = document.createElement('i');
      el.className = `cp-${kind}`;
      this._markBox.appendChild(el);
      list.push((mark = { el, x: null, opacity: null }));
    }
    const x = (off * REM_PER_DEGREE).toFixed(2);
    if (mark.x !== x) mark.el.style.transform = `translateX(${(mark.x = x)}rem)`;
    const o = (opacity * Math.min(1, (REACH - Math.abs(off)) / 14)).toFixed(2); // Fades out towards the ends
    if (mark.opacity !== o) mark.el.style.opacity = mark.opacity = o;
  }

  update(dt, camera, player, enemies = [], allies = []) {
    if (!this._visible) return;
    camera.getWorldDirection(this._dir);
    const heading = (bearing(this._dir.x, this._dir.z) + 360) % 360;
    const slide = `translateX(${(-(heading - FROM) * REM_PER_DEGREE * this._rem).toFixed(0)}px)`; // Whole pixels keep the letters sharp
    if (slide !== this._slide) this._strip.style.transform = this._slide = slide;
    const text = String(Math.round(heading) % 360).padStart(3, '0');
    if (text !== this._headingText) this._headingEl.textContent = this._headingText = text;

    const { x: px, z: pz } = player.position;
    const off = (x, z) => wrap(bearing(x - px, z - pz) - heading);
    this._used = {};
    for (const a of allies) if (a.mesh?.visible) this._mark('ally', off(a.mesh.position.x, a.mesh.position.z));
    for (const e of enemies) if (e.alive && e.state === 'callingBackup') this._mark('radio', off(e.mesh.position.x, e.mesh.position.z));
    for (let i = this.gunshotBlips.length - 1; i >= 0; i--) {
      const b = this.gunshotBlips[i];
      b.age += dt;
      if (b.age >= BLIP_LIFE) this.gunshotBlips.splice(i, 1);
      else this._mark('shot', off(b.x, b.z), 1 - b.age / BLIP_LIFE);
    }
    for (const kind in this._marks) {
      this._marks[kind].forEach((mark, i) => {
        if (i >= (this._used[kind] || 0) && mark.opacity !== '0') mark.el.style.opacity = mark.opacity = '0';
      });
    }
    this._updateObjective(camera, player, off);
  }

  _updateObjective(camera, player, off) {
    const goal = this.objective;
    const shown = !!goal;
    if (shown !== this._goalShown) this._goal.classList.toggle('hidden', !(this._goalShown = shown));
    let inWorld = 0;
    if (goal) {
      const metres = Math.round(Math.hypot(goal.x - player.position.x, goal.z - player.position.z));
      const side = THREE.MathUtils.clamp(off(goal.x, goal.z), -REACH + 4, REACH - 4); // Waits at the end when it is behind him
      const x = (side * REM_PER_DEGREE).toFixed(2);
      if (x !== this._goalX) this._goal.style.transform = `translateX(${(this._goalX = x)}rem)`;
      if (metres !== this._metres) {
        this._metres = metres;
        this._goalText.textContent = this._worldText.textContent = `${metres} m`;
      }
      if (goal.label !== this._label) this._worldName.textContent = this._label = goal.label;

      const v = this._dir.set(goal.x, player.heightAt(goal.x, goal.z) + 2.4, goal.z).project(camera);
      if (metres > 5 && v.z < 1 && Math.abs(v.x) < 0.94 && Math.abs(v.y) < 0.86) {
        const place = `translate(${((v.x * 0.5 + 0.5) * this._w).toFixed(1)}px, ${((0.5 - v.y * 0.5) * this._h).toFixed(1)}px)`;
        if (place !== this._place) this.worldEl.style.transform = this._place = place;
        // Steps aside near the crosshair, and while he aims
        const clear = Math.min(1, Math.hypot(v.x * this._w, v.y * this._h) / this._h / 0.34);
        inWorld = (0.2 + 0.7 * clear * clear) * (1 - 0.65 * player.aim);
      }
    }
    const opacity = inWorld.toFixed(2);
    if (opacity !== this._worldOpacity) this.worldEl.style.opacity = this._worldOpacity = opacity;
  }

  dispose() {
    window.removeEventListener('resize', this._measure);
    this.el.remove();
    this.worldEl.remove();
  }
}
