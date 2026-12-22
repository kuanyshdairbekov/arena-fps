// Weapon, hand and soldier models built from primitives with PBR materials and
// procedural textures (wood grain, camouflage, polymer and metal finishes).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------- textures ----------------
let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
function tex(size, draw, repeat = [1, 1], srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function woodDraw(g, s) {
  g.fillStyle = '#b77a4a'; g.fillRect(0, 0, s, s);
  // long grain lines along u
  for (let i = 0; i < 160; i++) {
    const y = rnd() * s, v = rnd();
    g.strokeStyle = `rgba(${70 + v * 50},${30 + v * 25},${10 + v * 10},${0.12 + rnd() * 0.4})`;
    g.lineWidth = 0.6 + rnd() * 2.2;
    g.beginPath();
    const ph = rnd() * 6, amp = 1 + rnd() * 4;
    g.moveTo(0, y);
    for (let x = 0; x <= s; x += 8) g.lineTo(x, y + Math.sin(x / 37 + ph) * amp);
    g.stroke();
  }
  // varnish highlights and a couple of knots
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,220,170,${rnd() * 0.05})`; g.fillRect(0, rnd() * s, s, 1 + rnd() * 3); }
  for (let i = 0; i < 2; i++) {
    const x = rnd() * s, y = rnd() * s;
    const gr = g.createRadialGradient(x, y, 0, x, y, 9);
    gr.addColorStop(0, 'rgba(50,20,5,0.7)'); gr.addColorStop(1, 'rgba(50,20,5,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, 14, 5, 0, 0, Math.PI * 2); g.fill();
  }
}
function noiseDraw(base, n, a, sz = 1.5) {
  return (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let i = 0; i < n; i++) {
      const v = rnd() < 0.5 ? 0 : 255;
      g.fillStyle = `rgba(${v},${v},${v},${rnd() * a})`;
      g.fillRect(rnd() * s, rnd() * s, sz * (0.5 + rnd()), sz * (0.5 + rnd()));
    }
  };
}
// Cloth: fine weave with soft wrinkles, near white (tinted by the garment's colour)
function clothDraw(g, s) {
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 26; i++) {
    const x = rnd() * s, y = rnd() * s, l = s * (0.08 + rnd() * 0.2), dark = rnd() < 0.6;
    g.strokeStyle = dark ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.25)'; g.lineCap = 'round';
    for (let w = 9; w > 1; w -= 3) { g.lineWidth = w * s / 512; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l * 0.5, y + (w + 8) * s / 512, x + l, y + l * 0.25); g.stroke(); }
  }
  for (let i = 0; i < s; i += 3) { g.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.04})`; g.fillRect(0, i, s, 1); g.fillRect(i, 0, 1, s); }
}
// Denim: diagonal twill, faded down the front (u = 0.5) and at the sides
function jeansDraw(g, s) {
  g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, s, s);
  const gr = g.createLinearGradient(0, 0, s, 0);
  for (const [p, a] of [[0, 0.25], [0.2, 0], [0.5, 0.5], [0.8, 0], [1, 0.25]]) gr.addColorStop(p, `rgba(255,255,255,${a})`);
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
  g.lineWidth = 1;
  for (let i = -s; i < s; i += 3) { g.strokeStyle = `rgba(0,0,0,${0.06 + rnd() * 0.1})`; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke(); }
  for (const u of [0.25, 0.75]) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(u * s, 0, 2, s); g.fillStyle = 'rgba(255,220,150,0.3)'; g.fillRect(u * s + 4, 0, 1, s); }
}
function plaidDraw(g, s) {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
  const n = 8, w = s / n;
  for (let i = 0; i < n; i++) for (const r of [0, 1]) {
    const bar = (o, t, c) => { g.fillStyle = c; r ? g.fillRect(i * w + o * w, 0, t * w, s) : g.fillRect(0, i * w + o * w, s, t * w); };
    bar(0.05, 0.42, 'rgba(10,10,20,0.5)'); bar(0.68, 0.07, 'rgba(255,245,200,0.75)'); bar(0.86, 0.05, 'rgba(10,10,20,0.45)');
  }
}
function wornDraw(rough) {
  return (g, s) => {
    let q = 77; const r = () => { q = (q * 16807) % 2147483647; return (q - 1) / 2147483646; };
    g.fillStyle = rough ? '#c8c8c8' : '#a8a8a8'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) { // oily and rubbed patches
      const x = r() * s, y = r() * s, d = 15 + r() * 60, a = r() * 0.12, gr = g.createRadialGradient(x, y, 0, x, y, d), c = r() < 0.5 ? 255 : 0;
      gr.addColorStop(0, `rgba(${c},${c},${c},${a})`); gr.addColorStop(1, `rgba(${c},${c},${c},0)`); g.fillStyle = gr; g.fillRect(x - d, y - d, d * 2, d * 2);
    }
    for (let i = 0; i < 260; i++) {
      const x = r() * s, y = r() * s, a = r() * 0.5 - 0.25 + (r() < 0.3 ? 1.5 : 0), l = 4 + r() * r() * 70;
      g.strokeStyle = rough ? `rgba(70,70,70,${0.1 + r() * 0.35})` : `rgba(255,255,255,${0.06 + r() * 0.3})`; g.lineWidth = 0.4 + r() * 0.9;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  };
}
const T = {
  wood: tex(256, woodDraw, [5, 5]),
  woodCyl: (() => { const t = tex(256, woodDraw, [1, 1]); t.rotation = Math.PI / 2; return t; })(),
  metalN: tex(128, noiseDraw('#808080', 2500, 0.25, 1.2), [2, 2], false),
  // worn finish: fine scratches and rubbed spots, brighter in colour and smoother in the roughness map
  worn: tex(512, wornDraw(false), [1, 1]), wornR: tex(512, wornDraw(true), [1, 1], false),
  polyN: tex(128, noiseDraw('#808080', 5000, 0.5, 1.5), [3, 3], false),
  cloth: tex(256, clothDraw, [2, 2]),
  fabricN: tex(128, (g, s) => { g.fillStyle = '#808080'; g.fillRect(0, 0, s, s); for (let i = 0; i < s; i += 3) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, i, s, 1); g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(i, 0, 1, s); } }, [6, 6], false),
};

