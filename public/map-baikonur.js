// "Baikonur" — an original map: a rocket on its launch table in the steppe, at sunrise.
//   level -1 — the flame trench: a concrete channel that runs west to east under the table
//   level 0  — the steppe inside the fence, and two bunkers in the body of the table,
//              with slit windows into the trench (a generator hall and a control room each)
//   level 1  — the deck of the launch table around the rocket, and the two rail bridges onto it
//   level 2  — two service platforms beside the rocket, and the platforms of two lattice masts
// Ways up and down: stairs at both ends of the trench and from each bunker into it, stairs and
// the rail ramps onto the deck, stairs to the service platforms, a lift and a jump pad to each mast.
// Long open lines (the trench, the deck, mast to mast) are the point of the map; the fuel store,
// the wagons and the concrete blocks are there to cross them alive.
// Like the other maps it is point-symmetric: the south is the north turned by 180 degrees.
// Round and lattice things (the rocket, tanks, masts, rails) are plain boxes here, for the physics;
// baikonur-look.js draws them as what they are.

import { modelPlacer } from './map-models.js';

const C = {
  steppe: 0xc4b48e, concrete: 0xa9a59c, slab: 0xb1ada3, fence: 0xa5a29a, steel: 0x9aa3ab, dark: 0x4a4f56,
  green: 0x5b6b4f, white: 0xe4e2dc, crate: 0xb07a3a, sandbag: 0xb9a37a, yellow: 0xc9a227, rust: 0x8a5a3c,
};
const CO = { kind: 'stone' }, SL = { kind: 'paving' }, MT = { kind: 'metal' }, FN = { kind: 'brick' };
const HID = { hidden: true };
const X = 46, Z = 38;                 // the fence
const TR = -4, L1 = 4, CEIL = 3.6;    // trench floor, deck, bunker ceiling
const G = 8, M = 8.8, HUT = 4.4;      // service platforms, mast platforms, the roof you drop to from a mast

const boxes = [], deco = [], models = [], doorways = [], lamps = [], rails = [], masts = [], pipes = [];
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
const crate = (x, z, s = 1.3, y = 0) => cpair(x, z, s, s, s, y, C.crate, { kind: 'crate' });
const bags = (x0, x1, z0, z1, h = 1.1, y = 0) => pair(x0, x1, y, y + h, z0, z1, C.sandbag, { kind: 'sandbag' });
// a foundation block: the grey concrete brick every building site in the steppe is full of
const block = (x, z, along = 'x', n = 2, len = 2.4, y = 0) => (along === 'x' ? cpair(x, z, len, 0.6, 0.6 * n, y, C.concrete, CO) : cpair(x, z, 0.6, len, 0.6 * n, y, C.concrete, CO));
// A wall along x (at depth z) or along z (at x), with openings [{ a, b, lo, hi }]
function wall(axis, at, from, to, y0, y1, holes, color = C.concrete, extra = CO, t = 0.5) {
  for (const h of holes) if (h.door) doorways.push({ axis, at, a: h.a, b: h.b, y: h.lo }, { axis, at: -at, a: -h.b, b: -h.a, y: h.lo });
  const cuts = [...new Set([from, to, ...holes.flatMap((h) => [h.a, h.b])])].filter((v) => v >= from && v <= to).sort((p, q) => p - q);
  const put = (a, b, lo, hi) => (axis === 'x' ? pair(a, b, lo, hi, at - t / 2, at + t / 2, color, extra) : pair(at - t / 2, at + t / 2, lo, hi, a, b, color, extra));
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
const door = (a, b, y = 0, h = 2.6) => ({ a, b, lo: y, hi: y + h, door: true });
const slit = (a, b, y = 0) => ({ a, b, lo: y + 1.05, hi: y + 1.95 });
// Steps rising from p0 to p1 along an axis, solid down to y0; [a, b] is the width across
function stairs(axis, p0, p1, a, b, y0, y1, n, color = C.concrete, extra = CO) {
  const run = (p1 - p0) / n, rise = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const s = p0 + i * run, e = s + run, top = y0 + (i + 1) * rise;
    if (axis === 'x') pair(s, e, y0, top, a, b, color, extra); else pair(a, b, y0, top, s, e, color, extra);
  }
}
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
// a steel parapet, waist high
const rail = (x0, x1, z0, z1, y, h = 1) => pair(x0, x1, y, y + h, z0, z1, C.steel, MT);

