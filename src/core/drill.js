// SPDX-License-Identifier: GPL-3.0-only
//
// Conjugation practice: "pagar · yo · preterite" -> pagué. Verbs come from the most used
// verbs, the library's verbs or a list; tenses and persons are picked in settings (yo and tú
// only, or every person). With "weak spots" on, the tense/person pairs and verbs missed most
// come up more often.

import { weighted, shuffle } from './util.js';

const KEY = 'drillStats';

/**
 * Practice items. verbs: [{word, conj, meaning, lemmaId?}]; tenses, persons: lists of codes.
 * Returns [{verb, tense, person, answers: [...], prompt, label}].
 */
export function buildDrill(lang, verbs, { tenses, persons, count = 20, stats = null, rnd = Math.random } = {}) {
  const usable = verbs.filter((v) => v && v.word && !/\s/.test(v.word));
  if (!usable.length || !tenses?.length || !persons?.length) return [];
  const conjs = new Map();
  const conjOf = (v) => {
    if (!conjs.has(v.word)) conjs.set(v.word, lang.conjugate(v.word, v.conj || ''));
    return conjs.get(v.word);
  };
  const pairs = [];
  for (const t of tenses) for (const p of persons) pairs.push([t, p]);
  const out = [];
  const seen = new Set();
  let guard = count * 30;
  while (out.length < count && guard-- > 0) {
    const pair = stats ? weighted(pairs.map((x) => [x, weight(stats.slots?.[x.join('.')])]), rnd) : pairs[Math.floor(rnd() * pairs.length)];
    const verb = stats ? weighted(usable.map((v) => [v, weight(stats.verbs?.[v.word])]), rnd) : usable[Math.floor(rnd() * usable.length)];
    const [tense, person] = pair;
    const key = `${verb.word}|${tense}|${person}`;
    if (seen.has(key) && seen.size < usable.length * pairs.length) continue;
    const c = conjOf(verb);
    // weather verbs and the like: only the persons they're used in
    if (c.only && !c.only.includes(person)) continue;
    const answers = lang.formsFor(c, tense, person);
    if (!answers.length) continue;
    seen.add(key);
    out.push({
      verb,
      tense,
      person,
      answers,
      prompt: `${verb.word} · ${personLabel(lang, tense, person)}`,
      label: lang.TENSE[tense]?.en || tense,
      row: rowFor(lang, c, tense, persons),
    });
  }
  return shuffle(out, rnd);
}

function personLabel(lang, tense, person) {
  if (tense === 'ia' || tense === 'in') return { '2s': 'tú', '2v': 'vos', '3s': 'usted', '1p': 'nosotros', '2p': 'vosotros', '3p': 'ustedes' }[person] || person;
  return lang.PERSON[person] || person;
}

/** The whole row for a tense (shown after answering): [[person, form]]. */
function rowFor(lang, conj, tense, persons) {
  return persons.map((p) => [personLabel(lang, tense, p), lang.formFor(conj, tense, p)]).filter(([, f]) => f);
}

function weight(s) {
  if (!s) return 1.5; // never tried: a little more often
  return (s.wrong + 1) / (s.right + 1) + 0.25;
}

/**
 * Checks a typed answer. ok: right; accent: right except for accents (counts as right, with a
 * note); else wrong. "no hables": the "no" may be left out of a negative command.
 */
export function checkAnswer(lang, answers, typed) {
  const t = String(typed || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t) return { ok: false, accent: false, expected: answers[0] };
  for (const a of answers) {
    const al = a.toLowerCase();
    if (t === al || (al.startsWith('no ') && t === al.slice(3))) return { ok: true, accent: false, expected: a };
  }
  for (const a of answers) {
    const al = a.toLowerCase();
    const bare = al.startsWith('no ') ? al.slice(3) : al;
    if (lang.fold(t) === lang.fold(al) || lang.fold(t) === lang.fold(bare)) return { ok: true, accent: true, expected: a };
  }
  return { ok: false, accent: false, expected: answers[0] };
}

/** Counts a drill answer for weak spots. */
export function recordDrill(lib, item, ok) {
  const s = lib.store.kv(KEY) || { slots: {}, verbs: {} };
  const slotKey = `${item.tense}.${item.person}`;
  const bump = (obj, key) => {
    const v = obj[key] || { right: 0, wrong: 0 };
    obj[key] = { right: v.right + (ok ? 1 : 0), wrong: v.wrong + (ok ? 0 : 1) };
  };
  bump(s.slots, slotKey);
  bump(s.verbs, item.verb.word);
  lib.store.kv(KEY, s);
  return s;
}

export function drillStats(lib) {
  return lib.store.kv(KEY) || { slots: {}, verbs: {} };
}

/** The tense/person pairs missed most: [{slot, right, wrong}] worst first. */
export function weakSpots(lib, min = 3) {
  const s = drillStats(lib);
  return Object.entries(s.slots)
    .map(([slot, v]) => ({ slot, ...v, rate: v.wrong / Math.max(1, v.right + v.wrong) }))
    .filter((x) => x.right + x.wrong >= min && x.wrong > 0)
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 6);
}
