// Training on the firing range (mode 'practice'): what the player sees of their own shooting.
// For the weapon in hand the line at the top counts shots, how many of them landed, how many
// in the head, and the targets dropped; the last hit shows its damage and distance. A timed
// test («Зачёт») is started by the server when the player steps on a marked square
// (server/practice.js); the best result is remembered on this device.
import { WEAPONS, PRACTICE } from '../map.js';
import { shared } from './state.js';
import { me } from './player.js';

const stats = {}; // weapon -> { shots, hits, heads, kills }
const of = (w) => (stats[w] ||= { shots: 0, hits: 0, heads: 0, kills: 0 });
let last = null;  // the last hit: { d, zone, dist, at }
const drill = { on: false, until: 0, n: 0, shownUntil: 0, result: '' };
const ZONE = { head: 'голова', chest: 'грудь', stomach: 'живот', arm: 'рука', arms: 'рука', leg: 'нога', legs: 'ноги' };
const best = () => Number(localStorage.getItem('arena-drill-best')) || 0;

const on = () => shared.mode === 'practice';
function practiceShot(w) { if (on()) of(w).shots++; }
// m: the server's 'hit' (my own, on somebody else)
function practiceHit(m) {
  if (!on()) return;
  const s = of(m.w);
  s.hits++;
  // a grenade or a rocket was counted when thrown or fired; a hit by one can catch several targets
  if (s.hits > s.shots) s.shots = s.hits;
  if (m.head && m.w !== 'knife') s.heads++;
  const dist = m.at && m.from ? Math.hypot(m.at[0] - m.from[0], m.at[1] - m.from[1], m.at[2] - m.from[2]) : 0;
  last = { d: m.d, zone: m.head && m.w === 'knife' ? 'в спину' : ZONE[m.z] || '', dist, at: performance.now() };
}
function practiceKill(m) { if (on()) of(m.w).kills++; }
// Returns a line for the kill feed when the test is over
function onDrill(m) {
  const now = performance.now();
  if (m.end) {
    const record = m.n > best();
    if (record) localStorage.setItem('arena-drill-best', m.n);
    drill.on = false;
    drill.result = `Зачёт: <b>${m.n}</b> мишеней${m.heads ? `, в голову ${m.heads}` : ''} · ${record ? 'новый рекорд!' : `рекорд ${best()}`}`;
    drill.shownUntil = now + 9000;
    return { text: drill.result, record };
  }
  const fresh = !drill.on || m.n === 0;
  drill.on = true; drill.until = now + m.ms; drill.n = m.n;
  return fresh && m.n === 0 ? { start: true } : null;
}
function practiceReset() { for (const k in stats) delete stats[k]; last = null; drill.on = false; drill.shownUntil = 0; }

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
// The line at the top of the screen
function practiceBar(fmtTime) {
  const now = performance.now();
  if (drill.on) {
    const left = Math.max(0, Math.ceil((drill.until - now) / 1000));
    return `<span class="pr">ЗАЧЁТ</span><span class="time${left <= 10 ? ' low' : ''}">${fmtTime(left)}</span><span class="pr">Мишеней <b>${drill.n}</b></span>`;
  }
  if (now < drill.shownUntil) return `<span class="pr">${drill.result}</span>`;
  const s = of(me.w), def = WEAPONS[me.w];
  const hit = last && now - last.at < 4000 ? `<span class="pr hitline">−${last.d}${last.zone ? ` · ${last.zone}` : ''}${last.dist > 3 ? ` · ${Math.round(last.dist)} м` : ''}</span>` : '';
  const line = def.type === 'melee' ? `ударов в цель <b>${s.hits}</b> · мишеней <b>${s.kills}</b>`
    : `точность <b>${pct(Math.min(s.hits, s.shots), s.shots)}</b> · в голову <b>${pct(s.heads, s.hits)}</b> · мишеней <b>${s.kills}</b>`;
  return `<span class="pr">${def.name}: ${line}</span>${hit}`;
}
const drillSeconds = PRACTICE.drillMs / 1000;

export { practiceShot, practiceHit, practiceKill, onDrill, practiceReset, practiceBar, drillSeconds, best as drillBest };
