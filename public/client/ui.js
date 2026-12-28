// The page around the game: menu elements, the choice of map, mode, side and character, small page helpers.
import { MAP, MAPS, MODES, MODE_NAME, BOMB_SITES, teamsIn, modesOf } from '../map.js';
import { MATCH } from '../economy.js';
import { room } from '../room.js';
import { SKINS, SKIN, skinFor } from '../skins.js';
import { WEAPON_SKINS, SKINNED, readWeaponSkins } from '../weapon-skins.js';
import { applyHands } from '../people.js';
import { rewardFor } from '../progress.js';
import { canWear, proof, onProgress, showReward } from './profile.js';
import { shared, late } from './state.js';
import { me } from './player.js';

// ================= DOM =================
const $ = (id) => document.getElementById(id);
const ui = {
  overlay: $('overlay'), name: $('name'), play: $('play'), status: $('status'),
  settingsBtn: $('open-settings'), settings: $('settings'),
  hp: $('hp'), hpfill: $('hpfill'), ar: $('ar'), arfill: $('arfill'), arbox: $('arbox'), ammo: $('ammo'), wname: $('wname'), slots: $('slots'),
  hit: $('hitmarker'), zone: $('hitzone'), dmg: $('damage'), flash: $('flashbang'), feed: $('killfeed'), center: $('center-msg'),
  sb: $('scoreboard'), sbBody: $('sb-body'), sbStats: $('sb-stats'), stats: $('stats'), scope: $('scope'), crosshair: $('crosshair'),
  toast: $('toast'), boosts: $('boosts'), fxglow: $('fxglow'), botDiff: $('bot-diff'), botAdd: $('bot-add'), botAdd3: $('bot-add3'), botClear: $('bot-clear'), botCount: $('bot-count'),
  setup: $('setup'), teamRow: $('team-row'), teamScore: $('teamscore'), hint: $('hint'), sub: $('sub'),
  end: $('endscreen'), endTitle: $('end-title'), endSub: $('end-sub'), endBody: $('end-body'), endTimer: $('end-timer'),
  scoreBtn: $('open-score'), sbClose: $('sb-close'),
};
// Match choices made in the menu before joining
shared.teamMode = false; shared.mode = 'ffa'; // the mode of the match I am in
const choice = {
  // the firing range is played in the training mode only (modesOf), whatever was chosen before
  mode: modesOf(MAP.id).includes(localStorage.getItem('arena-mode')) ? localStorage.getItem('arena-mode') : modesOf(MAP.id)[0],
  team: ['0', '1'].includes(localStorage.getItem('arena-team')) ? Number(localStorage.getItem('arena-team')) : -1,
  // one chosen character per side, and which of the two I wear in a match without teams
  // (with teams the team decides)
  chs: (() => {
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem('arena-chars')) || []; } catch { /* first visit */ }
    const f = localStorage.getItem('arena-skin') === 'f'; // the choice made before there were skins
    return [0, 1].map((s) => skinFor(saved[s] || (f ? ['gang-f', 'police-f'][s] : undefined), s).id);
  })(),
  // the finish on each weapon that has finishes ('' = standard)
  wsk: (() => { try { return readWeaponSkins(JSON.parse(localStorage.getItem('arena-wskins'))); } catch { return readWeaponSkins(); } })(),
  look: ['0', '1'].includes(localStorage.getItem('arena-look')) ? Number(localStorage.getItem('arena-look')) : Math.random() < 0.5 ? 0 : 1,
};
// The same rows work before joining (choices are remembered) and in the pause menu, where nothing
// happens until the player confirms with the button below them
const SIDE_NAMES = ['Террористы', 'Спецназ'];
// where each side starts, by map
const SIDES_OF = { villa: ['дом', 'улица'], desert: ['север', 'юг'], fort: ['север', 'юг'], ski: ['вершина', 'площадь'] };
const MAP_LABEL = { villa: 'Вилла', desert: 'Пустыня', fort: 'Форт', office: 'Башня', ski: 'Лавина', metro: 'Метро', baikonur: 'Байконур', range: 'Полигон' };
const segs = [];
shared.pickedMap = MAP.id;
function syncSetup() {
  { // a map decides which modes there are: leaving the firing range brings back the mode played before it
    const can = modesOf(shared.pickedMap), saved = localStorage.getItem('arena-mode');
    if (!can.includes(choice.mode)) choice.mode = can.includes(saved) ? saved : can[0];
    $('mode-seg').parentElement.style.display = can.length > 1 ? '' : 'none';
    for (const b of $('mode-seg').querySelectorAll('button')) b.style.display = can.includes(b.dataset.v) ? '' : 'none'; // the Fort: no bomb and no weapon race
    const here = MAP.id === 'range';
    $('practice-go').textContent = !here ? 'На полигон' : me.id ? 'Вернуться к стрельбе' : 'Начать тренировку';
    $('practice-note').textContent = here ? 'Вы на полигоне. Чтобы вернуться в бой, выберите карту в разделе «Игра».' : '';
  }
  for (const f of segs) f();
  ui.teamRow.style.display = teamsIn(choice.mode) ? '' : 'none';
  $('mode-note').textContent = choice.mode === 'gun' ? 'За каждые два убийства новое оружие: автомат, дробовик, гранатомёт, снайперка, пистолет. Последний шаг нож: одно убийство ножом, и вы победили. Удар ножом отнимает у врага уровень.'
    : choice.mode === 'bomb' ? `Раунды с одной жизнью. Террористы несут бомбу на точку A или B и закладывают её, спецназ мешает или обезвреживает. Оружие, бронежилет и гранаты покупаются за деньги: их дают за убийства и раунды. Через ${MATCH.half} раундов стороны меняются, матч до ${MATCH.win} побед.` : '';
  const tb = $('team-seg').querySelectorAll('button');
  const swap = choice.mode === 'bomb' && BOMB_SITES[shared.pickedMap]?.swap; // there the sides start at each other's bases
  (SIDES_OF[shared.pickedMap] || SIDES_OF.desert).forEach((where, i, all) => { tb[i].textContent = `${SIDE_NAMES[i]} · ${swap ? all[1 - i] : where}`; });
  // characters: any of the four without teams; with teams only those of the chosen side
  const tdm = teamsIn(choice.mode), side = tdm ? choice.team : choice.look;
  for (const b of $('char-seg').querySelectorAll('button')) {
    const s = SKIN[b.dataset.v].side;
    b.style.display = tdm && side >= 0 && s !== side ? 'none' : '';
    b.classList.toggle('on', b.dataset.v === choice.chs[s] && (side < 0 || s === side));
    b.classList.toggle('lock', !canWear('char', null, b.dataset.v));
  }
  for (const h of $('char-seg').querySelectorAll('.side')) h.style.display = tdm && side >= 0 && Number(h.dataset.side) !== side ? 'none' : '';
  $('char-note').textContent = !tdm ? '' : side < 0 ? 'Выберите бойца для каждой стороны: наденете того, в чью команду попадёте'
    : `Бойцы стороны «${SIDE_NAMES[side]}». Сторона выбирается в разделе «Игра»`;
  if (!me.id) ui.sub.textContent = `${MAP.name} · ${MODE_NAME[choice.mode]}`; // what «Играть» starts
  const inGame = !!me.id, moving = inGame && (shared.pickedMap !== MAP.id || choice.mode !== shared.mode);
  const changed = moving || (inGame && shared.teamMode && choice.team !== me.team);
  ui.setup.classList.toggle('ingame', inGame);
  ui.setup.classList.toggle('changed', changed);
  if (changed) $('apply').textContent = moving
    ? `${room.code ? 'Перенести комнату' : 'Перейти'}: ${(MAP_LABEL[shared.pickedMap] || shared.pickedMap)} · ${MODE_NAME[choice.mode]}`
    : `Перейти в команду «${MAP.teamNames[choice.team]}»`;
}
function bindSeg(id, key, store, parse = (v) => v) {
  const seg = $(id);
  segs.push(() => { for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', parse(b.dataset.v) === choice[key]); });
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    choice[key] = parse(b.dataset.v);
    if (key === 'mode' && me.id && choice.team < 0) choice.team = 0;
    if (!me.id) localStorage.setItem(store, b.dataset.v);
    syncSetup();
  });
}
// The page is built for one map, so another map (or mode) means loading the page again
function openMap(id) {
  if (modesOf(id)[0] !== 'practice') localStorage.setItem('arena-map', id); // the firing range is a visit: the next time the game opens on the last real map
  localStorage.setItem('arena-name', ui.name.value.trim().slice(0, 16));
  const u = new URL(location.href);
  u.searchParams.set('map', id);
  u.searchParams.delete('room'); // a room plays on its own map; picking another one here means a public match
  location.href = u.toString();
}
{
  const seg = $('map-seg');
  segs.push(() => { for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === shared.pickedMap); });
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.v === shared.pickedMap) return;
    if (!me.id) { openMap(b.dataset.v); return; }
    shared.pickedMap = b.dataset.v;
    syncSetup();
  });
}
$('apply').onclick = () => {
  if (shared.pickedMap === MAP.id && choice.mode === shared.mode) {
    late.sendMsg({ t: 'team', team: choice.team });
    ui.play.click(); // back into the match
    return;
  }
  if (MODES.includes(choice.mode)) localStorage.setItem('arena-mode', choice.mode);
  if (teamsIn(choice.mode)) localStorage.setItem('arena-team', choice.team);
  // someone who played with bots and nobody else gets the same number of bots over there
  const nb = shared.lastSnap.filter((p) => p.b === 1).length;
  if (nb && shared.lastSnap.filter((p) => !p.b).length === 1) sessionStorage.setItem('arena-bots', JSON.stringify({ n: nb, diff: ui.botDiff.value }));
  // a room moves as a whole: the server sends everyone in it to the new map
  if (room.code) { late.sendMsg({ t: 'roomset', map: shared.pickedMap, mode: choice.mode }); return; }
  late.hangUp();
  openMap(shared.pickedMap);
};
bindSeg('mode-seg', 'mode', 'arena-mode');
// «Тренировка»: the firing range, with its own section of the menu
$('practice-go').onclick = () => {
  if (MAP.id === 'range') { ui.play.click(); return; }
  if (!me.id) { openMap('range'); return; }
  shared.pickedMap = 'range'; choice.mode = 'practice';
  $('apply').onclick(); // from a match: the same way as to any other map (a room goes there together)
};
bindSeg('team-seg', 'team', 'arena-team', Number);
// The character I wear right now, and first-person hands to match
// What is not opened yet (public/progress.js) carries a lock and the level or task that opens it
const lockTag = (kind, w, id) => { const r = rewardFor(kind, w, id); return r ? `<u>${r.level ? `Ур. ${r.level}` : 'Задание'}</u>` : ''; };
const skinMsg = () => ({ t: 'skin', ch: choice.chs, look: choice.look, wsk: choice.wsk, ...proof() });
// Choices that are not open (any more: the test switch was turned off) go back to the standard ones
function keepOpen() {
  let changed = false;
  choice.chs.forEach((id, s) => { if (!canWear('char', null, id)) { choice.chs[s] = skinFor(undefined, s).id; changed = true; } });
  for (const w of SKINNED) if (choice.wsk[w] && !canWear('wskin', w, choice.wsk[w])) { choice.wsk[w] = ''; changed = true; }
  return changed;
}
keepOpen();
const myChar = () => SKIN[choice.chs[shared.teamMode ? me.team ?? 0 : choice.look]];
function myHands() { const c = myChar(); applyHands(me.id, c.f ? 'f' : 'm', c.side, c.hands); }
// the two sides stand under their own headings
$('char-seg').innerHTML = [0, 1].map((side) => `<span class="side" data-side="${side}">${SIDE_NAMES[side]}</span>` + SKINS.filter((s) => s.side === side).map((s) => `<button data-v="${s.id}" style="background-image:url(/ui/char-${s.id}.jpg)"><b>${s.name}</b>${lockTag('char', null, s.id)}</button>`).join('')).join('');
$('char-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.classList.contains('lock')) { showReward('char', null, b.dataset.v); return; }
  const s = SKIN[b.dataset.v].side;
  choice.chs[s] = b.dataset.v;
  localStorage.setItem('arena-chars', JSON.stringify(choice.chs));
  if (!teamsIn(choice.mode)) { choice.look = s; localStorage.setItem('arena-look', s); }
  if (me.id) { // already in a match: the others see the new character at once
    late.sendMsg(skinMsg());
    myHands();
  }
  syncSetup();
});
// Finishes of the weapons: one row of pictures per weapon, the first is the standard look
const WEAPON_LABEL = { rifle: 'Автомат', sniper: 'Снайперка', knife: 'Нож' };
$('wskin-seg').innerHTML = SKINNED.map((w) => `<div class="wgroup"><span>${WEAPON_LABEL[w]}</span><div class="seg" data-w="${w}">${
  [{ id: '', name: 'Стандарт' }, ...WEAPON_SKINS[w]].map((s) => `<button data-v="${s.id}" style="background-image:url(/ui/wskin-${w}${s.id && '-'}${s.id}.jpg)"><b>${s.name}</b>${lockTag('wskin', w, s.id)}</button>`).join('')}</div></div>`).join('');
