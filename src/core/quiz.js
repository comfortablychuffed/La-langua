// SPDX-License-Identifier: GPL-3.0-only
//
// Practice in notifications. The app hands Android a queue of ready-made questions; Android
// posts one at the set times without the app running, and writes each answer to a journal.
// When the app opens it reads the journals, grades the cards, keeps your replies, and hands
// over a fresh queue. Questions come in the styles switched on in Settings:
//   flip      "What does “pagar” mean?" -> Reveal -> Got it / Missed
//   type      "“to pay” in Spanish?" -> type it in the notification (checked: accents forgiven,
//             nouns with el/la), or Reveal
//   question  a text that asks you something with the word ("¿Ya pagaste la cuenta?"): reply
//   comment   a text that says something with the word: reply
// Replies aren't graded; they're kept to look over (Settings, Your replies).

import { isDue } from './srs.js';
import { buildDrill, recordDrill } from './drill.js';
import { shuffle } from './util.js';
import { expectedFor, typedOtherWord } from './answer.js';
import { messageFor, senderFor } from './messages.js';

const QUEUE_SIZE = 60;

/** The question for one card, ready for a notification (style flip). */
export function questionFor(lang, word, mode, { isNew = false } = {}) {
  const article = word.pos === 'noun' ? lang.article?.(word.g, word.text) : '';
  const spanish = article ? `${article} ${word.text}` : word.text;
  const lines = [];
  if (word.hook) lines.push(`💡 ${word.hook}`);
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
  const speakA = [spanish, word.example?.es].filter(Boolean).join('. ');
  const base = { key: `${word.id}:${mode}`, card: `${word.id}:${mode}`, word: word.id, kind: mode, style: 'flip', lines, speakA };
  if (mode === 'say') return { ...base, q: `How do you say “${word.meaning}”?`, qSub: sub, a: spanish, aSub: word.meaning, speakQ: '' };
  if (mode === 'ear') return { ...base, q: 'Listen: what does it mean?', qSub: 'Tap Play to hear it', a: `${spanish} — ${word.meaning}`, aSub: '', speakQ: spanish };
  return { ...base, q: `What does “${spanish}” mean?`, qSub: sub, a: `${spanish} — ${word.meaning}`, aSub: '', speakQ: '' };
}

/**
 * A "say it" card to answer by typing: the meaning is asked, the Spanish typed into the
 * notification. accept: the right answers; bare: the word without its article (to say "add
 * the article"); expected: the answer shown.
 */
export function typedQuestion(lang, word, { isNew = false, needArticle = true } = {}) {
  const base = questionFor(lang, word, 'say', { isNew });
  const exp = expectedFor(lang, word, { needArticle });
  const pos = word.posLabel || lang.POS_LABEL?.[word.pos] || word.pos || '';
  const sub = [pos, exp.needArticle ? 'with el or la' : '', isNew ? 'new word' : ''].filter(Boolean).join(' · ');
  return { ...base, style: 'type', q: `“${word.meaning}” in Spanish?`, qSub: `${sub ? `${sub} · ` : ''}type it, or Reveal`, accept: exp.accept, bare: exp.bare, articles: lang.ARTICLES || [], expected: exp.main, needArticle: exp.needArticle };
}

/** A conjugation question from a drill item. showMeaning: the verb's meaning with the question. */
export function conjQuestion(lang, item, { showMeaning = false } = {}) {
  const answer = item.answers[0];
  const row = item.row.map(([p, f]) => `${p} ${f}`).join(' · ');
  return {
    key: `conj:${item.verb.word}:${item.tense}.${item.person}`,
    card: '',
    word: item.verb.wordId || '',
    kind: 'conj',
    style: 'flip',
    q: `${item.prompt}?`,
    qSub: `${item.label}${showMeaning && item.verb.meaning ? ` · ${item.verb.meaning}` : ''}`,
    a: answer,
    aSub: item.verb.meaning ? `${item.prompt} · ${item.verb.meaning}` : item.prompt,
    lines: [`${item.label}: ${row}`],
    speakQ: '',
    speakA: answer,
  };
}

/**
 * Text-style messages for words: [{style: question|comment, from, msg, target, word, ...}].
 * Words you've practiced come first (due ones first), so the texts use words you've met.
 * examples: Map(wordId -> [{es, en}]) of extra example sentences.
 */
export function textItems(lib, lang, words, styles, { count = 20, rnd = Math.random, examples = new Map(), now = lib.now() } = {}) {
  if (!styles.length || !words.length) return [];
  const index = lib.promptIndex();
  const info = words.map((w) => {
    const cs = lib.cards(w.id);
    return { w, due: cs.some((c) => isDue(c, now)), practiced: cs.some((c) => c.state !== 'new'), pack: lib.promptsFor(w, lang.fold, index), r: rnd() };
  });
  info.sort((a, b) => b.due - a.due || b.practiced - a.practiced || (b.pack.length > 0) - (a.pack.length > 0) || a.r - b.r);
  const out = [];
  for (const x of info) {
    if (out.length >= count) break;
    const first = styles[out.length % styles.length];
    const exs = [x.w.example, ...(examples.get(x.w.id) || [])].filter(Boolean);
    let style = first;
    let m = messageFor(lang, x.w, style, { prompts: x.pack, examples: exs, rnd });
    // the other style when this word's pack only has that one
    if (m && m.source !== 'pack' && styles.length > 1 && x.pack.length) {
      const other = styles.find((s) => s !== first);
      const m2 = messageFor(lang, x.w, other, { prompts: x.pack, examples: exs, rnd });
      if (m2?.source === 'pack') {
        m = m2;
        style = other;
      }
    }
    if (!m) continue;
    const from = m.from || senderFor(lang, rnd);
    out.push({
      key: `msg:${x.w.id}:${m.promptId || out.length}`,
      card: '',
      word: x.w.id,
      kind: 'msg',
      style,
      from,
      msg: m.text,
      target: x.w.text,
      hint: [x.w.text, x.w.meaning].filter(Boolean).join(' — '),
      english: m.english || '',
      prompt: m.promptId || '',
      q: from,
      qSub: m.text,
      a: '',
      aSub: '',
      lines: [],
      speakQ: m.text,
      speakA: '',
    });
  }
  return out;
}

