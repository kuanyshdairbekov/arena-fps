// «Бомба»: the points on every map, a round from the freeze to each of its endings, and the
// numbers of the smoke and flash grenades.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, MODES, MODE_NAME, BOMB, BOMB_SITES, NADES, NADE_KINDS, teamsIn, siteAt, smokeBetween, flashPower, PLAYER } from '../public/map.js';
import { hitWorld } from '../public/physics.js';
import { navFor } from '../nav-cache.js';
import { installBomb } from '../server/bomb.js';
import { installEconomy } from '../server/economy.js';
import { MATCH, ECON } from '../public/economy.js';

test('the mode is known and has two sides', () => {
  assert.ok(MODES.includes('bomb') && MODE_NAME.bomb);
  assert.ok(teamsIn('bomb') && teamsIn('tdm') && !teamsIn('ffa') && !teamsIn('gun'));
  assert.ok(BOMB.plantMs < BOMB.defuseMs && BOMB.defuseMs < BOMB.fuseMs, 'the bomb can be taken apart in time');
});

for (const id of Object.keys(MAPS)) {
  if (MAPS[id].modes && !MAPS[id].modes.includes('bomb')) continue; // the firing range: training only
  test(`map ${id}: two points where a bomb can be set, reachable from both bases`, () => {
    const M = MAPS[id], S = BOMB_SITES[id];
    assert.ok(S && S.sites.length === 2, 'two points');
    const { nav } = navFor(id);
    const solids = M.boxes;
    S.sites.forEach((p, i) => {
      assert.equal(siteAt(id, p), i);
      assert.ok(!hitWorld(solids, p[0], p[1], p[2]), `point ${i}: no room to stand`);
      assert.ok(hitWorld(solids, p[0], p[1] - 0.05, p[2], 0.05), `point ${i}: nothing underfoot`);
      // room to stand around the middle too: at least half of the circle is free floor
      let free = 0, all = 0;
      for (let a = 0; a < 6.28; a += 0.4) for (const r of [1.5, 3]) { all++; const x = p[0] + Math.cos(a) * r, z = p[2] + Math.sin(a) * r; if (!hitWorld(solids, x, p[1], z) && hitWorld(solids, x, p[1] - 0.05, z, 0.05)) free++; }
      assert.ok(free >= all / 2, `point ${i}: only ${free} of ${all} places around it are free`);
      const goal = nav.nearest(p, 4);
      for (const t of [0, 1]) {
        const from = nav.nearest(M.teamSpawns[t][0]);
        const path = nav.path(from, goal);
        assert.ok(path && path.length, `point ${i}: no way from the base of side ${t}`);
        assert.ok(nav.path(goal, from)?.length, `point ${i}: no way back to the base of side ${t}`);
      }
    });
    assert.ok(Math.hypot(S.sites[0][0] - S.sites[1][0], S.sites[0][2] - S.sites[1][2]) > BOMB.siteR * 3, 'the points are apart');
  });
}

// A match with nothing but the bomb rules: players are plain objects, the clock is a number
function match(mapId = 'desert') {
  const G = { mode: 'bomb', mapId, said: [], sent: [], players: new Map(), nades: new Map(), rockets: new Map(), teamScore: [0, 0], SOLIDS: MAPS[mapId].boxes, ended: 0, xp: [], blasts: [] };
  G.send = (ws, m) => G.sent.push(m);
  G.broadcast = (m) => G.said.push(m);
  G.clearSmokes = () => {};
  G.pickSpawn = (p) => MAPS[mapId].teamSpawns[p.team][0];
  G.endRound = () => { G.ended++; };
  G.bombXp = (p, why) => G.xp.push([p.id, why]);
  G.bombBlast = (at) => G.blasts.push(at);
  installEconomy(G);
  installBomb(G);
  G.spawn = (p) => { if (!G.bombMaySpawn()) { p.alive = false; return; } p.alive = true; p.p = G.pickSpawn(p).slice(); G.ecoArm(p); };
  let id = 1;
  G.join = (team, isBot = false) => { const p = { id: id++, name: `p${id}`, team, isBot, alive: false, p: [0, 0, 0], ws: isBot ? null : {} }; G.players.set(p.id, p); G.spawn(p); return p; };
  G.last = (t) => G.said.filter((m) => m.t === t).at(-1);
  return G;
}
// two against two, the round already live; returns the players by side
function live(G, now = 1000) {
  const t = [G.join(0), G.join(0)], c = [G.join(1), G.join(1)];
  G.bombMatchStart(now);
  assert.equal(G.B.phase, 'freeze');
  assert.ok(G.bombBusy());
  G.bombTick(now + BOMB.freezeMs);
  assert.equal(G.B.phase, 'live');
  return { t, c, carrier: G.players.get(G.B.carrier), at: now + BOMB.freezeMs };
}
const SITE = BOMB_SITES.desert.sites;

