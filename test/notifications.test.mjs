// SPDX-License-Identifier: GPL-3.0-only
// 0.5.0: which question comes next (many different words, texts between cards), its settings and
// their recommended values, resting and removing words, the automatic backup, and moving 0.4.0's
// settings over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Store, MemoryBackend } from '../src/core/store.js';
import { Library, FOUND, QUIZ_DEFAULTS, recommendedNewWords, questionsPerDay, isResting } from '../src/core/library.js';
import { buildQueue, applyJournal, applyTexts, applyAsked, scheduleFrom, textWords, textShare } from '../src/core/quiz.js';
import { pickNext, noteAsked, askAgain, questionTimes, preview, ruleItem, nextMix, wanted, RECENT_MAX } from '../src/core/order.js';
import { makeBackup, restoreBackup } from '../src/core/backup.js';
import { buildSession } from '../src/core/practice.js';
import { maybeBackup } from '../src/ui/backup.js';
import { everyText, parseEvery, DAY, HOUR, MIN } from '../src/core/util.js';
import * as es from '../src/lang/es/index.js';

const T0 = new Date(2026, 11, 28, 7).getTime();
async function lib(t0 = T0, store = null) {
  let now = t0;
  const l = new Library(store || (await Store.open(new MemoryBackend())), { now: () => now });
  l.tick = (ms) => (now += ms);
  return l;
}
/** n words added a second apart, none alike (new words wait for a look-alike), notifications on. */
async function withWords(n, quiz = {}) {
  const L = await lib();
  for (let i = 0; i < n; i++) {
    L.tick(1000);
    L.addWord({ text: `palabra${i}`, meaning: `m${i}`, pos: 'noun' });
  }
  L.setSettings({ quiz: { on: true, ...quiz } });
  return L;
}

test('the recorded cases the phone is tested on are what the rules here say', () => {
  const script = fileURLToPath(new URL('../scripts/order-cases.mjs', import.meta.url));
  const now = execFileSync(process.execPath, [script], { encoding: 'utf8', maxBuffer: 1e8 });
  assert.equal(readFileSync(new URL('./fixtures/order.tsv', import.meta.url), 'utf8'), now, 'run: node scripts/order-cases.mjs > test/fixtures/order.tsv');
});

test('the next question: other words first, a missed one sooner, texts in their turn', () => {
  const card = (word, from = 0) => ({ from, word, text: false });
  const msg = (word) => ({ from: 0, word, text: true });
  const items = [card('a'), card('b'), card('c'), msg('a'), msg('d')];
  // a was just asked: b, though a is first in line
  assert.equal(pickNext(items, 5, { recent: ['a'], gap: 12 }), 1);
  // all of them asked lately: the one asked longest ago, never the same word twice in a row
  assert.equal(items[pickNext(items, 5, { recent: ['a', 'b', 'c', 'd'], gap: 12 })].word, 'd');
  // a missed word may come back after missGap others instead of gap
  const many = [card('a'), ...'bcdefghijklmn'.split('').map((w) => card(w))];
  assert.equal(pickNext(many, 5, { recent: ['e', 'd', 'c', 'b', 'a'], soon: ['a'], gap: 12, missGap: 4 }), 0);
  assert.equal(many[pickNext(many, 5, { recent: ['d', 'c', 'b', 'a'], soon: ['a'], gap: 12, missGap: 4 }) + 0].word, 'e');
  assert.equal(many[pickNext(many, 5, { recent: ['e', 'd', 'c', 'b', 'a'], gap: 12, missGap: 4 })].word, 'f');
  // a text is wanted: the first one whose word may come
  assert.equal(pickNext(items, 5, { recent: ['a'], gap: 12, want: 'text' }), 4);
  // no text to be had: a card then
  assert.equal(pickNext([card('a'), card('b')], 5, { recent: ['a'], gap: 12, want: 'text' }), 1);
  // too soon for all of them: the one whose time comes first
  assert.equal(pickNext([card('a', 90), card('b', 70), card('c', Infinity)], 5), 1);
  assert.equal(pickNext([card('c', Infinity)], 5), -1);
  assert.equal(pickNext([], 5), -1);
  // the gap off: the first in line, even the same word again
  assert.equal(pickNext(items, 5, { recent: ['a'], gap: 0 }), 0);
  let recent = [];
  for (let i = 0; i < 60; i++) recent = noteAsked(recent, `w${i}`);
  assert.equal(recent.length, RECENT_MAX);
  assert.equal(recent[0], 'w59');
  assert.deepEqual(noteAsked(['a', 'b', 'c'], 'c'), ['c', 'a', 'b']);
});

