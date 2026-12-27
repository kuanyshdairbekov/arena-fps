// Keyboard, mouse and menu buttons.
import { MAP, WEAPONS, WEAPON_ORDER } from '../map.js';
import { initRoom } from '../room.js';
import { settings, onChange, buildSettingsForm, info } from '../settings.js';
import { binds, actionOf, keyName, buildKeybindForm, onBindsChange } from '../keybinds.js';
import { initAudio, play, playMusic, startAmbience, setSurface, bindUiSounds, mutes, toggleMute } from '../audio.js';
import { setupTouch, enterMobileFullscreen, IS_TOUCH, releaseAllTouches } from '../touch.js';
import { enableGyro, gyroStatus } from '../gyro.js';
import { shared, late } from './state.js';
import { me, keys } from './player.js';
import { $, ui, choice, syncSetup, pendingBots } from './ui.js';
import { renderer, camera } from './scene.js';
import { esc } from './feedback.js';
import { ws, retry, serverUrl, connect, sendMsg } from './net.js';
import { openRadio, toggleRadio, radioOpen, radioPick, radioMove, radioConfirm, closeRadio } from './radio.js';
import { toggleShop, buyKey } from './economy.js';
import { switchTo, cycleWeapon, cycleNade, startReload, useKey, cancelNade, quickNadeDown, quickNadeUp, secondary, inspect } from './weapons.js';

// ================= Input =================
const canvas = renderer.domElement;
const isLocked = () => document.pointerLockElement === canvas;

async function lockPointer() {
  try {
    await canvas.requestPointerLock({ unadjustedMovement: settings.rawInput });
  } catch {
    try { await canvas.requestPointerLock(); } catch { /* not available (e.g. embedded preview) */ }
  }
}

// Ctrl is the crouch key, and a browser keeps Ctrl+W (close the tab), Ctrl+T, Ctrl+N and Ctrl+Tab for itself
// whatever the page says: crouch-walking forwards would close the game. Two guards:
// in full screen Chrome and Edge hand those keys to the game (Keyboard Lock), and everywhere
// the browser asks before the page is closed in the middle of a match.
const LOCKED_KEYS = ['KeyW', 'KeyT', 'KeyN', 'KeyQ', 'KeyR', 'KeyD', 'KeyS', 'KeyA', 'Tab'];
async function goFullscreen() {
  if (!settings.fullscreen) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    await navigator.keyboard?.lock?.(LOCKED_KEYS);
  } catch { /* not allowed here (an embedded preview): the question before closing still protects */ }
}
document.addEventListener('fullscreenchange', () => {
  if (IS_TOUCH || document.fullscreenElement) return;
  navigator.keyboard?.unlock?.();
  if (settings.fullscreen && isLocked()) document.exitPointerLock(); // Esc left the full screen: that is the menu
});
addEventListener('beforeunload', (e) => {
  if (!shared.playing || !me.id || IS_TOUCH) return;
  e.preventDefault(); e.returnValue = '';
});

function showMenu() {
  shared.playing = false;
  document.body.classList.remove('playing');
  ui.overlay.style.display = 'flex';
  keys.clear(); shared.mouseDown = false; releaseAllTouches(); closeRadio();
  cancelNade(); shared.nadeKeyHeld = false;
  if (!settings.toggleAim) shared.aiming = false;
  if (me.id) { shared.pickedMap = MAP.id; choice.mode = shared.mode; choice.team = me.team ?? choice.team; syncSetup(); }
  if (me.id) { ui.play.textContent = 'ПРОДОЛЖИТЬ'; ui.name.style.display = 'none'; ui.scoreBtn.style.display = ''; $('leave-match').style.display = ''; }
}
function hideMenu() {
  shared.playing = true;
  document.body.classList.add('playing');
  ui.overlay.style.display = 'none';
}

// Sound stays locked until the first tap or key press. From then on the menu has its music and
// every button clicks; the map's own track takes over when the match starts.
setSurface(MAP.steps);
bindUiSounds();
const unlockAudio = () => {
  removeEventListener('pointerdown', unlockAudio, true); removeEventListener('keydown', unlockAudio, true);
  initAudio(); // the menu theme and the intro sting wait for this (menu.js)
};
addEventListener('pointerdown', unlockAudio, true);
addEventListener('keydown', unlockAudio, true);

