// Player characters: smooth lofted bodies, sculpted faces and layered clothes.
// Two looks, one per side: a street gang (team 0) and police officers (team 1).
// Face, skin tone, hair and clothes vary from player to player on both sides.
// Forward is -z; the hips are at y = 0.9 and the head centre at 1.67 (matches the hitboxes).
import * as THREE from 'three';
import { mesh, rbox as rboxFine, box, bakeNode, SOLDIER, atlasify, indexed, remoteGrips, MAT, HAND_MATS } from './models.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;
// Light versions of the basic shapes: a whole crowd of these is drawn every frame
const rbox = (w, h, d, mat, x, y, z, r) => rboxFine(w, h, d, mat, x, y, z, r, 1);
const sph = (r, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
  const m = mesh(new THREE.SphereGeometry(r, r > 0.03 ? 12 : 8, r > 0.03 ? 9 : 6), mat, x, y, z); m.scale.set(sx, sy, sz); return m;
};
const caps = (r, len, mat, x = 0, y = 0, z = 0) => mesh(new THREE.CapsuleGeometry(r, len, 2, 7), mat, x, y, z);
const cyl = (r, r2, len, mat, x, y, z) => mesh(new THREE.CylinderGeometry(r2, r, len, 10), mat, x, y, z);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// Cloth, skin and gear colours; `region` picks the part of the shared texture atlas
const mats = new Map();
function M(color, region = 'cloth') {
  const k = `${color}|${region}`;
  if (!mats.has(k)) {
    const m = new THREE.MeshStandardMaterial({ color });
    m.userData.region = region;
    mats.set(k, m);
  }
  return mats.get(k);
}
const plain = (color) => M(color, 'plain');

