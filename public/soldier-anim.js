// Recorded animation clips for the modelled soldiers: deaths and hit reactions.
// The clips (public/models/soldiers/clips.json, packed by tools/anim/build_clips.py) were made on one
// soldier. Every soldier has the same bones but its own proportions and rest pose, so a clip is refitted
// to each model the first time that model needs it: every bone is turned from its own rest pose by as
// much as the clip turned the source bone from the source rest pose.
// Walking, aiming and holding the weapon stay with gait.js and soldier-skin.js; a clip takes the whole
// body over only when a soldier dies, and nudges the spine and head when one is hit.
import * as THREE from 'three';

let pack = null;
const fitted = new Map(); // model key -> { clip name -> { n, q: Float32Array, hip: Float32Array } }
const TURN = new THREE.Quaternion(0, 1, 0, 0); // the source soldier faces the other way

export async function loadClips() {
  try {
    const res = await fetch((await import('./assets.js')).asset('/models/soldiers/clips.json'));
    if (!res.ok) throw new Error(res.status);
    const p = await res.json();
    const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
    for (const c of Object.values(p.clips)) {
      const q16 = new Int16Array(bytes(c.q));
      c.q = Float32Array.from(q16, (v) => v / 32767);
      c.hip = new Float32Array(bytes(c.hip));
    }
    pack = p;
  } catch (e) { console.warn('soldier clips', e.message || e); }
}
export const clipsReady = () => !!pack;
export const hasClip = (name) => !!(pack && pack.clips[name]);
export const clipSeconds = (name) => (hasClip(name) ? pack.clips[name].n / pack.fps : 0);

// Call once on a freshly cloned model, before anything has moved its bones.
// B: bones by name. Returns what refitting and restoring need.
export function captureRest(body, B) {
  body.updateWorldMatrix(true, true);
  const inv = body.getWorldQuaternion(new THREE.Quaternion()).invert();
  const world = {}, local = {};
  for (const n in B) {
    world[n] = inv.clone().multiply(B[n].getWorldQuaternion(new THREE.Quaternion()));
    local[n] = B[n].quaternion.clone();
  }
  const up = B.Hips.parent, upQ = inv.clone().multiply(up.getWorldQuaternion(new THREE.Quaternion()));
  const hipsAt = body.worldToLocal(B.Hips.getWorldPosition(new THREE.Vector3()));
  const s = new THREE.Vector3(); up.getWorldScale(s); const bs = new THREE.Vector3(); body.getWorldScale(bs);
  return { world, local, upQ, hips: B.Hips.position.clone(), hipH: hipsAt.y, upScale: s.y / bs.y };
}

