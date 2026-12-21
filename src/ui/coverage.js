// SPDX-License-Identifier: GPL-3.0-only
//
// The coverage meter: how many of the 1,000, 3,000 and 5,000 most used words you know, and the
// most used ones you don't have yet, to add (or mark known: the little words you know already).

import { esc, icon, onAct } from './dom.js';
import { coverage, TIERS } from '../core/coverage.js';
import { log, errorText } from '../core/log.js';

const PAGE = 30;

/** The dictionary's most used words, once per run (they don't change). */
export async function topWords(app) {
  if (!app.topWords) {
    await app.dictReady;
    app.topWords = await app.dict.topWords(TIERS[TIERS.length - 1]);
  }
  return app.topWords;
}

/** Bars for the tiers: known, then learning, out of n. */
export function tierBars(c) {
  return c.tiers
    .map((t) => {
      const k = Math.round((t.known / t.n) * 100);
      const l = Math.round((t.learning / t.n) * 100);
      return `<div class="tier"><div class="row"><span class="grow">Top ${t.n.toLocaleString()}</span><b>${k}%</b></div>
        <div class="bar"><i class="k" style="width:${k}%"></i><i class="l" style="width:${l}%"></i></div>
        <div class="small muted">${t.known.toLocaleString()} known${t.learning ? ` · ${t.learning.toLocaleString()} learning` : ''}</div></div>`;
    })
    .join('');
}

export function coveragePage(app) {
  const lib = app.lib;
  app.page('Coverage', async (view, page) => {
    let top = [];
    let from = 0;
    const draw = async () => {
      if (!top.length) {
        view.innerHTML = '<div class="empty">Counting…</div>';
        try {
          top = await topWords(app);
        } catch (e) {
          log.warn('coverage', errorText(e));
          view.innerHTML = `<div class="empty">The dictionary couldn't be read.</div>`;
          return;
        }
      }
      const c = coverage(lib, app.lang, top);
      const missing = c.missing.slice(from, from + PAGE);
      const meanings = await app.dict.lemmas(missing.map((m) => m.id)).catch(() => new Map());
      view.innerHTML = `<div class="card"><p class="small muted" style="margin-top:0">How many of the most used words (in film and TV subtitles: everyday speech) you know. Known: practiced and got right, or marked known. Learning: in your words, not got right yet.</p>${tierBars(c)}</div>
        <div class="section-title">Most used words you don't have</div>
        ${missing.length ? `<div class="list">${missing
          .map((m) => {
            const l = meanings.get(m.id);
            return `<div class="item"><div class="grow"><div class="t">${esc(m.word)} <small class="muted">#${m.rank}</small></div><div class="s ellipsis">${esc(l?.meaning || '')}</div></div>
              <button class="btn sm" data-act="know" data-norm="${esc(m.norm)}">Know it</button><button class="btn sm primary" data-act="add" data-word="${esc(m.word)}">${icon('plus', 'sm')}</button></div>`;
          })
          .join('')}</div>
          <div class="btns"><button class="btn" data-act="knowAll">Know all ${missing.length}</button>${c.missing.length > from + PAGE ? `<button class="btn" data-act="more">Next ${PAGE}</button>` : ''}</div>
          <p class="small muted">Know it: you know it already, so it counts as known without practice. Add: look it up and keep it.</p>`
        : `<div class="card">${icon('check')} You have every one of the top ${top.length.toLocaleString()}.</div>`}`;
    };
    page.refresh = () => draw();
    onAct(view, {
      know: (el) => {
        lib.markKnown([el.dataset.norm]);
        draw();
      },
      knowAll: async () => {
        const c = coverage(lib, app.lang, top);
        const list = c.missing.slice(from, from + PAGE);
        if (!(await app.confirm(`Mark these ${list.length} words as known?`, { yes: 'Mark known' }))) return;
        lib.markKnown(list.map((m) => m.norm));
        draw();
      },
      more: () => {
        from += PAGE;
        draw();
        view.scrollTop = 0;
      },
      add: async (el) => (await import('./lookup.js')).openLookup(app, el.dataset.word, { source: 'library' }),
    });
    draw();
  });
}
