// The look of the game: everything that decides how lit surfaces end up as colours on screen.
//
// - Baked bounced light (see scripts/bake-light.js): ambient light is dimmed indoors, in corners
//   and under roofs, and brightened beside sunlit walls. Reflections of the sky fade indoors too.
// - Air: haze that thickens with distance and thins with height, glowing towards the sun, and
//   ending in exactly the colour the sky has at the horizon.
// - Film: one tone curve for every quality level and a colour grade that is each map's own
//   (mood.js), with a soft vignette, and the eye getting used to the dark indoors.
// - Surface detail: large soft stains so repeated photo textures stop looking tiled, a rim of
//   skylight on people, sunlight glowing through leaves, moving light patterns under water.
//
// It works by adding to the shaders three.js writes for its own materials, so every material in
// the game gets it without being touched: the pieces below are spliced in when a shader is built.
import * as THREE from 'three';
import { LIGHT } from './light/index.js';
import { boxesHash } from './light/sun.js';

const neutral = () => { // a 1x1x1 grid that changes nothing, used until the baked one is loaded
  const t = new THREE.Data3DTexture(new Uint8Array([147, 147, 147, 0]), 1, 1, 1);
  t.needsUpdate = true;
  return t;
};
const U = {
  uLookVolA: { value: neutral() }, uLookVolB: { value: neutral() },
  uLookVolMin: { value: new THREE.Vector3() }, uLookVolInv: { value: new THREE.Vector3(1, 1, 1) }, uLookVolMax: { value: 3 }, uLookLamp: { value: new THREE.Color(0.8, 0.69, 0.54) }, // light of the room lamps on a white wall
  uLookSun: { value: new THREE.Vector3(0, 1, 0) }, uLookSunCol: { value: new THREE.Color(1, 0.85, 0.6) },
  uLookHaze: { value: new THREE.Color(1, 1, 1) }, uLookAir: { value: new THREE.Vector4(0.004, 0.05, 0.5, 0) },
  uLookRes: { value: new THREE.Vector4(1, 1, 1, 1) }, uLookExp: { value: 1 }, uLookTime: { value: 0 },
  uLookTone: { value: new THREE.Vector4(1.1, 0.25, 0.3, 0) }, // saturation, contrast, vignette, unused
  uLookShade: { value: new THREE.Color(1, 1, 1) }, uLookLit: { value: new THREE.Color(1, 1, 1) },
  uLookTint: { value: new THREE.Color(1, 1, 1) }, uLookFade: { value: new THREE.Color(0, 0, 0) }, // the map's mood (mood.js): white balance, colour in the blacks
  uLookMixA: { value: null }, uLookMixB: { value: null }, // a second picture for the ground and for the walls (setMix)
  uLookMixCfgA: { value: new THREE.Vector4(0.6, 0.3, 1, 0) }, uLookMixCfgB: { value: new THREE.Vector4(0.6, 0.3, 1, 0) }, // how much, repeats per metre, brightness
  uLookFar: { value: null }, uLookFarM: { value: new THREE.Matrix4() }, uLookFarCfg: { value: new THREE.Vector4(0, 2048, 0, 0) }, // the whole-map sun shadow (shadows.js)
  uLookRefMap: { value: null }, uLookRefBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uLookRefH: { value: new THREE.Vector4(99, 3.6, 3.6, 0) }, // what a polished floor mirrors (setReflect)
  uLookWater: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) }, uLookWaterY: { value: new THREE.Vector4(-99, -99, -99, -99) },
};

// ---------- shader pieces ----------
const HAZE = /* glsl */`
uniform vec3 uLookSun; uniform vec3 uLookSunCol; uniform vec3 uLookHaze; uniform vec4 uLookAir;
// colour of thick haze seen in direction dir: the horizon, brighter and warmer towards the sun
vec3 lookHaze(vec3 dir) {
  float s = max(dot(dir, uLookSun), 0.0);
  return uLookHaze + uLookSunCol * (pow(s, 6.0) * 0.6 + pow(s, 40.0)) * uLookAir.z;
}`;
// For the sky dome's own shader (main.js), so sky and haze share one horizon
export const LOOK_SKY_GLSL = HAZE;

