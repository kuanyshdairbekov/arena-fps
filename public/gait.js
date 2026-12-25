// How people move: a walk/run cycle solved with two-bone leg IK. A planted foot travels back
// under the body exactly as fast as the body moves forward, so feet don't skate over the ground.
import * as THREE from 'three';

const THIGH = 0.45, SHIN = 0.4, SOLE = 0.047; // hip-knee, knee-ankle, ankle height
const LEG = THIGH + SHIN;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (k) => k * k * (3 - 2 * k);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Full cycles (two steps) per second at a speed in m/s
export const cadence = (v) => 0.85 + 0.115 * v;

// Where one ankle is in its cycle: distance forward of the hip, height, foot pitch (toe up > 0)
const out = { f: 0, y: 0, pitch: 0 };
function footPath(ph, duty, stride, v) {
  if (ph < duty) { // planted: heel strike, flat, then rolling off the toe
    const u = ph / duty, roll = Math.max(0, (u - 0.6) / 0.4);
    out.f = stride * (0.5 - u);
    out.y = 0.085 * roll * roll;
    out.pitch = u < 0.2 ? 0.28 * (1 - u / 0.2) : -0.6 * roll;
  } else { // swinging forward, the heel kicks up more the faster the run
    const u = (ph - duty) / (1 - duty);
    out.f = stride * (smooth(u) - 0.5);
    out.y = 0.085 * (1 - u) + Math.sin(Math.PI * Math.pow(u, 0.75)) * Math.min(0.32, 0.05 + v * 0.04);
    out.pitch = u < 0.35 ? lerp(-0.6, -0.95, u / 0.35) : lerp(-0.95, 0.28, smooth((u - 0.35) / 0.65));
  }
  return out;
}

const up = new THREE.Vector3();
export function initGait(r) {
  Object.assign(r, { phase: Math.random(), vx: 0, vz: 0, ax: 0, az: 0, moveK: 0, airK: 0, carryK: 0, hot: 0, headYaw: 0, landK: 0, legYaw: null, turning: false, kick: 0, twist: 0, t: Math.random() * 9 });
  for (const l of r.legs) l.hip.rotation.order = 'YZX';
}

