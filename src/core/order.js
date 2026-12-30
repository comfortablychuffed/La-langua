// SPDX-License-Identifier: GPL-3.0-only
//
// Which practice notification comes next. The phone decides that while the app is closed
// (android/.../QuizQueue.java); the same rules are here for the preview in Settings ("14
// questions, about 13 different words"). Both sides are tested on the same recorded cases
// (test/fixtures/order.tsv, made by scripts/order-cases.mjs), so the preview tells the truth.
//
// The rules, with the numbers from Settings:
//   gap       a word waits until this many other words have been asked, whatever it would come
//             back as (its other card, a text that uses it); fewer when there aren't enough words
//   missGap   the same for a word you missed, or one that needs more right answers today
//   share     how many are texts instead of cards, in percent
// Among the questions these allow, the first in the queue whose time has come.

import { SOON, dayEnd } from './srs.js';
import { MIN } from './util.js';

/** How many asked words the phone remembers; more than the longest gap. */
export const RECENT_MAX = 40;

/** How many other words have been asked since this one (recent: words, the last one asked first). */
function ago(word, recent) {
  const i = word ? recent.indexOf(word) : -1;
  return i < 0 ? Infinity : i;
}

/**
 * The index of the next question, or -1 when there's none. items: [{from: the time before which
 * it's too soon (0: any time, Infinity: never), word, text: it's a text-style message}]; want:
 * 'text' | 'card' | '': what's wanted if the gap allows it. When nothing's time has come, the
 * one whose time comes first.
 */
export function pickNext(items, now, { recent = [], soon = [], gap = 0, missGap = 0, want = '' } = {}) {
  const ready = items.filter((x) => x.from <= now);
  if (!ready.length) {
    let soonest = -1;
    items.forEach((x, i) => {
      if (x.from !== Infinity && (soonest < 0 || x.from < items[soonest].from)) soonest = i;
    });
    return soonest;
  }
  const words = new Set(ready.map((x) => x.word).filter(Boolean)).size + ready.filter((x) => !x.word).length;
  for (let g = Math.min(Math.max(0, gap), words - 1); g >= 0; g--) {
    let other = -1;
    for (let i = 0; i < items.length; i++) {
      const x = items[i];
      if (x.from > now) continue;
      if (ago(x.word, recent) < (soon.includes(x.word) ? Math.min(g, missGap) : g)) continue;
      if (!want || (want === 'text') === !!x.text) return i;
      if (other < 0) other = i;
    }
    if (other >= 0) return other;
  }
  return -1;
}

/** The words asked, with this one in front. */
export function noteAsked(recent, word) {
  if (!word) return recent;
  return [word, ...recent.filter((w) => w !== word)].slice(0, RECENT_MAX);
}

/** Whose turn it is: a text or a card. mix: the running balance (see nextMix). */
export function wanted(share, mix) {
  if (share <= 0) return 'card';
  if (share >= 100) return 'text';
  return mix + share >= 100 ? 'text' : 'card';
}

/** The balance after a question: each one adds the texts' share, a text takes 100 away. */
export function nextMix(share, mix, wasText) {
  return Math.max(-150, Math.min(150, mix + share - (wasText ? 100 : 0)));
}

/**
 * What becomes of a question after an answer (as QuizQueue.after): {from, need, needBy, morning,
 * soon} to ask it again, or null. need: right answers a new card needs today (0: not a new
 * card); needBy: when its first day ends (0: it starts with this answer); morning: it comes back
 * the next morning.
 */
export function askAgain(ok, { need = 0, needBy = 0, morning = false } = {}, now) {
  const end = need > 0 ? needBy || dayEnd(now) : 0;
  const firstDay = need > 0 && now < end;
  if (!ok) return { from: now + SOON, need: firstDay ? need : 0, needBy: firstDay ? end : 0, morning: firstDay && morning, soon: true };
  if (!firstDay) return null;
  if (need > 1) return { from: now + SOON, need: need - 1, needBy: end, morning, soon: true };
  return morning ? { from: end, need: 0, needBy: 0, morning: false, soon: false } : null;
}

/** An item as the rules see it. A text's "from" is who it's from, not a time. */
export function ruleItem(item) {
  const text = item.kind === 'msg';
  return { from: text ? 0 : Number(item.from) || 0, word: item.word || (item.key || '').split(':').slice(0, 2).join(':'), text };
}

/** The times questions come from now on: every so many minutes, within the hours and days. */
export function* questionTimes(sched, now) {
  let t = Math.max(now, sched.pausedUntil || 0) + sched.everyMin * MIN;
  for (let idle = 0; idle < 20; ) {
    const d = new Date(t);
    const m = d.getHours() * 60 + d.getMinutes();
    const inHours = sched.startMin <= sched.endMin ? m >= sched.startMin && m < sched.endMin : m >= sched.startMin || m < sched.endMin;
    if (inHours && sched.days[d.getDay()]) {
      yield t;
      t += sched.everyMin * MIN;
      idle = 0;
      continue;
    }
    d.setHours(Math.floor(sched.startMin / 60), sched.startMin % 60, 0, 0);
    if (d.getTime() <= t) d.setDate(d.getDate() + 1);
    t = d.getTime() + MIN; // the phone starts a few minutes into the hours
    idle++; // no day is on: it ends
  }
}

/**
 * What the next days bring with this queue and schedule, answering each question right:
 * {asked: questions, words: different words, texts, days}.
 */
export function preview(items, sched, { now = Date.now(), days = 2, recent = [], soon = [] } = {}) {
  let q = items.map((x) => ({ ...ruleItem(x), need: x.need || 0, needBy: x.needBy || 0, morning: !!x.morning }));
  let last = recent.slice();
  const back = new Set(soon);
  const seen = new Set();
  let mix = 0;
  let asked = 0;
  let texts = 0;
  for (const t of questionTimes({ ...sched, pausedUntil: 0 }, now)) {
    if (t > now + days * 24 * 60 * MIN) break;
    const at = pickNext(q, t, { recent: last, soon: [...back], gap: sched.gap, missGap: sched.missGap, want: wanted(sched.textShare, mix) });
    if (at < 0) break;
    const x = q[at];
    q = [...q.slice(0, at), ...q.slice(at + 1), x];
    last = noteAsked(last, x.word);
    back.delete(x.word);
    mix = nextMix(sched.textShare, mix, x.text);
    asked++;
    if (x.text) texts++;
    seen.add(x.word);
    const again = x.text ? null : askAgain(true, x, t + MIN);
    if (again) {
      q.unshift({ ...x, ...again });
      if (again.soon) back.add(x.word);
    }
  }
  return { asked, words: seen.size, texts, days };
}
