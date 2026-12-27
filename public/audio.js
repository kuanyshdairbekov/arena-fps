// The game's sound: effects, voices, announcer, ambience and music, all through Web Audio.
//
// Effects are short mp3 files decoded into memory and played with distance attenuation, stereo panning,
// a duller tone and more room echo the further away they are. Several takes of one sound (three rifle
// shots, four footsteps) are rotated so rapid fire does not sound like one sample on repeat.
// Music is streamed, cross-faded between tracks and over its own loop point.
// If a file is missing, a small synthesized fallback is used instead.
//
// Files: public/sounds/*.mp3 (first set), public/sounds/v2/*.mp3, speech in public/sounds/v3/*.mp3 and public/music/*.mp3 (generated with
// Higgsfield; rebuilt from the raw downloads by tools/audio/build.py). Listen to them all at /sounds.html.

import { settings, onChange } from './settings.js';
import { asset } from './assets.js';

const V2 = '/sounds/v2/';
const takes = (base, n) => Array.from({ length: n }, (_, i) => `${V2}${base}_${i + 1}.mp3`);
const one = (base) => [`${V2}${base}.mp3`];
const vox = (base) => [`/sounds/v3/${base}.mp3`]; // speech; the folder name changes with the voices (sounds are cached forever by name)
const old = (base) => [`/sounds/${base}.mp3`];

// name: [files, longest length in seconds (clips are cut to it, leading silence is always cut)]
export const BANK = {
  ui_click: [one('ui_click'), 0.12], // first: the menu needs it before anything else
  train_pass: [one('train_pass'), 9], train_horn: [one('train_horn'), 2.5], // the Metro's trains
  rifle: [takes('rifle', 3), 0.6], pistol: [takes('pistol', 3), 0.55], shotgun: [takes('shotgun', 2), 1],
  sniper: [takes('sniper', 1), 1.6], rpg: [one('rpg'), 1.5], explosion: [takes('explosion', 2), 2.4],
  empty: [old('empty'), 0.3], knife_swing: [takes('knife_swing', 2), 0.3], knife_stab: [one('knife_stab'), 0.35],
  knife_hit: [takes('knife_hit', 2), 0.3], knife_scrape: [takes('knife_scrape', 2), 0.45], knife_draw: [one('knife_draw'), 0.4],
  step_stone: [takes('step_stone', 4), 0.3], step_sand: [takes('step_sand', 4), 0.3], step_snow: [takes('step_snow', 4), 0.34], land: [takes('land', 2), 0.45],
  hit: [old('hit'), 0.35], headshot: [old('headshot'), 0.5], flesh: [takes('flesh', 2), 0.2],
  impact: [takes('impact', 3), 0.45], rico: [takes('rico', 3), 0.35], whiz: [takes('whiz', 3), 0.3],
  reload_rifle: [one('reload_rifle'), 2.2], reload_pistol: [one('reload_pistol'), 1.5], reload: [old('reload'), 2.2],
  shellin: [one('shellin'), 0.2], pump: [one('pump'), 0.5], bolt: [one('bolt'), 0.7], shell: [takes('shell', 2), 0.6],
  draw: [takes('draw', 2), 0.4], pin: [old('pin'), 0.8], bounce: [old('bounce'), 0.35],
  pickup: [old('pickup'), 0.9], door: [old('door'), 1.2], pad: [old('pad'), 1], lift: [old('lift'), 3],
  power: [old('power'), 2], gunpick: [old('gunpick'), 0.6],
  killding: [one('killding'), 0.4], horn: [one('horn'), 1.4], radio_on: [one('radio_on'), 0.25],
  ladder: [takes('ladder', 3), 0.36], // a boot on an iron rung (ffmpeg: three damped tones and a click)
  // «Бомба» and the smoke and flash grenades (made with ffmpeg from tones and noise, see README)
  bomb_beep: [one('bomb_beep'), 0.12], bomb_arm: [one('bomb_arm'), 0.55], bomb_plant: [one('bomb_plant'), 0.8], bomb_defuse: [one('bomb_defuse'), 0.75],
  smoke_hiss: [one('smoke_hiss'), 3.3], flash_bang: [one('flash_bang'), 1], flash_ring: [one('flash_ring'), 3.7],
  respawn: [one('respawn'), 0.8], heart: [one('heart'), 0.7],
  pain_m: [takes('pain_m', 3), 0.5], death_m: [takes('death_m', 2), 1.2],
  pain_f: [takes('pain_f', 4), 0.5], death_f: [takes('death_f', 3), 1.5],
};

