// SPDX-License-Identifier: GPL-3.0-only
//
// Your words: lists ("playlists") and every word. A list opens with its words and ways to
// practice it; a word opens to edit what it says (and your reminder for it), which lists it's in,
// what it's been mixed up with, and how well it's known, to rest it or remove it (rest.js). All
// your words, a list or one word can be shared as a QR code, and one from another phone scanned
// (share.js).

import { esc, icon, onAct, debounce } from './dom.js';
import { wordRow, emptyState, exampleBlock } from './parts.js';
import { FOUND, SMART, isResting } from '../core/library.js';
import { buildSession } from '../core/practice.js';
import { writeVocab } from '../core/csv.js';
import { expandFiles, importVocab, linkWords } from '../core/importer.js';
import { isBackup, restoreBackup } from '../core/backup.js';
import { MODE_LABEL, strength, recall } from '../core/srs.js';
import { isPack } from '../core/messages.js';
import { shareWords, scanSheet } from './share.js';
import { restSheet, removeWord, removedPage, restNotice, restText } from './rest.js';
import { fileStamp, relTime, plural } from '../core/util.js';
import { log, errorText } from '../core/log.js';

export function renderWordsTab(app, view, params = {}) {
  const mode = params.mode || app.wordsMode || 'lists';
  app.wordsMode = mode;
  view.innerHTML = `<header class="big"><h1>Words</h1><button class="iconbtn accent" data-act="add" aria-label="Add a word">${icon('plus')}</button></header>
    <div class="chips" style="margin-bottom:12px"><button class="chip${mode === 'lists' ? ' on' : ''}" data-act="mode" data-m="lists">Lists</button><button class="chip${mode === 'all' ? ' on' : ''}" data-act="mode" data-m="all">All words</button></div>
    <div id="body"></div>`;
  const body = view.querySelector('#body');
  onAct(view, {
    mode: (el) => app.tab('words', { mode: el.dataset.m }),
    add: () => addWordSheet(app),
  });
  if (mode === 'lists') renderLists(app, body);
  else renderAll(app, body);
}

function renderLists(app, el) {
  const lib = app.lib;
  const now = Date.now();
  const count = (id) => lib.listWords(id, now).length;
  // the mix-ups, looked-up and resting lists show once they have words
  const smart = ['due', 'struggling', 'mixups', 'lookedup', 'new', 'resting', 'all'].filter((id) => !['mixups', 'lookedup', 'resting'].includes(id) || count(id));
  const removed = lib.trash().length;
  const lists = lib.lists();
  el.innerHTML = `<div class="list">${smart
    .map((id) => `<button class="item" data-act="list" data-id="${id}"><span class="ic">${icon({ due: 'bell', struggling: 'warn', new: 'sparkle', all: 'book', mixups: 'swap', lookedup: 'search', resting: 'moon' }[id], 'sm')}</span><div class="grow"><div class="t">${esc(SMART[id])}</div></div><span class="count">${count(id)}</span><span class="chev">${icon('chev', 'sm')}</span></button>`)
    .join('')}</div>
    <div class="section-title">Your lists</div>
    <div class="list">${lists
      .map((l) => `<button class="item" data-act="list" data-id="${esc(l.id)}"><span class="ic">${icon(l.id === FOUND ? 'search' : 'layers', 'sm')}</span><div class="grow"><div class="t ellipsis">${esc(l.name)}</div>${l.id === FOUND ? '<div class="s">Words you looked up and kept</div>' : ''}</div><span class="count">${count(l.id)}</span><span class="chev">${icon('chev', 'sm')}</span></button>`)
      .join('')}</div>
    <div class="btns"><button class="btn" data-act="newList">${icon('plus', 'sm')} New list</button><button class="btn" data-act="import">${icon('upload', 'sm')} Import</button></div>
    ${count('all') ? `<button class="btn block" data-act="shareAll" style="margin-top:10px">${icon('qr', 'sm')} Share all my words</button>` : ''}
    <button class="btn block" data-act="scan" style="margin-top:10px">${icon('camera', 'sm')} Scan someone’s words</button>
    ${removed ? `<div class="list" style="margin-top:14px"><button class="item" data-act="removed"><span class="ic">${icon('trash', 'sm')}</span><div class="grow"><div class="t">Removed</div><div class="s">Kept for 30 days</div></div><span class="count">${removed}</span><span class="chev">${icon('chev', 'sm')}</span></button></div>` : ''}`;
  onAct(el, {
    list: (b) => openList(app, b.dataset.id),
    newList: async () => {
      const name = await app.ask('New list', { placeholder: 'Name, such as “Work words”' });
      if (name) {
        const l = lib.createList(name);
        openList(app, l.id);
      }
    },
    import: () => importFiles(app),
    shareAll: () => shareWords(app, lib.words(), SMART.all),
    scan: () => scanSheet(app),
    removed: () => removedPage(app),
  });
}

