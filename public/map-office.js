// "Tower" — an original map: a two-storey office on the 30th floor of a glass tower in Astana.
//   level 0 — the atrium in the middle, open-plan desks along the north and south glass,
//             and at each end a block of three rooms: a meeting room, a lift hall, a server room
//   level 1 — a gallery around the atrium with a bridge across it, and over each end block
//             a director's office, a lounge and a kitchen
// The desks by the north and south glass stand in halls two storeys high, so the city is seen
// from almost everywhere. Ways up: two stairs in the atrium, two from the desk halls, two lifts.
// The office is point-symmetric: the east end is the west end turned by 180 degrees.
// The glass is solid (nobody falls out) but lets light through; it is drawn, with the city
// behind it, by office-look.js.

import { modelPlacer } from './map-models.js';

const C = {
  floor: 0xb7babd, concrete: 0xb3aea5, white: 0xe6e3dc, ceiling: 0xeeeeec, wood: 0x9a6a44,
  carpet: 0x5b6878, carpetWarm: 0x7a6650, metal: 0x4d525a, glass: 0x9fc4d6, crate: 0xb07a3a,
};
// Kinds are the names the game's materials go by; office-look/photo.js gives them office surfaces:
// paving = polished concrete, stone = wall concrete, tiles = ceiling tiles, parquet = walnut slats, asphalt = carpet
const FL = { kind: 'paving' }, CO = { kind: 'stone' }, WH = { kind: 'plaster' }, CE = { kind: 'tiles' }, WD = { kind: 'parquet' }, MT = { kind: 'metal' };
const GL = { hidden: true, sky: true, glass: true }; // solid, not drawn by the game, no shadow
const X = 24, Z = 16, L1 = 4, CEIL = 3.6, TOP = 8;

const boxes = [], deco = [], models = [], lamps = [], doorways = []; // doorways: every opening in a wall, for the test that keeps furniture out of them
function box(x0, x1, y0, y1, z0, z1, color, extra = {}) {
  boxes.push({
    minX: Math.min(x0, x1), maxX: Math.max(x0, x1),
    minY: Math.min(y0, y1), maxY: Math.max(y0, y1),
    minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1),
    color, ...extra,
  });
}
// The same thing at one end and, turned around, at the other
function pair(x0, x1, y0, y1, z0, z1, color, extra) {
  box(x0, x1, y0, y1, z0, z1, color, extra);
  box(-x0, -x1, y0, y1, -z0, -z1, color, extra);
}
const cpair = (x, z, w, d, h, y0, color, extra) => pair(x - w / 2, x + w / 2, y0, y0 + h, z - d / 2, z + d / 2, color, extra);
// A wall along x (at depth z) or along z (at x), `t` thick, with openings [{ a, b, lo, hi }]
function wall(axis, at, from, to, y0, y1, holes, color = C.white, extra = WH, t = 0.2) {
  for (const h of holes) doorways.push({ axis, at, a: h.a, b: h.b, y: h.lo }, { axis, at: -at, a: -h.b, b: -h.a, y: h.lo });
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
const door = (a, b, y = 0, h = 2.6) => ({ a, b, lo: y, hi: y + h });
// Open steps rising from p0 to p1 along x; [a, b] is the width across. Each step is a slab you can see
// under; office-look.js draws the treads, the steel beams they sit on and the handrails.
const flights = [];
function stairs(p0, p1, a, b, y0, y1, n) {
  const run = (p1 - p0) / n, rise = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const s = p0 + i * run, top = y0 + (i + 1) * rise;
    pair(s, s + run, i ? top - 0.3 : y0, top, a, b, C.wood, { hidden: true, tread: true });
  }
  flights.push({ p0, p1, a, b, y0, y1 }, { p0: -p0, p1: -p1, a: -b, b: -a, y0, y1 });
}
// A round column: a square post for the physics, drawn as a cylinder by office-look.js
const column = (x, z, w, h, y0 = 0) => cpair(x, z, w, w, h, y0, C.concrete, { ...CO, hidden: true, round: true });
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
// A glass railing, chest high
const rail = (x0, x1, z0, z1, y = L1) => pair(x0, x1, y, y + 1.05, z0, z1, C.glass, GL);

