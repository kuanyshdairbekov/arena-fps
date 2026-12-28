// What a killed player leaves behind: the guns they found or bought and the grenades they had left
// lie where they fell, and whoever walks over them takes what they are missing. Only where a player
// does not hold everything from the start: where weapons are bought (server/economy.js) and on maps
// where they are found (MAP.loadout). Not in a weapon race (guns are earned) and not in training.
import { WEAPONS, DROPS, nadeRoom } from '../public/map.js';
import { hitWorld } from '../public/physics.js';
import { FREE_GUNS } from '../public/economy.js';
import { GUN_RANK, r2 } from './common.js';

const STOCKS = ['nades', 'sm', 'fl'];
const rank = (w) => GUN_RANK[w] ?? 0;

export function installDrops(G) {
const { players, send, broadcast } = G;
const drops = new Map(); // id -> { id, p, guns: [weapon], nades: { nades, sm, fl }, until }
let next = 1;
Object.assign(G, { drops, dropLoot, dropTick, dropClear, dropList });

const bought = () => G.E.on && !G.E.free;
const count = (d) => STOCKS.reduce((n, s) => n + d.nades[s], 0);
// What everybody is told about a heap: where it is, the gun that is seen lying there, and grenades
const view = (d) => ({ i: d.id, p: d.p, w: d.guns.slice().sort((a, b) => rank(b) - rank(a))[0], n: count(d) || undefined });
function dropList() { return [...drops.values()].map(view); }
function dropClear() {
  if (!drops.size) return;
  drops.clear();
  broadcast({ t: 'drop', clear: 1 });
}

function dropLoot(victim, now) {
  if (!victim.has || G.race || G.practice || victim.dummy) return;
  const mine = bought() ? FREE_GUNS : G.LOADOUT || []; // what everybody has anyway
  const guns = Object.keys(victim.has).filter((w) => victim.has[w] && WEAPONS[w]?.type === 'gun' && !mine.includes(w));
  // bots do not throw grenades; theirs would only be an endless supply
  const nades = Object.fromEntries(STOCKS.map((s) => [s, victim.isBot ? 0 : Math.max(0, victim[s] | 0)]));
  if (!guns.length && !STOCKS.some((s) => nades[s])) return;
  // it falls to the floor under them; what goes off the map is gone
  let [x, y, z] = victim.p;
  for (let i = 0; i < 400 && !hitWorld(G.SOLIDS, x, y - 0.05, z, 0.05); i++) y -= 0.05;
  if (y < victim.p[1] - 19) return;
  for (const s of STOCKS) victim[s] = 0;
  const d = { id: next++, p: [r2(x), r2(y), r2(z)], guns, nades, until: bought() ? Infinity : now + DROPS.ms };
  drops.set(d.id, d);
  broadcast({ t: 'drop', ...view(d) });
}

// Hands over what the player is missing. Returns what was taken, or null.
function take(p, d) {
  const got = { guns: [], n: 0 };
  if (p.isBot) { // a bot carries one gun: it swaps for a better one, and leaves the grenades
    const w = d.guns.filter((g) => rank(g) > rank(p.w)).sort((a, b) => rank(b) - rank(a))[0];
    if (!w || !p.has) return null;
    p.has[w] = true; p.w = w;
    Object.assign(p.bot, { ammo: WEAPONS[w].mag, reloadUntil: 0 });
    got.guns.push(w);
  } else {
    if (!p.has) return null; // holds everything already (came to life in a warm-up)
    for (const w of d.guns) if (!p.has[w]) { p.has[w] = true; got.guns.push(w); }
    for (const s of STOCKS) {
      const n = Math.min(d.nades[s], nadeRoom(p, s));
      if (n > 0) { p[s] = (p[s] || 0) + n; d.nades[s] -= n; got.n += n; got[s] = n; }
    }
  }
  if (!got.guns.length && !got.n) return null;
  d.guns = d.guns.filter((w) => !got.guns.includes(w));
  for (const w of got.guns) G.ecoFound(p, w);
  return got;
}

function dropTick(now) {
  for (const d of drops.values()) {
    if (now >= d.until) { drops.delete(d.id); broadcast({ t: 'drop', i: d.id, x: 1 }); continue; }
    for (const p of players.values()) {
      if (!p.alive || p.dummy) continue;
      if (Math.hypot(p.p[0] - d.p[0], p.p[2] - d.p[2]) > DROPS.reach || Math.abs(p.p[1] - d.p[1]) > 1.2) continue;
      const got = take(p, d);
      if (!got) continue;
      if (p.ws) {
        if (got.guns.length) G.ecoTell(p); // the device then knows the gun is owned
        send(p.ws, { t: 'loot', guns: got.guns, he: got.nades, sm: got.sm, fl: got.fl });
      }
      if (d.guns.length || count(d)) broadcast({ t: 'drop', ...view(d), by: p.id });
      else { drops.delete(d.id); broadcast({ t: 'drop', i: d.id, x: 1, by: p.id }); }
    }
  }
}
}
