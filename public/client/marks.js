// What a shot leaves behind: bullet holes, dust and chips by material, sparks, tracers, casings,
// muzzle flashes of other players. Everything lives in fixed pools drawn in one call each, so a
// long burst creates no objects, no materials and no geometry.
import * as THREE from 'three';
import { MAP } from '../map.js';
import { traceWorld } from '../ballistics.js';
import { IS_TOUCH } from '../touch.js';
import { LOW, scene, camera, renderer, gfx } from './scene.js';
import { solids, KIND } from './world.js';

const SMALL = IS_TOUCH || LOW;
const AX = ['X', 'Y', 'Z'];
const rnd = Math.random;

// ---------- which material was hit ----------
// stone: dust and chips, a chipped crater.  wood: splinters.  metal: sparks, a bare ring.
// soft (sand, grass, snow, sandbags, cloth): a puff of its own colour, a small dent.  glass: cracks.
const CLASS = {
  plaster: 'stone', brick: 'stone', stone: 'stone', paving: 'stone', tiles: 'stone', concrete: 'stone', asphalt: 'stone',
  sandstone: 'stone', facade: 'stone', rooftile: 'stone', char: 'stone',
  planks: 'wood', parquet: 'wood', crate: 'wood', log: 'wood',
  metal: 'metal',
  sand: 'soft', grass: 'soft', snow: 'soft', sandbag: 'soft', cloth: 'soft', leaf: 'soft',
};
const fixed = new Set(MAP.boxes); // doors and lifts move: a hole would be left hanging in the air
// drawn as something other than its box (a car, a lamp post, furniture): a hole on the box would hang beside it
const shaped = (b) => !!(b.car || b.cabin || b.lamp || b.hidden || (b.look && b.look !== 'shelf') || b.tree);
function classOf(b) {
  if (b.glass) return 'glass';
  if (b.tree) return 'wood';
  if (b.car || b.cabin || b.lamp) return 'metal';
  if (b.ground) return CLASS[b.under?.kind || MAP.groundKind] || 'soft';
  return CLASS[b.kind || KIND.get(b.color)] || 'stone';
}
// How big a hole fits on face n of box b around p without sticking out past its edge
function roomOn(b, n, p, size) {
  let room = size;
  for (let i = 0; i < 3; i++) if (!n[i]) room = Math.min(room, 2 * Math.min(p[i] - b[`min${AX[i]}`], b[`max${AX[i]}`] - p[i]) + 0.02);
  return room;
}
// The solid whose face lies under point p, for a bullet flying along d: { box, n: [x, y, z] } or null.
function surfaceAt(p, d) {
  let best = null, bestGap = 0.07;
  for (const b of solids) {
    if (p[0] < b.minX - 0.07 || p[0] > b.maxX + 0.07 || p[1] < b.minY - 0.07 || p[1] > b.maxY + 0.07 || p[2] < b.minZ - 0.07 || p[2] > b.maxZ + 0.07) continue;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 0.02) continue;
      // a bullet flying towards +x can only have entered through the low face
      const gap = Math.abs(p[i] - (d[i] > 0 ? b[`min${AX[i]}`] : b[`max${AX[i]}`])) - Math.abs(d[i]) * 0.01;
      if (gap < bestGap) { bestGap = gap; best = { box: b, n: [0, 0, 0] }; best.n[i] = d[i] > 0 ? -1 : 1; }
    }
  }
  if (best?.box.ground) { // the ground is often covered: paving, a floor, asphalt (drawn a little above it)
    best.box.under = null;
    if (best.n[1] > 0) for (const f of MAP.deco) if (!f.water && p[0] > f.minX && p[0] < f.maxX && p[2] > f.minZ && p[2] < f.maxZ) best.box.under = f;
  }
  return best;
}

