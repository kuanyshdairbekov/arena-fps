// Fighting: line of sight, lag compensation, damage, guns, rockets, the knife and grenades.
import { PLAYER, WEAPONS, NET, BOOST, BOMB, NADES, PRACTICE, flashPower } from '../public/map.js';
import { heatNow, punchOf, coneOf, shotSeed, shotDirs, traceWorld, hitBody, bulletDamage, MAX_HEAT } from '../public/ballistics.js';
import { CROUCH, hitWorld, loud } from '../public/physics.js';
import { knifeBlow } from '../public/knife.js';
import { RESPAWN_MS, r2, ownKey } from './common.js';

export function installCombat(G) {
const { teams, players, nades, rockets, smokes, teamScore, SOLIDS, enemies, send, broadcast, spawn } = G;
Object.assign(G, { lineOfSight, noisy, recordHistory, handleShoot, rocketTick, handleMelee, handleNade, explode, runOver, bombBlast });

// ---------- geometry ----------
// Ray vs AABB (slab method). Returns distance or Infinity.
function rayBox(o, d, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = 0, tmax = Infinity;
  const mins = [minX, minY, minZ], maxs = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < mins[i] || o[i] > maxs[i]) return Infinity;
    } else {
      let t1 = (mins[i] - o[i]) / d[i], t2 = (maxs[i] - o[i]) / d[i];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return Infinity;
    }
  }
  return tmin;
}
function raySphere(o, d, c, r) {
  const ox = o[0] - c[0], oy = o[1] - c[1], oz = o[2] - c[2];
  const bq = ox * d[0] + oy * d[1] + oz * d[2];
  const cq = ox * ox + oy * oy + oz * oz - r * r;
  const disc = bq * bq - cq;
  if (disc < 0) return Infinity;
  const t = -bq - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}
function worldHit(o, d, max) {
  let best = max;
  for (const b of SOLIDS) {
    const t = rayBox(o, d, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ);
    if (t < best) best = t;
  }
  return best;
}
function lineOfSight(a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...d);
  if (len < 1e-6) return true;
  return worldHit(a, d.map((v) => v / len), len) >= len - 0.05;
}
function norm(d) {
  if (!Array.isArray(d) || d.length !== 3 || !d.every(Number.isFinite)) return null;
  const len = Math.hypot(d[0], d[1], d[2]);
  return len < 1e-6 ? null : [d[0] / len, d[1] / len, d[2] / len];
}
const eyeOf = (p) => [p.p[0], p.p[1] + (p.c ? CROUCH.eye : PLAYER.eye), p.p[2]];
const isVec = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);

// ---------- lag compensation ----------
// Each player keeps ~1 s of positions; hits are tested where the shooter saw them.
function recordHistory(p, now) {
  p.hist.push({ t: now, p: p.p.slice(), c: p.c, y: p.yaw || 0 });
  while (p.hist.length && now - p.hist[0].t > 1000) p.hist.shift();
}
function stateAt(p, t) {
  const h = p.hist;
  if (!h.length || t >= h[h.length - 1].t) return { p: p.p, c: p.c, y: p.yaw || 0 };
  if (t <= h[0].t) return h[0];
  for (let i = h.length - 1; i > 0; i--) {
    const a = h[i - 1], b = h[i];
    if (a.t <= t && t <= b.t) {
      const k = (t - a.t) / Math.max(1, b.t - a.t);
      return { p: [a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k, a.p[2] + (b.p[2] - a.p[2]) * k], c: k < 0.5 ? a.c : b.c, y: k < 0.5 ? a.y : b.y };
    }
  }
  return { p: p.p, c: p.c, y: p.yaw || 0 };
}
// Where a human most likely is right now: what the server knows is half a ping old.
function leadOf(p) {
  const h = p.hist, last = h[h.length - 1];
  let i = h.length - 1;
  while (i > 0 && last.t - h[i].t < 90) i--;
  const span = last ? last.t - h[i].t : 0;
  if (span < 30) return p.p;
  const k = Math.min(300, (p.rtt || 0) / 2 + 50) / span;
  const q = p.p.map((v, j) => v + (last.p[j] - h[i].p[j]) * k);
  return hitWorld(SOLIDS, q[0], q[1], q[2], p.c ? CROUCH.height : PLAYER.height) ? p.p : q;
}
// A bot may only hit a human who has not already gone behind a wall or under a floor on their own screen
function fairTarget(bot, p) {
  if (!bot.isBot || p.isBot) return true;
  const eye = eyeOf(bot), [x, y, z] = leadOf(p);
  return (p.c ? [0.5, 1.0] : [0.6, 1.1, 1.6]).some((h) => lineOfSight(eye, [x, y + h, z]));
}
function rewindTime(shooter, now) {
  if (shooter.isBot) return now; // bots aim at the current position
  const rewind = Math.min(NET.maxRewindMs, (shooter.rtt || 0) / 2 + NET.interpMs);
  return now - rewind;
}

