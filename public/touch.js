// On-screen controls for phones and tablets.
// Layout and look follow the platform: Material-style round buttons on Android,
// frosted-glass buttons respecting the notch / home-indicator safe areas on iOS.

import { settings, onChange, save } from './settings.js';

const ua = navigator.userAgent;
export const IS_IOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const IS_ANDROID = /Android/i.test(ua);
export const IS_TOUCH = IS_IOS || IS_ANDROID || matchMedia('(pointer: coarse)').matches;

export const touch = {
  enabled: false,
  move: { x: 0, y: 0 },   // joystick, -1..1 (y: forward positive)
  sprint: false,
  lookDX: 0, lookDY: 0,   // accumulated pixels, consumed by the game each frame
  fire: false,
  fireTap: false,
  usedAt: 0,              // when a finger last steered or aimed (aim help is for thumbs, not for a mouse)
};

// A slow drag turns the view less than its length and a quick swipe more: small corrections
// stay precise, and a full turn does not take three swipes. Up and down is a little calmer.
let lookAt = 0;
function addLook(dx, dy) {
  const now = performance.now(), ms = Math.min(50, Math.max(4, now - lookAt));
  lookAt = now;
  let k = 1;
  if (settings.touchAccel) {
    const v = Math.hypot(dx, dy) / ms; // pixels per millisecond
    const t = Math.min(1, Math.max(0, (v - 0.12) / 1.3));
    k = 0.72 + 0.95 * t * t * (3 - 2 * t);
  }
  touch.lookDX += dx * k;
  touch.lookDY += dy * k * 0.82;
  touch.usedAt = now;
}

function platform() {
  if (settings.touchLayout !== 'auto') return settings.touchLayout;
  return IS_IOS ? 'ios' : 'android';
}

export function setupTouch(actions) {
  if (!IS_TOUCH) return;
  touch.enabled = true;
  const root = document.getElementById('touch');
  const applyPlatform = () => {
    document.body.classList.toggle('ios', platform() === 'ios');
    document.body.classList.toggle('android', platform() === 'android');
  };
  applyPlatform();
  onChange(applyPlatform);
  applyLayout();
  onChange(applyLayout);
  document.body.classList.add('touch');

  root.innerHTML = `
    <div id="t-look"></div>
    <div id="t-joyzone"><div id="t-joy"><div id="t-knob"></div></div></div>
    <button class="tb" id="t-pause" aria-label="Меню">❚❚</button>
    <button class="tb" id="t-fire" aria-label="Огонь">✹</button>
    <button class="tb" id="t-fire2" aria-label="Огонь">✹</button>
    <button class="tb" id="t-aim" aria-label="Прицел">◎</button>
    <button class="tb" id="t-jump" aria-label="Прыжок">⤒</button>
    <button class="tb" id="t-reload" aria-label="Перезарядка">R</button>
    <button class="tb" id="t-nade" aria-label="Граната">G</button>
    <button class="tb" id="t-nk" aria-label="Другая граната">💥</button>
    <button class="tb" id="t-switch" aria-label="Сменить оружие">⇄</button>
    <button class="tb" id="t-crouch" aria-label="Присесть">⤓</button>
    <button class="tb" id="t-use" aria-label="Дверь">🚪</button>
    <button class="tb" id="t-inspect" aria-label="Осмотреть оружие">👁</button>
    <button class="tb" id="t-score" aria-label="Счёт">📊</button>
    <button class="tb" id="t-radio" aria-label="Радио: команды ботам">📻</button>
    <div id="t-edit"><span>Перетащите кнопки, куда удобно</span><button id="t-edit-reset">Сбросить</button><button id="t-edit-done">Готово</button></div>
  `;
  setupLayoutEditor(root);

  // ---- Look: drag anywhere on the right side ----
  const look = root.querySelector('#t-look');
  trackDrag(look, null, addLook, null);

  // ---- Joystick: appears where the thumb lands ----
  const zone = root.querySelector('#t-joyzone');
  const joy = root.querySelector('#t-joy');
  const knob = root.querySelector('#t-knob');
  const R = 55, DEAD = 0.14;
  let origin = null;
  trackDrag(zone,
    (x, y) => {
      const rect = zone.getBoundingClientRect();
      origin = { x, y, left: rect.left, top: rect.top };
      joy.style.left = `${x - rect.left}px`;
      joy.style.top = `${y - rect.top}px`;
      joy.classList.add('active');
    },
    (dx, dy, x, y) => {
      let ox = x - origin.x, oy = y - origin.y;
      const len = Math.hypot(ox, oy);
      touch.sprint = len > R * 1.15 && -oy > Math.abs(ox) * 0.6; // pushed past the rim, forwards
      joy.classList.toggle('sprint', touch.sprint);
      // the stick follows a thumb that wanders far from where it landed, so turning back is instant
      if (len > R * 1.7) {
        const k = (len - R * 1.7) / len;
        origin.x += ox * k; origin.y += oy * k;
        joy.style.left = `${origin.x - origin.left}px`;
        joy.style.top = `${origin.y - origin.top}px`;
      }
      if (len > R) { ox = (ox / len) * R; oy = (oy / len) * R; }
      knob.style.transform = `translate(${ox}px, ${oy}px)`;
      // nothing happens in the middle of the stick: a resting thumb does not creep
      const m = Math.min(1, len / R), out = m < DEAD ? 0 : (m - DEAD) / (1 - DEAD);
      touch.move.x = len ? (ox / Math.min(len, R)) * out : 0;
      touch.move.y = len ? (-oy / Math.min(len, R)) * out : 0;
      touch.usedAt = performance.now();
    },
    () => {
      touch.move.x = touch.move.y = 0; touch.sprint = false;
      knob.style.transform = '';
      joy.classList.remove('active', 'sprint');
    });

  // ---- Fire buttons: hold to fire, dragging on them also aims ----
  for (const id of ['#t-fire', '#t-fire2']) {
    trackDrag(root.querySelector(id),
      () => { touch.fire = true; touch.fireTap = true; },
      addLook,
      () => { touch.fire = false; });
  }
  const tap = (id, fn) => root.querySelector(id).addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    navigator.vibrate?.(10);
    fn();
  });
  tap('#t-aim', actions.aim);
  tap('#t-jump', actions.jump);
  tap('#t-reload', actions.reload);
  // Grenade: hold to aim (dragging also turns the view), release to throw
  trackDrag(root.querySelector('#t-nade'),
    () => { navigator.vibrate?.(10); actions.nadeDown(); },
    addLook,
    () => actions.nadeUp());
  const crouchBtn = root.querySelector('#t-crouch');
  tap('#t-crouch', () => crouchBtn.classList.toggle('on', actions.crouch()));
  tap('#t-switch', actions.next);
  tap('#t-inspect', actions.inspect);
  tap('#t-use', actions.use);
  const scoreBtn = root.querySelector('#t-score');
  tap('#t-score', () => scoreBtn.classList.toggle('on', actions.score()));
  tap('#t-radio', actions.radio);
  tap('#t-pause', actions.pause);
}

