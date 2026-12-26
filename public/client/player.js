// The player on this device: where they are, what they hold, which keys are down.
import * as THREE from 'three';
import { MAP, PLAYER, WEAPONS, WEAPON_ORDER } from '../map.js';
import { binds } from '../keybinds.js';
import { shared } from './state.js';
import './boot.js'; // loaded first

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
  lastFire: 0, recoil: 0, heat: 0, heatAt: 0, heatW: null, shotN: 0, punch: [0, 0], sw: null, swings: 0, throwAnim: 0, team: null, landed: 0, sprinting: false, fired: false,
  jumpQueued: false,
  pace: 1, crouch: false, crouchToggle: false, eyeH: PLAYER.eye,
  nadeAiming: false, quickFrom: null,
  fx: {},     // boosts: name -> the moment (performance.now) it runs out
  has: null,  // on maps with guns lying around, and in a weapon race: what I hold (null: everything)
  lv: 0, lk: 0, raceSeq: -1, // weapon race: my step of the ladder, kills on it, and the life I was last armed in
};
const LOADOUT = MAP.loadout || null;
const owns = (w) => !me.has || !!me.has[w];
const boosted = (k) => me.fx[k] > performance.now();
function refillAmmo() {
  for (const w of WEAPON_ORDER) {
    const d = WEAPONS[w];
    if (d.type === 'gun') { me.ammo[w] = d.mag; me.reserve[w] = d.reserve; }
  }
  me.nades = WEAPONS.grenade.count;
}
refillAmmo();

const keys = new Set(); // held keys and mouse buttons, by code ('KeyW', 'Mouse0')
const held = (action) => keys.has(binds[action]);
shared.mouseDown = false; shared.aiming = false; shared.scoreboardOpen = false; shared.playing = false;
shared.semiLatch = false; // semi-auto weapons fire once per click

export { me, LOADOUT, owns, boosted, refillAmmo, keys, held };