// ---------------- geometry ----------------
// Indexed grid (rows x cols) to geometry; smooth normals, also across the seam of closed tubes
function gridGeo(pos, uv, col, rows, cols, closed) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const idx = [];
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) {
    const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  g.setIndex(idx);
  g.computeVertexNormals();
  if (closed) {
    const n = g.attributes.normal, v = new THREE.Vector3();
    for (let i = 0; i < rows; i++) {
      const a = i * cols, b = a + cols - 1;
      v.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}
// Smooth tube through cross-sections listed bottom to top: [y, halfWidth, front, back, x, z].
// a0..a1 leaves a gap (open jacket); angle 0 is the back, PI the front.
// fold(y, a) is the relative relief of creases; it also darkens the valleys.
function loft(keys, { seg = 20, sub = 2, a0 = 0, a1 = PI * 2, pow = 0.9, fold = null } = {}) {
  const pos = [], uv = [], col = [];
  const n = (keys.length - 1) * sub, y0 = keys[0][0], y1 = keys[keys.length - 1][0];
  const at = (i, k) => keys[Math.min(keys.length - 1, Math.max(0, i))][k] ?? 0;
  const S = (v) => Math.sign(v) * Math.abs(v) ** pow;
  for (let r = 0; r <= n; r++) {
    const i = Math.min(keys.length - 2, Math.floor(r / sub)), t = r / sub - i;
    const c = [];
    for (let k = 0; k < 6; k++) {
      const p0 = at(i - 1, k), p1 = at(i, k), p2 = at(i + 1, k), p3 = at(i + 2, k);
      let v = 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3);
      if (k < 4) v = Math.min(Math.max(v, Math.min(p1, p2) - 0.004), Math.max(p1, p2) + 0.004);
      c.push(k > 0 && k < 4 ? Math.max(0.0005, v) : v);
    }
    for (let j = 0; j <= seg; j++) {
      const a = a0 + (a1 - a0) * (j / seg);
      const f = fold ? fold(c[0], a) : 0, m = 1 + f;
      const ca = Math.cos(a);
      pos.push(c[4] + S(Math.sin(a)) * c[1] * m, c[0], c[5] + S(ca) * (ca < 0 ? c[2] : c[3]) * m);
      uv.push((a - a0) / (a1 - a0), (c[0] - y0) / (y1 - y0));
      const s = Math.min(1.15, Math.max(0.6, 1 + f * 7));
      col.push(s, s, s);
    }
  }
  return gridGeo(pos, uv, col, n + 1, seg + 1, a1 - a0 > 6.28);
}
const creases = (amp, freq = 26, n = 3, ph = 0) => (y, a) =>
  amp * (Math.sin(y * freq + Math.sin(a * n + ph) * 1.6 + ph) * 0.6 + Math.sin(y * freq * 2.1 + a * (n + 2) + ph * 2) * 0.4);
const add = (g, geo, mat, x = 0, y = 0, z = 0) => { const m = mesh(geo, mat, x, y, z); g.add(m); return m; };

// ---------------- head ----------------
// Maps a direction to a point on the head. Features are added to the front in metres.
function headPoint(dx, dy, dz, F, out) {
  const low = smooth(0.05, -0.95, dy);
  const y = dy * 0.117;
  const x = dx * 0.078 * F.width * (1 - (F.f ? 0.32 : 0.2) * low) * (1 - 0.05 * smooth(0.2, 0.7, dy));
  let z = dz * 0.096;
  if (dz > 0) z *= 1.06 - 0.4 * low; else z *= 1 + 0.06 * low;
  const ax = Math.abs(x);
  if (dz < 0) {
    const g = (cx, cy, sx, sy) => Math.exp(-(((ax - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
    const d = 0.011 * g(0, 0.004, 0.008, 0.022) + 0.019 * F.nose * g(0, -0.021, 0.011, 0.011)
      + 0.007 * F.nose * g(0.0125, -0.026, 0.006, 0.0065)
      + (F.f ? 0.0025 : 0.005) * g(0.028, 0.034, 0.018, 0.008)
      - 0.0085 * g(0.031, 0.014, 0.0135, 0.0095)
      + 0.0035 * g(0.045, -0.014, 0.014, 0.016)
      + 0.0055 * F.lips * g(0, -0.0545, 0.021, 0.0075) - 0.003 * g(0, -0.055, 0.02, 0.0016)
      - 0.0025 * g(0, -0.07, 0.018, 0.006)
      + (F.f ? 0.004 : 0.008) * g(0, -0.09, 0.018, 0.012);
    z -= d * smooth(0, 0.35, -dz);
  }
  return out.set(x, y, z);
}
const tmpP = new THREE.Vector3();
// Whole head surface; more columns on the face than on the back.
// offset(p, dir) pushes it outwards: hair, hats and beards are shells of the same head.
function headShell(F, cols, rows, offset, paint) {
  const pos = [], uv = [], col = [];
  const d = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i <= rows; i++) {
    const th = PI * (1 - i / rows), dy = Math.cos(th), s = Math.sin(th);
    for (let j = 0; j <= cols; j++) {
      const t = j / cols, a = 2 * PI * t + (offset ? 0.3 : 0.62) * Math.sin(2 * PI * t);
      d.set(Math.sin(a) * s, dy, Math.cos(a) * s);
      headPoint(d.x, d.y, d.z, F, tmpP);
      c.setRGB(1, 1, 1);
      const o = offset ? offset(tmpP, d) : 0;
      if (paint) paint(tmpP, d, c, o);
      tmpP.addScaledVector(d, o);
      pos.push(tmpP.x, tmpP.y, tmpP.z); uv.push(t, i / rows); col.push(c.r, c.g, c.b);
    }
  }
  return gridGeo(pos, uv, col, rows + 1, cols + 1, true);
}
// z of the face surface at x, y
function faceZ(x, y, F) {
  const dy = y / 0.117, low = smooth(0.05, -0.95, dy);
  const dx = x / (0.078 * F.width * (1 - (F.f ? 0.32 : 0.2) * low) * (1 - 0.05 * smooth(0.2, 0.7, dy)));
  return headPoint(dx, dy, -Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy)), F, new THREE.Vector3()).z;
}
// 1 where hair grows: hairline on the forehead, round the ears, down to the nape
function hairMask(p) {
  const line = p.z < -0.02 ? 0.058 - 0.05 * smooth(-0.05, -0.02, p.z) : 0.008 - 0.065 * smooth(0, 0.05, p.z);
  return smooth(line - 0.005, line + 0.005, p.y);
}
const hidden = -0.006; // shells dive under the skin outside their area

function hairOf(head, style, F, hair) {
  const shell = (off) => add(head, headShell(F, 26, 18, (p, d) => { const m = hairMask(p); return hidden + (off(p, d) - hidden) * m; },
    (p, d, c, o) => c.multiplyScalar(0.75 + Math.min(0.5, Math.max(0, o) * 22))), hair);
  if (style === 'short') shell((p) => 0.005 + 0.006 * smooth(0.03, 0.09, p.y));
  else if (style === 'fade') shell((p) => 0.001 + 0.009 * smooth(0.035, 0.07, p.y));
  else if (style === 'afro') shell((p, d) => 0.034 + 0.004 * Math.sin(d.x * 23) * Math.sin(d.y * 19) * Math.sin(d.z * 21));
  else if (style === 'rows') shell((p) => 0.002 + 0.006 * Math.abs(Math.sin(p.x * 190)));
  else if (style === 'part') shell((p) => 0.008 + 0.01 * smooth(0.04, 0.1, p.y) * (p.x > -0.025 ? 1 : 0.4));
  else if (style === 'pony' || style === 'bun' || style === 'braids') {
    shell((p) => 0.006 + (style === 'braids' ? 0.004 * Math.abs(Math.sin(p.x * 190)) : 0));
    if (style === 'bun') head.add(sph(0.036, hair, 0, -0.005, 0.118, 1, 1, 0.85));
    else if (style === 'pony') {
      add(head, loft([[-0.2, 0.004, 0.004, 0.004, 0, 0.12], [-0.13, 0.019, 0.016, 0.016, 0, 0.13], [-0.04, 0.026, 0.02, 0.022, 0, 0.128], [0.03, 0.017, 0.016, 0.016, 0, 0.11], [0.05, 0.004, 0.004, 0.004, 0, 0.1]], { seg: 10 }), hair);
    } else for (const s of [-1, 0, 1]) for (let i = 0; i < 7; i++) head.add(sph(0.0135 - i * 0.0007, hair, s * 0.035, -0.02 - i * 0.026, 0.1 + i * 0.004, 1, 1.15, 1));
  }
}
function beardOf(head, F, hair, full) {
  add(head, headShell(F, 34, 22, (p) => {
    const ax = Math.abs(p.x);
    const jaw = full ? smooth(-0.03, -0.045, p.y - ax * 0.35) * smooth(0.03, 0.005, p.z) : smooth(0.032, 0.024, ax) * smooth(-0.066, -0.074, p.y) * smooth(0, -0.03, p.z);
    const lip = smooth(0.029, 0.024, ax) * smooth(-0.036, -0.04, p.y) * smooth(0, -0.03, p.z);
    const mouth = smooth(0.024, 0.02, ax) * smooth(-0.044, -0.047, p.y) * smooth(-0.066, -0.063, p.y);
    const m = Math.max(jaw, lip) * (1 - mouth);
    return hidden + (0.005 - hidden) * m;
  }), hair);
}
// Curved cap peak, both faces
function brimGeo(width, len, y, drop, curve) {
  const geos = [];
  for (const flip of [1, -1]) {
    const pos = [], uv = [], R = 4, Cn = 12;
    for (let i = 0; i <= R; i++) for (let j = 0; j <= Cn; j++) {
      const t = (j / Cn * 2 - 1) * flip, s = i / R;
      pos.push(t * width, y - curve * t * t - drop * s - (flip < 0 ? 0.004 : 0), -0.092 * Math.sqrt(1 - 0.72 * t * t) - len * s * Math.sqrt(Math.max(0, 1 - t ** 4)));
      uv.push(j / Cn, s);
    }
    geos.push(gridGeo(pos, uv, new Array((R + 1) * (Cn + 1) * 3).fill(flip > 0 ? 1 : 0.5), R + 1, Cn + 1, false));
  }
  return mergeGeometries(geos);
}
// Text plates face forward (dir 1) or back (dir -1)
function plate(g, region, w, h, x, y, z, dir = 1, tilt = 0) {
  const m = add(g, new THREE.PlaneGeometry(w, h), M(0xffffff, region), x, y, z);
  m.rotation.order = 'YXZ';
  if (dir > 0) m.rotation.y = PI;
  m.rotation.x = tilt;
  return m;
}
function badge(g, x, y, z, r = 0.02) {
  const m = add(g, new THREE.CylinderGeometry(r, r * 0.7, 0.006, 7), plain(0xe0b64a), x, y, z);
  m.rotation.x = PI / 2;
  g.add(sph(r * 0.45, plain(0xf6dc8a), x, y, z - 0.003, 1, 1, 0.4));
}

const HATS = {
  snapback(head, F, accent, back) {
    const g = new THREE.Group(); head.add(g);
    add(g, headShell({ ...F, nose: 0 }, 24, 16, (p) => hidden + (0.014 + 0.012 * smooth(0.05, 0.1, p.y) - hidden) * smooth(0.038, 0.046, p.y)), M(0x1d1d20));
    add(g, brimGeo(0.072, 0.068, 0.05, 0.004, 0.006), accent);
    g.add(sph(0.007, accent, 0, 0.142, 0));
    if (back) g.rotation.y = PI; else g.add(rbox(0.045, 0.028, 0.01, accent, 0, 0.078, -0.103, 0.004));
  },
  bandana(head, F, accent) {
    add(head, headShell({ ...F, nose: 0 }, 24, 16, (p) => hidden + (0.008 - hidden) * smooth(0.046, 0.052, p.y - smooth(-0.04, 0.09, p.z) * -0.035)), accent);
    head.add(sph(0.014, accent, 0, 0.012, 0.112));
    for (const s of [-1, 1]) { const t = rbox(0.024, 0.09, 0.006, accent, s * 0.02, -0.035, 0.118, 0.002); t.rotation.set(-0.15, 0, s * 0.25); head.add(t); }
  },
  beanie(head, F, accent) {
    const knit = M(0x34363b);
    add(head, headShell({ ...F, nose: 0 }, 26, 16, (p) => hidden + (0.015 + 0.008 * smooth(0.07, 0.117, p.y) - hidden) * smooth(0.03, 0.04, p.y + p.z * 0.2)), knit);
    add(head, loft([[0.03, 0.084, 0.102, 0.112], [0.036, 0.092, 0.11, 0.119], [0.062, 0.092, 0.109, 0.119], [0.068, 0.084, 0.1, 0.112]], { seg: 28, pow: 1 }), knit);
    head.add(rbox(0.026, 0.018, 0.006, accent, 0.03, 0.049, -0.105, 0.002));
  },
  peaked(head, F, accent) { // eight-point patrol cap
    const navy = M(0x18223a);
    add(head, loft([[0.04, 0.083, 0.1, 0.11], [0.052, 0.085, 0.103, 0.112], [0.078, 0.086, 0.106, 0.112]], { seg: 24, pow: 1 }), plain(0x0c0f16));
    add(head, loft([[0.076, 0.086, 0.106, 0.112], [0.1, 0.104, 0.128, 0.124], [0.126, 0.117, 0.14, 0.13], [0.134, 0.108, 0.128, 0.12], [0.138, 0.05, 0.06, 0.055], [0.139, 0.001, 0.001, 0.001]], { seg: 32, pow: 1, fold: (y, a) => 0.02 * Math.cos(a * 8) * smooth(0.09, 0.12, y) }), navy);
    add(head, brimGeo(0.07, 0.05, 0.048, 0.02, 0.012), plain(0x07080b));
    badge(head, 0, 0.098, -0.132, 0.017);
    head.add(box(0.12, 0.005, 0.004, plain(0xc9a24a), 0, 0.056, -0.1));
  },
  ball(head, F) {
    const navy = M(0x18223a);
    add(head, headShell({ ...F, nose: 0 }, 24, 16, (p) => hidden + (0.013 + 0.007 * smooth(0.05, 0.1, p.y) - hidden) * smooth(0.036, 0.044, p.y)), navy);
    add(head, brimGeo(0.07, 0.066, 0.05, 0.012, 0.016), navy);
    plate(head, 'police', 0.085, 0.024, 0, 0.079, -0.107, 1, 0.22);
  },
  helmet(head, F) {
    const m = plain(0x1a1d24);
    add(head, headShell({ ...F, nose: 0 }, 24, 16, (p) => hidden + (0.026 - hidden) * smooth(0.034, 0.042, p.y + smooth(-0.04, 0.05, p.z) * 0.055)), m);
    add(head, loft([[0.062, 0.094, 0.111, 0.1], [0.066, 0.1, 0.126, 0.1], [0.094, 0.096, 0.12, 0.1], [0.098, 0.086, 0.098, 0.1]], { seg: 20, pow: 1, a0: PI * 0.62, a1: PI * 1.38 }), plain(0x3a4c5e)); // goggles pushed up
    for (const s of [-1, 1]) { const t = rbox(0.008, 0.11, 0.014, plain(0x111216), s * 0.077, -0.05, -0.02, 0.003); t.rotation.set(-0.25, 0, s * 0.2); head.add(t); }
    plate(head, 'police', 0.1, 0.028, 0, 0.056, 0.134, -1, -0.1);
  },
};

const TONES = [0xe6b795, 0x6b4630, 0xc08a62, 0x8d5d3f, 0xd7a27c, 0x4f3324];
const HAIRS = [0x2a1c14, 0x15110f, 0x4a3020, 0x1b1512, 0x7a5630, 0x120f0e];

// Everything that differs between players; the same id always looks the same
export function lookOf(id, skin, side) {
  const f = skin === 'f', n = Math.abs(id | 0) % LOOKS, v = (n >> 1) % 4;
  const tone = TONES[(n * 5 + (n >> 2)) % TONES.length];
  const L = { f, side, v, tone, tone2: n, hair: HAIRS[(n * 5 + (n >> 2)) % HAIRS.length], sh: f ? 0.163 : 0.194, r: f ? 0.046 : 0.058 };
  if (side === 1) {
    Object.assign(L, {
      top: 0x1c2945, region: 'cloth', sleeves: v === 0 || v === 3 ? 'short' : 'long', gloves: v === 2,
      vest: v !== 0, hat: ['peaked', 'ball', 'helmet', null][v], pants: 0x161d2e, pantsRegion: 'cloth', shoes: 0x0d0e11,
      style: f ? ['bun', 'pony', 'bun', 'pony'][v] : ['short', 'fade', 'short', 'part'][v], glasses: v === 3, beard: !f && v === 1 ? 'goatee' : null,
    });
  } else {
    const pick = (a) => a[(n >> 3) % a.length];
    Object.assign(L, {
      top: [pick([0x7c2a2c, 0x50555c, 0x3f4a36]), pick([0xa83a34, 0x4a6a8a, 0x6a8a52]), pick([0x202024, 0x4a2f1e, 0x2d3524]), pick([0xe6e2d8, 0x232327, 0x9a7a3a])][v],
      region: v === 1 ? 'plaid' : 'cloth', sleeves: v === 3 ? 'short' : 'long', gloves: false, open: [0.42, 0.75, 0.5, 0][v],
      hat: [(n >> 3) & 1 ? 'snapback' : 'snapbackBack', 'bandana', 'beanie', null][v],
      pants: [0x5a7396, 0xa08c68, 0x2c3442, 0x46597a][v], pantsRegion: v === 1 ? 'cloth' : 'jeans', shoes: [0xe9e7e2, 0xb8b2a6, 0xe9e7e2, 0xb23a36][v],
      style: f ? ['braids', 'pony', 'braids', 'afro'][v] : ['fade', 'short', 'fade', ['afro', 'rows'][(n >> 3) & 1]][v],
      glasses: v === 3, beard: f ? null : ['goatee', 'full', null, 'full'][v],
    });
  }
  return L;
}

function buildHead(torso, L, accent) {
  const head = new THREE.Group(); head.position.y = 0.772; head.scale.setScalar(L.f ? 1.04 : 1.07);
  torso.add(head);
  const q = L.tone2;
  const F = { f: L.f, width: 0.96 + (q % 3) * 0.035, nose: (L.f ? 0.8 : 1) * (0.9 + (q % 5) * 0.06), lips: (L.f ? 1.25 : 1) * (0.9 + (q % 4) * 0.12) };
  const skin = plain(L.tone), hair = M(L.hair), dark = plain(0x0e0b0a);
  const lip = new THREE.Color(L.f ? 0xb04a52 : 0x9c5a50).lerp(new THREE.Color(L.tone), L.f ? 0.25 : 0.6);
  const toneC = new THREE.Color(L.tone);
  add(head, headShell(F, 40, 32, null, (p, d, c) => {
    if (d.z > 0.1) return;
    const ax = Math.abs(p.x), g = (cx, cy, sx, sy) => Math.exp(-(((ax - cx) / sx) ** 2) - ((p.y - cy) / sy) ** 2);
    // blush on cheeks and nose, shade in the eye sockets and under the lip
    const red = 0.12 * g(0.042, -0.02, 0.02, 0.016) + 0.14 * g(0, -0.022, 0.014, 0.012);
    const shade = 1 - 0.3 * g(0.031, 0.015, 0.017, 0.012) - 0.12 * g(0, -0.07, 0.02, 0.006) - 0.35 * g(0.007, -0.034, 0.005, 0.003);
    c.setRGB(shade * (1 + red), shade * (1 - red * 0.5), shade * (1 - red * 0.6));
    const m = g(0, -0.0545, 0.0235, 0.0078), k = smooth(0.35, 0.6, m);
    if (k > 0) { c.r += (lip.r / toneC.r - c.r) * k; c.g += (lip.g / toneC.g - c.g) * k; c.b += (lip.b / toneC.b - c.b) * k; }
    const line = g(0, -0.055, 0.021, 0.0018); c.multiplyScalar(1 - 0.55 * line);
    if (!L.f && L.beard !== 'full') c.multiplyScalar(1 - 0.13 * smooth(-0.035, -0.06, p.y) * (1 - k)); // shaved shadow
  }), skin);
  for (const s of [-1, 1]) {
    const ex = s * 0.031, ey = 0.0135, ez = faceZ(ex, ey, F) + 0.0072;
    head.add(sph(0.0118, plain(0xe9e4dc), ex, ey, ez));
    head.add(sph(0.0058, plain([0x3a2414, 0x2a1a10, 0x4a6a7a][q % 3]), ex, ey, ez - 0.0075, 1, 1, 0.85));
    head.add(sph(0.003, dark, ex, ey, ez - 0.0108, 1, 1, 0.8));
    // eyelids: upper and lower skin caps, a lash line
    const lid = add(head, new THREE.SphereGeometry(0.0134, 12, 4, 0, PI * 2, 0, 0.98), skin, ex, ey, ez); lid.rotation.x = -0.12;
    const low = add(head, new THREE.SphereGeometry(0.0131, 12, 4, 0, PI * 2, 2.2, 0.9), skin, ex, ey, ez); low.rotation.x = 0.1;
    const lash = add(head, new THREE.TorusGeometry(0.0114, L.f ? 0.0013 : 0.0008, 4, 10, PI), dark, ex, ey + 0.0066, ez); lash.rotation.x = -PI / 2 - 0.12;
    // eyebrow: a thin strip following the brow
    const bp = [0.015, 0.024, 0.034, 0.044].map((x, i) => { const y = 0.0315 + [0, 0.003, 0.0045, 0.0005][i]; return new THREE.Vector3(s * x, y, faceZ(s * x, y, F) + 0.0004); });
    const brow = add(head, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bp), 8, L.f ? 0.0017 : 0.0029, 5), hair); brow.castShadow = false;
    // ears
    const ear = sph(0.022, skin, s * 0.078 * F.width, -0.002, 0.01, 0.35, 1.3, 0.8); ear.rotation.y = s * 0.35; head.add(ear);
    head.add(sph(0.012, plain(new THREE.Color(L.tone).multiplyScalar(0.6).getHex()), s * 0.0835 * F.width, 0.002, 0.005, 0.25, 1.2, 0.8));
    if (L.f && L.side === 0) { const h = add(head, new THREE.TorusGeometry(0.018, 0.002, 6, 16), plain(0xe0b64a), s * 0.083 * F.width, -0.046, 0.01); h.rotation.y = PI / 2; }
  }
  if (L.style) hairOf(head, L.hat === 'helmet' || L.hat === 'beanie' ? (L.f ? L.style : 'fade') : L.style, F, hair);
  if (L.beard) beardOf(head, F, hair, L.beard === 'full');
  if (L.glasses) {
    for (const s of [-1, 1]) {
      const l = rbox(0.046, 0.032, 0.008, dark, s * 0.029, 0.012, -0.107, 0.004); l.rotation.y = -s * 0.2; head.add(l);
      const t = rbox(0.004, 0.006, 0.1, dark, s * 0.071 * F.width, 0.016, -0.048, 0.0015); t.rotation.y = s * 0.22; head.add(t);
    }
    head.add(rbox(0.02, 0.005, 0.006, dark, 0, 0.018, -0.112, 0.002));
  }
  if (L.hat === 'snapbackBack') HATS.snapback(head, F, accent, true);
  else if (L.hat) HATS[L.hat](head, F, accent);
  add(torso, loft([[0.54, 0.075, 0.06, 0.08, 0, 0.012], [0.59, L.f ? 0.047 : 0.06, 0.052, 0.06, 0, 0.012], [0.65, L.f ? 0.043 : 0.056, 0.048, 0.055, 0, 0.012], [0.72, L.f ? 0.046 : 0.058, 0.045, 0.055, 0, 0.018]], { seg: 16 }), skin);
  return head;
}

