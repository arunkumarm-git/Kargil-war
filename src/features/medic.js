/* Reusable Field Medic Kit Feature (Joseph's red-cross kit handed to Arjun at end of Ch 3!).
   - Press [H] anytime to patch Arjun (+55 HP, clears low-HP dizziness!).
   - Hold [E] (1.8s) beside a wounded comrade to stabilize & revive him back into combat!
   - Reused across Ch 4, Ch 5, and Ch 6. */
import { say } from '../core/dom.js';

export class MedicKitFeature {
  constructor(mountEl, player, input, hud, audio, { charges = 3 } = {}) {
    this.mountEl = mountEl;
    this.player = player;
    this.input = input;
    this.hud = hud;
    this.audio = audio;

    this.maxCharges = charges;
    this.charges = charges;
    this.woundedAlly = null; // { mesh, pos, name, onRevived }
    this.reviveProg = 0;
    this.enabled = true;

    this._buildDom();
  }

  _buildDom() {
    this.el = document.createElement('div');
    this.el.id = 'medic-hud';
    this.el.innerHTML = `<span class="med-cross">+</span><span id="med-count"></span>`;
    this.mountEl.appendChild(this.el);
    this.countEl = this.el.querySelector('#med-count');
    say(this.countEl, `Medic kit [H] ${this.charges}`);
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    this.el.classList.toggle('hidden', !this.enabled);
  }

  setCharges(n) {
    this.charges = Math.max(0, n);
    say(this.countEl, `Medic kit [H] ${this.charges}`);
  }

  setWoundedAlly(target) {
    this.woundedAlly = target;
    this.reviveProg = 0;
  }

  update(dt) {
    if (!this.enabled || this.player.dead) return '';
    say(this.countEl, `Medic kit [H] ${this.charges}`);

    // Self-heal with [H]
    if (this.input.consumeJustPressed('KeyH')) {
      if (this.charges <= 0) {
        this.hud.showToast('Medic kit empty!', 1.8);
      } else if (this.player.health >= this.player.maxHealth - 2) {
        this.hud.showToast('Health already full', 1.5);
      } else {
        this.charges -= 1;
        this.player.health = Math.min(this.player.maxHealth, this.player.health + 55);
        this.player.dizzyLevel = 0;
        this.player.suppression = 0;
        this.audio?.play('healKit');
        this.hud.showToast(`Bandaged (+55 HP · ${this.charges} charges left)`, 2.2);
        say(this.countEl, `Medic kit [H] ${this.charges}`);
      }
    }

    // Revive/heal wounded comrade with [E] hold (1.8s)
    if (this.woundedAlly) {
      const wa = this.woundedAlly;
      const d = Math.hypot(this.player.position.x - wa.pos.x, this.player.position.z - wa.pos.z);
      if (d < 3.6) {
        if (this.input.isDown('KeyE')) {
          if (this.reviveProg === 0) this.audio?.play('bandage');
          this.reviveProg = Math.min(1, this.reviveProg + dt / 1.8);
          if (this.reviveProg >= 1) {
            if (this.charges > 0) this.charges -= 1;
            const cb = wa.onRevived;
            this.woundedAlly = null;
            this.reviveProg = 0;
            this.audio?.play('healKit');
            this.hud.showToast(`${wa.name} patched up and back in the fight!`, 2.6);
            if (cb) cb();
            return '';
          }
          return `Treating ${wa.name}… ${Math.round(this.reviveProg * 100)}% (Hold [E])`;
        } else {
          this.reviveProg = Math.max(0, this.reviveProg - dt * 0.25);
          return `Hold [E] (1.8s) to treat wounded ${wa.name}`;
        }
      }
    }
    return '';
  }

  dispose() {
    this.woundedAlly = null;
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}