const GRADE = /* glsl */`
uniform float uLookExp; uniform vec4 uLookRes; uniform vec4 uLookTone; uniform vec3 uLookShade; uniform vec3 uLookLit; uniform vec3 uLookTint; uniform vec3 uLookFade;
vec3 lookGrade(vec3 c, vec2 uv) {
  c = ACESFilmicToneMapping(c * uLookTint * uLookExp);                // the map's white balance
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(uLookShade, uLookLit, smoothstep(0.02, 0.55, l));        // cooler shadows, warmer lights
  l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = mix(vec3(l), c, 1.0 + (uLookTone.x - 1.0) * (1.0 - sat));     // richer colour, most where it is dull
  vec3 s = sqrt(clamp(c, 0.0, 1.0));
  s = mix(s, s * s * (3.0 - 2.0 * s), uLookTone.y);                 // a little more contrast
  c = s * s;
  c += uLookFade * (1.0 - c) * (1.0 - c);                           // the map's colour in the blacks
  vec2 q = uv - 0.5;
  c *= 1.0 - uLookTone.z * smoothstep(0.12, 0.75, dot(q, q) * 1.6); // darker corners
  // one step of noise hides banding in the sky
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  return max(c, 0.0);
}
vec3 CustomToneMapping( vec3 color ) { return lookGrade(color, gl_FragCoord.xy * uLookRes.zw); }`;

const PARS_VERTEX = 'varying vec3 vLookPos;\n';
const WORLD_POS = /* glsl */`
{ vec4 lookP = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    lookP = instanceMatrix * lookP;
  #endif
  vLookPos = (modelMatrix * lookP).xyz; }`;

const PARS_FRAGMENT = /* glsl */`
varying vec3 vLookPos;
uniform mediump sampler3D uLookVolA; uniform mediump sampler3D uLookVolB;
uniform vec3 uLookVolMin; uniform vec3 uLookVolInv; uniform float uLookVolMax; uniform float uLookTime; uniform vec3 uLookLamp;
uniform vec4 uLookWater[4]; uniform vec4 uLookWaterY;
uniform sampler2D uLookMixA; uniform sampler2D uLookMixB; uniform vec4 uLookMixCfgA; uniform vec4 uLookMixCfgB;
uniform sampler2D uLookRefMap; uniform vec4 uLookRefBox; uniform vec4 uLookRefH;
${HAZE}
// baked ambient light for a face at world position p turned towards n (1 = open ground)
float lookWarm = 0.0; // how much of that light comes from room lamps, set by lookAmbient
float lookAmbient(vec3 p, vec3 n) {
  vec3 q = (p + n * 0.5 - uLookVolMin) * uLookVolInv;
  vec4 a = texture(uLookVolA, q); vec3 b = texture(uLookVolB, q).rgb;
  vec3 e = mix(b, a.rgb, step(0.0, n));
  lookWarm = a.a;
  return dot(n * n, e * e) * uLookVolMax;
}
vec3 lookAir(vec3 c) {
  vec3 v = vLookPos - cameraPosition;
  float d = length(v);
  vec3 dir = v / max(d, 1e-4);
  // the haze lies low: its thickness along the ray is worked out exactly, not sampled
  float h0 = cameraPosition.y - uLookAir.w, h1 = vLookPos.y - uLookAir.w, k = uLookAir.y;
  float mean = abs(v.y) > 0.01 ? (exp(-k * h0) - exp(-k * h1)) / (k * v.y) : exp(-k * h0);
  float f = 1.0 - exp(-uLookAir.x * d * min(mean, 3.0));
  return mix(c, lookHaze(dir), f);
}
float lookHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float lookNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(lookHash(i), lookHash(i + vec3(1, 0, 0)), f.x), mix(lookHash(i + vec3(0, 1, 0)), lookHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(lookHash(i + vec3(0, 0, 1)), lookHash(i + vec3(1, 0, 1)), f.x), mix(lookHash(i + vec3(0, 1, 1)), lookHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// bright wandering lines of sunlight focused by ripples, for surfaces under water
float lookCaustics(vec2 p) {
  float t = uLookTime * 0.6, c = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 q = p * (1.7 + fi * 0.9) + vec2(t * (0.5 + fi * 0.2), -t * (0.35 + fi * 0.15));
    q += 0.35 * vec2(sin(q.y * 1.7 + t), cos(q.x * 1.9 - t));
    c += pow(abs(sin(q.x) * sin(q.y)), 0.25);
  }
  return pow(1.0 - c / 3.0, 2.2) * 9.0;
}`;

