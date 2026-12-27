// "Desert" — an original oasis town cut in two by a dry canal.
// Three levels: the canal bed, the streets, and the roofs (walkable, joined by a plank bridge).
// The town is point-symmetric: everything built in the north is repeated in the south, turned
// by 180 degrees, so both teams have exactly the same routes, cover and distances.
//   canal        — runs west to east; a dark cistern under the central platform; four stairs out
//   caravanserai — a walled courtyard with a pool and a roof gallery
//   bazaar       — a narrow covered market street beside it
//   terraces     — a low house with stairs to the roof, a lookout and a passage underneath

const C = {
  sand: 0xd9bf8c, wall: 0xd6b98c, bed: 0xb09a78, rim: 0xc2ab88, path: 0xcbb594,
  white: 0xe9dcc6, ochre: 0xd9a866, rose: 0xcf9a80, clay: 0xc08a5e,
  cap: 0xb39468, beam: 0x6b4a2e, plank: 0x8a6240, crate: 0xb07a3a, sandbag: 0xb9a37a,
  teal: 0x2f8f8c, red: 0xa8322c, blue: 0x2f5f8a, gold: 0xc99a2e, green: 0x4f7a4a, well: 0xa09a90,
};

import { modelPlacer } from './map-models.js';

const boxes = [], deco = [], props = [], models = [];
function box(x0, x1, y0, y1, z0, z1, color, extra = {}) {
  boxes.push({
    minX: Math.min(x0, x1), maxX: Math.max(x0, x1),
    minY: Math.min(y0, y1), maxY: Math.max(y0, y1),
    minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1),
    color, ...extra,
  });
}
// The same thing in the north and, turned around, in the south. color may be [north, south].
const pick = (c, i) => (Array.isArray(c) ? c[i] : c);
function pair(x0, x1, y0, y1, z0, z1, color, extra) {
  box(x0, x1, y0, y1, z0, z1, pick(color, 0), extra);
  box(-x0, -x1, y0, y1, -z0, -z1, pick(color, 1), extra);
}
const SS = { kind: 'sandstone' }, WOOD = { kind: 'planks' }, CLOTH = { kind: 'cloth' };
const cpair = (x, z, w, d, h, y0, color, extra) => pair(x - w / 2, x + w / 2, y0, y0 + h, z - d / 2, z + d / 2, color, extra);
const crate = (x, z, s = 1.4, y = 0) => cpair(x, z, s, s, s, y, C.crate, { kind: 'crate' });
const bags = (x0, x1, z0, z1, h = 1.1, y = 0) => pair(x0, x1, y, y + h, z0, z1, C.sandbag, { kind: 'sandbag' });
function prop(type, x, y, z, o = {}) {
  const { south, ...n } = o;
  props.push({ type, x, y, z, rot: 0, ...n }, { type, x: -x, y, z: -z, rot: Math.PI, ...n, ...south });
}
// Window rows are 3.2 m high, so facades are 6.4 or 9.6 m to end on a whole row.
// A solid house; the roof edge is a slightly wider parapet
function house(x0, x1, z0, z1, h, color) {
  pair(x0, x1, 0, h, z0, z1, color, { facade: true });
  pair(x0 - 0.15, x1 + 0.15, h, h + 0.35, z0 - 0.15, z1 + 0.15, C.cap, SS);
}
// Steps rising from p0 to p1 along an axis, solid down to y0; [a, b] is the width across
function stairs(axis, p0, p1, a, b, y0, y1, n, color = C.rim) {
  const run = (p1 - p0) / n, rise = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const s = p0 + i * run, e = s + run, top = y0 + (i + 1) * rise;
    if (axis === 'x') pair(s, e, y0, top, a, b, color, SS); else pair(a, b, y0, top, s, e, color, SS);
  }
}
// A palm: one slim collider for the trunk, the tree itself is drawn by props-desert.js
function palm(x, z, h = 6, y = 0) {
  cpair(x, z, 0.4, 0.4, h, y, C.beam, { hidden: true });
  prop('palm', x, y, z, { h });
}

