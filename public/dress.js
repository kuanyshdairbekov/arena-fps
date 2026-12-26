// The old maps (Villa, desert town, Fort) were built from plain boxes. This file gives them shape
// without touching what the server knows: every collision box stays where it was, only what is
// drawn changes.
//   - crates and sandbag walls are drawn as modelled props (a crate, a load under a tarp, a bale,
//     a stone block, stacked sandbags), chosen by where they stand
//   - doorways and gateways get an arch under their lintel
//   - free-standing square pillars become round columns on a plinth
//   - low walls get a rounded stone cap, tall outer walls a coping, pilasters or battlements
//   - the Villa's street gates get wrought-iron leaves, the caravanserai wooden ones
//   - stones lie about on open ground
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const OLD = { villa: ['crate', 'cargo'], desert: ['crate', 'cargo', 'bale', 'bale'], fort: ['crate', 'cargo', 'block'] };
const EPS = 0.05;
const REACH = 5.2; // higher than anyone can climb or jump on the Villa and in the desert town (their walk maps end at 4.8 m)
// a steady pseudo-random number 0..1 for a place on the map: the same crate looks the same for everyone
const hash = (x, y, z, k = 0) => { let h = Math.imul(Math.round(x * 100) + 7919 * k, 0x85ebca6b) ^ Math.imul(Math.round(z * 100), 0xc2b2ae35) ^ Math.imul(Math.round(y * 100), 0x27d4eb2f); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0) / 4294967296; };
const over = (b, x0, x1, y0, y1, z0, z1) => b.minX < x1 && b.maxX > x0 && b.minY < y1 && b.maxY > y0 && b.minZ < z1 && b.maxZ > z0;
const isCrate = (b, C) => b.kind === 'crate' || (!b.kind && b.color === C.crate);
const plain = (b) => !b.ground && !b.tree && !b.car && !b.cabin && !b.lamp && !b.hidden && !b.look && !b.facade && !b.lift;

