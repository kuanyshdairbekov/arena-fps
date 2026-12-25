// Aiming by tilting the phone. The finger turns the view roughly, the wrists finish the aim:
// the gyroscope reports how fast the phone is turning, and that turn is added to the view.
import { settings } from './settings.js';

export const gyro = { dYaw: 0, dPitch: 0, on: false, seen: false };

const RAD = Math.PI / 180;
const REST = 0.6; // degrees per second: below this the phone is being held still, and sensors drift

function onMotion(e) {
  const r = e.rotationRate;
  if (!r || r.alpha == null) return;
  gyro.seen = true;
  const dt = Math.min(0.05, (e.interval > 1 ? e.interval / 1000 : e.interval) || 1 / 60);
  // The phone's own axes: x across the short side, y along the long side. Held sideways, the
  // screen's "up" is x and its "left" is y, or the opposite of both when turned the other way round.
  const angle = screen.orientation?.angle ?? window.orientation ?? 90;
  let yaw, pitch;
  if (angle === 90) { yaw = r.alpha; pitch = r.beta; }
  else if (angle === 270 || angle === -90) { yaw = -r.alpha; pitch = -r.beta; }
  else { yaw = r.beta; pitch = angle === 180 ? -r.alpha : r.alpha; } // upright (tablets)
  const calm = (v) => (Math.abs(v) < REST ? 0 : v - Math.sign(v) * REST);
  gyro.dYaw += calm(yaw) * RAD * dt * (settings.gyroInvX ? -1 : 1);
  gyro.dPitch += calm(pitch) * RAD * dt * (settings.gyroInvY ? -1 : 1);
}

// Call from a tap: iPhone asks the player for permission, and only inside a tap.
export async function enableGyro() {
  if (gyro.on || settings.gyro === 'off' || typeof DeviceMotionEvent === 'undefined') return gyro.on;
  // where permission is asked for (iPhone) a refusal simply means that no readings arrive
  try { await DeviceMotionEvent.requestPermission?.(); } catch { /* not inside a tap: asked again on the next one */ }
  addEventListener('devicemotion', onMotion);
  gyro.on = true;
  return true;
}

// The turn collected since the last frame, in radians: [left, up]
export function takeGyro() {
  const out = [gyro.dYaw, gyro.dPitch];
  gyro.dYaw = gyro.dPitch = 0;
  return out;
}
