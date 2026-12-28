// Bakes the bounced light of each map into a small 3D grid: `npm run bake`.
//
// The sun and the sky are fixed, and the maps are made of boxes, so the light that reaches every
// spot after bouncing off the ground and the walls can be worked out once, ahead of time. For each
// half-metre cell this script looks in many directions: open sky adds sky light, a surface adds the
// sunlight and skylight that surface throws back. The result says, for faces turned each of the six
// ways, how much ambient light they get compared with open ground: about 1 in the open, above 1
// beside a sunlit wall, far below 1 deep inside a building. The game multiplies its ambient light by it
// (public/look.js), which gives dim interiors lit through doors and windows, and soft shade in
// corners and under roofs.
//
// Output: public/light/<map>-<hash>.png (the grid, slice by slice) and public/light/index.js
// (where the grid sits in the world). The hash is taken from the map's boxes: if the map changes
// and this script was not run again, the game notices and simply leaves the baked light out.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { MAPS } from '../public/map.js';
import { boxesHash, sunDirection } from '../public/light/sun.js';
import { villaLamps } from '../public/light/lamps.js';

const VOXEL = 0.5;        // size of one cell of the result, metres
const FINE = 0.25;        // size of one cell of the solid/empty grid the rays walk through
const TOP = 10;           // the grid ends this high above the ground; above it the sky is open
const RAYS = 192;         // directions looked at from every cell
const BOUNCES = 3;        // passes; each adds one more bounce of light
const LAMP = 3.2;         // a room lamp: its light one metre away, in the units of open ground
const LAMP_REACH = 9;     // metres a lamp's light carries
const LAMP_DROP = 0.45;   // the light starts this far under the ceiling
const FILL_LAMPS = 0.3;   // the even indoor light where a baked lamp shines (instead of FILL)
const WARM_GAIN = 1.5;    // how soon a cell counts as lit by lamps
const FILL = 0.85;         // lamp light indoors, compared with skylight on open ground (see `fill` below)
const REACH = 3;          // metres: surfaces nearer than this shade the lamp light (corners, under tables)
const SUN = 2.6;          // sunlight on a surface facing the sun, compared with skylight on open ground
const V_MAX = 3;   // brightest value the file can hold (stored as a square root)

const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const hexLin = (h) => [lin(((h >> 16) & 255) / 255), lin(((h >> 8) & 255) / 255), lin((h & 255) / 255)];
// how much light each kind of surface throws back (the photo textures, averaged by eye)
const KIND_ALBEDO = {
  grass: [0.11, 0.17, 0.05], sand: [0.5, 0.4, 0.26], asphalt: [0.07, 0.07, 0.075], paving: [0.36, 0.33, 0.29],
  parquet: [0.3, 0.19, 0.1], tiles: [0.5, 0.5, 0.47], water: [0.05, 0.12, 0.15],
};
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const albedoOf = (color, kind) => (KIND_ALBEDO[kind] ? lum(KIND_ALBEDO[kind]) : Math.min(0.75, Math.max(0.04, lum(hexLin(color)) * 0.7 + 0.12)));

// ---------- the scene as numbers ----------
function setup(mapId) {
  const map = MAPS[mapId];
  const boxes = map.boxes.filter((b) => !(b.tree && b.tree !== 'trunk') && !b.sky); // crowns let light through
  const lo = [map.bounds.minX - 2, Math.min(...boxes.map((b) => b.minY)) - 0.5, map.bounds.minZ - 2];
  for (const b of boxes) { lo[0] = Math.min(lo[0], b.minX - 1); lo[2] = Math.min(lo[2], b.minZ - 1); }
  const hi = [map.bounds.maxX + 2, map.lightTop ?? TOP, map.bounds.maxZ + 2];
  for (const b of boxes) { hi[0] = Math.max(hi[0], b.maxX + 1); hi[2] = Math.max(hi[2], b.maxZ + 1); }
  lo[1] = Math.floor(lo[1] / VOXEL) * VOXEL;
  const n = [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a]) / VOXEL));
  const fn = n.map((v) => v * 2);
  return { map, boxes, lo, n, fn };
}

