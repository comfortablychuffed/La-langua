// SPDX-License-Identifier: GPL-3.0-only
//
// Settings: practice (new cards a day, the first day, how well to remember, typing, dictation,
// look-alikes; they start at what studies recommend), notification practice (how often, how
// many different words, how many texts, each with a recommended choice and a preview of what
// they come to; styles, try one now, Android's silent setting), your replies and prompt packs,
// the home-screen widget, the voice, natural translations, Circle to look up (the bubble and the
// volume button), staying on in the background (battery settings, and why Android last stopped
// the app), your data (import, export, backup by hand or by itself, removed words), the log, and
// about (version, dictionary, credits, privacy).

import { esc, icon, onAct, switchRow } from './dom.js';
import { SMART, STUDY_DEFAULTS, QUIZ_DEFAULTS, recommendedNewWords, questionsPerDay } from '../core/library.js';
import { MODE_LABEL, RETENTIONS } from '../core/srs.js';
import { scheduleFrom, sampleItem, textShare } from '../core/quiz.js';
import { preview } from '../core/order.js';
import { makeBackup } from '../core/backup.js';
import { clock, everyText, fileStamp, parseEvery, plural } from '../core/util.js';
import { log, errorText } from '../core/log.js';
import { importFiles, exportCsv } from './words.js';
import { linkWords } from '../core/importer.js';
import { translatorPage } from './translate.js';
import { repliesPage, packsPage } from './messages.js';
import { backupPage, backupState } from './backup.js';
import { removedPage } from './rest.js';

