// SPDX-License-Identifier: GPL-3.0-only
//
// The word library: words, the lists they're in, their practice cards, the look-up history,
// settings and daily counts, and what practice needs besides: replies to text-style messages,
// prompt packs, texts marked weird, words marked known, mix-ups and memory hooks, words that are
// resting and words removed (kept for 30 days). Everything the screens change goes through here.

import { uid, dayKey, DAY } from './util.js';
import { newCard, grade, cardId, isDue, isStruggling, isSettled, migrateCard, dayOneLeft, MODES } from './srs.js';
import { alikeIn } from './alike.js';

export const FOUND = 'found'; // the list words captured from other apps go to
export const SMART = {
  all: 'All words',
  due: 'Due now',
  new: 'Not practiced yet',
  struggling: 'Struggling',
  lookedup: 'Looked up 3+ times',
  mixups: 'Mix-ups',
  resting: 'Resting',
};
const SCHEMA = 4; // 2: FSRS, dictation cards; 3: the study defaults of 0.4.0; 4: notification settings of 0.5.0
/** A removed word can be brought back for this long. */
export const TRASH_DAYS = 30;

/**
 * How practice is set up unless changed, from what studies of learning words find: few new cards
 * a day (each one means about ten reviews later), three right answers on the first day and a
 * check the next morning (successive relearning), recalling the Spanish by typing it (which
 * helps understanding it too), hearing it, and look-alikes apart. All of it can be changed.
 */
export const STUDY_DEFAULTS = {
  newPerDay: 5,
  retention: 0.9, // FSRS: review when the chance of remembering falls to this
  dayOne: 3, // right answers a new card needs on its first day
  nextMorning: true, // a new card comes back the next morning
  typeSay: true, // type the Spanish on "say it" cards
  spaceAlike: true, // a new word waits while a look-alike is being learned
  modes: { meaning: true, say: true, ear: true },
};

/**
 * How practice notifications are set up unless changed. Settings marks these as recommended; they
 * come from trying them out over simulated weeks (many different words, few forgotten).
 */
export const QUIZ_DEFAULTS = {
  everyMin: 120, // minutes between questions, 15 to 720
  newWords: 'auto', // new words a day: a number, or what recommendedNewWords says
  gap: 12, // other words asked before a word comes back (0: off)
  missGap: 4, // the same for a missed word
  dayOne: 1, // right answers a new word needs on its first day, in notifications
  textShare: 33, // how many are texts instead of cards, in percent
  textWords: 'all', // words the texts use: all | started
  keep: 2, // unanswered questions that can wait in the notifications
};

/** Questions a day with these notification settings. */
export function questionsPerDay(q) {
  const span = q.startMin <= q.endMin ? q.endMin - q.startMin : 24 * 60 - q.startMin + q.endMin;
  return (Math.max(0, span) / Math.max(15, q.everyMin)) * (q.days.filter(Boolean).length / 7);
}

/** New words a day that this many questions leave room for (each needs its reviews later on). */
export function recommendedNewWords(q) {
  const n = questionsPerDay(q);
  return n <= 9 ? 1 : n <= 18 ? 2 : n <= 36 ? 3 : 4;
}

export const DEFAULT_SETTINGS = {
  lang: 'es',
  ...STUDY_DEFAULTS,
  modes: { ...STUDY_DEFAULTS.modes, write: false },
  sessionSize: 20,
  needArticle: true, // nouns typed with el/la/un/una
  dictation: { sentences: false }, // dictation: the example sentence instead of the word
  persons: { vos: false, vosotros: false },
  voice: { rate: 0.95, autoPlay: true },
  quiz: {
    on: false,
    ...QUIZ_DEFAULTS,
    startMin: 8 * 60,
    endMin: 21 * 60,
    days: [true, true, true, true, true, true, true], // Sunday first
    list: 'all',
    types: { meaning: true, say: true, ear: false, conj: false },
    // how questions arrive: flip (Reveal, then got it / missed), type (type the Spanish),
    // question / comment (a text using the word; reply in the notification)
    styles: { flip: true, type: true, question: true, comment: true },
    showMeaning: false, // conjugation questions: the verb's meaning with the question
    sound: true,
    speakOnReveal: false,
    pausedUntil: 0,
  },
  drill: {
    tenses: ['pres', 'pret', 'impf', 'fut'],
    persons: ['1s', '2s', '3s', '1p', '3p'],
    source: 'top', // top | library | list
    top: 50,
    listId: '',
    count: 20,
    typing: true,
    weak: true,
  },
  // natural translations of sentences from the Offline Translator app, when it's on the phone
  translate: { on: true },
  // the automatic backup, once a folder is picked: days between copies, and how many to keep
  backup: { every: 7, keep: 5 },
  listen: { rate: 0.9, english: true, sentence: true, gap: 1.5, repeat: 1, loop: false, listId: 'all', order: 'due' },
  firstRunDone: false,
};

