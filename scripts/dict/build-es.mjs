#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
//
// Builds the Spanish dictionary the app ships with (SQLite):
//   npm run dict -- <spanish_data folder> [output.db]
// The folder is a checkout of github.com/doozan/spanish_data at the commit in
// scripts/dict/data.json. Everything comes from Wiktionary (meanings, word forms, conjugation
// templates), Tatoeba (example sentences) and film/TV subtitles (how common each word is).
//
// What's checked while building: every verb form Wiktionary lists is either produced by the
// app's conjugation engine and found by its look-up guesses, or written into the form index;
// so looking up any listed form finds its base word. The counts are printed at the end.

import { DatabaseSync } from 'node:sqlite';
import { join, dirname } from 'node:path';
import { mkdirSync, rmSync, existsSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseWiktionary, conjSpec, eachForm, parseFrequency, eachSentence } from './sources.mjs';
import { conjugate } from '../../src/lang/es/conjugate.js';
import { verbCandidates, stripClitics } from '../../src/lang/es/lemmatize.js';
import { fold, words } from '../../src/lang/es/text.js';
import { Dictionary } from '../../src/core/dict.js';
import * as es from '../../src/lang/es/index.js';
import { lines } from './sources.mjs';
import { SCHEMA, INDEXES } from './schema.mjs';
import { englishRows } from '../../src/core/english-index.js';
import { asText, isVosotros, hasName, TEXT_MAX_COST, TEXTS_EACH, TEXT_RANK, TOO_ALIKE } from './chat.mjs';