// ---------------- materials ----------------
const std = (o) => new THREE.MeshStandardMaterial(o);
export const MAT = {
  park: std({ color: 0x5d6269, userData: { far: 0x34373c }, map: T.worn, roughness: 0.62, roughnessMap: T.wornR, metalness: 0.78, bumpMap: T.metalN, bumpScale: 0.3 }),     // parkerized steel
  blued: std({ color: 0x3f434a, userData: { far: 0x202226 }, map: T.worn, roughness: 0.42, roughnessMap: T.wornR, metalness: 0.88 }),
  blade: std({ color: 0xd9dde2, map: T.worn, roughness: 0.36, roughnessMap: T.wornR, metalness: 0.96 }),
  hole: std({ color: 0x050505, roughness: 1, metalness: 0 }),
  dot: std({ color: 0xffffff, emissive: 0xbfffd0, emissiveIntensity: 0.6 }),
  steel: std({ color: 0xb9bec6, roughness: 0.28, metalness: 0.95 }),
  brass: std({ color: 0xc9a24a, roughness: 0.3, metalness: 0.95 }),
  wood: std({ color: 0x8a7a60, map: T.wood, bumpMap: T.wood, bumpScale: 0.2, roughness: 0.5, metalness: 0 }),
  woodCyl: std({ color: 0x8a7a60, map: T.woodCyl, roughness: 0.5 }),
  bakelite: std({ color: 0x4a2618, roughness: 0.4, metalness: 0.05, bumpMap: T.polyN, bumpScale: 0.2 }),
  poly: std({ color: 0x3a3c42, userData: { far: 0x222327 }, map: T.worn, roughness: 0.82, metalness: 0.05, bumpMap: T.polyN, bumpScale: 0.35 }),
  polyTan: std({ color: 0x8c7a5b, roughness: 0.75, metalness: 0.02, bumpMap: T.polyN, bumpScale: 0.3 }),
  odGreen: std({ color: 0x3e4530, roughness: 0.6, metalness: 0.25, bumpMap: T.polyN, bumpScale: 0.25 }),
  rubber: std({ color: 0x141414, roughness: 0.95 }),
  shell: std({ color: 0xa3121f, roughness: 0.45 }),
  lens: std({ color: 0x0d1a2a, roughness: 0.04, metalness: 1 }),
  leather: std({ color: 0x3b2416, roughness: 0.75, bumpMap: T.polyN, bumpScale: 0.3 }),
  warhead: std({ color: 0x4b5532, roughness: 0.5, metalness: 0.35 }),
  tan: std({ color: 0xb59f6e, roughness: 0.6 }),
  // first-person hands (recoloured per skin)
  glove: std({ color: 0x6b5a42, roughness: 0.85, bumpMap: T.fabricN, bumpScale: 0.3 }),
  gloveDark: std({ color: 0x2b2a26, roughness: 0.8 }),
  sleeve: std({ color: 0x1c2945, map: T.cloth, bumpMap: T.fabricN, bumpScale: 0.25, roughness: 0.95 }),
};

// ---------------- geometry helpers ----------------
export function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
export const box = (w, h, d, mat, x = 0, y = 0, z = 0, rx = 0) => {
  const m = mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z); m.rotation.x = rx; return m;
};
export const rbox = (w, h, d, mat, x = 0, y = 0, z = 0, r = Math.min(w, h, d) * 0.22, seg = 2) =>
  mesh(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, Math.min(w, h, d) / 2 - 0.0001)), mat, x, y, z);
// cylinder along an axis ('z' default, along the barrel)
export function cyl(r1, r2, len, mat, x = 0, y = 0, z = 0, axis = 'z', seg = 16) {
  const m = mesh(new THREE.CylinderGeometry(r2, r1, len, seg), mat, x, y, z);
  if (axis === 'z') m.rotation.x = -Math.PI / 2; // r1 at +z end, r2 at -z end
  else if (axis === 'x') m.rotation.z = -Math.PI / 2;
  return m;
}
export const sph = (r, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
  const m = mesh(new THREE.SphereGeometry(r, 16, 12), mat, x, y, z); m.scale.set(sx, sy, sz); return m;
};
export const caps = (r, len, mat, x = 0, y = 0, z = 0) => mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat, x, y, z);
// Flat part with an outline drawn in the side view: pts are [z, y] pairs (gun forward is -z)
function prof(pts, width, mat, x = 0, bevel = 0.003) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y)));
  const depth = Math.max(0.001, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 });
  geo.translate(0, 0, -depth / 2);
  const m = mesh(geo, mat, x, 0, 0);
  m.rotation.y = Math.PI / 2;
  return m;
}

// ---------------- first-person hands ----------------
const V = (p) => new THREE.Vector3(...p);
// rounded bar between two points
function bone(a, b, r, mat) {
  const A = V(a), B = V(b), m = caps(r, A.distanceTo(B), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.sub(A).normalize());
  return m;
}
// bent rod through points: trigger guards, triggers, swivels
const rod = (pts, r, mat, seg = 18) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), seg, r, 7), mat);
// tube along the barrel with a real hole in the front
function bore(ro, ri, len, mat, x, y, z) {
  const c = Math.min(0.0015, (ro - ri) / 3), g = new THREE.Group();
  const p = [[ri, -len / 2], [ro, -len / 2], [ro, len / 2 - c], [ro - c, len / 2], [ri + c, len / 2], [ri, len / 2 - c], [ri, len / 2 - 0.03]];
  const m = mesh(new THREE.LatheGeometry(p.map(([a, b]) => new THREE.Vector2(a, b)), 20), mat);
  m.rotation.x = -Math.PI / 2; g.add(m);
  g.add(cyl(ri, ri, 0.001, MAT.hole, 0, 0, -len / 2 + 0.028));
  g.position.set(x, y, z);
  return g;
}
// accessory rail: a base with evenly cut slots
function rail(g, w, y, z0, z1, x = 0) {
  g.add(box(w * 0.72, 0.006, z0 - z1, MAT.poly, x, y, (z0 + z1) / 2));
  for (let z = z0 - 0.004; z > z1; z -= 0.0105) g.add(box(w, 0.005, 0.0055, MAT.park, x, y + 0.0045, z));
}
const screw = (g, x, y, z, r = 0.0042) => { const s = Math.sign(x) || 1; g.add(cyl(r, r, 0.002, MAT.steel, x, y, z, 'x', 10), box(0.0024, 0.0012, r * 1.5, MAT.hole, x + s * 0.0002, y, z)); };

