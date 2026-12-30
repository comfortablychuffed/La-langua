// SPDX-License-Identifier: GPL-3.0-only
//
// Sharing words as a QR code. A code holds the words themselves and a list's name; the other
// phone's dictionary fills in the rest (meaning, examples, forms). Words the dictionary doesn't
// have (phrases, slang) bring their meaning along. Nothing about you or your practice is in it:
// no progress, notes, reminders, look-ups or dates.
//
// Two formats, both base 45 text (letters, digits and a few signs: what QR codes pack tightest,
// and every reader gives back unchanged) after a prefix:
//
// "LL1:" for up to about 50 words; any La Langua from 0.4.0 on reads it. One byte (1: this
// format) and the words as lines, packed with zlib (whose checksum tells a damaged code):
//   es <tab> 1/2 <tab> List name
//   pagar <tab> v
//   te marco más tarde <tab> p <tab> I'll call you later
//
// "LL2:" for a whole list, some 2,000 words in a code (0.5.0 on). Words are places in the
// dictionary (places.js), so both phones need the same one; the code carries its mark:
//   2, mark (4 bytes), checksum of the rest (4), part, parts, how many places, their bytes,
//   the places packed, then zlib: "es <tab> List name" and lines for the other words
//
// Each code stands on its own; a longer list becomes several, to scan in any order.
//
// A code can come from anyone, so reading one checks everything: sizes are capped (also after
// unpacking), control characters dropped, and nothing is added without being shown first.

import { toCsv, COLUMNS } from './csv.js';
import { packPlaces, unpackPlaces } from './places.js';

export const PREFIX = 'LL1:';
export const PREFIX2 = 'LL2:';
/** Bytes of words per code: about 50 single words, a code a phone reads easily off a screen. */
export const PER_CODE = 560;
/** Bytes in one code of a whole list: as much as a photo of a phone's screen shows clearly. */
export const PER_CODE2 = 1130;
const MAX_CODE = 4400; // more than any QR code holds
const MAX_BYTES = 16 * 1024; // unpacked
const MAX_WORDS = 300;
const MAX_PLACES = 20000;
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

