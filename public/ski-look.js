// Everything the "Avalanche" map shows that the other maps do not have: the snow as one smooth
// surface (the map file only has boxes), the hills and the forest outside, gable roofs under snow,
// log fences, pines, lanterns and lit windows, the cable car with its moving cabins, falling snow
// and the snowstorm. Nothing here is solid: what stops players is in map-ski.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { stormAt } from './map.js';
import { MODEL_SIZE } from './map-models.js';

const S = 0.5;            // the snow surface has a point every half metre
const MARGIN = 4;         // and reaches this far past the edge of the map, where the coarse hills take over
let seed = 4711;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// ---------- the ground: heights from the map's snow boxes ----------
function groundOf(MAP) {
  const B = MAP.bounds, x0 = B.minX - MARGIN, z0 = B.minZ - MARGIN;
  const nx = Math.round((B.maxX - B.minX + 2 * MARGIN) / S), nz = Math.round((B.maxZ - B.minZ + 2 * MARGIN) / S);
  const inside = (x, z) => x > B.minX && x < B.maxX && z > B.minZ && z < B.maxZ;
  const cell = new Float32Array(nx * nz);
  for (const b of MAP.boxes) {
    if (!b.snow) continue;
    for (let j = Math.max(0, Math.floor((b.minZ - z0) / S)); j < Math.min(nz, Math.ceil((b.maxZ - z0) / S)); j++) {
      for (let i = Math.max(0, Math.floor((b.minX - x0) / S)); i < Math.min(nx, Math.ceil((b.maxX - x0) / S)); i++) {
        const x = x0 + (i + 0.5) * S, z = z0 + (j + 0.5) * S;
        if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && inside(x, z)) cell[j * nx + i] = Math.max(cell[j * nx + i], b.maxY);
      }
    }
  }
  const at = (x, z) => cell[Math.min(nz - 1, Math.max(0, Math.floor((z - z0) / S))) * nx + Math.min(nx - 1, Math.max(0, Math.floor((x - x0) / S)))];
  // rolling hills, the same wherever they are asked for
  const hills = (x, z) => Math.sin(x * 0.031 + 1.3) * Math.cos(z * 0.027 - 0.4) * 9 + Math.sin(x * 0.011 - z * 0.017) * 16 + Math.sin(x * 0.09 + z * 0.07) * 1.5;
  // height of the snow anywhere: inside the map what the boxes say; outside, a bank that rises into the mountains
  const height = (x, z) => {
    if (inside(x, z)) return at(x, z);
    const cx = Math.min(B.maxX - 0.25, Math.max(B.minX + 0.25, x)), cz = Math.min(B.maxZ - 0.25, Math.max(B.minZ + 0.25, z));
    const d = Math.hypot(x - cx, z - cz), far = Math.max(0, d - 6);
    return at(cx, cz) + Math.min(d, 6) * 0.45 + far * 0.28 + far * far * 0.0022 + hills(x, z) * Math.min(1, far / 50);
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = x0 + (i + 0.5) * S, z = z0 + (j + 0.5) * S; if (!inside(x, z)) cell[j * nx + i] = NaN; }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (Number.isNaN(cell[j * nx + i])) { const x = x0 + (i + 0.5) * S, z = z0 + (j + 0.5) * S; cell[j * nx + i] = -1e6 + height(x, z); }
  for (let k = 0; k < cell.length; k++) if (cell[k] < -1e5) cell[k] += 1e6;
  return { x0, z0, nx, nz, cell, height, inside };
}

