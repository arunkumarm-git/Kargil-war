/* Reusable Carry-the-Wounded Feature Module (used in Ch 1 rescue & Ch 2 convoy driver!).
   - Spawns/tracks a downed ally with a pulsing amber rescue ring.
   - [E] picks up / sets down the wounded soldier across Arjun's shoulders.
   - Slows movement, blocks sprint/prone, allows Smoke [T] while carrying!
   - Restores cleanly from checkpoints. */
import { THREE } from '../core/three-global.js';
import { KargilGraphics } from '../kargil-graphics.js';

export class CarryFeature {
  constructor(worldGroup, player, input, hud, audio) {
    this.worldGroup = worldGroup;
    this.player = player;
    this.input = input;
    this.hud = hud;
    this.audio = audio;

    this.active = false;
    this.carrying = false;
    this.requireBandage = false;
    this.bandaged = true;
    this.bandageDuration = 2.0;
    this.bandageProgress = 0;
    this.bandaging = false;
    this.onBandaged = null;
    this.woundedMesh = null;
    this.woundedPos = new THREE.Vector3();
    this.ring = null;
    this.label = 'Wounded Soldier';
    this.onPickedUp = null;
    this.onDropped = null;
    this.onDelivered = null;
    this.dropoffPos = null;
    this.dropoffRadius = 5.0;
    this._t = 0;
  }

