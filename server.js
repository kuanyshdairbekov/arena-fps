import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MAPS, PLAYER, HITBOX, WEAPONS, NET, leafBox, POWERUPS, BOOST, fxBits, liftTop, liftTrip, liftBox } from './public/map.js';
import { heatNow, punchOf, coneOf, shotSeed, shotDirs, dirOf, traceWorld, hitBody, bulletDamage, MAX_HEAT } from './public/ballistics.js';
import { CROUCH, stepPlayer, stepNade, hitWorld, touchPad } from './public/physics.js';
import { navFor } from './nav-cache.js';
import { SKINS, SKIN, skinsOf, skinFor } from './public/skins.js';
import { createMoveCheck, createGate } from './guard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const RESPAWN_MS = NET.respawnMs;

// ---------- static file server ----------
const ROOTS = {
  '/vendor/rapier.mjs': path.join(__dirname, 'node_modules', '@dimforge', 'rapier3d-compat', 'dist'), // rag-doll physics
  '/vendor/jsm/': path.join(__dirname, 'node_modules', 'three', 'examples', 'jsm'),
  '/vendor/': path.join(__dirname, 'node_modules', 'three', 'build'),
  '/': path.join(__dirname, 'public'),
};
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.hdr': 'application/octet-stream',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

const server = http.createServer((req, res) => {
  try { serve(req, res); } catch (err) {
    console.error('request failed:', req.url, err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
function serve(req, res) {
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (urlPath.includes('\0')) { res.writeHead(400); return res.end(); }
  if (urlPath === '/') urlPath = '/index.html';
  // When the page is served by this server, the game server is the same host
  if (urlPath === '/config.js') {
    res.writeHead(200, { 'Content-Type': MIME['.js'] });
    return res.end("export const SERVER_URL = '';\n");
  }
  if (urlPath === '/health') { res.writeHead(200); return res.end('ok'); }
  if (urlPath === '/vendor/rapier.mjs') return sendFile(req, res, path.join(ROOTS[urlPath], 'rapier.mjs'), true);
  // The games being played now, for the list in the menu. An open room shows its code and anyone
  // may walk in; a closed one is listed without it, and the code is its password.
  if (urlPath === '/rooms') {
    const list = [];
    for (const r of rooms.values()) {
      const n = r.game.people();
      if (!n) continue;
      const row = { name: r.host, map: r.game.mapId, mode: r.game.mode, players: n, max: ROOM_MAX_PLAYERS, open: r.open };
      if (r.open) row.code = r.code;
      list.push(row);
    }
    for (const g of Object.values(games)) {
      const n = g.people();
      if (n) list.push({ pub: true, map: g.mapId, mode: g.mode, players: n, open: true });
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ list, rooms: rooms.size, maxRooms: MAX_ROOMS }));
  }
  // How busy the server is (no names, no codes)
  if (urlPath === '/stats') {
    let people = 0;
    for (const g of Object.values(games)) people += g.people();
    for (const r of rooms.values()) people += r.game.people();
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ rooms: rooms.size, maxRooms: MAX_ROOMS, players: people }));
  }
  const prefix = urlPath.startsWith('/vendor/jsm/') ? '/vendor/jsm/' : urlPath.startsWith('/vendor/') ? '/vendor/' : '/';
  const root = ROOTS[prefix];
  const file = path.normalize(path.join(root, urlPath.slice(prefix.length)));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  sendFile(req, res, file, prefix !== '/' || urlPath.startsWith('/sounds/') || urlPath.startsWith('/textures/') || urlPath.startsWith('/fonts/') || /[?&]v=/.test(req.url)); // ?v= is a stamp of the content (public/assets.js)
}

// Static files are compressed once and kept in memory; three.js and sounds are cached by the
// browser for a week, the game's own files are revalidated on every load so updates show at once.
const fileCache = new Map(); // path -> { data, gz, type }
function sendFile(req, res, file, longCache) {
  const reply = (f) => {
    const headers = { 'Content-Type': f.type, 'Cache-Control': longCache ? 'public, max-age=604800' : 'no-cache', Vary: 'Accept-Encoding' };
    const gzipOk = f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (gzipOk) headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, headers);
    res.end(gzipOk ? f.gz : f.data);
  };
  const cached = fileCache.get(file);
  if (cached) return reply(cached);
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const type = MIME[path.extname(file)] || 'application/octet-stream';
    const gz = /^(text|application\/(json|manifest))/.test(type) && data.length > 1024 ? zlib.gzipSync(data) : null;
    const f = { data, gz, type };
    if (longCache) fileCache.set(file, f); // game files are re-read so edits show up without a restart
    reply(f);
  });
}


// ---------- shared ----------
// The largest thing a game client sends is a few hundred bytes; anything much bigger is not a game client
const wss = new WebSocketServer({ server, perMessageDeflate: false, maxPayload: 8 * 1024 });
wss.on('error', (err) => console.error('socket server:', err));
// One broken message or one bug in a match must not take every other match down with it
let lastErrLog = 0;
function logError(where, err) {
  const now = Date.now();
  if (now - lastErrLog < 1000) return; // an attacker should not be able to fill the log either
  lastErrLog = now;
  console.error(`${where}:`, err);
}
process.on('uncaughtException', (err) => logError('uncaught', err));
process.on('unhandledRejection', (err) => logError('unhandled promise', err));
const ownKey = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
let nextId = 1;
const PICKUP_RESPAWN_MS = 20000;
// Rounds: 20 minutes of play, then a results screen and a short break before the next one
const ROUND_MS = (Number(process.env.ROUND_MIN) || 20) * 60 * 1000;
const BREAK_MS = (Number(process.env.BREAK_SEC) || 15) * 1000;
// Rooms for friends: how many at once, how many people in one, and how long an empty one keeps its code
// (a room with four people and four bots takes about 2.5% of one processor core; the free server has a tenth of a core)
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 6;
const ROOM_MAX_PLAYERS = Number(process.env.ROOM_MAX_PLAYERS) || 12;
const ROOM_IDLE_MS = (Number(process.env.ROOM_IDLE_MIN) || 10) * 60 * 1000;

