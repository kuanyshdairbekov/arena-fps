import * as THREE from 'three';
import { MAP, PLAYER, WEAPONS, WEAPON_ORDER, NET, C, leafBox, DOOR, POWERUPS, BOOST, liftTop, liftBox } from './map.js';
import { heatNow, punchOf, coneOf, shotSeed, shotDirs, dirOf, traceWorld, MAX_HEAT, ZONE_NAME } from './ballistics.js';
import { hitWorld, stepPlayer, stepNade, CROUCH, touchPad, PAD_R } from './physics.js';
import { SERVER_URL } from './config.js';
import { room, initRoom, joined as roomJoined, failed as roomFailed, inPublic, go as openRoom } from './room.js';
import { settings, onChange, buildSettingsForm, info } from './settings.js';
import { binds, actionOf, keyName, buildKeybindForm, onBindsChange } from './keybinds.js';
import { initAudio, play, setListener, playMusic, startAmbience, setSurface, cancelReload, bulletFx, say, cry, announce, myKill, myDeath, setVitals, sting, bindUiSounds, mutes, toggleMute } from './audio.js';
import { touch, setupTouch, enterMobileFullscreen, IS_TOUCH, releaseAllTouches } from './touch.js';
import { gyro, enableGyro, takeGyro, gyroStatus } from './gyro.js';
import { pad as gpad, pollGamepad } from './gamepad.js';
import { aimHelp } from './assist.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildDesertProps } from './props-desert.js';
import { buildVillaProps } from './props-villa.js';
import { loadModelProps } from './props-models.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { carModel } from './car.js';
import { createRadar } from './radar.js';
import { createDamage } from './damage.js';
import { buildTrees } from './nature.js';
import { bakeNode, lampModel, SOLDIER, MAT, box, buildViewmodel, VM_POSE, loadGunModels, remoteGun, rocketMesh, nadeMesh } from './models.js';
import { initGait, animatePerson, animateDeath, resetDeath } from './gait.js';
import { loadSoldiers, needSoldier, wearSkin, driveSkin } from './soldier-skin.js';
import { SKINS, SKIN, skinFor } from './skins.js';
import { loadClips, clipsReady, hasClip, clipSeconds, startDeath, stepDeath, endDeath, startReact, tickReact } from './soldier-anim.js';
import { loadRagdoll, ragdollDoors, ragdollReady, trackRagdoll, startRagdoll, stepRagdolls, endRagdoll } from './ragdoll.js';
import { swingPose, swingTwist, swingKind, SWING_MS } from './knife.js';
import { createViewAnim } from './viewanim.js';
import { LOOKS, buildPerson, makeArms, poseArms, applyHands } from './people.js';

// Loading screen (menu.js): report a finished stage, then give the page a moment to draw it
const stage = (k) => { window.__load?.step(k); return new Promise((r) => setTimeout(r, 20)); };
await stage('code');
import { initLook, LOOK_SKY_GLSL, LOOK_OUTPUT_SHADER } from './look.js';
import { sunPosition } from './light/sun.js';
import { readSnap } from './snapshot.js';

// ================= DOM =================
const $ = (id) => document.getElementById(id);
const ui = {
  overlay: $('overlay'), name: $('name'), play: $('play'), status: $('status'),
  settingsBtn: $('open-settings'), settings: $('settings'),
  hp: $('hp'), hpfill: $('hpfill'), ammo: $('ammo'), wname: $('wname'), slots: $('slots'),
  hit: $('hitmarker'), zone: $('hitzone'), dmg: $('damage'), flash: $('flashbang'), feed: $('killfeed'), center: $('center-msg'),
  sb: $('scoreboard'), sbBody: $('sb-body'), sbStats: $('sb-stats'), stats: $('stats'), scope: $('scope'), crosshair: $('crosshair'),
  toast: $('toast'), boosts: $('boosts'), fxglow: $('fxglow'), botDiff: $('bot-diff'), botAdd: $('bot-add'), botAdd3: $('bot-add3'), botClear: $('bot-clear'), botCount: $('bot-count'),
  setup: $('setup'), teamRow: $('team-row'), teamScore: $('teamscore'), hint: $('hint'), sub: $('sub'),
  end: $('endscreen'), endTitle: $('end-title'), endSub: $('end-sub'), endBody: $('end-body'), endTimer: $('end-timer'),
  scoreBtn: $('open-score'), sbClose: $('sb-close'),
};
// Match choices made in the menu before joining
let teamMode = false;
const choice = {
  mode: localStorage.getItem('arena-mode') === 'tdm' ? 'tdm' : 'ffa',
  team: ['0', '1'].includes(localStorage.getItem('arena-team')) ? Number(localStorage.getItem('arena-team')) : -1,
  // one chosen character per side, and which of the two I wear in a match without teams
  // (with teams the team decides)
  chs: (() => {
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem('arena-chars')) || []; } catch { /* first visit */ }
    const f = localStorage.getItem('arena-skin') === 'f'; // the choice made before there were skins
    return [0, 1].map((s) => skinFor(saved[s] || (f ? ['gang-f', 'police-f'][s] : undefined), s).id);
  })(),
  look: ['0', '1'].includes(localStorage.getItem('arena-look')) ? Number(localStorage.getItem('arena-look')) : Math.random() < 0.5 ? 0 : 1,
};
// The same rows work before joining (choices are remembered) and in the pause menu, where nothing
// happens until the player confirms with the button below them
const SIDE_NAMES = ['Террористы', 'Спецназ'];
// where each side starts, by map
const SIDES_OF = { villa: ['дом', 'улица'], desert: ['север', 'юг'], fort: ['север', 'юг'] };
const MAP_LABEL = { villa: 'Вилла', desert: 'Пустыня', fort: 'Форт' };
const segs = [];
let pickedMap = MAP.id;
function syncSetup() {
  for (const f of segs) f();
  ui.teamRow.style.display = choice.mode === 'tdm' ? '' : 'none';
  const tb = $('team-seg').querySelectorAll('button');
  (SIDES_OF[pickedMap] || SIDES_OF.desert).forEach((where, i) => { tb[i].textContent = `${SIDE_NAMES[i]} · ${where}`; });
  // characters: any of the four without teams; with teams only those of the chosen side
  const tdm = choice.mode === 'tdm', side = tdm ? choice.team : choice.look;
  for (const b of $('char-seg').querySelectorAll('button')) {
    const s = SKIN[b.dataset.v].side;
    b.style.display = tdm && side >= 0 && s !== side ? 'none' : '';
    b.classList.toggle('on', b.dataset.v === choice.chs[s] && (side < 0 || s === side));
  }
  $('char-note').textContent = tdm && side < 0 ? 'Выберите бойца для каждой стороны: наденете того, в чью команду попадёте' : '';
  const inGame = !!me.id, moving = inGame && (pickedMap !== MAP.id || (choice.mode === 'tdm') !== teamMode);
  const changed = moving || (inGame && teamMode && choice.team !== me.team);
  ui.setup.classList.toggle('ingame', inGame);
  ui.setup.classList.toggle('changed', changed);
  if (changed) $('apply').textContent = moving
    ? `${room.code ? 'Перенести комнату' : 'Перейти'}: ${(MAP_LABEL[pickedMap] || pickedMap)} · ${choice.mode === 'tdm' ? 'команда на команду' : 'все против всех'}`
    : `Перейти в команду «${MAP.teamNames[choice.team]}»`;
}
function bindSeg(id, key, store, parse = (v) => v) {
  const seg = $(id);
  segs.push(() => { for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', parse(b.dataset.v) === choice[key]); });
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    choice[key] = parse(b.dataset.v);
    if (key === 'mode' && me.id && choice.team < 0) choice.team = 0;
    if (!me.id) localStorage.setItem(store, b.dataset.v);
    syncSetup();
  });
}
// The page is built for one map, so another map (or mode) means loading the page again
function openMap(id) {
  localStorage.setItem('arena-map', id);
  localStorage.setItem('arena-name', ui.name.value.trim().slice(0, 16));
  const u = new URL(location.href);
  u.searchParams.set('map', id);
  u.searchParams.delete('room'); // a room plays on its own map; picking another one here means a public match
  location.href = u.toString();
}
{
  const seg = $('map-seg');
  segs.push(() => { for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === pickedMap); });
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.v === pickedMap) return;
    if (!me.id) { openMap(b.dataset.v); return; }
    pickedMap = b.dataset.v;
    syncSetup();
  });
  ui.sub.textContent = `Карта: ${MAP.name}`;
}
$('apply').onclick = () => {
  if (pickedMap === MAP.id && (choice.mode === 'tdm') === teamMode) {
    sendMsg({ t: 'team', team: choice.team });
    ui.play.click(); // back into the match
    return;
  }
  localStorage.setItem('arena-mode', choice.mode);
  if (choice.mode === 'tdm') localStorage.setItem('arena-team', choice.team);
  // someone who played with bots and nobody else gets the same number of bots over there
  const nb = lastSnap.filter((p) => p.b).length;
  if (nb && lastSnap.length - nb === 1) sessionStorage.setItem('arena-bots', JSON.stringify({ n: nb, diff: ui.botDiff.value }));
  // a room moves as a whole: the server sends everyone in it to the new map
  if (room.code) { sendMsg({ t: 'roomset', map: pickedMap, mode: choice.mode }); return; }
  hangUp();
  openMap(pickedMap);
};
bindSeg('mode-seg', 'mode', 'arena-mode');
bindSeg('team-seg', 'team', 'arena-team', Number);
// The character I wear right now, and first-person hands to match
const myChar = () => SKIN[choice.chs[teamMode ? me.team ?? 0 : choice.look]];
function myHands() { const c = myChar(); applyHands(me.id, c.f ? 'f' : 'm', c.side, c.hands); }
$('char-seg').innerHTML = SKINS.map((s) => `<button data-v="${s.id}" style="background-image:url(/ui/char-${s.id}.jpg)"><b>${s.name}</b></button>`).join('');
$('char-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const s = SKIN[b.dataset.v].side;
  choice.chs[s] = b.dataset.v;
  localStorage.setItem('arena-chars', JSON.stringify(choice.chs));
  if (choice.mode !== 'tdm') { choice.look = s; localStorage.setItem('arena-look', s); }
  if (me.id) { // already in a match: the others see the new character at once
    sendMsg({ t: 'skin', ch: choice.chs, look: choice.look });
    myHands();
  }
  syncSetup();
});
ui.name.value = localStorage.getItem('arena-name') || '';

// ================= Renderer / scene =================
// "Auto" renders like the phone version on every device: full sharpness, soft shadows, no
// heavy post-processing. "High" adds ambient occlusion, bloom and grading (needs a strong GPU).
const HIGH = settings.graphics === 'high';
const LOW = settings.graphics === 'low';
const renderer = new THREE.WebGLRenderer({ antialias: !IS_TOUCH && !HIGH, powerPreference: 'high-performance' });
// Up to 1.5x pixels like on phones (laptops with 125-150% Windows scaling stay sharp);
// with post-processing ("Ultra") or on "Low", 1x. Dynamic resolution below backs off if slow.
renderer.setPixelRatio(Math.min(devicePixelRatio, IS_TOUCH || (!HIGH && !LOW) ? 1.5 : 1));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = LOW ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // redrawn every other frame (see frame())
let shadowTick = 0;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);

// Each map has its own light: a cool green estate, or a hot, dusty desert town
const DESERT_LOOK = MAP.theme === 'desert';
const HORIZON = DESERT_LOOK ? 0xf0d3a6 : 0xd3e2ee;
const scene = new THREE.Scene();
scene.background = new THREE.Color(HORIZON);
scene.fog = new THREE.Fog(HORIZON, 55, 230);

const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.03, 300);
camera.rotation.order = 'YXZ';
scene.add(camera);

// in the desert, warm light bounces up from the sand
// Golden hour: a strong warm sun against cool, much weaker skylight, so shadows read clearly
scene.add(DESERT_LOOK ? new THREE.HemisphereLight(0xdfe6f5, 0xa87c4c, 0.5) : new THREE.HemisphereLight(0xd6e4ff, 0x8f9a72, 0.5));
const sun = new THREE.DirectionalLight(DESERT_LOOK ? 0xffc284 : 0xffc07e, DESERT_LOOK ? 4.6 : 4.5);
sun.position.set(...sunPosition(DESERT_LOOK, MAP.sunHeight)); // late afternoon: low sun, long shadows (shared with the light bake)
sun.target.position.set(0, 0, -2);
sun.castShadow = true;
const SHADOW = IS_TOUCH || LOW ? 1024 : 2048;
sun.shadow.mapSize.set(SHADOW, SHADOW);
Object.assign(sun.shadow.camera, { left: -66, right: 66, top: 62, bottom: -62, near: 1, far: 180 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

// The look: baked bounced light, haze, tone curve and grade (look.js). Set up before anything is drawn.
const gfx = initLook(renderer, {
  map: MAP, low: LOW,
  sun: sun.position.clone().sub(sun.target.position), sunColor: new THREE.Color(DESERT_LOOK ? 0xffb268 : 0xffb060),
  horizon: new THREE.Color(HORIZON),
  // haze: thickness per metre, how fast it thins with height, glow towards the sun, ground level
  air: DESERT_LOOK ? [0.006, 0.07, 0.9, -4] : [0.0042, 0.06, 0.9, 0],
  tone: DESERT_LOOK ? [1.28, 0.3, 0.34] : [1.32, 0.3, 0.34], // saturation, contrast, vignette
  shade: [0.9, 0.98, 1.12], lit: [1.06, 1.0, 0.92], // cool shadows, warm lights
});
SOLDIER.userData.look = 'rim';

// Sky: vertical gradient dome with a soft glow around the sun
{
  const sunDir = sun.position.clone().sub(sun.target.position).normalize();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(260, 64, 40),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(DESERT_LOOK ? 0x3d74bd : 0x2f66b8) }, horizon: { value: new THREE.Color(HORIZON) },
        ground: { value: new THREE.Color(0x8d9aa3) }, sunDir: { value: sunDir }, time: { value: 0 },
      },
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform float time; varying vec3 vDir;
        ${LOOK_SKY_GLSL}
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; } return v; }
        float fbm3(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= 0.5; } return v; }
        // how much cloud there is at a point of the cloud layer: big soft shapes with ragged edges
        float cumulus(vec2 p) { float big = fbm3(p * 0.35 + 11.0); return fbm(p + vec2(big, -big) * 1.3) * 0.75 + big * 0.42; }
        void main() {
          vec3 dir = normalize(vDir);
          float h = dir.y;
          vec3 hz = lookHaze(dir); // the same horizon the haze fades into
          float s = max(0.0, dot(dir, sunDir));
          vec3 c;
          if (h > 0.0) {
            // deep blue overhead, paler lower down, and a warm band above the horizon on the sun's side
            float up = pow(min(1.0, h * 1.5), 0.62);
            c = mix(hz, mix(top * 1.25 + vec3(0.05, 0.07, 0.06), top * 0.82, smoothstep(0.25, 1.0, up)), up);
            float low = exp(-h * 7.0);
            c += vec3(1.0, 0.5, 0.2) * low * (0.1 + 0.45 * pow(s, 3.0)) + vec3(0.55, 0.3, 0.42) * low * 0.12 * (1.0 - s);
            vec2 sdir = normalize(sunDir.xz + 1e-4);
            float far = smoothstep(0.03, 0.3, h); // clouds melt into the haze near the horizon
            // high thin streaks, lit pink-gold by the low sun
            vec2 cu = dir.xz / (h + 0.3) * 1.1 + vec2(time * 0.0016, 0.0);
            float ci = smoothstep(0.46, 0.8, fbm(vec2(cu.x * 0.9 + cu.y * 0.4, cu.y * 5.0 - cu.x * 0.7) + fbm3(cu * 0.5) * 1.2)) * smoothstep(0.4, 0.62, fbm3(cu * 0.22 + 5.0)) * far;
            c = mix(c, mix(vec3(0.86, 0.66, 0.66), vec3(1.1, 0.74, 0.5), pow(s, 2.0)), ci * 0.34);
            // heaped clouds: bright warm side towards the sun, cool blue-grey bellies, glowing rims near the sun
            vec2 uv = vec2(40.0) + dir.xz / (h + 0.12) * 1.15 + vec2(time * 0.0035, time * 0.0009);
            float d = cumulus(uv), cover = smoothstep(0.56, 0.7, d) * far;
            if (cover > 0.003) {
              float toSun = cumulus(uv + sdir * 0.22);
              float lit = clamp(0.45 + (d - toSun) * 4.5, 0.0, 1.0);        // less cloud between here and the sun = brighter
              float thick = smoothstep(0.56, 0.95, d);
              vec3 shade = mix(vec3(0.42, 0.42, 0.56), vec3(0.27, 0.28, 0.4), thick) * (0.8 + 0.4 * up);
              vec3 sunny = mix(vec3(1.05, 0.7, 0.44), vec3(0.98, 0.84, 0.68), up);
              vec3 cc = mix(shade, sunny, lit * (0.6 + 0.4 * (1.0 - thick)));
              cc += vec3(1.3, 0.75, 0.35) * pow(s, 8.0) * (1.0 - thick) * 0.8; // light shining through thin edges
              cc = mix(hz * 1.05, cc, smoothstep(0.0, 0.3, h));
              c = mix(c, cc, cover * 0.94);
            }
          } else c = mix(hz, ground, min(1.0, -h * 4.0));
          c += vec3(1.0, 0.86, 0.62) * (pow(s, 700.0) * 4.0 + pow(s, 60.0) * 0.35 + pow(s, 10.0) * 0.14);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  // drawn after the opaque world: the depth test skips every pixel hidden behind houses,
  // trees and ground, so the cloud shader only runs where the sky is actually visible
  sky.renderOrder = 1e6;
  sky.frustumCulled = false;
  scene.add(sky);
  // camera follows; the dome is centred on it each frame
  scene.userData.sky = sky;
  // Image-based lighting from the same sky: reflections on metal, glass, paint and water
  const envScene = new THREE.Scene();
  envScene.add(sky.clone());
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.03, 0.1, 1000).texture;
  scene.environmentIntensity = DESERT_LOOK ? 0.6 : 0.75;
  pmrem.dispose();
}
// Both maps use photo-scanned materials and a real sky panorama for light and reflections
// (loaded on its own: if anything here fails, the map falls back to the drawn textures instead of the game not starting)
const PHOTO = await import('./photo.js')
  .then(async (mod) => ({ ...(await mod.loadPhoto(renderer, { low: IS_TOUCH || LOW, villa: !DESERT_LOOK, fort: MAP.theme === 'fort' })), mod }))
  .catch((e) => { console.warn('photo materials', e); return null; });
