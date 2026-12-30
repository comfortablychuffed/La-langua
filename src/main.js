// SPDX-License-Identifier: GPL-3.0-only
//
// La Langua starts here: open the word store and the dictionary, then show either the app or,
// when started from another app's text menu or share sheet, the look-up popup.

import { platform } from 'platform:current';
import { Store, IdbBackend, MemoryBackend } from './core/store.js';
import { Library } from './core/library.js';
import { Dictionary } from './core/dict.js';
import { language } from './lang/index.js';
import { App } from './ui/app.js';
import { renderHome } from './ui/home.js';
import { renderLookupTab, openLookup } from './ui/lookup.js';
import { renderWordsTab, openWord, openList, importFiles } from './ui/words.js';
import { renderSettings, notificationsPage, backgroundPage } from './ui/settings.js';
import { runPractice } from './ui/practice.js';
import { openQuestion } from './ui/question.js';
import { drillSetup } from './ui/drill.js';
import { listenScreen } from './ui/listen.js';
import { renderPopup } from './ui/popup.js';
import { buildQueue, applyJournal, applyTexts, applyAsked, scheduleFrom, textWords } from './core/quiz.js';
import { completeWords } from './core/importer.js';
import { maybeBackup } from './ui/backup.js';
import { log, setLogSink, errorText } from './core/log.js';
import { debounce } from './ui/dom.js';

/* global __APP_VERSION__ */
const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

const screens = {
  home: renderHome,
  lookup: renderLookupTab,
  words: renderWordsTab,
  settings: renderSettings,
  practice: runPractice,
  drill: (app, opts) => drillSetup(app, opts),
  listen: (app, opts) => listenScreen(app, opts),
  notifications: notificationsPage,
  background: backgroundPage,
  word: openWord,
  list: openList,
  importFiles,
};

async function main() {
  setLogSink((line) => platform.logWrite(line));
  window.addEventListener('error', (e) => log.error('js', `${e.message} at ${e.filename}:${e.lineno}:${e.colno}`));
  window.addEventListener('unhandledrejection', (e) => log.error('js', `unhandled: ${errorText(e.reason)}`));

  let store;
  try {
    store = await Store.open(globalThis.indexedDB ? new IdbBackend(globalThis.indexedDB) : new MemoryBackend());
  } catch (e) {
    log.error('store', `Couldn't open the word store: ${errorText(e)}`);
    store = await Store.open(new MemoryBackend());
  }
  store.onError = (e) => log.error('store', `write failed: ${errorText(e)}`);
  const lib = new Library(store);
  const lang = language(lib.settings().lang);
  const dict = new Dictionary(lang, { all: (sql, args) => platform.dictAll(lang.code, sql, args) });
  const dictReady = platform.dictOpen(lang.code).catch((e) => {
    log.error('dict', `Couldn't open the dictionary: ${errorText(e)}`);
    throw e;
  });
  dictReady.catch(() => {});
  const app = new App({ platform, lib, dict, lang, version: VERSION, screens, dictReady });
  window.__app = app;

  // notification practice: answers in, fresh questions out; asked for while it's under way, it
  // runs once more, so the last change always counts
  let syncing = null;
  let more = false;
  app.syncQuiz = () => {
    more = true;
    if (syncing) return syncing;
    syncing = (async () => {
      while (more) {
        more = false;
        await syncQuiz(app);
      }
    })()
      .catch((e) => log.warn('quiz', `sync: ${errorText(e)}`))
      .finally(() => (syncing = null));
    return syncing;
  };
  app.wordTexts = (count, force) => wordTexts(app, count, force);
  const resync = debounce(() => app.syncQuiz(), 2500);
  store.on((ev) => {
    if (['words', 'cards', 'texts'].includes(ev.store) || (ev.store === 'kv' && ev.id === 'settings')) resync();
  });

  const launch = await platform.launchInfo().catch(() => ({}));
  if (launch && launch.popup) {
    log.info('app', `popup ${VERSION}: ${launch.capture ? launch.capture.kind : 'nothing'} captured`);
    renderPopup(app, launch.capture);
    platform.onCapture((c) => renderPopup(app, c));
    platform.onBack(() => {
      if (app.sheets.length) app.sheets[app.sheets.length - 1].close();
      else if (!app.popup?.goBack()) app.popup?.close();
    });
    return;
  }

  log.info('app', `started ${VERSION} on ${platform.name}`);
  app.start('home');
  route(app, launch?.route || location.hash.slice(1));

  platform.onBack(() => {
    if (!app.back()) platform.exitApp();
  });
  platform.onResume(async () => {
    try {
      await store.reload();
    } catch (e) {
      log.warn('store', errorText(e));
    }
    await app.syncQuiz();
    await checkStops(app);
    if (!app.pages.length) app.refresh();
    app.afterResume?.();
    await maybeBackup(app);
  });
  platform.onListen((st) => app.onListen?.(st));
  platform.onOpenWord((d) => route(app, d.route || (d.wordId ? `word:${d.wordId}` : '')));

  lib.emptyTrash();
  await app.syncQuiz();
  await checkStops(app);
  if (app.tabName === 'home' && !app.pages.length) app.refresh();
  await maybeBackup(app);
  await backfillFamilies(app);
  // words added from a code whose examples and forms were still to come
  if (lib.words().some((w) => w.bare)) {
    await app.dictReady;
    await completeWords(lib, dict, lang).catch((e) => log.warn('app', `filling in words: ${errorText(e)}`));
  }
}

/**
 * Opens what a notification or the popup asked for: quiz:<question> (reveal:<question> with its
 * answer showing), word:<id>, practice:<id>, lookup:<text>.
 */