// Torso cross-sections from the hem to the collar; `grow` puffs up outer layers
function torsoKeys(f, grow = 0, hem = 0.02, collar = 0.6) {
  const K = f ? [
    [-0.02, 0.172, 0.106, 0.128], [0.06, 0.158, 0.1, 0.115], [0.17, 0.13, 0.092, 0.093], [0.27, 0.142, 0.108, 0.098],
    [0.36, 0.158, 0.138, 0.106], [0.44, 0.163, 0.118, 0.11], [0.51, 0.166, 0.09, 0.105], [0.555, 0.126, 0.068, 0.09], [0.59, 0.068, 0.05, 0.072], [0.61, 0.056, 0.044, 0.062],
  ] : [
    [-0.02, 0.176, 0.12, 0.128], [0.06, 0.172, 0.124, 0.12], [0.17, 0.176, 0.132, 0.116], [0.27, 0.188, 0.131, 0.121],
    [0.37, 0.202, 0.138, 0.128], [0.45, 0.212, 0.13, 0.13], [0.515, 0.206, 0.102, 0.124], [0.56, 0.16, 0.08, 0.106], [0.595, 0.094, 0.062, 0.084], [0.615, 0.068, 0.054, 0.074],
  ];
  return K.filter((k) => k[0] >= hem - 0.001 && k[0] <= collar + 0.001).map(([y, w, a, b]) => [y, w + grow, a + grow, b + grow, 0, 0]);
}