// ---------- The shell: floor, roof with a skylight over the atrium, columns, glass all round ----------
const SKYLIGHT = [-6, 6, -4, 4];
box(-X - 1, X + 1, -1, 0, -Z - 1, Z + 1, C.floor, { ground: true });
for (const [a, b, c, d] of plates(-X - 1, X + 1, -Z - 1, Z + 1, [SKYLIGHT])) box(a, b, TOP, TOP + 0.5, c, d, C.ceiling, CE);
box(SKYLIGHT[0], SKYLIGHT[1], TOP + 0.2, TOP + 0.3, SKYLIGHT[2], SKYLIGHT[3], C.glass, { ...GL, roof: true });
for (let x = -X; x <= X; x += 6) column(x, -Z, 0.7, TOP);
for (const z of [-8, 0, 8]) column(-X, z, 0.7, TOP);
pair(-X, X, 0, TOP, -Z - 0.15, -Z - 0.05, C.glass, { ...GL, outer: 'x' });
pair(-X - 0.15, -X - 0.05, 0, TOP, -Z, Z, C.glass, { ...GL, outer: 'z' });

// ---------- Level 1: the end blocks, the gallery round the atrium, the bridge ----------
const LIFT = { x: -22, z: 0 }, SHAFT = [LIFT.x - 1.5, LIFT.x + 1.5, LIFT.z - 1.5, LIFT.z + 1.5];
for (const [a, b, c, d] of plates(-X, -13, -Z, Z, [SHAFT])) pair(a, b, CEIL, L1, c, d, C.ceiling, CE);
pair(-13, 13, CEIL, L1, -10, -7, C.ceiling, CE);   // north gallery (and the south one)
pair(-13, -9, CEIL, L1, -7, 7, C.ceiling, CE);     // west side of the atrium (and the east one)
box(-9, 9, CEIL, L1, -1.2, 1.2, C.ceiling, CE);    // the bridge
// what holds the gallery up
for (const x of [-9, -3, 3, 9]) column(x, -8.5, 0.5, CEIL);
for (const z of [-4, 4]) column(-11, z, 0.5, CEIL);

// ---------- Stairs ----------
stairs(0, 9, -7, -4.8, 0, L1, 16);          // atrium: up to the east side (and, in the south, to the west side)
stairs(-4, -13, -12.2, -10, 0, L1, 16);     // north desk hall: up into the west block (south hall: into the east block)

// ---------- Railings ----------
rail(-9, 9, -7.04, -6.96);                         // gallery, towards the atrium
rail(8.96, 9.04, -4.8, -1.2); rail(8.96, 9.04, 1.2, 7);
rail(-9, 9, -1.24, -1.16);                         // the bridge
rail(-13, 13, -10.04, -9.96);                      // gallery, towards the desk hall
rail(-13.04, -12.96, 10, Z);                       // kitchen, towards the south desk hall
rail(SHAFT[0], SHAFT[1], SHAFT[2] - 0.04, SHAFT[2] + 0.04); rail(SHAFT[0], SHAFT[1], SHAFT[3] - 0.04, SHAFT[3] + 0.04);

// ---------- West block, level 0 (the east block is its mirror) ----------
wall('z', -13, -Z, -6, 0, CEIL, [door(-9.5, -7.5)], C.glass, GL, 0.1);             // meeting room: a glass front
wall('x', -6, -X, -13, 0, CEIL, [door(-17, -15)], C.wood, WD);                      // meeting room | lift hall
wall('z', -13, -6, 6, 0, CEIL, [door(-4, 4, 0, CEIL)], C.concrete, CO, 0.4);        // lift hall: wide open to the atrium
wall('x', 6, -X, -13, 0, CEIL, [door(-21, -19)], C.concrete, CO);                   // lift hall | server room
wall('z', -13, 6, Z, 0, CEIL, [door(12, 14)], C.concrete, CO);                      // server room
// ---------- West block, level 1 ----------
wall('z', -13, -Z, -6, L1, TOP, [door(-12.2, -10, L1)], C.glass, GL, 0.1);          // director's office: the stairs come up into it
wall('x', -6, -X, -13, L1, TOP, [door(-17, -15, L1)], C.wood, WD);                  // director's office | lounge
wall('x', 6, -X, -13, L1, TOP, [door(-18, -14, L1, 2.8)], C.white, WH);             // lounge | kitchen

