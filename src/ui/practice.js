// SPDX-License-Identifier: GPL-3.0-only
//
// A practice session: one card at a time. Most cards: Show, then Missed or Got it. "Say it"
// cards can be typed (the Spanish for a meaning, nouns with el/la) and dictation cards always
// are (hear it, type it): Check says whether it's right, and one tap takes that answer (or the
// other, when you know better). Typing one of your other words marks the two as a mix-up.
// Missed cards come back a few cards later, and so does a new card until it's been right often
// enough for its first day. A word that keeps slipping asks for a reminder; one you'd rather not
// see can rest or go (rest.js). At the end: how it went, practice the missed ones again, or
// export them as a CSV. A tapped notification opens here too, with its one card (see question.js).

import { esc, icon, onAct } from './dom.js';
import { highlight } from './parts.js';
import { cardView } from '../core/practice.js';
import { MODE_LABEL } from '../core/srs.js';
import { expectedFor, checkTyped, checkDictation, typedOtherWord } from '../core/answer.js';
import { exportCsv } from './words.js';
import { buildSession } from '../core/practice.js';
import { relTime, plural } from '../core/util.js';
import { wordTools, restSheet, removeWord } from './rest.js';

const ACCENTS = ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü', '¿', '¡'];

/** How often a card on its first day may come back in one session. */
const MAX_REPEATS = 6;

/**
 * Runs a session over cardIds. revealed: the first card's answer is showing already; onAnswer:
 * called once, after the first answer (a question opened from its notification).
 */
