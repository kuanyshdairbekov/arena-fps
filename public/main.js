// The game client's entry point: loads the parts in client/ in order and runs the frame loop.
// Each part imports what it needs from the parts before it; see client/state.js for the two things
// that go the other way.
import * as THREE from 'three';
import { MAP, PLAYER, WEAPONS, WEAPON_ORDER, NET, smokeBetween } from './map.js';
import { punchOf, coneOf } from './ballistics.js';
import { hitWorld, CROUCH, LADDER, loud } from './physics.js';
import { settings } from './settings.js';
import { play, setListener, setVitals, ambienceLevel } from './audio.js';
import { touch } from './touch.js';
import { gyro, takeGyro } from './gyro.js';
import { pad as gpad, pollGamepad } from './gamepad.js';
import { VM_POSE, remoteGun } from './models.js';
import { ragdollReady, stepRagdolls } from './ragdoll.js';
import { createViewAnim } from './viewanim.js';
import { LOOKS, buildPerson, makeArms, poseArms } from './people.js';
import { shared } from './client/state.js';
import { stage } from './client/boot.js';
import { me } from './client/player.js';
import { syncSetup } from './client/ui.js';
import { renderer, scene, camera, gfx, adaptQuality, sunShadow } from './client/scene.js';
import {
  doorOpen, solids, waterMeshes, trees, animateDust, animateDoors, liftStart, updateLifts, padObjs, animateRuin, animateMetro, animateTheme,
  animatePads,
} from './client/world.js';
import { viewmodels, flash } from './client/viewmodel.js';
import { physics, RUNG } from './client/move.js';
const LADDERS = MAP.boxes.filter((b) => b.ladder);
import {
  remotes, TEAM_COLOR, nameSprite, makeRemote, animateRemote, selfBody, deathCam, showBoosts, sampleRemote,
} from './client/remotes.js';
import {
  sparkGeo, puffTex, debrisGeo, rocketTpl, stepRockets, updateFx, nadeTpl, stepNades, arcLine, arcMarker, arcDots,
  updateArc, stepSmokes, smokes,
} from './client/effects.js';
import { pickupMeshes, animatePickups, damage } from './client/feedback.js';
import { specCam, bombFrame } from './client/bomb.js';
import { ecoFrame } from './client/economy.js';
import { onMessage, netTick } from './client/net.js';
import {
  switchTo, startReload, gunHeat, stance, useDoor, melee, quickNadeDown, quickNadeUp, weaponTick, aimAid, inspect,
} from './client/weapons.js';
import { hideMenu, look, padActions } from './client/input.js';
import { radar, updateHUD } from './client/hud.js';
import { radioTick } from './client/radio.js';

// ================= Main loop =================
let lastFrame = performance.now();
let headRoll = 0, wasOnGround = true;
const view = createViewAnim(viewmodels, VM_POSE, WEAPONS);