test('one in three as texts: the turns add up, whatever happens', () => {
  for (const share of [0, 25, 33, 50, 75, 100]) {
    let mix = 0;
    let texts = 0;
    for (let i = 0; i < 300; i++) {
      const text = wanted(share, mix) === 'text';
      texts += text;
      mix = nextMix(share, mix, text);
    }
    assert.ok(Math.abs(texts / 300 - share / 100) < 0.01, `${share}: ${texts} of 300`);
  }
});

test('after an answer: right is right for today, missed comes back, the next morning too', () => {
  const eve = new Date(2026, 11, 28, 20).getTime();
  const four = new Date(2026, 11, 29, 4).getTime();
  assert.equal(askAgain(true, {}, eve), null); // a review, right: the app sets its next day
  assert.deepEqual(askAgain(false, {}, eve), { from: eve + 10 * MIN, need: 0, needBy: 0, morning: false, soon: true });
  assert.deepEqual(askAgain(true, { need: 1, morning: true }, eve), { from: four, need: 0, needBy: 0, morning: false, soon: false });
  assert.deepEqual(askAgain(true, { need: 2, morning: true }, eve), { from: eve + 10 * MIN, need: 1, needBy: four, morning: true, soon: true });
});

test('question times keep to the hours and days, and end when no day is on', () => {
  const s = { everyMin: 120, startMin: 8 * 60, endMin: 21 * 60, days: [true, true, true, true, true, true, true], pausedUntil: 0 };
  const first = (sched, now) => new Date(questionTimes(sched, now).next().value);
  const evening = first(s, new Date(2026, 11, 17, 20, 30).getTime());
  assert.deepEqual([evening.getDate(), evening.getHours()], [18, 8]);
  assert.equal(first(s, new Date(2026, 11, 17, 9).getTime()).getHours(), 11);
  // Saturdays only (December 19)
  const sat = first({ ...s, days: [false, false, false, false, false, false, true] }, new Date(2026, 11, 17, 9).getTime());
  assert.deepEqual([sat.getDate(), sat.getDay()], [19, 6]);
  assert.equal(questionTimes({ ...s, days: s.days.map(() => false) }, T0).next().done, true);
  // past midnight: 8 in the evening to 1
  const night = first({ ...s, startMin: 20 * 60, endMin: 60 }, new Date(2026, 11, 17, 22, 30).getTime());
  assert.deepEqual([night.getDate(), night.getHours(), night.getMinutes()], [18, 0, 30]);
  assert.equal(first({ ...s, pausedUntil: new Date(2026, 11, 20, 8).getTime() }, T0 - 11 * DAY).getDate(), 20);
});

test('two days at the recommended settings: a different word nearly every time', async () => {
  const L = await withWords(60);
  // some words on their way already, some of them due
  L.words().slice(0, 30).forEach((w, i) => {
    L.answer(`${w.id}:meaning`, true, 'app', T0 - (i % 12) * DAY);
  });
  const q = buildQueue(L, es, { rnd: () => 0.4 });
  const p = preview(q, scheduleFrom(L.settings()), { now: L.now() });
  assert.equal(p.days, 2);
  assert.ok(p.asked >= 12 && p.asked <= 14, `${p.asked} questions`);
  assert.ok(p.words >= p.asked - 1, `${p.words} different of ${p.asked}`);
  assert.ok(p.texts >= 3 && p.texts <= 5, `${p.texts} texts`);
  // no two for one word within the gap
  const seen = [];
  let items = q.map(ruleItem);
  let mix = 0;
  for (let i = 0; i < 30; i++) {
    const at = pickNext(items, L.now(), { recent: seen, gap: 12, missGap: 4, want: wanted(33, mix) });
    const x = items[at];
    assert.equal(seen.slice(0, 12).includes(x.word), false, `${x.word} again after ${seen.indexOf(x.word)}`);
    mix = nextMix(33, mix, x.text);
    seen.unshift(x.word);
    items = [...items.slice(0, at), ...items.slice(at + 1), x];
  }
  // with three words there are three
  const few = await withWords(3, { newWords: 5 });
  const f = preview(buildQueue(few, es, { rnd: () => 0.4 }), scheduleFrom(few.settings()), { now: few.now() });
  assert.equal(f.words, 3);
  // and none with no words
  assert.equal(preview([], scheduleFrom(L.settings()), { now: L.now() }).asked, 0);
});

