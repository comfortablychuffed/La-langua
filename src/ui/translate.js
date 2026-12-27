// SPDX-License-Identifier: GPL-3.0-only
//
// Natural translations of whole sentences, next to La Langua's own word-by-word reading, from
// Offline Translator: a separate open-source app that translates on the phone (Translator.java
// asks it). Without it, or switched off in Settings, nothing here shows. Only what you look up
// is handed over: a sentence or phrase, or a word the dictionary doesn't have, and the sentence
// a circled word was in. Your word list and practice never are.

import { esc, icon, onAct, switchRow } from './dom.js';
import { log, errorText } from '../core/log.js';

const FRESH = 20000; // how long a look at whether it's installed holds

async function status(app) {
  const t = app.translator;
  if (t && Date.now() - t.at < FRESH) return t;
  let s = { version: '', genuine: false };
  try {
    s = await app.platform.translatorStatus();
  } catch (e) {
    log.warn('translate', errorText(e));
  }
  app.translator = { ...s, at: Date.now() };
  return app.translator;
}

/** {text} or {error}; null when there's no translator to ask. */
export async function naturalTranslation(app, text, { from = app.lang.code, to = 'en' } = {}) {
  const t = String(text || '').trim();
  if (!t || !app.lib.settings().translate.on) return null;
  const s = await status(app);
  if (!s.version || !s.genuine) return null;
  app.translations = app.translations || new Map();
  const key = `${from}>${to}:${t}`;
  if (!app.translations.has(key)) {
    const p = app.platform.translate(t, from, to).catch((e) => ({ error: 'failed', message: errorText(e) }));
    app.translations.set(key, p);
    // a failure isn't remembered: the language may be downloaded in a minute
    p.then((r) => !r.text && app.translations.delete(key));
  }
  return app.translations.get(key);
}

/** Why there's no translation, for people. */
export function translationProblem(error) {
  return {
    language: 'Offline Translator doesn’t have Spanish yet. Open it and download Spanish.',
    silent: 'Offline Translator didn’t answer. Open it once, then try again.',
    fake: 'The Offline Translator on this phone isn’t the original, so it isn’t used.',
    missing: 'Offline Translator isn’t installed.',
  }[error] || 'Offline Translator couldn’t translate this.';
}

/**
 * Fills el with the natural translation of text ("In English: Did you pay the bill yet?"), or
 * hides it when there's no translator. Returns the translation, or ''.
 */
export async function fillTranslation(app, el, text, { from = app.lang.code, to = 'en', label = 'In English' } = {}) {
  if (!el) return '';
  el.hidden = true;
  const asked = naturalTranslation(app, text, { from, to });
  const quick = await Promise.race([asked, new Promise((r) => setTimeout(() => r('wait'), 250))]);
  const show = (html) => {
    el.innerHTML = html;
    el.hidden = false;
  };
  // the first one takes a moment (it loads the language)
  if (quick === 'wait') show(`<span class="muted">${esc(label)}: translating…</span>`);
  const r = await asked;
  if (!r) {
    el.hidden = true;
    return '';
  }
  if (r.text) {
    show(`<span class="muted">${esc(label)}:</span> ${esc(r.text)}`);
    return r.text;
  }
  show(`<span class="muted small">${esc(translationProblem(r.error))}</span>${r.error === 'language' ? ' <button class="btn sm" data-act="openTranslator">Open it</button>' : ''}`);
  if (!el.dataset.wired) {
    el.dataset.wired = '1';
    onAct(el, { openTranslator: () => app.platform.translatorOpen() });
  }
  return '';
}

// ---- its page in Settings -----------------------------------------------------------------------

const TRY = '¿Ya pagaste la cuenta?';

export function translatorPage(app) {
  app.page('Natural translations', (view, page) => {
    let s = null;
    let result = '';
    const draw = () => {
      const on = app.lib.settings().translate.on;
      if (!s) {
        view.innerHTML = '<div class="empty">Checking…</div>';
        return;
      }
      const state = !s.version
        ? ['warn', 'Not installed', 'It’s a separate app']
        : !s.genuine
          ? ['warn', 'Not the original app', 'An app is using its name, but it isn’t signed by its makers. La Langua won’t send it anything.']
          : ['check', `Installed (${esc(s.version)})`, 'Signed by its makers'];
      view.innerHTML = `<div class="card"><p style="margin:0">With <b>Offline Translator</b> on your phone, a sentence or phrase you look up also shows how you’d really say it in English, next to the word-by-word reading. An English phrase shows in Spanish.</p></div>
        <div class="list">
          <div class="set"><span style="color:var(--${state[0] === 'check' ? 'good' : 'warn'})">${icon(state[0])}</span><div class="grow"><div class="t">${state[1]}</div><div class="s">${state[2]}</div></div>${s.version && !s.genuine ? '' : `<button class="btn sm${s.version ? '' : ' primary'}" data-act="open">${s.version ? 'Open' : 'Get it'}</button>`}</div>
          ${switchRow({ id: 'translate.on', title: 'Show natural translations', sub: 'When Offline Translator is installed', on })}
        </div>
        ${s.genuine ? `<div class="card"><h3>Try it</h3><div class="row"><div class="grow">${esc(TRY)}</div><button class="btn sm primary" data-act="try" ${on ? '' : 'disabled'}>Translate</button></div>${result ? `<div class="literal">${result}</div>` : ''}</div>` : ''}
        ${s.version ? '' : `<div class="card"><h3>Setting it up</h3><ol class="small steps"><li>Tap <b>Get it</b>: its F-Droid page opens in your browser (f-droid.org, “Translator” by David Ventura). Install it from there or with the F-Droid app.</li><li>Open it and download <b>Spanish</b> (about 50 MB, once).</li><li>Come back here and tap <b>Translate</b>.</li></ol></div>`}
        <div class="card"><h3>${icon('shield', 'sm')} What it sees</h3><ul class="small steps">
          <li>Only text you look up that needs it: a sentence or phrase, a word the dictionary doesn’t have, or the sentence a circled word was in. Never your word list, practice or replies.</li>
          <li>La Langua hands the text over inside the phone and still has no internet permission.</li>
          <li>Offline Translator does have internet permission: it downloads its languages with it. Its makers say translating happens on the phone and nothing is sent; it’s open source, and La Langua only talks to the copy signed by them. If you’d rather not rely on that, leave this off.</li></ul></div>`;
    };
    const load = async () => {
      app.translator = null;
      s = await status(app);
      if (document.body.contains(view)) draw();
    };
    view.addEventListener('change', (e) => {
      if (e.target.dataset.key !== 'translate.on') return;
      app.lib.setSettings({ translate: { on: e.target.checked } });
      draw();
    });
    onAct(view, {
      open: async () => {
        const r = await app.platform.translatorOpen().catch(() => ({}));
        if (!r?.opened) app.toast('Nothing on this phone could open that');
      },
      try: async () => {
        result = '<span class="muted">Translating… (the first one takes a few seconds)</span>';
        draw();
        const r = await naturalTranslation(app, TRY);
        result = r?.text ? `<b>${esc(r.text)}</b>` : esc(translationProblem(r?.error));
        if (document.body.contains(view)) draw();
      },
    });
    page.refresh = load;
    draw();
    load();
    // back from installing it, or from downloading Spanish
    app.afterResume = () => document.body.contains(view) && load();
  });
}
