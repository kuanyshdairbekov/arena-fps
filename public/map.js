// Shared game definitions: map geometry, player constants and weapons.
// Used by both the server (hit detection, grenades) and the client (rendering, collision).
//
// The map "Villa" (below) is an original layout: a walled estate with a two-storey mansion,
// a grand hall with a double staircase, a library gallery, a courtyard with a fountain,
// a garage, a gazebo, and a back garden with a sunken pool and a pool house.

import { DESERT } from './map-desert.js';
import { FORT } from './map-fort.js';
import { OFFICE } from './map-office.js';
import { METRO } from './map-metro.js';
import { BAIKONUR } from './map-baikonur.js';
import { SKI } from './map-ski.js';
import { RANGE } from './map-range.js';
import { modelPlacer } from './map-models.js';

export const C = {
  house: 0xd9cba3, inner: 0xc9b48a, wood: 0x7a5a3a, roof: 0x9c4a32,
  balcony: 0xbfae8a, hedge: 0x3d6b35, stone: 0xa0a4a8, gazebo: 0xe8e2d4,
  garage: 0x7c7f86, car: 0x8a2a2a, crate: 0xb07a3a, perim: 0x8c7d6a,
  low: 0x9a8d78, trunk: 0x5b3f26, leaf: 0x2f5a2a, step: 0x9c7d56,
  gold: 0xc9a227, column: 0xeee6d2, counter: 0x5a5f66, shelf: 0x4e3524, bed: 0x6d2233,
  tile: 0x7fb6c9, lounger: 0xf2efe6, parasol: 0xb8323a,
  fence: 0x7b4636, pillar: 0xb9b0a0, asphalt: 0x55575c, lamp: 0x2b2e33,
  facade1: 0xc8a27a, facade2: 0x9fb0b8, facade3: 0xd8c7a0, facade4: 0xa9786a,
  sakura: 0xf4a7c4, door: 0x6e4526,
};

const boxes = [];
const deco = []; // visual-only, no collision
const models = []; // modelled props, see map-models.js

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
// The piece right above a window (a hole with `leap`) is told so: see the leap rule below.
function wallPieces(s0, s1, y0, y1, holes, emit) {
  const cuts = [...new Set([s0, s1, ...holes.flatMap((h) => [h.a, h.b])])]
    .filter((v) => v >= s0 && v <= s1).sort((p, q) => p - q);
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    const open = holes.filter((h) => h.a <= a && h.b >= b).sort((p, q) => p.lo - q.lo);
    let y = y0, over = false;
    for (const h of open) {
      if (h.lo > y) { emit(a, b, y, h.lo, over); over = false; }
      if (h.hi >= y) over = !!h.leap;
      y = Math.max(y, h.hi);
    }
    if (y < y1) emit(a, b, y, y1, over);
  }
}
// Leaping out of a window. A window is too low to pass standing, so getting IN takes a jump with the
// legs pulled up (jump, then crouch). Going OUT a running jump is enough: the beam over the window
// carries `leap` (the axis across the wall and the direction of the outside), and whoever flies into
// it from the room ducks by themselves (stepPlayer in physics.js). `out`: +1 or -1, where the outside is.
// Wall running along X at depth z. holes: [{a, b, lo, hi}] in x / y.
function wallX(z, t, x0, x1, y0, y1, holes, color, out = 0) {
  wallPieces(x0, x1, y0, y1, holes, (a, b, lo, hi, over) => { const p = box(a, b, lo, hi, z - t / 2, z + t / 2, color); if (over && out) p.leap = { ax: 'z', dir: out }; });
}
// Wall running along Z at x. holes: [{a, b, lo, hi}] in z / y.
function wallZ(x, t, z0, z1, y0, y1, holes, color, out = 0) {
  wallPieces(z0, z1, y0, y1, holes, (a, b, lo, hi, over) => { const p = box(x - t / 2, x + t / 2, lo, hi, a, b, color); if (over && out) p.leap = { ax: 'x', dir: out }; });
}

const door = (a, b, y = 0) => ({ a, b, lo: y, hi: y + 2.8 });
// the sill 0.9 m up and 1.6 m of opening: a crouched jumper (1.2 m) flies through without touching the beam
export const WINDOW = { sill: 0.9, h: 1.6 };
const win = (a, b, y = 0) => ({ a, b, lo: y + WINDOW.sill, hi: y + WINDOW.sill + WINDOW.h, leap: true });

// ---------- Ground (pieces around the sunken pool) ----------
const GROUND = 0x6b6255;
const POOL = { x0: -9, x1: 9, z0: -40, z1: -32, floor: -1.6 };
const ground = (x0, x1, z0, z1) => { box(x0, x1, -2, 0, z0, z1, GROUND).ground = true; };
ground(-42, 42, POOL.z1, 49);
ground(-42, 42, -50, POOL.z0);
ground(-42, POOL.x0, POOL.z0, POOL.z1);
ground(POOL.x1, 42, POOL.z0, POOL.z1);

// ---------- Perimeter ----------
box(-41, -40, 0, 8, -49, 46, C.perim);
box(40, 41, 0, 8, -49, 46, C.perim);
box(-41, 41, 0, 8, -49, -48, C.perim);

// ---------- Street fence: tall brick fence with three gates ----------
const FENCE_Z = 30.3, FENCE_H = 4;
for (const [x0, x1] of [[-40, -32], [-28, -3], [3, 28], [32, 40]]) box(x0, x1, 0, FENCE_H, FENCE_Z - 0.3, FENCE_Z + 0.3, C.fence);
for (const x of [-36, -32, -28, -22, -16, -9.5, -3, 3, 9.5, 16, 22, 28, 32, 36]) {
  cbox(x, FENCE_Z, 0.8, 0.8, FENCE_H + 0.4, 0, C.pillar);
}

