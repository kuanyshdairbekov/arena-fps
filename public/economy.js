// Money and the length of a match, for modes that are played in rounds with one life («Бомба» now;
// another round mode joins by adding itself to ECON_MODES). The numbers follow Counter-Strike 2.
// Used by the server (server/economy.js counts the money) and by the page (the shop shows the prices).

import { NADE_CARRY } from './map.js';

// Modes where weapons are bought
export const ECON_MODES = ['bomb'];
export const hasEconomy = (mode) => ECON_MODES.includes(mode);

// A match: `half` rounds, the sides change places, and the first side with `win` rounds takes it.
// At half:half there is one extra time of otHalf rounds a side; `otWin` rounds win it, otherwise a draw.
export const MATCH = { half: 12, win: 13, otHalf: 3, otWin: 16 };

export const ECON = {
  start: 800, max: 16000, otStart: 12500,
  // a round won: by killing the other side or by the clock; by the explosion or by taking the bomb apart
  win: 3250, winBomb: 3500,
  // a round lost: more for every loss in a row (the count goes down by one after a win, and starts at 1)
  lose: 1400, loseStep: 500, loseMax: 4, loseFirst: 1,
  plant: 300, defuse: 300,   // to the one who set the bomb or took it apart
  plantedLoss: 600,          // to every terrorist when the bomb was set but the round was lost
  teamKill: 50,              // to everybody of Спецназ for each terrorist killed
  buyMs: 20000,              // how long after the start of a round the shop stays open
  armor: 100,
};
// What a kill pays, by the weapon
export const KILL_PAY = { rifle: 300, pistol: 300, shotgun: 900, sniper: 100, knife: 1500, grenade: 300, rpg: 100 };
// How much of a hit gets through a vest (the rest is taken by the vest, which wears out)
export const ARMOR_PASS = { rifle: 0.775, pistol: 0.5, shotgun: 0.5, sniper: 0.975, knife: 0.85, grenade: 0.575, rpg: 0.75 };

// The shop, in the order of the keys 1-9, 0. kind: gun (w: the weapon), armor, nade (stock: the
// player's counter, max: how many can be carried), kit. cost: a number, or [Террористы, Спецназ].
// side: sold to one side only.
export const SHOP = [
  { id: 'rifle', kind: 'gun', w: 'rifle', name: 'Автомат', cost: [2700, 2900] },
  { id: 'shotgun', kind: 'gun', w: 'shotgun', name: 'Дробовик', cost: 1050 },
  { id: 'sniper', kind: 'gun', w: 'sniper', name: 'Снайперка', cost: 4750 },
  { id: 'rpg', kind: 'gun', w: 'rpg', name: 'Гранатомёт', cost: 5200 },
  { id: 'vest', kind: 'armor', name: 'Бронежилет', cost: 650 },
  { id: 'vesthelm', kind: 'armor', helmet: true, name: 'Бронежилет и шлем', cost: 1000 },
  { id: 'he', kind: 'nade', stock: 'nades', max: 1, name: 'Осколочная граната', cost: 300 },
  { id: 'flash', kind: 'nade', stock: 'fl', max: 2, name: 'Световая граната', cost: 200 },
  { id: 'smoke', kind: 'nade', stock: 'sm', max: 1, name: 'Дымовая граната', cost: 300 },
  { id: 'kit', kind: 'kit', side: 1, name: 'Набор сапёра', cost: 400 },
];
export const SHOP_BY_ID = Object.fromEntries(SHOP.map((it) => [it.id, it]));
export const NADES_MAX = NADE_CARRY.all; // grenades of all kinds together
export const HELMET_ONLY = 350; // a helmet for a vest that is still whole
// A player starts every round with these, whatever happened before
export const FREE_GUNS = ['pistol', 'knife'];
// The better gun comes into the hands at the start of a round
export const GUN_BEST = ['rifle', 'sniper', 'rpg', 'shotgun', 'pistol', 'knife'];

// What a player has: money and what was bought. guns: { rifle: true, ... }
export const freshGear = () => ({ guns: {}, armor: 0, helmet: false, kit: false });
// died: what was carried is gone at the next start of a round (true from the first, so nothing comes along from a warm-up)
export const freshEco = (money = ECON.start) => ({ money, ...freshGear(), died: true });

// The price of a thing for this player right now, or null when it cannot be bought (why: the reason).
// e: the player's money and gear; team: 0 or 1; nades: { nades, sm, fl } carried now.
export function priceOf(it, e, team, nades) {
  if (!it) return { cost: null, why: 'нет такого товара' };
  if (it.side !== undefined && it.side !== team) return { cost: null, why: 'только для спецназа' };
  let cost = Array.isArray(it.cost) ? it.cost[team] : it.cost;
  if (it.kind === 'gun' && e.guns[it.w]) return { cost: null, why: 'уже есть' };
  if (it.kind === 'kit' && e.kit) return { cost: null, why: 'уже есть' };
  if (it.kind === 'armor') {
    const whole = e.armor >= ECON.armor;
    if (whole && (e.helmet || !it.helmet)) return { cost: null, why: 'уже есть' };
    if (whole && it.helmet) cost = HELMET_ONLY;
  }
  if (it.kind === 'nade') {
    if ((nades[it.stock] || 0) >= it.max) return { cost: null, why: 'больше не унести' };
    if ((nades.nades || 0) + (nades.sm || 0) + (nades.fl || 0) >= NADES_MAX) return { cost: null, why: 'больше не унести' };
  }
  if (cost > e.money) return { cost, why: 'не хватает денег', poor: true };
  return { cost };
}

// A hit on somebody in a vest. Returns what is left of the hit and of the vest.
// zone: head needs a helmet, legs are never covered; no zone (a blast, a knife) counts as the body.
export function armorHit(dmg, e, w, zone) {
  const pass = ARMOR_PASS[w];
  if (!e || !(e.armor > 0) || pass === undefined || zone === 'leg' || (zone === 'head' && !e.helmet)) return { dmg, armor: e?.armor || 0 };
  let through = dmg * pass, worn = (dmg - through) * 0.5;
  if (worn > e.armor) { worn = e.armor; through = dmg - worn * 2; } // the vest gave out half way
  return { dmg: through, armor: Math.max(0, e.armor - Math.ceil(worn)) };
}

// Money for a lost round, by how many were lost in a row before it
export const lossPay = (count) => ECON.lose + ECON.loseStep * Math.min(ECON.loseMax, Math.max(0, count));

// What happens after round number n (counted from 1) with the score sc = [a, b].
// Returns { end: the winning side, or -1 for a draw } or { swap, reset } (the sides change places;
// money and gear start over) or { ot: true, reset } (extra time begins) or {}.
export function afterRound(n, sc, M = MATCH) {
  const top = Math.max(sc[0], sc[1]), lead = sc[0] > sc[1] ? 0 : 1, regular = M.half * 2;
  if (n <= regular) {
    if (top >= M.win) return { end: lead };
    if (n === M.half) return { swap: true, reset: true };
    if (n === regular) return { ot: true, reset: true }; // half:half
    return {};
  }
  if (top >= M.otWin) return { end: lead };
  if (n >= regular + M.otHalf * 2) return { end: -1 };
  if (n === regular + M.otHalf) return { swap: true, reset: true };
  return {};
}
// Which part of the match round n belongs to, for the screen: 1, 2 (halves) or 3 (extra time)
export const partOf = (n, M = MATCH) => (n <= M.half ? 1 : n <= M.half * 2 ? 2 : 3);