// ---------- Ground, canal and the outer town ----------
const BED = -2.8; // canal floor
pair(-51, 51, -4.5, 0, -57, -4, C.sand, { ground: true });
box(-51, 51, -4.5, BED, -4, 4, C.sand, { ground: true });
pair(-46, 46, BED, -0.4, -4, -3.85, C.rim, { kind: 'stone' });
for (const [a, b] of [[-46, -29], [-24, -8], [8, 24], [29, 46]]) pair(a, b, -0.4, 0.15, -4.2, -3.85, C.rim, SS);
pair(-51, -50, 0, 10, -57, 57, C.wall, SS);
pair(-51, -46, -4, 0, -5, 5, C.wall, { kind: 'stone' });           // canal ends
pair(-50, -46, 0, 9.6, -56, 0, [C.rose, C.clay], { facade: true });  // houses along the sides
pair(-50, -46, 0, 6.4, 0, 56, [C.white, C.ochre], { facade: true });
pair(-51, 51, 0, 10, -57, -56, C.wall, SS);
pair(-46, -16, 0, 6.4, -56, -54.5, [C.ochre, C.white], { facade: true });
pair(-16, 14, 0, 9.6, -56, -54.5, [C.white, C.rose], { facade: true });
pair(14, 46, 0, 6.4, -56, -54.5, [C.clay, C.ochre], { facade: true });

// ---------- Crossings ----------
pair(24, 29, -0.4, 0, -4, 4, C.rim, SS); // two side bridges
pair(24, 24.3, 0, 0.9, -4, 4, C.wall, SS);
pair(28.7, 29, 0, 0.9, -4, 4, C.wall, SS);
box(-8, 8, -0.4, 0, -4, 4, C.rim, SS);   // central platform with the cistern underneath
pair(-8, -7.7, 0, 0.9, -4, 4, C.wall, SS);
pair(-8, -7.2, BED, -0.4, -4, -1.6, C.wall, { kind: 'stone' });
pair(-8, -7.2, BED, -0.4, 1.6, 4, C.wall, { kind: 'stone' });
for (const x of [-3, 3]) box(x - 0.45, x + 0.45, BED, -0.4, -0.45, 0.45, C.wall, { kind: 'stone' });
// domed pavilion on the platform, with a fountain in the middle
for (const x of [-3.7, 3.7]) pair(x - 0.35, x + 0.35, 0, 3.4, -3.5, -2.8, C.white, SS);
box(-4.6, 4.6, 3.4, 3.8, -4, 4, C.white, SS);
box(-4.75, 4.75, 3.8, 4.05, -4.15, 4.15, C.teal, { kind: 'tiles' });
box(-2.3, 2.3, 4.05, 5.6, -2.3, 2.3, C.teal, { hidden: true });
props.push({ type: 'dome', x: 0, y: 4.05, z: 0, r: 3.1, rot: 0 });
box(-1.2, 1.2, 0, 0.8, -1.2, 1.2, C.teal, { kind: 'tiles' });
box(-0.25, 0.25, 0.8, 1.6, -0.25, 0.25, C.white, SS);
// stairs out of the canal
stairs('x', 12, 16.5, -3.85, -2.2, BED, 0, 9);
stairs('x', -36, -40.5, -3.85, -2.2, BED, 0, 9);
// cover on the canal bed
bags(-20, -16.5, 0.6, 1.2, 1.1, BED);
crate(-33, 2.6, 1.4, BED); crate(-31.5, 2.8, 1.2, BED);
crate(20.5, 1.8, 1.5, BED);
bags(38, 38.6, -1, 2.4, 1.1, BED);

