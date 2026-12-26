// Гонка вооружений ('gun' matches): everybody starts with the first weapon of the ladder and gets
// the next one for kills; the last step is the knife, and the first knife kill there wins the round.
import { WEAPONS, GUN_RACE, raceNeed } from '../public/map.js';

export function installRace(G) {
const { mode, send, broadcast } = G;
const race = mode === 'gun';
const LADDER = GUN_RACE.ladder, LAST = LADDER.length - 1;
Object.assign(G, { race, raceArm, raceReset, raceKill, raceRank });

function raceReset(p) { p.lv = 0; p.lk = 0; }
// Gives the player the weapon of their step (and the knife, which everybody always has)
function raceArm(p) {
  const w = LADDER[p.lv];
  p.w = w;
  p.has = { [w]: true, knife: true };
  p.nades = p.sm = p.fl = 0;
  if (p.isBot && p.bot.st) Object.assign(p.bot, { ammo: WEAPONS[w].mag || 0, reloadUntil: 0, nextShot: Date.now() + 500 });
  send(p.ws, { t: 'race', lv: p.lv, n: p.lk });
}
// A step down: for being knifed, and for killing yourself
function demote(p) {
  p.lk = 0;
  if (p.lv > 0) { p.lv--; return true; }
  return false;
}
// Somebody died. Returns true when that kill won the round.
function raceKill(attacker, victim, w, now) {
  if (attacker === victim) { demote(victim); return false; }
  if (w === 'knife') {
    if (attacker.lv === LAST) {
      attacker.lk = 1;
      G.endRound(now, attacker.id);
      return true;
    }
    if (demote(victim)) broadcast({ t: 'chat', text: `${attacker.name} зарезал ${victim.name}: минус уровень` });
  }
  if (attacker.lv === LAST) return false; // only the knife counts on the last step (a rocket fired earlier may still land)
  if (++attacker.lk >= raceNeed(attacker.lv)) {
    attacker.lv++; attacker.lk = 0;
    if (attacker.alive) raceArm(attacker); // somebody whose rocket outlived them gets it when they come back
    if (attacker.lv === LAST) broadcast({ t: 'race', knife: attacker.id });
  } else send(attacker.ws, { t: 'race', lv: attacker.lv, n: attacker.lk });
  return false;
}
// Who is ahead: the higher step, then more kills on it, then kills and deaths as everywhere
function raceRank(a, b) { return b.lv - a.lv || b.lk - a.lk; }
}
