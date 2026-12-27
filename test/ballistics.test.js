// How bullets fly: recoil, spread, what they hit and how much damage they do.
// The server decides every shot with this code, so a slip here changes every fight.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  heatNow, punchOf, coneOf, shotSeed, shotDirs, dirOf, anglesOf, raySlab, traceWorld,
  hitBody, bulletDamage, PIERCE_DMG, ZONE_MUL, MAX_HEAT, WEAPONS,
} from '../public/ballistics.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const GUNS = Object.entries(WEAPONS).filter(([, d]) => d.type === 'gun');
const box = (minX, maxX, minY, maxY, minZ, maxZ, extra = {}) => ({ minX, maxX, minY, maxY, minZ, maxZ, ...extra });

test('heat: held while firing, gone after a rest', () => {
  const def = WEAPONS.rifle;
  assert.equal(heatNow(def, 0, 0, 99999), 0);
  assert.equal(heatNow(def, 10, 1000, 1000 + def.fireMs), 10, 'the next shot of a spray still has all the heat');
  const later = heatNow(def, 10, 1000, 1600);
  assert.ok(later > 0 && later < 10, 'cooling after the hold');
  assert.equal(heatNow(def, MAX_HEAT, 1000, 20000), 0);
});

test('recoil: the same pattern every time, climbing upwards', () => {
  for (const [id, def] of GUNS) {
    assert.deepEqual(punchOf(def, 0), [0, 0], id);
    assert.deepEqual(punchOf(def, 7), punchOf(def, 7), id);
    let last = 0;
    for (let h = 1; h <= MAX_HEAT; h++) {
      const [yaw, pitch] = punchOf(def, h);
      assert.ok(Number.isFinite(yaw) && Number.isFinite(pitch), id);
      assert.ok(pitch >= last, `${id}: the muzzle never climbs back down during a spray`);
      assert.ok(pitch <= def.rise + 1e-9, `${id}: the climb stays under its limit`);
      last = pitch;
    }
  }
  const def = WEAPONS.rifle;
  // the automatic rifle: two bullets on the spot, then the spray leaves it and has to be held down
  assert.deepEqual(punchOf(def, 1), [0, 0], 'the second bullet goes where the first went');
  assert.equal(coneOf(def, { speed: 0, heat: 1 }), coneOf(def, { speed: 0 }), 'and scatters no more than it');
  assert.ok(punchOf(def, 2)[1] > 0.01, 'the third bullet already climbs');
  assert.ok(punchOf(def, 9)[1] > 0.07, 'ten bullets in, the spray is well above the sight');
  assert.ok(Math.max(...[...Array(20)].map((_, h) => Math.abs(punchOf(def, h + 4)[0]))) > 0.02, 'and wanders sideways');
  assert.ok(coneOf(def, { speed: 0, heat: 8 }) > coneOf(def, { speed: 0 }) * 1.5, 'and scatters');
  assert.ok(punchOf(def, 10, { ads: true })[1] < punchOf(def, 10)[1], 'aiming down the sights tames the recoil');
  assert.ok(punchOf(def, 10, { crouch: true })[1] < punchOf(def, 10)[1], 'so does crouching');
});

test('spread: aiming and crouching tighten it, moving, jumping and spraying widen it', () => {
  for (const [id, def] of GUNS) {
    const still = coneOf(def, { speed: 0 });
    assert.ok(still >= 0, id);
    assert.ok(coneOf(def, { speed: 0, ads: true }) <= still, `${id} ads`);
    assert.ok(coneOf(def, { speed: 6 }) > still, `${id} moving`);
    assert.ok(coneOf(def, { speed: 0, air: true }) > still, `${id} in the air`);
    assert.ok(coneOf(def, { speed: 7, air: true }) >= Math.max(0.06, coneOf(def, { speed: 7 }) * 1.5), `${id}: a jump scatters far more than a run`);
    assert.equal(coneOf(def, { speed: 0, air: true, crouch: true }), coneOf(def, { speed: 0, air: true }), `${id}: crouching in the air does not help`);
    assert.ok(coneOf(def, { speed: 0, crouch: true }) <= still, `${id} crouched`);
    assert.ok(coneOf(def, { speed: 0, heat: 50 }) === coneOf(def, { speed: 0, heat: 12 }), `${id}: bloom stops growing`);
  }
  near(coneOf(WEAPONS.sniper, { speed: 0, ads: true }), 0);
});

