// «Тренировка»: the firing range and its targets. The range is played in the training mode only,
// the targets stand where a bullet can reach them and never shoot, people cannot hurt each other,
// and nothing here earns experience.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { MAPS, MODES, MODE_NAME, PRACTICE, PLAYER, WEAPONS, modesOf, teamsIn } from '../public/map.js';
import { hitWorld } from '../public/physics.js';
import { targetAt } from '../server/practice.js';
import { createGame } from '../server/game.js';
import { navFor } from '../nav-cache.js';

const M = MAPS.range;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('the range is for training only, and training is only there', () => {
  assert.deepEqual(modesOf('range'), ['practice']);
  for (const id of Object.keys(MAPS)) if (id !== 'range' && id !== 'fort') assert.equal(modesOf(id), MODES, id);
  assert.deepEqual(modesOf('fort'), ['ffa', 'tdm']); // everything is found on the Fort: no shop, no bomb, no weapon race
  assert.ok(!MODES.includes('practice'), 'not offered beside the ordinary modes');
  assert.ok(MODE_NAME.practice);
  assert.ok(!teamsIn('practice'));
});

test('targets: enough of them, of every kind, each with room to stand along its whole walk', () => {
  const T = M.targets;
  assert.ok(T.length >= 20, 'many targets');
  assert.ok(T.some((t) => t.to) && T.some((t) => !t.to) && T.some((t) => t.crouch), 'standing, sitting and walking ones');
  T.forEach((t, i) => {
    assert.ok(!t.to || (t.speed > 0 && t.speed <= PLAYER.speed * 1.45), `target ${i}: no faster than a sprint`);
    const period = t.to ? 2 * ((Math.hypot(t.to[0] - t.p[0], t.to[1] - t.p[2]) / t.speed) * 1000 + (t.wait || 0)) : 1000;
    let last = null;
    for (let k = 0; k <= 200; k++) {
      const ms = (period * k) / 200, at = targetAt(t, i, ms), where = `target ${i} at ${at.x.toFixed(1)}, ${at.z.toFixed(1)}`;
      assert.ok(at.x > M.bounds.minX && at.x < M.bounds.maxX && at.z > M.bounds.minZ && at.z < M.bounds.maxZ, `${where}: outside the map`);
      assert.equal(hitWorld(M.boxes, at.x, t.p[1] + 0.01, at.z), null, `${where}: inside a solid`);
      assert.ok(hitWorld(M.boxes, at.x, t.p[1] - 0.3, at.z, 0.3), `${where}: hangs in the air`);
      assert.ok(Number.isFinite(at.yaw));
      if (last) assert.ok(Math.hypot(at.x - last.x, at.z - last.z) <= (t.speed || 0) * (period / 200 / 1000) + 1e-6, `${where}: jumps`);
      last = at;
    }
    // nobody appears on top of a target
    for (const s of [...M.spawns, ...M.teamSpawns.flat()]) assert.ok(Math.hypot(s[0] - t.p[0], s[2] - t.p[2]) > 3, `target ${i} stands on a spawn point`);
  });
});

test('the squares of the timed test lie on open ground a player can walk to', () => {
  const { nav } = navFor('range'), home = new Set(nav.reachableFrom(nav.nearest(M.spawns[0])));
  assert.ok(M.drillPads.length >= 1);
  for (const d of M.drillPads) {
    assert.equal(hitWorld(M.boxes, d.x, 0.01, d.z), null);
    assert.ok(home.has(nav.nearest([d.x, 0, d.z])), `the square at ${d.x}, ${d.z} cannot be reached`);
    for (const s of M.spawns) assert.ok(Math.hypot(s[0] - d.x, s[2] - d.z) > PRACTICE.padR + 0.5, 'nobody appears on a square');
  }
});

// A real match on the range, with players whose "connection" is an object in this file
function range() {
  const env = process.env.TRUST_MOVES;
  process.env.TRUST_MOVES = '1'; // the test puts a player where it needs them
  const game = createGame('practice', 'range');
  if (env === undefined) delete process.env.TRUST_MOVES; else process.env.TRUST_MOVES = env;
  const join = (name) => {
    const ws = new EventEmitter();
    const c = { ws, got: [], roster: new Map(), id: 0, seq: 0 };
    ws.readyState = 1;
    ws.send = (raw) => {
      const m = JSON.parse(raw);
      if (m.t === 'snap') { for (const d of m.m || []) c.roster.set(d.id, { ...(c.roster.get(d.id) || {}), ...d }); for (const a of m.ps) if (a.length > 1 && c.roster.has(a[0])) c.roster.get(a[0]).p = a.slice(1, 4); return; }
      c.got.push(m);
      if (m.t === 'welcome') c.id = m.id;
      if (m.t === 'spawn' && m.id === c.id) c.seq = m.seq;
    };
    ws.close = () => ws.emit('close');
    ws.terminate = ws.close;
    game.connect(ws);
    c.send = (m) => ws.emit('message', JSON.stringify(m));
    c.send({ t: 'join', name });
    c.wait = async (what, why, ms = 4000) => { for (const until = Date.now() + ms; ;) { const v = what(); if (v) return v; if (Date.now() > until) assert.fail(`${why}: nothing in ${ms} ms`); await sleep(20); } };
    c.targets = () => [...c.roster.values()].filter((p) => p.b === 2);
    // stand four metres south of a place and fire at it until `until()` says enough
    c.shootAt = async (x, z, until, shots = 40, w = 'rifle') => {
      const o = [x, PLAYER.eye, z + 4];
      c.send({ t: 'state', seq: c.seq, p: [x, 0, z + 4], yaw: 0, pitch: 0, w });
      for (let n = 1; n <= shots && !until(); n++) { c.send({ t: 'shoot', w, o, d: [0, -0.1, -1], n }); await sleep(WEAPONS[w].fireMs + 15); }
    };
    return c;
  };
  return { game, join };
}

