// "Fort" — an original deathmatch arena: an old brick fort around an open yard, on three levels.
//   level 0 — the yard, the arcade around it, two halls (north, south), narrow corridors (west, east)
//   level 1 — the gallery over the arcade, a bridge across the yard, hall roofs, two-storey loggias
//   level 2 — the loggia roofs and two sniper towers (north-east, south-west)
// Ways up: stairs in the halls, lifts in the north-west and south-east corners, jump pads.
// Like the Desert, the fort is point-symmetric: the south is the north turned by 180 degrees.
// Guns lie around the map (MAP.loadout says what you start with); the strongest things are
// in the open — on the bridge and under it — or up on the roofs.

import { modelPlacer } from './map-models.js';

const C = {
  ground: 0x8c8982, brick: 0x9c5f4a, brick2: 0x8a5644, stone: 0xa5a29b, trim: 0xc6c3ba, dark: 0x6e675d,
  plaster: 0xc9bfa8, metal: 0x77808a, plank: 0x8a6240, crate: 0xb07a3a, sandbag: 0xb9a37a,
  roof: 0x5d5f63, red: 0xa8322c, blue: 0x2f5f8a,
};
const BR = { kind: 'brick' }, ST = { kind: 'stone' }, WD = { kind: 'planks' }, MT = { kind: 'metal' }, PL = { kind: 'plaster' };
const L1 = 4, L2 = 8, CEIL = 3.6; // floor heights; slabs are 0.4 thick

const boxes = [], deco = [], models = [];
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

// ---------- Ground and the outer wall ----------
box(-29, 29, -1, 0, -29, 29, C.ground, { ground: true });
pair(-29, 29, 0, 11, -29, -28, C.brick2, BR);
pair(-29, -28, 0, 11, -28, 28, C.brick2, BR);
pair(-29.2, 29.2, 11, 11.4, -29.2, -27.8, C.trim, ST); // capstones
pair(-29.2, -27.8, 11, 11.4, -27.8, 27.8, C.trim, ST);
// pilasters and a stone band where the wall stands above the terraces and roofs, and team banners
for (let x = -21; x <= 21; x += 7) pair(x - 0.4, x + 0.4, L1, 11, -28, -27.6, C.brick, BR);
for (let z = -21; z <= 21; z += 7) pair(-28, -27.6, L2, 11, z - 0.4, z + 0.4, C.brick, BR);
pair(-13.5, 13.5, 9.2, 9.6, -28, -27.85, C.trim, ST);
for (const x of [-10.5, 10.5]) {
  box(x - 0.9, x + 0.9, 5.4, 8.8, -27.99, -27.93, C.red, { kind: 'cloth' });
  box(-x - 0.9, -x + 0.9, 5.4, 8.8, 27.93, 27.99, C.blue, { kind: 'cloth' });
}

deco.push({ minX: -120, maxX: 120, minZ: -120, maxZ: 120, color: C.ground, kind: 'paving', y: -0.06 }); // the land outside, seen over the wall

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
floor(-28, 28, -28, -13.75, 0xa39c8f, 'tiles', 0.006);  // halls and corner rooms
floor(-28, -13.75, -13.75, 13.75, 0x8f897e, 'tiles', 0.006); // corridors
floor(-28, -13.9, -13.5, 13.5, C.roof, 'asphalt', L2 + 0.006);
deco.push({ minX: -1.6, maxX: 1.6, minZ: -1.6, maxZ: 1.6, color: 0x5a554d, kind: 'tiles', y: 0.008 });

const both = (list) => list.concat(list.map(([x, y, z]) => [-x, y, -z]));
const twice = (list) => list.flatMap((k) => [k, { ...k, p: [-k.p[0], k.p[1], -k.p[2]] }]);
const north = [[-9, 0, -23], [-3, 0, -17], [4, 0, -23], [10, 0, -17], [-20, 0, -17], [-18, 0, -23], [22, 0, -17], [18, 0, -21]];

export const FORT = {
  id: 'fort',
  name: 'Форт',
  theme: 'fort',
  groundKind: 'paving',
  menuCam: [30, 34, -0.82],
  sunHeight: 0.62, // the sun stands higher here, or the walls would keep the whole yard in shade
  teamNames: ['Север', 'Юг'],
  teamGoals: ['Вы в банде: ваш зал на севере форта', 'Вы из полиции: ваш зал на юге форта'],
  bounds: { minX: -28, maxX: 28, minZ: -28, maxZ: 28 },
  doors: [],
  boxes,
  deco,
  models,
  // You start with these; everything else has to be found
  loadout: ['pistol', 'knife', 'grenade'],
  spawns: both([
    [-9, 0, -23], [10, 0, -17], [-20, 0, -18], [22, 0, -17], [0, L1, -17], [-19, L1, -24],
    [-15.5, 0, -7], [-26, 0, 9], [-17, L1, -5], [-11.8, 0, 7], [0, 0, -11.9], [24, L1, -24],
  ]),
  teamSpawns: [north, north.map(([x, y, z]) => [-x, y, -z])],
  pickups: [
    { type: 'gun', w: 'rpg', p: [0, 0, 0] },            // under the bridge, seen from every gallery
    { type: 'quad', p: [0, L1, 0] },                    // in the middle of the bridge
    { type: 'invis', p: [-20, L2, 0] },                 // on the west roof
    { type: 'mega', p: [20, L2, 0] },                   // on the east roof
    { type: 'haste', p: [-26.2, 0, 0] },                // at the back of the west corridors
    { type: 'jump', p: [26.2, 0, 0] },                  // at the back of the east corridors
    ...twice([
      { type: 'gun', w: 'rifle', p: [0, 0, -17.5] }, { type: 'gun', w: 'rifle', p: [-18, L1, -10.5] },
      { type: 'gun', w: 'shotgun', p: [-20.7, 0, 0] }, { type: 'gun', w: 'sniper', p: [15.6, L2 + 1, -15.6] },
      { type: 'ammo', p: [9, L1, -24.5] }, { type: 'ammo', p: [-15.5, 0, -10.5] }, { type: 'ammo', p: [25, L2, -21] },
      { type: 'ammo', p: [9, 0, 8.5] },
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