const q = new THREE.Quaternion(), d = new THREE.Quaternion(), v = new THREE.Vector3();
function fit(key, R) {
  let set = fitted.get(key);
  if (set) return set;
  set = {};
  const names = pack.bones, nb = names.length;
  // source rest pose in its own model space
  const srcRest = [];
  names.forEach((_, b) => {
    const l = new THREE.Quaternion().fromArray(pack.rest[b]);
    srcRest[b] = pack.parent[b] >= 0 ? srcRest[pack.parent[b]].clone().multiply(l) : l;
  });
  const srcRestInv = srcRest.map((x) => x.clone().invert());
  const srcHipH = pack.hips[1] * pack.unit, k = R.hipH / srcHipH;
  const upInv = R.upQ.clone().invert();
  const W = names.map(() => new THREE.Quaternion()), T = names.map(() => new THREE.Quaternion());
  for (const [name, c] of Object.entries(pack.clips)) {
    const out = new Float32Array(c.n * nb * 4), hip = new Float32Array(c.n * 3);
    for (let f = 0; f < c.n; f++) {
      for (let b = 0; b < nb; b++) {
        q.fromArray(c.q, (f * nb + b) * 4).normalize();
        if (pack.parent[b] >= 0) W[b].copy(W[pack.parent[b]]).multiply(q); else W[b].copy(q);
        // how far the clip has turned this bone from rest, seen in the target's model space
        d.copy(W[b]).multiply(srcRestInv[b]);
        d.premultiply(TURN).multiply(TURN); // TURN is its own inverse up to sign
        T[b].copy(d).multiply(R.world[names[b]] || srcRest[b]);
      }
      for (let b = 0; b < nb; b++) {
        const p = pack.parent[b];
        q.copy(p >= 0 ? T[p] : R.upQ).invert().multiply(T[b]);
        q.toArray(out, (f * nb + b) * 4);
      }
      v.set(c.hip[f * 3] - pack.hips[0], c.hip[f * 3 + 1] - pack.hips[1], c.hip[f * 3 + 2] - pack.hips[2]).multiplyScalar(pack.unit * k);
      v.set(-v.x, v.y, -v.z).applyQuaternion(upInv).divideScalar(R.upScale || 1).add(R.hips);
      v.toArray(hip, f * 3);
    }
    set[name] = { n: c.n, q: out, hip };
  }
  // a step to the left, seen in a mirror, is a step to the right
  for (const [name, c] of Object.entries(pack.clips)) {
    if (c.kind !== 'side') continue;
    const src = set[name], out = new Float32Array(src.q.length), hip = new Float32Array(src.hip.length);
    const twin = names.map((n) => names.indexOf(n.startsWith('Left') ? 'Right' + n.slice(4) : n.startsWith('Right') ? 'Left' + n.slice(5) : n));
    const rest = names.map((n) => R.world[n]), restInv = rest.map((x) => x && x.clone().invert());
    for (let f = 0; f < src.n; f++) {
      for (let b = 0; b < nb; b++) { // model-space turns of this frame
        q.fromArray(src.q, (f * nb + b) * 4);
        const p = pack.parent[b];
        W[b].copy(p >= 0 ? W[p] : R.upQ).multiply(q);
      }
      for (let b = 0; b < nb; b++) {
        const t = twin[b];
        if (!rest[b] || !rest[t]) { T[b].copy(W[b]); continue; }
        d.copy(W[t]).multiply(restInv[t]); // how the opposite bone has turned from rest
        d.set(d.x, -d.y, -d.z, d.w);       // the same turn in the mirror
        T[b].copy(d).multiply(rest[b]);
      }
      for (let b = 0; b < nb; b++) {
        const p = pack.parent[b];
        q.copy(p >= 0 ? T[p] : R.upQ).invert().multiply(T[b]);
        q.toArray(out, (f * nb + b) * 4);
      }
      v.fromArray(src.hip, f * 3).sub(R.hips).applyQuaternion(R.upQ); v.x = -v.x;
      v.applyQuaternion(upInv).add(R.hips).toArray(hip, f * 3);
    }
    set[name + '_r'] = { n: src.n, q: out, hip };
  }
  fitted.set(key, set);
  return set;
}

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3();
function frameOf(c, t) {
  const x = Math.min(c.n - 1, Math.max(0, t * pack.fps)), f = Math.min(c.n - 2, Math.floor(x));
  return [Math.max(0, f), x - Math.max(0, f)];
}

// ---------- death: the clip owns the whole body ----------
// S: r.skinned. Remembers the pose of this instant so the clip is eased into, not snapped to.
export function startDeath(S, name, speed = 1) {
  if (!pack || !pack.clips[name] || !S.R) return false;
  const from = {};
  for (const n of pack.bones) if (S.B[n]) from[n] = S.B[n].quaternion.clone();
  S.death = { clip: fit(S.key, S.R)[name], t: 0, speed, from, hips: S.B.Hips.position.clone(), travel: 1 };
  return true;
}
export function stepDeath(S, dt) {
  const D = S.death;
  if (!D) return;
  D.t += dt * D.speed;
  const c = D.clip, nb = pack.bones.length, [f, a] = frameOf(c, D.t);
  // The fall starts from the pose of the moment of death (crouched, mid-stride, in the air): at first the clip
  // only adds its own movement to that pose, and the recorded pose itself takes over as the body goes down.
  const ease = Math.min(1, Math.max(0, (D.t - 0.22) / 0.5)), e = ease * ease * (3 - 2 * ease);
  for (let b = 0; b < nb; b++) {
    const bone = S.B[pack.bones[b]];
    if (!bone) continue;
    qa.fromArray(c.q, (f * nb + b) * 4); qb.fromArray(c.q, ((f + 1) * nb + b) * 4);
    qa.slerp(qb, a);
    if (e < 1) {
      qb.fromArray(c.q, b * 4).invert(); // the clip's first frame
      if (b === 0) d.copy(qa).multiply(qb).multiply(D.from[pack.bones[b]]); // the hips turn as a whole body
      else d.copy(D.from[pack.bones[b]]).multiply(qb).multiply(qa);
      bone.quaternion.copy(d).slerp(qa, e);
    } else bone.quaternion.copy(qa);
  }
  va.fromArray(c.hip, f * 3); vb.fromArray(c.hip, (f + 1) * 3); va.lerp(vb, a);
  if (D.travel < 1) { // not enough room: the body goes down closer to where it stood
    const h = S.R.hips;
    va.x = h.x + (va.x - h.x) * D.travel; va.z = h.z + (va.z - h.z) * D.travel;
  }
  if (e < 1) { vb.fromArray(c.hip, 0); vb.x = va.x - vb.x; vb.y = va.y - vb.y; vb.z = va.z - vb.z; S.B.Hips.position.copy(D.hips).add(vb).lerp(va, e); } else S.B.Hips.position.copy(va);
}
// Back on their feet: every bone the clip moved returns to rest, then the gait drives the body again.
export function endDeath(S) {
  if (!S.death) return;
  S.death = null;
  for (const n in S.R.local) S.B[n].quaternion.copy(S.R.local[n]);
  S.B.Hips.position.copy(S.R.hips);
}

