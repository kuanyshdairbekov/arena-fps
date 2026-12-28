// Where the ceiling lamps of the Villa hang. Shared by the game, which draws them (public/ceilings.js),
// and by the light bake, which lets them really light the rooms (scripts/bake-light.js).
const over = (b, x0, x1, y0, y1, z0, z1) => b.minX < x1 && b.maxX > x0 && b.minY < y1 && b.maxY > y0 && b.minZ < z1 && b.maxZ > z0;

// Ceiling sheets: [x0, x1, z0, z1, height, lamps?]. The upper floor is one sheet over all its rooms,
// so its lamps are set out room by room below.
export const VILLA_CEILINGS = [
  [-13.8, -5.15, -14.85, -6.2, 3.485], [-13.8, -5.15, -25.8, -15.15, 3.485], // living room, dining room
  [5.15, 13.8, -12.85, -6.2, 3.485], [5.15, 8.35, -15.85, -13.15, 3.485], [8.65, 13.8, -15.85, -13.15, 3.485], // study, WC, pantry
  [5.15, 13.8, -25.8, -16.15, 3.485], [-4.85, 4.85, -25.8, -20, 3.485], [-4.85, 4.85, -12.5, -6.2, 3.485], // kitchen, hall
  [-13.8, 13.8, -25.8, -6.2, 6.785, false], // the whole upper floor
  [22.2, 33.8, -45.8, -38.2, 3.36], // guest house
];
const UPPER = 6.785;
const VILLA_UPPER_ROOMS = [
  [-13.8, -7.35, -15.85, -6.2], [-13.8, -7.35, -25.8, -16.15], // library, children's room
  [7.35, 13.8, -12.85, -6.2], [7.35, 13.8, -16.45, -13.15], [7.35, 13.8, -25.8, -16.75], // master bedroom, bathroom, guest bedroom
  [-7.05, 7.05, -12.3, -6.2], [-7.05, 7.05, -25.8, -20.2], [-7.05, -5.05, -19.6, -12.9], [5.05, 7.05, -19.6, -12.9], // the gallery round the stairs
];

// how many beams cross a ceiling sheet, and along which side they are counted
export function beamsOf([x0, x1, z0, z1]) {
  const w = x1 - x0, d = z1 - z0, alongX = w >= d, len = alongX ? w : d;
  return { alongX, len, n: Math.max(2, Math.round(len / 2.3)), across: alongX ? d : w };
}

// every lamp as [x, y, z], y being the ceiling it hangs from
export function villaLamps(map) {
  if (map.id !== 'villa') return [];
  const solid = map.boxes.filter((b) => !b.ground && !b.tree), out = [];
  const free = (x, y, z) => !solid.some((o) => over(o, x - 0.5, x + 0.5, y - 1.2, y - 0.03, z - 0.5, z + 0.5)); // not in a wall or the chandelier
  for (const room of VILLA_CEILINGS) {
    if (room[5] === false) continue;
    const [x0, , z0, , y] = room, { alongX, len, n, across } = beamsOf(room), m = Math.max(1, Math.round(across / 6));
    for (let i = 1; i < n; i += 2) for (let j = 0; j < m; j++) { // between the beams
      const a = (alongX ? x0 : z0) + i * len / n, c = (alongX ? z0 : x0) + (j + 0.5) * across / m, x = alongX ? a : c, z = alongX ? c : a;
      if (free(x, y, z)) out.push([x, y, z]);
    }
  }
  // upstairs the beams run across the whole floor: each room's lamps move to the nearest gap between them
  const sheet = VILLA_CEILINGS.find((r) => r[5] === false), B = beamsOf(sheet), step = B.len / B.n;
  for (const [x0, x1, z0, z1] of VILLA_UPPER_ROOMS) {
    const nx = Math.max(1, Math.round((x1 - x0) / 5)), nz = Math.max(1, Math.round((z1 - z0) / 5));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      let x = x0 + (i + 0.5) * (x1 - x0) / nx, z = z0 + (j + 0.5) * (z1 - z0) / nz;
      if (B.alongX) x = sheet[0] + Math.round((x - sheet[0]) / step) * step; else z = sheet[2] + Math.round((z - sheet[2]) / step) * step;
      if (x > x0 + 0.4 && x < x1 - 0.4 && z > z0 + 0.4 && z < z1 - 0.4 && free(x, UPPER, z)) out.push([x, UPPER, z]);
    }
  }
  return out;
}