// ---------- Street outside the fence ----------
// Row of town houses closing the street off
for (const [x0, x1, h, c] of [[-41, -27, 12.8, C.facade1], [-27, -12, 9.6, C.facade2], [-12, 4, 12.8, C.facade3], [4, 19, 9.6, C.facade4], [19, 41, 12.8, C.facade2]]) {
  box(x0, x1, 0, h, 45, 48, c).facade = true;
  box(x0, x1, h, h + 0.4, 44.6, 48, C.roof);
}
// Parked cars along both kerbs (cover for the attackers)
const CAR = [0x0d0f12, 0x6b1a1c, 0xd6d2c6, 0x1d3350, 0x3f4a38];
// boxy off-roader: bonnet-high body with a tall cabin behind it
function car(x, z, w, color, extra) { Object.assign(cbox(x, z, 4.4, w, 1.08, 0, color), { car: true, ...extra }); cbox(x + 0.75, z, 2.7, w - 0.2, 0.82, 1.08, color).cabin = true; }
[[-27, 32.9], [-9, 32.9], [17, 32.9], [34, 32.9], [-32, 42.6], [-16, 42.6], [8, 42.6], [26, 42.6]].forEach(([x, z], i) => {
  car(x, z, 1.9, CAR[i % CAR.length], { rack: i % 3 === 1, roof: i % 5 === 3 ? 0xd6d2c6 : undefined });
});
// Street lamps and bins
for (const x of [-20, 0, 20]) {
  cbox(x, 31.4, 0.18, 0.18, 4.6, 0, C.lamp);
  cbox(x, 31.9, 0.4, 1.2, 0.15, 4.6, C.lamp).lamp = true;
}
cbox(-37, 43.3, 2, 1.2, 1.3, 0, 0x2f5d3a);
cbox(37, 43.3, 2, 1.2, 1.3, 0, 0x2f5d3a);
deco.push({ minX: -40, maxX: 40, minZ: 30.6, maxZ: 45, color: C.asphalt, kind: 'asphalt' });
deco.push({ minX: -40, maxX: 40, minZ: 30.6, maxZ: 32.6, color: 0x9a9890, y: 0.01, kind: 'paving' });
deco.push({ minX: -40, maxX: 40, minZ: 43.6, maxZ: 45, color: 0x9a9890, y: 0.01, kind: 'paving' });
for (let x = -36; x < 38; x += 6) deco.push({ minX: x, maxX: x + 3, minZ: 37.85, maxZ: 38.15, color: 0xe8e4d8, y: 0.012 });

// ---------- Mansion (x -14..14, z -26..-6) ----------
const F1 = 0, SLAB = 3.5, F2 = 3.8, TOP = 7, T = 0.4;
// Exterior walls (both floors)
wallX(-6, T, -14.2, 14.2, F1, TOP, [
  door(-1.5, 1.5), win(-10, -7), win(7, 10),
  { a: -1, b: 1, lo: F2, hi: F2 + 2.5 }, win(-10, -7, F2), win(7, 10, F2),
], C.house, 1);
wallX(-26, T, -14.2, 14.2, F1, TOP, [door(-10, -8), door(8, 10), win(-2, 2, F2)], C.house, -1);
wallZ(-14, T, -25.8, -6.2, F1, TOP, [door(-18, -16), win(-14, -10, F2)], C.house, -1);
wallZ(14, T, -25.8, -6.2, F1, TOP, [door(-12, -10), win(-20, -17, F2)], C.house, 1);
// A ladder up the east wall to the bedroom window: an unexpected way into the house (climbing is loud)
Object.assign(box(14.2, 14.3, 0, F2 + WINDOW.sill, -18.85, -18.15, 0x3a3d42), { ladder: { ax: 'x', dir: 1 }, hidden: true });
// Ground floor: the grand hall in the centre. West of it the living room (front) and the dining
// room (back) with a wide arch between them. East of it the study (front), then a strip with the
// guest toilet (off the hall) and a walk-through pantry, then the kitchen (back).
// New doorways sit on whole metres: the bots' paths run along a 1 m grid (nav.js).
const WI = 0.3;
wallZ(-5, WI, -25.8, -6.2, F1, SLAB, [door(-10, -8.5), door(-22, -20.5)], C.inner);
wallZ(5, WI, -25.8, -6.2, F1, SLAB, [door(-10, -8.5), door(-25, -23.2), door(-14.7, -13.3)], C.inner);
wallX(-15, WI, -13.8, -5.15, F1, SLAB, [door(-11, -8)], C.inner);            // living room | dining room
wallX(-13, WI, 5.15, 13.8, F1, SLAB, [door(10.3, 11.7)], C.inner);           // study | pantry
wallX(-16, WI, 5.15, 13.8, F1, SLAB, [door(9.3, 10.7)], C.inner);            // pantry | kitchen
wallZ(8.5, WI, -15.85, -13.15, F1, SLAB, [], C.inner);                        // toilet | pantry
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
// Gallery railings: the front edge and both sides (a gap by the top steps lets you step off sideways)
box(HOLE.x0, HOLE.x1, F2, F2 + 1, HOLE.z1, HOLE.z1 + 0.2, C.inner);
box(HOLE.x1, HOLE.x1 + 0.2, F2, F2 + 1, HOLE.z0 + 1.2, HOLE.z1, C.inner);
box(HOLE.x0 - 0.2, HOLE.x0, F2, F2 + 1, HOLE.z0 + 1.2, HOLE.z1, C.inner);
// Hanging chandelier over the hall
cbox(0, -16.2, 1.4, 1.4, 0.5, 5.6, C.gold).look = 'chandelier';
cbox(0, -16.2, 0.1, 0.1, TOP - 6.1, 6.1, C.gold).look = 'part';
// First floor: a gallery 2 m wide runs round the stair opening, the rooms open off it.
// West: the library (front) and the children's room (back). East: the master bedroom (front),
// a bathroom with a door to each bedroom, and the guest bedroom (back, the ladder window).
const UP = 7.2;
wallZ(-UP, WI, -25.8, -6.2, F2, TOP, [door(-23.7, -22.3, F2), door(-9.7, -8.3, F2)], C.inner);
wallZ(UP, WI, -25.8, -6.2, F2, TOP, [door(-23.7, -22.3, F2), door(-9.7, -8.3, F2)], C.inner);
wallX(-16, WI, -13.8, -UP - 0.15, F2, TOP, [door(-11.7, -10.3, F2)], C.inner);    // library | children's room
wallX(-13, WI, UP + 0.15, 13.8, F2, TOP, [door(10.3, 11.7, F2)], C.inner);        // master bedroom | bathroom
wallX(-16.6, WI, UP + 0.15, 13.8, F2, TOP, [door(8.3, 9.7, F2)], C.inner);        // bathroom | guest bedroom
// Roof, extended forward over the portico
box(-14.4, 14.4, TOP, TOP + 0.3, -26.4, -5.6, C.roof);
box(-7, 7, TOP, TOP + 0.3, -5.6, -0.8, C.roof);
// Portico: four tall columns and a balcony between them
for (const x of [-6, -2.6, 2.6, 6]) cbox(x, -1.5, 0.7, 0.7, TOP, 0, C.column).look = 'column';
box(-6.6, 6.6, SLAB, F2, -6.2, -2, C.balcony);
box(-6.6, 6.6, F2, F2 + 1, -2.2, -2, C.balcony);
box(-6.6, -6.4, F2, F2 + 1, -6, -2.2, C.balcony);
box(6.4, 6.6, F2, F2 + 1, -6, -2.2, C.balcony);
// Entrance steps
box(-3, 3, 0, 0.25, -6, -4.6, C.column);
// Dining room (ground floor, back west): long table, fireplace
cbox(-9.5, -20.5, 1.6, 5, 0.85, 0, C.wood).look = 'table';
box(-13.8, -13.1, 0, 1.6, -24.5, -22, C.stone);
// Kitchen (ground floor, back east): counters along two walls and an island
box(13.1, 13.8, 0, 1, -25.5, -18.4, C.counter);
box(10.4, 13.1, 0, 1, -25.6, -24.9, C.counter);
cbox(9.5, -20.5, 1.2, 3, 1, 0, C.counter);
cbox(6.2, -18.4, 1.2, 1.2, 0.8, 0, C.wood).look = 'table';      // breakfast table
// Library (first floor, front west): book walls, a reading desk
for (const b of [box(-13.8, -13.2, F2, F2 + 2.6, -9.5, -6.5, C.shelf), box(-13.8, -13.2, F2, F2 + 2.6, -15.8, -14.4, C.shelf),
  box(-7.95, -7.35, F2, F2 + 2.6, -15.8, -10.3, C.shelf)]) b.look = 'shelf';
