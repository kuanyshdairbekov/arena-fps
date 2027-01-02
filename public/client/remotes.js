// The other players: their bodies, animation, name tags, and the camera after death.
import * as THREE from 'three';
import { MAP, PLAYER, WEAPON_ORDER, NET, POWERUPS } from '../map.js';
import { traceWorld } from '../ballistics.js';
import { hitWorld, CROUCH } from '../physics.js';
import { IS_TOUCH } from '../touch.js';
import { remoteGun, dressGun } from '../models.js';
import { SKINNED, unpackWeaponSkins, packWeaponSkins } from '../weapon-skins.js';
import { initGait, animatePerson, animateDeath, resetDeath } from '../gait.js';
import { loadSoldiers, needSoldier, wearSkin, driveSkin, setFloor } from '../soldier-skin.js';
import { SKIN, skinFor } from '../skins.js';
import { loadClips, clipsReady, hasClip, clipSeconds, startDeath, stepDeath, endDeath, tickReact } from '../soldier-anim.js';
import { play } from '../audio.js';
import { loadRagdoll, ragdollReady, trackRagdoll, startRagdoll, endRagdoll, ragdollImpacts } from '../ragdoll.js';
import { swingPose, swingTwist, SWING_MS } from '../knife.js';
import { buildPerson, makeArms, poseArms } from '../people.js';
import { shared } from './state.js';
import { stage } from './boot.js';
import { me } from './player.js';
import { ui, choice, myChar } from './ui.js';
import { HIGH, LOW, scene, camera } from './scene.js';
import { doorBoxes, solids } from './world.js';
import './move.js'; // loaded first

// ================= Remote players =================
const remotes = new Map();
// modelled bodies arrive a moment after the game starts; players already here put them on then
loadClips();
// rag-doll physics is a large download and only matters once somebody dies: fetched when the game is already running
setTimeout(() => loadRagdoll(MAP.boxes, { doors: doorBoxes.flat(),  max: IS_TOUCH || LOW ? 3 : 5 }), 2500);
// a phone set to "Ультра" gets the full character files (finer faces and gear); they still throw no shadow there
loadSoldiers({ low: LOW || (IS_TOUCH && !HIGH), shadows: !(IS_TOUCH || LOW), ids: choice.chs }).then(() => { for (const r of remotes.values()) dress(r); }).finally(() => stage('soldiers'));
// puts the modelled body on as soon as its file is here
// wk: the finishes of the player's weapons as snapshots carry them ('barys,,qanjar')
function wearFinishes(r, wk) {
  r.wk = wk;
  const o = unpackWeaponSkins(wk);
  for (const w of SKINNED) if (r.guns[w]) dressGun(r.guns[w], w, o[w], true);
}
function dress(r) { needSoldier(r.ch).then(() => { if (!r.gone) wearSkin(r, r.ch); }); }
shared.drawOffset = null;   // follows clockOffset without jumps, so people never skip or freeze
shared.clockOffset = null; // localTime - serverTime (smoothed, biased to the smallest delay)

