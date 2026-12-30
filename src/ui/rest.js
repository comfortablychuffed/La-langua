// SPDX-License-Identifier: GPL-3.0-only
//
// Words you'd rather not see: Rest (a week, a month, or until you bring it back) and Remove (30
// days to change your mind). The buttons for them on practice cards and texts, what they do, and
// the list of removed words. In notifications the phone has its own (Notifier.java).

import { esc, icon, onAct } from './dom.js';
import { emptyState } from './parts.js';
import { isResting } from '../core/library.js';
import { plural } from '../core/util.js';
import { log, errorText } from '../core/log.js';

/** The two buttons, for a word in your words. */
export function wordTools() {
  return `<div class="wordtools"><button class="chip" data-act="restWord">${icon('moon', 'sm')} Rest</button><button class="chip" data-act="removeWord">${icon('trash', 'sm')} Remove</button></div>`;
}

const forget = (app, id) => app.platform.quizForget(id).catch((e) => log.warn('quiz', errorText(e)));

/** "until Jan 5", or "until you bring it back". */
export function restText(w) {
  if (!w.rest?.until) return 'until you bring it back';
  return `until ${new Date(w.rest.until).toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

/** Asks how long, then puts the word to rest. done(): once it's resting; undone(): after Undo. */
export function restSheet(app, wordId, { done = null, undone = null } = {}) {
  const w = app.lib.word(wordId);
  if (!w) return;
  app.sheet(`Rest “${w.text}”`, (el, close) => {
    el.innerHTML = `<p class="muted" style="margin-top:0">It won’t come up in practice or notifications. Its progress stays.</p>
      <div class="list">${[
        ['7', 'A week'],
        ['30', 'A month'],
        ['0', 'Until I bring it back'],
      ]
        .map(([d, t]) => `<button class="item" data-act="for" data-d="${d}"><div class="grow t">${t}</div></button>`)
        .join('')}</div>`;
    onAct(el, {
      for: (b) => {
        close();
        const days = Number(b.dataset.d);
        app.lib.restWord(wordId, days);
        forget(app, wordId);
        done?.();
        app.toast(`“${w.text}” rests ${days === 7 ? 'for a week' : days ? 'for a month' : 'until you bring it back'}`, 5000, {
          action: 'Undo',
          onAction: () => {
            app.lib.wakeWord(wordId);
            if (undone) undone();
            else app.refresh();
          },
        });
      },
    });
  });
}

/** Removes a word, with Undo. done(): once it's gone; undone(): after Undo. */
export function removeWord(app, wordId, { done = null, undone = null } = {}) {
  const w = app.lib.word(wordId);
  if (!w) return;
  app.lib.removeWord(wordId);
  forget(app, wordId);
  done?.();
  app.toast(`“${w.text}” is removed`, 5000, {
    action: 'Undo',
    onAction: () => {
      app.lib.restoreWord(wordId);
      if (undone) undone();
      else app.refresh();
    },
  });
}

/** The words removed in the last 30 days, to bring back or let go of now. */
export function removedPage(app) {
  const lib = app.lib;
  app.page('Removed', (view, page) => {
    const draw = () => {
      const list = lib.trash();
      view.innerHTML = list.length
        ? `<p class="small muted" style="margin-top:0">Removed words stay here for 30 days with their progress, then they’re deleted.</p>
          <div class="list">${list
            .map((t) => `<div class="item"><div class="grow"><div class="t">${esc(t.word.text)}</div><div class="s">${plural(t.daysLeft, 'day')} left${t.word.meaning ? ` · ${esc(t.word.meaning)}` : ''}</div></div>
              <button class="btn sm" data-act="back" data-id="${esc(t.id)}">Bring back</button><button class="iconbtn" data-act="gone" data-id="${esc(t.id)}" aria-label="Delete now">${icon('x', 'sm')}</button></div>`)
            .join('')}</div>`
        : emptyState('trash', 'Nothing here. Words you remove stay here for 30 days.');
    };
    page.refresh = draw;
    draw();
    onAct(view, {
      back: (el) => {
        const t = lib.trash().find((x) => x.id === el.dataset.id);
        const again = t && lib.findWord(t.word.text, t.word.meaning);
        if (again) return app.toast(`“${t.word.text}” is in your words again already`);
        const w = lib.restoreWord(el.dataset.id);
        if (w) app.toast(`“${w.text}” is back`);
        draw();
      },
      gone: async (el) => {
        const t = lib.trash().find((x) => x.id === el.dataset.id);
        if (!t || !(await app.confirm(`Delete “${t.word.text}” and its progress for good?`, { yes: 'Delete', danger: true }))) return;
        lib.emptyTrash(t.id);
        draw();
      },
    });
  });
}

/** The line about a word that's resting, with a button to end it (data-act="wake"). */
export function restNotice(w) {
  if (!isResting(w)) return '';
  return `<div class="notice info">${icon('moon')}<div class="grow small"><b>Resting</b> ${esc(restText(w))}. It doesn’t come up in practice.<div class="btns"><button class="btn sm" data-act="wake">Bring it back now</button></div></div></div>`;
}