function dressGang(torso, L, accent) {
  const top = M(L.top, L.region), under = M(0xe8e6e0);
  const gold = plain(0xe0b64a);
  if (L.open) {
    // T-shirt below, jacket or shirt left open in front
    add(torso, loft(torsoKeys(L.f, 0, L.f ? 0.06 : -0.02), { seg: 26, fold: creases(0.008, 30) }), L.f ? M(0x1d1d20) : under);
    const bomber = L.v === 2 || L.f;
    const keys = torsoKeys(L.f, 0.016, bomber ? 0.06 : -0.02, 0.6);
    if (bomber) keys.unshift([0.03, keys[0][1] - 0.012, keys[0][2] - 0.01, keys[0][3] - 0.01]);
    else keys.unshift([-0.1, keys[0][1] + 0.034, keys[0][2] + 0.034, keys[0][3] + 0.026]);
    const g = L.open;
    add(torso, loft(keys, { seg: 30, sub: 3, a0: -PI + g, a1: PI - g, pow: 0.76, fold: creases(bomber ? 0.018 : 0.013, 24, 3, L.tone2) }), top);
    // front edges so the cloth has thickness
    for (const s of [-1, 1]) {
      const pts = keys.filter((k) => k[0] < 0.58).map((k) => {
        const a = PI - g, S = (v) => Math.sign(v) * Math.abs(v) ** 0.76;
        return new THREE.Vector3(s * S(Math.sin(a)) * k[1], k[0], S(Math.cos(a)) * k[2]);
      });
      add(torso, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.0075, 6), L.v === 2 ? plain(0x9a9a9c) : top);
    }
    if (L.v === 0) { // hood resting on the back, drawstrings
      const hood = add(torso, new THREE.TorusGeometry(0.082, 0.036, 10, 20), top, 0, 0.575, 0.045); hood.scale.set(1.12, 1, 0.8); hood.rotation.x = PI / 2 - 0.45;
      torso.add(sph(0.075, top, 0, 0.53, 0.12, 1.15, 1, 0.55));
      for (const s of [-1, 1]) torso.add(caps(0.0035, 0.11, under, s * 0.066, 0.45, -0.152));
    } else if (L.v === 1) { // shirt collar
      for (const s of [-1, 1]) { const c = rbox(0.07, 0.04, 0.012, top, s * 0.062, 0.585, -0.055, 0.004); c.rotation.set(-0.5, s * 0.8, s * 0.35); torso.add(c); }
    } else { // ribbed bomber collar
      const c = add(torso, new THREE.TorusGeometry(0.07, 0.017, 8, 20), top, 0, 0.598, 0.012); c.rotation.x = PI / 2 - 0.2; c.scale.set(1.05, 1, 1.3);
    }
  } else {
    const keys = torsoKeys(L.f, 0.008, -0.02, 0.6);
    keys.unshift([-0.08, keys[0][1] + 0.036, keys[0][2] + 0.032, keys[0][3] + 0.026]);
    add(torso, loft(keys, { seg: 28, sub: 3, pow: 0.78, fold: creases(0.014, 22, 3, L.tone2) }), top);
    torso.add(rbox(0.1, 0.07, 0.01, accent, 0, 0.4, L.f ? -0.144 : -0.146, 0.004)); // print on the tee
  }
  // gold chain with a pendant
  const drop = L.f ? 0.06 : 0.1, pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12 * 2 - 1;
    pts.push(new THREE.Vector3(t * 0.066, 0.585 - drop * (1 - t * t), -0.048 - (L.f ? 0.06 : 0.085) * Math.sqrt(1 - t * t)));
  }
  add(torso, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, L.f ? 0.003 : 0.0048, 5), gold);
  torso.add(rbox(0.022, 0.028, 0.007, gold, 0, 0.57 - drop, L.f ? -0.11 : -0.137, 0.003));
}