// ---------- damage ----------
// zone: where the bullet landed (head, chest, stomach, arm, leg), at: the point, for the reaction and the fall
// wall: the bullet that did most of it went through a wall first (the kill line says so)
function applyDamage(victim, attacker, dmg, w, head, from, zone, at, wall) {
  if (!victim.alive) return;
  if (teams && attacker !== victim && attacker.team === victim.team) return; // no friendly fire
  if (G.B.phase === 'freeze') return;
  if (G.practice && attacker !== victim && !enemies(attacker, victim)) return; // in training only the targets get hurt (and you, by your own grenade)
  if (attacker !== victim && attacker.fx.quad > Date.now()) dmg *= BOOST.damage;
  if (victim.fx.shield > Date.now()) dmg *= BOOST.shield;
  dmg = G.ecoHurt(victim, dmg, w, zone); // a vest, where they are bought
  const vest = G.vestHurt(victim, dmg, w, zone); // a vest found on the map (a train or the bomb goes through it)
  dmg = vest.dmg;
  const before = victim.hp;
  victim.hp = Math.max(0, victim.hp - Math.round(dmg));
  if (victim.isBot && attacker !== victim) { victim.bot.lastHurtBy = attacker.id; victim.bot.hurtAt = Date.now(); }
  broadcast({ t: 'hit', by: attacker.id, target: victim.id, hp: victim.hp, d: before - victim.hp, head, w, from, z: zone, at, hm: vest.helm ? 1 : undefined });
  if (victim.hp <= 0) {
    victim.alive = false;
    victim.deaths++;
    G.ecoDied(victim);
    G.dropLoot(victim, Date.now()); // the guns and grenades they had lie where they fell (server/drops.js)
    if (attacker !== victim) {
      attacker.kills++;
      if (teams && !G.B.on) teamScore[attacker.team]++; // a bomb match counts rounds, not kills
      G.onKill(attacker, victim, w, head); // experience (server/progress.js)
      G.ecoKill(attacker, victim, w);      // money (server/economy.js)
    } else if (w !== 'bomb') attacker.kills = Math.max(0, attacker.kills - 1);
    broadcast({ t: 'kill', killer: attacker.id, victim: victim.id, head, w, z: zone, from, wb: wall ? 1 : undefined });
    if (G.race) G.raceKill(attacker, victim, w, Date.now());
    G.practiceKill(attacker, victim, w, head, Date.now());
    const seq = victim.seq;
    setTimeout(() => { if (players.has(victim.id) && victim.seq === seq && !victim.alive) spawn(victim); }, victim.dummy ? PRACTICE.respawnMs : RESPAWN_MS);
  }
}

// Hit by a train (server/world.js): thrown the way the train goes; no shield helps
function runOver(victim, tr) {
  victim.fx.shield = 0;
  applyDamage(victim, victim, 1000, 'train', false, [victim.p[0] - tr.dir * 3, victim.p[1] + 0.6, tr.z], 'chest');
}

