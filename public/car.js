// Parked off-roader: an original boxy design (own nose, lamps, wheels and badge-free).
// Cars point along x, front at -x. The colliders are in the map files.
import * as THREE from 'three';
import { mesh, box, rbox as rounded, cyl } from './models.js';

// one bevel step is enough at street distance
const rbox = (w, h, d, mat, x, y, z, r) => rounded(w, h, d, mat, x, y, z, r, 1);

const std = (o) => new THREE.MeshStandardMaterial(o);
const glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1216, roughness: 0.06, metalness: 0, specularIntensity: 0.55 });
const trim = std({ color: 0x17181a, roughness: 0.72 }), gap = std({ color: 0x030303, roughness: 1 });
const rubber = std({ color: 0x141414, roughness: 0.93 }), alloy = std({ color: 0xaeb3b9, roughness: 0.28, metalness: 0.95 });
const gun = std({ color: 0x34373b, roughness: 0.42, metalness: 0.85 }), chrome = std({ color: 0xd5d9dd, roughness: 0.14, metalness: 1 });
const lens = new THREE.MeshPhysicalMaterial({ color: 0xcdd6dc, roughness: 0.08, metalness: 0.55, clearcoat: 1 });
const led = std({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 0.9 });
const red = std({ color: 0x8f0d12, emissive: 0x4a0000, emissiveIntensity: 0.7, roughness: 0.16 }), amber = std({ color: 0xd9780f, roughness: 0.25 });
const hook = std({ color: 0xb3261e, roughness: 0.5 });
const plate = (() => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#eceae2'; g.fillRect(0, 0, 256, 64); g.strokeStyle = '#222'; g.lineWidth = 4; g.strokeRect(4, 4, 248, 56);
  g.fillStyle = '#1a1a1a'; g.font = 'bold 42px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ARENA', 128, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return std({ map: t, roughness: 0.5 });
})();
const paints = new Map();
function paint(color) {
  if (!paints.has(color)) paints.set(color, new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0.1, specularIntensity: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.05 }));
  return paints.get(color);
}
const poly = (pts) => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
// Outline in the x-y plane, extruded across the car and centred on z
function slab(shape, width, mat, z = 0, bevel = 0.03, curve = 14) {
  const depth = Math.max(0.004, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: curve });
  geo.translate(0, 0, -depth / 2);
  return mesh(geo, mat, 0, 0, z);
}

const WR = 0.41; // wheel radius
// Wheel standing in the x-y plane, outer face towards +z
function wheel(spokes = 6) {
  const g = new THREE.Group();
  const tyre = new THREE.LatheGeometry([[0.255, -0.11], [0.3, -0.13], [0.37, -0.132], [0.4, -0.11], [WR - 0.008, -0.05], [WR - 0.008, 0.05], [0.4, 0.11], [0.37, 0.132], [0.3, 0.13], [0.255, 0.11]].map(([r, y]) => new THREE.Vector2(r, y)), 32);
  tyre.rotateX(Math.PI / 2);
  g.add(mesh(tyre, rubber));
  for (let i = 0; i < 30; i++) { // tread blocks
    const a = (i / 30) * Math.PI * 2;
    for (const s of [-1, 1]) {
      const b = box(0.02, 0.05, 0.088, rubber, Math.cos(a + s * 0.05) * (WR - 0.006), Math.sin(a + s * 0.05) * (WR - 0.006), s * 0.058);
      b.rotation.z = a + s * 0.05; g.add(b);
    }
  }
  const rim = new THREE.LatheGeometry([[0.225, -0.1], [0.235, 0.07], [0.262, 0.112], [0.252, 0.12], [0.226, 0.086], [0.218, 0.0]].map(([r, y]) => new THREE.Vector2(r, y)), 32);
  rim.rotateX(Math.PI / 2);
  g.add(mesh(rim, alloy), cyl(0.226, 0.226, 0.02, gap, 0, 0, -0.03, 'z', 24), cyl(0.165, 0.165, 0.02, gun, 0, 0, 0.0, 'z', 24));
  for (let i = 0; i < spokes; i++) {
    const s = new THREE.Group(); s.rotation.z = (i / spokes) * Math.PI * 2;
    const arm = slab(poly([[0.04, -0.034], [0.15, -0.022], [0.236, -0.046], [0.236, 0.046], [0.15, 0.022], [0.04, 0.034]]), 0.034, alloy, 0.075, 0.008, 2);
    s.add(arm, box(0.12, 0.012, 0.004, gun, 0.14, 0, 0.0935));
    const nut = cyl(0.011, 0.011, 0.02, chrome, 0.052, 0.03, 0.098, 'z', 6); s.add(nut);
    g.add(s);
  }
  g.add(cyl(0.07, 0.075, 0.04, alloy, 0, 0, 0.08, 'z', 20), cyl(0.036, 0.036, 0.022, gun, 0, 0, 0.1, 'z', 16));
  return g;
}

