// SPDX-License-Identifier: GPL-3.0-only
// 0.3.0 and 0.4.0: FSRS scheduling, the first day (three right answers, the next morning), typed
// answers and dictation, mix-ups, look-alikes, look-ups that count as misses, coverage, prompt
// packs, replies, notification styles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, MemoryBackend } from '../src/core/store.js';
import { Library, STUDY_DEFAULTS } from '../src/core/library.js';
import { grade, newCard, nextState, intervalFor, migrateCard, isSettled, dayOneLeft } from '../src/core/srs.js';
import { buildSession, cardView } from '../src/core/practice.js';
import { buildQueue, applyTexts, typedQuestion, sampleItem, applyJournal, textItems } from '../src/core/quiz.js';
import { expectedFor, checkTyped, checkDictation, typedOtherWord, norm } from '../src/core/answer.js';
import { meaningKeys, areAlike } from '../src/core/alike.js';
import { coverage } from '../src/core/coverage.js';
import { parsePack, isPack, repliesCsv, messageFor } from '../src/core/messages.js';
import { verbPhrase, plural, past, gerund, thirdPerson } from '../src/core/english.js';
import { englishRows, englishQuery, glossSegments } from '../src/core/english-index.js';
import { parseCsv } from '../src/core/csv.js';
import * as es from '../src/lang/es/index.js';
import { DAY, HOUR, MIN } from '../src/core/util.js';

async function lib(t0 = Date.UTC(2026, 11, 17, 15)) {
  let now = t0;
  const store = await Store.open(new MemoryBackend());
  const l = new Library(store, { now: () => now });
  l.tick = (ms) => (now += ms);
  return l;
}

test('FSRS-6 matches the reference implementation (ts-fsrs) on recorded answer sequences', () => {
  // [days since the last answer, grade (1 missed, 3 got it)] ... -> the reference's state
  const fixtures = [
    { seq: [[0, 3], [16, 3], [0, 3], [32, 1], [0, 3], [28, 1], [0, 3], [7, 3], [51, 1], [0, 3], [0, 3], [29, 1]], s: 0.576727, d: 9.873157 },
    { seq: [[0, 3], [0, 3], [55, 3], [47, 1], [23, 3], [39, 3], [0, 3], [0, 3], [12, 3], [33, 3], [27, 3], [0, 3]], s: 138.845515, d: 7.293023 },
    { seq: [[0, 3], [0, 1], [27, 3], [0, 3], [6, 1], [0, 3], [15, 3], [7, 3], [47, 1], [55, 3], [56, 3], [20, 3]], s: 26.807326, d: 9.639245 },
  ];
  for (const f of fixtures) {
    let st = null;
    for (const [t, g] of f.seq) st = nextState(st, t, g);
    assert.ok(Math.abs(st.s - f.s) / f.s < 1e-5, `stability ${st.s} vs ${f.s}`);
    assert.ok(Math.abs(st.d - f.d) < 1e-5, `difficulty ${st.d} vs ${f.d}`);
  }
  assert.equal(intervalFor(10, 0.9), 10);
  assert.ok(intervalFor(10, 0.8) > 10 && intervalFor(10, 0.95) < 10);
});

test('cards from before FSRS keep their progress', async () => {
  const old = { id: 'w:meaning', wordId: 'w', mode: 'meaning', state: 'review', due: 0, ivl: 20, ease: 2.5, reps: 4, lapses: 0, right: 4, wrong: 0, seen: 1, last: 1 };
  const m = migrateCard(old);
  assert.equal(m.s, 20);
  assert.ok(m.d >= 1 && m.d <= 10);
  assert.ok(isSettled(m));
  // the library converts its cards once, and gives every word a dictation card
  const store = await Store.open(new MemoryBackend());
  store.put('words', { id: 'w1', text: 'fase', meaning: 'phase', lists: [], addedAt: 1 });
  store.put('cards', { ...old, id: 'w1:meaning', wordId: 'w1' });
  const L = new Library(store);
  assert.equal(L.card('w1', 'meaning').s, 20);
  assert.ok(L.card('w1', 'write'));
  assert.equal(store.kv('schema'), 4);
});

