// SPDX-License-Identifier: GPL-3.0-only
//
// The word library: words, the lists they're in, their practice cards, the look-up history,
// settings and daily counts, and what practice needs besides: replies to text-style messages,
// prompt packs, words marked known, mix-ups and memory hooks. Everything the screens change
// goes through here.

import { uid, dayKey, DAY } from './util.js';
import { newCard, grade, cardId, isDue, isStruggling, isSettled, migrateCard, MODES } from './srs.js';
import { alikeIn } from './alike.js';

export const FOUND = 'found'; // the list words captured from other apps go to
export const SMART = {
  all: 'All words',
  due: 'Due now',
  new: 'Not practiced yet',
  struggling: 'Struggling',
  lookedup: 'Looked up 3+ times',
  mixups: 'Mix-ups',
};
const SCHEMA = 2;

export const DEFAULT_SETTINGS = {
  lang: 'es',
  newPerDay: 10,
  sessionSize: 20,
  retention: 0.9, // FSRS: review when the chance of remembering falls to this
  modes: { meaning: true, say: true, ear: false, write: false },
  typeSay: true, // type the Spanish on "say it" cards
  needArticle: true, // nouns typed with el/la/un/una
  spaceAlike: true, // a new word waits while a look-alike is being learned
  dictation: { sentences: false }, // dictation: the example sentence instead of the word
  persons: { vos: false, vosotros: false },
  voice: { rate: 0.95, autoPlay: true },
  quiz: {
    on: false,
    everyMin: 120,
    startMin: 8 * 60,
    endMin: 21 * 60,
    days: [true, true, true, true, true, true, true], // Sunday first
    list: 'all',
    types: { meaning: true, say: true, ear: false, conj: false },
    // how questions arrive: flip (Reveal, then got it / missed), type (type the Spanish),
    // question / comment (a text using the word; reply in the notification)
    styles: { flip: true, type: true, question: true, comment: true },
    showMeaning: false, // conjugation questions: the verb's meaning with the question
    includeNew: true,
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
   * state from their interval (srs.migrateCard), and every word gets a dictation card.
   */
  migrate({ force = false } = {}) {
    if (!force && (this.store.kv('schema') || 1) >= SCHEMA) return;
    for (const c of this.store.all('cards')) {
      const m = migrateCard(c);
      if (m !== c) this.store.put('cards', m);
    }
    for (const w of this.store.all('words')) this.ensureCards(w);
    this.store.kv('schema', SCHEMA);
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

  /** Words in a list, or a smart list (all, due, new, struggling, lookedup, mixups). */
  listWords(listId, now = this.now()) {
    const words = this.words();
    if (!listId || listId === 'all') return words;
    if (listId === 'due') return words.filter((w) => this.cards(w.id).some((c) => isDue(c, now)));
    if (listId === 'new') return words.filter((w) => this.cards(w.id).every((c) => c.state === 'new'));
    if (listId === 'struggling') return words.filter((w) => this.isStruggling(w.id));
    if (listId === 'lookedup') return words.filter((w) => this.lookupsFor(w) >= 3);
    if (listId === 'mixups') return words.filter((w) => this.mixupsOf(w.id).length);
    return words.filter((w) => w.lists.includes(listId));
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
    return this.store.all('words').filter((w) => w.lemmaId === lemmaId && (w.source !== 'csv' || !w.lemma || fold(w.text) === fold(w.lemma)));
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

  deleteWord(id) {
    this.store.delete('words', id);
    for (const m of MODES) this.store.delete('cards', cardId(id, m));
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
   * | lookup (a word you have, looked up again: a miss, not counted as practice).
   * this.lastAnswer keeps what's needed to undo it and whether the word just became a struggle.
   */
  answer(id, ok, source = 'app', at = this.now()) {
    const c = this.store.get('cards', id);
    if (!c) return null;
    const wasNew = c.state === 'new';
    const wasStruggling = this.isStruggling(c.wordId);
    const next = grade(c, ok, at, Math.random, { retention: this.settings().retention });
    this.store.put('cards', next);
    const add = source === 'lookup' ? null : { reviewed: 1, right: ok ? 1 : 0, newSeen: wasNew ? 1 : 0, notif: source === 'notification' || source === 'widget' ? 1 : 0 };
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
    const ids = new Set(this.listWords(listId, now).map((w) => w.id));
    return this.store
      .all('cards')
      .filter((c) => ids.has(c.wordId) && modes.includes(c.mode) && isDue(c, now))
      .sort((a, b) => a.due - b.due);
  }

  /**
   * New cards to start, oldest words first. A word's other cards wait until its meaning card has
   * been seen once, so a new word is met Spanish-first. With "space out look-alikes" on, a new
   * word also waits while a word it's alike is being learned (see alike.js).
   */
  newCards({ listId = 'all', modes = this.enabledModes(), limit = Infinity, spaced = this.settings().spaceAlike } = {}) {
    const words = this.listWords(listId).slice().sort((a, b) => a.addedAt - b.addedAt);
    const learning = spaced ? this.wordsBeingLearned() : [];
    const startedNow = [];
    const out = [];
    for (const w of words) {
      const fresh = this.cards(w.id).every((c) => c.state === 'new');
      if (spaced && fresh) {
        if (alikeIn(w, learning) || alikeIn(w, startedNow)) continue;
      }
      let took = false;
      for (const m of modes) {
        const c = this.card(w.id, m);
        if (!c || c.state !== 'new') continue;
        if (m !== 'meaning' && modes.includes('meaning')) {
          const first = this.card(w.id, 'meaning');
          if (!first || first.state === 'new') continue;
        }
        out.push(c);
        took = true;
        if (out.length >= limit) return out;
      }
      if (took && fresh) startedNow.push(w);
    }
    return out;
  }

  /** Words practiced but not settled yet (none of their cards stays a week in memory). */
  wordsBeingLearned() {
    return this.store.all('words').filter((w) => {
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
    return this.words().filter((w) => !w.hook && this.isStruggling(w.id));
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
