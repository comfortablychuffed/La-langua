// SPDX-License-Identifier: GPL-3.0-only
//
// A literal, word-for-word reading of a sentence or phrase: "Tengo 5 años" -> "I have 5 years".
// Each word is looked up (any form: pagará is pagar, future), its first everyday meaning is
// bent to the form (will pay), and the little words come from the language's own table, read
// by the words around them ("la" before a verb is "her"). It's a reading aid, not a translation.

import { verbPhrase, plural } from './english.js';
import { cleanGloss } from './dict.js';

const MAX_WORDS = 40;

/** Words, numbers, punctuation and spaces, in order: [{text, kind, start}]. */
export function tokenize(text) {
  const out = [];
  const re = /([\p{L}][\p{L}'’-]*)|(\d+(?:[.,:]\d+)*)|(\s+)|([^\s\p{L}\d]+)/gu;
  let m;
  while ((m = re.exec(text))) {
    const kind = m[1] ? 'word' : m[2] ? 'num' : m[3] ? 'space' : 'punct';
    let t = m[0];
    if (kind === 'word') t = t.replace(/['’-]+$/u, '');
    out.push({ text: t, kind, start: m.index });
  }
  return out;
}

// little English words (the ones that are Spanish words too don't tell anything)
const ENGLISH = new Set('the of and to is in you that it for on are with this be have has not your my was were at we i he she they what do does did will would can could if or from by an but all so up out about get go when how why who where there his her our their been just like now know want need'.split(' '));

/**
 * Is this English rather than the language being learned? By its little words, and when it's been
 * read word by word (gloss: from literalGloss), by how many of its words the dictionary knows.
 */
export function seemsEnglish(lang, text, gloss = null) {
  if (/[^\x00-\x7f‘’“”–—…]/.test(text)) return false;
  const words = tokenize(text).filter((t) => t.kind === 'word').map((t) => t.text.toLowerCase().replace(/’/g, "'"));
  if (!words.length) return false;
  const F = lang.FUNCTION_GLOSS || {};
  const en = words.filter((w) => (ENGLISH.has(w) && !F[w]) || /^(i|you|he|she|it|we|they|that|there|what|let)'(ll|re|ve|d|m|s)$|n't$/.test(w)).length;
  const es = words.filter((w) => F[w] && !ENGLISH.has(w)).length;
  if (en !== es) return en > es;
  const read = gloss ? gloss.tokens.filter((t) => t.kind === 'word') : [];
  return read.length > 0 && read.filter((t) => t.gloss === '?').length >= read.length * 0.4;
}

/** The meaning to read a word by: its first everyday sense, first phrase, without grammar notes. */
export function readingOf(lemma, { reflexive = false } = {}) {
  const senses = lemma?.senses || [];
  const plain = (s) => !/\b(obsolete|archaic|rare|dated)\b/i.test(s.q || '');
  // only reflexive ("reflexive"), or usable either way ("intransitive, also reflexive")
  const onlyRefl = (s) => /(^|[,;]\s*)(reflexive|pronominal)\b/i.test(s.q || '') && !/\balso\s+(reflexive|pronominal)/i.test(s.q || '');
  const anyRefl = (s) => /\b(reflexive|pronominal)\b/i.test(s.q || '');
  const fits = (s) => lemma.pos !== 'verb' || (reflexive ? anyRefl(s) : !onlyRefl(s));
  const pick = senses.find((s) => plain(s) && fits(s)) || senses.find(plain) || senses[0];
  if (!pick) return '';
  // 'translated as "to like", but ...': the translation
  const quoted = /translated as "([^"]+)"/i.exec(pick.gloss || '');
  let g = (quoted ? quoted[1] : cleanGloss(pick.gloss)).replace(/\([^)]*\)/g, ' ');
  g = g.split(/[;,]/)[0].replace(/\s+/g, ' ').trim();
  if (lemma.pos !== 'verb') g = g.replace(/^(a|an|the)\s+/i, '');
  // a long meaning reads badly between words: its first few words
  const words = g.split(' ');
  return words.length > 4 ? words.slice(0, 4).join(' ') : g;
}

/**
 * The word-for-word reading of text. dict: the Dictionary; lang: the language module.
 * Returns {tokens: [{text, kind, gloss, lemma, pos}], line}. cache: a Map kept between calls.
 */
export async function literalGloss(dict, lang, text, { cache = new Map(), own = null } = {}) {
  const tokens = tokenize(String(text || '').trim()).filter((t) => t.kind !== 'space');
  const words = tokens.filter((t) => t.kind === 'word').slice(0, MAX_WORDS);
  for (const t of tokens) t.norm = t.kind === 'word' ? t.text.toLowerCase() : t.text;

  // 1. phrases read as one ("lo que", "a pesar de")
  const P = lang.PHRASE_GLOSS || {};
  for (let i = 0; i < words.length; i++) {
    for (const n of [3, 2]) {
      const span = words.slice(i, i + n);
      if (span.length < n) continue;
      const key = span.map((w) => w.norm).join(' ');
      if (!P[key]) continue;
      span[0].gloss = P[key];
      span[0].phrase = key;
      for (const w of span.slice(1)) {
        w.gloss = '';
        w.inPhrase = true;
      }
      i += n - 1;
      break;
    }
  }

  // 2. look the other words up (once each)
  const F = lang.FUNCTION_GLOSS || {};
  const cached = (key, fn) => {
    if (!cache.has(key)) cache.set(key, fn().catch(() => null));
    return cache.get(key);
  };
  const look = (norm) => cached(norm, () => dict.lookup(norm, { limit: 3 }).then((r) => r.results));
  await Promise.all(words.filter((w) => w.gloss === undefined && !F[w.norm]).map(async (w) => (w.hits = (await look(w.norm)) || [])));
  // after "el", "una", "mi"...: a noun or adjective rather than a verb form (el pago, not pago)
  const D = lang.DETERMINERS || new Set();
  words.forEach((w, i) => {
    if (!w.hits) return;
    const prev = words[i - 1];
    const after = prev && D.has(prev.norm);
    w.hit = (after && w.hits.find((h) => h.lemma.pos === 'noun' || h.lemma.pos === 'adj')) || w.hits[0] || null;
  });

  // a verb with its own pronoun before it: "nos fuimos" is irse (we left), not ser
  const REFL = lang.REFLEXIVE_PRONOUNS || [];
  await Promise.all(
    words.map(async (w, i) => {
      const next = words[i + 1];
      if (!REFL.includes(w.norm) || w.gloss !== undefined || !next?.hit || next.hit.lemma.pos !== 'verb') return;
      const r = await cached(`${w.norm} ${next.norm}`, () => dict.lookupPhrase(`${w.norm} ${next.norm}`, { limit: 3 }));
      const first = r?.results?.[0];
      if (first && first.lemma.pos === 'verb' && (first.reflexive || /se$/.test(first.lemma.word))) {
        next.hit = { ...first, reflexive: true };
        w.gloss = '';
        w.absorbed = true;
      }
    }),
  );

  const verbSlot = (w) => {
    const h = w?.hit;
    if (!h || h.lemma.pos !== 'verb') return null;
    if (h.kind === 'verb' && h.slots?.length) {
      // "era" is yo or él/ella: the reading without "I" fits both
      const [t, p] = h.slots[0].split('.');
      if (p === '1s' && h.slots.includes(`${t}.3s`)) return `${t}.3s`;
      return h.slots[0];
    }
    return h.kind === 'word' ? 'inf' : null;
  };
  const info = (x) => x && { norm: x.norm, verb: !!verbSlot(x), pos: x.hit?.lemma.pos || '', lemma: x.hit?.lemma.word || '' };

  // 3. the little words, read by the words around them
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.gloss !== undefined || !F[w.norm]) continue;
    const before = words.slice(Math.max(0, i - 3), i).map((x) => x.norm);
    w.gloss = lang.pickReading ? lang.pickReading(w.norm, F[w.norm], { next: info(words[i + 1]), prev: info(words[i - 1]), before }) : F[w.norm].split('|')[0];
  }

  // 4. the other words: the meaning (yours, if you keep the word), bent to the form
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.gloss !== undefined) continue;
    const h = w.hit;
    if (!h) {
      // not in the dictionary: a name stays as it is
      w.gloss = /^\p{Lu}/u.test(w.text) ? w.text : '?';
      continue;
    }
    w.lemma = h.lemma.word;
    w.pos = h.lemma.pos;
    const reflexive = !!h.reflexive || (h.clitics || []).includes('se');
    const mine = own ? first(own(h.lemma.id)) : '';
    const meaning = mine || readingOf(h.lemma, { reflexive });
    const slot = verbSlot(w);
    if (slot) {
      const { tense, person } = lang.englishSlot(slot);
      const prev = words[i - 1];
      const said = !!prev && !!lang.SUBJECT_PRONOUNS?.has(prev.norm);
      const base = `to ${meaning.replace(/^to /, '')}`;
      let g = verbPhrase(base, { tense, person, pronoun: !said });
      if (tense === 'infinitive' && prev) {
        // "a comer", "tengo que comer": to eat; "sin comer": without eating
        if (prev.gloss === 'to') prev.gloss = '';
        else if (/\sto$/.test(prev.gloss || '')) g = g.replace(/^to /, ''); // "puedes prestar": you are able to lend
        else if (lang.BEFORE_INFINITIVE?.[prev.phrase || prev.norm] === 'ing') g = verbPhrase(base, { tense: 'gerund' });
      }
      const clitics = (h.clitics || []).map((c) => lang.CLITIC_GLOSS?.[c] || c);
      w.gloss = [g, ...clitics].join(' ');
    } else if (h.lemma.pos === 'noun' && /plural/.test(h.describe || '')) {
      w.gloss = plural(meaning);
    } else {
      w.gloss = meaning;
    }
  }
  for (const t of tokens) if (t.kind === 'num') t.gloss = t.text;

  const line = tokens
    .filter((t) => t.kind !== 'word' || t.gloss)
    .map((t) => (t.kind === 'punct' ? t.text : t.gloss))
    .join(' ')
    .replace(/\s+([.,;:!?)»”])/g, '$1')
    .replace(/([(«“])\s+/g, '$1')
    .replace(/[¿¡]\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    tokens: tokens.map((t) => ({ text: t.text, kind: t.kind, gloss: t.gloss ?? (t.kind === 'punct' ? '' : t.text), lemma: t.lemma || '', pos: t.pos || '', joined: !!(t.inPhrase || t.absorbed) })),
    line,
  };
}

/** The first phrase of a meaning you typed ("bill; check" -> "bill"). */
function first(meaning) {
  return String(meaning || '')
    .split(/[;,/]/)[0]
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^(a|an|the)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}
