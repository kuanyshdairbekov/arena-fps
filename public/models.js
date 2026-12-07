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
// Multi-colour woodland/arid camouflage, drawn as overlapping organic blobs
function camoDraw(g, s) {
  g.fillStyle = '#8b8063'; g.fillRect(0, 0, s, s);
  const layers = [['#a99c78', 26, 22], ['#646a46', 22, 26], ['#6f5b40', 18, 20], ['#3f3e2e', 30, 7]];
  for (const [col, n, r] of layers) {
    g.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const x = rnd() * s, y = rnd() * s;
      g.beginPath();
      const k = 7, rr = r * (0.6 + rnd());
      for (let j = 0; j <= k; j++) {
        const a = (j / k) * Math.PI * 2, q = rr * (0.55 + rnd() * 0.6);
        const px = x + Math.cos(a) * q * 1.4, py = y + Math.sin(a) * q;
        j ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.closePath(); g.fill();
      // wrap around the edges so the texture tiles
      if (x < r * 2 || y < r * 2) { g.save(); g.translate(x < r * 2 ? s : 0, y < r * 2 ? s : 0); g.fill(); g.restore(); }
    }
  }
  // fabric weave
  for (let i = 0; i < s; i += 2) { g.fillStyle = `rgba(0,0,0,${0.04 + rnd() * 0.04})`; g.fillRect(0, i, s, 1); g.fillRect(i, 0, 1, s); }
}
const T = {
  wood: tex(256, woodDraw, [5, 5]),
  woodCyl: (() => { const t = tex(256, woodDraw, [1, 1]); t.rotation = Math.PI / 2; return t; })(),
  metalN: tex(128, noiseDraw('#808080', 2500, 0.25, 1.2), [2, 2], false),
  polyN: tex(128, noiseDraw('#808080', 5000, 0.5, 1.5), [3, 3], false),
  camo: tex(256, camoDraw, [2.5, 2.5]),
  fabricN: tex(128, (g, s) => { g.fillStyle = '#808080'; g.fillRect(0, 0, s, s); for (let i = 0; i < s; i += 3) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, i, s, 1); g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(i, 0, 1, s); } }, [6, 6], false),
};

// ---------------- materials ----------------
const std = (o) => new THREE.MeshStandardMaterial(o);
export const MAT = {
  park: std({ color: 0x2b2d30, roughness: 0.48, metalness: 0.75, bumpMap: T.metalN, bumpScale: 0.4 }),     // parkerized steel
  blued: std({ color: 0x18191c, roughness: 0.3, metalness: 0.85 }),
  steel: std({ color: 0xb9bec6, roughness: 0.28, metalness: 0.95 }),
  brass: std({ color: 0xc9a24a, roughness: 0.3, metalness: 0.95 }),
  wood: std({ color: 0x9a6c52, map: T.wood, bumpMap: T.wood, bumpScale: 0.2, roughness: 0.5, metalness: 0 }),
  woodCyl: std({ color: 0x9a6c52, map: T.woodCyl, roughness: 0.5 }),
  bakelite: std({ color: 0x4a2618, roughness: 0.4, metalness: 0.05, bumpMap: T.polyN, bumpScale: 0.2 }),
  poly: std({ color: 0x1c1d20, roughness: 0.72, metalness: 0.05, bumpMap: T.polyN, bumpScale: 0.35 }),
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
  sleeve: std({ color: 0xffffff, map: T.camo, bumpMap: T.fabricN, bumpScale: 0.25, roughness: 0.95 }),
  // soldier gear
  pants: std({ color: 0xffffff, map: T.camo, bumpMap: T.fabricN, bumpScale: 0.25, roughness: 0.95 }),
  shirt: std({ color: 0xe8e8e8, map: T.camo, bumpMap: T.fabricN, bumpScale: 0.25, roughness: 0.95 }),
  shirtDark: std({ color: 0x3d4235, roughness: 0.9, bumpMap: T.fabricN, bumpScale: 0.25 }),
  gear: std({ color: 0x7a6a4c, roughness: 0.9, bumpMap: T.fabricN, bumpScale: 0.45 }),          // coyote nylon
  gearDark: std({ color: 0x5c5038, roughness: 0.9, bumpMap: T.fabricN, bumpScale: 0.45 }),
  gearOd: std({ color: 0x4a5038, roughness: 0.9, bumpMap: T.fabricN, bumpScale: 0.45 }),
  helmet: std({ color: 0x6e6550, roughness: 0.75, bumpMap: T.polyN, bumpScale: 0.5 }),
  boot: std({ color: 0x5e4c36, roughness: 0.8, bumpMap: T.polyN, bumpScale: 0.3 }),
  sole: std({ color: 0x1b1b1b, roughness: 0.9 }),
  balaclava: std({ color: 0x2c2d2b, roughness: 1, bumpMap: T.fabricN, bumpScale: 0.3 }),
  skin: std({ color: 0xd9a888, roughness: 0.6 }),
  lips: std({ color: 0xa8565a, roughness: 0.5 }),
  eye: std({ color: 0x1a1410, roughness: 0.2 }),
  headset: std({ color: 0x1f2120, roughness: 0.6, metalness: 0.2 }),
};

// ---------------- geometry helpers ----------------
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
export const box = (w, h, d, mat, x = 0, y = 0, z = 0, rx = 0) => {
  const m = mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z); m.rotation.x = rx; return m;
};
const rbox = (w, h, d, mat, x = 0, y = 0, z = 0, r = Math.min(w, h, d) * 0.22, seg = 2) =>
  mesh(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, Math.min(w, h, d) / 2 - 0.0001)), mat, x, y, z);