// ---- Size, transparency and place of the buttons ----
function applyLayout() {
  const st = document.body.style;
  st.setProperty('--tb-scale', settings.btnScale);
  st.setProperty('--tb-op', settings.btnOpacity);
  for (const b of document.querySelectorAll('#touch .tb')) {
    const p = settings.touchPos?.[b.id];
    b.style.translate = p ? `${p[0]}px ${p[1]}px` : '';
  }
}
// "Place the buttons" in the settings: the buttons are shown over the menu and each can be dragged.
// Where a button went is kept as its shift from the standard place.
function setupLayoutEditor(root) {
  let drag = null;
  const editing = () => document.body.classList.contains('layout-edit');
  addEventListener('arena-edit-layout', () => document.body.classList.add('layout-edit'));
  root.querySelector('#t-edit-done').onclick = () => document.body.classList.remove('layout-edit');
  root.querySelector('#t-edit-reset').onclick = () => { settings.touchPos = {}; save(); applyLayout(); };
  // caught before the buttons hear it, so nothing fires or jumps while they are being moved
  root.addEventListener('pointerdown', (e) => {
    if (!editing() || e.target.closest('#t-edit')) return;
    e.stopPropagation(); e.preventDefault();
    const b = e.target.closest('.tb');
    if (!b) return;
    const p = settings.touchPos?.[b.id] || [0, 0];
    drag = { b, id: e.pointerId, x: e.clientX, y: e.clientY, px: p[0], py: p[1], rect: b.getBoundingClientRect() };
    b.classList.add('moving');
  }, true);
  root.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.stopPropagation();
    const r = drag.rect;
    // never off the screen, where it could not be reached again
    const dx = Math.min(innerWidth - r.right, Math.max(-r.left, e.clientX - drag.x));
    const dy = Math.min(innerHeight - r.bottom, Math.max(-r.top, e.clientY - drag.y));
    drag.pos = [Math.round(drag.px + dx), Math.round(drag.py + dy)];
    drag.b.style.translate = `${drag.pos[0]}px ${drag.pos[1]}px`;
  }, true);
  const drop = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.b.classList.remove('moving');
    if (drag.pos) { settings.touchPos = { ...settings.touchPos, [drag.b.id]: drag.pos }; save(); }
    drag = null;
  };
  root.addEventListener('pointerup', drop, true);
  root.addEventListener('pointercancel', drop, true);
}

// Every drag in progress, so all of them can be released at once (menu, app switch)
const activeDrags = new Set();
export function releaseAllTouches() {
  for (const end of [...activeDrags]) end();
  touch.move.x = touch.move.y = 0;
  touch.sprint = false;
  touch.fire = false;
}
addEventListener('blur', releaseAllTouches);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAllTouches(); });

// Pointer tracking for one element; supports several fingers on different elements.
// Phones sometimes never deliver the finger's "up" event (system gestures, pop-ups);
// a new touch on the element then replaces the stale one instead of being ignored.
function trackDrag(el, onStart, onMove, onEnd) {
  let id = null, lx = 0, ly = 0;
  const release = () => {
    if (id === null) return;
    id = null;
    activeDrags.delete(release);
    onEnd?.();
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (id !== null) release();
    id = e.pointerId; lx = e.clientX; ly = e.clientY;
    activeDrags.add(release);
    el.setPointerCapture?.(id);
    onStart?.(e.clientX, e.clientY);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    e.preventDefault();
    const dx = e.clientX - lx, dy = e.clientY - ly;
    lx = e.clientX; ly = e.clientY;
    onMove?.(dx, dy, e.clientX, e.clientY);
  });
  const end = (e) => { if (e.pointerId === id) release(); };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
}

// Fullscreen + landscape lock where the platform allows it (Android / Chrome).
// iPhone Safari has no fullscreen API for pages: we show a hint instead.
export async function enterMobileFullscreen() {
  if (!IS_TOUCH) return;
  if (IS_IOS) return;
  try {
    await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    await screen.orientation?.lock?.('landscape');
  } catch { /* user can still play in the browser window */ }
}
