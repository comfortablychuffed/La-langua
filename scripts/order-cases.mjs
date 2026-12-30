#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
//
// Records cases for the order of practice notifications, from the rules in src/core/order.js, so
// the phone's copy of them (QuizQueue.java) can be tested on the same ones:
//   node scripts/order-cases.mjs > test/fixtures/order.tsv
// Run it again after changing the rules, then change QuizQueue.java until its test passes.
// pick:  now, gap, missGap, want, recent, soon, items (from~word~text) -> index
// mix:   share, mix -> whose turn, then the balance after a card and after a text
// again: ok, need, needBy, morning, now (Denver time) -> from, need, needBy, morning, soon
process.env.TZ = 'America/Denver';
const { pickNext, wanted, nextMix, askAgain } = await import('../src/core/order.js');

let a = 20261229;
const rnd = () => {
  a = (a + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const some = (list, n) => list.slice().sort(() => rnd() - 0.5).slice(0, n);
const out = ['# made by scripts/order-cases.mjs: don’t edit'];
for (let c = 0; c < 400; c++) {
  const words = Array.from({ length: int(1, 18) }, (_, i) => `w${i}`);
  const items = Array.from({ length: int(0, 30) }, () => {
    const text = rnd() < 0.35;
    const f = rnd();
    return { from: text ? 0 : f < 0.6 ? 0 : f < 0.75 ? int(1, 1000) : f < 0.95 ? int(1001, 3000) : Infinity, word: rnd() < 0.04 ? '' : words[int(0, words.length - 1)], text };
  });
  const opt = { recent: some(words, int(0, words.length)), soon: some(words, int(0, 3)), gap: [0, 3, 5, 8, 12, 20][int(0, 5)], missGap: [2, 4, 8][int(0, 2)], want: ['', 'card', 'text'][int(0, 2)] };
  const show = items.map((x) => `${x.from === Infinity ? 'never' : x.from}~${x.word}~${x.text ? 1 : 0}`).join('|');
  out.push(['pick', 1000, opt.gap, opt.missGap, opt.want, opt.recent.join(','), opt.soon.join(','), show, pickNext(items, 1000, opt)].join('\t'));
}
for (const share of [0, 25, 33, 50, 75, 100]) for (const mix of [-150, -60, 0, 24, 25, 50, 66, 67, 75, 100, 150]) out.push(['mix', share, mix, wanted(share, mix), nextMix(share, mix, false), nextMix(share, mix, true)].join('\t'));
const eve = new Date(2026, 11, 28, 20, 0).getTime();
const four = new Date(2026, 11, 29, 4, 0).getTime();
for (const now of [eve, eve + 5 * 3600000, four, four + 3600000]) for (const ok of [true, false]) for (const need of [0, 1, 2, 3]) for (const needBy of [0, four]) for (const morning of [true, false]) {
  const r = askAgain(ok, { need, needBy, morning }, now);
  out.push(['again', ok ? 1 : 0, need, needBy, morning ? 1 : 0, now, r ? [r.from, r.need, r.needBy, r.morning ? 1 : 0, r.soon ? 1 : 0].join(',') : 'none'].join('\t'));
}
console.log(out.join('\n'));
