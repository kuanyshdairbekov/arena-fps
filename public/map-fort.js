// "Fort" — an original deathmatch arena: a ruined brick and stone fort around an open yard, on five levels.
//   level -1 — the crypt under the yard and two tunnels to the halls; wells in the yard drop into it
//   level 0 — the yard, the arcade around it, two halls (north, south), narrow corridors (west, east)
//   level 1 — the gallery over the arcade, a bridge across the yard, hall roofs, two-storey loggias
//   level 2 — the loggia roofs and two sniper towers (north-east, south-west)
//   level 3 — what is left of the top floor: a slab over each roof, reached by a jump pad
// Ways up: stairs in the halls, lifts in the north-west and south-east corners, jump pads.
// Like the Desert, the fort is point-symmetric: the south is the north turned by 180 degrees.
// Guns lie around the map (MAP.loadout says what you start with); the strongest things are
// in the open — on the bridge and under it — or up on the roofs.

import { modelPlacer } from './map-models.js';

const C = {
  ground: 0x8c8982, brick: 0x9c5f4a, brick2: 0x8a5644, stone: 0x9ea3a8, trim: 0xb9bdc0, dark: 0x6e675d,
  plaster: 0xc9bfa8, metal: 0x77808a, plank: 0x8a6240, crate: 0xb07a3a, sandbag: 0xb9a37a,
  roof: 0x5d5f63, red: 0xa8322c, blue: 0x2f5f8a,
};
const BR = { kind: 'brick' }, ST = { kind: 'stone' }, WD = { kind: 'planks' }, MT = { kind: 'metal' }, PL = { kind: 'plaster' };
const L1 = 4, L2 = 8, L3 = 12, B = -4, CEIL = 3.6; // floor heights; slabs are 0.4 thick

// The same "random" numbers on the server and in every browser
let seed = 20261225;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a, b) => a + (b - a) * rnd();

const boxes = [], deco = [], models = [], scenery = [], decals = [], puddles = [], torches = [];
function box(x0, x1, y0, y1, z0, z1, color, extra = {}) {
  boxes.push({
    minX: Math.min(x0, x1), maxX: Math.max(x0, x1),
    minY: Math.min(y0, y1), maxY: Math.max(y0, y1),
    minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1),
    color, ...extra,
  });
}
// The same thing in the north and, turned around, in the south
function pair(x0, x1, y0, y1, z0, z1, color, extra) {
  box(x0, x1, y0, y1, z0, z1, color, extra);
  box(-x0, -x1, y0, y1, -z0, -z1, color, extra);
}
const cpair = (x, z, w, d, h, y0, color, extra) => pair(x - w / 2, x + w / 2, y0, y0 + h, z - d / 2, z + d / 2, color, extra);
const crate = (x, z, s = 1.4, y = 0) => cpair(x, z, s, s, s, y, C.crate, { kind: 'crate' });
const bags = (x0, x1, z0, z1, h = 1.1, y = 0) => pair(x0, x1, y, y + h, z0, z1, C.sandbag, { kind: 'sandbag' });
// A wall along x (at depth z) or along z (at x), 0.5 thick, with openings [{ a, b, lo, hi }]
function wall(axis, at, from, to, y0, y1, holes, color = C.brick, extra = BR) {
  const cuts = [...new Set([from, to, ...holes.flatMap((h) => [h.a, h.b])])].filter((v) => v >= from && v <= to).sort((p, q) => p - q);
  const put = (a, b, lo, hi) => (axis === 'x' ? pair(a, b, lo, hi, at - 0.25, at + 0.25, color, extra) : pair(at - 0.25, at + 0.25, lo, hi, a, b, color, extra));
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    let y = y0;
    for (const h of holes.filter((q) => q.a <= a && q.b >= b).sort((p, q) => p.lo - q.lo)) {
      if (h.lo > y) put(a, b, y, h.lo);
      y = Math.max(y, h.hi);
    }
    if (y < y1) put(a, b, y, y1);
  }
}
const door = (a, b, y = 0, h = 2.8) => ({ a, b, lo: y, hi: y + h });
const slit = (a, b, y = 0) => ({ a, b, lo: y + 1.1, hi: y + 2.4 });
// Steps rising from p0 to p1 along an axis, solid down to y0; [a, b] is the width across
function stairs(axis, p0, p1, a, b, y0, y1, n, color = C.stone) {
  const run = (p1 - p0) / n, rise = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const s = p0 + i * run, e = s + run, top = y0 + (i + 1) * rise;
    if (axis === 'x') pair(s, e, y0, top, a, b, color, ST); else pair(a, b, y0, top, s, e, color, ST);
  }
}
// A row of battlements along x (fixed z) or along z (fixed x): blocks 1 m long with 0.7 m gaps
function merlons(axis, at, from, to, y, h = 1.2) {
  for (let s = from; s + 1 <= to + 1e-6; s += 1.7) {
    if (axis === 'x') pair(s, s + 1, y, y + h, at - 0.2, at + 0.2, C.trim, ST); else pair(at - 0.2, at + 0.2, y, y + h, s, s + 1, C.trim, ST);
  }
}

