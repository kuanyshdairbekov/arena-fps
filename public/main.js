import * as THREE from 'three';
import { MAP, PLAYER, WEAPONS, WEAPON_ORDER, NET, C, leafBox, DOOR } from './map.js';
import { hitWorld, stepPlayer, stepNade, CROUCH } from './physics.js';
import { SERVER_URL } from './config.js';
import { settings, onChange, buildSettingsForm } from './settings.js';
import { initAudio, play, setListener } from './audio.js';
import { touch, setupTouch, enterMobileFullscreen, IS_TOUCH, releaseAllTouches } from './touch.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildDesertProps } from './props-desert.js';
import { buildVillaProps } from './props-villa.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { bakeNode, carModel, lampModel, MAT, box, buildViewmodel, VM_POSE, remoteGun, rocketMesh, nadeMesh } from './models.js';
import { initGait, animatePerson, animateDeath, resetDeath } from './gait.js';
import { swingPose, swingTwist, swingKind, SWING_MS } from './knife.js';
import { createViewAnim } from './viewanim.js';
import { LOOKS, buildPerson, makeArms, poseArms, applyHands } from './people.js';

// ================= DOM =================
const $ = (id) => document.getElementById(id);
const ui = {
  overlay: $('overlay'), name: $('name'), play: $('play'), status: $('status'),
  settingsBtn: $('open-settings'), settings: $('settings'),
  hp: $('hp'), hpfill: $('hpfill'), ammo: $('ammo'), wname: $('wname'), slots: $('slots'),
  hit: $('hitmarker'), dmg: $('damage'), flash: $('flashbang'), feed: $('killfeed'), center: $('center-msg'),
  sb: $('scoreboard'), sbBody: $('sb-body'), sbStats: $('sb-stats'), stats: $('stats'), scope: $('scope'), crosshair: $('crosshair'),
  toast: $('toast'), botDiff: $('bot-diff'), botAdd: $('bot-add'), botAdd3: $('bot-add3'), botClear: $('bot-clear'), botCount: $('bot-count'),
  setup: $('setup'), teamRow: $('team-row'), teamScore: $('teamscore'), hint: $('hint'), sub: $('sub'),
  end: $('endscreen'), endTitle: $('end-title'), endSub: $('end-sub'), endBody: $('end-body'), endTimer: $('end-timer'),
  scoreBtn: $('open-score'), sbClose: $('sb-close'),
};
// Match choices made in the menu before joining
const choice = {
  mode: localStorage.getItem('arena-mode') === 'tdm' ? 'tdm' : 'ffa',
  team: ['0', '1'].includes(localStorage.getItem('arena-team')) ? Number(localStorage.getItem('arena-team')) : -1,
  skin: localStorage.getItem('arena-skin') === 'f' ? 'f' : 'm',
};
function bindSeg(id, key, store, parse = (v) => v) {
  const seg = $(id);
  const sync = () => {
    for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', parse(b.dataset.v) === choice[key]);
    ui.teamRow.style.display = choice.mode === 'tdm' ? '' : 'none';
  };
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    choice[key] = parse(b.dataset.v);
    localStorage.setItem(store, b.dataset.v);
    sync();
  });
  sync();
}
// Map: the page is built for one map, so picking another reloads it with that map
{
  const seg = $('map-seg');
  for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === MAP.id);
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.v === MAP.id || me.id) return;
    localStorage.setItem('arena-map', b.dataset.v);
    localStorage.setItem('arena-name', ui.name.value.trim().slice(0, 16));
    const u = new URL(location.href);
    u.searchParams.set('map', b.dataset.v);
    location.href = u.toString();
  });
  ui.sub.textContent = `Карта: ${MAP.name}`;
  if (MAP.id !== 'villa') {
    const tb = $('team-seg').querySelectorAll('button');
    tb[0].textContent = `⬆ ${MAP.teamNames[0]} (банда)`; tb[1].textContent = `⬇ ${MAP.teamNames[1]} (полиция)`;
  }
}
bindSeg('mode-seg', 'mode', 'arena-mode');
bindSeg('team-seg', 'team', 'arena-team', Number);
bindSeg('skin-seg', 'skin', 'arena-skin');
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
scene.add(DESERT_LOOK ? new THREE.HemisphereLight(0xffe9d0, 0xa87c4c, 0.95) : new THREE.HemisphereLight(0xe6eeff, 0xa89a84, 1.0));
const sun = new THREE.DirectionalLight(DESERT_LOOK ? 0xffd9a0 : 0xffe6c4, DESERT_LOOK ? 3.4 : 3.0);
if (DESERT_LOOK) sun.position.set(50, 42, 24); // late afternoon: lower sun, longer shadows
else sun.position.set(34, 52, 18);
sun.target.position.set(0, 0, -2);
sun.castShadow = true;
const SHADOW = IS_TOUCH || LOW ? 1024 : 2048;
sun.shadow.mapSize.set(SHADOW, SHADOW);
Object.assign(sun.shadow.camera, { left: -66, right: 66, top: 62, bottom: -62, near: 1, far: 180 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

// Sky: vertical gradient dome with a soft glow around the sun
{
  const sunDir = sun.position.clone().sub(sun.target.position).normalize();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(260, 64, 40),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(DESERT_LOOK ? 0x4f86c6 : 0x3f78c4) }, horizon: { value: new THREE.Color(HORIZON) },
        ground: { value: new THREE.Color(0x8d9aa3) }, sunDir: { value: sunDir }, time: { value: 0 },
      },
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform float time; varying vec3 vDir;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
        void main() {
          float h = vDir.y;
          vec3 c = h > 0.0 ? mix(horizon, top, pow(min(1.0, h * 1.6), 0.7)) : mix(horizon, ground, min(1.0, -h * 4.0));
          float s = max(0.0, dot(vDir, sunDir));
          // drifting cumulus clouds, lit from the sun side
          if (h > 0.0) {
            vec2 uv = vec2(40.0) + normalize(vDir).xz / (h + 0.15) * 1.4 + vec2(time * 0.004, time * 0.001);
            float d = fbm(uv);
            float cl = smoothstep(0.52, 0.78, d) * smoothstep(0.0, 0.22, h);
            vec3 cc = mix(vec3(0.72, 0.75, 0.8), vec3(1.0, 0.98, 0.95), smoothstep(0.5, 0.9, fbm(uv * 1.7 + 3.0)) * 0.6 + s * 0.4);
            c = mix(c, cc, cl * 0.9);
          }
          c += vec3(1.0, 0.9, 0.7) * (pow(s, 600.0) * 3.0 + pow(s, 12.0) * 0.25);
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
  .then(async (mod) => ({ ...(await mod.loadPhoto(renderer, { low: IS_TOUCH || LOW, villa: !DESERT_LOOK })), mod }))
  .catch((e) => { console.warn('photo materials', e); return null; });
if (PHOTO) {
  scene.environment = PHOTO.env;
  scene.environmentIntensity = 0.9;
  // turn the panorama so its sun sits where our sun is, and match the sun's height
  const el = Math.min(0.75, Math.max(0.35, PHOTO.sunEl)), az = Math.atan2(sun.position.z, sun.position.x), d = sun.position.length();
  sun.position.set(Math.cos(az) * Math.cos(el) * d, Math.sin(el) * d, Math.sin(az) * Math.cos(el) * d);
  scene.environmentRotation.y = az - PHOTO.sunAz;
}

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
  composer.addPass(new OutputPass());
  // light colour grading: a touch less saturation, more contrast, warm tint, vignette
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(vec3(l), c, 0.86);
        c = (c - 0.5) * 1.07 + 0.5;
        c *= vec3(1.03, 1.0, 0.96);
        c *= mix(0.74, 1.0, smoothstep(0.85, 0.3, length(vUv - 0.5)));
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
      }`,
  }));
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
    matCache.set(key, new THREE.MeshStandardMaterial({ color, map: t, bumpMap: t, bumpScale: BUMP[kind] ?? 1, roughness: 0.88, ...extra }));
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
const solids = MAP.boxes.concat(doorBoxes.flat()); // the ground is made of boxes too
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
        mat = surfaceMat(kind, kind === 'grass' ? (PHOTO ? 0x6fa04a : 0x587a3a) : d.color, { roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 });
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
      mat = surfaceMat(MAP.groundKind, MAP.groundKind === 'grass' ? (PHOTO ? 0x86a05a : 0x5d7440) : b.color, { roughness: 1 });
    } else if (b.car) {
      const car = carModel(w, d, b.color);
      car.position.set((b.minX + b.maxX) / 2, b.minY, (b.minZ + b.maxZ) / 2);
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
      worldUV(geo, w, h, d, TEX_SCALE[kind]);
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

// ---- Trees: rounded canopies (apple trees carry red apples; one pink sakura) ----
const petals = [];
{
  const bark = surfaceMat('planks', 0x6a4a30);
  // inner canopy volume (dark) + many leaf cards around it for a natural silhouette
  const leafMats = [0x2a4f22, 0x315a27, 0x26461f].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));
  const pinkMats = [0xd98aa8, 0xe29ab5, 0xcf7f9e].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
  const cardTex = (pink) => canvasTex(256, (g, s) => {
    for (let i = 0; i < 520; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * s * 0.44;
      const x = s / 2 + Math.cos(a) * d, y = s / 2 + Math.sin(a) * d, r = 4 + rnd() * 6;
      g.fillStyle = pink ? `hsl(${330 + rnd() * 25},${55 + rnd() * 30}%,${72 + rnd() * 18}%)` : `hsl(${80 + rnd() * 45},${35 + rnd() * 35}%,${16 + rnd() * 24}%)`;
      g.beginPath(); g.ellipse(x, y, r, r * 0.48, rnd() * Math.PI, 0, Math.PI * 2); g.fill();
      if (!pink && rnd() < 0.3) { g.strokeStyle = 'rgba(20,35,10,0.6)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.stroke(); }
    }
  }, false);
  const cards = { leaf: { pos: [], nrm: [], uv: [], idx: [] }, pink: { pos: [], nrm: [], uv: [], idx: [] } };
  const tU = new THREE.Vector3(), tV = new THREE.Vector3(), tN = new THREE.Vector3(), tC = new THREE.Vector3();
  function addCard(c, center, size, into) {
    tN.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
    tU.set(0, 1, 0).cross(tN); if (tU.lengthSq() < 0.01) tU.set(1, 0, 0); tU.normalize().multiplyScalar(size / 2);
    tV.copy(tN).cross(tU).normalize().multiplyScalar(size / 2);
    const base = into.pos.length / 3;
    for (const [a, b, u, v] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
      tC.copy(c).addScaledVector(tU, a).addScaledVector(tV, b);
      into.pos.push(tC.x, tC.y, tC.z);
      const n = tC.clone().sub(center); n.y += 0.4; n.normalize(); // outward normals: soft, rounded shading
      into.nrm.push(n.x, n.y, n.z);
      into.uv.push(u, v);
    }
    into.idx.push(base, base + 1, base + 2, base, base + 2, base + 3, base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const appleMat = new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.35, metalness: 0.05 });
  const appleGeo = new THREE.SphereGeometry(0.11, 10, 8);
  const apples = []; // positions, drawn as one instanced mesh
  const blobGeo = new THREE.IcosahedronGeometry(1, 1);
  for (const b of MAP.boxes) {
    if (!b.tree) continue;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    if (b.tree === 'trunk') {
      const h = b.maxY - b.minY;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.27, h + 0.6, 9), bark);
      m.position.set(cx, b.minY + (h + 0.6) / 2, cz);
      m.castShadow = m.receiveShadow = true;
      scene.add(m); worldMeshes.push(m);
      continue;
    }
    const sakura = b.tree === 'sakura';
    const mats = sakura ? pinkMats : leafMats;
    const g = new THREE.Group();
    const cy = (b.minY + b.maxY) / 2, sx = (b.maxX - b.minX) / 2, sy = (b.maxY - b.minY) / 2;
    const blobs = [];
    const n = sakura ? 9 : 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd();
      const r = i === 0 ? 0 : sx * 0.55;
      const p = new THREE.Vector3(cx + Math.cos(a) * r, cy + (i === 0 ? sy * 0.35 : (rnd() - 0.4) * sy), cz + Math.sin(a) * r);
      const s = (i === 0 ? 1.3 : 0.95 + rnd() * 0.35) * (sakura ? 1.05 : 1);
      const m = new THREE.Mesh(blobGeo, mats[i % mats.length]);
      m.position.copy(p); m.scale.set(s * 0.62, s * 0.55, s * 0.62); m.rotation.set(rnd() * 3, rnd() * 3, 0);
      m.castShadow = m.receiveShadow = true;
      g.add(m); worldMeshes.push(m);
      blobs.push({ p, s });
      const center = new THREE.Vector3(cx, cy - sy * 0.3, cz);
      for (let j = 0; j < 26; j++) {
        const c = p.clone().add(new THREE.Vector3(rnd() - 0.5, (rnd() - 0.5) * 0.85, rnd() - 0.5).multiplyScalar(s * 1.6));
        addCard(c, center, s * (0.9 + rnd() * 0.5), sakura ? cards.pink : cards.leaf);
      }
    }
    if (!sakura) {
      for (let i = 0; i < 14; i++) {
        const bl = blobs[1 + (i % (blobs.length - 1))];
        const dir = new THREE.Vector3(rnd() - 0.5, rnd() - 0.65, rnd() - 0.5).normalize();
        apples.push(bl.p.clone().addScaledVector(dir, bl.s * 0.86));
      }
      // a couple of fallen apples
      for (let i = 0; i < 3; i++) {
        const ang = rnd() * Math.PI * 2, r = 0.8 + rnd() * 1.4;
        apples.push(new THREE.Vector3(cx + Math.cos(ang) * r, 0.1, cz + Math.sin(ang) * r));
      }
    } else {
      // falling petals around the cherry tree
      const count = 160;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        pos[i * 3] = cx + (rnd() - 0.5) * 7; pos[i * 3 + 1] = rnd() * 5; pos[i * 3 + 2] = cz + (rnd() - 0.5) * 7;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffc4da, size: 0.09, transparent: true, opacity: 0.95 }));
      pts.frustumCulled = false;
      g.add(pts);
      petals.push({ pts, cx, cz, top: b.minY + 1.5 });
      // pink carpet under the tree
      const carpet = new THREE.Mesh(new THREE.CircleGeometry(3, 24), new THREE.MeshStandardMaterial({ color: 0xf4bfd3, roughness: 1, transparent: true, opacity: 0.75, polygonOffset: true, polygonOffsetFactor: -3 }));
      carpet.rotation.x = -Math.PI / 2; carpet.position.set(cx, 0.012, cz); carpet.receiveShadow = true;
      g.add(carpet);
    }
    scene.add(g);
  }
  for (const [k, d] of Object.entries(cards)) {
    if (!d.pos.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(d.nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2));
    geo.setIndex(d.idx);
    const mat = new THREE.MeshStandardMaterial({ map: cardTex(k === 'pink'), alphaTest: 0.45, roughness: 0.85 });
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
  const am = new THREE.InstancedMesh(appleGeo, appleMat, apples.length);
  const m4 = new THREE.Matrix4();
  apples.forEach((p, i) => am.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
  am.castShadow = true;
  scene.add(am);
}
function animatePetals(dt, now) {
  for (const pe of petals) {
    const a = pe.pts.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) {
      let y = a.getY(i) - dt * (0.35 + (i % 5) * 0.06);
      let x = a.getX(i) + Math.sin(now / 700 + i) * dt * 0.5;
      let z = a.getZ(i) + Math.cos(now / 900 + i * 1.7) * dt * 0.4 + dt * 0.15;
      if (y < 0.02) { y = pe.top + Math.random() * 2; x = pe.cx + (Math.random() - 0.5) * 6; z = pe.cz + (Math.random() - 0.5) * 6; }
      a.setXYZ(i, x, y, z);
    }
    a.needsUpdate = true;
  }
}

// ---- Desert scenery: palms, domes, market goods, lanterns, drifting dust ----
if (PHOTO) PHOTO.mod.contactShadows(scene, MAP.boxes);
const villa = DESERT_LOOK ? null : buildVillaProps(scene, MAP, { surfaceMat, scaleOf: (k) => TEX_SCALE[k], rnd, shots: worldMeshes, low: IS_TOUCH || LOW });
if (villa) for (const w of waterMeshes) { const uv = w.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 2); w.material = villa.waterMat(0x2f93ad, 0.62); }
const animateDust = villa ? villa.animate : MAP.props ? buildDesertProps(scene, MAP.props, { surfaceMat, rnd, shots: worldMeshes, low: IS_TOUCH || LOW }) : null;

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
    inst.setColorAt(n, col.setHSL(0.2 + rnd() * 0.06, 0.38 + rnd() * 0.15, 0.34 + rnd() * 0.16));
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
bakeNode(scene, [scene.userData.sky, camera, ...waterMeshes, ...doorPivots.flat()], { skipTransparent: true });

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
  lastFire: 0, recoil: 0, sw: null, swings: 0, throwAnim: 0, team: null, landed: 0, sprinting: false, fired: false,
  jumpQueued: false,
  crouch: false, crouchToggle: false, eyeH: PLAYER.eye,
  nadeAiming: false, quickFrom: null,
};
function refillAmmo() {
  for (const w of WEAPON_ORDER) {
    const d = WEAPONS[w];
    if (d.type === 'gun') { me.ammo[w] = d.mag; me.reserve[w] = d.reserve; }
  }
  me.nades = WEAPONS.grenade.count;
}
refillAmmo();

const keys = new Set();
let mouseDown = false, aiming = false, scoreboardOpen = false, playing = false;
let semiLatch = false; // semi-auto weapons fire once per click

// ================= Collision / movement =================
function physics(dt, controls) {
  const def = WEAPONS[me.w];
  let fwd = 0, side = 0, sprint = false, jump = false, gait = 1;
  const wantCrouch = controls && (keys.has('KeyC') || me.crouchToggle);
  if (controls) {
    fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) + touch.move.y;
    side = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + touch.move.x;
    sprint = (keys.has('ShiftLeft') || touch.sprint) && !aiming && fwd > 0 && !me.crouch;
    jump = keys.has('Space') || me.jumpQueued;
    // people are slower sideways and slower still walking backwards
    const n = Math.hypot(fwd, side);
    if (n > 0) gait = fwd < 0 ? 1 - 0.2 * (-fwd / n) - 0.06 * Math.abs(side / n) : 1 - 0.08 * Math.abs(side / n);
  }
  me.jumpQueued = false;
  if (jump && me.crouchToggle) me.crouchToggle = false; // jumping stands up
  const mag = Math.min(1, Math.hypot(fwd, side));
  const speed = PLAYER.speed * def.speedMul * (sprint ? 1.45 : 1) * (aiming ? 0.55 : 1)
    * (me.crouch ? CROUCH.speedMul : 1) * mag * gait;
  me.sprinting = sprint;
  const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  let wx = -sin * fwd + cos * side, wz = -cos * fwd - sin * side;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }

  stepPlayer(me, { wx, wz, speed, jump, crouch: wantCrouch }, dt, solids);
  if (me.pos.y < -30) { me.pos.set(...MAP.spawns[0]); me.vel.set(0, 0, 0); }

}

// ================= Remote players =================
const remotes = new Map();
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
function makeRemote(id, name, isBot, skin = 'm', team) {
  const group = new THREE.Group();
  const rig = new THREE.Group(); // falls over on death
  group.add(rig);
  const side = sideOf(id, team), col = new THREE.Color(TEAM_COLOR[side]);
  const { legs, torso, accent, look: person } = buildPerson(rig, col, skin, id, side);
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
    group, rig, torso, aim, legs, arms, tag, guns, name, isBot, team, skin, buf: [], w: null, alive: true, crouch: false,
    sw: null, crouchK: 0, deadT: 0, last: new THREE.Vector3(),
  };
  initGait(r);
  remotes.set(id, r);
  return r;
}
// Walk cycle, crouch pose, knife strikes and death fall. Returns true when a foot lands.
function animateRemote(r, dt, vx = 0, vz = 0, air = false) {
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
  return animatePerson(r, dt, vx, vz, air);
}
const handAt = new THREE.Vector3(), knifeRest = remoteGun('knife').position.clone();
function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.group); remotes.delete(id);
  r.arms.out.geometry.dispose(); // the body and guns are shared between players
  r.tag.material.map.dispose(); r.tag.material.dispose();
}
const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
let teamMode = false, teamScore = [0, 0];
let timeLeft = null;         // seconds left in the round; negative during the results break
let endShown = false;
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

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
        p: [a.p[0] + (c.p[0] - a.p[0]) * k, a.p[1] + (c.p[1] - a.p[1]) * k, a.p[2] + (c.p[2] - a.p[2]) * k],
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
const pickupMeshes = MAP.pickups.map((pk) => {
  const g = new THREE.Group();
  if (pk.type === 'ammo') {
    g.add(boxM(0.7, 0.4, 0.45, new THREE.MeshStandardMaterial({ color: 0x3d4f2a, roughness: 0.7 })));
    g.add(boxM(0.72, 0.08, 0.47, new THREE.MeshStandardMaterial({ color: 0xe0b020, emissive: 0x6a4a00 })));
  } else {
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 });
    const red = new THREE.MeshStandardMaterial({ color: 0xe11d2a, emissive: 0x700000 });
    g.add(boxM(0.55, 0.4, 0.4, white), boxM(0.3, 0.1, 0.42, red), boxM(0.1, 0.3, 0.42, red));
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.position.set(pk.p[0], pk.p[1] + 0.5, pk.p[2]);
  g.userData.base = pk.p[1] + 0.5;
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

let hitTimer = 0;
function showHitmarker(head) {
  ui.hit.classList.toggle('head', head);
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

// ================= Networking =================
let ws = null, myName = '', lastSnap = [], lastSend = 0, rtt = 0, lastPing = 0;

function connect() {
  myName = ui.name.value.trim().slice(0, 16) || 'Player';
  localStorage.setItem('arena-name', myName);
  ui.status.textContent = 'Подключение… (бесплатный сервер может просыпаться до минуты)';
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = new URL(new URLSearchParams(location.search).get('server') || SERVER_URL || `${proto}://${location.host}`);
  url.searchParams.set('mode', choice.mode);
  url.searchParams.set('map', MAP.id);
  ws = new WebSocket(url.toString());
  ws.onopen = () => {
    ws.send(JSON.stringify({ t: 'join', name: myName, skin: choice.skin, team: choice.team }));
    ui.status.textContent = '';
  };
  ws.onclose = () => {
    ui.status.textContent = 'Соединение потеряно. Обновите страницу.';
    showMenu();
    ui.play.style.display = 'none';
  };
  ws.onerror = () => { ui.status.textContent = 'Не удалось подключиться к серверу'; };
  ws.onmessage = (ev) => onMessage(JSON.parse(ev.data));
}
const sendMsg = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      me.id = m.id;
      teamMode = m.mode === 'tdm';
      me.team = teamMode ? m.team : null;
      applyHands(me.id, choice.skin, sideOf(me.id, me.team ?? undefined));
      (m.pk || []).forEach((a, i) => { if (pickupMeshes[i]) pickupMeshes[i].visible = !!a; });
      (m.dr || []).forEach((o, i) => setDoor(i, !!o, false));
      for (const b of pendingBots.splice(0)) sendMsg(b);
      ui.setup.style.display = 'none';
      ui.sub.textContent = teamMode ? `Команда на команду · вы играете за «${TEAM_NAME[me.team]}»` : 'Все против всех';
      if (teamMode) {
        ui.center.innerHTML = `<span style="color:${TEAM_CSS[me.team]}">Команда «${TEAM_NAME[me.team]}»</span>`
          + `<br><span style="font-size:17px;opacity:.85">${MAP.teamGoals[me.team]}</span>`;
        setTimeout(() => { if (me.alive) ui.center.textContent = ''; }, 4000);
      }
      break;
    case 'door': setDoor(m.i, !!m.o); break;
    case 'end': showEndScreen(m); break;
    case 'round':
      hideEndScreen();
      (m.pk || []).forEach((a, i) => { if (pickupMeshes[i]) pickupMeshes[i].visible = !!a; });
      for (const [id, k] of rocketObjs) { dropRocket(k); rocketObjs.delete(id); }
      killfeed('<span style="opacity:.85">Новый раунд!</span>');
      break;
    case 'rf': {
      const mine = m.id === me.id && localRockets.get(m.k);
      if (mine) { localRockets.delete(m.k); rocketObjs.set(m.n, mine); break; }
      if (!rocketObjs.has(m.n) && m.p && m.v) rocketObjs.set(m.n, addRocket(m.p, m.v));
      play('shotgun', { at: m.p, vol: 1, rate: 0.6, maxDist: 120 });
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
    case 'spawn':
      if (m.id === me.id) {
        hideEndScreen();
        me.pos.fromArray(m.p);
        me.vel.set(0, 0, 0);
        me.yaw = m.yaw; me.pitch = 0;
        me.hp = PLAYER.maxHp; me.alive = true; me.seq = m.seq;
        me.reloading = false; me.w = 'rifle'; me.prevW = 'pistol';
        me.crouch = false; me.crouchToggle = false; me.nadeAiming = false; me.quickFrom = null;
        refillAmmo();
        ui.center.textContent = '';
      } else {
        const r = remotes.get(m.id);
        if (r) r.buf = []; // teleport: don't interpolate across the map
      }
      break;

    case 'snap': {
      const off = performance.now() - m.ts;
      clockOffset = clockOffset === null || off < clockOffset ? off : clockOffset + (off - clockOffset) * 0.02;
      lastSnap = m.players;
      if (m.sc) teamScore = m.sc;
      if (Number.isFinite(m.tl)) timeLeft = m.tl;
      const seen = new Set();
      for (const p of m.players) {
        seen.add(p.id);
        if (p.id === me.id) { me.hp = p.hp; me.nades = p.g; continue; }
        const r = remotes.get(p.id) || makeRemote(p.id, p.n, !!p.b, p.s || 'm', p.tm);
        if (!p.a && r.alive) r.deadT = 0; // a new death starts a new fall
        if (p.a && !r.alive) r.buf.length = 0; // appear at the spawn point, don't slide there from the body
        r.alive = p.a;
        r.w = p.w;
        r.crouch = !!p.c;
        if (p.a) {
          r.buf.push({ ts: m.ts, p: p.p, y: p.y, pi: p.pi });
          if (r.buf.length > 30) r.buf.shift();
        }
      }
      for (const id of remotes.keys()) if (!seen.has(id)) removeRemote(id);
      syncNades(m.nades || []);
      break;
    }

    case 'leave': removeRemote(m.id); break;

    case 'shot': {
      const from = new THREE.Vector3().fromArray(m.o);
      from.y -= 0.25;
      const sniper = m.w === 'sniper';
      for (const e of m.e) tracer(from, new THREE.Vector3().fromArray(e), sniper ? 0xffffff : 0xffe08a, sniper ? 0.25 : 0.08);
      play(m.w, { at: m.o, vol: 0.9, maxDist: 150 });
      { const r = remotes.get(m.id); if (r) r.kick = Math.min(1.5, r.kick + 1); }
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
      if (m.id !== me.id) { const p = posOf(m.id); if (p) play('pin', { at: p, vol: 0.7 }); }
      break;
    }
    case 'boom': {
      const n = nadeObjs.get(m.n);
      if (n) { dropNade(n); nadeObjs.delete(m.n); }
      blastFx(m.p);
      break;
    }

    case 'hit':
      if (m.by === me.id && m.target !== me.id) {
        showHitmarker(m.head);
        play(m.w === 'knife' ? 'knife_hit' : m.head ? 'headshot' : 'hit', { vol: 0.7 });
      }
      if (m.target === me.id) {
        me.hp = m.hp;
        flashScreen(ui.dmg, 1, 0.5);
        play(m.w === 'knife' ? 'knife_hit' : 'hit', { vol: 0.9 });
      }
      break;

    case 'kill': {
      const wn = WEAPONS[m.w]?.name ?? '';
      killfeed(`${nameOf(m.killer)}<span class="wpn">${esc(wn)}${m.head ? ' ✦' : ''}</span>${nameOf(m.victim)}`);
      const vr = remotes.get(m.victim);
      if (vr && vr.alive) { vr.alive = false; vr.deadT = 0; }
      if (m.victim === me.id) {
        me.alive = false; me.hp = 0; aiming = false; me.nadeAiming = false;
        const who = m.killer === me.id ? 'Вы подорвали себя' : `Вас убил ${nameOf(m.killer)}`;
        ui.center.innerHTML = `${who}<br><span style="font-size:17px;opacity:.8">Возрождение через 3 сек…</span>`;
      } else if (m.killer === me.id) {
        ui.center.innerHTML = `Вы убили ${nameOf(m.victim)}${m.head ? (m.w === 'knife' ? ' — в спину!' : ' — в голову!') : ''}`
          + (m.w === 'rpg' ? ' 🚀' : '');
        setTimeout(() => { if (me.alive) ui.center.textContent = ''; }, 1500);
      }
      break;
    }
    case 'chat': killfeed(`<span style="opacity:.7">${esc(m.text)}</span>`); break;
  }
}

