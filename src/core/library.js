// SPDX-License-Identifier: GPL-3.0-only
//
// The word library: words, the lists they're in, their practice cards, the look-up history,
// settings and daily counts. Everything the screens change goes through here.

import { uid, dayKey, DAY } from './util.js';
import { newCard, grade, cardId, isDue, isStruggling, MODES } from './srs.js';

export const FOUND = 'found'; // the list words captured from other apps go to
export const SMART = {
  all: 'All words',
  due: 'Due now',
  new: 'Not practiced yet',
  struggling: 'Struggling',
};

export const DEFAULT_SETTINGS = {
  lang: 'es',
  newPerDay: 10,
  sessionSize: 20,
  modes: { meaning: true, say: true, ear: false },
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

export class Library {
  constructor(store, { now = () => Date.now() } = {}) {
    this.store = store;
    this.now = now;
    this.ensureSystemLists();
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

  /** Words in a list, or a smart list (all, due, new, struggling). */
  listWords(listId, now = this.now()) {
    const words = this.words();
    if (!listId || listId === 'all') return words;
    if (listId === 'due') return words.filter((w) => this.cards(w.id).some((c) => isDue(c, now)));
    if (listId === 'new') return words.filter((w) => this.cards(w.id).every((c) => c.state === 'new'));
    if (listId === 'struggling') return words.filter((w) => this.isStruggling(w.id));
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
  findWord(text, meaning, fold = (s) => String(s || '').toLowerCase()) {
    const t = fold(text);
    const m = meaning === undefined ? null : fold(meaning);
    return this.store.all('words').find((w) => fold(w.text) === t && (m === null || fold(w.meaning) === m)) || null;
  }
  /**
   * Words kept for a dictionary word: added from a look-up, or imported with the same text.
   * (A deck entry such as "digo" linked to decir for its examples doesn't count as decir.)
   */
  wordsForLemma(lemmaId, fold = (s) => String(s || '').toLowerCase()) {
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

  /** Records an answer: grades the card, counts it for today. source: app | notification. */
  answer(id, ok, source = 'app', at = this.now()) {
    const c = this.store.get('cards', id);
    if (!c) return null;
    const wasNew = c.state === 'new';
    const next = grade(c, ok, at);
    this.store.put('cards', next);
    this.bumpDay(at, { reviewed: 1, right: ok ? 1 : 0, newSeen: wasNew ? 1 : 0, notif: source === 'notification' ? 1 : 0 });
    return next;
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
   * New cards to start, oldest words first. A word's "say it" and "by ear" cards wait until its
   * meaning card has been seen once, so a new word is met Spanish-first.
   */
  newCards({ listId = 'all', modes = this.enabledModes(), limit = Infinity } = {}) {
    const words = this.listWords(listId).slice().sort((a, b) => a.addedAt - b.addedAt);
    const out = [];
    for (const w of words) {
      for (const m of modes) {
        const c = this.card(w.id, m);
        if (!c || c.state !== 'new') continue;
        if (m !== 'meaning' && modes.includes('meaning')) {
          const first = this.card(w.id, 'meaning');
          if (!first || first.state === 'new') continue;
        }
        out.push(c);
        if (out.length >= limit) return out;
      }
    }
    return out;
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
  recentLookups(limit = 30) {
    return this.store
      .all('lookups')
      .sort((a, b) => b.last - a.last)
      .slice(0, limit);
  }
  clearLookups() {
    this.store.clear('lookups');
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
    for (const [key, v] of Object.entries(add)) d[key] = (d[key] || 0) + v;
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
      learned: words.filter((w) => {
        const c = this.card(w.id, 'meaning');
        return c && c.state === 'review' && c.ivl >= 7;
      }).length,
      struggling: words.filter((w) => this.isStruggling(w.id)).length,
    };
  }
}
