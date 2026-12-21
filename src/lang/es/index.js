// SPDX-License-Identifier: GPL-3.0-only
//
// Spanish, as the app sees a language: how words are matched, how a form leads back to its
// base word, what conjugation tables look like, which voices read it aloud. Another language
// gets its own folder with the same exports (see src/lang/index.js).

import { fold, cleanWord, isWord, words } from './text.js';
import { conjugate, formList, compound, progressive, PERSONS, COMPOUND } from './conjugate.js';
import { verbGuesses, stripClitics, describeNominal } from './lemmatize.js';

export const code = 'es';
export const name = 'Spanish';
export const nativeName = 'Español';
/** Text-to-speech voices to try, best first: Mexican Spanish, then other Latin American, then any. */
export const voices = ['es-MX', 'es-US', 'es-419', 'es-CO', 'es-AR', 'es-ES', 'es'];

export { fold, cleanWord, isWord, words, conjugate, formList };
export { FUNCTION_GLOSS, PHRASE_GLOSS, CLITIC_GLOSS, SUBJECT_PRONOUNS, DETERMINERS, BEFORE_INFINITIVE, englishSlot, pickReading } from './gloss.js';
export { SENDERS, MESSAGE_TEMPLATES, fillTemplate } from './messages.js';

export const TENSE = {
  pres: { en: 'present', es: 'presente' },
  pret: { en: 'preterite', es: 'pretérito' },
  impf: { en: 'imperfect', es: 'imperfecto' },
  fut: { en: 'future', es: 'futuro' },
  cond: { en: 'conditional', es: 'condicional' },
  sp: { en: 'present subjunctive', es: 'presente de subjuntivo' },
  si: { en: 'imperfect subjunctive', es: 'imperfecto de subjuntivo' },
  sis: { en: 'imperfect subjunctive (-se)', es: 'imperfecto de subjuntivo (-se)' },
  sf: { en: 'future subjunctive (old)', es: 'futuro de subjuntivo' },
  ia: { en: 'command', es: 'imperativo' },
  in: { en: 'negative command', es: 'imperativo negativo' },
  ger: { en: 'gerund (-ing)', es: 'gerundio' },
  pp: { en: 'past participle', es: 'participio' },
  inf: { en: 'infinitive', es: 'infinitivo' },
  perf: { en: 'present perfect', es: 'pretérito perfecto' },
  plup: { en: 'past perfect', es: 'pluscuamperfecto' },
  futp: { en: 'future perfect', es: 'futuro perfecto' },
  condp: { en: 'conditional perfect', es: 'condicional perfecto' },
  spp: { en: 'present perfect subjunctive', es: 'pretérito perfecto de subjuntivo' },
  sip: { en: 'past perfect subjunctive', es: 'pluscuamperfecto de subjuntivo' },
  prog: { en: 'present progressive', es: 'presente progresivo' },
};

export const PERSON = {
  '1s': 'yo',
  '2s': 'tú',
  '2v': 'vos',
  '3s': 'él/ella/usted',
  '1p': 'nosotros',
  '2p': 'vosotros',
  '3p': 'ellos/ellas/ustedes',
};
// in commands, the person is the one spoken to
const COMMAND_PERSON = { '2s': 'tú', '2v': 'vos', '3s': 'usted', '1p': 'nosotros', '2p': 'vosotros', '3p': 'ustedes' };

/** "pret.1s" -> "yo · preterite"; "ia.3s" -> "usted · command"; "ger" -> "gerund (-ing)". */
export function slotLabel(slot) {
  const [t, p] = slot.split('.');
  if (t === 'pp' && p) return { fs: 'participle (feminine)', mp: 'participle (plural)', fp: 'participle (feminine plural)' }[p] || 'participle';
  const tense = TENSE[t] ? TENSE[t].en : t;
  if (!p) return tense;
  const person = t === 'ia' || t === 'in' ? COMMAND_PERSON[p] : PERSON[p];
  return `${person} · ${tense}`;
}

/** Persons shown by default (Mexican Spanish): no vos, no vosotros. */
export const DEFAULT_PERSONS = ['1s', '2s', '3s', '1p', '3p'];
export const ALL_PERSONS = PERSONS;

