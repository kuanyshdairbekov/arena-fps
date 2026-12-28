// The player on this device: where they are, what they hold, which keys are down.
import * as THREE from 'three';
import { MAP, PLAYER, WEAPONS, WEAPON_ORDER, NADES, NADE_KINDS } from '../map.js';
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
  ar: 0, hl: false, // the vest (what is left of it) and the helmet: found on the map or bought
  w: 'rifle', prevW: 'pistol',
  ammo: {}, reserve: {}, nades: 0, sm: 0, fl: 0, nk: 'he', // grenades: ordinary, smoke, flash, and which kind is in the hand
  reloading: false, reloadEnd: 0, switchEnd: 0,
  lastFire: 0, recoil: 0, heat: 0, heatAt: 0, heatW: null, shotN: 0, punch: [0, 0], sw: null, swings: 0, throwAnim: 0, team: null, landed: 0, fired: false,
  jumpQueued: false,
  pace: 1, crouch: false, crouchToggle: false, eyeH: PLAYER.eye,
  nadeAiming: false, quickFrom: null,
  fx: {},     // boosts: name -> the moment (performance.now) it runs out
  has: null,  // on maps with guns lying around, and in a weapon race: what I hold (null: everything)
  lv: 0, lk: 0, raceSeq: -1, // weapon race: my step of the ladder, kills on it, and the life I was last armed in
};
const LOADOUT = MAP.loadout || null;
// grenades are not in the list of what is held: they are counted (nadesAll)
const owns = (w) => !me.has || !!me.has[w] || w === 'grenade';
const boosted = (k) => me.fx[k] > performance.now();
function refillAmmo() {
  for (const w of WEAPON_ORDER) {
    const d = WEAPONS[w];
    if (d.type === 'gun') { me.ammo[w] = d.mag; me.reserve[w] = d.reserve; }
  }
  me.nades = WEAPONS.grenade.count; me.sm = NADES.smoke.count; me.fl = NADES.flash.count; me.nk = 'he';
}
// Grenades: how many of a kind are left, of all kinds, and the next kind that is not used up
const NADE_STOCK = { he: 'nades', smoke: 'sm', flash: 'fl' };
const nadesOf = (k = me.nk) => me[NADE_STOCK[k]] || 0;
const nadesAll = () => me.nades + me.sm + me.fl;
function nextNadeKind(step = 1) {
  const i = NADE_KINDS.indexOf(me.nk);
  for (let n = step; n <= NADE_KINDS.length; n++) { const k = NADE_KINDS[(i + n) % NADE_KINDS.length]; if (nadesOf(k) > 0) { me.nk = k; return true; } }
  return false;
}
// the kind in the hand ran out: take the next one that is left
const keepNadeKind = () => nadesOf() > 0 || nextNadeKind();
refillAmmo();

const keys = new Set(); // held keys and mouse buttons, by code ('KeyW', 'Mouse0')
const held = (action) => keys.has(binds[action]);
shared.mouseDown = false; shared.aiming = false; shared.scoreboardOpen = false; shared.playing = false;
shared.semiLatch = false; // semi-auto weapons fire once per click

export { me, LOADOUT, owns, boosted, refillAmmo, keys, held, NADE_STOCK, nadesOf, nadesAll, nextNadeKind, keepNadeKind };
