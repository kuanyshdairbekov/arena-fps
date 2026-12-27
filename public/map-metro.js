// "Metro" — an original map: «Қарсы», a made-up deep station of the Almaty metro.
//   level 0  — an island platform between two tracks, with a row of marble columns on each side;
//              in the middle two flights of stairs climb to a bridge across the hall
//   level -1 — the two track beds, a metre below the platform, running into tunnels at both ends.
//              Trains pass on a timetable (MAP.trains, train.js) and kill whoever is on the track;
//              the niches in the tunnel walls and the service doors are the only safe places down there
//   level 1  — at each end three escalators rise to a ticket hall with turnstiles; narrow galleries
//              along both walls, above the tracks, join the two ticket halls and the bridge
// Under each ticket hall, between the tunnels, are two service rooms with doors to the platform
// and to both tunnels: the way round for anybody who does not want to cross the open platform.
// The station is the same at both ends and on both sides; only the furniture differs.
// Vaults, round columns, rails, lamps, signs and the trains are drawn by metro-look.js.

import { modelPlacer } from './map-models.js';

const C = {
  floor: 0xb8ada0, marble: 0xe6dcc6, ceil: 0xeee9dc, bed: 0x56544f, tube: 0x6a6862, plaster: 0xd9d4c8,
  steel: 0x8a8f96, dark: 0x3a3d42, wood: 0x8a5a34, yellow: 0xe0b020, red: 0x8a3a30,
};
// Kinds are the names the game's materials go by; photo.js gives them the station's surfaces:
// paving = granite floor, stone = marble cladding, tiles = white coffered ceiling, brick = tunnel lining,
// asphalt = track bed and service floors, plaster = painted service walls, metal = steel
const FL = { kind: 'paving' }, MB = { kind: 'stone' }, CE = { kind: 'tiles' }, TB = { kind: 'brick' }, BD = { kind: 'asphalt' }, PL = { kind: 'plaster' }, MT = { kind: 'metal' };
const RAIL = { hidden: true, sky: true, rail: true }; // a railing: solid, drawn as posts and a handrail, lets light through
const HX = 27, EX = 47, PZ = 6, WZ = 10.6, BED = -1.05, SLAB = 4, L1 = 4.6, TOP = 9;
const TRACK_Z = (PZ + WZ) / 2;

const boxes = [], deco = [], models = [], lamps = [], doorways = [];
function box(x0, x1, y0, y1, z0, z1, color, extra = {}) {
  boxes.push({
    minX: Math.min(x0, x1), maxX: Math.max(x0, x1),
    minY: Math.min(y0, y1), maxY: Math.max(y0, y1),
    minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1),
    color, ...extra,
  });
}
// The same thing at the other end, on the other side, or in all four corners
const mirX = (x0, x1, y0, y1, z0, z1, c, e) => { box(x0, x1, y0, y1, z0, z1, c, e); box(-x0, -x1, y0, y1, z0, z1, c, e); };
const mirZ = (x0, x1, y0, y1, z0, z1, c, e) => { box(x0, x1, y0, y1, z0, z1, c, e); box(x0, x1, y0, y1, -z0, -z1, c, e); };
const quad = (x0, x1, y0, y1, z0, z1, c, e) => { mirX(x0, x1, y0, y1, z0, z1, c, e); mirX(x0, x1, y0, y1, -z0, -z1, c, e); };
const pair = (x0, x1, y0, y1, z0, z1, c, e) => { box(x0, x1, y0, y1, z0, z1, c, e); box(-x0, -x1, y0, y1, -z0, -z1, c, e); };
// A wall along x (at depth z = at) or along z (at x = at), `t` thick, with openings [{ a, b, lo, hi }].
// `put` is one of the mirrors above; the openings are remembered for the test that keeps furniture out of them.
function wall(put, axis, at, from, to, y0, y1, holes, color, extra, t = 0.3) {
  const signs = put === quad ? [[1, 1], [-1, 1], [1, -1], [-1, -1]] : put === mirX ? [[1, 1], [-1, 1]] : put === mirZ ? [[1, 1], [1, -1]] : put === pair ? [[1, 1], [-1, -1]] : [[1, 1]];
  for (const h of holes) {
    if (h.lo > y0 + 0.5) continue; // a window, not a way through
    for (const [sx, sz] of signs) {
      const [sa, sAt] = axis === 'x' ? [sx, sz] : [sz, sx]; // the opening runs along the wall, the wall itself sits across
      doorways.push({ axis, at: sAt * at, a: Math.min(sa * h.a, sa * h.b), b: Math.max(sa * h.a, sa * h.b), y: h.lo });
    }
  }
  const cuts = [...new Set([from, to, ...holes.flatMap((h) => [h.a, h.b])])].filter((v) => v >= from && v <= to).sort((p, q) => p - q);
  const piece = (a, b, lo, hi) => (axis === 'x' ? put(a, b, lo, hi, at - t / 2, at + t / 2, color, extra) : put(at - t / 2, at + t / 2, lo, hi, a, b, color, extra));
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    let y = y0;
    for (const h of holes.filter((q) => q.a <= a && q.b >= b).sort((p, q) => p.lo - q.lo)) {
      if (h.lo > y) piece(a, b, y, h.lo);
      y = Math.max(y, h.hi);
    }
    if (y < y1) piece(a, b, y, y1);
  }
}
const door = (a, b, y = 0, h = 2.3) => ({ a, b, lo: y, hi: y + h });
const win = (a, b, y = 0) => ({ a, b, lo: y + 1.0, hi: y + 2.2 });

