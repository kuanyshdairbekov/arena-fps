// "Полигон" — an original map for the training mode only: an army firing range in the steppe.
// Nobody fights here. The enemies are targets (MAP.targets): soldiers who never shoot, and
// either stand, crouch, or walk from side to side (server/practice.js moves them).
//   south       — the barracks (a dormitory and an armoury) and the parade ground with a flag
//   the line    — a roofed firing line with three lanes side by side, all shooting north:
//                 lane 1 for pistols and shotguns (7 to 18 m), lane 2 for the rifle (25 to 55 m,
//                 two targets on the move), lane 3 for the sniper rifle (50 to 90 m, a runner,
//                 a target that looks out from behind a slab), with a watch tower to shoot from
//   west        — the grenade and launcher pit: a throwing wall, a knot of targets in a ring of
//                 sandbags, and an old truck further out
//   east        — the assault house: plywood rooms without a roof, a target behind every corner
// The north end is an earth bank that stops the bullets. Flags, signs and the far steppe are
// drawn by range-look.js.

import { modelPlacer } from './map-models.js';

const C = {
  steppe: 0xc4b48e, concrete: 0xa9a59c, slab: 0xb1ada3, fence: 0xa5a29a, steel: 0x8d959c, green: 0x5b6b4f,
  crate: 0xb07a3a, sandbag: 0xb9a37a, planks: 0xb79a6c, plaster: 0xd6d0c0, roof: 0x55634c, earth: 0xa8946c, bed: 0x6b7460,
};
const CO = { kind: 'stone' }, MT = { kind: 'metal' }, FN = { kind: 'brick' }, PK = { kind: 'planks' }, PL = { kind: 'plaster' }, SB = { kind: 'sandbag' };
const HID = { hidden: true };
const X = 44, ZS = 44, ZN = -96;   // the fence east and west, the fence in the south, the bank in the north
const LINE = 5;                    // where the shooter stands: distances on the signs are measured from here
const TOWER = 5;                   // the deck of the watch tower

const boxes = [], deco = [], models = [], doorways = [], signs = [], flags = [];
function box(x0, x1, y0, y1, z0, z1, color, extra = {}) {
  boxes.push({
    minX: Math.min(x0, x1), maxX: Math.max(x0, x1),
    minY: Math.min(y0, y1), maxY: Math.max(y0, y1),
    minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1),
    color, ...extra,
  });
}
const cbox = (x, z, w, d, h, y0, color, extra) => box(x - w / 2, x + w / 2, y0, y0 + h, z - d / 2, z + d / 2, color, extra);
const crate = (x, z, s = 1.2, y = 0) => cbox(x, z, s, s, s, y, C.crate, { kind: 'crate' });
const bags = (x0, x1, z0, z1, h = 1.1, y = 0) => box(x0, x1, y, y + h, z0, z1, C.sandbag, SB);
const block = (x, z, along = 'x', n = 2, len = 2.4) => (along === 'x' ? cbox(x, z, len, 0.6, 0.6 * n, 0, C.concrete, CO) : cbox(x, z, 0.6, len, 0.6 * n, 0, C.concrete, CO));
// A wall along x (at depth z = at) or along z (at x = at), with openings [{ a, b, lo, hi }]
function wall(axis, at, from, to, y0, y1, holes, color, extra, t = 0.3) {
  for (const h of holes) if (h.door) doorways.push({ axis, at, a: h.a, b: h.b, y: h.lo });
  const cuts = [...new Set([from, to, ...holes.flatMap((h) => [h.a, h.b])])].filter((v) => v >= from && v <= to).sort((p, q) => p - q);
  const put = (a, b, lo, hi) => (axis === 'x' ? box(a, b, lo, hi, at - t / 2, at + t / 2, color, extra) : box(at - t / 2, at + t / 2, lo, hi, a, b, color, extra));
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
const door = (a, b, h = 2.3) => ({ a, b, lo: 0, hi: h, door: true });
const win = (a, b) => ({ a, b, lo: 1.0, hi: 2.2 });
const paint = (x0, x1, z0, z1, color, kind, y = 0) => deco.push({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), color, kind, y: y + 0.006 });
// A board on two posts (range-look.js writes the text): turn 0 faces south, towards the shooter
const sign = (x, z, text, o = {}) => signs.push({ x, z, text, y: 1.5, w: 1.5, h: 0.6, turn: 0, ...o });