test('recommended settings: new words by how often questions come, one tap back', async () => {
  const at = (everyMin, more = {}) => recommendedNewWords({ ...QUIZ_DEFAULTS, startMin: 480, endMin: 1260, days: Array(7).fill(true), ...more, everyMin });
  assert.deepEqual([240, 120, 60, 30, 15].map((m) => at(m)), [1, 1, 2, 3, 4]);
  assert.equal(at(60, { days: [true, false, false, false, false, false, true] }), 1); // weekends only
  assert.equal(questionsPerDay({ everyMin: 60, startMin: 20 * 60, endMin: 60, days: Array(7).fill(true) }), 5); // past midnight
  const L = await withWords(3);
  assert.equal(L.isQuizDefaults(), true);
  assert.equal(L.quizNewWords(), 1);
  L.setSettings({ quiz: { everyMin: 60 } });
  assert.equal(L.quizNewWords(), 2); // follows
  assert.equal(L.isQuizDefaults(), false);
  L.setSettings({ quiz: { newWords: 7, gap: 3, startMin: 600, list: 'due' } });
  assert.equal(L.quizNewWords(), 7);
  L.useQuizDefaults();
  assert.equal(L.isQuizDefaults(), true);
  assert.deepEqual([L.settings().quiz.startMin, L.settings().quiz.list], [600, 'due']); // yours stay
});

test('new words a day: counted in notifications only, the next days’ wait for their day', async () => {
  const L = await withWords(20, { newWords: 2, types: { meaning: true, say: false }, styles: { flip: true, type: false, question: false, comment: false } });
  // ten started in the app don't take the notifications' two away
  for (const w of L.words().slice(-10)) L.answer(`${w.id}:meaning`, true);
  const fresh = (from) => buildQueue(L, es, { rnd: () => 0.4 }).filter((x) => /new word/.test(x.qSub) && (x.from || 0) >= from[0] && (x.from || 0) < from[1]);
  const four = new Date(2026, 11, 29, 4).getTime();
  assert.equal(fresh([0, 1]).length, 2);
  assert.equal(fresh([four, four + DAY]).length, 2);
  assert.equal(fresh([four + DAY, four + 2 * DAY]).length, 2);
  // one started from a notification: one left for today
  const [one] = fresh([0, 1]);
  applyJournal(L, [{ seq: 1, key: one.key, card: one.card, kind: 'meaning', ok: true, at: L.now() }]);
  assert.equal(fresh([0, 1]).length, 1);
  L.setSettings({ quiz: { newWords: 0 } });
  assert.equal(fresh([0, Infinity]).length, 0);
});

test('a new word asked and left alone lets others go first', async () => {
  const L = await withWords(6, { newWords: 1, types: { meaning: true, say: false }, styles: { flip: true, type: false, question: false, comment: false } });
  const first = () => buildQueue(L, es, { rnd: () => 0.4 })[0].word;
  const one = first();
  assert.equal(applyAsked(L, [{ seq: 4, at: L.now(), card: one }]).last, 4);
  const two = first();
  assert.notEqual(two, one);
  // three days later it's its turn again
  L.tick(3 * DAY + HOUR);
  assert.equal(first(), one);
});