test('typed answers: accents forgiven, nouns need their article, el agua', () => {
  const cuenta = expectedFor(es, { text: 'cuenta', pos: 'noun', g: 'f' });
  assert.equal(cuenta.main, 'la cuenta');
  assert.equal(checkTyped(es, cuenta, 'La cuenta').ok, true);
  assert.equal(checkTyped(es, cuenta, 'una cuenta').ok, true);
  assert.equal(checkTyped(es, cuenta, 'cuenta').article, 'missing');
  assert.equal(checkTyped(es, cuenta, 'el cuenta').article, 'wrong');
  assert.equal(checkTyped(es, cuenta, 'la cuenta').ok, true);
  const agua = expectedFor(es, { text: 'agua', pos: 'noun', g: 'f' });
  assert.equal(agua.main, 'el agua');
  assert.equal(checkTyped(es, agua, 'el agua').ok, true);
  const pagar = expectedFor(es, { text: 'pagar', pos: 'verb' });
  assert.equal(checkTyped(es, pagar, '¡Pagar!').ok, true);
  const camion = expectedFor(es, { text: 'camión', pos: 'noun', g: 'm' });
  const r = checkTyped(es, camion, 'el camion');
  assert.equal(r.ok, true);
  assert.equal(r.accent, true);
  assert.equal(checkTyped(es, camion, 'el camino').close, true);
  // without the article rule, the bare word is fine
  assert.equal(checkTyped(es, expectedFor(es, { text: 'cuenta', pos: 'noun', g: 'f' }, { needArticle: false }), 'cuenta').ok, true);
  // imported with its article, or with two ways to say it
  assert.equal(checkTyped(es, expectedFor(es, { text: 'la casa', pos: 'noun' }), 'la casa').ok, true);
  assert.equal(checkTyped(es, expectedFor(es, { text: 'ahorita / ahora', pos: 'adv' }), 'ahora').ok, true);
  assert.equal(norm('  ¿Ya   pagaste?  '), 'ya pagaste');
});

test('dictation: word for word, accents noted, the article optional for a noun', () => {
  assert.equal(checkDictation(es, 'la cuenta', 'cuenta').ok, true);
  assert.equal(checkDictation(es, 'Pagué la cuenta.', 'pague la cuenta').ok, true);
  assert.equal(checkDictation(es, 'Pagué la cuenta.', 'pague la cuenta').accent, true);
  const bad = checkDictation(es, 'Pagué la cuenta.', 'pagué la puerta');
  assert.equal(bad.ok, false);
  assert.deepEqual(
    bad.words.map((w) => w.ok),
    [true, true, false],
  );
});

test('mix-ups: typing another word you have pairs them, and they practice side by side', async () => {
  const L = await lib();
  const a = L.addWord({ text: 'suponer', meaning: 'to suppose', pos: 'verb' });
  const b = L.addWord({ text: 'presumir', meaning: 'to boast', pos: 'verb' });
  assert.equal(typedOtherWord(L, es, 'Presumir', a.id).id, b.id);
  L.noteMixup(a.id, b.id);
  assert.deepEqual(L.mixupsOf(a.id).map((w) => w.text), ['presumir']);
  assert.deepEqual(L.listWords('mixups').length, 2);
  L.answer(`${b.id}:meaning`, true);
  L.tick(10 * DAY);
  L.answer(`${a.id}:meaning`, true);
  L.tick(10 * DAY);
  const ids = buildSession(L, { kind: 'mixed', modes: ['meaning'] });
  const i = ids.indexOf(`${a.id}:meaning`);
  assert.ok(i >= 0);
  assert.equal(ids[i + 1] === `${b.id}:meaning` || ids[i - 1] === `${b.id}:meaning`, true);
  const v = cardView(es, L.word(a.id), 'meaning', { mixups: L.mixupsOf(a.id) });
  assert.ok(v.answer.lines.some((l) => l.kind === 'mixup' && /presumir/.test(l.text)));
});