// cylinder along an axis ('z' default, along the barrel)
function cyl(r1, r2, len, mat, x = 0, y = 0, z = 0, axis = 'z', seg = 16) {
  const m = mesh(new THREE.CylinderGeometry(r2, r1, len, seg), mat, x, y, z);
  if (axis === 'z') m.rotation.x = -Math.PI / 2; // r1 at +z end, r2 at -z end
  else if (axis === 'x') m.rotation.z = -Math.PI / 2;
  return m;
}
const sph = (r, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
  const m = mesh(new THREE.SphereGeometry(r, 16, 12), mat, x, y, z); m.scale.set(sx, sy, sz); return m;
};
const caps = (r, len, mat, x = 0, y = 0, z = 0) => mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat, x, y, z);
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
// Gloved hand wrapped around a grip; the sleeve runs back out of view.
function arm(x, y, z, side = 1, yaw = 0.35, pitch = 0.25) {
  const a = new THREE.Group();
  a.add(rbox(0.07, 0.085, 0.1, MAT.glove, 0, 0, 0, 0.022));
  // fingers wrapped round the front of the grip
  for (let i = 0; i < 4; i++) {
    const f = caps(0.0115, 0.045, MAT.glove, side * 0.004, 0.03 - i * 0.021, -0.052);
    f.rotation.z = Math.PI / 2;
    a.add(f);
  }
  // knuckle armour and thumb
  a.add(rbox(0.06, 0.07, 0.02, MAT.gloveDark, side * 0.03, 0.002, -0.01, 0.008));
  const th = caps(0.012, 0.045, MAT.glove, -side * 0.038, 0.035, -0.035);
  th.rotation.x = Math.PI / 2; th.rotation.z = side * 0.3;
  a.add(th);
  a.add(cyl(0.043, 0.04, 0.06, MAT.gloveDark, 0, -0.005, 0.075));          // glove cuff
  a.add(cyl(0.058, 0.048, 0.55, MAT.sleeve, 0, -0.012, 0.37));              // sleeve
  a.add(cyl(0.056, 0.056, 0.04, MAT.sleeve, 0, -0.01, 0.12));               // rolled cuff
  a.position.set(x, y, z);
  a.rotation.set(pitch, side * yaw, 0, 'YXZ');
  a.userData.isArm = true;
  return a;
}
// Hands follow the chosen skin
export function applyHandSkin(skin) {
  const f = skin === 'f';
  MAT.glove.color.setHex(f ? 0x262626 : 0x6b5a42);
  MAT.sleeve.color.setHex(f ? 0x8c9478 : 0xffffff);
}