// ---------- The ground, with the crypt dug into it ----------
// Rectangles that cover x0..x1, z0..z1 except the holes ([x0, x1, z0, z1] each)
function plates(x0, x1, z0, z1, holes) {
  const cuts = (lo, hi, i) => [...new Set([lo, hi, ...holes.flatMap((h) => [h[i], h[i + 1]])])].filter((v) => v >= lo && v <= hi).sort((p, q) => p - q);
  const xs = cuts(x0, x1, 0), zs = cuts(z0, z1, 2), out = [];
  for (let j = 0; j < zs.length - 1; j++) {
    let run = null;
    for (let i = 0; i < xs.length - 1; i++) {
      const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
      if (holes.some((h) => cx > h[0] && cx < h[1] && cz > h[2] && cz < h[3])) { run = null; continue; }
      if (run) run[1] = xs[i + 1]; else out.push(run = [xs[i], xs[i + 1], zs[j], zs[j + 1]]);
    }
  }
  return out;
}
const turned = (list) => list.concat(list.map(([a, b, c, d]) => [-b, -a, -d, -c]));
const WELLS = turned([[-4, -1, -9.5, -5.5]]);                 // open shafts from the yard down into the crypt
const STAIRWELLS = turned([[1.75, 10.75, -24.2, -22]]);       // stairs from the halls down to the tunnels
const CRYPT = [[-8, 8, -9.5, 9.5]], TUNNELS = turned([[-1.75, 1.75, -24.2, -9.5]]);
box(-29, 29, B - 1, B, -29, 29, C.dark, { kind: 'paving' });
for (const [a, b, c, d] of plates(-29, 29, -29, 29, [...CRYPT, ...TUNNELS, ...STAIRWELLS])) box(a, b, B, 0, c, d, C.stone, ST);
for (const [a, b, c, d] of plates(-8, 8, -9.5, 9.5, WELLS)) box(a, b, -0.4, 0, c, d, C.stone, ST); // the crypt's ceiling is the yard
pair(-1.75, 1.75, -0.4, 0, -24.2, -9.5, C.stone, ST);
stairs('x', 1.75, 10.75, -24.2, -22, B, 0, 10);
for (const [x, z] of [[5, -3.5], [-5, -3.5]]) cpair(x, z, 0.8, 0.8, 3.6, B, C.trim, ST);
cpair(0, -3.2, 2.6, 1, 0.9, B, C.trim, ST);       // stone tombs: the only cover around the prize
cpair(-6.4, -6.5, 1, 2.4, 0.9, B, C.trim, ST);
crate(6.9, -8.4, 1.3, B); crate(-0.9, -18, 1.2, B);

// ---------- The outer wall: what is left of it. No two stretches are the same height ----------
// height of the wall along its length; `floor` is the highest place to stand next to it
const wallTop = { x: [], z: [] }; // [from, to, height, has a window]
function ruinWall(axis, from, to, floorAt) {
  let a = from, h = between(11, 13);
  while (a < to - 0.01) {
    const w = Math.min(to - a, between(1.6, 4.2)), lo = floorAt((a + a + w) / 2) + 2.6;
    h = Math.max(lo, Math.min(15, h + between(-2.2, 2.2)));
    const b = a + w, put = (p, q, y0, y1) => (axis === 'x' ? box(p, q, y0, y1, -29, -28, C.stone, ST) : box(-29, -28, y0, y1, p, q, C.stone, ST));
    const put2 = (p, q, y0, y1) => { put(p, q, y0, y1); if (axis === 'x') box(-q, -p, y0, y1, 28, 29, C.stone, ST); else box(28, 29, y0, y1, -q, -p, C.stone, ST); };
    if (h > lo + 2.4 && w > 2.8 && rnd() < 0.6) { // a window of the floor that is gone: two piers and a lintel
      const sill = h - 2.5;
      wallTop[axis].push([a, b, sill, true]);
      put2(a, b, 0, sill); put2(a, a + 0.7, sill, h); put2(b - 0.7, b, sill, h); put2(a + 0.7, b - 0.7, h - 0.7, h);
    } else {
      wallTop[axis].push([a, b, h, false]);
      put2(a, b, 0, h);
      if (rnd() < 0.55) { const t = between(0.6, w * 0.6), o = between(0, w - t); put2(a + o, a + o + t, h, h + between(0.3, 0.9)); } // a few stones still standing on top
    }
    a = b;
  }
}
ruinWall('x', -29, 29, (x) => (x > 13.5 ? L2 + 1 : L1 + 0.6));
ruinWall('z', -28, 28, (z) => (z > 13.5 ? L2 + 1 : Math.abs(z) < 7.5 ? L3 : z < -13.5 ? L1 : L2));
// nobody leaves over the low stretches, however high they jump
pair(-29, 29, 9, 26, -29, -28, C.stone, { hidden: true, sky: true });
pair(-29, -28, 9, 26, -28, 28, C.stone, { hidden: true, sky: true });
// pilasters and a stone band where the wall stands above the terraces and roofs, and team banners
for (let x = -21; x <= 21; x += 7) pair(x - 0.4, x + 0.4, L1, x > 13 ? 11 : 6.4, -28, -27.6, C.brick, BR);
for (const z of [-7, 0, 7, 14, 21]) pair(-28, -27.6, L2, 10.4, z - 0.4, z + 0.4, C.brick, BR);
for (const x of [-10.5, 10.5]) {
  box(x - 0.9, x + 0.9, 4.3, 6.9, -27.99, -27.93, C.red, { kind: 'cloth' });
  box(-x - 0.9, -x + 0.9, 4.3, 6.9, 27.93, 27.99, C.blue, { kind: 'cloth' });
}