// Fine grid: which box fills each quarter-metre cell (0 = air), and the distance to the nearest
// filled cell, so rays can jump across empty space
function voxelise({ map, boxes, lo, fn }) {
  const [fx, fy, fz] = fn, solid = new Uint16Array(fx * fy * fz);
  const cell = (v, a) => (v - lo[a]) / FINE;
  boxes.forEach((b, i) => {
    const r = [[b.minX, b.maxX], [b.minY, b.maxY], [b.minZ, b.maxZ]].map(([p, q], a) => {
      let s = Math.ceil(cell(p, a) - 0.5 + 1e-6), e = Math.floor(cell(q, a) - 0.5 - 1e-6);
      if (e < s) s = e = Math.floor(cell((p + q) / 2, a)); // thinner than a cell: still one cell thick
      return [Math.max(0, s), Math.min(fn[a] - 1, e)];
    });
    for (let z = r[2][0]; z <= r[2][1]; z++) for (let y = r[1][0]; y <= r[1][1]; y++) {
      const row = (z * fy + y) * fx;
      for (let x = r[0][0]; x <= r[0][1]; x++) solid[row + x] = i + 1;
    }
  });
  // distance in cells to the nearest filled cell (largest of the three axis distances), two sweeps
  const dist = new Uint8Array(solid.length).fill(255);
  for (let i = 0; i < solid.length; i++) if (solid[i]) dist[i] = 0;
  const sweep = (dir) => {
    const [x0, x1] = dir > 0 ? [0, fx] : [fx - 1, -1], [y0, y1] = dir > 0 ? [0, fy] : [fy - 1, -1], [z0, z1] = dir > 0 ? [0, fz] : [fz - 1, -1];
    for (let z = z0; z !== z1; z += dir) for (let y = y0; y !== y1; y += dir) for (let x = x0; x !== x1; x += dir) {
      const i = (z * fy + y) * fx + x;
      let d = dist[i];
      if (!d) continue;
      for (let k = 0; k < 13; k++) {
        const dx = k < 9 ? (k % 3) - 1 : k < 12 ? k - 10 : -1, dy = k < 9 ? ((k / 3) | 0) - 1 : k < 12 ? -1 : 0, dz = k < 9 ? -1 : 0;
        const X = x + dx * dir, Y = y + dy * dir, Z = z + dz * dir;
        if (X < 0 || Y < 0 || Z < 0 || X >= fx || Y >= fy || Z >= fz) continue;
        const v = dist[(Z * fy + Y) * fx + X] + 1;
        if (v < d) d = v;
      }
      dist[i] = d;
    }
  };
  sweep(1); sweep(-1);
  // colour thrown back by each box, and by the painted patches on the ground (lawns, roads, floors)
  const albedo = new Float32Array(boxes.length + 1);
  boxes.forEach((b, i) => { albedo[i + 1] = albedoOf(b.color, b.ground ? map.groundKind : b.kind); });
  const deco = map.deco.map((d) => ({ ...d, y: d.y ?? 0.005, a: albedoOf(d.color, d.water ? 'water' : d.kind || (d.color === 0x4a7a3a ? 'grass' : null)) }));
  return { solid, dist, albedo, deco };
}

// ---------- one slab of the grid, in a worker ----------
function directions(count) {
  const out = new Float32Array(count * 3), g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count, r = Math.sqrt(1 - y * y), a = i * g;
    out[i * 3] = Math.cos(a) * r; out[i * 3 + 1] = y; out[i * 3 + 2] = Math.sin(a) * r;
  }
  return out;
}