// large soft stains and sun-bleached patches on the photo textures of the map
// Ground and walls of the old maps also change material in big irregular patches (bare earth in
// the lawn, drifted sand, plaster over stone, moss): a second picture shows through where slow
// noise says so, with the edge of each patch broken up by the picture itself.
const WORLD_COLOUR = /* glsl */`
{ float lookN = lookNoise(vLookPos * 0.23) * 0.6 + lookNoise(vLookPos * 0.71 + 7.3) * 0.4;
  #if defined(LOOK_MIX_A) || defined(LOOK_MIX_B)
    vec3 lookFn = abs(normalize(cross(dFdx(vLookPos), dFdy(vLookPos))));
    vec2 lookUv = lookFn.y > 0.5 ? vLookPos.xz : (lookFn.x > 0.5 ? vLookPos.zy : vLookPos.xy);
    #ifdef LOOK_MIX_A
      vec4 lookCfg = uLookMixCfgA; vec3 lookT = texture2D(uLookMixA, lookUv * lookCfg.y).rgb;
    #else
      vec4 lookCfg = uLookMixCfgB; vec3 lookT = texture2D(uLookMixB, lookUv * lookCfg.y).rgb;
    #endif
    float lookM = lookNoise(vLookPos * 0.12 + 31.7) * 0.7 + lookN * 0.3 + (dot(lookT, vec3(0.333)) - 0.3) * lookCfg.w;
    diffuseColor.rgb = mix(diffuseColor.rgb, lookT * lookCfg.z, smoothstep(lookCfg.x - 0.035, lookCfg.x + 0.035, lookM));
  #endif
  diffuseColor.rgb *= 0.8 + 0.4 * lookN; }`;

// A polished floor mirrors what is over it, without anything being drawn twice: the ray from the eye
// is bounced off the floor and followed to the ceiling, where a small picture of the ceiling seen
// from below (its lamps, its skylight) says what is there. Rays that leave the building before they
// reach the ceiling show the daylight in the windows, as strong as the baked light says daylight is
// on that side of the room. LOOK_REFLECT is how shiny the floor is.
const REFLECT = /* glsl */`
#ifdef LOOK_REFLECT
{ vec3 lookUp = inverseTransformDirection(normal, viewMatrix);
  if (lookUp.y > 0.8) {
    vec3 lookV = normalize(vLookPos - cameraPosition);
    vec3 lookR = reflect(lookV, normalize(mix(vec3(0.0, 1.0, 0.0), lookUp, 0.3)));
    lookR.y = max(lookR.y, 0.03);
    float lookF = 0.045 + 0.955 * pow(1.0 - lookR.y, 4.0);
    bool lookTop = vLookPos.y > uLookRefH.x;
    float lookT = (lookTop ? uLookRefH.z : uLookRefH.y) / lookR.y, lookD = lookT * length(lookR.xz);
    vec2 lookQ = (vLookPos.xz + lookR.xz * lookT - uLookRefBox.xy) * uLookRefBox.zw;
    vec4 lookC = texture2D(uLookRefMap, lookQ, min(0.5 + lookD * 0.22, 4.0));
    float lookIn = step(0.0, lookQ.x) * step(lookQ.x, 1.0) * step(0.0, lookQ.y) * step(lookQ.y, 1.0);
    vec3 lookH = normalize(vec3(lookR.x, 0.0, lookR.z) + vec3(1e-4, 0.0, 0.0));
    float lookDay = smoothstep(0.2, 0.9, lookAmbient(vLookPos + vec3(0.0, 1.3, 0.0) + lookH * 2.5, lookH));
    vec3 lookSky = lookHaze(normalize(lookH + vec3(0.0, 0.2, 0.0))) * 1.6;
    vec3 lookLamp = vec3(2.2, 2.05, 1.8) * (lookTop ? lookC.g : lookC.r) * 2.2 + lookSky * lookC.b;
    vec3 lookSeen = mix(lookSky * lookDay, lookLamp * exp(-lookD * 0.06) + vec3(0.16), lookIn * (1.0 - 0.6 * lookDay * smoothstep(8.0, 20.0, lookD)));
    outgoingLight += lookSeen * lookF * float(LOOK_REFLECT);
  }
}
#endif
`;

