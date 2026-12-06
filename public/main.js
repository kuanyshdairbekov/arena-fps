import * as THREE from 'three';
import { MAP, PLAYER, WEAPONS, WEAPON_ORDER, NET, C, leafBox, DOOR } from './map.js';
import { hitWorld, stepPlayer, stepNade, CROUCH } from './physics.js';
import { SERVER_URL } from './config.js';
import { settings, onChange, buildSettingsForm } from './settings.js';
import { initAudio, play, setListener } from './audio.js';
import { touch, setupTouch, enterMobileFullscreen, IS_TOUCH, releaseAllTouches } from './touch.js';

// ================= DOM =================
const $ = (id) => document.getElementById(id);
const ui = {
  overlay: $('overlay'), name: $('name'), play: $('play'), status: $('status'),
  settingsBtn: $('open-settings'), settings: $('settings'),
  hp: $('hp'), hpfill: $('hpfill'), ammo: $('ammo'), wname: $('wname'), slots: $('slots'),
  hit: $('hitmarker'), dmg: $('damage'), flash: $('flashbang'), feed: $('killfeed'), center: $('center-msg'),
  sb: $('scoreboard'), sbBody: $('sb-body'), sbStats: $('sb-stats'), stats: $('stats'), scope: $('scope'), crosshair: $('crosshair'),
  toast: $('toast'), botDiff: $('bot-diff'), botAdd: $('bot-add'), botAdd3: $('bot-add3'), botClear: $('bot-clear'), botCount: $('bot-count'),
  setup: $('setup'), teamRow: $('team-row'), teamScore: $('teamscore'), hint: $('hint'), sub: $('sub'),
  end: $('endscreen'), endTitle: $('end-title'), endSub: $('end-sub'), endBody: $('end-body'), endTimer: $('end-timer'),
  scoreBtn: $('open-score'), sbClose: $('sb-close'),
};
// Match choices made in the menu before joining
const choice = {
  mode: localStorage.getItem('arena-mode') === 'tdm' ? 'tdm' : 'ffa',
  team: ['0', '1'].includes(localStorage.getItem('arena-team')) ? Number(localStorage.getItem('arena-team')) : -1,
  skin: localStorage.getItem('arena-skin') === 'f' ? 'f' : 'm',
};
function bindSeg(id, key, store, parse = (v) => v) {
  const seg = $(id);
  const sync = () => {
    for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', parse(b.dataset.v) === choice[key]);
    ui.teamRow.style.display = choice.mode === 'tdm' ? '' : 'none';
  };
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    choice[key] = parse(b.dataset.v);
    localStorage.setItem(store, b.dataset.v);
    sync();
  });
  sync();
}
bindSeg('mode-seg', 'mode', 'arena-mode');
bindSeg('team-seg', 'team', 'arena-team', Number);
bindSeg('skin-seg', 'skin', 'arena-skin');
ui.name.value = localStorage.getItem('arena-name') || '';

// ================= Renderer / scene =================
const renderer = new THREE.WebGLRenderer({ antialias: !IS_TOUCH, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, IS_TOUCH ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.prepend(renderer.domElement);

const HORIZON = 0xd3e2ee;
const scene = new THREE.Scene();
scene.background = new THREE.Color(HORIZON);
scene.fog = new THREE.Fog(HORIZON, 70, 190);

const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.03, 300);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xdfeaff, 0x5a4a36, 1.15));
scene.add(new THREE.AmbientLight(0xffffff, 0.12));
const sun = new THREE.DirectionalLight(0xffeccc, 2.6);
sun.position.set(34, 52, 18);
sun.target.position.set(0, 0, -2);
sun.castShadow = true;
sun.shadow.mapSize.set(IS_TOUCH ? 1024 : 2048, IS_TOUCH ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -66, right: 66, top: 62, bottom: -62, near: 1, far: 180 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

// Sky: vertical gradient dome with a soft glow around the sun
{
  const sunDir = sun.position.clone().sub(sun.target.position).normalize();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(260, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x5b95d6) }, horizon: { value: new THREE.Color(HORIZON) },
        ground: { value: new THREE.Color(0x8d9aa3) }, sunDir: { value: sunDir },
      },
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; varying vec3 vDir;
        void main() {
          float h = vDir.y;
          vec3 c = h > 0.0 ? mix(horizon, top, pow(min(1.0, h * 1.6), 0.7)) : mix(horizon, ground, min(1.0, -h * 4.0));
          float s = max(0.0, dot(vDir, sunDir));
          c += vec3(1.0, 0.9, 0.7) * (pow(s, 600.0) * 3.0 + pow(s, 12.0) * 0.25);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);
  // camera follows; the dome is centred on it each frame
  scene.userData.sky = sky;
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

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
const texCache = {};
const texOf = (kind) => (texCache[kind] ||= canvasTex(256, TEX[kind]));
const KIND = new Map([
  [C.house, 'plaster'], [C.inner, 'plaster'], [C.column, 'plaster'], [C.balcony, 'plaster'], [C.gazebo, 'plaster'],
  [C.wood, 'planks'], [C.step, 'planks'], [C.shelf, 'planks'], [C.door, 'planks'], [C.crate, 'crate'],
  [C.roof, 'rooftile'], [C.perim, 'brick'], [C.fence, 'brick'],
  [C.stone, 'stone'], [C.low, 'stone'], [C.pillar, 'stone'],
  [C.hedge, 'leaf'], [C.tile, 'tiles'], [C.garage, 'metal'], [C.counter, 'metal'],
]);
// metres covered by one texture repeat
const TEX_SCALE = { plaster: 2, brick: 2, planks: 2, crate: 1.5, rooftile: 2, stone: 2, leaf: 1.5, tiles: 2, metal: 2, grass: 4, facade: 3.2, asphalt: 4, paving: 2 };
const BUMP = { brick: 2, stone: 2, rooftile: 2.5, planks: 1, crate: 1, tiles: 1, leaf: 1.5, plaster: 0.6, facade: 0.6, grass: 1, asphalt: 0.8, paving: 1.5, metal: 0.3 };
const matCache = new Map();
function surfaceMat(kind, color, extra = {}) {
  const key = `${kind}|${color}|${JSON.stringify(extra)}`;
  if (!matCache.has(key)) {
    const t = texOf(kind);
    matCache.set(key, new THREE.MeshStandardMaterial({ color, map: t, bumpMap: t, bumpScale: BUMP[kind] ?? 1, roughness: 0.88, ...extra }));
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
const solids = MAP.boxes.concat(doorBoxes.flat()); // the ground is made of boxes too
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
        mat = surfaceMat(kind, kind === 'grass' ? 0x5f9445 : d.color, { roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 });
      } else {
        mat = new THREE.MeshStandardMaterial({ color: d.color, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
      }
    }
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((d.minX + d.maxX) / 2, d.y ?? 0.005, (d.minZ + d.maxZ) / 2);
    m.receiveShadow = true;
    scene.add(m);
    if (d.water) waterMeshes.push(m);
  }

  const glass = new THREE.MeshStandardMaterial({ color: 0x1d2630, roughness: 0.1, metalness: 0.6 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x2b2e33, emissive: 0xffd9a0, emissiveIntensity: 0.6 });
  const carMats = new Map();
  for (const b of MAP.boxes) {
    if (b.tree) continue; // drawn below
    const w = b.maxX - b.minX, h = b.maxY - b.minY, d = b.maxZ - b.minZ;
    const geo = new THREE.BoxGeometry(w, h, d);
    let mat;
    if (b.ground) {
      worldUV(geo, w, h, d, TEX_SCALE.grass);
      mat = surfaceMat('grass', 0x6d8a4a, { roughness: 1 });
    } else if (b.car) {
      if (!carMats.has(b.color)) carMats.set(b.color, new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.3, metalness: 0.55 }));
      mat = carMats.get(b.color);
    } else if (b.cabin) {
      mat = glass;
    } else if (b.lamp) {
      mat = lampMat;
    } else {
      const kind = b.facade ? 'facade' : KIND.get(b.color) || 'plaster';
      worldUV(geo, w, h, d, TEX_SCALE[kind]);
      mat = surfaceMat(kind, b.color);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    mesh.castShadow = !b.ground;
    mesh.receiveShadow = true;
    scene.add(mesh);
    worldMeshes.push(mesh);
  }
}

// ---- Trees: rounded canopies (apple trees carry red apples; one pink sakura) ----
const petals = [];
{
  const bark = surfaceMat('planks', 0x6a4a30);
  const leafMats = [0x3f7d34, 0x4a8a3a, 0x356d2d].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true }));
  const pinkMats = [0xf7b7cf, 0xf9cfe0, 0xf29fbf].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, flatShading: true }));
  const appleMat = new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.35, metalness: 0.05 });
  const appleGeo = new THREE.SphereGeometry(0.11, 10, 8);
  const apples = []; // positions, drawn as one instanced mesh
  const blobGeo = new THREE.IcosahedronGeometry(1, 1);
  for (const b of MAP.boxes) {
    if (!b.tree) continue;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    if (b.tree === 'trunk') {
      const h = b.maxY - b.minY;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.27, h + 0.6, 9), bark);
      m.position.set(cx, b.minY + (h + 0.6) / 2, cz);
      m.castShadow = m.receiveShadow = true;
      scene.add(m); worldMeshes.push(m);
      continue;
    }
    const sakura = b.tree === 'sakura';
    const mats = sakura ? pinkMats : leafMats;
    const g = new THREE.Group();
    const cy = (b.minY + b.maxY) / 2, sx = (b.maxX - b.minX) / 2, sy = (b.maxY - b.minY) / 2;
    const blobs = [];
    const n = sakura ? 9 : 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd();
      const r = i === 0 ? 0 : sx * 0.55;
      const p = new THREE.Vector3(cx + Math.cos(a) * r, cy + (i === 0 ? sy * 0.35 : (rnd() - 0.4) * sy), cz + Math.sin(a) * r);
      const s = (i === 0 ? 1.3 : 0.95 + rnd() * 0.35) * (sakura ? 1.05 : 1);
      const m = new THREE.Mesh(blobGeo, mats[i % mats.length]);
      m.position.copy(p); m.scale.set(s, s * 0.85, s); m.rotation.set(rnd() * 3, rnd() * 3, 0);
      m.castShadow = m.receiveShadow = true;
      g.add(m); worldMeshes.push(m);
      blobs.push({ p, s });
    }
    if (!sakura) {
      for (let i = 0; i < 14; i++) {
        const bl = blobs[1 + (i % (blobs.length - 1))];
        const dir = new THREE.Vector3(rnd() - 0.5, rnd() - 0.65, rnd() - 0.5).normalize();
        apples.push(bl.p.clone().addScaledVector(dir, bl.s * 0.86));
      }
      // a couple of fallen apples
      for (let i = 0; i < 3; i++) {
        const ang = rnd() * Math.PI * 2, r = 0.8 + rnd() * 1.4;
        apples.push(new THREE.Vector3(cx + Math.cos(ang) * r, 0.1, cz + Math.sin(ang) * r));
      }
    } else {
      // falling petals around the cherry tree
      const count = 160;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        pos[i * 3] = cx + (rnd() - 0.5) * 7; pos[i * 3 + 1] = rnd() * 5; pos[i * 3 + 2] = cz + (rnd() - 0.5) * 7;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffc4da, size: 0.09, transparent: true, opacity: 0.95 }));
      pts.frustumCulled = false;
      g.add(pts);
      petals.push({ pts, cx, cz, top: b.minY + 1.5 });
      // pink carpet under the tree
      const carpet = new THREE.Mesh(new THREE.CircleGeometry(3, 24), new THREE.MeshStandardMaterial({ color: 0xf4bfd3, roughness: 1, transparent: true, opacity: 0.75, polygonOffset: true, polygonOffsetFactor: -3 }));
      carpet.rotation.x = -Math.PI / 2; carpet.position.set(cx, 0.012, cz); carpet.receiveShadow = true;
      g.add(carpet);
    }
    scene.add(g);
  }
  const am = new THREE.InstancedMesh(appleGeo, appleMat, apples.length);
  const m4 = new THREE.Matrix4();
  apples.forEach((p, i) => am.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
  am.castShadow = true;
  scene.add(am);
}
function animatePetals(dt, now) {
  for (const pe of petals) {
    const a = pe.pts.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) {
      let y = a.getY(i) - dt * (0.35 + (i % 5) * 0.06);
      let x = a.getX(i) + Math.sin(now / 700 + i) * dt * 0.5;
      let z = a.getZ(i) + Math.cos(now / 900 + i * 1.7) * dt * 0.4 + dt * 0.15;
      if (y < 0.02) { y = pe.top + Math.random() * 2; x = pe.cx + (Math.random() - 0.5) * 6; z = pe.cz + (Math.random() - 0.5) * 6; }
      a.setXYZ(i, x, y, z);
    }
    a.needsUpdate = true;
  }
}

