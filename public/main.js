import * as THREE from 'three';
import { MAP, PLAYER, WEAPON } from './map.js';
import { SERVER_URL } from './config.js';

// ================= DOM =================
const $ = (id) => document.getElementById(id);
const ui = {
  overlay: $('overlay'), name: $('name'), play: $('play'), status: $('status'),
  hp: $('hp'), hpfill: $('hpfill'), ammo: $('ammo'), reloadlbl: $('reloadlbl'),
  hit: $('hitmarker'), dmg: $('damage'), feed: $('killfeed'), center: $('center-msg'),
  sb: $('scoreboard'), sbBody: $('sb-body'), ping: $('ping'),
};
ui.name.value = localStorage.getItem('arena-name') || '';

// ================= Renderer / scene =================
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fb3d9);
scene.fog = new THREE.Fog(0x8fb3d9, 40, 110);

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 300);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xdbe8ff, 0x3a3328, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(25, 40, 15);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 120 });
scene.add(sun);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ================= Map =================
function gridTexture(base, line, size = 256, cells = 4) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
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
  const floorTex = gridTexture('#353a43', '#454b56');
  floorTex.repeat.set(16, 16);
  const g = MAP.ground;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(g.maxX - g.minX, g.maxZ - g.minZ),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  worldMeshes.push(floor);

  const edgeTex = gridTexture('#ffffff', '#d8d8d8', 128, 2);
  for (const b of MAP.boxes) {
    const w = b.maxX - b.minX, h = b.maxY - b.minY, d = b.maxZ - b.minZ;
    const geo = new THREE.BoxGeometry(w, h, d);
    // Scale UVs so the texture is ~1 cell per metre on every face
    const uv = geo.attributes.uv, nrm = geo.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
      const su = nx > 0.5 ? d : w, sv = ny > 0.5 ? d : h;
      uv.setXY(i, uv.getX(i) * su / 2, uv.getY(i) * sv / 2);
    }
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: b.color, map: edgeTex, roughness: 0.85 }));
    mesh.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    worldMeshes.push(mesh);
  }
}

// ================= Audio (synthesised, no files) =================
let actx = null;
function audio() {
  if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
  return actx;
}
function noiseBurst({ dur = 0.12, freq = 1200, vol = 0.4, q = 0.8 } = {}) {
  const ac = audio();
  const len = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ac.createBufferSource(); src.buffer = buf;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = q;
  const gn = ac.createGain(); gn.gain.value = vol;
  src.connect(f).connect(gn).connect(ac.destination);
  src.start();
}
function beep(freq, dur, vol = 0.15, type = 'square') {
  const ac = audio();
  const o = ac.createOscillator(); o.type = type; o.frequency.value = freq;
  const gn = ac.createGain();
  gn.gain.setValueAtTime(vol, ac.currentTime);
  gn.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  o.connect(gn).connect(ac.destination);
  o.start(); o.stop(ac.currentTime + dur);
}

// ================= Viewmodel (gun) =================
const gun = new THREE.Group();
{
  const dark = new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.5, metalness: 0.6 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.45), dark); gun.add(body);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 8), dark);
  barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.35); gun.add(barrel);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.06), dark);
  grip.position.set(0, -0.1, 0.1); grip.rotation.x = 0.3; gun.add(grip);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.07), accent);
  mag.position.set(0, -0.1, -0.08); gun.add(mag);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.08), accent);
  sight.position.set(0, 0.065, 0); gun.add(sight);
}
const GUN_HIP = new THREE.Vector3(0.22, -0.22, -0.55);
const GUN_ADS = new THREE.Vector3(0, -0.125, -0.35);
gun.position.copy(GUN_HIP);
camera.add(gun);

const flash = new THREE.Mesh(
  new THREE.SphereGeometry(0.05, 8, 8),
  new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95 }),
);
flash.position.set(0, 0.02, -0.53);
flash.visible = false;
gun.add(flash);
const flashLight = new THREE.PointLight(0xffb347, 0, 8);
flashLight.position.set(0, 0, -0.6);
gun.add(flashLight);