/** Tenses offered in conjugation practice, in the order they're usually learned. */
export const DRILL_TENSES = [
  'pres', 'pret', 'impf', 'fut', 'cond', 'sp', 'si', 'ia', 'in', 'perf', 'plup', 'futp', 'condp', 'spp', 'sip', 'prog',
];
export const DEFAULT_DRILL_TENSES = ['pres', 'pret', 'impf', 'fut'];

/**
 * One cell of practice: the form for a tense and person, or null if the verb has none.
 * Handles the built tenses (perfects, progressive) and negative commands (no + subjunctive).
 */
export function formFor(conj, tense, person) {
  return formsFor(conj, tense, person)[0] || null;
}

/**
 * All forms of a cell, for showing and for checking a typed answer (some verbs have two). A
 * reflexive verb (quedarse) or an idiom with a pronoun (pagarla) comes with its pronouns:
 * me quedo, quédate, no te quedes, me he quedado.
 */
export function formsFor(conj, tense, person) {
  let list;
  if (COMPOUND[tense]) list = [compound(conj, tense, person)];
  else if (tense === 'prog') list = [progressive(conj, person)];
  else if (tense === 'in') list = person === '1s' ? [] : conj.forms[`sp.${person}`] || [];
  else if (tense === 'ia' && person === '1s') list = [];
  else list = conj.forms[`${tense}.${person}`] || [];
  list = list.filter(Boolean);
  const prons = pronounsFor(conj, person);
  if (prons.length) list = list.map((f) => (tense === 'ia' ? attachPronouns(f, prons, person) : `${prons.join(' ')} ${f}`));
  return tense === 'in' ? list.map((f) => `no ${f}`) : list;
}

const REFLEXIVE_PRON = { '1s': 'me', '2s': 'te', '2v': 'te', '3s': 'se', '1p': 'nos', '2p': 'os', '3p': 'se' };

/** The pronouns a verb's forms carry: the reflexive one for the person, then an idiom's own. */
function pronounsFor(conj, person) {
  const out = [];
  if (conj.reflexive) out.push(REFLEXIVE_PRON[person]);
  if (conj.objectPron) out.push(conj.objectPron);
  return out.filter(Boolean);
}

/**
 * A command with pronouns attached, keeping the stress where it was: queda + te -> quédate,
 * quedemos + nos -> quedémonos, quedad + os -> quedaos, da + me + lo -> dámelo, id + os -> idos.
 */
export function attachPronouns(form, prons, person) {
  // where the stress falls before anything changes (quedad: the a), then drop what goes
  const stressed = stressLetter(form);
  let base = form;
  if ((prons[0] === 'nos' || prons[0] === 'se') && person === '1p' && base.endsWith('s')) base = base.slice(0, -1);
  if (prons[0] === 'os' && person === '2p' && base.endsWith('d') && base !== 'id') base = base.slice(0, -1);
  // a written accent that only marks the stress goes; one that splits two vowels (oí, ríe) stays
  const keep = /[íú]/.test(base[stressed]) && (isVowel(base[stressed - 1]) || isVowel(base[stressed + 1]));
  const plain = keep ? base : stripAcute(base);
  const word = plain + prons.join('');
  if (stressLetter(word) === stressed || /[áéíóú]/.test(word[stressed])) return word;
  return word.slice(0, stressed) + ACUTE[word[stressed]] + word.slice(stressed + 1);
}

const ACUTE = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', á: 'á', é: 'é', í: 'í', ó: 'ó', ú: 'ú' };
const PLAIN_VOWEL = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u' };
function isVowel(c) {
  return !!c && 'aeiouáéíóúü'.includes(c);
}
function stripAcute(w) {
  return w.replace(/[áéíóú]/g, (c) => PLAIN_VOWEL[c]);
}