// Hand closed round a grip, four jointed fingers and a thumb; the sleeve runs back out of view
function arm(x, y, z, side = 1, yaw = 0.35, pitch = 0.25) {
  const a = new THREE.Group(), s = side;
  const palm = rbox(0.034, 0.088, 0.082, MAT.glove, s * 0.026, 0, 0.012, 0.016); a.add(palm);
  a.add(sph(0.026, MAT.glove, s * 0.012, 0.012, 0.042, 1.1, 1.2, 1));             // heel of the thumb
  for (let i = 0; i < 4; i++) {
    const fy = 0.033 - i * 0.0215, r = [0.0108, 0.0114, 0.0108, 0.0094][i], l = [0.96, 1.05, 1, 0.86][i];
    const p = [[s * 0.036, fy, -0.02], [s * 0.031, fy - 0.001, -0.054 * l], [-s * 0.004, fy - 0.003, -0.066 * l], [-s * 0.027, fy - 0.004, -0.046]];
    a.add(bone(p[0], p[1], r * 1.08, MAT.glove), bone(p[1], p[2], r, MAT.glove), bone(p[2], p[3], r * 0.93, MAT.glove));
    a.add(sph(r * 1.2, MAT.gloveDark, s * 0.0375, fy, -0.022, 0.9, 1, 1.15));      // knuckle
  }
  a.add(bone([s * 0.004, 0.036, 0.034], [-s * 0.027, 0.042, 0.006], 0.0135, MAT.glove), bone([-s * 0.027, 0.042, 0.006], [-s * 0.031, 0.036, -0.026], 0.0115, MAT.glove));
  a.add(sph(0.03, MAT.glove, s * 0.016, -0.002, 0.048));                           // wrist joint
  const f = new THREE.Group(); a.add(f); a.userData.fore = f;                      // forearm, may turn on its own
  f.add(cyl(0.031, 0.034, 0.06, MAT.glove, s * 0.014, -0.004, 0.072));
  f.add(cyl(0.039, 0.036, 0.022, MAT.gloveDark, s * 0.012, -0.006, 0.096));        // strap
  // forearm in a sleeve, wider to the elbow, with folds
  f.add(cyl(0.06, 0.042, 0.55, MAT.sleeve, s * 0.006, -0.012, 0.385));
  f.add(mesh(new THREE.TorusGeometry(0.0425, 0.0034, 6, 22), MAT.sleeve, s * 0.008, -0.011, 0.112));  // hem
  for (const [fz, fr, tilt] of [[0.17, 0.0432, 0.35], [0.235, 0.0462, -0.3], [0.32, 0.05, 0.4]]) {     // soft creases
    const c = mesh(new THREE.TorusGeometry(fr, 0.0052, 6, 22), MAT.sleeve, s * 0.008, -0.011, fz); c.scale.set(1.01, 1, 0.55); c.rotation.x = tilt; f.add(c);
  }
  a.position.set(x, y, z);
  a.rotation.set(pitch, side * yaw, 0, 'YXZ');
  a.userData.isArm = true;
  return a;
}
// ---------------- weapons ----------------
// Fictional designs. Each builder adds parts to g (gun-local: forward is -z, origin at the receiver)
// and returns { muzzle, hands: [right, left], parts: moving pieces, mount and grip: third person }.
const moving = (g, name, x, y, z, grab) => { const p = new THREE.Group(); p.name = name; p.position.set(x, y, z); p.userData.grab = grab; g.add(p); return p; };
const guard = (g, z0, z1, y0, y1) => g.add(rod([[0, y0, z0], [0, y1 + 0.004, z0 - 0.002], [0, y1, (z0 + z1) / 2], [0, y1 + 0.006, z1 + 0.002], [0, y0, z1]], 0.0034, MAT.park, 22));
const trigger = (g, y, z) => g.add(rod([[0, y, z], [0, y - 0.012, z - 0.004], [0, y - 0.024, z - 0.001], [0, y - 0.029, z - 0.007]], 0.0032, MAT.blued, 10));
const GUN = {
  // Carbine: machined upper with a full rail, slotted walnut handguard, curved translucent-ribbed magazine
  rifle(g) {
    g.add(prof([[0.09, 0.034], [-0.2, 0.034], [-0.2, -0.004], [0.09, -0.004]], 0.044, MAT.park, 0, 0.004));          // upper
    g.add(prof([[0.088, -0.004], [-0.055, -0.004], [-0.132, -0.004], [-0.136, -0.05], [-0.05, -0.044], [-0.04, -0.03], [0.05, -0.03], [0.088, -0.018]], 0.04, MAT.poly, 0, 0.003)); // lower
    rail(g, 0.021, 0.042, 0.075, -0.2);
    g.add(box(0.0016, 0.017, 0.062, MAT.hole, 0.0222, 0.014, -0.055), box(0.004, 0.004, 0.068, MAT.park, 0.0235, 0.002, -0.055)); // ejection port, lip
    const cover = box(0.0025, 0.014, 0.064, MAT.park, 0.027, -0.006, -0.055); cover.rotation.z = -0.5; g.add(cover);
    g.add(box(0.003, 0.012, 0.016, MAT.park, 0.0235, 0.013, -0.016));                                              // case deflector
    g.add(cyl(0.006, 0.006, 0.004, MAT.steel, 0.0215, -0.017, 0.045, 'x'), box(0.004, 0.0055, 0.022, MAT.blued, 0.0235, -0.015, 0.036)); // selector
    g.add(cyl(0.006, 0.006, 0.004, MAT.steel, -0.0215, -0.017, 0.045, 'x'), box(0.004, 0.0055, 0.022, MAT.blued, -0.0235, -0.015, 0.036));
    for (const s of [-1, 1]) { screw(g, s * 0.0212, -0.012, 0.078); screw(g, s * 0.0212, -0.014, -0.126); }
    // handguard: an octagonal wooden shell, vent slots, steel end cap
    const hg = mesh(new THREE.CylinderGeometry(0.029, 0.031, 0.25, 8), MAT.wood, 0, 0.008, -0.327); hg.rotation.set(-Math.PI / 2, Math.PI / 8, 0); g.add(hg);
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) g.add(rbox(0.003, 0.009, 0.026, MAT.hole, s * 0.0274, 0.008, -0.235 - i * 0.043, 0.0014));
    rail(g, 0.021, 0.042, -0.205, -0.445);
    g.add(cyl(0.0325, 0.0325, 0.01, MAT.park, 0, 0.008, -0.205), cyl(0.031, 0.031, 0.009, MAT.park, 0, 0.008, -0.455));
    // barrel, gas block, ported brake
    g.add(cyl(0.0092, 0.0088, 0.17, MAT.blued, 0, 0.01, -0.535), rbox(0.024, 0.036, 0.028, MAT.park, 0, 0.02, -0.485, 0.005));
    g.add(bore(0.0135, 0.0052, 0.058, MAT.park, 0, 0.01, -0.638));
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) g.add(box(0.002, 0.011, 0.006, MAT.hole, s * 0.0132, 0.012, -0.626 - i * 0.0125));
    g.add(cyl(0.0142, 0.0142, 0.007, MAT.blued, 0, 0.01, -0.605));
    // sights: rear aperture and hooded post, both on the rail
    g.add(rbox(0.024, 0.012, 0.024, MAT.park, 0, 0.052, 0.055, 0.003), mesh(new THREE.TorusGeometry(0.0075, 0.0021, 8, 20), MAT.blued, 0, 0.0685, 0.055));
    g.add(rbox(0.022, 0.012, 0.02, MAT.park, 0, 0.052, -0.432, 0.003), box(0.0022, 0.016, 0.0022, MAT.blued, 0, 0.0615, -0.432));
    for (const s of [-1, 1]) { const e = box(0.0024, 0.024, 0.012, MAT.park, s * 0.0095, 0.0655, -0.432); e.rotation.z = -s * 0.16; g.add(e); }
    guard(g, 0.028, -0.042, -0.03, -0.064); trigger(g, -0.03, -0.006);
    // grip with finger swells and a stippled panel, skeleton stock with a wooden cheek piece
    g.add(prof([[0.03, -0.026], [0.074, -0.026], [0.088, -0.06], [0.112, -0.138], [0.106, -0.147], [0.072, -0.147], [0.06, -0.112], [0.054, -0.09], [0.049, -0.062], [0.04, -0.045]], 0.031, MAT.poly, 0, 0.006));
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const b = box(0.0012, 0.0022, 0.026, MAT.rubber, s * 0.0158, -0.064 - i * 0.011, 0.072 + i * 0.0034); b.rotation.x = 0.25; g.add(b); }
    g.add(cyl(0.0145, 0.0145, 0.2, MAT.park, 0, 0.012, 0.19), cyl(0.018, 0.018, 0.012, MAT.park, 0, 0.012, 0.096));
    g.add(prof([[0.17, 0.034], [0.325, 0.034], [0.336, 0.028], [0.34, -0.108], [0.324, -0.114], [0.3, -0.102], [0.29, -0.03], [0.186, -0.012]], 0.034, MAT.poly, 0, 0.005));
    g.add(rbox(0.037, 0.022, 0.115, MAT.wood, 0, 0.027, 0.25, 0.008), rbox(0.038, 0.145, 0.018, MAT.rubber, 0, -0.038, 0.347, 0.007));
    g.add(rod([[0, -0.098, 0.3], [0.008, -0.112, 0.3], [0, -0.122, 0.3], [-0.008, -0.112, 0.3], [0, -0.098, 0.3]], 0.002, MAT.steel, 16));
    const mag = moving(g, 'mag', 0, -0.044, -0.094, [-0.004, -0.13, -0.085]);
    const curve = (z, y0) => { const out = []; for (let i = 0; i <= 8; i++) { const a = i / 8; out.push([z - 0.052 * a * a, y0 - 0.17 * a]); } return out; };
    mag.add(prof([...curve(0.031, 0.006), ...curve(-0.031, 0.01).reverse()], 0.024, MAT.poly, 0, 0.003));
    for (let i = 1; i < 6; i++) { const a = i / 6, b = rbox(0.0268, 0.0045, 0.05, MAT.poly, 0, -0.17 * a, -0.052 * a * a, 0.0018); b.rotation.x = 0.55 * a; mag.add(b); }
    mag.add(rbox(0.029, 0.01, 0.07, MAT.park, 0, -0.168, -0.052, 0.003));
    mag.add(cyl(0.0048, 0.0048, 0.05, MAT.brass, 0, 0.012, -0.002));                                               // top round
    const bolt = moving(g, 'bolt', 0, 0, 0, [-0.034, 0.018, -0.15]);
    bolt.add(box(0.002, 0.014, 0.04, MAT.steel, 0.0218, 0.014, -0.05), cyl(0.0045, 0.0055, 0.024, MAT.park, -0.033, 0.022, -0.15, 'x'), box(0.006, 0.006, 0.02, MAT.park, -0.0225, 0.022, -0.145));
    return {
      muzzle: [0, 0.01, -0.675], parts: { mag, bolt },
      hands: [arm(0.0, -0.088, 0.079, 1), arm(-0.004, -0.028, -0.34, -1, 0.55, 0.32)],
      mount: [0.2, -0.04, -0.3], grip: [[0, -0.09, 0.075], [0, -0.03, -0.34]],
    };
  },
  // Pump shotgun: twin-tube look, ribbed walnut fore-end, ghost ring sight
  shotgun(g) {
    g.add(prof([[0.078, 0.034], [-0.118, 0.034], [-0.122, -0.03], [0.05, -0.034], [0.078, -0.02]], 0.046, MAT.park, 0, 0.006));
    g.add(box(0.0016, 0.022, 0.07, MAT.hole, 0.0232, 0.012, -0.05), box(0.001, 0.018, 0.05, MAT.steel, 0.0236, 0.012, -0.046));
    g.add(rbox(0.028, 0.003, 0.082, MAT.hole, 0, -0.0345, -0.055, 0.001));                                          // loading port
    g.add(cyl(0.0125, 0.0115, 0.47, MAT.blued, 0, 0.022, -0.355), bore(0.0122, 0.0088, 0.05, MAT.blued, 0, 0.022, -0.612));
    g.add(box(0.007, 0.003, 0.46, MAT.park, 0, 0.0385, -0.385)); for (let i = 0; i < 10; i++) g.add(box(0.004, 0.005, 0.006, MAT.park, 0, 0.0352, -0.175 - i * 0.046));
    g.add(sph(0.0032, MAT.brass, 0, 0.0425, -0.6), mesh(new THREE.TorusGeometry(0.0085, 0.0022, 8, 20), MAT.blued, 0, 0.047, 0.03), rbox(0.02, 0.008, 0.022, MAT.park, 0, 0.037, 0.03, 0.002));
    g.add(cyl(0.0112, 0.0112, 0.45, MAT.park, 0, -0.012, -0.345), cyl(0.0135, 0.0125, 0.03, MAT.park, 0, -0.012, -0.572));
    for (let i = 0; i < 8; i++) { const k = box(0.0015, 0.0015, 0.022, MAT.blued, Math.cos(i * 0.785) * 0.0134, -0.012 + Math.sin(i * 0.785) * 0.0134, -0.57); g.add(k); }
    g.add(rbox(0.03, 0.05, 0.012, MAT.park, 0, 0.005, -0.535, 0.004));                                              // barrel clamp
    const pump = moving(g, 'pump', 0, -0.008, -0.33);
    pump.add(cyl(0.0235, 0.0225, 0.165, MAT.woodCyl, 0, 0, 0)); for (let i = 0; i < 9; i++) pump.add(cyl(0.0248, 0.0248, 0.006, MAT.woodCyl, 0, 0, -0.062 + i * 0.0155));
    for (const s of [-1, 1]) pump.add(cyl(0.0245, 0.0245, 0.006, MAT.park, 0, 0, s * 0.082), box(0.003, 0.006, 0.15, MAT.steel, s * 0.016, 0.006, 0.14));
    guard(g, 0.055, -0.012, -0.034, -0.068); trigger(g, -0.034, 0.02);
    for (const s of [-1, 1]) { screw(g, s * 0.0236, -0.016, 0.05); screw(g, s * 0.0236, -0.016, -0.004); }
    g.add(prof([[0.07, 0.032], [0.12, 0.022], [0.2, 0.026], [0.345, 0.022], [0.362, 0.016], [0.366, -0.114], [0.348, -0.12], [0.2, -0.074], [0.172, -0.1], [0.156, -0.15], [0.122, -0.156], [0.106, -0.14], [0.1, -0.07], [0.074, -0.03]], 0.042, MAT.wood, 0, 0.008));
    g.add(rbox(0.044, 0.142, 0.022, MAT.rubber, 0, -0.049, 0.376, 0.008), rbox(0.045, 0.142, 0.003, MAT.hole, 0, -0.049, 0.3645, 0.001));
    g.add(rbox(0.005, 0.046, 0.088, MAT.poly, -0.0268, 0.0, -0.02, 0.002));
    for (let i = 0; i < 4; i++) g.add(cyl(0.0092, 0.0092, 0.048, MAT.shell, -0.037, 0.008, -0.05 + i * 0.0205, 'y'), cyl(0.0098, 0.0098, 0.012, MAT.brass, -0.037, -0.021, -0.05 + i * 0.0205, 'y'));
    return {
      muzzle: [0, 0.022, -0.655], parts: { pump },
      hands: [arm(0.0, -0.09, 0.124, 1), arm(-0.008, -0.03, -0.33, -1, 0.55, 0.32)],
      mount: [0.2, -0.03, -0.34], grip: [[0, -0.09, 0.12], [0, -0.01, -0.33]],
    };
  },
  // Bolt-action precision rifle: fluted barrel, thumbhole chassis, adjustable cheek rest, large scope
  sniper(g) {
    g.add(cyl(0.02, 0.02, 0.24, MAT.park, 0, 0.012, -0.02), box(0.0016, 0.016, 0.075, MAT.hole, 0.0194, 0.016, -0.03));
    g.add(cyl(0.0145, 0.0115, 0.48, MAT.blued, 0, 0.012, -0.375));
    for (let i = 0; i < 6; i++) g.add(box(0.003, 0.0025, 0.3, MAT.hole, Math.cos(i * 1.047) * 0.0125, 0.012 + Math.sin(i * 1.047) * 0.0125, -0.4));
    g.add(bore(0.0165, 0.0065, 0.07, MAT.park, 0, 0.012, -0.645));
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) g.add(box(0.002, 0.016, 0.006, MAT.hole, s * 0.0163, 0.012, -0.628 - i * 0.0125));
    g.add(prof([[-0.36, 0.002], [0.12, 0.002], [0.15, 0.024], [0.2, 0.026], [0.21, -0.012], [0.205, -0.055], [0.19, -0.092], [0.166, -0.152], [0.118, -0.156], [0.1, -0.12], [0.086, -0.05], [0.03, -0.048], [-0.08, -0.05], [-0.09, -0.042], [-0.35, -0.034]], 0.046, MAT.odGreen, 0, 0.007));
    g.add(prof([[0.196, 0.026], [0.37, 0.026], [0.385, 0.02], [0.39, -0.128], [0.37, -0.134], [0.24, -0.09], [0.24, -0.066], [0.33, -0.09], [0.342, -0.05], [0.33, -0.016], [0.204, -0.012]], 0.04, MAT.odGreen, 0, 0.006));
    g.add(rbox(0.042, 0.022, 0.12, MAT.rubber, 0, 0.041, 0.28, 0.009)); for (const z of [0.25, 0.31]) g.add(cyl(0.004, 0.004, 0.03, MAT.steel, 0, 0.026, z, 'y'));
    g.add(rbox(0.046, 0.15, 0.02, MAT.rubber, 0, -0.052, 0.398, 0.007), cyl(0.008, 0.008, 0.007, MAT.park, 0.022, -0.05, 0.36, 'x'));
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) g.add(rbox(0.003, 0.01, 0.034, MAT.hole, s * 0.0225, -0.017, -0.135 - i * 0.047, 0.0014));
    for (const s of [-1, 1]) { screw(g, s * 0.0234, -0.02, 0.1); screw(g, s * 0.0234, -0.02, -0.075); }
    guard(g, 0.095, 0.03, -0.05, -0.082); trigger(g, -0.05, 0.066);
    rail(g, 0.021, 0.036, 0.085, -0.13);
    for (const z of [-0.1, 0.055]) { g.add(rbox(0.03, 0.022, 0.018, MAT.park, 0, 0.05, z, 0.003), cyl(0.0205, 0.0205, 0.016, MAT.park, 0, 0.078, z)); for (const s of [-1, 1]) screw(g, s * 0.0205, 0.078, z, 0.0026); }
    g.add(cyl(0.017, 0.017, 0.28, MAT.blued, 0, 0.078, -0.03), cyl(0.017, 0.029, 0.06, MAT.blued, 0, 0.078, -0.2), bore(0.029, 0.0262, 0.07, MAT.blued, 0, 0.078, -0.265));
    g.add(cyl(0.022, 0.017, 0.05, MAT.blued, 0, 0.078, 0.135), cyl(0.0225, 0.0225, 0.03, MAT.rubber, 0, 0.078, 0.175), cyl(0.0236, 0.0236, 0.01, MAT.blued, 0, 0.078, 0.152));
    for (const [x, y, ax] of [[0, 0.105, 'y'], [0.027, 0.078, 'x'], [-0.027, 0.078, 'x']]) {
      g.add(cyl(0.0125, 0.0125, 0.022, MAT.park, x, y, -0.03, ax, 20));
      for (let i = 0; i < 10; i++) { const a = i * 0.628, c = Math.cos(a) * 0.0126, d = Math.sin(a) * 0.0126; g.add(ax === 'y' ? box(0.0016, 0.014, 0.0016, MAT.blued, x + c, y + 0.002, -0.03 + d) : box(0.014, 0.0016, 0.0016, MAT.blued, x, y + c, -0.03 + d)); }
    }
    g.add(cyl(0.0262, 0.0262, 0.002, MAT.lens, 0, 0.078, -0.284), cyl(0.0195, 0.0195, 0.002, MAT.lens, 0, 0.078, 0.191));
    for (const s of [-1, 1]) g.add(cyl(0.0055, 0.0045, 0.16, MAT.park, s * 0.016, -0.046, -0.235), cyl(0.0075, 0.0075, 0.018, MAT.rubber, s * 0.016, -0.046, -0.15));
    g.add(rbox(0.044, 0.02, 0.026, MAT.park, 0, -0.043, -0.325, 0.004));
    const mag = moving(g, 'mag', 0, -0.066, -0.03, [-0.004, -0.1, -0.02]);
    mag.add(rbox(0.032, 0.055, 0.082, MAT.park, 0, 0, 0, 0.004), rbox(0.036, 0.009, 0.088, MAT.poly, 0, -0.029, 0, 0.003)); for (const s of [-1, 1]) for (const z of [-0.018, 0.012]) mag.add(box(0.002, 0.034, 0.006, MAT.blued, s * 0.0162, 0.002, z));
    const bolt = moving(g, 'bolt', 0, 0.012, 0.07);
    bolt.add(cyl(0.0125, 0.0125, 0.07, MAT.steel, 0, 0, 0.055), cyl(0.0145, 0.012, 0.02, MAT.park, 0, 0, 0.098), bone([0.012, 0, 0], [0.052, -0.022, 0.012], 0.0042, MAT.steel), sph(0.0115, MAT.park, 0.06, -0.027, 0.014, 1, 1, 1.15));
    return {
      muzzle: [0, 0.012, -0.69], parts: { mag, bolt },
      hands: [arm(0.0, -0.1, 0.14, 1), arm(-0.006, -0.056, -0.2, -1, 0.55, 0.3)],
      mount: [0.2, -0.04, -0.38], grip: [[0, -0.1, 0.14], [0, -0.05, -0.2]],
    };
  },
  // Compact service pistol: angular slide with cut serrations, lightening window, stippled frame
  pistol(g) {
    g.add(prof([[0.05, 0.018], [-0.128, 0.018], [-0.128, 0.004], [-0.05, -0.002], [0.05, -0.002]], 0.026, MAT.poly, 0, 0.003));
    g.add(box(0.02, 0.004, 0.05, MAT.poly, 0, 0.0, -0.098)); for (let i = 0; i < 3; i++) g.add(box(0.0235, 0.004, 0.004, MAT.poly, 0, 0.0, -0.085 - i * 0.011));
    g.add(prof([[0.006, 0.004], [0.05, 0.004], [0.056, -0.012], [0.073, -0.096], [0.07, -0.104], [0.034, -0.106], [0.026, -0.076], [0.021, -0.058], [0.016, -0.034], [0.006, -0.016]], 0.028, MAT.poly, 0, 0.005));
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) g.add(box(0.0012, 0.0032, 0.0045, MAT.rubber, s * 0.0143, -0.03 - i * 0.0076, 0.031 + j * 0.0085 + i * 0.0017));
    guard(g, 0.01, -0.044, 0.0, -0.028); trigger(g, 0.0, -0.014);
    for (const s of [-1, 1]) { g.add(rbox(0.003, 0.006, 0.022, MAT.park, s * 0.0142, 0.011, 0.012, 0.001)); screw(g, s * 0.0136, 0.004, -0.004, 0.0026); }
    g.add(box(0.001, 0.005, 0.03, MAT.steel, 0.0136, 0.009, -0.07));                                               // number plate
    const slide = moving(g, 'bolt', 0, 0, 0, [-0.004, 0.045, 0.02]);
    slide.add(prof([[0.052, 0.02], [0.052, 0.05], [0.046, 0.054], [-0.13, 0.054], [-0.138, 0.046], [-0.138, 0.02]], 0.026, MAT.park, 0, 0.003));
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const a = box(0.0014, 0.026, 0.0026, MAT.hole, s * 0.0132, 0.037, 0.042 - i * 0.0058); a.rotation.x = -0.22; slide.add(a); }
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const a = box(0.0014, 0.018, 0.0026, MAT.hole, s * 0.0132, 0.038, -0.108 - i * 0.0058); a.rotation.x = -0.22; slide.add(a); }
    slide.add(box(0.0014, 0.014, 0.036, MAT.hole, 0.0132, 0.044, -0.03), box(0.014, 0.0014, 0.034, MAT.steel, 0.005, 0.0545, -0.03), box(0.012, 0.0015, 0.03, MAT.hole, 0, 0.0546, -0.082));
    slide.add(box(0.0065, 0.008, 0.008, MAT.blued, 0.0072, 0.059, 0.038), box(0.0065, 0.008, 0.008, MAT.blued, -0.0072, 0.059, 0.038), box(0.0038, 0.008, 0.006, MAT.blued, 0, 0.059, -0.125));
    for (const s of [-1, 1]) slide.add(sph(0.0014, MAT.dot, s * 0.0072, 0.059, 0.0424)); slide.add(sph(0.0014, MAT.dot, 0, 0.0595, -0.1215));
    g.add(bore(0.0078, 0.0046, 0.05, MAT.steel, 0, 0.041, -0.118), cyl(0.0045, 0.0045, 0.006, MAT.steel, 0, 0.026, -0.139));
    const mag = moving(g, 'mag', 0, 0, 0, [-0.004, -0.115, 0.055]);
    const body = rbox(0.019, 0.098, 0.03, MAT.steel, 0, -0.058, 0.045, 0.003); body.rotation.x = -0.2; mag.add(body, rbox(0.03, 0.009, 0.046, MAT.poly, 0, -0.112, 0.053, 0.003));
    return {
      muzzle: [0, 0.041, -0.152], parts: { mag, bolt: slide },
      hands: [arm(0.0, -0.052, 0.042, 1, 0.3), arm(-0.022, -0.068, 0.045, -1, 0.5, 0.2)],
      mount: [0.05, 0.0, -0.45], grip: [[0, -0.05, 0.04], [-0.01, -0.06, 0.04]],
    };
  },
  // Field knife: full-tang drop-point blade with a ground bevel and fuller, contoured wooden scales
  knife(g) {
    const top = [], low = [];
    for (let i = 0; i <= 12; i++) { const a = i / 12, z = -0.19 * a; top.push([z, 0.013 - (a > 0.62 ? Math.pow((a - 0.62) / 0.38, 1.7) * 0.012 : 0)]); low.push([z, -0.019 + (a > 0.55 ? Math.pow((a - 0.55) / 0.45, 2.1) * 0.02 : 0)]); }
    // blade built as a wedge: 4.4 mm at the spine, sharp at the edge
    const pos = [], idx = [];
    for (let i = 0; i <= 12; i++) { const [z, t] = top[i], l = low[i][1], m = l + (t - l) * 0.42, w = 0.0022 * (1 - i / 12 * 0.75); for (const [x, y] of [[-w, t], [w, t], [w, m], [0, l], [-w, m]]) pos.push(x, y, z); }
    for (let i = 0; i < 12; i++) for (let j = 0; j < 5; j++) { const a = i * 5 + j, b = i * 5 + (j + 1) % 5; idx.push(a, a + 5, b, b, a + 5, b + 5); }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setIndex(idx);
    const flat = bg.toNonIndexed(); flat.computeVertexNormals(); flat.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(flat.attributes.position.count * 2), 2));
    g.add(mesh(flat, MAT.blade));
    for (const s of [-1, 1]) g.add(rbox(0.0008, 0.004, 0.085, MAT.park, s * 0.0021, 0.006, -0.062, 0.0003));       // fuller
    for (let i = 0; i < 5; i++) g.add(box(0.0046, 0.0016, 0.0018, MAT.park, 0, 0.0132, -0.012 - i * 0.005));       // jimping
    g.add(rbox(0.013, 0.05, 0.009, MAT.steel, 0, -0.003, 0.004, 0.003), box(0.005, 0.028, 0.125, MAT.blade, 0, -0.003, 0.068));
    for (const s of [-1, 1]) {
      g.add(prof([[0.009, 0.011], [0.05, 0.014], [0.1, 0.012], [0.13, 0.013], [0.134, -0.014], [0.122, -0.022], [0.108, -0.016], [0.085, -0.02], [0.06, -0.022], [0.035, -0.016], [0.009, -0.017]], 0.0085, MAT.wood, s * 0.0065, 0.0035));
      for (const z of [0.026, 0.066, 0.112]) g.add(cyl(0.0032, 0.0032, 0.0014, MAT.brass, s * 0.0112, -0.002, z, 'x', 12));
    }
    return { muzzle: [0, 0, -0.3], parts: {}, hands: [arm(0, -0.005, 0.066, 1, 0.2, 0.1)], mount: [0.23, -0.195, -0.42], grip: [[0, -0.005, 0.06]] };
  },
  // Fragmentation grenade: segmented body, fuse, lever and pull ring
  grenade(g) {
    g.add(sph(0.04, MAT.odGreen, 0, 0, 0, 1, 1.12, 1));
    for (let i = -2; i <= 2; i++) { const y = i * 0.0145, r = Math.sqrt(Math.max(0, 1 - (y / 0.045) ** 2)) * 0.0405; const t = mesh(new THREE.TorusGeometry(r, 0.0011, 6, 28), MAT.hole, 0, y, 0); t.rotation.x = Math.PI / 2; g.add(t); }
    for (let i = 0; i < 5; i++) { const t = mesh(new THREE.TorusGeometry(0.0403, 0.0011, 6, 28), MAT.hole); t.rotation.y = i * Math.PI / 5; t.scale.y = 1.12; g.add(t); }
    g.add(cyl(0.0135, 0.0125, 0.02, MAT.park, 0, 0.05, 0, 'y'), cyl(0.0095, 0.0095, 0.016, MAT.steel, 0, 0.066, 0, 'y'));
    g.add(rod([[0, 0.074, 0.004], [0, 0.074, -0.016], [0, 0.056, -0.036], [0, 0.02, -0.046], [0, -0.02, -0.044]], 0.0036, MAT.steel, 20));
    const ring = mesh(new THREE.TorusGeometry(0.0135, 0.0017, 8, 24), MAT.steel, 0.026, 0.062, 0); ring.rotation.y = Math.PI / 2.6; g.add(ring, cyl(0.0014, 0.0014, 0.03, MAT.steel, 0.006, 0.066, 0, 'x', 8));
    return { muzzle: [0, 0, -0.1], parts: {}, hands: [arm(0.005, -0.045, 0.04, 1, 0.3, 0.35)], mount: [0.25, 0, -0.25], grip: [[0, -0.05, 0.03]] };
  },
  // Shoulder launcher: ribbed composite tube, box sight, folding grips; the warhead hides while reloading
  rpg(g) {
    g.add(cyl(0.0335, 0.0335, 0.92, MAT.odGreen, 0, 0, 0.05)); for (const z of [-0.36, -0.26, 0.2, 0.3, 0.4]) g.add(cyl(0.0365, 0.0365, 0.018, MAT.odGreen, 0, 0, z));
    g.add(cyl(0.0415, 0.0415, 0.25, MAT.rubber, 0, 0, -0.03)); for (let i = 0; i < 9; i++) g.add(cyl(0.0432, 0.0432, 0.008, MAT.rubber, 0, 0, -0.14 + i * 0.0275));
    g.add(bore(0.041, 0.031, 0.05, MAT.park, 0, 0, -0.425), cyl(0.05, 0.035, 0.09, MAT.park, 0, 0, 0.545), cyl(0.052, 0.052, 0.012, MAT.rubber, 0, 0, 0.592), cyl(0.042, 0.042, 0.002, MAT.hole, 0, 0, 0.599));
    g.add(rbox(0.034, 0.028, 0.29, MAT.poly, 0, -0.048, -0.02, 0.006));
    g.add(prof([[-0.15, -0.06], [-0.108, -0.06], [-0.112, -0.13], [-0.122, -0.144], [-0.146, -0.144], [-0.154, -0.125]], 0.028, MAT.poly, 0, 0.006));
    g.add(prof([[0.072, -0.058], [0.11, -0.058], [0.136, -0.14], [0.13, -0.15], [0.102, -0.15], [0.084, -0.1]], 0.029, MAT.poly, 0, 0.006));
    guard(g, 0.074, 0.012, -0.06, -0.092); trigger(g, -0.06, 0.045);
    g.add(rbox(0.05, 0.05, 0.12, MAT.poly, -0.065, 0.028, 0.0, 0.008), bore(0.019, 0.016, 0.04, MAT.park, -0.065, 0.032, -0.075), cyl(0.016, 0.016, 0.002, MAT.lens, -0.065, 0.032, -0.088), cyl(0.017, 0.02, 0.04, MAT.rubber, -0.065, 0.032, 0.078));
    g.add(box(0.03, 0.012, 0.05, MAT.park, -0.04, 0.02, 0)); for (const z of [-0.04, 0.03]) screw(g, -0.091, 0.03, z);
    g.add(rbox(0.014, 0.026, 0.012, MAT.park, 0, 0.046, 0.05, 0.002), box(0.0035, 0.03, 0.005, MAT.park, 0, 0.052, -0.32), rbox(0.014, 0.006, 0.02, MAT.park, 0, 0.038, -0.32, 0.002));
    g.add(cyl(0.0338, 0.0338, 0.012, MAT.tan, 0, 0, 0.35), rbox(0.05, 0.05, 0.1, MAT.rubber, 0, -0.026, 0.24, 0.014));
    const warhead = moving(g, 'warhead', 0, 0, -0.44);
    warhead.add(...rocketBody(1).children);
    return {
      muzzle: [0, 0, -0.75], parts: { warhead },
      hands: [arm(0.0, -0.11, 0.108, 1, 0.3, 0.25), arm(-0.004, -0.105, -0.13, -1, 0.5, 0.3)],
      mount: [0.17, 0.12, -0.12], grip: [[0, -0.11, 0.1], [0, -0.105, -0.13]],
    };
  },
};