// ---------------- weapons ----------------
// Each builder adds parts to g (gun-local: forward is -z, origin at the receiver)
// and returns { muzzle:[x,y,z], hands: arms in first person, mount: offset for third person }.
const GUN = {
  // AKM: wooden stock, handguards and grip, parkerized receiver, curved magazine
  rifle(g) {
    g.add(rbox(0.046, 0.06, 0.28, MAT.park, 0, 0, -0.05, 0.006));                // receiver
    const dc = cyl(0.023, 0.023, 0.27, MAT.park, 0, 0.032, -0.055); dc.scale.y = 1; g.add(dc); // dust cover
    g.add(box(0.012, 0.01, 0.02, MAT.park, 0, 0.05, 0.08));                       // cover catch
    for (let i = 0; i < 3; i++) g.add(box(0.047, 0.004, 0.004, MAT.blued, 0, 0.044, -0.03 - i * 0.05)); // stamped ribs
    g.add(cyl(0.004, 0.004, 0.05, MAT.blued, 0.026, -0.015, -0.12, 'x'));          // rivets
    g.add(cyl(0.004, 0.004, 0.05, MAT.blued, 0.026, -0.015, 0.03, 'x'));
    // selector lever and charging handle (right side)
    g.add(box(0.004, 0.02, 0.1, MAT.park, 0.026, 0.008, -0.01));
    g.add(cyl(0.006, 0.006, 0.035, MAT.steel, 0.038, 0.025, -0.14, 'x'));
    // rear sight block and tangent leaf
    g.add(rbox(0.04, 0.032, 0.06, MAT.park, 0, 0.042, -0.22, 0.006));
    g.add(box(0.028, 0.006, 0.07, MAT.blued, 0, 0.061, -0.225));
    g.add(box(0.008, 0.006, 0.006, MAT.blued, 0.01, 0.066, -0.258), box(0.008, 0.006, 0.006, MAT.blued, -0.01, 0.066, -0.258));
    // wooden handguards
    const up = cyl(0.018, 0.018, 0.2, MAT.woodCyl, 0, 0.044, -0.35); up.scale.z = 1.25; g.add(up);
    g.add(prof([[-0.25, 0.022], [-0.45, 0.022], [-0.455, 0.0], [-0.448, -0.03], [-0.29, -0.036], [-0.255, -0.03]], 0.058, MAT.wood));
    g.add(rbox(0.062, 0.064, 0.012, MAT.park, 0, 0.005, -0.252, 0.004));          // retainer bands
    g.add(rbox(0.06, 0.03, 0.01, MAT.park, 0, 0.0, -0.455, 0.004));
    // gas block, barrel, cleaning rod, front sight, slant brake
    g.add(rbox(0.03, 0.055, 0.035, MAT.park, 0, 0.024, -0.47, 0.006));
    g.add(cyl(0.0105, 0.0105, 0.17, MAT.blued, 0, 0.01, -0.535));
    g.add(cyl(0.003, 0.003, 0.18, MAT.steel, 0, -0.01, -0.54));
    g.add(rbox(0.024, 0.042, 0.03, MAT.park, 0, 0.028, -0.6, 0.005));
    g.add(box(0.004, 0.028, 0.016, MAT.park, 0.01, 0.058, -0.6), box(0.004, 0.028, 0.016, MAT.park, -0.01, 0.058, -0.6));
    g.add(box(0.003, 0.022, 0.004, MAT.blued, 0, 0.057, -0.6));
    const brake = cyl(0.0125, 0.0125, 0.045, MAT.park, 0, 0.01, -0.64); g.add(brake);
    g.add(box(0.026, 0.008, 0.03, MAT.park, 0, 0.022, -0.648, 0.35));
    // trigger guard and trigger
    g.add(box(0.008, 0.005, 0.075, MAT.park, 0, -0.066, -0.005), box(0.008, 0.036, 0.005, MAT.park, 0, -0.048, -0.043));
    const tr = box(0.006, 0.026, 0.006, MAT.blued, 0, -0.045, -0.012); tr.rotation.x = -0.25; g.add(tr);
    // curved magazine
    const mag = new THREE.Group(); mag.position.set(0, -0.03, -0.085);
    let parent = mag;
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.Group();
      seg.rotation.x = i === 0 ? 0.04 : 0.11;
      if (i) seg.position.y = -0.044;
      seg.add(rbox(0.03, 0.047, 0.068, MAT.park, 0, -0.022, 0, 0.004));
      seg.add(box(0.033, 0.005, 0.045, MAT.park, 0, -0.022, 0.004));               // pressed ribs
      parent.add(seg);
      parent = seg;
    }
    parent.add(rbox(0.035, 0.01, 0.074, MAT.park, 0, -0.048, 0, 0.003));          // floorplate
    g.add(mag);
    // pistol grip and stock with buttplate and sling swivel
    g.add(prof([[0.03, -0.028], [0.075, -0.028], [0.112, -0.142], [0.106, -0.15], [0.074, -0.15], [0.042, -0.058]], 0.032, MAT.bakelite));
    g.add(prof([[0.088, 0.03], [0.12, 0.028], [0.335, 0.0], [0.345, -0.004], [0.348, -0.12], [0.32, -0.126], [0.2, -0.086], [0.13, -0.054], [0.088, -0.03]], 0.042, MAT.wood));
    g.add(rbox(0.046, 0.124, 0.012, MAT.park, 0, -0.063, 0.352, 0.004));
    const sw = mesh(new THREE.TorusGeometry(0.012, 0.0025, 6, 14), MAT.steel, 0, -0.112, 0.27); sw.rotation.y = Math.PI / 2; g.add(sw);
    return {
      muzzle: [0, 0.01, -0.665],
      hands: [arm(0.006, -0.088, 0.078, 1), arm(-0.01, -0.03, -0.37, -1, 0.55, 0.32)],
      mount: [0.2, -0.04, -0.3], grip: [[0, -0.09, 0.075], [0, -0.03, -0.37]],
    };
  },
  // Pump-action shotgun: polymer furniture, ribbed pump, side-saddle shells
  shotgun(g) {
    g.add(rbox(0.05, 0.07, 0.2, MAT.park, 0, 0, -0.02, 0.008));
    g.add(box(0.002, 0.025, 0.07, MAT.blued, 0.026, 0.012, -0.05));                // ejection port
    g.add(cyl(0.012, 0.012, 0.52, MAT.blued, 0, 0.022, -0.38));                    // barrel
    g.add(box(0.008, 0.005, 0.5, MAT.park, 0, 0.036, -0.38));                      // vent rib
    g.add(sph(0.004, MAT.brass, 0, 0.042, -0.625));                                // bead
    g.add(cyl(0.011, 0.011, 0.42, MAT.park, 0, -0.012, -0.33));                    // magazine tube
    g.add(cyl(0.013, 0.013, 0.025, MAT.park, 0, -0.012, -0.55));
    const pump = new THREE.Group(); pump.position.set(0, -0.008, -0.33);
    pump.add(cyl(0.024, 0.024, 0.17, MAT.poly, 0, 0, 0));
    for (let i = 0; i < 6; i++) pump.add(cyl(0.026, 0.026, 0.01, MAT.poly, 0, 0, -0.06 + i * 0.024));
    g.add(pump);
    // trigger guard
    g.add(box(0.008, 0.005, 0.07, MAT.park, 0, -0.07, 0.03), box(0.008, 0.035, 0.005, MAT.park, 0, -0.052, -0.004));
    // pistol-grip stock with recoil pad
    g.add(prof([[0.075, 0.033], [0.36, 0.004], [0.37, -0.125], [0.33, -0.13], [0.185, -0.08], [0.155, -0.155], [0.115, -0.158], [0.088, -0.035]], 0.046, MAT.poly));
    g.add(rbox(0.05, 0.135, 0.025, MAT.rubber, 0, -0.06, 0.38, 0.008));
    // side saddle with shells (left side)
    g.add(rbox(0.006, 0.05, 0.075, MAT.poly, -0.028, 0.0, 0.0, 0.002));
    for (let i = 0; i < 4; i++) {
      g.add(cyl(0.0095, 0.0095, 0.05, MAT.shell, -0.038, 0.008, -0.028 + i * 0.019, 'y'));
      g.add(cyl(0.01, 0.01, 0.012, MAT.brass, -0.038, -0.022, -0.028 + i * 0.019, 'y'));
    }
    return {
      muzzle: [0, 0.022, -0.645], pump,
      hands: [arm(0.006, -0.09, 0.12, 1), arm(-0.012, -0.03, -0.33, -1, 0.55, 0.32)],
      mount: [0.2, -0.03, -0.34], grip: [[0, -0.09, 0.12], [0, -0.01, -0.33]],
    };
  },
  // Bolt-action sniper rifle: OD green chassis, heavy barrel, big scope, bipod
  sniper(g) {
    g.add(cyl(0.021, 0.021, 0.24, MAT.park, 0, 0.012, -0.02));                     // receiver
    g.add(cyl(0.014, 0.012, 0.5, MAT.blued, 0, 0.012, -0.38));                     // barrel
    g.add(rbox(0.032, 0.032, 0.07, MAT.park, 0, 0.012, -0.66, 0.006));             // brake
    for (let i = 0; i < 3; i++) g.add(box(0.034, 0.024, 0.006, MAT.blued, 0, 0.012, -0.645 - i * 0.017));
    g.add(prof([[-0.34, 0.0], [0.12, 0.0], [0.16, 0.035], [0.38, 0.035], [0.405, 0.03], [0.41, -0.135], [0.38, -0.14], [0.24, -0.095],
      [0.165, -0.095], [0.16, -0.15], [0.115, -0.155], [0.085, -0.05], [0.03, -0.05], [-0.34, -0.04]], 0.052, MAT.odGreen));
    g.add(rbox(0.054, 0.14, 0.022, MAT.rubber, 0, -0.053, 0.42, 0.006));
    g.add(rbox(0.036, 0.05, 0.085, MAT.park, 0, -0.07, -0.03, 0.005));              // magazine
    g.add(box(0.008, 0.005, 0.06, MAT.park, 0, -0.075, 0.06));                      // trigger guard
    // bolt handle
    g.add(cyl(0.005, 0.005, 0.05, MAT.steel, 0.04, 0.012, 0.07, 'x'), sph(0.011, MAT.park, 0.066, 0.008, 0.07));
    // scope: rings, tube, turrets, objective bell, lenses
    for (const z of [-0.1, 0.05]) g.add(rbox(0.03, 0.05, 0.02, MAT.park, 0, 0.05, z, 0.005));
    g.add(cyl(0.017, 0.017, 0.28, MAT.blued, 0, 0.078, -0.03));
    g.add(cyl(0.017, 0.028, 0.06, MAT.blued, 0, 0.078, -0.2), cyl(0.028, 0.028, 0.05, MAT.blued, 0, 0.078, -0.255));
    g.add(cyl(0.022, 0.017, 0.05, MAT.blued, 0, 0.078, 0.135), cyl(0.022, 0.022, 0.04, MAT.rubber, 0, 0.078, 0.175));
    g.add(cyl(0.012, 0.012, 0.025, MAT.park, 0, 0.1, -0.03, 'y'), cyl(0.012, 0.012, 0.025, MAT.park, 0.022, 0.078, -0.03, 'x'));
    g.add(cyl(0.026, 0.026, 0.002, MAT.lens, 0, 0.078, -0.281), cyl(0.02, 0.02, 0.002, MAT.lens, 0, 0.078, 0.196));
    // folded bipod
    for (const s of [-1, 1]) g.add(cyl(0.005, 0.005, 0.2, MAT.park, s * 0.014, -0.05, -0.2));
    g.add(rbox(0.04, 0.02, 0.03, MAT.park, 0, -0.045, -0.31, 0.004));
    return {
      muzzle: [0, 0.012, -0.7],
      hands: [arm(0.006, -0.09, 0.14, 1), arm(-0.01, -0.06, -0.24, -1, 0.55, 0.3)],
      mount: [0.2, -0.04, -0.38], grip: [[0, -0.1, 0.14], [0, -0.05, -0.24]],
    };
  },
  // Polymer-framed service pistol
  pistol(g) {
    g.add(rbox(0.03, 0.032, 0.19, MAT.park, 0, 0.038, -0.045, 0.006));             // slide
    for (let i = 0; i < 6; i++) g.add(box(0.032, 0.022, 0.003, MAT.blued, 0, 0.038, 0.02 + i * 0.006));
    g.add(box(0.002, 0.012, 0.035, MAT.blued, 0.016, 0.042, -0.03));                // ejection port
    g.add(rbox(0.028, 0.022, 0.17, MAT.poly, 0, 0.012, -0.035, 0.005));             // frame
    g.add(cyl(0.006, 0.006, 0.006, MAT.blued, 0, 0.042, -0.141));                   // muzzle
    g.add(prof([[0.008, 0.004], [0.052, 0.004], [0.074, -0.102], [0.068, -0.11], [0.036, -0.11], [0.008, -0.015]], 0.03, MAT.poly));
    g.add(box(0.006, 0.005, 0.045, MAT.poly, 0, -0.026, -0.012), box(0.006, 0.03, 0.005, MAT.poly, 0, -0.012, -0.036));
    g.add(box(0.005, 0.02, 0.005, MAT.blued, 0, -0.012, -0.012));
    // sights
    g.add(box(0.007, 0.008, 0.008, MAT.blued, 0.008, 0.058, 0.035), box(0.007, 0.008, 0.008, MAT.blued, -0.008, 0.058, 0.035));
    g.add(box(0.004, 0.008, 0.006, MAT.blued, 0, 0.058, -0.125));
    return {
      muzzle: [0, 0.04, -0.15],
      hands: [arm(0.004, -0.052, 0.04, 1, 0.3), arm(-0.03, -0.068, 0.05, -1, 0.5, 0.2)],
      mount: [0.05, 0.0, -0.45], grip: [[0, -0.05, 0.04], [-0.01, -0.06, 0.04]],
    };
  },
  // Combat knife: clip-point blade, steel guard, stacked leather handle
  knife(g) {
    g.add(prof([[0, 0.012], [-0.12, 0.012], [-0.15, 0.004], [-0.185, 0.0], [-0.16, -0.012], [-0.12, -0.02], [0, -0.02]], 0.005, MAT.steel, 0, 0.0015));
    g.add(box(0.006, 0.004, 0.1, MAT.park, 0, 0.012, -0.05));                       // spine
    g.add(rbox(0.012, 0.062, 0.012, MAT.park, 0, -0.004, 0.006, 0.003));            // guard
    g.add(cyl(0.016, 0.014, 0.11, MAT.leather, 0, -0.004, 0.066));
    for (let i = 0; i < 5; i++) g.add(cyl(0.0165, 0.0165, 0.003, MAT.rubber, 0, -0.004, 0.025 + i * 0.02));
    g.add(rbox(0.026, 0.034, 0.018, MAT.park, 0, -0.004, 0.126, 0.006));            // pommel
    return { muzzle: [0, 0, -0.3], hands: [arm(0, -0.005, 0.06, 1, 0.2, 0.1)], mount: [0.25, -0.05, -0.25], grip: [[0, -0.005, 0.06]] };
  },
  // Frag grenade with spoon and pin
  grenade(g) {
    g.add(sph(0.042, MAT.odGreen, 0, 0, 0, 1, 1.08, 1));
    g.add(cyl(0.014, 0.014, 0.025, MAT.park, 0, 0.048, 0, 'y'));
    const spoon = box(0.014, 0.07, 0.004, MAT.park, 0, 0.025, -0.04); spoon.rotation.x = 0.12; g.add(spoon);
    const ring = mesh(new THREE.TorusGeometry(0.013, 0.0022, 6, 16), MAT.steel, 0.024, 0.052, 0); ring.rotation.y = Math.PI / 2; g.add(ring);
    return { muzzle: [0, 0, -0.1], hands: [arm(0.005, -0.06, 0.04, 1, 0.3, 0.35)], mount: [0.25, 0, -0.25], grip: [[0, -0.05, 0.03]] };
  },
  // RPG-7 style launcher on the right shoulder; the warhead hides while reloading
  rpg(g) {
    g.add(cyl(0.03, 0.03, 0.95, MAT.odGreen, 0, 0, 0.05));                         // tube
    g.add(cyl(0.041, 0.041, 0.28, MAT.woodCyl, 0, 0, -0.05));                      // wooden heat guard
    for (const z of [-0.19, 0.09]) g.add(cyl(0.043, 0.043, 0.014, MAT.park, 0, 0, z));
    g.add(cyl(0.036, 0.036, 0.03, MAT.park, 0, 0, -0.425));                        // muzzle ring
    g.add(cyl(0.056, 0.03, 0.12, MAT.odGreen, 0, 0, 0.58));                        // venturi flare
    // grips and trigger guard
    const fg = rbox(0.03, 0.1, 0.035, MAT.wood, 0, -0.075, -0.13, 0.008); fg.rotation.x = -0.15; g.add(fg);
    const tg = rbox(0.03, 0.11, 0.038, MAT.wood, 0, -0.08, 0.1, 0.008); tg.rotation.x = -0.3; g.add(tg);
    g.add(box(0.008, 0.005, 0.07, MAT.park, 0, -0.07, 0.04), rbox(0.02, 0.03, 0.12, MAT.park, 0, -0.035, 0.04, 0.004));
    // iron sights on top, optic on the left
    g.add(box(0.012, 0.03, 0.01, MAT.park, 0, 0.044, 0.05), box(0.004, 0.034, 0.006, MAT.park, 0, 0.048, -0.32));
    g.add(rbox(0.035, 0.05, 0.11, MAT.odGreen, -0.06, 0.025, 0.02, 0.008));
    g.add(cyl(0.014, 0.014, 0.05, MAT.rubber, -0.06, 0.03, 0.095), cyl(0.018, 0.018, 0.03, MAT.odGreen, -0.06, 0.03, -0.05));
    g.add(cyl(0.016, 0.016, 0.002, MAT.lens, -0.06, 0.03, -0.066));
    g.add(box(0.03, 0.015, 0.05, MAT.park, -0.04, 0.02, 0.02));
    g.add(box(0.06, 0.004, 0.25, MAT.park, 0, -0.03, 0.0));                        // sling bar
    const warhead = rocketBody(1);
    warhead.position.z = -0.44;
    g.add(warhead);
    return {
      muzzle: [0, 0, -0.75], warhead,
      hands: [arm(0.004, -0.11, 0.1, 1, 0.3, 0.25), arm(-0.006, -0.105, -0.13, -1, 0.5, 0.3)],
      mount: [0.17, 0.12, -0.12], grip: [[0, -0.11, 0.1], [0, -0.105, -0.13]],
    };
  },
};

