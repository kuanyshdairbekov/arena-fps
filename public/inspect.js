// Looking the weapon over (key F): the hand brings it up in front of the eyes, shows one side,
// then the other, then the top, and settles back. The knife is shown flat on both sides and
// spun about its own blade. Only the player sees it. Shooting, reloading, aiming or switching
// ends it at once (see viewanim.js).
// Keys: [ms, x, y, z, pitch, yaw, roll] added to the resting pose. Guns point to -z.
import { curve } from './knife.js';

const Z = [0, 0, 0, 0, 0, 0];
const TAU = Math.PI * 2;
const KEYS = {
  // long guns: left side, right side (rolled over the back of the hand), top, back
  gun: [[0, ...Z],
    [420, -0.13, 0.075, 0.0, 0.1, 1.0, -0.12], [1150, -0.12, 0.08, 0.0, 0.12, 1.08, -0.2],
    [1650, -0.27, 0.115, 0.02, 0.1, -0.85, 0.3], [2350, -0.28, 0.12, 0.02, 0.12, -0.92, 0.38],
    [2850, -0.17, 0.03, 0.0, 0.85, 0.3, 0.1], [3450, -0.17, 0.035, 0.0, 0.92, 0.36, 0.14],
    [3950, ...Z]],
  // the pistol is small: it comes closer and turns further
  pistol: [[0, ...Z],
    [380, -0.12, 0.07, 0.06, 0.1, 1.2, -0.1], [1000, -0.115, 0.075, 0.06, 0.12, 1.3, -0.18],
    [1450, -0.22, 0.07, 0.06, 0.1, -1.1, 0.25], [2050, -0.225, 0.075, 0.06, 0.12, -1.2, 0.32],
    [2500, -0.16, 0.02, 0.02, 1.0, 0.2, 0.1], [3000, -0.16, 0.025, 0.02, 1.08, 0.25, 0.12],
    [3450, ...Z]],
  // knife: blade up, one flat, the other flat, a spin in the fingers, back
  knife: [[0, ...Z],
    [380, -0.2, 0.15, 0.15, 0.85, -0.25, 0.35 + 1.45], [1000, -0.2, 0.155, 0.15, 0.9, -0.25, 0.35 + 1.57],
    [1380, -0.2, 0.15, 0.15, 0.9, -0.25, 0.35 - 1.5], [1950, -0.2, 0.155, 0.15, 0.95, -0.25, 0.35 - 1.57],
    [2150, -0.19, 0.14, 0.13, 0.8, -0.25, 0.35 - 1.2],
    [2800, -0.19, 0.15, 0.13, 0.8, -0.25, 0.35 - 1.2 + TAU * 2],
    [3050, -0.12, 0.1, 0.04, 0.6, -0.2, TAU * 2 + 0.3],
    [3400, 0, 0, 0, 0, 0, TAU * 2]],
};
const kindOf = (w) => (KEYS[w] ? w : 'gun');
export const canInspect = (def) => def.type === 'gun' || def.type === 'melee';
export const inspectMs = (w) => { const k = KEYS[kindOf(w)]; return k[k.length - 1][0]; };
export const inspectPose = (w, ms, out) => curve(KEYS[kindOf(w)], ms, 1, 6, out);
