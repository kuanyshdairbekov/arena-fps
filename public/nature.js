// Trees: coconut palms with real leaflets, fruit trees with branches and leaf sprays, a cherry in
// blossom. One shared breeze moves them all. Only the trunks collide (see the map files).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lookPatch, lookKey } from './look.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const wind = { value: 0 };
export const blowWind = (now) => { wind.value = (now / 1000) % 6283; };

// Leaves are lit by the direction the crown faces from both sides (light passes through a leaf),
// and flutter: the further from the stem (uv.y), the more.
function leafMaterial(opts, amp) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.62, side: THREE.DoubleSide, userData: { look: 'leaf' }, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.wind = wind;
    sh.vertexShader = 'uniform float wind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { float g = wind * 1.1 + position.x * 0.35 + position.z * 0.27, k = ${amp.toFixed(3)} * (0.35 + uv.y);
        transformed += k * vec3(sin(g) + 0.4 * sin(wind * 3.1 + position.y * 3.0 + position.x * 2.0), 0.5 * sin(g * 1.7 + position.z * 1.5), cos(g * 0.8) * 0.7); }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    lookPatch(sh, m); // the shared look: baked light, haze, sunlight through the leaf
  };
  m.customProgramCacheKey = () => 'leaf' + amp + lookKey(m);
  return m;
}
function canvas(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------- palms ----------------
let P = null;
function palmMats(rnd) {
  if (P) return P;
  // across: age of the frond (fresh green, sunlit, old gold); up: base of the leaflet to its tip
  const pal = canvas(64, 64, (g) => {
    const at = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
    for (let x = 0; x < 64; x++) {
      const a = x / 63, h = 98 - a * 50, s = 48 + a * 16, l = 21 + a * 19, gr = g.createLinearGradient(0, 64, 0, 0);
      gr.addColorStop(0, at(h, s, l)); gr.addColorStop(0.7, at(h - 5, s, l + 5)); gr.addColorStop(1, at(h - 16 - a * 8, s - 4, l + 9));
      g.fillStyle = gr; g.fillRect(x, 0, 1, 64);
    }
  });
  const bark = canvas(256, 256, (g) => { // four leaf-scar rings per tile, fine vertical cracks
    g.fillStyle = '#9b9082'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) { const v = rnd(); g.fillStyle = v < 0.55 ? `rgba(60,48,38,${rnd() * 0.3})` : `rgba(205,196,180,${rnd() * 0.25})`; g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 1.6, 6 + rnd() * 26); }
    for (let i = 0; i < 4; i++) for (let x = 0; x < 256; x += 2) { const y = i * 64 + 6 + Math.sin(x / 256 * Math.PI * 4 + i) * 3 + rnd() * 2; g.fillStyle = 'rgba(45,34,26,0.62)'; g.fillRect(x, y, 2, 4 + rnd() * 3); g.fillStyle = 'rgba(222,212,194,0.35)'; g.fillRect(x, y + 8, 2, 4); }
  }, true);
  P = {
    leaf: leafMaterial({ map: pal }, 0.03),
    bark: new THREE.MeshStandardMaterial({ map: bark, color: 0xc9bfb2, bumpMap: bark, bumpScale: 2.2, roughness: 0.95 }),
    husk: new THREE.MeshStandardMaterial({ color: 0x6d5434, roughness: 1 }),
    nut: new THREE.MeshStandardMaterial({ color: 0x7f8a35, roughness: 0.5 }),
  };
  return P;
}
// One frond: an arching rib with hanging leaflets on both sides, along +x
function frond(o, len, rise, bend, age, rnd, low) {
  const N = 10, pts = [V(0, 0, 0)];
  for (let i = 1; i <= N; i++) { const t = (i - 0.5) / N, a = rise - bend * Math.pow(t, 1.25); pts.push(pts[i - 1].clone().add(V(Math.cos(a), Math.sin(a), 0).multiplyScalar(len / N))); }
  const at = (t) => { const f = Math.min(N - 1e-4, t * N), i = Math.floor(f); return pts[i].clone().lerp(pts[i + 1], f - i); };
  const dir = (t) => { const i = Math.min(N - 1, Math.floor(t * N)); return pts[i + 1].clone().sub(pts[i]).normalize(); };
  const vert = (p, n, v, u = age) => { o.pos.push(p.x, p.y, p.z); o.nrm.push(n.x, n.y, n.z); o.uv.push(Math.min(0.98, Math.max(0.02, u)), v); return o.pos.length / 3 - 1; };
  let prev = null; // rib
  for (let i = 0; i <= N; i++) {
    const p = pts[i], r = 0.034 * (1 - i / N) + 0.005, ring = [V(0, r, 0), V(0, -r * 0.4, r), V(0, -r * 0.4, -r)].map((d) => vert(p.clone().add(d), V(0, 1, d.z * 8).normalize(), 0.5, age * 0.5 + 0.5));
    if (prev) for (let k = 0; k < 3; k++) { const a = prev[k], b = prev[(k + 1) % 3], c = ring[k], d = ring[(k + 1) % 3]; o.idx.push(a, c, b, b, c, d); }
    prev = ring;
  }
  const count = low ? 14 : 23;
  for (let i = 0; i < count; i++) for (const s of [-1, 1]) {
    const t = 0.13 + 0.87 * ((i + (s > 0 ? 0.5 : 0) + rnd() * 0.3) / count), p = at(Math.min(1, t)), f = dir(Math.min(0.99, t));
    const l = (0.16 + 0.72 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.14 + t * 0.78)), 0.8)) * (0.88 + rnd() * 0.24), w = low ? 0.05 : 0.036;
    const out = f.clone().multiplyScalar(0.42 + t * 0.5).add(V(0, 0.22 - 0.25 * t, s)).normalize();
    const mid = p.clone().addScaledVector(out, l * 0.5), tip = p.clone().addScaledVector(out, l * 0.9).add(V(0, -l * (0.4 + rnd() * 0.25), 0)), n = V(f.x * -0.15, 1, s * 0.45).normalize();
    const u = age + (rnd() - 0.5) * 0.12 + t * 0.1, wv = f.clone().multiplyScalar(w);
    const a = vert(p.clone().addScaledVector(wv, -0.6), n, 0, u), b = vert(p.clone().addScaledVector(wv, 0.6), n, 0, u);
    const c = vert(mid.clone().sub(wv), n, 0.5, u), d = vert(mid.clone().add(wv), n, 0.5, u), e = vert(tip, V(0, 0.8, s * 0.7).normalize(), 1, u);
    o.idx.push(a, b, c, c, b, d, c, d, e);
  }
}
export function palmTree(H, rnd, low = false) {
  const M = palmMats(rnd), g = new THREE.Group();
  const lean = rnd() * Math.PI * 2, amt = 0.25 + rnd() * 0.3;
  const spine = (t) => { const k = amt * (t * t * 1.3 - Math.sin(t * Math.PI) * 0.16); return V(Math.cos(lean) * k, H * t, Math.sin(lean) * k); };
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  // trunk: swollen foot, slim ringed stem
  const rows = Math.round(H * (low ? 5 : 8)), seg = low ? 9 : 14, pos = [], uv = [], idx = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, c = spine(t), r = (0.118 + 0.035 * (1 - t) + 0.15 * Math.exp(-t * H * 2.1)) * (i % 2 ? 1.035 : 0.985);
    for (let j = 0; j <= seg; j++) { const a = (j / seg) * Math.PI * 2, q = r * (1 + 0.05 * Math.sin(a * 5 + 1) * Math.exp(-t * H * 1.5)); pos.push(c.x + Math.cos(a) * q, c.y, c.z + Math.sin(a) * q); uv.push(j / seg * 2, H * t * 1.7); }
    if (i) for (let j = 0; j < seg; j++) { const a = (i - 1) * (seg + 1) + j, b = a + seg + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); tg.setIndex(idx); tg.computeVertexNormals();
  const trunk = add(tg, M.bark), top = spine(1);
  // fibrous heart and coconuts
  add(new THREE.SphereGeometry(0.2, 10, 8).scale(1, 1.7, 1), M.husk, top.x, top.y + 0.05, top.z);
  for (let i = 0; i < 6; i++) { const a = i * 1.05 + lean; add(new THREE.SphereGeometry(0.115, 10, 8).scale(1, 1.2, 1), i % 3 ? M.nut : M.husk, top.x + Math.cos(a) * 0.25, top.y - 0.14 - (i % 2) * 0.13, top.z + Math.sin(a) * 0.25); }
  // crown in three storeys: young upright, spreading, old and hanging
  const parts = [], n = low ? [5, 7, 6] : [6, 9, 8];
  n.forEach((count, k) => {
    for (let i = 0; i < count; i++) {
      const o = { pos: [], nrm: [], uv: [], idx: [] };
      frond(o, [2.0, 2.75, 2.6][k] + rnd() * 0.45, [1.25, 0.72, 0.1][k] + rnd() * 0.24, [1.35, 1.65, 1.5][k] + rnd() * 0.35, Math.min(1, [0.04, 0.18, 0.55][k] + rnd() * 0.32), rnd, low);
      const f = new THREE.BufferGeometry();
      f.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3)); f.setAttribute('normal', new THREE.Float32BufferAttribute(o.nrm, 3)); f.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2)); f.setIndex(o.idx);
      f.translate(0.1, 0, 0); f.rotateX((rnd() - 0.5) * 0.5); f.rotateY((i + k * 0.37 + rnd() * 0.4) / count * Math.PI * 2);
      f.translate(top.x, top.y + 0.28 - k * 0.12, top.z); parts.push(f);
    }
  });
  add(mergeGeometries(parts), M.leaf);
  return { group: g, trunk };
}

