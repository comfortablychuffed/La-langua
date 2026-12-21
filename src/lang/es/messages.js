// SPDX-License-Identifier: GPL-3.0-only
//
// Spanish for the text-style practice notifications: names for who's texting, and everyday
// messages built around a word for when there's no prompt pack or example sentence for it.
// {w} is the word; {the} its article (el/la), {a} un/una; "de el" and "a el" become del, al.

export const SENDERS = ['Sofía', 'Mateo', 'Valeria', 'Diego', 'Camila', 'Santiago', 'Lucía', 'Emiliano', 'Ximena', 'Andrés', 'Regina', 'Leonardo'];

export const MESSAGE_TEMPLATES = {
  question: {
    verb: ['¿Cuándo fue la última vez que tuviste que {w}?', 'Oye, ¿a ti te gusta {w}?', '¿Qué necesitas para {w}?', '¿Con quién te gustaría {w} este fin?'],
    noun: ['¿Qué piensas de {the} {w}?', 'Oye, ¿qué opinas de {the} {w}?', '¿Tienes {a} {w}?'],
    adj: ['¿Conoces a alguien muy {w}?', '¿Qué es lo más {w} que has visto?'],
    any: ['¿Qué es lo primero que se te viene a la mente con «{w}»?', '¿Cómo usarías «{w}» para contarme algo de tu día?'],
  },
  comment: {
    verb: ['Hoy tengo que {w} y la verdad no tengo ganas.', 'Ayer intenté {w} y me salió fatal.', 'Nunca he sabido {w} bien.', 'Mañana voy a {w}, ya te contaré.'],
    noun: ['Estoy pensando en {the} {w}.', 'Hoy me acordé de {the} {w}.', 'No sé qué hacer con {the} {w}.'],
    adj: ['Hoy todo está muy {w}, ¿no?', 'Mi vecino es muy {w}.'],
    any: ['Hoy escuché «{w}» tres veces.', 'Me encanta la palabra «{w}».'],
  },
};

/**
 * Fills a template: "{the} {w}" with el/la, and del/al where Spanish joins them. refl: the
 * pronoun for a reflexive verb, by who does it (te in a question to you, me when the texter
 * talks about themselves): quedarse -> "tuviste que quedarte".
 */
export function fillTemplate(t, { word, the = '', a = '', refl = '' }) {
  const w = refl && /se$/.test(word) && !/\s/.test(word) ? word.slice(0, -2) + refl : word;
  return t
    .replace(/\{the\}\s*/g, the ? `${the} ` : '')
    .replace(/\{a\}\s*/g, a ? `${a} ` : '')
    .replace(/\{w\}/g, w)
    .replace(/\bde el\b/g, 'del')
    .replace(/\ba el\b/g, 'al');
}
