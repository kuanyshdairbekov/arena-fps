// First person: head movement with the steps, a gun that has weight (it lags behind the look,
// kicks, dips on landing), moving parts and reloads done by the left hand, knife strikes.
import * as THREE from 'three';
import { cadence } from './gait.js';
import { swingPose, swingTwist, SWING_MS } from './knife.js';
import { inspectPose, inspectMs, inspectByHand } from './inspect.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
const ramp = (t, a, b) => smooth((t - a) / (b - a));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// how hard each gun kicks: back (m/s), up (rad/s)
const KICK = { rifle: [0.75, 0.9], pistol: [0.7, 2.6], shotgun: [1.7, 2.8], sniper: [1.9, 2.4], rpg: [1.5, 1.6] };
const ELBOW = new THREE.Vector3(0.34, -0.62, 0.12);

export function createViewAnim(viewmodels, poses, weapons) {
  const S = { phase: 0, step: false, aim: 0, sprint: 0, sx: 0, sy: 0, svx: 0, svy: 0, yaw: null, pitch: 0, kz: 0, kzv: 0, kr: 0, krv: 0,
    dip: 0, dipv: 0, roll: 0, stepOff: 0, py: null, lastFire: 0, t: 0, move: 0, air: 0, ins: [0, 0, 0, 0, 0, 0], insK: 0, insHand: false };
  const v = new THREE.Vector3(), e = new THREE.Vector3(), up = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4();
  const h = new THREE.Vector3(), p0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), eu = new THREE.Euler();
  const head = { x: 0, y: 0, roll: 0 };

  // Head: returns the camera offset. Runs before anything is aimed.
  function headBob(dt, me, aiming) {
    S.t += dt;
    const speed = Math.hypot(me.vel.x, me.vel.z), on = me.onGround;
    const right = Math.cos(me.yaw) * me.vel.x - Math.sin(me.yaw) * me.vel.z;
    S.move += ((on ? Math.min(1, speed / 6) : 0) - S.move) * (1 - Math.exp(-9 * dt));
    S.air += ((on ? 0 : 1) - S.air) * (1 - Math.exp(-10 * dt));
    const before = S.phase;
    if (on && speed > 0.5) S.phase = (S.phase + dt * cadence(speed)) % 1;
    S.step = on && speed > 2 && Math.floor(before * 2) !== Math.floor(S.phase * 2);
    // stairs: the eyes glide up instead of jumping from step to step
    if (S.py !== null && on) { const d = me.pos.y - S.py; if (Math.abs(d) > 0.06 && Math.abs(d) < 0.6) S.stepOff -= d; }
    S.py = me.pos.y;
    S.stepOff = clamp(S.stepOff * Math.exp(-9 * dt), -0.5, 0.5);
    if (me.landed) { S.dipv -= Math.min(0.8, me.landed * 0.06); me.landed = 0; }
    S.dipv += (-S.dip * 170 - S.dipv * 19) * dt; S.dip += S.dipv * dt;
    const a = S.move * (aiming ? 0.25 : 1), ph = S.phase * Math.PI * 2;
    S.roll += ((-right * 0.0012) * (aiming ? 0.4 : 1) - S.roll) * (1 - Math.exp(-8 * dt));
    head.x = Math.sin(ph) * 0.003 * a;
    head.y = Math.cos(ph * 2) * 0.005 * a + S.stepOff + S.dip + Math.sin(S.t * 1.5) * 0.002;
    head.roll = S.roll + Math.sin(ph) * 0.0004 * a;
    if (me.sw) head.roll += swingTwist(me.sw.kind, me.sw.t) * 0.05;
    return head;
  }

  const place = (part, x, y, z) => { const b = part.userData.base; part.position.set(b.x + x, b.y + y, b.z + z); };
  // The left hand travels between its grip and another point of the gun
  function hand(P, to, k, dx = 0, dy = 0, dz = 0) {
    if (!P.armL) return;
    const b = P.armL.userData.base;
    P.armL.position.set(b.x + (to[0] - b.x) * k + dx, b.y + (to[1] - b.y) * k + dy, b.z + (to[2] - b.z) * k + dz);
  }

  function gunParts(w, P, me, now, def) {
    const since = now - me.lastFire, empty = me.ammo[w] === 0;
    const t = me.reloading ? clamp(1 - (me.reloadEnd - now) / def.reloadMs, 0, 1) : -1;
    if (P.armL) P.armL.position.copy(P.armL.userData.base);
    if (P.armR) P.armR.position.copy(P.armR.userData.base);
    if (P.mag) { place(P.mag, 0, 0, 0); P.mag.visible = true; }
    if (P.bolt) { P.bolt.rotation.z = 0; place(P.bolt, 0, 0, 0); }
    if (w === 'rifle') place(P.bolt, 0, 0, since < 90 ? Math.sin(since / 90 * Math.PI) * 0.055 : 0);
    if (w === 'pistol') place(P.bolt, 0, 0, since < 110 ? Math.sin(since / 110 * Math.PI) * 0.04 : (empty && t < 0.82 ? 0.036 : 0));
    if (w === 'sniper') place(P.bolt, 0, 0, since < 170 ? Math.sin(since / 170 * Math.PI) * 0.09 : 0); // self-loading
    if (w === 'shotgun') {
      const k = clamp((since / def.fireMs - 0.18) / 0.55, 0, 1), rack = Math.sin(k * Math.PI) * 0.085;
      place(P.pump, 0, 0, rack); hand(P, [0, 0, 0], 0, 0, 0, rack);
      if (t >= 0) { // shells go in one by one
        const c = (t * 4) % 1, at = Math.min(ramp(t, 0, 0.08), 1 - ramp(t, 0.92, 1)), down = Math.sin(c * Math.PI);
        hand(P, [-0.01, -0.085, -0.07], at, 0, -0.2 * down * at, 0.12 * down * at);
      }
    } else if (w === 'rpg') {
      P.warhead.visible = me.ammo.rpg > 0 || t > 0.5;
      const push = t > 0.5 ? 1 - ramp(t, 0.55, 0.8) : 0;
      place(P.warhead, 0, -0.12 * push, -0.2 * push);
      if (t >= 0) hand(P, [0, -0.045, -0.54], Math.min(ramp(t, 0.05, 0.25), 1 - ramp(t, 0.82, 0.98)), 0, -0.3 * Math.sin(ramp(t, 0.1, 0.55) * Math.PI) - 0.12 * push, -0.2 * push);
    } else if (t >= 0 && P.mag) {
      // hand to the magazine, down and out of sight, back with a fresh one, a tap, then the bolt
      const m = P.mag.userData.grab, reach = Math.min(ramp(t, 0.02, 0.14), 1 - ramp(t, 0.86, 0.98));
      const drop = Math.min(ramp(t, 0.16, 0.36), 1 - ramp(t, 0.42, 0.64)), tap = Math.sin(clamp((t - 0.64) / 0.07, 0, 1) * Math.PI) * 0.015;
      const toBolt = Math.min(ramp(t, 0.7, 0.77), 1 - ramp(t, 0.86, 0.94));
      place(P.mag, 0, -0.34 * drop + tap, 0.1 * drop);
      P.mag.visible = drop < 0.985;
      hand(P, m, reach, 0, -0.34 * drop + tap, 0.1 * drop);
      {
        const b = P.armL.position, h = P.bolt.userData.grab, pull = Math.min(ramp(t, 0.77, 0.81), 1 - ramp(t, 0.82, 0.85));
        b.lerp(v.set(h[0], h[1], h[2] + pull * 0.06), toBolt);
        if (w !== 'pistol') place(P.bolt, 0, 0, pull * 0.06); else if (t > 0.77) place(P.bolt, 0, 0, Math.max(pull, empty && t < 0.81 ? 0.9 : 0) * 0.04);
      }
    }
    return t;
  }

  function gun(dt, now, me, aiming, sprinting) {
    const w = me.w, vm = viewmodels[w], def = weapons[w], pose = poses[w], P = vm.userData.parts, isGun = def.type === 'gun';
    const k = (r) => 1 - Math.exp(-r * dt);
    if (S.yaw === null) { S.yaw = me.yaw; S.pitch = me.pitch; }
    // the gun trails the view a little and settles, like something with mass
    const dy = clamp(wrap(me.yaw - S.yaw), -0.25, 0.25), dp = clamp(me.pitch - S.pitch, -0.25, 0.25);
    S.yaw = me.yaw; S.pitch = me.pitch;
    S.svx += (-S.sx * 130 - S.svx * 17) * dt - dy * 1.6; S.sx = clamp(S.sx + S.svx * dt, -0.09, 0.09);
    S.svy += (-S.sy * 130 - S.svy * 17) * dt - dp * 1.6; S.sy = clamp(S.sy + S.svy * dt, -0.07, 0.07);
    S.aim += ((aiming && isGun ? 1 : 0) - S.aim) * k(15);
    // looking the weapon over: anything else the hands have to do ends it, and the gun eases back
    const I = S.ins;
    let ins = me.inspect;
    if (ins && (ins.w !== w || aiming || me.reloading || me.sw || me.nadeAiming || !me.alive || now < me.switchEnd || me.lastFire > ins.at || (ins.t += dt * 1000) >= inspectMs(w))) ins = me.inspect = null;
    if (ins) { inspectPose(w, ins.t, I); S.insHand = inspectByHand(w); S.insK = Math.min(1, ins.t / 280, (inspectMs(w) - ins.t) / 280); }
    else { S.insK *= Math.exp(-16 * dt); const f = Math.exp(-16 * dt); for (let i = 0; i < 6; i++) I[i] = (i > 2 ? wrap(I[i]) : I[i]) * f; }
    S.sprint += ((sprinting && !ins && !me.reloading && now - me.lastFire > 350 ? 1 : 0) - S.sprint) * k(9);
    if (me.lastFire !== S.lastFire) {
      if (isGun && me.lastFire > S.lastFire && me.fired) { const K = KICK[w]; S.kzv += K[0] * (aiming ? 0.6 : 1); S.krv += K[1] * (aiming ? 0.35 : 1); }
      S.lastFire = me.lastFire; me.fired = false;
    }
    S.kzv += (-S.kz * 260 - S.kzv * 24) * dt; S.kz += S.kzv * dt;
    S.krv += (-S.kr * 200 - S.krv * 20) * dt; S.kr += S.krv * dt;

    const a = S.aim, loose = 1 - a * 0.88, ph = S.phase * Math.PI * 2, m = S.move * loose;
    let x = pose.hip[0] + (pose.ads[0] - pose.hip[0]) * a, y = pose.hip[1] + (pose.ads[1] - pose.hip[1]) * a, z = pose.hip[2] + (pose.ads[2] - pose.hip[2]) * a;
    // figure of eight in time with the feet, slow breathing at rest
    x += Math.sin(ph) * 0.007 * m + S.sx * loose * 0.45;
    y += -Math.abs(Math.sin(ph)) * 0.007 * m + Math.sin(S.t * 1.5) * 0.0022 * loose + S.sy * loose * 0.35 - S.dip * 0.35 + S.air * 0.012 * loose;
    z += S.kz;
    let rx = S.kr + S.sy * loose * 0.9 - S.air * 0.03 * loose + Math.sin(ph * 2) * 0.003 * m, ry = S.sx * loose * 0.9 + Math.sin(ph) * 0.004 * m, rz = S.sx * loose * 0.8 + S.roll * 1.5 * loose;
    const sp = S.sprint;
    if (isGun) { x -= 0.05 * sp; y -= 0.05 * sp; z += 0.03 * sp; rx -= 0.2 * sp; ry += 0.55 * sp; rz += 0.18 * sp; x += Math.sin(ph) * 0.009 * sp; y -= Math.abs(Math.cos(ph)) * 0.007 * sp; }
    if (now < me.switchEnd) { const d = smooth((me.switchEnd - now) / 350); y -= 0.28 * d; rx -= 0.7 * d; }
    if (isGun) {
      const t = gunParts(w, P, me, now, def);
      if (t >= 0) {
        const r = Math.min(ramp(t, 0, 0.12), 1 - ramp(t, 0.88, 1)), tip = w === 'rpg' ? 0.12 : 0.28;
        rx += tip * r; rz += (w === 'pistol' ? -0.25 : -0.32) * r; ry += 0.12 * r; y += (w === 'pistol' ? 0.03 : -0.015) * r; x -= 0.04 * r;
        rx += Math.sin(clamp((t - 0.64) / 0.08, 0, 1) * Math.PI) * 0.05;
      }
    } else if (w === 'grenade') {
      P.he.visible = me.nk === 'he'; P.smoke.visible = me.nk === 'smoke'; P.flash.visible = me.nk === 'flash';
      me.throwAnim = Math.max(0, me.throwAnim - dt);
      if (me.nadeAiming) { x += 0.05; y += 0.07; z += 0.12; }
      S.nade = (S.nade || 0) + ((me.nadeAiming ? 0.5 : -me.throwAnim * 3) - (S.nade || 0)) * k(20);
      rx += S.nade;
    } else if (w === 'knife') {
      if (me.sw) {
        me.sw.t += dt * 1000;
        if (me.sw.t >= SWING_MS[me.sw.kind]) me.sw = null;
      }
      const s = swingPose(me.sw ? me.sw.kind : 'slashR', me.sw ? me.sw.t : 0, true);
      x += s[0] - pose.hip[0]; y += s[1] - pose.hip[1]; z += s[2] - pose.hip[2];
      rx += s[3]; ry += s[4] + sp * 0.2; rz += s[5]; y -= sp * 0.03;
    }
    if (P.armL?.userData.baseQ) P.armL.quaternion.copy(P.armL.userData.baseQ);
    if (S.insHand && S.insK > 0.001) {
      // one arm shows the weapon: the hand moves, the wrist bends, the forearm twists about the line to the elbow
      p0.set(x, y, z); q0.setFromEuler(eu.set(rx, ry, rz));
      const g = P.armR.userData.base, ik = smooth(S.insK);
      h.copy(g).applyQuaternion(q0).add(p0); h.x += I[0]; h.y += I[1]; h.z += I[2];
      if (w === 'knife') { // the wrist tips the blade away from the line of the forearm, the grip does not slip
        e.copy(ELBOW).sub(h).applyQuaternion(q2.copy(q0).invert()); e.z = 0;
        vm.quaternion.copy(q0).multiply(q.setFromAxisAngle(v.set(-e.y, e.x, 0).normalize(), I[3]));
      } else vm.quaternion.setFromEuler(eu.set(rx + I[3], ry + I[4], rz));
      vm.quaternion.premultiply(q.setFromAxisAngle(v.copy(h).sub(ELBOW).normalize(), I[5]));
      vm.position.copy(g).applyQuaternion(vm.quaternion).negate().add(h);
      if (P.armL) { // the other hand lets go and drops out of sight; it does not ride on the gun
        v.copy(P.armL.position).applyQuaternion(q0).add(p0); v.y -= 0.32 * ik; v.x -= 0.1 * ik; v.z += 0.08 * ik;
        q2.copy(vm.quaternion).invert();
        P.armL.position.copy(v.sub(vm.position).applyQuaternion(q2));
        P.armL.quaternion.copy(q2).multiply(q0).multiply(P.armL.userData.baseQ);
      }
      if (w !== 'knife' && P.fore) { // the forearm leaves the wrist towards the elbow
        const f = P.fore, b = f.userData.base;
        e.copy(ELBOW).sub(v.copy(b).applyQuaternion(vm.quaternion).add(vm.position)).normalize();
        q2.copy(vm.quaternion).invert(); e.applyQuaternion(q2); up.set(0, 1, 0).applyQuaternion(q2);
        m4.lookAt(e, v.set(0, 0, 0), up); q.setFromRotationMatrix(m4);
        f.quaternion.copy(f.userData.baseQ).slerp(q, ik);
        S.wrist = f.quaternion.angleTo(f.userData.baseQ);
      }
    } else {
      vm.position.set(x + I[0], y + I[1], z + I[2]);
      vm.rotation.set(rx + I[3], ry + I[4], rz + I[5]);
      if (P.fore && w !== 'knife') P.fore.quaternion.copy(P.fore.userData.baseQ);
    }
    if (w === 'knife') {
      // the wrist turns the blade; the forearm keeps pointing back to the elbow
      e.copy(ELBOW).sub(v.copy(P.armR.userData.base).applyQuaternion(vm.quaternion).add(vm.position)).normalize();
      q.copy(vm.quaternion).invert(); e.applyQuaternion(q); up.set(0, 1, 0).applyQuaternion(q);
      m4.lookAt(e, v.set(0, 0, 0), up); P.fore.quaternion.setFromRotationMatrix(m4); P.fore.position.copy(P.armR.userData.base);
      // fist: thumb side towards the blade (-z of the knife), heel of the hand towards the forearm
      ay.set(0, 0, -1); az.copy(e).addScaledVector(ay, -e.dot(ay)).normalize(); ax.crossVectors(ay, az);
      P.armR.quaternion.setFromRotationMatrix(m4.makeBasis(ax, ay, az));
    }
  }
  return { S, headBob, gun };
}