test('one side alone only warms up; the round starts when the other side appears', () => {
  const G = match(), a = G.join(0);
  G.bombMatchStart(0);
  assert.equal(G.B.phase, 'warm');
  a.alive = false; G.spawn(a);
  assert.ok(a.alive, 'in a warm-up people come back to life');
  G.join(1);
  G.bombTick(10);
  assert.equal(G.B.phase, 'freeze');
  assert.equal(G.B.n, 1);
  assert.equal(G.B.carrier, a.id, 'the only terrorist carries the bomb');
});

test('one life a round: the dead and the late wait for the next one', () => {
  const G = match(), { t } = live(G);
  t[0].alive = false; G.spawn(t[0]);
  assert.equal(t[0].alive, false);
  const late = G.join(1);
  assert.equal(late.alive, false);
});

test('the bomb is set only by its carrier, only at a point, and takes its time', () => {
  const G = match(), { t, c, carrier, at } = live(G);
  const other = t.find((p) => p !== carrier);
  assert.equal(G.bombAct(carrier, 'plant', at), false, 'not at the base');
  carrier.p = SITE[0].slice(); other.p = SITE[0].slice();
  assert.equal(G.bombAct(other, 'plant', at), false, 'not without the bomb');
  assert.equal(G.bombAct(c[0], 'plant', at), false);
  assert.equal(G.bombAct(carrier, 'plant', at), true);
  G.bombTick(at + BOMB.plantMs - 100);
  assert.equal(G.B.planted, false);
  G.bombTick(at + BOMB.plantMs);
  assert.ok(G.B.planted);
  assert.equal(G.B.site, 0);
  assert.deepEqual(G.xp, [[carrier.id, 'plant']]);
  assert.equal(G.last('bomb').pl, 1);
});

test('a step away drops the work, and so does letting go', () => {
  const G = match(), { carrier, at } = live(G);
  carrier.p = SITE[1].slice();
  G.bombAct(carrier, 'plant', at);
  carrier.p = [SITE[1][0] + BOMB.still + 0.3, SITE[1][1], SITE[1][2]];
  G.bombTick(at + 500);
  assert.equal(G.B.act, null);
  G.bombTick(at + BOMB.plantMs + 600);
  assert.equal(G.B.planted, false);
  G.bombAct(carrier, 'plant', at + 5000);
  G.bombAct(carrier, 'stop', at + 5100);
  assert.equal(G.B.act, null);
});