// ================= Local player state =================
const me = {
  id: null,
  pos: new THREE.Vector3(0, 0, 0),
  vel: new THREE.Vector3(),
  yaw: 0, pitch: 0,
  onGround: false,
  hp: PLAYER.maxHp, alive: false, seq: 0,
  ammo: WEAPON.mag, reloading: false, reloadEnd: 0,
  lastShot: 0, recoil: 0,
};
const keys = new Set();
let mouseDown = false, aiming = false, scoreboardOpen = false;

// ================= Collision =================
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
  // Try stepping up a small ledge (stairs)
  if (me.onGround) {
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
  if (amount < 0) { p.y = b.maxY; me.onGround = true; }
  else p.y = b.minY - H;
  me.vel.y = 0;
}

function physics(dt) {
  const speed = (keys.has('ShiftLeft') && !aiming ? 9 : 6) * (aiming ? 0.55 : 1);
  const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const side = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  let wx = -sin * fwd + cos * side, wz = -cos * fwd - sin * side;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }

  const accel = me.onGround ? 14 : 3;
  me.vel.x += (wx * speed - me.vel.x) * Math.min(1, accel * dt);
  me.vel.z += (wz * speed - me.vel.z) * Math.min(1, accel * dt);

  if (me.onGround && keys.has('Space')) { me.vel.y = 8; me.onGround = false; }
  me.vel.y = Math.max(me.vel.y - 24 * dt, -40);

  const dx = me.vel.x * dt, dy = me.vel.y * dt, dz = me.vel.z * dt;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.2));
  me.onGround = false;
  for (let i = 0; i < steps; i++) {
    moveVertical(dy / steps);
    moveHorizontal('x', dx / steps);
    moveHorizontal('z', dz / steps);
  }
  // Re-check ground contact (walking off a ledge)
  if (me.onGround && !hitWorld(me.pos.x, me.pos.y - 0.05, me.pos.z)) me.onGround = false;
}

// ================= Remote players =================
const remotes = new Map(); // id -> {group, target, data}

function colorFor(id) {
  return new THREE.Color().setHSL(((id * 0.61803) % 1), 0.65, 0.5);
}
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
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(1.6, 0.4, 1);
  s.position.y = 2.25;
  s.renderOrder = 10;
  return s;
}

function makeRemote(id, name) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: colorFor(id), roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.7, 4, 12), mat);
  body.position.y = 0.75; body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 12), new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 }));
  head.position.y = 1.65; head.castShadow = true;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.1), new THREE.MeshStandardMaterial({ color: 0x111111 }));
  visor.position.set(0, 1.68, -0.21);
  const aim = new THREE.Group(); aim.position.y = 1.35;
  const rgun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.6), new THREE.MeshStandardMaterial({ color: 0x222222 }));
  rgun.position.set(0.25, 0, -0.35); aim.add(rgun);
  group.add(body, head, visor, aim);
  const label = nameSprite(name);
  group.add(label);
  scene.add(group);
  const r = { group, aim, label, name, target: new THREE.Vector3(), yaw: 0, pitch: 0, alive: true, init: false };
  remotes.set(id, r);
  return r;
}

function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.group);
  remotes.delete(id);
}

// ================= Effects =================
const tracers = [];
function tracer(from, to, color = 0xffe08a) {
  const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  scene.add(line);
  tracers.push({ obj: line, t: 0.09 });

  const spark = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffcc66, transparent: true }));
  spark.position.copy(to);
  scene.add(spark);
  tracers.push({ obj: spark, t: 0.15 });
}
function updateTracers(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const tr = tracers[i];
    tr.t -= dt;
    tr.obj.material.opacity = Math.max(0, tr.t * 8);
    if (tr.t <= 0) {
      scene.remove(tr.obj);
      tr.obj.geometry.dispose(); tr.obj.material.dispose();
      tracers.splice(i, 1);
    }
  }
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

// ================= Networking =================
let ws = null, myName = '', lastSnap = [], lastSend = 0;

