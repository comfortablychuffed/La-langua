// SPDX-License-Identifier: GPL-3.0-only
//
// From a word as it appears in text to its base word: dijeron -> decir, dámelo -> dar,
// hinchas -> hincha, buenas -> bueno. Verbs are found by guessing the infinitive from the
// ending (a short list of candidates) and then conjugating each candidate to confirm the form
// is really one of its forms, so a guess can never produce a wrong answer, only a miss.
// Forms no guess reaches (fui, voy, quepo, tendré) come from the dictionary's form index;
// the dictionary build checks that every form Wiktionary lists is reachable one way or the other.

import { fold } from './text.js';

export const CLITICS = ['me', 'te', 'se', 'nos', 'os', 'lo', 'la', 'los', 'las', 'le', 'les'];

/**
 * A folded word with pronouns attached (dámelo, hacerlo, diciéndole, sentémonos, sentaos)
 * -> the verb forms underneath it: [{base, clitics}]. Includes the word itself (no clitics).
 */
export function stripClitics(word) {
  const out = [{ base: word, clitics: [] }];
  const seen = new Set([word]);
  const visit = (w, taken) => {
    if (taken.length >= 3) return;
    for (const c of CLITICS) {
      if (!w.endsWith(c) || w.length - c.length < 1) continue;
      const rest = w.slice(0, -c.length);
      const clitics = [c, ...taken];
      const add = (base) => {
        if (seen.has(base + '|' + clitics.join(' '))) return;
        seen.add(base + '|' + clitics.join(' '));
        out.push({ base, clitics });
      };
      // only after a form that can carry pronouns: infinitive (-r), gerund (-ndo), or a command
      // sentemos + nos -> sentémonos: the command loses its s before nos
      if ((c === 'nos' || c === 'os') && rest.endsWith('mo')) add(rest + 's');
      // sentad + os -> sentaos; id + os -> idos: the command loses its d before os
      if (c === 'os' && /[aei]$/.test(rest)) add(rest + 'd');
      add(rest);
      visit(rest, clitics);
    }
  };
  visit(word, []);
  return out;
}

// Regular endings, folded, with the verb classes that use them. Built from the endings tables
// in conjugate.js plus the future/conditional (which attach to the whole infinitive), the
// participle's other endings, and the spellings after a vowel or ñ/ll (leyó, tañó).
const RAW = {
  ar: [
    'o', 'as', 'a', 'amos', 'ais', 'an', 'e', 'aste', 'asteis', 'aron', 'aba', 'abas', 'abamos', 'abais', 'aban',
    'es', 'emos', 'eis', 'en', 'ara', 'aras', 'aramos', 'arais', 'aran', 'ase', 'ases', 'asemos', 'aseis', 'asen',
    'are', 'ares', 'aremos', 'areis', 'aren', 'ad', 'ando', 'ado', 'ada', 'ados', 'adas', 'ar',
    'aria', 'arias', 'ariamos', 'ariais', 'arian',
  ],
  er: [
    'o', 'es', 'e', 'emos', 'eis', 'en', 'i', 'iste', 'io', 'imos', 'isteis', 'ieron', 'ia', 'ias', 'iamos', 'iais', 'ian',
    'a', 'as', 'amos', 'ais', 'an', 'iera', 'ieras', 'ieramos', 'ierais', 'ieran', 'iese', 'ieses', 'iesemos', 'ieseis', 'iesen',
    'iere', 'ieres', 'ieremos', 'iereis', 'ieren', 'ed', 'iendo', 'ido', 'ida', 'idos', 'idas', 'er',
    'ere', 'eras', 'era', 'eremos', 'ereis', 'eran', 'eria', 'erias', 'eriamos', 'eriais', 'erian',
    // after a vowel (leyó, leyendo) or ñ/ll (tañó, tañendo)
    'yo', 'yeron', 'yera', 'yeras', 'yeramos', 'yerais', 'yeran', 'yese', 'yeses', 'yesemos', 'yeseis', 'yesen',
    'yere', 'yeres', 'yeremos', 'yereis', 'yeren', 'yendo', 'endo', 'eron', 'ese', 'eses', 'esemos', 'eseis', 'esen', 'eramos', 'erais',
  ],
  ir: [
    'o', 'es', 'e', 'imos', 'is', 'en', 'i', 'iste', 'io', 'isteis', 'ieron', 'ia', 'ias', 'iamos', 'iais', 'ian',
    'a', 'as', 'amos', 'ais', 'an', 'iera', 'ieras', 'ieramos', 'ierais', 'ieran', 'iese', 'ieses', 'iesemos', 'ieseis', 'iesen',
    'iere', 'ieres', 'ieremos', 'iereis', 'ieren', 'id', 'iendo', 'ido', 'ida', 'idos', 'idas', 'ir',
    'ire', 'iras', 'ira', 'iremos', 'ireis', 'iran', 'iria', 'irias', 'iriamos', 'iriais', 'irian',
    'yo', 'yeron', 'yera', 'yeras', 'yeramos', 'yerais', 'yeran', 'yese', 'yeses', 'yesemos', 'yeseis', 'yesen',
    'yere', 'yeres', 'yeremos', 'yereis', 'yeren', 'yendo', 'endo', 'eron', 'ese', 'eses', 'esemos', 'eseis', 'esen', 'era', 'eras', 'eramos', 'erais', 'eran',
  ],
};
// future and conditional: the whole infinitive + é, ás, á, emos, éis, án / ía ...
for (const cls of ['ar', 'er', 'ir']) {
  for (const e of ['e', 'as', 'a', 'emos', 'eis', 'an', 'ia', 'ias', 'iamos', 'iais', 'ian']) RAW[cls].push(cls + e);
}