// ---------- The steppe, the fence, the bank that stops the bullets ----------
box(-X - 3, X + 3, -6, 0, ZN - 3, ZS + 3, C.steppe, { ground: true });
box(-X, X, 0, 3, ZS, ZS + 0.4, C.fence, FN);
box(-X - 0.4, -X, 0, 3, ZN, ZS + 0.4, C.fence, FN);
box(X, X + 0.4, 0, 3, ZN, ZS + 0.4, C.fence, FN);
for (const [h0, h1, d] of [[0, 2.2, 7], [2.2, 4.6, 4.6], [4.6, 7, 2.2]]) box(-X, X, h0, h1, ZN, ZN + d, C.earth, { kind: 'sand' });
// above the fence and the bank: nothing you can see, nothing you can pass
box(-X, X, 3, 40, ZS, ZS + 0.4, 0, { hidden: true, sky: true });
box(-X - 0.4, -X, 3, 40, ZN, ZS + 0.4, 0, { hidden: true, sky: true });
box(X, X + 0.4, 3, 40, ZN, ZS + 0.4, 0, { hidden: true, sky: true });
box(-X, X, 7, 40, ZN, ZN + 0.4, 0, { hidden: true, sky: true });

// ---------- The barracks: a dormitory in the west, the armoury in the east ----------
const BH = 4;     // high enough to stand on the wardrobe: a head that meets the ceiling gets pushed out through the wall
wall('x', 30, -11.2, 11.2, 0, BH, [door(-7, -5), win(-2.5, 1.5), door(6.4, 8.4)], C.plaster, PL, 0.4);
wall('x', 42, -11.2, 11.2, 0, BH, [win(-8, -5), win(-2, 1), win(6, 9)], C.plaster, PL, 0.4);
wall('z', -11, 30.2, 41.8, 0, BH, [win(34, 38)], C.plaster, PL, 0.4);
wall('z', 11, 30.2, 41.8, 0, BH, [door(35, 37)], C.plaster, PL, 0.4);
wall('z', 4, 30.2, 41.8, 0, BH, [door(32.4, 34.2)], C.plaster, PL, 0.3);
box(-11.8, 11.8, BH, BH + 0.3, 29.2, 42.8, C.roof, MT);
box(-10.8, 10.8, BH - 0.06, BH, 30.2, 41.8, 0xd8d2c2, PL);            // a whitewashed ceiling under the metal
paint(-10.8, 10.8, 30.2, 41.8, 0x8f8a80, 'paving');
cbox(-7.5, 34.2, 2.2, 1, 0.8, 0, C.planks, PK);                    // the table
// the armoury: a counter, crates of ammunition
box(5, 8.4, 0, 1, 38.6, 39.2, C.planks, PK);
crate(10, 31.2, 1.1); crate(10, 32.4, 1); crate(10.05, 31.5, 0.8, 1.1);

// ---------- The parade ground ----------
paint(-18, 18, 13, 29.8, C.slab, 'paving');
for (const z of [16, 21, 26]) paint(-16, 16, z - 0.07, z + 0.07, 0xe8e4d8, undefined, 0.004);   // lines to stand along
cbox(0, 20.5, 1.4, 1.4, 0.4, 0, C.concrete, CO);                   // the foot of the flagpole
cbox(0, 20.5, 0.16, 0.16, 8, 0.4, C.steel, { ...HID, draw: 'pole' });
flags.push({ x: 0, y: 8.2, z: 20.5 });

