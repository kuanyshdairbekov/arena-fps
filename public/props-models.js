// Draws the modelled props a map lists in MAP.models (see map-models.js): one instanced mesh per
// kind of prop. They load after the game has started and appear when ready; what you bump into is
// already there as invisible boxes.
import * as THREE from 'three';

export async function loadModelProps(scene, models, { low = false } = {}) {
  if (!models?.length) return;
  let loader;
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    loader = new GLTFLoader();
  } catch (e) { console.warn('prop models', e); return; }
  const byName = new Map();
  for (const m of models) { if (!byName.has(m.name)) byName.set(m.name, []); byName.get(m.name).push(m); }
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  await Promise.all([...byName].map(async ([name, list]) => {
    try {
      const { scene: file } = await loader.loadAsync(`/models/props/${name}${low ? '-low' : ''}.glb`);
      const src = file.getObjectByName('prop');
      if (!src?.isMesh) throw new Error(`${name}.glb: no mesh prop`);
      const geo = src.geometry, mat = src.material;
      geo.computeBoundingBox();
      const size = geo.boundingBox.getSize(new THREE.Vector3());
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, i) => {
        q.setFromAxisAngle(up, m.turn * Math.PI / 2);
        M.compose(p.set(m.x, m.y, m.z), q, s.set(m.w / size.x, m.h / size.y, m.d / size.z));
        mesh.setMatrixAt(i, M);
      });
      mesh.name = `prop:${name}`;
      mesh.castShadow = !low; mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
    } catch (e) { console.warn('prop model', name, e); }
  }));
}