const SNOW = [1, 1, 1], ROCK = [0.34, 0.36, 0.4];
function paint(geo) { // steep faces are bare rock, the rest is snow
  geo.computeVertexNormals();
  const n = geo.attributes.normal, col = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const k = Math.min(1, Math.max(0, (n.getY(i) - 0.42) / 0.3));
    for (let c = 0; c < 3; c++) col[i * 3 + c] = ROCK[c] + (SNOW[c] - ROCK[c]) * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

function terrain(scene, MAP, G, snowMat, tile, low, stoneMat) {
  const { x0, z0, nx, nz, cell } = G;
  // floors of buildings are drawn by the game; the snow leaves them out
  const floors = MAP.deco.filter((d) => d.kind && d.kind !== 'snow');
  const hole = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * S, z = z0 + (j + 0.5) * S, h = cell[j * nx + i];
    if (floors.some((d) => x > d.minX && x < d.maxX && z > d.minZ && z < d.maxZ && Math.abs((d.y ?? 0) - h) < 0.1)) hole[j * nx + i] = 1;
  }
  // a corner takes the height of the cells round it, but not across a drop: cliffs stay cliffs
  const vx = nx + 1, vz = nz + 1, h = new Float32Array(vx * vz), edge = new Uint8Array(vx * vz);
  for (let j = 0; j < vz; j++) for (let i = 0; i < vx; i++) {
    let top = -Infinity; const round = [];
    for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
      const ci = i + di, cj = j + dj;
      if (ci < 0 || cj < 0 || ci >= nx || cj >= nz) continue;
      round.push(cell[cj * nx + ci]); top = Math.max(top, cell[cj * nx + ci]);
      if (hole[cj * nx + ci]) edge[j * vx + i] = 1;
    }
    const near = round.filter((v) => top - v < 1.5);
    h[j * vx + i] = edge[j * vx + i] ? top : near.reduce((a, b) => a + b, 0) / near.length;
  }
  const soft = new Float32Array(h);
  for (let j = 1; j < vz - 1; j++) for (let i = 1; i < vx - 1; i++) {
    const k = j * vx + i; if (edge[k]) continue;
    let sum = h[k] * 2, n = 2;
    for (const q of [k - 1, k + 1, k - vx, k + vx]) if (Math.abs(h[q] - h[k]) < 0.7) { sum += h[q]; n++; }
    soft[k] = sum / n + (rnd() - 0.5) * 0.05;
  }
  const pos = new Float32Array(vx * vz * 3), uv = new Float32Array(vx * vz * 2), idx = [];
  for (let j = 0; j < vz; j++) for (let i = 0; i < vx; i++) {
    const k = j * vx + i, x = x0 + i * S, z = z0 + j * S;
    pos[k * 3] = x; pos[k * 3 + 1] = soft[k]; pos[k * 3 + 2] = z; uv[k * 2] = x / tile; uv[k * 2 + 1] = z / tile;
  }
  const walls = [];   // the steep strip under a drop is a stone retaining wall, not snow
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (hole[j * nx + i]) continue;
    const a = j * vx + i, b = a + 1, c = a + vx, d = c + 1;
    const ys = [soft[a], soft[b], soft[c], soft[d]];
    const x = x0 + (i + 0.5) * S, z = z0 + (j + 0.5) * S;
    if (Math.max(...ys) - Math.min(...ys) > 1.4 && x > MAP.bounds.minX && x < MAP.bounds.maxX && z > MAP.bounds.minZ && z < MAP.bounds.maxZ) {
      const P = (k) => new THREE.Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
      walls.push([P(a), P(c), P(d)], [P(a), P(d), P(b)]);
      continue;
    }
    idx.push(a, c, b, b, c, d);
  }
  if (walls.length && stoneMat) {
    const wp = [], wu = [];
    for (const f of walls) for (const q of f) { wp.push(q.x, q.y, q.z); wu.push((q.x + q.z) / 2.4, q.y / 2.4); }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.setAttribute('uv', new THREE.Float32BufferAttribute(wu, 2));
    wg.computeVertexNormals();
    const wm = new THREE.Mesh(wg, stoneMat); wm.receiveShadow = true; scene.add(wm);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
  paint(geo);
  const mesh = new THREE.Mesh(geo, snowMat); mesh.receiveShadow = true; mesh.castShadow = !low; scene.add(mesh);

  // the hills outside: a coarse sheet with the map cut out of its middle
  const C = 6, R = low ? 150 : 210, m = Math.ceil(R / C) * 2, B = MAP.bounds;
  const p2 = [], u2 = [], i2 = [];
  for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) {
    const x = -R + i * C, z = -R + j * C;
    const under = x > B.minX - MARGIN + 0.3 && x < B.maxX + MARGIN - 0.3 && z > B.minZ - MARGIN + 0.3 && z < B.maxZ + MARGIN - 0.3;
    p2.push(x, G.height(x, z) - (under ? 1.2 : 0), z); u2.push(x / tile, z / tile);
  }
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const xa = -R + i * C, za = -R + j * C;
    if (xa >= B.minX - MARGIN + C && xa + C <= B.maxX + MARGIN - C && za >= B.minZ - MARGIN + C && za + C <= B.maxZ + MARGIN - C) continue; // under the map
    const a = j * (m + 1) + i, b = a + 1, c = a + m + 1, d = c + 1;
    i2.push(a, c, b, b, c, d);
  }
  const far = new THREE.BufferGeometry();
  far.setAttribute('position', new THREE.Float32BufferAttribute(p2, 3)); far.setAttribute('uv', new THREE.Float32BufferAttribute(u2, 2)); far.setIndex(i2);
  paint(far);
  const hillsMesh = new THREE.Mesh(far, snowMat); hillsMesh.receiveShadow = false; scene.add(hillsMesh);
}

