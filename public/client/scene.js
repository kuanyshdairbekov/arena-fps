// The renderer, the scene, the camera, light, sky and the picture settings.
import * as THREE from 'three';
import { MAP } from '../map.js';
import { settings } from '../settings.js';
import { IS_TOUCH } from '../touch.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SOLDIER } from '../models.js';
import { initLook, LOOK_SKY_GLSL, LOOK_OUTPUT_SHADER } from '../look.js';
import { sunPosition } from '../light/sun.js';
import { SKY_PHOTO, skyHaze, photoSkyMaterial } from '../sky-photo.js';
import { initSunShadow } from '../shadows.js';
import { shared } from './state.js';
import { stage } from './boot.js';
import './ui.js'; // loaded first

// ================= Renderer / scene =================
// "Auto" renders like the phone version on every device: full sharpness, soft shadows, no
// heavy post-processing. "High" adds ambient occlusion, bloom and grading (needs a strong GPU).
const HIGH = settings.graphics === 'high';
const LOW = settings.graphics === 'low';
// Phones smooth the edges too (their graphics chips do it cheaply), unless this phone has shown in
// the last two weeks that it cannot keep its frame rate that way (see adaptQuality below).
const AA_KEY = 'arena-aa-slow';
const aaSlow = (() => { try { return Date.now() - Number(localStorage.getItem(AA_KEY) || 0) < 14 * 864e5; } catch { return false; } })();
const PHONE_AA = IS_TOUCH && !LOW && !HIGH && !aaSlow;
const renderer = new THREE.WebGLRenderer({ antialias: IS_TOUCH ? PHONE_AA : !HIGH, powerPreference: 'high-performance' });
// Up to 1.5x pixels like on phones (laptops with 125-150% Windows scaling stay sharp);
// with post-processing ("Ultra") or on "Low", 1x. Dynamic resolution below backs off if slow.
renderer.setPixelRatio(Math.min(devicePixelRatio, IS_TOUCH || (!HIGH && !LOW) ? 1.5 : 1));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = LOW ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // redrawn every other frame (see frame())
shared.shadowTick = 0;
shared.farShadows = true; // draw the whole-map shadow picture before the next frame (shadows.js)
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);

// Each map has its own light: a cool green estate, or a hot, dusty desert town
const DESERT_LOOK = MAP.theme === 'desert';
const LIGHT = MAP.light || {}; // a map may bring its own light (map-baikonur.js); what it leaves out is as below
const SKY = SKY_PHOTO[MAP.id]; // a photographed sky (sky-photo.js); the drawn one below stays as the fallback
const HORIZON = LIGHT.horizon ?? (SKY ? skyHaze(SKY) : DESERT_LOOK ? 0xf0d3a6 : 0xd3e2ee);
const scene = new THREE.Scene();
scene.background = new THREE.Color(HORIZON);
scene.fog = new THREE.Fog(HORIZON, 55, 230);

const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.03, 300);
camera.rotation.order = 'YXZ';
scene.add(camera);

// in the desert, warm light bounces up from the sand
// Golden hour: a strong warm sun against cool, much weaker skylight, so shadows read clearly
scene.add(LIGHT.hemi ? new THREE.HemisphereLight(...LIGHT.hemi) : DESERT_LOOK ? new THREE.HemisphereLight(0xdfe6f5, 0xa87c4c, 0.5) : new THREE.HemisphereLight(0xd6e4ff, 0x8f9a72, 0.5));
const sun = new THREE.DirectionalLight(LIGHT.sun ?? (DESERT_LOOK ? 0xffc284 : 0xffc07e), LIGHT.sunPower ?? (DESERT_LOOK ? 4.6 : 4.5));
sun.position.set(...sunPosition(DESERT_LOOK, MAP.sunHeight)); // late afternoon: low sun, long shadows (shared with the light bake)
sun.target.position.set(0, 0, -2);
sun.castShadow = true;
scene.userData.sun = sun; scene.userData.horizon = new THREE.Color(HORIZON); // for office-look.js
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

