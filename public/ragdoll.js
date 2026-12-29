// Rag-doll physics for dead soldiers (Rapier, https://rapier.rs).
// A dying soldier starts with a recorded fall (soldier-anim.js). A moment later the body is handed to
// the physics engine: eleven rigid parts, one per main bone, joined where the skeleton is joined and
// limited the way a human joint is. From then on the body really falls: it slides down a wall and stays
// leaning on it, tips over a ledge, drops out of a window, and is knocked by the shot that killed it.
// This is only for show and runs in the browser alone. Where a body ends up is not part of the game
// state, the server knows nothing about it, and two players may see a body lie a little differently.
// The engine is loaded after the match has started. Until it is there, or when too many bodies are
// falling at once, the recorded fall simply plays to its end as before.
import * as THREE from 'three';

let RAPIER = null, world = null;
const active = new Set();
let MAX_ACTIVE = 5;         // bodies simulated at the same time (fewer on phones)
const STEP = 1 / 60;
let acc = 0;

// part: [bone, bone its capsule runs to, radius, mass in kg, parent part]
const PARTS = [
  ['Hips', 'Spine01', 0.13, 12, null],
  ['Spine01', 'neck', 0.13, 22, 'Hips'],
  ['Head', 'head_end', 0.11, 6, 'Spine01'],
  ['LeftArm', 'LeftForeArm', 0.05, 2.5, 'Spine01'],
  ['LeftForeArm', 'LeftHand', 0.045, 2, 'LeftArm'],
  ['RightArm', 'RightForeArm', 0.05, 2.5, 'Spine01'],
  ['RightForeArm', 'RightHand', 0.045, 2, 'RightArm'],
  ['LeftUpLeg', 'LeftLeg', 0.075, 8, 'Hips'],
  ['LeftLeg', 'LeftFoot', 0.055, 5, 'LeftUpLeg'],
  ['RightUpLeg', 'RightLeg', 0.075, 8, 'Hips'],
  ['RightLeg', 'RightFoot', 0.055, 5, 'RightUpLeg'],
];
// How far each joint turns from the rest pose, in radians, about the body's own axes:
// x points to the soldier's right, y up, z to the back. A positive turn about x lifts a leg forward.
const LIMITS = {
  Spine01: [[-0.8, 0.35], [-0.4, 0.4], [-0.3, 0.3]],
  Head: [[-0.6, 0.5], [-0.7, 0.7], [-0.35, 0.35]],
  Arm: [[-1.5, 1.5], [-1.4, 1.4], [-1.4, 1.4]],
  UpLeg: [[-0.9, 2.2], [-0.5, 0.5], [-0.7, 0.7]], // wide enough for a crouch or a lunge: the body goes limp in the pose it died in
};
// Zone of the killing hit -> the part that takes the push
const ZONE_PART = { head: 'Head', chest: 'Spine01', stomach: 'Hips', arm: 'RightArm', leg: 'LeftUpLeg' };
const PUSH = { pistol: 30, rifle: 40, sniper: 80, shotgun: 110, knife: 15, rpg: 260, grenade: 260 };

export const ragdollReady = () => !!world;

// boxes: the map's solid boxes ({minX, maxX, minY, maxY, minZ, maxZ}). Door leaves come through ragdollDoors; lifts are left out.
export async function loadRagdoll(boxes, { max = 5, doors = null } = {}) {
  if (world) return;
  MAX_ACTIVE = max;
  if (doors && !doorBoxes) doorBoxes = doors;
  try {
    const mod = await import('/vendor/rapier.mjs');
    const R = mod.default || mod;
    await R.init();
    const w = new R.World({ x: 0, y: -9.81, z: 0 });
    w.numSolverIterations = 8;
    RAPIER = R;
    for (const b of boxes) solid(w, b);
    world = w;
    if (doorBoxes) ragdollDoors(doorBoxes);
  } catch (e) { console.warn('ragdoll physics', e.message || e); }
}

function solid(w, b) {
  const hx = (b.maxX - b.minX) / 2, hy = (b.maxY - b.minY) / 2, hz = (b.maxZ - b.minZ) / 2;
  if (!(hx > 0 && hy > 0 && hz > 0)) return null;
  return w.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(b.minX + hx, b.minY + hy, b.minZ + hz)
    .setFriction(0.9).setCollisionGroups(0x0001ffff));
}
// Door leaves as they stand now. Call again whenever a door opens or closes.
let doorBoxes = null, doorSolids = [];
export function ragdollDoors(boxes) {
  doorBoxes = boxes;
  if (!world) return;
  for (const c of doorSolids) world.removeCollider(c, true);
  doorSolids = boxes.map((b) => solid(world, b)).filter(Boolean);
}

