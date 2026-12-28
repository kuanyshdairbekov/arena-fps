// People: joining, coming back after a dropped connection, and every message a player's device sends.
import { MAPS, PLAYER, WEAPONS, modesOf } from '../public/map.js';
import { createGate } from '../guard.js';
import { ROOM_MAX_PLAYERS, ids, ownKey, logError } from './common.js';
import { signProgress } from './progress.js';

export function installPlayers(G) {
const {
  mode, mapId, room, TEAM_NAMES, teams, players, away, AWAY_MS, teamScore, doorOpen, liftAt, moves, TRUST_MOVES,
  pickups, send, broadcast, humans, bots, pickSpawn, startRound, spawn, isVec, recordHistory, handleShoot,
  toggleDoor, handleDoor, handleMelee, handleNade, MAX_BOTS, DIFF, smallerTeam, handleTeam, DIFF_NAME,
  addBot, removeBot,
} = G;
Object.assign(G, { connect });

// ---------- connections ----------
const welcome = (p, now, back) => ({
  t: 'welcome', id: p.id, ts: now, mode, team: p.team, room: room?.code, open: room?.open, back: back ? 1 : undefined,
  pk: pickups.map((k) => (k.active ? 1 : 0)), dr: doorOpen.map((o) => (o ? 1 : 0)), lf: liftAt.slice(), dp: G.dropList(),
});
// Bots only play while people are online; an empty match starts over.
// It waits for those who may still come back after a dropped connection.
function emptied() {
  if (humans().length || away.size) return;
  for (const b of bots()) removeBot(b);
  teamScore[0] = teamScore[1] = 0;
  for (let i = 0; i < doorOpen.length; i++) if (doorOpen[i]) toggleDoor(i, null);
  G.roundEnd = G.breakUntil = 0;
  G.lastResult = null;
  G.B.phase = 'idle';
  G.dropClear();
  G.orders[0] = G.orders[1] = null;
}
// What a newcomer cannot see in the snapshots: the smoke that stands now, and how the bomb round is going
function hello(p, now) {
  for (const s of G.smokes) send(p.ws, { t: 'smoke', n: s.id, p: s.p, ms: s.until - now });
  if (G.B.on) G.bombHello(p, now);
  G.radioHello(p);
  G.ecoTell(p, null, now);
  if (p.ar || p.hl) G.vestTell(p); // somebody who came back after a dropped connection
}
function connect(ws) {
  let me = null;
  const gate = createGate();

  ws.on('message', (raw) => {
    if (!gate.take()) { if (gate.gone) ws.terminate(); return; } // flooding
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    try { handle(msg); } catch (err) { logError(`message '${msg.t.slice(0, 16)}' from #${me?.id}`, err); }
  });
  function handle(msg) {
    const now = Date.now();

    if (msg.t === 'ping') {
      // Echo for client RTT; the client also tells us its measured RTT
      send(ws, { t: 'pong', c: msg.c, s: now });
      if (me && Number.isFinite(msg.rtt)) me.rtt = Math.max(0, Math.min(1000, msg.rtt));
      return;
    }

    if (msg.t === 'join' && !me) {
      // Somebody whose connection dropped comes back under the key their page made up:
      // the same player goes on, with the side and the score they had
      const key = typeof msg.rk === 'string' && /^[\w-]{16,64}$/.test(msg.rk) ? msg.rk : null;
      const gone = key && away.get(key);
      const here = key && !gone && humans().find((p) => p.key === key); // the old connection has not noticed yet
      if (gone || here) {
        if (gone) { clearTimeout(gone.timer); away.delete(key); }
        me = gone ? gone.p : here;
        const old = me.ws;
        me.ws = ws;
        if (old && old !== ws) old.close();
        me.full = true; me.sent = null; me.sentAt = ''; // both sides are told everything again
        players.set(me.id, me);
        send(ws, welcome(me, now, true));
        if (me.prof) send(ws, { t: 'xp', n: 0, tok: signProgress(me.prof) }); // what was earned while the page was away
        hello(me, now);
        if (gone) broadcast({ t: 'chat', text: `${me.name} вернулся` });
        room?.touch();
        if (!G.roundEnd) startRound(now);
        else {
          spawn(me); // whatever the page missed, both sides start from the same point
          if (G.breakUntil && G.lastResult) send(ws, { ...G.lastResult, ms: G.breakUntil - now });
        }
        console.log(`~ ${me.name} (#${me.id}) is back [${mapId}/${mode}] — players: ${players.size}`);
        return;
      }
      if (room && humans().length >= ROOM_MAX_PLAYERS) {
        send(ws, { t: 'full', room: room.code, max: ROOM_MAX_PLAYERS });
        ws.close();
        return;
      }
      const name = String(msg.name || '').replace(/[^\p{L}\p{N} _\-]/gu, '').trim().slice(0, 16) || `Player${ids.next}`;
      const team = teams ? (msg.team === 0 || msg.team === 1 ? msg.team : smallerTeam()) : 0;
      me = {
        id: ids.next++, ws, name, isBot: false,
        p: [0, 0, 0], c: false, hist: [], yaw: 0, pitch: 0, w: 'rifle',
        hp: PLAYER.maxHp, alive: false, seq: 0, rtt: 0,
        kills: 0, deaths: 0, lv: 0, lk: 0, lastFire: {}, nades: 0, sm: 0, fl: 0, na: false, fx: {}, has: null,
        team, chs: null, look: msg.look === 1 ? 1 : 0, wsk: null, key, since: now,
        full: true, // the first snapshot tells him everything about everybody
      };
      players.set(me.id, me);
      send(ws, welcome(me, now, false));
      G.enroll(me, msg); // experience and levels (server/progress.js)
      G.wear(me, msg);   // the character and finishes asked for, as far as they are opened
      hello(me, now);
      broadcast({ t: 'chat', text: teams ? `${name} присоединился (${TEAM_NAMES[team]})` : `${name} присоединился` });
      if (room && !room.host) room.host = name;
      room?.touch();
      if (!G.roundEnd) { startRound(now); G.bombResume(me, msg.mt, now); } // first player starts the round (and spawns)
      else {
        G.bombResume(me, msg.mt, now);
        spawn(me);
        if (G.breakUntil && G.lastResult) send(ws, { ...G.lastResult, ms: G.breakUntil - now });
      }
      console.log(`+ ${name} (#${me.id}) [${mapId}/${mode}] — players: ${players.size}`);
      return;
    }
    if (!me || me.ws !== ws) return; // not in yet, or this player went on over a newer connection

    switch (msg.t) {
      case 'state':
        // Ignore stale updates from before the latest respawn
        if (!me.alive || msg.seq !== me.seq) return;
        if (Number.isFinite(msg.yaw) && Math.abs(msg.yaw) < 1e6) me.yaw = msg.yaw;
        if (isVec(msg.p)) {
          if (TRUST_MOVES || moves.accept(me, msg.p, !!msg.c, now)) {
            me.p = msg.p;
            me.c = !!msg.c;
            recordHistory(me, now);
          } else {
            // Too fast, too high or through a wall: the player stays where they were. A device that
            // keeps insisting is told where that is; if even that does not help, it starts from a spawn point.
            const fix = moves.refused(me, now);
            if (fix) {
              if (fix.lost) { me.p = pickSpawn(me).slice(); me.hist = []; console.warn(`#${me.id} ${me.name} [${mapId}]: position kept being refused, moved to a spawn point`); }
              fix.done();
              send(ws, { t: 'fix', seq: me.seq, p: me.p });
            }
          }
        }
        if (Number.isFinite(msg.pitch)) me.pitch = Math.max(-1.6, Math.min(1.6, msg.pitch));
        if (ownKey(WEAPONS, msg.w) && (!me.has || me.has[msg.w])) me.w = msg.w;
        me.na = !!msg.na;
        break;
      case 'resync': me.full = true; break; // the client met a player it knows nothing about
      case 'shoot': if (!G.bombBusy()) handleShoot(me, msg, now); break;
      case 'melee': if (!G.bombBusy()) handleMelee(me, msg, now); break;
      case 'nade': if (!G.bombBusy()) handleNade(me, msg, now); break;
      case 'buy': G.ecoBuy(me, msg.i, now); break; // the shop of the round modes (server/economy.js)
      case 'bomb': if (G.B.on && typeof msg.a === 'string') G.bombAct(me, msg.a, now); break; // set it, take it apart, or stop
      case 'door': handleDoor(me, msg, now); break;
      case 'radio': G.handleRadio(me, msg, now); break; // an order to the bots of my side
      case 'team': handleTeam(me, msg.team, now); break;
      case 'skin': // another character, picked in the pause menu
        G.wear(me, msg); // and other finishes on the weapons; only what the player has opened
        me.look = msg.look === 1 ? 1 : 0;
        break;
      // Friends in a room move to another map or mode together and keep their code
      case 'roomset':
        if (room && ownKey(MAPS, msg.map) && modesOf(msg.map).includes(msg.mode) && (msg.map !== mapId || msg.mode !== mode)) {
          room.move(msg.map, msg.mode, me.name);
        }
        break;
      case 'bots': {
        if (now - (me.lastBots || 0) < 500) break;
        me.lastBots = now;
        if (G.practice) { send(ws, { t: 'chat', text: 'На полигоне только мишени: боты здесь не воюют' }); break; }
        if (msg.action === 'add') {
          const n = Math.max(1, Math.min(5, Number(msg.n) || 1));
          const added = [];
          for (let i = 0; i < n && bots().length < MAX_BOTS; i++) added.push(addBot(msg.difficulty).name);
          if (added.length) broadcast({ t: 'chat', text: `${me.name} добавил ботов (${DIFF_NAME[DIFF[msg.difficulty] ? msg.difficulty : 'normal']}): ${added.join(', ')}` });
          else send(ws, { t: 'chat', text: `Максимум ${MAX_BOTS} ботов` });
        } else if (msg.action === 'clear') {
          const list = bots();
          for (const b of list) removeBot(b);
          if (list.length) broadcast({ t: 'chat', text: `${me.name} убрал ботов` });
        }
        break;
      }
    }
  }

  ws.on('close', () => {
    if (!me || me.ws !== ws) return;
    players.delete(me.id);
    broadcast({ t: 'leave', id: me.id });
    broadcast({ t: 'chat', text: `${me.name} вышел` });
    me.ws = null;
    me.alive = false;
    if (me.key) {
      const key = me.key;
      away.set(key, { p: me, timer: setTimeout(() => { away.delete(key); emptied(); }, AWAY_MS) });
    }
    emptied();
    room?.touch();
    console.log(`- ${me.name} (#${me.id}) [${mapId}/${mode}] — players: ${players.size}`);
  });
}
}
