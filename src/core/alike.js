// SPDX-License-Identifier: GPL-3.0-only
//
// Look-alikes: words that get mixed up when they're learned at the same time. Two words are
// alike when they're in the same word family (pagar, pago), share a meaning (suponer and
// presumir: "to suppose"), or you've already mixed them up once. A new word waits while a word
// it's alike is still being learned, and comes in once that one has settled (a week or more in
// memory). Related words learned together cause more mix-ups; spaced out, fewer.

// meanings too general to say two words are alike
const GENERIC = new Set(['thing', 'one', 'it', 'something', 'someone', 'somebody', 'stuff', 'way', 'kind', 'type', 'part', 'used', 'also']);
const memo = new Map();

/** "to suppose, to assume (something)" -> ["suppose", "assume"]: the meanings to compare. */
export function meaningKeys(meaning) {
  const m = String(meaning || '');
  if (memo.has(m)) return memo.get(m);
  const out = [];
  for (let p of m.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').split(/[;,/]/)) {
    p = p
      .toLowerCase()
      .replace(/^\s*(to|a|an|the)\s+/, '')
      .replace(/[^a-z' -]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (p.length > 1 && !GENERIC.has(p) && !out.includes(p)) out.push(p);
  }
  if (memo.size > 5000) memo.clear();
  memo.set(m, out);
  return out;
}

/** True when two words are look-alikes (family, shared meaning, or mixed up before). */
export function areAlike(a, b) {
  if (!a || !b || a.id === b.id) return false;
  if (a.lemmaId != null && a.lemmaId === b.lemmaId) return true;
  if (b.lemmaId != null && (a.fam || []).includes(b.lemmaId)) return true;
  if (a.lemmaId != null && (b.fam || []).includes(a.lemmaId)) return true;
  if ((a.mix || []).includes(b.id) || (b.mix || []).includes(a.id)) return true;
  const ka = meaningKeys(a.meaning);
  if (!ka.length) return false;
  const kb = meaningKeys(b.meaning);
  return kb.some((k) => ka.includes(k));
}

/** The first word in others that word is alike, or null. */
export function alikeIn(word, others) {
  for (const o of others) if (areAlike(word, o)) return o;
  return null;
}