const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v = new THREE.Vector3(), v2 = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

// Remember where the body's parts are this frame, so that the rag-doll starts with the speed of the fall.
export function trackRagdoll(S, dt) {
  if (!world) return;
  const T = S.ragTrack || (S.ragTrack = { p: {}, v: {} });
  for (const [bone] of PARTS) {
    const b = S.B[bone];
    if (!b) continue;
    b.getWorldPosition(v);
    if (T.p[bone] && dt > 1e-4) (T.v[bone] || (T.v[bone] = new THREE.Vector3())).copy(v).sub(T.p[bone]).divideScalar(dt).clampLength(0, 6);
    (T.p[bone] || (T.p[bone] = new THREE.Vector3())).copy(v);
  }
}

// S: r.skinned, rig: the object the model hangs in (its forward is -z).
// push: { dir: THREE.Vector3 (world, the way the shot travelled), zone, w } or null. Returns false if not started.
export function startRagdoll(S, rig, push) {
  if (!world || S.rag || active.size >= MAX_ACTIVE || PARTS.some(([b]) => !S.B[b])) return false;
  const B = S.B;
  rig.updateWorldMatrix(true, true);
  // the model's rest pose, seen in the rig's frame
  const C = rig.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(S.body.getWorldQuaternion(new THREE.Quaternion()));
  const parts = {}, list = [];
  // A body that dies crouched or kneeling has a shin or a knee on the floor. Its parts must start clear of
  // the floor, or the engine throws the body up to push them out: the whole body starts that much higher.
  let lift = 0;
  for (const [bone, end, radius] of PARTS) for (const n of [bone, end]) {
    if (!B[n]) continue;
    B[n].getWorldPosition(v);
    const hit = world.castRay(new RAPIER.Ray({ x: v.x, y: v.y + 0.5, z: v.z }, { x: 0, y: -1, z: 0 }), 0.5 + radius + 0.02, true, undefined, 0x00010001);
    if (hit) lift = Math.max(lift, radius + 0.02 - ((hit.timeOfImpact ?? hit.toi) - 0.5));
  }
  lift = Math.min(0.25, lift);
  const group = 0x00020001; // parts touch the world and not each other
  for (const [bone, end, radius, mass, parent] of PARTS) {
    const restQ = C.clone().multiply(S.R.world[bone]);
    const pos = B[bone].getWorldPosition(new THREE.Vector3());
    const rot = B[bone].getWorldQuaternion(new THREE.Quaternion()).multiply(restQ.clone().invert()).normalize();
    const vel = (S.ragTrack && S.ragTrack.v[bone]) || v.set(0, 0, 0);
    if (vel.y > 0.3) vel.y = 0.3; // a dead body is not carried upwards by the first jerk of the recorded fall
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y + lift, pos.z).setRotation(rot)
      .setLinvel(vel.x, vel.y, vel.z).setLinearDamping(0.15).setAngularDamping(1.6).setCcdEnabled(true));
    // the capsule runs from this bone to the next one, in the part's own frame
    const inv = rot.clone().invert();
    const to = B[end] ? B[end].getWorldPosition(new THREE.Vector3()).sub(pos).applyQuaternion(inv) : new THREE.Vector3(0, 0.12, 0);
    const len = Math.max(0.02, to.length()), dir = to.clone().divideScalar(len);
    let shape;
    if (bone === 'Head') shape = RAPIER.ColliderDesc.ball(radius).setTranslation(dir.x * 0.09, dir.y * 0.09, dir.z * 0.09);
    else {
      q.setFromUnitVectors(Y, dir);
      shape = RAPIER.ColliderDesc.capsule(Math.max(0.01, len / 2 - radius * 0.5), radius).setTranslation(to.x / 2, to.y / 2, to.z / 2).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    }
    world.createCollider(shape.setMass(mass).setFriction(0.9).setRestitution(0.05).setCollisionGroups(group), body);
    const P = { bone, body, restQ, pos, inv };
    parts[bone] = P; list.push(P);
    if (!parent) continue;
    const A = parts[parent];
    const anchor = pos.clone().sub(A.pos).applyQuaternion(A.inv);
    const kind = bone.replace(/^(Left|Right)/, '');
    let joint;
    if (kind === 'Leg' || kind === 'ForeArm') {
      // a knee bends only backwards; an elbow only forwards, which is a turn about the upright axis in the rest pose
      let axis = { x: 1, y: 0, z: 0 }, lim = [-2.4, 0];
      if (kind === 'ForeArm') {
        const arm = S.arms.find((a) => a.names[1] === bone);
        const sx = arm ? v2.copy(arm.d1).applyQuaternion(C).x : (bone.startsWith('Right') ? 1 : -1);
        axis = { x: 0, y: 1, z: 0 }; lim = sx > 0 ? [0, 2.4] : [-2.4, 0];
      }
      joint = world.createImpulseJoint(RAPIER.JointData.revolute(anchor, { x: 0, y: 0, z: 0 }, axis), A.body, body, true);
      joint.setLimits(lim[0], lim[1]);
    } else {
      joint = world.createImpulseJoint(RAPIER.JointData.spherical(anchor, { x: 0, y: 0, z: 0 }), A.body, body, true);
      const lim = LIMITS[kind], raw = world.impulseJoints.raw, AX = RAPIER.JointAxis;
      if (lim && raw && raw.jointSetLimits && AX) [AX.AngX, AX.AngY, AX.AngZ].forEach((ax, i) => raw.jointSetLimits(joint.handle, ax, lim[i][0], lim[i][1]));
    }
  }
  if (push && push.dir) {
    const blast = push.w === 'rpg' || push.w === 'grenade', k = PUSH[push.w] || 50;
    const d = v.copy(push.dir).setY(blast ? 0.9 : 0.12).normalize().multiplyScalar(k);
    if (blast) for (const n of ['Hips', 'Spine01']) parts[n].body.applyImpulse({ x: d.x / 2, y: d.y / 2, z: d.z / 2 }, true);
    else if (push.over) {
      // the shot throws the body back over the sill: the chest goes out, the hips are lifted after it
      const o = v2.copy(push.dir).setY(0).normalize(), s = Math.max(k, 70);
      parts.Spine01.body.applyImpulse({ x: o.x * s * 1.6, y: s * 1.2, z: o.z * s * 1.6 }, true);
      parts.Hips.body.applyImpulse({ x: o.x * s * 0.5, y: s * 1.2, z: o.z * s * 0.5 }, true);
    } else (parts[ZONE_PART[push.zone]] || parts.Spine01).body.applyImpulse({ x: d.x, y: d.y, z: d.z }, true);
  }
  S.rag = { list, t: 0, still: 0 };
  S.ragTrack = null;
  active.add(S);
  return true;
}

