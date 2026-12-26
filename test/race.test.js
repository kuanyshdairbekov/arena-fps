// «Гонка вооружений»: the ladder of weapons, what a kill, a knife and a suicide do to a player's step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, GUN_RACE, raceNeed, MODES, MODE_NAME } from '../public/map.js';
import { installRace } from '../server/race.js';

const LADDER = GUN_RACE.ladder, LAST = LADDER.length - 1;
function match(mode = 'gun') {
  const G = { mode, sent: [], said: [], ended: null };
  G.send = (ws, m) => { if (ws) G.sent.push([ws, m]); };
  G.broadcast = (m) => G.said.push(m);
  G.endRound = (now, won) => { G.ended = won; };
  installRace(G);
  let id = 1;
  G.join = (name) => { const p = { id: id++, name, ws: name, alive: true, isBot: false }; G.raceReset(p); G.raceArm(p); return p; };
  return G;
}
const kill = (G, a, v, w = a.w) => { v.alive = false; const won = G.raceKill(a, v, w, 0); v.alive = true; G.raceArm(v); return won; };

test('the ladder is made of real weapons and ends with the knife', () => {
  assert.ok(LADDER.length >= 4);
  for (const w of LADDER) assert.ok(WEAPONS[w], w);
  assert.equal(new Set(LADDER).size, LADDER.length, 'no weapon twice');
  assert.equal(LADDER[LAST], 'knife');
  assert.ok(LADDER.slice(0, LAST).every((w) => WEAPONS[w].type === 'gun'));
  assert.equal(raceNeed(LAST), 1);
  assert.ok(MODES.includes('gun') && MODE_NAME.gun);
  assert.equal(match('ffa').race, false);
  assert.equal(match('tdm').race, false);
});

test('kills move a player up the ladder, the knife kill at the end wins', () => {
  const G = match(), a = G.join('a'), b = G.join('b');
  assert.equal(a.w, LADDER[0]);
  assert.deepEqual(a.has, { [LADDER[0]]: true, knife: true });
  assert.equal(a.nades, 0);
  for (let lv = 0; lv < LAST; lv++) {
    for (let n = 0; n < raceNeed(lv); n++) {
      assert.equal(a.lv, lv);
      assert.equal(a.w, LADDER[lv]);
      assert.equal(kill(G, a, b), false);
    }
  }
  assert.equal(a.lv, LAST);
  assert.equal(a.w, 'knife');
  assert.deepEqual(a.has, { knife: true });
  assert.ok(G.said.some((m) => m.t === 'race' && m.knife === a.id), 'everybody is told who reached the knife');
  assert.equal(G.ended, null);
  assert.equal(kill(G, a, b, 'rpg'), false, 'a rocket fired earlier does not win the round');
  assert.equal(G.ended, null);
  assert.equal(kill(G, a, b, 'knife'), true);
  assert.equal(G.ended, a.id);
  assert.equal(b.lv, 0);
  const told = G.sent.filter(([ws, m]) => ws === 'a' && m.t === 'race').map(([, m]) => m.lv);
  assert.equal(Math.max(...told), LAST, 'the player is told every new step');
});

test('a knife takes a step from the victim, a suicide from oneself', () => {
  const G = match(), a = G.join('a'), b = G.join('b');
  for (let n = 0; n < raceNeed(0) + 1; n++) kill(G, b, a);
  assert.equal(b.lv, 1); assert.equal(b.lk, 1);
  kill(G, a, b, 'knife');
  assert.equal(b.lv, 0); assert.equal(b.lk, 0);
  assert.equal(b.w, LADDER[0]);
  assert.equal(a.lk, 1, 'and counts as a kill for the one with the knife');
  kill(G, a, b, 'knife'); // nothing left to take: still a kill
  assert.equal(b.lv, 0);
  assert.equal(a.lv, 1);
  kill(G, a, a, 'grenade');
  assert.equal(a.lv, 0); assert.equal(a.lk, 0);
  kill(G, a, a, 'train');
  assert.equal(a.lv, 0, 'never below the first step');
});

test('a kill that lands after the killer died arms them when they come back', () => {
  const G = match(), a = G.join('a'), b = G.join('b');
  kill(G, a, b);
  a.alive = false; a.w = 'x';
  kill(G, a, b);
  assert.equal(a.lv, 1);
  assert.equal(a.w, 'x', 'a dead player is not handed a weapon');
  a.alive = true; G.raceArm(a);
  assert.equal(a.w, LADDER[1]);
});

test('ranking: the higher step first, then kills on it', () => {
  const G = match();
  const rows = [{ lv: 1, lk: 0 }, { lv: 3, lk: 0 }, { lv: 3, lk: 1 }, { lv: 0, lk: 1 }];
  assert.deepEqual(rows.sort(G.raceRank).map((r) => [r.lv, r.lk]), [[3, 1], [3, 0], [1, 0], [0, 1]]);
});