// ---------- small builders ----------
const boxAt = (x0, x1, y0, y1, z0, z1) => { const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return g; };
// a round bar from a to b
function bar(a, b, r, seg = 6) {
  const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r, r, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const plain = (list) => mergeGeometries(list.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; }));
// flat faces from corner lists; uv from the world position so pictures keep their size
function faces(list, tile) {
  const pos = [], uv = [];
  for (const f of list) {
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3().subVectors(f[1], f[0]), new THREE.Vector3().subVectors(f[2], f[0]));
    const flat = Math.abs(n.y) > Math.abs(n.x) && Math.abs(n.y) > Math.abs(n.z), alongX = Math.abs(n.z) > Math.abs(n.x);
    for (let i = 1; i < f.length - 1; i++) for (const p of [f[0], f[i], f[i + 1]]) {
      pos.push(p.x, p.y, p.z);
      uv.push((flat || alongX ? p.x : p.z) / tile, (flat ? p.z : p.y) / tile);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
const white = (g) => { g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3)); return g; };

// ---------- roofs: two slopes under a thick layer of snow, log gables ----------
function roofs(scene, MAP, snowMat, logMat, low) {
  const top = [], ends = [], T = 0.24;
  for (const r of MAP.roofs || []) {
    const alongX = r.along === 'x', half = (alongX ? r.z1 - r.z0 : r.x1 - r.x0) / 2, rise = half * r.rise;
    // work in (u along the ridge, v across it), then turn into x and z
    const P = (u, v, y) => (alongX ? V(u, y, v) : V(v, y, u));
    const [u0, u1] = alongX ? [r.x0, r.x1] : [r.z0, r.z1], [v0, v1] = alongX ? [r.z0, r.z1] : [r.x0, r.x1], vc = (v0 + v1) / 2, y = r.y;
    const quad = (a, b, c, d) => (alongX ? [a, b, c, d] : [d, c, b, a]);
    top.push(quad(P(u0, v0, y + T), P(u0, vc, y + rise + T), P(u1, vc, y + rise + T), P(u1, v0, y + T)));
    top.push(quad(P(u1, v1, y + T), P(u1, vc, y + rise + T), P(u0, vc, y + rise + T), P(u0, v1, y + T)));
    top.push(quad(P(u0, v0, y), P(u0, v0, y + T), P(u1, v0, y + T), P(u1, v0, y)), quad(P(u1, v1, y), P(u1, v1, y + T), P(u0, v1, y + T), P(u0, v1, y)));   // the edge of the snow at the eaves
    ends.push(quad(P(u0, v1, y), P(u0, v1, y + T), P(u0, vc, y + rise + T), P(u0, v0, y + T), P(u0, v0, y)).slice());
    ends.push(quad(P(u1, v0, y), P(u1, v0, y + T), P(u1, vc, y + rise + T), P(u1, v1, y + T), P(u1, v1, y)).slice());
  }
  if (!top.length) return;
  // gables are five-sided: fix the winding lost by `quad` on z-ridged roofs
  const a = new THREE.Mesh(white(faces(top, 4)), snowMat); a.castShadow = !low; a.receiveShadow = true;
  const b = new THREE.Mesh(faces(ends, 4), logMat); b.castShadow = !low; b.receiveShadow = true;
  a.material = snowMat.clone(); a.material.side = THREE.DoubleSide; a.material.userData = snowMat.userData;
  b.material = logMat.clone(); b.material.side = THREE.DoubleSide; b.material.userData = logMat.userData;
  scene.add(a, b);
}