// ---- Grass tufts on the lawns (instanced; fewer on phones) ----
{
  const lawns = MAP.deco.filter((d) => d.color === 0x4a7a3a);
  const area = lawns.reduce((s, d) => s + (d.maxX - d.minX) * (d.maxZ - d.minZ), 0);
  const count = IS_TOUCH ? 2500 : 9000;
  const geo = new THREE.ConeGeometry(0.022, 0.2, 3);
  geo.translate(0, 0.1, 0);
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
    inst.setColorAt(n, col.setHSL(0.25 + rnd() * 0.06, 0.5, 0.16 + rnd() * 0.1));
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
  const len = l.w - 0.08, H = DOOR.height - 0.02;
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
  leaf.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; worldMeshes.push(o); } });
  pivot.add(leaf);
  scene.add(pivot);
  pivot.userData = { closed: angleOf(l.dir), open: angleOf(l.n), door: i };
  return pivot;
}));
function setDoor(i, open, sound = true) {
  if (!MAP.doors[i]) return;
  doorOpen[i] = open;
  MAP.doors[i].leaves.forEach((l, j) => Object.assign(doorBoxes[i][j], leafBox(l, open)));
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

// ================= Weapon viewmodels =================
const M = {
  dark: new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.5, metalness: 0.6 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.8 }),
  red: new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.6 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.25, metalness: 0.9 }),
  green: new THREE.MeshStandardMaterial({ color: 0x3f5a2a, roughness: 0.7 }),
};
const boxM = (w, h, d, mat, x = 0, y = 0, z = 0, rx = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.rotation.x = rx; return m;
};
const cylM = (r, len, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), mat);
  m.rotation.x = Math.PI / 2; m.position.set(x, y, z); return m;
};

// First-person hands: tactical glove + forearm running back out of view
M.glove = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.8 });
M.sleeve = new THREE.MeshStandardMaterial({ color: 0x6f7148, roughness: 0.9 });
M.cuff = new THREE.MeshStandardMaterial({ color: 0x2a2b22, roughness: 0.8 });
M.fur = new THREE.MeshStandardMaterial({ color: 0xf6ecdf, roughness: 1 });
M.furOrange = new THREE.MeshStandardMaterial({ color: 0xe0913f, roughness: 1 });
M.pad = new THREE.MeshStandardMaterial({ color: 0xf59fb6, roughness: 0.55 });
// Hands follow the chosen skin: soldier gloves or the anime girl's sailor uniform
function applyHandSkin(skin) {
  const f = skin === 'f';
  M.glove.color.setHex(f ? 0xf6d3bf : 0x5a4632);
  M.sleeve.color.setHex(f ? 0xf3f3f6 : 0x6f7148);
  M.cuff.color.setHex(f ? 0x1f2a55 : 0x2a2b22);
}
function arm(x, y, z, side = 1, yaw = 0.35, pitch = 0.25) {
  const a = new THREE.Group();
  a.add(boxM(0.075, 0.085, 0.11, M.glove));
  a.add(boxM(0.03, 0.035, 0.07, M.glove, -side * 0.045, 0.015, -0.025));
  a.add(boxM(0.095, 0.1, 0.06, M.cuff, 0, -0.01, 0.075));
  a.add(boxM(0.09, 0.095, 0.5, M.sleeve, 0, -0.015, 0.33));
  a.position.set(x, y, z);
  a.rotation.set(pitch, side * yaw, 0, 'YXZ');
  return a;
}

function buildViewmodel(w) {
  const g = new THREE.Group();
  const muzzle = new THREE.Object3D();
  switch (w) {
    case 'rifle':
      g.add(boxM(0.08, 0.1, 0.45, M.dark), cylM(0.018, 0.3, M.dark, 0, 0.02, -0.35),
        boxM(0.06, 0.14, 0.06, M.dark, 0, -0.1, 0.1, 0.3), boxM(0.05, 0.14, 0.07, M.red, 0, -0.1, -0.08),
        boxM(0.03, 0.03, 0.08, M.red, 0, 0.065, 0),
        arm(0.01, -0.1, 0.14, 1), arm(-0.015, -0.065, -0.26, -1, 0.6, 0.3));
      muzzle.position.set(0, 0.02, -0.52); break;
    case 'shotgun':
      g.add(boxM(0.09, 0.1, 0.38, M.dark), cylM(0.028, 0.5, M.dark, 0, 0.03, -0.42),
        boxM(0.07, 0.07, 0.26, M.wood, 0, -0.02, -0.3), boxM(0.07, 0.12, 0.25, M.wood, 0, -0.05, 0.27, 0.15),
        arm(0.01, -0.09, 0.16, 1), arm(-0.015, -0.065, -0.3, -1, 0.6, 0.3));
      muzzle.position.set(0, 0.03, -0.68); break;
    case 'sniper':
      g.add(boxM(0.08, 0.09, 0.5, M.green), cylM(0.016, 0.55, M.dark, 0, 0.02, -0.5),
        cylM(0.035, 0.26, M.dark, 0, 0.1, -0.02), boxM(0.07, 0.13, 0.22, M.green, 0, -0.04, 0.32, 0.15),
        boxM(0.05, 0.1, 0.05, M.dark, 0, -0.09, 0.08, 0.3),
        arm(0.01, -0.1, 0.12, 1), arm(-0.015, -0.06, -0.24, -1, 0.6, 0.3));
      muzzle.position.set(0, 0.02, -0.78); break;
    case 'pistol':
      g.add(boxM(0.05, 0.06, 0.2, M.dark, 0, 0.03, -0.04), boxM(0.045, 0.13, 0.06, M.dark, 0, -0.05, 0.03, 0.25),
        boxM(0.02, 0.02, 0.03, M.red, 0, 0.07, -0.12),
        arm(0.005, -0.075, 0.05, 1, 0.3), arm(-0.04, -0.09, 0.06, -1, 0.5, 0.2));
      muzzle.position.set(0, 0.03, -0.16); break;
    case 'knife': {
      const blade = boxM(0.012, 0.045, 0.24, M.steel, 0, 0, -0.14);
      g.add(blade, boxM(0.03, 0.04, 0.11, M.dark, 0, 0, 0.04), boxM(0.05, 0.06, 0.015, M.dark, 0, 0, -0.02),
        arm(0, -0.005, 0.05, 1, 0.2, 0.1));
      g.rotation.set(0.2, 0.3, -0.5);
      muzzle.position.set(0, 0, -0.3); break;
    }
    case 'paw': {
      // A fluffy tabby cat paw, palm up with pink toe beans; a knife pokes out between the toes
      const p = new THREE.Group();
      p.rotation.set(0.7, 0, -0.25);
      p.scale.setScalar(0.8);
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.074, 0.3, 14), M.fur);
      fore.rotation.x = Math.PI / 2; fore.position.set(0, -0.02, 0.14);
      p.add(fore);
      for (const z of [0.08, 0.18]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.013, 6, 18), M.furOrange);
        ring.position.set(0, -0.02, z); ring.scale.set(1.02, 1.02, 1.6);
        p.add(ring);
      }

      const palm = new THREE.Mesh(new THREE.SphereGeometry(0.092, 18, 14), M.fur);
      palm.scale.set(1.05, 0.62, 1.15); palm.position.set(0, 0, -0.04);
      const back = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), M.furOrange);
      back.scale.set(1.0, 0.45, 1.0); back.position.set(0, -0.025, -0.03);
      p.add(palm, back);
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 10), M.pad);
      pad.scale.set(1.35, 0.3, 1.05); pad.position.set(0, 0.05, -0.03);
      p.add(pad);
      for (let i = 0; i < 4; i++) {
        const x = -0.057 + i * 0.038, z = -0.128 + Math.abs(x) * 0.45;
        const toe = new THREE.Mesh(new THREE.SphereGeometry(0.031, 12, 10), M.fur);
        toe.scale.set(1, 0.8, 1.1); toe.position.set(x, 0.012, z);
        const bean = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), M.pad);
        bean.scale.set(1, 0.42, 1.15); bean.position.set(x, 0.036, z - 0.004);
        p.add(toe, bean);
      }
      const knife = new THREE.Group();
      knife.add(boxM(0.008, 0.032, 0.17, M.steel, 0, 0.02, -0.25), boxM(0.016, 0.02, 0.05, M.dark, 0, 0.018, -0.15));
      p.add(knife);
      g.add(p);
      g.userData.knife = knife;
      muzzle.position.set(0, 0.02, -0.36); break;
    }
    case 'grenade': {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), M.green);
      s.scale.y = 1.2;
      g.add(s, boxM(0.03, 0.04, 0.03, M.dark, 0, 0.075, 0), arm(0.005, -0.06, 0.04, 1, 0.3, 0.35));
      muzzle.position.set(0, 0, -0.1); break;
    }
  }
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}
const VM_POSE = {
  rifle: { hip: [0.22, -0.22, -0.55], ads: [0, -0.125, -0.42] },
  shotgun: { hip: [0.22, -0.23, -0.5], ads: [0, -0.15, -0.4] },
  sniper: { hip: [0.22, -0.22, -0.55], ads: [0, -0.2, -0.3] },
  pistol: { hip: [0.2, -0.2, -0.42], ads: [0, -0.1, -0.35] },
  knife: { hip: [0.25, -0.25, -0.42], ads: [0.25, -0.25, -0.42] },
  paw: { hip: [0.17, -0.15, -0.42], ads: [0.03, -0.12, -0.38] },
  grenade: { hip: [0.22, -0.22, -0.4], ads: [0.22, -0.22, -0.4] },
};
const viewmodels = {};
for (const w of WEAPON_ORDER) {
  viewmodels[w] = buildViewmodel(w);
  viewmodels[w].visible = false;
  camera.add(viewmodels[w]);
}
const flash = new THREE.Mesh(
  new THREE.SphereGeometry(0.05, 8, 8),
  new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95 }),
);
flash.visible = false;
const flashLight = new THREE.PointLight(0xffb347, 0, 8);
camera.add(flashLight);

