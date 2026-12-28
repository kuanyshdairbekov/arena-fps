// Weapon, hand and soldier models built from primitives with PBR materials and
// procedural textures (wood grain, camouflage, polymer and metal finishes).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { weaponSkin } from './weapon-skins.js';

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
  warhead: std({ color: 0x6b7038, roughness: 0.48, metalness: 0.15 }),
  tan: std({ color: 0xb59f6e, roughness: 0.6 }),
  gunSteel: std({ color: 0x7d838b, userData: { far: 0x4a4e54 }, map: T.worn, roughness: 0.52, roughnessMap: T.wornR, metalness: 0.82, bumpMap: T.metalN, bumpScale: 0.25 }),
  gunGrey: std({ color: 0x4c5058, userData: { far: 0x303338 }, map: T.worn, roughness: 0.66, roughnessMap: T.wornR, metalness: 0.6, bumpMap: T.metalN, bumpScale: 0.25 }),
  magSteel: std({ color: 0x5b5350, userData: { far: 0x35302e }, map: T.worn, roughness: 0.6, roughnessMap: T.wornR, metalness: 0.7, bumpMap: T.metalN, bumpScale: 0.35 }),
  black: std({ color: 0x131416, roughness: 0.74, metalness: 0.05, bumpMap: T.polyN, bumpScale: 0.45 }),
  chrome: std({ color: 0xe6e3dc, roughness: 0.17, metalness: 1 }),
  olive: std({ color: 0x59614a, userData: { far: 0x3d4431 }, map: T.worn, roughness: 0.68, metalness: 0.35, bumpMap: T.metalN, bumpScale: 0.2 }),
  blackBlade: std({ color: 0x33353a, userData: { far: 0x1c1d20 }, map: T.worn, roughness: 0.48, roughnessMap: T.wornR, metalness: 0.75 }),
  nadeGreen: std({ color: 0x5a6047, userData: { far: 0x454b35 }, roughness: 0.66, metalness: 0.3, bumpMap: T.polyN, bumpScale: 0.6 }),
  yellow: std({ color: 0xd9a51c, roughness: 0.6 }),
  nadeWhite: std({ color: 0xe4e4dc, roughness: 0.65 }), nadeBlue: std({ color: 0x2f6fe0, roughness: 0.5 }),
  woodRed: std({ color: 0x8f7862, userData: { far: 0x70452b }, map: T.wood, bumpMap: T.wood, bumpScale: 0.25, roughness: 0.42 }),
  woodRedCyl: std({ color: 0x8f7862, userData: { far: 0x70452b }, map: T.woodCyl, roughness: 0.42 }),
  woodTube: std({ color: 0xb4946e, userData: { far: 0x7d4a2a }, map: T.wood, bumpMap: T.wood, bumpScale: 0.2, roughness: 0.4 }),
  woodTubeCyl: std({ color: 0xb4946e, userData: { far: 0x7d4a2a }, map: T.woodCyl, roughness: 0.4 }),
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