function dressPolice(torso, L, accent) {
  const shirt = M(L.top), black = M(0x14161b), metal = plain(0xb9bec6);
  add(torso, loft(torsoKeys(L.f, 0.005, -0.02, 0.6), { seg: 28, sub: 3, fold: creases(0.009, 24, 3, L.tone2) }), shirt);
  for (const s of [-1, 1]) { // collar and epaulettes
    const c = rbox(0.062, 0.036, 0.01, shirt, s * 0.04, 0.592, -0.062, 0.003); c.rotation.set(-0.45, s * 0.6, s * 0.4); torso.add(c);
    const e = rbox(0.08, 0.008, 0.036, black, s * L.sh * 0.66, 0.563, 0.01, 0.003); e.rotation.z = -s * 0.42; torso.add(e);
  }
  // duty belt: buckle, holster, pouches, cuffs, torch
  const K = torsoKeys(L.f)[0], bw = K[1] + 0.012, bf = K[2] + 0.012, bb = K[3] + 0.012;
  add(torso, loft([[-0.005, bw, bf, bb], [0.001, bw + 0.005, bf + 0.005, bb + 0.005], [0.041, bw + 0.003, bf + 0.004, bb + 0.004], [0.046, bw - 0.003, bf - 0.002, bb - 0.002]], { seg: 24, sub: 2 }), black);
  torso.add(rbox(0.045, 0.036, 0.01, metal, 0, 0.022, -bf - 0.006, 0.004));
  torso.add(rbox(0.04, 0.14, 0.07, black, bw + 0.02, -0.035, 0.0, 0.012));       // holster
  torso.add(rbox(0.022, 0.05, 0.035, plain(0x24262b), bw + 0.02, 0.055, 0.01, 0.008)); // pistol grip
  for (const x of [-0.07, -0.115]) torso.add(rbox(0.034, 0.07, 0.03, black, x, 0.018, -bf * 0.93, 0.008));
  torso.add(rbox(0.06, 0.062, 0.03, black, 0.075, 0.015, bb, 0.01));
  torso.add(cyl(0.013, 0.013, 0.13, black, -bw - 0.012, -0.02, 0.03, 'y'));
  torso.add(rbox(0.036, 0.09, 0.05, black, -bw - 0.008, 0.02, -0.04, 0.01));       // radio
  if (L.vest) {
    const g = L.f ? 0.024 : 0.026;
    const keys = torsoKeys(L.f, g, 0.17, 0.515).map((k) => (k[0] > 0.44 ? [k[0], k[1] - (k[0] - 0.44) * 0.6, k[2], k[3], 0, 0] : k));
    const K0 = keys[0], Kn = keys[keys.length - 1];
    keys.unshift([0.125, K0[1], K0[2], K0[3]], [0.12, K0[1] - 0.015, K0[2] - 0.015, K0[3] - 0.015]); keys.sort((a, b) => a[0] - b[0]);
    keys.push([0.52, Kn[1] - 0.04, Kn[2] - 0.02, Kn[3] - 0.02]);
    add(torso, loft(keys, { seg: 28, sub: 3, pow: 0.78 }), black);
    for (const s of [-1, 1]) { const t = rbox(0.055, 0.016, 0.2, black, s * 0.095, 0.545, 0.006, 0.006); t.rotation.z = -s * 0.3; torso.add(t); }
    const fz = -(L.f ? 0.168 : 0.17), bz = L.f ? 0.14 : 0.16;
    torso.add(rbox(0.21, 0.07, 0.012, black, 0, 0.405, fz + 0.004, 0.004));
    plate(torso, 'police', 0.19, 0.053, 0, 0.405, fz - 0.004, 1);
    torso.add(rbox(0.25, 0.085, 0.012, black, 0, 0.42, bz, 0.004));
    plate(torso, 'police', 0.23, 0.064, 0, 0.42, bz + 0.0075, -1);
    for (const x of [-0.085, -0.028, 0.04]) torso.add(rbox(0.048, 0.085, 0.03, M(0x1d2026), x, 0.265, fz + 0.022, 0.008));
    torso.add(rbox(0.026, 0.05, 0.024, plain(0x22252b), 0.1, 0.48, fz + 0.04, 0.006)); // body camera / mic
    torso.add(sph(0.007, accent, 0.1, 0.49, fz + 0.026));
    badge(torso, -0.08, 0.475, fz + (L.f ? 0.034 : 0.024), 0.018);
  } else {
    badge(torso, 0.085, 0.43, -0.139, 0.021);
    torso.add(rbox(0.055, 0.012, 0.005, plain(0xd9dce0), -0.085, 0.44, -0.138, 0.002));  // name plate
    for (const s of [-1, 1]) torso.add(rbox(0.07, 0.06, 0.008, shirt, s * 0.085, 0.375, -0.14, 0.003));
    for (let i = 0; i < 5; i++) torso.add(sph(0.0045, metal, 0, 0.14 + i * 0.085, -(0.129 + (i > 1 ? 0.01 : 0.001)), 1, 1, 0.5));
    const tie = add(torso, loft([[0.2, 0.004, 0.003, 0.003], [0.23, 0.026, 0.004, 0.004], [0.5, 0.014, 0.005, 0.005], [0.57, 0.016, 0.01, 0.01]], { seg: 8 }), plain(0x0b0f1a), 0, 0, -0.138); tie.rotation.x = -0.03;
    torso.add(rbox(0.026, 0.045, 0.02, plain(0x22252b), L.sh * 0.7, 0.515, -0.112, 0.006)); // shoulder mic
  }
}