// ================= Local player =================
const me = {
  id: null,
  pos: new THREE.Vector3(),
  vel: new THREE.Vector3(),
  yaw: 0, pitch: 0,
  onGround: false,
  hp: PLAYER.maxHp, alive: false, seq: 0,
  w: 'rifle', prevW: 'pistol',
  ammo: {}, reserve: {}, nades: 0,
  reloading: false, reloadEnd: 0, switchEnd: 0,
  lastFire: 0, recoil: 0, swing: 0, throwAnim: 0, team: null,
  stepAcc: 0, jumpQueued: false,
  crouch: false, crouchToggle: false, eyeH: PLAYER.eye,
  nadeAiming: false, quickFrom: null,
};
function refillAmmo() {
  for (const w of WEAPON_ORDER) {
    const d = WEAPONS[w];
    if (d.type === 'gun') { me.ammo[w] = d.mag; me.reserve[w] = d.reserve; }
  }
  me.nades = WEAPONS.grenade.count;
}
refillAmmo();

const keys = new Set();
let mouseDown = false, aiming = false, scoreboardOpen = false, playing = false;
let semiLatch = false; // semi-auto weapons fire once per click

// ================= Collision / movement =================
function physics(dt, controls) {
  const def = WEAPONS[me.w];
  let fwd = 0, side = 0, sprint = false, jump = false;
  const wantCrouch = controls && (keys.has('KeyC') || me.crouchToggle);
  if (controls) {
    fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) + touch.move.y;
    side = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + touch.move.x;
    sprint = (keys.has('ShiftLeft') || touch.sprint) && !aiming && fwd > 0 && !me.crouch;
    jump = keys.has('Space') || me.jumpQueued;
  }
  me.jumpQueued = false;
  if (jump && me.crouchToggle) me.crouchToggle = false; // jumping stands up
  const mag = Math.min(1, Math.hypot(fwd, side));
  const speed = PLAYER.speed * def.speedMul * (sprint ? 1.45 : 1) * (aiming ? 0.55 : 1)
    * (me.crouch ? CROUCH.speedMul : 1) * mag;
  const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  let wx = -sin * fwd + cos * side, wz = -cos * fwd - sin * side;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }

  stepPlayer(me, { wx, wz, speed, jump, crouch: wantCrouch }, dt, solids);
  if (me.pos.y < -30) { me.pos.set(...MAP.spawns[0]); me.vel.set(0, 0, 0); }

  // Own footsteps
  const hs = Math.hypot(me.vel.x, me.vel.z);
  if (me.onGround && hs > 2 && !me.crouch) {
    me.stepAcc += hs * dt;
    if (me.stepAcc > 2.3) { me.stepAcc = 0; play('step', { vol: 0.3 }); }
  }
}

// ================= Remote players =================
const remotes = new Map();
let clockOffset = null; // localTime - serverTime (smoothed, biased to the smallest delay)

const colorFor = (id) => new THREE.Color().setHSL(((id * 0.61803) % 1), 0.65, 0.5);
const TEAM_COLOR = [0x3b82f6, 0xef4444];
const TEAM_CSS = ['#60a5fa', '#f87171'];
const TEAM_NAME = ['Дом', 'Улица'];
function nameSprite(text, isBot, team) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 30px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.45)';
  const w = g.measureText(text).width + 24;
  g.fillRect(128 - w / 2, 12, w, 40);
  g.fillStyle = team !== undefined ? TEAM_CSS[team] : isBot ? '#ff8a80' : '#fff'; g.fillText(text, 128, 33);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  s.scale.set(1.6, 0.4, 1);
  s.position.y = 2.25;
  s.renderOrder = 10;
  return s;
}
function remoteGun(w) {
  switch (w) {
    case 'rifle': return boxM(0.08, 0.1, 0.6, M.dark, 0.25, 0, -0.35);
    case 'shotgun': return boxM(0.09, 0.1, 0.7, M.wood, 0.25, 0, -0.38);
    case 'sniper': return boxM(0.08, 0.1, 0.95, M.green, 0.25, 0, -0.45);
    case 'pistol': return boxM(0.06, 0.12, 0.25, M.dark, 0.25, 0, -0.3);
    case 'knife': return boxM(0.02, 0.05, 0.3, M.steel, 0.25, 0, -0.3);
    case 'paw': {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), M.fur);
      s.scale.set(1, 0.7, 1.2); s.position.set(0.25, 0, -0.32);
      const pd = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), M.pad);
      pd.position.set(0, 0.06, -0.02); pd.scale.set(1.2, 0.4, 1);
      s.add(pd);
      return s;
    }
    default: { const s = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), M.green); s.position.set(0.25, 0, -0.3); return s; }
  }
}
// Menacing soldier: dark plate armour, spiked pauldrons, a skull mask with glowing
// red eyes and horns, plus a glowing accent stripe in the player's own colour.
const RM = {
  armor: new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.5, metalness: 0.55 }),
  cloth: new THREE.MeshStandardMaterial({ color: 0x24201c, roughness: 0.95 }),
  helmet: new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.35, metalness: 0.4 }),
  bone: new THREE.MeshStandardMaterial({ color: 0xd6cfbf, roughness: 0.7 }),
  eye: new THREE.MeshBasicMaterial({ color: 0xff2a14 }),
  spike: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.25, metalness: 0.9 }),
  horn: new THREE.MeshStandardMaterial({ color: 0x15110e, roughness: 0.6 }),
};
const spikeGeo = new THREE.ConeGeometry(0.035, 0.17, 6);
const hornGeo = new THREE.ConeGeometry(0.045, 0.24, 8);
const eyeGeo = new THREE.SphereGeometry(0.032, 8, 6);
function limb(from, to, t, mat) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  const m = new THREE.Mesh(new THREE.BoxGeometry(t, t, a.distanceTo(b)), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize());
  return m;
}
// Anime-style girl: big sparkly eyes, long twin-tailed hair, sailor uniform, pleated skirt
const AM = {
  skin: new THREE.MeshStandardMaterial({ color: 0xf8d9c6, roughness: 0.65 }),
  shirt: new THREE.MeshStandardMaterial({ color: 0xf4f4f7, roughness: 0.8 }),
  navy: new THREE.MeshStandardMaterial({ color: 0x1f2a55, roughness: 0.8 }),
  skirt: new THREE.MeshStandardMaterial({ color: 0x24305f, roughness: 0.85, flatShading: true }),
  bow: new THREE.MeshStandardMaterial({ color: 0xd61f3c, roughness: 0.5 }),
  sock: new THREE.MeshStandardMaterial({ color: 0x16161c, roughness: 0.7 }),
  shoe: new THREE.MeshStandardMaterial({ color: 0x3a2116, roughness: 0.4 }),
  white: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  blush: new THREE.MeshBasicMaterial({ color: 0xff9db0, transparent: true, opacity: 0.6 }),
  mouth: new THREE.MeshBasicMaterial({ color: 0xa8324a }),
};
function buildGirl(rig, hairColor) {
  const hair = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.45 });
  const iris = new THREE.MeshBasicMaterial({ color: hairColor.clone().multiplyScalar(0.75) });
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * 0.1, 0.9, 0);
    hip.add(boxM(0.13, 0.46, 0.14, AM.skin, 0, -0.23, 0));
    const knee = new THREE.Group(); knee.position.y = -0.46;
    knee.add(boxM(0.125, 0.4, 0.135, AM.sock, 0, -0.19, 0), boxM(0.13, 0.09, 0.25, AM.shoe, 0, -0.41, -0.04));
    hip.add(knee);
    rig.add(hip);
    legs.push({ hip, knee });
  }
  const torso = new THREE.Group(); torso.position.y = 0.9;
  rig.add(torso);
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.33, 0.3, 14), AM.skirt);
  skirt.position.y = 0.0;
  torso.add(skirt);
  torso.add(boxM(0.33, 0.12, 0.21, AM.shirt, 0, 0.18, 0));
  torso.add(boxM(0.37, 0.34, 0.23, AM.shirt, 0, 0.38, 0));                // blouse
  torso.add(boxM(0.39, 0.05, 0.25, AM.navy, 0, 0.56, 0));                 // sailor collar
  torso.add(boxM(0.34, 0.2, 0.03, AM.navy, 0, 0.46, 0.125));              // collar flap at the back
  torso.add(boxM(0.36, 0.025, 0.035, AM.shirt, 0, 0.5, 0.14));            // white stripe on the flap
  for (const s of [-1, 1]) {
    const b = boxM(0.09, 0.06, 0.03, AM.bow, s * 0.05, 0.47, -0.125);
    b.rotation.z = s * 0.4; torso.add(b);
  }
  torso.add(boxM(0.03, 0.12, 0.02, AM.bow, 0, 0.39, -0.125));
  torso.add(cylM(0.045, 0.08, AM.skin, 0, 0.62, 0).rotateX(Math.PI / 2));
  const head = new THREE.Group(); head.position.y = 0.8;
  torso.add(head);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 16), AM.skin);
  face.scale.set(1, 1.04, 0.96);
  head.add(face);
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.SphereGeometry(0.046, 14, 10), AM.white);
    w.scale.set(0.95, 1.3, 0.3); w.position.set(s * 0.062, -0.005, -0.142);
    const ir = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 10), iris);
    ir.scale.set(0.95, 1.35, 0.3); ir.position.set(s * 0.062, -0.012, -0.152);
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), AM.white);
    hl.position.set(s * 0.062 + 0.012, 0.012, -0.162);
    const lash = boxM(0.07, 0.012, 0.02, AM.sock, s * 0.064, 0.055, -0.15);
    lash.rotation.z = -s * 0.18;
    const bl = new THREE.Mesh(new THREE.CircleGeometry(0.022, 10), AM.blush);
    bl.scale.set(1.5, 0.7, 1); bl.position.set(s * 0.095, -0.065, -0.142); bl.rotation.y = Math.PI + s * 0.5;
    head.add(w, ir, hl, lash, bl);
  }
  head.add(boxM(0.025, 0.008, 0.01, AM.mouth, 0, -0.085, -0.153));
  // Hair: cap down to the brows (bangs), long back, side locks, twin tails and an ahoge
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.178, 22, 14, 0, Math.PI * 2, 0, 1.32), hair);
  cap.position.set(0, 0.012, 0.008);
  cap.rotation.x = -0.12;
  head.add(cap);
  const backH = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.75), hair);
  backH.position.set(0, -0.03, 0.035); backH.scale.set(1.02, 1.15, 0.98); backH.rotation.x = 0.9;
  head.add(backH);
  head.add(boxM(0.27, 0.42, 0.06, hair, 0, -0.26, 0.11));
  for (let i = 0; i < 5; i++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.1, 6), hair);
    c.rotation.x = Math.PI - 0.25; c.position.set(-0.1 + i * 0.05, 0.06 - Math.abs(i - 2) * 0.012, -0.152);
    head.add(c);
  }
  for (const s of [-1, 1]) {
    const lock = boxM(0.04, 0.24, 0.05, hair, s * 0.15, -0.1, -0.08);
    lock.rotation.z = s * 0.08;
    const tie = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), AM.bow);
    tie.position.set(s * 0.17, 0.11, 0.05);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.015, 0.75, 10), hair);
    tail.position.set(s * 0.24, -0.25, 0.08); tail.rotation.z = s * 0.2;
    head.add(lock, tie, tail);
  }
  const ahoge = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.12, 5), hair);
  ahoge.position.set(0.02, 0.2, -0.02); ahoge.rotation.set(-0.5, 0, -0.4);
  head.add(ahoge);
  return { legs, torso };
}