cbox(-11.9, -7.1, 1.6, 1, 0.8, F2, C.wood).look = 'table';      // reading desk
// Children's room: a desk for homework
cbox(-10, -25.3, 1.6, 0.9, 0.75, F2, C.wood).look = 'table';
// Study (ground floor, front east): bookcases either side of the garden door
for (const b of [box(13.2, 13.8, 0, 2.6, -9.6, -6.4, C.shelf), box(5.15, 5.75, 0, 2.6, -8, -6.4, C.shelf)]) b.look = 'shelf';

// ---------- Wooden doors on the ground floor ----------
// Each leaf turns around its hinge h: it lies along dir when closed and along n when open.
const doors = [];
const leaf = (hx, hz, dx, dz, w, nx, nz) => ({ h: [hx, hz], dir: [dx, dz], w, n: [nx, nz] });
doors.push({ leaves: [leaf(-1.5, -6, 1, 0, 1.5, 0, -1), leaf(1.5, -6, -1, 0, 1.5, 0, -1)] }); // front, double
doors.push({ leaves: [leaf(-10, -26, 1, 0, 2, 0, 1)] });      // back, west
doors.push({ leaves: [leaf(10, -26, -1, 0, 2, 0, 1)] });      // back, east
doors.push({ leaves: [leaf(-14, -16, 0, -1, 2, 1, 0)] });     // west side
doors.push({ leaves: [leaf(14, -10, 0, -1, 2, -1, 0)] });     // east side
doors.push({ leaves: [leaf(-5, -8.5, 0, -1, 1.5, -1, 0)] });  // hall -> dining
doors.push({ leaves: [leaf(-5, -20.5, 0, -1, 1.5, -1, 0)] }); // hall -> dining (back)
doors.push({ leaves: [leaf(5, -8.5, 0, -1, 1.5, 1, 0)] });    // hall -> kitchen
doors.push({ leaves: [leaf(5, -23.2, 0, -1, 1.8, 1, 0)] });   // hall -> kitchen (back)
doors.push({ leaves: [leaf(5, -13.3, 0, -1, 1.4, 1, 0)] });   // hall -> guest toilet
doors.push({ leaves: [{ ...leaf(-37.7, 20.85, 1, 0, 1.2, 0, -1), tall: 2.08 }] }); // the hen house

// ---------- Courtyard ----------
cbox(0, 8, 5, 5, 0.7, 0, C.stone);   // fountain basin
cbox(0, 8, 1, 1, 2.2, 0, C.stone).look = 'fountain';   // fountain pillar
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
cbox(-30, 8, 2, 2, 0.8, 0, C.wood).look = 'table';

// ---------- The hen house («курятник») in the west corner of the front garden ----------
// A plank hut for whoever comes in from the street: a door on the side away from the mansion and a
// small window that looks across the courtyard at it (stand up to shoot, crouch to be out of sight).
// Its roof can be reached: hop onto the hedge, from the hedge onto the brick wall, then a running
// jump from the end of the wall onto the canopy over the door. The roof has two slopes: the boxes
// below are its steps (drawn as slopes by props-villa.js), and crouching on the far slope puts the
// ridge between you and the mansion.
export const COOP = { x0: -39.6, x1: -34.6, z0: 15, z1: 21, wall: 2.5, eave: 2.8, ridge: 4, over: 0.3, door: [-37.7, -36.5, 2.1], win: [16, 17.3, 1.05, 1.95] };
{
  const { x0, x1, z0, z1, wall: H, over: O } = COOP, t = 0.3, plank = 0x8d6b4a;
  const planks = (b) => { b.kind = 'planks'; return b; };
  const from = boxes.length;
  wallX(z1 - t / 2, t, x0, x1, 0, H, [{ a: COOP.door[0], b: COOP.door[1], lo: 0, hi: COOP.door[2] }], plank);
  wallX(z0 + t / 2, t, x0, x1, 0, H, [], plank);
  wallZ(x0 + t / 2, t, z0 + t, z1 - t, 0, H, [], plank);
  wallZ(x1 - t / 2, t, z0 + t, z1 - t, 0, H, [{ a: COOP.win[0], b: COOP.win[1], lo: COOP.win[2], hi: COOP.win[3] }], plank);
  for (let i = from; i < boxes.length; i++) planks(boxes[i]);
  // the roof: seven strips, 0.4 m higher towards the middle (low enough to walk up)
  const n = 7, w = (x1 - x0 + 2 * O) / n;
  for (let i = 0; i < n; i++) {
    const top = COOP.eave + 0.4 * Math.min(i, n - 1 - i);
    box(x0 - O + i * w, x0 - O + (i + 1) * w, H, top, z0 - O, z1 + O, C.roof).hidden = true;
  }
  // the porch roof over the door: half a metre below the second roof strip, a step up. It reaches 2 m out, so the
  // running jump from the brick wall lands on it with the slowest gun in hand too (3.9 m/s with the sniper rifle)
  planks(box(-39.1, -35.1, 2.55, 2.7, z1 + O, z1 + O + 2, plank));
  planks(box(x0 + t, x0 + t + 0.7, 0, 0.9, z0 + 0.6, z0 + 3.6, plank)); // nesting boxes along the back wall
  for (const x of [-38.95, -35.25]) planks(cbox(x, z1 + O + 1.9, 0.14, 0.14, 2.55, 0, plank)); // the porch posts
  box(-37.35, -36.85, 0, 2.2, 25.4, 30, C.fence);                       // the brick wall, from the street fence
  box(-36.85, -35.85, 0, 1.1, 25.9, 28.9, C.hedge);                       // the clipped hedge beside it
  deco.push({ minX: x0 + t, maxX: x1 - t, minZ: z0 + t, maxZ: z1 - t, color: 0xb59a62, kind: 'planks', y: 0.008 });
}

// ---------- Places to shoot from behind (stand up to fire, crouch or step aside to hide) ----------
// east of the courtyard, for whoever comes through the east gate: a stone wall, head-high at one end
box(25, 27, 0, 2.3, 20, 20.45, C.low);
box(27, 29.6, 0, 1.4, 20, 20.45, C.low);

