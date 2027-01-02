// What killed players left on the floor (server/drops.js): a gun lying on its side, grenades beside it.
// Walking over it takes what is missing; the server says what was taken ('loot', see net.js).
import * as THREE from 'three';
import { remoteGun, nadeMesh } from '../models.js';
import { scene } from './scene.js';
import { auraTex, fallen } from './remotes.js';

const drops = new Map(); // server id -> group
const box = new THREE.Box3(), mid = new THREE.Vector3();
const haloMat = new THREE.SpriteMaterial({ map: auraTex, color: 0xe8e2d0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.22 });

function removeDrop(i) {
  const g = drops.get(i);
  if (g) { scene.remove(g); drops.delete(i); }
}
function clearDrops() { for (const i of [...drops.keys()]) removeDrop(i); }
// m: { i, p, w: the gun that is seen (none: only grenades), n: grenades in the heap }
function setDrop(m) {
  if (!Array.isArray(m.p)) return;
  const old = drops.get(m.i), turn = old ? old.rotation.y : (m.i * 2.4) % (Math.PI * 2);
  removeDrop(m.i);
  const g = new THREE.Group();
  if (m.w) {
    let gun;
    try { gun = remoteGun(m.w); } catch { gun = null; }
    if (gun) {
      const flat = new THREE.Group(); flat.add(gun);
      flat.rotation.z = Math.PI / 2; // on its side
      box.setFromObject(flat); box.getCenter(mid);
      flat.position.set(-mid.x, 0.02 - box.min.y, -mid.z);
      g.add(flat);
      g.userData = { w: m.w, flat, gun, born: performance.now(), taken: false, laid: null };
      const o = old && old.userData.w === m.w && old.userData.laid;
      if (o) { g.userData.laid = o; g.userData.taken = true; flat.visible = false; g.add(o); } // the heap changed (a grenade was taken): the gun stays where it fell
    }
  }
  if (m.n) {
    const nade = nadeMesh();
    box.setFromObject(nade);
    nade.position.set(m.w ? 0.32 : 0, 0.02 - box.min.y, m.w ? 0.18 : 0);
    g.add(nade);
  }
  const halo = new THREE.Sprite(haloMat); halo.scale.setScalar(1.3); halo.position.y = 0.25;
  g.add(halo);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.position.fromArray(m.p);
  g.rotation.y = turn;
  scene.add(g);
  drops.set(m.i, g);
}
function onDrop(m) {
  if (m.clear) clearDrops();
  else if (m.x) removeDrop(m.i);
  else setDrop(m);
}
// The weapon falling out of a dead soldier's hands is this heap's gun (see `fallen` in remotes.js)
const lm = new THREE.Matrix4();
fallen.claim = (pos, w) => {
  for (const [i, g] of drops) {
    const u = g.userData;
    if (!u || u.w !== w || u.taken || performance.now() - u.born > 2500) continue;
    if (Math.hypot(g.position.x - pos.x, g.position.z - pos.z) > 1.6 || Math.abs(g.position.y - pos.y) > 2.5) continue;
    u.taken = true; u.flat.visible = false;
    const alive = () => drops.get(i) === g;
    return {
      alive,
      free() { if (alive() && !u.laid) { u.taken = false; u.flat.visible = true; } },
      land(obj) { // the heap's gun lies where the fallen one stopped, if that is within reach of the heap
        if (!alive() || u.laid) return;
        obj.updateWorldMatrix(true, false); g.updateWorldMatrix(true, false);
        lm.copy(g.matrixWorld).invert().multiply(obj.matrixWorld);
        const far = Math.hypot(lm.elements[12], lm.elements[14]) > 1.6 || Math.abs(lm.elements[13]) > 1.6; // fell off a roof: the heap shows its own gun
        if (far) { u.flat.visible = true; return; }
        g.add(u.gun); lm.decompose(u.gun.position, u.gun.quaternion, u.gun.scale);
        u.laid = u.gun;
      },
    };
  }
  return null;
};
// The whole floor at once, for somebody who has just come in
function syncDrops(list) { clearDrops(); for (const m of list || []) setDrop(m); }

export { drops, onDrop, syncDrops, clearDrops };