// What to draw differently. Called before the map's boxes are drawn:
//   hide: boxes that are not drawn as boxes any more, models: props to load (see props-models.js),
//   and what build() below needs.
export function dressPlan(MAP, C) {
  const plan = { hide: new Set(), models: [], arches: [], columns: [], caps: [], roofs: [] };
  const kinds = OLD[MAP.id];
  if (!kinds) return plan;
  const B = MAP.boxes.filter((b) => !b.ground && !b.tree);
  const crates = B.filter((b) => isCrate(b, C) && plain(b));
  for (const b of crates) {
    const w = b.maxX - b.minX, h = b.maxY - b.minY, d = b.maxZ - b.minZ, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    // something stands on it, or it stands on another: a crate (a tarp or a bale would not carry one)
    const stacked = b.minY > 0.3 && crates.some((o) => o !== b && Math.abs(o.maxY - b.minY) < 0.05 && over(o, b.minX, b.maxX, -99, 99, b.minZ, b.maxZ));
    const loaded = crates.some((o) => o !== b && Math.abs(o.minY - b.maxY) < 0.05 && over(o, b.minX, b.maxX, -99, 99, b.minZ, b.maxZ));
    const flat = h < Math.min(w, d) * 0.7;
    const name = loaded || stacked || flat ? 'crate' : kinds[Math.floor(hash(x, b.minY, z) * kinds.length)];
    const turn = Math.floor(hash(x, b.minY, z, 1) * 4), t = 0.86 + hash(x, b.minY, z, 2) * 0.2;
    plan.models.push({ name, x, y: b.minY, z, turn, w: turn % 2 ? d : w, h, d: turn % 2 ? w : d, tint: [t, t, t] });
    plan.hide.add(b);
  }
  for (const b of B) if (b.kind === 'sandbag' && plain(b)) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, turn = (w >= d ? 0 : 1) + (hash(b.minX, b.minY, b.minZ) < 0.5 ? 0 : 2);
    plan.models.push({ name: 'sandbags', x: (b.minX + b.maxX) / 2, y: b.minY, z: (b.minZ + b.maxZ) / 2, turn, w: Math.max(w, d), h: b.maxY - b.minY, d: Math.min(w, d) });
    plan.hide.add(b);
  }

  // lintels: a beam with a free passage under it and a wall at each end (not on the Villa, whose doors have leaves and frames)
  if (MAP.id !== 'villa') for (const L of B) {
    const w = L.maxX - L.minX, d = L.maxZ - L.minZ, alongX = w > d, len = alongX ? w : d, th = alongX ? d : w;
    if (L.minY < 2.0 || L.minY > 3.4 || th > 1.3 || len < 1.2 || len > 6.5 || !plain(L)) continue;
    if (B.some((b) => b !== L && over(b, L.minX + EPS, L.maxX - EPS, L.minY - 2.0, L.minY - EPS, L.minZ + EPS, L.maxZ - EPS))) continue;
    const end = (s) => B.find((b) => b !== L && plain(b) && (alongX
      ? over(b, s < 0 ? L.minX - 0.2 : L.maxX + 0.02, s < 0 ? L.minX - 0.02 : L.maxX + 0.2, L.minY - 1.5, L.minY - 0.2, L.minZ + EPS, L.maxZ - EPS)
      : over(b, L.minX + EPS, L.maxX - EPS, L.minY - 1.5, L.minY - 0.2, s < 0 ? L.minZ - 0.2 : L.maxZ + 0.02, s < 0 ? L.minZ - 0.02 : L.maxZ + 0.2)));
    const a = end(-1), c = end(1);
    if (a && c) plan.arches.push({ L, alongX, len, th, wall: a });
  }

  // square pillars standing clear of any wall
  for (const b of B) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, h = b.maxY - b.minY;
    if (!plain(b) || Math.abs(w - d) > 0.05 || w < 0.4 || w > 1.3 || h < 2.4 || h > 9 || isCrate(b, C) || b.kind === 'cloth' || b.kind === 'planks') continue;
    if (MAP.id === 'villa' && b.color !== C.gazebo) continue; // the Villa's piers and columns are already dressed (props-villa.js)
    const y0 = b.minY + 0.4, y1 = b.maxY - 0.4;
    if (B.some((o) => o !== b && over(o, b.minX - 0.06, b.maxX + 0.06, y0, y1, b.minZ - 0.06, b.maxZ + 0.06))) continue;
    plan.columns.push(b); plan.hide.add(b);
  }

  // walls with nothing on top: low ones (cover, parapets) and tall ones (the outer walls)
  for (const b of B) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, h = b.maxY - b.minY, alongX = w > d, len = alongX ? w : d, th = alongX ? d : w;
    if (!plain(b) || plan.hide.has(b) || th < 0.25 || th > 1.05 || len < 1.6 || h < 0.5 || isCrate(b, C)) continue;
    if (['cloth', 'planks', 'leaf', 'tiles', 'metal', 'sandbag'].includes(b.kind) || [C.hedge, C.garage, C.roof, C.wood, C.door].includes(b.color)) continue;
    if (B.some((o) => o !== b && over(o, b.minX + EPS, b.maxX - EPS, b.maxY - 0.02, b.maxY + 0.5, b.minZ + EPS, b.maxZ - EPS))) continue;
    const low = h <= 1.7;
    if (MAP.id === 'villa' && (low ? [0x7b4636, 0xb9b0a0].includes(b.color) : b.color !== C.perim)) continue; // props-villa.js caps those
    if (!low && h < 2.6) continue;
    plan.caps.push({ b, alongX, len, th, low });
    if (low) plan.hide.add(b);
  }

  // The skyline (Villa and desert town): nobody gets higher than about 5 m there, so whatever
  // stands above that is free to be uneven. Big roofs up there, and the bare faces below them.
  if (MAP.id !== 'fort') for (const b of B) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    if (!plain({ ...b, facade: false }) || b.maxY < REACH || Math.min(w, d) < 1.4 || b.maxY - b.minY < 0.3 || b.color === C.roof) continue;
    // something big stands on it already (a minaret, a wind tower): the roof only gets its broken edge
    b.roofBusy = Math.min(w, d) < 3 || B.some((o) => o !== b && Math.min(o.maxX - o.minX, o.maxZ - o.minZ) > 1.05 && over(o, b.minX + EPS, b.maxX - EPS, b.maxY - 0.02, b.maxY + 3, b.minZ + EPS, b.maxZ - EPS));
    plan.roofs.push(b);
  }
  return plan;
}

