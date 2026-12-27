// The weapons in the player's hands (built in models.js).
import * as THREE from 'three';
import { WEAPON_ORDER } from '../map.js';
import { IS_TOUCH } from '../touch.js';
import { MAT, box, buildViewmodel, loadGunModels, dressGun } from '../models.js';
import { SKINNED } from '../weapon-skins.js';
import { late } from './state.js';
import { choice } from './ui.js';
import { stage } from './boot.js';
import { LOW, camera } from './scene.js';
import { buildFlash } from './marks.js';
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
// The finishes picked in the menu, on the weapons in my own hands
function dressMine() { for (const w of SKINNED) if (viewmodels[w]) dressGun(viewmodels[w], w, choice.wsk[w]); }
dressMine();
Object.assign(late, { dressMine });
const flash = buildFlash(0.3);
flash.visible = false;
const flashLight = new THREE.PointLight(0xffb347, 0, 8);
flashLight.position.set(0.15, -0.1, -1.1); // ahead of the muzzle: lights the room, not the gun in the hand
camera.add(flashLight);

export { boxM, viewmodels, flash, flashLight };
