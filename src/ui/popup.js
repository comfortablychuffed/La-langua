// SPDX-License-Identifier: GPL-3.0-only
//
// The look-up popup over other apps. Select a word in Google Translate, a news site or a post,
// pick "La Langua" in the menu (or Share it), or circle it on the screen (Circle to look up),
// and this sheet slides up over that app: what's being looked up, in a box you can fix, and the
// word card with Add and Skip. When you're done it closes and you're back where you were.
// A longer selection shows its words to tap, each with its word-for-word reading under it; a
// shared screenshot shows the text found in it.

import { esc, icon, onAct, debounce } from './dom.js';
import { WordCard, pictureSheet, readPicture, interlinear } from './lookup.js';
import { log, errorText } from '../core/log.js';
import { literalGloss, tokenize, seemsEnglish } from '../core/gloss.js';
import { fillTranslation } from './translate.js';

/** Fills the page with the popup for a capture: {kind: text|image, text, imagePath}. */
export function renderPopup(app, capture) {
  document.body.classList.add('popup');
  app.root.innerHTML = `<div class="popup-dim" data-act="close"></div>
    <div class="popup-sheet"><div class="grab"></div>
      <div class="ptop"><button class="iconbtn pback" data-act="back" aria-label="Back" hidden>${icon('back')}</button><span class="brand">La Langua</span>
        <button class="iconbtn" data-act="picture" aria-label="Text in a picture">${icon('camera')}</button>
        <button class="iconbtn" data-act="open" aria-label="Open the app">${icon('open')}</button>
        <button class="iconbtn" data-act="close" aria-label="Close">${icon('x')}</button></div>
      <div class="pbody" id="pbody"></div><div class="pfoot" id="pfoot"></div></div>`;
  const body = app.root.querySelector('#pbody');
  const foot = app.root.querySelector('#pfoot');
  const close = async () => {
    await app.lib.store.flush();
    app.platform.closePopup();
  };
  // one step back inside the popup (from a word to the sentence or picture it came from)
  const backBtn = app.root.querySelector('.pback');
  let backFn = null;
  app.popup = {
    body,
    foot,
    close,
    get back() {
      return backFn;
    },
    set back(fn) {
      backFn = fn || null;
      backBtn.hidden = !backFn;
    },
    /** Goes back one step if there is one; true when it did. */
    goBack() {
      const fn = backFn;
      this.back = null;
      if (fn) fn();
      return !!fn;
    },
  };
  onAct(app.root.querySelector('.ptop'), {
    back: () => app.popup.goBack(),
    close,
    open: async () => {
      await app.lib.store.flush();
      app.platform.openApp('');
      close();
    },
    picture: () => pictureSheet(app, { popup: app.popup }),
  });
  app.root.querySelector('.popup-dim').addEventListener('click', close);

  if (!capture) {
    body.innerHTML = `<div class="empty">Select a word in any app, then pick <b>La Langua</b>.</div>`;
    foot.innerHTML = `<button class="btn block" data-act="x">Close</button>`;
    onAct(foot, { x: close });
    return;
  }
  if (capture.kind === 'image') {
    body.innerHTML = `<div class="empty">Reading the text in the picture…</div>`;
    readPicture(app, 'uri', capture.imagePath || '', app.popup).catch((e) => log.warn('ocr', errorText(e)));
    return;
  }
  const text = String(capture.text || '').trim().replace(/\s+/g, ' ');
  // circled on the screen: exactly what was circled, to check (the reader can misread a letter)
  if (capture.kind === 'screen') {
    showEditable(app, text, { context: String(capture.context || ''), source: 'screen', image: capture.image || '' });
    return;
  }
  const words = app.lang.words(text);
  // a sentence or more: tap the words you want; a word or a short phrase: straight to the card
  if (words.length > 4 || text.length > 48) showSentence(app, text, app.popup);
  else showEditable(app, text, { source: 'select' });
}

