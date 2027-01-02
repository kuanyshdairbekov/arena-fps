// The heads-up display: health, ammo, timer, scoreboard, radar, crosshair.
import { MAP, WEAPONS, WEAPON_ORDER, POWERUPS, GUN_RACE, raceNeed, NADES, NADE_KINDS, SITE_NAME } from '../map.js';
import { room } from '../room.js';
import { settings, onChange } from '../settings.js';
import { binds, keyName } from '../keybinds.js';
import { IS_TOUCH } from '../touch.js';
import { createRadar } from '../radar.js';
import { shared, late } from './state.js';
import { me, owns, nadesOf, nadesAll, keepNadeKind } from './player.js';
import { bomb, bombBar, SITES } from './bomb.js';
import { ui, setText, setHTML, setStyle } from './ui.js';
import { camera, renderer } from './scene.js';
import { doorOpen, solids, nearDoor } from './world.js';
import { remotes, TEAM_COLOR, TEAM_CSS, TEAM_NAME, fmtTime } from './remotes.js';
import { pickupMeshes, esc } from './feedback.js';
import { rtt } from './net.js';
import { practiceBar } from './practice.js';
import { switchTo, cycleNade } from './weapons.js';
import './input.js'; // loaded first

// ================= HUD =================
const slotEls = {};
for (const w of WEAPON_ORDER) {
  const el = document.createElement('div');
  el.className = 'slot';
  // the key, a silhouette made from the game's own model (public/ui/w-*.png), and the name for the one in the hands
  el.innerHTML = `<b>${WEAPONS[w].slot}</b><i class="wi" style="--m:url(/ui/w-${w}.png)"></i><span class="sn">${WEAPONS[w].name}</span>`;
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); switchTo(w); });
  ui.slots.append(el);
  slotEls[w] = el;
}
const crossArms = [...ui.crosshair.querySelectorAll('line')];
const applyCrosshair = () => ui.crosshair.setAttribute('stroke', settings.crosshair);
applyCrosshair();
onChange(applyCrosshair);