const dataDir = process.argv[2];
const outPath = process.argv[3] || 'dist-dict/es.db';
if (!dataDir || !existsSync(join(dataDir, 'es-en.data'))) {
  console.error('usage: npm run dict -- <spanish_data folder> [output.db]');
  process.exit(2);
}
const started = Date.now();
const log = (...a) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s`, ...a);

// Wiktionary part-of-speech codes (as in spanish_data) -> the app's
const POS = {
  v: 'verb', n: 'noun', adj: 'adj', adv: 'adv', prop: 'name', phrase: 'phrase', proverb: 'proverb',
  interj: 'interj', prep: 'prep', pron: 'pron', conj: 'conj', num: 'num', determiner: 'det', art: 'art',
  contraction: 'contraction', particle: 'particle', suffix: 'suffix', prefix: 'prefix',
};
const KEEP_SENSES = 10;
const ETYM_RANK = 15000; // etymologies kept for this many of the most used words
const EXAMPLES = 3; // example sentences per word
const EXAMPLE_RANK = 40000; // ... for words at most this rare

// ---- 1. Wiktionary entries -> one row per word and part of speech -------------------------

log('reading Wiktionary entries');
const blocks = parseWiktionary(join(dataDir, 'es-en.data'));
const lemmas = new Map(); // "word|pos" -> lemma
for (const b of blocks) {
  const pos = POS[b.pos];
  if (!pos) continue;
  const senses = b.senses.filter((s) => s.gloss && !/^(feminine|masculine)? ?(singular|plural)? ?of "/.test(s.gloss));
  if (!senses.length) continue;
  const key = `${b.word}|${pos}`;
  let l = lemmas.get(key);
  if (!l) {
    l = { word: b.word, pos, wpos: b.pos, g: '', senses: [], conj: [], etym: '', rank: null, id: 0 };
    lemmas.set(key, l);
  }
  if (b.g && !l.g) l.g = b.g;
  if (b.etymology && !l.etym) l.etym = b.etymology;
  for (const s of senses) {
    if (l.senses.length >= KEEP_SENSES) break;
    l.senses.push([trim(s.gloss, 220), trim(s.q, 80), trim(s.syn, 90)]);
  }
  if (pos === 'verb') {
    const spec = conjSpec(b.meta);
    if (spec !== null && !l.conj.includes(spec)) l.conj.push(spec);
  }
}
log(`${lemmas.size} words`);

function trim(s, n) {
  s = (s || '').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

// ---- 2. how common each word is ---------------------------------------------------------------

log('reading frequencies');
const freq = parseFrequency(join(dataDir, 'frequency.csv'));
freq.sort((a, b) => b.count - a.count);
let rank = 0;
for (const f of freq) {
  rank++;
  const l = lemmas.get(`${f.word}|${POS[f.pos] || f.pos}`);
  if (l && l.rank === null) l.rank = rank;
}
// names only when they're common; entries that only point to another spelling ("obsolete form
// of", "misspelling of") only when they're used
const POINTER = /^(\{\{|(obsolete|archaic|alternative|nonstandard|superseded|dated|rare|informal|eye dialect|pronunciation|apocopic|clipping|euphemistic)( and [a-z]+)? (form|spelling|variant)s? of\b|misspelling of\b|.*\bsuperseded spelling of\b)/i;
let pointers = 0;
for (const [key, l] of lemmas) {
  if (l.pos === 'name' && (l.rank === null || l.rank > 25000)) lemmas.delete(key);
  else if (l.rank === null && l.senses.every(([g]) => POINTER.test(g))) {
    lemmas.delete(key);
    pointers++;
  }
}
log(`${pointers} spelling-variant entries left out`);

// ids: most used first, so common words have small numbers
const ordered = [...lemmas.values()].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.word.localeCompare(b.word, 'es') || a.pos.localeCompare(b.pos));
ordered.forEach((l, i) => (l.id = i + 1));
const byWord = new Map(); // word -> [lemma] (any pos), most used first
for (const l of ordered) {
  if (!byWord.has(l.word)) byWord.set(l.word, []);
  byWord.get(l.word).push(l);
}
log(`${ordered.length} words kept, ${ordered.filter((l) => l.rank).length} with a frequency rank`);

// ---- 3. verbs: conjugation tables -----------------------------------------------------------------

log('conjugating verbs');
const verbInfo = new Map(); // lemma id -> {conj, gen: Set(form), genFolded: Set, target}
for (const l of ordered) {
  if (l.pos !== 'verb' || /\s/.test(l.word)) continue;
  const spec = l.conj.join(' ');
  const c = conjugate(l.word, spec);
  const gen = new Set();
  for (const list of Object.values(c.forms)) for (const f of list) gen.add(f);
  verbInfo.set(l.id, { c, gen, genFolded: new Set([...gen].map(fold)), target: fold(c.inf) });
}
log(`${verbInfo.size} verbs with tables`);

// ---- 4. the form index: forms a look-up can't work out by itself ------------------------------

log('indexing word forms');
const formRows = new Map(); // "norm|id" -> true
const stats = { verbForms: 0, verbGuessed: 0, verbIndexed: 0, verbClitic: 0, otherIndexed: 0, verbUnknown: 0 };
const pendingClitic = [];
const spelled = new Set(ordered.map((l) => l.word.toLowerCase())); // every form there is, to tell misspellings
await eachForm(join(dataDir, 'es_allforms.csv'), (form, wpos, names) => {
  spelled.add(form.toLowerCase());
  if (/\s/.test(form)) return; // multi-word forms (la paga): looked up word by word
  const pos = POS[wpos];
  if (!pos) return;
  const ff = fold(form);
  for (const name of names) {
    const cands = byWord.get(name);
    if (!cands) continue;
    const l = cands.find((x) => x.pos === pos);
    if (!l) continue;
    if (ff === fold(l.word)) continue;
    if (pos === 'verb') {
      const vi = verbInfo.get(l.id);
      stats.verbForms++;
      if (vi) {
        if (vi.gen.has(form) && verbCandidates(ff).has(vi.target)) {
          stats.verbGuessed++;
          continue;
        }
        const parts = stripClitics(ff).filter((p) => p.clitics.length && vi.genFolded.has(p.base));
        if (parts.length) {
          pendingClitic.push([ff, l.id, parts.map((p) => p.base)]);
          continue;
        }
        if (!vi.gen.has(form)) stats.verbUnknown++;
      }
      stats.verbIndexed++;
      formRows.set(`${ff}|${l.id}`, true);
    } else {
      stats.otherIndexed++;
      formRows.set(`${ff}|${l.id}`, true);
    }
  }
});
// adjectives in -o whose feminine and plural forms the list misses (bueno -> buena, buenos, buenas)
for (const l of ordered) {
  if (l.pos !== 'adj' || !/o$/.test(l.word) || /\s/.test(l.word)) continue;
  const stem = l.word.slice(0, -1);
  for (const f of [l.word + 's', stem + 'a', stem + 'as']) {
    const key = `${fold(f)}|${l.id}`;
    if (!formRows.has(key)) {
      formRows.set(key, true);
      stats.adjAdded = (stats.adjAdded || 0) + 1;
    }
  }
}
// pronouns attached (dámelo, dime): fine when the form underneath is found
for (const [ff, id, bases] of pendingClitic) {
  const vi = verbInfo.get(id);
  const ok = bases.some((b) => verbCandidates(b).has(vi.target) || formRows.has(`${b}|${id}`));
  if (ok) stats.verbClitic++;
  else {
    stats.verbIndexed++;
    formRows.set(`${ff}|${id}`, true);
  }
}
log(`forms: ${JSON.stringify(stats)}; index rows ${formRows.size}`);

// ---- 5. word families from the etymologies ----------------------------------------------------------

log('linking word families');
const bases = new Map(); // id -> Set(base id)
const WORDTOK = '[a-záéíóúñü]+';
const plusRe = new RegExp(`(-?${WORDTOK}-?)(?:\\s*\\(“[^”]*”\\))?((?:\\s*\\+\\s*-?${WORDTOK}-?(?:\\s*\\(“[^”]*”\\))?)+)`, 'g');
const fromRe = /\b(?:Deverbal|Back-formation|Diminutive|Augmentative|Pejorative|Derived) (?:from|of) ([a-záéíóúñü]+)/g;
for (const l of ordered) {
  if (!l.etym) continue;
  const found = new Set();
  for (const m of l.etym.matchAll(plusRe)) {
    const parts = [m[1], ...m[2].split('+').slice(1)].map((p) => p.replace(/\(“[^”]*”\)/g, '').trim());
    for (const p of parts) if (p && !p.startsWith('-') && !p.endsWith('-')) found.add(p);
  }
  for (const m of l.etym.matchAll(fromRe)) found.add(m[1]);
  for (const w of found) {
    if (w === l.word) continue;
    const target = (byWord.get(w) || [])[0];
    if (!target || target.pos === 'name') continue;
    if (!bases.has(l.id)) bases.set(l.id, new Set());
    bases.get(l.id).add(target.id);
  }
}
const derived = new Map(); // base id -> Set(id)
for (const [id, set] of bases) for (const b of set) {
  if (!derived.has(b)) derived.set(b, new Set());
  derived.get(b).add(id);
}
const byId = new Map(ordered.map((l) => [l.id, l]));
const byRank = (a, b) => (byId.get(a).rank ?? 1e9) - (byId.get(b).rank ?? 1e9);
for (const l of ordered) {
  const b = [...(bases.get(l.id) || [])].sort(byRank);
  const d = [...(derived.get(l.id) || [])].sort(byRank);
  const s = new Set();
  for (const x of b) for (const y of derived.get(x) || []) if (y !== l.id) s.add(y);
  const sib = [...s].filter((x) => !d.includes(x)).sort(byRank);
  if (b.length || d.length || sib.length) l.fam = JSON.stringify({ b: b.slice(0, 4), d: d.slice(0, 12), s: sib.slice(0, 10) });
}
log(`${[...ordered].filter((l) => l.fam).length} words with a family`);

// ---- 6. example sentences ---------------------------------------------------------------------------

log('choosing example sentences, and texts for the notifications');
const best = new Map(); // id -> [{cost, idx, form}]
const texts = new Map(); // id -> {q: [{cost, idx, form, words}], c: [...]}
const sentences = [];
// little words the frequency list counts under another part of speech have no rank of their own:
// they're common, not rare
const LITTLE = new Set(['art', 'det', 'pron', 'prep', 'conj', 'contraction', 'num']);
const rankOf = (l) => l.rank ?? (LITTLE.has(l.pos) ? 0 : 30000);
// the persons each form of a verb can be: "tienes" -> 2s
const personMemo = new Map();
function personsOf(tag) {
  const l = (byWord.get(tag.lemma) || []).find((x) => x.pos === 'verb');
  const vi = l && verbInfo.get(l.id);
  if (!vi) return [];
  let m = personMemo.get(l.id);
  if (!m) {
    personMemo.set(l.id, (m = new Map()));
    for (const [slot, list] of Object.entries(vi.c.forms)) {
      const p = slot.split('.')[1];
      if (p) for (const f of list) m.set(f, [...(m.get(f) || []), p]);
    }
  }
  return m.get(tag.form) || [];
}
const TATOEBA = /#(\d+) \([^)]*\) & #(\d+)/;
await eachSentence(join(dataDir, 'sentences.tsv'), (s) => {
  const n = words(s.es).length;
  if (n < 2 || n > 16 || s.es.length > 110 || s.en.length > 120) return;
  const known = words(s.es).map((w) => fold(w.word));
  // a word that isn't one ("septimo" for séptimo): not something to learn from. Names aside.
  const typo = words(s.es).some((w) => !spelled.has(w.word.toLowerCase()) && !/^\p{Lu}/u.test(w.word));
  // the words: base word and part of speech -> our rows
  const found = [];
  let hardest = 0;
  for (const t of s.tags) {
    const pos = POS[t.pos];
    const same = byWord.get(t.lemma) || [];
    // the tagger's part of speech, else the word's most used one (uno: det here, art there)
    const l = same.find((x) => x.pos === pos) || (['art', 'det', 'pron', 'adj', 'adv', 'conj', 'prep', 'num', 'contraction'].includes(pos) ? same[0] : null) || null;
    if (!l) continue;
    found.push([l, t.form]);
    hardest = Math.max(hardest, rankOf(l));
  }
  if (!found.length) return;
  const cost =
    hardest +
    (n > 10 ? (n - 10) * 1500 : 0) +
    (n < 4 ? 2500 : 0) +
    (s.esLevel >= 5 ? 0 : 3000) +
    (s.enLevel >= 5 ? 0 : 1500) +
    (typo ? 8000 : 0) +
    (isVosotros(s) ? 6000 : 0) +
    (hasName(s) ? 2500 : 0);
  let idx = -1;
  const keep = () => {
    if (idx < 0) {
      const m = TATOEBA.exec(s.credit);
      sentences.push({ es: s.es, en: s.en, tid: m ? Number(m[2]) : null });
      idx = sentences.length - 1;
    }
    return idx;
  };
  const text = typo ? null : asText(s, { n, hardest: 0, slotsOf: personsOf });
  if (text) {
    for (const [l, form] of found) {
      if ((l.rank ?? 1e9) > TEXT_RANK) continue;
      // how hard it is besides the word it's for
      const rest = Math.max(0, ...found.filter(([x]) => x !== l).map(([x]) => rankOf(x)));
      if (!texts.has(l.id)) texts.set(l.id, { q: [], c: [] });
      const list = texts.get(l.id)[text.q ? 'q' : 'c'];
      const c = text.cost + Math.min(20000, rest) + (list.some((x) => x.form === form) ? 900 : 0);
      if (c > TEXT_MAX_COST || (list.length >= TEXTS_EACH && c >= list[list.length - 1].cost)) continue;
      // nearly the same sentence as one it has: only the better one stays
      const same = list.findIndex((x) => x.words.filter((w) => known.includes(w)).length / Math.min(x.words.length, known.length) >= TOO_ALIKE);
      if (same >= 0) {
        if (c >= list[same].cost) continue;
        list.splice(same, 1);
      }
      list.push({ cost: c, idx: keep(), form, words: known });
      list.sort((a, b) => a.cost - b.cost);
      if (list.length > TEXTS_EACH) list.pop();
    }
  }
  for (const [l, form] of found) {
    if ((l.rank ?? 1e9) > EXAMPLE_RANK) continue;
    let list = best.get(l.id);
    if (!list) best.set(l.id, (list = []));
    // variety: a second sentence with the same form counts as a bit worse
    const c = cost + (list.some((x) => x.form === form) ? 1200 : 0);
    if (list.length >= EXAMPLES && c >= list[list.length - 1].cost) continue;
    list.push({ cost: c, idx: keep(), form });
    list.sort((a, b) => a.cost - b.cost);
    if (list.length > EXAMPLES) list.pop();
  }
});
const usedSentences = new Map(); // old index -> new id
for (const list of best.values()) for (const x of list) if (!usedSentences.has(x.idx)) usedSentences.set(x.idx, usedSentences.size + 1);
log(`${usedSentences.size} example sentences for ${best.size} words`);
let textRows = 0;
for (const { q, c } of texts.values()) for (const x of [...q, ...c]) {
  textRows++;
  if (!usedSentences.has(x.idx)) usedSentences.set(x.idx, usedSentences.size + 1);
}
log(`${textRows} texts for ${[...texts.values()].filter((t) => t.q.length || t.c.length).length} words; ${usedSentences.size} sentences in all`);

// ---- 7. write the database --------------------------------------------------------------------------

log(`writing ${outPath}`);
mkdirSync(dirname(outPath), { recursive: true });
if (existsSync(outPath)) rmSync(outPath);
const db = new DatabaseSync(outPath);
db.exec(`
  PRAGMA page_size = 4096;
  PRAGMA journal_mode = OFF;
  PRAGMA synchronous = OFF;
  ${SCHEMA}
