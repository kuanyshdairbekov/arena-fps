// Player settings: stored in localStorage, edited from the menu.

const KEY = 'arena-settings-v1';

export const DEFAULTS = {
  sens: 1.0,          // mouse sensitivity multiplier
  adsSens: 0.8,       // multiplier while aiming / scoped
  invertY: false,
  rawInput: true,     // unadjusted mouse movement (no OS acceleration, fixes jumps)
  fov: 80,
  volume: 0.8,
  music: 0.35,        // music volume, as a share of the main volume
  voices: 0.8,        // soldiers' lines, cries and the announcer, as a share of the main volume
  toggleAim: false,
  touchSens: 1.0,
  touchLayout: 'auto', // auto | android | ios
  touchAccel: true,   // quick swipes turn further than slow drags of the same length
  aimAssist: true,    // phone and gamepad: the sight slows down on an enemy and follows them a little
  autoFire: true,     // phone: the gun fires by itself while the sight is on an enemy
  gyro: 'ads',        // off | ads | always: tilting the phone moves the sight
  gyroSens: 1.0,
  gyroInvX: false, gyroInvY: false,
  btnScale: 1.0, btnOpacity: 1.0,
  touchPos: {},       // button id -> [dx, dy] from its standard place (set by dragging)
  padSens: 1.0,       // gamepad right stick
  crosshair: '#ffffff',
  showStats: false,   // FPS and ping under the radar
  showRadar: true,
  showDamage: true,
  graphics: 'auto',   // auto | high | low (applies after reload)
  fullscreen: true,   // computer: the match runs in full screen, where the browser's own Ctrl+W, Ctrl+T do not fire
};

export const settings = { ...DEFAULTS, ...safeLoad() };

function safeLoad() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
export function save() {
  localStorage.setItem(KEY, JSON.stringify(settings));
}

// lines of live status shown in the form, filled in by the game (key -> function returning text)
export const info = {};

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); }
function emit() { for (const fn of listeners) fn(settings); }

// Field definitions for the settings form, in groups. `phone`: only where there is a touch screen,
// `mouse`: only where there is none.
const GROUPS = [
  { title: 'Телефон', phone: true, fields: [
    { key: 'touchSens', label: 'Чувствительность обзора пальцем', type: 'range', min: 0.2, max: 3, step: 0.05 },
    { key: 'touchAccel', label: 'Ускорение обзора: быстрый свайп поворачивает дальше', type: 'check' },
    { key: 'autoFire', label: 'Автоогонь, когда враг в прицеле', type: 'check' },
    { key: 'gyro', label: 'Наводка наклоном телефона (гироскоп)', type: 'select', options: [['off', 'Выключена'], ['ads', 'Только в прицеле'], ['always', 'Всегда']] },
    { type: 'info', key: 'gyro' },
    { key: 'gyroSens', label: 'Чувствительность гироскопа', type: 'range', min: 0.2, max: 3, step: 0.05 },
    { key: 'gyroInvX', label: 'Гироскоп: перевернуть влево-вправо', type: 'check' },
    { key: 'gyroInvY', label: 'Гироскоп: перевернуть вверх-вниз', type: 'check' },
    { key: 'btnScale', label: 'Размер кнопок', type: 'range', min: 0.7, max: 1.5, step: 0.05 },
    { key: 'btnOpacity', label: 'Непрозрачность кнопок', type: 'range', min: 0.25, max: 1, step: 0.05 },
    { label: 'Расставить кнопки на экране', type: 'button', event: 'arena-edit-layout' },
    { key: 'touchLayout', label: 'Раскладка кнопок', type: 'select', options: [['auto', 'Авто'], ['android', 'Android'], ['ios', 'iOS']] },
  ] },
  { title: 'Мышь и прицел', titlePhone: 'Прицел', fields: [
    { key: 'sens', mouse: true, label: 'Чувствительность мыши', type: 'range', min: 0.1, max: 5, step: 0.05 },
    { key: 'adsSens', label: 'Чувствительность в прицеле', type: 'range', min: 0.1, max: 2, step: 0.05 },
    { key: 'invertY', label: 'Инвертировать ось Y', type: 'check' },
    { key: 'rawInput', mouse: true, label: 'Прямой ввод мыши (без ускорения)', type: 'check' },
    { key: 'fullscreen', mouse: true, label: 'Полный экран в игре (иначе Ctrl+W закрывает вкладку)', type: 'check' },
    { key: 'toggleAim', label: 'Прицел по нажатию (а не удержанию)', type: 'check' },
    { key: 'crosshair', label: 'Цвет прицела', type: 'color' },
  ] },
  { title: 'Звук', fields: [
    { key: 'volume', label: 'Громкость', type: 'range', min: 0, max: 1, step: 0.05 },
    { key: 'music', label: 'Музыка', type: 'range', min: 0, max: 1, step: 0.05 },
    { key: 'voices', label: 'Голоса и диктор', type: 'range', min: 0, max: 1, step: 0.05 },
  ] },
  { title: 'Графика и экран', fields: [
    { key: 'graphics', label: 'Качество графики (после перезагрузки)', type: 'select', options: [['auto', 'Авто (рекомендуется)'], ['high', 'Ультра (мощный ПК)'], ['low', 'Низкое (быстрее)']] },
    { key: 'fov', label: 'Поле зрения (FOV)', type: 'range', min: 60, max: 110, step: 1 },
    { key: 'showRadar', label: 'Показывать радар', type: 'check' },
    { key: 'showDamage', label: 'Показывать урон', type: 'check' },
    { key: 'showStats', label: 'Показывать FPS и пинг', type: 'check' },
  ] },
  { title: 'Геймпад', fields: [
    { key: 'padSens', label: 'Чувствительность геймпада', type: 'range', min: 0.3, max: 3, step: 0.05 },
    { key: 'aimAssist', label: 'Помощь в прицеливании (геймпад и телефон)', type: 'check' },
  ] },
];

