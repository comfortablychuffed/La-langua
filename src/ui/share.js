// SPDX-License-Identifier: GPL-3.0-only
//
// Sharing words with someone who has La Langua, phone to phone: a list (or one word) as a QR
// code on this screen, and scanning one from another. The scan is a photo taken with the
// phone's own camera app, so La Langua needs no camera permission; the photo is read on the
// phone and deleted. What was in it is shown first, with what your dictionary says about each
// word, and only what you pick is added.

import { esc, icon, onAct } from './dom.js';
import { packWords, unpackCode, shareCsv, findShared, isCode } from '../core/share.js';
import { wordFields } from '../core/words.js';
import { qrSvg, readQr } from '../core/qr.js';
import { FOUND } from '../core/library.js';
import { fileStamp, plural } from '../core/util.js';
import { log, errorText } from '../core/log.js';

/** Shows words as QR codes, one screen each. name: the list's name. */
export function shareWords(app, words, name) {
  if (!words.length) return app.toast('No words here to share');
  app.page('Share as a QR code', async (view) => {
    view.innerHTML = '<div class="empty">Making the code…</div>';
    const codes = await packWords(words, { name, lang: app.lang.code, fold: app.lang.fold });
    let at = 0;
    const draw = () => {
      const c = codes[at];
      const many = codes.length > 1;
      view.innerHTML = `<div class="card qrcard"><div class="qrbox">${qrSvg(c.text, { label: `QR code with ${plural(c.words, 'word')}` })}</div>
          <div class="center"><b>${esc(name)}</b><div class="small muted">${many ? `Code ${at + 1} of ${codes.length} · ${plural(c.words, 'word')} in this one` : plural(c.words, 'word')}</div></div>
          ${many ? `<div class="btns" style="margin-top:12px"><button class="btn" data-act="prev" ${at ? '' : 'disabled'}>${icon('back', 'sm')} Back</button><button class="btn primary" data-act="next" ${at < codes.length - 1 ? '' : 'disabled'}>Next code</button></div>` : ''}</div>
        <div class="card"><h3>On the other phone</h3><p class="small" style="margin:0">Open La Langua, then <b>Words</b> → <b>Scan someone’s words</b>, and take a photo of ${many ? 'each code, in any order' : 'this code'}.</p>
          <p class="small muted" style="margin-bottom:0">The code holds the words${name ? ', the list’s name' : ''} and your meanings for phrases a dictionary doesn’t have. Your progress, notes and reminders aren’t in it.</p></div>
        <button class="btn block" data-act="file">${icon('share', 'sm')} Send as a file instead</button>`;
    };
    draw();
    onAct(view, {
      prev: () => {
        at = Math.max(0, at - 1);
        draw();
      },
      next: () => {
        at = Math.min(codes.length - 1, at + 1);
        draw();
      },
      file: async () => {
        try {
          await app.platform.shareFile({ name: `${name.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'words'}_${fileStamp()}.csv`, mime: 'text/csv', text: shareCsv(words) });
        } catch (e) {
          log.warn('share', errorText(e));
          app.toast('Couldn’t share the file');
        }
      },
    });
  });
}

/** Scan: a photo of the code, or a picture someone sent. */
export function scanSheet(app, onWords = null) {
  app.sheet('Scan a code', (el, close) => {
    el.innerHTML = `<p class="muted" style="margin-top:0">A code from La Langua on another phone (there: a list → <b>⋮</b> → <b>Share as a QR code</b>).</p>
      <div class="list"><button class="item" data-act="camera"><span class="ic">${icon('camera', 'sm')}</span><div class="grow"><div class="t">Take a photo of it</div><div class="s">Fill about half the picture with the code</div></div></button>
      <button class="item" data-act="gallery"><span class="ic">${icon('image', 'sm')}</span><div class="grow"><div class="t">Choose a picture</div><div class="s">A screenshot of a code someone sent you</div></div></button></div>`;
    const go = (source) => {
      close();
      scan(app, source, onWords);
    };
    onAct(el, { camera: () => go('camera'), gallery: () => go('gallery') });
  });
}

async function scan(app, source, onWords) {
  let pic = null;
  try {
    pic = await app.platform.takePicture(source);
  } catch (e) {
    log.warn('scan', errorText(e));
    return app.toast(e?.message || 'Couldn’t open the picture', 3500);
  }
  if (!pic) return;
  app.toast('Reading the code…', 1500);
  try {
    const texts = await readQr(pic.url);
    if (!texts.length) log.info('scan', 'no code in the picture');
    if (!texts.length) return app.toast('No QR code found in that photo. Get closer, and hold still.', 4500);
    const ours = texts.filter(isCode);
    const got = [];
    for (const t of ours.length ? ours : texts.slice(0, 1)) got.push(await unpackCode(t));
    log.info('scan', `${got.map((g) => `${g.words.length} words, code ${g.part}/${g.parts}`).join('; ')}`);
    if (got[0].lang !== app.lang.code) return app.toast(`Those words are in another language (${got[0].lang}).`, 4000);
    if (onWords) onWords(got);
    else reviewWords(app, got);
  } catch (e) {
    log.warn('scan', errorText(e));
    app.toast(e?.message || 'That code couldn’t be read', 4500);
  } finally {
    app.platform.dropPicture(pic.path).catch(() => {});
  }
}

