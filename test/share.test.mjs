// SPDX-License-Identifier: GPL-3.0-only
// Sharing words as QR codes: what's in a code, what's not, whole lists in one, and codes that
// aren't ours.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { packWords, packWhole, unpackCode, toBase45, fromBase45, shareCsv, isCode, PREFIX, PREFIX2, PER_CODE2 } from '../src/core/share.js';
import { Places, packPlaces, unpackPlaces } from '../src/core/places.js';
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
  await assert.rejects(unpackCode('LL3:ABC'), /newer La Langua/);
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

// ---- whole lists (LL2) ----------------------------------------------------------------------------

const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** A made-up dictionary's places: total entries, one in six ranked, most used first. */
function places(total = 112566, seed = 5) {
  const rnd = rng(seed);
  const ranked = Array.from({ length: Math.floor(total / 6) }, (_, i) => i * 6 + 1 + Math.floor(rnd() * 6));
  for (let i = ranked.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [ranked[i], ranked[j]] = [ranked[j], ranked[i]];
  }
  return new Places(total, ranked, ['casa', 'pagar']);
}
/** n words as people keep them: most of them often used, some rare. */
function kept(P, n, seed = 9) {
  const rnd = rng(seed);
  const ids = new Set();
  while (ids.size < n) {
    const r = rnd();
    ids.add(P.id(Math.floor(rnd() * (r < 0.6 ? 3000 : r < 0.9 ? 12000 : P.total))));
  }
  return [...ids].map((id) => word(`w${id}`, 'noun', { lemmaId: id, lemma: `w${id}` }));
}

test('every word has a place in the dictionary, and back', () => {
  const P = places(5000);
  const seen = new Set();
  for (let id = 1; id <= 5000; id++) {
    const p = P.of(id);
    assert.ok(p >= 0 && p < 5000);
    assert.equal(P.id(p), id);
    seen.add(p);
  }
  assert.equal(seen.size, 5000);
  assert.equal(P.of(P.ranked[0]), 0); // the most used word first
  for (const odd of [0, -1, 5001, 1.5, null, undefined]) assert.equal(P.of(odd), -1);
  for (const odd of [-1, 5000, 2.5]) assert.equal(P.id(odd), 0);
  // steps short and long, the first and the last place
  for (const list of [[], [0], [112565], [0, 1, 2, 3, 112565], [7, 60000, 60001, 112000]]) assert.deepEqual(unpackPlaces(packPlaces(list), list.length), list);
  assert.throws(() => unpackPlaces(packPlaces([5, 900]), 40));
});

test('a whole list in one code: 2,000 words, all there on the other phone', async () => {
  const P = places();
  for (const n of [1, 60, 300, 2000]) {
    const words = kept(P, n);
    const codes = await packWhole(words, { ...opts, places: P });
    assert.equal(codes.length, 1, `${n} words`);
    assert.match(codes[0].text, /^LL2:[0-9A-Z $%*+\-./:]+$/);
    assert.ok(codes[0].bytes <= PER_CODE2);
    assert.equal(codes[0].words, n);
    const u = await unpackCode(codes[0].text, { places: P });
    assert.deepEqual([u.lang, u.name, u.part, u.parts], ['es', 'Found words', 1, 1]);
    assert.deepEqual(u.words.map((w) => w.lemmaId).sort((a, b) => a - b), words.map((w) => w.lemmaId).sort((a, b) => a - b));
  }
  assert.deepEqual(await packWhole([], { ...opts, places: P }), []);
});

test('phrases and your own words travel with their meaning; more than fit take another code', async () => {
  const P = places();
  const phrase = (i) => word(`te marco más tarde ${i}`, 'phrase', { lemmaId: null, lemma: '', meaning: `I’ll call you later, number ${i}` });
  // a form kept as itself: linked to its verb, but not the verb
  const digo = word('digo', 'verb', { lemmaId: 40, lemma: 'decir', meaning: 'I say' });
  const list = [...kept(P, 200), ...Array.from({ length: 30 }, (_, i) => phrase(i)), digo, digo];
  const [c, ...more] = await packWhole(list, { ...opts, places: P });
  assert.equal(more.length, 0);
  const u = await unpackCode(c.text, { places: P });
  assert.equal(u.words.length, 231);
  assert.deepEqual(u.words.find((w) => w.text === 'digo'), { text: 'digo', pos: 'verb', meaning: 'I say' });
  assert.equal(u.words.filter((w) => w.pos === 'phrase').length, 30);
  assert.equal(/secret|2026-/.test(JSON.stringify(u)), false);
  // every code of a longer list stands on its own
  const rnd = rng(3);
  const odd = Array.from({ length: 260 }, () => word(Math.floor(rnd() * 1e9).toString(36), 'phrase', { lemmaId: null, lemma: '', meaning: Math.floor(rnd() * 1e9).toString(36) }));
  const codes = await packWhole([...kept(P, 100), ...odd], { ...opts, places: P });
  assert.ok(codes.length > 1 && codes.length < 8, `${codes.length} codes`);
  const back = [];
  for (const x of codes.reverse()) {
    const v = await unpackCode(x.text, { places: P });
    assert.equal(v.parts, codes.length);
    back.push(...v.words);
  }
  assert.equal(back.length, 360);
});

test('whole-list codes from anywhere: damaged or from another dictionary, refused with a reason', async () => {
  const P = places();
  const [c] = await packWhole(kept(P, 12), { ...opts, places: P });
  // another version's dictionary, or none: said so, never other words
  await assert.rejects(unpackCode(c.text, { places: places(112570) }), /different version of La Langua/);
  await assert.rejects(unpackCode(c.text), /different version of La Langua/);
  // one letter different, anywhere: refused
  for (let i = PREFIX2.length; i < c.text.length; i++) {
    await assert.rejects(unpackCode(c.text.slice(0, i) + (c.text[i] === 'A' ? 'B' : 'A') + c.text.slice(i + 1), { places: P }), /couldn’t be read|different version/, `letter ${i}`);
  }
  await assert.rejects(unpackCode(c.text.slice(0, -5), { places: P }), /couldn’t be read/);
  await assert.rejects(unpackCode('LL2:ABC', { places: P }), /couldn’t be read/);
  await assert.rejects(unpackCode(`LL2:${'A'.repeat(9000)}`, { places: P }), /couldn’t be read/);
  // the small kind still reads the same with a dictionary at hand
  const [s] = await packWords([word('exigir')], opts);
  assert.equal((await unpackCode(s.text, { places: P })).words[0].text, 'exigir');
});
