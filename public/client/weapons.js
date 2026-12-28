// The player's weapons: firing, reloading, switching, the knife, grenades, doors, the end-of-round screen.
import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER, GUN_RACE, NADES, teamsIn, smokeBetween } from '../map.js';
import { heatNow, punchOf, coneOf, shotSeed, shotDirs, dirOf, traceWorld, MAX_HEAT } from '../ballistics.js';
import { CROUCH } from '../physics.js';
import { settings } from '../settings.js';
import { play, cancelReload, say } from '../audio.js';
import { touch } from '../touch.js';
import { pad as gpad } from '../gamepad.js';
import { aimHelp } from '../assist.js';
import { swingKind } from '../knife.js';
import { canInspect } from '../inspect.js';
import { shared, late } from './state.js';
import { me, owns, NADE_STOCK, nadesOf, nadesAll, nextNadeKind, keepNadeKind } from './player.js';
import { ui, setText } from './ui.js';
import { camera } from './scene.js';
import { solids, worldMeshes, nearDoor } from './world.js';
import { viewmodels, flash, flashLight } from './viewmodel.js';
import { remotes, TEAM_CSS, TEAM_NAME } from './remotes.js';
import { pierceMark, addCase, turnFlash } from './marks.js';
import { tracer, puff, localRockets, addRocket, localNades, addNade, smokes } from './effects.js';
import { esc, whoOf, toast } from './feedback.js';
import { useDown, useUp, useTap } from './bomb.js';
import { sendMsg } from './net.js';
import { practiceShot } from './practice.js';

// ================= Weapons =================
const raycaster = new THREE.Raycaster();
raycaster.camera = camera;
const tmpV = new THREE.Vector3(), tmpO = new THREE.Vector3();

let flashTimer = 0;
const FLASH_SIZE = { pistol: 0.7, shotgun: 1.35, sniper: 1.25 };
// What the ray met, for the mark it leaves: a person (no mark), or the point and the way the surface faces there
const markN = new THREE.Vector3(), markM = new THREE.Matrix4();
function markOf(hit, d, bodies) {
  for (let o = hit.object; o; o = o.parent) if (bodies.has(o)) return { body: true };
  if (!hit.face) return null;
  markN.copy(hit.face.normal);
  if (hit.instanceId !== undefined && hit.object.isInstancedMesh) { hit.object.getMatrixAt(hit.instanceId, markM); markN.transformDirection(markM); }
  markN.transformDirection(hit.object.matrixWorld);
  if (markN.dot(d) > 0) markN.negate(); // a two-sided sheet hit from behind
  return { normal: markN.toArray() };
}

const canAct = (now) => me.alive && shared.playing && now >= me.switchEnd && !me.reloading && !shared.hold;

function switchTo(w) {
  if (w === 'grenade' && me.w === 'grenade' && !me.nadeAiming) { cycleNade(); return; } // the grenade key again: the next kind
  if (!WEAPONS[w] || w === me.w || !me.alive || !owns(w)) return;
  if (w === 'grenade' && !keepNadeKind()) return;
  me.prevW = me.w;
  me.w = w;
  me.reloading = false; cancelReload(); play(w === 'knife' ? 'knife_draw' : 'draw', { vol: 0.5 });
  me.switchEnd = performance.now() + 350;
  if (WEAPONS[w].type !== 'gun') shared.aiming = false;
  shared.semiLatch = true;
}
// Look the weapon over (and show its finish). viewanim.js plays it and ends it.
function inspect(now = performance.now()) {
  if (!canAct(now) || me.inspect || me.sw || shared.aiming || me.nadeAiming || !canInspect(WEAPONS[me.w])) return;
  me.inspect = { w: me.w, t: 0, at: now };
  play(me.w === 'knife' ? 'knife_draw' : 'draw', { vol: 0.25 });
}
// Ordinary, smoke, flash: the next kind that is left
function cycleNade() {
  const had = me.nk;
  if (me.nadeAiming || !nextNadeKind()) return;
  if (me.w === 'grenade' && me.nk !== had) me.switchEnd = performance.now() + 350; // the hand goes down and comes up with the other one
  play('draw', { vol: 0.4, rate: 1.3 });
  toast(`${NADES[me.nk].name} граната`);
}
function cycleWeapon(dir) {
  const avail = WEAPON_ORDER.filter((w) => owns(w) && (w !== 'grenade' || nadesAll() > 0));
  const i = avail.indexOf(me.w);
  switchTo(avail[(i + dir + avail.length) % avail.length]);
}

