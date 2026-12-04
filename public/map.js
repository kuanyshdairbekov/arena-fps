// Shared map definition: used by both the server (hit detection) and the client (rendering + collision).
// Each box: center x/z, width (x), depth (z), height, base y.

const C = {
  wall: 0x5a6270,
  plat: 0x8a6d4a,
  step: 0x9c7d56,
  crate: 0xb07a3a,
  cover: 0x4e7a8a,
  tower: 0x6b5b7a,
};

function b(x, z, w, d, h, y0 = 0, color = C.crate) {
  return {
    minX: x - w / 2, maxX: x + w / 2,
    minY: y0, maxY: y0 + h,
    minZ: z - d / 2, maxZ: z + d / 2,
    color,
  };
}

const boxes = [];

// Perimeter walls
boxes.push(b(0, -30.5, 62, 1, 6, 0, C.wall));
boxes.push(b(0, 30.5, 62, 1, 6, 0, C.wall));
boxes.push(b(-30.5, 0, 1, 62, 6, 0, C.wall));
boxes.push(b(30.5, 0, 1, 62, 6, 0, C.wall));

// Central platform with stairs north & south
boxes.push(b(0, 0, 8, 8, 2, 0, C.plat));
for (let i = 0; i < 3; i++) {
  const h = 1.5 - i * 0.5;
  boxes.push(b(0, -4.5 - i, 3, 1, h, 0, C.step));
  boxes.push(b(0, 4.5 + i, 3, 1, h, 0, C.step));
}

// Cover walls
boxes.push(b(-12, -10, 1, 8, 3, 0, C.cover));
boxes.push(b(12, 10, 1, 8, 3, 0, C.cover));
boxes.push(b(-12, 10, 8, 1, 3, 0, C.cover));
boxes.push(b(12, -10, 8, 1, 3, 0, C.cover));

// Crates
boxes.push(b(-20, -20, 2, 2, 2));
boxes.push(b(-18, -20, 2, 2, 1));
boxes.push(b(20, 20, 2, 2, 2));
boxes.push(b(18, 20, 2, 2, 1));
boxes.push(b(-20, 20, 2, 2, 2));
boxes.push(b(20, -20, 2, 2, 2));
boxes.push(b(-6, 15, 1.5, 1.5, 1.5));
boxes.push(b(6, -15, 1.5, 1.5, 1.5));
boxes.push(b(20, 0, 3, 3, 1.2, 0, C.cover));
boxes.push(b(-20, 0, 3, 3, 1.2, 0, C.cover));

// Corner towers with stairs
boxes.push(b(-25, -25, 6, 6, 3, 0, C.tower));
boxes.push(b(25, 25, 6, 6, 3, 0, C.tower));
for (let i = 0; i < 5; i++) {
  const h = 2.5 - i * 0.5;
  boxes.push(b(-21.5 + i, -25, 1, 2, h, 0, C.step));
  boxes.push(b(21.5 - i, 25, 1, 2, h, 0, C.step));
}

export const MAP = {
  size: 60,
  // Ground is a box too, so collision code needs no special case
  ground: b(0, 0, 64, 64, 1, -1, 0x2b2f36),
  boxes,
  spawns: [
    [-26, -15], [26, 15], [-15, 26], [15, -26],
    [0, -20], [0, 20], [-20, 5], [20, -5],
  ],
};

export const PLAYER = {
  radius: 0.35,   // collision half-width
  height: 1.8,
  eye: 1.6,
  maxHp: 100,
};

export const WEAPON = {
  bodyDmg: 25,
  headDmg: 75,
  fireMs: 100,
  mag: 30,
  reloadMs: 1800,
  range: 200,
};

// Hitboxes relative to feet position
export const HITBOX = {
  bodyHalf: 0.4, bodyTop: 1.45,
  headY: 1.65, headR: 0.25,
};