// ---------- Caravanserai: courtyard and roof gallery ----------
const K = { x0: -38, x1: -14, z0: -40, z1: -12, h: 3.2, top: 3.6 };
const kw = [C.white, C.ochre];
// wall along x (fixed z) or along z (fixed x) with one gateway [g0, g1]
function gateWall(axis, at, from, to, g0, g1) {
  const put = (a, b, y0, y1, col, extra) => (axis === 'x'
    ? pair(a, b, y0, y1, at - 0.3, at + 0.3, col, extra) : pair(at - 0.3, at + 0.3, y0, y1, a, b, col, extra));
  put(from, g0, 0, K.h, kw, SS); put(g1, to, 0, K.h, kw, SS);
  put(g0, g1, 2.7, K.h, C.teal, { kind: 'tiles' });
}
gateWall('x', K.z1 - 0.3, K.x0, K.x1, -28, -24);
gateWall('x', K.z0 + 0.3, K.x0, K.x1, -21, -18);
gateWall('z', K.x0 + 0.3, K.z0 + 0.6, K.z1 - 0.6, -30, -26);
gateWall('z', K.x1 - 0.3, K.z0 + 0.6, K.z1 - 0.6, -24, -20);
const Y = { x0: -34, x1: -18, z0: -36, z1: -16 }; // open courtyard
pair(K.x0, K.x1, K.h, K.top, K.z0, Y.z0, C.rim, SS);
pair(K.x0, K.x1, K.h, K.top, Y.z1, K.z1, C.rim, SS);
pair(K.x0, Y.x0, K.h, K.top, Y.z0, Y.z1, C.rim, SS);
pair(Y.x1, K.x1, K.h, K.top, Y.z0, Y.z1, C.rim, SS);
for (const x of [-33.7, -28.5, -23.5, -18.3]) for (const z of [Y.z0 + 0.3, Y.z1 - 0.3]) cpair(x, z, 0.5, 0.5, K.h, 0, kw, SS);
for (const [x, z] of [[-33.7, -30], [-18.3, -29], [-18.3, -19]]) cpair(x, z, 0.5, 0.5, K.h, 0, kw, SS);
// parapets: one gap to jump down to the quay, one to the plank bridge
const par = (x0, x1, z0, z1) => pair(x0, x1, K.top, K.top + 0.95, z0, z1, kw, SS);
par(K.x0, -33, K.z1 - 0.4, K.z1); par(-31, K.x1, K.z1 - 0.4, K.z1);
par(K.x0, K.x1, K.z0, K.z0 + 0.4);
par(K.x0, K.x0 + 0.4, K.z0 + 0.4, K.z1 - 0.4);
par(K.x1 - 0.4, K.x1, K.z0 + 0.4, -32.2); par(K.x1 - 0.4, K.x1, -29.8, K.z1 - 0.4);
par(-30, -22, Y.z1, Y.z1 + 0.3); par(-30, -22, Y.z0 - 0.3, Y.z0);
stairs('z', -19, -24.5, Y.x0, -32.4, 0, K.top, 11);
// corner turrets
for (const [x, z] of [[-37, -13], [-15, -39]]) { cpair(x, z, 2, 2, 2.6, K.top, kw, SS); prop('dome', x, K.top + 2.6, z, { r: 1.15 }); }
// pool with palms
cpair(-26, -26, 6, 5, 0.45, 0, C.teal, { kind: 'tiles' });
cpair(-26, -26, 1.6, 1.6, 0.35, 0.45, C.cap, { kind: 'sand' });
palm(-26, -26, 6.4, 0.8);
crate(-20.5, -33); crate(-20.5, -31.6); crate(-20.5, -32.3, 1.1, 1.4);
bags(-31, -28, -20, -19.4);
crate(-36, -37.5, 1.4); crate(-16.2, -14.4, 1.2);

// ---------- Bazaar street ----------
for (const [z0, z1, c] of [[-41, -37.5, C.red], [-36.5, -33, C.gold], [-28.5, -25, C.blue], [-19.5, -16, C.red], [-15, -12.5, C.gold]]) {
  pair(-14, -6, 3.0, 3.06, z0, z1, c, CLOTH);
  for (const z of [z0, z1]) pair(-14, -6, 3.06, 3.16, z - 0.06, z + 0.06, C.beam, WOOD);
}
pair(-14, -6, 3.4, 3.6, -32, -30, C.plank, WOOD); // plank bridge between the roofs
const stall = (x, z, c) => { cpair(x, z, 1.2, 3.2, 1.0, 0, C.plank, WOOD); prop('goods', x, 1.0, z, { color: c }); };
stall(-13.3, -37, C.red); stall(-6.7, -38, C.green); stall(-6.7, -28, C.gold); stall(-13.3, -17, C.blue); stall(-6.7, -18.5, C.red);
crate(-10, -24.5, 1.3);