function shoe(g, L, f) {
  const k = f ? 0.88 : 1, police = L.side === 1;
  const up = plain(L.shoes), sole = plain(police ? 0x08080a : 0xd8d6d0);
  // lofted from heel to toe, then laid flat: "back" becomes up
  const foot = loft([[-0.078, 0.004, 0.003, 0.02], [-0.07, 0.032, 0.02, 0.06], [-0.03, 0.041, 0.02, 0.085], [0.03, 0.042, 0.02, 0.07], [0.09, 0.047, 0.02, 0.045], [0.14, 0.044, 0.02, 0.032], [0.172, 0.026, 0.018, 0.018], [0.18, 0.004, 0.003, 0.003]], { seg: 16, pow: 0.8 });
  const base = loft([[-0.084, 0.008, 0.012, 0.012], [-0.075, 0.037, 0.013, 0.013], [0.03, 0.044, 0.013, 0.013], [0.1, 0.052, 0.013, 0.013], [0.155, 0.042, 0.013, 0.013], [0.186, 0.01, 0.012, 0.012]], { seg: 12, pow: 0.45 });
  for (const geo of [foot, base]) { geo.rotateX(-PI / 2); geo.scale(k, 1, k); }
  add(g, foot, up, 0, -0.415, -0.005); add(g, base, sole, 0, -0.437, -0.005);
  add(g, loft([[-0.4, 0.043 * k, 0.05 * k, 0.052 * k], [-0.34, 0.044 * k, 0.046 * k, 0.05 * k], [police ? -0.24 : -0.31, 0.05 * k, 0.05 * k, 0.056 * k]], { seg: 14 }), up);
  if (!police) for (let i = 0; i < 3; i++) { const l = rbox(0.05 * k, 0.005, 0.009, plain(0xf6f5f2), 0, -0.352 - i * 0.013, -0.05 - i * 0.021, 0.002); l.rotation.x = 0.5; g.add(l); }
}

