// SPDX-License-Identifier: GPL-3.0-only
// Looking words up, on a small dictionary built here with the real file's tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA, INDEXES } from '../scripts/dict/schema.mjs';
import { Dictionary, shortMeaning, parseSenses, band } from '../src/core/dict.js';
import * as es from '../src/lang/es/index.js';
import { stripClitics, verbCandidates } from '../src/lang/es/lemmatize.js';
import { englishRows } from '../src/core/english-index.js';
import { literalGloss } from '../src/core/gloss.js';

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  db.exec(INDEXES);
  const L = db.prepare('INSERT INTO lemma VALUES (?,?,?,?,?,?,?,?,?,?)');
  const rows = [
    [1, 'ser', 'verb', 5, '', [['to be', '', '']], '{{es-conj}}'],
    [2, 'ir', 'verb', 19, '', [['to go', '', '']], '{{es-conj}}'],
    [3, 'decir', 'verb', 27, '', [['to say, to tell', '', '']], '{{es-conj}}'],
    [4, 'dar', 'verb', 50, '', [['to give', '', '']], '{{es-conj}}'],
    [5, 'quedar', 'verb', 108, '', [['to remain', '', '']], '{{es-conj}}'],
    [6, 'fuera', 'adv', 166, '', [['outside, out', '', '']], null],
    [7, 'bueno', 'adj', 206, '', [['good', '', '']], null],
    [8, 'pagar', 'verb', 275, '', [['to pay [+le (someone)]', 'transitive', 'comprar'], ['to be worthwhile', 'intransitive', '']], '{{es-conj}}'],
    [9, 'cielo', 'noun', 463, 'm', [['sky; heaven', '', '']], null],
    [10, 'hinchar', 'verb', 10085, '', [['to inflate', '', '']], '{{es-conj}}'],
    [11, 'hincha', 'noun', 10341, 'mfbysense', [['fan, supporter', '', '']], null],
    [12, 'tener ganas', 'verb', null, '', [['to feel like', '', '']], null],
    [13, 'quedarse', 'verb', 900, '', [['to stay', '', '']], '{{es-conj}}'],
    [14, 'pago', 'noun', 2000, 'm', [['payment', '', '']], null],
    [15, 'acostar', 'verb', 1500, '', [['to put to bed', 'transitive', ''], ['to go to bed, to lie down', 'reflexive', '']], '{{es-conj|<ue>}}'],
  ];
  for (const [id, word, pos, rank, g, senses, conj] of rows) {
    L.run(id, word, es.fold(word), pos, rank, g || null, JSON.stringify(senses), conj, null, id === 8 ? JSON.stringify({ b: [], d: [14], s: [] }) : null);
  }
  const F = db.prepare('INSERT INTO form VALUES (?,?)');
  for (const [n, id] of [['dijeron', 3], ['dij', 3], ['fui', 1], ['fui', 2], ['hinchas', 11], ['cielos', 9], ['buenas', 7], ['di', 3], ['di', 4]]) F.run(n, id);
  db.prepare('INSERT INTO freq VALUES (?,?,?)').run('hinchas', 11, 940);
  db.prepare('INSERT INTO sentence VALUES (?,?,?,?)').run(1, 'Pagué la cuenta.', 'I paid the bill.', 123);
  db.prepare('INSERT INTO example VALUES (?,?,?,?)').run(8, 1, 'Pagué', 0);
  const E = db.prepare('INSERT OR IGNORE INTO en VALUES (?,?,?,?)');
  for (const [id, , pos, , , senses] of rows) for (const [term, s, k] of englishRows({ pos, senses })) E.run(term, id, s, k);
  const all = async (sql, args) => db.prepare(sql).all(...args);
  return new Dictionary(es, { all });
}

test('a regular form leads to its verb, with tense and person', async () => {
  const d = fixture();
  const r = await d.lookup('Pagué');
  assert.equal(r.results[0].lemma.word, 'pagar');
  assert.deepEqual(r.results[0].slots, ['pret.1s']);
  assert.equal(es.slotLabel('pret.1s'), 'yo · preterite');
  // without the accent it could be either
  const r2 = await d.lookup('pague');
  assert.deepEqual(r2.results[0].slots, ['pret.1s', 'sp.1s', 'sp.3s', 'ia.3s']);
});

test('irregular forms come from the form index', async () => {
  const d = fixture();
  const r = await d.lookup('dijeron');
  assert.equal(r.results[0].lemma.word, 'decir');
  assert.deepEqual(r.results[0].slots, ['pret.3p']);
  const fui = await d.lookup('fui');
  assert.deepEqual(fui.results.map((x) => x.lemma.word), ['ser', 'ir']);
});