const AMBIENT = /* glsl */`
{ vec3 lookWn = inverseTransformDirection(normal, viewMatrix);
  float lookGi = lookAmbient(vLookPos, lookWn);
  // Ambient light is the sky's: its colours, and brighter towards the sunset. Indoors that is wrong:
  // there the baked grid says how much of the light is lamp light, and that part takes the lamps' colour.
  #ifdef STANDARD
    vec3 lookLampLit = material.diffuseColor * uLookLamp;
  #else
    vec3 lookLampLit = diffuseColor.rgb * uLookLamp;
  #endif
  reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, lookLampLit, lookWarm) * lookGi;
  #ifdef STANDARD
    reflectedLight.indirectSpecular *= min(1.0, lookGi * 1.3);
  #endif
  #ifdef LOOK_RIM
    // skylight catching the edges of people, so they stand out from the wall behind them
    float lookRim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * saturate(0.4 + lookWn.y);
    reflectedLight.indirectDiffuse += uLookHaze * (lookRim * 0.5 * min(1.0, lookGi));
  #endif
  #ifdef LOOK_LEAF
    // sunlight coming through a leaf when it stands between the eye and the sun
    float lookBack = pow(saturate(dot(normalize(vLookPos - cameraPosition), uLookSun)), 3.0);
    reflectedLight.directDiffuse += diffuseColor.rgb * uLookSunCol * (lookBack * 1.6 * min(1.0, lookGi));
  #endif
  #ifdef LOOK_WORLD
    for (int i = 0; i < 4; i++) {
      vec4 r = uLookWater[i];
      if (vLookPos.x > r.x && vLookPos.x < r.z && vLookPos.z > r.y && vLookPos.z < r.w && vLookPos.y < uLookWaterY[i]) {
        float depth = uLookWaterY[i] - vLookPos.y;
        float lookC = lookCaustics(vLookPos.xz + vLookPos.y * 0.4) * saturate(depth * 4.0);
        reflectedLight.directDiffuse *= 1.0 + lookC;
        reflectedLight.indirectDiffuse *= 1.0 + lookC * 0.6;
      }
    }
  #endif
}`;

