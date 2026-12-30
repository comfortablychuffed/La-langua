// SPDX-License-Identifier: GPL-3.0-only
//
// Words as places in the dictionary, for sharing a whole word list in one QR code (share.js).
// Place 0 is the most used word, 1 the next, and so on; the entries without a rank follow by
// their number. Both phones have the same dictionary, so a place says which word it is, and a
// sorted list of places packs very small: most words people keep are among the most used, so the
// steps from one to the next are short.

/** A checksum (FNV-1a, 32 bits) over numbers and text. */
function fnv(parts) {
  let h = 0x811c9dc5;
  const byte = (b) => {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const p of parts) {
    if (typeof p === 'number') for (let s = 0; s < 24; s += 8) byte((p >>> s) & 255);
    else for (const b of new TextEncoder().encode(p)) byte(b);
  }
  return h;
}

export class Places {
  /** total: how many entries (numbered from 1); ranked: the ids of the ranked ones, most used first; sample: some words. */
  constructor(total, ranked, sample = []) {
    this.total = total;
    this.ranked = ranked;
    this.byId = new Map(ranked.map((id, i) => [id, i]));
    this.sorted = ranked.slice().sort((a, b) => a - b);
    // two phones with the same mark have the same words at the same places
    this.mark = fnv([total, ranked.length, ...ranked, ...sample]);
  }

  /** From the dictionary; null when its entries aren't numbered 1, 2, 3... */
  static async from(db) {
    const [n] = await db.all('SELECT count(*) AS n, min(id) AS lo, max(id) AS hi FROM lemma', []);
    if (!n || n.lo !== 1 || n.hi !== n.n) return null;
    const ranked = await db.all('SELECT id FROM lemma WHERE rank IS NOT NULL ORDER BY rank, id', []);
    const sample = await db.all('SELECT word FROM lemma WHERE id % 211 = 0 ORDER BY id', []);
    return new Places(n.n, ranked.map((r) => Number(r.id)), sample.map((r) => r.word));
  }

  /** How many ranked entries have a smaller number than id. */
  below(id) {
    let lo = 0;
    let hi = this.sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.sorted[mid] < id) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** The place of the entry with this id, or -1. */
  of(id) {
    if (!Number.isInteger(id) || id < 1 || id > this.total) return -1;
    return this.byId.get(id) ?? this.ranked.length + id - 1 - this.below(id);
  }

  /** The entry at a place, or 0. */
  id(place) {
    if (!Number.isInteger(place) || place < 0 || place >= this.total) return 0;
    if (place < this.ranked.length) return this.ranked[place];
    const want = place - this.ranked.length; // this many unranked entries come before it
    let lo = 1;
    let hi = this.total;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (mid - this.below(mid + 1) >= want + 1) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
}

// Steps between places are written as Rice codes: the step's high part in ones, a zero, then its
// low bits, how many of them following the last steps' size (whole numbers only, so every phone
// comes to the same). A step too long for that: 24 ones, then the step itself in 20 bits.
const LONG = 24;
const RAW = 20;
const low = (mean) => 31 - Math.clz32(Math.max(1, (mean * 13) >> 8));
const follow = (mean, step) => mean - (mean >> 3) + (step << 1);
const START = 64 << 4;

/** Places, sorted, each once -> bytes. */
export function packPlaces(places) {
  const out = [];
  let acc = 0;
  let n = 0;
  const bit = (b) => {
    acc = (acc << 1) | b;
    if (++n === 8) {
      out.push(acc);
      acc = 0;
      n = 0;
    }
  };
  const bits = (v, k) => {
    for (let i = k - 1; i >= 0; i--) bit((v >>> i) & 1);
  };
  let last = -1;
  let mean = START;
  for (const p of places) {
    const step = p - last - 1;
    last = p;
    const k = low(mean);
    const q = step >>> k;
    for (let i = 0; i < Math.min(q, LONG); i++) bit(1);
    if (q < LONG) {
      bit(0);
      bits(step, k);
    } else bits(step, RAW);
    mean = follow(mean, step);
  }
  while (n) bit(0);
  return Uint8Array.from(out);
}

/** Bytes -> that many places; throws when they don't hold them. */
export function unpackPlaces(bytes, count) {
  let at = 0;
  const bit = () => {
    if (at >= bytes.length * 8) throw new Error('cut short');
    const b = (bytes[at >> 3] >> (7 - (at & 7))) & 1;
    at++;
    return b;
  };
  const bits = (k) => {
    let v = 0;
    for (let i = 0; i < k; i++) v = (v << 1) | bit();
    return v;
  };
  const out = [];
  let last = -1;
  let mean = START;
  while (out.length < count) {
    const k = low(mean);
    let q = 0;
    while (q < LONG && bit()) q++;
    const step = q < LONG ? (q << k) | bits(k) : bits(RAW);
    last += step + 1;
    out.push(last);
    mean = follow(mean, step);
  }
  return out;
}
