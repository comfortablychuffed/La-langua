// SPDX-License-Identifier: GPL-3.0-only
//
// Sharing words as a QR code. The code holds the words themselves: a list's name, and for each
// word its text and part of speech. The other phone's dictionary fills in the rest (meaning,
// examples, forms); words the dictionary doesn't have (phrases, slang) bring their meaning along.
// Nothing about you or your practice is in it: no progress, notes, reminders, look-ups or dates.
//
// What's in a code: "LL1:" and then base 45 text (letters, digits and a few signs: what QR codes
// pack tightest, and every reader gives back unchanged) of one byte (1: this format) and the
// words as lines, packed with zlib (whose checksum tells a damaged code from a good one):
//   es <tab> 1/2 <tab> List name
//   pagar <tab> v
//   te marco más tarde <tab> p <tab> I'll call you later
// Each code stands on its own; a longer list becomes several, to scan in any order.
//
// A code can come from anyone, so reading one checks everything: sizes are capped (also after
// unpacking), control characters dropped, and nothing is added without being shown first.

import { toCsv, COLUMNS } from './csv.js';

export const PREFIX = 'LL1:';
/** Bytes of words per code: about 50 single words, a code a phone reads easily off a screen. */
export const PER_CODE = 560;
const MAX_CODE = 4400; // more than any QR code holds
const MAX_BYTES = 16 * 1024; // unpacked
const MAX_WORDS = 300;
const MAX_TEXT = 120;
const MAX_MEANING = 200;

const POS = { verb: 'v', noun: 'n', adj: 'a', adv: 'd', phrase: 'p', interj: 'i', prep: 'r', pron: 'o', conj: 'c', num: 'm', det: 't', name: 's', art: 'l', contraction: 'k', proverb: 'b' };
const FROM_POS = Object.fromEntries(Object.entries(POS).map(([k, v]) => [v, k]));
const B45 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

export function toBase45(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 2) {
    let n = i + 1 < bytes.length ? bytes[i] * 256 + bytes[i + 1] : bytes[i];
    for (let k = i + 1 < bytes.length ? 3 : 2; k > 0; k--) {
      out += B45[n % 45];
      n = Math.floor(n / 45);
    }
  }
  return out;
}

export function fromBase45(text) {
  if (text.length % 3 === 1) throw new Error('cut short');
  const out = [];
  for (let i = 0; i < text.length; i += 3) {
    const d = [...text.slice(i, i + 3)].map((c) => B45.indexOf(c));
    if (d.includes(-1)) throw new Error('not base 45');
    const n = d[0] + d[1] * 45 + (d[2] ?? 0) * 2025;
    if (d.length === 3) {
      if (n > 65535) throw new Error('not base 45');
      out.push(n >> 8, n & 255);
    } else {
      if (n > 255) throw new Error('not base 45');
      out.push(n);
    }
  }
  return Uint8Array.from(out);
}

