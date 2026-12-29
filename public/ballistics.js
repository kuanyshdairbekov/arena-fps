// How bullets fly, shared by the client and the server so both get the same answer:
// the recoil pattern of each gun, the spread cone, where on the body a bullet lands,
// how damage drops with distance and what a bullet can punch through.
// The server decides every shot with this; the client runs the same code to draw its own
// tracers and to move the view, so what you see is what the server counts.

import { WEAPONS, PLAYER } from './map.js';

// ---------- heat: how far into a spray the gun is ----------
// Each shot adds 1. After a short hold the gun settles again. Recoil and bloom both read from it.
export const MAX_HEAT = 30;
export function heatNow(def, heat, lastShot, now) {
  if (!heat) return 0;
  const hold = Math.max(150, def.fireMs * 1.5);
  return Math.max(0, heat - Math.max(0, now - lastShot - hold) / 1000 * (def.cool || 8));
}

// ---------- recoil pattern ----------
// Where the muzzle has climbed to after `heat` shots: [yaw, pitch] in radians, added to the aim.
// The first shots go up, then the climb flattens and the gun starts to wander left and right.
// The pattern of a gun is always the same, so it can be learnt and pulled against.
export function punchOf(def, heat, { ads = false, crouch = false } = {}) {
  if (!def.rise || heat <= 0) return [0, 0];
  const k = (ads ? 0.7 : 1) * (crouch ? 0.85 : 1);
  // riseFrom: this many shots after the first still go where the sight is (a tap or a two-shot burst stays exact)
  const pitch = def.rise * (1 - Math.exp(-Math.max(0, heat - (def.riseFrom || 0)) / (def.riseN || 1)));
  let yaw = 0;
  if (def.sway) {
    const from = def.swayFrom || 0, ramp = Math.min(1, Math.max(0, (heat - from) / 3));
    yaw = def.sway * ramp * Math.sin((heat - from) * (def.swayW || 0.5)) + (def.drift || 0) * (1 - Math.exp(-Math.max(0, heat - from) / 6));
  }
  return [yaw * k || 0, pitch * k];
}

// ---------- spread ----------
// A jump or a fall throws the aim off badly (about 7 degrees unless the gun says otherwise): shoot with the feet on the ground.
export const AIR_SPREAD = 0.13;
// Half-angle of the cone the bullet may leave in. st: { ads, speed (m/s over the ground), air, crouch, heat }
export function coneOf(def, st) {
  const move = st.speed > 0.8 ? Math.min(1.5, st.speed / PLAYER.speed) : 0;
  let c = (st.ads ? def.adsSpread : def.spread) + def.moveSpread * move + (st.air ? (def.airSpread ?? AIR_SPREAD) : 0) + (def.bloom || 0) * Math.max(0, Math.min(st.heat || 0, 12) - (def.bloomFrom || 0));
  if (st.crouch && !st.air) c *= 0.6;
  return c;
}

function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const shotSeed = (id, n) => (Math.imul(id + 1, 2654435761) ^ Math.imul(n + 1, 40503)) >>> 0;

export const dirOf = (yaw, pitch) => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
export const anglesOf = (d) => [Math.atan2(-d[0], -d[2]), Math.asin(Math.max(-1, Math.min(1, d[1])))];

// The directions of the bullets of one shot (one, or a pellet each for a shotgun).
// aim: unit vector where the player looks, without recoil. punch from punchOf, cone from coneOf.
export function shotDirs(def, aim, punch, cone, seed) {
  const rand = rng(seed);
  const [yaw0, pitch0] = anglesOf(aim);
  const yaw = yaw0 + punch[0], pitch = Math.max(-1.55, Math.min(1.55, pitch0 + punch[1]));
  const out = [];
  for (let i = 0; i < (def.pellets || 1); i++) {
    // most bullets land near the middle of the cone, a few near its edge
    const r = cone * (def.pellets ? Math.sqrt(rand()) : (rand() + rand()) / 2), a = rand() * Math.PI * 2;
    out.push(dirOf(yaw + r * Math.cos(a) / Math.max(0.2, Math.cos(pitch)), pitch + r * Math.sin(a)));
  }
  return out;
}

// ---------- geometry ----------
// Ray against a box: [distance in, distance out] or null.
export function raySlab(o, d, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = 0, tmax = Infinity;
  const mins = [minX, minY, minZ], maxs = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < mins[i] || o[i] > maxs[i]) return null;
    } else {
      let t1 = (mins[i] - o[i]) / d[i], t2 = (maxs[i] - o[i]) / d[i];
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  return [tmin, tmax];
}
function raySphere(o, d, cx, cy, cz, r) {
  const ox = o[0] - cx, oy = o[1] - cy, oz = o[2] - cz;
  const b = ox * d[0] + oy * d[1] + oz * d[2];
  const disc = b * b - (ox * ox + oy * oy + oz * oz - r * r);
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}