test('look-alikes: a new word waits while a word it shares a meaning with is being learned', async () => {
  const L = await lib();
  assert.deepEqual(meaningKeys('to suppose, to assume (something)'), ['suppose', 'assume']);
  const a = L.addWord({ text: 'suponer', meaning: 'to suppose, to assume', pos: 'verb', lemmaId: 1 });
  L.tick(1000);
  const b = L.addWord({ text: 'presumir', meaning: 'to presume, to suppose', pos: 'verb', lemmaId: 2 });
  L.tick(1000);
  const c = L.addWord({ text: 'pago', meaning: 'payment', pos: 'noun', lemmaId: 3, fam: [4] });
  L.tick(1000);
  const d = L.addWord({ text: 'pagar', meaning: 'to pay', pos: 'verb', lemmaId: 4 });
  assert.ok(areAlike(a, b) && areAlike(c, d) && !areAlike(a, c));
  // started together, only one of each pair comes in
  assert.deepEqual(
    L.newCards({ modes: ['meaning'] }).map((x) => x.wordId),
    [a.id, c.id],
  );
  L.answer(`${a.id}:meaning`, true);
  assert.equal(L.heldBy(b.id).id, a.id);
  // once suponer is settled (a week or more), presumir comes in
  let card = L.card(a.id, 'meaning');
  while (card.ivl < 7) {
    L.tick(card.ivl * DAY);
    L.answer(card.id, true);
    card = L.card(a.id, 'meaning');
  }
  assert.equal(L.heldBy(b.id), null);
  assert.ok(L.newCards({ modes: ['meaning'] }).some((x) => x.wordId === b.id));
  // switched off: nothing waits
  L.setSettings({ spaceAlike: false });
  assert.ok(L.newCards({ modes: ['meaning'] }).some((x) => x.wordId === d.id));
});

test('looking up a word you have counts as a miss, once a day, and can be undone', async () => {
  const L = await lib();
  const w = L.addWord({ text: 'fase', meaning: 'phase', lemmaId: 7, lemma: 'fase', source: 'select' });
  assert.equal(L.countLookupMiss(7), null); // not learned yet: nothing to miss
  for (let i = 0; i < 3; i++) L.answer(`${w.id}:meaning`, true);
  const reviewed = L.day().reviewed;
  const r = L.countLookupMiss(7);
  assert.equal(r.word.id, w.id);
  assert.equal(L.card(w.id, 'meaning').state, 'learning');
  assert.equal(L.day().reviewed, reviewed); // not counted as practice
  assert.equal(L.countLookupMiss(7), null); // once a day
  L.undoAnswer(r.info);
  assert.equal(L.card(w.id, 'meaning').state, 'review');
  // looked up three times: its own list
  for (let i = 0; i < 3; i++) L.noteLookup({ folded: 'fase', text: 'fase', lemmaId: 7 }, 'looked');
  assert.deepEqual(
    L.listWords('lookedup').map((x) => x.text),
    ['fase'],
  );
});

test('memory hooks: struggling words without one are listed; the card shows it', async () => {
  const L = await lib();
  const w = L.addWord({ text: 'presumir', meaning: 'to boast' });
  const id = `${w.id}:meaning`;
  L.answer(id, false);
  L.answer(id, false);
  L.answer(id, false);
  assert.equal(L.lastAnswer.becameStruggling, true);
  assert.deepEqual(
    L.wordsNeedingHooks().map((x) => x.id),
    [w.id],
  );
  L.setHook(w.id, 'pre-SUME: you assume');
  assert.equal(L.wordsNeedingHooks().length, 0);
  assert.equal(cardView(es, L.word(w.id), 'meaning').answer.lines[0].text, 'pre-SUME: you assume');
});

