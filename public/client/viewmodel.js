// The weapons in the player's hands (built in models.js).
import * as THREE from 'three';
import { WEAPON_ORDER } from '../map.js';
import { IS_TOUCH } from '../touch.js';
import { MAT, box, buildViewmodel, loadGunModels } from '../models.js';
import { stage } from './boot.js';
import { LOW, camera } from './scene.js';
import './world.js'; // loaded first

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

export { boxM, viewmodels, flash, flashLight };
