/* What a man on guard at night notices, as plain numbers.
   Sight depends on how far off somebody is, whether the guard faces him, how low he is, whether he moves and
   whether a light falls on him. Hearing depends on distance and noise only, so it also works behind his back.
   Rates are per second: at 1 he is sure after one second. */
const REACH = { stand: 90, crouch: 18, prone: 13 }; // Metres at which he makes out a moving man in the dark
const STILL = 0.75; // Of that reach, for a man who keeps still
const LIT_MOVING = { stand: 0.54, crouch: 0.28, prone: 0.12 }; // Under a flare, at any distance
const LIT_STILL = { stand: 0.24, crouch: 0.02, prone: 0 };
const FRONT = 1.0; // Radians either side in which he sees clearly
const EDGE = 1.75; // and beyond which he sees nothing
const EARSHOT = 45; // Metres at which he hears the loudest noise a man on foot makes
export const HEARD_MOST = 0.7; // A noise alone never makes him sure

/* How far a point is from straight ahead of him, 0 to PI. yaw 0 looks along +Z. */
export function offFront(yaw, dx, dz) {
  const a = Math.atan2(dx, dz) - yaw;
  return Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
}

const cone = (off) => Math.max(0, Math.min(1, (EDGE - off) / (EDGE - FRONT)));

export function sightRate({ away, off, stance, moving, lit }) {
  const view = cone(off);
  if (view === 0) return 0;
  const reach = REACH[stance] * (moving ? 1 : STILL);
  const dark = away < reach ? 0.12 + 2.2 * (1 - away / reach) ** 2 : 0;
  return Math.max(dark, lit ? (moving ? LIT_MOVING : LIT_STILL)[stance] : 0) * view;
}

/* noise: 0 to 1, as on the bar. */
export function hearingRate({ away, noise }) {
  const reach = EARSHOT * noise * noise;
  return away < reach ? 0.25 + 0.9 * (1 - away / reach) : 0;
}