function startReload(now = performance.now()) {
  const def = WEAPONS[me.w];
  if (def.type !== 'gun' || me.reloading || !me.alive) return;
  if (me.ammo[me.w] >= def.mag || (me.reserve[me.w] <= 0 && shared.mode !== 'practice')) return;
  me.reloading = true;
  me.reloadEnd = now + def.reloadMs;
  shared.aiming = false;
  play('reload_' + me.w, { vol: 0.6 }); say(whoOf(me.id), 'reload', { chance: 0.35 });
}

function aimDir() {
  camera.getWorldDirection(tmpV);
  return tmpV.clone();
}

// How far into a spray the gun in hand is, and how steady the shooter is
function gunHeat(def, now) { return me.heatW === me.w ? heatNow(def, me.heat, me.heatAt, now) : 0; }
function stance(def, now, ads) {
  return { ads, speed: Math.hypot(me.vel.x, me.vel.z), air: !me.onGround, crouch: me.crouch, heat: gunHeat(def, now) };
}

function fireGun(def, now) {
  if (me.ammo[me.w] <= 0) {
    me.lastFire = now;
    play('empty', { vol: 0.6 });
    startReload(now);
    return;
  }
  me.lastFire = now;
  me.fired = true;
  me.ammo[me.w]--;

  camera.getWorldPosition(tmpO);
  const origin = tmpO.clone();
  const scoped = shared.aiming && camera.fov < def.adsFov + 5;
  // Where the bullets go is worked out by the same code the server uses (ballistics.js): the aim, plus how far
  // the spray has climbed, plus the spread. Only the aim is sent, the server does the rest itself.
  const heat = gunHeat(def, now);
  const st = stance(def, now, scoped);
  const cone = coneOf(def, st);
  const n = ++me.shotN;
  me.heat = Math.min(MAX_HEAT, heat + 1); me.heatAt = now; me.heatW = me.w;

  if (def.proj) { fireRocket(def, origin, new THREE.Vector3(...dirOf(me.yaw + me.punch[0], me.pitch + me.punch[1])), cone); return; }

  const r4 = (v) => Math.round(v * 10000) / 10000;
  const aim = dirOf(me.yaw, me.pitch).map(r4), o = origin.toArray().map(r4), h = Math.round(heat * 100) / 100, c = r4(cone);
  const targets = [...worldMeshes], bodies = new Set();
  for (const r of remotes.values()) if (r.group.visible && !(shared.teamMode && r.team === me.team)) { targets.push(r.group); bodies.add(r.group); }
  const muzzle = new THREE.Vector3();
  viewmodels[me.w].userData.muzzle.getWorldPosition(muzzle);

  for (const dir of shotDirs(def, aim, punchOf(def, h, st), c, shotSeed(me.id, n))) {
    const d = new THREE.Vector3(...dir);
    raycaster.set(origin, d);
    raycaster.far = def.range;
    const hit = raycaster.intersectObjects(targets, true).find((h) => h.object.isMesh);
    let end = hit ? hit.point : origin.clone().addScaledVector(d, def.range), last = hit;
    if (def.pierce) { // through a door or a thin wall: the tracer carries on to where the bullet really stops
      const w = traceWorld(solids, o, dir, def.range, def.pierce);
      if (w.holes.length && (!hit || w.holes[0][0] < hit.distance + 0.3)) {
        const far = origin.clone().addScaledVector(d, w.holes[0][1] + 0.02);
        raycaster.set(far, d); raycaster.far = Math.max(0.01, w.t - w.holes[0][1]);
        const hit2 = raycaster.intersectObjects(targets, true).find((h) => h.object.isMesh);
        const out = origin.clone().addScaledVector(d, w.holes[0][1]);
        pierceMark(origin.clone().addScaledVector(d, w.holes[0][0]), d, true); // a hole going in, a bigger burst coming out
        pierceMark(out, d, false);
        end = hit2 ? hit2.point : origin.clone().addScaledVector(d, w.t);
        last = hit2;
      }
    }
    const from = scoped && me.w === 'sniper' ? origin.clone().addScaledVector(d, 1) : muzzle;
    tracer(from, end, me.w === 'sniper', last ? markOf(last, d, bodies) : null, me.w);
  }
  sendMsg({ t: 'shoot', w: me.w, o, d: aim, n, h, c, a: scoped ? 1 : 0 });
  practiceShot(me.w);

  // Effects. The view climbs with the spray and comes back by itself (see viewPunch in the frame loop).
  me.recoil = Math.min(me.recoil + 1, 6);
  viewmodels[me.w].userData.muzzle.add(flash);
  flash.visible = true;
  turnFlash(flash, (shared.aiming ? 0.55 : 1) * (FLASH_SIZE[me.w] || 1)); // smaller over the sights, so it does not hide the target
  flashLight.intensity = 1.4;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flash.visible = false; flashLight.intensity = 0; }, 45);
  { // the casing leaves to the right of the gun and keeps the player's own speed
    tmpO.set(shared.aiming ? 0.06 : 0.22, shared.aiming ? -0.07 : -0.15, -0.5).applyMatrix4(camera.matrixWorld);
    tmpV.set(2.2 + Math.random() * 1.2, 1.2 + Math.random() * 0.9, -1.2 + Math.random() * 0.8).transformDirection(camera.matrixWorld).multiplyScalar(2.6).add(me.vel);
    addCase(me.w, tmpO, tmpV);
  }
  play(me.w, { vol: me.w === 'sniper' ? 0.9 : 0.6 });
  if (me.ammo[me.w] === 0) startReload(now + 150);
}

