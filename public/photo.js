// Photo-scanned materials and a real sky (CC0, Poly Haven, 1K).
// Each material has a colour map, a normal map (relief) and an ARM map: ambient occlusion
// in red, roughness in green. The sky panorama lights the scene and gives reflections.
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js?v=2'; // new address: browsers cached an old 404 for the plain one

const VILLA = {
  grass: 'leafy_grass', rooftile: 'clay_roof_tiles_02', asphalt: 'asphalt_02', brick: 'brick_wall_001', parquet: 'wood_floor', tiles: 'floor_tiles_06',
  plaster: 'white_plaster_rough_01', paving: 'rectangular_paving', planks: 'weathered_planks', stone: 'sandstone_blocks_08',
  crate: 'hf_crate', leaf: 'hf_hedge', metal: 'hf_shutter',
};
// Crates, sandbags, the hedge and the garage shutter were pictures generated for this game (Higgsfield);
// their relief maps are worked out from the picture, and they have no ARM map.
const NO_ARM = new Set(['leafy_grass', 'clay_roof_tiles_02', 'asphalt_02', 'hf_crate', 'hf_hedge', 'hf_shutter', 'hf_sandbags', 'hf_fortstone', 'hf_flagstone', 'hf_steel', 'hf_polished', 'hf_concrete', 'hf_ceiling', 'hf_walnut', 'hf_carpet', 'hf_granite', 'hf_marble', 'hf_tubing', 'hf_trackbed', 'hf_coffer', 'hf_snow', 'hf_logs']); // matte all over: a plain roughness is enough
const MIRROR = { hf_sandbags: [true, false], hf_shutter: [true, true] }; // not made to repeat: flipped at each repeat instead
const ONCE = new Set(['hf_crate']); // one picture per face
const DESERT = {
  sand: 'sand_01', sandstone: 'sandstone_blocks_08', stone: 'sandstone_blocks_08',
  plaster: 'white_plaster_rough_01', paving: 'rectangular_paving', planks: 'weathered_planks',
  crate: 'hf_crate', sandbag: 'hf_sandbags',
};
// The Fort: brick, stone and iron from the same shelves
const FORT = {
  paving: 'hf_flagstone', brick: 'brick_wall_001', stone: 'hf_fortstone', plaster: 'white_plaster_rough_01',
  planks: 'weathered_planks', crate: 'hf_crate', metal: 'hf_steel', grass: 'leafy_grass', tiles: 'hf_slabs', asphalt: 'asphalt_02', sandbag: 'hf_sandbags',
};
// The Tower (an office): the usual names stand for office surfaces. paving = polished concrete floor,
// stone = wall concrete, tiles = ceiling tiles, parquet = walnut slats, asphalt = carpet
const OFFICE = {
  paving: 'hf_polished', stone: 'hf_concrete', tiles: 'hf_ceiling', parquet: 'hf_walnut', asphalt: 'hf_carpet',
  plaster: 'white_plaster_rough_01', metal: 'hf_steel', crate: 'hf_crate',
};
// The ski base: snow, log walls, plank floors, grey stone, concrete and steel at the cable car stations
const SKI = {
  snow: 'hf_snow', log: 'hf_logs', planks: 'weathered_planks', stone: 'hf_fortstone', concrete: 'hf_concrete', metal: 'hf_steel',
  parquet: 'wood_floor', crate: 'hf_crate', plaster: 'white_plaster_rough_01',
};
const SKI_TINT = { snow: 1, log: 0.2, planks: 0.35, stone: 0.4, concrete: 0.25, metal: 0.55, parquet: 0.3, plaster: 0.45 };
const SKI_GAIN = { snow: 1.0, log: 1.25, planks: 1.5, stone: 1.3, concrete: 1.05, metal: 1.2, parquet: 1.2 };
const OFFICE_TINT = { paving: 0.2, stone: 0.25, tiles: 0.15, parquet: 0.2, asphalt: 0.55, plaster: 0.7, metal: 0.5 };
const OFFICE_GAIN = { paving: 1.05, stone: 1.1, tiles: 1.0, parquet: 1.15, asphalt: 2.4, plaster: 1.1, metal: 1.2 };
const OFFICE_SHINE = { paving: 0.75, parquet: 0.3, metal: 0.45 }; // floors that mirror the lamps and the windows (look.js)
const OFFICE_SCALE = { paving: 3, stone: 2.4, tiles: 1.2, parquet: 1.6, asphalt: 2 }; // metres per repeat
// The Metro: paving = polished granite floor, stone = pale marble, tiles = coffered ceiling,
// brick = cast-iron tunnel lining, asphalt = ballast between the rails
const METRO = {
  paving: 'hf_granite', stone: 'hf_marble', tiles: 'hf_coffer', brick: 'hf_tubing', asphalt: 'hf_trackbed',
  plaster: 'white_plaster_rough_01', metal: 'hf_steel', parquet: 'hf_walnut', crate: 'hf_crate',
};
const METRO_TINT = { paving: 0.2, stone: 0.3, tiles: 0.2, brick: 0.3, asphalt: 0.3, plaster: 0.7, metal: 0.5, parquet: 0.2 };
const METRO_GAIN = { paving: 1.1, stone: 1.1, tiles: 1.1, brick: 1.25, asphalt: 1.3, plaster: 1.1, metal: 1.2, parquet: 1.15 };
const METRO_SCALE = { paving: 3, stone: 3, tiles: 2, brick: 3, asphalt: 3, parquet: 1.6 }; // metres per repeat
// the fort is grey stone, not sandstone: its own colours count for more
const FORT_TINT = { stone: 0.5, paving: 0.25, tiles: 0.5, brick: 0.35, metal: 0.3, plaster: 0.6 };
const FORT_GAIN = { stone: 1.45, paving: 1.5, brick: 1.08, tiles: 1.1, metal: 1.5 };
// how strongly each box's own colour tints the photo (plaster is white, so it takes the colour)
const TINT = { sand: 0.25, sandstone: 0.3, stone: 0.45, plaster: 0.45, facadeDesert: 0.45, paving: 0.2, planks: 0.45,
  crate: 0.12, sandbag: 0.15, leaf: 0.12, metal: 0.25,
  grass: 0.75, rooftile: 0.2, asphalt: 0.15, brick: 0.3, parquet: 0.4, tiles: 0.35, facade: 0.55 };