ui.play.onclick = () => {
  initAudio();
  playMusic(MAP.music); startAmbience(MAP.ambience || MAP.id);
  if (!ws && !retry) connect(!!me.id);
  if (IS_TOUCH) {
    enableGyro(); // iPhone asks for permission here, once
    enterMobileFullscreen();
    hideMenu();
  } else {
    // full screen first: asked for together, the browser grants one and drops the other
    goFullscreen().then(lockPointer);
  }
};
// ---- Leaving: from the results window (its buttons on a phone, Esc and the menu on a computer, where
// the game holds the mouse) or from the menu at any time ----
// The page is built around one match, so leaving it starts the page over at the main menu
function leaveMatch() {
  late.hangUp();
  const u = new URL(location.href);
  u.searchParams.delete('room');
  location.href = u.toString();
}
$('leave-match').onclick = leaveMatch;
$('end-leave').onclick = leaveMatch;
$('end-change').onclick = () => { showMenu(); document.querySelector('.m-nav [data-tab="match"]').click(); };
ui.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') ui.play.click(); });
initRoom(() => ui.play.click(), serverUrl());
function botCommand(msg) {
  if (ws?.readyState === 1 && me.id) { sendMsg(msg); return; }
  pendingBots.push(msg);
  ui.status.textContent = 'Боты появятся, когда вы войдёте в игру';
}
ui.botDiff.value = localStorage.getItem('arena-bot-diff') || 'normal';
ui.botDiff.onchange = () => localStorage.setItem('arena-bot-diff', ui.botDiff.value);
ui.botAdd.onclick = () => botCommand({ t: 'bots', action: 'add', n: 1, difficulty: ui.botDiff.value });
ui.botAdd3.onclick = () => botCommand({ t: 'bots', action: 'add', n: 3, difficulty: ui.botDiff.value });
ui.botClear.onclick = () => { pendingBots.length = 0; botCommand({ t: 'bots', action: 'clear' }); };

// Score from the menu (phones have no Tab key); tap the table or ✕ to close it
ui.scoreBtn.onclick = () => { shared.scoreboardOpen = true; };
ui.sbClose.onclick = () => { shared.scoreboardOpen = false; };
ui.sb.addEventListener('pointerdown', (e) => { if (IS_TOUCH || !shared.playing) { e.stopPropagation(); shared.scoreboardOpen = false; } });

ui.settingsBtn.onclick = () => {
  if (IS_TOUCH) enableGyro(); // so the status line in the settings shows live readings
  buildSettingsForm(ui.settings); // the menu (menu.js) shows the section itself
};
buildKeybindForm($('controls'));

document.addEventListener('pointerlockchange', () => {
  if (IS_TOUCH) return;
  // the mouse was captured after the server had already turned me away from a room
  if (isLocked() && !ws && !retry) { document.exitPointerLock(); return; }
  if (isLocked()) hideMenu(); else showMenu();
});
// Esc on the results window where the mouse is not held (no pointer lock in this browser): the menu all the same
document.addEventListener('keydown', (e) => { if (e.code === 'Escape' && shared.endShown && shared.playing && !isLocked()) showMenu(); });

function look(dx, dy, base) {
  const zoom = shared.aiming ? settings.adsSens * (camera.fov / settings.fov) : 1;
  const s = base * zoom;
  me.yaw -= dx * s;
  me.pitch -= dy * s * (settings.invertY ? -1 : 1);
  me.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, me.pitch));
}
// Mouse look with protection against spurious huge deltas (a known pointer-lock
// issue that made the view suddenly jump sideways).
let avgMove = 8;
document.addEventListener('mousemove', (e) => {
  if (!isLocked() || !me.alive) return;
  const dx = e.movementX, dy = e.movementY;
  const mag = Math.hypot(dx, dy);
  if (mag > 250 && mag > avgMove * 10) return;
  avgMove = avgMove * 0.9 + Math.min(mag, 400) * 0.1;
  shared.mouseAt = performance.now();
  look(dx, dy, 0.0022 * settings.sens);
});
// Keys and mouse buttons go through the same bindings (keybinds.js)
// Voice switches: a small panel shows the key of each and whether it is on
const MUTE_OF = { muteOwn: 'own', muteOthers: 'others', muteAll: 'all' };
const MUTE_LABEL = { muteOwn: 'мой голос', muteOthers: 'голоса других', muteAll: 'все голоса' };
function drawMutes() {
  $('voicekeys').innerHTML = Object.keys(MUTE_OF).map((a) => {
    const off = mutes[MUTE_OF[a]] || (a !== 'muteAll' && mutes.all);
    return `<div class="${off ? 'off' : ''}"><b>${esc(keyName(binds[a]))}</b>${MUTE_LABEL[a]}<i>${off ? 'выкл' : 'вкл'}</i></div>`;
  }).join('');
}
// The panel is out of the way: a switched-off voice stays on screen as a reminder, the rest
// shows for a few seconds after one of the keys is pressed
let mutesTimer = 0;
function flashMutes() {
  const el = $('voicekeys');
  el.classList.add('show');
  clearTimeout(mutesTimer);
  mutesTimer = setTimeout(() => el.classList.remove('show'), 3000);
}
drawMutes(); onBindsChange(drawMutes);