// ---------- Houses between the bazaar and the palm street ----------
house(-6, 8, -42, -36, 6.4, [C.rose, C.white]);
pair(-6, 8, 0, 3.6, -36, -26, [C.ochre, C.clay], { facade: true }); // low roof, reached by the planks
pair(-6, -5.6, 3.6, 4.5, -36, -32.2, C.cap, SS); pair(-6, -5.6, 3.6, 4.5, -29.8, -26, C.cap, SS);
pair(-5.6, 8, 3.6, 4.5, -26.4, -26, C.cap, SS);
pair(7.6, 8, 3.6, 4.5, -36, -32, C.cap, SS); pair(7.6, 8, 3.6, 4.5, -30, -26.4, C.cap, SS);
crate(2, -31.5, 1.3, 3.6);
for (let x = -4; x <= 6; x += 5) pair(x - 0.1, x + 0.1, 3.5, 3.7, -26, -23, C.beam, WOOD); // beams over the alley
house(-6, 8, -23, -12, 6.4, [C.white, C.rose]);
cpair(1, -17.5, 3.4, 3.4, 8, 6.75, C.white, { hidden: true });
prop('minaret', 1, 6.75, -17.5, { south: { type: 'windtower' } });
// awnings over the shop fronts on the quay
pair(-5, 7, 2.6, 2.66, -12, -10.2, [C.blue, C.red], CLOTH);

// ---------- Palm street ----------
for (const [x0, x1] of [[8, 9], [17, 18]]) pair(x0, x1, 0, 4.2, -36, -35, C.wall, SS); // gate
pair(8, 18, 4.2, 5, -36, -35, C.teal, { kind: 'tiles' });
palm(13, -27, 6.6); palm(15.5, -16, 5.8);
bags(9.4, 12.4, -21.6, -21);
cpair(15.6, -31, 1.8, 3.2, 1.0, 0, C.plank, WOOD); prop('goods', 15.6, 1.0, -31, { color: C.gold });
crate(8.9, -14, 1.4);

// ---------- Terraces ----------
house(18, 36, -42, -31, 6.4, [C.clay, C.ochre]);
const T = [C.rose, C.white];
pair(20, 36, 0, 3, -28, -22.5, T, { facade: true });
pair(20, 36, 0, 3, -18.5, -12, T, { facade: true });
pair(20, 36, 2.5, 3, -22.5, -18.5, C.cap, SS); // the passage below the roof
stairs('z', -13, -18, 18.4, 20, 0, 3, 10);
const tp = (x0, x1, z0, z1, y = 3) => pair(x0, x1, y, y + 0.9, z0, z1, C.cap, SS);
tp(20, 23.5, -12.4, -12); tp(25.5, 36, -12.4, -12); tp(35.6, 36, -20, -12.4);
tp(20, 20.4, -28, -20); tp(20, 20.4, -16, -12.4); tp(20.4, 29, -28, -27.6);
pair(29, 36, 3, 4.5, -28, -20, T, SS); // lookout
stairs('x', 26.5, 29, -25, -23, 3, 4.5, 5);
tp(29, 36, -20.4, -20, 4.5); tp(35.6, 36, -28, -20.4, 4.5); tp(29, 35.6, -28, -27.6, 4.5);
crate(24, -16, 1.2, 3);
for (const [x, z] of [[30.5, -14], [34, -14], [30.5, -17.5], [34, -17.5]]) cpair(x, z, 0.14, 0.14, 2.3, 3, C.beam, WOOD);
pair(30, 34.5, 5.3, 5.36, -18, -13.5, [C.gold, C.blue], CLOTH); // sun shade on the roof

// ---------- Side streets ----------
pair(-46, -42, 0, 3.6, -12.5, -11.9, C.wall, SS); // staggered walls break the long view
pair(36, 42, 0, 3.6, -12.5, -11.9, C.wall, SS);
pair(42, 46, 2.9, 3.6, -12.5, -11.9, C.wall, SS);
pair(-42, -38, 2.9, 3.6, -12.5, -11.9, C.wall, SS);
palm(-44.6, -33, 6.2); palm(44.4, -24, 6.8); palm(37.4, -38, 5.6);
crate(-45, -24, 1.5); crate(-45, -22.5, 1.3); bags(-41.5, -38.4, -35.6, -35);
bags(38, 41.5, -29, -28.4); crate(45, -17, 1.4); crate(37, -15.4, 1.4);