// PG-7 style rocket: olive warhead with an ogive nose, motor and folding fins.
// Built pointing to -z, starting at z = 0.
function rocketBody(scale = 1) {
  const r = new THREE.Group();
  r.add(cyl(0.022, 0.022, 0.08, MAT.warhead, 0, 0, -0.04));
  r.add(cyl(0.022, 0.044, 0.04, MAT.warhead, 0, 0, -0.1));
  r.add(cyl(0.044, 0.044, 0.1, MAT.warhead, 0, 0, -0.17));
  r.add(cyl(0.0445, 0.0445, 0.012, MAT.tan, 0, 0, -0.15));
  r.add(cyl(0.044, 0.012, 0.13, MAT.warhead, 0, 0, -0.285));
  r.add(cyl(0.008, 0.006, 0.04, MAT.park, 0, 0, -0.37));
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
  g.userData.muzzle = muzzle;
  if (info.warhead) g.userData.warhead = info.warhead;
  if (info.pump) g.userData.pump = info.pump;
  bakeNode(g, [muzzle, info.warhead, info.pump].filter(Boolean));
  g.traverse((o) => { o.castShadow = false; });
  if (w === 'knife') g.rotation.set(0.2, 0.3, -0.5);
  if (w === 'rpg') g.rotation.z = 0.02;
  return g;
}
// Where the camera sits relative to each gun: hip fire and aiming down the sights
export const VM_POSE = {
  rifle: { hip: [0.19, -0.19, -0.42], ads: [0, -0.071, -0.3] },
  shotgun: { hip: [0.19, -0.2, -0.4], ads: [0, -0.046, -0.3] },
  sniper: { hip: [0.19, -0.2, -0.45], ads: [0, -0.078, -0.25] },
  pistol: { hip: [0.17, -0.17, -0.38], ads: [0, -0.062, -0.32] },
  knife: { hip: [0.25, -0.25, -0.42], ads: [0.25, -0.25, -0.42] },
  rpg: { hip: [0.2, -0.12, -0.3], ads: [0, -0.068, -0.4] },
  grenade: { hip: [0.22, -0.22, -0.4], ads: [0.22, -0.22, -0.4] },
};