/**
 * The word card under a box with the text being looked up, to fix before adding: a letter the
 * screen reader got wrong, an extra word, a word cut off. Changing it looks it up again; Add
 * adds what the card shows (until the new text is looked up, the button is Look up instead).
 */
export function showEditable(app, text, { context = '', source = 'select', image = '' } = {}, popup = app.popup) {
  popup.body.innerHTML = `<div class="pedit">
      ${image ? `<img class="pcrop" src="${esc(image)}" alt="What you circled">` : ''}
      <input class="input" id="pq" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type the word or phrase" aria-label="Text to look up">
      ${context ? `<div class="pctx small muted">“${esc(context)}”</div><div class="pctx small" id="ctxnat" hidden></div>` : ''}
    </div><div id="pcard"></div>`;
  // the sentence it was in, as you'd say it (when Offline Translator is installed)
  if (context && app.lang.words(context).length > 1 && !seemsEnglish(app.lang, context)) fillTranslation(app, popup.body.querySelector('#ctxnat'), context);
  const input = popup.body.querySelector('#pq');
  input.value = text;
  const host = popup.body.querySelector('#pcard');
  const card = new WordCard(app, host, {
    mode: 'popup',
    context,
    source,
    actionsEl: popup.foot,
    onDone: (what) => {
      if (what === 'added') setTimeout(popup.close, 700);
      else if (!popup.goBack?.()) popup.close();
    },
  });
  let looked = '';
  const empty = () => {
    host.innerHTML = `<div class="empty">Type the word or phrase you saw.</div>`;
    popup.foot.innerHTML = `<button class="btn block" data-act="x">Close</button>`;
  };
  const look = () => {
    const t = input.value.trim().replace(/\s+/g, ' ');
    if (!t) {
      looked = '';
      empty();
      return;
    }
    if (t === looked && card.res) {
      card.render();
      return;
    }
    looked = t;
    card.load(t);
  };
  const later = debounce(look, 700);
  input.addEventListener('input', () => {
    // the card still shows the old text: Add would add that, so offer the new look-up instead
    popup.foot.innerHTML = `<button class="btn block primary" data-act="go">${icon('search')} Look up</button>`;
    later();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      input.blur();
      look();
    }
  });
  onAct(popup.foot, { go: () => look(), x: () => popup.close() });
  if (text) look();
  else {
    empty();
    setTimeout(() => input.focus(), 200);
  }
  return card;
}

/** The word card inside the popup. */
export function showCard(app, text, { context = '', source = 'select' } = {}, popup = app.popup) {
  const card = new WordCard(app, popup.body, {
    mode: 'popup',
    context,
    source,
    actionsEl: popup.foot,
    onDone: (what) => {
      if (what === 'added') setTimeout(popup.close, 700);
      else if (!popup.goBack?.()) popup.close();
    },
  });
  card.load(text);
  return card;
}

/**
 * A sentence: each word with its literal reading under it ("Tengo 5 años": I have · 5 · years),
 * the whole reading below; tap a word to look it up, or look up all of it to keep it.
 */
