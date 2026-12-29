// Shared movement and grenade physics: the client predicts its own player with it,
// the server runs bots and grenades with exactly the same code.

import { PLAYER, NADE, WEAPONS } from './map.js';

// How fast a player moves, as a share of PLAYER.speed (times the weapon's own speedMul):
// a run when no key is held, a slow silent walk (Shift), and slower still crouched (Ctrl).
export const PACE = { run: 1.2, walk: 0.62 };
export const CROUCH = { height: 1.2, eye: 1.0, speedMul: 0.42 };
// Are these steps heard? Not crouched ones, and not ones slower than a walk with the weapon in hand:
// the limit sits between the walk and the run. The player's own game, everybody else's and the bots all ask here.
export const QUIET = 0.8;
export const loud = (speed, w, crouch = false) => !crouch && speed > PLAYER.speed * (WEAPONS[w]?.speedMul || 1) * QUIET;
export const STEP = 0.55;
// Crouching in the air pulls the legs up by this much: a jump with a crouch gets onto the edge of
// something a plain jump only bumps into, and through a window. The legs come down on landing.
export const TUCK = 0.3;
// A ladder is a thin solid on a wall with `ladder: { ax, dir }` (dir: which way the wall faces).
// Push into it to climb, crouch to go down, keep still to hang; `sneak` in the input halves the speed.
export const LADDER = { speed: 3.2, sneak: 1.6, reach: 0.08 };
export function ladderAt(solids, p, h = PLAYER.height) {
  const r = R + LADDER.reach;
  for (const b of solids) {
    if (b.ladder && p.x + r > b.minX && p.x - r < b.maxX && p.z + r > b.minZ && p.z - r < b.maxZ && p.y + h > b.minY && p.y < b.maxY + 0.02) return b;
  }
  return null;
}
const R = PLAYER.radius;

export function hitWorld(solids, x, y, z, h = PLAYER.height) {
  for (const b of solids) {
    if (x + R > b.minX && x - R < b.maxX && z + R > b.minZ && z - R < b.maxZ && y + h > b.minY && y < b.maxY) return b;
  }
  return null;
}

// If the player ended up inside something (a door swung onto them, lag, a bad spawn),
// move them out the shortest way: up onto a low box, otherwise sideways out of it.
export function unstick(s, solids, h = PLAYER.height) {
  const p = s.pos;
  for (let iter = 0; iter < 6; iter++) {
    const b = hitWorld(solids, p.x, p.y, p.z, h);
    if (!b) return iter > 0;
    if (b.ground || (b.maxY - p.y <= STEP && !hitWorld(solids, p.x, b.maxY, p.z, h))) {
      p.y = b.maxY;
      continue;
    }
    const pushes = [
      ['x', b.minX - R - 0.02 - p.x], ['x', b.maxX + R + 0.02 - p.x],
      ['z', b.minZ - R - 0.02 - p.z], ['z', b.maxZ + R + 0.02 - p.z],
    ].sort((a, c) => Math.abs(a[1]) - Math.abs(c[1]));
    let freed = false;
    for (const [ax, d] of pushes) {
      p[ax] += d;
      if (!hitWorld(solids, p.x, p.y, p.z, h)) { freed = true; break; }
      p[ax] -= d;
    }
    // Still blocked by something else: leave this box anyway and try again
    if (!freed) p[pushes[0][0]] += pushes[0][1];
  }
  return true;
}

// Is only a beam over a window in the way (so that ducking gets the body through)?
// any: whichever way the body goes (at the top of a ladder); otherwise only from the room outwards.
function leapsOut(solids, p, axis, amount, any) {
  let beam = false;
  for (const b of solids) {
    if (!(p.x + R > b.minX && p.x - R < b.maxX && p.z + R > b.minZ && p.z - R < b.maxZ && p.y + PLAYER.height > b.minY && p.y < b.maxY)) continue;
    if (p.y + CROUCH.height > b.minY) return false; // it would stop a crouched body too
    if (!b.leap || b.leap.ax !== axis || (!any && amount * b.leap.dir <= 0)) return false;
    beam = true;
  }
  return beam;
}