// vx, vz: world velocity; air: feet off the ground. Returns true when a foot strikes the ground.
export function animatePerson(r, dt, vx, vz, air = false) {
  const k = (rate) => 1 - Math.exp(-rate * dt);
  r.t += dt;
  r.crouchK += ((r.crouch ? 1 : 0) - r.crouchK) * k(11);
  const ovx = r.vx, ovz = r.vz;
  r.vx += (vx - r.vx) * k(12); r.vz += (vz - r.vz) * k(12);
  if (dt > 0) { r.ax += ((r.vx - ovx) / dt - r.ax) * k(8); r.az += ((r.vz - ovz) / dt - r.az) * k(8); }
  const wasAir = r.airK;
  r.airK += ((air ? 1 : 0) - r.airK) * k(air ? 9 : 16);
  if (!air && wasAir > 0.55 && r.wasAirborne) r.landK = 1; // knees absorb the landing
  r.wasAirborne = air;
  r.landK *= Math.exp(-7 * dt);
  if (r.kick > 0.05) r.hot = 1.2; // just fired: the weapon stays at the shoulder for a moment
  r.hot = Math.max(0, r.hot - dt);
  r.kick *= Math.exp(-16 * dt);

  const ck = r.crouchK, yaw = r.group.rotation.y;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const v = Math.hypot(r.vx, r.vz);
  r.moveK += ((v > 0.35 ? 1 : 0) - r.moveK) * k(10);
  // velocity and acceleration in the body's frame: fwd is where the person looks, right is their right
  const fwd = -sin * r.vx - cos * r.vz, right = cos * r.vx - sin * r.vz;
  const aF = -sin * r.ax - cos * r.az, aR = cos * r.ax - sin * r.az;

  // Hips turn into the run; moving backwards keeps them facing ahead and steps in reverse
  let ang = Math.atan2(-right, fwd), back = false;
  if (Math.abs(ang) > 1.9) { ang = wrap(ang + Math.PI); back = true; }
  if (r.legYaw === null) r.legYaw = yaw;
  let rel = wrap(r.legYaw - yaw);
  if (r.moveK > 0.4) { rel += (clamp(ang, -0.85, 0.85) - rel) * k(9); r.turning = false; } else {
    // standing: the feet stay put while the body turns, then step round after it
    if (Math.abs(rel) > 0.7) r.turning = true;
    if (r.turning) { rel *= Math.exp(-7 * dt); if (Math.abs(rel) < 0.06) r.turning = false; }
    rel = clamp(rel, -1, 1);
  }
  r.legYaw = yaw + rel;

  const f = r.turning && r.moveK < 0.4 ? 1.5 : cadence(v) * (1 + ck * 0.35);
  const before = r.phase;
  if (v > 0.35 || r.turning) r.phase = (r.phase + dt * f) % 1;
  const run = clamp((v - 2.2) / 3, 0, 1);
  const duty = lerp(0.62, 0.3, run * (1 - ck));
  const stride = Math.min(1.25, (v / f) * duty) * (1 - ck * 0.25);
  const strike = Math.floor(before * 2) !== Math.floor(r.phase * 2) && v > 2 && !air;

  // The body dips over the foot when running and rises over it when walking
  const mid = Math.cos((r.phase - duty / 2) * Math.PI * 4) * r.moveK * (1 - r.airK);
  const breath = Math.sin(r.t * 1.7) * 0.004;
  const bob = mid * lerp(0.016, -0.03, run) - 0.02 - 0.03 * run * r.moveK - r.landK * 0.16 + breath * (1 - r.moveK);
  const drop = ck * 0.405, hipBack = ck * 0.15; // crouching: hips low and back, chest forward, the rear knee just off the floor
  const hipY = 0.9 - drop + bob;
  const sway = Math.sin((r.phase - duty / 2) * Math.PI * 2 + Math.PI / 2) * lerp(0.022, 0.012, run) * r.moveK + Math.sin(r.t * 0.6) * 0.012 * (1 - r.moveK);

  // Upper body: leans into the run and into speed changes, the shoulders turn against the hips,
  // the chest rises and falls with the breath when standing
  const step = r.phase * Math.PI * 2;
  const gaitYaw = Math.sin(step) * lerp(0.07, 0.15, run) * r.moveK;
  const lean = clamp(fwd * 0.026 + aF * 0.007, -0.12, 0.26) * (1 - ck * 0.5) + ck * 0.42 + r.landK * 0.16;
  const roll = clamp(-right * 0.012 - aR * 0.006, -0.12, 0.12);
  const hipDrop = Math.sin(step + 0.6) * lerp(0.025, 0.05, run) * r.moveK; // the pelvis sinks on the side of the swinging leg
  const shift = Math.sin(r.t * 0.6) * 0.03 * (1 - r.moveK); // standing: weight moves from one leg to the other
  r.torso.position.set(-sway, hipY, hipBack);
  r.torso.rotation.set(-lean, gaitYaw + rel * 0.25 * r.moveK + r.twist, roll - sway * 0.8 + hipDrop + shift);
  up.set(0, 0.52, 0).applyEuler(r.torso.rotation).add(r.torso.position);
  // Sprinting with nothing to shoot at, the weapon comes down across the chest; a shot brings it back up
  r.carryK += ((v > 7.2 && r.hot <= 0 && !air && !ck ? 1 : 0) - r.carryK) * k(r.hot > 0 ? 18 : 5);
  const carry = smooth(r.carryK);
  // The arms and the weapon ride on the shoulders: they bounce twice per cycle and swing a little with each step
  const armBob = Math.sin(step * 2 + 0.8) * lerp(0.008, 0.022, run) * r.moveK + breath * 2.5 * (1 - r.moveK);
  const armSwing = Math.sin(step + 0.4) * lerp(0.008, 0.03, run) * r.moveK;
  r.aim.position.set(up.x + armSwing * cos * 0.6, up.y + armBob - carry * 0.05, up.z + r.kick * 0.05 - armSwing * sin * 0.6);
  r.aim.rotation.x = (r.pitch || 0) - carry * 0.42 + Math.sin(step * 2 + 1.4) * 0.03 * run * r.moveK - breath * 1.5 * (1 - r.moveK);
  r.aim.rotation.y = r.twist * 0.8 - gaitYaw * 0.55 + carry * 0.5;
  r.aim.rotation.z = roll * 0.6 + Math.sin(step) * 0.035 * run * r.moveK + carry * 0.12;
  if (r.head) {
    // The head stays on the target while the body works under it, and looks where the weapon points
    const look = clamp(-(r.aim.rotation.x + carry * 0.42) * 0.6, -0.6, 0.7);
    r.head.rotation.set(lean - look, -(gaitYaw + rel * 0.25 * r.moveK) * 0.85, -(roll - sway * 0.8 + hipDrop + shift) * 0.8, 'YXZ');
  }
  r.tag.position.y = 2.25 - drop;

  const sr = Math.sin(rel), cr = Math.cos(rel), inv = v > 0.01 ? 1 / v : 0;
  r.legs.forEach((l, i) => {
    const ph = (r.phase + i * 0.5) % 1;
    const p = footPath(ph, duty, stride, v);
    const mk = r.moveK, turnStep = r.turning ? 1 - mk : 0;
    // standing: feet apart, one a little ahead; crouching spreads them front to back
    const idleF = (i ? -0.07 : 0.09) + (i ? -0.36 : 0.16) * ck;
    const spread = l.side * (0.1 + 0.035 * (1 - mk) + 0.04 * ck);
    let tx = right * inv * p.f * mk, tz = -fwd * inv * p.f * mk;
    // idle offset lives in the frame of the feet, which may lag behind the body
    const ox = spread, oz = -idleF * (1 - mk);
    tx += ox * cr + oz * sr; tz += -ox * sr + oz * cr;
    let ty = SOLE + p.y * mk + turnStep * Math.max(0, Math.sin(ph * Math.PI * 2)) * 0.09;
    let pitch = p.pitch * mk * (back ? -0.5 : 1);
    if (r.airK > 0.01) { // jumping: legs tuck, one ahead of the other
      const a = r.airK;
      tx = lerp(tx, spread, a); tz = lerp(tz, i ? 0.2 : -0.22, a);
      ty = lerp(ty, i ? 0.3 : 0.2, a); pitch = lerp(pitch, -0.45, a);
    }
    const hx = l.side * 0.092 * cr - sway, hz = -l.side * 0.092 * sr + hipBack;
    l.hip.position.set(hx, hipY, hz);
    solveLeg(l, tx - hx, ty - hipY, tz - hz, rel, pitch, (1 - mk) * 0.14);
  });
  return strike;
}