// ---------- The firing line: a roof on posts, a counter in each lane ----------
const SHED = [-31, 17];
box(SHED[0], SHED[1], 3, 3.2, LINE - 0.6, LINE + 5.6, C.roof, MT);
box(SHED[0] + 0.1, SHED[1] - 0.1, 2.94, 3, LINE - 0.5, LINE + 5.5, 0xf2eee2, PL);   // boards under the sheet metal: bare metal overhead is black
paint(SHED[0], SHED[1], LINE - 0.6, LINE + 5.6, C.slab, 'paving');
for (const x of [-30.7, -23, -15, -7, 1, 9, 16.7]) for (const z of [LINE - 0.3, LINE + 5.3]) cbox(x, z, 0.24, 0.24, 3, 0, C.steel, MT);
// lanes: [from, to, what it is for]
const LANES = [[-31, -15, 'ПИСТОЛЕТ · ДРОБОВИК'], [-15, 1, 'АВТОМАТ'], [1, 17, 'СНАЙПЕРКА']];
for (const [a, b, name] of LANES) {
  box(a + 2, b - 2, 0, 0.95, LINE - 0.4, LINE, C.planks, PK);      // the counter; there is a way round it at each end
  signs.push({ x: (a + b) / 2, z: LINE + 5.45, y: 2.45, w: 6.4, h: 0.5, turn: 0, text: name, hang: true });
}
// low sandbag walls between the lanes, as far as the nearest targets
bags(-15.3, -14.7, -9, LINE - 0.4); bags(0.7, 1.3, -9, LINE - 0.4);
// distances: a board, and a white line across the lane
for (const [a, b, ds] of [[-31, -15, [10, 25]], [-15, 1, [25, 50]], [1, 30, [50, 75, 90]]]) for (const d of ds) paint(a + 0.4, b - 0.4, LINE - d - 0.06, LINE - d + 0.06, 0xe8e4d8, undefined, 0.004);
for (const [d, x] of [[10, -15], [25, -15], [50, 1], [75, 1], [90, 1]]) sign(x, LINE - d, `${d} м`, { w: 1.1, h: 0.5, y: 1.2 });

// lane 1: close work
bags(-28.5, -25.5, -2.6, -2, 0.8); crate(-20.2, -8.2); crate(-22.6, -14.2, 1.3);
// lane 2: the rifle
block(-11, -21.2, 'x', 1); block(-4, -36.2, 'x', 1); block(-9, -51.2, 'x', 1);
bags(-6.5, -3.5, -24.6, -24, 0.9); crate(-12.6, -44, 1.3);
// lane 3: long shots
block(8, -46.2, 'x', 1); block(16, -66.2, 'x', 1); block(10, -86.2, 'x', 1);
box(20.5, 23.5, 0, 0.95, -74.2, -73.8, C.concrete, CO);            // a crouching target hides behind this one up to the chest
box(21.4, 23.6, 0, 2.6, -87.5, -87, C.concrete, CO);               // and one steps out from behind this slab
box(27.5, 28.1, 0, 2.2, -60, -56, C.concrete, CO);                 // where the runner turns round, out of sight for a moment
box(2.9, 3.5, 0, 2.2, -60, -56, C.concrete, CO);