function renderAll(app, el) {
  const lib = app.lib;
  el.innerHTML = `<div class="search"><input id="f" type="search" placeholder="Filter your words" autocomplete="off"><select id="sort" class="inline"><option value="recent">Newest</option><option value="az">A–Z</option><option value="weak">Weakest</option></select></div>
    ${lib.words().length ? `<button class="btn block" data-act="shareAll" style="margin-bottom:12px">${icon('qr', 'sm')} Share all my words</button>` : ''}<div id="rows"></div>`;
  const rows = el.querySelector('#rows');
  const draw = () => {
    const f = app.lang.fold(el.querySelector('#f').value.trim());
    const sort = el.querySelector('#sort').value;
    let words = lib.words();
    if (f) words = words.filter((w) => app.lang.fold(w.text).includes(f) || app.lang.fold(w.meaning).includes(f));
    if (sort === 'az') words.sort((a, b) => a.text.localeCompare(b.text, 'es'));
    if (sort === 'weak') words.sort((a, b) => strength(lib.card(a.id, 'meaning')) - strength(lib.card(b.id, 'meaning')));
    rows.innerHTML = words.length ? `<div class="list">${words.slice(0, 400).map((w) => wordRow(lib, w)).join('')}</div>${words.length > 400 ? `<p class="muted small">Showing 400 of ${words.length}. Filter to find more.</p>` : ''}` : emptyState('book', lib.words().length ? 'No words match.' : 'No words yet. Look some up, or import your lists.');
  };
  el.querySelector('#f').addEventListener('input', debounce(draw, 120));
  el.querySelector('#sort').addEventListener('change', draw);
  onAct(el, { word: (b) => openWord(app, b.dataset.id), shareAll: () => shareWords(app, lib.words(), SMART.all) });
  draw();
}

// ---- one list -----------------------------------------------------------------------------------

export function openList(app, listId) {
  const lib = app.lib;
  app.page(lib.list(listId)?.name || 'List', (view, page) => {
    const draw = () => {
      const l = lib.list(listId);
      if (!l) return app.back();
      page.setTitle(l.name);
      const words = lib.listWords(listId);
      const verbs = words.filter((w) => w.pos === 'verb').length;
      const due = lib.dueCards({ listId }).length;
      page.extra.innerHTML = words.length || l.kind !== 'smart' ? `<button class="iconbtn" data-act="menu" aria-label="More">${icon('dots')}</button>` : '';
      if (listId === 'resting') {
        view.innerHTML = `<p class="small muted" style="margin-top:0">These don’t come up in practice or notifications.</p>${words.length ? `<div class="list">${words.map((w) => `<div class="item"><button class="grow plain" data-act="word" data-id="${esc(w.id)}"><div class="t">${esc(w.text)}</div><div class="s">${esc(restText(w))}</div></button><button class="btn sm" data-act="wake" data-id="${esc(w.id)}">Bring back</button></div>`).join('')}</div>` : emptyState('moon', 'No words are resting.')}`;
        return;
      }
      view.innerHTML = `<div class="card"><div class="row"><div class="grow"><div class="muted small">${plural(words.length, 'word')} · ${due} due</div></div></div>
        <div class="btns" style="margin-top:12px"><button class="btn primary" data-act="mixed">${icon('play', 'sm')} Practice</button><button class="btn" data-act="learn">Learn new</button></div>
        <div class="btns" style="margin-top:10px"><button class="btn" data-act="listen">${icon('headphones', 'sm')} Listen</button><button class="btn" data-act="ear">${icon('ear', 'sm')} By ear</button><button class="btn" data-act="write">${icon('keyboard', 'sm')} Dictation</button></div>
        <div class="btns" style="margin-top:10px"><button class="btn" data-act="all">Review all</button>${verbs ? `<button class="btn" data-act="drill">${icon('pen', 'sm')} Conjugate (${verbs})</button>` : ''}</div></div>
        ${words.length ? `<div class="list">${words.map((w) => wordRow(lib, w)).join('')}</div>` : emptyState('layers', listId === FOUND ? 'Words you keep from look-ups land here.' : 'No words in this list yet.')}`;
    };
    page.refresh = draw;
    draw();
    const run = (kind, title) => {
      const ids = buildSession(lib, { kind, listId });
      if (!ids.length) return app.toast(kind === 'learn' ? 'No new words here' : 'Nothing to practice here right now');
      app.screens.practice(app, { cardIds: ids, title });
    };
    onAct(page.el, {
      mixed: () => run('mixed', 'Practice'),
      learn: () => run('learn', 'Learn new'),
      all: () => run('all', 'Review all'),
      ear: () => run('ear', 'By ear'),
      write: () => run('write', 'Dictation'),
      listen: () => app.screens.listen(app, { listId }),
      drill: () => app.screens.drill(app, { listId }),
      word: (b) => openWord(app, b.dataset.id),
      wake: (b) => {
        lib.wakeWord(b.dataset.id);
        draw();
      },
      menu: () => listMenu(app, listId),
    });
  });
}

