// Everything "Baikonur" shows that is not a plain box: the rocket and the arms that hold it,
// the lattice of the service towers and masts, round tanks and pipes, cable drums, rails,
// lamps, and the steppe beyond the fence with the far horizon. Nothing here is solid: what
// stops players and bullets is in map-baikonur.js (boxes marked `draw` are drawn here instead).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { asset } from './assets.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const RED = 0xa83a2a, WHITE = 0xd9d5cc, GREEN = 0x55654e, STEEL = 0x70777f, YELLOW = 0xc9a227, DARK = 0x2c3036;

// every piece is painted through vertex colours, so a whole family of parts is one mesh
function paint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}
// a straight bar from a to b, t thick
function bar(out, a, b, t, hex) {
  const d = b.clone().sub(a), len = d.length();
  if (len < 1e-4) return;
  const g = new THREE.BoxGeometry(t, len, t);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  out.push(paint(g, hex));
}
// a round bar or pipe from a to b
function tube(out, a, b, r, hex, seg = 10) {
  const d = b.clone().sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  out.push(paint(g, hex));
}
// A square lattice between two frames: p0/p1 are their centres, h0/h1 their half-widths, ax and az
// the directions of the frame's sides. n bays, each with four chords, a ring and four diagonals.
function lattice(out, p0, p1, h0, h1, n, t, colorAt, ax = V(1, 0, 0), az = V(0, 0, 1)) {
  const corner = (i, k) => {
    const f = i / n, c = p0.clone().lerp(p1, f), h = h0 + (h1 - h0) * f;
    return c.addScaledVector(ax, k === 0 || k === 3 ? -h : h).addScaledVector(az, k < 2 ? -h : h);
  };
  for (let i = 0; i <= n; i++) {
    const hex = colorAt(i / n);
    for (let k = 0; k < 4; k++) {
      bar(out, corner(i, k), corner(i, (k + 1) % 4), t * 0.7, hex);
      if (i === n) continue;
      bar(out, corner(i, k), corner(i + 1, k), t, hex);
      bar(out, corner(i, k), corner(i + 1, (k + (i % 2 ? 3 : 1)) % 4), t * 0.6, hex);
    }
  }
}