// ---------------- fruit trees and the cherry ----------------
// A branch: tapered tube through three points
function limb(a, b, c, r0, r1, seg = 7) {
  const geo = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, b, c), 7, 1, seg), p = geo.attributes.position, mid = V(0, 0, 0), q = V(0, 0, 0), crv = new THREE.QuadraticBezierCurve3(a, b, c);
  for (let i = 0; i <= 7; i++) { crv.getPointAt(i / 7, mid); const r = r0 + (r1 - r0) * i / 7; for (let j = 0; j <= seg; j++) { const k = i * (seg + 1) + j; q.fromBufferAttribute(p, k).sub(mid).multiplyScalar(r).add(mid); p.setXYZ(k, q.x, q.y, q.z); } }
  const uv = geo.attributes.uv, len = a.distanceTo(c); // bark runs along the branch
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * Math.max(1, Math.round(r0 * 9)), uv.getX(i) * len * 1.1);
  return geo;
}
// Returns { keep: meshes that must not be merged with the rest of the map, animate(dt) }
export function buildTrees(scene, boxes, { rnd, shots, low }) {
  const keep = [], petals = [];
  const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  const barkTex = canvas(256, 256, (g) => {
    g.fillStyle = '#7d6c5a'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 700; i++) { g.strokeStyle = rnd() < 0.6 ? `rgba(35,26,18,${0.15 + rnd() * 0.4})` : `rgba(170,155,135,${rnd() * 0.35})`; g.lineWidth = 1 + rnd() * 2.5; const x = rnd() * 256, y = rnd() * 256; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (rnd() - 0.5) * 14, y + 14, x + (rnd() - 0.5) * 8, y + 20 + rnd() * 34); g.stroke(); }
  }, true);
  const bark = new THREE.MeshStandardMaterial({ map: barkTex, bumpMap: barkTex, bumpScale: 3, roughness: 0.95 });
  // a spray: twigs fanning out of the bottom edge, covered in pointed leaves (or blossoms)
  const spray = (pink) => canvas(512, 512, (g) => {
    for (let k = 0; k < 9; k++) {
      const a0 = -Math.PI / 2 + (k - 4) * 0.27, len = 330 + rnd() * 130;
      g.strokeStyle = pink ? '#5a4038' : '#4d4a2a'; g.lineWidth = 4; g.beginPath(); g.moveTo(256, 500); g.lineTo(256 + Math.cos(a0) * len, 500 + Math.sin(a0) * len); g.stroke();
      for (let i = 0; i < 25; i++) {
        const t = 0.16 + 0.84 * i / 24, x = 256 + Math.cos(a0) * len * t + (rnd() - 0.5) * 34, y = 500 + Math.sin(a0) * len * t + (rnd() - 0.5) * 34;
        g.save(); g.translate(x, y);
        if (pink) { const r = 9 + rnd() * 7, l = 74 + rnd() * 16; for (let q = 0; q < 5; q++) { g.rotate(Math.PI * 0.4); g.fillStyle = `hsl(${336 + rnd() * 14},${62 + rnd() * 20}%,${l}%)`; g.beginPath(); g.ellipse(r * 0.62, 0, r * 0.62, r * 0.45, 0, 0, 7); g.fill(); } g.fillStyle = '#b8486e'; g.beginPath(); g.arc(0, 0, 2.4, 0, 7); g.fill(); } else {
          g.rotate(a0 + (i % 2 ? 1 : -1) * (0.5 + rnd() * 0.6)); const r = 20 + rnd() * 12, h = 84 + rnd() * 24, l = 15 + rnd() * 13;
          g.fillStyle = `hsl(${h},${40 + rnd() * 16}%,${l}%)`; g.beginPath(); g.moveTo(-4, 0); g.quadraticCurveTo(r * 0.6, -r * 0.62, r * 1.5, 0); g.quadraticCurveTo(r * 0.6, r * 0.62, -4, 0); g.fill();
          g.strokeStyle = `hsla(${h - 12},40%,${l + 17}%,0.8)`; g.lineWidth = 1.4; g.beginPath(); g.moveTo(-4, 0); g.lineTo(r * 1.4, 0); g.stroke();
        }
        g.restore();
      }
    }
  });
  const mats = {};
  const cards = { leaf: { pos: [], nrm: [], uv: [], col: [], idx: [] }, pink: { pos: [], nrm: [], uv: [], col: [], idx: [] } };
  const U = V(0, 0, 0), W = V(0, 0, 0), C = V(0, 0, 0);
  // the card grows out of point p along d
  function card(o, p, d, size, shade, soft) {
    U.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(d).normalize().multiplyScalar(size / 2); W.copy(d).multiplyScalar(size);
    const k = o.pos.length / 3;
    for (const [i, j] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      C.copy(p).addScaledVector(U, i).addScaledVector(W, j); o.pos.push(C.x, C.y, C.z);
      const n = soft.clone().addScaledVector(U, i * 0.5 / size).normalize(); o.nrm.push(n.x, n.y, n.z); o.uv.push((i + 1) / 2, j);
      const s = shade * (0.72 + 0.28 * j); o.col.push(s, s, s);
    }
    o.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const wood = [], apples = [], core = { leaf: new THREE.MeshStandardMaterial({ color: 0x1d3315, roughness: 1 }), pink: new THREE.MeshStandardMaterial({ color: 0xa8647e, roughness: 1 }) };
  const blob = new THREE.IcosahedronGeometry(1, 1);
  for (const b of boxes) {
    if (!b.tree || b.tree === 'trunk') continue;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    if (b.tree === 'palm') { const p = palmTree(b.maxY - b.minY, rnd, low); p.group.position.set(cx, b.minY, cz); scene.add(p.group); shots.push(p.trunk); continue; }
    const pink = b.tree === 'sakura', o = cards[pink ? 'pink' : 'leaf'], y0 = b.minY, R = (b.maxX - b.minX) / 2 * 1.12, HY = (b.maxY - b.minY) / 2 * 1.15, mid = V(cx, y0 + HY * 0.95, cz);
    // trunk with a flared foot, splitting into limbs below the crown
    const fork = V(cx + (rnd() - 0.5) * 0.2, y0 - 1.15, cz + (rnd() - 0.5) * 0.2);
    wood.push(limb(V(cx, -0.05, cz), V(cx + (rnd() - 0.5) * 0.18, 1, cz), fork, 0.25, 0.16, 10), new THREE.ConeGeometry(0.36, 0.5, 10).translate(cx, 0.2, cz));
    const nL = pink ? 8 : 7;
    for (let i = 0; i < nL; i++) {
      const a = (i / nL) * Math.PI * 2 + rnd() * 0.5, up = i % 3 === 0 ? 0.6 : (rnd() - 0.6) * 0.7, r = i % 3 === 0 ? 0.35 : 0.72;
      const tip = V(cx + Math.cos(a) * R * r, mid.y + HY * up, cz + Math.sin(a) * R * r), knee = fork.clone().lerp(tip, 0.45).add(V(Math.cos(a) * 0.22, 0.12, Math.sin(a) * 0.22));
      wood.push(limb(fork.clone().add(V(0, -0.08, 0)), knee, tip, 0.1, 0.025));
      for (let j = 0; j < 3; j++) { const q = knee.clone().lerp(tip, 0.25 + j * 0.3), e = q.clone().add(V(rnd() - 0.5, rnd() * 0.7 - 0.1, rnd() - 0.5).multiplyScalar(0.9)); wood.push(limb(q, q.clone().lerp(e, 0.5).add(V(0, 0.08, 0)), e, 0.03, 0.01, 5)); }
      const m = mesh(blob, core[pink ? 'pink' : 'leaf'], tip.x * 0.7 + cx * 0.3, tip.y * 0.7 + mid.y * 0.3, tip.z * 0.7 + cz * 0.3); m.scale.set(0.42, 0.34, 0.42); m.rotation.y = rnd() * 6; shots.push(m);
    }
    const n = low ? 210 : 460;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, e = rnd() * 1.95 - 0.97, q = Math.sqrt(Math.max(0, 1 - e * e)), lump = 0.86 + 0.2 * Math.sin(a * 3 + cx) * Math.cos(e * 4 + cz), f = (0.42 + 0.5 * Math.sqrt(rnd())) * lump;
      const out = V(Math.cos(a) * q, e, Math.sin(a) * q), p = V(cx + out.x * R * f, mid.y + out.y * HY * f, cz + out.z * R * f), d = out.clone().add(V(rnd() - 0.5, rnd() * 0.5 - 0.3, rnd() - 0.5)).normalize();
      card(o, p, d, (low ? 0.8 : 0.6) + rnd() * 0.25, Math.min(1.12, 0.35 + f * 0.75 + e * 0.12), out.clone().add(V(0, 0.45, 0)).normalize());
    }
    if (!pink) {
      for (let i = 0; i < 16; i++) { const a = rnd() * Math.PI * 2, e = rnd() * 1.2 - 0.75, q = Math.sqrt(1 - e * e); apples.push(V(cx + Math.cos(a) * q * R * 0.82, mid.y + e * HY * 0.86, cz + Math.sin(a) * q * R * 0.82)); }
      for (let i = 0; i < 3; i++) { const a = rnd() * Math.PI * 2, r = 0.8 + rnd() * 1.4; apples.push(V(cx + Math.cos(a) * r, 0.07, cz + Math.sin(a) * r)); }
    } else {
      const count = 160, pos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) { pos[i * 3] = cx + (rnd() - 0.5) * 7; pos[i * 3 + 1] = rnd() * 5; pos[i * 3 + 2] = cz + (rnd() - 0.5) * 7; }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffc4da, size: 0.07, transparent: true, opacity: 0.95 })); pts.frustumCulled = false; scene.add(pts);
      petals.push({ pts, cx, cz, top: y0 + 1.5 });
      const carpet = new THREE.Mesh(new THREE.CircleGeometry(3, 24), new THREE.MeshStandardMaterial({ color: 0xf4bfd3, roughness: 1, transparent: true, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -3 }));
      carpet.rotation.x = -Math.PI / 2; carpet.position.set(cx, 0.012, cz); carpet.receiveShadow = true; scene.add(carpet);
    }
  }
  if (wood.length) shots.push(mesh(mergeGeometries(wood.map((g) => { const k = g.index ? g.toNonIndexed() : g; return k; })), bark));
  for (const [k, d] of Object.entries(cards)) {
    if (!d.pos.length) continue;
    const geo = new THREE.BufferGeometry();
    for (const [name, arr, n] of [['position', d.pos, 3], ['normal', d.nrm, 3], ['uv', d.uv, 2], ['color', d.col, 3]]) geo.setAttribute(name, new THREE.Float32BufferAttribute(arr, n));
    geo.setIndex(d.idx);
    mats[k] = leafMaterial({ map: spray(k === 'pink'), vertexColors: true, alphaTest: 0.45, roughness: 0.7 }, 0.028);
    keep.push(mesh(geo, mats[k]));
  }
  if (apples.length) {
    const am = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 10, 8), new THREE.MeshStandardMaterial({ color: 0xb51a22, roughness: 0.35 }), apples.length), m4 = new THREE.Matrix4();
    apples.forEach((p, i) => am.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z))); am.castShadow = true; scene.add(am);
  }
  function animate(dt, now) {
    blowWind(now);
    for (const pe of petals) {
      const a = pe.pts.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) {
        let y = a.getY(i) - dt * (0.35 + (i % 5) * 0.06), x = a.getX(i) + Math.sin(now / 700 + i) * dt * 0.5, z = a.getZ(i) + Math.cos(now / 900 + i * 1.7) * dt * 0.4 + dt * 0.15;
        if (y < 0.02) { y = pe.top + Math.random() * 2; x = pe.cx + (Math.random() - 0.5) * 6; z = pe.cz + (Math.random() - 0.5) * 6; }
        a.setXYZ(i, x, y, z);
      }
      a.needsUpdate = true;
    }
  }
  return { keep, animate };
}