// Draws everything the plan lists that is not a loaded model. Call before the static map is merged.
export function buildDress(scene, MAP, plan, { surfaceMat, scaleOf, C, low = false }) {
  if (!OLD[MAP.id]) return;
  const groups = new Map(); // one mesh per material
  const put = (geo, mat) => { if (!groups.has(mat)) groups.set(mat, []); groups.get(mat).push(geo.index ? geo.toNonIndexed() : geo); };
  const kindOf = (b) => b.kind || { [C.perim]: 'brick', [C.fence]: 'brick', [C.stone]: 'stone', [C.low]: 'stone', [C.pillar]: 'stone' }[b.color] || 'plaster';
  // UVs in metres across whichever way a face looks, like the map's own boxes
  const metres = (geo, s, own) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (own) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * own[0] / s, uv.getY(i) * own[1] / s); return g; } // round things keep their own wrapping, sized in metres
    const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ay >= ax && ay >= az) { uv[i * 2] = p.getX(i) / s; uv[i * 2 + 1] = p.getZ(i) / s; } else if (ax >= az) { uv[i * 2] = p.getZ(i) / s; uv[i * 2 + 1] = p.getY(i) / s; } else { uv[i * 2] = p.getX(i) / s; uv[i * 2 + 1] = p.getY(i) / s; }
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  };
  const boxAt = (x0, x1, y0, y1, z0, z1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const add = (geo, b, kind = kindOf(b), color = b.color, own) => put(metres(geo, scaleOf(kind) || 2, own), surfaceMat(kind, color));
  const SEG = low ? 10 : 16;

  // ---- arches ----
  for (const { L, alongX, len, th, wall } of plan.arches) {
    const top = L.minY, rise = Math.min(0.85, top - 1.95), keep = 0.1, a = len / 2;
    if (rise < 0.25) continue;
    const s = new THREE.Shape();
    s.moveTo(-a, top - rise); s.lineTo(-a, top + 0.01); s.lineTo(a, top + 0.01); s.lineTo(a, top - rise);
    for (let i = 1; i <= SEG; i++) { const t = (i / SEG) * Math.PI; s.lineTo(Math.cos(t) * a, top - rise + Math.sin(t) * (rise - keep)); }
    const g = new THREE.ExtrudeGeometry(s, { depth: th - 0.02, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0, -(th - 0.02) / 2);
    if (!alongX) g.rotateY(Math.PI / 2);
    g.translate((L.minX + L.maxX) / 2, 0, (L.minZ + L.maxZ) / 2);
    add(g, wall);
  }

  // ---- round columns ----
  for (const b of plan.columns) {
    const w = b.maxX - b.minX, h = b.maxY - b.minY, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2, r = w / 2, foot = Math.min(0.3, h * 0.08), y0 = b.minY, y1 = b.maxY;
    add(boxAt(x - r, x + r, y0, y0 + foot, z - r, z + r), b);
    add(boxAt(x - r, x + r, y1 - foot, y1, z - r, z + r), b);
    const pts = [[r * 0.98, 0], [r * 0.98, 0.05], [r * 0.86, 0.1], [r * 0.84, (h - 2 * foot) * 0.4], [r * 0.78, h - 2 * foot - 0.12], [r * 0.95, h - 2 * foot - 0.05], [r * 0.95, h - 2 * foot]];
    add(new THREE.LatheGeometry(pts.map(([px, py]) => new THREE.Vector2(px, py)), SEG).translate(x, y0 + foot, z), b, undefined, undefined, [Math.PI * 2 * r, h]);
  }

  // an uneven, half-fallen top for a wall: a strip standing on (x, y, z), `len` long, with a broken outline
  function ragged(x, y, z, len, th, alongX, b, high = 1) {
    const sh = new THREE.Shape(); sh.moveTo(0, 0);
    let u = 0, h = high * (0.2 + 0.6 * hash(x, y, z, 3)), i = 0;
    sh.lineTo(0, h);
    while (u < len) {
      const r = hash(x + i, y, z, 4), r2 = hash(x, y + i, z, 5); i++;
      const run = Math.min(len - u, 0.5 + r2 * 1.6);
      u += run;
      if (r < 0.45) sh.lineTo(u, h);                                             // a level stretch
      else { h = Math.max(0.05, Math.min(high * 1.15, h + (r2 - 0.5) * high)); sh.lineTo(u, h); } // a slope up or down
      if (u < len && r > 0.72) { h = r2 < 0.4 ? 0.06 : high * (0.3 + 0.7 * r2); sh.lineTo(u, h); }   // a clean break: a step
    }
    sh.lineTo(len, 0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false }).translate(-len / 2, 0, -th / 2);
    if (!alongX) g.rotateY(-Math.PI / 2);
    add(g.translate(x, y, z), b);
  }

  // ---- the skyline: what stands on the high roofs, and what hangs off the walls under them ----
  if (plan.roofs.length) {
    const wood = { kind: 'planks', color: 0x8a6240 }, B = MAP.boxes.filter((o) => !o.ground && !o.tree);
    const desert = MAP.id === 'desert';
    for (const b of plan.roofs) {
      const x0 = b.minX, x1 = b.maxX, z0 = b.minZ, z1 = b.maxZ, y = b.maxY, w = x1 - x0, d = z1 - z0, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const r = hash(mx, y, mz, 6), r2 = hash(mx, y, mz, 7), r3 = hash(mx, y, mz, 8);
      const wallB = b.facade ? { ...b, kind: 'plaster' } : b;
      if (desert) {
        // broken parapets round the roof, unless walls stand there already
        const bare = !b.roofBusy && !B.some((o) => o !== b && Math.abs(o.minY - y) < 0.05 && over(o, x0, x1, y, y + 1, z0, z1));
        if (Math.min(w, d) < 3) ragged(mx, y, mz, Math.max(w, d), Math.min(w, d), w > d, wallB, 2.0); // a thick wall: one broken crest
        else if (b.roofBusy) { for (const zz of [z0 + 0.2, z1 - 0.2]) ragged(mx, y, zz, w, 0.4, true, wallB, 0.9); for (const xx of [x0 + 0.2, x1 - 0.2]) ragged(xx, y, mz, d - 0.8, 0.4, false, wallB, 0.9); }
        if (bare) { for (const zz of [z0 + 0.2, z1 - 0.2]) ragged(mx, y, zz, w, 0.4, true, wallB, 1.6); for (const xx of [x0 + 0.2, x1 - 0.2]) ragged(xx, y, mz, d - 0.8, 0.4, false, wallB, 1.6); }
        const m = Math.min(w, d);
        if (m >= 4.5 && bare) {
          if (r < 0.34) { // an upper room on one corner, itself half fallen
            const rw = w * (0.4 + 0.2 * r2), rd = d * (0.4 + 0.2 * r3), rx = r2 < 0.5 ? x0 + 0.5 : x1 - 0.5 - rw, rz = r3 < 0.5 ? z0 + 0.5 : z1 - 0.5 - rd, rh = 1.7 + r3 * 1.2;
            add(boxAt(rx, rx + rw, y, y + rh, rz, rz + rd), wallB);
            ragged(rx + rw / 2, y + rh, rz + 0.2, rw, 0.4, true, wallB, 1.1); ragged(rx + 0.2, y + rh, rz + rd / 2, rd, 0.4, false, wallB, 1.1);
          } else if (r < 0.62) { // a dome on a low drum
            const rr = m * (0.24 + 0.08 * r2), px = mx + (r2 - 0.5) * (w - 2 * rr - 1.4), pz = mz + (r3 - 0.5) * (d - 2 * rr - 1.4);
            add(new THREE.CylinderGeometry(rr * 1.02, rr * 1.06, 0.5, SEG).translate(px, y + 0.25, pz), b, 'plaster', 0xe9dcc6);
            add(new THREE.SphereGeometry(rr, SEG, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.85 + 0.4 * r3, 1).translate(px, y + 0.5, pz), b, 'plaster', r3 < 0.5 ? 0xe9dcc6 : 0x2f8f8c);
          } else if (r < 0.82) { // a barrel vault across the roof
            const along = w > d, L = (along ? w : d) * (0.5 + 0.3 * r2), R = (along ? d : w) * 0.3;
            const g = new THREE.CylinderGeometry(R, R, L, SEG, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 0.75, 1);
            if (along) g.rotateY(Math.PI / 2);
            add(g.translate(mx, y, mz), b, 'plaster', 0xe9dcc6);
          } else { // a stair hut with a lean-to roof and a pole for the washing
            const hx = r2 < 0.5 ? x0 + 0.6 : x1 - 3.0, hz = r3 < 0.5 ? z0 + 0.6 : z1 - 2.6;
            add(boxAt(hx, hx + 2.4, y, y + 2.0, hz, hz + 2.0), wallB);
            const sh = new THREE.Shape([[0, 0], [2.6, 0], [2.6, 0.25], [0, 0.9]].map((q) => new THREE.Vector2(...q)));
            add(new THREE.ExtrudeGeometry(sh, { depth: 2.2, bevelEnabled: false }).translate(hx - 0.1, y + 2.0, hz - 0.1), wallB);
            add(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6).translate(mx, y + 1.2, mz), b, wood.kind, wood.color);
          }
        }
      }
      // faces of the building with open air in front of them
      if (y - b.minY < 4 || !desert) continue;
      // battered corners: the wall leans out towards the ground, as mud brick does (0.3 m at the foot, less than a body's half width)
      if (b.minY < 0.1) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const kx = sx < 0 ? x0 : x1, kz = sz < 0 ? z0 : z1;
        if (B.some((o) => o !== b && over(o, kx - 0.4, kx + 0.4, 0.2, 3, kz - 0.4, kz + 0.4))) continue;
        const q = hash(kx, y, kz, 15), bh = Math.min(y - 0.6, 3.2 + q * 2.6), s0 = 0.75 + q * 0.3, in0 = s0 - 0.3;
        add(new THREE.CylinderGeometry((in0 + 0.06) * Math.SQRT2, s0 * Math.SQRT2, bh, 4, 1).rotateY(Math.PI / 4).translate(kx - sx * in0, b.minY + bh / 2, kz - sz * in0), wallB);
      }
      for (const [nx, nz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const faceLen = nx ? d : w, fx = nx ? (nx < 0 ? x0 : x1) : mx, fz = nz ? (nz < 0 ? z0 : z1) : mz;
        if (faceLen < 4) continue;
        const fr = [nx ? Math.min(fx, fx + nx * 1.5) : x0 + 0.3, nx ? Math.max(fx, fx + nx * 1.5) : x1 - 0.3, nz ? Math.min(fz, fz + nz * 1.5) : z0 + 0.3, nz ? Math.max(fz, fz + nz * 1.5) : z1 - 0.3];
        if (B.some((o) => o !== b && over(o, fr[0] + EPS, fr[1] - EPS, 2.7, y - 0.1, fr[2] + EPS, fr[3] - EPS))) continue;
        const q = hash(fx, y, fz, 9), q2 = hash(fx, y, fz, 10);
        const at = (o, out, yy) => [fx + (nx ? nx * out : o), yy, fz + (nz ? nz * out : o)];
        if (q < 0.6) { // roof beams poking out under the roof line
          const n = Math.floor(faceLen / 1.1);
          for (let i = 0; i < n; i++) { const o = -faceLen / 2 + (i + 0.5) * (faceLen / n); const g = new THREE.CylinderGeometry(0.075, 0.075, 0.55 + 0.25 * hash(o, y, fz + fx, 11), 6).rotateX(Math.PI / 2); if (nx) g.rotateY(Math.PI / 2); add(g.translate(...at(o, 0.2, y - 0.75)), b, wood.kind, wood.color); }
        }
        if (q2 < 0.45 && y - b.minY >= 5) { // a closed wooden balcony on brackets
          const o = (q - 0.5) * (faceLen - 3.2), bw = 1.9, bh = 1.5, bd = 0.65, by = b.minY + 3.3 + q2;
          if (by + bh < y - 0.3) {
            const c = at(o, bd / 2, by);
            add(boxAt(c[0] - (nx ? bd : bw) / 2, c[0] + (nx ? bd : bw) / 2, by, by + bh, c[2] - (nz ? bd : bw) / 2, c[2] + (nz ? bd : bw) / 2), b, wood.kind, wood.color);
            add(boxAt(c[0] - (nx ? bd + 0.16 : bw + 0.2) / 2, c[0] + (nx ? bd + 0.16 : bw + 0.2) / 2, by + bh, by + bh + 0.1, c[2] - (nz ? bd + 0.16 : bw + 0.2) / 2, c[2] + (nz ? bd + 0.16 : bw + 0.2) / 2), b, wood.kind, 0x5a4028);
            for (const s of [-0.7, 0.7]) { const k = at(o + s, 0.28, by - 0.3); add(boxAt(k[0] - (nx ? 0.28 : 0.06), k[0] + (nx ? 0.28 : 0.06), by - 0.45, by, k[2] - (nz ? 0.28 : 0.06), k[2] + (nz ? 0.28 : 0.06)), b, wood.kind, 0x5a4028); }
          }
        }
      }
    }
  }
  if (MAP.id === 'villa') { // chimneys and dormers at odd heights along the town houses and on the mansion
    const brick = { kind: 'brick', color: 0xa56a52 }, anyB = MAP.boxes[0];
    const chimney = (x, z, y0, h, wd = 0.9) => { add(boxAt(x - wd / 2, x + wd / 2, y0, y0 + h, z - 0.35, z + 0.35), anyB, brick.kind, brick.color); add(boxAt(x - wd / 2 - 0.08, x + wd / 2 + 0.08, y0 + h, y0 + h + 0.14, z - 0.43, z + 0.43), anyB, 'stone', 0xcfc8b8); for (const s of [-0.22, 0.22]) put(new THREE.CylinderGeometry(0.11, 0.13, 0.4, 8).translate(x + s * (wd / 0.9), y0 + h + 0.34, z).toNonIndexed(), surfaceMat('rooftile', 0xb4674a)); };
    // a dormer: a small gabled window house standing on a roof slope; faces -z (fz = -1) or +z
    const dormer = (x, y, z, fz, wd = 1.5) => {
      add(boxAt(x - wd / 2, x + wd / 2, y, y + 1.25, Math.min(z, z + fz * -2.2), Math.max(z, z + fz * -2.2)), anyB, 'plaster', 0xf3eee2);
      const sh = new THREE.Shape([[-wd / 2 - 0.15, 0], [wd / 2 + 0.15, 0], [0, 0.7]].map((q) => new THREE.Vector2(...q)));
      add(new THREE.ExtrudeGeometry(sh, { depth: 2.4, bevelEnabled: false }).translate(x, y + 1.25, fz < 0 ? z - 0.15 : z - 2.25), anyB, 'rooftile', 0xb4674a);
      put(boxAt(x - wd / 2 + 0.25, x + wd / 2 - 0.25, y + 0.3, y + 1.1, z + fz * 0.02 - 0.01, z + fz * 0.02 + 0.01), new THREE.MeshStandardMaterial({ color: 0x27313a, roughness: 0.2, metalness: 0.4 }));
    };
    for (const b of MAP.boxes) if (b.facade) {
      const y = b.maxY, n = Math.max(1, Math.round((b.maxX - b.minX) / 6));
      for (let i = 0; i < n; i++) {
        const x = b.minX + (i + 0.5) * (b.maxX - b.minX) / n + (hash(b.minX, y, i, 12) - 0.5) * 2, q = hash(b.minX, y, i, 13);
        if (q < 0.7) dormer(x, y + 0.55, b.minZ + 0.7, -1, 1.3 + q * 0.5);
        if (q > 0.25) chimney(x + 2.1, b.minZ + 2.6, y + 1.2, 1.4 + 1.6 * hash(b.minX, y, i, 14));
      }
    }
    const TOP = 7.3, slope = 3.6 / 10.9; // the mansion's big roof (props-villa.js): eaves at z -5.2 and -27
    for (const x of [-11, 11]) dormer(x, TOP + slope * 2.6 - 0.25, -5.2 - 2.6, 1);
    for (const x of [-9, -3, 3, 9]) dormer(x, TOP + slope * 2.6 - 0.25, -27 + 2.6, -1, x * x > 30 ? 1.5 : 1.8);
    chimney(-13, -12, TOP + 0.3, 3.0); chimney(13.2, -22, TOP + 0.3, 3.6, 1.2);
  }

  // ---- wall tops ----
  const cx = (MAP.bounds.minX + MAP.bounds.maxX) / 2, cz = (MAP.bounds.minZ + MAP.bounds.maxZ) / 2;
  for (const { b, alongX, len, th, low: isLow } of plan.caps) {
    const mx = (b.minX + b.maxX) / 2, mz = (b.minZ + b.maxZ) / 2;
    const along = (g) => { if (alongX) g.rotateY(Math.PI / 2); return g; }; // pieces are made running along z
    if (isLow) {
      // the wall a little lower, under a rounded cap that ends exactly where the box did
      const drop = Math.min(0.16, th * 0.4), r = th / 2 + 0.035;
      add(boxAt(b.minX, b.maxX, b.minY, b.maxY - drop, b.minZ, b.maxZ), b);
      const cap = new THREE.CylinderGeometry(r, r, len + 0.04, low ? 8 : 12, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, drop / r, 1);
      const lip = boxAt(-r, r, -0.05, 0, -len / 2 - 0.02, len / 2 + 0.02);
      for (const g of [cap, lip]) add(along(g).translate(mx, b.maxY - drop, mz), b, MAP.id === 'villa' ? 'stone' : kindOf(b), MAP.id === 'villa' ? 0xcfc8b8 : b.color);
      continue;
    }
    const inX = alongX ? 0 : Math.sign(cx - mx) || 1, inZ = alongX ? Math.sign(cz - mz) || 1 : 0; // towards the inside of the map
    if (MAP.id === 'desert') { // a string course, and above reach a crumbling, uneven top
      add(along(boxAt(-th / 2 - 0.06, th / 2 + 0.06, -0.14, 0, -len / 2, len / 2)).translate(mx, b.maxY, mz), b);
      if (b.maxY >= REACH) ragged(mx, b.maxY, mz, len, th, alongX, b, 2.4);
    } else { // a coping, and on the Villa pilasters down the garden side
      const kind = MAP.id === 'villa' ? 'stone' : kindOf(b), color = MAP.id === 'villa' ? 0xcfc8b8 : b.color;
      if (MAP.id !== 'villa') add(along(boxAt(-th / 2 - 0.1, th / 2 + 0.1, 0, 0.16, -len / 2, len / 2)).translate(mx, b.maxY, mz), b, kind, color); // the Villa's wall has its cap already (props-villa.js)
      const roof = new THREE.CylinderGeometry(th / 2 + 0.05, th / 2 + 0.05, len, 3, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 0.55, 1);
      add(along(roof).translate(mx, b.maxY + 0.16, mz), b, kind, color);
      if (MAP.id === 'villa' && len > 12) {
        const n = Math.round(len / 7), step = len / n;
        for (let i = 0; i <= n; i++) {
          const o = -len / 2 + step * i, px = mx + (alongX ? o : inX * (th / 2 + 0.09)), pz = mz + (alongX ? inZ * (th / 2 + 0.09) : o);
          add(boxAt(px - (alongX ? 0.45 : 0.09), px + (alongX ? 0.45 : 0.09), 0, b.maxY, pz - (alongX ? 0.09 : 0.45), pz + (alongX ? 0.09 : 0.45)), b, kind, color);
          // the piers rise above the wall, each a little differently, under a cap and a ball
          const cxp = mx + (alongX ? o : 0), czp = mz + (alongX ? 0 : o), ph = 1.0 + 0.5 * hash(cxp, 0, czp), r = th / 2 + 0.14;
          add(boxAt(cxp - r, cxp + r, b.maxY, b.maxY + ph, czp - r, czp + r), b);
          add(boxAt(cxp - r - 0.08, cxp + r + 0.08, b.maxY + ph, b.maxY + ph + 0.14, czp - r - 0.08, czp + r + 0.08), b, kind, color);
          put(new THREE.SphereGeometry(0.3, 12, 8).translate(cxp, b.maxY + ph + 0.4, czp).toNonIndexed(), surfaceMat(kind, color));
          // between two piers the top of the wall sweeps down and up again
          if (i < n) {
            const sh = new THREE.Shape(); sh.moveTo(0, 0);
            for (let k = 0; k <= 10; k++) { const t = k / 10; sh.lineTo(t * step, 0.12 + 0.8 * (2 * Math.abs(t - 0.5)) ** 2.2 * (0.7 + 0.5 * hash(cxp, k > 5 ? 1 : 2, czp))); }
            sh.lineTo(step, 0);
            const g = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false }).translate(0, 0, -th / 2);
            if (!alongX) g.rotateY(-Math.PI / 2);
            add(g.translate(cxp, b.maxY, czp), b);
          }
        }
        add(along(boxAt(-0.07, 0.07, 0, 0.7, -len / 2, len / 2)).translate(mx + inX * (th / 2 + 0.07), 0, mz + inZ * (th / 2 + 0.07)), b, kind, color); // plinth
      }
    }
  }

  // ---- gates ----
  const iron = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.55, metalness: 0.85 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc79a3a, roughness: 0.3, metalness: 1 });
  // one wrought-iron leaf: hinge at (hx, hz), swung open along (dx, dz)
  const ironLeaf = (hx, hz, dx, dz, len, H) => {
    const parts = [], bar = (u, y0, y1, t = 0.028) => parts.push(new THREE.BoxGeometry(t, y1 - y0, t).translate(u, (y0 + y1) / 2, 0));
    const rail = (y, t = 0.05) => parts.push(new THREE.BoxGeometry(len, t, 0.045).translate(len / 2, y, 0));
    bar(0.03, 0.08, H, 0.06); bar(len - 0.03, 0.08, H + 0.35, 0.06); rail(0.14); rail(H * 0.36, 0.035); rail(H - 0.12);
    const n = Math.max(3, Math.round(len / 0.14));
    for (let i = 1; i < n; i++) {
      const u = (i / n) * len, top = H + 0.35 * Math.sin((u / len) * Math.PI / 2) ** 2 + 0.1; // the tops sweep up towards the middle of the gate
      bar(u, 0.14, top);
      parts.push(new THREE.ConeGeometry(0.03, 0.12, 4).translate(u, top + 0.06, 0));
    }
    for (let i = 0; i < 4; i++) parts.push(new THREE.TorusGeometry(0.1, 0.012, 4, 10).translate((i + 0.5) * len / 4, H * 0.36 + 0.13, 0)); // a row of rings
    const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
    g.rotateY(Math.atan2(-dz, dx)); g.translate(hx, 0, hz);
    put(g, iron);
  };
  if (MAP.id === 'villa') {
    const Z = 30.3;
    for (const [x0, x1] of [[-32, -28], [-3, 3], [28, 32]]) {
      const a = x0 + 0.42, c = x1 - 0.42, len = (c - a) / 2 - 0.04, H = 2.7;
      // leaves stand open into the garden, a little askew
      ironLeaf(a, Z - 0.1, 0.22, -1, len, H); ironLeaf(c, Z - 0.1, -0.22, -1, len, H);
      // an iron arch over the gate with a lantern
      const mid = (x0 + x1) / 2, span = (x1 - x0) / 2 - 0.2, y = 4.42;
      const arc = (r, t) => new THREE.TorusGeometry(r, t, 5, 20, Math.PI).scale(1, 0.42, 1).translate(mid, y, Z);
      put(arc(span, 0.035).toNonIndexed(), iron); put(arc(span - 0.22, 0.02).toNonIndexed(), iron);
      for (let i = 1; i < 8; i++) { const t = (i / 8) * Math.PI, r = span - 0.11; put(new THREE.TorusGeometry(0.09, 0.012, 4, 10).translate(mid + Math.cos(t) * r, y + Math.sin(t) * r * 0.42, Z).toNonIndexed(), iron); }
      put(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 5).translate(mid, y + span * 0.42 - 0.2, Z).toNonIndexed(), iron);
      const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.07, 0.24, 6).translate(mid, y + span * 0.42 - 0.46, Z), new THREE.MeshStandardMaterial({ color: 0xfff1cf, emissive: 0xffd28a, emissiveIntensity: 2.4 }));
      scene.add(lantern);
      put(new THREE.ConeGeometry(0.14, 0.1, 6).translate(mid, y + span * 0.42 - 0.3, Z).toNonIndexed(), iron);
      put(new THREE.SphereGeometry(0.05, 8, 6).translate(mid, y + span * 0.42 + 0.06, Z).toNonIndexed(), gold);
    }
  }
  if (MAP.id === 'desert') { // the gateways' wooden leaves, folded back flat against the wall outside
    const wood = surfaceMat('planks', 0xb08a5c), stud = new THREE.MeshStandardMaterial({ color: 0x2a2623, roughness: 0.5, metalness: 0.8 });
    for (const { L, alongX, len, th } of plan.arches) {
      if (len < 2.9 || L.kind !== 'tiles') continue;
      const mx = (L.minX + L.maxX) / 2, mz = (L.minZ + L.maxZ) / 2, lw = len / 2 - 0.05, H = L.minY - 0.5;
      const side = (alongX ? Math.sign(mz - cz) : Math.sign(mx - cx)) || 1; // the face away from the middle of the map
      for (const s of [-1, 1]) {
        const o = s * (len / 2 + lw / 2 + 0.04), off = side * (th / 2 + 0.06);
        const leaf = new THREE.BoxGeometry(alongX ? lw : 0.07, H, alongX ? 0.07 : lw).translate(mx + (alongX ? o : off), H / 2 + 0.03, mz + (alongX ? off : o));
        put(metres(leaf, 1.4), wood);
        for (const fy of [0.18, 0.5, 0.82]) {
          const band = new THREE.BoxGeometry(alongX ? lw : 0.03, 0.09, alongX ? 0.03 : lw).translate(mx + (alongX ? o : off + side * 0.045), H * fy, mz + (alongX ? off + side * 0.045 : o));
          put(band.toNonIndexed(), stud);
          for (let i = 0; i < 5; i++) { const q = o + (i / 4 - 0.5) * (lw - 0.25); put(new THREE.SphereGeometry(0.035, 6, 4).translate(mx + (alongX ? q : off + side * 0.06), H * fy, mz + (alongX ? off + side * 0.06 : q)).toNonIndexed(), stud); }
        }
      }
    }
  }

  for (const [mat, list] of groups) {
    for (const g of list) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    for (const g of list) if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
}

