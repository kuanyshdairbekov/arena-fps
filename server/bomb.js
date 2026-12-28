// «Бомба» ('bomb' matches): short rounds with one life. Террористы carry a bomb to one of two points
// and set it; Спецназ stop them or take the bomb apart. A match is played as in Counter-Strike 2
// (MATCH in public/economy.js): 12 rounds, the sides change places, the first with 13 wins; at 12:12
// three more rounds a side, 16 wins, 15:15 is a draw. Weapons are bought (server/economy.js).
//
// A round goes through phases:
//   warm   one side has nobody: everybody walks around and comes back to life, nothing counts
//   freeze the sides stand at their bases for a few seconds
//   live   the fight; ends by time, by one side dying out, by the explosion or by the bomb taken apart
//   over   a pause that shows who won the round
import { BOMB, BOMB_SITES, SITE_NAME, siteAt } from '../public/map.js';
import { hitWorld } from '../public/physics.js';
import { MATCH, ECON, afterRound } from '../public/economy.js';
import { signNote, readNote } from './progress.js';

// A shorter match for test scripts: MATCH_HALF=2 plays 2 rounds a side, first to 3
const HALF = Number(process.env.MATCH_HALF) || 0;
const M = HALF ? { half: HALF, win: HALF + 1, otHalf: Math.min(MATCH.otHalf, HALF), otWin: HALF * 2 + Math.min(MATCH.otHalf, HALF) + 1 } : MATCH;