  start({
    mesh,
    pos,
    label = 'Havildar Thapa',
    dropoffPos = null,
    dropoffRadius = 5.5,
    requireBandage = false,
    bandageDuration = 2.0,
    onBandaged = null,
    onPickedUp = null,
    onDelivered = null,
  }) {
    this.clearRing();
    this.active = true;
    this.carrying = false;
    this.requireBandage = !!requireBandage;
    this.bandaged = !requireBandage;
    this.bandageDuration = bandageDuration;
    this.bandageProgress = 0;
    this.bandaging = false;
    this.onBandaged = onBandaged;
    this.woundedMesh = mesh;
    this.woundedPos.copy(pos);
    this.label = label;
    this.dropoffPos = dropoffPos ? dropoffPos.clone() : null;
    this.dropoffRadius = dropoffRadius;
    this.onPickedUp = onPickedUp;
    this.onDelivered = onDelivered;

    if (this.woundedMesh) {
      this.woundedMesh.position.copy(this.woundedPos);
      this.woundedMesh.rotation.set(0, 0, 0);
      this.woundedMesh.userData.setPose('wounded', 0, 0.1);
    }

    this.ring = new THREE.Mesh(
      KargilGraphics.markerGeometry(1.4),
      new THREE.MeshBasicMaterial({ map: KargilGraphics.markerTexture(),
        color: 0xffb84d,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(this.woundedPos.x, this.woundedPos.y + 0.14, this.woundedPos.z);
    this.worldGroup.add(this.ring);
  }

  clearRing() {
    if (this.ring) {
      this.worldGroup.remove(this.ring);
      this.ring.geometry.dispose();
      this.ring.material.dispose();
      this.ring = null;
    }
  }

  _pickUp() {
    this.carrying = true;
    this.player.carrying = true;
    this.player.crouchToggled = false;
    this.player.proneToggled = false;
    this.player.crouching = false;
    this.player.prone = false;
    if (this.ring) this.ring.visible = false;

    // Attach wounded soldier horizontally across Arjun's shoulders!
    if (this.woundedMesh) {
      this.player.mesh.add(this.woundedMesh);
      if (this.woundedMesh.userData.rig) {
        // The rig has its own carried pose, authored in the carrier's space
        this.player.mesh.userData.carrying = true;
        this.woundedMesh.position.set(0, 0, 0);
        this.woundedMesh.rotation.set(0, 0, 0);
      } else {
        this.woundedMesh.position.set(0.08, 1.36, -0.22);
        this.woundedMesh.rotation.set(0.1, Math.PI * 0.5, Math.PI * 0.45);
      }
      this.woundedMesh.userData.setPose('wounded', 0, 0.1);
    }
    this.audio.play('vault');
    this.hud.showToast(`Carrying ${this.label} — Smoke [T] still works!`, 3.0);
    if (this.onPickedUp) this.onPickedUp();
  }

  dropAtPlayer(heightAt) {
    if (!this.carrying) return;
    this.carrying = false;
    this.player.carrying = false;
    this.player.mesh.userData.carrying = false;
    const fx = this.player.position.x - Math.sin(this.player.yaw) * 0.85;
    const fz = this.player.position.z - Math.cos(this.player.yaw) * 0.85;
    const fy = heightAt ? heightAt(fx, fz) : this.player.position.y;
    this.woundedPos.set(fx, fy, fz);

    if (this.woundedMesh) {
      this.worldGroup.add(this.woundedMesh);
      this.woundedMesh.position.copy(this.woundedPos);
      this.woundedMesh.rotation.set(0, this.player.yaw, 0);
      this.woundedMesh.userData.setPose('wounded', 0, 0.1);
    }
    if (this.ring) {
      this.ring.position.set(fx, fy + 0.14, fz);
      this.ring.visible = true;
    }
    this.audio.step(fx, fy, fz, { own: true });
  }

  complete() {
    this.active = false;
    this.carrying = false;
    this.bandaging = false;
    this.player.carrying = false;
    this.player.mesh.userData.carrying = false;
    this.clearRing();
    if (this.woundedMesh && this.woundedMesh.parent === this.player.mesh) {
      this.worldGroup.add(this.woundedMesh);
    }
  }

  update(dt, heightAt) {
    if (!this.active) return '';
    this._t += dt;

    if (this.woundedMesh) {
      this.woundedMesh.userData.setPose('wounded', this._t, dt);
    }

    if (!this.carrying) {
      if (this.ring) {
        const s = 1 + Math.sin(this._t * 4.5) * 0.1;
        this.ring.scale.set(s, s, 1);
      }
      const dist = Math.hypot(
        this.player.position.x - this.woundedPos.x,
        this.player.position.z - this.woundedPos.z
      );
      if (dist < 3.6) {
        // Optional 2-second field bandage beat before lifting (reusable for Ch 4 medic!)
        if (this.requireBandage && !this.bandaged) {
          if (this.input.isDown('KeyE')) {
            if (!this.bandaging) {
              this.bandaging = true;
              this.audio.play('bandage');
            }
            this.bandageProgress = Math.min(1, this.bandageProgress + dt / this.bandageDuration);
            const pct = Math.round(this.bandageProgress * 100);
            if (this.bandageProgress >= 1) {
              this.bandaged = true;
              this.bandaging = false;
              this.audio.play('pickup');
              if (this.onBandaged) this.onBandaged();
              this._pickUp();
              return '';
            }
            return `Bandaging ${this.label}… ${pct}% (Keep holding [E])`;
          } else {
            this.bandaging = false;
            this.bandageProgress = Math.max(0, this.bandageProgress - dt * 0.25);
            return this.bandageProgress > 0.05
              ? `Hold [E] to finish field bandage (${Math.round(this.bandageProgress * 100)}%)`
              : `Hold [E] (2s) to bandage & carry ${this.label}`;
          }
        }

        if (this.input.consumeJustPressed('KeyE')) {
          this._pickUp();
          return '';
        }
        return `[E] Carry wounded ${this.label}`;
      }
      this.bandaging = false;
      return '';
    }

    // Carrying! Allow optional set-down with E to fight flankers, or auto-deliver at dropoff!
    if (this.dropoffPos) {
      const dd = Math.hypot(
        this.player.position.x - this.dropoffPos.x,
        this.player.position.z - this.dropoffPos.z
      );
      if (dd <= this.dropoffRadius) {
        this.complete();
        if (this.onDelivered) this.onDelivered();
        return '';
      }
    }

    if (this.input.consumeJustPressed('KeyE')) {
      this.dropAtPlayer(heightAt);
      return '';
    }
    return `[E] Set ${this.label} down briefly to fight`;
  }

  dispose() {
    this.complete();
    this.woundedMesh = null;
  }
}
