/* Reusable Whistling Artillery Warning & Overhead Cover Feature (Ch 2 Road to Dras; Ch 5 Tiger Hill and Ch 6
   Point 4875, where the shells are ours).
   - Spawns single shells or rolling 3-round barrage brackets along a road/ridge.
   - Marks where each will land: a red ring, and an amber one that closes in on the spot as it falls.
   - Checks overhead shelters (concrete culverts / rock overhangs) & prone blast cover.
   - Stamping persistent blast craters, shockwave shake, and subtle CONVOY / COVER HUD widget. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';

const SHELL = [9, 6.4, 3.8]; // Light given off by a shell on its way down
const PATH = new THREE.Vector3(9, 46, 6); // Where it comes from: metres off its target when it can first be seen
const SEEN = 0.13; // Share of the warning during which it can
const _head = new THREE.Vector3();
const _tail = new THREE.Vector3();

/* Where the middle of the picture points: one of the `posts` that is still firing, the ground, or the skyline he
   aims just over. Null when there is nothing there. */
export function aimedAt(camera, heightAt, posts = []) {
  const dir = camera.getWorldDirection(new THREE.Vector3());
  let skyline = null, last = null, falling = false, lastOver = Infinity;
  for (let far = 12; far < 130; far += 1) {
    const p = camera.position.clone().addScaledVector(dir, far);
    const post = posts.find((n) => n.alive && Math.hypot(p.x - n.pos.x, p.z - n.pos.z) < 2.6 && p.y < n.pos.y + 3 && p.y > n.pos.y - 1);
    if (post) return post.pos.clone();
    const over = p.y - heightAt(p.x, p.z);
    if (over < 0.3) return p;
    if (falling && over > lastOver && lastOver < 9) skyline = last;
    falling = over < lastOver;
    lastOver = over;
    last = p;
  }
  return skyline;
}

export class ArtillerySystem {
  constructor(mountEl, worldGroup, player, audio, decals = null) {
    this.mountEl = mountEl;
    this.worldGroup = worldGroup;
    this.player = player;
    this.audio = audio;
    this.decals = decals;

    this.shells = []; // active incoming shells
    this.shelters = []; // { x, z, halfW, halfD, label }
    this.barriers = []; // { x, z, r }
    this.heightAt = () => 0;
    this.onImpact = null; // (pos, radius, dmg) => void (draws the blast, and e.g. damages convoy trucks)
    this.convoyIntegrity = null; // 0..100 or null to hide bar
    this.enabled = false;
    this._t = 0;

    this._buildDom();
  }