test('coverage: known, learning and marked words among the most used', async () => {
  const L = await lib();
  const top = [
    { ids: [1], id: 1, word: 'de', norm: 'de', rank: 1 },
    { ids: [2], id: 2, word: 'que', norm: 'que', rank: 2 },
    { ids: [3, 30], id: 3, word: 'cuenta', norm: 'cuenta', rank: 3 },
    { ids: [4], id: 4, word: 'pagar', norm: 'pagar', rank: 4 },
  ];
  const w = L.addWord({ text: 'pagar', meaning: 'to pay', lemmaId: 4 });
  L.addWord({ text: 'cuenta', meaning: 'bill', lemmaId: 30 });
  for (let i = 0; i < 3; i++) L.answer(`${w.id}:meaning`, true); // through its first day
  L.markKnown(['de']);
  const c = coverage(L, es, top, { tiers: [2, 4] });
  assert.deepEqual(c.tiers, [
    { n: 2, known: 1, learning: 0 },
    { n: 4, known: 2, learning: 1 },
  ]);
  assert.deepEqual(
    c.missing.map((x) => x.word),
    ['que'],
  );
});

test('prompt packs: columns by name, style from the question mark; messages from packs first', async () => {
  const csv = 'word,style,message,english\npagar,question,¿Ya pagaste la cuenta?,Did you pay the bill yet?\npagar,,Hoy pagué todo.,\n,question,¿Sin palabra?,\n';
  assert.equal(isPack(csv), true);
  assert.equal(isPack('category,spanish,true_english\nx,y,z'), false);
  const { rows, skipped } = parsePack(csv);
  assert.equal(rows.length, 2);
  assert.equal(skipped, 1);
  assert.equal(rows[1].style, 'comment');
  const L = await lib();
  const w = L.addWord({ text: 'pagar', meaning: 'to pay', pos: 'verb' });
  assert.equal(L.addPack('Pack 1', rows, es.fold), 2);
  assert.deepEqual(L.packs(es.fold), [{ name: 'Pack 1', messages: 2, words: 1, matched: 1, addedAt: L.now() }]);
  const p = L.promptsFor(w, es.fold);
  const m = messageFor(es, w, 'question', { prompts: p });
  assert.equal(m.text, '¿Ya pagaste la cuenta?');
  assert.equal(m.source, 'pack');
  // no pack: a real sentence in that style; without one, a phrase that only names the word
  const texts = [{ es: '¿Ves el techo?', en: 'See the roof?', q: true }];
  assert.equal(messageFor(es, { text: 'techo' }, 'question', { texts }).text, '¿Ves el techo?');
  assert.equal(messageFor(es, { text: 'techo' }, 'comment', { texts, template: false }), null);
  for (const style of ['question', 'comment']) {
    for (let r = 0; r < 1; r += 0.1) {
      const t = messageFor(es, { text: 'exigir', pos: 'verb' }, style, { rnd: () => r });
      assert.equal(t.source, 'template');
      assert.match(t.text, /«exigir»/); // named, never dropped into a sentence
    }
  }
  L.deletePack('Pack 1');
  assert.equal(L.packs(es.fold).length, 0);
});

test('replies: kept from notifications, exported as date, word, message shown, your reply', async () => {
  const L = await lib();
  const w = L.addWord({ text: 'pagar', meaning: 'to pay' });
  const r = applyTexts(L, es, [
    { seq: 1, at: L.now(), style: 'question', word: w.id, target: 'pagar', msg: '¿Ya pagaste la cuenta?', text: 'Sí, ya la pagué.' },
    { seq: 2, at: L.now(), style: 'type', word: w.id, text: 'pagar', ok: true },
  ]);
  assert.equal(r.applied, 2);
  assert.equal(L.replies().length, 1);
  // the same entries again change nothing
  assert.equal(applyTexts(L, es, [{ seq: 1, style: 'question', word: w.id, text: 'otra vez' }]).applied, 0);
  const rows = parseCsv(repliesCsv(L.replies()));
  assert.deepEqual(rows[0], ['date', 'word', 'message shown', 'your reply']);
  assert.deepEqual(rows[1].slice(1), ['pagar', '¿Ya pagaste la cuenta?', 'Sí, ya la pagué.']);
  L.deleteReply(L.replies()[0].id);
  assert.equal(L.replies().length, 0);
});

