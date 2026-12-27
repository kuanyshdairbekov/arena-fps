// Everything around the match: the loading screen, the studio intro, the main menu's sections,
// the credits, and the menu's music and interface sounds. The game itself (main.js) only reports
// its loading stages through window.__load and keeps handling the buttons it always handled.
import { BRAND, MARKS, STUDIO_MARK } from './brand.js';
import { playMusic, sting, ui, whenUnlocked } from './audio.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const load = window.__load;

// ---------- Brand: every name and logo on the page comes from brand.js ----------
const FILL = {
  name: BRAND.name, tagline: BRAND.tagline, studio: BRAND.studio, author: BRAND.author,
  'author-latin': BRAND.authorLatin, year: BRAND.year, version: BRAND.version,
};
function fillBrand(scope = document) {
  for (const el of scope.querySelectorAll('[data-brand]')) {
    const k = el.dataset.brand;
    if (k === 'mark') el.innerHTML = MARKS[BRAND.mark] || MARKS.versus;
    else if (k === 'studio-mark') el.innerHTML = STUDIO_MARK;
    else el.textContent = FILL[k] ?? '';
  }
}
fillBrand();
document.title = `${BRAND.name} · ${BRAND.studio}`;

// ---------- Sound: the menu theme and the intro sting are played by audio.js ----------
// Browsers keep sound locked until the first tap or key, so the theme starts on it, and the
// studio sting sounds with that first tap (or at once where the browser already allows sound).
function playTheme() { if (BRAND.music.menu) playMusic(BRAND.music.menu); }
function once(key) { if (key) whenUnlocked(() => sting(key)); }
// buttons click and tick by themselves (bindUiSounds in main.js); this is for what is not a button
const uiSound = (name) => { if (BRAND.sounds[name]) ui(BRAND.sounds[name]); };

// ---------- Loading screen ----------
// Stages in the order the game goes through them, with their share of the bar.
const STAGES = [
  ['code', 'Движок', 'Запускаем движок', 10],
  ['textures', 'Материалы', 'Загружаем материалы и небо', 30],
  ['light', 'Свет', 'Загружаем свет и тени', 8],
  ['map', 'Карта', 'Строим карту', 14],
  ['weapons', 'Оружие', 'Готовим оружие', 12],
  ['props', 'Обстановка', 'Расставляем обстановку', 8],
  ['soldiers', 'Бойцы', 'Загружаем бойцов', 10],
  ['shaders', 'Шейдеры', 'Прогреваем шейдеры', 8],
];
const TOTAL = STAGES.reduce((s, st) => s + st[3], 0);
const TIPS = [
  '<b>Присев</b>, вы двигаетесь бесшумно: шагов не слышно.',
  'Удерживайте <b>G</b>, чтобы увидеть, куда упадёт граната.',
  'Ящики с патронами и аптечки появляются снова <b>каждые 20 секунд</b>.',
  'На карте <b>«Форт»</b> оружие не выдают: его нужно найти.',
  'Клавиша <b>Q</b> возвращает прошлое оружие быстрее, чем цифры.',
  'Попадание <b>в голову</b> отмечается красным крестиком.',
  'Прыжковые площадки Форта поднимают на верхние ярусы за секунду.',
];
const stepsEl = $('l-steps'), stageEl = $('l-stage'), pctEl = $('l-pct'), loaderEl = $('loader');
for (const [key, short] of STAGES) {
  const li = document.createElement('li');
  li.dataset.k = key;
  li.textContent = short;
  stepsEl.append(li);
}
// the server starts at the same time (wake.js); the bar does not wait for it
{ const li = document.createElement('li'); li.dataset.k = 'server'; li.textContent = 'Сервер'; stepsEl.append(li); }
let tip = Math.floor(Math.random() * TIPS.length);
const showTip = () => { $('l-tip').innerHTML = TIPS[tip++ % TIPS.length]; };
showTip();
const tipTimer = setInterval(showTip, 4500);

