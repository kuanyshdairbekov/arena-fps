// The server's check of where a player says they are (guard.js).
// Honest play must never be refused: a simulated player moves with the game's own physics and
// reports its position over a network that jitters and stalls. Cheats must be refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, PLAYER, WEAPONS, BOOST, leafBox, liftBox, liftTop, liftTrip } from '../public/map.js';
import { stepPlayer, touchPad, hitWorld, PACE, CROUCH } from '../public/physics.js';
import { createMoveCheck, createGate } from '../guard.js';

const r2 = (v) => Math.round(v * 100) / 100;
const FAST = Math.max(...Object.values(WEAPONS).map((w) => w.speedMul || 1));
const MINUTES = Number(process.env.GUARD_MINUTES) || 6; // of play per map; more finds rarer cases

function world(MAP) {
  const doors = MAP.doors.flatMap((d) => d.leaves.map((l) => leafBox(l, false)));
  const LIFTS = MAP.lifts || [], liftBoxes = LIFTS.map(liftBox);
  const solids = MAP.boxes.concat(doors, liftBoxes);
  return { LIFTS, liftBoxes, solids, moves: createMoveCheck(MAP, MAP.boxes.concat(doors), LIFTS) };
}

for (const [id, MAP] of Object.entries(MAPS)) {
  test(`${id}: honest play on a bad network is never refused`, () => {
    let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const { LIFTS, liftBoxes, solids, moves } = world(MAP);
    const liftStart = LIFTS.map(() => 0);
    const boosts = new Set(MAP.pickups.map((k) => k.type)); // only the boosts that lie on this map
    const free = MAP.spawns.filter((s) => !hitWorld(solids, s[0], s[1], s[2]));
    const spawnPoint = () => free[Math.floor(rnd() * free.length)];

    let now = 1e6, sent = 0, pads = 0, rides = 0, lives = 0;
    const sights = LIFTS.map((l) => ({ x: l.x, y: l.y0, z: l.z, r: l.half + 0.9 })).concat((MAP.pads || []).map((d) => ({ x: d.x, y: d.y, z: d.z, r: 1.3 }))); // lifts first: there are fewer lives than sights on some maps
    const srv = { p: spawnPoint().slice(), fx: {} };
    const me = { pos: { x: srv.p[0], y: srv.p[1], z: srv.p[2] }, vel: { x: 0, y: 0, z: 0 }, onGround: true, crouch: false };
    moves.reset(srv, now);
    const queue = []; // [arrives at, position, crouched, sent at]
    const HANDS = Object.keys(WEAPONS); let w = 'rifle'; // what is in hand: it sets the pace, and the server hears of a switch late
    let yaw = 0, walk = true, sprint = true, crouch = false, hop = false, nextChoice = 0, lastSend = 0, stallUntil = 0, respawnAt = now + 45000;
    const DT = 1000 / 60;
    for (let f = 0; f < MINUTES * 3600; f++) {
      now += DT;
      // the player's device: lifts, then the same step the game runs
      LIFTS.forEach((l, i) => {
        if (liftStart[i] && now - liftStart[i] > liftTrip(l)) liftStart[i] = 0;
        const top = liftTop(l, liftStart[i] ? now - liftStart[i] : -1), was = liftBoxes[i].maxY;
        if (top > was && Math.abs(me.pos.x - l.x) < l.half + 0.3 && Math.abs(me.pos.z - l.z) < l.half + 0.3 && Math.abs(me.pos.y - was) < 0.3) me.pos.y = top;
        liftBoxes[i].maxY = top;
        if (!liftStart[i] && Math.abs(me.pos.x - l.x) < l.half - 0.1 && Math.abs(me.pos.z - l.z) < l.half - 0.1 && Math.abs(me.pos.y - l.y0) < 0.35) { liftStart[i] = now; rides++; }
      });
      if (now >= nextChoice) {
        nextChoice = now + 200 + rnd() * 2500;
        if (f % 5 < 2) w = HANDS[f % HANDS.length];
        yaw = rnd() * Math.PI * 2; walk = rnd() < 0.9; sprint = rnd() < 0.7; crouch = rnd() < 0.1; hop = rnd() < 0.15; // hop: the jump key held down
        if (boosts.has('haste') && rnd() < 0.08) srv.fx.haste = now + 20000;
        if (boosts.has('jump') && rnd() < 0.08) srv.fx.jump = now + 25000;
      }
      const speed = PLAYER.speed * WEAPONS[w].speedMul * (crouch ? CROUCH.speedMul : sprint ? PACE.run : PACE.walk) * (srv.fx.haste > now ? BOOST.speed : 1);
      if (touchPad(me, MAP.pads)) pads++;
      stepPlayer(me, { wx: walk ? Math.sin(yaw) : 0, wz: walk ? Math.cos(yaw) : 0, speed, jump: hop || rnd() < 0.03, crouch, jumpV: srv.fx.jump > now ? BOOST.jump : 0 }, DT / 1000, solids);
      if (me.pos.y < -30) { const s = MAP.spawns[0]; me.pos = { x: s[0], y: s[1], z: s[2] }; me.vel = { x: 0, y: 0, z: 0 }; }
      if (now >= respawnAt) { // a respawn now and then, so the walk sees the whole map
        respawnAt = now + 45000; queue.length = 0;
        // every other time next to a jump pad or a lift: with a heavy gun the walk is too slow to find them by chance
        const d = ++lives % 2 === 0 && sights.length ? sights[(lives / 2) % sights.length] : null;
        srv.p = (d && [[d.r, 0], [-d.r, 0], [0, d.r], [0, -d.r]].map(([dx, dz]) => [d.x + dx, d.y, d.z + dz]).find((q) => !hitWorld(solids, q[0], q[1], q[2]))) || spawnPoint().slice(); srv.fx = {}; moves.reset(srv, now);
        me.pos = { x: srv.p[0], y: srv.p[1], z: srv.p[2] }; me.vel = { x: 0, y: 0, z: 0 }; me.fly = false;
        if (d) { yaw = Math.atan2(d.x - srv.p[0], d.z - srv.p[2]); walk = true; crouch = false; hop = false; nextChoice = now + 1500; } // and walks onto it
      }
      // the network: 40 to 160 ms, and every so often nothing gets through for up to 1.2 s
      if (now - lastSend >= 33) {
        lastSend = now;
        if (now > stallUntil && rnd() < 0.002) stallUntil = now + 200 + rnd() * 1000;
        const arrive = Math.max(now + 40 + rnd() * 120, stallUntil, queue.length ? queue[queue.length - 1][0] : 0);
        queue.push([arrive, [r2(me.pos.x), r2(me.pos.y), r2(me.pos.z)], me.crouch, now, w]);
      }
      while (queue.length && queue[0][0] <= now) {
        const [, p, c, at, hand] = queue.shift();
        sent++;
        assert.ok(moves.accept(srv, p, c, now), `refused ${JSON.stringify(srv.p)} -> ${JSON.stringify(p)}, ${Math.round(now - at)} ms late, after ${sent} positions`);
        srv.p = p; srv.w = hand; // as the server does: the position first, then the weapon of the same message
      }
    }
    if (MAP.pads?.length) assert.ok(pads > 0, 'the walk used a jump pad');
    if (LIFTS.length) assert.ok(rides > 0, 'the walk rode a lift');
  });
}

