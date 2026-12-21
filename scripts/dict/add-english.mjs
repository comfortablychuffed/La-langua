#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
//
// Adds the English index (English to Spanish) to a dictionary file built before it existed, so
// the screens can be tried without the full build. The Android build makes it in build-es.mjs.
//   node scripts/dict/add-english.mjs dist-dict/es.db

import { DatabaseSync } from 'node:sqlite';
import { englishRows } from '../../src/core/english-index.js';

const path = process.argv[2] || 'dist-dict/es.db';
const db = new DatabaseSync(path);
db.exec('DROP TABLE IF EXISTS en');
db.exec('CREATE TABLE en(term TEXT NOT NULL, lemma INTEGER NOT NULL, s INTEGER NOT NULL, k INTEGER NOT NULL, PRIMARY KEY(term, lemma, s, k)) WITHOUT ROWID');
db.exec('BEGIN');
const ins = db.prepare('INSERT OR IGNORE INTO en VALUES (?,?,?,?)');
let n = 0;
for (const l of db.prepare('SELECT id, pos, senses FROM lemma').all()) {
  for (const [term, s, k] of englishRows({ pos: l.pos, senses: JSON.parse(l.senses) })) {
    ins.run(term, l.id, s, k);
    n++;
  }
}
db.prepare("INSERT OR REPLACE INTO meta VALUES ('english', ?)").run(String(n));
db.exec('COMMIT');
db.exec('VACUUM');
console.log(`${n} English index rows added to ${path}`);
