// What the firing range shows that is not a plain box: boards with writing (lanes, distances),
// the flag on the parade ground, the squares that start a timed test, and the steppe beyond
// the fence. Nothing here is solid: what stops players and bullets is in map-range.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { steppe } from './baikonur-look.js';

// A board with one line of text, as a texture
function board(text, w, h, { bg = '#2f3a2c', fg = '#f1ead2', edge = '#d9c88a' } = {}) {
  const k = 160, c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = edge; g.lineWidth = 6; g.strokeRect(7, 7, c.width - 14, c.height - 14);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = c.height * 0.56;
  g.font = `700 ${size}px "Arial Narrow", Arial, sans-serif`;
  const wide = g.measureText(text).width;
  if (wide > c.width - 40) { size *= (c.width - 40) / wide; g.font = `700 ${size}px "Arial Narrow", Arial, sans-serif`; }
  g.fillText(text, c.width / 2, c.height / 2 + size * 0.04);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function signs(scene, MAP) {
  const backMat = new THREE.MeshStandardMaterial({ color: 0x2c3b2a, roughness: 0.85 });
  const posts = [];
  for (const s of MAP.signs) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshStandardMaterial({ map: board(s.text, s.w, s.h), roughness: 0.8 }));
    face.position.set(s.x, s.y + s.h / 2, s.z);
    face.rotation.y = s.turn * Math.PI / 2;
    face.receiveShadow = true;
    scene.add(face);
    // the back is bare painted tin: mirrored letters would show through a two-sided board
    const back = new THREE.Mesh(face.geometry, backMat);
    back.position.copy(face.position); back.rotation.y = face.rotation.y + Math.PI;
    scene.add(back);
    if (s.hang) continue; // nailed to a beam or a wall that is already there
    const along = s.turn % 2 ? [0, 1] : [1, 0];
    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.07, s.y + s.h, 0.07);
      g.translate(s.x + along[0] * side * (s.w / 2 - 0.05), (s.y + s.h) / 2, s.z + along[1] * side * (s.w / 2 - 0.05) - 0.045);
      posts.push(g);
    }
  }
  if (posts.length) { const m = new THREE.Mesh(mergeGeometries(posts), new THREE.MeshStandardMaterial({ color: 0x4a4f48, roughness: 0.7, metalness: 0.4 })); m.castShadow = true; scene.add(m); }
}

// The flag: sky blue with a sun, and a pole
function flag(scene, MAP) {
  const c = document.createElement('canvas'); c.width = 384; c.height = 192;
  const g = c.getContext('2d');
  g.fillStyle = '#19a7c9'; g.fillRect(0, 0, 384, 192);
  g.fillStyle = '#f5c518';
  g.beginPath(); g.arc(200, 92, 30, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12; g.beginPath(); g.moveTo(200 + Math.cos(a - 0.05) * 36, 92 + Math.sin(a - 0.05) * 36); g.lineTo(200 + Math.cos(a) * 50, 92 + Math.sin(a) * 50); g.lineTo(200 + Math.cos(a + 0.05) * 36, 92 + Math.sin(a + 0.05) * 36); g.fill(); }
  g.fillRect(18, 14, 10, 164);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const cloths = [];
  for (const f of MAP.flags) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, f.y, 10), new THREE.MeshStandardMaterial({ color: 0xc9cdd0, roughness: 0.4, metalness: 0.7 }));
    pole.position.set(f.x, f.y / 2 + 0.2, f.z); pole.castShadow = true; scene.add(pole);
    const geo = new THREE.PlaneGeometry(2.4, 1.2, 16, 4);
    const cloth = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.9 }));
    cloth.position.set(f.x + 1.25, f.y - 0.55, f.z); cloth.castShadow = true;
    cloth.userData.rest = geo.attributes.position.array.slice();
    scene.add(cloth); cloths.push(cloth);
  }
  // a slow wave along the cloth; the edge at the pole stays put
  return (now) => {
    for (const cl of cloths) {
      const p = cl.geometry.attributes.position, r = cl.userData.rest;
      for (let i = 0; i < p.count; i++) { const u = (r[i * 3] + 1.2) / 2.4; p.setZ(i, Math.sin(now / 420 - u * 5.5) * 0.16 * u); p.setY(i, r[i * 3 + 1] - u * u * 0.12); }
      p.needsUpdate = true;
    }
  };
}

// The squares that start a timed test: yellow and black stripes on the ground and a board beside each
function drillPads(scene, MAP) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e3b21c'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#1b1b1b'; g.lineWidth = 22;
  for (let i = -256; i < 512; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke(); }
  g.fillStyle = '#e3b21c'; g.fillRect(44, 44, 168, 168);
  g.fillStyle = '#1b1b1b'; g.font = '700 46px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ЗАЧЁТ', 128, 108); g.font = '700 34px Arial, sans-serif'; g.fillText('45 сек', 128, 156);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  for (const d of MAP.drillPads) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.rotation.x = -Math.PI / 2; m.position.set(d.x, 0.02, d.z); m.receiveShadow = true;
    scene.add(m);
  }
}

// Returns a function to call every frame (the flag moves)
export async function buildRange(scene, MAP, { mat, scaleOf, horizon }) {
  signs(scene, MAP);
  const wave = flag(scene, MAP);
  drillPads(scene, MAP);
  await steppe(scene, MAP, mat, scaleOf, horizon).catch((e) => console.warn('steppe', e));
  return (dt, now) => wave(now);
}
