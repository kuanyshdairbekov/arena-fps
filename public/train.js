// Trains (MAP.trains): { z, y, dir, period, phase }. A train runs its track from one end of the map
// to the other every `period` ms. Where it is depends only on the server's clock, so the server,
// every player's page and the bots agree without a single message.
export const TRAIN = {
  speed: 20,        // metres a second
  cars: 4, carLen: 14.4,
  half: 1.7,        // half the width of what it sweeps
  height: 3.8,
  lead: 130,        // it starts this far from the middle of the map, deep in the tunnel
  margin: 0.35,     // how near its side is still deadly
  warnMs: 4500,     // lamps and the horn start this long before it reaches the first place a player can stand
};
const LEN = TRAIN.cars * TRAIN.carLen;
export const TRAIN_RUN_MS = ((2 * TRAIN.lead + LEN) / TRAIN.speed) * 1000;
// ms since this track's train set off (it is on its way while this is below TRAIN_RUN_MS)
const since = (tr, ms) => (((ms - tr.phase) % tr.period) + tr.period) % tr.period;
// Where the nose of the train is (x), or null when no train is on the track
export function trainNose(tr, ms) {
  const t = since(tr, ms);
  return t > TRAIN_RUN_MS ? null : tr.dir * (-TRAIN.lead + (TRAIN.speed * t) / 1000);
}
// What the train fills right now, or null
export function trainBox(tr, ms) {
  const nose = trainNose(tr, ms);
  if (nose === null) return null;
  const tail = nose - tr.dir * LEN;
  return { minX: Math.min(nose, tail), maxX: Math.max(nose, tail), minY: tr.y, maxY: tr.y + TRAIN.height, minZ: tr.z - TRAIN.half, maxZ: tr.z + TRAIN.half };
}
// ms until the train's nose reaches x: negative while the train is passing x, Infinity never happens —
// after the tail has gone by, the answer is the wait for the next train
export function trainEta(tr, ms, x) {
  const t = since(tr, ms), nose = ((tr.dir * x + TRAIN.lead) / TRAIN.speed) * 1000, tail = nose + (LEN / TRAIN.speed) * 1000;
  return t <= tail ? nose - t : nose + tr.period - t;
}
// Is a player at p (feet) under the train?
export function trainHits(tr, ms, p, height = 1.8) {
  const b = trainBox(tr, ms), m = TRAIN.margin;
  return !!b && p[0] > b.minX - m && p[0] < b.maxX + m && p[2] > b.minZ - m && p[2] < b.maxZ + m && p[1] < b.maxY && p[1] + height > b.minY + 0.05;
}
// The track a point is on (standing between the rails or on a step beside them), or null
export const trackAt = (trains, x, y, z) => (trains || []).find((tr) => Math.abs(z - tr.z) < TRAIN.half + TRAIN.margin && y < tr.y + 0.9 && y > tr.y - 0.5) || null;