// Hand closed round a grip; the sleeve runs back out of view. Glove and sleeve come from
// hands.glb (tools/blender/build_arms.py): a fist for grips and an open hand that carries a
// handguard from below. Without the file the hand is built from jointed fingers.
let HAND = null;
// materials of the modelled hands, coloured together with MAT.glove and MAT.sleeve (applyHands in people.js)
export const HAND_MATS = { gloves: [], sleeves: [] };
// the same shape for the other side of the body
function mirrored(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.scale(-1, 1, 1);
  for (const at of Object.values(g.attributes)) { // every triangle turned over, or it would face inwards
    const a = at.array, n = at.itemSize;
    for (let i = 0; i < a.length; i += 3 * n) for (let k = 0; k < n; k++) { const t = a[i + n + k]; a[i + n + k] = a[i + 2 * n + k]; a[i + 2 * n + k] = t; }
  }
  return g;
}
function modelledArm(kind, side) {
  const H = HAND[kind], G = side > 0 ? H.R : H.L;
  const a = new THREE.Group(), f = new THREE.Group();
  a.add(f); a.userData.fore = f; a.userData.isArm = true; a.userData.cuff = H.cuff;
  a.add(mesh(G.hand, H.glove)); f.add(mesh(G.sleeve, H.cloth));
  return a;
}
// A longer forearm: drawn out from the cuff, so that it does not come away from the glove
function reach(a, k) {
  const f = a.userData.fore;
  f.scale.z = k;
  if (a.userData.cuff) f.position.z = -a.userData.cuff * (k - 1);
}
// Open left hand under a handguard: the middle of the palm at (x, y, z), fingers across the gun.
// `fist` is what stands there when hands.glb is missing.
function hold(x, y, z, yaw, pitch, roll, fist) {
  if (!HAND) return fist();
  const a = modelledArm('hold', -1);
  a.position.set(x, y, z);
  a.rotation.set(pitch, -yaw, roll, 'YXZ');
  reach(a, 1.5); // the elbow stays below the edge of the screen
  return a;
}
const HOLD = [0.8, 0.38, 0]; // yaw, pitch, roll of the carrying hand on a long gun
function arm(x, y, z, side = 1, yaw = 0.35, pitch = 0.25) {
  if (HAND) {
    const a = modelledArm('grip', side);
    a.position.set(x, y, z);
    a.rotation.set(pitch, side * yaw, 0, 'YXZ');
    return a;
  }
  const a = new THREE.Group(), s = side;
  const f = new THREE.Group(); a.add(f); a.userData.fore = f;                      // forearm, may turn on its own
  {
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
    f.add(cyl(0.031, 0.034, 0.06, MAT.glove, s * 0.014, -0.004, 0.072));
    f.add(cyl(0.039, 0.036, 0.022, MAT.gloveDark, s * 0.012, -0.006, 0.096));        // strap
  }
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
// closed skin through cross-sections, flat shaded: ground blades
function skin(rings, mat) {
  const pos = [], idx = [], n = rings[0].length;
  for (const r of rings) for (const p of r) pos.push(...p);
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; idx.push(a, a + n, b, b, a + n, b + n); }
  // faces must look outward whichever way the outline was drawn, or the near wall turns invisible
  const all = rings.flat(), mid = [0, 1, 2].map((k) => all.reduce((s, p) => s + p[k], 0) / all.length);
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) { const [p, q, r] = [idx[i], idx[i + 1], idx[i + 2]].map((v) => all[v].map((x, k) => x - mid[k])); vol += p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0]); }
  if (vol < 0) idx.reverse();
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setIndex(idx);
  const flat = bg.toNonIndexed(); flat.computeVertexNormals();
  const uv = new Float32Array(flat.attributes.position.count * 2); for (let i = 0; i < uv.length / 2; i++) { uv[i * 2] = flat.attributes.position.getZ(i) * 5; uv[i * 2 + 1] = flat.attributes.position.getY(i) * 5; }
  flat.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return mesh(flat, mat);
}
// turned part along the barrel: pts are [z, radius], from the back to the front
const lathe = (pts, mat, y = 0, seg = 24) => { const m = mesh(new THREE.LatheGeometry(pts.map(([z, r]) => new THREE.Vector2(r, -z)), seg), mat, 0, y, 0); m.rotation.x = -Math.PI / 2; return m; };
const SIDES = [-1, 1];
const GUN = {
  // Assault rifle: worn steel receiver, reddish wooden furniture, strongly curved steel magazine
  rifle(g) {
    g.add(prof([[0.1, 0.012], [-0.165, 0.012], [-0.165, -0.03], [-0.13, -0.034], [0.085, -0.034], [0.1, -0.026]], 0.036, MAT.gunSteel, 0, 0.003));
    // rounded top cover with pressed ribs
    const cover = lathe([[0.1, 0.004], [0.094, 0.0165], [0.08, 0.0185], [-0.1, 0.0185], [-0.1, 0.001]], MAT.gunSteel, 0.013, 28); g.add(cover);
    for (const z of [0.055, 0.02, -0.075]) { const t = mesh(new THREE.TorusGeometry(0.0184, 0.0016, 6, 20, Math.PI), MAT.gunSteel, 0, 0.0135, z); g.add(t); }
    g.add(rbox(0.007, 0.008, 0.01, MAT.gunSteel, 0, 0.023, 0.099, 0.002));
    for (const s of SIDES) {
      g.add(box(0.0012, 0.013, 0.062, MAT.hole, s * 0.0179, -0.011, -0.115), box(0.0022, 0.002, 0.066, MAT.gunSteel, s * 0.018, -0.0035, -0.115), box(0.0022, 0.002, 0.066, MAT.gunSteel, s * 0.018, -0.0185, -0.115)); // pressed panel
      for (const [y, z] of [[-0.022, -0.045], [-0.022, -0.03], [-0.024, 0.012], [-0.01, 0.036], [-0.024, 0.07]]) g.add(sph(0.0036, MAT.steel, s * 0.0178, y, z, 0.55, 1, 1));
    }
    g.add(box(0.0016, 0.012, 0.072, MAT.hole, 0.0178, 0.012, -0.05));                                              // ejection opening
    const sel = box(0.003, 0.008, 0.085, MAT.blued, 0.0198, -0.004, 0.02); sel.rotation.x = 0.08; g.add(sel, cyl(0.006, 0.006, 0.004, MAT.blued, 0.02, -0.007, 0.058, 'x'));
    // rear sight block with a ramp and a notched leaf
    g.add(prof([[-0.1, 0.012], [-0.1, 0.036], [-0.108, 0.044], [-0.15, 0.044], [-0.168, 0.036], [-0.168, 0.004]], 0.032, MAT.gunSteel, 0, 0.003));
    const leaf = box(0.012, 0.003, 0.058, MAT.blued, 0, 0.052, -0.126); leaf.rotation.x = -0.12; g.add(leaf, rbox(0.02, 0.005, 0.008, MAT.blued, 0, 0.051, -0.135, 0.001));
    for (const s of SIDES) g.add(box(0.0055, 0.009, 0.003, MAT.blued, s * 0.0045, 0.0595, -0.099));
    // handguards
    g.add(prof([[-0.168, 0.008], [-0.35, 0.008], [-0.35, -0.02], [-0.33, -0.025], [-0.23, -0.029], [-0.19, -0.036], [-0.172, -0.034]], 0.043, MAT.woodRed, 0, 0.008));
    const up = lathe([[-0.17, 0.001], [-0.171, 0.0165], [-0.176, 0.0185], [-0.31, 0.0175], [-0.316, 0.0155], [-0.316, 0.001]], MAT.woodRedCyl, 0.029); g.add(up);
    for (const s of SIDES) for (let i = 0; i < 2; i++) g.add(rbox(0.003, 0.006, 0.04, MAT.hole, s * 0.0205, 0.0115, -0.225 - i * 0.065, 0.0014));
    g.add(rbox(0.045, 0.045, 0.012, MAT.gunSteel, 0, -0.008, -0.354, 0.006), cyl(0.0185, 0.0185, 0.007, MAT.gunSteel, 0, 0.029, -0.32));
    // gas system, barrel, cleaning rod
    g.add(cyl(0.0095, 0.0095, 0.06, MAT.gunSteel, 0, 0.029, -0.35));
    for (const s of SIDES) for (let i = 0; i < 4; i++) g.add(cyl(0.002, 0.002, 0.001, MAT.hole, s * 0.0093, 0.03, -0.335 - i * 0.009, 'x', 8));
    g.add(prof([[-0.37, 0.04], [-0.405, 0.04], [-0.42, 0.028], [-0.432, 0.012], [-0.432, -0.009], [-0.395, -0.009], [-0.395, 0.012], [-0.37, 0.018]], 0.022, MAT.gunSteel, 0, 0.003));
    g.add(cyl(0.0085, 0.0076, 0.42, MAT.gunSteel, 0, 0.002, -0.38), cyl(0.0022, 0.0022, 0.25, MAT.steel, 0, -0.015, -0.47));
    g.add(bore(0.0112, 0.0045, 0.03, MAT.blued, 0, 0.002, -0.604)); for (let i = 0; i < 6; i++) { const a = i * 1.047; g.add(box(0.002, 0.002, 0.024, MAT.gunSteel, Math.cos(a) * 0.0112, 0.002 + Math.sin(a) * 0.0112, -0.602)); }
    // front sight: triangular tower, post between two ears
    g.add(prof([[-0.525, -0.018], [-0.525, 0.014], [-0.548, 0.046], [-0.572, 0.046], [-0.578, 0.014], [-0.578, -0.018]], 0.018, MAT.gunSteel, 0, 0.003));
    for (const s of SIDES) { const h = prof([[-0.556, 0.022], [-0.559, 0.034], [-0.567, 0.034], [-0.57, 0.022]], 0.0012, MAT.hole, s * 0.0094, 0.0002), e = rbox(0.0026, 0.022, 0.014, MAT.gunSteel, s * 0.0088, 0.0575, -0.56, 0.001); e.rotation.z = s * 0.14; g.add(h, e); }
    g.add(cyl(0.0014, 0.0014, 0.017, MAT.blued, 0, 0.0545, -0.56, 'y', 8));
    guard(g, 0.036, -0.04, -0.034, -0.068); trigger(g, -0.034, 0.0); g.add(box(0.008, 0.02, 0.006, MAT.blued, 0, -0.045, -0.046));
    // grip and stock
    g.add(prof([[0.036, -0.034], [0.074, -0.034], [0.084, -0.066], [0.112, -0.134], [0.106, -0.146], [0.074, -0.148], [0.064, -0.13], [0.05, -0.07]], 0.031, MAT.woodRed, 0, 0.007));
    g.add(prof([[0.098, 0.006], [0.128, 0.004], [0.128, -0.032], [0.098, -0.03]], 0.031, MAT.gunSteel, 0, 0.003));
    g.add(prof([[0.128, 0.004], [0.165, -0.004], [0.185, 0.0], [0.365, -0.014], [0.372, -0.022], [0.366, -0.124], [0.35, -0.13], [0.2, -0.058], [0.128, -0.032]], 0.037, MAT.woodRed, 0, 0.008));
    g.add(rbox(0.038, 0.116, 0.006, MAT.gunSteel, 0, -0.071, 0.374, 0.002));
    g.add(rod([[-0.02, -0.012, 0.165], [-0.025, -0.012, 0.18], [-0.025, -0.036, 0.178], [-0.025, -0.036, 0.16], [-0.02, -0.012, 0.165]], 0.0018, MAT.steel, 20), rbox(0.003, 0.012, 0.018, MAT.gunSteel, -0.0195, -0.016, 0.168, 0.001));
    // magazine: a banana curve with pressed ribs
    const mag = moving(g, 'mag', 0, -0.036, -0.094, [-0.004, -0.13, -0.1]);
    const at = (a) => [-0.078 * a * a - 0.012 * a, 0.012 - 0.192 * a];
    const line = (off, a0 = 0, a1 = 1) => { const out = []; for (let i = 0; i <= 12; i++) { const a = a0 + (a1 - a0) * i / 12, [z, y] = at(a), t = Math.atan((0.156 * a + 0.012) / 0.192); out.push([z + off * Math.cos(t), y - off * Math.sin(t)]); } return out; };
    mag.add(prof([...line(0.032), ...line(-0.032).reverse()], 0.025, MAT.magSteel, 0, 0.003));
    for (const s of SIDES) for (const o of [-0.019, -0.007, 0.005, 0.017]) mag.add(prof([...line(o + 0.0028, 0.2, 0.9), ...line(o - 0.0028, 0.2, 0.9).reverse()], 0.003, MAT.magSteel, s * 0.0126, 0.001));
    { const [z, y] = at(1), b = rbox(0.029, 0.008, 0.071, MAT.gunSteel, 0, y, z, 0.002); b.rotation.x = 0.72; mag.add(b); }
    mag.add(cyl(0.0048, 0.0048, 0.045, MAT.brass, 0, 0.016, 0));
    const bolt = moving(g, 'bolt', 0, 0, 0, [0.004, 0.044, -0.07]);
    bolt.add(box(0.002, 0.01, 0.06, MAT.steel, 0.0176, 0.012, -0.05), cyl(0.0048, 0.0036, 0.028, MAT.steel, 0.031, 0.012, -0.076, 'x'), sph(0.0052, MAT.steel, 0.045, 0.012, -0.076));
    return {
      muzzle: [0, 0.002, -0.63], parts: { mag, bolt },
      hands: [arm(0.0, -0.09, 0.079, 1), hold(0, -0.036, -0.28, ...HOLD, () => arm(-0.004, -0.034, -0.28, -1, 0.55, 0.32))],
      mount: [0.2, -0.04, -0.3], grip: [[0, -0.09, 0.075], [0, -0.035, -0.28]],
    };
  },
  // Pump shotgun: olive receiver and ported barrel, black one-piece grip stock, slanted-rib fore-end
  shotgun(g) {
    g.add(prof([[0.075, 0.012], [0.05, 0.034], [-0.13, 0.034], [-0.13, -0.034], [0.05, -0.034], [0.075, -0.024]], 0.042, MAT.olive, 0, 0.005));
    g.add(rbox(0.002, 0.021, 0.074, MAT.hole, 0.0206, 0.012, -0.065, 0.0008), rbox(0.002, 0.015, 0.062, MAT.blued, 0.0212, 0.011, -0.061, 0.0008), rbox(0.026, 0.003, 0.082, MAT.hole, 0, -0.0338, -0.06, 0.001));
    for (const s of SIDES) for (const [y, z] of [[-0.022, 0.04], [-0.022, -0.012]]) screw(g, s * 0.0212, y, z);
    rail(g, 0.021, 0.038, 0.055, -0.128);
    g.add(prof([[0.066, 0.036], [0.066, 0.05], [0.046, 0.052], [0.03, 0.045], [0.03, 0.036]], 0.024, MAT.black, 0, 0.002), mesh(new THREE.TorusGeometry(0.0072, 0.002, 8, 22), MAT.blued, 0, 0.0585, 0.056));
    // barrel with rows of ports, slotted muzzle device
    g.add(cyl(0.0132, 0.0132, 0.45, MAT.olive, 0, 0.018, -0.35));
    for (let i = 0; i < 11; i++) { const z = -0.32 - i * 0.022; for (const s of SIDES) g.add(cyl(0.0042, 0.0042, 0.001, MAT.hole, s * 0.0131, 0.018, z, 'x', 14), (() => { const h = cyl(0.0036, 0.0036, 0.001, MAT.hole, s * 0.0076, 0.0288, z, 'y', 12); h.rotation.z = -s * 0.61; return h; })()); }
    g.add(bore(0.0172, 0.0095, 0.062, MAT.black, 0, 0.018, -0.604), cyl(0.0182, 0.0182, 0.008, MAT.blued, 0, 0.018, -0.577));
    for (let i = 0; i < 8; i++) { const a = i * 0.785 + 0.39, b = box(0.0012, 0.0045, 0.03, MAT.hole, Math.cos(a) * 0.0168, 0.018 + Math.sin(a) * 0.0168, -0.606); b.rotation.set(0, 0, a); b.rotateX(0.16); g.add(b); }
    g.add(prof([[-0.545, 0.03], [-0.556, 0.0585], [-0.561, 0.0585], [-0.566, 0.03]], 0.004, MAT.blued, 0, 0.0008), sph(0.0018, MAT.dot, 0, 0.0575, -0.5545));
    // magazine tube
    g.add(cyl(0.0125, 0.0125, 0.42, MAT.olive, 0, -0.014, -0.335), cyl(0.0145, 0.0138, 0.026, MAT.black, 0, -0.014, -0.553), rbox(0.026, 0.05, 0.012, MAT.black, 0, 0.003, -0.505, 0.004));
    for (let i = 0; i < 12; i++) g.add(box(0.0014, 0.0014, 0.02, MAT.blued, Math.cos(i * 0.5236) * 0.0142, -0.014 + Math.sin(i * 0.5236) * 0.0142, -0.552));
    const pump = moving(g, 'pump', 0, -0.012, -0.33);
    pump.add(prof([[0.1, 0.016], [-0.06, 0.018], [-0.1, 0.01], [-0.108, -0.014], [-0.09, -0.023], [0.06, -0.026], [0.1, -0.022]], 0.043, MAT.black, 0, 0.007));
    for (const s of SIDES) { for (let i = 0; i < 11; i++) { const r = rbox(0.003, 0.021, 0.006, MAT.black, s * 0.0217, -0.009, 0.082 - i * 0.0165, 0.001); r.rotation.x = 0.55; pump.add(r); } pump.add(rbox(0.002, 0.011, 0.12, MAT.rubber, s * 0.0214, 0.01, -0.005, 0.0008), box(0.003, 0.006, 0.13, MAT.blued, s * 0.015, 0.002, 0.15)); }
    guard(g, 0.054, -0.012, -0.034, -0.07); trigger(g, -0.034, 0.02); g.add(rbox(0.007, 0.006, 0.012, MAT.steel, 0.006, -0.037, -0.02, 0.002));
    // stock and grip in one piece
    g.add(prof([[0.07, 0.012], [0.105, 0.004], [0.15, -0.002], [0.36, 0.002], [0.366, -0.108], [0.35, -0.116], [0.215, -0.056], [0.176, -0.046], [0.162, -0.062], [0.164, -0.1], [0.178, -0.146], [0.17, -0.156], [0.124, -0.156], [0.112, -0.146], [0.104, -0.09], [0.092, -0.05], [0.07, -0.03]], 0.037, MAT.black, 0, 0.008));
    for (const s of SIDES) { const p = rbox(0.002, 0.07, 0.026, MAT.rubber, s * 0.0187, -0.1, 0.139, 0.0008); p.rotation.x = -0.14; g.add(p); for (let i = 0; i < 6; i++) { const r = box(0.036, 0.003, 0.003, MAT.rubber, 0, -0.07 - i * 0.012, 0.1 + i * 0.0025); if (s > 0) g.add(r); } }
    g.add(rbox(0.039, 0.124, 0.02, MAT.rubber, 0, -0.054, 0.376, 0.007));
    for (const s of SIDES) for (let i = 0; i < 8; i++) { const v = box(0.0012, 0.0075, 0.008, MAT.hole, s * 0.0194, -0.006 - i * 0.0132, 0.376); v.rotation.x = i % 2 ? 0.78 : -0.78; g.add(v); }
    return {
      muzzle: [0, 0.018, -0.65], parts: { pump },
      hands: [arm(0.0, -0.095, 0.132, 1), arm(-0.008, -0.034, -0.33, -1, 0.55, 0.32)],
      mount: [0.2, -0.03, -0.34], grip: [[0, -0.095, 0.13], [0, -0.02, -0.33]],
    };
  },
  // Heavy semi-automatic rifle: long square receiver, slotted shroud, twin-port brake, bipod, large scope
  sniper(g) {
    g.add(prof([[0.33, 0.034], [-0.2, 0.034], [-0.2, -0.012], [0.33, -0.012]], 0.046, MAT.gunGrey, 0, 0.006));
    g.add(box(0.0016, 0.018, 0.08, MAT.hole, 0.0228, 0.016, -0.05), box(0.0475, 0.0015, 0.5, MAT.blued, 0, -0.002, 0.07));
    // slotted shroud
    const sh = mesh(new THREE.CylinderGeometry(0.0255, 0.0265, 0.235, 8), MAT.gunGrey, 0, 0.011, -0.31); sh.rotation.set(-Math.PI / 2, Math.PI / 8, 0); g.add(sh);
    for (const [a, r] of [[0, 0.0241], [0.785, 0.0241], [2.356, 0.0241], [Math.PI, 0.0241], [-0.785, 0.0241], [-2.356, 0.0241]]) for (let i = 0; i < 6; i++) { const h = rbox(0.0016, 0.009, 0.022, MAT.hole, Math.cos(a) * r, 0.011 + Math.sin(a) * r, -0.222 - i * 0.034, 0.0007); h.rotation.z = a; g.add(h); }
    // fluted barrel and the brake
    g.add(cyl(0.0135, 0.0115, 0.36, MAT.gunSteel, 0, 0.011, -0.6)); for (let i = 0; i < 8; i++) { const a = i * 0.785; g.add(box(0.0036, 0.0036, 0.28, MAT.blued, Math.cos(a) * 0.0113, 0.011 + Math.sin(a) * 0.0113, -0.6)); }
    g.add(prof([[-0.76, 0.024], [-0.775, 0.03], [-0.85, 0.027], [-0.862, 0.018], [-0.862, 0.004], [-0.85, -0.005], [-0.775, -0.008], [-0.76, -0.002]], 0.038, MAT.gunGrey, 0, 0.004));
    for (const s of SIDES) for (const z of [-0.792, -0.829]) { const h = rbox(0.004, 0.024, 0.027, MAT.hole, s * 0.0186, 0.011, z, 0.003); h.rotation.y = s * 0.12; g.add(h); }
    g.add(cyl(0.0075, 0.0075, 0.002, MAT.hole, 0, 0.011, -0.8622), cyl(0.0155, 0.0155, 0.014, MAT.blued, 0, 0.011, -0.752));
    // lower: slanted magazine housing, trigger group, grip
    g.add(prof([[0.16, -0.01], [-0.155, -0.01], [-0.115, -0.058], [0.03, -0.062], [0.05, -0.04], [0.16, -0.034]], 0.036, MAT.gunGrey, 0, 0.004));
    for (const s of SIDES) { for (const [y, z] of [[-0.022, 0.135], [-0.022, 0.055], [-0.05, -0.1], [-0.05, 0.015]]) screw(g, s * 0.0182, y, z); }
    guard(g, 0.1, 0.034, -0.038, -0.074); trigger(g, -0.036, 0.07); g.add(cyl(0.005, 0.005, 0.005, MAT.steel, -0.019, -0.024, 0.098, 'x'), box(0.003, 0.005, 0.02, MAT.steel, -0.0215, -0.027, 0.105));
    g.add(prof([[0.1, -0.032], [0.142, -0.032], [0.15, -0.06], [0.172, -0.14], [0.164, -0.152], [0.128, -0.152], [0.122, -0.128], [0.116, -0.115], [0.115, -0.092], [0.108, -0.082], [0.106, -0.058]], 0.032, MAT.black, 0, 0.007));
    // stock: butt pad and an open lower brace
    g.add(prof([[0.325, 0.038], [0.352, 0.038], [0.36, 0.03], [0.364, -0.106], [0.35, -0.112], [0.336, -0.104], [0.326, -0.02]], 0.042, MAT.rubber, 0, 0.006));
    g.add(prof([[0.222, -0.01], [0.234, -0.01], [0.24, -0.076], [0.332, -0.092], [0.334, -0.104], [0.228, -0.086]], 0.026, MAT.gunGrey, 0, 0.003), rbox(0.044, 0.01, 0.13, MAT.rubber, 0, 0.038, 0.24, 0.004));
    // scope on a skeleton riser
    rail(g, 0.023, 0.039, 0.09, -0.12);
    g.add(rbox(0.026, 0.018, 0.17, MAT.gunGrey, 0, 0.055, -0.012, 0.003)); for (const s of SIDES) for (let i = 0; i < 3; i++) g.add(rbox(0.0014, 0.009, 0.036, MAT.hole, s * 0.0129, 0.055, -0.064 + i * 0.052, 0.0006));
    for (const z of [-0.075, 0.05]) { g.add(rbox(0.026, 0.02, 0.016, MAT.gunSteel, 0, 0.07, z, 0.003), cyl(0.0212, 0.0212, 0.015, MAT.gunSteel, 0, 0.09, z)); for (const s of SIDES) screw(g, s * 0.0212, 0.09, z, 0.0028); }
    g.add(lathe([[0.19, 0.001], [0.19, 0.022], [0.15, 0.0225], [0.115, 0.017], [-0.115, 0.017], [-0.165, 0.0275], [-0.215, 0.0285]], MAT.blued, 0.09, 28), bore(0.0285, 0.0255, 0.045, MAT.blued, 0, 0.09, -0.237));
    g.add(cyl(0.0236, 0.0236, 0.016, MAT.rubber, 0, 0.09, 0.14), cyl(0.0256, 0.0256, 0.002, MAT.lens, 0, 0.09, -0.231), cyl(0.0195, 0.0195, 0.002, MAT.lens, 0, 0.09, 0.1905));
    for (const [x, y, ax] of [[0, 0.118, 'y'], [-0.027, 0.09, 'x'], [0.027, 0.09, 'x']]) {
      g.add(cyl(0.0125, 0.0125, 0.022, MAT.gunSteel, x, y, -0.012, ax, 20));
      for (let i = 0; i < 12; i++) { const a = i * 0.5236, c = Math.cos(a) * 0.0125, d = Math.sin(a) * 0.0125; g.add(ax === 'y' ? box(0.0016, 0.014, 0.0016, MAT.blued, x + c, y + 0.003, -0.012 + d) : box(0.014, 0.0016, 0.0016, MAT.blued, x, y + c, -0.012 + d)); }
    }
    // bipod with perforated legs
    g.add(rbox(0.04, 0.022, 0.03, MAT.gunSteel, 0, -0.024, -0.39, 0.004), cyl(0.008, 0.008, 0.052, MAT.steel, 0, -0.03, -0.39, 'x'));
    for (const s of SIDES) {
      const leg = new THREE.Group(); leg.add(box(0.012, 0.15, 0.003, MAT.gunSteel, 0, -0.08, -0.005), box(0.003, 0.15, 0.012, MAT.gunSteel, s * 0.0055, -0.08, 0), cyl(0.0048, 0.0048, 0.2, MAT.blued, 0, -0.1, 0.002, 'y'), rbox(0.016, 0.006, 0.026, MAT.gunSteel, 0, -0.202, 0, 0.002));
      for (let i = 0; i < 9; i++) leg.add(cyl(0.0026, 0.0026, 0.0004, MAT.hole, s * 0.0072, -0.018 - i * 0.0155, 0, 'x', 10));
      leg.position.set(s * 0.017, -0.03, -0.39); leg.rotation.set(0.18, 0, s * 0.2); g.add(leg);
    }
    // carrying handle folded along the left side
    g.add(rod([[-0.022, 0.034, -0.17], [-0.035, 0.036, -0.17], [-0.037, 0.0, -0.168], [-0.036, -0.026, -0.165], [-0.036, -0.03, -0.15]], 0.003, MAT.blued), cyl(0.0085, 0.0085, 0.075, MAT.rubber, -0.036, -0.03, -0.115));
    const mag = moving(g, 'mag', 0, -0.082, -0.045, [-0.004, -0.13, -0.04]);
    mag.add(rbox(0.031, 0.105, 0.112, MAT.magSteel, 0, 0, 0, 0.004), rbox(0.034, 0.007, 0.117, MAT.gunSteel, 0, -0.053, 0, 0.002)); for (const s of SIDES) for (const z of [-0.03, 0.03]) mag.add(rbox(0.0024, 0.09, 0.012, MAT.magSteel, s * 0.0156, -0.004, z, 0.001));
    const bolt = moving(g, 'bolt', 0, 0, 0, [-0.05, 0.016, -0.07]);
    bolt.add(box(0.002, 0.014, 0.07, MAT.steel, 0.0226, 0.016, -0.05), box(0.002, 0.007, 0.05, MAT.steel, -0.0228, 0.018, -0.07), rbox(0.022, 0.009, 0.012, MAT.gunSteel, -0.034, 0.018, -0.08, 0.003));
    return {
      muzzle: [0, 0.011, -0.88], parts: { mag, bolt },
      hands: [arm(0.0, -0.096, 0.138, 1), arm(-0.006, -0.034, -0.27, -1, 0.55, 0.3)],
      mount: [0.2, -0.04, -0.38], grip: [[0, -0.1, 0.14], [0, -0.03, -0.24]],
    };
  },
  // Heavy pistol: polished steel, wedge-topped fixed barrel, tall slide with deep serrations, black grip
  pistol(g) {
    g.add(prof([[0.066, 0.016], [-0.118, 0.016], [-0.118, 0.006], [-0.05, -0.004], [0.05, -0.006], [0.088, 0.004], [0.09, 0.009], [0.07, 0.013]], 0.026, MAT.chrome, 0, 0.003));
    // fixed barrel: a flat-topped wedge with slanted shoulders
    const sec = (z, k = 1) => [[-0.0145 * k, 0.018, z], [0.0145 * k, 0.018, z], [0.0145 * k, 0.036, z], [0.0075 * k, 0.055, z], [-0.0075 * k, 0.055, z], [-0.0145 * k, 0.036, z]];
    const flat0 = sec(-0.03).map(([x, y, z]) => [x * 0.02, 0.036 + (y - 0.036) * 0.02, z]);
    g.add(skin([flat0, sec(-0.0301), sec(-0.15), sec(-0.158).map(([x, y, z]) => [x * 0.92, y < 0.02 ? y + 0.006 : y, z]), flat0.map(([x, y]) => [x, y, -0.158])].reverse(), MAT.chrome));
    g.add(cyl(0.0068, 0.0068, 0.002, MAT.hole, 0, 0.037, -0.1582), mesh(new THREE.TorusGeometry(0.0072, 0.0012, 8, 24), MAT.steel, 0, 0.037, -0.1585));
    for (let i = 0; i < 16; i++) g.add(box(0.011, 0.0012, 0.0028, MAT.steel, 0, 0.0555, -0.045 - i * 0.0058));                             // matted top
    g.add(prof([[-0.143, 0.054], [-0.147, 0.0645], [-0.152, 0.0645], [-0.156, 0.054]], 0.0036, MAT.blued, 0, 0.0006));
    const slide = moving(g, 'bolt', 0, 0, 0, [-0.004, 0.05, 0.03]);
    slide.add(prof([[0.066, 0.018], [0.066, 0.05], [0.056, 0.058], [-0.026, 0.058], [-0.03, 0.036], [-0.112, 0.034], [-0.112, 0.018]], 0.031, MAT.chrome, 0, 0.003));
    for (const s of SIDES) {
      for (let i = 0; i < 11; i++) { const a = box(0.0014, 0.027, 0.002, MAT.blued, s * 0.0155, 0.036, 0.05 - i * 0.0056); a.rotation.x = -0.1; slide.add(a); }
      slide.add(rbox(0.004, 0.011, 0.018, MAT.chrome, s * 0.0165, 0.046, 0.048, 0.001), cyl(0.0052, 0.0052, 0.004, MAT.steel, s * 0.0175, 0.046, 0.05, 'x')); screw(slide, s * 0.0198, 0.046, 0.05, 0.003);
    }
    slide.add(box(0.0014, 0.013, 0.03, MAT.hole, 0.0155, 0.05, -0.012), rbox(0.022, 0.006, 0.014, MAT.blued, 0, 0.0605, 0.05, 0.0015));
    for (const s of SIDES) slide.add(box(0.0062, 0.006, 0.006, MAT.blued, s * 0.0062, 0.0645, 0.05), sph(0.0013, MAT.dot, s * 0.0062, 0.0645, 0.0531));
    { const h = prof([[0.066, 0.03], [0.08, 0.048], [0.088, 0.05], [0.084, 0.04], [0.074, 0.022]], 0.008, MAT.chrome, 0, 0.0015); g.add(h); }
    // squared trigger guard
    g.add(box(0.009, 0.004, 0.056, MAT.chrome, 0, -0.03, -0.02), prof([[-0.044, 0.002], [-0.052, 0.002], [-0.051, -0.032], [-0.045, -0.032]], 0.009, MAT.chrome, 0, 0.001)); trigger(g, 0.0, -0.014);
    for (const s of SIDES) { screw(g, s * 0.0135, 0.008, -0.044, 0.0036); g.add(rbox(0.003, 0.005, 0.032, MAT.chrome, s * 0.0142, 0.009, 0.0, 0.001), sph(0.0028, MAT.steel, s * 0.014, -0.02, 0.014, 0.6, 1, 1)); }
    // grip: chrome straps, pebbled black panels
    g.add(prof([[0.004, 0.0], [0.056, 0.0], [0.062, -0.026], [0.076, -0.104], [0.072, -0.112], [0.028, -0.112], [0.024, -0.09], [0.014, -0.032]], 0.027, MAT.chrome, 0, 0.004));
    for (const s of SIDES) { g.add(prof([[0.018, -0.006], [0.056, -0.004], [0.06, -0.03], [0.073, -0.1], [0.036, -0.102], [0.024, -0.05]], 0.005, MAT.rubber, s * 0.0145, 0.0018)); for (let i = 0; i < 10; i++) for (let j = 0; j < 4; j++) g.add(box(0.001, 0.0028, 0.003, MAT.poly, s * 0.0172, -0.022 - i * 0.0076, 0.031 + j * 0.0076 + i * 0.0015)); screw(g, s * 0.0174, -0.012, 0.045, 0.0034); }
    const mag = moving(g, 'mag', 0, 0, 0, [-0.004, -0.12, 0.055]);
    const body = rbox(0.018, 0.1, 0.034, MAT.steel, 0, -0.06, 0.044, 0.003); body.rotation.x = -0.17; mag.add(body, rbox(0.03, 0.008, 0.05, MAT.chrome, 0, -0.119, 0.05, 0.002));
    return {
      muzzle: [0, 0.037, -0.172], parts: { mag, bolt: slide },
      hands: [arm(0.0, -0.055, 0.044, 1, 0.3), arm(-0.022, -0.071, 0.047, -1, 0.5, 0.2)],
      mount: [0.05, 0.0, -0.45], grip: [[0, -0.055, 0.044], [-0.01, -0.065, 0.044]],
    };
  },
  // Claw knife: blackened hooked blade with a bright ground edge, arched grip with finger grooves, ring pommel
  knife(g) {
    const body = [], edge = [], N = 18;
    for (let i = 0; i <= N; i++) {
      const a = i / N, z = -0.142 * Math.sin(a * 1.35) / Math.sin(1.35), sy = 0.02 - 0.1 * (1 - Math.cos(a * 1.35)) / (1 - Math.cos(1.35));
      const ez = z * (1 - 0.32 * a * (1 - a)), ey = -0.021 - 0.059 * Math.pow(a, 1.9), w = 0.0024 * (1 - a * 0.8), mix = (k) => [sy + (ey - sy) * k, z + (ez - z) * k];
      const [y1, z1] = mix(0.45), [y2, z2] = mix(0.88);
      body.push([[-w, sy, z], [w, sy, z], [w, y1, z1], [w * 0.42, y2, z2], [-w * 0.42, y2, z2], [-w, y1, z1]]);
      edge.push([[w * 0.42, y2, z2], [0, ey, ez], [-w * 0.42, y2, z2]]);
    }
    g.add(skin(body, MAT.blackBlade), skin(edge, MAT.blade));
    g.add(prof([[-0.012, 0.024], [0.004, 0.028], [0.012, 0.02], [0.01, -0.028], [-0.002, -0.032], [-0.008, -0.02]], 0.02, MAT.black, 0, 0.004));    // bolster
    g.add(prof([[0.004, 0.024], [0.04, 0.023], [0.08, 0.014], [0.116, -0.004], [0.13, -0.018], [0.124, -0.034], [0.112, -0.036], [0.102, -0.026], [0.092, -0.024], [0.084, -0.03], [0.078, -0.026], [0.068, -0.014], [0.056, -0.014], [0.05, -0.022], [0.044, -0.02], [0.034, -0.006], [0.02, -0.006], [0.01, -0.022], [0.004, -0.028]], 0.021, MAT.black, 0, 0.005));
    for (let i = 0; i < 9; i++) g.add(box(0.014, 0.003, 0.0018, MAT.rubber, 0, 0.0285 - i * 0.0001, 0.012 + i * 0.0036));                         // thumb ramp
    for (let i = 0; i < 5; i++) { const b = rbox(0.015, 0.004, 0.004, MAT.rubber, 0, 0.007 - i * 0.0042, 0.1 + i * 0.0066, 0.0012); b.rotation.x = 0.6; g.add(b); }
    for (const s of SIDES) {
      for (let i = 0; i < 7; i++) g.add(box(0.001, 0.0016, 0.013 - i * 0.0012, MAT.rubber, s * 0.0107, 0.016 - i * 0.0046, 0.006));
      for (let i = 0; i < 8; i++) { const b = box(0.001, 0.0095, 0.0016, MAT.rubber, s * 0.0108, 0.0105 - i * 0.0019, 0.036 + i * 0.0068); b.rotation.x = i % 2 ? 0.6 : -0.6; g.add(b); }
    }
    const ring = mesh(new THREE.TorusGeometry(0.0165, 0.0036, 10, 32), MAT.blackBlade, 0, -0.044, 0.139); ring.rotation.y = Math.PI / 2; ring.scale.z = 0.7; g.add(ring);
    g.add(prof([[0.15, -0.03], [0.161, -0.034], [0.166, -0.056], [0.154, -0.056]], 0.004, MAT.blackBlade, 0, 0.001));
    return { muzzle: [0, 0, -0.3], parts: {}, hands: [arm(0, -0.002, 0.062, 1, 0.2, 0.1)], mount: [0.23, -0.195, -0.42], grip: [[0, -0.005, 0.06]] };
  },
  // Fragmentation grenade: deeply segmented olive body, yellow neck band, hinged lever, large pull ring
  grenade(g) {
    const geo = new THREE.SphereGeometry(1, 64, 40), p = geo.attributes.position;
    const cut = (v, n) => { const f = Math.abs(((v * n) % 1 + 1) % 1 - 0.5) * 2; return Math.min(1, (1 - f) / 0.3); };           // 0 in a groove, 1 on a block
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = Math.atan2(z, x) / (Math.PI * 2), h = (y + 1) / 2;
      const inBody = y > -0.86 && y < 0.8 ? 1 : 0, k = 1 - 0.1 * inBody * (1 - Math.min(cut(u, 8), cut(h, 6))) - (y < -0.86 ? 0.02 : 0);
      const egg = 1 + 0.06 * y - 0.05 * y * y;
      p.setXYZ(i, x * 0.037 * k * egg, Math.max(-0.043, y * 0.047), z * 0.037 * k * egg);
    }
    geo.computeVertexNormals(); g.add(mesh(geo, MAT.nadeGreen));
    g.add(cyl(0.0185, 0.0165, 0.012, MAT.yellow, 0, 0.045, 0, 'y', 24), cyl(0.0155, 0.0145, 0.012, MAT.nadeGreen, 0, 0.0555, 0, 'y', 20));
    g.add(prof([[0.017, 0.06], [0.017, 0.078], [0.008, 0.083], [-0.016, 0.083], [-0.018, 0.06]], 0.021, MAT.nadeGreen, 0, 0.002), cyl(0.003, 0.003, 0.026, MAT.steel, 0, 0.079, 0.014, 'x', 10));
    g.add(prof([[0.004, 0.0855], [-0.018, 0.0855], [-0.027, 0.07], [-0.04, 0.034], [-0.046, 0.002], [-0.046, -0.03], [-0.043, -0.031], [-0.0425, 0.002], [-0.0365, 0.034], [-0.0235, 0.068], [-0.0165, 0.082], [0.004, 0.082]], 0.013, MAT.nadeGreen, 0, 0.0008));
    const ring = mesh(new THREE.TorusGeometry(0.0165, 0.0017, 8, 32), MAT.steel, -0.017, 0.053, -0.006); ring.rotation.y = Math.PI / 2 - 0.35; g.add(ring, cyl(0.0015, 0.0015, 0.03, MAT.steel, 0, 0.069, -0.008, 'x', 8));
    return { muzzle: [0, 0, -0.1], parts: {}, hands: [arm(0.005, -0.045, 0.04, 1, 0.3, 0.35)], mount: [0.25, 0, -0.25], grip: [[0, -0.05, 0.03]] };
  },
  // Shoulder launcher: slim dark tube, wooden heat guard, flared breech, wooden grips; the warhead hides while reloading
  rpg(g) {
    g.add(cyl(0.0235, 0.0235, 0.56, MAT.gunGrey, 0, 0, -0.14), bore(0.0262, 0.019, 0.05, MAT.gunGrey, 0, 0, -0.41));
    for (const z of [-0.33, -0.25, -0.06, 0.03]) g.add(cyl(0.0252, 0.0252, 0.008, MAT.gunSteel, 0, 0, z));
    g.add(lathe([[0.105, 0.0245], [0.1, 0.0285], [0.0, 0.0285], [-0.02, 0.0245]], MAT.gunGrey));
    // wooden sleeve with steel straps, breech bell
    g.add(lathe([[0.46, 0.022], [0.459, 0.0305], [0.36, 0.031], [0.3, 0.0325], [0.24, 0.036], [0.12, 0.036], [0.112, 0.034], [0.111, 0.022]], MAT.woodTubeCyl, 0, 32));
    for (const [z, r] of [[0.125, 0.0372], [0.345, 0.0325], [0.448, 0.0318]]) g.add(cyl(r, r, 0.009, MAT.gunSteel, 0, 0, z, 'z', 28), rbox(0.009, 0.012, 0.01, MAT.gunSteel, 0, -r - 0.003, z, 0.002));
    g.add(lathe([[0.605, 0.044], [0.61, 0.05], [0.604, 0.0525], [0.596, 0.05], [0.565, 0.037], [0.52, 0.0275], [0.455, 0.0255]].slice(1), MAT.gunGrey, 0, 32), lathe([[0.6, 0.0485], [0.54, 0.02], [0.53, 0.001]].reverse(), MAT.hole, 0, 24));
    // trigger unit and two wooden grips
    g.add(prof([[0.03, -0.022], [-0.06, -0.022], [-0.06, -0.034], [-0.035, -0.04], [-0.03, -0.068], [0.018, -0.068], [0.03, -0.04]], 0.026, MAT.gunGrey, 0, 0.003));
    guard(g, -0.03, -0.085, -0.034, -0.064); g.add(rod([[0, -0.026, -0.085], [0, -0.034, -0.086]], 0.0034, MAT.park, 4)); trigger(g, -0.036, -0.044); g.add(rbox(0.007, 0.014, 0.012, MAT.steel, 0, -0.052, 0.034, 0.002));
    for (const s of SIDES) for (const [y, z] of [[-0.032, -0.03], [-0.032, 0.015], [-0.06, -0.02], [-0.06, 0.008]]) screw(g, s * 0.0132, y, z, 0.003);
    const gripOf = (z, lean) => { const q = new THREE.Group(); q.add(prof([[-0.016, 0], [0.018, 0], [0.022, -0.078], [0.016, -0.086], [-0.014, -0.086], [-0.018, -0.078]], 0.028, MAT.woodTube, 0, 0.005)); for (const s of SIDES) { for (let i = 0; i < 6; i++) q.add(box(0.001, 0.056, 0.0014, MAT.hole, s * 0.0142, -0.043, -0.01 + i * 0.0045)); screw(q, s * 0.0148, -0.043, 0.002, 0.004); } q.rotation.x = lean; q.position.set(0, -0.066, z); g.add(q); };
    gripOf(-0.006, -0.1); gripOf(0.17, 0);
    g.add(prof([[0.215, -0.034], [0.13, -0.034], [0.13, -0.046], [0.146, -0.052], [0.15, -0.068], [0.19, -0.068], [0.194, -0.052], [0.215, -0.046]], 0.026, MAT.gunGrey, 0, 0.003));
    // iron sights and the scope bracket
    g.add(rbox(0.016, 0.022, 0.05, MAT.gunGrey, 0, 0.032, -0.31, 0.003), box(0.0022, 0.022, 0.003, MAT.blued, 0, 0.053, -0.32)); for (const s of SIDES) g.add(box(0.002, 0.02, 0.008, MAT.gunGrey, s * 0.007, 0.052, -0.32));
    g.add(rbox(0.018, 0.018, 0.055, MAT.gunGrey, 0, 0.035, 0.05, 0.003)); for (const s of SIDES) g.add(box(0.0055, 0.018, 0.004, MAT.blued, s * 0.0046, 0.053, 0.04), rbox(0.002, 0.012, 0.04, MAT.hole, s * 0.0085, 0.036, 0.05, 0.0008));
    g.add(rbox(0.012, 0.03, 0.07, MAT.gunSteel, -0.03, 0.006, -0.06, 0.003));
    const left = arm(-0.006, -0.05, -0.2, -1, 0.5, 0.3); reach(left, 1.9); // reaches far forward to load
    const warhead = moving(g, 'warhead', 0, 0, -0.435);
    warhead.add(...rocketBody(1).children);
    return {
      muzzle: [0, 0, -0.8], parts: { warhead },
      hands: [arm(0.0, -0.108, 0.0, 1, 0.3, 0.2), left],
      mount: [0.17, 0.12, -0.12], grip: [[0, -0.108, 0.0], [0, -0.04, -0.2]],
    };
  },
};

