// "Desert" — an original layout: a sand-coloured old town between two spawn yards.
// Three routes lead from north to south:
//   west  — a long lane that turns into a dark covered tunnel in the middle,
//   middle — a long street through the market square with a stall you can climb,
//   east  — an open street with a raised walkway along the town wall.
// Narrow alleys cut through two of the blocks and join the yards with the square.

const C = {
  sand: 0xd9bf8c, wall: 0xcfae7c, block1: 0xd8b98a, block2: 0xe0c49a, block3: 0xc9a476,
  cap: 0xa88a60, beam: 0x6b4a2e, crate: 0xb07a3a, sandbag: 0xb9a37a, stall: 0xd2b48a,
  cloth1: 0xa8322c, cloth2: 0x2f5f8a, cloth3: 0xc99a2e, well: 0xa09a90, path: 0xcbb594,
};

const boxes = [];
const deco = [];
function box(x0, x1, y0, y1, z0, z1, color, extra = {}) {
  const b = {
    minX: Math.min(x0, x1), maxX: Math.max(x0, x1),
    minY: Math.min(y0, y1), maxY: Math.max(y0, y1),
    minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1),
    color, ...extra,
  };
  boxes.push(b);
  return b;
}
const cbox = (x, z, w, d, h, y0, color, extra) => box(x - w / 2, x + w / 2, y0, y0 + h, z - d / 2, z + d / 2, color, extra);
const crate = (x, z, s = 1.4, y = 0) => cbox(x, z, s, s, s, y, C.crate);
const sandbags = (x0, x1, z0, z1, h = 1.1) => box(x0, x1, 0, h, z0, z1, C.sandbag, { kind: 'sandbag' });
// A town block: solid house with windows, a darker parapet on top
function block(x0, x1, z0, z1, h, color) {
  box(x0, x1, 0, h, z0, z1, color, { facade: true });
  box(x0 - 0.15, x1 + 0.15, h, h + 0.35, z0 - 0.15, z1 + 0.15, C.cap, { kind: 'sandstone' });
}

// ---------- Ground and outer town wall ----------
box(-51, 51, -2, 0, -57, 57, C.sand, { ground: true });
box(-51, -50, 0, 10, -57, 57, C.wall, { kind: 'sandstone' });
box(50, 51, 0, 10, -57, 57, C.wall, { kind: 'sandstone' });
box(-51, 51, 0, 10, -57, -56, C.wall, { kind: 'sandstone' });
box(-51, 51, 0, 10, 56, 57, C.wall, { kind: 'sandstone' });
// Tall houses along both sides close the playfield to x -44..44
block(-50, -44, -56, 56, 9, C.block3);
block(44, 50, -56, -24, 9, C.block1);
block(44, 50, 24, 56, 9, C.block1);
box(46, 50, 0, 9, -24, 24, C.block2, { facade: true }); // behind the east walkway

// ---------- Town blocks between the routes ----------
block(-30, -19, -42, -14, 7, C.block1);  // north-west, west half
block(-16, -6, -42, -14, 8, C.block2);   // north-west, east half (alley between)
block(6, 30, -42, -14, 8.5, C.block3);   // north-east
block(-30, -6, 14, 42, 7.5, C.block2);   // south-west
block(6, 16, 14, 42, 8, C.block1);       // south-east, west half
block(19, 30, 14, 42, 7, C.block3);      // south-east, east half (alley between)
// Wooden beams over the alleys
for (const z of [-36, -26, -18]) box(-19, -16, 5.2, 5.5, z - 0.15, z + 0.15, C.beam, { kind: 'planks' });
for (const z of [18, 27, 37]) box(16, 19, 5.2, 5.5, z - 0.15, z + 0.15, C.beam, { kind: 'planks' });

// ---------- West route: covered tunnel ----------
const TUN = { x0: -44, x1: -30, z0: -12, z1: 12, h: 3.4 };
box(TUN.x0, TUN.x1, TUN.h, TUN.h + 0.6, TUN.z0, TUN.z1, C.block1, { kind: 'sandstone' }); // roof
// end walls with a 4 m gateway each
for (const z of [TUN.z0, TUN.z1]) {
  box(TUN.x0, -39, 0, TUN.h, z - 0.4, z + 0.4, C.wall, { kind: 'sandstone' });
  box(-35, TUN.x1, 0, TUN.h, z - 0.4, z + 0.4, C.wall, { kind: 'sandstone' });
}
// side wall to the square with one archway
box(-30.4, -29.6, 0, TUN.h, TUN.z0, -2, C.wall, { kind: 'sandstone' });
box(-30.4, -29.6, 0, TUN.h, 2, TUN.z1, C.wall, { kind: 'sandstone' });
box(-30.4, -29.6, 2.8, TUN.h, -2, 2, C.wall, { kind: 'sandstone' });
// the square side of the west route above the tunnel wall, up to the blocks
box(-30.4, -29.6, 0, 3, -14, TUN.z0, C.wall, { kind: 'sandstone' });
box(-30.4, -29.6, 0, 3, TUN.z1, 14, C.wall, { kind: 'sandstone' });
crate(-41.5, -5); crate(-41.5, -3.6); crate(-41.5, -4.3, 1.2, 1.4);
crate(-32.5, 6.5, 1.2);
// west lane cover outside the tunnel
sandbags(-40, -35, -27.6, -27, 1.1);
crate(-33, -34); crate(-33, -35.4);
sandbags(-39, -34, 27, 27.6, 1.1);
crate(-42, 33, 1.6); crate(-42, 34.6, 1.6);

