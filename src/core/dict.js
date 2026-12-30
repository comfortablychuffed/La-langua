// SPDX-License-Identifier: GPL-3.0-only
//
// The offline dictionary: looks words up in the language's SQLite file. The file is read
// through db.all(sql, args) -> rows, which on the phone is the native side (Android's SQLite)
// and in a browser or a test is sql.js / node:sqlite. The language module decides how a form
// leads to its base word; this file runs the queries and puts the answer together.

import { englishQuery, rankEnglish } from './english-index.js';
import { Places } from './places.js';

const COLS = 'l.id, l.word, l.norm, l.pos, l.rank, l.g, l.senses, l.conj, l.fam';

/** How common a word is, from its frequency rank: 1 very common ... 4 rare. */
export function band(rank) {
  if (!rank) return 4;
  if (rank <= 1000) return 1;
  if (rank <= 5000) return 2;
  if (rank <= 15000) return 3;
  return 4;
}
export const BAND_LABEL = { 1: 'very common', 2: 'common', 3: 'less common', 4: 'rare' };

/** [[gloss, qualifiers, synonyms]] -> [{gloss, q, syn}] */
export function parseSenses(json) {
  try {
    return JSON.parse(json || '[]').map(([gloss, q, syn]) => ({ gloss, q: q || '', syn: syn || '' }));
  } catch {
    return [];
  }
}

