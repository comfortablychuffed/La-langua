// SPDX-License-Identifier: GPL-3.0-only
//
// The languages the app knows. Each is a module with the same exports as lang/es/index.js and a
// dictionary file named after its code (es.db). Adding a language: a folder here, an entry
// below, and a dictionary build script in scripts/dict/.

import * as es from './es/index.js';

export const LANGUAGES = { es };

export function language(code) {
  return LANGUAGES[code] || es;
}