function syncFinishes() {
  for (const b of $('wskin-seg').querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.v === choice.wsk[b.parentElement.dataset.w]);
    b.classList.toggle('lock', !canWear('wskin', b.parentElement.dataset.w, b.dataset.v));
  }
}
syncFinishes();
$('wskin-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.classList.contains('lock')) { showReward('wskin', b.parentElement.dataset.w, b.dataset.v); return; }
  choice.wsk[b.parentElement.dataset.w] = b.dataset.v;
  localStorage.setItem('arena-wskins', JSON.stringify(choice.wsk));
  syncFinishes();
  late.dressMine?.(); // in my hands at once; the others see it with the next snapshot
  if (me.id) late.sendMsg(skinMsg());
});
// A new level, a finished task or the test switch: the locks are drawn again; what closed is taken off
onProgress(() => {
  const changed = keepOpen();
  if (changed) {
    localStorage.setItem('arena-chars', JSON.stringify(choice.chs));
    localStorage.setItem('arena-wskins', JSON.stringify(choice.wsk));
    late.dressMine?.();
  }
  if (me.id) { late.sendMsg(skinMsg()); if (changed) myHands(); }
  syncFinishes();
  syncSetup();
});
ui.name.value = localStorage.getItem('arena-name') || '';

function flashScreen(el, opacity, fade) {
  el.style.transition = 'none';
  el.style.opacity = opacity;
  requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = `opacity ${fade}s`; el.style.opacity = 0; }));
}
// Bots: added on the server, shared by everyone in the match
const pendingBots = [];
// The HUD is written every frame, but the page is only touched when a value changes:
// rewriting text, HTML or styles forces the browser to recalculate layout each frame.
const setText = (el, v) => { v = String(v); if (el._t !== v) { el._t = v; el.textContent = v; } };
const setHTML = (el, v) => { if (el._h !== v) { el._h = v; el.innerHTML = v; } };
const setStyle = (el, k, v) => { if (el.style[k] !== v) el.style[k] = v; };

export { $, ui, choice, MAP_LABEL, syncSetup, myChar, myHands, flashScreen, pendingBots, setText, setHTML, setStyle };