// ---------- one match ----------
// Every map runs two matches side by side: 'ffa' (everyone against everyone) and 'tdm'
// (team against team). Each has its own players, doors and pickups.
function createGame(mode, mapId, room = null) {
const MAP = MAPS[mapId];
// The bots' navigation graph is shared by the map's matches and read when the first bot appears
let nav = null, ROAM = null;
const TEAM_NAMES = MAP.teamNames;
const teams = mode === 'tdm';
const players = new Map(); // id -> player (humans and bots)
// People whose connection dropped: for a minute their place, side and score wait for them
const away = new Map();    // the player's own key -> { p: player, timer }
const AWAY_MS = 60000;
const nades = new Map();   // id -> grenade
const rockets = new Map(); // id -> rocket fired by the launcher
let nextNade = 1, nextRocket = 1;
const teamScore = [0, 0];

const doorOpen = MAP.doors.map(() => false);
const doorBoxes = MAP.doors.map((d) => d.leaves.map((l) => ({ ...leafBox(l, false), door: true })));
// Jump pads and lifts (the Fort has them); a lift is a solid that changes height
const PADS = MAP.pads || [], LIFTS = MAP.lifts || [];
const liftBoxes = LIFTS.map(liftBox), liftAt = LIFTS.map(() => 0); // when each lift's trip started (0: at rest)
const SOLIDS = MAP.boxes.concat(doorBoxes.flat(), liftBoxes);
// What a player's device reports about its own movement is checked against what the game allows (guard.js)
const moves = createMoveCheck(MAP, MAP.boxes.concat(doorBoxes.flat()), LIFTS);
const TRUST_MOVES = process.env.TRUST_MOVES === '1'; // for test scripts that put a player where they need them
// Maps with guns lying around: what a player holds after a respawn (null: everything)
const LOADOUT = MAP.loadout || null;
const doorCenter = MAP.doors.map((d) => {
  let x = 0, z = 0;
  for (const l of d.leaves) { x += l.h[0] + l.dir[0] * l.w / 2; z += l.h[1] + l.dir[1] * l.w / 2; }
  return [x / d.leaves.length, z / d.leaves.length];
});

const pickups = MAP.pickups.map((d, i) => ({ i, type: d.type, w: d.w, p: d.p, active: true, at: 0 }));
const enemies = (a, b) => a !== b && (!teams || a.team !== b.team);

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

function pickSpawn(me) {
  // Choose the spawn point farthest from all living enemies
  const list = teams ? MAP.teamSpawns[me.team] : MAP.spawns;
  let best = list[0], bestScore = -1;
  for (const s of list) {
    if (hitWorld(SOLIDS, s[0], s[1], s[2])) continue; // e.g. a door swung over it
    let minD = Infinity;
    for (const p of players.values()) {
      if (!enemies(p, me) || !p.alive) continue;
      minD = Math.min(minD, Math.hypot(p.p[0] - s[0], p.p[1] - s[1], p.p[2] - s[2]));
    }
    const score = (minD === Infinity ? 1000 : minD) + Math.random() * 6;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return best;
}

// ---------- rounds ----------
let roundEnd = 0;     // when the current round ends (0: no round, nobody is playing)
let breakUntil = 0;   // during the results break: when the next round starts
let lastResult = null;
function startRound(now) {
  roundEnd = now + ROUND_MS;
  breakUntil = 0;
  lastResult = null;
  teamScore[0] = teamScore[1] = 0;
  nades.clear(); rockets.clear();
  for (const pk of pickups) pk.active = true;
  for (let i = 0; i < doorOpen.length; i++) if (doorOpen[i]) toggleDoor(i, null);
  liftAt.fill(0);
  broadcast({ t: 'round', ms: ROUND_MS, pk: pickups.map(() => 1) });
  for (const p of players.values()) { p.kills = 0; p.deaths = 0; spawn(p); }
  for (const g of away.values()) g.p.kills = g.p.deaths = 0;
}
function endRound(now) {
  breakUntil = now + BREAK_MS;
  const rows = [...players.values()]
    .map((p) => ({ id: p.id, n: p.name, k: p.kills, d: p.deaths, b: p.isBot ? 1 : 0, tm: teams ? p.team : undefined, s: charOf(p).f ? 'f' : undefined }))
    .sort((a, b) => b.k - a.k || a.d - b.d);
  let winner;
  if (teams) winner = teamScore[0] === teamScore[1] ? -1 : teamScore[0] > teamScore[1] ? 0 : 1;
  else winner = rows.length && !(rows[1] && rows[1].k === rows[0].k && rows[1].d === rows[0].d) ? rows[0].id : -1;
  lastResult = { t: 'end', mode, rows, winner, sc: teams ? teamScore.slice() : undefined, ms: BREAK_MS };
  for (const p of players.values()) p.alive = false;
  nades.clear(); rockets.clear();
  broadcast(lastResult);
}
function roundTick(now) {
  if (!humans().length) return;
  if (!roundEnd) startRound(now);
  else if (breakUntil && now >= breakUntil) startRound(now);
  else if (!breakUntil && now >= roundEnd) endRound(now);
}

function spawn(p) {
  if (breakUntil) { p.alive = false; return; } // nobody plays during the results break
  const [x, y, z] = pickSpawn(p);
  p.p = [x, y, z];
  p.c = false;
  p.hist = [];
  // face the centre; in team mode the house faces the street and vice versa
  p.yaw = teams ? (p.team === 0 ? Math.PI : 0) : Math.atan2(x, z);
  p.pitch = 0;
  p.hp = PLAYER.maxHp;
  p.alive = true;
  p.nades = WEAPONS.grenade.count;
  p.w = LOADOUT ? LOADOUT[0] : 'rifle';
  p.has = LOADOUT ? Object.fromEntries(LOADOUT.map((w) => [w, true])) : null;
  p.fx = {};
  p.seq++;
  if (p.isBot) botRespawn(p);
  else moves.reset(p, Date.now());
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
  p.hist.push({ t: now, p: p.p.slice(), c: p.c, y: p.yaw || 0 });
  while (p.hist.length && now - p.hist[0].t > 1000) p.hist.shift();
}
function stateAt(p, t) {
  const h = p.hist;
  if (!h.length || t >= h[h.length - 1].t) return { p: p.p, c: p.c, y: p.yaw || 0 };
  if (t <= h[0].t) return h[0];
  for (let i = h.length - 1; i > 0; i--) {
    const a = h[i - 1], b = h[i];
    if (a.t <= t && t <= b.t) {
      const k = (t - a.t) / Math.max(1, b.t - a.t);
      return { p: [a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k, a.p[2] + (b.p[2] - a.p[2]) * k], c: k < 0.5 ? a.c : b.c, y: k < 0.5 ? a.y : b.y };
    }
  }
  return { p: p.p, c: p.c, y: p.yaw || 0 };
}
// Where a human most likely is right now: what the server knows is half a ping old.
function leadOf(p) {
  const h = p.hist, last = h[h.length - 1];
  let i = h.length - 1;
  while (i > 0 && last.t - h[i].t < 90) i--;
  const span = last ? last.t - h[i].t : 0;
  if (span < 30) return p.p;
  const k = Math.min(300, (p.rtt || 0) / 2 + 50) / span;
  const q = p.p.map((v, j) => v + (last.p[j] - h[i].p[j]) * k);
  return hitWorld(SOLIDS, q[0], q[1], q[2], p.c ? CROUCH.height : PLAYER.height) ? p.p : q;
}
// A bot may only hit a human who has not already gone behind a wall or under a floor on their own screen
function fairTarget(bot, p) {
  if (!bot.isBot || p.isBot) return true;
  const eye = eyeOf(bot), [x, y, z] = leadOf(p);
  return (p.c ? [0.5, 1.0] : [0.6, 1.1, 1.6]).some((h) => lineOfSight(eye, [x, y + h, z]));
}
function rewindTime(shooter, now) {
  if (shooter.isBot) return now; // bots aim at the current position
  const rewind = Math.min(NET.maxRewindMs, (shooter.rtt || 0) / 2 + NET.interpMs);
  return now - rewind;
}

// ---------- damage ----------
// zone: where the bullet landed (head, chest, stomach, arm, leg), at: the point, for the reaction and the fall
function applyDamage(victim, attacker, dmg, w, head, from, zone, at) {
  if (!victim.alive) return;
  if (teams && attacker !== victim && attacker.team === victim.team) return; // no friendly fire
  if (attacker !== victim && attacker.fx.quad > Date.now()) dmg *= BOOST.damage;
  if (victim.fx.shield > Date.now()) dmg *= BOOST.shield;
  const before = victim.hp;
  victim.hp = Math.max(0, victim.hp - Math.round(dmg));
  if (victim.isBot && attacker !== victim) { victim.bot.lastHurtBy = attacker.id; victim.bot.hurtAt = Date.now(); }
  broadcast({ t: 'hit', by: attacker.id, target: victim.id, hp: victim.hp, d: before - victim.hp, head, w, from, z: zone, at });
  if (victim.hp <= 0) {
    victim.alive = false;
    victim.deaths++;
    if (attacker !== victim) {
      attacker.kills++;
      if (teams) teamScore[attacker.team]++;
    } else attacker.kills = Math.max(0, attacker.kills - 1);
    broadcast({ t: 'kill', killer: attacker.id, victim: victim.id, head, w, z: zone, from });
    const seq = victim.seq;
    setTimeout(() => { if (players.has(victim.id) && victim.seq === seq && !victim.alive) spawn(victim); }, RESPAWN_MS);
  }
}

function canFire(p, w, ms, now) {
  const last = p.lastFire[w] || 0;
  if (now - last < ms * 0.8) return false;
  p.lastFire[w] = now;
  return true;
}

function handleShoot(shooter, msg, now) {
  const def = ownKey(WEAPONS, msg.w) ? WEAPONS[msg.w] : null;
  if (!shooter.alive || !def || def.type !== 'gun') return;
  if (shooter.has && !shooter.has[msg.w]) return; // a gun that has not been picked up yet
  if (!canFire(shooter, msg.w, def.fireMs, now)) return;
  shooter.shotAt = now;
  const o = msg.o;
  if (!isVec(o)) return;
  const eye = eyeOf(shooter);
  if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 2.5) return;
  if (def.proj) {
    const d = norm(Array.isArray(msg.d) && Array.isArray(msg.d[0]) ? msg.d[0] : msg.d);
    if (d) fireRocket(shooter, o, d, now, msg.k);
    return;
  }
  // The player only says where they look. Recoil and spread are worked out here, so they cannot be switched off.
  const aim = norm(Array.isArray(msg.d) && Array.isArray(msg.d[0]) ? msg.d[0] : msg.d);
  if (!aim) return;
  const st = stanceOf(shooter, msg);
  const mine = shooter.heatW === msg.w ? heatNow(def, shooter.heat, shooter.heatAt, now) : 0;
  // the client counts its own spray; its number is used while it agrees with ours, so its tracers match the hits
  const heat = Number.isFinite(msg.h) && Math.abs(msg.h - mine) <= 1.5 ? Math.max(0, msg.h) : mine;
  shooter.heat = Math.min(MAX_HEAT, mine + 1); shooter.heatAt = now; shooter.heatW = msg.w;
  st.heat = heat;
  const ours = coneOf(def, st);
  const cone = Number.isFinite(msg.c) ? Math.max(ours * 0.8, Math.min(msg.c, ours * 2 + 0.01)) : ours;
  const last = shooter.shotN || 0;
  const n = Number.isInteger(msg.n) && msg.n > last && (msg.n <= last + 6 || !last) ? msg.n : last + 1;
  shooter.shotN = n;
  const dirs = shotDirs(def, aim, punchOf(def, heat, st), cone, shotSeed(shooter.id, n));

  const t = rewindTime(shooter, now);
  const targets = [];
  for (const p of players.values()) {
    if (enemies(p, shooter) && p.alive && fairTarget(shooter, p)) targets.push({ p, s: stateAt(p, t) });
  }

  const ends = [];
  const dmgBy = new Map(); // victim -> { dmg, head, zone, at, top }
  for (const d of dirs) {
    const world = traceWorld(SOLIDS, o, d, def.range, def.pierce || 0);
    let best = world.t, victim = null, zone = null;
    for (const { p, s } of targets) {
      const h = hitBody(o, d, s.p, s.y, s.c, best);
      if (h && h.t < best) { best = h.t; victim = p; zone = h.zone; }
    }
    const at = [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best];
    ends.push(at);
    if (victim) {
      const dmg = bulletDamage(def, zone, best, world.holes.filter((w) => w[0] < best).length);
      const acc = dmgBy.get(victim) || { dmg: 0, head: false, top: 0 };
      acc.dmg += dmg; acc.head = acc.head || zone === 'head';
      if (dmg > acc.top) { acc.top = dmg; acc.zone = zone; acc.at = at.map((v) => Math.round(v * 100) / 100); } // the reaction follows the hardest pellet
      dmgBy.set(victim, acc);
    }
  }
  broadcast({ t: 'shot', id: shooter.id, w: msg.w, o, e: ends }, shooter.id);
  for (const [victim, a] of dmgBy) applyDamage(victim, shooter, a.dmg, msg.w, a.head, eye, a.zone, a.at);
}

// How steady the shooter is: speed over the ground and whether they are in the air, from where they have just been.
function stanceOf(p, msg) {
  let speed = 0, air = false;
  if (p.isBot) {
    const v = p.bot.st.vel;
    speed = Math.hypot(v.x, v.z); air = !p.bot.st.onGround;
  } else {
    const h = p.hist, b = h[h.length - 1];
    let i = h.length - 1;
    while (i > 0 && b.t - h[i].t < 100) i--;
    const a = h[i], dt = b ? (b.t - a.t) / 1000 : 0;
    if (dt > 0.03) {
      speed = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) / dt;
      air = Math.abs(b.p[1] - a.p[1]) / dt > 2.5; // stairs and ramps are slower than this, a jump or a fall is faster
    }
  }
  return { ads: !!msg.a, speed, air, crouch: !!p.c };
}