const ENDINGS = new Map(); // ending -> Set of classes
for (const [cls, list] of Object.entries(RAW)) {
  for (const e of list) {
    if (!ENDINGS.has(e)) ENDINGS.set(e, new Set());
    ENDINGS.get(e).add(cls);
  }
}
const ENDING_LIST = [...ENDINGS.keys()].sort((a, b) => b.length - a.length);

function replaceLast(s, from, to) {
  const i = s.lastIndexOf(from);
  return i < 0 ? null : s.slice(0, i) + to + s.slice(i + from.length);
}

/** Stems a changed stem may have come from: pienso -> pens, pido -> ped, busqu -> busc ... */
function stemSources(stem) {
  const out = new Set([stem]);
  const ortho = (s) => {
    const r = [s];
    const tail = (from, to) => {
      if (s.endsWith(from)) r.push(s.slice(0, -from.length) + to);
    };
    tail('qu', 'c'); // busqué
    tail('gu', 'g'); // llegué
    tail('c', 'z'); // empecé
    tail('z', 'c'); // venzo
    tail('zc', 'c'); // conozco
    tail('j', 'g'); // cojo
    tail('g', 'gu'); // sigo, distingo
    tail('c', 'qu'); // delinco
    tail('y', ''); // construyo, leyó (stem le-y)
    tail('uy', 'u');
    return r;
  };
  const vowel = (s) => {
    const r = [s];
    const add = (x) => x && r.push(x);
    add(replaceLast(s, 'ie', 'e')); // pienso
    add(replaceLast(s, 'ie', 'i')); // adquiero
    add(replaceLast(s, 'ue', 'o')); // cuento, avergüenzo
    add(replaceLast(s, 'ue', 'u')); // juego
    if (s.startsWith('hue')) add('o' + s.slice(3)); // huelo
    if (s.startsWith('ye')) add('e' + s.slice(2)); // yerro
    add(replaceLast(s, 'i', 'e')); // pido, sintió, río
    add(replaceLast(s, 'u', 'o')); // durmió
    return r;
  };
  for (const a of ortho(stem)) for (const b of vowel(a)) for (const c of ortho(b)) out.add(c);
  return out;
}

/**
 * Possible infinitives (folded) for a folded word that might be a regular, stem-changing or
 * spelling-changing verb form. Over-generates on purpose: each one is checked by conjugating.
 */
export function verbCandidates(word) {
  const out = new Set();
  for (const e of ENDING_LIST) {
    if (!word.endsWith(e)) continue;
    const stem = word.slice(0, -e.length);
    if (!stem) continue;
    for (const cls of ENDINGS.get(e)) {
      for (const s of stemSources(stem)) {
        if (!s) continue;
        out.add(s + cls);
      }
    }
  }
  return out;
}

/** Folded word -> folded candidate infinitives, also through attached pronouns: {inf, base, clitics}. */
export function verbGuesses(word) {
  const w = fold(word);
  const out = [];
  const seen = new Set();
  for (const { base, clitics } of stripClitics(w)) {
    for (const inf of verbCandidates(base)) {
      const key = inf + '|' + base;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ inf, base, clitics });
    }
  }
  return out;
}

/**
 * How a noun or adjective form relates to its base word, in plain words:
 * ("buenas", "bueno") -> "feminine plural"; ("hinchas", "hincha") -> "plural"; else "".
 */
export function describeNominal(form, lemma) {
  const f = fold(form);
  const l = fold(lemma);
  if (f === l) return '';
  const plural = f.endsWith('s') && !l.endsWith('s') ? true : f.endsWith('es') && l.endsWith('s') ? false : f.endsWith('s');
  const fBase = plural ? f.replace(/e?s$/, '') : f;
  const feminine = fBase.endsWith('a') && !l.endsWith('a');
  if (feminine && plural) return 'feminine plural';
  if (feminine) return 'feminine';
  if (plural) return 'plural';
  return 'form';
}
