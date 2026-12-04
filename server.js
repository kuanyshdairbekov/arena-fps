import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MAP, PLAYER, HITBOX, WEAPONS, NET } from './public/map.js';
import { CROUCH, stepPlayer, stepNade } from './public/physics.js';
import { buildNav } from './nav.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const RESPAWN_MS = 3000;

// ---------- static file server ----------
const ROOTS = {
  '/vendor/': path.join(__dirname, 'node_modules', 'three', 'build'),
  '/': path.join(__dirname, 'public'),
};
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

const server = http.createServer((req, res) => {
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (urlPath === '/') urlPath = '/index.html';
  // When the page is served by this server, the game server is the same host
  if (urlPath === '/config.js') {
    res.writeHead(200, { 'Content-Type': MIME['.js'] });
    return res.end("export const SERVER_URL = '';\n");
  }
  if (urlPath === '/health') { res.writeHead(200); return res.end('ok'); }
  const prefix = urlPath.startsWith('/vendor/') ? '/vendor/' : '/';
  const root = ROOTS[prefix];
  const file = path.normalize(path.join(root, urlPath.slice(prefix.length)));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});


// ---------- game state ----------
const wss = new WebSocketServer({ server, perMessageDeflate: false });
const players = new Map(); // id -> player (humans and bots)
const nades = new Map();   // id -> grenade
let nextId = 1, nextNade = 1;

const SOLIDS = MAP.boxes;
const nav = buildNav(SOLIDS, MAP.bounds);
const ROAM = nav.reachableFrom(nav.nearest(MAP.spawns[0]));
console.log(`Nav graph: ${nav.nodes.length} points, ${ROAM.length} reachable`);

const pickups = MAP.pickups.map((d, i) => ({ i, type: d.type, p: d.p, active: true, at: 0 }));
const PICKUP_RESPAWN_MS = 20000;

function send(ws, msg) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
}
function broadcast(msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const p of players.values()) {
    if (p.id !== exceptId && p.ws?.readyState === 1) p.ws.send(data);
  }
}
const humans = () => [...players.values()].filter((p) => !p.isBot);
const bots = () => [...players.values()].filter((p) => p.isBot);

function pickSpawn(forId) {
  // Choose the spawn point farthest from all living enemies
  let best = MAP.spawns[0], bestScore = -1;
  for (const s of MAP.spawns) {
    let minD = Infinity;
    for (const p of players.values()) {
      if (p.id === forId || !p.alive) continue;
      minD = Math.min(minD, Math.hypot(p.p[0] - s[0], p.p[1] - s[1], p.p[2] - s[2]));
    }
    const score = (minD === Infinity ? 1000 : minD) + Math.random() * 6;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return best;
}

function spawn(p) {
  const [x, y, z] = pickSpawn(p.id);
  p.p = [x, y, z];
  p.c = false;
  p.hist = [];
  p.yaw = Math.atan2(x, z); // face the centre
  p.pitch = 0;
  p.hp = PLAYER.maxHp;
  p.alive = true;
  p.nades = WEAPONS.grenade.count;
  p.w = 'rifle';
  p.seq++;
  if (p.isBot) botRespawn(p);
  broadcast({ t: 'spawn', id: p.id, p: p.p, yaw: p.yaw, seq: p.seq });
}

// ---------- geometry ----------
// Ray vs AABB (slab method). Returns distance or Infinity.
function rayBox(o, d, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = 0, tmax = Infinity;
  const mins = [minX, minY, minZ], maxs = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < mins[i] || o[i] > maxs[i]) return Infinity;
    } else {
      let t1 = (mins[i] - o[i]) / d[i], t2 = (maxs[i] - o[i]) / d[i];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return Infinity;
    }
  }
  return tmin;
}
function raySphere(o, d, c, r) {
  const ox = o[0] - c[0], oy = o[1] - c[1], oz = o[2] - c[2];
  const bq = ox * d[0] + oy * d[1] + oz * d[2];
  const cq = ox * ox + oy * oy + oz * oz - r * r;
  const disc = bq * bq - cq;
  if (disc < 0) return Infinity;
  const t = -bq - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}