// Between two stages the bar follows the files as they arrive, so it never stands still for long
let files = 0, shown = 0, finished = false;
try {
  new PerformanceObserver((list) => { files += list.getEntries().length; drawLoad(); }).observe({ type: 'resource', buffered: false });
} catch { /* old browser: the bar moves stage by stage */ }
function drawLoad() {
  if (finished) return;
  let base = 0, current = null;
  for (const st of STAGES) {
    if (load.done.has(st[0])) base += st[3];
    else if (!current) current = st;
  }
  for (const li of stepsEl.children) {
    li.classList.toggle('ok', load.done.has(li.dataset.k));
    li.classList.toggle('now', current?.[0] === li.dataset.k || (li.dataset.k === 'server' && !load.done.has('server')));
  }
  const part = current ? current[3] * 0.9 * (1 - Math.pow(0.9, files)) : 0;
  shown = Math.max(shown, Math.min(0.99, (base + part) / TOTAL));
  if (!current) shown = 1;
  root.style.setProperty('--load', shown.toFixed(3));
  pctEl.textContent = `${Math.round(shown * 100)}%`;
  if (current) stageEl.textContent = `${current[2]}…`;
  if (!current) finishLoad();
}
let lastDone = 0;
load.subs.push(() => {
  if (load.done.size !== lastDone) { lastDone = load.done.size; files = 0; }
  drawLoad();
  drawNet();
});
function finishLoad() {
  if (finished) return;
  finished = true;
  clearInterval(tipTimer);
  stageEl.textContent = 'Готово';
  root.style.setProperty('--load', '1');
  pctEl.textContent = '100%';
  // one beat on 100% so the eye catches it, then the menu
  setTimeout(() => {
    loaderEl.classList.add('out');
    root.classList.remove('loading');
    document.body.classList.add('ready');
    // for the "show FPS" line (client/hud.js): how long the game took to open and how much it fetched
    load.readyAt = performance.now(); load.readyBytes = performance.getEntriesByType('resource').reduce((n, e) => n + (e.transferSize || 0), 0);
    setTimeout(() => loaderEl.classList.remove('out'), 600);
    if (!root.classList.contains('intro')) playTheme();
  }, 350);
}
// If the game code fails to start, say so instead of a bar frozen for ever
function failLoad() {
  if (finished || load.done.has('weapons')) return;
  loaderEl.classList.add('failed');
  stageEl.textContent = 'Не удалось загрузить игру. Проверьте интернет и обновите страницу.';
  clearInterval(tipTimer);
}
addEventListener('error', (e) => {
  // a script that did not arrive, or an error thrown while the game code starts
  if (e.target?.tagName === 'SCRIPT' || (e.filename && e.filename.startsWith(location.origin))) failLoad();
}, true);
// The last stages load in the background and must never hold the player back for long
const patience = setInterval(() => {
  if (finished) { clearInterval(patience); return; }
  if (load.done.has('weapons') && performance.now() - weaponsAt > 12000) { for (const st of STAGES) load.done.add(st[0]); drawLoad(); }
}, 1000);
let weaponsAt = Infinity;
load.subs.push(() => { if (weaponsAt === Infinity && load.done.has('weapons')) weaponsAt = performance.now(); });
drawLoad();

// ---------- Server state in the menu ----------
const serverEl = $('server-line');
function drawServer() {
  const s = load.server;
  if (!s) return;
  serverEl.className = s.up ? 'ok' : s.failed ? 'bad' : '';
  const sec = Math.floor((Date.now() - s.at) / 1000);
  serverEl.textContent = s.up ? '● Сервер готов' : s.failed ? 'Сервер не отвечает. Обновите страницу' : `Сервер запускается… ${sec} с`;
  if (s.up || s.failed) clearInterval(serverTimer);
}
const serverTimer = setInterval(drawServer, 1000);
load.subs.push(drawServer);
drawServer();

// ---------- Waiting for the server after "Play" ----------
const netEl = $('netwait');
let netTimer = null;
function drawNet() {
  const n = load.net;
  netEl.classList.toggle('on', !!n);
  clearInterval(netTimer);
  if (!n) return;
  const tick = () => {
    const s = Math.floor((Date.now() - n.at) / 1000);
    $('nw-t').textContent = n.title;
    $('nw-s').textContent = s < 4 ? n.note : `${s < 20 ? n.note : 'Сервер просыпается, это бывает до минуты'} · ${s} с`;
  };
  tick();
  netTimer = setInterval(tick, 1000);
}