// ---------- what a bullet goes through ----------
// A bullet passes a solid when its way through it is no longer than the gun can pierce (def.pierce, metres):
// doors, shutters, thin fences, the corner of a crate. The ground never lets it through.
// Returns { t: where it finally stops, holes: [[in, out], ...] the solids it went through }.
export const PIERCE_DMG = 0.55; // what is left of the damage after each solid
export function traceWorld(solids, o, d, range, pierce = 0) {
  const holes = [];
  let from = 0, left = pierce;
  for (;;) {
    let best = range, out = 0, box = null;
    for (const b of solids) {
      const s = raySlab(o, d, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ);
      if (!s || s[1] <= from + 1e-4) continue;
      const tin = Math.max(s[0], from);
      if (tin < best) { best = tin; out = s[1]; box = b; }
    }
    if (!box) return { t: range, holes };
    // solids often touch or overlap (a wall made of pieces): the way through is measured to the far side of all of them
    let grown = true;
    while (grown) {
      grown = false;
      for (const b of solids) {
        if (b === box) continue;
        const s = raySlab(o, d, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ);
        if (s && s[0] <= out + 0.02 && s[1] > out + 1e-4 && s[1] > from) { out = s[1]; grown = true; if (b.ground) box = b; }
      }
    }
    const thick = out - best;
    if (box.ground || holes.length >= 2 || thick > left || out >= range) return { t: best, holes };
    holes.push([best, out]);
    left -= thick;
    from = out;
  }
}

// ---------- body zones ----------
// Boxes in the player's own frame: x to their right, y up from the feet, z the way they face.
// Arms are held forward on the weapon. Legs are wider front to back than a leg so a stride stays inside.
const Z = (zone, x0, x1, y0, y1, z0, z1) => ({ zone, x0, x1, y0, y1, z0, z1 });
export const BODY = {
  stand: {
    head: [0, 1.66, 0.03, 0.2],
    boxes: [
      Z('chest', -0.23, 0.23, 1.12, 1.52, -0.16, 0.17),
      Z('stomach', -0.2, 0.2, 0.86, 1.12, -0.15, 0.16),
      Z('arm', -0.37, -0.23, 0.95, 1.48, -0.1, 0.28),
      Z('arm', 0.23, 0.37, 0.95, 1.48, -0.1, 0.28),
      Z('leg', -0.23, 0, 0, 0.86, -0.26, 0.26),
      Z('leg', 0, 0.23, 0, 0.86, -0.26, 0.26),
    ],
  },
  crouch: {
    head: [0, 1.12, 0.1, 0.2],
    boxes: [
      Z('chest', -0.23, 0.23, 0.68, 0.98, -0.14, 0.24),
      Z('stomach', -0.2, 0.2, 0.46, 0.68, -0.18, 0.2),
      Z('arm', -0.37, -0.23, 0.52, 0.95, -0.08, 0.36),
      Z('arm', 0.23, 0.37, 0.52, 0.95, -0.08, 0.36),
      Z('leg', -0.25, 0, 0, 0.46, -0.34, 0.38),
      Z('leg', 0, 0.25, 0, 0.46, -0.34, 0.38),
    ],
  },
};
export const ZONE_MUL = { chest: 1, stomach: 1.15, arm: 0.8, leg: 0.7 }; // the head uses the gun's own headMul
export const ZONE_NAME = { head: 'голова', chest: 'грудь', stomach: 'живот', arm: 'рука', leg: 'нога' };

// Ray against a player standing at pos (feet) and facing yaw. Returns { t, zone } or null.
export function hitBody(o, d, pos, yaw, crouch, max = Infinity) {
  // cheap reject: a ball around the whole figure
  const mid = crouch ? 0.65 : 0.95;
  if (raySphere(o, d, pos[0], pos[1] + mid, pos[2], 1.25) > max) {
    const dx = o[0] - pos[0], dy = o[1] - pos[1] - mid, dz = o[2] - pos[2];
    if (dx * dx + dy * dy + dz * dz > 1.5625) return null; // unless the muzzle is already inside it
  }
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const rx = o[0] - pos[0], rz = o[2] - pos[2];
  const lo = [rx * c - rz * s, o[1] - pos[1], -rx * s - rz * c];
  const ld = [d[0] * c - d[2] * s, d[1], -d[0] * s - d[2] * c];
  const B = crouch ? BODY.crouch : BODY.stand;
  let best = max, zone = null;
  const th = raySphere(lo, ld, B.head[0], B.head[1], B.head[2], B.head[3]);
  if (th < best) { best = th; zone = 'head'; }
  for (const b of B.boxes) {
    const sl = raySlab(lo, ld, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    if (sl && sl[0] < best) { best = sl[0]; zone = b.zone; }
  }
  return zone ? { t: best, zone } : null;
}

// ---------- damage ----------
// What one bullet does: the zone, the distance flown and the solids it went through all count.
export function bulletDamage(def, zone, dist, holes = 0) {
  let dmg = def.dmg * (zone === 'head' ? def.headMul : ZONE_MUL[zone] ?? 1);
  if (def.falloffStart && dist > def.falloffStart) {
    const end = def.falloffEnd || def.range, min = def.falloffMin ?? 0.3;
    dmg *= Math.max(min, 1 - (1 - min) * (dist - def.falloffStart) / Math.max(1, end - def.falloffStart));
  }
  return dmg * PIERCE_DMG ** holes;
}

export { WEAPONS };