// ---------- Garage (east, open to the west) ----------
box(24, 38, 0, 4, 1.8, 2.2, C.garage);
box(24, 38, 0, 4, 15.8, 16.2, C.garage);
box(37.8, 38.2, 0, 4, 2.2, 15.8, C.garage);
box(24, 38.2, 4, 4.3, 1.8, 16.2, C.roof);
cbox(24.3, 5, 0.6, 0.6, 4, 0, C.garage);
cbox(24.3, 13, 0.6, 0.6, 4, 0, C.garage);
car(31, 8, 1.9, 0x0d0f12);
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
// paved deck around the water (four strips, so the pool itself stays open)
for (const [x0, x1, z0, z1] of [[POOL.x0 - 1.5, POOL.x1 + 1.5, POOL.z0 - 1.5, POOL.z0], [POOL.x0 - 1.5, POOL.x1 + 1.5, POOL.z1, POOL.z1 + 1.5],
  [POOL.x0 - 1.5, POOL.x0, POOL.z0, POOL.z1], [POOL.x1, POOL.x1 + 1.5, POOL.z0, POOL.z1]]) deco.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, color: 0xcfc6b4, kind: 'paving' });
// Sun loungers and parasol tables
for (const x of [-12.5, -15.5]) cbox(x, -36, 0.9, 2.1, 0.45, 0, C.lounger).look = 'lounger';
cbox(13.5, -34, 0.9, 2.1, 0.45, 0, C.lounger).look = 'lounger';
cbox(-14, -40.5, 1, 1, 0.8, 0, C.wood).look = 'table';
cbox(-14, -40.5, 0.12, 0.12, 2.4, 0.8, C.wood).look = 'part';
cbox(-14, -40.5, 2.6, 2.6, 0.15, 2.4, C.parasol).look = 'parasol';

// ---------- Pool house (south-east) ----------
const PH = 3.4;
wallX(-38, T, 22, 34.2, 0, PH, [door(26, 28.2), win(30, 32.5)], C.house, 1);
wallX(-46, T, 22, 34.2, 0, PH, [win(25, 28)], C.house, -1);
wallZ(22, T, -45.8, -38.2, 0, PH, [door(-43.2, -41)], C.house);
wallZ(34, T, -45.8, -38.2, 0, PH, [], C.house);
box(21.6, 34.4, PH, PH + 0.3, -46.4, -37.6, C.roof);
box(31, 33.6, 0, 1, -45.6, -44.4, C.counter);
cbox(28, -42.5, 1.4, 1.4, 0.8, 0, C.wood).look = 'table';

// ---------- Back garden ----------
box(-30, -22, 0, 1.3, -44, -43, C.hedge);
box(-34, -33, 0, 1.3, -40, -30, C.hedge);
cbox(-20, -42, 1.6, 1.6, 1.6, 0, C.crate);
cbox(16, -44, 1.6, 1.6, 1.6, 0, C.crate);
cbox(17.6, -44, 1.6, 1.6, 1.6, 0, C.crate);
cbox(0, -45, 5, 1.2, 1.1, 0, C.low);

// Trees: trunk + canopy
// (drawn as rounded trees with apples by the client; these boxes are the collision)
for (const [x, z] of [[20, -15], [30, -22], [-30, -21], [-26, -36], [36, -32]]) {
  cbox(x, z, 0.5, 0.5, 3.2, 0, C.trunk).tree = 'trunk';
  cbox(x, z, 3.2, 3.2, 2.2, 3.2, C.leaf).tree = 'apple';
}
// Palms in the front garden and by the pool (only the trunk stops you)
for (const [x, z, h] of [[32, 23, 6.8], [-34, 24, 7.2], [-22, 18, 6.2], [-6, -46, 7]]) cbox(x, z, 0.42, 0.42, h, 0, C.trunk).tree = 'palm';
// One cherry blossom tree in the courtyard
cbox(19, 10, 0.45, 0.45, 3, 0, C.trunk).tree = 'trunk';
cbox(19, 10, 3.4, 3.4, 2, 3, C.sakura).tree = 'sakura';

// Floors inside buildings (visual only, on top of the ground)
deco.push({ minX: -13.8, maxX: 13.8, minZ: -25.8, maxZ: -6.2, color: 0x9a7048, kind: 'parquet', y: 0.008 });
// tiles in the kitchen, the pantry and the toilet, and in the bathroom upstairs
deco.push({ minX: 5.15, maxX: 13.8, minZ: -25.8, maxZ: -13.15, color: 0xc9c2b4, kind: 'tiles', y: 0.014 });
deco.push({ minX: 7.35, maxX: 13.8, minZ: -16.45, maxZ: -13.15, color: 0xb9c7cc, kind: 'tiles', y: F2 + 0.008 });
deco.push({ minX: 22.2, maxX: 33.8, minZ: -45.8, maxZ: -38.2, color: 0xb9b2a6, kind: 'tiles', y: 0.008 });
deco.push({ minX: 24, maxX: 37.8, minZ: 2.2, maxZ: 15.8, color: 0x8d8c88, kind: 'asphalt', y: 0.008 });
deco.push({ minX: -34, maxX: -26, minZ: 4, maxZ: 12, color: 0xb0a898, kind: 'paving', y: 0.008 });
// Visual-only ground patches
deco.push({ minX: -26, maxX: -10, minZ: 1, maxZ: 22, color: 0x4a7a3a });
deco.push({ minX: 10, maxX: 22, minZ: 1, maxZ: 22, color: 0x4a7a3a });
deco.push({ minX: -3, maxX: 3, minZ: -6, maxZ: 30.6, color: 0x8b8378, kind: 'paving' });
deco.push({ minX: -38, maxX: -16, minZ: -47, maxZ: -30, color: 0x4a7a3a });
deco.push({ minX: 18, maxX: 38, minZ: -36, maxZ: -30, color: 0x4a7a3a });