// ---------- Middle: market square and the long street ----------
// market stall with a flat roof you can climb by the steps on its east side
cbox(0, 0, 10, 7, 3.2, 0, C.stall, { kind: 'sandstone' });
const STEPS = 9, RISE = 3.2 / STEPS, RUN = 0.6;
for (let i = 0; i < STEPS; i++) box(5 + (STEPS - i - 1) * RUN, 5 + (STEPS - i) * RUN, 0, (i + 1) * RISE, -1.5, 1.5, C.stall, { kind: 'sandstone' });
box(-5, 5, 3.2, 3.9, -3.5, -3.3, C.stall, { kind: 'sandstone' }); // roof parapets
box(-5, 5, 3.2, 3.9, 3.3, 3.5, C.stall, { kind: 'sandstone' });
box(-5, -4.8, 3.2, 3.9, -3.3, 3.3, C.stall, { kind: 'sandstone' });
// awnings over the shop fronts (head height and higher, thin)
box(-5, 5, 2.6, 2.7, 3.5, 5.3, C.cloth1, { kind: 'cloth' });
box(-5, 5, 2.6, 2.7, -5.3, -3.5, C.cloth2, { kind: 'cloth' });
// well and stalls around the square
cbox(-18, -6, 2.6, 2.6, 1.0, 0, C.well, { kind: 'stone' });
cbox(-18, -6, 0.25, 0.25, 2.6, 1.0, C.beam, { kind: 'planks' });
cbox(-18, -6, 3, 0.25, 0.25, 3.6, C.beam, { kind: 'planks' });
cbox(18, 7, 3, 2, 1.1, 0, C.stall, { kind: 'planks' });
box(16.5, 19.5, 2.5, 2.6, 6, 9, C.cloth3, { kind: 'cloth' });
for (const [x, z] of [[16.6, 6.1], [19.4, 6.1], [16.6, 8.9], [19.4, 8.9]]) cbox(x, z, 0.15, 0.15, 2.5, 0, C.beam, { kind: 'planks' });
crate(15, -9); crate(16.4, -9); crate(15.7, -9, 1.2, 1.4);
crate(-12, 9, 1.6);
sandbags(22, 27, -3, -2.4);
sandbags(-26, -22, 4, 4.6);
// long street north: low wall and crates
sandbags(-5, -1, -30, -29.4);
crate(4, -22); crate(4, -36, 1.6);
// long street south: a gate with a narrow middle passage
box(-6, -2, 0, 4, 30, 30.6, C.wall, { kind: 'sandstone' });
box(2, 6, 0, 4, 30, 30.6, C.wall, { kind: 'sandstone' });
box(-6, 6, 4, 4.6, 29.8, 30.8, C.cap, { kind: 'sandstone' });
crate(-4, 22); crate(-4, 23.4); crate(3.8, 36, 1.6);

// ---------- East route: open street and the raised walkway ----------
const WALK = { x0: 40, x1: 46, z0: -24, z1: 24, h: 2.6 };
box(WALK.x0, WALK.x1, 0, WALK.h, WALK.z0, WALK.z1, C.wall, { kind: 'sandstone' });
box(WALK.x0 - 0.2, WALK.x0, WALK.h, WALK.h + 0.9, WALK.z0 + 1, WALK.z1 - 1, C.wall, { kind: 'sandstone' }); // railing
const WS = 8, WR = WALK.h / WS, WRUN = 0.6;
for (let i = 0; i < WS; i++) {
  box(WALK.x0, 44, 0, (i + 1) * WR, WALK.z0 - (WS - i) * WRUN, WALK.z0 - (WS - i - 1) * WRUN, C.wall, { kind: 'sandstone' }); // north stairs
  box(WALK.x0, 44, 0, (i + 1) * WR, WALK.z1 + (WS - i - 1) * WRUN, WALK.z1 + (WS - i) * WRUN, C.wall, { kind: 'sandstone' }); // south stairs
}
// low wall between the square and the east street, with two gaps
box(29.6, 30.4, 0, 1.2, -14, -6, C.wall, { kind: 'sandstone' });
box(29.6, 30.4, 0, 1.2, -2, 6, C.wall, { kind: 'sandstone' });
box(29.6, 30.4, 0, 1.2, 10, 14, C.wall, { kind: 'sandstone' });
// arches across the east street
for (const z of [-34, 34]) {
  box(30, 44, 4.6, 5.4, z - 0.5, z + 0.5, C.block1, { kind: 'sandstone' });
}
crate(34, -20); crate(35.4, -20); crate(34.7, -20, 1.2, 1.4);
crate(36, 18, 1.6);
sandbags(32, 37, 0, 0.6);
cbox(37, -40, 4.2, 1.9, 1.0, 0, 0x8a6a3a, { car: true }); cbox(37.3, -40, 2.4, 1.7, 0.65, 1.0, 0x8a6a3a, { cabin: true });

