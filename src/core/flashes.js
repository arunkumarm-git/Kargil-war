/* Brief light from muzzle flashes, blasts and flares.
   The number of lights is built into every shader, so adding one during play would stop the game while they
   all recompile. These few are always in the scene, dark until something borrows one. */
import { THREE } from './three-global.js';

const COUNT = 3;

/* How bright a fire is from one moment to the next: about 0.7 to 1.1, never in a steady beat. */
export const flicker = (time, seed = 0) => 0.9 + 0.08 * Math.sin(time * 9.7 + seed) + 0.07 * Math.sin(time * 15.1 + seed * 2.3) + 0.06 * Math.sin(time * 23.9 + seed * 0.7);

export class Flashes {
  constructor(scene) {
    this.slots = Array.from({ length: COUNT }, () => {
      const light = new THREE.PointLight(0xffffff, 0, 10, 2);
      scene.add(light);
      return { light, power: 0, left: 0, life: 1, holder: null };
    });
  }

  /* A flash that dies away over `life` seconds. power is in candela, range in metres.
     When all are busy it replaces the weakest, unless that one is still stronger. */
  flash(x, y, z, { color = 0xffa95c, power = 9, range = 10, life = 0.06 } = {}) {
    let slot = null;
    for (const s of this.slots) {
      if (!s.holder && (!slot || s.light.intensity < slot.light.intensity)) slot = s;
    }
    if (!slot || slot.light.intensity > power) return;
    this._set(slot, x, y, z, color, power, range);
    slot.left = slot.life = life;
  }

  /* A steady light, such as a flare: call it every frame with the same holder, and release it at the end. */
  hold(holder, x, y, z, { color = 0xffffff, power = 4, range = 20 } = {}) {
    let slot = this.slots.find((s) => s.holder === holder);
    if (!slot) {
      if (this.slots.filter((s) => s.holder).length >= COUNT - 1) return; // One stays free for gunfire
      slot = this.slots.reduce((a, b) => (!b.holder && (a.holder || b.light.intensity < a.light.intensity) ? b : a));
      slot.holder = holder;
    }
    this._set(slot, x, y, z, color, power, range);
  }

  release(holder) {
    for (const s of this.slots) {
      if (s.holder !== holder) continue;
      s.holder = null;
      s.left = s.light.intensity = 0;
    }
  }

  _set(slot, x, y, z, color, power, range) {
    slot.light.position.set(x, y, z);
    slot.light.color.set(color);
    slot.light.distance = range;
    slot.light.intensity = slot.power = power;
  }

  update(dt) {
    for (const s of this.slots) {
      if (s.holder || s.left <= 0) continue;
      s.left = Math.max(0, s.left - dt);
      s.light.intensity = s.power * (s.left / s.life) ** 2;
    }
  }

  clear() {
    for (const s of this.slots) {
      s.holder = null;
      s.left = s.light.intensity = 0;
    }
  }
}