// ---------- the rocket ----------
function paintTexture() { // white paint: plates, rivet lines, a little soot and frost
  const c = document.createElement('canvas'); c.width = 512; c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#e9e7e1'; g.fillRect(0, 0, 512, 1024);
  let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${rnd() > 0.5 ? '120,110,100' : '255,255,255'},${0.03 + rnd() * 0.05})`; g.fillRect(rnd() * 512, rnd() * 1024, 4 + rnd() * 30, 30 + rnd() * 160); }
  g.strokeStyle = 'rgba(60,60,60,0.35)'; g.lineWidth = 2;
  for (let y = 64; y < 1024; y += 128) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
  g.strokeStyle = 'rgba(60,60,60,0.18)';
  for (let x = 0; x < 512; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 1024); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
function rocket(scene, low) {
  const seg = low ? 16 : 28, parts = [];
  const lathe = (pts, hex) => parts.push(paint(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), hex));
  // the core, with the band where it is held
  lathe([[0.55, 1.6], [1.0, 3.2], [1.0, 12.6], [1.12, 13], [1.12, 14], [1.0, 14.5], [1.0, 19.2]], 0xf2f0ea);
  lathe([[1.02, 12.9], [1.14, 13], [1.14, 14], [1.02, 14.1]], 0x3a3f45);
  // the open frame between the stages, the upper stage, the fairing with its turquoise band
  lathe([[1.0, 19.2], [0.98, 20]], DARK);
  lathe([[0.98, 20], [0.98, 23.4]], 0xf2f0ea);
  lathe([[0.98, 23.4], [1.25, 24], [1.25, 27.2], [1.12, 28.4], [0.82, 29.6], [0.42, 30.5], [0.12, 31]], 0xf6f4ee);
  lathe([[1.262, 24.6], [1.262, 25.3]], 0x1fa6b8);
  lathe([[1.262, 25.38], [1.262, 25.5]], 0xe0b43a);
  tube(parts, V(0, 31, 0), V(0, 33.4, 0), 0.07, 0xb9bec4, 6);
  lathe([[0.2, 31.9], [0.2, 32.5], [0.07, 32.7]], 0xb9bec4);
  // four boosters leaning on the core, each a long cone with an orange nose band
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4, cone = [];
    const pts = [[0.5, 0], [0.98, 1.6], [0.98, 4.4], [0.3, 11.6], [0.1, 12.2]].map(([r, y]) => new THREE.Vector2(r, y));
    cone.push(paint(new THREE.LatheGeometry(pts, seg), 0xeeece6));
    cone.push(paint(new THREE.LatheGeometry([[0.47, 9.8], [0.33, 11.3]].map(([r, y]) => new THREE.Vector2(r + 0.012, y)), seg), 0xd9682a));
    for (const [dx, dz] of [[0.42, 0], [-0.42, 0], [0, 0.42], [0, -0.42]]) { // engine bells
      const bell = new THREE.CylinderGeometry(0.2, 0.34, 0.9, low ? 8 : 12, 1, true); bell.translate(dx, -0.35, dz); cone.push(paint(bell, 0x33363b));
    }
    for (const g of cone) { g.rotateZ(0.105); g.translate(2.02, 1.7, 0); g.rotateY(a); parts.push(g); } // lean in: the nose touches the core
  }
  for (const [dx, dz] of [[0.36, 0], [-0.36, 0], [0, 0.36], [0, -0.36]]) { const bell = new THREE.CylinderGeometry(0.18, 0.3, 0.9, low ? 8 : 12, 1, true); bell.translate(dx, 1.25, dz); parts.push(paint(bell, 0x33363b)); }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: paintTexture(), roughness: 0.42, metalness: 0.1, side: THREE.DoubleSide });
  const m = new THREE.Mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))), mat);
  m.castShadow = true; m.receiveShadow = true; m.name = 'rocket';
  scene.add(m);
}

// ---------- steel: arms, towers, masts, cables ----------
function steel(scene, MAP, low) {
  const out = [], n = low ? 0.6 : 1; // fewer bays on phones
  const bays = (k) => Math.max(2, Math.round(k * n));
  // four arms that hold the rocket by its waist
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const foot = V(sx * 3.9, 5.5, sz * 3.9), top = V(sx * 1.05, 13.5, sz * 1.05), side = V(sx, 0, -sz).normalize();
    lattice(out, foot, top, 0.45, 0.22, bays(7), 0.09, () => GREEN, side, V(sx, 0, sz).normalize().cross(side).normalize().add(V(0, 0.9, 0)).normalize());
    bar(out, V(sx * 3.9, 5.5, sz * 3.9), V(sx * 5.2, 4, sz * 5.2), 0.14, YELLOW); // the strut behind it
  }
  // service towers behind the platforms, each with two walkways reaching for the rocket
  for (const b of MAP.boxes) {
    if (b.draw !== 'tower') continue;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, h = (b.maxX - b.minX) / 2 - 0.05, dir = Math.sign(-cx);
    lattice(out, V(cx, b.minY, cz), V(cx, b.maxY, cz), h, h * 0.8, bays(9), 0.12, () => GREEN);
    for (const y of [13.2, 18.6]) {
      lattice(out, V(cx + dir * h, y, cz), V(-dir * 1.7, y, cz), 0.5, 0.4, bays(5), 0.07, () => YELLOW, V(0, 1, 0), V(0, 0, 1));
    }
    tube(out, V(cx, b.maxY, cz), V(cx, b.maxY + 3, cz), 0.05, STEEL, 6);
  }
  // masts: braces between the legs, struts over the platform, a banded spire, lamps and a rod
  const lampsAt = [];
  for (const m of MAP.masts) {
    const { x, z, half: H, deck, top } = m, h = H - 0.3;
    for (const [ax, az, bx, bz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
      const a0 = V(x + ax * h, 3.3, z + az * h), b0 = V(x + bx * h, 3.3, z + bz * h), a1 = V(x + ax * h, deck - 0.4, z + az * h), b1 = V(x + bx * h, deck - 0.4, z + bz * h);
      bar(out, a0, b0, 0.14, RED); bar(out, a0, b1, 0.1, RED); bar(out, b0, a1, 0.1, RED);
    }
    const y1 = deck + 5, s = 1.25;
    for (const [ax, az] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) bar(out, V(x + ax * h, deck, z + az * h), V(x + ax * s, y1, z + az * s), 0.22, RED);
    lattice(out, V(x, y1, z), V(x, top, z), s, 0.3, bays(10), 0.11, (f) => (Math.floor(f * 5.999) % 2 ? WHITE : RED));
    tube(out, V(x, top, z), V(x, top + 4, z), 0.04, STEEL, 6);
    // a bank of floodlights turned to the rocket
    const to = V(-x, 0, -z).normalize(), side = V(-to.z, 0, to.x);
    for (const u of [-1.1, 0, 1.1]) for (const w of [0, 0.75]) lampsAt.push({ p: V(x, y1 + 1.2 + w, z).addScaledVector(to, s + 0.15).addScaledVector(side, u), to });
    bar(out, V(x, y1 + 1.55, z).addScaledVector(to, s + 0.05).addScaledVector(side, -1.6), V(x, y1 + 1.55, z).addScaledVector(to, s + 0.05).addScaledVector(side, 1.6), 0.1, DARK);
  }
  // cables sagging from each mast to the nearer service tower
  for (const m of MAP.masts) {
    const a = V(m.x, m.top - 2, m.z), b = V(Math.sign(m.x) * 12, 23, 0), N = low ? 6 : 12;
    let p = a.clone();
    for (let i = 1; i <= N; i++) { const f = i / N, q = a.clone().lerp(b, f); q.y -= Math.sin(f * Math.PI) * 5; bar(out, p, q, 0.05, DARK); p = q; }
  }
  const mesh = new THREE.Mesh(mergeGeometries(out), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.35 }));
  mesh.castShadow = !low; mesh.receiveShadow = true; mesh.name = 'steel';
  scene.add(mesh);
  // the lamps themselves: bright faces, and a red light on top of each mast
  const geo = new THREE.BoxGeometry(0.9, 0.6, 0.12), lamp = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.2, 1.8), fog: false }), lampsAt.length);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion();
  lampsAt.forEach((l, i) => { q.setFromUnitVectors(V(0, 0, 1), l.to); lamp.setMatrixAt(i, M.compose(l.p, q, V(1, 1, 1))); });
  scene.add(lamp);
  for (const m of MAP.masts) {
    const red = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.25, 0.15), fog: false }));
    red.position.set(m.x, m.top + 0.1, m.z); scene.add(red);
  }
}

// ---------- tanks, pipes, drums, concrete rings ----------
function round(scene, MAP, mat, low) {
  const painted = [], concrete = [], wood = [], seg = low ? 14 : 22;
  for (const b of MAP.boxes) {
    if (!b.draw) continue;
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, h = b.maxY - b.minY, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, alongX = w >= d;
    const lay = (g) => { g.rotateZ(Math.PI / 2); if (!alongX) g.rotateY(Math.PI / 2); return g; }; // from standing to lying along the long side
    if (b.draw === 'tank') {
      const r = Math.min(w, d) / 2 - 0.05, len = Math.max(w, d), y = b.minY + 0.55 + r;
      const g = lay(new THREE.CapsuleGeometry(r, len - 2 * r, low ? 5 : 8, seg)); g.translate(cx, y, cz); painted.push(paint(g, 0xe6e4dd));
      for (const f of [-0.28, 0, 0.28]) { const band = lay(new THREE.CylinderGeometry(r + 0.025, r + 0.025, 0.16, seg, 1, true)); band.translate(cx + (alongX ? f * len : 0), y, cz + (alongX ? 0 : f * len)); painted.push(paint(band, STEEL)); }
      const hatch = new THREE.CylinderGeometry(0.42, 0.42, 0.5, 12); hatch.translate(cx, y + r + 0.1, cz); painted.push(paint(hatch, STEEL));
      const stripe = lay(new THREE.CylinderGeometry(r + 0.02, r + 0.02, 0.5, seg, 1, true)); stripe.translate(cx + (alongX ? 0.38 * len : 0), y, cz + (alongX ? 0 : 0.38 * len)); painted.push(paint(stripe, 0xd9682a));
      for (const f of [-0.3, 0.3]) { // concrete cradles
        const s = new THREE.BoxGeometry(alongX ? 0.6 : 2 * r * 0.8, 0.55 + r * 0.45, alongX ? 2 * r * 0.8 : 0.6); s.translate(cx + (alongX ? f * len : 0), b.minY + (0.55 + r * 0.45) / 2, cz + (alongX ? 0 : f * len)); concrete.push(s);
      }
    } else if (b.draw === 'ball') {
      const r = w / 2, y = b.maxY - r;
      const g = new THREE.SphereGeometry(r, seg, low ? 10 : 16); g.translate(cx, y, cz); painted.push(paint(g, 0xe6e4dd));
      const ring = new THREE.TorusGeometry(r + 0.04, 0.07, 6, seg); ring.rotateX(Math.PI / 2); ring.translate(cx, y, cz); painted.push(paint(ring, STEEL));
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; tube(painted, V(cx + Math.cos(a) * r * 0.86, b.minY, cz + Math.sin(a) * r * 0.86), V(cx + Math.cos(a) * r * 0.86, y - r * 0.3, cz + Math.sin(a) * r * 0.86), 0.13, STEEL, 8); }
      const cap = new THREE.CylinderGeometry(0.35, 0.35, 0.4, 10); cap.translate(cx, y + r, cz); painted.push(paint(cap, STEEL));
    } else if (b.draw === 'pipes') {
      const len = Math.max(w, d), s0 = alongX ? b.minX : b.minZ;
      const P = (s, y, o) => (alongX ? V(s, b.minY + y, cz + o) : V(cx + o, b.minY + y, s));
      for (const [y, o, r, hex] of [[0.8, -0.2, 0.12, 0xb8973a], [0.8, 0.18, 0.1, 0xaab0b6], [0.36, 0, 0.15, 0x7d5142]]) tube(painted, P(s0, y, o), P(s0 + len, y, o), r, hex, low ? 8 : 12);
      for (let s = s0 + 0.6; s < s0 + len; s += 2.6) { // trestles
        bar(painted, P(s, 0, -0.36), P(s, 1.0, -0.36), 0.08, STEEL); bar(painted, P(s, 0, 0.36), P(s, 1.0, 0.36), 0.08, STEEL);
        bar(painted, P(s, 0.58, -0.4), P(s, 0.58, 0.4), 0.08, STEEL); bar(painted, P(s, 0.12, -0.4), P(s, 0.12, 0.4), 0.08, STEEL);
      }
    } else if (b.draw === 'reel') { // a cable drum: two wooden cheeks, the cable wound between them
      const r = h / 2, thick = Math.min(w, d), turn = (g) => { g.rotateZ(Math.PI / 2); if (w > d) g.rotateY(Math.PI / 2); g.translate(cx, b.minY + r, cz); return g; };
      for (const s of [-1, 1]) { const cheek = new THREE.CylinderGeometry(r, r, 0.09, seg); cheek.translate(0, s * (thick / 2 - 0.045), 0); wood.push(turn(cheek)); }
      painted.push(paint(turn(new THREE.CylinderGeometry(r * 0.62, r * 0.62, thick - 0.18, seg, 1, true)), 0x23262b));
      painted.push(paint(turn(new THREE.CylinderGeometry(0.09, 0.09, thick + 0.08, 8)), STEEL));
    } else if (b.draw === 'ring') { // a length of concrete pipe lying on its side
      const r = h / 2, len = Math.max(w, d);
      const g = new THREE.LatheGeometry([[r - 0.16, -len / 2], [r, -len / 2], [r, len / 2], [r - 0.16, len / 2], [r - 0.16, -len / 2]].map(([a, y]) => new THREE.Vector2(a, y)), seg);
      lay(g); g.translate(cx, b.minY + r, cz); concrete.push(g);
    }
  }
  const add = (list, material) => {
    if (!list.length) return;
    const m = new THREE.Mesh(mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { g.deleteAttribute('color'); return g; })), material);
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
  };
  if (painted.length) {
    const m = new THREE.Mesh(mergeGeometries(painted), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 }));
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }
  add(concrete, mat('stone', 0xa9a59c)); add(wood, mat('planks', 0x9a7a52));
}

// ---------- rails ----------
function tracks(scene, MAP, mat, scaleOf, low) {
  const steelParts = [], ties = [], slabs = [];
  const all = MAP.rails.concat(MAP.rails.map((r) => ({ ...r, x: -r.x, z0: -r.z0, z1: -r.z1 })));
  for (const r of all) {
    const len = Math.abs(r.z1 - r.z0), slope = r.y1 !== r.y0;
    for (const o of [-0.76, 0.76]) {
      bar(steelParts, V(r.x + o, r.y0 + 0.17, r.z0), V(r.x + o, r.y1 + 0.17, r.z1), 0.09, 0x5d5148);
    }
    const count = Math.floor(len / 0.62);
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count, g = new THREE.BoxGeometry(2.5, 0.12, 0.24);
      g.translate(r.x, r.y0 + (r.y1 - r.y0) * f + 0.06, r.z0 + (r.z1 - r.z0) * f); ties.push(g);
    }
    if (slope) { // the ramp: a smooth slab laid over the steps you actually walk on
      const g = new THREE.BoxGeometry(6, 0.08, Math.hypot(len, r.y1 - r.y0));
      const uv = g.attributes.uv, nrm = g.attributes.normal, k = scaleOf('paving') || 4.4, L = g.parameters.depth; // the slabs keep their size
      for (let i = 0; i < uv.count; i++) { const side = Math.abs(nrm.getX(i)) > 0.5, top = Math.abs(nrm.getY(i)) > 0.5; uv.setXY(i, uv.getX(i) * (side ? L : 6) / k, uv.getY(i) * (top ? L : 0.08) / k); }
      g.rotateX(-Math.atan((r.y1 - r.y0) / (r.z1 - r.z0)));
      g.translate(r.x, (r.y0 + r.y1) / 2 - 0.01, (r.z0 + r.z1) / 2); slabs.push(g);
    }
  }
  const rails = new THREE.Mesh(mergeGeometries(steelParts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.7 }));
  rails.receiveShadow = true; scene.add(rails);
  const tie = new THREE.Mesh(mergeGeometries(ties), mat('stone', 0x8f8a80)); tie.receiveShadow = true; scene.add(tie);
  if (slabs.length) { const s = new THREE.Mesh(mergeGeometries(slabs), mat('paving', 0xb1ada3)); s.receiveShadow = true; s.castShadow = !low; scene.add(s); }
}

// ---------- caged lamps in the bunkers and the trench ----------
function lamps(scene, MAP) {
  if (!MAP.lamps?.length) return;
  const glow = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.9, 1.0), fog: false }), MAP.lamps.length);
  const cage = [], M = new THREE.Matrix4();
  MAP.lamps.forEach(([x, y, z, f], i) => {
    const s = f === 'z+' ? 1 : -1;
    glow.setMatrixAt(i, M.makeTranslation(x, y, z + s * 0.16));
    const base = new THREE.BoxGeometry(0.2, 0.2, 0.1); base.translate(x, y + 0.02, z + s * 0.05); cage.push(paint(base, DARK));
    const ring = new THREE.TorusGeometry(0.14, 0.015, 4, 10); ring.translate(x, y, z + s * 0.16); cage.push(paint(ring, DARK));
    const hoop = new THREE.TorusGeometry(0.14, 0.015, 4, 10); hoop.rotateY(Math.PI / 2); hoop.translate(x, y, z + s * 0.16); cage.push(paint(hoop, DARK));
  });
  scene.add(glow, new THREE.Mesh(mergeGeometries(cage), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.5 })));
}

// ---------- a door, vents and a warning plate on each transformer house ----------
function houses(scene, MAP) {
  const out = [];
  for (const b of MAP.boxes) {
    if (!b.house) continue;
    const s = Math.sign((b.minZ + b.maxZ) / 2) || 1, z = s < 0 ? b.maxZ : b.minZ, cx = (b.minX + b.maxX) / 2, o = -s * 0.03; // the side that faces the middle of the map
    const plate = (x, y, w, h, hex, t = 0.05) => { const g = new THREE.BoxGeometry(w, h, t); g.translate(x, b.minY + y, z + o); out.push(paint(g, hex)); };
    plate(cx - 1.2, 1.05, 1.1, 2.1, 0x4c5a4a); plate(cx - 1.2, 1.5, 0.22, 0.22, YELLOW, 0.07);
    for (const y of [3.0, 3.25, 3.5]) plate(cx + 1.4, y, 1.5, 0.12, DARK, 0.08);
    plate(cx + 1.4, 1.5, 0.5, 0.5, YELLOW, 0.06);
    const pipe = new THREE.CylinderGeometry(0.16, 0.16, 1.1, 10); pipe.translate(cx + 1.6, b.maxY + 0.55, (b.minZ + b.maxZ) / 2 + s * 1.2); out.push(paint(pipe, STEEL));
  }
  if (out.length) { const m = new THREE.Mesh(mergeGeometries(out), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 })); m.castShadow = m.receiveShadow = true; scene.add(m); }
}

// ---------- the steppe beyond the fence, and the horizon ----------
const FAR = 238, EYE = 3;
export async function steppe(scene, MAP, mat, scaleOf, horizon) {
  // flat ground out to where the haze swallows it (the fence stands on its inner edge)
  const b = MAP.bounds, k = 19, R = 320; // a coarser repeat than inside the fence: from a mast you would see the pattern
  const shape = new THREE.Shape([[-R, -R], [R, -R], [R, R], [-R, R]].map(([x, z]) => new THREE.Vector2(x, z)));
  shape.holes.push(new THREE.Path([[b.minX - 2.5, b.minZ - 2.5], [b.minX - 2.5, b.maxZ + 2.5], [b.maxX + 2.5, b.maxZ + 2.5], [b.maxX + 2.5, b.minZ - 2.5]].map(([x, z]) => new THREE.Vector2(x, z))));
  const g = new THREE.ShapeGeometry(shape); g.rotateX(Math.PI / 2); // faces up after the flip below
  const uv = g.attributes.uv, pos = g.attributes.position, nrm = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) { uv.setXY(i, pos.getX(i) / k, pos.getZ(i) / k); nrm.setXYZ(i, 0, 1, 0); }
  g.index.array.reverse();
  const ground = new THREE.Mesh(g, mat('sand', 0xc4b48e, { roughness: 1 }));
  ground.receiveShadow = true; ground.position.y = -0.01; scene.add(ground);
  // the far horizon: a photo of the steppe wrapped round the map, twice, each second copy mirrored
  const tex = await new THREE.TextureLoader().loadAsync(asset('/textures/baikonur/steppe.webp'));
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.MirroredRepeatWrapping; tex.repeat.x = 4; tex.anisotropy = 8;
  const H = (2 * Math.PI * FAR / 4) * (tex.image.height / tex.image.width), LINE = 0.115; // LINE: how far up the picture the horizon is
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(FAR, FAR, H, 64, 1, true), new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, haze: { value: horizon }, rep: { value: 4 } },
    transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform vec3 haze; uniform float rep; varying vec2 vUv;
      void main() {
        float u = vUv.x * rep, f = fract(u); if (mod(floor(u), 2.0) > 0.5) f = 1.0 - f;
        vec3 c = texture2D(map, vec2(f, vUv.y)).rgb;
        c = mix(c, haze, 0.35);
        gl_FragColor = vec4(c, (1.0 - smoothstep(0.3, 0.75, vUv.y)) * smoothstep(0.0, 0.06, vUv.y));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  cyl.position.y = EYE + H / 2 - H * LINE; cyl.renderOrder = 1e6 + 1; cyl.frustumCulled = false; cyl.name = 'horizon';
  scene.add(cyl);
}

export async function buildBaikonur(scene, MAP, { low = false, mat, scaleOf, horizon }) {
  rocket(scene, low);
  steel(scene, MAP, low);
  round(scene, MAP, mat, low);
  tracks(scene, MAP, mat, scaleOf, low);
  lamps(scene, MAP);
  houses(scene, MAP);
  await steppe(scene, MAP, mat, scaleOf, horizon).catch((e) => console.warn('steppe', e));
}
