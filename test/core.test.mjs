// SPDX-License-Identifier: GPL-3.0-only
// The library, practice scheduling, notification questions, CSV import and backups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Store, MemoryBackend } from '../src/core/store.js';
import { Library, FOUND } from '../src/core/library.js';
import { grade, newCard } from '../src/core/srs.js';
import { buildSession, cardView } from '../src/core/practice.js';
import { buildQueue, applyJournal, nextTime, scheduleFrom } from '../src/core/quiz.js';
import { parseCsv, readVocab, writeVocab, listNameFromFile } from '../src/core/csv.js';
import { expandFiles, importVocab } from '../src/core/importer.js';
import { makeBackup, restoreBackup } from '../src/core/backup.js';
import { buildDrill, checkAnswer } from '../src/core/drill.js';
import { buildPlaylist } from '../src/core/listen.js';
import * as es from '../src/lang/es/index.js';
import { DAY } from '../src/core/util.js';

async function lib(t0 = Date.UTC(2026, 11, 17, 15)) {
  let now = t0;
  const store = await Store.open(new MemoryBackend());
  const l = new Library(store, { now: () => now });
  l.tick = (ms) => (now += ms);
  return l;
}

test('spaced repetition (FSRS): got it spaces it out, a miss brings it back in 10 minutes', () => {
  const t0 = new Date(2026, 11, 17, 10).getTime();
  let c = newCard('w', 'meaning', t0);
  c = grade(c, true, t0, () => 0.5);
  assert.equal(c.state, 'review');
  assert.equal(c.ivl, 2); // FSRS-6: a first "got it" is stable about 2.3 days
  const due1 = c.due;
  c = grade(c, true, due1, () => 0.5);
  assert.ok(c.ivl > 5, `second interval ${c.ivl}`);
  const before = c.s;
  c = grade(c, false, c.due, () => 0.5);
  assert.equal(c.state, 'learning');
  assert.equal(c.lapses, 1);
  assert.ok(c.s < before);
  assert.equal(c.due, c.last + 10 * 60000);
  // a higher retention target brings it back sooner
  const a = grade(grade(newCard('x', 'meaning', t0), true, t0, () => 0.5), true, due1, () => 0.5, { retention: 0.8 });
  const b = grade(grade(newCard('x', 'meaning', t0), true, t0, () => 0.5), true, due1, () => 0.5, { retention: 0.95 });
  assert.ok(a.ivl > b.ivl);
});

test('a new word starts with its meaning card; the rest wait until it is through its first day', async () => {
  const L = await lib();
  L.setSettings({ modes: { ear: false } });
  const w = L.addWord({ text: 'pagar', meaning: 'to pay', pos: 'verb' });
  assert.deepEqual(L.newCards().map((c) => c.mode), ['meaning']);
  const ids = buildSession(L, { kind: 'mixed' });
  assert.deepEqual(ids, [`${w.id}:meaning`]);
  L.answer(ids[0], true);
  assert.deepEqual(L.newCards(), []); // right once: two more today, then the next card
  L.answer(ids[0], true);
  L.answer(ids[0], true);
  assert.deepEqual(L.newCards().map((c) => c.mode), ['say']);
  assert.equal(L.day().reviewed, 3);
  assert.equal(L.day().newSeen, 1);
  assert.equal(L.streak(), 1);
});

test('what a card shows', async () => {
  const L = await lib();
  const w = L.addWord({ text: 'casa', meaning: 'house', pos: 'noun', g: 'f', example: { es: 'Mi casa es tu casa.', en: 'My house is your house.' } });
  const v = cardView(es, w, 'meaning');
  assert.equal(v.prompt.main, 'la casa');
  assert.equal(v.answer.main, 'house');
  const s = cardView(es, w, 'say');
  assert.equal(s.prompt.main, 'house');
  assert.equal(s.answer.main, 'la casa');
});

test('notification questions and answers', async () => {
  const L = await lib();
  L.setSettings({ dayOne: 1, quiz: { on: true, types: { meaning: true, say: true, ear: false, conj: true } } });
  const w = L.addWord({ text: 'pagar', lemma: 'pagar', meaning: 'to pay', pos: 'verb', posLabel: 'verb', conj: '{{es-conj}}', example: { es: 'Pagué la cuenta.', en: 'I paid the bill.', note: 'pagué = yo · preterite' }, keyForms: 'pago · pagué · pagaré · pagado' });
  const q = buildQueue(L, es, { rnd: () => 0.3 });
  const first = q.find((x) => x.kind === 'meaning');
  assert.equal(first.q, 'What does “pagar” mean?');
  assert.equal(first.a, 'pagar — to pay');
  assert.deepEqual(first.lines.slice(0, 3), ['Pagué la cuenta.', 'I paid the bill.', 'pagué = yo · preterite']);
  const conj = q.find((x) => x.kind === 'conj');
  assert.ok(conj && /^pagar · /.test(conj.q));
  const r = applyJournal(L, [
    { seq: 1, key: first.key, card: first.card, kind: 'meaning', ok: true, at: L.now() },
    { seq: 2, key: conj.key, card: '', kind: 'conj', ok: false, at: L.now() },
    { seq: 3, key: first.key, card: first.card, kind: 'meaning', ok: null, at: L.now() },
  ]);
  assert.equal(r.applied, 2);
  assert.equal(L.card(w.id, 'meaning').state, 'review');
  // the same entries again change nothing
  assert.equal(applyJournal(L, [{ seq: 1, key: first.key, card: first.card, kind: 'meaning', ok: false }]).applied, 0);
});

