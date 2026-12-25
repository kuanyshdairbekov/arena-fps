// Everything the "Tower" map shows that the other maps do not have: glass (the outer walls,
// partitions, railings, the skylight) with its frames, ceiling lamps, and Astana behind the
// windows — a panorama on the horizon, the city blocks far below, towers around, and three
// landmarks as models. Nothing here is solid: what stops players is in map-office.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glbLoader } from './assets.js';

const GROUND = -104;   // the street, 30 floors down
const FAR = 236;       // radius of the panorama
const HORIZON_V = 0.46; // where the horizon lies in the panorama picture, from its top
const EYE = 4.5;       // the height the panorama's horizon is set to (between the two floors)

const img = (url) => new THREE.TextureLoader().loadAsync(url).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });
const boxAt = (x0, x1, y0, y1, z0, z1) => { const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return g; };
// the same "random" numbers every time, so the city never changes
function seeded(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- glass and its frames ----------
function glass(scene, MAP, low) {
  const panes = [], frames = [];
  const F = 0.06; // frame thickness
  for (const b of MAP.boxes) {
    if (!b.glass) continue;
    panes.push(boxAt(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ));
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, h = b.maxY - b.minY;
    if (b.roof) { // the skylight: a grid of bars
      for (let x = b.minX; x <= b.maxX + 1e-6; x += 2) frames.push(boxAt(x - F, x + F, b.minY - 0.1, b.maxY + 0.05, b.minZ, b.maxZ));
      for (let z = b.minZ; z <= b.maxZ + 1e-6; z += 2) frames.push(boxAt(b.minX, b.maxX, b.minY - 0.1, b.maxY + 0.05, z - F, z + F));
      continue;
    }
    const alongX = w > d, len = alongX ? w : d, at = alongX ? (b.minZ + b.maxZ) / 2 : (b.minX + b.maxX) / 2, s0 = alongX ? b.minX : b.minZ;
    const bar = (a0, a1, y0, y1, t = F) => frames.push(alongX ? boxAt(a0, a1, y0, y1, at - t, at + t) : boxAt(at - t, at + t, y0, y1, a0, a1));
    bar(s0, s0 + len, b.maxY - F * 0.8, b.maxY + F * 0.4);                     // top rail (a handrail on the railings)
    if (h < 1.5) { for (let a = s0; a <= s0 + len + 1e-6; a += Math.max(1.5, len / Math.max(1, Math.round(len / 2)))) bar(a - 0.03, a + 0.03, b.minY, b.maxY, 0.03); continue; }
    bar(s0, s0 + len, b.minY, b.minY + F * 1.5);                                // sill
    const step = b.outer ? 2 : Math.max(1.2, len / Math.max(1, Math.round(len / 1.5)));
    for (let a = s0; a <= s0 + len + 1e-6; a += step) bar(a - F / 2, a + F / 2, b.minY, b.maxY);
    if (b.outer) for (const y of [4, 6]) bar(s0, s0 + len, y - F, y + F);       // the floor line and a transom
  }
  if (!panes.length) return;
  const pane = new THREE.Mesh(mergeGeometries(panes), new THREE.MeshStandardMaterial({
    color: 0xbfe6f2, transparent: true, opacity: low ? 0.1 : 0.13, roughness: 0.03, metalness: 0, envMapIntensity: 1.6, depthWrite: false,
  }));
  pane.renderOrder = 2;
  const frame = new THREE.Mesh(mergeGeometries(frames), new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.45, metalness: 0.6 }));
  frame.castShadow = !low; frame.receiveShadow = true;
  scene.add(pane, frame);
}