// ---------- Modelled furniture and clutter ----------
const place = modelPlacer(models, (x0, x1, y0, y1, z0, z1) => { box(x0, x1, y0, y1, z0, z1, C.wood).look = 'model'; });
// Hall: plants by the door, a clock, armchairs at the foot of the stairs, a statue seen between the flights
place('plant', -2.5, -6.8); place('plant', 2.5, -6.8);
place('clock', 4.6, -7.1, { turn: 3 });
place('armchair', -4.2, -11.6, { turn: 1 }); place('armchair', 4.2, -11.6, { turn: 3 });
place('lamp', -4.4, -12.25); place('lamp', 4.4, -12.25);
place('dresser', -4.5, -7.3, { turn: 1 });
place('bench', -3.4, -23.2, { turn: 2 }); place('bench', 3.4, -21.2, { turn: 2 });
place('statue', 0, -25.3);
// Gallery: a grand piano and a sofa by the balcony door, a window seat on the back landing
place('piano', -3.3, -8.1, { turn: 1, y: F2 });
place('sofa', 3.6, -6.75, { turn: 2, y: F2, tint: [0.85, 0.62, 0.55] }); place('plant', 6.2, -6.9, { y: F2 }); place('plant', -6.2, -6.9, { y: F2 });
place('bench', 0, -25.3, { y: F2 }); place('plant', -3.2, -25.2, { y: F2 }); place('plant', 3.2, -25.2, { y: F2 });
place('clock', -6.75, -14.5, { turn: 1, y: F2 }); place('dresser', 6.65, -15.5, { turn: 3, y: F2 });
// Living room: a corner sofa and armchairs round a coffee table, facing the television
place('tvunit', -12.4, -14.45, { size: 1.5 });
place('cornersofa', -11.6, -9.6, { turn: 2, size: 0.88 });
place('coffee', -11.9, -11.9); place('armchair', -8.6, -12.2, { turn: 3, skew: 0.3 });
place('lamp', -13.3, -8); place('plant', -13.2, -6.9); place('plant', -5.8, -6.8);
place('shelf', -5.5, -12.6, { turn: 3 }); place('dresser', -5.6, -14.2, { turn: 3 });
// Dining room: chairs along the table, a cabinet, an armchair by the fireplace
for (const z of [-22.4, -21.13, -19.87, -18.6]) { place('chair', -10.55, z, { turn: 1 }); place('chair', -8.45, z, { turn: 3 }); }
place('lamp', -13.3, -21.3);
place('wardrobe', -5.55, -17.4, { turn: 3 }); place('dresser', -13.45, -19.6, { turn: 1 });
place('clock', -13.55, -15.6, { turn: 1 }); place('dresser', -6.6, -25.45); place('plant', -13.2, -25.2); place('plant', -5.8, -15.8); place('plant', -5.8, -25.2);
// Kitchen: fridge and stove at the end of the counter, chairs at the breakfast table, an island
place('fridge', 13.3, -16.65, { turn: 3 }); place('stove', 13.4, -17.75, { turn: 3 });
place('chair', 6.2, -17.35, { turn: 2 }); place('chair', 6.2, -19.45);
place('dresser', 5.7, -21.4, { turn: 1 }); place('plant', 5.8, -16.8);
// Pantry and guest toilet
place('washer', 12.75, -13.6, { turn: 2 }); place('shelf', 13.55, -15.1, { turn: 3 }); place('barrel', 9.1, -15.45); place('cabinet', 12.3, -15.5, { turn: 2 });
place('toilet', 5.55, -15.4, { turn: 1 }); place('vanity', 8.07, -14.5, { turn: 3, size: 1.6 });
// Study: a desk facing the door, a sofa, bookcases, a clock
place('desk', 11.6, -8.6, { turn: 2 }); place('armchair', 11.6, -7.3, { turn: 2 });
place('sofa', 7.2, -12.4, { tint: [0.6, 0.42, 0.34] }); place('lamp', 5.6, -12.4); place('coffee', 7.2, -11.2);
place('clock', 13.5, -12.5, { turn: 3 });
// Library
place('chair', -11.9, -7.95, { turn: 2, y: F2 });
place('armchair', -12.6, -11.3, { turn: 1, y: F2, skew: -0.3 }); place('armchair', -10.2, -13.2, { turn: 2, y: F2, skew: 0.4 }); place('coffee', -11.4, -12.4, { turn: 1, y: F2 });
place('lamp', -13.3, -13.8, { y: F2 }); place('plant', -7.9, -6.8, { y: F2 }); place('clock', -7.6, -7.9, { turn: 3, y: F2 });
// Children's room: two beds, a desk, a wardrobe, a chest
place('kidbed', -13.15, -24.8, { y: F2, size: 1.05 }); place('kidbed', -13.15, -17.15, { turn: 2, y: F2, size: 1.05, tint: [1, 0.78, 0.8] });
place('chair', -10, -24.5, { turn: 2, y: F2, skew: 0.4 }); place('wardrobe', -7.75, -19.4, { turn: 3, y: F2 });
place('dresser', -13.45, -21, { turn: 1, y: F2 }); place('lamp', -7.7, -25.4, { y: F2 });
place('shelf', -7.6, -21.2, { turn: 3, y: F2 }); place('armchair', -11.6, -18.3, { turn: 1, y: F2, skew: 0.5, tint: [1, 0.85, 0.45] }); place('coffee', -10.2, -20.6, { y: F2, skew: 0.3 }); place('plant', -7.8, -16.6, { y: F2 });
// Master bedroom: the bed against the far wall, wardrobe, dressing table
place('doublebed', 12.8, -9.3, { turn: 3, y: F2, size: 1.3 });
place('lamp', 13.4, -7.9, { y: F2 }); place('lamp', 13.4, -10.7, { y: F2 });
place('wardrobe', 8.4, -12.4, { y: F2 }); place('dresser', 7.7, -11.2, { turn: 1, y: F2 });
place('armchair', 12.9, -6.9, { turn: 3, y: F2 }); place('tvunit', 7.65, -7.3, { turn: 1, y: F2, size: 1.3 }); place('plant', 13.2, -12.3, { y: F2 });
// Bathroom
place('bathtub', 12.4, -15.85, { turn: 1, y: F2, size: 1.12 }); place('toilet', 13.4, -13.75, { turn: 3, y: F2 });
place('vanity', 7.72, -14.8, { turn: 1, y: F2, size: 2 });
// Guest bedroom
place('doublebed', 10.5, -24.8, { y: F2, size: 1.2, tint: [0.78, 0.86, 1] });
place('lamp', 12.1, -25.4, { y: F2 }); place('lamp', 8.9, -25.4, { y: F2 });
place('wardrobe', 7.75, -19.6, { turn: 1, y: F2 }); place('dresser', 13.45, -23, { turn: 3, y: F2 });
place('armchair', 12.6, -21.4, { turn: 3, y: F2, skew: 0.3 }); place('plant', 13.2, -25.2, { y: F2 });
// Portico and courtyard
place('plant', -4.4, -5.2); place('plant', 4.4, -5.2);
place('statue', -15, 15); place('statue', 17, 4, { turn: 3 });
place('bench', -5.5, 8, { turn: 3 }); place('bench', 5.5, 8, { turn: 1 }); place('bench', -21, 18, { turn: 1 }); place('bench', 4.3, 19.5, { turn: 3 });
place('pots', -8.2, 2.2); place('pots', 21.5, 21.5, { turn: 2 });
// Gazebo
place('chair', -30, 6.7); place('chair', -31.3, 8, { turn: 1 }); place('chair', -28.7, 8, { turn: 3 });
place('pots', -31.4, 11.1);
// Garage
place('tyres', 36.9, 3.2); place('tyres', 35.9, 3.05); place('tyres', 26, 3.1);
place('barrel', 37.1, 10.4); place('barrel', 37.1, 11.3); place('barrel', 25.6, 14.9);
place('workbench', 37.2, 6.5, { turn: 3 }); place('workbench', 31, 15.2, { turn: 2 });
// Side yards
place('barrel', 27.3, -8); place('barrel', -32.3, -8.9); place('barrel', -26.6, -22.3);
place('cart', -28, -40.8, { turn: 1 });
place('statue', -19, -33, { turn: 1 });
// Pool and pool house
place('pots', 11.5, -30.9); place('pots', -10.6, -42.3, { turn: 2 });
place('plant', -10.3, -30.9); place('plant', 10.3, -42.3);
place('chair', 26.95, -42.5, { turn: 1 }); place('chair', 29.05, -42.5, { turn: 3 });
place('fridge', 33.35, -39, { turn: 3 });
place('armchair', 23.2, -45, { turn: 1 });
place('plant', 33.2, -41.5); place('lamp', 22.7, -38.8);
place('bench', -12, -29.6); place('bench', 5, -43.6, { turn: 2 }); place('bench', -28, -34.5, { turn: 1 });