function worldHit(o, d, max) {
  let best = max;
  for (const b of SOLIDS) {
    const t = rayBox(o, d, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ);
    if (t < best) best = t;
  }
  return best;
}
function lineOfSight(a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...d);
  if (len < 1e-6) return true;
  return worldHit(a, d.map((v) => v / len), len) >= len - 0.05;
}
function norm(d) {
  if (!Array.isArray(d) || d.length !== 3 || !d.every(Number.isFinite)) return null;
  const len = Math.hypot(d[0], d[1], d[2]);
  return len < 1e-6 ? null : [d[0] / len, d[1] / len, d[2] / len];
}
const eyeOf = (p) => [p.p[0], p.p[1] + (p.c ? CROUCH.eye : PLAYER.eye), p.p[2]];
const isVec = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);

// ---------- lag compensation ----------
// Each player keeps ~1 s of positions; hits are tested where the shooter saw them.
function recordHistory(p, now) {
  p.hist.push({ t: now, p: p.p.slice(), c: p.c });
  while (p.hist.length && now - p.hist[0].t > 1000) p.hist.shift();
}
function stateAt(p, t) {
  const h = p.hist;
  if (!h.length || t >= h[h.length - 1].t) return { p: p.p, c: p.c };
  if (t <= h[0].t) return h[0];
  for (let i = h.length - 1; i > 0; i--) {
    const a = h[i - 1], b = h[i];
    if (a.t <= t && t <= b.t) {
      const k = (t - a.t) / Math.max(1, b.t - a.t);
      return { p: [a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k, a.p[2] + (b.p[2] - a.p[2]) * k], c: k < 0.5 ? a.c : b.c };
    }
  }
  return { p: p.p, c: p.c };
}
function rewindTime(shooter, now) {
  if (shooter.isBot) return now; // bots aim at the current position
  const rewind = Math.min(NET.maxRewindMs, (shooter.rtt || 0) / 2 + NET.interpMs);
  return now - rewind;
}

// ---------- damage ----------
function applyDamage(victim, attacker, dmg, w, head, from) {
  if (!victim.alive) return;
  victim.hp = Math.max(0, victim.hp - Math.round(dmg));
  if (victim.isBot && attacker !== victim) { victim.bot.lastHurtBy = attacker.id; victim.bot.hurtAt = Date.now(); }
  broadcast({ t: 'hit', by: attacker.id, target: victim.id, hp: victim.hp, head, w, from });
  if (victim.hp <= 0) {
    victim.alive = false;
    victim.deaths++;
    if (attacker !== victim) attacker.kills++;
    else attacker.kills = Math.max(0, attacker.kills - 1);
    broadcast({ t: 'kill', killer: attacker.id, victim: victim.id, head, w });
    setTimeout(() => { if (players.has(victim.id)) spawn(victim); }, RESPAWN_MS);
  }
}

function canFire(p, w, ms, now) {
  const last = p.lastFire[w] || 0;
  if (now - last < ms * 0.8) return false;
  p.lastFire[w] = now;
  return true;
}

function handleShoot(shooter, msg, now) {
  const def = WEAPONS[msg.w];
  if (!shooter.alive || !def || def.type !== 'gun') return;
  if (!canFire(shooter, msg.w, def.fireMs, now)) return;
  const o = msg.o;
  if (!isVec(o)) return;
  const eye = eyeOf(shooter);
  if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 2.5) return;
  const dirs = (Array.isArray(msg.d) ? msg.d : []).slice(0, def.pellets || 1).map(norm).filter(Boolean);
  if (!dirs.length) return;

  const t = rewindTime(shooter, now);
  const targets = [];
  for (const p of players.values()) {
    if (p !== shooter && p.alive) targets.push({ p, s: stateAt(p, t) });
  }

  const ends = [];
  const dmgBy = new Map(); // victim -> {dmg, head}
  for (const d of dirs) {
    let best = worldHit(o, d, def.range), victim = null, head = false;
    for (const { p, s } of targets) {
      const [x, y, z] = s.p;
      const headY = s.c ? HITBOX.crouchHeadY : HITBOX.headY;
      const top = s.c ? HITBOX.crouchTop : HITBOX.bodyTop;
      const th = raySphere(o, d, [x, y + headY, z], HITBOX.headR);
      if (th < best) { best = th; victim = p; head = true; }
      const h = HITBOX.bodyHalf;
      const tb = rayBox(o, d, x - h, y, z - h, x + h, y + top, z + h);
      if (tb < best) { best = tb; victim = p; head = false; }
    }
    ends.push([o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best]);
    if (victim) {
      let dmg = def.dmg * (head ? def.headMul : 1);
      if (def.falloffStart && best > def.falloffStart) {
        dmg *= Math.max(0.3, 1 - (best - def.falloffStart) / (def.range - def.falloffStart));
      }
      const acc = dmgBy.get(victim) || { dmg: 0, head: false };
      acc.dmg += dmg; acc.head = acc.head || head;
      dmgBy.set(victim, acc);
    }
  }
  broadcast({ t: 'shot', id: shooter.id, w: msg.w, o, e: ends }, shooter.id);
  for (const [victim, { dmg, head }] of dmgBy) applyDamage(victim, shooter, dmg, msg.w, head, eye);
}