// ---------- The shell ----------
box(-EX, EX, -1.5, 0, -PZ, PZ, C.floor, { ground: true });                     // the platform and the service floors
mirZ(-EX - 0.8, EX + 0.8, -1.5, BED, PZ, WZ + 1.6, C.bed, BD);                 // the track beds
box(-EX - 0.8, EX + 0.8, TOP, TOP + 1, -WZ - 1.6, WZ + 1.6, C.ceil, CE);       // the roof (drawn as vaults)
mirZ(-HX, HX, BED, TOP, WZ, WZ + 1.6, C.marble, MB);                           // the hall's side walls
quad(HX, EX + 0.8, SLAB, TOP, WZ, WZ + 1.6, C.marble, MB);                     // the ticket halls' side walls
mirX(EX, EX + 0.8, -1.5, TOP, -PZ, PZ, C.marble, MB);                          // the end walls
quad(EX, EX + 0.8, SLAB, TOP, PZ, WZ + 1.6, C.marble, MB);
// the tunnels go on, the map does not: an unseen wall where the dark begins
quad(EX - 0.15, EX + 0.8, BED, SLAB, PZ, WZ, C.dark, { hidden: true, sky: true });
// tunnel walls, with niches a person can step into when a train comes
const NICHES = [[30.2, 31.8], [36.2, 37.8], [42.2, 43.8]], NICHE_H = 2.3, NICHE_D = 1.2;
{
  const cuts = [HX, ...NICHES.flat(), EX + 0.8];
  for (let i = 0; i < cuts.length - 1; i++) {
    if (i % 2 === 0) { quad(cuts[i], cuts[i + 1], BED, SLAB, WZ, WZ + 1.6, C.tube, TB); continue; }
    quad(cuts[i], cuts[i + 1], BED + NICHE_H, SLAB, WZ, WZ + 1.6, C.tube, TB);
    quad(cuts[i], cuts[i + 1], BED, BED + NICHE_H, WZ + NICHE_D, WZ + 1.6, C.tube, TB);
  }
}
// the ticket halls' floor: the roof of the tunnels and of the service rooms
mirX(HX, EX, SLAB, L1, -WZ, WZ, C.ceil, CE);

// ---------- Columns ----------
const COLUMNS = [3.5, 10];
for (const x of COLUMNS) quad(x - 0.45, x + 0.45, 0, TOP, 4 - 0.45, 4 + 0.45, C.marble, { ...MB, hidden: true, round: true });
quad(40 - 0.4, 40 + 0.4, L1, TOP, 4.6 - 0.4, 4.6 + 0.4, C.marble, { ...MB, hidden: true, round: true }); // in the ticket halls

