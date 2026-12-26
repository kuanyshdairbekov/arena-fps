// The heads-up display: health, ammo, timer, scoreboard, radar, crosshair.
import { MAP, WEAPONS, WEAPON_ORDER, POWERUPS, GUN_RACE, raceNeed } from '../map.js';
import { room } from '../room.js';
import { settings, onChange } from '../settings.js';
import { binds, keyName } from '../keybinds.js';
import { IS_TOUCH } from '../touch.js';
import { createRadar } from '../radar.js';
import { shared, late } from './state.js';
import { me, owns } from './player.js';
import { ui, setText, setHTML, setStyle } from './ui.js';
import { camera, renderer } from './scene.js';
import { doorOpen, solids, nearDoor } from './world.js';
import { remotes, TEAM_COLOR, TEAM_CSS, TEAM_NAME, fmtTime } from './remotes.js';
import { pickupMeshes, esc } from './feedback.js';
import { rtt } from './net.js';
import { switchTo } from './weapons.js';
import './input.js'; // loaded first

// ================= HUD =================
const slotEls = {};
for (const w of WEAPON_ORDER) {
  const el = document.createElement('div');
  el.className = 'slot';
  el.innerHTML = `<b>${WEAPONS[w].slot}</b>${WEAPONS[w].name}`;
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); switchTo(w); });
  ui.slots.append(el);
  slotEls[w] = el;
}
const crossArms = [...ui.crosshair.querySelectorAll('line')];
const applyCrosshair = () => ui.crosshair.setAttribute('stroke', settings.crosshair);
applyCrosshair();
onChange(applyCrosshair);