// The other kinds, each with a shape of its own so that they are told apart in the hand and on the floor.
// Smoke: a tall green can with a white band and vents on its shoulder. Flash: a slim steel cage, holes
// down its sides, around a dark core, with blue bands.
const NADE_BODY = {
  smoke(g) {
    const top = (y, r, m) => g.add(cyl(r, r, 0.004, m, 0, y, 0, 'y', 28));
    g.add(cyl(0.031, 0.031, 0.108, MAT.olive, 0, -0.002, 0, 'y', 32), cyl(0.0314, 0.0314, 0.022, MAT.nadeWhite, 0, 0.012, 0, 'y', 32));
    top(-0.056, 0.0325, MAT.olive); top(0.052, 0.0325, MAT.olive); top(-0.012, 0.0318, MAT.nadeWhite);
    g.add(cyl(0.017, 0.029, 0.009, MAT.olive, 0, 0.0585, 0, 'y', 28));
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.5, h = cyl(0.0032, 0.0032, 0.003, MAT.hole, Math.cos(a) * 0.024, 0.0592, Math.sin(a) * 0.024, 'y', 10); g.add(h); }
    fuse(g, 0.0095, 0.033, MAT.olive);
  },
  flash(g) {
    g.add(cyl(0.0195, 0.0195, 0.1, MAT.black, 0, -0.002, 0, 'y', 20));
    for (const y of [-0.052, 0.048]) g.add(cyl(0.029, 0.029, 0.013, MAT.gunSteel, 0, y, 0, 'y', 6));
    for (const y of [-0.026, 0.022]) g.add(cyl(0.0268, 0.0268, 0.007, MAT.nadeBlue, 0, y, 0, 'y', 28));
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, b = rbox(0.0085, 0.09, 0.0035, MAT.steel, Math.cos(a) * 0.0245, -0.002, Math.sin(a) * 0.0245, 0.001); b.rotation.y = Math.PI / 2 - a; g.add(b); }
    g.add(cyl(0.0145, 0.02, 0.009, MAT.gunSteel, 0, 0.0585, 0, 'y', 20));
    fuse(g, 0.0095, 0.03, MAT.gunSteel);
  },
};
// The fuse head, the lever down the side at distance r, and the pull ring
function fuse(g, up, r, mat) {
  const y = 0.053 + up;
  g.add(cyl(0.0115, 0.0125, 0.02, MAT.gunSteel, 0, y + 0.01, 0, 'y', 18), rbox(0.02, 0.01, 0.026, mat, 0, y + 0.02, 0.002, 0.002));
  g.add(prof([[0.012, y + 0.028], [-0.016, y + 0.028], [-r - 0.004, y + 0.008], [-r - 0.007, 0.02], [-r - 0.007, -0.036], [-r - 0.004, -0.036], [-r - 0.004, 0.02], [-r - 0.001, y + 0.006], [-0.014, y + 0.0245], [0.012, y + 0.0245]], 0.013, mat, 0, 0.0008));
  const ring = mesh(new THREE.TorusGeometry(0.0155, 0.0016, 8, 28), MAT.steel, -0.019, y - 0.001, -0.004); ring.rotation.y = Math.PI / 2 - 0.35;
  g.add(ring, cyl(0.0014, 0.0014, 0.032, MAT.steel, -0.002, y + 0.014, -0.006, 'x', 8));
}