// Merge a group's meshes into one mesh per material (few draw calls per remote player)
// Merge all static meshes under `node` into one mesh per material (far fewer draw calls).
// Subtrees in `keep` stay as they are (animated parts); invisible colliders are just removed.
// The removed meshes keep their matrixWorld, so they still work for raycasting.
// Soldiers use one shared material: a texture atlas (left half camouflage, right half plain
// white) tinted by vertex colours, so each body part is a single draw call.
const atlasTex = tex(512, (g) => {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  camoDraw(c.getContext('2d'), 256);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) g.drawImage(c, i * 128, j * 128, 128, 128);
  g.fillStyle = '#ffffff'; g.fillRect(256, 0, 256, 512);
});
atlasTex.wrapS = atlasTex.wrapT = THREE.ClampToEdgeWrapping;
const SOLDIER = std({ map: atlasTex, vertexColors: true, roughness: 0.82, metalness: 0.05 });
function atlasify(geo, mat) {
  const n = geo.attributes.position.count, uv = geo.attributes.uv;
  const camo = mat.map === T.camo;
  for (let i = 0; i < n; i++) uv.setXY(i, camo ? Math.min(1, Math.max(0, uv.getX(i))) * 0.49 : 0.75, camo ? uv.getY(i) : 0.5);
  const col = new Float32Array(n * 3), c = mat.color;
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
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
          let geo = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
          for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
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
const remoteInfo = {};
// Third-person gun (no arms), placed in the remote player's aim frame
export function remoteGun(w) {
  const g = new THREE.Group();
  const info = GUN[w](g);
  const baked = bake(g);
  baked.position.set(...info.mount);
  remoteInfo[w] = info;
  return baked;
}
// Hand targets in the aim frame for a weapon (right, left)
export function remoteGrips(w) {
  const info = remoteInfo[w] || (remoteGun(w), remoteInfo[w]);
  return info.grip.map((p) => p.map((v, i) => v + info.mount[i]));
}

// ---------------- soldiers ----------------
const HAIR = [0x2b1d14, 0x4a3020, 0x6b4a2b, 0x9c7446, 0x1a1514, 0x7a3b1d];
const accentCache = new Map();
function accentMat(col) {
  const k = col.getHex();
  if (!accentCache.has(k)) accentCache.set(k, std({ color: col, emissive: col, emissiveIntensity: 0.35, roughness: 0.6 }));
  return accentCache.get(k);
}
// Builds legs and torso into rig. Returns { legs, torso, arms } for animation.
export function buildSoldier(rig, col, skin, id = 0) {
  const f = skin === 'f';
  const accent = accentMat(col);
  const k = f ? 1.04 : 1.2; // build: stocky soldiers
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * 0.11 * k, 0.9, 0);
    hip.add(caps(0.085 * k, 0.28, MAT.pants, 0, -0.22, 0));
    hip.add(rbox(0.04, 0.11, 0.12 * k, MAT.pants, s * 0.085 * k, -0.25, 0.01, 0.015));   // cargo pocket
    if (s > 0) hip.add(rbox(0.05, 0.16, 0.07, MAT.gearDark, 0.09 * k, -0.14, 0.03, 0.012)); // thigh holster
    const knee = new THREE.Group(); knee.position.y = -0.45;
    knee.add(rbox(0.12 * k, 0.12, 0.06, MAT.poly, 0, -0.02, -0.065, 0.02));             // knee pad
    knee.add(caps(0.068 * k, 0.24, MAT.pants, 0, -0.18, 0));
    knee.add(rbox(0.12 * k, 0.13, 0.26 * k, MAT.boot, 0, -0.385, -0.04, 0.035));         // boot
    knee.add(rbox(0.125 * k, 0.03, 0.27 * k, MAT.sole, 0, -0.445, -0.04, 0.01));
    hip.add(knee);
    rig.add(hip);
    legs.push({ hip, knee });
  }
  const torso = new THREE.Group(); torso.position.y = 0.9;
  rig.add(torso);
  torso.add(rbox(0.34 * k, 0.16, 0.21, MAT.pants, 0, 0.02, 0, 0.05));                    // hips
  torso.add(rbox(0.37 * k, 0.06, 0.235, MAT.gear, 0, 0.09, 0, 0.02));                    // battle belt
  torso.add(rbox(0.1, 0.09, 0.05, MAT.gearDark, 0.13 * k, 0.07, 0.11, 0.012));           // dump pouch
  torso.add(rbox(0.36 * k, 0.48, 0.22 * k, f ? MAT.shirtDark : MAT.shirt, 0, 0.37, 0, 0.07)); // upper body
  // plate carrier: front/back plates, cummerbund, straps, pouches
  torso.add(rbox(0.31 * k, 0.32, 0.05, MAT.gear, 0, 0.42, -0.125 * k, 0.02));
  torso.add(rbox(0.31 * k, 0.34, 0.05, MAT.gear, 0, 0.42, 0.125 * k, 0.02));
  torso.add(rbox(0.38 * k, 0.12, 0.27 * k, MAT.gear, 0, 0.3, 0, 0.03));
  for (const s of [-1, 1]) torso.add(rbox(0.07, 0.03, 0.27 * k, MAT.gear, s * 0.1 * k, 0.6, 0, 0.01));
  const pouches = f ? [-0.06, 0.06] : [-0.085, 0, 0.085];
  for (const x of pouches) {
    torso.add(rbox(0.07, 0.11, 0.045, MAT.gearDark, x * k, 0.34, -0.165 * k, 0.012));
    torso.add(box(0.032, 0.02, 0.025, MAT.park, x * k, 0.405, -0.165 * k));
  }
  torso.add(rbox(0.12, 0.05, 0.03, MAT.gearDark, 0, 0.5, -0.16 * k, 0.01));              // admin pouch
  torso.add(box(0.06, 0.04, 0.008, accent, 0.09 * k, 0.53, -0.155 * k));                 // team patch
  torso.add(rbox(0.07, 0.16, 0.05, MAT.gearOd, 0.12 * k, 0.45, 0.16 * k, 0.012));         // radio
  torso.add(cyl(0.004, 0.004, 0.25, MAT.headset, 0.13 * k, 0.62, 0.16 * k, 'y'));        // antenna
  torso.add(rbox(0.22 * k, 0.28, 0.07, MAT.gearDark, -0.03, 0.4, 0.17 * k, 0.025));        // hydration pack
  torso.add(cyl(0.05 * k, 0.055 * k, 0.1, f ? MAT.skin : MAT.balaclava, 0, 0.64, 0, 'y')); // neck

  const head = new THREE.Group(); head.position.y = 0.77;
  torso.add(head);
  if (!f) {
    head.add(sph(0.104, MAT.balaclava, 0, 0, 0, 0.95, 1.1, 1.05));
    head.add(rbox(0.03, 0.04, 0.03, MAT.balaclava, 0, -0.02, -0.105, 0.01));
    head.add(rbox(0.175, 0.045, 0.045, MAT.lens, 0, 0.022, -0.09, 0.015));               // ballistic glasses
    head.add(box(0.2, 0.012, 0.012, MAT.headset, 0, 0.022, -0.02));
    const helm = mesh(new THREE.SphereGeometry(0.125, 20, 12, 0, Math.PI * 2, 0, 1.45), MAT.helmet, 0, 0.035, 0.005);
    helm.scale.set(1, 0.95, 1.08);
    head.add(helm);
    head.add(rbox(0.05, 0.04, 0.025, MAT.park, 0, 0.11, -0.118, 0.006));                 // NVG shroud
    for (const s of [-1, 1]) head.add(rbox(0.012, 0.03, 0.12, MAT.poly, s * 0.125, 0.04, 0, 0.004)); // rails
    const patch = box(0.06, 0.04, 0.01, accent, 0, 0.11, 0.118); patch.rotation.x = 0.7; head.add(patch);
    head.add(cyl(0.008, 0.008, 0.06, MAT.helmet, 0, 0.0, 0.12));                         // strap
  } else {
    const hair = std({ color: HAIR[id % HAIR.length], roughness: 0.55 });
    head.add(sph(0.095, MAT.skin, 0, 0, 0, 0.9, 1.08, 1.0));                              // face
    head.add(rbox(0.022, 0.034, 0.03, MAT.skin, 0, -0.012, -0.093, 0.008));               // nose
    head.add(box(0.034, 0.008, 0.01, MAT.lips, 0, -0.05, -0.088));
    for (const s of [-1, 1]) {
      head.add(sph(0.009, MAT.eye, s * 0.034, 0.012, -0.084));
      const brow = box(0.032, 0.006, 0.01, hair, s * 0.035, 0.036, -0.087); brow.rotation.z = -s * 0.1; head.add(brow);
    }
    head.add(rbox(0.16, 0.034, 0.03, MAT.lens, 0, 0.014, -0.09, 0.012));                 // shooting glasses
    const hcap = mesh(new THREE.SphereGeometry(0.101, 18, 12, 0, Math.PI * 2, 0, 1.75), hair, 0, 0.008, 0.012);
    hcap.scale.set(0.95, 1.06, 1.04);
    head.add(hcap);
    // baseball cap with team patch
    const bcap = mesh(new THREE.SphereGeometry(0.106, 18, 10, 0, Math.PI * 2, 0, 1.2), MAT.gearOd, 0, 0.02, 0.005);
    bcap.scale.set(0.95, 0.95, 1.02);
    head.add(bcap);
    const brim = rbox(0.14, 0.008, 0.08, MAT.gearOd, 0, 0.045, -0.12, 0.003); brim.rotation.x = 0.15; head.add(brim);
    head.add(box(0.04, 0.03, 0.006, accent, 0, 0.085, -0.09));
    // ponytail out of the back of the cap
    const tail = [[0, 0.03, 0.1], [0, -0.04, 0.13], [0, -0.12, 0.14], [0, -0.2, 0.13]];
    tail.forEach((p, i) => head.add(sph(0.034 - i * 0.006, hair, p[0], p[1], p[2], 1, 1.6, 1)));
    head.add(cyl(0.02, 0.02, 0.015, MAT.headset, 0, 0.0, 0.112, 'y'));
  }
  for (const s of [-1, 1]) head.add(cyl(0.042, 0.042, 0.04, MAT.headset, s * 0.105, -0.01, 0.0, 'x')); // ear cups
  // merge each body part's pieces (legs swing at hip and knee, so those stay separate)
  for (const { hip, knee } of legs) { bakeNode(hip, [knee], { atlas: true }); bakeNode(knee, [], { atlas: true }); }
  bakeNode(torso, [], { atlas: true });
  return { legs, torso, accent, thin: k };
}