// ---------- The steppe, the fence, the trench ----------
pair(-X - 3, X + 3, -6, 0, -Z - 3, -4, C.steppe, { ground: true });
pair(-X - 3, -36, -6, 0, -4, 4, C.steppe, { ground: true });
box(-36, 36, -6, TR, -4, 4, C.slab, SL);
pair(-36, 36, TR, 0, -4, -3.85, C.concrete, CO);                 // the trench walls
stairs('x', -30, -36, -3.85, 3.85, TR, 0, 12);                   // out of the trench at each end
// the fence: concrete panels, and above them nothing you can see but nothing you can pass
for (const [a, b, c, e] of [[-X - 0.4, -3, C.fence, FN], [-3, 3, C.green, MT], [3, X + 0.4, C.fence, FN]]) pair(a, b, 0, 3, -Z - 0.4, -Z, c, e);
pair(-X - 0.4, -X, 0, 3, -Z, Z, C.fence, FN);
pair(-X - 0.4, X + 0.4, 3, 40, -Z - 0.4, -Z, 0, { hidden: true, sky: true });
pair(-X - 0.4, -X, 3, 40, -Z, Z, 0, { hidden: true, sky: true });
// what the flames hit: a stepped concrete wedge under the rocket
box(-3, 3, TR, TR + 0.5, -2.1, 2.1, C.concrete, CO);
box(-1.8, 1.8, TR + 0.5, TR + 1, -1.3, 1.3, C.concrete, CO);
// low walls along the open trench, with gaps to jump in
pair(17, 24, 0, 0.9, -4.5, -4.2, C.concrete, CO); pair(27, 34, 0, 0.9, -4.5, -4.2, C.concrete, CO);
pair(-34, -27, 0, 0.9, -4.5, -4.2, C.concrete, CO); pair(-24, -19, 0, 0.9, -4.5, -4.2, C.concrete, CO);

// ---------- The launch table: two bunkers and the deck over them ----------
// north bunker (the south one is its mirror): a generator hall in the west, the control room in the east
wall('x', -10.25, -14.5, 14.5, 0, CEIL, [door(-12.5, -10.5), door(-1.5, 1.5)]);
wall('x', -4.1, -14.5, 14.5, 0, CEIL, [door(-10, -8), slit(-6.5, -3.5), slit(5.5, 8.5), slit(10, 12.5)]); // the side towards the trench
wall('z', -14.25, -10, -4.35, 0, CEIL, [door(-8.2, -6.2)]);
wall('z', 14.25, -10, -4.35, 0, CEIL, [door(-8.2, -6.2)]);
wall('z', 4, -10, -4.35, 0, CEIL, [door(-8, -6.2)], C.concrete, CO, 0.3);
// from the generator hall down into the trench
stairs('x', -16, -10, -3.85, -2.4, TR, 0, 12);
pair(-10, -8, TR, 0, -3.85, -2.4, C.concrete, CO);
// the deck, with the pit the rocket hangs in
const PIT = [-3.4, 3.4, -3.4, 3.4];
for (const [a, b, c, d] of plates(-14.5, 14.5, -11.5, 11.5, [PIT])) box(a, b, CEIL, L1, c, d, C.slab, SL);
// parapets round the deck; the gaps are the bridge, the stairs and two places to drop into the trench
for (const [a, b] of [[-14.5, -3], [3, 5], [7.6, 14.5]]) pair(a, b, L1, L1 + 0.9, -11.5, -11.2, C.concrete, CO);
for (const [a, b] of [[-11.5, -1.6], [1.6, 11.5]]) pair(14.2, 14.5, L1, L1 + 0.9, a, b, C.concrete, CO);
// stairs from the ground onto the deck, along the north wall
stairs('x', 13, 7.6, -13.4, -11.5, 0, L1, 12);
pair(5, 7.6, 0, L1, -13.4, -11.5, C.concrete, CO);

