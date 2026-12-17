#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
//
// Checks the conjugation engine against Wiktionary: every verb with a conjugation table is
// conjugated, and its forms are compared with the forms Wiktionary lists for it.
//   node scripts/dict/check-verbs.mjs <spanish_data folder> [verb ...]
// Prints how many verbs match exactly, and the differences for the rest.

import { join } from 'node:path';
import { parseWiktionary, conjSpec, eachForm } from './sources.mjs';
import { conjugate } from '../../src/lang/es/conjugate.js';
import { fold } from '../../src/lang/es/text.js';
import { stripClitics } from '../../src/lang/es/lemmatize.js';

/** Compares one verb: {missing: [...], extra: [...], clitic: n}. */
export function compareVerb(inf, spec, listed) {
  const conj = conjugate(inf, spec || '');
  const generated = new Set();
  // idioms with a pronoun (pagarla): Wiktionary lists "la paga"
  const pron = conj.objectPron ? conj.objectPron + ' ' : '';
  for (const [slot, list] of Object.entries(conj.forms)) {
    for (const f of list) generated.add(pron && slot !== 'inf' && slot !== 'ger' && !slot.startsWith('ia') ? pron + f : f);
  }
  const genFolded = new Set([...generated].map(fold));
  const missing = [];
  let clitic = 0;
  for (const f of listed) {
    if (generated.has(f)) continue;
    if (pron) {
      clitic++; // the idiom's own pronoun combinations (dándomela): not checked
      continue;
    }
    // a form with pronouns attached (pensarlo, piénsalo, sentémonos)
    const parts = stripClitics(fold(f));
    if (parts.some((p) => p.clitics.length && genFolded.has(p.base))) {
      clitic++;
      continue;
    }
    missing.push(f);
  }
  const extra = [...generated].filter((f) => !listed.has(f) && !(pron && !f.includes(' ')));
  return { conj, missing, extra, clitic };
}

/** Loads verbs with tables and their listed forms. */
export async function loadVerbs(dataDir) {
  const blocks = parseWiktionary(join(dataDir, 'es-en.data'));
  const verbs = new Map(); // infinitive -> spec
  for (const b of blocks) {
    if (b.pos !== 'v') continue;
    const spec = conjSpec(b.meta);
    if (spec === null) continue;
    if (/\s/.test(b.word)) continue;
    // a verb with more than one entry (aforar: regular and <ue>) has every table's forms
    verbs.set(b.word, verbs.has(b.word) ? verbs.get(b.word) + ' ' + spec : spec);
  }
  const listed = new Map(); // infinitive -> Set(forms)
  await eachForm(join(dataDir, 'es_allforms.csv'), (form, pos, lemmas) => {
    if (pos !== 'v') return;
    for (const l of lemmas) {
      if (!verbs.has(l)) continue;
      let s = listed.get(l);
      if (!s) listed.set(l, (s = new Set()));
      s.add(form);
    }
  });
  return { verbs, listed };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dataDir = process.argv[2];
  const only = process.argv.slice(3);
  const { verbs, listed } = await loadVerbs(dataDir);
  let ok = 0;
  let bad = 0;
  const failures = [];
  const missingCount = new Map();
  for (const [inf, spec] of verbs) {
    if (only.length && !only.includes(inf)) continue;
    const forms = listed.get(inf);
    if (!forms) continue;
    const r = compareVerb(inf, spec, forms);
    if (!r.missing.length && !r.extra.length) ok++;
    else {
      bad++;
      failures.push({ inf, spec, ...r });
    }
  }
  console.log(`verbs checked: ${ok + bad}, exact: ${ok}, different: ${bad}`);
  failures.sort((a, b) => b.missing.length + b.extra.length - (a.missing.length + a.extra.length));
  const show = only.length ? failures : failures.slice(0, Number(process.env.SHOW || 40));
  for (const f of show) {
    console.log(`\n${f.inf} ${f.spec}\n  missing (${f.missing.length}): ${f.missing.slice(0, 40).join(' ')}\n  extra (${f.extra.length}): ${f.extra.slice(0, 40).join(' ')}`);
  }
  void missingCount;
}