/** Where a word's stress falls: the index of the letter that carries it (or would carry the accent). */
export function stressLetter(word) {
  const w = word.toLowerCase();
  const written = w.search(/[áéíóú]/);
  if (written >= 0) return written;
  // vowel groups (syllable nuclei); u after q/g before e/i is silent; y before a vowel is a consonant
  const groups = [];
  let cur = null;
  for (let i = 0; i < w.length; i++) {
    const c = w[i];
    const silentU = c === 'u' && (w[i - 1] === 'q' || w[i - 1] === 'g') && 'eiéí'.includes(w[i + 1] || '');
    const vowel = isVowel(c) && !silentU ? c : c === 'y' && !isVowel(w[i + 1]) && i > 0 ? 'i' : null;
    if (!vowel) {
      cur = null;
      continue;
    }
    const strong = 'aeo'.includes(vowel);
    if (cur && !(strong && cur.strong)) {
      // a diphthong: the stress goes on the strong vowel, or on the second of two weak ones
      if (strong || !cur.strong) cur.target = i;
      cur.strong = cur.strong || strong;
    } else {
      cur = { target: i, strong };
      groups.push(cur);
    }
  }
  if (!groups.length) return 0;
  const last = w[w.length - 1];
  const pen = /[aeiouns]/.test(last) && groups.length > 1;
  return groups[groups.length - (pen ? 2 : 1)].target;
}

/** A reflexive verb's dictionary word (quedar -> quedarse, reír -> reírse). */
export function reflexiveWord(inf) {
  return `${inf}se`;
}

/** Senses that belong to the reflexive use of a verb (Wiktionary marks them "reflexive"). */
export function isReflexiveSense(sense) {
  return /\b(reflexive|pronominal)\b/i.test(sense?.q || '');
}

/** The pronouns that make a verb reflexive in a phrase (se queda, me quedo). */
export const REFLEXIVE_PRONOUNS = ['me', 'te', 'se', 'nos', 'os'];

/** True when pronouns attached to a form are the verb's own reflexive one (quédate, quedarse). */
export function reflexiveClitics(slots, clitics) {
  if (!clitics || clitics.length !== 1) return false;
  return (slots || []).some((slot) => {
    if (slot === 'inf' || slot === 'ger') return clitics[0] === 'se';
    const [tense, person] = slot.split('.');
    return tense === 'ia' && REFLEXIVE_PRON[person] === clitics[0];
  });
}

/**
 * Guesses for a word: exact words to look for, and verb infinitives that might have produced it.
 * Returns {text, folded, norms: [...], guesses: [{inf, base, clitics}]}.
 */
export function lookupPlan(text) {
  const w = cleanWord(text);
  const folded = fold(w);
  // the word itself and the forms under attached pronouns (dámelo -> da + me + lo)
  const variants = isWord(w) ? stripClitics(folded) : [{ base: folded, clitics: [] }];
  const norms = [...new Set(variants.map((v) => v.base))];
  return { text: w, folded, norms, variants, guesses: isWord(w) ? verbGuesses(w) : [] };
}

/**
 * Confirms a guess for a verb row ({word, conj}): the slots whose form matches.
 * exact: the word as written, accents and all (pagué), to prefer exact matches.
 * Returns {form, slots, clitics} or null.
 */
export function matchVerb(row, folded, exact, clitics = []) {
  const conj = conjugate(row.word, row.conj || '');
  // Written with accents (pagué, from a page): only the forms spelled exactly so. Typed without
  // any (pague): every form it could be, the one spelled so first.
  const accented = /[áéíóúü]/.test(exact) && !clitics.length;
  const hits = [];
  for (const [slot, list] of Object.entries(conj.forms)) {
    for (const f of list) {
      if (fold(f) !== folded) continue;
      hits.push({ slot, f, exact: !clitics.length && f === exact });
    }
  }
  const anyExact = hits.some((h) => h.exact);
  const kept = accented && anyExact ? hits.filter((h) => h.exact) : hits;
  const slots = [];
  for (const h of kept) if (!slots.includes(h.slot)) slots.push(h.slot);
  const form = (kept.find((h) => h.exact) || kept[0] || {}).f || null;
  // pronouns attach only to commands, infinitives and gerunds (dámelo, hacerlo, diciéndole)
  const usable = clitics.length ? slots.filter((x) => x === 'inf' || x === 'ger' || x.startsWith('ia.')) : slots;
  if (!usable.length) return null;
  return { form, slots: tidySlots(usable), clitics, conj };
}

