// Movement and grenades. The client predicts its own player with this code and the server
// moves bots and grenades with it, so both must keep agreeing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CROUCH, PACE, loud, STEP, PAD_R, hitWorld, unstick, touchPad, stepPlayer, stepNade } from '../public/physics.js';
import { PLAYER, NADE, WEAPONS } from '../public/map.js';

const DT = 1 / 60;
const box = (minX, maxX, minY, maxY, minZ, maxZ, extra = {}) => ({ minX, maxX, minY, maxY, minZ, maxZ, ...extra });
const GROUND = box(-100, 100, -1, 0, -100, 100, { ground: true });
const man = (x = 0, y = 0, z = 0) => ({ pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, onGround: true, crouch: false });
const idle = { wx: 0, wz: 0, speed: 0, jump: false, crouch: false };
const run = (s, inp, seconds, solids) => { for (let i = 0; i < Math.round(seconds / DT); i++) stepPlayer(s, { ...idle, ...inp }, DT, solids); return s; };

test('standing still stays still', () => {
  const s = run(man(), {}, 2, [GROUND]);
  assert.deepEqual(s.pos, { x: 0, y: 0, z: 0 });
  assert.equal(s.onGround, true);
});

test('running gets up to speed and no faster', () => {
  const s = man();
  run(s, { wx: 1, speed: PLAYER.speed }, 0.1, [GROUND]);
  assert.ok(s.vel.x > 0 && s.vel.x < PLAYER.speed, 'a person needs a moment to get going');
  run(s, { wx: 1, speed: PLAYER.speed }, 3, [GROUND]);
  assert.ok(Math.abs(s.vel.x - PLAYER.speed) < 0.01);
  assert.ok(s.pos.x > PLAYER.speed * 2.5 && s.pos.x <= PLAYER.speed * 3.1 + 1e-9);
  run(s, {}, 1, [GROUND]);
  assert.ok(Math.abs(s.vel.x) < 0.01, 'and stops when the keys are let go');
});

test('the result does not depend on the frame rate much', () => {
  const at = (dt) => { const s = man(); for (let t = 0; t < 2 - 1e-9; t += dt) stepPlayer(s, { ...idle, wx: 1, speed: 6 }, dt, [GROUND]); return s.pos.x; };
  assert.ok(Math.abs(at(1 / 30) - at(1 / 144)) < 0.15);
});

test('jump: up about 1.3 m and back to the ground', () => {
  const s = man();
  let top = 0, air = 0;
  stepPlayer(s, { ...idle, jump: true }, DT, [GROUND]);
  assert.equal(s.onGround, false);
  for (let i = 0; i < 240 && !s.onGround; i++) { stepPlayer(s, idle, DT, [GROUND]); top = Math.max(top, s.pos.y); air++; }
  assert.ok(top > 1.15 && top < 1.45, `jump height ${top}`);
  assert.ok(air * DT > 0.55 && air * DT < 0.8, `time in the air ${air * DT}`);
  assert.equal(s.pos.y, 0);
  const high = man();
  stepPlayer(high, { ...idle, jump: true, jumpV: 13.5 }, DT, [GROUND]);
  let top2 = 0;
  for (let i = 0; i < 400 && !high.onGround; i++) { stepPlayer(high, idle, DT, [GROUND]); top2 = Math.max(top2, high.pos.y); }
  assert.ok(top2 > 2.5 * top, 'the jump boost lifts much higher');
});