// ---------- fences, window frames, pylons: wood and steel ----------
function woodwork(scene, MAP, low) {
  const wood = [], steel = [];
  for (const f of MAP.fences || []) {
    const len = Math.hypot(f.x1 - f.x0, f.z1 - f.z0), n = Math.max(1, Math.round(len / 2));
    for (let i = 0; i <= n; i++) { const x = f.x0 + (f.x1 - f.x0) * i / n, z = f.z0 + (f.z1 - f.z0) * i / n; wood.push(bar(V(x, f.y, z), V(x, f.y + 1.12, z), 0.065)); }
    for (const y of [0.5, 0.98]) wood.push(bar(V(f.x0, f.y + y, f.z0), V(f.x1, f.y + y, f.z1), 0.05));
  }
  for (const w of MAP.windows || []) { // a frame with a cross in every window
    const t = 0.035, mid = (w.a + w.b) / 2, my = (w.lo + w.hi) / 2;
    const put = (a0, a1, y0, y1) => wood.push(w.axis === 'x' ? boxAt(a0, a1, y0, y1, w.at - 0.05, w.at + 0.05) : boxAt(w.at - 0.05, w.at + 0.05, y0, y1, a0, a1));
    put(w.a, w.b, w.lo, w.lo + 2 * t); put(w.a, w.b, w.hi - 2 * t, w.hi); put(w.a, w.a + 2 * t, w.lo, w.hi); put(w.b - 2 * t, w.b, w.lo, w.hi);
    put(mid - t, mid + t, w.lo, w.hi); put(w.a, w.b, my - t, my + t);
  }
  for (const l of MAP.lanterns || []) { wood.push(bar(V(l.x, l.y - 3.1, l.z), V(l.x, l.y + 0.25, l.z), 0.075)); wood.push(bar(V(l.x, l.y + 0.15, l.z), V(l.x + 0.55, l.y + 0.15, l.z), 0.04)); }
  for (const [x, z] of MAP.gates || []) { /* poles are drawn with the flags */ void x; void z; }
  // the cable car: heads of the pylons, the rope, the wheels
  const c = MAP.cable;
  if (c) {
    for (const b of MAP.boxes) {
      if (!b.pylon) continue;
      const z = (b.minZ + b.maxZ) / 2, y = b.maxY;
      steel.push(boxAt(c.x - c.half - 0.5, c.x + c.half + 0.5, y - 0.1, y + 0.18, z - 0.16, z + 0.16));
      for (const s of [-1, 1]) for (const dz of [-0.6, 0, 0.6]) { const g = new THREE.CylinderGeometry(0.16, 0.16, 0.1, 10); g.rotateZ(Math.PI / 2); g.translate(c.x + s * c.half, y - 0.02, z + dz); steel.push(g); }
      for (const s of [-1, 1]) steel.push(boxAt(c.x + s * c.half - 0.05, c.x + s * c.half + 0.05, y - 0.06, y + 0.04, z - 0.75, z + 0.75));
    }
    for (const s of [-1, 1]) for (let i = 0; i < c.pts.length - 1; i++) steel.push(bar(V(c.x + s * c.half, c.pts[i][1], c.pts[i][0]), V(c.x + s * c.half, c.pts[i + 1][1], c.pts[i + 1][0]), 0.035, 5));
    for (const [z, y] of [c.pts[0], c.pts.at(-1)]) {
      const w = new THREE.TorusGeometry(c.half, 0.09, 6, 28); w.rotateX(Math.PI / 2); w.translate(c.x, y, z); steel.push(w);
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 4; steel.push(bar(V(c.x - Math.cos(a) * c.half, y, z - Math.sin(a) * c.half), V(c.x + Math.cos(a) * c.half, y, z + Math.sin(a) * c.half), 0.04, 5)); }
      steel.push(bar(V(c.x, y - 0.7, z), V(c.x, y + 0.3, z), 0.2, 10));
    }
  }
  const add = (list, mat) => { if (!list.length) return; const m = new THREE.Mesh(plain(list), mat); m.castShadow = !low; m.receiveShadow = true; scene.add(m); };
  add(wood, new THREE.MeshStandardMaterial({ color: 0x4d3523, roughness: 0.9, userData: { look: 'world' } }));
  add(steel, new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.5, metalness: 0.7 }));
}

