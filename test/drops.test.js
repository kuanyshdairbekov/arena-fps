// What a killed player leaves on the floor, who may take it, and how many grenades fit in the pockets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, WEAPONS, NADES, NADE_CARRY, DROPS, nadeRoom, nadesHeld } from '../public/map.js';
import { NADES_MAX, SHOP, FREE_GUNS } from '../public/economy.js';
import { installEconomy } from '../server/economy.js';
import { installDrops } from '../server/drops.js';

// A match as far as the floor is concerned; players are plain objects
function match(mode, mapId) {
  const G = { mode, mapId, players: new Map(), SOLIDS: MAPS[mapId].boxes, LOADOUT: MAPS[mapId].loadout || null, said: [] };
  G.send = (ws, m) => ws.got.push(m);
  G.broadcast = (m) => G.said.push(m);
  installEconomy(G);
  installDrops(G);
  let id = 1;
  const at = (MAPS[mapId].teamSpawns?.[0] || MAPS[mapId].spawns)[0];
  G.join = (over = {}) => {
    const p = { id: id++, team: 0, alive: true, p: at.slice(), nades: 0, sm: 0, fl: 0, w: 'pistol', ws: { got: [] }, ...over };
    if (p.isBot) { p.ws = null; p.bot = {}; }
    if (!G.ecoArm(p)) p.has = G.LOADOUT ? Object.fromEntries(G.LOADOUT.map((w) => [w, true])) : null;
    G.players.set(p.id, p);
    return p;
  };
  G.die = (p, now = 1000) => { p.alive = false; G.ecoDied(p); G.dropLoot(p, now); };
  return G;
}
const loot = (p) => p.ws.got.filter((m) => m.t === 'loot').at(-1);

test('four grenades at most, however they come', () => {
  assert.equal(NADE_CARRY.all, 4);
  assert.equal(NADES_MAX, 4);
  assert.ok(WEAPONS.grenade.count + NADES.smoke.count + NADES.flash.count <= NADE_CARRY.all, 'a life does not start with more');
  for (const it of SHOP) if (it.kind === 'nade') assert.ok(it.max <= NADE_CARRY[it.stock], `${it.id}: the shop sells no more than fits`);
  assert.equal(nadeRoom({ nades: 2, sm: 1, fl: 1 }, 'nades'), 0);
  assert.equal(nadeRoom({ nades: 0, sm: 1, fl: 1 }, 'nades'), 2);
  assert.equal(nadeRoom({ nades: 0, sm: 1, fl: 0 }, 'sm'), 0, 'one smoke');
  assert.equal(nadeRoom({ nades: 0, sm: 0, fl: 0 }, 'fl'), 2);
});

test('where guns are bought: the dead leave what they bought, and it is kept by whoever takes it', () => {
  const G = match('bomb', 'desert');
  G.E.free = false;
  const a = G.join(), b = G.join({ team: 1 });
  assert.deepEqual(Object.keys(a.has), FREE_GUNS);
  G.ecoFound(b, 'rifle'); b.has.rifle = true; b.nades = 1; b.fl = 2;
  a.sm = 1; a.fl = 1;
  G.die(b);
  assert.equal(G.drops.size, 1);
  const shown = G.said.find((m) => m.t === 'drop');
  assert.ok(shown.w === 'rifle' && shown.n === 3 && Array.isArray(shown.p));
  assert.deepEqual(G.dropList(), [{ i: shown.i, p: shown.p, w: 'rifle', n: 3 }], 'a newcomer is told the same');
  G.dropTick(1100);
  assert.ok(a.has.rifle && a.eco.guns.rifle, 'the rifle is mine now, for the next round too');
  assert.deepEqual([a.nades, a.sm, a.fl], [1, 1, 2], 'grenades up to four');
  assert.equal(nadesHeld(a), 4);
  assert.deepEqual(loot(a).guns, ['rifle']);
  assert.ok(a.ws.got.some((m) => m.t === 'eco' && m.g.includes('rifle')), 'the device hears that the gun is owned');
  assert.equal(G.drops.size, 1, 'the flash that did not fit stays on the floor');
  assert.ok(G.said.at(-1).w === undefined && G.said.at(-1).n === 1);
  // somebody who has everything walks over it: nothing happens
  const before = a.ws.got.length;
  G.dropTick(1200);
  assert.equal(a.ws.got.length, before);
  // the floor is swept when a round starts
  G.dropClear();
  assert.ok(G.drops.size === 0 && G.said.at(-1).clear === 1);
});

test('a pistol and a knife are never dropped, and an empty-handed death leaves nothing', () => {
  const G = match('bomb', 'desert');
  G.E.free = false;
  const b = G.join();
  G.die(b);
  assert.equal(G.drops.size, 0);
});

test('a warm-up, a weapon race and maps where everybody holds everything: nothing is dropped', () => {
  let G = match('bomb', 'desert'); // money does not count yet
  G.die(G.join({ nades: 2 }));
  assert.equal(G.drops.size, 0);
  G = match('ffa', 'desert');
  G.die(G.join({ nades: 2 }));
  assert.equal(G.drops.size, 0);
  G = match('gun', 'fort');
  G.race = true;
  const p = G.join(); p.has = { rifle: true, knife: true };
  G.die(p);
  assert.equal(G.drops.size, 0);
});

test('maps with guns lying around: found guns are dropped and lie for a while', () => {
  const G = match('ffa', 'fort');
  const a = G.join(), b = G.join(), bot = G.join({ isBot: true });
  b.has.shotgun = true; b.has.rpg = true;
  bot.p = [bot.p[0] + 30, bot.p[1], bot.p[2]];
  a.p = [a.p[0] + 30, a.p[1], a.p[2]];
  G.die(b);
  const d = [...G.drops.values()][0];
  assert.deepEqual(d.guns.sort(), ['rpg', 'shotgun']);
  assert.ok(d.until === 1000 + DROPS.ms);
  // a bot takes the better gun only
  bot.p = d.p.slice();
  G.dropTick(1100);
  assert.ok(bot.w === 'rpg' && bot.has.rpg && !bot.has.shotgun);
  assert.deepEqual(d.guns, ['shotgun']);
  // a dead bot's grenades are not left (bots do not throw them)
  bot.nades = 2;
  G.die(bot, 1200);
  assert.deepEqual([...G.drops.values()].at(-1).nades, { nades: 0, sm: 0, fl: 0 });
  G.dropTick(1000 + DROPS.ms);
  assert.ok(![...G.drops.values()].includes(d), 'gone after its time');
});

test('what falls off the map is gone', () => {
  const G = match('ffa', 'fort');
  const b = G.join();
  b.has.rifle = true;
  b.p = [9999, 5, 9999];
  G.die(b);
  assert.equal(G.drops.size, 0);
});