export function buildSettingsForm(container) {
  container.innerHTML = '';
  const phone = document.body.classList.contains('touch');
  const fields = [];
  for (const g of GROUPS) {
    if (g.phone && !phone) continue;
    const own = g.fields.filter((f) => !(f.mouse && phone));
    if (own.length) fields.push({ type: 'head', label: (phone && g.titlePhone) || g.title }, ...own);
  }
  for (const f of fields) {
    if (f.type === 'head') {
      const h = document.createElement('h3');
      h.className = 'set-head';
      h.textContent = f.label;
      container.append(h);
      continue;
    }
    if (f.type === 'info') {
      if (!info[f.key]) continue;
      const line = document.createElement('div');
      line.className = 'set-info';
      const show = () => { if (line.isConnected) { line.textContent = info[f.key](); setTimeout(show, 300); } };
      container.append(line);
      show();
      continue;
    }
    if (f.type === 'button') {
      const b = document.createElement('button');
      b.className = 'btn-secondary';
      b.textContent = f.label;
      b.onclick = (e) => { e.preventDefault(); dispatchEvent(new CustomEvent(f.event)); };
      container.append(b);
      continue;
    }
    const row = document.createElement('label');
    row.className = 'set-row';
    const name = document.createElement('span');
    name.textContent = f.label;
    row.append(name);

    let input;
    const val = document.createElement('span');
    val.className = 'set-val';
    const show = () => {
      if (f.type === 'range') val.textContent = ['volume', 'music', 'voices', 'btnScale', 'btnOpacity'].includes(f.key) ? `${Math.round(settings[f.key] * 100)}%` : String(settings[f.key]);
    };

    if (f.type === 'range') {
      input = document.createElement('input');
      input.type = 'range';
      Object.assign(input, { min: f.min, max: f.max, step: f.step, value: settings[f.key] });
      input.oninput = () => { settings[f.key] = Number(input.value); show(); save(); emit(); };
    } else if (f.type === 'check') {
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = settings[f.key];
      input.onchange = () => { settings[f.key] = input.checked; save(); emit(); };
    } else if (f.type === 'select') {
      input = document.createElement('select');
      for (const [v, l] of f.options) input.add(new Option(l, v, false, settings[f.key] === v));
      input.onchange = () => { settings[f.key] = input.value; save(); emit(); };
    } else if (f.type === 'color') {
      input = document.createElement('input');
      input.type = 'color';
      input.value = settings[f.key];
      input.oninput = () => { settings[f.key] = input.value; save(); emit(); };
    }
    show();
    const ctl = document.createElement('span');
    ctl.className = 'set-ctl';
    ctl.append(input, val);
    row.append(ctl);
    container.append(row);
  }
  const reset = document.createElement('button');
  reset.className = 'btn-secondary';
  reset.textContent = 'Сбросить по умолчанию';
  reset.onclick = (e) => {
    e.preventDefault();
    Object.assign(settings, DEFAULTS, { touchPos: {} });
    save(); emit();
    buildSettingsForm(container);
  };
  container.append(reset);
}