function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  }
  return out;
}

const lower = (s) => String(s || '').toLowerCase();

/** Not coming up in practice for now (Library.restWord). */
export function isResting(w, now = Date.now()) {
  return !!w?.rest && (!w.rest.until || w.rest.until > now);
}

/** What makes two texts the same: their words, without case, accents or punctuation. */
export function textKey(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export class Library {
  constructor(store, { now = () => Date.now() } = {}) {
    this.store = store;
    this.now = now;
    this.lastAnswer = null;
    this.ensureSystemLists();
    this.migrate();
  }

  /**
   * Brings data from an older version up to date (once): practice cards get their FSRS memory
   * state from their interval (srs.migrateCard), every word gets a dictation card, and the study
   * settings start from the new defaults (studyNotice says what changed, for Home to show).
   */
  migrate({ force = false } = {}) {
    const from = this.store.kv('schema') || 1;
    if (!force && from >= SCHEMA) return;
    for (const c of this.store.all('cards')) {
      const m = migrateCard(c);
      if (m !== c) this.store.put('cards', m);
    }
    for (const w of this.store.all('words')) this.ensureCards(w);
    if (from < 3 && (this.store.kv('settings') || this.store.count('words'))) {
      const before = merge({ ...DEFAULT_SETTINGS, newPerDay: 10, dayOne: 1, nextMorning: false, modes: { ...DEFAULT_SETTINGS.modes, ear: false } }, this.store.kv('settings') || {});
      this.useStudyDefaults();
      this.store.kv('studyNotice', { at: this.now(), before: Object.fromEntries(Object.keys(STUDY_DEFAULTS).map((k) => [k, before[k]])) });
    }
    if (from < 4) this.toFour();
    this.store.kv('schema', SCHEMA);
  }

  /** 0.5.0: "Include new words" became a number of them, and imported lists lose a stray "12.". */
  toFour() {
    const old = this.store.kv('settings');
    if (old?.quiz && 'includeNew' in old.quiz) {
      const { includeNew, ...quiz } = old.quiz;
      this.store.kv('settings', { ...old, quiz: { ...quiz, newWords: includeNew === false ? 0 : 'auto' } });
    }
    for (const l of this.store.all('lists')) {
      const name = l.source === 'csv' ? l.name.replace(/ \d{1,2}\.$/, '') : l.name;
      if (name !== l.name && name && !this.listByName(name)) this.store.put('lists', { ...l, name });
    }
    if (this.store.count('words')) this.store.kv('newsNotice', { version: '0.5.0', at: this.now() });
  }

  // ---- settings --------------------------------------------------------------------------

  settings() {
    return merge(DEFAULT_SETTINGS, this.store.kv('settings') || {});
  }
  setSettings(patch) {
    const next = merge(this.settings(), patch);
    this.store.kv('settings', next);
    return next;
  }
  /** Puts the study settings back to the recommended ones; the rest stay as they are. */
  useStudyDefaults() {
    return this.setSettings(STUDY_DEFAULTS);
  }
  /** True when the study settings are the recommended ones. */
  isStudyDefaults() {
    const s = this.settings();
    return Object.entries(STUDY_DEFAULTS).every(([k, v]) => (k === 'modes' ? Object.entries(v).every(([m, on]) => !!s.modes[m] === on) : s[k] === v));
  }

  /** Puts the notification settings back to the recommended ones (hours, days, lists and kinds of question stay). */
  useQuizDefaults() {
    return this.setSettings({ quiz: QUIZ_DEFAULTS });
  }
  isQuizDefaults() {
    const q = this.settings().quiz;
    return Object.entries(QUIZ_DEFAULTS).every(([k, v]) => q[k] === v);
  }
  /** New words a day in notifications, as a number. */
  quizNewWords() {
    const q = this.settings().quiz;
    return q.newWords === 'auto' ? recommendedNewWords(q) : Math.max(0, Number(q.newWords) || 0);
  }

  // ---- lists -----------------------------------------------------------------------------

  ensureSystemLists() {
    if (!this.store.get('lists', FOUND)) {
      this.store.put('lists', { id: FOUND, name: 'Found words', kind: 'system', createdAt: this.now(), note: 'Words you looked up and kept' });
    }
  }
  lists() {
    const all = this.store.all('lists');
    return all.sort((a, b) => (a.kind === 'system' ? -1 : b.kind === 'system' ? 1 : (a.createdAt || 0) - (b.createdAt || 0)));
  }
  list(id) {
    if (SMART[id]) return { id, name: SMART[id], kind: 'smart' };
    return this.store.get('lists', id) || null;
  }
  createList(name, extra = {}) {
    const clean = String(name || '').trim() || 'New list';
    return this.store.put('lists', { id: uid('l'), name: clean, kind: 'user', createdAt: this.now(), ...extra });
  }
  renameList(id, name) {
    const l = this.store.get('lists', id);
    if (!l) return null;
    return this.store.put('lists', { ...l, name: String(name || '').trim() || l.name });
  }
  /** Removes a list; its words stay in the library (and in their other lists). */
  deleteList(id) {
    if (id === FOUND) return;
    this.store.delete('lists', id);
    for (const w of this.words()) {
      if (w.lists.includes(id)) this.store.put('words', { ...w, lists: w.lists.filter((x) => x !== id) });
    }
  }
  listByName(name) {
    const n = String(name || '').trim().toLowerCase();
    return this.lists().find((l) => l.name.toLowerCase() === n) || null;
  }

  /**
   * Words in a list, or a smart list (all, due, new, struggling, lookedup, mixups, resting).
   * Words that are resting show in their lists but not as due, new or struggling.
   */
  listWords(listId, now = this.now()) {
    const words = this.words();
    if (!listId || listId === 'all') return words;
    if (listId === 'resting') return words.filter((w) => isResting(w, now));
    if (['due', 'new', 'struggling'].includes(listId)) {
      const up = words.filter((w) => !isResting(w, now));
      if (listId === 'due') return up.filter((w) => this.cards(w.id).some((c) => isDue(c, now)));
      if (listId === 'new') return up.filter((w) => this.cards(w.id).every((c) => c.state === 'new'));
      return up.filter((w) => this.isStruggling(w.id));
    }
    if (listId === 'lookedup') return words.filter((w) => this.lookupsFor(w) >= 3);
    if (listId === 'mixups') return words.filter((w) => this.mixupsOf(w.id).length);
    return words.filter((w) => w.lists.includes(listId));
  }
  /** The words of a list to practice: not the ones that are resting. */
  practiceWords(listId = 'all', now = this.now()) {
    return this.listWords(listId, now).filter((w) => !isResting(w, now));
  }

  // ---- words -------------------------------------------------------------------------------

  words() {
    return this.store.all('words').sort((a, b) => b.addedAt - a.addedAt);
  }
  word(id) {
    return this.store.get('words', id);
  }
  /** A word already in the library with this text (and meaning, if given). */
  findWord(text, meaning, fold = lower) {
    const t = fold(text);
    const m = meaning === undefined ? null : fold(meaning);
    return this.store.all('words').find((w) => fold(w.text) === t && (m === null || fold(w.meaning) === m)) || null;
  }
  /**
   * Words kept for a dictionary word: added from a look-up, or imported with the same text.
   * (A deck entry such as "digo" linked to decir for its examples doesn't count as decir.)
   */
  wordsForLemma(lemmaId, fold = lower) {
    return this.store.all('words').filter((w) => w.lemmaId === lemmaId && this.wordCounts(w, fold));
  }
  /** It stands for the dictionary word it's linked to. */
  wordCounts(w, fold = lower) {
    return w.source !== 'csv' || !w.lemma || fold(w.text) === fold(w.lemma);
  }

  /** Adds a word (and its practice cards). fields: text, meaning, ...; lists: list ids. */
  addWord(fields, lists = [FOUND]) {
    const now = this.now();
    const w = {
      id: uid('w'),
      lang: this.settings().lang,
      text: String(fields.text || '').trim(),
      meaning: String(fields.meaning || '').trim(),
      literal: fields.literal || '',
      alsoUsedAs: fields.alsoUsedAs || '',
      notes: fields.notes || '',
      hook: fields.hook || '',
      pos: fields.pos || '',
      posLabel: fields.posLabel || '',
      g: fields.g || '',
      lemmaId: fields.lemmaId ?? null,
      lemma: fields.lemma || '',
      conj: fields.conj || '',
      form: fields.form || '',
      formNote: fields.formNote || '',
      keyForms: fields.keyForms || '',
      example: fields.example || null,
      context: fields.context || '',
      category: fields.category || '',
      dateAdded: fields.dateAdded || dayKey(now),
      source: fields.source || 'typed',
      addedAt: fields.addedAt || now,
      updatedAt: now,
      lists: [...new Set(lists.filter(Boolean))],
    };
    if (Array.isArray(fields.fam)) w.fam = fields.fam;
    if (fields.bare) w.bare = true; // its example and forms come later (importer.completeWords)
    this.store.put('words', w);
    this.ensureCards(w);
    return w;
  }

  updateWord(id, patch) {
    const w = this.word(id);
    if (!w) return null;
    const next = { ...w, ...patch, updatedAt: this.now() };
    this.store.put('words', next);
    return next;
  }

  // ---- resting and removing -----------------------------------------------------------------

  /** A word doesn't come up in practice for some days (0: until you bring it back). */
  restWord(id, days, at = this.now()) {
    return this.updateWord(id, { rest: { at, until: days > 0 ? at + days * DAY : 0 } });
  }
  /** Back to practice. */
  wakeWord(id) {
    return this.updateWord(id, { rest: null });
  }

  /** Removes a word. It and its progress are kept for 30 days, to bring back. */
  removeWord(id, at = this.now()) {
    const w = this.word(id);
    if (!w) return null;
    const t = this.store.put('trash', { id, word: w, cards: this.cards(id), at });
    this.store.delete('words', id);
    for (const m of MODES) this.store.delete('cards', cardId(id, m));
    return t;
  }
  /** Brings a removed word back as it was: its progress, and the lists that are still there. */
  restoreWord(id) {
    const t = this.store.get('trash', id);
    if (!t) return null;
    const w = { ...t.word, lists: (t.word.lists || []).filter((l) => this.store.get('lists', l)) };
    this.store.put('words', w);
    for (const c of t.cards || []) this.store.put('cards', c);
    this.ensureCards(w);
    this.store.delete('trash', id);
    return w;
  }
  /** Removed words, the last one first: [{id, word, at, daysLeft}]. */
  trash() {
    return this.store
      .all('trash')
      .sort((a, b) => b.at - a.at)
      .map((t) => ({ ...t, daysLeft: Math.max(0, Math.ceil((t.at + TRASH_DAYS * DAY - this.now()) / DAY)) }));
  }
  /** Removed words older than 30 days go for good; so does one you say (id). */
  emptyTrash(id = null) {
    let n = 0;
    for (const t of this.store.all('trash')) {
      if (id ? t.id !== id : this.now() - t.at < TRASH_DAYS * DAY) continue;
      this.store.delete('trash', t.id);
      n++;
    }
    return n;
  }

  addToList(id, listId) {
    const w = this.word(id);
    if (!w || w.lists.includes(listId)) return w;
    return this.updateWord(id, { lists: [...w.lists, listId] });
  }
  removeFromList(id, listId) {
    const w = this.word(id);
    if (!w) return null;
    return this.updateWord(id, { lists: w.lists.filter((x) => x !== listId) });
  }

  // ---- cards -------------------------------------------------------------------------------

  ensureCards(w) {
    for (const m of MODES) {
      if (!this.store.get('cards', cardId(w.id, m))) this.store.put('cards', newCard(w.id, m, this.now()));
    }
  }
  cards(wordId) {
    return MODES.map((m) => this.store.get('cards', cardId(wordId, m))).filter(Boolean);
  }
  card(wordId, mode) {
    return this.store.get('cards', cardId(wordId, mode));
  }
  isStruggling(wordId) {
    return this.cards(wordId).some(isStruggling);
  }

  /**
   * Records an answer: grades the card, counts it for today. source: app | notification | widget
   * | lookup (a word you have, looked up again: a miss, not counted as practice). How many right
   * answers a new card needs on its first day is set for notifications (and the widget) and for
   * practice in the app separately.
   * this.lastAnswer keeps what's needed to undo it and whether the word just became a struggle.
   */
  answer(id, ok, source = 'app', at = this.now()) {
    const c = this.store.get('cards', id);
    if (!c) return null;
    const wasNew = c.state === 'new';
    const wordNew = wasNew && this.cards(c.wordId).every((x) => x.state === 'new');
    const wasStruggling = this.isStruggling(c.wordId);
    const { retention, dayOne, nextMorning, quiz } = this.settings();
    const outside = source === 'notification' || source === 'widget';
    const next = grade(c, ok, at, Math.random, { retention, dayOne: outside ? quiz.dayOne : dayOne, nextMorning });
    this.store.put('cards', next);
    const add = source === 'lookup' ? null : { reviewed: 1, right: ok ? 1 : 0, newSeen: wasNew ? 1 : 0, notif: outside ? 1 : 0, notifNew: outside && wordNew ? 1 : 0, notifMore: outside && wasNew && !wordNew ? 1 : 0 };
    if (add) this.bumpDay(at, add);
    this.lastAnswer = { id, prev: c, next, ok, at, add, becameStruggling: !wasStruggling && this.isStruggling(c.wordId) };
    return next;
  }

  /** Takes an answer back (from this.lastAnswer). */
  undoAnswer(info) {
    if (!info?.prev) return;
    this.store.put('cards', info.prev);
    if (info.add) this.bumpDay(info.at, Object.fromEntries(Object.entries(info.add).map(([k, v]) => [k, -v])));
  }

  /** Cards due now, most overdue first, for the enabled practice modes. */
  dueCards({ listId = 'all', modes = this.enabledModes(), now = this.now() } = {}) {
    const ids = new Set(this.practiceWords(listId, now).map((w) => w.id));
    return this.store
      .all('cards')
      .filter((c) => ids.has(c.wordId) && modes.includes(c.mode) && isDue(c, now))
      .sort((a, b) => a.due - b.due);
  }

  /**
   * New cards to start: the ways of practicing take turns (a new word's meaning, another word's
   * "say it", another's "by ear"), so new words keep coming in while the ones you started get
   * their other cards. Words come oldest first; for the other cards, words started in the last
   * two weeks go before the rest. A word's other cards wait until its meaning card is through
   * its first day, so a new word is met Spanish-first and not nine times in one evening. With
   * "space out look-alikes" on, a new word also waits while a word it's alike is being learned
   * (see alike.js). fresh, more: at most this many cards of words not started yet, and of ones
   * that are; dayOne: right answers a meaning card needs before the others follow; skipped(word):
   * true for a new word to put after the rest (asked lately, and left unanswered).
   */
  newCards({ listId = 'all', modes = this.enabledModes(), limit = Infinity, fresh: freshMax = Infinity, more: moreMax = Infinity, spaced = this.settings().spaceAlike, dayOne = this.settings().dayOne, skipped = null, now = this.now() } = {}) {
    const words = this.practiceWords(listId, now).sort((a, b) => a.addedAt - b.addedAt);
    if (skipped) words.sort((a, b) => !!skipped(a) - !!skipped(b));
    const learning = spaced ? this.wordsBeingLearned() : [];
    const recent = now - 14 * DAY;
    const lanes = modes.map((m) => {
      const later = m !== 'meaning' && modes.includes('meaning');
      const list = [];
      for (const w of words) {
        const c = this.card(w.id, m);
        if (!c || c.state !== 'new') continue;
        const first = later ? this.card(w.id, 'meaning') : null;
        if (later && (!first || first.state === 'new' || dayOneLeft(first, dayOne, now) > 0)) continue;
        list.push({ w, c, seen: first?.seen || 0, fresh: this.cards(w.id).every((x) => x.state === 'new') });
      }
      if (later) list.sort((a, b) => (b.seen >= recent) - (a.seen >= recent) || (a.seen >= recent ? a.seen - b.seen : a.w.addedAt - b.w.addedAt));
      return { list, i: 0 };
    });
    const startedNow = [];
    const out = [];
    let more = 0;
    for (let took = true; took && out.length < limit; ) {
      took = false;
      for (const lane of lanes) {
        while (lane.i < lane.list.length && out.length < limit) {
          const { w, c, fresh } = lane.list[lane.i++];
          if (fresh && !startedNow.includes(w)) {
            if (startedNow.length >= freshMax) continue;
            if (spaced && (alikeIn(w, learning) || alikeIn(w, startedNow))) continue;
            startedNow.push(w);
          } else if (!fresh && ++more > moreMax) continue;
          out.push(c);
          took = true;
          break;
        }
      }
    }
    return out;
  }

  /** On its first day, the right answers a card still needs (see srs.dayOneLeft). */
  dayOneLeft(card, now = this.now()) {
    return dayOneLeft(card, this.settings().dayOne, now);
  }

  /** Words practiced but not settled yet (none of their cards stays a week in memory). */
  wordsBeingLearned() {
    const now = this.now();
    return this.store.all('words').filter((w) => {
      if (isResting(w, now)) return false;
      const practiced = this.cards(w.id).filter((c) => c.state !== 'new');
      return practiced.length && !practiced.some(isSettled);
    });
  }

  /** The word a new word is waiting for (a look-alike being learned), or null. */
  heldBy(wordId) {
    const w = this.word(wordId);
    if (!w || !this.settings().spaceAlike || !this.cards(w.id).every((c) => c.state === 'new')) return null;
    return alikeIn(w, this.wordsBeingLearned());
  }

  enabledModes() {
    const m = this.settings().modes;
    const list = MODES.filter((x) => m[x]);
    return list.length ? list : ['meaning'];
  }

  newLeftToday(now = this.now()) {
    const d = this.day(now);
    return Math.max(0, this.settings().newPerDay - (d.newSeen || 0));
  }

  // ---- mix-ups and memory hooks ----------------------------------------------------------

  /** You typed b when a was asked: they're a mix-up pair, shown and practiced side by side. */
  noteMixup(aId, bId) {
    if (!aId || !bId || aId === bId) return;
    for (const [x, y] of [
      [aId, bId],
      [bId, aId],
    ]) {
      const w = this.word(x);
      if (w && !(w.mix || []).includes(y)) this.updateWord(x, { mix: [...(w.mix || []), y] });
    }
  }
  mixupsOf(wordId) {
    return (this.word(wordId)?.mix || []).map((id) => this.word(id)).filter(Boolean);
  }
  /** Your own reminder for a word that keeps slipping, shown after Reveal. */
  setHook(wordId, text) {
    return this.updateWord(wordId, { hook: String(text || '').trim().slice(0, 300) });
  }
  /** Struggling words without a reminder yet. */
  wordsNeedingHooks() {
    return this.practiceWords().filter((w) => !w.hook && this.isStruggling(w.id));
  }

  // ---- word families (for look-alikes) ---------------------------------------------------

  /** Dictionary words whose family hasn't been looked up yet. */
  wordsNeedingFamily() {
    return this.store.all('words').filter((w) => w.lemmaId != null && !Array.isArray(w.fam));
  }
  setFamily(wordId, ids) {
    const w = this.word(wordId);
    if (w) this.store.put('words', { ...w, fam: ids || [] });
  }

  // ---- look-up history -----------------------------------------------------------------

  /** Counts a look-up; outcome: looked | added | skipped. Returns the record. */
  noteLookup({ folded, text, lemma = '', lemmaId = null, meaning = '' }, outcome = 'looked') {
    if (!folded) return null;
    const id = `${this.settings().lang}:${folded}`;
    const r = this.store.get('lookups', id) || { id, folded, text, lemma, lemmaId, meaning, count: 0, skipped: 0, added: false, first: this.now(), last: 0 };
    const next = { ...r, text: text || r.text, lemma: lemma || r.lemma, lemmaId: lemmaId ?? r.lemmaId, meaning: meaning || r.meaning, last: this.now() };
    if (outcome === 'looked') next.count++;
    if (outcome === 'skipped') next.skipped++;
    if (outcome === 'added') next.added = true;
    this.store.put('lookups', next);
    return next;
  }
  lookupRecord(folded) {
    return this.store.get('lookups', `${this.settings().lang}:${folded}`) || null;
  }
  /** Times this base word was looked up, through any of its forms. */
  lookupsOfLemma(lemmaId) {
    if (lemmaId == null) return 0;
    return this.store.all('lookups').filter((r) => r.lemmaId === lemmaId).reduce((s, r) => s + r.count, 0);
  }
  /** Times a word in your library was looked up. */
  lookupsFor(w) {
    if (w.lemmaId != null) return this.lookupsOfLemma(w.lemmaId);
    return this.lookupRecord(lower(w.text))?.count || 0;
  }
  recentLookups(limit = 30) {
    return this.store
      .all('lookups')
      .sort((a, b) => b.last - a.last)
      .slice(0, limit);
  }
  clearLookups() {
    this.store.clear('lookups');
  }

  /**
   * A word you have, looked up again: it didn't come back when you met it, so its meaning card
   * counts as missed (once a day, only once it's been learned). Returns {word, info} (info for
   * undoAnswer) or null.
   */
  countLookupMiss(lemmaId, fold = lower) {
    if (lemmaId == null) return null;
    const today = dayKey(this.now());
    for (const w of this.wordsForLemma(lemmaId, fold)) {
      const c = this.card(w.id, 'meaning');
      if (!c || c.state !== 'review') continue;
      if (w.lookMiss === today) return null;
      this.updateWord(w.id, { lookMiss: today });
      this.answer(c.id, false, 'lookup');
      return { word: w, info: this.lastAnswer };
    }
    return null;
  }

  // ---- replies to text-style messages ----------------------------------------------------

  addReply({ at = this.now(), wordId = '', word = '', style = 'question', message = '', reply = '' }) {
    if (!String(reply).trim()) return null;
    return this.store.put('replies', { id: uid('r'), at, wordId, word, style, message: String(message).slice(0, 400), reply: String(reply).slice(0, 2000) });
  }
  replies() {
    return this.store.all('replies').sort((a, b) => b.at - a.at);
  }
  deleteReply(id) {
    this.store.delete('replies', id);
  }
  clearReplies() {
    this.store.clear('replies');
  }

  // ---- prompt packs ---------------------------------------------------------------------------

  /** Adds a pack's rows ([{word, style, message, english, from}]) under its name. */
  addPack(name, rows, fold = lower) {
    const pack = String(name || 'Prompt pack').trim() || 'Prompt pack';
    const now = this.now();
    let n = 0;
    for (const r of rows) {
      this.store.put('prompts', { id: uid('p'), pack, word: fold(r.word), text: r.word, style: r.style, message: r.message, english: r.english || '', from: r.from || '', addedAt: now, used: 0 });
      n++;
    }
    return n;
  }
  /** [{name, messages, words, matched}]: matched = words that are in your library. */
  packs(fold = lower) {
    const mine = new Set();
    for (const w of this.store.all('words')) {
      mine.add(fold(w.text));
      if (w.lemma) mine.add(fold(w.lemma));
    }
    const by = new Map();
    for (const p of this.store.all('prompts')) {
      if (!by.has(p.pack)) by.set(p.pack, { name: p.pack, messages: 0, words: new Set(), addedAt: p.addedAt });
      const x = by.get(p.pack);
      x.messages++;
      x.words.add(p.word);
    }
    return [...by.values()].map((x) => ({ name: x.name, messages: x.messages, words: x.words.size, matched: [...x.words].filter((w) => mine.has(w)).length, addedAt: x.addedAt }));
  }
  deletePack(name) {
    for (const p of this.store.all('prompts')) if (p.pack === name) this.store.delete('prompts', p.id);
  }
  /** A word's prompt-pack messages. index: from promptIndex(), when asking for many words. */
  promptsFor(word, fold = lower, index = null) {
    const ix = index || this.promptIndex();
    const keys = [...new Set([fold(word.text), word.lemma ? fold(word.lemma) : null].filter(Boolean))];
    return keys.flatMap((k) => ix.get(k) || []);
  }
  /** Prompt-pack messages by word. */
  promptIndex() {
    const ix = new Map();
    for (const p of this.store.all('prompts')) {
      if (!ix.has(p.word)) ix.set(p.word, []);
      ix.get(p.word).push(p);
    }
    return ix;
  }
  markPromptUsed(id) {
    const p = this.store.get('prompts', id);
    if (p) this.store.put('prompts', { ...p, used: (p.used || 0) + 1 });
  }

  // ---- texts (messages from packs, example sentences and everyday phrases) ----------------

  /** A text's record, by its words (case, accents and punctuation aside), or null. */
  textRecord(text) {
    return this.store.get('texts', textKey(text)) || null;
  }
  /** You answered this text: others get their turn before it comes again. */
  markTextUsed(text) {
    const id = textKey(text);
    if (!id) return;
    const r = this.store.get('texts', id) || { id, text, used: 0, weird: false };
    this.store.put('texts', { ...r, used: (r.used || 0) + 1, last: this.now() });
  }
  /** "Weird": this text won't be sent again (on: false brings it back). */
  setWeird(text, on = true, word = '') {
    const id = textKey(text);
    if (!id) return;
    const r = this.store.get('texts', id) || { id, text, used: 0 };
    this.store.put('texts', { ...r, text, weird: on, word: word || r.word || '', last: this.now() });
  }
  weirdTexts() {
    return this.store
      .all('texts')
      .filter((t) => t.weird)
      .sort((a, b) => (b.last || 0) - (a.last || 0));
  }

  // ---- when words were last asked in a notification ----------------------------------------

  /** {word id: when a notification last brought it, as a card or in a text}. */
  askedAt() {
    return this.store.kv('asked') || {};
  }
  /** From the phone's record: [{word, at}]. */
  noteAsked(list) {
    if (!list.length) return;
    const next = {};
    for (const [id, at] of Object.entries(this.askedAt())) if (this.word(id)) next[id] = at;
    for (const { word, at } of list) if (this.word(word)) next[word] = Math.max(next[word] || 0, at);
    this.store.kv('asked', next);
  }

  // ---- words you already know (for the coverage meter) ------------------------------------

  markKnown(norms) {
    const lang = this.settings().lang;
    for (const n of norms) this.store.put('known', { id: `${lang}:${n}`, norm: n, at: this.now() });
  }
  unmarkKnown(norm) {
    this.store.delete('known', `${this.settings().lang}:${norm}`);
  }
  knownNorms() {
    const pre = `${this.settings().lang}:`;
    return new Set(
      this.store
        .all('known')
        .filter((k) => k.id.startsWith(pre))
        .map((k) => k.norm),
    );
  }

  // ---- daily counts ---------------------------------------------------------------------

  days() {
    return this.store.kv('days') || {};
  }
  day(ms = this.now()) {
    return this.days()[dayKey(ms)] || { reviewed: 0, right: 0, newSeen: 0, notif: 0 };
  }
  bumpDay(ms, add) {
    const days = { ...this.days() };
    const k = dayKey(ms);
    const d = { reviewed: 0, right: 0, newSeen: 0, notif: 0, ...(days[k] || {}) };
    for (const [key, v] of Object.entries(add)) d[key] = Math.max(0, (d[key] || 0) + v);
    days[k] = d;
    // keep about a year
    const keys = Object.keys(days).sort();
    while (keys.length > 400) delete days[keys.shift()];
    this.store.kv('days', days);
  }
  /** Days in a row with practice, ending today (or yesterday, if today has none yet). */
  streak(now = this.now()) {
    const days = this.days();
    let n = 0;
    let t = now;
    if (!(days[dayKey(t)]?.reviewed > 0)) t -= DAY;
    while (days[dayKey(t)]?.reviewed > 0) {
      n++;
      t -= DAY;
    }
    return n;
  }

  totals(now = this.now()) {
    const words = this.store.all('words');
    const cards = this.store.all('cards');
    const modes = this.enabledModes();
    const active = cards.filter((c) => modes.includes(c.mode));
    return {
      words: words.length,
      due: active.filter((c) => isDue(c, now)).length,
      fresh: this.newCards({ modes }).length,
      learned: words.filter((w) => isSettled(this.card(w.id, 'meaning'))).length,
      struggling: words.filter((w) => this.isStruggling(w.id)).length,
    };
  }
}
