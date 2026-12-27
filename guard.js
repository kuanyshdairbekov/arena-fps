// What the server will not take on trust from a connection.
//
// 1. Movement. A player's own device moves them and reports where they are; that keeps the game
//    smooth on a bad connection, but a rewritten client could report anything. So each reported
//    position is checked against what the game's own movement (public/physics.js) can do:
//      - inside the map;
//      - no faster over the ground than a run with the weapon in hand: a knife is quick, a sniper
//        rifle slow (a boost or a jump pad raises the limit while it lasts);
//      - no higher than a jump from the last place the player stood would carry them;
//        (a ladder counts as standing all the way up it);
//      - not through a wall on the way there.
//    Phones on a poor network deliver positions late and in bunches, so every limit has slack for
//    about a second and a half of delay. A refused position is simply not used; if the device keeps
//    insisting, it is told where the server has the player (`fix`) and carries on from there.
//
// 2. Flooding: how many messages one connection may send (see createGate).

import { PLAYER, WEAPONS, BOOST } from './public/map.js';
import { CROUCH, PAD_R, PACE } from './public/physics.js';

// Numbers of stepPlayer: gravity, fastest fall, the jump; and the fastest pace on foot, the run
const GRAVITY = 24, MAX_FALL = 40, JUMP_V = 8, SPRINT = PACE.run;
const TOP_MUL = Math.max(...Object.values(WEAPONS).map((w) => w.speedMul || 1));
const TOP_PACE = TOP_MUL * SPRINT;
const mulOf = (w) => WEAPONS[w]?.speedMul || TOP_MUL;
const SWITCH_MS = 1200; // a weapon put away still sets the pace for this long: the news of the switch and the positions travel apart
const FIRED_MS = 600;   // whoever has just fired a gun is holding that gun, whatever they say

const SLACK_S = 1.5;   // how much late movement may arrive at once
const AIR_SLACK_S = 1.25; // how late the top of a jump may be reported
const HEAD_ROOM = 0.7; // a stair step, rounding, a little luck
const THIN = 0.05;     // the body is checked as a thin post: a real one never gets this close to a wall
const EDGE = 4;       // the outer walls are thick and can be stood on
const FIX_AFTER_MS = 400, FIX_EVERY_MS = 1000;
const LOST_FIXES = 4, LOST_MS = 8000;

