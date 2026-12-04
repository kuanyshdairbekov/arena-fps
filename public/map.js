// Shared game definitions: map geometry, player constants and weapons.
// Used by both the server (hit detection, grenades) and the client (rendering, collision).
//
// The map "Villa" is an original layout: a walled estate with a two-storey mansion,
// a grand hall with a double staircase, a library gallery, a courtyard with a fountain,
// a garage, a gazebo, and a back garden with a sunken pool and a pool house.

const C = {
  house: 0xd9cba3, inner: 0xc9b48a, wood: 0x7a5a3a, roof: 0x9c4a32,
  balcony: 0xbfae8a, hedge: 0x3d6b35, stone: 0xa0a4a8, gazebo: 0xe8e2d4,
  garage: 0x7c7f86, car: 0x8a2a2a, crate: 0xb07a3a, perim: 0x8c7d6a,
  low: 0x9a8d78, trunk: 0x5b3f26, leaf: 0x2f5a2a, step: 0x9c7d56,
  gold: 0xc9a227, column: 0xeee6d2, counter: 0x5a5f66, shelf: 0x4e3524, bed: 0x6d2233,
  tile: 0x7fb6c9, lounger: 0xf2efe6, parasol: 0xb8323a,
};

const boxes = [];
const deco = []; // visual-only, no collision

function box(x0, x1, y0, y1, z0, z1, color) {
  const b = {
    minX: Math.min(x0, x1), maxX: Math.max(x0, x1),
    minY: Math.min(y0, y1), maxY: Math.max(y0, y1),
    minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1),
    color,
  };
  boxes.push(b);
  return b;
}
// Centered helper: center x/z, size w/d, height h from base y0
function cbox(x, z, w, d, h, y0, color) {
  return box(x - w / 2, x + w / 2, y0, y0 + h, z - d / 2, z + d / 2, color);
}

// Splits a wall into solid pieces around openings. Openings may overlap along the
// wall (e.g. a door with a balcony door above it), so the wall is cut into columns
// at every opening edge and each column is filled except where openings are.
function wallPieces(s0, s1, y0, y1, holes, emit) {
  const cuts = [...new Set([s0, s1, ...holes.flatMap((h) => [h.a, h.b])])]
    .filter((v) => v >= s0 && v <= s1).sort((p, q) => p - q);
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    const open = holes.filter((h) => h.a <= a && h.b >= b).sort((p, q) => p.lo - q.lo);
    let y = y0;
    for (const h of open) {
      if (h.lo > y) emit(a, b, y, h.lo);
      y = Math.max(y, h.hi);
    }
    if (y < y1) emit(a, b, y, y1);
  }
}
// Wall running along X at depth z. holes: [{a, b, lo, hi}] in x / y.
function wallX(z, t, x0, x1, y0, y1, holes, color) {
  wallPieces(x0, x1, y0, y1, holes, (a, b, lo, hi) => box(a, b, lo, hi, z - t / 2, z + t / 2, color));
}
// Wall running along Z at x. holes: [{a, b, lo, hi}] in z / y.
function wallZ(x, t, z0, z1, y0, y1, holes, color) {
  wallPieces(z0, z1, y0, y1, holes, (a, b, lo, hi) => box(x - t / 2, x + t / 2, lo, hi, a, b, color));
}

const door = (a, b, y = 0) => ({ a, b, lo: y, hi: y + 2.8 });
const win = (a, b, y = 0) => ({ a, b, lo: y + 1.0, hi: y + 2.4 });

// ---------- Ground (pieces around the sunken pool) ----------
const GROUND = 0x6b6255;
const POOL = { x0: -9, x1: 9, z0: -40, z1: -32, floor: -1.6 };
const ground = (x0, x1, z0, z1) => { box(x0, x1, -2, 0, z0, z1, GROUND).ground = true; };
ground(-42, 42, POOL.z1, 32);
ground(-42, 42, -50, POOL.z0);
ground(-42, POOL.x0, POOL.z0, POOL.z1);
ground(POOL.x1, 42, POOL.z0, POOL.z1);

// ---------- Perimeter ----------
box(-41, -40, 0, 8, -49, 31, C.perim);
box(40, 41, 0, 8, -49, 31, C.perim);
box(-41, 41, 0, 8, -49, -48, C.perim);
box(-41, 41, 0, 8, 30, 31, C.perim);