// Rocket: olive double-cone warhead with moulded ribs and a stepped nose. Points to -z from z = 0.
function rocketBody(scale = 1) {
  const r = new THREE.Group();
  r.add(lathe([[0.03, 0.001], [0.03, 0.0185], [-0.01, 0.0185], [-0.045, 0.0205], [-0.09, 0.031], [-0.13, 0.0415], [-0.165, 0.0445], [-0.185, 0.0445], [-0.187, 0.0428], [-0.2, 0.0428], [-0.25, 0.034], [-0.31, 0.0205], [-0.322, 0.0165], [-0.324, 0.0135], [-0.35, 0.0125], [-0.352, 0.0105], [-0.372, 0.0098], [-0.374, 0.001]], MAT.warhead, 0, 32));
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.5, h = new THREE.Group(), f = rbox(0.0024, 0.013, 0.036, MAT.warhead, 0, 0.0225, -0.014, 0.001), b = rbox(0.0032, 0.0024, 0.1, MAT.warhead, 0, 0.0322, -0.255, 0.001); b.rotation.x = -0.212; h.add(f, b); h.rotation.z = a; r.add(h); }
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
export function nadeMesh(kind = 'he') {
  const g = new THREE.Group();
  (NADE_BODY[kind] || GUN.grenade)(g);
  g.scale.setScalar(1.3);
  return g;
}