function work({ lo, n, fn, solid, dist, albedo, deco, prev, z0, z1, far, sun, lamps }) {
  const [fx, fy, fz] = fn, [nx, ny] = n;
  const dirs = directions(RAYS), dirsFar = directions(32);
  const cells = (z1 - z0) * ny * nx, out = new Float32Array(cells * 13).fill(-1); // 12 values a cell, then the lamps' share of each cell
  const hit = { box: 0, x: 0, y: 0, z: 0, axis: 0, t: 0 };
  // Walk from (ox,oy,oz), in fine-cell units, along d. Returns 0 = left the grid, 1 = hit (see `hit`)
  function trace(ox, oy, oz, dx, dy, dz) {
    let t = 0, px = ox, py = oy, pz = oz, lx = ox, ly = oy, lz = oz;
    for (let s = 0; s < 4000; s++) {
      const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
      if (cx < 0 || cy < 0 || cz < 0 || cx >= fx || cy >= fy || cz >= fz) return 0;
      const i = (cz * fy + cy) * fx + cx, d = dist[i];
      if (d === 0) {
        // which face was entered: the axis whose cell changed on the last step (the steepest, if several)
        let ax = Math.floor(lx) !== cx ? Math.abs(dx) : -1, ay = Math.floor(ly) !== cy ? Math.abs(dy) : -1, az = Math.floor(lz) !== cz ? Math.abs(dz) : -1;
        if (ax < 0 && ay < 0 && az < 0) { ax = Math.abs(dx); ay = Math.abs(dy); az = Math.abs(dz); }
        hit.axis = ay >= ax && ay >= az ? 1 : ax >= az ? 0 : 2;
        hit.box = solid[i]; hit.x = lx; hit.y = ly; hit.z = lz; hit.t = t;
        return 1;
      }
      const step = d > 2 ? d - 1.5 : 0.45;
      lx = px; ly = py; lz = pz;
      t += step; px = ox + dx * t; py = oy + dy * t; pz = oz + dz * t;
    }
    return 0;
  }
  const acc = new Float64Array(12);
  for (let vz = z0; vz < z1; vz++) for (let vy = 0; vy < ny; vy++) for (let vx = 0; vx < nx; vx++) {
    // start from the middle of the empty part of this cell; a cell that is all solid has no value
    let sx = 0, sy = 0, sz = 0, free = 0, open = 255;
    for (let k = 0; k < 8; k++) {
      const X = vx * 2 + (k & 1), Y = vy * 2 + ((k >> 1) & 1), Z = vz * 2 + (k >> 2), d = dist[(Z * fy + Y) * fx + X];
      if (d) { sx += X + 0.5; sy += Y + 0.5; sz += Z + 0.5; free++; if (d < open) open = d; }
    }
    if (!free) continue;
    let ox = sx / free, oy = sy / free, oz = sz / free;
    if (!dist[(Math.floor(oz) * fy + Math.floor(oy)) * fx + Math.floor(ox)]) { // the middle fell into a wall: take any empty corner
      for (let k = 0; k < 8; k++) { const X = vx * 2 + (k & 1), Y = vy * 2 + ((k >> 1) & 1), Z = vz * 2 + (k >> 2); if (dist[(Z * fy + Y) * fx + X]) { ox = X + 0.5; oy = Y + 0.5; oz = Z + 0.5; break; } }
    }
    const set = open > 28 ? dirsFar : dirs, count = set.length / 3; // far from everything: fewer rays are enough
    acc.fill(0);
    for (let r = 0; r < count; r++) {
      const dx = set[r * 3], dy = set[r * 3 + 1], dz = set[r * 3 + 2];
      let L, near = 1; // near: 1 = nothing close in this direction
      if (!trace(ox, oy, oz, dx, dy, dz)) L = dy > -0.02 ? 1 : far;
      else {
        near = Math.min(1, (hit.t * FINE) / REACH);
        const axis = hit.axis, sign = (axis === 0 ? dx : axis === 1 ? dy : dz) > 0 ? -1 : 1; // the face looks back at us
        const hx = hit.x, hy = hit.y, hz = hit.z;
        let a = albedo[hit.box];
        if (axis === 1 && sign > 0) { // a floor: maybe a lawn, a road or a parquet lies on it
          const wx = lo[0] + hx * FINE, wy = lo[1] + hy * FINE, wz = lo[2] + hz * FINE;
          for (const d of deco) if (wx > d.minX && wx < d.maxX && wz > d.minZ && wz < d.maxZ && Math.abs(wy - d.y) < 0.4) a = d.a;
        }
        // sunlight on that face, unless something stands between it and the sun
        const facing = sun[axis] * sign;
        let light = 0;
        if (facing > 0) {
          const px = hx + (axis === 0 ? sign * 0.3 : 0), py = hy + (axis === 1 ? sign * 0.3 : 0), pz = hz + (axis === 2 ? sign * 0.3 : 0);
          if (!trace(px, py, pz, sun[0], sun[1], sun[2])) light = SUN * facing;
        }
        // skylight and earlier bounces falling on that face: the previous pass, read just off the wall
        if (prev) {
          const qx = Math.min(nx - 1, Math.max(0, Math.floor(hx + (axis === 0 ? sign : 0)) >> 1)), qy = Math.min(ny - 1, Math.max(0, Math.floor(hy + (axis === 1 ? sign : 0)) >> 1)), qz = Math.min(n[2] - 1, Math.max(0, Math.floor(hz + (axis === 2 ? sign : 0)) >> 1));
          const v = prev[((qz * ny + qy) * nx + qx) * 12 + axis + (sign > 0 ? 0 : 3)];
          light += v < 0 ? 0.2 : v;
        }
        L = a * light;
      }
      // light arriving from this direction falls on faces turned towards it
      if (dx > 0) { acc[0] += L * dx; acc[6] += near * dx; } else { acc[3] -= L * dx; acc[9] -= near * dx; }
      if (dy > 0) { acc[1] += L * dy; acc[7] += near * dy; } else { acc[4] -= L * dy; acc[10] -= near * dy; }
      if (dz > 0) { acc[2] += L * dz; acc[8] += near * dz; } else { acc[5] -= L * dz; acc[11] -= near * dz; }
    }
    const o = (((vz - z0) * ny + vy) * nx + vx) * 12, k = 4 / count;
    for (let c = 0; c < 12; c++) out[o + c] = acc[c] * k;
    // the room lamps: each one this cell can see lights the faces turned towards it
    let lit = 0;
    for (let l = 0; l < lamps.length; l += 3) {
      const dx = lamps[l] - ox, dy = lamps[l + 1] - oy, dz = lamps[l + 2] - oz, d = Math.hypot(dx, dy, dz), m = d * FINE;
      if (m > LAMP_REACH) continue;
      if (d > 1.5 && trace(ox, oy, oz, dx / d, dy / d, dz / d) && hit.t < d - 1) continue; // a wall stands between
      const e = LAMP / (m * m + 0.8) * (1 - m / LAMP_REACH), ux = d ? dx / d : 0, uy = d ? dy / d : -1, uz = d ? dz / d : 0;
      out[o + (ux > 0 ? 0 : 3)] += e * Math.abs(ux); out[o + (uy > 0 ? 1 : 4)] += e * Math.abs(uy); out[o + (uz > 0 ? 2 : 5)] += e * Math.abs(uz);
      lit += e * (Math.abs(ux) + Math.abs(uy) + Math.abs(uz)) / 6;
    }
    out[cells * 12 + o / 12] = lit;
  }
  return out;
}

