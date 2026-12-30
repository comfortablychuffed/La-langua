// SPDX-License-Identifier: GPL-3.0-only
//
// Bringing words in from files: vocabulary CSVs (one list per file, or per category), zips of
// CSV decks, and La Langua backups. Each word keeps its own meaning, literal translation and
// notes from the file; single words are then linked to the dictionary for examples, forms and
// conjugation, without changing what the file says.

import { readVocab, listNameFromFile } from './csv.js';
import { unzip } from './zip.js';
import { keyForms, pickExample, wordFields } from './words.js';

/** Files [{name, bytes|text}] -> [{name, text}] with zips opened. */
export async function expandFiles(files) {
  const out = [];
  for (const f of files) {
    const name = f.name || 'file';
    if (/\.zip$/i.test(name) && f.bytes) {
      for (const inner of await unzip(f.bytes)) {
        if (/\.(csv|txt|tsv)$/i.test(inner.name)) out.push({ name: inner.name, text: new TextDecoder().decode(inner.bytes) });
      }
    } else {
      out.push({ name, text: f.text ?? new TextDecoder().decode(f.bytes || new Uint8Array()) });
    }
  }
  return out;
}

/**
 * Imports vocabulary files. listBy: "file" (a list per file) or "category" (per category
 * column). Returns {files, added, existing, lists: [names]}.
 */
export function importVocab(lib, lang, files, { listBy = 'file', fold = lang.fold } = {}) {
  const result = { files: 0, added: 0, existing: 0, lists: [] };
  const listFor = (name) => {
    let l = lib.listByName(name);
    if (!l) {
      l = lib.createList(name, { source: 'csv' });
      result.lists.push(name);
    }
    return l.id;
  };
  for (const f of files) {
    const { items } = readVocab(f.text);
    if (!items.length) continue;
    result.files++;
    const fileList = listNameFromFile(f.name);
    for (const it of items) {
      const listName = listBy === 'category' && it.category ? it.category : fileList;
      const lid = listFor(listName);
      const existing = lib.findWord(it.text, it.meaning, fold);
      if (existing) {
        lib.addToList(existing.id, lid);
        result.existing++;
        continue;
      }
      lib.addWord(
        {
          text: it.text,
          meaning: it.meaning,
          literal: it.literal,
          alsoUsedAs: it.alsoUsedAs,
          notes: it.notes,
          posLabel: it.pos,
          pos: guessPos(it.pos),
          category: it.category,
          dateAdded: it.date,
          source: 'csv',
          csvFile: f.name,
        },
        [lid],
      );
      result.added++;
    }
  }
  return result;
}

/** The app's part of speech from a free-text label ("noun (plural)" -> noun). */
function guessPos(label) {
  const l = String(label || '').toLowerCase();
  for (const [k, v] of [['verb', 'verb'], ['noun', 'noun'], ['adject', 'adj'], ['adverb', 'adv'], ['preposition', 'prep'], ['pronoun', 'pron'], ['conjunction', 'conj'], ['article', 'art'], ['interjection', 'interj'], ['expression', 'phrase'], ['phrase', 'phrase'], ['frame', 'phrase'], ['chunk', 'phrase']]) {
    if (l.includes(k)) return v;
  }
  return '';
}

/**
 * Links words to the dictionary (examples, key forms, conjugation), for words that are a
 * single dictionary word and aren't linked yet. Meanings typed by you stay as they are.
 */
export async function linkWords(lib, dict, lang, { words = lib.words(), onProgress } = {}) {
  let linked = 0;
  // skip stems and endings from conjugation decks (tuv-, -aba) and anything with a slash
  const todo = words.filter((w) => w.lemmaId == null && !w.linkTried && !/[-/·]/.test(w.text) && lang.isWord(lang.cleanWord(w.text)));
  for (let i = 0; i < todo.length; i++) {
    const w = todo[i];
    try {
      const r = await dict.lookup(w.text, { limit: 3 });
      const hit = pickHit(r.results, w);
      if (hit) {
        const entry = await dict.entry(hit.lemma.id);
        lib.updateWord(w.id, {
          lemmaId: hit.lemma.id,
          lemma: hit.lemma.word,
          pos: w.pos || hit.lemma.pos,
          g: w.g || hit.lemma.g,
          conj: hit.lemma.conj || '',
          keyForms: w.keyForms || (entry?.table ? keyForms(lang, entry.table) : ''),
          example: w.example || pickExample(lang, entry, w.text),
          linkTried: true,
        });
        linked++;
      } else lib.updateWord(w.id, { linkTried: true });
    } catch {
      lib.updateWord(w.id, { linkTried: true });
    }
    if (onProgress && i % 20 === 0) onProgress(i + 1, todo.length);
  }
  return { linked, tried: todo.length };
}

/**
 * Words added many at once from a code come with their meaning only: this gives them their
 * example, forms and family from the dictionary. Stops and goes on another time if need be.
 * Returns how many were filled in.
 */
export async function completeWords(lib, dict, lang) {
  let n = 0;
  for (const { id } of lib.words().filter((w) => w.bare)) {
    const w = lib.word(id);
    const entry = w && (await dict.entry(w.lemmaId));
    if (!lib.word(id)) continue; // removed meanwhile
    const { example, keyForms: forms, fam } = entry ? wordFields(lang, { lemma: entry, kind: 'word' }, entry) : {};
    const { bare, ...rest } = lib.word(id);
    lib.store.put('words', { ...rest, example: rest.example || example || null, keyForms: rest.keyForms || forms || '', fam: rest.fam || fam || [] });
    n++;
  }
  return n;
}

function pickHit(results, w) {
  if (!results.length) return null;
  // the word itself, or a form when the file says it's one (hinchas: "noun (plural)")
  const formOk = /plural|feminine|participle|form|conjugat|tense/i.test(w.posLabel || '');
  const usable = results.filter((x) => x.kind === 'word' || formOk);
  if (!usable.length) return null;
  const pos = w.pos;
  return (pos && usable.find((x) => x.lemma.pos === pos)) || usable[0];
}