// Soldiers speak with one of two voices of their skin; the line files are <voice>_<line>.mp3
export const VOICES = { m: ['vlad', 'barrett'], f: ['elena', 'liza'] };
export const LINES = {
  reload: ['reload1', 'reload2'], nade: ['nade1', 'nade2'], kill: ['kill1', 'kill2', 'kill3'], hurt: ['hurt'], go: ['go'],
};
export const ANNOUNCER = ['start', 'firstblood', 'double', 'triple', 'spree', 'headshot', 'quad', 'minute', 'victory', 'defeat', 'draw',
  'nice', 'beauty', 'keepup', 'merciless', 'unstop', 'dominating']; // the second row is praise
for (const set of Object.values(VOICES)) for (const v of set) for (const keys of Object.values(LINES)) for (const k of keys) BANK[`${v}_${k}`] = [vox(`${v}_${k}`), 3.5];
for (const k of ANNOUNCER) BANK[`ann_${k}`] = [vox(`ann_${k}`), 5];

// Music: gain evens out how loud the tracks were mastered
export const TRACKS = {
  menu: { url: '/music/menu.mp3', gain: 0.85 },
  villa: { url: '/music/villa.mp3', gain: 0.78 },
  desert: { url: '/music/desert.mp3', gain: 0.7 },
  fort: { url: '/music/fort.mp3', gain: 1 },
  office: { url: '/music/office.mp3', gain: 0.75 },
  metro: { url: '/music/metro.mp3', gain: 0.75 },
  baikonur: { url: '/music/baikonur.mp3', gain: 0.75 },
  ski: { url: '/music/ski.mp3', gain: 0.75 },
};
export const STINGS = { intro: { url: '/music/intro.mp3', gain: 0.9 }, victory: { url: '/music/victory.mp3', gain: 0.9 }, defeat: { url: '/music/defeat.mp3', gain: 1.8 } };
export const AMBIENCE = { villa: 0.5, desert: 0.55, fort: 0.4, office: 0.35, metro: 0.3, ski: 0.6, baikonur: 0.5 }; // map id: level of /sounds/v2/amb_<id>.mp3

// Loud sounds carry: they get the distance filter and the room echo
const LOUD = new Set(['rifle', 'pistol', 'shotgun', 'sniper', 'rpg', 'explosion']);
// What the weapon does by itself after your own shot: [sound, delay in seconds, volume]
const AFTER_SHOT = { rifle: ['shell', 0.32, 0.35], pistol: ['shell', 0.3, 0.3], shotgun: ['pump', 0.3, 0.6], sniper: ['bolt', 0.45, 0.6] };
// Reloads built from parts: [sound, delay, volume, rate]
const SEQUENCES = {
  reload_shotgun: [['shellin', 0.35, 1], ['shellin', 0.9, 1], ['shellin', 1.45, 1], ['pump', 2.05, 0.9]],
  reload_sniper: [['reload_rifle', 0, 0.9, 0.85], ['bolt', 2.35, 0.9]],
  reload_rpg: [['reload', 0, 0.8, 0.9]],
};

function trim(buf, maxLen) {
  const ch0 = buf.getChannelData(0);
  let start = 0;
  while (start < ch0.length && Math.abs(ch0[start]) < 0.02) start++;
  start = Math.max(0, start - Math.floor(buf.sampleRate * 0.002));
  const len = Math.min(ch0.length - start, Math.floor(maxLen * buf.sampleRate));
  if (len <= 0) return buf;
  const out = ctx.createBuffer(buf.numberOfChannels, len, buf.sampleRate);
  const fade = Math.min(len, Math.floor(buf.sampleRate * 0.08));
  const cut = len < ch0.length - start;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c).subarray(start, start + len);
    const dst = out.getChannelData(c);
    dst.set(src);
    if (cut) for (let i = 0; i < fade; i++) dst[len - 1 - i] *= i / fade; // fade out the cut
  }
  return out;
}

