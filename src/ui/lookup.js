// SPDX-License-Identifier: GPL-3.0-only
//
// Looking words up: the Look up tab (search in Spanish or English, recent look-ups, text in
// pictures) and the word card: meaning, the base word and the form's tense and person, examples,
// conjugation, family, how common it is, how often you've looked it up; a phrase also word for
// word, and with Offline Translator installed, how you'd really say it. Then Add, Add to a list, or Skip. Looking up a word you already have, from outside the
// app, counts as a miss for it (with Undo). The same card runs in the popup over other apps.

import { esc, icon, onAct, debounce } from './dom.js';
import { bandPill, exampleBlock, senseList, conjTable, familyBlock, personsFor, emptyState } from './parts.js';
import { wordFields, phraseFields, formNote } from '../core/words.js';
import { FOUND } from '../core/library.js';
import { buildSession } from '../core/practice.js';
import { log, errorText } from '../core/log.js';
import { relTime } from '../core/util.js';
import { literalGloss, seemsEnglish } from '../core/gloss.js';
import { fillTranslation } from './translate.js';

// ---- the tab -------------------------------------------------------------------------------------

export function renderLookupTab(app, view) {
  const recent = app.lib.recentLookups(30);
  view.innerHTML = `<header class="big"><h1>Look up</h1></header>
    <div class="search"><input id="q" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Spanish or English">
      <button class="iconbtn" data-act="paste" aria-label="Paste">${icon('clipboard')}</button>
      <button class="iconbtn accent" data-act="picture" aria-label="From a picture">${icon('camera')}</button></div>
    <div id="sugg"></div>
    <div class="section-title">Recent look-ups</div>
    ${recent.length ? `<div class="list">${recent.map(recentRow).join('')}</div>` : emptyState('search', 'Words you look up show here, with how many times.<br>Tip: in any app, select a word and pick <b>La Langua</b> from the menu, or turn on <b>Circle to look up</b> in Settings to circle words anywhere.')}`;
  const q = view.querySelector('#q');
  const sugg = view.querySelector('#sugg');
  const showSuggestions = debounce(async () => {
    const text = q.value.trim();
    if (!text) {
      sugg.innerHTML = '';
      return;
    }
    try {
      const [list, eng] = await Promise.all([/\s/.test(text) ? [] : app.dict.suggest(text, 6), looksEnglish(text) ? app.dict.reverse(text, { limit: 4 }) : null]);
      if (q.value.trim() !== text) return; // typed on meanwhile
      sugg.innerHTML = `<div class="list"><button class="item" data-act="go" data-text="${esc(text)}"><span class="ic">${icon('search', 'sm')}</span><div class="grow"><div class="t">Look up “${esc(text)}”</div><div class="s">any form: dijeron, hinchas, dámelo</div></div></button>${list
        .filter((l) => l.word !== text)
        .map((l) => `<button class="item" data-act="go" data-text="${esc(l.word)}"><div class="grow"><div class="t">${esc(l.word)}</div><div class="s ellipsis">${esc(l.meaning)}</div></div>${bandPill(l.band)}</button>`)
        .join('')}</div>${eng?.length ? englishList(app, text, eng, true) : ''}`;
    } catch (e) {
      log.warn('dict', errorText(e));
    }
  }, 120);
  q.addEventListener('input', showSuggestions);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && q.value.trim()) {
      q.blur();
      openLookup(app, q.value.trim(), { source: 'typed' });
    }
  });
  onAct(view, {
    go: (el) => openLookup(app, el.dataset.text, { source: 'typed' }),
    english: (el) => openEnglish(app, el.dataset.text),
    recent: (el) => openLookup(app, el.dataset.text, { source: 'recent' }),
    paste: async () => {
      const t = await app.platform.clipboard().catch(() => '');
      if (t) {
        q.value = t.trim().slice(0, 200);
        openLookup(app, q.value, { source: 'paste' });
      } else app.toast('Nothing to paste');
    },
    picture: () => pictureSheet(app),
  });
}