function handleMelee(p, msg, now) {
  const def = WEAPONS.knife;
  if (!p.alive) return;
  const heavy = !!msg.heavy;
  if (!canFire(p, heavy ? 'knifeH' : 'knife', heavy ? def.heavyMs : def.fireMs, now)) return;
  const d = norm(msg.d);
  if (!d) return;
  const eye = eyeOf(p);
  broadcast({ t: 'swing', id: p.id }, p.id);
  const t = rewindTime(p, now);
  let best = null, bestDist = Infinity;
  for (const v of players.values()) {
    if (v === p || !v.alive) continue;
    const s = stateAt(v, t);
    const chest = [s.p[0], s.p[1] + (s.c ? 0.7 : 1.1), s.p[2]];
    const to = [chest[0] - eye[0], chest[1] - eye[1], chest[2] - eye[2]];
    const dist = Math.hypot(...to);
    if (dist > def.range + 0.4) continue;
    const cos = (to[0] * d[0] + to[1] * d[1] + to[2] * d[2]) / Math.max(dist, 1e-6);
    if (cos < (dist < 1 ? 0.3 : 0.75)) continue;
    if (!lineOfSight(eye, chest)) continue;
    if (dist < bestDist) { bestDist = dist; best = v; }
  }
  if (!best) return;
  // Backstab: attacker looks the same way the victim faces
  const vf = [-Math.sin(best.yaw), -Math.cos(best.yaw)];
  const back = vf[0] * d[0] + vf[1] * d[2] > 0.5;
  let dmg = heavy ? def.heavyDmg : def.dmg;
  if (back) dmg *= 2;
  applyDamage(best, p, dmg, 'knife', back, eye);
}

function handleNade(p, msg, now) {
  const def = WEAPONS.grenade;
  if (!p.alive || p.nades <= 0) return;
  if (!canFire(p, 'grenade', def.fireMs, now)) return;
  const o = msg.o, v = msg.v;
  if (!isVec(o) || !isVec(v)) return;
  const eye = eyeOf(p);
  if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 2.5) return;
  const speed = Math.hypot(...v);
  const maxSpeed = def.throwSpeed + 12;
  const vel = speed > maxSpeed ? v.map((c) => (c / speed) * maxSpeed) : v.slice();
  p.nades--;
  const id = nextNade++;
  nades.set(id, { id, owner: p.id, p: o.slice(), v: vel, explodeAt: now + def.fuseMs });
  const k = Number.isFinite(msg.k) ? msg.k : undefined;
  broadcast({ t: 'throw', id: p.id, n: id, p: o, v: vel, k });
}