test('first-day answers: one in notifications, as many as you set in the app', async () => {
  const L = await withWords(1, { newWords: 1, styles: { flip: true, type: false, question: false, comment: false } });
  const [w] = L.words();
  const item = buildQueue(L, es).find((x) => x.card === `${w.id}:meaning`);
  assert.deepEqual([item.need, item.needBy, item.morning], [1, 0, true]);
  L.answer(`${w.id}:meaning`, true, 'notification');
  assert.ok(L.card(w.id, 'meaning').due > L.now() + 5 * HOUR); // tomorrow morning
  const M = await withWords(1);
  const [v] = M.words();
  M.answer(`${v.id}:meaning`, true); // in the app: twice more today
  assert.equal(M.card(v.id, 'meaning').due, M.now() + 10 * MIN);
});

test('texts use words you’ve started and ones you haven’t, or only started ones', async () => {
  const L = await withWords(8);
  const w = L.words().reverse(); // oldest first
  for (const x of w.slice(0, 4)) L.answer(`${x.id}:meaning`, true, 'app', T0 - DAY);
  const started = (x) => L.cards(x.id).some((c) => c.state !== 'new');
  assert.deepEqual(textWords(L, L.words(), { rnd: () => 0.5 }).map(started), [true, false, true, false, true, false, true, false]);
  // the one asked just now goes last of its kind
  L.noteAsked([{ word: w[0].id, at: L.now() }]);
  assert.equal(textWords(L, L.words(), { rnd: () => 0.5 }).filter(started).at(-1).id, w[0].id);
  L.setSettings({ quiz: { textWords: 'started' } });
  assert.equal(textWords(L, L.words()).every(started), true);
  // nothing started yet: all of them
  assert.equal(textWords(await withWords(3, { textWords: 'started' }), (await withWords(3)).words()).length, 3);
});

test('how many texts: the setting, as far as the ways switched on allow', () => {
  const q = { types: { meaning: true, say: true }, styles: { flip: true, type: true, question: true, comment: false }, textShare: 33 };
  assert.equal(textShare(q), 33);
  assert.equal(textShare({ ...q, styles: { flip: true } }), 0);
  assert.equal(textShare({ ...q, styles: { question: true } }), 100);
  // only typing on, and no "how do you say": nothing but texts left
  assert.equal(textShare({ ...q, types: { meaning: true, say: false }, styles: { type: true, comment: true } }), 100);
  assert.equal(textShare({ ...q, textShare: 0 }), 0);
});

test('resting: out of practice and notifications for as long as you said, progress kept', async () => {
  const L = await withWords(3);
  const [a, b] = L.words();
  L.answer(`${a.id}:meaning`, true, 'app', T0 - 9 * DAY);
  assert.equal(L.listWords('due').length, 1);
  L.restWord(a.id, 7);
  assert.equal(isResting(L.word(a.id), L.now()), true);
  assert.deepEqual([L.listWords('due').length, L.dueCards().length, L.listWords('resting').length], [0, 0, 1]);
  assert.equal(L.listWords('all').length, 3); // still one of your words
  assert.equal(buildQueue(L, es).some((x) => x.word === a.id), false);
  assert.equal(JSON.stringify(buildSession(L, { count: 50 })).includes(a.id), false);
  L.tick(7 * DAY + 1);
  assert.equal(L.listWords('due').length, 1); // back by itself
  assert.equal(L.card(a.id, 'meaning').right, 1);
  L.restWord(b.id, 0);
  L.tick(400 * DAY);
  assert.equal(isResting(L.word(b.id), L.now()), true); // until you bring it back
  L.wakeWord(b.id);
  assert.equal(L.practiceWords().length, 3);
});

