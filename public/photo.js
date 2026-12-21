// Photo-scanned materials and a real sky for the Desert map (CC0, Poly Haven, 1K).
// Each material has a colour map, a normal map (relief) and an ARM map: ambient occlusion
// in red, roughness in green. The sky panorama lights the scene and gives reflections.
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js?v=2'; // new address: browsers cached an old 404 for the plain one

const SETS = {
  sand: 'sand_01', sandstone: 'sandstone_blocks_08', stone: 'sandstone_blocks_08',
  plaster: 'white_plaster_rough_01', paving: 'rectangular_paving', planks: 'weathered_planks',
};
// how strongly each box's own colour tints the photo (plaster is white, so it takes the colour)
const TINT = { sand: 0.25, sandstone: 0.3, stone: 0.45, plaster: 0.45, facadeDesert: 0.45, paving: 0.2, planks: 0.45 };
// some photos are darker than the colour they stand for
const GAIN = { planks: 1.7, plaster: 1.12, facadeDesert: 1.12 };
// metres covered by one repeat of each photo
export const PHOTO_SCALE = { sand: 3.5, sandstone: 2.4, stone: 2.4, plaster: 2.5, facadeDesert: 3.2, paving: 2.6, planks: 2 };

const img = (url) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });

// The arched window with shutters, drawn over the plaster: one storey-high bay of a house
function drawWindow(g, s, normal) {
  const x0 = s * 0.36, x1 = s * 0.64, y0 = s * 0.3, y1 = s * 0.72, r = (x1 - x0) / 2, cx = (x0 + x1) / 2;
  const arch = (pad, bottom) => { g.beginPath(); g.moveTo(x0 - pad, bottom); g.lineTo(x0 - pad, y0); g.arc(cx, y0, r + pad, Math.PI, 0); g.lineTo(x1 + pad, bottom); g.fill(); };
  const sx = s * 0.09, sh = y1 - y0 + s * 0.02;
  if (normal) {
    g.fillStyle = 'rgb(128,128,255)'; arch(0, y1); // flat glass and shutters
    g.fillRect(x0 - s * 0.1, y0 - s * 0.02, sx, sh); g.fillRect(x1 + s * 0.01, y0 - s * 0.02, sx, sh);
    g.fillStyle = 'rgb(128,95,230)'; g.fillRect(x0 - s * 0.03, y1, x1 - x0 + s * 0.06, s * 0.035); // sill faces down
    return;
  }
  g.fillStyle = 'rgba(0,0,0,0.22)'; arch(s * 0.025, y1 + 6);
  const glass = g.createLinearGradient(0, y0 - r, 0, y1);
  glass.addColorStop(0, '#3a3530'); glass.addColorStop(1, '#16130f');
  g.fillStyle = glass; arch(0, y1);
  for (const x of [x0 - s * 0.1, x1 + s * 0.01]) {
    g.fillStyle = '#6e4a2c'; g.fillRect(x, y0 - s * 0.02, sx, sh);
    for (let k = 0; k < 9; k++) { g.fillStyle = k % 2 ? 'rgba(0,0,0,0.25)' : 'rgba(255,230,200,0.08)'; g.fillRect(x + 3, y0 + k * sh / 9, sx - 6, 3); }
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + sx - 3, y0 - s * 0.02, 3, sh);
  }
  g.fillStyle = '#d8ccb6'; g.fillRect(x0 - s * 0.03, y1, x1 - x0 + s * 0.06, s * 0.035);
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x0 - s * 0.03, y1 + s * 0.035, x1 - x0 + s * 0.06, s * 0.05); // grime below the sill
}