// ---------- Quay along the canal ----------
cpair(-10.5, -8, 4, 2, 1.0, 0, C.plank, WOOD); prop('goods', -10.5, 1.0, -8, { color: C.green, along: 'x' });
for (const [x, z] of [[-12.4, -9], [-8.6, -9], [-12.4, -7], [-8.6, -7]]) cpair(x, z, 0.14, 0.14, 2.5, 0, C.beam, WOOD);
pair(-12.9, -8.1, 2.5, 2.56, -9.5, -6.5, [C.red, C.blue], CLOTH);
bags(-35, -31.8, -7.4, -6.8); bags(30.5, 33.5, -8, -7.4);
crate(19.5, -9); crate(20.9, -9); crate(20.2, -9, 1.1, 1.4);
palm(-20, -6, 6.4); palm(34.6, -5.6, 6);
crate(40, -8, 1.4);

// ---------- Spawn yards ----------
for (const [x, z, c] of [[-24, -47, [0x0d0f12, 0xb9a37c]], [30, -46.5, [0xb9a37c, 0x3f4a38]]]) {
  cpair(x, z, 4.4, 1.9, 1.08, 0, c, { car: true, rack: true });
  cpair(x + 0.75, z, 2.7, 1.7, 0.82, 1.08, c, { cabin: true });
}
cpair(1, -48, 2.6, 2.6, 0.9, 0, C.well, { kind: 'stone' });
for (const x of [-0.1, 2.1]) cpair(x, -48, 0.2, 0.2, 1.9, 0.9, C.beam, WOOD);
pair(-0.6, 2.6, 2.8, 2.95, -49, -47, C.plank, WOOD);
crate(-10, -45); crate(-10, -46.4); crate(13, -45.5, 1.6); crate(14.6, -45.5, 1.6);
bags(-40, -36.5, -44.6, -44); bags(19, 22.5, -45, -44.4);
palm(-34, -51.5, 6.4); palm(8.5, -52, 7); palm(40, -49, 6);

// ---------- Small things ----------
for (const [x, z] of [[-13.4, -34.6], [-6.6, -24.4], [8.6, -24], [-37, -22], [-17, -36.8], [36.5, -23.6], [20.6, -30.4]]) prop('pots', x, 0, z);
for (const [x, z, r] of [[-16, -28, 0], [-30.5, -38, 1.57], [-36, -20, 0], [0, -11, 1.57], [-10, -41.5, 1.57]]) prop('rug', x, 0.012, z, { turn: r });
for (const [x0, z0, x1, z1, y] of [[-14, -22.5, -6, -22.5, 3.3], [8, -18, 18.2, -18, 4.6], [8, -29, 18, -33, 4.8], [-34, -30, -18, -22, 3.5]]) {
  prop('lanterns', x0, y, z0, { to: [x1, z1], south: { to: [-x1, -z1] } });
}
prop('laundry', 8, 5.2, -38.5, { to: [18, -38.5], south: { to: [-18, 38.5] } });

// ---------- Modelled clutter (map-models.js), the same on both banks ----------
const placeOne = modelPlacer(models, (x0, x1, y0, y1, z0, z1) => box(x0, x1, y0, y1, z0, z1, C.plank, { hidden: true, model: true }));
const place = (name, x, z, o = {}) => { placeOne(name, x, z, o); placeOne(name, -x, -z, { ...o, turn: ((o.turn || 0) + 2) % 4 }); };
place('cart', 13, -15, { turn: 1 });                                  // a handcart left in the palm street
place('cart', -40, -27.5, { turn: 1 });
place('barrel', -45.2, -20.6); place('barrel', -44.4, -20.9);
place('barrel', -17.2, -44.2); place('barrel', 9.2, -40.6); place('barrel', 9.9, -41.3);
place('barrel', -33.2, -17); place('barrel', -32.4, -16.8);
place('tyres', -21, -48.6); place('tyres', 33.2, -48.2);
place('bench', 14, -11.3); place('bench', -25, -11.3); place('bench', -26, -34.8, { turn: 0 }); place('bench', 44.9, -30, { turn: 3 });
place('barrel', 30.6, -11.5); place('barrel', 8.6, -12.6); place('barrel', -15, -11.4); place('tyres', 44.8, -40);
place('pots', 12.5, -51.5); place('pots', -44.6, -14);
place('pots', 16.6, -27.5, { turn: 3 }); place('pots', -36, -11, { turn: 2 }); place('pots', 21.5, -11);

