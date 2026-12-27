// Shadows that cost no more than before but look closer to the real thing.
//
// - The sun's shadow map used to be stretched over the whole map, so one point of it covered
//   6 cm on a computer and 13 cm on a phone, and every shadow edge was a soft smear. Now the same
//   map covers only the ground around the player and is 2-3 times as fine. Further away the
//   shadows come from a second picture of the whole map, drawn once while the game loads and
//   only read (four points of it) where the near one ends, so the far houses keep their shadows.
// - Furniture, crates and sandbags get a soft dark patch where they meet the floor, drawn as one
//   batch. Before, they had it only on "High" (ambient occlusion), and on phones props throw no
//   sun shadow at all, so they seemed to hover.
import * as THREE from 'three';

// ---------- the sun ----------
const FAR_GLSL = /* glsl */`
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  uniform sampler2D uLookFar; uniform mat4 uLookFarM; uniform vec4 uLookFarCfg; // on, points across, bias
  float lookFarTap(vec2 uv, float z) { return step(z, unpackRGBAToDepth(texture2D(uLookFar, uv))); }
  // near the player: the fine map, as three.js reads it. Past its edge: the whole-map picture.
  float lookSunShadow(sampler2D map, vec2 size, float intensity, float bias, float radius, vec4 coord) {
    vec3 c = coord.xyz / coord.w;
    float w = 1.0 - smoothstep(0.84, 0.98, max(abs(c.x - 0.5), abs(c.y - 0.5)) * 2.0);
    float s = 1.0;
    if (w > 0.0) s = getShadow(map, size, 1.0, bias, radius, coord);
    if (w < 1.0 && uLookFarCfg.x > 0.5) {
      vec4 f = uLookFarM * vec4(c, 1.0);
      float far = 1.0;
      if (f.x > 0.0 && f.x < 1.0 && f.y > 0.0 && f.y < 1.0 && f.z < 1.0) {
        float z = f.z + uLookFarCfg.z, d = 1.0 / uLookFarCfg.y;
        vec2 t = f.xy * uLookFarCfg.y - 0.5, i = floor(t), g = t - i, u = (i + 0.5) * d;
        far = mix(mix(lookFarTap(u, z), lookFarTap(u + vec2(d, 0.0), z), g.x), mix(lookFarTap(u + vec2(0.0, d), z), lookFarTap(u + d, z), g.x), g.y);
      }
      s = mix(far, s, w);
    }
    return mix(1.0, s, intensity);
  }
#endif`;
let patched = false;
function patchChunks() {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk, call = 'getShadow( directionalShadowMap[ i ]';
  if (!C.lights_fragment_begin.includes(call)) { console.warn('sun shadow: three.js changed, far shadows are off'); return; }
  C.shadowmap_pars_fragment += FAR_GLSL;
  C.lights_fragment_begin = C.lights_fragment_begin.replace(call, 'lookSunShadow( directionalShadowMap[ i ]');
}

// sun: the DirectionalLight, standing where the map wants it. uniforms: look.js's shared uniforms.
// size: points across the near map, radius: metres it reaches around its centre.
// whole: { left, right, top, bottom, near, far } of a shadow camera that sees the whole map.
export function initSunShadow(renderer, scene, sun, uniforms, { size, radius, whole, farSize = 2048 }) {
  patchChunks();
  const HOME = sun.target.position.clone(), OFF = sun.position.clone().sub(HOME); // target to sun, as the map set it
  const DIST = 150, DEPTH = 260;
  const dir = OFF.clone().normalize();
  const ax = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize(), ay = new THREE.Vector3().crossVectors(dir, ax);
  const bias = sun.shadow.bias * (whole.far - whole.near); // the map's bias, in metres along the light
  const s = sun.shadow;
  const near = () => {
    s.mapSize.set(size, size);
    Object.assign(s.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 1, far: DEPTH });
    s.camera.updateProjectionMatrix();
    s.bias = bias / (DEPTH - 1);
  };
  near();
  const far = { map: null, matrix: new THREE.Matrix4() };
  const tiny = new THREE.WebGLRenderTarget(4, 4), away = new THREE.PerspectiveCamera(10, 1, 0.1, 0.2);
  away.position.set(0, 4000, 0); away.lookAt(0, 8000, 0); away.updateMatrixWorld();
  const centre = new THREE.Vector3(), fwd = new THREE.Vector3(), inv = new THREE.Matrix4();
  const place = (p, d) => {
    sun.target.position.copy(p); sun.position.copy(p).addScaledVector(dir, d);
    sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  };
  return {
    // Call on the frames in which the shadow map is redrawn, before rendering: centres the map a
    // little ahead of the eye, moved in whole points of the map so shadow edges do not crawl.
    aim(camera) {
      if (!sun.castShadow) return;
      camera.getWorldDirection(fwd); fwd.y = 0;
      if (fwd.lengthSq() > 1e-6) fwd.normalize();
      centre.setFromMatrixPosition(camera.matrixWorld).addScaledVector(fwd, radius * 0.5);
      const step = (2 * radius) / size, u = Math.round(centre.dot(ax) / step) * step, v = Math.round(centre.dot(ay) / step) * step, w = centre.dot(dir);
      centre.set(0, 0, 0).addScaledVector(ax, u).addScaledVector(ay, v).addScaledVector(dir, w);
      place(centre, DIST);
      s.updateMatrices(sun); // the same matrix the renderer is about to work out
      uniforms.uLookFarM.value.multiplyMatrices(far.matrix, inv.copy(s.matrix).invert());
    },
    // Draws the whole-map picture. `hide`: things that move (people, the gun in the hands) and
    // must not leave a shadow frozen on the ground. Costs about one frame; call while loading
    // and again when late scenery has arrived.
    capture(hide = []) {
      if (!sun.castShadow) return;
      const was = hide.map((o) => o.visible), keep = s.map;
      hide.forEach((o) => { o.visible = false; });
      s.map = far.map; s.mapSize.set(farSize, farSize);
      Object.assign(s.camera, whole); s.camera.updateProjectionMatrix();
      s.bias = bias / (whole.far - whole.near);
      place(HOME, OFF.length());
      const target = renderer.getRenderTarget(), auto = renderer.shadowMap.needsUpdate;
      renderer.shadowMap.needsUpdate = true;
      renderer.setRenderTarget(tiny); renderer.render(scene, away); renderer.setRenderTarget(target);
      renderer.shadowMap.needsUpdate = auto;
      far.map = s.map; far.matrix.copy(s.matrix);
      s.map = keep; near();
      hide.forEach((o, i) => { o.visible = was[i]; });
      uniforms.uLookFar.value = far.map.texture;
      uniforms.uLookFarCfg.value.set(1, farSize, (bias / (whole.far - whole.near)) * 1.5, 0);
    },
  };
}