function makeRemote(id, name, isBot, skin = 'm', team) {
  const group = new THREE.Group();
  const rig = new THREE.Group(); // falls over on death
  group.add(rig);
  const col = team !== undefined ? new THREE.Color(TEAM_COLOR[team]) : colorFor(id);
  const accent = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.8 });
  if (skin === 'f') return finishRemote(id, name, isBot, team, skin, group, rig, buildGirl(rig, col.clone().lerp(new THREE.Color(0xffffff), 0.25)), AM.shirt, AM.skin);

  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * 0.14, 0.9, 0);
    hip.add(boxM(0.17, 0.5, 0.2, RM.cloth, 0, -0.25, 0));
    const knee = new THREE.Group(); knee.position.y = -0.48;
    knee.add(boxM(0.16, 0.42, 0.19, RM.armor, 0, -0.2, 0), boxM(0.18, 0.1, 0.3, RM.armor, 0, -0.4, -0.05));
    knee.add(boxM(0.17, 0.12, 0.04, RM.armor, 0, -0.02, -0.11)); // knee guard
    hip.add(knee);
    rig.add(hip);
    legs.push({ hip, knee });
  }

  const torso = new THREE.Group(); torso.position.y = 0.9;
  rig.add(torso);
  torso.add(boxM(0.5, 0.64, 0.3, RM.armor, 0, 0.33, 0));            // chest plate
  torso.add(boxM(0.36, 0.05, 0.02, accent, 0, 0.47, -0.16));          // glowing stripe
  torso.add(boxM(0.06, 0.3, 0.02, accent, 0, 0.27, -0.16));
  torso.add(boxM(0.46, 0.13, 0.27, RM.cloth, 0, 0, 0));              // belt
  for (const s of [-1, 1]) {
    torso.add(boxM(0.2, 0.13, 0.28, RM.armor, s * 0.34, 0.62, 0));    // pauldron
    for (const z of [-0.07, 0.07]) {
      const sp = new THREE.Mesh(spikeGeo, RM.spike);
      sp.position.set(s * 0.38, 0.76, z);
      sp.rotation.z = -s * 0.35;
      torso.add(sp);
    }
  }
  const head = new THREE.Group(); head.position.y = 0.72;
  torso.add(head);
  head.add(boxM(0.3, 0.32, 0.3, RM.helmet, 0, 0.04, 0));
  head.add(boxM(0.24, 0.2, 0.04, RM.bone, 0, 0.0, -0.155));          // skull face plate
  head.add(boxM(0.08, 0.04, 0.02, RM.horn, 0, -0.06, -0.18));        // teeth slit
  head.add(cylM(0.055, 0.08, RM.armor, 0, -0.1, -0.2));             // respirator
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(eyeGeo, RM.eye);
    e.position.set(s * 0.06, 0.04, -0.175);
    e.scale.set(1.3, 0.7, 0.5);
    const h = new THREE.Mesh(hornGeo, RM.horn);
    h.position.set(s * 0.13, 0.25, 0);
    h.rotation.set(-0.3, 0, -s * 0.55);
    head.add(e, h);
  }

  return finishRemote(id, name, isBot, team, skin, group, rig, { legs, torso }, RM.armor, RM.cloth);
}
function finishRemote(id, name, isBot, team, skin, group, rig, { legs, torso }, armMat, handMat) {
  const aim = new THREE.Group(); aim.position.y = 1.42;
  rig.add(aim);
  const guns = {};
  for (const w of WEAPON_ORDER) { guns[w] = remoteGun(w); guns[w].visible = false; aim.add(guns[w]); }
  const thin = skin === 'f' ? 0.8 : 1;
  aim.add(limb([0.3 * thin, 0.1, 0.02], [0.25, -0.03, -0.18], 0.12 * thin, armMat));   // right arm
  aim.add(limb([-0.3 * thin, 0.1, 0.02], [0.18, -0.02, -0.42], 0.11 * thin, armMat));  // left arm
  aim.add(boxM(0.09 * thin, 0.09 * thin, 0.1, handMat, 0.25, -0.03, -0.2), boxM(0.09 * thin, 0.09 * thin, 0.1, handMat, 0.19, -0.02, -0.44));

  rig.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial) o.castShadow = true; });
  const tag = nameSprite(isBot ? `${name} · BOT` : name, isBot, team);
  group.add(tag);
  group.visible = false;
  scene.add(group);
  const r = {
    group, rig, torso, aim, legs, tag, guns, name, isBot, team, skin, buf: [], w: null, alive: true, crouch: false,
    stepAcc: 0, walk: 0, crouchK: 0, deadT: 0, last: new THREE.Vector3(),
  };
  remotes.set(id, r);
  return r;
}
// Walk cycle, crouch pose and death fall
function animateRemote(r, dt, speed) {
  r.crouchK += ((r.crouch ? 1 : 0) - r.crouchK) * Math.min(1, dt * 12);
  const ck = r.crouchK;
  const amp = Math.min(1, speed / 5) * (1 - ck * 0.6);
  r.walk += dt * (2 + speed * 1.6);
  const drop = ck * 0.54;
  r.torso.position.y = 0.9 - drop;
  r.aim.position.y = 1.42 - drop;
  r.tag.position.y = 2.25 - drop;
  r.legs.forEach((l, i) => {
    const ph = Math.sin(r.walk + i * Math.PI) * amp;
    l.hip.position.y = 0.9 - drop;
    l.hip.rotation.x = ph * 0.6 - ck * 1.25;
    l.knee.rotation.x = Math.max(0, -ph) * 0.9 + ck * 2.0;
  });
  if (!r.alive) {
    r.deadT += dt;
    const k = Math.min(1, r.deadT / 0.5);
    r.rig.rotation.x = k * k * Math.PI / 2;
    r.rig.position.y = r.deadT > 2 ? -(r.deadT - 2) * 0.5 : 0;
    r.tag.visible = false;
  } else {
    r.rig.rotation.x = 0; r.rig.position.y = 0; r.tag.visible = true;
  }
}
function removeRemote(id) {
  const r = remotes.get(id);
  if (r) { scene.remove(r.group); remotes.delete(id); }
}
const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
let teamMode = false, teamScore = [0, 0];
let timeLeft = null;         // seconds left in the round; negative during the results break
let endShown = false;
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// Interpolate the remote's buffered snapshots at render time rt
function sampleRemote(r, rt) {
  const b = r.buf;
  if (!b.length) return null;
  if (rt <= b[0].ts) return b[0];
  for (let i = b.length - 1; i > 0; i--) {
    const a = b[i - 1], c = b[i];
    if (a.ts <= rt && rt <= c.ts) {
      const k = (rt - a.ts) / Math.max(1, c.ts - a.ts);
      return {
        p: [a.p[0] + (c.p[0] - a.p[0]) * k, a.p[1] + (c.p[1] - a.p[1]) * k, a.p[2] + (c.p[2] - a.p[2]) * k],
        y: lerpAngle(a.y, c.y, k), pi: a.pi + (c.pi - a.pi) * k,
      };
    }
  }
  // Newer than the latest snapshot: extrapolate briefly, then hold
  const last = b[b.length - 1], prev = b[b.length - 2];
  if (!prev) return last;
  const ex = Math.min(rt - last.ts, 100) / Math.max(1, last.ts - prev.ts);
  return { p: last.p.map((v, i) => v + (v - prev.p[i]) * ex), y: last.y, pi: last.pi };
}

// ================= Effects =================
const fx = [];
function tracer(from, to, color = 0xffe08a, life = 0.08) {
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  scene.add(line);
  fx.push({ obj: line, t: life, max: life });
  const spark = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffcc66, transparent: true }));
  spark.position.copy(to);
  scene.add(spark);
  fx.push({ obj: spark, t: 0.15, max: 0.15 });
}
function explosionFx(p) {
  const s = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9 }));
  s.position.fromArray(p);
  scene.add(s);
  fx.push({ obj: s, t: 0.45, max: 0.45, grow: 9 });
  const light = new THREE.PointLight(0xffa040, 30, 20);
  light.position.fromArray(p);
  scene.add(light);
  fx.push({ obj: light, t: 0.3, max: 0.3, light: true });
}
// Knives thrown by the paw: fly in a shallow arc, stick into walls
const knifeObjs = new Map();   // server id -> knife
const localKnives = new Map(); // my token -> knife until the server confirms it
let knifeToken = 1;
function addKnife(p, v) {
  const g = new THREE.Group();
  g.add(boxM(0.012, 0.04, 0.22, M.steel, 0, 0, 0.09), boxM(0.022, 0.03, 0.1, M.dark, 0, 0, -0.07), boxM(0.05, 0.012, 0.02, M.dark, 0, 0, -0.02));
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.position.fromArray(p);
  scene.add(g);
  return { obj: g, p: p.slice(), v: v.slice(), born: performance.now(), stuck: 0, spin: 0 };
}
function dropKnife(k) { scene.remove(k.obj); }
const tmpLook = new THREE.Vector3();
function stepKnives(dt) {
  const g = WEAPONS.paw.gravity, now = performance.now();
  for (const map of [knifeObjs, localKnives]) {
    for (const [id, k] of map) {
      if (k.stuck) {
        if (now > k.stuck) { dropKnife(k); map.delete(id); }
        continue;
      }
      k.p[0] += k.v[0] * dt; k.p[1] += k.v[1] * dt - 0.5 * g * dt * dt; k.p[2] += k.v[2] * dt;
      k.v[1] -= g * dt;
      k.obj.position.fromArray(k.p);
      // stop at walls right away; the server's 'kx' puts it at the exact spot
      if (solids.some((b) => k.p[0] > b.minX && k.p[0] < b.maxX && k.p[1] > b.minY && k.p[1] < b.maxY && k.p[2] > b.minZ && k.p[2] < b.maxZ)) {
        k.stuck = now + 6000;
        continue;
      }
      k.obj.lookAt(tmpLook.set(k.p[0] + k.v[0], k.p[1] + k.v[1], k.p[2] + k.v[2]));
      k.spin += dt * 25;
      k.obj.rotateZ(k.spin);
      if (now - k.born > 3500) { dropKnife(k); map.delete(id); }
    }
  }
}

function updateFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.t -= dt;
    const k = Math.max(0, f.t / f.max);
    if (f.light) f.obj.intensity = 30 * k;
    else {
      f.obj.material.opacity = k * 0.9;
      if (f.grow) f.obj.scale.setScalar(1 + (1 - k) * f.grow);
    }
    if (f.t <= 0) {
      scene.remove(f.obj);
      f.obj.geometry?.dispose(); f.obj.material?.dispose?.();
      fx.splice(i, 1);
    }
  }
}
let shake = 0;

