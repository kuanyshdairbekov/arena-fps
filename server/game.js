// One match: its map, players, rounds and the loop that sends everybody the state of the game.
// Every map runs four matches side by side: 'ffa' (everyone against everyone), 'tdm'
// (team against team), 'gun' (гонка вооружений, see race.js) and 'bomb' (бомба, see bomb.js). Each has its own players, doors and pickups.
// The other parts of a match live in their own files and are joined here through one shared object, G.
import { MAPS, PLAYER, WEAPONS, NET, NADES, teamsIn, leafBox, fxBits, liftBox } from '../public/map.js';
import { stepNade, hitWorld } from '../public/physics.js';
import { createMoveCheck } from '../guard.js';
import { ROUND_MS, BREAK_MS, r2, logError } from './common.js';
import { packWeaponSkins } from '../public/weapon-skins.js';
import { installCombat } from './combat.js';
import { installWorld } from './world.js';
import { installBots } from './bots.js';
import { installPlayers } from './players.js';
import { installRace } from './race.js';
import { installProgress } from './progress.js';
import { installBomb } from './bomb.js';
import { installPractice } from './practice.js';
import { installEconomy } from './economy.js';
import { installDrops } from './drops.js';

export function createGame(mode, mapId, room = null) {
// Everything the parts of a match share: the map, the players, and each other's functions
const G = { mode, mapId, room, practice: mode === 'practice' }; // practice: the training mode (server/practice.js)
Object.assign(G, { send, broadcast, pickSpawn, startRound, endRound, spawn });
installRace(G);
const { race, raceArm, raceReset, raceRank } = G;
const MAP = MAPS[mapId];
// The bots' navigation graph is shared by the map's matches and read when the first bot appears
G.nav = null; G.ROAM = null;
const TEAM_NAMES = MAP.teamNames;
const teams = teamsIn(mode);
const players = new Map(); // id -> player (humans and bots)
// People whose connection dropped: for a minute their place, side and score wait for them
const away = new Map();    // the player's own key -> { p: player, timer }
const AWAY_MS = 60000;
const nades = new Map();   // id -> grenade
const smokes = [];         // clouds standing now: { id, p, until }
const rockets = new Map(); // id -> rocket fired by the launcher
G.nextNade = 1; G.nextRocket = 1;
const teamScore = [0, 0];

const doorOpen = MAP.doors.map(() => false);
const doorBoxes = MAP.doors.map((d) => d.leaves.map((l) => ({ ...leafBox(l, false), door: true })));
// Jump pads and lifts (the Fort has them); a lift is a solid that changes height
const PADS = MAP.pads || [], LIFTS = MAP.lifts || [];
const liftBoxes = LIFTS.map(liftBox), liftAt = LIFTS.map(() => 0); // when each lift's trip started (0: at rest)
// a train is a solid that moves (server/world.js keeps it where the timetable says); parked far below while it is away
const trainBoxes = (MAP.trains || []).map(() => ({ minX: 0, maxX: 0, minY: -999, maxY: -998, minZ: 0, maxZ: 0, train: true }));
const SOLIDS = MAP.boxes.concat(doorBoxes.flat(), liftBoxes, trainBoxes);
// What a player's device reports about its own movement is checked against what the game allows (guard.js)
const moves = createMoveCheck(MAP, MAP.boxes.concat(doorBoxes.flat()), LIFTS);
const TRUST_MOVES = process.env.TRUST_MOVES === '1'; // for test scripts that put a player where they need them
// Maps with guns lying around: what a player holds after a respawn (null: everything)
const LOADOUT = MAP.loadout || null;
const doorCenter = MAP.doors.map((d) => {
  let x = 0, z = 0;
  for (const l of d.leaves) { x += l.h[0] + l.dir[0] * l.w / 2; z += l.h[1] + l.dir[1] * l.w / 2; }
  return [x / d.leaves.length, z / d.leaves.length];
});

const pickups = MAP.pickups.map((d, i) => ({ i, type: d.type, w: d.w, p: d.p, active: true, at: 0 }));
// in training the only enemies are the targets, and only for people
const enemies = (a, b) => a !== b && (G.practice ? !!a.dummy !== !!b.dummy : !teams || a.team !== b.team);

function send(ws, msg) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
}
function broadcast(msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const p of players.values()) {
    if (p.id !== exceptId && p.ws?.readyState === 1) p.ws.send(data);
  }
}
const humans = () => [...players.values()].filter((p) => !p.isBot);
const bots = () => [...players.values()].filter((p) => p.isBot);

