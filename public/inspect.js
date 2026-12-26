// Looking the weapon over (key F). Only the player sees it. Shooting, reloading, aiming or
// switching ends it at once (see viewanim.js).
import { curve } from './knife.js';

const Z = [0, 0, 0, 0, 0, 0];
// Two ways to write the keys:
//  turn: [ms, x, y, z, pitch, yaw, roll] added to the resting pose. Long guns, held in both hands:
//        left side, right side (rolled over), top, back.
//  hand: [ms, x, y, z, bend up, bend left, twist] for what one arm can really do. The elbow stays
//        where it is; x, y, z move the hand, the two bends are the wrist, and the twist is the
//        forearm turning about its own length (palm up > 0). The other hand lets go.
export const INSPECT_KEYS = {
  gun: { keys: [[0, ...Z],
    [420, -0.13, 0.075, 0.0, 0.1, 1.0, -0.12], [1150, -0.12, 0.08, 0.0, 0.12, 1.08, -0.2],
    [1650, -0.27, 0.115, 0.02, 0.1, -0.85, 0.3], [2350, -0.28, 0.12, 0.02, 0.12, -0.92, 0.38],
    [2850, -0.17, 0.03, 0.0, 0.85, 0.3, 0.1], [3450, -0.17, 0.035, 0.0, 0.92, 0.36, 0.14],
    [3950, ...Z]] },
  pistol: { hand: true, keys: [[0, ...Z],
    [450, -0.14, 0.07, 0.08, 0.3, 0.5, 1.0], [1300, -0.14, 0.075, 0.08, 0.32, 0.55, 1.1],
    [1900, -0.17, 0.075, 0.05, 0.55, 0.3, -1.3], [2700, -0.17, 0.08, 0.05, 0.6, 0.32, -1.4],
    [3300, ...Z]] },
  // knife: the 4th number tips the blade away from the forearm; one flat, the hand turns over, the other flat
  knife: { hand: true, keys: [[0, ...Z],
    [480, -0.1, 0.14, 0.1, -0.5, 0, 0.95], [1300, -0.1, 0.145, 0.1, -0.52, 0, 1.08],
    [1900, -0.2, 0.08, 0.1, -0.5, 0, -1.25], [2700, -0.2, 0.085, 0.1, -0.52, 0, -1.36],
    [3300, ...Z]] },
};
const of = (w) => INSPECT_KEYS[w] || INSPECT_KEYS.gun;
export const canInspect = (def) => def.type === 'gun' || def.type === 'melee';
export const inspectByHand = (w) => !!of(w).hand;
export const inspectMs = (w) => { const k = of(w).keys; return k[k.length - 1][0]; };
export const inspectPose = (w, ms, out) => curve(of(w).keys, ms, 1, 6, out);