// ---------- round columns and open stairs (their colliders in map-office.js are plain boxes) ----------
function columns(scene, MAP, mat, scaleOf, low) {
  const geos = [], seg = low ? 12 : 24, k = scaleOf('stone') || 2;
  for (const b of MAP.boxes) {
    if (!b.round) continue;
    const r = (b.maxX - b.minX) / 2, h = b.maxY - b.minY;
    const g = new THREE.CylinderGeometry(r, r, h, seg, 1, true);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * r / k, uv.getY(i) * h / k);
    g.translate((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    geos.push(g);
  }
  if (!geos.length) return;
  const m = new THREE.Mesh(mergeGeometries(geos), mat('stone', 0xb3aea5));
  m.castShadow = !low; m.receiveShadow = true;
  scene.add(m);
}
function stairs(scene, MAP, mat, scaleOf, low) {
  const treads = [], steel = [], k = scaleOf('parquet') || 2;
  for (const b of MAP.boxes) {
    if (!b.tread) continue;
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ, g = new THREE.BoxGeometry(w + 0.05, 0.07, d - 0.04);
    const uv = g.attributes.uv, n = g.attributes.normal;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (Math.abs(n.getX(i)) > 0.5 ? d : w) / k, uv.getY(i) * (Math.abs(n.getY(i)) > 0.5 ? d : 0.07) / k);
    g.translate((b.minX + b.maxX) / 2, b.maxY - 0.035, (b.minZ + b.maxZ) / 2);
    treads.push(g);
  }
  const tube = (x0, y0, x1, y1, z, r) => { // a round bar from one point to another in the plane z
    const len = Math.hypot(x1 - x0, y1 - y0), g = new THREE.CylinderGeometry(r, r, len, low ? 6 : 10);
    g.rotateZ(Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2); g.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
    return g;
  };
  for (const f of MAP.flights || []) {
    const dx = f.p1 - f.p0, dy = f.y1 - f.y0, len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx), dir = Math.sign(dx);
    for (const z of [f.a + 0.09, f.b - 0.09]) {
      const g = new THREE.BoxGeometry(len + 0.3, 0.3, 0.07); // the beam under the treads
      g.rotateZ(ang); g.translate((f.p0 + f.p1) / 2, (f.y0 + f.y1) / 2 - 0.2, z);
      steel.push(g);
    }
    for (const z of [f.a + 0.03, f.b - 0.03]) { // handrail, a lower rail and posts
      for (const h of [0.95, 0.5]) steel.push(tube(f.p0, f.y0 + h + 0.12, f.p1, f.y1 + h, z, h > 0.9 ? 0.028 : 0.014));
      for (let i = 0; i <= 4; i++) { const t = i / 4, x = f.p0 + dx * t - dir * 0.02 * (i === 4), y = f.y0 + dy * t; steel.push(tube(x, y + (i ? 0 : 0.12) - 0.1, x, y + 0.95 + (i ? 0 : 0.12), z, 0.018)); }
    }
  }
  if (treads.length) { const m = new THREE.Mesh(mergeGeometries(treads), mat('parquet', 0x9a6a44)); m.castShadow = !low; m.receiveShadow = true; scene.add(m); }
  if (steel.length) { const m = new THREE.Mesh(mergeGeometries(steel.map((g) => g.index ? g.toNonIndexed() : g)), new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.4, metalness: 0.7 })); m.castShadow = !low; m.receiveShadow = true; scene.add(m); }
}

// ---------- ceiling lamps: bright flat panels ----------
function lamps(scene, MAP) {
  if (!MAP.lamps?.length) return;
  const geo = new THREE.PlaneGeometry(1.2, 0.3); geo.rotateX(Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.05, 1.8), fog: false }), MAP.lamps.length);
  const M = new THREE.Matrix4();
  MAP.lamps.forEach(([x, y, z], i) => mesh.setMatrixAt(i, M.makeTranslation(x, y, z)));
  scene.add(mesh);
}

// ---------- the city ----------
// one picture of a glass front, repeated over every tower
function facadeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d'), rnd = seeded(77);
  g.fillStyle = '#5d6a74'; g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = 0.86 + rnd() * 0.14, warm = rnd() < 0.02;
    g.fillStyle = warm ? `rgb(${225 * v},${190 * v},${135 * v})` : `rgb(${118 * v},${146 * v},${168 * v})`;
    g.fillRect(x * 32 + 1, y * 32 + 5, 30, 26);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function towers(scene) {
  const rnd = seeded(2030), list = [];
  const tint = new THREE.Color();
  const add = (x, z, w, d, top) => {
    const h = top - GROUND, g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal;
    for (let i = 0; i < uv.count; i++) { // a pane is 3 m wide, a storey 3.3 m high
      const side = Math.abs(n.getX(i)) > 0.5 ? d : w;
      if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, 0.02, 0.02); else uv.setXY(i, (uv.getX(i) * side) / 24, (uv.getY(i) * h) / 52.8);
    }
    tint.setHSL(0.55 + rnd() * 0.08, 0.1 + rnd() * 0.25, 0.55 + rnd() * 0.35);
    const col = new Float32Array(uv.count * 3); for (let i = 0; i < uv.count; i++) tint.toArray(col, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.translate(x, GROUND + h / 2, z);
    list.push(g);
  };
  // a ring of blocks around our tower: most end below our floor, a few rise above it
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + rnd() * 0.1, r = 88 + rnd() * 110;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(a - 4.6) < 0.35 || Math.abs(a - 5.25) < 0.2) continue; // keep the view of Baiterek and the golden towers open
    const tall = rnd() < 0.22, w = 14 + rnd() * 16, d = 14 + rnd() * 16;
    const top = tall ? 12 + rnd() * 50 : -78 + rnd() * 62;
    add(x, z, w, d, top);
    if (rnd() < 0.5) add(x + (rnd() - 0.5) * 6, z + (rnd() - 0.5) * 6, w * 0.6, d * 0.6, top + 4 + rnd() * 10); // a set-back top
  }
  const mesh = new THREE.Mesh(mergeGeometries(list), new THREE.MeshStandardMaterial({ map: facadeTexture(), vertexColors: true, roughness: 0.22, metalness: 0.45, envMapIntensity: 1.5 }));
  scene.add(mesh);
}

