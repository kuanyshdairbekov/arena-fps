// Scenery of the Desert map: palms, domes, the minaret, market goods, rugs, lanterns, laundry.
// Everything here is only drawn; what you can bump into is in map-desert.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// One palm leaf: a drooping folded strip with a toothed outline
function frond(len, lift, droop) {
  const pos = [], uv = [], idx = [], N = 9;
  for (let i = 0; i <= N; i++) {
    const t = i / N, x = len * t * (1 - 0.18 * t), y = lift * t - droop * t * t;
    const w = 0.4 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) * (i % 2 ? 1 : 0.6) + 0.015;
    pos.push(x, y - w * 0.45, -w, x, y, 0, x, y - w * 0.45, w);
    uv.push(0, t, 0.5, t, 1, t);
    if (i) { const a = (i - 1) * 3, b = i * 3; idx.push(a, a + 1, b, b, a + 1, b + 1, a + 1, a + 2, b + 1, b + 1, a + 2, b + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // bend the normals upward so a crown reads as one soft volume
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) { const v = V(n.getX(i), Math.abs(n.getY(i)) + 0.8, n.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return g;
}

export function buildDesertProps(scene, props, { surfaceMat, rnd, shots, low }) {
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
  const bark = surfaceMat('sandstone', 0x94755a), plaster = surfaceMat('sandstone', 0xe9dcc6);
  const tiles = surfaceMat('tiles', 0x2f8f8c), wood = surfaceMat('planks', 0x6b4a2e);
  const leaf = [0x5c7a34, 0x4c6b2c].map((c) => std(c, { side: THREE.DoubleSide }));
  const brass = std(0xc9a040, { metalness: 0.8, roughness: 0.35 });
  const glow = std(0xffc870, { emissive: 0xffa838, emissiveIntensity: 1.6 });
  const clay = [0xb5623a, 0x9c5230, 0xc98a5a].map((c) => std(c));
  const dark = std(0x2b2622), date = std(0x8a4a1c), rope = std(0x3a2d20);
  const cloths = [0xe8e0d0, 0xa8322c, 0x2f5f8a, 0xc99a2e, 0xe8e0d0].map((c) => std(c, { side: THREE.DoubleSide }));
  const at = (geo, mat, x, y, z, parent = scene, shadow = true) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
  };
  const cyl = (r1, r0, h, seg = 16) => new THREE.CylinderGeometry(r1, r0, h, seg);
  const group = (p) => { const g = new THREE.Group(); g.position.set(p.x, p.y, p.z); g.rotation.y = p.rot; scene.add(g); return g; };

  // pointed (onion) dome with a brass finial
  const domeGeo = new Map();
  function dome(g, y, r) {
    if (!domeGeo.has(r)) {
      const pts = [[1, 0], [1.06, 0.18], [1.05, 0.38], [0.94, 0.62], [0.72, 0.88], [0.42, 1.1], [0.16, 1.26], [0, 1.42]].map(([a, b]) => new THREE.Vector2(a * r, b * r));
      domeGeo.set(r, new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(16), 24));
    }
    shots.push(at(domeGeo.get(r), tiles, 0, y, 0, g));
    at(cyl(0.03, 0.05, r * 0.5, 6), brass, 0, y + r * 1.6, 0, g);
    at(new THREE.SphereGeometry(r * 0.09 + 0.04, 10, 8), brass, 0, y + r * 1.55, 0, g);
  }

  const pot = new THREE.LatheGeometry([[0.12, 0], [0.24, 0.12], [0.28, 0.3], [0.2, 0.5], [0.12, 0.58], [0.16, 0.66], [0.13, 0.66]].map(([a, b]) => new THREE.Vector2(a, b)), 12);
  const ball = new THREE.SphereGeometry(0.09, 7, 5);

  // woven carpets: two different patterns
  const rugMats = [['#8e2a26', '#e0b25a', '#1f3f5c'], ['#24506a', '#e6d4a8', '#9c3a2a']].map(([a, b, c]) => {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 192;
    const g = cv.getContext('2d');
    g.fillStyle = a; g.fillRect(0, 0, 128, 192);
    g.strokeStyle = b; g.lineWidth = 4; g.strokeRect(8, 8, 112, 176);
    g.strokeStyle = c; g.lineWidth = 7; g.strokeRect(17, 17, 94, 158);
    for (let i = 0; i < 3; i++) {
      const y = 48 + i * 48;
      for (const [r, col] of [[26, b], [19, c], [11, b], [5, a]]) { g.fillStyle = col; g.beginPath(); g.moveTo(64, y - r); g.lineTo(64 + r * 1.3, y); g.lineTo(64, y + r); g.lineTo(64 - r * 1.3, y); g.fill(); }
    }
    for (let x = 0; x < 128; x += 2) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.12})`; g.fillRect(x, 0, 1, 192); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3 });
  });

  // points on a rope that sags between two ends (world coordinates)
  const sag = (p, t) => V(p.x + (p.to[0] - p.x) * t, p.y - Math.sin(Math.PI * t) * 0.5, p.z + (p.to[1] - p.z) * t);
  const ropeLine = (p) => at(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map((t) => sag(p, t))), 14, 0.015, 4), rope, 0, 0, 0, scene, false);

  const make = {
    palm(p) {
      const g = group(p), lean = rnd() * Math.PI * 2, H = p.h;
      g.rotation.y = 0;
      const bend = (t) => V(Math.cos(lean) * 0.35 * t * t, H * t, Math.sin(lean) * 0.35 * t * t);
      // ringed trunk: short flared segments
      const segs = [];
      const n = Math.round(H * 4);
      for (let i = 0; i < n; i++) {
        const c = bend((i + 0.5) / n), r = 0.23 - 0.09 * (i / n), s = cyl(r * 1.05, r * 0.95, H / n + 0.02, 10);
        s.rotateY(i); s.translate(c.x, c.y, c.z); segs.push(s);
      }
      shots.push(at(mergeGeometries(segs), bark, 0, 0, 0, g));
      const top = bend(1);
      for (const [k, count, lift, droop] of [[0, 11, 1.7, 2.4], [1, 12, 0.7, 2.9]]) {
        const fr = [];
        for (let i = 0; i < count; i++) {
          const f = frond(2.5 + rnd() * 0.5, lift + rnd() * 0.4, droop + rnd() * 0.5);
          f.rotateY((i + k * 0.5 + rnd() * 0.3) / count * Math.PI * 2); fr.push(f);
        }
        at(mergeGeometries(fr), leaf[k], top.x, top.y, top.z, g);
      }
      for (let i = 0; i < 3; i++) { const a = i * 2.1 + lean; at(new THREE.SphereGeometry(0.16, 7, 6), date, top.x + Math.cos(a) * 0.26, top.y - 0.25, top.z + Math.sin(a) * 0.26, g).scale.y = 1.5; }
    },
    dome(p) {
      const g = group(p);
      at(cyl(p.r * 1.02, p.r * 1.02, 0.25, 24), plaster, 0, 0.12, 0, g);
      dome(g, 0.25, p.r);
    },
    minaret(p) {
      const g = group(p);
      shots.push(at(new THREE.BoxGeometry(3.4, 1.6, 3.4), plaster, 0, 0.8, 0, g), at(cyl(1.15, 1.45, 5.6, 20), plaster, 0, 4.4, 0, g));
      for (const y of [1.9, 4.2, 6.8]) at(cyl(1.5 - y * 0.045, 1.5 - y * 0.045, 0.28, 20), tiles, 0, y, 0, g);
      at(cyl(1.9, 1.2, 0.5, 20), plaster, 0, 7.4, 0, g);
      at(new THREE.TorusGeometry(1.8, 0.05, 6, 24).rotateX(Math.PI / 2), brass, 0, 8.4, 0, g);
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; at(cyl(0.04, 0.04, 0.8, 5), brass, Math.cos(a) * 1.8, 8, Math.sin(a) * 1.8, g); }
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; at(cyl(0.12, 0.12, 2, 8), plaster, Math.cos(a) * 0.95, 8.6, Math.sin(a) * 0.95, g); }
      at(cyl(0.55, 0.55, 2, 12), dark, 0, 8.6, 0, g);
      at(cyl(1.25, 1.25, 0.2, 20), plaster, 0, 9.7, 0, g);
      dome(g, 9.8, 1.1);
    },
    // square tower that catches the wind to cool the house below
    windtower(p) {
      const g = group(p);
      shots.push(at(new THREE.BoxGeometry(3.2, 7.2, 3.2), plaster, 0, 3.6, 0, g));
      at(new THREE.BoxGeometry(3.5, 0.3, 3.5), tiles, 0, 3.4, 0, g);
      at(new THREE.BoxGeometry(3.6, 0.35, 3.6), tiles, 0, 7.3, 0, g);
      for (let s = 0; s < 4; s++) {
        const side = new THREE.Group(); side.rotation.y = s * Math.PI / 2; g.add(side);
        for (let i = -1; i <= 1; i++) at(new THREE.BoxGeometry(0.6, 2.7, 0.06), dark, i * 0.95, 5.3, 1.6, side, false);
      }
      for (const y of [4.2, 6.3]) for (const z of [-0.8, 0.8]) at(cyl(0.07, 0.07, 4.4, 6).rotateZ(Math.PI / 2), wood, 0, y, z, g);
    },
    goods(p) {
      const g = group(p), along = p.along === 'x', fruit = std(p.color);
      for (let k = -1; k <= 1; k++) {
        const x = along ? k * 1.15 : 0, z = along ? 0 : k * 1.0;
        if (k === 0) { for (let i = 0; i < 3; i++) at(pot, clay[i], x + (along ? (i - 1) * 0.35 : 0), 0, z + (along ? 0 : (i - 1) * 0.35), g).scale.setScalar(0.6); continue; }
        at(new THREE.BoxGeometry(0.75, 0.14, 0.75), wood, x, 0.07, z, g);
        const balls = [];
        for (const [n, y] of [[4, 0.18], [3, 0.3], [2, 0.42]]) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) balls.push(ball.clone().translate((i - (n - 1) / 2) * 0.17, y, (j - (n - 1) / 2) * 0.17));
        at(mergeGeometries(balls), k < 0 ? fruit : clay[2], x, 0, z, g);
      }
    },
    pots(p) {
      const g = group(p);
      at(pot, clay[0], 0, 0, 0, g).scale.setScalar(1.25); at(pot, clay[1], 0.5, 0, 0.18, g); at(pot, clay[2], 0.15, 0, 0.5, g).scale.setScalar(0.75);
    },
    rug(p) {
      const m = at(new THREE.PlaneGeometry(1.7, 2.6), rugMats[p.turn ? 0 : 1], p.x, p.y, p.z, scene, false);
      m.rotation.set(-Math.PI / 2, 0, p.turn + p.rot);
    },
    lanterns(p) {
      ropeLine(p);
      const n = Math.max(3, Math.round(Math.hypot(p.to[0] - p.x, p.to[1] - p.z) / 2.2));
      for (let i = 1; i < n; i++) {
        const c = sag(p, i / n);
        at(cyl(0.09, 0.13, 0.22, 6), glow, c.x, c.y - 0.2, c.z, scene, false);
        at(new THREE.ConeGeometry(0.15, 0.12, 6), brass, c.x, c.y - 0.04, c.z, scene, false);
      }
    },
    laundry(p) {
      ropeLine(p);
      const ang = -Math.atan2(p.to[1] - p.z, p.to[0] - p.x);
      for (let i = 0; i < 5; i++) {
        const c = sag(p, 0.18 + i * 0.16), geo = new THREE.PlaneGeometry(1.1, 1 + (i % 3) * 0.25, 8, 1), q = geo.attributes.position;
        for (let j = 0; j < q.count; j++) q.setZ(j, Math.sin(q.getX(j) * 6 + i) * 0.06);
        geo.computeVertexNormals();
        at(geo, cloths[i], c.x, c.y - 0.5 - (i % 3) * 0.12, c.z).rotation.y = ang;
      }
    },
  };
  for (const p of props) make[p.type](p);

  // Dust drifting in the sunlight
  const count = low ? 160 : 420, pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { pos[i * 3] = (rnd() - 0.5) * 40; pos[i * 3 + 1] = rnd() * 6; pos[i * 3 + 2] = (rnd() - 0.5) * 40; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffe2b0, size: 0.035, transparent: true, opacity: 0.5, depthWrite: false }));
  dust.frustumCulled = false;
  scene.add(dust);
  // the cloud of dust wraps around the camera, so it is everywhere at once
  const wrap = (v, c) => v - Math.round((v - c) / 40) * 40;
  return (dt, now, cam) => {
    for (let i = 0; i < count; i++) {
      const k = i * 3;
      pos[k] = wrap(pos[k] + dt * (0.35 + (i % 7) * 0.05), cam.x);
      pos[k + 1] += Math.sin(now / 1500 + i) * dt * 0.12;
      pos[k + 2] = wrap(pos[k + 2] + dt * 0.12, cam.z);
    }
    geo.attributes.position.needsUpdate = true;
  };
}
