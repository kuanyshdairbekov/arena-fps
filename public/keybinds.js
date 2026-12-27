// Key bindings: which key or mouse button does what. The player changes them in the menu's
// "Управление" section. They live in sessionStorage, so they last until the tab is closed.

const KEY = 'arena-keybinds-v3'; // v2: the number keys changed weapons; v3: Shift became the silent walk and Ctrl the crouch

// A binding is a KeyboardEvent.code ('KeyW', 'ShiftLeft') or 'Mouse<button>' ('Mouse0').
export const ACTIONS = [
  { id: 'forward', label: 'Вперёд', code: 'KeyW' },
  { id: 'back', label: 'Назад', code: 'KeyS' },
  { id: 'left', label: 'Влево', code: 'KeyA' },
  { id: 'right', label: 'Вправо', code: 'KeyD' },
  { id: 'jump', label: 'Прыжок', code: 'Space' },
  { id: 'walk', label: 'Тихий шаг (удерживать)', code: 'ShiftLeft' },
  { id: 'crouch', label: 'Присесть', code: 'ControlLeft' },
  { id: 'crouch2', label: 'Присесть, вторая клавиша', code: 'KeyC' },
  { id: 'fire', label: 'Огонь', code: 'Mouse0' },
  { id: 'aim', label: 'Прицел, сильный удар ножом', code: 'Mouse2' },
  { id: 'reload', label: 'Перезарядка', code: 'KeyR' },
  { id: 'nade', label: 'Удерживать: граната с прицелом', code: 'KeyG' },
  { id: 'nadeKind', label: 'Другая граната: осколочная, дымовая, световая', code: 'KeyX' },
  { id: 'use', label: 'Дверь; удерживать: заложить или обезвредить бомбу', code: 'KeyE' },
  { id: 'buy', label: 'Магазин (в режиме «Бомба»)', code: 'KeyB' },
  { id: 'lastWeapon', label: 'Прошлое оружие', code: 'KeyQ' },
  { id: 'inspect', label: 'Осмотреть оружие', code: 'KeyF' },
  { id: 'radio', label: 'Радио: команды ботам своей команды', code: 'KeyZ' },
  { id: 'slot1', label: 'Автомат', code: 'Digit1' },
  { id: 'slot2', label: 'Пистолет', code: 'Digit2' },
  { id: 'slot3', label: 'Нож', code: 'Digit3' },
  { id: 'slot4', label: 'Гранаты', code: 'Digit4' },
  { id: 'slot5', label: 'Дробовик', code: 'Digit5' },
  { id: 'slot6', label: 'Снайперка', code: 'Digit6' },
  { id: 'slot7', label: 'Гранатомёт', code: 'Digit7' },
  { id: 'score', label: 'Счёт', code: 'Tab' },
  { id: 'muteOwn', label: 'Голос своего бойца: вкл/выкл', code: 'KeyK' },
  { id: 'muteOthers', label: 'Голоса других бойцов: вкл/выкл', code: 'KeyJ' },
  { id: 'muteAll', label: 'Все голоса и диктор: вкл/выкл', code: 'KeyM' },
];

export const DEFAULT_BINDS = Object.fromEntries(ACTIONS.map((a) => [a.id, a.code]));

function safeLoad() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY)) || {};
    const out = {};
    for (const a of ACTIONS) if (typeof saved[a.id] === 'string') out[a.id] = saved[a.id];
    return out;
  } catch { return {}; }
}
function save() {
  try { sessionStorage.setItem(KEY, JSON.stringify(binds)); } catch { /* storage is off */ }
}

export const binds = { ...DEFAULT_BINDS, ...safeLoad() };

const listeners = new Set();
export function onBindsChange(fn) { listeners.add(fn); }
function emit() { for (const fn of listeners) fn(binds); }

/** The action a key or mouse button is bound to, or undefined. */
export function actionOf(code) {
  for (const a of ACTIONS) if (binds[a.id] === code) return a.id;
  return undefined;
}

// Keys that stay with the browser or the game itself
const RESERVED = /^(Escape|F\d+|Meta(Left|Right)|OS(Left|Right)|ContextMenu|PrintScreen|Unidentified|)$/;
export const canBind = (code) => !RESERVED.test(code);

/** Binds the action to the code. If another action had this code, the two swap. Returns that action's id. */
export function setBind(id, code) {
  if (!(id in DEFAULT_BINDS) || !canBind(code) || binds[id] === code) return undefined;
  const other = actionOf(code);
  if (other) binds[other] = binds[id];
  binds[id] = code;
  save(); emit();
  return other;
}

export function resetBinds() {
  Object.assign(binds, DEFAULT_BINDS);
  try { sessionStorage.removeItem(KEY); } catch { /* storage is off */ }
  emit();
}

