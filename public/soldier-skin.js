// Modelled soldiers (public/models/soldiers/*.glb, built by tools/blender/build_soldier.py).
// The game keeps its own jointed figure for every player: gait.js moves its hips, knees, feet,
// torso and head, people.js places its arms on the weapon. A modelled soldier is a skin worn over
// that figure: each frame its bones are turned to match the figure's joints, and the figure's own
// meshes are hidden. If a file is missing the built-in figure simply stays.
import { captureRest, applyReact, locoReady, applyLoco } from './soldier-anim.js';
import * as THREE from 'three';
import { BODY } from './ballistics.js';

const SOLE = 0.047; // height of the built-in figure's ankle (gait.js)
const models = new Map(), loading = new Map();
let cloneSkinned = null, loader = null, lowFiles = false;

// Gets the loader ready and fetches the characters named (the rest arrive when someone wears them)
export async function loadSoldiers({ low = false, ids = [] } = {}) {
  lowFiles = low;
  try {
    const [assets, utils] = await Promise.all([import('./assets.js'), import('three/addons/utils/SkeletonUtils.js')]);
    loader = await assets.glbLoader(); cloneSkinned = utils.clone;
  } catch (e) { console.warn('soldier models', e); return; }
  await Promise.all(ids.map(needSoldier));
}
// Resolves once the character's model is here (or could not be loaded)
export function needSoldier(id) {
  if (!loader || models.has(id)) return Promise.resolve();
  if (!loading.has(id)) loading.set(id, loader.loadAsync(`/models/soldiers/${id}${lowFiles ? '-low' : ''}.glb`).then(({ scene }) => {
    scene.traverse((o) => { if (o.isMesh) { o.castShadow = !lowFiles; o.receiveShadow = true; o.frustumCulled = false; } });
    models.set(id, scene);
  }).catch((e) => console.warn('soldier model', id, e.message || e)));
  return loading.get(id);
}
export const soldierReady = (id) => models.has(id);

const q = new THREE.Quaternion(), pq = new THREE.Quaternion(), v = new THREE.Vector3(), v2 = new THREE.Vector3();
const A = new THREE.Vector3(), E = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3(), P = new THREE.Vector3(), D = new THREE.Vector3();
const bodyQ = new THREE.Quaternion();

// Puts the skin on a player's figure. r: { rig, torso, head, legs, arms, aim }
export function wearSkin(r, id) {
  const src = models.get(id);
  if (!src || r.skinned) return !!r.skinned;
  const body = cloneSkinned(src);
  r.rig.add(body);
  body.updateMatrixWorld(true);
  const B = {};
  body.traverse((o) => { if (o.isBone) B[o.name] = o; });
  const need = ['Hips', 'Head', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];
  if (need.some((n) => !B[n])) { r.rig.remove(body); console.warn('soldier model: bones missing'); return false; }
  body.getWorldQuaternion(bodyQ);
  const inv = bodyQ.clone().invert();
  // how every driven bone is turned in the rest pose, and where it sits, in the model's own frame
  const rest = {}, at = {};
  for (const n of need) {
    rest[n] = inv.clone().multiply(B[n].getWorldQuaternion(new THREE.Quaternion()));
    at[n] = body.worldToLocal(B[n].getWorldPosition(new THREE.Vector3()));
  }
  const limb = ([up, lo, end]) => ({
    up: B[up], lo: B[lo], end: B[end], names: [up, lo, end],
    l1: at[up].distanceTo(at[lo]), l2: at[lo].distanceTo(at[end]),
    d1: at[lo].clone().sub(at[up]).normalize(), d2: at[end].clone().sub(at[lo]).normalize(),
    p1: B[lo].position.clone(), p2: B[end].position.clone(),
  });
  const legs = [['LeftUpLeg', 'LeftLeg', 'LeftFoot'], ['RightUpLeg', 'RightLeg', 'RightFoot']].map(limb);
  for (const l of legs) l.ankle = at[l.names[2]].y - SOLE; // the model's ankle is higher than the figure's
  const mid = at.LeftUpLeg.clone().add(at.RightUpLeg).multiplyScalar(0.5);
  const arms = [['RightArm', 'RightForeArm', 'RightHand'], ['LeftArm', 'LeftForeArm', 'LeftHand']].map(limb);
  for (const l of r.legs) l.hip.visible = false;
  r.torso.visible = false; r.arms.out.visible = false;
  r.skinned = { body, B, rest, hipsOff: at.Hips.clone().sub(mid), legs, arms, key: id, R: captureRest(body, B) };
  return true;
}