let ctx = null, master = null, sfxBus = null, sfxTone = null, voiceBus = null, musicBus = null, uiBus = null, echo = null;
const buffers = new Map(); // file url -> AudioBuffer
const lastTake = new Map(); // sound name -> index of the take played last

// A short room echo made from decaying noise, so there is no file to download for it
function makeEcho() {
  const len = Math.floor(ctx.sampleRate * 1.3), ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      lp += ((Math.random() * 2 - 1) - lp) * (0.55 - 0.4 * t); // the tail gets darker
      d[i] = lp * Math.pow(1 - t, 2.6) * (i < 400 ? i / 400 : 1);
    }
  }
  const conv = ctx.createConvolver();
  conv.buffer = ir;
  return conv;
}

function loadFile(url, maxLen) {
  return fetch(asset(url))
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
    .then((b) => ctx.decodeAudioData(b))
    .then((buf) => buffers.set(url, trim(buf, maxLen)))
    .catch(() => {});
}

export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = settings.volume;
  // Keeps a firefight from clipping when a dozen sounds land at once
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10; limiter.knee.value = 8; limiter.ratio.value = 6; limiter.attack.value = 0.003; limiter.release.value = 0.2;
  master.connect(limiter).connect(ctx.destination);

  sfxTone = ctx.createBiquadFilter(); // closes when you are badly hurt or dead
  sfxTone.type = 'lowpass'; sfxTone.frequency.value = 20000;
  sfxTone.connect(master);
  sfxBus = ctx.createGain(); sfxBus.connect(sfxTone);
  echo = makeEcho();
  const echoLevel = ctx.createGain(); echoLevel.gain.value = 0.5;
  echo.connect(echoLevel).connect(sfxTone);
  voiceBus = ctx.createGain(); voiceBus.gain.value = settings.voices; voiceBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = settings.music; musicBus.connect(master);
  uiBus = ctx.createGain(); uiBus.connect(master);

  onChange((s) => {
    master.gain.value = s.volume; voiceBus.gain.value = s.voices; musicBus.gain.value = s.music;
    if (s.music > 0 && wanted && (!deck || deck.el.paused)) playMusic(wanted);
    if (s.music <= 0 && deck) deck.el.pause();
  });

  // Load in the order of the list, a few at a time: guns and steps first, voices last
  const jobs = [];
  for (const [files, max] of Object.values(BANK)) for (const f of files) jobs.push([f, max]);
  let next = 0;
  const pump = () => { const j = jobs[next++]; if (j) loadFile(j[0], j[1]).then(pump); };
  for (let i = 0; i < 6; i++) pump();

  if (wanted) playMusic(wanted);
  if (wantedAmb) startAmbience(wantedAmb);
  for (const fn of waiting.splice(0)) fn();
}

// Runs fn once sound is unlocked: now if it already is, otherwise on the first tap or key
const waiting = [];
export function whenUnlocked(fn) { if (ctx) fn(); else waiting.push(fn); }

// listener: { pos: THREE.Vector3, yaw }
let listener = null;
export function setListener(pos, yaw) { listener = { pos, yaw }; }

// Which footstep set 'step' means on this map
let surface = 'stone';
export function setSurface(s) { surface = BANK[`step_${s}`] ? s : 'stone'; }

let reloadNodes = [];
/** Stops a reload sound that is still running (the player switched weapons). */
export function cancelReload() {
  for (const n of reloadNodes) { try { n.stop(); } catch { /* already over */ } }
  reloadNodes = [];
}

/**
 * play('rifle')                      – non-positional (own sounds)
 * play('rifle', { at: [x,y,z] })     – positional, attenuated by distance
 * delay: seconds from now; bus: 'sfx' | 'voice' | 'ui'
 */