export function showSentence(app, text, popup = app.popup) {
  const plain = { tokens: tokenize(text).filter((t) => t.kind === 'word' || t.kind === 'num').map((t) => ({ ...t, gloss: '…' })) };
  popup.body.innerHTML = `<div class="card"><div class="small muted" style="margin-bottom:8px">Tap a word to look it up</div>
    <div id="il">${interlinear(plain)}</div><div class="literal" id="lit"></div><div class="literal natural" id="nat" hidden></div></div>
    <div class="small muted" style="padding:0 4px">${esc(text)}</div>`;
  popup.foot.innerHTML = `<div class="btns"><button class="btn" data-act="x">Close</button><button class="btn outline" data-act="phrase">Look up all of it</button></div>`;
  const back = () => showSentence(app, text, popup);
  const wire = () =>
    popup.body.querySelectorAll('.il').forEach((el, i) => {
      el.dataset.act = 'w';
      el.dataset.i = String(i);
    });
  wire();
  const words = tokenize(text).filter((t) => t.kind === 'word' || t.kind === 'num');
  (async () => {
    try {
      await app.dictReady;
      app.glossCache = app.glossCache || new Map();
      const own = (id) => app.lib.wordsForLemma(id, app.lang.fold)[0]?.meaning || '';
      const g = await literalGloss(app.dict, app.lang, text, { cache: app.glossCache, own });
      const il = popup.body.querySelector('#il');
      if (!il) return;
      il.innerHTML = interlinear(g);
      popup.body.querySelector('#lit').innerHTML = `<span class="muted">Literally:</span> ${esc(g.line)}`;
      wire();
      const english = seemsEnglish(app.lang, text, g);
      if (english) popup.body.querySelector('#lit').innerHTML = '';
      fillTranslation(app, popup.body.querySelector('#nat'), text, english ? { from: 'en', to: app.lang.code, label: `In ${app.lang.name}` } : {});
    } catch (e) {
      log.warn('gloss', errorText(e));
    }
  })();
  onAct(popup.body, {
    w: (el) => {
      const w = words[Number(el.dataset.i)];
      if (!w || w.kind !== 'word') return;
      popup.back = back;
      showCard(app, w.text, { context: text }, popup);
    },
  });
  onAct(popup.foot, {
    x: () => popup.close(),
    phrase: () => {
      popup.back = back;
      showCard(app, text, { context: text }, popup);
    },
  });
}

/**
 * Text found in a picture: the picture with each word outlined, and the lines below as words to
 * tap. In the popup it fills the sheet; in the app it opens as a page.
 */
export function showPicked(app, r, popup = null) {
  const render = (host, foot, onWord) => {
    const lines = new Map();
    for (const w of r.words) {
      const k = `${w.block ?? 0}:${w.line ?? 0}`;
      if (!lines.has(k)) lines.set(k, []);
      lines.get(k).push(w);
    }
    const boxes = r.image && r.width
      ? r.words
          .map((w, i) => `<button class="box" data-act="w" data-i="${i}" style="left:${(w.x / r.width) * 100}%;top:${(w.y / r.height) * 100}%;width:${(w.w / r.width) * 100}%;height:${(w.h / r.height) * 100}%" aria-label="${esc(w.text)}"></button>`)
          .join('')
      : '';
    host.innerHTML = `${r.image ? `<div class="ocr-image"><img src="${esc(r.image)}" alt="">${boxes}</div>` : ''}
      <div class="small muted" style="margin:10px 2px 6px">Tap a word</div>
      <div class="ocr-lines">${[...lines.values()]
        .map((ws) => `<div class="ln">${ws.map((w) => `<button class="chip" data-act="w" data-i="${r.words.indexOf(w)}">${esc(cleanOcr(w.text))}</button>`).join('')}</div>`)
        .join('')}</div>`;
    onAct(host, {
      w: (el) => {
        const w = r.words[Number(el.dataset.i)];
        const line = (lines.get(`${w.block ?? 0}:${w.line ?? 0}`) || []).map((x) => x.text).join(' ');
        onWord(cleanOcr(w.text), line);
      },
    });
    if (foot) {
      foot.innerHTML = `<button class="btn block" data-act="x">Close</button>`;
      onAct(foot, { x: () => popup.close() });
    }
  };
  if (popup) {
    const back = () => render(popup.body, popup.foot, onWord);
    const onWord = (word, line) => {
      popup.back = back;
      showCard(app, word, { context: line, source: 'picture' }, popup);
    };
    back();
    return;
  }
  app.page('Text in the picture', (view) => {
    render(view, null, async (word, line) => {
      const { openLookup } = await import('./lookup.js');
      openLookup(app, word, { context: line, source: 'picture' });
    });
  });
}

function cleanOcr(t) {
  return String(t || '').replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
}
