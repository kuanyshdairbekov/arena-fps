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
  crosshair: '#ffffff',
  showStats: true,
  showRadar: true,
  showDamage: true,
  graphics: 'auto',   // auto | high | low (applies after reload)
};

export const settings = { ...DEFAULTS, ...safeLoad() };

function safeLoad() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
export function save() {
  localStorage.setItem(KEY, JSON.stringify(settings));
}

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); }
function emit() { for (const fn of listeners) fn(settings); }

// Field definitions for the settings form
const FIELDS = [
  { key: 'sens', label: 'Чувствительность мыши', type: 'range', min: 0.1, max: 5, step: 0.05 },
  { key: 'adsSens', label: 'Чувствительность в прицеле', type: 'range', min: 0.1, max: 2, step: 0.05 },
  { key: 'invertY', label: 'Инвертировать ось Y', type: 'check' },
  { key: 'rawInput', label: 'Прямой ввод мыши (без ускорения)', type: 'check' },
  { key: 'toggleAim', label: 'Прицел по нажатию (а не удержанию)', type: 'check' },
  { key: 'fov', label: 'Поле зрения (FOV)', type: 'range', min: 60, max: 110, step: 1 },
  { key: 'volume', label: 'Громкость', type: 'range', min: 0, max: 1, step: 0.05 },
  { key: 'music', label: 'Музыка', type: 'range', min: 0, max: 1, step: 0.05 },
  { key: 'voices', label: 'Голоса и диктор', type: 'range', min: 0, max: 1, step: 0.05 },
  { key: 'touchSens', label: 'Чувствительность на экране (телефон)', type: 'range', min: 0.2, max: 3, step: 0.05 },
  { key: 'touchLayout', label: 'Раскладка кнопок (телефон)', type: 'select', options: [['auto', 'Авто'], ['android', 'Android'], ['ios', 'iOS']] },
  { key: 'crosshair', label: 'Цвет прицела', type: 'color' },
  { key: 'showStats', label: 'Показывать FPS и пинг', type: 'check' },
  { key: 'showRadar', label: 'Показывать радар', type: 'check' },
  { key: 'showDamage', label: 'Показывать урон', type: 'check' },
  { key: 'graphics', label: 'Качество графики (после перезагрузки)', type: 'select', options: [['auto', 'Авто (рекомендуется)'], ['high', 'Ультра (мощный ПК)'], ['low', 'Низкое (быстрее)']] },
];

export function buildSettingsForm(container) {
  container.innerHTML = '';
  for (const f of FIELDS) {
    const row = document.createElement('label');
    row.className = 'set-row';
    const name = document.createElement('span');
    name.textContent = f.label;
    row.append(name);

    let input;
    const val = document.createElement('span');
    val.className = 'set-val';
    const show = () => {
      if (f.type === 'range') val.textContent = f.key === 'volume' || f.key === 'music' || f.key === 'voices' ? `${Math.round(settings[f.key] * 100)}%` : String(settings[f.key]);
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
    Object.assign(settings, DEFAULTS);
    save(); emit();
    buildSettingsForm(container);
  };
  container.append(reset);
}