// ---------- hit reaction: laid over the walking body ----------
export function startReact(S, name, strength = 1) {
  if (!pack || !pack.clips[name] || !S.R || S.death) return false;
  S.react = { clip: fit(S.key, S.R)[name], t: 0, strength };
  return true;
}
// Time moves once a frame; the pose is laid on in two places inside driveSkin (soldier-skin.js): the spine
// before the arms reach for the weapon, so the hands stay on it, and the head after it has been turned.
export function tickReact(S, dt) {
  const A = S.react;
  if (!A) return;
  A.t += dt;
  if (A.t >= LEN) { S.react = null; for (const n of SPINE) if (S.B[n] && !(S.loco && LOCO.includes(n))) S.B[n].quaternion.copy(S.R.local[n]); }
}
const LEN = 0.55, SPINE = ['Spine02', 'Spine01', 'Spine', 'LeftShoulder', 'RightShoulder'], HEAD = ['neck', 'Head'];
export function applyReact(S, head) {
  const A = S.react;
  if (!A) return;
  const w = A.strength * Math.min(1, A.t / 0.06) * (1 - A.t / LEN) ** 1.5;
  const c = A.clip, nb = pack.bones.length, [f, a] = frameOf(c, 0.1 + A.t * 1.4);
  for (const n of head ? HEAD : SPINE) {
    const b = pack.bones.indexOf(n), bone = S.B[n];
    if (b < 0 || !bone) continue;
    qa.fromArray(c.q, (f * nb + b) * 4); qb.fromArray(c.q, ((f + 1) * nb + b) * 4);
    qa.slerp(qb, a);
    // how far the clip has this bone from its rest, added on top of where the gait put it
    d.copy(S.R.local[n]).invert().multiply(qa);
    qb.identity().slerp(d, w);
    if (n !== 'Head' && !(S.loco && pack.bones.indexOf(n) >= 0 && LOCO.includes(n))) bone.quaternion.copy(S.R.local[n]); // only the head is posed by the gait
    bone.quaternion.multiply(qb);
  }
}