// Rocket: finned motor behind a stepped, blunt warhead with a contact fuse. Points to -z from z = 0.
function rocketBody(scale = 1) {
  const r = new THREE.Group();
  r.add(cyl(0.024, 0.024, 0.08, MAT.warhead, 0, 0, -0.04), cyl(0.024, 0.043, 0.035, MAT.warhead, 0, 0, -0.0975));
  r.add(cyl(0.043, 0.043, 0.12, MAT.warhead, 0, 0, -0.175), cyl(0.0445, 0.0445, 0.01, MAT.tan, 0, 0, -0.135), cyl(0.0445, 0.0445, 0.005, MAT.shell, 0, 0, -0.215));
  r.add(cyl(0.043, 0.03, 0.045, MAT.warhead, 0, 0, -0.2575), cyl(0.03, 0.022, 0.05, MAT.warhead, 0, 0, -0.305), cyl(0.015, 0.012, 0.03, MAT.steel, 0, 0, -0.345));
  r.scale.setScalar(scale);
  return r;
}
// Flying rocket for the world: nose toward +z (Object3D.lookAt points +z at the target)
export function rocketMesh() {
  const g = new THREE.Group();
  const body = rocketBody(1);
  body.add(cyl(0.02, 0.02, 0.3, MAT.odGreen, 0, 0, 0.15));
  for (let i = 0; i < 4; i++) {
    const f = box(0.002, 0.05, 0.07, MAT.park, 0, 0, 0.27);
    f.rotation.z = (i * Math.PI) / 2; f.geometry.translate(0, 0.035, 0);
    body.add(f);
  }
  body.rotation.y = Math.PI;
  g.add(body);
  return g;
}
export function nadeMesh() {
  const g = new THREE.Group();
  GUN.grenade(g);
  g.scale.setScalar(1.3);
  return g;
}