function netTick(now) {
  if (!ws || ws.readyState !== 1) return;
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
  if (!WEAPONS[w] || w === me.w || !me.alive) return;
  if (w === 'grenade' && me.nades <= 0) return;
  me.prevW = me.w;
  me.w = w;
  me.reloading = false;
  me.switchEnd = performance.now() + 350;
  if (WEAPONS[w].type !== 'gun') aiming = false;
  semiLatch = true;
}
function cycleWeapon(dir) {
  const avail = WEAPON_ORDER.filter((w) => w !== 'grenade' || me.nades > 0);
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
  play('reload', { vol: 0.6 });
}

function aimDir() {
  camera.getWorldDirection(tmpV);
  return tmpV.clone();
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
  const base = aimDir();
  const moving = Math.hypot(me.vel.x, me.vel.z) > 1;
  const scoped = aiming && camera.fov < def.adsFov + 5;
  let spread = (scoped ? def.adsSpread : def.spread) + (moving ? def.moveSpread : 0) + (me.onGround ? 0 : 0.03);
  if (def.auto) spread += me.recoil * 0.004;
  if (me.crouch && me.onGround) spread *= 0.6;

  if (def.proj) { fireRocket(def, origin, base, spread); return; }

  const targets = [...worldMeshes];
  for (const r of remotes.values()) if (r.group.visible && !(teamMode && r.team === me.team)) targets.push(r.group);
  const muzzle = new THREE.Vector3();
  viewmodels[me.w].userData.muzzle.getWorldPosition(muzzle);

  const dirs = [];
  for (let i = 0; i < (def.pellets || 1); i++) {
    const d = base.clone();
    d.x += (Math.random() - 0.5) * spread * 2;
    d.y += (Math.random() - 0.5) * spread * 2;
    d.z += (Math.random() - 0.5) * spread * 2;
    d.normalize();
    dirs.push(d.toArray().map((v) => Math.round(v * 10000) / 10000));
    raycaster.set(origin, d);
    raycaster.far = def.range;
    const hit = raycaster.intersectObjects(targets, true).find((h) => h.object.isMesh);
    const end = hit ? hit.point : origin.clone().addScaledVector(d, def.range);
    const from = scoped && me.w === 'sniper' ? origin.clone().addScaledVector(d, 1) : muzzle;
    tracer(from, end, me.w === 'sniper' ? 0xffffff : 0xffe08a, me.w === 'sniper' ? 0.25 : 0.06);
  }
  sendMsg({ t: 'shoot', w: me.w, o: origin.toArray(), d: dirs });

  // Recoil and effects
  me.pitch = Math.min(Math.PI / 2 - 0.01, me.pitch + def.recoil * (aiming ? 0.6 : 1));
  me.yaw += (Math.random() - 0.5) * def.recoil * 0.5;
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
  sendMsg({ t: 'shoot', w: me.w, o, d: [dir], k });
  me.pitch = Math.min(Math.PI / 2 - 0.01, me.pitch + def.recoil);
  me.recoil = Math.min(me.recoil + 1, 6);
  shake = Math.max(shake, 0.35);
  // back-blast smoke behind the shooter
  const back = origin.clone().addScaledVector(d, -1.2);
  for (let i = 0; i < 6; i++) {
    const off = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.4, Math.random() - 0.5).multiplyScalar(0.8);
    puff(back, 0xcfc9bf, { t: 1.4, max: 1.4, base: 0.8, grow: 2, op: 0.5, off });
  }
  play('shotgun', { vol: 0.9, rate: 0.6 });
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
  if (me.quickFrom) {
    const back = me.quickFrom;
    me.quickFrom = null;
    setTimeout(() => { if (me.w === 'grenade') { me.w = back; me.switchEnd = performance.now() + 200; } }, 300);
  } else if (me.nades <= 0 && me.w === 'grenade') {
    setTimeout(() => switchTo(me.prevW === 'grenade' ? 'rifle' : me.prevW), 300);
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
  const trigger = mouseDown || touch.fire || touch.fireTap;
  touch.fireTap = false;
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
  if (me.id) { ui.play.textContent = 'ПРОДОЛЖИТЬ'; ui.name.style.display = 'none'; ui.scoreBtn.style.display = ''; }
}
function hideMenu() {
  playing = true;
  document.body.classList.add('playing');
  ui.overlay.style.display = 'none';
  ui.settings.classList.remove('open');
}