/**
 * The queue Android works through. verbs: for conjugation questions ([{word, conj, meaning}]).
 * Order: cards due, then new words and conjugation questions mixed in, then the weakest of the
 * rest, so questions keep coming even when nothing is due. Text-style messages come between
 * them (one after every two questions), or alone when they're the only style on.
 */
export function buildQueue(lib, lang, { now = lib.now(), verbs = [], size = QUEUE_SIZE, rnd = Math.random, examples = new Map() } = {}) {
  const s = lib.settings();
  const q = s.quiz;
  const st = { flip: true, type: false, question: false, comment: false, ...(q.styles || {}) };
  const types = Object.entries(q.types)
    .filter(([, on]) => on)
    .map(([t]) => t);
  // say cards are typed (type on) or flipped (flip on); the others need flip
  const cardModes = types.filter((t) => t !== 'conj' && (st.flip || (t === 'say' && st.type)));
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
  const ask = (c, isNew = false) => {
    const w = byId.get(c.wordId);
    if (!w) return null;
    if (c.mode === 'say' && st.type) return typedQuestion(lang, w, { isNew, needArticle: s.needArticle });
    return questionFor(lang, w, c.mode, { isNew });
  };
  if (cardModes.length) {
    for (const c of lib.dueCards({ listId, modes: cardModes, now })) push(ask(c));
  }
  const extras = [];
  if (cardModes.length && q.includeNew) {
    const fresh = lib.newCards({ listId, modes: cardModes.includes('meaning') ? ['meaning'] : cardModes, limit: 5 });
    for (const c of fresh) extras.push(ask(c, true));
  }
  if (types.includes('conj') && st.flip) {
    const pool = verbs.length ? verbs : words.filter((w) => w.pos === 'verb' && !/\s/.test(w.text)).map((w) => ({ word: w.lemma || w.text, conj: w.conj, meaning: w.meaning, wordId: w.id }));
    const items = buildDrill(lang, pool, { tenses: s.drill.tenses, persons: s.drill.persons, count: Math.ceil(size / 4), rnd });
    for (const it of items) extras.push(conjQuestion(lang, it, { showMeaning: q.showMeaning }));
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
      push(ask(c));
    }
  }
  const textStyles = ['question', 'comment'].filter((x) => st[x]);
  const texts = textItems(lib, lang, words, textStyles, { count: out.length ? Math.ceil(size / 3) : size, rnd, examples, now });
  if (!texts.length) return out.slice(0, size);
  if (!out.length) return texts.slice(0, size);
  const mixed = [];
  let t = 0;
  for (let i = 0; i < out.length; i++) {
    mixed.push(out[i]);
    if (i % 2 === 1 && t < texts.length) mixed.push(texts[t++]);
  }
  while (t < texts.length && mixed.length < size) mixed.push(texts[t++]);
  return mixed.slice(0, size);
}

/** One question of a style, to try it now (Settings): null when there are no words for it. */
export function sampleItem(lib, lang, style, { rnd = Math.random, examples = new Map() } = {}) {
  const s = lib.settings();
  const listId = s.quiz.list || 'all';
  const words = lib.listWords(listId);
  if (!words.length) return null;
  const practiced = words.filter((w) => lib.cards(w.id).some((c) => c.state !== 'new'));
  const pool = practiced.length ? practiced : words;
  const w = pool[Math.floor(rnd() * pool.length)];
  let item;
  if (style === 'question' || style === 'comment') item = textItems(lib, lang, [w], [style], { count: 1, rnd, examples })[0];
  else if (style === 'type') item = typedQuestion(lang, w, { needArticle: s.needArticle });
  else item = questionFor(lang, w, 'meaning');
  return item ? { ...item, key: `${item.key}:try` } : null;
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
 * Applies answers given in notifications (and on the home-screen widget). entries: [{seq, key,
 * card, kind, ok, at}], oldest first; ok is true, false, or null (dismissed: not counted).
 * Returns the highest seq applied.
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

/**
 * Applies what was typed in notifications: replies to text-style messages are kept (Your
 * replies); a typed answer that's another of your words marks the two as a mix-up.
 * entries: [{seq, at, style, word, target, key, prompt, msg, text, ok}]. Returns {last, applied}.
 */
export function applyTexts(lib, lang, entries) {
  let last = lib.store.kv('textSeq') || 0;
  let applied = 0;
  for (const e of entries) {
    if (e.seq <= last) continue;
    last = e.seq;
    if (e.style === 'type') {
      if (e.ok === false && e.text) {
        const other = typedOtherWord(lib, lang, e.text, e.word);
        if (other) lib.noteMixup(e.word, other.id);
      }
    } else if (e.style === 'question' || e.style === 'comment') {
      lib.addReply({ at: e.at || lib.now(), wordId: e.word || '', word: e.target || lib.word(e.word)?.text || '', style: e.style, message: e.msg || '', reply: e.text || '' });
      if (e.prompt) lib.markPromptUsed(e.prompt);
    }
    applied++;
  }
  lib.store.kv('textSeq', last);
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
