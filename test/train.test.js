// Trains (public/train.js): the timetable is the same sum for the server, the pages and the bots,
// a train kills on the track and nowhere else, and every map with tracks has places to get out of the way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, PLAYER } from '../public/map.js';
import { hitWorld } from '../public/physics.js';
import { TRAIN, TRAIN_RUN_MS, trainNose, trainBox, trainEta, trainHits, trackAt } from '../public/train.js';

const LEN = TRAIN.cars * TRAIN.carLen;

test('train: one run per period, and the times agree with each other', () => {
  const tr = { z: 8, y: -1, dir: -1, period: 44000, phase: 30000 };
  assert.ok(TRAIN_RUN_MS < tr.period, 'the run fits into the period');
  for (let ms = 1e6; ms < 1e6 + 3 * tr.period; ms += 137) {
    const nose = trainNose(tr, ms), eta = trainEta(tr, ms, 5);
    assert.ok(eta > -LEN / TRAIN.speed * 1000 - 1 && eta <= tr.period, `a wait that makes sense: ${eta}`);
    if (nose !== null && eta > 0 && eta < 5000) assert.ok(Math.abs(tr.dir * (5 - nose) - eta * TRAIN.speed / 1000) < 0.01, 'the wait is the distance at the train\'s speed');
    if (nose === null) assert.equal(trainBox(tr, ms), null);
    const next = trainNose(tr, ms + tr.period);
    assert.ok(nose === null ? next === null : Math.abs(next - nose) < 1e-6, 'the same every period');
  }
  // the nose is at x = 5 exactly when the wait runs out
  const ms = 1e6, wait = trainEta(tr, ms, 5);
  assert.ok(Math.abs(trainNose(tr, ms + wait) - 5) < 1e-6);
});

for (const [id, M] of Object.entries(MAPS)) {
  if (!M.trains) continue;
  const H = PLAYER.height, R = PLAYER.radius;
  const free = (p) => !hitWorld(M.boxes, p[0], p[1], p[2], R, H);
  const everHit = (tr, p) => { for (let ms = tr.phase; ms < tr.phase + tr.period; ms += 20) if (trainHits(tr, ms, p, H)) return true; return false; };

  test(`map ${id}: trains kill on the track and only there`, () => {
    for (const tr of M.trains) {
      assert.ok(tr.period > TRAIN_RUN_MS + 5000, 'a pause between trains');
      for (let x = M.bounds.minX + 1; x < M.bounds.maxX; x += 3) assert.ok(everHit(tr, [x, tr.y, tr.z]), `a train passes x = ${x}`);
      assert.equal(trackAt(M.trains, 0, tr.y, tr.z), tr);
    }
    for (const p of [...M.spawns, ...M.teamSpawns.flat()]) {
      assert.equal(trackAt(M.trains, ...p), null, `a spawn on the track: ${p}`);
      for (const tr of M.trains) assert.ok(!everHit(tr, p), `a train reaches the spawn at ${p}`);
    }
    // two tracks never run at once, so there is always a quiet side
    for (let ms = 0; ms < M.trains[0].period; ms += 100) assert.ok(M.trains.filter((tr) => trainNose(tr, ms) !== null && Math.abs(trainNose(tr, ms)) < M.bounds.maxX + LEN).length <= 1);
  });

  test(`map ${id}: every stretch of track has a way out close by`, () => {
    // from anywhere on a track a player must reach a safe place within the warning: a niche, a step or the platform
    const safe = [];
    for (const tr of M.trains) {
      const side = Math.sign(tr.z);
      for (let x = M.bounds.minX + 0.5; x < M.bounds.maxX; x += 0.5) {
        for (const dz of [-(TRAIN.half + TRAIN.margin + R + 0.1), TRAIN.half + TRAIN.margin + R + 0.1]) {
          const p = [x, tr.y, tr.z + dz];
          for (const y of [tr.y, tr.y / 2, 0]) if (free([p[0], y + 0.01, p[2]]) && !everHit(tr, [p[0], y, p[2]])) { safe.push([x, side]); break; }
        }
      }
      const reach = PLAYER.speed * (TRAIN.warnMs / 1000) * 0.6;
      for (let x = M.bounds.minX + 1; x < M.bounds.maxX - 1; x += 1) {
        assert.ok(safe.some(([sx, s]) => s === side && Math.abs(sx - x) < reach), `no way off the track near x = ${x}, z = ${tr.z}`);
      }
    }
  });
}
