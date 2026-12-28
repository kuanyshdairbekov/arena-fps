// «Бомба» on this device: the two points on the map, the bomb itself, the round's messages,
// setting the bomb and taking it apart, and watching teammates after dying.
import * as THREE from 'three';
import { MAP, BOMB, BOMB_SITES, SITE_NAME, siteAt, siteR } from '../map.js';
import { traceWorld } from '../ballistics.js';
import { play } from '../audio.js';
import { binds, keyName } from '../keybinds.js';
import { touch, IS_TOUCH } from '../touch.js';
import { shared, late } from './state.js';
import { me } from './player.js';
import { ui, flashScreen } from './ui.js';
import { scene, camera } from './scene.js';
import { solids } from './world.js';
import { remotes, TEAM_CSS, TEAM_NAME } from './remotes.js';
import { blastFx } from './effects.js';
import { killfeed, nameOf, esc, toast } from './feedback.js';
import { MATCH, ECON, partOf } from '../economy.js';

const $ = (id) => document.getElementById(id);
const SITES = BOMB_SITES[MAP.id]?.sites || []; // the firing range has none
// What the server last said about the round (see server/bomb.js); times are in this page's clock
const bomb = shared.bomb = { on: false, ph: 'idle', n: 0, until: 0, c: 0, at: null, pl: false, site: -1, boomAt: 0, act: null, spec: 0 };
shared.frozen = false; // the sides stand at their bases: no walking, no shooting
shared.hold = false;   // nor while my hands are on the bomb

// ---------- what stands on the map ----------
const root = new THREE.Group();
root.visible = false;
scene.add(root);
function letter(text, color) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,14,20,0.7)'; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.fill();
  g.lineWidth = 8; g.strokeStyle = color; g.stroke();
  g.fillStyle = color; g.font = '700 76px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 70);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  // the same size on the screen from anywhere, and seen through walls: it shows the way
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, opacity: 0.85 }));
  s.scale.setScalar(0.065); s.renderOrder = 20;
  return s;
}
const rings = SITES.map((p, i) => {
  const mat = new THREE.MeshBasicMaterial({ color: 0xffa726, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(siteR(p) - 0.22, siteR(p), 56), mat);
  const fill = new THREE.Mesh(new THREE.CircleGeometry(siteR(p) - 0.22, 40), new THREE.MeshBasicMaterial({ color: 0xffa726, transparent: true, opacity: 0.07, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  for (const m of [ring, fill]) { m.rotation.x = -Math.PI / 2; m.position.set(p[0], p[1] + 0.04, p[2]); root.add(m); }
  const tag = letter(SITE_NAME[i], '#ffb74d');
  tag.position.set(p[0], p[1] + 3.2, p[2]);
  root.add(tag);
  return { mat, tag };
});
// The bomb: a case with sticks, a display and a lamp that blinks faster and faster
const body = new THREE.Group();
{
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.7, metalness: 0.3 });
  const red = new THREE.MeshStandardMaterial({ color: 0xa8281e, roughness: 0.8 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.28), dark); box.position.y = 0.05;
  body.add(box);
  for (let i = 0; i < 4; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.36, 10), red); s.rotation.z = Math.PI / 2; s.position.set(0, 0.135, -0.09 + i * 0.06); body.add(s); }
  const scr = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.1), new THREE.MeshBasicMaterial({ color: 0x143a1c })); scr.position.set(-0.08, 0.185, 0);
  const wire = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.008, 6, 14, Math.PI), new THREE.MeshStandardMaterial({ color: 0xe0c020 })); wire.position.set(0.1, 0.17, 0); wire.rotation.y = Math.PI / 2;
  body.add(scr, wire);
  body.traverse((m) => { if (m.isMesh) m.castShadow = true; });
}
const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2a1a }));
lamp.position.set(0.12, 0.2, 0.08);
const glow = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff3a22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9,
  map: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(0.3, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })() }));
glow.position.copy(lamp.position); glow.scale.setScalar(0.5);
body.add(lamp, glow);
body.visible = false;
root.add(body);
const beacon = letter('💣', '#ff6b5a'); // where the bomb is: lying, set, or on a teammate's back
beacon.visible = false;
root.add(beacon);

// ---------- messages ----------
let bannerTimer = 0;
function banner(html, ms = 4000) {
  ui.center.innerHTML = html;
  const shown = ui.center.innerHTML;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { if (ui.center.innerHTML === shown) ui.center.textContent = ''; }, ms);
}
const sub = (text) => `<br><span style="font-size:17px;opacity:.85">${text}</span>`;
const side = (t) => `<span style="color:${TEAM_CSS[t]}">${TEAM_NAME[t]}</span>`;
const GOAL = ['Заложите бомбу на точке A или B и не дайте её обезвредить', 'Не дайте заложить бомбу. Заложили: обезвредьте её'];
const WHY = { boom: 'бомба взорвалась', defuse: 'бомба обезврежена', time: 'время вышло', kill: 'соперники уничтожены' };
let nextBeep = 0, beepGap = 1000;