test('notification styles: typed "say it", texts between questions, conjugation meaning hidden', async () => {
  const L = await lib();
  L.setSettings({ dayOne: 1, quiz: { on: true, types: { meaning: true, say: true, ear: false, conj: true }, styles: { flip: true, type: true, question: true, comment: true } } });
  const w = L.addWord({ text: 'cuenta', meaning: 'bill', pos: 'noun', g: 'f', posLabel: 'noun' });
  L.addWord({ text: 'pagar', lemma: 'pagar', meaning: 'to pay', pos: 'verb', conj: '{{es-conj}}' });
  L.answer(`${w.id}:meaning`, true);
  L.answer(`${w.id}:say`, true);
  L.tick(30 * DAY);
  const q = buildQueue(L, es, { rnd: () => 0.3 });
  const typed = q.find((x) => x.style === 'type');
  assert.ok(typed, 'a typed question');
  assert.equal(typed.q, '“bill” in Spanish?');
  assert.deepEqual(typed.accept, ['la cuenta', 'una cuenta']);
  assert.equal(typed.needArticle, true);
  const text = q.find((x) => x.style === 'question' || x.style === 'comment');
  assert.ok(text && text.msg && text.from && text.word);
  const conj = q.find((x) => x.kind === 'conj');
  assert.equal(/to pay/.test(conj.qSub), false); // the meaning would give it away
  assert.equal(/to pay/.test(conj.aSub), true);
  // only texts on: the queue is texts
  L.setSettings({ quiz: { styles: { flip: false, type: false, question: true, comment: false } } });
  const t = buildQueue(L, es, { rnd: () => 0.3 });
  assert.ok(t.length && t.every((x) => x.style === 'question'));
  assert.equal(sampleItem(L, es, 'type', { rnd: () => 0 }).style, 'type');
  // a typed answer from a notification still grades through the journal
  const typedItem = typedQuestion(es, L.word(w.id));
  applyJournal(L, [{ seq: 1, key: typedItem.key, card: typedItem.card, kind: 'say', ok: true, at: L.now() }]);
  assert.equal(L.card(w.id, 'say').state, 'review');
});

test('English for a literal reading: verbs by person and tense, plurals', () => {
  assert.equal(verbPhrase('to have', { tense: 'present', person: '1s' }), 'I have');
  assert.equal(verbPhrase('to have', { tense: 'present', person: '3s' }), 'has');
  assert.equal(verbPhrase('to pay', { tense: 'future', person: '3s' }), 'will pay');
  assert.equal(verbPhrase('to pay', { tense: 'past', person: '1s' }), 'I paid');
  assert.equal(verbPhrase('to be', { tense: 'past', person: '1p' }), 'we were');
  assert.equal(verbPhrase('to be worthwhile', { tense: 'present', person: '3s' }), 'is worthwhile');
  assert.equal(verbPhrase('to give', { tense: 'command', person: '2s' }), 'give!');
  assert.equal(verbPhrase('to understand', { tense: 'past', person: '3s' }), 'understood');
  assert.equal(past('stop'), 'stopped');
  assert.equal(past('carry'), 'carried');
  assert.equal(past('visit'), 'visited');
  assert.equal(gerund('make'), 'making');
  assert.equal(gerund('die'), 'dying');
  assert.equal(thirdPerson('go'), 'goes');
  assert.equal(plural('year'), 'years');
  assert.equal(plural('person'), 'people');
  assert.equal(plural('glass ceiling'), 'glass ceilings');
});