export function renderSettings(app, view) {
  const lib = app.lib;
  const s = lib.settings();
  view.innerHTML = `<header class="big"><h1>Settings</h1></header>
    <div class="list">
      <button class="item" data-act="notif"><span class="ic">${icon('bell', 'sm')}</span><div class="grow"><div class="t">Notification practice</div><div class="s">${s.quiz.on ? `On · every ${esc(everyText(s.quiz.everyMin))}` : 'Off'}</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
      <button class="item" data-act="replies"><span class="ic">${icon('chat', 'sm')}</span><div class="grow"><div class="t">Your replies</div><div class="s">${plural(lib.replies().length, 'reply', 'replies')} to text-style messages</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
      <button class="item" data-act="packs"><span class="ic">${icon('file', 'sm')}</span><div class="grow"><div class="t">Prompt packs</div><div class="s">Messages written for your words</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
      <button class="item" data-act="widget"><span class="ic">${icon('widget', 'sm')}</span><div class="grow"><div class="t">Home-screen widget</div><div class="s">A card to flip without opening the app</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
      <button class="item" data-act="capture"><span class="ic">${icon('lasso', 'sm')}</span><div class="grow"><div class="t">Circle to look up</div><div class="s">Circle a word in any app: a bubble or a volume button</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
      <button class="item" data-act="translator"><span class="ic">${icon('translate', 'sm')}</span><div class="grow"><div class="t">Natural translations</div><div class="s">Of sentences, with the Offline Translator app</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
      <button class="item" data-act="voice"><span class="ic">${icon('speaker', 'sm')}</span><div class="grow"><div class="t">Voice</div><div class="s">Speed ${s.voice.rate.toFixed(2)}×</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
      <button class="item" data-act="background"><span class="ic">${icon('battery', 'sm')}</span><div class="grow"><div class="t">Staying on</div><div class="s">Battery settings, and when Android stopped the app</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
    </div>
    <div class="section-title">Practice</div>
    <div class="list">
      <div class="set"><div class="grow"><div class="t">New cards a day</div><div class="s">A word has a card for each way of practicing it below, so ${plural(s.newPerDay, 'card')} is about ${esc(newWordsText(lib))}. Each new card means about ten reviews later on.</div></div>${pick('newPerDay', s.newPerDay, [0, 3, 5, 8, 10, 15, 20, 30, 50])}</div>
      <div class="set"><div class="grow"><div class="t">Right answers on day one</div><div class="s">A new card comes back the same day until it’s been right this often. Notifications have their own number.</div></div>${pick('dayOne', s.dayOne, [1, 2, 3, 4, 5])}</div>
      ${switchRow({ id: 'nextMorning', title: 'Next-morning check', sub: 'A new card comes back the next morning, then gets spaced out', on: s.nextMorning })}
      <div class="set"><div class="grow"><div class="t">Cards per session</div></div><select class="inline" data-key="sessionSize">${[10, 20, 30, 50, 100].map((n) => `<option ${s.sessionSize === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="set"><div class="grow"><div class="t">Remember</div><div class="s">A word comes back when the chance you'd remember it falls to this. Higher: more reviews.</div></div><select class="inline" data-key="retention">${RETENTIONS.map((r) => `<option value="${r}" ${s.retention === r ? 'selected' : ''}>${Math.round(r * 100)}%</option>`).join('')}</select></div>
      ${['meaning', 'say', 'ear', 'write'].map((m) => switchRow({ id: `modes.${m}`, title: MODE_LABEL[m], sub: { meaning: 'See the Spanish, know the meaning', say: 'See the meaning, say the Spanish', ear: 'Hear it, know the meaning', write: 'Hear it, type it' }[m], on: s.modes[m] })).join('')}
      ${switchRow({ id: 'typeSay', title: 'Type “Say it” answers', sub: 'Checked as you go; a missing accent still counts', on: s.typeSay })}
      ${switchRow({ id: 'needArticle', title: 'Nouns with el or la', sub: 'Typing la cuenta, not cuenta, practices the gender too', on: s.needArticle })}
      ${switchRow({ id: 'dictation.sentences', title: 'Dictation: the whole example', sub: 'Hear the word’s example sentence, not just the word', on: s.dictation.sentences })}
      ${switchRow({ id: 'spaceAlike', title: 'Space out look-alikes', sub: 'A new word waits while one it’s easy to mix up with is still being learned', on: s.spaceAlike })}
      ${switchRow({ id: 'voice.autoPlay', title: 'Read cards aloud', sub: 'Say the Spanish when a card shows', on: s.voice.autoPlay })}
      <button class="item" data-act="recommended" ${lib.isStudyDefaults() ? 'disabled' : ''}><span class="ic">${icon('sparkle', 'sm')}</span><div class="grow"><div class="t">Recommended settings</div><div class="s">${lib.isStudyDefaults() ? 'In use: what studies of learning words point to' : 'You’ve changed some. Tap to put them back.'}</div></div></button>
    </div>
    <div class="section-title">Conjugation</div>
    <div class="list">
      ${switchRow({ id: 'persons.vos', title: 'Show vos', sub: 'Argentina, Uruguay, Central America (to recognize)', on: s.persons.vos })}
      ${switchRow({ id: 'persons.vosotros', title: 'Show vosotros', sub: 'Spain (to recognize)', on: s.persons.vosotros })}
    </div>
    <div class="section-title">Your words</div>
    <div class="list">
      <button class="item" data-act="import"><span class="ic">${icon('upload', 'sm')}</span><div class="grow"><div class="t">Import</div><div class="s">CSV files, a zip of decks, or a backup</div></div></button>
      <button class="item" data-act="exportAll"><span class="ic">${icon('download', 'sm')}</span><div class="grow"><div class="t">Export all words (CSV)</div></div></button>
      <button class="item" data-act="autoBackup"><span class="ic">${icon('shield', 'sm')}</span><div class="grow"><div class="t">Automatic backup</div><div class="s">${backupState(app)}</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
      <button class="item" data-act="backup"><span class="ic">${icon('file', 'sm')}</span><div class="grow"><div class="t">Back up everything now</div><div class="s">Words, progress, lists and settings in one file</div></div></button>
      <button class="item" data-act="removed"><span class="ic">${icon('trash', 'sm')}</span><div class="grow"><div class="t">Removed words</div><div class="s">${lib.trash().length ? `${plural(lib.trash().length, 'word')}, kept for 30 days` : 'None'}</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
      <button class="item" data-act="link"><span class="ic">${icon('link', 'sm')}</span><div class="grow"><div class="t">Link words to the dictionary</div><div class="s">Adds examples and forms to imported words</div></div></button>
    </div>
    <div class="section-title">Help</div>
    <div class="list">
      <button class="item" data-act="log"><span class="ic">${icon('file', 'sm')}</span><div class="grow"><div class="t">Log</div><div class="s">What the app did, for reporting a problem</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
      <button class="item" data-act="about"><span class="ic">${icon('info', 'sm')}</span><div class="grow"><div class="t">About</div><div class="s">Version ${esc(app.version)}</div></div><span class="chev">${icon('chev', 'sm')}</span></button>
    </div>`;
  view.addEventListener('change', (e) => {
    const k = e.target.dataset.key;
    if (!k) return;
    const v = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
    lib.setSettings(nest(k, v));
    if (k.startsWith('modes.') || ['newPerDay', 'dayOne', 'nextMorning', 'needArticle', 'spaceAlike'].includes(k)) app.syncQuiz?.();
    // the lines that depend on it, without losing the place on the page
    if (k.startsWith('modes.') || k in STUDY_DEFAULTS) redraw();
  });
  const redraw = () => {
    const at = view.scrollTop;
    app.tab('settings');
    const now = document.querySelector('#tabview');
    if (now) now.scrollTop = at;
  };
  onAct(view, {
    notif: () => notificationsPage(app),
    replies: () => repliesPage(app),
    packs: () => packsPage(app),
    widget: () => widgetPage(app),
    capture: () => capturePage(app),
    translator: () => translatorPage(app),
    recommended: () => {
      const before = lib.settings();
      lib.useStudyDefaults();
      app.syncQuiz?.();
      redraw();
      app.toast('Recommended settings are back', 5000, {
        action: 'Undo',
        onAction: () => {
          lib.setSettings(Object.fromEntries(Object.keys(STUDY_DEFAULTS).map((k) => [k, before[k]])));
          app.syncQuiz?.();
          if (app.tabName === 'settings' && !app.pages.length) redraw();
        },
      });
    },
    voice: () => voicePage(app),
    background: () => backgroundPage(app),
    import: () => importFiles(app),
    exportAll: () => exportCsv(app, lib.words(), 'all words'),
    backup: () => saveBackup(app),
    autoBackup: () => backupPage(app),
    removed: () => removedPage(app),
    link: async () => {
      app.toast('Linking…');
      await app.dictReady;
      const r = await linkWords(lib, app.dict, app.lang, { words: lib.words().map((w) => ({ ...w, linkTried: false })) });
      app.toast(`${r.linked} of ${r.tried} words linked`);
    },
    log: () => logPage(app),
    about: () => aboutPage(app),
  });
}

/** A number to pick; one that isn't in the list (from an older version) stays there. */
function pick(key, value, list) {
  const all = list.includes(value) ? list : [...list, value].sort((a, b) => a - b);
  return `<select class="inline" data-key="${key}">${all.map((n) => `<option ${value === n ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
}

/** "2 new words": what the day's new cards come to, with the ways of practicing that are on. */
function newWordsText(lib) {
  const s = lib.settings();
  const n = s.newPerDay / lib.enabledModes().length;
  if (!n) return 'no new words';
  if (n < 1) return 'one new word every few days';
  const r = Math.round(n * 2) / 2;
  return r === 1 ? 'one new word a day' : `${Number.isInteger(r) ? r : `${Math.floor(r)} or ${Math.ceil(r)}`} new words a day`;
}

function nest(path, value) {
  const keys = path.split('.');
  const out = {};
  let o = out;
  keys.forEach((k, i) => {
    if (i === keys.length - 1) o[k] = value;
    else o = o[k] = {};
  });
  return out;
}

// ---- notification practice -------------------------------------------------------------------

const EVERY = [15, 30, 60, 90, 120, 180, 240, 360];
/** What the recommended choice is marked with. */
const REC = '★';

/** A choice from [value, words]; the recommended one is marked, one that isn't listed is added. */
function choose(key, value, list, recommended) {
  const all = list.some(([v]) => v === value) ? list : [...list, [value, String(value)]].sort((a, b) => a[0] - b[0]);
  return `<select class="inline" data-key="${key}"${typeof value === 'string' ? ' data-str="1"' : ''}>${all.map(([v, t]) => `<option value="${esc(String(v))}" ${v === value ? 'selected' : ''}>${esc(t)}${v === recommended ? ` ${REC}` : ''}</option>`).join('')}</select>`;
}
const nums = (list, zero = '0') => list.map((n) => [n, n ? String(n) : zero]);

export function notificationsPage(app) {
  const lib = app.lib;
  app.page('Notification practice', (view, page) => {
    let status = null;
    let ahead = null; // what the next days bring, with these settings
    // What the phone says comes a moment after a change, and fills in just these two places: the
    // rest stays as it is, so a menu that's open or a tap under way isn't lost.
    const topHtml = () => {
      const q = lib.settings().quiz;
      const next = app.nextQuiz || status?.nextAt || 0;
      const paused = q.pausedUntil > Date.now();
      const silent = q.on && q.sound && status && status.importance >= 0 && status.importance < 3;
      return `${status && status.permission === 'denied' ? `<div class="notice warn" style="margin-top:10px">${icon('warn')}<div class="grow small">Notifications are off for La Langua in Android's settings.<div class="btns"><button class="btn sm" data-act="perm">Turn them on</button></div></div></div>` : ''}
          ${silent ? `<div class="notice warn" style="margin-top:10px">${icon('warn')}<div class="grow small">Android shows these silently (under <b>Silent</b>): no sound, no pop-up. Set <b>Practice questions</b> to <b>Default</b> or <b>Alerting</b> to change it.<div class="btns"><button class="btn sm" data-act="channel">Open the setting</button></div></div></div>` : ''}
          ${q.on ? `<div class="small muted" style="margin-top:8px">${paused ? `Paused until ${esc(new Date(q.pausedUntil).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}` : next > Date.now() ? `Next one about ${esc(new Date(next).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}` : ''}</div>` : ''}
          <div class="ahead" aria-live="polite">${aheadText(ahead)}</div>`;
    };
    const footHtml = () => (status ? `<p class="small muted" style="margin-top:12px">${status.queue != null ? `${plural(status.queue, 'question')} ready. ` : ''}${status.lastPostedAt ? `Last one ${esc(new Date(status.lastPostedAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}.` : ''}</p>` : '');
    const draw = () => {
      const s = lib.settings();
      const q = s.quiz;
      const lists = [...['all', 'due', 'struggling', 'new'].map((id) => ({ id, name: SMART[id] })), ...lib.lists()];
      const hours = [];
      for (let m = 0; m < 24 * 60; m += 30) hours.push(m);
      const days = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
      const paused = q.pausedUntil > Date.now();
      const st = q.styles || {};
      const share = textShare(q);
      const texts = st.question || st.comment;
      const row = (title, sub, control) => `<div class="set"><div class="grow"><div class="t">${title}</div><div class="s">${sub}</div></div>${control}</div>`;
      view.innerHTML = `
        <div class="card"><p style="margin:0 0 10px">Practice arrives in your notifications, answered right there: flip a card (<b>What does “pagar” mean?</b> Reveal, then Got it or Missed), type the Spanish into it, or reply to a text that uses one of your words. No need to open the app.</p>
          <label class="row"><span class="grow t">Send me questions</span><span class="switch"><input type="checkbox" data-key="quiz.on" ${q.on ? 'checked' : ''}><span></span></span></label>
          <div id="q-top">${topHtml()}</div>
        </div>
        <div class="card ${q.on ? '' : 'faint'}"><h3>How often</h3><div class="chips">${[...new Set([...EVERY, q.everyMin])].sort((x, y) => x - y).map((m) => `<button class="chip${q.everyMin === m ? ' on' : ''}" data-act="every" data-m="${m}">${esc(everyText(m))}${m === QUIZ_DEFAULTS.everyMin ? ` ${REC}` : ''}</button>`).join('')}<button class="chip" data-act="everyOther">Other…</button></div>
          <div class="small muted" style="margin-top:6px">About that often, never exactly on the hour. ${REC} marks what’s recommended, here and below.</div>
          <h3>Between</h3><div class="row"><select class="input" data-key="quiz.startMin">${hours.map((m) => `<option value="${m}" ${q.startMin === m ? 'selected' : ''}>${clock(m)}</option>`).join('')}</select><span>and</span><select class="input" data-key="quiz.endMin">${hours.map((m) => `<option value="${m}" ${q.endMin === m ? 'selected' : ''}>${clock(m)}</option>`).join('')}</select></div>
          <h3>Days</h3><div class="chips">${days.map((d, i) => `<button class="chip${q.days[i] ? ' on' : ''}" data-act="day" data-i="${i}" style="width:40px;justify-content:center">${d}</button>`).join('')}</div>
        </div>
        <div class="section-title">What comes up</div>
        <div class="list ${q.on ? '' : 'faint'}">
          ${row('New words a day', `At most. Each one brings about ten reviews later on. Practice in the app has its own number.${pileUp(lib, q)}`, choose('quiz.newWords', lib.quizNewWords(), nums([0, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20]), recommendedNewWords(q)))}
          ${row('Other words before a repeat', 'After a word comes up, this many others go first (as many as there are, if you have fewer)', choose('quiz.gap', q.gap, nums([0, 3, 5, 8, 12, 16, 20, 30], 'Off'), QUIZ_DEFAULTS.gap))}
          ${row('A missed word comes back after', 'This many other words', choose('quiz.missGap', q.missGap, nums([2, 3, 4, 6, 8, 12]), QUIZ_DEFAULTS.missGap))}
          ${row('Right answers on the first day', `A new word comes back the same day until it’s been right this often. In the app it’s ${s.dayOne}.`, choose('quiz.dayOne', q.dayOne, nums([1, 2, 3, 4, 5]), QUIZ_DEFAULTS.dayOne))}
          ${row('Texts', texts ? (share >= 100 && q.textShare < 100 ? 'All of them, with both kinds of card off below' : 'How many are texts to reply to, instead of cards') : 'Off below: turn on Question and answer, or Comment and response', texts ? choose('quiz.textShare', q.textShare, [[0, 'None'], [25, '1 in 4'], [33, '1 in 3'], [50, 'Half'], [75, '3 in 4'], [100, 'All']], QUIZ_DEFAULTS.textShare) : '')}
          ${texts ? row('Words in the texts', 'Also the ones you haven’t started yet, or only started ones', choose('quiz.textWords', q.textWords, [['all', 'All my words'], ['started', 'Only started']], QUIZ_DEFAULTS.textWords)) : ''}
          ${row('Unanswered questions that wait', 'When this many are waiting, a new one replaces the oldest', choose('quiz.keep', q.keep, nums([1, 2, 3, 4, 5]), QUIZ_DEFAULTS.keep))}
          <button class="item" data-act="recommended" ${lib.isQuizDefaults() ? 'disabled' : ''}><span class="ic">${icon('sparkle', 'sm')}</span><div class="grow"><div class="t">Recommended settings</div><div class="s">${lib.isQuizDefaults() ? 'You’re using them all' : `You’ve changed some. Tap to go back to the ones marked ${REC}.`}</div></div></button>
        </div>
        <div class="card ${q.on ? '' : 'faint'}"><h3 style="margin-top:0">Words from</h3><select class="input" data-key="quiz.list" data-str="1">${lists.map((l) => `<option value="${esc(l.id)}" ${q.list === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
          <h3>Questions</h3><div class="chips">${[['meaning', 'What does it mean?'], ['say', 'How do you say…?'], ['ear', 'By ear'], ['conj', 'Conjugation']].map(([k, t]) => `<button class="chip${q.types[k] ? ' on' : ''}" data-act="type" data-k="${k}">${t}</button>`).join('')}</div>
          <div class="small muted" style="margin-top:6px">Conjugation questions use the tenses and persons picked in Conjugate.</div>
          <h3>How they come</h3><div class="chips">${STYLES.map(([k, t]) => `<button class="chip${st[k] ? ' on' : ''}" data-act="style" data-k="${k}">${t}</button>`).join('')}</div>
          <ul class="small muted steps">
            <li><b>Card flip</b>: Reveal, then Got it or Missed.</li>
            <li><b>Type the Spanish</b>: “How do you say…?” with an answer box, checked right away.</li>
            <li><b>Question and answer</b>, <b>Comment and response</b>: a text that uses one of your words. Reply in Spanish; replies aren’t graded, they’re kept in <b>Your replies</b>. If it reads oddly, tap <b>Weird</b> and it won’t come again.</li>
            <li>After an answer: <b>Another</b> brings the next question right away, <b>Rest</b> and <b>Remove</b> are for a word you’d rather not see.</li>
            <li>Tapping a notification opens its question here, and it stays until you answer.</li></ul>
          <h3>Try one now</h3><div class="chips">${TRY.map(([k, t]) => `<button class="chip" data-act="try" data-k="${k}">${icon('bell', 'sm')} ${t}</button>`).join('')}</div>
        </div>
        <div class="list">
          ${switchRow({ id: 'quiz.sound', title: 'Sound', sub: 'Off: they arrive silently', on: q.sound })}
          ${switchRow({ id: 'quiz.speakOnReveal', title: 'Read the answer aloud', sub: 'When you tap Reveal, or type an answer', on: q.speakOnReveal })}
          ${switchRow({ id: 'quiz.showMeaning', title: 'Meaning with conjugation questions', sub: 'Off: the verb’s meaning shows only after Reveal', on: q.showMeaning })}
        </div>
        <div class="card"><h3 style="margin-top:0">Pause</h3><div class="chips"><button class="chip" data-act="pause" data-h="1">1 hour</button><button class="chip" data-act="pause" data-h="3">3 hours</button><button class="chip" data-act="pause" data-h="tomorrow">Until tomorrow</button>${paused ? '<button class="chip on" data-act="resume">Resume now</button>' : ''}</div></div>
        <div class="btns"><button class="btn" data-act="test">${icon('bell', 'sm')} Send one now</button><button class="btn" data-act="sys">Android settings</button></div>
        <div id="q-foot">${footHtml()}</div>`;
    };
    const refreshStatus = async () => {
      try {
        status = await app.platform.quizStatus();
      } catch (e) {
        log.warn('quiz', errorText(e));
      }
      if (!app.quizItems) await app.syncQuiz();
      // the same rules the phone follows, over the questions it has now
      ahead = app.quizItems ? preview(app.quizItems, scheduleFrom(lib.settings()), { recent: status?.recent || [], soon: status?.soon || [] }) : null;
      if (!document.body.contains(view)) return;
      view.querySelector('#q-top').innerHTML = topHtml();
      view.querySelector('#q-foot').innerHTML = footHtml();
    };
    page.refresh = draw;
    draw();
    refreshStatus();
    // back from Android's settings: the channel may make a sound now
    app.afterResume = () => document.body.contains(view) && refreshStatus();
    const set = async (patch) => {
      lib.setSettings({ quiz: patch });
      draw();
      await app.syncQuiz();
      await refreshStatus();
    };
    view.addEventListener('change', async (e) => {
      const k = e.target.dataset.key;
      if (!k) return;
      let v = e.target.type === 'checkbox' ? e.target.checked : e.target.dataset.str ? e.target.value : Number(e.target.value);
      if (k === 'quiz.on' && v) {
        const r = await app.platform.requestNotifications().catch(() => ({ granted: false }));
        if (!r.granted) {
          app.toast('Allow notifications for La Langua first');
          e.target.checked = false;
          return;
        }
      }
      // the recommended number of new words follows how often questions come
      if (k === 'quiz.newWords' && v === recommendedNewWords(lib.settings().quiz)) v = 'auto';
      await set(nest(k, v).quiz);
    });
    onAct(view, {
      every: (el) => set({ everyMin: Number(el.dataset.m) }),
      everyOther: async () => {
        const t = await app.ask('How often?', { placeholder: 'Such as 45 min, 2 h or 1:30' });
        if (t === null) return;
        const m = parseEvery(t);
        if (!m || m < 15 || m > 720) return app.toast('From 15 minutes to 12 hours, such as 45 min or 2 h', 3500);
        set({ everyMin: m });
      },
      recommended: () => {
        const before = lib.settings().quiz;
        const back = Object.fromEntries(Object.keys(QUIZ_DEFAULTS).map((k) => [k, before[k]]));
        set(QUIZ_DEFAULTS);
        app.toast('Recommended settings are back', 5000, {
          action: 'Undo',
          onAction: () => {
            if (document.body.contains(view)) return set(back);
            lib.setSettings({ quiz: back });
            app.syncQuiz();
          },
        });
      },
      day: (el) => {
        const d = lib.settings().quiz.days.slice();
        d[Number(el.dataset.i)] = !d[Number(el.dataset.i)];
        set({ days: d });
      },
      type: (el) => {
        const t = { ...lib.settings().quiz.types };
        t[el.dataset.k] = !t[el.dataset.k];
        if (!Object.values(t).some(Boolean)) return app.toast('Keep at least one kind of question');
        set({ types: t });
      },
      style: (el) => {
        const t = { ...lib.settings().quiz.styles };
        t[el.dataset.k] = !t[el.dataset.k];
        if (!Object.values(t).some(Boolean)) return app.toast('Keep at least one way');
        set({ styles: t });
      },
      try: async (el) => {
        const r = await app.platform.requestNotifications().catch(() => ({ granted: false }));
        if (!r.granted) return app.toast('Allow notifications for La Langua first');
        const item = sampleItem(lib, app.lang, el.dataset.k, { texts: await app.wordTexts(160, true) });
        if (!item) return app.toast('Add some words first');
        const res = await app.platform.quizTry(item).catch((e) => ({ error: e.message }));
        if (res?.error) app.toast(res.error);
        else app.toast(res?.posted ? 'Sent. Check your notifications.' : 'Android didn’t show it: check the notification settings');
      },
      channel: () => app.platform.openQuizChannelSettings(),
      pause: (el) => {
        let until;
        if (el.dataset.h === 'tomorrow') {
          const d = new Date();
          d.setDate(d.getDate() + 1);
          d.setHours(Math.floor(lib.settings().quiz.startMin / 60), lib.settings().quiz.startMin % 60, 0, 0);
          until = d.getTime();
        } else until = Date.now() + Number(el.dataset.h) * 3600000;
        set({ pausedUntil: until });
        app.toast('Paused');
      },
      resume: () => set({ pausedUntil: 0 }),
      test: async () => {
        await app.syncQuiz();
        const r = await app.platform.quizTest().catch((e) => ({ error: e.message }));
        if (r?.error) app.toast(r.error);
        else if (r && r.posted === false) app.toast('No words to ask about yet');
        else app.toast('Sent. Check your notifications.');
        refreshStatus();
      },
      sys: () => app.platform.openNotificationSettings(),
      perm: () => app.platform.openNotificationSettings(),
    });
  });
}

/** "Next 2 days: about 14 questions, 13 different words, 5 of them texts." */
function aheadText(a) {
  if (!a) return '<span class="muted">Working out what this brings…</span>';
  if (!a.asked) return '<span class="muted">No questions in the next 2 days with these settings.</span>';
  return `${icon('sparkle', 'sm')}<span>The next ${a.days} days: about <b>${plural(a.asked, 'question')}</b> with <b>${plural(a.words, 'different word')}</b>${a.texts ? `, ${a.texts} of them as texts` : ''}.</span>`;
}

/** A word of warning when more reviews wait than a few days of questions hold. */
function pileUp(lib, q) {
  const modes = ['meaning', 'say', 'ear'].filter((m) => q.types[m]);
  const waiting = lib.dueCards({ listId: q.list || 'all', modes }).length;
  const perDay = questionsPerDay(q) * (1 - textShare(q) / 100);
  if (!q.on || waiting < 10 || waiting <= 4 * perDay) return '';
  return `<div style="color:var(--warn);margin-top:4px">${plural(waiting, 'review')} are waiting. Fewer new words, or questions more often, let you catch up.</div>`;
}

const STYLES = [
  ['flip', 'Card flip'],
  ['type', 'Type the Spanish'],
  ['question', 'Question and answer'],
  ['comment', 'Comment and response'],
];
const TRY = [
  ['flip', 'Card'],
  ['type', 'Typed'],
  ['question', 'Question'],
  ['comment', 'Comment'],
];

// ---- the home-screen widget -----------------------------------------------------------------------

function widgetPage(app) {
  app.page('Home-screen widget', (view) => {
    view.innerHTML = `<div class="card"><p style="margin:0">A practice card on your home screen: the question, then <b>Reveal</b>, then <b>Got it</b> or <b>Missed</b>, without opening the app. It asks from the same questions as notification practice (words from the list picked there), so it works with notifications on or off.</p></div>
      <div class="card"><h3>Adding it</h3><ol class="small steps"><li>Touch and hold an empty spot on your home screen.</li><li>Tap <b>Widgets</b>, find <b>La Langua</b>, and drag <b>La Langua practice</b> where you want it.</li><li>Resize it by holding it and dragging its edges.</li></ol>
        <p class="small muted">New questions come each time the app opens. “Say it” questions there are said out loud or in your head, not typed.</p></div>`;
  });
}

// ---- voice -----------------------------------------------------------------------------------------

function voicePage(app) {
  const lib = app.lib;
  app.page('Voice', (view, page) => {
    let info = null;
    const draw = () => {
      const s = lib.settings();
      view.innerHTML = `<div class="card"><h3>Speed: ${s.voice.rate.toFixed(2)}×</h3><input type="range" min="0.5" max="1.3" step="0.05" value="${s.voice.rate}" data-key="rate">
        <div class="btns" style="margin-top:12px"><button class="btn" data-act="test">${icon('speaker', 'sm')} Try it</button></div></div>
        <div class="card"><h3>Spanish voice</h3>${info ? (info.ok ? `<p style="margin:0">${esc(info.voice || 'Ready')}</p>${info.offline === false ? '<p class="small muted">This voice may need the internet. Download the Spanish (Mexico or United States) voice in Android’s text-to-speech settings to use it offline.</p>' : ''}` : `<p style="margin:0">No Spanish voice found.</p>`) : '<p class="muted" style="margin:0">Checking…</p>'}
          <p class="small muted">Android reads aloud with its text-to-speech voices (usually Google's). Mexican Spanish is used when it's there.</p>
          <button class="btn sm" data-act="install">Voice settings</button></div>`;
    };
    page.refresh = draw;
    draw();
    app.platform
      .ttsInfo('es')
      .then((i) => {
        info = i;
        draw();
      })
      .catch((e) => log.warn('voice', errorText(e)));
    view.addEventListener('change', (e) => {
      if (e.target.dataset.key === 'rate') {
        lib.setSettings({ voice: { rate: Number(e.target.value) } });
        draw();
        app.syncQuiz?.();
      }
    });
    onAct(view, {
      test: () => app.speak('Pagué la cuenta y nos fuimos a casa.'),
      install: () => app.platform.ttsInstall(),
    });
  });
}

// ---- Circle to look up ---------------------------------------------------------------------------

/**
 * Circle to look up: Android's accessibility switch for La Langua's capture service (with the
 * way around Android's "Restricted setting" block for apps installed from an APK), the bubble,
 * the volume button, and plainly what the service can and can't see.
 */
export function capturePage(app) {
  app.page('Circle to look up', (view, page) => {
    let st = null;
    const draw = () => {
      if (!st) {
        view.innerHTML = '<div class="empty">Checking…</div>';
        return;
      }
      if (!st.supported) {
        view.innerHTML = `<div class="card"><p style="margin:0">Circle to look up needs Android 11 or later. On this phone, take a screenshot and share it to La Langua, or use the camera button on the Look up tab.</p></div>`;
        return;
      }
      const ok = st.on;
      view.innerHTML = `<div class="card"><p style="margin:0">Circle a word in any app (Reddit, Instagram, a paused show) even where you can't select text. Tap the bubble or hold a volume button: the screen freezes. Circle, underline or tap the words; La Langua opens with them in a box you can fix, and <b>Add</b>.</p></div>
        <div class="list">
          <div class="set"><span style="color:${ok ? 'var(--good)' : 'var(--warn)'}">${icon(ok ? 'check' : 'warn')}</span><div class="grow"><div class="t">Screen capture service</div><div class="s">${ok ? (st.running ? 'On' : 'On (starting…)') : 'Off: turn it on in Android’s accessibility settings'}</div></div>${ok ? '' : '<button class="btn sm primary" data-act="turnOn">Turn on</button>'}</div>
        </div>
        ${ok ? '' : `<div class="card"><h3>Turning it on</h3><ol class="small steps">
          <li>Tap <b>Turn on</b>. In Accessibility, open <b>La Langua: Circle to look up</b> (it may be under <b>Installed apps</b> or <b>Downloaded apps</b>) and switch it on.</li>
          <li>If Android says <b>Restricted setting</b> (it does for apps installed from an APK): come back here, tap <b>App info</b>, then <b>⋮</b> at the top right, <b>Allow restricted settings</b>, and confirm. Then try step 1 again.</li>
          <li>Android warns that the app could see your screen. Here’s what it does with that: <b>What it can see</b>, below.</li></ol>
          <div class="btns"><button class="btn sm" data-act="appInfo">App info</button><button class="btn sm primary" data-act="turnOn">Turn on</button></div></div>`}
        <div class="list">
          ${switchRow({ id: 'bubble', title: 'Floating bubble', sub: 'Over other apps. Drag it where you like; tap it to circle.', on: st.bubble })}
          ${switchRow({ id: 'volume', title: 'Hold a volume button', sub: 'Hold for half a second. A quick press still changes the volume.', on: st.volume })}
          <div class="set"><div class="grow"><div class="t">Which button</div></div><select class="inline" data-cap="volumeKey" ${st.volume ? '' : 'disabled'}><option value="up" ${st.volumeKey !== 'down' ? 'selected' : ''}>Volume up</option><option value="down" ${st.volumeKey === 'down' ? 'selected' : ''}>Volume down</option></select></div>
        </div>
        <div class="card"><h3>${icon('shield', 'sm')} What it can see</h3><ul class="small steps">
          <li>The screen, once, when you tap the bubble or hold the button. Never at any other time: it asks Android for no screen content and no events, so it can’t read or follow what you do in apps.</li>
          <li>The picture is read on the phone and let go when the popup opens. A small crop of what you circled is kept for the popup and deleted within minutes.</li>
          <li>La Langua has no internet permission. Nothing it sees, and nothing in your word list, can be sent anywhere.</li>
          <li>With <b>Hold a volume button</b> on, Android passes button presses through it so it can tell when you hold that button; it ignores every other button and keeps nothing. Off, it gets no button presses at all.</li>
          <li>Apps that block screenshots (most streaming video, banking) show up black: use a photo of the screen instead.</li></ul></div>`;
      view.querySelectorAll('[data-key]').forEach((el) => (el.dataset.cap = el.dataset.key));
    };
    const load = async () => {
      try {
        st = await app.platform.captureStatus();
      } catch (e) {
        log.warn('capture', errorText(e));
        st = { supported: false };
      }
      draw();
    };
    view.addEventListener('change', async (e) => {
      const k = e.target.dataset.cap;
      if (!k) return;
      const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      try {
        await app.platform.captureSet({ [k]: v });
      } catch (err) {
        log.warn('capture', errorText(err));
      }
      st = { ...st, [k]: v };
      draw();
    });
    onAct(view, {
      turnOn: () => app.platform.captureOpenSettings(),
      appInfo: () => app.platform.openAppSettings(),
    });
    page.refresh = load;
    draw();
    load();
    // after coming back from Android's settings
    app.afterResume = () => document.body.contains(view) && load();
  });
}

// ---- staying on --------------------------------------------------------------------------------

export function backgroundPage(app) {
  app.page('Staying on', (view, page) => {
    let b = null;
    const draw = () => {
      if (!b) {
        view.innerHTML = '<div class="empty">Checking…</div>';
        return;
      }
      const row = (ok, title, okText, badText, act, button) => `<div class="set"><span style="color:${ok ? 'var(--good)' : 'var(--warn)'}">${icon(ok ? 'check' : 'warn')}</span><div class="grow"><div class="t">${title}</div><div class="s">${ok ? okText : badText}</div></div>${!ok && act ? `<button class="btn sm primary" data-act="${act}">${button}</button>` : ''}</div>`;
      view.innerHTML = `<div class="card"><p style="margin:0">Practice notifications and listening work while the app is closed. Some phones stop apps to save battery, and then the questions stop coming until you open the app again. These settings keep that from happening.</p></div>
        <div class="list">
          ${row(b.notifications, 'Notifications', 'Allowed', 'Off for La Langua', 'notif', 'Allow')}
          ${row(b.unrestricted, 'Battery: Unrestricted', 'Android lets the app work in the background', 'Optimized: Android may stop the app to save battery', 'battery', 'Allow')}
          ${b.canFixUnused ? row(!b.unusedPause, 'Pause app if unused', 'Off', 'On: Android may pause the app if you don’t open it for a while', 'unused', 'Change') : ''}
        </div>
        <div class="card"><h3>Motorola (razr) and similar phones</h3><p class="small" style="margin:0">Settings → Apps → La Langua → App battery usage → <b>Unrestricted</b>. If notifications still stop at the same time each day, also check Settings → Battery for an app-killing or “adaptive battery” option.</p></div>
        ${b.exits?.length ? `<div class="card"><h3>When Android last stopped the app</h3>${b.exits.slice(0, 6).map((x) => `<div class="small" style="margin:6px 0">${esc(new Date(x.at).toLocaleString())}: ${esc(x.text)}</div>`).join('')}</div>` : ''}`;
    };
    const load = async () => {
      try {
        b = await app.platform.background();
      } catch (e) {
        log.warn('app', errorText(e));
        b = { notifications: true, unrestricted: true };
      }
      draw();
    };
    page.refresh = load;
    draw();
    load();
    onAct(view, {
      notif: () => app.platform.openNotificationSettings(),
      battery: () => app.platform.allowBackground(),
      unused: () => app.platform.openUnusedSettings(),
    });
    // after coming back from Android's settings
    app.afterResume = () => document.body.contains(view) && load();
  });
}

// ---- data ----------------------------------------------------------------------------------------

async function saveBackup(app) {
  try {
    await app.platform.saveFile({ name: `la-langua-backup_${fileStamp()}.json`, mime: 'application/json', text: makeBackup(app.lib, app.version) });
  } catch (e) {
    log.warn('backup', errorText(e));
    app.toast('Couldn’t save the backup');
  }
}

// ---- log -----------------------------------------------------------------------------------------

function logPage(app) {
  app.page('Log', (view, page) => {
    const load = async () => {
      let lines = [];
      try {
        lines = await app.platform.logRead();
      } catch (e) {
        lines = [{ n: 0, t: Date.now(), text: `Couldn't read the log: ${e.message}` }];
      }
      view.innerHTML = `<div class="btns" style="margin-bottom:12px"><button class="btn sm" data-act="share">${icon('share', 'sm')} Share log</button><button class="btn sm" data-act="clear">${icon('trash', 'sm')} Clear</button></div>
        <div class="log">${lines.length ? lines
          .slice(-600)
          .reverse()
          .map((l) => `<div class="${/\bERROR\b|crash/i.test(l.text) ? 'e' : /\bWARN\b/.test(l.text) ? 'w' : ''}">${esc(new Date(l.t).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }))}  ${esc(l.text)}</div>`)
          .join('') : 'Nothing logged yet.'}</div>`;
    };
    page.refresh = load;
    load();
    onAct(view, {
      share: () => shareReport(app),
      clear: async () => {
        if (await app.confirm('Clear the log?', { yes: 'Clear' })) {
          await app.platform.logClear();
          load();
        }
      },
    });
  });
}

/** The log plus phone and app details, ready to send. */
export async function shareReport(app) {
  let lines = [];
  let dev = {};
  let bg = {};
  let qs = {};
  try {
    lines = await app.platform.logRead();
    dev = await app.platform.deviceInfo();
    bg = await app.platform.background();
    qs = await app.platform.quizStatus();
  } catch (e) {
    lines.push({ t: Date.now(), text: `(report: ${e.message})` });
  }
  const s = app.lib.settings();
  const head = [
    `La Langua ${app.version}`,
    `Phone: ${JSON.stringify(dev)}`,
    `Background: ${JSON.stringify({ ...bg, exits: undefined })}`,
    `Notification practice: ${JSON.stringify({ ...s.quiz, status: qs })}`,
    `Words: ${app.lib.words().length}, lists: ${app.lib.lists().length}`,
    '',
  ].join('\n');
  const body = lines.map((l) => `${new Date(l.t).toISOString()} ${l.text}`).join('\n');
  await app.platform.shareFile({ name: `la-langua-log_${fileStamp()}.txt`, mime: 'text/plain', text: `${head}\n${body}\n` });
}

// ---- about ---------------------------------------------------------------------------------------

function aboutPage(app) {
  app.page('About', async (view) => {
    let info = {};
    try {
      await app.dictReady;
      info = await app.dict.info();
    } catch (e) {
      info = { error: e.message };
    }
    view.innerHTML = `<div class="card"><h2>La Langua ${esc(app.version)}</h2><p class="muted" style="margin-top:0">Open source, free, no account, no ads. Your words stay on your phone.</p>
        <p class="small">Source code and updates: <a href="https://github.com/comfortablychuffed/La-langua">github.com/comfortablychuffed/La-langua</a> (GPL-3.0)</p></div>
      <div class="card"><h3>Spanish dictionary</h3>${info.error ? `<p>${esc(info.error)}</p>` : `<p class="small" style="margin:0">${esc(Number(info.words || 0).toLocaleString())} words · ${esc(Number(info.sentences || 0).toLocaleString())} example sentences · built ${esc(info.built || '')}</p>`}
        <p class="small muted">${esc(info.credits || '')}</p>
        <p class="small muted">Wiktionary content is shared under CC BY-SA; Tatoeba sentences under CC BY 2.0 FR. The dictionary file is changed from those sources (shortened, combined).</p></div>
      <div class="card"><h3>Text in pictures and on the screen</h3><p class="small muted" style="margin:0">Read on the phone by Google ML Kit, packed into the app.</p></div>
      <div class="card"><h3>QR codes</h3><p class="small muted" style="margin:0">Drawn by uqr and read by ZXing (zxing-wasm), both packed into the app. A code holds only words; photos of codes are deleted once they're read.</p></div>
      <div class="card"><h3>Privacy</h3><p class="small" style="margin:0">La Langua has no internet permission: it can't send anything anywhere. No account, no ads, no tracking. Your words, practice history and the log stay on this phone (and in backup files, in the folder you pick for them). It's left out of Android's cloud backup. If you install Offline Translator, sentences you look up are handed to that app, on this phone (Settings, Natural translations).</p></div>`;
  });
}