// Jump pads (MAP.pads): { x, y, z, v }. Standing on one throws you with velocity v; until you land
// the flight is left alone (s.fly), with only a little steering, so the pad always delivers you.
export const PAD_R = 0.8;
export function touchPad(s, pads) {
  if (!pads || !s.onGround) return null;
  const p = s.pos;
  for (const d of pads) {
    if (Math.abs(p.x - d.x) > PAD_R || Math.abs(p.z - d.z) > PAD_R || Math.abs(p.y - d.y) > 0.3) continue;
    s.vel.x = d.v[0]; s.vel.y = d.v[1]; s.vel.z = d.v[2];
    s.onGround = false; s.fly = true; s.crouch = false;
    return d;
  }
  return null;
}

// s: { pos: {x,y,z}, vel: {x,y,z}, onGround, crouch }
// inp: { wx, wz (unit direction or 0), speed, jump, crouch, jumpV (optional: a stronger jump) }
export function stepPlayer(s, inp, dt, solids) {
  if (inp.crouch) s.crouch = true;
  else if (s.crouch && !hitWorld(solids, s.pos.x, s.pos.y, s.pos.z, PLAYER.height)) s.crouch = false;
  let h = s.crouch ? CROUCH.height : PLAYER.height;
  const p = s.pos, v = s.vel;
  // in the air with the legs up and a ledge right under them: the legs come down onto it (see TUCK)
  if (s.crouch && !s.onGround) {
    const b = hitWorld(solids, p.x, p.y, p.z, h);
    if (b && b.maxY - p.y <= TUCK + 0.02 && !hitWorld(solids, p.x, b.maxY, p.z, h)) { p.y = b.maxY; v.y = 0; s.onGround = true; }
  }
  unstick(s, solids, h);

  // on a ladder: up while pushing into the wall (no higher than its top), down with crouch, still otherwise;
  // pushing away from it, or jumping, lets go
  const lad = s.fly ? null : ladderAt(solids, p, h);
  let climb = 0; // the speed up the ladder, or false
  if (lad) {
    const into = -(lad.ladder.ax === 'x' ? inp.wx : inp.wz) * lad.ladder.dir * (inp.speed > 0.5 ? 1 : 0);
    const pace = inp.sneak ? LADDER.sneak : LADDER.speed;
    if (into > 0.3) climb = p.y < lad.maxY ? Math.min(pace, (lad.maxY - p.y) / dt + 0.5) : 0;
    else if (inp.crouch && !s.onGround) climb = -pace;
    else if (into > -0.3 && !s.onGround && !inp.jump) climb = 0;
    else climb = false;
  } else climb = false;
  const onLadder = climb !== false;
  if (onLadder && !s.onGround) { // hands on the rungs: nobody climbs crouched, unless the top is a window too low to stand in
    s.crouch = !!s.crouch && !!hitWorld(solids, p.x, p.y, p.z, PLAYER.height);
    h = s.crouch ? CROUCH.height : PLAYER.height;
  }
  s.climb = onLadder && !(s.onGround && climb <= 0) ? lad : null;

  // a person needs a couple of steps to get up to speed and stops a little quicker
  const faster = Math.hypot(inp.wx, inp.wz) * inp.speed > Math.hypot(v.x, v.z) + 0.1;
  if (s.fly && !s.onGround) { // thrown by a jump pad
    v.x += inp.wx * 1.5 * dt; v.z += inp.wz * 1.5 * dt;
  } else {
    s.fly = false;
    const accel = s.onGround || s.climb ? (faster ? 7.5 : 10) : 3;
    v.x += (inp.wx * inp.speed - v.x) * (1 - Math.exp(-accel * dt));
    v.z += (inp.wz * inp.speed - v.z) * (1 - Math.exp(-accel * dt));
  }
  if (s.onGround && inp.jump && !s.crouch) { v.y = inp.jumpV || 8; s.onGround = false; }
  const walked = s.onGround;
  if (s.climb) v.y = climb;
  const vy0 = v.y;
  if (!s.climb) v.y = Math.max(v.y - 24 * dt, -40);
  // legs pulled up while crouched in the air (not on a ladder)
  let lift = s.crouch && !walked && !s.climb ? TUCK : 0;
  const hit = () => hitWorld(solids, p.x, p.y + lift, p.z, h - lift);

  const moveH = (axis, amount) => {
    p[axis] += amount;
    if (!hit()) return;
    // leaping out of a window: in the air, heading outside, and only the beam over the window is in
    // the way (see `leap` in map.js): the head goes down and the jump carries on.
    // The same at the top of a ladder that ends at a window, whichever way the window faces.
    if (!s.onGround && !s.crouch && leapsOut(solids, p, axis, amount, !!s.climb)) { s.crouch = true; h = CROUCH.height; return; }
    if (s.onGround) { // step up stairs / small ledges
      p.y += STEP;
      if (!hit()) {
        p.y -= STEP;
        const b = hit();
        if (b) p.y = b.maxY;
        return;
      }
      p.y -= STEP;
    }
    p[axis] -= amount;
    v[axis] = 0;
  };
  const moveV = (amount) => {
    p.y += amount;
    const b = hit();
    if (!b) return;
    if (amount < 0) {
      if (v.y < -6.5) { s.landed = -v.y; v.x *= 0.7; v.z *= 0.7; } // the knees take the landing and it costs some speed
      p.y = b.maxY; s.onGround = true; lift = 0; // the legs come down onto it
    } else {
      // a hair below the ceiling: exactly under it, rounding can count as inside it, and the player was thrown out sideways.
      // A ceiling can be two boxes one on the other (a roof and its plaster): go under the lowest of them.
      for (let c = b, k = 0; c && k < 4; c = hit(), k++) p.y = Math.min(p.y, c.minY - h - 0.001);
    }
    v.y = 0;
  };

  // the height moved is the average of the speed before and after gravity: a jump is as high at 30 frames a second as at 144
  const dx = v.x * dt, dy = (vy0 + v.y) / 2 * dt, dz = v.z * dt;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.2));
  s.onGround = false;
  for (let i = 0; i < steps; i++) {
    moveV(dy / steps);
    moveH('x', dx / steps);
    moveH('z', dz / steps);
  }
  if (s.onGround && !hitWorld(solids, p.x, p.y - 0.05, p.z, h)) s.onGround = false;
  // walking down stairs or off a kerb: the foot reaches for the next step instead of a tiny fall
  if (walked && !s.onGround && v.y <= 0) {
    let top = -Infinity;
    for (const b of solids) if (p.x + R > b.minX && p.x - R < b.maxX && p.z + R > b.minZ && p.z - R < b.maxZ && b.maxY <= p.y + 0.001 && b.maxY > top) top = b.maxY;
    if (p.y - top <= STEP) { p.y = top; v.y = 0; s.onGround = true; }
  }
}

function nadeCollides(solids, x, y, z) {
  const r = NADE.radius;
  for (const b of solids) {
    if (x + r > b.minX && x - r < b.maxX && y + r > b.minY && y - r < b.maxY && z + r > b.minZ && z - r < b.maxZ) return true;
  }
  return false;
}
// n: { p: [x,y,z], v: [x,y,z] }. Returns the impact speed of the hardest bounce (0 if none).
export function stepNade(n, dt, solids) {
  let impact = 0;
  n.v[1] -= NADE.gravity * dt;
  for (let axis = 0; axis < 3; axis++) {
    const prev = n.p[axis];
    n.p[axis] += n.v[axis] * dt;
    if (nadeCollides(solids, n.p[0], n.p[1], n.p[2])) {
      n.p[axis] = prev;
      impact = Math.max(impact, Math.abs(n.v[axis]));
      n.v[axis] *= -NADE.bounce;
      for (let k = 0; k < 3; k++) if (k !== axis) n.v[k] *= NADE.friction;
    }
  }
  return impact;
}