/** Could be English: plain letters, a few words. */
function looksEnglish(text) {
  return /^[a-z' -]+$/i.test(text) && text.trim().split(/\s+/).length <= 4;
}

/** Spanish words for an English one: [{lemma, gloss, q}] as rows; more: a "more" row at the end. */
function englishList(app, text, rows, more = false) {
  const L = app.lang;
  return `<div class="section-title">${icon('swap', 'sm')} In English: “${esc(text)}”</div><div class="list">${rows
    .map((r) => {
      const art = r.lemma.pos === 'noun' ? L.article(r.lemma.g, r.lemma.word) : '';
      return `<button class="item" data-act="go" data-text="${esc(r.lemma.word)}"><div class="grow"><div class="t">${art ? `<span class="muted" style="font-weight:400">${esc(art)} </span>` : ''}${esc(r.lemma.word)} <small class="muted">${esc(L.POS_LABEL[r.lemma.pos] || r.lemma.pos)}</small></div><div class="s ellipsis">${esc(r.gloss)}${r.q ? ` · ${esc(r.q)}` : ''}</div></div>${bandPill(r.lemma.band)}</button>`;
    })
    .join('')}${more ? `<button class="item" data-act="english" data-text="${esc(text)}"><span class="ic">${icon('swap', 'sm')}</span><div class="grow"><div class="t">More for “${esc(text)}”</div></div><span class="chev">${icon('chev', 'sm')}</span></button>` : ''}</div>`;
}

/** English to Spanish: every match for an English word, best first. */
export function openEnglish(app, text) {
  app.page(`English: ${text}`, async (view) => {
    view.innerHTML = '<div class="empty">Looking…</div>';
    let rows = [];
    try {
      await app.dictReady;
      rows = (await app.dict.reverse(text, { limit: 30 })) || [];
    } catch (e) {
      log.warn('dict', errorText(e));
    }
    view.innerHTML = rows.length
      ? `<p class="small muted" style="margin-top:0">Best matches first: the main meaning of a common word ranks higher. Mexican and Latin American words come before other regions'.</p>${englishList(app, text, rows)}`
      : emptyState('search', `No Spanish words found for “${esc(text)}”.`);
    onAct(view, { go: (el) => openLookup(app, el.dataset.text, { source: 'typed' }) });
  });
}

function recentRow(r) {
  const badge = r.added ? `<span class="pill good">kept</span>` : r.count >= 3 ? `<span class="pill warn">${r.count}×</span>` : r.count > 1 ? `<span class="pill">${r.count}×</span>` : '';
  const base = r.lemma && r.lemma !== r.text ? ` → ${esc(r.lemma)}` : '';
  return `<button class="item" data-act="recent" data-text="${esc(r.text)}"><div class="grow"><div class="t ellipsis">${esc(r.text)}<span class="muted" style="font-weight:400">${base}</span></div><div class="s ellipsis">${esc(r.meaning || '')} · ${esc(relTime(r.last))}</div></div>${badge}</button>`;
}

/** Screenshot or photo: pick a source, read its text, pick a word. */
export function pictureSheet(app, { popup = null } = {}) {
  app.sheet('Text in a picture', (el, close) => {
    el.innerHTML = `<p class="muted" style="margin-top:0">A screenshot of a post or subtitles, or a photo of a TV, page or sign. Some streaming apps block screenshots; a photo of the screen works.</p>
      <div class="list"><button class="item" data-act="gallery"><span class="ic">${icon('image', 'sm')}</span><div class="grow"><div class="t">Choose a picture</div><div class="s">Screenshots and photos</div></div></button>
      <button class="item" data-act="camera"><span class="ic">${icon('camera', 'sm')}</span><div class="grow"><div class="t">Take a photo</div><div class="s">Of a screen, a page or a sign</div></div></button></div>`;
    onAct(el, {
      gallery: () => {
        close();
        readPicture(app, 'gallery', '', popup);
      },
      camera: () => {
        close();
        readPicture(app, 'camera', '', popup);
      },
    });
  });
}

export async function readPicture(app, source, uri = '', popup = null) {
  app.toast('Reading the text…', 1500);
  let r;
  try {
    r = await app.platform.ocr(source, uri);
  } catch (e) {
    log.warn('ocr', errorText(e));
    app.toast(e?.message || 'Couldn’t read the picture', 3500);
    return;
  }
  if (!r || r.cancelled) return;
  if (!r.words?.length) {
    app.toast('No text found in that picture', 3000);
    return;
  }
  const { showPicked } = await import('./popup.js');
  showPicked(app, r, popup);
}

// ---- the word card --------------------------------------------------------------------------------

/** Opens a page with the look-up of text. */
export function openLookup(app, text, { context = '', source = 'typed' } = {}) {
  const page = app.page('Look up', (view, pg) => {
    const card = new WordCard(app, view, { context, source, mode: 'page', page: pg });
    pg.refresh = () => card.render();
    card.load(text);
  }, { actions: true });
  return page;
}

export class WordCard {
  /** host: the element to fill. opts: {mode: page|popup, context, source, onDone, actionsEl} */
  constructor(app, host, opts) {
    this.app = app;
    this.host = host;
    this.opts = opts;
    this.entries = new Map();
    this.history = [];
    this.tense = 'pres';
    this.res = null;
    this.sel = 0;
    this.noted = new Set();
  }

  async load(text, { push = false } = {}) {
    if (push && this.res) this.history.push({ res: this.res, sel: this.sel });
    this.pushed = push;
    // a newer look-up (the text was edited meanwhile) wins over this one
    const seq = (this.seq = (this.seq || 0) + 1);
    this.host.innerHTML = `<div class="empty">Looking up “${esc(text)}”…</div>`;
    let res;
    try {
      await this.app.dictReady;
      res = await this.app.dict.find(text, { limit: 6 });
    } catch (e) {
      if (seq !== this.seq) return;
      log.error('dict', errorText(e));
      this.host.innerHTML = emptyState('warn', `The dictionary couldn’t be read. ${esc(e?.message || '')}`);
      return;
    }
    if (seq !== this.seq) return;
    this.res = res;
    this.sel = 0;
    this.literal = '';
    this.natural = '';
    this.fromEnglish = false;
    await this.loadEntry();
    if (seq !== this.seq) return;
    this.render();
  }

  get current() {
    return this.res?.results?.[this.sel] || null;
  }

  async loadEntry() {
    const r = this.current;
    if (!r || this.entries.has(r.lemma.id)) return;
    try {
      this.entries.set(r.lemma.id, await this.app.dict.entry(r.lemma.id));
    } catch (e) {
      log.warn('dict', errorText(e));
    }
    // count the look-up once per word shown
    const key = `${this.res.folded}|${r.lemma.id}`;
    if (!this.noted.has(key) && this.sel === 0) {
      this.noted.add(key);
      this.app.lib.noteLookup({ folded: this.res.folded, text: this.res.text, lemma: r.lemma.word, lemmaId: r.lemma.id, meaning: r.lemma.meaning }, 'looked');
      // a word you have, met and looked up again: it didn't come back, so it counts as a miss
      if (!this.pushed && !['library', 'recent'].includes(this.opts.source)) this.countMiss(r.lemma.id);
    }
  }

  countMiss(lemmaId) {
    const app = this.app;
    const miss = app.lib.countLookupMiss(lemmaId, app.lang.fold);
    if (!miss) return;
    app.toast(`You have “${miss.word.text}”: counted as a miss, so it comes back soon`, 6000, {
      action: 'Undo',
      onAction: () => {
        app.lib.undoAnswer(miss.info);
        app.toast('Not counted');
      },
    });
  }

  /** A phrase or sentence, word for word (filled in when it's ready). */
  async fillLiteral() {
    const el = this.host.querySelector('#lit');
    if (!el || !this.res) return;
    const app = this.app;
    try {
      app.glossCache = app.glossCache || new Map();
      const own = (id) => app.lib.wordsForLemma(id, app.lang.fold)[0]?.meaning || '';
      const g = await literalGloss(app.dict, app.lang, this.res.text, { cache: app.glossCache, own });
      this.literal = g.line;
      if (!this.host.contains(el)) return;
      // most of its words aren't Spanish ones: it's an English phrase, so the other way around
      const english = seemsEnglish(app.lang, this.res.text, g);
      if (english) el.innerHTML = '<div class="natural" id="nat" hidden></div>';
      else el.innerHTML = `<h3>Word by word</h3>${interlinear(g)}<div class="literal"><span class="muted">Literally:</span> ${esc(g.line)}</div><div class="literal natural" id="nat" hidden></div>`;
      el.hidden = english;
      await this.fillNatural(english ? { from: 'en', to: app.lang.code, label: `In ${app.lang.name}` } : {});
      if (english && this.natural) el.hidden = false;
    } catch (e) {
      log.warn('gloss', errorText(e));
      el.remove();
    }
  }

  /** How you'd really say it, from Offline Translator (when it's there). */
  async fillNatural(opts = {}) {
    const el = this.host.querySelector('#nat');
    if (!el || !this.res) return;
    const res = this.res;
    const t = await fillTranslation(this.app, el, res.text, opts);
    if (this.res !== res) return;
    this.natural = t;
    this.fromEnglish = !!opts.from;
    if (opts.from && t && this.host.contains(el)) {
      el.innerHTML += ` <button class="btn sm" data-act="word" data-word="${esc(t)}">Look it up</button>`;
    }
  }

  /** Not found in Spanish: maybe it's English. */
  async fillEnglish() {
    const el = this.host.querySelector('#eng');
    if (!el || !this.res || !looksEnglish(this.res.text)) return;
    try {
      const rows = await this.app.dict.reverse(this.res.text, { limit: 5 });
      if (rows?.length && this.host.contains(el)) el.innerHTML = englishList(this.app, this.res.text, rows, true);
      return rows?.length || 0;
    } catch (e) {
      log.warn('dict', errorText(e));
    }
  }

  render() {
    const app = this.app;
    const L = app.lang;
    const res = this.res;
    if (!res) return;
    const r = this.current;
    const back = this.history.length ? `<button class="chip" data-act="hist">${icon('back', 'sm')} back</button>` : '';
    if (!r) {
      this.host.innerHTML = `${back}<div class="card"><div class="word-head"><div class="w grow">${esc(res.text)}</div><button class="iconbtn accent" data-act="say" data-text="${esc(res.text)}">${icon('speaker')}</button></div>
        <p class="muted">${res.phrase ? 'Not in the dictionary as a phrase.' : 'Not in the dictionary.'} You can still keep it with your own meaning.</p>
        ${res.phrase ? this.wordChips(res.words) : '<div class="literal natural" id="nat" hidden></div>'}</div>
        ${res.phrase && res.words?.length > 1 ? '<div class="card" id="lit"><h3>Word by word</h3><div class="muted small">Reading it word for word…</div></div>' : ''}
        <div id="eng"></div>`;
      this.actions(`<div class="btns"><button class="btn" data-act="skip">Skip</button><button class="btn primary" data-act="keep">${icon('plus')} Keep it</button></div>`);
      this.wire();
      if (res.phrase) {
        this.fillLiteral();
        this.fillEnglish();
      } else this.fillEnglish().then((n) => n || this.fillNatural());
      return;
    }
    let e = this.entries.get(r.lemma.id) || { ...r.lemma, examples: [], family: null };
    if (r.reflexive) e = app.dict.reflexiveView(e);
    const settings = app.lib.settings();
    const choices =
      res.results.length > 1
        ? `<div class="choices">${res.results
            .map((x, i) => `<button class="chip${i === this.sel ? ' on' : ''}" data-act="pick" data-i="${i}">${esc(x.lemma.word)} <small>${esc(L.POS_LABEL[x.lemma.pos] || x.lemma.pos)}</small></button>`)
            .join('')}</div>`
        : '';
    const isForm = r.kind !== 'word' && r.kind !== 'phrase' && L.fold(r.form || res.text) !== L.fold(r.lemma.word);
    const art = r.lemma.pos === 'noun' ? L.article(r.lemma.g, r.lemma.word) : '';
    let note = '';
    if (r.kind === 'verb' && r.slots?.length) {
      const clit = r.clitics?.length ? ` + ${r.clitics.join(' + ')}` : '';
      note = `<div class="formnote"><b>${esc(res.text)}</b> = ${esc(r.slots.slice(0, 3).map(L.slotLabel).join(' · or · '))}${esc(clit)}</div>`;
    } else if (r.kind === 'form' && r.describe && r.describe !== 'form') {
      note = `<div class="formnote"><b>${esc(res.text)}</b> = ${esc(r.describe)} of ${esc(r.lemma.word)}</div>`;
    } else if (isForm) {
      note = `<div class="formnote"><b>${esc(res.text)}</b> is a form of ${esc(r.lemma.word)}</div>`;
    }
    const times = app.lib.lookupsOfLemma(r.lemma.id);
    const kept = app.lib.wordsForLemma(r.lemma.id, L.fold);
    const timesPill = times >= 3 && !kept.length ? `<span class="pill warn">looked up ${times}×</span>` : times >= 2 ? `<span class="pill">looked up ${times}×</span>` : '';
    const examples = (e.examples || []).map((x) => exampleBlock(L, x, { note: formNote(L, e, x.form) })).join('');
    const conj = e.table ? `<div class="card"><h3>Conjugation</h3>${conjTable(L, e.table, this.tense, personsFor(settings))}</div>` : '';
    const fam = e.family && (e.family.b.length || e.family.d.length || e.family.s.length) ? `<div class="card"><h3>Word family</h3>${familyBlock(e.family)}</div>` : '';
    const ety = e.etym ? `<details class="more"><summary>Where it comes from</summary><p class="small muted">${esc(e.etym)}</p></details>` : '';
    this.host.innerHTML = `${back}${choices}
      <div class="card">
        ${isForm ? `<div class="word-head"><div class="from grow">${esc(res.text)} → base word</div></div>` : ''}
        <div class="word-head"><div class="w grow">${art ? `<span class="art">${esc(art)}</span>` : ''}${esc(r.lemma.word)}</div>
          <button class="iconbtn accent" data-act="say" data-text="${esc(isForm ? `${res.text}. ${r.lemma.word}` : r.lemma.word)}" aria-label="Listen">${icon('speaker')}</button></div>
        <div class="meta"><span class="pill">${esc(L.POS_LABEL[r.lemma.pos] || r.lemma.pos)}</span>${L.genderLabel(r.lemma.g) ? `<span class="pill">${esc(L.genderLabel(r.lemma.g))}</span>` : ''}${bandPill(r.lemma.band)}${timesPill}</div>
        ${note}
        <h3>Meaning</h3>${senseList(e.senses || r.lemma.senses)}
        ${examples ? `<h3>Examples</h3>${examples}` : ''}
        ${res.phrase && res.words?.length > 1 ? `<h3>Each word</h3>${this.wordChips(res.words)}` : ''}
        ${ety}
      </div>${res.phrase && res.words?.length > 1 ? '<div class="card" id="lit"><h3>Word by word</h3><div class="muted small">Reading it word for word…</div></div>' : ''}${conj}${fam}`;
    if (kept.length) {
      const lists = [...new Set(kept.flatMap((w) => w.lists))].map((id) => app.lib.list(id)?.name).filter(Boolean);
      this.actions(`<div class="in-lib">${icon('check')}<span class="ellipsis">In your words${lists.length ? ` · ${esc(lists.join(', '))}` : ''}</span></div>
        <div class="btns"><button class="btn" data-act="done">Done</button><button class="btn primary" data-act="practice" data-id="${esc(kept[0].id)}">Practice it</button></div>`);
    } else {
      this.actions(`<div class="btns"><button class="btn" data-act="skip">Skip</button><button class="btn outline" data-act="addTo" aria-label="Add to a list">${icon('layers')}</button><button class="btn primary" data-act="add" style="flex:2">${icon('plus')} Add</button></div>`);
    }
    this.wire();
    if (res.phrase && res.words?.length > 1) this.fillLiteral();
  }

  wordChips(words) {
    return `<div class="chips">${words.map((w) => `<button class="chip" data-act="word" data-word="${esc(w)}">${esc(w)}</button>`).join('')}</div>`;
  }

  /** The buttons at the bottom (popup: its footer; page: a bar over the page). */
  actions(html) {
    if (this.opts.actionsEl) {
      this.opts.actionsEl.innerHTML = html;
      return;
    }
    let bar = this.host.parentElement.querySelector(':scope > .actions');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'actions';
      this.host.parentElement.appendChild(bar);
    }
    bar.innerHTML = html;
  }

  wire() {
    if (this.unwire) this.unwire.forEach((f) => f());
    const handlers = {
      say: (el) => this.app.speak(el.dataset.text),
      pick: async (el) => {
        this.sel = Number(el.dataset.i);
        await this.loadEntry();
        this.render();
      },
      tense: (el) => {
        this.tense = el.dataset.tense;
        this.render();
      },
      family: (el) => this.load(el.dataset.word, { push: true }),
      word: (el) => this.load(el.dataset.word, { push: true }),
      hist: () => {
        const h = this.history.pop();
        if (!h) return;
        this.res = h.res;
        this.sel = h.sel;
        this.render();
      },
      add: () => this.add([FOUND]),
      addTo: () => this.chooseLists(),
      keep: () => this.keepOwn(),
      skip: () => this.skip(),
      done: () => this.finish(),
      practice: (el) => this.practice(el.dataset.id),
    };
    const roots = [this.host, this.opts.actionsEl || this.host.parentElement.querySelector(':scope > .actions')].filter(Boolean);
    this.unwire = roots.map((r) => onAct(r, handlers));
  }

  /** Adds the shown word to lists. */
  add(lists, { meaning, notes } = {}) {
    const app = this.app;
    const r = this.current;
    let e = this.entries.get(r.lemma.id);
    if (e && r.reflexive) e = app.dict.reflexiveView(e);
    const fields = wordFields(app.lang, r, e, { context: this.opts.context, source: this.opts.source, meaning });
    if (notes) fields.notes = notes;
    // a form looked up (dijeron) is kept as its base word (decir), with the form noted
    const w = app.lib.addWord(fields, lists);
    app.lib.noteLookup({ folded: this.res.folded, text: this.res.text, lemma: r.lemma.word, lemmaId: r.lemma.id, meaning: r.lemma.meaning }, 'added');
    const names = lists.map((id) => app.lib.list(id)?.name).filter(Boolean);
    app.toast(`Added to ${names.join(', ') || 'your words'}`);
    app.events?.wordsChanged?.();
    this.after('added', w);
  }

  chooseLists() {
    const app = this.app;
    const r = this.current;
    app.sheet('Add to…', (el, close) => {
      const lists = app.lib.lists();
      const picked = new Set([FOUND]);
      el.innerHTML = `<label class="field"><span>Meaning (change it if you like)</span><input class="input" id="m" value="${esc(r.lemma.meaning)}"></label>
        <label class="field"><span>Notes</span><input class="input" id="n" placeholder="Where you saw it, a reminder…" value="${esc(this.opts.context || '')}"></label>
        <div class="small muted" style="margin-bottom:6px">Lists</div>
        <div class="chips" id="ls">${lists.map((l) => `<button class="chip${picked.has(l.id) ? ' on' : ''}" data-act="t" data-id="${esc(l.id)}">${esc(l.name)}</button>`).join('')}<button class="chip" data-act="newList">${icon('plus', 'sm')} New list</button></div>
        <div class="btns" style="margin-top:16px"><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="ok">Add</button></div>`;
      onAct(el, {
        t: (b) => {
          b.classList.toggle('on');
          if (b.classList.contains('on')) picked.add(b.dataset.id);
          else picked.delete(b.dataset.id);
        },
        newList: async () => {
          const name = await app.ask('New list', { placeholder: 'Name, such as “News words”' });
          if (!name) return;
          const l = app.lib.createList(name);
          picked.add(l.id);
          el.querySelector('#ls').insertAdjacentHTML('afterbegin', `<button class="chip on" data-act="t" data-id="${esc(l.id)}">${esc(l.name)}</button>`);
        },
        cancel: () => close(),
        ok: () => {
          close();
          this.add([...picked], { meaning: el.querySelector('#m').value.trim() || r.lemma.meaning, notes: el.querySelector('#n').value.trim() });
        },
      });
    });
  }

  /** Keeps text the dictionary doesn't have (a phrase, slang) with a typed meaning. */
  keepOwn() {
    const app = this.app;
    // an English phrase with its translation: the Spanish one is what's kept
    const turned = this.fromEnglish && this.natural;
    const text = turned ? this.natural : this.res.text;
    const meaning = turned ? this.res.text : this.natural || '';
    const literal = turned ? '' : this.literal || '';
    app.sheet('Keep it', (el, close) => {
      el.innerHTML = `<label class="field"><span>Spanish</span><input class="input" id="t" value="${esc(text)}"></label>
        <label class="field"><span>Meaning</span><input class="input" id="m" value="${esc(meaning)}" placeholder="What it means"></label>
        ${/\s/.test(text) ? `<label class="field"><span>Literally</span><input class="input" id="l" value="${esc(literal)}" placeholder="Word for word"></label>` : ''}
        <label class="field"><span>Notes</span><input class="input" id="n" value="${esc(this.opts.context || '')}"></label>
        <div class="btns"><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="ok">Add to Found words</button></div>`;
      setTimeout(() => el.querySelector('#m').focus(), 60);
      onAct(el, {
        cancel: () => close(),
        ok: () => {
          const t = el.querySelector('#t').value.trim();
          if (!t) return;
          close();
          const f = phraseFields(t, el.querySelector('#m').value, { source: this.opts.source, context: this.opts.context, literal: el.querySelector('#l')?.value || '' });
          f.notes = el.querySelector('#n').value.trim();
          if (!/\s/.test(t)) f.pos = '';
          const w = app.lib.addWord(f, [FOUND]);
          app.lib.noteLookup({ folded: this.res.folded, text: this.res.text }, 'added');
          app.toast('Added to Found words');
          this.after('added', w);
        },
      });
    });
  }

  skip() {
    const r = this.current;
    this.app.lib.noteLookup({ folded: this.res.folded, text: this.res.text, lemma: r?.lemma.word, lemmaId: r?.lemma.id }, 'skipped');
    this.after('skipped');
  }

  finish() {
    this.after('done');
  }

  practice(wordId) {
    const ids = this.app.lib.cards(wordId).filter((c) => this.app.lib.enabledModes().includes(c.mode)).map((c) => c.id);
    if (this.opts.mode === 'popup') {
      this.app.platform.openApp(`practice:${wordId}`);
      this.after('done');
      return;
    }
    this.app.screens.practice(this.app, { cardIds: ids, title: 'Practice' });
  }

  after(what, word) {
    if (this.opts.onDone) {
      this.opts.onDone(what, word);
      return;
    }
    if (what === 'added') this.render();
    else this.app.back();
  }
}

/** Opens a mixed practice session for one list (used by the card's Practice button). */
export function practiceList(app, listId) {
  const ids = buildSession(app.lib, { listId, kind: 'mixed' });
  app.screens.practice(app, { cardIds: ids, title: 'Practice' });
}

/** Each word over its reading: the Spanish on top, the English under it. */
export function interlinear(g) {
  return `<div class="interlinear">${g.tokens
    .filter((t) => t.kind !== 'punct')
    .map((t) => `<span class="il${t.joined ? ' joined' : ''}"><span class="es">${esc(t.text)}</span><span class="en">${esc(t.joined ? '·' : t.gloss || '·')}</span></span>`)
    .join('')}</div>`;
}