// Adds the look to one shader as three.js builds it. `kind` is material.userData.look:
// 'world' (the map's surfaces), 'rim' (people), 'leaf' (foliage) or nothing.
export function lookPatch(sh, material) {
  Object.assign(sh.uniforms, U);
  const lit = sh.fragmentShader.includes('#include <lights_fragment_begin>') && sh.fragmentShader.includes('#include <aomap_fragment>');
  const mesh = sh.vertexShader.includes('#include <project_vertex>') && sh.vertexShader.includes('#include <begin_vertex>') && sh.fragmentShader.includes('#include <opaque_fragment>');
  if (!mesh) return;
  const kind = material.userData.look;
  sh.vertexShader = PARS_VERTEX + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>${WORLD_POS}`);
  let f = sh.fragmentShader;
  if (material.fog !== false) f = f.replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = lookAir(gl_FragColor.rgb);').replace('#include <fog_fragment>', '');
  if (lit) {
    f = f.replace('#include <aomap_fragment>', `#include <aomap_fragment>${AMBIENT}`);
    if (kind === 'world' && material.userData.reflect && !LOW_DETAIL) f = f.replace('#include <opaque_fragment>', `${REFLECT}#include <opaque_fragment>`);
    if (kind === 'world' && !LOW_DETAIL) f = f.replace('#include <map_fragment>', `#include <map_fragment>${WORLD_COLOUR}`);
  }
  const defines = ({ world: '#define LOOK_WORLD\n', rim: '#define LOOK_RIM\n', leaf: '#define LOOK_LEAF\n' }[kind] || '')
    + (kind === 'world' && material.userData.mix ? `#define LOOK_MIX_${material.userData.mix}\n` : '')
    + (kind === 'world' && material.userData.reflect && !LOW_DETAIL ? `#define LOOK_REFLECT ${material.userData.reflect.toFixed(2)}\n` : '');
  sh.fragmentShader = f.replace('#include <common>', `${defines}#include <common>\n${PARS_FRAGMENT}`);
}
export const lookKey = (material) => `look:${material.userData.look || ''}:${material.userData.mix || ''}:${material.userData.reflect || ''}:${material.fog === false ? 0 : 1}`;
let LOW_DETAIL = false;