// ---------- Spawn yards ----------
// North yard
cbox(-22, -49, 4.2, 1.9, 1.0, 0, 0x6f7a5a, { car: true }); cbox(-21.7, -49, 2.4, 1.7, 0.65, 1.0, 0x6f7a5a, { cabin: true });
crate(-8, -47); crate(-8, -48.4); crate(-8, -47.7, 1.2, 1.4);
crate(12, -46, 1.6); crate(13.6, -46, 1.6);
sandbags(22, 28, -45.4, -44.8);
sandbags(-36, -32, -46, -45.4);
// South yard
cbox(20, 49, 4.2, 1.9, 1.0, 0, 0x7a3a2a, { car: true }); cbox(20.3, 49, 2.4, 1.7, 0.65, 1.0, 0x7a3a2a, { cabin: true });
crate(8, 47); crate(8, 48.4); crate(8, 47.7, 1.2, 1.4);
crate(-13, 46, 1.6); crate(-14.6, 46, 1.6);
sandbags(-28, -22, 44.8, 45.4);
sandbags(32, 36, 45.4, 46);

// ---------- Ground markings ----------
deco.push({ minX: -6, maxX: 6, minZ: -42, maxZ: 42, color: C.path, kind: 'sandstone', y: 0.006 });
deco.push({ minX: -30, maxX: 30, minZ: -14, maxZ: 14, color: C.path, kind: 'sandstone', y: 0.005 });
deco.push({ minX: TUN.x0, maxX: TUN.x1, minZ: TUN.z0, maxZ: TUN.z1, color: 0xb8a582, kind: 'sandstone', y: 0.007 });

export const DESERT = {
  id: 'desert',
  name: 'Пустыня',
  theme: 'desert',
  groundKind: 'sand',
  teamNames: ['Север', 'Юг'],
  teamGoals: ['Вы в банде: держите северный двор и площадь', 'Вы из полиции: пробейтесь с юга через город'],
  bounds: { minX: -50, maxX: 50, minZ: -56, maxZ: 56 },
  doors: [],
  boxes,
  deco,
  spawns: [
    [-20, 0, -52], [0, 0, -50], [20, 0, -52], [-37, 0, -38], [37, 0, -30],
    [-37, 0, 0], [-37, 0, 38], [0, 0, -24], [0, 0, 24], [-18, 0, 0], [20, 0, 0],
    [0, 3.2, 0], [43, 2.6, -10], [43, 2.6, 12], [-17.5, 0, -30], [17.5, 0, 28],
    [-20, 0, 52], [0, 0, 50], [20, 0, 52], [37, 0, 38],
  ],
  teamSpawns: [
    [[-30, 0, -52], [-20, 0, -52], [-12, 0, -51], [-4, 0, -52], [4, 0, -52], [12, 0, -51], [20, 0, -52], [30, 0, -52]],
    [[-30, 0, 52], [-20, 0, 52], [-12, 0, 51], [-4, 0, 52], [4, 0, 52], [12, 0, 51], [20, 0, 52], [30, 0, 52]],
  ],
  pickups: [
    { type: 'ammo', p: [0, 0, -46] }, { type: 'ammo', p: [0, 0, 46] }, { type: 'ammo', p: [-37, 0, 0] },
    { type: 'ammo', p: [43, 2.6, 0] }, { type: 'ammo', p: [0, 3.2, 0] }, { type: 'ammo', p: [-17.5, 0, -22] },
    { type: 'ammo', p: [17.5, 0, 22] },
    { type: 'med', p: [-24, 0, -8] }, { type: 'med', p: [24, 0, 8] }, { type: 'med', p: [-38, 0, -32] },
    { type: 'med', p: [38, 0, 30] }, { type: 'med', p: [0, 0, -36] }, { type: 'med', p: [0, 0, 36] },
  ],
};