if (PHOTO) {
  scene.environment = PHOTO.env;
  scene.environmentIntensity = 0.5;
  // turn the panorama so its sun sits where our sun is
  scene.environmentRotation.y = Math.atan2(sun.position.z, sun.position.x) - PHOTO.sunAz;
}

await stage('textures');
await gfx.load().catch((e) => console.warn('baked light', e));
await stage('light');

// Post-processing: ground-truth ambient occlusion, soft bloom on bright lights, MSAA
let composer = null;
if (HIGH) {
  const w = innerWidth, h = innerHeight;
  const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, w, h);
  ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.5, thickness: 2.5, scale: 1.4, samples: 8 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 8 });
  ao.blendIntensity = 1;
  // keep name tags, smoke, glass, water and leaf cards out of the occlusion buffer
  ao.overrideVisibility = function () {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      if (o.isPoints || o.isLine || o.isSprite || (o.material && (o.material.transparent || o.material.alphaTest > 0))) o.visible = false;
    });
  };
  composer.addPass(ao);
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.5, 1.0));
  // the same tone curve and colour grade as without post-processing (look.js)
  const out = new ShaderPass(LOOK_OUTPUT_SHADER);
  out.material.toneMapped = false;
  composer.addPass(out);
  composer.setSize(w, h);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer?.setSize(innerWidth, innerHeight);
});

// ---- Dynamic resolution (computers) ----
// Big monitors and weak/integrated GPUs can't shade every pixel at full size, and then the
// picture stutters. If the frame rate drops, render a bit smaller (the browser scales it up),
// and if even that isn't enough on "auto" quality, switch the heavy post-processing off.
const BASE_PR = renderer.getPixelRatio();
const dyn = { scale: 1, cap: 1, acc: 0, n: 0, wait: 2 };
const DYN_MIN = Math.min(1, (HIGH ? 0.7 : 0.85) / BASE_PR); // as a fraction of the starting pixel ratio
function setRenderScale(s) {
  dyn.scale = s;
  renderer.setPixelRatio(BASE_PR * s);
  renderer.setSize(innerWidth, innerHeight);
  if (composer) { composer.setPixelRatio(BASE_PR * s); composer.setSize(innerWidth, innerHeight); }
}
function adaptQuality(dt) {
  if (IS_TOUCH || document.hidden || !playing) { dyn.acc = dyn.n = 0; return; }
  dyn.acc += dt; dyn.n++;
  if (dyn.acc < 1.5) return;
  const rate = dyn.n / dyn.acc;
  dyn.acc = dyn.n = 0;
  if (dyn.wait > 0) { dyn.wait--; return; } // let loading and spawning settle first
  // only steps in when it's really slow, and never below 85% so the picture stays sharp
  if (rate < 40 && dyn.scale > DYN_MIN) {
    dyn.cap = Math.min(dyn.cap, dyn.scale - 0.03); // don't climb back to a size that was too slow
    setRenderScale(Math.max(DYN_MIN, Math.round((dyn.scale - 0.075) * 1000) / 1000));
    dyn.wait = 1;
  } else if (rate > 55 && dyn.scale < 1 && dyn.scale + 0.075 <= dyn.cap) {
    setRenderScale(Math.min(1, Math.round((dyn.scale + 0.075) * 1000) / 1000));
    dyn.wait = 3;
  }
}