// The last step on "Ultra", where the picture goes through post-processing first: the same
// tone curve and grade, applied to the finished frame
export const LOOK_OUTPUT_SHADER = {
  uniforms: { tDiffuse: { value: null }, toneMappingExposure: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    #include <tonemapping_pars_fragment>
    void main() { gl_FragColor = sRGBTransferOETF(vec4(lookGrade(texture2D(tDiffuse, vUv).rgb, vUv), 1.0)); }`,
};

// ---------- set-up ----------
// Call once, before any material is drawn.
export function initLook(renderer, { map, low = false, sun, sunColor, horizon, air, mood }) {
  LOW_DETAIL = low;
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment
    .replace('vec3 CustomToneMapping( vec3 color ) { return color; }', GRADE);
  renderer.toneMapping = THREE.CustomToneMapping;
  THREE.Material.prototype.onBeforeCompile = function (sh) { lookPatch(sh, this); };
  THREE.Material.prototype.customProgramCacheKey = function () { return lookKey(this); };

  U.uLookSun.value.copy(sun).normalize();
  U.uLookSunCol.value.copy(sunColor);
  U.uLookHaze.value.copy(horizon);
  U.uLookAir.value.set(...air);
  let gain = 1; // the mood's brightness, on top of what the eye does
  const setMood = (m) => {
    U.uLookTone.value.set(...m.tone, 0);
    U.uLookShade.value.set(...m.shade); U.uLookLit.value.set(...m.lit);
    U.uLookTint.value.set(...(m.tint || [1, 1, 1])); U.uLookFade.value.set(...(m.fade || [0, 0, 0]));
    gain = m.expo ?? 1;
  };
  setMood(mood);
  const water = map.deco.filter((d) => d.water).slice(0, 4);
  water.forEach((d, i) => { U.uLookWater.value[i].set(d.minX, d.minZ, d.maxX, d.maxZ); U.uLookWaterY.value.setComponent(i, d.y ?? 0); });

  let grid = null; // the baked light, kept here too: the eye adapts to the light where the camera is
  const size = new THREE.Vector2();
  let eye = 1.12;
  return {
    uniforms: U,
    setMood, // the colour grade of the map (mood.js)
    // where the water surface of pool i really is (the map file only says where the pool is)
    // the second picture of the ground ('A') or of the walls ('B'): cfg = [patch threshold (lower = more of it), repeats per metre, brightness, how much the picture breaks up the edge]
    setMix(slot, texture, cfg) { U[`uLookMix${slot}`].value = texture; U[`uLookMixCfg${slot}`].value.set(...cfg); },
    // what polished floors mirror: a picture of the ceilings seen from below (red = lamps of the lower floor, green = of the upper one,
    // blue = open sky), the rectangle [minX, minZ, maxX, maxZ] it covers, and [height where the upper floor starts, room height below, above]
    setReflect(texture, box, heights) { U.uLookRefMap.value = texture; U.uLookRefBox.value.set(box[0], box[1], 1 / (box[2] - box[0]), 1 / (box[3] - box[1])); U.uLookRefH.value.set(...heights, 0); },
    setWaterLevel(i, y) { if (i < 4) U.uLookWaterY.value.setComponent(i, y); },
    // Loads the baked light of this map. Without it (not baked, or baked for another layout)
    // the game looks as it did before: evenly lit.
    async load() {
      const meta = LIGHT[map.id];
      if (!meta || meta.hash !== boxesHash(map.boxes)) { console.warn('baked light is missing or out of date: run "npm run bake"'); return false; }
      const blob = await (await fetch(`/light/${meta.file}`)).blob();
      const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data, [nx, ny, nz] = meta.size, half = c.height / (meta.warm ? 3 : 2);
      const vols = [0, 1].map((k) => {
        const out = new Uint8Array(nx * ny * nz * 4);
        for (let y = 0; y < ny; y++) {
          const ox = (y % meta.cols) * nx, oy = Math.floor(y / meta.cols) * nz + k * half;
          for (let z = 0; z < nz; z++) {
            const at = (z * ny + y) * nx * 4, from = ((oy + z) * c.width + ox) * 4, warm = from + (2 - k) * half * c.width * 4;
            out.set(px.subarray(from, from + nx * 4), at);
            // the fourth value of the first grid: the share of lamp light (the third picture, when the map has one)
            for (let x = 0; x < nx; x++) out[at + x * 4 + 3] = k === 0 && meta.warm ? px[warm + x * 4] : 0;
          }
        }
        const t = new THREE.Data3DTexture(out, nx, ny, nz);
        t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
        return { t, out };
      });
      U.uLookVolA.value = vols[0].t; U.uLookVolB.value = vols[1].t;
      U.uLookVolMin.value.set(...meta.min);
      U.uLookVolInv.value.set(1 / (nx * meta.voxel), 1 / (ny * meta.voxel), 1 / (nz * meta.voxel));
      U.uLookVolMax.value = meta.max;
      grid = { meta, a: vols[0].out, b: vols[1].out };
      return true;
    },
    // average baked light at a point, all directions together (1 = open ground)
    lightAt(p) {
      if (!grid) return 1;
      const { meta, a, b } = grid, [nx, ny, nz] = meta.size;
      const x = Math.min(nx - 1, Math.max(0, Math.floor((p.x - meta.min[0]) / meta.voxel))), y = Math.min(ny - 1, Math.max(0, Math.floor((p.y - meta.min[1]) / meta.voxel))), z = Math.min(nz - 1, Math.max(0, Math.floor((p.z - meta.min[2]) / meta.voxel)));
      const i = ((z * ny + y) * nx + x) * 4;
      let s = 0;
      for (let k = 0; k < 3; k++) s += (a[i + k] / 255) ** 2 + (b[i + k] / 255) ** 2;
      return (s / 6) * meta.max;
    },
    // every frame: screen size for the vignette, time for the water, and the eye slowly getting
    // used to the light where the camera stands (brighter picture indoors, as after stepping inside)
    update(dt, now, camera) {
      renderer.getDrawingBufferSize(size);
      U.uLookRes.value.set(size.x, size.y, 1 / size.x, 1 / size.y);
      U.uLookTime.value = (now / 1000) % 1000;
      const want = 1.12 + 0.7 * (1 - Math.min(1, this.lightAt(camera.position) / 0.6)) ** 1.5;
      eye += (want - eye) * Math.min(1, dt * 1.6);
      U.uLookExp.value = eye * gain;
    },
    get exposure() { return eye; }, set exposure(v) { eye = v; U.uLookExp.value = v * gain; },
  };
}