// the land outside, seen over the wall and through its gaps: grass, and more ruins
for (const [a, b, c, d] of plates(-140, 140, -140, 140, [[-29, 29, -29, 29]])) deco.push({ minX: a, maxX: b, minZ: c, maxZ: d, color: 0x4b7a3a, kind: 'grass', y: -0.06 });
{
  const far = (x0, x1, y0, y1, z0, z1, kind = 'stone') => scenery.push({ minX: x0, maxX: x1, minY: y0, maxY: y1, minZ: z0, maxZ: z1, color: kind === 'brick' ? C.brick2 : C.stone, kind });
  // a broken piece of wall: a body and a few shorter steps where it crumbled
  const fragment = (x, z, along, len, h, thick) => {
    let a = -len / 2;
    for (let hh = h; a < len / 2 - 0.3 && hh > 0.8;) {
      const w = Math.min(len / 2 - a, between(1.5, 4));
      if (along) far(x + a, x + a + w, 0, hh, z - thick / 2, z + thick / 2, rnd() < 0.3 ? 'brick' : 'stone'); else far(x - thick / 2, x + thick / 2, 0, hh, z + a, z + a + w, rnd() < 0.3 ? 'brick' : 'stone');
      a += w; hh += between(-0.45, 0.2) * h;
    }
  };
  for (let i = 0; i < 26; i++) {
    const ang = (i / 26) * Math.PI * 2 + between(-0.08, 0.08), r = between(36, 62);
    fragment(Math.cos(ang) * r, Math.sin(ang) * r, rnd() < 0.5, between(5, 14), between(5, 17), between(1, 2.2));
  }
  // four towers of the outer ring, each broken off at a different height
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const x = sx * between(38, 46), z = sz * between(38, 46), w = between(3.2, 4.5), h = between(15, 24);
    far(x - w, x + w, 0, h, z - w, z + w);
    far(x - w, x - w + 1, h, h + between(2, 5), z - w, z + w); far(x - w, x + w * between(-0.2, 0.6), h, h + between(1, 3), z - w, z - w + 1);
    far(x + w - 1, x + w, h, h + between(0.6, 2), z, z + w);
  }
  for (let i = 0; i < 60; i++) { // fallen stones in the grass
    const ang = rnd() * Math.PI * 2, r = between(31, 60), x = Math.cos(ang) * r, z = Math.sin(ang) * r, sz = between(0.4, 1.6);
    if (Math.abs(x) < 30.5 && Math.abs(z) < 30.5) continue;
    far(x, x + sz * between(0.8, 1.6), 0, sz * between(0.4, 0.9), z, z + sz);
  }
}

// ---------- Gallery over the arcade, and the bridge across the yard ----------
pair(-13.5, 13.5, CEIL, L1, -13.5, -10, C.stone, ST);
pair(-13.5, -10, CEIL, L1, -10, 10, C.stone, ST);
for (const x of [-9.7, -5, 0, 5, 9.7]) cpair(x, -10.3, 0.6, 0.6, CEIL, 0, C.trim, ST);
for (const z of [-5, 5]) cpair(-10.3, z, 0.6, 0.6, CEIL, 0, C.trim, ST);
const rail = (x0, x1, z0, z1, y = L1, h = 0.9) => pair(x0, x1, y, y + h, z0, z1, C.trim, ST);
rail(-10.3, -6, -10.3, -10); rail(-4, 4, -10.3, -10); rail(6, 10.3, -10.3, -10); // gaps: jump down, or fly in from a pad
rail(-10.3, -10, -10, -6); rail(-10.3, -10, -4, -1.4); rail(-10.3, -10, 1.4, 4); rail(-10.3, -10, 6, 10);
box(-10, 10, 3.7, L1, -1.2, 1.2, C.plank, WD);
cpair(-4.5, 0, 0.5, 0.5, 3.7, 0, C.metal, MT);

