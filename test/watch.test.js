// Bots guarding a place in «Бомба»: they stand where they can walk to, look all round, move from
// spot to spot, and the defenders share the two points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, BOMB_SITES } from '../public/map.js';
import { hitWorld } from '../public/physics.js';
import { navFor } from '../nav-cache.js';
import { installWatch } from '../server/watch.js';

function side(mapId, n) {
  const { nav, ROAM } = navFor(mapId), boxes = MAPS[mapId].boxes;
  const lineOfSight = (a, b) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), k = Math.ceil(d / 0.25);
    for (let i = 1; i < k; i++) { const p = a.map((v, j) => v + (b[j] - v) * i / k); if (boxes.some((x) => p[0] > x.minX && p[0] < x.maxX && p[1] > x.minY && p[1] < x.maxY && p[2] > x.minZ && p[2] < x.maxZ)) return false; }
    return true;
  };
  const G = { nav, ROAM, players: new Map(), lineOfSight, B: { n: 1 } };
  // ids two apart, as bots get them when they join the two sides in turn
  const bots = Array.from({ length: n }, (_, i) => ({ id: 2 + i * 2, isBot: true, alive: true, team: 1, yaw: 0, p: BOMB_SITES[mapId].sites[0].slice(0, 3), bot: { path: null } }));
  for (const b of bots) G.players.set(b.id, b);
  return { G, bots, watch: installWatch(G), nav };
}

test('defenders share the two points and are moved only when the points become uneven', () => {
  const { bots, watch } = side('metro', 4);
  const where = () => bots.filter((b) => b.alive).map((b) => watch.siteOf(b, 1000));
  const first = where();
  assert.deepEqual(first.slice().sort(), [0, 0, 1, 1]);
  assert.deepEqual(where(), first, 'nobody changes places without a reason');
  const [a, b] = bots.filter((_, i) => first[i] === 0);
  a.alive = b.alive = false;
  where();
  assert.deepEqual(where().sort(), [0, 1], 'an empty point gets one of those left');
});

for (const mapId of Object.keys(BOMB_SITES)) {
  test(`map ${mapId}: guards look all round and change spots, always ones they can walk to`, () => {
    const { bots, watch, nav } = side(mapId, 2), b = bots[0], base = nav.nearest(MAPS[mapId].teamSpawns[1][0]);
    for (const site of BOMB_SITES[mapId].sites) {
      const at = site.slice(0, 3), spots = new Set(), seen = new Set();
      let now = 1e6;
      for (let i = 0; i < 1200; i++, now += 50) { // a minute
        const g = watch.goal(b, `t${at}`, at, 9, now);
        if (g.p !== b.p && !spots.has(g.p.join())) {
          spots.add(g.p.join());
          assert.ok(!hitWorld(MAPS[mapId].boxes, ...g.p), 'room to stand');
          assert.ok(nav.path(base, nav.nearest(g.p))?.length, `no way from the base to ${g.p}`);
        }
        b.p = g.p.slice(); // walks there at once
        if (g.look !== undefined) seen.add(Math.round(g.look / (Math.PI / 4)) & 7);
      }
      assert.ok(spots.size >= 3, `stood in ${spots.size} places in a minute`);
      assert.ok(seen.size >= 6, `looked ${seen.size} of 8 ways`);
    }
  });
}

test('a noise behind makes a guard turn round', () => {
  const { bots, watch } = side('desert', 1), b = bots[0], at = BOMB_SITES.desert.sites[0];
  let now = 1e6, g;
  for (let i = 0; i < 40; i++, now += 50) { g = watch.goal(b, 'n', at, 9, now); b.p = g.p.slice(); }
  const back = g.look + Math.PI;
  b.bot.lastSeen = [b.p[0] - Math.sin(back) * 5, b.p[1], b.p[2] - Math.cos(back) * 5];
  b.bot.lastSeenAt = now;
  for (let i = 0; i < 24; i++, now += 50) g = watch.goal(b, 'n', at, 9, now);
  assert.ok(Math.abs(Math.atan2(Math.sin(g.look - back), Math.cos(g.look - back))) < 0.2);
});
