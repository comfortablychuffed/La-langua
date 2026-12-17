// SPDX-License-Identifier: GPL-3.0-only
// Spanish text helpers: the plain form used to look words up (no accents, lower case), and
// splitting text into words. Shared by the app and the dictionary build.

const COMBINING = /[\u0300-\u036f]/g;

/** "Pagué" -> "pague", "niño" -> "nino", "Ñandú" -> "nandu": how words are matched when looking up. */
export function fold(s) {
  return String(s || '').normalize('NFD').replace(COMBINING, '').toLowerCase();
}

/** Lower case, accents kept, trimmed of the punctuation around a word: "¿Pagaste?" -> "pagaste". */
export function cleanWord(s) {
  return String(s || '')
    .normalize('NFC')
    .trim()
    .replace(/^[\s"'“”‘’«»¿¡(\[{.,;:!?…\-–—*_/\\]+/u, '')
    .replace(/[\s"'“”‘’«»¿¡)\]}.,;:!?…\-–—*_/\\]+$/u, '')
    .toLowerCase();
}

/** True for a single word (letters, maybe an apostrophe or hyphen inside), false for a phrase. */
export function isWord(s) {
  return /^[\p{L}][\p{L}'’-]*$/u.test(s);
}

/** Words in a sentence, in order, with where each starts: [{word, start, end}]. */
export function words(text) {
  const out = [];
  const re = /[\p{L}][\p{L}'’-]*/gu;
  let m;
  while ((m = re.exec(text))) {
    // a hyphen or apostrophe at the end belongs to punctuation, not the word
    let w = m[0].replace(/['’-]+$/u, '');
    out.push({ word: w, start: m.index, end: m.index + w.length });
  }
  return out;
}

/** True when the two strings are the same apart from accents and case. */
export function sameFolded(a, b) {
  return fold(a) === fold(b);
}