// ---------- where things stand on the floor ----------
const MARGIN = 0.26; // metres the patch spreads past the thing's footprint
// items: [{ x, y, z, w, d, turn }] with y the underside, w and d the footprint, turn in quarter turns.
// A patch is drawn only where there is a floor right under the thing (the ground or the top of a
// box), and it stops at the edge of that floor.
export function buildContactShadows(scene, items, boxes, { strength = 0.38, reach = 46 } = {}) {
  const put = [];
  for (const it of items) {
    const c = Math.abs(Math.cos(it.turn * Math.PI / 2)), s = Math.abs(Math.sin(it.turn * Math.PI / 2));
    const hx = (it.w * c + it.d * s) / 2, hz = (it.w * s + it.d * c) / 2; // half the footprint along x and z
    const floor = boxes.find((b) => !b.tree && Math.abs(b.maxY - it.y) < 0.03 && b.minX <= it.x && b.maxX >= it.x && b.minZ <= it.z && b.maxZ >= it.z
      && (b.maxX - b.minX) * (b.maxZ - b.minZ) > it.w * it.d * 1.5);
    if (!floor) continue;
    // the part of the footprint plus margin that lies on this floor
    const x0 = Math.max(it.x - hx - MARGIN, floor.minX), x1 = Math.min(it.x + hx + MARGIN, floor.maxX);
    const z0 = Math.max(it.z - hz - MARGIN, floor.minZ), z1 = Math.min(it.z + hz + MARGIN, floor.maxZ);
    if (x1 - x0 < 0.1 || z1 - z0 < 0.1) continue;
    put.push({ x0, x1, z0, z1, y: it.y, cx: it.x, cz: it.z, hx, hz });
  }
  if (!put.length) return null;
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const rect = new THREE.InstancedBufferAttribute(new Float32Array(put.length * 4), 4); // footprint: centre x, z and half sizes
  geo.setAttribute('aRect', rect);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    uniforms: { uStrength: { value: strength }, uReach: { value: reach } },
    vertexShader: /* glsl */`attribute vec4 aRect; varying vec2 vAt; varying vec4 vRect; varying float vDist;
      void main() {
        vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vAt = p.xz; vRect = aRect; vDist = distance(p.xyz, cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: /* glsl */`uniform float uStrength; uniform float uReach; varying vec2 vAt; varying vec4 vRect; varying float vDist;
      void main() {
        float d = length(max(abs(vAt - vRect.xy) - vRect.zw, 0.0)) / ${MARGIN.toFixed(2)};
        float k = 1.0 - clamp(d, 0.0, 1.0);
        gl_FragColor = vec4(0.0, 0.0, 0.0, uStrength * k * k * (1.0 - smoothstep(uReach * 0.6, uReach, vDist)));
      }`,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, put.length);
  const M = new THREE.Matrix4();
  put.forEach((p, i) => {
    M.makeScale(p.x1 - p.x0, 1, p.z1 - p.z0).setPosition((p.x0 + p.x1) / 2, p.y + 0.012, (p.z0 + p.z1) / 2);
    mesh.setMatrixAt(i, M);
    rect.setXYZW(i, p.cx, p.cz, p.hx, p.hz);
  });
  mesh.name = 'contact-shadows';
  mesh.renderOrder = 2; // after the floor and its painted patches
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}