// ---------- walking, running, standing: the legs, hips and spine come from recorded cycles ----------
// Every moving clip is one cycle of two steps stored at the same length and starting at the same moment
// of the step, so any of them can be mixed at one shared phase. The phase is the gait's own (gait.js),
// which keeps the pace of the steps tied to the speed over the ground and to the footstep sounds.
// The arms, the weapon and the head are placed afterwards by soldier-skin.js as before.
const LOCO = ['Hips', 'Spine02', 'Spine01', 'Spine', 'neck', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'];
let locoIdx = null;
export const locoReady = () => !!(pack && pack.clips.idle && pack.clips.walk && pack.clips.run);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const W8 = {}; // target weights of this frame, by clip name
const acc = new THREE.Quaternion(), hipAcc = new THREE.Vector3();
// st: { phase 0..1, v m/s, fwd, right (speed along the body's own axes), crouch 0..1, air 0..1, female, t seconds }
export function applyLoco(S, st, dt) {
  const set = fit(S.key, S.R), has = (n) => !!set[n];
  if (!locoIdx) locoIdx = LOCO.map((n) => pack.bones.indexOf(n));
  const L = S.loco || (S.loco = { w: {}, t: Math.random() * 4 });
  L.t += dt;
  const f = (n) => (st.female && has(n + '_f') ? n + '_f' : n);
  for (const n in W8) W8[n] = 0;
  const v = st.v, move = clamp01((v - 0.3) / 0.9), inv = v > 0.05 ? 1 / v : 0;
  const cf = st.fwd * inv, cr = st.right * inv;
  let wF = Math.max(0, cf) ** 2, wB = Math.max(0, -cf) ** 2, wS = cr * cr;
  if (!has('back')) { wF += wB; wB = 0; }
  if (!has('side')) { wF += wS; wS = 0; }
  const sum = wF + wB + wS || 1;
  const air = has('jump') ? st.air : 0, crouch = has('crouch') ? st.crouch : 0;
  const ground = 1 - air, up = 1 - crouch;
  const run = clamp01((v - 2.4) / 2.2), sprint = has('sprint') ? clamp01((v - 6.6) / 1.2) : 0;
  const fw = ground * up * move * wF / sum;
  W8[f('walk')] = (W8[f('walk')] || 0) + fw * (1 - run);
  W8[f('run')] = (W8[f('run')] || 0) + fw * run * (1 - sprint);
  if (sprint) W8.sprint = fw * run * sprint;
  if (wB) { // backwards: a walk, and above a walk's pace a run
    const b = ground * up * move * wB / sum, br = has('back_run') ? run : 0;
    W8.back = b * (1 - br);
    if (br) W8.back_run = b * br;
  }
  if (wS) W8[cr < 0 ? 'side' : 'side_r'] = ground * up * move * wS / sum;
  W8[f('idle')] = (W8[f('idle')] || 0) + ground * up * (1 - move);
  if (crouch) { // crouched: its own cycle for each way of going; standing still it is the forward one, settled
    const c = ground * crouch, go = move * (wB && has('crouch_back') ? wB / sum : 0), sd = move * (wS && has('crouch_side') ? wS / sum : 0);
    W8.crouch = c * (1 - go - sd);
    if (go) W8.crouch_back = c * go;
    if (sd) W8[cr < 0 ? 'crouch_side' : 'crouch_side_r'] = c * sd;
  }
  if (air) { // off the ground: legs gathered on the way up (a stride kept in a running jump), reaching for the ground after the top
    L.airT = (L.airT || 0) + dt;
    const down = has('fall') ? clamp01((L.airT - 0.38) / 0.25) : 0;
    const stride = has('jump_run') ? clamp01((st.fwd - 2) / 2) * 0.8 : 0;
    W8.jump = air * (1 - down) * (1 - stride);
    if (stride) W8.jump_run = air * (1 - down) * stride;
    if (down) W8.fall = air * down;
  } else L.airT = 0;
  // weights ease towards their targets so that a change of pace is a blend, not a cut
  const k = 1 - Math.exp(-12 * dt);
  let total = 0;
  for (const n in W8) { const w = L.w[n] || 0; L.w[n] = w + (W8[n] - w) * (dt > 0 ? k : 1); if (L.w[n] < 0.004 && !W8[n]) L.w[n] = 0; total += L.w[n]; }
  if (total < 1e-4) return false;
  // a crouching soldier who stops settles with both feet down
  const still = 1 - move, half = Math.round(st.phase * 2) / 2;
  const nb = pack.bones.length;
  hipAcc.set(0, 0, 0);
  let first = true;
  for (let i = 0; i < LOCO.length; i++) {
    const b = locoIdx[i], bone = S.B[LOCO[i]];
    if (b < 0 || !bone) continue;
    let sumW = 0;
    for (const n in L.w) {
      const w = L.w[n];
      if (!w) continue;
      const c = set[n], kind = pack.clips[n.replace(/_r$/, '')].kind;
      let x;
      if (kind === 'loop') x = ((L.t * pack.fps) % (c.n - 1));
      else if (kind === 'pose') x = 0;
      else { const ph = n.startsWith('crouch') ? st.phase + (half - st.phase) * still : st.phase; x = (((ph % 1) + 1) % 1) * (c.n - 1); }
      const f0 = Math.min(c.n - 2, Math.floor(x)), a = x - f0;
      qa.fromArray(c.q, (f0 * nb + b) * 4); qb.fromArray(c.q, ((f0 + 1) * nb + b) * 4);
      if (qa.dot(qb) < 0) qb.set(-qb.x, -qb.y, -qb.z, -qb.w);
      qa.set(qa.x + (qb.x - qa.x) * a, qa.y + (qb.y - qa.y) * a, qa.z + (qb.z - qa.z) * a, qa.w + (qb.w - qa.w) * a);
      if (sumW === 0) acc.set(qa.x * w, qa.y * w, qa.z * w, qa.w * w);
      else { const s = acc.dot(qa) < 0 ? -w : w; acc.set(acc.x + qa.x * s, acc.y + qa.y * s, acc.z + qa.z * s, acc.w + qa.w * s); }
      sumW += w;
      if (first) { va.fromArray(c.hip, f0 * 3); vb.fromArray(c.hip, (f0 + 1) * 3); hipAcc.addScaledVector(va.lerp(vb, a), w); }
    }
    first = false;
    bone.quaternion.copy(acc).normalize();
  }
  S.B.Hips.position.copy(hipAcc).divideScalar(total);
  return true;
}