// Builds legs, torso and head into rig. Returns parts for animation and the look for the arms.
// There are LOOKS different people per side-and-skin pair (even numbers suit side 0, odd side 1,
// but any combination works). Each is built once, then cloned sharing its geometry.
export const LOOKS = 16;
const built = new Map();
export function buildPerson(rig, accentColor, skin, id = 0, side = 0) {
  id %= LOOKS;
  const key = `${skin}|${side}|${id}|${accentColor.getHex()}`;
  if (!built.has(key)) {
    const proto = new THREE.Group();
    const { look } = build(proto, accentColor, skin, id, side);
    built.set(key, { proto, look });
  }
  const { proto, look } = built.get(key), c = proto.clone();
  const [h0, h1, torso] = c.children;
  rig.add(h0, h1, torso);
  const legs = [h0, h1].map((hip, i) => {
    const knee = hip.children.find((o) => !o.isMesh);
    return { hip, knee, foot: knee.children.find((o) => !o.isMesh), side: i ? 1 : -1 };
  });
  return { legs, torso, head: torso.children.find((o) => !o.isMesh), accent: plain(accentColor.getHex()), look };
}
function build(rig, accentColor, skin, id, side) {
  const L = lookOf(id, skin, side), f = L.f;
  const accent = plain(accentColor.getHex());
  const pants = M(L.pants, L.pantsRegion);
  const bag = side === 1 ? 1 : f ? 0.96 : 1.1; // loose jeans on the street side
  const b = (f ? 0.94 : 1.04) * bag;
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * (f ? 0.088 : 0.094), 0.9, 0);
    add(hip, loft([
      [-0.51, 0.02, 0.02, 0.02, 0, 0], [-0.495, 0.056 * b, 0.058 * b, 0.056 * b], [-0.45, 0.064 * b, 0.068 * b, 0.064 * b], [-0.33, 0.068 * b, 0.072 * b, 0.07 * b],
      [-0.18, 0.08 * b, 0.086 * b, 0.084 * b], [-0.06, 0.082, 0.088, 0.096], [0.03, 0.072, 0.078, 0.086], [0.06, 0.05, 0.055, 0.06],
    ], { seg: 18, fold: creases(side === 1 ? 0.011 : 0.018, 34, 2, s + L.tone2) }), pants);
    const knee = new THREE.Group(); knee.position.y = -0.45;
    add(knee, loft([
      [-0.365, 0.05 * b, 0.054 * b, 0.058 * b], [-0.35, 0.062 * b, 0.068 * b, 0.068 * b], [-0.27, 0.058 * b, 0.06 * b, 0.066 * b], [-0.13, 0.062 * b, 0.06 * b, 0.077 * b],
      [-0.02, 0.063 * b, 0.066 * b, 0.066 * b], [0.035, 0.056 * b, 0.058 * b, 0.058 * b], [0.05, 0.02, 0.02, 0.02],
    ], { seg: 18, sub: 3, fold: (y, a) => creases(side === 1 ? 0.012 : 0.02, 40, 2, s)(y, a) * (1 + 2 * smooth(-0.2, -0.33, y)) }), pants);
    const foot = new THREE.Group(); foot.position.y = -0.4; // ankle joint
    const inner = new THREE.Group(); inner.position.y = 0.4; foot.add(inner);
    shoe(inner, L, f); knee.add(foot);
    hip.add(knee); rig.add(hip);
    legs.push({ hip, knee, foot, side: s });
  }
  const torso = new THREE.Group(); torso.position.y = 0.9; rig.add(torso);
  const hw = f ? 0.172 : 0.17;
  add(torso, loft([[-0.11, 0.07, 0.06, 0.07], [-0.075, hw * 0.93, 0.1, 0.118], [-0.01, hw, 0.11, 0.126], [0.05, hw * 0.95, 0.106, 0.114], [0.085, hw * 0.86, 0.1, 0.102]], { seg: 22, fold: creases(0.008, 40) }), pants);
  if (side === 0) {
    add(torso, loft([[0.028, hw * 0.98 + 0.004, 0.113, 0.126], [0.06, hw * 0.95 + 0.004, 0.111, 0.12]], { seg: 20, sub: 1 }), plain(0x2a1a10));
    torso.add(rbox(0.045, 0.032, 0.008, plain(0xd8b04a), 0, 0.045, -0.115, 0.003));
    dressGang(torso, L, accent);
  } else dressPolice(torso, L, accent);
  const head = buildHead(torso, L, accent);
  for (const { hip, knee, foot } of legs) { bakeNode(hip, [knee], { atlas: true }); bakeNode(knee, [foot], { atlas: true }); foot.children[0].position.y = 0.4; bakeNode(foot, [], { atlas: true }); foot.children.filter((o) => !o.isMesh).forEach((o) => foot.remove(o)); }
  bakeNode(torso, [head], { atlas: true }); bakeNode(head, [], { atlas: true }); // the head turns on its own (gait.js)
  return { look: L, head };
}

// ---------------- arms ----------------
// Unit-length limb profiles: y -0.5 at the shoulder / elbow end, +0.5 at the far end
const limb = (rows, amp = 0, ph = 0) => loft(rows.map(([y, r]) => [y, r, r, r]), { seg: 12, fold: amp ? creases(amp, 17, 2, ph) : null, pow: 1 });
const UP_SLEEVE = limb([[-0.66, 0.01], [-0.63, 0.55], [-0.52, 0.98], [-0.3, 1.14], [0.05, 1.08], [0.35, 1.0], [0.52, 0.96], [0.62, 0.6], [0.65, 0.01]], 0.045, 1);
const FO_SLEEVE = limb([[-0.62, 0.01], [-0.58, 0.6], [-0.5, 0.96], [-0.25, 1.1], [0.1, 1.0], [0.32, 0.98], [0.42, 0.86], [0.5, 0.82]], 0.05, 2);
const UP_SKIN = limb([[-0.5, 0.9], [-0.25, 0.98], [0.1, 0.92], [0.4, 0.78], [0.52, 0.76], [0.6, 0.4]]);
const FO_SKIN = limb([[-0.58, 0.4], [-0.5, 0.76], [-0.25, 0.92], [0.1, 0.76], [0.4, 0.55], [0.52, 0.52]]);
const UP_SHORT = limb([[-0.66, 0.01], [-0.63, 0.55], [-0.52, 0.98], [-0.3, 1.14], [-0.05, 1.16], [0.16, 1.22], [0.19, 1.05]], 0.04, 3);

