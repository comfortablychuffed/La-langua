// SPDX-License-Identifier: GPL-3.0-only
//
// Turning a dictionary look-up into a word to keep: the base word, a short meaning, an example
// sentence with the form it uses ("pagué = yo · preterite"), and the key verb forms.

/** "pago · pagué · pagaré · pagado": the forms that unlock a verb. */
export function keyForms(lang, conj) {
  if (!conj) return '';
  // with a reflexive verb's pronoun (me quedo · me quedé · me quedaré · quedado)
  const pick = (slot) => (slot === 'pp' ? (conj.forms.pp || [])[0] : lang.formFor(conj, ...slot.split('.')));
  return ['pres.1s', 'pret.1s', 'fut.1s', 'pp'].map(pick).filter(Boolean).join(' · ');
}

/** "pagué = yo · preterite" for a form of a word, or "" if it's the word itself. */
export function formNote(lang, lemma, form) {
  if (!form || !lemma) return '';
  if (lang.fold(form) === lang.fold(lemma.word)) return '';
  if (lemma.pos === 'verb') {
    const m = lang.matchVerb({ word: lemma.word, conj: lemma.conj || '' }, lang.fold(lang.cleanWord(form)), lang.cleanWord(form));
    if (m && m.slots.length) return `${lang.cleanWord(form)} = ${lang.slotLabel(m.slots[0])}`;
    return '';
  }
  const d = lang.describeForm(form, lemma.word);
  return d && d !== 'form' ? `${lang.cleanWord(form)} = ${d}` : '';
}

/** The best example sentence for keeping: one that uses the looked-up form, else the first. */
export function pickExample(lang, entry, form) {
  const list = entry?.examples || [];
  if (!list.length) return null;
  const f = form ? lang.fold(form) : '';
  const ex = (f && list.find((e) => lang.fold(e.form || '') === f)) || list[0];
  return { es: ex.es, en: ex.en, form: ex.form || '', tid: ex.tid || null, note: formNote(lang, entry, ex.form) };
}

/**
 * Fields for Library.addWord from a look-up result and the full entry of its word.
 * result: one of Dictionary.lookup()'s results; entry: Dictionary.entry(result.lemma.id).
 */
export function wordFields(lang, result, entry, { context = '', source = 'select', meaning } = {}) {
  const lemma = entry || result.lemma;
  const form = result.form && lang.fold(result.form) !== lang.fold(lemma.word) ? result.form : '';
  const conj = entry?.table || null;
  return {
    text: lemma.word,
    meaning: meaning ?? lemma.meaning,
    pos: lemma.pos,
    posLabel: lang.POS_LABEL[lemma.pos] || lemma.pos,
    g: lemma.g || '',
    lemmaId: lemma.id,
    lemma: lemma.word,
    conj: lemma.conj || '',
    form,
    formNote: form ? formNote(lang, lemma, form) : '',
    keyForms: conj ? keyForms(lang, conj) : '',
    example: pickExample(lang, entry, form || lemma.word),
    context: String(context || '').slice(0, 300),
    source,
    // the word family, so look-alikes can be spaced out
    fam: entry?.family ? [...entry.family.b, ...entry.family.d, ...entry.family.s].map((x) => x.id) : undefined,
  };
}

/** Fields for a phrase kept as is ("te marco más tarde"), with the meaning typed in. */
export function phraseFields(text, meaning, { source = 'select', context = '', literal = '' } = {}) {
  return { text: String(text || '').trim(), meaning: String(meaning || '').trim(), literal: String(literal || '').trim(), pos: 'phrase', posLabel: 'phrase', source, context };
}
