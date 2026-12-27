// Money on this device, in the modes where weapons are bought (see ../economy.js and server/economy.js):
// what I have, the shop, and the line with the money and the vest next to the health.
import { WEAPONS } from '../map.js';
import { SHOP, SHOP_BY_ID, FREE_GUNS, GUN_BEST, priceOf } from '../economy.js';
import { play } from '../audio.js';
import { binds, keyName } from '../keybinds.js';
import { IS_TOUCH } from '../touch.js';
import { shared, late } from './state.js';
import { me } from './player.js';
import { toast } from './feedback.js';

const $ = (id) => document.getElementById(id);
// What the server last said: money, guns bought, the vest; free: a warm-up, nothing is counted.
// openUntil: the shop's clock in this page's time; menu: the shop is on the screen
const eco = shared.eco = { on: false, free: true, m: 0, g: [], ar: 0, hl: false, kit: false, openUntil: 0, menu: false };
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const money = (n) => `$${n}`;
const WHY = {
  kill: 'за убийство', team: 'команде за убийство', win: 'за победу в раунде', loss: 'за проигранный раунд',
  plant: 'за бомбу', defuse: 'за обезвреживание',
};

const isOpen = (now = performance.now()) => eco.on && !eco.free && me.alive && (shared.frozen || now < eco.openUntil);
const best = () => GUN_BEST.find((w) => me.has?.[w]) || 'knife';

function onEco(m) {
  const now = performance.now();
  eco.on = true;
  document.body.classList.add('eco');
  if (m.free) { eco.free = true; eco.menu = false; return; } // 'spawn' has already put everything in my hands
  Object.assign(eco, { free: false, m: m.m, g: m.g || [], ar: m.ar || 0, hl: !!m.hl, kit: !!m.kit });
  if (m.open >= 0) eco.openUntil = now + m.open;
  me.has = Object.fromEntries([...FREE_GUNS, ...eco.g].map((w) => [w, true]));
  if (m.arm) { // a new round: the best of what I own comes into my hands
    me.w = best(); me.prevW = me.w === 'pistol' ? 'knife' : 'pistol';
    me.nadeAiming = false; me.quickFrom = null;
  } else if (me.w !== 'grenade' && !me.has[me.w]) me.w = best();
  if (m.ok) {
    const it = SHOP_BY_ID[m.ok];
    play('gunpick', { vol: 0.8 });
    toast(`Куплено: ${it.name}`);
    if (it.kind === 'gun') {
      const d = WEAPONS[it.w];
      me.ammo[it.w] = d.mag; me.reserve[it.w] = d.reserve;
      if (!me.nadeAiming) late.switchTo(it.w);
    }
  }
  if (m.no) { play('ui_click', { vol: 0.5, bus: 'ui' }); toast(m.no); }
  if (m.why === 'saved') toast('Время вышло, а вы живы: за этот раунд денег нет');
  else if (m.d > 0) {
    const el = $('eco-d');
    el.textContent = `+${money(m.d)} ${WHY[m.why] || ''}`;
    el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
  }
}
// The match is left: nothing of it stays on the screen
function ecoOff() {
  Object.assign(eco, { on: false, free: true, menu: false, g: [], m: 0, ar: 0 });
  document.body.classList.remove('eco', 'can-buy', 'shop');
}

function buy(id) { late.sendMsg({ t: 'buy', i: id }); }
// The shop key
function toggleShop() {
  if (!eco.on || eco.free) return;
  if (!eco.menu && !isOpen()) { toast(me.alive ? 'Магазин закрыт: он работает в начале раунда' : 'Магазин откроется в начале раунда'); return; }
  eco.menu = !eco.menu;
  play('ui_click', { vol: 0.5, bus: 'ui' });
}
// A key while the shop is on the screen: the number of a thing buys it. Returns true when the key was for the shop.
function buyKey(code) {
  if (!eco.menu) return false;
  const k = /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1];
  const i = k === undefined ? -1 : KEYS.indexOf(k);
  if (i < 0 || !SHOP[i]) return false;
  buy(SHOP[i].id);
  return true;
}

const panel = $('buy'), list = $('buy-list');
list.addEventListener('pointerdown', (e) => { // a tap on a row (phones; the mouse is busy aiming)
  const row = e.target.closest('[data-id]');
  if (row) { e.preventDefault(); e.stopPropagation(); buy(row.dataset.id); }
});
$('buy-close').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); eco.menu = false; });
$('t-buy').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); toggleShop(); });

let shown = '', shownHead = '', line = '';
function ecoFrame(now) {
  if (!eco.on) return;
  const open = isOpen(now), live = !eco.free;
  if (eco.menu && !open) eco.menu = false;
  document.body.classList.toggle('can-buy', open && shared.playing);
  document.body.classList.toggle('shop', eco.menu && shared.playing);
  const left = shared.frozen ? 0 : Math.max(0, Math.ceil((eco.openUntil - now) / 1000));
  // next to the health: money, the vest, and while the shop is open, how to get there
  const text = !live ? '' : `<b>${money(eco.m)}</b>`
    + (eco.ar > 0 ? `<span>🛡 ${eco.ar}${eco.hl ? ' +шлем' : ''}</span>` : '')
    + (eco.kit ? '<span>✂ набор сапёра</span>' : '')
    + (open && !eco.menu ? `<i>${IS_TOUCH ? '🛒' : keyName(binds.buy)}: магазин${left ? ` · ${left} с` : ''}</i>` : '');
  if (text !== line) { line = text; $('eco-line').innerHTML = text; }
  if (!eco.menu) return;
  const rows = SHOP.map((it, i) => {
    const r = priceOf(it, { money: eco.m, guns: Object.fromEntries(eco.g.map((w) => [w, true])), armor: eco.ar, helmet: eco.hl, kit: eco.kit }, me.team ?? 0, me);
    const price = r.cost === null ? r.why : money(r.cost);
    return `<div class="${r.why ? 'no' : ''}" data-id="${it.id}"><b>${KEYS[i]}</b><span>${it.name}</span><em>${price}</em></div>`;
  }).join('');
  const head = `${eco.m}|${left}`;
  if (head !== shownHead) {
    shownHead = head;
    $('buy-money').textContent = money(eco.m);
    $('buy-left').textContent = left ? `закроется через ${left} с` : 'открыт до начала раунда и ещё 20 с';
  }
  if (rows !== shown) { shown = rows; list.innerHTML = rows; } // only when something changed: a finger may be on a row
}
$('buy-foot').textContent = IS_TOUCH ? 'Нажмите на товар. Оружие остаётся у вас, пока вы живы' : 'Цифра: купить. Оружие остаётся у вас, пока вы живы';

export { eco, onEco, ecoOff, toggleShop, buyKey, ecoFrame };