const VILLA = {
  id: 'villa',
  name: 'Вилла',
  theme: 'villa',
  music: '/music/villa.mp3',
  steps: 'stone',           // which footstep sounds the map uses
  groundKind: 'grass',
  teamNames: ['Террористы', 'Спецназ'],
  teamGoals: ['Вы террористы: удержите виллу', 'Вы спецназ: прорвитесь за забор и захватите виллу'],
  bounds: { minX: -42, maxX: 42, minZ: -50, maxZ: 46 },
  doors,
  boxes, // everything solid, including the ground pieces (flag `ground`)
  deco,
  models,
  // [x, y, z]
  spawns: [
    [-12, 0, 27], [12, 0, 27], [0, 0, 27],
    [30, 0, 12.5], [-30, 0, 10.5],
    [-15, 0, -28.5], [15, 0, -28.5],
    [-7, 0, -17], [8, 0, -9.5], [-10, F2, -10],
    [-35, 0, -14], [34, 0, -12],
    [-25, 0, -33], [28, 0, -41], [12, 0, -46], [-3, POOL.floor, -36], [10, F2, -18.5],
    [-20, 0, 38], [20, 0, 38], [0, 0, 40],
  ],
  // Team mode: the house team defends the mansion, the street team starts behind the fence
  teamSpawns: [
    [[-7, 0, -17], [-7, 0, -9], [8, 0, -9.5], [11.6, 0, -21], [-3, 0, -8], [3, 0, -8],
      [-10, F2, -9.5], [-12, F2, -20], [8, F2, -24], [10, F2, -14.5]],
    [[-34, 0, 38], [-24, 0, 40], [-14, 0, 37], [-5, 0, 40], [5, 0, 40], [14, 0, 37], [24, 0, 40], [34, 0, 38]],
  ],
  // Ammo crates refill reserve ammo and one grenade; medkits heal 50 HP
  pickups: [
    { type: 'ammo', p: [0, 0, 14] }, { type: 'ammo', p: [28, 0, 13] }, { type: 'ammo', p: [0, 0, -9] },
    { type: 'ammo', p: [9, F2, -18] }, { type: 'ammo', p: [-30, 0, 5] }, { type: 'ammo', p: [25, 0, -44] },
    { type: 'ammo', p: [-13, 0, -31] },
    { type: 'med', p: [-7, 0, -13.5] }, { type: 'med', p: [11, F2, -8] }, { type: 'med', p: [12, 0, -44] },
    { type: 'med', p: [35, 0, -5] }, { type: 'med', p: [-35, 0, -26] }, { type: 'med', p: [-8, F2, -24] },
  ],
};

// All maps. The server runs every map at once; the page builds the one picked in the menu
// (?map=… in the address, or the last choice saved on this device).
export const MAPS = { villa: VILLA, desert: DESERT, fort: FORT, office: OFFICE, metro: METRO, ski: SKI, baikonur: BAIKONUR, range: RANGE };
const wanted = typeof location !== 'undefined'
  ? new URLSearchParams(location.search).get('map') || globalThis.localStorage?.getItem('arena-map')
  : null;
export const MAP = MAPS[wanted] || VILLA;

export const DOOR = { thick: 0.08, height: 2.75 }; // a leaf may be lower: `tall`
// Collision box of a door leaf, closed or open
export function leafBox(l, open) {
  const t = DOOR.thick / 2;
  const [hx, hz] = l.h, [dx, dz] = l.dir, [nx, nz] = l.n;
  let ax, az, bx, bz, px, pz;
  if (!open) {
    ax = hx + dx * 0.03; az = hz + dz * 0.03; bx = hx + dx * (l.w - 0.03); bz = hz + dz * (l.w - 0.03);
    px = Math.abs(dz) * t; pz = Math.abs(dx) * t;
  } else {
    const cx = hx + dx * 0.05, cz = hz + dz * 0.05;
    ax = cx + nx * 0.03; az = cz + nz * 0.03; bx = cx + nx * (l.w - 0.03); bz = cz + nz * (l.w - 0.03);
    px = Math.abs(nz) * t; pz = Math.abs(nx) * t;
  }
  return {
    minX: Math.min(ax, bx) - px, maxX: Math.max(ax, bx) + px,
    minY: 0, maxY: l.tall || DOOR.height,
    minZ: Math.min(az, bz) - pz, maxZ: Math.max(az, bz) + pz,
  };
}

export const PLAYER = {
  radius: 0.35,   // collision half-width
  height: 1.8,
  eye: 1.6,
  maxHp: 100,
  // metres a second before the weapon in hand and the pace are counted in (physics.js PACE): a run with a
  // pistol is 5.2 m/s, with the rifle 4.5, with the sniper rifle 3.9. It was 6 (7.2 with a pistol), half
  // as fast again as in CS2: a runner crossed a sniper's scope in under a second and nobody could hit one.
  speed: 4.3,
};

// Heights the bots aim at. What a bullet hits is the body zones in ballistics.js.
export const HITBOX = {
  bodyHalf: 0.4, bodyTop: 1.45,
  headY: 1.65, headR: 0.25,
  // crouched
  crouchTop: 0.95, crouchHeadY: 1.12,
};

