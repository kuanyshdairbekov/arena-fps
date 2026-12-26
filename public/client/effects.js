// Effects: tracers, sparks, smoke, explosions, rockets and grenades in flight.
import * as THREE from 'three';
import { WEAPONS } from '../map.js';
import { stepNade } from '../physics.js';
import { NADES } from '../map.js';
import { IS_TOUCH } from '../touch.js';
import { play, bulletFx } from '../audio.js';
import { rocketMesh, nadeMesh } from '../models.js';
import { shared, late } from './state.js';
import { me } from './player.js';
import { ui, flashScreen } from './ui.js';
import { scene, fx } from './scene.js';
import { solids, flashLightAt } from './world.js';
import './remotes.js'; // loaded first

// ================= Effects =================
const sparkGeo = new THREE.SphereGeometry(0.05, 6, 6);
function tracer(from, to, color = 0xffe08a, life = 0.08) {
  bulletFx(from, to);
  if (document.hidden || fx.length > 150) return; // nothing to see; don't pile up effects
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  scene.add(line);
  fx.push({ obj: line, t: life, max: life });
  const spark = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color: 0xffcc66, transparent: true }));
  spark.position.copy(to);
  scene.add(spark);
  fx.push({ obj: spark, t: 0.15, max: 0.15, smoke: true });
}
// Explosion: bright core, fireball, rolling dark smoke, flying debris and a flash of light
// Soft puff texture for smoke and fire billboards
const puffTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = 64 + (Math.random() - 0.5) * 50, y = 64 + (Math.random() - 0.5) * 50, r = 18 + Math.random() * 28;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
function puff(at, color, f, additive = false) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color, transparent: true, depthWrite: false, rotation: Math.random() * 6.28,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
  s.position.copy(at).add(f.off || new THREE.Vector3());
  s.scale.setScalar(f.base);
  scene.add(s);
  fx.push({ obj: s, smoke: true, ...f });
  return s;
}
const debrisGeo = new THREE.BoxGeometry(0.06, 0.04, 0.05);
function explosionFx(p) {
  const at = new THREE.Vector3().fromArray(p);
  puff(at, 0xfff2c8, { t: 0.2, max: 0.2, base: 2.5, grow: 1.5, op: 1 }, true);
  for (let i = 0; i < 8; i++) {
    const off = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.5, Math.random() - 0.5).multiplyScalar(1.4);
    puff(at, i % 2 ? 0xff7a1a : 0xffae40, { t: 0.45 + Math.random() * 0.25, max: 0.7, base: 1.6 + Math.random(), grow: 1.4, op: 1, off, vel: off.clone().multiplyScalar(2.5) }, true);
  }
  for (let i = 0; i < 12; i++) {
    const off = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5).multiplyScalar(1.8);
    const v = 0.16 + Math.random() * 0.14;
    puff(at, new THREE.Color(v, v * 0.97, v * 0.93), { t: 2.4 + Math.random() * 1.2, max: 3.6, base: 1.6 + Math.random(), grow: 1.6, op: 0.85, off,
      vel: new THREE.Vector3(off.x * 0.5, 0.9 + Math.random() * 0.8, off.z * 0.5) });
  }
  for (let i = 0; i < 14; i++) {
    const vel = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.3, Math.random() - 0.5).normalize().multiplyScalar(6 + Math.random() * 8);
    const m = new THREE.Mesh(debrisGeo, new THREE.MeshStandardMaterial({ color: 0x3a342c, roughness: 1, transparent: true }));
    m.position.copy(at);
    scene.add(m);
    fx.push({ obj: m, smoke: true, t: 0.9, max: 0.9, op: 1, vel, g: 18 });
  }
  flashLightAt(at.clone().setY(at.y + 0.5), 0xffa040, 60, 28, 0.35);
  // scorch mark
  const scorch = new THREE.Mesh(new THREE.CircleGeometry(1.4, 20), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.set(at.x, 0.02, at.z);
  if (at.y < 1.2) { scene.add(scorch); fx.push({ obj: scorch, t: 12, max: 12, op: 0.6 }); }
}
function blastFx(p) {
  explosionFx(p);
  play('explosion', { at: p, vol: 1.4, maxDist: 200 });
  const d = me.pos.distanceTo(new THREE.Vector3().fromArray(p));
  shared.shake = Math.max(shared.shake, Math.max(0, 1 - d / 18));
  if (d < 8) flashScreen(ui.flash, 0.5 * (1 - d / 8), 0.6);
}
// Rockets from the launcher: fly almost straight with a smoke trail, explode on impact
const rocketObjs = new Map();   // server id -> rocket
const localRockets = new Map(); // my token -> rocket until the server confirms it
shared.rocketToken = 1;