function planted(G) {
  const r = live(G);
  r.carrier.p = SITE[0].slice();
  G.bombAct(r.carrier, 'plant', r.at);
  G.bombTick(r.at + BOMB.plantMs);
  return { ...r, at: r.at + BOMB.plantMs };
}
test('the bomb goes off: the terrorists take the round, everybody near is hit', () => {
  const G = match(), { at } = planted(G);
  G.bombTick(at + BOMB.fuseMs - 50);
  assert.equal(G.B.phase, 'live');
  G.bombTick(at + BOMB.fuseMs);
  assert.equal(G.B.phase, 'over');
  assert.deepEqual(G.teamScore, [1, 0]);
  assert.equal(G.blasts.length, 1);
  assert.equal(G.last('bomb').why, 'boom');
});
test('the bomb is taken apart: the round goes to the other side, even with every terrorist dead', () => {
  const G = match(), { t, c, at } = planted(G);
  for (const p of t) p.alive = false;
  G.bombTick(at + 100);
  assert.equal(G.B.phase, 'live', 'dead terrorists do not end a round with the bomb set');
  assert.equal(G.bombAct(c[0], 'defuse', at + 200), false, 'too far from the bomb');
  c[0].p = [SITE[0][0] + 1, SITE[0][1], SITE[0][2]];
  assert.equal(G.bombAct(c[0], 'defuse', at + 200), true);
  assert.equal(G.bombAct(c[1], 'defuse', at + 300), false, 'one pair of hands at a time');
  G.bombTick(at + 200 + BOMB.defuseMs);
  assert.equal(G.B.phase, 'over');
  assert.deepEqual(G.teamScore, [0, 1]);
  assert.equal(G.last('bomb').why, 'defuse');
  assert.deepEqual(G.xp.at(-1), [c[0].id, 'defuse']);
});
test('a round also ends by time and by one side dying out', () => {
  let G = match(), r = live(G);
  G.bombTick(r.at + BOMB.roundMs);
  assert.deepEqual(G.teamScore, [0, 1], 'time is on the side of the defenders');
  G = match(); r = live(G);
  for (const p of r.c) p.alive = false;
  G.bombTick(r.at + 100);
  assert.deepEqual(G.teamScore, [1, 0]);
  G = match(); r = live(G);
  for (const p of r.t) p.alive = false;
  G.bombTick(r.at + 100);
  assert.deepEqual(G.teamScore, [0, 1]);
});
test('a dead carrier drops the bomb, a teammate picks it up', () => {
  const G = match(), { t, carrier, at } = live(G);
  const other = t.find((p) => p !== carrier);
  carrier.p = [SITE[0][0], SITE[0][1] + 1, SITE[0][2]]; // shot in the middle of a jump
  G.bombTick(at + 50);
  carrier.alive = false;
  G.bombTick(at + 100);
  assert.equal(G.B.carrier, 0);
  assert.ok(Math.abs(G.B.at[1] - SITE[0][1]) < 0.1, 'the bomb lies on the floor');
  other.p = G.B.at.slice();
  G.bombTick(at + 200);
  assert.equal(G.B.carrier, other.id);
});
// one round: the side `team` wins it (спецназ by the clock, террористы by killing them); returns the clock at the next live round
function round(G, at, team) {
  if (team === 1) G.bombTick(at + BOMB.roundMs);
  else { for (const p of G.players.values()) if (p.team === 1) p.alive = false; G.bombTick(at + 100); }
  assert.equal(G.B.phase, 'over');
  const next = at + BOMB.roundMs + BOMB.overMs;
  G.bombTick(next);
  if (G.B.phase === 'freeze') G.bombTick(next + BOMB.freezeMs);
  return next + BOMB.freezeMs;
}
test('a match: twelve rounds, the sides change places, thirteen wins take it', () => {
  const G = match(); let { t, c, at } = live(G);
  for (let n = 1; n <= MATCH.half; n++) at = round(G, at, 1);
  assert.deepEqual(G.teamScore, [MATCH.half, 0], 'the score went with the people');
  assert.ok(c.every((p) => p.team === 0) && t.every((p) => p.team === 1), 'everybody is on the other side now');
  assert.equal(G.sent.filter((m) => m.t === 'team' && m.sw).length, 4);
  assert.equal(G.ended, 0);
  at = round(G, at, 0); // the same people win once more, now as terrorists
  assert.deepEqual(G.teamScore, [MATCH.win, 0]);
  assert.equal(G.ended, 1);
  assert.equal(G.B.phase, 'idle');
});
test('twelve all: three more rounds a side; sixteen wins, fifteen all is a draw', () => {
  for (const last of [0, 1]) {
    const G = match(); let { at } = live(G);
    for (let n = 1; n <= MATCH.half; n++) at = round(G, at, 1); // 12:0, sides change
    for (let n = 1; n <= MATCH.half; n++) at = round(G, at, 1); // 12:12
    assert.deepEqual(G.teamScore, [12, 12]);
    assert.equal(G.ended, 0, 'no winner yet');
    assert.equal(G.B.phase, 'live');
    for (const p of G.players.values()) assert.equal(p.eco.money, ECON.otStart);
    for (let n = 1; n <= 3; n++) at = round(G, at, 1); // 12:15, sides change again
    assert.deepEqual(G.teamScore, [15, 12]);
    for (let n = 1; n <= 2; n++) at = round(G, at, 1);
    assert.deepEqual(G.teamScore, [15, 14]);
    assert.equal(G.ended, 0);
    round(G, at, last);
    assert.deepEqual(G.teamScore, last ? [15, 15] : [16, 14]);
    assert.equal(G.ended, 1);
  }
});

