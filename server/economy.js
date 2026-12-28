// Money: what a player earns in a round and what they buy with it (the rules and prices are in
// public/economy.js). On in the modes listed there; a mode drives it through a few calls:
//   E.free = true/false   no money counts (a warm-up): everybody holds everything, as in the other modes
//   ecoReset(money)       a match, a half or extra time begins: everybody starts over with this much
//   ecoArm(p)             a player comes to life (called by spawn): hands them what they own
//   ecoOpen(until)        the shop is open until this moment
//   ecoRound(winner, why, planted)   a round ended: pays both sides
//   ecoPay(p, n, why)     a bonus for one player
import { ECON, KILL_PAY, SHOP_BY_ID, FREE_GUNS, GUN_BEST, hasEconomy, freshEco, freshGear, priceOf, armorHit, lossPay } from '../public/economy.js';

export function installEconomy(G) {
const { send } = G;
const on = hasEconomy(G.mode);
// loss: rounds lost in a row, by side; startMoney: what a newcomer gets now; openUntil: the shop's clock
const E = G.E = { on, free: true, loss: [ECON.loseFirst, ECON.loseFirst], startMoney: ECON.start, openUntil: 0, frozen: () => false };
Object.assign(G, { ecoReset, ecoArm, ecoOpen, ecoBuy, ecoKill, ecoDied, ecoHurt, ecoRound, ecoPay, ecoTell, ecoSwapSides, ecoFound });

const live = () => on && !E.free;
const ecoOf = (p) => (p.eco ||= freshEco(E.startMoney));
const everyone = () => [...G.players.values(), ...[...(G.away?.values() || [])].map((g) => g.p)];
const shopOpen = (now) => live() && (E.frozen() || now < E.openUntil);

// What the player's own device needs to know (nobody else is told)
function ecoTell(p, extra, now = Date.now()) {
  if (!on || !p.ws) return;
  if (E.free) { send(p.ws, { t: 'eco', free: 1, ...extra }); return; }
  const e = ecoOf(p);
  send(p.ws, { t: 'eco', m: e.money, g: Object.keys(e.guns), ar: e.armor, hl: e.helmet ? 1 : 0, kit: e.kit ? 1 : 0, open: E.frozen() ? -1 : Math.max(0, E.openUntil - now), ...extra });
}
function ecoReset(money) {
  E.startMoney = money;
  E.loss = [ECON.loseFirst, ECON.loseFirst];
  for (const p of everyone()) { p.eco = freshEco(money); p.nades = p.sm = p.fl = 0; }
}
function ecoOpen(until) { E.openUntil = until; }
// The sides change places: every player's money and losses stay with the player
function ecoSwapSides() { E.loss.reverse(); }

const bestOf = (p) => GUN_BEST.find((w) => p.has[w]) || 'knife';
function give(p) {
  const e = ecoOf(p);
  p.has = Object.fromEntries([...FREE_GUNS, ...Object.keys(e.guns)].map((w) => [w, true]));
}
// A player comes to life. Returns false when money does not count now (spawn then arms them as usual).
// spawn tells the player's device afterwards: ecoTell(p, { arm: 1 }).
function ecoArm(p) {
  if (!on) return false;
  if (E.free) return false;
  const e = ecoOf(p);
  if (e.died) { Object.assign(e, freshGear()); p.nades = p.sm = p.fl = 0; } // what was carried is lost with the life
  e.died = false;
  give(p);
  if (p.isBot) botBuy(p);
  p.w = bestOf(p);
  return true;
}

// Takes the money and hands the thing over. Returns the reason when it cannot be bought.
function purchase(p, it) {
  const e = ecoOf(p), r = priceOf(it, e, p.team, p);
  if (r.why) return r.why;
  e.money -= r.cost;
  if (it.kind === 'gun') { e.guns[it.w] = true; p.has[it.w] = true; }
  else if (it.kind === 'armor') { e.armor = ECON.armor; if (it.helmet) e.helmet = true; }
  else if (it.kind === 'nade') p[it.stock] = (p[it.stock] || 0) + 1;
  else if (it.kind === 'kit') e.kit = true;
  return null;
}
// A gun taken from the floor (server/drops.js) is kept like a bought one, for as long as its owner lives
function ecoFound(p, w) { if (live()) ecoOf(p).guns[w] = true; }
function ecoBuy(p, id, now) {
  if (!live() || !p.alive || typeof id !== 'string' || !Object.hasOwn(SHOP_BY_ID, id)) return;
  if (!shopOpen(now)) { ecoTell(p, { no: 'Магазин закрыт: он работает в начале раунда' }, now); return; }
  const why = purchase(p, SHOP_BY_ID[id]);
  ecoTell(p, why ? { no: why } : { ok: id }, now);
}
// Bots shop like a cautious player: a gun with a vest when there is money for both, sometimes a
// cheap shotgun when there is not, otherwise they save. (They do not throw grenades, so they buy none.)
function botBuy(p) {
  const e = ecoOf(p), buy = (id) => !purchase(p, SHOP_BY_ID[id]);
  const armed = () => Object.keys(e.guns).length > 0;
  const rifle = SHOP_BY_ID.rifle.cost[p.team];
  if (!armed()) {
    const r = Math.random();
    if (e.money >= rifle + 1000) {
      if (!(r < 0.14 && e.money >= SHOP_BY_ID.sniper.cost + 1000 && buy('sniper')) && !(r > 0.94 && e.money >= SHOP_BY_ID.rpg.cost + 1000 && buy('rpg'))) buy('rifle');
    } else if (e.money >= SHOP_BY_ID.shotgun.cost + 650 && e.money < rifle && E.loss[p.team] < 2 && r < 0.45) buy('shotgun');
  }
  if (armed()) { if (!buy('vesthelm')) buy('vest'); }
  else if (e.money <= ECON.start && Math.random() < 0.5) buy('vest'); // the first round of a half
  if (armed() && p.team === 1 && e.money >= 1500) buy('kit');
}

function ecoPay(p, n, why) {
  if (!live() || !(n > 0)) return;
  const e = ecoOf(p), before = e.money;
  e.money = Math.min(ECON.max, e.money + n);
  ecoTell(p, { d: e.money - before, why });
}
function ecoKill(attacker, victim, w) {
  if (!live() || attacker === victim) return;
  const team = attacker.team === 1 && victim.team === 0 ? ECON.teamKill : 0;
  ecoPay(attacker, (KILL_PAY[w] ?? 300) + team, 'kill');
  if (team) for (const p of G.players.values()) if (p.team === 1 && p !== attacker) ecoPay(p, team, 'team');
}
function ecoDied(p) { if (on && p.eco) p.eco.died = true; }
// A hit lands on somebody: the vest takes its part. Returns what is left of the damage.
function ecoHurt(victim, dmg, w, zone) {
  if (!live() || !victim.eco) return dmg;
  const r = armorHit(dmg, victim.eco, w, zone);
  if (r.armor !== victim.eco.armor) { victim.eco.armor = r.armor; ecoTell(victim); }
  return r.dmg;
}
// A round ended. winner: the side; why: 'kill' | 'time' | 'boom' | 'defuse'; planted: the bomb was set in it
function ecoRound(winner, why, planted) {
  if (!live()) return;
  const loser = 1 - winner, lost = lossPay(E.loss[loser]);
  for (const p of G.players.values()) {
    if (p.team === winner) ecoPay(p, why === 'boom' || why === 'defuse' ? ECON.winBomb : ECON.win, 'win');
    // terrorists who sat out the clock alive get nothing
    else if (why === 'time' && p.alive) ecoTell(p, { d: 0, why: 'saved' });
    else ecoPay(p, lost + (planted && p.team === 0 ? ECON.plantedLoss : 0), 'loss');
  }
  E.loss[loser] = Math.min(ECON.loseMax, E.loss[loser] + 1);
  E.loss[winner] = Math.max(0, E.loss[winner] - 1);
}
}