// One template; every rocket is a clone sharing its geometry and materials
// (building a new one per shot leaked GPU buffers that were never freed)
const rocketTpl = (() => {
  const g = rocketMesh();
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const fire = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc070 }));
  fire.position.z = -0.32; fire.scale.set(1, 1, 2.5);
  g.add(fire);
  return g;
})();
function addRocket(p, v) {
  const g = rocketTpl.clone();
  g.position.fromArray(p);
  scene.add(g);
  return { obj: g, p: p.slice(), v: v.slice(), born: performance.now(), hit: 0, puff: 0 };
}
function dropRocket(k) { scene.remove(k.obj); }
const tmpLook = new THREE.Vector3();
function stepRockets(dt) {
  const g = WEAPONS.rpg.gravity, now = performance.now();
  for (const map of [rocketObjs, localRockets]) {
    for (const [id, k] of map) {
      if (k.hit) { if (now > k.hit) { dropRocket(k); map.delete(id); } continue; }
      k.p[0] += k.v[0] * dt; k.p[1] += k.v[1] * dt - 0.5 * g * dt * dt; k.p[2] += k.v[2] * dt;
      k.v[1] -= g * dt;
      k.obj.position.fromArray(k.p);
      k.obj.lookAt(tmpLook.set(k.p[0] + k.v[0], k.p[1] + k.v[1], k.p[2] + k.v[2]));
      // smoke trail
      k.puff -= dt;
      if (k.puff <= 0) {
        k.puff = 0.016;
        const at = k.obj.position.clone().addScaledVector(tmpLook.set(k.v[0], k.v[1], k.v[2]).normalize(), -0.45);
        puff(at, 0xd6d2ca, { t: 1.6, max: 1.6, base: 0.25, grow: 4, op: 0.55, vel: new THREE.Vector3(0, 0.25, 0) });
      }
      // hide inside walls right away; the server's 'rx' says where it blew up
      if (solids.some((b) => k.p[0] > b.minX && k.p[0] < b.maxX && k.p[1] > b.minY && k.p[1] < b.maxY && k.p[2] > b.minZ && k.p[2] < b.maxZ)) {
        k.obj.visible = false; k.hit = now + 400;
        continue;
      }
      if (now - k.born > 4500) { dropRocket(k); map.delete(id); }
    }
  }
}

function updateFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.t -= dt;
    const k = Math.max(0, f.t / f.max);
    if (f.light) f.obj.intensity = (f.power ?? 30) * k;
    else {
      f.obj.material.opacity = k * (f.op ?? 0.9);
      if (f.grow) f.obj.scale.setScalar((f.base ?? 1) * (1 + (1 - k) * f.grow));
      if (f.vel) { f.obj.position.addScaledVector(f.vel, dt); f.vel.y -= (f.g ?? 0) * dt; }
    }
    if (f.t <= 0 && f.pooled) { f.obj.intensity = 0; fx.splice(i, 1); continue; }
    if (f.t <= 0) {
      scene.remove(f.obj);
      if (!f.smoke) f.obj.geometry?.dispose();
      f.obj.material?.dispose?.();
      fx.splice(i, 1);
    }
  }
}
shared.shake = 0;

// Grenades in flight: simulated locally with the same physics as the server
// (so bounces look smooth), corrected from snapshots if they drift apart.
const nadeObjs = new Map();   // server id -> { mesh, p, v }
const localNades = new Map(); // my throw token -> same, until the server confirms it

shared.nadeToken = 1;
const nadeTpl = nadeMesh();
// smoke and flash grenades are cans with a coloured band
function canMesh(body, band) {
  const g = new THREE.Group();
  const can = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.17, 12), new THREE.MeshStandardMaterial({ color: body, roughness: 0.6, metalness: 0.4 }));
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 12), new THREE.MeshStandardMaterial({ color: band, roughness: 0.7 }));
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.045, 8), new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.5, metalness: 0.6 }));
  ring.position.y = 0.03; top.position.y = 0.105;
  g.add(can, ring, top);
  g.scale.setScalar(1.3);
  return g;
}
const nadeTpls = { he: nadeTpl, smoke: canMesh(0x59645a, 0xe6e6e0), flash: canMesh(0xb9c0c9, 0x2f6fe0) };
function addNade(p, v, kind = 'he') {
  const mesh = (nadeTpls[kind] || nadeTpl).clone();
  mesh.position.fromArray(p);
  scene.add(mesh);
  return { mesh, p: p.slice(), v: v.slice(), born: performance.now(), lastBounce: 0, kind };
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
    if (!n) { n = addNade(s.p, s.v || [0, 0, 0], s.kd); nadeObjs.set(s.id, n); continue; }
    const err = Math.hypot(n.p[0] - s.p[0], n.p[1] - s.p[1], n.p[2] - s.p[2]);
    if (err > 0.8 && s.v) { n.p = s.p.slice(); n.v = s.v.slice(); }
  }
  for (const [id, n] of nadeObjs) {
    if (!seen.has(id) && performance.now() - n.born > 500) { dropNade(n); nadeObjs.delete(id); }
  }
}