function explode(n) {
  const def = WEAPONS.grenade;
  const owner = players.get(n.owner);
  broadcast({ t: 'boom', n: n.id, p: n.p });
  for (const v of players.values()) {
    if (!v.alive) continue;
    const chest = [v.p[0], v.p[1] + (v.c ? 0.6 : 1.0), v.p[2]];
    const dist = Math.hypot(chest[0] - n.p[0], chest[1] - n.p[1], chest[2] - n.p[2]);
    if (dist > def.radius) continue;
    const from = [n.p[0], n.p[1] + 0.3, n.p[2]];
    if (!lineOfSight(from, chest) && !lineOfSight(from, eyeOf(v))) continue;
    let dmg = def.dmg * (1 - dist / def.radius);
    if (v.id === n.owner) dmg *= 0.5;
    if (owner) applyDamage(v, owner, dmg, 'grenade', false, n.p);
  }
}

// ---------- pickups ----------
function pickupTick(now) {
  for (const pk of pickups) {
    if (!pk.active) {
      if (now >= pk.at) { pk.active = true; broadcast({ t: 'pk', i: pk.i, a: 1 }); }
      continue;
    }
    for (const p of players.values()) {
      if (p.isBot || !p.alive) continue;
      if (Math.hypot(p.p[0] - pk.p[0], p.p[2] - pk.p[2]) > 1.3 || Math.abs(p.p[1] - pk.p[1]) > 1.2) continue;
      if (pk.type === 'ammo') {
        if (!p.na && p.nades >= WEAPONS.grenade.max) continue;
        p.nades = Math.min(WEAPONS.grenade.max, p.nades + 1);
      } else {
        if (p.hp >= PLAYER.maxHp) continue;
        p.hp = Math.min(PLAYER.maxHp, p.hp + 50);
      }
      pk.active = false;
      pk.at = now + PICKUP_RESPAWN_MS;
      send(p.ws, { t: 'pickup', kind: pk.type, hp: p.hp, g: p.nades });
      broadcast({ t: 'pk', i: pk.i, a: 0, by: p.id });
      break;
    }
  }
}

// ---------- bots ----------
const BOT_NAMES = ['Жнец', 'Призрак', 'Ворон', 'Кошмар', 'Тень', 'Палач', 'Шакал', 'Демон', 'Чума', 'Мрак'];
const MAX_BOTS = 10;
const DIFF = {
  easy: { react: 750, aimErr: 0.06, turn: 4, range: 40, fov: 0.55, rate: 2.2, head: 0 },
  normal: { react: 450, aimErr: 0.032, turn: 7, range: 60, fov: 0.35, rate: 1.5, head: 0.12 },
  hard: { react: 240, aimErr: 0.016, turn: 11, range: 85, fov: 0.15, rate: 1.15, head: 0.3 },
};
const BOT_GUNS = [['rifle', 0.45], ['pistol', 0.2], ['shotgun', 0.2], ['sniper', 0.15]];
const DIFF_NAME = { easy: 'лёгкий', normal: 'обычный', hard: 'сложный' };

function addBot(diff) {
  const used = new Set(bots().map((b) => b.name));
  const name = BOT_NAMES.find((n) => !used.has(n)) || `Бот${nextId}`;
  const b = {
    id: nextId++, ws: null, isBot: true, name,
    p: [0, 0, 0], c: false, hist: [], yaw: 0, pitch: 0, w: 'rifle',
    hp: PLAYER.maxHp, alive: false, seq: 0, rtt: 0,
    kills: 0, deaths: 0, lastFire: {}, nades: 0, na: false,
    bot: { diff: DIFF[diff] ? diff : 'normal' },
  };
  players.set(b.id, b);
  spawn(b);
  return b;
}
function removeBot(b) {
  players.delete(b.id);
  broadcast({ t: 'leave', id: b.id });
}

