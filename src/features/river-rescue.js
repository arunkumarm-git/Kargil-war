/* Saving a drowning man from a river (Chapter 1).
   The current sweeps him away while his air runs out. Swim to him, hold on to him, keep his
   head up and pull him to the home bank, with shells and bullets landing in the water.
   PlayerController does the swimming; this looks after the casualty, the dangers and the HUD. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';

const REACH = 2.1; // How close Arjun has to be to take hold
const DRIFT = 1.12; // The casualty hangs in the fastest water
const SHELL_WARNING = 1.5;

export class RiverRescue {
  /* water: { level, half, centerZ(x), flowAt(x, z, out) }; home is the +Z bank.
     rapidsX: he cannot be saved beyond this. */
  constructor({ mountEl, world, player, input, hud, audio, water, rapidsX }) {
    Object.assign(this, { world, player, input, hud, audio, water, rapidsX });
    this.active = false;
    this.towing = false;
    this.pos = new THREE.Vector3();
    this._flow = { x: 0, z: 0 };
    this._shells = [];

    this.el = document.createElement('div');
    this.el.id = 'river-hud';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <div class="alt-row"><span class="rv-name"></span><span class="rv-dist"></span></div>
      <div class="alt-track"><div class="rv-fill"></div></div>
    `;
    mountEl.appendChild(this.el);
    this.nameEl = this.el.querySelector('.rv-name');
    this.distEl = this.el.querySelector('.rv-dist');
    this.fillEl = this.el.querySelector('.rv-fill');

    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({
      map: KargilGraphics.starFlareTexture(), color: 0xffb84d, transparent: true, opacity: 0.8, depthWrite: false, depthTest: false,
    }));
    this.marker.renderOrder = 4;
    this.marker.visible = false;
    world.add(this.marker);
  }

  /* onSaved(x, z): ashore on the home bank. onLost(): drowned, or carried over the rapids. */
  start({ mesh, x, z, name = 'THAPA', easy = false, onGrab = null, onSaved, onLost }) {
    this.stop();
    Object.assign(this, { mesh, easy, onGrab, onSaved, onLost });
    this.active = true;
    this.air = 100;
    this.time = 0;
    this.pos.set(x, this.water.level, z);
    this.nextShell = 3;
    this.nextBullet = 1.5;
    this.nextGasp = 2;
    this.lostFor = 0;
    this.wrongBankFor = 0;
    this.nameEl.textContent = `${name} · AIR`;
    this.el.classList.remove('hidden');
    this.marker.visible = true;
    mesh.visible = true;
    mesh.rotation.set(0, Math.PI / 2, 0);
    this._pose(0.1);
  }

  stop() {
    this.active = false;
    this.towing = false;
    this.player.towing = false;
    this.el.classList.add('hidden');
    this.marker.visible = false;
    for (const s of this._shells) this._removeRing(s);
    this._shells = [];
  }

  /* Returns the prompt to show. */
  update(dt) {
    if (!this.active) return '';
    this.time += dt;
    if (this.lostFor > 0) {
      this.lostFor -= dt;
      this.pos.y -= dt * 0.8;
      this.mesh.position.y = this.pos.y - 1.5;
      this.mesh.userData.setPose('drown', this.time * 0.3, dt);
      if (this.lostFor <= 0) {
        const lost = this.onLost;
        this.stop();
        lost();
      }
      return '';
    }

    this.player.heart.raise(0.9 - this.air * 0.006);
    this._dangers(dt);
    if (this.player.dead) return '';
    const prompt = this.towing ? this._tow(dt) : this._drift(dt);
    if (!this.active) return '';

    this.nextGasp -= dt;
    if (this.nextGasp <= 0) {
      this.nextGasp = 1.8 + Math.random() * 1.4;
      this.audio.play('gasp', { pos: this.pos });
      if (!this.towing) this.water.onSplash?.(this.pos.x, this.water.level, this.pos.z, 0.25);
    }
    if (this.air <= 0 || this.pos.x > this.rapidsX) this._lose();

    const dist = Math.hypot(this.player.position.x - this.pos.x, this.player.position.z - this.pos.z);
    this.distEl.textContent = this.towing ? 'HOLDING' : `${Math.round(dist)}m`;
    this.fillEl.style.width = `${Math.max(0, this.air)}%`;
    this.fillEl.style.background = this.air < 30 ? '#e2563a' : this.air < 60 ? '#e6a84c' : '#85c7de';
    this.marker.visible = !this.towing && this.lostFor <= 0;
    this.marker.position.set(this.pos.x, this.water.level + 1.5, this.pos.z);
    this.marker.scale.setScalar(0.8 + Math.sin(this.time * 6) * 0.15);
    return prompt;
  }

  /* Out of reach: the river has him. */
  _drift(dt) {
    this.air -= dt * (this.easy ? 2.6 : 3.8);
    const flow = this.water.flowAt(this.pos.x, this.pos.z, this._flow);
    this.pos.x += flow.x * DRIFT * dt;
    this.pos.z += (flow.z * DRIFT + (this.water.centerZ(this.pos.x) - this.pos.z) * 0.35) * dt;
    this._pose(dt);

    const p = this.player.position;
    if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) > REACH) return '';
    if (!this.input.consumeJustPressed('KeyE')) return '[E] Grab Thapa by his webbing';
    this.towing = true;
    this.player.towing = true;
    this.air = Math.min(100, this.air + 18);
    this.audio.play('splash', { vol: 0.6 });
    this.onGrab?.();
    return '';
  }

  /* Held from behind, his face out of the water as long as Arjun keeps lifting him. */
  _tow(dt) {
    const p = this.player.position;
    this.air = Math.min(100, this.air - dt * (this.easy ? 6 : 9));
    if (this.input.consumeJustPressed('Space')) {
      this.air = Math.min(100, this.air + 11);
      this.audio.play('swimStroke');
      this.lift = 1;
    }
    this.lift = Math.max(0, (this.lift || 0) - dt * 2.5);

    const yaw = this.player.bodyYaw;
    this.pos.set(p.x - Math.sin(yaw) * 0.95, this.water.level, p.z - Math.cos(yaw) * 0.95);
    // On his back, head towards Arjun and feet trailing
    const sunk = (1 - this.air / 100) * 0.3;
    this.mesh.position.set(this.pos.x, this.water.level - 0.52 - sunk + this.lift * 0.14 + Math.sin(this.time * 2) * 0.04, this.pos.z);
    this.mesh.rotation.set(0, yaw + Math.PI, 0);
    this.mesh.userData.setPose('wounded', this.time, dt);

    if (!this.player.swimming) {
      if (p.z > this.water.centerZ(p.x)) {
        const saved = this.onSaved;
        this.stop();
        saved(p.x, p.z);
        return '';
      }
      if (this.wrongBankFor <= 0) {
        this.wrongBankFor = 4;
        this.hud.showToast('This is the enemy bank. Pull him across to the south side', 3);
      }
    }
    this.wrongBankFor -= dt;
    return this.air < 65 ? '[SPACE] Lift his head above the water' : '[SPACE] Keep his head up · Swim for the south bank';
  }

  _pose(dt) {
    // He goes under more, and for longer, as he tires
    const tired = 1 - this.air / 100;
    const sink = 0.12 + tired * 0.35 + Math.max(0, Math.sin(this.time * 1.6)) * (0.2 + tired * 0.15);
    this.mesh.position.set(this.pos.x, this.water.level - 1.36 - sink, this.pos.z);
    this.mesh.rotation.y += dt * 0.35;
    this.mesh.userData.setPose('drown', this.time, dt);
  }

  _lose() {
    this.lostFor = 2.2;
    this.towing = false;
    this.player.towing = false;
    this.marker.visible = false;
    this.el.classList.add('hidden');
    this.hud.setPrompt('');
    this.hud.showToast(this.air <= 0 ? 'Thapa has gone under…' : 'The rapids have taken Thapa…', 3);
  }

  /* ---------------- shells and bullets hitting the water */

  _dangers(dt) {
    const { player, water } = this;
    const p = player.position;

    this.nextBullet -= dt;
    if (this.nextBullet <= 0) {
      this.nextBullet = 0.25 + Math.random() * 0.9;
      const x = p.x + (Math.random() - 0.5) * 7;
      const z = p.z + (Math.random() - 0.5) * 5;
      if (Math.abs(z - water.centerZ(x)) < water.half - 0.5) {
        water.onSplash?.(x, water.level, z, 0.3);
        const pos = { x, y: water.level, z };
        this.audio.play('splash', { pos, vol: 0.5 });
        if (Math.random() < 0.5) this.audio.play('bulletWhiz', { pos });
      }
    }

    this.nextShell -= dt;
    if (this.nextShell <= 0) {
      this.nextShell = (this.easy ? 4.6 : 3.2) + Math.random() * 1.4;
      // Aimed at where the current will have carried him
      const flow = water.flowAt(p.x, p.z, this._flow);
      const x = p.x + flow.x * SHELL_WARNING + (Math.random() - 0.3) * 7;
      const z = THREE.MathUtils.clamp(p.z + (Math.random() - 0.5) * 6, water.centerZ(x) - water.half + 1, water.centerZ(x) + water.half - 1);
      const ring = new THREE.Mesh(
        KargilGraphics.markerGeometry(3.4).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0xff4633, transparent: true, opacity: 0.4, depthWrite: false })
      );
      ring.position.set(x, water.level + 0.06, z);
      ring.renderOrder = 3; // Over the water
      this.world.add(ring);
      this._shells.push({ ring, age: 0 });
      this.audio.play('mortarWhistle', { pos: ring.position });
    }

    for (let i = this._shells.length - 1; i >= 0; i--) {
      const s = this._shells[i];
      s.age += dt;
      s.ring.material.opacity = 0.4 + (s.age / SHELL_WARNING) * 0.55;
      if (s.age < SHELL_WARNING) continue;
      const at = s.ring.position;
      this._shells.splice(i, 1);
      this._removeRing(s);
      water.onSplash?.(at.x, water.level, at.z, 3);
      this.audio.play('bigSplash', { pos: at });
      const dx = p.x - at.x, dz = p.z - at.z;
      const d = Math.hypot(dx, dz);
      if (d < 9) player.addShake(0.5 * (1 - d / 9));
      if (d < 5) { // The water smothers the splinters, but not the wave
        const f = 1 - d / 5;
        player.applyKnockback(new THREE.Vector3(dx, 0, dz).normalize().multiplyScalar(5 * f));
        if (this.towing) this.air -= 14 * f;
        player.damage(Math.round((this.easy ? 16 : 28) * f), 0.4 * f, at);
        if (player.dead) return;
      }
    }
  }

  _removeRing(s) {
    this.world.remove(s.ring);
    s.ring.geometry.dispose();
    s.ring.material.dispose();
  }

  dispose() {
    this.stop();
    this.world.remove(this.marker);
    this.marker.material.dispose();
    this.el.remove();
    this.mesh = null;
  }
}