test('walls stop a player, low steps do not', () => {
  const wall = box(2, 3, 0, 3, -5, 5);
  const s = run(man(), { wx: 1, speed: 6 }, 2, [GROUND, wall]);
  assert.ok(Math.abs(s.pos.x - (2 - PLAYER.radius)) < 0.02, `stopped at the wall (${s.pos.x})`);
  assert.equal(hitWorld([GROUND, wall], s.pos.x, s.pos.y, s.pos.z), null, 'never left inside it');
  const t = run(man(), { wx: Math.SQRT1_2, wz: Math.SQRT1_2, speed: 6 }, 1, [GROUND, wall]);
  assert.ok(t.pos.z > 2.5 && t.pos.x < 2, 'slides along it');

  const step = box(2, 6, 0, STEP - 0.05, -5, 5), kerb = box(2, 6, 0, STEP + 0.3, -5, 5);
  const up = run(man(), { wx: 1, speed: 6 }, 1, [GROUND, step]);
  assert.ok(up.pos.x > 3 && Math.abs(up.pos.y - step.maxY) < 1e-9 && up.onGround, 'walked up the step');
  const no = run(man(), { wx: 1, speed: 6 }, 1, [GROUND, kerb]);
  assert.ok(no.pos.x < 2 && no.pos.y === 0, 'too high to step on');
  const jumped = man();
  stepPlayer(jumped, { ...idle, wx: 1, speed: 6, jump: true }, DT, [GROUND, kerb]);
  jumped.pos.x = 1.2;
  run(jumped, { wx: 1, speed: 6 }, 1, [GROUND, kerb]);
  assert.ok(jumped.pos.x > 2 && Math.abs(jumped.pos.y - kerb.maxY) < 1e-9, 'but a jump gets there');
});

test('stairs: up and down without leaving the ground', () => {
  const stairs = [GROUND];
  for (let i = 0; i < 8; i++) stairs.push(box(2 + i * 0.4, 2 + (i + 1) * 0.4, 0, 0.3 * (i + 1), -2, 2));
  stairs.push(box(5.2, 12, 0, 2.4, -2, 2));
  const s = run(man(), { wx: 1, speed: 6 }, 2, stairs);
  assert.ok(Math.abs(s.pos.y - 2.4) < 1e-9 && s.pos.x > 6, `reached the top (${s.pos.x}, ${s.pos.y})`);
  let flew = 0;
  for (let i = 0; i < 900 && s.pos.x > 1; i++) { stepPlayer(s, { ...idle, wx: -1, speed: 3 }, DT, stairs); if (!s.onGround) flew++; }
  assert.ok(s.pos.y === 0 && s.pos.x <= 1, 'came back down');
  assert.equal(flew, 0, 'feet on the steps all the way down');
});

test('falling: lands on what is below, a hard landing is reported', () => {
  const roof = box(-3, 3, 0, 6, -3, 3);
  const s = man(0, 6, 0);
  run(s, { wx: 1, speed: 6 }, 3, [GROUND, roof]);
  assert.ok(s.pos.x > 3 && s.pos.y === 0 && s.onGround);
  assert.ok(s.landed > 6.5, 'the landing was felt');
  const c = man(0, 0, 0);
  c.vel.y = 30; c.onGround = false;
  run(c, {}, 0.3, [GROUND, box(-3, 3, 2.5, 3, -3, 3)]);
  assert.ok(c.pos.y + PLAYER.height <= 2.5 + 1e-9, 'the head does not go through a ceiling');
});

test('crouch: slower shape, cannot stand up under a low ceiling', () => {
  const low = box(2, 6, 1.4, 3, -5, 5);
  const blocked = run(man(), { wx: 1, speed: 6 }, 1.5, [GROUND, low]);
  assert.ok(blocked.pos.x < 2, 'standing does not fit');
  const s = run(man(), { wx: 1, speed: 3, crouch: true }, 1.5, [GROUND, low]);
  assert.ok(s.pos.x > 2.5 && s.crouch, 'crouched goes under');
  run(s, {}, 0.2, [GROUND, low]);
  assert.equal(s.crouch, true, 'stays down while something is overhead');
  s.pos.x = -2;
  run(s, {}, 0.1, [GROUND, low]);
  assert.equal(s.crouch, false, 'stands up in the open');
  assert.ok(CROUCH.height < PLAYER.height && CROUCH.eye < PLAYER.eye);
});

test('unstick: a player inside a solid is moved out the short way', () => {
  const crate = box(0, 2, 0, 2, 0, 2);
  const s = man(0.2, 0, 1);
  assert.equal(unstick(s, [GROUND, crate]), true);
  assert.equal(hitWorld([GROUND, crate], s.pos.x, s.pos.y, s.pos.z), null);
  assert.ok(s.pos.x < 0 && s.pos.z === 1, 'out through the nearest side');
  const low = man(1, 0, 1);
  unstick(low, [GROUND, box(0, 2, 0, 0.4, 0, 2)]);
  assert.equal(low.pos.y, 0.4, 'onto a low box');
  const free = man(5, 0, 5);
  assert.equal(unstick(free, [GROUND, crate]), false);
});

