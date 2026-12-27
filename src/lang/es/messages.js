// SPDX-License-Identifier: GPL-3.0-only
//
// Spanish for the text-style practice notifications: names for who's texting, and everyday
// messages that ask you to use a word, for when there's no prompt pack and no real sentence for
// it. They only ever name the word («pedir»), so they read right with any word. Nothing here
// drops a word into a ready-made sentence: that's how "¿Con quién te gustaría exigir este fin?"
// happened.

export const SENDERS = ['Sofía', 'Mateo', 'Valeria', 'Diego', 'Camila', 'Santiago', 'Lucía', 'Emiliano', 'Ximena', 'Andrés', 'Regina', 'Leonardo'];

export const MESSAGE_TEMPLATES = {
  question: [
    '¿Cómo usarías «{w}» para contarme algo de tu día?',
    '¿Qué es lo primero que se te viene a la mente con «{w}»?',
    '¿Me das un ejemplo con «{w}»?',
    '¿Cuándo fue la última vez que dijiste «{w}»?',
    '¿Cómo le explicarías «{w}» a un niño?',
  ],
  comment: [
    'Te reto a usar «{w}» en una frase.',
    'Necesito una frase con «{w}». ¡Ayúdame!',
    'Cuéntame algo usando «{w}».',
    'Hoy aprendí «{w}», pero no se me ocurre ningún ejemplo.',
  ],
};

export function fillTemplate(t, word) {
  return t.replace(/\{w\}/g, word);
}