export function buildViewmodel(w) {
  const g = new THREE.Group();
  const info = GUN[w](g);
  for (const h of info.hands) g.add(h);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(...info.muzzle);
  g.add(muzzle);
  // moving pieces stay separate, everything else becomes one mesh per material
  const parts = { ...info.parts, armR: info.hands[0], armL: info.hands[1] };
  if (w === 'knife') { parts.fore = info.hands[0].userData.fore; info.hands[0].remove(parts.fore); g.add(parts.fore); parts.armR.rotation.set(0, 0, 0); }
  const list = Object.values(parts).filter(Boolean);
  for (const p of list) p.userData.base = p.position.clone();
  bakeNode(g, [muzzle, ...list]);
  for (const p of list) bakeNode(p);
  g.userData = { muzzle, parts };
  g.traverse((o) => { o.castShadow = false; o.frustumCulled = false; });
  return g;
}
// Where the camera sits relative to each gun: hip fire and aiming down the sights
export const VM_POSE = {
  rifle: { hip: [0.19, -0.19, -0.42], ads: [0, -0.071, -0.3] },
  shotgun: { hip: [0.19, -0.2, -0.4], ads: [0, -0.046, -0.3] },
  sniper: { hip: [0.19, -0.2, -0.45], ads: [0, -0.078, -0.25] },
  pistol: { hip: [0.17, -0.17, -0.38], ads: [0, -0.062, -0.32] },
  knife: { hip: [0.24, -0.25, -0.44], ads: [0.24, -0.25, -0.44] },
  rpg: { hip: [0.2, -0.12, -0.3], ads: [0, -0.068, -0.4] },
  grenade: { hip: [0.22, -0.22, -0.4], ads: [0.22, -0.22, -0.4] },
};

