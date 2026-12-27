// Money in the round modes: prices, what a vest does, what rounds and kills pay, the shop's opening
// hours, what is kept from round to round, and how a match is counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, WEAPONS, BOMB } from '../public/map.js';
import { ECON, MATCH, SHOP, SHOP_BY_ID, KILL_PAY, ARMOR_PASS, FREE_GUNS, hasEconomy, freshEco, priceOf, armorHit, lossPay, afterRound, partOf } from '../public/economy.js';
import { installBomb } from '../server/bomb.js';
import { installEconomy } from '../server/economy.js';

test('the shop sells what the game has, at the prices of Counter-Strike 2', () => {
  assert.ok(hasEconomy('bomb') && !hasEconomy('ffa') && !hasEconomy('tdm') && !hasEconomy('gun'));
  assert.equal(ECON.start, 800);
  for (const it of SHOP) {
    if (it.kind === 'gun') assert.ok(WEAPONS[it.w]?.type === 'gun', it.id);
    for (const c of [].concat(it.cost)) assert.ok(c > 0 && c <= ECON.max, it.id);
  }
  for (const w of Object.keys(WEAPONS)) {
    assert.ok(KILL_PAY[w] > 0 && ARMOR_PASS[w] > 0 && ARMOR_PASS[w] <= 1, `${w}: what a kill pays and how it goes through a vest`);
    if (WEAPONS[w].type === 'gun' && !FREE_GUNS.includes(w)) assert.ok(SHOP.some((it) => it.w === w), `${w} can be bought`);
  }
  assert.deepEqual(SHOP_BY_ID.rifle.cost, [2700, 2900]);
  assert.deepEqual(['sniper', 'vest', 'vesthelm', 'he', 'flash', 'smoke', 'kit'].map((id) => SHOP_BY_ID[id].cost), [4750, 650, 1000, 300, 200, 300, 400]);
  assert.ok(SHOP.length <= 10, 'one key for each');
});
test('a thing is sold when there is money and room for it', () => {
  const e = freshEco(), none = { nades: 0, sm: 0, fl: 0 };
  assert.equal(priceOf(SHOP_BY_ID.vest, e, 0, none).cost, 650);
  assert.ok(priceOf(SHOP_BY_ID.rifle, e, 0, none).poor);
  assert.ok(priceOf(SHOP_BY_ID.kit, { ...e, money: 5000 }, 0, none).why, 'terrorists have no use for it');
  assert.equal(priceOf(SHOP_BY_ID.kit, { ...e, money: 5000 }, 1, none).cost, 400);
  assert.ok(priceOf(SHOP_BY_ID.rifle, { ...e, money: 9000, guns: { rifle: true } }, 1, none).why);
  assert.equal(priceOf(SHOP_BY_ID.vesthelm, { ...e, money: 9000, armor: 100 }, 1, none).cost, 350, 'only the helmet is missing');
  assert.equal(priceOf(SHOP_BY_ID.vest, { ...e, money: 9000, armor: 40 }, 1, none).cost, 650, 'a worn vest is replaced');
  assert.ok(priceOf(SHOP_BY_ID.flash, { ...e, money: 9000 }, 1, { nades: 0, sm: 0, fl: 2 }).why);
  assert.ok(priceOf(SHOP_BY_ID.smoke, { ...e, money: 9000 }, 1, { nades: 1, sm: 0, fl: 2 }).cost);
  assert.ok(priceOf(SHOP_BY_ID.he, { ...e, money: 9000 }, 1, { nades: 0, sm: 1, fl: 2 }).cost);
  assert.ok(priceOf(SHOP_BY_ID.he, { ...e, money: 9000 }, 1, { nades: 1, sm: 1, fl: 2 }).why, 'four at most');
});
test('a vest takes a part of a hit and wears out; a helmet covers the head, nothing covers the legs', () => {
  const e = { armor: 100, helmet: false };
  let r = armorHit(100, e, 'rifle', 'chest');
  assert.ok(Math.abs(r.dmg - 77.5) < 1e-9 && r.armor === 88);
  assert.equal(armorHit(100, e, 'rifle', 'head').dmg, 100);
  assert.ok(armorHit(100, { armor: 100, helmet: true }, 'rifle', 'head').dmg < 100);
  assert.equal(armorHit(100, e, 'rifle', 'leg').dmg, 100);
  assert.equal(armorHit(100, { armor: 0 }, 'rifle', 'chest').dmg, 100);
  assert.equal(armorHit(100, e, 'bomb', 'chest').dmg, 100, 'the bomb of the round is not stopped by a vest');
  r = armorHit(100, { armor: 3 }, 'pistol', 'chest');
  assert.ok(r.armor === 0 && r.dmg === 94, 'the last of a vest stops little');
  assert.ok(armorHit(110, e, 'sniper').dmg > 100, 'a sniper rifle still kills through a vest');
});
test('a lost round pays more every time, up to a limit', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(lossPay), [1400, 1900, 2400, 2900, 3400, 3400, 3400]);
});
test('the match is counted as in Counter-Strike 2', () => {
  assert.deepEqual(afterRound(5, [3, 2]), {});
  assert.deepEqual(afterRound(12, [7, 5]), { swap: true, reset: true });
  assert.deepEqual(afterRound(13, [13, 0]), { end: 0 });
  assert.deepEqual(afterRound(20, [7, 13]), { end: 1 });
  assert.deepEqual(afterRound(23, [12, 11]), {});
  assert.deepEqual(afterRound(24, [12, 12]), { ot: true, reset: true });
  assert.deepEqual(afterRound(26, [13, 13]), {});
  assert.deepEqual(afterRound(27, [14, 13]), { swap: true, reset: true });
  assert.deepEqual(afterRound(28, [16, 12]), { end: 0 });
  assert.deepEqual(afterRound(29, [15, 14]), {});
  assert.deepEqual(afterRound(30, [15, 15]), { end: -1 });
  assert.deepEqual(afterRound(30, [14, 16]), { end: 1 });
  assert.deepEqual([1, 12, 13, 24, 25, 30].map((n) => partOf(n)), [1, 1, 2, 2, 3, 3]);
  assert.equal(MATCH.win, 13);
});

