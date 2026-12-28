// Pickups on the map, and what tells the player what just happened: hit marker, kill feed, messages, sounds.
import * as THREE from 'three';
import { MAP, POWERUPS, WEAPONS, VEST } from '../map.js';
import { IS_TOUCH } from '../touch.js';
import { ZONE_NAME } from '../ballistics.js';
import { say, cry, announce, myKill, myDeath, sting } from '../audio.js';
import { createDamage } from '../damage.js';
import { remoteGun } from '../models.js';
import { shared } from './state.js';
import { me } from './player.js';
import { $, ui, myChar } from './ui.js';
import { scene } from './scene.js';
import { glowMat } from './world.js';
import { boxM } from './viewmodel.js';
import { remotes, TEAM_CSS, auraTex } from './remotes.js';
import './effects.js'; // loaded first

// ================= Pickups =================
// Guns and boosts: the thing itself turning over a glowing ring on the floor
function itemModel(g, pk) {
  const color = pk.type === 'gun' ? (pk.w === 'rpg' ? 0xff7a2a : 0xe8e2d0) : pk.type === 'mega' ? 0x38bdf8 : pk.type === 'armor' ? VEST.color : POWERUPS[pk.type].color;
  const mat = glowMat(color, 1.5);
  const m = (geo, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); g.add(o); return o; };
  if (pk.type === 'gun') {
    const gun = remoteGun(pk.w), box3 = new THREE.Box3().setFromObject(gun), c = box3.getCenter(new THREE.Vector3());
    gun.position.sub(c);
    const tilt = new THREE.Group(); tilt.add(gun); tilt.rotation.x = -0.35; tilt.scale.setScalar(1.3);
    g.add(tilt);
  } else if (pk.type === 'armor') { // a vest with a helmet over it, in their own colours
    const cloth = new THREE.MeshStandardMaterial({ color: 0x4b5a34, roughness: 0.85, emissive: 0x1c2412 });
    const plate = new THREE.MeshStandardMaterial({ color: 0x2f3524, roughness: 0.6, emissive: 0x10140a });
    const steel = new THREE.MeshStandardMaterial({ color: 0x5d6b45, roughness: 0.45, metalness: 0.3, emissive: 0x1c2412 });
    const add = (geo, mt, x, y, z) => { const o = new THREE.Mesh(geo, mt); o.position.set(x, y, z); g.add(o); return o; };
    const body = add(new THREE.CylinderGeometry(0.3, 0.22, 0.46, 14), cloth, 0, -0.22, 0); body.scale.z = 0.5;
    add(new THREE.BoxGeometry(0.3, 0.26, 0.05), plate, 0, -0.2, 0.15); add(new THREE.BoxGeometry(0.3, 0.3, 0.05), plate, 0, -0.2, -0.15);
    for (const s of [-1, 1]) { const strap = add(new THREE.TorusGeometry(0.1, 0.035, 6, 12, Math.PI), cloth, s * 0.15, 0.0, 0); strap.rotation.y = Math.PI / 2; }
    for (const s of [-1, 0, 1]) add(new THREE.BoxGeometry(0.08, 0.12, 0.05), plate, s * 0.11, -0.36, 0.17); // pouches
    const dome = add(new THREE.SphereGeometry(0.2, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), steel, 0.06, 0.3, 0); dome.scale.set(1, 0.95, 1.12); dome.rotation.z = -0.3;
    const rim = add(new THREE.TorusGeometry(0.2, 0.022, 6, 20), steel, 0.05, 0.27, 0); rim.rotation.set(Math.PI / 2, -0.3, 0); rim.scale.y = 1.12;
  } else if (pk.type === 'quad') { // a spiked crystal
    m(new THREE.OctahedronGeometry(0.34));
    m(new THREE.OctahedronGeometry(0.2), 0, 0.42); m(new THREE.OctahedronGeometry(0.2), 0, -0.42);
  } else if (pk.type === 'haste') { // a lightning bolt
    const sh = new THREE.Shape([[0.1, 0.5], [-0.24, -0.04], [-0.02, -0.04], [-0.12, -0.5], [0.24, 0.08], [0.02, 0.08]].map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false }); geo.translate(0, 0, -0.05);
    m(geo);
  } else if (pk.type === 'jump') { // a spring with an arrow on top
    const pts = []; for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI * 7; pts.push(new THREE.Vector3(Math.cos(a) * 0.2, -0.4 + i / 60 * 0.5, Math.sin(a) * 0.2)); }
    m(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.035, 6));
    m(new THREE.ConeGeometry(0.26, 0.34, 4), 0, 0.34);
  } else if (pk.type === 'invis') { // an empty ring
    m(new THREE.TorusGeometry(0.3, 0.06, 10, 32));
    const ghost = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, depthWrite: false }));
    g.add(ghost);
  } else if (pk.type === 'shield') { // a shield
    const sh = new THREE.Shape([[-0.32, 0.4], [0.32, 0.4], [0.32, -0.02], [0, -0.46], [-0.32, -0.02]].map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false }); geo.translate(0, 0, -0.05);
    m(geo);
  } else { // mega health: a big cross
    m(new THREE.BoxGeometry(0.72, 0.24, 0.24)); m(new THREE.BoxGeometry(0.24, 0.72, 0.24));
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: pk.type === 'gun' ? 0.3 : 0.6 }));
  halo.scale.setScalar(pk.type === 'gun' ? 1.6 : 2.1);
  g.add(halo);
  // the place stays marked while the thing is away
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(pk.p[0], pk.p[1] + 0.03, pk.p[2]);
  scene.add(ring);
}
const pickupMeshes = MAP.pickups.map((pk) => {
  const g = new THREE.Group();
  if (pk.type === 'ammo') {
    g.add(boxM(0.7, 0.4, 0.45, new THREE.MeshStandardMaterial({ color: 0x3d4f2a, roughness: 0.7 })));
    g.add(boxM(0.72, 0.08, 0.47, new THREE.MeshStandardMaterial({ color: 0xe0b020, emissive: 0x6a4a00 })));
  } else if (pk.type === 'med') {
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 });
    const red = new THREE.MeshStandardMaterial({ color: 0xe11d2a, emissive: 0x700000 });
    g.add(boxM(0.55, 0.4, 0.4, white), boxM(0.3, 0.1, 0.42, red), boxM(0.1, 0.3, 0.42, red));
  } else itemModel(g, pk);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const lift = pk.type === 'ammo' || pk.type === 'med' ? 0.5 : 0.95;
  g.position.set(pk.p[0], pk.p[1] + lift, pk.p[2]);
  g.userData.base = pk.p[1] + lift;
  scene.add(g);
  return g;
});
function animatePickups(now) {
  for (const [i, g] of pickupMeshes.entries()) {
    g.rotation.y = now / 900 + i;
    g.position.y = g.userData.base + Math.sin(now / 400 + i) * 0.08;
  }
}
let toastTimer = null;
function toast(text) {
  ui.toast.textContent = text;
  ui.toast.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.style.opacity = 0; }, 1600);
}