/** The words from scanned codes, to look over and pick from before anything is added. */
function reviewWords(app, first) {
  const { lib, lang, dict } = app;
  app.page('Words from a code', (view, page) => {
    const rows = []; // {word, hit: {result, entry}|null, have, on}
    const parts = new Set();
    let parted = 1;
    let name = '';
    let list = '';
    const take = async (codes) => {
      for (const c of codes) {
        parts.add(c.part);
        parted = Math.max(parted, c.parts);
        name = name || c.name;
        for (const w of c.words) {
          if (rows.some((r) => r.word.text === w.text && r.word.pos === w.pos)) continue;
          rows.push({ word: w, hit: undefined, have: false, on: true });
        }
      }
      list = list || newListName();
      draw();
      try {
        await app.dictReady;
        for (const r of rows.filter((x) => x.hit === undefined)) {
          r.hit = await findShared(dict, lang, r.word).catch(() => null);
          r.have = r.hit ? lib.wordsForLemma(r.hit.result.lemma.id, lang.fold).length > 0 : !!lib.findWord(r.word.text, undefined, lang.fold);
          if (r.have) r.on = false;
        }
      } catch (e) {
        log.warn('scan', errorText(e));
        for (const r of rows) r.hit = r.hit || null;
      }
      if (document.body.contains(view)) draw();
    };
    // theirs may be called "Found words" like yours: a list of its own, unless you pick another
    const newListName = () => {
      const base = name ? `${name} (shared)` : 'Shared words';
      return `new:${base}`;
    };
    const meaningOf = (r) => r.hit?.result.lemma.meaning || r.word.meaning || '';
    const draw = () => {
      const picked = rows.filter((r) => r.on).length;
      const left = parted - parts.size;
      const have = rows.filter((r) => r.have).length;
      const lists = lib.lists();
      view.innerHTML = `${left > 0 ? `<div class="notice info">${icon('info')}<div class="grow small"><b>Code ${[...parts].sort((a, b) => a - b).join(', ')} of ${parted}.</b> ${left === 1 ? 'One more code' : `${left} more codes`} to get the whole list.<div class="btns"><button class="btn sm primary" data-act="more">${icon('camera', 'sm')} Scan the next one</button></div></div></div>` : ''}
        <div class="card"><div class="small muted">${name ? `<b>${esc(name)}</b> · ` : ''}${plural(rows.length, 'word')}${have ? ` · you have ${have}` : ''}</div>
          <label class="field" style="margin:10px 0 0"><span>Put them in</span><select class="input" id="list"><option value="${esc(newListName())}">New list: ${esc(newListName().slice(4))}</option>${lists.map((l) => `<option value="${esc(l.id)}" ${list === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label></div>
        <div class="list">${rows
          .map((r, i) => `<label class="item pickrow"><input type="checkbox" data-i="${i}" ${r.on ? 'checked' : ''}><div class="grow"><div class="t">${esc(r.word.text)} <small class="muted">${esc(lang.POS_LABEL[r.hit?.result.lemma.pos || r.word.pos] || '')}</small></div>
            <div class="s ellipsis">${esc(r.hit === undefined ? '…' : meaningOf(r) || 'not in the dictionary')}</div></div>${r.have ? '<span class="pill good">you have it</span>' : ''}</label>`)
          .join('')}</div>`;
      let bar = page.el.querySelector(':scope > .actions');
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'actions';
        page.el.appendChild(bar);
        onAct(bar, { add: () => add() });
      }
      bar.innerHTML = `<button class="btn primary block" data-act="add" ${picked ? '' : 'disabled'}>${icon('plus')} Add ${plural(picked, 'word')}</button>`;
    };
    const add = () => {
      const chosen = rows.filter((r) => r.on);
      if (!chosen.length) return;
      let id = list;
      let label = lib.list(list)?.name;
      if (list.startsWith('new:')) {
        label = list.slice(4);
        id = (lib.listByName(label) || lib.createList(label)).id;
      }
      let added = 0;
      for (const r of chosen) {
        const lemmaId = r.hit?.result.lemma.id;
        // one you have: just put it in the list too
        const mine = lemmaId != null ? lib.wordsForLemma(lemmaId, lang.fold)[0] : lib.findWord(r.word.text, undefined, lang.fold);
        if (mine) {
          lib.addToList(mine.id, id);
          continue;
        }
        const fields = r.hit
          ? wordFields(lang, r.hit.result, r.hit.entry, { source: 'shared' })
          : { text: r.word.text, meaning: r.word.meaning, pos: r.word.pos, posLabel: lang.POS_LABEL[r.word.pos] || '', source: 'shared' };
        lib.addWord(fields, id === FOUND ? [FOUND] : [id]);
        added++;
      }
      log.info('scan', `${added} words added from a code`);
      app.toast(`${plural(added, 'word')} added to ${label}`, 3500);
      app.back();
    };
    view.addEventListener('change', (e) => {
      if (e.target.id === 'list') list = e.target.value;
      else if (e.target.dataset.i !== undefined) {
        rows[Number(e.target.dataset.i)].on = e.target.checked;
        draw();
      }
    });
    onAct(view, { more: () => scanSheet(app, (codes) => take(codes)) });
    page.refresh = draw;
    draw();
    take(first);
  }, { actions: true });
}
