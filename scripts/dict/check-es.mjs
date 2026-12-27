#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
//
// Checks the built Spanish dictionary with look-ups a learner actually makes (words met in the
// news, posts and shows): each must lead to the right base word first.
//   node scripts/dict/check-es.mjs [dist-dict/es.db]
// Run by the Android build after the dictionary is built; a wrong answer stops the build.

import { DatabaseSync } from 'node:sqlite';
import { Dictionary } from '../../src/core/dict.js';
import * as es from '../../src/lang/es/index.js';

const path = process.argv[2] || 'dist-dict/es.db';
const db = new DatabaseSync(path, { readOnly: true });
const dict = new Dictionary(es, { all: async (sql, args) => db.prepare(sql).all(...args) });

// [what's looked up, the base word that must come first, optionally a slot it must include]
const LOOKUPS = [
  ['pagué', 'pagar', 'pret.1s'],
  ['dijeron', 'decir', 'pret.3p'],
  ['hinchas', 'hincha'],
  ['sido', 'ser', 'pp'],
  ['cielos', 'cielo'],
  ['suponer', 'suponer'],
  ['supuse', 'suponer', 'pret.1s'],
  ['presumir', 'presumir'],
  ['fase', 'fase'],
  ['partido', 'partido'],
  ['fuera', 'fuera'],
  ['dámelo', 'dar'],
  ['buenos', 'bueno'],
  ['quedarse', 'quedarse', 'inf'],
  ['quédate', 'quedarse', 'ia.2s'],
  ['irse', 'irse', 'inf'],
  ['sentaos', 'sentarse', 'ia.2p'],
  ['fui', 'ser'],
  ['voy', 'ir', 'pres.1s'],
  ['hay', 'haber'],
  ['quepo', 'caber', 'pres.1s'],
  ['construyeron', 'construir', 'pret.3p'],
  ['leyó', 'leer', 'pret.3s'],
  ['sigo', 'seguir', 'pres.1s'],
  ['conozco', 'conocer', 'pres.1s'],
  ['vámonos', 'irse', 'ia.1p'],
  ['tuvieron', 'tener', 'pret.3p'],
  ['hicimos', 'hacer', 'pret.1p'],
  ['pusieron', 'poner', 'pret.3p'],
  ['quisiera', 'querer'],
  ['podría', 'poder'],
  ['sabía', 'saber'],
  ['vengo', 'venir', 'pres.1s'],
  ['duermo', 'dormir', 'pres.1s'],
  ['pienso', 'pensar', 'pres.1s'],
  ['pidió', 'pedir', 'pret.3s'],
  ['llegué', 'llegar', 'pret.1s'],
  ['busqué', 'buscar', 'pret.1s'],
  ['empecé', 'empezar', 'pret.1s'],
  ['oyes', 'oír', 'pres.2s'],
  ['esperar', 'esperar'],
  ['ahorita', 'ahorita'],
  ['chido', 'chido'],
  ['juguetes', 'juguete'],
  ['obrero', 'obrero'],
  ['arquitecta', 'arquitecto'],
  ['acento', 'acento'],
  ['vías', 'vía'],
];
const PHRASES = [
  ['tener ganas', 'tener ganas'],
  ['se queda', 'quedarse'],
  ['se fue', 'irse'],
  ['me acuesto', 'acostarse'],
  ['se llama', 'llamarse'],
  ['buenas noches', 'buenas noches'],
  ['te marco más tarde', null],
];

// English to Spanish: [English, a Spanish word that must be among the first n]
const ENGLISH = [
  ['ceiling', 'techo', 1],
  ['sky', 'cielo', 1],
  ['to cook', 'cocinar', 1],
  ['pay', 'pagar', 2],
  ['to see', 'ver', 1],
  ['suppose', 'suponer', 1],
  ['run', 'correr', 2],
  ['house', 'casa', 1],
  ['dog', 'perro', 1],
  ['to wait', 'esperar', 3],
  ['to remember', 'recordar', 2],
  ['tired', 'cansado', 2],
  ['already', 'ya', 1],
  ['still', 'todavía', 3],
  ['sidewalk', 'banqueta', 3],
  ['to look at', 'mirar', 1],
  ['kitchen', 'cocina', 1],
  ['to make', 'hacer', 1],
];