for (const [id, MAP] of Object.entries(MAPS)) {
  test(`${id}: cheats are refused`, () => {
    const { moves, solids } = world(MAP);
    const s0 = MAP.spawns.find((s) => !hitWorld(solids, s[0], s[1], s[2]));
    const T = 5e6;
    const fresh = () => { const p = { p: s0.slice(), fx: {} }; moves.reset(p, T); return p; };
    // tries to go by `step` every 33 ms for 10 s and tells how far it really got
    const push = (step, w) => {
      const p = fresh(); p.w = w;
      for (let i = 1; i <= 300; i++) { const q = p.p.map((v, k) => r2(v + step[k])); if (moves.accept(p, q, false, T + i * 33)) p.p = q; }
      return p.p.map((v, k) => v - s0[k]);
    };

    assert.equal(moves.accept(fresh(), [s0[0] + 20, s0[1], s0[2] + 20], false, T + 33), false, 'a jump across the map');
    assert.equal(moves.accept(fresh(), [MAP.bounds.maxX + 9, s0[1], s0[2]], false, T + 9000), false, 'out of the map');
    assert.equal(moves.accept(fresh(), [s0[0], s0[1] + 5, s0[2]], false, T + 33), false, 'straight up');
    assert.equal(moves.accept(fresh(), [NaN, 0, 0], false, T + 33), false);

    const up = push([0, 0.2, 0]);
    assert.ok(up[1] < 3, `flying up got ${up[1].toFixed(1)} m high`);

    const p = fresh(); let held = 0;
    for (let i = 1; i <= 300; i++) if (moves.accept(p, [s0[0], s0[1] + 1.2, s0[2]], false, T + i * 33)) held++;
    assert.ok(held < 80, `hovering lasted ${(held * 0.033).toFixed(1)} s`);

    // running three times too fast, in whichever direction is open: no faster than a sprint in the end
    const far = Math.max(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => Math.hypot(...push([dx * 0.6, 0, dz * 0.6]))));
    const sprint = PLAYER.speed * FAST * PACE.run;
    assert.ok(far / 10 < sprint * 1.4, `got ${(far / 10).toFixed(1)} m/s, a sprint is ${sprint.toFixed(1)}`);

    // with a sniper rifle in hand, running at the pace of a knife: held to the pace of the rifle
    const pace = (w) => PLAYER.speed * WEAPONS[w].speedMul * 1.45;
    const slow = Math.max(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => Math.hypot(...push([dx * pace('knife') * 0.033, 0, dz * pace('knife') * 0.033], 'sniper'))));
    if (far > 60) assert.ok(slow / 10 < pace('knife') * 0.93, `a sniper rifle ran at ${(slow / 10).toFixed(1)} m/s, a knife does ${pace('knife').toFixed(1)}`);

    // through the nearest wall that is thick enough to stand behind
    const wall = MAP.boxes.find((b) => b.maxY - b.minY > 2.5 && b.minY < 0.5 && b.maxX - b.minX > 3 && b.maxZ - b.minZ > 0.15 && b.maxZ - b.minZ < 1);
    if (wall) {
      const x = (wall.minX + wall.maxX) / 2, y = Math.max(0, wall.minY), a = { p: [x, y, wall.minZ - 0.5], fx: {} };
      moves.reset(a, T);
      assert.equal(moves.accept(a, [x, y, wall.maxZ + 0.5], false, T + 500), false, 'through a wall');
      assert.equal(moves.accept(a, [x, y, (wall.minZ + wall.maxZ) / 2], false, T + 500), false, 'into a wall');
    }
  });
}

