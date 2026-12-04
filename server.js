import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MAP, PLAYER, HITBOX, WEAPONS, NET, NADE } from './public/map.js';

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
const players = new Map(); // id -> player
const nades = new Map();   // id -> grenade
let nextId = 1, nextNade = 1;

const AABBS = [MAP.ground, ...MAP.boxes];

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}
function broadcast(msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const p of players.values()) {
    if (p.id !== exceptId && p.ws.readyState === 1) p.ws.send(data);
  }
}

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
  p.hist = [];
  p.yaw = Math.atan2(x, z); // face the centre
  p.pitch = 0;
  p.hp = PLAYER.maxHp;
  p.alive = true;
  p.nades = WEAPONS.grenade.count;
  p.w = 'rifle';
  p.seq++;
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
  for (const b of AABBS) {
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
const eyeOf = (p) => [p.p[0], p.p[1] + PLAYER.eye, p.p[2]];

// ---------- lag compensation ----------
// Each player keeps ~1 s of positions; hits are tested where the shooter saw them.
function recordHistory(p, now) {
  p.hist.push({ t: now, p: p.p.slice() });
  while (p.hist.length && now - p.hist[0].t > 1000) p.hist.shift();
}
function positionAt(p, t) {
  const h = p.hist;
  if (!h.length || t >= h[h.length - 1].t) return p.p;
  if (t <= h[0].t) return h[0].p;
  for (let i = h.length - 1; i > 0; i--) {
    const a = h[i - 1], b = h[i];
    if (a.t <= t && t <= b.t) {
      const k = (t - a.t) / Math.max(1, b.t - a.t);
      return [a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k, a.p[2] + (b.p[2] - a.p[2]) * k];
    }
  }
  return p.p;
}
function rewindTime(shooter, now) {
  const rewind = Math.min(NET.maxRewindMs, (shooter.rtt || 0) / 2 + NET.interpMs);
  return now - rewind;
}

// ---------- damage ----------
function applyDamage(victim, attacker, dmg, w, head, from) {
  if (!victim.alive) return;
  victim.hp = Math.max(0, victim.hp - Math.round(dmg));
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
  if (!Array.isArray(o) || o.length !== 3 || !o.every(Number.isFinite)) return;
  const eye = eyeOf(shooter);
  if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 2.5) return;
  const dirs = (Array.isArray(msg.d) ? msg.d : []).slice(0, def.pellets || 1).map(norm).filter(Boolean);
  if (!dirs.length) return;

  const t = rewindTime(shooter, now);
  const targets = [];
  for (const p of players.values()) {
    if (p !== shooter && p.alive) targets.push({ p, pos: positionAt(p, t) });
  }

  const ends = [];
  const dmgBy = new Map(); // victim -> {dmg, head}
  for (const d of dirs) {
    let best = worldHit(o, d, def.range), victim = null, head = false;
    for (const { p, pos } of targets) {
      const [x, y, z] = pos;
      const th = raySphere(o, d, [x, y + HITBOX.headY, z], HITBOX.headR);
      if (th < best) { best = th; victim = p; head = true; }
      const h = HITBOX.bodyHalf;
      const tb = rayBox(o, d, x - h, y, z - h, x + h, y + HITBOX.bodyTop, z + h);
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
    const pos = positionAt(v, t);
    const chest = [pos[0], pos[1] + 1.1, pos[2]];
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
  if (![o, v].every((a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite))) return;
  const eye = eyeOf(p);
  if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 2.5) return;
  const speed = Math.hypot(...v);
  const maxSpeed = def.throwSpeed + 12;
  const vel = speed > maxSpeed ? v.map((c) => (c / speed) * maxSpeed) : v.slice();
  p.nades--;
  const id = nextNade++;
  nades.set(id, { id, owner: p.id, p: o.slice(), v: vel, explodeAt: now + def.fuseMs });
  broadcast({ t: 'throw', id: p.id }, p.id);
}

function nadeCollides(x, y, z) {
  const r = NADE.radius;
  for (const b of AABBS) {
    if (x + r > b.minX && x - r < b.maxX && y + r > b.minY && y - r < b.maxY && z + r > b.minZ && z - r < b.maxZ) return true;
  }
  return false;
}
function stepNade(n, dt) {
  n.v[1] -= NADE.gravity * dt;
  for (let axis = 0; axis < 3; axis++) {
    const prev = n.p[axis];
    n.p[axis] += n.v[axis] * dt;
    if (nadeCollides(n.p[0], n.p[1], n.p[2])) {
      n.p[axis] = prev;
      n.v[axis] *= -NADE.bounce;
      for (let k = 0; k < 3; k++) if (k !== axis) n.v[k] *= NADE.friction;
    }
  }
}
function explode(n) {
  const def = WEAPONS.grenade;
  const owner = players.get(n.owner);
  broadcast({ t: 'boom', p: n.p });
  for (const v of players.values()) {
    if (!v.alive) continue;
    const chest = [v.p[0], v.p[1] + 1.0, v.p[2]];
    const dist = Math.hypot(chest[0] - n.p[0], chest[1] - n.p[1], chest[2] - n.p[2]);
    if (dist > def.radius) continue;
    const from = [n.p[0], n.p[1] + 0.3, n.p[2]];
    if (!lineOfSight(from, chest) && !lineOfSight(from, [v.p[0], v.p[1] + 1.6, v.p[2]])) continue;
    let dmg = def.dmg * (1 - dist / def.radius);
    if (v.id === n.owner) dmg *= 0.5;
    if (owner) applyDamage(v, owner, dmg, 'grenade', false, n.p);
  }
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
        id: nextId++, ws, name,
        p: [0, 0, 0], hist: [], yaw: 0, pitch: 0, w: 'rifle',
        hp: PLAYER.maxHp, alive: false, seq: 0, rtt: 0,
        kills: 0, deaths: 0, lastFire: {}, nades: 0,
      };
      players.set(me.id, me);
      send(ws, { t: 'welcome', id: me.id, ts: now });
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
        if (Array.isArray(msg.p) && msg.p.length === 3 && msg.p.every(Number.isFinite)) {
          me.p = msg.p;
          recordHistory(me, now);
        }
        if (Number.isFinite(msg.yaw)) me.yaw = msg.yaw;
        if (Number.isFinite(msg.pitch)) me.pitch = msg.pitch;
        if (WEAPONS[msg.w]) me.w = msg.w;
        break;
      case 'shoot': handleShoot(me, msg, now); break;
      case 'melee': handleMelee(me, msg, now); break;
      case 'nade': handleNade(me, msg, now); break;
    }
  });

  ws.on('close', () => {
    if (!me) return;
    players.delete(me.id);
    broadcast({ t: 'leave', id: me.id });
    broadcast({ t: 'chat', text: `${me.name} вышел` });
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
    for (let i = 0; i < sub; i++) stepNade(n, dt / sub);
    if (now >= n.explodeAt) { explode(n); nades.delete(n.id); }
  }

  if (!players.size) return;
  const list = [];
  for (const p of players.values()) {
    list.push({
      id: p.id, n: p.name,
      p: p.p.map(r2), y: r2(p.yaw), pi: r2(p.pitch), w: p.w,
      hp: p.hp, a: p.alive, k: p.kills, d: p.deaths, g: p.nades, r: Math.round(p.rtt),
    });
  }
  const nl = [];
  for (const n of nades.values()) nl.push({ id: n.id, p: n.p.map(r2) });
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
