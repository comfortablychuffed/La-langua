// SPDX-License-Identifier: GPL-3.0-only
//
// Practice sessions: which cards come up, and what each card shows before and after "Show".

import { shuffle } from './util.js';

/**
 * Card ids for a session. kind:
 *   mixed  due cards first, then new ones (within today's new-word allowance)
 *   review due cards only
 *   learn  new cards only
 *   all    every card of the list, weakest first (practice ahead)
 *   ear    "by ear" cards of the list, due first then the rest
 */
export function buildSession(lib, { listId = 'all', kind = 'mixed', size, modes, now = lib.now() } = {}) {
  const s = lib.settings();
  const n = size || s.sessionSize;
  const m = modes || lib.enabledModes();
  if (kind === 'review') return lib.dueCards({ listId, modes: m, now }).slice(0, n).map((c) => c.id);
  // asking for new words gets them, even past today's allowance (which paces the mixed sessions)
  if (kind === 'learn') return lib.newCards({ listId, modes: m, limit: n }).map((c) => c.id);
  if (kind === 'ear') {
    const due = lib.dueCards({ listId, modes: ['ear'], now });
    const rest = lib
      .listWords(listId)
      .map((w) => lib.card(w.id, 'ear'))
      .filter((c) => c && !due.includes(c));
    return [...due, ...shuffle(rest)].slice(0, n).map((c) => c.id);
  }
  if (kind === 'all') {
    const cards = lib
      .listWords(listId)
      .flatMap((w) => m.map((x) => lib.card(w.id, x)))
      .filter(Boolean)
      .sort((a, b) => (a.state === 'new' ? 1 : 0) - (b.state === 'new' ? 1 : 0) || a.ivl - b.ivl || a.due - b.due);
    return cards.slice(0, n).map((c) => c.id);
  }
  const due = lib.dueCards({ listId, modes: m, now });
  const room = Math.max(0, n - due.length);
  const fresh = room ? lib.newCards({ listId, modes: m, limit: Math.min(room, lib.newLeftToday(now)) }) : [];
  // new cards spread through the due ones, not all at the end
  const out = due.slice(0, n).map((c) => c.id);
  fresh.forEach((c, i) => out.splice(Math.min(out.length, (i + 1) * 3), 0, c.id));
  return out.slice(0, n);
}

/** What a card shows. Returns {prompt, answer}; each has main, sub, speak (Spanish to read). */
export function cardView(lang, word, mode) {
  const article = word.pos === 'noun' ? lang.article?.(word.g) : '';
  const spanish = article ? `${article} ${word.text}` : word.text;
  const lines = [];
  if (word.literal) lines.push({ label: 'literally', text: word.literal });
  if (word.alsoUsedAs) lines.push({ label: 'also', text: word.alsoUsedAs });
  if (word.keyForms) lines.push({ label: 'forms', text: word.keyForms });
  if (word.example) lines.push({ kind: 'example', es: word.example.es, en: word.example.en, note: word.example.note, form: word.example.form });
  if (word.formNote) lines.push({ label: 'you found', text: word.formNote });
  if (word.notes) lines.push({ label: 'notes', text: word.notes });
  const sub = [word.posLabel || lang.POS_LABEL?.[word.pos] || word.pos, lang.genderLabel?.(word.g)].filter(Boolean).join(' · ');
  if (mode === 'say') {
    return {
      prompt: { main: word.meaning || '—', sub: 'Say it in Spanish', speak: '' },
      answer: { main: spanish, sub, speak: word.text, lines },
    };
  }
  if (mode === 'ear') {
    return {
      prompt: { main: '', sub: 'Listen. What does it mean?', speak: word.text, ear: true },
      answer: { main: spanish, sub: word.meaning, speak: word.text, lines },
    };
  }
  return {
    prompt: { main: spanish, sub, speak: word.text },
    answer: { main: word.meaning || '—', sub: spanish, speak: word.text, lines },
  };
}
