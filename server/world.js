// Things on the map that change during a match: doors, pickups and lifts.
import { PLAYER, WEAPONS, leafBox, POWERUPS, BOOST, VEST, helmetHit, liftTop, liftTrip } from '../public/map.js';
import { armorHit } from '../public/economy.js';
import { CROUCH } from '../public/physics.js';
import { PICKUP_RESPAWN_MS } from './common.js';
import { trainHits, trainBox } from '../public/train.js';

export function installWorld(G) {
const { MAP, players, doorOpen, doorBoxes, LIFTS, liftBoxes, liftAt, trainBoxes, doorCenter, pickups, send, broadcast } = G;
Object.assign(G, { toggleDoor, handleDoor, pickupTick, liftTick, trainTick, vestHurt, vestTell });

// ---------- doors ----------
function doorBlocked(i, open) {
  const R = PLAYER.radius + 0.3; // margin: positions from phones arrive late
  for (const l of MAP.doors[i].leaves) {
    const b = leafBox(l, open);
    for (const p of players.values()) {
      if (!p.alive || p.isBot) continue; // a door simply pushes bots aside
      const h = p.c ? CROUCH.height : PLAYER.height;
      if (p.p[0] + R > b.minX && p.p[0] - R < b.maxX && p.p[2] + R > b.minZ && p.p[2] - R < b.maxZ
        && p.p[1] + h > b.minY && p.p[1] < b.maxY) return true;
    }
  }
  return false;
}
function toggleDoor(i, by) {
  const open = !doorOpen[i];
  if (doorBlocked(i, open)) { if (by?.ws) send(by.ws, { t: 'chat', text: 'Дверь упирается в игрока' }); return; }
  doorOpen[i] = open;
  MAP.doors[i].leaves.forEach((l, j) => Object.assign(doorBoxes[i][j], leafBox(l, open)));
  broadcast({ t: 'door', i, o: open ? 1 : 0, by: by?.id });
}
function handleDoor(p, msg, now) {
  const i = msg.i;
  if (!p.alive || !Number.isInteger(i) || !MAP.doors[i]) return;
  if (now - (p.lastDoor || 0) < 300) return;
  const [x, z] = doorCenter[i];
  if (Math.hypot(p.p[0] - x, p.p[2] - z) > 3 || p.p[1] > 2) return;
  p.lastDoor = now;
  toggleDoor(i, p);
}

// ---------- pickups ----------
const bought = () => G.E.on && !G.E.free; // weapons are bought in this match (server/economy.js)
const GUN_RANK = { pistol: 0, sniper: 1, shotgun: 2, rifle: 3, rpg: 4 };
// Gives the thing to the player if they have a use for it. Returns how long it is gone for (0: not taken).
function takePickup(p, pk, now) {
  switch (pk.type) {
    case 'ammo':
      if (G.race || bought()) return p.isBot || !p.na ? 0 : PICKUP_RESPAWN_MS; // bullets only: there are no grenades in a weapon race, and where they are bought
      if (p.isBot || (!p.na && p.nades >= WEAPONS.grenade.max)) return 0;
      p.nades = Math.min(WEAPONS.grenade.max, p.nades + 1);
      return PICKUP_RESPAWN_MS;
    case 'med':
      if (p.isBot || p.hp >= PLAYER.maxHp) return 0;
      p.hp = Math.min(PLAYER.maxHp, p.hp + 50);
      return PICKUP_RESPAWN_MS;
    case 'gun':
      if (!p.has || !WEAPONS[pk.w] || G.race || bought()) return 0; // in a weapon race guns are earned, not found; with money they are bought
      if (p.isBot) { // a bot carries one gun: it swaps for a better one
        if (GUN_RANK[pk.w] <= (GUN_RANK[p.w] ?? 0)) return 0;
        p.w = pk.w;
        Object.assign(p.bot, { ammo: WEAPONS[pk.w].mag, reloadUntil: 0 });
      } else if (p.has[pk.w] && !p.na) return 0;
      p.has[pk.w] = true;
      return BOOST.gunBack;
    case 'mega':
      if (p.hp >= BOOST.megaMax) return 0;
      p.hp = Math.min(BOOST.megaMax, p.hp + BOOST.megaHp);
      return BOOST.megaBack;
    case 'armor':
      if (bought() || (p.ar >= VEST.max && p.hl)) return 0; // where vests are bought they are not found
      p.ar = VEST.max; p.hl = true;
      return VEST.back;
    default:
      if (!POWERUPS[pk.type]) return 0;
      p.fx[pk.type] = now + POWERUPS[pk.type].ms;
      return POWERUPS[pk.type].back;
  }
}
// ---------- a vest found on the map (VEST in map.js) ----------
// p.ar: what is left of the vest, p.hl: the helmet is still on. Only the player's own device is told.
function vestTell(p) { if (p.ws && p.ar !== undefined) send(p.ws, { t: 'arm', ar: p.ar || 0, hl: p.hl ? 1 : 0 }); }
// A hit lands on somebody: the helmet stops one bullet in the head, the vest takes its part of the rest.
// Returns { dmg: what is left of the hit, helm: the helmet has just been knocked off }.
function vestHurt(victim, dmg, w, zone) {
  if (!(victim.ar > 0) && !victim.hl) return { dmg };
  let helm = false;
  if (zone === 'head') {
    if (!victim.hl) return { dmg };
    victim.hl = false; helm = true;
    dmg = helmetHit(dmg, WEAPONS[w]?.headMul, victim.hp);
    zone = 'chest';
  }
  const r = armorHit(dmg, { armor: victim.ar, helmet: false }, w, zone);
  victim.ar = r.armor;
  if (helm) r.dmg = Math.min(r.dmg, victim.hp - 1);
  vestTell(victim);
  return { dmg: r.dmg, helm };
}
function pickupTick(now) {
  for (const pk of pickups) {
    if (!pk.active) {
      if (now >= pk.at) { pk.active = true; broadcast({ t: 'pk', i: pk.i, a: 1 }); }
      continue;
    }
    for (const p of players.values()) {
      if (!p.alive) continue;
      if (Math.hypot(p.p[0] - pk.p[0], p.p[2] - pk.p[2]) > 1.3 || Math.abs(p.p[1] - pk.p[1]) > 1.2) continue;
      const back = takePickup(p, pk, now);
      if (!back) continue;
      pk.active = false;
      pk.at = now + back;
      send(p.ws, { t: 'pickup', kind: pk.type, w: pk.w, hp: p.hp, g: p.nades, ar: p.ar || undefined });
      broadcast({ t: 'pk', i: pk.i, a: 0, by: p.id });
      const big = POWERUPS[pk.type]?.name || (pk.type === 'mega' ? 'Мегаздоровье' : pk.w === 'rpg' ? 'Гранатомёт' : null);
      if (big) broadcast({ t: 'chat', text: `${p.name} взял «${big}»` });
      break;
    }
  }
}

// ---------- lifts ----------
function liftTick(now) {
  LIFTS.forEach((l, i) => {
    if (liftAt[i] && now - liftAt[i] > liftTrip(l)) liftAt[i] = 0;
    liftBoxes[i].maxY = liftTop(l, liftAt[i] ? now - liftAt[i] : -1);
    if (liftAt[i]) return;
    for (const p of players.values()) {
      if (!p.alive || Math.abs(p.p[0] - l.x) > l.half - 0.1 || Math.abs(p.p[2] - l.z) > l.half - 0.1 || Math.abs(p.p[1] - l.y0) > 0.35) continue;
      liftAt[i] = now;
      broadcast({ t: 'lift', i, ts: now });
      break;
    }
  });
}
// ---------- trains ----------
// A train kills whoever it reaches; it counts as the player's own mistake (see MAP.trains and train.js)
const TRAINS = MAP.trains || [];
function trainTick(now) {
  TRAINS.forEach((tr, i) => {
    Object.assign(trainBoxes[i], trainBox(tr, now) || { minY: -999, maxY: -998 }); // bullets and grenades stop on it
    for (const p of players.values()) {
      if (p.alive && trainHits(tr, now, p.p, p.c ? CROUCH.height : PLAYER.height)) G.runOver(p, tr);
    }
  });
}
// The lift a player is standing on (or riding), or -1
const liftUnder = (p) => LIFTS.findIndex((l) => Math.abs(p[0] - l.x) < l.half && Math.abs(p[2] - l.z) < l.half && p[1] > l.y0 - 0.3 && p[1] < l.y1 + 0.1);
Object.assign(G, { GUN_RANK, liftUnder });
}