if (!isMainThread) {
  parentPort.postMessage(work(workerData));
} else {
  // ---------- PNG, without dependencies ----------
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
  function png(w, h, rgb) {
    const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
    const n = w * 3, raw = Buffer.alloc((n + 1) * h), tries = [0, 1, 2, 3, 4].map(() => Buffer.alloc(n));
    // Each row is stored as differences from its neighbours, in whichever of PNG's five ways
    // leaves the smallest numbers: the file packs to less than half of plain "row above".
    const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
    for (let y = 0; y < h; y++) {
      const r = y * n, sums = [0, 0, 0, 0, 0];
      for (let x = 0; x < n; x++) {
        const v = rgb[r + x], a = x >= 3 ? rgb[r + x - 3] : 0, b = y ? rgb[r - n + x] : 0, c = x >= 3 && y ? rgb[r - n + x - 3] : 0;
        const d = [v, v - a, v - b, v - ((a + b) >> 1), v - paeth(a, b, c)];
        for (let f = 0; f < 5; f++) { const q = d[f] & 255; tries[f][x] = q; sums[f] += q < 128 ? q : 256 - q; }
      }
      const f = sums.indexOf(Math.min(...sums)), o = y * (n + 1);
      raw[o] = f; tries[f].copy(raw, o + 1);
    }
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  }

  const share = (arr) => { const s = new arr.constructor(new SharedArrayBuffer(arr.byteLength)); s.set(arr); return s; };
  const outDir = path.join('public', 'light');
  const only = process.argv[2];
  const meta = fs.existsSync(path.join(outDir, 'meta.json')) ? JSON.parse(fs.readFileSync(path.join(outDir, 'meta.json'), 'utf8')) : {};
  for (const id of Object.keys(MAPS)) {
    if (only && only !== id) continue;
    const t0 = Date.now(), S = setup(id), G = voxelise(S);
    const [nx, ny, nz] = S.n, total = nx * ny * nz;
    const sun = sunDirection(S.map.theme === 'desert', S.map.sunHeight);
    // open, flat ground: sky above (1), sunlit ground below, half of each to the sides
    const far = albedoOf(0, S.map.groundKind) * (SUN * sun[1] + 1);
    const open = [(1 + far) / 2, 1, (1 + far) / 2, (1 + far) / 2, far, (1 + far) / 2];
    const lampsAt = villaLamps(S.map), lamps = new Float32Array(lampsAt.flatMap(([x, y, z]) => [(x - S.lo[0]) / FINE, (y - LAMP_DROP - S.lo[1]) / FINE, (z - S.lo[2]) / FINE]));
    const shared = { sun, far, lamps, lo: S.lo, n: S.n, fn: S.fn, solid: share(G.solid), dist: share(G.dist), albedo: share(G.albedo), deco: G.deco };
    const threads = Math.max(1, Math.min(8, os.cpus().length));
    let prev = null;
    const lampLit = new Float32Array(total); // light straight from the lamps, cell by cell
    for (let pass = 0; pass < BOUNCES; pass++) {
      const next = new Float32Array(new SharedArrayBuffer(total * 12 * 4));
      const slabs = []; // many thin slabs, so every thread gets a fair mix of busy and empty space
      for (let z = 0; z < nz; z += 4) slabs.push([z, Math.min(nz, z + 4)]);
      let at = 0;
      await Promise.all(Array.from({ length: threads }, () => new Promise((done, fail) => {
        const run = () => {
          const s = slabs[at++];
          if (!s) return done();
          const w = new Worker(new URL(import.meta.url), { workerData: { ...shared, prev, z0: s[0], z1: s[1] } });
          w.once('message', (part) => { const m = (s[1] - s[0]) * ny * nx; next.set(part.subarray(0, m * 12), s[0] * ny * nx * 12); lampLit.set(part.subarray(m * 12), s[0] * ny * nx); run(); });
          w.once('error', fail);
        };
        run();
      })));
      prev = next;
      console.log(`${id}: pass ${pass + 1}/${BOUNCES} done, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    }
    // Rooms have lamps: where little daylight arrives, add an even lamp light, shaded by whatever
    // is close by. So interiors stay readable for play, and still darker than outdoors.
    // The seventh value of a cell is how much of its light is lamp light (0..1): the game tints that part warm.
    const N = 7, val = new Float32Array(total * N).fill(-1);
    for (let v = 0; v < total; v++) {
      if (prev[v * 12] < 0) continue;
      let day = 0, all = 0, soft = 0;
      for (let c = 0; c < 6; c++) { val[v * N + c] = prev[v * 12 + c] / open[c]; day += val[v * N + c] / 6; }
      const t = Math.min(1, Math.max(0, (day - 0.15) / 0.55)), fill = (FILL - (FILL - FILL_LAMPS) * Math.min(1, lampLit[v] / 0.2)) * (1 - t * t * (3 - 2 * t)); // less of it where a real lamp shines
      for (let c = 0; c < 6; c++) { val[v * N + c] += fill * prev[v * 12 + 6 + c]; soft += fill * prev[v * 12 + 6 + c] / 6; all += val[v * N + c] / 6; }
      val[v * N + 6] = lamps.length ? Math.min(1, WARM_GAIN * (lampLit[v] + soft) / Math.max(1e-4, all)) : 0;
    }
    // cells inside walls take the average of their lit neighbours, so the edges blend smoothly
    for (let round = 0; round < 3; round++) {
      const src = val.slice();
      for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        const o = ((z * ny + y) * nx + x) * N;
        if (src[o] >= 0) continue;
        const sum = [0, 0, 0, 0, 0, 0, 0]; let c = 0;
        for (let k = 0; k < 27; k++) {
          const X = x + (k % 3) - 1, Y = y + (((k / 3) | 0) % 3) - 1, Z = z + ((k / 9) | 0) - 1;
          if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
          const q = ((Z * ny + Y) * nx + X) * N;
          if (src[q] >= 0) { for (let j = 0; j < N; j++) sum[j] += src[q + j]; c++; }
        }
        if (c) for (let j = 0; j < N; j++) val[o + j] = sum[j] / c;
      }
    }
    // Two pictures stacked in one file, each holding the slices side by side: light on faces
    // turned to +x, +y, +z (as red, green, blue), and below it the same for -x, -y, -z. A map with
    // lamps has a third picture under them, in grey: the lamps' share of the light
    const cols = Math.max(1, Math.round(Math.sqrt((nz * ny) / nx / 2))), rows = Math.ceil(ny / cols);
    const W = nx * cols, H1 = nz * rows, pics = lamps.length ? 3 : 2, img = Buffer.alloc(W * H1 * pics * 3);
    for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
      const o = ((z * ny + y) * nx + x) * N, p = ((((y / cols) | 0) * nz + z) * W + (y % cols) * nx + x) * 3;
      for (let c = 0; c < 6; c++) img[p + (c < 3 ? c : W * H1 * 3 + c - 3)] = Math.round(255 * Math.sqrt(Math.min(1, Math.max(0, val[o + c]) / V_MAX)));
      if (pics === 3) img.fill(Math.round(255 * Math.min(1, Math.max(0, val[o + 6]))), W * H1 * 6 + p, W * H1 * 6 + p + 3);
    }
    const hash = boxesHash(S.map.boxes);
    fs.mkdirSync(outDir, { recursive: true });
    for (const f of fs.readdirSync(outDir)) if (f.startsWith(`${id}-`) && f.endsWith('.png')) fs.rmSync(path.join(outDir, f));
    const file = `${id}-${hash}${pics === 3 ? `-${boxesHash(lampsAt.map(([x, y, z]) => ({ minX: x, maxX: LAMP, minY: y, maxY: FILL_LAMPS, minZ: z, maxZ: WARM_GAIN }))).slice(0, 4)}` : ''}.png`, data = png(W, H1 * pics, img);
    fs.writeFileSync(path.join(outDir, file), data);
    meta[id] = { file, hash, min: S.lo.map((v) => +v.toFixed(3)), size: S.n, voxel: VOXEL, cols, max: V_MAX, ...(pics === 3 ? { warm: true } : {}) };
    console.log(`${id}: ${nx}x${ny}x${nz} cells, ${(data.length / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 1) + '\n');
  fs.writeFileSync(path.join(outDir, 'index.js'), `// Written by scripts/bake-light.js (npm run bake). Do not edit by hand.\nexport const LIGHT = ${JSON.stringify(meta, null, 1)};\n`);
}