function frame(tick) {
  requestAnimationFrame(frame);
  const now = performance.now();
  // step by the display's own clock: the moment this callback happens to run jitters by milliseconds
  const at = tick ?? now, dt = Math.min(Math.max(0, at - lastFrame) / 1000, 0.05);
  lastFrame = at;
  stepRagdolls(dt); // bodies that are falling

  // Thumbs, gamepad and the phone's tilt turn the view; on an enemy the sight slows down
  pollGamepad(padActions);
  radioTick(now);
  const help = aimAid(now);
  if (touch.lookDX || touch.lookDY) {
    if (shared.playing && me.alive) look(touch.lookDX, touch.lookDY, 0.0045 * settings.touchSens * help.slow);
    touch.lookDX = touch.lookDY = 0;
  }
  const [gy, gp] = gyro.on ? takeGyro() : [0, 0]; // taken every frame, so a pause does not end in a jump
  if (shared.playing && me.alive) {
    if (gpad.look.x || gpad.look.y) look(gpad.look.x * dt, gpad.look.y * dt * 0.7, 3.4 * help.slow);
    const tilt = settings.gyro === 'always' || (settings.gyro === 'ads' && shared.aiming);
    const k = tilt ? settings.gyroSens * (shared.aiming ? camera.fov / settings.fov : 1) : 0;
    me.yaw += gy * k + help.yaw;
    me.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, me.pitch + gp * k + help.pitch));
  }

  updateLifts();
  if (me.alive) physics(dt, shared.playing && !shared.hold); // no walking while the round is being set up or the hands are on the bomb
  if (me.landed) play('land', { vol: Math.min(1, Math.max(0.6, me.landed / 14)) });
  weaponTick(now);
  me.recoil = Math.max(0, me.recoil - dt * 8);
  { // the view follows the recoil pattern: up quickly with each shot, back down as the gun settles
    const gd = WEAPONS[me.w], on = me.alive && gd.type === 'gun';
    const want = on ? punchOf(gd, gunHeat(gd, now), { ads: shared.aiming, crouch: me.crouch }) : [0, 0];
    for (let i = 0; i < 2; i++) me.punch[i] += (want[i] - me.punch[i]) * (1 - Math.exp(-(Math.abs(want[i]) > Math.abs(me.punch[i]) ? 34 : 13) * dt));
    shared.spreadNow = on ? coneOf(gd, stance(gd, now, false)) : 0;
  }

  // Camera
  const watching = specCam(dt, now); // «Бомба»: out until the end of the round, looking over a teammate's shoulder
  if (watching) {
    // the camera is already where it should be
  } else if (me.seq === 0) {
    const a = now / 9000, [r, h, tilt] = MAP.menuCam || [45, 22, -0.42]; // menu: slow orbit over the map
    camera.position.set(Math.sin(a) * r, h, Math.cos(a) * r * 0.9);
    me.yaw = a; me.pitch = tilt;
  } else if (me.alive) {
    me.eyeH += ((me.crouch ? CROUCH.eye : PLAYER.eye) - me.eyeH) * (1 - Math.exp(-10 * dt));
    const h = view.headBob(dt, me, shared.aiming);
    camera.position.set(me.pos.x + Math.cos(me.yaw) * h.x, me.pos.y + me.eyeH + h.y, me.pos.z - Math.sin(me.yaw) * h.x);
    headRoll = h.roll;
    // exactly when the foot lands; a walk (Shift) and a crouch make no sound, here or for anybody else
    if (view.S.step && loud(Math.hypot(me.vel.x, me.vel.z), me.w, me.crouch)) play('step', { vol: 0.34 });
    if (wasOnGround && !me.onGround && me.vel.y > 3) play('step', { vol: 0.5 }); // pushing off for a jump is heard too
    wasOnGround = me.onGround;
  } else if (me.killed) {
    deathCam(dt, now);
  } else {
    camera.position.y = Math.max(me.pos.y + 0.4, camera.position.y - dt * 2);
  }
  const sh = shared.shake * 0.03;
  if (!watching && !(me.killed && !me.alive)) camera.rotation.set(Math.max(-1.56, Math.min(1.56, me.pitch + me.punch[1])) + (Math.random() - 0.5) * sh, me.yaw + me.punch[0] + (Math.random() - 0.5) * sh, me.alive ? headRoll : 0);
  shared.shake = Math.max(0, shared.shake - dt * 2.5);

  const def = WEAPONS[me.w];
  const targetFov = shared.aiming && me.alive && def.type === 'gun' ? def.adsFov : settings.fov;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 16);
    camera.updateProjectionMatrix();
  }
  setListener(camera.position, me.yaw);
  setVitals(me.hp, me.alive || me.seq === 0);
  scene.userData.sky.position.copy(camera.position);

  // Viewmodel
  for (const w of WEAPON_ORDER) viewmodels[w].visible = false;
  const vm = viewmodels[me.w];
  const scoped = me.w === 'sniper' && shared.aiming && camera.fov < 30;
  vm.visible = me.alive && me.seq > 0 && !scoped;
  if (me.alive) view.gun(dt, now, me, shared.aiming, false);

  // Remote players: rendered NET.interpMs in the past between two real snapshots
  if (shared.clockOffset !== null) shared.drawOffset = shared.drawOffset === null || Math.abs(shared.clockOffset - shared.drawOffset) > 250 ? shared.clockOffset : shared.drawOffset + (shared.clockOffset - shared.drawOffset) * (1 - Math.exp(-3 * dt));
  const rt = shared.drawOffset === null ? 0 : now - shared.drawOffset - NET.interpMs;
  for (const r of remotes.values()) {
    if (!r.alive) {
      // Corpse: falls over and lies where it died until the respawn
      r.group.visible = r.deadT < 5.6 && r.buf.length > 0; // lies there until the respawn
      r.rig.visible = true;
      if (r.ghost) r.ghost.visible = false;
      if (r.aura) r.aura.visible = false;
      if (r.group.visible) animateRemote(r, dt);
      continue;
    }
    const s = sampleRemote(r, rt);
    r.group.visible = !!s;
    if (!s) continue;
    // stairs: the body rises evenly instead of hopping from step to step
    const lift = s.p[1] - (r.drawY ?? s.p[1]);
    r.drawY = Math.abs(lift) > 0.6 ? s.p[1] : r.drawY === undefined ? s.p[1] : r.drawY + lift * (1 - Math.exp(-(r.inAir ? 45 : 16) * dt));
    r.group.position.set(s.p[0], r.drawY, s.p[2]);
    r.group.rotation.y = s.y;
    r.pitch = s.pi;
    if (r.shownW !== r.w) {
      for (const w of WEAPON_ORDER) r.guns[w].visible = w === r.w;
      if (r.w) poseArms(r.arms, r.w);
      r.shownW = r.w;
    }
    const mx = s.p[0] - r.last.x, mz = s.p[2] - r.last.z, near = Math.hypot(mx, mz) < 1 && dt > 0;
    const lastY = r.last.y, vy = dt > 0 ? (s.p[1] - lastY) / dt : 0;
    r.last.set(s.p[0], s.p[1], s.p[2]);
    // somebody climbing a ladder at full speed is heard from far away (slowly, with the quiet-walk key: not at all)
    if (LADDERS.length && Math.abs(vy) > (LADDER.speed + LADDER.sneak) / 2 && Math.abs(vy) < LADDER.speed * 1.4 && LADDERS.some((b) => s.p[0] > b.minX - 0.6 && s.p[0] < b.maxX + 0.6 && s.p[2] > b.minZ - 0.6 && s.p[2] < b.maxZ + 0.6 && s.p[1] < b.maxY + 0.3)) {
      if (r.rungY === undefined) r.rungY = s.p[1];
      else if (Math.abs(s.p[1] - r.rungY) >= RUNG) { r.rungY = s.p[1]; play('ladder', { at: s.p, vol: 1, maxDist: 34 }); }
    } else if (Math.abs(vy) < 0.3 || Math.abs(vy) > LADDER.speed * 1.4) r.rungY = undefined;
    const air = !hitWorld(solids, s.p[0], s.p[1] - 0.25, s.p[2], 0.3);
    // a jump is loud at both ends, crouched or not: the push off the ground and the landing
    r.airT = air ? (r.airT || 0) + dt : 0;
    if (near && air && !r.inAir && vy > 3) play('step', { at: s.p, vol: 1, maxDist: 25 });
    if (near && !air && r.inAir && r.wasAirT > 0.2) play('land', { at: s.p, vol: 0.9, maxDist: 25 });
    r.wasAirT = r.airT;
    r.inAir = air;
    const strike = animateRemote(r, dt, near ? mx / dt : 0, near ? mz / dt : 0, air);
    showBoosts(r, now);
    if (smokes.length && smokeBetween(smokes, camera.position.toArray(), [s.p[0], s.p[1] + 1.4, s.p[2]])) r.tag.visible = false; // no name over somebody behind smoke
    // Footsteps of other players give positional cues; a walk and a crouch are silent
    r.pace = near ? (r.pace || 0) + (Math.hypot(mx, mz) / dt - (r.pace || 0)) * (1 - Math.exp(-12 * dt)) : 0;
    if (strike && near && loud(r.pace, r.w, r.crouch)) play('step', { at: s.p, vol: 0.8, maxDist: 25 });
  }
  stepNades(dt);
  stepSmokes(dt, now, camera.position);
  bombFrame(now, dt);
  ecoFrame(now);
  stepRockets(dt);
  animateDoors(dt);
  trees.animate(dt, now);
  updateArc(me.nadeAiming && me.alive && shared.playing);
  animatePickups(now);
  animatePads(now);
  animateRuin(now);
  animateMetro(dt, now);
  shared.weather = animateTheme(Math.min(dt, 0.05), now); // 0 to 1: how thick the snowstorm is (ski-look.js)
  if (MAP.storm) ambienceLevel(1 + 1.3 * shared.weather);
  for (const w of waterMeshes) w.position.y = (MAP.id === 'villa' ? -0.45 : w.userData.y) + Math.sin(now / 900) * 0.012;
  if (animateDust) animateDust(Math.min(dt, 0.05), now, camera.position);

  updateFx(dt);
  netTick(now);
  updateHUD(now, dt);
  scene.userData.sky.material.uniforms.time.value = now / 1000;
  adaptQuality(dt);
  gfx.update(dt, now, camera);
  // late scenery has arrived (or this is the first frame): redraw the far shadows, without the people
  if (shared.farShadows) { shared.farShadows = false; sunShadow.capture([camera, ...[...remotes.values()].map((r) => r.group), ...(selfBody ? [selfBody.group] : [])]); }
  renderer.shadowMap.needsUpdate = (shared.shadowTick++ & 1) === 0;
  if (renderer.shadowMap.needsUpdate) { camera.updateMatrixWorld(); sunShadow.aim(camera); }
  if (shared.composer) shared.composer.render(); else renderer.render(scene, camera);
}
// Debug access for testing: open the page with ?debug
if (new URLSearchParams(location.search).has('debug')) window.__arena = { sunShadow, shared, damage, onMessage, MAP, animateRuin, animateTheme, liftStart, padObjs, pickupMeshes, physics, look: gfx, radar, solids, THREE, view, melee, startReload, remotes, me, camera, makeRemote, animateRemote, viewmodels, inspect, quickNadeDown, quickNadeUp, hideMenu, switchTo, useDoor, doorOpen, scene, renderer, setAim: (v) => { shared.aiming = v; }, get selfBody() { return selfBody; }, ragdollReady, get composer() { return shared.composer; }, set composer(v) { shared.composer = v; } };

