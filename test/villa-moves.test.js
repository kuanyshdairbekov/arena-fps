// The ways around that take more than walking: a jump with the legs pulled up, the Villa's windows,
// the ladder to the bedroom, the roof of the hen house. Each is played with the game's own movement
// at several frame rates, and the server's movement check (guard.js) must take every step of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, PLAYER, WEAPONS, COOP, WINDOW, BOMB_SITES, leafBox } from '../public/map.js';
import { stepPlayer, hitWorld, TUCK, LADDER, PACE } from '../public/physics.js';
import { createMoveCheck } from '../guard.js';

const RATES = [30, 60, 144];
const V = MAPS.villa, F2 = 3.8;
const pace = (w) => PLAYER.speed * WEAPONS[w].speedMul * PACE.run; // an ordinary run
const man = (x, y, z) => ({ pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, onGround: true, crouch: false });
const box = (minX, maxX, minY, maxY, minZ, maxZ, extra = {}) => ({ minX, maxX, minY, maxY, minZ, maxZ, ...extra });

// One honest player on the Villa whose every position is shown to the server's check
function player(x, y, z, w = 'rifle') {
  const doors = V.doors.flatMap((d) => d.leaves.map((l) => leafBox(l, false)));
  const solids = V.boxes.concat(doors), moves = createMoveCheck(V, solids);
  const s = man(x, y, z), srv = { p: [x, y, z], fx: {}, w };
  let now = 1e6, refused = 0, sentAt = 0;
  moves.reset(srv, now);
  const step = (inp, dt) => {
    stepPlayer(s, { wx: 0, wz: 0, speed: 0, jump: false, crouch: false, ...inp }, dt, solids);
    now += dt * 1000;
    if (now - sentAt < 33) return;
    sentAt = now;
    const q = [s.pos.x, s.pos.y, s.pos.z];
    if (moves.accept(srv, q, s.crouch, now)) srv.p = q; else refused++;
  };
  // walk towards a point; jumpAt(s): press jump once when it says so; crouchAfter: seconds after the jump
  const go = (to, dt, { speed = pace(w), jumpAt, crouchAfter = Infinity, sneak = false, until = 4 } = {}) => {
    let jt = -1;
    for (let t = 0; t < until; t += dt) {
      const dx = to[0] - s.pos.x, dz = to[1] - s.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.1 && s.onGround) break;
      const jump = jt < 0 && s.onGround && !!jumpAt && jumpAt(s); if (jump) jt = t;
      step({ wx: dx / (d || 1), wz: dz / (d || 1), speed: Math.min(speed, d * 8 + 0.5), jump, crouch: jt >= 0 && t - jt > crouchAfter && t - jt < crouchAfter + 0.8, sneak }, dt);
    }
  };
  return { s, go, step, get refused() { return refused; } };
}

test('a jump is as high at any frame rate, and a crouch in the air gets onto a higher edge', () => {
  const ground = box(-50, 50, -1, 0, -50, 50, { ground: true });
  for (const hz of RATES) {
    const dt = 1 / hz;
    const top = man(0, 0, 0); let apex = 0;
    stepPlayer(top, { wx: 0, wz: 0, speed: 0, jump: true }, dt, [ground]);
    for (let i = 0; i < hz; i++) { apex = Math.max(apex, top.pos.y); stepPlayer(top, { wx: 0, wz: 0, speed: 0 }, dt, [ground]); }
    assert.ok(Math.abs(apex - 8 * 8 / 48) < 0.02, `${hz} Hz: the top of a jump is ${apex.toFixed(3)} m`);
    const onto = (H, crouch) => {
      for (let d = 0.4; d < 2.2; d += 0.2) {
        const s = man(-3, 0, 0), solids = [box(2, 6, 0, H, -2, 2), ground]; let jt = -1;
        for (let t = 0; t < 2.5; t += dt) {
          const jump = jt < 0 && s.pos.x > 2 - PLAYER.radius - d; if (jump) jt = t;
          stepPlayer(s, { wx: 1, wz: 0, speed: pace('rifle'), jump, crouch: crouch && jt >= 0 && t - jt > 0.1 && t - jt < 0.9 }, dt, solids);
          if (s.onGround && s.pos.y > H - 0.01) return true;
        }
      }
      return false;
    };
    assert.ok(onto(1.25, false) && !onto(1.4, false), `${hz} Hz: a plain jump`);
    assert.ok(onto(1.5, true) && onto(1.6, true), `${hz} Hz: with the legs up, a crate`);
    assert.ok(!onto(8 * 8 / 48 + TUCK + 0.07, true), `${hz} Hz: and no higher than that`);
  }
});