// A bomb match with its money; players are plain objects, the clock is a number
function match() {
  const mapId = 'desert';
  const G = { mode: 'bomb', mapId, sent: [], players: new Map(), nades: new Map(), rockets: new Map(), teamScore: [0, 0], SOLIDS: MAPS[mapId].boxes, ended: 0 };
  G.send = (ws, m) => ws.got.push(m);
  G.said = [];
  G.broadcast = (m) => G.said.push(m);
  G.clearSmokes = () => {};
  G.pickSpawn = (p) => MAPS[mapId].teamSpawns[p.team][0];
  G.endRound = () => { G.ended++; };
  G.bombXp = () => {};
  G.bombBlast = () => {};
  installEconomy(G);
  installBomb(G);
  G.spawn = (p) => { if (!G.bombMaySpawn()) { p.alive = false; return; } p.alive = true; p.p = G.pickSpawn(p).slice(); if (!G.ecoArm(p)) { p.has = null; p.nades = 2; } G.ecoTell(p, { arm: 1 }); };
  let id = 1;
  G.join = (team, isBot = false) => { const p = { id: id++, name: `p${id}`, team, isBot, alive: false, p: [0, 0, 0], nades: 0, sm: 0, fl: 0, ws: isBot ? null : { got: [] } }; G.players.set(p.id, p); G.spawn(p); return p; };
  G.kill = (a, v, w = 'rifle') => { v.alive = false; G.ecoDied(v); G.ecoKill(a, v, w); };
  return G;
}
function start(G, now = 1000) {
  const t = [G.join(0), G.join(0)], c = [G.join(1), G.join(1)];
  assert.equal(t[0].has, null, 'before the match everybody holds everything');
  G.bombMatchStart(now);
  return { t, c, at: now + BOMB.freezeMs };
}
const last = (p, key) => p.ws.got.filter((m) => m.t === 'eco' && (!key || m[key] !== undefined)).at(-1);
// the round ends for `team`; the next one is brought to its freeze. Returns the clock at that freeze.
function finish(G, at, team) {
  if (team === 1) G.bombTick(at + BOMB.roundMs);
  else { for (const p of G.players.values()) if (p.team === 1 && p.alive) { p.alive = false; G.ecoDied(p); } G.bombTick(at + 100); }
  const next = at + BOMB.roundMs + BOMB.overMs;
  G.bombTick(next);
  return next;
}