test('pronouns attached to commands', async () => {
  const d = fixture();
  const r = await d.lookup('dámelo');
  assert.equal(r.results[0].lemma.word, 'dar');
  assert.deepEqual(r.results[0].clitics, ['me', 'lo']);
  assert.ok(r.results[0].slots.every((s) => s.startsWith('ia.')));
  const dime = await d.lookup('dime');
  assert.equal(dime.results[0].lemma.word, 'decir');
});

test('the usual meaning of a form comes first', async () => {
  const d = fixture();
  const r = await d.lookup('hinchas');
  assert.equal(r.results[0].lemma.word, 'hincha');
  assert.equal(r.results[0].describe, 'plural');
  assert.equal(r.results[1].lemma.word, 'hinchar');
  const f = await d.lookup('fuera');
  assert.equal(f.results[0].lemma.word, 'fuera');
  assert.equal(f.results[0].kind, 'word');
  const b = await d.lookup('buenas');
  assert.equal(b.results[0].describe, 'feminine plural');
});

test('phrases: the phrase, a reflexive verb, each word', async () => {
  const d = fixture();
  const p = await d.find('tener ganas');
  assert.equal(p.results[0].lemma.word, 'tener ganas');
  const q = await d.find('se queda');
  assert.deepEqual(q.results.map((x) => x.lemma.word), ['quedarse', 'quedar']);
  assert.deepEqual(q.words, ['se', 'queda']);
});

test('an entry has examples, a family and a conjugation table', async () => {
  const d = fixture();
  const e = await d.entry(8);
  assert.equal(e.meaning, 'to pay; to be worthwhile');
  assert.equal(e.examples[0].en, 'I paid the bill.');
  assert.equal(e.family.d[0].word, 'pago');
  assert.equal(e.table.forms['pret.1s'][0], 'pagué');
  const s = await d.suggest('pa');
  assert.deepEqual(s.map((x) => x.word), ['pagar', 'pago']);
});

test('helpers', () => {
  assert.equal(shortMeaning(parseSenses(JSON.stringify([['to pay [+le]', '', ''], ['to be worth it', '', '']]))), 'to pay; to be worth it');
  assert.equal(band(10), 1);
  assert.equal(band(null), 4);
  assert.deepEqual(stripClitics('sentaos').map((v) => v.base).slice(0, 3), ['sentaos', 'sentad', 'senta']);
  assert.ok(verbCandidates('busque').has('buscar'));
  assert.ok(verbCandidates('pienso').has('pensar'));
  assert.ok(verbCandidates('construyo').has('construir'));
});

test('a reflexive use kept under the plain verb: acostarse from acostar', async () => {
  const d = fixture();
  const p = await d.find('me acuesto');
  assert.equal(p.results[0].lemma.word, 'acostarse');
  assert.equal(p.results[0].lemma.meaning, 'to go to bed, to lie down');
  assert.equal(p.results[0].reflexive, true);
  assert.equal(p.results[1].lemma.word, 'acostar');
  const w = await d.lookup('acuéstate');
  assert.equal(w.results[0].lemma.word, 'acostarse');
  const e = d.reflexiveView(await d.entry(15));
  assert.equal(e.word, 'acostarse');
  assert.equal(e.senses[0].gloss, 'to go to bed, to lie down');
  assert.equal(es.formFor(e.table, 'pres', '1s'), 'me acuesto');
  // a verb without reflexive meanings stays as it is
  const pl = d.reflexiveView(await d.entry(8));
  assert.equal(pl.word, 'pagar');
});

test('English to Spanish: the whole meaning first, verbs for "to ..."', async () => {
  const d = fixture();
  assert.deepEqual((await d.reverse('sky')).map((r) => r.lemma.word), ['cielo']);
  assert.equal((await d.reverse('to pay'))[0].lemma.word, 'pagar');
  assert.equal((await d.reverse('payment'))[0].lemma.word, 'pago');
  assert.equal((await d.reverse('fan'))[0].lemma.word, 'hincha');
  const worth = await d.reverse('worthwhile');
  assert.equal(worth[0].lemma.word, 'pagar');
  assert.equal(worth[0].gloss, 'to be worthwhile');
  assert.deepEqual(await d.reverse('   '), []);
});

test('word for word: forms bent to English, little words read by their neighbors', async () => {
  const d = fixture();
  assert.equal((await literalGloss(d, es, 'Pagué el pago.')).line, 'I paid the payment.');
  assert.equal((await literalGloss(d, es, 'Lo que dijeron')).line, 'what said');
  const r = await literalGloss(d, es, 'Pagué a 5 hinchas');
  assert.equal(r.line, 'I paid to 5 fans');
  assert.deepEqual(
    r.tokens.map((t) => t.gloss),
    ['I paid', 'to', '5', 'fans'],
  );
  // your own meaning of a word you keep comes first
  assert.equal((await literalGloss(d, es, 'el cielo', { own: (id) => (id === 9 ? 'heaven' : '') })).line, 'the heaven');
});