// Stones lying about on open ground: small, so nothing has to stop at them. One instanced mesh.
export function scatterStones(scene, MAP, { rnd, low = false }) {
  const cfg = { desert: { n: 420, color: 0xb89a72 }, fort: { n: 260, color: 0x8a8d8f }, villa: { n: 90, color: 0xa9a59a } }[MAP.id];
  if (!cfg) return;
  const geo = new THREE.IcosahedronGeometry(1, 1), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 0.78 + 0.44 * hash(p.getX(i), p.getY(i), p.getZ(i)); p.setXYZ(i, p.getX(i) * k, Math.max(-0.25, p.getY(i) * k * 0.62), p.getZ(i) * k); }
  geo.computeVertexNormals();
  const n = low ? Math.round(cfg.n * 0.45) : cfg.n, b = MAP.bounds;
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: cfg.color, roughness: 0.95, userData: { look: 'world' } }), n);
  const solid = MAP.boxes.filter((o) => !o.tree && o.maxY > -0.5 && o.minY < 2.5), ground = MAP.boxes.filter((o) => o.ground);
  const paved = MAP.deco.filter((d) => !d.water);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  let k = 0;
  for (let tries = 0; k < n && tries < n * 12; tries++) {
    const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
    const g = ground.find((o) => x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ && Math.abs(o.maxY) < 0.02);
    if (!g || (MAP.id !== 'fort' && paved.some((d) => x > d.minX - 0.2 && x < d.maxX + 0.2 && z > d.minZ - 0.2 && z < d.maxZ + 0.2))) continue;
    if (solid.some((o) => !o.ground && x > o.minX - 0.25 && x < o.maxX + 0.25 && z > o.minZ - 0.25 && z < o.maxZ + 0.25)) continue;
    // mostly pebbles, here and there a stone the size of a boot; more of them near walls
    const s = rnd() < 0.12 ? 0.11 + rnd() * 0.09 : 0.03 + rnd() * 0.06;
    e.set(rnd() * 0.5, rnd() * 6.28, rnd() * 0.5); q.setFromEuler(e);
    M.compose(new THREE.Vector3(x, s * 0.2, z), q, new THREE.Vector3(s * (0.8 + rnd() * 0.6), s, s * (0.8 + rnd() * 0.6)));
    mesh.setMatrixAt(k, M); mesh.setColorAt(k, col.setScalar(0.7 + rnd() * 0.5)); k++;
  }
  mesh.count = k; mesh.receiveShadow = true; mesh.castShadow = !low;
  scene.add(mesh);
}