// ---------- North hall (the south one is its mirror), stairs to its roof ----------
wall('x', -13.5, -13.5, 13.5, 0, CEIL, [door(-9, -6), door(6, 9), slit(-2, 2)]);
wall('z', -13.5, -28, -13.75, 0, CEIL, [door(-24, -19, 0, 3)]);
wall('z', 13.5, -28, -13.75, 0, CEIL, [door(-22.5, -19.5)]);
pair(-13.5, 13.5, CEIL, L1, -25.4, -13.5, C.stone, ST); // the roof is a terrace
pair(-13.5, -4.5, CEIL, L1, -28, -25.4, C.stone, ST);
pair(4.5, 13.5, CEIL, L1, -28, -25.4, C.stone, ST);
stairs('x', -4.5, 4.5, -28, -25.4, 0, L1, 10);
rail(-4.5, 3.4, -25.4, -25.1);
for (const x of [-7, 7]) cpair(x, -20.5, 0.8, 0.8, CEIL, 0, C.trim, ST);
crate(-11.5, -15.2); crate(-11.5, -16.6, 1.2); crate(11.4, -26.6); crate(2.6, -15.3, 1.3);
bags(-2.2, 2.2, -21.3, -20.7);
// on the terrace
crate(-9, -19, 1.4, L1); crate(-9, -20.3, 1.1, L1); crate(9.5, -15.5, 1.4, L1);
pair(-1.5, 3, L1, L1 + 1.1, -20.3, -19.9, C.trim, ST);
bags(7, 10, -23.3, -22.7, 1.1, L1);

// ---------- North-east tower (and the south-west one): base room, pad room, sniper deck ----------
wall('x', -13.5, 13.75, 28, 0, CEIL, [door(14.25, 16.75), door(24.75, 27.25)]);
pair(13.5, 28, CEIL, L1, -28, -13.5, C.stone, ST);
wall('z', 13.5, -28, -13.75, L1, 7.6, [door(-22, -19, L1), slit(-17.5, -15.5, L1)]);
wall('x', -13.5, 13.75, 28, L1, 7.6, [door(15.5, 19, L1)]);
pair(13.5, 18.5, 7.6, L2, -28, -13.5, C.stone, ST); // deck with the hole you fly up through
pair(21.5, 28, 7.6, L2, -28, -13.5, C.stone, ST);
pair(18.5, 21.5, 7.6, L2, -28, -22.5, C.stone, ST);
pair(18.5, 21.5, 7.6, L2, -18.5, -13.5, C.stone, ST);
merlons('z', 13.7, -27.8, -17.6, L2);
pair(13.5, 17.5, L2, L2 + 1, -17.5, -13.5, C.stone, ST); // the perch: one step up, battlements on two sides
pair(17.5, 18.3, L2, L2 + 0.5, -17.5, -13.5, C.stone, ST);
merlons('z', 13.7, -17.4, -13.5, L2 + 1);
merlons('x', -13.7, 14.6, 17.5, L2 + 1);
crate(24.5, -16, 1.4, L2); crate(25.9, -16, 1.2, L2); crate(23, -25.5, 1.4, L2);
cpair(20.5, -25, 0.8, 0.8, CEIL, 0, C.trim, ST); crate(25.5, -24.5); crate(25.5, -23.1, 1.2); crate(16, -26.5, 1.3);
crate(25.5, -25.5, 1.4, L1); crate(15.5, -26, 1.2, L1);

// ---------- North-west corner (and south-east): the lift ----------
wall('x', -13.5, -28, -13.75, 0, CEIL, [door(-27.25, -24.75), door(-16.75, -14.25)]);
pair(-25, -13.5, CEIL, L1, -28, -13.5, C.stone, ST);
pair(-28, -25, CEIL, L1, -25, -13.5, C.stone, ST);
crate(-17, -26.5); crate(-15.6, -26.5, 1.2); bags(-22.5, -19.5, -18.3, -17.7);
crate(-15.2, -16, 1.4, L1); bags(-24.5, -21.5, -21.3, -20.7, 1.1, L1); crate(-26.8, -15.2, 1.4, L1);

// ---------- West block (and east): narrow corridors below, a loggia above, a roof on top ----------
wall('z', -13.75, -13.5, 13.5, 0, CEIL, [door(-1.5, 1.5), slit(-9, -7), slit(7, 9)]);
pair(-24.5, -17, 0, CEIL, -13.5, -2, C.brick, BR);
pair(-24.5, -17, 0, CEIL, 2, 13.5, C.brick, BR);
pair(-28, -13.5, CEIL, L1, -13.5, 13.5, C.stone, ST);
pair(-28, -22, L1, L2, -13.5, 13.5, C.plaster, PL);
pair(-22.12, -22, L1, L1 + 1, -13.5, 13.5, C.stone, ST); // a stone skirting along the loggia's back wall
pair(-22, -13.5, 7.6, L2, -13.5, 13.5, C.stone, ST);
for (const z of [-13.2, -8.8, -4.4, 4.4, 8.8, 13.2]) cpair(-13.8, z, 0.6, 0.6, 3.6, L1, C.trim, ST);
for (const z of [-8.8, -4.4, 0, 4.4, 8.8]) pair(-22.3, -22, L1, 7.6, z - 0.4, z + 0.4, C.brick, BR);
crate(-21, -9, 1.4, L1); crate(-21, -7.7, 1.1, L1); crate(-21, 10.5, 1.4, L1);
pair(-18.5, -18.1, L1, L1 + 1.1, 2.5, 6, C.trim, ST);
crate(-15.2, 12, 1.2); crate(-26.9, -11.5, 1.2); crate(-18, 0.9, 1.1);
// on the roof: a kerb towards the yard and a few vents to hide behind
for (const [a, b] of [[-13.5, -8], [-5, 5], [8, 13.5]]) pair(-13.9, -13.5, L2, L2 + 0.6, a, b, C.trim, ST);
cpair(-18, -6, 1.6, 1.6, 1.3, L2, C.metal, MT); cpair(-24, 5, 1.6, 1.6, 1.3, L2, C.metal, MT); cpair(-17, 9.5, 1.2, 2.4, 1.1, L2, C.metal, MT);
cpair(-25, -9, 2.2, 1.2, 1.2, L2, C.metal, MT);