// Rocket launcher: the rocket is simulated here and on the server, which decides the blast
function fireRocket(def, origin, base, spread) {
  const d = base.clone();
  d.x += (Math.random() - 0.5) * spread * 2;
  d.y += (Math.random() - 0.5) * spread * 2;
  d.z += (Math.random() - 0.5) * spread * 2;
  d.normalize();
  const r4 = (v) => Math.round(v * 10000) / 10000;
  const o = origin.clone().addScaledVector(d, 0.6).toArray().map(r4);
  const dir = d.toArray().map(r4);
  const k = shared.rocketToken++;
  localRockets.set(k, addRocket(o, dir.map((c) => c * def.speed)));
  sendMsg({ t: 'shoot', w: me.w, o, d: dir, k });
  practiceShot(me.w);
  me.recoil = Math.min(me.recoil + 1, 6);
  shared.shake = Math.max(shared.shake, 0.35);
  // back-blast smoke behind the shooter
  const back = origin.clone().addScaledVector(d, -1.2);
  for (let i = 0; i < 6; i++) {
    const off = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.4, Math.random() - 0.5).multiplyScalar(0.8);
    puff(back, 0xcfc9bf, { t: 1.4, max: 1.4, base: 0.8, grow: 2, op: 0.5, off });
  }
  play('rpg', { vol: 0.9 });
  if (me.ammo[me.w] === 0) startReload(performance.now() + 250);
}