// ---------- Mansion (x -14..14, z -26..-6) ----------
const F1 = 0, SLAB = 3.5, F2 = 3.8, TOP = 7, T = 0.4;
// Exterior walls (both floors)
wallX(-6, T, -14.2, 14.2, F1, TOP, [
  door(-1.5, 1.5), win(-10, -7), win(7, 10),
  { a: -1, b: 1, lo: F2, hi: F2 + 2.5 }, win(-10, -7, F2), win(7, 10, F2),
], C.house);
wallX(-26, T, -14.2, 14.2, F1, TOP, [door(-10, -8), door(8, 10), win(-2, 2, F2)], C.house);
wallZ(-14, T, -25.8, -6.2, F1, TOP, [door(-18, -16), win(-14, -10, F2)], C.house);
wallZ(14, T, -25.8, -6.2, F1, TOP, [door(-12, -10), win(-20, -17, F2)], C.house);
// Ground floor interior walls: dining room (west), grand hall (centre), kitchen (east)
wallZ(-5, 0.3, -25.8, -6.2, F1, SLAB, [door(-10, -8.5), door(-22, -20.5)], C.inner);
wallZ(5, 0.3, -25.8, -6.2, F1, SLAB, [door(-10, -8.5), door(-25, -23.2)], C.inner);
// Grand double staircase in the hall, both flights rising towards the back
const STEPS = 10, RISE = F2 / STEPS, RUN = 0.7, STAIR_Z = -13;
for (let i = 0; i < STEPS; i++) {
  const z0 = STAIR_Z - i * RUN, z1 = STAIR_Z - (i + 1) * RUN, y = (i + 1) * RISE;
  box(-4.6, -1, 0, y, z0, z1, C.step);
  box(1, 4.6, 0, y, z0, z1, C.step);
}
const HOLE = { x0: -4.85, x1: 4.85, z0: STAIR_Z - STEPS * RUN, z1: -12.5 };
// First-floor slab with the gallery opening above the hall
box(-13.8, HOLE.x0, SLAB, F2, -25.8, -6.2, C.wood);
box(HOLE.x1, 13.8, SLAB, F2, -25.8, -6.2, C.wood);
box(HOLE.x0, HOLE.x1, SLAB, F2, -25.8, HOLE.z0, C.wood);
box(HOLE.x0, HOLE.x1, SLAB, F2, HOLE.z1, -6.2, C.wood);
// Gallery railings (front edge and the east side; the west side is the library wall)
box(HOLE.x0, HOLE.x1, F2, F2 + 1, HOLE.z1, HOLE.z1 + 0.2, C.inner);
box(HOLE.x1, HOLE.x1 + 0.2, F2, F2 + 1, HOLE.z0 + 1.2, HOLE.z1, C.inner);
// Hanging chandelier over the hall
cbox(0, -16.2, 1.4, 1.4, 0.5, 5.6, C.gold);
cbox(0, -16.2, 0.1, 0.1, TOP - 6.1, 6.1, C.gold);
// First-floor interior wall: library (west)
wallZ(-5, 0.3, -25.8, -6.2, F2, TOP, [door(-24, -22.5, F2)], C.inner);
// Roof, extended forward over the portico
box(-14.4, 14.4, TOP, TOP + 0.3, -26.4, -5.6, C.roof);
box(-7, 7, TOP, TOP + 0.3, -5.6, -0.8, C.roof);
// Portico: four tall columns and a balcony between them
for (const x of [-6, -2.6, 2.6, 6]) cbox(x, -1.5, 0.7, 0.7, TOP, 0, C.column);
box(-6.6, 6.6, SLAB, F2, -6.2, -2, C.balcony);
box(-6.6, 6.6, F2, F2 + 1, -2.2, -2, C.balcony);
box(-6.6, -6.4, F2, F2 + 1, -6, -2.2, C.balcony);
box(6.4, 6.6, F2, F2 + 1, -6, -2.2, C.balcony);
// Entrance steps
box(-3, 3, 0, 0.25, -6, -4.6, C.column);
// Dining room (ground floor west): long table, fireplace
cbox(-9.5, -17, 1.6, 5, 0.85, 0, C.wood);
box(-13.8, -13.1, 0, 1.6, -24.5, -22, C.stone);
cbox(-9.5, -8.5, 2, 1, 0.9, 0, C.wood);          // sideboard
// Kitchen (ground floor east): counters along the wall and an island
box(13.1, 13.8, 0, 1, -25.5, -17, C.counter);
box(10.4, 13.1, 0, 1, -25.6, -24.9, C.counter);
cbox(9.5, -16, 1.2, 3, 1, 0, C.counter);
// Library (first floor west): wall shelves and two free-standing rows
box(-13.8, -13.2, F2, F2 + 2.6, -25.5, -15, C.shelf);
box(-13.8, -13.2, F2, F2 + 2.6, -9.5, -6.5, C.shelf);
cbox(-10, -20, 0.6, 5, 2.2, F2, C.shelf);
cbox(-7.5, -11, 0.6, 4, 2.2, F2, C.shelf);
cbox(-10.5, -12, 1.6, 1, 0.8, F2, C.wood);      // reading desk
// Bedroom (first floor east): bed, sofa
cbox(10.5, -21, 2.2, 2.6, 0.7, F2, C.bed);
cbox(9, -11, 3, 1, 1, F2, C.wood);