// ---------- Level 3: the top floor fell in long ago; one slab of it still hangs over each roof ----------
pair(-28, -21.5, 11.6, L3, -7, 7, C.stone, ST);
for (const z of [-7, 6.5]) pair(-28, -24.5, L2, 11.6, z, z + 0.5, C.brick, BR);     // what holds it: two end walls
for (const z of [-7, -0.25, 6.5]) pair(-22, -21.5, L2, 11.6, z, z + 0.5, C.trim, ST); // and three piers towards the yard
// on top: stumps of the parapet towards the yard (the gap at the north end is where the pad throws you in)
for (const [a, b, h] of [[-4.4, -2.6, 0.7], [-1.2, 0.9, 1.3], [2.2, 4.2, 0.6], [5.2, 7, 1.5]]) pair(-21.9, -21.5, L3, L3 + h, a, b, C.trim, ST);
pair(-28, -25.6, L3, L3 + 2.3, -7, -6.6, C.brick, BR); pair(-25.6, -24.4, L3, L3 + 1.1, -7, -6.6, C.brick, BR);
pair(-28, -23.5, L3, L3 + 1.6, 6.6, 7, C.brick, BR); pair(-23.5, -22.6, L3, L3 + 0.6, 6.6, 7, C.brick, BR);
crate(-26.6, 4.6, 1.3, L3);

// ---------- The yard ----------
cpair(-6.5, -3.6, 2.4, 0.6, 1.15, 0, C.trim, ST);
cpair(7.5, -5.5, 0.6, 2.4, 1.15, 0, C.trim, ST);
crate(-7.5, -7.5); crate(-7.5, -6.2, 1.1);
bags(1.8, 4.6, -4.4, -3.8);
cpair(0, -11.8, 1.6, 0.5, 1.0, 0, C.trim, ST);

// ---------- Modelled clutter ----------
const placeOne = modelPlacer(models, (x0, x1, y0, y1, z0, z1) => box(x0, x1, y0, y1, z0, z1, C.plank, { hidden: true, model: true }));
const place = (name, x, z, o = {}) => { placeOne(name, x, z, o); placeOne(name, -x, -z, { ...o, turn: ((o.turn || 0) + 2) % 4 }); };
place('barrel', 12.6, -14.6); place('barrel', 12.5, -15.5); place('barrel', -27.2, -14.5);
place('barrel', -9.4, 9.2); place('tyres', -12.6, -26.8); place('tyres', 27.2, -14.6);
place('workbench', 0, -27.2, { turn: 0 }); place('bench', -12.6, 4, { turn: 1 }); place('bench', 5, -12.7, { turn: 0 });
place('cart', 19, -16, { turn: 1 }); place('barrel', -14.9, -9.5); place('barrel', 26.9, 6.5);
place('barrel', -12.5, -20, { y: L1 }); place('barrel', 15, -14.6, { y: L1 }); place('tyres', -20.5, 12.6, { y: L1 });
place('barrel', -26.5, 12.5, { y: L2 }); place('barrel', 27, -26.8, { y: L2 });

// ---------- Floors ----------
function floor(x0, x1, z0, z1, color, kind, y) {
  deco.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, color, kind, y });
  deco.push({ minX: -x1, maxX: -x0, minZ: -z1, maxZ: -z0, color, kind, y });
}
for (const [a, b, c, d] of plates(-28, 28, -28, 28, [...WELLS, ...STAIRWELLS])) deco.push({ minX: a, maxX: b, minZ: c, maxZ: d, color: C.ground, kind: 'paving', y: 0.003 });
for (const [a, b, c, d] of plates(-28, 28, -28, -13.75, STAIRWELLS)) floor(a, b, c, d, 0xa39c8f, 'tiles', 0.006);  // halls and corner rooms
floor(-28, -13.75, -13.75, 13.75, 0x8f897e, 'tiles', 0.006); // corridors
floor(-28, -21.5, -7, 7, 0x9a968e, 'paving', L3 + 0.006);
floor(-28, -13.9, -13.5, 13.5, C.roof, 'asphalt', L2 + 0.006);
deco.push({ minX: -1.6, maxX: 1.6, minZ: -1.6, maxZ: 1.6, color: 0x5a554d, kind: 'tiles', y: 0.008 });