// The state of the round: { ph, n, ms, c, at, pl, site, boom } and, when a round has just ended, { win, why }
function onBomb(m) {
  const now = performance.now(), was = { ph: bomb.ph, c: bomb.c, pl: bomb.pl, on: bomb.on };
  Object.assign(bomb, { on: true, ph: m.ph, n: m.n, until: now + m.ms, c: m.c, at: m.at, pl: !!m.pl, site: m.site, boomAt: m.pl ? now + m.boom : 0 });
  shared.frozen = m.ph === 'freeze';
  root.visible = true;
  document.body.classList.add('bomb');
  if (m.ph !== 'live') bomb.act = null;
  if (m.ph === 'warm' && was.ph !== 'warm') banner(`Соперников нет${sub('Добавьте ботов в меню (раздел «Боты») или позовите друзей: раунды начнутся сами')}`, 9000);
  if (m.ph === 'freeze' && was.ph !== 'freeze') {
    bomb.spec = 0;
    const part = ['', 'первая половина', 'вторая половина', 'дополнительные раунды'][partOf(m.n)];
    const swapped = bomb.swapped, toSwap = m.n <= MATCH.half ? MATCH.half - m.n + 1 : 0;
    bomb.swapped = false;
    if (swapped) killfeed(`Смена сторон: теперь вы ${side(me.team)}`);
    if (me.team !== null) banner(`${swapped ? `<b style="color:#ffb74d">Смена сторон!</b> Теперь вы ${side(me.team)}${sub(`Раунд ${m.n}: так по правилам после половины матча, счёт сохранён`)}` : `Раунд ${m.n} · вы ${side(me.team)}`}${sub(`${part} · ${GOAL[me.team]}`)}${toSwap ? sub(toSwap === 1 ? 'После этого раунда стороны поменяются' : `До смены сторон раундов: ${toSwap}`) : ''}${m.c === me.id ? sub('<b style="color:#ffb74d">Бомба у вас</b>') : ''}${sub(`${IS_TOUCH ? '🛒' : keyName(binds.buy)}: магазин`)}`, 7000);
  }
  if (m.ph === 'live' && was.ph === 'freeze') { play('horn', { vol: 0.6 }); toast('Раунд начался'); if (shared.eco) shared.eco.openUntil = now + ECON.buyMs; }
  if (m.c === me.id && was.c !== me.id && m.ph === 'live') { play('gunpick', { vol: 0.9 }); toast('Бомба у вас'); }
  if (bomb.pl && !was.pl && was.on) {
    play('bomb_plant', { vol: 1 });
    nextBeep = now + 600;
    banner(`<span style="color:#ffb74d">Бомба заложена на точке ${SITE_NAME[m.site] ?? ''}</span>${sub(me.team === 1 ? 'Найдите её и обезвредьте' : 'Не подпускайте к ней спецназ')}`);
    if (m.by) killfeed(`${nameOf(m.by)}<span class="wpn">заложил бомбу</span>`);
  }
  if (!m.c && m.at && !m.pl && was.c && m.ph === 'live') { toast(me.team === 0 ? 'Бомба выпала: подберите её' : 'Бомба лежит на земле'); }
  if (m.win !== undefined) {
    const mine = me.team === m.win;
    play(m.why === 'defuse' ? 'bomb_defuse' : 'killding', { vol: 1 });
    if (m.why !== 'boom') play('horn', { vol: 0.5 });
    banner(`Раунд за командой «${side(m.win)}»${sub(WHY[m.why] || '')}${me.team !== null ? sub(mine ? 'Раунд выигран' : 'Раунд проигран') : ''}${m.nx === 'swap' ? sub('<b style="color:#ffb74d">Смена сторон</b>: деньги и оружие начинаются заново') : m.nx === 'ot' ? sub(`<b style="color:#ffb74d">${MATCH.half}:${MATCH.half}</b>: ещё по ${MATCH.otHalf} раунда за каждую сторону, у всех по $${ECON.otStart}`) : ''}`, BOMB.overMs);
    killfeed(`<span style="opacity:.9">Раунд ${m.n}: «${esc(TEAM_NAME[m.win])}», ${WHY[m.why] || ''}</span>`);
  }
}
// Somebody's hands are on the bomb: { id, k: 'plant' | 'defuse', ms }, or { id } when they let go
function onAct(m) {
  if (!m.k) { if (bomb.act?.id === m.id) bomb.act = null; return; }
  bomb.act = { id: m.id, kind: m.k, t0: performance.now(), ms: m.ms };
  const r = remotes.get(m.id), at = m.id === me.id ? null : r ? r.group.position.toArray() : null;
  play('bomb_arm', { at, vol: 0.9, maxDist: 35 });
}
// The bomb went off
function onBoom(m) {
  const p = m.p;
  blastFx(p);
  for (let i = 0; i < 6; i++) setTimeout(() => blastFx([p[0] + (Math.random() - 0.5) * 9, p[1] + Math.random() * 3, p[2] + (Math.random() - 0.5) * 9]), 60 + i * 90);
  play('explosion', { at: p, vol: 2, rate: 0.6, maxDist: 400 });
  const d = me.pos.distanceTo(new THREE.Vector3().fromArray(p));
  shared.shake = Math.max(shared.shake, Math.max(0.4, 2.4 - d / 14));
  flashScreen(ui.flash, Math.max(0.25, 0.9 - d / 40), 1.4);
}
// The match is over or left: nothing of the round stays on the screen
function bombOff() {
  Object.assign(bomb, { on: false, ph: 'idle', c: 0, at: null, pl: false, act: null, spec: 0 });
  shared.frozen = shared.hold = false;
  root.visible = false;
  document.body.classList.remove('bomb', 'can-bomb', 'spec');
}

