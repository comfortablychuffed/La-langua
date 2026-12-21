// SPDX-License-Identifier: GPL-3.0-only
//
// Checking typed answers. "Say it" cards typed: the Spanish for a meaning, with the article for
// a noun (la cuenta: practicing the word practices its gender); a missing accent still counts as
// right, with a note. Dictation: what was heard, word for word, punctuation and capitals aside.
// The same rules run on the Android side for answers typed into a notification (Answer.java).

/** Lower case, single spaces, without the punctuation around it ("¿La cuenta?" -> "la cuenta"). */
export function norm(s) {
  return String(s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\s\u00a0]+/g, ' ')
    .replace(/^[\s"'“”‘’«»¿¡.,;:!?…()-]+/u, '')
    .replace(/[\s"'“”‘’«»¿¡.,;:!?…()-]+$/u, '')
    .trim();
}

/**
 * What a "say it" card expects for a word: {main, accept, bare, needArticle}. main: the answer
 * to show (la cuenta); accept: every right answer (la cuenta, una cuenta); bare: the word without
 * its article (cuenta), to tell "you left out the article" from a wrong word.
 */
export function expectedFor(lang, word, { needArticle = true } = {}) {
  const text = norm(word.text);
  // "ahorita / ahora", "techo, cielo raso": either one
  const options = text.split(/\s*[/,]\s*/).filter(Boolean);
  const accept = new Set();
  const bare = new Set();
  let main = text;
  let article = false;
  const ARTS = lang.ARTICLES || [];
  const arts = word.pos === 'noun' ? lang.articlesFor?.(word.g, options[0]) : null;
  for (const o of options) {
    const first = o.split(' ')[0];
    if (ARTS.includes(first) && o.includes(' ')) {
      // already written with its article (imported as "la casa")
      accept.add(o);
      bare.add(o.slice(first.length + 1));
      article = true;
      continue;
    }
    if (arts) {
      for (const a of [...arts.the, ...arts.a]) accept.add(`${a} ${o}`);
      bare.add(o);
      article = true;
      if (!needArticle) accept.add(o);
    } else accept.add(o);
  }
  if (arts && options.length) main = `${lang.article(word.g, options[0]) || arts.the[0]} ${options[0]}`;
  return { main, accept: [...accept], bare: [...bare], needArticle: needArticle && article };
}

/**
 * Checks what was typed against expectedFor(). Returns {ok, accent (right but for an accent),
 * article: 'missing' | 'wrong' | '', close (one or two letters off), expected}.
 */
export function checkTyped(lang, exp, typed) {
  const t = norm(typed);
  const out = { ok: false, accent: false, article: '', close: false, expected: exp.main, typed: t };
  if (!t) return out;
  if (exp.accept.includes(t)) return { ...out, ok: true };
  const f = lang.fold(t);
  const hit = exp.accept.find((a) => lang.fold(a) === f);
  if (hit) return { ...out, ok: true, accent: true, expected: hit };
  const bares = exp.bare.map((b) => lang.fold(b));
  if (exp.needArticle) {
    if (bares.includes(f)) return { ...out, article: 'missing' };
    const m = /^(\S+) (.+)$/.exec(f);
    if (m && (lang.ARTICLES || []).includes(m[1]) && bares.includes(m[2])) return { ...out, article: 'wrong' };
  }
  out.close = exp.accept.some((a) => editDistance(lang.fold(a), f) <= (f.length > 5 ? 2 : 1)) || bares.some((b) => editDistance(b, f) <= (f.length > 5 ? 2 : 1));
  return out;
}

/**
 * Dictation: the words heard against the words typed. Returns {ok, accent, words: [{text,
 * ok, accent}]} for the heard text. Right when every word matches (accents aside, with a note);
 * a noun heard with its article ("la cuenta") may be typed with or without it.
 */
export function checkDictation(lang, heard, typed) {
  const want = norm(heard).split(' ').filter(Boolean);
  let got = norm(typed)
    .replace(/[.,;:!?¿¡"“”«»]/g, ' ')
    .split(' ')
    .filter(Boolean);
  const clean = (w) => w.replace(/[.,;:!?¿¡"“”«»]/g, '');
  const wantClean = want.map(clean).filter(Boolean);
  if (wantClean.length === 2 && got.length === 1 && (lang.ARTICLES || []).includes(wantClean[0])) got = [wantClean[0], ...got];
  const words = wantClean.map((w, i) => {
    const g = got[i] || '';
    if (g === w) return { text: w, ok: true, accent: false };
    if (g && lang.fold(g) === lang.fold(w)) return { text: w, ok: true, accent: true };
    return { text: w, ok: false, accent: false, typed: g };
  });
  const ok = got.length === wantClean.length && words.every((w) => w.ok);
  return { ok, accent: ok && words.some((w) => w.accent), words };
}

/** Another word in the library that what was typed is (a mix-up), or null. */
export function typedOtherWord(lib, lang, typed, notId) {
  const t = lang.fold(norm(typed));
  if (!t) return null;
  const ARTS = lang.ARTICLES || [];
  const m = /^(\S+) (.+)$/.exec(t);
  const plain = m && ARTS.includes(m[1]) ? m[2] : t;
  return (
    lib.words().find((w) => {
      if (w.id === notId) return false;
      const opts = lang
        .fold(norm(w.text))
        .split(/\s*[/,]\s*/)
        .map((o) => {
          const x = /^(\S+) (.+)$/.exec(o);
          return x && ARTS.includes(x[1]) ? x[2] : o;
        });
      return opts.includes(plain) || (w.lemma && lang.fold(w.lemma) === plain);
    }) || null
  );
}

/** Letters to change to get from a to b (Levenshtein), for "close!" */
export function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