// Ray against a player's body as it was at time t. Returns { t, head, zone } or null.
function rayPlayer(o, d, v, t, max) {
  const s = stateAt(v, t);
  const h = hitBody(o, d, s.p, s.y, s.c, max);
  return h ? { t: h.t, head: h.zone === 'head', zone: h.zone } : null;
}

// ---------- rocket launcher: a rocket flies almost straight and explodes on impact ----------
function fireRocket(p, o, d, now, k) {
  const def = WEAPONS.rpg;
  const id = nextRocket++;
  const v = d.map((c) => c * def.speed);
  rockets.set(id, { id, owner: p.id, team: p.team, from: o.slice(), p: o.slice(), v, born: now, lag: now - rewindTime(p, now) });
  broadcast({ t: 'rf', id: p.id, n: id, p: o, v, k: Number.isFinite(k) ? k : undefined });
}
function rocketTick(now, dt) {
  const def = WEAPONS.rpg;
  const sub = 4, h = dt / sub;
  for (const kn of rockets.values()) {
    const owner = players.get(kn.owner);
    let end = null, victim = null, head = false;
    for (let s = 0; s < sub && !end; s++) {
      const o = kn.p;
      const step = [kn.v[0] * h, kn.v[1] * h - 0.5 * def.gravity * h * h, kn.v[2] * h];
      const len = Math.hypot(...step);
      const d = step.map((c) => c / len);
      let best = worldHit(o, d, len);
      for (const v of players.values()) {
        if (!v.alive || v.id === kn.owner || (teams && v.team === kn.team)) continue;
        const r = rayPlayer(o, d, v, now - kn.lag, best);
        if (r && r.t < best) { best = r.t; victim = v; head = r.head; }
      }
      // stop a little short of a wall so the blast is on our side of it
      if (best < len) { const b = victim ? best : Math.max(0, best - 0.25); end = [o[0] + d[0] * b, o[1] + d[1] * b, o[2] + d[2] * b]; }
      else { kn.p = [o[0] + step[0], o[1] + step[1], o[2] + step[2]]; kn.v[1] -= def.gravity * h; }
    }
    if (!end && now - kn.born > 4000) end = kn.p;
    if (end) {
      rockets.delete(kn.id);
      broadcast({ t: 'rx', n: kn.id, p: end.map(r2) });
      if (owner) blast(end, owner, def, 'rpg', victim);
    }
  }
}

