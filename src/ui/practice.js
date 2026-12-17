// SPDX-License-Identifier: GPL-3.0-only
//
// A practice session: one card at a time, Show, then Missed or Got it. Missed cards come back a
// few cards later. At the end: how it went, practice the missed ones again, or export them as a
// CSV (like the flashcard page's "export missed").

import { esc, icon, onAct } from './dom.js';
import { highlight } from './parts.js';
import { cardView } from '../core/practice.js';
import { MODE_LABEL } from '../core/srs.js';
import { exportCsv } from './words.js';
import { FOUND } from '../core/library.js';

export function runPractice(app, { cardIds, title = 'Practice' }) {
  const lib = app.lib;
  const queue = cardIds.slice();
  const requeued = new Set();
  const results = [];
  let i = 0;
  let shown = false;
  const page = app.page(title, (view, pg) => {
    pg.refresh = () => draw();
  }, { closeIcon: true });
  const view = page.view;
  view.style.padding = '0';
  const keys = (e) => {
    if (e.key === ' ') {
      e.preventDefault();
      if (!shown) show();
    } else if (e.key === '1' && shown) answer(false);
    else if (e.key === '2' && shown) answer(true);
  };
  document.addEventListener('keydown', keys);
  page.onClose = () => {
    document.removeEventListener('keydown', keys);
    app.platform.stopSpeaking();
  };

  function current() {
    const c = lib.store.get('cards', queue[i]);
    const w = c && lib.word(c.wordId);
    return c && w ? { c, w } : null;
  }

  function draw() {
    while (i < queue.length && !current()) i++; // a word deleted meanwhile
    if (i >= queue.length) return summary();
    const { c, w } = current();
    const v = cardView(app.lang, w, c.mode);
    const total = queue.length;
    view.innerHTML = `<div class="practice">
      <div class="row" style="padding:0 16px"><div class="progress"><i style="width:${(i / total) * 100}%"></i></div><span class="small muted">${i + 1}/${total}</span></div>
      <div class="flash">
        <div class="pill">${esc(MODE_LABEL[c.mode])}${c.state === 'new' ? ' · new' : ''}</div>
        ${v.prompt.ear ? `<button class="ear" data-act="sayPrompt" aria-label="Listen again">${icon('speaker')}</button>` : `<div class="main">${esc(v.prompt.main)}</div>`}
        <div class="sub">${esc(v.prompt.sub)}</div>
        ${v.prompt.speak && !v.prompt.ear ? `<button class="iconbtn accent" data-act="sayPrompt" aria-label="Listen">${icon('speaker')}</button>` : ''}
        ${shown ? answerHtml(v) : ''}
      </div>
      <div class="answer-bar">${shown ? `<div class="btns"><button class="btn bad" data-act="no">${icon('x')} Missed</button><button class="btn good" data-act="yes">${icon('check')} Got it</button></div>` : `<button class="btn primary block" data-act="show">Show</button>`}</div></div>`;
    if (!shown && (v.prompt.ear || (lib.settings().voice.autoPlay && v.prompt.speak))) app.speak(v.prompt.speak);
  }

  function answerHtml(v) {
    const lines = v.answer.lines
      .map((l) =>
        l.kind === 'example'
          ? `<div class="example"><div class="grow"><div class="es">${highlight(app.lang, l.es, l.form)}</div>${l.en ? `<div class="en">${esc(l.en)}</div>` : ''}${l.note ? `<div class="note">${esc(l.note)}</div>` : ''}</div><button class="iconbtn" data-act="say" data-text="${esc(l.es)}">${icon('speaker', 'sm')}</button></div>`
          : `<div style="margin:6px 0"><div class="lab">${esc(l.label)}</div><div>${esc(l.text)}</div></div>`,
      )
      .join('');
    return `<div class="ans"><div class="main">${esc(v.answer.main)}</div><div class="sub">${esc(v.answer.sub || '')}</div>
      <button class="iconbtn accent" data-act="sayAnswer" data-text="${esc(v.answer.speak)}" aria-label="Listen">${icon('speaker')}</button>
      <div class="lines">${lines}</div></div>`;
  }

  function show() {
    shown = true;
    draw();
    const cur = current();
    if (cur && cur.c.mode === 'say') app.speak(cur.w.text);
  }

  function answer(ok) {
    const cur = current();
    if (!cur) return;
    lib.answer(cur.c.id, ok, 'app');
    results.push({ id: cur.c.id, wordId: cur.w.id, ok });
    if (!ok && !requeued.has(cur.c.id)) {
      requeued.add(cur.c.id);
      queue.splice(Math.min(queue.length, i + 4), 0, cur.c.id);
    }
    i++;
    shown = false;
    app.platform.stopSpeaking();
    draw();
  }

  function summary() {
    const right = results.filter((r) => r.ok).length;
    const missedIds = [...new Set(results.filter((r) => !r.ok).map((r) => r.wordId))];
    const missed = missedIds.map((id) => lib.word(id)).filter(Boolean);
    view.innerHTML = `<div class="view" style="padding:16px">
      <div class="card" style="text-align:center"><div class="result-big">${right}/${results.length}</div><div class="muted">${results.length ? `${Math.round((right / results.length) * 100)}% right` : 'Nothing practiced'}</div></div>
      ${missed.length ? `<div class="section-title">Missed</div><div class="list">${missed.map((w) => `<div class="item"><div class="grow"><div class="t">${esc(w.text)}</div><div class="s">${esc(w.meaning)}</div></div></div>`).join('')}</div>
        <div class="btns" style="margin-bottom:10px"><button class="btn" data-act="again">Practice missed</button><button class="btn" data-act="export">${icon('download', 'sm')} Export missed</button></div>
        <button class="btn block" data-act="toList" style="margin-bottom:10px">${icon('layers', 'sm')} Put missed in a list</button>` : ''}
      <button class="btn primary block" data-act="done">Done</button></div>`;
    onAct(view, {
      again: () => {
        const ids = missedIds.flatMap((id) => lib.cards(id).filter((c) => lib.enabledModes().includes(c.mode)).map((c) => c.id));
        app.popPage(true);
        runPractice(app, { cardIds: ids, title: 'Missed' });
      },
      export: () => exportCsv(app, missed, `${title} missed`),
      toList: async () => {
        const name = await app.ask('Put the missed words in a list', { value: 'Struggling words' });
        if (!name) return;
        const l = lib.listByName(name) || lib.createList(name);
        for (const w of missed) lib.addToList(w.id, l.id);
        app.toast(`Added to ${l.name}`);
      },
      done: () => app.back(),
    });
    void FOUND;
  }

  onAct(view, {
    show,
    yes: () => answer(true),
    no: () => answer(false),
    sayPrompt: () => {
      const cur = current();
      if (cur) app.speak(cur.w.text);
    },
    sayAnswer: (el) => app.speak(el.dataset.text),
    say: (el) => app.speak(el.dataset.text),
  });
  view.addEventListener('click', (e) => {
    // tapping the card shows the answer
    if (!shown && e.target.closest('.flash') && !e.target.closest('button')) show();
  });
  draw();
}
