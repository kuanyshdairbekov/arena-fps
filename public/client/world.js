// The map as the player sees it: walls and ground, textures, doors, lifts, jump pads, props.
import * as THREE from 'three';
import { MAP, C, leafBox, DOOR, liftTop, liftBox } from '../map.js';
import { hitWorld, PAD_R } from '../physics.js';
import { play } from '../audio.js';
import { IS_TOUCH } from '../touch.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildDesertProps } from '../props-desert.js';
import { buildVillaProps } from '../props-villa.js';
import { loadModelProps } from '../props-models.js';
import { carModel } from '../car.js';
import { buildTrees } from '../nature.js';
import { bakeNode, lampModel } from '../models.js';
import { ragdollDoors } from '../ragdoll.js';
import { dressPlan, buildDress, scatterStones } from '../dress.js';
import { awningBoxes, buildCeilings, softDot } from '../ceilings.js';
import { shared } from './state.js';
import { buildContactShadows } from '../shadows.js';
import { stage } from './boot.js';
import { me } from './player.js';
import { HIGH, LOW, renderer, DESERT_LOOK, scene, camera, gfx, PHOTO, fx } from './scene.js';

// ================= Map =================
// Procedural surface textures (drawn once on canvases): near-white detail that is
// tinted by each box's colour, also used as a bump map for relief.
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
function canvasTex(size, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
const speckle = (g, s, n, a, sz = 2, dark = true) => {
  for (let i = 0; i < n; i++) {
    g.fillStyle = dark ? `rgba(0,0,0,${rnd() * a})` : `rgba(255,255,255,${rnd() * a})`;
    const r = sz * (0.5 + rnd());
    g.fillRect(rnd() * s, rnd() * s, r, r);
  }
};
const TEX = {
  plaster: (g, s) => { g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, s, s); speckle(g, s, 2500, 0.07, 3); speckle(g, s, 800, 0.1, 2, false); },
  brick: (g, s) => {
    g.fillStyle = '#d8d0c4'; g.fillRect(0, 0, s, s);
    const rows = 8, bw = s / 4, bh = s / rows;
    for (let r = 0; r < rows; r++) for (let i = -1; i < 5; i++) {
      const v = 200 + rnd() * 55;
      g.fillStyle = `rgb(${v},${v * 0.93},${v * 0.88})`;
      g.fillRect(i * bw + (r % 2) * bw / 2 + 2, r * bh + 2, bw - 4, bh - 4);
    }
    speckle(g, s, 1500, 0.12);
  },
  planks: (g, s) => {
    g.fillStyle = '#e9dfcf'; g.fillRect(0, 0, s, s);
    const n = 6, w = s / n;
    for (let i = 0; i < n; i++) {
      const v = 215 + rnd() * 40;
      g.fillStyle = `rgb(${v},${v * 0.95},${v * 0.9})`; g.fillRect(i * w + 1, 0, w - 2, s);
      g.strokeStyle = 'rgba(80,50,20,0.18)'; g.lineWidth = 1;
      for (let k = 0; k < 5; k++) {
        g.beginPath(); const x = i * w + rnd() * w; g.moveTo(x, 0);
        g.bezierCurveTo(x + rnd() * 6 - 3, s / 3, x + rnd() * 6 - 3, s * 2 / 3, x, s); g.stroke();
      }
      g.fillStyle = 'rgba(60,35,15,0.5)'; g.fillRect(i * w, 0, 1.5, s);
      g.fillRect(i * w, (rnd() * s) | 0, w, 1.5);
    }
  },
  crate: (g, s) => {
    TEX.planks(g, s);
    g.strokeStyle = 'rgba(60,35,15,0.65)'; g.lineWidth = s / 14;
    g.strokeRect(s / 28, s / 28, s - s / 14, s - s / 14);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(s, s); g.stroke();
  },
  rooftile: (g, s) => {
    g.fillStyle = '#e6d8d0'; g.fillRect(0, 0, s, s);
    const rows = 8, h = s / rows, w = s / 6;
    for (let r = 0; r < rows; r++) for (let i = -1; i < 7; i++) {
      const x = i * w + (r % 2) * w / 2, y = r * h;
      const grd = g.createLinearGradient(0, y, 0, y + h);
      const v = 215 + rnd() * 35;
      grd.addColorStop(0, `rgb(${v},${v},${v})`); grd.addColorStop(1, `rgb(${v * 0.7},${v * 0.7},${v * 0.7})`);
      g.fillStyle = grd; g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w / 2 - 1, h / 2 + 2, 0, 0, Math.PI * 2); g.fill();
    }
  },
  stone: (g, s) => {
    g.fillStyle = '#d6d6d2'; g.fillRect(0, 0, s, s);
    const rows = 4, h = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * 40;
      while (x < s) {
        const w = 40 + rnd() * 50, v = 205 + rnd() * 45;
        g.fillStyle = `rgb(${v},${v},${v * 0.97})`; g.fillRect(x + 2, r * h + 2, w - 4, h - 4);
        x += w;
      }
    }
    speckle(g, s, 2500, 0.12);
  },
  grass: (g, s) => {
    g.fillStyle = '#d8e6c8'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const v = 170 + rnd() * 85;
      g.fillStyle = `rgba(${v * 0.85},${v},${v * 0.7},0.55)`;
      g.fillRect(rnd() * s, rnd() * s, 1.5, 3 + rnd() * 3);
    }
  },
  leaf: (g, s) => {
    g.fillStyle = '#cfe0c4'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2500; i++) {
      const v = 140 + rnd() * 115;
      g.fillStyle = `rgba(${v * 0.85},${v},${v * 0.8},0.8)`;
      g.beginPath(); g.ellipse(rnd() * s, rnd() * s, 3, 1.6, rnd() * 3, 0, Math.PI * 2); g.fill();
    }
  },
  tiles: (g, s) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
    const n = 8, w = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = 225 + rnd() * 30; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * w + 1.5, j * w + 1.5, w - 3, w - 3);
    }
  },
  asphalt: (g, s) => { g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, s, s); speckle(g, s, 9000, 0.25, 2); speckle(g, s, 2500, 0.25, 2, false); },
  paving: (g, s) => {
    g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, s, s);
    const n = 4, w = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n * 2; j++) {
      const v = 215 + rnd() * 35; g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(i * w + (j % 2) * w / 2 + 2, j * w / 2 + 2, w - 4, w / 2 - 4);
    }
  },
  metal: (g, s) => { g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, s, s); for (let i = 0; i < s; i += 4) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.05})`; g.fillRect(0, i, s, 2); } },
  sand: (g, s) => {
    g.fillStyle = '#f4ecdc'; g.fillRect(0, 0, s, s);
    // wind ripples
    g.strokeStyle = 'rgba(120,90,50,0.08)'; g.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      const y = rnd() * s; g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= s; x += 16) g.lineTo(x, y + Math.sin(x / 30 + i) * 4);
      g.stroke();
    }
    speckle(g, s, 9000, 0.12, 1.5); speckle(g, s, 3000, 0.25, 1.5, false); speckle(g, s, 120, 0.25, 4);
  },
  sandstone: (g, s) => {
    g.fillStyle = '#e8dccb'; g.fillRect(0, 0, s, s);
    const rows = 3, h = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * 60;
      while (x < s) {
        const w = 60 + rnd() * 70, v = 220 + rnd() * 35;
        g.fillStyle = `rgb(${v},${v * 0.96},${v * 0.9})`; g.fillRect(x + 2, r * h + 2, w - 4, h - 4);
        x += w;
      }
    }
    speckle(g, s, 3000, 0.12, 2); speckle(g, s, 200, 0.12, 6);
  },
  sandbag: (g, s) => {
    g.fillStyle = '#8f8070'; g.fillRect(0, 0, s, s);
    const rows = 4, h = s / rows, w = s / 2;
    for (let r = 0; r < rows; r++) for (let i = -1; i < 3; i++) {
      const x = i * w + (r % 2) * w / 2, y = r * h, v = 215 + rnd() * 35;
      const grd = g.createRadialGradient(x + w / 2, y + h * 0.4, 2, x + w / 2, y + h / 2, w / 2);
      grd.addColorStop(0, `rgb(${v},${v * 0.96},${v * 0.9})`); grd.addColorStop(1, `rgb(${v * 0.7},${v * 0.66},${v * 0.6})`);
      g.fillStyle = grd; g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w / 2 - 2, h / 2 - 1.5, 0, 0, Math.PI * 2); g.fill();
    }
    speckle(g, s, 1500, 0.12);
  },
  cloth: (g, s) => {
    g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += s / 8) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x, 0, s / 16, s); }
    speckle(g, s, 1500, 0.08);
  },
  facadeDesert: (g, s) => {
    // one storey-high bay of a desert house: rough plaster, arched window, wooden shutters
    TEX.sandstone(g, s);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, 0, s, s);
    speckle(g, s, 2000, 0.08, 3);
    const x0 = s * 0.36, x1 = s * 0.64, y0 = s * 0.3, y1 = s * 0.72, r = (x1 - x0) / 2;
    g.fillStyle = 'rgba(0,0,0,0.16)'; g.beginPath(); g.moveTo(x0 - 6, y1 + 4); g.lineTo(x0 - 6, y0); g.arc((x0 + x1) / 2, y0, r + 6, Math.PI, 0); g.lineTo(x1 + 6, y1 + 4); g.fill();
    g.fillStyle = '#2b2622'; g.beginPath(); g.moveTo(x0, y1); g.lineTo(x0, y0); g.arc((x0 + x1) / 2, y0, r, Math.PI, 0); g.lineTo(x1, y1); g.fill();
    g.fillStyle = '#7a5434'; g.fillRect(x0 - s * 0.1, y0 - s * 0.02, s * 0.09, y1 - y0 + s * 0.02); g.fillRect(x1 + s * 0.01, y0 - s * 0.02, s * 0.09, y1 - y0 + s * 0.02);
    g.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = 0; k < 6; k++) { const yy = y0 + k * (y1 - y0) / 6; g.fillRect(x0 - s * 0.1, yy, s * 0.09, 1.5); g.fillRect(x1 + s * 0.01, yy, s * 0.09, 1.5); }
    g.fillStyle = '#d9cbb3'; g.fillRect(x0 - s * 0.03, y1, x1 - x0 + s * 0.06, s * 0.035);
  },
  facade: (g, s) => {
    // one storey-high bay (3 x 3 m) with a window and sill
    TEX.plaster(g, s);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(s * 0.27, s * 0.2, s * 0.46, s * 0.58);
    g.fillStyle = '#3c4b5c'; g.fillRect(s * 0.3, s * 0.23, s * 0.4, s * 0.52);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(s * 0.32, s * 0.25, s * 0.15, s * 0.48);
    g.fillStyle = '#efe9dd'; g.fillRect(s * 0.49, s * 0.23, s * 0.02, s * 0.52); g.fillRect(s * 0.3, s * 0.47, s * 0.4, s * 0.02);
    g.fillStyle = '#f7f3ea'; g.fillRect(s * 0.25, s * 0.76, s * 0.5, s * 0.05);
  },
};
TEX.parquet = TEX.planks;
const texCache = {};
const texOf = (kind) => (texCache[kind] ||= canvasTex(256, TEX[kind]));
const KIND = new Map([
  [C.house, 'plaster'], [C.inner, 'plaster'], [C.column, 'plaster'], [C.balcony, 'plaster'], [C.gazebo, 'plaster'],
  [C.wood, 'parquet'], [C.step, 'parquet'], [C.shelf, 'parquet'], [C.door, 'parquet'], [C.crate, 'crate'],
  [C.roof, 'rooftile'], [C.perim, 'brick'], [C.fence, 'brick'],
  [C.stone, 'stone'], [C.low, 'stone'], [C.pillar, 'stone'],
  [C.hedge, 'leaf'], [C.tile, 'tiles'], [C.garage, 'metal'], [C.counter, 'parquet'],
]);
// metres covered by one texture repeat
const TEX_SCALE_BASE = { sand: 5, sandstone: 2.5, sandbag: 1.1, cloth: 1.5, facadeDesert: 3.2, plaster: 2, brick: 2, planks: 2, parquet: 2, crate: 1.5, rooftile: 2, stone: 2, leaf: 1.5, tiles: 2, metal: 2, grass: 4, facade: 3.2, asphalt: 4, paving: 2, snow: 4, log: 4, concrete: 2.4 };
const TEX_SCALE = PHOTO ? { ...TEX_SCALE_BASE, ...PHOTO.mod.PHOTO_SCALE } : TEX_SCALE_BASE;
const BUMP = { sand: 1.4, sandstone: 2, sandbag: 2.5, cloth: 0.4, facadeDesert: 0.8, brick: 2, stone: 2, rooftile: 2.5, planks: 1, crate: 1, tiles: 1, leaf: 1.5, plaster: 0.6, facade: 0.6, grass: 1, asphalt: 0.8, paving: 1.5, metal: 0.3 };
const matCache = new Map();
function surfaceMat(kind, color, extra = {}) {
  const photo = PHOTO && PHOTO.material(kind, color, extra);
  if (photo) return photo;
  const key = `${kind}|${color}|${JSON.stringify(extra)}`;
  if (!matCache.has(key)) {
    const t = texOf(TEX[kind] ? kind : 'plaster'); // a kind without a drawn texture (only met if the photos failed to load)
    matCache.set(key, new THREE.MeshStandardMaterial({ color, map: t, bumpMap: t, bumpScale: BUMP[kind] ?? 1, roughness: 0.88, userData: { look: 'world' }, ...extra }));
  }
  return matCache.get(key);
}
// UVs in world metres so textures keep their size on every face
function worldUV(geo, w, h, d, scale) {
  const uv = geo.attributes.uv, nrm = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
    const su = nx > 0.5 ? d : w, sv = ny > 0.5 ? d : h;
    uv.setXY(i, (uv.getX(i) * su) / scale, (uv.getY(i) * sv) / scale);
  }
}

// Doors: collision boxes change when a door opens; the leaves are separate meshes
const doorOpen = MAP.doors.map(() => false);
const doorBoxes = MAP.doors.map((d) => d.leaves.map((l) => leafBox(l, false)));
const LIFTS = MAP.lifts || [], PADS = MAP.pads || [];
const liftBoxes = LIFTS.map(liftBox); // a lift is a solid whose top moves (see updateLifts)
const solids = MAP.boxes.concat(doorBoxes.flat(), liftBoxes); // the ground is made of boxes too
const DRESS = dressPlan(MAP, C);
const AWNINGS = awningBoxes(MAP); // drawn as sagging striped cloth (ceilings.js)
const worldMeshes = [];
const waterMeshes = [];
{
  for (const d of MAP.deco) {
    const w = d.maxX - d.minX, h = d.maxZ - d.minZ;
    const geo = new THREE.PlaneGeometry(w, h);
    let mat;
    if (d.water) {
      mat = new THREE.MeshStandardMaterial({ color: 0x2c8fc4, roughness: 0.05, metalness: 0.35, transparent: true, opacity: 0.72, envMapIntensity: 1 });
    } else {
      const kind = d.kind || (d.color === 0x4a7a3a ? 'grass' : null);
      if (kind) {
        const uv = geo.attributes.uv, s = TEX_SCALE[kind];
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / s, (uv.getY(i) * h) / s);
        mat = surfaceMat(kind, kind === 'grass' ? (PHOTO ? 0x4f9a2e : 0x587a3a) : d.color, { roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 });
      } else {
        mat = new THREE.MeshStandardMaterial({ color: d.color, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
      }
    }
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((d.minX + d.maxX) / 2, d.y ?? 0.005, (d.minZ + d.maxZ) / 2);
    m.receiveShadow = true;
    scene.add(m);
    if (d.water) { m.userData.y = m.position.y; waterMeshes.push(m); }
  }

  // On the old maps crates, sandbags, pillars and low walls are drawn as something better than a box (dress.js)
  // Cars and street lamps are drawn as detailed models; their boxes stay as invisible colliders for shots
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  for (const b of MAP.boxes) {
    if (b.tree) continue; // drawn below
    const w = b.maxX - b.minX, h = b.maxY - b.minY, d = b.maxZ - b.minZ;
    const geo = new THREE.BoxGeometry(w, h, d);
    let mat;
    if (b.ground) {
      worldUV(geo, w, h, d, TEX_SCALE[MAP.groundKind]);
      mat = surfaceMat(MAP.groundKind, MAP.groundKind === 'grass' ? (PHOTO ? 0x5f9a3a : 0x5d7440) : b.color, { roughness: 1 });
    } else if (b.car) {
      const car = carModel(w, d, b.color, { rack: !!b.rack, roof: b.roof });
      car.position.set((b.minX + b.maxX) / 2, b.minY, (b.minZ + b.maxZ) / 2);
      const cab = MAP.boxes.find((q) => q.cabin && q.minX > b.minX - 1 && q.maxX < b.maxX + 1 && q.minZ > b.minZ - 1 && q.maxZ < b.maxZ + 1);
      if (cab && cab.minX + cab.maxX < b.minX + b.maxX) car.rotation.y = Math.PI; // parked facing the other way
      scene.add(car);
      mat = hidden;
    } else if (b.cabin || b.lamp || b.hidden || DRESS.hide.has(b) || AWNINGS.has(b) || (b.look && b.look !== 'shelf')) {
      mat = hidden;
    } else if (b.color === C.lamp && w < 0.3) {
      const lamp = lampModel(h, 0.5);
      lamp.position.set((b.minX + b.maxX) / 2, b.minY, (b.minZ + b.maxZ) / 2);
      scene.add(lamp);
      mat = hidden;
    } else {
      const kind = b.facade ? (DESERT_LOOK ? 'facadeDesert' : 'facade') : b.kind || KIND.get(b.color) || 'plaster';
      if (kind !== 'crate') worldUV(geo, w, h, d, TEX_SCALE[kind]); // a crate shows one whole picture on each side
      if (kind === 'facade') { const uv = geo.attributes.uv, k = Math.round(w / 3.2) / (w / 3.2); for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * k); } // whole windows only
      mat = surfaceMat(kind, b.color);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    mesh.castShadow = !b.ground && mat !== hidden;
    mesh.receiveShadow = true;
    scene.add(mesh);
    worldMeshes.push(mesh);
  }
}

// ---- Trees (nature.js) ----
const trees = buildTrees(scene, MAP.boxes, { rnd, shots: worldMeshes, low: IS_TOUCH || LOW });

// ---- Desert scenery: palms, domes, market goods, lanterns, drifting dust ----
if (PHOTO) PHOTO.mod.contactShadows(scene, MAP.boxes);
const villa = MAP.id !== 'villa' ? null : buildVillaProps(scene, MAP, { surfaceMat, scaleOf: (k) => TEX_SCALE[k], rnd, shots: worldMeshes, low: IS_TOUCH || LOW });
if (villa) for (const w of waterMeshes) { const uv = w.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 2); w.material = villa.waterMat(0x2f93ad, 0.62); }
waterMeshes.forEach((w, i) => gfx.setWaterLevel(i, MAP.id === 'villa' ? -0.45 : w.userData.y)); // for the light patterns under water
const animateDust = villa ? villa.animate : MAP.props ? buildDesertProps(scene, MAP.props, { surfaceMat, rnd, shots: worldMeshes, low: IS_TOUCH || LOW }) : null;
buildDress(scene, MAP, DRESS, { surfaceMat, scaleOf: (k) => TEX_SCALE[k], C, low: IS_TOUCH || LOW });
scatterStones(scene, MAP, { rnd, low: IS_TOUCH || LOW });
buildCeilings(scene, MAP, { surfaceMat, scaleOf: (k) => TEX_SCALE[k], low: IS_TOUCH || LOW });
// a soft dark patch under furniture, crates and sandbags ("High" has ambient occlusion for that)
if (!HIGH) {
  buildContactShadows(scene, (MAP.models || []).concat(DRESS.models).concat(MAP.boxes
    .filter((b) => (b.kind || KIND.get(b.color)) === 'crate' && !b.hidden && !b.tree && !b.ground && !DRESS.hide.has(b))
    .map((b) => ({ x: (b.minX + b.maxX) / 2, y: b.minY, z: (b.minZ + b.maxZ) / 2, w: b.maxX - b.minX, d: b.maxZ - b.minZ, turn: 0 }))), MAP.boxes);
}
// a phone set to "Ультра" gets the full furniture files (sharper pictures, relief); it still throws no furniture shadows
loadModelProps(scene, (MAP.models || []).concat(DRESS.models), { low: IS_TOUCH || LOW, lowFiles: LOW || (IS_TOUCH && !HIGH) }).finally(() => { shared.farShadows = true; stage('props'); }); // not awaited: furniture appears when it has loaded

// ---- Grass tufts on the lawns (instanced; fewer on phones) ----
{
  const lawns = MAP.deco.filter((d) => d.color === 0x4a7a3a);
  const area = lawns.reduce((s, d) => s + (d.maxX - d.minX) * (d.maxZ - d.minZ), 0);
  const count = !lawns.length ? 0 : IS_TOUCH ? 3000 : HIGH ? 12000 : LOW ? 5000 : 8000; // no lawns in the desert
  // a small tuft of three crossed blades; normals point up so they shade like the lawn
  const blade = (rot) => { const g = new THREE.PlaneGeometry(0.035, 0.22, 1, 2); g.translate(0, 0.11, 0); g.rotateY(rot); return g; };
  const front = [blade(0), blade(1.05), blade(2.1)];
  const back = front.map((g) => { const b = g.clone(); b.index.array.reverse(); return b; }); // the far side is lit like the near one
  const geo = mergeGeometries([...front, ...back]);
  { const p = geo.attributes.position, n = geo.attributes.normal; for (let i = 0; i < p.count; i++) { if (p.getY(i) > 0.2) p.setX(i, p.getX(i) * 0.15), p.setZ(i, p.getZ(i) * 0.15); n.setXYZ(i, 0, 1, 0); } }
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const inst = new THREE.InstancedMesh(geo, mat, count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  let n = 0;
  for (let tries = 0; n < count && tries < count * 3; tries++) {
    let r = rnd() * area, d = lawns[0];
    for (const l of lawns) { const a = (l.maxX - l.minX) * (l.maxZ - l.minZ); if (r < a) { d = l; break; } r -= a; }
    const x = d.minX + rnd() * (d.maxX - d.minX), z = d.minZ + rnd() * (d.maxZ - d.minZ);
    if (hitWorld(MAP.boxes.filter((b) => !b.ground && b.minY < 0.5 && x > b.minX - 0.4 && x < b.maxX + 0.4 && z > b.minZ - 0.4 && z < b.maxZ + 0.4), x, 0, z, 0.3)) continue;
    e.set((rnd() - 0.5) * 0.5, rnd() * 6, (rnd() - 0.5) * 0.5);
    q.setFromEuler(e);
    const s = 0.6 + rnd() * 0.7;
    m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s, s));
    inst.setMatrixAt(n, m4);
    inst.setColorAt(n, col.setHSL(0.24 + rnd() * 0.06, 0.5 + rnd() * 0.15, 0.3 + rnd() * 0.14));
    n++;
  }
  inst.count = n;
  inst.receiveShadow = true;
  scene.add(inst);
}

// ---- Door leaves: wooden panels hinged at the door frame ----
const angleOf = (v) => Math.atan2(-v[1], v[0]);
const doorPivots = MAP.doors.map((d, i) => d.leaves.map((l) => {
  const pivot = new THREE.Group();
  pivot.position.set(l.h[0] + l.dir[0] * 0.05, 0, l.h[1] + l.dir[1] * 0.05);
  pivot.rotation.y = angleOf(l.dir);
  const len = l.w - 0.08, H = (l.tall || DOOR.height) - 0.02;
  const wood = surfaceMat('planks', C.door);
  const darker = surfaceMat('planks', 0x553319);
  const brass = new THREE.MeshStandardMaterial({ color: 0xd4a843, roughness: 0.3, metalness: 0.9 });
  const leaf = new THREE.Group();
  leaf.position.set(len / 2, H / 2, 0);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(len, H, DOOR.thick), wood);
  worldUV(slab.geometry, len, H, DOOR.thick, 1.2);
  leaf.add(slab);
  for (const y of [0.42, -0.38]) {
    for (const zs of [1, -1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(len * 0.66, H * 0.3, 0.02), darker);
      p.position.set(0, y * H * 0.85, zs * (DOOR.thick / 2 + 0.006));
      leaf.add(p);
    }
  }
  for (const zs of [1, -1]) {
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), brass);
    k.position.set(len / 2 - 0.12, -0.25, zs * 0.08);
    leaf.add(k);
  }
  leaf.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  pivot.add(leaf);
  bakeNode(leaf); // one mesh per material; these swing with the door, so shots test them directly
  for (const m of leaf.children) worldMeshes.push(m);
  scene.add(pivot);
  pivot.userData = { closed: angleOf(l.dir), open: angleOf(l.n), door: i };
  return pivot;
}));
function setDoor(i, open, sound = true) {
  if (!MAP.doors[i]) return;
  doorOpen[i] = open;
  MAP.doors[i].leaves.forEach((l, j) => Object.assign(doorBoxes[i][j], leafBox(l, open)));
  ragdollDoors(doorBoxes.flat()); // bodies do not fall through a closed door
  if (sound) {
    const c = doorCenter[i];
    play('door', { at: [c[0], 1.2, c[1]], vol: 0.8, maxDist: 35 });
  }
}
const doorCenter = MAP.doors.map((d) => {
  let x = 0, z = 0;
  for (const l of d.leaves) { x += l.h[0] + l.dir[0] * l.w / 2; z += l.h[1] + l.dir[1] * l.w / 2; }
  return [x / d.leaves.length, z / d.leaves.length];
});
function animateDoors(dt) {
  for (const [i, leaves] of doorPivots.entries()) {
    for (const p of leaves) {
      const target = doorOpen[i] ? p.userData.open : p.userData.closed;
      const diff = Math.atan2(Math.sin(target - p.rotation.y), Math.cos(target - p.rotation.y));
      p.rotation.y += diff * Math.min(1, dt * 7);
    }
  }
}
// Door the player can use: the nearest one within reach on the ground floor
function nearDoor() {
  if (!me.alive || me.pos.y > 2) return -1;
  let best = -1, bd = 2.4;
  for (const [i, c] of doorCenter.entries()) {
    const d = Math.hypot(me.pos.x - c[0], me.pos.z - c[1]);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// ---- Merge the static world into one mesh per material ----
// Thousands of separate boxes, car parts and leaves were thousands of draw calls per pass
// (main, shadow and AO). The originals stay in worldMeshes for shot raycasts.
bakeNode(scene, [scene.userData.sky, camera, ...waterMeshes, ...trees.keep, ...doorPivots.flat()], { skipTransparent: true });
// the Tower's glass, lamps and the city behind the windows (office-look.js)
if (MAP.theme === 'office') await import('../office-look.js').then((m) => m.buildOffice(scene, MAP, { sun: scene.userData.sun, look: gfx, horizon: scene.userData.horizon, low: IS_TOUCH || LOW, mat: surfaceMat, scaleOf: (k) => TEX_SCALE[k] })).catch((e) => console.warn('office look', e));
// Baikonur's rocket, masts, tanks, rails and the steppe beyond the fence (baikonur-look.js)
if (MAP.theme === 'baikonur') await import('../baikonur-look.js').then((m) => m.buildBaikonur(scene, MAP, { sun: scene.userData.sun, horizon: scene.userData.horizon, low: IS_TOUCH || LOW, mat: surfaceMat, scaleOf: (k) => TEX_SCALE[k] })).catch((e) => console.warn('baikonur look', e));
// the ski base: smooth snow, roofs, pines, lamps, the cable car, falling snow and the storm (ski-look.js)
// the firing range: boards with writing, the flag, the squares of the timed test, the steppe (range-look.js)
const rangeLook = MAP.theme !== 'range' ? null : await import('../range-look.js').then((m) => m.buildRange(scene, MAP, { mat: surfaceMat, scaleOf: (k) => TEX_SCALE[k], horizon: scene.userData.horizon })).catch((e) => { console.warn('range look', e); return null; });
const themeLook = MAP.theme !== 'ski' ? null : await import('../ski-look.js').then((m) => m.buildSki(scene, MAP, { sun: scene.userData.sun, look: gfx, low: IS_TOUCH || LOW, touch: IS_TOUCH, mat: surfaceMat, scaleOf: (k) => TEX_SCALE[k], camera })).catch((e) => { console.warn('ski look', e); return null; });
// every frame: whatever a map's own look animates. Returns how thick the weather is, 0 to 1
const animateTheme = (dt, now) => (rangeLook ? rangeLook(dt, now) || 0 : themeLook ? themeLook(dt, now, globalThis.__stormMs ?? serverNow()) : 0); // __stormMs: a test sets the weather's clock

// the Metro's vaults, columns, rails, lamps, boards and trains (metro-look.js)
let animateMetro = () => {};
if (MAP.theme === 'metro') await import('../metro-look.js').then((m) => m.buildMetro(scene, MAP, { sun: scene.userData.sun, look: gfx, low: IS_TOUCH || LOW, mat: surfaceMat, scaleOf: (k) => TEX_SCALE[k], clock: () => (shared.clockOffset === null ? 0 : performance.now() - shared.clockOffset), play, camera })).then((m) => { animateMetro = m.animate; }).catch((e) => console.warn('metro look', e));

// ---- Lifts and jump pads (added after the merge: they move or glow) ----
const glowMat = (color, k = 2.2) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: k, roughness: 0.4 });
const liftStart = LIFTS.map(() => 0); // server time each lift's trip began (0: at rest)
const liftObjs = LIFTS.map((l) => {
  const g = new THREE.Group(), w = l.half * 2;
  const plate = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, w), surfaceMat('metal', 0x8a9099));
  worldUV(plate.geometry, w, 0.2, w, TEX_SCALE.metal);
  plate.position.y = -0.1;
  const edge = glowMat(0xffb020, 1.6);
  for (const [x, z, sx, sz] of [[0, l.half - 0.06, w, 0.1], [0, -l.half + 0.06, w, 0.1], [l.half - 0.06, 0, 0.1, w], [-l.half + 0.06, 0, 0.1, w]]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.03, sz), edge); e.position.set(x, 0.012, z); g.add(e);
  }
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1, 14), new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.25, metalness: 0.9 }));
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.5, 14), new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.6, metalness: 0.6 }));
  sleeve.position.set(l.x, 0.25, l.z);
  g.add(plate, rod);
  g.position.set(l.x, l.y0, l.z);
  g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  scene.add(g, sleeve);
  worldMeshes.push(plate);
  return { g, rod };
});
const serverNow = () => (shared.clockOffset === null ? 0 : performance.now() - shared.clockOffset);
function updateLifts() {
  const t = serverNow();
  LIFTS.forEach((l, i) => {
    const top = liftTop(l, liftStart[i] && t ? t - liftStart[i] : -1), was = liftBoxes[i].maxY;
    // whoever stands on the platform goes up with it, however long the frame took
    if (top > was && me.alive && Math.abs(me.pos.x - l.x) < l.half + 0.3 && Math.abs(me.pos.z - l.z) < l.half + 0.3 && Math.abs(me.pos.y - was) < 0.3) me.pos.y = top;
    liftBoxes[i].maxY = top;
    const o = liftObjs[i];
    o.g.position.y = top;
    o.rod.scale.y = Math.max(0.01, top - 0.2); o.rod.position.y = -0.2 - (top - 0.2) / 2;
  });
}
// A pad: a steel plate with a glowing ring and chevrons that run the way it throws
const texLoader = new THREE.TextureLoader();
const picture = (file, srgb = true) => { const t = texLoader.load(`/textures/${file}`); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
const padSide = new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.5, metalness: 0.7 });
const padTop = PADS.length ? new THREE.MeshStandardMaterial({ map: picture('hf_pad_diff_1k.webp'), normalMap: picture('hf_pad_nor_gl_1k.webp', false), roughness: 0.55, metalness: 0.5 }) : padSide;
const padMats = [padSide, padSide, padTop, padSide, padSide, padSide];
const padObjs = PADS.map((d) => {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(PAD_R * 2 + 0.3, 0.1, PAD_R * 2 + 0.3), padMats);
  base.position.y = 0.05; base.rotation.y = Math.PI; base.receiveShadow = true; // the arrow painted on the plate points the way it throws
  const mat = glowMat(0x35e0ff, 2.4);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(PAD_R - 0.05, 0.05, 8, 40), mat);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.11;
  g.add(base, ring);
  const flat = Math.hypot(d.v[0], d.v[2]) > 6; // a long throw: chevrons lie on the pad and point along it
  const marks = [];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(flat ? 0.3 : 0.42 - i * 0.1, flat ? 0.3 : 0.16, 4, 1, true), mat);
    if (flat) { c.rotation.x = Math.PI / 2; c.scale.y = 1; c.scale.z = 0.2; c.position.set(0, 0.13, -0.42 + i * 0.42); } else c.position.y = 0.25 + i * 0.22;
    marks.push(c); g.add(c);
  }
  g.position.set(d.x, d.y, d.z);
  g.rotation.y = Math.atan2(d.v[0], d.v[2]);
  scene.add(g);
  return { g, marks, mat, flat, hit: 0 };
});

// ---- The land beyond the walls of the Villa and the desert town: flat ground out to where the haze takes it ----
if (MAP.id === 'villa' || MAP.id === 'desert') {
  const b = MAP.bounds, R = 330, pad = 0.5, k = TEX_SCALE[MAP.groundKind] * 2.5; // a coarser repeat: from a roof the pattern would show
  const shape = new THREE.Shape([[-R, -R], [R, -R], [R, R], [-R, R]].map(([x, z]) => new THREE.Vector2(x, z)));
  shape.holes.push(new THREE.Path([[b.minX + pad, b.minZ + pad], [b.minX + pad, b.maxZ - pad], [b.maxX - pad, b.maxZ - pad], [b.maxX - pad, b.minZ + pad]].map(([x, z]) => new THREE.Vector2(x, z))));
  const g = new THREE.ShapeGeometry(shape); g.rotateX(Math.PI / 2);
  const uv = g.attributes.uv, pos = g.attributes.position, nrm = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) { uv.setXY(i, pos.getX(i) / k, pos.getZ(i) / k); nrm.setXYZ(i, 0, 1, 0); }
  g.index.array.reverse();
  const far = new THREE.Mesh(g, surfaceMat(MAP.groundKind, MAP.id === 'villa' ? 0x5f9a3a : 0xd9bf8c, { roughness: 1 }));
  far.receiveShadow = false; far.position.y = -0.03; scene.add(far);
}

// ---- A ruin's dressing: more ruins outside the wall, ivy, moss, weeds, puddles, torches, dust in the air ----
const torchObjs = [];
let torchLights = [], motes = null;
{
  // ruins nobody can reach: one mesh per material
  const far = new Map();
  for (const b of MAP.scenery || []) {
    const w = b.maxX - b.minX, h = b.maxY - b.minY, d = b.maxZ - b.minZ, geo = new THREE.BoxGeometry(w, h, d);
    worldUV(geo, w, h, d, TEX_SCALE[b.kind]);
    geo.translate((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    const key = `${b.kind}|${b.color}`;
    if (!far.has(key)) far.set(key, { b, list: [] });
    far.get(key).list.push(geo);
  }
  for (const { b, list } of far.values()) { const m = new THREE.Mesh(mergeGeometries(list), surfaceMat(b.kind, b.color)); m.receiveShadow = true; scene.add(m); }

  // ivy, moss and weeds: cut-out pictures, all of one kind in one mesh
  const sheets = {};
  const TURN = { 'z+': 0, 'z-': Math.PI, 'x+': Math.PI / 2, 'x-': -Math.PI / 2 };
  for (const d of MAP.decals || []) {
    const list = (sheets[d.tex] ||= []);
    if (d.face === 'up') { const g = new THREE.PlaneGeometry(d.w, d.h); g.rotateX(-Math.PI / 2); g.rotateY(d.turn); g.translate(d.x, d.y, d.z); list.push(g); continue; }
    for (const k of d.face === 'cross' ? [0, 1] : [0]) {
      const g = new THREE.PlaneGeometry(d.w, d.h);
      if (d.face === 'cross') { g.translate(0, d.h / 2, 0); g.rotateY(d.turn + k * Math.PI / 2); } else g.rotateY(TURN[d.face]);
      g.translate(d.x, d.y, d.z); list.push(g);
    }
  }
  for (const [name, list] of Object.entries(sheets)) {
    const flat = name === 'moss';
    const m = new THREE.Mesh(mergeGeometries(list), new THREE.MeshStandardMaterial({
      map: picture(`hf_${name}.webp`), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.95, metalness: 0,
      polygonOffset: flat, polygonOffsetFactor: -3, polygonOffsetUnits: -3, userData: { look: flat ? 'world' : 'leaf' },
    }));
    m.receiveShadow = true; scene.add(m);
  }

  // puddles: a ragged patch of still water that mirrors the sky
  if (MAP.puddles?.length) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), img = g.createImageData(128, 128);
    const lobes = [0, 1, 2, 3, 4].map((i) => [0.5 + rnd() * 2.5 + i, rnd() * 6.283, 0.05 + rnd() * 0.08]);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const dx = (x - 63.5) / 64, dy = (y - 63.5) / 64, a = Math.atan2(dy, dx);
      const edge = 0.72 + lobes.reduce((s, [f, ph, amp]) => s + Math.sin(a * Math.round(f) + ph) * amp, 0);
      const v = Math.max(0, Math.min(1, (edge - Math.hypot(dx, dy)) * 9)) * 255, i = (y * 128 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0x8f9aa2, roughness: 0.03, metalness: 1, alphaMap: new THREE.CanvasTexture(c), transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const list = MAP.puddles.map((p) => { const q = new THREE.PlaneGeometry(p.r * 2.4, p.r * 2); q.rotateX(-Math.PI / 2); q.rotateY(p.turn); q.translate(p.x, p.y, p.z); return q; });
    const m = new THREE.Mesh(mergeGeometries(list), mat); m.receiveShadow = true; m.renderOrder = 1; scene.add(m);
  }

  // torches: an iron holder, a flame and its glow on the wall; the nearest few also light the place for real
  if (MAP.torches?.length) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 96;
    const g = c.getContext('2d'), grd = g.createRadialGradient(32, 66, 2, 32, 56, 40);
    grd.addColorStop(0, 'rgba(255,250,220,1)'); grd.addColorStop(0.25, 'rgba(255,190,70,0.95)'); grd.addColorStop(0.6, 'rgba(255,90,20,0.45)'); grd.addColorStop(1, 'rgba(255,60,0,0)');
    g.fillStyle = grd; g.beginPath(); g.moveTo(32, 2); g.bezierCurveTo(58, 44, 56, 92, 32, 94); g.bezierCurveTo(8, 92, 6, 44, 32, 2); g.fill();
    const flameTex = new THREE.CanvasTexture(c); flameTex.colorSpace = THREE.SRGBColorSpace;
    const c2 = document.createElement('canvas'); c2.width = c2.height = 64;
    const g2 = c2.getContext('2d'), halo = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
    halo.addColorStop(0, 'rgba(255,170,80,0.9)'); halo.addColorStop(0.4, 'rgba(255,120,40,0.3)'); halo.addColorStop(1, 'rgba(255,90,20,0)');
    g2.fillStyle = halo; g2.fillRect(0, 0, 64, 64);
    const haloTex = new THREE.CanvasTexture(c2); haloTex.colorSpace = THREE.SRGBColorSpace;
    const iron = new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.7, metalness: 0.6 });
    const OUT = { 'x+': [1, 0], 'x-': [-1, 0], 'z+': [0, 1], 'z-': [0, -1] };
    for (const t of MAP.torches) {
      const [ox, oz] = OUT[t.face], x = t.x + ox * 0.16, z = t.z + oz * 0.16;
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.025, 0.55, 6), iron); stick.position.set(x, t.y - 0.2, z); stick.rotation.set(oz * 0.35, 0, -ox * 0.35);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.05, 0.12, 8), iron); cup.position.set(x + ox * 0.08, t.y + 0.08, z + oz * 0.08);
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xffffff }));
      flame.position.set(x + ox * 0.08, t.y + 0.36, z + oz * 0.08); flame.scale.set(0.3, 0.5, 1);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ map: haloTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.5, fog: false }));
      glow.position.set(t.x + ox * 0.03, t.y + 0.3, t.z + oz * 0.03); glow.rotation.y = Math.atan2(ox, oz);
      scene.add(stick, cup, flame, glow);
      torchObjs.push({ t, flame, glow, at: new THREE.Vector3(x + ox * 0.3, t.y + 0.4, z + oz * 0.3), ph: rnd() * 10 });
    }
    if (!IS_TOUCH && !LOW) torchLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff9440, 0, 11, 1.6); scene.add(l); return l; });
  }

  if (MAP.motes && !LOW) {
    const n = IS_TOUCH ? 150 : 420, pos = new Float32Array(n * 3), base = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) base[i] = rnd();
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    motes = { n, pos, base, geo, mesh: new THREE.Points(geo, new THREE.PointsMaterial({ map: softDot(), color: 0xfff1d0, size: 0.05, transparent: true, opacity: 0.5, depthWrite: false, sizeAttenuation: true })) };
    motes.mesh.frustumCulled = false; scene.add(motes.mesh);
  }
}
const wrap = (v, size) => ((v % size) + size) % size;
function animateRuin(now) {
  const t = now / 1000;
  for (const o of torchObjs) {
    const f = 0.82 + 0.12 * Math.sin(t * 11 + o.ph) + 0.08 * Math.sin(t * 23.7 + o.ph * 2.1);
    o.flame.scale.set(0.3 * (0.9 + 0.2 * Math.sin(t * 17 + o.ph)), 0.5 * f, 1);
    o.glow.material.opacity = 0.42 * f;
    o.f = f;
  }
  if (torchLights.length) {
    const near = torchObjs.map((o) => [o, o.at.distanceToSquared(camera.position)]).sort((a, b) => a[1] - b[1]);
    torchLights.forEach((l, i) => { const o = near[i] && near[i][1] < 900 ? near[i][0] : null; l.intensity = o ? 9 * o.f : 0; if (o) l.position.copy(o.at); });
  }
  if (motes) {
    const { n, pos, base } = motes, c = camera.position, S = 14, H = 7;
    for (let i = 0; i < n; i++) {
      const j = i * 3, k = base[j] * 6.283;
      pos[j] = c.x + wrap(base[j] * S + Math.sin(t * 0.21 + k) * 0.5 + t * 0.12 - c.x, S) - S / 2;
      pos[j + 1] = c.y + wrap(base[j + 1] * H + Math.sin(t * 0.33 + k * 2) * 0.3 - t * 0.03 - c.y, H) - H / 2;
      pos[j + 2] = c.z + wrap(base[j + 2] * S + Math.cos(t * 0.17 + k) * 0.5 + t * 0.07 - c.z, S) - S / 2;
    }
    motes.geo.attributes.position.needsUpdate = true;
  }
}
function animatePads(now) {
  for (const o of padObjs) {
    const k = Math.max(0, 1 - (now - o.hit) / 350);
    o.mat.emissiveIntensity = 2.2 + Math.sin(now / 260) * 0.6 + k * 5;
    o.marks.forEach((c, i) => {
      const ph = ((now / 700 + i / 3) % 1);
      if (o.flat) c.position.z = -0.55 + ph * 1.1; else c.position.y = 0.2 + ph * 0.75;
      c.scale.setScalar(Math.sin(ph * Math.PI) * 0.9 + 0.1);
    });
  }
}

// Point lights are pooled: adding or removing a light recompiles every shader (a freeze)
const lightPool = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffa040, 0, 28); scene.add(l); return l; });
let lightNext = 0;
function flashLightAt(pos, color, power, dist, life) {
  const l = lightPool[lightNext++ % lightPool.length];
  l.color.setHex(color); l.distance = dist; l.position.copy(pos); l.intensity = power;
  fx.push({ obj: l, t: life, max: life, light: true, power, pooled: true });
}

export {
  doorOpen, doorBoxes, LIFTS, PADS, solids, KIND, worldMeshes, waterMeshes, trees, animateDust, setDoor, animateDoors, nearDoor,
  glowMat, liftStart, updateLifts, padObjs, animateRuin, animateMetro, animatePads, flashLightAt, animateTheme,
};
