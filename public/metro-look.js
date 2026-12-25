// Everything the "Metro" map shows that the other maps do not have: vaults over the hall, round
// marble columns with ornament bands, railings, escalators, rails and sleepers, the tunnels going
// on into the dark, chandeliers and lamps, mosaics and signs, the boards that count down to the
// next train, and the trains themselves. Nothing here is solid: what stops (or kills) players is
// in map-metro.js and train.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRAIN, trainNose, trainEta } from './train.js';
import { glbLoader, asset } from './assets.js';

const boxAt = (x0, x1, y0, y1, z0, z1) => { const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return g; };
// texture coordinates in metres, taken from where each corner is: pictures keep their size on every face
function metres(g, k) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    if (ay > 0.6) uv.setXY(i, p.getX(i) / k, p.getZ(i) / k);
    else if (ax > 0.6) uv.setXY(i, p.getZ(i) / k, p.getY(i) / k);
    else uv.setXY(i, p.getX(i) / k, p.getY(i) / k);
  }
  return g;
}
const plain = (g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; };
const merged = (list) => mergeGeometries(list.map(plain));
// a solid with six flat faces from its eight corners: [x, y, z] at the near side (a) and the far side (b), each bottom-left, bottom-right, top-right, top-left
function hexa(a, b) {
  const v = [...a, ...b], quads = [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]], pos = [], uv = [];
  const mid = [0, 1, 2].map((k) => v.reduce((sum, p) => sum + p[k], 0) / 8);
  for (const q of quads) {
    // wind each face so that it looks away from the middle of the solid, whichever way the corners were given
    const [a0, a1, a2] = [v[q[0]], v[q[1]], v[q[2]]], e1 = a1.map((c, k) => c - a0[k]), e2 = a2.map((c, k) => c - a0[k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const out = n[0] * (a0[0] - mid[0]) + n[1] * (a0[1] - mid[1]) + n[2] * (a0[2] - mid[2]) > 0;
    for (const i of out ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { pos.push(...v[q[i]]); uv.push(0, 0); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
const picture = (url, repeat = false) => { const t = new THREE.TextureLoader().load(asset(url)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const FONT = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';

export async function buildMetro(scene, MAP, { sun, look, low = false, mat, scaleOf, clock, play, camera }) {
  const D = MAP.dims, { HX, EX, PZ, WZ, BED, SLAB, L1, TOP } = D;
  const add = (geo, material, { shadow = false } = {}) => { const m = new THREE.Mesh(geo, material); m.castShadow = shadow; m.receiveShadow = false; scene.add(m); return m; };
  const marble = mat('stone', 0xe6dcc6), ceiling = mat('tiles', 0xeee9dc), lining = mat('brick', 0x6a6862), bed = mat('asphalt', 0x56544f), steel = mat('metal', 0xb8bcc2), darkSteel = mat('metal', 0x33363b);
  const K = { stone: scaleOf('stone') || 2.4, tiles: scaleOf('tiles') || 1.6, brick: scaleOf('brick') || 2, asphalt: scaleOf('asphalt') || 3.5, metal: scaleOf('metal') || 2.4 };
  const brass = new THREE.MeshStandardMaterial({ color: 0xc8a04a, roughness: 0.38, metalness: 0.55, emissive: 0x2c2008 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.6 });
  const glow = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), fog: false });

  // ---------- the light of an underground hall ----------
  // No sun reaches here: lamps give a warm even light (the baked grid shades corners and the tunnels),
  // and what is far away sinks into the dark.
  sun.intensity = 0; sun.castShadow = false;
  scene.traverse((o) => { if (o.isHemisphereLight) { o.color.set(0xfff0d8); o.groundColor.set(0x9a8d7a); o.intensity = 1.15; } });
  scene.environmentIntensity = 0.22;
  scene.background = new THREE.Color(0x050505);
  if (scene.userData.sky) scene.userData.sky.visible = false;
  look.uniforms.uLookHaze.value.set(0x0b0a09);
  look.uniforms.uLookAir.value.set(0.0028, 0, 0, 0);
  look.uniforms.uLookShade.value.set(0.96, 0.98, 1.05); look.uniforms.uLookLit.value.set(1.05, 1.0, 0.93);

  // ---------- vaults over the hall ----------
  const SPRING = TOP - 1.7, BEAM = SPRING - 0.4;
  {
    const N = 14, vault = [], wallEnds = [];
    for (const [z0, z1, rise] of [[-4, 4, 1.6], [4, WZ, 1.5], [-WZ, -4, 1.5]]) {
      const g = new THREE.PlaneGeometry(1, 1, 1, N), p = g.attributes.position, uv = g.attributes.uv, zc = (z0 + z1) / 2, hw = (z1 - z0) / 2;
      let arc = 0, last = null;
      for (let j = 0; j <= N; j++) {
        const t = (j / N) * Math.PI, z = zc - hw * Math.cos(t), y = SPRING + rise * Math.sin(t);
        if (last) arc += Math.hypot(z - last[0], y - last[1]);
        last = [z, y];
        for (let i = 0; i < 2; i++) { const k = j * 2 + i, x = i ? HX : -HX; p.setXYZ(k, x, y, z); uv.setXY(k, x / K.tiles, arc / K.tiles); }
      }
      g.computeVertexNormals();
      vault.push(g);
      // the wall that closes the vault off at each end, above the curve
      const s = new THREE.Shape();
      s.moveTo(z0, SPRING);
      for (let j = 1; j <= N; j++) { const t = (j / N) * Math.PI; s.lineTo(zc - hw * Math.cos(t), SPRING + rise * Math.sin(t)); }
      s.lineTo(z1, TOP); s.lineTo(z0, TOP); s.closePath();
      for (const x of [-HX, HX]) { const e = new THREE.ShapeGeometry(s); e.rotateY(-Math.PI / 2); e.translate(x, 0, 0); wallEnds.push(metres(e, K.stone)); }
    }
    const v = add(merged(vault), ceiling); v.material = ceiling.clone(); v.material.side = THREE.DoubleSide; v.material.userData = { look: 'world' };
    const w = add(merged(wallEnds), marble); w.material = marble.clone(); w.material.side = THREE.DoubleSide; w.material.userData = { look: 'world' };
    // beams along the column rows and cornices on the walls: what the vaults rest on
    const beams = [];
    for (const s of [1, -1]) {
      beams.push(metres(boxAt(-HX, HX, BEAM, SPRING, s * 3.5, s * 4.5), K.stone));
      beams.push(metres(boxAt(-HX, HX, SPRING - 0.25, SPRING, s * (WZ - 0.3), s * WZ), K.stone));
    }
    add(merged(beams), marble);
  }

  // ---------- columns ----------
  {
    const frieze = picture('/textures/metro/frieze.webp', true);
    const band = new THREE.MeshStandardMaterial({ map: frieze, roughness: 0.5, metalness: 0.15 });
    const shafts = [], gold = [], bands = [], seg = low ? 20 : 32;
    for (const b of MAP.boxes) {
      if (!b.round) continue;
      const r = (b.maxX - b.minX) / 2, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2, y0 = b.minY, y1 = b.minY < 1 ? BEAM : b.maxY, h = y1 - y0;
      const g = new THREE.CylinderGeometry(r, r, h, seg, 1, true);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * r / K.stone, uv.getY(i) * h / K.stone);
      g.translate(x, y0 + h / 2, z); shafts.push(g);
      const ring = (rr0, rr1, hh, y) => { const q = new THREE.CylinderGeometry(rr1, rr0, hh, seg, 1, false); q.translate(x, y + hh / 2, z); return q; };
      gold.push(ring(r + 0.13, r + 0.13, 0.22, y0), ring(r + 0.05, r + 0.05, 0.1, y0 + 0.22), ring(r, r + 0.2, 0.34, y1 - 0.46), ring(r + 0.24, r + 0.24, 0.12, y1 - 0.12));
      for (const y of [y0 + 1.35, y1 - 1.25]) { // an ornament band: the picture goes once round the column
        const q = new THREE.CylinderGeometry(r + 0.012, r + 0.012, 0.44, seg, 1, true);
        q.translate(x, y + 0.22, z); bands.push(q);
        gold.push(ring(r + 0.035, r + 0.035, 0.04, y - 0.04), ring(r + 0.035, r + 0.035, 0.04, y + 0.44));
      }
    }
    add(merged(shafts), marble); add(merged(gold), brass); add(merged(bands), band);
    // the same ornament as a frieze along the hall's walls, under the vaults
    const run = [];
    for (const s of [1, -1]) { const g = new THREE.PlaneGeometry(2 * HX, 0.62); if (s > 0) g.rotateY(Math.PI); g.translate(0, SPRING - 0.62, s * (WZ - 0.012)); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (2 * HX / 4.1)); run.push(g); }
    add(merged(run), band);
  }

  // ---------- railings: posts, a handrail and two thin rails ----------
  {
    const parts = [];
    const tube = (a, b, r) => { const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r, r, d.length(), low ? 5 : 8); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return g; };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const fence = (a, b, h0 = 0, h1 = 0) => { // from a to b (points on the floor); the floor rises from h0 to h1
      const len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.round(len / 1.5));
      const at = (t, up) => V(a.x + (b.x - a.x) * t, a.y + h0 + (b.y + h1 - a.y - h0) * t + up, a.z + (b.z - a.z) * t);
      for (let i = 0; i <= n; i++) parts.push(tube(at(i / n, 0), at(i / n, 1.03), 0.022));
      parts.push(tube(at(0, 1.04), at(1, 1.04), 0.034), tube(at(0, 0.7), at(1, 0.7), 0.012), tube(at(0, 0.36), at(1, 0.36), 0.012));
    };
    for (const b of MAP.boxes) {
      if (!b.rail) continue;
      const alongX = b.maxX - b.minX > b.maxZ - b.minZ, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
      if (alongX) fence(V(b.minX, b.minY, z), V(b.maxX, b.minY, z)); else fence(V(x, b.minY, b.minZ), V(x, b.minY, b.maxZ));
    }
    for (const f of MAP.flights) for (const z of [f.a + 0.04, f.b - 0.04]) fence(V(f.p0, f.y0, z), V(f.p1, f.y0, z), 0.1, f.y1 - f.y0);
    add(merged(parts), brass);
  }

  // ---------- escalators ----------
  {
    const steps = [], noses = [], sides = [], clad = [], rails = [];
    for (const e of MAP.escalators) {
      const dir = Math.sign(e.p1 - e.p0), run = Math.abs(e.p1 - e.p0) / e.n, rise = (e.y1 - e.y0) / e.n;
      for (let i = 0; i < e.n; i++) {
        const a = e.p0 + dir * i * run, b = a + dir * run, top = e.y0 + (i + 1) * rise;
        for (const [z0, z1] of e.lanes) {
          steps.push(metres(boxAt(a, b, top - rise - 0.02, top, z0, z1), 0.5));
          noses.push(boxAt(a, a + dir * 0.035, top - 0.03, top + 0.004, z0 + 0.03, z1 - 0.03));
        }
      }
      // the sloped walls between the lanes, with a rubber handrail on top
      const [xa, xb] = dir > 0 ? [e.p0, e.p1] : [e.p1, e.p0], [ya, yb] = dir > 0 ? [e.y0, e.y1] : [e.y1, e.y0];
      for (const [z0, z1] of e.sides) {
        const outer = Math.abs(z0) >= 3 || Math.abs(z1) > 3, lo = (y) => (outer ? 0 : y - 0.15), hi = (y) => y + 1.0;
        const side = (y0f, y1f, zz0, zz1) => hexa(
          [[xa, y0f(ya), zz0], [xb, y0f(yb), zz0], [xb, y1f(yb), zz0], [xa, y1f(ya), zz0]],
          [[xa, y0f(ya), zz1], [xb, y0f(yb), zz1], [xb, y1f(yb), zz1], [xa, y1f(ya), zz1]]);
        (outer ? clad : sides).push(side(lo, hi, z0, z1));
        rails.push(side(hi, (y) => y + 1.07, z0 - 0.02, z1 + 0.02));
      }
    }
    add(merged(steps), darkSteel);
    add(merged(noses), new THREE.MeshStandardMaterial({ color: 0xd9a514, roughness: 0.7 }));
    add(merged(sides), new THREE.MeshStandardMaterial({ color: 0xaeb3ba, roughness: 0.5, metalness: 0.1 }));
    add(merged(clad.map((g) => metres(g, K.stone))), marble); // the outer sides stand on the floor, faced with the hall's marble
    add(merged(rails), rubber);
  }

  // ---------- tracks, and the tunnels beyond the map ----------
  const FAR = 150;
  {
    const rail = [], cover = [], tube = [], floor = [];
    for (const tr of MAP.trains) {
      for (const s of [1, -1]) rail.push(boxAt(-FAR, FAR, tr.y, tr.y + 0.15, tr.z + s * 0.76 - 0.035, tr.z + s * 0.76 + 0.035));
      const out = Math.sign(tr.z);
      cover.push(boxAt(-FAR, FAR, tr.y + 0.2, tr.y + 0.36, tr.z + out * 1.62, tr.z + out * 1.78)); // the live rail under its yellow cover
      for (const sx of [1, -1]) { // inside the map the tunnel's roof is the ticket hall's slab: line it like the walls
        const g = new THREE.PlaneGeometry(EX + 0.8 - HX, WZ - PZ); g.rotateX(Math.PI / 2); g.translate(sx * (HX + EX + 0.8) / 2, SLAB - 0.012, out * (PZ + WZ) / 2);
        tube.push(metres(g, K.brick));
      }
      for (const sx of [1, -1]) {
        const a = sx * (EX + 0.8), b = sx * FAR, z0 = out * PZ, z1 = out * WZ;
        floor.push(metres(boxAt(a, b, tr.y - 0.4, tr.y, z0, z1), K.asphalt));
        tube.push(metres(boxAt(a, b, tr.y, SLAB, z0 - out * 0.4, z0), K.brick), metres(boxAt(a, b, tr.y, SLAB, z1, z1 + out * 0.4), K.brick), metres(boxAt(a, b, SLAB, SLAB + 0.4, z0, z1), K.brick));
      }
    }
    add(merged(rail), new THREE.MeshStandardMaterial({ color: 0x8d9299, roughness: 0.32, metalness: 0.7 }));
    add(merged(cover), new THREE.MeshStandardMaterial({ color: 0xc79a1e, roughness: 0.7 }));
    add(merged(tube), lining); add(merged(floor), bed);
    const sleeper = new THREE.BoxGeometry(0.24, 0.1, 2.5), per = Math.floor((2 * 70) / 0.68);
    const ties = new THREE.InstancedMesh(sleeper, new THREE.MeshStandardMaterial({ color: 0x4a4742, roughness: 0.95 }), per * MAP.trains.length);
    const M = new THREE.Matrix4();
    MAP.trains.forEach((tr, t) => { for (let i = 0; i < per; i++) ties.setMatrixAt(t * per + i, M.makeTranslation(-70 + i * 0.68, tr.y + 0.04, tr.z)); });
    ties.frustumCulled = false;
    scene.add(ties);
  }

  // ---------- lamps ----------
  const bulbs = [], chandelierAt = [];
  {
    const metal = [], warm = glow(2.6, 2.0, 1.25);
    const halo = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 1, 32, 32, 32); r.addColorStop(0, 'rgba(255,225,170,0.85)'); r.addColorStop(0.35, 'rgba(255,200,120,0.25)'); r.addColorStop(1, 'rgba(255,190,110,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
    const haloMat = new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true });
    for (const [x, , z] of MAP.chandeliers) {
      const crown = TOP - 0.12, y = SPRING - 0.55;
      const rod = new THREE.CylinderGeometry(0.02, 0.02, crown - y, 6); rod.translate(x, (crown + y) / 2, z); metal.push(rod);
      const ring = new THREE.TorusGeometry(0.78, 0.035, 6, low ? 16 : 28); ring.rotateX(Math.PI / 2); ring.translate(x, y, z); metal.push(ring);
      const inner = new THREE.TorusGeometry(0.4, 0.03, 6, low ? 12 : 20); inner.rotateX(Math.PI / 2); inner.translate(x, y + 0.28, z); metal.push(inner);
      const cup = new THREE.CylinderGeometry(0.12, 0.03, 0.2, 10); cup.translate(x, y + 0.5, z); metal.push(cup);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2, bx = x + Math.cos(a) * 0.78, bz = z + Math.sin(a) * 0.78;
        const arm = new THREE.CylinderGeometry(0.012, 0.012, 0.86, 4); arm.rotateZ(Math.PI / 2 - 0.34); arm.rotateY(-a); arm.translate(x + Math.cos(a) * 0.4, y + 0.14, z + Math.sin(a) * 0.4); metal.push(arm);
        const b = new THREE.SphereGeometry(0.085, 8, 6); b.translate(bx, y + 0.12, bz); bulbs.push(b);
        const holder = new THREE.CylinderGeometry(0.05, 0.03, 0.07, 6); holder.translate(bx, y + 0.03, bz); metal.push(holder);
      }
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; const b = new THREE.SphereGeometry(0.07, 8, 6); b.translate(x + Math.cos(a) * 0.4, y + 0.4, z + Math.sin(a) * 0.4); bulbs.push(b); }
      const s = new THREE.Sprite(haloMat); s.position.set(x, y + 0.15, z); s.scale.setScalar(4.2); scene.add(s);
      chandelierAt.push(new THREE.Vector3(x, y - 0.2, z));
    }
    add(merged(metal), brass); add(merged(bulbs), warm);
    // flat panels in the ceilings of the ticket halls and the service rooms
    const panel = new THREE.PlaneGeometry(1.5, 0.4); panel.rotateX(Math.PI / 2);
    const panels = new THREE.InstancedMesh(panel, glow(2.3, 2.15, 1.9), MAP.lamps.length), M = new THREE.Matrix4();
    MAP.lamps.forEach(([x, y, z], i) => panels.setMatrixAt(i, M.makeTranslation(x, y, z)));
    scene.add(panels);
    // lines of light: in the coves above the beams, and under the galleries over the tracks
    const lines = [];
    for (const s of [1, -1]) {
      lines.push(boxAt(-HX, HX, SPRING + 0.02, SPRING + 0.07, s * 3.42, s * 3.5), boxAt(-HX, HX, SPRING + 0.02, SPRING + 0.07, s * 4.5, s * 4.58));
      lines.push(boxAt(-HX + 0.5, HX - 0.5, L1 - 0.34, L1 - 0.3, s * 9.15, s * 9.35));
    }
    add(merged(lines), glow(2.4, 2.1, 1.6));
    // dim lamps on the tunnel walls
    const dim = [];
    for (const [x, y, z] of MAP.tunnelLamps) dim.push(boxAt(x - 0.22, x + 0.22, y, y + 0.1, z - 0.05, z + 0.05));
    add(merged(dim), glow(1.5, 1.2, 0.8));
  }
  // the nearest chandeliers light the place for real (computers only)
  const hallLights = low ? [] : [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffd29a, 0, 17, 1.5); scene.add(l); return l; });

  // ---------- art and signs ----------
  {
    const frame = [];
    const hang = (tex, x, y, z, w, h, face, opts = {}) => { // a picture flat on a wall, facing along z (face = ±1) or x (face = ±2)
      const g = new THREE.PlaneGeometry(w, h);
      if (Math.abs(face) === 1) { if (face < 0) g.rotateY(Math.PI); } else g.rotateY(face > 0 ? Math.PI / 2 : -Math.PI / 2);
      g.translate(x, y, z);
      return add(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, ...opts }));
    };
    const m1 = picture('/textures/metro/mosaic1.webp'), m2 = picture('/textures/metro/mosaic2.webp');
    for (const s of [1, -1]) for (const sx of [1, -1]) {
      const x = sx * 13.6, z = s * (WZ - 0.03), w = 8.6, h = 3.68, y = 1.95;
      hang(sx * s > 0 ? m1 : m2, x, y, z, w, h, -s);
      for (const [a, b, c, d] of [[x - w / 2 - 0.09, x + w / 2 + 0.09, y + h / 2, y + h / 2 + 0.09], [x - w / 2 - 0.09, x + w / 2 + 0.09, y - h / 2 - 0.09, y - h / 2], [x - w / 2 - 0.09, x - w / 2, y - h / 2, y + h / 2], [x + w / 2, x + w / 2 + 0.09, y - h / 2, y + h / 2]]) frame.push(boxAt(a, b, c, d, z - s * 0.05, z + s * 0.02));
    }
    // the station's name in brass letters on dark red stone
    const name = canvasTex(1024, 192, (g, w, h) => {
      g.fillStyle = '#5a1f1c'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${i % 3 ? 0 : 255},${i % 3 ? 0 : 200},${i % 3 ? 0 : 190},${0.04 + (i % 7) * 0.012})`; g.fillRect((i * 7919) % w, (i * 104729) % h, 2, 2); }
      g.strokeStyle = '#c8a04a'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
      g.fillStyle = '#e3bf66'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `bold 118px ${FONT}`; g.fillText('Қ А Р С Ы', w / 2, h / 2 + 6);
    });
    for (const s of [1, -1]) hang(name, 0, 2.2, s * (WZ - 0.03), 7.4, 1.39, -s);
    for (const sx of [1, -1]) for (const s of [1, -1]) hang(name, sx * 37, L1 + 2.9, s * (WZ - 0.03), 5.4, 1.01, -s); // and in the ticket halls
    // floor inlays
    const med = picture('/textures/metro/medallion.webp');
    const inlay = [];
    for (const [x, z, size, y] of [[14, 0, 3.4, 0], [-14, 0, 3.4, 0], [30.3, 0, 3.4, L1], [-30.3, 0, 3.4, L1], [40.5, 0, 4.2, L1], [-40.5, 0, 4.2, L1]]) { const g = new THREE.PlaneGeometry(size, size); g.rotateX(-Math.PI / 2); g.translate(x, y + 0.012, z); inlay.push(g); }
    add(merged(inlay), new THREE.MeshStandardMaterial({ map: med, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -3 }));
    // the way out: a rolled-down shutter under a green sign (the station is closed)
    const shutter = canvasTex(256, 256, (g, w, h) => { for (let y = 0; y < h; y += 16) { const r = g.createLinearGradient(0, y, 0, y + 16); r.addColorStop(0, '#9aa0a8'); r.addColorStop(0.7, '#6d737b'); r.addColorStop(1, '#3d4147'); g.fillStyle = r; g.fillRect(0, y, w, 16); } });
    const exit = canvasTex(1024, 128, (g, w, h) => {
      g.fillStyle = '#0d6b3c'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'center';
      g.font = `bold 54px ${FONT}`; g.fillText('ШЫҒУ  ·  ВЫХОД В ГОРОД  ·  EXIT', w / 2, h / 2 + 4, w - 60);
    });
    for (const s of [1, -1]) {
      const x = s * (EX - 0.03), z = -s * 7.2;
      hang(shutter, x, L1 + 1.5, z, 4.4, 3, -2 * s, { metalness: 0.4, roughness: 0.5 });
      hang(exit, x, L1 + 3.3, z, 4.4, 0.55, -2 * s, { emissive: 0xffffff, emissiveMap: exit, emissiveIntensity: 0.55 });
      for (const [a, b, c, d] of [[z - 2.32, z - 2.2, L1, L1 + 3.06], [z + 2.2, z + 2.32, L1, L1 + 3.06]]) frame.push(boxAt(x - s * 0.06, x + s * 0.03, c, d, a, b));
    }
    add(merged(frame), brass);
  }

  // ---------- warnings: lamps along the platform edge, signals at the tunnel mouths and by the niches, boards ----------
  const tracks = MAP.trains.map((tr) => {
    const s = Math.sign(tr.z), edge = glow(0.5, 0.5, 0.45), lamp = glow(0.1, 1.6, 0.4);
    add(boxAt(-HX, HX, 0.001, 0.016, s * (PZ - 0.16), s * (PZ - 0.06)), edge);
    const lampGeo = [];
    for (const sx of [1, -1]) {
      const g = new THREE.SphereGeometry(0.13, 10, 8); g.translate(sx * (HX - 0.25), 3.1, s * (PZ + 0.45)); lampGeo.push(g);
      for (const [a, b] of D.NICHES) { const q = new THREE.SphereGeometry(0.09, 8, 6); q.translate(sx * (a + b) / 2, BED + D.NICHE_H + 0.3, s * (WZ - 0.1)); lampGeo.push(q); }
    }
    add(merged(lampGeo), lamp);
    // the board: a canvas redrawn once a second
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.MeshBasicMaterial({ map: tex, fog: false }), body = [], faces = [];
    for (const x of [-15.2, -6.75, 6.75, 15.2]) {
      const z = s * 4;
      body.push(boxAt(x - 0.07, x + 0.07, 3.05, 3.75, z - 1.25, z + 1.25));
      for (const dz of [-0.9, 0.9]) { const rod = new THREE.CylinderGeometry(0.018, 0.018, BEAM - 3.75, 5); rod.translate(x, (BEAM + 3.75) / 2, z + dz); body.push(rod); }
      for (const f of [1, -1]) { const g = new THREE.PlaneGeometry(2.36, 0.59); g.rotateY(f * Math.PI / 2); g.translate(x + f * 0.075, 3.4, z); faces.push(g); }
    }
    add(merged(body), darkSteel); add(merged(faces), face);
    return { tr, edge, lamp, c, tex, shown: '', eta: Infinity, group: null, light: null, beam: null };
  });
  function drawBoard(t, text, hot) {
    const key = text + hot;
    if (t.shown === key) return;
    t.shown = key;
    const g = t.c.getContext('2d');
    g.fillStyle = '#070809'; g.fillRect(0, 0, 512, 128);
    g.fillStyle = hot ? '#ff3b24' : '#ffb02a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${hot ? 74 : 58}px ${FONT}`;
    g.fillText(text, 256, 68);
    t.tex.needsUpdate = true;
  }

  // ---------- the trains ----------
  const LEN = TRAIN.cars * TRAIN.carLen, CAR_H = 3.55, CAR_W = 3.0;
  function carSet(make) {
    for (const t of tracks) {
      const group = new THREE.Group();
      for (let i = 0; i < TRAIN.cars; i++) { const car = make(i); car.position.x = -(i + 0.5) * TRAIN.carLen; if (i === TRAIN.cars - 1) car.rotation.y = Math.PI; group.add(car); }
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), glow(3, 2.9, 2.5));
      for (const z of [-0.85, 0.85]) { const h = head.clone(); h.position.set(-0.12, 1.25, z); group.add(h); }
      const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: flareTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
      flare.position.set(0.1, 1.3, 0); flare.scale.set(7, 4.5, 1); group.add(flare);
      const tail = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), glow(2.2, 0.1, 0.08));
      for (const z of [-0.9, 0.9]) { const h = tail.clone(); h.position.set(-LEN + 0.1, 1.2, z); group.add(h); }
      group.name = 'metro-train'; group.rotation.y = t.tr.dir > 0 ? 0 : Math.PI;
      group.position.set(0, t.tr.y + 0.15, t.tr.z);
      group.visible = false;
      if (t.group) scene.remove(t.group);
      scene.add(group); t.group = group;
    }
  }
  const flareTex = canvasTex(128, 64, (g) => { const r = g.createRadialGradient(64, 32, 1, 64, 32, 62); r.addColorStop(0, 'rgba(255,250,235,1)'); r.addColorStop(0.2, 'rgba(255,240,205,0.5)'); r.addColorStop(1, 'rgba(255,230,190,0)'); g.fillStyle = r; g.save(); g.scale(1, 0.5); g.fillRect(0, 0, 128, 128); g.restore(); });
  { // a plain car until the model is there (or if it never comes)
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xe8eaec, roughness: 0.5 }), stripe = new THREE.MeshStandardMaterial({ color: 0x1f5fb0, roughness: 0.5 }), dark = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.3 });
    const L = TRAIN.carLen - 0.4, body = new THREE.BoxGeometry(L, CAR_H - 0.7, CAR_W); body.translate(0, 0.7 + (CAR_H - 0.7) / 2, 0);
    const band = new THREE.BoxGeometry(L + 0.02, 0.35, CAR_W + 0.02); band.translate(0, 1.35, 0);
    const glass = new THREE.BoxGeometry(L - 1.2, 0.9, CAR_W + 0.03); glass.translate(0, 2.35, 0);
    const under = new THREE.BoxGeometry(L - 1, 0.7, CAR_W - 0.5); under.translate(0, 0.35, 0);
    carSet(() => { const g = new THREE.Group(); g.add(new THREE.Mesh(body, bodyMat), new THREE.Mesh(band, stripe), new THREE.Mesh(glass, dark), new THREE.Mesh(under, dark)); return g; });
  }
  glbLoader().then((loader) => loader.loadAsync(asset('/models/props/metrocar.glb'))).then(({ scene: file }) => {
    const src = file.getObjectByName('prop');
    if (!src?.isMesh) throw new Error('metrocar.glb: no mesh prop');
    src.geometry.computeBoundingBox();
    const size = src.geometry.boundingBox.getSize(new THREE.Vector3());
    src.material.roughness = Math.max(src.material.roughness, 0.45); src.material.metalness = 0.15; // painted, not a mirror of the dark hall
    carSet(() => { const m = new THREE.Mesh(src.geometry, src.material); m.scale.set((TRAIN.carLen - 0.25) / size.x, CAR_H / size.y, CAR_W / size.z); return m; });
  }).catch((e) => console.warn('train model', e));
  if (!low) for (const t of tracks) { t.light = new THREE.PointLight(0xfff0d0, 0, 34, 1.4); scene.add(t.light); }

  // ---------- every frame ----------
  let boardAt = 0;
  const cam = new THREE.Vector3();
  function animate(dt, now) {
    const ms = clock();
    cam.copy(camera.position);
    const blink = Math.floor(now / 260) % 2 === 0;
    for (const t of tracks) {
      const { tr } = t, nose = ms ? trainNose(tr, ms) : null, enter = -tr.dir * EX;
      const eta = ms ? trainEta(tr, ms, enter) : Infinity;   // until the nose reaches the first place a player can be
      const gone = nose === null || tr.dir * nose - LEN > EX;  // the tail has left the map
      const hot = !gone && eta < TRAIN.warnMs;                 // coming or passing
      t.group.visible = nose !== null;
      if (nose !== null) t.group.position.x = nose;
      if (t.light) { t.light.intensity = nose !== null && Math.abs(nose) < EX + 30 ? 60 : 0; if (nose !== null) t.light.position.set(nose + tr.dir * 2.5, tr.y + 1.6, tr.z); }
      t.edge.color.setRGB(...(hot ? (blink ? [3, 0.25, 0.12] : [0.5, 0.05, 0.03]) : [0.5, 0.5, 0.45]));
      t.lamp.color.setRGB(...(hot ? (blink ? [3.2, 0.2, 0.1] : [0.4, 0.03, 0.02]) : [0.1, 1.6, 0.4]));
      // the horn as the warning starts, the roar as the train comes into the map
      if (ms && t.eta >= TRAIN.warnMs && eta < TRAIN.warnMs && t.eta - eta < 500) play('train_horn', { at: [enter, 1.5, tr.z], vol: 1, maxDist: 150 });
      if (ms && t.eta >= 1500 && eta < 1500 && t.eta - eta < 500) play('train_pass', { at: [Math.max(-HX, Math.min(HX, cam.x)), 0.5, tr.z], vol: 1, maxDist: 70 });
      t.eta = eta;
      if (now - boardAt > 250 || hot) {
        if (!ms) drawBoard(t, '— : —', false);
        else if (hot) drawBoard(t, blink ? 'ПОЕЗД!' : '', true);
        else { const s = Math.max(0, Math.ceil(eta / 1000)); drawBoard(t, `ПОЕЗД  ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, false); }
      }
    }
    if (now - boardAt > 250) boardAt = now;
    if (hallLights.length) {
      const near = chandelierAt.map((p) => [p, p.distanceToSquared(cam)]).sort((a, b) => a[1] - b[1]);
      hallLights.forEach((l, i) => { l.position.copy(near[i][0]); l.intensity = 15; });
    }
  }
  return { animate };
}