// The look: baked bounced light, haze, tone curve and grade (look.js). Set up before anything is drawn.
const gfx = initLook(renderer, {
  map: MAP, low: LOW,
  sun: sun.position.clone().sub(sun.target.position), sunColor: new THREE.Color(LIGHT.sunColor ?? (DESERT_LOOK ? 0xffb268 : 0xffb060)),
  horizon: new THREE.Color(HORIZON),
  // haze: thickness per metre, how fast it thins with height, glow towards the sun, ground level
  air: LIGHT.air ?? (DESERT_LOOK ? [0.006, 0.07, 0.9, -4] : [0.0042, 0.06, 0.9, 0]),
  tone: LIGHT.tone ?? (DESERT_LOOK ? [1.28, 0.3, 0.34] : [1.32, 0.3, 0.34]), // saturation, contrast, vignette
  shade: [0.9, 0.98, 1.12], lit: [1.06, 1.0, 0.92], // cool shadows, warm lights
});
SOLDIER.userData.look = 'rim';
// The sun's shadow map follows the player instead of covering the whole map: the same number of
// points over 52 m (phones) or 72 m instead of 132 m. Beyond it, a picture drawn once (shadows.js).
const sunShadow = initSunShadow(renderer, scene, sun, gfx.uniforms, {
  size: IS_TOUCH || LOW ? 1024 : 2048, radius: IS_TOUCH || LOW ? 26 : 36,
  whole: { left: -66, right: 66, top: 62, bottom: -62, near: 1, far: 180 },
});

// Sky: vertical gradient dome with a soft glow around the sun
{
  const sunDir = sun.position.clone().sub(sun.target.position).normalize();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(260, 64, 40),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(LIGHT.skyTop ?? (DESERT_LOOK ? 0x3d74bd : 0x2f66b8)) }, horizon: { value: new THREE.Color(HORIZON) },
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
  if (SKY) await photoSkyMaterial(SKY, sunDir, LOOK_SKY_GLSL).then((m) => { sky.material.dispose(); sky.material = m; }).catch((e) => console.warn('photo sky', e));
}
// Both maps use photo-scanned materials and a real sky panorama for light and reflections
// (loaded on its own: if anything here fails, the map falls back to the drawn textures instead of the game not starting)
const PHOTO = await import('../photo.js')
  .then(async (mod) => ({ ...(await mod.loadPhoto(renderer, { low: IS_TOUCH || LOW, villa: !DESERT_LOOK && MAP.theme !== 'ski', fort: MAP.theme === 'fort', office: MAP.theme === 'office', metro: MAP.theme === 'metro', ski: MAP.theme === 'ski', set: MAP.photo, mix: LOW ? null : MAP.id })), mod }))
  .catch((e) => { console.warn('photo materials', e); return null; });
if (PHOTO) {
  for (const m of PHOTO.mixes) gfx.setMix(...m);
  scene.environment = PHOTO.env;
  scene.environmentIntensity = 0.5;
  // turn the panorama so its sun sits where our sun is
  scene.environmentRotation.y = Math.atan2(sun.position.z, sun.position.x) - PHOTO.sunAz;
}

await stage('textures');
await gfx.load().catch((e) => console.warn('baked light', e));
await stage('light');

// Post-processing: ground-truth ambient occlusion, soft bloom on bright lights, MSAA
shared.composer = null;
if (HIGH) {
  const w = innerWidth, h = innerHeight;
  const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
  shared.composer = new EffectComposer(renderer, target);
  shared.composer.addPass(new RenderPass(scene, camera));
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
  shared.composer.addPass(ao);
  shared.composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.5, 1.0));
  // the same tone curve and colour grade as without post-processing (look.js)
  const out = new ShaderPass(LOOK_OUTPUT_SHADER);
  out.material.toneMapped = false;
  shared.composer.addPass(out);
  shared.composer.setSize(w, h);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  shared.composer?.setSize(innerWidth, innerHeight);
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
  if (shared.composer) { shared.composer.setPixelRatio(BASE_PR * s); shared.composer.setSize(innerWidth, innerHeight); }
}
function adaptQuality(dt) {
  if ((IS_TOUCH && !PHONE_AA) || document.hidden || !shared.playing) { dyn.acc = dyn.n = 0; return; }
  dyn.acc += dt; dyn.n++;
  if (dyn.acc < 1.5) return;
  const rate = dyn.n / dyn.acc;
  dyn.acc = dyn.n = 0;
  if (dyn.wait > 0) { dyn.wait--; return; } // let loading and spawning settle first
  if (IS_TOUCH) {
    // A phone that stays under 45 frames a second with smoothed edges: draw a little smaller for
    // the rest of this visit, and start without smoothing next time (it cannot be switched off
    // while the page is open).
    dyn.slow = rate < 45 ? (dyn.slow || 0) + 1 : 0;
    if (dyn.slow >= 4 && !dyn.told) {
      dyn.told = true;
      try { localStorage.setItem(AA_KEY, String(Date.now())); } catch { /* storage is off */ }
      setRenderScale(0.82);
    }
    return;
  }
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

const fx = [];

export { HIGH, LOW, renderer, DESERT_LOOK, scene, camera, gfx, PHOTO, adaptQuality, fx, sunShadow };