export async function loadPhoto(renderer, { low = false } = {}) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const tex = (src, srgb) => {
    const t = src instanceof HTMLCanvasElement ? new THREE.CanvasTexture(src) : new THREE.Texture(src);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.needsUpdate = true;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const names = [...new Set(Object.values(SETS))];
  const loaded = {};
  const hdr = new RGBELoader().loadAsync('/textures/qwantani_late_afternoon_puresky_1k.hdr');
  await Promise.all(names.map(async (n) => {
    const [diff, nor, arm] = await Promise.all(['diff', 'nor_gl', 'arm'].map((m) => img(`/textures/${n}_${m}_1k.jpg`)));
    loaded[n] = { diff, nor, arm };
  }));
  const maps = {};
  for (const [kind, n] of Object.entries(SETS)) {
    const L = loaded[n];
    maps[kind] = { map: tex(L.diff, true), normalMap: tex(L.nor), arm: low ? null : tex(L.arm) };
  }
  // the house fronts: plaster with windows painted into the colour and normal maps
  {
    const s = 1024, L = loaded[SETS.plaster], mk = (src, normal) => {
      const c = document.createElement('canvas'); c.width = c.height = s;
      const g = c.getContext('2d'); g.drawImage(src, 0, 0, s, s); drawWindow(g, s, normal); return c;
    };
    maps.facadeDesert = { map: tex(mk(L.diff), true), normalMap: tex(mk(L.nor, true)), arm: maps.plaster.arm };
  }

  const cache = new Map(), white = new THREE.Color(0xffffff);
  function material(kind, color, extra = {}) {
    if (!maps[kind]) return null;
    const key = `${kind}|${color}|${JSON.stringify(extra)}`;
    if (!cache.has(key)) {
      const m = maps[kind];
      cache.set(key, new THREE.MeshStandardMaterial({
        color: white.clone().lerp(new THREE.Color(color), TINT[kind]).multiplyScalar(GAIN[kind] ?? 1),
        map: m.map, normalMap: m.normalMap, normalScale: new THREE.Vector2(1, 1),
        roughnessMap: m.arm, aoMap: m.arm, aoMapIntensity: 0.8, roughness: m.arm ? 1 : 0.9, metalness: 0, ...extra,
      }));
    }
    return cache.get(key);
  }

  // Sky panorama → lighting and reflections. Find its sun so the panorama can be turned to match ours.
  const sky = await hdr;
  const { data, width, height } = sky.image;
  const half = data instanceof Uint16Array, val = (i) => (half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]);
  let best = 0, bu = 0, bv = 0;
  for (let y = 0; y < height / 2; y++) for (let x = 0; x < width; x += 2) {
    const i = (y * width + x) * 4, l = val(i) + val(i + 1) + val(i + 2);
    if (l > best) { best = l; bu = (x + 0.5) / width; bv = 1 - (y + 0.5) / height; }
  }
  sky.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(sky).texture;
  pmrem.dispose(); sky.dispose();
  const sunAz = (bu - 0.5) * Math.PI * 2, sunEl = (bv - 0.5) * Math.PI;
  return { material, env, sunAz, sunEl };
}

// Soft dark bands where walls stand on the ground or on a roof: the light that does not reach
// into corners. One transparent mesh for the whole map.
export function contactShadows(scene, boxes) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d'), grd = g.createLinearGradient(0, 0, 0, 64);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)'); grd.addColorStop(0.35, 'rgba(0,0,0,0.22)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 4, 64);
  const tex = new THREE.CanvasTexture(c);
  const pos = [], uv = [], idx = [];
  const W = 0.85;
  const solid = boxes.filter((b) => !b.ground && !b.hidden && !b.cabin && !b.tree && b.kind !== 'cloth');
  const supported = (b) => b.minY <= 0.02 || boxes.some((o) => o !== b && Math.abs(o.maxY - b.minY) < 0.03
    && o.minX < (b.minX + b.maxX) / 2 && o.maxX > (b.minX + b.maxX) / 2 && o.minZ < (b.minZ + b.maxZ) / 2 && o.maxZ > (b.minZ + b.maxZ) / 2);
  const quad = (ax, az, bx, bz, nx, nz, y) => {
    const k = pos.length / 3;
    pos.push(ax, y, az, bx, y, bz, bx + nx * W, y, bz + nz * W, ax + nx * W, y, az + nz * W);
    uv.push(0, 1, 1, 1, 1, 0, 0, 0);
    idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  };
  for (const b of solid) {
    if (b.maxY - b.minY < 0.4 || Math.max(b.maxX - b.minX, b.maxZ - b.minZ) < 0.3 || !supported(b)) continue;
    const y = b.minY + 0.012;
    quad(b.minX, b.minZ, b.maxX, b.minZ, 0, -1, y);
    quad(b.maxX, b.maxZ, b.minX, b.maxZ, 0, 1, y);
    quad(b.minX, b.maxZ, b.minX, b.minZ, -1, 0, y);
    quad(b.maxX, b.minZ, b.maxX, b.maxZ, 1, 0, y);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.renderOrder = 1;
  scene.add(m);
  return m;
}