// ---------- The rail ramp and the bridge onto the deck ----------
stairs('z', -34, -22, -3, 3, 0, L1, 16, C.slab, SL);
pair(-3, 3, CEIL, L1, -22, -11.5, C.slab, SL);
for (const x of [-2.5, 2.5]) cpair(x, -16.5, 0.7, 0.7, CEIL, 0, C.concrete, CO);
for (const x of [-2.95, 2.95]) rail(x - 0.05, x + 0.05, -22, -11.5, L1, 0.9);
// (the sloping part is drawn one step short, so that it lies on the front edges of the steps)
rails.push({ x: 0, z0: -Z, z1: -34.75, y0: 0, y1: 0 }, { x: 0, z0: -34.75, z1: -22.75, y0: 0, y1: L1 }, { x: 0, z0: -22.75, z1: -3.4, y0: L1, y1: L1 }, { x: 10, z0: -Z, z1: -23, y0: 0, y1: 0 });

// ---------- The rocket and the service platforms beside it ----------
box(-2.3, 2.3, 0.8, 31, -2.3, 2.3, C.white, { hidden: true, draw: 'rocket' });
stairs('z', -9.6, -3.6, 8.8, 10.6, L1, G, 12, C.steel, MT);        // east platform: up from the north (west: from the south)
pair(5.6, 10.8, G - 0.4, G, -3.6, 3.6, C.steel, MT);
for (const [x, z] of [[5.9, 3.3], [10.5, 3.3], [5.9, -3.3]]) cpair(x, z, 0.4, 0.4, G - 0.4 - L1, L1, C.steel, MT);
rail(5.6, 8.8, -3.6, -3.5, G); rail(10.7, 10.8, -3.6, 3.6, G); rail(5.6, 10.8, 3.5, 3.6, G);
rail(5.6, 5.7, -3.6, -1.2, G); rail(5.6, 5.7, 1.2, 3.6, G);          // towards the rocket: a gap, and a long way down
cpair(12, 0, 2.2, 2.2, 23 - L1, L1, C.green, { ...HID, draw: 'tower' }); // the service tower behind the platform (lattice: drawn by the look)
for (const z of [-3.9, 3.9]) cpair(3.9, z, 0.9, 0.9, 1.5, L1, C.concrete, CO); // feet of the arms that hold the rocket

// ---------- North-east mast (and the south-west one): a lift up, a roof to drop to ----------
const MX = 33, MZ = -27, MH = 4.5, SHAFT = [MX - 1.5, MX + 1.5, MZ - 1.5, MZ + 1.5];
for (const [a, b, c, d] of plates(MX - MH, MX + MH, MZ - MH, MZ + MH, [SHAFT])) pair(a, b, M - 0.3, M, c, d, C.steel, MT);
for (const sx of [-1, 1]) for (const sz of [-1, 1]) cpair(MX + sx * (MH - 0.3), MZ + sz * (MH - 0.3), 0.5, 0.5, M - 0.3, 0, C.steel, MT);
rail(MX - MH, MX + MH, MZ - MH, MZ - MH + 0.1, M); rail(MX + MH - 0.1, MX + MH, MZ - MH, MZ + MH, M);
rail(MX - MH, MX - 1, MZ + MH - 0.1, MZ + MH, M); rail(MX + 1.5, MX + MH, MZ + MH - 0.1, MZ + MH, M);   // south: where the jump pad brings you in
rail(MX - MH, MX - MH + 0.1, MZ - MH, MZ - 2.5, M); rail(MX - MH, MX - MH + 0.1, MZ + 2, MZ + MH, M);   // west: the way down, onto the roof
masts.push({ x: MX, z: MZ, half: MH, deck: M, top: 30 }, { x: -MX, z: -MZ, half: MH, deck: M, top: 30 });
// the transformer house under it: a plain concrete box whose roof is the step down from the mast
pair(MX - MH - 5.5, MX - MH, 0, HUT, MZ - 3.6, MZ + 3, C.concrete, { ...CO, house: true });