// ---- Warm-up: compile every shader up front ----
// The first explosion, rocket, tracer or soldier used to compile its shaders mid-fight, and
// the picture froze for a moment each time. Build one of each out of sight, compile them all
// while the menu is open (in parallel where the browser supports it), then throw them away.
{
  const warm = new THREE.Group();
  warm.position.set(0, -500, 0);
  const at = new THREE.Vector3();
  const sprite = (additive) => new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
  warm.add(sprite(false), sprite(true), nameSprite('warm', true));
  warm.add(new THREE.Mesh(debrisGeo, new THREE.MeshStandardMaterial({ color: 0x3a342c, roughness: 1, transparent: true })));
  warm.add(new THREE.Mesh(new THREE.CircleGeometry(1, 8), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })));
  warm.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([at, new THREE.Vector3(0, 1, 0)]), new THREE.LineBasicMaterial({ transparent: true })));
  warm.add(new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ transparent: true })));
  warm.add(rocketTpl.clone(), nadeTpl.clone(), flash.clone());
  const rig = new THREE.Group();
  const person = buildPerson(rig, new THREE.Color(0x2f6fe0), 'm', 1, 1);
  const aim = new THREE.Group(); rig.add(aim);
  for (const w of WEAPON_ORDER) aim.add(remoteGun(w));
  poseArms(makeArms(aim, person.accent, person.look), 'rifle');
  warm.add(rig);
  for (const w of WEAPON_ORDER) viewmodels[w].visible = true;
  const hidden = [arcLine, arcMarker, arcDots].filter((o) => !o.visible);
  hidden.forEach((o) => { o.visible = true; });
  scene.add(warm);
  const done = () => {
    scene.remove(warm);
    hidden.forEach((o) => { o.visible = false; });
    for (const w of WEAPON_ORDER) viewmodels[w].visible = false;
    stage('shaders');
  };
  // Shaders differ by output: straight to the screen, or into the post-processing buffer
  // (high quality). Compile both, since dynamic resolution may switch post-processing off.
  const compileFor = (target) => {
    renderer.setRenderTarget(target);
    const p = renderer.compileAsync ? renderer.compileAsync(scene, camera) : Promise.resolve(renderer.compile(scene, camera));
    renderer.setRenderTarget(null);
    return p;
  };
  try {
    const jobs = [compileFor(null)];
    if (shared.composer) jobs.push(compileFor(shared.composer.renderTarget1));
    Promise.all(jobs).catch(() => {}).finally(done);
  } catch { renderer.setRenderTarget(null); done(); }
}

// Build the characters one at a time while the menu is open, so nobody's arrival stutters
{
  const jobs = [];
  // first those used without teams (side follows the number), then the rest for the team mode
  for (const other of [0, 1]) for (const skin of ['m', 'f']) for (let id = 0; id < LOOKS; id++) jobs.push([new THREE.Color(TEAM_COLOR[(id + other) % 2]), skin, id, (id + other) % 2]);
  const next = () => {
    const j = jobs.shift();
    if (!j || shared.playing) return;
    buildPerson(new THREE.Group(), ...j);
    setTimeout(next, 30);
  };
  setTimeout(next, 800);
}

// ---- The game used to plan an offline cache (a service worker). It never switched on and the
// browser's own cache does the job, so any copy left on a device is removed. ----
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((list) => list.forEach((r) => r.unregister())).catch(() => {});
  if (self.caches) caches.keys().then((keys) => keys.filter((k) => k.startsWith('arena-')).forEach((k) => caches.delete(k))).catch(() => {});
}

syncSetup();
frame();
