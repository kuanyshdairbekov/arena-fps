// The knife: what a slash and a thrust take, and what counts as a blow in the back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../public/map.js';
import { knifeBlow, KNIFE_KILL, SWING_MS } from '../public/knife.js';

const def = WEAPONS.knife;
// the victim stands at the origin facing yaw; the attacker looks along `look`
const facing = (yaw) => [-Math.sin(yaw), 0, -Math.cos(yaw)];

test('knife: 45 for the quick slash, 60 for the slow thrust', () => {
  assert.equal(def.dmg, 45);
  assert.equal(def.heavyDmg, 60);
  assert.ok(def.fireMs * 2 <= def.heavyMs, 'the thrust takes at least twice as long as the slash');
  assert.ok(SWING_MS.stab > SWING_MS.slashR * 1.5 && SWING_MS.stab <= def.heavyMs, 'and its animation is longer too');
  assert.ok(def.hitMs < def.heavyHitMs);
});

test('knife: from the front and the sides the blow takes its own damage', () => {
  for (const yaw of [0, 1, 2.5, -2]) {
    const f = facing(yaw);
    const front = [-f[0], 0, -f[2]], side = [f[2], 0, -f[0]];
    for (const look of [front, side, [-side[0], 0, -side[2]]]) {
      assert.deepEqual(knifeBlow(def, false, look, yaw), { back: false, dmg: 45 });
      assert.deepEqual(knifeBlow(def, true, look, yaw), { back: false, dmg: 60 });
    }
  }
});

test('knife: in the back either blow kills at once', () => {
  for (const yaw of [0, 1, 2.5, -2]) {
    for (const off of [0, 0.6, -0.6, 1.0]) { // up to 60 degrees off the line of the victim's sight
      const look = facing(yaw + off);
      for (const heavy of [false, true]) {
        const b = knifeBlow(def, heavy, look, yaw);
        assert.ok(b.back, `yaw ${yaw} off ${off}`);
        assert.equal(b.dmg, KNIFE_KILL);
      }
      // looking down at a crouching victim changes nothing
      assert.ok(knifeBlow(def, false, [look[0] * 0.5, -0.87, look[2] * 0.5], yaw).back);
    }
    assert.ok(!knifeBlow(def, true, facing(yaw + 1.2), yaw).back, 'from the side is not the back');
  }
  assert.ok(KNIFE_KILL * 0.5 > 200, 'more than any health a player can have, shield or not');
});