test('everybody starts with 800, a pistol and a knife, no vest', () => {
  const G = match(), { t, c } = start(G);
  for (const p of [...t, ...c]) {
    assert.equal(p.eco.money, 800);
    assert.deepEqual(Object.keys(p.has).sort(), ['knife', 'pistol']);
    assert.equal(p.w, 'pistol');
    assert.deepEqual([p.eco.armor, p.eco.helmet, p.nades, p.sm, p.fl], [0, false, 0, 0, 0]);
    assert.deepEqual(last(p, 'arm').g, []);
  }
});
test('the shop: open at the start of a round, the money goes down, the thing is in the hands', () => {
  const G = match(), { t, c, at } = start(G);
  const a = t[0];
  G.ecoBuy(a, 'rifle', 1500);
  assert.equal(last(a).no, 'не хватает денег');
  G.ecoBuy(a, 'vest', 1500);
  assert.deepEqual([a.eco.money, a.eco.armor, last(a).ok], [150, 100, 'vest']);
  G.ecoBuy(a, 'nothing', 1500); G.ecoBuy(a, 'constructor', 1500); G.ecoBuy(a, null, 1500);
  assert.equal(a.eco.money, 150);
  G.ecoBuy(c[0], 'kit', 1500);
  assert.ok(c[0].eco.kit);
  G.ecoBuy(t[1], 'kit', 1500);
  assert.ok(!t[1].eco.kit);
  G.bombTick(at); // live
  G.ecoBuy(c[0], 'flash', at + ECON.buyMs - 1);
  assert.equal(c[0].fl, 1);
  G.ecoBuy(c[0], 'flash', at + ECON.buyMs + 1);
  assert.equal(c[0].fl, 1, 'closed');
  assert.match(last(c[0]).no, /закрыт/);
  // taking the bomb apart with the kit takes half the time
  G.B.planted = true; G.B.at = c[0].p.slice();
  assert.ok(G.bombAct(c[0], 'defuse', at + 100));
  assert.equal(G.said.filter((m) => m.t === 'bact').at(-1).ms, BOMB.defuseMs / 2);
});
test('kills pay by the weapon; спецназ also share a little for every terrorist', () => {
  const G = match(), { t, c, at } = start(G);
  G.bombTick(at);
  G.kill(t[0], c[0], 'knife');
  assert.equal(t[0].eco.money, 800 + 1500);
  assert.equal(t[1].eco.money, 800);
  G.kill(c[1], t[1], 'sniper');
  assert.equal(c[1].eco.money, 800 + 100 + 50);
  assert.equal(c[0].eco.money, 800 + 50);
  t[0].eco.money = 15900;
  G.kill(t[0], c[1], 'shotgun');
  assert.equal(t[0].eco.money, ECON.max);
});
test('rounds pay the winners and, more and more, the losers; the dead lose what they carried', () => {
  const G = match(); let { t, c, at } = start(G);
  for (const p of [...t, ...c]) p.eco.money = 5000;
  G.ecoBuy(t[0], 'rifle', 1200); G.ecoBuy(t[0], 'vesthelm', 1200); G.ecoBuy(t[0], 'he', 1200);
  G.ecoBuy(c[0], 'rifle', 1200); G.ecoBuy(c[1], 'sniper', 1200);
  assert.equal(c[0].eco.money, 5000 - 2900);
  assert.equal(t[0].eco.money, 5000 - 2700 - 1000 - 300);
  G.bombTick(at);
  c[1].alive = false; G.ecoDied(c[1]);
  let next = finish(G, at, 1); // the clock runs out with both terrorists alive
  assert.equal(c[0].eco.money, 2100 + 3250);
  assert.equal(t[0].eco.money, 1000, 'nothing for sitting out the clock');
  assert.equal(last(t[0], 'why').why, 'saved');
  assert.deepEqual(Object.keys(t[0].has).sort(), ['knife', 'pistol', 'rifle'], 'a survivor keeps the gun');
  assert.deepEqual([t[0].w, t[0].eco.armor, t[0].eco.helmet, t[0].nades], ['rifle', 100, true, 1]);
  assert.deepEqual(Object.keys(c[1].has).sort(), ['knife', 'pistol'], 'the dead start again');
  assert.ok(c[0].has.rifle);
  // now the terrorists die and lose: 2400 (the second loss in a row; the count starts at one)
  at = next + BOMB.freezeMs; G.bombTick(at);
  for (const p of t) { p.alive = false; G.ecoDied(p); }
  G.bombTick(at + 100);
  assert.equal(t[0].eco.money, 1000 + 2400);
  assert.equal(c[1].eco.money, 5000 - 4750 + 3250 + 3250);
  G.bombTick(at + 100 + BOMB.overMs);
  assert.deepEqual(Object.keys(t[0].has).sort(), ['knife', 'pistol']);
  assert.deepEqual([t[0].eco.armor, t[0].nades], [0, 0]);
  // a third loss, with the bomb set and taken apart: 2900 and 600 on top; the winners get 3500
  at += 100 + BOMB.overMs + BOMB.freezeMs; G.bombTick(at);
  const carrier = G.players.get(G.B.carrier), before = carrier.eco.money, cBefore = c[0].eco.money;
  G.ecoPay(carrier, ECON.plant, 'plant'); G.B.wasSet = true;
  G.ecoRound(1, 'defuse', true);
  assert.equal(carrier.eco.money, before + 300 + 2900 + 600);
  assert.equal(c[0].eco.money, cBefore + 3500);
  // and after a win the next loss pays less again
  assert.deepEqual(G.E.loss, [4, 0]);
  G.ecoRound(0, 'kill', false);
  assert.deepEqual(G.E.loss, [3, 1]);
});
test('the second half starts over: 800 each, nothing in the hands', () => {
  const G = match(); let { t, c, at } = start(G);
  G.bombTick(at);
  for (let n = 1; n <= MATCH.half; n++) { const next = finish(G, at, 1); at = next + BOMB.freezeMs; if (n < MATCH.half) G.bombTick(at); }
  assert.equal(G.B.n, MATCH.half + 1);
  for (const p of [...t, ...c]) {
    assert.equal(p.eco.money, 800);
    assert.deepEqual(Object.keys(p.has).sort(), ['knife', 'pistol']);
  }
  assert.deepEqual(G.E.loss, [1, 1]);
  assert.ok(t.every((p) => p.team === 1));
});
test('bots shop too: nothing they cannot pay for, a gun once they are rich', () => {
  const G = match();
  const bots = [G.join(0, true), G.join(0, true), G.join(1, true), G.join(1, true)];
  G.bombMatchStart(0);
  for (const b of bots) { assert.ok(b.eco.money >= 0 && b.eco.money <= 800); assert.ok(b.has[b.w]); }
  for (const b of bots) { b.eco.money = 9000; b.eco.died = true; }
  G.B.phase = 'over'; G.B.next = {}; G.bombTick(1e9);
  for (const b of bots) {
    assert.ok(['rifle', 'sniper', 'rpg'].includes(b.w), `a rich bot took ${b.w}`);
    assert.ok(b.has[b.w] && b.eco.armor === 100 && b.eco.helmet && b.eco.money >= 0);
  }
});