// ---------- doors ----------
function doorBlocked(i, open) {
  const R = PLAYER.radius + 0.3; // margin: positions from phones arrive late
  for (const l of MAP.doors[i].leaves) {
    const b = leafBox(l, open);
    for (const p of players.values()) {
      if (!p.alive || p.isBot) continue; // a door simply pushes bots aside
      const h = p.c ? CROUCH.height : PLAYER.height;
      if (p.p[0] + R > b.minX && p.p[0] - R < b.maxX && p.p[2] + R > b.minZ && p.p[2] - R < b.maxZ
        && p.p[1] + h > b.minY && p.p[1] < b.maxY) return true;
    }
  }
  return false;
}
function toggleDoor(i, by) {
  const open = !doorOpen[i];
  if (doorBlocked(i, open)) { if (by?.ws) send(by.ws, { t: 'chat', text: 'Дверь упирается в игрока' }); return; }
  doorOpen[i] = open;
  MAP.doors[i].leaves.forEach((l, j) => Object.assign(doorBoxes[i][j], leafBox(l, open)));
  broadcast({ t: 'door', i, o: open ? 1 : 0, by: by?.id });
}
function handleDoor(p, msg, now) {
  const i = msg.i;
  if (!p.alive || !Number.isInteger(i) || !MAP.doors[i]) return;
  if (now - (p.lastDoor || 0) < 300) return;
  const [x, z] = doorCenter[i];
  if (Math.hypot(p.p[0] - x, p.p[2] - z) > 3 || p.p[1] > 2) return;
  p.lastDoor = now;
  toggleDoor(i, p);
}