function listMenu(app, listId) {
  const lib = app.lib;
  const l = lib.list(listId);
  app.sheet(l.name, (el, close) => {
    el.innerHTML = `<div class="list">
      ${l.kind === 'user' ? `<button class="item" data-act="rename"><span class="ic">${icon('edit', 'sm')}</span><div class="grow t">Rename</div></button>` : ''}
      <button class="item" data-act="share"><span class="ic">${icon('qr', 'sm')}</span><div class="grow"><div class="t">Share as a QR code</div><div class="s">For someone else’s La Langua</div></div></button>
      <button class="item" data-act="export"><span class="ic">${icon('download', 'sm')}</span><div class="grow"><div class="t">Export as CSV</div><div class="s">Same columns as your vocabulary files</div></div></button>
      ${l.kind === 'user' ? `<button class="item" data-act="del"><span class="ic" style="color:var(--bad)">${icon('trash', 'sm')}</span><div class="grow"><div class="t">Delete list</div><div class="s">Its words stay in your library</div></div></button>` : ''}</div>`;
    onAct(el, {
      rename: async () => {
        close();
        const name = await app.ask('Rename list', { value: l.name });
        if (name) lib.renameList(listId, name);
        app.refresh();
      },
      share: () => {
        close();
        shareWords(app, lib.listWords(listId), l.name);
      },
      export: () => {
        close();
        exportCsv(app, lib.listWords(listId), l.name);
      },
      del: async () => {
        close();
        if (await app.confirm(`Delete the list “${l.name}”? Its words stay in your library.`, { yes: 'Delete', danger: true })) {
          lib.deleteList(listId);
          app.back();
        }
      },
    });
  });
}

export async function exportCsv(app, words, name) {
  const file = `${name.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/gi, '_').replace(/^_|_$/g, '') || 'words'}_${fileStamp()}.csv`;
  try {
    await app.platform.saveFile({ name: file, mime: 'text/csv', text: writeVocab(words) });
  } catch (e) {
    log.warn('export', errorText(e));
    app.toast('Couldn’t save the file');
  }
}

// ---- one word ------------------------------------------------------------------------------------