// ---- Smoke: a cloud that stands where the grenade stopped ----
// Bots do not see through it (the server checks the same sphere), name tags and aim help neither.
const smokes = []; // { id, p, born, until, group, bits }
const smokeFx = document.getElementById('smokefx');
function addSmoke(id, p, ms) {
  if (smokes.some((s) => s.id === id)) return;
  const R = NADES.smoke.radius, group = new THREE.Group(), bits = [];
  for (let i = 0; i < (IS_TOUCH ? 13 : 20); i++) {
    const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * R * 0.72, shade = 0.46 + Math.random() * 0.22;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: new THREE.Color(shade, shade, shade * 1.03), transparent: true, depthWrite: false, opacity: 0, rotation: Math.random() * 6.283 }));
    s.position.set(Math.cos(a) * d, 0.5 + Math.random() * 2.6, Math.sin(a) * d);
    s.scale.setScalar(R * (1.0 + Math.random() * 0.5));
    s.renderOrder = 5;
    group.add(s);
    bits.push({ s, home: s.position.clone(), ph: Math.random() * 6.283, turn: (Math.random() - 0.5) * 0.25 });
  }
  group.position.fromArray(p);
  scene.add(group);
  const now = performance.now(), fresh = ms > NADES.smoke.ms - 2000;
  smokes.push({ id, p, born: fresh ? now : now - 3000, until: now + ms, group, bits });
  const n = nadeObjs.get(id); if (n) { dropNade(n); nadeObjs.delete(id); }
  if (fresh) play('smoke_hiss', { at: p, vol: 1, maxDist: 45 });
}
function clearSmokes() {
  for (const s of smokes) scene.remove(s.group);
  smokes.length = 0;
  smokeFx.style.opacity = 0;
}
const smokeAt = new THREE.Vector3(), bitAt = new THREE.Vector3();
function stepSmokes(dt, now, eye) {
  let inside = 0;
  const R = NADES.smoke.radius;
  for (let i = smokes.length - 1; i >= 0; i--) {
    const c = smokes[i], left = c.until - now;
    if (left <= 0) { scene.remove(c.group); smokes.splice(i, 1); continue; }
    const k = Math.min(1, (now - c.born) / 1400) * Math.min(1, left / 3500), grow = 0.35 + 0.65 * Math.min(1, (now - c.born) / 1800);
    c.group.scale.setScalar(grow);
    for (const b of c.bits) {
      b.s.position.set(b.home.x + Math.sin(now / 2300 + b.ph) * 0.35, b.home.y + Math.sin(now / 3100 + b.ph * 2) * 0.2, b.home.z + Math.cos(now / 2700 + b.ph) * 0.35);
      b.s.material.rotation += b.turn * dt;
      // a puff right in front of the eyes is not drawn: the grey over the screen stands in for it
      const near = b.s.getWorldPosition(bitAt).distanceTo(eye);
      const o = 0.8 * k * Math.max(0, Math.min(1, (near - 0.8) / 2.2));
      b.s.material.opacity = o; b.s.visible = o > 0.02;
    }
    const d = smokeAt.set(c.p[0], c.p[1] + 1.2, c.p[2]).distanceTo(eye);
    inside = Math.max(inside, k * Math.max(0, Math.min(1, (R * 0.95 - d) / (R * 0.45))));
  }
  const o = (inside * 0.93).toFixed(2);
  if (smokeFx.style.opacity !== o) smokeFx.style.opacity = o;
}

// ---- Flash: a white screen and ringing ears for whoever saw it go off ----
const blindFx = document.getElementById('blind');
let blindTimer = 0;
function flashFx(id, p) {
  const n = nadeObjs.get(id); if (n) { dropNade(n); nadeObjs.delete(id); }
  const at = new THREE.Vector3().fromArray(p);
  puff(at, 0xffffff, { t: 0.25, max: 0.25, base: 1.2, grow: 14, op: 1 }, true);
  puff(at, 0xdfe6ee, { t: 0.9, max: 0.9, base: 0.6, grow: 2.2, op: 0.5 });
  play('flash_bang', { at: p, vol: 1.6, maxDist: 110 });
}
// k: 0 to 1, how badly; ms: for how long (the server works both out, see flashPower in map.js)
function blind(k, ms) {
  clearTimeout(blindTimer);
  blindFx.style.transition = 'none';
  blindFx.style.opacity = Math.min(1, k * 1.7);
  play('flash_ring', { vol: Math.min(1, 0.3 + k) });
  blindTimer = setTimeout(() => { blindFx.style.transition = `opacity ${(ms * 0.6 / 1000).toFixed(2)}s ease-in`; blindFx.style.opacity = 0; }, ms * 0.4);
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
  const { o, v } = late.nadeLaunch();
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

export {
  sparkGeo, tracer, puffTex, puff, debrisGeo, blastFx, rocketObjs, localRockets, rocketTpl, addRocket, dropRocket,
  stepRockets, updateFx, nadeObjs, localNades, nadeTpl, addNade, dropNade, stepNades, syncNades, arcLine, arcMarker,
  arcDots, updateArc, smokes, addSmoke, clearSmokes, stepSmokes, flashFx, blind,
};