export function installBomb(G) {
const { mode, mapId, send, broadcast } = G;
const on = mode === 'bomb';
const SITES = BOMB_SITES[mapId]?.sites || []; // the firing range has none: no bomb is played there
// phase, when it ends, the round's number; who carries the bomb (0: nobody), where it lies or stands,
// whether it is set, at which point and when it goes off; what somebody is doing with it right now
const B = {
  on, swap: on && !!BOMB_SITES[mapId].swap, phase: 'idle', until: 0, n: 0,
  carrier: 0, at: null, planted: false, site: -1, boomAt: 0, act: null, had: [0, 0], spawning: false, goal: 0,
  wasSet: false, M,
};
G.B = B;
G.E.frozen = () => B.phase === 'freeze';
Object.assign(G, { bombMatchStart, bombTick, bombAct, bombHello, bombClock, bombMaySpawn, bombBusy, bombResume: () => false });
if (!on) return;
G.bombResume = resume;

const all = () => [...G.players.values()];
const side = (t) => all().filter((p) => p.team === t);
const living = (t) => side(t).filter((p) => p.alive);
const state = (now, extra) => ({
  t: 'bomb', ph: B.phase, n: B.n, ms: Math.max(0, B.until - now), c: B.carrier, at: B.at, pl: B.planted ? 1 : 0,
  site: B.site, boom: B.planted ? Math.max(0, B.boomAt - now) : undefined, ...extra,
});
const tell = (now, extra) => broadcast(state(now, extra));
function bombHello(p, now) { send(p.ws, state(now)); }
// Seconds on the clock at the top of the screen: the freeze, the round, or the bomb's fuse
function bombClock(now) {
  if (B.phase === 'live') return Math.max(0, Math.ceil(((B.planted ? B.boomAt : B.until) - now) / 1000));
  return B.phase === 'freeze' ? Math.max(0, Math.ceil((B.until - now) / 1000)) : 0;
}
// One life a round: people come to life only when a round is set up (and freely while one side is empty)
function bombMaySpawn() { return B.spawning || B.phase === 'warm' || B.phase === 'freeze' || B.phase === 'idle'; }
// Nobody shoots while the sides stand at their bases
function bombBusy() { return B.phase === 'freeze'; }

function bombMatchStart(now) {
  B.n = 0;
  B.key = Math.random().toString(36).slice(2, 10); // names this match in the notes below
  G.ecoReset(ECON.start);
  begin(now);
}
function clear() {
  Object.assign(B, { carrier: 0, at: null, planted: false, site: -1, boomAt: 0, act: null, wasSet: false });
  G.nades.clear(); G.rockets.clear();
  G.clearSmokes(); G.dropClear?.();
}
// ---- A match outlives a restart of the server ----
// A new version on the server means a new process that knows nothing about the match. So at the start
// of every round each person's device gets a signed note of how the match stands and what the player
// has, and shows it when it comes back. The round that was cut short is played again.
const NOTE_MS = 8 * 60 * 1000;
function hand(now) {
  for (const p of all()) {
    if (!p.ws || !p.eco) continue;
    const e = p.eco;
    send(p.ws, { t: 'note', v: signNote({ k: B.key, m: mapId, r: G.room?.code || '', at: now, n: B.n, s: G.teamScore, l: G.E.loss, tm: p.team, kd: [p.kills, p.deaths], $: e.money, g: Object.keys(e.guns), a: [e.armor, e.helmet, e.kit], q: [p.nades, p.sm, p.fl] }) });
  }
}
// p has just joined and shows a note. Goes on with that match when nothing has been played here yet,
// or gives the player back what is theirs when a friend has already brought the match back.
function resume(p, token, now) {
  const t = readNote(token);
  if (!t || t.m !== mapId || t.r !== (G.room?.code || '') || now - t.at > NOTE_MS || t.at > now + 60000) return false;
  if (B.key !== t.k) {
    if (B.phase !== 'warm' || B.n) return false;
    B.key = t.k; B.n = t.n - 1;
    G.teamScore[0] = t.s[0]; G.teamScore[1] = t.s[1];
    G.E.loss = t.l.slice();
    G.E.startMoney = t.$; // the bots that come in now are no poorer than the person they play with
    broadcast({ t: 'chat', text: `Сервер обновился. Матч продолжается: раунд ${t.n}, счёт ${t.s.join(':')}` });
  }
  if (p.team !== t.tm) { p.team = t.tm; send(p.ws, { t: 'team', team: p.team }); }
  [p.kills, p.deaths] = t.kd;
  p.eco = { money: t.$, guns: Object.fromEntries(t.g.map((w) => [w, true])), armor: t.a[0], helmet: t.a[1], kit: t.a[2], died: false };
  [p.nades, p.sm, p.fl] = t.q;
  p.kept = t.q;
  return true;
}
// A new round: everybody back at their base, alive, and one of the terrorists gets the bomb
function begin(now) {
  clear();
  if (!side(0).length || !side(1).length) {
    B.phase = 'warm'; B.until = 0;
    G.E.free = true; // a warm-up: no money, everybody holds everything
    for (const p of all()) if (!p.alive) G.spawn(p);
    tell(now);
    return;
  }
  B.n++;
  G.E.free = false;
  B.phase = 'freeze'; B.until = now + BOMB.freezeMs;
  B.goal = Math.floor(Math.random() * SITES.length); // the point the terrorist bots go for this round
  B.spawning = true;
  for (const p of all()) if (p.kept) { [p.nades, p.sm, p.fl] = p.kept; p.kept = null; } // the warm-up had handed out others
  for (const p of all()) G.spawn(p);
  B.spawning = false;
  const ts = living(0), people = ts.filter((p) => !p.isBot);
  // a person rather than a bot, when there is one: carrying the bomb is the fun part
  const from = people.length && Math.random() < 0.75 ? people : ts;
  B.carrier = from[Math.floor(Math.random() * from.length)].id;
  tell(now);
  hand(now);
}
function over(now, team, why) {
  if (B.phase !== 'live') return;
  B.phase = 'over'; B.until = now + BOMB.overMs; B.act = null;
  G.teamScore[team]++;
  G.ecoRound(team, why, B.wasSet);
  B.next = afterRound(B.n, G.teamScore, M);
  // nx: what comes after the pause, for the banner
  tell(now, { win: team, why, nx: B.next.end !== undefined ? 'end' : B.next.ot ? 'ot' : B.next.swap ? 'swap' : undefined });
}
// The sides change places: every terrorist becomes спецназ and the other way round, the score goes with the people
function swapSides() {
  for (const p of [...all(), ...[...(G.away?.values() || [])].map((g) => g.p)]) {
    p.team = 1 - p.team;
    if (p.ws) send(p.ws, { t: 'team', team: p.team, sw: 1 });
  }
  G.teamScore.reverse();
  G.ecoSwapSides();
}

// The bomb falls out of dead hands: it lies on the floor under them
function drop(p) {
  B.carrier = 0;
  let [x, y, z] = p;
  for (let i = 0; i < 400 && !hitWorld(G.SOLIDS, x, y - 0.05, z, 0.05); i++) y -= 0.05;
  if (y < p[1] - 19) { // fell off the map: back to a living terrorist, or to the base
    const t = living(0)[0];
    if (t) { B.carrier = t.id; return; }
    [x, y, z] = G.pickSpawn({ team: 0 });
  }
  B.at = [x, y, z].map((v) => Math.round(v * 100) / 100);
}

// Start or stop setting the bomb or taking it apart. kind: 'plant' | 'defuse' | 'stop'
function bombAct(p, kind, now) {
  if (kind === 'stop') { if (B.act?.id === p.id) { B.act = null; broadcast({ t: 'bact', id: p.id }); } return false; }
  if (B.phase !== 'live' || !p.alive || B.act) return false;
  if (kind === 'plant') {
    if (p.team !== 0 || B.carrier !== p.id || B.planted || siteAt(mapId, p.p) < 0) return false;
    if (!hitWorld(G.SOLIDS, p.p[0], p.p[1] - 0.3, p.p[2], 0.3)) return false; // not in the air
  } else if (kind === 'defuse') {
    if (p.team !== 1 || !B.planted || Math.hypot(p.p[0] - B.at[0], p.p[1] - B.at[1], p.p[2] - B.at[2]) > BOMB.reach) return false;
  } else return false;
  const ms = kind === 'plant' ? BOMB.plantMs : BOMB.defuseMs / (p.eco?.kit ? 2 : 1);
  B.act = { id: p.id, kind, from: p.p.slice(), end: now + ms };
  broadcast({ t: 'bact', id: p.id, k: kind, ms });
  return true;
}

function bombTick(now) {
  if (B.phase === 'idle') return;
  if (B.phase === 'warm') { if (side(0).length && side(1).length) begin(now); return; }
  if (B.phase === 'freeze') {
    if (now < B.until) return;
    B.phase = 'live'; B.until = now + BOMB.roundMs;
    G.ecoOpen(now + ECON.buyMs);
    B.had = [living(0).length, living(1).length];
    tell(now);
    return;
  }
  if (B.phase === 'over') {
    if (now < B.until) return;
    const nx = B.next || {};
    if (nx.end !== undefined) { B.phase = 'idle'; G.endRound(now); return; }
    if (nx.swap) swapSides();
    // a new half, or extra time: money and weapons start over
    if (nx.reset) G.ecoReset(B.n >= M.half * 2 ? ECON.otStart : ECON.start);
    begin(now);
    return;
  }
  // ---- live
  const carrier = B.carrier && G.players.get(B.carrier);
  if (B.carrier && (!carrier || !carrier.alive || carrier.team !== 0)) { drop(carrier ? carrier.p : B.last || SITES[0]); B.act = null; tell(now); }
  else if (carrier) B.last = carrier.p.slice();
  // a terrorist who walks over the bomb picks it up
  if (!B.carrier && !B.planted && B.at) {
    const t = living(0).find((p) => Math.hypot(p.p[0] - B.at[0], p.p[2] - B.at[2]) < 1.3 && Math.abs(p.p[1] - B.at[1]) < 1.4);
    if (t) { B.carrier = t.id; B.at = null; tell(now); }
  }
  // setting it, taking it apart: stand still until the end
  if (B.act) {
    const p = G.players.get(B.act.id), a = B.act;
    if (!p || !p.alive || Math.hypot(p.p[0] - a.from[0], p.p[1] - a.from[1], p.p[2] - a.from[2]) > BOMB.still) {
      B.act = null; broadcast({ t: 'bact', id: a.id });
    } else if (now >= a.end) {
      B.act = null; broadcast({ t: 'bact', id: a.id });
      if (a.kind === 'plant') {
        Object.assign(B, { carrier: 0, planted: true, at: p.p.map((v) => Math.round(v * 100) / 100), site: siteAt(mapId, p.p), boomAt: now + BOMB.fuseMs, wasSet: true });
        G.bombXp(p, 'plant'); G.ecoPay(p, ECON.plant, 'plant');
        tell(now, { by: p.id });
        broadcast({ t: 'chat', text: `${p.name} заложил бомбу на точке ${SITE_NAME[B.site] ?? ''}` });
      } else {
        B.planted = false;
        G.bombXp(p, 'defuse'); G.ecoPay(p, ECON.defuse, 'defuse');
        over(now, 1, 'defuse');
        broadcast({ t: 'chat', text: `${p.name} обезвредил бомбу` });
        return;
      }
    }
  }
  if (B.planted) {
    if (now >= B.boomAt) {
      const at = B.at;
      B.planted = false;
      over(now, 0, 'boom');
      broadcast({ t: 'bboom', p: at });
      G.bombBlast(at);
      return;
    }
    // with the bomb set, dead terrorists no longer end the round: the bomb has to be taken apart
    if (B.had[1] && !living(1).length) over(now, 0, 'kill');
    return;
  }
  const t = living(0).length, c = living(1).length;
  if (B.had[1] && !c) over(now, 0, 'kill');        // (both sides dying at once goes to the terrorists, as with the bomb set)
  else if (B.had[0] && !t) over(now, 1, 'kill');
  else if (now >= B.until) over(now, 1, 'time');
  else if (!side(0).length || !side(1).length) begin(now); // a whole side left the match
}
}
