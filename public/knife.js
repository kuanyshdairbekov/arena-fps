// Knife attacks as key poses joined by smooth curves: wind up, strike through an arc with the
// cutting edge leading, follow through, recover. The strike lands at WEAPONS.knife.hitMs.
// Pose: [ms, x, y, z, pitch, yaw, roll] of the knife. The blade points to -z, its edge is -y.
const REST = [0.24, -0.25, -0.44, 0.35, 0.25, -0.35];
const FIRST = {
  // forehand slash, right to left, slightly downwards
  slashR: [[0, ...REST], [70, 0.36, -0.1, -0.36, 0.45, -0.75, -1.1], [140, 0.1, -0.17, -0.54, 0.34, 0.3, -1.45], [195, -0.2, -0.23, -0.46, 0.12, 1.05, -1.6], [260, -0.26, -0.31, -0.4, 0.0, 1.25, -1.4], [395, ...REST]],
  // backhand, left to right
  slashL: [[0, ...REST], [75, -0.24, -0.13, -0.38, 0.35, 1.05, 1.0], [140, 0.06, -0.18, -0.54, 0.32, 0.25, 1.45], [200, 0.31, -0.2, -0.46, 0.15, -0.65, 1.6], [265, 0.37, -0.27, -0.38, 0.0, -0.8, 1.1], [395, ...REST]],
  // thrust: drawn back to the hip, driven straight ahead, twisted out
  stab: [[0, ...REST], [130, 0.25, -0.23, -0.3, 0.25, 0.2, -0.9], [190, 0.22, -0.22, -0.34, 0.25, 0.2, -1.2], [250, 0.08, -0.17, -0.72, 0.24, 0.14, -1.45], [330, 0.08, -0.18, -0.7, 0.22, 0.14, -0.9], [520, 0.2, -0.22, -0.4, 0.2, 0.2, -0.6], [760, ...REST]],
};
// Seen from outside: the hand in the frame of the shoulders
const TREST = [0.23, -0.2, -0.36, 0.25, 0.2, -0.3];
const THIRD = {
  slashR: [[0, ...TREST], [70, 0.46, 0.04, -0.14, 0.5, -1.0, -1.1], [140, 0.12, 0.0, -0.56, 0.05, 0.1, -1.5], [195, -0.24, -0.12, -0.36, -0.15, 1.2, -1.6], [260, -0.26, -0.2, -0.26, -0.2, 1.4, -1.4], [395, ...TREST]],
  slashL: [[0, ...TREST], [75, -0.22, 0.02, -0.26, 0.3, 1.4, 1.0], [140, 0.1, 0.0, -0.56, 0.05, 0.1, 1.5], [200, 0.46, -0.06, -0.3, 0.0, -1.1, 1.6], [265, 0.48, -0.16, -0.2, 0.0, -1.1, 1.1], [395, ...TREST]],
  stab: [[0, ...TREST], [130, 0.32, -0.18, 0.02, 0.1, 0.1, -0.9], [190, 0.3, -0.14, -0.02, 0.05, 0.08, -1.3], [250, 0.09, -0.02, -0.64, 0.02, 0.02, -1.57], [330, 0.09, -0.03, -0.62, 0.02, 0.03, -1.0], [520, 0.2, -0.14, -0.4, 0.2, 0.15, -0.5], [760, ...TREST]],
};
// Shoulder turn that powers the strike (radians, to the left > 0)
const TWIST = {
  slashR: [[0, 0], [70, -0.35], [140, 0.05], [200, 0.45], [395, 0]],
  slashL: [[0, 0], [75, 0.35], [140, 0], [200, -0.4], [395, 0]],
  stab: [[0, 0], [150, -0.4], [250, 0.4], [330, 0.38], [760, 0]],
};
// What a blow does. A stab in the back kills outright, whichever attack it was and whatever the victim's
// health; from the front and the sides the quick slash and the slow thrust take def.dmg and def.heavyDmg.
// look: where the attacker looks (x, y, z); yaw: the way the victim faces. In the back = both look the same
// way, to within 60 degrees: the attacker has the victim in front of the blade, so stands behind them.
export const KNIFE_KILL = 1000;
export function knifeBlow(def, heavy, look, yaw) {
  const flat = Math.hypot(look[0], look[2]) || 1;
  const back = (-Math.sin(yaw) * look[0] - Math.cos(yaw) * look[2]) / flat > 0.5;
  return { back, dmg: back ? KNIFE_KILL : heavy ? def.heavyDmg : def.dmg };
}
export const SWING_MS = { slashR: 395, slashL: 395, stab: 760 };

// Smooth curve through the keys (Hermite with slopes from the neighbours; still at both ends)
export function curve(keys, t, i0, n, out) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], p = keys[i - 1], q = keys[i + 2];
  const h = b[0] - a[0], u = Math.min(1, Math.max(0, (t - a[0]) / h)), u2 = u * u, u3 = u2 * u;
  for (let c = 0; c < n; c++) {
    const j = i0 + c;
    const ma = p ? (b[j] - p[j]) / (b[0] - p[0]) * h : 0, mb = q ? (q[j] - a[j]) / (q[0] - a[0]) * h : 0;
    out[c] = (2 * u3 - 3 * u2 + 1) * a[j] + (u3 - 2 * u2 + u) * ma + (-2 * u3 + 3 * u2) * b[j] + (u3 - u2) * mb;
  }
  return out;
}
const buf = [0, 0, 0, 0, 0, 0], tw = [0];
export const swingPose = (kind, ms, first) => curve((first ? FIRST : THIRD)[kind], ms, 1, 6, buf);
export const swingTwist = (kind, ms) => curve(TWIST[kind], ms, 1, 1, tw)[0];
export const swingKind = (heavy, n) => (heavy ? 'stab' : n % 2 ? 'slashL' : 'slashR');