// ---------- The bridge across the hall and the galleries over the tracks ----------
mirZ(-HX, HX, L1 - 0.3, L1, 9, WZ, C.floor, FL);
box(-1.6, 1.6, L1 - 0.4, L1, -9, 9, C.floor, FL);
quad(1.6, HX, L1, L1 + 1.05, 8.96, 9.04, C.steel, RAIL);
quad(1.56, 1.64, L1, L1 + 1.05, 1.2, 9, C.steel, RAIL);
quad(HX - 0.04, HX + 0.04, L1, L1 + 1.05, 3.3, 9, C.steel, RAIL);                // the ticket halls' edge over the platform
// two flights from the platform up to the middle of the bridge
const flights = [];
{
  const n = 23, run = 0.4;
  for (let i = 0; i < n; i++) mirX(10.8 - (i + 1) * run, 10.8 - i * run, 0, (i + 1) * (L1 / n), -1.2, 1.2, C.marble, { ...MB, step: true });
  flights.push({ p0: 10.8, p1: 1.6, a: -1.2, b: 1.2, y0: 0, y1: L1 }, { p0: -10.8, p1: -1.6, a: -1.2, b: 1.2, y0: 0, y1: L1 });
}

// ---------- Escalators (stopped: the station is closed) ----------
const escalators = [];
{
  const n = 23, x0 = 17.2, run = (HX - x0) / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * run, top = (i + 1) * (L1 / n);
    mirX(a, a + run, 0, top, -3, 3, C.dark, { ...MT, hidden: true, esc: true });
    quad(a, a + run, 0, top + 0.95, 3, 3.3, C.steel, { hidden: true, bal: true });       // outer balustrades, down to the floor
    quad(a, a + run, top, top + 0.95, 0.9, 1.2, C.steel, { hidden: true, bal: true });   // between the lanes
  }
  for (const s of [1, -1]) escalators.push({ p0: s * x0, p1: s * HX, y0: 0, y1: L1, n, lanes: [[-3, -1.2], [-0.9, 0.9], [1.2, 3]], sides: [[-3.3, -3], [-1.2, -0.9], [0.9, 1.2], [3, 3.3]] });
}

// ---------- Service rooms under the ticket halls ----------
mirX(HX, HX + 0.4, 0, SLAB, -3.3, 3.3, C.plaster, PL);                                     // behind the escalators
wall(quad, 'z', HX + 0.2, 3.3, PZ - 0.4, 0, SLAB, [door(3.6, 5.4)], C.marble, MB, 0.4);  // doors from the platform, beside the escalators
wall(quad, 'x', PZ - 0.2, HX, EX, 0, SLAB, [door(30, 31.6), door(41.4, 43)], C.plaster, PL, 0.4); // doors to the tunnels
wall(mirX, 'z', 37, -PZ + 0.4, PZ - 0.4, 0, SLAB, [door(-0.9, 0.9)], C.plaster, PL);       // front room | back room
// a step down from each tunnel door to the track bed, and steps out of the track beside the platform
for (const [a, b] of [[30, 31.6], [41.4, 43]]) quad(a, b, BED, BED / 2, PZ, PZ + 0.75, C.bed, BD);
for (const x of [8, 21]) quad(x - 0.6, x + 0.6, BED, BED / 2, PZ, PZ + 0.75, C.bed, BD);
mirZ(-0.6, 0.6, BED, BED / 2, PZ, PZ + 0.75, C.bed, BD);

// ---------- Ticket halls: a booth in one corner ----------
wall(pair, 'z', 41.5, 6.8, WZ, L1, TOP, [door(7.4, 8.8, L1)], C.marble, MB, 0.2);
wall(pair, 'x', 6.8, 41.5, EX, L1, TOP, [win(42.4, 46, L1)], C.marble, MB, 0.2);
pair(42.4, 46, L1, L1 + 1.0, 6.9, 7.35, C.wood, { kind: 'parquet' });                      // the counter under the window

// ---------- Floors, the yellow line ----------
const paint = (x0, x1, z0, z1, color, kind, y = 0) => deco.push({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), color, kind, y: y + 0.006 });
for (const s of [1, -1]) {
  paint(s * HX, s * EX, -WZ, WZ, C.floor, 'paving', L1);
  paint(s * (HX + 0.4), s * EX, -PZ + 0.4, PZ - 0.4, 0x77756f, 'plaster');   // bare concrete in the service rooms
  paint(-HX, HX, s * 5.15, s * 5.45, C.yellow, undefined, 0.004);
}