// Modelled guns (made by tools/blender/build_rifle.py and build_gun.py): textured meshes `body`,
// one per moving part (`mag`, `bolt`, `pump`) and `far`, a light copy for other players.
// A gun whose file does not load keeps its built-in shape.
const GLB = {};
// metal: full metal turns a dark finish into chrome.  tint: darkens a finish that came out too pale.  relief: generated relief is too strong up close.
// env: how much of the sky the finish mirrors.  matte, steel: see matte() below.
// info: muzzle, hands and grips where they differ from the built-in shape.  view: the same for VM_POSE.
// fit(g, parts): built-in pieces the model needs around its moving parts.
const MODELLED = {
  rifle: {
    metal: 0.5, relief: 0.6, tint: 0.85, env: 0.5, matte: 0.62, steel: 0.72,
    fit(g) { g.add(cyl(0.0012, 0.0009, 0.014, MAT.blued, 0, 0.058, -0.592, 'y', 8)); }, // front sight post, tip at y = 0.065
  },
  pistol: {
    metal: 0.5, relief: 0.6, tint: 0.85, env: 0.5, matte: 0.62, steel: 0.68, view: { ads: [0, -0.0655, -0.34] },
    info: { muzzle: [0, 0.05, -0.175], hands: () => [arm(0.0, -0.046, 0.04, 1, 0.3), arm(-0.022, -0.062, 0.043, -1, 0.5, 0.2)], grip: [[0, -0.046, 0.04], [-0.01, -0.056, 0.04]] },
    fit(g, parts) { // the magazine body inside the grip, seen when it drops out
      const body = rbox(0.016, 0.085, 0.03, MAT.steel, 0, -0.042, 0.036, 0.003); body.rotation.x = -0.33; parts.mag.add(body);
    },
  },
  shotgun: {
    metal: 0.3, relief: 0.6, tint: 0.55, env: 0.6, matte: 0.6, steel: 0.65, view: { ads: [0, -0.052, -0.3] },
    info: { muzzle: [0, 0.025, -0.63], hands: () => [arm(0.0, -0.1, 0.137, 1), hold(0, -0.046, -0.32, ...HOLD, () => arm(-0.008, -0.044, -0.32, -1, 0.55, 0.32))], grip: [[0, -0.1, 0.135], [0, -0.03, -0.32]] },
    fit(g) { g.add(cyl(0.0125, 0.0125, 0.25, MAT.gunSteel, 0, -0.02, -0.31)); }, // magazine tube, seen when the pump is back
  },
  sniper: {
    metal: 0.35, relief: 0.6, tint: 0.7, env: 0.6, matte: 0.55, steel: 0.3, drop: ['bolt'],
    info: { muzzle: [0, -0.002, -0.87], hands: () => [arm(0.0, -0.145, 0.138, 1), hold(0, -0.064, -0.3, ...HOLD, () => arm(-0.006, -0.062, -0.3, -1, 0.55, 0.3))], grip: [[0, -0.14, 0.135], [0, -0.05, -0.3]] },
    fit(g, parts) { parts.mag.userData.grab = [-0.004, -0.19, -0.06]; },
  },
};
// No part of the finish may be smoother than `least`, and its metal parts are darkened by `steel` (0 to 1): the
// generated pictures paint gun metal pale and mirror-smooth, so in the sun it flared white like chrome. Wood and
// plastic keep their colour. The look of the map (look.js) is applied as for any material.
function matte(m, least, steel = 0) {
  m.onBeforeCompile = function (sh, r) {
    THREE.Material.prototype.onBeforeCompile.call(this, sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor = max(roughnessFactor, ${least.toFixed(2)});`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n diffuseColor.rgb *= 1.0 - ${steel.toFixed(2)} * smoothstep(0.05, 0.3, metalnessFactor);`);
  };
  const key = m.customProgramCacheKey;
  m.customProgramCacheKey = function () { return `${key.call(this)}:matte${least}:${steel}`; };
}
export async function loadGunModels({ low = false } = {}) {
  lowFiles = low;
  let loader;
  try {
    // imported here, not at the top: if the loader is missing, the game still starts
    loader = await (await import('./assets.js')).glbLoader();
  } catch (e) { console.warn('gun models', e); return; }
  try {
    const { scene } = await loader.loadAsync(`/models/hands${low ? '-low' : ''}.glb`);
    const part = (n) => { const o = scene.getObjectByName(n); if (!o?.isMesh) throw new Error(`hands.glb: no mesh ${n}`); return o; };
    // the pictures are grey on purpose: glove and sleeve take the character's colours (applyHands)
    const pair = (name, native) => {
      const h = part(`${name}Hand`), s = part(`${name}Sleeve`);
      const glove = std({ color: MAT.glove.color.getHex(), map: h.material.map, normalMap: h.material.normalMap, roughness: 0.74 });
      const cloth = std({ color: MAT.sleeve.color.getHex(), map: s.material.map, normalMap: s.material.normalMap, roughness: 0.95 });
      HAND_MATS.gloves.push(glove); HAND_MATS.sleeves.push(cloth);
      const own = { hand: h.geometry, sleeve: s.geometry }, other = { hand: mirrored(h.geometry), sleeve: mirrored(s.geometry) };
      s.geometry.computeBoundingBox();
      return { glove, cloth, cuff: s.geometry.boundingBox.min.z + 0.012, R: native > 0 ? own : other, L: native > 0 ? other : own };
    };
    HAND = { grip: pair('grip', 1), hold: pair('hold', -1) };
  } catch (e) { console.warn('hand model', e); }
  await Promise.all(Object.entries(MODELLED).map(async ([w, M]) => {
    try {
      const { scene } = await loader.loadAsync(`/models/${w}${low ? '-low' : ''}.glb`);
      const parts = {};
      scene.traverse((o) => { if (o.isMesh) parts[o.name] = o; });
      if (!parts.body || !parts.far) throw new Error(`${w}.glb: no mesh body or far`);
      const m = parts.body.material; // shared by all parts
      m.normalScale.setScalar(M.relief); m.metalness = M.metal;
      if (M.tint) m.color.setScalar(M.tint);
      if (M.env) m.envMapIntensity = M.env;
      if (M.matte) matte(m, M.matte, M.steel);
      GLB[w] = parts;
    } catch (e) { console.warn('gun model', w, e); }
  }));
}
// Swaps the built-in shape for the modelled one; hands and grips stay.
// A moving part the model has no mesh for keeps its built-in shape, unless the model drops it.
function useModel(w, g, info) {
  const M = GLB[w];
  if (!M) return info;
  const D = MODELLED[w], moving = Object.entries(info.parts);
  for (const c of [...g.children]) if (!moving.some(([, p]) => p === c)) g.remove(c);
  g.add(M.body.clone());
  for (const [name, part] of moving) {
    if (!M[name]) { if (D.drop?.includes(name)) part.clear(); continue; }
    part.clear();
    const piece = M[name].clone();
    piece.position.sub(part.position); // authored in gun space, the part moves around its own origin
    part.add(piece);
  }
  D.fit?.(g, info.parts);
  if (D.view) Object.assign(VM_POSE[w], D.view);
  const I = D.info || {};
  return { ...info, ...I, hands: I.hands ? I.hands() : info.hands };
}