function connect() {
  myName = ui.name.value.trim().slice(0, 16) || 'Player';
  localStorage.setItem('arena-name', myName);
  ui.status.textContent = 'Подключение… (бесплатный сервер может просыпаться до минуты)';
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  // ?server=wss://host overrides; otherwise config.js; empty means same host as the page
  const url = new URLSearchParams(location.search).get('server') || SERVER_URL || `${proto}://${location.host}`;
  ws = new WebSocket(url);
  ws.onopen = () => { ws.send(JSON.stringify({ t: 'join', name: myName })); ui.status.textContent = ''; };
  ws.onclose = () => {
    ui.status.textContent = 'Соединение потеряно. Обновите страницу.';
    ui.overlay.style.display = 'flex';
    ui.play.style.display = 'none';
    document.exitPointerLock?.();
  };
  ws.onerror = () => { ui.status.textContent = 'Не удалось подключиться к серверу'; };
  ws.onmessage = (ev) => onMessage(JSON.parse(ev.data));
}

function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      me.id = m.id;
      break;

    case 'spawn':
      if (m.id === me.id) {
        me.pos.set(m.p[0], m.p[1], m.p[2]);
        me.vel.set(0, 0, 0);
        me.yaw = m.yaw; me.pitch = 0;
        me.hp = PLAYER.maxHp; me.alive = true; me.seq = m.seq;
        me.ammo = WEAPON.mag; me.reloading = false;
        ui.center.textContent = '';
        camera.visible = true;
      } else {
        const r = remotes.get(m.id);
        if (r) { r.target.fromArray(m.p); r.group.position.fromArray(m.p); r.alive = true; r.group.visible = true; }
      }
      break;

    case 'snap': {
      lastSnap = m.players;
      const seen = new Set();
      for (const p of m.players) {
        seen.add(p.id);
        if (p.id === me.id) { me.hp = p.hp; continue; }
        const r = remotes.get(p.id) || makeRemote(p.id, p.n);
        r.target.fromArray(p.p);
        r.yaw = p.y; r.pitch = p.pi; r.alive = p.a;
        if (!r.init) { r.group.position.copy(r.target); r.init = true; }
        r.group.visible = p.a;
      }
      for (const id of remotes.keys()) if (!seen.has(id)) removeRemote(id);
      break;
    }

    case 'leave':
      removeRemote(m.id);
      break;

    case 'shot': {
      const from = new THREE.Vector3().fromArray(m.o);
      // Start the tracer at the remote player's gun rather than their eye
      from.y -= 0.25;
      tracer(from, new THREE.Vector3().fromArray(m.e));
      const dist = from.distanceTo(me.pos);
      noiseBurst({ dur: 0.1, freq: 900, vol: Math.max(0.03, 0.35 - dist / 80) });
      break;
    }

    case 'hit':
      if (m.by === me.id) {
        showHitmarker(m.head);
        beep(m.head ? 1400 : 900, 0.06, 0.12);
      }
      if (m.target === me.id) {
        me.hp = m.hp;
        ui.dmg.style.transition = 'none';
        ui.dmg.style.opacity = 1;
        requestAnimationFrame(() => { ui.dmg.style.transition = 'opacity .5s'; ui.dmg.style.opacity = 0; });
        beep(140, 0.15, 0.2, 'sawtooth');
      }
      break;

    case 'kill':
      killfeed(`${nameOf(m.killer)} ${m.head ? '🎯' : '⟶'} ${nameOf(m.victim)}`);
      if (m.victim === me.id) {
        me.alive = false; me.hp = 0;
        ui.center.innerHTML = `Вас убил ${nameOf(m.killer)}<br><span style="font-size:18px;opacity:.8">Возрождение через 3 сек…</span>`;
      } else if (m.killer === me.id) {
        ui.center.innerHTML = `Вы убили ${nameOf(m.victim)}${m.head ? ' — в голову!' : ''}`;
        setTimeout(() => { if (me.alive) ui.center.textContent = ''; }, 1500);
      }
      break;

    case 'chat':
      killfeed(`<span style="opacity:.7">${esc(m.text)}</span>`);
      break;
  }
}