test('directions and angles turn into each other', () => {
  for (const [yaw, pitch] of [[0, 0], [1, 0.3], [-2.5, -1], [3, 1.2]]) {
    const d = dirOf(yaw, pitch);
    near(Math.hypot(...d), 1, 1e-12);
    const [y2, p2] = anglesOf(d);
    near(Math.sin(y2), Math.sin(yaw), 1e-9); near(Math.cos(y2), Math.cos(yaw), 1e-9); near(p2, pitch, 1e-9);
  }
  near(dirOf(0, 0)[2], -1); near(dirOf(Math.PI / 2, 0)[0], -1); // yaw 0 looks along -z, turning left goes to -x
});

test('shots: client and server get the same bullets from the same seed', () => {
  const aim = dirOf(0.4, 0.1);
  for (const [id, def] of GUNS) {
    const cone = coneOf(def, { speed: 3, heat: 4 }), punch = punchOf(def, 4);
    const a = shotDirs(def, aim, punch, cone, shotSeed(3, 17)), b = shotDirs(def, aim, punch, cone, shotSeed(3, 17));
    assert.deepEqual(a, b, id);
    assert.equal(a.length, def.pellets || 1, id);
    const centre = dirOf(0.4 + punch[0], 0.1 + punch[1]);
    for (const d of a) {
      near(Math.hypot(...d), 1, 1e-9);
      const off = Math.acos(Math.min(1, d[0] * centre[0] + d[1] * centre[1] + d[2] * centre[2]));
      assert.ok(off <= cone * 1.05 + 1e-6, `${id}: a bullet left the cone (${off} > ${cone})`);
    }
  }
  assert.notDeepEqual(shotDirs(WEAPONS.rifle, aim, [0, 0], 0.05, shotSeed(3, 17)), shotDirs(WEAPONS.rifle, aim, [0, 0], 0.05, shotSeed(3, 18)));
  assert.notEqual(shotSeed(1, 5), shotSeed(2, 5));
  assert.deepEqual(shotDirs(WEAPONS.sniper, aim, [0, 0], 0, 1)[0].map((v) => +v.toFixed(9)), aim.map((v) => +v.toFixed(9)), 'no cone, no recoil: straight where you look');
});

test('ray against a box', () => {
  assert.deepEqual(raySlab([0, 0, 0], [0, 0, -1], -1, -1, -5, 1, 1, -4), [4, 5]);
  assert.equal(raySlab([0, 0, 0], [0, 0, 1], -1, -1, -5, 1, 1, -4), null, 'behind');
  assert.equal(raySlab([3, 0, 0], [0, 0, -1], -1, -1, -5, 1, 1, -4), null, 'beside');
  assert.deepEqual(raySlab([0, 0, -4.5], [0, 0, -1], -1, -1, -5, 1, 1, -4), [0, 0.5], 'from inside');
});

