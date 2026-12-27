// What is overhead, and a few small things: timber ceilings and hanging lanterns in the Fort,
// beamed ceilings with lamps in the Villa, striped sagging awnings in the desert town, and the
// soft round dot that dust and water drops are drawn with.
// Everything here is only drawn: no collision box is added, moved or removed. Each kind of thing
// is merged into one mesh per material, so a whole map's ceilings cost a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------- a soft round dot for THREE.Points (dust, drops): without it a point is a square ----------
let dot = null;
export function softDot() {
  if (dot) return dot;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'), grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,0.75)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 32, 32);
  dot = new THREE.CanvasTexture(c);
  return dot;
}

// ---------- awnings ----------
// A thin flat box of cloth held up in the air is an awning: it is drawn as a striped sheet that
// sags between its beams, with a scalloped edge hanging down. The box stays as it was for shots.
const isAwning = (b) => b.kind === 'cloth' && !b.hidden && b.maxY - b.minY < 0.1 && b.minY > 1.5 && Math.min(b.maxX - b.minX, b.maxZ - b.minZ) > 1;
export const awningBoxes = (MAP) => new Set(MAP.boxes.filter(isAwning));

function stripes(color) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), col = `#${color.toString(16).padStart(6, '0')}`;
  let s = color || 1;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 4; i++) { // two colours of canvas, the dyed one a little wider
    g.fillStyle = col; g.fillRect(i * 64, 0, 38, 256);
    g.fillStyle = '#e6dcc4'; g.fillRect(i * 64 + 38, 0, 26, 256);
    g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(i * 64 + 36, 0, 2, 256); g.fillRect(i * 64 + 62, 0, 2, 256); // seams
  }
  for (let i = 0; i < 2600; i++) { // the weave, and threads bleached by the sun
    g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${rnd() * 0.1})` : `rgba(255,240,210,${rnd() * 0.12})`;
    rnd() < 0.5 ? g.fillRect(rnd() * 256, rnd() * 256, 1, 6 + rnd() * 16) : g.fillRect(rnd() * 256, rnd() * 256, 5 + rnd() * 12, 1);
  }
  for (let i = 0; i < 26; i++) { // faded patches and dust
    const x = rnd() * 256, y = rnd() * 256, r = 18 + rnd() * 46, grd = g.createRadialGradient(x, y, 0, x, y, r), pale = rnd() < 0.6;
    grd.addColorStop(0, pale ? 'rgba(236,222,190,0.16)' : 'rgba(60,40,20,0.12)'); grd.addColorStop(1, pale ? 'rgba(236,222,190,0)' : 'rgba(60,40,20,0)');
    g.fillStyle = grd; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

function buildAwnings(scene, boxes, low) {
  const byColor = new Map();
  for (const b of boxes) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, alongX = w >= d, len = alongX ? w : d, span = alongX ? d : w;
    const nu = low ? 6 : 12, nv = low ? 4 : 8, sag = Math.min(0.16, span * 0.045), y = b.maxY;
    const pos = [], uv = [], idx = [];
    // along the long side u, across the short one v; it hangs lowest in the middle of its span and ripples a little
    const at = (u, v) => {
      const drop = sag * (1 - (2 * v - 1) ** 2) * (0.8 + 0.2 * Math.cos(u * len * 2.1 + b.minX)), a = u * len, c = v * span;
      return alongX ? [b.minX + a, y - drop, b.minZ + c] : [b.minX + c, y - drop, b.minZ + a];
    };
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { pos.push(...at(i / nu, j / nv)); uv.push((i / nu) * len / 1.6, (j / nv) * span / 1.6); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * (nu + 1) + i; idx.push(k, k + nu + 1, k + 1, k + 1, k + nu + 1, k + nu + 2); }
    // the edge that hangs down on both long sides, cut into scallops
    const n = Math.max(2, Math.round(len / 0.55)), H = 0.2, R = 5;
    for (const v of [0, 1]) for (let i = 0; i < n; i++) {
      const u0 = i / n, u1 = (i + 1) / n, k = pos.length / 3;
      for (let q = 0; q <= R; q++) {
        const f = q / R, u = u0 + (u1 - u0) * f, p = at(u, v);
        pos.push(...p, p[0], p[1] - H * (0.55 + 0.45 * Math.sin(f * Math.PI)), p[2]);
        uv.push(u * len / 1.6, 0, u * len / 1.6, 0.12);
      }
      for (let q = 0; q < R; q++) { const a = k + q * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeVertexNormals();
    if (!byColor.has(b.color)) byColor.set(b.color, []);
    byColor.get(b.color).push(g);
  }
  for (const [color, list] of byColor) {
    // 'leaf': the sun shines through the cloth when it stands between the eye and the sun
    const m = new THREE.Mesh(mergeGeometries(list), new THREE.MeshStandardMaterial({ map: stripes(color), roughness: 0.95, metalness: 0, side: THREE.DoubleSide, userData: { look: 'leaf' } }));
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }
}

// ---------- ceilings ----------
const over = (b, x0, x1, y0, y1, z0, z1) => b.minX < x1 && b.maxX > x0 && b.minY < y1 && b.maxY > y0 && b.minZ < z1 && b.maxZ > z0;

export function buildCeilings(scene, MAP, { surfaceMat, scaleOf, low = false }) {
  const awn = [...awningBoxes(MAP)];
  if (awn.length) buildAwnings(scene, awn, low);
  if (MAP.id !== 'fort' && MAP.id !== 'villa') return;

  const groups = new Map(); // one mesh per material
  const put = (geo, mat) => { if (!groups.has(mat)) groups.set(mat, []); groups.get(mat).push(geo.index ? geo.toNonIndexed() : geo); };
  // a box with its pictures sized in metres, like the map's own boxes
  const box = (x0, x1, y0, y1, z0, z1, mat, s = 2) => {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0, g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal;
    for (let i = 0; i < uv.count; i++) { const nx = Math.abs(n.getX(i)) > 0.5, ny = Math.abs(n.getY(i)) > 0.5; uv.setXY(i, uv.getX(i) * (nx ? d : w) / s, uv.getY(i) * (ny ? d : h) / s); }
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); put(g, mat);
  };
  // a sheet facing down; `turn` lays its picture the other way (boards run across the beams)
  const sheet = (x0, x1, z0, z1, y, mat, s, turn) => {
    const w = x1 - x0, d = z1 - z0, g = new THREE.PlaneGeometry(w, d), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) { const u = uv.getX(i) * w / s, v = uv.getY(i) * d / s; uv.setXY(i, turn ? v : u, turn ? u : v); }
    g.rotateX(Math.PI / 2); g.translate((x0 + x1) / 2, y, (z0 + z1) / 2); put(g, mat);
  };
  const solid = MAP.boxes.filter((b) => !b.ground && !b.tree);
  // the floor under a point of a ceiling, if a clear one is there: [height] or null
  const floorUnder = (x, z, y) => {
    let top = -Infinity;
    for (const b of MAP.boxes) if (b.maxY < y - 1.9 && b.maxY > top && over(b, x - 0.6, x + 0.6, -99, 99, z - 0.6, z + 0.6) && b.minX < x - 0.6 && b.maxX > x + 0.6 && b.minZ < z - 0.6 && b.maxZ > z + 0.6) top = b.maxY;
    if (top < -50 || y - top > 4.6) return null;
    return solid.some((b) => over(b, x - 0.5, x + 0.5, top + 0.05, y - 0.05, z - 0.5, z + 0.5)) ? null : top;
  };
  const glows = [], pools = []; // lamps: a halo round each, and its light on the floor below
  const lamp = (x, y, z, r) => { glows.push(x, y, z); const f = floorUnder(x, z, y); if (f !== null) pools.push([x, f + 0.02, z, r]); };

  if (MAP.id === 'fort') {
    const beam = surfaceMat('planks', 0x6a4f34, { emissive: 0x120d08 }), boards = surfaceMat('planks', 0xcfae84, { emissive: 0x30261a, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const rib = surfaceMat('stone', 0xb9b2a4), iron = new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.7, metalness: 0.6 });
    const pane = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.7, 0.8) });
    const ps = scaleOf('planks'), ss = scaleOf('stone');
    for (const b of solid) {
      const w = b.maxX - b.minX, d = b.maxZ - b.minZ, h = b.maxY - b.minY;
      if (b.hidden || b.look || b.kind !== 'stone' || h > 0.7 || Math.min(w, d) < 1.8 || (b.minY < 2 && b.minY > -0.3)) continue;
      const alongX = w >= d, len = alongX ? w : d, y = b.minY, vault = y < 0; // the crypt is stone all over: ribs, not timber
      const n = Math.max(1, Math.round(len / (vault ? 3 : 2.2))), bw = vault ? 0.34 : 0.2, bd = vault ? 0.26 : 0.2;
      for (let i = 0; i < n; i++) {
        const c = (alongX ? b.minX : b.minZ) + (i + 0.5) * len / n;
        if (alongX) box(c - bw / 2, c + bw / 2, y - bd, y, b.minZ, b.maxZ, vault ? rib : beam, vault ? ss : ps);
        else box(b.minX, b.maxX, y - bd, y, c - bw / 2, c + bw / 2, vault ? rib : beam, vault ? ss : ps);
      }
      if (vault) continue;
      sheet(b.minX, b.maxX, b.minZ, b.maxZ, y - 0.025, boards, ps, !alongX);
      // a lantern on a chain under the big ceilings
      if (y > 8 || w * d < 50 || Math.min(w, d) < 3.4) continue;
      for (const f of len > 20 ? [0.25, 0.75] : [0.5]) {
        const x = alongX ? b.minX + (Math.floor(f * n) + 1) * len / n : (b.minX + b.maxX) / 2, z = alongX ? (b.minZ + b.maxZ) / 2 : b.minZ + (Math.floor(f * n) + 1) * len / n;
        if (solid.some((o) => over(o, x - 0.4, x + 0.4, y - 1.4, y - 0.05, z - 0.4, z + 0.4))) continue;
        const top = y - 0.02, cy = y - 0.78; // between two beams
        const chain = new THREE.CylinderGeometry(0.012, 0.012, 0.5, 5); chain.translate(x, top - 0.25, z); put(chain, iron);
        const cap = new THREE.ConeGeometry(0.17, 0.12, 6); cap.translate(x, cy + 0.2, z); put(cap, iron);
        const base = new THREE.CylinderGeometry(0.12, 0.09, 0.04, 6); base.translate(x, cy - 0.16, z); put(base, iron);
        for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + Math.PI / 6, bar = new THREE.CylinderGeometry(0.01, 0.01, 0.3, 4); bar.translate(x + Math.cos(a) * 0.125, cy, z + Math.sin(a) * 0.125); put(bar, iron); }
        const glass = new THREE.CylinderGeometry(0.105, 0.095, 0.28, 6); glass.translate(x, cy, z); put(glass, pane);
        lamp(x, cy, z, 3.2);
      }
    }
  }

  if (MAP.id === 'villa') {
    // the mansion's rooms on both floors and the guest house: [x0, x1, z0, z1, height of the ceiling]
    // (upstairs it hangs under the block that carries the cornice, props-villa.js)
    const ROOMS = [[-13.8, -5.15, -14.85, -6.2, 3.485], [-13.8, -5.15, -25.8, -15.15, 3.485], [5.15, 13.8, -12.85, -6.2, 3.485], [5.15, 8.35, -15.85, -13.15, 3.485], [8.65, 13.8, -15.85, -13.15, 3.485], [5.15, 13.8, -25.8, -16.15, 3.485], [-4.85, 4.85, -25.8, -20, 3.485], [-4.85, 4.85, -12.5, -6.2, 3.485], [-13.8, 13.8, -25.8, -6.2, 6.785], [22.2, 33.8, -45.8, -38.2, 3.36]];
    const ps = scaleOf('plaster'), ws = scaleOf('parquet');
    // a ceiling only ever gets light bounced off the floor; it keeps a little glow of its own so white stays white
    const white = surfaceMat('plaster', 0xfbf8f0, { emissive: 0x8a8272 }), trim = surfaceMat('plaster', 0xf3eee2, { emissive: 0x6c665a });
    const wood = surfaceMat('parquet', 0x6b4a30), brass = new THREE.MeshStandardMaterial({ color: 0xc79a3a, roughness: 0.3, metalness: 1 });
    const shade = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.3, 2.0, 1.5) });
    for (const [x0, x1, z0, z1, y] of ROOMS) {
      const w = x1 - x0, d = z1 - z0, alongX = w >= d, len = alongX ? w : d;
      sheet(x0, x1, z0, z1, y, white, ps, false);
      // dark beams across the room, a moulding where the ceiling meets the walls
      const n = Math.max(2, Math.round(len / 2.3));
      for (let i = 0; i < n; i++) {
        const c = (alongX ? x0 : z0) + (i + 0.5) * len / n;
        if (alongX) box(c - 0.08, c + 0.08, y - 0.17, y, z0, z1, wood, ws); else box(x0, x1, y - 0.17, y, c - 0.08, c + 0.08, wood, ws);
      }
      for (const [a, b, c, e] of [[x0, x1, z0, z0 + 0.12], [x0, x1, z1 - 0.12, z1], [x0, x0 + 0.12, z0, z1], [x1 - 0.12, x1, z0, z1]]) box(a, b, y - 0.14, y, c, e, trim, ps);
      // lamps: a glass bowl on a brass ring, between the beams
      const across = alongX ? d : w, m = Math.max(1, Math.round(across / 6));
      for (let i = 1; i < n; i += 2) for (let j = 0; j < m; j++) {
        const a = (alongX ? x0 : z0) + i * len / n, c = (alongX ? z0 : x0) + (j + 0.5) * across / m, x = alongX ? a : c, z = alongX ? c : a;
        if (solid.some((o) => over(o, x - 0.5, x + 0.5, y - 1.2, y - 0.03, z - 0.5, z + 0.5))) continue; // a wall, the chandelier
        const ring = new THREE.CylinderGeometry(0.2, 0.2, 0.03, 16); ring.translate(x, y - 0.015, z); put(ring, brass);
        const bowl = new THREE.SphereGeometry(0.17, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); bowl.scale(1, 0.6, 1); bowl.translate(x, y - 0.03, z); put(bowl, shade);
        lamp(x, y - 0.1, z, 2.6);
      }
    }
  }

  for (const [mat, list] of groups) {
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.castShadow = false; m.receiveShadow = !mat.isMeshBasicMaterial; scene.add(m);
  }
  if (!glows.length) return;
  const halo = new THREE.BufferGeometry(); halo.setAttribute('position', new THREE.Float32BufferAttribute(glows, 3));
  const warm = MAP.id === 'fort' ? 0xff9a40 : 0xffd9a0;
  const pts = new THREE.Points(halo, new THREE.PointsMaterial({ map: softDot(), color: warm, size: MAP.id === 'fort' ? 1.5 : 1.1, sizeAttenuation: true, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  scene.add(pts);
  if (!pools.length) return;
  const list = pools.map(([x, y, z, r]) => { const g = new THREE.PlaneGeometry(r * 2, r * 2); g.rotateX(-Math.PI / 2); g.translate(x, y, z); return g; });
  const pool = new THREE.Mesh(mergeGeometries(list), new THREE.MeshBasicMaterial({ map: softDot(), color: warm, transparent: true, opacity: MAP.id === 'fort' ? 0.2 : 0.12, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  pool.renderOrder = 2; scene.add(pool);
}