// ---- End of round: results window ----
function showEndScreen(m) {
  shared.endShown = true;
  me.alive = false; shared.aiming = false; me.nadeAiming = false;
  shared.scoreboardOpen = false;
  ui.center.textContent = '';
  const nameCell = (r) => `${esc(r.n)}${r.b ? ' <span class="tag">BOT</span>' : ''}${r.s === 'f' ? ' ♀' : ''}`;
  if (teamsIn(m.mode)) {
    const [a, b] = m.sc;
    if (m.winner === -1) ui.endTitle.innerHTML = 'Ничья';
    else ui.endTitle.innerHTML = `Победила команда <span style="color:${TEAM_CSS[m.winner]}">«${TEAM_NAME[m.winner]}»</span>`;
    const mine = me.team === m.winner ? 'Ваша команда победила!' : m.winner === -1 ? '' : 'Ваша команда проиграла';
    ui.endSub.innerHTML = `<span style="color:${TEAM_CSS[0]}">${TEAM_NAME[0]} ${a}</span> : <span style="color:${TEAM_CSS[1]}">${b} ${TEAM_NAME[1]}</span>`
      + (mine ? `<br><span style="font-size:15px;opacity:.85">${mine}</span>` : '');
  } else {
    const w = m.rows.find((r) => r.id === m.winner);
    ui.endTitle.innerHTML = w ? `Победитель: <span style="color:#facc15">${esc(w.n)}</span>` : 'Ничья';
    const place = m.rows.findIndex((r) => r.id === me.id) + 1;
    ui.endSub.innerHTML = (m.mode === 'gun' && w ? 'Дошёл до ножа и ударил первым<br>' : '') + (place ? `Ваше место: <b>${place}</b> из ${m.rows.length}` : '');
  }
  const best = m.rows[0];
  ui.endBody.innerHTML = m.rows.map((r, i) => {
    const style = teamsIn(m.mode) ? ` style="border-left:4px solid ${TEAM_CSS[r.tm ?? 0]}"` : '';
    const kd = (r.k / Math.max(1, r.d)).toFixed(2);
    return `<tr class="${r.id === me.id ? 'me' : ''}"><td class="n">${i + 1}</td><td${style}>${nameCell(r)}${(m.mode === 'gun' ? r.id === m.winner : r === best && r.k > 0) ? ' 🏆' : ''}</td>`
      + `<td class="n rc">${r.lv === undefined ? '' : `${r.lv + 1} · ${WEAPONS[GUN_RACE.ladder[r.lv]].name}`}</td>`
      + `<td class="n">${r.k}</td><td class="n">${r.d}</td><td class="n">${kd}</td></tr>`;
  }).join('');
  const match = m.mode === 'bomb'; // there a whole match of rounds has just ended
  document.getElementById('end-lbl').textContent = match ? 'Матч окончен' : 'Раунд окончен';
  setText(ui.endTimer, `${match ? 'Новый матч' : 'Новый раунд'} через ${Math.round(m.ms / 1000)} сек`);
  document.getElementById('end-xp').textContent = ''; // filled in when the server says what the round gave (client/profile.js)
  ui.end.style.display = 'flex';
}
function hideEndScreen() {
  shared.endShown = false;
  ui.end.style.display = 'none';
}

function useDoor() {
  const i = nearDoor();
  if (i >= 0) sendMsg({ t: 'door', i });
}
// The use key: the bomb first (held), a door otherwise. On a screen button or a gamepad one press starts and stops.
function useKey(down, tap = false) {
  if (tap) { if (!useTap()) useDoor(); return; }
  if (!down) { useUp(); return; }
  if (!useDown()) useDoor();
}

function melee(heavy, now) {
  const def = WEAPONS.knife;
  me.lastFire = now + (heavy ? def.heavyMs - def.fireMs : 0);
  // quick slashes alternate forehand and backhand
  me.swings = !heavy && now - (me.swungAt || 0) < 1100 ? me.swings + 1 : 0;
  me.swungAt = now;
  const sw = me.sw = { kind: swingKind(heavy, me.swings), t: 0 };
  setTimeout(() => play(heavy ? 'knife_stab' : 'knife_swing', { vol: 0.7 }), heavy ? 130 : 40);
  sendMsg({ t: 'melee', heavy, n: me.swings & 1 });
  // the blade scrapes whatever solid thing is in front of it at the moment of contact
  setTimeout(() => {
    if (me.sw !== sw || !me.alive) return;
    camera.getWorldPosition(tmpO);
    raycaster.set(tmpO, aimDir());
    raycaster.far = heavy ? 1.5 : 1.2;
    const hit = raycaster.intersectObjects(worldMeshes, true)[0];
    if (!hit) return;
    shared.shake = Math.max(shared.shake, 0.25);
    play('knife_scrape', { vol: 0.5 });
    puff(hit.point.clone().addScaledVector(aimDir(), -0.05), 0xcfc4b4, { t: 0.5, max: 0.5, base: 0.08, grow: 1.5, op: 0.5, off: new THREE.Vector3(0, 0.2, 0) });
  }, heavy ? def.heavyHitMs : def.hitMs);
}