function canFire(p, w, ms, now) {
  const last = p.lastFire[w] || 0;
  if (now - last < ms * 0.8) return false;
  p.lastFire[w] = now;
  return true;
}

function handleShoot(shooter, msg, now) {
  const def = ownKey(WEAPONS, msg.w) ? WEAPONS[msg.w] : null;
  if (!shooter.alive || !def || def.type !== 'gun') return;
  if (shooter.has && !shooter.has[msg.w]) return; // a gun that has not been picked up yet
  if (!canFire(shooter, msg.w, def.fireMs, now)) return;
  shooter.shotAt = now; shooter.shotW = msg.w;
  const o = msg.o;
  if (!isVec(o)) return;
  const eye = eyeOf(shooter);
  if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 2.5) return;
  if (def.proj) {
    const d = norm(Array.isArray(msg.d) && Array.isArray(msg.d[0]) ? msg.d[0] : msg.d);
    if (d) fireRocket(shooter, o, d, now, msg.k);
    return;
  }
  // The player only says where they look. Recoil and spread are worked out here, so they cannot be switched off.
  const aim = norm(Array.isArray(msg.d) && Array.isArray(msg.d[0]) ? msg.d[0] : msg.d);
  if (!aim) return;
  const st = stanceOf(shooter, msg);
  const mine = shooter.heatW === msg.w ? heatNow(def, shooter.heat, shooter.heatAt, now) : 0;
  // the client counts its own spray; its number is used while it agrees with ours, so its tracers match the hits
  const heat = Number.isFinite(msg.h) && Math.abs(msg.h - mine) <= 1.5 ? Math.max(0, msg.h) : mine;
  shooter.heat = Math.min(MAX_HEAT, mine + 1); shooter.heatAt = now; shooter.heatW = msg.w;
  st.heat = heat;
  const ours = coneOf(def, st);
  const cone = Number.isFinite(msg.c) ? Math.max(ours * 0.8, Math.min(msg.c, ours * 2 + 0.01)) : ours;
  const last = shooter.shotN || 0;
  const n = Number.isInteger(msg.n) && msg.n > last && (msg.n <= last + 6 || !last) ? msg.n : last + 1;
  shooter.shotN = n;
  const dirs = shotDirs(def, aim, punchOf(def, heat, st), cone, shotSeed(shooter.id, n));

  const t = rewindTime(shooter, now);
  const targets = [];
  for (const p of players.values()) {
    if (enemies(p, shooter) && p.alive && fairTarget(shooter, p)) targets.push({ p, s: stateAt(p, t) });
  }

  const ends = [];
  const dmgBy = new Map(); // victim -> { dmg, head, zone, at, top }
  for (const d of dirs) {
    const world = traceWorld(SOLIDS, o, d, def.range, def.pierce || 0);
    let best = world.t, victim = null, zone = null;
    for (const { p, s } of targets) {
      const h = hitBody(o, d, s.p, s.y, s.c, best);
      if (h && h.t < best) { best = h.t; victim = p; zone = h.zone; }
    }
    const at = [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best];
    ends.push(at);
    if (victim) {
      const walls = world.holes.filter((w) => w[0] < best).length;
      const dmg = bulletDamage(def, zone, best, walls);
      const acc = dmgBy.get(victim) || { dmg: 0, head: false, top: 0 };
      acc.dmg += dmg; acc.head = acc.head || zone === 'head';
      if (dmg > acc.top) { acc.top = dmg; acc.zone = zone; acc.wall = walls > 0; acc.at = at.map((v) => Math.round(v * 100) / 100); } // the reaction follows the hardest pellet
      dmgBy.set(victim, acc);
    }
  }
  broadcast({ t: 'shot', id: shooter.id, w: msg.w, o, e: ends }, shooter.id);
  for (const [victim, a] of dmgBy) applyDamage(victim, shooter, a.dmg, msg.w, a.head, eye, a.zone, a.at, a.wall);
}