const NAMES = {
  Space: 'Пробел', Tab: 'Tab', Enter: 'Enter', Backspace: 'Backspace', CapsLock: 'Caps Lock',
  ShiftLeft: 'Shift', ShiftRight: 'Правый Shift', ControlLeft: 'Ctrl', ControlRight: 'Правый Ctrl',
  AltLeft: 'Alt', AltRight: 'Правый Alt',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Mouse0: 'ЛКМ', Mouse1: 'СКМ', Mouse2: 'ПКМ', Mouse3: 'Мышь 4', Mouse4: 'Мышь 5',
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
  Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'Page Up', PageDown: 'Page Down',
  NumpadEnter: 'Num Enter', NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /', NumpadDecimal: 'Num .',
};
/** What to print on the key cap. */
export function keyName(code) {
  if (NAMES[code]) return NAMES[code];
  let m;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
  if ((m = /^Digit(\d)$/.exec(code))) return m[1];
  if ((m = /^Numpad(\d)$/.exec(code))) return `Num ${m[1]}`;
  if ((m = /^Mouse(\d+)$/.exec(code))) return `Мышь ${Number(m[1]) + 1}`;
  return code;
}

// ---------- The form in the menu ----------
const GROUPS = [
  ['Движение', ['forward', 'back', 'left', 'right', 'jump', 'walk', 'crouch', 'crouch2']],
  ['Бой', ['fire', 'aim', 'reload', 'nade', 'lastWeapon', 'inspect']],
  ['Оружие', ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6', 'slot7']],
  ['Прочее', ['use', 'buy', 'radio', 'score']],
];
const LABEL = Object.fromEntries(ACTIONS.map((a) => [a.id, a.label]));

let stopListening = null; // set while the form waits for a key
let swallowUntil = 0;     // the click that follows a captured mouse button must not press anything

addEventListener('click', swallow, true);
addEventListener('auxclick', swallow, true);
function swallow(e) {
  if (performance.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); }
}

export function buildKeybindForm(container) {
  stopListening?.();
  container.innerHTML = '';
  const note = document.createElement('p');
  note.className = 'kb-note';
  const say = (text) => { note.textContent = text; };
  const idle = 'Нажмите на клавишу в списке, затем на новую клавишу или кнопку мыши. Esc отменяет.';
  say(idle);
  container.append(note);

  const caps = {};
  const paint = () => {
    for (const id in caps) {
      caps[id].textContent = keyName(binds[id]);
      caps[id].classList.toggle('changed', binds[id] !== DEFAULT_BINDS[id]);
    }
  };

  const listen = (id) => {
    stopListening?.();
    const cap = caps[id];
    cap.classList.add('listening');
    cap.textContent = '…';
    say(`«${LABEL[id]}»: нажмите новую клавишу или кнопку мыши. Esc отменяет.`);
    const done = (text = idle) => {
      removeEventListener('keydown', onKey, true);
      removeEventListener('mousedown', onMouse, true);
      removeEventListener('blur', onBlur);
      stopListening = null;
      cap.classList.remove('listening');
      paint();
      say(text);
    };
    const take = (code) => {
      if (!canBind(code)) { say(`Клавишу ${keyName(code) || 'эту'} назначить нельзя. Нажмите другую или Esc.`); return; }
      const old = binds[id];
      const other = setBind(id, code);
      done(other ? `«${LABEL[id]}» теперь ${keyName(code)}, а «${LABEL[other]}» получает ${keyName(old)}.` : idle);
    };
    const onKey = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') done(); else take(e.code);
    };
    const onMouse = (e) => {
      e.preventDefault(); e.stopPropagation();
      swallowUntil = performance.now() + 400;
      take(`Mouse${e.button}`);
    };
    const onBlur = () => done();
    addEventListener('keydown', onKey, true);
    addEventListener('mousedown', onMouse, true);
    addEventListener('blur', onBlur);
    stopListening = done;
  };

  for (const [title, ids] of GROUPS) {
    const h = document.createElement('h4');
    h.textContent = title;
    container.append(h);
    for (const id of ids) {
      const cap = document.createElement('button');
      cap.type = 'button';
      cap.className = 'kb-key';
      cap.dataset.action = id;
      cap.onclick = () => listen(id);
      caps[id] = cap;
      const name = document.createElement('span');
      name.textContent = LABEL[id];
      container.append(cap, name);
    }
  }

  const fixed = document.createElement('h4');
  fixed.textContent = 'Не меняется';
  container.append(fixed);
  for (const [k, what] of [['Колесо', 'Следующее и прошлое оружие'], ['Esc', 'Меню']]) {
    const kbd = document.createElement('kbd');
    kbd.textContent = k;
    const name = document.createElement('span');
    name.textContent = what;
    container.append(kbd, name);
  }

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'btn-secondary';
  reset.textContent = 'Сбросить по умолчанию';
  reset.onclick = () => { stopListening?.(); resetBinds(); paint(); say('Управление сброшено по умолчанию.'); };
  container.append(reset);

  const about = document.createElement('p');
  about.textContent = 'Свои клавиши действуют, пока открыта эта вкладка: после её закрытия управление снова станет обычным. Раунд длится 20 минут, затем итоги. Ящики с патронами и аптечки на карте восстанавливаются каждые 20 секунд.';
  container.append(about);

  paint();
}
