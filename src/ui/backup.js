// SPDX-License-Identifier: GPL-3.0-only
//
// The automatic backup: a copy of everything goes into a folder on the phone, every so many
// days, when the app is opened. The folder is picked once with Android's picker, which lets the
// app into that folder only (AutoBackup.java writes there, checks the copy, and deletes its own
// oldest ones). Without a folder nothing happens, and Home says once that there's no copy.

import { esc, icon, onAct } from './dom.js';
import { makeBackup } from '../core/backup.js';
import { DAY, HOUR, fileStamp, plural } from '../core/util.js';
import { log, errorText } from '../core/log.js';

const last = (lib) => lib.store.kv('autoBackup') || {};
const day = (ms) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });

/** For Settings: "On · last copy Dec 29". */
export function backupState(app) {
  const b = last(app.lib);
  if (!b.folder) return 'Off: your words are only on this phone';
  if (b.error) return `<span style="color:var(--warn)">The last one didn’t work</span>`;
  return b.at ? `On · last copy ${esc(day(b.at))}` : 'On';
}

/** Makes a copy if it's time (or now, with force). Returns true when one was made. */
export async function maybeBackup(app, { force = false } = {}) {
  const { lib, platform } = app;
  const was = last(lib);
  if (!was.folder || app.backingUp) return false;
  const { every, keep } = lib.settings().backup;
  // a little early rather than a day late
  if (!force && was.at && Date.now() - was.at < every * DAY - 3 * HOUR) return false;
  if (!force && !lib.store.count('words')) return false;
  app.backingUp = true;
  try {
    const stamp = fileStamp().split('-')[0];
    const text = makeBackup(lib, app.version);
    const r = await platform.backupWrite({ name: `la-langua-backup_auto_${stamp}.json`, text, keep });
    if (r?.error) throw new Error(r.error);
    lib.store.kv('autoBackup', { folder: was.folder, at: Date.now(), words: lib.store.count('words'), size: text.length });
    log.info('backup', `a copy with ${lib.store.count('words')} words`);
    return true;
  } catch (e) {
    log.warn('backup', errorText(e));
    lib.store.kv('autoBackup', { ...was, error: e.message || 'It couldn’t be saved', failedAt: Date.now() });
    return false;
  } finally {
    app.backingUp = false;
  }
}

/** Asks for the folder, and makes the first copy there. Returns true once it's done. */
export async function pickBackupFolder(app) {
  let r;
  try {
    r = await app.platform.backupFolder();
  } catch (e) {
    log.warn('backup', errorText(e));
    app.toast(e?.message || 'Android didn’t allow that folder', 4000);
    return false;
  }
  if (!r?.folder) return false;
  app.lib.store.kv('autoBackup', { folder: r.folder });
  const ok = await maybeBackup(app, { force: true });
  app.toast(ok ? `Backed up to ${r.folder}` : `Couldn’t save there: ${last(app.lib).error || 'try another folder'}`, 4000);
  return ok;
}

export function backupPage(app) {
  const { lib } = app;
  app.page('Automatic backup', (view, page) => {
    const draw = () => {
      const b = last(lib);
      const s = lib.settings().backup;
      const pick = (key, value, list, rec) => `<select class="inline" data-key="${key}">${list.map(([v, t]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${t}${v === rec ? ' ★' : ''}</option>`).join('')}</select>`;
      view.innerHTML = `<div class="card"><p style="margin:0">A copy of everything (words, progress, lists, replies and settings) goes into a folder you pick, by itself, when you open the app. If that folder syncs to a computer or a cloud, your words are safe even if the phone isn’t.</p></div>
        ${b.folder
          ? `${b.error ? `<div class="notice warn">${icon('warn')}<div class="grow small"><b>The last copy didn’t work.</b> ${esc(b.error)}.<div class="btns"><button class="btn sm primary" data-act="folder">Pick the folder again</button></div></div></div>` : ''}
        <div class="list">
          <div class="set"><div class="grow"><div class="t">Folder</div><div class="s">${esc(b.folder)}</div></div><button class="btn sm" data-act="folder">Change</button></div>
          <div class="set"><div class="grow"><div class="t">How often</div><div class="s">The next time you open the app after that</div></div>${pick('every', s.every, [[1, 'Every day'], [7, 'Every week'], [14, 'Every 2 weeks'], [30, 'Every month']], 7)}</div>
          <div class="set"><div class="grow"><div class="t">Copies to keep</div><div class="s">Older ones it made are deleted</div></div>${pick('keep', s.keep, [[2, '2'], [5, '5'], [10, '10'], [30, '30']], 5)}</div>
          <div class="set"><div class="grow"><div class="t">Last copy</div><div class="s">${b.at ? `${esc(new Date(b.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} · ${plural(b.words || 0, 'word')}` : 'None yet'}</div></div><button class="btn sm primary" data-act="now">Back up now</button></div>
        </div>
        <button class="btn block" data-act="off" style="margin-bottom:12px">Turn it off</button>`
          : `<div class="card"><h3 style="margin-top:0">Turning it on</h3><ol class="small steps"><li>Tap <b>Pick a folder</b>. Android shows your folders.</li><li>Open <b>Documents</b>, make a folder such as <b>La Langua</b> (the button for it is at the top), and open it.</li><li>Tap <b>Use this folder</b>, then <b>Allow</b>.</li></ol>
          <button class="btn primary block" data-act="folder" style="margin-top:12px">Pick a folder</button></div>`}
        <div class="card"><h3 style="margin-top:0">Getting your words back</h3><p class="small" style="margin:0">On this phone or a new one: Settings → <b>Import</b>, then pick the newest <b>la-langua-backup_auto</b> file.</p></div>
        <p class="small muted">Android lets La Langua into this folder and nowhere else. It still has no internet permission: what happens to the folder is up to you.</p>`;
    };
    page.refresh = draw;
    draw();
    view.addEventListener('change', (e) => {
      const k = e.target.dataset.key;
      if (!k) return;
      lib.setSettings({ backup: { [k]: Number(e.target.value) } });
      draw();
    });
    onAct(view, {
      folder: async () => {
        await pickBackupFolder(app);
        if (document.body.contains(view)) draw();
      },
      now: async () => {
        const ok = await maybeBackup(app, { force: true });
        app.toast(ok ? 'Backed up' : 'That didn’t work');
        if (document.body.contains(view)) draw();
      },
      off: async () => {
        if (!(await app.confirm('Turn the automatic backup off? The copies stay in the folder.', { yes: 'Turn off' }))) return;
        await app.platform.backupOff().catch((e) => log.warn('backup', errorText(e)));
        lib.store.delete('kv', 'autoBackup');
        draw();
      },
    });
  });
}

/** Home, when the automatic backup stopped working. */
export function backupNotice(app) {
  const b = last(app.lib);
  if (!b.folder || !b.error) return '';
  return `<div class="notice warn">${icon('warn')}<div class="grow"><b>The automatic backup didn’t work</b><div class="small">${esc(b.error)}.</div><div class="btns"><button class="btn sm primary" data-act="backupFix">Pick the folder again</button></div></div></div>`;
}

/** Is it set up? */
export const backupOn = (app) => !!last(app.lib).folder;