// Remote arms: shoulder -> elbow -> gloved hand, re-posed for each weapon
const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 10);
const unitSph = new THREE.SphereGeometry(1, 10, 8);
export function makeArms(aim, accent, thin, skin) {
  const sleeve = skin === 'f' ? MAT.shirtDark : MAT.shirt;
  const glove = skin === 'f' ? MAT.gloveDark : MAT.gear;
  const mk = (side) => {
    const a = {
      side,
      up: mesh(unitCyl, sleeve), fo: mesh(unitCyl, sleeve), band: mesh(unitCyl, accent),
      el: mesh(unitSph, sleeve), sh: mesh(unitSph, sleeve), hand: rbox(0.075 * thin, 0.085 * thin, 0.1, glove, 0, 0, 0, 0.02),
      r: 0.052 * thin,
    };
    src.add(a.up, a.fo, a.band, a.el, a.sh, a.hand);
    return a;
  };
  // posed pieces live in a hidden group; poseArms merges them into one atlas mesh
  const src = new THREE.Group(); src.visible = false;
  const out = new THREE.Mesh(new THREE.BufferGeometry(), SOLDIER);
  out.castShadow = true;
  aim.add(src, out);
  const arms = [mk(1), mk(-1)];
  arms.src = src; arms.out = out;
  return arms;
}
const Y = new THREE.Vector3(0, 1, 0), tA = new THREE.Vector3(), tB = new THREE.Vector3(), tE = new THREE.Vector3();
function seg(m, a, b, r) {
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.scale.set(r, Math.max(0.01, a.distanceTo(b)), r);
  m.quaternion.setFromUnitVectors(Y, tE.copy(b).sub(a).normalize());
}
export function poseArms(arms, w, thin = 1) {
  const grips = remoteGrips(w);
  for (const a of arms) {
    const target = grips[a.side > 0 ? 0 : 1] || grips[0];
    const S = tA.set(a.side * 0.2 * thin, 0.06, 0.03);
    const H = tB.fromArray(target);
    if (a.side < 0 && grips.length < 2) H.set(-0.2 * thin, -0.4, 0.05); // free hand hangs down
    const len = S.distanceTo(H), L = 0.29;
    const d = Math.sqrt(Math.max(0, L * L - (len / 2) * (len / 2)));
    const E = S.clone().lerp(H, 0.5).add(new THREE.Vector3(a.side * 0.5, -0.85, 0.15).normalize().multiplyScalar(d));
    a.sh.position.copy(S); a.sh.scale.setScalar(a.r * 1.15);
    a.el.position.copy(E); a.el.scale.setScalar(a.r * 0.95);
    seg(a.up, S, E, a.r);
    seg(a.fo, E, H, a.r * 0.85);
    seg(a.band, S.clone().lerp(E, 0.25), S.clone().lerp(E, 0.45), a.r * 1.08);
    a.hand.position.copy(H);
    a.hand.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), tE.copy(H).sub(E).normalize());
  }
  if (arms.out) {
    const geos = [];
    for (const m of arms.src.children) {
      m.updateMatrix();
      const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
      geo.clearGroups();
      geo.applyMatrix4(m.matrix);
      atlasify(geo, m.material);
      geos.push(geo);
    }
    arms.out.geometry.dispose();
    arms.out.geometry = mergeGeometries(geos, false);
  }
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