// Where a grenade would start and how fast it flies (same for the preview arc)
function nadeLaunch() {
  const d = aimDir();
  d.y += 0.15;
  d.normalize();
  camera.getWorldPosition(tmpO);
  const o = tmpO.clone().addScaledVector(d, 0.5);
  const v = d.multiplyScalar(WEAPONS.grenade.throwSpeed)
    .add(new THREE.Vector3(me.vel.x * 0.5, Math.max(0, me.vel.y) * 0.5, me.vel.z * 0.5));
  const r = (x) => Math.round(x * 1000) / 1000;
  return { o: o.toArray().map(r), v: v.toArray().map(r) };
}

// Grenades: hold the trigger (or G) to aim with the arc, release to throw
function startNadeAim() {
  if (!me.alive || !shared.playing || shared.hold || !keepNadeKind() || me.nadeAiming) return false;
  if (performance.now() - me.lastFire < WEAPONS.grenade.fireMs) return false;
  me.nadeAiming = true;
  play('pin', { vol: 0.6 });
  return true;
}
function throwNade(now) {
  me.nadeAiming = false;
  if (nadesOf() <= 0 || !me.alive) return;
  me.lastFire = now;
  const kd = me.nk;
  me[NADE_STOCK[kd]]--;
  me.throwAnim = 0.4;
  const { o, v } = nadeLaunch();
  const k = shared.nadeToken++;
  localNades.set(k, addNade(o, v, kd));
  sendMsg({ t: 'nade', o, v, k, kd: kd === 'he' ? undefined : kd });
  say(whoOf(me.id), 'nade', { chance: 0.6 });
  if (me.quickFrom) {
    const back = me.quickFrom;
    me.quickFrom = null;
    setTimeout(() => { if (me.w === 'grenade') { me.w = back; me.switchEnd = performance.now() + 200; } }, 300);
  } else if (!keepNadeKind() && me.w === 'grenade') {
    setTimeout(() => switchTo(me.prevW === 'grenade' || !owns(me.prevW) ? (owns('rifle') ? 'rifle' : 'pistol') : me.prevW), 300);
  }
}
function cancelNade() {
  if (!me.nadeAiming) return;
  me.nadeAiming = false;
  if (me.quickFrom) { me.w = me.quickFrom; me.quickFrom = null; }
}
// G / touch grenade button: pull out a grenade, aim while held, throw on release
shared.nadeKeyHeld = false;
function quickNadeDown() {
  if (shared.nadeKeyHeld || !me.alive || !shared.playing || !keepNadeKind()) return;
  if (me.w !== 'grenade') {
    me.quickFrom = me.w;
    me.prevW = me.w;
    me.w = 'grenade';
    me.reloading = false;
    shared.aiming = false;
  }
  if (startNadeAim()) shared.nadeKeyHeld = true;
  else if (me.quickFrom) { me.w = me.quickFrom; me.quickFrom = null; }
}
function quickNadeUp() {
  if (!shared.nadeKeyHeld) return;
  shared.nadeKeyHeld = false;
  if (me.nadeAiming) throwNade(performance.now());
}

function weaponTick(now) {
  const def = WEAPONS[me.w];
  if (me.reloading && now >= me.reloadEnd) {
    me.reloading = false;
    const endless = shared.mode === 'practice'; // on the firing range the spare ammunition does not run out
    const take = endless ? def.mag - me.ammo[me.w] : Math.min(def.mag - me.ammo[me.w], me.reserve[me.w]);
    me.ammo[me.w] += take;
    if (!endless) me.reserve[me.w] -= take;
  }
  const byHand = shared.mouseDown || touch.fire || touch.fireTap || gpad.fire;
  const trigger = byHand || autoFire;
  touch.fireTap = false;
  // fired for the player, a one-shot gun shoots again as soon as it can
  if (!byHand && autoFire && !def.auto && now - me.lastFire >= def.fireMs) shared.semiLatch = false;
  if (me.nadeAiming && !shared.nadeKeyHeld && !trigger) throwNade(now);
  if (!trigger) shared.semiLatch = false;
  if (!trigger || !canAct(now)) return;
  if (now - me.lastFire < def.fireMs) return;
  if (def.type === 'gun') {
    if (!def.auto && shared.semiLatch) return;
    shared.semiLatch = true;
    fireGun(def, now);
  } else if (def.type === 'melee') {
    melee(false, now);
  } else if (def.type === 'nade') {
    if (shared.semiLatch) return;
    shared.semiLatch = true;
    startNadeAim();
  }
}

