/* Enemy Attack Gunship Helicopter & Smoke-Trailing Rocket Launcher System (Chapter 2 Climax).
   - Sculpted animated gunship orbiting the east Dras River gorge with banking turns,
     fast-spinning main & tail rotors, blinking strobe, sweeping searchlight cone,
     autocannon tracer bursts, distance-scaled rotor chop audio, and fiery spiral crash!
   - Manages player-fired RL-1 rockets with soft anti-air lead assist & billowing smoke trails. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';

function makeSmokeTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(240,240,235,0.88)');
  g.addColorStop(0.5, 'rgba(170,170,165,0.45)');
  g.addColorStop(1, 'rgba(120,120,118,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildGunshipMesh() {
  const g = new THREE.Group();
  const hullTex = KargilGraphics.paintedSteelTextures(0x3a403b);
  const hullMat = new THREE.MeshStandardMaterial({ map: hullTex.map, normalMap: hullTex.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.58, metalness: 0.42, envMapIntensity: 1.05 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e2124, roughness: 0.45, metalness: 0.72, envMapIntensity: 1.1 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x263947, roughness: 0.08, metalness: 0.9, envMapIntensity: 1.5 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0x9b2f24, roughness: 0.62, metalness: 0.15 });

  // Sculpted tapered fuselage
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.98, 4.4, 8, 16).rotateX(Math.PI / 2), hullMat);
  body.scale.set(1.06, 0.94, 1.0);
  body.castShadow = true;
  g.add(body);

  // Tapered armored nose + reflective curved cockpit canopy
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.92, 16, 12), hullMat);
  nose.scale.set(0.92, 0.68, 1.55);
  nose.position.set(0, -0.22, 3.6);
  g.add(nose);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.84, 16, 12), glassMat);
  canopy.scale.set(0.9, 0.62, 1.6);
  canopy.position.set(0, 0.42, 2.75);
  canopy.rotation.x = 0.28;
  g.add(canopy);

  // Nose autocannon turret
  const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.6, 8).rotateX(Math.PI / 2), darkMat);
  gun.position.set(0, -0.95, 4.8);
  g.add(gun);

  // Stub weapon wings + dual rocket pods
  const wing = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.24, 1.45), hullMat);
  wing.position.set(0, 0.15, 0.4);
  g.add(wing);
  [-3.1, 3.1].forEach((wx) => {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.6, 10).rotateX(Math.PI / 2), darkMat);
    pod.position.set(wx, -0.22, 0.65);
    g.add(pod);
  });

  // Tail boom, red band & fins
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.85, 7.6), hullMat);
  boom.position.set(0, 0.35, -6.5);
  g.add(boom);
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.92, 0.65), stripeMat);
  band.position.set(0, 0.35, -7.8);
  g.add(band);
  const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.4, 1.4), hullMat);
  vFin.position.set(0, 1.35, -10.1);
  vFin.rotation.x = -0.22;
  g.add(vFin);
  const hFin = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.16, 0.9), hullMat);
  hFin.position.set(0, 0.35, -9.8);
  g.add(hFin);

  // Landing skids
  [-1.25, 1.25].forEach((sx) => {
    const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 5.2, 8).rotateX(Math.PI / 2), darkMat);
    skid.position.set(sx, -1.55, 0.6);
    g.add(skid);
    [-1.1, 1.8].forEach((sz) => {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.85, 0.12), darkMat);
      strut.position.set(sx, -1.15, sz);
      g.add(strut);
    });
  });

  // Spinning 4-blade main rotor
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 1.38, 0.25);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.6, 8), darkMat);
  mainRotor.add(mast);
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 6.2), darkMat);
    blade.rotation.y = (i * Math.PI) / 2;
    blade.position.set(Math.sin((i * Math.PI) / 2) * 3.1, 0.22, Math.cos((i * Math.PI) / 2) * 3.1);
    mainRotor.add(blade);
  }
  g.add(mainRotor);

  // Spinning tail rotor
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.42, 1.45, -10.35);
  for (let i = 0; i < 2; i++) {
    const tb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 2.2), darkMat);
    tb.rotation.x = (i * Math.PI) / 2;
    tailRotor.add(tb);
  }
  g.add(tailRotor);

  // Sweeping translucent searchlight cone
  const coneGeo = new THREE.ConeGeometry(7.2, 34, 16, 1, true);
  coneGeo.translate(0, -17, 0);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfff0c4,
    transparent: true,
    opacity: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const searchCone = new THREE.Mesh(coneGeo, coneMat);
  searchCone.position.set(0, -0.95, 3.6);
  searchCone.rotation.x = 0.45;
  g.add(searchCone);

  // Red blinking tail strobe
  const strobe = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: KargilGraphics.starFlareTexture(),
      color: 0xff3b2f,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  strobe.position.set(0, 2.65, -10.2);
  strobe.scale.setScalar(2.4);
  g.add(strobe);

  g.userData = { mainRotor, tailRotor, strobe, searchCone, gun };
  return g;
}

export class HelicopterFeature {
  constructor(mountEl, worldGroup, player, audio, ballistics = null) {
    this.mountEl = mountEl;
    this.worldGroup = worldGroup;
    this.player = player;
    this.audio = audio;
    this.ballistics = ballistics;

    this.state = 'idle'; // idle | active | crashing | destroyed
    this.hp = 200;
    this.maxHp = 200;
    this.orbitAngle = 0;
    this.centerZ = -48;
    this.roadXFn = () => 0;
    this.heightAt = () => 0;
    this.chopTimer = 0;
    this.fireTimer = 2.6;
    this.smokeTimer = 0;
    this.crashTimer = 0;
    this.crashVel = new THREE.Vector3();
    this.onDestroyed = null;
    this.onFirstHit = null;
    this.onRocketImpact = null; // (pos, radius, dmg) => void for Howitzers & ground splash!
    this._hitOnce = false;
    this._t = 0;

    this.mesh = null;
    this.rockets = [];
    this.puffs = [];
    this.smokeTex = makeSmokeTex();
    this._buildDom();
  }

  _buildDom() {
    this.el = document.createElement('div');
    this.el.id = 'heli-hud';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <div class="alt-row"><span>ENEMY GUNSHIP</span><span id="heli-hp-txt">ARMORED</span></div>
      <div class="alt-track"><div id="heli-hp-fill"></div></div>
    `;
    this.mountEl.appendChild(this.el);
    this.hpFill = this.el.querySelector('#heli-hp-fill');
    this.hpTxt = this.el.querySelector('#heli-hp-txt');
  }

  spawn({ roadXFn, heightAt, centerZ = -46, onFirstHit = null, onDestroyed = null }) {
    if (this.mesh) this.worldGroup.remove(this.mesh);
    this.roadXFn = roadXFn || (() => 0);
    this.heightAt = heightAt || (() => 0);
    this.centerZ = centerZ;
    this.onFirstHit = onFirstHit;
    this.onDestroyed = onDestroyed;
    this.hp = this.maxHp;
    this.state = 'active';
    this.orbitAngle = -0.5;
    this._hitOnce = false;
    this.fireTimer = 3.0;

    this.mesh = buildGunshipMesh();
    const startX = this.roadXFn(centerZ) + 34;
    const startY = this.heightAt(this.roadXFn(centerZ), centerZ) + 21;
    this.mesh.position.set(startX, startY, centerZ - 42);
    this.worldGroup.add(this.mesh);
    this.el.classList.remove('hidden');
    this._updateBar();
  }

  _updateBar() {
    const pct = Math.max(0, Math.min(100, (this.hp / this.maxHp) * 100));
    this.hpFill.style.width = `${pct}%`;
    this.hpTxt.textContent = pct > 55 ? 'ARMORED' : pct > 0 ? 'SMOKING' : 'DOWN';
  }

  _spawnPuff(pos, color = 0x565452, scale = 1.1, life = 1.6) {
    const mat = new THREE.SpriteMaterial({
      map: this.smokeTex,
      color,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(pos);
    sp.scale.setScalar(scale);
    this.worldGroup.add(sp);
    this.puffs.push({ sp, age: 0, life, grow: 2.8, vy: 2.2 });
  }

  spawnRocket(origin, dir, damage = 115) {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.11, 0.95, 8).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x3b4432, roughness: 0.6, metalness: 0.4 })
    );
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.3, 8).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xd85c30 })
    );
    tip.position.z = 0.62;
    const flare = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: KargilGraphics.starFlareTexture(),
        color: 0xffaa38,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    flare.position.z = -0.58;
    flare.scale.setScalar(1.3);
    mesh.add(body, tip, flare);
    mesh.position.copy(origin);
    mesh.lookAt(origin.clone().add(dir));
    this.worldGroup.add(mesh);

    this.rockets.push({
      mesh,
      vel: dir.clone().normalize().multiplyScalar(68),
      age: 0,
      life: 4.5,
      damage,
      smokeTick: 0,
    });
    this.player.screenShake = Math.min(0.8, (this.player.screenShake || 0) + 0.25);
  }

  _damageHeli(dmg) {
    if (this.state !== 'active') return;
    this.hp = Math.max(0, this.hp - dmg);
    this._updateBar();
    if (!this._hitOnce) {
      this._hitOnce = true;
      if (this.onFirstHit) this.onFirstHit();
    }
    if (this.audio) this.audio.play('grenadeBoom', { pos: this.mesh.position });
    this.player.screenShake = Math.max(this.player.screenShake || 0, 0.55);
    this._spawnPuff(this.mesh.position, 0xffaa44, 5.5, 0.55);
    this._spawnPuff(this.mesh.position, 0x3a3532, 4.2, 2.2);

    if (this.hp <= 0) {
      this.state = 'crashing';
      this.crashTimer = 2.6;
      this.crashVel.set(9.5, -3.5, -4.0);
      this.el.classList.add('hidden');
      if (this.audio) this.audio.play('heliCrash', { pos: this.mesh.position });
    }
  }

  update(dt, { isSheltered = false, inSmoke = false } = {}) {
    this._t += dt;

    // Update smoke-trailing player rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      // Soft anti-air homing curve when aimed reasonably near the gunship!
      if (this.state === 'active' && this.mesh) {
        const toH = this.mesh.position.clone().sub(r.mesh.position);
        const dist = toH.length();
        const fwd = r.vel.clone().normalize();
        const dirToH = toH.normalize();
        if (fwd.dot(dirToH) > 0.72 || dist < 16) {
          const steered = fwd.lerp(dirToH, Math.min(1, dt * 4.2)).normalize();
          r.vel.copy(steered.multiplyScalar(74));
        }
        if (dist < 6.8) {
          this.worldGroup.remove(r.mesh);
          this.rockets.splice(i, 1);
          this._damageHeli(r.damage);
          continue;
        }
      }

      r.mesh.position.addScaledVector(r.vel, dt);
      r.mesh.lookAt(r.mesh.position.clone().add(r.vel));
      r.smokeTick -= dt;
      if (r.smokeTick <= 0) {
        r.smokeTick = 0.045;
        this._spawnPuff(r.mesh.position, 0xc8c6be, 0.85, 1.35);
      }
      const gy = this.heightAt(r.mesh.position.x, r.mesh.position.z);
      if (r.mesh.position.y <= gy || r.age >= r.life) {
        this._spawnPuff(r.mesh.position, 0xffaa44, 5.2, 0.55);
        this._spawnPuff(r.mesh.position, 0x45413d, 4.0, 2.2);
        if (this.audio) this.audio.play('grenadeBoom', { pos: r.mesh.position });
        if (this.onRocketImpact) this.onRocketImpact(r.mesh.position.clone(), 10.5, r.damage);
        this.worldGroup.remove(r.mesh);
        this.rockets.splice(i, 1);
      }
    }

    // Update smoke/explosion puffs
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.worldGroup.remove(p.sp);
        p.sp.material.dispose();
        this.puffs.splice(i, 1);
        continue;
      }
      const u = p.age / p.life;
      p.sp.position.y += p.vy * dt;
      p.sp.scale.addScalar(p.grow * dt);
      p.sp.material.opacity = 0.72 * (1 - u);
    }

    if (!this.mesh || this.state === 'idle' || this.state === 'destroyed') return;

    const { mainRotor, tailRotor, strobe } = this.mesh.userData;
    mainRotor.rotation.y += dt * (this.state === 'crashing' ? 12 : 24);
    tailRotor.rotation.x += dt * 34;
    strobe.material.opacity = Math.sin(this._t * 9) > 0 ? 0.95 : 0.1;

    if (this.state === 'active') {
      this.orbitAngle += dt * 0.28;
      const anchorZ = Math.max(-92, Math.min(-8, this.player.position.z - 22));
      this.centerZ += (anchorZ - this.centerZ) * dt * 0.5;
      const targetX = this.roadXFn(this.centerZ) + 27 + Math.sin(this.orbitAngle * 1.3) * 9;
      const targetZ = this.centerZ + Math.sin(this.orbitAngle) * 28;
      const targetY = this.heightAt(this.roadXFn(targetZ), targetZ) + 19.5 + Math.cos(this.orbitAngle * 2) * 2.5;

      this.mesh.position.x += (targetX - this.mesh.position.x) * Math.min(1, dt * 1.6);
      this.mesh.position.z += (targetZ - this.mesh.position.z) * Math.min(1, dt * 1.6);
      this.mesh.position.y += (targetY - this.mesh.position.y) * Math.min(1, dt * 1.4);

      this.mesh.lookAt(this.player.position.x, this.player.position.y + 1.5, this.player.position.z);
      this.mesh.rotateZ(Math.sin(this.orbitAngle) * 0.22); // Realistic banking tilt!

      // Rotor chop sound scaled by proximity
      this.chopTimer -= dt;
      if (this.chopTimer <= 0) {
        this.chopTimer = 0.145;
        if (this.audio) this.audio.play('heliChop', { pos: this.mesh.position });
      }

      // Damaged dark smoke trail
      if (this.hp < this.maxHp) {
        this.smokeTimer -= dt;
        if (this.smokeTimer <= 0) {
          this.smokeTimer = 0.08;
          this._spawnPuff(this.mesh.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0x2e2a28, 2.2, 2.0);
        }
      }

      // Occasional autocannon burst (blocked by smoke or culvert shelter!)
      this.fireTimer -= dt;
      if (this.fireTimer <= 0 && !isSheltered && !inSmoke && !this.player.dead) {
        this.fireTimer = 3.2 + Math.random() * 1.6;
        if (this.ballistics && this.mesh.userData.gun) {
          const from = new THREE.Vector3();
          this.mesh.userData.gun.getWorldPosition(from);
          const aim = this.player.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3.2, 0.8, (Math.random() - 0.5) * 3.2));
          const dir = aim.clone().sub(from).normalize();
          this.ballistics.fire({
            origin: from,
            visualOrigin: from,
            direction: dir,
            speed: 145,
            damage: 8,
            gravityScale: 0.12,
            owner: 'enemy',
            color: 0xff4632,
            effectiveRange: 120,
            maxDist: 160,
          });
          if (this.audio) this.audio.play('shotSlr', { pos: from });
        }
      }
    } else if (this.state === 'crashing') {
      this.crashTimer -= dt;
      this.crashVel.y -= 9.2 * dt;
      this.mesh.position.addScaledVector(this.crashVel, dt);
      this.mesh.rotation.y += dt * 4.5;
      this.mesh.rotation.z += dt * 1.6;
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = 0.06;
        this._spawnPuff(this.mesh.position, Math.random() > 0.4 ? 0x282422 : 0xff8828, 3.8, 2.5);
      }
      if (this.crashTimer <= 0) {
        this.state = 'destroyed';
        this._spawnPuff(this.mesh.position, 0xffaa33, 12.0, 0.85);
        this._spawnPuff(this.mesh.position, 0x332e2c, 9.5, 4.0);
        this.player.screenShake = Math.max(this.player.screenShake || 0, 0.9);
        this.worldGroup.remove(this.mesh);
        this.mesh = null;
        if (this.onDestroyed) this.onDestroyed();
      }
    }
  }

  dispose() {
    this.el.classList.add('hidden');
    for (const r of this.rockets) this.worldGroup.remove(r.mesh);
    this.rockets = [];
    for (const p of this.puffs) {
      this.worldGroup.remove(p.sp);
      p.sp.material.dispose();
    }
    this.puffs = [];
    if (this.mesh) {
      this.worldGroup.remove(this.mesh);
      this.mesh = null;
    }
    if (this.smokeTex) {
      this.smokeTex.dispose();
      this.smokeTex = null;
    }
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
  }
}