// ---------- Floors (pictures laid on the slabs) and ceiling lamps ----------
function floor(x0, x1, z0, z1, color, kind, y = 0) {
  deco.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, color, kind, y: y + 0.006 });
  deco.push({ minX: -x1, maxX: -x0, minZ: -z1, maxZ: -z0, color, kind, y: y + 0.006 });
}
floor(-13, 13, -Z, -7, C.carpet, 'asphalt');                    // desk halls
floor(-X, -13, -Z, -6, C.carpetWarm, 'asphalt');                // meeting rooms
floor(-X, -13, 6, Z, C.metal, 'metal');                         // server rooms: raised steel floor
for (const [a, b, c, d] of plates(-X, -13, -Z, Z, [SHAFT])) floor(a, b, c, d, c < -6 ? C.carpetWarm : C.carpet, c < -6 ? 'parquet' : 'asphalt', L1);
floor(-13, 13, -10, -7, C.floor, 'paving', L1); floor(-13, -9, -7, 7, C.floor, 'paving', L1);
deco.push({ minX: -9, maxX: 9, minZ: -1.2, maxZ: 1.2, color: C.floor, kind: 'paving', y: L1 + 0.006 });
// lamps: flat panels in the ceilings, [x, y, z, w, d]; lit by office-look.js
function lampGrid(x0, x1, z0, z1, y, sx = 4, sz = 4) {
  for (let x = x0 + sx / 2; x < x1; x += sx) for (let z = z0 + sz / 2; z < z1; z += sz) lamps.push([x, y, z], [-x, y, -z]);
}
lampGrid(-X, -13, -Z, Z, CEIL - 0.01, 3.66, 4); lampGrid(-X, -13, -Z, Z, TOP - 0.01, 3.66, 4);
lampGrid(-13, 13, -10, -7, CEIL - 0.01, 4.33, 3); lampGrid(-13, -9, -7, 7, CEIL - 0.01, 4, 3.5);
lampGrid(-12, 12, -Z, -10, TOP - 0.01, 6, 3);

// ---------- Furniture ----------
const placeOne = modelPlacer(models, (x0, x1, y0, y1, z0, z1) => box(x0, x1, y0, y1, z0, z1, C.wood, { hidden: true, model: true }));
const place = (name, x, z, o = {}) => { placeOne(name, x, z, o); placeOne(name, -x, -z, { ...o, turn: ((o.turn || 0) + 2) % 4 }); };
const SOFT = { solid: false };
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; // the same every time: server and players must agree
const TAN = { tint: [2.3, 1.45, 0.95] }, TEAL = { tint: [0.75, 1.5, 1.7] }, SAND = { tint: [2.6, 2.3, 1.9] }; // sofa leathers
// a desk with its chair; turn 0: the person sits on the +z side
function desk(x, z, turn = 0, y = 0) {
  place('desk', x, z, { turn, y });
  const [dx, dz] = [[0, 0.75], [0.75, 0], [0, -0.75], [-0.75, 0]][turn];
  const r = rnd(); // nobody leaves a chair straight: some are pushed back or turned away
  place('officechair', x + dx * (1 + r * 0.35) + (rnd() - 0.5) * 0.2, z + dz * (1 + r * 0.35) + (rnd() - 0.5) * 0.2, { turn: (turn + 2) % 4, skew: (rnd() - 0.5) * (r > 0.7 ? 1.6 : 0.5), y, ...SOFT });
}
// north desk hall: a row along the glass, and a block of four east of the stairs
for (const x of [-10.6, -8.8, -2.7, -0.9, 0.9, 2.7, 8.8, 10.6]) desk(x, -14.6);
for (const x of [6, 7.8]) { desk(x, -12, 2); desk(x, -11.15, 0); }
place('copier', 12.3, -15, { turn: 3 }); place('cabinet', 12.4, -9.6, { turn: 3 }); // their twins stand south, clear of the server room door place('planter', 0, -12.4);
place('cabinet', -2.6, -10.5, { turn: 2 }); place('cabinet', -1.75, -10.5, { turn: 2 });
// atrium
placeOne('reception', 0, 0, { turn: 0 });
place('planter', -5.2, -3.4); place('planter', 5.8, -3.6, { turn: 1 }); place('sofa', -6.8, -1.9, { turn: 1, ...TAN });
place('planter', 10.9, -6.2, { turn: 1 });
// lift hall
place('sofa', -19.5, -5.2, { turn: 0, ...TEAL }); place('vending', -14.2, 5.35, { turn: 2 }); place('cooler', -15.4, 5.5, { turn: 2 });
place('plant', -13.7, -5.3); place('plant', -23.2, -5.2);
// meeting room
place('meetingtable', -18.5, -11, { turn: 1 });
for (const x of [-19.9, -18.5, -17.1]) { place('officechair', x, -12.1, { turn: 0, skew: (rnd() - 0.5) * 0.6, ...SOFT }); place('officechair', x, -9.9, { turn: 2, skew: (rnd() - 0.5) * 0.6, ...SOFT }); }
place('whiteboard', -21.5, -6.7, { turn: 2 }); place('plant', -23, -15); place('cabinet', -13.6, -14.6, { turn: 3 });
// server room: two rows of racks
for (const x of [-22.6, -21.9, -21.2, -17.6, -16.9, -16.2]) { place('rack', x, 11.3, { turn: 2 }); place('rack', x, 12.3, { turn: 0 }); }
place('cabinet', -13.6, 7.4, { turn: 3 });
// director's office
place('desk', -20.5, -12.5, { turn: 1, y: L1 }); place('armchair', -22, -12.5, { turn: 1, y: L1 });
place('shelf', -21, -6.45, { turn: 2, y: L1 }); place('shelf', -19.6, -6.45, { turn: 2, y: L1 });
place('sofa', -16.5, -15, { turn: 0, y: L1 }); place('coffee', -16.5, -13.7, { y: L1, ...SOFT }); place('plant', -23, -15, { y: L1 });
// lounge
place('sofa', -20.8, 5.2, { turn: 2, y: L1, ...SAND }); place('sofa', -18.6, -5.2, { turn: 0, y: L1, ...SAND }); place('coffee', -20.8, 3.8, { y: L1, ...SOFT });
place('planter', -13.6, 3.2, { turn: 1, y: L1 }); place('planter', -13.6, -3.2, { turn: 1, y: L1 });
// kitchen
place('kitchen', -21.5, 6.55, { turn: 0, y: L1 }); place('fridge', -23.2, 9.3, { turn: 1, y: L1 }); place('vending', -23.4, 14.5, { turn: 1, y: L1 });
place('cooler', -23.5, 12.9, { turn: 1, y: L1 }); place('sofa', -17, 13, { turn: 3, y: L1, ...TEAL }); place('coffee', -18.4, 13, { turn: 1, y: L1, ...SOFT });
// gallery and bridge
place('planter', 6.5, -8.5, { y: L1 }); place('planter', 11.2, 0, { turn: 1, y: L1 });
// cover where the open floor is longest
place('cabinet', -12.2, -15.2, { turn: 1 }); place('planter', -3.6, 3.6); place('copier', -14.2, 14.9, { turn: 2 }); place('planter', 4.4, -8.6, { y: L1 });

