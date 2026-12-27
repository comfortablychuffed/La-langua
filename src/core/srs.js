// SPDX-License-Identifier: GPL-3.0-only
//
// Spaced repetition. Each word has a card per way of practicing it (meaning: see Spanish, say
// the meaning; say: see the meaning, say the Spanish; ear: hear it, say the meaning; write: hear
// it, write it). Every answer is "got it" or "missed", so it works the same in the app, in a
// notification and on the home-screen widget.
//
// The timing is FSRS (Free Spaced Repetition Scheduler, version 6, its published default
// parameters): each card has a stability (how many days until the chance of remembering it
// drops to 90%) and a difficulty (1-10). The next review is set for when the chance of
// remembering falls to the retention target (90% unless changed in Settings). Missed: back in
// 10 minutes in the app, with the stability cut. Cards practiced before FSRS keep their
// progress: their interval becomes the stability (see migrateCard).
//
// The first day is different: a new card comes back the same day until it's been right a few
// times (3 unless changed), and once more the next morning; only then does FSRS space it out.
// That's successive relearning (Rawson & Dunlosky 2011: about three right answers at first,
// then spaced reviews, keeps the most for the practice it takes), with a night in between.

import { DAY, MIN, HOUR, startOfDay } from './util.js';

export const MODES = ['meaning', 'say', 'ear', 'write'];
export const MODE_LABEL = { meaning: 'Meaning', say: 'Say it', ear: 'By ear', write: 'Dictation' };
export const MAX_IVL = 3650; // days
export const RETENTIONS = [0.8, 0.85, 0.9, 0.95];

// FSRS-6 default parameters (open-spaced-repetition, as used by Anki and ts-fsrs)
const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
const DECAY = -W[20];
const FACTOR = Math.pow(0.9, 1 / DECAY) - 1;
const S_MIN = 0.001;
const S_MAX = 36500;
const AGAIN = 1;
const GOOD = 3;
const EASY = 4;
// a review day starts at 4 in the morning, so a word due "tomorrow" is ready over breakfast
const DAY_START = 4 * HOUR;
/** Missed, or a new card right but not often enough yet: how soon it may come back. */
export const SOON = 10 * MIN;

const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);

export function cardId(wordId, mode) {
  return `${wordId}:${mode}`;
}

export function newCard(wordId, mode, now = Date.now()) {
  return {
    id: cardId(wordId, mode),
    wordId,
    mode,
    state: 'new', // new | learning | review
    due: now,
    ivl: 0, // days until the next review, as last scheduled
    s: 0, // stability, days (0: not practiced yet)
    d: 0, // difficulty, 1-10
    reps: 0, // correct in a row
    lapses: 0,
    right: 0,
    wrong: 0,
    seen: 0, // first time it was practiced (0 = never)
    last: 0,
  };
}

// ---- the FSRS formulas --------------------------------------------------------------------------

/** The chance (0-1) of remembering a card t days after its last review, with stability s. */
export function forgetting(t, s) {
  return Math.pow(1 + (FACTOR * t) / s, DECAY);
}
function initS(g) {
  return Math.max(W[g - 1], 0.1);
}
function initD(g) {
  return W[4] - Math.exp((g - 1) * W[5]) + 1;
}
function nextD(d, g) {
  const delta = -W[6] * (g - 3);
  const next = d + (delta * (10 - d)) / 9;
  return clamp(W[7] * initD(EASY) + (1 - W[7]) * next, 1, 10);
}
function recallS(d, s, r, g) {
  const easy = g === EASY ? W[16] : 1;
  const hard = g === 2 ? W[15] : 1;
  return clamp(s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1) * hard * easy), S_MIN, S_MAX);
}
function forgetS(d, s, r) {
  return clamp(W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]), S_MIN, S_MAX);
}
function shortTermS(s, g) {
  const sinc = Math.pow(s, -W[19]) * Math.exp(W[17] * (g - 3 + W[18]));
  return clamp(s * (g >= 2 ? Math.max(sinc, 1) : sinc), S_MIN, S_MAX);
}

/**
 * The memory state after an answer. state: {s, d} (null for a first answer); t: whole days since
 * the last review (0: the same day); g: 1 again ... 4 easy. Returns {s, d}.
 */
export function nextState(state, t, g) {
  if (!state || !(state.s > 0)) return { s: initS(g), d: clamp(initD(g), 1, 10) };
  const { s, d } = state;
  const r = forgetting(t, s);
  let next;
  if (t === 0) next = shortTermS(s, g);
  else if (g === AGAIN) next = clamp(s / Math.exp(W[17] * W[18]), S_MIN, forgetS(d, s, r));
  else next = recallS(d, s, r, g);
  return { s: next, d: nextD(d, g) };
}

/** Days until the chance of remembering falls to the retention target (at least 1). */
export function intervalFor(s, retention = 0.9, maxIvl = MAX_IVL) {
  const modifier = (Math.pow(retention, 1 / DECAY) - 1) / FACTOR;
  return clamp(Math.round(s * modifier), 1, maxIvl);
}

/** A little spread so words learned together don't all come back on one day (as FSRS does it). */
export function fuzzed(ivl, elapsed, maxIvl = MAX_IVL, rnd = Math.random) {
  if (ivl < 2.5) return Math.round(ivl);
  const ranges = [
    [2.5, 7, 0.15],
    [7, 20, 0.1],
    [20, Infinity, 0.05],
  ];
  let delta = 1;
  for (const [start, end, f] of ranges) delta += f * Math.max(Math.min(ivl, end) - start, 0);
  let lo = Math.max(2, Math.round(ivl - delta));
  const hi = Math.min(Math.round(ivl + delta), maxIvl);
  if (ivl > elapsed) lo = Math.max(lo, elapsed + 1);
  lo = Math.min(lo, hi);
  return Math.floor(rnd() * (hi - lo + 1) + lo);
}