// ---------- bullet holes: one instanced batch, the oldest hole makes room for the newest ----------
const HOLES = SMALL ? 96 : 192;
const TILE = { stone: [0, 2], wood: [1, 2], metal: [2, 2], soft: [3, 1], glass: [3, 1, 1], blood: [4, 2] }; // column, variants, first row
const holeTex = (() => {
  const T = 64, c = document.createElement('canvas'); c.width = T * 5; c.height = T * 2;
  const g = c.getContext('2d');
  const blob = (cx, cy, r, rough, n = 14) => { // an uneven round patch
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 6.2832, k = r * (1 - rough + rnd() * rough * 2);
      g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * k, cy + Math.sin(a) * k);
    }
    g.closePath(); g.fill();
  };
  const hole = (cx, cy, r) => {
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r * 1.5);
    gr.addColorStop(0, 'rgba(8,7,6,1)'); gr.addColorStop(0.62, 'rgba(14,12,10,0.95)'); gr.addColorStop(1, 'rgba(20,18,15,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r * 1.5, 0, 6.2832); g.fill();
  };
  for (let v = 0; v < 2; v++) {
    const y = v * T + T / 2;
    // stone and plaster: a pale chipped crater, darker towards the hole, a few cracks
    { const x = T / 2;
      g.fillStyle = 'rgba(70,64,56,0.22)'; blob(x, y, 25, 0.22, 18);
      g.fillStyle = 'rgba(214,205,190,0.8)'; blob(x, y, 17, 0.3, 13);
      g.fillStyle = 'rgba(150,140,126,0.85)'; blob(x + rnd() * 2 - 1, y + rnd() * 2 - 1, 10.5, 0.28, 11);
      g.strokeStyle = 'rgba(40,36,32,0.55)'; g.lineWidth = 0.8;
      for (let i = 0; i < 4; i++) { const a = rnd() * 6.2832, r1 = 14 + rnd() * 10; g.beginPath(); g.moveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6); g.lineTo(x + Math.cos(a + 0.2) * r1 * 0.6, y + Math.sin(a + 0.2) * r1 * 0.6); g.lineTo(x + Math.cos(a - 0.1) * r1, y + Math.sin(a - 0.1) * r1); g.stroke(); }
      hole(x, y, 4.6); }
    // wood: torn pale fibres along the grain
    { const x = T + T / 2;
      for (let i = 0; i < 16; i++) {
        const dx = (rnd() - 0.5) * 12, len = 7 + rnd() * 17 * (1 - Math.abs(dx) / 8), up = rnd() < 0.5 ? -1 : 1;
        g.strokeStyle = i % 3 ? `rgba(${205 + rnd() * 30 | 0},${170 + rnd() * 30 | 0},${118 + rnd() * 25 | 0},0.85)` : 'rgba(58,40,24,0.7)';
        g.lineWidth = 0.9 + rnd() * 1.5; g.beginPath(); g.moveTo(x + dx, y); g.lineTo(x + dx * 1.25 + rnd() - 0.5, y + up * len); g.stroke();
      }
      g.fillStyle = 'rgba(196,160,110,0.8)'; blob(x, y, 8.5, 0.3, 10);
      hole(x, y, 4.4); }
    // metal: bare bright ring, burnt paint around it
    { const x = 2 * T + T / 2;
      g.fillStyle = 'rgba(30,28,26,0.4)'; blob(x, y, 15, 0.15, 16);
      g.fillStyle = 'rgba(206,208,212,0.95)'; blob(x, y, 8.2, 0.12, 14);
      g.fillStyle = 'rgba(120,122,128,0.9)'; blob(x + 0.8, y + 0.8, 6.2, 0.1, 12);
      hole(x, y, 3.8); }
  }
  // soft ground and cloth: a dark dent with a scattered rim
  { const x = 3 * T + T / 2, y = T / 2;
    g.fillStyle = 'rgba(28,22,16,0.3)'; blob(x, y, 20, 0.3, 16);
    g.fillStyle = 'rgba(24,19,14,0.55)'; blob(x, y, 11, 0.3, 12);
    for (let i = 0; i < 26; i++) { const a = rnd() * 6.2832, r = 10 + rnd() * 16; g.fillStyle = `rgba(30,24,18,${0.25 + rnd() * 0.4})`; g.fillRect(x + Math.cos(a) * r, y + Math.sin(a) * r, 1.4, 1.4); }
    hole(x, y, 4.2); }
  // glass: a white star of cracks around a clean hole
  { const x = 3 * T + T / 2, y = T + T / 2;
    g.strokeStyle = 'rgba(240,248,252,0.85)';
    for (let i = 0; i < 11; i++) { const a = (i / 11) * 6.2832 + rnd() * 0.4, r = 12 + rnd() * 17; g.lineWidth = 0.6 + rnd() * 0.7; g.beginPath(); g.moveTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4); g.lineTo(x + Math.cos(a + 0.12) * r * 0.55, y + Math.sin(a + 0.12) * r * 0.55); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke(); }
    g.lineWidth = 0.6;
    for (const r of [9, 16]) { g.beginPath(); for (let i = 0; i <= 9; i++) { const a = (i / 9) * 6.2832, k = r * (0.8 + rnd() * 0.4); g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * k, y + Math.sin(a) * k); } g.stroke(); }
    g.fillStyle = 'rgba(232,242,248,0.5)'; blob(x, y, 6.5, 0.2, 10);
    hole(x, y, 3.4); }
  // blood: a dark wet patch with fingers and thrown drops, one rounder and one drawn out
  for (let v = 0; v < 2; v++) {
    const x = 4 * T + T / 2, y = v * T + T / 2, long = v ? 1.9 : 1;
    g.save(); g.translate(x, y); g.scale(1, 1 / long); g.translate(-x, -y);
    g.fillStyle = 'rgba(96,5,7,0.5)'; blob(x, y, 16, 0.45, 15);
    g.fillStyle = 'rgba(150,10,12,0.95)'; blob(x + rnd() * 3 - 1.5, y + rnd() * 3 - 1.5, 11.5, 0.4, 13);
    for (let i = 0; i < 7; i++) { const a = rnd() * 6.2832, r = 9 + rnd() * 7; g.fillStyle = 'rgba(142,9,11,0.92)'; blob(x + Math.cos(a) * r, y + Math.sin(a) * r, 2.4 + rnd() * 3, 0.35, 8); }
    for (let i = 0; i < 22; i++) { const a = rnd() * 6.2832, r = 13 + rnd() * 15; g.fillStyle = `rgba(138,8,10,${0.6 + rnd() * 0.4})`; g.beginPath(); g.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 0.5 + rnd() * 1.3, 0, 6.2832); g.fill(); }
    g.fillStyle = 'rgba(190,22,20,0.5)'; blob(x - 2, y - 2, 4.5, 0.4, 9);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
})();
const holeMat = new THREE.MeshLambertMaterial({ map: holeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
// each hole shows its own tile of the picture; the map's light and haze (look.js) still apply
holeMat.onBeforeCompile = function (sh, r) {
  THREE.Material.prototype.onBeforeCompile.call(this, sh, r);
  sh.vertexShader = `attribute vec2 tile;\n${sh.vertexShader}`.replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv = (vMapUv + tile) * vec2(0.2, 0.5);');
};
holeMat.customProgramCacheKey = () => 'bullet-holes';
const holeGeo = new THREE.PlaneGeometry(1, 1);
const tiles = new THREE.InstancedBufferAttribute(new Float32Array(HOLES * 2), 2);
tiles.setUsage(THREE.DynamicDrawUsage);
holeGeo.setAttribute('tile', tiles);
const holes = new THREE.InstancedMesh(holeGeo, holeMat, HOLES);
holes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
holes.frustumCulled = false; holes.receiveShadow = true; holes.renderOrder = 1;
holes.raycast = () => {}; // bullets do not hit holes
const mtx = new THREE.Matrix4(), quat = new THREE.Quaternion(), roll = new THREE.Quaternion(), vecN = new THREE.Vector3(), vecP = new THREE.Vector3(), vecS = new THREE.Vector3();
const FRONT = new THREE.Vector3(0, 0, 1);
mtx.makeScale(0, 0, 0);
for (let i = 0; i < HOLES; i++) holes.setMatrixAt(i, mtx);
scene.add(holes);
let holeNext = 0;
function addHole(p, n, cls, size) {
  const i = holeNext++ % HOLES, [col, variants, row = 0] = TILE[cls];
  vecN.set(n[0], n[1], n[2]);
  quat.setFromUnitVectors(FRONT, vecN).multiply(roll.setFromAxisAngle(FRONT, cls === 'wood' ? (rnd() - 0.5) * 0.5 : rnd() * 6.2832));
  vecP.set(p[0], p[1], p[2]).addScaledVector(vecN, 0.006 + (i % 8) * 0.0004); // holes on top of each other do not flicker
  holes.setMatrixAt(i, mtx.compose(vecP, quat, vecS.setScalar(size)));
  tiles.setXY(i, col, 1 - row - (variants > 1 ? Math.floor(rnd() * variants) : 0)); // the canvas' first row is the top of the picture
  holes.instanceMatrix.needsUpdate = true; tiles.needsUpdate = true;
}

// ---------- dust, chips and sparks: one batch of points ----------
const BITS = SMALL ? 224 : 448;
const bitPos = new Float32Array(BITS * 3), bitCol = new Float32Array(BITS * 4), bitLook = new Float32Array(BITS * 2);
const bit = Array.from({ length: BITS }, () => ({ t: 0, max: 1, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, s0: 0, s1: 0, a: 0, floor: -1e9 }));
const bitGeo = new THREE.BufferGeometry();
const dyn = (arr, n) => { const a = new THREE.BufferAttribute(arr, n); a.setUsage(THREE.DynamicDrawUsage); return a; };
bitGeo.setAttribute('position', dyn(bitPos, 3));
bitGeo.setAttribute('tint', dyn(bitCol, 4));
bitGeo.setAttribute('look', dyn(bitLook, 2)); // size in metres; kind: 0 soft dust, 1 hard chip, 2 glowing spark
const bitMat = new THREE.ShaderMaterial({
  uniforms: { uScale: { value: 500 } },
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: /* glsl */`
    attribute vec4 tint; attribute vec2 look; uniform float uScale;
    varying vec4 vTint; varying float vKind;
    void main() {
      vTint = tint; vKind = look.y;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = look.x * uScale / max(0.05, -mv.z);
      if (tint.a <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }`,
  fragmentShader: /* glsl */`
    varying vec4 vTint; varying float vKind;
    void main() {
      float r = length(gl_PointCoord - 0.5) * 2.0;
      float shape = vKind < 0.5 ? smoothstep(1.0, 0.1, r) : vKind < 1.5 ? step(r, 0.85) : smoothstep(1.0, 0.0, r) * 1.6;
      float a = vTint.a * shape;
      gl_FragColor = vec4(vTint.rgb * a, vKind > 1.5 ? 0.0 : a); // sparks add light, dust covers
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const bits = new THREE.Points(bitGeo, bitMat);
bits.frustumCulled = false; bits.renderOrder = 4;
bits.raycast = () => {};
scene.add(bits);
let bitNext = 0, bitsAlive = 0;
// kind: 0 dust, 1 chip, 2 spark
function addBit(kind, x, y, z, vx, vy, vz, r, g, b, a, s0, s1, life, grav, drag, floor = -1e9) {
  const i = bitNext++ % BITS, q = bit[i];
  if (q.t <= 0) bitsAlive++;
  q.t = q.max = life; q.vx = vx; q.vy = vy; q.vz = vz; q.g = grav; q.drag = drag; q.s0 = s0; q.s1 = s1; q.a = a; q.floor = floor;
  bitPos[i * 3] = x; bitPos[i * 3 + 1] = y; bitPos[i * 3 + 2] = z;
  bitCol[i * 4] = r; bitCol[i * 4 + 1] = g; bitCol[i * 4 + 2] = b; bitCol[i * 4 + 3] = a;
  bitLook[i * 2] = s0; bitLook[i * 2 + 1] = kind;
}
function stepBits(dt) {
  if (!bitsAlive) return;
  for (let i = 0; i < BITS; i++) {
    const q = bit[i];
    if (q.t <= 0) continue;
    q.t -= dt;
    if (q.t <= 0) { bitCol[i * 4 + 3] = 0; bitsAlive--; continue; }
    const k = q.t / q.max, slow = Math.exp(-q.drag * dt);
    q.vx *= slow; q.vy = q.vy * slow - q.g * dt; q.vz *= slow;
    bitPos[i * 3] += q.vx * dt; bitPos[i * 3 + 1] += q.vy * dt; bitPos[i * 3 + 2] += q.vz * dt;
    if (bitPos[i * 3 + 1] < q.floor) { bitPos[i * 3 + 1] = q.floor; q.vy *= -0.3; q.vx *= 0.5; q.vz *= 0.5; }
    bitLook[i * 2] = q.s0 + (q.s1 - q.s0) * (1 - k);
    bitCol[i * 4 + 3] = q.a * Math.min(1, k * (q.s1 > q.s0 ? 1.4 : 3)); // dust thins out all the way, chips only at the end
  }
  bitGeo.attributes.position.needsUpdate = bitGeo.attributes.tint.needsUpdate = bitGeo.attributes.look.needsUpdate = true;
}

// What flies out of a surface of class `cls` hit at p (normal n) by a bullet coming along d
const DUST = { stone: [0.5, 0.48, 0.45], wood: [0.42, 0.34, 0.25], soft: [0.4, 0.35, 0.27], glass: [0.6, 0.64, 0.66], metal: [0.35, 0.35, 0.36] };
const col = new THREE.Color(), lightAt = new THREE.Vector3(), arr2 = [0, 0, 0];
function burst(p, n, d, cls, box, power = 1) {
  if (camera.position.distanceToSquared(vecP.set(p[0], p[1], p[2])) > (SMALL ? 45 * 45 : 70 * 70)) return; // too far to see
  // dust is as bright as the place it hangs in: the baked light of the room, plus the sun if nothing stands in its way
  arr2[0] = p[0] + n[0] * 0.06; arr2[1] = p[1] + n[1] * 0.06; arr2[2] = p[2] + n[2] * 0.06;
  const sun = gfx.uniforms.uLookSun.value, inSun = traceWorld(solids, arr2, [sun.x, sun.y, sun.z], 50).t >= 50;
  const lit = Math.min(1, 0.42 * Math.min(1, gfx.lightAt(lightAt.set(p[0] + n[0] * 0.3, p[1] + n[1] * 0.3, p[2] + n[2] * 0.3))) + (inSun ? 0.58 : 0));
  let [r, g, b] = DUST[cls];
  if (box && cls !== 'metal' && cls !== 'glass') { // tinted by what was hit: red brick dust, yellow sand, white snow
    const kind = box.ground ? box.under?.kind || MAP.groundKind : box.kind;
    col.setHex(kind === 'snow' ? 0xf2f6fa : kind === 'grass' ? 0x5a4a34 : box.ground ? (box.under?.color ?? 0xb0a48c) : box.color ?? 0xb0a48c);
    r = r * 0.5 + col.r * 0.4; g = g * 0.5 + col.g * 0.4; b = b * 0.5 + col.b * 0.4;
  }
  r *= lit; g *= lit; b *= lit;
  // the bullet's way back off the surface, like a ball off a wall
  const dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2], rx = d[0] - 2 * dn * n[0], ry = d[1] - 2 * dn * n[1], rz = d[2] - 2 * dn * n[2];
  const x = p[0] + n[0] * 0.02, y = p[1] + n[1] * 0.02, z = p[2] + n[2] * 0.02;
  const floor = n[1] > 0.7 ? p[1] + 0.01 : -1e9;
  const out = (spread, speed, mix) => [(n[0] * (1 - mix) + rx * mix + (rnd() - 0.5) * spread) * speed, (n[1] * (1 - mix) + ry * mix + (rnd() - 0.5) * spread) * speed, (n[2] * (1 - mix) + rz * mix + (rnd() - 0.5) * spread) * speed];
  const few = SMALL ? 0.6 : 1;
  if (cls === 'metal') {
    for (let i = 0; i < 7 * few * power; i++) { const v = out(1.1, 4 + rnd() * 7, 0.6); addBit(2, x, y, z, v[0], v[1], v[2], 1, 0.72 + rnd() * 0.2, 0.3, 1, 0.035, 0.012, 0.12 + rnd() * 0.22, 9, 1.5); }
    addBit(2, x, y, z, 0, 0, 0, 1, 0.85, 0.55, 0.9, 0.22, 0.05, 0.07, 0, 0);
    addBit(0, x, y, z, n[0] * 0.3, n[1] * 0.3 + 0.2, n[2] * 0.3, 0.55 * lit, 0.55 * lit, 0.57 * lit, 0.25, 0.06, 0.3, 0.45, 0, 2);
    return;
  }
  const soft = cls === 'soft', puffs = soft ? 4 : 3;
  for (let i = 0; i < puffs; i++) {
    const v = out(0.7, (soft ? 1.6 : 1.1) * (0.5 + rnd()) * power, 0.25);
    if (soft) v[1] += 0.9; // sand and snow jump up in a little fountain
    const big = (0.26 + rnd() * 0.22) * (soft ? 1.25 : 1) * power;
    addBit(0, x, y, z, v[0], v[1], v[2], r, g, b, cls === 'glass' ? 0.2 : 0.46, 0.05, big, 0.45 + rnd() * 0.45, soft ? 1.2 : -0.15, 3.2);
  }
  const chips = Math.round((cls === 'wood' ? 6 : cls === 'glass' ? 7 : 4) * few * power);
  for (let i = 0; i < chips; i++) {
    const v = out(1.0, 1.5 + rnd() * 3.2, 0.35); v[1] += 1;
    const c = cls === 'wood' ? 1.1 + rnd() * 0.25 : cls === 'glass' ? 1.3 : 0.7 + rnd() * 0.4, s = 0.008 + rnd() * 0.012;
    addBit(1, x, y, z, v[0], v[1], v[2], Math.min(1, r * c), Math.min(1, g * c), Math.min(1, b * c), 1, s, s, 0.45 + rnd() * 0.5, 12, 0.6, floor);
  }
  if (cls === 'stone' && rnd() < 0.3) addBit(2, x, y, z, 0, 0, 0, 1, 0.8, 0.5, 0.7, 0.14, 0.04, 0.05, 0, 0); // now and then a spark off stone
}

// ---------- tracers: one batch of line segments ----------
const TRACERS = 40;
const trPos = new Float32Array(TRACERS * 6), trCol = new Float32Array(TRACERS * 8);
const tr = Array.from({ length: TRACERS }, () => ({ t: 0, max: 0, len: 0, whole: false, from: new THREE.Vector3(), dir: new THREE.Vector3(), c: [1, 1, 1] }));
const trGeo = new THREE.BufferGeometry();
trGeo.setAttribute('position', dyn(trPos, 3));
trGeo.setAttribute('color', dyn(trCol, 4));
const trails = new THREE.LineSegments(trGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
trails.frustumCulled = false; trails.renderOrder = 4;
trails.raycast = () => {};
scene.add(trails);
let trNext = 0, trAlive = 0;
const SPEED = 420, STREAK = 9; // metres a second, metres long
// whole: the line of a sniper shot hangs in the air and fades; otherwise a bright streak flies to the target
function addTracer(from, to, color, whole) {
  const i = trNext++ % TRACERS, q = tr[i];
  if (q.t <= 0) trAlive++;
  q.from.copy(from); q.dir.subVectors(to, from); q.len = q.dir.length(); q.dir.multiplyScalar(1 / Math.max(q.len, 1e-4));
  q.whole = whole; q.max = q.t = whole ? 0.25 : (q.len + STREAK) / SPEED;
  col.setHex(color); q.c = [col.r, col.g, col.b];
}
function stepTracers(dt) {
  if (!trAlive) return;
  for (let i = 0; i < TRACERS; i++) {
    const q = tr[i];
    if (q.t <= 0) continue;
    q.t -= dt;
    let a = 0, b = 0, alpha = 0;
    if (q.t <= 0) trAlive--;
    else if (q.whole) { b = q.len; alpha = 0.9 * q.t / q.max; }
    else { const head = (q.max - q.t) * SPEED; b = Math.min(q.len, head); a = Math.min(b, Math.max(0, head - STREAK)); alpha = 0.95; }
    for (let k = 0; k < 2; k++) {
      const s = k ? b : a, o = i * 6 + k * 3, c = i * 8 + k * 4;
      trPos[o] = q.from.x + q.dir.x * s; trPos[o + 1] = q.from.y + q.dir.y * s; trPos[o + 2] = q.from.z + q.dir.z * s;
      trCol[c] = q.c[0]; trCol[c + 1] = q.c[1]; trCol[c + 2] = q.c[2];
      trCol[c + 3] = q.whole ? alpha : k ? alpha : 0; // the streak fades towards its tail
    }
  }
  trGeo.attributes.position.needsUpdate = trGeo.attributes.color.needsUpdate = true;
}

// ---------- casings: one instanced batch, simple bouncing ----------
const CASES = SMALL ? 14 : 28;
const caseGeo = new THREE.CylinderGeometry(1, 1, 1, 6); caseGeo.rotateX(Math.PI / 2); // lies along z
const cases = new THREE.InstancedMesh(caseGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.8 }), CASES);
cases.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
cases.frustumCulled = false;
cases.raycast = () => {};
const cs = Array.from({ length: CASES }, () => ({ t: 0, wait: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), e: new THREE.Euler(), spin: new THREE.Vector3(), floor: 0, r: 0.005, l: 0.02, rest: false }));
const BRASS = new THREE.Color(0xb98a3c), RED = new THREE.Color(0xa8262a);
for (let i = 0; i < CASES; i++) { cases.setMatrixAt(i, mtx.makeScale(0, 0, 0)); cases.setColorAt(i, BRASS); }
scene.add(cases);
// [radius, length, seconds after the shot]: the pump and the bolt throw theirs out later
const CASE = { rifle: [0.0052, 0.034, 0], pistol: [0.0046, 0.018, 0], shotgun: [0.0095, 0.062, 0.34], sniper: [0.0062, 0.052, 0.5] };
let caseNext = 0, casesAlive = 0;
const caseQ = new THREE.Quaternion();
// p: where it leaves the gun; v: which way it is thrown
function addCase(w, p, v) {
  const K = CASE[w];
  if (!K) return;
  const i = caseNext++ % CASES, q = cs[i];
  if (q.t <= 0) casesAlive++;
  q.t = 3.2; q.wait = K[2]; q.p.copy(p); q.v.copy(v); q.r = K[0]; q.l = K[1]; q.rest = false;
  q.e.set(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28); q.spin.set((rnd() - 0.5) * 30, (rnd() - 0.5) * 30, (rnd() - 0.5) * 30);
  q.floor = p.y - traceWorld(solids, [p.x, p.y + 0.3, p.z], [0, -1, 0], 6).t + 0.3 + K[0];
  cases.setColorAt(i, w === 'shotgun' ? RED : BRASS); cases.instanceColor.needsUpdate = true;
}
function stepCases(dt) {
  if (!casesAlive) return;
  for (let i = 0; i < CASES; i++) {
    const q = cs[i];
    if (q.t <= 0) continue;
    if (q.wait > 0) { q.wait -= dt; continue; }
    q.t -= dt;
    if (q.t <= 0) { casesAlive--; cases.setMatrixAt(i, mtx.makeScale(0, 0, 0)); continue; }
    if (!q.rest) {
      q.v.y -= 14 * dt;
      q.p.addScaledVector(q.v, dt);
      q.e.x += q.spin.x * dt; q.e.y += q.spin.y * dt; q.e.z += q.spin.z * dt;
      if (q.p.y < q.floor) {
        q.p.y = q.floor;
        if (q.v.y > -1.2) { q.rest = true; q.e.x = 0; q.e.z = 0; } // lies down on its side
        q.v.y *= -0.38; q.v.x *= 0.55; q.v.z *= 0.55; q.spin.multiplyScalar(0.5);
      }
    }
    const k = Math.min(1, q.t / 0.3); // shrinks away at the end
    cases.setMatrixAt(i, mtx.compose(q.p, caseQ.setFromEuler(q.e), vecS.set(q.r * k, q.r * k, q.l * k)));
  }
  cases.instanceMatrix.needsUpdate = true;
}

// ---------- muzzle flashes ----------
// A burst of fire seen from the front (a star) and from the side (a tongue), drawn once on a canvas.
const flashTex = (() => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.globalCompositeOperation = 'lighter';
  const glow = (x, y, r, stops) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([o, s]) => gr.addColorStop(o, s)); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); };
  // front: uneven spikes around a white core
  glow(64, 64, 60, [[0, 'rgba(255,190,90,0.55)'], [0.5, 'rgba(255,120,30,0.16)'], [1, 'rgba(255,90,0,0)']]);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 6.2832 + rnd() * 0.5, len = 26 + rnd() * 34, w = 5 + rnd() * 6;
    const gr = g.createLinearGradient(64, 64, 64 + Math.cos(a) * len, 64 + Math.sin(a) * len);
    gr.addColorStop(0, 'rgba(255,235,170,0.9)'); gr.addColorStop(0.5, 'rgba(255,160,50,0.5)'); gr.addColorStop(1, 'rgba(255,100,10,0)');
    g.fillStyle = gr; g.beginPath();
    g.moveTo(64 + Math.cos(a + 1.57) * w, 64 + Math.sin(a + 1.57) * w); g.lineTo(64 + Math.cos(a) * len, 64 + Math.sin(a) * len); g.lineTo(64 + Math.cos(a - 1.57) * w, 64 + Math.sin(a - 1.57) * w);
    g.closePath(); g.fill();
  }
  glow(64, 64, 26, [[0, 'rgba(255,255,240,1)'], [0.45, 'rgba(255,225,150,0.75)'], [1, 'rgba(255,170,60,0)']]);
  // side: a tongue of fire leaving the barrel at the left edge
  for (let i = 0; i < 5; i++) {
    const y = 64 + (rnd() - 0.5) * 16, len = 60 + rnd() * 56, w = 10 + rnd() * 12;
    const gr = g.createLinearGradient(132, 0, 132 + len, 0);
    gr.addColorStop(0, 'rgba(255,240,190,0.85)'); gr.addColorStop(0.45, 'rgba(255,165,55,0.5)'); gr.addColorStop(1, 'rgba(255,95,10,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(132, y - w * 0.5); g.quadraticCurveTo(132 + len * 0.5, y - w, 132 + len, 64 + (y - 64) * 2.2); g.quadraticCurveTo(132 + len * 0.5, y + w, 132, y + w * 0.5); g.closePath(); g.fill();
  }
  glow(146, 64, 22, [[0, 'rgba(255,255,235,0.9)'], [1, 'rgba(255,190,90,0)']]);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const flashMat = () => new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
// The flash for a gun in the hand: sits at the muzzle, barrel along -z. size: metres across.
function buildFlash(size = 0.2) {
  const g = new THREE.Group(), mat = flashMat();
  const uvs = (geo, u0, u1) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, u0 + uv.getX(i) * (u1 - u0)); return geo; };
  const star = new THREE.Mesh(uvs(new THREE.PlaneGeometry(size, size), 0, 0.5), mat);
  star.position.z = -size * 0.12;
  g.add(star);
  for (const turn of [0, Math.PI / 2]) { // two crossed tongues along the barrel
    const geo = uvs(new THREE.PlaneGeometry(size * 1.5, size * 0.75), 0.5, 1);
    geo.translate(size * 0.75, 0, 0); geo.rotateY(Math.PI / 2); geo.rotateZ(turn);
    g.add(new THREE.Mesh(geo, mat));
  }
  g.traverse((o) => { o.frustumCulled = false; o.castShadow = false; o.raycast = () => {}; });
  g.userData.star = star;
  return g;
}
// a new look for every shot
function turnFlash(g, scale = 1) {
  g.rotation.z = rnd() * 6.2832;
  g.scale.set(scale * (0.8 + rnd() * 0.45), scale * (0.8 + rnd() * 0.45), scale * (0.7 + rnd() * 0.7));
}
// Other players' guns: a few flashes moved to whoever fired last
const farFlash = [0, 1, 2, 3, 4].map(() => { const g = buildFlash(0.34); g.visible = false; g.userData.t = 0; scene.add(g); return g; });
let farNext = 0;
const aimAt = new THREE.Vector3();
function flashAt(from, to) {
  if (camera.position.distanceToSquared(from) > 90 * 90) return;
  const g = farFlash[farNext++ % farFlash.length];
  aimAt.subVectors(to, from).normalize();
  g.position.copy(from).addScaledVector(aimAt, 0.75);
  g.lookAt(aimAt.add(g.position)); // a group looks along +z; the tongues are built along -z, so turn it round
  g.rotateY(Math.PI);
  g.rotateZ(rnd() * 6.2832);
  g.scale.setScalar(0.8 + rnd() * 0.5);
  g.visible = true; g.userData.t = 0.05;
}
function stepFlashes(dt) {
  for (const g of farFlash) if (g.visible && (g.userData.t -= dt) <= 0) g.visible = false;
}

// ---------- one bullet ----------
// from, to: where it flew.  opts.hit: what the player's own ray met ({ point, normal } on the drawn surface,
// or { body: true } for a person); without it the map's solids say what was hit.
const arr = [0, 0, 0], dirA = [0, 0, 0], tmpD = new THREE.Vector3();
function bulletMark(from, to, { hit = null, size = 0.15, power = 1 } = {}) {
  if (hit?.body) return;
  tmpD.subVectors(to, from);
  const len = tmpD.length();
  if (len < 1e-3) return;
  tmpD.multiplyScalar(1 / len);
  to.toArray(arr); tmpD.toArray(dirA);
  const s = surfaceAt(arr, dirA);
  if (!s && !hit) return; // flew off into the sky, or hit somebody
  const cls = s ? classOf(s.box) : 'stone';
  const n = hit ? hit.normal : s.n;
  // no hole on doors and lifts (they move) or on things drawn as something other than their box
  let room = size * (0.85 + rnd() * 0.3);
  if (s && (!fixed.has(s.box) || (shaped(s.box) && !s.box.glass))) room = 0;
  else if (s && Math.abs(n[0] * s.n[0] + n[1] * s.n[1] + n[2] * s.n[2]) > 0.98) room = roomOn(s.box, s.n, arr, room);
  if (s?.box.under) arr[1] += s.box.under.y ?? 0.005;
  if (room > 0.05) addHole(arr, n, cls, room);
  burst(arr, n, dirA, cls, s?.box, power);
}
// the two sides of something shot through
function pierceMark(at, d, entering) {
  at.toArray(arr); dirA[0] = entering ? d.x : -d.x; dirA[1] = entering ? d.y : -d.y; dirA[2] = entering ? d.z : -d.z;
  const s = surfaceAt(arr, dirA);
  if (!s) return;
  const cls = classOf(s.box);
  const room = fixed.has(s.box) && !shaped(s.box) ? roomOn(s.box, s.n, arr, 0.13) : 0;
  if (room > 0.05) addHole(arr, s.n, cls, room);
  burst(arr, s.n, entering ? dirA : s.n, cls, s.box, entering ? 0.7 : 1);
}

// ---------- blood ----------
// A blade or a bullet went into a body at p, moving along d. power: 1 a knife slash, more for a thrust
// or a blow in the back, less for a bullet. Mist and drops burst out of the wound, mostly back at whoever
// struck and to the sides; a knife also leaves a stain on the floor under the victim and on a wall close behind them.
const stains = []; // waiting for the drops to land: { t, p, d, size }
function blood(p, d, power = 1, stain = false) {
  if (camera.position.distanceToSquared(vecP.set(p[0], p[1], p[2])) > (SMALL ? 40 * 40 : 60 * 60)) return;
  const lit = 0.35 + 0.65 * Math.min(1, gfx.lightAt(lightAt.set(p[0], p[1], p[2])));
  const down = traceWorld(solids, p, [0, -1, 0], 3).t, floor = down < 3 ? p[1] - down + 0.012 : -1e9;
  const few = SMALL ? 0.6 : 1;
  for (let i = 0; i < Math.round(4 * Math.min(2, power)); i++) { // a red haze that hangs for a moment
    const k = i > 2 ? 0.8 : -(0.2 + rnd() * 0.7), s = (0.34 + rnd() * 0.26) * Math.min(1.6, 0.55 + power * 0.45);
    addBit(0, p[0], p[1], p[2], d[0] * k + (rnd() - 0.5) * 0.9, d[1] * k + 0.3 + (rnd() - 0.5) * 0.6, d[2] * k + (rnd() - 0.5) * 0.9, 0.62 * lit, 0.02 * lit, 0.03 * lit, 0.85, 0.08, s, 0.4 + rnd() * 0.35, 0.8, 3.2);
  }
  const drops = Math.round(18 * few * Math.min(2.2, power));
  for (let i = 0; i < drops; i++) { // most of it bursts back out of the wound and to the sides, where it can be seen; some follows the blade
    const k = rnd() < 0.3 ? 1.2 + rnd() * 2.2 : -(0.3 + rnd() * 1.6), s = (0.022 + rnd() * 0.034) * Math.min(1.3, 0.75 + power * 0.25);
    const c = (0.5 + rnd() * 0.22) * lit;
    addBit(1, p[0], p[1], p[2], d[0] * k + (rnd() - 0.5) * 3, d[1] * k + 0.4 + rnd() * 2.2, d[2] * k + (rnd() - 0.5) * 3, c, 0.03 * lit, 0.035 * lit, 1, s, s * 0.8, 0.7 + rnd() * 0.6, 11, 0.5, floor);
  }
  if (!stain) return;
  const size = (0.6 + rnd() * 0.25) * Math.min(1.6, 0.7 + power * 0.3);
  if (down < 3) stains.push({ t: 0.12 + Math.sqrt(down / 5), p: [p[0] + d[0] * 0.25, p[1] - down, p[2] + d[2] * 0.25], d: [0, -1, 0], size });
  const flat = Math.hypot(d[0], d[2]);
  if (flat > 0.3) { // a wall within arm's reach behind the victim is splashed too
    const w = [d[0] / flat, 0, d[2] / flat], far = traceWorld(solids, p, w, 1.9).t;
    if (far < 1.9) stains.push({ t: 0.1, p: [p[0] + w[0] * far, p[1] + (rnd() - 0.5) * 0.25, p[2] + w[2] * far], d: w, size: size * 1.15 });
  }
}
function stepStains(dt) {
  for (let i = stains.length - 1; i >= 0; i--) {
    const q = stains[i];
    if ((q.t -= dt) > 0) continue;
    stains.splice(i, 1);
    const s = surfaceAt(q.p, q.d);
    if (!s || !fixed.has(s.box) || shaped(s.box) || s.box.glass) continue; // nothing to stain: a door, a car, a window
    const room = roomOn(s.box, s.n, q.p, q.size);
    if (s.box.under) q.p[1] += s.box.under.y ?? 0.005;
    if (room > 0.14) addHole(q.p, s.n, 'blood', room);
  }
}

function stepMarks(dt) {
  bitMat.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360));
  stepBits(dt); stepTracers(dt); stepCases(dt); stepFlashes(dt); stepStains(dt);
}
// the map is being left: nothing stays behind
function clearMarks() {
  mtx.makeScale(0, 0, 0);
  for (let i = 0; i < HOLES; i++) holes.setMatrixAt(i, mtx);
  holes.instanceMatrix.needsUpdate = true;
  stains.length = 0;
}

export { blood, bulletMark, pierceMark, addTracer, addCase, buildFlash, turnFlash, flashAt, stepMarks, clearMarks, surfaceAt, classOf };