ui.play.onclick = () => {
  initAudio();
  if (!ws) connect();
  if (IS_TOUCH) {
    enterMobileFullscreen();
    hideMenu();
  } else {
    lockPointer();
  }
};
ui.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') ui.play.click(); });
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
  ui.settings.classList.toggle('open');
  if (ui.settings.classList.contains('open')) buildSettingsForm(ui.settings);
};

document.addEventListener('pointerlockchange', () => {
  if (IS_TOUCH) return;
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
  look(dx, dy, 0.0022 * settings.sens);
});
document.addEventListener('mousedown', (e) => {
  if (!isLocked()) return;
  if (e.button === 0) mouseDown = true;
  if (e.button === 2) secondary(true);
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) secondary(false);
});
document.addEventListener('wheel', (e) => { if (isLocked()) cycleWeapon(e.deltaY > 0 ? 1 : -1); }, { passive: true });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => {
  if (!isLocked()) return;
  keys.add(e.code);
  if (e.code === 'KeyR') startReload();
  if (e.code === 'KeyG' && !e.repeat) quickNadeDown();
  if (e.code === 'KeyE' && !e.repeat) useDoor();
  if (e.code === 'KeyQ') switchTo(me.prevW);
  if (e.code.startsWith('Digit')) {
    const n = Number(e.code.slice(5));
    const w = WEAPON_ORDER.find((k) => WEAPONS[k].slot === n);
    if (w) switchTo(w);
  }
  if (e.code === 'Tab') { e.preventDefault(); scoreboardOpen = true; }
});
document.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'KeyG') quickNadeUp();
  if (e.code === 'Tab') { e.preventDefault(); scoreboardOpen = false; }
});