function sendState(now) {
  if (!ws || ws.readyState !== 1 || !me.alive || now - lastSend < 50) return;
  lastSend = now;
  const r = (v) => Math.round(v * 100) / 100;
  ws.send(JSON.stringify({ t: 'state', seq: me.seq, p: [r(me.pos.x), r(me.pos.y), r(me.pos.z)], yaw: r(me.yaw), pitch: r(me.pitch) }));
}

// ================= Shooting =================
const raycaster = new THREE.Raycaster();
raycaster.camera = camera; // needed for sprite (name tag) raycasts
function tryShoot(now) {
  if (!me.alive || me.reloading) return;
  if (now - me.lastShot < WEAPON.fireMs) return;
  if (me.ammo <= 0) { startReload(now); return; }
  me.lastShot = now;
  me.ammo--;

  const origin = new THREE.Vector3();
  camera.getWorldPosition(origin);
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);

  // Spread: tighter when aiming, wider when moving / in the air
  const moving = Math.hypot(me.vel.x, me.vel.z) > 1;
  const spread = (aiming ? 0.004 : 0.018) + (moving ? 0.015 : 0) + (me.onGround ? 0 : 0.03) + me.recoil * 0.01;
  dir.x += (Math.random() - 0.5) * spread;
  dir.y += (Math.random() - 0.5) * spread;
  dir.z += (Math.random() - 0.5) * spread;
  dir.normalize();

  // Local visual endpoint (server is authoritative for damage)
  raycaster.set(origin, dir);
  raycaster.far = WEAPON.range;
  const targets = [...worldMeshes];
  for (const r of remotes.values()) if (r.group.visible) targets.push(r.group);
  const hit = raycaster.intersectObjects(targets, true).find((h) => h.object.type === 'Mesh');
  const end = hit ? hit.point : origin.clone().addScaledVector(dir, WEAPON.range);

  const muzzle = new THREE.Vector3();
  flash.getWorldPosition(muzzle);
  tracer(muzzle, end);

  ws?.readyState === 1 && ws.send(JSON.stringify({ t: 'shoot', o: origin.toArray(), d: dir.toArray() }));

  // Recoil + effects
  me.pitch = Math.min(Math.PI / 2 - 0.01, me.pitch + (aiming ? 0.008 : 0.014));
  me.yaw += (Math.random() - 0.5) * 0.008;
  me.recoil = Math.min(me.recoil + 1, 6);
  flash.visible = true;
  flash.rotation.z = Math.random() * Math.PI;
  flashLight.intensity = 3;
  setTimeout(() => { flash.visible = false; flashLight.intensity = 0; }, 40);
  noiseBurst({ dur: 0.12, freq: 2200, vol: 0.35 });

  if (me.ammo === 0) startReload(now);
}

function startReload(now) {
  if (me.reloading || me.ammo === WEAPON.mag || !me.alive) return;
  me.reloading = true;
  me.reloadEnd = now + WEAPON.reloadMs;
  beep(500, 0.08, 0.08, 'triangle');
}

// ================= Input =================
const canvas = renderer.domElement;
const isLocked = () => document.pointerLockElement === canvas;

ui.play.onclick = () => {
  audio().resume();
  if (!ws) connect();
  canvas.requestPointerLock()?.catch?.(() => {});
};
ui.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') ui.play.click(); });

document.addEventListener('pointerlockchange', () => {
  if (isLocked()) {
    ui.overlay.style.display = 'none';
  } else {
    ui.overlay.style.display = 'flex';
    ui.play.textContent = 'ПРОДОЛЖИТЬ';
    ui.name.style.display = 'none';
    keys.clear(); mouseDown = false; aiming = false;
  }
});

document.addEventListener('mousemove', (e) => {
  if (!isLocked()) return;
  const sens = 0.0022 * (aiming ? 0.6 : 1);
  me.yaw -= e.movementX * sens;
  me.pitch -= e.movementY * sens;
  me.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, me.pitch));
});
document.addEventListener('mousedown', (e) => {
  if (!isLocked()) return;
  if (e.button === 0) mouseDown = true;
  if (e.button === 2) aiming = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) aiming = false;
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => {
  if (!isLocked()) return;
  keys.add(e.code);
  if (e.code === 'KeyR') startReload(performance.now());
  if (e.code === 'Tab') { e.preventDefault(); scoreboardOpen = true; }
});
document.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Tab') { e.preventDefault(); scoreboardOpen = false; }
});