// Grenades in flight: simulated locally with the same physics as the server
// (so bounces look smooth), corrected from snapshots if they drift apart.
const nadeObjs = new Map();   // server id -> { mesh, p, v }
const localNades = new Map(); // my throw token -> same, until the server confirms it
const nadeGeo = new THREE.SphereGeometry(0.1, 10, 8);
let nadeToken = 1;
function addNade(p, v) {
  const mesh = new THREE.Mesh(nadeGeo, M.green);
  mesh.castShadow = true;
  mesh.position.fromArray(p);
  scene.add(mesh);
  return { mesh, p: p.slice(), v: v.slice(), born: performance.now(), lastBounce: 0 };
}
function dropNade(n) { scene.remove(n.mesh); }
function stepNades(dt) {
  const now = performance.now();
  const sub = 4;
  for (const n of [...nadeObjs.values(), ...localNades.values()]) {
    let impact = 0;
    for (let i = 0; i < sub; i++) impact = Math.max(impact, stepNade(n, dt / sub, solids));
    if (impact > 2.5 && now - n.lastBounce > 120) {
      n.lastBounce = now;
      play('bounce', { at: n.p, vol: Math.min(1, impact / 12), rate: 0.9 + Math.random() * 0.2, maxDist: 40 });
    }
    n.mesh.position.fromArray(n.p);
    n.mesh.rotation.x += dt * 8;
  }
  for (const [k, n] of localNades) if (now - n.born > 3000) { dropNade(n); localNades.delete(k); }
}
function syncNades(list) {
  const seen = new Set();
  for (const s of list) {
    seen.add(s.id);
    let n = nadeObjs.get(s.id);
    if (!n) { n = addNade(s.p, s.v || [0, 0, 0]); nadeObjs.set(s.id, n); continue; }
    const err = Math.hypot(n.p[0] - s.p[0], n.p[1] - s.p[1], n.p[2] - s.p[2]);
    if (err > 0.8 && s.v) { n.p = s.p.slice(); n.v = s.v.slice(); }
  }
  for (const [id, n] of nadeObjs) {
    if (!seen.has(id) && performance.now() - n.born > 500) { dropNade(n); nadeObjs.delete(id); }
  }
}

// Throw preview: the arc the grenade will follow and where it lands
const arcPts = 90;
const arcLine = new THREE.Line(
  new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(arcPts * 3), 3)),
  new THREE.LineDashedMaterial({ color: 0xffe066, dashSize: 0.25, gapSize: 0.15, transparent: true, opacity: 0.9 }),
);
arcLine.frustumCulled = false;
arcLine.visible = false;
const arcMarker = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.4, 24), new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
arcMarker.rotation.x = -Math.PI / 2;
arcMarker.visible = false;
const arcDots = new THREE.Points(arcLine.geometry, new THREE.PointsMaterial({ color: 0xfff2a8, size: 5, sizeAttenuation: false }));
arcDots.frustumCulled = false;
arcDots.visible = false;
scene.add(arcLine, arcMarker, arcDots);
function updateArc(show) {
  arcLine.visible = arcMarker.visible = arcDots.visible = show;
  if (!show) return;
  const { o, v } = nadeLaunch();
  const n = { p: o, v };
  const pos = arcLine.geometry.attributes.position;
  let i = 0, landed = false;
  pos.setXYZ(i++, n.p[0], n.p[1], n.p[2]);
  for (let step = 0; step < 66 && i < arcPts; step++) {
    let impact = 0;
    for (let s = 0; s < 4; s++) impact = Math.max(impact, stepNade(n, 1 / 120, solids));
    pos.setXYZ(i++, n.p[0], n.p[1], n.p[2]);
    if (impact > 0.5 && !landed) {
      landed = true;
      arcMarker.position.set(n.p[0], n.p[1] - 0.08, n.p[2]);
      break;
    }
  }
  if (!landed) arcMarker.position.set(n.p[0], n.p[1], n.p[2]);
  for (let j = i; j < arcPts; j++) pos.setXYZ(j, n.p[0], n.p[1], n.p[2]);
  pos.needsUpdate = true;
  arcLine.geometry.computeBoundingSphere();
  arcLine.computeLineDistances();
}

// ================= Pickups =================
const pickupMeshes = MAP.pickups.map((pk) => {
  const g = new THREE.Group();
  if (pk.type === 'ammo') {
    g.add(boxM(0.7, 0.4, 0.45, new THREE.MeshStandardMaterial({ color: 0x3d4f2a, roughness: 0.7 })));
    g.add(boxM(0.72, 0.08, 0.47, new THREE.MeshStandardMaterial({ color: 0xe0b020, emissive: 0x6a4a00 })));
  } else {
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 });
    const red = new THREE.MeshStandardMaterial({ color: 0xe11d2a, emissive: 0x700000 });
    g.add(boxM(0.55, 0.4, 0.4, white), boxM(0.3, 0.1, 0.42, red), boxM(0.1, 0.3, 0.42, red));
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.position.set(pk.p[0], pk.p[1] + 0.5, pk.p[2]);
  g.userData.base = pk.p[1] + 0.5;
  scene.add(g);
  return g;
});
function animatePickups(now) {
  for (const [i, g] of pickupMeshes.entries()) {
    g.rotation.y = now / 900 + i;
    g.position.y = g.userData.base + Math.sin(now / 400 + i) * 0.08;
  }
}
let toastTimer = null;
function toast(text) {
  ui.toast.textContent = text;
  ui.toast.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.style.opacity = 0; }, 1600);
}

let hitTimer = 0;
function showHitmarker(head) {
  ui.hit.classList.toggle('head', head);
  ui.hit.style.transition = 'none';
  ui.hit.style.opacity = 1;
  hitTimer = 0.12;
}
function killfeed(html) {
  const el = document.createElement('div');
  el.className = 'kf';
  el.innerHTML = html;
  ui.feed.prepend(el);
  setTimeout(() => el.remove(), 5000);
  while (ui.feed.children.length > 6) ui.feed.lastChild.remove();
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function nameOf(id) {
  if (id === me.id) return `<span class="me">${esc(myName)}</span>`;
  const r = remotes.get(id);
  if (teamMode && r && r.team !== undefined) return `<span style="color:${TEAM_CSS[r.team]}">${esc(r.name)}</span>`;
  return esc(r?.name ?? '???');
}
function flashScreen(el, opacity, fade) {
  el.style.transition = 'none';
  el.style.opacity = opacity;
  requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = `opacity ${fade}s`; el.style.opacity = 0; }));
}
const posOf = (id) => {
  if (id === me.id) return [me.pos.x, me.pos.y + 1, me.pos.z];
  const r = remotes.get(id);
  return r ? [r.group.position.x, r.group.position.y + 1, r.group.position.z] : null;
};

// ================= Networking =================
let ws = null, myName = '', lastSnap = [], lastSend = 0, rtt = 0, lastPing = 0;

function connect() {
  myName = ui.name.value.trim().slice(0, 16) || 'Player';
  localStorage.setItem('arena-name', myName);
  ui.status.textContent = 'Подключение… (бесплатный сервер может просыпаться до минуты)';
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = new URL(new URLSearchParams(location.search).get('server') || SERVER_URL || `${proto}://${location.host}`);
  url.searchParams.set('mode', choice.mode);
  applyHandSkin(choice.skin);
  ws = new WebSocket(url.toString());
  ws.onopen = () => {
    ws.send(JSON.stringify({ t: 'join', name: myName, skin: choice.skin, team: choice.team }));
    ui.status.textContent = '';
  };
  ws.onclose = () => {
    ui.status.textContent = 'Соединение потеряно. Обновите страницу.';
    showMenu();
    ui.play.style.display = 'none';
  };
  ws.onerror = () => { ui.status.textContent = 'Не удалось подключиться к серверу'; };
  ws.onmessage = (ev) => onMessage(JSON.parse(ev.data));
}
const sendMsg = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      me.id = m.id;
      teamMode = m.mode === 'tdm';
      me.team = teamMode ? m.team : null;
      (m.pk || []).forEach((a, i) => { if (pickupMeshes[i]) pickupMeshes[i].visible = !!a; });
      (m.dr || []).forEach((o, i) => setDoor(i, !!o, false));
      for (const b of pendingBots.splice(0)) sendMsg(b);
      ui.setup.style.display = 'none';
      ui.sub.textContent = teamMode ? `Команда на команду · вы играете за «${TEAM_NAME[me.team]}»` : 'Все против всех';
      if (teamMode) {
        ui.center.innerHTML = me.team === 0
          ? `<span style="color:${TEAM_CSS[0]}">Команда «Дом»</span><br><span style="font-size:17px;opacity:.85">Защищайте виллу от команды с улицы</span>`
          : `<span style="color:${TEAM_CSS[1]}">Команда «Улица»</span><br><span style="font-size:17px;opacity:.85">Прорвитесь за забор и захватите виллу</span>`;
        setTimeout(() => { if (me.alive) ui.center.textContent = ''; }, 4000);
      }
      break;
    case 'door': setDoor(m.i, !!m.o); break;
    case 'end': showEndScreen(m); break;
    case 'round':
      hideEndScreen();
      (m.pk || []).forEach((a, i) => { if (pickupMeshes[i]) pickupMeshes[i].visible = !!a; });
      for (const [id, k] of knifeObjs) { dropKnife(k); knifeObjs.delete(id); }
      killfeed('<span style="opacity:.85">Новый раунд!</span>');
      break;
    case 'kf': {
      const mine = m.id === me.id && localKnives.get(m.k);
      if (mine) { localKnives.delete(m.k); knifeObjs.set(m.n, mine); break; }
      if (!knifeObjs.has(m.n) && m.p && m.v) knifeObjs.set(m.n, addKnife(m.p, m.v));
      play('knife_swing', { at: m.p, vol: 0.8, rate: 1.35 });
      break;
    }
    case 'kx': {
      const k = knifeObjs.get(m.n);
      if (!k) break;
      k.p = m.p.slice();
      k.obj.position.fromArray(m.p);
      if (m.s) {
        k.stuck = performance.now() + 6000;
        play('bounce', { at: m.p, vol: 0.6, rate: 1.8, maxDist: 30 });
      } else { dropKnife(k); knifeObjs.delete(m.n); }
      break;
    }
    case 'pk': if (pickupMeshes[m.i]) pickupMeshes[m.i].visible = !!m.a; break;
    case 'pickup':
      play('pickup', { vol: 0.8 });
      if (m.kind === 'ammo') {
        for (const w of WEAPON_ORDER) if (WEAPONS[w].type === 'gun') me.reserve[w] = WEAPONS[w].reserve;
        me.nades = m.g;
        toast('+ Патроны и граната');
      } else {
        me.hp = m.hp;
        toast('+50 здоровья');
      }
      break;
    case 'pong': {
      const sample = performance.now() - m.c;
      rtt = rtt ? rtt * 0.8 + sample * 0.2 : sample;
      break;
    }
    case 'spawn':
      if (m.id === me.id) {
        hideEndScreen();
        me.pos.fromArray(m.p);
        me.vel.set(0, 0, 0);
        me.yaw = m.yaw; me.pitch = 0;
        me.hp = PLAYER.maxHp; me.alive = true; me.seq = m.seq;
        me.reloading = false; me.w = 'rifle'; me.prevW = 'pistol';
        me.crouch = false; me.crouchToggle = false; me.nadeAiming = false; me.quickFrom = null;
        refillAmmo();
        ui.center.textContent = '';
      } else {
        const r = remotes.get(m.id);
        if (r) r.buf = []; // teleport: don't interpolate across the map
      }
      break;

    case 'snap': {
      const off = performance.now() - m.ts;
      clockOffset = clockOffset === null || off < clockOffset ? off : clockOffset + (off - clockOffset) * 0.02;
      lastSnap = m.players;
      if (m.sc) teamScore = m.sc;
      if (Number.isFinite(m.tl)) timeLeft = m.tl;
      const seen = new Set();
      for (const p of m.players) {
        seen.add(p.id);
        if (p.id === me.id) { me.hp = p.hp; me.nades = p.g; continue; }
        const r = remotes.get(p.id) || makeRemote(p.id, p.n, !!p.b, p.s || 'm', p.tm);
        if (p.a !== r.alive) r.deadT = 0;
        r.alive = p.a;
        r.w = p.w;
        r.crouch = !!p.c;
        if (p.a) {
          r.buf.push({ ts: m.ts, p: p.p, y: p.y, pi: p.pi });
          if (r.buf.length > 30) r.buf.shift();
        }
      }
      for (const id of remotes.keys()) if (!seen.has(id)) removeRemote(id);
      syncNades(m.nades || []);
      break;
    }

    case 'leave': removeRemote(m.id); break;

    case 'shot': {
      const from = new THREE.Vector3().fromArray(m.o);
      from.y -= 0.25;
      const sniper = m.w === 'sniper';
      for (const e of m.e) tracer(from, new THREE.Vector3().fromArray(e), sniper ? 0xffffff : 0xffe08a, sniper ? 0.25 : 0.08);
      play(m.w, { at: m.o, vol: 0.9, maxDist: 150 });
      break;
    }
    case 'swing': { const p = posOf(m.id); if (p) play('knife_swing', { at: p, vol: 0.7 }); break; }
    case 'throw': {
      const mine = m.id === me.id && localNades.get(m.k);
      if (mine) { localNades.delete(m.k); nadeObjs.set(m.n, mine); break; }
      if (!nadeObjs.has(m.n) && m.p && m.v) nadeObjs.set(m.n, addNade(m.p, m.v));
      if (m.id !== me.id) { const p = posOf(m.id); if (p) play('pin', { at: p, vol: 0.7 }); }
      break;
    }
    case 'boom': {
      const n = nadeObjs.get(m.n);
      if (n) { dropNade(n); nadeObjs.delete(m.n); }
      explosionFx(m.p);
      play('explosion', { at: m.p, vol: 1.4, maxDist: 200 });
      const d = me.pos.distanceTo(new THREE.Vector3().fromArray(m.p));
      shake = Math.max(shake, Math.max(0, 1 - d / 18));
      if (d < 8) flashScreen(ui.flash, 0.5 * (1 - d / 8), 0.6);
      break;
    }

    case 'hit':
      if (m.by === me.id && m.target !== me.id) {
        showHitmarker(m.head);
        play(m.w === 'knife' || m.w === 'paw' ? 'knife_hit' : m.head ? 'headshot' : 'hit', { vol: 0.7 });
      }
      if (m.target === me.id) {
        me.hp = m.hp;
        flashScreen(ui.dmg, 1, 0.5);
        play(m.w === 'knife' || m.w === 'paw' ? 'knife_hit' : 'hit', { vol: 0.9 });
      }
      break;

    case 'kill': {
      const wn = WEAPONS[m.w]?.name ?? '';
      killfeed(`${nameOf(m.killer)}<span class="wpn">${esc(wn)}${m.head ? ' ✦' : ''}</span>${nameOf(m.victim)}`);
      const vr = remotes.get(m.victim);
      if (vr && vr.alive) { vr.alive = false; vr.deadT = 0; }
      if (m.victim === me.id) {
        me.alive = false; me.hp = 0; aiming = false; me.nadeAiming = false;
        const who = m.killer === me.id ? 'Вы подорвали себя' : `Вас убил ${nameOf(m.killer)}`;
        ui.center.innerHTML = `${who}<br><span style="font-size:17px;opacity:.8">Возрождение через 3 сек…</span>`;
      } else if (m.killer === me.id) {
        ui.center.innerHTML = `Вы убили ${nameOf(m.victim)}${m.head ? (m.w === 'knife' ? ' — в спину!' : ' — в голову!') : ''}`
          + (m.w === 'paw' ? ' 🐾' : '');
        setTimeout(() => { if (me.alive) ui.center.textContent = ''; }, 1500);
      }
      break;
    }
    case 'chat': killfeed(`<span style="opacity:.7">${esc(m.text)}</span>`); break;
  }
}