test('removing: gone at once, kept 30 days with its progress and lists, then deleted', async () => {
  const L = await withWords(2);
  const list = L.createList('Viaje');
  const other = L.createList('Otra');
  const [a] = L.words();
  L.addToList(a.id, list.id);
  L.addToList(a.id, other.id);
  L.answer(`${a.id}:meaning`, true);
  const before = L.card(a.id, 'meaning');
  L.removeWord(a.id);
  assert.equal(L.word(a.id), undefined);
  assert.equal(L.store.all('cards').some((c) => c.wordId === a.id), false);
  assert.equal(buildQueue(L, es).some((x) => x.word === a.id), false);
  assert.deepEqual(L.trash().map((t) => [t.word.text, t.daysLeft]), [[a.text, 30]]);
  L.deleteList(other.id);
  const back = L.restoreWord(a.id);
  assert.deepEqual(back.lists, [FOUND, list.id]);
  assert.deepEqual(L.card(a.id, 'meaning'), before);
  assert.equal(L.trash().length, 0);
  L.removeWord(a.id);
  L.tick(29 * DAY);
  assert.equal(L.trash()[0].daysLeft, 1);
  assert.equal(L.emptyTrash(), 0);
  L.tick(DAY);
  assert.equal(L.emptyTrash(), 1);
  assert.equal(L.restoreWord(a.id), null);
  // answering a card that's gone (the notification was still there) does nothing
  assert.equal(L.answer(`${a.id}:meaning`, true), null);
});

test('Rest, Remove and Undo tapped in a notification, in the order they were tapped', async () => {
  const L = await withWords(3);
  const [a, b, c] = L.words();
  const e = (seq, style, w, text = '') => ({ seq, style, word: w.id, text, at: L.now() - HOUR });
  const r = applyTexts(L, es, [e(1, 'rest', a, '7'), e(2, 'rest', b, '0'), e(3, 'unrest', b), e(4, 'remove', b), e(5, 'unremove', b), e(6, 'remove', c), e(7, 'rest', a, '30')]);
  assert.deepEqual(r, { last: 7, applied: 7 });
  assert.equal(L.word(a.id).rest.until, L.now() - HOUR + 30 * DAY); // from when it was tapped
  assert.equal(isResting(L.word(b.id), L.now()), false);
  assert.equal(L.word(c.id), undefined);
  assert.deepEqual(L.trash().map((t) => t.id), [c.id]);
  // the same entries again: nothing twice
  assert.equal(applyTexts(L, es, [e(6, 'remove', b)]).applied, 0);
  assert.ok(L.word(b.id));
});

test('0.4.0 to 0.5.0: “Include new words” becomes a number, lists lose a stray “12.”, all else stays', async () => {
  const old = async (quiz) => {
    const store = await Store.open(new MemoryBackend());
    store.kv('schema', 3);
    store.kv('settings', { newPerDay: 8, quiz: { on: true, everyMin: 60, list: 'due', startMin: 540, ...quiz } });
    store.put('lists', { id: 'l1', name: 'All words 12.', source: 'csv', createdAt: 1 });
    store.put('lists', { id: 'l2', name: 'Tema 12.', kind: 'user', createdAt: 2 }); // named by you: yours
    store.put('words', { id: 'w1', text: 'fase', meaning: 'phase', lists: ['l1'], addedAt: 1 });
    return store;
  };
  const L = await lib(T0, await old({ includeNew: true }));
  const q = L.settings().quiz;
  assert.deepEqual([q.on, q.everyMin, q.list, q.startMin, q.newWords, q.gap, q.keep, 'includeNew' in q], [true, 60, 'due', 540, 'auto', 12, 2, false]);
  assert.equal(L.settings().newPerDay, 8);
  assert.deepEqual([L.list('l1').name, L.list('l2').name], ['All words', 'Tema 12.']);
  assert.equal(L.store.kv('newsNotice').version, '0.5.0');
  assert.equal(L.store.kv('studyNotice'), undefined); // that was 0.4.0's
  assert.equal((await lib(T0, await old({ includeNew: false }))).quizNewWords(), 0);
  // dismissed: not again at the next start
  L.store.delete('kv', 'newsNotice');
  assert.equal(new Library(L.store).store.kv('newsNotice'), undefined);
  // a new phone: nothing to announce
  assert.equal((await lib()).store.kv('newsNotice'), undefined);
});