// ---------- Lamps (drawn and lit by metro-look.js): [x, y, z] ----------
const chandeliers = [-21, -14, -7, 0, 7, 14, 21].map((x) => [x, TOP, 0]);
for (const s of [1, -1]) {
  for (let x = HX + 2.5; x < EX; x += 5) for (const z of [-7.5, -2.5, 2.5, 7.5]) lamps.push([s * x, TOP - 0.01, z]);  // ticket halls
  for (let x = HX + 3; x < EX; x += 4.7) for (const z of [-2.8, 2.8]) lamps.push([s * x, SLAB - 0.01, z]);         // service rooms
}
// lamps on the tunnel walls, and the lines of light over the platform edges
const tunnelLamps = [];
for (const sx of [1, -1]) for (const sz of [1, -1]) for (const x of [29, 34, 39.9, 45]) tunnelLamps.push([sx * x, 2.9, sz * (WZ - 0.05), -sz]);

// ---------- Furniture ----------
const placeOne = modelPlacer(models, (x0, x1, y0, y1, z0, z1) => box(x0, x1, y0, y1, z0, z1, C.wood, { hidden: true, model: true }));
const place = (name, x, z, o = {}) => { placeOne(name, x, z, o); placeOne(name, -x, -z, { ...o, turn: ((o.turn || 0) + 2) % 4 }); };
const SOFT = { solid: false };
const placeUp = (name, x, z, o = {}) => place(name, x, z, { ...o, y: L1 }); // in the ticket halls
// the platform: benches back to back round the columns, bins, the line map
for (const x of [3.5, 10]) { place('metrobench', x, 2.75, { turn: 2 }); place('metrobench', -x, 2.75, { turn: 2 }); }
place('bin', 6.8, 4.3); place('bin', -13.6, 4.2); place('infostand', 13.33, 2.6, { turn: 3 }); place('infostand', 13.47, 2.6, { turn: 1 }); // back to back: the back of a stand is blank
place('scrubber', 22, 3.95, { turn: 1 });
// ticket halls: a row of turnstiles, ticket machines by the wall, things to hide behind
for (const z of [-3.8, -1.9, 0, 1.9, 3.8]) { placeOne('turnstile', 34, z, { turn: 1, y: L1 }); placeOne('turnstile', -34, z, { turn: 3, y: L1 }); }
quad(33.96, 34.04, L1, L1 + 1.05, 4.35, 8.2, C.steel, RAIL);                               // a fence from the turnstiles towards the wall; the gate by the wall stands open
placeUp('ticketmachine', 45.6, -2.6, { turn: 3 }); placeUp('ticketmachine', 45.6, -3.8, { turn: 3 }); placeUp('ticketmachine', 45.6, 2.6, { turn: 3 });
placeUp('vending', 44.6, -10, { turn: 0 }); placeUp('vending', 43.4, -10, { turn: 0 }); placeUp('cooler', 42.4, -10.05, { turn: 0 });
placeUp('metrobench', 38.5, -9.9, { turn: 0 }); placeUp('metrobench', 30.5, -9.9, { turn: 0 }); placeUp('metrobench', 31, 6.2, { turn: 2 });
placeUp('infostand', 37.5, 8.2, { turn: 3 }); placeUp('bin', 35.2, -9.9); placeUp('bin', 40.2, 3.4); placeUp('plant', 46, 0.9); placeUp('plant', 46, -0.9);
placeUp('officechair', 44.3, 8.2, { turn: 2, skew: 0.4, ...SOFT }); placeUp('cabinet', 46.4, 9.6, { turn: 3 });
// service rooms: the front one is a store, the back one the station's control room
place('rack', 28.2, -1.6, { turn: 1 }); place('rack', 28.2, -0.6, { turn: 1 }); place('rack', 28.2, 0.6, { turn: 1 }); place('rack', 28.2, 1.6, { turn: 1 });
place('workbench', 33.4, 4.7, { turn: 2 }); place('barrel', 35.8, 4.9); place('barrel', 34.9, 5); place('scrubber', 33.5, -1.2, { turn: 0 });
place('cabinet', 36.4, -3.2, { turn: 3 }); place('cabinet', 36.4, -4.1, { turn: 3 });
place('desk', 44.5, 0, { turn: 3 }); place('officechair', 43.4, 0.2, { turn: 1, skew: -0.5, ...SOFT });
place('rack', 46.4, 2.2, { turn: 3 }); place('rack', 46.4, 3.2, { turn: 3 }); place('rack', 46.4, -2.2, { turn: 3 }); place('rack', 46.4, -3.2, { turn: 3 });
place('cabinet', 37.75, 3.4, { turn: 1 }); place('cooler', 37.6, -4.6, { turn: 1 }); place('wardrobe', 40, 5, { turn: 2 });