export function openWord(app, wordId) {
  const lib = app.lib;
  app.page('Word', (view, page) => {
    const draw = () => {
      const w = lib.word(wordId);
      if (!w) return app.back();
      page.setTitle(w.text);
      const modes = lib.enabledModes();
      const cards = lib.cards(w.id).filter((c) => modes.includes(c.mode));
      const mix = lib.mixupsOf(w.id);
      const held = lib.heldBy(w.id);
      view.innerHTML = `<div class="card">
          <div class="word-head"><div class="w grow">${esc(w.text)}</div><button class="iconbtn accent" data-act="say" data-text="${esc(w.text)}">${icon('speaker')}</button></div>
          <div style="font-size:19px;margin:6px 0">${esc(w.meaning || '—')}</div>
          ${w.literal ? `<div class="small"><span class="muted">literally</span> ${esc(w.literal)}</div>` : ''}
          ${w.alsoUsedAs ? `<div class="small"><span class="muted">also</span> ${esc(w.alsoUsedAs)}</div>` : ''}
          ${w.keyForms ? `<div class="small"><span class="muted">forms</span> ${esc(w.keyForms)}</div>` : ''}
          ${w.formNote ? `<div class="formnote">${esc(w.formNote)}</div>` : ''}
          ${w.example ? exampleBlock(app.lang, w.example, { note: w.example.note }) : ''}
          ${w.notes ? `<p class="small" style="white-space:pre-wrap">${esc(w.notes)}</p>` : ''}
          ${w.context ? `<p class="small muted">Found in: “${esc(w.context)}”</p>` : ''}
          ${w.hook ? `<div class="hookline">${icon('bulb', 'sm')} ${esc(w.hook)}</div>` : ''}
          <div class="btns four" style="margin-top:10px"><button class="btn sm" data-act="edit">${icon('edit', 'sm')} Edit</button>${w.lemmaId != null || app.lang.isWord(w.text) ? `<button class="btn sm" data-act="dict">${icon('search', 'sm')} Dictionary</button>` : ''}${w.hook ? '' : `<button class="btn sm" data-act="hook">${icon('bulb', 'sm')} Reminder</button>`}<button class="btn sm" data-act="share">${icon('qr', 'sm')} Share</button></div>
        </div>
        ${mix.length ? `<div class="card"><h3>Mixed up with</h3><div class="chips">${mix.map((m) => `<button class="chip" data-act="open" data-id="${esc(m.id)}">${esc(m.text)} <small>${esc((m.meaning || '').split(';')[0].slice(0, 30))}</small></button>`).join('')}</div><div class="small muted" style="margin-top:6px">They come up one after the other, to tell them apart.</div></div>` : ''}
        ${restNotice(w)}
        ${held ? `<div class="notice info">${icon('swap')}<div class="grow small">Waiting until <b>${esc(held.text)}</b> is learned: they’re easy to mix up, so this one starts once that one has settled.</div></div>` : ''}
        <div class="card"><h3>Lists</h3><div class="chips">${lib
          .lists()
          .map((l) => `<button class="chip${w.lists.includes(l.id) ? ' on' : ''}" data-act="toggle" data-id="${esc(l.id)}">${esc(l.name)}</button>`)
          .join('')}</div></div>
        <div class="card"><h3>Practice</h3>${cards
          .map((c) => {
            const r = recall(c);
            return `<div class="row" style="margin:6px 0"><div style="flex:1 0 auto">${esc(MODE_LABEL[c.mode])}</div><span class="small muted" style="text-align:right">${c.state === 'new' ? 'not yet' : `${c.right}✓ ${c.wrong}✗${r != null ? ` · ${Math.round(r * 100)}% now` : ''} · ${c.due <= Date.now() ? 'due now' : `next ${relTime(c.due)}`}`}</span><span class="strength"><i style="width:${strength(c)}%"></i></span></div>`;
          })
          .join('')}
          <div class="btns" style="margin-top:10px"><button class="btn primary" data-act="practice">${icon('play', 'sm')} Practice now</button></div></div>
        <div class="btns">${isResting(w) ? '' : `<button class="btn" data-act="rest">${icon('moon', 'sm')} Rest it</button>`}<button class="btn" data-act="remove" style="color:var(--bad)">${icon('trash', 'sm')} Remove it</button></div>`;
    };
    page.refresh = draw;
    draw();
    onAct(page.el, {
      say: (el) => app.speak(el.dataset.text),
      edit: () => editWord(app, wordId, draw),
      hook: async () => (await import('./practice.js')).hookSheet(app, wordId, draw),
      open: (el) => openWord(app, el.dataset.id),
      share: () => shareWords(app, [lib.word(wordId)], lib.word(wordId).text),
      dict: async () => (await import('./lookup.js')).openLookup(app, lib.word(wordId).lemma || lib.word(wordId).text, { source: 'library' }),
      toggle: (el) => {
        const w = lib.word(wordId);
        if (w.lists.includes(el.dataset.id)) lib.removeFromList(wordId, el.dataset.id);
        else lib.addToList(wordId, el.dataset.id);
        draw();
      },
      practice: () => {
        const ids = lib.cards(wordId).filter((c) => lib.enabledModes().includes(c.mode)).map((c) => c.id);
        app.screens.practice(app, { cardIds: ids, title: 'Practice' });
      },
      wake: () => {
        lib.wakeWord(wordId);
        draw();
      },
      rest: () => restSheet(app, wordId, { done: draw }),
      remove: () => removeWord(app, wordId, { done: () => app.back() }),
    });
  });
}

function editWord(app, wordId, done) {
  const w = app.lib.word(wordId);
  app.sheet('Edit', (el, close) => {
    const f = (id, label, value, ph = '') => `<label class="field"><span>${label}</span><input class="input" id="${id}" value="${esc(value || '')}" placeholder="${esc(ph)}"></label>`;
    el.innerHTML = `${f('text', 'Spanish', w.text)}${f('meaning', 'Meaning', w.meaning)}${f('literal', 'Literally', w.literal, 'Word for word, if it helps')}${f('also', 'Also used as', w.alsoUsedAs)}${f('hook', 'Your reminder', w.hook, 'Shown after Reveal, for a word that slips')}
      <label class="field"><span>Notes</span><textarea class="input" id="notes">${esc(w.notes || '')}</textarea></label>
      <div class="btns"><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="save">Save</button></div>`;
    onAct(el, {
      cancel: () => close(),
      save: () => {
        const v = (id) => el.querySelector(`#${id}`).value.trim();
        if (!v('text')) return;
        app.lib.updateWord(wordId, { text: v('text'), meaning: v('meaning'), literal: v('literal'), alsoUsedAs: v('also'), hook: v('hook'), notes: v('notes') });
        close();
        done();
      },
    });
  });
}