// ---------- The fuel store (north-west; the oxidiser store is its mirror) ----------
// tanks lying on their cradles, a ball tank on legs, and the pipes that run from them to the table
pair(-31, -20, 0, 3.7, -32.1, -28.9, C.white, { ...HID, draw: 'tank' });
pair(-31, -20, 0, 3.7, -26.6, -23.4, C.white, { ...HID, draw: 'tank' });
cpair(-39, -18, 4.6, 4.6, 6.4, 0, C.white, { ...HID, draw: 'ball' });
pair(-19, -8, 0, 1.05, -25.4, -24.6, C.steel, { ...HID, draw: 'pipes' });
pair(-8.4, -7.6, 0, 1.05, -24.6, -12.4, C.steel, { ...HID, draw: 'pipes' });
pair(-35, -24, 0, 1.05, -18.4, -17.6, C.steel, { ...HID, draw: 'pipes' });

// ---------- Cover in the open ----------
// north field
block(-15, -19.5, 'x', 2); block(-17.6, -19.5, 'x', 3); block(-22, -12.5, 'z', 2); block(-28, -9, 'x', 2); block(-30.6, -9, 'x', 3);
block(18, -15, 'z', 2); block(18, -17.6, 'z', 3); block(24, -19, 'x', 2); block(12, -33.5, 'x', 2);
block(-12, -31, 'x', 2); block(-14.6, -31, 'x', 2); block(-13.3, -31, 'x', 1, 2.4, 1.2);
bags(-6.6, -4, -34.6, -34); bags(20, 23, -35.6, -35); bags(-41.5, -38.5, -30.6, -30); bags(30, 33, -12.6, -12);
cpair(22, -8.5, 1.7, 1.1, 1.7, 0, C.rust, { ...HID, draw: 'reel' }); cpair(-17.5, -7.2, 1.7, 1.1, 1.7, 0, C.rust, { ...HID, draw: 'reel' });
cpair(27.5, -34.5, 1.1, 1.7, 1.7, 0, C.rust, { ...HID, draw: 'reel' });
cpair(-25, -34.8, 2.4, 2, 2, 0, C.concrete, { ...HID, draw: 'ring' }); cpair(37, -6.5, 2.4, 2, 2, 0, C.concrete, { ...HID, draw: 'ring' });
crate(-9.5, -13.5); crate(-9.5, -14.9, 1.1); crate(15.5, -22); crate(26.5, -22.2, 1.2); crate(41, -34); crate(-43.5, -24.5);
// blast walls at the ends of the trench: tall slabs set apart, so nobody sees the whole length of the fence
pair(39.5, 40.1, 0, 3.2, -11, -5); pair(42.6, 43.2, 0, 3.2, -4, 2); pair(-41, -40.4, 0, 3.2, -13, -7);
pair(-38.6, -38, 0, 2.2, -4.5, -1.5, C.concrete, CO);
// in the trench
block(21, -1.8, 'z', 2, 2.4, TR); block(-24, 2.2, 'x', 2, 2.4, TR); cpair(12, 2.6, 1.4, 1.4, 1.4, TR, C.crate, { kind: 'crate' });
cpair(27, 2.2, 2.4, 2, 2, TR, C.concrete, { ...HID, draw: 'ring' });
// on the deck
crate(-11.5, -8.6, 1.3, L1); crate(-11.5, -7.3, 1.1, L1); block(-6.5, -6.2, 'x', 2, 2.4, L1); cpair(12.4, -6.4, 1.7, 1.1, 1.7, L1, C.rust, { ...HID, draw: 'reel' });
crate(-3.9, -9.2, 1.2, L1);
// in the bunker: what keeps the two doors of the generator hall out of each other's sight
block(-6, -7.6, 'z', 3, 1.8);

