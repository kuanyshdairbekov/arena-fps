// "Avalanche" — an original map: a small ski base in the mountains at dusk, in a snowstorm.
//   level 0 (y 0)    — the square: the lower cable car station, a snow groomer, the rental hut,
//                      and the ground floor of the chalet (a bar with a fireplace)
//   level 1 (y 3.25) — the terrace behind the chalet: its upper floor opens onto it; the patrol hut,
//                      a fire pit, a pylon of the cable car
//   level 2 (y 6.5)  — the top: the upper station, a viewing deck with a kiosk, the ski jump
// East of all three lies the piste: one long slope from the top down to the square.
// Ways up: the piste, stairs beside the chalet and inside it, stairs and a snow ramp from the
// terrace to the top, and an air cannon at the foot of the piste. The ski jump throws you back down.
// The ground is snow: its colliders are boxes (flag `snow`), but ski-look.js draws them as one
// smooth surface, with drifts for cover. Every so often a snowstorm rolls in (MAP.storm, see
// stormAt in map.js): everybody, bots too, sees less far while it lasts.

import { modelPlacer } from './map-models.js';

const C = {
  snow: 0xe9eef4, log: 0x6b4a30, plank: 0x8a6240, stone: 0x8f9499, concrete: 0xa9aaa6, metal: 0x596068,
  roof: 0x3c3f45, red: 0xb5332b, floor: 0x9a7048, crate: 0xb07a3a,
};
const SN = { hidden: true, snow: true, kind: 'snow' };        // the ground: drawn by ski-look.js
const LG = { kind: 'log' }, PK = { kind: 'planks' }, ST = { kind: 'stone' }, CO = { kind: 'concrete' }, MT = { kind: 'metal' };
const AIR = { hidden: true, sky: true };                      // stops players, lets light and the eye through
const M = 3.25, T = 6.5;                                      // heights of the terrace and of the top
const X = 36, Z = 30;

