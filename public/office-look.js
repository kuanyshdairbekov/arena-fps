// Everything the "Tower" map shows that the other maps do not have: glass (the outer walls,
// partitions, railings, the skylight) with its frames, ceiling lamps, and Astana behind the
// windows — a photo panorama on the horizon and a picture of the streets far below, nothing
// else: no models stand in front of the photo. Nothing here is solid: what stops players is in map-office.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const GROUND = -78;    // the street below (set so that the flat picture meets the panorama's lower edge)
const TILE = 520;      // metres one copy of the street picture covers
const FAR = 236;       // radius of the panorama
const HORIZON_V = 0.46; // where the horizon lies in the panorama picture, from its top
const EYE = 4.5;       // the height the panorama's horizon is set to (between the two floors)

const img = (url) => new THREE.TextureLoader().loadAsync(url).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });
const boxAt = (x0, x1, y0, y1, z0, z1) => { const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return g; };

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
  const geos = [], seg = 32, k = scaleOf('stone') || 2;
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

// what the polished floors mirror (look.js): the ceilings seen from below, lamps of each floor and the skylight
function mirror(look, MAP) {
  const B = MAP.bounds, PX = 12, c = document.createElement('canvas');
  c.width = 1024; c.height = 512; // powers of two, so it can be blurred by distance
  const g = c.getContext('2d'), sx = c.width / (B.maxX - B.minX), sz = c.height / (B.maxZ - B.minZ);
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'lighter';
  const split = Math.max(...MAP.lamps.map((l) => l[1])) / 2 + 0.3; // lamps under this height hang over the lower floor
  for (const [x, y, z] of MAP.lamps) { g.fillStyle = y < split ? '#f00' : '#0f0'; g.fillRect((x - 0.6 - B.minX) * sx, (z - 0.15 - B.minZ) * sz, 1.2 * sx, Math.max(0.3 * sz, PX / 4)); }
  const sky = MAP.boxes.find((b) => b.glass && b.roof); // the skylight over the atrium
  if (sky) { g.fillStyle = '#00f'; g.fillRect((sky.minX - B.minX) * sx, (sky.minZ - B.minZ) * sz, (sky.maxX - sky.minX) * sx, (sky.maxZ - sky.minZ) * sz); }
  const t = new THREE.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.flipY = false;
  const low = Math.min(...MAP.lamps.map((l) => l[1])), high = Math.max(...MAP.lamps.map((l) => l[1]));
  look.setReflect(t, [B.minX, B.minZ, B.maxX, B.maxZ], [split - 0.5, low, high - low - 0.4]); // the slab between the floors is 0.4 thick
}

// ---------- the city ----------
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

// the streets below: one picture taken from straight above, laid flat and dissolved into the panorama at its rim.
// A plain shader on purpose: this is far outside the map's lighting and must look the same on every device.
function streets(scene, tex, horizon) {
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, haze: { value: horizon } },
    transparent: true, depthWrite: false, fog: false,
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform vec3 haze; varying vec2 vP;
      void main() {
        float r = length(vP) / ${FAR.toFixed(1)};
        vec3 c = texture2D(map, vP / ${TILE.toFixed(1)} + 0.5).rgb * vec3(1.0, 0.97, 0.93);
        c = mix(c, haze, 0.1 + 0.22 * smoothstep(0.3, 1.0, r));
        gl_FragColor = vec4(c * 1.1, 1.0 - smoothstep(0.72, 0.97, r));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.CircleGeometry(FAR, 64), mat);
  m.rotation.x = -Math.PI / 2; m.position.y = GROUND;
  m.renderOrder = -4; m.frustumCulled = false;
  scene.add(m);
}

export async function buildOffice(scene, MAP, { sun, look, horizon, low = false, mat, scaleOf }) {
  glass(scene, MAP, low);
  columns(scene, MAP, mat, scaleOf, low);
  stairs(scene, MAP, mat, scaleOf, low);
  lamps(scene, MAP);
  if (MAP.lamps?.length) mirror(look, MAP);
  // indoors the ambient light is the lamps' warm white, not the blue of the sky
  scene.traverse((o) => { if (o.isHemisphereLight) { o.color.set(0xfff2e2); o.groundColor.set(0xd2c8ba); o.intensity = 0.8; } });
  scene.environmentIntensity = 0.3;
  look.uniforms.uLookShade.value.set(0.97, 0.99, 1.04);
  // the haze lies on the streets, not on our floor: the office itself is clear
  look.uniforms.uLookAir.value.set(0.0034, 0.028, 0.9, GROUND);
  const sunAz = Math.atan2(sun.position.z - sun.target.position.z, sun.position.x - sun.target.position.x);
  try {
    const [a, b, ground] = await Promise.all(['/textures/office/astana_a.webp', '/textures/office/astana_b.webp', '/textures/office/streets.webp'].map(img));
    panorama(scene, [a, b], sunAz, horizon);
    streets(scene, ground, horizon);
  } catch (e) { console.warn('city pictures', e); }
}