// ---------- pines: tiers of branches with snow on them ----------
function pineGeo(low) {
  const seg = low ? 6 : 8, pos = [], col = [];
  const GREEN = [0.05, 0.13, 0.09], DARK = [0.025, 0.06, 0.045], SNOWY = [0.86, 0.9, 0.96], BARK = [0.16, 0.11, 0.08];
  const tri = (a, b, c, ca, cb, cc) => { pos.push(...a, ...b, ...c); col.push(...ca, ...cb, ...cc); };
  for (let i = 0; i < 6; i++) { // the trunk
    const a0 = i / 6 * 6.283, a1 = (i + 1) / 6 * 6.283, r = 0.035;
    const p = (a, y, k) => [Math.cos(a) * r * k, y, Math.sin(a) * r * k];
    tri(p(a0, 0, 1), p(a0, 0.3, 0.7), p(a1, 0, 1), BARK, BARK, BARK); tri(p(a1, 0, 1), p(a0, 0.3, 0.7), p(a1, 0.3, 0.7), BARK, BARK, BARK);
  }
  // tiers of branches: a ragged skirt, snow lying on its upper part, dark underneath
  const tiers = low ? 5 : 7;
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1), y = 0.14 + k * 0.6, r = 0.3 * (1 - k * 0.78), hgt = 0.2 + 0.08 * (1 - k), turn = t * 0.9;
    const rim = (i) => { const a = turn + i / (seg * 2) * 6.283, rr = r * (i % 2 ? 0.66 : 1) * (0.9 + 0.2 * rnd()); return [Math.cos(a) * rr, y - (i % 2 ? 0 : 0.035), Math.sin(a) * rr]; };
    const ring = Array.from({ length: seg * 2 }, (_, i) => rim(i)), apex = [0, y + hgt, 0], under = [0, y + 0.05, 0];
    const mid = (p) => [p[0] * 0.55, y + hgt * 0.42, p[2] * 0.55];
    for (let i = 0; i < seg * 2; i++) {
      const a = ring[i], b = ring[(i + 1) % (seg * 2)], ma = mid(a), mb = mid(b);
      tri(apex, mb, ma, SNOWY, SNOWY, SNOWY);                       // the snowy top
      tri(ma, mb, a, SNOWY, SNOWY, GREEN); tri(a, mb, b, GREEN, SNOWY, GREEN);   // the tips of the branches
      tri(under, a, b, DARK, DARK, DARK);                           // seen from below
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
function pines(scene, MAP, G, low) {
  const list = (MAP.pines || []).map((p) => ({ ...p }));
  const B = MAP.bounds, n = low ? 150 : 340;
  for (let i = 0; i < n; i++) { // the forest outside: thick near the map, thinner up the hills
    const side = rnd() * 2 * (B.maxX - B.minX + B.maxZ - B.minZ), d = 1.5 + rnd() ** 1.7 * 85;
    let x, z; const w = B.maxX - B.minX, dp = B.maxZ - B.minZ;
    if (side < w) { x = B.minX + side; z = B.minZ - d; } else if (side < 2 * w) { x = B.minX + side - w; z = B.maxZ + d; } else if (side < 2 * w + dp) { x = B.minX - d; z = B.minZ + side - 2 * w; } else { x = B.maxX + d; z = B.minZ + side - 2 * w - dp; }
    x += (rnd() - 0.5) * d * 0.8; z += (rnd() - 0.5) * d * 0.8;
    if (G.inside(x, z)) continue;
    list.push({ x, z, y: G.height(x, z) - 0.2, h: 6 + rnd() * 7 });
  }
  const own = (MAP.pines || []).length;   // the trees players walk past are detailed; the forest behind is lighter
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, userData: { look: 'world' } });
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0);
  for (const [part, geo, shadow] of [[list.slice(0, own), pineGeo(low), !low], [list.slice(own), pineGeo(true), false]]) {
    if (!part.length) continue;
    const mesh = new THREE.InstancedMesh(geo, mat, part.length);
    part.forEach((p, i) => { const k = p.h * (0.95 + rnd() * 0.35); M.compose(V(p.x, p.y, p.z), q.setFromAxisAngle(up, rnd() * 6.283), V(k, p.h, k)); mesh.setMatrixAt(i, M); });
    mesh.castShadow = shadow; mesh.receiveShadow = false; mesh.frustumCulled = false;
    scene.add(mesh);
  }
}