test('walls: thin ones are pierced, thick ones and the ground stop the bullet', () => {
  const o = [0, 1, 0], d = [0, 0, -1];
  assert.deepEqual(traceWorld([], o, d, 100, 0.2), { t: 100, holes: [] });
  const thin = box(-5, 5, 0, 3, -10.1, -10), thick = box(-5, 5, 0, 3, -11, -10);
  const a = traceWorld([thin], o, d, 100, 0.22);
  assert.equal(a.t, 100); assert.equal(a.holes.length, 1); near(a.holes[0][0], 10); near(a.holes[0][1], 10.1);
  near(traceWorld([thin], o, d, 100, 0).t, 10, 1e-9);
  near(traceWorld([thick], o, d, 100, 0.22).t, 10, 1e-9);
  // a wall built of two touching slabs counts as one thick wall
  near(traceWorld([box(-5, 5, 0, 3, -10.1, -10), box(-5, 5, 0, 3, -10.2, -10.1)], o, d, 100, 0.15).t, 10, 1e-9);
  // the gun pierces only so much in total
  const two = traceWorld([thin, box(-5, 5, 0, 3, -20.2, -20)], o, d, 100, 0.22);
  assert.equal(two.holes.length, 1); near(two.t, 20, 1e-9);
  // never more than two solids, never the ground
  const three = traceWorld([-10, -20, -30].map((z) => box(-5, 5, 0, 3, z - 0.01, z)), o, d, 100, 1);
  assert.equal(three.holes.length, 2); near(three.t, 30, 1e-9);
  near(traceWorld([box(-50, 50, -0.05, 0, -50, 50, { ground: true })], o, [0, -1, 0], 100, 5).t, 1, 1e-9);
});

test('body zones: where a bullet lands on a player', () => {
  const zoneAt = (y, x = 0, crouch = false, yaw = 0) => hitBody([x, y, 10], [0, 0, -1], [0, 0, 0], yaw, crouch)?.zone;
  assert.equal(zoneAt(1.7), 'head');
  assert.equal(zoneAt(1.3), 'chest');
  assert.equal(zoneAt(1.0), 'stomach');
  assert.equal(zoneAt(0.4, 0.1), 'leg');
  assert.equal(zoneAt(1.3, 0.3), 'arm');
  assert.equal(zoneAt(2.2), undefined, 'over the head');
  assert.equal(zoneAt(1.3, 0.8), undefined, 'past the shoulder');
  assert.equal(zoneAt(1.5, 0, true), undefined, 'a crouched player is lower');
  assert.equal(zoneAt(1.15, 0, true), 'head');
  assert.equal(zoneAt(1.3, 0, false, Math.PI), 'chest', 'shot in the back');
  assert.equal(zoneAt(1.3, 0.3, false, Math.PI / 2), undefined, 'seen from the side a body is narrower');
  const h = hitBody([0, 1.3, 10], [0, 0, -1], [0, 0, 0], 0, false);
  assert.ok(h.t > 9.7 && h.t < 10, 'distance to the surface of the body');
  assert.equal(hitBody([0, 1.3, 10], [0, 0, -1], [0, 0, 0], 0, false, 5), null, 'something nearer stopped the bullet');
  assert.equal(hitBody([0, 1.3, 10], [0, 0, 1], [0, 0, 0], 0, false), null, 'shooting away');
});

test('damage: zones, distance and walls', () => {
  for (const [id, def] of GUNS) {
    assert.equal(bulletDamage(def, 'chest', 1), def.dmg, id);
    assert.equal(bulletDamage(def, 'head', 1), def.dmg * def.headMul, id);
    for (const z of Object.keys(ZONE_MUL)) near(bulletDamage(def, z, 1), def.dmg * ZONE_MUL[z], 1e-9);
    near(bulletDamage(def, 'chest', 1, 2), def.dmg * PIERCE_DMG ** 2, 1e-9);
    let last = Infinity;
    for (let dist = 0; dist <= def.range; dist += 5) {
      const dmg = bulletDamage(def, 'chest', dist);
      assert.ok(dmg <= last + 1e-9 && dmg > 0, `${id}: damage only drops with distance`);
      last = dmg;
    }
    if (def.falloffStart) near(last, def.dmg * (def.falloffMin ?? 0.3), def.dmg * 0.02);
  }
  // the numbers players learn: keep them from changing by accident
  assert.ok(bulletDamage(WEAPONS.sniper, 'chest', 50) >= 100, 'a sniper kills with one bullet to the chest');
  assert.equal(Math.ceil(100 / bulletDamage(WEAPONS.rifle, 'chest', 10)), 4, 'a rifle kills with four');
  assert.equal(Math.ceil(100 / bulletDamage(WEAPONS.rifle, 'head', 10)), 2, 'or two to the head');
});