// Points the leg at an ankle target given relative to the hip
function solveLeg(l, x, y, z, yaw, pitch, toeOut) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const lx = c * x - s * z, lz = s * x + c * z; // into the frame of the turned leg
  const D = clamp(Math.hypot(lx, y, lz), 0.16, LEG - 0.004);
  const n = 1 / Math.max(1e-4, Math.hypot(lx, y, lz));
  const aim = Math.asin(clamp(-lz * n, -1, 1)), side = Math.atan2(lx, -y);
  const bendHip = Math.acos(clamp((THIGH * THIGH + D * D - SHIN * SHIN) / (2 * THIGH * D), -1, 1));
  const bendKnee = Math.PI - Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - D * D) / (2 * THIGH * SHIN), -1, 1));
  l.hip.rotation.set(aim + bendHip, yaw, side);
  l.knee.rotation.x = -bendKnee;
  if (l.foot) l.foot.rotation.set(clamp(pitch - (aim + bendHip - bendKnee), -0.9, 1.1), -l.side * toeOut, -side);
}

// Death: the knees give way, then the body topples backwards, forwards or to a side
export function animateDeath(r, dt) {
  if (r.deadT === 0) {
    r.fall = { x: Math.random() < 0.65 ? 1 : -1, z: (Math.random() - 0.5) * 0.7, yaw: (Math.random() - 0.5) * 0.5, bend: Math.random() };
    // the body goes the way the bullet pushed it: shot from the front it falls on its back, from behind on its face,
    // from the side it rolls that way; shot in the legs they give way and it drops forward
    const h = r.fallHint;
    if (h && Number.isFinite(h.z)) {
      r.fall.x = h.zone === 'leg' ? -1 : Math.abs(h.z) > 0.25 ? Math.sign(h.z) : r.fall.x;
      r.fall.z = -h.x * 0.9 + (Math.random() - 0.5) * 0.25;
      r.fall.yaw = -h.x * r.fall.x * 0.45 + (Math.random() - 0.5) * 0.2;
      if (h.zone === 'leg') r.fall.bend = 1;
    }
    r.fallHint = null;
    r.twist = 0;
  }
  r.deadT += dt;
  const F = r.fall, t = r.deadT;
  const buckle = smooth(clamp(t / 0.28, 0, 1)), k = clamp((t - 0.1) / 0.6, 0, 1), down = k * k * (1 + 0.06 * Math.sin(k * Math.PI));
  const settle = smooth(clamp((t - 0.45) / 0.5, 0, 1));
  const kneel = buckle * (1 - settle * 0.75);
  const hipY = 0.88 - kneel * 0.23;
  r.rig.rotation.set(F.x * down * Math.PI / 2, F.yaw * down, F.z * down * 0.5);
  r.rig.position.y = 0.13 * down;
  r.torso.position.set(0, hipY, 0);
  r.torso.rotation.set(-F.x * 0.35 * buckle * (1 - settle), F.yaw * buckle, F.z * 0.3 * settle);
  up.set(0, 0.52, 0).applyEuler(r.torso.rotation).add(r.torso.position);
  r.aim.position.copy(up);
  r.aim.rotation.set(-0.7 * buckle * F.x * (1 - settle * 0.6), F.yaw * buckle, F.z * settle);
  if (r.head) r.head.rotation.set(0.35 * buckle * F.x, F.z * settle * 0.5, 0);
  r.legs.forEach((l, i) => {
    const b = kneel + settle * (i ? 0.1 : 0.25 + F.bend * 0.3);
    l.hip.position.set(l.side * 0.092, hipY, 0);
    l.hip.rotation.set(b * 0.8, 0, l.side * 0.12 * settle);
    l.knee.rotation.x = -b * 1.6;
    if (l.foot) l.foot.rotation.set(-0.5 * settle, 0, 0);
  });
  r.tag.visible = false;
}
export function resetDeath(r) {
  r.rig.rotation.set(0, 0, 0); r.rig.position.y = 0; r.tag.visible = true; r.legYaw = null; r.deadT = 0; r.fall = null;
}
