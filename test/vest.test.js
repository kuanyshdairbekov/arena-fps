// The vest with a helmet that lies on the Fort: what it takes off a hit, the helmet that works once,
// and the Fort itself, where everything is found and nothing is bought.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, WEAPONS, VEST, helmetHit, modesOf, BOMB_SITES } from '../public/map.js';
import { hasEconomy } from '../public/economy.js';
import { bulletDamage } from '../public/ballistics.js';
import { installWorld } from '../server/world.js';

// The part of a match that the vest needs: one player and what their device was told
function world(mode = 'ffa') {
  const sent = [];
  const G = {
    MAP: MAPS.fort, players: new Map(), doorOpen: [], doorBoxes: [], LIFTS: [], liftBoxes: [], liftAt: [], trainBoxes: [], doorCenter: [],
    pickups: MAPS.fort.pickups.map((d, i) => ({ i, type: d.type, w: d.w, p: d.p, active: true, at: 0 })),
    send: (ws, m) => { if (ws) sent.push(m); }, broadcast: (m) => sent.push(m),
    E: { on: hasEconomy(mode), free: false }, race: false,
  };
  installWorld(G);
  const p = { id: 1, name: 'a', ws: {}, alive: true, hp: 100, ar: 0, hl: false, fx: {}, has: { pistol: true }, nades: 0, p: [0, 50, 0] };
  G.players.set(1, p);
  return { G, p, sent };
}

test('the Fort: free-for-all and teams only, no shop, no bomb points', () => {
  assert.deepEqual(modesOf('fort'), ['ffa', 'tdm']);
  assert.ok(modesOf('fort').every((m) => !hasEconomy(m)));
  assert.equal(BOMB_SITES.fort, undefined);
  assert.equal(MAPS.fort.pickups.filter((k) => k.type === 'armor').length, 2);
});

test('a vest is taken by walking over it, and again once it is worn or the helmet is gone', () => {
  const { G, p, sent } = world();
  const pk = G.pickups.find((k) => k.type === 'armor');
  p.p = pk.p.slice();
  G.pickupTick(1000);
  assert.deepEqual([p.ar, p.hl, pk.active], [VEST.max, true, false]);
  assert.ok(sent.some((m) => m.t === 'pickup' && m.kind === 'armor' && m.ar === VEST.max));
  G.pickupTick(1000 + VEST.back);
  assert.ok(pk.active, 'it comes back');
  G.pickupTick(1001 + VEST.back);
  assert.ok(pk.active, 'a whole vest with a helmet is left lying');
  p.hl = false;
  G.pickupTick(1002 + VEST.back);
  assert.deepEqual([p.hl, pk.active], [true, false], 'a new helmet');
  pk.active = true; p.ar = 40;
  G.pickupTick(1003 + VEST.back);
  assert.equal(p.ar, VEST.max, 'a worn vest is made whole');
});

test('the vest takes its part of a hit on the body and wears out; legs are not covered', () => {
  const { G, p } = world();
  p.ar = VEST.max; p.hl = true;
  const chest = bulletDamage(WEAPONS.rifle, 'chest', 5);
  const r = G.vestHurt(p, chest, 'rifle', 'chest');
  assert.ok(r.dmg < chest && r.dmg > chest * 0.5 && !r.helm);
  assert.ok(p.ar < VEST.max && p.hl);
  const left = p.ar;
  assert.equal(G.vestHurt(p, 20, 'rifle', 'leg').dmg, 20);
  assert.equal(p.ar, left);
  assert.equal(G.vestHurt(p, 500, 'train', 'chest').dmg, 500, 'a train goes through');
  p.ar = 0; p.hl = false;
  assert.equal(G.vestHurt(p, 30, 'rifle', 'chest').dmg, 30, 'nothing on');
});

test('the helmet saves from one bullet in the head, whatever the gun, and is gone', () => {
  for (const w of ['rifle', 'pistol', 'sniper', 'shotgun']) {
    const { G, p, sent } = world();
    p.ar = VEST.max; p.hl = true;
    const head = bulletDamage(WEAPONS[w], 'head', 5);
    const r = G.vestHurt(p, head, w, 'head');
    assert.ok(r.helm && !p.hl, `${w}: the helmet is knocked off`);
    assert.ok(r.dmg < head && r.dmg <= p.hp - 1, `${w}: ${r.dmg} of ${head} gets through`);
    assert.deepEqual(sent.at(-1), { t: 'arm', ar: p.ar, hl: 0 });
    // the second one lands in full
    assert.deepEqual(G.vestHurt(p, head, w, 'head'), { dmg: head });
  }
  // even somebody who is almost dead lives through it
  const { G, p } = world();
  p.hp = 3; p.hl = true;
  assert.ok(G.vestHurt(p, 78, 'rifle', 'head').dmg <= 2);
  assert.equal(helmetHit(78, 3, 100), 26);
});

test('where vests are bought the one on the floor is not taken', () => {
  const { G, p } = world('bomb');
  const pk = G.pickups.find((k) => k.type === 'armor');
  p.p = pk.p.slice();
  G.pickupTick(1000);
  assert.deepEqual([p.ar, pk.active], [0, true]);
});