// slot = number key. type: gun | melee | nade
// slot: the number key (as in CS2: 1 the main gun, 2 the pistol, 3 the knife, 4 grenades; the other guns follow).
// speedMul: how fast the player moves with it in hand (the knife is the fastest, the sniper rifle the slowest);
// the server holds players to the same numbers (guard.js).
export const WEAPONS = {
  rifle: {
    slot: 1, name: 'Автомат', short: 'AR', type: 'gun', auto: true,
    dmg: 26, headMul: 3, fireMs: 100, mag: 30, reserve: 120, reloadMs: 2200,
    spread: 0.011, adsSpread: 0.0015, moveSpread: 0.022, recoil: 0.012,
    // the first two bullets go where the sight is; from the third the spray climbs, then wanders left
    // and right and scatters, so a long burst has to be pulled down against (or fired in short ones)
    rise: 0.105, riseN: 5, riseFrom: 1, sway: 0.03, swayW: 0.55, swayFrom: 3, drift: -0.008, bloom: 0.0016, bloomFrom: 2, cool: 12,
    falloffStart: 45, falloffEnd: 160, falloffMin: 0.65, pierce: 0.22,
    range: 200, speedMul: 0.88, adsFov: 55,
  },
  shotgun: {
    slot: 5, name: 'Дробовик', short: 'SG', type: 'gun', auto: false, pellets: 9,
    dmg: 11, headMul: 1.5, fireMs: 850, mag: 6, reserve: 30, reloadMs: 2600,
    spread: 0.06, adsSpread: 0.045, moveSpread: 0.01, recoil: 0.05,
    rise: 0.11, riseN: 1.6, cool: 2.4, airSpread: 0.07,
    range: 45, falloffStart: 10, speedMul: 0.93, adsFov: 65,
  },
  sniper: {
    slot: 6, name: 'Снайперка', short: 'SR', type: 'gun', auto: false, scope: true,
    dmg: 110, headMul: 2, fireMs: 1400, mag: 5, reserve: 20, reloadMs: 3000,
    spread: 0.08, adsSpread: 0, moveSpread: 0.05, recoil: 0.06,
    rise: 0.13, riseN: 1.4, sway: 0.012, swayW: 2.1, cool: 1.6, airSpread: 0.22, pierce: 0.45,
    range: 300, speedMul: 0.76, adsFov: 18,
  },
  pistol: {
    slot: 2, name: 'Пистолет', short: 'P', type: 'gun', auto: false,
    dmg: 22, headMul: 3, fireMs: 160, mag: 12, reserve: 48, reloadMs: 1500,
    spread: 0.009, adsSpread: 0.003, moveSpread: 0.01, recoil: 0.02,
    // slow taps stay on the spot, fast ones walk upwards
    rise: 0.05, riseN: 3, sway: 0.008, swayW: 1.3, bloom: 0.002, cool: 7, airSpread: 0.1,
    falloffStart: 22, falloffEnd: 90, falloffMin: 0.5, pierce: 0.1,
    range: 150, speedMul: 1, adsFov: 62,
  },
  knife: {
    slot: 3, name: 'Нож', short: 'K', type: 'melee',
    // the quick slash (the fire button) and the slow thrust (the aim button); in the back either one kills (knife.js)
    dmg: 45, heavyDmg: 60, fireMs: 420, heavyMs: 1000, speedMul: 1.08,
    // the blade connects this long after the swing starts; a slash sweeps wide, a thrust reaches further
    hitMs: 140, heavyHitMs: 250, range: 2.1, heavyRange: 2.5, cone: 0.62, heavyCone: 0.88,
  },
  rpg: {
    slot: 7, name: 'Гранатомёт', short: 'RPG', type: 'gun', proj: true, auto: false,
    dmg: 125, radius: 5.5, headMul: 1, fireMs: 900, mag: 1, reserve: 5, reloadMs: 2600,
    spread: 0.012, adsSpread: 0.002, moveSpread: 0.02, recoil: 0.09,
    rise: 0.16, riseN: 1.2, cool: 1.5,
    speed: 42, gravity: 1.6, range: 170, speedMul: 0.82, adsFov: 52,
  },
  grenade: {
    slot: 4, name: 'Граната', short: 'G', type: 'nade',
    count: 2, max: 3, fireMs: 900, throwSpeed: 18, fuseMs: 2200, radius: 7, dmg: 110, speedMul: 1.02,
  },
};
// «Гонка вооружений»: the weapons in the order they are earned. Every step takes `kills` kills,
// the knife at the end takes one, and that one wins the round.
export const GUN_RACE = { ladder: ['rifle', 'shotgun', 'rpg', 'sniper', 'pistol', 'knife'], kills: 2 };
export const raceNeed = (lv) => (lv >= GUN_RACE.ladder.length - 1 ? 1 : GUN_RACE.kills);
export const MODES = ['ffa', 'tdm', 'gun', 'bomb'];
export const MODE_NAME = { ffa: 'все против всех', tdm: 'команда на команду', gun: 'гонка вооружений', bomb: 'бомба' };
// Training («Тренировка», mode 'practice') is played on its own map, the firing range, and nothing else is
// played there (MAP.modes). The enemies are targets that never shoot (MAP.targets, server/practice.js).
// respawnMs: a target that was shot stands up again this soon. A timed test («Зачёт») starts when a player
// steps on one of MAP.drillPads (within padR of its middle) and counts the targets shot in drillMs.
export const PRACTICE = { respawnMs: 3000, drillMs: 45000, padR: 1.3 };
MODE_NAME.practice = 'тренировка';
// The modes a map can be played in
export const modesOf = (mapId) => MAPS[mapId]?.modes || MODES;
// Modes with two sides
export const teamsIn = (mode) => mode === 'tdm' || mode === 'bomb';
// «Бомба»: short rounds with one life. Террористы (team 0) carry a bomb to one of two points and set it,
// Спецназ (team 1) stop them or take the bomb apart. How many rounds make a match, when the sides change
// places and what everything costs is in economy.js. defuseMs is halved by the «Набор сапёра».
// Times are in ms. siteR: how far from the middle of a point the bomb can be set; reach: how close to
// the bomb a player must stand to take it apart (or pick it up); dmg and radius: the explosion.
export const BOMB = {
  freezeMs: 15000, roundMs: 115000, overMs: 6000, plantMs: 3200, defuseMs: 10000, fuseMs: 40000,
  siteR: 4.5, reach: 1.9, still: 0.7, dmg: 420, radius: 17,
};
// Where the points are, per map: [x, y, z] or [x, y, z, radius] for a point inside a small building,
// so that the bomb is set indoors and not against the wall outside. swap: the sides start at each other's bases (on the Villa the
// terrorists come from the street and the bomb is set inside the house, so the house is worth entering and holding).
export const BOMB_SITES = {
  villa: { swap: true, sites: [[-9.5, 0, -10.5], [9.5, 0, -9.6]] }, // inside the mansion: the living room and the study
  desert: { sites: [[-16, 0, 20], [23, 0, 21]] },
  office: { sites: [[17, 4, 11], [18, 4, -12]] },
  metro: { sites: [[13, 0, -2], [29, 4.6, -3]] },
  ski: { sites: [[-3, 0, 3], [28, 0, 24.5, 3.4]] },
  baikonur: { sites: [[1, 0, 7.2, 3.3], [29, 0, 14]] },
};
export const SITE_NAME = ['A', 'B'];
// How far from its middle a point reaches
export const siteR = (s) => s[3] || BOMB.siteR;
// The point a place belongs to (its number), or -1
export function siteAt(mapId, p) {
  return BOMB_SITES[mapId].sites.findIndex((s) => Math.hypot(p[0] - s[0], p[2] - s[2]) <= siteR(s) && Math.abs(p[1] - s[1]) < 1.5);
}
// Grenades besides the ordinary one (WEAPONS.grenade): both are thrown the same way.
// smoke: a cloud of `radius` that stands for `ms`; flash: blinds whoever sees it go off within `radius`, for up to `ms`.
export const NADE_KINDS = ['he', 'smoke', 'flash'];
export const NADES = {
  he: { name: 'Осколочная', short: 'Граната' }, // its numbers are WEAPONS.grenade
  smoke: { name: 'Дымовая', short: 'Дым', count: 1, fuseMs: 1700, radius: 5.5, ms: 16000 },
  flash: { name: 'Световая', short: 'Свет', count: 1, fuseMs: 1500, radius: 30, ms: 4200 },
};
// How many grenades a player carries, however they came (the start of a life, the shop, a crate, a
// dead player's things): `all` of every kind together, and so many of each (by the player's counter).
export const NADE_CARRY = { all: 4, nades: 3, sm: 1, fl: 2 };
export const nadesHeld = (p) => (p.nades || 0) + (p.sm || 0) + (p.fl || 0);
export const nadeRoom = (p, stock) => Math.max(0, Math.min(NADE_CARRY[stock] - (p[stock] || 0), NADE_CARRY.all - nadesHeld(p)));
// What a killed player leaves on the floor (server/drops.js): the guns they found or bought and the
// grenades they had left. ms: how long it lies there where lives follow one another (a round mode
// clears the floor at the start of a round); reach: how near a player has to come to take it.
export const DROPS = { ms: 30000, reach: 1.3 };
// Does the straight line from a to b pass through a cloud of smoke? smokes: [{ p: [x, y, z] }]
export function smokeBetween(smokes, a, b) {
  const r = NADES.smoke.radius * 0.85;
  for (const s of smokes) {
    const c = [s.p[0], s.p[1] + 1.2, s.p[2]];
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1e-9;
    const k = Math.max(0, Math.min(1, ((c[0] - a[0]) * d[0] + (c[1] - a[1]) * d[1] + (c[2] - a[2]) * d[2]) / len2));
    if (Math.hypot(a[0] + d[0] * k - c[0], a[1] + d[1] * k - c[1], a[2] + d[2] * k - c[2]) < r) return true;
  }
  return false;
}
// How badly a flash blinds: 0 to 1. dist: metres to it; facing: cosine between the look and the direction to it.
export function flashPower(dist, facing) {
  if (dist > NADES.flash.radius) return 0;
  const near = 1 - (dist / NADES.flash.radius) ** 2;
  const look = facing > 0.35 ? 1 : facing > -0.2 ? 0.55 : 0.22;
  return look * (0.3 + 0.7 * near);
}
export const WEAPON_ORDER = Object.keys(WEAPONS).sort((a, b) => WEAPONS[a].slot - WEAPONS[b].slot);