// ================= Map =================
// Procedural surface textures (drawn once on canvases): near-white detail that is
// tinted by each box's colour, also used as a bump map for relief.
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
function canvasTex(size, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
const speckle = (g, s, n, a, sz = 2, dark = true) => {
  for (let i = 0; i < n; i++) {
    g.fillStyle = dark ? `rgba(0,0,0,${rnd() * a})` : `rgba(255,255,255,${rnd() * a})`;
    const r = sz * (0.5 + rnd());
    g.fillRect(rnd() * s, rnd() * s, r, r);
  }
};
const TEX = {
  plaster: (g, s) => { g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, s, s); speckle(g, s, 2500, 0.07, 3); speckle(g, s, 800, 0.1, 2, false); },
  brick: (g, s) => {
    g.fillStyle = '#d8d0c4'; g.fillRect(0, 0, s, s);
    const rows = 8, bw = s / 4, bh = s / rows;
    for (let r = 0; r < rows; r++) for (let i = -1; i < 5; i++) {
      const v = 200 + rnd() * 55;
      g.fillStyle = `rgb(${v},${v * 0.93},${v * 0.88})`;
      g.fillRect(i * bw + (r % 2) * bw / 2 + 2, r * bh + 2, bw - 4, bh - 4);
    }
    speckle(g, s, 1500, 0.12);
  },
  planks: (g, s) => {
    g.fillStyle = '#e9dfcf'; g.fillRect(0, 0, s, s);
    const n = 6, w = s / n;
    for (let i = 0; i < n; i++) {
      const v = 215 + rnd() * 40;
      g.fillStyle = `rgb(${v},${v * 0.95},${v * 0.9})`; g.fillRect(i * w + 1, 0, w - 2, s);
      g.strokeStyle = 'rgba(80,50,20,0.18)'; g.lineWidth = 1;
      for (let k = 0; k < 5; k++) {
        g.beginPath(); const x = i * w + rnd() * w; g.moveTo(x, 0);
        g.bezierCurveTo(x + rnd() * 6 - 3, s / 3, x + rnd() * 6 - 3, s * 2 / 3, x, s); g.stroke();
      }
      g.fillStyle = 'rgba(60,35,15,0.5)'; g.fillRect(i * w, 0, 1.5, s);
      g.fillRect(i * w, (rnd() * s) | 0, w, 1.5);
    }
  },
  crate: (g, s) => {
    TEX.planks(g, s);
    g.strokeStyle = 'rgba(60,35,15,0.65)'; g.lineWidth = s / 14;
    g.strokeRect(s / 28, s / 28, s - s / 14, s - s / 14);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(s, s); g.stroke();
  },
  rooftile: (g, s) => {
    g.fillStyle = '#e6d8d0'; g.fillRect(0, 0, s, s);
    const rows = 8, h = s / rows, w = s / 6;
    for (let r = 0; r < rows; r++) for (let i = -1; i < 7; i++) {
      const x = i * w + (r % 2) * w / 2, y = r * h;
      const grd = g.createLinearGradient(0, y, 0, y + h);
      const v = 215 + rnd() * 35;
      grd.addColorStop(0, `rgb(${v},${v},${v})`); grd.addColorStop(1, `rgb(${v * 0.7},${v * 0.7},${v * 0.7})`);
      g.fillStyle = grd; g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w / 2 - 1, h / 2 + 2, 0, 0, Math.PI * 2); g.fill();
    }
  },
  stone: (g, s) => {
    g.fillStyle = '#d6d6d2'; g.fillRect(0, 0, s, s);
    const rows = 4, h = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * 40;
      while (x < s) {
        const w = 40 + rnd() * 50, v = 205 + rnd() * 45;
        g.fillStyle = `rgb(${v},${v},${v * 0.97})`; g.fillRect(x + 2, r * h + 2, w - 4, h - 4);
        x += w;
      }
    }
    speckle(g, s, 2500, 0.12);
  },
  grass: (g, s) => {
    g.fillStyle = '#d8e6c8'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const v = 170 + rnd() * 85;
      g.fillStyle = `rgba(${v * 0.85},${v},${v * 0.7},0.55)`;
      g.fillRect(rnd() * s, rnd() * s, 1.5, 3 + rnd() * 3);
    }
  },
  leaf: (g, s) => {
    g.fillStyle = '#cfe0c4'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2500; i++) {
      const v = 140 + rnd() * 115;
      g.fillStyle = `rgba(${v * 0.85},${v},${v * 0.8},0.8)`;
      g.beginPath(); g.ellipse(rnd() * s, rnd() * s, 3, 1.6, rnd() * 3, 0, Math.PI * 2); g.fill();
    }
  },
  tiles: (g, s) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
    const n = 8, w = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = 225 + rnd() * 30; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * w + 1.5, j * w + 1.5, w - 3, w - 3);
    }
  },
  asphalt: (g, s) => { g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, s, s); speckle(g, s, 9000, 0.25, 2); speckle(g, s, 2500, 0.25, 2, false); },
  paving: (g, s) => {
    g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, s, s);
    const n = 4, w = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n * 2; j++) {
      const v = 215 + rnd() * 35; g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(i * w + (j % 2) * w / 2 + 2, j * w / 2 + 2, w - 4, w / 2 - 4);
    }
  },
  metal: (g, s) => { g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, s, s); for (let i = 0; i < s; i += 4) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.05})`; g.fillRect(0, i, s, 2); } },
  sand: (g, s) => {
    g.fillStyle = '#f4ecdc'; g.fillRect(0, 0, s, s);
    // wind ripples
    g.strokeStyle = 'rgba(120,90,50,0.08)'; g.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      const y = rnd() * s; g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= s; x += 16) g.lineTo(x, y + Math.sin(x / 30 + i) * 4);
      g.stroke();
    }
    speckle(g, s, 9000, 0.12, 1.5); speckle(g, s, 3000, 0.25, 1.5, false); speckle(g, s, 120, 0.25, 4);
  },
  sandstone: (g, s) => {
    g.fillStyle = '#e8dccb'; g.fillRect(0, 0, s, s);
    const rows = 3, h = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * 60;
      while (x < s) {
        const w = 60 + rnd() * 70, v = 220 + rnd() * 35;
        g.fillStyle = `rgb(${v},${v * 0.96},${v * 0.9})`; g.fillRect(x + 2, r * h + 2, w - 4, h - 4);
        x += w;
      }
    }
    speckle(g, s, 3000, 0.12, 2); speckle(g, s, 200, 0.12, 6);
  },
  sandbag: (g, s) => {
    g.fillStyle = '#8f8070'; g.fillRect(0, 0, s, s);
    const rows = 4, h = s / rows, w = s / 2;
    for (let r = 0; r < rows; r++) for (let i = -1; i < 3; i++) {
      const x = i * w + (r % 2) * w / 2, y = r * h, v = 215 + rnd() * 35;
      const grd = g.createRadialGradient(x + w / 2, y + h * 0.4, 2, x + w / 2, y + h / 2, w / 2);
      grd.addColorStop(0, `rgb(${v},${v * 0.96},${v * 0.9})`); grd.addColorStop(1, `rgb(${v * 0.7},${v * 0.66},${v * 0.6})`);
      g.fillStyle = grd; g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w / 2 - 2, h / 2 - 1.5, 0, 0, Math.PI * 2); g.fill();
    }
    speckle(g, s, 1500, 0.12);
  },
  cloth: (g, s) => {
    g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += s / 8) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x, 0, s / 16, s); }
    speckle(g, s, 1500, 0.08);
  },
  facadeDesert: (g, s) => {
    // one storey-high bay of a desert house: rough plaster, arched window, wooden shutters
    TEX.sandstone(g, s);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, 0, s, s);
    speckle(g, s, 2000, 0.08, 3);
    const x0 = s * 0.36, x1 = s * 0.64, y0 = s * 0.3, y1 = s * 0.72, r = (x1 - x0) / 2;
    g.fillStyle = 'rgba(0,0,0,0.16)'; g.beginPath(); g.moveTo(x0 - 6, y1 + 4); g.lineTo(x0 - 6, y0); g.arc((x0 + x1) / 2, y0, r + 6, Math.PI, 0); g.lineTo(x1 + 6, y1 + 4); g.fill();
    g.fillStyle = '#2b2622'; g.beginPath(); g.moveTo(x0, y1); g.lineTo(x0, y0); g.arc((x0 + x1) / 2, y0, r, Math.PI, 0); g.lineTo(x1, y1); g.fill();
    g.fillStyle = '#7a5434'; g.fillRect(x0 - s * 0.1, y0 - s * 0.02, s * 0.09, y1 - y0 + s * 0.02); g.fillRect(x1 + s * 0.01, y0 - s * 0.02, s * 0.09, y1 - y0 + s * 0.02);
    g.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = 0; k < 6; k++) { const yy = y0 + k * (y1 - y0) / 6; g.fillRect(x0 - s * 0.1, yy, s * 0.09, 1.5); g.fillRect(x1 + s * 0.01, yy, s * 0.09, 1.5); }
    g.fillStyle = '#d9cbb3'; g.fillRect(x0 - s * 0.03, y1, x1 - x0 + s * 0.06, s * 0.035);
  },
  facade: (g, s) => {
    // one storey-high bay (3 x 3 m) with a window and sill
    TEX.plaster(g, s);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(s * 0.27, s * 0.2, s * 0.46, s * 0.58);
    g.fillStyle = '#3c4b5c'; g.fillRect(s * 0.3, s * 0.23, s * 0.4, s * 0.52);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(s * 0.32, s * 0.25, s * 0.15, s * 0.48);
    g.fillStyle = '#efe9dd'; g.fillRect(s * 0.49, s * 0.23, s * 0.02, s * 0.52); g.fillRect(s * 0.3, s * 0.47, s * 0.4, s * 0.02);
    g.fillStyle = '#f7f3ea'; g.fillRect(s * 0.25, s * 0.76, s * 0.5, s * 0.05);
  },
};
TEX.parquet = TEX.planks;
const texCache = {};
const texOf = (kind) => (texCache[kind] ||= canvasTex(256, TEX[kind]));
const KIND = new Map([
  [C.house, 'plaster'], [C.inner, 'plaster'], [C.column, 'plaster'], [C.balcony, 'plaster'], [C.gazebo, 'plaster'],
  [C.wood, 'parquet'], [C.step, 'parquet'], [C.shelf, 'parquet'], [C.door, 'parquet'], [C.crate, 'crate'],
  [C.roof, 'rooftile'], [C.perim, 'brick'], [C.fence, 'brick'],
  [C.stone, 'stone'], [C.low, 'stone'], [C.pillar, 'stone'],
  [C.hedge, 'leaf'], [C.tile, 'tiles'], [C.garage, 'metal'], [C.counter, 'parquet'],
]);
// metres covered by one texture repeat
const TEX_SCALE_BASE = { sand: 5, sandstone: 2.5, sandbag: 1.1, cloth: 1.5, facadeDesert: 3.2, plaster: 2, brick: 2, planks: 2, parquet: 2, crate: 1.5, rooftile: 2, stone: 2, leaf: 1.5, tiles: 2, metal: 2, grass: 4, facade: 3.2, asphalt: 4, paving: 2 };
const TEX_SCALE = PHOTO ? { ...TEX_SCALE_BASE, ...PHOTO.mod.PHOTO_SCALE } : TEX_SCALE_BASE;
const BUMP = { sand: 1.4, sandstone: 2, sandbag: 2.5, cloth: 0.4, facadeDesert: 0.8, brick: 2, stone: 2, rooftile: 2.5, planks: 1, crate: 1, tiles: 1, leaf: 1.5, plaster: 0.6, facade: 0.6, grass: 1, asphalt: 0.8, paving: 1.5, metal: 0.3 };
const matCache = new Map();
function surfaceMat(kind, color, extra = {}) {
  const photo = PHOTO && PHOTO.material(kind, color, extra);
  if (photo) return photo;
  const key = `${kind}|${color}|${JSON.stringify(extra)}`;
  if (!matCache.has(key)) {
    const t = texOf(kind);
    matCache.set(key, new THREE.MeshStandardMaterial({ color, map: t, bumpMap: t, bumpScale: BUMP[kind] ?? 1, roughness: 0.88, userData: { look: 'world' }, ...extra }));
  }
  return matCache.get(key);
}
// UVs in world metres so textures keep their size on every face
function worldUV(geo, w, h, d, scale) {
  const uv = geo.attributes.uv, nrm = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
    const su = nx > 0.5 ? d : w, sv = ny > 0.5 ? d : h;
    uv.setXY(i, (uv.getX(i) * su) / scale, (uv.getY(i) * sv) / scale);
  }
}

// Doors: collision boxes change when a door opens; the leaves are separate meshes
const doorOpen = MAP.doors.map(() => false);
const doorBoxes = MAP.doors.map((d) => d.leaves.map((l) => leafBox(l, false)));
const LIFTS = MAP.lifts || [], PADS = MAP.pads || [];
const liftBoxes = LIFTS.map(liftBox); // a lift is a solid whose top moves (see updateLifts)
const solids = MAP.boxes.concat(doorBoxes.flat(), liftBoxes); // the ground is made of boxes too
const worldMeshes = [];
const waterMeshes = [];
{
  for (const d of MAP.deco) {
    const w = d.maxX - d.minX, h = d.maxZ - d.minZ;
    const geo = new THREE.PlaneGeometry(w, h);
    let mat;
    if (d.water) {
      mat = new THREE.MeshStandardMaterial({ color: 0x2c8fc4, roughness: 0.05, metalness: 0.35, transparent: true, opacity: 0.72, envMapIntensity: 1 });
    } else {
      const kind = d.kind || (d.color === 0x4a7a3a ? 'grass' : null);
      if (kind) {
        const uv = geo.attributes.uv, s = TEX_SCALE[kind];
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / s, (uv.getY(i) * h) / s);
        mat = surfaceMat(kind, kind === 'grass' ? (PHOTO ? 0x4f9a2e : 0x587a3a) : d.color, { roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 });
      } else {
        mat = new THREE.MeshStandardMaterial({ color: d.color, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
      }
    }
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((d.minX + d.maxX) / 2, d.y ?? 0.005, (d.minZ + d.maxZ) / 2);
    m.receiveShadow = true;
    scene.add(m);
    if (d.water) { m.userData.y = m.position.y; waterMeshes.push(m); }
  }

  // Cars and street lamps are drawn as detailed models; their boxes stay as invisible colliders for shots
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  for (const b of MAP.boxes) {
    if (b.tree) continue; // drawn below
    const w = b.maxX - b.minX, h = b.maxY - b.minY, d = b.maxZ - b.minZ;
    const geo = new THREE.BoxGeometry(w, h, d);
    let mat;
    if (b.ground) {
      worldUV(geo, w, h, d, TEX_SCALE[MAP.groundKind]);
      mat = surfaceMat(MAP.groundKind, MAP.groundKind === 'grass' ? (PHOTO ? 0x5f9a3a : 0x5d7440) : b.color, { roughness: 1 });
    } else if (b.car) {
      const car = carModel(w, d, b.color, { rack: !!b.rack, roof: b.roof });
      car.position.set((b.minX + b.maxX) / 2, b.minY, (b.minZ + b.maxZ) / 2);
      const cab = MAP.boxes.find((q) => q.cabin && q.minX > b.minX - 1 && q.maxX < b.maxX + 1 && q.minZ > b.minZ - 1 && q.maxZ < b.maxZ + 1);
      if (cab && cab.minX + cab.maxX < b.minX + b.maxX) car.rotation.y = Math.PI; // parked facing the other way
      scene.add(car);
      mat = hidden;
    } else if (b.cabin || b.lamp || b.hidden || (b.look && b.look !== 'shelf')) {
      mat = hidden;
    } else if (b.color === C.lamp && w < 0.3) {
      const lamp = lampModel(h, 0.5);
      lamp.position.set((b.minX + b.maxX) / 2, b.minY, (b.minZ + b.maxZ) / 2);
      scene.add(lamp);
      mat = hidden;
    } else {
      const kind = b.facade ? (DESERT_LOOK ? 'facadeDesert' : 'facade') : b.kind || KIND.get(b.color) || 'plaster';
      if (kind !== 'crate') worldUV(geo, w, h, d, TEX_SCALE[kind]); // a crate shows one whole picture on each side
      if (kind === 'facade') { const uv = geo.attributes.uv, k = Math.round(w / 3.2) / (w / 3.2); for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * k); } // whole windows only
      mat = surfaceMat(kind, b.color);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    mesh.castShadow = !b.ground && mat !== hidden;
    mesh.receiveShadow = true;
    scene.add(mesh);
    worldMeshes.push(mesh);
  }
}

// ---- Trees (nature.js) ----
const trees = buildTrees(scene, MAP.boxes, { rnd, shots: worldMeshes, low: IS_TOUCH || LOW });

// ---- Desert scenery: palms, domes, market goods, lanterns, drifting dust ----
if (PHOTO) PHOTO.mod.contactShadows(scene, MAP.boxes);
const villa = MAP.id !== 'villa' ? null : buildVillaProps(scene, MAP, { surfaceMat, scaleOf: (k) => TEX_SCALE[k], rnd, shots: worldMeshes, low: IS_TOUCH || LOW });
if (villa) for (const w of waterMeshes) { const uv = w.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 2); w.material = villa.waterMat(0x2f93ad, 0.62); }
waterMeshes.forEach((w, i) => gfx.setWaterLevel(i, MAP.id === 'villa' ? -0.45 : w.userData.y)); // for the light patterns under water
const animateDust = villa ? villa.animate : MAP.props ? buildDesertProps(scene, MAP.props, { surfaceMat, rnd, shots: worldMeshes, low: IS_TOUCH || LOW }) : null;
loadModelProps(scene, MAP.models, { low: IS_TOUCH || LOW }).finally(() => stage('props')); // not awaited: furniture appears when it has loaded

// ---- Grass tufts on the lawns (instanced; fewer on phones) ----
{
  const lawns = MAP.deco.filter((d) => d.color === 0x4a7a3a);
  const area = lawns.reduce((s, d) => s + (d.maxX - d.minX) * (d.maxZ - d.minZ), 0);
  const count = !lawns.length ? 0 : IS_TOUCH ? 3000 : HIGH ? 12000 : LOW ? 5000 : 8000; // no lawns in the desert
  // a small tuft of three crossed blades; normals point up so they shade like the lawn
  const blade = (rot) => { const g = new THREE.PlaneGeometry(0.035, 0.22, 1, 2); g.translate(0, 0.11, 0); g.rotateY(rot); return g; };
  const front = [blade(0), blade(1.05), blade(2.1)];
  const back = front.map((g) => { const b = g.clone(); b.index.array.reverse(); return b; }); // the far side is lit like the near one
  const geo = mergeGeometries([...front, ...back]);
  { const p = geo.attributes.position, n = geo.attributes.normal; for (let i = 0; i < p.count; i++) { if (p.getY(i) > 0.2) p.setX(i, p.getX(i) * 0.15), p.setZ(i, p.getZ(i) * 0.15); n.setXYZ(i, 0, 1, 0); } }
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const inst = new THREE.InstancedMesh(geo, mat, count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  let n = 0;
  for (let tries = 0; n < count && tries < count * 3; tries++) {
    let r = rnd() * area, d = lawns[0];
    for (const l of lawns) { const a = (l.maxX - l.minX) * (l.maxZ - l.minZ); if (r < a) { d = l; break; } r -= a; }
    const x = d.minX + rnd() * (d.maxX - d.minX), z = d.minZ + rnd() * (d.maxZ - d.minZ);
    if (hitWorld(MAP.boxes.filter((b) => !b.ground && b.minY < 0.5 && x > b.minX - 0.4 && x < b.maxX + 0.4 && z > b.minZ - 0.4 && z < b.maxZ + 0.4), x, 0, z, 0.3)) continue;
    e.set((rnd() - 0.5) * 0.5, rnd() * 6, (rnd() - 0.5) * 0.5);
    q.setFromEuler(e);
    const s = 0.6 + rnd() * 0.7;
    m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s, s));
    inst.setMatrixAt(n, m4);
    inst.setColorAt(n, col.setHSL(0.24 + rnd() * 0.06, 0.5 + rnd() * 0.15, 0.3 + rnd() * 0.14));
    n++;
  }
  inst.count = n;
  inst.receiveShadow = true;
  scene.add(inst);
}

// ---- Door leaves: wooden panels hinged at the door frame ----
const angleOf = (v) => Math.atan2(-v[1], v[0]);
const doorPivots = MAP.doors.map((d, i) => d.leaves.map((l) => {
  const pivot = new THREE.Group();
  pivot.position.set(l.h[0] + l.dir[0] * 0.05, 0, l.h[1] + l.dir[1] * 0.05);
  pivot.rotation.y = angleOf(l.dir);
  const len = l.w - 0.08, H = DOOR.height - 0.02;
  const wood = surfaceMat('planks', C.door);
  const darker = surfaceMat('planks', 0x553319);
  const brass = new THREE.MeshStandardMaterial({ color: 0xd4a843, roughness: 0.3, metalness: 0.9 });
  const leaf = new THREE.Group();
  leaf.position.set(len / 2, H / 2, 0);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(len, H, DOOR.thick), wood);
  worldUV(slab.geometry, len, H, DOOR.thick, 1.2);
  leaf.add(slab);
  for (const y of [0.42, -0.38]) {
    for (const zs of [1, -1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(len * 0.66, H * 0.3, 0.02), darker);
      p.position.set(0, y * H * 0.85, zs * (DOOR.thick / 2 + 0.006));
      leaf.add(p);
    }
  }
  for (const zs of [1, -1]) {
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), brass);
    k.position.set(len / 2 - 0.12, -0.25, zs * 0.08);
    leaf.add(k);
  }
  leaf.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  pivot.add(leaf);
  bakeNode(leaf); // one mesh per material; these swing with the door, so shots test them directly
  for (const m of leaf.children) worldMeshes.push(m);
  scene.add(pivot);
  pivot.userData = { closed: angleOf(l.dir), open: angleOf(l.n), door: i };
  return pivot;
}));
function setDoor(i, open, sound = true) {
  if (!MAP.doors[i]) return;
  doorOpen[i] = open;
  MAP.doors[i].leaves.forEach((l, j) => Object.assign(doorBoxes[i][j], leafBox(l, open)));
  ragdollDoors(doorBoxes.flat()); // bodies do not fall through a closed door
  if (sound) {
    const c = doorCenter[i];
    play('door', { at: [c[0], 1.2, c[1]], vol: 0.8, maxDist: 35 });
  }
}
const doorCenter = MAP.doors.map((d) => {
  let x = 0, z = 0;
  for (const l of d.leaves) { x += l.h[0] + l.dir[0] * l.w / 2; z += l.h[1] + l.dir[1] * l.w / 2; }
  return [x / d.leaves.length, z / d.leaves.length];
});
function animateDoors(dt) {
  for (const [i, leaves] of doorPivots.entries()) {
    for (const p of leaves) {
      const target = doorOpen[i] ? p.userData.open : p.userData.closed;
      const diff = Math.atan2(Math.sin(target - p.rotation.y), Math.cos(target - p.rotation.y));
      p.rotation.y += diff * Math.min(1, dt * 7);
    }
  }
}
// Door the player can use: the nearest one within reach on the ground floor
function nearDoor() {
  if (!me.alive || me.pos.y > 2) return -1;
  let best = -1, bd = 2.4;
  for (const [i, c] of doorCenter.entries()) {
    const d = Math.hypot(me.pos.x - c[0], me.pos.z - c[1]);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// ---- Merge the static world into one mesh per material ----
// Thousands of separate boxes, car parts and leaves were thousands of draw calls per pass
// (main, shadow and AO). The originals stay in worldMeshes for shot raycasts.
bakeNode(scene, [scene.userData.sky, camera, ...waterMeshes, ...trees.keep, ...doorPivots.flat()], { skipTransparent: true });

// ---- Lifts and jump pads (added after the merge: they move or glow) ----
const glowMat = (color, k = 2.2) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: k, roughness: 0.4 });
const liftStart = LIFTS.map(() => 0); // server time each lift's trip began (0: at rest)
const liftObjs = LIFTS.map((l) => {
  const g = new THREE.Group(), w = l.half * 2;
  const plate = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, w), surfaceMat('metal', 0x8a9099));
  worldUV(plate.geometry, w, 0.2, w, TEX_SCALE.metal);
  plate.position.y = -0.1;
  const edge = glowMat(0xffb020, 1.6);
  for (const [x, z, sx, sz] of [[0, l.half - 0.06, w, 0.1], [0, -l.half + 0.06, w, 0.1], [l.half - 0.06, 0, 0.1, w], [-l.half + 0.06, 0, 0.1, w]]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.03, sz), edge); e.position.set(x, 0.012, z); g.add(e);
  }
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1, 14), new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.25, metalness: 0.9 }));
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.5, 14), new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.6, metalness: 0.6 }));
  sleeve.position.set(l.x, 0.25, l.z);
  g.add(plate, rod);
  g.position.set(l.x, l.y0, l.z);
  g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  scene.add(g, sleeve);
  worldMeshes.push(plate);
  return { g, rod };
});
const serverNow = () => (clockOffset === null ? 0 : performance.now() - clockOffset);
function updateLifts() {
  const t = serverNow();
  LIFTS.forEach((l, i) => {
    const top = liftTop(l, liftStart[i] && t ? t - liftStart[i] : -1), was = liftBoxes[i].maxY;
    // whoever stands on the platform goes up with it, however long the frame took
    if (top > was && me.alive && Math.abs(me.pos.x - l.x) < l.half + 0.3 && Math.abs(me.pos.z - l.z) < l.half + 0.3 && Math.abs(me.pos.y - was) < 0.3) me.pos.y = top;
    liftBoxes[i].maxY = top;
    const o = liftObjs[i];
    o.g.position.y = top;
    o.rod.scale.y = Math.max(0.01, top - 0.2); o.rod.position.y = -0.2 - (top - 0.2) / 2;
  });
}
// A pad: a steel plate with a glowing ring and chevrons that run the way it throws
const texLoader = new THREE.TextureLoader();
const picture = (file, srgb = true) => { const t = texLoader.load(`/textures/${file}`); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
const padSide = new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.5, metalness: 0.7 });
const padTop = PADS.length ? new THREE.MeshStandardMaterial({ map: picture('hf_pad_diff_1k.webp'), normalMap: picture('hf_pad_nor_gl_1k.webp', false), roughness: 0.55, metalness: 0.5 }) : padSide;
const padMats = [padSide, padSide, padTop, padSide, padSide, padSide];
const padObjs = PADS.map((d) => {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(PAD_R * 2 + 0.3, 0.1, PAD_R * 2 + 0.3), padMats);
  base.position.y = 0.05; base.rotation.y = Math.PI; base.receiveShadow = true; // the arrow painted on the plate points the way it throws
  const mat = glowMat(0x35e0ff, 2.4);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(PAD_R - 0.05, 0.05, 8, 40), mat);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.11;
  g.add(base, ring);
  const flat = Math.hypot(d.v[0], d.v[2]) > 6; // a long throw: chevrons lie on the pad and point along it
  const marks = [];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(flat ? 0.3 : 0.42 - i * 0.1, flat ? 0.3 : 0.16, 4, 1, true), mat);
    if (flat) { c.rotation.x = Math.PI / 2; c.scale.y = 1; c.scale.z = 0.2; c.position.set(0, 0.13, -0.42 + i * 0.42); } else c.position.y = 0.25 + i * 0.22;
    marks.push(c); g.add(c);
  }
  g.position.set(d.x, d.y, d.z);
  g.rotation.y = Math.atan2(d.v[0], d.v[2]);
  scene.add(g);
  return { g, marks, mat, flat, hit: 0 };
});

// ---- A ruin's dressing: more ruins outside the wall, ivy, moss, weeds, puddles, torches, dust in the air ----
const torchObjs = [];
let torchLights = [], motes = null;
{
  // ruins nobody can reach: one mesh per material
  const far = new Map();
  for (const b of MAP.scenery || []) {
    const w = b.maxX - b.minX, h = b.maxY - b.minY, d = b.maxZ - b.minZ, geo = new THREE.BoxGeometry(w, h, d);
    worldUV(geo, w, h, d, TEX_SCALE[b.kind]);
    geo.translate((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    const key = `${b.kind}|${b.color}`;
    if (!far.has(key)) far.set(key, { b, list: [] });
    far.get(key).list.push(geo);
  }
  for (const { b, list } of far.values()) { const m = new THREE.Mesh(mergeGeometries(list), surfaceMat(b.kind, b.color)); m.receiveShadow = true; scene.add(m); }

  // ivy, moss and weeds: cut-out pictures, all of one kind in one mesh
  const sheets = {};
  const TURN = { 'z+': 0, 'z-': Math.PI, 'x+': Math.PI / 2, 'x-': -Math.PI / 2 };
  for (const d of MAP.decals || []) {
    const list = (sheets[d.tex] ||= []);
    if (d.face === 'up') { const g = new THREE.PlaneGeometry(d.w, d.h); g.rotateX(-Math.PI / 2); g.rotateY(d.turn); g.translate(d.x, d.y, d.z); list.push(g); continue; }
    for (const k of d.face === 'cross' ? [0, 1] : [0]) {
      const g = new THREE.PlaneGeometry(d.w, d.h);
      if (d.face === 'cross') { g.translate(0, d.h / 2, 0); g.rotateY(d.turn + k * Math.PI / 2); } else g.rotateY(TURN[d.face]);
      g.translate(d.x, d.y, d.z); list.push(g);
    }
  }
  for (const [name, list] of Object.entries(sheets)) {
    const flat = name === 'moss';
    const m = new THREE.Mesh(mergeGeometries(list), new THREE.MeshStandardMaterial({
      map: picture(`hf_${name}.webp`), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.95, metalness: 0,
      polygonOffset: flat, polygonOffsetFactor: -3, polygonOffsetUnits: -3, userData: { look: flat ? 'world' : 'leaf' },
    }));
    m.receiveShadow = true; scene.add(m);
  }

  // puddles: a ragged patch of still water that mirrors the sky
  if (MAP.puddles?.length) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), img = g.createImageData(128, 128);
    const lobes = [0, 1, 2, 3, 4].map((i) => [0.5 + rnd() * 2.5 + i, rnd() * 6.283, 0.05 + rnd() * 0.08]);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const dx = (x - 63.5) / 64, dy = (y - 63.5) / 64, a = Math.atan2(dy, dx);
      const edge = 0.72 + lobes.reduce((s, [f, ph, amp]) => s + Math.sin(a * Math.round(f) + ph) * amp, 0);
      const v = Math.max(0, Math.min(1, (edge - Math.hypot(dx, dy)) * 9)) * 255, i = (y * 128 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0x8f9aa2, roughness: 0.03, metalness: 1, alphaMap: new THREE.CanvasTexture(c), transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const list = MAP.puddles.map((p) => { const q = new THREE.PlaneGeometry(p.r * 2.4, p.r * 2); q.rotateX(-Math.PI / 2); q.rotateY(p.turn); q.translate(p.x, p.y, p.z); return q; });
    const m = new THREE.Mesh(mergeGeometries(list), mat); m.receiveShadow = true; m.renderOrder = 1; scene.add(m);
  }

  // torches: an iron holder, a flame and its glow on the wall; the nearest few also light the place for real
  if (MAP.torches?.length) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 96;
    const g = c.getContext('2d'), grd = g.createRadialGradient(32, 66, 2, 32, 56, 40);
    grd.addColorStop(0, 'rgba(255,250,220,1)'); grd.addColorStop(0.25, 'rgba(255,190,70,0.95)'); grd.addColorStop(0.6, 'rgba(255,90,20,0.45)'); grd.addColorStop(1, 'rgba(255,60,0,0)');
    g.fillStyle = grd; g.beginPath(); g.moveTo(32, 2); g.bezierCurveTo(58, 44, 56, 92, 32, 94); g.bezierCurveTo(8, 92, 6, 44, 32, 2); g.fill();
    const flameTex = new THREE.CanvasTexture(c); flameTex.colorSpace = THREE.SRGBColorSpace;
    const c2 = document.createElement('canvas'); c2.width = c2.height = 64;
    const g2 = c2.getContext('2d'), halo = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
    halo.addColorStop(0, 'rgba(255,170,80,0.9)'); halo.addColorStop(0.4, 'rgba(255,120,40,0.3)'); halo.addColorStop(1, 'rgba(255,90,20,0)');
    g2.fillStyle = halo; g2.fillRect(0, 0, 64, 64);
    const haloTex = new THREE.CanvasTexture(c2); haloTex.colorSpace = THREE.SRGBColorSpace;
    const iron = new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.7, metalness: 0.6 });
    const OUT = { 'x+': [1, 0], 'x-': [-1, 0], 'z+': [0, 1], 'z-': [0, -1] };
    for (const t of MAP.torches) {
      const [ox, oz] = OUT[t.face], x = t.x + ox * 0.16, z = t.z + oz * 0.16;
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.025, 0.55, 6), iron); stick.position.set(x, t.y - 0.2, z); stick.rotation.set(oz * 0.35, 0, -ox * 0.35);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.05, 0.12, 8), iron); cup.position.set(x + ox * 0.08, t.y + 0.08, z + oz * 0.08);
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xffffff }));
      flame.position.set(x + ox * 0.08, t.y + 0.36, z + oz * 0.08); flame.scale.set(0.3, 0.5, 1);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ map: haloTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.5, fog: false }));
      glow.position.set(t.x + ox * 0.03, t.y + 0.3, t.z + oz * 0.03); glow.rotation.y = Math.atan2(ox, oz);
      scene.add(stick, cup, flame, glow);
      torchObjs.push({ t, flame, glow, at: new THREE.Vector3(x + ox * 0.3, t.y + 0.4, z + oz * 0.3), ph: rnd() * 10 });
    }
    if (!IS_TOUCH && !LOW) torchLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff9440, 0, 11, 1.6); scene.add(l); return l; });
  }

  if (MAP.motes && !LOW) {
    const n = IS_TOUCH ? 150 : 420, pos = new Float32Array(n * 3), base = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) base[i] = rnd();
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    motes = { n, pos, base, geo, mesh: new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xfff1d0, size: 0.028, transparent: true, opacity: 0.55, depthWrite: false, sizeAttenuation: true })) };
    motes.mesh.frustumCulled = false; scene.add(motes.mesh);
  }
}
const wrap = (v, size) => ((v % size) + size) % size;
function animateRuin(now) {
  const t = now / 1000;
  for (const o of torchObjs) {
    const f = 0.82 + 0.12 * Math.sin(t * 11 + o.ph) + 0.08 * Math.sin(t * 23.7 + o.ph * 2.1);
    o.flame.scale.set(0.3 * (0.9 + 0.2 * Math.sin(t * 17 + o.ph)), 0.5 * f, 1);
    o.glow.material.opacity = 0.42 * f;
    o.f = f;
  }
  if (torchLights.length) {
    const near = torchObjs.map((o) => [o, o.at.distanceToSquared(camera.position)]).sort((a, b) => a[1] - b[1]);
    torchLights.forEach((l, i) => { const o = near[i] && near[i][1] < 900 ? near[i][0] : null; l.intensity = o ? 9 * o.f : 0; if (o) l.position.copy(o.at); });
  }
  if (motes) {
    const { n, pos, base } = motes, c = camera.position, S = 14, H = 7;
    for (let i = 0; i < n; i++) {
      const j = i * 3, k = base[j] * 6.283;
      pos[j] = c.x + wrap(base[j] * S + Math.sin(t * 0.21 + k) * 0.5 + t * 0.12 - c.x, S) - S / 2;
      pos[j + 1] = c.y + wrap(base[j + 1] * H + Math.sin(t * 0.33 + k * 2) * 0.3 - t * 0.03 - c.y, H) - H / 2;
      pos[j + 2] = c.z + wrap(base[j + 2] * S + Math.cos(t * 0.17 + k) * 0.5 + t * 0.07 - c.z, S) - S / 2;
    }
    motes.geo.attributes.position.needsUpdate = true;
  }
}
function animatePads(now) {
  for (const o of padObjs) {
    const k = Math.max(0, 1 - (now - o.hit) / 350);
    o.mat.emissiveIntensity = 2.2 + Math.sin(now / 260) * 0.6 + k * 5;
    o.marks.forEach((c, i) => {
      const ph = ((now / 700 + i / 3) % 1);
      if (o.flat) c.position.z = -0.55 + ph * 1.1; else c.position.y = 0.2 + ph * 0.75;
      c.scale.setScalar(Math.sin(ph * Math.PI) * 0.9 + 0.1);
    });
  }
}

// Point lights are pooled: adding or removing a light recompiles every shader (a freeze)
const lightPool = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffa040, 0, 28); scene.add(l); return l; });
let lightNext = 0;
function flashLightAt(pos, color, power, dist, life) {
  const l = lightPool[lightNext++ % lightPool.length];
  l.color.setHex(color); l.distance = dist; l.position.copy(pos); l.intensity = power;
  fx.push({ obj: l, t: life, max: life, light: true, power, pooled: true });
}

// ================= Weapon viewmodels (built in models.js) =================
const M = MAT;
const boxM = box;
await stage('map');
await loadGunModels({ low: IS_TOUCH || LOW });
await stage('weapons');
const viewmodels = {};
for (const w of WEAPON_ORDER) {
  viewmodels[w] = buildViewmodel(w);
  viewmodels[w].visible = false;
  camera.add(viewmodels[w]);
}
const flash = new THREE.Mesh(
  new THREE.SphereGeometry(0.05, 8, 8),
  new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95 }),
);
flash.visible = false;
const flashLight = new THREE.PointLight(0xffb347, 0, 8);
camera.add(flashLight);

// ================= Local player =================
const me = {
  id: null,
  pos: new THREE.Vector3(),
  vel: new THREE.Vector3(),
  yaw: 0, pitch: 0,
  onGround: false,
  hp: PLAYER.maxHp, alive: false, seq: 0,
  w: 'rifle', prevW: 'pistol',
  ammo: {}, reserve: {}, nades: 0,
  reloading: false, reloadEnd: 0, switchEnd: 0,
  lastFire: 0, recoil: 0, heat: 0, heatAt: 0, heatW: null, shotN: 0, punch: [0, 0], sw: null, swings: 0, throwAnim: 0, team: null, landed: 0, sprinting: false, fired: false,
  jumpQueued: false,
  pace: 1, crouch: false, crouchToggle: false, eyeH: PLAYER.eye,
  nadeAiming: false, quickFrom: null,
  fx: {},     // boosts: name -> the moment (performance.now) it runs out
  has: null,  // on maps with guns lying around: what has been picked up (null: everything)
};
const LOADOUT = MAP.loadout || null;
const owns = (w) => !me.has || !!me.has[w];
const boosted = (k) => me.fx[k] > performance.now();
function refillAmmo() {
  for (const w of WEAPON_ORDER) {
    const d = WEAPONS[w];
    if (d.type === 'gun') { me.ammo[w] = d.mag; me.reserve[w] = d.reserve; }
  }
  me.nades = WEAPONS.grenade.count;
}
refillAmmo();

const keys = new Set(); // held keys and mouse buttons, by code ('KeyW', 'Mouse0')
const held = (action) => keys.has(binds[action]);
let mouseDown = false, aiming = false, scoreboardOpen = false, playing = false;
let semiLatch = false; // semi-auto weapons fire once per click

// ================= Collision / movement =================
function physics(dt, controls) {
  const def = WEAPONS[me.w];
  let fwd = 0, side = 0, sprint = false, jump = false, gait = 1;
  const wantCrouch = controls && (held('crouch') || me.crouchToggle);
  if (controls) {
    fwd = (held('forward') ? 1 : 0) - (held('back') ? 1 : 0) + touch.move.y + gpad.move.y;
    side = (held('right') ? 1 : 0) - (held('left') ? 1 : 0) + touch.move.x + gpad.move.x;
    sprint = (held('sprint') || touch.sprint || gpad.sprint) && !aiming && fwd > 0 && !me.crouch;
    jump = held('jump') || me.jumpQueued;
    // people are slower sideways and slower still walking backwards
    const n = Math.hypot(fwd, side);
    if (n > 0) gait = fwd < 0 ? 1 - 0.2 * (-fwd / n) - 0.06 * Math.abs(side / n) : 1 - 0.08 * Math.abs(side / n);
  }
  me.jumpQueued = false;
  if (jump && me.crouchToggle) me.crouchToggle = false; // jumping stands up
  const mag = Math.min(1, Math.hypot(fwd, side));
  // sprinting, aiming and crouching blend into the pace instead of switching it
  const pace = def.speedMul * (sprint ? 1.45 : 1) * (aiming ? 0.55 : 1) * (me.crouch ? CROUCH.speedMul : 1) * gait;
  me.pace += (pace - me.pace) * (1 - Math.exp(-9 * dt));
  const speed = PLAYER.speed * me.pace * mag * (boosted('haste') ? BOOST.speed : 1);
  me.sprinting = sprint;
  const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  let wx = -sin * fwd + cos * side, wz = -cos * fwd - sin * side;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }

  const pad = touchPad(me, PADS);
  if (pad) {
    padObjs[PADS.indexOf(pad)].hit = performance.now();
    play('pad', { vol: 0.8 });
    me.crouchToggle = false;
  }
  stepPlayer(me, { wx, wz, speed, jump, crouch: wantCrouch, jumpV: boosted('jump') ? BOOST.jump : 0 }, dt, solids);
  if (me.pos.y < -30) { me.pos.set(...MAP.spawns[0]); me.vel.set(0, 0, 0); }

}

// ================= Remote players =================
const remotes = new Map();
// modelled bodies arrive a moment after the game starts; players already here put them on then
loadClips();
// rag-doll physics is a large download and only matters once somebody dies: fetched when the game is already running
setTimeout(() => loadRagdoll(MAP.boxes, { doors: doorBoxes.flat(),  max: IS_TOUCH || LOW ? 3 : 5 }), 2500);
loadSoldiers({ low: IS_TOUCH || LOW, ids: choice.chs }).then(() => { for (const r of remotes.values()) dress(r); }).finally(() => stage('soldiers'));
// puts the modelled body on as soon as its file is here
function dress(r) { needSoldier(r.ch).then(() => { if (!r.gone) wearSkin(r, r.ch); }); }
let drawOffset = null;   // follows clockOffset without jumps, so people never skip or freeze
let clockOffset = null; // localTime - serverTime (smoothed, biased to the smallest delay)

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
// Walk cycle, crouch pose, knife strikes and death fall. Returns true when a foot lands.
function animateRemote(r, dt, vx = 0, vz = 0, air = false) {
  const S = r.skinned;
  if (S && !r.alive && clipsReady()) { // a modelled soldier dies with a recorded fall
    if (!S.death || r.deadT === 0) beginDeath(r);
    if (S.death) {
      r.deadT += dt;
      if (S.rag) return false; // the physics engine has the body now
      const D = S.death, k = Math.min(1, D.t / 0.25);
      r.rig.rotation.y = D.yaw * k * (2 - k);
      stepDeath(S, dt);
      // the recorded fall only starts the death: after the first stagger the body really falls
      if (ragdollReady()) {
        r.rig.updateWorldMatrix(true, true);
        trackRagdoll(S, dt);
        if (D.t >= D.limp && !D.stiff && !startRagdoll(S, r.rig, D.push)) D.stiff = true; // no room for one more: the clip plays out
      }
      return false;
    }
  } else if (S && S.death) finishDeath(r);
  if (S) tickReact(S, dt);
  const strike = poseRemote(r, dt, vx, vz, air);
  driveSkin(r, dt); // the modelled body follows the figure
  return strike;
}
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
      if (f.zone === 'arm') r.torso.rotation.y += Math.sign(f.x || 1) * 0.28 * k;
      if (f.zone === 'leg') r.torso.position.y -= 0.07 * k;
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
      selfBody = makeRemote(`self-${key}`, '', false, myChar().id, teamMode ? me.team ?? undefined : undefined, me.id);
      remotes.delete(`self-${key}`);
      selfBody.key = key;
      selfBody.group.remove(selfBody.tag);
    }
    const r = selfBody;
    wearSkin(r, r.ch);
    r.group.position.copy(me.pos); r.group.rotation.y = me.yaw; r.group.visible = true;
    r.alive = true; r.crouch = me.crouch; r.pitch = me.pitch; r.w = me.w;
    for (const w of WEAPON_ORDER) r.guns[w].visible = w === me.w;
    if (r.w !== 'knife') poseArms(r.arms, r.w);
    animateRemote(r, 0.016, me.vel.x, me.vel.z, !me.onGround); // stands as the player stood
    r.alive = false; r.deadT = 0;
    r.fallHint = { zone: K.zone, w: K.w, ...(pushOn(r, K.from) || {}) };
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
    ui.center.innerHTML = `${K.who}<br><span style="font-size:17px;opacity:.8">Возрождение через ${left} сек…</span><br>${K.tail || ''}`;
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
  S.death.push = h.wx !== undefined ? { dir: new THREE.Vector3(h.wx, 0, h.wz), zone: h.zone, w: h.w } : null;
  if (S.death.push) {
    // shot towards a window sill, a railing or a parapet with open air above it: the body goes over
    const p = r.group.position, low = traceWorld(solids, [p.x, p.y + 0.5, p.z], [h.wx, 0, h.wz], 1.0, 0).t, high = traceWorld(solids, [p.x, p.y + 1.5, p.z], [h.wx, 0, h.wz], 2.2, 0).t;
    S.death.push.over = low < 0.95 && high > 2.1;
  }
  r.deadT = 1e-4;
  r.tag.visible = false;
  // the weapon stays in the hand on the way down
  const g = r.guns[r.w];
  if (g && g.visible && S.B.RightHand && !S.gun) { S.gun = { g, p: g.position.clone(), q: g.quaternion.clone(), s: g.scale.clone() }; S.B.RightHand.attach(g); }
}
function finishDeath(r) {
  const S = r.skinned;
  endRagdoll(S);
  endDeath(S);
  if (S.gun) { const { g, p, q, s } = S.gun; r.aim.add(g); g.position.copy(p); g.quaternion.copy(q); g.scale.copy(s); S.gun = null; }
  r.rig.rotation.set(0, 0, 0); r.tag.visible = true; r.deadT = 0;
}
// Which way a bullet was travelling, seen from the player it hit: x to their right, z to their back
function pushOn(r, from) {
  if (!from) return null;
  const dx = r.group.position.x - from[0], dz = r.group.position.z - from[2], len = Math.hypot(dx, dz) || 1;
  const s = Math.sin(r.group.rotation.y), c = Math.cos(r.group.rotation.y);
  return { x: (dx * c - dz * s) / len, z: (dx * s + dz * c) / len, wx: dx / len, wz: dz / len };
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
  const hide = !!(r.fx & POWERUPS.invis.bit) && !(teamMode && r.team === me.team);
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
let teamScore = [0, 0];
let timeLeft = null;         // seconds left in the round; negative during the results break
let endShown = false;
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

// ================= Effects =================
const fx = [];
const sparkGeo = new THREE.SphereGeometry(0.05, 6, 6);
function tracer(from, to, color = 0xffe08a, life = 0.08) {
  bulletFx(from, to);
  if (document.hidden || fx.length > 150) return; // nothing to see; don't pile up effects
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  scene.add(line);
  fx.push({ obj: line, t: life, max: life });
  const spark = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color: 0xffcc66, transparent: true }));
  spark.position.copy(to);
  scene.add(spark);
  fx.push({ obj: spark, t: 0.15, max: 0.15, smoke: true });
}
// Explosion: bright core, fireball, rolling dark smoke, flying debris and a flash of light
// Soft puff texture for smoke and fire billboards
const puffTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = 64 + (Math.random() - 0.5) * 50, y = 64 + (Math.random() - 0.5) * 50, r = 18 + Math.random() * 28;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
function puff(at, color, f, additive = false) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color, transparent: true, depthWrite: false, rotation: Math.random() * 6.28,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
  s.position.copy(at).add(f.off || new THREE.Vector3());
  s.scale.setScalar(f.base);
  scene.add(s);
  fx.push({ obj: s, smoke: true, ...f });
  return s;
}
const debrisGeo = new THREE.BoxGeometry(0.06, 0.04, 0.05);
function explosionFx(p) {
  const at = new THREE.Vector3().fromArray(p);
  puff(at, 0xfff2c8, { t: 0.2, max: 0.2, base: 2.5, grow: 1.5, op: 1 }, true);
  for (let i = 0; i < 8; i++) {
    const off = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.5, Math.random() - 0.5).multiplyScalar(1.4);
    puff(at, i % 2 ? 0xff7a1a : 0xffae40, { t: 0.45 + Math.random() * 0.25, max: 0.7, base: 1.6 + Math.random(), grow: 1.4, op: 1, off, vel: off.clone().multiplyScalar(2.5) }, true);
  }
  for (let i = 0; i < 12; i++) {
    const off = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5).multiplyScalar(1.8);
    const v = 0.16 + Math.random() * 0.14;
    puff(at, new THREE.Color(v, v * 0.97, v * 0.93), { t: 2.4 + Math.random() * 1.2, max: 3.6, base: 1.6 + Math.random(), grow: 1.6, op: 0.85, off,
      vel: new THREE.Vector3(off.x * 0.5, 0.9 + Math.random() * 0.8, off.z * 0.5) });
  }
  for (let i = 0; i < 14; i++) {
    const vel = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.3, Math.random() - 0.5).normalize().multiplyScalar(6 + Math.random() * 8);
    const m = new THREE.Mesh(debrisGeo, new THREE.MeshStandardMaterial({ color: 0x3a342c, roughness: 1, transparent: true }));
    m.position.copy(at);
    scene.add(m);
    fx.push({ obj: m, smoke: true, t: 0.9, max: 0.9, op: 1, vel, g: 18 });
  }
  flashLightAt(at.clone().setY(at.y + 0.5), 0xffa040, 60, 28, 0.35);
  // scorch mark
  const scorch = new THREE.Mesh(new THREE.CircleGeometry(1.4, 20), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.set(at.x, 0.02, at.z);
  if (at.y < 1.2) { scene.add(scorch); fx.push({ obj: scorch, t: 12, max: 12, op: 0.6 }); }
}
function blastFx(p) {
  explosionFx(p);
  play('explosion', { at: p, vol: 1.4, maxDist: 200 });
  const d = me.pos.distanceTo(new THREE.Vector3().fromArray(p));
  shake = Math.max(shake, Math.max(0, 1 - d / 18));
  if (d < 8) flashScreen(ui.flash, 0.5 * (1 - d / 8), 0.6);
}
// Rockets from the launcher: fly almost straight with a smoke trail, explode on impact
const rocketObjs = new Map();   // server id -> rocket
const localRockets = new Map(); // my token -> rocket until the server confirms it
let rocketToken = 1;

// One template; every rocket is a clone sharing its geometry and materials
// (building a new one per shot leaked GPU buffers that were never freed)
const rocketTpl = (() => {
  const g = rocketMesh();
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const fire = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc070 }));
  fire.position.z = -0.32; fire.scale.set(1, 1, 2.5);
  g.add(fire);
  return g;
})();
function addRocket(p, v) {
  const g = rocketTpl.clone();
  g.position.fromArray(p);
  scene.add(g);
  return { obj: g, p: p.slice(), v: v.slice(), born: performance.now(), hit: 0, puff: 0 };
}
function dropRocket(k) { scene.remove(k.obj); }
const tmpLook = new THREE.Vector3();
function stepRockets(dt) {
  const g = WEAPONS.rpg.gravity, now = performance.now();
  for (const map of [rocketObjs, localRockets]) {
    for (const [id, k] of map) {
      if (k.hit) { if (now > k.hit) { dropRocket(k); map.delete(id); } continue; }
      k.p[0] += k.v[0] * dt; k.p[1] += k.v[1] * dt - 0.5 * g * dt * dt; k.p[2] += k.v[2] * dt;
      k.v[1] -= g * dt;
      k.obj.position.fromArray(k.p);
      k.obj.lookAt(tmpLook.set(k.p[0] + k.v[0], k.p[1] + k.v[1], k.p[2] + k.v[2]));
      // smoke trail
      k.puff -= dt;
      if (k.puff <= 0) {
        k.puff = 0.016;
        const at = k.obj.position.clone().addScaledVector(tmpLook.set(k.v[0], k.v[1], k.v[2]).normalize(), -0.45);
        puff(at, 0xd6d2ca, { t: 1.6, max: 1.6, base: 0.25, grow: 4, op: 0.55, vel: new THREE.Vector3(0, 0.25, 0) });
      }
      // hide inside walls right away; the server's 'rx' says where it blew up
      if (solids.some((b) => k.p[0] > b.minX && k.p[0] < b.maxX && k.p[1] > b.minY && k.p[1] < b.maxY && k.p[2] > b.minZ && k.p[2] < b.maxZ)) {
        k.obj.visible = false; k.hit = now + 400;
        continue;
      }
      if (now - k.born > 4500) { dropRocket(k); map.delete(id); }
    }
  }
}

function updateFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.t -= dt;
    const k = Math.max(0, f.t / f.max);
    if (f.light) f.obj.intensity = (f.power ?? 30) * k;
    else {
      f.obj.material.opacity = k * (f.op ?? 0.9);
      if (f.grow) f.obj.scale.setScalar((f.base ?? 1) * (1 + (1 - k) * f.grow));
      if (f.vel) { f.obj.position.addScaledVector(f.vel, dt); f.vel.y -= (f.g ?? 0) * dt; }
    }
    if (f.t <= 0 && f.pooled) { f.obj.intensity = 0; fx.splice(i, 1); continue; }
    if (f.t <= 0) {
      scene.remove(f.obj);
      if (!f.smoke) f.obj.geometry?.dispose();
      f.obj.material?.dispose?.();
      fx.splice(i, 1);
    }
  }
}
let shake = 0;

// Grenades in flight: simulated locally with the same physics as the server
// (so bounces look smooth), corrected from snapshots if they drift apart.
const nadeObjs = new Map();   // server id -> { mesh, p, v }
const localNades = new Map(); // my throw token -> same, until the server confirms it

let nadeToken = 1;
const nadeTpl = nadeMesh();
function addNade(p, v) {
  const mesh = nadeTpl.clone();
  mesh.position.fromArray(p);
  scene.add(mesh);
  return { mesh, p: p.slice(), v: v.slice(), born: performance.now(), lastBounce: 0 };
}
function dropNade(n) { scene.remove(n.mesh); }
function stepNades(dt) {
  const now = performance.now();
  const sub = 4;
  for (const n of [...nadeObjs.values(), ...localNades.values()]) {
    let impact = 0;
    for (let i = 0; i < sub; i++) impact = Math.max(impact, stepNade(n, dt / sub, solids));
    if (impact > 2.5 && now - n.lastBounce > 120) {
      n.lastBounce = now;
      play('bounce', { at: n.p, vol: Math.min(1, impact / 12), rate: 0.9 + Math.random() * 0.2, maxDist: 40 });
    }
    n.mesh.position.fromArray(n.p);
    n.mesh.rotation.x += dt * 8;
  }
  for (const [k, n] of localNades) if (now - n.born > 3000) { dropNade(n); localNades.delete(k); }
}
function syncNades(list) {
  const seen = new Set();
  for (const s of list) {
    seen.add(s.id);
    let n = nadeObjs.get(s.id);
    if (!n) { n = addNade(s.p, s.v || [0, 0, 0]); nadeObjs.set(s.id, n); continue; }
    const err = Math.hypot(n.p[0] - s.p[0], n.p[1] - s.p[1], n.p[2] - s.p[2]);
    if (err > 0.8 && s.v) { n.p = s.p.slice(); n.v = s.v.slice(); }
  }
  for (const [id, n] of nadeObjs) {
    if (!seen.has(id) && performance.now() - n.born > 500) { dropNade(n); nadeObjs.delete(id); }
  }
}

// Throw preview: the arc the grenade will follow and where it lands
const arcPts = 90;
const arcLine = new THREE.Line(
  new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(arcPts * 3), 3)),
  new THREE.LineDashedMaterial({ color: 0xffe066, dashSize: 0.25, gapSize: 0.15, transparent: true, opacity: 0.9 }),
);
arcLine.frustumCulled = false;
arcLine.visible = false;
const arcMarker = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.4, 24), new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
arcMarker.rotation.x = -Math.PI / 2;
arcMarker.visible = false;
const arcDots = new THREE.Points(arcLine.geometry, new THREE.PointsMaterial({ color: 0xfff2a8, size: 5, sizeAttenuation: false }));
arcDots.frustumCulled = false;
arcDots.visible = false;
scene.add(arcLine, arcMarker, arcDots);
function updateArc(show) {
  arcLine.visible = arcMarker.visible = arcDots.visible = show;
  if (!show) return;
  const { o, v } = nadeLaunch();
  const n = { p: o, v };
  const pos = arcLine.geometry.attributes.position;
  let i = 0, landed = false;
  pos.setXYZ(i++, n.p[0], n.p[1], n.p[2]);
  for (let step = 0; step < 66 && i < arcPts; step++) {
    let impact = 0;
    for (let s = 0; s < 4; s++) impact = Math.max(impact, stepNade(n, 1 / 120, solids));
    pos.setXYZ(i++, n.p[0], n.p[1], n.p[2]);
    if (impact > 0.5 && !landed) {
      landed = true;
      arcMarker.position.set(n.p[0], n.p[1] - 0.08, n.p[2]);
      break;
    }
  }
  if (!landed) arcMarker.position.set(n.p[0], n.p[1], n.p[2]);
  for (let j = i; j < arcPts; j++) pos.setXYZ(j, n.p[0], n.p[1], n.p[2]);
  pos.needsUpdate = true;
  arcLine.geometry.computeBoundingSphere();
  arcLine.computeLineDistances();
}

// ================= Pickups =================
// Guns and boosts: the thing itself turning over a glowing ring on the floor
function itemModel(g, pk) {
  const color = pk.type === 'gun' ? (pk.w === 'rpg' ? 0xff7a2a : 0xe8e2d0) : pk.type === 'mega' ? 0x38bdf8 : POWERUPS[pk.type].color;
  const mat = glowMat(color, 1.5);
  const m = (geo, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); g.add(o); return o; };
  if (pk.type === 'gun') {
    const gun = remoteGun(pk.w), box3 = new THREE.Box3().setFromObject(gun), c = box3.getCenter(new THREE.Vector3());
    gun.position.sub(c);
    const tilt = new THREE.Group(); tilt.add(gun); tilt.rotation.x = -0.35; tilt.scale.setScalar(1.3);
    g.add(tilt);
  } else if (pk.type === 'quad') { // a spiked crystal
    m(new THREE.OctahedronGeometry(0.34));
    m(new THREE.OctahedronGeometry(0.2), 0, 0.42); m(new THREE.OctahedronGeometry(0.2), 0, -0.42);
  } else if (pk.type === 'haste') { // a lightning bolt
    const sh = new THREE.Shape([[0.1, 0.5], [-0.24, -0.04], [-0.02, -0.04], [-0.12, -0.5], [0.24, 0.08], [0.02, 0.08]].map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false }); geo.translate(0, 0, -0.05);
    m(geo);
  } else if (pk.type === 'jump') { // a spring with an arrow on top
    const pts = []; for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI * 7; pts.push(new THREE.Vector3(Math.cos(a) * 0.2, -0.4 + i / 60 * 0.5, Math.sin(a) * 0.2)); }
    m(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.035, 6));
    m(new THREE.ConeGeometry(0.26, 0.34, 4), 0, 0.34);
  } else if (pk.type === 'invis') { // an empty ring
    m(new THREE.TorusGeometry(0.3, 0.06, 10, 32));
    const ghost = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, depthWrite: false }));
    g.add(ghost);
  } else if (pk.type === 'shield') { // a shield
    const sh = new THREE.Shape([[-0.32, 0.4], [0.32, 0.4], [0.32, -0.02], [0, -0.46], [-0.32, -0.02]].map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false }); geo.translate(0, 0, -0.05);
    m(geo);
  } else { // mega health: a big cross
    m(new THREE.BoxGeometry(0.72, 0.24, 0.24)); m(new THREE.BoxGeometry(0.24, 0.72, 0.24));
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: pk.type === 'gun' ? 0.3 : 0.6 }));
  halo.scale.setScalar(pk.type === 'gun' ? 1.6 : 2.1);
  g.add(halo);
  // the place stays marked while the thing is away
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(pk.p[0], pk.p[1] + 0.03, pk.p[2]);
  scene.add(ring);
}
const pickupMeshes = MAP.pickups.map((pk) => {
  const g = new THREE.Group();
  if (pk.type === 'ammo') {
    g.add(boxM(0.7, 0.4, 0.45, new THREE.MeshStandardMaterial({ color: 0x3d4f2a, roughness: 0.7 })));
    g.add(boxM(0.72, 0.08, 0.47, new THREE.MeshStandardMaterial({ color: 0xe0b020, emissive: 0x6a4a00 })));
  } else if (pk.type === 'med') {
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 });
    const red = new THREE.MeshStandardMaterial({ color: 0xe11d2a, emissive: 0x700000 });
    g.add(boxM(0.55, 0.4, 0.4, white), boxM(0.3, 0.1, 0.42, red), boxM(0.1, 0.3, 0.42, red));
  } else itemModel(g, pk);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const lift = pk.type === 'ammo' || pk.type === 'med' ? 0.5 : 0.95;
  g.position.set(pk.p[0], pk.p[1] + lift, pk.p[2]);
  g.userData.base = pk.p[1] + lift;
  scene.add(g);
  return g;
});
function animatePickups(now) {
  for (const [i, g] of pickupMeshes.entries()) {
    g.rotation.y = now / 900 + i;
    g.position.y = g.userData.base + Math.sin(now / 400 + i) * 0.08;
  }
}
let toastTimer = null;
function toast(text) {
  ui.toast.textContent = text;
  ui.toast.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.style.opacity = 0; }, 1600);
}

const damage = createDamage($('dmg-out'), $('dmg-in'));
let hitTimer = 0, zoneTimer = 0, spreadNow = 0, gapShown = -1;
function showHitmarker(head, zone) {
  ui.hit.classList.toggle('head', head);
  if (ZONE_NAME[zone]) { ui.zone.textContent = ZONE_NAME[zone]; ui.zone.classList.toggle('head', !!head); ui.zone.style.transition = 'none'; ui.zone.style.opacity = 0.95; zoneTimer = 0.45; }
  ui.hit.style.transition = 'none';
  ui.hit.style.opacity = 1;
  hitTimer = 0.12;
}
function killfeed(html) {
  const el = document.createElement('div');
  el.className = 'kf';
  el.innerHTML = html;
  ui.feed.prepend(el);
  setTimeout(() => el.remove(), 5000);
  while (ui.feed.children.length > 6) ui.feed.lastChild.remove();
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function nameOf(id) {
  if (id === me.id) return `<span class="me">${esc(myName)}</span>`;
  const r = remotes.get(id);
  if (teamMode && r && r.team !== undefined) return `<span style="color:${TEAM_CSS[r.team]}">${esc(r.name)}</span>`;
  return esc(r?.name ?? '???');
}
function flashScreen(el, opacity, fade) {
  el.style.transition = 'none';
  el.style.opacity = opacity;
  requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = `opacity ${fade}s`; el.style.opacity = 0; }));
}
const posOf = (id) => {
  if (id === me.id) return [me.pos.x, me.pos.y + 1, me.pos.z];
  const r = remotes.get(id);
  return r ? [r.group.position.x, r.group.position.y + 1, r.group.position.z] : null;
};

// ---- Voices and the announcer: who speaks, and what a kill or the end of a round sounds like ----
const whoOf = (id) => ({ id, skin: id === me.id ? (myChar().f ? 'f' : 'm') : remotes.get(id)?.skin || 'm' });
let firstBlood = false; // armed when a round starts in front of us
function killSound(m) {
  const own = m.killer === m.victim, vp = posOf(m.victim);
  if (m.victim === me.id) { cry(whoOf(me.id), 'death'); myDeath(); }
  else if (vp) cry(whoOf(m.victim), 'death', { at: vp });
  if (firstBlood && !own) { firstBlood = false; announce('firstblood'); }
  if (own) return;
  if (m.killer === me.id) { myKill(m.head); say(whoOf(me.id), 'kill', { chance: 0.4 }); }
  else { const kp = posOf(m.killer); if (kp) say(whoOf(m.killer), 'kill', { at: kp, chance: 0.5 }); }
}
function endSound(m) {
  const draw = m.winner === -1 || m.winner == null;
  const won = !draw && (m.mode === 'tdm' ? me.team === m.winner : m.winner === me.id);
  sting(won || draw ? 'victory' : 'defeat');
  announce(draw ? 'draw' : won ? 'victory' : 'defeat');
}

// ================= Networking =================
let movedBots = null;
try { movedBots = JSON.parse(sessionStorage.getItem('arena-bots')); sessionStorage.removeItem('arena-bots'); } catch { /* storage is off */ }
let ws = null, myName = '', lastSnap = [], lastSend = 0, rtt = 0, lastPing = 0;
// A dropped connection: the page keeps trying to get back into the same match on its own.
// The server knows the player by this key, made up anew for every visit, and keeps the side and the score for a minute.
const netKey = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
const RETRY_FOR = 180000;  // a sleeping free server needs about a minute to start
const SILENT_MS = 7000;    // the server speaks many times a second: this long without a word means the line is dead
const TRY_MS = 20000;      // one attempt
let retry = null;          // while getting back: { at, n, timer }
let lastHeard = 0, tryTimer = 0;
const roster = new Map(); // id -> what the server last said about a player (see 'snap')
let askedRoster = 0;

function serverUrl() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return new URLSearchParams(location.search).get('server') || SERVER_URL || `${proto}://${location.host}`;
}
// back: I was in this match already and the connection dropped
function connect(back = false) {
  if (!back) myName = ui.name.value.trim().slice(0, 16) || 'Player';
  localStorage.setItem('arena-name', myName);
  ui.status.textContent = '';
  if (!back) window.__load?.wait('Подключаемся к серверу', room.want === 'new' ? 'Создаём комнату' : room.want ? `Входим в комнату ${room.want}` : 'Входим в матч');
  const url = new URL(serverUrl());
  url.searchParams.set('mode', back ? (teamMode ? 'tdm' : 'ffa') : choice.mode);
  url.searchParams.set('map', MAP.id);
  if (room.want) url.searchParams.set('room', room.want);
  if (room.want === 'new' ? room.open : back && room.isOpen) url.searchParams.set('open', '1');
  if (back) url.searchParams.set('back', '1');
  roster.clear(); // a new connection is told everything again
  const sock = ws = new WebSocket(url.toString());
  clearTimeout(tryTimer);
  if (back) tryTimer = setTimeout(() => { if (ws === sock && sock.readyState !== 1) dropped(); }, TRY_MS);
  sock.onopen = () => {
    lastHeard = performance.now();
    sock.send(JSON.stringify({ t: 'join', name: myName, ch: choice.chs, look: choice.look, team: back && teamMode ? me.team ?? choice.team : choice.team, rk: netKey }));
    ui.status.textContent = '';
  };
  sock.onclose = () => { if (ws === sock) dropped(); };
  sock.onerror = () => {};
  sock.onmessage = (ev) => { if (ws !== sock) return; lastHeard = performance.now(); onMessage(JSON.parse(ev.data)); };
}
function hangUp() {
  clearTimeout(tryTimer);
  if (!ws) return;
  const sock = ws;
  ws = null;
  sock.onclose = sock.onerror = sock.onmessage = null;
  try { sock.close(); } catch { /* already gone */ }
}
// The connection is gone (or an attempt to restore it failed): try again, a little later each time
function dropped() {
  hangUp();
  if (!me.id) { // never got into the match
    window.__load?.wait(null);
    ui.status.textContent = 'Не удалось подключиться к серверу. Нажмите «Играть» ещё раз';
    if (document.pointerLockElement) document.exitPointerLock();
    showMenu();
    return;
  }
  if (!retry) retry = { at: Date.now(), n: 0, timer: 0 };
  if (Date.now() - retry.at > RETRY_FOR) {
    retry = null;
    window.__load?.wait(null);
    ui.status.textContent = 'Не получилось вернуться в игру. Проверьте интернет и нажмите «Продолжить»';
    if (document.pointerLockElement) document.exitPointerLock();
    showMenu();
    return;
  }
  const delay = Math.min(5000, 400 * 2 ** retry.n++);
  if (retry.n === 1) window.__load?.wait('Связь потеряна', 'Возвращаемся в игру');
  clearTimeout(retry.timer);
  retry.timer = setTimeout(() => connect(true), navigator.onLine === false ? 5000 : delay);
}
// The network is back (the phone found another one): no need to wait for the next attempt
addEventListener('online', () => { if (retry && !ws) { clearTimeout(retry.timer); connect(true); } });
// A page that was in the background is behind on messages: give the line a moment before judging it
document.addEventListener('visibilitychange', () => { lastHeard = performance.now(); });
// The server did not let me into a room: back to the menu, ready to try again
function leaveServer(text) {
  window.__load?.wait(null);
  if (retry) { clearTimeout(retry.timer); retry = null; }
  hangUp();
  roomFailed(text);
  if (document.pointerLockElement) document.exitPointerLock();
  showMenu();
}
// Which side I play for: hands, menu line and the goal on screen
function joinSide(team, note = '') {
  me.team = team;
  choice.team = team ?? choice.team;
  myHands();
  ui.sub.textContent = `${room.code ? `Комната ${room.code} · ` : ''}${MAP.name} · ${teamMode ? `ваша сторона: ${TEAM_NAME[team]}` : 'все против всех'}`;
  if (!teamMode) return;
  const html = `<span style="color:${TEAM_CSS[team]}">Команда «${TEAM_NAME[team]}»</span><br><span style="font-size:17px;opacity:.85">${note || MAP.teamGoals[team]}</span>`;
  ui.center.innerHTML = html;
  setTimeout(() => { if (me.alive) ui.center.textContent = ''; }, 4000);
}
const sendMsg = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      window.__load?.wait(null);
      if (retry) { // back after a dropped connection
        clearTimeout(retry.timer);
        retry = null;
        hideEndScreen();
        if (!m.back) { // the match started over without me (the server restarted): bots I played with alone come back too
          const nb = lastSnap.filter((p) => p.b).length;
          if (nb && lastSnap.length - nb === 1) movedBots = { n: nb, diff: ui.botDiff.value };
        }
        for (const id of [...remotes.keys()]) removeRemote(id); // the numbers may mean other people now
        for (const [id, k] of rocketObjs) { dropRocket(k); rocketObjs.delete(id); }
        if (me.id !== m.id) me.alive = false; // a new player: wait for the place to appear at
        killfeed('<span style="opacity:.9">Связь восстановлена</span>');
      }
      me.id = m.id;
      teamMode = m.mode === 'tdm';
      choice.mode = m.mode;
      if (m.room) {
        if (room.want === 'new') killfeed(`<span style="opacity:.9">${m.open ? 'Открытая комната создана: она видна всем в списке игр' : `Закрытая комната создана. Код для друзей: <b>${m.room}</b> (он есть в меню)`}</span>`);
        roomJoined(m.room, MAP.id, m.open);
      } else inPublic();
      joinSide(teamMode ? m.team : null);
      (m.pk || []).forEach((a, i) => { if (pickupMeshes[i]) pickupMeshes[i].visible = !!a; });
      (m.dr || []).forEach((o, i) => setDoor(i, !!o, false));
      (m.lf || []).forEach((t, i) => { if (i < liftStart.length) liftStart[i] = t; });
      for (const b of pendingBots.splice(0)) sendMsg(b);
      syncSetup();
      break;
    // Rooms: the room plays on another map (or was just moved there), so the page opens it
    case 'move':
      if (retry) { clearTimeout(retry.timer); retry = null; }
      hangUp();
      localStorage.setItem('arena-mode', m.mode);
      localStorage.setItem('arena-map', m.map);
      try { sessionStorage.setItem('arena-room-note', m.by ? `${m.by} перенёс комнату: ${MAP_LABEL[m.map] || m.map}. Нажмите «Играть»` : `Комната ${m.room} играет на карте «${MAP_LABEL[m.map] || m.map}». Нажмите «Играть»`); } catch { /* storage is off */ }
      openRoom(m.room, m.map);
      break;
    case 'noroom': case 'full': case 'busy':
      leaveServer(m.t === 'full' ? `В комнате ${m.room} нет мест (до ${m.max} человек)`
        : m.t === 'busy' ? 'Сейчас открыто слишком много комнат. Попробуйте через пару минут'
          : m.wait ? 'Слишком много попыток. Подождите минуту'
            : `Комнаты ${m.room} нет: проверьте код. Пустая комната закрывается через 10 минут`);
      break;
    case 'team': // the server moved me to the other side; I come back at its base
      if (me.alive) { me.alive = false; aiming = false; me.nadeAiming = false; }
      localStorage.setItem('arena-team', m.team);
      joinSide(m.team, 'Появитесь на своей базе через 5 сек…');
      syncSetup();
      break;
    case 'door': setDoor(m.i, !!m.o); break;
    case 'lift':
      if (LIFTS[m.i]) { liftStart[m.i] = m.ts; play('lift', { at: [LIFTS[m.i].x, LIFTS[m.i].y0 + 1, LIFTS[m.i].z], vol: 1, maxDist: 40 }); }
      break;
    case 'end': showEndScreen(m); endSound(m); break;
    case 'round':
      hideEndScreen();
      (m.pk || []).forEach((a, i) => { if (pickupMeshes[i]) pickupMeshes[i].visible = !!a; });
      liftStart.fill(0);
      for (const [id, k] of rocketObjs) { dropRocket(k); rocketObjs.delete(id); }
      killfeed('<span style="opacity:.85">Новый раунд!</span>');
      firstBlood = true; play('horn', { vol: 0.7 }); announce('start');
      break;
    case 'rf': {
      const mine = m.id === me.id && localRockets.get(m.k);
      if (mine) { localRockets.delete(m.k); rocketObjs.set(m.n, mine); break; }
      if (!rocketObjs.has(m.n) && m.p && m.v) rocketObjs.set(m.n, addRocket(m.p, m.v));
      play('rpg', { at: m.p, vol: 1, maxDist: 120 });
      break;
    }
    case 'rx': {
      const k = rocketObjs.get(m.n);
      if (k) { dropRocket(k); rocketObjs.delete(m.n); }
      blastFx(m.p);
      break;
    }
    case 'pk': if (pickupMeshes[m.i]) pickupMeshes[m.i].visible = !!m.a; break;
    case 'pickup':
      if (m.kind === 'gun') {
        const d = WEAPONS[m.w];
        play('gunpick', { vol: 0.9 }); play('reload', { vol: 0.35, rate: 1.4 });
        if (me.has) me.has[m.w] = true;
        me.ammo[m.w] = d.mag; me.reserve[m.w] = d.reserve;
        toast(`+ ${d.name}`);
        // pick it up into your hands unless you already hold something better than the starting gun
        if ((me.w === 'pistol' || me.w === 'knife') && !me.nadeAiming) switchTo(m.w);
        break;
      }
      if (m.kind === 'mega') { play('power', { vol: 0.9 }); me.hp = m.hp; toast(`Мегаздоровье: +${BOOST.megaHp}`); break; }
      if (POWERUPS[m.kind]) {
        const d = POWERUPS[m.kind];
        play('power', { vol: 1 }); if (m.kind === 'quad') announce('quad');
        me.fx[m.kind] = performance.now() + d.ms;
        toast(`${d.name}: ${d.hint}, ${d.ms / 1000} с`);
        break;
      }
      play('pickup', { vol: 0.8 });
      if (m.kind === 'ammo') {
        for (const w of WEAPON_ORDER) if (WEAPONS[w].type === 'gun') me.reserve[w] = WEAPONS[w].reserve;
        me.nades = m.g;
        toast('+ Патроны и граната');
      } else {
        me.hp = m.hp;
        toast('+50 здоровья');
      }
      break;
    case 'pong': {
      const sample = performance.now() - m.c;
      rtt = rtt ? rtt * 0.8 + sample * 0.2 : sample;
      break;
    }
    case 'fix':
      // The server did not accept where we say we are (a long network stall, usually) and puts us back
      if (m.seq === me.seq && Array.isArray(m.p)) { me.pos.fromArray(m.p); me.vel.set(0, 0, 0); me.fly = false; }
      break;
    case 'spawn':
      if (m.id === me.id) {
        hideEndScreen();
        me.pos.fromArray(m.p);
        me.vel.set(0, 0, 0);
        me.yaw = m.yaw; me.pitch = 0;
        me.hp = PLAYER.maxHp; me.alive = true; me.seq = m.seq; me.heat = 0; me.killed = null; endDeathCam(); me.punch[0] = me.punch[1] = 0;
        me.reloading = false; me.w = LOADOUT ? LOADOUT[0] : 'rifle'; me.prevW = LOADOUT ? 'knife' : 'pistol';
        me.has = LOADOUT ? Object.fromEntries(LOADOUT.map((w) => [w, true])) : null;
        me.fx = {}; me.fly = false;
        me.crouch = false; me.crouchToggle = false; me.nadeAiming = false; me.quickFrom = null;
        refillAmmo();
        damage.reset();
        ui.center.textContent = '';
        play('respawn', { vol: 0.5 }); say(whoOf(me.id), 'go', { chance: 0.3 });
      } else {
        damage.respawned(m.id);
        const r = remotes.get(m.id);
        if (r) r.buf = []; // teleport: don't interpolate across the map
      }
      break;

    case 'snap': {
      const off = performance.now() - m.ts;
      clockOffset = clockOffset === null || off < clockOffset ? off : clockOffset + (off - clockOffset) * 0.02;
      // positions come every tick, the rest about a player only when it changes (see snapshot.js)
      m.players = readSnap(roster, m);
      if (m.players.unknown && performance.now() - askedRoster > 1000) { askedRoster = performance.now(); sendMsg({ t: 'resync' }); }
      lastSnap = m.players;
      if (m.sc) teamScore = m.sc;
      if (Number.isFinite(m.tl)) { if (m.tl <= 60 && m.tl > 50 && timeLeft > 60) announce('minute'); timeLeft = m.tl; }
      const seen = new Set();
      for (const p of m.players) {
        seen.add(p.id);
        if (p.id === me.id) { me.hp = p.hp; me.nades = p.g; continue; }
        { // changed sides or character: new clothes and tag
          const old = remotes.get(p.id);
          if (old && (old.team !== p.tm || (p.ch && old.ch !== p.ch))) removeRemote(p.id);
        }
        const r = remotes.get(p.id) || makeRemote(p.id, p.n, !!p.b, p.ch, p.tm);
        if (!p.a && r.alive) r.deadT = 0; // a new death starts a new fall
        if (p.a && !r.alive) r.buf.length = 0; // appear at the spawn point, don't slide there from the body
        r.alive = p.a;
        r.w = p.w;
        r.fx = p.f || 0;
        r.crouch = !!p.c;
        if (p.a) {
          r.buf.push({ ts: m.ts, p: p.p, y: p.y, pi: p.pi });
          if (r.buf.length > 30) r.buf.shift();
        }
      }
      for (const id of remotes.keys()) if (!seen.has(id)) removeRemote(id);
      syncNades(m.nades || []);
      if (movedBots) { // bots that came along from the previous map
        let need = movedBots.n - m.players.filter((p) => p.b).length;
        for (; need > 0; need -= 5) sendMsg({ t: 'bots', action: 'add', n: Math.min(5, need), difficulty: movedBots.diff });
        movedBots = null;
      }
      break;
    }

    case 'leave': removeRemote(m.id); break;

    case 'shot': {
      const from = new THREE.Vector3().fromArray(m.o);
      from.y -= 0.25;
      const sniper = m.w === 'sniper';
      for (const e of m.e) tracer(from, new THREE.Vector3().fromArray(e), sniper ? 0xffffff : 0xffe08a, sniper ? 0.25 : 0.08);
      play(m.w, { at: m.o, vol: 0.9, maxDist: 150 });
      { const r = remotes.get(m.id); if (r) { r.kick = Math.min(1.5, r.kick + 1); r.seenAt = performance.now(); } }
      radar.shot(m.id, performance.now());
      break;
    }
    case 'swing': {
      const p = posOf(m.id), r = remotes.get(m.id);
      if (r) r.sw = { kind: swingKind(m.h, m.n), t: 0 };
      if (p) play('knife_swing', { at: p, vol: 0.7 });
      break;
    }
    case 'throw': {
      const mine = m.id === me.id && localNades.get(m.k);
      if (mine) { localNades.delete(m.k); nadeObjs.set(m.n, mine); break; }
      if (!nadeObjs.has(m.n) && m.p && m.v) nadeObjs.set(m.n, addNade(m.p, m.v));
      if (m.id !== me.id) { const p = posOf(m.id); if (p) { play('pin', { at: p, vol: 0.7 }); say(whoOf(m.id), 'nade', { at: p, chance: 0.7 }); } }
      break;
    }
    case 'boom': {
      const n = nadeObjs.get(m.n);
      if (n) { dropNade(n); nadeObjs.delete(m.n); }
      blastFx(m.p);
      break;
    }

    case 'hit':
      if (m.at && m.target !== me.id) puff(new THREE.Vector3().fromArray(m.at), 0x8a1410, { t: 0.3, max: 0.3, base: 0.05, grow: 1.1, op: 0.7, off: new THREE.Vector3(0, -0.15, 0) });
      { const hr = remotes.get(m.target), push = hr && pushOn(hr, m.from); if (push) { hr.flinch = { t: 0, zone: m.z, ...push }; if (hr.skinned && clipsReady() && startReact(hr.skinned, push.z < -0.2 ? 'react_b' : 'react_a', m.z === 'head' ? 1 : 0.75)) hr.flinch.soft = true; } }
      if (m.by === me.id && m.target !== me.id) {
        showHitmarker(m.head, m.z);
        damage.add('out', m.target, nameOf(m.target), m.d, m.head);
        play(m.w === 'knife' ? 'knife_hit' : m.head ? 'headshot' : 'hit', { vol: 0.7 });
      }
      if (m.target !== me.id && m.hp > 0) { // the one who was hit: a thud, a grunt, and a call for help when badly hurt
        const p = posOf(m.target);
        if (p) { play('flesh', { at: p, vol: 0.9, maxDist: 30 }); if (m.hp <= 35) say(whoOf(m.target), 'hurt', { at: p, chance: 0.5 }); cry(whoOf(m.target), 'pain', { at: p }); }
      }
      if (m.target === me.id) {
        me.hp = m.hp;
        if (m.by !== me.id) damage.add('in', m.by, nameOf(m.by), m.d, m.head);
        flashScreen(ui.dmg, 1, 0.5);
        play(m.w === 'knife' ? 'knife_hit' : 'hit', { vol: 0.9 });
        if (m.hp > 0) { play('flesh', { vol: 0.8 }); cry(whoOf(me.id), 'pain'); }
      }
      break;

    case 'kill': {
      const wn = WEAPONS[m.w]?.name ?? '';
      killfeed(`${nameOf(m.killer)}<span class="wpn">${esc(wn)}${m.head ? ' ✦' : ''}</span>${nameOf(m.victim)}`);
      const vr = remotes.get(m.victim);
      if (vr) { if (vr.alive || vr.deadT < 0.15) { vr.alive = false; vr.deadT = 0; } vr.fallHint = { zone: m.z, w: m.w, ...(pushOn(vr, m.from) || {}) }; }
      killSound(m);
      if (m.victim === me.id) {
        me.alive = false; me.hp = 0; aiming = false; me.nadeAiming = false; me.fx = {};
        me.killed = { zone: m.z, w: m.w, from: m.from, at: performance.now(), who: m.killer === me.id ? 'Вы подорвали себя' : `Вас убил ${nameOf(m.killer)}`, left: -1, tail: damage.death(m.killer) };
      } else if (m.killer === me.id) {
        ui.center.innerHTML = `Вы убили ${nameOf(m.victim)}${m.head ? (m.w === 'knife' ? ' — в спину!' : ' — в голову!') : ''}`
          + (m.w === 'rpg' ? ' 🚀' : '') + damage.kill(m.victim);
        const shown = ui.center.innerHTML;
        setTimeout(() => { if (me.alive && ui.center.innerHTML === shown) ui.center.textContent = ''; }, 2500);
      }
      break;
    }
    case 'chat': killfeed(`<span style="opacity:.7">${esc(m.text)}</span>`); break;
  }
}