// ---------- Intro: studio, author, game ----------
const introEl = $('intro');
let introTimer = null;
function endIntro() {
  if (!root.classList.contains('intro') || introEl.classList.contains('out')) return;
  clearTimeout(introTimer);
  try { sessionStorage.setItem('arena-intro', '1'); } catch { /* storage is off */ }
  introEl.classList.add('out');
  root.classList.remove('intro-run');
  setTimeout(() => { root.classList.remove('intro'); introEl.classList.remove('out'); }, 600);
  removeEventListener('keydown', skipIntro, true);
  if (finished) playTheme();
}
function skipIntro(e) {
  e.preventDefault();
  e.stopPropagation();
  uiSound('click');
  endIntro();
}
if (root.classList.contains('intro')) {
  root.classList.add('intro-run');
  once(BRAND.music.intro);
  introTimer = setTimeout(endIntro, 7600);
  addEventListener('keydown', skipIntro, true);
  introEl.addEventListener('pointerdown', skipIntro);
}

// ---------- Menu sections ----------
const tabs = [...document.querySelectorAll('.m-nav [data-tab]')];
const panels = [...document.querySelectorAll('.m-panel [data-panel]')];
function openTab(name) {
  for (const t of tabs) t.classList.toggle('on', t.dataset.tab === name);
  for (const p of panels) p.classList.toggle('on', p.dataset.panel === name);
}
for (const t of tabs) t.addEventListener('click', () => { openTab(t.dataset.tab); uiSound('click'); });
for (const b of document.querySelectorAll('.m-nav button')) b.addEventListener('pointerenter', () => uiSound('hover'));
// a link into a friend's room opens on the room, where its code and state are shown
if (new URLSearchParams(location.search).get('room')) openTab('friends');
// the firing range opens on its own section: what it is and how to leave
else if (new URLSearchParams(location.search).get('map') === 'range') openTab('practice');
// coming back from a match the menu opens on the match section again
new MutationObserver(() => {
  if (document.body.classList.contains('playing')) openTab('match');
}).observe(document.body, { attributes: true, attributeFilter: ['class'] });

// ---------- Credits ----------
const creditsEl = $('credits');
const CREDITS = [
  `<div class="blk"><span class="mark" data-brand="mark"></span><div class="wordmark" data-brand="name"></div><div class="cap" data-brand="tagline"></div></div>`,
  `<div class="blk"><span class="studio-mark" data-brand="studio-mark"></span><div class="mid" data-brand="studio"></div><div class="cap">представляет</div></div>`,
  `<div class="blk"><div class="cap">Автор игры</div><div class="big" data-brand="author"></div><div class="mid" data-brand="author-latin"></div></div>`,
  ...BRAND.team.map((t) => `<div class="blk"><div class="cap">${t.role}</div>${t.people.map((n) => `<div class="name">${n}</div>`).join('')}</div>`),
  `<div class="blk"><div class="cap">Сделано с помощью</div><div class="txt">Claude · Higgsfield · ElevenLabs</div></div>`,
  `<div class="blk"><div class="cap">Технологии</div><div class="txt">three.js · WebGL · Web Audio · WebSocket</div></div>`,
  `<div class="blk"><div class="cap">Материалы и небо</div><div class="txt">Poly Haven, лицензия CC0</div></div>`,
  `<div class="blk"><div class="cap">Шрифты</div><div class="txt">Tektur и Onest, лицензия SIL Open Font</div></div>`,
  `<div class="blk"><div class="note">${BRAND.note}</div></div>`,
  `<div class="blk"><div class="mid">Спасибо за игру</div><div class="txt">© <span data-brand="year"></span> <span data-brand="studio"></span></div></div>`,
];
function openCredits() {
  creditsEl.innerHTML = `<button class="btn-secondary" id="credits-close">Закрыть</button><div class="roll">${CREDITS.join('')}</div>`;
  fillBrand(creditsEl);
  creditsEl.classList.add('on');
  const roll = creditsEl.querySelector('.roll');
  // the same reading speed on any screen
  creditsEl.style.setProperty('--roll', `${Math.round((roll.offsetHeight + innerHeight) / 62)}s`);
  roll.addEventListener('animationend', closeCredits);
  $('credits-close').onclick = closeCredits;
  uiSound('click');
}
function closeCredits() {
  if (!creditsEl.classList.contains('on')) return;
  creditsEl.classList.remove('on');
  creditsEl.innerHTML = '';
  uiSound('back');
}
$('open-credits').onclick = openCredits;
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCredits(); });