const both = (list) => list.concat(list.map(([x, y, z]) => [-x, y, -z]));
const twice = (list) => list.flatMap((k) => [k, { ...k, p: [-k.p[0], k.p[1], -k.p[2]] }]);
const west = [[-40, L1, 0], [-44, L1, -5], [-44, L1, 5], [-38, L1, 8], [-31, L1, -8], [-32, 0, -2], [-32, 0, 2.5], [-42, 0, -1.5]];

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
// marble parapets across the platform's side aisles, between the last columns and the escalators:
// four of them, one in each corner of the hall. The way past is through the middle.
nest(quad, 15.3, 3.7, 'z', 2.3, -1, 0, C.marble, C.floor, MB);

export const METRO = {
  id: 'metro',
  name: 'Метро',
  theme: 'metro',
  indoor: true,             // no sun and no sky: the light is the station's lamps
  steps: 'stone',
  groundKind: 'paving',
  menuCam: [2.6, 6.5, -0.2],  // the menu looks round the hall from above the bridge
  music: '/music/metro.mp3',
  teamNames: ['Террористы', 'Спецназ'],
  teamGoals: ['Вы террористы: ваш вестибюль западный', 'Вы спецназ: ваш вестибюль восточный'],
  bounds: { minX: -EX, maxX: EX, minZ: -WZ - 1.6, maxZ: WZ + 1.6, maxY: TOP - 1 },
  doors: [],
  boxes,
  deco,
  models,
  lamps, chandeliers, tunnelLamps, flights, escalators, doorways,
  dims: { HX, EX, PZ, WZ, BED, SLAB, L1, TOP, TRACK_Z, NICHES, NICHE_H, NICHE_D, COLUMNS },
  lightTop: 10.5,
  // Trains: each runs its track from end to end on a timetable worked out from the server's clock (train.js)
  trains: [
    { z: TRACK_Z, y: BED, dir: 1, period: 44000, phase: 8000 },
    { z: -TRACK_Z, y: BED, dir: -1, period: 44000, phase: 30000 },
  ],
  spawns: both([
    [-22, 0, 4.7], [-12.2, 0, 0], [-6.5, 0, -2.8], [-40, L1, 0], [-44, L1, -6], [-31, L1, 8], [-32, 0, -2],
    [-42, 0, 1.5], [-15, L1, 9.8], [-12, 0, 5],
  ]),
  teamSpawns: [west, west.map(([x, y, z]) => [-x, y, -z])],
  pickups: [
    { type: 'mega', p: [0, L1, 0] },                       // in the middle of the bridge, seen from everywhere
    { type: 'quad', p: [0, BED, TRACK_Z] },                // on the rails: look both ways first
    { type: 'shield', p: [0, BED, -TRACK_Z] },
    { type: 'ammo', p: [0, 0, 0] },                        // under the bridge, between the two flights
    ...twice([
      { type: 'haste', p: [37, BED, WZ + 0.5] },           // in a tunnel niche
      { type: 'ammo', p: [20, 0, -4.7] }, { type: 'ammo', p: [31, L1, 0] },
      { type: 'ammo', p: [44, L1, 9] }, { type: 'ammo', p: [32, 0, 2] }, { type: 'ammo', p: [14, L1, 9.8] },
      { type: 'med', p: [12.5, 0, -4.7] }, { type: 'med', p: [42, 0, -4] }, { type: 'med', p: [38, L1, -6] },
      { type: 'med', p: [-1, L1, 7] }, { type: 'med', p: [31, BED, -WZ - 0.5] },
    ]),
  ],
};