// A swing starts now but the blade only connects at the end of its arc: the target can still
// step back, and the attacker can still steer the strike.
function handleMelee(p, msg, now) {
  const def = WEAPONS.knife;
  if (!p.alive) return;
  const heavy = !!msg.heavy;
  if (!canFire(p, heavy ? 'knifeH' : 'knife', heavy ? def.heavyMs : def.fireMs, now)) return;
  broadcast({ t: 'swing', id: p.id, h: heavy ? 1 : 0, n: Number(msg.n) & 1 }, p.id);
  const seq = p.seq;
  setTimeout(() => {
    if (players.get(p.id) === p && p.alive && p.seq === seq && p.w === 'knife') meleeHit(p, heavy, Date.now());
  }, heavy ? def.heavyHitMs : def.hitMs);
}
function meleeHit(p, heavy, now) {
  const def = WEAPONS.knife;
  const cp = Math.cos(p.pitch), d = [-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp];
  const eye = eyeOf(p);
  const reach = (heavy ? def.heavyRange : def.range) + 0.3, cone = heavy ? def.heavyCone : def.cone;
  const t = rewindTime(p, now);
  let best = null, bestDist = Infinity;
  for (const v of players.values()) {
    if (!enemies(v, p) || !v.alive) continue;
    const s = stateAt(v, t);
    // the point of the body nearest to the height of the strike, between the knees and the head
    const y = Math.min(s.p[1] + (s.c ? 1.0 : 1.6), Math.max(s.p[1] + 0.4, eye[1] + d[1] * 1.2));
    const to = [s.p[0] - eye[0], y - eye[1], s.p[2] - eye[2]];
    const dist = Math.hypot(...to);
    if (dist > reach) continue;
    const cos = (to[0] * d[0] + to[1] * d[1] + to[2] * d[2]) / Math.max(dist, 1e-6);
    if (cos < (dist < 1 ? 0.3 : cone)) continue;
    if (!lineOfSight(eye, [s.p[0], y, s.p[2]])) continue;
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
  const owner = players.get(n.owner);
  broadcast({ t: 'boom', n: n.id, p: n.p });
  if (owner) blast(n.p, owner, WEAPONS.grenade, 'grenade', null);
}

// Splash damage around a point; walls shield. `direct` (a player hit by a rocket) takes full damage.
function blast(at, owner, def, w, direct) {
  // look from a little above the point, but never through a ceiling or a thin deck
  const lift = Math.max(0, Math.min(0.3, worldHit(at, [0, 1, 0], 0.35) - 0.05));
  const from = [at[0], at[1] + lift, at[2]];
  for (const v of players.values()) {
    if (!v.alive) continue;
    const chest = [v.p[0], v.p[1] + (v.c ? 0.6 : 1.0), v.p[2]];
    const dist = Math.hypot(chest[0] - at[0], chest[1] - at[1], chest[2] - at[2]);
    let dmg;
    if (v === direct) dmg = def.dmg;
    else {
      if (dist > def.radius) continue;
      if (!lineOfSight(from, chest) && !lineOfSight(from, eyeOf(v))) continue;
      dmg = def.dmg * (1 - dist / def.radius);
    }
    if (v === owner) dmg *= 0.5;
    applyDamage(v, owner, dmg, w, false, at);
  }
}

// ---------- pickups ----------
const GUN_RANK = { pistol: 0, sniper: 1, shotgun: 2, rifle: 3, rpg: 4 };
// Gives the thing to the player if they have a use for it. Returns how long it is gone for (0: not taken).
function takePickup(p, pk, now) {
  switch (pk.type) {
    case 'ammo':
      if (p.isBot || (!p.na && p.nades >= WEAPONS.grenade.max)) return 0;
      p.nades = Math.min(WEAPONS.grenade.max, p.nades + 1);
      return PICKUP_RESPAWN_MS;
    case 'med':
      if (p.isBot || p.hp >= PLAYER.maxHp) return 0;
      p.hp = Math.min(PLAYER.maxHp, p.hp + 50);
      return PICKUP_RESPAWN_MS;
    case 'gun':
      if (!p.has || !WEAPONS[pk.w]) return 0;
      if (p.isBot) { // a bot carries one gun: it swaps for a better one
        if (GUN_RANK[pk.w] <= (GUN_RANK[p.w] ?? 0)) return 0;
        p.w = pk.w;
        Object.assign(p.bot, { ammo: WEAPONS[pk.w].mag, reloadUntil: 0 });
      } else if (p.has[pk.w] && !p.na) return 0;
      p.has[pk.w] = true;
      return BOOST.gunBack;
    case 'mega':
      if (p.hp >= BOOST.megaMax) return 0;
      p.hp = Math.min(BOOST.megaMax, p.hp + BOOST.megaHp);
      return BOOST.megaBack;
    default:
      if (!POWERUPS[pk.type]) return 0;
      p.fx[pk.type] = now + POWERUPS[pk.type].ms;
      return POWERUPS[pk.type].back;
  }
}
function pickupTick(now) {
  for (const pk of pickups) {
    if (!pk.active) {
      if (now >= pk.at) { pk.active = true; broadcast({ t: 'pk', i: pk.i, a: 1 }); }
      continue;
    }
    for (const p of players.values()) {
      if (!p.alive) continue;
      if (Math.hypot(p.p[0] - pk.p[0], p.p[2] - pk.p[2]) > 1.3 || Math.abs(p.p[1] - pk.p[1]) > 1.2) continue;
      const back = takePickup(p, pk, now);
      if (!back) continue;
      pk.active = false;
      pk.at = now + back;
      send(p.ws, { t: 'pickup', kind: pk.type, w: pk.w, hp: p.hp, g: p.nades });
      broadcast({ t: 'pk', i: pk.i, a: 0, by: p.id });
      const big = POWERUPS[pk.type]?.name || (pk.type === 'mega' ? 'Мегаздоровье' : pk.w === 'rpg' ? 'Гранатомёт' : null);
      if (big) broadcast({ t: 'chat', text: `${p.name} взял «${big}»` });
      break;
    }
  }
}

// ---------- lifts ----------
function liftTick(now) {
  LIFTS.forEach((l, i) => {
    if (liftAt[i] && now - liftAt[i] > liftTrip(l)) liftAt[i] = 0;
    liftBoxes[i].maxY = liftTop(l, liftAt[i] ? now - liftAt[i] : -1);
    if (liftAt[i]) return;
    for (const p of players.values()) {
      if (!p.alive || Math.abs(p.p[0] - l.x) > l.half - 0.1 || Math.abs(p.p[2] - l.z) > l.half - 0.1 || Math.abs(p.p[1] - l.y0) > 0.35) continue;
      liftAt[i] = now;
      broadcast({ t: 'lift', i, ts: now });
      break;
    }
  });
}
// The lift a player is standing on (or riding), or -1
const liftUnder = (p) => LIFTS.findIndex((l) => Math.abs(p[0] - l.x) < l.half && Math.abs(p[2] - l.z) < l.half && p[1] > l.y0 - 0.3 && p[1] < l.y1 + 0.1);

// ---------- bots ----------
const BOT_NAMES = ['Жнец', 'Призрак', 'Ворон', 'Кошмар', 'Тень', 'Палач', 'Шакал', 'Демон', 'Чума', 'Мрак'];
const MAX_BOTS = 10;
const DIFF = {
  easy: { react: 750, aimErr: 0.06, turn: 4, range: 40, fov: 0.55, rate: 2.2, head: 0, comp: 0.35 },
  normal: { react: 450, aimErr: 0.032, turn: 7, range: 60, fov: 0.35, rate: 1.5, head: 0.12, comp: 0.7 },
  hard: { react: 240, aimErr: 0.016, turn: 11, range: 85, fov: 0.15, rate: 1.15, head: 0.3, comp: 0.9 },
};
const BOT_GUNS = [['rifle', 0.42], ['pistol', 0.18], ['shotgun', 0.17], ['sniper', 0.15], ['rpg', 0.08]];
// Team mode: newcomers (and bots) go to the smaller team
function smallerTeam() {
  const n = [0, 0];
  for (const p of players.values()) n[p.team]++;
  return n[0] <= n[1] ? 0 : 1;
}
// Change sides mid-round: the player drops out and comes back at the new base after the usual delay.
// Not a death in the score, but no quick escape from a fight either.
const SWITCH_MS = 5000;
// A player keeps one chosen character per side: with teams the team decides which is worn,
// without teams the player's own pick (look) does.
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const readChars = (ch) => [0, 1].map((s) => skinFor(Array.isArray(ch) ? ch[s] : undefined, s).id);
const charOf = (p) => SKIN[p.chs[teams ? p.team : p.look]] || SKINS[0];
function moveTeam(p, team) {
  p.team = team;
  if (!p.alive) return; // already waiting: the pending respawn uses the new side
  p.alive = false;
  const seq = p.seq;
  setTimeout(() => { if (players.has(p.id) && p.seq === seq && !p.alive) spawn(p); }, RESPAWN_MS);
}
function handleTeam(p, team, now) {
  if (!teams || (team !== 0 && team !== 1) || team === p.team) return;
  const wait = SWITCH_MS - (now - (p.lastSwitch || 0));
  if (wait > 0) { send(p.ws, { t: 'chat', text: `Сменить команду можно через ${Math.ceil(wait / 1000)} сек` }); return; }
  p.lastSwitch = now;
  moveTeam(p, team);
  send(p.ws, { t: 'team', team });
  broadcast({ t: 'chat', text: `${p.name} теперь в команде «${TEAM_NAMES[team]}»` });
  // keep the sides even: a bot goes the other way if the new team became too big
  const count = (t) => [...players.values()].filter((q) => q.team === t).length;
  const bot = count(team) - count(1 - team) > 1 && bots().find((b) => b.team === team);
  if (bot) moveTeam(bot, 1 - team);
}
const DIFF_NAME = { easy: 'лёгкий', normal: 'обычный', hard: 'сложный' };

function addBot(diff) {
  if (!nav) ({ nav, ROAM } = navFor(mapId));
  const used = new Set(bots().map((b) => b.name));
  const name = BOT_NAMES.find((n) => !used.has(n)) || `Бот${nextId}`;
  const b = {
    id: nextId++, ws: null, isBot: true, name,
    p: [0, 0, 0], c: false, hist: [], yaw: 0, pitch: 0, w: 'rifle',
    hp: PLAYER.maxHp, alive: false, seq: 0, rtt: 0,
    kills: 0, deaths: 0, lastFire: {}, nades: 0, na: false, fx: {}, has: null,
    team: teams ? smallerTeam() : 0, chs: [0, 1].map((s) => pick(skinsOf(s)).id), look: Math.random() < 0.5 ? 0 : 1,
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
  if (LOADOUT) w = LOADOUT[0]; // starts like everybody else and looks for something better
  b.w = w;
  Object.assign(b.bot, {
    st: { pos: { x: b.p[0], y: b.p[1], z: b.p[2] }, vel: { x: 0, y: 0, z: 0 }, onGround: true, crouch: false },
    path: null, pi: 0, nextPath: 0, target: null, visible: false, reactAt: 0,
    lastSeen: null, lastSeenAt: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeUntil: 0,
    ammo: WEAPONS[w].mag, reloadUntil: 0, nextShot: 0, nextSense: 0, burst: 4,
    stuckAt: Date.now() + 1000, stuckPos: b.p.slice(), stuck: 0, lastHurtBy: null, hurtAt: 0, idleUntil: 0,
  });
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

// Can a bot walk straight from its place to a nearby point? (steps don't count as obstacles)
function clearWalk(p, x, z) {
  const d = Math.hypot(x - p[0], z - p[2]), n = Math.max(1, Math.ceil(d / 0.15));
  for (let i = 1; i <= n; i++) if (hitWorld(SOLIDS, p[0] + (x - p[0]) * i / n, p[1] + 0.56, p[2] + (z - p[2]) * i / n, 1.1)) return false;
  return true;
}
// The closest point of the graph on this side of walls and doors
function botNode(b) {
  const near = nav.nodes[nav.nearest(b.p)];
  if (!near || clearWalk(b.p, near.x, near.z)) return near ? near.id : -1;
  let best = near.id, bd = Infinity;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const n = nav.nodes[nav.nearest([Math.round(b.p[0]) + dx, b.p[1], Math.round(b.p[2]) + dz])];
    if (!n) continue;
    const d = Math.hypot(n.x - b.p[0], n.z - b.p[2]);
    if (d < bd && n.edges.length && clearWalk(b.p, n.x, n.z)) { bd = d; best = n.id; }
  }
  return best;
}
function botPathTo(b, pos, now) {
  const B = b.bot;
  if (now < B.nextPath) return;
  B.nextPath = now + 900;
  const path = nav.path(botNode(b), nav.nearest(pos, 4));
  B.path = path && path.length ? path : null;
  B.pi = 0;
  // don't step back to the first point when the second is already in reach
  const second = B.path && nav.nodes[B.path[1]];
  if (second && Math.abs(second.y - b.p[1]) < 0.3 && clearWalk(b.p, second.x, second.z)) B.pi = 1;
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
      if (!enemies(v, b) || !v.alive) continue;
      const tp = [v.p[0], v.p[1] + (v.c ? 0.9 : 1.4), v.p[2]];
      const dx = tp[0] - eye[0], dz = tp[2] - eye[2];
      const dist = Math.hypot(dx, tp[1] - eye[1], dz);
      if (dist > D.range) continue;
      if (v.fx.invis > now && dist > 7 && now - (v.shotAt || 0) > 900) continue; // unseen until close or firing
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
    if (LIFTS.length) {
      const on = liftUnder(b.p);
      if (on >= 0 && node.y > b.p[1] + 0.6) return true;                                     // riding: stand still until the top
      if (on < 0 && node.lift !== undefined && liftBoxes[node.lift].maxY > LIFTS[node.lift].y0 + 0.05) return true; // the lift is away: wait for it
    }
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
      // a wall or a door in the way: sidestep the other way instead of pushing against it
      if (!clearWalk(b.p, b.p[0] + mx * 0.5, b.p[2] + mz * 0.5)) {
        const sx = uz * B.strafe, sz = -ux * B.strafe;
        if (clearWalk(b.p, b.p[0] + sx * 0.5, b.p[2] + sz * 0.5)) { mx = sx; mz = sz; B.strafe = -B.strafe; B.strafeUntil = now + 500 + Math.random() * 700; } else { mx = 0; mz = 0; }
      }
    }
  } else if (B.lastSeen && now - B.lastSeenAt < 7000) {
    // Hunt: go where the enemy was last seen
    if (!B.path) botPathTo(b, B.lastSeen, now);
    if (!followPath()) B.lastSeenAt = 0;
  } else {
    // Roam between random reachable points; where guns and boosts lie around, often go and get one
    if (!B.path && now >= B.idleUntil) {
      const better = (pk) => pk.active && pk.type === 'gun' && GUN_RANK[pk.w] > (GUN_RANK[b.w] ?? 0);
      const far = (pk) => Math.hypot(pk.p[0] - b.p[0], (pk.p[1] - b.p[1]) * 2, pk.p[2] - b.p[2]);
      let wanted = [];
      if (LOADOUT && b.w === LOADOUT[0] && Math.random() < 0.9) wanted = pickups.filter(better).sort((p, q) => far(p) - far(q)).slice(0, 1); // first of all, a real gun
      else if (LOADOUT && Math.random() < 0.5) wanted = pickups.filter((pk) => better(pk) || (pk.active && (pk.type === 'mega' ? b.hp < BOOST.megaMax : !!POWERUPS[pk.type])));
      const goal = nav.nodes[ROAM[Math.floor(Math.random() * ROAM.length)]];
      B.nextPath = 0;
      botPathTo(b, wanted.length ? wanted[Math.floor(Math.random() * wanted.length)].p : [goal.x, goal.y, goal.z], now);
    }
    if (!followPath() && B.idleUntil < now) B.idleUntil = now + 300 + Math.random() * 1200;
  }

  // ---- stuck detection: find a new way, then jump, then give up on the goal
  let jump = false;
  if (now >= B.stuckAt) {
    const moved = Math.hypot(b.p[0] - B.stuckPos[0], b.p[2] - B.stuckPos[2]);
    if (B.path && (mx || mz) && moved < 0.5 && B.st.onGround) { // sidestepping in a fight is not being stuck
      B.stuck++;
      if (B.stuck === 1) { B.path = null; B.nextPath = 0; } else jump = true;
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
      // Bots get the same recoil and spread as people. They pull against the climb as well as their skill allows
      // and fire automatic guns in bursts, letting the gun settle in between.
      const punch = punchOf(def, b.heatW === b.w ? heatNow(def, b.heat, b.heatAt, now) : 0, {});
      const d = dirOf(b.yaw + gauss() * D.aimErr - punch[0] * D.comp, b.pitch + gauss() * D.aimErr - punch[1] * D.comp);
      B.ammo--;
      B.nextShot = now + def.fireMs * D.rate * (def.auto ? 1 : 1.3);
      if (def.auto && !(--B.burst > 0)) { B.burst = 3 + Math.floor(Math.random() * 5); B.nextShot += 260 + Math.random() * 240; }
      handleShoot(b, { w: b.w, o: eye, d }, now);
    }
  }

  // ---- doors: open a closed door the bot is walking into
  if ((mx || mz) && b.p[1] < 2) {
    for (let i = 0; i < doorOpen.length; i++) {
      if (doorOpen[i]) continue;
      const near = doorBoxes[i].some((bb) => {
        const dx = Math.min(Math.max(b.p[0], bb.minX), bb.maxX) - b.p[0], dz = Math.min(Math.max(b.p[2], bb.minZ), bb.maxZ) - b.p[2], d = Math.hypot(dx, dz);
        return d < 1 && dx * mx + dz * mz > d * 0.5; // heading for it, not just passing by
      });
      if (near && now - (b.lastDoor || 0) > 800) { b.lastDoor = now; toggleDoor(i, null); }
    }
  }

  // ---- physics (same code as the players' client)
  const speed = PLAYER.speed * def.speedMul * speedMul * (b.fx.haste > now ? BOOST.speed : 1);
  touchPad(B.st, PADS);
  stepPlayer(B.st, { wx: mx, wz: mz, speed, jump, crouch: false }, dt, SOLIDS);
  if (B.st.pos.y < -20) { spawn(b); return; }
  b.p = [B.st.pos.x, B.st.pos.y, B.st.pos.z];
  recordHistory(b, now);
}