function pressInput(code, repeat) {
  // with the radio menu open the number keys pick an order and do not change the weapon
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code);
  if (digit && radioOpen()) { if (!repeat) radioPick(Number(digit[1])); return true; }
  keys.add(code);
  if (!repeat && buyKey(code)) return true; // the shop is open: the numbers buy
  const a = actionOf(code);
  if (!a) return false;
  if (a === 'fire') shared.mouseDown = true;
  else if (a === 'aim') { if (!repeat) secondary(true); }
  else if (a === 'reload') startReload();
  else if (a === 'nade') { if (!repeat) quickNadeDown(); }
  else if (a === 'use') { if (!repeat) useKey(true); }
  else if (a === 'buy') { if (!repeat) toggleShop(); }
  else if (a === 'nadeKind') { if (!repeat) cycleNade(); }
  else if (a === 'inspect') { if (!repeat) inspect(); }
  else if (a === 'radio') { if (!repeat) toggleRadio(); }
  else if (a === 'lastWeapon') switchTo(me.prevW);
  else if (a === 'score') shared.scoreboardOpen = true;
  else if (a.startsWith('mute')) { if (!repeat) { toggleMute(MUTE_OF[a]); drawMutes(); flashMutes(); play('ui_click', { vol: 0.6, bus: 'ui' }); } }
  else if (a.startsWith('slot')) {
    const n = Number(a.slice(4));
    const w = WEAPON_ORDER.find((k) => WEAPONS[k].slot === n);
    if (w) switchTo(w);
  }
  return true;
}
function releaseInput(code) {
  if (!keys.delete(code)) return false;
  const a = actionOf(code);
  if (a === 'fire') shared.mouseDown = false;
  else if (a === 'aim') secondary(false);
  else if (a === 'nade') quickNadeUp();
  else if (a === 'use') useKey(false);
  else if (a === 'score') shared.scoreboardOpen = false;
  return !!a;
}
document.addEventListener('mousedown', (e) => {
  if (!isLocked()) return;
  if (pressInput(`Mouse${e.button}`, false) && e.button > 0) e.preventDefault(); // no autoscroll, no "back"
});
document.addEventListener('mouseup', (e) => { releaseInput(`Mouse${e.button}`); });
document.addEventListener('wheel', (e) => {
  if (!isLocked()) return;
  e.preventDefault(); // with Ctrl held (crouching) the wheel would zoom the page
  cycleWeapon(e.deltaY > 0 ? 1 : -1);
}, { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => {
  if (!isLocked()) return;
  if (pressInput(e.code, e.repeat) || e.code === 'Tab') e.preventDefault();
});
document.addEventListener('keyup', (e) => {
  if (releaseInput(e.code) || e.code === 'Tab') e.preventDefault();
});

const actions = {
  aim: () => {
    const t = WEAPONS[me.w].type;
    if (t === 'melee') secondary(true);
    else if (t === 'gun') shared.aiming = !shared.aiming;
  },
  jump: () => { me.jumpQueued = true; },
  reload: () => startReload(),
  nadeDown: () => quickNadeDown(),
  nadeUp: () => quickNadeUp(),
  crouch: () => { me.crouchToggle = !me.crouchToggle; return me.crouchToggle; },
  use: () => useKey(true, true),
  inspect: () => inspect(),
  score: () => { shared.scoreboardOpen = !shared.scoreboardOpen; return shared.scoreboardOpen; },
  next: () => cycleWeapon(1),
  radio: () => toggleRadio(),
  pause: () => showMenu(),
};
setupTouch(actions);
info.gyro = gyroStatus;
onChange(() => { if (IS_TOUCH) enableGyro(); });
// The same actions from a gamepad; the triggers are held, not tapped
// With the radio menu open the D-pad walks its list, jump confirms and crouch closes it
const padActions = {
  jump: () => { if (radioOpen()) radioConfirm(); else actions.jump(); },
  use: () => { if (radioOpen()) radioMove(-1); else actions.use(); },
  inspect: () => { if (radioOpen()) radioMove(1); else actions.inspect(); },
  reload: actions.reload,
  radio: () => { if (radioOpen()) closeRadio(); else { openRadio(); radioMove(1); } },
  crouch: () => { if (radioOpen()) closeRadio(); else if (shared.playing) actions.crouch(); },
  next: () => { if (shared.playing) cycleWeapon(1); }, prev: () => { if (shared.playing) cycleWeapon(-1); },
  aim: (down) => { if (shared.playing) secondary(down); },
  nade: (down) => { if (down) quickNadeDown(); else quickNadeUp(); },
  score: (down) => { shared.scoreboardOpen = down; },
  pause: () => { if (shared.playing) { if (isLocked()) document.exitPointerLock(); else showMenu(); } else if (IS_TOUCH) ui.play.click(); },
};

export { hideMenu, look, padActions };

// For the parts that load earlier and call these later
Object.assign(late, { showMenu });
