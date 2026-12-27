// SPDX-License-Identifier: GPL-3.0-only
// Sharing words as QR codes: what's in a code, what's not, and codes that aren't ours.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { packWords, unpackCode, toBase45, fromBase45, shareCsv, isCode, PREFIX } from '../src/core/share.js';
import { readVocab } from '../src/core/csv.js';
import * as es from '../src/lang/es/index.js';

const word = (text, pos = 'verb', extra = {}) => ({ text, pos, meaning: 'my own meaning', lemma: text, lemmaId: 7, notes: 'secret note', hook: 'secret hook', context: 'secret place', dateAdded: '2026-12-26', ...extra });
const opts = { name: 'Found words', fold: es.fold };

test('base 45, as in RFC 9285', () => {
  const b = (s) => new TextEncoder().encode(s);
  assert.equal(toBase45(b('AB')), 'BB8');
  assert.equal(toBase45(b('Hello!!')), '%69 VD92EX0');
  assert.equal(toBase45(b('base-45')), 'UJCLQE7W581');
  assert.equal(new TextDecoder().decode(fromBase45('QED8WEX0')), 'ietf!');
  assert.throws(() => fromBase45('GGW')); // more than two bytes hold
  assert.throws(() => fromBase45('abc'));
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  assert.deepEqual([...fromBase45(toBase45(all))], [...all]);
});

test('a code brings back the words, with a meaning only where a dictionary needs one', async () => {
  const words = [word('exigir'), word('hincha', 'noun'), word('te marco más tarde', 'phrase', { lemmaId: null, lemma: '', meaning: 'I’ll call you later' }), word('hinchas', 'noun', { lemma: 'hincha', meaning: 'fans' })];
  const codes = await packWords(words, opts);
  assert.equal(codes.length, 1);
  assert.match(codes[0].text, /^LL1:[0-9A-Z $%*+\-./:]+$/); // what a QR code packs tightest
  const got = await unpackCode(codes[0].text);
  assert.deepEqual(got, {
    lang: 'es',
    name: 'Found words',
    part: 1,
    parts: 1,
    words: [
      { text: 'exigir', pos: 'verb', meaning: '' },
      { text: 'hincha', pos: 'noun', meaning: '' },
      { text: 'te marco más tarde', pos: 'phrase', meaning: 'I’ll call you later' },
      { text: 'hinchas', pos: 'noun', meaning: 'fans' },
    ],
  });
});

test('nothing about you is in a code or in the file', async () => {
  const [c] = await packWords([word('exigir')], opts);
  const { words } = await unpackCode(c.text);
  assert.deepEqual(Object.keys(words[0]), ['text', 'pos', 'meaning']);
  const csv = shareCsv([word('exigir')]);
  assert.equal(/secret|2026/.test(csv), false);
  assert.equal(readVocab(csv).items[0].text, 'exigir');
  assert.equal(readVocab(csv).items[0].meaning, 'my own meaning');
});

test('about 50 words to a code; longer lists take several, each on its own', async () => {
  const list = Array.from({ length: 120 }, (_, i) => word(`palabrita${i}`, 'noun'));
  const codes = await packWords(list, opts);
  assert.equal(codes.length, 4);
  assert.ok(codes.every((c) => c.text.length < 700), codes.map((c) => c.text.length).join());
  const back = [];
  for (const c of codes) {
    const u = await unpackCode(c.text);
    assert.equal(u.parts, 4);
    back.push(...u.words.map((w) => w.text));
  }
  assert.deepEqual(back, list.map((w) => w.text));
  assert.deepEqual(await packWords([], opts), []);
});

test('codes from anywhere: refused with a reason, never trusted', async () => {
  await assert.rejects(unpackCode('https://example.com'), /not one with La Langua words/);
  await assert.rejects(unpackCode('LL2:ABC'), /newer La Langua/);
  await assert.rejects(unpackCode('LL1:abc'), /couldn’t be read/);
  await assert.rejects(unpackCode(`LL1:${'A'.repeat(9000)}`), /couldn’t be read/);
  const [c] = await packWords([word('exigir'), word('topar')], opts);
  const cut = c.text.slice(0, -6);
  await assert.rejects(unpackCode(cut), /couldn’t be read/);
  // one letter different, anywhere: refused, not a wrong word
  for (let i = PREFIX.length; i < c.text.length; i++) {
    await assert.rejects(unpackCode(c.text.slice(0, i) + (c.text[i] === 'A' ? 'B' : 'A') + c.text.slice(i + 1)), /couldn’t be read/, `letter ${i}`);
  }
  // a few bytes that unpack to megabytes
  const bomb = deflateSync(Buffer.alloc(4_000_000, 97));
  await assert.rejects(unpackCode(PREFIX + toBase45(Uint8Array.from([1, ...bomb.subarray(0, 2000)]))), /couldn’t be read/);
  const of = (s) => PREFIX + toBase45(Uint8Array.from([1, ...deflateSync(Buffer.from(s))]));
  await assert.rejects(unpackCode(of('es\t1/1\tx')), /no words/);
  // odd contents come out tame: no control characters, no doubles, cut to size
  const u = await unpackCode(of(`es\t9999/1\t${'n'.repeat(200)}\nho\u0000la\u202e\tv\nHola\nhola\n${'x'.repeat(500)}\tn\t${'y'.repeat(900)}`));
  assert.equal(u.part, 1);
  assert.equal(u.name.length, 60);
  assert.deepEqual(u.words.map((w) => w.text.length), [5, 4, 120]);
  assert.equal(u.words[2].meaning.length, 200);
  assert.equal(/\p{C}/u.test(JSON.stringify(u.words.map((w) => w.text))), false);
  assert.equal(isCode(c.text) && !isCode('hola'), true);
});
