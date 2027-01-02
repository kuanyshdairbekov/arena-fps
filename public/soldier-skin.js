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
let cloneSkinned = null, loader = null, lowFiles = false, shadowsOn = true;

// Gets the loader ready and fetches the characters named (the rest arrive when someone wears them)
export async function loadSoldiers({ low = false, shadows = !low, ids = [] } = {}) {
  lowFiles = low; shadowsOn = shadows;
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
    scene.traverse((o) => { if (o.isMesh) { o.castShadow = shadowsOn; o.receiveShadow = true; o.frustumCulled = false; } });
    try { curlHands(scene); } catch (e) { console.warn('soldier hands', id, e.message || e); }
    models.set(id, scene);
  }).catch((e) => console.warn('soldier model', id, e.message || e)));
  return loading.get(id);
}
export const soldierReady = (id) => models.has(id);

// The models have no finger bones: the hands come out of the generator flat and open, and a flat hand
// laid on a rifle sticks out past it like a paddle. A soldier always holds something, so the fingers are
// bent once, in the mesh itself, when the model arrives: everything past the knuckles turns towards the
// palm, and the outer half of the fingers turns once more. Also notes which way each palm faces
// (scene.userData.palm), so that the hand can be laid on the weapon palm first.
const CURL = [[0.4, 1.15], [0.62, 1.2], [0.82, 0.6]]; // [share of the hand's length where the joint is, radians]
function curlHands(scene) {
  scene.updateMatrixWorld(true);
  const palm = scene.userData.palm = {};
  const toRoot = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  scene.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const g = mesh.geometry, pos = g.attributes.position, nor = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    if (!pos || !si || !sw) return;
    const M = mesh.matrixWorld, Mi = new THREE.Matrix4().copy(M).invert(), nM = new THREE.Matrix3().getNormalMatrix(M), nMi = new THREE.Matrix3().getNormalMatrix(Mi);
    for (const side of ['Left', 'Right']) {
      const hb = mesh.skeleton.bones.findIndex((b) => b.name === side + 'Hand'), fore = mesh.skeleton.bones.find((b) => b.name === side + 'ForeArm');
      if (hb < 0 || !fore) continue;
      const H = mesh.skeleton.bones[hb].getWorldPosition(new THREE.Vector3());
      const dir = H.clone().sub(fore.getWorldPosition(new THREE.Vector3())).normalize();
      // the hand's own vertices, in the world
      const ids = [], pts = [];
      const p = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hb) w += sw.getComponent(i, k);
        if (w < 0.5) continue;
        p.fromBufferAttribute(pos, i).applyMatrix4(M);
        if (p.clone().sub(H).dot(dir) < 0.01) continue;
        ids.push(i); pts.push(p.clone());
      }
      if (pts.length < 12) continue;
      let len = 0; const c = new THREE.Vector3();
      for (const q of pts) { len = Math.max(len, q.clone().sub(H).dot(dir)); c.add(q); }
      c.divideScalar(pts.length);
      // the palm faces the way the hand is thinnest (across the fingers it is wide, along them long)
      let best = null, bestVar = Infinity;
      const side1 = new THREE.Vector3(0, 1, 0).cross(dir); if (side1.lengthSq() < 0.01) side1.set(1, 0, 0).cross(dir); side1.normalize();
      const side2 = dir.clone().cross(side1).normalize();
      for (let a = 0; a < 36; a++) {
        const n = side1.clone().multiplyScalar(Math.cos(a * Math.PI / 36)).addScaledVector(side2, Math.sin(a * Math.PI / 36));
        let s = 0; for (const q of pts) { const d = q.clone().sub(c).dot(n); s += d * d; }
        if (s < bestVar) { bestVar = s; best = n; }
      }
      // of its two faces the palm is the one turned down and towards the body
      const inward = new THREE.Vector3(-Math.sign(H.x - scene.getWorldPosition(new THREE.Vector3()).x) * 0.6, -0.8, 0);
      if (best.dot(inward) < 0) best.negate();
      const axis = dir.clone().cross(best).normalize();
      const nrm = new THREE.Vector3();
      const pivot = new THREE.Vector3(), mid = c.clone().sub(H).dot(best); // the joints lie in the middle of the hand's thickness, a little to the palm's side
      for (let j = 0; j < ids.length; j++) {
        const i = ids[j], q = pts[j];
        if (nor) nrm.fromBufferAttribute(nor, i).applyMatrix3(nM).normalize();
        // the outermost joint first: each joint then carries everything beyond it, already bent
        const along = q.clone().sub(H).dot(dir);
        for (let j = CURL.length - 1; j >= 0; j--) {
          const start = len * CURL[j][0];
          if (along <= start) continue;
          // a soft joint: the turn grows over the first centimetre, so the skin does not tear
          const k = Math.min(1, (along - start) / 0.01);
          pivot.copy(H).addScaledVector(dir, start).addScaledVector(best, mid + 0.006).addScaledVector(axis, q.clone().sub(H).dot(axis));
          q.sub(pivot).applyAxisAngle(axis, CURL[j][1] * k).add(pivot);
          if (nor) nrm.applyAxisAngle(axis, CURL[j][1] * k);
        }
        p.copy(q).applyMatrix4(Mi); pos.setXYZ(i, p.x, p.y, p.z);
        if (nor) { nrm.applyMatrix3(nMi).normalize(); nor.setXYZ(i, nrm.x, nrm.y, nrm.z); }
      }
      pos.needsUpdate = true; if (nor) nor.needsUpdate = true;
      if (!palm[side]) palm[side] = best.clone().transformDirection(toRoot);
    }
  });
}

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
  for (const n of ['Spine02', 'neck']) if (B[n]) rest[n] = inv.clone().multiply(B[n].getWorldQuaternion(new THREE.Quaternion()));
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
  arms.forEach((M, i) => { const n = src.userData.palm?.[i ? 'Left' : 'Right']; M.palm = n ? n.clone().addScaledVector(M.d2, -n.dot(M.d2)).normalize() : null; });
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

