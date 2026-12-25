// Modelled soldiers (public/models/soldiers/*.glb, built by tools/blender/build_soldier.py).
// The game keeps its own jointed figure for every player: gait.js moves its hips, knees, feet,
// torso and head, people.js places its arms on the weapon. A modelled soldier is a skin worn over
// that figure: each frame its bones are turned to match the figure's joints, and the figure's own
// meshes are hidden. If a file is missing the built-in figure simply stays.
import { captureRest, applyReact } from './soldier-anim.js';
import * as THREE from 'three';

const SOLE = 0.047; // height of the built-in figure's ankle (gait.js)
const models = new Map(), loading = new Map();
let cloneSkinned = null, loader = null, lowFiles = false;

// Gets the loader ready and fetches the characters named (the rest arrive when someone wears them)
export async function loadSoldiers({ low = false, ids = [] } = {}) {
  lowFiles = low;
  try {
    const [{ GLTFLoader }, utils] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/utils/SkeletonUtils.js')]);
    loader = new GLTFLoader(); cloneSkinned = utils.clone;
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
export function driveSkin(r) {
  const S = r.skinned;
  if (!S) return;
  const { B, rest } = S;
  r.rig.updateWorldMatrix(true, true);
  S.body.getWorldQuaternion(bodyQ);
  // pelvis and spine follow the torso
  follow(B.Hips, r.torso, rest.Hips);
  r.torso.localToWorld(v.copy(S.hipsOff));
  B.Hips.position.copy(B.Hips.parent.worldToLocal(v));
  applyReact(S, false); // a hit bends the spine before the arms and head are placed
  B.Hips.updateWorldMatrix(false, true);
  if (r.head) follow(B.Head, r.head, rest.Head);
  applyReact(S, true);
  r.legs.forEach((l, i) => {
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