test('villa: into a window with a jump and a crouch, out of it with a running jump', () => {
  const front = -6 + 0.2; // the outer face of the front wall
  for (const hz of RATES) for (const w of ['rifle', 'sniper', 'knife']) {
    const dt = 1 / hz, at = `${hz} Hz, ${w}`;
    const tryIn = (crouch, d) => { const p = player(-8.5, 0, 1, w); p.go([-8.5, -10], dt, { jumpAt: (s) => s.pos.z < front + PLAYER.radius + d, crouchAfter: crouch ? 0.08 : Infinity, until: 3 }); return p; };
    for (const d of [1, 1.5, 2]) { const p = tryIn(true, d); assert.ok(p.s.pos.z < -6.6, `${at}: jump and crouch from ${d} m did not get in`); assert.equal(p.refused, 0, `${at}: the server refused the way in`); }
    for (const d of [0.6, 1, 1.5, 2, 2.6]) assert.ok(tryIn(false, d).s.pos.z > -5.5, `${at}: got in without a crouch`);
    const tryOut = (d) => { const p = player(-7.6, 0, -11, w); p.go([-7.6, 0], dt, { jumpAt: d && ((s) => s.pos.z > -6.2 - PLAYER.radius - d), until: 3 }); return p; };
    for (const d of [1, 1.4]) { const p = tryOut(d); assert.ok(p.s.pos.z > -5, `${at}: a running jump from ${d} m did not get out`); assert.equal(p.refused, 0, `${at}: the server refused the way out`); assert.equal(p.s.crouch, false, 'stands up again outside'); }
    assert.ok(tryOut(0).s.pos.z < -6.5, `${at}: walked out through a window`);
  }
  // every window, and nothing else, has the beam that lets a jumper out
  const beams = V.boxes.filter((b) => b.leap);
  assert.ok(beams.length >= 9);
  for (const b of beams) assert.ok(Math.abs(b.minY % F2 - (WINDOW.sill + WINDOW.h)) < 0.01 || Math.abs(b.minY - (WINDOW.sill + WINDOW.h)) < 0.01, `a beam at ${b.minY}`);
  for (const [id, M] of Object.entries(MAPS)) if (id !== 'villa') assert.ok(!M.boxes.some((b) => b.leap || b.ladder), `${id}: only the Villa has these`);
});

test('villa: the ladder leads into the bedroom, loudly or slowly', () => {
  const lad = V.boxes.find((b) => b.ladder);
  assert.ok(lad && lad.maxY === F2 + WINDOW.sill);
  const z = (lad.minZ + lad.maxZ) / 2;
  for (const hz of RATES) {
    const dt = 1 / hz, times = [];
    for (const sneak of [false, true]) {
      const p = player(17, 0, z); let t = 0, top = 0;
      for (; t < 9 && !(p.s.onGround && p.s.pos.x < 13.4); t += dt) { p.step({ wx: -1, speed: pace('rifle'), sneak }, dt); top = Math.max(top, p.s.pos.y); }
      assert.ok(p.s.pos.x < 13.4 && p.s.pos.y >= F2 - 0.01, `${hz} Hz: ended at ${p.s.pos.x.toFixed(1)}, ${p.s.pos.y.toFixed(1)}`);
      assert.ok(top < lad.maxY + 0.2, 'no higher than the sill');
      assert.equal(p.refused, 0, `${hz} Hz: the server refused the climb`);
      times.push(t);
    }
    assert.ok(times[1] > times[0] + 1, 'climbing quietly takes longer');
    assert.ok(times[0] < 4);
    // hanging on it, going down with crouch, letting go by stepping away
    const p = player(lad.maxX + PLAYER.radius + 0.02, 0, z);
    for (let t = 0; t < 0.6; t += dt) p.step({ wx: -1, speed: pace('rifle') }, dt);
    const up = p.s.pos.y; assert.ok(up > 1.2);
    for (let t = 0; t < 0.5; t += dt) p.step({}, dt);
    assert.ok(Math.abs(p.s.pos.y - up) < 0.01 && p.s.climb, 'hangs');
    for (let t = 0; t < 0.25; t += dt) p.step({ crouch: true }, dt);
    assert.ok(p.s.pos.y < up - 0.5, 'goes down');
    for (let t = 0; t < 1; t += dt) p.step({ wx: 1, speed: pace('rifle') }, dt);
    assert.ok(p.s.onGround && p.s.pos.y === 0 && p.s.pos.x > 15 && p.refused === 0);
    assert.ok(LADDER.sneak < LADDER.speed);
  }
});