function netTick(now) {
  if (!ws || ws.readyState !== 1) return;
  if (me.id && !document.hidden && now - lastHeard > SILENT_MS) { dropped(); return; }
  if (now - lastPing > 2000) { lastPing = now; sendMsg({ t: 'ping', c: now, rtt: Math.round(rtt) }); }
  if (!me.alive || now - lastSend < NET.sendMs) return;
  lastSend = now;
  const r = (v) => Math.round(v * 100) / 100;
  const na = WEAPON_ORDER.some((w) => WEAPONS[w].type === 'gun' && me.reserve[w] < WEAPONS[w].reserve);
  sendMsg({
    t: 'state', seq: me.seq, p: [r(me.pos.x), r(me.pos.y), r(me.pos.z)], yaw: r(me.yaw), pitch: r(me.pitch), w: me.w,
    c: me.crouch ? 1 : 0, na: na ? 1 : 0,
  });
}

// ================= Weapons =================
const raycaster = new THREE.Raycaster();
raycaster.camera = camera;
const tmpV = new THREE.Vector3(), tmpO = new THREE.Vector3();

const canAct = (now) => me.alive && playing && now >= me.switchEnd && !me.reloading;

function switchTo(w) {
  if (!WEAPONS[w] || w === me.w || !me.alive || !owns(w)) return;
  if (w === 'grenade' && me.nades <= 0) return;
  me.prevW = me.w;
  me.w = w;
  me.reloading = false; cancelReload(); play('draw', { vol: 0.5 });
  me.switchEnd = performance.now() + 350;
  if (WEAPONS[w].type !== 'gun') aiming = false;
  semiLatch = true;
}
function cycleWeapon(dir) {
  const avail = WEAPON_ORDER.filter((w) => owns(w) && (w !== 'grenade' || me.nades > 0));
  const i = avail.indexOf(me.w);
  switchTo(avail[(i + dir + avail.length) % avail.length]);
}