// ---------- The watch tower beside the line ----------
const TW = [21, 27, 5, 11]; // x0, x1, z0, z1
box(TW[0], TW[1], TOWER - 0.25, TOWER, TW[2], TW[3], C.planks, PK);
for (const x of [TW[0] + 0.2, TW[1] - 0.2]) for (const z of [TW[2] + 0.2, TW[3] - 0.2]) {
  cbox(x, z, 0.3, 0.3, TOWER - 0.25, 0, C.steel, MT);
  cbox(x, z, 0.2, 0.2, 2.9, TOWER, C.steel, MT);
}
box(TW[0] - 0.4, TW[1] + 0.4, TOWER + 2.9, TOWER + 3.05, TW[2] - 0.4, TW[3] + 0.4, C.roof, MT);
box(TW[0] - 0.3, TW[1] + 0.3, TOWER + 2.84, TOWER + 2.9, TW[2] - 0.3, TW[3] + 0.3, 0xf2eee2, PL);
box(TW[0], TW[1], TOWER, TOWER + 0.95, TW[2], TW[2] + 0.12, C.planks, PK);            // the parapet you shoot over
box(TW[0], TW[0] + 0.12, TOWER, TOWER + 0.95, TW[2], TW[3], C.planks, PK);
box(TW[1] - 0.12, TW[1], TOWER, TOWER + 0.95, TW[2], TW[3], C.planks, PK);
box(TW[0], 24, TOWER, TOWER + 0.95, TW[3] - 0.12, TW[3], C.planks, PK);               // the stairs come up beside it
{ // stairs from the parade ground side
  const n = 15, run = 0.5;
  for (let i = 0; i < n; i++) box(24.2, 26.6, 0, (i + 1) * (TOWER / n), TW[3] + (n - i) * run, TW[3] + (n - i - 1) * run, C.planks, { ...PK, step: true });
}

// ---------- West: grenades and the launcher ----------
bags(-43, -35, 1.4, 2, 1.2);                                       // the wall you throw from behind
sign(-39, 2.6, 'ГРАНАТЫ · ГРАНАТОМЁТ', { w: 4.6, h: 0.5, y: 1.9 });
// the ring the targets stand in, 18 m out
bags(-42, -34, -13.6, -13, 0.7); bags(-42, -34, -22, -21.4, 0.7);
bags(-42.6, -42, -21.4, -13.6, 0.7); bags(-34, -33.4, -21.4, -13.6, 0.7);
block(-38, -30, 'x', 2); crate(-41.5, -31, 1.3);
sign(-33, -17.5, '20 м', { w: 1.1, h: 0.5, y: 1.2 }); sign(-33, -40, '45 м', { w: 1.1, h: 0.5, y: 1.2 });
bags(-32.6, -32, -8, LINE - 0.4);                                  // keeps what flies out of the pit off lane 1

// ---------- East: the assault house (walls of plywood, no roof) ----------
const HX0 = 31, HX1 = 43, HH = 2.6, PLY = [C.planks, PK, 0.2];
wall('x', 0, HX0, HX1, 0, HH, [door(36, 38)], ...PLY);
wall('x', -32, HX0, HX1, 0, HH, [door(39.6, 41.6)], ...PLY);
wall('z', HX0, -31.9, -0.1, 0, HH, [], ...PLY);
wall('z', HX1, -31.9, -0.1, 0, HH, [], ...PLY);
wall('x', -8, HX0 + 0.1, HX1 - 0.1, 0, HH, [door(32, 34)], ...PLY);
wall('x', -16, HX0 + 0.1, HX1 - 0.1, 0, HH, [door(40, 42)], ...PLY);
wall('z', 37, -23.9, -16.1, 0, HH, [door(-21, -19)], ...PLY);
wall('x', -24, HX0 + 0.1, HX1 - 0.1, 0, HH, [door(32, 34), door(40, 42)], ...PLY);
paint(HX0, HX1, -32, 0, 0x8a8478, 'paving');
crate(34.4, -13.2, 1.1); crate(40.6, -4.2, 1.1); crate(36.8, -29.4, 1.2); bags(38.2, 41, -27.3, -26.7, 0.9);
sign(34, 0.6, 'ШТУРМОВОЙ ДОМ', { w: 3.4, h: 0.5, y: 2.9, hang: true });

