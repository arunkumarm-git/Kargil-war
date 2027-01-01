/* Hand signals (Chapters 4 and 5). Arjun is a sepoy and does not give his lieutenant orders. He goes in
   front, so the two men behind him move when he signals:
   - [V] COME UP: they keep close to him, and copy it when he crouches or lies down.
   - [X] STAY: they take cover where they are and fire over his head.
   - [N] GO ROUND: they work round the side of the post he is attacking. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';

const DOING = { follow: 'BEHIND YOU', hold: 'COVERING YOU', flank: 'GOING ROUND' };

export class SquadOrdersFeature {
  constructor(mountEl, worldGroup, squad, input, hud, audio) {
    this.mountEl = mountEl;
    this.worldGroup = worldGroup;
    this.squad = squad;
    this.input = input;
    this.hud = hud;
    this.audio = audio;

    this.enabled = false;
    this.currentOrder = 'follow'; // follow | hold | flank
    this.men = ['thapa', 'rao']; // Who moves on the signals
    this.names = 'THAPA AND RAO';
    this.flankTarget = null; // THREE.Vector3
    this.ordersIssued = 0;
    this.pingRing = null;
    this._pingTimer = 0;

    this._buildDom();
  }

  _buildDom() {
    this.el = document.createElement('div');
    this.el.id = 'squad-orders-hud';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <div class="ord-title">HAND SIGNALS</div>
      <div class="ord-keys">
        <span data-ord="follow" class="ord-pill is-active"><kbd>V</kbd> COME UP</span>
        <span data-ord="hold" class="ord-pill"><kbd>X</kbd> STAY</span>
        <span data-ord="flank" class="ord-pill"><kbd>N</kbd> GO ROUND</span>
      </div>
      <div id="ord-status" class="ord-status"></div>
    `;
    this.mountEl.appendChild(this.el);
    this.statusEl = this.el.querySelector('#ord-status');
    this.pills = [...this.el.querySelectorAll('.ord-pill')];
    this._show();
  }

  _show() {
    this.statusEl.textContent = `${this.names}: ${DOING[this.currentOrder]}`;
    this.pills.forEach((p) => p.classList.toggle('is-active', p.dataset.ord === this.currentOrder));
  }

  /* ids: who moves on the signals from now on. names: what the box calls them. They start behind Arjun. */
  setMen(ids, names) {
    this.men = ids;
    this.names = names;
    this.currentOrder = 'follow';
    for (const a of this.squad.allies) if (ids.includes(a.id)) a.mode = 'follow';
    this._show();
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    this.el.classList.toggle('hidden', !this.enabled);
  }

  setFlankTarget(pos) {
    this.flankTarget = pos ? pos.clone() : null;
  }

  _spawnPing(x, z, heightAt, color = 0x7fd8ff) {
    if (this.pingRing) {
      this.worldGroup.remove(this.pingRing);
      this.pingRing.geometry.dispose();
      this.pingRing.material.dispose();
    }
    this.pingRing = new THREE.Mesh(
      KargilGraphics.markerGeometry(1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color, transparent: true, opacity: 0.9, depthWrite: false })
    );
    KargilGraphics.drapeMarker(this.pingRing, x, z, heightAt, 0.1);
    this.worldGroup.add(this.pingRing);
    this._pingTimer = 2.4;
  }

  issue(order, player, heightAt) {
    this.currentOrder = order;
    this.ordersIssued += 1;
    if (this.audio) this.audio.play('orderPing');

    const allies = this.squad.allies.filter((a) => a.active && this.men.includes(a.id));
    if (order === 'follow') {
      allies.forEach((a) => {
        a.mode = 'follow';
      });
      this.hud.showToast('Signal: come up to me', 1.8);
    } else if (order === 'hold') {
      allies.forEach((a) => {
        a.mode = 'hold';
        a.holdTarget = { x: a.mesh.position.x, z: a.mesh.position.z };
      });
      if (player) this._spawnPing(player.position.x, player.position.z, heightAt, 0xf2c864);
      this.hud.showToast('Signal: stay there and cover me', 1.8);
    } else if (order === 'flank') {
      const tx = this.flankTarget ? this.flankTarget.x : player.position.x + 8;
      const tz = this.flankTarget ? this.flankTarget.z : player.position.z - 16;
      allies.forEach((a, idx) => {
        a.mode = 'hold';
        a.holdTarget = { x: tx + (idx === 0 ? -5.5 : 5.5), z: tz + 5.5 };
      });
      this._spawnPing(tx, tz, heightAt, 0xff7b4d);
      this.hud.showToast('Signal: go round the side', 2.0);
    }

    this._show();
  }

  update(dt, player, heightAt) {
    if (this._pingTimer > 0 && this.pingRing) {
      this._pingTimer -= dt;
      const u = 1 - Math.max(0, this._pingTimer / 2.4);
      this.pingRing.scale.setScalar(1 + u * 2.2);
      this.pingRing.material.opacity = Math.max(0, 0.9 * (1 - u));
      if (this._pingTimer <= 0) {
        this.worldGroup.remove(this.pingRing);
        this.pingRing.geometry.dispose();
        this.pingRing.material.dispose();
        this.pingRing = null;
      }
    }

    if (!this.enabled) return;
    if (this.input.consumeJustPressed('KeyV')) this.issue('follow', player, heightAt);
    else if (this.input.consumeJustPressed('KeyX')) this.issue('hold', player, heightAt);
    else if (this.input.consumeJustPressed('KeyN')) this.issue('flank', player, heightAt);
  }

  dispose() {
    if (this.pingRing) {
      this.worldGroup.remove(this.pingRing);
      this.pingRing.geometry.dispose();
      this.pingRing.material.dispose();
      this.pingRing = null;
    }
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}
