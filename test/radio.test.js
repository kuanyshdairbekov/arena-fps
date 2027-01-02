// Radio: orders to the bots of one's own side. A real match runs here (server/game.js) with
// people that are plain objects in place of connections.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { MAPS } from '../public/map.js';
import { RADIO, RADIO_BY_ID, RADIO_ACK, radioFor } from '../public/radio.js';
import { readFileSync } from 'node:fs';

process.env.TRUST_MOVES = '1'; // the test puts its player where it needs them
const { createGame } = await import('../server/game.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Somebody at the other end of a connection: remembers what the server said and where everybody is
function person(game, name, team) {
  const ws = new EventEmitter();
  const p = { ws, got: [], at: new Map(), info: new Map(), id: 0, seq: 0 };
  ws.readyState = 1;
  ws.send = (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'snap') {
      for (const a of m.ps) if (a.length > 1) p.at.set(a[0], a.slice(1, 4));
      for (const d of m.m || []) p.info.set(d.id, { ...p.info.get(d.id), ...d });
      return;
    }
    if (m.t === 'welcome') p.id = m.id;
    if (m.t === 'spawn' && m.id === p.id) { p.seq = m.seq; p.pos = m.p; }
    p.got.push(m);
  };
  ws.close = () => { ws.readyState = 3; ws.emit('close'); };
  ws.terminate = ws.close;
  p.say = (m) => ws.emit('message', JSON.stringify(m));
  p.last = (t) => p.got.filter((m) => m.t === t).at(-1);
  p.moveTo = (pos) => { p.pos = pos; p.say({ t: 'state', seq: p.seq, p: pos, yaw: 0, pitch: 0, w: 'rifle' }); };
  game.connect(ws);
  p.say({ t: 'join', name, team });
  return p;
}
const bots = (p, team) => [...p.info.values()].filter((i) => i.b && i.tm === team && i.a).map((i) => ({ id: i.id, p: p.at.get(i.id) }));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

test('the list of orders: ids are unique, every order has its words, the bomb ones only in «Бомба»', () => {
  assert.equal(new Set(RADIO.map((c) => c.id)).size, RADIO.length);
  for (const c of RADIO) assert.ok(c.label && c.say, c.id);
  assert.deepEqual(radioFor('tdm').slice(0, 4).map((c) => c.id), ['hold', 'follow', 'defend', 'push'], 'the numbers Talgat asked for');
  assert.ok(!radioFor('tdm').some((c) => c.bomb) && radioFor('bomb').some((c) => c.id === 'siteA'));
  assert.ok(radioFor('bomb').length <= 9, 'one number key each');
  assert.ok(RADIO_ACK.length && RADIO_BY_ID.free);
  assert.match(readFileSync(new URL('../public/keybinds.js', import.meta.url), 'utf8'), /id: 'radio', label: '[^']+', code: 'KeyZ'/, 'the radio opens with Z');
});

test('without sides there is nobody to order', async () => {
  const game = createGame('ffa', 'desert');
  const me = person(game, 'Solo');
  me.say({ t: 'radio', c: 'follow' });
  assert.equal(me.last('radio')?.c, 'solo');
  game.close();
});

test('bots of my side stand, follow, defend and run ahead when told; the other side hears nothing', { timeout: 60000 }, async () => {
  const game = createGame('tdm', 'desert');
  try {
  // three idle people on the other side, so that the bots all come to mine
  const others = [1, 2, 3].map((i) => person(game, `Other${i}`, 1));
  const me = person(game, 'Chief', 0);
  me.say({ t: 'bots', action: 'add', n: 2, difficulty: 'easy' });
  await sleep(1200);
  let mine = bots(me, 0);
  assert.equal(mine.length, 2, 'both bots are on my side');

  // rubbish is ignored
  me.say({ t: 'radio', c: 'toString' }); me.say({ t: 'radio' }); me.say({ t: 'radio', c: 'siteA' });
  assert.equal(me.last('order').c, '');
  assert.equal(me.last('radio'), undefined);

  me.say({ t: 'radio', c: 'hold' });
  assert.equal(me.last('order').c, 'hold');
  assert.equal(me.last('order').by, me.id);
  assert.equal(me.last('radio').c, 'hold');
  const stood = new Map(mine.map((b) => [b.id, b.p]));
  await sleep(2500);
  assert.equal(me.last('radio').c, 'ok', 'a bot answers');
  for (const b of bots(me, 0)) assert.ok(dist(b.p, stood.get(b.id)) < 1.5, `bot ${b.id} left its place: ${dist(b.p, stood.get(b.id)).toFixed(1)} m`);
  assert.ok(!others[0].got.some((m) => m.t === 'radio' || m.t === 'order' && m.c), 'the enemy does not hear the radio');

  // follow: I appear at another spawn point of my base, the bots come to me
  const far = MAPS.desert.teamSpawns[0].map((s) => s.slice()).sort((a, b) => dist(b, me.pos) - dist(a, me.pos))[0];
  me.moveTo(far);
  await sleep(700);
  me.say({ t: 'radio', c: 'follow' });
  assert.equal(me.last('order').c, 'follow');
  for (let i = 0; i < 36 && !bots(me, 0).every((b) => dist(b.p, far) < 6.5); i++) await sleep(500);
  for (const b of bots(me, 0)) assert.ok(dist(b.p, far) < 6.5, `bot ${b.id} did not come: ${dist(b.p, far).toFixed(1)} m away`);

  // defend: places around the spot, and they stay there
  await sleep(700);
  me.say({ t: 'radio', c: 'defend' });
  await sleep(3500);
  for (const b of bots(me, 0)) assert.ok(dist(b.p, far) < 9.5, `bot ${b.id} is ${dist(b.p, far).toFixed(1)} m from the position`);

  // ahead: they leave, and the order is over by itself afterwards
  me.say({ t: 'radio', c: 'push' });
  assert.equal(me.last('order').c, 'push');
  const before = new Map(bots(me, 0).map((b) => [b.id, b.p]));
  // a bot first finds its way and may start around a corner, so three metres can take one second or five
  const ran = () => bots(me, 0).some((b) => before.has(b.id) && dist(b.p, before.get(b.id)) > 3);
  for (let i = 0; i < 24 && !ran(); i++) await sleep(500);
  assert.ok(ran(), 'nobody ran');

  await sleep(700);
  me.say({ t: 'radio', c: 'free' });
  assert.equal(me.last('order').c, '');

  // an order dies with its author's leaving
  await sleep(700);
  me.say({ t: 'radio', c: 'hold' });
  const mate = person(game, 'Mate', 0);
  assert.equal(mate.last('order').c, 'hold', 'a newcomer learns the order in force');
  me.ws.close();
  await sleep(300);
  assert.equal(mate.last('order').c, '');
  } finally { game.close(); }
});