// Merge all static meshes under `node` into one mesh per material (far fewer draw calls).
// Subtrees in `keep` stay as they are (animated parts); invisible colliders are just removed.
// The removed meshes keep their matrixWorld, so they still work for raycasting.
// People and their guns share one material: a texture atlas (cloth, denim, plaid, plain white,
// lettering) tinted by vertex colours, so each body part is a single draw call.
const ATLAS = 1024;
const REGION = { // x, y, w, h on the canvas
  jeans: [0, 0, 512, 512], cloth: [512, 0, 512, 512], plaid: [0, 512, 512, 512],
  plain: [512, 512, 256, 256], police: [768, 512, 256, 72],
};
const atlasTex = tex(ATLAS, (g) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, ATLAS, ATLAS);
  const put = (draw, [x, y, w]) => {
    const c = document.createElement('canvas'); c.width = c.height = w;
    draw(c.getContext('2d'), w); g.drawImage(c, x, y);
  };
  put(jeansDraw, REGION.jeans); put(clothDraw, REGION.cloth); put(plaidDraw, REGION.plaid);
  const [x, y, w, h] = REGION.police;
  g.fillStyle = '#14161b'; g.fillRect(x, y, w, h);
  g.fillStyle = '#f2f4f7'; g.font = 'bold 58px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('POLICE', x + w / 2, y + h / 2 + 3, w - 16);
});
export const SOLDIER = std({ map: atlasTex, vertexColors: true, roughness: 0.78, metalness: 0.03 });
// Moves UVs into the material's atlas region; vertex colour = material colour x painted shading
export function atlasify(geo, mat) {
  const n = geo.attributes.position.count, uv = geo.attributes.uv, paint = geo.attributes.color;
  const [x, y, w, h] = REGION[mat.userData.region] || REGION.plain;
  const t = (v) => 0.015 + 0.97 * Math.min(1, Math.max(0, v));
  for (let i = 0; i < n; i++) uv.setXY(i, (x + t(uv.getX(i)) * w) / ATLAS, 1 - (y + (1 - t(uv.getY(i))) * h) / ATLAS);
  const col = new Float32Array(n * 3), c = mat.userData.far !== undefined ? new THREE.Color(mat.userData.far) : mat.color;
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r * (paint ? paint.getX(i) : 1);
    col[i * 3 + 1] = c.g * (paint ? paint.getY(i) : 1);
    col[i * 3 + 2] = c.b * (paint ? paint.getZ(i) : 1);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
export function indexed(src) {
  const geo = src.clone();
  if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
  return geo;
}
export function bakeNode(node, keep = [], { skipTransparent = false, atlas = false } = {}) {
  node.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
  const keepSet = new Set(keep);
  const groups = new Map(), removed = [];
  const visit = (o) => {
    for (const c of [...o.children]) {
      if (keepSet.has(c) || c.isCamera || c.isLight) continue;
      if (c.isMesh && !c.isInstancedMesh && !c.isSkinnedMesh) {
        if (c.material.visible === false) { c.parent.remove(c); removed.push(c); continue; }
        if (!(skipTransparent && c.material.transparent) && c.geometry.attributes.normal) {
          // people keep shared vertices (several times less memory); the map mixes both kinds
          const geo = atlas ? indexed(c.geometry) : c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
          for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k) && !(atlas && k === 'color')) geo.deleteAttribute(k);
          if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
          geo.clearGroups();
          geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld));
          if (atlas) atlasify(geo, c.material);
          const key = atlas ? 'atlas' : `${c.material.uuid}|${c.castShadow}|${c.receiveShadow}`;
          if (!groups.has(key)) groups.set(key, { mat: atlas ? SOLDIER : c.material, cast: c.castShadow, recv: c.receiveShadow, geos: [] });
          groups.get(key).geos.push(geo);
          visit(c); // a mesh's own children merge too
          c.parent.remove(c); removed.push(c);
          continue;
        }
      }
      visit(c);
    }
  };
  visit(node);
  for (const { mat, cast, recv, geos } of groups.values()) {
    const m = new THREE.Mesh(mergeGeometries(geos, false), mat);
    m.castShadow = cast; m.receiveShadow = recv;
    node.add(m);
  }
  return removed;
}
function bake(group) {
  const out = new THREE.Group();
  out.add(group);
  bakeNode(out, [], { atlas: true });
  out.remove(group);
  return out;
}
const remoteInfo = {}, remoteGuns = {};
// Third-person gun (no arms), placed in the remote player's aim frame.
// Built once; every player gets a clone that shares the geometry.
export function remoteGun(w) {
  if (remoteGuns[w]) return remoteGuns[w].clone();
  const g = new THREE.Group();
  const info = GUN[w](g);
  const baked = bake(g);
  baked.position.set(...info.mount);
  remoteInfo[w] = info;
  remoteGuns[w] = baked;
  return baked.clone();
}
// Hand targets in the aim frame for a weapon (right, left)
export function remoteGrips(w) {
  const info = remoteInfo[w] || (remoteGun(w), remoteInfo[w]);
  return info.grip.map((p) => p.map((v, i) => v + info.mount[i]));
}