test('smoke hides what is behind it, a flash blinds by distance and by where you look', () => {
  assert.deepEqual(NADE_KINDS, ['he', 'smoke', 'flash']);
  const smokes = [{ p: [0, 0, 0] }];
  assert.ok(smokeBetween(smokes, [-10, 1.5, 0], [10, 1.5, 0]));
  assert.ok(!smokeBetween(smokes, [-10, 1.5, 9], [10, 1.5, 9]));
  assert.ok(!smokeBetween(smokes, [-10, 1.5, 0], [-8, 1.5, 0]), 'both on the same side of it');
  assert.ok(!smokeBetween([], [-10, 1.5, 0], [10, 1.5, 0]));
  assert.ok(flashPower(3, 1) > 0.9);
  assert.ok(flashPower(3, 1) > flashPower(20, 1));
  assert.ok(flashPower(3, 1) > flashPower(3, -1) * 2, 'looking away helps');
  assert.equal(flashPower(NADES.flash.radius + 1, 1), 0);
  assert.ok(PLAYER.height > 1.2 + 0.3, 'the middle of the cloud is at body height');
});

test('a match goes on after the server restarts: round, score, side and money come from the player\'s note', () => {
  const G = match(), { t, c, at } = live(G);
  c.forEach((p) => { p.alive = false; });
  G.bombTick(at + 100);
  assert.deepEqual(G.teamScore, [1, 0]);
  G.bombTick(at + 200 + BOMB.overMs);
  assert.equal(G.B.n, 2);
  const me = t[0], money = me.eco.money, now = at + 200 + BOMB.overMs;
  const notes = G.sent.filter((m) => m.t === 'note');
  const note = notes.filter((m) => JSON.parse(Buffer.from(m.v.split('.')[0], 'base64url')).tm === 0).at(-1).v;
  const again = (token, when = now + 60000, map = 'desert') => {
    const N = match(map), p = N.join(1); // the page asks for the other side: the note knows better
    p.kills = p.deaths = 0;
    N.bombMatchStart(when);
    const ok = N.bombResume(p, token, when);
    return { N, p, ok, when };
  };
  const { N, p, ok, when } = again(note);
  assert.ok(ok);
  assert.equal(p.team, 0);
  N.join(1);
  N.bombTick(when + 100);
  assert.equal(N.B.phase, 'freeze');
  assert.equal(N.B.n, 2, 'the round that was cut short is played again');
  assert.deepEqual(N.teamScore, [1, 0]);
  assert.equal(p.eco.money, money);
  assert.ok(!again(`${note.slice(0, -1)}${note.at(-1) === 'A' ? 'B' : 'A'}`).ok, 'a forged note');
  assert.ok(!again(note, now + 9 * 60000).ok, 'an old note');
  assert.ok(!again(note, now + 60000, 'villa').ok, 'a note of another map');
  assert.ok(!N.bombResume(N.join(1), note.replace(/^./, 'x'), when), 'nonsense');
});
