// Bots: who they are, how they see, walk, aim and shoot.
import { MAPS, PLAYER, HITBOX, WEAPONS, POWERUPS, BOOST, VEST, BOMB, BOMB_SITES, siteR, stormSight, smokeBetween } from '../public/map.js';
import { heatNow, punchOf, dirOf } from '../public/ballistics.js';
import { stepPlayer, hitWorld, touchPad } from '../public/physics.js';
import { navFor } from '../nav-cache.js';
import { SKINS, SKIN, skinsOf, skinFor } from '../public/skins.js';
import { WEAPON_SKINS, SKINNED } from '../public/weapon-skins.js';
import { RESPAWN_MS, ids, ownKey } from './common.js';
import { trackAt, trainEta } from '../public/train.js';
import { RADIO_BY_ID, RADIO_ACK, PUSH } from '../public/radio.js';
import { installWatch } from './watch.js';

export function installBots(G) {
const {
  mapId, TEAM_NAMES, teams, players, doorOpen, doorBoxes, PADS, LIFTS, liftBoxes, SOLIDS, LOADOUT, pickups,
  enemies, send, broadcast, bots, spawn, lineOfSight, eyeOf, recordHistory, handleShoot, toggleDoor, GUN_RANK,
  liftUnder, race, handleMelee, mode,
} = G;
Object.assign(G, { smallerTeam, handleTeam, addBot, removeBot, botRespawn, botTick, handleRadio, ordersTick, radioHello });
const TRAINS = G.MAP.trains || [];
const watch = installWatch(G); // guarding a place: where to stand and which ways to look

// ---------- bots ----------
const BOT_NAMES = ['Жнец', 'Призрак', 'Ворон', 'Кошмар', 'Тень', 'Палач', 'Шакал', 'Демон', 'Чума', 'Мрак'];
const MAX_BOTS = 10;
const DIFF = {
  easy: { react: 750, aimErr: 0.06, turn: 4, range: 40, hear: 7, fov: 0.55, rate: 2.2, head: 0, comp: 0.35 },
  normal: { react: 450, aimErr: 0.032, turn: 7, range: 60, hear: 11, fov: 0.35, rate: 1.5, head: 0.12, comp: 0.7 },
  hard: { react: 240, aimErr: 0.016, turn: 11, range: 85, hear: 15, fov: 0.15, rate: 1.15, head: 0.3, comp: 0.9 },
};
const BOT_GUNS = [['rifle', 0.42], ['pistol', 0.18], ['shotgun', 0.17], ['sniper', 0.15], ['rpg', 0.08]];
// Team mode: newcomers (and bots) go to the smaller team
function smallerTeam() {
  const n = [0, 0];
  for (const p of players.values()) n[p.team]++;
  return n[0] <= n[1] ? 0 : 1;
}
// Change sides mid-round: the player drops out and comes back at the new base after the usual delay.
// Not a death in the score, but no quick escape from a fight either.
const SWITCH_MS = 5000;
// A player keeps one chosen character per side: with teams the team decides which is worn,
// without teams the player's own pick (look) does.
const pick = (a) => a[Math.floor(Math.random() * a.length)];
// bots carry a finish on about a third of their weapons, so the finishes are seen in any match
const botWeaponSkins = () => Object.fromEntries(SKINNED.map((w) => [w, Math.random() < 0.35 ? pick(WEAPON_SKINS[w]).id : '']));
const readChars = (ch) => [0, 1].map((s) => skinFor(Array.isArray(ch) ? ch[s] : undefined, s).id);
const charOf = (p) => SKIN[p.chs[teams ? p.team : p.look]] || SKINS[0];
function moveTeam(p, team) {
  p.team = team;
  G.ecoDied(p); // what was bought stays with the old side
  if (!p.alive) return; // already waiting: the pending respawn uses the new side
  p.alive = false;
  const seq = p.seq;
  setTimeout(() => { if (players.has(p.id) && p.seq === seq && !p.alive) spawn(p); }, RESPAWN_MS);
}
function handleTeam(p, team, now) {
  if (!teams || (team !== 0 && team !== 1) || team === p.team) return;
  const wait = SWITCH_MS - (now - (p.lastSwitch || 0));
  if (wait > 0) { send(p.ws, { t: 'chat', text: `Сменить команду можно через ${Math.ceil(wait / 1000)} сек` }); return; }
  p.lastSwitch = now;
  moveTeam(p, team);
  send(p.ws, { t: 'team', team });
  radioHello(p);
  broadcast({ t: 'chat', text: `${p.name} теперь в команде «${TEAM_NAMES[team]}»` });
  // keep the sides even: a bot goes the other way if the new team became too big
  const count = (t) => [...players.values()].filter((q) => q.team === t).length;
  const bot = count(team) - count(1 - team) > 1 && bots().find((b) => b.team === team);
  if (bot) moveTeam(bot, 1 - team);
}
const DIFF_NAME = { easy: 'лёгкий', normal: 'обычный', hard: 'сложный' };

function addBot(diff) {
  if (!G.nav) ({ nav: G.nav, ROAM: G.ROAM } = navFor(mapId));
  const used = new Set(bots().map((b) => b.name));
  const name = BOT_NAMES.find((n) => !used.has(n)) || `Бот${ids.next}`;
  const b = {
    id: ids.next++, ws: null, isBot: true, name,
    p: [0, 0, 0], c: false, hist: [], yaw: 0, pitch: 0, w: 'rifle',
    hp: PLAYER.maxHp, alive: false, seq: 0, rtt: 0,
    kills: 0, deaths: 0, lv: 0, lk: 0, lastFire: {}, nades: 0, sm: 0, fl: 0, na: false, fx: {}, has: null,
    team: teams ? smallerTeam() : 0, chs: [0, 1].map((s) => pick(skinsOf(s)).id), look: Math.random() < 0.5 ? 0 : 1, wsk: botWeaponSkins(),
    bot: { diff: DIFF[diff] ? diff : 'normal' },
  };
  players.set(b.id, b);
  spawn(b);
  return b;
}
function removeBot(b) {
  players.delete(b.id);
  broadcast({ t: 'leave', id: b.id });
}

function botRespawn(b) {
  if (b.dummy) { G.targetArm(b); return; } // a target of the firing range (server/practice.js)
  let r = Math.random(), w = 'rifle';
  for (const [name, chance] of BOT_GUNS) { if ((r -= chance) <= 0) { w = name; break; } }
  if (LOADOUT) w = LOADOUT[0]; // starts like everybody else and looks for something better
  if (G.E.on && !G.E.free) w = b.w; // what it has just bought (server/economy.js)
  b.w = w;
  Object.assign(b.bot, {
    st: { pos: { x: b.p[0], y: b.p[1], z: b.p[2] }, vel: { x: 0, y: 0, z: 0 }, onGround: true, crouch: false },
    path: null, pi: 0, nextPath: 0, target: null, visible: false, reactAt: 0,
    lastSeen: null, lastSeenAt: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeUntil: 0,
    ammo: WEAPONS[w].mag, reloadUntil: 0, nextShot: 0, nextSense: 0, burst: 4,
    stuckAt: Date.now() + 1000, stuckPos: b.p.slice(), stuck: 0, lastHurtBy: null, hurtAt: 0, idleUntil: 0,
    blindUntil: 0, post: null, postKey: '', watch: null, siteKey: '',
  });
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

// Can a bot walk straight from its place to a nearby point? (steps don't count as obstacles)
function clearWalk(p, x, z) {
  const d = Math.hypot(x - p[0], z - p[2]), n = Math.max(1, Math.ceil(d / 0.15));
  for (let i = 1; i <= n; i++) if (hitWorld(SOLIDS, p[0] + (x - p[0]) * i / n, p[1] + 0.56, p[2] + (z - p[2]) * i / n, 1.1)) return false;
  return true;
}
// The closest point of the graph on this side of walls and doors
function botNode(b) {
  const near = G.nav.nodes[G.nav.nearest(b.p)];
  if (!near || clearWalk(b.p, near.x, near.z)) return near ? near.id : -1;
  let best = near.id, bd = Infinity;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const n = G.nav.nodes[G.nav.nearest([Math.round(b.p[0]) + dx, b.p[1], Math.round(b.p[2]) + dz])];
    if (!n) continue;
    const d = Math.hypot(n.x - b.p[0], n.z - b.p[2]);
    if (d < bd && n.edges.length && clearWalk(b.p, n.x, n.z)) { bd = d; best = n.id; }
  }
  return best;
}
function botPathTo(b, pos, now) {
  const B = b.bot;
  if (now < B.nextPath) return;
  B.nextPath = now + 900;
  const path = G.nav.path(botNode(b), G.nav.nearest(pos, 4));
  B.path = path && path.length ? path : null;
  B.pi = 0;
  // don't step back to the first point when the second is already in reach
  const second = B.path && G.nav.nodes[B.path[1]];
  if (second && Math.abs(second.y - b.p[1]) < 0.3 && clearWalk(b.p, second.x, second.z)) B.pi = 1;
}

// ---- «Бомба»: where a bot wants to be, and what it does there ----
// A place to stand near a point: a random spot of the graph within r of it, kept while `key` stays the same
function postNear(b, key, at, r) {
  const B = b.bot;
  if (B.postKey === key && B.post) return B.post;
  const near = G.nav.nodes.filter((n) => n.edges.length && Math.abs(n.y - at[1]) < 1.2 && Math.hypot(n.x - at[0], n.z - at[2]) <= r);
  const n = near[Math.floor(Math.random() * near.length)];
  B.postKey = key;
  return (B.post = n ? [n.x, n.y, n.z] : at.slice());
}
// Returns { p, near, arrive } (go to p; within `near` of it stop and do `arrive`), or null to roam as usual
function bombGoal(b, now) {
  const S = G.B, SITES = BOMB_SITES[mapId].sites;
  if (S.phase !== 'live') return null;
  if (b.team === 0) {
    if (S.planted) return watch.goal(b, `guard${S.n}`, S.at, 9, now); // stay around the bomb until it goes off
    if (S.carrier === b.id) {
      const p = postNear(b, `plant${S.n}-${S.goal}`, SITES[S.goal], siteR(SITES[S.goal]) - 1.5);
      return { p, near: 0.6, arrive: () => { if (b.bot.st.onGround) G.bombAct(b, 'plant', now); } };
    }
    if (!S.carrier && S.at) return { p: S.at, near: 0.3 }; // the bomb lies on the floor: pick it up
    return watch.goal(b, `escort${S.n}-${S.goal}`, SITES[S.goal], 8, now);
  }
  // one takes the bomb apart, the others cover him
  if (S.planted && S.act?.kind === 'defuse' && S.act.id !== b.id) return watch.goal(b, `cover${S.n}`, S.at, 6, now);
  if (S.planted) return { p: S.at, near: 1.1, arrive: () => G.bombAct(b, 'defuse', now) };
  // defenders split between the points and run there as soon as the round starts
  const site = watch.siteOf(b, now);
  return { ...watch.goal(b, `hold${S.n}-${site}`, SITES[site], 9, now), leash: 12 };
}

// ---- Radio: a person's orders to the bots of their own side (the list is in public/radio.js) ----
// One standing order per side, the latest. It ends when its author leaves or changes sides, when a
// bomb round ends or the bomb is set (everything is different then), or when «Действуйте сами» is said.
const orders = [null, null]; // { kind, by, n, pos, yaw, spots, to, done, until, site, round, planted }
G.orders = orders;
let orderN = 0;
const tellSide = (team, msg) => { for (const p of players.values()) if (p.team === team && !p.isBot) send(p.ws, msg); };
const orderMsg = (team) => ({ t: 'order', c: orders[team]?.kind || '', by: orders[team]?.by || 0 });
function setOrder(team, o) {
  if (!o && !orders[team]) return;
  orders[team] = o;
  tellSide(team, orderMsg(team));
}
// Somebody who has just come in, or changed sides, learns what their side's bots are doing
function radioHello(p) { if (teams) send(p.ws, orderMsg(p.team)); }
// «Вперёд»: the furthest place straight ahead of the commander that can be seen and stood on
function aheadOf(p) {
  let best = p.p.slice();
  if (!G.nav) return best;
  const eye = eyeOf(p), dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
  for (let d = 4; d <= PUSH.reach; d += 2) {
    const at = [eye[0] + dx * d, eye[1], eye[2] + dz * d];
    if (!lineOfSight(eye, at)) break;
    const n = G.nav.nodes[G.nav.nearest([at[0], p.p[1] + 0.5, at[2]], 6)];
    if (n && n.edges.length && Math.hypot(n.x - at[0], n.z - at[2]) < 2) best = [n.x, n.y, n.z];
  }
  return best;
}
function handleRadio(p, msg, now) {
  const c = ownKey(RADIO_BY_ID, msg.c) ? RADIO_BY_ID[msg.c] : null;
  if (!c || (c.bomb && mode !== 'bomb') || now - (p.lastRadio || 0) < 600) return;
  p.lastRadio = now;
  if (!teams) { send(p.ws, { t: 'radio', c: 'solo' }); return; }
  if (!p.alive) { send(p.ws, { t: 'radio', c: 'dead' }); return; }
  tellSide(p.team, { t: 'radio', id: p.id, c: c.id });
  const mine = bots().filter((b) => b.team === p.team), S = G.B;
  let o = null;
  if (c.site !== undefined) {
    // the attackers' bots carry the bomb there by themselves; the defenders' bots get a place to hold
    if (p.team === 0) { if (!S.planted) S.goal = c.site; } else if (!S.planted) o = { kind: c.id, site: c.site };
  } else if (c.id !== 'free') {
    o = { kind: c.id, pos: p.p.slice(), yaw: p.yaw };
    if (c.id === 'hold') o.spots = new Map(mine.filter((b) => b.alive).map((b) => [b.id, b.p.slice()]));
    if (c.id === 'push') Object.assign(o, { to: aheadOf(p), until: now + PUSH.ms, done: new Set() });
  }
  if (o) Object.assign(o, { by: p.id, n: ++orderN, round: S.n, planted: S.planted });
  orders[p.team] = o;
  tellSide(p.team, orderMsg(p.team));
  // the bot closest to the commander answers for all of them
  const far = (b) => Math.hypot(b.p[0] - p.p[0], b.p[2] - p.p[2]);
  const near = mine.filter((b) => b.alive).sort((a, b) => far(a) - far(b))[0];
  if (!near) { send(p.ws, { t: 'radio', c: mine.length ? 'down' : 'none' }); return; }
  const team = p.team, a = Math.floor(Math.random() * RADIO_ACK.length);
  setTimeout(() => { if (players.has(near.id)) tellSide(team, { t: 'radio', id: near.id, c: 'ok', a }); }, 450 + Math.random() * 400);
}
function ordersTick(now) {
  for (const t of [0, 1]) {
    const o = orders[t];
    if (!o) continue;
    const c = players.get(o.by);
    if (!c || c.team !== t || o.round !== G.B.n || o.planted !== G.B.planted || (o.until && now >= o.until)) setOrder(t, null);
  }
}
// What the order asks of this bot right now: { p, near, arrive, leash, look, run, moving } as for a bomb goal, or null.
// leash: even in a fight the bot does not go further than this from p. look: where it faces while it waits.
function orderGoal(b, now) {
  const o = teams ? orders[b.team] : null;
  if (!o) return null;
  const B = b.bot, S = G.B;
  // with the bomb in its hands at a point, or next to a set bomb, a bot that has come where it was told does the obvious
  const arrive = () => {
    if (!S.on || S.phase !== 'live') return;
    if (S.carrier === b.id) { if (B.st.onGround) G.bombAct(b, 'plant', now); } else if (S.planted && b.team === 1) G.bombAct(b, 'defuse', now);
  };
  const sweep = Math.sin(now / 1900 + b.id * 2.4) * 0.8;
  if (o.kind === 'hold') return { p: o.spots.get(b.id) || postNear(b, `ord${o.n}`, o.pos, 5), near: 1, leash: 2.5, look: o.yaw + sweep, arrive };
  if (o.kind === 'follow') {
    const c = players.get(o.by);
    return c?.alive ? { p: c.p, near: 2.5 + (b.id % 3), leash: 14, moving: true, run: true, arrive } : null; // their commander is down: on their own until he is back
  }
  if (o.kind === 'defend') return { ...watch.goal(b, `ord${o.n}`, o.pos, 7, now), leash: 9, arrive };
  if (o.kind === 'push') return o.done.has(b.id) ? null : { p: postNear(b, `ord${o.n}`, o.to, 4), near: 1.5, run: true, arrive: () => o.done.add(b.id) };
  const site = BOMB_SITES[mapId].sites[o.site];
  return { ...watch.goal(b, `ord${o.n}`, site, 8, now), leash: 10 };
}

function botTick(b, now, dt) {
  if (b.dummy) { G.targetTick(b, now); return; }
  const B = b.bot, D = DIFF[B.diff];
  if (!b.alive) return;
  if (G.bombBusy()) { recordHistory(b, now); return; } // the sides stand at their bases before a round
  const eye = eyeOf(b);
  const acting = G.B.act?.id === b.id; // setting the bomb or taking it apart: stands still

  // ---- perception (10 Hz): nearest visible enemy, attackers are noticed from any side
  if (now >= B.nextSense) {
    B.nextSense = now + 100;
    const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
    let best = null, bestScore = Infinity, heard = null, heardAt = D.hear;
    for (const v of players.values()) {
      if (!enemies(v, b) || !v.alive) continue;
      // ears: somebody running, jumping or shooting nearby is heard through walls and from behind;
      // a walk (Shift) or a crouch is not, so a bot can be crept up on
      const noise = G.noisy(v, now);
      if (noise) { const near = Math.hypot(v.p[0] - b.p[0], v.p[1] - b.p[1], v.p[2] - b.p[2]); if (near < heardAt) { heardAt = near; heard = v; } }
      if (now < B.blindUntil) continue; // blinded by a flash: sees nobody
      const tp = [v.p[0], v.p[1] + (v.c ? 0.9 : 1.4), v.p[2]];
      const dx = tp[0] - eye[0], dz = tp[2] - eye[2];
      const dist = Math.hypot(dx, tp[1] - eye[1], dz);
      if (dist > D.range || dist > stormSight(MAPS[mapId].storm, now)) continue; // in a snowstorm bots see as little as people do
      if (v.fx.invis > now && dist > 7 && now - (v.shotAt || 0) > 900) continue; // unseen until close or firing
      const hurt = B.lastHurtBy === v.id && now - B.hurtAt < 2500;
      const facing = (fx * dx + fz * dz) / Math.max(1e-6, Math.hypot(dx, dz));
      if (!hurt && dist > (noise ? 6 : 2) && facing < D.fov) continue; // behind its back: only somebody loud and close, or right at its shoulder
      if (!lineOfSight(eye, tp) || smokeBetween(G.smokes, eye, tp)) continue;
      const score = dist - (hurt ? 25 : 0) - (v.id === B.target ? 6 : 0);
      if (score < bestScore) { bestScore = score; best = v; }
    }
    if (best) {
      if (B.target !== best.id || now - B.lastSeenAt > 1500) {
        B.reactAt = now + D.react * (0.7 + Math.random() * 0.6);
        B.headAim = Math.random() < D.head;
      }
      B.target = best.id; B.visible = true;
      B.lastSeen = best.p.slice(); B.lastSeenAt = now;
    } else {
      B.visible = false;
      // heard but not seen: goes to look where the noise was
      if (heard && now - B.lastSeenAt > 1200) { B.lastSeen = heard.p.slice(); B.lastSeenAt = now; B.path = null; }
    }
  }
  let target = B.visible ? players.get(B.target) : null;
  if (target && !target.alive) { target = null; B.visible = false; B.lastSeenAt = 0; }

  // ---- reload
  const def = WEAPONS[b.w];
  const knife = def.type === 'melee'; // the last step of a weapon race: run at them and stab
  if (!knife && B.ammo <= 0 && !B.reloadUntil) B.reloadUntil = now + def.reloadMs;
  if (B.reloadUntil && now >= B.reloadUntil) { B.reloadUntil = 0; B.ammo = def.mag; }

  // ---- movement intent
  let mx = 0, mz = 0, speedMul = 1;
  const og = orderGoal(b, now); // an order over the radio comes before the bot's own plans
  const goal = !og && G.B.on ? bombGoal(b, now) : null;
  const post = og || goal;
  if (goal) goal.urgent = G.B.planted || G.B.carrier === b.id;
  const followPath = () => {
    if (!B.path) return false;
    let node = G.nav.nodes[B.path[B.pi]];
    while (node && Math.hypot(node.x - b.p[0], node.z - b.p[2]) < 0.45 && Math.abs(node.y - b.p[1]) < 1.2) {
      B.pi++;
      node = G.nav.nodes[B.path[B.pi]];
    }
    if (!node) { B.path = null; return false; }
    if (LIFTS.length) {
      const on = liftUnder(b.p);
      if (on >= 0 && node.y > b.p[1] + 0.6) return true;                                     // riding: stand still until the top
      if (on < 0 && node.lift !== undefined && liftBoxes[node.lift].maxY > LIFTS[node.lift].y0 + 0.05) return true; // the lift is away: wait for it
    }
    if (TRAINS.length) { // nobody steps onto the rails in front of a train
      const tr = trackAt(TRAINS, node.x, node.y, node.z);
      if (tr && !trackAt(TRAINS, b.p[0], b.p[1], b.p[2]) && trainEta(tr, now, node.x) < 3500) return true;
    }
    const dx = node.x - b.p[0], dz = node.z - b.p[2], d = Math.hypot(dx, dz) || 1;
    mx = dx / d; mz = dz / d;
    return true;
  };
  // Walk to a goal's place; once within `near` of it, stop and do what is to be done there
  const goTo = (g) => {
    const gd = Math.hypot(g.p[0] - b.p[0], g.p[2] - b.p[2]);
    if (gd > g.near || Math.abs(g.p[1] - b.p[1]) > 1.2) {
      if (g.moving && B.path && B.pathTo && Math.hypot(g.p[0] - B.pathTo[0], g.p[2] - B.pathTo[2]) > 2.5) B.path = null; // the one followed has moved on
      if (!B.path) { B.nextPath = Math.min(B.nextPath, now + 250); botPathTo(b, g.p, now); if (B.path) B.pathTo = g.p.slice(); }
      if (!followPath() && gd < 2.5 && clearWalk(b.p, g.p[0], g.p[2])) { mx = (g.p[0] - b.p[0]) / (gd || 1); mz = (g.p[2] - b.p[2]) / (gd || 1); } // the last step off the graph
      if (g.run && gd > 6) speedMul = 1.25;
    } else { B.path = null; g.arrive?.(); }
  };
  if (acting) { /* stands still */ } else if (post?.leash && (target || !og) && Math.hypot(post.p[0] - b.p[0], post.p[2] - b.p[2]) > post.leash) {
    goTo(post); // told to stay around here, or holding a point: to the place, shooting on the way, and no chase
  } else if (target && knife) {
    const dx = target.p[0] - b.p[0], dz = target.p[2] - b.p[2], dist = Math.hypot(dx, dz) || 1;
    speedMul = 1.2; // as fast as a person runs with a knife
    if (dist > 1.2) {
      const step = Math.min(dist, 1.5);
      if (Math.abs(target.p[1] - b.p[1]) < 1 && clearWalk(b.p, b.p[0] + dx / dist * step, b.p[2] + dz / dist * step)) { mx = dx / dist; mz = dz / dist; B.path = null; }
      else { botPathTo(b, target.p, now); followPath(); }
    }
  } else if (target) {
    const dx = target.p[0] - b.p[0], dz = target.p[2] - b.p[2], dist = Math.hypot(dx, dz) || 1;
    const want = { shotgun: 5, pistol: 14, sniper: 30, rifle: 18, rpg: 22 }[b.w] ?? 15;
    if (dist > want + 10) {
      botPathTo(b, target.p, now);
      followPath();
      speedMul = 0.85;
    } else {
      if (now >= B.strafeUntil) { B.strafe = -B.strafe; B.strafeUntil = now + 500 + Math.random() * 1100; }
      const ux = dx / dist, uz = dz / dist;
      const approach = dist > want ? 0.5 : dist < want * 0.5 ? -0.4 : 0;
      mx = -uz * B.strafe + ux * approach;
      mz = ux * B.strafe + uz * approach;
      const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
      speedMul = 0.65;
      B.path = null;
      // a wall or a door in the way: sidestep the other way instead of pushing against it
      if (!clearWalk(b.p, b.p[0] + mx * 0.5, b.p[2] + mz * 0.5)) {
        const sx = uz * B.strafe, sz = -ux * B.strafe;
        if (clearWalk(b.p, b.p[0] + sx * 0.5, b.p[2] + sz * 0.5)) { mx = sx; mz = sz; B.strafe = -B.strafe; B.strafeUntil = now + 500 + Math.random() * 700; } else { mx = 0; mz = 0; }
      }
    }
  } else if (og) {
    goTo(og);
  } else if (goal && (goal.urgent || !(B.lastSeen && now - B.lastSeenAt < 2500))) {
    goTo(goal); // «Бомба»: to the point, to the bomb, or to a place to hold
  } else if (B.lastSeen && now - B.lastSeenAt < 7000) {
    // Hunt: go where the enemy was last seen
    if (!B.path) botPathTo(b, B.lastSeen, now);
    if (!followPath()) B.lastSeenAt = 0;
  } else {
    // Roam between random reachable points; where guns and boosts lie around, often go and get one
    if (!B.path && now >= B.idleUntil) {
      const better = (pk) => pk.active && pk.type === 'gun' && GUN_RANK[pk.w] > (GUN_RANK[b.w] ?? 0);
      const far = (pk) => Math.hypot(pk.p[0] - b.p[0], (pk.p[1] - b.p[1]) * 2, pk.p[2] - b.p[2]);
      let wanted = [];
      if (knife) { // nothing to wait for with a knife: go for whoever is closest
        let near = null, nd = Infinity;
        for (const v of players.values()) { if (!enemies(v, b) || !v.alive) continue; const d = far({ p: v.p }); if (d < nd) { nd = d; near = v; } }
        if (near) wanted = [{ p: near.p }];
      } else if (race) wanted = [];
      else if (LOADOUT && b.w === LOADOUT[0] && Math.random() < 0.9) wanted = pickups.filter(better).sort((p, q) => far(p) - far(q)).slice(0, 1); // first of all, a real gun
      else if (LOADOUT && Math.random() < 0.5) wanted = pickups.filter((pk) => better(pk) || (pk.active && (pk.type === 'mega' ? b.hp < BOOST.megaMax : pk.type === 'armor' ? !(b.ar >= VEST.max && b.hl) : !!POWERUPS[pk.type])));
      const goal = G.nav.nodes[G.ROAM[Math.floor(Math.random() * G.ROAM.length)]];
      B.nextPath = 0;
      botPathTo(b, wanted.length ? wanted[Math.floor(Math.random() * wanted.length)].p : [goal.x, goal.y, goal.z], now);
    }
    if (!followPath() && B.idleUntil < now) B.idleUntil = now + (knife ? 200 : 300 + Math.random() * 1200);
    if (knife) speedMul = 1.2;
  }

  // ---- stuck detection: find a new way, then jump, then give up on the goal
  let jump = false;
  if (now >= B.stuckAt) {
    const moved = Math.hypot(b.p[0] - B.stuckPos[0], b.p[2] - B.stuckPos[2]);
    if (B.path && (mx || mz) && moved < 0.5 && B.st.onGround) { // sidestepping in a fight is not being stuck
      B.stuck++;
      if (B.stuck === 1) { B.path = null; B.nextPath = 0; } else jump = true;
      if (B.stuck >= 3) { B.path = null; B.stuck = 0; B.nextPath = 0; B.lastSeenAt = 0; }
    } else B.stuck = 0;
    B.stuckAt = now + 1000;
    B.stuckPos = b.p.slice();
  }

  // ---- aim: smooth turn towards the target, or the walking direction
  let wantYaw = b.yaw, wantPitch = 0;
  if (target) {
    const aimY = target.c ? (B.headAim ? HITBOX.crouchHeadY : 0.7) : (B.headAim ? HITBOX.headY : 1.15);
    const dx = target.p[0] - eye[0], dy = target.p[1] + aimY - eye[1], dz = target.p[2] - eye[2];
    wantYaw = Math.atan2(-dx, -dz);
    wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
  } else if (mx || mz) {
    wantYaw = Math.atan2(-mx, -mz);
  } else if (post?.look !== undefined && !acting) {
    wantYaw = post.look; // waiting where it was told: watches the approaches
  }
  const k = Math.min(1, D.turn * dt);
  b.yaw = wrapAngle(b.yaw + wrapAngle(wantYaw - b.yaw) * k);
  b.pitch += (wantPitch - b.pitch) * k;

  // ---- shoot (or stab)
  if (knife) {
    if (target && now >= B.reactAt && now >= B.nextShot) {
      const dist = Math.hypot(target.p[0] - b.p[0], target.p[1] - b.p[1], target.p[2] - b.p[2]);
      if (dist < 2.3 && Math.abs(wrapAngle(wantYaw - b.yaw)) < 0.5) {
        const heavy = Math.random() < 0.35;
        B.nextShot = now + (heavy ? def.heavyMs : def.fireMs) * D.rate;
        handleMelee(b, { heavy, n: B.burst++ }, now);
      }
    }
  } else if (target && now >= B.reactAt && !B.reloadUntil && now >= B.nextShot) {
    const err = Math.abs(wrapAngle(wantYaw - b.yaw)) + Math.abs(wantPitch - b.pitch);
    if (err < 0.15) {
      // Bots get the same recoil and spread as people. They pull against the climb as well as their skill allows
      // and fire automatic guns in bursts, letting the gun settle in between.
      const punch = punchOf(def, b.heatW === b.w ? heatNow(def, b.heat, b.heatAt, now) : 0, {});
      const d = dirOf(b.yaw + gauss() * D.aimErr - punch[0] * D.comp, b.pitch + gauss() * D.aimErr - punch[1] * D.comp);
      B.ammo--;
      B.nextShot = now + def.fireMs * D.rate * (def.auto ? 1 : 1.3);
      if (def.auto && !(--B.burst > 0)) { B.burst = 3 + Math.floor(Math.random() * 5); B.nextShot += 260 + Math.random() * 240; }
      handleShoot(b, { w: b.w, o: eye, d }, now);
    }
  }

  // ---- doors: open a closed door the bot is walking into
  if ((mx || mz) && b.p[1] < 2) {
    for (let i = 0; i < doorOpen.length; i++) {
      if (doorOpen[i]) continue;
      const near = doorBoxes[i].some((bb) => {
        const dx = Math.min(Math.max(b.p[0], bb.minX), bb.maxX) - b.p[0], dz = Math.min(Math.max(b.p[2], bb.minZ), bb.maxZ) - b.p[2], d = Math.hypot(dx, dz);
        return d < 1 && dx * mx + dz * mz > d * 0.5; // heading for it, not just passing by
      });
      if (near && now - (b.lastDoor || 0) > 800) { b.lastDoor = now; toggleDoor(i, null); }
    }
  }

  // ---- physics (same code as the players' client)
  const speed = PLAYER.speed * def.speedMul * speedMul * (b.fx.haste > now ? BOOST.speed : 1);
  touchPad(B.st, PADS);
  stepPlayer(B.st, { wx: mx, wz: mz, speed, jump, crouch: false }, dt, SOLIDS);
  if (B.st.pos.y < -20) { spawn(b); return; }
  b.p = [B.st.pos.x, B.st.pos.y, B.st.pos.z];
  recordHistory(b, now);
}
Object.assign(G, { charOf, MAX_BOTS, DIFF, readChars, DIFF_NAME });
}