function freeze(S) { // the body stays as it lies; the engine forgets it
  if (!S.rag || !S.rag.list) return;
  for (const P of S.rag.list) world.removeRigidBody(P.body);
  S.rag.list = null;
  active.delete(S);
}
// Back on their feet: soldier-anim's endDeath puts the bones back, this lets go of the body.
export function endRagdoll(S) {
  if (!S.rag) return;
  freeze(S);
  S.rag = null; S.ragTrack = null;
}

// Call once a frame. Moves every falling body and turns its bones to match.
export function stepRagdolls(dt) {
  if (!world || !active.size) { acc = 0; return; }
  acc += Math.min(dt, 0.1);
  let stepped = false;
  while (acc >= STEP) { world.step(); acc -= STEP; stepped = true; }
  if (!stepped) return;
  for (const S of [...active]) {
    const G = S.rag;
    G.t += dt;
    let moving = false;
    for (const P of G.list) {
      const bone = S.B[P.bone], t = P.body.translation(), r = P.body.rotation();
      if (!P.body.isSleeping()) { const l = P.body.linvel(); if (l.x * l.x + l.y * l.y + l.z * l.z > 0.01) moving = true; }
      bone.parent.updateWorldMatrix(true, false);
      if (P.bone === 'Hips') bone.position.copy(bone.parent.worldToLocal(v.set(t.x, t.y, t.z)));
      q.set(r.x, r.y, r.z, r.w).multiply(P.restQ);
      bone.quaternion.copy(bone.parent.getWorldQuaternion(q2).invert().multiply(q));
      bone.updateMatrix();
    }
    G.still = moving ? 0 : G.still + dt;
    const y = G.list[0].body.translation().y;
    if (G.still > 0.8 || G.t > 9 || y < -60) freeze(S);
  }
}