const both = (list) => list.concat(list.map(([x, y, z]) => [-x, y, -z]));
const twice = (list) => list.flatMap((k) => [k, { ...k, p: [-k.p[0], k.p[1], -k.p[2]] }]);
const west = [[-18, 0, -2.5], [-18, 0, 2.5], [-15.2, 0, 0], [-20.5, 0, -4], [-20.5, 0, 4], [-16, 0, -8.5], [-19, 0, 8], [-18, L1, 0]];

export const OFFICE = {
  id: 'office',
  name: 'Башня',
  theme: 'office',
  steps: 'stone',
  groundKind: 'paving',
  menuCam: [7, 6.5, -0.16],   // the menu looks round from inside the atrium, above the bridge
  music: '/music/office.mp3',
  teamNames: ['Террористы', 'Спецназ'],
  teamGoals: ['Вы террористы: ваш холл в западном крыле', 'Вы спецназ: ваш холл в восточном крыле'],
  bounds: { minX: -X, maxX: X, minZ: -Z, maxZ: Z, maxY: TOP - 1 }, // maxY: bots are not sent onto the roof
  doors: [],
  boxes,
  deco,
  models,
  lamps, flights, doorways,
  lightTop: 9,
  spawns: both([
    [-18, 0, -2.5], [-15.2, 0, 0], [-16, 0, -8.5], [-19, 0, 8], [-11, 0, -13], [5, 0, -15.6],
    [-18, L1, 0], [-18, L1, -9], [-17, L1, 10], [-4, L1, -8.5], [-8, 0, 3], [0, 0, -9],
  ]),
  teamSpawns: [west, west.map(([x, y, z]) => [-x, y, -z])],
  pickups: [
    { type: 'mega', p: [0, L1, 0] },                     // in the middle of the bridge, seen from everywhere
    ...twice([
      { type: 'shield', p: [-22.5, L1, -9] },            // behind the director's desk
      { type: 'ammo', p: [-15, 0, 4] }, { type: 'ammo', p: [-19.5, 0, 12] }, { type: 'ammo', p: [4.5, 0, -13.2] },
      { type: 'ammo', p: [-11, L1, -8.5] }, { type: 'ammo', p: [-15, L1, 9] }, { type: 'ammo', p: [3, 0, 2.6] },
      { type: 'med', p: [-22.5, 0, -8] }, { type: 'med', p: [-14.5, 0, 9.5] }, { type: 'med', p: [-6, 0, -9] },
      { type: 'med', p: [-20, L1, 3] }, { type: 'med', p: [8, L1, -8.5] }, { type: 'med', p: [-7, 0, 4.2] },
    ]),
  ],
  // Lifts: a platform that rises when somebody steps on it, waits at the top and comes back down
  lifts: [
    { x: LIFT.x, z: LIFT.z, half: 1.45, y0: 0.2, y1: L1, exit: [LIFT.x + 2.6, L1, LIFT.z] },
    { x: -LIFT.x, z: -LIFT.z, half: 1.45, y0: 0.2, y1: L1, exit: [-LIFT.x - 2.6, L1, -LIFT.z] },
  ],
};