/** Commands repeat subjunctive forms; when both match, the subjunctive and command both stay. */
function tidySlots(slots) {
  const order = ['inf', 'pres', 'pret', 'impf', 'fut', 'cond', 'sp', 'si', 'sis', 'sf', 'ia', 'ger', 'pp'];
  return slots.sort((a, b) => order.indexOf(a.split('.')[0]) - order.indexOf(b.split('.')[0]) || ALL_PERSONS.indexOf(a.split('.')[1]) - ALL_PERSONS.indexOf(b.split('.')[1]));
}

/** "feminine plural of bueno"-style words for a noun or adjective form; "" when it's the word itself. */
export function describeForm(form, lemma) {
  return describeNominal(form, lemma);
}

/** Display name of a part of speech. */
export const POS_LABEL = {
  verb: 'verb', noun: 'noun', adj: 'adjective', adv: 'adverb', prep: 'preposition', pron: 'pronoun',
  conj: 'conjunction', interj: 'interjection', num: 'number', det: 'determiner', art: 'article',
  phrase: 'phrase', proverb: 'saying', name: 'name', contraction: 'contraction', particle: 'particle',
  suffix: 'suffix', prefix: 'prefix',
};

/** "m" -> "masculine" etc. for nouns. */
export function genderLabel(g) {
  if (!g) return '';
  if (g === 'm') return 'masculine';
  if (g === 'f') return 'feminine';
  if (g === 'mf' || g === 'mfequiv') return 'masculine or feminine';
  if (g === 'mfbysense') return 'masculine or feminine by meaning';
  if (g === 'm-p') return 'masculine plural';
  if (g === 'f-p') return 'feminine plural';
  return '';
}

/**
 * Article to show before a noun: el/la/los/las. Feminine words that start with a stressed a take
 * el in the singular: el agua, el hambre, el águila (but la amiga).
 */
export function article(g, word = '') {
  if (g === 'm') return 'el';
  if (g === 'f') return stressedA(word) ? 'el' : 'la';
  if (g === 'm-p') return 'los';
  if (g === 'f-p') return 'las';
  return '';
}

/** Ways to say "the" and "a" with a noun, for checking a typed answer: {the: [...], a: [...]}. */
export function articlesFor(g, word = '') {
  const fem = stressedA(word) ? { the: ['el'], a: ['un', 'una'] } : { the: ['la'], a: ['una'] };
  if (g === 'm') return { the: ['el'], a: ['un'] };
  if (g === 'f') return fem;
  if (g === 'mf' || g === 'mfbysense' || g === 'mfequiv') return { the: [...new Set(['el', ...fem.the])], a: [...new Set(['un', ...fem.a])] };
  if (g === 'm-p') return { the: ['los'], a: ['unos'] };
  if (g === 'f-p') return { the: ['las'], a: ['unas'] };
  return null;
}
export const ARTICLES = ['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas'];

function stressedA(word) {
  const w = String(word || '').toLowerCase().trim();
  if (!w || /\s/.test(w)) return false;
  const at = w.startsWith('ha') || w.startsWith('há') ? 1 : w.startsWith('a') || w.startsWith('á') ? 0 : -1;
  return at >= 0 && stressLetter(w) === at;
}

/**
 * Where a meaning is used, from the dictionary's notes ("Mexico", "Spain"): the app prefers
 * Mexican and Latin American Spanish, so those rank a little higher in English-to-Spanish
 * results and other regions' words a little lower.
 */
export function regionScore(q) {
  const t = String(q || '');
  if (/\b(Mexico|Latin America|Latam|Americas|United States|US)\b/.test(t)) return 4;
  if (/\b(Spain|Argentina|Chile|Peru|Colombia|Venezuela|Cuba|Puerto Rico|Philippines|Uruguay|Bolivia|Ecuador|Paraguay|Dominican Republic|Central America|Caribbean|Andes|Rioplatense|Guatemala|Honduras|Nicaragua|El Salvador|Costa Rica|Panama|Equatorial Guinea|Canary Islands)\b/.test(t)) return -8;
  return 0;
}

/** Words in a sentence that are this word's form (for highlighting): exact text matches. */
export function findInSentence(sentence, form) {
  const f = fold(form);
  return words(sentence).filter((w) => fold(w.word) === f);
}