// ---------- Courtyard ----------
cbox(0, 8, 5, 5, 0.7, 0, C.stone);   // fountain basin
cbox(0, 8, 1, 1, 2.2, 0, C.stone);   // fountain pillar
cbox(-6, 16, 0.8, 0.8, 2.5, 0, C.stone);
cbox(6, 16, 0.8, 0.8, 2.5, 0, C.stone);
// Hedges
box(-24, -10, 0, 1.3, 0, 1, C.hedge);
box(10, 20, 0, 1.3, 0, 1, C.hedge);
box(-18, -17, 0, 1.3, 4, 12, C.hedge);
box(14, 15, 0, 1.3, 6, 14, C.hedge);
// Crates
cbox(12, 19, 1.5, 1.5, 1.5, 0, C.crate);
cbox(13.5, 19, 1.5, 1.5, 1.5, 0, C.crate);
cbox(12.7, 19, 1.5, 1.5, 1.5, 1.5, C.crate);
cbox(-11, 20, 1.6, 1.6, 1.6, 0, C.crate);
cbox(-2, -1, 1.2, 1.2, 1.2, 0, C.crate);
// Front low wall with a gate gap
box(-22, -4, 0, 1.2, 23.5, 24.3, C.low);
box(4, 22, 0, 1.2, 23.5, 24.3, C.low);

// ---------- Gazebo (west) ----------
for (const [x, z] of [[-33, 5], [-27, 5], [-33, 11], [-27, 11]]) cbox(x, z, 0.5, 0.5, 3, 0, C.gazebo);
box(-34, -26, 3, 3.3, 4, 12, C.gazebo);
cbox(-30, 8, 2, 2, 0.8, 0, C.wood);

// ---------- Garage (east, open to the west) ----------
box(24, 38, 0, 4, 1.8, 2.2, C.garage);
box(24, 38, 0, 4, 15.8, 16.2, C.garage);
box(37.8, 38.2, 0, 4, 2.2, 15.8, C.garage);
box(24, 38.2, 4, 4.3, 1.8, 16.2, C.roof);
cbox(24.3, 5, 0.6, 0.6, 4, 0, C.garage);
cbox(24.3, 13, 0.6, 0.6, 4, 0, C.garage);
cbox(31, 8, 5, 2.6, 1.4, 0, C.car);
cbox(31.5, 8, 2.6, 2.2, 0.6, 1.4, C.car);
cbox(36, 14, 1.4, 1.4, 1.4, 0, C.crate);

// ---------- Sides and back yard ----------
box(-30, -18, 0, 1.2, -16.5, -15.8, C.low);
cbox(-25, -22, 2, 2, 2, 0, C.crate);
cbox(-34, -8, 2, 2, 1, 0, C.crate);
cbox(25, -8, 3, 1, 1.2, 0, C.low);
cbox(-20, -28, 2, 2, 2, 0, C.crate);
cbox(20, -28, 2, 2, 2, 0, C.crate);
cbox(0, -28.5, 4, 1.5, 1.2, 0, C.low);

