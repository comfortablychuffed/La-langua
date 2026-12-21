// SPDX-License-Identifier: GPL-3.0-only
//
// The app's frame: the four tabs (Home, Look up, Words, Settings), pages that slide over them,
// bottom sheets, dialogs and short messages. Screens live in their own files and get this
// object (app) to reach the word library, the dictionary and the phone.

import { icon, esc, onAct } from './dom.js';
import { log, errorText } from '../core/log.js';

const TABS = [
  ['home', 'Home', 'home'],
  ['lookup', 'Look up', 'search'],
  ['words', 'Words', 'book'],
  ['settings', 'Settings', 'gear'],
];

export class App {
  /** ctx: {platform, lib, dict, lang, version, screens} */
  constructor(ctx) {
    Object.assign(this, ctx);
    this.root = document.getElementById('app');
    this.pages = [];
    this.tabName = 'home';
    this.sheets = [];
  }

  start(tab = 'home') {
    this.root.innerHTML = `<div class="view" id="tabview"></div><nav class="tabs">${TABS.map(
      ([id, label, ic]) => `<button data-tab="${id}">${icon(ic)}<span>${label}</span></button>`,
    ).join('')}</nav>`;
    this.root.querySelector('nav.tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) this.tab(b.dataset.tab);
    });
    this.tab(tab);
  }

  /** Shows a tab (closing pages over it). */
  tab(name, params = {}) {
    while (this.pages.length) this.popPage(true);
    this.tabName = name;
    for (const b of this.root.querySelectorAll('nav.tabs button')) b.classList.toggle('on', b.dataset.tab === name);
    // a fresh element each time, so the last screen's listeners go with it
    const old = this.root.querySelector('#tabview');
    const view = old.cloneNode(false);
    old.replaceWith(view);
    this.safe(() => this.screens[name](this, view, params), `tab ${name}`);
  }

  /** Re-draws what's on screen (after the data changed). */
  refresh() {
    if (this.pages.length) {
      const p = this.pages[this.pages.length - 1];
      if (p.refresh) this.safe(() => p.refresh(), 'refresh page');
    } else this.tab(this.tabName);
  }

  /**
   * Opens a page over the tabs. render(view, page) fills it; returns the page:
   * {el, view, setTitle, close}. opts: {title, actions: true (room for a bottom bar), menu}.
   */
  page(title, render, opts = {}) {
    const el = document.createElement('div');
    el.className = `page${opts.actions ? ' with-actions' : ''}`;
    el.innerHTML = `<div class="topbar"><button class="iconbtn" data-act="back" aria-label="Back">${icon(opts.closeIcon ? 'x' : 'back')}</button><h1>${esc(title)}</h1><span class="tb-extra"></span></div><div class="view"></div>`;
    document.body.appendChild(el);
    const page = {
      el,
      view: el.querySelector('.view'),
      extra: el.querySelector('.tb-extra'),
      setTitle: (t) => (el.querySelector('h1').textContent = t),
      close: () => this.popPage(),
      onClose: opts.onClose || null,
      refresh: null,
    };
    el.querySelector('[data-act="back"]').addEventListener('click', () => this.back());
    this.pages.push(page);
    this.safe(() => render(page.view, page), `page ${title}`);
    return page;
  }

  popPage(silent = false) {
    const p = this.pages.pop();
    if (!p) return;
    if (p.onClose) {
      try {
        p.onClose();
      } catch (e) {
        log.warn('ui', errorText(e));
      }
    }
    p.el.remove();
    if (!silent && !this.pages.length) this.tab(this.tabName);
    else if (!silent) this.refresh();
  }

  /** The back button: closes a sheet, then a page, then leaves the app from Home. */
  back() {
    if (this.sheets.length) {
      this.sheets[this.sheets.length - 1].close();
      return true;
    }
    if (this.pages.length) {
      this.popPage();
      return true;
    }
    if (this.tabName !== 'home') {
      this.tab('home');
      return true;
    }
    return false;
  }

  /** A bottom sheet. render(el, close) fills it. Returns {el, close}. */
  sheet(title, render) {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    wrap.innerHTML = `<div class="sheet"><div class="grab"></div>${title ? `<h2>${esc(title)}</h2>` : ''}<div class="sheet-body"></div></div>`;
    document.body.appendChild(wrap);
    let closed = false;
    const s = {
      el: wrap.querySelector('.sheet-body'),
      close: () => {
        if (closed) return;
        closed = true;
        wrap.remove();
        this.sheets = this.sheets.filter((x) => x !== s);
        if (s.onClose) s.onClose();
      },
      onClose: null,
    };
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) s.close();
    });
    this.sheets.push(s);
    this.safe(() => render(s.el, s.close, s), `sheet ${title}`);
    return s;
  }

  /** Yes/no question. Resolves true or false. */
  confirm(text, { yes = 'OK', no = 'Cancel', danger = false } = {}) {
    return new Promise((resolve) => {
      const s = this.sheet('', (el, close) => {
        el.innerHTML = `<p style="font-size:17px;margin:4px 0 16px">${esc(text)}</p><div class="btns"><button class="btn" data-act="no">${esc(no)}</button><button class="btn ${danger ? 'bad' : 'primary'}" data-act="yes">${esc(yes)}</button></div>`;
        onAct(el, {
          no: () => close(),
          yes: () => {
            s.onClose = null;
            close();
            resolve(true);
          },
        });
      });
      s.onClose = () => resolve(false);
    });
  }

  /** Asks for a line of text. Resolves the text, or null if cancelled. */
  ask(title, { value = '', placeholder = '', ok = 'Save', multiline = false } = {}) {
    return new Promise((resolve) => {
      const s = this.sheet(title, (el, close) => {
        el.innerHTML = `${multiline ? `<textarea class="input" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input class="input" value="${esc(value)}" placeholder="${esc(placeholder)}">`}
          <div class="btns" style="margin-top:14px"><button class="btn" data-act="no">Cancel</button><button class="btn primary" data-act="yes">${esc(ok)}</button></div>`;
        const input = el.querySelector('input,textarea');
        setTimeout(() => input.focus(), 50);
        const done = () => {
          s.onClose = null;
          close();
          resolve(input.value.trim());
        };
        input.addEventListener('keydown', (e) => e.key === 'Enter' && !multiline && done());
        onAct(el, { no: () => close(), yes: done });
      });
      s.onClose = () => resolve(null);
    });
  }

  /** A short message at the bottom. opts.action: a button on it (Undo) running opts.onAction. */
  toast(text, ms = 2200, { action = '', onAction = null } = {}) {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = document.createElement('div');
    t.className = `toast${action ? ' with-action' : ''}`;
    const span = document.createElement('span');
    span.textContent = text;
    t.appendChild(span);
    if (action) {
      const b = document.createElement('button');
      b.textContent = action;
      b.addEventListener('click', () => {
        t.remove();
        onAction?.();
      });
      t.appendChild(b);
    }
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  /** Runs a screen function; an error shows a message and goes to the log instead of a blank screen. */
  safe(fn, where = '') {
    try {
      const r = fn();
      if (r && typeof r.catch === 'function') r.catch((e) => this.fail(e, where));
      return r;
    } catch (e) {
      this.fail(e, where);
      return null;
    }
  }

  fail(e, where) {
    log.error('ui', `${where}: ${errorText(e)}`);
    this.toast(`Something went wrong (${where}). It's in the log.`, 3500);
  }

  speak(text, lang = 'es') {
    if (!text) return Promise.resolve();
    const rate = this.lib.settings().voice.rate;
    return this.platform.speak(text, { lang, rate }).catch((e) => log.warn('voice', errorText(e)));
  }
}