test('the English index: meanings cut into phrases, a particle dropped, words inside phrases', () => {
  assert.deepEqual(glossSegments('to pay [+le (someone)], to settle'), ['pay', 'settle']);
  const rows = englishRows({ pos: 'verb', senses: [['to look at; to watch', '', ''], ['plural of "mira"', '', '']] });
  assert.deepEqual(rows, [
    ['look at', 0, 0],
    ['look', 0, 1],
    ['watch', 0, 0],
  ]);
  const glass = englishRows({ pos: 'noun', senses: [['glass ceiling', '', '']] });
  assert.ok(glass.some(([t, , k]) => t === 'ceiling' && k === 2));
  assert.deepEqual(englishQuery('To Cook'), { term: 'cook', verb: true, words: ['cook'] });
});

test('the first day: right three times, back the next morning, then spaced out', () => {
  const opts = { dayOne: 3, nextMorning: true };
  const t0 = new Date(2026, 11, 28, 19).getTime();
  let c = newCard('w', 'meaning', t0);
  assert.equal(dayOneLeft(c, 3, t0), 3);
  c = grade(c, true, t0, () => 0.5, opts);
  assert.equal(c.state, 'learning');
  assert.equal(c.due, t0 + 10 * MIN);
  assert.equal(dayOneLeft(c, 3, t0), 2);
  c = grade(c, false, t0 + 20 * MIN, () => 0.5, opts); // a miss doesn't undo the ones it got
  assert.equal(dayOneLeft(c, 3, t0 + 20 * MIN), 2);
  c = grade(c, true, t0 + 40 * MIN, () => 0.5, opts);
  c = grade(c, true, t0 + 60 * MIN, () => 0.5, opts);
  assert.equal(c.state, 'review');
  assert.equal(c.lapses, 0);
  assert.equal(c.due, new Date(2026, 11, 29, 4).getTime());
  c = grade(c, true, new Date(2026, 11, 29, 9).getTime(), () => 0.5, opts);
  assert.ok(c.ivl >= 2, `then spaced out: ${c.ivl} days`);

  // only right once before bed: the next morning's answer is enough
  let d = grade(newCard('x', 'meaning', t0), true, t0, () => 0.5, opts);
  const morning = new Date(2026, 11, 29, 8).getTime();
  assert.equal(dayOneLeft(d, 3, morning), 0);
  d = grade(d, true, morning, () => 0.5, opts);
  assert.equal(d.state, 'review');
  assert.ok(d.ivl >= 3);

  // at 1 in the morning it's still the evening before; the next morning is a few hours away
  const late = new Date(2026, 11, 29, 1).getTime();
  let e = newCard('y', 'meaning', late);
  for (let i = 0; i < 3; i++) e = grade(e, true, late + i * MIN, () => 0.5, opts);
  assert.equal(e.due, new Date(2026, 11, 29, 4).getTime());

  // switched off: as before
  const f = grade(newCard('z', 'meaning', t0), true, t0, () => 0.5, { dayOne: 1, nextMorning: false });
  assert.equal(f.state, 'review');
  assert.equal(f.ivl, 2);
});

test('new cards take turns: new words keep coming while started ones get their other cards', async () => {
  const L = await lib();
  L.setSettings({ dayOne: 1, spaceAlike: false });
  const old = [];
  for (let i = 0; i < 12; i++) {
    old.push(L.addWord({ text: `vieja${i}`, meaning: `old ${i}` }));
    L.tick(1000);
  }
  // twelve words known by their meaning and say cards, long ago; "by ear" was just switched on
  for (const w of old) for (const m of ['meaning', 'say']) L.answer(`${w.id}:${m}`, true);
  L.tick(60 * DAY);
  const a = L.addWord({ text: 'topar', meaning: 'to run into' });
  L.tick(1000);
  const b = L.addWord({ text: 'exigir', meaning: 'to demand' });
  // the new words come in at once, not after twelve "by ear" cards
  assert.deepEqual(
    L.newCards({ limit: 5 }).map((c) => c.id),
    [`${a.id}:meaning`, `${old[0].id}:ear`, `${b.id}:meaning`, `${old[1].id}:ear`, `${old[2].id}:ear`],
  );
  // a word started lately gets its other cards before the old ones
  L.answer(`${a.id}:meaning`, true);
  const next = L.newCards({ limit: 3 }).map((c) => c.id);
  assert.deepEqual(next, [`${b.id}:meaning`, `${a.id}:say`, `${a.id}:ear`]);
});