// ---------- Pool (sunken, steps on the east side) ----------
box(POOL.x0, POOL.x1, -2, POOL.floor, POOL.z0, POOL.z1, C.tile);
for (let i = 0; i < 3; i++) {
  box(POOL.x1 - 3 + i, POOL.x1 - 2 + i, POOL.floor, POOL.floor + (i + 1) * 0.4, POOL.z0, POOL.z1, C.tile);
}
deco.push({ minX: POOL.x0, maxX: POOL.x1, minZ: POOL.z0, maxZ: POOL.z1, y: -0.45, color: 0x2a8fbf, water: true });
deco.push({ minX: POOL.x0 - 1.5, maxX: POOL.x1 + 1.5, minZ: POOL.z0 - 1.5, maxZ: POOL.z1 + 1.5, color: 0xcfc6b4 });
// Sun loungers and parasol tables
for (const x of [-12.5, -15.5]) cbox(x, -36, 0.9, 2.1, 0.45, 0, C.lounger);
cbox(13.5, -34, 0.9, 2.1, 0.45, 0, C.lounger);
cbox(-14, -40.5, 1, 1, 0.8, 0, C.wood);
cbox(-14, -40.5, 0.12, 0.12, 2.4, 0.8, C.wood);
cbox(-14, -40.5, 2.6, 2.6, 0.15, 2.4, C.parasol);

// ---------- Pool house (south-east) ----------
const PH = 3.4;
wallX(-38, T, 22, 34.2, 0, PH, [door(26, 28.2), win(30, 32.5)], C.house);
wallX(-46, T, 22, 34.2, 0, PH, [win(25, 28)], C.house);
wallZ(22, T, -45.8, -38.2, 0, PH, [door(-43.2, -41)], C.house);
wallZ(34, T, -45.8, -38.2, 0, PH, [], C.house);
box(21.6, 34.4, PH, PH + 0.3, -46.4, -37.6, C.roof);
box(31, 33.6, 0, 1, -45.6, -44.4, C.counter);
cbox(28, -42.5, 1.4, 1.4, 0.8, 0, C.wood);

// ---------- Back garden ----------
box(-30, -22, 0, 1.3, -44, -43, C.hedge);
box(-34, -33, 0, 1.3, -40, -30, C.hedge);
cbox(-20, -42, 1.6, 1.6, 1.6, 0, C.crate);
cbox(16, -44, 1.6, 1.6, 1.6, 0, C.crate);
cbox(17.6, -44, 1.6, 1.6, 1.6, 0, C.crate);
cbox(0, -45, 5, 1.2, 1.1, 0, C.low);

// Trees: trunk + canopy
for (const [x, z] of [[20, -15], [30, -22], [-30, -21], [32, 23], [-34, 24], [-22, 18], [-26, -36], [36, -32], [-6, -46]]) {
  cbox(x, z, 0.5, 0.5, 3.2, 0, C.trunk);
  cbox(x, z, 3.2, 3.2, 2.2, 3.2, C.leaf);
}

// Visual-only ground patches
deco.push({ minX: -26, maxX: -10, minZ: 1, maxZ: 22, color: 0x4a7a3a });
deco.push({ minX: 10, maxX: 22, minZ: 1, maxZ: 22, color: 0x4a7a3a });
deco.push({ minX: -3, maxX: 3, minZ: -6, maxZ: 30, color: 0x8b8378 });
deco.push({ minX: -38, maxX: -16, minZ: -47, maxZ: -30, color: 0x4a7a3a });
deco.push({ minX: 18, maxX: 38, minZ: -36, maxZ: -30, color: 0x4a7a3a });