// ---------- connections ----------
const welcome = (p, now, back) => ({
  t: 'welcome', id: p.id, ts: now, mode, team: p.team, room: room?.code, open: room?.open, back: back ? 1 : undefined,
  pk: pickups.map((k) => (k.active ? 1 : 0)), dr: doorOpen.map((o) => (o ? 1 : 0)), lf: liftAt.slice(),
});
// Bots only play while people are online; an empty match starts over.
// It waits for those who may still come back after a dropped connection.
function emptied() {
  if (humans().length || away.size) return;
  for (const b of bots()) removeBot(b);
  teamScore[0] = teamScore[1] = 0;
  for (let i = 0; i < doorOpen.length; i++) if (doorOpen[i]) toggleDoor(i, null);
  roundEnd = breakUntil = 0;
  lastResult = null;
}
function connect(ws) {
  let me = null;
  const gate = createGate();

  ws.on('message', (raw) => {
    if (!gate.take()) { if (gate.gone) ws.terminate(); return; } // flooding
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    try { handle(msg); } catch (err) { logError(`message '${msg.t.slice(0, 16)}' from #${me?.id}`, err); }
  });
  function handle(msg) {
    const now = Date.now();

    if (msg.t === 'ping') {
      // Echo for client RTT; the client also tells us its measured RTT
      send(ws, { t: 'pong', c: msg.c, s: now });
      if (me && Number.isFinite(msg.rtt)) me.rtt = Math.max(0, Math.min(1000, msg.rtt));
      return;
    }

    if (msg.t === 'join' && !me) {
      // Somebody whose connection dropped comes back under the key their page made up:
      // the same player goes on, with the side and the score they had
      const key = typeof msg.rk === 'string' && /^[\w-]{16,64}$/.test(msg.rk) ? msg.rk : null;
      const gone = key && away.get(key);
      const here = key && !gone && humans().find((p) => p.key === key); // the old connection has not noticed yet
      if (gone || here) {
        if (gone) { clearTimeout(gone.timer); away.delete(key); }
        me = gone ? gone.p : here;
        const old = me.ws;
        me.ws = ws;
        if (old && old !== ws) old.close();
        me.full = true; me.sent = null; me.sentAt = ''; // both sides are told everything again
        players.set(me.id, me);
        send(ws, welcome(me, now, true));
        if (gone) broadcast({ t: 'chat', text: `${me.name} вернулся` });
        room?.touch();
        if (!roundEnd) startRound(now);
        else {
          spawn(me); // whatever the page missed, both sides start from the same point
          if (breakUntil && lastResult) send(ws, { ...lastResult, ms: breakUntil - now });
        }
        console.log(`~ ${me.name} (#${me.id}) is back [${mapId}/${mode}] — players: ${players.size}`);
        return;
      }
      if (room && humans().length >= ROOM_MAX_PLAYERS) {
        send(ws, { t: 'full', room: room.code, max: ROOM_MAX_PLAYERS });
        ws.close();
        return;
      }
      const name = String(msg.name || '').replace(/[^\p{L}\p{N} _\-]/gu, '').trim().slice(0, 16) || `Player${nextId}`;
      const team = teams ? (msg.team === 0 || msg.team === 1 ? msg.team : smallerTeam()) : 0;
      me = {
        id: nextId++, ws, name, isBot: false,
        p: [0, 0, 0], c: false, hist: [], yaw: 0, pitch: 0, w: 'rifle',
        hp: PLAYER.maxHp, alive: false, seq: 0, rtt: 0,
        kills: 0, deaths: 0, lastFire: {}, nades: 0, na: false, fx: {}, has: null,
        team, chs: readChars(msg.ch), look: msg.look === 1 ? 1 : 0, key,
        full: true, // the first snapshot tells him everything about everybody
      };
      players.set(me.id, me);
      send(ws, welcome(me, now, false));
      broadcast({ t: 'chat', text: teams ? `${name} присоединился (${TEAM_NAMES[team]})` : `${name} присоединился` });
      if (room && !room.host) room.host = name;
      room?.touch();
      if (!roundEnd) startRound(now); // first player starts the round (and spawns)
      else {
        spawn(me);
        if (breakUntil && lastResult) send(ws, { ...lastResult, ms: breakUntil - now });
      }
      console.log(`+ ${name} (#${me.id}) [${mapId}/${mode}] — players: ${players.size}`);
      return;
    }
    if (!me || me.ws !== ws) return; // not in yet, or this player went on over a newer connection

    switch (msg.t) {
      case 'state':
        // Ignore stale updates from before the latest respawn
        if (!me.alive || msg.seq !== me.seq) return;
        if (Number.isFinite(msg.yaw) && Math.abs(msg.yaw) < 1e6) me.yaw = msg.yaw;
        if (isVec(msg.p)) {
          if (TRUST_MOVES || moves.accept(me, msg.p, !!msg.c, now)) {
            me.p = msg.p;
            me.c = !!msg.c;
            recordHistory(me, now);
          } else {
            // Too fast, too high or through a wall: the player stays where they were. A device that
            // keeps insisting is told where that is; if even that does not help, it starts from a spawn point.
            const fix = moves.refused(me, now);
            if (fix) {
              if (fix.lost) { me.p = pickSpawn(me).slice(); me.hist = []; console.warn(`#${me.id} ${me.name} [${mapId}]: position kept being refused, moved to a spawn point`); }
              fix.done();
              send(ws, { t: 'fix', seq: me.seq, p: me.p });
            }
          }
        }
        if (Number.isFinite(msg.pitch)) me.pitch = Math.max(-1.6, Math.min(1.6, msg.pitch));
        if (ownKey(WEAPONS, msg.w) && (!me.has || me.has[msg.w])) me.w = msg.w;
        me.na = !!msg.na;
        break;
      case 'resync': me.full = true; break; // the client met a player it knows nothing about
      case 'shoot': handleShoot(me, msg, now); break;
      case 'melee': handleMelee(me, msg, now); break;
      case 'nade': handleNade(me, msg, now); break;
      case 'door': handleDoor(me, msg, now); break;
      case 'team': handleTeam(me, msg.team, now); break;
      case 'skin': // another character, picked in the pause menu
        me.chs = readChars(msg.ch);
        me.look = msg.look === 1 ? 1 : 0;
        break;
      // Friends in a room move to another map or mode together and keep their code
      case 'roomset':
        if (room && ownKey(MAPS, msg.map) && (msg.map !== mapId || (msg.mode === 'tdm') !== teams)) {
          room.move(msg.map, msg.mode === 'tdm' ? 'tdm' : 'ffa', me.name);
        }
        break;
      case 'bots': {
        if (now - (me.lastBots || 0) < 500) break;
        me.lastBots = now;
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
  }

  ws.on('close', () => {
    if (!me || me.ws !== ws) return;
    players.delete(me.id);
    broadcast({ t: 'leave', id: me.id });
    broadcast({ t: 'chat', text: `${me.name} вышел` });
    me.ws = null;
    me.alive = false;
    if (me.key) {
      const key = me.key;
      away.set(key, { p: me, timer: setTimeout(() => { away.delete(key); emptied(); }, AWAY_MS) });
    }
    emptied();
    room?.touch();
    console.log(`- ${me.name} (#${me.id}) [${mapId}/${mode}] — players: ${players.size}`);
  });
}

// ---------- simulation loop ----------
// What the others need to know about a player besides where he is; sent only when it changes
function infoOf(p, now) {
  const ch = charOf(p);
  return {
    n: p.name, w: p.w, hp: p.hp, a: p.alive, k: p.kills, d: p.deaths, g: p.nades, r: Math.round(p.rtt),
    c: p.c ? 1 : 0, b: p.isBot ? 1 : 0, ch: ch.id, s: ch.f ? 'f' : '', tm: teams ? p.team : undefined, f: fxBits(p.fx, now),
  };
}
let sentTl = null, sentSc = null; // the round clock and team score as last sent
let lastTick = Date.now();
const loop = setInterval(() => { try { tick(); } catch (err) { logError(`match ${mapId}/${mode}`, err); } }, NET.tickMs);
function tick() {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;

  // Grenades: fixed sub-steps for stable bouncing
  for (const n of nades.values()) {
    const sub = 4;
    for (let i = 0; i < sub; i++) stepNade(n, dt / sub, SOLIDS);
    if (now >= n.explodeAt) { explode(n); nades.delete(n.id); }
  }
  rocketTick(now, dt);

  if (!players.size) return;
  roundTick(now);
  liftTick(now);
  for (const b of bots()) botTick(b, now, dt);
  pickupTick(now);

  // The snapshot. What changes all the time (where everybody is and looks) goes out every tick as
  // bare numbers. Everything else about a player (name, score, weapon, health, ping, clothes...)
  // goes out only when it changes, and only the fields that did. Somebody who has just come in
  // (or asked again with 'resync') gets all of it once.
  const ps = [], changed = [];
  let all = null; // everything about everybody, made only when somebody needs it
  for (const p of players.values()) {
    // a dead player, or one who has not moved or turned since the last tick, is only named
    const at = p.alive ? [p.id, r2(p.p[0]), r2(p.p[1]), r2(p.p[2]), r2(p.yaw), r2(p.pitch)] : [p.id];
    const key = at.join();
    ps.push(key === p.sentAt ? [p.id] : at);
    p.sentAt = key;
    p.at = at;
    const cur = infoOf(p, now), old = p.sent;
    let d = null;
    for (const k in cur) if (!old || old[k] !== cur[k]) (d ||= { id: p.id })[k] = cur[k];
    if (d) changed.push(d);
    p.sent = cur;
  }
  const snap = { t: 'snap', ts: now, ps };
  if (changed.length) snap.m = changed;
  if (nades.size) {
    snap.nades = [];
    for (const n of nades.values()) snap.nades.push({ id: n.id, p: n.p.map(r2), v: n.v.map(r2) });
  }
  // seconds left in the round, or in the break (negative)
  const tl = breakUntil ? -Math.ceil((breakUntil - now) / 1000) : Math.max(0, Math.ceil((roundEnd - now) / 1000));
  const sc = teams ? teamScore.join() : '';
  if (tl !== sentTl) snap.tl = sentTl = tl;
  if (sc !== sentSc) { sentSc = sc; snap.sc = teamScore; }
  let data = null;
  for (const p of players.values()) {
    if (p.ws?.readyState !== 1) continue;
    if (p.full) {
      p.full = false;
      all ||= [...players.values()].map((q) => ({ id: q.id, ...q.sent }));
      p.ws.send(JSON.stringify({ ...snap, ps: [...players.values()].map((q) => q.at), m: all, tl, sc: teams ? teamScore : undefined }));
    } else p.ws.send(data ||= JSON.stringify(snap));
  }
}

return {
  connect, mapId, mode,
  people: () => humans().length,
  // Everyone is sent away with a last message, and the match stops for good
  close(msg) {
    clearInterval(loop);
    for (const p of humans()) { if (msg) send(p.ws, msg); p.ws.close(); }
    for (const g of away.values()) clearTimeout(g.timer);
    away.clear();
    players.clear();
  },
};
}

const r2 = (v) => Math.round(v * 100) / 100;
// Public matches: one per map and mode, always there
const games = {};
for (const id of Object.keys(MAPS)) for (const mode of ['ffa', 'tdm']) games[`${id}/${mode}`] = createGame(mode, id);

// ---------- rooms for friends ----------
// A room is a private match behind a four-digit code. Whoever creates it gets the code, friends
// type it in (or open the link). The code lives while somebody plays and for ROOM_IDLE_MS after
// the last player left, so a dropped connection or a change of map does not lose it.
const rooms = new Map(); // code -> room
function newCode() {
  for (let i = 0; i < 50; i++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return null;
}
// code: a room that was lost when the server restarted opens again under the code its players have
function createRoom(mapId, mode, open, code = newCode()) {
  if (rooms.size >= MAX_ROOMS) return null;
  if (!code || rooms.has(code)) return null;
  const room = {
    code, open, host: '', game: null, timer: null,
    // called whenever somebody joins or leaves: an empty room starts counting down
    touch() {
      clearTimeout(room.timer);
      room.timer = null;
      if (rooms.get(code) === room && !room.game.people()) room.timer = setTimeout(() => closeRoom(room, 'idle'), ROOM_IDLE_MS);
    },
    move(map, mode2, by) {
      const old = room.game;
      room.game = createGame(mode2, map, room);
      old.close({ t: 'move', room: code, map, mode: mode2, by });
      room.touch();
      console.log(`room ${code}: ${by} moved it to ${map}/${mode2}`);
    },
  };
  room.game = createGame(mode, mapId, room);
  rooms.set(code, room);
  room.touch();
  console.log(`room ${code} (${open ? 'open' : 'closed'}) started [${mapId}/${mode}] — rooms: ${rooms.size}`);
  return room;
}
function closeRoom(room, why) {
  clearTimeout(room.timer);
  rooms.delete(room.code);
  room.game.close({ t: 'noroom', room: room.code });
  console.log(`room ${room.code} closed (${why}) — rooms: ${rooms.size}`);
}
// Guessing codes: a handful of wrong ones a minute per address, then a pause
const misses = new Map(); // address -> [count, window start]
function missed(ip, now) {
  const m = misses.get(ip);
  if (!m || now - m[1] > 60000) { misses.set(ip, [1, now]); return; }
  m[0]++;
}
const blocked = (ip, now) => { const m = misses.get(ip); return !!m && now - m[1] <= 60000 && m[0] >= 10; };
setInterval(() => { const now = Date.now(); for (const [ip, m] of misses) if (now - m[1] > 60000) misses.delete(ip); }, 60000).unref();

function refuse(ws, msg) {
  ws.send(JSON.stringify(msg));
  ws.close();
}
// A connection that stopped answering (a phone put to sleep, a dropped network) is closed, so its
// player does not stand in the match as a ghost. Browsers answer these pings by themselves.
const HEARTBEAT_MS = 20000;
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.alive === false) { ws.terminate(); continue; }
    ws.alive = false;
    try { ws.ping(); } catch { /* closing */ }
  }
}, HEARTBEAT_MS).unref();

