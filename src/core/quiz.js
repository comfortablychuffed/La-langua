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
// The phone works through the queue for hours or days without the app, so items say what it
// needs to keep the schedule: "from", the time before which it's too soon to ask (a word due
// tomorrow morning waits for tomorrow morning); and for a new card "need", how many right
// answers it still needs today, "needBy", when its first day ends, and "morning", whether it
// comes back the next morning (QuizQueue.java follows them after each answer).

import { isDue, dayEnd } from './srs.js';
import { buildDrill, recordDrill } from './drill.js';
import { shuffle, MIN, HOUR } from './util.js';
import { expectedFor, typedOtherWord } from './answer.js';
import { messageFor, senderFor } from './messages.js';

const QUEUE_SIZE = 60;
/** Cards due within this long wait in the queue for their time. */
const AHEAD = 36 * HOUR;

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
 * The words whose texts come first: due, then practiced, then the rest in a random order.
 * With has(word): among equals, words that have something real to say.
 */
export function textWords(lib, words, { count = Infinity, now = lib.now(), rnd = Math.random, has = null } = {}) {
  const info = words.map((w) => {
    const cs = lib.cards(w.id);
    return { w, due: cs.some((c) => isDue(c, now)), practiced: cs.some((c) => c.state !== 'new'), has: has ? !!has(w) : false, r: rnd() };
  });
  info.sort((a, b) => b.due - a.due || b.practiced - a.practiced || b.has - a.has || a.r - b.r);
  return info.slice(0, count).map((x) => x.w);
}

/**
 * Text-style messages for words: [{style: question|comment, from, msg, target, word, ...}].
 * Words you've practiced come first (due ones first), so the texts use words you've met. Each
 * word gets a pack message or a real sentence in the style whose turn it is, else in the other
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
 * The queue Android works through. verbs: for conjugation questions ([{word, conj, meaning}]).
 * Order: cards coming due in the next day and a half, each waiting for its time ("from"); cards
 * due now; then new cards (as many as today's allowance leaves) and conjugation questions mixed
 * in; then the weakest of the rest, so questions keep coming even when nothing is due. Android
 * asks the first one whose time has come. Text-style messages come between them (one after
 * every two questions), or alone when they're the only style on.
 */
export function buildQueue(lib, lang, { now = lib.now(), verbs = [], size = QUEUE_SIZE, rnd = Math.random, texts = new Map() } = {}) {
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
  const waiting = [];
  const used = new Set();
  const push = (item, to = out) => {
    if (!item || used.has(item.key)) return;
    used.add(item.key);
    to.push(item);
  };
  const ask = (c) => {
    const w = byId.get(c.wordId);
    if (!w) return null;
    const isNew = lib.cards(w.id).every((x) => x.state === 'new');
    const item = c.mode === 'say' && st.type ? typedQuestion(lang, w, { isNew, needArticle: s.needArticle }) : questionFor(lang, w, c.mode, { isNew });
    const need = lib.dayOneLeft(c, now);
    if (need > 0) {
      item.need = need;
      item.needBy = c.state === 'new' ? 0 : dayEnd(now);
      item.morning = !!s.nextMorning;
    }
    if (c.state !== 'new' && c.due > now) item.from = c.due;
    return item;
  };
  if (cardModes.length) {
    // the next question comes in a while: what's due by then counts as due
    const soon = now + Math.min(q.everyMin, 60) * MIN;
    for (const c of lib.dueCards({ listId, modes: cardModes, now: now + AHEAD })) {
      if (c.due <= soon) push(ask(c));
      else if (waiting.length < size / 2) push(ask(c), waiting);
    }
  }
  const extras = [];
  if (cardModes.length && q.includeNew) {
    const fresh = lib.newCards({ listId, modes: cardModes, limit: Math.min(5, lib.newLeftToday(now)), now });
    for (const c of fresh) extras.push(ask(c));
  }
  if (types.includes('conj') && st.flip) {
    const pool = verbs.length ? verbs : words.filter((w) => w.pos === 'verb' && !/\s/.test(w.text)).map((w) => ({ word: w.lemma || w.text, conj: w.conj, meaning: w.meaning, wordId: w.id }));
    const items = buildDrill(lang, pool, { tenses: s.drill.tenses, persons: s.drill.persons, count: Math.ceil(size / 4), rnd });
    for (const it of items) extras.push(conjQuestion(lang, it, { showMeaning: q.showMeaning }));
  }
  for (const x of shuffle(extras, rnd)) push(x);
  if (cardModes.length) {
    // the weakest cards that aren't due for a while: practice ahead, so the questions keep coming
    const rest = words
      .flatMap((w) => cardModes.map((m) => lib.card(w.id, m)))
      .filter((c) => c && c.state !== 'new' && c.due > now + AHEAD)
      .sort((a, b) => a.ivl - b.ivl || a.due - b.due);
    for (const c of rest) {
      if (out.length >= size) break;
      const item = ask(c);
      if (item) delete item.from; // ahead of its time on purpose
      push(item);
    }
  }
  const textStyles = ['question', 'comment'].filter((x) => st[x]);
  // one after every two questions, and a few to spare (Weird sends another in its place)
  const room = Math.min(Math.ceil(size / 3), Math.max(words.length, Math.ceil(out.length / 2) + 3));
  const msgs = textItems(lib, lang, words, textStyles, { count: out.length || waiting.length ? room : size, rnd, texts, now });
  const mixed = [];
  let t = 0;
  for (let i = 0; i < out.length; i++) {
    mixed.push(out[i]);
    if (i % 2 === 1 && t < msgs.length) mixed.push(msgs[t++]);
  }
  while (t < msgs.length) mixed.push(msgs[t++]);
  return [...waiting, ...mixed.slice(0, Math.max(0, size - waiting.length))];
}

/** One question of a style, to try it now (Settings): null when there are no words for it. */
export function sampleItem(lib, lang, style, { rnd = Math.random, texts = new Map() } = {}) {
  const s = lib.settings();
  const listId = s.quiz.list || 'all';
  const words = lib.listWords(listId);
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

/**
 * Applies what was typed in notifications: replies to text-style messages are kept (Your
 * replies); a text marked Weird isn't sent again; a typed answer that's another of your words
 * marks the two as a mix-up. entries: [{seq, at, style, word, target, key, prompt, msg, text,
 * ok}]. Returns {last, applied}.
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
    } else if (e.style === 'question' || e.style === 'comment') {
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