function startReload(now = performance.now()) {
  const def = WEAPONS[me.w];
  if (def.type !== 'gun' || me.reloading || !me.alive) return;
  if (me.ammo[me.w] >= def.mag || me.reserve[me.w] <= 0) return;
  me.reloading = true;
  me.reloadEnd = now + def.reloadMs;
  aiming = false;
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
  const scoped = aiming && camera.fov < def.adsFov + 5;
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
  const targets = [...worldMeshes];
  for (const r of remotes.values()) if (r.group.visible && !(teamMode && r.team === me.team)) targets.push(r.group);
  const muzzle = new THREE.Vector3();
  viewmodels[me.w].userData.muzzle.getWorldPosition(muzzle);

  for (const dir of shotDirs(def, aim, punchOf(def, h, st), c, shotSeed(me.id, n))) {
    const d = new THREE.Vector3(...dir);
    raycaster.set(origin, d);
    raycaster.far = def.range;
    const hit = raycaster.intersectObjects(targets, true).find((h) => h.object.isMesh);
    let end = hit ? hit.point : origin.clone().addScaledVector(d, def.range);
    if (def.pierce) { // through a door or a thin wall: the tracer carries on to where the bullet really stops
      const w = traceWorld(solids, o, dir, def.range, def.pierce);
      if (w.holes.length && (!hit || w.holes[0][0] < hit.distance + 0.3)) {
        const far = origin.clone().addScaledVector(d, w.holes[0][1] + 0.02);
        raycaster.set(far, d); raycaster.far = Math.max(0.01, w.t - w.holes[0][1]);
        const hit2 = raycaster.intersectObjects(targets, true).find((h) => h.object.isMesh);
        const out = origin.clone().addScaledVector(d, w.holes[0][1]);
        puff(out, 0xcfc4b4, { t: 0.35, max: 0.35, base: 0.06, grow: 1.2, op: 0.45, off: new THREE.Vector3(0, 0.1, 0) });
        end = hit2 ? hit2.point : origin.clone().addScaledVector(d, w.t);
      }
    }
    const from = scoped && me.w === 'sniper' ? origin.clone().addScaledVector(d, 1) : muzzle;
    tracer(from, end, me.w === 'sniper' ? 0xffffff : 0xffe08a, me.w === 'sniper' ? 0.25 : 0.06);
  }
  sendMsg({ t: 'shoot', w: me.w, o, d: aim, n, h, c, a: scoped ? 1 : 0 });

  // Effects. The view climbs with the spray and comes back by itself (see viewPunch in the frame loop).
  me.recoil = Math.min(me.recoil + 1, 6);
  viewmodels[me.w].userData.muzzle.add(flash);
  flash.visible = true;
  flash.rotation.z = Math.random() * Math.PI;
  flashLight.intensity = 3;
  setTimeout(() => { flash.visible = false; flashLight.intensity = 0; }, 40);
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
  const k = rocketToken++;
  localRockets.set(k, addRocket(o, dir.map((c) => c * def.speed)));
  sendMsg({ t: 'shoot', w: me.w, o, d: dir, k });
  me.recoil = Math.min(me.recoil + 1, 6);
  shake = Math.max(shake, 0.35);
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
  endShown = true;
  me.alive = false; aiming = false; me.nadeAiming = false;
  scoreboardOpen = false;
  ui.center.textContent = '';
  const nameCell = (r) => `${esc(r.n)}${r.b ? ' <span class="tag">BOT</span>' : ''}${r.s === 'f' ? ' ♀' : ''}`;
  if (m.mode === 'tdm') {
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
    ui.endSub.innerHTML = place ? `Ваше место: <b>${place}</b> из ${m.rows.length}` : '';
  }
  const best = m.rows[0];
  ui.endBody.innerHTML = m.rows.map((r, i) => {
    const style = m.mode === 'tdm' ? ` style="border-left:4px solid ${TEAM_CSS[r.tm ?? 0]}"` : '';
    const kd = (r.k / Math.max(1, r.d)).toFixed(2);
    return `<tr class="${r.id === me.id ? 'me' : ''}"><td class="n">${i + 1}</td><td${style}>${nameCell(r)}${r === best && r.k > 0 ? ' 🏆' : ''}</td>`
      + `<td class="n">${r.k}</td><td class="n">${r.d}</td><td class="n">${kd}</td></tr>`;
  }).join('');
  setText(ui.endTimer, `Новый раунд через ${Math.round(m.ms / 1000)} сек`);
  ui.end.style.display = 'flex';
}
function hideEndScreen() {
  endShown = false;
  ui.end.style.display = 'none';
}