// some photos are darker than the colour they stand for
const GAIN = { crate: 1.5, sandbag: 1.15, leaf: 1.1, metal: 1.05, parquet: 1.25, facade: 1.1, planks: 1.7, plaster: 1.12, facadeDesert: 1.12 };
const VILLA_GAIN = { plaster: 1.12, facade: 1.12, paving: 1.5, stone: 1.35, grass: 1.25, rooftile: 1.25, parquet: 1.3, brick: 1.1 };
// metres covered by one repeat of each photo
export const PHOTO_SCALE = { sand: 3.5, sandstone: 2.4, stone: 2.4, plaster: 2.5, facadeDesert: 3.2, paving: 2.6, planks: 2, grass: 3.2, rooftile: 2.6, asphalt: 3.5, brick: 2, parquet: 2.4, tiles: 1.6, facade: 3.2, sandbag: 1.1, leaf: 1.3, metal: 2.4, snow: 4, log: 4, concrete: 2.4 };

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

// A tall casement window with a stone surround for the town houses
function drawCasement(g, s, normal) {
  const x0 = s * 0.33, x1 = s * 0.67, y0 = s * 0.2, y1 = s * 0.78, w = x1 - x0, h = y1 - y0;
  if (normal) { g.fillStyle = 'rgb(128,128,255)'; g.fillRect(x0 - s * 0.05, y0 - s * 0.05, w + s * 0.1, h + s * 0.09); g.fillStyle = 'rgb(128,205,215)'; g.fillRect(x0 - s * 0.07, y1, w + s * 0.14, s * 0.012); return; }
  g.fillStyle = '#d9d2c2'; g.fillRect(x0 - s * 0.05, y0 - s * 0.05, w + s * 0.1, h + s * 0.05); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x0 - s * 0.006, y0 - s * 0.006, w + s * 0.012, h);
  const gl = g.createLinearGradient(x0, y0, x1, y1); gl.addColorStop(0, '#5d6f7d'); gl.addColorStop(0.45, '#27313a'); gl.addColorStop(1, '#12171c'); g.fillStyle = gl; g.fillRect(x0, y0, w, h);
  g.fillStyle = 'rgba(232,224,206,0.5)'; g.fillRect(x0, y0, w * 0.2, h); g.fillRect(x1 - w * 0.2, y0, w * 0.2, h); // curtains
  g.fillStyle = '#ece6d8'; for (const x of [x0, x0 + w / 2 - s * 0.012, x1 - s * 0.016]) g.fillRect(x, y0, s * 0.02, h); for (const y of [y0, y0 + h * 0.3, y1 - s * 0.018]) g.fillRect(x0, y, w, s * 0.018);
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x0, y0 + s * 0.018, w, s * 0.02); g.fillStyle = '#cfc7b5'; g.fillRect(x0 - s * 0.075, y1, w + s * 0.15, s * 0.035); g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x0 - s * 0.07, y1 + s * 0.035, w + s * 0.14, s * 0.03);
}

// The old maps' ground and walls change material in patches (look.js): which kinds do, the picture
// that shows through, and [threshold (lower = more), repeats per metre, brightness, edge break-up].
const MIX = {
  villa: { A: { kinds: ['grass'], file: 'hf_earth', cfg: [0.53, 1 / 3.2, 1.0, 0.25] }, B: { kinds: ['brick'], file: 'hf_stucco', cfg: [0.67, 1 / 3, 0.95, 0.2] } },
  desert: { A: { kinds: ['sand'], file: 'hf_dune', cfg: [0.47, 1 / 3.5, 0.95, 0.2] }, B: { kinds: ['sandstone'], file: 'hf_ochre', cfg: [0.54, 1 / 3, 0.9, 0.25] } },
  fort: { A: { kinds: ['paving', 'tiles'], file: 'hf_mossfloor', cfg: [0.47, 1 / 3, 1.0, 0.3] }, B: { kinds: ['stone'], file: 'hf_mosswall', cfg: [0.5, 1 / 2.6, 1.1, 0.3] } },
};

