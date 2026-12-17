// SPDX-License-Identifier: GPL-3.0-only
//
// Practice in notifications. The app hands Android a queue of ready-made questions; Android
// posts one at the set times ("What does pagar mean?" -> Reveal -> Got it / Missed) without the
// app running, and writes each answer to a journal. When the app opens it reads the journal,
// grades the cards, and hands over a fresh queue.

import { isDue } from './srs.js';
import { buildDrill, recordDrill } from './drill.js';
import { shuffle } from './util.js';

const QUEUE_SIZE = 60;

/** The question for one card, ready for a notification. */
export function questionFor(lang, word, mode, { isNew = false } = {}) {
  const article = word.pos === 'noun' ? lang.article?.(word.g) : '';
  const spanish = article ? `${article} ${word.text}` : word.text;
  const lines = [];
  if (word.example) {
    lines.push(word.example.es);
    if (word.example.en) lines.push(word.example.en);
    if (word.example.note) lines.push(word.example.note);
  }
  if (word.formNote && word.formNote !== word.example?.note) lines.push(word.formNote);
  if (word.keyForms) lines.push(word.keyForms);
  if (word.literal) lines.push(`literally: ${word.literal}`);
  const pos = word.posLabel || lang.POS_LABEL?.[word.pos] || word.pos || '';
  const sub = [pos, isNew ? 'new word' : ''].filter(Boolean).join(' · ');
  const speakA = [word.text, word.example?.es].filter(Boolean).join('. ');
  const base = { key: `${word.id}:${mode}`, card: `${word.id}:${mode}`, word: word.id, kind: mode, lines, speakA };
  if (mode === 'say') return { ...base, q: `How do you say “${word.meaning}”?`, qSub: sub, a: spanish, aSub: word.meaning, speakQ: '' };
  if (mode === 'ear') return { ...base, q: 'Listen: what does it mean?', qSub: 'Tap Play to hear it', a: `${spanish} — ${word.meaning}`, aSub: '', speakQ: word.text };
  return { ...base, q: `What does “${spanish}” mean?`, qSub: sub, a: `${spanish} — ${word.meaning}`, aSub: '', speakQ: '' };
}

/** A conjugation question from a drill item. */
export function conjQuestion(lang, item) {
  const answer = item.answers[0];
  const row = item.row.map(([p, f]) => `${p} ${f}`).join(' · ');
  return {
    key: `conj:${item.verb.word}:${item.tense}.${item.person}`,
    card: '',
    word: item.verb.wordId || '',
    kind: 'conj',
    q: `${item.prompt}?`,
    qSub: `${item.label}${item.verb.meaning ? ` · ${item.verb.meaning}` : ''}`,
    a: answer,
    aSub: item.prompt,
    lines: [`${item.label}: ${row}`],
    speakQ: '',
    speakA: answer,
  };
}

/**
 * The queue Android works through. verbs: for conjugation questions ([{word, conj, meaning}]).
 * Order: cards due, then new words and conjugation questions mixed in, then the weakest of the
 * rest, so questions keep coming even when nothing is due.
 */