function useDoor() {
  const i = nearDoor();
  if (i >= 0) sendMsg({ t: 'door', i });
}

function melee(heavy, now) {
  const def = WEAPONS.knife;
  me.lastFire = now + (heavy ? def.heavyMs - def.fireMs : 0);
  // quick slashes alternate forehand and backhand
  me.swings = !heavy && now - (me.swungAt || 0) < 1100 ? me.swings + 1 : 0;
  me.swungAt = now;
  const sw = me.sw = { kind: swingKind(heavy, me.swings), t: 0 };
  setTimeout(() => play('knife_swing', { vol: 0.7 }), heavy ? 130 : 40);
  sendMsg({ t: 'melee', heavy, n: me.swings & 1 });
  // the blade scrapes whatever solid thing is in front of it at the moment of contact
  setTimeout(() => {
    if (me.sw !== sw || !me.alive) return;
    camera.getWorldPosition(tmpO);
    raycaster.set(tmpO, aimDir());
    raycaster.far = heavy ? 1.5 : 1.2;
    const hit = raycaster.intersectObjects(worldMeshes, true)[0];
    if (!hit) return;
    shake = Math.max(shake, 0.25);
    play('knife_hit', { vol: 0.3, rate: 1.7 });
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
  if (!me.alive || !playing || me.nades <= 0 || me.nadeAiming) return false;
  if (performance.now() - me.lastFire < WEAPONS.grenade.fireMs) return false;
  me.nadeAiming = true;
  play('pin', { vol: 0.6 });
  return true;
}
function throwNade(now) {
  me.nadeAiming = false;
  if (me.nades <= 0 || !me.alive) return;
  me.lastFire = now;
  me.nades--;
  me.throwAnim = 0.4;
  const { o, v } = nadeLaunch();
  const k = nadeToken++;
  localNades.set(k, addNade(o, v));
  sendMsg({ t: 'nade', o, v, k });
  say(whoOf(me.id), 'nade', { chance: 0.6 });
  if (me.quickFrom) {
    const back = me.quickFrom;
    me.quickFrom = null;
    setTimeout(() => { if (me.w === 'grenade') { me.w = back; me.switchEnd = performance.now() + 200; } }, 300);
  } else if (me.nades <= 0 && me.w === 'grenade') {
    setTimeout(() => switchTo(me.prevW === 'grenade' || !owns(me.prevW) ? (owns('rifle') ? 'rifle' : 'pistol') : me.prevW), 300);
  }
}
function cancelNade() {
  if (!me.nadeAiming) return;
  me.nadeAiming = false;
  if (me.quickFrom) { me.w = me.quickFrom; me.quickFrom = null; }
}
// G / touch grenade button: pull out a grenade, aim while held, throw on release
let nadeKeyHeld = false;
function quickNadeDown() {
  if (nadeKeyHeld || !me.alive || !playing || me.nades <= 0) return;
  if (me.w !== 'grenade') {
    me.quickFrom = me.w;
    me.prevW = me.w;
    me.w = 'grenade';
    me.reloading = false;
    aiming = false;
  }
  if (startNadeAim()) nadeKeyHeld = true;
  else if (me.quickFrom) { me.w = me.quickFrom; me.quickFrom = null; }
}
function quickNadeUp() {
  if (!nadeKeyHeld) return;
  nadeKeyHeld = false;
  if (me.nadeAiming) throwNade(performance.now());
}

function weaponTick(now) {
  const def = WEAPONS[me.w];
  if (me.reloading && now >= me.reloadEnd) {
    me.reloading = false;
    const take = Math.min(def.mag - me.ammo[me.w], me.reserve[me.w]);
    me.ammo[me.w] += take;
    me.reserve[me.w] -= take;
  }
  const byHand = mouseDown || touch.fire || touch.fireTap || gpad.fire;
  const trigger = byHand || autoFire;
  touch.fireTap = false;
  // fired for the player, a one-shot gun shoots again as soon as it can
  if (!byHand && autoFire && !def.auto && now - me.lastFire >= def.fireMs) semiLatch = false;
  if (me.nadeAiming && !nadeKeyHeld && !trigger) throwNade(now);
  if (!trigger) semiLatch = false;
  if (!trigger || !canAct(now)) return;
  if (now - me.lastFire < def.fireMs) return;
  if (def.type === 'gun') {
    if (!def.auto && semiLatch) return;
    semiLatch = true;
    fireGun(def, now);
  } else if (def.type === 'melee') {
    melee(false, now);
  } else if (def.type === 'nade') {
    if (semiLatch) return;
    semiLatch = true;
    startNadeAim();
  }
}

// ---- Help for thumbs and sticks: slower sight on an enemy, following, automatic fire (assist.js) ----
let autoFire = false, autoUntil = 0, mouseAt = -1e9;
const helpTargets = [], eyeAt = new THREE.Vector3(), NO_HELP = { slow: 1, yaw: 0, pitch: 0, on: false, dist: 0, steady: 0 };
function aimAid(now) {
  const def = WEAPONS[me.w];
  // only for whoever is playing with thumbs or a gamepad right now, never together with a mouse
  const byTouch = now - touch.usedAt < 10000 || touch.fire, byPad = now - gpad.usedAt < 2000;
  if (!settings.aimAssist && !settings.autoFire || !(byTouch || byPad) || now - mouseAt < 2000 || !playing || !me.alive || def.type !== 'gun') { autoFire = false; return NO_HELP; }
  helpTargets.length = 0;
  for (const [id, r] of remotes) {
    if (!r.alive || !r.group.visible || (teamMode && r.team === me.team) || String(id).startsWith('self')) continue;
    const p = r.group.position;
    helpTargets.push({ id, x: p.x, y: p.y, z: p.z, h: r.crouch ? CROUCH.height : 1.78 });
  }
  camera.getWorldPosition(eyeAt);
  const scoped = aiming && camera.fov < def.adsFov + 5;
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
  if (def.type !== 'gun' || me.reloading) { aiming = false; return; }
  if (settings.toggleAim) { if (down) aiming = !aiming; } else aiming = down;
}

// ================= Input =================
const canvas = renderer.domElement;
const isLocked = () => document.pointerLockElement === canvas;

async function lockPointer() {
  try {
    await canvas.requestPointerLock({ unadjustedMovement: settings.rawInput });
  } catch {
    try { await canvas.requestPointerLock(); } catch { /* not available (e.g. embedded preview) */ }
  }
}

function showMenu() {
  playing = false;
  document.body.classList.remove('playing');
  ui.overlay.style.display = 'flex';
  keys.clear(); mouseDown = false; releaseAllTouches();
  cancelNade(); nadeKeyHeld = false;
  if (!settings.toggleAim) aiming = false;
  if (me.id) { pickedMap = MAP.id; choice.mode = teamMode ? 'tdm' : 'ffa'; choice.team = me.team ?? choice.team; syncSetup(); }
  if (me.id) { ui.play.textContent = 'ПРОДОЛЖИТЬ'; ui.name.style.display = 'none'; ui.scoreBtn.style.display = ''; }
}
function hideMenu() {
  playing = true;
  document.body.classList.add('playing');
  ui.overlay.style.display = 'none';
}

// Sound stays locked until the first tap or key press. From then on the menu has its music and
// every button clicks; the map's own track takes over when the match starts.
setSurface(MAP.steps);
bindUiSounds();
const unlockAudio = () => {
  removeEventListener('pointerdown', unlockAudio, true); removeEventListener('keydown', unlockAudio, true);
  initAudio(); // the menu theme and the intro sting wait for this (menu.js)
};
addEventListener('pointerdown', unlockAudio, true);
addEventListener('keydown', unlockAudio, true);

ui.play.onclick = () => {
  initAudio();
  playMusic(MAP.music); startAmbience(MAP.id);
  if (!ws && !retry) connect(!!me.id);
  if (IS_TOUCH) {
    enableGyro(); // iPhone asks for permission here, once
    enterMobileFullscreen();
    hideMenu();
  } else {
    lockPointer();
  }
};
ui.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') ui.play.click(); });
initRoom(() => ui.play.click(), serverUrl());
// Bots: added on the server, shared by everyone in the match
const pendingBots = [];
function botCommand(msg) {
  if (ws?.readyState === 1 && me.id) { sendMsg(msg); return; }
  pendingBots.push(msg);
  ui.status.textContent = 'Боты появятся, когда вы войдёте в игру';
}
ui.botDiff.value = localStorage.getItem('arena-bot-diff') || 'normal';
ui.botDiff.onchange = () => localStorage.setItem('arena-bot-diff', ui.botDiff.value);
ui.botAdd.onclick = () => botCommand({ t: 'bots', action: 'add', n: 1, difficulty: ui.botDiff.value });
ui.botAdd3.onclick = () => botCommand({ t: 'bots', action: 'add', n: 3, difficulty: ui.botDiff.value });
ui.botClear.onclick = () => { pendingBots.length = 0; botCommand({ t: 'bots', action: 'clear' }); };

// Score from the menu (phones have no Tab key); tap the table or ✕ to close it
ui.scoreBtn.onclick = () => { scoreboardOpen = true; };
ui.sbClose.onclick = () => { scoreboardOpen = false; };
ui.sb.addEventListener('pointerdown', (e) => { if (IS_TOUCH || !playing) { e.stopPropagation(); scoreboardOpen = false; } });

ui.settingsBtn.onclick = () => {
  if (IS_TOUCH) enableGyro(); // so the status line in the settings shows live readings
  buildSettingsForm(ui.settings); // the menu (menu.js) shows the section itself
};
buildKeybindForm($('controls'));

document.addEventListener('pointerlockchange', () => {
  if (IS_TOUCH) return;
  // the mouse was captured after the server had already turned me away from a room
  if (isLocked() && !ws && !retry) { document.exitPointerLock(); return; }
  if (isLocked()) hideMenu(); else showMenu();
});

function look(dx, dy, base) {
  const zoom = aiming ? settings.adsSens * (camera.fov / settings.fov) : 1;
  const s = base * zoom;
  me.yaw -= dx * s;
  me.pitch -= dy * s * (settings.invertY ? -1 : 1);
  me.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, me.pitch));
}
// Mouse look with protection against spurious huge deltas (a known pointer-lock
// issue that made the view suddenly jump sideways).
let avgMove = 8;
document.addEventListener('mousemove', (e) => {
  if (!isLocked() || !me.alive) return;
  const dx = e.movementX, dy = e.movementY;
  const mag = Math.hypot(dx, dy);
  if (mag > 250 && mag > avgMove * 10) return;
  avgMove = avgMove * 0.9 + Math.min(mag, 400) * 0.1;
  mouseAt = performance.now();
  look(dx, dy, 0.0022 * settings.sens);
});
// Keys and mouse buttons go through the same bindings (keybinds.js)
// Voice switches: a small panel shows the key of each and whether it is on
const MUTE_OF = { muteOwn: 'own', muteOthers: 'others', muteAll: 'all' };
const MUTE_LABEL = { muteOwn: 'мой голос', muteOthers: 'голоса других', muteAll: 'все голоса' };
function drawMutes() {
  $('voicekeys').innerHTML = Object.keys(MUTE_OF).map((a) => {
    const off = mutes[MUTE_OF[a]] || (a !== 'muteAll' && mutes.all);
    return `<div class="${off ? 'off' : ''}"><b>${esc(keyName(binds[a]))}</b>${MUTE_LABEL[a]}<i>${off ? 'выкл' : 'вкл'}</i></div>`;
  }).join('');
}
drawMutes(); onBindsChange(drawMutes);

