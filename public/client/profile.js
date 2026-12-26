// The player's experience and levels on this device: the record the server signed, kept in the
// browser's storage, what it opens, and the «Прогресс» section of the menu.
import { XP, STATS, REWARDS, freshProfile, levelOf, isOpen, earned, newlyOpen, peekProfile, rewardName, rewardPicture } from '../progress.js';

const KEY = 'arena-progress', KEY_IN = 'arena-progress-in', KEY_FREE = 'arena-all-skins';
const $ = (id) => document.getElementById(id);
const get = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const put = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* storage is off */ } };

// A record carried over from another device arrives in the link (?pg=...). It is kept apart from
// this device's own one; the server takes the richer of the two and signs the result.
{
  const u = new URL(location.href), carried = u.searchParams.get('pg');
  if (carried) {
    if (peekProfile(carried)) put(KEY_IN, carried);
    u.searchParams.delete('pg');
    history.replaceState(null, '', u);
  }
}
const profile = {
  token: get(KEY),
  carried: get(KEY_IN),
  free: get(KEY_FREE) !== '0', // the test switch: everything is open. On until the player turns it off, while the game is being tested
  me: freshProfile(),
};
function readMe() {
  const a = peekProfile(profile.token), b = peekProfile(profile.carried);
  profile.me = (b && (!a || b.xp > a.xp) ? b : a) || freshProfile();
}
readMe();
const canWear = (kind, w, id) => profile.free || isOpen(profile.me, kind, w, id);
// what goes to the server with 'join' and 'skin'
const proof = () => ({ pg: profile.token || undefined, pg2: profile.carried || undefined, free: profile.free ? 1 : 0 });

const listeners = []; // called when what is open may have changed
const onProgress = (fn) => listeners.push(fn);

// ---------- the server says what was earned ----------
const WHY = { kill: 'убийство', head: 'в голову', knife: 'ножом', round: 'раунд сыгран', win: 'победа в раунде', plant: 'бомба заложена', defuse: 'бомба обезврежена' };
let popTimer = 0, popSum = 0, bannerTimer = 0;
function takeXp(m) {
  const before = profile.me;
  if (typeof m.tok === 'string' && peekProfile(m.tok)) {
    profile.token = m.tok; put(KEY, m.tok);
    if (profile.carried) { profile.carried = ''; put(KEY_IN, ''); } // the server has merged it in
    readMe();
  }
  if (m.why === 'sum') { roundLine(m.sum); draw(); return; }
  if (m.n > 0) {
    // several kills in a row add up in one line
    popSum += m.n;
    const pop = $('xp-pop');
    pop.textContent = `+${popSum} опыта · ${WHY[m.why] || ''}`;
    pop.classList.add('on');
    clearTimeout(popTimer);
    popTimer = setTimeout(() => { pop.classList.remove('on'); popSum = 0; }, 1800);
    const up = levelOf(profile.me.xp).level > levelOf(before.xp).level, opened = newlyOpen(before, profile.me);
    if (up || opened.length) {
      const el = $('xp-up');
      el.innerHTML = `<b>${up ? `Уровень ${levelOf(profile.me.xp).level}` : 'Задание выполнено'}</b>`
        + opened.map((r) => `<span><i style="background-image:url(${rewardPicture(r)})"></i>Открыто: ${rewardName(r)}</span>`).join('');
      el.classList.add('on');
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => el.classList.remove('on'), 4500);
    }
  }
  draw();
  for (const fn of listeners) fn();
}
// under the results table: what the round gave
function roundLine(sum) {
  const lv = levelOf(profile.me.xp);
  $('end-xp').innerHTML = `Опыт за раунд: <b>+${sum}</b> · уровень <b>${lv.level}</b> <span class="xp-bar"><i style="width:${Math.round(lv.into / lv.need * 100)}%"></i></span> ${lv.into} / ${lv.need}`;
}

// ---------- the menu section ----------
const STAT_LABEL = { kills: 'Убийства', heads: 'В голову', knife: 'Ножом', sniper: 'Из снайперки', wins: 'Победы', rounds: 'Раунды' };
function draw() {
  const p = profile.me, lv = levelOf(p.xp);
  $('pg-badge').textContent = lv.level;
  $('pg-level').textContent = lv.level;
  $('pg-bar').style.width = `${Math.round(lv.into / lv.need * 100)}%`;
  $('pg-xp').textContent = `${lv.into} / ${lv.need} опыта до уровня ${lv.level + 1}`;
  $('pg-stats').innerHTML = STATS.map((k) => `<span>${STAT_LABEL[k]} <b>${p.s[k]}</b></span>`).join('');
  const card = (r) => {
    const got = earned(p, r);
    const note = r.level ? `Уровень ${r.level}` : `${Math.min(p.s[r.stat], r.n)} / ${r.n}`;
    return `<div class="pg-card ${r.kind}${got ? ' got' : ''}" data-k="${r.kind}:${r.w || ''}:${r.id}"><i style="background-image:url(${rewardPicture(r)})"></i>`
      + `<b>${rewardName(r)}</b><small>${r.task ? `${r.task}<br>` : ''}${got ? 'Открыто' : note}</small></div>`;
  };
  $('pg-levels').innerHTML = REWARDS.filter((r) => r.level).map(card).join('');
  $('pg-tasks').innerHTML = REWARDS.filter((r) => !r.level).map(card).join('');
  $('pg-free').checked = profile.free;
}
$('pg-rules').textContent = `Убийство игрока: ${XP.kill} опыта, бота: ${XP.bot.easy}–${XP.bot.hard} по сложности. В голову: +${XP.head}, ножом: +${XP.knife}. `
  + `Раунд, сыгранный до конца: +${XP.round}, победа: ещё +${XP.win}. Заложенная бомба: +${XP.plant}, обезвреженная: +${XP.defuse}.`;
$('pg-free').onchange = () => {
  profile.free = $('pg-free').checked;
  put(KEY_FREE, profile.free ? '1' : '0');
  for (const fn of listeners) fn();
};
// To another phone or computer: a link that carries the record
$('pg-move').onclick = async () => {
  const note = $('pg-move-note');
  if (!profile.token) { note.textContent = 'Пока переносить нечего: сыграйте матч, и прогресс появится.'; return; }
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set('pg', profile.token);
  try {
    await navigator.clipboard.writeText(u.toString());
    note.textContent = 'Ссылка скопирована. Откройте её на другом устройстве и зайдите в матч: прогресс перенесётся.';
  } catch {
    note.innerHTML = 'Скопируйте ссылку и откройте её на другом устройстве:<br><input readonly id="pg-link">';
    $('pg-link').value = u.toString();
    $('pg-link').select();
  }
};
if (profile.carried) $('pg-move-note').textContent = 'Прогресс с другого устройства получен. Он закрепится, когда вы зайдёте в матч.';
// a locked picture in the pickers leads here, to the card that says how to open it
function showReward(kind, w, id) {
  document.querySelector('.m-nav [data-tab="progress"]').click();
  const el = document.querySelector(`.pg-card[data-k="${kind}:${w || ''}:${id}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}
draw();

export { profile, canWear, proof, onProgress, takeXp, showReward };
