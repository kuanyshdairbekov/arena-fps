// Damage numbers: what you dealt flies off to the right of the crosshair, what you took to the left,
// and a tally per enemy shown with the kill and death messages.
import { settings } from './settings.js';

const MAX = 6; // numbers in the air per side
const hits = (n) => { const a = n % 10, b = n % 100; return `${n} ${a === 1 && b !== 11 ? 'попадание' : a > 1 && a < 5 && (b < 12 || b > 14) ? 'попадания' : 'попаданий'}`; };

export function createDamage(outEl, inEl) {
  const tally = new Map(); // enemy id -> damage both ways since this life began (or since the enemy's)
  const total = { out: 0, in: 0 };
  const sides = { out: outEl, in: inEl };
  let lane = 0;

  function add(way, id, name, dmg, head) {
    if (!(dmg > 0)) return;
    if (!tally.has(id)) tally.set(id, { name, out: 0, outN: 0, in: 0, inN: 0 });
    const e = tally.get(id);
    e.name = name; e[way] += dmg; e[way + 'N']++; total[way] += dmg;
    if (!settings.showDamage) return;
    const box = sides[way], n = document.createElement('div');
    n.innerHTML = way === 'out' ? `${dmg}` : `−${dmg}<small>${name}</small>`;
    if (head) n.className = 'head';
    n.style.setProperty('--dy', `${[-26, 10, -8, 28][lane++ % 4]}px`); // a burst fans out instead of piling up
    n.onanimationend = () => n.remove();
    box.append(n);
    while (box.children.length > MAX) box.firstChild.remove();
  }
  const count = (n) => (n ? `<span class="d-n"> (${hits(n)})</span><span class="d-x"> ×${n}</span>` : ''); // the short form is for phones
  const hide = () => { outEl.textContent = inEl.textContent = ''; };
  const both = (e) => `<span class="d-out">нанесено ${e.out}</span>${count(e.outN)} · <span class="d-in">получено ${e.in}</span>${count(e.inN)}`;

  return {
    add,
    // one line about the enemy just killed
    kill(id) { const e = tally.get(id); return settings.showDamage && e ? `<div class="d-line">${both(e)}</div>` : ''; },
    // everyone you traded damage with in this life, the killer first
    death(killer) {
      hide(); // the report says it all
      if (!settings.showDamage || !tally.size) return '';
      const rows = [...tally].sort((a, b) => (b[0] === killer) - (a[0] === killer) || b[1].in + b[1].out - a[1].in - a[1].out).slice(0, 4);
      return `<div class="d-report">${rows.map(([, e]) => `<div><b>${e.name}</b>: ${both(e)}</div>`).join('')}`
        + `<div class="d-total">Всего<span class="d-n"> за жизнь</span>: <span class="d-out">нанесено ${total.out}</span> · <span class="d-in">получено ${total.in}</span></div></div>`;
    },
    respawned(id) { tally.delete(id); }, // a fresh enemy with full health: count again
    reset() { tally.clear(); total.out = total.in = 0; hide(); },
  };
}
