// The connection to the game server: joining, reconnecting, and every message the server sends.
import * as THREE from 'three';
import { MAP, PLAYER, WEAPONS, WEAPON_ORDER, NET, POWERUPS, BOOST, VEST, GUN_RACE, raceNeed, MODE_NAME, teamsIn } from '../map.js';
import { SERVER_URL } from '../config.js';
import { room, joined as roomJoined, failed as roomFailed, inPublic, go as openRoom } from '../room.js';
import { play, say, cry, announce, cancelReload } from '../audio.js';
import { clipsReady, startReact } from '../soldier-anim.js';
import { swingKind } from '../knife.js';
import { readSnap } from '../snapshot.js';
import { shared, late } from './state.js';
import { me, LOADOUT, refillAmmo } from './player.js';
import { ui, choice, MAP_LABEL, syncSetup, myHands, flashScreen, pendingBots } from './ui.js';
import { LIFTS, setDoor, liftStart } from './world.js';
import { remotes, TEAM_CSS, TEAM_NAME, makeRemote, wearFinishes, endDeathCam, pushOn, sideOn, removeRemote } from './remotes.js';
import {
  tracer, puff, blastFx, rocketObjs, localRockets, addRocket, dropRocket, nadeObjs, localNades, addNade, dropNade,
  syncNades, addSmoke, clearSmokes, flashFx, blind,
} from './effects.js';
import { flashAt, addCase, blood } from './marks.js';
import { bomb, onBomb, onAct, onBoom, bombOff } from './bomb.js';
import { onEco, ecoOff } from './economy.js';
import { GUN_BEST } from '../economy.js';
import { onDrop, syncDrops, clearDrops } from './drops.js';
import { proof, takeXp } from './profile.js';
import { practiceHit, practiceKill, onDrill, practiceReset } from './practice.js';
import { radioHeard, radioOrder, radioReset } from './radio.js';
import { pickupMeshes, toast, damage, showHitmarker, killfeed, killLine, esc, nameOf, posOf, whoOf, killSound, endSound } from './feedback.js';

const shotEnd = new THREE.Vector3(), shotDir = new THREE.Vector3();

// ================= Networking =================
let movedBots = null;
let lastHit = null; // { id, at, t }: the last bullet that went into somebody
try { movedBots = JSON.parse(sessionStorage.getItem('arena-bots')); sessionStorage.removeItem('arena-bots'); } catch { /* storage is off */ }
let ws = null; shared.myName = ''; shared.lastSnap = []; let lastSend = 0; let rtt = 0; let lastPing = 0;
// A dropped connection: the page keeps trying to get back into the same match on its own.
// The server knows the player by this key, made up anew for every visit, and keeps the side and the score for a minute.
const netKey = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
const RETRY_FOR = 180000;  // a sleeping free server needs about a minute to start
const SILENT_MS = 7000;    // the server speaks many times a second: this long without a word means the line is dead
const TRY_MS = 20000;      // one attempt
let retry = null;          // while getting back: { at, n, timer }
let lastHeard = 0, tryTimer = 0;
let matchNote; // «Бомба»: how the match stands, signed by the server; shown to it when it has restarted
const roster = new Map(); // id -> what the server last said about a player (see 'snap')
let askedRoster = 0;