  _buildDom() {
    this.el = document.createElement('div');
    this.el.id = 'artillery-hud';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <div class="art-row">
        <span id="art-cover-badge" class="art-badge is-exposed">EXPOSED</span>
        <span id="art-warn-badge" class="art-warn hidden">SHELL INCOMING</span>
      </div>
      <div id="convoy-bar-wrap" class="hidden">
        <div class="alt-row"><span>CONVOY</span><span id="convoy-pct">100%</span></div>
        <div class="alt-track"><div id="convoy-fill"></div></div>
      </div>
    `;
    this.mountEl.appendChild(this.el);
    this.coverBadge = this.el.querySelector('#art-cover-badge');
    this.warnBadge = this.el.querySelector('#art-warn-badge');
    this.convoyWrap = this.el.querySelector('#convoy-bar-wrap');
    this.convoyPct = this.el.querySelector('#convoy-pct');
    this.convoyFill = this.el.querySelector('#convoy-fill');
  }

  configure({ heightAt, shelters = [], barriers = [], onImpact = null }) {
    this.heightAt = heightAt || (() => 0);
    this.shelters = shelters;
    this.barriers = barriers;
    this.onImpact = onImpact;
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    this.el.classList.toggle('hidden', !this.enabled);
  }

  setConvoyIntegrity(pct) {
    if (pct === null || pct === undefined) {
      this.convoyIntegrity = null;
      this.convoyWrap.classList.add('hidden');
      return;
    }
    this.convoyIntegrity = Math.max(0, Math.min(100, pct));
    this.convoyWrap.classList.remove('hidden');
    const r = Math.round(this.convoyIntegrity);
    this.convoyPct.textContent = `${r}%`;
    this.convoyFill.style.width = `${r}%`;
    this.convoyFill.style.background = r > 55 ? '#85c785' : r > 28 ? '#e6a84c' : '#e2563a';
  }

  isPlayerSheltered(player = this.player) {
    const px = player.position.x;
    const pz = player.position.z;
    for (const s of this.shelters) {
      if (Math.abs(px - s.x) <= s.halfW && Math.abs(pz - s.z) <= s.halfD) {
        return { sheltered: true, hard: true, label: s.label || 'UNDER THE CULVERT' };
      }
    }
    // Partial blast cover when crouched/prone near sandbags or rock ledges
    if (player.crouching || player.prone) {
      for (const b of this.barriers) {
        if (Math.hypot(px - b.x, pz - b.z) <= b.r + 1.45) {
          return { sheltered: true, hard: false, label: player.prone ? 'LYING IN COVER' : 'IN COVER' };
        }
      }
    }
    return { sheltered: false, hard: false, label: 'EXPOSED' };
  }

  spawnShell({ x, z, fuse = 2.8, delay = 0, radius = 7.2, damage = 42, playWhistle = true }) {
    const ring = (r, color, lift) => {
      const mesh = new THREE.Mesh(
        KargilGraphics.markerGeometry(r).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color, transparent: true, opacity: 0, depthWrite: false })
      );
      KargilGraphics.drapeMarker(mesh, x, z, this.heightAt, lift);
      this.worldGroup.add(mesh);
      return mesh;
    };
    this.shells.push({
      x,
      y: this.heightAt(x, z),
      z,
      delay,
      age: 0,
      fuse,
      radius,
      damage,
      whistled: !playWhistle,
      outer: ring(radius, 0xff4b33, 0.1),
      inner: ring(radius * 0.9, 0xffc04d, 0.13),
    });
  }

  _removeRings(s) {
    for (const mesh of [s.outer, s.inner]) {
      this.worldGroup.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  spawnBracket({ centerX, centerZ, count = 3, spacing = 13, dirX = 0, dirZ = -1, stagger = 1.05, fuse = 2.6, radius = 7.2, damage = 40 }) {
    for (let i = 0; i < count; i++) {
      const off = (i - (count - 1) * 0.5) * spacing;
      this.spawnShell({
        x: centerX + dirX * off,
        z: centerZ + dirZ * off,
        delay: i * stagger,
        fuse,
        radius,
        damage,
        playWhistle: true,
      });
    }
  }

  _detonate(s) {
    this._removeRings(s);
    const pos = new THREE.Vector3(s.x, s.y, s.z);
    if (this.decals) this.decals.stampCrater(s.x, s.z, 1.35 + Math.random() * 0.5);

    if (this.audio) this.audio.play('grenadeBoom', { pos });

    // Damage & shockwave shake (heavily mitigated by concrete culverts & prone blast cover!)
    const dist = Math.hypot(this.player.position.x - s.x, this.player.position.z - s.z);
    const shelter = this.isPlayerSheltered(this.player);
    if (dist < s.radius + 16) {
      const shake = Math.max(0.12, (1 - dist / (s.radius + 16)) * (shelter.hard ? 0.35 : 0.85));
      this.player.screenShake = Math.max(this.player.screenShake || 0, shake);
      this.player.suppression = Math.min(1, (this.player.suppression || 0) + (shelter.hard ? 0.25 : 0.65));
    }
    if (!this.player.dead) this.audio?.concuss((1 - dist / (s.radius * 1.5)) * (shelter.hard ? 0.5 : 1));
    if (dist < s.radius && !this.player.dead) {
      const falloff = 1 - dist / s.radius;
      const mult = shelter.hard ? 0.08 : shelter.sheltered ? 0.35 : 1.0;
      const dmg = Math.round(s.damage * falloff * mult);
      if (dmg > 2) this.player.damage(dmg, shelter.hard ? 0.18 : 0.45, pos);
    }

    if (this.onImpact) this.onImpact(pos, s.radius, s.damage);
  }

  clearShells() {
    for (const s of this.shells) this._removeRings(s);
    this.shells = [];
  }

  update(dt) {
    this._t += dt;
    let anyActive = false;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      if (s.delay > 0) {
        s.delay -= dt;
        continue;
      }
      anyActive = true;
      if (!s.whistled) {
        s.whistled = true;
        if (this.audio) this.audio.play('mortarWhistle', { pos: s });
      }
      s.age += dt;
      if (Math.hypot(this.player.position.x - s.x, this.player.position.z - s.z) < s.radius + 2) this.player.heart.raise(this.isPlayerSheltered().hard ? 0.45 : 0.9);
      const u = Math.min(1, s.age / Math.max(0.05, s.fuse));
      s.outer.material.opacity = 0.4 + u * 0.45;
      s.inner.material.opacity = 0.3 + u * 0.65;
      s.inner.scale.setScalar(Math.max(0.05, 1 - u));

      if (u > 1 - SEEN) {
        const left = (1 - u) / SEEN;
        _head.set(s.x, s.y, s.z).addScaledVector(PATH, left);
        _tail.copy(_head).addScaledVector(PATH, 0.16);
        this.player.particles.streak(_tail, _head, 0.045, SHELL, 1);
      }
      if (s.age >= s.fuse) {
        this.shells.splice(i, 1);
        this._detonate(s);
      }
    }

    if (this.enabled) {
      const sh = this.isPlayerSheltered();
      this.coverBadge.textContent = sh.label;
      this.coverBadge.className = `art-badge ${sh.hard ? 'is-hard' : sh.sheltered ? 'is-soft' : 'is-exposed'}`;
      this.warnBadge.classList.toggle('hidden', !anyActive);
    }
  }

  dispose() {
    this.clearShells();
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}