export function play(name, { at = null, vol = 1, rate = 1, maxDist = 80, delay = 0, bus = 'sfx' } = {}) {
  globalThis.__sounds?.push([name, at ? 1 : 0]); // tests listen here (nothing in a real game)
  if (!ctx) return null;
  if (name === 'step') name = `step_${surface}`;
  if (name.startsWith('reload_')) {
    cancelReload();
    const seq = SEQUENCES[name];
    if (seq) { for (const [n, d, v, r = 1] of seq) reloadNodes.push(play(n, { vol: vol * v, rate: r, delay: d })); return null; }
    if (!BANK[name]) name = 'reload';
    const node = play1(name, { at, vol, rate, maxDist, delay, bus });
    reloadNodes.push(node);
    return node;
  }
  const node = play1(name, { at, vol, rate, maxDist, delay, bus });
  const after = !at && AFTER_SHOT[name];
  if (after) play1(after[0], { vol: after[2], delay: after[1], maxDist, rate: 1, bus: 'sfx', at: null });
  return node;
}

function play1(name, { at, vol, rate, maxDist, delay, bus }) {
  let gain = vol, pan = 0, dist = 0;
  if (at && listener) {
    const dx = at[0] - listener.pos.x, dy = at[1] - listener.pos.y, dz = at[2] - listener.pos.z;
    dist = Math.hypot(dx, dy, dz);
    if (dist > maxDist) return null;
    gain *= 1 / (1 + dist / 10);
    // Angle of the source relative to where the listener faces
    const ang = Math.atan2(dx, dz) - Math.atan2(-Math.sin(listener.yaw), -Math.cos(listener.yaw));
    pan = Math.max(-1, Math.min(1, -Math.sin(ang))) * Math.min(1, dist / 3);
  }
  const when = ctx.currentTime + delay;
  const g = ctx.createGain();
  g.gain.value = gain;
  let out = g;
  const loud = LOUD.has(name);
  if (loud && dist > 8) { // far shots lose their crack
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = Math.max(900, 16000 / (1 + (dist - 8) / 14));
    out.connect(f); out = f;
  }
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    out.connect(p);
    out = p;
  }
  out.connect(bus === 'voice' ? voiceBus : bus === 'ui' ? uiBus : sfxBus);
  if (loud) { // and gain a tail from the walls around
    const send = ctx.createGain();
    send.gain.value = at ? Math.min(0.7, 0.15 + dist / 90) : 0.12;
    out.connect(send).connect(echo);
  }

  const def = BANK[name];
  const ready = def ? def[0].filter((f) => buffers.has(f)) : [];
  if (ready.length) {
    let i = Math.floor(Math.random() * ready.length);
    if (ready.length > 1 && ready[i] === lastTake.get(name)) i = (i + 1) % ready.length;
    lastTake.set(name, ready[i]);
    const src = ctx.createBufferSource();
    src.buffer = buffers.get(ready[i]);
    src.playbackRate.value = rate * (bus === 'voice' ? 1 : 0.96 + Math.random() * 0.08);
    src.connect(g);
    src.start(when);
    return src;
  }
  if (!delay) fallback(name, g);
  return null;
}

// Bullets in the air: a crack where one lands, a zip when one passes your head
let lastImpact = 0, lastWhiz = 0;
export function bulletFx(from, to) {
  if (!ctx || !listener) return;
  const now = ctx.currentTime, L = listener.pos;
  if (now - lastImpact > 0.05 && to.distanceTo(L) < 35) {
    lastImpact = now;
    play1(Math.random() < 0.22 ? 'rico' : 'impact', { at: [to.x, to.y, to.z], vol: 0.6, rate: 1, maxDist: 35, delay: 0, bus: 'sfx' });
  }
  if (now - lastWhiz < 0.12 || from.distanceTo(L) < 5) return; // not your own shots
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, len2 = dx * dx + dy * dy + dz * dz;
  if (len2 < 1) return;
  const t = ((L.x - from.x) * dx + (L.y - from.y) * dy + (L.z - from.z) * dz) / len2;
  if (t < 0.05 || t > 0.97) return;
  const px = from.x + dx * t, py = from.y + dy * t, pz = from.z + dz * t;
  if (Math.hypot(px - L.x, py - L.y, pz - L.z) > 2.4) return;
  lastWhiz = now;
  play1('whiz', { at: [px, py, pz], vol: 1.6, rate: 1, maxDist: 10, delay: 0, bus: 'sfx' });
}

// ---------- Voices ----------
// who: { id, skin }. A soldier says one thing at a time.
const speaking = new Map(); // id -> time the current line ends
const voiceOf = (who) => { const set = VOICES[who.skin] || VOICES.m; return set[Math.abs(who.id | 0) % set.length]; };