export function buildViewmodel(w) {
  const g = new THREE.Group();
  let info;
  if (w === 'grenade') { // one hand, a body for every kind: viewanim.js shows the chosen one
    const he = new THREE.Group(), smoke = new THREE.Group(), flash = new THREE.Group();
    info = GUN.grenade(he); NADE_BODY.smoke(smoke); NADE_BODY.flash(flash);
    g.add(he, smoke, flash);
    info.parts = { he, smoke, flash };
  } else info = useModel(w, g, GUN[w](g));
  for (const h of info.hands) g.add(h);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(...info.muzzle);
  g.add(muzzle);
  // moving pieces stay separate, everything else becomes one mesh per material
  const parts = { ...info.parts, armR: info.hands[0], armL: info.hands[1] };
  if (w === 'knife') { parts.fore = info.hands[0].userData.fore; info.hands[0].remove(parts.fore); g.add(parts.fore); parts.armR.rotation.set(0, 0, 0); }
  if (w === 'pistol') { // the forearm turns at the wrist while the weapon is looked over (viewanim.js)
    const a = parts.armR, f = parts.fore = a.userData.fore;
    a.updateMatrix(); f.updateMatrix(); f.applyMatrix4(a.matrix); g.add(f);
  }
  const list = Object.values(parts).filter(Boolean);
  for (const p of list) { p.userData.base = p.position.clone(); p.userData.baseQ = p.quaternion.clone(); }
  bakeNode(g, [muzzle, ...list]);
  for (const p of list) bakeNode(p);
  for (const c of g.children) if (c.isMesh && !list.includes(c)) c.name = 'stock'; // what a finish repaints or replaces (dressGun)
  g.userData = { muzzle, parts };
  g.traverse((o) => { o.castShadow = false; o.frustumCulled = false; });
  return g;
}
// Where the camera sits relative to each gun: hip fire and aiming down the sights
export const VM_POSE = {
  rifle: { hip: [0.19, -0.19, -0.42], ads: [0, -0.065, -0.3] },
  shotgun: { hip: [0.19, -0.2, -0.4], ads: [0, -0.0585, -0.3] },
  sniper: { hip: [0.19, -0.2, -0.45], ads: [0, -0.09, -0.3] },
  pistol: { hip: [0.17, -0.17, -0.38], ads: [0, -0.066, -0.34] },
  knife: { hip: [0.24, -0.25, -0.44], ads: [0.24, -0.25, -0.44] },
  rpg: { hip: [0.2, -0.12, -0.3], ads: [0, -0.063, -0.16] },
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
  let baked;
  if (GLB[w]) { // textured, so it cannot share the people's atlas: one extra draw call
    baked = new THREE.Group();
    const far = GLB[w].far.clone(); far.castShadow = far.receiveShadow = true;
    baked.add(far);
  } else baked = bake(g);
  for (const c of baked.children) c.name = 'stock';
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

// ---------------- weapon finishes (weapon-skins.js) ----------------
// A finish of a modelled gun is the same model with other pictures; a knife finish is another
// model in the place of the built-in knife. Files are fetched the first time somebody in the
// match carries the finish; until then (or if a file is missing) the weapon keeps its standard look.
// metal, relief, tint: as in MODELLED.
const FINISH_LOOK = {
  'rifle-barys': { metal: 0.45 }, 'rifle-orda': { metal: 0.7 }, 'rifle-buran': { metal: 0.45 },
  'sniper-berkut': { metal: 0.7, tint: 1 }, 'sniper-altyn': { metal: 0.8, tint: 1 }, 'sniper-tengri': { metal: 0.6, tint: 1 },
  'knife-pyshaq': { metal: 0.7 }, 'knife-tyrnaq': { metal: 0.4, tint: 1.25 }, 'knife-qanjar': { metal: 0.75 }, 'knife-taktik': { metal: 0.5, tint: 1.2 },
};
let lowFiles = false;
const finishes = {}; // 'rifle-barys' -> a promise of { mat } (a repaint) or { body, far } (a knife), or of null
export function needFinish(w, id) {
  const key = `${w}-${id}`;
  if (!weaponSkin(w, id)) return Promise.resolve(null);
  return finishes[key] ||= (async () => {
    const { asset, glbLoader } = await import('./assets.js');
    const file = `/models/skins/${key}`, low = lowFiles ? '-low' : '', L = FINISH_LOOK[key] || {};
    if (w === 'knife') {
      const { scene } = await (await glbLoader()).loadAsync(`${file}${low}.glb`);
      const body = scene.getObjectByName('body'), far = scene.getObjectByName('far');
      if (!body?.isMesh || !far?.isMesh) throw new Error(`${key}.glb: no mesh body or far`);
      const m = body.material; far.material = m;
      m.normalScale.setScalar(L.relief ?? 0.7); m.metalness = L.metal ?? 0.6;
      if (L.tint) m.color.setScalar(L.tint);
      return { body, far };
    }
    const base = GLB[w]?.body.material;
    if (!base) return null; // the gun kept its built-in shape: nothing to repaint
    const pic = (name, colour) => new THREE.TextureLoader().loadAsync(asset(`${file}${name}${low}.webp`)).then((t) => {
      t.flipY = false; t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = base.map.wrapS; t.wrapT = base.map.wrapT; t.anisotropy = base.map.anisotropy;
      return t;
    });
    const [map, orm] = await Promise.all([pic('', true), pic('-orm', false)]);
    const mat = base.clone();
    mat.map = map; mat.roughnessMap = mat.metalnessMap = orm;
    mat.metalness = L.metal ?? base.metalness; mat.color.setScalar(L.tint ?? 1);
    mat.userData.finish = w;
    return { mat };
  })().catch((e) => { console.warn('weapon finish', key, e); return null; });
}
// Puts finish `id` ('' = standard) on a weapon: a viewmodel (buildViewmodel) or another player's gun (remoteGun)
export function dressGun(holder, w, id, far = false) {
  id = weaponSkin(w, id) ? id : '';
  if (holder.userData.finish === id) return;
  holder.userData.finish = id;
  const put = (F) => {
    if (holder.userData.finish !== id) return; // another one was picked while this one loaded
    if (w === 'knife') {
      const old = holder.getObjectByName('finish');
      if (old) holder.remove(old);
      for (const c of holder.children) if (c.name === 'stock') c.visible = !F;
      if (!F) return;
      const m = (far ? F.far : F.body).clone();
      m.name = 'finish'; m.castShadow = far; m.receiveShadow = far; m.frustumCulled = far;
      holder.add(m);
      return;
    }
    const base = GLB[w]?.body.material;
    if (!base) return;
    holder.traverse((o) => { if (o.isMesh && (o.material === base || o.material.userData.finish === w)) o.material = F ? F.mat : base; });
  };
  if (id) needFinish(w, id).then(put); else put(null);
}

// ---------------- street props ----------------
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