function route(app, r) {
  if (!r) return;
  const [kind, ...rest] = r.split(':');
  const arg = rest.join(':');
  if ((kind === 'quiz' || kind === 'reveal') && arg) openQuestion(app, arg, { revealed: kind === 'reveal' });
  else if (kind === 'word' && app.lib.word(arg)) openWord(app, arg);
  else if (kind === 'practice' && app.lib.word(arg)) {
    const ids = app.lib.cards(arg).filter((c) => app.lib.enabledModes().includes(c.mode)).map((c) => c.id);
    runPractice(app, { cardIds: ids, title: 'Practice' });
  } else if (kind === 'lookup' && arg) openLookup(app, decodeURIComponent(arg));
  else if (kind === 'notifications') notificationsPage(app);
}

async function syncQuiz(app) {
  const { platform, lib, lang, dict } = app;
  // what was answered and tapped: saved here before the phone lets go of its copy
  const entries = await platform.quizJournal();
  if (entries.length) {
    const r = applyJournal(lib, entries);
    await lib.store.flush();
    await platform.quizAck(r.last);
    if (r.applied) log.info('quiz', `${r.applied} answers from notifications`);
  }
  const typed = await platform.quizTexts();
  if (typed.length) {
    const r = applyTexts(lib, lang, typed);
    await lib.store.flush();
    await platform.quizTextsAck(r.last);
    if (r.applied) log.info('quiz', `${r.applied} replies, typed answers and changes from notifications`);
  }
  const asked = await platform.quizAsked();
  if (asked.length) await platform.quizAskedAck(applyAsked(lib, asked).last);
  const s = lib.settings();
  let verbs = [];
  if (s.quiz.on && s.quiz.types.conj && s.drill.source === 'top') {
    try {
      await app.dictReady;
      verbs = (await dict.topVerbs(s.drill.top)).map((l) => ({ word: l.word, conj: l.conj, meaning: l.meaning }));
    } catch (e) {
      log.warn('quiz', errorText(e));
    }
  }
  // the queue is kept even with notification practice off: the home-screen widget asks from it
  const texts = await wordTexts(app);
  const items = buildQueue(lib, lang, { verbs, texts });
  const r = await platform.quizSync(items, scheduleFrom(s));
  app.quizItems = items; // for the preview in Settings
  app.nextQuiz = r?.nextAt || 0;
}

/**
 * Real sentences for the text-style messages: Map(wordId -> [{es, en, q}]) for the words whose
 * turn comes first (textWords), without the ones that have a prompt pack. Remembered while the
 * app runs. force: also with both styles off (Settings, "Try one now").
 */
async function wordTexts(app, count = 160, force = false) {
  const { lib, dict, lang } = app;
  const out = new Map();
  const st = lib.settings().quiz.styles || {};
  if (!force && !st.question && !st.comment) return out;
  app.textCache = app.textCache || new Map();
  try {
    await app.dictReady;
    const index = lib.promptIndex();
    const all = lib.practiceWords(lib.settings().quiz.list || 'all').filter((w) => w.lemmaId != null && !lib.promptsFor(w, lang.fold, index).length);
    const words = textWords(lib, all, { count });
    const need = words.map((w) => w.lemmaId).filter((id) => !app.textCache.has(id));
    if (need.length) {
      const found = await dict.texts(need);
      for (const id of need) app.textCache.set(id, found.get(id) || []);
    }
    for (const w of words) if (app.textCache.get(w.lemmaId).length) out.set(w.id, app.textCache.get(w.lemmaId));
  } catch (e) {
    log.warn('quiz', `texts: ${errorText(e)}`);
  }
  return out;
}

/** Word families for words kept before 0.3.0, so look-alikes can be spaced out. */
async function backfillFamilies(app) {
  const { lib, dict } = app;
  const need = lib.wordsNeedingFamily();
  if (!need.length) return;
  try {
    await app.dictReady;
    const fams = await dict.families(need.map((w) => w.lemmaId));
    for (const w of need) lib.setFamily(w.id, fams.get(w.lemmaId) || []);
    log.info('app', `word families for ${need.length} words`);
  } catch (e) {
    log.warn('app', `families: ${errorText(e)}`);
  }
}

/**
 * The kill notice: when Android (or the phone's battery manager) stopped the app since the
 * last look, so notification questions stopped until now.
 */
async function checkStops(app) {
  // only notification practice stops when Android stops the app; without it there's nothing to say
  if (!app.lib.settings().quiz.on) return;
  let b;
  try {
    b = await app.platform.background();
  } catch {
    return;
  }
  const seen = app.lib.store.kv('killSeen') || 0;
  const k = (b.exits || []).find((x) => x.stopped && x.at > seen);
  const missed = b.missedSince && b.missedSince > seen ? b.missedSince : 0;
  if (!k && !missed) return;
  const when = new Date(k ? k.at : missed).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  app.killNotice = {
    title: 'Android stopped La Langua',
    text: `${k ? `${when}: ${k.text}.` : `Notification questions stopped around ${when}.`} ${b.unrestricted ? 'Questions start again now that the app is open.' : 'Set the battery to Unrestricted so it doesn’t happen again.'}`,
  };
  log.warn('app', `kill notice: ${app.killNotice.text}`);
}

main().catch((e) => {
  log.error('app', `start failed: ${errorText(e)}`);
  document.getElementById('app').innerHTML = `<div style="padding:40px 20px;font:16px system-ui">La Langua couldn't start: ${String(e?.message || e)}</div>`;
});