function pressInput(code, repeat) {
  keys.add(code);
  const a = actionOf(code);
  if (!a) return false;
  if (a === 'fire') mouseDown = true;
  else if (a === 'aim') { if (!repeat) secondary(true); }
  else if (a === 'reload') startReload();
  else if (a === 'nade') { if (!repeat) quickNadeDown(); }
  else if (a === 'use') { if (!repeat) useDoor(); }
  else if (a === 'lastWeapon') switchTo(me.prevW);
  else if (a === 'score') scoreboardOpen = true;
  else if (a.startsWith('mute')) { if (!repeat) { toggleMute(MUTE_OF[a]); drawMutes(); play('ui_click', { vol: 0.6, bus: 'ui' }); } }
  else if (a.startsWith('slot')) {
    const n = Number(a.slice(4));
    const w = WEAPON_ORDER.find((k) => WEAPONS[k].slot === n);
    if (w) switchTo(w);
  }
  return true;
}
function releaseInput(code) {
  if (!keys.delete(code)) return false;
  const a = actionOf(code);
  if (a === 'fire') mouseDown = false;
  else if (a === 'aim') secondary(false);
  else if (a === 'nade') quickNadeUp();
  else if (a === 'score') scoreboardOpen = false;
  return !!a;
}
document.addEventListener('mousedown', (e) => {
  if (!isLocked()) return;
  if (pressInput(`Mouse${e.button}`, false) && e.button > 0) e.preventDefault(); // no autoscroll, no "back"
});
document.addEventListener('mouseup', (e) => { releaseInput(`Mouse${e.button}`); });
document.addEventListener('wheel', (e) => { if (isLocked()) cycleWeapon(e.deltaY > 0 ? 1 : -1); }, { passive: true });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => {
  if (!isLocked()) return;
  if (pressInput(e.code, e.repeat) || e.code === 'Tab') e.preventDefault();
});
document.addEventListener('keyup', (e) => {
  if (releaseInput(e.code) || e.code === 'Tab') e.preventDefault();
});

