// SPDX-License-Identifier: GPL-3.0-only
//
// Conjugation practice: pick the verbs (most used, yours, or a list), the tenses, and the
// persons (just yo and tú, or all of them), then type each form or flip to check it.

import { esc, icon, onAct } from './dom.js';
import { buildDrill, checkAnswer, recordDrill, drillStats, weakSpots } from '../core/drill.js';
import { personsFor } from './parts.js';
import { log, errorText } from '../core/log.js';

const GROUPS = [
  ['Indicative', ['pres', 'pret', 'impf', 'fut', 'cond']],
  ['Subjunctive', ['sp', 'si']],
  ['Commands', ['ia', 'in']],
  ['Perfect and progressive', ['perf', 'plup', 'futp', 'condp', 'spp', 'sip', 'prog']],
];

export function drillSetup(app, { listId = '' } = {}) {
  const lib = app.lib;
  const L = app.lang;
  app.page('Conjugate', (view, page) => {
    const draw = () => {
      const s = lib.settings();
      const d = s.drill;
      const src = listId ? 'list' : d.source;
      const allPersons = personsFor({ persons: { vos: true, vosotros: true } });
      const weak = weakSpots(lib);
      const myVerbs = lib.words().filter((w) => w.pos === 'verb' && !/\s/.test(w.lemma || w.text)).length;
      view.innerHTML = `
        <div class="card"><h3>Verbs</h3><div class="chips">
          ${listId ? `<button class="chip on">${esc(lib.list(listId)?.name || 'This list')}</button>` : ''}
          ${[25, 50, 100, 250].map((n) => `<button class="chip${!listId && src === 'top' && d.top === n ? ' on' : ''}" data-act="top" data-n="${n}">Top ${n}</button>`).join('')}
          <button class="chip${!listId && src === 'library' ? ' on' : ''}" data-act="src" data-v="library">My verbs <small>${myVerbs}</small></button></div></div>
        <div class="card"><h3>Tenses</h3>${GROUPS.map(([g, ts]) => `<div class="small muted" style="margin:8px 0 4px">${g}</div><div class="chips">${ts.map((t) => `<button class="chip${d.tenses.includes(t) ? ' on' : ''}" data-act="tense" data-t="${t}">${esc(L.TENSE[t].en)}</button>`).join('')}</div>`).join('')}</div>
        <div class="card"><h3>Persons</h3><div class="chips">${allPersons.map((p) => `<button class="chip${d.persons.includes(p) ? ' on' : ''}" data-act="person" data-p="${p}">${esc(L.PERSON[p].split('/')[0])}${p === '2v' || p === '2p' ? ' <small>recognize</small>' : ''}</button>`).join('')}</div>
          <div class="chips" style="margin-top:10px"><button class="chip" data-act="persons" data-v="yotu">Just yo + tú</button><button class="chip" data-act="persons" data-v="mx">All (Mexico)</button></div></div>
        <div class="card"><div class="row"><div class="grow"><div class="t">Type the answers</div><div class="small muted">Off: show the answer and say if you knew it</div></div><label class="switch"><input type="checkbox" data-act="typing" ${d.typing ? 'checked' : ''}><span></span></label></div>
          <div class="row" style="margin-top:12px"><div class="grow"><div class="t">Focus on weak spots</div><div class="small muted">What you miss comes up more</div></div><label class="switch"><input type="checkbox" data-act="weak" ${d.weak ? 'checked' : ''}><span></span></label></div>
          <div class="row" style="margin-top:12px"><div class="grow t">How many</div><select class="inline" data-act="count">${[10, 20, 30, 50].map((n) => `<option ${d.count === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
        ${weak.length ? `<div class="card"><h3>Your weak spots</h3>${weak.map((w) => `<div class="row small" style="margin:4px 0"><div class="grow">${esc(L.slotLabel(w.slot.replace(/^(\w+)\.(\w+)$/, '$1.$2')))}</div><span class="muted">${w.wrong} missed of ${w.right + w.wrong}</span></div>`).join('')}</div>` : ''}
        <button class="btn primary block" data-act="start" style="margin-top:4px">${icon('play', 'sm')} Start</button>`;
    };
    page.refresh = draw;
    draw();
    const set = (patch) => {
      lib.setSettings({ drill: patch });
      draw();
    };
    const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
    view.addEventListener('change', (e) => {
      const a = e.target.dataset.act;
      if (a === 'typing') set({ typing: e.target.checked });
      if (a === 'weak') set({ weak: e.target.checked });
      if (a === 'count') set({ count: Number(e.target.value) });
    });
    onAct(view, {
      top: (el) => {
        listId = '';
        set({ source: 'top', top: Number(el.dataset.n) });
      },
      src: (el) => {
        listId = '';
        set({ source: el.dataset.v });
      },
      tense: (el) => set({ tenses: toggle(lib.settings().drill.tenses, el.dataset.t) }),
      person: (el) => set({ persons: toggle(lib.settings().drill.persons, el.dataset.p) }),
      persons: (el) => set({ persons: el.dataset.v === 'yotu' ? ['1s', '2s'] : ['1s', '2s', '3s', '1p', '3p'] }),
      start: () => start(),
    });
    async function start() {
      const d = lib.settings().drill;
      if (!d.tenses.length || !d.persons.length) return app.toast('Pick at least one tense and one person');
      let verbs;
      try {
        verbs = await drillVerbs(app, listId ? 'list' : d.source, { top: d.top, listId });
      } catch (e) {
        log.warn('drill', errorText(e));
        return app.toast('Couldn’t load the verbs');
      }
      if (!verbs.length) return app.toast(listId ? 'No verbs in this list' : 'No verbs yet: add some, or pick Top verbs');
      const items = buildDrill(L, verbs, { tenses: d.tenses, persons: personsOrder(d.persons), count: d.count, stats: d.weak ? drillStats(lib) : null });
      if (!items.length) return app.toast('No forms for those choices');
      runDrill(app, items, d.typing);
    }
  });
}

function personsOrder(list) {
  return ['1s', '2s', '2v', '3s', '1p', '2p', '3p'].filter((p) => list.includes(p));
}

async function drillVerbs(app, source, { top = 50, listId = '' } = {}) {
  const lib = app.lib;
  if (source === 'list' || source === 'library') {
    const words = (source === 'list' ? lib.listWords(listId) : lib.words()).filter((w) => w.pos === 'verb' && !/\s/.test(w.lemma || w.text));
    return words.map((w) => ({ word: w.lemma || w.text, conj: w.conj || '', meaning: w.meaning, wordId: w.id }));
  }
  await app.dictReady;
  const list = await app.dict.topVerbs(top);
  return list.map((l) => ({ word: l.word, conj: l.conj, meaning: l.meaning }));
}

export function runDrill(app, items, typing) {
  const L = app.lang;
  let i = 0;
  let state = null; // null: asking; {ok, accent, expected}
  let right = 0;
  const missed = [];
  const page = app.page('Conjugate', () => {}, { closeIcon: true });
  const view = page.view;
  page.onClose = () => app.platform.stopSpeaking();
  const draw = () => {
    if (i >= items.length) return done();
    const it = items[i];
    const answered = !!state;
    view.innerHTML = `<div class="row"><div class="progress"><i style="width:${(i / items.length) * 100}%"></i></div><span class="small muted">${i + 1}/${items.length}</span></div>
      <div class="flash" style="min-height:220px"><div class="pill">${esc(it.label)}</div>
        <div class="main">${esc(it.verb.word)}</div><div class="sub">${esc(it.prompt.split(' · ')[1])}${it.verb.meaning ? ` · ${esc(it.verb.meaning.split(';')[0])}` : ''}</div></div>
      ${typing ? `<input class="typed${answered ? (state.ok ? ' ok' : ' no') : ''}" id="ans" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type the form" ${answered ? 'readonly' : ''} value="${answered ? esc(view.querySelector?.('#ans')?.value || '') : ''}">` : ''}
      ${answered || !typing ? '' : '<div class="small muted" style="text-align:center;margin-top:6px">Accents count, but a missing one is only noted</div>'}
      ${answered ? `<div class="card" style="margin-top:14px"><div class="row"><div class="grow" style="font-size:22px;font-weight:700;color:${state.ok ? 'var(--good)' : 'var(--bad)'}">${state.ok ? '✓' : '✗'} ${esc(it.answers[0])}</div><button class="iconbtn accent" data-act="say" data-text="${esc(it.answers[0])}">${icon('speaker')}</button></div>
        ${state.accent ? '<div class="small" style="color:var(--warn)">Right, but mind the accent.</div>' : ''}
        <table class="conj" style="margin-top:8px">${it.row.map(([p, f]) => `<tr><td>${esc(p)}</td><td>${f === it.answers[0] ? `<b>${esc(f)}</b>` : esc(f)}</td></tr>`).join('')}</table></div>` : ''}
      <div style="margin-top:16px">${
        answered
          ? `<button class="btn primary block" data-act="next">Next</button>`
          : typing
            ? `<button class="btn primary block" data-act="check">Check</button>`
            : flipped
              ? `<div class="btns"><button class="btn bad" data-act="no">${icon('x')} Missed</button><button class="btn good" data-act="yes">${icon('check')} Got it</button></div>`
              : `<button class="btn primary block" data-act="flip">Show</button>`
      }</div>
      ${!typing && flipped && !answered ? `<div class="card" style="margin-top:14px;text-align:center;font-size:24px;font-weight:700">${esc(it.answers[0])}</div>` : ''}`;
    const input = view.querySelector('#ans');
    if (input && !answered) {
      setTimeout(() => input.focus(), 60);
      input.addEventListener('keydown', (e) => e.key === 'Enter' && check());
    }
  };
  let flipped = false;
  const record = (ok) => {
    const it = items[i];
    recordDrill(app.lib, it, ok);
    if (ok) right++;
    else missed.push(it);
  };
  const check = () => {
    const it = items[i];
    const typed = view.querySelector('#ans').value;
    state = checkAnswer(L, it.answers, typed);
    record(state.ok);
    const keep = typed;
    draw();
    const inp = view.querySelector('#ans');
    if (inp) inp.value = keep;
    app.speak(it.answers[0]);
  };
  const next = () => {
    i++;
    state = null;
    flipped = false;
    draw();
  };
  const done = () => {
    view.innerHTML = `<div class="card" style="text-align:center"><div class="result-big">${right}/${items.length}</div><div class="muted">right</div></div>
      ${missed.length ? `<div class="section-title">To look at again</div><div class="list">${missed.map((m) => `<div class="item"><div class="grow"><div class="t">${esc(m.answers[0])}</div><div class="s">${esc(m.prompt)} · ${esc(m.label)}</div></div></div>`).join('')}</div>
        <button class="btn block" data-act="again" style="margin-bottom:10px">Practice these again</button>` : ''}
      <button class="btn primary block" data-act="close">Done</button>`;
  };
  onAct(view, {
    check,
    next,
    flip: () => {
      flipped = true;
      draw();
      app.speak(items[i].answers[0]);
    },
    yes: () => {
      record(true);
      state = { ok: true, accent: false };
      draw();
    },
    no: () => {
      record(false);
      state = { ok: false, accent: false };
      draw();
    },
    say: (el) => app.speak(el.dataset.text),
    again: () => {
      const again = missed.slice();
      app.popPage(true);
      runDrill(app, again, typing);
    },
    close: () => app.back(),
  });
  draw();
}
