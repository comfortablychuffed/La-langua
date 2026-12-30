// SPDX-License-Identifier: GPL-3.0-only
//
// Home: what's due, one button to practice, the other ways to practice, notification practice
// at a glance (and a warning when Android shows it silently), what's new after an update, how
// many of the most used words you know, words that need a reminder, words you keep looking up,
// and a warning when Android stopped the app or the automatic backup didn't work.

import { esc, icon, onAct } from './dom.js';
import { wordRow } from './parts.js';
import { buildSession } from '../core/practice.js';
import { clock, everyText, plural } from '../core/util.js';
import { coverage } from '../core/coverage.js';
import { topWords, coveragePage } from './coverage.js';
import { hookSheet } from './practice.js';
import { backupNotice, backupOn, backupPage, pickBackupFolder } from './backup.js';

export function renderHome(app, view) {
  const lib = app.lib;
  const t = lib.totals();
  const day = lib.day();
  const streak = lib.streak();
  const s = lib.settings();
  const acc = day.reviewed ? Math.round((day.right / day.reviewed) * 100) : 0;
  const newToday = Math.min(t.fresh, lib.newLeftToday());
  const nothing = !t.due && !newToday;
  const hero = t.words
    ? `<div class="hero"><div class="label">${nothing ? 'All caught up' : 'Ready to practice'}</div>
        <div class="big">${nothing ? '¡Bien!' : `${t.due} due${newToday ? ` · ${newToday} new` : ''}`}</div>
        <div class="stats"><span>${icon('check', 'sm')} ${day.reviewed} today${day.reviewed ? ` · ${acc}%` : ''}</span><span>${icon('flame', 'sm')} ${plural(streak, 'day')}</span><span>${icon('book', 'sm')} ${plural(t.words, 'word')}</span></div>
        <button class="btn" data-act="${nothing ? 'ahead' : 'practice'}">${icon('play', 'sm')} ${nothing ? 'Practice ahead' : 'Practice'}</button></div>`
    : `<div class="card"><h2>Welcome to La Langua</h2>
        <p class="muted" style="margin-top:0">Keep the words you meet, then practice them, even right in your notifications.</p>
        <div class="list" style="box-shadow:none;border:1px solid var(--line)">
          <div class="item"><span class="ic">${icon('search', 'sm')}</span><div class="grow"><div class="t">Look words up from any app</div><div class="s">Select a word (in Translate, news, posts), then pick <b>La Langua</b> in the menu.</div></div></div>
          <button class="item" data-act="import"><span class="ic">${icon('upload', 'sm')}</span><div class="grow"><div class="t">Bring in your word lists</div><div class="s">CSV files or a zip of decks; each file becomes a list.</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
          <button class="item" data-act="notif"><span class="ic">${icon('bell', 'sm')}</span><div class="grow"><div class="t">Practice in notifications</div><div class="s">A question every couple of hours, answered right there.</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
        </div></div>`;
  const next = app.nextQuiz > Date.now() ? app.nextQuiz : 0; // from the phone, once it's told the questions
  const notif = s.quiz.on
    ? `<button class="item" data-act="notif"><span class="ic">${icon('bell', 'sm')}</span><div class="grow"><div class="t">Notification practice is on</div><div class="s">${s.quiz.pausedUntil > Date.now() ? `Paused until ${new Date(s.quiz.pausedUntil).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : `Every ${s.quiz.everyMin === 60 ? 'hour' : everyText(s.quiz.everyMin)}, ${clock(s.quiz.startMin)}–${clock(s.quiz.endMin)}${next ? ` · next about ${new Date(next).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}`}</div></div><span class="chev">${icon('chev', 'sm')}</span></button>`
    : t.words
      ? `<button class="item" data-act="notif"><span class="ic">${icon('bell', 'sm')}</span><div class="grow"><div class="t">Practice in notifications</div><div class="s">Off. Turn on for a question every couple of hours.</div></div><span class="chev">${icon('chev', 'sm')}</span></button>`
      : '';
  const keepLooking = lib
    .recentLookups(200)
    .filter((r) => r.count >= 3 && !r.added && r.lemmaId != null && !lib.wordsForLemma(r.lemmaId).length)
    .slice(0, 4);
  const recent = lib.words().slice(0, 5);
  const hooks = lib.wordsNeedingHooks();
  view.innerHTML = `<header class="big"><h1>La <span>Langua</span></h1><span class="pill accent">${esc(app.lang.nativeName)}</span></header>
    ${killNotice(app)}
    ${backupNotice(app)}
    ${newsNotice(app)}
    ${studyNotice(app)}
    ${hero}
    <div class="tiles">
      <button class="tile" data-act="lookup"><span class="ic">${icon('search')}</span><span class="t">Look up</span><span class="s">Type, paste or a picture</span></button>
      <button class="tile" data-act="listen"><span class="ic">${icon('headphones')}</span><span class="t">Listen</span><span class="s">Hands free, screen off</span></button>
      <button class="tile" data-act="drill"><span class="ic">${icon('pen')}</span><span class="t">Conjugate</span><span class="s">Tenses and persons you pick</span></button>
      <button class="tile" data-act="ear"><span class="ic">${icon('ear')}</span><span class="t">By ear</span><span class="s">Hear it, know it</span></button>
      <button class="tile" data-act="write"><span class="ic">${icon('keyboard')}</span><span class="t">Dictation</span><span class="s">Hear it, type it</span></button>
      <button class="tile" data-act="coverage"><span class="ic">${icon('chart')}</span><span class="t">Coverage</span><span class="s" id="covtile">Of the most used words</span></button>
    </div>
    ${notif ? `<div class="list" id="notifrow">${notif}</div>` : ''}
    ${hooks.length ? `<div class="notice info">${icon('bulb')}<div class="grow"><b>${plural(hooks.length, 'word keeps', 'words keep')} slipping</b><div class="small">A reminder of your own helps: ${esc(hooks.slice(0, 3).map((w) => w.text).join(', '))}${hooks.length > 3 ? '…' : ''}</div><div class="btns"><button class="btn sm primary" data-act="hook" data-id="${esc(hooks[0].id)}">Write one</button></div></div></div>` : ''}
    ${keepLooking.length ? `<div class="section-title">You keep looking these up</div><div class="list">${keepLooking.map((r) => `<button class="item" data-act="look" data-text="${esc(r.text)}"><div class="grow"><div class="t">${esc(r.lemma || r.text)}</div><div class="s ellipsis">${esc(r.meaning || '')}</div></div><span class="pill warn">${r.count}×</span></button>`).join('')}</div>` : ''}
    ${recent.length ? `<div class="section-title">Recently added</div><div class="list">${recent.map((w) => wordRow(lib, w)).join('')}</div>` : ''}`;
  onAct(view, {
    practice: () => startSession(app, { kind: 'mixed' }),
    ahead: () => startSession(app, { kind: 'all' }),
    lookup: () => app.tab('lookup'),
    listen: () => app.screens.listen(app),
    drill: () => app.screens.drill(app),
    ear: () => {
      const ids = buildSession(lib, { kind: 'ear' });
      if (!ids.length) return app.toast('Add some words first');
      app.screens.practice(app, { cardIds: ids, title: 'By ear' });
    },
    write: () => {
      const ids = buildSession(lib, { kind: 'write' });
      if (!ids.length) return app.toast('Add some words first');
      app.screens.practice(app, { cardIds: ids, title: 'Dictation' });
    },
    coverage: () => coveragePage(app),
    hook: (el) => hookSheet(app, el.dataset.id, () => app.refresh()),
    notif: () => app.screens.notifications(app),
    import: () => app.screens.importFiles(app),
    look: async (el) => (await import('./lookup.js')).openLookup(app, el.dataset.text),
    word: (el) => app.screens.word(app, el.dataset.id),
    newsOk: () => {
      lib.store.delete('kv', 'newsNotice');
      app.refresh();
    },
    newsNotif: () => {
      lib.store.delete('kv', 'newsNotice');
      app.screens.notifications(app);
    },
    newsBackup: () => {
      lib.store.delete('kv', 'newsNotice');
      backupPage(app);
    },
    backupFix: async () => {
      await pickBackupFolder(app);
      app.refresh();
    },
    studyOk: () => {
      lib.store.delete('kv', 'studyNotice');
      app.refresh();
    },
    studySee: () => {
      lib.store.delete('kv', 'studyNotice');
      app.tab('settings');
    },
    studyBack: () => {
      const n = lib.store.kv('studyNotice');
      if (n?.before) lib.setSettings(n.before);
      lib.store.delete('kv', 'studyNotice');
      app.refresh();
      app.toast('Your old settings are back');
    },
    killFix: () => app.screens.background(app),
    killOk: () => {
      app.killNotice = null;
      app.platform.background().catch(() => {});
      app.lib.store.kv('killSeen', Date.now());
      app.refresh();
    },
  });
  fillHome(app, view);
}

/** Filled in once the dictionary answers: the coverage tile, and a silent-notification warning. */
async function fillHome(app, view) {
  try {
    const top = await topWords(app);
    const c = coverage(app.lib, app.lang, top, { tiers: [1000] });
    const el = view.querySelector('#covtile');
    if (el && c.tiers[0]) el.textContent = `${Math.round((c.tiers[0].known / c.tiers[0].n) * 100)}% of the top 1,000`;
  } catch {
    // the tile keeps its words
  }
  const s = app.lib.settings();
  if (!s.quiz.on || !s.quiz.sound) return;
  try {
    const st = await app.platform.quizStatus();
    const row = view.querySelector('#notifrow .s');
    if (row && st.importance >= 0 && st.importance < 3) row.innerHTML = `<span style="color:var(--warn)">${icon('warn', 'sm')} Android shows them silently: tap to fix</span>`;
  } catch {
    // no status: nothing to say
  }
}

export function startSession(app, { kind = 'mixed', listId = 'all', title = 'Practice' } = {}) {
  const ids = buildSession(app.lib, { kind, listId });
  if (!ids.length) {
    app.toast(app.lib.words().length ? 'Nothing to practice right now' : 'Add some words first');
    return;
  }
  app.screens.practice(app, { cardIds: ids, title });
}

/** After updating to 0.5.0: what's new, with the two things to set up. */
function newsNotice(app) {
  if (!app.lib.store.kv('newsNotice')) return '';
  const on = app.lib.settings().quiz.on;
  return `<div class="notice info">${icon('sparkle')}<div class="grow"><b>New in this version</b><div class="small"><ul class="small steps" style="margin:4px 0 0">
      <li>Notifications bring many more different words. You can tune how many, how often, and more.</li>
      <li>After an answer: <b>Another</b>, <b>Rest</b> or <b>Remove</b>.</li>
      <li>All your words in one QR code: Words → <b>Share all my words</b>.</li>
      ${backupOn(app) ? '' : '<li>Automatic backup: your words are only on this phone until you pick a folder for it.</li>'}</ul></div>
    <div class="btns">${backupOn(app) ? '' : '<button class="btn sm primary" data-act="newsBackup">Set up backup</button>'}${on ? '<button class="btn sm" data-act="newsNotif">Notification settings</button>' : ''}<button class="btn sm" data-act="newsOk">OK</button></div></div></div>`;
}

/** After updating to 0.4.0: the study settings start from new defaults; what that changed. */
function studyNotice(app) {
  const n = app.lib.store.kv('studyNotice');
  if (!n?.before) return '';
  const s = app.lib.settings();
  const b = n.before;
  const lines = [];
  if (b.newPerDay !== s.newPerDay) lines.push(`New cards a day: ${b.newPerDay} → ${s.newPerDay}`);
  if (b.dayOne !== s.dayOne) lines.push(`Right answers on day one: ${b.dayOne} → ${s.dayOne}`);
  if (!b.nextMorning && s.nextMorning) lines.push('Next-morning check: on');
  if (!b.modes?.ear && s.modes.ear) lines.push('By ear cards: on');
  if (!b.modes?.meaning || !b.modes?.say) lines.push('Meaning and Say it cards: on');
  if (b.retention !== s.retention) lines.push(`Remember: ${Math.round(b.retention * 100)}% → ${Math.round(s.retention * 100)}%`);
  if (!b.typeSay) lines.push('Typed “Say it” answers: on');
  if (!b.spaceAlike) lines.push('Look-alikes spaced out: on');
  if (!lines.length) return '';
  return `<div class="notice info">${icon('sparkle')}<div class="grow"><b>New study settings</b><div class="small">${lines.map(esc).join('<br>')}</div>
    <div class="btns"><button class="btn sm primary" data-act="studyOk">OK</button><button class="btn sm" data-act="studySee">See them</button><button class="btn sm" data-act="studyBack">Undo</button></div></div></div>`;
}

/** The warning when Android or the phone's battery manager stopped the app. */
function killNotice(app) {
  const k = app.killNotice;
  if (!k) return '';
  return `<div class="notice warn">${icon('warn')}<div class="grow"><b>${esc(k.title)}</b><div class="small">${esc(k.text)}</div>
    <div class="btns"><button class="btn sm" data-act="killOk">OK</button><button class="btn sm primary" data-act="killFix">Fix it</button></div></div></div>`;
}
