// SPDX-License-Identifier: GPL-3.0-only
// The dictionary file's tables. Every language's dictionary uses the same ones.
//   lemma     one row per word and part of speech: meanings (JSON), how common (rank),
//             gender, conjugation template (verbs), short etymology, family (JSON)
//   form      forms a look-up can't work out by itself -> their base word
//   sentence  example sentences (Spanish, English, Tatoeba number)
//   example   which sentences show which word, and the form used there
//   txt       sentences that work as a text message to someone, by word (q: a question), for the
//             text-style notifications; scripts/dict/chat.mjs picks them
//   freq      for forms that belong to several words: how often each one is meant
//   en        English words of the meanings -> the words they belong to (English to Spanish;
//             src/core/english-index.js makes the rows)
//   meta      version, sources, credits

export const SCHEMA = `
  CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
  CREATE TABLE lemma(
    id INTEGER PRIMARY KEY,
    word TEXT NOT NULL,
    norm TEXT NOT NULL,
    pos TEXT NOT NULL,
    rank INTEGER,
    g TEXT,
    senses TEXT NOT NULL,
    conj TEXT,
    etym TEXT,
    fam TEXT
  );
  CREATE TABLE form(norm TEXT NOT NULL, lemma INTEGER NOT NULL, PRIMARY KEY(norm, lemma)) WITHOUT ROWID;
  CREATE TABLE sentence(id INTEGER PRIMARY KEY, es TEXT NOT NULL, en TEXT NOT NULL, tid INTEGER);
  CREATE TABLE example(lemma INTEGER NOT NULL, sentence INTEGER NOT NULL, form TEXT, ord INTEGER, PRIMARY KEY(lemma, sentence)) WITHOUT ROWID;
  CREATE TABLE txt(lemma INTEGER NOT NULL, sentence INTEGER NOT NULL, form TEXT, q INTEGER NOT NULL, ord INTEGER, PRIMARY KEY(lemma, sentence)) WITHOUT ROWID;
  CREATE TABLE freq(norm TEXT NOT NULL, lemma INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(norm, lemma)) WITHOUT ROWID;
  CREATE TABLE en(term TEXT NOT NULL, lemma INTEGER NOT NULL, s INTEGER NOT NULL, k INTEGER NOT NULL, PRIMARY KEY(term, lemma, s, k)) WITHOUT ROWID;
`;
export const INDEXES = 'CREATE INDEX lemma_norm ON lemma(norm);';