export const MAP = {
  name: 'Villa',
  bounds: { minX: -42, maxX: 42, minZ: -50, maxZ: 32 },
  boxes, // everything solid, including the ground pieces (flag `ground`)
  deco,
  // [x, y, z]
  spawns: [
    [-12, 0, 27], [12, 0, 27], [0, 0, 27],
    [30, 0, 12.5], [-30, 0, 10.5],
    [-15, 0, -28.5], [15, 0, -28.5],
    [-10, 0, -21], [7, 0, -12], [-10, F2, -10],
    [-35, 0, -14], [34, 0, -12],
    [-25, 0, -33], [28, 0, -41], [12, 0, -46], [-3, POOL.floor, -36], [10, F2, -16],
  ],
  // Ammo crates refill reserve ammo and one grenade; medkits heal 50 HP
  pickups: [
    { type: 'ammo', p: [0, 0, 14] }, { type: 'ammo', p: [28, 0, 13] }, { type: 'ammo', p: [0, 0, -9] },
    { type: 'ammo', p: [9, F2, -16] }, { type: 'ammo', p: [-30, 0, 5] }, { type: 'ammo', p: [25, 0, -44] },
    { type: 'ammo', p: [-13, 0, -31] },
    { type: 'med', p: [-11.5, 0, -10] }, { type: 'med', p: [11, F2, -8] }, { type: 'med', p: [12, 0, -44] },
    { type: 'med', p: [35, 0, -5] }, { type: 'med', p: [-35, 0, -26] }, { type: 'med', p: [-8, F2, -24] },
  ],
};

export const PLAYER = {
  radius: 0.35,   // collision half-width
  height: 1.8,
  eye: 1.6,
  maxHp: 100,
  speed: 6,
};

// Hitboxes relative to feet position
export const HITBOX = {
  bodyHalf: 0.4, bodyTop: 1.45,
  headY: 1.65, headR: 0.25,
  // crouched
  crouchTop: 0.95, crouchHeadY: 1.12,
};

// slot = number key. type: gun | melee | nade
export const WEAPONS = {
  rifle: {
    slot: 1, name: 'Автомат', short: 'AR', type: 'gun', auto: true,
    dmg: 26, headMul: 3, fireMs: 100, mag: 30, reserve: 120, reloadMs: 2200,
    spread: 0.012, adsSpread: 0.002, moveSpread: 0.02, recoil: 0.012,
    range: 200, speedMul: 0.92, adsFov: 55,
  },
  shotgun: {
    slot: 2, name: 'Дробовик', short: 'SG', type: 'gun', auto: false, pellets: 9,
    dmg: 11, headMul: 1.5, fireMs: 850, mag: 6, reserve: 30, reloadMs: 2600,
    spread: 0.06, adsSpread: 0.045, moveSpread: 0.01, recoil: 0.05,
    range: 45, falloffStart: 10, speedMul: 0.9, adsFov: 65,
  },
  sniper: {
    slot: 3, name: 'Снайперка', short: 'SR', type: 'gun', auto: false, scope: true,
    dmg: 110, headMul: 2, fireMs: 1400, mag: 5, reserve: 20, reloadMs: 3000,
    spread: 0.08, adsSpread: 0, moveSpread: 0.05, recoil: 0.06,
    range: 300, speedMul: 0.8, adsFov: 18,
  },
  pistol: {
    slot: 4, name: 'Пистолет', short: 'P', type: 'gun', auto: false,
    dmg: 22, headMul: 3, fireMs: 160, mag: 12, reserve: 48, reloadMs: 1500,
    spread: 0.01, adsSpread: 0.004, moveSpread: 0.01, recoil: 0.02,
    range: 150, speedMul: 1, adsFov: 62,
  },
  knife: {
    slot: 5, name: 'Нож', short: 'K', type: 'melee',
    dmg: 45, heavyDmg: 90, fireMs: 400, heavyMs: 1000, range: 2.4, speedMul: 1.12,
  },
  grenade: {
    slot: 6, name: 'Граната', short: 'G', type: 'nade',
    count: 2, max: 3, fireMs: 900, throwSpeed: 18, fuseMs: 2200, radius: 7, dmg: 110, speedMul: 1,
  },
};
export const WEAPON_ORDER = Object.keys(WEAPONS).sort((a, b) => WEAPONS[a].slot - WEAPONS[b].slot);

export const NET = {
  tickMs: 33,       // server snapshot rate (~30 Hz)
  sendMs: 33,       // client state rate
  interpMs: 100,    // remote players are rendered this far in the past
  maxRewindMs: 300, // lag compensation limit
};

// Grenade physics, shared so client prediction and server agree
export const NADE = { gravity: 20, bounce: 0.55, friction: 0.8, radius: 0.12 };