// ---------------- street props ----------------
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0e1418, roughness: 0.05, metalness: 0.2, clearcoat: 1, envMapIntensity: 1.6 });
const paintCache = new Map();
function paint(color) {
  if (!paintCache.has(color)) paintCache.set(color, new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.08 }));
  return paintCache.get(color);
}
const tireMat = std({ color: 0x151515, roughness: 0.9 });
const rimMat = std({ color: 0xb8bcc2, roughness: 0.25, metalness: 1 });
const headMat = std({ color: 0xfff4dc, emissive: 0xfff0d0, emissiveIntensity: 0.6, roughness: 0.1 });
const tailMat = std({ color: 0x8a0d12, emissive: 0x5a0000, emissiveIntensity: 0.6, roughness: 0.2 });
// Side outline [x, y] extruded across the car's width (cars point along x, front at -x)
function side(pts, width, mat, bevel = 0.04) {
  const depth = Math.max(0.01, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))),
    { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 4 });
  geo.translate(0, 0, -depth / 2);
  return mesh(geo, mat);
}
// A hatchback/sedan filling the collision box (length L along x, width W)
export function carModel(L, W, color) {
  const g = new THREE.Group();
  const p = paint(color), h = L / 2;
  g.add(side([[h - 0.05, 0.3], [h, 0.72], [h - 0.2, 0.96], [1.45, 1.0], [-0.92, 1.0], [-h + 0.25, 0.9], [-h, 0.68], [-h + 0.05, 0.3]], W - 0.04, p));
  g.add(side([[1.45, 0.98], [1.2, 1.53], [-0.5, 1.53], [-0.92, 0.98]], W - 0.2, glassMat, 0.03));
  g.add(side([[1.24, 1.5], [-0.52, 1.5], [-0.48, 1.6], [1.2, 1.6]], W - 0.16, p, 0.03));
  g.add(box(0.08, 0.55, W - 0.12, p, 0.42, 1.25, 0));                               // B pillars
  // bumpers, lights, mirrors, plates
  g.add(rbox(0.16, 0.2, W - 0.02, MAT.poly, -h - 0.02, 0.38, 0, 0.05), rbox(0.16, 0.2, W - 0.02, MAT.poly, h + 0.02, 0.38, 0, 0.05));
  for (const s of [-1, 1]) {
    g.add(rbox(0.06, 0.1, 0.3, headMat, -h + 0.01, 0.72, s * (W / 2 - 0.28), 0.02));
    g.add(rbox(0.06, 0.1, 0.28, tailMat, h - 0.04, 0.8, s * (W / 2 - 0.25), 0.02));
    g.add(rbox(0.14, 0.08, 0.1, p, -0.85, 1.05, s * (W / 2 + 0.03), 0.02));
    // wheels with rims and arches
    for (const x of [-h + 0.8, h - 0.8]) {
      const t = cyl(0.33, 0.33, 0.22, tireMat, x, 0.33, s * (W / 2 - 0.13), 'z', 20);
      const r = cyl(0.2, 0.2, 0.226, rimMat, x, 0.33, s * (W / 2 - 0.13), 'z', 14);
      g.add(t, r);
    }
  }
  g.add(box(0.02, 0.11, 0.36, MAT.tan, -h - 0.11, 0.42, 0), box(0.02, 0.11, 0.36, MAT.tan, h + 0.11, 0.42, 0));
  return g;
}
// Street lamp: tapered pole, arm and a lamp head lit from below
const lampGlow = std({ color: 0xfff2d0, emissive: 0xffe2a8, emissiveIntensity: 2.2 });
export function lampModel(height, reach) {
  const g = new THREE.Group();
  g.add(cyl(0.07, 0.11, height, MAT.park, 0, height / 2, 0, 'y', 12));
  g.add(cyl(0.13, 0.13, 0.25, MAT.park, 0, 0.12, 0, 'y', 12));
  g.add(cyl(0.035, 0.035, reach, MAT.park, 0, height - 0.05, reach / 2, 'z', 8));
  g.add(rbox(0.32, 0.12, 0.7, MAT.park, 0, height - 0.05, reach, 0.04));
  g.add(box(0.24, 0.02, 0.56, lampGlow, 0, height - 0.115, reach));
  return g;
}
