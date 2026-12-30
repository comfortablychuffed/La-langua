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
//
// After an answer the notification offers Another (the next question now), Rest (the word stays
// away for a while) and Remove. What's tapped there comes back with the replies.
//
// The phone works through the queue for hours or days without the app, so items say what it
// needs to keep the schedule: "from", the time before which it's too soon to ask (a word due
// tomorrow morning waits for tomorrow morning); and for a new card "need", how many right
// answers it still needs today, "needBy", when its first day ends, and "morning", whether it
// comes back the next morning (QuizQueue.java follows them after each answer). Which question
// comes next is decided there too, by the rules in order.js: a word waits until so many others
// have been asked, and so many of the questions are texts.

import { isDue, dayEnd, dayOneLeft, recall } from './srs.js';
import { buildDrill, recordDrill } from './drill.js';
import { MIN, HOUR, DAY } from './util.js';
import { expectedFor, typedOtherWord } from './answer.js';
import { messageFor, senderFor } from './messages.js';

const QUEUE_SIZE = 120;
/** Cards due within this long wait in the queue for their time. */
const AHEAD = 36 * HOUR;
/** New words for today and this many more days, in case the app stays closed. */
const DAYS_AHEAD = 2;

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
  const base = { key: `${word.id}:${mode}`, card: `${word.id}:${mode}`, word: word.id, target: word.text, kind: mode, style: 'flip', lines, speakA };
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

/** The queue item for a text to a word: m from messageFor(). */
function textItem(lang, w, style, m, i, rnd) {
  const from = m.from || senderFor(lang, rnd);
  return {
    key: `msg:${w.id}:${m.promptId || i}`,
    card: '',
    word: w.id,
    kind: 'msg',
    style,
    from,
    msg: m.text,
    target: w.text,
    hint: [w.text, w.meaning].filter(Boolean).join(' — '),
    english: m.english || '',
    prompt: m.promptId || '',
    q: from,
    qSub: m.text,
    a: '',
    aSub: '',
    lines: [],
    speakQ: m.text,
    speakA: '',
  };
}

/**
 * The words whose texts come first. The words you've started and the ones you haven't take
 * turns, each led by the ones that haven't come up for longest; or only the words you've
 * started, due ones first (Settings, "Words in the texts"). With has(word): words that have
 * something real to say before the others.
 */
export function textWords(lib, words, { count = Infinity, now = lib.now(), rnd = Math.random, has = null } = {}) {
  const asked = lib.askedAt();
  const info = words.map((w) => {
    const cs = lib.cards(w.id);
    return { w, due: cs.some((c) => isDue(c, now)), started: cs.some((c) => c.state !== 'new'), has: has ? !!has(w) : false, seen: Math.max(asked[w.id] || 0, ...cs.map((c) => c.last || 0)), r: rnd() };
  });
  const byTurn = (a, b) => b.has - a.has || a.seen - b.seen || a.r - b.r;
  const started = info.filter((x) => x.started);
  let order;
  if (lib.settings().quiz.textWords === 'started' && started.length) order = started.sort((a, b) => b.due - a.due || byTurn(a, b));
  else order = turns(started.sort(byTurn), info.filter((x) => !x.started).sort(byTurn));
  return order.slice(0, count).map((x) => x.w);
}

/** a1, b1, a2, b2, ... and the rest of the longer list. */
function turns(a, b) {
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) out.push(a[i]);
    if (i < b.length) out.push(b[i]);
  }
  return out;
}

/**
 * Text-style messages for words: [{style: question|comment, from, msg, target, word, ...}], in
 * the order of textWords. Each word gets a pack message or a real sentence in the style whose turn it is, else in the other
 * style that's on; with few words, a word gets another of its sentences. The everyday phrases
 * ("Te reto a usar «pedir» en una frase") only fill in, at most one text in four, unless there's
 * nothing else. texts: Map(wordId -> [{es, en, q}]).
 */