const boxes = [], deco = [], models = [], doorways = [], windows = [], roofs = [], fences = [], pines = [], lanterns = [], lamps = [], gates = [], covers = [];
function box(x0, x1, y0, y1, z0, z1, color, extra = {}) {
  boxes.push({
    minX: Math.min(x0, x1), maxX: Math.max(x0, x1),
    minY: Math.min(y0, y1), maxY: Math.max(y0, y1),
    minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1),
    color, ...extra,
  });
}
const cbox = (x, z, w, d, h, y0, color, extra) => box(x - w / 2, x + w / 2, y0, y0 + h, z - d / 2, z + d / 2, color, extra);
const snow = (x0, x1, z0, z1, top) => box(x0, x1, 0, top, z0, z1, C.snow, SN);
// A wall along x (at depth z) or along z (at x), `t` thick, with openings [{ a, b, lo, hi }]
function wall(axis, at, from, to, y0, y1, holes, color = C.log, extra = LG, t = 0.4) {
  for (const h of holes) if (h.door) doorways.push({ axis, at, a: h.a, b: h.b, y: h.lo }); else windows.push({ axis, at, a: h.a, b: h.b, lo: h.lo, hi: h.hi });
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
const door = (a, b, y = 0, h = 2.5) => ({ a, b, lo: y, hi: y + h, door: true });
const win = (a, b, y = 0) => ({ a, b, lo: y + 1.0, hi: y + 2.2 });
// Wooden steps from s0 to s1 along an axis, solid underneath; [a, b] is the width across
function steps(axis, s0, s1, a, b, y0, y1) {
  const n = Math.round((y1 - y0) / 0.25), run = (s1 - s0) / n;
  for (let i = 0; i < n; i++) {
    const p = s0 + i * run, top = y0 + (i + 1) * 0.25;
    if (axis === 'x') box(p, p + run, y0, top, a, b, C.plank, PK); else box(a, b, y0, top, p, p + run, C.plank, PK);
  }
}
// A log fence, chest high: a thin wall for the physics, posts and two rails for the eye (ski-look.js)
function fence(x0, x1, z0, z1, y) {
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  if (alongX) box(x0, x1, y, y + 1.05, z0 - 0.06, z0 + 0.06, C.plank, { hidden: true, sky: true }); else box(x0 - 0.06, x0 + 0.06, y, y + 1.05, z0, z1, C.plank, { hidden: true, sky: true });
  fences.push(alongX ? { x0, x1, z0, z1: z0, y } : { x0, x1: x0, z0, z1, y });
}
// A gable roof: a flat lid, hidden steps that follow the slope (so that whoever lands there stands on
// the roof, not inside it), and the roof itself drawn by ski-look.js. `along` is the ridge's axis.
function roof(x0, x1, z0, z1, y, along = 'x', rise = 0.42) {
  box(x0, x1, y - 0.25, y, z0, z1, C.plank, PK);
  const half = (along === 'x' ? z1 - z0 : x1 - x0) / 2, n = Math.floor(half / 1.2);
  for (let k = 1; k <= n; k++) {
    const d = k * 1.2, h0 = y + (k - 1) * 1.2 * rise, h1 = y + d * rise;
    if (half - d < 0.3) break;
    if (along === 'x') box(x0, x1, h0, h1, z0 + d, z1 - d, C.snow, { hidden: true, kind: 'snow' }); else box(x0 + d, x1 - d, h0, h1, z0, z1, C.snow, { hidden: true, kind: 'snow' });
  }
  roofs.push({ x0, x1, z0, z1, y, along, rise });
}
// A pine: only the trunk stops you
const pine = (x, z, y = 0, h = 7) => { cbox(x, z, 0.5, 0.5, Math.min(h, 4), y, C.log, { hidden: true, sky: true }); pines.push({ x, y, z, h }); };
// A lantern on a post
const lantern = (x, z, y = 0) => { cbox(x, z, 0.22, 0.22, 3.2, y, C.log, { hidden: true, sky: true }); lanterns.push({ x, y: y + 3.1, z }); };

// ---------- The ground ----------
snow(-X - 4, X + 4, -Z - 4, Z + 4, 0);            // (its top is level 0; it goes 2 m down)
boxes[0].minY = -2;
snow(-X, 8, -18, -2, M);                           // the terrace
snow(-X, X, -Z, -18, T);                           // the top
for (let i = 0; i < 26; i++) snow(8, X, 7 - i, 8 - i, (i + 1) * 0.25);            // the piste: 26 m long, 6.5 m high
for (let i = 0; i < 13; i++) snow(-X, -29, -6 - i, -5 - i, M + (i + 1) * 0.25);   // the snow ramp from the terrace to the top
// the edge of the world: nobody leaves, the forest and the mountains begin behind it (ski-look.js)
box(-X - 1, -X, 0, 30, -Z, Z, C.snow, AIR); box(X, X + 1, 0, 30, -Z, Z, C.snow, AIR);
box(-X, X, 0, 30, -Z - 1, -Z, C.snow, AIR); box(-X, X, 0, 30, Z, Z + 1, C.snow, AIR);
// snowdrifts: cover that is not a crate. [x, z, w, d, h above the snow they lie on]
const pisteY = (z) => Math.max(0, Math.min(T, Math.ceil(8 - z) * 0.25));
for (const [x, z, w, d, h = 1.1] of [
  [14, 2.5, 3, 2], [27, -3.5, 3, 2], [18, -9.5, 2, 3], [30, -13.5, 3, 2, 1.2], [12, -14, 2, 2],   // on the piste
  [24, 5, 2, 2, 1.0],
  [2, 15, 3, 2], [-9, 20.5, 2, 3], [12, 13, 2, 2], [26, 16.5, 3, 2, 1.2], [-32, 9, 3, 2],          // on the square
]) snow(x - w / 2, x + w / 2, z - d / 2, z + d / 2, (x > 8 && z < 8 ? pisteY(z - d / 2) : 0) + h);
for (const [x, z, w, d] of [[-14.5, -7.5, 3, 2], [-6, -13.5, 2, 3], [5, -6.5, 2, 2]]) snow(x - w / 2, x + w / 2, z - d / 2, z + d / 2, M + 1.1);   // on the terrace
for (const [x, z, w, d] of [[14, -23.5, 3, 2], [-3, -21, 2, 2], [28, -26, 2, 3]]) snow(x - w / 2, x + w / 2, z - d / 2, z + d / 2, T + 1.1);     // on the top

// ---------- The chalet (x -12..6, z -2..8): its back is dug into the terrace ----------
const CH = { x0: -12, x1: 6, z0: -2, z1: 8 };
// ground floor: a bar with a fireplace
wall('x', CH.z1, CH.x0, CH.x1, 0, 3, [door(-4.5, -2), win(-10, -7), win(1, 4)]);
wall('z', CH.x0, CH.z0, CH.z1, 0, 3, [door(3, 5), win(-0.5, 1.5)]);
wall('z', CH.x1, CH.z0, CH.z1, 0, 3, [door(1.5, 3.5)]);
box(CH.x0, CH.x1, 0, 3, CH.z0 - 1.2, CH.z0 + 0.3, C.stone, ST);                         // the back wall holds the hillside
// the floor between the storeys, with the stair opening along the back wall
box(CH.x0, CH.x1, 3, M, 0, CH.z1, C.plank, PK);
box(CH.x0, -10.5, 3, M, CH.z0, 0, C.plank, PK); box(-3.5, CH.x1, 3, M, CH.z0, 0, C.plank, PK);
steps('x', -10, -3.5, CH.z0 + 0.3, -0.1, 0, M);
box(-10.5, -4.6, M, M + 1.0, -0.05, 0.05, C.plank, { ...PK });                    // a rail along the opening
// upper floor: bedrooms turned into a lounge; a door onto the terrace and one onto the balcony
wall('x', CH.z0, CH.x0, CH.x1, M, M + 3, [door(0, 2, M), win(-9, -6, M), win(3.5, 5, M)]);
wall('x', CH.z1, CH.x0, CH.x1, M, M + 3, [door(-4.5, -2.5, M), win(-10, -7, M), win(1, 4, M)]);
wall('z', CH.x0, CH.z0, CH.z1, M, M + 3, [win(2, 5, M)]);
wall('z', CH.x1, CH.z0, CH.z1, M, M + 3, [win(0.5, 3, M)]);
wall('z', -1, 3.2, CH.z1, M, M + 3, [door(4.4, 6.2, M)], C.plank, PK, 0.2);       // a partition: two rooms upstairs
// the balcony over the porch
box(CH.x0, CH.x1, 3, M, CH.z1, 10.5, C.plank, PK);
for (const x of [CH.x0 + 0.2, -6, 0, CH.x1 - 0.2]) cbox(x, 10.3, 0.3, 0.3, 3, 0, C.log, LG);
fence(CH.x0, CH.x1, 10.44, 10.44, M); fence(CH.x0 + 0.06, CH.x0 + 0.06, CH.z1 + 0.2, 10.5, M); fence(CH.x1 - 0.06, CH.x1 - 0.06, CH.z1 + 0.2, 10.5, M);
roof(CH.x0 - 0.7, CH.x1 + 0.7, CH.z0 - 0.7, 11, M + 3.25, 'x');
lamps.push([-3, 2.95, 3.5, 0], [-8, 2.95, 5, 0], [3, 2.95, 0.5, 0], [-6, M + 2.95, 3, M], [3, M + 2.95, 4.5, M], [-3.2, 2.95, 9.3, 0]);   // [x, y, z, the floor under it]
cbox(5.1, 5.4, 1.4, 1.8, 11.6 - M, M, C.stone, ST);                                // the chimney, from the fireplace below up through the roof
// floors
deco.push({ minX: CH.x0, maxX: CH.x1, minZ: CH.z0, maxZ: CH.z1, color: C.floor, kind: 'parquet', y: 0.012 });
deco.push({ minX: CH.x0, maxX: CH.x1, minZ: CH.z1, maxZ: 10.5, color: C.plank, kind: 'planks', y: 0.012 });   // the porch

// stairs from the square up to the terrace, beside the chalet
steps('z', 4.5, -2, -16, -13.5, 0, M);

// ---------- The terrace ----------
// the patrol hut
const HUT = { x0: -27, x1: -21.5, z0: -15.5, z1: -10 };
wall('x', HUT.z1, HUT.x0, HUT.x1, M, M + 2.8, [door(-25.2, -23.6, M, 2.3)]);
wall('x', HUT.z0, HUT.x0, HUT.x1, M, M + 2.8, [win(-25.5, -23.5, M)]);
wall('z', HUT.x0, HUT.z0, HUT.z1, M, M + 2.8, [win(-13.7, -12, M)]);
wall('z', HUT.x1, HUT.z0, HUT.z1, M, M + 2.8, [door(-13.6, -12, M, 2.3)]);
roof(HUT.x0 - 0.5, HUT.x1 + 0.5, HUT.z0 - 0.5, HUT.z1 + 0.5, M + 3.05, 'z');
lamps.push([-24.2, M + 2.75, -12.8, M]);
deco.push({ minX: HUT.x0, maxX: HUT.x1, minZ: HUT.z0, maxZ: HUT.z1, color: C.floor, kind: 'planks', y: M + 0.012 });
// stairs from the terrace to the viewing deck
steps('z', -11.5, -18, 2, 4.5, M, T);
// the edge above the square, and above the piste where it lies lower
fence(-28.5, -16.5, -2.06, -2.06, M); fence(-13, -12.4, -2.06, -2.06, M); fence(6.4, 7.94, -2.06, -2.06, M);
fence(7.94, 7.94, -4.5, -2.06, M);

// ---------- The top ----------
// the viewing deck: a rail along the edge, a kiosk at the back
deco.push({ minX: -9, maxX: 9, minZ: -26, maxZ: -18, color: C.plank, kind: 'planks', y: T + 0.012 });
fence(-9, 2, -18.06, -18.06, T); fence(4.5, 7.9, -18.06, -18.06, T); fence(-28.5, -15, -18.06, -18.06, T);
const KI = { x0: -5, x1: 1, z0: -29.2, z1: -26.6 };
wall('x', KI.z0, KI.x0, KI.x1, T, T + 2.7, []);
wall('z', KI.x0, KI.z0, KI.z1, T, T + 2.7, []); wall('z', KI.x1, KI.z0, KI.z1, T, T + 2.7, []);
box(KI.x0, KI.x1, T, T + 1.05, KI.z1 - 0.5, KI.z1, C.plank, PK);                   // the counter
roof(KI.x0 - 0.5, KI.x1 + 0.5, KI.z0 - 0.4, KI.z1 + 0.9, T + 2.95, 'x', 0.3);

// ---------- The cable car ----------
// Two stations: a roof on four legs with a back wall, the big wheel inside. The cabins ride round and
// round overhead (ski-look.js draws the line, the pylons' heads and the cabins); one cabin is parked
// at each station as cover.
const LINE = -22;
function station(z0, z1, y, back) {
  for (const x of [LINE - 5.5, LINE + 5.5]) for (const z of [z0 + 0.4, z1 - 0.4]) cbox(x, z, 0.6, 0.6, 5, y, C.concrete, CO);
  box(LINE - 6.2, LINE + 6.2, y + 5, y + 5.3, z0 - 0.6, z1 + 0.6, C.roof, MT);
  wall('x', back, LINE - 5.8, LINE + 5.8, y, y + 5, [{ a: LINE - 4, b: LINE - 1.5, lo: y + 1.2, hi: y + 2.6 }, { a: LINE + 1.5, b: LINE + 4, lo: y + 1.2, hi: y + 2.6 }], C.concrete, CO);
  cbox(LINE, (z0 + z1) / 2 + (back > (z0 + z1) / 2 ? 1.5 : -1.5), 1.1, 1.1, 3.4, y, C.metal, MT);   // the column the wheel turns on
  deco.push({ minX: LINE - 6, maxX: LINE + 6, minZ: z0, maxZ: z1, color: C.concrete, kind: 'concrete', y: y + 0.012 });
  lamps.push([LINE - 3.5, y + 4.95, (z0 + z1) / 2, y], [LINE + 3.5, y + 4.95, (z0 + z1) / 2, y]);
  covers.push({ x0: LINE - 6.2, x1: LINE + 6.2, z0: z0 - 0.6, z1: z1 + 0.6, y: y + 5 });
}
station(17, 27, 0, 27); station(-29, -20, T, -29);
cbox(LINE, 6, 0.8, 0.8, 5.6, 0, C.metal, { ...MT, pylon: true });
cbox(LINE, -8.5, 0.8, 0.8, 6.3, M, C.metal, { ...MT, pylon: true });
// the line: up along x = LINE - 1.3, back down along x = LINE + 1.3. [z, height of the rope]
const cable = { x: LINE, half: 1.3, hang: 3.0, pts: [[23, 3.3], [17.5, 3.3], [6, 5.6], [-8.5, 9.55], [-19.5, 9.9], [-25.5, 9.9]], cabins: 5, speed: 2.4 };

// ---------- The square ----------
// the rental hut
const RE = { x0: 24, x1: 32, z0: 21.5, z1: 27.5 };
wall('x', RE.z0, RE.x0, RE.x1, 0, 2.9, [door(26, 27.8), win(29, 31)]);
wall('x', RE.z1, RE.x0, RE.x1, 0, 2.9, [win(26.5, 29.5)]);
wall('z', RE.x0, RE.z0, RE.z1, 0, 2.9, [door(23.6, 25.4)]);
wall('z', RE.x1, RE.z0, RE.z1, 0, 2.9, [win(23.5, 25.5)]);
roof(RE.x0 - 0.6, RE.x1 + 0.6, RE.z0 - 0.6, RE.z1 + 0.6, 3.15, 'x');
lamps.push([28, 2.85, 24.5, 0], [-2, T + 2.65, -27.6, T]);
deco.push({ minX: RE.x0, maxX: RE.x1, minZ: RE.z0, maxZ: RE.z1, color: C.floor, kind: 'planks', y: 0.012 });
// the finish of the piste: a timing arch you can hide behind
cbox(12, 9.2, 0.5, 0.5, 3.6, 0, C.red, MT); cbox(32, 9.2, 0.5, 0.5, 3.6, 0, C.red, MT);
box(11.75, 32.25, 3.6, 4.3, 8.95, 9.45, C.red, MT);

// ---------- Things ----------
const placeOne = modelPlacer(models, (x0, x1, y0, y1, z0, z1) => box(x0, x1, y0, y1, z0, z1, C.plank, { hidden: true, model: true }));
const place = placeOne, SOFT = { solid: false };
// the square
place('snowcat', 15.5, 21, { turn: 1 });
place('snowmobile', 7, 26.5, { turn: 3 }); place('snowmobile', 21, 13.5, { turn: 2 }); place('snowmobile', -33, 20, { turn: 0 });
place('gondola', LINE + 4.2, 24.4, { turn: 1 });
place('skirack', -8.6, 9.2, { turn: 0 }); place('skirack', 2.4, 9.2, { turn: 0 }); place('skirack', 23, 20.3);
place('woodpile', -12.9, 6.6, { turn: 3 }); place('woodpile', 33.2, 21, { turn: 3 });
place('snowman', -4, 17.5, { turn: 0 }); place('picnic', 5, 21, { turn: 1 }); place('picnic', -12, 14.5);
place('barrel', -15.2, 22.5); place('barrel', 23, 28.3); place('barrel', 9.4, 9.4);
// the chalet, ground floor
place('fireplace', 5.0, 5.4, { turn: 3 });
place('sofa', 1.5, 5.4, { turn: 1 }); place('sofa', 3, 2.6, { turn: 0 }); place('coffee', 2.9, 5.4, { turn: 1, ...SOFT });
place('bar', -8.2, 1.4, { turn: 0 }); place('armchair', -10.9, 6.9, { turn: 1 }); place('armchair', -6, 7, { turn: 2 });
place('lamp', -11.3, 7.3); place('bench', 4.9, 0, { turn: 3 }); place('dresser', -1.4, -1.3);
// the chalet, upper floor
place('sofa', -6, 6.2, { turn: 2, y: M }); place('coffee', -6, 4.9, { y: M, ...SOFT }); place('armchair', -10.8, 4, { turn: 1, y: M });
place('wardrobe', -11.3, 1, { turn: 1, y: M }); place('lamp', -11.3, 7.3, { y: M }); place('dresser', -1.6, 7.3, { turn: 3, y: M });
place('armchair', 4.9, -0.9, { turn: 3, y: M }); place('wardrobe', 5.3, 7.2, { turn: 3, y: M }); place('dresser', -0.3, 6.6, { turn: 1, y: M });
place('bench', -7.5, 9.1, { turn: 2, y: M });
// the terrace
place('snowman', -18.5, -4.5, { turn: 2, y: M }); place('woodpile', -21, -16.6, { y: M });
place('picnic', -9, -7.5, { y: M }); place('bench', -1.5, -13, { turn: 1, y: M }); place('bench', -5.5, -16.6, { y: M });
place('snowcannon', 5.6, -15.8, { turn: 1, y: M }); place('dresser', -26.4, -11, { turn: 1, y: M }); place('bench', -22.4, -14.6, { turn: 3, y: M });
// the piste
place('snowcannon', 34, -6, { turn: 3, y: pisteY(-6.5) }); place('snowcannon', 10, -8, { turn: 1, y: pisteY(-8.5) });
place('snowmobile', 22, -15, { turn: 1, y: pisteY(-15.5) });
// the top
place('gondola', LINE - 4.2, -26.6, { turn: 1, y: T });
place('picnic', -6.5, -21.5, { y: T }); place('picnic', 5.5, -23, { turn: 1, y: T }); place('skirack', 9.5, -27.5, { turn: 0, y: T });
place('bar', -2, -28.2, { y: T, ...SOFT, size: 0.9 }); place('snowman', 17, -28, { y: T }); place('woodpile', -8, -28.8, { y: T });
place('snowmobile', 31, -22, { turn: 3, y: T }); place('barrel', 1.8, -26.2, { y: T }); place('skirack', -11.5, -27.5, { y: T });
// the rental hut
place('skirack', 30.6, 26.6, { turn: 2 }); place('bench', 31.3, 23.6, { turn: 3 }); place('dresser', 24.7, 26.6, { turn: 1 });

// pines inside the map, and lanterns
for (const [x, z, y, h] of [
  [-31, 27, 0, 8], [-11, 26.5, 0, 7], [34, 14, 0, 7.5], [19, 28, 0, 6.5], [-34, 2, 0, 8], [-33, 13, 0, 6.5], [9.5, 17.5, 0, 6],
  [-33, -4.5, M, 7], [-17, -15.5, M, 6.5], [-9.5, -3.6, M, 5.5],
  [34.3, -1.5, pisteY(-2), 7], [34, -16.5, pisteY(-17), 6.5], [20, -4.5, pisteY(-5), 5.5],
  [33, -27.5, T, 8], [22, -28.3, T, 6.5], [-33.5, -22, T, 7.5], [11.5, -19.5, T, 5.5],
]) pine(x, z, y, h);
for (const [x, z, y = 0] of [[-13, 11.5], [7.5, 12], [20.5, 19], [-28.5, 15.5], [33.5, 9.8], [-1, 27.5], [-19, -3, M], [-3.5, -9.5, M], [-30, -16.5, M + 2.75], [8.6, -19.2, T], [-11, -19, T], [25, -24, T], [-32, -27, T]]) lantern(x, z, y);

// slalom gates down the piste: thin poles with a flag, nothing stops on them. [x, z, blue]
for (let i = 0; i < 8; i++) gates.push([i % 2 ? 26.5 : 17.5, -15 + i * 2.9, i % 2]);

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
// log walls: on the square in front of the chalet's door (bomb point A is in the bar), beside the
// rental hut's side door (point B is in the hut), and on the terrace behind the chalet
nest(box, -5.5, 13.9, 'x', 3, -1, 0, C.log, C.plank, LG);
nest(box, 21.5, 23.8, 'z', 3, -1, 0, C.log, C.plank, LG);
nest(box, -3, -5.3, 'x', 3, 1, M, C.log, C.plank, LG);

const top = [[-22, T, -19], [-18, T, -22.5], [-12, T, -24], [-8, T, -20], [-27, T, -19.3], [-31, T, -24.5], [-14, T, -27.5], [-10, T, -28]];
const low = [[-22, 0, 14.5], [-17, 0, 16], [-27, 0, 13], [-12, 0, 24], [-15, 0, 28], [-31, 0, 23.5], [-8, 0, 27.5], [-29.5, 0, 28.5]];

export const SKI = {
  id: 'ski',
  name: 'Лавина',
  theme: 'ski',
  steps: 'snow',
  groundKind: 'snow',
  menuCam: [52, 26, -0.4],
  music: '/music/ski.mp3',
  teamNames: ['Террористы', 'Спецназ'],
  teamGoals: ['Вы террористы: ваша станция наверху', 'Вы спецназ: ваша станция внизу, на площади'],
  bounds: { minX: -X, maxX: X, minZ: -Z, maxZ: Z, maxY: T + 0.4 },   // maxY: bots are not sent onto the roofs
  doors: [],
  boxes,
  deco,
  models,
  doorways, windows, roofs, fences, pines, lanterns, lamps, gates, covers, cable,
  lightTop: 13,
  sunHeight: 0.3,
  // a snowstorm for `len` ms out of every `every`; `sight` is how far one sees at its worst, in metres
  storm: { every: 85000, len: 30000, ramp: 7000, lead: 30000, sight: 22 },
  spawns: [
    [-22, 0, 14.5], [-8, 0, 27.5], [4, 0, 12.5], [20, 0, 24.5], [28, 0, 13], [30, 0, 24.5], [-6, 0, 4], [-30, 0, 5],
    [-20, M, -6.5], [-2, M, -8], [-9, M, 2.5], [3, M, 6.5], [-24.5, M, -14], [-28, M, -5],
    [-18, T, -22.5], [0, T, -22], [14, T, -27], [30, T, -24.5], [22, pisteY(-6), -5.5], [16, pisteY(-13), -12.5],
  ],
  teamSpawns: [top, low],
  pickups: [
    { type: 'mega', p: [-2, T, -19.5] },                     // on the viewing deck, at the rail: seen from the whole terrace
    { type: 'invis', p: [22, pisteY(-2), -1.5] },            // in the middle of the piste, in the open
    { type: 'shield', p: [3, M, 1.2] },                      // upstairs in the chalet
    { type: 'haste', p: [-24.3, M, -12.6] },                 // in the patrol hut
    { type: 'ammo', p: [-22, 0, 24.5] }, { type: 'ammo', p: [28, 0, 25] }, { type: 'ammo', p: [-6.5, 0, 0.8] }, { type: 'ammo', p: [10, 0, 20.5] },
    { type: 'ammo', p: [-11, M, -11] }, { type: 'ammo', p: [0.5, M, 9.2] }, { type: 'ammo', p: [-25, T, -26] }, { type: 'ammo', p: [20, T, -24] },
    { type: 'ammo', p: [28, pisteY(-10), -9.5] },
    { type: 'med', p: [-29, 0, 20] }, { type: 'med', p: [0, 0, 7.2] }, { type: 'med', p: [18, 0, 11] }, { type: 'med', p: [-32, M, -3.5] },
    { type: 'med', p: [-4, M, 6.5] }, { type: 'med', p: [6, M, -11.5] }, { type: 'med', p: [3.5, T, -27.5] }, { type: 'med', p: [33, T, -20] },
    { type: 'med', p: [13, pisteY(-4), -3.5] },
  ],
  // Jump pads: the ski jump at the top throws you down the piste, the air cannon at its foot throws you back up
  pads: [
    { x: 22, y: T, z: -19.5, v: [0, 9, 19] },
    { x: 33, y: 0, z: 11, v: [-3, 20, -19] },
    { x: -32.5, y: 0, z: 2.5, v: [0, 14, -8] },    // a kicker on the square: up onto the terrace, beside the snow ramp,
  ],
};