// A closed hand: palm, curled fingers with two joints, thumb. Fingers point along -z.
function handGroup(side, r, mat) {
  const g = new THREE.Group(), k = r / 0.054;
  g.add(rbox(0.04, 0.085, 0.088, mat, side * 0.018, 0, 0.012, 0.018));
  for (let i = 0; i < 4; i++) {
    const y = 0.032 - i * 0.021, l = i === 3 ? 0.8 : 1;
    const a = caps(0.0105, 0.03 * l, mat, side * 0.016, y, -0.04); a.rotation.set(PI / 2, 0, side * 0.35); g.add(a);
    const b = caps(0.0098, 0.026 * l, mat, -side * 0.006, y, -0.058); b.rotation.z = PI / 2; g.add(b);
    const c = caps(0.009, 0.016 * l, mat, -side * 0.026, y, -0.042); c.rotation.x = PI / 2; g.add(c);
  }
  const t = caps(0.0118, 0.036, mat, -side * 0.012, 0.04, -0.012); t.rotation.set(PI / 2 - 0.2, 0, side * 0.5); g.add(t);
  g.scale.setScalar(k);
  return g;
}
export function makeArms(aim, accent, L) {
  const src = new THREE.Group(); src.visible = false; // posed pieces; poseArms merges them
  const out = new THREE.Mesh(new THREE.BufferGeometry(), SOLDIER);
  out.castShadow = out.receiveShadow = true;
  aim.add(src, out);
  const top = M(L.top, L.region), skin = plain(L.tone), short = L.sleeves === 'short';
  const arms = [1, -1].map((side) => {
    const a = {
      side, r: L.r, look: L,
      up: mesh(short ? UP_SKIN : UP_SLEEVE, short ? skin : top), fo: mesh(short ? FO_SKIN : FO_SLEEVE, short ? skin : top),
      extra: short ? mesh(UP_SHORT, top) : null,
      wrist: mesh(FO_SKIN, L.gloves ? plain(0x15161a) : skin),
      band: L.side === 1 ? mesh(new THREE.CylinderGeometry(1, 1, 1, 14, 1, true), accent) : null,
      hand: handGroup(side, L.r, L.gloves ? plain(0x15161a) : skin),
    };
    for (const p of [a.up, a.fo, a.extra, a.wrist, a.band, a.hand]) if (p) src.add(p);
    return a;
  });
  arms.src = src; arms.out = out;
  return arms;
}
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, -1), tE = new THREE.Vector3();
function seg(m, a, b, r) {
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.scale.set(r, Math.max(0.01, a.distanceTo(b)), r);
  m.quaternion.setFromUnitVectors(Y, tE.copy(b).sub(a).normalize());
}
// right: moves the right hand off the grip (aim frame), used while a knife swings
export function poseArms(arms, w, right) {
  const grips = remoteGrips(w).slice();
  if (right) grips[0] = right;
  for (const a of arms) {
    const L = a.look;
    const S = new THREE.Vector3(a.side * L.sh, 0.005, 0.015);
    const free = a.side < 0 && grips.length < 2;
    const H = new THREE.Vector3().fromArray(grips[a.side > 0 ? 0 : 1] || grips[0]);
    if (free) H.set(-L.sh - 0.07, -0.45, -0.08); // free hand hangs down, slightly forward
    const len = S.distanceTo(H), l = Math.max(0.29, len / 2 + 0.002);
    const d = Math.sqrt(l * l - (len / 2) ** 2);
    const E = S.clone().lerp(H, 0.5).add(new THREE.Vector3(a.side * 0.45, free ? 0 : -0.85, free ? 0.6 : 0.15).normalize().multiplyScalar(d));
    const dir = H.clone().sub(E).normalize();
    const W = H.clone().addScaledVector(dir, -0.045);
    seg(a.up, S, E, a.r);
    if (a.extra) seg(a.extra, S, E, a.r);
    seg(a.fo, E, W, a.r * 0.92);
    seg(a.wrist, E.clone().lerp(W, 0.55), W.clone().addScaledVector(dir, 0.015), a.r * 0.82);
    if (a.band) seg(a.band, S.clone().lerp(E, 0.36), S.clone().lerp(E, 0.46), a.r * 1.27);
    a.hand.position.copy(H);
    a.hand.quaternion.setFromUnitVectors(Z, dir);
    a.free = free;
    a.joints = [S, E, H, dir]; // shoulder, elbow, hand and where the hand points, in the aim frame (soldier-skin.js)
  }
  const geos = [], mat = new THREE.Matrix4();
  for (const part of arms.src.children) {
    part.updateMatrix();
    const list = part.isMesh ? [part] : part.children;
    for (const m of list) {
      const geo = indexed(m.geometry);
      if (m !== part) { m.updateMatrix(); geo.applyMatrix4(mat.multiplyMatrices(part.matrix, m.matrix)); } else geo.applyMatrix4(m.matrix);
      atlasify(geo, m.material);
      geos.push(geo);
    }
  }
  arms.out.geometry.dispose();
  arms.out.geometry = mergeGeometries(geos, false);
}

const WHITE = new THREE.Color(0xffffff), GLOVE_LIFT = new THREE.Color(0x8a8a86);
// First-person hands and sleeves match the player's own character
export function applyHands(id, skin, side, own) {
  const L = lookOf(id, skin, side);
  if (own) { L.top = own.sleeve; L.gloves = own.glove !== undefined; }
  const glove = own?.glove ?? 0x15161a;
  MAT.glove.color.setHex(L.gloves ? glove : L.tone);
  MAT.gloveDark.color.setHex(L.gloves ? 0x0e0f12 : L.tone);
  MAT.sleeve.color.setHex(L.top);
  // the modelled hands always wear gloves: a character with bare hands gets worn leather ones
  for (const m of HAND_MATS.gloves) m.color.setHex(L.gloves ? glove : 0x6a5238).lerp(GLOVE_LIFT, 0.3); // black gloves still show their seams
  for (const m of HAND_MATS.sleeves) m.color.setHex(L.top).lerp(WHITE, 0.06);
}
