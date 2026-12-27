// Radio: the menu of orders to the bots of my side, what is said on the air, and the order in force.
// Opened with a key (Z), a button on a phone, or the right stick's click on a gamepad; an order is
// picked with its number, a tap, or the D-pad and the jump button.
import { RADIO_BY_ID, RADIO_ACK, radioFor } from '../radio.js';
import { binds, keyName, onBindsChange } from '../keybinds.js';
import { play, say } from '../audio.js';
import { IS_TOUCH } from '../touch.js';
import { shared, late } from './state.js';
import { me } from './player.js';
import { toast, esc, nameOf, posOf, whoOf } from './feedback.js';

const box = document.getElementById('radio'), menu = document.getElementById('radio-menu');
const nowEl = document.getElementById('radio-now'), log = document.getElementById('radio-log');
const OPEN_MS = 7000; // the menu closes by itself
let open = false, sel = -1, closeAt = 0, order = { c: '', by: 0 };
let list = [];

function draw() {
  box.classList.toggle('open', open);
  document.body.classList.toggle('radio-open', open);
  if (!open) return;
  const hint = IS_TOUCH ? 'Нажмите на команду' : `${esc(keyName(binds.radio))} закрыть`;
  menu.innerHTML = '<div class="rt">Радио · команды ботам</div>'
    + list.map((c, i) => `<div class="ri${i === sel ? ' sel' : ''}${c.id === order.c ? ' cur' : ''}" data-n="${i + 1}"><b>${i + 1}</b>${c.label}</div>`).join('')
    + `<div class="rh">${hint}</div>`;
}
function drawOrder() {
  const c = RADIO_BY_ID[order.c];
  nowEl.classList.toggle('on', !!c);
  if (c) nowEl.innerHTML = order.by === me.id ? `Боты ${c.now}` : `${nameOf(order.by)} приказал ботам: ${c.label.toLowerCase()}`;
  if (open) draw();
}
function line(html) {
  const el = document.createElement('div');
  el.innerHTML = html;
  log.append(el);
  while (log.children.length > 4) log.firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 600); }, 4500);
}

function openRadio() {
  if (!shared.playing) return;
  if (!shared.teamMode) { toast('Радио: в этом режиме каждый сам за себя'); return; }
  if (!me.alive) { toast('Команды по радио можно давать, пока вы живы'); return; }
  list = radioFor(shared.mode);
  open = true; sel = -1; closeAt = performance.now() + OPEN_MS;
  play('ui_click', { vol: 0.5, bus: 'ui' });
  draw();
}
function closeRadio() { if (open) { open = false; draw(); } }
function toggleRadio() { if (open) closeRadio(); else openRadio(); }
/** The order under this number goes on the air. True when the menu was open (the press is used up). */
function radioPick(n) {
  if (!open) return false;
  const c = list[n - 1];
  if (c) { late.sendMsg({ t: 'radio', c: c.id }); closeRadio(); }
  return true;
}
// A gamepad walks the list and confirms
function radioMove(d) { if (open) { sel = (Math.max(sel, d > 0 ? -1 : 0) + d + list.length) % list.length; closeAt = performance.now() + OPEN_MS; draw(); } }
function radioConfirm() { if (open && sel >= 0) radioPick(sel + 1); }
function radioTick(now) {
  if (open && (now >= closeAt || !shared.playing || !me.alive)) closeRadio();
  document.body.classList.toggle('has-radio', !!shared.teamMode); // the phone's radio button is there only when there is a side to talk to
}

// From the server: somebody of my side spoke on the radio, or the server tells me why nobody heard
const NOBODY = {
  solo: 'Радио: в этом режиме каждый сам за себя', dead: 'Команды по радио можно давать, пока вы живы',
  none: 'В вашей команде нет ботов: добавьте их в меню', down: 'Все ваши боты выбыли, приказ услышат, когда вернутся',
};
function radioHeard(m) {
  if (NOBODY[m.c]) { toast(NOBODY[m.c]); return; }
  const c = RADIO_BY_ID[m.c], mine = m.id === me.id;
  const text = c ? c.say : m.c === 'ok' ? RADIO_ACK[m.a] || RADIO_ACK[0] : null;
  if (!text) return;
  play('radio_on', { vol: 0.5, bus: 'ui' });
  line(`<i>📻</i><b>${nameOf(m.id)}:</b> ${text}`);
  // the soldier's own «вперёд!» for the orders that start a move
  if (c && (c.id === 'push' || c.id === 'follow')) say(whoOf(m.id), 'go', mine ? {} : { at: posOf(m.id) });
}
function radioOrder(m) {
  order = { c: typeof m.c === 'string' ? m.c : '', by: m.by };
  drawOrder();
}
function radioReset() { order = { c: '', by: 0 }; closeRadio(); drawOrder(); }

menu.addEventListener('pointerdown', (e) => {
  const row = e.target.closest('.ri');
  if (!row) return;
  e.preventDefault(); e.stopPropagation();
  navigator.vibrate?.(10);
  radioPick(Number(row.dataset.n));
});
onBindsChange(() => { if (open) draw(); });

export const radioOpen = () => open;
export { openRadio, closeRadio, toggleRadio, radioPick, radioMove, radioConfirm, radioTick, radioHeard, radioOrder, radioReset };