export const NET = {
  tickMs: 33,       // server snapshot rate (~30 Hz)
  sendMs: 33,       // client state rate
  interpMs: 100,    // remote players are rendered this far in the past
  maxRewindMs: 300, // lag compensation limit
  respawnMs: 5000,  // long enough to see how you died: the camera shows your own body for this long
};

// Things that lie on a map besides ammo crates and medkits (see MAP.pickups):
//   { type: 'gun', w } — a weapon, on maps where you do not start with everything (MAP.loadout)
//   one of POWERUPS    — a boost that lasts `ms` after you take it
//   { type: 'mega' }   — health above the usual maximum
// `back` is how long the thing is gone after somebody took it.
export const POWERUPS = {
  quad: { name: 'Ярость', hint: 'урон ×2', ms: 20000, back: 60000, color: 0xb45cff, bit: 1 },
  haste: { name: 'Скорость', hint: 'бег в полтора раза быстрее', ms: 20000, back: 45000, color: 0xffc928, bit: 2 },
  jump: { name: 'Прыжок', hint: 'прыжки втрое выше', ms: 25000, back: 45000, color: 0x4ade80, bit: 4 },
  invis: { name: 'Невидимость', hint: 'вас почти не видно', ms: 20000, back: 60000, color: 0x9fd8ff, bit: 8 },
  shield: { name: 'Щит', hint: 'урон по вам вдвое меньше', ms: 25000, back: 60000, color: 0x5b8cff, bit: 16 },
};
//   { type: 'armor' }  — a vest with a helmet, see VEST
export const BOOST = { damage: 2, shield: 0.5, speed: 1.5, jump: 13.5, megaHp: 100, megaMax: 200, megaBack: 45000, gunBack: 12000 };
// A vest with a helmet that lies on a map (the Fort). Taking it makes the vest whole again and puts a new
// helmet on, so it is worth coming back for. The vest takes its part of every hit on the body, as the
// one that is bought in «Бомба» does (armorHit in economy.js). The helmet works once: the first bullet in
// the head does not kill, it does what a hit in the chest would do, and the helmet is gone.
export const VEST = { name: 'Бронежилет и шлем', max: 100, back: 30000, color: 0x9ccc65 };
// What is left of a hit on the head of somebody in a helmet. headMul: of the gun; hp: the victim's health.
export const helmetHit = (dmg, headMul, hp) => Math.max(0, Math.min(dmg / (headMul || 1), hp - 1));
// Bit mask of the boosts a player has right now. fx: { quad: until, ... } in the clock of `now`.
export const fxBits = (fx, now) => Object.keys(POWERUPS).reduce((m, k) => m | (fx[k] > now ? POWERUPS[k].bit : 0), 0);

// Lifts (MAP.lifts): { x, z, half, y0, y1, exit }. The platform waits at y0; somebody steps on it and
// the server starts a trip at time t0: a short pause, up, a wait at the top, down again.
export const LIFT = { delay: 400, speed: 3.2, hold: 2600 };
export const liftTrip = (l) => LIFT.delay + LIFT.hold + 2 * ((l.y1 - l.y0) / LIFT.speed) * 1000;
// Height of the platform's top, `ms` after its trip started (negative or past the end: at rest)
export function liftTop(l, ms) {
  const run = ((l.y1 - l.y0) / LIFT.speed) * 1000;
  let t = ms - LIFT.delay;
  if (!(ms >= 0) || t <= 0) return l.y0;
  if (t < run) return l.y0 + (l.y1 - l.y0) * (t / run);
  t -= run;
  if (t < LIFT.hold) return l.y1;
  t -= LIFT.hold;
  return t < run ? l.y1 - (l.y1 - l.y0) * (t / run) : l.y0;
}
// The lift as a solid: a column from the ground up to the platform, so nobody can get underneath
export const liftBox = (l) => ({ minX: l.x - l.half, maxX: l.x + l.half, minY: 0, maxY: l.y0, minZ: l.z - l.half, maxZ: l.z + l.half, lift: true });

// Snowstorms (MAP.storm): { every, len, ramp, lead, sight }. For `len` ms out of every `every` the air is
// full of snow; it thickens and clears over `ramp` ms. `ms` is the server's clock, so everybody is in
// the same weather. Returns 0 (clear) to 1 (the worst of it).
export function stormAt(storm, ms) {
  if (!storm || !(ms > 0)) return 0;
  const t = (ms + storm.every - storm.lead) % storm.every;
  if (t > storm.len) return 0;
  return Math.min(1, t / storm.ramp, (storm.len - t) / storm.ramp);
}
// How far one sees through it, in metres (Infinity in clear air)
export const stormSight = (storm, ms) => { const k = stormAt(storm, ms); return k > 0.02 ? storm.sight / k : Infinity; };

// Grenade physics, shared so client prediction and server agree
export const NADE = { gravity: 20, bounce: 0.55, friction: 0.8, radius: 0.12 };