// ---------- light: lanterns, lamps under the ceilings, lit windows ----------
function dot(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, inner); grd.addColorStop(0.35, outer); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function lights(scene, MAP, low, touch) {
  const WARM = 0xffb264;
  const lamps = [...(MAP.lanterns || []).map((l) => ({ x: l.x + 0.55, y: l.y - 0.05, z: l.z, floor: l.y - 3.1, out: true })), ...(MAP.lamps || []).map(([x, y, z, floor]) => ({ x, y: y - 0.25, z, floor }))];
  if (!lamps.length) return () => {};
  // the lamp itself and its halo
  const bulb = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.1, 1.1), fog: false }), lamps.length);
  const shade = [], M = new THREE.Matrix4();
  lamps.forEach((l, i) => { bulb.setMatrixAt(i, M.makeTranslation(l.x, l.y, l.z)); const g = new THREE.ConeGeometry(0.2, 0.16, 8, 1, true); g.translate(l.x, l.y + 0.14, l.z); shade.push(g); if (!l.out) shade.push(bar(V(l.x, l.y + 0.2, l.z), V(l.x, l.y + 0.3, l.z), 0.012, 4)); });
  scene.add(bulb, new THREE.Mesh(plain(shade), new THREE.MeshStandardMaterial({ color: 0x23201d, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide })));
  const halo = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap((l) => [l.x, l.y, l.z]), 3)),
    new THREE.PointsMaterial({ map: dot('rgba(255,225,170,1)', 'rgba(255,150,60,0.35)'), color: 0xffffff, size: 2.4, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  halo.frustumCulled = false; scene.add(halo);
  // a pool of warm light on the snow or the floor under each lamp
  const pools = lamps.map((l) => { const r = l.out ? 4.2 : 3.4, g = new THREE.CircleGeometry(r, 20); g.rotateX(-Math.PI / 2); g.translate(l.x, l.floor + (l.out ? 0.09 : 0.03), l.z); return g; });
  const pool = new THREE.Mesh(mergeGeometries(pools), new THREE.MeshBasicMaterial({ map: dot('rgba(255,190,110,0.5)', 'rgba(255,150,70,0.22)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false }));
  pool.renderOrder = 2; scene.add(pool);
  // windows glow from inside
  const panes = (MAP.windows || []).map((w) => { const g = new THREE.PlaneGeometry(w.b - w.a, w.hi - w.lo); if (w.axis === 'z') g.rotateY(Math.PI / 2); g.translate(w.axis === 'x' ? (w.a + w.b) / 2 : w.at, (w.lo + w.hi) / 2, w.axis === 'x' ? w.at : (w.a + w.b) / 2); return g; });
  if (panes.length) { const m = new THREE.Mesh(mergeGeometries(panes), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.62, 0.28), transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })); m.renderOrder = 3; scene.add(m); }
  // the nearest lamps light the place for real: four on a computer, two on a phone (each one costs a little everywhere)
  const real = (touch || low ? [0, 1] : [0, 1, 2, 3]).map(() => { const l = new THREE.PointLight(WARM, 0, 15, 1.5); scene.add(l); return l; });
  const P = lamps.map((l) => V(l.x, l.y - 0.15, l.z));
  let next = 0;
  return (camera, now) => {
    if (!real.length || now < next) return;
    next = now + 250;
    const near = P.map((p) => [p, p.distanceToSquared(camera.position)]).sort((a, b) => a[1] - b[1]);
    real.forEach((l, i) => { if (near[i] && near[i][1] < 1600) { l.position.copy(near[i][0]); l.intensity = 22; } else l.intensity = 0; });
  };
}

// ---------- slalom gates ----------
function gates(scene, MAP, G) {
  if (!MAP.gates?.length) return;
  const poles = [], flags = [[], []];
  for (const [x, z, blue] of MAP.gates) {
    const y = G.height(x, z) - 0.1;
    for (const dx of [0, 1.1]) poles.push(bar(V(x + dx, y, z), V(x + dx, y + 1.9, z), 0.022, 5));
    const f = new THREE.PlaneGeometry(1.1, 0.5); f.translate(x + 0.55, y + 1.6, z); flags[blue].push(f);
  }
  scene.add(new THREE.Mesh(plain(poles), new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.6 })));
  flags.forEach((list, k) => { if (list.length) scene.add(new THREE.Mesh(mergeGeometries(list), new THREE.MeshStandardMaterial({ color: k ? 0x2456c8 : 0xd22a22, roughness: 0.8, side: THREE.DoubleSide }))); });
}

