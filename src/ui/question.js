// SPDX-License-Identifier: GPL-3.0-only
//
// A practice notification, tapped: the same question in the app, with its answer hidden (unless
// it was revealed in the notification already). Answering it here clears the notification; going
// back without answering leaves it there, so an accidental tap doesn't cost the practice.
//   cards         a practice session of that one card (practice.js)
//   conjugation   Show, then Missed or Got it
//   texts         the message with a box to reply in, and Weird for one that shouldn't come again

import { esc, icon, onAct } from './dom.js';
import { runPractice } from './practice.js';
import { keepReply, answerConj, textItems, textWords } from '../core/quiz.js';
import { log, errorText } from '../core/log.js';
import { wordTools, restSheet, removeWord } from './rest.js';

const ACCENTS = ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü', '¿', '¡'];

/** Opens the question with this key (as in the queue Android has). */
export async function openQuestion(app, key, { revealed = false } = {}) {
  // tapped again while it's open: it's there already
  if (app.question?.key === key && document.body.contains(app.question.el)) return;
  let item = null;
  try {
    item = await app.platform.quizItem(key);
  } catch (e) {
    log.warn('quiz', errorText(e));
  }
  if (!item) {
    app.toast('That question is gone: a newer one will come');
    return;
  }
  const done = () => app.platform.quizDone(key).catch((e) => log.warn('quiz', errorText(e)));
  const before = app.pages.length;
  if (item.kind === 'msg') messagePage(app, item, done);
  else if (item.kind === 'conj') conjPage(app, item, { revealed, done });
  else if (app.lib.word(item.word) && app.lib.store.get('cards', item.card)) runPractice(app, { cardIds: [item.card], revealed, onAnswer: done });
  else {
    done();
    app.toast('That word isn’t in your words any more');
    return;
  }
  const page = app.pages[before];
  if (page) app.question = { key, el: page.el };
}

function conjPage(app, item, { revealed, done }) {
  app.page('Conjugation', (view, page) => {
    let shown = revealed;
    view.style.padding = '0';
    const draw = () => {
      view.innerHTML = `<div class="practice"><div class="flash"><div class="pill">Conjugation</div>
          <div class="main">${esc(item.q)}</div><div class="sub">${esc(item.qSub || '')}</div>
          ${shown ? `<div class="ans"><div class="main">${esc(item.a)}</div><div class="sub">${esc(item.aSub || '')}</div>
            <button class="iconbtn accent" data-act="say" aria-label="Listen">${icon('speaker')}</button>
            <div class="lines">${(item.lines || []).map((l) => `<div class="line" style="margin:6px 0">${esc(l)}</div>`).join('')}</div></div>` : ''}
          ${app.lib.word(item.word) ? wordTools() : ''}</div>
        <div class="answer-bar">${shown
          ? `<div class="btns"><button class="btn bad" data-act="no">${icon('x')} Missed</button><button class="btn good" data-act="yes">${icon('check')} Got it</button></div>`
          : '<button class="btn primary block" data-act="show">Show</button>'}</div></div>`;
    };
    const answer = (ok) => {
      answerConj(app.lib, item.key, ok);
      done();
      app.back();
      app.toast(ok ? '¡Bien!' : 'It comes up more often now');
    };
    page.refresh = draw;
    page.onClose = () => app.platform.stopSpeaking();
    draw();
    onAct(view, {
      show: () => {
        shown = true;
        draw();
        app.speak(item.a);
      },
      say: () => app.speak(item.a),
      yes: () => answer(true),
      no: () => answer(false),
      ...toolActs(app, () => item.word, done),
    });
  }, { closeIcon: true });
}

/** Rest and Remove for the word of a question: then the question is done, and the page closes. */
function toolActs(app, word, done) {
  const over = () => {
    done();
    app.back();
  };
  return { restWord: () => restSheet(app, word(), { done: over }), removeWord: () => removeWord(app, word(), { done: over }) };
}