let bad = 0;
for (const [text, want, n] of ENGLISH) {
  const r = (await dict.reverse(text, { limit: 8 })) || [];
  const words = r.map((x) => x.lemma.word);
  if (!words.slice(0, n).includes(want)) {
    bad++;
    console.log(`WRONG ${text}: ${words.slice(0, 5).join(', ') || '(nothing)'} (wanted ${want} in the first ${n})`);
  } else console.log(`ok    ${text} -> ${words.slice(0, 3).join(', ')}`);
}
for (const [text, want, slot] of LOOKUPS) {
  const r = await dict.lookup(text);
  const first = r.results[0];
  const got = first?.lemma?.word;
  const okSlot = !slot || (first?.slots || []).includes(slot);
  if (got !== want || !okSlot) {
    bad++;
    console.log(`WRONG ${text}: ${got || '(nothing)'} ${(first?.slots || []).join(',')} (wanted ${want}${slot ? ` ${slot}` : ''})`);
  } else console.log(`ok    ${text} -> ${got}${slot ? ` ${slot}` : ''}`);
}
for (const [text, want] of PHRASES) {
  const r = await dict.find(text);
  const got = r.results[0]?.lemma?.word;
  if (want && got !== want) {
    bad++;
    console.log(`WRONG ${text}: ${got || '(nothing)'} (wanted ${want})`);
  } else console.log(`ok    ${text}${got ? ` -> ${got}` : ` (words: ${(r.words || []).join(' ')})`}`);
}

// the commonest words have a meaning, examples and (verbs) a conjugation
const top = db.prepare("SELECT id, word, pos FROM lemma WHERE rank IS NOT NULL ORDER BY rank LIMIT 300").all();
let noExample = 0;
for (const l of top) {
  const e = await dict.entry(l.id);
  if (!e.meaning) {
    bad++;
    console.log(`WRONG ${l.word}: no meaning`);
  }
  if (l.pos === 'verb' && !e.table) {
    bad++;
    console.log(`WRONG ${l.word}: no conjugation`);
  }
  if (!e.examples.length) noExample++;
}
console.log(`top 300 words: ${300 - noExample} with example sentences`);
if (noExample > 30) {
  bad++;
  console.log('WRONG too many common words without examples');
}
// texts for the notifications: most common words have one, many a question, none about what a
// text to someone shouldn't be about (chat.mjs)
const common = db.prepare("SELECT id FROM lemma WHERE rank <= 3000 AND pos != 'name'").all().map((r) => r.id);
const texts = await dict.texts(common);
const asked = [...texts.values()].filter((l) => l.some((t) => t.q)).length;
console.log(`top 3000 words: ${texts.size} of ${common.length} with a text, ${asked} with a question`);
if (texts.size < common.length * 0.85 || asked < common.length * 0.55) {
  bad++;
  console.log('WRONG too few texts for common words');
}
for (const w of ['pagar', 'pedir', 'llegar', 'cuenta', 'partido']) {
  const id = db.prepare('SELECT id FROM lemma WHERE word = ? AND rank IS NOT NULL ORDER BY rank').get(w)?.id;
  const t = texts.get(id) || [];
  if (!t.some((x) => x.q) || !t.some((x) => !x.q)) {
    bad++;
    console.log(`WRONG ${w}: no question or no comment among its texts`);
  } else console.log(`ok    ${w}: ${t.find((x) => x.q).es}`);
}
const odd = db.prepare('SELECT s.es, s.en FROM txt t JOIN sentence s ON s.id = t.sentence').all().filter((s) => /\b(kill|murder|suicide|dead|naked|sex|rape|drunk|kiss|love you)\b/i.test(s.en) || /\b(vosotros|matar|muerto|coger)\b/i.test(s.es));
if (odd.length) {
  bad++;
  console.log(`WRONG texts that shouldn't be texts: ${odd.slice(0, 5).map((s) => s.es).join(' / ')}`);
}
const info = await dict.info();
console.log(`dictionary: ${info.words} words, ${info.forms} forms, ${info.sentences} sentences, ${info.texts || 0} texts, ${info.english || 0} English index rows, built ${info.built} from ${info.sourceCommit?.slice(0, 10)}`);
if (bad) {
  console.log(`${bad} wrong`);
  process.exit(1);
}
console.log('all right');