test('villa: hedge, wall, a running jump: the roof of the hen house, and cover behind its ridge', () => {
  const wall = V.boxes.find((b) => b.minX === -37.35 && b.maxY === 2.2), hedge = V.boxes.find((b) => b.maxY === 1.1 && b.minX === wall.maxX);
  assert.ok(wall && hedge);
  const xw = (wall.minX + wall.maxX) / 2, xc = (COOP.x0 + COOP.x1) / 2;
  for (const hz of RATES) for (const w of ['rifle', 'sniper', 'knife']) {
    const dt = 1 / hz, at = `${hz} Hz, ${w}`, p = player(-34.5, 0, 27.3, w);
    p.go([hedge.maxX - 0.45, 27.3], dt, { jumpAt: (s) => s.pos.x < hedge.maxX + PLAYER.radius + 0.6 });
    assert.equal(p.s.pos.y, 1.1, `${at}: onto the hedge`);
    p.go([xw, 28], dt, { jumpAt: () => true });
    assert.equal(p.s.pos.y, 2.2, `${at}: onto the wall`);
    p.go([xw, 29.4], dt);
    p.go([xw, COOP.z1 + 0.9], dt, { jumpAt: (s) => s.pos.z < wall.minZ + 0.1 });
    assert.ok(Math.abs(p.s.pos.y - 2.7) < 0.01, `${at}: the running jump ended at ${p.s.pos.y.toFixed(2)}`);
    p.go([xc + 1.6, COOP.z1 + 0.9], dt); p.go([xc + 1.6, COOP.z1 - 1], dt); p.go([xc, COOP.z1 - 1.5], dt);
    assert.equal(p.s.pos.y, COOP.ridge, `${at}: up to the ridge`);
    p.go([COOP.x0 + 0.2, 18], dt);
    assert.equal(p.s.pos.y, COOP.eave + 0.4, `${at}: down the far slope`);
    assert.equal(p.refused, 0, `${at}: the server refused part of the way`);
  }
  // a standing jump from the end of the wall falls short (a run is needed)
  const q = player(xw, 2.2, wall.minZ + 0.2, 'rifle');
  q.go([xw, COOP.z1 + 0.9], 1 / 60, { jumpAt: () => true });
  assert.equal(q.s.pos.y, 0);
  // crouched on the lowest strip of the far slope, the ridge is above the head
  assert.ok(COOP.ridge - COOP.eave >= 1.2);
  // inside: the window is for a standing shooter, a crouched one is below it
  assert.ok(COOP.win[2] > 1.0 && COOP.win[2] < PLAYER.eye - 0.3 && COOP.win[3] > PLAYER.eye + 0.2);
  assert.ok(!hitWorld(V.boxes, xc, 0, (COOP.z0 + COOP.z1) / 2), 'room to stand inside');
});

test('villa: both bomb points are inside the mansion', () => {
  for (const [x, y, z] of BOMB_SITES.villa.sites) assert.ok(y === 0 && Math.abs(x) < 13.8 && z > -25.8 && z < -6.2);
});