/** A text from someone: reply to it, or mark it weird and get another. */
function messagePage(app, first, done) {
  const lib = app.lib;
  app.page(first.from || 'Message', (view, page) => {
    let item = first;
    let reply = null; // once it's sent
    let draft = '';
    view.style.padding = '0';
    const draw = () => {
      page.setTitle(item.from || 'Message');
      view.innerHTML = `<div class="practice"><div class="chat">
          <div class="bubble them"><span>${esc(item.msg)}</span><button class="iconbtn" data-act="say" aria-label="Listen">${icon('speaker', 'sm')}</button></div>
          ${reply == null
            ? `<div class="small muted center">Reply in Spanish. Use <b>${esc(item.target)}</b> if you can.</div>`
            : `<div class="bubble me">${esc(reply)}</div>
              <div class="card" style="margin-top:14px"><div class="small muted">Saved in Your replies</div>${item.hint ? `<div style="margin-top:6px">${esc(item.hint)}</div>` : ''}${item.english ? `<div class="small muted" style="margin-top:6px">The message: ${esc(item.english)}</div>` : ''}</div>`}
          ${lib.word(item.word) ? wordTools() : ''}</div>
        <div class="answer-bar">${reply == null
          ? `<textarea class="input" id="reply" rows="2" enterkeyhint="send" placeholder="Responde en español">${esc(draft)}</textarea>
            <div class="accents">${ACCENTS.map((a) => `<button class="chip" data-act="accent" data-ch="${a}" tabindex="-1">${a}</button>`).join('')}</div>
            <div class="btns" style="margin-top:10px"><button class="btn" data-act="weird">Weird</button><button class="btn primary" data-act="send" style="flex:2">Send</button></div>`
          : '<button class="btn primary block" data-act="done">Done</button>'}</div></div>`;
      const input = view.querySelector('#reply');
      if (!input) return;
      input.addEventListener('input', () => (draft = input.value));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          send();
        }
      });
    };
    const send = () => {
      const t = draft.trim();
      if (!t) return view.querySelector('#reply')?.focus();
      if (!keepReply(lib, item, t)) return;
      reply = t;
      done();
      draw();
    };
    page.refresh = draw;
    page.onClose = () => app.platform.stopSpeaking();
    draw();
    onAct(view, {
      ...toolActs(app, () => item.word, done),
      say: () => app.speak(item.msg),
      send,
      done: () => app.back(),
      accent: (el) => {
        const input = view.querySelector('#reply');
        const at = input.selectionStart ?? input.value.length;
        input.setRangeText(el.dataset.ch, at, input.selectionEnd ?? at, 'end');
        draft = input.value;
        input.focus();
      },
      weird: async () => {
        const was = item;
        lib.setWeird(was.msg, true, was.target);
        done();
        const next = await anotherText(app, was);
        if (!document.body.contains(view)) return;
        app.toast('That one won’t come again', 3500, {
          action: 'Undo',
          onAction: () => {
            lib.setWeird(was.msg, false);
            app.toast('It can come again');
          },
        });
        if (!next) return app.back();
        item = next;
        draft = '';
        draw();
      },
    });
    // the accent buttons shouldn't take the focus (and the keyboard) away from the box
    view.addEventListener('mousedown', (e) => {
      if (e.target.closest('[data-act="accent"]')) e.preventDefault();
    });
  }, { closeIcon: true });
}

/** Another text to answer, in place of one marked weird: the same word's first, else the next. */
async function anotherText(app, was) {
  const { lib, lang } = app;
  const q = lib.settings().quiz;
  const styles = ['question', 'comment'].filter((s) => q.styles?.[s]);
  if (!styles.length) styles.push(was.style);
  const texts = await app.wordTexts(160, true);
  const words = textWords(lib, lib.practiceWords(q.list || 'all'), { count: 40 });
  const same = lib.word(was.word);
  const items = [...(same ? textItems(lib, lang, [same], styles, { count: 1, texts }) : []), ...textItems(lib, lang, words, styles, { count: 6, texts })];
  return items.find((x) => x.msg !== was.msg) || null;
}