// Who is silenced: your own soldier, the other soldiers, or every voice (the announcer too). Toggled by keys in the game.
const MUTE_KEY = 'arena-voice-mutes-v1';
export const mutes = { own: false, others: false, all: false };
try { const m = JSON.parse(localStorage.getItem(MUTE_KEY)) || {}; for (const k in mutes) mutes[k] = m[k] === true; } catch { /* storage is off */ }
export function toggleMute(kind) {
  mutes[kind] = !mutes[kind];
  try { localStorage.setItem(MUTE_KEY, JSON.stringify(mutes)); } catch { /* storage is off */ }
  return mutes[kind];
}
// A voice with no place in the world is your own soldier's
const silenced = (at) => mutes.all || (at ? mutes.others : mutes.own);

/** A spoken line: say(who, 'reload' | 'nade' | 'kill' | 'hurt' | 'go', { at, chance }) */
export function say(who, line, { at = null, chance = 1, vol = 1 } = {}) {
  if (!ctx || settings.voices <= 0 || silenced(at) || Math.random() > chance) return;
  const now = ctx.currentTime;
  if ((speaking.get(who.id) || 0) > now) return;
  const keys = LINES[line];
  const name = `${voiceOf(who)}_${keys[Math.floor(Math.random() * keys.length)]}`;
  const src = play1(name, { at, vol: at ? vol * 1.5 : vol * 0.7, rate: 1, maxDist: 40, delay: 0, bus: 'voice' });
  if (src) speaking.set(who.id, now + src.buffer.duration + 0.4);
}
/** A wordless cry: cry(who, 'pain' | 'death', { at }) */
export function cry(who, kind, { at = null, vol = 1 } = {}) {
  if (!ctx || settings.voices <= 0 || silenced(at)) return;
  const now = ctx.currentTime;
  if (kind === 'pain' && (speaking.get(who.id) || 0) > now) return;
  const src = play1(`${kind}_${who.skin === 'f' ? 'f' : 'm'}`, { at, vol: at ? vol * 1.4 : vol * 0.8, rate: 0.95 + Math.random() * 0.1, maxDist: 45, delay: 0, bus: 'voice' });
  if (src) speaking.set(who.id, now + (kind === 'death' ? 2.5 : 0.5));
}

// The announcer never talks over himself: lines wait their turn, stale ones are dropped
let annFree = 0;
export function announce(key) {
  if (!ctx || settings.voices <= 0 || mutes.all) return;
  const now = ctx.currentTime, wait = Math.max(0, annFree - now);
  if (wait > 2.5) return;
  const src = play1(`ann_${key}`, { at: null, vol: 1, rate: 1, maxDist: 0, delay: wait, bus: 'voice' });
  if (src) annFree = now + wait + src.buffer.duration + 0.15;
}

// Your own kills: a confirming ding, and the announcer counts doubles, triples and streaks, and praises
let streak = 0, chain = 0, chainAt = 0;
export function myKill(head) {
  if (!ctx) return;
  const now = ctx.currentTime;
  play1('killding', { at: null, vol: 0.7, rate: 1, maxDist: 0, delay: 0.05, bus: 'ui' });
  chain = now - chainAt < 4.5 ? chain + 1 : 1;
  chainAt = now; streak++;
  if (chain === 2) announce('double');
  else if (chain === 3) announce('triple');
  else if (chain >= 4) announce('merciless');
  else if (streak === 3) announce('keepup');
  else if (streak === 5) announce('spree');
  else if (streak === 7) announce('unstop');
  else if (streak >= 10 && streak % 5 === 0) announce('dominating');
  else if (head) { if (Math.random() < 0.6) announce('headshot'); else if (Math.random() < 0.5) announce('nice'); }
  else if (Math.random() < 0.1) announce('beauty');
}
export function myDeath() { streak = 0; chain = 0; }

