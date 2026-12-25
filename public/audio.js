// Sound effects generated with ElevenLabs (public/sounds/*.mp3),
// played through Web Audio with distance attenuation and stereo panning.
// If a file is missing, a small synthesized fallback is used instead.

import { settings, onChange } from './settings.js';

const NAMES = [
  'rifle', 'pistol', 'shotgun', 'sniper', 'knife_swing', 'knife_hit',
  'explosion', 'pin', 'reload', 'empty', 'step', 'hit', 'headshot', 'bounce', 'pickup', 'door',
  'pad', 'lift', 'power', 'gunpick', // generated with Higgsfield for the Fort
];

// Max clip length in seconds: generated clips have long tails, and rapid fire
// would stack them into mush. Leading silence is cut so sounds start instantly.
const MAX_LEN = {
  rifle: 0.7, pistol: 0.6, shotgun: 1.4, sniper: 2.2, knife_swing: 0.45, knife_hit: 0.5,
  explosion: 3, pin: 0.8, reload: 2.2, empty: 0.3, step: 0.35, hit: 0.35, headshot: 0.5,
  bounce: 0.35, pickup: 0.9, door: 1.2,
  pad: 1, lift: 3, power: 2, gunpick: 0.6,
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
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c).subarray(start, start + len);
    const dst = out.getChannelData(c);
    dst.set(src);
    for (let i = 0; i < fade; i++) dst[len - 1 - i] *= i / fade; // fade out the cut
  }
  return out;
}

let ctx = null, master = null;
const buffers = new Map();

export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = settings.volume;
  master.connect(ctx.destination);
  onChange((s) => { master.gain.value = s.volume; if (music) music.volume = s.volume * s.music; });
  for (const n of NAMES) {
    fetch(`/sounds/${n}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => buffers.set(n, trim(buf, MAX_LEN[n] ?? 1)))
      .catch(() => {});
  }
}

// Background music: one looping track per map (MAP.music), with its own volume in the settings
let music = null;
export function startMusic(url) {
  if (music) { if (music.paused) music.play().catch(() => {}); return; }
  music = new Audio(url);
  music.loop = true;
  music.volume = settings.volume * settings.music;
  music.play().catch(() => {});
}

// listener: { pos: THREE.Vector3, yaw }
let listener = null;
export function setListener(pos, yaw) { listener = { pos, yaw }; }

/**
 * play('rifle')                      – non-positional (own sounds)
 * play('rifle', { at: [x,y,z] })     – positional, attenuated by distance
 */
export function play(name, { at = null, vol = 1, rate = 1, maxDist = 80 } = {}) {
  if (!ctx) return;
  let gain = vol, pan = 0;
  if (at && listener) {
    const dx = at[0] - listener.pos.x, dy = at[1] - listener.pos.y, dz = at[2] - listener.pos.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > maxDist) return;
    gain *= 1 / (1 + d / 10);
    // Angle of the source relative to where the listener faces
    const ang = Math.atan2(dx, dz) - Math.atan2(-Math.sin(listener.yaw), -Math.cos(listener.yaw));
    pan = Math.max(-1, Math.min(1, -Math.sin(ang))) * Math.min(1, d / 3);
  }
  const g = ctx.createGain();
  g.gain.value = gain;
  let out = g;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p);
    out = p;
  }
  out.connect(master);

  const buf = buffers.get(name);
  if (buf) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
    src.connect(g);
    src.start();
  } else {
    fallback(name, g);
  }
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
  switch (name) {
    case 'pad': sweep(160, 900, 0.32, 'triangle', 0.3); sweep(90, 40, 0.18, 'sine', 0.35); noise(0.25, 1800); break;
    case 'lift': sweep(70, 110, 1.3, 'sawtooth', 0.07); sweep(140, 220, 1.3, 'triangle', 0.05); break;
    case 'power': [392, 523, 659, 784].forEach((f, i) => sweep(f, f * 1.01, 0.5, 'triangle', 0.16, i * 0.07)); sweep(98, 196, 0.6, 'sawtooth', 0.05); break;
    case 'gunpick': sweep(300, 180, 0.09, 'square', 0.08); sweep(520, 760, 0.12, 'triangle', 0.14, 0.07); break;
    case 'rifle': case 'pistol': noise(0.12, 2200); break;
    case 'shotgun': case 'sniper': noise(0.3, 1200); break;
    case 'explosion': noise(0.8, 400); break;
    case 'knife_swing': noise(0.12, 4000); break;
    case 'step': noise(0.05, 300); break;
    case 'hit': tone(900, 0.06); break;
    case 'headshot': tone(1500, 0.08); break;
    case 'knife_hit': tone(200, 0.1, 'sawtooth'); break;
    case 'door': tone(140, 0.25, 'sawtooth', 0.05); noise(0.15, 500); break;
    default: tone(500, 0.06, 'triangle', 0.08);
  }
}