export function buildQueue(lib, lang, { now = lib.now(), verbs = [], size = QUEUE_SIZE, rnd = Math.random } = {}) {
  const s = lib.settings();
  const q = s.quiz;
  const types = Object.entries(q.types).filter(([, on]) => on).map(([t]) => t);
  const cardModes = types.filter((t) => t !== 'conj');
  const listId = q.list || 'all';
  const words = lib.listWords(listId, now);
  const byId = new Map(words.map((w) => [w.id, w]));
  const out = [];
  const used = new Set();
  const push = (item) => {
    if (!item || used.has(item.key)) return;
    used.add(item.key);
    out.push(item);
  };
  if (cardModes.length) {
    const due = lib.dueCards({ listId, modes: cardModes, now });
    for (const c of due) push(questionFor(lang, byId.get(c.wordId), c.mode));
  }
  const extras = [];
  if (cardModes.length && q.includeNew) {
    const fresh = lib.newCards({ listId, modes: cardModes.includes('meaning') ? ['meaning'] : cardModes, limit: 5 });
    for (const c of fresh) extras.push(questionFor(lang, byId.get(c.wordId), c.mode, { isNew: true }));
  }
  if (types.includes('conj')) {
    const pool = verbs.length ? verbs : words.filter((w) => w.pos === 'verb' && !/\s/.test(w.text)).map((w) => ({ word: w.lemma || w.text, conj: w.conj, meaning: w.meaning, wordId: w.id }));
    const items = buildDrill(lang, pool, { tenses: s.drill.tenses, persons: s.drill.persons, count: Math.ceil(size / 4), rnd });
    for (const it of items) extras.push(conjQuestion(lang, it));
  }
  for (const x of shuffle(extras, rnd)) push(x);
  if (cardModes.length) {
    // the weakest cards that aren't due: practice ahead, so the questions keep coming
    const rest = words
      .flatMap((w) => cardModes.map((m) => lib.card(w.id, m)))
      .filter((c) => c && c.state !== 'new' && !isDue(c, now))
      .sort((a, b) => a.ivl - b.ivl || a.due - b.due);
    for (const c of rest) {
      if (out.length >= size) break;
      push(questionFor(lang, byId.get(c.wordId), c.mode));
    }
  }
  return out.slice(0, size);
}

/** The schedule Android needs, from the settings. */
export function scheduleFrom(settings) {
  const q = settings.quiz;
  return {
    on: !!q.on,
    everyMin: q.everyMin,
    startMin: q.startMin,
    endMin: q.endMin,
    days: q.days.map(Boolean),
    pausedUntil: q.pausedUntil || 0,
    sound: !!q.sound,
    speakOnReveal: !!q.speakOnReveal,
    rate: settings.voice.rate,
  };
}

/**
 * Applies answers given in notifications. entries: [{seq, key, card, kind, ok, at}], oldest
 * first; ok is true, false, or null (dismissed: not counted). Returns the highest seq applied.
 */
export function applyJournal(lib, entries) {
  let last = lib.store.kv('quizSeq') || 0;
  let applied = 0;
  for (const e of entries) {
    if (e.seq <= last) continue;
    last = e.seq;
    if (e.ok === null || e.ok === undefined) continue;
    if (e.kind === 'conj') {
      const m = /^conj:(.+):([a-z]+)\.([0-9a-z]+)$/.exec(e.key || '');
      if (m) recordDrill(lib, { verb: { word: m[1] }, tense: m[2], person: m[3] }, !!e.ok);
      lib.bumpDay(e.at || lib.now(), { notif: 1 });
    } else if (e.card) {
      lib.answer(e.card, !!e.ok, 'notification', e.at || lib.now());
    }
    applied++;
  }
  lib.store.kv('quizSeq', last);
  return { last, applied };
}

/** When the next question would come, for the settings screen (mirrors the Android side). */
export function nextTime(sched, now = Date.now()) {
  if (!sched.on) return null;
  let t = Math.max(now, sched.pausedUntil || 0) + sched.everyMin * 60000;
  for (let i = 0; i < 14 * 24; i++) {
    const d = new Date(t);
    const m = d.getHours() * 60 + d.getMinutes();
    const okDay = sched.days[d.getDay()];
    const inWindow = sched.startMin <= sched.endMin ? m >= sched.startMin && m < sched.endMin : m >= sched.startMin || m < sched.endMin;
    if (okDay && inWindow) return t;
    // jump to the start of the window (today or the next day)
    const s = new Date(t);
    s.setHours(Math.floor(sched.startMin / 60), sched.startMin % 60, 0, 0);
    if (s.getTime() <= t) s.setDate(s.getDate() + 1);
    t = s.getTime();
  }
  return null;
}