// ================= HUD =================
function updateHUD(now) {
  ui.hp.textContent = me.hp;
  ui.hpfill.style.width = `${me.hp}%`;
  ui.hpfill.style.background = me.hp > 60 ? '#4ade80' : me.hp > 30 ? '#facc15' : '#ef4444';
  if (me.reloading) {
    const left = Math.max(0, (me.reloadEnd - now) / 1000);
    ui.reloadlbl.textContent = `Перезарядка ${left.toFixed(1)}с`;
  } else {
    ui.reloadlbl.textContent = 'Патроны';
  }
  ui.ammo.textContent = `${me.ammo} / ${WEAPON.mag}`;

  ui.sb.style.display = scoreboardOpen ? 'block' : 'none';
  if (scoreboardOpen) {
    const rows = [...lastSnap].sort((a, b) => b.k - a.k || a.d - b.d);
    ui.sbBody.innerHTML = rows.map((p) =>
      `<tr class="${p.id === me.id ? 'me' : ''}"><td>${esc(p.n)}</td><td class="n">${p.k}</td><td class="n">${p.d}</td></tr>`).join('');
  }
  ui.ping.textContent = `Игроков онлайн: ${lastSnap.length}`;

  if (hitTimer > 0) {
    hitTimer -= 1 / 60;
    if (hitTimer <= 0) { ui.hit.style.transition = 'opacity .15s'; ui.hit.style.opacity = 0; }
  }
}

// ================= Main loop =================
const clock = new THREE.Clock();
let bob = 0;
const tmpGun = new THREE.Vector3();

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();

  if (me.alive) {
    physics(dt);
    if (me.reloading && now >= me.reloadEnd) { me.reloading = false; me.ammo = WEAPON.mag; }
    if (mouseDown && isLocked()) tryShoot(now);
  }
  me.recoil = Math.max(0, me.recoil - dt * 8);

  // Camera
  if (me.seq === 0) {
    // Menu: slow orbit over the arena
    const a = now / 9000;
    camera.position.set(Math.sin(a) * 34, 16, Math.cos(a) * 34);
    me.yaw = a; me.pitch = -0.45;
  } else if (me.alive) {
    camera.position.set(me.pos.x, me.pos.y + PLAYER.eye, me.pos.z);
  } else {
    // Death cam: slowly sink and tilt
    camera.position.y = Math.max(me.pos.y + 0.4, camera.position.y - dt * 2);
  }
  camera.rotation.set(me.pitch, me.yaw, 0);
  const targetFov = aiming && me.alive ? 50 : 75;
  if (Math.abs(camera.fov - targetFov) > 0.1) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 14);
    camera.updateProjectionMatrix();
  }

  // Gun sway / bob / reload animation
  const speedXZ = Math.hypot(me.vel.x, me.vel.z);
  if (me.onGround) bob += dt * speedXZ * 1.6;
  tmpGun.copy(aiming ? GUN_ADS : GUN_HIP);
  const bobAmt = aiming ? 0.002 : 0.012;
  tmpGun.x += Math.cos(bob) * bobAmt * Math.min(1, speedXZ / 6);
  tmpGun.y += Math.abs(Math.sin(bob)) * bobAmt * Math.min(1, speedXZ / 6);
  tmpGun.z += me.recoil * 0.012;
  if (me.reloading) tmpGun.y -= 0.12;
  gun.position.lerp(tmpGun, Math.min(1, dt * 18));
  gun.rotation.x = me.reloading ? -0.5 : me.recoil * 0.02;
  gun.visible = me.alive;

  // Remote players: smooth toward latest snapshot
  for (const r of remotes.values()) {
    r.group.position.lerp(r.target, Math.min(1, dt * 15));
    let dy = r.yaw - r.group.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    r.group.rotation.y += dy * Math.min(1, dt * 15);
    r.aim.rotation.x = r.pitch;
  }

  updateTracers(dt);
  sendState(now);
  updateHUD(now);
  renderer.render(scene, camera);
}

frame();