const actions = {
  aim: () => {
    const t = WEAPONS[me.w].type;
    if (t === 'melee') secondary(true);
    else if (t === 'gun') aiming = !aiming;
  },
  jump: () => { me.jumpQueued = true; },
  reload: () => startReload(),
  nadeDown: () => quickNadeDown(),
  nadeUp: () => quickNadeUp(),
  crouch: () => { me.crouchToggle = !me.crouchToggle; return me.crouchToggle; },
  use: () => useDoor(),
  score: () => { scoreboardOpen = !scoreboardOpen; return scoreboardOpen; },
  next: () => cycleWeapon(1),
  pause: () => showMenu(),
};
setupTouch(actions);
info.gyro = gyroStatus;
onChange(() => { if (IS_TOUCH) enableGyro(); });
// The same actions from a gamepad; the triggers are held, not tapped
const padActions = {
  jump: actions.jump, reload: actions.reload, use: actions.use,
  crouch: () => { if (playing) actions.crouch(); },
  next: () => { if (playing) cycleWeapon(1); }, prev: () => { if (playing) cycleWeapon(-1); },
  aim: (down) => { if (playing) secondary(down); },
  nade: (down) => { if (down) quickNadeDown(); else quickNadeUp(); },
  score: (down) => { scoreboardOpen = down; },
  pause: () => { if (playing) { if (isLocked()) document.exitPointerLock(); else showMenu(); } else if (IS_TOUCH) ui.play.click(); },
};


// ================= HUD =================
const slotEls = {};
for (const w of WEAPON_ORDER) {
  const el = document.createElement('div');
  el.className = 'slot';
  el.innerHTML = `<b>${WEAPONS[w].slot}</b>${WEAPONS[w].name}`;
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); switchTo(w); });
  ui.slots.append(el);
  slotEls[w] = el;
}
const crossArms = [...ui.crosshair.querySelectorAll('line')];
const applyCrosshair = () => ui.crosshair.setAttribute('stroke', settings.crosshair);
applyCrosshair();
onChange(applyCrosshair);

let fpsAcc = 0, fpsFrames = 0, fps = 0, lastNadeShown = -1;
// The HUD is written every frame, but the page is only touched when a value changes:
// rewriting text, HTML or styles forces the browser to recalculate layout each frame.
const setText = (el, v) => { v = String(v); if (el._t !== v) { el._t = v; el.textContent = v; } };
const setHTML = (el, v) => { if (el._h !== v) { el._h = v; el.innerHTML = v; } };
const setStyle = (el, k, v) => { if (el.style[k] !== v) el.style[k] = v; };
const radar = createRadar(document.getElementById('radar'), { map: MAP, me, remotes, solids, isTouch: IS_TOUCH, pickupOn: (i) => pickupMeshes[i].visible });
const bases = (MAP.teamSpawns || []).map((l, i) => ({ x: l.reduce((s, p) => s + p[0], 0) / l.length, z: l.reduce((s, p) => s + p[2], 0) / l.length, color: '#' + TEAM_COLOR[i].toString(16).padStart(6, '0') }));
function updateHUD(now, dt) {
  const radarOn = settings.showRadar && me.seq > 0 && !endShown;
  document.body.classList.toggle('radar', radarOn);
  if (radarOn) radar.update(now, { teams: teamMode, myTeam: me.team, foe: teamMode && me.team !== null ? bases[1 - me.team] : null });
  setText(ui.hp, me.hp);
  setStyle(ui.hpfill, 'width', `${Math.min(100, me.hp)}%`);
  setStyle(ui.hpfill, 'background', me.hp > 100 ? '#38bdf8' : me.hp > 60 ? '#4ade80' : me.hp > 30 ? '#facc15' : '#ef4444');
  // boosts: what is running and for how long; the screen edge glows in its colour
  let boosts = '', glow = 0;
  for (const [k, d] of Object.entries(POWERUPS)) {
    const left = me.alive ? (me.fx[k] || 0) - now : 0;
    if (left <= 0) continue;
    const css = '#' + d.color.toString(16).padStart(6, '0');
    boosts += `<div class="boost${left < 4000 ? ' end' : ''}" style="--c:${css}">${d.name}<b>${Math.ceil(left / 1000)}</b></div>`;
    if (!glow) glow = css;
  }
  setHTML(ui.boosts, boosts);
  setStyle(ui.fxglow, 'opacity', glow ? '0.55' : '0');
  if (glow && ui.fxglow._c !== glow) { ui.fxglow._c = glow; ui.fxglow.style.boxShadow = `inset 0 0 110px -10px ${glow}`; }
  const def = WEAPONS[me.w];
  setText(ui.wname, me.reloading ? `Перезарядка ${Math.max(0, (me.reloadEnd - now) / 1000).toFixed(1)}с` : def.name);
  setText(ui.ammo, def.type === 'gun' ? `${me.ammo[me.w]} / ${me.reserve[me.w]}`
    : def.type === 'nade' ? `× ${me.nades}` : '∞');
  for (const w of WEAPON_ORDER) {
    slotEls[w].classList.toggle('on', w === me.w);
    slotEls[w].classList.toggle('off', !owns(w) || (w === 'grenade' && me.nades <= 0));
  }
  if (lastNadeShown !== me.nades) {
    lastNadeShown = me.nades;
    slotEls.grenade.innerHTML = `<b>${WEAPONS.grenade.slot}</b>Граната ×${me.nades}`;
  }

  const scoped = me.w === 'sniper' && aiming && camera.fov < 30;
  setStyle(ui.scope, 'display', scoped ? 'block' : 'none');
  setStyle(ui.crosshair, 'display', scoped || (aiming && def.type === 'gun') ? 'none' : 'block');

  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.5) {
    fps = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0;
    ui.stats.style.display = settings.showStats ? 'block' : 'none';
    ui.stats.textContent = `FPS ${fps} · Пинг ${Math.round(rtt)} мс · Онлайн ${lastSnap.length}`;
    const nb = lastSnap.filter((p) => p.b).length;
    ui.botCount.textContent = nb ? `(в игре: ${nb})` : '';
  }

  // Round timer (and team score) at the top of the screen
  setStyle(ui.teamScore, 'display', me.seq > 0 && timeLeft !== null ? 'flex' : 'none');
  if (timeLeft !== null) {
    const t = timeLeft >= 0 ? fmtTime(timeLeft) : 'итоги';
    const timer = `<span class="time${timeLeft >= 0 && timeLeft <= 60 ? ' low' : ''}">${t}</span>`;
    setHTML(ui.teamScore, teamMode
      ? `<span class="t0${me.team === 0 ? ' mine' : ''}">${TEAM_NAME[0].toUpperCase()} <b>${teamScore[0]}</b></span>${timer}`
        + `<span class="t1${me.team === 1 ? ' mine' : ''}"><b>${teamScore[1]}</b> ${TEAM_NAME[1].toUpperCase()}</span>`
      : timer);
    if (endShown && timeLeft < 0) setText(ui.endTimer, `Новый раунд через ${-timeLeft} сек`);
  }
  // Door hint
  const dIdx = playing ? nearDoor() : -1;
  setStyle(ui.hint, 'display', dIdx >= 0 ? 'block' : 'none');
  if (dIdx >= 0) setText(ui.hint, `${IS_TOUCH ? '🚪' : keyName(binds.use)} — ${doorOpen[dIdx] ? 'закрыть' : 'открыть'} дверь`);
  document.body.classList.toggle('near-door', dIdx >= 0);

  // Scoreboard (Tab / 📊 / menu button): FPS and ping on top, bots marked
  setStyle(ui.sb, 'display', scoreboardOpen ? 'block' : 'none');
  document.getElementById('t-score')?.classList.toggle('on', scoreboardOpen);
  if (scoreboardOpen) {
    const people = lastSnap.filter((p) => !p.b).length;
    const pingColor = rtt < 80 ? '#4ade80' : rtt < 150 ? '#facc15' : '#ef4444';
    setHTML(ui.sbStats, `${room.code ? `<span>Комната <b>${room.code}</b></span>` : ''}<span>FPS <b>${fps}</b></span><span>Пинг <b style="color:${pingColor}">${Math.round(rtt)}</b> мс</span>`
      + `<span>Игроков <b>${people}</b></span><span>Ботов <b>${lastSnap.length - people}</b></span>`
      + (teamMode ? `<span style="color:${TEAM_CSS[0]}">${TEAM_NAME[0]} <b>${teamScore[0]}</b></span><span style="color:${TEAM_CSS[1]}">${TEAM_NAME[1]} <b>${teamScore[1]}</b></span>` : '')
      + (timeLeft !== null && timeLeft >= 0 ? `<span>Раунд <b>${fmtTime(timeLeft)}</b></span>` : ''));
    const rows = [...lastSnap].sort((a, b) => (teamMode ? (a.tm ?? 0) - (b.tm ?? 0) : 0) || b.k - a.k || a.d - b.d);
    setHTML(ui.sbBody, rows.map((p) => {
      const ping = p.b ? 'BOT' : p.id === me.id ? Math.round(rtt) : p.r;
      const style = teamMode ? ` style="border-left:4px solid ${TEAM_CSS[p.tm ?? 0]}"` : '';
      return `<tr class="${p.id === me.id ? 'me' : ''}${p.b ? ' bot' : ''}"><td${style}>${esc(p.n)}${p.s === 'f' ? ' ♀' : ''}</td>`
        + `<td class="n">${p.k}</td><td class="n">${p.d}</td><td class="n">${ping}</td></tr>`;
    }).join(''));
  }

  if (hitTimer > 0) {
    hitTimer -= dt;
    if (hitTimer <= 0) { ui.hit.style.transition = 'opacity .15s'; ui.hit.style.opacity = 0; }
  }
  if (zoneTimer > 0) {
    zoneTimer -= dt;
    if (zoneTimer <= 0) { ui.zone.style.transition = 'opacity .3s'; ui.zone.style.opacity = 0; }
  }
  { // the crosshair opens up with the spread: tight when standing still, wide on the run, in the air or deep in a spray
    const px = spreadNow / (camera.fov * Math.PI / 360) * innerHeight / 2; // the cone's radius on the screen
    const gap = Math.round(Math.max(0, Math.min(40, px - 4)));
    if (gap !== gapShown) {
      gapShown = gap;
      crossArms.forEach((l, i) => l.setAttribute('transform', `translate(${[0, 0, -gap, gap][i]} ${[-gap, gap, 0, 0][i]})`));
    }
  }
}

// ================= Main loop =================
let lastFrame = performance.now();
let headRoll = 0;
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
  const help = aimAid(now);
  if (touch.lookDX || touch.lookDY) {
    if (playing && me.alive) look(touch.lookDX, touch.lookDY, 0.0045 * settings.touchSens * help.slow);
    touch.lookDX = touch.lookDY = 0;
  }
  const [gy, gp] = gyro.on ? takeGyro() : [0, 0]; // taken every frame, so a pause does not end in a jump
  if (playing && me.alive) {
    if (gpad.look.x || gpad.look.y) look(gpad.look.x * dt, gpad.look.y * dt * 0.7, 3.4 * help.slow);
    const tilt = settings.gyro === 'always' || (settings.gyro === 'ads' && aiming);
    const k = tilt ? settings.gyroSens * (aiming ? camera.fov / settings.fov : 1) : 0;
    me.yaw += gy * k + help.yaw;
    me.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, me.pitch + gp * k + help.pitch));
  }

  updateLifts();
  if (me.alive) physics(dt, playing);
  if (me.landed) play('land', { vol: Math.min(1, me.landed / 14) });
  weaponTick(now);
  me.recoil = Math.max(0, me.recoil - dt * 8);
  { // the view follows the recoil pattern: up quickly with each shot, back down as the gun settles
    const gd = WEAPONS[me.w], on = me.alive && gd.type === 'gun';
    const want = on ? punchOf(gd, gunHeat(gd, now), { ads: aiming, crouch: me.crouch }) : [0, 0];
    for (let i = 0; i < 2; i++) me.punch[i] += (want[i] - me.punch[i]) * (1 - Math.exp(-(Math.abs(want[i]) > Math.abs(me.punch[i]) ? 34 : 13) * dt));
    spreadNow = on ? coneOf(gd, stance(gd, now, false)) : 0;
  }

  // Camera
  if (me.seq === 0) {
    const a = now / 9000, [r, h, tilt] = MAP.menuCam || [45, 22, -0.42]; // menu: slow orbit over the map
    camera.position.set(Math.sin(a) * r, h, Math.cos(a) * r * 0.9);
    me.yaw = a; me.pitch = tilt;
  } else if (me.alive) {
    me.eyeH += ((me.crouch ? CROUCH.eye : PLAYER.eye) - me.eyeH) * (1 - Math.exp(-10 * dt));
    const h = view.headBob(dt, me, aiming);
    camera.position.set(me.pos.x + Math.cos(me.yaw) * h.x, me.pos.y + me.eyeH + h.y, me.pos.z - Math.sin(me.yaw) * h.x);
    headRoll = h.roll;
    if (view.S.step && !me.crouch) play('step', { vol: me.sprinting ? 0.36 : 0.28 }); // exactly when the foot lands
  } else if (me.killed) {
    deathCam(dt, now);
  } else {
    camera.position.y = Math.max(me.pos.y + 0.4, camera.position.y - dt * 2);
  }
  const sh = shake * 0.03;
  if (!(me.killed && !me.alive)) camera.rotation.set(Math.max(-1.56, Math.min(1.56, me.pitch + me.punch[1])) + (Math.random() - 0.5) * sh, me.yaw + me.punch[0] + (Math.random() - 0.5) * sh, me.alive ? headRoll : 0);
  shake = Math.max(0, shake - dt * 2.5);

  const def = WEAPONS[me.w];
  const targetFov = aiming && me.alive && def.type === 'gun' ? def.adsFov : settings.fov;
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
  const scoped = me.w === 'sniper' && aiming && camera.fov < 30;
  vm.visible = me.alive && me.seq > 0 && !scoped;
  if (me.alive) view.gun(dt, now, me, aiming, me.sprinting && me.onGround);

  // Remote players: rendered NET.interpMs in the past between two real snapshots
  if (clockOffset !== null) drawOffset = drawOffset === null || Math.abs(clockOffset - drawOffset) > 250 ? clockOffset : drawOffset + (clockOffset - drawOffset) * (1 - Math.exp(-3 * dt));
  const rt = drawOffset === null ? 0 : now - drawOffset - NET.interpMs;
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
    r.last.set(s.p[0], s.p[1], s.p[2]);
    const air = !hitWorld(solids, s.p[0], s.p[1] - 0.25, s.p[2], 0.3);
    r.inAir = air;
    const strike = animateRemote(r, dt, near ? mx / dt : 0, near ? mz / dt : 0, air);
    showBoosts(r, now);
    // Footsteps of other players give positional cues (crouching is silent)
    if (strike && near && !r.crouch) play('step', { at: s.p, vol: 0.8, maxDist: 25 });
  }
  stepNades(dt);
  stepRockets(dt);
  animateDoors(dt);
  trees.animate(dt, now);
  updateArc(me.nadeAiming && me.alive && playing);
  animatePickups(now);
  animatePads(now);
  animateRuin(now);
  for (const w of waterMeshes) w.position.y = (MAP.id === 'villa' ? -0.45 : w.userData.y) + Math.sin(now / 900) * 0.012;
  if (animateDust) animateDust(Math.min(dt, 0.05), now, camera.position);

  updateFx(dt);
  netTick(now);
  updateHUD(now, dt);
  scene.userData.sky.material.uniforms.time.value = now / 1000;
  adaptQuality(dt);
  gfx.update(dt, now, camera);
  renderer.shadowMap.needsUpdate = (shadowTick++ & 1) === 0;
  if (composer) composer.render(); else renderer.render(scene, camera);
}
// Debug access for testing: open the page with ?debug
if (new URLSearchParams(location.search).has('debug')) window.__arena = { damage, onMessage, MAP, animateRuin, liftStart, padObjs, pickupMeshes, physics, onMessage, look: gfx, radar, solids, THREE, view, melee, startReload, remotes, me, camera, makeRemote, animateRemote, viewmodels, quickNadeDown, quickNadeUp, hideMenu, switchTo, useDoor, doorOpen, scene, renderer, setAim: (v) => { aiming = v; }, get selfBody() { return selfBody; }, ragdollReady, get composer() { return composer; }, set composer(v) { composer = v; } };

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
    if (composer) jobs.push(compileFor(composer.renderTarget1));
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
    if (!j || playing) return;
    buildPerson(new THREE.Group(), ...j);
    setTimeout(next, 30);
  };
  setTimeout(next, 800);
}

// ---- Local cache: three.js, sounds and the game files are kept on this device ----
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

syncSetup();
frame();
