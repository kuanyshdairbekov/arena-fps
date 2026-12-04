import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MAP, PLAYER, WEAPON, HITBOX } from './public/map.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const TICK_MS = 50;          // 20 snapshots / second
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
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (urlPath === '/') urlPath = '/index.html';
  // When the page is served by this server, the game server is the same host
  if (urlPath === '/config.js') {
    res.writeHead(200, { 'Content-Type': MIME['.js'] });
    return res.end("export const SERVER_URL = '';\n");
  }
  const prefix = urlPath.startsWith('/vendor/') ? '/vendor/' : '/';
  const root = ROOTS[prefix];
  const file = path.normalize(path.join(root, urlPath.slice(prefix.length)));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// ---------- game state ----------
const wss = new WebSocketServer({ server });
const players = new Map(); // id -> player
let nextId = 1;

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
      minD = Math.min(minD, Math.hypot(p.p[0] - s[0], p.p[2] - s[1]));
    }
    const score = (minD === Infinity ? 1000 : minD) + Math.random() * 4;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return best;
}

function spawn(p) {
  const [x, z] = pickSpawn(p.id);
  p.p = [x, 0, z];
  p.yaw = Math.atan2(x, z); // face the centre
  p.pitch = 0;
  p.hp = PLAYER.maxHp;
  p.alive = true;
  p.seq++;
  broadcast({ t: 'spawn', id: p.id, p: p.p, yaw: p.yaw, seq: p.seq });
}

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

function handleShoot(shooter, msg) {
  const now = Date.now();
  if (!shooter.alive || now - shooter.lastShot < WEAPON.fireMs * 0.8) return;
  shooter.lastShot = now;

  const o = msg.o, d = msg.d;
  if (!Array.isArray(o) || !Array.isArray(d) || o.length !== 3 || d.length !== 3) return;
  if (![...o, ...d].every(Number.isFinite)) return;
  const len = Math.hypot(d[0], d[1], d[2]);
  if (len < 1e-6) return;
  d[0] /= len; d[1] /= len; d[2] /= len;

  // Shot must originate near the shooter's eyes
  const eye = [shooter.p[0], shooter.p[1] + PLAYER.eye, shooter.p[2]];
  if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 2.5) return;

  let best = WEAPON.range, victim = null, head = false;
  for (const b of AABBS) {
    const t = rayBox(o, d, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ);
    if (t < best) best = t;
  }
  for (const p of players.values()) {
    if (p === shooter || !p.alive) continue;
    const [x, y, z] = p.p;
    const th = raySphere(o, d, [x, y + HITBOX.headY, z], HITBOX.headR);
    if (th < best) { best = th; victim = p; head = true; }
    const h = HITBOX.bodyHalf;
    const tb = rayBox(o, d, x - h, y, z - h, x + h, y + HITBOX.bodyTop, z + h);
    if (tb < best) { best = tb; victim = p; head = false; }
  }

  const end = [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best];
  broadcast({ t: 'shot', id: shooter.id, o, e: end }, shooter.id);

  if (victim) {
    const dmg = head ? WEAPON.headDmg : WEAPON.bodyDmg;
    victim.hp = Math.max(0, victim.hp - dmg);
    broadcast({ t: 'hit', by: shooter.id, target: victim.id, hp: victim.hp, head, from: eye });
    if (victim.hp <= 0) {
      victim.alive = false;
      victim.deaths++;
      shooter.kills++;
      broadcast({ t: 'kill', killer: shooter.id, victim: victim.id, head });
      setTimeout(() => { if (players.has(victim.id)) spawn(victim); }, RESPAWN_MS);
    }
  }
}

wss.on('connection', (ws) => {
  let me = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.t === 'join' && !me) {
      const name = String(msg.name || '').replace(/[^\p{L}\p{N} _\-]/gu, '').trim().slice(0, 16) || `Player${nextId}`;
      me = {
        id: nextId++, ws, name,
        p: [0, 0, 0], yaw: 0, pitch: 0,
        hp: PLAYER.maxHp, alive: false, seq: 0,
        kills: 0, deaths: 0, lastShot: 0,
      };
      players.set(me.id, me);
      send(ws, { t: 'welcome', id: me.id });
      broadcast({ t: 'chat', text: `${name} присоединился` });
      spawn(me);
      console.log(`+ ${name} (#${me.id}) — players: ${players.size}`);
      return;
    }
    if (!me) return;

    if (msg.t === 'state') {
      // Ignore stale updates from before the latest respawn
      if (!me.alive || msg.seq !== me.seq) return;
      if (Array.isArray(msg.p) && msg.p.length === 3 && msg.p.every(Number.isFinite)) me.p = msg.p;
      if (Number.isFinite(msg.yaw)) me.yaw = msg.yaw;
      if (Number.isFinite(msg.pitch)) me.pitch = msg.pitch;
    } else if (msg.t === 'shoot') {
      handleShoot(me, msg);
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

const r2 = (v) => Math.round(v * 100) / 100;
setInterval(() => {
  if (!players.size) return;
  const list = [];
  for (const p of players.values()) {
    list.push({
      id: p.id, n: p.name,
      p: p.p.map(r2), y: r2(p.yaw), pi: r2(p.pitch),
      hp: p.hp, a: p.alive, k: p.kills, d: p.deaths,
    });
  }
  broadcast({ t: 'snap', players: list });
}, TICK_MS);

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
