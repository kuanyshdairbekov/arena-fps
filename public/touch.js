// On-screen controls for phones and tablets.
// Layout and look follow the platform: Material-style round buttons on Android,
// frosted-glass buttons respecting the notch / home-indicator safe areas on iOS.

import { settings, onChange } from './settings.js';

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
};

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
    <button class="tb" id="t-switch" aria-label="Сменить оружие">⇄</button>
    <button class="tb" id="t-crouch" aria-label="Присесть">⤓</button>
    <button class="tb" id="t-use" aria-label="Дверь">🚪</button>
    <button class="tb" id="t-score" aria-label="Счёт">📊</button>
  `;

  // ---- Look: drag anywhere on the right side ----
  const look = root.querySelector('#t-look');
  trackDrag(look, null, (dx, dy) => { touch.lookDX += dx; touch.lookDY += dy; }, null);

  // ---- Joystick: appears where the thumb lands ----
  const zone = root.querySelector('#t-joyzone');
  const joy = root.querySelector('#t-joy');
  const knob = root.querySelector('#t-knob');
  const R = 55;
  let origin = null;
  trackDrag(zone,
    (x, y) => {
      const rect = zone.getBoundingClientRect();
      origin = { x, y };
      joy.style.left = `${x - rect.left}px`;
      joy.style.top = `${y - rect.top}px`;
      joy.classList.add('active');
    },
    (dx, dy, x, y) => {
      let ox = x - origin.x, oy = y - origin.y;
      const len = Math.hypot(ox, oy);
      touch.sprint = len > R * 1.15;
      if (len > R) { ox = (ox / len) * R; oy = (oy / len) * R; }
      knob.style.transform = `translate(${ox}px, ${oy}px)`;
      touch.move.x = ox / R;
      touch.move.y = -oy / R;
    },
    () => {
      touch.move.x = touch.move.y = 0; touch.sprint = false;
      knob.style.transform = '';
      joy.classList.remove('active');
    });

  // ---- Fire buttons: hold to fire, dragging on them also aims ----
  for (const id of ['#t-fire', '#t-fire2']) {
    trackDrag(root.querySelector(id),
      () => { touch.fire = true; touch.fireTap = true; },
      (dx, dy) => { touch.lookDX += dx; touch.lookDY += dy; },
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
    (dx, dy) => { touch.lookDX += dx; touch.lookDY += dy; },
    () => actions.nadeUp());
  const crouchBtn = root.querySelector('#t-crouch');
  tap('#t-crouch', () => crouchBtn.classList.toggle('on', actions.crouch()));
  tap('#t-switch', actions.next);
  tap('#t-use', actions.use);
  const scoreBtn = root.querySelector('#t-score');
  tap('#t-score', () => scoreBtn.classList.toggle('on', actions.score()));
  tap('#t-pause', actions.pause);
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
