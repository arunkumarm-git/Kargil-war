/* Reusable Fixed Mountain Rope Climbing System (Ch 4 Point 5140 & Ch 5 Tiger Hill).
   - Builds braided hemp rope + iron anchor pitons + pulsing amber base ring.
   - [E] latches on; hold [W] to climb up / [S] to rappel down with smooth climb bob.
   - Safely dismounts Arjun cleanly onto flat top/bottom rock ledge (zero fall-through!). */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';

export class RopeClimbFeature {
  constructor(worldGroup, player, input, hud, audio) {
    this.worldGroup = worldGroup;
    this.player = player;
    this.input = input;
    this.hud = hud;
    this.audio = audio;

    this.ropes = []; // { id, bot, top, line, ring, progress }
    this.activeRope = null;
    this.progress = 0; // 0..1
    this.stepTick = 0;
    this.onTopReached = null;
    this._t = 0;
  }

  addRope({ id, bot, top, onReached = null }) {
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xb09668, roughness: 0.96 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.55, metalness: 0.72 });

    const dir = new THREE.Vector3().subVectors(top, bot);
    const len = dir.length();
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, len, 8), ropeMat);
    cyl.position.copy(bot).add(top).multiplyScalar(0.5);
    cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    this.worldGroup.add(cyl);

    // Top & bottom iron anchor pitons
    [bot, top].forEach((pt) => {
      const piton = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.28), ironMat);
      piton.position.set(pt.x, pt.y + 0.12, pt.z);
      this.worldGroup.add(piton);
    });

    // Pulsing amber base marker ring
    const ring = new THREE.Mesh(
      KargilGraphics.markerGeometry(1.35).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(), color: 0xffc668, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.position.set(bot.x, bot.y + 0.16, bot.z);
    this.worldGroup.add(ring);

    const entry = {
      id,
      bot: bot.clone(),
      top: top.clone(),
      cyl,
      ring,
      onReached,
      completed: false,
    };
    this.ropes.push(entry);
    return entry;
  }

  isClimbing() {
    return !!this.activeRope;
  }

  update(dt) {
    this._t += dt;
    for (const r of this.ropes) {
      r.ring.scale.setScalar(1 + Math.sin(this._t * 4.5) * 0.1);
    }

    if (this.activeRope) {
      const r = this.activeRope;
      const moveZ = this.input.getMoveAxes().z;
      const climbing = Math.abs(moveZ) > 0.1;

      if (climbing) {
        const climbSpeed = 0.24; // ~4.2s smooth vertical ascent
        this.progress = Math.max(0, Math.min(1, this.progress + moveZ * climbSpeed * dt));
        this.stepTick -= dt;
        if (this.stepTick <= 0) {
          this.stepTick = 0.42;
          if (this.audio) this.audio.play('ropeGrab');
        }
      }

      // Interpolate player smoothly along cliff rope with subtle sway
      this.player.position.lerpVectors(r.bot, r.top, this.progress);
      this.player.position.y += 0.22 + (climbing ? Math.sin(this._t * 9.0) * 0.08 : 0);
      this.player.velocity.set(0, 0, 0);
      this.player.grounded = true;
      this.player.canShoot = false;

      if (this.progress >= 0.99) {
        // Safely dismount slightly past top piton onto flat rock terrace!
        this.player.position.set(r.top.x, r.top.y + 0.15, r.top.z - 2.2);
        this.player.canShoot = true;
        if (!r.completed) {
          r.completed = true;
          r.ring.visible = false;
          if (r.onReached) r.onReached();
        }
        this.activeRope = null;
        this.audio?.play('vault');
        return '';
      }
      if (this.input.consumeJustPressed('KeyE') || (this.progress <= 0.01 && moveZ < -0.2)) {
        this.player.position.set(r.bot.x, r.bot.y + 0.1, r.bot.z + 1.4);
        this.player.canShoot = true;
        this.activeRope = null;
        return '';
      }
      return `Climbing rope ${Math.round(this.progress * 100)}% · Hold [W] up / [S] down / [E] drop`;
    }

    // Check near any rope bottom anchor to latch on
    for (const r of this.ropes) {
      const d = Math.hypot(this.player.position.x - r.bot.x, this.player.position.z - r.bot.z);
      if (d < 3.4) {
        if (this.input.consumeJustPressed('KeyE')) {
          this.activeRope = r;
          this.progress = 0.04;
          this.player.crouchToggled = false;
          this.player.proneToggled = false;
          this.player.crouching = false;
          this.player.prone = false;
          this.player.canShoot = false;
          this.audio?.play('ropeGrab');
          this.hud.showToast('Hold [W] to climb the assault rope!', 2.2);
          return '';
        }
        return '[E] Climb Fixed Assault Rope';
      }
    }
    return '';
  }

  dispose() {
    this.activeRope = null;
    this.player.canShoot = true;
    for (const r of this.ropes) {
      this.worldGroup.remove(r.cyl, r.ring);
      r.cyl.geometry.dispose();
      r.ring.geometry.dispose();
      r.ring.material.dispose();
    }
    this.ropes = [];
  }
}
