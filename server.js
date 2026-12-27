import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MAPS, modesOf } from './public/map.js';
import { createGame } from './server/game.js';
import { MAX_ROOMS, ROOM_MAX_PLAYERS, ROOM_IDLE_MS, ownKey, logError } from './server/common.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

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
process.on('uncaughtException', (err) => logError('uncaught', err));
process.on('unhandledRejection', (err) => logError('unhandled promise', err));

// ---------- one match ----------
// Every map runs three matches side by side: 'ffa' (everyone against everyone), 'gun' (гонка вооружений) and 'tdm'
// (team against team). Each has its own players, doors and pickups.

// Public matches: one per map and mode, always there
const games = {};
for (const id of Object.keys(MAPS)) for (const mode of modesOf(id)) games[`${id}/${mode}`] = createGame(mode, id);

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
    if (ownKey(MAPS, q.get('map'))) { map = q.get('map'); hasMap = true; }
    mode = modesOf(map).includes(q.get('mode')) ? q.get('mode') : modesOf(map)[0]; // the firing range is for training only, training is only there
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