function netTick(now) {
  if (!ws || ws.readyState !== 1) return;
  if (now - lastPing > 2000) { lastPing = now; sendMsg({ t: 'ping', c: now, rtt: Math.round(rtt) }); }
  if (!me.alive || now - lastSend < NET.sendMs) return;
  lastSend = now;
  const r = (v) => Math.round(v * 100) / 100;
  const na = WEAPON_ORDER.some((w) => WEAPONS[w].type === 'gun' && me.reserve[w] < WEAPONS[w].reserve);
  sendMsg({
    t: 'state', seq: me.seq, p: [r(me.pos.x), r(me.pos.y), r(me.pos.z)], yaw: r(me.yaw), pitch: r(me.pitch), w: me.w,
    c: me.crouch ? 1 : 0, na: na ? 1 : 0,
  });
}

// ================= Weapons =================
const raycaster = new THREE.Raycaster();
raycaster.camera = camera;
const tmpV = new THREE.Vector3(), tmpO = new THREE.Vector3();

const canAct = (now) => me.alive && playing && now >= me.switchEnd && !me.reloading;

function switchTo(w) {
  if (!WEAPONS[w] || w === me.w || !me.alive) return;
  if (w === 'grenade' && me.nades <= 0) return;
  me.prevW = me.w;
  me.w = w;
  me.reloading = false;
  me.switchEnd = performance.now() + 350;
  if (WEAPONS[w].type !== 'gun') aiming = false;
  semiLatch = true;
}
function cycleWeapon(dir) {
  const avail = WEAPON_ORDER.filter((w) => w !== 'grenade' || me.nades > 0);
  const i = avail.indexOf(me.w);
  switchTo(avail[(i + dir + avail.length) % avail.length]);
}

function startReload(now = performance.now()) {
  const def = WEAPONS[me.w];
  if (def.type !== 'gun' || me.reloading || !me.alive) return;
  if (me.ammo[me.w] >= def.mag || me.reserve[me.w] <= 0) return;
  me.reloading = true;
  me.reloadEnd = now + def.reloadMs;
  aiming = false;
  play('reload', { vol: 0.6 });
}

function aimDir() {
  camera.getWorldDirection(tmpV);
  return tmpV.clone();
}

function fireGun(def, now) {
  if (me.ammo[me.w] <= 0) {
    me.lastFire = now;
    play('empty', { vol: 0.6 });
    startReload(now);
    return;
  }
  me.lastFire = now;
  me.ammo[me.w]--;

  camera.getWorldPosition(tmpO);
  const origin = tmpO.clone();
  const base = aimDir();
  const moving = Math.hypot(me.vel.x, me.vel.z) > 1;
  const scoped = aiming && camera.fov < def.adsFov + 5;
  let spread = (scoped ? def.adsSpread : def.spread) + (moving ? def.moveSpread : 0) + (me.onGround ? 0 : 0.03);
  if (def.auto) spread += me.recoil * 0.004;
  if (me.crouch && me.onGround) spread *= 0.6;

  if (def.proj) { throwPawKnife(def, origin, base, spread); return; }

  const targets = [...worldMeshes];
  for (const r of remotes.values()) if (r.group.visible && !(teamMode && r.team === me.team)) targets.push(r.group);
  const muzzle = new THREE.Vector3();
  viewmodels[me.w].userData.muzzle.getWorldPosition(muzzle);

  const dirs = [];
  for (let i = 0; i < (def.pellets || 1); i++) {
    const d = base.clone();
    d.x += (Math.random() - 0.5) * spread * 2;
    d.y += (Math.random() - 0.5) * spread * 2;
    d.z += (Math.random() - 0.5) * spread * 2;
    d.normalize();
    dirs.push(d.toArray().map((v) => Math.round(v * 10000) / 10000));
    raycaster.set(origin, d);
    raycaster.far = def.range;
    const hit = raycaster.intersectObjects(targets, true).find((h) => h.object.isMesh);
    const end = hit ? hit.point : origin.clone().addScaledVector(d, def.range);
    const from = scoped && me.w === 'sniper' ? origin.clone().addScaledVector(d, 1) : muzzle;
    tracer(from, end, me.w === 'sniper' ? 0xffffff : 0xffe08a, me.w === 'sniper' ? 0.25 : 0.06);
  }
  sendMsg({ t: 'shoot', w: me.w, o: origin.toArray(), d: dirs });

  // Recoil and effects
  me.pitch = Math.min(Math.PI / 2 - 0.01, me.pitch + def.recoil * (aiming ? 0.6 : 1));
  me.yaw += (Math.random() - 0.5) * def.recoil * 0.5;
  me.recoil = Math.min(me.recoil + 1, 6);
  viewmodels[me.w].userData.muzzle.add(flash);
  flash.visible = true;
  flash.rotation.z = Math.random() * Math.PI;
  flashLight.intensity = 3;
  setTimeout(() => { flash.visible = false; flashLight.intensity = 0; }, 40);
  play(me.w, { vol: me.w === 'sniper' ? 0.9 : 0.6 });
  if (me.ammo[me.w] === 0) startReload(now + 150);
}

// Paw: launches a real knife that flies in an arc (simulated here and on the server)
function throwPawKnife(def, origin, base, spread) {
  const d = base.clone();
  d.x += (Math.random() - 0.5) * spread * 2;
  d.y += (Math.random() - 0.5) * spread * 2;
  d.z += (Math.random() - 0.5) * spread * 2;
  d.normalize();
  const r4 = (v) => Math.round(v * 10000) / 10000;
  const o = origin.clone().addScaledVector(d, 0.45).toArray().map(r4);
  const dir = d.toArray().map(r4);
  const k = knifeToken++;
  localKnives.set(k, addKnife(o, dir.map((c) => c * def.speed)));
  sendMsg({ t: 'shoot', w: me.w, o, d: [dir], k });
  me.pitch = Math.min(Math.PI / 2 - 0.01, me.pitch + def.recoil);
  me.recoil = Math.min(me.recoil + 1, 6);
  const kn = viewmodels.paw.userData.knife;
  kn.visible = false;
  setTimeout(() => { kn.visible = true; }, def.fireMs * 0.6);
  play('knife_swing', { vol: 0.7, rate: 1.35 });
  if (me.ammo[me.w] === 0) startReload(performance.now() + 150);
}