// How hurt you are: a heartbeat under 30 hp, and the world goes dull; duller still when you are down
let beatAt = 0, toneNow = 20000;
export function setVitals(hp, alive) {
  if (!ctx) return;
  const want = !alive ? 650 : hp <= 30 ? 3200 + hp * 60 : 20000;
  if (want !== toneNow) { toneNow = want; sfxTone.frequency.setTargetAtTime(want, ctx.currentTime, 0.12); }
  if (alive && hp > 0 && hp <= 30 && ctx.currentTime >= beatAt) {
    beatAt = ctx.currentTime + 0.62 + hp / 90;
    play1('heart', { at: null, vol: 0.9 - hp / 75, rate: 1, maxDist: 0, delay: 0, bus: 'ui' });
  }
}

// ---------- Interface ----------
/** ui('click') for a press, ui('hover') for the pointer arriving on a button */
export function ui(kind = 'click') {
  if (!ctx) return;
  play1('ui_click', { at: null, vol: kind === 'hover' ? 0.18 : 0.55, rate: kind === 'hover' ? 1.7 : 1, maxDist: 0, delay: 0, bus: 'ui' });
}
/** Every button, switch and list on the page clicks; with a mouse they also tick on hover. */
export function bindUiSounds(root = document) {
  const sel = 'button, select, input[type=checkbox], a[href]';
  root.addEventListener('click', (e) => { if (e.target.closest?.(sel)) ui('click'); }, true);
  let over = null;
  root.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = e.target.closest?.('button');
    if (b && b !== over) ui('hover');
    over = b;
  }, true);
}

// ---------- Music ----------
// One track plays at a time. A new one fades in over the old one; a track also fades over its own end
// into its start, so the loop has no gap.
let deck = null, wanted = null;
const LOOP_FADE = 3;

function ramp(param, to, sec) {
  const t = ctx.currentTime;
  param.cancelScheduledValues(t);
  param.setValueAtTime(param.value, t);
  param.linearRampToValueAtTime(to, t + sec);
}
function openDeck(tr, fadeIn) {
  const el = new Audio(asset(tr.url));
  el.preload = 'auto';
  const gain = ctx.createGain();
  gain.gain.value = 0;
  ctx.createMediaElementSource(el).connect(gain).connect(musicBus);
  const d = { el, gain, tr, done: false };
  el.addEventListener('timeupdate', () => {
    if (d !== deck || d.done || !el.duration || el.duration - el.currentTime > LOOP_FADE) return;
    d.done = true; // near the end: start the same track again underneath and swap
    closeDeck(d, LOOP_FADE);
    deck = openDeck(tr, LOOP_FADE);
  });
  el.addEventListener('ended', () => { if (d === deck) { el.currentTime = 0; el.play().catch(() => {}); } });
  el.play().catch(() => {});
  ramp(gain.gain, tr.gain, fadeIn);
  return d;
}
function closeDeck(d, sec) {
  if (!d) return;
  ramp(d.gain.gain, 0, sec);
  setTimeout(() => { d.el.pause(); d.el.removeAttribute('src'); d.gain.disconnect(); }, sec * 1000 + 100);
}

/** playMusic('menu' | 'villa' | 'desert' | 'fort' | 'office' | 'metro' | a file url). Safe to call before the first tap: it starts once sound is unlocked. */
export function playMusic(key) {
  wanted = key;
  if (!ctx || !key || settings.music <= 0) return;
  const tr = TRACKS[key] || Object.values(TRACKS).find((t) => t.url === key) || { url: key, gain: 1 };
  if (deck && deck.tr.url === tr.url) { if (deck.el.paused) deck.el.play().catch(() => {}); return; }
  closeDeck(deck, 1.2);
  deck = openDeck(tr, 1.5);
}
export function stopMusic(sec = 1) { wanted = null; closeDeck(deck, sec); deck = null; }
export const startMusic = playMusic; // the old name

/** A short one-off piece over the music, which steps back while it plays: sting('intro' | 'victory' | 'defeat') */
export function sting(key) {
  const s = STINGS[key];
  if (!ctx || !s || settings.music <= 0) return;
  const go = () => {
    const buf = buffers.get(s.url);
    if (!buf) return;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; g.gain.value = s.gain;
    src.connect(g).connect(musicBus);
    src.start();
    if (deck) {
      const d = deck;
      ramp(d.gain.gain, d.tr.gain * 0.2, 0.3);
      setTimeout(() => { if (d === deck) ramp(d.gain.gain, d.tr.gain, 2); }, buf.duration * 1000);
    }
  };
  if (buffers.has(s.url)) go(); else loadFile(s.url, 30).then(go);
}

