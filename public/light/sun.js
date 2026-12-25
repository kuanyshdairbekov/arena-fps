// Where the sun stands on each map, shared by the game and by the light bake (scripts/bake-light.js).
// The height matches the sun in the sky panorama (late afternoon, about 20 degrees up).
const SUN_EL = 0.35;
const TARGET = [0, 0, -2];
// el: the sun's height in radians, for a map that needs it higher (MAP.sunHeight)
export function sunPosition(desert, el = SUN_EL) {
  const [x, y, z] = desert ? [50, 42, 24] : [34, 52, 18];
  const az = Math.atan2(z, x), d = Math.hypot(x, y, z);
  return [Math.cos(az) * Math.cos(el) * d, Math.sin(el) * d, Math.sin(az) * Math.cos(el) * d];
}
export const SUN_TARGET = TARGET;
// unit vector from the ground towards the sun
export function sunDirection(desert, el) {
  const p = sunPosition(desert, el), v = [p[0] - TARGET[0], p[1] - TARGET[1], p[2] - TARGET[2]], l = Math.hypot(...v);
  return v.map((c) => c / l);
}
// A short fingerprint of everything in a map that blocks or colours light. The bake stores it;
// the game compares, so light baked for an older layout is never shown on a changed map.
export function boxesHash(boxes) {
  let h = 0x811c9dc5;
  const add = (n) => { h ^= n & 0xffff; h = Math.imul(h, 0x01000193); h ^= (n >> 16) & 0xffff; h = Math.imul(h, 0x01000193); };
  for (const b of boxes) {
    for (const k of ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ']) add(Math.round(b[k] * 100));
    add(b.color | 0); add(b.ground ? 1 : 0);
    for (const c of `${b.tree || ''}|${b.kind || ''}`) add(c.charCodeAt(0));
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
