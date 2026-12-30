// SPDX-License-Identifier: GPL-3.0-only
//
// Listening practice, hands free: the phone reads the words of a list aloud, one after
// another, like a podcast of your own words: the Spanish word, a pause to think, the meaning,
// then an example sentence and its translation. Works with the screen off.

import { shuffle } from './util.js';

/**
 * Playlist items: [{id, title, segments: [{text, lang, pause}]}]. pause is the silence after the
 * segment, in milliseconds. lang "es" / "en" (the voices are picked on the phone).
 */
export function buildPlaylist(lib, lang, { listId = 'all', order = 'due', english = true, sentence = true, gap = 1.5, repeat = 1, limit = 200, now = lib.now() } = {}) {
  let words = lib.practiceWords(listId, now).filter((w) => w.text);
  if (order === 'due') {
    const dueOf = (w) => Math.min(...lib.cards(w.id).map((c) => (c.state === 'new' ? Infinity : c.due)));
    words.sort((a, b) => dueOf(a) - dueOf(b));
  } else if (order === 'shuffle') words = shuffle(words);
  else if (order === 'recent') words.sort((a, b) => b.addedAt - a.addedAt);
  const think = Math.round(gap * 1000);
  const items = [];
  for (const w of words.slice(0, limit)) {
    const segs = [];
    const article = w.pos === 'noun' ? lang.article?.(w.g, w.text) : '';
    for (let r = 0; r < Math.max(1, repeat); r++) segs.push({ text: article ? `${article} ${w.text}` : w.text, lang: 'es', pause: think });
    if (english && w.meaning) segs.push({ text: w.meaning, lang: 'en', pause: Math.round(think * 0.6) });
    if (sentence && w.example?.es) {
      segs.push({ text: w.example.es, lang: 'es', pause: english && w.example.en ? 500 : think });
      if (english && w.example.en) segs.push({ text: w.example.en, lang: 'en', pause: think });
    }
    items.push({ id: w.id, title: w.text, sub: w.meaning || '', segments: segs });
  }
  return items;
}