/** "to pay [+le (someone); or +lo (something)]" -> "to pay": the gloss without grammar notes. */
export function cleanGloss(g) {
  return String(g || '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A short meaning for lists and cards: the first one or two glosses. */
export function shortMeaning(senses, max = 2) {
  const out = [];
  for (const s of senses) {
    const g = cleanGloss(s.gloss);
    if (!g || out.includes(g)) continue;
    // skip "obsolete" / "archaic" senses when there are others
    if (/\b(obsolete|archaic)\b/i.test(s.q) && senses.length > 1) continue;
    out.push(g);
    if (out.length >= max) break;
  }
  if (!out.length && senses.length) out.push(cleanGloss(senses[0].gloss));
  let text = out.join('; ');
  if (text.length > 90) text = text.slice(0, 88).replace(/[ ,;]+[^ ,;]*$/, '') + '…';
  return text;
}

export class Dictionary {
  /** lang: a language module (src/lang/es); db: {all(sql, args) -> Promise<rows>}. */
  constructor(lang, db) {
    this.lang = lang;
    this.db = db;
  }

  async info() {
    const rows = await this.db.all('SELECT k, v FROM meta', []);
    return Object.fromEntries(rows.map((r) => [r.k, r.v]));
  }

  /**
   * Looks a word (or a phrase) up. Returns {text, results: [result]} where each result is
   * {lemma: {id, word, pos, rank, band, g, senses, meaning}, kind, form, slots, describe}:
   *   kind "word"  the text is the base word itself
   *   kind "verb"  a verb form: slots such as ["pret.3p"] (dijeron)
   *   kind "form"  another form: describe such as "plural" (hinchas)
   */
  async lookup(text, { limit = 6 } = {}) {
    const L = this.lang;
    const plan = L.lookupPlan(text);
    const out = { text: plan.text, folded: plan.folded, results: [] };
    if (!plan.folded) return out;
    const found = new Map();
    const add = (row, extra) => {
      if (found.has(row.id)) {
        const r = found.get(row.id);
        if (r.kind === 'form' && extra.kind === 'verb') Object.assign(r, extra); // a verb match says more
        return;
      }
      found.set(row.id, { lemma: lemmaOf(row), ...extra });
    };

    // 1. the base word itself
    const exact = await this.db.all(`SELECT ${COLS} FROM lemma l WHERE l.norm = ? ORDER BY l.rank IS NULL, l.rank LIMIT 12`, [plan.folded]);
    for (const row of exact) add(row, { kind: 'word', form: row.word, exactSpelling: row.word === plan.text });

    // 2. forms the dictionary lists by themselves (fui, voy, hinchas, buenas), also under pronouns
    const qs = plan.norms.map(() => '?').join(',');
    const listed = await this.db.all(`SELECT f.norm AS fnorm, ${COLS} FROM form f JOIN lemma l ON l.id = f.lemma WHERE f.norm IN (${qs})`, plan.norms);
    for (const row of listed) {
      const ways = plan.variants.filter((v) => v.base === row.fnorm);
      if (row.pos === 'verb') {
        let hit = null;
        for (const v of ways) {
          const m = L.matchVerb(row, row.fnorm, plan.text, v.clitics);
          if (m) {
            hit = { kind: 'verb', form: m.form, slots: m.slots, clitics: v.clitics };
            break;
          }
        }
        // a form the dictionary lists but the conjugation engine doesn't make: still its word
        if (!hit && ways.some((v) => !v.clitics.length)) hit = { kind: 'form', form: plan.text, describe: 'form', clitics: [] };
        if (hit) add(row, hit);
      } else if (ways.some((v) => !v.clitics.length)) {
        add(row, { kind: 'form', form: plan.text, describe: L.describeForm(plan.text, row.word) });
      }
    }

    // 3. regular verb forms: guess the infinitive, then confirm by conjugating it (an infinitive
    //    with pronouns, such as irse or dárselo, is its own guess)
    const guesses = [...plan.guesses, ...plan.variants.filter((v) => v.clitics.length).map((v) => ({ inf: v.base, base: v.base, clitics: v.clitics }))];
    const infs = [...new Set(guesses.map((g) => g.inf))];
    if (infs.length) {
      const verbs = await this.db.all(`SELECT ${COLS} FROM lemma l WHERE l.pos = 'verb' AND l.norm IN (${infs.map(() => '?').join(',')})`, infs);
      for (const row of verbs) {
        for (const g of guesses) {
          if (g.inf !== row.norm) continue;
          const m = L.matchVerb(row, g.base, plan.text, g.clitics);
          if (m) {
            add(row, { kind: 'verb', form: m.form, slots: m.slots, clitics: g.clitics });
            break;
          }
        }
      }
    }

    // 4. order: how often this exact form means each word, else the word itself first, then how common
    let results = [...found.values()];
    let counts = new Map();
    if (results.length > 1) {
      try {
        const rows = await this.db.all('SELECT lemma, n FROM freq WHERE norm = ?', [plan.folded]);
        counts = new Map(rows.map((r) => [r.lemma, r.n]));
      } catch {
        // an older dictionary file without the table
      }
    }
    // a word spelled exactly as typed counts as twice as common as a form of another word
    const weight = (r) => (r.lemma.rank || 1e6) * (r.kind === 'word' ? 0.5 : 1);
    results.sort((a, b) => {
      const ca = counts.get(a.lemma.id) || 0;
      const cb = counts.get(b.lemma.id) || 0;
      if (ca !== cb) return cb - ca;
      return weight(a) - weight(b);
    });
    // a form with its own reflexive pronoun (quedarse, quédate): the reflexive meanings first
    results = results.map((r) => (r.kind === 'verb' && L.reflexiveClitics?.(r.slots, r.clitics) ? this.asReflexive(r) : r));
    out.results = results.slice(0, limit);
    return out;
  }

  /**
   * The reflexive use of a verb (quedarse), when the dictionary keeps its meanings under the
   * plain verb (quedar) marked "reflexive": the same entry, called quedarse, those meanings first,
   * conjugated with its pronouns (me quedo). Anything else comes back as it was.
   */
  reflexiveView(e) {
    const L = this.lang;
    if (!e || e.reflexiveOf || e.pos !== 'verb' || !L.isReflexiveSense || /\s/.test(e.word)) return e;
    const senses = e.senses || [];
    const refl = senses.filter((x) => L.isReflexiveSense(x));
    if (!refl.length) return e;
    const word = L.reflexiveWord(e.word);
    const out = { ...e, word, reflexiveOf: e.word, senses: [...refl, ...senses.filter((x) => !refl.includes(x))], meaning: shortMeaning(refl) };
    if (e.table) out.table = L.conjugate(word, e.conj || '');
    return out;
  }

  asReflexive(r) {
    const lemma = this.reflexiveView(r.lemma);
    return lemma === r.lemma ? r : { ...r, lemma, reflexive: true };
  }

  /**
   * A phrase (several words): the phrase itself if the dictionary has it ("tener ganas de"),
   * phrases that start with it, a reflexive verb ("se queda" -> quedarse, quedar), and each
   * word on its own for tapping. Returns {text, phrase: true, results, words: [...]}.
   */
  async lookupPhrase(text, { limit = 6 } = {}) {
    const L = this.lang;
    const clean = String(text || '').trim().replace(/\s+/g, ' ');
    const folded = L.fold(L.cleanWord(clean));
    const out = { text: clean, folded, phrase: true, results: [], words: L.words(clean).map((w) => w.word) };
    if (!folded) return out;
    const seen = new Set();
    const push = (row, extra) => {
      const key = `${row.id}${extra.reflexive ? 'r' : ''}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.results.push({ lemma: row.senses && typeof row.senses !== 'string' ? row : lemmaOf(row), ...extra });
    };
    for (const row of await this.db.all(`SELECT ${COLS} FROM lemma l WHERE l.norm = ? ORDER BY l.rank IS NULL, l.rank`, [folded])) {
      push(row, { kind: 'word', form: row.word });
    }
    const starts = await this.db.all(
      `SELECT ${COLS} FROM lemma l WHERE l.norm > ? AND l.norm < ? ORDER BY l.rank IS NULL, l.rank, length(l.norm) LIMIT 5`,
      [folded + ' ', folded + ' \uffff'],
    );
    for (const row of starts) push(row, { kind: 'phrase', form: row.word });
    // me/te/se/nos/os + a verb: the reflexive verb (se queda -> quedarse), then the plain one
    const parts = folded.split(' ');
    if (parts.length === 2 && (L.REFLEXIVE_PRONOUNS || []).includes(parts[0])) {
      const r = await this.lookup(parts[1], { limit: 4 });
      // a pronoun before the verb: not an affirmative command (those take it at the end)
      const verbs = r.results
        .filter((x) => x.lemma.pos === 'verb' && !x.reflexive)
        .map((x) => ({ ...x, slots: (x.slots || []).filter((sl) => !sl.startsWith('ia.')) }))
        .filter((x) => x.slots.length || x.kind !== 'verb');
      // verbs used reflexively first (se fue: irse before ser), when the pronoun is the verb's own
      // person (me quedo; not me queda, "it fits me"), then the plain verbs
      const own = (sl) => L.reflexiveClitics?.([`ia.${sl.split('.')[1]}`], [parts[0]]);
      for (const x of verbs) {
        const slots = x.slots.filter(own);
        if (!slots.length) continue;
        const [refl] = await this.db.all(`SELECT ${COLS} FROM lemma l WHERE l.norm = ? AND l.pos = 'verb'`, [L.fold(L.reflexiveWord(x.lemma.word))]);
        if (refl) push(refl, { kind: 'verb', form: x.form, slots });
        else {
          const view = this.asReflexive(x);
          if (view.reflexive) push(view.lemma, { kind: 'verb', form: x.form, slots, reflexive: true });
        }
      }
      for (const x of verbs) push(x.lemma, { kind: 'verb', form: x.form, slots: x.slots });
    }
    out.results = out.results.slice(0, limit);
    return out;
  }

  /** A word or a phrase, whichever the text is. */
  async find(text, opts) {
    const t = String(text || '').trim();
    return /\s/.test(t) ? this.lookupPhrase(t, opts) : this.lookup(t, opts);
  }

  /** Everything about one word: senses, examples, family, conjugation (verbs). */
  async entry(id) {
    const L = this.lang;
    const [row] = await this.db.all(`SELECT ${COLS}, l.etym FROM lemma l WHERE l.id = ?`, [id]);
    if (!row) return null;
    const e = lemmaOf(row);
    e.etym = row.etym || '';
    e.examples = await this.examples(id);
    e.family = await this.family(row.fam);
    // the conjugation table (e.conj stays the template text)
    if (row.pos === 'verb' && !/\s/.test(row.word)) e.table = L.conjugate(row.word, row.conj || '');
    return e;
  }

  async examples(id, limit = 3) {
    return this.db.all(
      `SELECT s.es, s.en, s.tid, e.form FROM example e JOIN sentence s ON s.id = e.sentence WHERE e.lemma = ? ORDER BY e.ord LIMIT ${Number(limit) | 0}`,
      [id],
    );
  }

  /**
   * Sentences that work as a text message from someone (scripts/dict/chat.mjs picks them), for
   * many words at once: Map(id -> [{es, en, form, q}]), q: it's a question.
   */
  async texts(ids) {
    const out = new Map();
    const list = [...new Set(ids)].filter((x) => Number.isFinite(x));
    for (let i = 0; i < list.length; i += 400) {
      const part = list.slice(i, i + 400);
      const rows = await this.db.all(
        `SELECT t.lemma, t.form, t.q, s.es, s.en FROM txt t JOIN sentence s ON s.id = t.sentence WHERE t.lemma IN (${part.map(() => '?').join(',')}) ORDER BY t.lemma, t.ord`,
        part,
      );
      for (const r of rows) {
        if (!out.has(r.lemma)) out.set(r.lemma, []);
        out.get(r.lemma).push({ es: r.es, en: r.en, form: r.form || '', q: !!r.q });
      }
    }
    return out;
  }

  /** {b: base words, d: words made from it, s: words from the same base} with words and meanings. */
  async family(famJson) {
    let fam;
    try {
      fam = JSON.parse(famJson || 'null');
    } catch {
      fam = null;
    }
    if (!fam) return null;
    const ids = [...new Set([...(fam.b || []), ...(fam.d || []), ...(fam.s || [])])];
    if (!ids.length) return null;
    const rows = await this.db.all(`SELECT ${COLS} FROM lemma l WHERE l.id IN (${ids.map(() => '?').join(',')})`, ids);
    const byId = new Map(rows.map((r) => [r.id, lemmaOf(r)]));
    const pick = (list) => (list || []).map((i) => byId.get(i)).filter(Boolean);
    return { b: pick(fam.b), d: pick(fam.d), s: pick(fam.s) };
  }

  /** Words starting with the typed letters, most used first: [{id, word, pos, meaning}]. */
  async suggest(prefix, limit = 8) {
    const p = this.lang.fold(this.lang.cleanWord(prefix));
    if (!p) return [];
    const rows = await this.db.all(
      `SELECT ${COLS} FROM lemma l WHERE l.norm >= ? AND l.norm < ? AND l.pos != 'name' ORDER BY l.rank IS NULL, l.rank, length(l.norm) LIMIT ${Number(limit) | 0}`,
      [p, p + '\uffff'],
    );
    return rows.map(lemmaOf);
  }

  /** The most used verbs, for conjugation practice: [{id, word, conj, meaning}]. */
  async topVerbs(limit = 100) {
    const rows = await this.db.all(
      `SELECT ${COLS} FROM lemma l WHERE l.pos = 'verb' AND l.rank IS NOT NULL AND l.conj IS NOT NULL AND instr(l.word, ' ') = 0 ORDER BY l.rank LIMIT ${Number(limit) | 0}`,
      [],
    );
    return rows.map(lemmaOf);
  }

  /**
   * English to Spanish: "ceiling" -> techo, cielo raso... Returns [{lemma, sense, gloss, q}] best
   * first (each Spanish word once), or null when the dictionary file has no English index.
   * Ranked by how well the English matches (a whole meaning beats a word inside one), which
   * meaning it is (the first ones are the main ones), how common the Spanish word is, and where
   * it's used (the language's preferred region first).
   */
  async reverse(text, { limit = 8 } = {}) {
    const query = englishQuery(text);
    if (!query.term) return [];
    const sql = `SELECT e.s, e.k, ${COLS} FROM en e JOIN lemma l ON l.id = e.lemma WHERE e.term = ? ORDER BY e.k, l.rank IS NULL, l.rank LIMIT 400`;
    let rows;
    try {
      rows = await this.db.all(sql, [query.term]);
      // a phrase not found as such ("pay a visit"): its main word, where the meaning has the phrase
      if (rows.length < limit && query.words.length > 1) {
        const more = await this.db.all(sql, [query.words[0]]);
        rows = rows.concat(more.filter((r) => parseSenses(r.senses)[r.s]?.gloss.toLowerCase().includes(query.term)));
      }
    } catch {
      return null; // an older dictionary file, without the index
    }
    const regionScore = this.lang.regionScore || (() => 0);
    const best = new Map();
    for (const row of rows) {
      const lemma = lemmaOf(row);
      const score = rankEnglish({ k: row.k, s: row.s, pos: row.pos, rank: row.rank, senses: lemma.senses }, query, regionScore);
      const cur = best.get(row.id);
      if (!cur || score > cur.score) best.set(row.id, { lemma, sense: row.s, gloss: cleanGloss(lemma.senses[row.s]?.gloss || ''), q: lemma.senses[row.s]?.q || '', score });
    }
    return [...best.values()].sort((a, b) => b.score - a.score || (a.lemma.rank || 1e9) - (b.lemma.rank || 1e9)).slice(0, limit);
  }

  /** Each word's place in this dictionary, for sharing (places.js); null when it can't be told. */
  places() {
    if (!this.placesAsked) {
      this.placesAsked = Places.from(this.db);
      this.placesAsked.catch(() => (this.placesAsked = null));
    }
    return this.placesAsked;
  }

  /** Word families by id: Map(id -> [ids of the words it comes from, made from it, related]). */
  async families(ids) {
    const out = new Map();
    const list = [...new Set(ids)].filter((x) => Number.isFinite(x));
    for (let i = 0; i < list.length; i += 400) {
      const part = list.slice(i, i + 400);
      const rows = await this.db.all(`SELECT id, fam FROM lemma WHERE id IN (${part.map(() => '?').join(',')})`, part);
      for (const r of rows) {
        let fam = null;
        try {
          fam = JSON.parse(r.fam || 'null');
        } catch {
          fam = null;
        }
        out.set(r.id, fam ? [...new Set([...(fam.b || []), ...(fam.d || []), ...(fam.s || [])])] : []);
      }
      for (const id of part) if (!out.has(id)) out.set(id, []);
    }
    return out;
  }

  /**
   * The most used words, each spelling once (its most common sense first): [{ids, id, word,
   * norm, pos, rank}] for the coverage meter. ids: every dictionary entry with that spelling.
   */
  async topWords(limit = 5000) {
    const rows = await this.db.all(
      `SELECT l.id, l.word, l.norm, l.pos, l.rank FROM lemma l WHERE l.rank IS NOT NULL AND l.pos NOT IN ('name', 'prefix', 'suffix') ORDER BY l.rank LIMIT ${Number(limit * 2) | 0}`,
      [],
    );
    const byNorm = new Map();
    for (const r of rows) {
      const cur = byNorm.get(r.norm);
      if (cur) cur.ids.push(r.id);
      else byNorm.set(r.norm, { ids: [r.id], id: r.id, word: r.word, norm: r.norm, pos: r.pos, rank: r.rank });
    }
    return [...byNorm.values()].slice(0, limit);
  }

  /** Base words by id (any number), keyed by id. */
  async lemmas(ids) {
    const out = new Map();
    const list = [...new Set(ids)].filter((x) => Number.isFinite(x));
    for (let i = 0; i < list.length; i += 400) {
      const part = list.slice(i, i + 400);
      const rows = await this.db.all(`SELECT ${COLS} FROM lemma l WHERE l.id IN (${part.map(() => '?').join(',')})`, part);
      for (const r of rows) out.set(r.id, lemmaOf(r));
    }
    return out;
  }
}

function lemmaOf(row) {
  const senses = parseSenses(row.senses);
  return {
    id: row.id,
    word: row.word,
    pos: row.pos,
    rank: row.rank ?? null,
    band: band(row.rank),
    g: row.g || '',
    conj: row.conj || '',
    senses,
    meaning: shortMeaning(senses),
  };
}