test('the next notification time respects hours and days', () => {
  const sched = scheduleFrom({ quiz: { on: true, everyMin: 120, startMin: 8 * 60, endMin: 21 * 60, days: [true, true, true, true, true, true, true], pausedUntil: 0, sound: true, speakOnReveal: false }, voice: { rate: 1 } });
  const lateEvening = new Date(2026, 11, 17, 20, 30).getTime();
  const next = new Date(nextTime(sched, lateEvening));
  assert.equal(next.getDate(), 18);
  assert.equal(next.getHours(), 8);
  const morning = new Date(2026, 11, 17, 9, 0).getTime();
  assert.equal(new Date(nextTime(sched, morning)).getHours(), 11);
});

test('CSV: the vocabulary file format, quotes and all', () => {
  assert.deepEqual(parseCsv('a,"b, c","d ""e"""\n1,2,3'), [['a', 'b, c', 'd "e"'], ['1', '2', '3']]);
  const { items } = readVocab(readFileSync(new URL('./fixtures/spanish_found_words_12.4.26.csv', import.meta.url), 'utf8'));
  assert.equal(items[0].text, 'fase');
  assert.equal(items[1].alsoUsedAs, 'game / party / divided');
  assert.equal(listNameFromFile('spanish_found_words_12.4.26.csv'), 'Found words');
  assert.equal(listNameFromFile('spanish_conj_04_preterite_irregular_5.21.26.csv'), 'Conj 04 preterite irregular');
  const out = writeVocab([{ text: 'pagar', meaning: 'to pay, to settle', notes: 'pagué = "I paid"' }]);
  assert.equal(readVocab(out).items[0].notes, 'pagué = "I paid"');
});

test('importing files: found words land in Found words; zips open', async () => {
  const L = await lib();
  const files = await expandFiles([
    { name: 'spanish_found_words_12.4.26.csv', text: readFileSync(new URL('./fixtures/spanish_found_words_12.4.26.csv', import.meta.url), 'utf8') },
    { name: 'spanish_conjugation_decks_5.21.26.zip', bytes: readFileSync(new URL('./fixtures/spanish_conjugation_decks_5.21.26.zip', import.meta.url)) },
  ]);
  assert.equal(files.length, 11);
  const r = importVocab(L, es, files);
  assert.equal(r.files, 11);
  assert.ok(r.added > 100);
  const found = L.listWords(FOUND);
  assert.ok(found.some((w) => w.text === 'hinchas'));
  assert.ok(L.listByName('Conj 04 preterite irregular'));
  // importing again adds nothing
  const again = importVocab(L, es, files);
  assert.equal(again.added, 0);
});

test('backups restore everything', async () => {
  const L = await lib();
  L.addWord({ text: 'fase', meaning: 'phase' });
  const text = makeBackup(L, '0.1.0');
  const M = await lib();
  restoreBackup(M, text, 'replace');
  assert.equal(M.words()[0].text, 'fase');
  assert.equal(M.cards(M.words()[0].id).length, 4);
});

test('conjugation practice', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const items = buildDrill(es, [{ word: 'tener', conj: '{{es-conj}}' }], { tenses: ['pret'], persons: ['1s', '3s'], count: 2, rnd });
  assert.equal(items.length, 2);
  const tuve = items.find((x) => x.person === '1s');
  assert.deepEqual(tuve.answers, ['tuve']);
  assert.equal(checkAnswer(es, ['tuve'], 'Tuve').ok, true);
  assert.equal(checkAnswer(es, ['pagué'], 'pague').accent, true);
  assert.equal(checkAnswer(es, ['no hables'], 'hables').ok, true);
  assert.equal(checkAnswer(es, ['tuve'], 'tengo').ok, false);
});

test('listening playlist', async () => {
  const L = await lib();
  L.addWord({ text: 'casa', meaning: 'house', pos: 'noun', g: 'f', example: { es: 'Mi casa.', en: 'My house.' } });
  const p = buildPlaylist(L, es, {});
  assert.deepEqual(p[0].segments.map((s) => s.text), ['la casa', 'house', 'Mi casa.', 'My house.']);
});