// ---------- the cable car's cabins ----------
function cabins(scene, MAP, low) {
  const c = MAP.cable;
  if (!c) return () => {};
  // the way round: up one side, round the top wheel, down the other, round the bottom wheel
  const legs = [];
  for (let i = 0; i < c.pts.length - 1; i++) legs.push({ a: c.pts[i], b: c.pts[i + 1], len: Math.hypot(c.pts[i + 1][0] - c.pts[i][0], c.pts[i + 1][1] - c.pts[i][1]) });
  const side = legs.reduce((s, l) => s + l.len, 0), arc = Math.PI * c.half, total = 2 * (side + arc);
  const along = (s, out) => { // s metres from the bottom on the way up
    for (const l of legs) { if (s <= l.len) { const k = s / l.len; out.z = l.a[0] + (l.b[0] - l.a[0]) * k; out.y = l.a[1] + (l.b[1] - l.a[1]) * k; return; } s -= l.len; }
    out.z = c.pts.at(-1)[0]; out.y = c.pts.at(-1)[1];
  };
  const place = (s, o) => {
    const p = o.position;
    if (s < side) { along(s, p); p.x = c.x - c.half; o.rotation.y = 0; return; }
    s -= side;
    if (s < arc) { const a = s / c.half; p.x = c.x - Math.cos(a) * c.half; p.z = c.pts.at(-1)[0] - Math.sin(a) * c.half; p.y = c.pts.at(-1)[1]; o.rotation.y = -a; return; }
    s -= arc;
    if (s < side) { along(side - s, p); p.x = c.x + c.half; o.rotation.y = Math.PI; return; }
    s -= side;
    const a = s / c.half; p.x = c.x + Math.cos(a) * c.half; p.z = c.pts[0][0] + Math.sin(a) * c.half; p.y = c.pts[0][1]; o.rotation.y = Math.PI - a;
  };
  const [w, h, d] = MODEL_SIZE.gondola;
  const cars = Array.from({ length: c.cabins }, () => { const g = new THREE.Group(); scene.add(g); return g; });
  import('./assets.js').then((m) => m.glbLoader()).then((loader) => loader.loadAsync(`/models/props/gondola${low ? '-low' : ''}.glb`)).then(({ scene: file }) => {
    const src = file.getObjectByName('prop'); src.geometry.computeBoundingBox();
    const size = src.geometry.boundingBox.getSize(new THREE.Vector3());
    for (const g of cars) { const m = new THREE.Mesh(src.geometry, src.material); m.scale.set(w / size.x, h / size.y, d / size.z); m.position.y = -h; m.castShadow = !low; g.add(m); }
  }).catch((e) => console.warn('cabins', e));
  return (ms, storm) => {
    const t = ms / 1000;
    cars.forEach((g, i) => {
      place(((t * c.speed + i * total / cars.length) % total + total) % total, g);
      g.rotation.z = Math.sin(t * 1.1 + i * 2.1) * (0.015 + storm * 0.05);
    });
  };
}

// ---------- falling snow ----------
function snowfall(scene, MAP, low, touch) {
  const n = touch ? 700 : low ? 900 : 2200, W = 26, H = 13;
  const base = new Float32Array(n * 3), pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) base[i] = rnd();
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ map: dot('rgba(255,255,255,1)', 'rgba(255,255,255,0.55)'), color: 0xdfe8f5, size: 0.085, sizeAttenuation: true, transparent: true, opacity: 0.9, depthWrite: false, fog: false });
  const mesh = new THREE.Points(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 4; scene.add(mesh);
  // no snow under a roof
  const roofsOver = [...(MAP.roofs || []).map((r) => ({ ...r, top: r.y + 0.3 })), ...(MAP.covers || []).map((r) => ({ ...r, top: r.y }))];
  const wrap = (v, size) => ((v % size) + size) % size;
  const off = { x: 0, y: 0, z: 0 };
  return (dt, t, c, storm) => {
    off.x += (1.2 + storm * 13) * dt; off.y -= (1.5 + storm * 2.5) * dt; off.z += (0.5 + storm * 5) * dt;
    geo.setDrawRange(0, Math.round(n * (0.4 + 0.6 * storm)));
    mat.size = 0.085 + storm * 0.05; mat.opacity = 0.85 + storm * 0.15;
    for (let i = 0; i < n; i++) {
      const j = i * 3, k = base[j] * 6.283;
      const x = c.x + wrap(base[j] * W + off.x + Math.sin(t * 0.7 + k) * 0.35 - c.x, W) - W / 2;
      let y = c.y + wrap(base[j + 1] * H + off.y * (0.75 + base[j + 2] * 0.5) - c.y, H) - H / 2;
      const z = c.z + wrap(base[j + 2] * W + off.z + Math.cos(t * 0.6 + k * 1.7) * 0.35 - c.z, W) - W / 2;
      if ((x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 < 1.7) y = -999;   // a flake on the lens would be a white blot
      for (const r of roofsOver) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && y < r.top) { y = -999; break; }
      pos[j] = x; pos[j + 1] = y; pos[j + 2] = z;
    }
    geo.attributes.position.needsUpdate = true;
  };
}

