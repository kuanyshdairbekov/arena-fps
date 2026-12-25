// Aiming by tilting the phone. The finger turns the view roughly, the wrists finish the aim:
// the gyroscope reports how fast the phone is turning, and that turn is added to the view.
// Phones without a gyroscope (or browsers that hide it) still report which way the phone is
// tilted; the change of that tilt from one reading to the next is used instead.
import { settings } from './settings.js';

export const gyro = {
  dYaw: 0, dPitch: 0, on: false,
  source: null,       // 'motion' (gyroscope) | 'tilt' (orientation readings) | null: nothing arrives
  at: 0, speed: 0,    // when the last reading came, and how fast the phone was turning (degrees a second)
  events: 0, denied: false,
};

const RAD = Math.PI / 180;
const REST = 0.6; // degrees per second: below this the phone is being held still, and sensors drift

// rx, ry, rz: the turn around the phone's own axes, in radians (x across the short side, y along the long one)
function turn(rx, ry, dt) {
  // Held sideways, the screen's "up" is x and its "left" is y, or the opposite of both when
  // the phone is turned the other way round.
  const angle = screen.orientation?.angle ?? window.orientation ?? 90;
  let yaw, pitch;
  if (angle === 90) { yaw = rx; pitch = ry; }
  else if (angle === 270 || angle === -90) { yaw = -rx; pitch = -ry; }
  else { yaw = ry; pitch = angle === 180 ? -rx : rx; } // upright (tablets)
  const rest = REST * RAD * dt;
  const calm = (v) => (Math.abs(v) < rest ? 0 : v - Math.sign(v) * rest);
  gyro.dYaw += calm(yaw) * (settings.gyroInvX ? -1 : 1);
  gyro.dPitch += calm(pitch) * (settings.gyroInvY ? -1 : 1);
  gyro.at = performance.now();
  gyro.speed = Math.hypot(rx, ry) / dt / RAD;
  gyro.events++;
}

function onMotion(e) {
  const r = e.rotationRate;
  if (!r || r.alpha == null || r.beta == null) return;
  if (gyro.source !== 'motion' && !r.alpha && !r.beta && !r.gamma) return; // some phones send zeros for a sensor they lack
  gyro.source = 'motion';
  const dt = Math.min(0.05, (e.interval > 1 ? e.interval / 1000 : e.interval) || 1 / 60);
  turn(r.alpha * RAD * dt, r.beta * RAD * dt, dt);
}

// The phone's attitude as a quaternion (the angles are Z, then X, then Y)
function attitude(alpha, beta, gamma) {
  const z = alpha * RAD / 2, x = beta * RAD / 2, y = gamma * RAD / 2;
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz];
}
let last = null, lastAt = 0;
function onTilt(e) {
  if (e.beta == null || e.gamma == null) return;
  const now = performance.now();
  if (gyro.source === 'motion' && now - gyro.at < 500) { last = null; return; } // the real gyroscope is working
  const q = attitude(e.alpha || 0, e.beta, e.gamma), p = last, dt = Math.min(0.1, (now - lastAt) / 1000);
  last = q; lastAt = now;
  if (!p || dt <= 0) return;
  // the turn from the previous attitude to this one, seen from the phone: inverse(p) * q
  const [px, py, pz, pw] = [-p[0], -p[1], -p[2], p[3]];
  let dx = pw * q[0] + px * q[3] + py * q[2] - pz * q[1];
  let dy = pw * q[1] - px * q[2] + py * q[3] + pz * q[0];
  const dw = pw * q[3] - px * q[0] - py * q[1] - pz * q[2];
  if (dw < 0) { dx = -dx; dy = -dy; }
  if (Math.hypot(dx, dy) > 0.25) return; // a jump of the compass, not a turn of the hand
  gyro.source = 'tilt';
  turn(2 * dx, 2 * dy, dt);
}

// Call from a tap: iPhone asks the player for permission, and only inside a tap.
export async function enableGyro() {
  if (gyro.on || settings.gyro === 'off' || typeof DeviceMotionEvent === 'undefined') return gyro.on;
  gyro.on = true;
  // where permission is asked for (iPhone) a refusal simply means that no readings arrive
  try {
    const a = await DeviceMotionEvent.requestPermission?.();
    await DeviceOrientationEvent.requestPermission?.();
    if (a === 'denied') gyro.denied = true;
  } catch { /* not inside a tap: asked again on the next one */ }
  addEventListener('devicemotion', onMotion);
  addEventListener('deviceorientation', onTilt);
  return true;
}

// The turn collected since the last frame, in radians: [left, up]
export function takeGyro() {
  const out = [gyro.dYaw, gyro.dPitch];
  gyro.dYaw = gyro.dPitch = 0;
  return out;
}

// One line for the settings: is the phone sending anything?
export function gyroStatus() {
  if (settings.gyro === 'off') return 'Гироскоп: выключен';
  if (typeof DeviceMotionEvent === 'undefined') return 'Гироскоп: этот браузер его не поддерживает';
  if (!gyro.on) return 'Гироскоп: включится после кнопки «Играть»';
  if (performance.now() - gyro.at > 1500 || !gyro.source) {
    return gyro.denied ? 'Гироскоп: браузер не дал разрешение на датчики движения' : 'Гироскоп: телефон не присылает данные. Покачайте телефон; если строка не меняется, браузер закрыл доступ к датчикам движения или датчика нет';
  }
  const how = gyro.source === 'motion' ? 'данные идут' : 'гироскопа нет, работает по датчику наклона (грубее)';
  return `Гироскоп: ${how} ✓ поворот сейчас ${Math.round(gyro.speed)}°/с`;
}
