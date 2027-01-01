/* A parachute flare: it hangs over the slope, sinks slowly and lights up everything below it. */
import { THREE } from '../core/three-global.js';

const WHITE = [26, 23, 17]; // Light given off: red, green, blue
const HEIGHT = 31; // Metres above the ground when it opens
const { smoothstep } = THREE.MathUtils;

export class ParachuteFlare {
  /* Make it in the chapter's init: lights must not be added during play.
     strength: in candela. 900 lights the ground under it rather more brightly than the moon does. */
  constructor(world, combat, audio, heightAt, { strength = 900, reach = 130 } = {}) {
    this.particles = combat.particles;
    this.audio = audio;
    this.heightAt = heightAt;
    this.strength = strength;
    this.light = new THREE.PointLight(0xffe6b0, 0, reach);
    world.add(this.light);
    this.pos = new THREE.Vector3();
    this.t = 0; // Seconds since it opened
    this.seconds = 0; // How long it burns
    this.burning = false;
    this.lit = false; // Bright enough to be seen by
  }

  burn(x, z, seconds = 9) {
    this.pos.set(x, this.heightAt(x, z) + HEIGHT, z);
    this.t = this.puff = 0;
    this.seconds = seconds;
    this.burning = true;
    this.audio.play('illuminationFlare');
  }

  out() {
    this.burning = this.lit = false;
    this.light.intensity = 0;
  }

  update(dt) {
    if (!this.burning) return;
    this.t += dt;
    if (this.t >= this.seconds) {
      this.out();
      return;
    }
    const { pos, t, seconds } = this;
    pos.y -= 1.4 * dt;
    const glow = smoothstep(t, 0, 0.7) * (1 - smoothstep(t, seconds - 1.8, seconds)) * (0.95 + 0.05 * Math.sin(t * 31));
    this.particles.glow(pos.x, pos.y, pos.z, 2.6, WHITE, glow);
    this.puff -= dt;
    if (this.puff <= 0) {
      this.puff = 0.12;
      this.particles.trail(pos.x, pos.y + 0.6, pos.z, { colour: 0xc9c6bd, alpha: 0.22, size: 0.3, life: 2.6 });
    }
    this.light.position.copy(pos);
    this.light.intensity = this.strength * glow;
    this.lit = glow > 0.3;
  }
}