function turn(bone, world) { // gives a bone a rotation in the world
  bone.parent.getWorldQuaternion(pq);
  bone.quaternion.copy(pq.invert().multiply(world));
}
const from = new THREE.Quaternion(), al = new THREE.Quaternion();
function follow(bone, joint, rest) { // the bone turns exactly as the figure's joint has turned from its rest pose
  joint.getWorldQuaternion(from);
  turn(bone, q.copy(from).multiply(rest));
}
function point(bone, rest, dirRest, dir) { // the bone points along dir with the least twist from its rest pose
  v2.copy(dirRest).applyQuaternion(bodyQ);
  al.setFromUnitVectors(v2, dir);
  turn(bone, q.copy(al).multiply(bodyQ).multiply(rest));
}

// Shoulder or hip where the model has it, the end at T, the middle joint bent towards E.
// The built-in limbs stretch to reach, so these do too.
function reach(M, rest) {
  M.up.getWorldPosition(A);
  const d = Math.max(0.05, A.distanceTo(T)), k = Math.max(1, d / ((M.l1 + M.l2) * 0.995));
  M.lo.position.copy(M.p1).multiplyScalar(k); M.end.position.copy(M.p2).multiplyScalar(k);
  const l1 = M.l1 * k, l2 = M.l2 * k;
  N.copy(T).sub(A).normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  P.copy(E).sub(A); P.addScaledVector(N, -P.dot(N));
  if (P.lengthSq() < 1e-8) P.set(0, 0, -1).applyQuaternion(bodyQ);
  P.normalize();
  E.copy(A).addScaledVector(N, along).addScaledVector(P, out);
  point(M.up, rest[M.names[0]], M.d1, v.copy(E).sub(A).normalize()); M.up.updateWorldMatrix(false, true);
  point(M.lo, rest[M.names[1]], M.d2, v.copy(T).sub(E).normalize()); M.lo.updateWorldMatrix(false, true);
}

