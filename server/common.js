// What the server's parts share: settings, small helpers, and the counter that numbers players.
import { NET } from '../public/map.js';

export const RESPAWN_MS = NET.respawnMs;
export const PICKUP_RESPAWN_MS = 20000;
// Rounds: 20 minutes of play, then a results screen and a short break before the next one
export const ROUND_MS = (Number(process.env.ROUND_MIN) || 20) * 60 * 1000;
export const BREAK_MS = (Number(process.env.BREAK_SEC) || 15) * 1000;
// Rooms for friends: how many at once, how many people in one, and how long an empty one keeps its code
// (a room with four people and four bots takes about 2.5% of one processor core; the free server has a tenth of a core)
export const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 6;
export const ROOM_MAX_PLAYERS = Number(process.env.ROOM_MAX_PLAYERS) || 12;
export const ROOM_IDLE_MS = (Number(process.env.ROOM_IDLE_MIN) || 10) * 60 * 1000;

// Every player and bot on the server, in any match, gets the next number
export const ids = { next: 1 };

// Which gun a bot would rather hold (it carries one)
export const GUN_RANK = { pistol: 0, sniper: 1, shotgun: 2, rifle: 3, rpg: 4 };

export const r2 = (v) => Math.round(v * 100) / 100;
export const ownKey = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);

// One broken message or one bug in a match must not take every other match down with it
let lastErrLog = 0;
export function logError(where, err) {
  const now = Date.now();
  if (now - lastErrLog < 1000) return; // an attacker should not be able to fill the log either
  lastErrLog = now;
  console.error(`${where}:`, err);
}