function pickSpawn(me) {
  if (me.post) return me.post; // a target of the firing range has its own place
  // Choose the spawn point farthest from all living enemies
  const list = teams ? MAP.teamSpawns[G.B.swap ? 1 - me.team : me.team] : MAP.spawns;
  let best = list[0], bestScore = -Infinity;
  for (const s of list) {
    if (hitWorld(SOLIDS, s[0], s[1], s[2])) continue; // e.g. a door swung over it
    let minD = Infinity, taken = 0;
    for (const p of players.values()) {
      if (p !== me && p.alive && Math.hypot(p.p[0] - s[0], p.p[2] - s[2]) < 1 && Math.abs(p.p[1] - s[1]) < 2) taken = 1000; // a whole side appears at once
      if (!enemies(p, me) || !p.alive) continue;
      minD = Math.min(minD, Math.hypot(p.p[0] - s[0], p.p[1] - s[1], p.p[2] - s[2]));
    }
    const score = (minD === Infinity ? 1000 : minD) + Math.random() * 6 - taken;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return best;
}

// ---------- rounds ----------
G.roundEnd = 0;     // when the current round ends (0: no round, nobody is playing)
G.breakUntil = 0;   // during the results break: when the next round starts
G.lastResult = null;
function startRound(now) {
  G.roundEnd = now + (G.B.on || G.practice ? 1e11 : ROUND_MS); // a bomb match ends by rounds won, not by the clock; training does not end
  G.practiceSetup();
  G.breakUntil = 0;
  G.lastResult = null;
  teamScore[0] = teamScore[1] = 0;
  nades.clear(); rockets.clear(); clearSmokes(); G.dropClear();
  for (const pk of pickups) pk.active = true;
  for (let i = 0; i < doorOpen.length; i++) if (doorOpen[i]) toggleDoor(i, null);
  liftAt.fill(0);
  broadcast({ t: 'round', ms: ROUND_MS, pk: pickups.map(() => 1) });
  for (const p of players.values()) { p.kills = 0; p.deaths = 0; raceReset(p); if (!G.B.on) spawn(p); }
  if (G.B.on) G.bombMatchStart(now); // sets up its first round itself
  for (const g of away.values()) { g.p.kills = g.p.deaths = 0; raceReset(g.p); }
  G.onRoundStart(now);
}
// won: in a weapon race, the player whose knife kill ended the round before its time
function endRound(now, won) {
  if (G.breakUntil) return;
  G.breakUntil = now + BREAK_MS;
  const rows = [...players.values()]
    .map((p) => ({ id: p.id, n: p.name, k: p.kills, d: p.deaths, b: p.isBot ? 1 : 0, tm: teams ? p.team : undefined, s: charOf(p).f ? 'f' : undefined, lv: race ? p.lv : undefined, lk: race ? p.lk : undefined }))
    .sort((a, b) => (race ? raceRank(a, b) : 0) || b.k - a.k || a.d - b.d);
  let winner;
  if (teams) winner = teamScore[0] === teamScore[1] ? -1 : teamScore[0] > teamScore[1] ? 0 : 1;
  else if (won) { winner = won; rows.sort((a, b) => (b.id === won) - (a.id === won)); }
  else if (race) winner = rows.length && !(rows[1] && !raceRank(rows[0], rows[1])) ? rows[0].id : -1; // time ran out: whoever got furthest
  else winner = rows.length && !(rows[1] && rows[1].k === rows[0].k && rows[1].d === rows[0].d) ? rows[0].id : -1;
  G.lastResult = { t: 'end', mode, rows, winner, sc: teams ? teamScore.slice() : undefined, ms: BREAK_MS };
  for (const p of players.values()) p.alive = false;
  nades.clear(); rockets.clear();
  broadcast(G.lastResult);
  G.onRoundEnd(now, winner, rows); // experience for the round (server/progress.js)
}
function roundTick(now) {
  if (!humans().length) return;
  if (!G.roundEnd) startRound(now);
  else if (G.breakUntil && now >= G.breakUntil) startRound(now);
  else if (!G.breakUntil && now >= G.roundEnd) endRound(now);
}

function spawn(p) {
  if (G.breakUntil) { p.alive = false; return; } // nobody plays during the results break
  if (G.B.on && !G.bombMaySpawn()) { p.alive = false; return; } // one life a round: wait for the next one
  const [x, y, z] = pickSpawn(p);
  p.p = [x, y, z];
  p.c = false;
  p.hist = [];
  // face the centre; in team mode the house faces the street and vice versa
  p.yaw = teams ? ((G.B.swap ? 1 - p.team : p.team) === 0 ? Math.PI : 0) : Math.atan2(x, z);
  p.pitch = 0;
  p.hp = PLAYER.maxHp;
  p.alive = true;
  if (!G.ecoArm(p)) { // where weapons are bought (server/economy.js) the player holds what they own
    p.nades = WEAPONS.grenade.count; p.sm = NADES.smoke.count; p.fl = NADES.flash.count;
    p.w = LOADOUT ? LOADOUT[0] : 'rifle';
    p.has = LOADOUT ? Object.fromEntries(LOADOUT.map((w) => [w, true])) : null;
  }
  p.fx = {};
  p.ar = 0; p.hl = false; // a vest is found on the map (server/world.js) and is lost with the life
  p.seq++;
  if (p.isBot) botRespawn(p);
  else moves.reset(p, Date.now());
  broadcast({ t: 'spawn', id: p.id, p: p.p, yaw: p.yaw, seq: p.seq });
  G.ecoTell(p, { arm: 1 }); // after 'spawn': the device then puts what the player owns in their hands
  if (race) raceArm(p);
}
function clearSmokes() { if (smokes.length) { smokes.length = 0; broadcast({ t: 'smoke', clear: 1 }); } }
Object.assign(G, {
  MAP, players, pickups, bots, TEAM_NAMES, teams, humans, away, AWAY_MS, nades, rockets, smokes, clearSmokes, teamScore, doorOpen,
  doorBoxes, PADS, LIFTS, liftBoxes, liftAt, trainBoxes, SOLIDS, moves, TRUST_MOVES, LOADOUT, doorCenter, enemies,
});

installEconomy(G);

installDrops(G);

installBomb(G);

installCombat(G);

installWorld(G);

installBots(G);

installPractice(G);

installProgress(G);

installPlayers(G);
const { rocketTick, toggleDoor, explode, pickupTick, liftTick, trainTick, charOf, botRespawn, botTick, connect, bombTick, bombClock } = G;

// ---------- simulation loop ----------
// What the others need to know about a player besides where he is; sent only when it changes
function infoOf(p, now) {
  const ch = charOf(p);
  return {
    n: p.name, w: p.w, hp: p.hp, a: p.alive, k: p.kills, d: p.deaths, g: p.nades, gs: p.sm, gf: p.fl, r: Math.round(p.rtt),
    c: p.c ? 1 : 0, b: p.dummy ? 2 : p.isBot ? 1 : 0, ch: ch.id, s: ch.f ? 'f' : '', wk: packWeaponSkins(p.wsk), tm: teams ? p.team : undefined, f: fxBits(p.fx, now),
    lv: race ? p.lv : undefined,
  };
}
let sentTl = null, sentSc = null; // the round clock and team score as last sent
let lastTick = Date.now();
const loop = setInterval(() => { try { tick(); } catch (err) { logError(`match ${mapId}/${mode}`, err); } }, NET.tickMs);
function tick() {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;

  // Grenades: fixed sub-steps for stable bouncing
  for (const n of nades.values()) {
    const sub = 4;
    for (let i = 0; i < sub; i++) stepNade(n, dt / sub, SOLIDS);
    if (now >= n.explodeAt) { explode(n, now); nades.delete(n.id); }
  }
  while (smokes.length && now >= smokes[0].until) smokes.shift();
  rocketTick(now, dt);

  if (!players.size) return;
  roundTick(now);
  if (G.B.on && !G.breakUntil) bombTick(now);
  liftTick(now);
  trainTick(now);
  G.ordersTick(now);
  for (const b of bots()) botTick(b, now, dt);
  if (G.practice) G.practiceTick(now);
  pickupTick(now);
  G.dropTick(now);

  // The snapshot. What changes all the time (where everybody is and looks) goes out every tick as
  // bare numbers. Everything else about a player (name, score, weapon, health, ping, clothes...)
  // goes out only when it changes, and only the fields that did. Somebody who has just come in
  // (or asked again with 'resync') gets all of it once.
  const ps = [], changed = [];
  let all = null; // everything about everybody, made only when somebody needs it
  for (const p of players.values()) {
    // a dead player, or one who has not moved or turned since the last tick, is only named
    const at = p.alive ? [p.id, r2(p.p[0]), r2(p.p[1]), r2(p.p[2]), r2(p.yaw), r2(p.pitch)] : [p.id];
    const key = at.join();
    ps.push(key === p.sentAt ? [p.id] : at);
    p.sentAt = key;
    p.at = at;
    const cur = infoOf(p, now), old = p.sent;
    let d = null;
    for (const k in cur) if (!old || old[k] !== cur[k]) (d ||= { id: p.id })[k] = cur[k];
    if (d) changed.push(d);
    p.sent = cur;
  }
  const snap = { t: 'snap', ts: now, ps };
  if (changed.length) snap.m = changed;
  if (nades.size) {
    snap.nades = [];
    for (const n of nades.values()) snap.nades.push({ id: n.id, p: n.p.map(r2), v: n.v.map(r2), kd: n.kind === 'he' ? undefined : n.kind });
  }
  // seconds left in the round, or in the break (negative)
  const tl = G.breakUntil ? -Math.ceil((G.breakUntil - now) / 1000) : G.B.on ? bombClock(now) : G.practice ? 0 : Math.max(0, Math.ceil((G.roundEnd - now) / 1000));
  const sc = teams ? teamScore.join() : '';
  if (tl !== sentTl) snap.tl = sentTl = tl;
  if (sc !== sentSc) { sentSc = sc; snap.sc = teamScore; }
  let data = null;
  for (const p of players.values()) {
    if (p.ws?.readyState !== 1) continue;
    if (p.full) {
      p.full = false;
      all ||= [...players.values()].map((q) => ({ id: q.id, ...q.sent }));
      p.ws.send(JSON.stringify({ ...snap, ps: [...players.values()].map((q) => q.at), m: all, tl, sc: teams ? teamScore : undefined }));
    } else p.ws.send(data ||= JSON.stringify(snap));
  }
}

return {
  connect, mapId, mode,
  people: () => humans().length,
  // Everyone is sent away with a last message, and the match stops for good
  close(msg) {
    clearInterval(loop);
    for (const p of humans()) { if (msg) send(p.ws, msg); p.ws.close(); }
    for (const g of away.values()) clearTimeout(g.timer);
    away.clear();
    players.clear();
  },
};
}