// Call after the figure has been posed for this frame
const UP = new THREE.Vector3(0, 1, 0);
const st = { phase: 0, v: 0, fwd: 0, right: 0, crouch: 0, air: 0, female: false }, neck = new THREE.Vector3(), was = new THREE.Vector3(), fq = new THREE.Quaternion();
// Legs, hips and spine from the recorded cycles (soldier-anim.js). The built-in figure still decides the pace
// of the steps, the crouch, the jump and where the weapon is held; the weapon then moves with the recorded
// body, so that the shoulders and the hands stay together.
function walkFromClips(r, S, dt) {
  const { B } = S;
  // where the base of the neck is with the hips on the figure and the spine at rest
  if (!S.neckAt) {
    for (const n of ['Spine02', 'Spine01', 'Spine', 'neck']) if (B[n]) B[n].quaternion.copy(S.R.local[n]);
    B.Hips.updateWorldMatrix(false, true);
    S.neckAt = r.torso.worldToLocal((B.neck || B.Head).getWorldPosition(new THREE.Vector3()));
  }
  const yaw = r.group.rotation.y, sin = Math.sin(yaw), cos = Math.cos(yaw);
  st.phase = r.phase; st.v = Math.hypot(r.vx, r.vz);
  st.fwd = -sin * r.vx - cos * r.vz; st.right = cos * r.vx - sin * r.vz;
  st.crouch = r.crouchK; st.air = r.airK; st.female = String(r.skin || S.key)[0] === 'f';
  if (r.turning && st.v < 0.5) { st.v = 1.1; st.fwd = 1.1; st.right = 0; } // stepping round on the spot
  if (!applyLoco(S, st, dt)) return false;
  B.Hips.parent.updateWorldMatrix(true, false);
  // standing, the feet stay where they are while the soldier looks around: the hips lag behind, the chest does not
  const lag = r.legYaw === null ? 0 : Math.atan2(Math.sin(r.legYaw - yaw), Math.cos(r.legYaw - yaw)) * (1 - r.moveK);
  if (Math.abs(lag) > 0.01) {
    B.Hips.parent.getWorldQuaternion(pq);
    B.Hips.quaternion.premultiply(pq).premultiply(fq.setFromAxisAngle(UP, lag)).premultiply(q.copy(pq).invert());
    const top = B.Spine || B.Spine01;
    if (top) {
      B.Hips.updateWorldMatrix(false, true);
      top.parent.getWorldQuaternion(pq);
      top.quaternion.premultiply(pq).premultiply(fq.setFromAxisAngle(UP, -lag)).premultiply(q.copy(pq).invert());
    }
  }
  if (r.landK > 0.01 || r.flinchQ) {
    if (r.landK > 0.01) { // the knees take a landing
      B.Hips.parent.localToWorld(v.copy(B.Hips.position)); v.y -= r.landK * 0.16;
      B.Hips.position.copy(B.Hips.parent.worldToLocal(v));
    }
    if (r.flinchQ) { // a hit knocks the whole body
      r.rig.getWorldQuaternion(pq);
      fq.copy(pq).multiply(r.flinchQ).multiply(q.copy(pq).invert());
      B.Hips.parent.getWorldQuaternion(pq);
      B.Hips.quaternion.premultiply(pq).premultiply(fq).premultiply(q.copy(pq).invert());
    }
  }
  B.Hips.updateWorldMatrix(false, true);
  keepHead(r, S, dt);
  // the weapon rides on the shoulders of the recorded body
  (B.neck || B.Head).getWorldPosition(neck);
  r.torso.localToWorld(was.copy(S.neckAt));
  r.aim.parent.worldToLocal(neck); r.aim.parent.worldToLocal(was);
  r.aim.position.add(neck.sub(was));
  r.aim.updateWorldMatrix(false, true);
  return true;
}

