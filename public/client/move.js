// Moving the player: keys and sticks into the shared physics step.
import { MAP, PLAYER, WEAPONS, BOOST } from '../map.js';
import { stepPlayer, CROUCH, PACE, touchPad } from '../physics.js';
import { play } from '../audio.js';
import { touch } from '../touch.js';
import { pad as gpad } from '../gamepad.js';
import { shared } from './state.js';
import { me, boosted, held } from './player.js';
import { PADS, solids, padObjs } from './world.js';
import './viewmodel.js'; // loaded first

const RUNG = 0.42; // metres between two rungs that are heard
// ================= Collision / movement =================
function physics(dt, controls) {
  const def = WEAPONS[me.w];
  let fwd = 0, side = 0, sneak = false, jump = false, gait = 1;
  const wantCrouch = controls && (held('crouch') || held('crouch2') || me.crouchToggle);
  if (controls) {
    fwd = (held('forward') ? 1 : 0) - (held('back') ? 1 : 0) + touch.move.y + gpad.move.y;
    side = (held('right') ? 1 : 0) - (held('left') ? 1 : 0) + touch.move.x + gpad.move.x;
    sneak = held('walk') || gpad.walk; // a phone has no key for it: a stick pushed part of the way walks just as quietly
    jump = held('jump') || me.jumpQueued;
    // people are slower sideways and slower still walking backwards
    const n = Math.hypot(fwd, side);
    if (n > 0) gait = fwd < 0 ? 1 - 0.2 * (-fwd / n) - 0.06 * Math.abs(side / n) : 1 - 0.08 * Math.abs(side / n);
  }
  me.jumpQueued = false;
  if (jump && me.crouchToggle) me.crouchToggle = false; // jumping stands up
  const mag = Math.min(1, Math.hypot(fwd, side));
  // a run unless told otherwise; the silent walk, the crouch and the sights blend into the pace instead of switching it
  const stance = me.crouch ? CROUCH.speedMul : sneak ? PACE.walk : shared.aiming ? PACE.run * 0.55 : PACE.run;
  const pace = def.speedMul * stance * gait;
  me.pace += (pace - me.pace) * (1 - Math.exp(-9 * dt));
  const speed = PLAYER.speed * me.pace * mag * (boosted('haste') ? BOOST.speed : 1);
  const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  let wx = -sin * fwd + cos * side, wz = -cos * fwd - sin * side;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }

  const pad = touchPad(me, PADS);
  if (pad) {
    padObjs[PADS.indexOf(pad)].hit = performance.now();
    play('pad', { vol: 0.8 });
    me.crouchToggle = false;
  }
  // sneak: the quiet-walk key; on a ladder it means climbing slowly and without a sound
  stepPlayer(me, { wx, wz, speed, jump, crouch: wantCrouch, jumpV: boosted('jump') ? BOOST.jump : 0, sneak }, dt, solids);
  // a ladder rings under the boots, a rung at a time, unless it is climbed slowly with the quiet-walk key
  if (me.climb) {
    if (me.rungY === undefined) me.rungY = me.pos.y;
    else if (Math.abs(me.pos.y - me.rungY) >= RUNG) { me.rungY = me.pos.y; if (!sneak) play('ladder', { vol: 0.8 }); }
  } else me.rungY = undefined;
  if (me.pos.y < -30) { me.pos.set(...MAP.spawns[0]); me.vel.set(0, 0, 0); }

}

export { physics, RUNG };