setupTouch({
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
});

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
const applyCrosshair = () => ui.crosshair.setAttribute('stroke', settings.crosshair);
applyCrosshair();
onChange(applyCrosshair);

let fpsAcc = 0, fpsFrames = 0, fps = 0, lastNadeShown = -1;
// The HUD is written every frame, but the page is only touched when a value changes:
// rewriting text, HTML or styles forces the browser to recalculate layout each frame.
const setText = (el, v) => { v = String(v); if (el._t !== v) { el._t = v; el.textContent = v; } };
const setHTML = (el, v) => { if (el._h !== v) { el._h = v; el.innerHTML = v; } };
const setStyle = (el, k, v) => { if (el.style[k] !== v) el.style[k] = v; };
function updateHUD(now, dt) {
  setText(ui.hp, me.hp);
  setStyle(ui.hpfill, 'width', `${me.hp}%`);
  setStyle(ui.hpfill, 'background', me.hp > 60 ? '#4ade80' : me.hp > 30 ? '#facc15' : '#ef4444');
  const def = WEAPONS[me.w];
  setText(ui.wname, me.reloading ? `Перезарядка ${Math.max(0, (me.reloadEnd - now) / 1000).toFixed(1)}с` : def.name);
  setText(ui.ammo, def.type === 'gun' ? `${me.ammo[me.w]} / ${me.reserve[me.w]}`
    : def.type === 'nade' ? `× ${me.nades}` : '∞');
  for (const w of WEAPON_ORDER) {
    slotEls[w].classList.toggle('on', w === me.w);
    slotEls[w].classList.toggle('off', w === 'grenade' && me.nades <= 0);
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
  if (dIdx >= 0) setText(ui.hint, `${IS_TOUCH ? '🚪' : 'E'} — ${doorOpen[dIdx] ? 'закрыть' : 'открыть'} дверь`);
  document.body.classList.toggle('near-door', dIdx >= 0);

  // Scoreboard (Tab / 📊 / menu button): FPS and ping on top, bots marked
  setStyle(ui.sb, 'display', scoreboardOpen ? 'block' : 'none');
  document.getElementById('t-score')?.classList.toggle('on', scoreboardOpen);
  if (scoreboardOpen) {
    const people = lastSnap.filter((p) => !p.b).length;
    const pingColor = rtt < 80 ? '#4ade80' : rtt < 150 ? '#facc15' : '#ef4444';
    setHTML(ui.sbStats, `<span>FPS <b>${fps}</b></span><span>Пинг <b style="color:${pingColor}">${Math.round(rtt)}</b> мс</span>`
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
}

// ================= Main loop =================
let lastFrame = performance.now();
let headRoll = 0;
const view = createViewAnim(viewmodels, VM_POSE, WEAPONS);

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min((now - lastFrame) / 1000, 0.05);
  lastFrame = now;

  // Touch look
  if (touch.lookDX || touch.lookDY) {
    if (playing && me.alive) look(touch.lookDX, touch.lookDY, 0.0045 * settings.touchSens);
    touch.lookDX = touch.lookDY = 0;
  }

  if (me.alive) physics(dt, playing);
  weaponTick(now);
  me.recoil = Math.max(0, me.recoil - dt * 8);

  // Camera
  if (me.seq === 0) {
    const a = now / 9000; // menu: slow orbit over the villa
    camera.position.set(Math.sin(a) * 45, 22, Math.cos(a) * 40);
    me.yaw = a; me.pitch = -0.42;
  } else if (me.alive) {
    me.eyeH += ((me.crouch ? CROUCH.eye : PLAYER.eye) - me.eyeH) * Math.min(1, dt * 14);
    const h = view.headBob(dt, me, aiming);
    camera.position.set(me.pos.x + Math.cos(me.yaw) * h.x, me.pos.y + me.eyeH + h.y, me.pos.z - Math.sin(me.yaw) * h.x);
    headRoll = h.roll;
    if (view.S.step && !me.crouch) play('step', { vol: me.sprinting ? 0.36 : 0.28 }); // exactly when the foot lands
  } else {
    camera.position.y = Math.max(me.pos.y + 0.4, camera.position.y - dt * 2);
  }
  const sh = shake * 0.03;
  camera.rotation.set(me.pitch + (Math.random() - 0.5) * sh, me.yaw + (Math.random() - 0.5) * sh, me.alive ? headRoll : 0);
  shake = Math.max(0, shake - dt * 2.5);

  const def = WEAPONS[me.w];
  const targetFov = aiming && me.alive && def.type === 'gun' ? def.adsFov : settings.fov;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 16);
    camera.updateProjectionMatrix();
  }
  setListener(camera.position, me.yaw);
  scene.userData.sky.position.copy(camera.position);

  // Viewmodel
  for (const w of WEAPON_ORDER) viewmodels[w].visible = false;
  const vm = viewmodels[me.w];
  const scoped = me.w === 'sniper' && aiming && camera.fov < 30;
  vm.visible = me.alive && me.seq > 0 && !scoped;
  if (me.alive) view.gun(dt, now, me, aiming, me.sprinting && me.onGround);

  // Remote players: rendered NET.interpMs in the past between two real snapshots
  const rt = clockOffset === null ? 0 : now - clockOffset - NET.interpMs;
  for (const r of remotes.values()) {
    if (!r.alive) {
      // Corpse: falls over and lies where it died until the respawn
      r.group.visible = r.deadT < 3.5 && r.buf.length > 0;
      if (r.group.visible) animateRemote(r, dt);
      continue;
    }
    const s = sampleRemote(r, rt);
    r.group.visible = !!s;
    if (!s) continue;
    r.group.position.fromArray(s.p);
    r.group.rotation.y = s.y;
    r.aim.rotation.x = s.pi;
    if (r.shownW !== r.w) {
      for (const w of WEAPON_ORDER) r.guns[w].visible = w === r.w;
      if (r.w) poseArms(r.arms, r.w);
      r.shownW = r.w;
    }
    const mx = s.p[0] - r.last.x, mz = s.p[2] - r.last.z, near = Math.hypot(mx, mz) < 1 && dt > 0;
    r.last.set(s.p[0], s.p[1], s.p[2]);
    const air = !hitWorld(solids, s.p[0], s.p[1] - 0.25, s.p[2], 0.3);
    const strike = animateRemote(r, dt, near ? mx / dt : 0, near ? mz / dt : 0, air);
    // Footsteps of other players give positional cues (crouching is silent)
    if (strike && near && !r.crouch) play('step', { at: s.p, vol: 0.8, maxDist: 25 });
  }
  stepNades(dt);
  stepRockets(dt);
  animateDoors(dt);
  animatePetals(dt, now);
  updateArc(me.nadeAiming && me.alive && playing);
  animatePickups(now);
  for (const w of waterMeshes) w.position.y = (MAP.id === 'villa' ? -0.45 : w.userData.y) + Math.sin(now / 900) * 0.012;
  if (animateDust) animateDust(Math.min(dt, 0.05), now, camera.position);

  updateFx(dt);
  netTick(now);
  updateHUD(now, dt);
  scene.userData.sky.material.uniforms.time.value = now / 1000;
  adaptQuality(dt);
  renderer.shadowMap.needsUpdate = (shadowTick++ & 1) === 0;
  if (composer) composer.render(); else renderer.render(scene, camera);
}
// Debug access for testing: open the page with ?debug
if (new URLSearchParams(location.search).has('debug')) window.__arena = { THREE, view, melee, startReload, remotes, me, camera, makeRemote, animateRemote, viewmodels, quickNadeDown, quickNadeUp, hideMenu, switchTo, useDoor, doorOpen, scene, renderer, setAim: (v) => { aiming = v; }, get composer() { return composer; }, set composer(v) { composer = v; } };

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

frame();