// ---------- setting the bomb, taking it apart ----------
const mine = () => bomb.act?.id === me.id;
function canDo() {
  if (!bomb.on || bomb.ph !== 'live' || !me.alive) return null;
  if (me.team === 0 && bomb.c === me.id && !bomb.pl && me.onGround && siteAt(MAP.id, me.pos.toArray()) >= 0) return 'plant';
  if (me.team === 1 && bomb.pl && bomb.at && me.pos.distanceTo(new THREE.Vector3().fromArray(bomb.at)) < BOMB.reach - 0.15) return 'defuse';
  return null;
}
let holding = false;
// A key: held down until it is done. Returns false when there is nothing to do with the bomb here.
function useDown() {
  const k = canDo();
  if (!k) return false;
  holding = true;
  if (!mine()) late.sendMsg({ t: 'bomb', a: k });
  return true;
}
function useUp() {
  if (!holding) return;
  holding = false;
  late.sendMsg({ t: 'bomb', a: 'stop' });
}
// A button on the screen or a gamepad: one press starts it, another (or a step aside) stops it
function useTap() {
  if (mine()) { late.sendMsg({ t: 'bomb', a: 'stop' }); return true; }
  const k = canDo();
  if (!k) return false;
  late.sendMsg({ t: 'bomb', a: k });
  return true;
}

// ---------- watching after dying ----------
const head = new THREE.Vector3(), want = new THREE.Vector3(), fwd = new THREE.Vector3();
let specAt = new THREE.Vector3(), specOn = false, lastFire = false;
const watchable = () => [...remotes.entries()].filter(([id, r]) => r.alive && r.group.visible && r.buf.length && !String(id).startsWith('self'));
// Moves the camera behind a living teammate. Returns false when there is nobody to watch (or no need).
function specCam(dt, now) {
  const dead = bomb.on && me.id && !me.alive && bomb.ph !== 'warm' && !shared.endShown && (!me.killed || now - me.killed.at > 3500);
  let list = dead ? watchable() : [];
  const mates = list.filter(([, r]) => r.team === me.team);
  if (mates.length) list = mates;
  if (!list.length) { if (specOn) { specOn = false; document.body.classList.remove('spec'); } return false; }
  const fire = shared.mouseDown || touch.fire;
  let i = list.findIndex(([id]) => id === bomb.spec);
  if (i < 0) i = 0; else if (fire && !lastFire) i = (i + 1) % list.length; // the trigger: the next one
  lastFire = fire;
  const [id, r] = list[i];
  bomb.spec = id;
  const yaw = r.group.rotation.y, pitch = Math.max(-0.9, Math.min(0.9, r.pitch || 0)), cp = Math.cos(pitch);
  fwd.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
  head.copy(r.group.position); head.y += r.crouch ? 1.15 : 1.6;
  want.copy(fwd).multiplyScalar(-2.7); want.y += 0.55;
  const len = want.length(), d = want.clone().divideScalar(len);
  const room = Math.min(len, traceWorld(solids, head.toArray(), d.toArray(), len + 0.3, 0).t - 0.3);
  want.copy(head).addScaledVector(d, Math.max(0.25, room));
  if (!specOn) { specOn = true; specAt.copy(want); document.body.classList.add('spec'); }
  specAt.lerp(want, 1 - Math.exp(-12 * dt));
  camera.position.copy(specAt);
  camera.lookAt(head.addScaledVector(fwd, 6));
  const text = `Вы наблюдаете: ${r.name}${list.length > 1 ? ` · ${IS_TOUCH ? 'кнопка огня' : keyName(binds.fire)}: следующий` : ''}`;
  if ($('spec').textContent !== text) $('spec').textContent = text;
  return true;
}