// How steady the shooter is: speed over the ground and whether they are in the air, from where they have just been.
function stanceOf(p, msg) {
  return { ads: !!msg.a, ...motionOf(p), crouch: !!p.c };
}
function motionOf(p) {
  let speed = 0, air = false;
  if (p.isBot) {
    const v = p.bot.st.vel;
    speed = Math.hypot(v.x, v.z); air = !p.bot.st.onGround;
  } else {
    const h = p.hist, b = h[h.length - 1];
    let i = h.length - 1;
    while (i > 0 && b.t - h[i].t < 100) i--;
    const a = h[i], dt = b ? (b.t - a.t) / 1000 : 0;
    if (dt > 0.03) {
      speed = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) / dt;
      // stairs and ramps are slower than this, a jump or a fall is faster; at the top of a jump there is nothing under the feet
      air = Math.abs(b.p[1] - a.p[1]) / dt > 2.5 || !hitWorld(SOLIDS, b.p[0], b.p[1] - 0.3, b.p[2], 0.3);
    }
  }
  return { speed, air };
}
// Can this player be heard right now (by the bots)? A run, a jump or a fall, a shot. A walk and a crouch are silent.
function noisy(p, now) {
  if (now - (p.shotAt || 0) < 500) return true;
  const m = motionOf(p);
  return m.air || loud(m.speed, p.w, !!p.c);
}

// Ray against a player's body as it was at time t. Returns { t, head, zone } or null.
function rayPlayer(o, d, v, t, max) {
  const s = stateAt(v, t);
  const h = hitBody(o, d, s.p, s.y, s.c, max);
  return h ? { t: h.t, head: h.zone === 'head', zone: h.zone } : null;
}

// ---------- rocket launcher: a rocket flies almost straight and explodes on impact ----------
function fireRocket(p, o, d, now, k) {
  const def = WEAPONS.rpg;
  const id = G.nextRocket++;
  const v = d.map((c) => c * def.speed);
  rockets.set(id, { id, owner: p.id, team: p.team, from: o.slice(), p: o.slice(), v, born: now, lag: now - rewindTime(p, now) });
  broadcast({ t: 'rf', id: p.id, n: id, p: o, v, k: Number.isFinite(k) ? k : undefined });
}
function rocketTick(now, dt) {
  const def = WEAPONS.rpg;
  const sub = 4, h = dt / sub;
  for (const kn of rockets.values()) {
    const owner = players.get(kn.owner);
    let end = null, victim = null, head = false;
    for (let s = 0; s < sub && !end; s++) {
      const o = kn.p;
      const step = [kn.v[0] * h, kn.v[1] * h - 0.5 * def.gravity * h * h, kn.v[2] * h];
      const len = Math.hypot(...step);
      const d = step.map((c) => c / len);
      let best = worldHit(o, d, len);
      for (const v of players.values()) {
        if (!v.alive || v.id === kn.owner || (teams && v.team === kn.team)) continue;
        const r = rayPlayer(o, d, v, now - kn.lag, best);
        if (r && r.t < best) { best = r.t; victim = v; head = r.head; }
      }
      // stop a little short of a wall so the blast is on our side of it
      if (best < len) { const b = victim ? best : Math.max(0, best - 0.25); end = [o[0] + d[0] * b, o[1] + d[1] * b, o[2] + d[2] * b]; }
      else { kn.p = [o[0] + step[0], o[1] + step[1], o[2] + step[2]]; kn.v[1] -= def.gravity * h; }
    }
    if (!end && now - kn.born > 4000) end = kn.p;
    if (end) {
      rockets.delete(kn.id);
      broadcast({ t: 'rx', n: kn.id, p: end.map(r2) });
      if (owner) blast(end, owner, def, 'rpg', victim);
    }
  }
}
Object.assign(G, { eyeOf, isVec });

