import * as THREE from 'three';
import { MAP, PLAYER, WEAPONS, WEAPON_ORDER, NET } from './map.js';
import { SERVER_URL } from './config.js';
import { settings, onChange, buildSettingsForm } from './settings.js';
import { initAudio, play, setListener } from './audio.js';
import { touch, setupTouch, enterMobileFullscreen, IS_TOUCH } from './touch.js';

// ================= DOM =================
const $ = (id) => document.getElementById(id);
const ui = {
  overlay: $('overlay'), name: $('name'), play: $('play'), status: $('status'),
  settingsBtn: $('open-settings'), settings: $('settings'),
  hp: $('hp'), hpfill: $('hpfill'), ammo: $('ammo'), wname: $('wname'), slots: $('slots'),
  hit: $('hitmarker'), dmg: $('damage'), flash: $('flashbang'), feed: $('killfeed'), center: $('center-msg'),
  sb: $('scoreboard'), sbBody: $('sb-body'), stats: $('stats'), scope: $('scope'), crosshair: $('crosshair'),
};
ui.name.value = localStorage.getItem('arena-name') || '';

// ================= Renderer / scene =================
const renderer = new THREE.WebGLRenderer({ antialias: !IS_TOUCH, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, IS_TOUCH ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc0e4);
scene.fog = new THREE.Fog(0x9cc0e4, 60, 140);

const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.03, 300);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xe4eeff, 0x4a3f30, 0.95));
scene.add(new THREE.AmbientLight(0xffffff, 0.18));
const sun = new THREE.DirectionalLight(0xfff3df, 1.7);
sun.position.set(30, 50, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(IS_TOUCH ? 1024 : 2048, IS_TOUCH ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 45, bottom: -45, near: 1, far: 150 });
sun.shadow.bias = -0.0005;
scene.add(sun);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ================= Map =================
function gridTexture(base, line, size = 128, cells = 2) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  // A little noise so large surfaces are not flat
  for (let i = 0; i < 400; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`;
    g.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }
  g.strokeStyle = line; g.lineWidth = 2;
  for (let i = 0; i <= cells; i++) {
    const p = (i / cells) * size;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const solids = [MAP.ground, ...MAP.boxes];
const worldMeshes = [];
{
  const g = MAP.ground;
  const groundTex = gridTexture('#8a8174', '#7d7468', 128, 1);
  groundTex.repeat.set((g.maxX - g.minX) / 2, (g.maxZ - g.minZ) / 2);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(g.maxX - g.minX, g.maxZ - g.minZ),
    new THREE.MeshStandardMaterial({ map: groundTex, color: g.color, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  worldMeshes.push(ground);

  for (const d of MAP.deco) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(d.maxX - d.minX, d.maxZ - d.minZ),
      new THREE.MeshStandardMaterial({ color: d.color, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set((d.minX + d.maxX) / 2, 0.005, (d.minZ + d.maxZ) / 2);
    m.receiveShadow = true;
    scene.add(m);
  }

  const tex = gridTexture('#ffffff', '#e2e2e2', 128, 1);
  const mats = new Map();
  for (const b of MAP.boxes) {
    const w = b.maxX - b.minX, h = b.maxY - b.minY, d = b.maxZ - b.minZ;
    const geo = new THREE.BoxGeometry(w, h, d);
    // ~1 texture cell per metre on every face
    const uv = geo.attributes.uv, nrm = geo.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
      const su = nx > 0.5 ? d : w, sv = ny > 0.5 ? d : h;
      uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
    if (!mats.has(b.color)) mats.set(b.color, new THREE.MeshStandardMaterial({ color: b.color, map: tex, roughness: 0.9 }));
    const mesh = new THREE.Mesh(geo, mats.get(b.color));
    mesh.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    worldMeshes.push(mesh);
  }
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

function buildViewmodel(w) {
  const g = new THREE.Group();
  const muzzle = new THREE.Object3D();
  switch (w) {
    case 'rifle':
      g.add(boxM(0.08, 0.1, 0.45, M.dark), cylM(0.018, 0.3, M.dark, 0, 0.02, -0.35),
        boxM(0.06, 0.14, 0.06, M.dark, 0, -0.1, 0.1, 0.3), boxM(0.05, 0.14, 0.07, M.red, 0, -0.1, -0.08),
        boxM(0.03, 0.03, 0.08, M.red, 0, 0.065, 0));
      muzzle.position.set(0, 0.02, -0.52); break;
    case 'shotgun':
      g.add(boxM(0.09, 0.1, 0.38, M.dark), cylM(0.028, 0.5, M.dark, 0, 0.03, -0.42),
        boxM(0.07, 0.07, 0.26, M.wood, 0, -0.02, -0.3), boxM(0.07, 0.12, 0.25, M.wood, 0, -0.05, 0.27, 0.15));
      muzzle.position.set(0, 0.03, -0.68); break;
    case 'sniper':
      g.add(boxM(0.08, 0.09, 0.5, M.green), cylM(0.016, 0.55, M.dark, 0, 0.02, -0.5),
        cylM(0.035, 0.26, M.dark, 0, 0.1, -0.02), boxM(0.07, 0.13, 0.22, M.green, 0, -0.04, 0.32, 0.15),
        boxM(0.05, 0.1, 0.05, M.dark, 0, -0.09, 0.08, 0.3));
      muzzle.position.set(0, 0.02, -0.78); break;
    case 'pistol':
      g.add(boxM(0.05, 0.06, 0.2, M.dark, 0, 0.03, -0.04), boxM(0.045, 0.13, 0.06, M.dark, 0, -0.05, 0.03, 0.25),
        boxM(0.02, 0.02, 0.03, M.red, 0, 0.07, -0.12));
      muzzle.position.set(0, 0.03, -0.16); break;
    case 'knife': {
      const blade = boxM(0.012, 0.045, 0.24, M.steel, 0, 0, -0.14);
      g.add(blade, boxM(0.03, 0.04, 0.11, M.dark, 0, 0, 0.04), boxM(0.05, 0.06, 0.015, M.dark, 0, 0, -0.02));
      g.rotation.set(0.2, 0.3, -0.5);
      muzzle.position.set(0, 0, -0.3); break;
    }
    case 'grenade': {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), M.green);
      s.scale.y = 1.2;
      g.add(s, boxM(0.03, 0.04, 0.03, M.dark, 0, 0.075, 0));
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
  lastFire: 0, recoil: 0, swing: 0, throwAnim: 0,
  stepAcc: 0, jumpQueued: false,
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
const R = PLAYER.radius, H = PLAYER.height, STEP = 0.55;
function hitWorld(x, y, z) {
  for (const b of solids) {
    if (x + R > b.minX && x - R < b.maxX && z + R > b.minZ && z - R < b.maxZ && y + H > b.minY && y < b.maxY) return b;
  }
  return null;
}
function moveHorizontal(axis, amount) {
  const p = me.pos;
  p[axis] += amount;
  if (!hitWorld(p.x, p.y, p.z)) return;
  if (me.onGround) { // step up stairs / small ledges
    p.y += STEP;
    if (!hitWorld(p.x, p.y, p.z)) {
      p.y -= STEP;
      const b = hitWorld(p.x, p.y, p.z);
      if (b) p.y = b.maxY;
      return;
    }
    p.y -= STEP;
  }
  p[axis] -= amount;
  me.vel[axis] = 0;
}
function moveVertical(amount) {
  const p = me.pos;
  p.y += amount;
  const b = hitWorld(p.x, p.y, p.z);
  if (!b) return;
  if (amount < 0) { p.y = b.maxY; me.onGround = true; } else p.y = b.minY - H;
  me.vel.y = 0;
}

function physics(dt, controls) {
  const def = WEAPONS[me.w];
  let fwd = 0, side = 0, sprint = false, jump = false;
  if (controls) {
    fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) + touch.move.y;
    side = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + touch.move.x;
    sprint = (keys.has('ShiftLeft') || touch.sprint) && !aiming && fwd > 0;
    jump = keys.has('Space') || me.jumpQueued;
  }
  me.jumpQueued = false;
  const mag = Math.min(1, Math.hypot(fwd, side));
  const speed = PLAYER.speed * def.speedMul * (sprint ? 1.45 : 1) * (aiming ? 0.55 : 1) * mag;
  const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  let wx = -sin * fwd + cos * side, wz = -cos * fwd - sin * side;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }

  const accel = me.onGround ? 14 : 3;
  me.vel.x += (wx * speed - me.vel.x) * Math.min(1, accel * dt);
  me.vel.z += (wz * speed - me.vel.z) * Math.min(1, accel * dt);

  if (me.onGround && jump) { me.vel.y = 8; me.onGround = false; }
  me.vel.y = Math.max(me.vel.y - 24 * dt, -40);

  const dx = me.vel.x * dt, dy = me.vel.y * dt, dz = me.vel.z * dt;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.2));
  me.onGround = false;
  for (let i = 0; i < steps; i++) {
    moveVertical(dy / steps);
    moveHorizontal('x', dx / steps);
    moveHorizontal('z', dz / steps);
  }
  if (me.onGround && !hitWorld(me.pos.x, me.pos.y - 0.05, me.pos.z)) me.onGround = false;

  // Own footsteps
  const hs = Math.hypot(me.vel.x, me.vel.z);
  if (me.onGround && hs > 2) {
    me.stepAcc += hs * dt;
    if (me.stepAcc > 2.3) { me.stepAcc = 0; play('step', { vol: 0.3 }); }
  }
}

// ================= Remote players =================
const remotes = new Map();
let clockOffset = null; // localTime - serverTime (smoothed, biased to the smallest delay)

const colorFor = (id) => new THREE.Color().setHSL(((id * 0.61803) % 1), 0.65, 0.5);
function nameSprite(text) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 30px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.45)';
  const w = g.measureText(text).width + 24;
  g.fillRect(128 - w / 2, 12, w, 40);
  g.fillStyle = '#fff'; g.fillText(text, 128, 33);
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
    default: { const s = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), M.green); s.position.set(0.25, 0, -0.3); return s; }
  }
}
function makeRemote(id, name) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.7, 4, 12), new THREE.MeshStandardMaterial({ color: colorFor(id), roughness: 0.6 }));
  body.position.y = 0.75; body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 12), new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 }));
  head.position.y = 1.65; head.castShadow = true;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.1), new THREE.MeshStandardMaterial({ color: 0x111111 }));
  visor.position.set(0, 1.68, -0.21);
  const aim = new THREE.Group(); aim.position.y = 1.35;
  const guns = {};
  for (const w of WEAPON_ORDER) { guns[w] = remoteGun(w); guns[w].visible = false; aim.add(guns[w]); }
  group.add(body, head, visor, aim, nameSprite(name));
  group.visible = false;
  scene.add(group);
  const r = { group, aim, guns, name, buf: [], w: null, alive: true, stepAcc: 0, last: new THREE.Vector3() };
  remotes.set(id, r);
  return r;
}
function removeRemote(id) {
  const r = remotes.get(id);
  if (r) { scene.remove(r.group); remotes.delete(id); }
}
const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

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

// Grenades in flight (from server snapshots)
const nadeMeshes = new Map();
const nadeGeo = new THREE.SphereGeometry(0.1, 10, 8);
function syncNades(list) {
  const seen = new Set();
  for (const n of list) {
    seen.add(n.id);
    let m = nadeMeshes.get(n.id);
    if (!m) {
      m = new THREE.Mesh(nadeGeo, M.green);
      m.castShadow = true;
      m.position.fromArray(n.p);
      scene.add(m);
      nadeMeshes.set(n.id, m);
    }
    m.userData.target = n.p;
  }
  for (const [id, m] of nadeMeshes) if (!seen.has(id)) { scene.remove(m); nadeMeshes.delete(id); }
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
  return esc(remotes.get(id)?.name ?? '???');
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
  const url = new URLSearchParams(location.search).get('server') || SERVER_URL || `${proto}://${location.host}`;
  ws = new WebSocket(url);
  ws.onopen = () => { ws.send(JSON.stringify({ t: 'join', name: myName })); ui.status.textContent = ''; };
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
    case 'welcome': me.id = m.id; break;
    case 'pong': {
      const sample = performance.now() - m.c;
      rtt = rtt ? rtt * 0.8 + sample * 0.2 : sample;
      break;
    }
    case 'spawn':
      if (m.id === me.id) {
        me.pos.fromArray(m.p);
        me.vel.set(0, 0, 0);
        me.yaw = m.yaw; me.pitch = 0;
        me.hp = PLAYER.maxHp; me.alive = true; me.seq = m.seq;
        me.reloading = false; me.w = 'rifle'; me.prevW = 'pistol';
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
      const seen = new Set();
      for (const p of m.players) {
        seen.add(p.id);
        if (p.id === me.id) { me.hp = p.hp; me.nades = p.g; continue; }
        const r = remotes.get(p.id) || makeRemote(p.id, p.n);
        r.alive = p.a;
        r.w = p.w;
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
    case 'throw': { const p = posOf(m.id); if (p) play('pin', { at: p, vol: 0.7 }); break; }
    case 'boom': {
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
        play(m.w === 'knife' ? 'knife_hit' : m.head ? 'headshot' : 'hit', { vol: 0.7 });
      }
      if (m.target === me.id) {
        me.hp = m.hp;
        flashScreen(ui.dmg, 1, 0.5);
        play(m.w === 'knife' ? 'knife_hit' : 'hit', { vol: 0.9 });
      }
      break;

    case 'kill': {
      const wn = WEAPONS[m.w]?.name ?? '';
      killfeed(`${nameOf(m.killer)}<span class="wpn">${esc(wn)}${m.head ? ' ✦' : ''}</span>${nameOf(m.victim)}`);
      if (m.victim === me.id) {
        me.alive = false; me.hp = 0; aiming = false;
        const who = m.killer === me.id ? 'Вы подорвали себя' : `Вас убил ${nameOf(m.killer)}`;
        ui.center.innerHTML = `${who}<br><span style="font-size:17px;opacity:.8">Возрождение через 3 сек…</span>`;
      } else if (m.killer === me.id) {
        ui.center.innerHTML = `Вы убили ${nameOf(m.victim)}${m.head ? (m.w === 'knife' ? ' — в спину!' : ' — в голову!') : ''}`;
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
  sendMsg({ t: 'state', seq: me.seq, p: [r(me.pos.x), r(me.pos.y), r(me.pos.z)], yaw: r(me.yaw), pitch: r(me.pitch), w: me.w });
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

  const targets = [...worldMeshes];
  for (const r of remotes.values()) if (r.group.visible) targets.push(r.group);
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

function melee(heavy, now) {
  const def = WEAPONS.knife;
  me.lastFire = now + (heavy ? def.heavyMs - def.fireMs : 0);
  me.swing = heavy ? 0.5 : 0.3;
  play('knife_swing', { vol: 0.7 });
  sendMsg({ t: 'melee', heavy, d: aimDir().toArray() });
}

function throwNade(now) {
  const def = WEAPONS.grenade;
  if (me.nades <= 0) return;
  me.lastFire = now;
  me.nades--;
  me.throwAnim = 0.4;
  const d = aimDir();
  d.y += 0.15;
  d.normalize();
  camera.getWorldPosition(tmpO);
  const o = tmpO.clone().addScaledVector(d, 0.5);
  const v = d.multiplyScalar(def.throwSpeed).add(new THREE.Vector3(me.vel.x * 0.5, Math.max(0, me.vel.y) * 0.5, me.vel.z * 0.5));
  sendMsg({ t: 'nade', o: o.toArray(), v: v.toArray() });
  play('pin', { vol: 0.7 });
  if (me.nades <= 0 && me.w === 'grenade') setTimeout(() => switchTo(me.prevW === 'grenade' ? 'rifle' : me.prevW), 300);
}

function quickNade() {
  const now = performance.now();
  if (!me.alive || !playing || me.nades <= 0) return;
  if (now - me.lastFire < WEAPONS.grenade.fireMs * 0.5) return;
  throwNade(now);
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
    throwNade(now);
  }
}

function secondary(down) {
  const now = performance.now();
  const def = WEAPONS[me.w];
  if (def.type === 'melee') {
    if (down && canAct(now) && now - me.lastFire >= def.fireMs) melee(true, now);
    return;
  }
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
  keys.clear(); mouseDown = false; touch.fire = false;
  if (!settings.toggleAim) aiming = false;
  if (me.id) { ui.play.textContent = 'ПРОДОЛЖИТЬ'; ui.name.style.display = 'none'; }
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
  if (e.code === 'KeyG') quickNade();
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
  nade: () => quickNade(),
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

  ui.sb.style.display = scoreboardOpen ? 'block' : 'none';
  if (scoreboardOpen) {
    const rows = [...lastSnap].sort((a, b) => b.k - a.k || a.d - b.d);
    ui.sbBody.innerHTML = rows.map((p) =>
      `<tr class="${p.id === me.id ? 'me' : ''}"><td>${esc(p.n)}</td><td class="n">${p.k}</td><td class="n">${p.d}</td><td class="n">${p.r}</td></tr>`).join('');
  }

  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.5) {
    fps = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0;
    ui.stats.style.display = settings.showStats ? 'block' : 'none';
    ui.stats.textContent = `FPS ${fps} · Пинг ${Math.round(rtt)} мс · Онлайн ${lastSnap.length}`;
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
    camera.position.set(me.pos.x, me.pos.y + PLAYER.eye, me.pos.z);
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
  vm.position.lerp(tmpGun, Math.min(1, dt * 18));
  if (me.w === 'knife') {
    me.swing = Math.max(0, me.swing - dt);
    const s = Math.sin(Math.min(1, me.swing / 0.3) * Math.PI);
    vm.rotation.set(0.2 - s * 1.2, 0.3 + s * 0.6, -0.5);
  } else if (me.w === 'grenade') {
    me.throwAnim = Math.max(0, me.throwAnim - dt);
    vm.rotation.x = -me.throwAnim * 3;
  } else {
    vm.rotation.x = me.reloading ? -0.5 : me.recoil * 0.02;
  }

  // Remote players: rendered NET.interpMs in the past between two real snapshots
  const rt = clockOffset === null ? 0 : now - clockOffset - NET.interpMs;
  for (const r of remotes.values()) {
    const s = r.alive ? sampleRemote(r, rt) : null;
    r.group.visible = !!s;
    if (!s) continue;
    r.group.position.fromArray(s.p);
    r.group.rotation.y = s.y;
    r.aim.rotation.x = s.pi;
    for (const w of WEAPON_ORDER) r.guns[w].visible = w === r.w;
    // Footsteps of other players give positional cues
    const moved = Math.hypot(s.p[0] - r.last.x, s.p[2] - r.last.z);
    r.last.set(s.p[0], s.p[1], s.p[2]);
    if (moved < 1) {
      r.stepAcc += moved;
      if (r.stepAcc > 2.4) { r.stepAcc = 0; play('step', { at: s.p, vol: 0.8, maxDist: 25 }); }
    }
  }
  for (const m of nadeMeshes.values()) {
    if (m.userData.target) m.position.lerp(tmpV.fromArray(m.userData.target), Math.min(1, dt * 20));
  }

  updateFx(dt);
  netTick(now);
  updateHUD(now, dt);
  renderer.render(scene, camera);
}
// Debug access for testing: open the page with ?debug
if (new URLSearchParams(location.search).has('debug')) window.__arena = { remotes, me };
frame();