// ---------- Furniture and machines (map-models.js) ----------
const place = modelPlacer(models, (x0, x1, y0, y1, z0, z1) => box(x0, x1, y0, y1, z0, z1, C.steel, { hidden: true, model: true }));
const SOFT = { solid: false };
// the dormitory: lockers, chairs at the table
for (const z of [31.6, 32.5, 33.4]) place('cabinet', -10.35, z, { turn: 1 });
for (const x of [-9.6, -6.9, -4.2, -1.5]) place('range-bunk', x, 40.7, { turn: 1 });   // two-tier beds along the back wall
place('chair', -7.9, 33.2, { ...SOFT }); place('chair', -7, 35.2, { turn: 2, skew: 0.3, ...SOFT });
place('wardrobe', 3.4, 38, { turn: 3 }); place('bench', -3.75, 31, { turn: 2 });
// the armoury
for (const z of [38.3, 39.5, 40.7]) place('range-gunrack', 10.5, z, { turn: 3 });   // rifles in a row along the wall
place('workbench', 4.75, 36.6, { turn: 1 }); place('barrel', 4.8, 31);
place('range-ammo', 5.2, 40.9, { turn: 1 });
place('range-ammo', -20.5, 9.9); place('range-ammo', 4.6, 9.9, { turn: 2 }); place('range-ammo', 33.2, 5.2, { turn: 1 });
// around the parade ground and the line
place('truck', -24, 34, { turn: 1 }); place('genset', 15.5, 31.5, { turn: 3 });
place('floodlight', -19.5, 13.5, { turn: 1 }); place('floodlight', 19, 29, { turn: 3 });
place('range-gunrack', -11, 10.25); place('range-gunrack', 12.5, 10.25);
place('range-tent', -34, 19, { turn: 1 }); place('range-tent', -34, 25.6, { turn: 1 });   // the field camp west of the parade ground
place('bench', -12, 12.2); place('bench', 9, 12.2); place('picnic', 17, 22, { turn: 1 });
place('barrel', -30.2, 9.6); place('barrel', -29.4, 10); place('tyres', 16, 9.8);
// on the lanes: things for the targets to stand beside
place('tyres', -18.5, -2.6); place('tyres', -17.7, -2.9); place('barrel', -26.6, -13.4);
place('tyres', -1.4, -30); place('barrel', -13.2, -33); place('tyres', 6, -52); place('barrel', 14.5, -41);
place('range-apc', -38, -40.4);                                    // a burnt-out carrier: what the launcher is fired at
place('tyres', -35.6, -16.2); place('barrel', -40.6, -19.8);
place('tyres', 28.6, -4); place('barrel', 29.4, 2.4);
// plywood figures: spares by the line, and a row against the bank for anyone who wants a still mark far away
place('range-target', 15.6, 4.2, { skew: 0.25, ...SOFT }); place('range-target', 16.2, 4.5, { skew: -0.2, ...SOFT });
for (const x of [-27, -23, -19]) place('range-target', x, -21, SOFT);
for (const x of [-12, -8, -4]) place('range-target', x, -62, SOFT);
for (const x of [3, 6.5, 13, 19.5]) place('range-target', x, -91, { y: 2.2, ...SOFT });

// ---------- Targets ----------
// p: where it stands (or starts); to: [x, z] of the other end of its walk; speed in m/s; wait: ms at each end;
// crouch: sits; face: 'move' looks where it walks (the others face the shooter in the south)
const stand = (x, z, o = {}) => ({ p: [x, 0, z], ...o });
const walk = (x0, x1, z, speed, o = {}) => ({ p: [x0, 0, z], to: [x1, z], speed, wait: 600, ...o });
const targets = [
  // lane 1
  stand(-27, -1), stand(-21, -7), stand(-25, -13, { crouch: true }), walk(-29, -17, -10, 2.2),
  // lane 2
  stand(-11, -20), stand(-4, -35), stand(-9, -50), walk(-13, -1, -27, 3), walk(-13, -1, -42, 5.6, { wait: 300 }),
  // lane 3
  stand(8, -45), stand(16, -65), stand(10, -85), stand(22, -75, { crouch: true }),
  walk(4.4, 26.6, -58, 7.4, { face: 'move', wait: 1500 }),
  walk(22.5, 25.4, -88, 3, { wait: 2500 }),
  // the pit: four close together, one beside the truck
  stand(-38, -16), stand(-39.6, -17.6), stand(-36.4, -17.6), stand(-38, -19.6, { crouch: true }), stand(-34.6, -37.2),
  // the assault house
  stand(41.6, -6.4), stand(33, -13.2, { crouch: true }), stand(32.4, -22.4), { p: [41, 0, -23], to: [41, -17], speed: 2.4, wait: 900 },
  stand(41.4, -30.2), walk(32.2, 34.6, -30.4, 2.6, { wait: 1800 }),
];