// A swing starts now but the blade only connects at the end of its arc: the target can still
// step back, and the attacker can still steer the strike.
function handleMelee(p, msg, now) {
  const def = WEAPONS.knife;
  if (!p.alive) return;
  const heavy = !!msg.heavy;
  // one hand, one knife: no new blow of either kind until the last one is over
  if (now < (p.knifeBusy || 0)) return;
  p.knifeBusy = now + (heavy ? def.heavyMs : def.fireMs) * 0.8;
  broadcast({ t: 'swing', id: p.id, h: heavy ? 1 : 0, n: Number(msg.n) & 1 }, p.id);
  const seq = p.seq;
  setTimeout(() => {
    if (players.get(p.id) === p && p.alive && p.seq === seq && p.w === 'knife') meleeHit(p, heavy, Date.now());
  }, heavy ? def.heavyHitMs : def.hitMs);
}
function meleeHit(p, heavy, now) {
  const def = WEAPONS.knife;
  const cp = Math.cos(p.pitch), d = [-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp];
  const eye = eyeOf(p);
  const reach = (heavy ? def.heavyRange : def.range) + 0.3, cone = heavy ? def.heavyCone : def.cone;
  const t = rewindTime(p, now);
  let best = null, bestDist = Infinity, bestS = null, bestY = 0;
  for (const v of players.values()) {
    if (!enemies(v, p) || !v.alive) continue;
    const s = stateAt(v, t);
    // the point of the body nearest to the height of the strike, between the knees and the head
    const y = Math.min(s.p[1] + (s.c ? 1.0 : 1.6), Math.max(s.p[1] + 0.4, eye[1] + d[1] * 1.2));
    const to = [s.p[0] - eye[0], y - eye[1], s.p[2] - eye[2]];
    const dist = Math.hypot(...to);
    if (dist > reach) continue;
    const cos = (to[0] * d[0] + to[1] * d[1] + to[2] * d[2]) / Math.max(dist, 1e-6);
    if (cos < (dist < 1 ? 0.3 : cone)) continue;
    if (!lineOfSight(eye, [s.p[0], y, s.p[2]])) continue;
    if (dist < bestDist) { bestDist = dist; best = v; bestS = s; bestY = y; }
  }
  if (!best) return;
  const blow = knifeBlow(def, heavy, d, bestS.y ?? best.yaw ?? 0);
  if (blow.back) best.fx.shield = 0; // nothing saves from a knife in the back
  // where the blade went in: on the attacker's side of the body, for the blood (client/marks.js)
  const flat = Math.hypot(eye[0] - bestS.p[0], eye[2] - bestS.p[2]) || 1, h = bestY - bestS.p[1];
  const at = [bestS.p[0] + (eye[0] - bestS.p[0]) / flat * 0.22, bestY, bestS.p[2] + (eye[2] - bestS.p[2]) / flat * 0.22].map(r2);
  applyDamage(best, p, blow.dmg, 'knife', blow.back, eye, h > 1.05 ? 'chest' : h > 0.75 ? 'stomach' : 'legs', at);
}

// The bomb of a bomb match went off: everybody near it is hurt, whatever their side, walls or not
function bombBlast(at) {
  for (const v of [...players.values()]) {
    if (!v.alive) continue;
    const dist = Math.hypot(v.p[0] - at[0], v.p[1] + 1 - at[1], v.p[2] - at[2]);
    if (dist < BOMB.radius) { v.fx.shield = 0; applyDamage(v, v, BOMB.dmg * (1 - dist / BOMB.radius), 'bomb', false, at, 'chest'); }
  }
}