// Team 0 is the gang (red), team 1 the police (blue). Without teams both looks are mixed.
const TEAM_COLOR = [0xd83a3a, 0x2f6fe0];
const TEAM_CSS = ['#f87171', '#60a5fa'];
const sideOf = (id, team) => team ?? (id || 0) % 2;
const TEAM_NAME = MAP.teamNames;
function nameSprite(text, isBot, team) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 30px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.45)';
  const w = g.measureText(text).width + 24;
  g.fillRect(128 - w / 2, 12, w, 40);
  g.fillStyle = team !== undefined ? TEAM_CSS[team] : isBot ? '#ff8a80' : '#fff'; g.fillText(text, 128, 33);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  s.scale.set(1.6, 0.4, 1);
  s.position.y = 2.25;
  s.renderOrder = 10;
  return s;
}
// ch: the character's id (skins.js); without one the side follows the team or the player's number
function makeRemote(id, name, isBot, ch, team, lookId = id) {
  const group = new THREE.Group();
  const rig = new THREE.Group(); // falls over on death
  group.add(rig);
  const C = skinFor(ch, team ?? (SKIN[ch] ? undefined : sideOf(lookId)));
  const side = C.side, skin = C.f ? 'f' : 'm', col = new THREE.Color(TEAM_COLOR[side]);
  const { legs, torso, head, accent, look: person } = buildPerson(rig, col, skin, lookId, side);
  const aim = new THREE.Group(); aim.position.y = 1.42;
  rig.add(aim);
  const guns = {};
  for (const w of WEAPON_ORDER) { guns[w] = remoteGun(w); guns[w].visible = false; aim.add(guns[w]); }
  const arms = makeArms(aim, accent, person);
  poseArms(arms, 'rifle');
  const tag = nameSprite(isBot ? `${name} · BOT` : name, isBot, team);
  group.add(tag);
  group.visible = false;
  scene.add(group);
  const r = {
    group, rig, torso, head, aim, legs, arms, tag, guns, name, isBot, team, skin, ch: C.id, buf: [], w: null, alive: true, crouch: false,
    sw: null, crouchK: 0, deadT: 0, last: new THREE.Vector3(), side, fx: 0, seenAt: 0,
  };
  initGait(r);
  dress(r);
  remotes.set(id, r);
  return r;
}
// the floor under a foot, for stairs and kerbs: looked for from knee height down to a step below
const down = [0, -1, 0];
setFloor((x, y, z) => { const t = traceWorld(solids, [x, y + 0.55, z], down, 1.1, 0).t; return t < 1.1 ? y + 0.55 - t : y; });
// Walk cycle, crouch pose, knife strikes and death fall. Returns true when a foot lands.
function animateRemote(r, dt, vx = 0, vz = 0, air = false) {
  const S = r.skinned;
  if (S && !r.alive && clipsReady()) { // a modelled soldier dies with a recorded fall
    if (!S.death || r.deadT === 0) beginDeath(r);
    if (S.death) {
      r.deadT += dt;
      if (S.gun && !S.gun.heap && r.deadT < 1.5 && fallen.claim) S.gun.heap = fallen.claim(r.group.position, S.gun.w); // see `fallen`
      if (S.rag) return false; // the physics engine has the body now
      const D = S.death, k = Math.min(1, D.t / 0.25);
      r.rig.rotation.y = D.yaw * k * (2 - k);
      stepDeath(S, dt);
      // the recorded fall only starts the death: after the first stagger the body really falls
      if (ragdollReady()) {
        r.rig.updateWorldMatrix(true, true);
        trackRagdoll(S, dt);
        if (D.t >= D.limp && !D.stiff) {
          // the hands let go of the weapon: it falls beside the body as a heavy thing of its own
          if (startRagdoll(S, r.rig, D.push, S.gun)) { if (S.gun) S.gun.loose = true; } else D.stiff = true; // no room for one more: the clip plays out
        }
      }
      return false;
    }
  } else if (S && S.death) finishDeath(r);
  if (S) tickReact(S, dt);
  const strike = poseRemote(r, dt, vx, vz, air);
  driveSkin(r, dt); // the modelled body follows the figure
  return strike;
}
// Where a map leaves the guns of the dead on the floor for others to take (client/drops.js), the weapon that
// falls out of the hands and the one to be picked up are one and the same: the heap's own gun is not drawn
// while the dead soldier's is falling, and is then laid exactly where that one came to rest.
// drops.js sets claim(pos, w) -> { alive(), land(gun object), free() } or null.
const fallen = { claim: null };
// A body or a weapon hitting the ground is heard, the louder the harder it lands
ragdollImpacts((kind, at, k) => {
  if (kind === 'body') play('land', { at, vol: 0.5 + k * 0.9, rate: 0.72, maxDist: 30 });
  else play('shell', { at, vol: 0.5 + k * 0.8, rate: 0.5, maxDist: 25 });
});
const flinchFrom = new THREE.Quaternion(), flinchNow = new THREE.Quaternion();
function poseRemote(r, dt, vx, vz, air) {
  if (!r.alive) { animateDeath(r, dt); return false; }
  if (r.fall) resetDeath(r); // back on their feet after a respawn
  if (r.sw) {
    r.sw.t += dt * 1000;
    const g = r.guns.knife, on = r.sw.t < SWING_MS[r.sw.kind] && r.w === 'knife';
    const p = swingPose(r.sw.kind, on ? r.sw.t : 0, false);
    r.twist = on ? swingTwist(r.sw.kind, r.sw.t) : 0;
    if (on) {
      g.rotation.set(p[3], p[4], p[5]);
      handAt.set(0, -0.005, 0.06).applyEuler(g.rotation);
      g.position.set(p[0], p[1], p[2]).sub(handAt);
      poseArms(r.arms, 'knife', p);
    } else {
      g.position.copy(knifeRest); g.rotation.set(0, 0, 0);
      if (r.w === 'knife') poseArms(r.arms, 'knife');
      r.sw = null;
    }
  }
  const strike = animatePerson(r, dt, vx, vz, air);
  r.flinchQ = null;
  if (r.flinch) flinchFrom.setFromEuler(r.torso.rotation).invert();
  if (r.flinch) { // a hit knocks the body the way the bullet was going, and it straightens up again at once
    const f = r.flinch;
    f.t += dt;
    const k = f.t < 0.05 ? f.t / 0.05 : Math.max(0, 1 - (f.t - 0.05) / 0.3) ** 2;
    if (f.t > 0.35) r.flinch = null;
    else {
      const a = (f.zone === 'head' ? 0.5 : 1) * (f.soft ? 0.5 : 1); // a recorded reaction already moves the modelled body
      r.torso.rotation.x += f.z * 0.2 * k * a;
      r.torso.rotation.z -= f.x * 0.16 * k * a;
      // the part that was hit gives way: the struck shoulder is thrown back along the bullet, the body sags onto the struck leg
      const side = f.side || Math.sign(f.x || 1);
      if (f.zone === 'arm') r.torso.rotation.y -= side * (f.z < -0.2 ? -1 : 1) * 0.32 * k;
      if (f.zone === 'leg') { r.torso.position.y -= 0.09 * k; r.torso.rotation.z -= side * 0.12 * k; }
      if (r.head) { r.head.rotation.x += f.z * (f.zone === 'head' ? 0.55 : 0.15) * k; r.head.rotation.z -= f.x * (f.zone === 'head' ? 0.4 : 0.1) * k; }
      r.torso.updateMatrix();
      r.flinchQ = flinchNow.setFromEuler(r.torso.rotation).multiply(flinchFrom); // for a body that walks from recorded clips
    }
  }
  return strike;
}
// ---------- after being killed: the view leaves the eyes and looks back at the player's own body ----------
// The player has no body of their own while alive (only the weapon and hands are drawn), so one is made
// the moment they die: the same soldier everyone else sees, standing where they stood, and it falls with
// the same recorded motions. The camera pulls back and up, stays out of walls, and drifts slowly around
// the body until the respawn, with a countdown.
let selfBody = null;
const camAt = new THREE.Vector3(), camWant = new THREE.Vector3(), camLook = new THREE.Vector3();
function deathCam(dt, now) {
  const K = me.killed;
  if (!K.on) {
    K.on = true;
    const key = `${myChar().id}|${me.team}`;
    if (selfBody && selfBody.key !== key) { scene.remove(selfBody.group); selfBody = null; }
    if (!selfBody) {
      selfBody = makeRemote(`self-${key}`, '', false, myChar().id, shared.teamMode ? me.team ?? undefined : undefined, me.id);
      remotes.delete(`self-${key}`);
      selfBody.key = key;
      selfBody.group.remove(selfBody.tag);
    }
    const r = selfBody;
    wearSkin(r, r.ch);
    wearFinishes(r, packWeaponSkins(choice.wsk));
    r.group.position.copy(me.pos); r.group.rotation.y = me.yaw; r.group.visible = true;
    r.alive = true; r.crouch = me.crouch; r.pitch = me.pitch; r.w = me.w;
    for (const w of WEAPON_ORDER) r.guns[w].visible = w === me.w;
    if (r.w !== 'knife') poseArms(r.arms, r.w);
    animateRemote(r, 0.016, me.vel.x, me.vel.z, !me.onGround); // stands as the player stood
    r.alive = false; r.deadT = 0;
    r.fallHint = { zone: K.zone, w: K.w, at: K.hitAt, ...(pushOn(r, K.from) || {}) };
    camAt.copy(camera.position);
    // starts behind the player, unless that is into a wall: in a corner the camera goes to the open side
    let best = -1;
    for (let i = 0; i < 8; i++) {
      const a = me.yaw + Math.PI + [0, 1, -1, 2, -2, 3, -3, 4][i] * Math.PI / 4;
      const room = camRoom(camLook.set(me.pos.x, me.pos.y + 0.6, me.pos.z), a, 3.3, 1.75);
      if (room > best + 0.4) { best = room; K.orbit = a; }
    }
  }
  const r = selfBody;
  animateRemote(r, dt);
  // look at the body where it really is (a fall carries it a step or two)
  const hips = r.skinned && r.skinned.B.Hips;
  if (hips) { hips.getWorldPosition(camLook); camLook.y += 0.15; } else camLook.set(me.pos.x, me.pos.y + 0.5, me.pos.z);
  const t = (now - K.at) / 1000, out = Math.min(1, t / 0.9), ease = out * out * (3 - 2 * out);
  const dist = 1.0 + 2.3 * ease, up = 0.4 + 1.35 * ease;
  // drifts slowly around the body, but never towards a wall
  const next = K.orbit + dt * 0.22;
  if (camRoom(camLook, next, dist, up) >= Math.min(Math.hypot(dist, up), camRoom(camLook, K.orbit, dist, up)) - 0.02) K.orbit = next;
  // a wall or a ceiling in the way: come closer instead of looking through it
  const d = camWant.set(Math.sin(K.orbit) * dist, up, Math.cos(K.orbit) * dist).clone().normalize();
  camWant.copy(camLook).addScaledVector(d, Math.max(0.45, Math.min(Math.hypot(dist, up), camRoom(camLook, K.orbit, dist, up))));
  camAt.lerp(camWant, 1 - Math.exp(-6 * dt));
  // the eased path may cut a corner: the camera is never left behind a wall
  const back = camAt.clone().sub(camLook), bl = back.length() || 1;
  const clear = traceWorld(solids, camLook.toArray(), back.divideScalar(bl).toArray(), bl + 0.3, 0).t - 0.3;
  if (clear < bl) camAt.copy(camLook).addScaledVector(back, Math.max(0.3, clear));
  camera.position.copy(camAt);
  camera.lookAt(camLook);
  const left = Math.max(1, Math.ceil(NET.respawnMs / 1000 - t));
  if (left !== K.left) {
    K.left = left;
    const once = shared.bomb?.on && shared.bomb.ph !== 'warm'; // «Бомба»: one life a round
    ui.center.innerHTML = `${K.who}<br><span style="font-size:17px;opacity:.8">${once ? 'Вы выбыли до конца раунда' : `Возрождение через ${left} сек…`}</span><br>${K.tail || ''}`;
    if (once) setTimeout(() => { if (!me.alive && me.killed === K) ui.center.textContent = ''; }, 3400);
  }
}
// How far the camera can back away from a point at this angle before it meets a wall, floor or ceiling
function camRoom(from, angle, dist, up) {
  const len = Math.hypot(dist, up), o = from.toArray();
  let room = len;
  // a few rays side by side, so that the edge of a wall does not cut into the picture
  for (const off of [0, 0.3, -0.3]) {
    const a = angle + off / Math.max(1, dist);
    room = Math.min(room, traceWorld(solids, o, [Math.sin(a) * dist / len, up / len, Math.cos(a) * dist / len], len + 0.35, 0).t - 0.35);
  }
  return room;
}
function endDeathCam() {
  if (!selfBody) return;
  selfBody.group.visible = false;
  selfBody.alive = true;
  animateRemote(selfBody, 0.016); // back on its feet for the next time
}
// Which recorded fall fits: blown off the feet by a blast, onto the back when shot from the front, onto the
// face when shot from behind or in the legs, doubled over when shot in the stomach. The body is also turned
// so that it goes down along the bullet's path, not only straight back or forward.
const pickOf = (list) => { const l = list.filter(hasClip); return l[Math.floor(Math.random() * l.length)]; };
function beginDeath(r) {
  const S = r.skinned, h = r.fallHint || {};
  r.fallHint = null;
  const px = Number.isFinite(h.x) ? h.x : 0, pz = Number.isFinite(h.z) ? h.z : (Math.random() < 0.65 ? 1 : -1);
  const blast = h.w === 'rpg' || h.w === 'grenade';
  const back = blast || (pz >= 0 && h.zone !== 'leg'); // falls backwards
  const name = hasClip(h.clip) ? h.clip : blast ? pickOf(['blast', 'fall_back'])
    : !back ? pickOf(h.zone === 'leg' ? ['fall_front'] : ['fall_front', 'shot_back'])
      : h.zone === 'stomach' ? pickOf(['gut', 'slow_back']) : h.zone === 'head' ? pickOf(['fall_back', 'drop']) : pickOf(['fall_back', 'slow_back', 'drop']);
  // every fall is on the ground well before the body is cleared away
  let yaw = Math.max(-1.2, Math.min(1.2, back ? Math.atan2(px, Math.abs(pz) + 0.2) : Math.atan2(-px, Math.abs(pz) + 0.2)));
  // A body must not end up inside a wall. If there is no room to fall that way it falls the other way,
  // and with walls on both sides it crumples where it stands.
  const room = (dirBack) => {
    const a = r.group.rotation.y + yaw, k = dirBack ? 1 : -1, p = r.group.position;
    return Math.min(...[0.35, 1.0].map((h) => traceWorld(solids, [p.x, p.y + h, p.z], [Math.sin(a) * k, 0, Math.cos(a) * k], 2.2, 0).t));
  };
  let pick = name, space = blast ? 9 : room(back);
  if (space < 1.9) {
    const other = room(!back);
    if (other >= 1.9 && !hasClip(h.clip)) { pick = pickOf(back ? ['fall_front'] : ['fall_back', 'drop']) || name; space = other; yaw = -yaw; }
    else if (!hasClip(h.clip)) { pick = pickOf(['gut']) || name; space = Math.min(space, other); }
  }
  if (!pick || !startDeath(S, pick, Math.max(1.15, clipSeconds(pick) / 2.3))) { S.death = null; return; }
  S.death.yaw = yaw;
  S.death.travel = Math.max(0.1, Math.min(1, (space - 0.45) / 1.45)); // how much of the clip's own travel fits
  S.death.limp = blast ? 0.12 : 0.3; // seconds of the clip before the body goes limp
  S.death.push = h.wx !== undefined ? { dir: new THREE.Vector3(h.wx, 0, h.wz), zone: h.zone, w: h.w, at: h.at } : null;
  if (S.death.push) {
    // shot towards a window sill, a railing or a parapet with open air above it: the body goes over
    const p = r.group.position, low = traceWorld(solids, [p.x, p.y + 0.5, p.z], [h.wx, 0, h.wz], 1.0, 0).t, high = traceWorld(solids, [p.x, p.y + 1.5, p.z], [h.wx, 0, h.wz], 2.2, 0).t;
    S.death.push.over = low < 0.95 && high > 2.1;
  }
  r.deadT = 1e-4;
  r.tag.visible = false;
  // the weapon stays in the hand on the way down
  const g = r.guns[r.w];
  if (g && g.visible && S.B.RightHand && !S.gun) {
    const G = S.gun = { g, w: r.w, scene, p: g.position.clone(), q: g.quaternion.clone(), s: g.scale.clone(), heap: null, loose: false, hid: false };
    S.B.RightHand.attach(g);
    G.gone = () => !!G.heap && !G.heap.alive() && (G.onRest(g), true); // somebody has already picked it up
    G.onRest = () => { if (G.heap) { G.heap.land(g); g.visible = false; G.hid = true; } };
  }
}
function finishDeath(r) {
  const S = r.skinned;
  endRagdoll(S);
  endDeath(S);
  if (S.gun) {
    const { g, p, q, s, heap, hid } = S.gun;
    if (heap && !hid) heap.free(); // still in the hand or in the air: the heap shows its own gun again
    r.aim.add(g); g.position.copy(p); g.quaternion.copy(q); g.scale.copy(s);
    if (hid) g.visible = r.w === S.gun.w;
    S.gun = null;
  }
  r.rig.rotation.set(0, 0, 0); r.tag.visible = true; r.deadT = 0;
}
// Which way a bullet was travelling, seen from the player it hit: x to their right, z to their back
function pushOn(r, from) {
  if (!from) return null;
  const dx = r.group.position.x - from[0], dz = r.group.position.z - from[2], len = Math.hypot(dx, dz) || 1;
  const s = Math.sin(r.group.rotation.y), c = Math.cos(r.group.rotation.y);
  return { x: (dx * c - dz * s) / len, z: (dx * s + dz * c) / len, wx: dx / len, wz: dz / len };
}
// Which side of the player a point is on: 1 their right, -1 their left
function sideOn(r, at) {
  const dx = at[0] - r.group.position.x, dz = at[2] - r.group.position.z;
  return dx * Math.cos(r.group.rotation.y) - dz * Math.sin(r.group.rotation.y) >= 0 ? 1 : -1;
}
// Boosts on other players: a coloured glow for Rage and Speed; an invisible player is a faint
// shimmer that shows up for a moment when they fire
const auraTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const ghostGeo = new THREE.CapsuleGeometry(0.3, 1.05, 4, 10);
function showBoosts(r, now) {
  const hide = !!(r.fx & POWERUPS.invis.bit) && !(shared.teamMode && r.team === me.team);
  r.rig.visible = !hide;
  r.tag.visible = !hide;
  if (hide && !r.ghost) {
    r.ghost = new THREE.Mesh(ghostGeo, new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true, opacity: 0.06, depthWrite: false }));
    r.ghost.position.y = 0.85;
    r.group.add(r.ghost);
  }
  if (r.ghost) {
    r.ghost.visible = hide;
    r.ghost.material.opacity = 0.05 + 0.4 * Math.max(0, 1 - (now - r.seenAt) / 500);
  }
  const glow = hide ? 0 : r.fx & POWERUPS.quad.bit ? POWERUPS.quad.color : r.fx & POWERUPS.haste.bit ? POWERUPS.haste.color : r.fx & POWERUPS.shield.bit ? POWERUPS.shield.color : 0;
  if (glow && !r.aura) {
    r.aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6 }));
    r.aura.position.y = 1.05; r.aura.scale.set(2.6, 3.0, 1);
    r.group.add(r.aura);
  }
  if (r.aura) {
    r.aura.visible = !!glow;
    if (glow) { r.aura.material.color.setHex(glow); r.aura.material.opacity = 0.45 + Math.sin(now / 130) * 0.15; }
  }
}
const handAt = new THREE.Vector3(), knifeRest = remoteGun('knife').position.clone();
function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.group); remotes.delete(id); r.gone = true;
  r.arms.out.geometry.dispose(); // the body and guns are shared between players
  r.tag.material.map.dispose(); r.tag.material.dispose();
}
const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
shared.teamScore = [0, 0];
shared.timeLeft = null;         // seconds left in the round; negative during the results break
shared.endShown = false;
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// Position on a smooth curve through the snapshots (straight segments turn with a visible kink)
function curve(b, i, ax, k) {
  const a = b[i - 1], c = b[i], p = b[i - 2] || a, n = b[i + 1] || c, h = Math.max(1, c.ts - a.ts);
  const pa = a.p[ax], pc = c.p[ax], line = pa + (pc - pa) * k;
  if (Math.abs(pc - pa) > 1 || Math.abs(pa - p.p[ax]) > 1 || Math.abs(n.p[ax] - pc) > 1) return line;
  const ma = (pc - p.p[ax]) / Math.max(1, c.ts - p.ts) * h, mc = (n.p[ax] - pa) / Math.max(1, n.ts - a.ts) * h, k2 = k * k, k3 = k2 * k;
  const v = (2 * k3 - 3 * k2 + 1) * pa + (k3 - 2 * k2 + k) * ma + (3 * k2 - 2 * k3) * pc + (k3 - k2) * mc;
  return Math.min(line + 0.06, Math.max(line - 0.06, v)); // never far enough off the path to enter a wall
}
// Interpolate the remote's buffered snapshots at render time rt
function sampleRemote(r, rt) {
  const b = r.buf;
  if (!b.length) return null;
  if (rt <= b[0].ts) return b[0];
  for (let i = b.length - 1; i > 0; i--) {
    const a = b[i - 1], c = b[i];
    if (a.ts <= rt && rt <= c.ts) {
      const k = (rt - a.ts) / Math.max(1, c.ts - a.ts);
      return {
        p: [curve(b, i, 0, k), a.p[1] + (c.p[1] - a.p[1]) * k, curve(b, i, 2, k)],
        y: lerpAngle(a.y, c.y, k), pi: a.pi + (c.pi - a.pi) * k,
      };
    }
  }
  // Newer than the latest snapshot: extrapolate briefly, then hold
  const last = b[b.length - 1], prev = b[b.length - 2];
  if (!prev) return last;
  const ex = Math.min(rt - last.ts, 100) / Math.max(1, last.ts - prev.ts);
  // Only sideways and only into free space: guessing the height would push people through floors
  const x = last.p[0] + (last.p[0] - prev.p[0]) * ex, z = last.p[2] + (last.p[2] - prev.p[2]) * ex;
  const ok = !hitWorld(solids, x, last.p[1] + 0.02, z, r.crouch ? CROUCH.height : PLAYER.height);
  return { p: ok ? [x, last.p[1], z] : last.p, y: last.y, pi: last.pi };
}

export {
  remotes, TEAM_COLOR, TEAM_CSS, TEAM_NAME, nameSprite, makeRemote, wearFinishes, animateRemote, selfBody, deathCam, endDeathCam, pushOn, sideOn, fallen,
  auraTex, showBoosts, removeRemote, fmtTime, sampleRemote,
};
