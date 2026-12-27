// Training (mode 'practice', played on the firing range only): the enemies are targets, soldiers who
// never shoot. Each has its own place on the map (MAP.targets) and stands there, sits there, or walks
// to and fro along a line. People cannot hurt each other here, nobody earns experience, and there is
// no round to win. A timed test («Зачёт») starts when a player steps on a marked square and counts the
// targets that player shoots before the time runs out.
import { PLAYER, PRACTICE } from '../public/map.js';
import { skinsOf } from '../public/skins.js';
import { ids } from './common.js';

const GUNS = ['rifle', 'pistol', 'shotgun', 'sniper'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// Where a target is on its walk at time `now`: { x, z, yaw }. A target without a walk stays put.
export function targetAt(spec, i, now) {
  const [x0, , z0] = spec.p, turned = spec.yaw ?? Math.PI; // by default it faces the shooter in the south
  if (!spec.to) return { x: x0, z: z0, yaw: turned };
  const [x1, z1] = spec.to, len = Math.hypot(x1 - x0, z1 - z0) || 1;
  const leg = (len / spec.speed) * 1000, wait = spec.wait || 0, t = (now + i * 1777) % (2 * (leg + wait));
  const back = t >= leg + wait;
  const k = t < leg ? t / leg : !back ? 1 : t < 2 * leg + wait ? 1 - (t - leg - wait) / leg : 0;
  const dx = (x1 - x0) * (back ? -1 : 1), dz = (z1 - z0) * (back ? -1 : 1);
  return { x: x0 + (x1 - x0) * k, z: z0 + (z1 - z0) * k, yaw: spec.face === 'move' ? Math.atan2(-dx, -dz) : turned };
}

export function installPractice(G) {
const { MAP, players, send, spawn, recordHistory } = G;
const idle = () => {};
if (!G.practice) { Object.assign(G, { practiceSetup: idle, targetArm: idle, targetTick: idle, practiceKill: idle, practiceTick: idle }); return; }
const SPECS = MAP.targets || [], PADS = MAP.drillPads || [];

// The targets come with the first player and leave with the last one (players.js removes every bot then)
function practiceSetup() {
  if ([...players.values()].some((p) => p.dummy)) return;
  SPECS.forEach((spec, i) => {
    const t = {
      id: ids.next++, ws: null, isBot: true, dummy: true, spec, n: i, name: `Мишень ${i + 1}`,
      p: spec.p.slice(), post: spec.p, c: !!spec.crouch, hist: [], yaw: Math.PI, pitch: 0, w: 'rifle',
      hp: PLAYER.maxHp, alive: false, seq: 0, rtt: 0,
      kills: 0, deaths: 0, lv: 0, lk: 0, lastFire: {}, nades: 0, sm: 0, fl: 0, na: false, fx: {}, has: null,
      team: 0, chs: [0, 1].map((s) => pick(skinsOf(s)).id), look: i % 2, wsk: {},
      bot: { diff: 'easy' },
    };
    players.set(t.id, t);
  });
}
// A target that has just appeared: on its walk where the clock says, and holding something
function targetArm(t) {
  const at = targetAt(t.spec, t.n, Date.now());
  t.p = [at.x, t.spec.p[1], at.z];
  t.yaw = at.yaw; t.c = !!t.spec.crouch;
  t.w = GUNS[t.n % GUNS.length];
  t.nades = t.sm = t.fl = 0;
}
function targetTick(t, now) {
  if (!t.alive) return;
  if (t.spec.to) {
    const at = targetAt(t.spec, t.n, now);
    t.p = [at.x, t.spec.p[1], at.z];
    t.yaw = at.yaw;
  }
  recordHistory(t, now);
}

// ---------- the timed test ----------
function practiceTick(now) {
  for (const p of players.values()) {
    if (p.isBot) continue;
    const on = p.alive && PADS.some((d) => Math.hypot(p.p[0] - d.x, p.p[2] - d.z) < PRACTICE.padR && Math.abs(p.p[1]) < 1);
    if (on && !p.onPad) { // stepping on the square starts the test (or starts it over)
      p.drill = { until: now + PRACTICE.drillMs, n: 0, heads: 0 };
      send(p.ws, { t: 'drill', ms: PRACTICE.drillMs, n: 0 });
    }
    p.onPad = on;
    if (p.drill && now >= p.drill.until) {
      send(p.ws, { t: 'drill', end: 1, n: p.drill.n, heads: p.drill.heads });
      p.drill = null;
    }
  }
}
function practiceKill(killer, victim, w, head, now) {
  const d = killer.drill;
  if (!d || !victim.dummy || killer === victim) return;
  d.n++;
  if (head && w !== 'knife') d.heads++;
  send(killer.ws, { t: 'drill', ms: Math.max(0, d.until - now), n: d.n });
}
Object.assign(G, { practiceSetup, targetArm, targetTick, practiceKill, practiceTick });
}
