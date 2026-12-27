// SPDX-License-Identifier: GPL-3.0-only
//
// Coverage: how many of the most used words you know, from the dictionary's frequency ranks
// (film and TV subtitles, so everyday speech). A word counts as known when you've practiced it
// and got it right (it's through its first day), or marked it known (the little words you know
// already: de, que, la). In your words but not that far yet: learning.

export const TIERS = [1000, 3000, 5000];

/**
 * top: the dictionary's most used words, each spelling once ([{ids, id, word, norm, rank}],
 * Dictionary.topWords). Returns {tiers: [{n, known, learning}], missing: [entries not known or
 * in your words, most used first], status: Map(norm -> known | learning)}.
 */
export function coverage(lib, lang, top, { tiers = TIERS } = {}) {
  const marked = lib.knownNorms();
  const byLemma = new Map();
  const byText = new Map();
  const rankState = (s) => (s === 'known' ? 2 : s === 'learning' ? 1 : 0);
  const put = (map, key, s) => {
    if (key == null || key === '') return;
    if (rankState(s) > rankState(map.get(key))) map.set(key, s);
  };
  for (const w of lib.words()) {
    const c = lib.card(w.id, 'meaning');
    const s = c && c.state === 'review' ? 'known' : 'learning';
    if (w.lemmaId != null) put(byLemma, w.lemmaId, s);
    put(byText, lang.fold(w.text), s);
    if (w.lemma) put(byText, lang.fold(w.lemma), s);
  }
  const status = new Map();
  const missing = [];
  for (const t of top) {
    let s = marked.has(t.norm) ? 'known' : byText.get(t.norm) || '';
    for (const id of t.ids || [t.id]) if (rankState(byLemma.get(id)) > rankState(s)) s = byLemma.get(id);
    if (s) status.set(t.norm, s);
    else missing.push(t);
  }
  const out = tiers.map((n) => {
    const slice = top.slice(0, n);
    let known = 0;
    let learning = 0;
    for (const t of slice) {
      const s = status.get(t.norm);
      if (s === 'known') known++;
      else if (s === 'learning') learning++;
    }
    return { n: Math.min(n, slice.length), known, learning };
  });
  return { tiers: out, missing, status };
}
