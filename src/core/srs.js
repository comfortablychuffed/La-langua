// SPDX-License-Identifier: GPL-3.0-only
//
// Spaced repetition. Each word has a card per way of practicing it (meaning: see Spanish, say
// the meaning; say: see the meaning, say the Spanish; ear: hear it, say the meaning). Every
// answer is "got it" or "missed", so it works the same in the app and in a notification.
// Got it: the next time is further away (1 day, 3 days, then about 2.5x each time).
// Missed: back in 10 minutes in the app, and the gap starts over.

import { DAY, MIN } from './util.js';

export const MODES = ['meaning', 'say', 'ear'];
export const MODE_LABEL = { meaning: 'Meaning', say: 'Say it', ear: 'By ear' };
const START_EASE = 2.5;
const MIN_EASE = 1.3;
const MAX_IVL = 365; // days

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
    ivl: 0, // days
    ease: START_EASE,
    reps: 0, // correct in a row
    lapses: 0,
    right: 0,
    wrong: 0,
    seen: 0, // first time it was practiced (0 = never)
    last: 0,
  };
}

/** The card after an answer. ok: true got it, false missed. rnd for the small random spread. */
export function grade(card, ok, now = Date.now(), rnd = Math.random) {
  const c = { ...card };
  c.last = now;
  if (!c.seen) c.seen = now;
  if (ok) {
    c.right++;
    if (c.reps === 0) c.ivl = 1;
    else if (c.reps === 1) c.ivl = 3;
    else c.ivl = Math.max(c.ivl + 1, Math.round(c.ivl * c.ease));
    c.ivl = Math.min(c.ivl, MAX_IVL);
    c.reps++;
    c.state = 'review';
    const spread = 1 + (rnd() * 0.1 - 0.05); // ±5% so a batch doesn't come back on one day
    c.due = now + Math.round(c.ivl * DAY * spread);
  } else {
    c.wrong++;
    if (c.state === 'review') c.lapses++;
    c.reps = 0;
    c.ivl = 0;
    c.ease = Math.max(MIN_EASE, c.ease - 0.2);
    c.state = 'learning';
    c.due = now + 10 * MIN;
  }
  return c;
}

export function isDue(card, now = Date.now()) {
  return card.state !== 'new' && card.due <= now;
}

/** Struggling: missed more than it's right lately, or missed again after being learned. */
export function isStruggling(card) {
  return card.lapses >= 2 || (card.wrong >= 3 && card.wrong > card.right);
}

/** 0-100: how well it's known, for lists and stats. */
export function strength(card) {
  if (!card || card.state === 'new') return 0;
  if (card.state === 'learning') return 10;
  return Math.min(100, Math.round(20 + Math.log2(1 + card.ivl) * 12));
}