`);
db.exec('BEGIN');
const insL = db.prepare('INSERT INTO lemma VALUES (?,?,?,?,?,?,?,?,?,?)');
for (const l of ordered) {
  insL.run(
    l.id, l.word, fold(l.word), l.pos, l.rank, l.g || null, JSON.stringify(l.senses),
    l.pos === 'verb' ? l.conj.join(' ') : null,
    l.etym && (l.rank ?? 1e9) <= ETYM_RANK ? trim(l.etym, 260) : null,
    l.fam || null,
  );
}
const insF = db.prepare('INSERT INTO form VALUES (?,?)');
for (const key of formRows.keys()) {
  const i = key.lastIndexOf('|');
  insF.run(key.slice(0, i), Number(key.slice(i + 1)));
}
const insS = db.prepare('INSERT INTO sentence VALUES (?,?,?,?)');
for (const [idx, id] of usedSentences) {
  const s = sentences[idx];
  insS.run(id, s.es, s.en, s.tid);
}
const insE = db.prepare('INSERT OR IGNORE INTO example VALUES (?,?,?,?)');
for (const [lid, list] of best) list.forEach((x, i) => insE.run(lid, usedSentences.get(x.idx), x.form, i));
const insT = db.prepare('INSERT OR IGNORE INTO txt VALUES (?,?,?,?,?)');
for (const [lid, t] of texts) for (const k of ['q', 'c']) t[k].forEach((x, i) => insT.run(lid, usedSentences.get(x.idx), x.form, k === 'q' ? 1 : 0, i));
// English to Spanish: each meaning's English words -> the word
const insEn = db.prepare('INSERT OR IGNORE INTO en VALUES (?,?,?,?)');
let enRows = 0;
for (const l of ordered) {
  for (const [term, s, k] of englishRows(l)) {
    insEn.run(term, l.id, s, k);
    enRows++;
  }
}
log(`${enRows} English index rows`);
db.exec(INDEXES);
let dataCommit = '';
try {
  dataCommit = execFileSync('git', ['-C', dataDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
} catch {
  // not a git checkout
}
const meta = {
  lang: 'es',
  schema: '3',
  built: new Date(process.env.SOURCE_DATE_EPOCH ? Number(process.env.SOURCE_DATE_EPOCH) * 1000 : Date.now()).toISOString().slice(0, 10),
  source: 'github.com/doozan/spanish_data',
  sourceCommit: dataCommit,
  words: String(ordered.length),
  forms: String(formRows.size),
  sentences: String(usedSentences.size),
  texts: String(textRows),
  english: String(enRows),
  credits: 'Meanings and word forms: Wiktionary contributors (CC BY-SA). Example sentences: Tatoeba (CC BY 2.0 FR). Word frequency: Hermit Dave, FrequencyWords (CC BY-SA 4.0). Prepared by Jeff Doozan, spanish_data (CC BY 4.0).',
  checks: JSON.stringify(stats),
};
const insM = db.prepare('INSERT INTO meta VALUES (?,?)');
for (const [k, v] of Object.entries(meta)) insM.run(k, v);
db.exec('COMMIT');

// ---- 8. which word a form usually is, when it could be several (hinchas: fans, not "you swell") ----

log('ranking forms that belong to more than one word');
const usage = new Map(); // "folded form|word|pos" -> how often
for (const f of freq) for (const [form, n] of f.usage) {
  const key = `${fold(form)}|${f.word}|${POS[f.pos] || f.pos}`;
  usage.set(key, (usage.get(key) || 0) + n);
}
const stmts = new Map();
const sync = { all: (sql, args) => {
  let st = stmts.get(sql);
  if (!st) stmts.set(sql, (st = db.prepare(sql)));
  return st.all(...args);
} };
const dict = new Dictionary(es, sync);
const insQ = db.prepare('INSERT OR IGNORE INTO freq VALUES (?,?,?)');
let ambiguous = 0;
db.exec('BEGIN');
for await (const line of lines(join(dataDir, 'es_merged_50k.txt'))) {
  const form = line.split('\t')[0];
  if (!form) continue;
  const r = await dict.lookup(form, { limit: 8 });
  if (r.results.length < 2) continue;
  const ff = fold(form);
  const counts = r.results.map((x) => [x.lemma.id, usage.get(`${ff}|${x.lemma.word}|${x.lemma.pos}`) || 0]);
  if (!counts.some(([, n]) => n > 0)) continue;
  ambiguous++;
  for (const [id, n] of counts) if (n > 0) insQ.run(ff, id, n);
}
db.exec('COMMIT');
db.prepare("INSERT INTO meta VALUES ('ambiguousForms', ?)").run(String(ambiguous));
log(`${ambiguous} forms ranked`);

db.exec('ANALYZE');
db.exec('VACUUM');
db.close();
const mb = (statSync(outPath).size / 1048576).toFixed(1);
log(`done: ${outPath} ${mb} MB; ${ordered.length} words, ${formRows.size} indexed forms, ${usedSentences.size} sentences`);
void readFileSync;
