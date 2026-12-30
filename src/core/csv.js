// SPDX-License-Identifier: GPL-3.0-only
//
// CSV in and out, in the format of the Spanish vocabulary files:
//   category, spanish, true_english, literal_translation, also_used_as, part_of_speech, notes, date_added
// Older files with other columns (english first, no category) are read too: columns are found
// by their names.

/** Parses CSV text (quotes, commas and line breaks inside quotes) into rows of strings. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const s = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

function csvField(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows) {
  return rows.map((r) => r.map(csvField).join(',')).join('\n') + '\n';
}

export const COLUMNS = ['category', 'spanish', 'true_english', 'literal_translation', 'also_used_as', 'part_of_speech', 'notes', 'date_added'];

// header names -> field
const HEADERS = {
  category: 'category', group: 'category', deck: 'category',
  spanish: 'text', español: 'text', espanol: 'text', es: 'text', word: 'text', front: 'text', target: 'text', term: 'text',
  true_english: 'meaning', english: 'meaning', meaning: 'meaning', translation: 'meaning', en: 'meaning', back: 'meaning', definition: 'meaning',
  literal_translation: 'literal', literal: 'literal',
  also_used_as: 'alsoUsedAs', also: 'alsoUsedAs', uses: 'alsoUsedAs',
  part_of_speech: 'pos', pos: 'pos', type: 'pos',
  notes: 'notes', note: 'notes', example: 'notes', examples: 'notes',
  date_added: 'date', date: 'date', added: 'date',
};

/**
 * Rows of a vocabulary CSV -> [{text, meaning, literal, alsoUsedAs, pos, notes, category, date}].
 * Without a header row, the first two columns are taken as Spanish, English.
 */
export function readVocab(text) {
  const rows = parseCsv(text);
  if (!rows.length) return { items: [], columns: [] };
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const known = head.map((h) => HEADERS[h] || null);
  const hasHeader = known.filter(Boolean).length >= 2 && known.includes('text');
  const map = hasHeader ? known : ['text', 'meaning'];
  const items = [];
  for (const r of hasHeader ? rows.slice(1) : rows) {
    const it = { text: '', meaning: '', literal: '', alsoUsedAs: '', pos: '', notes: '', category: '', date: '' };
    map.forEach((field, i) => {
      if (field && r[i] !== undefined && !it[field]) it[field] = r[i].trim();
    });
    if (!it.text) continue;
    items.push(it);
  }
  return { items, columns: map.filter(Boolean) };
}

/** Words -> CSV text in the vocabulary format. */
export function writeVocab(words) {
  const rows = [COLUMNS];
  for (const w of words) {
    rows.push([
      w.category || '',
      w.text,
      w.meaning || '',
      w.literal || '',
      w.alsoUsedAs || '',
      w.posLabel || w.pos || '',
      w.notes || '',
      w.dateAdded || '',
    ]);
  }
  return toCsv(rows);
}

/** "spanish_core_300_5.13.26.csv" -> "Core 300": a list name from a file name. */
export function listNameFromFile(name) {
  let n = String(name || '').replace(/\.[a-z][a-z0-9]*$/i, '');
  n = n.replace(/\s*\(\d+\)$/, ''); // "words (1)": downloaded twice
  n = n.replace(/^(spanish|espanol|español)[_\s-]+/i, '');
  n = n.replace(/[_\s-]*\d{1,2}[._-]\d{1,2}[._-]\d{2,4}([_\s-]\d{3,4})?$/, ''); // a date at the end, with a time (12.28.26-1535)
  n = n.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n) return 'Imported';
  return n.charAt(0).toUpperCase() + n.slice(1);
}