// set: a map's own surfaces, { kinds, tint, gain, scale } (MAP.photo, see map-baikonur.js)
export async function loadPhoto(renderer, { low = false, villa = false, fort = false, office = false, metro = false, ski = false, set = null, mix = null } = {}) {
  const SETS = set ? set.kinds : ski ? SKI : metro ? METRO : office ? OFFICE : fort ? FORT : villa ? VILLA : DESERT;
  if (office) Object.assign(PHOTO_SCALE, OFFICE_SCALE);
  if (metro) Object.assign(PHOTO_SCALE, METRO_SCALE);
  if (set?.scale) Object.assign(PHOTO_SCALE, set.scale);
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
    const [diff, nor, arm] = await Promise.all(['diff', 'nor_gl', 'arm'].map((m) => (m === 'arm' && (low || NO_ARM.has(n) || n.startsWith('hf_')) ? null : img(`/textures/${n}_${m}_1k.webp`))));
    loaded[n] = { diff, nor, arm };
  }));
  if (villa) { // painted walls: the same plaster under a coat of warm white, so stains only show through
    const L = loaded[SETS.plaster], c = document.createElement('canvas'); c.width = c.height = 1024;
    const g = c.getContext('2d'); g.drawImage(L.diff, 0, 0, 1024, 1024); g.fillStyle = 'rgba(238,232,220,0.68)'; g.fillRect(0, 0, 1024, 1024); L.diff = c;
  }
  const maps = {};
  for (const [kind, n] of Object.entries(SETS)) {
    const L = loaded[n];
    maps[kind] = { map: tex(L.diff, true), normalMap: tex(L.nor), arm: L.arm ? tex(L.arm) : null };
    for (const t of [maps[kind].map, maps[kind].normalMap]) {
      if (ONCE.has(n)) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      else if (MIRROR[n]) { if (MIRROR[n][0]) t.wrapS = THREE.MirroredRepeatWrapping; if (MIRROR[n][1]) t.wrapT = THREE.MirroredRepeatWrapping; }
    }
  }
  // the house fronts: plaster with windows painted into the colour and normal maps
  {
    const s = 1024, L = loaded[SETS.plaster], mk = (src, normal) => {
      const c = document.createElement('canvas'); c.width = c.height = s;
      const g = c.getContext('2d'); g.drawImage(src, 0, 0, s, s); (villa ? drawCasement : drawWindow)(g, s, normal); return c;
    };
    maps[villa ? 'facade' : 'facadeDesert'] = { map: tex(mk(L.diff), true), normalMap: tex(mk(L.nor, true)), arm: maps.plaster.arm };
  }

  // the second pictures; a map without them simply has none
  const mixSet = MIX[mix] || {}, mixOf = {}, mixes = [];
  await Promise.all(Object.entries(mixSet).map(async ([slot, m]) => {
    try { const t = tex(await img(`/textures/${m.file}_diff_1k.webp`), true); mixes.push([slot, t, m.cfg]); for (const k of m.kinds) mixOf[k] = slot; } catch (e) { console.warn('mix picture', m.file, e); }
  }));
  const cache = new Map(), white = new THREE.Color(0xffffff);
  function material(kind, color, extra = {}) {
    if (!maps[kind]) return null;
    const key = `${kind}|${color}|${JSON.stringify(extra)}`;
    if (!cache.has(key)) {
      const m = maps[kind];
      cache.set(key, new THREE.MeshStandardMaterial({
        color: white.clone().lerp(new THREE.Color(color), set?.tint?.[kind] || (ski && SKI_TINT[kind]) || (metro && METRO_TINT[kind]) || (office && OFFICE_TINT[kind]) || (fort && FORT_TINT[kind]) || TINT[kind]).multiplyScalar(set?.gain?.[kind] || (ski && SKI_GAIN[kind]) || (metro && METRO_GAIN[kind]) || (office && OFFICE_GAIN[kind]) || (fort && FORT_GAIN[kind]) || (villa && !fort && VILLA_GAIN[kind]) || (GAIN[kind] ?? 1)),
        map: m.map, normalMap: m.normalMap, normalScale: new THREE.Vector2(1, 1),
        roughnessMap: m.arm, aoMap: m.arm, aoMapIntensity: 0.8, roughness: m.arm ? 1 : 0.9, metalness: 0, userData: { look: 'world', ...(mixOf[kind] && { mix: mixOf[kind] }), ...(office && OFFICE_SHINE[kind] && { reflect: OFFICE_SHINE[kind] }) }, ...extra,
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
  return { material, env, sunAz, sunEl, mixes };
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
  const solid = boxes.filter((b) => !b.ground && !b.hidden && !b.look && !b.cabin && !b.tree && b.kind !== 'cloth');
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