test('a match on the range: targets that never shoot, fall, and stand up again', async () => {
  const { game, join } = range();
  try {
    const a = join('стрелок');
    assert.equal((await a.wait(() => a.got.find((m) => m.t === 'welcome'), 'welcome')).mode, 'practice');
    await a.wait(() => a.seq && a.targets().length === M.targets.length, 'every target is in the match');
    const first = a.targets().find((p) => p.n === 'Мишень 1');
    assert.ok(first.a, 'the targets are alive');
    assert.deepEqual(first.p, M.targets[0].p);
    const sat = a.targets().find((p) => p.n === `Мишень ${M.targets.findIndex((t) => t.crouch) + 1}`);
    assert.equal(sat.c, 1, 'a sitting target sits');

    // the timed test starts on the square
    const pad = M.drillPads[0];
    a.send({ t: 'state', seq: a.seq, p: [pad.x, 0, pad.z], yaw: 0, pitch: 0, w: 'rifle' });
    const d0 = await a.wait(() => a.got.find((m) => m.t === 'drill'), 'the timed test starts');
    assert.equal(d0.ms, PRACTICE.drillMs); assert.equal(d0.n, 0);

    const [x, , z] = M.targets[0].p;
    await a.shootAt(x, z, () => a.got.some((m) => m.t === 'kill'));
    const kill = a.got.find((m) => m.t === 'kill');
    assert.ok(kill, 'the target went down');
    assert.equal(kill.killer, a.id); assert.equal(kill.victim, first.id);
    assert.ok(a.got.some((m) => m.t === 'drill' && m.n === 1), 'the timed test counted it');
    assert.ok(!a.got.some((m) => m.t === 'xp' && m.n > 0), 'no experience for a target');

    // it stands up again where it stood, sooner than a player would
    const t0 = Date.now();
    const back = await a.wait(() => a.got.find((m) => m.t === 'spawn' && m.id === first.id), 'the target stands up again', PRACTICE.respawnMs + 1500);
    assert.ok(Date.now() - t0 < PRACTICE.respawnMs + 1200);
    assert.deepEqual(back.p, M.targets[0].p);

    // grenades do not run out, bots are not let in
    const mine = () => a.roster.get(a.id);
    const had = mine().g;
    a.send({ t: 'nade', o: [x, PLAYER.eye, z + 4], v: [0, 3, 14] });
    await a.wait(() => a.got.find((m) => m.t === 'throw'), 'a grenade is thrown');
    await sleep(150);
    assert.equal(mine().g, had, 'the grenade is still there');
    a.send({ t: 'bots', action: 'add', n: 3 });
    await sleep(200);
    assert.equal([...a.roster.values()].filter((p) => p.b === 1).length, 0, 'no bots on the range');

    // nobody was shot at all this time
    assert.ok(!a.got.some((m) => m.t === 'hit' && m.target === a.id && m.by !== a.id), 'the targets do not shoot');
    assert.ok(!a.got.some((m) => m.t === 'end'), 'no round ends here');
  } finally { game.close(); }
});

test('two people on the range cannot hurt each other', async () => {
  const { game, join } = range();
  try {
    const a = join('первый'), b = join('второй');
    await a.wait(() => a.seq && b.seq && a.roster.has(b.id), 'both are in');
    b.send({ t: 'state', seq: b.seq, p: [6, 0, 20], yaw: 0, pitch: 0, w: 'rifle' });
    await sleep(120);
    await a.shootAt(6, 20, () => false, 5);
    assert.ok(!a.got.some((m) => m.t === 'hit' && m.target === b.id), 'a bullet does nothing to a friend');
    // a rocket at their feet
    a.send({ t: 'state', seq: a.seq, p: [6, 0, 26], yaw: 0, pitch: 0, w: 'rpg' });
    a.send({ t: 'shoot', w: 'rpg', o: [6, PLAYER.eye, 26], d: [0, -0.25, -1] });
    await a.wait(() => a.got.find((m) => m.t === 'rx'), 'the rocket lands');
    await sleep(100);
    assert.ok(!a.got.some((m) => m.t === 'hit' && m.target === b.id), 'nor does a rocket');
    assert.equal(a.roster.get(b.id).hp, PLAYER.maxHp);
  } finally { game.close(); }
});