const west = [[-14, 0, 22], [-10, 0, 26.5], [-12, 0, 17], [-16, 0, 27], [-5, 0, 18.5]];
export const RANGE = {
  id: 'range',
  name: 'Полигон',
  theme: 'range',
  modes: ['practice'],      // only the training mode is played here, and it is played only here (modesOf in map.js)
  steps: 'stone',
  groundKind: 'sand',
  sunHeight: 0.62,
  light: { horizon: 0xdfd8c4, skyTop: 0x3f7ac4, sun: 0xfff0d2, sunPower: 4.6, sunColor: 0xfff0d6, hemi: [0xd6e2f5, 0xa08e6c, 0.6], air: [0.0034, 0.05, 1.0, -4], tone: [1.2, 0.3, 0.34] },
  // the same surfaces as Baikonur: both are army sites in the same steppe
  photo: {
    kinds: { sand: 'hf_steppe', paving: 'hf_slabs', stone: 'hf_concrete', brick: 'hf_fence', metal: 'hf_steel', crate: 'hf_crate', sandbag: 'hf_sandbags', planks: 'weathered_planks', plaster: 'white_plaster_rough_01' },
    tint: { sand: 0.45, paving: 0.2, stone: 0.3, brick: 0.2, metal: 0.6, planks: 0.5, plaster: 0.5 },
    gain: { sand: 1.0, paving: 1.1, stone: 1.1, brick: 1.1, metal: 1.7, crate: 1.5, sandbag: 1.15, planks: 1.5 },
    scale: { sand: 7, paving: 4.4, stone: 2.4, brick: 3, metal: 2.4 },
  },
  menuCam: [34, 22, -0.45],
  music: '/music/baikonur.mp3',
  ambience: 'baikonur',     // the same wind over the same steppe
  teamNames: ['Террористы', 'Спецназ'],
  teamGoals: ['', ''],
  bounds: { minX: -X, maxX: X, minZ: ZN, maxZ: ZS, maxY: 10 },
  doors: [],
  boxes,
  deco,
  models,
  doorways, signs, flags, targets,
  dims: { LINE, TOWER, X, ZS, ZN },
  lightTop: 10,
  // the squares that start a timed test when somebody steps on them (PRACTICE in map.js)
  drillPads: [{ x: -7, z: 11.5 }, { x: 37, z: 3.2 }],
  spawns: [
    [-8.5, 0, 36.6], [-5, 0, 37.6], [-2, 0, 33.5], [1.5, 0, 36.5], [7.5, 0, 35.5],
    [-12, 0, 24], [0, 0, 25.5], [12, 0, 24], [-6, 0, 18], [6, 0, 18],
  ],
  teamSpawns: [west, west.map(([x, y, z]) => [-x, y, z])],
  pickups: [
    { type: 'ammo', p: [-23, 0, 7.5] }, { type: 'ammo', p: [-9.5, 0, 7.5] }, { type: 'ammo', p: [9, 0, 7.5] },
    { type: 'ammo', p: [22.2, TOWER, 9.6] }, { type: 'ammo', p: [-39, 0, 4.5] }, { type: 'ammo', p: [34, 0, 3] }, { type: 'ammo', p: [8.6, 0, 32.6] },
    { type: 'med', p: [6.2, 0, 37.4] }, { type: 'med', p: [0, 0, 12] }, { type: 'med', p: [-41.5, 0, 6] }, { type: 'med', p: [40.6, 0, -34.5] },
  ],
};