// MAP: the map; solids: its boxes and door leaves (the live objects: doors move); lifts: MAP.lifts
export function createMoveCheck(MAP, solids, lifts = []) {
  const pads = MAP.pads || [];
  const B = MAP.bounds;
  let top = 0;
  for (const b of MAP.boxes) top = Math.max(top, b.maxY);
  const ceiling = top + 14; // the strongest pad throws about 5.5 m up

  // Is the middle of the body inside something solid? Feet and the top of the head are left out,
  // so steps, kerbs and a ceiling touched in a jump do not count.
  function blocked(x, y, z, h) {
    const lo = y + 0.62, hi = y + h - 0.15;
    for (const b of solids) {
      if (x + THIN > b.minX && x - THIN < b.maxX && z + THIN > b.minZ && z - THIN < b.maxZ && hi > b.minY && lo < b.maxY) return true;
    }
    return false;
  }
  function crosses(a, q, h) {
    const d = Math.hypot(q[0] - a[0], q[1] - a[1], q[2] - a[2]);
    const n = Math.max(1, Math.ceil(d / 0.1));
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      if (blocked(a[0] + (q[0] - a[0]) * k, a[1] + (q[1] - a[1]) * k, a[2] + (q[2] - a[2]) * k, h)) return true;
    }
    return false;
  }
  // The height of what the player stands on, or null in the air. Someone who keeps jumping touches
  // the ground between two reports, so a surface up to half a metre under the feet counts.
  // (A lift counts anywhere along its trip: the two ends see it at slightly different heights.)
  function footing(x, y, z) {
    const R = PLAYER.radius + 0.1;
    for (const l of lifts) {
      if (Math.abs(x - l.x) < l.half + R && Math.abs(z - l.z) < l.half + R && y > l.y0 - 0.3 && y < l.y1 + 0.3) return y;
    }
    // a ladder carries too: every rung is something to stand on
    for (const b of solids) {
      if (b.ladder && x + R > b.minX && x - R < b.maxX && z + R > b.minZ && z - R < b.maxZ && y > b.minY - 0.3 && y < b.maxY + 0.3) return y;
    }
    let top = null;
    for (const b of solids) {
      if (x + R > b.minX && x - R < b.maxX && z + R > b.minZ && z - R < b.maxZ && b.maxY < y + 0.08 && b.maxY > y - 0.5 && (top === null || b.maxY > top)) top = b.maxY;
    }
    return top;
  }
  const padAt = (x, y, z) => pads.find((d) => Math.abs(x - d.x) < PAD_R + 0.6 && Math.abs(z - d.z) < PAD_R + 0.6 && Math.abs(y - d.y) < 0.6);

  // Height gained s seconds after leaving the ground at speed v (falls no faster than MAX_FALL)
  function rise(v, s) {
    const sT = (v + MAX_FALL) / GRAVITY;
    return s <= sT ? v * s - GRAVITY / 2 * s * s : v * sT - GRAVITY / 2 * sT * sT - MAX_FALL * (s - sT);
  }

  // Start over from where the server has the player (a respawn, a correction)
  function reset(p, now) {
    p.mv = {
      t: now, run: PLAYER.speed * TOP_PACE * SLACK_S, // metres over the ground the player may cover right now
      mul: 0, mulAt: 0,                                 // the fastest thing lately in hand (see paceOf)
      gy: p.p[1], gt: now, gv: JUMP_V,                  // where and when they last stood, and how hard they can leave it
      padUntil: 0, padRun: 0, padUp: 0,
      badAt: 0, fixAt: 0, fixes: 0, fixFrom: 0,
    };
  }

  // How fast the player may run: a run with what they hold (p.w), or with what they held a moment ago.
  function paceOf(p, m, now) {
    let mul = mulOf(p.w);
    if (now - (p.shotAt || 0) < FIRED_MS && p.shotW) mul = Math.min(mul, mulOf(p.shotW));
    if (mul >= m.mul || now - m.mulAt > SWITCH_MS) { m.mul = mul; m.mulAt = now; }
    return m.mul * SPRINT;
  }

  // May the player be at q now? If yes, the caller moves them there.
  function accept(p, q, crouch, now) {
    const m = p.mv;
    if (!m) return false;
    const [x, y, z] = q, a = p.p;
    const h = crouch ? CROUCH.height : PLAYER.height;

    // over the ground: the allowance refills with time and is spent by distance
    const onPad = now < m.padUntil;
    const hasted = p.fx.haste > now - 1500;
    const pace = PLAYER.speed * paceOf(p, m, now);
    const speed = (onPad ? Math.max(m.padRun, pace) : pace) * (hasted ? BOOST.speed : 1) * 1.15 + 0.5;
    m.run = Math.min(speed * SLACK_S, m.run + speed * Math.max(0, now - m.t) / 1000);
    m.t = now;

    if (!(x >= B.minX - EDGE && x <= B.maxX + EDGE && z >= B.minZ - EDGE && z <= B.maxZ + EDGE && y >= -36 && y <= ceiling)) return false;

    // fell out of the world: the game itself puts the player back at the first spawn point
    const s0 = MAP.spawns[0];
    if (a[1] < -20 && Math.hypot(x - s0[0], y - s0[1], z - s0[2]) < 0.2) { p.p = q; reset(p, now); return true; }

    const run = Math.hypot(x - a[0], z - a[2]);
    if (run > m.run + 0.05) return false;

    // up: no higher than a jump from the last footing reaches. The top of the jump may be reported late.
    // (and positions that were held up arrive together, so the way up is not timed at all)
    const late = (now - m.gt) / 1000 - AIR_SLACK_S, apex = m.gv / GRAVITY;
    const reach = rise(m.gv, Math.max(apex, late));
    if (y > m.gy + reach + HEAD_ROOM) return false;

    // through a wall or a closed door (unless a door has just swung onto the old place)
    if (blocked(x, y, z, h)) return false;
    if (!blocked(a[0], a[1], a[2], h) && crosses(a, q, h)) return false;

    m.run -= run;
    m.badAt = 0;
    const floor = footing(x, y, z);
    if (floor !== null) {
      m.gy = floor; m.gt = now;
      const pad = padAt(x, y, z);
      if (pad) {
        m.padUp = pad.v[1] * 1.05 + 0.3;
        m.padRun = Math.hypot(pad.v[0], pad.v[2]) + 2.5; // the flight can be steered a little
        m.padUntil = now + 3500;
      }
      // a pad's throw passes low over railings and roofs: they do not end it
      m.gv = Math.max((p.fx.jump > now - 1500 ? BOOST.jump : JUMP_V) * 1.05 + 0.3, now < m.padUntil ? m.padUp : 0);
    }
    return true;
  }

  // Called for a refused position. Returns 'fix' when the device should be told where the player
  // really is, 'lost' when telling it has not helped (the caller moves them to a spawn point), else null.
  function refused(p, now) {
    const m = p.mv;
    if (!m) return null;
    if (!m.badAt) m.badAt = now;
    if (now - m.badAt < FIX_AFTER_MS || now - m.fixAt < FIX_EVERY_MS) return null;
    if (now - m.fixFrom > LOST_MS) { m.fixFrom = now; m.fixes = 0; }
    const lost = ++m.fixes >= LOST_FIXES;
    const keep = { fixes: lost ? 0 : m.fixes, fixFrom: m.fixFrom };
    return { lost, done() { reset(p, now); Object.assign(p.mv, keep, { fixAt: now, gv: 0 }); } };
  }

  return { reset, accept, refused };
}

// How much one connection may send. A game client sends about 35 messages a second (its position
// 30 times, shots, a ping); after a network hiccup a few seconds' worth arrive together.
// take() says whether to handle the next message; `gone` turns true when the connection
// should simply be closed.
export function createGate({ perSec = 120, burst = 400, kick = 4000 } = {}) {
  let tokens = burst, at = null, dropped = 0;
  return {
    gone: false,
    take(now = Date.now()) {
      if (at !== null) tokens = Math.min(burst, tokens + Math.max(0, now - at) * perSec / 1000);
      at = now;
      if (tokens >= 1) { tokens--; dropped = Math.max(0, dropped - 1); return true; }
      if (++dropped > kick) this.gone = true;
      return false;
    },
  };
}