test('the study defaults: applied once on updating, then yours to change', async () => {
  const store = await Store.open(new MemoryBackend());
  store.put('words', { id: 'w1', text: 'fase', meaning: 'phase', lists: [], addedAt: 1 });
  store.kv('settings', { newPerDay: 20, modes: { meaning: true, say: true, ear: false, write: true }, retention: 0.95, quiz: { on: true, everyMin: 60 } });
  store.kv('schema', 2);
  const L = new Library(store);
  const s = L.settings();
  assert.equal(s.newPerDay, 5);
  assert.equal(s.retention, 0.9);
  assert.equal(s.dayOne, 3);
  assert.equal(s.nextMorning, true);
  assert.equal(s.modes.ear, true);
  assert.equal(s.modes.write, true); // not one of them: left alone
  assert.equal(s.quiz.everyMin, 60);
  assert.equal(store.kv('studyNotice').before.newPerDay, 20);
  L.setSettings({ newPerDay: 15 });
  assert.equal(L.isStudyDefaults(), false);
  assert.equal(new Library(store).settings().newPerDay, 15); // the next start keeps it
  L.useStudyDefaults();
  assert.equal(L.isStudyDefaults(), true);
  // a new phone: the defaults, and nothing to announce
  const fresh = new Library(await Store.open(new MemoryBackend()));
  assert.equal(fresh.settings().newPerDay, STUDY_DEFAULTS.newPerDay);
  assert.equal(fresh.store.kv('studyNotice'), undefined);
});

test('the queue keeps the schedule without the app: need for today, from for tomorrow', async () => {
  const L = await lib(new Date(2026, 11, 28, 10).getTime());
  L.setSettings({ quiz: { on: true, everyMin: 120, dayOne: 3, types: { meaning: true, say: false, ear: false, conj: false }, styles: { flip: true, type: false, question: false, comment: false } } });
  const words = ['uno', 'dos', 'tres', 'cuatro'].map((t) => {
    L.tick(1000);
    return L.addWord({ text: t, meaning: `m-${t}` });
  });
  const id = (i) => `${words[i].id}:meaning`;
  // uno: through its first day, back tomorrow morning; dos: right once, two more today
  for (let i = 0; i < 3; i++) L.answer(id(0), true);
  L.answer(id(1), true);
  const q = buildQueue(L, es, { rnd: () => 0.4 });
  const at = (i) => q.find((x) => x.card === id(i));
  assert.equal(at(0).from, new Date(2026, 11, 29, 4).getTime());
  assert.equal(at(0).need, undefined);
  assert.equal(at(1).need, 2);
  assert.equal(at(1).needBy, new Date(2026, 11, 29, 4).getTime());
  assert.equal(at(1).morning, true);
  assert.equal(at(1).from, undefined); // due in 10 minutes, before the next question comes
  assert.equal(at(2).need, 3); // new: three on its first day, which starts when it's answered
  assert.equal(at(2).needBy, 0);
  assert.equal(at(2).from, undefined);
  // new words take turns with the others; one a day, so the next one waits for tomorrow
  assert.deepEqual(q.slice(0, 2).map((x) => x.card), [id(2), id(0)]);
  assert.equal(at(3).from, new Date(2026, 11, 29, 4).getTime());
  // notifications ask for one right answer on the first day: enough, and one more to be sure
  L.setSettings({ quiz: { dayOne: 1 } });
  const two = buildQueue(L, es, { rnd: () => 0.4 }).find((x) => x.card === id(1));
  assert.deepEqual([two.need, two.needBy], [1, new Date(2026, 11, 29, 4).getTime()]);
  // asked again on the phone, a question's key has a number after it
  L.setSettings({ dayOne: 1 });
  applyJournal(L, [{ seq: 9, key: 'conj:tener:pret.1s#2', card: '', kind: 'conj', ok: false, at: L.now() }]);
  assert.equal(L.store.kv('drillStats').verbs.tener.wrong, 1);
});