let fpsAcc = 0, fpsFrames = 0, fps = 0, lastNadeShown = -1;
// For "show FPS": the slowest half-second of the last ten, how long the game took to open and
// how much it fetched over the network to do so (little on a repeat visit: the rest came from the cache).
const fpsLog = [];
const loadInfo = () => { // noted by menu.js when the menu appears
  const L = window.__load;
  return L?.readyAt ? ` · Загрузка ${(L.readyAt / 1000).toFixed(1)} с, ${(L.readyBytes / 1048576).toFixed(1)} МБ` : '';
};
const radar = createRadar(document.getElementById('radar'), { map: MAP, me, remotes, solids, isTouch: IS_TOUCH, pickupOn: (i) => pickupMeshes[i].visible });
const bases = (MAP.teamSpawns || []).map((l, i) => ({ x: l.reduce((s, p) => s + p[0], 0) / l.length, z: l.reduce((s, p) => s + p[2], 0) / l.length, color: '#' + TEAM_COLOR[i].toString(16).padStart(6, '0') }));
// Weapon race, next to the round clock: my step and what is left on it, and who is ahead
function raceBar(timer) {
  const L = GUN_RACE.ladder, last = L.length - 1;
  const next = me.lv >= last ? 'удар ножом до победы' : `ещё ${raceNeed(me.lv) - me.lk} до: ${WEAPONS[L[me.lv + 1]].name.toLowerCase()}`;
  let lead = null;
  for (const p of shared.lastSnap) if (p.id !== me.id && (!lead || (p.lv ?? 0) > (lead.lv ?? 0))) lead = p;
  const mine = `<span class="rc">Уровень <b>${me.lv + 1}/${L.length}</b> · ${next}</span>`;
  if (!lead || (lead.lv ?? 0) < me.lv) return mine + timer + (lead ? '<span class="rc">Вы впереди</span>' : '');
  return mine + timer + `<span class="rc">${(lead.lv ?? 0) > me.lv ? 'Впереди' : 'Наравне'}: ${esc(lead.n)} · <b>${(lead.lv ?? 0) + 1}</b></span>`;
}
function updateHUD(now, dt) {
  const radarOn = settings.showRadar && me.seq > 0 && !shared.endShown;
  document.body.classList.toggle('radar', radarOn);
  if (radarOn) radar.update(now, { teams: shared.teamMode, myTeam: me.team, foe: shared.teamMode && me.team !== null ? bases[1 - me.team] : null });
  setText(ui.hp, me.hp);
  setStyle(ui.hpfill, 'width', `${Math.min(100, me.hp)}%`);
  setStyle(ui.hpfill, 'background', me.hp > 100 ? '#38bdf8' : me.hp > 60 ? '#4ade80' : me.hp > 30 ? '#facc15' : '#ef4444');
  // boosts: what is running and for how long; the screen edge glows in its colour
  let boosts = '', glow = 0;
  for (const [k, d] of Object.entries(POWERUPS)) {
    const left = me.alive ? (me.fx[k] || 0) - now : 0;
    if (left <= 0) continue;
    const css = '#' + d.color.toString(16).padStart(6, '0');
    boosts += `<div class="boost${left < 4000 ? ' end' : ''}" style="--c:${css}">${d.name}<b>${Math.ceil(left / 1000)}</b></div>`;
    if (!glow) glow = css;
  }
  setHTML(ui.boosts, boosts);
  setStyle(ui.fxglow, 'opacity', glow ? '0.55' : '0');
  if (glow && ui.fxglow._c !== glow) { ui.fxglow._c = glow; ui.fxglow.style.boxShadow = `inset 0 0 110px -10px ${glow}`; }
  const def = WEAPONS[me.w];
  setText(ui.wname, me.reloading ? `Перезарядка ${Math.max(0, (me.reloadEnd - now) / 1000).toFixed(1)}с` : def.name);
  setText(ui.ammo, def.type === 'gun' ? `${me.ammo[me.w]} / ${me.reserve[me.w]}`
    : def.type === 'nade' ? `× ${me.nades}` : '∞');
  for (const w of WEAPON_ORDER) {
    slotEls[w].classList.toggle('on', w === me.w);
    slotEls[w].classList.toggle('off', !owns(w) || (w === 'grenade' && me.nades <= 0));
  }
  if (lastNadeShown !== me.nades) {
    lastNadeShown = me.nades;
    slotEls.grenade.innerHTML = `<b>${WEAPONS.grenade.slot}</b>Граната ×${me.nades}`;
  }

  const scoped = me.w === 'sniper' && shared.aiming && camera.fov < 30;
  setStyle(ui.scope, 'display', scoped ? 'block' : 'none');
  setStyle(ui.crosshair, 'display', scoped || (shared.aiming && def.type === 'gun') ? 'none' : 'block');

  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.5) {
    fps = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0;
    ui.stats.style.display = settings.showStats ? 'block' : 'none';
    fpsLog.push(fps); if (fpsLog.length > 20) fpsLog.shift();
    ui.stats.textContent = `FPS ${fps} (мин ${Math.min(...fpsLog)}) · Пинг ${Math.round(rtt)} мс · Онлайн ${shared.lastSnap.length}${loadInfo()} · Текстур ${renderer.info.memory.textures}`;
    const nb = shared.lastSnap.filter((p) => p.b).length;
    ui.botCount.textContent = nb ? `(в игре: ${nb})` : '';
  }

  // Round timer (and team score) at the top of the screen
  setStyle(ui.teamScore, 'display', me.seq > 0 && shared.timeLeft !== null ? 'flex' : 'none');
  if (shared.timeLeft !== null) {
    const t = shared.timeLeft >= 0 ? fmtTime(shared.timeLeft) : 'итоги';
    const timer = `<span class="time${shared.timeLeft >= 0 && shared.timeLeft <= 60 ? ' low' : ''}">${t}</span>`;
    setHTML(ui.teamScore, shared.teamMode
      ? `<span class="t0${me.team === 0 ? ' mine' : ''}">${TEAM_NAME[0].toUpperCase()} <b>${shared.teamScore[0]}</b></span>${timer}`
        + `<span class="t1${me.team === 1 ? ' mine' : ''}"><b>${shared.teamScore[1]}</b> ${TEAM_NAME[1].toUpperCase()}</span>`
      : shared.mode === 'gun' ? raceBar(timer) : timer);
    if (shared.endShown && shared.timeLeft < 0) setText(ui.endTimer, `Новый раунд через ${-shared.timeLeft} сек`);
  }
  // Door hint
  const dIdx = shared.playing ? nearDoor() : -1;
  setStyle(ui.hint, 'display', dIdx >= 0 ? 'block' : 'none');
  if (dIdx >= 0) setText(ui.hint, `${IS_TOUCH ? '🚪' : keyName(binds.use)} — ${doorOpen[dIdx] ? 'закрыть' : 'открыть'} дверь`);
  document.body.classList.toggle('near-door', dIdx >= 0);

  // Scoreboard (Tab / 📊 / menu button): FPS and ping on top, bots marked
  setStyle(ui.sb, 'display', shared.scoreboardOpen ? 'block' : 'none');
  document.getElementById('t-score')?.classList.toggle('on', shared.scoreboardOpen);
  if (shared.scoreboardOpen) {
    const people = shared.lastSnap.filter((p) => !p.b).length;
    const pingColor = rtt < 80 ? '#4ade80' : rtt < 150 ? '#facc15' : '#ef4444';
    setHTML(ui.sbStats, `${room.code ? `<span>Комната <b>${room.code}</b></span>` : ''}<span>FPS <b>${fps}</b></span><span>Пинг <b style="color:${pingColor}">${Math.round(rtt)}</b> мс</span>`
      + `<span>Игроков <b>${people}</b></span><span>Ботов <b>${shared.lastSnap.length - people}</b></span>`
      + (shared.teamMode ? `<span style="color:${TEAM_CSS[0]}">${TEAM_NAME[0]} <b>${shared.teamScore[0]}</b></span><span style="color:${TEAM_CSS[1]}">${TEAM_NAME[1]} <b>${shared.teamScore[1]}</b></span>` : '')
      + (shared.timeLeft !== null && shared.timeLeft >= 0 ? `<span>Раунд <b>${fmtTime(shared.timeLeft)}</b></span>` : ''));
    const rows = [...shared.lastSnap].sort((a, b) => (shared.teamMode ? (a.tm ?? 0) - (b.tm ?? 0) : 0) || (b.lv ?? 0) - (a.lv ?? 0) || b.k - a.k || a.d - b.d);
    setHTML(ui.sbBody, rows.map((p) => {
      const ping = p.b ? 'BOT' : p.id === me.id ? Math.round(rtt) : p.r;
      const style = shared.teamMode ? ` style="border-left:4px solid ${TEAM_CSS[p.tm ?? 0]}"` : '';
      return `<tr class="${p.id === me.id ? 'me' : ''}${p.b ? ' bot' : ''}"><td${style}>${esc(p.n)}${p.s === 'f' ? ' ♀' : ''}</td>`
        + `<td class="n rc">${p.lv === undefined ? '' : `${p.lv + 1} · ${WEAPONS[GUN_RACE.ladder[p.lv]].name}`}</td>`
        + `<td class="n">${p.k}</td><td class="n">${p.d}</td><td class="n">${ping}</td></tr>`;
    }).join(''));
  }

  if (shared.hitTimer > 0) {
    shared.hitTimer -= dt;
    if (shared.hitTimer <= 0) { ui.hit.style.transition = 'opacity .15s'; ui.hit.style.opacity = 0; }
  }
  if (shared.zoneTimer > 0) {
    shared.zoneTimer -= dt;
    if (shared.zoneTimer <= 0) { ui.zone.style.transition = 'opacity .3s'; ui.zone.style.opacity = 0; }
  }
  { // the crosshair opens up with the spread: tight when standing still, wide on the run, in the air or deep in a spray
    const px = shared.spreadNow / (camera.fov * Math.PI / 360) * innerHeight / 2; // the cone's radius on the screen
    const gap = Math.round(Math.max(0, Math.min(40, px - 4)));
    if (gap !== shared.gapShown) {
      shared.gapShown = gap;
      crossArms.forEach((l, i) => l.setAttribute('transform', `translate(${[0, 0, -gap, gap][i]} ${[-gap, gap, 0, 0][i]})`));
    }
  }
}

export { radar, updateHUD };

// For the parts that load earlier and call these later
Object.assign(late, { radar });