// ---- End of round: results window ----
function showEndScreen(m) {
  endShown = true;
  me.alive = false; aiming = false; me.nadeAiming = false;
  scoreboardOpen = false;
  ui.center.textContent = '';
  const nameCell = (r) => `${esc(r.n)}${r.b ? ' <span class="tag">BOT</span>' : ''}${r.s === 'f' ? ' ♀' : ''}`;
  if (m.mode === 'tdm') {
    const [a, b] = m.sc;
    if (m.winner === -1) ui.endTitle.innerHTML = 'Ничья';
    else ui.endTitle.innerHTML = `Победила команда <span style="color:${TEAM_CSS[m.winner]}">«${TEAM_NAME[m.winner]}»</span>`;
    const mine = me.team === m.winner ? 'Ваша команда победила!' : m.winner === -1 ? '' : 'Ваша команда проиграла';
    ui.endSub.innerHTML = `<span style="color:${TEAM_CSS[0]}">Дом ${a}</span> : <span style="color:${TEAM_CSS[1]}">${b} Улица</span>`
      + (mine ? `<br><span style="font-size:15px;opacity:.85">${mine}</span>` : '');
  } else {
    const w = m.rows.find((r) => r.id === m.winner);
    ui.endTitle.innerHTML = w ? `Победитель: <span style="color:#facc15">${esc(w.n)}</span>` : 'Ничья';
    const place = m.rows.findIndex((r) => r.id === me.id) + 1;
    ui.endSub.innerHTML = place ? `Ваше место: <b>${place}</b> из ${m.rows.length}` : '';
  }
  const best = m.rows[0];
  ui.endBody.innerHTML = m.rows.map((r, i) => {
    const style = m.mode === 'tdm' ? ` style="border-left:4px solid ${TEAM_CSS[r.tm ?? 0]}"` : '';
    const kd = (r.k / Math.max(1, r.d)).toFixed(2);
    return `<tr class="${r.id === me.id ? 'me' : ''}"><td class="n">${i + 1}</td><td${style}>${nameCell(r)}${r === best && r.k > 0 ? ' 🏆' : ''}</td>`
      + `<td class="n">${r.k}</td><td class="n">${r.d}</td><td class="n">${kd}</td></tr>`;
  }).join('');
  ui.endTimer.textContent = `Новый раунд через ${Math.round(m.ms / 1000)} сек`;
  ui.end.style.display = 'flex';
}
function hideEndScreen() {
  endShown = false;
  ui.end.style.display = 'none';
}

function useDoor() {
  const i = nearDoor();
  if (i >= 0) sendMsg({ t: 'door', i });
}

function melee(heavy, now) {
  const def = WEAPONS.knife;
  me.lastFire = now + (heavy ? def.heavyMs - def.fireMs : 0);
  me.swing = heavy ? 0.5 : 0.3;
  play('knife_swing', { vol: 0.7 });
  sendMsg({ t: 'melee', heavy, d: aimDir().toArray() });
}

// Where a grenade would start and how fast it flies (same for the preview arc)
function nadeLaunch() {
  const d = aimDir();
  d.y += 0.15;
  d.normalize();
  camera.getWorldPosition(tmpO);
  const o = tmpO.clone().addScaledVector(d, 0.5);
  const v = d.multiplyScalar(WEAPONS.grenade.throwSpeed)
    .add(new THREE.Vector3(me.vel.x * 0.5, Math.max(0, me.vel.y) * 0.5, me.vel.z * 0.5));
  const r = (x) => Math.round(x * 1000) / 1000;
  return { o: o.toArray().map(r), v: v.toArray().map(r) };
}

// Grenades: hold the trigger (or G) to aim with the arc, release to throw
function startNadeAim() {
  if (!me.alive || !playing || me.nades <= 0 || me.nadeAiming) return false;
  if (performance.now() - me.lastFire < WEAPONS.grenade.fireMs) return false;
  me.nadeAiming = true;
  play('pin', { vol: 0.6 });
  return true;
}
function throwNade(now) {
  me.nadeAiming = false;
  if (me.nades <= 0 || !me.alive) return;
  me.lastFire = now;
  me.nades--;
  me.throwAnim = 0.4;
  const { o, v } = nadeLaunch();
  const k = nadeToken++;
  localNades.set(k, addNade(o, v));
  sendMsg({ t: 'nade', o, v, k });
  if (me.quickFrom) {
    const back = me.quickFrom;
    me.quickFrom = null;
    setTimeout(() => { if (me.w === 'grenade') { me.w = back; me.switchEnd = performance.now() + 200; } }, 300);
  } else if (me.nades <= 0 && me.w === 'grenade') {
    setTimeout(() => switchTo(me.prevW === 'grenade' ? 'rifle' : me.prevW), 300);
  }
}
function cancelNade() {
  if (!me.nadeAiming) return;
  me.nadeAiming = false;
  if (me.quickFrom) { me.w = me.quickFrom; me.quickFrom = null; }
}
// G / touch grenade button: pull out a grenade, aim while held, throw on release
let nadeKeyHeld = false;
function quickNadeDown() {
  if (nadeKeyHeld || !me.alive || !playing || me.nades <= 0) return;
  if (me.w !== 'grenade') {
    me.quickFrom = me.w;
    me.prevW = me.w;
    me.w = 'grenade';
    me.reloading = false;
    aiming = false;
  }
  if (startNadeAim()) nadeKeyHeld = true;
  else if (me.quickFrom) { me.w = me.quickFrom; me.quickFrom = null; }
}
function quickNadeUp() {
  if (!nadeKeyHeld) return;
  nadeKeyHeld = false;
  if (me.nadeAiming) throwNade(performance.now());
}

function weaponTick(now) {
  const def = WEAPONS[me.w];
  if (me.reloading && now >= me.reloadEnd) {
    me.reloading = false;
    const take = Math.min(def.mag - me.ammo[me.w], me.reserve[me.w]);
    me.ammo[me.w] += take;
    me.reserve[me.w] -= take;
  }
  const trigger = mouseDown || touch.fire || touch.fireTap;
  touch.fireTap = false;
  if (me.nadeAiming && !nadeKeyHeld && !trigger) throwNade(now);
  if (!trigger) semiLatch = false;
  if (!trigger || !canAct(now)) return;
  if (now - me.lastFire < def.fireMs) return;
  if (def.type === 'gun') {
    if (!def.auto && semiLatch) return;
    semiLatch = true;
    fireGun(def, now);
  } else if (def.type === 'melee') {
    melee(false, now);
  } else if (def.type === 'nade') {
    if (semiLatch) return;
    semiLatch = true;
    startNadeAim();
  }
}

function secondary(down) {
  const now = performance.now();
  const def = WEAPONS[me.w];
  if (def.type === 'melee') {
    if (down && canAct(now) && now - me.lastFire >= def.fireMs) melee(true, now);
    return;
  }
  if (def.type === 'nade') { if (down) cancelNade(); return; }
  if (def.type !== 'gun' || me.reloading) { aiming = false; return; }
  if (settings.toggleAim) { if (down) aiming = !aiming; } else aiming = down;
}

// ================= Input =================
const canvas = renderer.domElement;
const isLocked = () => document.pointerLockElement === canvas;

async function lockPointer() {
  try {
    await canvas.requestPointerLock({ unadjustedMovement: settings.rawInput });
  } catch {
    try { await canvas.requestPointerLock(); } catch { /* not available (e.g. embedded preview) */ }
  }
}

function showMenu() {
  playing = false;
  document.body.classList.remove('playing');
  ui.overlay.style.display = 'flex';
  keys.clear(); mouseDown = false; releaseAllTouches();
  cancelNade(); nadeKeyHeld = false;
  if (!settings.toggleAim) aiming = false;
  if (me.id) { ui.play.textContent = 'ПРОДОЛЖИТЬ'; ui.name.style.display = 'none'; ui.scoreBtn.style.display = ''; }
}
function hideMenu() {
  playing = true;
  document.body.classList.add('playing');
  ui.overlay.style.display = 'none';
  ui.settings.classList.remove('open');
}

ui.play.onclick = () => {
  initAudio();
  if (!ws) connect();
  if (IS_TOUCH) {
    enterMobileFullscreen();
    hideMenu();
  } else {
    lockPointer();
  }
};
ui.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') ui.play.click(); });
// Bots: added on the server, shared by everyone in the match
const pendingBots = [];
function botCommand(msg) {
  if (ws?.readyState === 1 && me.id) { sendMsg(msg); return; }
  pendingBots.push(msg);
  ui.status.textContent = 'Боты появятся, когда вы войдёте в игру';
}
ui.botDiff.value = localStorage.getItem('arena-bot-diff') || 'normal';
ui.botDiff.onchange = () => localStorage.setItem('arena-bot-diff', ui.botDiff.value);
ui.botAdd.onclick = () => botCommand({ t: 'bots', action: 'add', n: 1, difficulty: ui.botDiff.value });
ui.botAdd3.onclick = () => botCommand({ t: 'bots', action: 'add', n: 3, difficulty: ui.botDiff.value });
ui.botClear.onclick = () => { pendingBots.length = 0; botCommand({ t: 'bots', action: 'clear' }); };

// Score from the menu (phones have no Tab key); tap the table or ✕ to close it
ui.scoreBtn.onclick = () => { scoreboardOpen = true; };
ui.sbClose.onclick = () => { scoreboardOpen = false; };
ui.sb.addEventListener('pointerdown', (e) => { if (IS_TOUCH || !playing) { e.stopPropagation(); scoreboardOpen = false; } });

ui.settingsBtn.onclick = () => {
  ui.settings.classList.toggle('open');
  if (ui.settings.classList.contains('open')) buildSettingsForm(ui.settings);
};

document.addEventListener('pointerlockchange', () => {
  if (IS_TOUCH) return;
  if (isLocked()) hideMenu(); else showMenu();
});

function look(dx, dy, base) {
  const zoom = aiming ? settings.adsSens * (camera.fov / settings.fov) : 1;
  const s = base * zoom;
  me.yaw -= dx * s;
  me.pitch -= dy * s * (settings.invertY ? -1 : 1);
  me.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, me.pitch));
}
// Mouse look with protection against spurious huge deltas (a known pointer-lock
// issue that made the view suddenly jump sideways).
let avgMove = 8;
document.addEventListener('mousemove', (e) => {
  if (!isLocked() || !me.alive) return;
  const dx = e.movementX, dy = e.movementY;
  const mag = Math.hypot(dx, dy);
  if (mag > 250 && mag > avgMove * 10) return;
  avgMove = avgMove * 0.9 + Math.min(mag, 400) * 0.1;
  look(dx, dy, 0.0022 * settings.sens);
});
document.addEventListener('mousedown', (e) => {
  if (!isLocked()) return;
  if (e.button === 0) mouseDown = true;
  if (e.button === 2) secondary(true);
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) secondary(false);
});
document.addEventListener('wheel', (e) => { if (isLocked()) cycleWeapon(e.deltaY > 0 ? 1 : -1); }, { passive: true });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => {
  if (!isLocked()) return;
  keys.add(e.code);
  if (e.code === 'KeyR') startReload();
  if (e.code === 'KeyG' && !e.repeat) quickNadeDown();
  if (e.code === 'KeyE' && !e.repeat) useDoor();
  if (e.code === 'KeyQ') switchTo(me.prevW);
  if (e.code.startsWith('Digit')) {
    const n = Number(e.code.slice(5));
    const w = WEAPON_ORDER.find((k) => WEAPONS[k].slot === n);
    if (w) switchTo(w);
  }
  if (e.code === 'Tab') { e.preventDefault(); scoreboardOpen = true; }
});
document.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'KeyG') quickNadeUp();
  if (e.code === 'Tab') { e.preventDefault(); scoreboardOpen = false; }
});

setupTouch({
  aim: () => {
    const t = WEAPONS[me.w].type;
    if (t === 'melee') secondary(true);
    else if (t === 'gun') aiming = !aiming;
  },
  jump: () => { me.jumpQueued = true; },
  reload: () => startReload(),
  nadeDown: () => quickNadeDown(),
  nadeUp: () => quickNadeUp(),
  crouch: () => { me.crouchToggle = !me.crouchToggle; return me.crouchToggle; },
  use: () => useDoor(),
  score: () => { scoreboardOpen = !scoreboardOpen; return scoreboardOpen; },
  next: () => cycleWeapon(1),
  pause: () => showMenu(),
});

