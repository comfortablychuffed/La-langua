// SPDX-License-Identifier: GPL-3.0-only
// Pieces several screens share: how common a word is, a word row, an example sentence, the
// conjugation table, the word family.

import { esc, icon } from './dom.js';
import { BAND_LABEL } from '../core/dict.js';
import { strength } from '../core/srs.js';
import { isResting } from '../core/library.js';

export function bandPill(band) {
  return `<span class="pill b${band}">${esc(BAND_LABEL[band] || '')}</span>`;
}

/** A row for a word in a list: text, meaning, how well it's known. */
export function wordRow(lib, w, { act = 'word', extra = '' } = {}) {
  const c = lib.card(w.id, 'meaning');
  const s = strength(c);
  return `<button class="item" data-act="${act}" data-id="${esc(w.id)}">
    <div class="grow"><div class="t ellipsis">${esc(w.text)}</div><div class="s ellipsis">${esc(w.meaning || '')}</div></div>
    ${isResting(w) ? `<span class="faint" aria-label="Resting">${icon('moon', 'sm')}</span>` : ''}${extra}<span class="strength" title="${s}%"><i style="width:${s}%"></i></span></button>`;
}

/** Bold the word's form inside an example sentence. */
export function highlight(lang, sentence, form) {
  if (!form) return esc(sentence);
  const f = lang.fold(form);
  let out = '';
  let last = 0;
  for (const w of lang.words(sentence)) {
    if (lang.fold(w.word) !== f) continue;
    out += esc(sentence.slice(last, w.start)) + `<b>${esc(sentence.slice(w.start, w.end))}</b>`;
    last = w.end;
  }
  return out + esc(sentence.slice(last));
}

export function exampleBlock(lang, ex, { note = '' } = {}) {
  if (!ex) return '';
  return `<div class="example"><div class="grow"><div class="es">${highlight(lang, ex.es, ex.form)}</div>${ex.en ? `<div class="en">${esc(ex.en)}</div>` : ''}${note ? `<div class="note">${esc(note)}</div>` : ''}</div>
    <button class="iconbtn" data-act="say" data-text="${esc(ex.es)}" aria-label="Listen">${icon('speaker', 'sm')}</button></div>`;
}

export function senseList(senses, max = 8) {
  if (!senses?.length) return '';
  return `<ol class="senses">${senses
    .slice(0, max)
    .map((s) => `<li>${esc(s.gloss)}${s.q ? ` <span class="q">(${esc(s.q)})</span>` : ''}${s.syn ? `<div class="syn">≈ ${esc(s.syn)}</div>` : ''}</li>`)
    .join('')}</ol>`;
}

const TABLE_TENSES = ['pres', 'pret', 'impf', 'fut', 'cond', 'sp', 'si', 'ia', 'perf'];

/** Conjugation: a tab per tense, persons as rows. persons: the persons to show. */
export function conjTable(lang, conj, tense, persons) {
  const tabs = TABLE_TENSES.map((t) => `<button class="chip${t === tense ? ' on' : ''}" data-act="tense" data-tense="${t}">${esc(lang.TENSE[t].en)}</button>`).join('');
  const rows = persons
    .map((p) => {
      const f = lang.formFor(conj, tense, p);
      if (!f) return '';
      const label = tense === 'ia' ? { '2s': 'tú', '2v': 'vos', '3s': 'usted', '1p': 'nosotros', '2p': 'vosotros', '3p': 'ustedes' }[p] : lang.PERSON[p];
      return `<tr><td>${esc(label)}</td><td>${esc(f)} <button class="iconbtn" style="width:28px;height:28px;vertical-align:middle" data-act="say" data-text="${esc(f)}" aria-label="Listen">${icon('speaker', 'sm')}</button></td></tr>`;
    })
    .join('');
  const extra =
    tense === 'pres'
      ? `<tr><td>gerund</td><td>${esc((conj.forms.ger || [])[0] || '')}</td></tr><tr><td>participle</td><td>${esc((conj.forms.pp || [])[0] || '')}</td></tr>`
      : '';
  return `<div class="tense-tabs">${tabs}</div><table class="conj">${rows}${extra}</table>`;
}

/** Word family chips: words it comes from, words made from it, related words. */
export function familyBlock(fam) {
  if (!fam) return '';
  const chips = (list) => list.map((l) => `<button class="chip" data-act="family" data-word="${esc(l.word)}">${esc(l.word)} <small>${esc(l.meaning.split(';')[0].slice(0, 28))}</small></button>`).join('');
  const parts = [];
  if (fam.b.length) parts.push(`<div class="small muted" style="margin:6px 0 4px">Comes from</div><div class="chips">${chips(fam.b)}</div>`);
  if (fam.d.length) parts.push(`<div class="small muted" style="margin:10px 0 4px">Words made from it</div><div class="chips">${chips(fam.d)}</div>`);
  if (fam.s.length) parts.push(`<div class="small muted" style="margin:10px 0 4px">Related</div><div class="chips">${chips(fam.s)}</div>`);
  return parts.join('');
}

/** The persons shown in tables and practice, from settings (vos, vosotros optional). */
export function personsFor(settings) {
  const p = ['1s', '2s'];
  if (settings.persons.vos) p.push('2v');
  p.push('3s', '1p');
  if (settings.persons.vosotros) p.push('2p');
  p.push('3p');
  return p;
}

export function emptyState(ic, text) {
  return `<div class="empty">${icon(ic)}<div>${text}</div></div>`;
}
