// The real server, started on a spare port: does it come up, serve the page, let people into
// public matches and friend rooms, run bots, and stay alive when it is sent rubbish.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { readSnap } from '../public/snapshot.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let proc, port, log = '', exited = null;
const http = (p) => fetch(`http://127.0.0.1:${port}${p}`);

before(async () => {
  port = await new Promise((done) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); }); });
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  proc.on('exit', (code, signal) => { exited = { code, signal }; });
  const until = Date.now() + 90000;
  for (;;) {
    if (exited) throw new Error(`the server stopped while starting:\n${log.slice(-2000)}`);
    try { if ((await http('/health')).ok) return; } catch { /* not up yet */ }
    if (Date.now() > until) throw new Error(`the server did not start in 90 s:\n${log.slice(-2000)}`);
    await sleep(200);
  }
}, { timeout: 100000 });
after(() => { proc?.kill(); });

const alive = () => assert.equal(exited, null, `the server crashed:\n${log.slice(-3000)}`);

// A player: connects, joins, keeps every message it was sent.
function player(query, name = 'tester', { join = true, rk } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/?${query}`);
  const c = { ws, got: [], closed: false, id: 0, seq: 0, last: null, roster: new Map() };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'snap') { m.players = readSnap(c.roster, m); c.last = m; return; }
    c.got.push(m);
    if (m.t === 'welcome') c.id = m.id;
    if (m.t === 'spawn' && m.id === c.id) { c.seq = m.seq; c.pos = m.p; }
  });
  ws.on('close', () => { c.closed = true; });
  ws.on('error', () => { c.closed = true; });
  ws.on('open', () => { if (join) ws.send(JSON.stringify({ t: 'join', name, rk })); });
  c.send = (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  c.find = (t) => c.got.find((m) => m.t === t);
  // waits until `what()` gives something, or fails with what was received instead
  c.wait = async (what, why, ms = 5000) => {
    const until = Date.now() + ms;
    for (;;) {
      const v = what();
      if (v) return v;
      alive();
      if (Date.now() > until) assert.fail(`${why}: nothing in ${ms} ms. Got: ${JSON.stringify(c.got.map((m) => m.t))}`);
      await sleep(25);
    }
  };
  c.close = () => ws.close();
  return c;
}
const inSnap = (c, id) => c.last?.players.find((p) => p.id === id);

test('the page and the status addresses are served', async () => {
  const page = await http('/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /<script[^>]+src="\/main\.js"/);
  for (const p of ['/main.js', '/map.js', '/config.js', '/vendor/three.module.js', '/vendor/jsm/loaders/GLTFLoader.js', '/vendor/rapier.mjs']) {
    const r = await http(p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-type'), /javascript/, p);
    await r.arrayBuffer();
  }
  assert.equal((await http('/no-such-file.js')).status, 404);
  assert.notEqual((await http('/..%2f..%2fpackage.json')).status, 200, 'files outside public/ are not given out');
  assert.notEqual((await http('/%2e%2e/server.js')).status, 200);
  const stats = await (await http('/stats')).json();
  assert.ok(Number.isInteger(stats.players) && Number.isInteger(stats.rooms) && stats.maxRooms > 0);
  assert.ok(Array.isArray((await (await http('/rooms')).json()).list));
});

for (const map of ['villa', 'desert', 'fort', 'ski']) {
  test(`public match on ${map}: join, spawn, snapshots, bots`, async () => {
    const a = player(`map=${map}&mode=ffa`, 'Тест <script>');
    try {
      const w = await a.wait(() => a.find('welcome'), 'welcome');
      assert.ok(w.id > 0 && w.mode === 'ffa' && Array.isArray(w.pk));
      const sp = await a.wait(() => a.got.find((m) => m.t === 'spawn' && m.id === w.id), 'my spawn');
      assert.ok(sp.p.length === 3 && sp.p.every(Number.isFinite) && sp.seq > 0);
      const me = await a.wait(() => inSnap(a, w.id), 'me in a snapshot');
      assert.equal(me.a, true); assert.equal(me.hp, 100);
      assert.ok(!JSON.stringify([a.got, a.last]).includes('<script'), 'a name is cleaned before it is shown to others');

      a.send({ t: 'bots', action: 'add', n: 3, difficulty: 'hard' });
      const bots = () => (a.last?.players || []).filter((p) => p.b);
      await a.wait(() => bots().length === 3, 'three bots');
      const start = new Map(bots().map((b) => [b.id, b.p]));
      await sleep(2500);
      alive();
      const moved = bots().filter((b) => start.has(b.id) && Math.hypot(b.p[0] - start.get(b.id)[0], b.p[2] - start.get(b.id)[2]) > 0.5);
      assert.ok(moved.length >= 2, `bots walk (${moved.length} of 3 moved)`);
      for (const b of bots()) assert.ok(b.p.every(Number.isFinite) && b.p[1] > -5, 'a bot is on the map');
      a.send({ t: 'bots', action: 'clear' });
      await a.wait(() => a.last && bots().length === 0, 'bots removed');
    } finally { a.close(); }
  });
}

test('the Fort has no bomb match and no weapon race: asking for one gives free-for-all', async () => {
  for (const mode of ['bomb', 'gun']) {
    const a = player(`map=fort&mode=${mode}`, 'fortress');
    try {
      const w = await a.wait(() => a.find('welcome'), 'welcome');
      assert.equal(w.mode, 'ffa');
      await a.wait(() => a.find('spawn'), 'spawn');
      await sleep(150);
      assert.equal(a.find('eco'), undefined, 'no money on the Fort');
    } finally { a.close(); }
  }
});

test('weapon race: the first weapon of the ladder, no grenades, bots keep to it too', async () => {
  const a = player('map=desert&mode=gun', 'racer');
  try {
    const w = await a.wait(() => a.find('welcome'), 'welcome');
    assert.equal(w.mode, 'gun');
    const r = await a.wait(() => a.find('race'), 'my step of the ladder');
    assert.equal(r.lv, 0);
    const me = await a.wait(() => inSnap(a, w.id), 'me in a snapshot');
    assert.equal(me.w, 'rifle'); assert.equal(me.lv, 0); assert.equal(me.g, 0);
    a.send({ t: 'state', seq: a.seq, p: a.pos, yaw: 0, pitch: 0, w: 'sniper' });
    a.send({ t: 'nade', o: [a.pos[0], a.pos[1] + 1.6, a.pos[2]], v: [0, 5, 0] });
    a.send({ t: 'bots', action: 'add', n: 2 });
    const bots = () => (a.last?.players || []).filter((p) => p.b);
    await a.wait(() => bots().length === 2, 'two bots');
    await sleep(300);
    assert.equal(inSnap(a, w.id).w, 'rifle', 'a weapon of another step cannot be taken out');
    assert.ok(!a.find('throw'), 'no grenades in a weapon race');
    for (const b of bots()) { assert.equal(b.lv, 0); assert.equal(b.w, 'rifle'); }
    a.send({ t: 'state', seq: a.seq, p: a.pos, yaw: 0, pitch: 0, w: 'knife' });
    await a.wait(() => inSnap(a, w.id).w === 'knife', 'the knife is always there');
    alive();
  } finally { a.close(); }
});

test('two players see each other; one leaving is announced', async () => {
  const a = player('map=villa&mode=tdm', 'one'), b = player('map=villa&mode=tdm', 'two');
  try {
    const wa = await a.wait(() => a.find('welcome'), 'welcome a'), wb = await b.wait(() => b.find('welcome'), 'welcome b');
    assert.notEqual(wa.id, wb.id);
    assert.notEqual(wa.team, wb.team, 'the second player goes to the smaller team');
    await a.wait(() => inSnap(a, wb.id), 'a sees b');
    await b.wait(() => inSnap(b, wa.id), 'b sees a');
    assert.equal((await (await http('/stats')).json()).players, 2);
    b.close();
    await a.wait(() => a.got.find((m) => m.t === 'leave' && m.id === wb.id), 'leave');
    await a.wait(() => a.last && !inSnap(a, wb.id), 'b gone from snapshots');
  } finally { a.close(); b.close(); }
});

test('friend rooms: made with a code, joined by it, refused without it', async () => {
  const host = player('room=new&map=fort&mode=ffa', 'host');
  const made = [host];
  try {
    const w = await host.wait(() => host.find('welcome'), 'welcome');
    assert.match(String(w.room), /^\d{4}$/);
    const guest = player(`room=${w.room}&map=fort`, 'guest'); made.push(guest);
    const wg = await guest.wait(() => guest.find('welcome'), 'guest welcome');
    assert.equal(wg.room, w.room);
    await host.wait(() => inSnap(host, wg.id), 'host sees the guest');

    const wrongMap = player(`room=${w.room}&map=villa`, 'x'); made.push(wrongMap);
    const mv = await wrongMap.wait(() => wrongMap.find('move'), 'told where the room plays');
    assert.equal(mv.map, 'fort');
    const bad = w.room === '0000' ? '0001' : '0000';
    const noRoom = player(`room=${bad}&map=fort`, 'x'); made.push(noRoom);
    await noRoom.wait(() => noRoom.find('noroom'), 'no such room');
    await noRoom.wait(() => noRoom.closed, 'and the connection is closed');

    const list = (await (await http('/rooms')).json()).list;
    const row = list.find((r) => !r.pub && r.players === 2);
    assert.ok(row && row.map === 'fort' && !row.open && row.code === undefined, 'a closed room is listed without its code');
  } finally { for (const c of made) c.close(); }
});

test('a dropped connection: the player comes back as the same one, and a lost room opens again', async () => {
  const key = 'k'.repeat(24);
  const host = player('room=new&map=villa&mode=tdm', 'host', { rk: key });
  const made = [host];
  try {
    const w = await host.wait(() => host.find('welcome'), 'welcome');
    const guest = player(`room=${w.room}&map=villa`, 'guest', { rk: 'g'.repeat(24) }); made.push(guest);
    const wg = await guest.wait(() => guest.find('welcome'), 'guest welcome');
    host.send({ t: 'bots', action: 'add', n: 2 });
    await guest.wait(() => guest.last?.players.filter((p) => p.b).length === 2, 'two bots');

    host.ws.terminate(); // the line is cut, nobody said goodbye
    await guest.wait(() => guest.got.find((m) => m.t === 'leave' && m.id === w.id), 'the others see the player leave');
    const back = player(`room=${w.room}&map=villa&back=1`, 'host', { rk: key }); made.push(back);
    const wb = await back.wait(() => back.find('welcome'), 'welcome back');
    assert.equal(wb.id, w.id, 'the same player');
    assert.equal(wb.team, w.team, 'on the same side');
    assert.equal(wb.back, 1);
    await back.wait(() => back.seq, 'a fresh spawn');
    await guest.wait(() => inSnap(guest, w.id), 'the others see the player again');

    // the new connection arrives before the server noticed the old one is dead
    const again = player(`room=${w.room}&map=villa&back=1`, 'host', { rk: key }); made.push(again);
    assert.equal((await again.wait(() => again.find('welcome'), 'welcome again')).id, w.id);
    await back.wait(() => back.closed, 'the old connection is closed');
    await sleep(200);
    assert.equal(guest.last.players.filter((p) => !p.b).length, 2, 'nobody is there twice');

    // alone with bots: they wait for the one who dropped
    guest.close(); again.ws.terminate();
    await sleep(500);
    const alone = player(`room=${w.room}&map=villa&back=1`, 'host', { rk: key }); made.push(alone);
    await alone.wait(() => alone.last, 'a snapshot');
    assert.equal(alone.last.players.filter((p) => p.b).length, 2, 'the bots are still there');
    assert.equal(alone.find('welcome').id, w.id);

    // somebody else's key is nobody's place
    const other = player(`room=${w.room}&map=villa`, 'other', { rk: 'o'.repeat(24) }); made.push(other);
    assert.notEqual((await other.wait(() => other.find('welcome'), 'welcome')).id, w.id);
    assert.notEqual(wg.id, w.id);

    // the server forgot a room (it restarted): a page that was playing opens it again under its code
    const free = ['7001', '7002', '7003'].find((c) => c !== w.room);
    const lost = player(`room=${free}&map=fort&mode=ffa&back=1`, 'lost', { rk: key }); made.push(lost);
    assert.equal((await lost.wait(() => lost.find('welcome'), 'the room is there again')).room, free);
    const friend = player(`room=${free}&map=fort`, 'friend'); made.push(friend);
    const wf = await friend.wait(() => friend.find('welcome'), 'a friend finds it by the same code');
    await lost.wait(() => inSnap(lost, wf.id), 'and they play together');
  } finally { for (const c of made) c.close(); }
});

test('rubbish from a client does not stop the server', async () => {
  const a = player('map=villa', 'noise');
  try {
    await a.wait(() => a.seq, 'spawn');
    for (const m of ['', 'not json', '{', 'null', 'true', '[null]', '{"t":null}', '{"t":{}}', '[]', '42', '"text"', '{}', '{"t":"no-such"}', '{"t":"state"}', '{"t":"shoot"}', '{"t":"melee"}', '{"t":"nade"}',
      '{"t":"door"}', '{"t":"team"}', '{"t":"skin"}', '{"t":"bots"}', '{"t":"roomset"}', '{"t":"ping"}', '{"t":"join"}',
      JSON.stringify({ t: 'state', seq: a.seq, p: ['a', null, {}], yaw: 'x', pitch: 1e999, w: 'constructor' }),
      JSON.stringify({ t: 'shoot', w: 'rifle', o: [0, 0], d: 'up', n: -1 }),
      JSON.stringify({ t: 'shoot', w: 'nope', o: [0, 1, 0], d: [0, 0, -1], n: 1 }),
      JSON.stringify({ t: 'nade', o: [NaN, 0, 0], d: [0, 0, 0] }),
      JSON.stringify({ t: 'door', i: 9999 }), JSON.stringify({ t: 'bots', action: 'add', n: 1e9, difficulty: '__proto__' }),
      JSON.stringify({ t: 'skin', ch: { length: 1e9 } }), JSON.stringify({ t: 'team', team: 77 })]) a.send(m);
    const rude = player('map=villa', 'rude');
    await rude.wait(() => rude.seq, 'spawn');
    rude.ws.send(Buffer.alloc(200000, 0x20)); // far bigger than anything the game sends
    await rude.wait(() => rude.closed, 'an oversized message closes that connection only');
    assert.notEqual((await http('/%00')).status, 200);
    assert.notEqual((await http('/a%00b.js')).status, 200);
    const silent = player('map=villa', '', { join: false });
    await sleep(100);
    silent.send({ t: 'state', seq: 1, p: [0, 0, 0] }); silent.send({ t: 'shoot' }); // before joining
    await sleep(600);
    alive();
    const mark = a.last.ts;
    await a.wait(() => a.last.ts > mark, 'snapshots keep coming');
    assert.equal(a.closed, false);
    assert.ok((await http('/health')).ok);
    silent.close();
  } finally { a.close(); }
});

test('a player cannot put themselves anywhere they like', async () => {
  const a = player('map=villa', 'jumper');
  try {
    await a.wait(() => a.seq, 'spawn');
    const w = a.find('welcome'), from = a.pos;
    // a step is taken
    a.send({ t: 'state', seq: a.seq, p: [from[0], from[1], from[2] + 0.1], yaw: 0, pitch: 0, w: 'rifle' });
    await a.wait(() => inSnap(a, w.id)?.p[2] === Math.round((from[2] + 0.1) * 100) / 100, 'an ordinary step is taken');
    // a leap to the other end of the map and into the sky is not
    const until = Date.now() + 1500;
    while (Date.now() < until) { a.send({ t: 'state', seq: a.seq, p: [from[0] + 25, from[1] + 30, from[2] - 25], yaw: 0, pitch: 0, w: 'rifle' }); await sleep(33); }
    const me = inSnap(a, w.id);
    assert.ok(Math.hypot(me.p[0] - from[0], me.p[1] - from[1], me.p[2] - from[2]) < 0.5, `the server kept the player in place (${JSON.stringify(me.p)})`);
    const fix = await a.wait(() => a.find('fix'), 'the device is told where the player really is');
    assert.equal(fix.seq, a.seq);
    assert.ok(Math.hypot(fix.p[0] - from[0], fix.p[2] - from[2]) < 0.5);
    alive();
  } finally { a.close(); }
});

// Snapshots carry names, scores and the like only when they change, so whoever comes later
// must be told everything once, and may ask for it again.
test('a late joiner gets the same picture of the match as the first player', async () => {
  const a = player('map=desert&mode=tdm&room=new', 'early');
  let b;
  try {
    const w = await a.wait(() => a.find('welcome'), 'welcome');
    a.send({ t: 'bots', action: 'add', n: 3, difficulty: 'hard' });
    await a.wait(() => a.last?.players.length === 4, 'three bots in snapshots');
    await sleep(500);
    b = player(`map=desert&mode=tdm&room=${w.room}`, 'late');
    const view = (c) => JSON.stringify([...c.roster.values()].sort((x, y) => x.id - y.id));
    const same = () => a.last && b.last && a.last.ts === b.last.ts && a.roster.size === 5 && view(a) === view(b);
    await b.wait(same, 'both see the same five players', 5000);
    for (const p of b.last.players) {
      assert.ok(p.n && p.ch && (p.tm === 0 || p.tm === 1), `name, character and side of #${p.id}`);
      if (p.a) assert.equal(p.p.length, 3, `position of #${p.id}`);
    }
    assert.equal(b.last.players.unknown, false);
    assert.ok(Number.isFinite(b.last.tl) && b.last.sc, 'round clock and team score in the first snapshot');
    // losing the roster is noticed, and asking again brings it back
    b.roster.clear();
    await b.wait(() => b.last.players.unknown, 'unknown players noticed');
    b.send({ t: 'resync' });
    await b.wait(same, 'the same picture again after a resync', 5000);
    // a snapshot between changes is small: positions only
    const quiet = await a.wait(() => (!a.last.m ? a.last : null), 'a snapshot without changes');
    assert.ok(JSON.stringify({ ...quiet, players: undefined }).length < 400, 'a quiet snapshot of five players stays under 400 bytes');
  } finally { a.close(); b?.close(); }
});
