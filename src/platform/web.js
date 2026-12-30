// SPDX-License-Identifier: GPL-3.0-only
//
// The same features in a desktop browser, for building and testing the screens without a
// phone: the dictionary through sql.js, the browser's own voices, file pickers and downloads.
// Notifications and the popup are simulated (see the console). Not shipped in the Android app.

const state = {
  sql: null,
  dbs: new Map(),
  logs: [],
  listeners: { capture: [], listen: [], resume: [], back: [], openWord: [] },
  journal: [],
  texts: [],
  tried: null,
  done: [],
  queue: [],
  asked: [],
  forgot: [],
  sched: null,
  backup: { folder: '', files: [], error: '' },
  listen: { playing: false, index: 0, items: [] },
  capture: { bubble: true, volume: false, volumeKey: 'up' },
  picture: '',
  translations: {},
};

async function loadSql() {
  if (state.sql) return state.sql;
  if (!globalThis.initSqlJs) {
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'sql-wasm.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('sql.js is missing (dev build only)'));
      document.head.appendChild(s);
    });
  }
  state.sql = await globalThis.initSqlJs({ locateFile: (f) => f });
  return state.sql;
}

function params() {
  return new URLSearchParams(location.search);
}

export const platform = {
  native: false,
  name: 'web',

  async dictOpen(lang) {
    if (state.dbs.has(lang)) return { ready: true };
    const SQL = await loadSql();
    const res = await fetch(`dict/${lang}.db`);
    if (!res.ok) throw new Error(`No dictionary file for ${lang}`);
    state.dbs.set(lang, new SQL.Database(new Uint8Array(await res.arrayBuffer())));
    return { ready: true };
  },
  async dictAll(lang, sql, args = []) {
    if (!state.dbs.has(lang)) await this.dictOpen(lang);
    const db = state.dbs.get(lang);
    const st = db.prepare(sql);
    try {
      st.bind(args.map((a) => (a === undefined ? null : a)));
      const out = [];
      while (st.step()) out.push(st.getAsObject());
      return out;
    } finally {
      st.free();
    }
  },

  async speak(text, { lang = 'es', rate = 1 } = {}) {
    if (!text || !globalThis.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const want = lang === 'en' ? ['en-US', 'en'] : ['es-MX', 'es-US', 'es-419', 'es-ES', 'es'];
    const voices = speechSynthesis.getVoices();
    u.voice = want.map((w) => voices.find((v) => v.lang.replace('_', '-').startsWith(w))).find(Boolean) || null;
    u.lang = u.voice?.lang || (lang === 'en' ? 'en-US' : 'es-MX');
    u.rate = rate;
    await new Promise((resolve) => {
      u.onend = resolve;
      u.onerror = resolve;
      speechSynthesis.speak(u);
      setTimeout(resolve, 8000);
    });
  },
  async stopSpeaking() {
    globalThis.speechSynthesis?.cancel();
  },
  async ttsInfo() {
    const v = globalThis.speechSynthesis?.getVoices?.() || [];
    const es = v.find((x) => x.lang.startsWith('es'));
    return { ok: !!es, voice: es ? `${es.name} (${es.lang})` : '', engine: 'browser' };
  },
  async ttsInstall() {},

  async quizSync(items, schedule) {
    state.queue = items;
    state.sched = schedule;
    console.info('[web] notification queue', items.length, schedule);
    return { nextAt: 0 };
  },
  async quizAsked() {
    return state.asked.slice();
  },
  async quizAskedAck(upTo) {
    state.asked = state.asked.filter((e) => e.seq > upTo);
  },
  async quizForget(word) {
    state.forgot.push(word);
  },
  async quizJournal() {
    return state.journal.slice();
  },
  async quizAck(upTo) {
    state.journal = state.journal.filter((e) => e.seq > upTo);
  },
  async quizStatus() {
    const imp = params().get('importance');
    return { permission: 'granted', nextAt: 0, lastPostedAt: 0, posted: 0, queue: state.queue.length, importance: imp ? Number(imp) : 4, widgets: 0, recent: [], soon: [] };
  },
  async quizTest() {
    console.info('[web] a test notification:', state.queue[0]);
    return { posted: !!state.queue[0] };
  },
  async quizTry(item) {
    state.tried = item;
    console.info('[web] try:', item);
    return { posted: !!item };
  },
  async quizItem(key) {
    if (state.tried?.key === key) return state.tried;
    return state.queue.find((x) => x.key === key) || null;
  },
  async quizDone(key) {
    state.done.push(key);
  },
  async quizTexts() {
    return (state.texts || []).slice();
  },
  async quizTextsAck(upTo) {
    state.texts = (state.texts || []).filter((e) => e.seq > upTo);
  },
  async openQuizChannelSettings() {},
  async requestNotifications() {
    return { granted: true };
  },

  async listenStart(items, opts) {
    state.listen = { playing: true, index: 0, items, opts };
    const run = async () => {
      while (state.listen.playing && state.listen.index < state.listen.items.length) {
        const it = state.listen.items[state.listen.index];
        emit('listen', { playing: true, index: state.listen.index, total: items.length, title: it.title, sub: it.sub });
        for (const s of it.segments) {
          if (!state.listen.playing) return;
          await platform.speak(s.text, { lang: s.lang, rate: opts?.rate || 1 });
          await new Promise((r) => setTimeout(r, s.pause));
        }
        state.listen.index++;
        if (state.listen.index >= items.length && opts?.loop) state.listen.index = 0;
      }
      state.listen.playing = false;
      emit('listen', { playing: false, index: state.listen.index, total: items.length, done: true });
    };
    run();
    return { ok: true };
  },
  async listenControl(action) {
    if (action === 'stop' || action === 'pause') {
      state.listen.playing = false;
      speechSynthesis?.cancel();
    } else if (action === 'next') state.listen.index++;
    else if (action === 'prev') state.listen.index = Math.max(0, state.listen.index - 1);
    else if (action === 'resume' && !state.listen.playing) this.listenStart(state.listen.items.slice(state.listen.index), state.listen.opts);
    emit('listen', { playing: state.listen.playing, index: state.listen.index, total: state.listen.items.length });
    return { ok: true };
  },
  async listenState() {
    return { playing: state.listen.playing, index: state.listen.index, total: state.listen.items.length };
  },
  onListen(fn) {
    state.listeners.listen.push(fn);
  },

  async ocr() {
    const files = await pick('image/*', false);
    if (!files.length) return { cancelled: true };
    // no text recognition in the browser: offer the file name's words for testing
    const url = URL.createObjectURL(new Blob([files[0].bytes]));
    const sample = params().get('ocr') || 'Se me olvidó que el partido era hoy';
    let x = 10;
    const words = sample.split(' ').map((t, i) => {
      const w = { text: t, x, y: 40, w: t.length * 18, h: 30, line: 0, block: 0 };
      x += t.length * 18 + 12;
      return { ...w, i };
    });
    return { image: url, width: Math.max(600, x + 10), height: 120, words, text: sample };
  },

  /** Tests put a picture's address in state.picture; else a file picker. */
  async takePicture() {
    if (state.picture) return { url: state.picture, path: '' };
    const files = await pick('image/*', false);
    return files.length ? { url: URL.createObjectURL(new Blob([files[0].bytes])), path: '' } : null;
  },
  async dropPicture() {},

  // ?translator=on|language|fake: as if Offline Translator were installed
  async translatorStatus() {
    const t = params().get('translator');
    return { version: t ? '0.9.0' : '', genuine: !!t && t !== 'fake' };
  },
  async translate(text, from, to) {
    const t = params().get('translator');
    await new Promise((r) => setTimeout(r, 60));
    if (!t) return { error: 'missing' };
    if (t !== 'on') return { error: t };
    return { text: state.translations[text] || `[${from}→${to}] ${text}` };
  },
  async translatorOpen() {
    console.info('[web] Offline Translator');
    return { opened: true };
  },

  async pickFiles({ mimes = ['*/*'], multiple = true } = {}) {
    return pick(mimes.join(','), multiple);
  },
  async saveFile({ name, mime = 'text/plain', text }) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name;
    a.click();
    return { saved: true, name };
  },
  async shareFile(opts) {
    return this.saveFile(opts);
  },

  // the automatic backup: kept in memory, to look at in tests
  async backupInfo() {
    return { folder: state.backup.folder, ok: !!state.backup.folder && !state.backup.error, files: state.backup.files.length };
  },
  async backupFolder() {
    state.backup = { folder: 'Documents/La Langua', files: [], error: '' };
    return { folder: state.backup.folder };
  },
  async backupWrite({ name, text, keep }) {
    if (state.backup.error) return { error: state.backup.error };
    state.backup.files.push({ name, text });
    while (state.backup.files.length > keep) state.backup.files.shift();
    return { ok: true };
  },
  async backupOff() {
    state.backup.folder = '';
  },

  async clipboard() {
    return navigator.clipboard?.readText ? navigator.clipboard.readText() : '';
  },

  async launchInfo() {
    const p = params();
    const text = p.get('text');
    // ?popup&screen=techo&context=...: as if circled on the screen
    if (p.has('screen')) return { popup: true, capture: { kind: 'screen', text: p.get('screen'), context: p.get('context') || '' } };
    return { popup: p.has('popup'), capture: text ? { kind: 'text', text } : p.has('image') ? { kind: 'image' } : null };
  },
  onCapture(fn) {
    state.listeners.capture.push(fn);
  },
  onOpenWord(fn) {
    state.listeners.openWord.push(fn);
  },
  async closePopup() {
    console.info('[web] popup closed');
    document.body.dataset.popupClosed = '1';
  },
  async openApp(route = '') {
    location.href = `${location.pathname}#${route}`;
  },

  // Circle to look up is Android only; ?capture=on|off shows its settings page as on a phone
  async captureStatus() {
    const c = params().get('capture');
    return { supported: !!c, on: c === 'on', running: c === 'on', ...state.capture };
  },
  async captureSet(opts) {
    state.capture = { ...state.capture, ...opts };
  },
  async captureOpenSettings() {
    console.info('[web] accessibility settings');
  },

  async background() {
    return { unrestricted: true, unusedPause: false, canFixUnused: false, notifications: true, lastExit: null, kills: [] };
  },
  async allowBackground() {},
  async openNotificationSettings() {},
  async openUnusedSettings() {},
  async openAppSettings() {},

  logWrite(line) {
    state.logs.push({ n: state.logs.length + 1, t: line.at || Date.now(), text: `${line.level.toUpperCase()} [${line.area}] ${line.text}` });
    if (state.logs.length > 500) state.logs.shift();
  },
  async logRead() {
    return state.logs.slice();
  },
  async logClear() {
    state.logs = [];
  },
  async deviceInfo() {
    return { platform: 'web', userAgent: navigator.userAgent };
  },

  onResume(fn) {
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && fn());
  },
  onPause(fn) {
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && fn());
  },
  onBack(fn) {
    state.listeners.back.push(fn);
    window.addEventListener('keydown', (e) => e.key === 'Escape' && fn({ canGoBack: true }));
  },
  exitApp() {},
};

function emit(name, data) {
  for (const fn of state.listeners[name] || []) fn(data);
}

function pick(accept, multiple) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = async () => {
      const out = [];
      for (const f of input.files) out.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      resolve(out);
    };
    input.click();
  });
}

// for tests driving the screens: simulate answers given in notifications
globalThis.__lalangua = { state, emit };