export function textItems(lib, lang, words, styles, { count = 20, rnd = Math.random, texts = new Map(), now = lib.now() } = {}) {
  if (!styles.length || !words.length) return [];
  const index = lib.promptIndex();
  const packOf = (w) => lib.promptsFor(w, lang.fold, index);
  const out = [];
  const bare = []; // words with nothing real to say
  const skip = new Set();
  const ordered = textWords(lib, words, { now, rnd, has: (x) => texts.get(x.id)?.length || packOf(x).length });
  for (let round = 0; round < 4; round++) {
    const before = out.length;
    // a second sentence for a word doesn't take the place of a word that only has a phrase
    const limit = round ? count - Math.min(bare.length, Math.ceil(count / 4)) : count;
    for (const w of ordered) {
      if (out.length >= limit) break;
      const first = styles[out.length % styles.length];
      const order = [first, ...styles.filter((s) => s !== first)];
      const opts = { prompts: packOf(w), texts: texts.get(w.id) || [], lib, rnd, skip, template: false };
      const tries = order.map((style) => ({ style, m: messageFor(lang, w, style, opts) })).filter((t) => t.m);
      // the word's pack before the dictionary's sentences, in either style
      const best = tries.find((t) => t.m.source === 'pack') || tries[0];
      if (best) {
        skip.add(best.m.text);
        out.push(textItem(lang, w, best.style, best.m, out.length, rnd));
      } else if (!round) bare.push(w);
    }
    if (out.length === before) break;
  }
  const spare = out.length ? Math.min(count - out.length, Math.ceil(out.length / 3)) : count;
  bare.slice(0, spare).forEach((w, i) => {
    const style = styles[i % styles.length];
    const m = messageFor(lang, w, style, { lib, rnd });
    if (m) out.splice(Math.min(out.length, i * 4 + 3), 0, textItem(lang, w, style, m, `t${i}`, rnd));
  });
  return out;
}

/**
 * How many of the questions are texts, in percent: the setting, as far as the ways questions
 * come that are switched on allow it (no texts: 0; only texts: 100).
 */
export function textShare(q) {
  const st = q.styles || {};
  if (!st.question && !st.comment) return 0;
  const cards = st.flip ? Object.values(q.types).some(Boolean) : st.type && q.types.say;
  return cards ? Math.max(0, Math.min(100, Number(q.textShare) || 0)) : 100;
}

/**
 * The queue Android works through, cards first, then texts; it takes the first of each kind
 * that its rules allow (order.js). verbs: for conjugation questions ([{word, conj, meaning}]).
 * The cards: ones coming due in the next day and a half, each waiting for its time ("from"), and
 * the ones due now; new words take turns with them, as many a day as Settings says (for the next
 * two days as well, waiting for theirs), and so do conjugation questions; then the cards you're
 * most likely to have forgotten, so questions keep coming when nothing is due.
 */