/** Adds a word by typing (for words heard, not read). Looks it up first. */
function addWordSheet(app) {
  app.tab('lookup');
  setTimeout(() => document.querySelector('#q')?.focus(), 80);
}

// ---- importing --------------------------------------------------------------------------------

export async function importFiles(app) {
  let files;
  try {
    files = await app.platform.pickFiles({ mimes: ['text/*', 'application/zip', 'application/json', 'application/octet-stream', 'text/csv', 'text/comma-separated-values'], multiple: true });
  } catch (e) {
    log.warn('import', errorText(e));
    return app.toast('Couldn’t open the files');
  }
  if (!files?.length) return;
  // a La Langua backup
  if (files.length === 1 && /\.json$/i.test(files[0].name)) {
    const text = new TextDecoder().decode(files[0].bytes);
    if (isBackup(text)) return restoreSheet(app, text);
  }
  let expanded;
  try {
    expanded = await expandFiles(files);
  } catch (e) {
    log.warn('import', errorText(e));
    return app.toast('Couldn’t read that file');
  }
  // prompt packs (word, style, message) go to the packs, the rest are word lists
  const packs = expanded.filter((f) => isPack(f.text));
  if (packs.length) {
    const { importPack } = await import('./messages.js');
    for (const f of packs) importPack(app, f.name, f.text);
    expanded = expanded.filter((f) => !packs.includes(f));
    if (!expanded.length) return;
  }
  const hasCategories = expanded.some((f) => /^category,/i.test(f.text.trim()));
  app.sheet('Import words', (el, close) => {
    el.innerHTML = `<p class="muted" style="margin-top:0">${plural(expanded.length, 'file')}: ${esc(expanded.map((f) => f.name).slice(0, 6).join(', '))}${expanded.length > 6 ? '…' : ''}</p>
      ${hasCategories ? `<div class="small muted" style="margin-bottom:6px">Make lists from</div><div class="chips" style="margin-bottom:14px"><button class="chip on" data-act="by" data-v="file">Each file</button><button class="chip" data-act="by" data-v="category">The category column</button></div>` : ''}
      <p class="small muted">Your meanings, literal translations and notes are kept as they are. Single words also get examples and forms from the dictionary.</p>
      <div class="btns"><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="go">Import</button></div>`;
    let by = 'file';
    onAct(el, {
      by: (b) => {
        by = b.dataset.v;
        el.querySelectorAll('[data-act="by"]').forEach((x) => x.classList.toggle('on', x === b));
      },
      cancel: () => close(),
      go: async () => {
        close();
        const r = importVocab(app.lib, app.lang, expanded, { listBy: by });
        log.info('import', `${r.files} files: ${r.added} words added, ${r.existing} already there, lists: ${r.lists.join(', ')}`);
        app.toast(`${plural(r.added, 'word')} added${r.existing ? `, ${r.existing} already there` : ''}`, 3500);
        app.refresh();
        // examples and forms from the dictionary, in the background
        await app.dictReady;
        const res = await linkWords(app.lib, app.dict, app.lang);
        log.info('import', `linked ${res.linked} of ${res.tried} words to the dictionary`);
      },
    });
  });
}

function restoreSheet(app, text) {
  app.sheet('Restore a backup', (el, close) => {
    el.innerHTML = `<p class="muted" style="margin-top:0">Add what's in the backup to this phone, or replace everything here with it?</p>
      <div class="list"><button class="item" data-act="merge"><div class="grow"><div class="t">Add to what's here</div><div class="s">Newer copies win</div></div></button>
      <button class="item" data-act="replace"><div class="grow"><div class="t" style="color:var(--bad)">Replace everything</div><div class="s">This phone's words become the backup's</div></div></button></div>`;
    onAct(el, {
      merge: () => run('merge'),
      replace: () => run('replace'),
    });
    const run = (mode) => {
      close();
      try {
        const c = restoreBackup(app.lib, text, mode);
        app.toast(`Restored ${c.words || 0} words`);
        app.refresh();
      } catch (e) {
        app.toast(e.message);
      }
    };
  });
}
