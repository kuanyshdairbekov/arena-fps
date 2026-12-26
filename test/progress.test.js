// Experience, levels and what they open: the rules, the signed record, and what a match pays.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { XP, REWARDS, FREE_CHARS, ALL_FINISHES, freshProfile, levelOf, isOpen, rewardFor, peekProfile } from '../public/progress.js';
import { SKIN, skinsOf } from '../public/skins.js';
import { weaponSkin } from '../public/weapon-skins.js';
import { signProgress, readProgress, bestProgress, installProgress } from '../server/progress.js';

test('levels: level 1 at the start, each next one costs more', () => {
  assert.deepEqual(levelOf(0), { level: 1, into: 0, need: 400 });
  assert.equal(levelOf(399).level, 1);
  assert.equal(levelOf(400).level, 2);
  assert.deepEqual(levelOf(400 + 550 + 10), { level: 3, into: 10, need: 700 });
});

test('rewards: each names a real character or finish, once, with a picture; every side has a free character', () => {
  const seen = new Set();
  for (const r of REWARDS) {
    const key = `${r.kind}:${r.w}:${r.id}`;
    assert.ok(!seen.has(key), `${key} is listed twice`);
    seen.add(key);
    assert.ok(r.kind === 'char' ? SKIN[r.id] : weaponSkin(r.w, r.id), `${key} does not exist`);
    assert.ok(fs.existsSync(`public/ui/${r.kind === 'char' ? `char-${r.id}` : `wskin-${r.w}-${r.id}`}.jpg`), `${key} has no picture`);
    assert.ok(r.level > 1 || (r.n > 0 && r.task && r.stat in freshProfile().s), `${key} has neither a level nor a task`);
  }
  for (const f of ALL_FINISHES) assert.ok(rewardFor('wskin', f.w, f.id), `finish ${f.w}/${f.id} is not a reward`);
  // the server falls back on the first character of a side, so that one has to be free
  for (const side of [0, 1]) assert.ok(FREE_CHARS.includes(skinsOf(side)[0].id));
  const levels = REWARDS.filter((r) => r.level).map((r) => r.level);
  assert.equal(new Set(levels).size, levels.length, 'two rewards on one level');
});

test('what is open: the standard look always, a reward only once it is earned', () => {
  const p = freshProfile();
  assert.ok(isOpen(p, 'wskin', 'rifle', ''));
  assert.ok(isOpen(p, 'char', null, 'gang'));
  assert.ok(!isOpen(p, 'wskin', 'knife', 'pyshaq'));
  p.xp = 400;
  assert.ok(isOpen(p, 'wskin', 'knife', 'pyshaq'));
  assert.ok(!isOpen(p, 'wskin', 'sniper', 'altyn'));
  p.s.sniper = 50;
  assert.ok(isOpen(p, 'wskin', 'sniper', 'altyn'));
});

test('the record: the server reads back what it signed and nothing else', () => {
  const p = freshProfile();
  p.xp = 1234; p.s.kills = 20; p.s.wins = 2;
  const tok = signProgress(p);
  assert.ok(tok.length < 120);
  assert.deepEqual(readProgress(tok), p);
  assert.deepEqual(peekProfile(tok), p);
  // a device writes itself more experience and keeps the old signature
  const rich = signProgress({ ...p, xp: 999999 }).split('.')[0] + '.' + tok.split('.')[1];
  assert.equal(readProgress(rich), null);
  for (const bad of [undefined, null, 5, '', 'a.b', 'a.b.c', tok + 'x', {}, 'x'.repeat(5000)]) assert.equal(readProgress(bad), null);
  // of two records the richer one counts; rubbish counts as nothing
  assert.equal(bestProgress(tok, signProgress(freshProfile())).xp, 1234);
  assert.equal(bestProgress(rich, 'zzz').xp, 0);
});

// a match as far as progress needs it
function match(teams = false) {
  const sent = [];
  const G = {
    teams, players: new Map(), away: new Map(), sent,
    send: (ws, m) => sent.push(m), broadcast: () => {},
    humans: () => [...G.players.values()].filter((p) => !p.isBot),
    readChars: (ch) => [0, 1].map((s) => (Array.isArray(ch) && SKIN[ch[s]]?.side === s ? ch[s] : skinsOf(s)[0].id)),
  };
  installProgress(G);
  const join = (id, msg = {}) => { const p = { id, name: `p${id}`, ws: {}, kills: 0, team: id % 2, since: 1 }; G.players.set(id, p); G.enroll(p, msg); G.wear(p, msg); return p; };
  return { G, join, sent };
}
const bot = (diff) => ({ isBot: true, bot: { diff } });

test('a match pays for kills and counts them', () => {
  const { G, join, sent } = match();
  const p = join(1);
  G.onKill(p, bot('easy'), 'rifle', false);
  assert.equal(p.prof.xp, XP.bot.easy);
  G.onKill(p, bot('hard'), 'sniper', true);
  G.onKill(p, { isBot: false }, 'knife', true); // a stab in the back is not a headshot
  assert.equal(p.prof.xp, XP.bot.easy + XP.bot.hard + XP.head + XP.kill + XP.knife);
  assert.deepEqual(p.prof.s, { kills: 3, heads: 1, knife: 1, sniper: 1, wins: 0, rounds: 0 });
  // the device got a record it can show next time
  assert.deepEqual(readProgress(sent.at(-1).tok), p.prof);
  const again = join(2, { pg: sent.at(-1).tok });
  assert.deepEqual(again.prof, p.prof);
  // bots earn nothing
  G.onKill({ isBot: true }, p, 'rifle', false);
});

test('a round pays those who played it, and the winner more', () => {
  const { G, join } = match();
  const a = join(1), b = join(2), late = join(3);
  const now = 10 * 60 * 1000;
  a.kills = 5; b.kills = 2; late.kills = 9; late.since = now - 1000;
  G.onRoundEnd(now, 1, [{}, {}, {}]);
  assert.equal(a.prof.xp, XP.round + XP.win);
  assert.deepEqual([a.prof.s.rounds, a.prof.s.wins], [1, 1]);
  assert.equal(b.prof.xp, XP.round);
  assert.equal(late.prof.xp, 0, 'came for the last second');
  // alone on the map there is nobody to win against
  const solo = match();
  const s = solo.join(1);
  s.kills = 0;
  solo.G.onRoundEnd(now, 1, [{}]);
  assert.equal(s.prof.xp, 0);
});

test('a player wears only what they have opened, unless the test switch is on', () => {
  const { G, join } = match();
  const p = join(1, { ch: ['mask', 'kz'], wsk: { rifle: 'barys', knife: 'pyshaq' } });
  assert.deepEqual(p.chs, ['gang', 'police']);
  assert.deepEqual(p.wsk, { rifle: '', sniper: '', knife: '' });
  p.prof.xp = 400 + 550; // level 3: the knife of level 2 and the character of level 3
  G.wear(p, { ch: ['mask', 'kz'], wsk: { rifle: 'barys', knife: 'pyshaq' } });
  assert.deepEqual(p.chs, ['mask', 'police']);
  assert.deepEqual(p.wsk, { rifle: '', sniper: '', knife: 'pyshaq' });
  G.wear(p, { ch: ['mask', 'kz'], wsk: { rifle: 'barys', knife: 'pyshaq' }, free: 1 });
  assert.deepEqual(p.chs, ['mask', 'kz']);
  assert.equal(p.wsk.rifle, 'barys');
});