// The bone points along dir and what was turned towards sideRest in the rest pose is turned towards side
const palmW = new THREE.Vector3();
const m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), c1 = new THREE.Vector3(), c2 = new THREE.Vector3(), c3 = new THREE.Vector3();
function lay(bone, rest, dirRest, sideRest, dir, side) {
  c1.copy(dirRest).applyQuaternion(bodyQ); c2.copy(sideRest).applyQuaternion(bodyQ); c3.crossVectors(c1, c2);
  m1.makeBasis(c1, c2, c3);
  c3.crossVectors(dir, side);
  m2.makeBasis(dir, side, c3).multiply(m1.transpose());
  turn(bone, q.copy(al.setFromRotationMatrix(m2)).multiply(bodyQ).multiply(rest));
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
// Standing still, the recorded look-around turns the chest up to 80 degrees under a head that stays on the
// sights, and the jaw and the neck were pulled out of shape: the rigs hang the lower face partly on the neck.
// So the chest may turn only so far from the head (settleChest), and the neck turns with the head (easeNeck),
// which leaves what twist there is at the collar.
const TWIST = [-0.75, 0.2]; // radians the chest may be turned from the head, about the vertical (a rifle stance is about -0.55)
const hq = new THREE.Quaternion(), cq = new THREE.Quaternion(), hf = new THREE.Vector3(), cf = new THREE.Vector3();
function chestTwist(r, S) {
  r.head.getWorldQuaternion(hq);
  S.B.Spine02.getWorldQuaternion(cq).multiply(q.copy(S.rest.Spine02).invert());
  hf.set(0, 0, 1).applyQuaternion(hq); cf.set(0, 0, 1).applyQuaternion(cq);
  return Math.atan2(cf.x * hf.z - cf.z * hf.x, cf.x * hf.x + cf.z * hf.z);
}
function settleChest(r, S) {
  const low = S.B.Spine || S.B.Spine01;
  if (!r.head || !low || !S.rest.Spine02) return;
  const yaw = chestTwist(r, S), over = yaw - Math.max(TWIST[0], Math.min(TWIST[1], yaw));
  if (Math.abs(over) < 1e-3) return;
  low.parent.getWorldQuaternion(pq);
  low.quaternion.premultiply(pq).premultiply(fq.setFromAxisAngle(UP, -over)).premultiply(q.copy(pq).invert());
  low.updateWorldMatrix(false, true);
}
function easeNeck(r, S) {
  const { B, rest } = S;
  if (!r.head || !B.neck || !rest.neck || !rest.Spine02) return;
  r.head.getWorldQuaternion(hq);
  turn(B.neck, q.copy(hq).multiply(rest.neck));
  B.neck.updateWorldMatrix(false, true);
}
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
  settleChest(r, S);
  easeNeck(r, S);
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
// The game tells where the floor is: (x, y, z) => height of the floor under that point, looked for near y.
let floorAt = null;
export const setFloor = (f) => { floorAt = f; };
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
  // each foot stands on the floor that is under it: on stairs one foot is a step above or below the other
  const St = S.step || (S.step = [0, 0]), gy = r.group.position.y;
  let drop = 0;
  S.legs.forEach((L, i) => {
    let g = 0;
    if (floorAt && air < 0.5) {
      L.end.getWorldPosition(A);
      g = Math.max(-0.45, Math.min(0.45, floorAt(A.x, gy, A.z) - gy)) * (1 - air);
    }
    St[i] += (g - St[i]) * (dt > 0 ? 1 - Math.exp(-16 * dt) : 1);
    if (Math.abs(St[i]) < 0.004 && !g) St[i] = 0;
    drop = Math.min(drop, St[i]);
  });
  drop = Math.max(-0.2, drop * 0.75); // the hips come down so that the lower foot can reach its step
  if (F.lengthSq() < 1e-5 && !St[0] && !St[1]) return;
  S.legs.forEach((L, i) => {
    L.end.getWorldPosition(footAt[i]); L.end.getWorldQuaternion(footQ[i]);
    // which way the knee points: away from the line from the hip to the ankle, and always somewhat forward
    L.up.getWorldPosition(A).add(footAt[i]).multiplyScalar(0.5);
    L.lo.getWorldPosition(kneeAt[i]).sub(A);
    if (kneeAt[i].lengthSq() > 1e-6) kneeAt[i].normalize();
    kneeAt[i].add(v.set(0, 0, -0.7).applyQuaternion(r.group.quaternion)).normalize();
  });
  r.group.localToWorld(shiftW.copy(F)).sub(r.group.localToWorld(v.set(0, 0, 0)));
  shiftW.y += drop;
  B.Hips.parent.localToWorld(v.copy(B.Hips.position)).add(shiftW);
  B.Hips.position.copy(B.Hips.parent.worldToLocal(v));
  B.Hips.updateWorldMatrix(false, true);
  S.body.getWorldQuaternion(bodyQ);
  S.legs.forEach((L, i) => {
    // off the ground the legs go with the body
    T.copy(footAt[i]).addScaledVector(shiftW, air);
    T.y += St[i];
    if (St[i]) { // a leg is never stretched to reach a low step: the foot stays as low as the leg allows
      L.up.getWorldPosition(A);
      const far = A.distanceTo(T), most = (L.l1 + L.l2) * 0.99;
      if (far > most) T.sub(A).multiplyScalar(most / far).add(A);
    }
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
    // the palm lies against what the hand holds: the right one against the side of the grip, the left one
    // under the handguard, a little towards the soldier's own right. The fingers follow the weapon, not the forearm.
    let palm = null;
    if (M.palm && !a.free) {
      D.set(i ? 0.25 : -0.12, i ? 0.1 : 0.45, -1).normalize().transformDirection(r.aim.matrixWorld);
      palm = palmW.set(i ? 0.45 : -1, i ? 0.9 : 0.1, 0).transformDirection(r.aim.matrixWorld);
      palm.addScaledVector(D, -palm.dot(D)).normalize();
      T.addScaledVector(D, -0.055).addScaledVector(palm, -0.038); // the wrist sits behind the grip and off it by the thickness of the palm
    } else T.addScaledVector(D, -0.07); // the wrist sits behind the grip
    reach(M, rest);
    if (palm) lay(M.end, rest[M.names[2]], M.d2, M.palm, D, palm); else point(M.end, rest[M.names[2]], M.d2, D);
  });
}