function serverUrl() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return new URLSearchParams(location.search).get('server') || SERVER_URL || `${proto}://${location.host}`;
}
// back: I was in this match already and the connection dropped
function connect(back = false) {
  if (!back) shared.myName = ui.name.value.trim().slice(0, 16) || 'Player';
  localStorage.setItem('arena-name', shared.myName);
  ui.status.textContent = '';
  if (!back) window.__load?.wait('Подключаемся к серверу', room.want === 'new' ? 'Создаём комнату' : room.want ? `Входим в комнату ${room.want}` : 'Входим в матч');
  const url = new URL(serverUrl());
  url.searchParams.set('mode', back ? shared.mode : choice.mode);
  url.searchParams.set('map', MAP.id);
  if (room.want) url.searchParams.set('room', room.want);
  if (room.want === 'new' ? room.open : back && room.isOpen) url.searchParams.set('open', '1');
  if (back) url.searchParams.set('back', '1');
  roster.clear(); // a new connection is told everything again
  const sock = ws = new WebSocket(url.toString());
  clearTimeout(tryTimer);
  if (back) tryTimer = setTimeout(() => { if (ws === sock && sock.readyState !== 1) dropped(); }, TRY_MS);
  sock.onopen = () => {
    lastHeard = performance.now();
    sock.send(JSON.stringify({ t: 'join', name: shared.myName, ch: choice.chs, look: choice.look, wsk: choice.wsk, ...proof(), team: back && shared.teamMode ? me.team ?? choice.team : choice.team, rk: netKey, mt: back ? matchNote : undefined }));
    ui.status.textContent = '';
  };
  sock.onclose = () => { if (ws === sock) dropped(); };
  sock.onerror = () => {};
  sock.onmessage = (ev) => { if (ws !== sock) return; lastHeard = performance.now(); onMessage(JSON.parse(ev.data)); };
}
function hangUp() {
  clearTimeout(tryTimer);
  if (!ws) return;
  const sock = ws;
  ws = null;
  sock.onclose = sock.onerror = sock.onmessage = null;
  try { sock.close(); } catch { /* already gone */ }
}
// The connection is gone (or an attempt to restore it failed): try again, a little later each time
function dropped() {
  hangUp();
  if (!me.id) { // never got into the match
    window.__load?.wait(null);
    ui.status.textContent = 'Не удалось подключиться к серверу. Нажмите «Играть» ещё раз';
    if (document.pointerLockElement) document.exitPointerLock();
    late.showMenu();
    return;
  }
  if (!retry) retry = { at: Date.now(), n: 0, timer: 0 };
  if (Date.now() - retry.at > RETRY_FOR) {
    retry = null;
    window.__load?.wait(null);
    ui.status.textContent = 'Не получилось вернуться в игру. Проверьте интернет и нажмите «Продолжить»';
    if (document.pointerLockElement) document.exitPointerLock();
    late.showMenu();
    return;
  }
  const delay = Math.min(5000, 400 * 2 ** retry.n++);
  if (retry.n === 1) window.__load?.wait('Связь потеряна', 'Возвращаемся в игру');
  clearTimeout(retry.timer);
  retry.timer = setTimeout(() => connect(true), navigator.onLine === false ? 5000 : delay);
}
// The network is back (the phone found another one): no need to wait for the next attempt
addEventListener('online', () => { if (retry && !ws) { clearTimeout(retry.timer); connect(true); } });
// A page that was in the background is behind on messages: give the line a moment before judging it
document.addEventListener('visibilitychange', () => { lastHeard = performance.now(); });
// The server did not let me into a room: back to the menu, ready to try again
function leaveServer(text) {
  window.__load?.wait(null);
  if (retry) { clearTimeout(retry.timer); retry = null; }
  hangUp();
  roomFailed(text);
  if (document.pointerLockElement) document.exitPointerLock();
  late.showMenu();
}
// Which side I play for: hands, menu line and the goal on screen
function joinSide(team, note = '') {
  me.team = team;
  choice.team = team ?? choice.team;
  myHands();
  ui.sub.textContent = `${room.code ? `Комната ${room.code} · ` : ''}${MAP.name} · ${shared.teamMode ? `ваша сторона: ${TEAM_NAME[team]}` : MODE_NAME[shared.mode]}`;
  if (!shared.teamMode || (shared.mode === 'bomb' && !note)) return; // a bomb round says what to do itself
  const html = `<span style="color:${TEAM_CSS[team]}">Команда «${TEAM_NAME[team]}»</span><br><span style="font-size:17px;opacity:.85">${note || MAP.teamGoals[team]}</span>`;
  ui.center.innerHTML = html;
  setTimeout(() => { if (me.alive) ui.center.textContent = ''; }, 4000);
}
const sendMsg = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      window.__load?.wait(null);
      radioReset();
      if (retry) { // back after a dropped connection
        clearTimeout(retry.timer);
        retry = null;
        late.hideEndScreen();
        if (!m.back) { // the match started over without me (the server restarted): bots I played with alone come back too
          const nb = shared.lastSnap.filter((p) => p.b === 1).length; // b: 2 is a target of the firing range
          if (nb && shared.lastSnap.filter((p) => !p.b).length === 1) movedBots = { n: nb, diff: ui.botDiff.value };
        }
        for (const id of [...remotes.keys()]) removeRemote(id); // the numbers may mean other people now
        for (const [id, k] of rocketObjs) { dropRocket(k); rocketObjs.delete(id); }
        if (me.id !== m.id) me.alive = false; // a new player: wait for the place to appear at
        killfeed('<span style="opacity:.9">Связь восстановлена</span>');
      }
      me.id = m.id;
      shared.teamMode = teamsIn(m.mode); shared.mode = m.mode;
      document.body.classList.toggle('race', m.mode === 'gun');
      document.body.classList.toggle('practice', m.mode === 'practice');
      if (!m.back) practiceReset();
      bombOff(); ecoOff(); clearSmokes(); // the server says anew what stands and how the round is going
      choice.mode = m.mode;
      if (m.room) {
        if (room.want === 'new') killfeed(`<span style="opacity:.9">${m.open ? 'Открытая комната создана: она видна всем в списке игр' : `Закрытая комната создана. Код для друзей: <b>${m.room}</b> (он есть в меню)`}</span>`);
        roomJoined(m.room, MAP.id, m.open);
      } else inPublic();
      joinSide(shared.teamMode ? m.team : null);
      (m.pk || []).forEach((a, i) => { if (pickupMeshes[i]) pickupMeshes[i].visible = !!a; });
      syncDrops(m.dp);
      (m.dr || []).forEach((o, i) => setDoor(i, !!o, false));
      (m.lf || []).forEach((t, i) => { if (i < liftStart.length) liftStart[i] = t; });
      for (const b of pendingBots.splice(0)) sendMsg(b);
      syncSetup();
      break;
    // Rooms: the room plays on another map (or was just moved there), so the page opens it
    case 'move':
      if (retry) { clearTimeout(retry.timer); retry = null; }
      hangUp();
      localStorage.setItem('arena-mode', m.mode);
      localStorage.setItem('arena-map', m.map);
      try { sessionStorage.setItem('arena-room-note', m.by ? `${m.by} перенёс комнату: ${MAP_LABEL[m.map] || m.map}. Нажмите «Играть»` : `Комната ${m.room} играет на карте «${MAP_LABEL[m.map] || m.map}». Нажмите «Играть»`); } catch { /* storage is off */ }
      openRoom(m.room, m.map);
      break;
    case 'noroom': case 'full': case 'busy':
      leaveServer(m.t === 'full' ? `В комнате ${m.room} нет мест (до ${m.max} человек)`
        : m.t === 'busy' ? 'Сейчас открыто слишком много комнат. Попробуйте через пару минут'
          : m.wait ? 'Слишком много попыток. Подождите минуту'
            : `Комнаты ${m.room} нет: проверьте код. Пустая комната закрывается через 10 минут`);
      break;
    case 'team': // the server moved me to the other side; I come back at its base
      if (me.alive) { me.alive = false; shared.aiming = false; me.nadeAiming = false; }
      localStorage.setItem('arena-team', m.team);
      if (m.sw) bomb.swapped = true;
      joinSide(m.team, m.sw ? 'Смена сторон: теперь вы играете за другую сторону' : shared.mode === 'bomb' && bomb.ph !== 'warm' ? 'Вы появитесь на новой стороне в следующем раунде' : 'Появитесь на своей базе через 5 сек…');
      syncSetup();
      break;
    case 'door': setDoor(m.i, !!m.o); break;
    case 'lift':
      if (LIFTS[m.i]) { liftStart[m.i] = m.ts; play('lift', { at: [LIFTS[m.i].x, LIFTS[m.i].y0 + 1, LIFTS[m.i].z], vol: 1, maxDist: 40 }); }
      break;
    case 'note': matchNote = m.v; break;
    case 'end': matchNote = undefined; late.showEndScreen(m); endSound(m); break;
    // «Бомба»: the round, hands on the bomb, the explosion (client/bomb.js)
    case 'bomb': onBomb(m); break;
    case 'bact': onAct(m); break;
    case 'eco': onEco(m); break; // money and the shop (client/economy.js)
    case 'drop': onDrop(m); break; // what a killed player left on the floor (client/drops.js)
    case 'loot': { // I took from it what I was missing
      const guns = (m.guns || []).filter((w) => WEAPONS[w]?.type === 'gun'), names = guns.map((w) => WEAPONS[w].name);
      for (const w of guns) { if (me.has) me.has[w] = true; me.ammo[w] = WEAPONS[w].mag; me.reserve[w] = WEAPONS[w].reserve; }
      const he = m.he | 0, sm = m.sm | 0, fl = m.fl | 0;
      me.nades += he; me.sm += sm; me.fl += fl;
      if (he) names.push(he > 1 ? `Осколочная × ${he}` : 'Осколочная');
      if (sm) names.push('Дымовая');
      if (fl) names.push(fl > 1 ? `Световая × ${fl}` : 'Световая');
      if (!names.length) break;
      play(guns.length ? 'gunpick' : 'pickup', { vol: 0.9 });
      toast(`+ ${names.join(', ')}`);
      // into the hands, unless they already hold something better than what everybody starts with
      const best = GUN_BEST.find((w) => guns.includes(w));
      if (best && (me.w === 'pistol' || me.w === 'knife') && !me.nadeAiming) late.switchTo(best);
      break;
    }
    case 'bboom': onBoom(m); break;
    // smoke and flash grenades
    case 'smoke': if (m.clear) clearSmokes(); else if (Array.isArray(m.p)) addSmoke(m.n, m.p, m.ms); break;
    case 'flash': if (Array.isArray(m.p)) flashFx(m.n, m.p); break;
    case 'blind': if (me.alive) blind(m.k, m.ms); break;
    case 'xp': takeXp(m); break;
    case 'drill': { // the timed test of the firing range (client/practice.js)
      const r = onDrill(m);
      if (r?.start) { play('horn', { vol: 0.6 }); toast('Зачёт начался: 45 секунд'); }
      else if (r?.text) { play('horn', { vol: 0.6 }); killfeed(`<span style="color:#fde68a">${r.text}</span>`); }
      break;
    } // experience and levels (client/profile.js)
    case 'round':
      late.hideEndScreen(); clearDrops();
      (m.pk || []).forEach((a, i) => { if (pickupMeshes[i]) pickupMeshes[i].visible = !!a; });
      liftStart.fill(0);
      for (const [id, k] of rocketObjs) { dropRocket(k); rocketObjs.delete(id); }
      killfeed('<span style="opacity:.85">Новый раунд!</span>');
      shared.firstBlood = true; play('horn', { vol: 0.7 }); announce('start');
      break;
    case 'rf': {
      const mine = m.id === me.id && localRockets.get(m.k);
      if (mine) { localRockets.delete(m.k); rocketObjs.set(m.n, mine); break; }
      if (!rocketObjs.has(m.n) && m.p && m.v) rocketObjs.set(m.n, addRocket(m.p, m.v));
      play('rpg', { at: m.p, vol: 1, maxDist: 120 });
      break;
    }
    case 'rx': {
      const k = rocketObjs.get(m.n);
      if (k) { dropRocket(k); rocketObjs.delete(m.n); }
      blastFx(m.p);
      break;
    }
    case 'arm': me.ar = m.ar || 0; me.hl = !!m.hl; break; // my vest found on the map: what is left of it
    case 'pk': if (pickupMeshes[m.i]) pickupMeshes[m.i].visible = !!m.a; break;
    case 'pickup':
      if (m.kind === 'gun') {
        const d = WEAPONS[m.w];
        play('gunpick', { vol: 0.9 }); play('reload', { vol: 0.35, rate: 1.4 });
        if (me.has) me.has[m.w] = true;
        me.ammo[m.w] = d.mag; me.reserve[m.w] = d.reserve;
        toast(`+ ${d.name}`);
        // pick it up into your hands unless you already hold something better than the starting gun
        if ((me.w === 'pistol' || me.w === 'knife') && !me.nadeAiming) late.switchTo(m.w);
        break;
      }
      if (m.kind === 'armor') { play('gunpick', { vol: 0.9, rate: 0.8 }); me.ar = m.ar || VEST.max; me.hl = true; toast(`+ ${VEST.name}`); break; }
      if (m.kind === 'mega') { play('power', { vol: 0.9 }); me.hp = m.hp; toast(`Мегаздоровье: +${BOOST.megaHp}`); break; }
      if (POWERUPS[m.kind]) {
        const d = POWERUPS[m.kind];
        play('power', { vol: 1 }); if (m.kind === 'quad') announce('quad');
        me.fx[m.kind] = performance.now() + d.ms;
        toast(`${d.name}: ${d.hint}, ${d.ms / 1000} с`);
        break;
      }
      play('pickup', { vol: 0.8 });
      if (m.kind === 'ammo') {
        for (const w of WEAPON_ORDER) if (WEAPONS[w].type === 'gun') me.reserve[w] = WEAPONS[w].reserve;
        toast(m.g > me.nades ? '+ Патроны и граната' : '+ Патроны');
        me.nades = m.g;
      } else {
        me.hp = m.hp;
        toast('+50 здоровья');
      }
      break;
    // Weapon race: my step of the ladder (and the weapon that goes with it), or somebody reaching the knife
    case 'race': {
      if (m.knife !== undefined) {
        killfeed(`<span style="color:#fde68a">${nameOf(m.knife)} взял нож: ему осталось одно убийство!</span>`);
        if (m.knife !== me.id) play('horn', { vol: 0.5 });
        break;
      }
      if (!Number.isInteger(m.lv) || !GUN_RACE.ladder[m.lv]) break;
      const w = GUN_RACE.ladder[m.lv], d = WEAPONS[w], last = m.lv === GUN_RACE.ladder.length - 1;
      const up = m.lv > me.lv, down = m.lv < me.lv, fresh = me.raceSeq !== me.seq;
      me.lv = m.lv; me.lk = m.n || 0;
      if (up || down || fresh) { // another weapon in my hands (or the same one in a new life)
        me.raceSeq = me.seq;
        me.has = { [w]: true, knife: true };
        if (d.type === 'gun') { me.ammo[w] = d.mag; me.reserve[w] = d.reserve; }
        me.nades = 0; me.nadeAiming = false; me.quickFrom = null;
        me.w = w; me.prevW = 'knife';
        me.reloading = false; cancelReload(); shared.aiming = false; shared.semiLatch = true;
        me.switchEnd = performance.now() + (fresh ? 0 : 350);
        if (up) { play('gunpick', { vol: 0.9 }); toast(last ? 'Нож! Одно убийство до победы' : `Новое оружие: ${d.name}`); }
        else if (down) toast(`Уровень потерян: снова ${d.name.toLowerCase()}`);
      } else if (!last) toast(`Ещё ${raceNeed(m.lv) - me.lk} до нового оружия`);
      break;
    }
    case 'pong': {
      const sample = performance.now() - m.c;
      rtt = rtt ? rtt * 0.8 + sample * 0.2 : sample;
      break;
    }
    case 'fix':
      // The server did not accept where we say we are (a long network stall, usually) and puts us back
      if (m.seq === me.seq && Array.isArray(m.p)) { me.pos.fromArray(m.p); me.vel.set(0, 0, 0); me.fly = false; }
      break;
    case 'spawn':
      if (m.id === me.id) {
        late.hideEndScreen();
        me.pos.fromArray(m.p);
        me.vel.set(0, 0, 0);
        me.yaw = m.yaw; me.pitch = 0;
        me.hp = PLAYER.maxHp; me.ar = 0; me.hl = false; me.alive = true; me.seq = m.seq; me.heat = 0; me.killed = null; endDeathCam(); me.punch[0] = me.punch[1] = 0;
        me.reloading = false; me.w = LOADOUT ? LOADOUT[0] : 'rifle'; me.prevW = LOADOUT ? 'knife' : 'pistol';
        me.has = LOADOUT ? Object.fromEntries(LOADOUT.map((w) => [w, true])) : null;
        me.fx = {}; me.fly = false;
        me.crouch = false; me.crouchToggle = false; me.nadeAiming = false; me.quickFrom = null;
        refillAmmo();
        if (shared.mode === 'gun') { me.has = { knife: true }; me.w = 'knife'; me.nades = 0; } // the weapon of my step comes with 'race'
        damage.reset();
        ui.center.textContent = '';
        play('respawn', { vol: 0.5 }); say(whoOf(me.id), 'go', { chance: 0.3 });
      } else {
        damage.respawned(m.id);
        const r = remotes.get(m.id);
        if (r) r.buf = []; // teleport: don't interpolate across the map
      }
      break;

    case 'snap': {
      const off = performance.now() - m.ts;
      shared.clockOffset = shared.clockOffset === null || off < shared.clockOffset ? off : shared.clockOffset + (off - shared.clockOffset) * 0.02;
      // positions come every tick, the rest about a player only when it changes (see snapshot.js)
      m.players = readSnap(roster, m);
      if (m.players.unknown && performance.now() - askedRoster > 1000) { askedRoster = performance.now(); sendMsg({ t: 'resync' }); }
      shared.lastSnap = m.players;
      if (m.sc) shared.teamScore = m.sc;
      if (Number.isFinite(m.tl)) { if (m.tl <= 60 && m.tl > 50 && shared.timeLeft > 60) announce('minute'); shared.timeLeft = m.tl; }
      const seen = new Set();
      for (const p of m.players) {
        seen.add(p.id);
        if (p.id === me.id) { me.hp = p.hp; me.nades = p.g; me.sm = p.gs ?? 0; me.fl = p.gf ?? 0; continue; }
        { // changed sides or character: new clothes and tag
          const old = remotes.get(p.id);
          if (old && (old.team !== p.tm || (p.ch && old.ch !== p.ch))) removeRemote(p.id);
        }
        const r = remotes.get(p.id) || makeRemote(p.id, p.n, !!p.b, p.ch, p.tm);
        if (p.wk !== r.wk) wearFinishes(r, p.wk); // other finishes on the weapons
        if (!p.a && r.alive) r.deadT = 0; // a new death starts a new fall
        if (p.a && !r.alive) r.buf.length = 0; // appear at the spawn point, don't slide there from the body
        r.alive = p.a;
        r.w = p.w;
        r.fx = p.f || 0;
        r.crouch = !!p.c;
        if (p.a) {
          r.buf.push({ ts: m.ts, p: p.p, y: p.y, pi: p.pi });
          if (r.buf.length > 30) r.buf.shift();
        }
      }
      for (const id of remotes.keys()) if (!seen.has(id)) removeRemote(id);
      syncNades(m.nades || []);
      if (shared.mode === 'practice') movedBots = null; // the firing range has its targets, bots do not fight there
      if (movedBots) { // bots that came along from the previous map
        let need = movedBots.n - m.players.filter((p) => p.b).length;
        const diff = movedBots.diff; // five at a time, and the server takes such a message twice a second at most
        for (let i = 0; need > 0; need -= 5, i++) { const n = Math.min(5, need); setTimeout(() => sendMsg({ t: 'bots', action: 'add', n, difficulty: diff }), i * 650); }
        movedBots = null;
      }
      break;
    }

    case 'leave': removeRemote(m.id); break;

    case 'shot': {
      const from = new THREE.Vector3().fromArray(m.o);
      from.y -= 0.25;
      const sniper = m.w === 'sniper';
      for (const e of m.e) tracer(from, shotEnd.fromArray(e), sniper, null, m.w);
      if (m.e.length) {
        flashAt(from, shotEnd.fromArray(m.e[0]));
        const r = remotes.get(m.id);
        if (r && r.group.visible) { // the casing flies out to the shooter's right
          const yaw = r.group.rotation.y;
          addCase(m.w, shotEnd.set(from.x + Math.cos(yaw) * 0.25, from.y, from.z - Math.sin(yaw) * 0.25), shotDir.set(Math.cos(yaw) * 2 + Math.random() - 0.5, 1.6 + Math.random(), -Math.sin(yaw) * 2 + Math.random() - 0.5));
        }
      }
      play(m.w, { at: m.o, vol: 0.9, maxDist: 150 });
      { const r = remotes.get(m.id); if (r) { r.kick = Math.min(1.5, r.kick + 1); r.seenAt = performance.now(); } }
      late.radar.shot(m.id, performance.now());
      break;
    }
    case 'swing': {
      const p = posOf(m.id), r = remotes.get(m.id);
      if (r) r.sw = { kind: swingKind(m.h, m.n), t: 0 };
      if (p) play(m.h ? 'knife_stab' : 'knife_swing', { at: p, vol: 0.7 });
      break;
    }
    case 'throw': {
      const mine = m.id === me.id && localNades.get(m.k);
      if (mine) { localNades.delete(m.k); nadeObjs.set(m.n, mine); break; }
      if (!nadeObjs.has(m.n) && m.p && m.v) nadeObjs.set(m.n, addNade(m.p, m.v, m.kd));
      if (m.id !== me.id) { const p = posOf(m.id); if (p) { play('pin', { at: p, vol: 0.7 }); say(whoOf(m.id), 'nade', { at: p, chance: 0.7 }); } }
      break;
    }
    case 'boom': {
      const n = nadeObjs.get(m.n);
      if (n) { dropNade(n); nadeObjs.delete(m.n); }
      blastFx(m.p);
      break;
    }

    case 'hit':
      if (m.at && m.target !== me.id) { // blood where the bullet or the blade went in; a knife spills far more and stains the floor
        const k = m.w === 'knife', dx = m.at[0] - (m.from?.[0] ?? m.at[0]), dy = m.at[1] - (m.from?.[1] ?? m.at[1]), dz = m.at[2] - (m.from?.[2] ?? m.at[2]), l = Math.hypot(dx, dy, dz) || 1;
        blood(m.at, [dx / l, dy / l, dz / l], k ? (m.head ? 2.2 : m.d >= WEAPONS.knife.heavyDmg ? 1.5 : 1) : 0.35, k);
      }
      if (m.at) lastHit = { id: m.target, at: m.at, t: performance.now() }; // where the bullet went in: the killing push starts there
      { const hr = remotes.get(m.target), push = hr && pushOn(hr, m.from); if (push) { hr.flinch = { t: 0, zone: m.z, side: m.at ? sideOn(hr, m.at) : 0, ...push }; if (hr.skinned && clipsReady() && startReact(hr.skinned, push.z < -0.2 ? 'react_b' : 'react_a', m.z === 'head' ? 1 : 0.75)) hr.flinch.soft = true; } }
      if (m.by === me.id && m.target !== me.id) {
        showHitmarker(m.head, m.z);
        practiceHit(m);
        damage.add('out', m.target, nameOf(m.target), m.d, m.head);
        play(m.w === 'knife' ? 'knife_hit' : m.head ? 'headshot' : 'hit', { vol: 0.7 });
        if (m.w === 'knife') shared.shake = Math.max(shared.shake, m.head ? 0.45 : 0.3); // the blade met something
        if (m.hm) toast(`Шлем сбит: ${nameOf(m.target)}`);
      }
      if (m.target !== me.id && m.hp > 0) { // the one who was hit: a thud, a grunt, and a call for help when badly hurt
        const p = posOf(m.target);
        if (p) { play('flesh', { at: p, vol: 0.9, maxDist: 30 }); if (m.hp <= 35) say(whoOf(m.target), 'hurt', { at: p, chance: 0.5 }); cry(whoOf(m.target), 'pain', { at: p }); }
      }
      if (m.target === me.id) {
        me.hp = m.hp;
        if (m.hm) { me.hl = false; toast('Шлем спас вас. Его больше нет'); }
        if (m.by !== me.id) damage.add('in', m.by, nameOf(m.by), m.d, m.head);
        flashScreen(ui.dmg, 1, 0.5);
        play(m.w === 'knife' ? 'knife_hit' : 'hit', { vol: 0.9 });
        if (m.hp > 0) { play('flesh', { vol: 0.8 }); cry(whoOf(me.id), 'pain'); }
      }
      break;

    case 'kill': {
      killLine(m);
      const vr = remotes.get(m.victim);
      { // a cross on the mini-map where it happened (radar.js decides whether I am allowed to know)
        const vp = posOf(m.victim), kr = remotes.get(m.killer);
        const mate = (id, r) => id === me.id || (shared.teamMode && r && r.team === me.team);
        if (vp) late.radar.death(m.victim, vp, performance.now(), { mine: m.victim === me.id, mate: mate(m.victim, vr), byUs: m.killer !== m.victim && mate(m.killer, kr) });
      }
      const hitAt = lastHit && lastHit.id === m.victim && performance.now() - lastHit.t < 400 ? lastHit.at : undefined;
      if (vr) { if (vr.alive || vr.deadT < 0.15) { vr.alive = false; vr.deadT = 0; } vr.fallHint = { zone: m.z, w: m.w, at: hitAt, ...(pushOn(vr, m.from) || {}) }; }
      killSound(m);
      if (m.victim === me.id) {
        me.alive = false; me.hp = 0; me.ar = 0; me.hl = false; shared.aiming = false; me.nadeAiming = false; me.fx = {};
        me.killed = { zone: m.z, w: m.w, from: m.from, hitAt, at: performance.now(), who: m.w === 'train' ? 'Вас сбил поезд' : m.w === 'bomb' ? 'Вас накрыло взрывом бомбы' : m.killer === me.id ? 'Вы подорвали себя' : `Вас убил ${nameOf(m.killer)}`, left: -1, tail: damage.death(m.killer) };
      } else if (m.killer === me.id) {
        practiceKill(m);
        ui.center.innerHTML = `Вы убили ${nameOf(m.victim)}${m.head ? (m.w === 'knife' ? ' — в спину!' : ' — в голову!') : ''}`
          + (m.w === 'rpg' ? ' 🚀' : '') + damage.kill(m.victim);
        const shown = ui.center.innerHTML;
        setTimeout(() => { if (me.alive && ui.center.innerHTML === shown) ui.center.textContent = ''; }, 2500);
      }
      break;
    }
    case 'radio': radioHeard(m); break;
    case 'order': radioOrder(m); break;
    case 'chat': killfeed(`<span style="opacity:.7">${esc(m.text)}</span>`); break;
  }
}

function netTick(now) {
  if (!ws || ws.readyState !== 1) return;
  if (me.id && !document.hidden && now - lastHeard > SILENT_MS) { dropped(); return; }
  if (now - lastPing > 2000) { lastPing = now; sendMsg({ t: 'ping', c: now, rtt: Math.round(rtt) }); }
  if (!me.alive || now - lastSend < NET.sendMs) return;
  lastSend = now;
  const r = (v) => Math.round(v * 100) / 100;
  const na = WEAPON_ORDER.some((w) => WEAPONS[w].type === 'gun' && me.reserve[w] < WEAPONS[w].reserve);
  sendMsg({
    t: 'state', seq: me.seq, p: [r(me.pos.x), r(me.pos.y), r(me.pos.z)], yaw: r(me.yaw), pitch: r(me.pitch), w: me.w,
    c: me.crouch ? 1 : 0, na: na ? 1 : 0,
  });
}

export { ws, rtt, retry, serverUrl, connect, sendMsg, onMessage, netTick };

// For the parts that load earlier and call these later
Object.assign(late, { hangUp, sendMsg });