test('jump pad: throws to the same place every time', () => {
  const pad = { x: 0, y: 0, z: 0, v: [6, 14, 0] };
  const fly = (steer) => {
    const s = man(0.3, 0, -0.3);
    assert.equal(touchPad(s, [pad]), pad);
    assert.ok(s.fly && !s.onGround);
    for (let i = 0; i < 600 && !s.onGround; i++) stepPlayer(s, { ...idle, ...steer }, DT, [GROUND]);
    return s;
  };
  const a = fly({}), b = fly({});
  assert.deepEqual(a.pos, b.pos);
  assert.ok(a.pos.x > 6, 'carried forward');
  const c = fly({ wx: -1, speed: 6 });
  assert.ok(Math.abs(c.pos.x - a.pos.x) < 1.5, 'steering in the air changes little');
  assert.equal(touchPad(man(PAD_R + 0.5, 0, 0), [pad]), null, 'beside the pad');
  assert.equal(touchPad(man(0, 2, 0), [pad]), null, 'above the pad');
  const air = man(); air.onGround = false;
  assert.equal(touchPad(air, [pad]), null, 'only from the ground');
});

test('grenade: falls, bounces lower each time, stops at walls', () => {
  const n = { p: [0, 2, 0], v: [6, 3, 0] };
  const wall = box(8, 9, 0, 5, -5, 5);
  const tops = [];
  let prevVy = n.v[1], hardest = 0;
  for (let i = 0; i < 600; i++) {
    const hit = stepNade(n, DT, [GROUND, wall]);
    hardest = Math.max(hardest, hit);
    if (prevVy > 0 && n.v[1] <= 0) tops.push(n.p[1]);
    prevVy = n.v[1];
    assert.ok(n.p[1] >= NADE.radius - 1e-6, 'never under the ground');
    assert.ok(n.p[0] <= 8 - NADE.radius + 1e-6, 'never through the wall');
  }
  assert.ok(tops.length >= 3, 'it bounced');
  for (let i = 1; i < tops.length; i++) assert.ok(tops[i] <= tops[i - 1] + 1e-9, 'each bounce is lower');
  assert.ok(hardest > 5, 'the first hit is loud');
  assert.ok(Math.hypot(n.v[0], n.v[2]) < 0.05 && n.p[1] < 0.3, 'and it comes to rest');
});

test('pace: a run is heard, the walk and the crouch are silent, with any weapon', () => {
  assert.ok(CROUCH.speedMul < PACE.walk && PACE.walk < PACE.run);
  for (const [id, def] of Object.entries(WEAPONS)) {
    const base = PLAYER.speed * def.speedMul;
    assert.equal(loud(base * PACE.run, id), true, `${id}: running`);
    assert.equal(loud(base * PACE.run * 0.92, id), true, `${id}: running sideways`);
    assert.equal(loud(base * PACE.walk * 1.1, id), false, `${id}: walking`);
    assert.equal(loud(base * PACE.run, id, true), false, `${id}: crouched`);
    assert.equal(loud(0, id), false, `${id}: standing`);
  }
});

test('a jump under a ceiling made of two boxes ends under the lower one, not inside it', () => {
  const roof = [{ minX: -5, maxX: 5, minY: 3, maxY: 3.2, minZ: -5, maxZ: 5 }, { minX: -5, maxX: 5, minY: 2.94, maxY: 3, minZ: -5, maxZ: 5 }];
  const counter = { minX: -5, maxX: 5, minY: 0, maxY: 0.95, minZ: -5, maxZ: 5 };
  for (const hz of [30, 60, 144]) {
    const s = man(); s.pos.y = 0.95;
    stepPlayer(s, { wx: 0, wz: 0, speed: 0, jump: true }, 1 / hz, [...roof, counter, GROUND]);
    for (let i = 0; i < hz; i++) {
      stepPlayer(s, { wx: 0, wz: 0, speed: 0 }, 1 / hz, [...roof, counter, GROUND]);
      assert.ok(s.pos.y + PLAYER.height <= 2.94, `${hz} Hz: the head is at ${(s.pos.y + PLAYER.height).toFixed(3)}`);
      assert.ok(Math.abs(s.pos.x) < 1e-9 && Math.abs(s.pos.z) < 1e-9, 'and nobody is thrown sideways');
    }
  }
});