// kd: which grenade ('smoke', 'flash'; anything else is the ordinary one)
function handleNade(p, msg, now) {
  const def = WEAPONS.grenade;
  const kind = msg.kd === 'smoke' || msg.kd === 'flash' ? msg.kd : 'he', stock = kind === 'smoke' ? 'sm' : kind === 'flash' ? 'fl' : 'nades';
  if (!p.alive || !(p[stock] > 0)) return;
  if (!canFire(p, 'grenade', def.fireMs, now)) return;
  const o = msg.o, v = msg.v;
  if (!isVec(o) || !isVec(v)) return;
  const eye = eyeOf(p);
  if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 2.5) return;
  const speed = Math.hypot(...v);
  const maxSpeed = def.throwSpeed + 12;
  const vel = speed > maxSpeed ? v.map((c) => (c / speed) * maxSpeed) : v.slice();
  if (!G.practice) p[stock]--; // in training grenades do not run out
  const id = G.nextNade++;
  nades.set(id, { id, owner: p.id, kind, p: o.slice(), v: vel, explodeAt: now + (NADES[kind].fuseMs || def.fuseMs) });
  const k = Number.isFinite(msg.k) ? msg.k : undefined;
  broadcast({ t: 'throw', id: p.id, n: id, p: o, v: vel, k, kd: kind === 'he' ? undefined : kind });
}

function explode(n, now = Date.now()) {
  const owner = players.get(n.owner);
  if (n.kind === 'smoke') { // a cloud that stands where the grenade stopped
    const p = n.p.map(r2);
    smokes.push({ id: n.id, p, until: now + NADES.smoke.ms });
    broadcast({ t: 'smoke', n: n.id, p, ms: NADES.smoke.ms });
    return;
  }
  if (n.kind === 'flash') { flashOff(n, now); return; }
  broadcast({ t: 'boom', n: n.id, p: n.p });
  if (owner) blast(n.p, owner, WEAPONS.grenade, 'grenade', null);
}
// A flash blinds everybody who can see it go off, friends too: the closer and the more they look at it, the longer
function flashOff(n, now) {
  const at = [n.p[0], n.p[1] + 0.15, n.p[2]];
  broadcast({ t: 'flash', n: n.id, p: n.p.map(r2) });
  for (const v of players.values()) {
    if (!v.alive) continue;
    const eye = eyeOf(v), to = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]], dist = Math.hypot(...to);
    if (dist > NADES.flash.radius || !lineOfSight(at, eye)) continue;
    const cp = Math.cos(v.pitch), look = [-Math.sin(v.yaw) * cp, Math.sin(v.pitch), -Math.cos(v.yaw) * cp];
    const k = flashPower(dist, dist < 0.5 ? 1 : (to[0] * look[0] + to[1] * look[1] + to[2] * look[2]) / dist);
    if (k < 0.08) continue;
    const ms = Math.round(NADES.flash.ms * k);
    if (v.isBot) v.bot.blindUntil = now + ms; else send(v.ws, { t: 'blind', k: r2(k), ms });
  }
}

// Splash damage around a point; walls shield. `direct` (a player hit by a rocket) takes full damage.
function blast(at, owner, def, w, direct) {
  // look from a little above the point, but never through a ceiling or a thin deck
  const lift = Math.max(0, Math.min(0.3, worldHit(at, [0, 1, 0], 0.35) - 0.05));
  const from = [at[0], at[1] + lift, at[2]];
  for (const v of players.values()) {
    if (!v.alive) continue;
    const chest = [v.p[0], v.p[1] + (v.c ? 0.6 : 1.0), v.p[2]];
    const dist = Math.hypot(chest[0] - at[0], chest[1] - at[1], chest[2] - at[2]);
    let dmg;
    if (v === direct) dmg = def.dmg;
    else {
      if (dist > def.radius) continue;
      if (!lineOfSight(from, chest) && !lineOfSight(from, eyeOf(v))) continue;
      dmg = def.dmg * (1 - dist / def.radius);
    }
    if (v === owner) dmg *= 0.5;
    applyDamage(v, owner, dmg, w, false, at);
  }
}
}
