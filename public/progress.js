// Experience, levels and what they open. Shared by the menu, the game and the server.
//
// A player earns experience for kills and finished rounds; experience makes levels; a level opens
// a character or a weapon finish. A few rare ones are opened by a task instead (so many kills with
// the sniper rifle, ...). The server counts everything and hands the player's device a signed
// record of it (server/progress.js); the device keeps the record and shows it back when it joins.
import { SKINS, SKIN } from './skins.js';
import { WEAPON_SKINS, weaponSkin } from './weapon-skins.js';

// Experience for one thing done
export const XP = {
  kill: 100,                               // a person
  bot: { easy: 30, normal: 50, hard: 70 }, // a bot, by how hard it is
  head: 25,                                // extra for a headshot
  knife: 50,                               // extra for a knife kill
  round: 100,                              // a round played to its end
  win: 150,                                // and won
  plant: 60,                               // «Бомба»: the bomb set
  defuse: 100,                             // and taken apart
};
// What is counted besides experience, in the order of the record
export const STATS = ['kills', 'heads', 'knife', 'sniper', 'wins', 'rounds'];
export const freshProfile = () => ({ xp: 0, s: Object.fromEntries(STATS.map((k) => [k, 0])) });

// Level 1 at the start; each next level costs 150 more than the one before
const need = (level) => 400 + 150 * (level - 1);
export function levelOf(xp) {
  let level = 1, left = Math.max(0, xp | 0);
  while (left >= need(level)) left -= need(level++);
  return { level, into: left, need: need(level) };
}

// What opens when. kind 'char': a character from skins.js; kind 'wskin': a finish of weapon w.
// Either a level, or a task: `stat` from STATS has to reach `n`.
// Anything not listed here (the first two characters of each side, the standard weapons) is open from the start.
export const REWARDS = [
  { kind: 'wskin', w: 'knife', id: 'pyshaq', level: 2 },
  { kind: 'char', id: 'mask', level: 3 },
  { kind: 'char', id: 'us', level: 4 },
  { kind: 'wskin', w: 'rifle', id: 'buran', level: 5 },
  { kind: 'char', id: 'insurgent', level: 6 },
  { kind: 'char', id: 'fr', level: 7 },
  { kind: 'wskin', w: 'sniper', id: 'berkut', level: 8 },
  { kind: 'char', id: 'jungle', level: 9 },
  { kind: 'char', id: 'uk', level: 10 },
  { kind: 'wskin', w: 'knife', id: 'tyrnaq', level: 11 },
  { kind: 'char', id: 'merc-f', level: 12 },
  { kind: 'char', id: 'spec-f', level: 13 },
  { kind: 'wskin', w: 'rifle', id: 'barys', level: 14 },
  { kind: 'wskin', w: 'sniper', id: 'tengri', level: 15 },
  { kind: 'wskin', w: 'knife', id: 'taktik', level: 16 },
  { kind: 'wskin', w: 'knife', id: 'qanjar', stat: 'knife', n: 25, task: 'Убить ножом 25 раз' },
  { kind: 'wskin', w: 'sniper', id: 'altyn', stat: 'sniper', n: 50, task: 'Убить из снайперки 50 раз' },
  { kind: 'wskin', w: 'rifle', id: 'orda', stat: 'heads', n: 100, task: 'Попасть в голову 100 раз (убийства)' },
  { kind: 'char', id: 'kz', stat: 'wins', n: 10, task: 'Выиграть 10 раундов' },
  { kind: 'char', id: 'heist', stat: 'kills', n: 300, task: 'Убить 300 врагов' },
];
const keyOf = (kind, w, id) => (kind === 'char' ? `c:${id}` : `w:${w}:${id}`);
const BY_KEY = new Map(REWARDS.map((r) => [keyOf(r.kind, r.w, r.id), r]));
export const rewardFor = (kind, w, id) => BY_KEY.get(keyOf(kind, w, id));
export const rewardName = (r) => (r.kind === 'char' ? SKIN[r.id]?.name : weaponSkin(r.w, r.id)?.name) || r.id;
export const rewardPicture = (r) => (r.kind === 'char' ? `/ui/char-${r.id}.jpg` : `/ui/wskin-${r.w}-${r.id}.jpg`);

export const earned = (prof, r) => (r.level ? levelOf(prof.xp).level >= r.level : prof.s[r.stat] >= r.n);
// May this player wear it? (the standard look, id '', is always open)
export function isOpen(prof, kind, w, id) {
  const r = rewardFor(kind, w, id);
  return !r || earned(prof, r);
}
// What became open between two states of a player's record
export const newlyOpen = (before, after) => REWARDS.filter((r) => !earned(before, r) && earned(after, r));

// The record as it travels: 'body.signature'. The body is a short list of numbers; only the server
// can make the signature, so a device cannot write itself a better record.
export function packProfile(prof) {
  return btoa(JSON.stringify([1, prof.xp, ...STATS.map((k) => prof.s[k])])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// The numbers of a record, without checking who signed it (the menu shows them; the server checks)
export function peekProfile(token) {
  if (typeof token !== 'string' || token.length > 300) return null;
  try {
    const a = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
    if (!Array.isArray(a) || a[0] !== 1 || a.length !== STATS.length + 2) return null;
    if (!a.every((v) => Number.isInteger(v) && v >= 0 && v < 1e9)) return null;
    return { xp: a[1], s: Object.fromEntries(STATS.map((k, i) => [k, a[i + 2]])) };
  } catch { return null; }
}

// every character and finish has to be either open from the start or listed above exactly once
export const FREE_CHARS = SKINS.filter((s) => !rewardFor('char', null, s.id)).map((s) => s.id);
export const ALL_FINISHES = Object.entries(WEAPON_SKINS).flatMap(([w, list]) => list.map((s) => ({ w, id: s.id })));