// ---- Help for thumbs and sticks: slower sight on an enemy, following, automatic fire (assist.js) ----
let autoFire = false; let autoUntil = 0; shared.mouseAt = -1e9;
const helpTargets = [], eyeAt = new THREE.Vector3(), NO_HELP = { slow: 1, yaw: 0, pitch: 0, on: false, dist: 0, steady: 0 };
function aimAid(now) {
  const def = WEAPONS[me.w];
  // only for whoever is playing with thumbs or a gamepad right now, never together with a mouse
  const byTouch = now - touch.usedAt < 10000 || touch.fire, byPad = now - gpad.usedAt < 2000;
  if (!settings.aimAssist && !settings.autoFire || !(byTouch || byPad) || now - shared.mouseAt < 2000 || !shared.playing || !me.alive || def.type !== 'gun') { autoFire = false; return NO_HELP; }
  helpTargets.length = 0;
  for (const [id, r] of remotes) {
    if (!r.alive || !r.group.visible || (shared.teamMode && r.team === me.team) || String(id).startsWith('self')) continue;
    const p = r.group.position;
    if (smokes.length && smokeBetween(smokes, camera.position.toArray(), [p.x, p.y + 1.2, p.z])) continue; // nobody is helped to aim through smoke
    helpTargets.push({ id, x: p.x, y: p.y, z: p.z, h: r.crouch ? CROUCH.height : 1.78 });
  }
  camera.getWorldPosition(eyeAt);
  const scoped = shared.aiming && camera.fov < def.adsFov + 5;
  const steering = touch.lookDX !== 0 || touch.lookDY !== 0 || touch.move.x !== 0 || touch.move.y !== 0 || gpad.look.x !== 0 || gpad.look.y !== 0 || gpad.move.x !== 0 || gpad.move.y !== 0;
  const h = aimHelp({ eye: eyeAt.toArray(), yaw: me.yaw, pitch: me.pitch, zoom: camera.fov / settings.fov, targets: helpTargets, solids, now, steering });
  // the trigger: after the sight has rested on them for a moment, and a little longer than it stays there
  const reach = def.pellets ? 14 : 60;
  if (settings.autoFire && byTouch && h.on && h.steady > 130 && h.dist < reach && !def.proj && (me.w !== 'sniper' || scoped)) autoUntil = now + (def.auto ? 120 : 0);
  autoFire = settings.autoFire && byTouch && (now < autoUntil || (h.on && h.steady > 130 && h.dist < reach && !def.proj && (me.w !== 'sniper' || scoped)));
  return settings.aimAssist ? h : NO_HELP;
}

function secondary(down) {
  const now = performance.now();
  const def = WEAPONS[me.w];
  if (def.type === 'melee') {
    if (down && canAct(now) && now - me.lastFire >= def.fireMs) melee(true, now);
    return;
  }
  if (def.type === 'nade') { if (down) cancelNade(); return; }
  if (def.type !== 'gun' || me.reloading) { shared.aiming = false; return; }
  if (settings.toggleAim) { if (down) shared.aiming = !shared.aiming; } else shared.aiming = down;
}

export {
  switchTo, cycleWeapon, cycleNade, startReload, gunHeat, stance, useDoor, useKey, melee, cancelNade, quickNadeDown, quickNadeUp, weaponTick,
  aimAid, secondary, inspect,
};

// For the parts that load earlier and call these later
Object.assign(late, { switchTo, showEndScreen, hideEndScreen, nadeLaunch });