// ---------- the map ----------
// Returns animate(dt, now, serverMs): cabins, snowfall, lamps and the weather.
export async function buildSki(scene, MAP, { sun, look, low = false, touch = false, mat, scaleOf, camera }) {
  seed = 4711;
  const G = groundOf(MAP);
  const tile = scaleOf('snow') || 4;
  const snowMat = mat('snow', 0xffffff, { vertexColors: true, roughness: 0.92 });
  terrain(scene, MAP, G, snowMat, tile, low, mat('stone', 0x8a8f98));
  roofs(scene, MAP, snowMat, mat('log', 0x6b4a30), low);
  woodwork(scene, MAP, low);
  pines(scene, MAP, G, low);
  gates(scene, MAP, G);
  const lamps = lights(scene, MAP, low, touch);
  const ride = cabins(scene, MAP, low);
  const fall = snowfall(scene, MAP, low, touch);

  // dusk: cold blue light from the sky, a weak low sun behind the clouds, warm lamps
  const CLEAR = new THREE.Color(0x8497b4), STORM = new THREE.Color(0xa3aebd), TOP = new THREE.Color(0x1c2c49);
  const hemi = []; scene.traverse((o) => { if (o.isHemisphereLight) hemi.push(o); });
  for (const o of hemi) { o.color.set(0xa9c0ee); o.groundColor.set(0xc3cfe2); o.intensity = 1.0; }
  sun.color.set(0xc4cdf0); const SUN = 1.5; sun.intensity = SUN;
  scene.environmentIntensity = 0.22;
  const U = look.uniforms, sky = scene.userData.sky?.material.uniforms;
  U.uLookSunCol.value.set(0.7, 0.62, 0.75);
  U.uLookTone.value.set(1.12, 0.3, 0.4, 0);
  U.uLookShade.value.set(0.84, 0.94, 1.2); U.uLookLit.value.set(1.03, 1.0, 0.96);
  const haze = new THREE.Color();
  const weather = (k, indoors = 0) => {
    haze.copy(CLEAR).lerp(STORM, k);
    U.uLookHaze.value.copy(haze);
    const thick = k * (1 - 0.65 * indoors);   // under a roof the snow does not fly in your face: you see further out
    U.uLookAir.value.set(0.0075 + 0.1 * thick * thick, 0.035 - 0.03 * k, 0.5 * (1 - k), 0);
    if (sky) { sky.horizon.value.copy(haze); sky.top.value.copy(TOP).lerp(haze, k * 0.9); }
    if (scene.background?.isColor) scene.background.copy(haze);
    if (scene.fog) { scene.fog.color.copy(haze); scene.fog.near = 40 - 34 * k; scene.fog.far = 220 - 185 * k; }
    sun.intensity = SUN * (1 - 0.6 * k);
    for (const o of hemi) o.intensity = 1.0 + 0.25 * k;   // in the storm the light comes from everywhere
  };
  weather(0);
  let shown = -1, indoors = 0, wasIn = -1;
  const under = (p) => (MAP.roofs || []).some((r) => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1 && p.y < r.y + 0.3);
  const animate = (dt, now, serverMs) => {
    const k = stormAt(MAP.storm, serverMs);
    indoors += ((under(camera.position) ? 1 : 0) - indoors) * Math.min(1, dt * 2.5);
    if (Math.abs(k - shown) > 0.004 || Math.abs(indoors - wasIn) > 0.01) { shown = k; wasIn = indoors; weather(k, indoors); }
    ride(serverMs || now, k);
    fall(dt, now / 1000, camera.position, k);
    lamps(camera, now);
    return k;
  };
  animate(0, 0, 0);
  return animate;
}
