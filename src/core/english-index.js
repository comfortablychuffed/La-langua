// SPDX-License-Identifier: GPL-3.0-only
//
// English to Spanish: the dictionary's meanings indexed by their English words, so "ceiling"
// finds techo. The dictionary build (scripts/dict) writes the index with englishRows(); a search
// cuts the typed English up the same way (englishQuery) and ranks what it finds (rankEnglish).
// Shared by the build and the app so the two always cut words up alike.

// words that say nothing about a meaning on their own
const STOP = new Set(
  "a an the to of in on at for with by from as or and be is are was were it its into up out off over about than that this these those which who whom what when where how not no very more most less some any someone something somebody one oneself one's someone's etc".split(
    ' ',
  ),
);
// a particle after a verb: "look at" is still a way to say "look"
const PARTICLE = /\s+(at|for|up|out|on|off|in|into|over|after|to|with|about|around|down|away|back|along|through)$/;
// meanings that only point at another word: "plural of ...", "alternative form of ..."
const POINTER = /^(\{\{|(inflection|plural|feminine|masculine|alternative|obsolete|archaic|misspelling|diminutive|augmentative|superlative|form|apocopic|eye dialect|abbreviation|initialism|acronym|clipping|contraction|nonstandard|pronunciation spelling|alternative spelling|past participle|gerund|present participle|singular|female equivalent|male equivalent|synonym)( [a-z]+)* of\b)/i;
const MAX_SENSES = 6;

/** "to pay [+le (someone)], settle" -> ["pay", "settle"]: the short English phrases of a meaning. */
export function glossSegments(gloss) {
  const g = String(gloss || '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\([^)]*\)/g, '');
  const out = [];
  for (let p of g.split(/[;,/]/)) {
    p = p
      .trim()
      .toLowerCase()
      .replace(/^(to|a|an|the)\s+/, '')
      .replace(/[^a-z' -]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (p && p.split(' ').length <= 5) out.push(p);
  }
  return out;
}

/**
 * Index rows for one dictionary word: [term, sense, kind] where kind 0 is a whole phrase of a
 * meaning ("ceiling"), 1 the phrase without its particle ("look" from "look at"), 2 a word inside
 * a longer phrase ("ceiling" in "glass ceiling"). lemma: {pos, senses: [[gloss, q, syn]]}.
 */
export function englishRows(lemma) {
  if (!lemma || lemma.pos === 'name') return [];
  const out = new Map();
  const add = (term, s, k) => {
    const key = `${term}|${s}|${k}`;
    if (!out.has(key)) out.set(key, [term, s, k]);
  };
  (lemma.senses || []).slice(0, MAX_SENSES).forEach((sense, s) => {
    const gloss = Array.isArray(sense) ? sense[0] : sense?.gloss;
    if (!gloss || POINTER.test(String(gloss).trim())) return;
    for (const seg of glossSegments(gloss)) {
      add(seg, s, 0);
      const head = seg.replace(PARTICLE, '');
      if (head && head !== seg) add(head, s, 1);
      const words = seg.split(' ');
      if (words.length > 1) for (const w of new Set(words)) if (w.length > 1 && !STOP.has(w) && w !== head) add(w, s, 2);
    }
  });
  return [...out.values()];
}

/** What was typed, ready to look up: {term, verb (it started with "to"), words}. */
export function englishQuery(text) {
  let t = String(text || '')
    .toLowerCase()
    .replace(/[^a-z' -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const verb = /^to\s/.test(t);
  t = t.replace(/^(to|a|an|the)\s+/, '').trim();
  const words = t.split(' ').filter((w) => w && !STOP.has(w));
  return { term: t, verb, words };
}

/**
 * Ranks one index hit. row: {k, s (sense), pos, rank, senses: [{gloss, q}]}; query from
 * englishQuery. regionScore(qualifiers): the language's preference for where a word is used.
 * Higher is better.
 */
export function rankEnglish(row, query, regionScore = () => 0) {
  const sense = row.senses?.[row.s] || { gloss: '', q: '' };
  let score = row.k === 0 ? 100 : row.k === 1 ? 85 : 40;
  // a phrase made of more words than were typed matches less well
  if (row.k === 2) {
    const segs = glossSegments(sense.gloss);
    const hit = segs.find((x) => x.split(' ').includes(query.term)) || '';
    score -= Math.min(20, 4 * Math.max(0, hit.split(' ').length - 2));
  }
  score += [20, 12, 6][row.s] || 0;
  // the first phrase of the meaning is the main one
  if (glossSegments(sense.gloss)[0] === query.term) score += 6;
  score += row.rank ? 30 - 6 * Math.log10(row.rank) : -5;
  if (query.verb) score += row.pos === 'verb' ? 20 : -20;
  if (row.pos === 'phrase' || row.pos === 'proverb') score -= 15;
  const q = sense.q || '';
  if (/\b(obsolete|archaic|dated)\b/i.test(q)) score -= 20;
  if (/\brare\b/i.test(q)) score -= 10;
  return score + regionScore(q);
}
