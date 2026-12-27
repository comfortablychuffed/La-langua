// SPDX-License-Identifier: GPL-3.0-only
//
// Text-style practice: a message that uses one of your words arrives like a text ("¿Ya pagaste
// la cuenta?") and you answer it right in the notification. Nothing is graded; your replies are
// kept to look over later (export them as a CSV). The messages come from prompt packs you
// import (written by you or anyone else for your words), then from real sentences in the
// dictionary picked because they read like a text, and only when a word has neither, from a few
// everyday phrases that ask you to use it. One you mark Weird isn't sent again.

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
 * source: pack | text | template}, or null when nothing fits. prompts: the word's prompt-pack
 * rows; texts: real sentences for it [{es, en, q (a question)}]; lib: to leave out the ones
 * marked weird and take turns between the rest; template: false leaves the phrases out; skip: a
 * Set of messages already picked.
 */
export function messageFor(lang, word, style, { prompts = [], texts = [], lib = null, template = true, skip = null, rnd = Math.random } = {}) {
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  // not the weird ones; of the rest, one of those answered least often
  const choose = (list, textOf, usedOf = () => 0) => {
    const ok = list.map((x) => ({ x, r: lib?.textRecord(textOf(x)) || null })).filter((o) => !o.r?.weird && !skip?.has(textOf(o.x)));
    if (!ok.length) return null;
    const used = ok.map((o) => Math.max(usedOf(o.x), o.r?.used || 0));
    const least = Math.min(...used);
    return pick(ok.filter((_, i) => used[i] === least)).x;
  };
  const p = choose(prompts.filter((x) => x.style === style), (x) => x.message, (x) => x.used || 0);
  if (p) return { text: p.message, promptId: p.id, from: p.from || '', english: p.english || '', source: 'pack' };
  const t = choose(texts.filter((x) => x && x.es && !!x.q === (style === 'question')), (x) => x.es);
  if (t) return { text: t.es, promptId: '', from: '', english: t.en || '', source: 'text' };
  const T = lang.MESSAGE_TEMPLATES?.[style];
  if (!template || !T || !lang.fillTemplate) return null;
  const filled = choose(T.map((x) => lang.fillTemplate(x, word.text.trim())), (x) => x);
  return filled ? { text: filled, promptId: '', from: '', english: '', source: 'template' } : null;
}

/** Who a message is from: a name from the language's list. */
export function senderFor(lang, rnd = Math.random) {
  const list = lang.SENDERS || ['Amigo'];
  return list[Math.floor(rnd() * list.length)];
}
