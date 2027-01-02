/* Interactive movie: a directed scene that mixes camera shots and dialogue with
   point-and-click exploring, timed choices, quick-time events and click-to-shoot targets.

   A scene is written as an async function that awaits these steps one after another:
     await s.say('Havildar Thapa', 'Stay low.');
     const answer = await s.choice({ prompt, options, time: 6 });
     if (await s.qte({ key: 'KeyA', label: 'DODGE', time: 1.2 })) ...
   CutscenePlayer.runScene() drives update(). If the scene is stopped part-way (death, menu,
   skip) the step being awaited never finishes, so the rest of the function does not run.

   The heart beats faster and the picture trembles while a key or a target is waited for, more so as the time
   runs out. s.tension says how tight the whole passage is, from 0 (the default) to 1. */
import { THREE } from '../core/three-global.js';
import { tremble } from '../core/camera-feel.js';

const KEY_NAMES = { Space: 'SPACE', KeyW: 'W', KeyA: 'A', KeyS: 'S', KeyD: 'D', KeyE: 'E', KeyC: 'C' };
const HOLD_TO_SKIP = 1; // Seconds
const NEVER = () => new Promise(() => {});
const _p = new THREE.Vector3();
const value = (v) => (typeof v === 'function' ? v() : v);

export class InteractiveScene {
  constructor({ mountEl, camera, input, hud, audio, player, heightAt, patience = 1 }) {
    Object.assign(this, { camera, input, hud, audio, player, heightAt });
    this.patience = patience; // Multiplies every time limit
    this.time = 0;
    this.timeScale = 1; // Slow motion for the actors; time limits still run in real time
    this.tension = 0;
    this.running = false;
    this.onTick = null; // (scaled dt) => void, every frame
    this.onDispose = null; // (completed) => void
    this._end = null; // Set by CutscenePlayer.runScene
    this._task = null;
    this._markers = [];
    this._view = null;
    this._skipHeld = 0;
    this._clicked = false;
    this._bannerLeft = 0;
    this._fade = { now: 0, goal: 0, rate: 1 };
    this._look = new THREE.Vector3();

    this.el = document.createElement('div');
    this.el.id = 'interactive-scene';
    this.el.innerHTML = `
      <div class="is-fade"></div>
      <div class="is-who hidden"><b></b><div class="is-health"><i></i></div></div>
      <div class="is-banner hidden"><b></b><span></span></div>
      <div class="is-hint hidden"></div>
      <div class="is-markers"></div>
      <div class="is-panel hidden"></div>
      <div class="is-skip"><i></i></div>
    `;
    const q = (c) => this.el.querySelector(c);
    this.dom = {
      fade: q('.is-fade'), who: q('.is-who'), whoName: q('.is-who b'), health: q('.is-health i'),
      banner: q('.is-banner'), bannerName: q('.is-banner b'), bannerText: q('.is-banner span'),
      hint: q('.is-hint'), markers: q('.is-markers'), panel: q('.is-panel'), skip: q('.is-skip i'),
    };
    this.el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); // Keeps focus off the buttons, or Space would press them
      this._clicked = true;
    });
    mountEl.appendChild(this.el);
  }

  start(script) {
    this.running = true;
    script(this).then(
      () => this.running && this._end(),
      (err) => { // Never leave the player stuck in a broken scene
        console.error('Interactive scene failed:', err);
        if (this.running) this._end();
      }
    );
  }

  update(dt) {
    if (!this.running) return;
    if (this.input.pointerLocked) this.input.exitPointerLock(); // The scene is played with the cursor
    this.time += dt;

    this._skipHeld = this.input.isDown('Enter') ? this._skipHeld + dt : 0;
    this.dom.skip.style.width = `${Math.min(1, this._skipHeld / HOLD_TO_SKIP) * 100}%`;
    if (this._skipHeld >= HOLD_TO_SKIP) {
      this._end();
      return;
    }

    // The player controller is not running, so these have to settle here
    const p = this.player;
    p.damageFlash = Math.max(0, p.damageFlash - dt * 1.8);
    p.suppression = Math.max(0, p.suppression - dt * 0.5);
    p.screenShake = Math.max(0, p.screenShake - dt * 1.4);
    p.heart.raise(Math.max(this.tension, this._task?.tension?.() || 0, Math.min(0.9, (45 - p.health) / 30)));

    this.onTick?.(dt * this.timeScale);
    if (!this.running) return;
    this._updateCamera(dt);
    this._updateMarkers();

    const f = this._fade;
    f.now += THREE.MathUtils.clamp(f.goal - f.now, -dt * f.rate, dt * f.rate);
    this.dom.fade.style.opacity = f.now.toFixed(3);
    this.dom.health.style.width = `${(p.health / p.maxHealth) * 100}%`;
    if (this._bannerLeft > 0) {
      this._bannerLeft -= dt;
      if (this._bannerLeft <= 0) this.dom.banner.classList.add('hidden');
    }

    const task = this._task;
    if (task) {
      const result = task.update(dt);
      if (result !== undefined && this._task === task) {
        this._task = null;
        task.cleanup?.();
        task.resolve(result);
      }
    }
    this._clicked = false;
  }

  dispose(completed) {
    if (!this.running) return;
    this.running = false;
    this._task = null;
    this._markers = [];
    this.el.remove();
    this.onDispose?.(completed);
  }

  /* update(dt) returns undefined until the step is over, then its result. tension(): how tight it is now, 0 to 1. */
  _step(update, cleanup, tension) {
    if (!this.running) return NEVER();
    return new Promise((resolve) => { this._task = { update, cleanup, tension, resolve }; });
  }

  /* ---------------- camera and presentation */

  /* from/to and look/lookTo are Vector3s, or functions returning one to follow someone. */
  view({ from, to = from, look, lookTo = look, time = 4, fov = 45 }) {
    this._view = { from, to, look, lookTo, time, fov, age: 0 };
    this._updateCamera(0);
  }

  _updateCamera(dt) {
    const v = this._view;
    if (!v) return;
    v.age += dt;
    const u = THREE.MathUtils.smoothstep(v.age / v.time, 0, 1);
    const pos = this.camera.position.copy(value(v.from)).lerp(_p.copy(value(v.to)), u);
    this._look.copy(value(v.look)).lerp(_p.copy(value(v.lookTo)), u);
    const t = this.time;
    const { heart, screenShake, lookSettings } = this.player;
    const shake = screenShake * lookSettings.shake * 0.09;
    const hands = heart.tremor * lookSettings.shake;
    const beat = heart.beat * hands;
    const close = Math.min(1, pos.distanceTo(this._look) / 12) * 0.035; // So that it looks the same near and far
    pos.x += Math.sin(t * 0.9) * 0.015 + Math.sin(t * 43) * shake + tremble(t, 3) * hands * close;
    pos.y += Math.sin(t * 1.3) * 0.012 + Math.sin(t * 37) * shake + tremble(t, 11) * hands * close - beat * close;
    this.camera.fov = v.fov * (1 - beat * 0.022); // The picture closes in at each beat
    this.camera.updateProjectionMatrix();
    pos.y = Math.max(pos.y, this.heightAt(pos.x, pos.z) + 0.45);
    this.camera.lookAt(this._look);
    this.camera.rotateZ(tremble(t, 29) * hands * 0.005);
    this.camera.updateMatrixWorld();
  }

  fade(goal, seconds = 0.5) {
    this._fade.goal = goal;
    this._fade.rate = 1 / seconds;
    return this.wait(seconds);
  }

  /* Announces which soldier the player now controls. */
  playAs(name, job) {
    this.dom.who.classList.remove('hidden');
    this.dom.whoName.textContent = name;
    this.dom.bannerName.textContent = name;
    this.dom.bannerText.textContent = job;
    this.dom.banner.classList.remove('hidden');
    this._bannerLeft = 1.8;
    this.audio.play('uiClick');
  }

  hint(text = '') {
    this.dom.hint.textContent = text;
    this.dom.hint.classList.toggle('hidden', !text);
  }

  /* A line spoken while the action carries on. */
  line(speaker, text) {
    if (this.running) this.hud.setImmediateSubtitle(speaker, text, Math.max(2.4, text.length * 0.065));
  }

  /* ---------------- steps */

  wait(seconds) {
    let left = seconds;
    return this._step((dt) => ((left -= dt) <= 0 ? true : undefined));
  }

  until(test, limit = 10) {
    let left = limit;
    return this._step((dt) => (test() || (left -= dt) <= 0 ? true : undefined));
  }

  /* A line the scene waits for. Space or a click moves on. */
  say(speaker, text) {
    const read = 0.9 + text.length * 0.045;
    let age = 0;
    if (this.running) this.hud.setImmediateSubtitle(speaker, text, 20);
    return this._step((dt) => {
      age += dt;
      const next = age > 0.25 && (this._clicked || this.input.consumeJustPressed('Space'));
      const speaking = age < 12 && this.hud.cb.isSpeaking?.();
      return next || (age > read && !speaking) ? true : undefined;
    }, () => this.hud.clearSubtitles());
  }

  /* Point and click: spots { id, label, pos, when?(), exit?, onPick?() }. Ends when an exit
     spot has been picked. The number keys work too. */
  async explore({ hint, spots }) {
    const seen = new Set();
    for (;;) {
      this.hint(hint);
      const open = spots.filter((s) => !s.when || s.when(seen));
      let picked = null;
      open.forEach((s, i) => this._addMarker({
        pos: s.pos,
        className: `is-spot${seen.has(s.id) ? ' is-seen' : ''}${s.exit ? ' is-exit' : ''}`,
        html: `<i>${i + 1}</i><span>${s.label}</span>`,
        onClick: () => { picked = s; },
      }));
      await this._step(() => {
        open.forEach((s, i) => { if (this.input.consumeJustPressed(`Digit${i + 1}`)) picked = s; });
        return picked ? true : undefined;
      }, () => this._clearMarkers());
      this.hint();
      this.audio.play('uiClick');
      seen.add(picked.id);
      await picked.onPick?.();
      if (picked.exit) return seen;
    }
  }

  /* Timed dialogue: options [{ id, label }]. Returns the id, or `silent` if time runs out. */
  async choice({ prompt, options, time = 7, silent = null }) {
    let picked;
    const limit = time * this.patience;
    let left = limit;
    this._openPanel('is-choice', `
      <div class="is-prompt">${prompt}</div>
      <div class="is-options">${options.map((o, i) => `<button data-i="${i}"><i>${i + 1}</i>${o.label}</button>`).join('')}</div>
      <div class="is-timer"><i></i></div>
    `);
    this.dom.panel.querySelectorAll('button').forEach((b) => {
      b.onpointerdown = () => { picked = options[b.dataset.i].id; };
    });
    const bar = this.dom.panel.querySelector('.is-timer i');
    const result = await this._step((dt) => {
      left -= dt;
      bar.style.width = `${Math.max(0, left / limit) * 100}%`;
      options.forEach((o, i) => { if (this.input.consumeJustPressed(`Digit${i + 1}`)) picked = o.id; });
      return picked !== undefined ? picked : left <= 0 ? silent : undefined;
    }, () => this._closePanel(), () => (this.tension ? 0.8 - (left / limit) * 1.2 : 0)); // In a calm talk nobody is hurried
    this.audio.play('uiClick');
    return result;
  }

  /* Press one key in time; pressing another action key counts as a miss. */
  qte({ key, label, time = 1.3 }) {
    return this._keyStep({ key, label, time, count: 1 });
  }

  /* Press a key repeatedly. */
  mash({ key, label, count = 12, time = 4 }) {
    return this._keyStep({ key, label, time, count });
  }

  async _keyStep({ key, label, time, count }) {
    const limit = time * this.patience;
    let left = limit;
    let done = 0;
    this._openPanel(`is-qte${count > 1 ? ' is-mash' : ''}`, `
      <div class="is-key"><b>${KEY_NAMES[key] || key}</b></div>
      <div class="is-key-label">${label}</div>
    `);
    const ring = this.dom.panel.querySelector('.is-key');
    const ok = await this._step((dt) => {
      left -= dt;
      for (const k of Object.keys(KEY_NAMES)) {
        if (!this.input.consumeJustPressed(k)) continue;
        if (k === key) done += 1;
        else if (count === 1) return false;
      }
      ring.style.setProperty('--left', count > 1 ? done / count : Math.max(0, left / limit));
      if (done >= count) return true;
      return left <= 0 ? false : undefined;
    }, () => this._closePanel(), () => 1 - (left / limit) * 0.3);
    this.audio.play(ok ? 'hit' : 'dryFire');
    return ok;
  }

  /* One thing to shoot. clear(): false while a shot would be unsafe.
     Returns 'hit', 'blocked' (clicked while unsafe) or 'late'. */
  target({ pos, label = '', time = 1.8, clear = null }) {
    const limit = time * this.patience;
    let left = limit;
    let clicked = false;
    const m = this._addMarker({
      pos,
      className: 'is-target',
      html: `<i></i>${label ? `<span>${label}</span>` : ''}`,
      onClick: () => { clicked = true; },
    });
    return this._step((dt) => {
      left -= dt;
      const safe = !clear || clear();
      m.el.classList.toggle('is-blocked', !safe);
      m.el.style.setProperty('--left', Math.max(0, left / limit));
      if (clicked) return safe ? 'hit' : 'blocked';
      return left <= 0 ? 'late' : undefined;
    }, () => this._clearMarkers(), () => 0.95 - (left / limit) * 0.45);
  }

  /* ---------------- on-screen elements */

  _openPanel(className, html) {
    this.dom.panel.className = `is-panel ${className}`;
    this.dom.panel.innerHTML = html;
  }

  _closePanel() {
    this.dom.panel.className = 'is-panel hidden';
    this.dom.panel.innerHTML = '';
  }

  _addMarker({ pos, className, html, onClick }) {
    const el = document.createElement('button');
    el.className = className;
    el.innerHTML = html;
    el.onpointerdown = onClick;
    this.dom.markers.appendChild(el);
    const m = { el, pos };
    this._markers.push(m);
    this._updateMarkers();
    return m;
  }

  _clearMarkers() {
    this._markers = [];
    this.dom.markers.innerHTML = '';
  }

  _updateMarkers() {
    for (const { el, pos } of this._markers) {
      _p.copy(value(pos)).project(this.camera);
      // Kept inside the letterbox so nothing required is ever out of reach
      const x = THREE.MathUtils.clamp((_p.x * 0.5 + 0.5) * 100, 6, 94);
      const y = THREE.MathUtils.clamp((0.5 - _p.y * 0.5) * 100, 14, 78);
      el.style.left = `${x}%`;
      el.style.top = `${y}%`;
      el.classList.toggle('hidden', _p.z > 1);
    }
  }
}