test('a device that keeps insisting is corrected, then sent to a spawn point', () => {
  const MAP = MAPS.villa, { moves } = world(MAP);
  const p = { p: MAP.spawns[0].slice(), fx: {} };
  let now = 1e6, fixes = 0, lost = 0;
  moves.reset(p, now);
  const away = [p.p[0] + 30, p.p[1], p.p[2]];
  for (let i = 0; i < 300; i++) {
    now += 33;
    assert.equal(moves.accept(p, away, false, now), false);
    const fix = moves.refused(p, now);
    if (fix) { fixes++; if (fix.lost) lost++; fix.done(); }
  }
  assert.ok(fixes >= 8 && fixes <= 11, `one correction a second (${fixes} in 10 s)`);
  assert.ok(lost >= 1, 'and a spawn point when that does not help');
});

test('flooding: a normal client is never held back, a flood is', () => {
  const gate = createGate();
  let now = 1e6, ok = 0;
  for (let i = 0; i < 40 * 60; i++) { now += 25; if (gate.take(now)) ok++; } // 40 messages a second for a minute
  assert.equal(ok, 40 * 60);
  for (let i = 0; i < 300; i++) gate.take(now); // five seconds of network stall arrive at once
  ok = 0;
  for (let i = 0; i < 10000; i++) if (gate.take(now)) ok++;
  assert.ok(ok < 500, 'a flood is dropped');
  assert.equal(gate.gone, true, 'and the connection is closed');
});
