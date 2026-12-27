// SPDX-License-Identifier: GPL-3.0-only
//
// Text-style practice, the app side: your replies to the messages (to look over, export as a CSV
// or delete), the messages you marked weird (to bring back), and prompt packs (messages written
// for your words, imported from a CSV).

import { esc, icon, onAct } from './dom.js';
import { repliesCsv, parsePack } from '../core/messages.js';
import { fileStamp, relTime, plural } from '../core/util.js';
import { log, errorText } from '../core/log.js';
import { exportCsv } from './words.js';
import { SMART } from '../core/library.js';

export function repliesPage(app) {
  const lib = app.lib;
  app.page('Your replies', (view, page) => {
    const draw = () => {
      const list = lib.replies();
      const weird = lib.weirdTexts();
      view.innerHTML = `<div class="card"><p class="small" style="margin:0">What you wrote back to the text-style messages, newest first. Export them as a CSV (date, word, message shown, your reply) to have them checked, then delete them here when you're done.</p>
          <div class="btns" style="margin-top:12px"><button class="btn" data-act="export" ${list.length ? '' : 'disabled'}>${icon('download', 'sm')} Export CSV</button><button class="btn" data-act="clear" ${list.length ? '' : 'disabled'}>${icon('trash', 'sm')} Delete all</button></div></div>
        ${list.length ? `<div class="list">${list
          .map((r) => `<div class="item reply"><div class="grow"><div class="s">${esc(relTime(r.at))} · <b>${esc(r.word)}</b></div><div class="msg">${esc(r.message)}</div><div class="mine">${esc(r.reply)}</div></div>
            <button class="iconbtn" data-act="del" data-id="${esc(r.id)}" aria-label="Delete">${icon('x', 'sm')}</button></div>`)
          .join('')}</div>` : `<div class="empty">${icon('chat')}<div>No replies yet. Turn on <b>Question and answer</b> or <b>Comment and response</b> in Notification practice, and answer a message right in the notification.</div></div>`}
        ${weird.length ? `<div class="section-title">Marked weird: they won’t come again</div><div class="list">${weird
          .map((t) => `<div class="item"><div class="grow"><div class="t" style="font-weight:500">${esc(t.text)}</div>${t.word ? `<div class="s">${esc(t.word)}</div>` : ''}</div><button class="btn sm" data-act="unweird" data-id="${esc(t.id)}">Bring back</button></div>`)
          .join('')}</div>` : ''}`;
    };
    page.refresh = draw;
    draw();
    onAct(view, {
      export: async () => {
        try {
          await app.platform.saveFile({ name: `la-langua-replies_${fileStamp()}.csv`, mime: 'text/csv', text: repliesCsv(lib.replies()) });
        } catch (e) {
          log.warn('replies', errorText(e));
          app.toast('Couldn’t save the file');
        }
      },
      clear: async () => {
        if (!(await app.confirm(`Delete all ${lib.replies().length} replies?`, { yes: 'Delete', danger: true }))) return;
        lib.clearReplies();
        draw();
      },
      del: (el) => {
        lib.deleteReply(el.dataset.id);
        draw();
      },
      unweird: (el) => {
        lib.setWeird(lib.weirdTexts().find((t) => t.id === el.dataset.id)?.text || el.dataset.id, false);
        draw();
      },
    });
  });
}

export function packsPage(app) {
  const lib = app.lib;
  app.page('Prompt packs', (view, page) => {
    const draw = () => {
      const packs = lib.packs(app.lang.fold);
      view.innerHTML = `<div class="card"><p class="small" style="margin:0">Optional: messages written for your words, by you or anyone else. Without a pack, the text-style notifications use real sentences from the dictionary that read like a text, and for the few words without one, a phrase that asks you to use the word.</p>
          <ol class="small steps"><li>Export a list: Words → a list → <b>⋮</b> → Export as CSV (or the button below).</li><li>Make a CSV with the columns <b>word, style, message</b> (style: question or comment; an <b>english</b> column is optional).</li><li>Import it here.</li></ol>
          <div class="btns"><button class="btn" data-act="exportWords">${icon('download', 'sm')} Export words</button><button class="btn primary" data-act="import">${icon('upload', 'sm')} Import a pack</button></div></div>
        ${packs.length ? `<div class="list">${packs
          .map((p) => `<div class="item"><span class="ic">${icon('chat', 'sm')}</span><div class="grow"><div class="t">${esc(p.name)}</div><div class="s">${plural(p.messages, 'message')} for ${plural(p.words, 'word')} · ${p.matched} in your words</div></div>
            <button class="iconbtn" data-act="del" data-name="${esc(p.name)}" aria-label="Delete">${icon('trash', 'sm')}</button></div>`)
          .join('')}</div>` : ''}`;
    };
    page.refresh = draw;
    draw();
    onAct(view, {
      import: async () => {
        await importPackFiles(app);
        draw();
      },
      exportWords: () => {
        const listId = lib.settings().quiz.list || 'all';
        const name = lib.list(listId)?.name || SMART.all;
        exportCsv(app, lib.listWords(listId), `${name} for a prompt pack`);
      },
      del: async (el) => {
        if (!(await app.confirm(`Delete the pack “${el.dataset.name}”?`, { yes: 'Delete', danger: true }))) return;
        lib.deletePack(el.dataset.name);
        draw();
      },
    });
  });
}

/** Picks prompt pack CSVs and imports them. */
export async function importPackFiles(app) {
  let files;
  try {
    files = await app.platform.pickFiles({ mimes: ['text/*', 'text/csv', 'text/comma-separated-values', 'application/octet-stream'], multiple: true });
  } catch (e) {
    log.warn('packs', errorText(e));
    return app.toast('Couldn’t open the files');
  }
  for (const f of files || []) importPack(app, f.name, new TextDecoder().decode(f.bytes));
}

/** Imports one prompt pack CSV (from the packs page, or the general Import when it's a pack). */
export function importPack(app, name, text) {
  try {
    const { rows, skipped } = parsePack(text);
    const packName = String(name || 'Prompt pack').replace(/\.[a-z0-9]+$/i, '');
    const n = app.lib.addPack(packName, rows, app.lang.fold);
    log.info('packs', `${packName}: ${n} messages${skipped ? `, ${skipped} rows skipped` : ''}`);
    app.toast(`${plural(n, 'message')} imported${skipped ? ` (${skipped} rows skipped)` : ''}`, 3500);
    app.syncQuiz?.();
    return n;
  } catch (e) {
    app.toast(e.message || 'That file isn’t a prompt pack', 3500);
    return 0;
  }
}