let fpsAcc = 0, fpsFrames = 0, fps = 0, lastNadeShown = '';
let slotsKey = '', slotsAt = 0; // the bar steps back a few seconds after the last change in it
// which grenade the button on a phone throws: a tap on the small button beside it takes the next kind
const kindBtn = document.getElementById('t-nk');
kindBtn?.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); cycleNade(); });
const NADE_ICON = { he: '💥', smoke: '☁', flash: '✦' };
// For "show FPS": the slowest half-second of the last ten, how long the game took to open and
// how much it fetched over the network to do so (little on a repeat visit: the rest came from the cache).
const fpsLog = [];
let fast120 = 0, fast90 = 0;
const screenHz = () => (fast120 >= 6 ? 120 : fast90 >= 6 ? 90 : 0);
const DEBUG_STATS = new URLSearchParams(location.search).has('debug');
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
// The keys, once: a newcomer's first match opens with a short list at the left edge. It goes away
// by itself, and the full list stays in the menu under «Управление».
const KEYS_SEEN = 'arena-keys-seen';
let keyHelp = 0; // 0 not decided, 1 on screen, 2 done
function keyHelpTick() {
  if (keyHelp === 2 || !shared.playing || !me.alive) return;
  if (keyHelp === 1) return;
  let seen = true;
  try { seen = !!localStorage.getItem(KEYS_SEEN); } catch { /* private mode: no hint */ }
  if (seen || IS_TOUCH) { keyHelp = 2; return; }
  keyHelp = 1;
  const k = (...ids) => ids.map((id) => keyName(binds[id])).join(' ');
  const rows = [
    [k('forward', 'left', 'back', 'right'), 'движение'], [k('walk'), 'тихий шаг'], [k('jump'), 'прыжок'], [k('crouch'), 'присесть'],
    [k('fire'), 'огонь'], [k('aim'), 'прицел'], [k('reload'), 'перезарядка'],
    [`${k('slot1')}–${k('slot7')}`, 'оружие'], [k('nade'), 'граната'], [k('score'), 'счёт'], ['Esc', 'меню'],
  ];
  const el = document.getElementById('keyhelp');
  el.innerHTML = rows.map(([key, what]) => `<div><b>${esc(key)}</b>${what}</div>`).join('') + '<small>Все клавиши: меню → «Управление»</small>';
  el.classList.add('on');
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => {
    el.classList.remove('in');
    setTimeout(() => el.classList.remove('on'), 700);
    keyHelp = 2;
    try { localStorage.setItem(KEYS_SEEN, '1'); } catch { /* ignore */ }
  }, 14000);
}
// «Все против всех», next to the round clock: my place and kills, and the best of the others
function ffaBar(timer) {
  const rows = shared.lastSnap;
  const mine = rows.find((p) => p.id === me.id);
  if (!mine) return timer;
  const ahead = (a, b) => a.k > b.k || (a.k === b.k && a.d < b.d);
  let place = 1, lead = null;
  for (const p of rows) {
    if (p.id === me.id) continue;
    if (ahead(p, mine)) place++;
    if (!lead || ahead(p, lead)) lead = p;
  }
  const left = `<span class="ff mine">${place} место · убийств <b>${mine.k}</b></span>`;
  if (!lead) return left + timer;
  return left + timer + `<span class="ff">${place === 1 ? 'за вами' : 'лидер'}: ${esc(lead.n)} <b>${lead.k}</b></span>`;
}
const VEST_HERE = MAP.pickups.some((pk) => pk.type === 'armor');
function updateHUD(now, dt) {
  keyHelpTick();
  const radarOn = settings.showRadar && me.seq > 0 && !shared.endShown;
  document.body.classList.toggle('radar', radarOn);
  if (radarOn) radar.update(now, {
    teams: shared.teamMode, myTeam: me.team, foe: shared.teamMode && !bomb.on && me.team !== null ? bases[1 - me.team] : null,
    // «Бомба»: the two points, and the bomb once it is set (or lies where a terrorist can see it)
    marks: bomb.on ? SITES.map((p, i) => ({ x: p[0], z: p[2], text: SITE_NAME[i], color: bomb.pl && bomb.site === i ? '#ff3d2e' : '#ffa726' }))
      .concat(bomb.at && (bomb.pl || me.team === 0) ? [{ x: bomb.at[0], z: bomb.at[2], text: '●', color: '#ff3d2e', small: true }] : []) : null,
  });
  setText(ui.hp, me.hp);
  setStyle(ui.hpfill, 'width', `${Math.min(100, me.hp)}%`);
  setStyle(ui.hpfill, 'background', me.hp > 100 ? '#38bdf8' : me.hp > 60 ? '#4ade80' : me.hp > 30 ? '#facc15' : '#ef4444');
  // the vest: shown where one can be found on the map, and whenever one is worn (bought in «Бомба»)
  document.body.classList.toggle('vest', VEST_HERE || me.ar > 0 || me.hl);
  setText(ui.ar, me.ar);
  setStyle(ui.arfill, 'width', `${Math.min(100, me.ar)}%`);
  ui.arbox.classList.toggle('none', !(me.ar > 0) && !me.hl);
  ui.arbox.classList.toggle('nohelm', !me.hl);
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
    : def.type === 'nade' ? `${NADES[me.nk].short} × ${nadesOf()}` : '∞');
  let key = me.w;
  for (const w of WEAPON_ORDER) {
    const off = !owns(w) || (w === 'grenade' && nadesAll() <= 0);
    slotEls[w].classList.toggle('on', w === me.w);
    slotEls[w].classList.toggle('off', off);
    key += off ? '0' : '1';
  }
  key += `${me.nk}${me.nades}${me.sm}${me.fl}${me.alive ? 1 : 0}`;
  const clock = performance.now();
  if (key !== slotsKey) { slotsKey = key; slotsAt = clock; }
  ui.slots.classList.toggle('idle', !IS_TOUCH && clock - slotsAt > 3500);
  if (me.w !== 'grenade' || !me.nadeAiming) keepNadeKind();
  const nadeKey = `${me.nk}${me.nades}${me.sm}${me.fl}`;
  if (lastNadeShown !== nadeKey) {
    lastNadeShown = nadeKey;
    // all three kinds with what is left of each; the one in the hand is bright
    slotEls.grenade.innerHTML = `<b>${WEAPONS.grenade.slot}</b><i class="wi" style="--m:url(/ui/w-grenade.png)"></i><span class="sn nks">` + NADE_KINDS.map((k) => `<i class="nk${k === me.nk ? ' on' : ''}${nadesOf(k) ? '' : ' no'}">${NADES[k].short} ${nadesOf(k)}</i>`).join('') + '</span>';
    if (kindBtn) { kindBtn.textContent = NADE_ICON[me.nk]; kindBtn.dataset.k = me.nk; }
    const g = document.getElementById('t-nade'); if (g) g.dataset.k = me.nk;
  }

  const scoped = me.w === 'sniper' && shared.aiming && camera.fov < 30;
  setStyle(ui.scope, 'display', scoped ? 'block' : 'none');
  setStyle(ui.crosshair, 'display', scoped || (shared.aiming && def.type === 'gun') ? 'none' : 'block');

  // The screen's own rate: frame times are whole steps of it, so a few frames that came faster
  // than 1/100 s (1/75 s) prove a 120 Hz (90 Hz) screen even when the game mostly runs slower.
  if (dt > 0.004 && dt < 0.01) fast120++; else if (dt > 0.004 && dt < 1 / 75) fast90++;
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.5) {
    fps = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0;
    ui.stats.style.display = settings.showStats ? 'block' : 'none';
    fpsLog.push(fps); if (fpsLog.length > 20) fpsLog.shift();
    // players see two numbers; the long line (slowest half-second, load time, textures) is for ?debug
    ui.stats.textContent = DEBUG_STATS
      ? `FPS ${fps} (мин ${Math.min(...fpsLog)}, экран ${screenHz() || '60?'} Гц) · Пинг ${Math.round(rtt)} мс · Онлайн ${shared.lastSnap.length}${loadInfo()} · Текстур ${renderer.info.memory.textures}`
      : `FPS ${fps}${screenHz() > fps + 15 ? ` из ${screenHz()}` : ''} · Пинг ${Math.round(rtt)} мс`;
    const nb = shared.lastSnap.filter((p) => p.b === 1).length; // b: 2 is a target of the firing range
    ui.botCount.textContent = nb ? `(в игре: ${nb})` : '';
  }

  // Round timer (and team score) at the top of the screen
  setStyle(ui.teamScore, 'display', (me.seq > 0 || bomb.on) && shared.timeLeft !== null ? 'flex' : 'none');
  if (shared.timeLeft !== null) {
    const t = shared.timeLeft >= 0 ? fmtTime(shared.timeLeft) : 'итоги';
    const timer = `<span class="time${shared.timeLeft >= 0 && shared.timeLeft <= 60 ? ' low' : ''}">${t}</span>`;
    const bb = bomb.on && shared.timeLeft >= 0 ? bombBar(fmtTime) : null; // «Бомба»: rounds won, the round's clock, who is still alive
    // how many of each side are still alive: one mark per fighter (lit while alive) and the number, at the outer ends of the bar
    const side = [[0, 0], [0, 0]]; // [alive, all] by side
    if (shared.teamMode) for (const p of shared.lastSnap) if (p.tm === 0 || p.tm === 1) { side[p.tm][1]++; if (p.a) side[p.tm][0]++; }
    const men = (t) => { const [a, n] = side[t]; return `<span class="al a${t}${a ? '' : ' none'}" title="Живы: ${a} из ${n}"><u>${Array.from({ length: Math.min(n, 8) }, (_, i) => `<i${i < a ? ' class="on"' : ''}></i>`).join('')}</u><b>${a}</b><small>/${n}</small></span>`; };
    setHTML(ui.teamScore, shared.mode === 'practice' ? practiceBar(fmtTime) : bb
      ? `${men(0)}<span class="t0${me.team === 0 ? ' mine' : ''}">${TEAM_NAME[0].toUpperCase()} <b>${shared.teamScore[0]}</b></span>${bb.clock}`
        + `<span class="t1${me.team === 1 ? ' mine' : ''}"><b>${shared.teamScore[1]}</b> ${TEAM_NAME[1].toUpperCase()}</span>${men(1)}`
      : shared.teamMode
      ? `${men(0)}<span class="t0${me.team === 0 ? ' mine' : ''}">${TEAM_NAME[0].toUpperCase()} <b>${shared.teamScore[0]}</b></span>${timer}`
        + `<span class="t1${me.team === 1 ? ' mine' : ''}"><b>${shared.teamScore[1]}</b> ${TEAM_NAME[1].toUpperCase()}</span>${men(1)}`
      : shared.mode === 'gun' ? raceBar(timer) : shared.mode === 'ffa' ? ffaBar(timer) : timer);
    if (shared.endShown && shared.timeLeft < 0) setText(ui.endTimer, `${bomb.on ? 'Новый матч' : 'Новый раунд'} через ${-shared.timeLeft} сек`);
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
      + `<span>Игроков <b>${people}</b></span><span>${shared.mode === 'practice' ? 'Мишеней' : 'Ботов'} <b>${shared.lastSnap.length - people}</b></span>`
      + (shared.teamMode ? `<span style="color:${TEAM_CSS[0]}">${TEAM_NAME[0]} <b>${shared.teamScore[0]}</b></span><span style="color:${TEAM_CSS[1]}">${TEAM_NAME[1]} <b>${shared.teamScore[1]}</b></span>` : '')
      + (shared.timeLeft !== null && shared.timeLeft >= 0 ? `<span>Раунд <b>${bomb.on ? bomb.n : fmtTime(shared.timeLeft)}</b></span>` : ''));
    const rows = [...shared.lastSnap].sort((a, b) => (shared.teamMode ? (a.tm ?? 0) - (b.tm ?? 0) : 0) || (b.lv ?? 0) - (a.lv ?? 0) || b.k - a.k || a.d - b.d);
    setHTML(ui.sbBody, rows.map((p) => {
      const ping = p.b === 2 ? '—' : p.b ? 'BOT' : p.id === me.id ? Math.round(rtt) : p.r;
      const style = shared.teamMode ? ` style="border-left:4px solid ${TEAM_CSS[p.tm ?? 0]}"` : '';
      return `<tr class="${p.id === me.id ? 'me' : ''}${p.b ? ' bot' : ''}${bomb.on && !p.a ? ' out' : ''}"><td${style}>${esc(p.n)}${p.s === 'f' ? ' ♀' : ''}</td>`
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