const damage = createDamage($('dmg-out'), $('dmg-in'));
shared.hitTimer = 0; shared.zoneTimer = 0; shared.spreadNow = 0; shared.gapShown = -1;
function showHitmarker(head, zone) {
  ui.hit.classList.toggle('head', head);
  if (ZONE_NAME[zone]) { ui.zone.textContent = ZONE_NAME[zone]; ui.zone.classList.toggle('head', !!head); ui.zone.style.transition = 'none'; ui.zone.style.opacity = 0.95; shared.zoneTimer = 0.45; }
  ui.hit.style.transition = 'none';
  ui.hit.style.opacity = 1;
  shared.hitTimer = 0.12;
}
// A line in the corner. Kills stay longer than notes and are told apart at a glance:
// cls 'won' is my kill, 'lost' my death
function killfeed(html, cls = '') {
  const el = document.createElement('div');
  el.className = `kf ${cls}`;
  el.innerHTML = html;
  ui.feed.prepend(el);
  setTimeout(() => el.remove(), cls ? 8000 : 5000);
  while (ui.feed.children.length > (IS_TOUCH ? 4 : 6)) ui.feed.lastChild.remove();
}
// Who killed whom and how: the weapon's silhouette, then marks for a head shot, a shot through a wall, a knife in the back
const KF_HEAD = '<svg class="how" viewBox="0 0 16 16" aria-label="в голову"><title>В голову</title><circle cx="8" cy="8" r="4.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 0v5M8 11v5M0 8h5M11 8h5" stroke="currentColor" stroke-width="1.6"/></svg>';
const KF_WALL = '<svg class="how wall" viewBox="0 0 16 16" aria-label="сквозь стену"><title>Сквозь стену</title><path d="M5 1h3v14H5z" fill="currentColor"/><path d="M0 8h16M12 5l4 3-4 3" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
function killLine(m) {
  const cls = m.killer === me.id && m.victim !== me.id ? 'won' : m.victim === me.id ? 'lost' : 'k';
  if (m.w === 'train') return killfeed(`${nameOf(m.victim)}<span class="note">сбит поездом</span>`, cls);
  if (m.w === 'bomb') return killfeed(`${nameOf(m.victim)}<span class="note">погиб от взрыва бомбы</span>`, cls);
  const d = WEAPONS[m.w], icon = d ? `<i class="wi" style="--m:url(/ui/w-${m.w}.png)" title="${esc(d.name)}"></i>` : '';
  if (m.killer === m.victim) return killfeed(`${nameOf(m.victim)}${icon}<span class="note">подорвал себя</span>`, cls);
  const how = (m.wb ? KF_WALL : '') + (m.head ? (m.w === 'knife' ? '<span class="note back">в спину</span>' : KF_HEAD) : '');
  killfeed(`${nameOf(m.killer)}${icon}${how}${nameOf(m.victim)}`, cls);
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function nameOf(id) {
  if (id === me.id) return `<span class="me">${esc(shared.myName)}</span>`;
  const r = remotes.get(id);
  if (shared.teamMode && r && r.team !== undefined) return `<span style="color:${TEAM_CSS[r.team]}">${esc(r.name)}</span>`;
  return esc(r?.name ?? '???');
}
const posOf = (id) => {
  if (id === me.id) return [me.pos.x, me.pos.y + 1, me.pos.z];
  const r = remotes.get(id);
  return r ? [r.group.position.x, r.group.position.y + 1, r.group.position.z] : null;
};

// ---- Voices and the announcer: who speaks, and what a kill or the end of a round sounds like ----
const whoOf = (id) => ({ id, skin: id === me.id ? (myChar().f ? 'f' : 'm') : remotes.get(id)?.skin || 'm' });
shared.firstBlood = false; // armed when a round starts in front of us
function killSound(m) {
  const own = m.killer === m.victim, vp = posOf(m.victim);
  if (m.victim === me.id) { cry(whoOf(me.id), 'death'); myDeath(); }
  else if (vp) cry(whoOf(m.victim), 'death', { at: vp });
  if (shared.firstBlood && !own) { shared.firstBlood = false; announce('firstblood'); }
  if (own) return;
  if (m.killer === me.id) { myKill(m.head); say(whoOf(me.id), 'kill', { chance: 0.4 }); }
  else { const kp = posOf(m.killer); if (kp) say(whoOf(m.killer), 'kill', { at: kp, chance: 0.5 }); }
}
function endSound(m) {
  const draw = m.winner === -1 || m.winner == null;
  const won = !draw && (m.sc ? me.team === m.winner : m.winner === me.id);
  sting(won || draw ? 'victory' : 'defeat');
  announce(draw ? 'draw' : won ? 'victory' : 'defeat');
}

export { pickupMeshes, animatePickups, toast, damage, showHitmarker, killfeed, killLine, esc, nameOf, posOf, whoOf, killSound, endSound };