// ---------- Floors and lamps ----------
function floor(x0, x1, z0, z1, color, kind, y = 0) {
  deco.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, color, kind, y: y + 0.006 });
  deco.push({ minX: -x1, maxX: -x0, minZ: -z1, maxZ: -z0, color, kind, y: y + 0.006 });
}
floor(-24, 24, -22, -4.35, C.slab, 'paving');        // the apron round the table (and the bunker floors)
floor(-6, 6, -Z, -22, C.slab, 'paving');             // the rail bed
floor(6, 14, -Z, -22, C.slab, 'paving');             // the siding
floor(MX - MH - 6, MX + MH + 1, MZ - MH - 1, MZ + MH + 1, C.slab, 'paving');
floor(-33, -18, -34, -22, C.slab, 'paving');         // under the tanks
// caged lamps on the bunker walls: [x, y, z, which way they face]
for (const [x, z, f] of [[-12, -9.9, 'z+'], [-3.5, -9.9, 'z+'], [1.5, -4.45, 'z-'], [9, -9.9, 'z+'], [12.5, -9.9, 'z+'], [-12.5, -4.45, 'z-']]) {
  lamps.push([x, 2.9, z, f], [-x, 2.9, -z, f === 'z+' ? 'z-' : 'z+']);
}
// and down in the covered part of the trench
for (const x of [-10, 0, 10]) lamps.push([x, -0.6, -3.75, 'z+'], [-x, -0.6, 3.75, 'z-']);

// ---------- Machines (map-models.js) ----------
const placeOne = modelPlacer(models, (x0, x1, y0, y1, z0, z1) => box(x0, x1, y0, y1, z0, z1, C.steel, { hidden: true, model: true }));
const place = (name, x, z, o = {}) => { placeOne(name, x, z, o); placeOne(name, -x, -z, { ...o, turn: ((o.turn || 0) + 2) % 4 }); };
const SOFT = { solid: false };
place('tankwagon', 10, -30, { turn: 1, y: -0.14 });                     // on the siding
place('flatcar', 0, -16.5, { turn: 1, y: L1 });               // the transporter, left on the bridge
place('truck', -13, -17.5, { turn: 0 });
place('truck', 30, -17, { turn: 3 });
place('dish', 40.5, -15.5, { turn: 2 });
place('genset', 21.5, -12, { turn: 1 }); place('genset', -9.5, -6.3, { turn: 0 });   // one outside, one in the generator hall
place('floodlight', 16.5, -11.6, { turn: 2 }); place('floodlight', -20, -21, { turn: 1 }); place('floodlight', 38, -33, { turn: 3 });
place('floodlight', -36, -8, { turn: 0 });
// the control room: consoles under the slit windows, cabinets along the back wall
for (const x of [6.2, 8, 11.2]) place('console', x, -5.05, { turn: 2 });
place('officechair', 7.1, -6.2, { turn: 2, skew: 0.5, ...SOFT }); place('officechair', 11.3, -6.3, { turn: 2, skew: -0.4, ...SOFT });
place('rack', 5.6, -9.5, { turn: 2 }); place('rack', 6.4, -9.5, { turn: 2 }); place('cabinet', 12.9, -9.55, { turn: 2 });
// odds and ends
place('barrel', -18.6, -28); place('barrel', -18.9, -27.1); place('barrel', 24.5, -8.4); place('barrel', -2.4, -8.4);
place('barrel', -42.5, -33.5); place('barrel', -43.4, -33.9); place('tyres', 27, -13); place('tyres', -33, -13.5);
place('workbench', -3, -9.45, { turn: 2 });

const both = (list) => list.concat(list.map(([x, y, z]) => [-x, y, -z]));
const twice = (list) => list.flatMap((k) => [k, { ...k, p: [-k.p[0], k.p[1], -k.p[2]] }]);
const north = [[-41, 0, -35], [-33, 0, -35.5], [-17, 0, -35.5], [-8, 0, -36], [16, 0, -36], [25, 0, -36], [35, 0, -36], [43, 0, -34.5]];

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
// south of the south bunker, facing its doors (bomb point A is inside); its twin faces the north bunker
nest(pair, -10.5, 20, 'x', 3, -1, 0, C.concrete, C.slab, CO);

