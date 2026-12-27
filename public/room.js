// Rooms for friends: a private match behind a four-digit code.
// This file owns the "С друзьями" row of the menu and remembers which room the page is in or is
// about to enter, and the list of games being played now. main.js does the networking and calls joined() / failed() with the server's answer.
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const fromUrl = params.get('room');

export const room = {
  // what the next connection asks for: a code, 'new' (open a room of my own) or null (public match)
  want: /^\d{4}$/.test(fromUrl) || fromUrl === 'new' ? fromUrl : null,
  code: null, // the room I am in
  // a room I open: listed for everyone to walk in, or closed, where the code is the password
  open: localStorage.getItem('arena-room-open') === '1',
  isOpen: false, // the room I am in is an open one
};
const MAP_LABEL = { villa: 'Вилла', desert: 'Пустыня', fort: 'Форт', office: 'Башня', metro: 'Метро', ski: 'Лавина', baikonur: 'Байконур' };
let inGame = false;
const els = { idle: $('room-idle'), wait: $('room-wait'), on: $('room-on'), msg: $('room-msg'), input: $('room-code') };

function link() {
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set('room', room.code);
  u.searchParams.set('map', new URLSearchParams(location.search).get('map') || '');
  return u.toString();
}
function draw() {
  els.idle.hidden = !!(room.code || room.want);
  $('room-idle2').hidden = els.idle.hidden;
  els.wait.hidden = !!room.code || !room.want;
  els.on.hidden = !room.code;
  if (!els.wait.hidden) {
    $('room-wait-t').textContent = room.want === 'new'
      ? 'Комната будет создана, когда вы нажмёте «Играть»'
      : `Комната ${room.want}: нажмите «Играть», чтобы войти`;
  }
  if (room.code) {
    $('room-num').textContent = room.code;
    $('room-kind').textContent = room.isOpen ? 'Открытая комната' : 'Закрытая комната, код';
  }
  for (const b of $('room-open-seg').querySelectorAll('button')) b.classList.toggle('on', (b.dataset.v === '1') === room.open);
}
export function say(text = '') { els.msg.textContent = text; }

// Open the page again for a room (a page is built for one map, and one connection is one match)
export function go(code, map) {
  const u = new URL(location.href);
  if (code) u.searchParams.set('room', code); else u.searchParams.delete('room');
  if (map) u.searchParams.set('map', map);
  location.href = u.toString();
}
// The server let me in
export function joined(code, map, open) {
  room.code = code;
  room.isOpen = !!open;
  room.want = code;
  inGame = true;
  const u = new URL(location.href);
  u.searchParams.set('room', code);
  u.searchParams.set('map', map);
  history.replaceState(null, '', u);
  say();
  draw();
}
export function inPublic() { inGame = true; }
// The server refused: no such room, the room is full, or no room is free
export function failed(text) {
  room.want = room.code = null;
  const u = new URL(location.href);
  u.searchParams.delete('room');
  history.replaceState(null, '', u);
  say(text);
  draw();
}

// ---------- the games being played now ----------
let listUrl = '', listTimer = null, enterRoom = null;
function drawList(data) {
  const box = $('room-list');
  box.textContent = '';
  const rows = (data?.list || []).filter((g) => g.code !== room.code || !room.code);
  if (!data) { box.innerHTML = '<div class="none">Список игр недоступен: сервер не отвечает или просыпается</div>'; return; }
  if (!rows.length) { box.innerHTML = '<div class="none">Пока никто не играет. Создайте комнату и позовите друзей</div>'; return; }
  for (const g of rows) {
    const row = document.createElement('div');
    row.className = 'game';
    const name = document.createElement('b');
    name.textContent = g.pub ? 'Общий матч' : `${g.open ? '' : '🔒 '}Комната: ${g.name || 'без имени'}`;
    const what = document.createElement('span');
    what.textContent = `${MAP_LABEL[g.map] || g.map} · ${g.mode === 'tdm' ? 'команды' : g.mode === 'gun' ? 'гонка вооружений' : g.mode === 'bomb' ? 'бомба' : g.mode === 'practice' ? 'тренировка' : 'все против всех'}`;
    const n = document.createElement('span');
    n.className = 'n';
    n.textContent = g.max ? `${g.players} / ${g.max}` : `${g.players}`;
    const btn = document.createElement('button');
    btn.className = 'btn-secondary';
    btn.textContent = g.open ? 'Войти' : 'Ввести код';
    btn.disabled = !!g.max && g.players >= g.max;
    btn.onclick = () => {
      if (g.pub) { localStorage.setItem('arena-mode', g.mode); localStorage.setItem('arena-map', g.map); go(null, g.map); }
      else if (g.open) enterRoom(g.code);
      else if (room.code || room.want) say('Сначала выйдите из своей комнаты');
      else { say(`Комната закрыта. Введите её код из четырёх цифр`); els.input.focus(); }
    };
    row.append(name, what, n, btn);
    box.append(row);
  }
}
async function loadList() {
  if (!listUrl || document.hidden || !document.body.classList.contains('ready')) return;
  if ($('overlay').style.display === 'none') return; // in the match: nobody is looking at the menu
  try {
    const res = await fetch(listUrl, { signal: AbortSignal.timeout(8000) });
    drawList(await res.json());
  } catch { drawList(null); }
}

// play(): what main.js does for "Играть"; server: the game server's address (ws:// or wss://)
export function initRoom(play, server) {
  listUrl = `${String(server).replace(/^ws/, 'http').replace(/\/+$/, '')}/rooms`;
  clearInterval(listTimer);
  listTimer = setInterval(loadList, 5000);
  new MutationObserver(loadList).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  loadList();
  $('room-open-seg').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    room.open = b.dataset.v === '1';
    localStorage.setItem('arena-room-open', room.open ? '1' : '0');
    draw();
  });
  const enter = (want) => {
    if (inGame) { go(want); return; } // from a running match: the page starts over in the room
    room.want = want;
    say();
    draw();
    play();
  };
  enterRoom = enter;
  $('room-new').onclick = () => enter('new');
  const join = () => {
    const code = els.input.value.replace(/\D/g, '');
    if (code.length !== 4) { say('Код комнаты: четыре цифры'); els.input.focus(); return; }
    enter(code);
  };
  $('room-join').onclick = join;
  els.input.addEventListener('input', () => { els.input.value = els.input.value.replace(/\D/g, '').slice(0, 4); say(); });
  els.input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') join(); });
  $('room-cancel').onclick = () => { room.want = null; history.replaceState(null, '', (() => { const u = new URL(location.href); u.searchParams.delete('room'); return u; })()); draw(); };
  $('room-leave').onclick = () => go(null);
  $('room-copy').onclick = async () => {
    const text = link();
    try { await navigator.clipboard.writeText(text); say('Ссылка скопирована. Отправьте её друзьям'); }
    catch { say(text); } // no clipboard here: the link is shown to copy by hand
  };
  try {
    const note = sessionStorage.getItem('arena-room-note');
    if (note) { sessionStorage.removeItem('arena-room-note'); say(note); }
  } catch { /* storage is off */ }
  draw();
}