export function carModel(L, W, color, { rack = false, roof = null } = {}) {
  const g = new THREE.Group(), p = paint(color), top = paint(roof ?? color);
  const bw = 1.76, side = bw / 2, wx = 1.34, belt = 1.1;
  // ---- body with real wheel arches ----
  const s = new THREE.Shape();
  s.moveTo(-2.06, 0.52); s.lineTo(-2.1, 0.66); s.lineTo(-2.1, 0.97); s.lineTo(-2.02, 1.03); s.lineTo(-0.76, belt - 0.03);
  s.lineTo(2.03, belt - 0.03); s.lineTo(2.09, belt - 0.1); s.lineTo(2.09, 0.52); s.lineTo(wx + 0.53, 0.45);
  s.absarc(wx, 0.43, 0.52, 0, Math.PI, false);
  s.lineTo(wx - 0.52, 0.34); s.lineTo(-wx + 0.52, 0.34);
  s.absarc(-wx, 0.43, 0.52, 0, Math.PI, false);
  g.add(slab(s, bw, p, 0, 0.03, 20));
  g.add(box(3.9, 0.5, 1.2, gap, 0, 0.62, 0), box(1.5, 0.12, 1.3, trim, 0, 0.32, 0)); // underbody seen through the arches
  for (const x of [-wx, wx]) g.add(cyl(0.045, 0.045, 1.4, gun, x, WR, 0, 'z', 10));
  // raised bonnet with a vent and latches
  const hood = rbox(1.16, 0.05, 1.22, p, -1.37, 1.075, 0, 0.022); hood.rotation.z = 0.032; g.add(hood);
  for (const z of [-0.3, 0.3]) for (let i = 0; i < 4; i++) g.add(box(0.02, 0.008, 0.26, gap, -1.22 + i * 0.05, 1.107 + i * 0.0016, z));
  // ---- cabin ----
  g.add(slab(poly([[-0.72, belt - 0.04], [-0.42, 1.8], [1.98, 1.8], [2.03, belt - 0.04]]), 1.56, glass, 0, 0.01, 2));
  const frame = poly([[-0.8, belt - 0.03], [-0.47, 1.83], [2.03, 1.83], [2.08, belt - 0.03]]);
  const hole = (pts) => frame.holes.push(new THREE.Path(new THREE.CatmullRomCurve3(pts.flatMap(([x, y], i) => { // rounded corners
    const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length], c = (q) => { const d = Math.hypot(q[0] - x, q[1] - y); return new THREE.Vector3(x + (q[0] - x) / d * 0.05, y + (q[1] - y) / d * 0.05, 0); };
    return [c(a), c(b)];
  }), true, 'catmullrom', 0.25).getPoints(40).map((v) => new THREE.Vector2(v.x, v.y))));
  hole([[-0.59, 1.17], [-0.35, 1.74], [0.36, 1.74], [0.36, 1.17]]);
  hole([[0.5, 1.17], [0.5, 1.74], [1.2, 1.74], [1.2, 1.17]]);
  hole([[1.34, 1.17], [1.34, 1.74], [1.93, 1.74], [1.96, 1.17]]);
  for (const z of [-1, 1]) g.add(slab(frame, 0.07, p, z * 0.79, 0.012, 2));
  g.add(slab(poly([[-0.53, 1.8], [-0.47, 1.85], [-0.3, 1.875], [1.95, 1.875], [2.06, 1.84], [2.06, 1.8]]), 1.68, top, 0, 0.022, 4));
  for (const z of [-0.45, -0.15, 0.15, 0.45]) g.add(rbox(1.9, 0.014, 0.05, top, 0.8, 1.9, z, 0.006)); // pressed ribs
  for (const z of [-1, 1]) g.add(box(2.5, 0.022, 0.02, trim, 0.78, 1.805, z * 0.845), rbox(0.1, 0.7, 0.14, p, 2.03, 1.45, z * 0.74, 0.03));
  g.add(rbox(0.09, 0.1, 1.5, p, 2.03, 1.77, 0, 0.03), rbox(0.09, 0.12, 1.5, p, 2.05, 1.12, 0, 0.03));
  // rubber round the windscreen, wipers
  const tilt = Math.atan2(0.3, 0.7);
  for (const z of [-0.36, 0.3]) { const w = rbox(0.014, 0.5, 0.016, trim, -0.665, 1.2, z, 0.005); w.rotation.set(0.95, 0, -tilt); w.rotation.order = 'ZXY'; g.add(w); }
  g.add(rbox(0.12, 0.035, 1.5, trim, -0.78, 1.09, 0, 0.012));
  // ---- sides: seams, handles, hinges, mouldings, arches, steps, mirrors ----
  for (const z of [-1, 1]) {
    const f = z * (side + 0.001);
    for (const [x, y0, y1] of [[-0.69, 0.42, 1.09], [0.43, 0.42, 1.09], [1.27, 0.95, 1.09], [0.8, 0.42, 0.44]]) g.add(box(0.011, y1 - y0, 0.004, gap, x, (y0 + y1) / 2, f));
    for (const x of [0.43, 1.27]) g.add(box(0.01, 0.7, 0.004, gap, x, 1.45, z * 0.826));
    g.add(box(1.5, 0.01, 0.004, gap, 0.06, 0.42, f), rbox(1.6, 0.075, 0.03, trim, 0.0, 0.66, z * (side + 0.008), 0.012));
    for (const x of [0.27, 1.12]) g.add(rbox(0.2, 0.07, 0.012, gap, x, 0.96, f, 0.004), rbox(0.17, 0.03, 0.035, trim, x, 0.965, z * (side + 0.02), 0.012));
    for (const x of [-0.71, 0.45]) for (const y of [0.56, 0.99]) g.add(cyl(0.013, 0.013, 0.06, p, x, y, z * (side + 0.01), 'y', 8));
    g.add(rbox(0.26, 0.09, 0.014, trim, -1.0, 0.97, z * (side + 0.002), 0.006)); // side vent
    for (let i = 0; i < 4; i++) { const v = box(0.012, 0.066, 0.006, gun, -1.09 + i * 0.06, 0.97, z * (side + 0.011)); v.rotation.z = -0.35; g.add(v); }
    for (const x of [-wx, wx]) { // arch extensions with bolts
      const a = new THREE.Shape(); a.absarc(x, 0.43, 0.575, -0.06, Math.PI + 0.06, false); a.absarc(x, 0.43, 0.478, Math.PI + 0.06, -0.06, true);
      g.add(slab(a, 0.1, trim, z * (side + 0.02), 0.014, 20));
      for (let i = 0; i < 6; i++) { const q = 0.35 + i * 0.49; g.add(cyl(0.01, 0.01, 0.01, gun, x + Math.cos(q) * 0.527, 0.43 + Math.sin(q) * 0.527, z * (side + 0.072), 'z', 6)); }
      const w = wheel(); w.position.set(x, WR, z * (side - 0.07)); if (z < 0) w.rotation.y = Math.PI; w.rotation.z = x * 1.7 + z; g.add(w);
      g.add(box(0.015, 0.24, 0.24, trim, x + 0.5, 0.36, z * (side - 0.08))); // mud flap
    }
    g.add(rbox(1.52, 0.05, 0.17, trim, 0, 0.32, z * (side + 0.0), 0.02), rbox(1.44, 0.012, 0.03, alloy, 0, 0.349, z * (side + 0.05), 0.004), rbox(1.44, 0.012, 0.03, alloy, 0, 0.349, z * (side - 0.0), 0.004));
    g.add(rbox(0.08, 0.05, 0.14, trim, -0.56, 1.17, z * 0.88, 0.02), rbox(0.1, 0.2, 0.16, p, -0.57, 1.27, z * 0.985, 0.035), box(0.004, 0.15, 0.12, chrome, -0.518, 1.27, z * 0.985));
    // ---- lamps ----
    g.add(rbox(0.05, 0.25, 0.3, gap, -2.12, 0.83, z * 0.66, 0.02));
    for (const [y, dz] of [[0.885, -0.065], [0.885, 0.065], [0.775, -0.065], [0.775, 0.065]]) g.add(rbox(0.03, 0.092, 0.112, lens, -2.142, y, z * 0.66 + dz, 0.012), cyl(0.026, 0.026, 0.008, led, -2.158, y, z * 0.66 + dz, 'x', 12));
    g.add(rbox(0.09, 0.05, 0.1, amber, -2.07, 1.02, z * 0.82, 0.018));
    g.add(rbox(0.04, 0.34, 0.13, gap, 2.115, 0.86, z * 0.77, 0.015), rbox(0.03, 0.2, 0.105, red, 2.135, 0.92, z * 0.77, 0.012), rbox(0.03, 0.055, 0.105, amber, 2.135, 0.785, z * 0.77, 0.012), rbox(0.03, 0.04, 0.105, lens, 2.135, 0.73, z * 0.77, 0.01));
    g.add(rbox(0.05, 0.075, 0.17, lens, -2.29, 0.5, z * 0.62, 0.02)); // fog lamps
    const h = new THREE.TorusGeometry(0.04, 0.012, 6, 14); g.add(mesh(h, hook, -2.3, 0.42, z * 0.4));
  }
  // ---- nose: mesh grille under a slim light strip ----
  g.add(rbox(0.05, 0.27, 0.98, gap, -2.115, 0.83, 0, 0.02), rbox(0.03, 0.024, 0.96, led, -2.142, 0.985, 0, 0.008));
  for (let i = 0; i < 17; i++) for (const r of [-1, 1]) { const b = box(0.012, 0.31, 0.008, gun, -2.144, 0.82, -0.42 + i * 0.0525); b.rotation.x = r * 0.62; b.scale.y = 0.86; g.add(b); }
  for (const y of [0.7, 0.945]) g.add(rbox(0.03, 0.022, 0.98, trim, -2.145, y, 0, 0.008));
  // bumpers, skid plate, winch opening, plates
  g.add(slab(poly([[-2.28, 0.42], [-2.3, 0.6], [-2.08, 0.62], [-2.06, 0.36], [-2.2, 0.36]]), 1.74, trim, 0, 0.025, 2), slab(poly([[2.24, 0.42], [2.25, 0.6], [2.06, 0.62], [2.05, 0.38]]), 1.74, trim, 0, 0.025, 2));
  const skid = rbox(0.3, 0.02, 0.8, alloy, -2.16, 0.33, 0, 0.006); skid.rotation.z = -0.5; g.add(skid);
  g.add(rbox(0.03, 0.08, 0.44, gap, -2.32, 0.5, 0, 0.01));
  for (const [x, y, z, r] of [[-2.34, 0.5, 0, -1], [2.29, 0.52, -0.45, 1]]) { const m = mesh(new THREE.PlaneGeometry(0.44, 0.11), plate, x, y, z); m.rotation.y = r * Math.PI / 2; g.add(m); }
  // tail: door seam, spare wheel, exhaust
  g.add(box(0.004, 0.62, 0.01, gap, 2.121, 0.8, 0.62), box(0.004, 0.62, 0.01, gap, 2.121, 0.8, -0.62), rbox(0.04, 0.03, 0.16, trim, 2.135, 0.98, -0.48, 0.01));
  const spare = wheel(); spare.scale.setScalar(0.86); spare.rotation.y = Math.PI / 2; spare.position.set(2.24, 1.0, 0.1); g.add(spare);
  g.add(cyl(0.035, 0.035, 0.16, chrome, 2.2, 0.33, 0.6, 'x', 12));
  // roof rack
  if (rack) {
    for (const z of [-0.7, 0.7]) { g.add(cyl(0.018, 0.018, 2.0, trim, 0.8, 2.0, z, 'x', 8)); for (const x of [-0.1, 0.8, 1.7]) g.add(cyl(0.014, 0.014, 0.12, trim, x, 1.94, z, 'y', 8)); }
    for (let i = 0; i < 7; i++) g.add(cyl(0.012, 0.012, 1.4, trim, -0.1 + i * 0.3, 1.98, 0, 'z', 8));
    g.add(rbox(0.5, 0.2, 0.8, trim, 1.3, 2.09, 0.12, 0.04));
  }
  const an = cyl(0.004, 0.006, 0.5, trim, -0.86, 1.32, -0.72, 'y', 5); an.rotation.z = -0.25; g.add(an);
  // bolts, treads and badges are too small to throw a visible shadow
  g.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingSphere(); if (o.geometry.boundingSphere.radius < 0.16) o.castShadow = false; } });
  g.scale.set(L / 4.4, 1, W / 1.9);
  return g;
}