// ---------- Ambience ----------
let amb = null, wantedAmb = null, ambGain = null, ambAt = 1;
/** The map's own air (wind, birds, drips), looping quietly under everything. */
export function startAmbience(mapId) {
  wantedAmb = mapId;
  if (!ctx || amb || !AMBIENCE[mapId]) return;
  const url = `${V2}amb_${mapId}.mp3`;
  amb = true;
  loadFile(url, 60).then(() => {
    const buf = buffers.get(url);
    if (!buf) { amb = null; return; }
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; src.loop = true;
    src.loopStart = 0.05; src.loopEnd = buf.duration - 0.05; // stay clear of the encoder's padding
    g.gain.value = 0;
    src.connect(g).connect(sfxBus);
    src.start();
    ramp(g.gain, AMBIENCE[mapId], 3);
    amb = src; ambGain = g; ambAt = 1;
  });
}
/** The weather gets louder or quieter: k times the map's usual level (the wind in a snowstorm). */
export function ambienceLevel(k) {
  if (!ctx || !ambGain || !AMBIENCE[wantedAmb] || Math.abs(k - ambAt) < 0.03) return;
  ambAt = k;
  ambGain.gain.setTargetAtTime(AMBIENCE[wantedAmb] * k, ctx.currentTime, 0.4);
}

function fallback(name, dest) {
  const t = ctx.currentTime;
  const noise = (dur, freq) => {
    const len = Math.floor(ctx.sampleRate * dur);
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = b.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const s = ctx.createBufferSource(); s.buffer = b;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    s.connect(f).connect(dest); s.start();
  };
  const tone = (freq, dur, type = 'square', v = 0.15) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(dest); o.start(); o.stop(t + dur);
  };
  // a note that slides from one pitch to another
  const sweep = (f0, f1, dur, type = 'sine', v = 0.2, at = 0) => {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(v, t + at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + at + dur);
    o.connect(g).connect(dest); o.start(t + at); o.stop(t + at + dur + 0.02);
  };
  if (name.startsWith('step_')) name = 'step';
  switch (name) {
    case 'pad': sweep(160, 900, 0.32, 'triangle', 0.3); sweep(90, 40, 0.18, 'sine', 0.35); noise(0.25, 1800); break;
    case 'lift': sweep(70, 110, 1.3, 'sawtooth', 0.07); sweep(140, 220, 1.3, 'triangle', 0.05); break;
    case 'power': [392, 523, 659, 784].forEach((f, i) => sweep(f, f * 1.01, 0.5, 'triangle', 0.16, i * 0.07)); sweep(98, 196, 0.6, 'sawtooth', 0.05); break;
    case 'gunpick': sweep(300, 180, 0.09, 'square', 0.08); sweep(520, 760, 0.12, 'triangle', 0.14, 0.07); break;
    case 'rifle': case 'pistol': noise(0.12, 2200); break;
    case 'shotgun': case 'sniper': case 'rpg': noise(0.3, 1200); break;
    case 'explosion': noise(0.8, 400); break;
    case 'knife_swing': case 'knife_stab': noise(0.12, 4000); break;
    case 'knife_scrape': noise(0.1, 6000); break;
    case 'step': case 'land': noise(0.05, 300); break;
    case 'ladder': tone(900, 0.05, 'triangle', 0.08); noise(0.04, 2500); break;
    case 'hit': tone(900, 0.06); break;
    case 'headshot': tone(1500, 0.08); break;
    case 'knife_hit': tone(200, 0.1, 'sawtooth'); break;
    case 'door': tone(140, 0.25, 'sawtooth', 0.05); noise(0.15, 500); break;
    case 'ui_click': tone(700, 0.03, 'triangle', 0.06); break;
    case 'killding': tone(1200, 0.15, 'triangle', 0.1); break;
    case 'pickup': case 'empty': case 'bounce': case 'pin': case 'reload': tone(500, 0.06, 'triangle', 0.08); break;
    default: // voices, casings, impacts and the like are simply left out
  }
}
