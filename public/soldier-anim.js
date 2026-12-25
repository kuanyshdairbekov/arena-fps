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
    const res = await fetch('/models/soldiers/clips.json');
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
  const ease = Math.min(1, D.t / 0.14), e = ease * ease * (3 - 2 * ease);
  for (let b = 0; b < nb; b++) {
    const bone = S.B[pack.bones[b]];
    if (!bone) continue;
    qa.fromArray(c.q, (f * nb + b) * 4); qb.fromArray(c.q, ((f + 1) * nb + b) * 4);
    qa.slerp(qb, a);
    if (e < 1) bone.quaternion.copy(D.from[pack.bones[b]]).slerp(qa, e); else bone.quaternion.copy(qa);
  }
  va.fromArray(c.hip, f * 3); vb.fromArray(c.hip, (f + 1) * 3); va.lerp(vb, a);
  if (D.travel < 1) { // not enough room: the body goes down closer to where it stood
    const h = S.R.hips;
    va.x = h.x + (va.x - h.x) * D.travel; va.z = h.z + (va.z - h.z) * D.travel;
  }
  if (e < 1) S.B.Hips.position.copy(D.hips).lerp(va, e); else S.B.Hips.position.copy(va);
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
  if (A.t >= LEN) { S.react = null; for (const n of SPINE) if (S.B[n]) S.B[n].quaternion.copy(S.R.local[n]); }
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
    if (n !== 'Head') bone.quaternion.copy(S.R.local[n]); // only the head is posed by the gait
    bone.quaternion.multiply(qb);
  }
}