export function buildQueue(lib, lang, { now = lib.now(), verbs = [], size = QUEUE_SIZE, rnd = Math.random, texts = new Map() } = {}) {
  const s = lib.settings();
  const q = s.quiz;
  const st = { flip: true, type: false, question: false, comment: false, ...(q.styles || {}) };
  const share = textShare({ ...q, styles: st });
  const types = Object.entries(q.types)
    .filter(([, on]) => on)
    .map(([t]) => t);
  // say cards are typed (type on) or flipped (flip on); the others need flip
  const cardModes = share >= 100 ? [] : types.filter((t) => t !== 'conj' && (st.flip || (t === 'say' && st.type)));
  const listId = q.list || 'all';
  const words = lib.practiceWords(listId, now);
  const byId = new Map(words.map((w) => [w.id, w]));
  const used = new Set();
  const ask = (c, from = 0) => {
    const w = byId.get(c.wordId);
    if (!w) return null;
    const isNew = lib.cards(w.id).every((x) => x.state === 'new');
    const item = c.mode === 'say' && st.type ? typedQuestion(lang, w, { isNew, needArticle: s.needArticle }) : questionFor(lang, w, c.mode, { isNew });
    // on its first day: the right answers it needs in notifications, one more at least
    const need = dayOneLeft(c, Math.max(q.dayOne, (c.right || 0) + 1), now);
    if (need > 0) {
      item.need = need;
      item.needBy = c.state === 'new' ? 0 : dayEnd(now);
      item.morning = !!s.nextMorning;
    }
    if (from > now) item.from = from;
    return item;
  };

  let cards = [];
  if (cardModes.length) {
    // the next question comes in a while: what's due by then counts as due
    const soon = now + Math.min(q.everyMin, 60) * MIN;
    const due = lib.dueCards({ listId, modes: cardModes, now: now + AHEAD });
    const reviews = [...due.filter((c) => c.due > soon).map((c) => ask(c, c.due)), ...due.filter((c) => c.due <= soon).map((c) => ask(c))];
    cards = turns(newOnes(lib, { listId, modes: cardModes, now }).map(({ card, from }) => ask(card, from)), reviews);
  }
  if (share < 100 && types.includes('conj') && st.flip) {
    const pool = verbs.length ? verbs : words.filter((w) => w.pos === 'verb' && !/\s/.test(w.text)).map((w) => ({ word: w.lemma || w.text, conj: w.conj, meaning: w.meaning, wordId: w.id }));
    const conj = buildDrill(lang, pool, { tenses: s.drill.tenses, persons: s.drill.persons, count: Math.ceil(size / 4), rnd }).map((it) => conjQuestion(lang, it, { showMeaning: q.showMeaning }));
    // one after every two cards
    const mixed = [];
    cards.forEach((x, i) => {
      mixed.push(x);
      if (i % 2 === 1 && conj.length) mixed.push(conj.shift());
    });
    cards = [...mixed, ...conj];
  }
  if (cardModes.length && cards.length < size) {
    // not due for a while: practice ahead, the ones most likely forgotten by now first
    const ahead = words
      .flatMap((w) => cardModes.map((m) => lib.card(w.id, m)))
      .filter((c) => c && c.state !== 'new' && c.due > now + AHEAD)
      .map((c) => ({ c, r: recall(c, now) ?? 0 }))
      .sort((a, b) => a.r - b.r);
    for (const { c } of ahead.slice(0, size)) cards.push(ask(c));
  }
  cards = cards.filter((x) => x && !used.has(x.key) && used.add(x.key));

  const textStyles = ['question', 'comment'].filter((x) => st[x]);
  const count = share <= 0 ? 0 : Math.max(12, Math.round((size * share) / 100));
  const msgs = count ? textItems(lib, lang, words, textStyles, { count, rnd, texts, now }) : [];
  return [...cards.slice(0, size - msgs.length), ...msgs];
}

/**
 * The new cards for notifications: [{card, from}]. Words not started yet, as many a day as
 * Settings says, counting only the ones notifications brought today; and as many of the other
 * cards (how do you say) of words you've started, once their meaning card is through its first
 * day. Words asked in the last days and left unanswered let others go first.
 */
function newOnes(lib, { listId, modes, now }) {
  const q = lib.settings().quiz;
  const day = lib.day(now);
  const asked = lib.askedAt();
  const a = lib.quizNewWords();
  const b = Math.max(1, a) * Math.max(0, modes.length - 1);
  const left = { fresh: Math.max(0, a - (day.notifNew || 0)), more: Math.max(0, b - (day.notifMore || 0)) };
  const list = lib.newCards({ listId, modes, now, dayOne: q.dayOne, fresh: left.fresh + a * DAYS_AHEAD, more: left.more + b * DAYS_AHEAD, skipped: (w) => now - (asked[w.id] || 0) < 3 * DAY });
  const n = { fresh: 0, more: 0 };
  return list.map((card) => {
    const kind = lib.cards(card.wordId).every((c) => c.state === 'new') ? 'fresh' : 'more';
    const i = n[kind]++ - left[kind];
    const per = kind === 'fresh' ? a : b;
    return { card, from: i < 0 ? 0 : dayEnd(now) + Math.floor(i / per) * DAY };
  });
}

