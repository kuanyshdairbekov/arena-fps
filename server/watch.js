// How bots guard a place («Бомба»: a point to hold, or the bomb that has been set): where they stand,
// which ways they look, and when they move on to another spot. Used by server/bots.js.
//   watch.goal(b, key, at, r, now)  a goal for goTo(): { p, near, arrive, look }; `key` names the task,
//                                   everybody with the same key guards the same place together
//   watch.siteOf(b, now)           which of the two points this defender holds
const REACH = 16;           // steps: a spot further on foot than this is behind a wall, not at the place
const RING = 13;            // steps: how far out the ways to a place are looked for
const TURN = 3.6;           // rad/s: how fast a bot turns its head while it looks around
const EYE = 1.5;

export function installWatch(G) {
const { players, lineOfSight } = G;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const posOf = (n) => [n.x, n.y, n.z];

// The spots around a place that can really be walked to, and the ways an enemy can come in
const places = new Map();
let walkable = null; // points of the graph that can be reached from the bases
function placeAt(at, r) {
  const id = `${at.map((v) => Math.round(v))}/${r}`;
  if (places.has(id)) return places.get(id);
  const nav = G.nav;
  walkable ||= new Set(G.ROAM);
  const start = nav.nearest(at, 4), steps = new Map([[start, 0]]);
  const spots = [], ring = [];
  if (start >= 0) for (let q = [start], d = 0; q.length && d <= REACH; d++) {
    const next = [];
    for (const i of q) {
      const n = nav.nodes[i], dist = flat(posOf(n), at);
      if (walkable.has(i) && n.edges.length) {
        if (dist <= r && dist >= 2 && Math.abs(n.y - at[1]) < 1.2) spots.push(i);
        if (d === RING) ring.push(i);
      }
      for (const e of n.edges) if (!steps.has(e.to)) { steps.set(e.to, d + 1); next.push(e.to); }
    }
    q = next;
  }
  // one way in for every eighth of the circle
  const ways = new Map();
  for (const i of ring) { const k = Math.round(yawTo(at, posOf(nav.nodes[i])) / (Math.PI / 4)) & 7; if (!ways.has(k)) ways.set(k, i); }
  if (places.size > 40) places.clear(); // a set bomb stands somewhere else every round
  const place = { spots, ways: [...ways.values()] };
  places.set(id, place);
  return place;
}

// The directions worth watching from a spot: where somebody coming in by each way first shows up,
// and, if that leaves a wide side unwatched, the most open direction there. So nobody has a blind back.
function looksFrom(spot, ways) {
  const nav = G.nav, eye = [spot[0], spot[1] + EYE, spot[2]], from = nav.nearest(spot), out = [];
  const add = (yaw) => { if (out.every((o) => Math.abs(wrap(o.yaw - yaw)) > 0.6)) out.push({ yaw, at: 0 }); };
  for (const w of ways) {
    const path = nav.path(from, w);
    if (!path) continue;
    for (let i = path.length - 1; i > 0; i--) {
      const n = nav.nodes[path[i]], p = [n.x, n.y + 1.2, n.z];
      if (flat(p, spot) > 1.5 && lineOfSight(eye, p)) { add(yawTo(spot, p)); break; }
    }
  }
  const open = [];
  for (let i = 0; i < 12; i++) {
    const yaw = i * Math.PI / 6, dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    let d = 0;
    for (const t of [3, 6, 12, 20]) { if (!lineOfSight(eye, [eye[0] + dx * t, eye[1], eye[2] + dz * t])) break; d = t; }
    if (d) open.push({ yaw, d });
  }
  for (const o of open.sort((a, b) => b.d - a.d)) if (out.every((l) => Math.abs(wrap(l.yaw - o.yaw)) > 1.2)) add(o.yaw);
  return out.length ? out : [{ yaw: 0, at: 0 }];
}

const mates = (b, key) => [...players.values()].filter((q) => q !== b && q.isBot && q.alive && q.team === b.team && q.bot.watch?.key === key).map((q) => q.bot.watch);

// Picks a spot out of a few random ones: apart from the others, with several ways in view, not far to go
function settle(b, key, at, r, now) {
  const { spots, ways } = placeAt(at, r), old = b.bot.watch, others = mates(b, key);
  choseAt = now;
  let best = null, bestScore = -Infinity;
  for (let i = 0; i < 5 && spots.length; i++) {
    const p = posOf(G.nav.nodes[spots[Math.floor(Math.random() * spots.length)]]);
    const apart = Math.min(6, ...others.map((o) => flat(o.p, p)));
    const again = old?.key === key && flat(old.p, p) < 2.5;
    const seesPlace = lineOfSight([p[0], p[1] + EYE, p[2]], [at[0], at[1] + 0.8, at[2]]);
    const score = apart + (seesPlace ? 4 : 0) - (again ? 8 : 0) - (old?.key === key ? flat(b.p, p) * 0.3 : 0) + Math.random() * 2;
    if (score > bestScore) { bestScore = score; best = p; }
  }
  const p = best || at.slice();
  b.bot.path = null;
  return (b.bot.watch = { key, p, looks: looksFrom(p, ways), yaw: b.yaw, next: 0, came: 0, until: 0, since: now, last: now });
}

// Where to look now: at a noise or the last place an enemy was seen, otherwise at the direction that
// nobody has watched for longest, so that two guards do not stare the same way
function lookAround(b, w, now) {
  const B = b.bot, dt = Math.min(0.1, (now - w.last) / 1000);
  w.last = now;
  let to;
  if (B.lastSeen && now - B.lastSeenAt < 2500 && flat(B.lastSeen, b.p) > 0.5) { to = yawTo(b.p, B.lastSeen); w.next = Math.min(w.next, now + 600); } else {
    if (now >= w.next) {
      const others = mates(b, w.key).filter((o) => o.came);
      const score = (l) => Math.min(12000, now - l.at) - (l === w.now ? 1e6 : 0) - (others.some((o) => o.now && Math.abs(wrap(o.now.yaw - l.yaw)) < 0.7) ? 1500 : 0) + Math.random() * 800;
      let pick = w.looks[0], top = -Infinity;
      for (const l of w.looks) { const s = score(l); if (s > top) { top = s; pick = l; } }
      w.now = pick; pick.at = now;
      w.next = now + 1100 + Math.random() * 1200;
    }
    to = w.now.yaw + Math.sin(now / 700 + b.id) * 0.12;
  }
  const d = wrap(to - w.yaw), step = TURN * dt;
  w.yaw = wrap(w.yaw + Math.max(-step, Math.min(step, d)));
  return w.yaw;
}

// Choosing a spot takes a few milliseconds, so only one bot does it in a tick; the rest wait for theirs
let choseAt = 0;
function goal(b, key, at, r, now) {
  let w = b.bot.watch;
  if (choseAt === now) return w?.key === key ? { p: w.p, near: 1, look: w.came ? w.yaw : undefined } : { p: b.p, near: 1 };
  if (!w || w.key !== key) w = settle(b, key, at, r, now);
  const there = flat(b.p, w.p) <= 1 && Math.abs(b.p[1] - w.p[1]) <= 1.2;
  if (there && !w.came) { w.came = now; w.until = now + 6000 + Math.random() * 5000; w.yaw = b.yaw; w.last = now; }
  if (w.came && now >= w.until) {
    // one at a time, so that somebody is always watching while another walks
    if (mates(b, key).some((o) => !o.came && now - o.since < 5000)) w.until = now + 1500;
    else w = settle(b, key, at, r, now);
  } else if (!w.came && !b.bot.path && now - w.since > 3000 && flat(b.p, w.p) > 2.5) w = settle(b, key, at, r, now); // no way there: another spot
  return { p: w.p, near: 1, look: w.came ? lookAround(b, w, now) : undefined };
}

// Defenders: half of them to each point, and they stay with it. One is moved only when deaths leave
// the points uneven; the last one alive goes from point to point.
function siteOf(b, now) {
  const S = G.B, key = `${S.n}`;
  const team = [...players.values()].filter((q) => q.isBot && q.alive && q.team === b.team && q.bot).sort((p, q) => p.id - q.id);
  if (team.length === 1) return (S.n + Math.floor(now / 20000)) % 2;
  const n = [0, 0];
  for (const q of team) if (q.bot.siteKey === key) n[q.bot.site]++;
  if (b.bot.siteKey !== key) { b.bot.siteKey = key; b.bot.site = n[0] === n[1] ? S.n % 2 : n[0] < n[1] ? 0 : 1; } else if (n[b.bot.site] - n[1 - b.bot.site] > 1) b.bot.site = 1 - b.bot.site;
  return b.bot.site;
}
return { goal, siteOf };
}