export function runPractice(app, { cardIds, title = 'Practice', revealed = false, onAnswer = null }) {
  const lib = app.lib;
  const L = app.lang;
  const queue = cardIds.slice();
  const requeued = new Set();
  const repeats = new Map();
  const results = [];
  const single = !!onAnswer; // one question, from a notification
  let i = 0;
  let shown = revealed;
  let verdict = null; // after Check: {ok, text, words?, mixup?}
  let typedText = '';
  const page = app.page(title, (view, pg) => {
    pg.refresh = () => draw();
  }, { closeIcon: true });
  const view = page.view;
  view.style.padding = '0';
  const keys = (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (e.key === ' ') {
      e.preventDefault();
      if (!shown) show();
    } else if (e.key === '1' && shown) answer(false);
    else if (e.key === '2' && shown) answer(true);
    else if (e.key === 'Enter' && shown && verdict) answer(verdict.ok);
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
  const settings = () => lib.settings();
  // (not once the answer was revealed in the notification: there's nothing left to type)
  const typing = (c) => !(revealed && i === 0) && (c.mode === 'write' || (c.mode === 'say' && settings().typeSay));
  const view4 = (w, c) => cardView(L, w, c.mode, { mixups: lib.mixupsOf(w.id), sentences: settings().dictation.sentences });

  function draw() {
    while (i < queue.length && !current()) i++; // a word deleted meanwhile
    if (i >= queue.length) return summary();
    const { c, w } = current();
    const v = view4(w, c);
    const total = queue.length;
    const t = typing(c);
    const noun = c.mode === 'say' && w.pos === 'noun' && settings().needArticle && expectedFor(L, w).needArticle;
    const promptSub = c.mode === 'say' && t ? `Type it in Spanish${noun ? ', with el or la' : ''}` : v.prompt.sub;
    view.innerHTML = `<div class="practice">
      <div class="row" style="padding:0 16px"><div class="progress"><i style="width:${(i / total) * 100}%"></i></div><span class="small muted">${i + 1}/${total}</span></div>
      <div class="flash">
        <div class="pill">${esc(MODE_LABEL[c.mode])}${c.state === 'new' ? ' · new' : ''}</div>
        ${v.prompt.ear ? `<button class="ear" data-act="sayPrompt" aria-label="Listen again">${icon('speaker')}</button>` : `<div class="main">${esc(v.prompt.main)}</div>`}
        <div class="sub">${esc(promptSub)}</div>
        ${v.prompt.speak && !v.prompt.ear ? `<button class="iconbtn accent" data-act="sayPrompt" aria-label="Listen">${icon('speaker')}</button>` : ''}
        ${c.mode === 'write' && !shown ? `<button class="chip" data-act="slow">${icon('speaker', 'sm')} Slower</button>` : ''}
        ${t ? typedBox(c, shown) : ''}
        ${shown ? `${verdict ? verdictHtml(verdict) : ''}${answerHtml(v)}` : ''}
        ${wordTools()}
      </div>
      <div class="answer-bar">${bar(t)}</div></div>`;
    if (t && !shown) {
      const input = view.querySelector('#ans');
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          check();
        }
      });
      setTimeout(() => input.focus(), 80);
    }
    if (!shown && (v.prompt.ear || (settings().voice.autoPlay && v.prompt.speak))) app.speak(v.prompt.speak);
  }

  function typedBox(c, done) {
    const cls = done && verdict ? (verdict.ok ? ' ok' : ' no') : '';
    return `<div class="typebox"><input class="typed${cls}" id="ans" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"
        placeholder="${c.mode === 'write' ? 'Type what you hear' : 'Type the Spanish'}" ${done ? 'readonly' : ''} value="${esc(done ? typedText : '')}">
      ${done ? '' : `<div class="accents">${ACCENTS.map((a) => `<button class="chip" data-act="accent" data-ch="${a}" tabindex="-1">${a}</button>`).join('')}</div>`}</div>`;
  }

  function bar(t) {
    if (!shown) {
      if (t) return `<div class="btns"><button class="btn" data-act="dunno">I don't know</button><button class="btn primary" data-act="check">Check</button></div>`;
      return `<button class="btn primary block" data-act="show">Show</button>`;
    }
    // after Check: the result's button is the main one; the other is there when you know better
    const yes = verdict && !verdict.ok ? 'soft-good' : 'good';
    const no = verdict && verdict.ok ? 'soft-bad' : 'bad';
    const yesText = verdict && !verdict.ok ? 'I was right' : 'Got it';
    const noText = 'Missed';
    return `<div class="btns"><button class="btn ${no}" data-act="no">${icon('x')} ${noText}</button><button class="btn ${yes}" data-act="yes">${icon('check')} ${yesText}</button></div>`;
  }

  function verdictHtml(r) {
    const words = r.words ? `<div class="diff">${r.words.map((x) => `<span class="${x.ok ? (x.accent ? 'acc' : 'ok') : 'no'}">${esc(x.text)}</span>`).join(' ')}</div>` : '';
    return `<div class="verdict ${r.ok ? 'ok' : 'no'}"><b>${r.ok ? '✓ Right' : '✗ Not quite'}</b>${r.text ? ` · ${esc(r.text)}` : ''}${words}${r.mixup ? `<div class="small">${esc(r.mixup)}</div>` : ''}</div>`;
  }

  function answerHtml(v) {
    const lines = v.answer.lines
      .map((l) =>
        l.kind === 'example'
          ? `<div class="example"><div class="grow"><div class="es">${highlight(L, l.es, l.form)}</div>${l.en ? `<div class="en">${esc(l.en)}</div>` : ''}${l.note ? `<div class="note">${esc(l.note)}</div>` : ''}</div><button class="iconbtn" data-act="say" data-text="${esc(l.es)}">${icon('speaker', 'sm')}</button></div>`
          : `<div class="line${l.kind ? ` ${l.kind}` : ''}" style="margin:6px 0"><div class="lab">${esc(l.label)}</div><div>${esc(l.text)}</div></div>`,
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

  /** Check: what was typed against the card, then the answer with the result's button first. */
  function check() {
    const cur = current();
    if (!cur) return;
    const { c, w } = cur;
    typedText = view.querySelector('#ans')?.value || '';
    if (!typedText.trim()) return dunno();
    if (c.mode === 'write') {
      const heard = view4(w, c).prompt.dictation;
      const r = checkDictation(L, heard, typedText);
      verdict = { ok: r.ok, text: r.ok ? (r.accent ? 'mind the accents' : '') : 'the words in red are different', words: r.words };
    } else {
      const exp = expectedFor(L, w, { needArticle: settings().needArticle });
      const r = checkTyped(L, exp, typedText);
      let text = '';
      if (r.ok && r.accent) text = `mind the accent: ${r.expected}`;
      else if (r.article === 'missing') text = 'add the article';
      else if (r.article === 'wrong') text = `it's ${exp.main}`;
      else if (r.close) text = 'close: check the spelling';
      verdict = { ok: r.ok, text };
      if (!r.ok) {
        const other = typedOtherWord(lib, L, typedText, w.id);
        if (other) {
          lib.noteMixup(w.id, other.id);
          verdict.mixup = `${other.text} is another of your words (${other.meaning || '—'}). From now on they come up side by side.`;
        }
      }
    }
    shown = true;
    draw();
    app.speak(view4(w, c).answer.speak);
  }

  /** I don't know: the answer, as missed. */
  function dunno() {
    typedText = '';
    verdict = { ok: false, text: '' };
    shown = true;
    draw();
    const cur = current();
    if (cur) app.speak(view4(cur.w, cur.c).answer.speak);
  }

  function answer(ok) {
    const cur = current();
    if (!cur) return;
    const next = lib.answer(cur.c.id, ok, 'app');
    const info = lib.lastAnswer;
    results.push({ id: cur.c.id, wordId: cur.w.id, ok });
    if (results.length === 1) onAnswer?.(ok);
    if (lib.dayOneLeft(next) > 0) {
      // its first day: again a little later, with other words in between (else it waits its 10 minutes)
      const n = repeats.get(cur.c.id) || 0;
      const others = new Set(queue.slice(i + 1).map((id) => lib.store.get('cards', id)?.wordId));
      others.delete(cur.w.id);
      if (others.size >= 2 && n < MAX_REPEATS) {
        repeats.set(cur.c.id, n + 1);
        queue.splice(Math.min(queue.length, i + (ok ? 6 : 4)), 0, cur.c.id);
      }
    } else if (!ok && !single && !requeued.has(cur.c.id)) {
      requeued.add(cur.c.id);
      queue.splice(Math.min(queue.length, i + 4), 0, cur.c.id);
    }
    i++;
    shown = false;
    verdict = null;
    typedText = '';
    app.platform.stopSpeaking();
    draw();
    if (info?.becameStruggling && !lib.word(cur.w.id)?.hook) hookSheet(app, cur.w.id);
  }

  /** The word rests or is gone: it leaves this session, with its other cards. */
  function leave(wordId) {
    const ofWord = (id) => id.startsWith(`${wordId}:`);
    for (let k = queue.length - 1; k >= i; k--) if (ofWord(queue[k])) queue.splice(k, 1);
    shown = false;
    verdict = null;
    typedText = '';
    app.platform.stopSpeaking();
    if (single) {
      if (!results.length) onAnswer?.(null);
      app.back();
    } else draw();
  }
  /** Undo: its card is asked now. */
  function comeBack(id) {
    if (!document.body.contains(view)) return app.refresh();
    queue.splice(i, 0, id);
    shown = false;
    draw();
  }

  /** One question from a notification: when it comes back, and more practice if there is some. */
  function answered() {
    const r = results[0];
    const w = r && lib.word(r.wordId);
    const c = r && lib.store.get('cards', r.id);
    const due = buildSession(lib, { kind: 'mixed' });
    view.innerHTML = `<div class="view" style="padding:16px">
      <div class="card" style="text-align:center"><div class="result-big">${r?.ok ? '¡Bien!' : r ? 'Next time' : 'Nothing to ask'}</div>
        ${w ? `<div style="margin-top:6px"><b>${esc(w.text)}</b> — ${esc(w.meaning || '')}</div><div class="small muted" style="margin-top:4px">Comes back ${esc(relTime(c.due))}</div>` : ''}</div>
      ${due.length ? `<button class="btn block" data-act="more" style="margin-bottom:10px">${icon('play', 'sm')} Keep practicing (${plural(due.length, 'card')})</button>` : ''}
      <button class="btn primary block" data-act="done">Done</button></div>`;
    onAct(view, {
      more: () => {
        app.popPage(true);
        runPractice(app, { cardIds: due });
      },
      done: () => app.back(),
    });
  }

  function summary() {
    if (single) return answered();
    const right = results.filter((r) => r.ok).length;
    const missedIds = [...new Set(results.filter((r) => !r.ok).map((r) => r.wordId))];
    const missed = missedIds.map((id) => lib.word(id)).filter(Boolean);
    // on their first day, still to come back today
    const soon = [...new Set(results.map((r) => r.id))].filter((id) => lib.dayOneLeft(lib.store.get('cards', id)) > 0).map((id) => lib.word(lib.store.get('cards', id).wordId)?.text);
    view.innerHTML = `<div class="view" style="padding:16px">
      <div class="card" style="text-align:center"><div class="result-big">${right}/${results.length}</div><div class="muted">${results.length ? `${Math.round((right / results.length) * 100)}% right` : 'Nothing practiced'}</div></div>
      ${soon.length ? `<div class="notice info">${icon('sparkle')}<div class="grow small"><b>Back in about 10 minutes:</b> ${esc(soon.slice(0, 6).join(', '))}${soon.length > 6 ? '…' : ''}. New cards need ${plural(settings().dayOne, 'right answer')} on their first day.</div></div>` : ''}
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
  }

  onAct(view, {
    show,
    check,
    dunno,
    yes: () => answer(true),
    no: () => answer(false),
    sayPrompt: () => {
      const cur = current();
      if (cur) app.speak(view4(cur.w, cur.c).prompt.speak || cur.w.text);
    },
    slow: () => {
      const cur = current();
      if (cur) app.platform.speak(view4(cur.w, cur.c).prompt.speak, { lang: L.code, rate: Math.max(0.5, settings().voice.rate * 0.7) }).catch(() => {});
    },
    accent: (el) => {
      const input = view.querySelector('#ans');
      if (!input) return;
      const at = input.selectionStart ?? input.value.length;
      input.value = input.value.slice(0, at) + el.dataset.ch + input.value.slice(input.selectionEnd ?? at);
      input.focus();
      input.setSelectionRange(at + 1, at + 1);
    },
    sayAnswer: (el) => app.speak(el.dataset.text),
    say: (el) => app.speak(el.dataset.text),
    restWord: () => {
      const cur = current();
      if (cur) restSheet(app, cur.w.id, { done: () => leave(cur.w.id), undone: () => comeBack(cur.c.id) });
    },
    removeWord: () => {
      const cur = current();
      if (cur) removeWord(app, cur.w.id, { done: () => leave(cur.w.id), undone: () => comeBack(cur.c.id) });
    },
  });
  // the accent buttons shouldn't take the focus (and the keyboard) away from the box
  view.addEventListener('mousedown', (e) => {
    if (e.target.closest('[data-act="accent"]')) e.preventDefault();
  });
  view.addEventListener('click', (e) => {
    // tapping the card shows the answer (not on typed cards: Check does)
    const cur = current();
    if (!shown && cur && !typing(cur.c) && e.target.closest('.flash') && !e.target.closest('button')) show();
  });
  draw();
}

/** A word that keeps slipping: your own reminder for it, shown after Reveal from now on. */
export function hookSheet(app, wordId, onDone = null) {
  const w = app.lib.word(wordId);
  if (!w) return;
  app.sheet('This one keeps slipping', (el, close) => {
    el.innerHTML = `<p class="muted" style="margin-top:0"><b>${esc(w.text)}</b> — ${esc(w.meaning || '')}. A reminder of your own helps it stick: a sound-alike, a picture, a silly sentence. It shows each time you reveal the word.</p>
      <label class="field"><span>Your reminder</span><input class="input" id="hook" value="${esc(w.hook || '')}" placeholder="presumir: “pre-sume”, you show off before you even start"></label>
      <div class="btns"><button class="btn" data-act="later">Not now</button><button class="btn primary" data-act="save">Save</button></div>`;
    setTimeout(() => el.querySelector('#hook')?.focus(), 80);
    onAct(el, {
      later: () => close(),
      save: () => {
        const t = el.querySelector('#hook').value.trim();
        if (t) app.lib.setHook(wordId, t);
        close();
        if (t) app.toast('Reminder saved');
        onDone?.();
      },
    });
  });
}