function botRespawn(b) {
  let r = Math.random(), w = 'rifle';
  for (const [name, chance] of BOT_GUNS) { if ((r -= chance) <= 0) { w = name; break; } }
  b.w = w;
  Object.assign(b.bot, {
    st: { pos: { x: b.p[0], y: b.p[1], z: b.p[2] }, vel: { x: 0, y: 0, z: 0 }, onGround: true, crouch: false },
    path: null, pi: 0, nextPath: 0, target: null, visible: false, reactAt: 0,
    lastSeen: null, lastSeenAt: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeUntil: 0,
    ammo: WEAPONS[w].mag, reloadUntil: 0, nextShot: 0, nextSense: 0,
    stuckAt: Date.now() + 1000, stuckPos: b.p.slice(), stuck: 0, lastHurtBy: null, hurtAt: 0, idleUntil: 0,
  });
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

function botPathTo(b, pos, now) {
  const B = b.bot;
  if (now < B.nextPath) return;
  B.nextPath = now + 900;
  const path = nav.path(nav.nearest(b.p), nav.nearest(pos, 4));
  B.path = path && path.length ? path : null;
  B.pi = 0;
}

function botTick(b, now, dt) {
  const B = b.bot, D = DIFF[B.diff];
  if (!b.alive) return;
  const eye = eyeOf(b);

  // ---- perception (10 Hz): nearest visible enemy, attackers are noticed from any side
  if (now >= B.nextSense) {
    B.nextSense = now + 100;
    const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
    let best = null, bestScore = Infinity;
    for (const v of players.values()) {
      if (v === b || !v.alive) continue;
      const tp = [v.p[0], v.p[1] + (v.c ? 0.9 : 1.4), v.p[2]];
      const dx = tp[0] - eye[0], dz = tp[2] - eye[2];
      const dist = Math.hypot(dx, tp[1] - eye[1], dz);
      if (dist > D.range) continue;
      const hurt = B.lastHurtBy === v.id && now - B.hurtAt < 2500;
      const facing = (fx * dx + fz * dz) / Math.max(1e-6, Math.hypot(dx, dz));
      if (!hurt && dist > 6 && facing < D.fov) continue;
      if (!lineOfSight(eye, tp)) continue;
      const score = dist - (hurt ? 25 : 0) - (v.id === B.target ? 6 : 0);
      if (score < bestScore) { bestScore = score; best = v; }
    }
    if (best) {
      if (B.target !== best.id || now - B.lastSeenAt > 1500) {
        B.reactAt = now + D.react * (0.7 + Math.random() * 0.6);
        B.headAim = Math.random() < D.head;
      }
      B.target = best.id; B.visible = true;
      B.lastSeen = best.p.slice(); B.lastSeenAt = now;
    } else {
      B.visible = false;
    }
  }
  let target = B.visible ? players.get(B.target) : null;
  if (target && !target.alive) { target = null; B.visible = false; B.lastSeenAt = 0; }

  // ---- reload
  const def = WEAPONS[b.w];
  if (B.ammo <= 0 && !B.reloadUntil) B.reloadUntil = now + def.reloadMs;
  if (B.reloadUntil && now >= B.reloadUntil) { B.reloadUntil = 0; B.ammo = def.mag; }

  // ---- movement intent
  let mx = 0, mz = 0, speedMul = 1;
  const followPath = () => {
    if (!B.path) return false;
    let node = nav.nodes[B.path[B.pi]];
    while (node && Math.hypot(node.x - b.p[0], node.z - b.p[2]) < 0.45 && Math.abs(node.y - b.p[1]) < 1.2) {
      B.pi++;
      node = nav.nodes[B.path[B.pi]];
    }
    if (!node) { B.path = null; return false; }
    const dx = node.x - b.p[0], dz = node.z - b.p[2], d = Math.hypot(dx, dz) || 1;
    mx = dx / d; mz = dz / d;
    return true;
  };
  if (target) {
    const dx = target.p[0] - b.p[0], dz = target.p[2] - b.p[2], dist = Math.hypot(dx, dz) || 1;
    const want = { shotgun: 5, pistol: 14, sniper: 30, rifle: 18 }[b.w] ?? 15;
    if (dist > want + 10) {
      botPathTo(b, target.p, now);
      followPath();
      speedMul = 0.85;
    } else {
      if (now >= B.strafeUntil) { B.strafe = -B.strafe; B.strafeUntil = now + 500 + Math.random() * 1100; }
      const ux = dx / dist, uz = dz / dist;
      const approach = dist > want ? 0.5 : dist < want * 0.5 ? -0.4 : 0;
      mx = -uz * B.strafe + ux * approach;
      mz = ux * B.strafe + uz * approach;
      const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
      speedMul = 0.65;
      B.path = null;
    }
  } else if (B.lastSeen && now - B.lastSeenAt < 7000) {
    // Hunt: go where the enemy was last seen
    if (!B.path) botPathTo(b, B.lastSeen, now);
    if (!followPath()) B.lastSeenAt = 0;
  } else {
    // Roam between random reachable points
    if (!B.path && now >= B.idleUntil) {
      const goal = nav.nodes[ROAM[Math.floor(Math.random() * ROAM.length)]];
      B.nextPath = 0;
      botPathTo(b, [goal.x, goal.y, goal.z], now);
    }
    if (!followPath() && B.idleUntil < now) B.idleUntil = now + 300 + Math.random() * 1200;
  }

  // ---- stuck detection: jump, then give up on the path
  let jump = false;
  if (now >= B.stuckAt) {
    const moved = Math.hypot(b.p[0] - B.stuckPos[0], b.p[2] - B.stuckPos[2]);
    if ((mx || mz) && moved < 0.5) {
      B.stuck++;
      jump = true;
      B.strafe = -B.strafe;
      if (B.stuck >= 3) { B.path = null; B.stuck = 0; B.nextPath = 0; B.lastSeenAt = 0; }
    } else B.stuck = 0;
    B.stuckAt = now + 1000;
    B.stuckPos = b.p.slice();
  }

  // ---- aim: smooth turn towards the target, or the walking direction
  let wantYaw = b.yaw, wantPitch = 0;
  if (target) {
    const aimY = target.c ? (B.headAim ? HITBOX.crouchHeadY : 0.7) : (B.headAim ? HITBOX.headY : 1.15);
    const dx = target.p[0] - eye[0], dy = target.p[1] + aimY - eye[1], dz = target.p[2] - eye[2];
    wantYaw = Math.atan2(-dx, -dz);
    wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
  } else if (mx || mz) {
    wantYaw = Math.atan2(-mx, -mz);
  }
  const k = Math.min(1, D.turn * dt);
  b.yaw = wrapAngle(b.yaw + wrapAngle(wantYaw - b.yaw) * k);
  b.pitch += (wantPitch - b.pitch) * k;

  // ---- shoot
  if (target && now >= B.reactAt && !B.reloadUntil && now >= B.nextShot) {
    const err = Math.abs(wrapAngle(wantYaw - b.yaw)) + Math.abs(wantPitch - b.pitch);
    if (err < 0.15) {
      const dirs = [];
      for (let i = 0; i < (def.pellets || 1); i++) {
        const y = b.yaw + gauss() * D.aimErr + (def.pellets ? (Math.random() - 0.5) * def.spread * 2 : 0);
        const pi = b.pitch + gauss() * D.aimErr + (def.pellets ? (Math.random() - 0.5) * def.spread * 2 : 0);
        dirs.push([-Math.sin(y) * Math.cos(pi), Math.sin(pi), -Math.cos(y) * Math.cos(pi)]);
      }
      B.ammo--;
      B.nextShot = now + def.fireMs * D.rate * (def.auto ? 1 : 1.3) + (def.auto && Math.random() < 0.15 ? 350 : 0);
      handleShoot(b, { w: b.w, o: eye, d: dirs }, now);
    }
  }

  // ---- physics (same code as the players' client)
  const speed = PLAYER.speed * def.speedMul * speedMul;
  stepPlayer(B.st, { wx: mx, wz: mz, speed, jump, crouch: false }, dt, SOLIDS);
  if (B.st.pos.y < -20) { spawn(b); return; }
  b.p = [B.st.pos.x, B.st.pos.y, B.st.pos.z];
  recordHistory(b, now);
}

// ---------- connections ----------
wss.on('connection', (ws) => {
  let me = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const now = Date.now();

    if (msg.t === 'ping') {
      // Echo for client RTT; the client also tells us its measured RTT
      send(ws, { t: 'pong', c: msg.c, s: now });
      if (me && Number.isFinite(msg.rtt)) me.rtt = Math.max(0, Math.min(1000, msg.rtt));
      return;
    }

    if (msg.t === 'join' && !me) {
      const name = String(msg.name || '').replace(/[^\p{L}\p{N} _\-]/gu, '').trim().slice(0, 16) || `Player${nextId}`;
      me = {
        id: nextId++, ws, name, isBot: false,
        p: [0, 0, 0], c: false, hist: [], yaw: 0, pitch: 0, w: 'rifle',
        hp: PLAYER.maxHp, alive: false, seq: 0, rtt: 0,
        kills: 0, deaths: 0, lastFire: {}, nades: 0, na: false,
      };
      players.set(me.id, me);
      send(ws, { t: 'welcome', id: me.id, ts: now, pk: pickups.map((p) => (p.active ? 1 : 0)) });
      broadcast({ t: 'chat', text: `${name} присоединился` });
      spawn(me);
      console.log(`+ ${name} (#${me.id}) — players: ${players.size}`);
      return;
    }
    if (!me) return;

    switch (msg.t) {
      case 'state':
        // Ignore stale updates from before the latest respawn
        if (!me.alive || msg.seq !== me.seq) return;
        if (isVec(msg.p)) {
          me.p = msg.p;
          me.c = !!msg.c;
          recordHistory(me, now);
        }
        if (Number.isFinite(msg.yaw)) me.yaw = msg.yaw;
        if (Number.isFinite(msg.pitch)) me.pitch = msg.pitch;
        if (WEAPONS[msg.w]) me.w = msg.w;
        me.na = !!msg.na;
        break;
      case 'shoot': handleShoot(me, msg, now); break;
      case 'melee': handleMelee(me, msg, now); break;
      case 'nade': handleNade(me, msg, now); break;
      case 'bots': {
        if (msg.action === 'add') {
          const n = Math.max(1, Math.min(5, Number(msg.n) || 1));
          const added = [];
          for (let i = 0; i < n && bots().length < MAX_BOTS; i++) added.push(addBot(msg.difficulty).name);
          if (added.length) broadcast({ t: 'chat', text: `${me.name} добавил ботов (${DIFF_NAME[DIFF[msg.difficulty] ? msg.difficulty : 'normal']}): ${added.join(', ')}` });
          else send(ws, { t: 'chat', text: `Максимум ${MAX_BOTS} ботов` });
        } else if (msg.action === 'clear') {
          const list = bots();
          for (const b of list) removeBot(b);
          if (list.length) broadcast({ t: 'chat', text: `${me.name} убрал ботов` });
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    if (!me) return;
    players.delete(me.id);
    broadcast({ t: 'leave', id: me.id });
    broadcast({ t: 'chat', text: `${me.name} вышел` });
    // Bots only play while people are online
    if (!humans().length) for (const b of bots()) removeBot(b);
    console.log(`- ${me.name} (#${me.id}) — players: ${players.size}`);
  });
});

// ---------- simulation loop ----------
const r2 = (v) => Math.round(v * 100) / 100;
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;

  // Grenades: fixed sub-steps for stable bouncing
  for (const n of nades.values()) {
    const sub = 4;
    for (let i = 0; i < sub; i++) stepNade(n, dt / sub, SOLIDS);
    if (now >= n.explodeAt) { explode(n); nades.delete(n.id); }
  }

  if (!players.size) return;
  for (const b of bots()) botTick(b, now, dt);
  pickupTick(now);

  const list = [];
  for (const p of players.values()) {
    const s = {
      id: p.id, n: p.name,
      p: p.p.map(r2), y: r2(p.yaw), pi: r2(p.pitch), w: p.w,
      hp: p.hp, a: p.alive, k: p.kills, d: p.deaths, g: p.nades, r: Math.round(p.rtt),
    };
    if (p.c) s.c = 1;
    if (p.isBot) s.b = 1;
    list.push(s);
  }
  const nl = [];
  for (const n of nades.values()) nl.push({ id: n.id, p: n.p.map(r2), v: n.v.map(r2) });
  broadcast({ t: 'snap', ts: now, players: list, nades: nl });
}, NET.tickMs);

server.listen(PORT, () => {
  console.log(`\n  Arena FPS server is running`);
  console.log(`  Local:   http://localhost:${PORT}`);
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const i of ifaces || []) {
      if (i.family === 'IPv4' && !i.internal) console.log(`  Network: http://${i.address}:${PORT}`);
    }
  }
  console.log('');
});