function crc32(bytes) {
  let c = -1;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
const four = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const readFour = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const number = (n) => (n < 128 ? [n] : [(n & 127) | 128, ...number(n >>> 7)]);

/**
 * A whole list -> codes, as few as hold it (one, for most): like packWords, with words the
 * dictionary has as their places in it. opts: {name, lang, fold, places: Dictionary.places()}.
 */
export async function packWhole(words, { name = '', lang = 'es', fold = (s) => String(s).toLowerCase(), places } = {}) {
  const at = new Set();
  const lines = [];
  for (const w of words) {
    const known = w.lemmaId != null && fold(w.text) === fold(w.lemma || '');
    const p = known ? places.of(w.lemmaId) : -1;
    if (p >= 0) at.add(p);
    else {
      const l = lineFor(w, fold);
      if (l && !lines.includes(l)) lines.push(l);
    }
  }
  const sorted = [...at].sort((a, b) => a - b);
  if (!sorted.length && !lines.length) return [];
  const enc = new TextEncoder();
  const share = (list, i, n) => list.slice(Math.floor((i * list.length) / n), Math.floor(((i + 1) * list.length) / n));
  for (let n = 1; ; n++) {
    const codes = [];
    for (let i = 0; i < n; i++) {
      const mine = share(sorted, i, n);
      const other = share(lines, i, n);
      const packed = packPlaces(mine);
      const small = await pump(enc.encode([[lang, clean(name, 60)].join('\t'), ...other].join('\n')), new CompressionStream('deflate'));
      const rest = Uint8Array.from([i + 1, n, ...number(mine.length), ...number(packed.length), ...packed, ...small]);
      const bytes = Uint8Array.from([2, ...four(places.mark), ...four(crc32(rest)), ...rest]);
      codes.push({ bytes: bytes.length, text: PREFIX2 + toBase45(bytes), words: mine.length + other.length, part: i + 1, parts: n });
    }
    if (n >= 200 || codes.every((c) => c.bytes <= PER_CODE2)) return codes.filter((c) => c.words);
  }
}

export function isCode(text) {
  return /^LL[12]:/.test(String(text || ''));
}

/** One line of a code -> {text, pos, meaning}. */
function wordFrom(line) {
  const [tx, p = '', mean = ''] = line.split('\t');
  return { text: clean(tx, MAX_TEXT), pos: FROM_POS[p] || '', meaning: clean(mean, MAX_MEANING) };
}

/** Lines -> words, each once. */
function wordsFrom(lines) {
  const words = [];
  const seen = new Set();
  for (const l of lines.slice(0, MAX_WORDS)) {
    const word = wordFrom(l);
    const key = `${word.text.toLowerCase()}|${word.pos}`;
    if (!word.text || seen.has(key)) continue;
    seen.add(key);
    words.push(word);
  }
  return words;
}

/**
 * What a code says: {lang, name, part, parts, words: [{text, pos, meaning}]}; words that came as
 * places in the dictionary are {lemmaId}. places: Dictionary.places(). Throws an error with a
 * message to show when it's not one of ours, damaged, or from another dictionary.
 */
export async function unpackCode(text, { places = null } = {}) {
  const t = String(text || '');
  if (!isCode(t)) {
    throw new Error(/^LL\d+:/.test(t) ? 'This code comes from a newer La Langua. Update the app to read it.' : 'That’s a QR code, but not one with La Langua words.');
  }
  const whole = t.startsWith(PREFIX2);
  let plain;
  let ids = [];
  let part = 1;
  let parts = 1;
  let other = false;
  try {
    if (t.length > MAX_CODE) throw new Error('too long');
    const bytes = fromBase45(t.slice(PREFIX.length));
    if (bytes[0] !== (whole ? 2 : 1)) throw new Error('unknown format');
    let packed = bytes.subarray(1);
    if (whole) {
      const rest = bytes.subarray(9);
      if (rest.length < 6 || readFour(bytes, 5) !== crc32(rest)) throw new Error('damaged');
      let i = 2;
      const read = () => {
        let v = 0;
        for (let s = 0; s < 28; s += 7) {
          const b = rest[i++];
          v |= (b & 127) << s;
          if (!(b & 128)) return v;
        }
        throw new Error('too long');
      };
      [part, parts] = rest;
      const count = read();
      const size = read();
      if (count > MAX_PLACES || i + size > rest.length) throw new Error('too long');
      other = count > 0 && (!places || readFour(bytes, 1) !== places.mark);
      if (count && !other) {
        ids = unpackPlaces(rest.subarray(i, i + size), count).map((p) => places.id(p));
        if (ids.includes(0)) throw new Error('no such word');
      }
      packed = rest.subarray(i + size);
    }
    plain = new TextDecoder('utf-8', { fatal: true }).decode(await pump(packed, new DecompressionStream('deflate'), MAX_BYTES));
  } catch {
    throw new Error('That code couldn’t be read. Try another photo of it.');
  }
  if (other) throw new Error('That code was made with a different version of La Langua. Update the app on both phones, or have them show the smaller codes.');
  const [head, ...lines] = plain.split('\n');
  const [lang, ...more] = head.split('\t');
  const [name = ''] = more.slice(-1);
  const m = whole ? null : /^(\d{1,3})\/(\d{1,3})$/.exec(more[0] || '');
  const words = [...ids.map((id) => ({ lemmaId: id })), ...wordsFrom(lines)];
  if (!words.length || !/^[a-z]{2,3}$/.test(lang || '')) throw new Error('There are no words in that code.');
  return { lang, name: clean(whole || more.length > 1 ? name : '', 60), part: m ? Number(m[1]) : part, parts: m ? Number(m[2]) : parts, words };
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
