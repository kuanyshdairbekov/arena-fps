// Experience and levels: the server counts what a player earns and signs the record their device keeps.
//
// The server has no database (it runs on a plan without a disk and forgets everything when it
// sleeps), so a player's progress lives on their own device, in the browser's storage. To keep it
// honest the record is signed here: the device can store it and show it back, but cannot change it.
// The key of the signature comes from the PROGRESS_SECRET setting; without it a key written in this
// file is used, which anyone who reads the code could use too.
import crypto from 'node:crypto';
import { XP, STATS, freshProfile, levelOf, isOpen, packProfile, peekProfile, newlyOpen, rewardName } from '../public/progress.js';
import { skinFor, skinsOf } from '../public/skins.js';
import { readWeaponSkins } from '../public/weapon-skins.js';

const BUILT_IN = 'qarsy-progress-key-1';
// records signed with the built-in key stay good after a real secret is set
const KEYS = [process.env.PROGRESS_SECRET, BUILT_IN].filter(Boolean);
const mac = (body, key) => crypto.createHmac('sha256', key).update(body).digest('base64url').slice(0, 22);

export const signProgress = (prof) => { const body = packProfile(prof); return `${body}.${mac(body, KEYS[0])}`; };
// A record a device showed -> the player's numbers, or null when the server did not sign it
export function readProgress(token) {
  if (typeof token !== 'string' || token.length > 300) return null;
  const [body, sig, more] = token.split('.');
  if (!body || !sig || more !== undefined) return null;
  const given = Buffer.from(sig);
  const ok = KEYS.some((k) => { const want = Buffer.from(mac(body, k)); return want.length === given.length && crypto.timingSafeEqual(want, given); });
  return ok ? peekProfile(token) : null;
}
// Any small thing a device keeps for the server and shows later (server/bomb.js: the state of a match)
export const signNote = (o) => { const body = Buffer.from(JSON.stringify(o)).toString('base64url'); return `${body}.${mac(body, KEYS[0])}`; };
export function readNote(token) {
  if (typeof token !== 'string' || token.length > 1500) return null;
  const [body, sig, more] = token.split('.');
  if (!body || !sig || more !== undefined) return null;
  const given = Buffer.from(sig);
  if (!KEYS.some((k) => { const want = Buffer.from(mac(body, k)); return want.length === given.length && crypto.timingSafeEqual(want, given); })) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
}
// A device may show two records (its own and one carried over from another device): the richer one counts
export function bestProgress(...tokens) {
  let best = freshProfile();
  for (const t of tokens) { const p = readProgress(t); if (p && p.xp >= best.xp) best = p; }
  return best;
}

export function installProgress(G) {
const { send, broadcast, teams } = G;

// What the player's device asked to wear, cut down to what the player has opened.
// free: the test switch in the menu that opens everything.
function wear(p, msg) {
  if (msg.free !== undefined) p.free = msg.free === 1;
  const open = (kind, w, id) => p.free || isOpen(p.prof, kind, w, id);
  p.chs = G.readChars(msg.ch).map((id, side) => (open('char', null, id) ? id : skinsOf(side)[0].id));
  if (msg.wsk !== undefined || !p.wsk) {
    p.wsk = readWeaponSkins(msg.wsk);
    for (const w in p.wsk) if (p.wsk[w] && !open('wskin', w, p.wsk[w])) p.wsk[w] = '';
  }
}
// A new player: their record, and a signed copy back (a carried-over or unsigned one is settled here)
function enroll(p, msg) {
  p.prof = bestProgress(msg.pg, msg.pg2);
  p.roundXp = 0;
  send(p.ws, { t: 'xp', n: 0, tok: signProgress(p.prof) });
}

// n: experience; stats: what else to count; why: shown to the player
function award(p, n, stats, why) {
  if (p.isBot || !p.prof) return;
  const before = { xp: p.prof.xp, s: { ...p.prof.s } };
  p.prof.xp += n;
  for (const k of stats) p.prof.s[k]++;
  p.roundXp += n;
  send(p.ws, { t: 'xp', n, why, tok: signProgress(p.prof) });
  const lv = levelOf(p.prof.xp).level;
  const opened = newlyOpen(before, p.prof).map((r) => `«${rewardName(r)}»`);
  if (lv > levelOf(before.xp).level || opened.length) {
    broadcast({ t: 'chat', text: `${p.name}: ${lv > levelOf(before.xp).level ? `уровень ${lv}` : 'задание выполнено'}${opened.length ? `, открыто ${opened.join(', ')}` : ''}` }, p.id);
  }
}

function onKill(killer, victim, w, head) {
  if (killer.isBot || G.practice) return; // shooting targets on the range earns nothing
  const knife = w === 'knife', hs = head && !knife; // a knife's "head" means a stab in the back
  const base = victim.isBot ? XP.bot[victim.bot.diff] ?? XP.bot.normal : XP.kill;
  const stats = ['kills'];
  if (hs) stats.push('heads');
  if (knife) stats.push('knife');
  if (w === 'sniper') stats.push('sniper');
  award(killer, base + (hs ? XP.head : 0) + (knife ? XP.knife : 0), stats, knife ? 'knife' : hs ? 'head' : 'kill');
}

// The round is over: those who really played it (three minutes and a kill) get the round bonus,
// and the winner (or the winning team) the win bonus on top.
const PLAYED_MS = 3 * 60 * 1000;
function onRoundEnd(now, winner, rows) {
  for (const p of G.humans()) {
    if (!p.prof) continue;
    const played = now - (p.since || now) >= PLAYED_MS && p.kills > 0;
    const won = played && rows.length > 1 && (teams ? winner === p.team : winner === p.id);
    const n = played ? XP.round + (won ? XP.win : 0) : 0;
    if (n) award(p, n, won ? ['rounds', 'wins'] : ['rounds'], won ? 'win' : 'round');
    send(p.ws, { t: 'xp', n: 0, why: 'sum', sum: p.roundXp, tok: signProgress(p.prof) });
  }
}
// «Бомба»: the bomb set or taken apart
function bombXp(p, why) { award(p, why === 'plant' ? XP.plant : XP.defuse, [], why); }
function onRoundStart(now) {
  for (const p of G.players.values()) { p.since = now; p.roundXp = 0; }
  for (const g of G.away.values()) { g.p.since = now; g.p.roundXp = 0; }
}

Object.assign(G, { wear, enroll, onKill, onRoundEnd, onRoundStart, bombXp });
}
