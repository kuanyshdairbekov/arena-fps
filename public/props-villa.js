// Everything on the Villa that is more than a box: tiled roofs, columns, shutters, furniture,
// hedges, ivy, fountain, pool water. Purely visual: the boxes in map.js stay the collision.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { softDot } from './ceilings.js';
import { COOP, WINDOW } from './map.js';

const PI = Math.PI;
export function buildVillaProps(scene, MAP, { surfaceMat, scaleOf, rnd, shots, low }) {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const M = {
    trim: surfaceMat('plaster', 0xf3eee2), stone: surfaceMat('stone', 0xb9b4a8), wood: surfaceMat('parquet', 0x8a6242), roof: surfaceMat('rooftile', 0xb4674a, { side: THREE.DoubleSide }),
    shutter: std({ color: 0x3f5b50, roughness: 0.62 }), iron: std({ color: 0x1d1f22, roughness: 0.5, metalness: 0.8 }), gold: std({ color: 0xc79a3a, roughness: 0.28, metalness: 1 }),
    bulb: std({ color: 0xfff1cf, emissive: 0xffdf9e, emissiveIntensity: 2.2 }), linen: std({ color: 0xece6da, roughness: 0.95 }), blanket: std({ color: 0x6b2a35, roughness: 0.95 }),
    leather: std({ color: 0x5a3422, roughness: 0.5 }), canvas: std({ color: 0xb4483f, roughness: 0.9, side: THREE.DoubleSide }), pot: std({ color: 0xa8583a, roughness: 0.85 }), soil: std({ color: 0x2c2119, roughness: 1 }),
    dark: std({ color: 0x15120f, roughness: 1 }), steel: std({ color: 0xc4c8cc, roughness: 0.3, metalness: 0.9 }), marble: std({ color: 0xe9e6e0, roughness: 0.25 }),
  };
  const add = (geo, mat, x, y, z, ry = 0, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m; };
  const uvBox = (w, h, d, s) => { const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal; for (let i = 0; i < uv.count; i++) { const nx = Math.abs(n.getX(i)) > 0.5, ny = Math.abs(n.getY(i)) > 0.5; uv.setXY(i, uv.getX(i) * (nx ? d : w) / s, uv.getY(i) * (ny ? d : h) / s); } return g; };
  const bx = (x0, x1, y0, y1, z0, z1, mat, s = 2.4, shadow = true) => add(uvBox(x1 - x0, y1 - y0, z1 - z0, s), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, shadow);
  const rb = (w, h, d, r, mat, x, y, z, ry = 0) => add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), mat, x, y, z, ry);
  const lathe = (pts, mat, x, y, z, seg = 24) => add(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), seg), mat, x, y, z);
  const cyl = (r0, r1, h, mat, x, y, z, seg = 14) => add(new THREE.CylinderGeometry(r1, r0, h, seg), mat, x, y, z);
  const mid = (b) => [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2];
  const looks = (name) => MAP.boxes.filter((b) => b.look === name);

  // ---- Pitched roofs ----
  const ts = scaleOf('rooftile');
  function slopes(faces) {
    const pos = [], uv = [], nrm = [], a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
    for (const f of faces) { // corner list, first edge is the eave
      const P = f.map((q) => new THREE.Vector3(...q));
      n.copy(a.copy(P[1]).sub(P[0])).cross(b.copy(P[2]).sub(P[0])).normalize(); u.copy(P[1]).sub(P[0]).normalize(); v.copy(n).cross(u);
      for (let i = 1; i < P.length - 1; i++) for (const q of [P[0], P[i], P[i + 1]]) { pos.push(q.x, q.y, q.z); nrm.push(n.x, n.y, n.z); p.copy(q).sub(P[0]); uv.push(p.dot(u) / ts, p.dot(v) / ts); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    shots.push(add(g, M.roof, 0, 0, 0));
  }
  const ridge = (a, b) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), m = add(new THREE.CylinderGeometry(0.11, 0.11, A.distanceTo(B), 8), M.roof, 0, 0, 0); m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.sub(A).normalize()); };
  function hip(x0, x1, z0, z1, y, h) {
    const wide = x1 - x0 >= z1 - z0, half = (wide ? z1 - z0 : x1 - x0) / 2, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, t = y + h;
    const r0 = wide ? [x0 + half, t, cz] : [cx, t, z0 + half], r1 = wide ? [x1 - half, t, cz] : [cx, t, z1 - half];
    const A = [x0, y, z1], B = [x1, y, z1], C = [x1, y, z0], D = [x0, y, z0];
    slopes(wide ? [[A, B, r1, r0], [C, D, r0, r1], [B, C, r1], [D, A, r0]] : [[A, B, r1], [C, D, r0], [B, C, r0, r1], [D, A, r1, r0]]);
    if (Math.hypot(r1[0] - r0[0], r1[2] - r0[2]) > 0.2) ridge(r0, r1);
    for (const [c, r] of wide ? [[A, r0], [D, r0], [B, r1], [C, r1]] : [[A, r1], [B, r1], [C, r0], [D, r0]]) ridge(c, r);
  }
  const TOP = 7.3;
  hip(-15, 15, -27, -5.2, TOP, 3.6);
  { // pediment over the portico, its ridge runs back into the main roof
    const y = TOP, h = 2.1, zf = -0.3, zb = -9.5, w = 7.5;
    slopes([[[w, y, zf], [w, y, zb], [0, y + h, zb], [0, y + h, zf]], [[-w, y, zb], [-w, y, zf], [0, y + h, zf], [0, y + h, zb]]]);
    ridge([0, y + h, zf], [0, y + h, zb]);
    const sh = new THREE.Shape([[-w + 0.5, 0], [w - 0.5, 0], [0, h - 0.14]].map((p) => new THREE.Vector2(...p)));
    add(new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: false }), M.trim, 0, y, zf - 0.42);
    const ring = add(new THREE.TorusGeometry(0.46, 0.08, 8, 28), M.trim, 0, y + 0.85, zf - 0.28); ring.castShadow = false;
    add(new THREE.CircleGeometry(0.44, 24), M.dark, 0, y + 0.85, zf - 0.29);
  }
  hip(21.1, 34.9, -46.9, -37.1, 3.7, 1.9);
  hip(23.6, 38.7, 1.3, 16.7, 4.3, 2.0);
  hip(-34.5, -25.5, 3.5, 12.5, 3.3, 1.7);
  for (const b of MAP.boxes) if (b.facade) { // town houses: a tiled slope towards the street, cornice, front door
    const y = b.maxY, x0 = b.minX, x1 = b.maxX, z = b.minZ;
    slopes([[[x1, y + 0.1, z - 0.6], [x0, y + 0.1, z - 0.6], [x0, y + 1.9, z + 3.2], [x1, y + 1.9, z + 3.2]]]);
    bx(x0, x1, y - 0.3, y, z - 0.22, z, M.trim); bx(x0, x1, 3.05, 3.25, z - 0.1, z, M.trim); bx(x0, x1, 0, 0.55, z - 0.08, z, M.stone);
    const n = Math.round((x1 - x0) / 3.2), bay = (x1 - x0) / n, dx = x0 + bay * (Math.floor(n / 2) + 0);
    bx(dx - 0.85, dx + 0.85, 0, 2.75, z - 0.14, z, M.trim); bx(dx - 0.6, dx + 0.6, 0.1, 2.45, z - 0.17, z - 0.02, M.shutter); bx(dx - 0.02, dx + 0.02, 0.1, 2.45, z - 0.18, z, M.dark);
    add(new THREE.SphereGeometry(0.045, 8, 6), M.gold, dx + 0.12, 1.15, z - 0.2);
    cyl(0.05, 0.05, y - 0.3, M.iron, x1 - 0.18, (y - 0.3) / 2, z - 0.1, 8); // drain pipe
  }
  // cornices under the eaves
  for (const [x0, x1, z0, z1, y] of [[-14.5, 14.5, -26.5, -5.5, 7], [-7.1, 7.1, -5.6, -0.7, 7], [21.5, 34.5, -46.5, -37.5, 3.4]]) { bx(x0, x1, y - 0.02, y + 0.31, z0, z1, M.trim); if (y > 6) bx(x0 + 0.15, x1 - 0.15, y - 0.2, y, z0 + 0.15, z1 - 0.15 - (z1 > -1 ? 0.2 : 0), M.trim); }
  for (const [x, z] of [[-9, -20], [10, -18]]) { bx(x - 0.5, x + 0.5, 8, 11.4, z - 0.4, z + 0.4, surfaceMat('brick', 0xa56a52), 1.6); bx(x - 0.6, x + 0.6, 11.4, 11.55, z - 0.5, z + 0.5, M.stone); }

  // ---- Columns, windows, skirting ----
  for (const b of looks('column')) {
    const [x, z] = mid(b), h = b.maxY - b.minY;
    bx(x - 0.42, x + 0.42, 0, 0.18, z - 0.42, z + 0.42, M.trim); bx(x - 0.44, x + 0.44, h - 0.2, h, z - 0.44, z + 0.44, M.trim);
    lathe([[0.4, 0.18], [0.41, 0.25], [0.36, 0.3], [0.37, 0.36], [0.33, 0.42], [0.335, h * 0.35], [0.285, h - 0.5], [0.32, h - 0.46], [0.29, h - 0.42], [0.31, h - 0.34], [0.4, h - 0.2]], M.trim, x, 0, z, 28);
  }
  const shutterTex = (() => { const g = new THREE.BoxGeometry(1, 1, 1); return g; })();
  // axis: wall runs along x or z; at: outer face; out: direction of the outside
  function windowDress(axis, at, out, a, b, lo) {
    const hi = lo + WINDOW.h, put = (s0, s1, y0, y1, d0, d1, mat) => { const p = [at + out * d0, at + out * d1].sort((p, q) => p - q); axis === 'x' ? bx(s0, s1, y0, y1, p[0], p[1], mat, 2.4, false) : bx(p[0], p[1], y0, y1, s0, s1, mat, 2.4, false); };
    put(a - 0.16, a, lo - 0.02, hi, 0, 0.05, M.trim); put(b, b + 0.16, lo - 0.02, hi, 0, 0.05, M.trim); put(a - 0.2, b + 0.2, hi, hi + 0.2, 0, 0.09, M.trim); put(a - 0.24, b + 0.24, lo - 0.1, lo, -0.02, 0.15, M.trim);
    put(a, a + 0.05, lo, hi, -0.26, -0.18, M.wood); put(b - 0.05, b, lo, hi, -0.26, -0.18, M.wood); put(a, b, hi - 0.05, hi, -0.26, -0.18, M.wood);
    const sw = Math.min(0.75, (b - a) / 2);
    for (const s of [a - 0.18 - sw, b + 0.18]) { // open louvred shutters
      put(s, s + 0.07, lo, hi, 0.02, 0.07, M.shutter); put(s + sw - 0.07, s + sw, lo, hi, 0.02, 0.07, M.shutter); put(s, s + sw, lo, lo + 0.09, 0.02, 0.07, M.shutter); put(s, s + sw, hi - 0.09, hi, 0.02, 0.07, M.shutter); put(s, s + sw, (lo + hi) / 2 - 0.035, (lo + hi) / 2 + 0.035, 0.02, 0.07, M.shutter);
      for (let y = lo + 0.12; y < hi - 0.12; y += 0.075) put(s + 0.06, s + sw - 0.06, y, y + 0.045, 0.03, 0.055, M.shutter);
    }
  }
  const F2 = 3.8;
  const S = WINDOW.sill;
  for (const lo of [S, F2 + S]) for (const [a, b] of [[-10, -7], [7, 10]]) windowDress('x', -5.8, 1, a, b, lo);
  windowDress('x', -26.2, -1, -2, 2, F2 + S); windowDress('z', -14.2, -1, -14, -10, F2 + S); windowDress('z', 14.2, 1, -20, -17, F2 + S);
  windowDress('x', -37.8, 1, 30, 32.5, S); windowDress('x', -46.2, -1, 25, 28, S);
  // door surrounds
  for (const [axis, at, a, b] of [['x', -5.8, -1.5, 1.5], ['x', -26.2, -10, -8], ['x', -26.2, 8, 10], ['z', -14.2, -18, -16], ['z', 14.2, -12, -10], ['x', -37.8, 26, 28.2], ['z', 21.8, -43.2, -41]]) {
    const o = at === -5.8 || at === -37.8 || at === 14.2 ? 1 : -1, d = [at, at + o * 0.07].sort((p, q) => p - q);
    for (const [s0, s1, y0, y1] of [[a - 0.2, a, 0, 2.8], [b, b + 0.2, 0, 2.8], [a - 0.28, b + 0.28, 2.8, 3.04]]) axis === 'x' ? bx(s0, s1, y0, y1, d[0], d[1], M.trim) : bx(d[0], d[1], y0, y1, s0, s1, M.trim);
  }
  const inner = MAP.boxes.filter((b) => !b.look && (b.color === 0xc9b48a || b.color === 0xd9cba3) && b.maxY - b.minY > 1.2);
  for (const b of inner) for (const f of [0, F2]) if (Math.abs(b.minY - f) < 0.02 || (f === F2 && b.minY < f && b.maxY > f + 1)) bx(b.minX - 0.018, b.maxX + 0.018, f, f + 0.13, b.minZ - 0.018, b.maxZ + 0.018, M.trim, 2.4, false);
  // quoins on the corners of the mansion
  for (const x of [-14.2, 14.2]) for (const z of [-26.2, -5.8]) for (let i = 0; i < 14; i++) { const w = i % 2 ? 0.42 : 0.62, d = i % 2 ? 0.62 : 0.42; const cx = x - Math.sign(x) * (w / 2 - 0.035), cz = z + (z < -10 ? 1 : -1) * (d / 2 - 0.035); bx(cx - w / 2, cx + w / 2, i * 0.48 + 0.02, i * 0.48 + 0.46, cz - d / 2, cz + d / 2, M.stone); }
  // balcony balustrade handrail
  bx(-6.68, 6.68, F2 + 1, F2 + 1.08, -2.28, -1.92, M.trim); for (const s of [-1, 1]) bx(s * 6.5 - 0.17, s * 6.5 + 0.17, F2 + 1, F2 + 1.08, -6, -1.92, M.trim);

  // the ceilings, their beams and lamps are in ceilings.js
  // pool: tiled sides under a stone coping
  const tile = surfaceMat('tiles', 0x9cc9d6), ps = scaleOf('tiles');
  for (const [x0, x1, z0, z1] of [[-9, -8.97, -40, -32], [8.97, 9, -40, -32], [-9, 9, -40, -39.97], [-9, 9, -32.03, -32]]) bx(x0, x1, -1.6, 0, z0, z1, tile, ps, false);
  for (const [x0, x1, z0, z1] of [[-9.35, -8.93, -40.35, -31.65], [8.93, 9.35, -40.35, -31.65], [-9, 9, -40.35, -39.93], [-9, 9, -32.07, -31.65]]) bx(x0, x1, -0.05, 0.05, z0, z1, M.trim);

  // ---- Furniture ----
  for (const b of looks('chandelier')) {
    const [x, z] = mid(b), y = b.minY + 0.1;
    cyl(0.015, 0.015, 7 - y - 0.3, M.iron, x, (y + 7) / 2 + 0.1, z, 6); lathe([[0, -0.12], [0.06, -0.08], [0.1, 0.05], [0.04, 0.2], [0.07, 0.35], [0, 0.42]], M.gold, x, y, z, 14);
    for (const [R, n, dy] of [[0.62, 10, 0], [0.36, 6, 0.26]]) { const t = add(new THREE.TorusGeometry(R, 0.018, 6, 32), M.gold, x, y + dy, z); t.rotation.x = PI / 2; for (let i = 0; i < n; i++) { const a = i / n * PI * 2, cx = x + Math.cos(a) * R, cz = z + Math.sin(a) * R; cyl(0.018, 0.018, 0.12, M.linen, cx, y + dy + 0.07, cz, 8); add(new THREE.SphereGeometry(0.026, 8, 6), M.bulb, cx, y + dy + 0.155, cz, 0, false).scale.y = 1.5; if (i % 2) { const s = add(new THREE.CylinderGeometry(0.01, 0.01, R, 5), M.gold, x + Math.cos(a) * R / 2, y + dy, z + Math.sin(a) * R / 2); s.rotation.set(PI / 2, 0, PI / 2 - a, 'YXZ'); s.rotation.set(0, -a, PI / 2); } } }
  }
  for (const b of looks('bed')) {
    const [x, z] = mid(b), y = b.minY, w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    rb(w, 0.3, d, 0.04, M.wood, x, y + 0.17, z); rb(w - 0.08, 0.26, d - 0.08, 0.1, M.linen, x, y + 0.42, z); rb(w + 0.02, 0.2, d * 0.62, 0.08, M.blanket, x, y + 0.5, z + d * 0.18); rb(w, 0.95, 0.09, 0.04, M.wood, x, y + 0.6, b.minZ + 0.045);
    for (const s of [-1, 1]) rb(0.78, 0.17, 0.44, 0.08, M.linen, x + s * w * 0.22, y + 0.6, b.minZ + 0.42);
  }
  for (const b of looks('sofa')) {
    const [x, z] = mid(b), y = b.minY, w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    rb(w, 0.36, d, 0.07, M.leather, x, y + 0.26, z); rb(w, 0.62, 0.28, 0.1, M.leather, x, y + 0.7, b.minZ + 0.14); for (const s of [-1, 1]) rb(0.26, 0.6, d, 0.1, M.leather, x + s * (w / 2 - 0.13), y + 0.4, z);
    for (let i = 0; i < 3; i++) { const cw = (w - 0.56) / 3; rb(cw - 0.02, 0.18, d - 0.32, 0.07, M.leather, x + (i - 1) * cw, y + 0.52, z + 0.13); } for (const s of [-1, 1]) for (const t of [-1, 1]) cyl(0.03, 0.03, 0.09, M.dark, x + s * (w / 2 - 0.15), y + 0.045, z + t * (d / 2 - 0.12), 8);
  }
  // books: one texture for every shelf front (old leather and cloth bindings, not paint)
  const bookTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#1c120b'; g.fillRect(0, 0, 512, 512);
    for (let r = 0; r < 5; r++) { const y0 = r * 102.4, base = y0 + 92; let x = 4; while (x < 505) { const w = 9 + rnd() * 17, h = 58 + rnd() * 26, [hue, sat] = [[8, 30], [24, 26], [36, 20], [130, 16], [212, 20], [350, 28]][Math.floor(rnd() * 6)]; if (rnd() < 0.07) { x += w * 2; continue; } const l = 11 + rnd() * 13; const gr = g.createLinearGradient(x, 0, x + w, 0); gr.addColorStop(0, `hsl(${hue},${sat}%,${l * 0.6}%)`); gr.addColorStop(0.4, `hsl(${hue},${sat}%,${l * 1.25}%)`); gr.addColorStop(1, `hsl(${hue},${sat}%,${l * 0.55}%)`); g.fillStyle = gr; g.fillRect(x, base - h, w - 1, h); g.fillStyle = 'rgba(190,156,88,0.5)'; g.fillRect(x + 1, base - h + 8, w - 3, 2); g.fillRect(x + 1, base - 14, w - 3, 2); x += w; }
      g.fillStyle = '#5a3c25'; g.fillRect(0, base, 512, 10.4); g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, y0, 512, 7); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  })();
  const books = std({ map: bookTex, roughness: 0.85 });
  for (const b of looks('shelf')) {
    const [x, z] = mid(b), h = b.maxY - b.minY, d = b.maxZ - b.minZ, y = b.minY + h / 2;
    for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(d - 0.12, h - 0.14); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * d / 2.3); add(g, books, x + s * ((b.maxX - b.minX) / 2 + 0.004), y, z, s * PI / 2, false); }
    bx(b.minX - 0.05, b.maxX + 0.05, b.maxY - 0.07, b.maxY + 0.03, b.minZ - 0.04, b.maxZ + 0.04, M.wood); for (let q = b.minZ; q <= b.maxZ + 0.01; q += d / Math.round(d / 1.25)) bx(b.minX - 0.025, b.maxX + 0.025, b.minY, b.maxY - 0.05, q - 0.03, q + 0.03, M.wood);
  }
  for (const b of looks('table')) { // a cloth-free wooden table: thick top, turned legs, panelled underside
    const [x, z] = mid(b), h = b.maxY - b.minY, w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    rb(w + 0.08, 0.07, d + 0.08, 0.02, M.wood, x, b.maxY - 0.03, z); bx(b.minX + 0.08, b.maxX - 0.08, b.minY + 0.08, b.maxY - 0.06, b.minZ + 0.08, b.maxZ - 0.08, M.wood);
    for (const s of [-1, 1]) for (const t of [-1, 1]) lathe([[0.05, 0], [0.06, 0.06], [0.035, 0.12], [0.06, h * 0.45], [0.04, h * 0.7], [0.065, h - 0.08]], M.wood, x + s * (w / 2 - 0.08), b.minY, z + t * (d / 2 - 0.08), 12);
  }
  // dinner service on the long table, fireplace, kitchen sink and hob, rugs, paintings
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { const x = -9.5 + s * 0.5, z = -22.4 + i * 1.27; lathe([[0, 0], [0.09, 0.004], [0.14, 0.02]], M.marble, x, 0.862, z, 20); cyl(0.028, 0.034, 0.1, M.steel, x - s * 0.14, 0.91, z + 0.2, 10); }
  for (const z of [-18, -16]) { cyl(0.05, 0.03, 0.05, M.gold, -9.5, 0.885, z, 10); cyl(0.014, 0.014, 0.22, M.linen, -9.5, 1.02, z, 8); }
  bx(-13.14, -12.95, 1.42, 1.62, -24.7, -21.8, M.trim); add(new THREE.PlaneGeometry(1.4, 0.95), M.dark, -13.085, 0.6, -23.25, PI / 2, false); for (let i = 0; i < 3; i++) { const l = cyl(0.06, 0.06, 0.8, M.wood, -13.02, 0.09 + (i === 2 ? 0.1 : 0), -23.25 + (i === 2 ? 0 : (i - 0.5) * 0.16), 8); l.rotation.x = PI / 2; }
  bx(13.05, 13.82, 1, 1.05, -25.6, -18.35, M.marble); bx(10.35, 13.12, 1, 1.05, -25.62, -24.85, M.marble); bx(8.82, 10.18, 1, 1.05, -22.08, -18.92, M.marble); bx(13.2, 13.65, 1.045, 1.056, -21.4, -20.6, M.steel); cyl(0.014, 0.014, 0.3, M.steel, 13.7, 1.2, -21, 8); bx(13.2, 13.7, 1.05, 1.062, -19.3, -18.6, M.dark);
  bx(13.42, 13.82, 1.75, 2.6, -25.5, -18.7, M.wood); for (let z = -25.5; z < -18.71; z += 0.85) bx(13.4, 13.43, 1.78, 2.57, z + 0.02, z + 0.83, M.shutter);
  const rug = (x, z, w, d, y, c1, c2) => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 384; const g = c.getContext('2d'); g.fillStyle = c1; g.fillRect(0, 0, 256, 384);
    for (const [p, col, l] of [[10, c2, 5], [22, '#d8c79c', 3], [34, c2, 9], [50, '#d8c79c', 2]]) { g.strokeStyle = col; g.lineWidth = l; g.strokeRect(p, p, 256 - p * 2, 384 - p * 2); }
    for (let i = 0; i < 5; i++) for (let j = 0; j < 8; j++) { const X = 72 + i * 28, Y = 72 + j * 34; g.fillStyle = (i + j) % 2 ? '#d8c79c' : c2; g.beginPath(); g.moveTo(X, Y - 12); g.lineTo(X + 9, Y); g.lineTo(X, Y + 12); g.lineTo(X - 9, Y); g.fill(); }
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? 0 : 255},${rnd() < 0.5 ? 0 : 230},200,0.05)`; g.fillRect(rnd() * 256, rnd() * 384, 2, 1); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = add(new THREE.PlaneGeometry(w, d), std({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3 }), x, y + 0.016, z, 0, false); m.rotation.x = -PI / 2;
  };
  rug(0, -9.4, 3, 5, 0, '#6d1f26', '#1d2a44'); rug(-9.5, -20.5, 3.4, 6.6, 0, '#26364a', '#7a2b2b'); rug(-11.2, -11.4, 4.4, 4.6, 0, '#7a6a52', '#3d4a3a'); rug(9.6, -9.6, 3.4, 4.4, 0, '#3a2a2a', '#7a5a34');
  rug(-11.2, -12.2, 3, 3.6, F2, '#5a2020', '#20303a'); rug(-10.4, -21, 3, 3.8, F2, '#2f5d8a', '#d8a030'); rug(10.2, -9.3, 2.6, 4.6, F2, '#4a3a2c', '#8a5a34'); rug(10.5, -21.6, 3.2, 3, F2, '#39485a', '#8a8f6a');
  const art = (axis, at, s, y, w, h, dir, hue) => { // small landscape in a gilt frame
    const c = document.createElement('canvas'); c.width = 192; c.height = 128; const g = c.getContext('2d'), sk = g.createLinearGradient(0, 0, 0, 80); sk.addColorStop(0, `hsl(${hue},35%,45%)`); sk.addColorStop(1, `hsl(${hue - 170},55%,76%)`); g.fillStyle = sk; g.fillRect(0, 0, 192, 128);
    for (let k = 0; k < 4; k++) { g.fillStyle = `hsl(${90 + k * 8},${18 + k * 6}%,${44 - k * 9}%)`; g.beginPath(); g.moveTo(0, 128); for (let x = 0; x <= 192; x += 8) g.lineTo(x, 62 + k * 15 + Math.sin(x / (22 + k * 7) + k * 2 + hue) * 8); g.lineTo(192, 128); g.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const ry = axis === 'x' ? (dir > 0 ? 0 : PI) : dir * PI / 2, p = axis === 'x' ? [s, y, at + dir * 0.035] : [at + dir * 0.035, y, s];
    rb(w + 0.16, h + 0.16, 0.05, 0.02, M.gold, axis === 'x' ? s : at + dir * 0.01, y, axis === 'x' ? at + dir * 0.01 : s, ry); add(new THREE.PlaneGeometry(w, h), std({ map: t, roughness: 0.6 }), ...p, ry, false);
  };
  art('z', -5.15, -18.9, 1.85, 1.5, 1, -1, 210); art('z', 5.15, -19, 1.9, 1.2, 0.8, 1, 200); art('z', -13.8, -10.4, 1.9, 1.6, 1, 1, 30); art('x', -14.85, -6.4, 1.9, 1.1, 0.8, 1, 200); art('x', -12.85, 8.3, 1.9, 1.3, 0.9, 1, 215);
  art('z', -7.05, -17.5, 5.5, 1.5, 1, 1, 215); art('z', 7.05, -15.5, 5.5, 1.3, 0.9, -1, 225); art('z', 13.8, -9.3, 5.75, 1.3, 0.8, -1, 225); art('x', -25.8, 10.5, 5.75, 1.2, 0.8, 1, 205); art('x', -25.8, -11.5, 5.5, 1.2, 0.8, 1, 40);

  // ---- Garden ----
  for (const b of looks('lounger')) {
    const [x, z] = mid(b), d = b.maxZ - b.minZ;
    for (const s of [-1, 1]) { bx(x + s * 0.4 - 0.03, x + s * 0.4 + 0.03, 0.24, 0.31, z - d / 2, z + d / 2, M.wood); for (const t of [-1, 1]) bx(x + s * 0.4 - 0.03, x + s * 0.4 + 0.03, 0, 0.26, z + t * 0.85 - 0.03, z + t * 0.85 + 0.03, M.wood); }
    for (let i = 0; i < 14; i++) bx(x - 0.42, x + 0.42, 0.3, 0.325, z - d / 2 + i * 0.15, z - d / 2 + i * 0.15 + 0.1, M.wood, 2, false);
    rb(0.76, 0.09, 1.35, 0.04, M.linen, x, 0.37, z + 0.35); const back = rb(0.76, 0.09, 0.78, 0.04, M.linen, x, 0.52, z - 0.68); back.rotation.x = 0.5;
  }
  for (const b of looks('parasol')) { const [x, z] = mid(b); cyl(0.035, 0.035, 2.5, M.wood, x, 1.25, z, 10); lathe([[1.45, 0], [1.3, 0.1], [0.05, 0.62], [0, 0.66]], M.canvas, x, b.minY - 0.12, z, 8); lathe([[1.45, -0.16], [1.45, 0]], M.canvas, x, b.minY - 0.12, z, 8); }
  for (const b of looks('fountain')) {
    const [x, z] = mid(b); lathe([[0.62, 0.35], [0.62, 0.62], [0.4, 0.7], [0.24, 0.85], [0.2, 1.1], [0.3, 1.22], [1.05, 1.42], [1.12, 1.5], [1.06, 1.52], [0.95, 1.46], [0.2, 1.4], [0.15, 1.6], [0.12, 1.9], [0.2, 1.98], [0.52, 2.08], [0.56, 2.14], [0.5, 2.15], [0.1, 2.08], [0.08, 2.25], [0, 2.3]], M.stone, x, 0, z, 32);
  }
  { const [x, z] = [0, 8]; for (const s of [-1, 1]) { bx(x - 2.6, x + 2.6, 0.62, 0.78, z + s * 2.35 - 0.25, z + s * 2.35 + 0.25, M.stone); bx(x + s * 2.35 - 0.25, x + s * 2.35 + 0.25, 0.62, 0.78, z - 2.1, z + 2.1, M.stone); } }
  // gate piers and garden pillars get caps, balls and urns
  for (const b of MAP.boxes) if (b.color === 0xb9b0a0) { const [x, z] = mid(b); bx(x - 0.48, x + 0.48, b.maxY, b.maxY + 0.12, z - 0.48, z + 0.48, M.stone); add(new THREE.SphereGeometry(0.24, 18, 12), M.stone, x, b.maxY + 0.34, z); }
  for (const b of MAP.boxes) if (b.color === 0x7b4636) bx(b.minX, b.maxX, b.maxY, b.maxY + 0.1, b.minZ - 0.07, b.maxZ + 0.07, M.stone);
  for (const b of MAP.boxes) if (b.color === 0x8c7d6a) bx(b.minX - 0.08, b.maxX + 0.08, b.maxY, b.maxY + 0.16, b.minZ - 0.08, b.maxZ + 0.08, M.stone);
  const leafSpots = []; // [centre, size of the bush, count, card size]
  const pot = (x, y, z, s = 1) => { lathe([[0.16, 0], [0.24, 0.3], [0.27, 0.42], [0.3, 0.42], [0.3, 0.48], [0.25, 0.48], [0.24, 0.4], [0, 0.4]].map(([a, b]) => [a * s, b * s]), M.pot, x, y, z, 20); leafSpots.push([[x, y + 0.72 * s, z], [0.3 * s, 0.34 * s, 0.3 * s], 46, 0.34 * s]); };
  pot(-6, 2.5, 16); pot(6, 2.5, 16); pot(-2.1, 0, -5.45, 0.9); pot(2.1, 0, -5.45, 0.9); for (const x of [-11.5, 11.5]) pot(x, 0, -5.3); for (const x of [-5.7, 5.7]) pot(x, F2, -5.5, 0.8);

  // leaves: crossed cards shaped into hedges, bushes, ivy and the tree line beyond the walls
  const leafTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    for (let i = 0; i < 230; i++) { const a = rnd() * PI * 2, d = Math.sqrt(rnd()) * 108, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, r = 7 + rnd() * 9; g.save(); g.translate(x, y); g.rotate(rnd() * PI * 2); const l = 15 + rnd() * 23; g.fillStyle = `hsl(${78 + rnd() * 34},${30 + rnd() * 24}%,${l}%)`; g.beginPath(); g.moveTo(-r, 0); g.quadraticCurveTo(0, -r * 0.7, r, 0); g.quadraticCurveTo(0, r * 0.7, -r, 0); g.fill(); g.strokeStyle = `hsla(80,30%,${l + 14}%,0.6)`; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-r, 0); g.lineTo(r, 0); g.stroke(); g.restore(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  const L = { pos: [], nrm: [], uv: [], idx: [] }, U = new THREE.Vector3(), W = new THREE.Vector3(), N = new THREE.Vector3(), Q = new THREE.Vector3();
  const card = (x, y, z, n, size, tilt = 0.9) => { // n: direction the leaf mass faces here
    N.set(n[0] + (rnd() - 0.5) * tilt, n[1] + (rnd() - 0.5) * tilt, n[2] + (rnd() - 0.5) * tilt).normalize(); U.set(0, 1, 0).cross(N); if (U.lengthSq() < 0.02) U.set(1, 0, 0); U.normalize(); W.copy(N).cross(U); const a = rnd() * PI * 2, c = Math.cos(a) * size / 2, s = Math.sin(a) * size / 2, k = L.pos.length / 3;
    for (const [i, j, u, v] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) { Q.copy(U).multiplyScalar(i * c - j * s).addScaledVector(W, i * s + j * c); L.pos.push(x + Q.x, y + Q.y, z + Q.z); L.nrm.push(n[0] * 0.7, n[1] * 0.7 + 0.45, n[2] * 0.7); L.uv.push(u, v); }
    L.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const dens = low ? 0.5 : 1;
  for (const b of MAP.boxes) if (b.color === 0x3d6b35) { // hedges
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, h = b.maxY;
    for (const [nx, ny, nz, area] of [[0, 1, 0, w * d], [1, 0, 0, d * h], [-1, 0, 0, d * h], [0, 0, 1, w * h], [0, 0, -1, w * h]]) for (let i = 0; i < area * 13 * dens; i++) card(nx ? (nx > 0 ? b.maxX : b.minX) + nx * 0.02 : b.minX + rnd() * w, ny ? h + 0.01 : rnd() * h, nz ? (nz > 0 ? b.maxZ : b.minZ) + nz * 0.02 : b.minZ + rnd() * d, [nx, ny, nz], 0.36 + rnd() * 0.2, 1.1);
  }
  for (const [c, r, n, size] of leafSpots) for (let i = 0; i < n; i++) { const a = rnd() * PI * 2, e = rnd() * 2 - 1, q = Math.sqrt(1 - e * e), dir = [Math.cos(a) * q, e, Math.sin(a) * q], f = 0.25 + 0.75 * rnd(); card(c[0] + dir[0] * r[0] * f, c[1] + dir[1] * r[1] * f, c[2] + dir[2] * r[2] * f, dir, size); }
  const ivy = (axis, at, dir, s0, s1, top) => { for (let i = 0; i < (s1 - s0) * top * 5 * dens; i++) { const s = s0 + rnd() * (s1 - s0), lim = top * (0.45 + 0.55 * Math.abs(Math.sin(s * 0.9 + s0) * Math.cos(s * 0.37))), y = rnd() * lim; axis === 'x' ? card(s, y, at + dir * 0.05, [0, 0, dir], 0.5 + rnd() * 0.3, 0.7) : card(at + dir * 0.05, y, s, [dir, 0, 0], 0.5 + rnd() * 0.3, 0.7); } };
  ivy('z', -40, 1, -46, -34, 7); ivy('z', -40, 1, 14, 28, 6.5); ivy('z', 40, -1, -30, -16, 7); ivy('z', 40, -1, 18, 29, 5.5); ivy('x', -48, 1, -30, -12, 6.5); ivy('x', -48, 1, 4, 20, 5.5); ivy('x', -26.2, -1, 2.8, 7.4, 5.5); ivy('z', 14.2, 1, -25.6, -21, 6); ivy('x', 30, -1, -26, -20, 3.4);
  // trees outside the walls hide the empty horizon
  const crown = new THREE.IcosahedronGeometry(1, 1), crownMat = std({ color: 0x2b4322, roughness: 1 });
  for (let i = 0; i < 26; i++) {
    const side = i % 3, x = side === 0 ? -47 - rnd() * 6 : side === 1 ? 47 + rnd() * 6 : -40 + rnd() * 80, z = side === 2 ? -55 - rnd() * 6 : -46 + rnd() * 84, R = 3 + rnd() * 1.8, y = 7.4 + rnd() * 2.4;
    const m = add(crown, crownMat, x, y, z, rnd() * 3, false); m.scale.set(R * 0.86, R * 0.8, R * 0.86);
    for (let k = 0; k < 60 * dens; k++) { const a = rnd() * PI * 2, e = rnd() * 1.6 - 0.6, q = Math.sqrt(Math.max(0, 1 - e * e)), f = 0.85 + rnd() * 0.25, dir = [Math.cos(a) * q, e, Math.sin(a) * q]; card(x + dir[0] * R * f, y + dir[1] * R * f * 0.93, z + dir[2] * R * f, dir, 2 + rnd()); }
  }
  { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(L.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(L.nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(L.uv, 2)); g.setIndex(L.idx); const m = new THREE.Mesh(g, std({ map: leafTex, color: 0xa9b39a, alphaTest: 0.42, roughness: 0.8, side: THREE.DoubleSide })); m.castShadow = false; m.receiveShadow = true; m.userData.noBake = true; scene.add(m); }

  // ---- Water: moving ripples on the pool and the fountain, falling drops ----
  const size = 256, wave = document.createElement('canvas'); wave.width = wave.height = size;
  { const g = wave.getContext('2d'), im = g.createImageData(size, size), waves = Array.from({ length: 14 }, () => [Math.round((rnd() - 0.5) * 14), Math.round((rnd() - 0.5) * 14), rnd() * 6.28, 0.5 + rnd()]);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let dx = 0, dy = 0; for (const [a, b, p, q] of waves) { const c = Math.cos((a * x + b * y) / size * PI * 2 + p) * q / Math.max(2, Math.hypot(a, b)); dx += a * c; dy += b * c; } const i = (y * size + x) * 4; im.data[i] = 128 + dx * 12; im.data[i + 1] = 128 + dy * 12; im.data[i + 2] = 245; im.data[i + 3] = 255; } g.putImageData(im, 0, 0); }
  const ripples = new THREE.CanvasTexture(wave); ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;
  const waterMat = (color, opacity) => std({ color, roughness: 0.06, metalness: 0.1, transparent: true, opacity, normalMap: ripples, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.3 });
  const basin = add(new THREE.PlaneGeometry(4.3, 4.3), waterMat(0x3d6f73, 0.82), 0, 0.72, 8, 0, false); basin.rotation.x = -PI / 2;
  const n = low ? 90 : 220, drops = new Float32Array(n * 3), seedT = Float32Array.from({ length: n }, () => rnd()), seedA = Float32Array.from({ length: n }, () => rnd() * PI * 2);
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(drops, 3));
  const pts = new THREE.Points(dg, new THREE.PointsMaterial({ map: softDot(), color: 0xe8f4fa, size: 0.07, transparent: true, opacity: 0.7, depthWrite: false })); pts.frustumCulled = false; pts.position.set(0, 0, 8); scene.add(pts);
  const animate = (dt, now) => {
    ripples.offset.set(now / 26000, now / 19000);
    for (let i = 0; i < n; i++) { const t = (seedT[i] + now / 1000 * 0.95) % 1, a = seedA[i], top = i % 3 === 0, r = top ? 0.05 + t * 0.55 : 1.08 + t * 0.4; drops[i * 3] = Math.cos(a) * r; drops[i * 3 + 2] = Math.sin(a) * r; drops[i * 3 + 1] = top ? 2.3 + t * 1.5 - t * t * 1.75 : 1.5 - t * t * 0.78; }
    dg.attributes.position.needsUpdate = true;
  };
  // ---- The hen house: a roof of two slopes over the stepped boxes, plank gables, a door frame, hens ----
  {
    const { x0, x1, z0, z1, wall: H, ridge: R, over: O } = COOP, xc = (x0 + x1) / 2, xw = x0 - O, xe = x1 + O, za = z0 - O, zb = z1 + O, ye = R - 0.5 * (xc - xw);
    slopes([[[xe, ye, zb], [xe, ye, za], [xc, R, za], [xc, R, zb]], [[xw, ye, za], [xw, ye, zb], [xc, R, zb], [xc, R, za]]]);
    ridge([xc, R + 0.02, za], [xc, R + 0.02, zb]);
    const plank = surfaceMat('planks', 0x8d6b4a), dark = surfaceMat('planks', 0x5c4630), half = (x1 - x0) / 2, rise = R - 0.5 * O - H - 0.04;
    const gable = new THREE.Shape([[-half - O, 0], [half + O, 0], [half + O, rise - 0.5 * half - 0.02], [0, rise], [-half - O, rise - 0.5 * half - 0.02]].map((q) => new THREE.Vector2(q[0], Math.max(0, q[1]))));
    for (const z of [z0 - 0.02, z1 - 0.28]) { const g = new THREE.ExtrudeGeometry(gable, { depth: 0.3, bevelEnabled: false }), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2, uv.getY(i) / 2); shots.push(add(g, plank, xc, H, z)); }
    for (const z of [za + 0.05, zb - 0.05]) for (const s of [-1, 1]) { // barge boards along the edges of the roof
      const len = Math.hypot(half + O, 0.5 * (half + O)), m = add(uvBox(len, 0.16, 0.06, 2), dark, xc + s * (half + O) / 2, (R + ye) / 2 - 0.06, z); m.rotation.z = -s * Math.atan(0.5);
    }
    for (const x of [x0, x1]) for (const z of [z0, z1]) bx(x - 0.09, x + 0.09, 0, H, z - 0.09, z + 0.09, dark, 2, false); // corner posts
    const [da, db, dh] = COOP.door, [wa, wb, wl, wh] = COOP.win;
    for (const [a, b, y0, y1] of [[da - 0.1, da, 0, dh + 0.1], [db, db + 0.1, 0, dh + 0.1], [da, db, dh, dh + 0.1]]) bx(a, b, y0, y1, z1 - 0.34, z1 + 0.04, dark, 2, false);
    for (const [a, b, y0, y1] of [[wa - 0.08, wa, wl - 0.08, wh + 0.08], [wb, wb + 0.08, wl - 0.08, wh + 0.08], [wa, wb, wh, wh + 0.08], [wa - 0.14, wb + 0.14, wl - 0.08, wl]]) bx(x1 - 0.34, x1 + 0.05, y0, y1, a, b, dark, 2, false);
    // straw on the nesting boxes and on the floor, and the hens: all of it one mesh
    const parts = [], col = new THREE.Color();
    const tint = (g, hex, m) => { g = g.index ? g.toNonIndexed() : g; if (m) g.applyMatrix4(m); g.deleteAttribute('uv'); col.set(hex); const n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(g); };
    const T = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), SC = new THREE.Vector3();
    const at = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0) => new THREE.Matrix4().compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, 0, 'YXZ')), SC.set(sx, sy, sz));
    const hen = (x, y, z, ry, body, k = 1) => {
      const P = at(x, y, z, ry, k, k, k), put = (g, hex, m) => tint(g, hex, T.multiplyMatrices(P, m).clone());
      put(new THREE.SphereGeometry(0.15, 10, 8), body, at(0, 0.2, 0, 0, 0.85, 0.9, 1.25));
      put(new THREE.SphereGeometry(0.075, 8, 6), body, at(0, 0.4, 0.17));
      put(new THREE.ConeGeometry(0.03, 0.08, 6), 0xe0a030, at(0, 0.39, 0.27, 0, 1, 1, 1, PI / 2));
      put(new THREE.BoxGeometry(0.025, 0.07, 0.1), 0xc0282c, at(0, 0.48, 0.16));
      put(new THREE.ConeGeometry(0.09, 0.24, 6), body, at(0, 0.32, -0.22, 0, 0.5, 1, 1, -0.9));
      for (const s of [-1, 1]) put(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 5), 0xe0a030, at(s * 0.05, 0.05, 0));
    };
    const nx = x0 + 0.65;
    tint(new THREE.BoxGeometry(0.62, 0.07, 2.9), 0xcdb062, at(nx, 0.93, z0 + 2.1));
    for (let i = 1; i < 4; i++) tint(new THREE.BoxGeometry(0.66, 0.22, 0.05), 0x5c4630, at(nx, 1.0, z0 + 0.6 + i * 0.75));
    hen(nx, 0.96, z0 + 1.0, 1.3, 0xf1ece0); hen(nx, 0.96, z0 + 2.5, 1.9, 0x9a5a2c, 0.95); hen(nx + 0.02, 0.96, z0 + 3.25, 1.1, 0xf1ece0, 0.9);
    hen(x0 + 2.6, 0.01, z0 + 1.3, 2.6, 0x9a5a2c); hen(x0 + 3.5, 0.01, z0 + 4.4, -0.7, 0x2c2622, 1.05); hen(x1 + 1.6, 0.01, z1 + 2.3, 0.6, 0xf1ece0);
    for (let i = 0; i < (low ? 14 : 30); i++) tint(new THREE.BoxGeometry(0.5 + rnd() * 0.5, 0.012, 0.05), i % 3 ? 0xcdb062 : 0xb59648, at(x0 + 0.5 + rnd() * (x1 - x0 - 1), 0.02 + rnd() * 0.01, z0 + 0.5 + rnd() * (z1 - z0 - 1), rnd() * PI));
    add(mergeGeometries(parts), std({ vertexColors: true, roughness: 0.95 }), 0, 0, 0);
  }
  // ---- The ladder up the east wall: rungs stop at the window sill, so the opening stays clear; above it
  // only two short grab rails that hook over the sill ----
  for (const b of MAP.boxes) if (b.ladder) {
    const parts = [], z = (b.minZ + b.maxZ) / 2, x = b.maxX + 0.03, sill = b.maxY, top = sill + 0.45;
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.05, top, 0.05); g.translate(x, top / 2, z + s * 0.3); parts.push(g);
      const h = new THREE.BoxGeometry(0.42, 0.05, 0.05); h.translate(x - 0.185, top, z + s * 0.3); parts.push(h);      // over the sill
      const d = new THREE.BoxGeometry(0.05, 0.45, 0.05); d.translate(x - 0.37, top - 0.225, z + s * 0.3); parts.push(d); // down onto it
    }
    for (let y = 0.3; y < sill - 0.02; y += 0.3) { const g = new THREE.CylinderGeometry(0.018, 0.018, 0.6, 6); g.rotateX(PI / 2); g.translate(x, y, z); parts.push(g); }
    { const g = new THREE.CylinderGeometry(0.018, 0.018, 0.6, 6); g.rotateX(PI / 2); g.translate(x, sill - 0.04, z); parts.push(g); } // the top rung, level with the sill
    for (const y of [1.2, 3.2]) for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(0.16, 0.04, 0.04); g.translate(b.minX + 0.05, y, z + s * 0.3); parts.push(g); } // brackets into the wall
    shots.push(add(mergeGeometries(parts), M.iron, 0, 0, 0));
  }

  return { animate, waterMat };
}