/** Runs bytes through a (De)CompressionStream; stops when more than max come out. */
async function pump(bytes, stream, max = Infinity) {
  const w = stream.writable.getWriter();
  // a damaged code fails here; the reader below reports it
  w.write(bytes).catch(() => {});
  w.close().catch(() => {});
  const r = stream.readable.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      r.cancel().catch(() => {});
      throw new Error('too big');
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** One line's worth of text: no tabs, line breaks or other control characters. */
function clean(s, max) {
  return String(s ?? '')
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** What a word sends: its text and part of speech; its meaning when a dictionary won't know it. */
function lineFor(w, fold) {
  const text = clean(w.text, MAX_TEXT);
  if (!text) return '';
  const known = w.lemmaId != null && fold(w.text) === fold(w.lemma || '');
  const meaning = known ? '' : clean(w.meaning, MAX_MEANING);
  return [text, POS[w.pos] || '', ...(meaning ? [meaning] : [])].join('\t');
}

/**
 * Words -> codes: [{text (what the QR code says), words: how many, part, parts}].
 * opts: {name: the list's name, lang, fold}.
 */
export async function packWords(words, { name = '', lang = 'es', fold = (s) => String(s).toLowerCase() } = {}) {
  const enc = new TextEncoder();
  const lines = words.map((w) => lineFor(w, fold)).filter(Boolean);
  const groups = [];
  let size = 0;
  for (const l of lines) {
    const n = enc.encode(l).length + 1;
    if (!groups.length || size + n > PER_CODE) {
      groups.push([]);
      size = 0;
    }
    groups[groups.length - 1].push(l);
    size += n;
  }
  const out = [];
  for (let i = 0; i < groups.length; i++) {
    const head = [lang, `${i + 1}/${groups.length}`, clean(name, 60)].join('\t');
    const plain = enc.encode([head, ...groups[i]].join('\n'));
    const small = await pump(plain, new CompressionStream('deflate'));
    const bytes = new Uint8Array(small.length + 1);
    bytes[0] = 1;
    bytes.set(small, 1);
    out.push({ text: PREFIX + toBase45(bytes), words: groups[i].length, part: i + 1, parts: groups.length });
  }
  return out;
}

export function isCode(text) {
  return String(text || '').startsWith(PREFIX);
}

/**
 * What a code says: {lang, name, part, parts, words: [{text, pos, meaning}]}. Throws an error
 * with a message to show when it's not one of ours, or damaged.
 */
export async function unpackCode(text) {
  const t = String(text || '');
  if (!t.startsWith(PREFIX)) {
    throw new Error(/^LL\d+:/.test(t) ? 'This code comes from a newer La Langua. Update the app to read it.' : 'That’s a QR code, but not one with La Langua words.');
  }
  let plain;
  try {
    if (t.length > MAX_CODE) throw new Error('too long');
    const bytes = fromBase45(t.slice(PREFIX.length));
    if (bytes[0] !== 1) throw new Error('unknown format');
    plain = new TextDecoder('utf-8', { fatal: true }).decode(await pump(bytes.subarray(1), new DecompressionStream('deflate'), MAX_BYTES));
  } catch {
    throw new Error('That code couldn’t be read. Try another photo of it.');
  }
  const [head, ...lines] = plain.split('\n');
  const [lang, count = '', name = ''] = head.split('\t');
  const m = /^(\d{1,3})\/(\d{1,3})$/.exec(count);
  const words = [];
  const seen = new Set();
  for (const l of lines.slice(0, MAX_WORDS)) {
    const [tx, p = '', mean = ''] = l.split('\t');
    const word = { text: clean(tx, MAX_TEXT), pos: FROM_POS[p] || '', meaning: clean(mean, MAX_MEANING) };
    const key = `${word.text.toLowerCase()}|${word.pos}`;
    if (!word.text || seen.has(key)) continue;
    seen.add(key);
    words.push(word);
  }
  if (!words.length || !/^[a-z]{2,3}$/.test(lang || '')) throw new Error('There are no words in that code.');
  return { lang, name: clean(name, 60), part: m ? Number(m[1]) : 1, parts: m ? Number(m[2]) : 1, words };
}

/**
 * The same words as a CSV file, for lists too long for codes or someone who isn't there: the
 * vocabulary files' columns, with your notes, categories and dates left empty.
 */
export function shareCsv(words) {
  return toCsv([COLUMNS, ...words.map((w) => ['', w.text, w.meaning || '', w.literal || '', w.alsoUsedAs || '', w.posLabel || w.pos || '', '', ''])]);
}

/**
 * The dictionary's entry for a shared word: the word itself (not a form of another), with its
 * part of speech when there's more than one. Returns {result, entry} or null.
 */
export async function findShared(dict, lang, word) {
  if (/\s/.test(word.text) && word.pos !== 'verb') {
    const r = await dict.find(word.text, { limit: 3 });
    const hit = r.results.find((x) => x.kind === 'word');
    return hit ? { result: hit, entry: await dict.entry(hit.lemma.id) } : null;
  }
  const r = await dict.find(word.text, { limit: 8 });
  const same = r.results.filter((x) => lang.fold(x.lemma.word) === lang.fold(word.text));
  const hit = (word.pos && same.find((x) => x.lemma.pos === word.pos)) || same[0];
  return hit ? { result: hit, entry: await dict.entry(hit.lemma.id) } : null;
}