// ---------- every frame ----------
const v = new THREE.Vector3();
function bombFrame(now, dt) {
  if (!bomb.on) return;
  const pulse = 0.5 + 0.5 * Math.sin(now / 420);
  rings.forEach((s, i) => {
    const hot = bomb.pl && bomb.site === i;
    s.mat.color.setHex(hot ? 0xff3d2e : 0xffa726);
    s.mat.opacity = (hot ? 0.6 : 0.35) + 0.25 * pulse;
    s.tag.material.opacity = bomb.pl && !hot ? 0.3 : 0.85;
  });
  // the bomb on the floor
  const lying = bomb.at && (bomb.pl || !bomb.c);
  body.visible = !!lying;
  if (lying) body.position.fromArray(bomb.at);
  let lit = false;
  if (bomb.pl && bomb.ph === 'live') {
    const left = bomb.boomAt - now;
    lit = nextBeep - now > beepGap * 0.5; // on for the first half of every beat
    if (now >= nextBeep && left > 0) {
      beepGap = Math.max(110, Math.min(1000, left / 40)); // once a second at first, a rattle at the end
      nextBeep = now + beepGap;
      play('bomb_beep', { at: bomb.at, vol: 1.1, maxDist: 70 });
    }
  } else if (lying) lit = Math.floor(now / 500) % 2 === 0;
  lamp.visible = glow.visible = lit;
  // the marker of the bomb: terrorists always know where theirs is; the others only once it is set
  const carrier = bomb.c && bomb.c !== me.id ? remotes.get(bomb.c) : null;
  const mark = bomb.pl ? bomb.at : me.team === 0 ? (lying ? bomb.at : carrier?.alive ? carrier.group.position.toArray() : null) : null;
  beacon.visible = !!mark;
  if (mark) beacon.position.set(mark[0], mark[1] + (lying ? 1.1 : 2.45), mark[2]);

  // what my hands can do here
  if (bomb.act && bomb.act.id === me.id && !me.alive) bomb.act = null;
  const k = canDo(), busy = mine();
  if (busy && IS_TOUCH && Math.hypot(touch.move.x, touch.move.y) > 0.6) late.sendMsg({ t: 'bomb', a: 'stop' }); // a step aside: let go
  if (holding && !busy && !k) holding = false;
  shared.hold = shared.frozen || busy || (holding && !!k);
  document.body.classList.toggle('can-bomb', !!k || busy);
  if (IS_TOUCH) { const b = $('t-use'), icon = k || busy ? '💣' : '🚪'; if (b && b.textContent !== icon) b.textContent = icon; }
  const hint = $('bombhint'), bar = $('actbar');
  const what = (k || bomb.act?.kind) === 'plant' ? 'заложить бомбу' : 'обезвредить бомбу';
  const text = busy ? (bomb.act.kind === 'plant' ? 'Закладываем бомбу…' : 'Обезвреживаем бомбу…')
    : k ? (IS_TOUCH ? `💣 нажмите, чтобы ${what}` : `Удерживайте ${keyName(binds.use)}, чтобы ${what}`)
      : bomb.ph === 'live' && me.alive && me.team === 0 && bomb.c === me.id && !bomb.pl ? 'Бомба у вас: несите её на точку A или B' : '';
  if (hint.textContent !== text) hint.textContent = text;
  hint.style.display = text && shared.playing ? 'block' : 'none';
  // the bar fills while the hands are on the bomb (anybody's: the other side sees how close it is, if it sees the bomb)
  const a = bomb.act, show = a && (a.id === me.id || bomb.spec === a.id);
  bar.style.display = show ? 'block' : 'none';
  if (show) bar.firstElementChild.style.width = `${Math.min(100, (now - a.t0) / a.ms * 100)}%`;
}
// The middle of the bar at the top of the screen: the clock and what is going on
function bombBar(fmt) {
  const now = performance.now();
  const left = Math.max(0, Math.ceil(((bomb.pl ? bomb.boomAt : bomb.until) - now) / 1000));
  const clock = bomb.ph === 'live' ? `<span class="time${bomb.pl || left <= 20 ? ' low' : ''}">${bomb.pl ? '💣 ' : ''}${fmt(left)}</span>`
    : `<span class="time">${bomb.ph === 'freeze' ? `старт ${left}` : bomb.ph === 'warm' ? 'разминка' : 'раунд окончен'}</span>`;
  return { clock };
}

export { bomb, onBomb, onAct, onBoom, bombOff, useDown, useUp, useTap, specCam, bombFrame, bombBar, SITES };