// ================= HUD =================
const slotEls = {};
for (const w of WEAPON_ORDER) {
  const el = document.createElement('div');
  el.className = 'slot';
  el.innerHTML = `<b>${WEAPONS[w].slot}</b>${WEAPONS[w].name}`;
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); switchTo(w); });
  ui.slots.append(el);
  slotEls[w] = el;
}
const applyCrosshair = () => ui.crosshair.setAttribute('stroke', settings.crosshair);
applyCrosshair();
onChange(applyCrosshair);

let fpsAcc = 0, fpsFrames = 0, fps = 0, lastNadeShown = -1;
function updateHUD(now, dt) {
  ui.hp.textContent = me.hp;
  ui.hpfill.style.width = `${me.hp}%`;
  ui.hpfill.style.background = me.hp > 60 ? '#4ade80' : me.hp > 30 ? '#facc15' : '#ef4444';
  const def = WEAPONS[me.w];
  ui.wname.textContent = me.reloading ? `Перезарядка ${Math.max(0, (me.reloadEnd - now) / 1000).toFixed(1)}с` : def.name;
  ui.ammo.textContent = def.type === 'gun' ? `${me.ammo[me.w]} / ${me.reserve[me.w]}`
    : def.type === 'nade' ? `× ${me.nades}` : '∞';
  for (const w of WEAPON_ORDER) {
    slotEls[w].classList.toggle('on', w === me.w);
    slotEls[w].classList.toggle('off', w === 'grenade' && me.nades <= 0);
  }
  if (lastNadeShown !== me.nades) {
    lastNadeShown = me.nades;
    slotEls.grenade.innerHTML = `<b>${WEAPONS.grenade.slot}</b>Граната ×${me.nades}`;
  }

  const scoped = me.w === 'sniper' && aiming && camera.fov < 30;
  ui.scope.style.display = scoped ? 'block' : 'none';
  ui.crosshair.style.display = scoped || (aiming && def.type === 'gun') ? 'none' : 'block';

  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.5) {
    fps = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0;
    ui.stats.style.display = settings.showStats ? 'block' : 'none';
    ui.stats.textContent = `FPS ${fps} · Пинг ${Math.round(rtt)} мс · Онлайн ${lastSnap.length}`;
    const nb = lastSnap.filter((p) => p.b).length;
    ui.botCount.textContent = nb ? `(в игре: ${nb})` : '';
  }

  // Round timer (and team score) at the top of the screen
  ui.teamScore.style.display = me.seq > 0 && timeLeft !== null ? 'flex' : 'none';
  if (timeLeft !== null) {
    const t = timeLeft >= 0 ? fmtTime(timeLeft) : 'итоги';
    const timer = `<span class="time${timeLeft >= 0 && timeLeft <= 60 ? ' low' : ''}">${t}</span>`;
    ui.teamScore.innerHTML = teamMode
      ? `<span class="t0${me.team === 0 ? ' mine' : ''}">ДОМ <b>${teamScore[0]}</b></span>${timer}`
        + `<span class="t1${me.team === 1 ? ' mine' : ''}"><b>${teamScore[1]}</b> УЛИЦА</span>`
      : timer;
    if (endShown && timeLeft < 0) ui.endTimer.textContent = `Новый раунд через ${-timeLeft} сек`;
  }
  // Door hint
  const dIdx = playing ? nearDoor() : -1;
  ui.hint.style.display = dIdx >= 0 ? 'block' : 'none';
  if (dIdx >= 0) ui.hint.textContent = `${IS_TOUCH ? '🚪' : 'E'} — ${doorOpen[dIdx] ? 'закрыть' : 'открыть'} дверь`;
  document.body.classList.toggle('near-door', dIdx >= 0);

  // Scoreboard (Tab / 📊 / menu button): FPS and ping on top, bots marked
  ui.sb.style.display = scoreboardOpen ? 'block' : 'none';
  document.getElementById('t-score')?.classList.toggle('on', scoreboardOpen);
  if (scoreboardOpen) {
    const people = lastSnap.filter((p) => !p.b).length;
    const pingColor = rtt < 80 ? '#4ade80' : rtt < 150 ? '#facc15' : '#ef4444';
    ui.sbStats.innerHTML = `<span>FPS <b>${fps}</b></span><span>Пинг <b style="color:${pingColor}">${Math.round(rtt)}</b> мс</span>`
      + `<span>Игроков <b>${people}</b></span><span>Ботов <b>${lastSnap.length - people}</b></span>`
      + (teamMode ? `<span style="color:${TEAM_CSS[0]}">Дом <b>${teamScore[0]}</b></span><span style="color:${TEAM_CSS[1]}">Улица <b>${teamScore[1]}</b></span>` : '')
      + (timeLeft !== null && timeLeft >= 0 ? `<span>Раунд <b>${fmtTime(timeLeft)}</b></span>` : '');
    const rows = [...lastSnap].sort((a, b) => (teamMode ? (a.tm ?? 0) - (b.tm ?? 0) : 0) || b.k - a.k || a.d - b.d);
    ui.sbBody.innerHTML = rows.map((p) => {
      const ping = p.b ? 'BOT' : p.id === me.id ? Math.round(rtt) : p.r;
      const style = teamMode ? ` style="border-left:4px solid ${TEAM_CSS[p.tm ?? 0]}"` : '';
      return `<tr class="${p.id === me.id ? 'me' : ''}${p.b ? ' bot' : ''}"><td${style}>${esc(p.n)}${p.s === 'f' ? ' ♀' : ''}</td>`
        + `<td class="n">${p.k}</td><td class="n">${p.d}</td><td class="n">${ping}</td></tr>`;
    }).join('');
  }

  if (hitTimer > 0) {
    hitTimer -= dt;
    if (hitTimer <= 0) { ui.hit.style.transition = 'opacity .15s'; ui.hit.style.opacity = 0; }
  }
}

// ================= Main loop =================
let lastFrame = performance.now();
let bob = 0;
const tmpGun = new THREE.Vector3();

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min((now - lastFrame) / 1000, 0.05);
  lastFrame = now;

  // Touch look
  if (touch.lookDX || touch.lookDY) {
    if (playing && me.alive) look(touch.lookDX, touch.lookDY, 0.0045 * settings.touchSens);
    touch.lookDX = touch.lookDY = 0;
  }

  if (me.alive) physics(dt, playing);
  weaponTick(now);
  me.recoil = Math.max(0, me.recoil - dt * 8);

  // Camera
  if (me.seq === 0) {
    const a = now / 9000; // menu: slow orbit over the villa
    camera.position.set(Math.sin(a) * 45, 22, Math.cos(a) * 40);
    me.yaw = a; me.pitch = -0.42;
  } else if (me.alive) {
    me.eyeH += ((me.crouch ? CROUCH.eye : PLAYER.eye) - me.eyeH) * Math.min(1, dt * 14);
    camera.position.set(me.pos.x, me.pos.y + me.eyeH, me.pos.z);
  } else {
    camera.position.y = Math.max(me.pos.y + 0.4, camera.position.y - dt * 2);
  }
  const sh = shake * 0.03;
  camera.rotation.set(me.pitch + (Math.random() - 0.5) * sh, me.yaw + (Math.random() - 0.5) * sh, 0);
  shake = Math.max(0, shake - dt * 2.5);

  const def = WEAPONS[me.w];
  const targetFov = aiming && me.alive && def.type === 'gun' ? def.adsFov : settings.fov;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 16);
    camera.updateProjectionMatrix();
  }
  setListener(camera.position, me.yaw);
  scene.userData.sky.position.copy(camera.position);

  // Viewmodel
  for (const w of WEAPON_ORDER) viewmodels[w].visible = false;
  const vm = viewmodels[me.w];
  const scoped = me.w === 'sniper' && aiming && camera.fov < 30;
  vm.visible = me.alive && me.seq > 0 && !scoped;
  const speedXZ = Math.hypot(me.vel.x, me.vel.z);
  if (me.onGround) bob += dt * speedXZ * 1.6;
  const pose = VM_POSE[me.w];
  tmpGun.fromArray(aiming && def.type === 'gun' ? pose.ads : pose.hip);
  const bobAmt = aiming ? 0.002 : 0.012;
  tmpGun.x += Math.cos(bob) * bobAmt * Math.min(1, speedXZ / 6);
  tmpGun.y += Math.abs(Math.sin(bob)) * bobAmt * Math.min(1, speedXZ / 6);
  tmpGun.z += me.recoil * 0.012;
  if (me.reloading) tmpGun.y -= 0.12;
  if (now < me.switchEnd) tmpGun.y -= ((me.switchEnd - now) / 350) * 0.25;
  if (me.w === 'grenade' && me.nadeAiming) { tmpGun.x += 0.05; tmpGun.y += 0.07; tmpGun.z += 0.12; }
  vm.position.lerp(tmpGun, Math.min(1, dt * 18));
  if (me.w === 'knife') {
    me.swing = Math.max(0, me.swing - dt);
    const s = Math.sin(Math.min(1, me.swing / 0.3) * Math.PI);
    vm.rotation.set(0.2 - s * 1.2, 0.3 + s * 0.6, -0.5);
  } else if (me.w === 'grenade') {
    me.throwAnim = Math.max(0, me.throwAnim - dt);
    // Wind up (pulled back) while aiming, swing forward on the throw
    vm.rotation.x = me.nadeAiming ? 0.5 : -me.throwAnim * 3;
  } else {
    vm.rotation.x = me.reloading ? -0.5 : me.recoil * 0.02;
  }

  // Remote players: rendered NET.interpMs in the past between two real snapshots
  const rt = clockOffset === null ? 0 : now - clockOffset - NET.interpMs;
  for (const r of remotes.values()) {
    if (!r.alive) {
      // Corpse: falls over where it died, then sinks away
      r.group.visible = r.deadT < 3.5 && r.buf.length > 0;
      if (r.group.visible) animateRemote(r, dt, 0);
      continue;
    }
    const s = sampleRemote(r, rt);
    r.group.visible = !!s;
    if (!s) continue;
    r.group.position.fromArray(s.p);
    r.group.rotation.y = s.y;
    r.aim.rotation.x = s.pi;
    for (const w of WEAPON_ORDER) r.guns[w].visible = w === r.w;
    const moved = Math.hypot(s.p[0] - r.last.x, s.p[2] - r.last.z);
    r.last.set(s.p[0], s.p[1], s.p[2]);
    animateRemote(r, dt, moved < 1 && dt > 0 ? moved / dt : 0);
    // Footsteps of other players give positional cues (crouching is silent)
    if (moved < 1 && !r.crouch) {
      r.stepAcc += moved;
      if (r.stepAcc > 2.4) { r.stepAcc = 0; play('step', { at: s.p, vol: 0.8, maxDist: 25 }); }
    }
  }
  stepNades(dt);
  stepKnives(dt);
  animateDoors(dt);
  animatePetals(dt, now);
  updateArc(me.nadeAiming && me.alive && playing);
  animatePickups(now);
  for (const w of waterMeshes) w.position.y = -0.45 + Math.sin(now / 900) * 0.02;

  updateFx(dt);
  netTick(now);
  updateHUD(now, dt);
  renderer.render(scene, camera);
}
// Debug access for testing: open the page with ?debug
if (new URLSearchParams(location.search).has('debug')) window.__arena = { remotes, me, camera, makeRemote, animateRemote, viewmodels, quickNadeDown, quickNadeUp, hideMenu, switchTo, useDoor, doorOpen, scene };
frame();
