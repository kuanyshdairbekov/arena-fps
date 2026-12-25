// Help with aiming for thumbs and sticks (never for a mouse). Three things, all done on the
// player's own device and all of them only turning the view or pulling the trigger: where the
// bullets go, their spread and the damage are still worked out by the server like for everyone.
//  - the sight slows down while it is on an enemy, so it is not dragged past them;
//  - while the player is steering, the sight follows a moving enemy part of the way;
//  - (phone, optional) the gun fires by itself while the sight rests on an enemy.
import { traceWorld } from './ballistics.js';

const RANGE = 70;            // metres: further away the player aims alone
const HALF_W = 0.34;         // half the width of a body, metres
const state = { id: null, yaw: 0, pitch: 0, onSince: 0, offAt: 0 };

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// eye: [x, y, z]; yaw, pitch: where the player looks; zoom: 1, or less when the sight magnifies;
// targets: [{ id, x, y, z, h }] enemies' feet and height; solids: the map, to see through nothing.
// Returns { slow: 0.5..1 for the turn speed, yaw, pitch: how far to turn after the target,
//           on: the sight is on an enemy, dist, steady: milliseconds the sight has been on them }
export function aimHelp({ eye, yaw, pitch, zoom, targets, solids, now, steering }) {
  let best = null;
  for (const t of targets) {
    const cy = t.y + t.h * 0.62; // the chest
    const dx = t.x - eye[0], dz = t.z - eye[2], dy = cy - eye[1];
    const flat = Math.hypot(dx, dz), dist = Math.hypot(flat, dy);
    if (dist > RANGE || dist < 0.6) continue;
    const ay = wrap(Math.atan2(-dx, -dz) - yaw), ap = Math.atan2(dy, flat) - pitch;
    const w = Math.atan(HALF_W / dist), hh = Math.atan(t.h * 0.5 / dist);
    // the slowing zone is the body and a margin around it; the margin shrinks with the zoom
    const m = 0.035 * zoom;
    const bp = Math.atan2(t.y + t.h * 0.5 - eye[1], flat) - pitch; // the middle of the body, head to feet
    const ox = Math.max(0, Math.abs(ay) * Math.cos(pitch) - w), oy = Math.max(0, Math.abs(bp) - hh);
    const off = Math.hypot(ox, oy);
    if (off > m) continue;
    if (!best || off < best.off) best = { t, off, m, ay, ap, dist, cy };
  }
  const out = { slow: 1, yaw: 0, pitch: 0, on: false, dist: 0, steady: 0 };
  if (best) { // a wall between us hides them: no help through walls
    const d = [best.t.x - eye[0], best.cy - eye[1], best.t.z - eye[2]].map((v) => v / best.dist);
    if (traceWorld(solids, eye, d, best.dist, 0).t < best.dist - 0.3) best = null;
  }
  if (!best) { state.id = null; state.onSince = 0; return out; }

  const k = 1 - best.off / best.m; // 1 on the body, 0 at the edge of the margin
  out.slow = 1 - 0.45 * k;
  out.on = best.off === 0;
  out.dist = best.dist;
  // following: part of the angle the enemy moved by since the last frame, and only while steering
  if (state.id === best.t.id && steering) {
    const my = wrap(best.ay + yaw - state.yaw), mp = best.ap + pitch - state.pitch;
    if (Math.abs(my) < 0.05 && Math.abs(mp) < 0.05) { out.yaw = my * 0.4 * k; out.pitch = mp * 0.25 * k; }
  }
  state.id = best.t.id; state.yaw = best.ay + yaw; state.pitch = best.ap + pitch;
  if (out.on) { if (!state.onSince) state.onSince = now; out.steady = now - state.onSince; state.offAt = now; }
  else state.onSince = 0;
  return out;
}