// ---------- Ground markings ----------
function floor(x0, x1, z0, z1, color, kind, y, extra) {
  deco.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, color, kind, y, ...extra });
  deco.push({ minX: -x1, maxX: -x0, minZ: -z1, maxZ: -z0, color, kind, y, ...extra });
}
floor(-5.6, 7.6, -36, -26.4, C.path, 'sandstone', 3.606); // flat roofs
floor(20.4, 35.6, -27.6, -12.4, C.path, 'sandstone', 3.006);
floor(-46, 46, -12, -4.2, C.path, 'sandstone', 0.006);
floor(-14, -6, -42, -12, C.path, 'paving', 0.007);
floor(8, 18, -42, -12, C.path, 'sandstone', 0.006);
floor(K.x0, K.x1, K.z0, K.z1, 0xcdb898, 'tiles', 0.008);
deco.push({ minX: -46, maxX: 46, minZ: -3.85, maxZ: 3.85, color: C.bed, kind: 'stone', y: BED + 0.006 });
floor(-28.7, -23.3, -28.2, -23.8, 0, null, 0.46, { water: true });
deco.push({ minX: -6.5, maxX: 6.5, minZ: -3.2, maxZ: 3.2, color: 0, y: BED + 0.03, water: true }); // the cistern still holds a little

const both = (list) => list.concat(list.map(([x, y, z]) => [-x, y, -z]));
const twice = (list) => list.flatMap(({ type, p }) => [{ type, p }, { type, p: [-p[0], p[1], -p[2]] }]);
const north = [[-38, 0, -50], [-29, 0, -51], [-18, 0, -50], [-8, 0, -51], [5, 0, -51], [17, 0, -50], [25, 0, -51], [35, 0, -50]];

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
// south: in the caravanserai courtyard behind the pool, facing the north gate (bomb point B), and
// across the palm street below point A; their twins stand in the north
nest(pair, 22.2, 29.7, 'x', 3, 1, 0, C.wall, C.cap, SS);
nest(pair, -15.5, 25.7, 'x', 2.9, 1, 0, C.wall, C.cap, SS);

export const DESERT = {
  id: 'desert',
  name: 'Пустыня',
  theme: 'desert',
  music: '/music/desert.mp3',
  steps: 'sand',
  groundKind: 'sand',
  teamNames: ['Террористы', 'Спецназ'],
  teamGoals: ['Вы террористы: держите северный берег канала', 'Вы спецназ: пробейтесь с южного берега'],
  bounds: { minX: -50, maxX: 50, minZ: -56, maxZ: 56 },
  doors: [],
  boxes,
  deco,
  props,
  models,
  spawns: both([
    [-29, 0, -51], [5, 0, -51], [35, 0, -50], [-42, 0, -30], [-10, 0, -22], [-30, 0, -33],
    [-16, 3.6, -26], [13, 0, -24], [23, 3, -24], [41, 0, -34], [-42, BED, 0], [-30, 0, -9],
  ]),
  teamSpawns: [north, north.map(([x, y, z]) => [-x, y, -z])],
  pickups: [
    { type: 'ammo', p: [0, BED, 2] }, { type: 'med', p: [0, 0, -2.2] }, { type: 'med', p: [0, 0, 2.2] },
    ...twice([
      { type: 'ammo', p: [-4, 0, -46] }, { type: 'ammo', p: [-22, 0, -22] }, { type: 'ammo', p: [32, 4.5, -24] },
      { type: 'ammo', p: [4, 3.6, -29] }, { type: 'med', p: [-30, 3.6, -38] }, { type: 'med', p: [28, 0, -20] },
      { type: 'med', p: [-42, 0, -38] }, { type: 'med', p: [43, BED, 0] },
    ]),
  ],
};