// The head is hit where the game counts it (BODY in ballistics.js: upright when standing, 1.12 m up when
// crouched), whatever the recorded cycle does: a sidestep recorded half crouched, a crouch recorded
// half standing and a jump recorded at its top all had the head a foot away from the place a bullet
// had to go. The hips move by what is missing and the legs bend or straighten to keep the feet where
// they were. The correction is eased, so the head still bobs with the steps around the right place.
const headAt = new THREE.Vector3(), headEnd = new THREE.Vector3(), shiftW = new THREE.Vector3();
const footAt = [new THREE.Vector3(), new THREE.Vector3()], kneeAt = [new THREE.Vector3(), new THREE.Vector3()], footQ = [new THREE.Quaternion(), new THREE.Quaternion()];
function keepHead(r, S, dt) {
  const { B } = S, ck = r.crouchK || 0, air = r.airK || 0;
  // first the back: from the hips to the neck it leans as far forward as the body the game counts
  // (a little when standing, a little more when crouched), not as far as the recorded mover leaned
  const low = B.Spine02 || B.Spine01 || B.Spine, nk = B.neck || B.Head;
  if (low && nk) {
    B.Hips.getWorldPosition(A); nk.getWorldPosition(P);
    N.copy(P).sub(A).normalize();
    D.set(0, 1, -(0.04 + 0.16 * ck)).normalize().applyQuaternion(r.group.quaternion);
    const L = S.lean || (S.lean = new THREE.Quaternion());
    L.slerp(al.setFromUnitVectors(N, D), dt > 0 ? 1 - Math.exp(-7 * dt) : 1);
    low.parent.getWorldQuaternion(pq);
    low.quaternion.premultiply(pq).premultiply(L).premultiply(q.copy(pq).invert());
    low.updateWorldMatrix(false, true);
  }
  B.Head.getWorldPosition(headAt);
  if (B.head_end) headAt.add(B.head_end.getWorldPosition(headEnd)).multiplyScalar(0.5); else headAt.y += 0.13;
  r.group.worldToLocal(headAt); // x to the soldier's left, y up from the feet, -z the way they face
  const hs = BODY.stand.head, hc = BODY.crouch.head;
  const wantY = hs[1] + (hc[1] - hs[1]) * ck - 0.03, wantZ = -(hs[2] + (hc[2] - hs[2]) * ck);
  const F = S.fit || (S.fit = new THREE.Vector3(-headAt.x, wantY - headAt.y, wantZ - headAt.z));
  const k = dt > 0 ? 1 - Math.exp(-7 * dt) : 1;
  F.x += (-headAt.x - F.x) * k; F.y += (wantY - headAt.y - F.y) * k; F.z += (wantZ - headAt.z - F.z) * k;
  if (F.lengthSq() < 1e-5) return;
  S.legs.forEach((L, i) => {
    L.end.getWorldPosition(footAt[i]); L.end.getWorldQuaternion(footQ[i]);
    // which way the knee points: away from the line from the hip to the ankle, and always somewhat forward
    L.up.getWorldPosition(A).add(footAt[i]).multiplyScalar(0.5);
    L.lo.getWorldPosition(kneeAt[i]).sub(A);
    if (kneeAt[i].lengthSq() > 1e-6) kneeAt[i].normalize();
    kneeAt[i].add(v.set(0, 0, -0.7).applyQuaternion(r.group.quaternion)).normalize();
  });
  r.group.localToWorld(shiftW.copy(F)).sub(r.group.localToWorld(v.set(0, 0, 0)));
  B.Hips.parent.localToWorld(v.copy(B.Hips.position)).add(shiftW);
  B.Hips.position.copy(B.Hips.parent.worldToLocal(v));
  B.Hips.updateWorldMatrix(false, true);
  S.body.getWorldQuaternion(bodyQ);
  S.legs.forEach((L, i) => {
    // off the ground the legs go with the body
    T.copy(footAt[i]).addScaledVector(shiftW, air);
    L.up.getWorldPosition(E).add(T).multiplyScalar(0.5).add(kneeAt[i]);
    reach(L, S.rest);
    turn(L.end, footQ[i]);
  });
  B.Hips.updateWorldMatrix(false, true);
}

export function driveSkin(r, dt = 0.016) {
  const S = r.skinned;
  if (!S) return;
  const { B, rest } = S;
  r.rig.updateWorldMatrix(true, true);
  S.body.getWorldQuaternion(bodyQ);
  // pelvis and spine follow the torso
  follow(B.Hips, r.torso, rest.Hips);
  r.torso.localToWorld(v.copy(S.hipsOff));
  B.Hips.position.copy(B.Hips.parent.worldToLocal(v));
  const clips = locoReady() && walkFromClips(r, S, dt);
  applyReact(S, false); // a hit bends the spine before the arms and head are placed
  B.Hips.updateWorldMatrix(false, true);
  if (r.head) follow(B.Head, r.head, rest.Head);
  applyReact(S, true);
  if (!clips) r.legs.forEach((l, i) => {
    const L = S.legs[i];
    l.knee.getWorldPosition(E);
    l.foot.getWorldPosition(T); T.y += L.ankle;
    // the knee leads: push the hint forward of the hip-ankle line so a straight leg still bends the right way
    E.add(v.set(0, 0, -0.3).applyQuaternion(l.hip.getWorldQuaternion(from)));
    reach(L, rest);
    follow(L.end, l.foot, rest[L.names[2]]);
  });
  r.arms.forEach((a, i) => {
    const M = S.arms[i], J = a.joints;
    if (!J) return;
    r.aim.localToWorld(E.copy(J[1]));
    r.aim.localToWorld(T.copy(J[2])); r.aim.localToWorld(D.copy(J[2]).add(J[3])); D.sub(T).normalize();
    T.addScaledVector(D, -0.07); // the wrist sits behind the grip
    reach(M, rest);
    point(M.end, rest[M.names[2]], M.d2, D);
  });
}