test('a backup brings removed and resting words, and leaves what belongs to the phone', async () => {
  const L = await withWords(3);
  const [a, b] = L.words();
  L.restWord(a.id, 0);
  L.removeWord(b.id);
  applyJournal(L, [{ seq: 500, key: '', card: '', kind: 'meaning', ok: null }]);
  applyTexts(L, es, [{ seq: 300, style: 'weird', msg: 'Hola.', at: 1 }]);
  L.store.kv('autoBackup', { folder: 'Documents/La Langua', at: 5 });
  const text = makeBackup(L, '0.5.0');
  // a new phone, whose notifications count from 1
  for (const mode of ['replace', 'merge']) {
    const M = await lib();
    M.setSettings({ quiz: { on: true } });
    restoreBackup(M, text, mode);
    assert.equal(M.words().length, 2);
    assert.equal(M.listWords('resting').length, 1);
    assert.equal(M.trash().length, mode === 'replace' ? 1 : 0);
    assert.equal(M.store.kv('autoBackup'), undefined, 'the other phone’s folder');
    const card = `${M.words()[0].id}:meaning`;
    assert.equal(applyJournal(M, [{ seq: 1, key: card, card, kind: 'meaning', ok: true, at: M.now() }]).applied, 1, `${mode}: the first answer counts`);
    assert.equal(M.card(M.words()[0].id, 'meaning').right, 1);
  }
  // this phone's own numbers survive restoring its backup
  L.store.kv('autoBackup', { folder: 'Documents/B', at: 9 });
  restoreBackup(L, text, 'replace');
  assert.equal(L.store.kv('quizSeq'), 500);
  assert.equal(L.store.kv('autoBackup').folder, 'Documents/B');
  // a word removed here since, back with a merge: not in Removed as well
  const [x] = L.words();
  L.removeWord(x.id);
  restoreBackup(L, text, 'merge');
  assert.ok(L.word(x.id));
  assert.equal(L.trash().some((t) => t.id === x.id), false);
});

test('the automatic backup: once a week when the app opens, only with a folder, errors kept to show', async () => {
  const L = await withWords(2);
  const wrote = [];
  let fail = '';
  const app = { lib: L, version: '0.5.0', platform: { backupWrite: async (f) => (fail ? { error: fail } : wrote.push(f) && { ok: true }) } };
  const real = Date.now;
  let now = T0;
  Date.now = () => now;
  try {
    assert.equal(await maybeBackup(app), false); // no folder yet
    L.store.kv('autoBackup', { folder: 'Documents/La Langua' });
    assert.equal(await maybeBackup(app), true);
    assert.match(wrote[0].name, /^la-langua-backup_auto_12\.28\.26\.json$/);
    assert.equal(wrote[0].keep, 5);
    assert.equal(JSON.parse(wrote[0].text).data.words.length, 2);
    now += 6 * DAY;
    assert.equal(await maybeBackup(app), false);
    now += DAY - 2 * HOUR; // opened a little earlier in the day than last week
    assert.equal(await maybeBackup(app), true);
    // it can't write: says why, tries again at every start, and forgets the error once it works
    now += 7 * DAY;
    fail = 'The folder can’t be reached any more';
    assert.equal(await maybeBackup(app), false);
    assert.equal(L.store.kv('autoBackup').error, fail);
    assert.equal(L.store.kv('autoBackup').at, T0 + 7 * DAY - 2 * HOUR); // the last good one
    fail = '';
    assert.equal(await maybeBackup(app), true);
    assert.equal(L.store.kv('autoBackup').error, undefined);
    assert.equal(wrote.length, 3);
    assert.equal(await maybeBackup(app, { force: true }), true);
    // no words: nothing to keep, so an empty copy never pushes a good one out
    const E = await lib();
    E.store.kv('autoBackup', { folder: 'x' });
    assert.equal(await maybeBackup({ ...app, lib: E }), false);
  } finally {
    Date.now = real;
  }
});

test('how often, typed by hand', () => {
  const cases = { 45: 45, '45 min': 45, '2 h': 120, '2 hours': 120, '1.5 h': 90, '1,5h': 90, '1:30': 90, '1 h 30': 90, '1 h 30 min': 90, '1h30m': 90, '90 minutes': 90 };
  for (const [t, m] of Object.entries(cases)) assert.equal(parseEvery(t), m, t);
  for (const t of ['', 'often', '-5', '2 days', '1:75']) assert.equal(parseEvery(t), null, t);
  assert.deepEqual([15, 60, 90, 120, 720].map(everyText), ['15 min', '1 h', '1 h 30 min', '2 h', '12 h']);
});
