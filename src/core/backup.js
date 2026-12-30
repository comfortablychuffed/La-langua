// SPDX-License-Identifier: GPL-3.0-only
//
// One file with everything (words, practice progress, lists, look-ups, settings), to keep a
// copy or move to a new phone.

import { STORES } from './store.js';

export const BACKUP_KIND = 'la-langua-backup';
/**
 * Belongs to a phone, not to your words: how far it has counted its notification answers (another
 * phone's number would make it skip the first ones), its backup folder, and the notices shown.
 */
const PHONE_ONLY = ['quizSeq', 'textSeq', 'killSeen', 'autoBackup', 'newsNotice', 'studyNotice'];

export function makeBackup(lib, appVersion = '') {
  const data = {};
  for (const s of STORES) data[s] = lib.store.all(s);
  return JSON.stringify({ kind: BACKUP_KIND, version: 1, app: appVersion, exportedAt: new Date(lib.now()).toISOString(), data });
}

export function isBackup(text) {
  try {
    return JSON.parse(text)?.kind === BACKUP_KIND;
  } catch {
    return false;
  }
}

/**
 * Restores a backup. mode "replace": the phone's data becomes the backup's; "merge": words and
 * lists the phone doesn't have are added (also ones removed here since), and for the rest the
 * newer copy wins.
 */
export function restoreBackup(lib, text, mode = 'merge') {
  const b = JSON.parse(text);
  if (b?.kind !== BACKUP_KIND || !b.data) throw new Error('This file is not a La Langua backup');
  const counts = {};
  for (const s of STORES) {
    let rows = Array.isArray(b.data[s]) && !(mode === 'merge' && s === 'trash') ? b.data[s] : [];
    if (s === 'kv') rows = rows.filter((r) => !PHONE_ONLY.includes(r?.id));
    if (mode === 'replace') {
      const mine = s === 'kv' ? PHONE_ONLY.map((id) => lib.store.get('kv', id)).filter(Boolean) : [];
      lib.store.clear(s);
      for (const r of mine) lib.store.put(s, r);
    }
    let n = 0;
    for (const r of rows) {
      if (!r || r.id === undefined) continue;
      const cur = lib.store.get(s, r.id);
      if (mode === 'merge' && cur) {
        const newer = (r.updatedAt || r.last || 0) > (cur.updatedAt || cur.last || 0);
        if (!newer || s === 'kv') continue;
      }
      lib.store.put(s, r);
      if (s === 'words' && mode === 'merge') lib.store.delete('trash', r.id);
      n++;
    }
    counts[s] = n;
  }
  lib.ensureSystemLists();
  // a backup from an older version: its cards get FSRS states, its words dictation cards
  lib.migrate({ force: true });
  return counts;
}