/** Whole calendar days between two times (local days: 11 pm to 1 am is one day). */
export function daysBetween(a, b) {
  return Math.max(0, Math.round((startOfDay(b) - startOfDay(a)) / DAY));
}

/**
 * A card practiced before FSRS (it has an interval and an ease, no stability): the stability
 * becomes its interval (it was due when the chance of remembering was about 90%), and the
 * difficulty comes from its ease, the way Anki converts its own cards. New cards stay as they are.
 */
export function migrateCard(card) {
  if (!card || card.state === 'new' || card.s > 0) return card;
  const c = { ...card };
  if (c.state === 'review' && c.ivl > 0) {
    const s = Math.max(c.ivl, 0.1);
    const ease = c.ease || 2.5;
    const d = 11 - (ease - 1) / (Math.exp(W[8]) * Math.pow(s, -W[9]) * Math.expm1(0.1 * W[10]));
    c.s = s;
    c.d = clamp(d, 1, 10);
  } else {
    // learning: just missed
    c.s = initS(AGAIN);
    c.d = clamp(initD(AGAIN), 1, 10);
  }
  return c;
}

/** The review day a time belongs to (it starts at 4 in the morning, not at midnight). */
function reviewDay(ms) {
  return startOfDay(ms - DAY_START);
}

/** Still being learned for the first time: new, or practiced but never spaced out yet. */
export function isFirstLearning(card) {
  return card.state === 'new' || (card.state === 'learning' && !card.lapses);
}

/** When the practice day of a time ends: the next 4 in the morning. */
export function dayEnd(ms) {
  return startOfDay(reviewDay(ms) + DAY + 2 * HOUR) + DAY_START;
}

/**
 * On its first day, how many right answers a card still needs before it's spaced out (0 once
 * it has them, or from the second day on). dayOne: how many it needs in all.
 */
export function dayOneLeft(card, dayOne = 1, now = Date.now()) {
  if (!isFirstLearning(card)) return 0;
  if (card.state !== 'new' && card.seen && reviewDay(card.seen) !== reviewDay(now)) return 0;
  return Math.max(0, dayOne - (card.right || 0));
}

/**
 * The card after an answer. ok: true got it, false missed. rnd: for the spread of intervals.
 * opts: {retention (0.8-0.97), maxIvl (days), dayOne: right answers a new card needs on its
 * first day, nextMorning: a new card comes back the next morning before it's spaced out}.
 */
export function grade(card, ok, now = Date.now(), rnd = Math.random, { retention = 0.9, maxIvl = MAX_IVL, dayOne = 1, nextMorning = false } = {}) {
  const c = migrateCard({ ...card });
  const g = ok ? GOOD : AGAIN;
  const first = c.state === 'new' || !(c.s > 0);
  const early = isFirstLearning(c);
  const t = first || !c.last ? 0 : daysBetween(c.last, now);
  const next = nextState(first ? null : { s: c.s, d: c.d }, t, g);
  c.s = next.s;
  c.d = next.d;
  c.last = now;
  if (!c.seen) c.seen = now;
  if (ok) {
    c.right++;
    c.reps++;
    const firstDay = early && reviewDay(c.seen) === reviewDay(now);
    if (firstDay && c.right < dayOne) {
      // day one: right, but not often enough yet
      c.ivl = 0;
      c.state = 'learning';
      c.due = now + SOON;
    } else {
      const ivl = fuzzed(intervalFor(c.s, clamp(retention, 0.7, 0.99), maxIvl), t, maxIvl, rnd);
      const morning = firstDay && nextMorning && ivl > 1;
      c.ivl = morning ? 1 : ivl;
      c.state = 'review';
      // the next morning is the next 4 am (practicing at 1 am, that's the same date)
      c.due = morning ? dayEnd(now) : startOfDay(now + ivl * DAY) + DAY_START;
    }
  } else {
    c.wrong++;
    if (c.state === 'review') c.lapses++;
    c.reps = 0;
    c.ivl = 0;
    c.state = 'learning';
    c.due = now + SOON;
  }
  delete c.ease;
  return c;
}

export function isDue(card, now = Date.now()) {
  return card.state !== 'new' && card.due <= now;
}

/** Struggling: missed more than it's right lately, or missed again after being learned. */
export function isStruggling(card) {
  return card.lapses >= 2 || (card.wrong >= 3 && card.wrong > card.right);
}

/** Mostly learned: it stays in memory for a week or more. */
export function isSettled(card) {
  return !!card && card.state === 'review' && (card.s || card.ivl || 0) >= 7;
}

/** The chance (0-1) of remembering it now; null for a new card. */
export function recall(card, now = Date.now()) {
  const c = migrateCard(card);
  if (!c || c.state === 'new' || !(c.s > 0)) return null;
  return forgetting(Math.max(0, (now - c.last) / DAY), c.s);
}

/** 0-100: how well it's known, for lists and stats. */
export function strength(card) {
  if (!card || card.state === 'new') return 0;
  if (card.state === 'learning') return 10;
  return Math.min(100, Math.round(20 + Math.log2(1 + card.ivl) * 12));
}
