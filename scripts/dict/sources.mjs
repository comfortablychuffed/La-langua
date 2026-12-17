// SPDX-License-Identifier: GPL-3.0-only
//
// Readers for the dictionary's sources, all from github.com/doozan/spanish_data (built from
// Wiktionary and Tatoeba):
//   es-en.data       Spanish-English Wiktionary entries
//   es_allforms.csv  every form of every word, with its base word
//   frequency.csv    how often each word is used (film and TV subtitles)
//   sentences.tsv    English/Spanish sentence pairs from Tatoeba, words tagged with base words

import { createReadStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

/** Reads a text file line by line without loading it whole. */
export async function* lines(path) {
  const rl = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) yield line;
}

/**
 * es-en.data: entries separated by "_____", each a headword then "pos:" blocks:
 *   pos: v
 *     meta: {{es-verb|<ie>}} {{es-conj|<ie>}}
 *     g: m
 *     etymology: ...
 *     usage: ...
 *     gloss: to think, ponder
 *       q: also reflexive
 *       syn: reflexionar; meditar
 * Returns [{word, pos, meta, g, etymology, usage, senses: [{gloss, q, syn}]}], one per pos block.
 */
export function parseWiktionary(path) {
  const text = readFileSync(path, 'utf8');
  const out = [];
  for (const chunk of text.split(/^_____\n/m)) {
    const rows = chunk.split('\n');
    const word = rows[0];
    if (!word) continue;
    let block = null;
    let sense = null;
    for (let i = 1; i < rows.length; i++) {
      const line = rows[i];
      if (!line.trim()) continue;
      const m = /^( *)([_a-z]+): ?(.*)$/.exec(line);
      if (!m) continue;
      const depth = m[1].length;
      const key = m[2];
      const value = m[3];
      if (key === 'pos' && depth === 0) {
        block = { word, pos: value.trim(), meta: '', g: '', etymology: '', usage: '', senses: [] };
        out.push(block);
        sense = null;
        continue;
      }
      if (!block) continue;
      if (depth === 2) {
        if (key === 'gloss') {
          sense = { gloss: value, q: '', syn: '', sub: [] };
          block.senses.push(sense);
        } else if (key === 'meta' || key === 'g' || key === 'etymology' || key === 'usage') {
          block[key] = value;
          sense = null;
        }
      } else if (depth >= 4 && sense) {
        if (key === 'q') sense.q = value;
        else if (key === 'syn') sense.syn = value;
        else if (key === '_gloss' || key === '__gloss') sense.sub.push(value);
      }
    }
  }
  return out;
}

/** The {{es-conj...}} template of a verb block, or null when Wiktionary gives no table. */
export function conjSpec(meta) {
  const m = /\{\{es-conj[^}]*\}\}/.exec(meta || '');
  return m ? m[0] : null;
}

/**
 * es_allforms.csv: "form,pos,lemma[,lemma...]". Calls fn(form, pos, lemmas) per line.
 * A comma inside a form is not used in the file.
 */
export async function eachForm(path, fn) {
  for await (const line of lines(path)) {
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 3) continue;
    fn(parts[0], parts[1], parts.slice(2));
  }
}

/** frequency.csv: count,spanish,pos,flags,usage -> [{count, word, pos, flags}] in file order. */
export function parseFrequency(path) {
  const rows = readFileSync(path, 'utf8').split('\n');
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    const parts = r.split(',');
    if (parts.length < 3) continue;
    const count = Number(parts[0]);
    if (!Number.isFinite(count)) continue;
    // usage: "8013166:es|1052612:ser|..." how often each form was this word
    const usage = [];
    for (const u of (parts[4] || '').split('|')) {
      const i = u.indexOf(':');
      if (i > 0) usage.push([u.slice(i + 1), Number(u.slice(0, i))]);
    }
    out.push({ count, word: parts[1], pos: parts[2], flags: parts[3] || '', usage });
  }
  return out;
}

/**
 * sentences.tsv: english, spanish, credit, english level, spanish level, tagged words such as
 * ":v,tengas|tener :art,una|uno :n,noche". Calls fn({en, es, credit, tags: [{pos, form, lemma}]}).
 */
export async function eachSentence(path, fn) {
  for await (const line of lines(path)) {
    if (!line) continue;
    const parts = line.split('\t');
    if (parts.length < 6) continue;
    const tags = [];
    for (const t of parts[5].split(' ')) {
      // ":v,suelen|soler,volar": part of speech, then words (form|base word, or just the word)
      const m = /^:([^,]+),(.+)$/.exec(t);
      if (!m) continue;
      for (const item of m[2].split(',')) {
        const [form, lemma] = item.split('|');
        if (form) tags.push({ pos: m[1], form, lemma: lemma || form });
      }
    }
    fn({ en: parts[0], es: parts[1], credit: parts[2], enLevel: Number(parts[3]) || 0, esLevel: Number(parts[4]) || 0, tags });
  }
}