// ---------- Rubble: stones that came down from the walls ----------
const clear = (x0, x1, y0, y1, z0, z1) => !boxes.some((b) => !b.sky && x0 < b.maxX && x1 > b.minX && y0 < b.maxY - 0.01 && y1 > b.minY && z0 < b.maxZ && z1 > b.minZ);
function rubble(x, z, y, n = 6) {
  for (let i = 0; i < n; i++) {
    const w = between(0.3, 0.8), d = between(0.3, 0.8), h = between(0.18, 0.5), px = x + between(-0.8, 0.8), pz = z + between(-0.8, 0.8);
    if (clear(px, px + w, y, y + h, pz, pz + d) && clear(-px - w, -px, y, y + h, -pz - d, -pz)) pair(px, px + w, y, y + h, pz, pz + d, rnd() < 0.3 ? C.brick2 : C.trim, rnd() < 0.3 ? BR : ST);
  }
}
rubble(-9.3, -9.3, 0); rubble(9.2, -1.6, 0, 4); rubble(12.3, -27, L1); rubble(-27, -23, L1); rubble(-15, -12.4, L2); rubble(27, -18.6, L2);
rubble(-27, 5.6, L3, 5); rubble(-23, -6, L3, 4); rubble(-7.1, -8.8, B); rubble(1.1, -12, B, 4); rubble(-27, -14.6, 0, 5); rubble(20.5, -27, 0, 5);

// ---------- Green things, water and fire (pictures and effects: nothing here is solid) ----------
// A picture facing `face` ('x+', 'x-', 'z+', 'z-'), lying on a floor ('up'), or standing as two crossed sheets ('cross').
// x, y, z is its middle ('up': the floor under it, 'cross': its foot). Every one is repeated in the south.
const FLIP = { 'x+': 'x-', 'x-': 'x+', 'z+': 'z-', 'z-': 'z+', up: 'up', cross: 'cross' };
function decal(tex, x, y, z, w, h, face, twice = true) {
  const turn = rnd() * 6.283;
  decals.push({ tex, x, y, z, w, h, face, turn });
  if (twice) decals.push({ tex, x: -x, y, z: -z, w, h, face: FLIP[face], turn });
}
const hang = (x, top, z, w, h, face, twice) => decal('ivy_hang', x, top - h / 2, z, w, h, face, twice);
const climb = (x, foot, z, w, h, face) => decal('ivy_climb', x, foot + h / 2, z, w, h, face);
const moss = (x, y, z, size) => decal('moss', x, y, z, size, size, 'up');
const weeds = (x, y, z, twice) => { const k = between(0.9, 1.35); decal('weeds', x, y, z, 1.3 * k, 1.15 * k, 'cross', twice); };
// ivy over the edges of the gallery, the bridge, the loggia roofs and the tower, and down the wells
hang(-8.2, 4.95, -9.96, 3.4, 3, 'z+'); hang(8, 4.95, -9.96, 3, 2.6, 'z+'); hang(-9.96, 4.95, -8, 3, 2.8, 'x+'); hang(-9.96, 4.95, 2.7, 2.6, 3, 'x+');
hang(-6.5, 3.95, 1.23, 2.6, 1.8, 'z+'); hang(-13.45, 8.65, -10.5, 4, 3.2, 'x+'); hang(-13.45, 8.65, 10, 3.4, 2.6, 'x+');
hang(13.2, 8.1, -25, 3.4, 3, 'x-'); hang(-2.5, 0.15, -9.46, 3, 2.7, 'z+'); hang(-21.46, 12.1, 3.2, 2.6, 2.2, 'x+');
// and over the broken top of the outer wall, wherever it is not a window
for (const axis of ['x', 'z']) for (const [a, b, h, win] of wallTop[axis]) {
  if (win || rnd() < 0.5 || b - a < 2) continue;
  const mid = (a + b) / 2, w = Math.min(4.5, b - a + 1), len = between(2.6, 4.6);
  if (axis === 'x') hang(mid, h + 0.2, -27.96, w, len, 'z+'); else hang(-27.96, h + 0.2, mid, w, len, 'x+');
}
// ivy climbing from the terraces and roofs
climb(7.5, L1, -27.96, 3.4, 3, 'z+'); climb(-21.96, L1, -11, 3.4, 3.6, 'x+'); climb(-21.96, L1, 6.6, 3, 3.2, 'x+'); climb(4, 0, -13.22, 2.6, 3, 'z+');
climb(24, L1, -13.22, 3, 3.3, 'z+'); climb(-27.96, L2, 10.5, 3, 2.6, 'x+'); climb(-17, L1, -27.96, 4, 2.9, 'z+'); climb(-13.2, 0, -19, 2.8, 3.2, 'x+');
for (const [x, y, z, size] of [[-9, 0, -2.5, 2.4], [3, 0, -8.6, 1.8], [8.6, 0, 2, 2], [-1.5, 0, 3, 1.6], [-12, L1, -27, 2.2], [11, L1, -15, 1.8], [-26.5, L1, -16, 2],
  [-15, L2, 12, 2.4], [-26.5, L2, -12, 2], [26.5, L2, -26.5, 2], [-26.8, L3, -5, 1.8], [-23.5, L3, 5.5, 1.5], [-7, B, 8.5, 2], [7.2, B, 3, 1.6], [1, B, -13, 1.4], [-12.2, 0, -11.8, 1.7], [-20, 0, -26.5, 2]]) moss(x, y + 0.012, z, size);