export const BAIKONUR = {
  id: 'baikonur',
  name: 'Байконур',
  theme: 'baikonur',
  steps: 'stone',
  groundKind: 'sand',
  sunHeight: 0.3,            // soon after sunrise: a low sun and long shadows
  // the map's own light (client/scene.js): a peach horizon under a cool sky
  light: { horizon: 0xf3cfb2, skyTop: 0x4676b6, sun: 0xffb884, sunPower: 4.4, sunColor: 0xffa860, hemi: [0xcfdcf5, 0x9c866a, 0.52], air: [0.0052, 0.07, 1.0, -4], tone: [1.26, 0.3, 0.34] },
  // its surfaces (photo.js): the usual names stand for what a launch site is made of
  photo: {
    kinds: { sand: 'hf_steppe', paving: 'hf_slabs', stone: 'hf_concrete', brick: 'hf_fence', metal: 'hf_steel', crate: 'hf_crate', sandbag: 'hf_sandbags', planks: 'weathered_planks', plaster: 'white_plaster_rough_01' },
    tint: { sand: 0.45, paving: 0.2, stone: 0.3, brick: 0.2, metal: 0.55, planks: 0.4 },
    gain: { sand: 1.0, paving: 1.12, stone: 1.1, brick: 1.1, metal: 2.0, crate: 1.5, sandbag: 1.15, planks: 1.6 },
    scale: { sand: 7, paving: 4.4, stone: 2.4, brick: 3, metal: 2.4 },
  },
  menuCam: [38, 26, -0.42],
  music: '/music/baikonur.mp3',
  teamNames: ['Террористы', 'Спецназ'],
  teamGoals: ['Вы террористы: ваша сторона северная, у топливных баков', 'Вы спецназ: ваша сторона южная, у баков окислителя'],
  bounds: { minX: -X, maxX: X, minZ: -Z, maxZ: Z, maxY: 12 },
  doors: [],
  boxes,
  deco,
  models,
  doorways, lamps, rails, masts, pipes,
  lightTop: 12,
  spawns: both([
    [-33, 0, -35.5], [25, 0, -36], [43, 0, -20], [-43, 0, -14], [-12, 0, -7], [9.5, 0, -7.6],
    [22, TR, 1], [-11, L1, -4.5], [11.4, L1, -10.2], [8, 0, -17], [-22, 0, -16], [36, 0, -20], [-27, 0, -6.5],
  ]),
  teamSpawns: [north, north.map(([x, y, z]) => [-x, y, -z])],
  pickups: [
    { type: 'mega', p: [0, TR + 1, 0] },                           // on the wedge under the rocket: seen along the whole trench
    ...twice([
      { type: 'shield', p: [8.2, G, 1.6] },                        // on the service platform
      { type: 'haste', p: [MX + 2.6, M, MZ + 2.6] },               // on the mast
      { type: 'ammo', p: [-12, 0, -8.6] }, { type: 'ammo', p: [12.5, 0, -7.4] }, { type: 'ammo', p: [-25.5, 0, -27.8] },
      { type: 'ammo', p: [19, TR, -2.6] }, { type: 'ammo', p: [0, L1, -8] }, { type: 'ammo', p: [MX - MH - 2.5, HUT, MZ] },
      { type: 'ammo', p: [41.5, 0, -8] }, { type: 'ammo', p: [14, 0, -32] },
      { type: 'med', p: [-1, 0, -7] }, { type: 'med', p: [-32, TR + 2.4, 0] }, { type: 'med', p: [12.5, L1, -8.6] },
      { type: 'med', p: [-36, 0, -22] }, { type: 'med', p: [27, 0, -8] }, { type: 'med', p: [-5, 0, -26] },
      { type: 'med', p: [-12, TR, 2.5] }, { type: 'med', p: [MX, 0, MZ + 6.5] },
    ]),
  ],
  // Jump pads: one on the deck throws you onto the mast across the field, one in the trench lifts you out of it
  pads: both2([
    { x: 12.6, y: L1, z: -8.7, v: [12, 22, -10] },   // deck -> the north-east mast
    { x: 17, y: TR, z: 2.6, v: [-3.3, 23, 0.44] },    // trench -> up onto the deck
  ]),
  // The mast lift: a platform that rises when somebody steps on it, waits at the top and comes back down
  lifts: both2([{ x: MX, z: MZ, half: 1.45, y0: 0.2, y1: M, exit: [MX, M, MZ + 3] }]),
};
function both2(list) {
  return list.concat(list.map((k) => ({
    ...k, x: -k.x, z: -k.z,
    ...(k.v ? { v: [-k.v[0], k.v[1], -k.v[2]] } : {}),
    ...(k.exit ? { exit: [-k.exit[0], k.exit[1], -k.exit[2]] } : {}),
  })));
}
