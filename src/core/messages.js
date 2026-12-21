// SPDX-License-Identifier: GPL-3.0-only
//
// Text-style practice: a message that uses one of your words arrives like a text ("¿Ya pagaste
// la cuenta?") and you answer it right in the notification. Nothing is graded; your replies are
// kept to look over later (export them as a CSV). The messages come from prompt packs you
// import (written for your words, for example by Claude from a list you export), then from the
// dictionary's example sentences, then from everyday templates.

import { parseCsv, toCsv } from './csv.js';

const PACK_HEADERS = {
  word: 'word', spanish: 'word', target: 'word', palabra: 'word', español: 'word',
  style: 'style', kind: 'style', type: 'style', tipo: 'style',
  message: 'message', text: 'message', prompt: 'message', mensaje: 'message',
  english: 'english', translation: 'english', meaning: 'english',
  from: 'from', sender: 'from', de: 'from',
};

function packColumns(row) {
  return (row || []).map((h) => PACK_HEADERS[String(h).trim().toLowerCase().replace(/\s+/g, '_')] || null);
}

/** True for a prompt pack CSV: it has a word column and a message column. */
export function isPack(text) {
  const rows = parseCsv(String(text || '').slice(0, 4000));
  const cols = packColumns(rows[0]);
  return cols.includes('word') && cols.includes('message');
}

/** "q", "pregunta", "Question" -> question; "c", "comentario", "comment" -> comment. */
export function packStyle(s, message = '') {
  const t = String(s || '').trim().toLowerCase();
  if (/^(q|qa|preg|question|ask)/.test(t)) return 'question';
  if (/^(c|com|statement|remark|text)/.test(t)) return 'comment';
  return /\?\s*$/.test(message) ? 'question' : 'comment';
}

/**
 * A prompt pack's rows: [{word, style, message, english, from}]. Columns are found by name:
 * word (or spanish), style (question / comment; from the "?" when left out), message,
 * english (optional), from (optional, who it's from).
 */
export function parsePack(text) {
  const rows = parseCsv(text);
  const cols = packColumns(rows[0]);
  if (!cols.includes('word') || !cols.includes('message')) throw new Error('A prompt pack needs a word column and a message column');
  const out = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const it = {};
    cols.forEach((c, i) => {
      if (c && r[i] !== undefined && !it[c]) it[c] = String(r[i]).trim();
    });
    if (!it.word || !it.message) {
      skipped++;
      continue;
    }
    out.push({ word: it.word, style: packStyle(it.style, it.message), message: it.message.slice(0, 400), english: (it.english || '').slice(0, 400), from: (it.from || '').slice(0, 40) });
  }
  return { rows: out, skipped };
}

function stamp(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Your replies as a CSV: date, word, message shown, your reply (oldest first). */
export function repliesCsv(replies) {
  const rows = [['date', 'word', 'message shown', 'your reply']];
  for (const r of replies.slice().sort((a, b) => a.at - b.at)) rows.push([stamp(r.at), r.word, r.message, r.reply]);
  return toCsv(rows);
}

/**
 * A message for a word in a style (question / comment): {text, promptId, from, english,
 * source: pack | example | template}. prompts: the word's prompt-pack rows; examples: its
 * example sentences [{es, en}].
 */
export function messageFor(lang, word, style, { prompts = [], examples = [], rnd = Math.random } = {}) {
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const mine = prompts.filter((p) => p.style === style);
  if (mine.length) {
    const least = Math.min(...mine.map((p) => p.used || 0));
    const p = pick(mine.filter((x) => (x.used || 0) === least));
    return { text: p.message, promptId: p.id, from: p.from || '', english: p.english || '', source: 'pack' };
  }
  const ex = examples.filter((e) => e && e.es && (style === 'question') === /\?\s*$/.test(e.es));
  if (ex.length) {
    const e = pick(ex);
    return { text: e.es, promptId: '', from: '', english: e.en || '', source: 'example' };
  }
  const T = lang.MESSAGE_TEMPLATES?.[style];
  if (!T || !lang.fillTemplate) return null;
  const multi = /\s/.test(word.text.trim());
  const pos = multi ? 'any' : ['verb', 'noun', 'adj'].includes(word.pos) ? word.pos : 'any';
  const list = rnd() < 0.25 ? T.any : T[pos] || T.any;
  const the = word.pos === 'noun' ? lang.article?.(word.g, word.text) || '' : '';
  const arts = word.pos === 'noun' ? lang.articlesFor?.(word.g, word.text) : null;
  const text = lang.fillTemplate(pick(list), { word: word.text.trim(), the, a: arts ? arts.a[0] : '', refl: style === 'question' ? 'te' : 'me' });
  return { text, promptId: '', from: '', english: '', source: 'template' };
}

/** Who a message is from: a name from the language's list. */
export function senderFor(lang, rnd = Math.random) {
  const list = lang.SENDERS || ['Amigo'];
  return list[Math.floor(rnd() * list.length)];
}