decal('moss', -11.5, 0.75, -13.22, 2, 1.4, 'z+'); decal('moss', -7.96, B + 0.8, -4, 2.4, 1.6, 'x+'); decal('moss', 4, B + 0.7, -9.46, 2.2, 1.4, 'z+');
decal('moss', -27.96, L1 + 0.7, -18, 2.4, 1.4, 'x+'); decal('moss', 16, 0.7, -27.96, 2.2, 1.4, 'z+'); decal('moss', 1.71, B + 0.8, -16, 2.2, 1.5, 'x-');
for (const [x, y, z] of [[-8.9, 0, -9.6], [2.4, 0, -10.7], [9.3, 0, -4.7], [9.5, 0, 3], [-6.8, 0, -2.9], [7.9, 0, -7.1], [-0.9, 0, -11.3], [-3.4, 0, -4.6],
  [-12.9, L1, -14.2], [12.6, L1, -27.3], [-27.3, L1, -20], [3.3, L1, -20.6], [-14.5, L2, -13], [-27.2, L2, 2], [-22.6, L2, 12.9], [-27.4, L3, -6.2], [-22.3, L3, 3.2],
  [-10.6, 0, -9.9], [13, 0, -12.9], [-1.2, L1, -10.6], [26.9, L2, -14.2]]) weeds(x, y, z);
for (let i = 0; i < 70; i++) { // and all through the grass outside
  const ang = rnd() * Math.PI * 2, r = between(31, 52), x = Math.cos(ang) * r, z = Math.sin(ang) * r;
  if (Math.abs(x) > 30 || Math.abs(z) > 30) weeds(x, -0.06, z, false);
}
// rain water in the low places
for (const [x, y, z, r] of [[-3, 0, 5.5, 1.6], [6.5, 0, -1.5, 1.2], [-8.5, 0, 6.8, 1], [-4, L1, -17, 1.4], [10.5, L1, -20.5, 1], [3.5, B, 5, 1.5], [-1, B, -12, 0.9], [-19, L2, 4, 1.3], [-25, L3, -2.5, 0.9]]) {
  puddles.push({ x, y: y + 0.016, z, r, turn: rnd() * 6.283 }, { x: -x, y: y + 0.016, z: -z, r, turn: rnd() * 6.283 });
}
// torches where daylight does not reach
for (const [x, y, z, face] of [[-7.85, B + 2.1, -5, 'x+'], [7.85, B + 2.1, -5, 'x-'], [-1.62, B + 2.1, -14, 'x+'], [1.62, B + 2.1, -19.5, 'x-'],
  [-4, 2.3, -13.88, 'z-'], [4, 2.3, -13.88, 'z-'], [-14.12, 2.3, -5, 'x-'], [-14.12, 2.3, 5, 'x-']]) {
  torches.push({ x, y, z, face }, { x: -x, y, z: -z, face: FLIP[face] });
}

const both = (list) => list.concat(list.map(([x, y, z]) => [-x, y, -z]));
const twice = (list) => list.flatMap((k) => [k, { ...k, p: [-k.p[0], k.p[1], -k.p[2]] }]);
const north = [[-9, 0, -23], [-3, 0, -17], [4, 0, -19.5], [10, 0, -17], [-20, 0, -17], [-18, 0, -23], [22, 0, -17], [18, 0, -21]];

// ---------- Firing positions ----------
// A chest-high wall with one tall end. Crouched behind the wall you are hidden, standing you shoot
// over it, behind the tall end you are hidden standing. 0.6 m thick: no gun shoots through it
// (WEAPONS.pierce). (x, z) is where the wall starts, `len` how far it runs along `axis`; the tall
// end stands after it (end 1) or before it (end -1). `put` is box, pair or another mirroring helper.
function nest(put, x, z, axis, len, end, y, wallC, capC, extra) {
  const r = (a0, a1, half, y0, y1, c) => (axis === 'x' ? put(a0, a1, y0, y1, z - half, z + half, c, extra) : put(x - half, x + half, y0, y1, a0, a1, c, extra));
  const a = axis === 'x' ? x : z, p0 = end > 0 ? a + len : a - 0.9;
  r(a, a + len, 0.3, y, y + 1.2, wallC);
  r(end > 0 ? a - 0.05 : a, end > 0 ? a + len : a + len + 0.05, 0.36, y + 1.2, y + 1.3, capC);
  r(p0, p0 + 0.9, 0.4, y, y + 2.2, wallC);
  r(p0 - 0.06, p0 + 0.96, 0.46, y + 2.2, y + 2.32, capC);
}
// upstairs in the south-west corner room (bomb point A) and in its twin in the north-east
nest(pair, -22.5, 23.9, 'x', 3, 1, L1, C.brick, C.trim, BR);