// the horizon: a picture of the whole skyline wrapped round the map, fading into the sky at its top
function panorama(scene, tex, sunAz, horizon) {
  const H = (2 * Math.PI * FAR) / 8, y0 = EYE - H * (1 - HORIZON_V);
  const SUN_U = 0.635; // where the sun is in the picture
  const mat = (map) => new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, haze: { value: horizon } },
    transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform vec3 haze; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(map, vUv).rgb;
        c = mix(c, haze, 0.1);
        gl_FragColor = vec4(c * 1.15, 1.0 - smoothstep(0.82, 0.99, vUv.y));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  tex.forEach((map, k) => { // two halves: one picture this wide is more than a phone can hold
    const u0 = k / 2, a0 = sunAz + (u0 - SUN_U) * Math.PI * 2;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(FAR, FAR, H, 48, 1, true, 0, Math.PI), mat(map));
    // CylinderGeometry starts at +z and turns towards +x; seen from inside, u must run the other way
    m.geometry.attributes.uv.array.forEach((v, i, arr) => { if (i % 2 === 0) arr[i] = 1 - v; });
    m.rotation.y = Math.PI / 2 - a0 - Math.PI;
    m.position.y = y0 + H / 2;
    m.renderOrder = -5; m.frustumCulled = false;
    scene.add(m);
  });
}

// the streets below: one picture from above, laid out as a carpet and lost in haze far away
function streets(scene, tex, horizon) {
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping; tex.repeat.set(3, 3);
  const mat = new THREE.MeshBasicMaterial({ map: tex, fog: false, color: 0xd8dde4 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.haze = { value: horizon };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vFar;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvFar = length(position.xy) / ${FAR.toFixed(1)};`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 haze; varying float vFar;')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, haze, smoothstep(0.35, 1.0, vFar) * 0.85);\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'office-streets';
  const m = new THREE.Mesh(new THREE.CircleGeometry(FAR, 48), mat);
  m.rotation.x = -Math.PI / 2; m.position.y = GROUND;
  scene.add(m);
}

// Baiterek, a golden tower (twice) and Khan Shatyr: [file, height, x, z, turn]
const LANDMARKS = [
  ['baiterek', 105, -14, -128, 0],
  ['goldtower', 150, 96, -150, 0.4], ['goldtower', 150, 132, -118, 2.1],
  ['shatyr', 120, -150, -150, 0.8],
];
async function landmarks(scene, low) {
  const loader = await glbLoader();
  const files = new Map();
  await Promise.all(LANDMARKS.map(async ([name, h, x, z, turn]) => {
    try {
      if (!files.has(name)) files.set(name, loader.loadAsync(`/models/city/${name}${low ? '-low' : ''}.glb`));
      const src = (await files.get(name)).scene.getObjectByName('prop');
      const m = new THREE.Mesh(src.geometry, src.material); // the file is 1 m tall and stands on y = 0
      m.scale.setScalar(h); m.position.set(x, GROUND, z); m.rotation.y = turn;
      scene.add(m);
    } catch (e) { console.warn('landmark', name, e); }
  }));
}

/**
 * Called once by main.js after the map is built.
 * sun: the game's sun light; look: what initLook returned; horizon: the haze colour.
 */
export async function buildOffice(scene, MAP, { sun, look, horizon, low = false, mat, scaleOf }) {
  glass(scene, MAP, low);
  columns(scene, MAP, mat, scaleOf, low);
  stairs(scene, MAP, mat, scaleOf, low);
  lamps(scene, MAP);
  // indoors the ambient light is the lamps' warm white, not the blue of the sky
  scene.traverse((o) => { if (o.isHemisphereLight) { o.color.set(0xfff2e2); o.groundColor.set(0xd2c8ba); o.intensity = 0.8; } });
  scene.environmentIntensity = 0.3;
  look.uniforms.uLookShade.value.set(0.97, 0.99, 1.04);
  // the haze lies on the streets, not on our floor: the office itself is clear
  look.uniforms.uLookAir.value.set(0.0034, 0.028, 0.9, GROUND);
  const sunAz = Math.atan2(sun.position.z - sun.target.position.z, sun.position.x - sun.target.position.x);
  towers(scene);
  landmarks(scene, low); // not awaited: they appear when loaded
  try {
    const [a, b, ground] = await Promise.all(['/textures/office/astana_a.webp', '/textures/office/astana_b.webp', '/textures/office/streets.webp'].map(img));
    panorama(scene, [a, b], sunAz, horizon);
    streets(scene, ground, horizon);
  } catch (e) { console.warn('city pictures', e); }
}
