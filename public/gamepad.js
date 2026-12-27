// Gamepads: Xbox and PlayStation controllers, and phone grips such as Backbone or Razer Kishi.
// The browser gives them all the same "standard" layout, so one table of buttons serves them all.
import { settings } from './settings.js';

export const pad = {
  active: false,          // a gamepad is connected and has been touched
  move: { x: 0, y: 0 },   // left stick, y forwards
  look: { x: 0, y: 0 },   // right stick after its curve, -1..1
  walk: false, fire: false,
  usedAt: 0,
};

// button index -> action (standard mapping)
const BUTTONS = { 0: 'jump', 1: 'crouch', 2: 'reload', 3: 'next', 4: 'nade', 5: 'fire', 6: 'aim', 7: 'fire', 8: 'score', 9: 'pause', 11: 'radio', 12: 'use', 13: 'inspect', 14: 'prev', 15: 'next' };
const DEAD = 0.16;
const stick = (x, y) => {
  const m = Math.hypot(x, y);
  if (m < DEAD) return [0, 0, 0];
  const k = Math.min(1, (m - DEAD) / (1 - DEAD));
  return [x / m, y / m, k];
};
const was = {};
let walkLatch = false;

// Once a frame. `on` has a function for each action: on.jump(), on.aim(down), on.nade(down) ...
export function pollGamepad(on) {
  const gp = [...(navigator.getGamepads?.() || [])].find((g) => g && g.connected && g.mapping === 'standard')
    || [...(navigator.getGamepads?.() || [])].find((g) => g && g.connected && g.axes.length >= 4);
  if (!gp) { if (pad.active) { pad.active = false; pad.move.x = pad.move.y = pad.look.x = pad.look.y = 0; pad.fire = pad.walk = false; } return; }
  const now = performance.now();
  const [mx, my, mk] = stick(gp.axes[0], gp.axes[1]);
  const [lx, ly, lk] = stick(gp.axes[2], gp.axes[3]);
  pad.move.x = mx * mk; pad.move.y = -my * mk;
  // small stick movements aim finely, the rim turns fast
  const curve = lk * lk * (0.35 + 0.65 * lk) * settings.padSens;
  pad.look.x = lx * curve; pad.look.y = ly * curve;

  let fire = false, any = mk > 0 || lk > 0;
  gp.buttons.forEach((b, i) => {
    const down = b.pressed || b.value > 0.35, a = i === 10 ? 'walk' : BUTTONS[i];
    if (down) any = true;
    if (!a) return;
    if (a === 'fire') { fire = fire || down; return; }
    if (down === !!was[i]) return;
    was[i] = down;
    if (a === 'walk') { if (down) walkLatch = !walkLatch; }
    else if (a === 'aim' || a === 'nade' || a === 'score') on[a]?.(down);
    else if (down) on[a]?.();
  });
  if (mk === 0) walkLatch = false; // the silent walk: a click of the left stick, until the stick is let go (a stick tilted part of the way is quiet too)
  pad.walk = walkLatch;
  pad.fire = fire;
  if (any) { pad.active = true; pad.usedAt = now; }
}