wss.on('connection', (ws, req) => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', () => { ws.alive = true; });
  ws.on('error', () => {}); // an oversized or malformed frame: the socket closes itself, 'close' does the rest
  let mode = 'ffa', map = 'villa', code = null, hasMap = false, open = false, back = false;
  try {
    const q = new URL(req.url, 'http://x').searchParams;
    if (q.get('mode') === 'tdm') mode = 'tdm';
    if (ownKey(MAPS, q.get('map'))) { map = q.get('map'); hasMap = true; }
    code = q.get('room');
    open = q.get('open') === '1';
    back = q.get('back') === '1'; // a page that was playing and lost the connection
  } catch { /* defaults */ }
  if (!code) { games[`${map}/${mode}`].connect(ws); return; }

  if (code === 'new') {
    const room = createRoom(map, mode, open);
    if (!room) { refuse(ws, { t: 'busy', max: MAX_ROOMS }); return; }
    room.game.connect(ws);
    return;
  }
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now();
  if (blocked(ip, now)) { refuse(ws, { t: 'noroom', room: code, wait: true }); return; }
  let room = rooms.get(code);
  // The server started again (a new version, or it fell asleep) and forgot the rooms:
  // the first of the friends to come back opens theirs again, the rest find it by the same code
  if (!room && back && hasMap && /^\d{4}$/.test(code)) {
    room = createRoom(map, mode, open, code);
    if (!room) { missed(ip, now); refuse(ws, { t: 'busy', max: MAX_ROOMS }); return; }
  }
  if (!room) { missed(ip, now); refuse(ws, { t: 'noroom', room: code }); return; }
  // The page is built for one map: a guest who opened another one is told where the room plays
  if (!hasMap || room.game.mapId !== map) { refuse(ws, { t: 'move', room: code, map: room.game.mapId, mode: room.game.mode }); return; }
  room.game.connect(ws);
});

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