/** One question of a style, to try it now (Settings): null when there are no words for it. */
export function sampleItem(lib, lang, style, { rnd = Math.random, texts = new Map() } = {}) {
  const s = lib.settings();
  const words = lib.practiceWords(s.quiz.list || 'all');
  if (!words.length) return null;
  const practiced = words.filter((w) => lib.cards(w.id).some((c) => c.state !== 'new'));
  let pool = practiced.length ? practiced : words;
  let item;
  if (style === 'question' || style === 'comment') {
    // a word with a pack or a real sentence in this style, when there is one
    const index = lib.promptIndex();
    const has = (w) => messageFor(lang, w, style, { prompts: lib.promptsFor(w, lang.fold, index), texts: texts.get(w.id) || [], lib, template: false, rnd });
    const real = pool.filter(has);
    pool = real.length ? real : words.filter(has).length ? words.filter(has) : pool;
    item = textItems(lib, lang, [pool[Math.floor(rnd() * pool.length)]], [style], { count: 1, rnd, texts })[0];
  } else {
    const w = pool[Math.floor(rnd() * pool.length)];
    item = style === 'type' ? typedQuestion(lang, w, { needArticle: s.needArticle }) : questionFor(lang, w, 'meaning');
  }
  return item ? { ...item, key: `${item.key}:try` } : null;
}

/** What Android needs from the settings: when to ask, and the rules for what (order.js). */
export function scheduleFrom(settings) {
  const q = settings.quiz;
  return {
    on: !!q.on,
    everyMin: q.everyMin,
    startMin: q.startMin,
    endMin: q.endMin,
    days: q.days.map(Boolean),
    pausedUntil: q.pausedUntil || 0,
    gap: q.gap,
    missGap: q.missGap,
    textShare: textShare(q),
    keep: q.keep,
    sound: !!q.sound,
    speakOnReveal: !!q.speakOnReveal,
    rate: settings.voice.rate,
  };
}

/** An answer to a conjugation question, by its key ("conj:tener:pret.1s"; asked again: "...#2"). */
export function answerConj(lib, key, ok, at = lib.now()) {
  const m = /^conj:(.+):([a-z]+)\.([0-9a-z]+)(?:#\d+)?$/.exec(key || '');
  if (m) recordDrill(lib, { verb: { word: m[1] }, tense: m[2], person: m[3] }, ok);
  lib.bumpDay(at, { notif: 1 });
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
    if (e.kind === 'conj') answerConj(lib, e.key, !!e.ok, e.at || lib.now());
    else if (e.card) {
      lib.answer(e.card, !!e.ok, 'notification', e.at || lib.now());
    }
    applied++;
  }
  lib.store.kv('quizSeq', last);
  return { last, applied };
}

/** Notes which words the phone asked about. entries: [{seq, at, card: the word}], oldest first. */
export function applyAsked(lib, entries) {
  lib.noteAsked(entries.map((e) => ({ word: e.card, at: e.at || lib.now() })));
  return { last: entries.reduce((m, e) => Math.max(m, e.seq), 0) };
}

/**
 * Applies what was typed and tapped in notifications: replies to text-style messages are kept
 * (Your replies); a text marked Weird isn't sent again; a typed answer that's another of your
 * words marks the two as a mix-up; words are put to rest (for the days in text, 0: until brought
 * back) or removed, and brought back with Undo. entries: [{seq, at, style, word, target, key,
 * prompt, msg, text, ok}]. Returns {last, applied}.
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
    } else if (e.style === 'weird') {
      if (e.msg) lib.setWeird(e.msg, true, e.target || '');
    } else if (e.style === 'rest') lib.restWord(e.word, Number(e.text) || 0, e.at || lib.now());
    else if (e.style === 'unrest') lib.wakeWord(e.word);
    else if (e.style === 'remove') lib.removeWord(e.word, e.at || lib.now());
    else if (e.style === 'unremove') lib.restoreWord(e.word);
    else if (e.style === 'question' || e.style === 'comment') {
      keepReply(lib, { ...e, target: e.target || lib.word(e.word)?.text || '' }, e.text || '', e.at || lib.now());
    }
    applied++;
  }
  lib.store.kv('textSeq', last);
  return { last, applied };
}

/** Keeps a reply to a text (from a notification or typed in the app); item: the text's item. */
export function keepReply(lib, item, reply, at = lib.now()) {
  const r = lib.addReply({ at, wordId: item.word || '', word: item.target || '', style: item.style, message: item.msg || '', reply });
  if (!r) return null;
  if (item.prompt) lib.markPromptUsed(item.prompt);
  lib.markTextUsed(item.msg || '');
  return r;
}