export const FORT = {
  id: 'fort',
  name: 'Форт',
  theme: 'fort',
  groundKind: 'paving',
  menuCam: [30, 34, -0.82],
  sunHeight: 0.62, // the sun stands higher here, or the walls would keep the whole yard in shade
  teamNames: ['Террористы', 'Спецназ'],
  teamGoals: ['Вы террористы: ваш зал на севере форта', 'Вы спецназ: ваш зал на юге форта'],
  bounds: { minX: -28, maxX: 28, minZ: -28, maxZ: 28 },
  doors: [],
  boxes,
  deco,
  models,
  scenery,   // ruins outside the wall: drawn, never touched
  decals,    // ivy, moss and weeds: flat pictures on walls and floors
  puddles,
  torches,
  motes: true,              // dust in the air
  music: '/music/fort.mp3',
  lightTop: 15,             // the baked light reaches up to the top slabs
  // You start with these; everything else has to be found
  loadout: ['pistol', 'knife', 'grenade'],
  // Everything is found on the map here, so nothing is bought and no bomb is played
  modes: ['ffa', 'tdm'],
  spawns: both([
    [-9, 0, -23], [10, 0, -17], [-20, 0, -19], [22, 0, -17], [0, L1, -17], [-19, L1, -24],
    [-15.5, 0, -7], [-26, 0, 9], [-17, L1, -5], [-11.8, 0, 7], [0, 0, -11], [24, L1, -24],
    [6.5, B, -2], [0, B, -15],
  ]),
  teamSpawns: [north, north.map(([x, y, z]) => [-x, y, -z])],
  pickups: [
    { type: 'gun', w: 'rpg', p: [0, 0, 0] },            // under the bridge, seen from every gallery
    { type: 'quad', p: [0, L1, 0] },                    // in the middle of the bridge
    { type: 'invis', p: [-24.75, L3, 0] },              // on the slab over the west roof
    { type: 'shield', p: [24.75, L3, 0] },              // on the slab over the east roof
    { type: 'mega', p: [0, B, 0] },                     // in the middle of the crypt
    { type: 'haste', p: [-26.2, 0, 0] },                // at the back of the west corridors
    { type: 'jump', p: [26.2, 0, 0] },                  // at the back of the east corridors
    ...twice([
      { type: 'gun', w: 'rifle', p: [0, 0, -17.5] }, { type: 'gun', w: 'rifle', p: [-18, L1, -10.5] },
      { type: 'gun', w: 'shotgun', p: [5.5, B, -6.5] }, { type: 'ammo', p: [-20.7, 0, 0] }, { type: 'med', p: [-20, L2, 0] },
      { type: 'med', p: [-6.5, B, 0] }, { type: 'ammo', p: [0, B, -21] }, { type: 'gun', w: 'sniper', p: [15.6, L2 + 1, -15.6] },
      { type: 'ammo', p: [9, L1, -24.5] }, { type: 'ammo', p: [-15.5, 0, -10.5] }, { type: 'ammo', p: [25, L2, -21] },
      { type: 'ammo', p: [9, 0, 8.5] },
      { type: 'armor', p: [-9, L1, -24.5] },             // a vest with a helmet at the far end of each gallery
      { type: 'med', p: [-20, 0, -21] }, { type: 'med', p: [-16, L1, 7] }, { type: 'med', p: [11.8, 0, -11.8] },
      { type: 'med', p: [21, 0, -19] }, { type: 'med', p: [-11.8, L1, -11.8] },
    ]),
  ],
  // Jump pads: step on one and it throws you. v is the launch velocity; the flight is fixed by it.
  pads: both2([
    { x: 5, y: 0, z: -7, v: [0, 16, -4.9] },      // yard -> north gallery, through the gap in the railing
    { x: -5, y: L1, z: -12, v: [0, 14, 22] },     // north gallery -> over the whole yard to the south terrace
    { x: 20, y: L1, z: -21, v: [0, 15.5, 3.3] },  // tower room -> up through the hole onto the deck
    { x: -20, y: L1, z: -16, v: [0, 16, 4.6] },   // north-west terrace -> west roof
    { x: -17.5, y: L2, z: -10, v: [-8.06, 15.5, 7.78] }, // west roof -> the slab above it
    { x: -2.5, y: B, z: -8, v: [0, 15.5, 3.3] },  // crypt -> up the well into the yard
  ]),
  // Lifts: a platform that rises when somebody steps on it, waits at the top and comes back down
  lifts: both2([{ x: -26.5, z: -26.5, half: 1.45, y0: 0.2, y1: L1, exit: [-24, L1, -26] }]),
};
function both2(list) {
  return list.concat(list.map((k) => ({
    ...k, x: -k.x, z: -k.z,
    ...(k.v ? { v: [-k.v[0], k.v[1], -k.v[2]] } : {}),
    ...(k.exit ? { exit: [-k.exit[0], k.exit[1], -k.exit[2]] } : {}),
  })));
}