test('texts: real sentences first, the style with one, and Weird ones never again', async () => {
  const L = await lib();
  L.setSettings({ dayOne: 1 });
  const pedir = L.addWord({ text: 'pedir', meaning: 'to ask for', lemmaId: 1 });
  const apodo = L.addWord({ text: 'apodo', meaning: 'nickname', lemmaId: 2 });
  const tuv = L.addWord({ text: 'tuv-', meaning: 'had (stem)' });
  const texts = new Map([
    [pedir.id, [{ es: '¿Qué vas a pedir tú?', en: 'What are you going to have?', q: true }, { es: 'Esto no es lo que pedí.', en: "This isn't what I asked for.", q: false }]],
    [apodo.id, [{ es: 'Tu apodo te va perfecto.', en: 'Your nickname fits you perfectly.', q: false }]],
  ]);
  const get = (styles, w = L.words(), count = w.length) => textItems(L, es, w, styles, { texts, count, rnd: () => 0.2 });
  const all = get(['question', 'comment'], L.words(), 3);
  assert.equal(all.length, 3);
  // no question for apodo: its comment, not a made-up question
  assert.deepEqual(
    all.filter((x) => x.word === apodo.id).map((x) => [x.style, x.msg]),
    [['comment', 'Tu apodo te va perfecto.']],
  );
  assert.match(all.find((x) => x.word === tuv.id).msg, /«tuv-»/);
  // few words, room for more: another of a word's sentences, never the same one twice
  const more = get(['question', 'comment'], [L.word(pedir.id), L.word(apodo.id)], 10).map((x) => x.msg);
  assert.deepEqual(more.slice().sort(), ['Esto no es lo que pedí.', 'Tu apodo te va perfecto.', '¿Qué vas a pedir tú?']);
  // Weird, from the notification: that text is gone, the word's other one is used
  applyTexts(L, es, [{ seq: 1, style: 'weird', word: pedir.id, target: 'pedir', msg: '¿Qué vas a pedir tú?', at: L.now() }]);
  assert.deepEqual(L.weirdTexts().map((t) => t.text), ['¿Qué vas a pedir tú?']);
  assert.deepEqual(get(['question', 'comment'], [L.word(pedir.id)]).map((x) => x.msg), ['Esto no es lo que pedí.']);
  // only questions on: nothing real left to ask with pedir, so a phrase
  assert.match(get(['question'], [L.word(pedir.id)])[0].msg, /«pedir»/);
  L.setWeird('¿Que vas a pedir tu?', false); // brought back, however it's typed
  assert.equal(get(['question'], [L.word(pedir.id)])[0].msg, '¿Qué vas a pedir tú?');
  // answered ones let the others go first
  const two = [{ es: 'Uno.', en: '', q: false }, { es: 'Dos.', en: '', q: false }];
  L.markTextUsed('Uno.');
  for (let r = 0; r < 1; r += 0.25) assert.equal(messageFor(es, pedir, 'comment', { texts: two, lib: L, rnd: () => r }).text, 'Dos.');
  // a pack's message marked weird is left out too
  L.addPack('P', [{ word: 'apodo', style: 'question', message: '¿Tienes apodo?' }], es.fold);
  assert.equal(get(['question'], [L.word(apodo.id)])[0].msg, '¿Tienes apodo?');
  L.setWeird('¿Tienes apodo?');
  assert.match(get(['question'], [L.word(apodo.id)])[0].msg, /«apodo»/);
  void HOUR;
});
