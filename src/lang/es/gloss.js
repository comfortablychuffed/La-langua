// SPDX-License-Identifier: GPL-3.0-only
//
// Spanish, word for word: what the little words mean in a literal reading (the dictionary's
// first meaning of "la" is a grammar note), common two- and three-word phrases, how the
// tenses map to English, and which nearby words change a reading ("la" before a verb is
// "her", before a noun "the"). Used by src/core/gloss.js.

/** One reading each, or "article|pronoun" readings picked by the next word. */
export const FUNCTION_GLOSS = {
  el: 'the', la: 'the|her', los: 'the|them', las: 'the|them', lo: 'the|it', un: 'a', una: 'a', unos: 'some', unas: 'some',
  al: 'to the', del: 'of the',
  de: 'of', a: 'to', en: 'in', con: 'with', sin: 'without', por: 'for', para: 'for', sobre: 'on', entre: 'between',
  hasta: 'until', desde: 'from', hacia: 'toward', según: 'according to', contra: 'against', bajo: 'under', durante: 'during', tras: 'after',
  y: 'and', e: 'and', o: 'or', u: 'or', ni: 'nor', pero: 'but', sino: 'but rather', que: 'that', si: 'if', sí: 'yes', no: 'not',
  como: 'like', cuando: 'when', donde: 'where', porque: 'because', aunque: 'although', mientras: 'while', pues: 'well',
  me: 'me', te: 'you', se: '(self)', nos: 'us', os: 'you', le: 'to him/her', les: 'to them',
  mi: 'my', mis: 'my', tu: 'your', tus: 'your', su: 'his/her', sus: 'their', nuestro: 'our', nuestra: 'our', nuestros: 'our', nuestras: 'our',
  yo: 'I', tú: 'you', vos: 'you', él: 'he', ella: 'she', usted: 'you', nosotros: 'we', nosotras: 'we', ellos: 'they', ellas: 'they',
  ustedes: 'you all', mí: 'me', ti: 'you', conmigo: 'with me', contigo: 'with you',
  este: 'this', esta: 'this', estos: 'these', estas: 'these', ese: 'that', esa: 'that', esos: 'those', esas: 'those',
  esto: 'this', eso: 'that', aquel: 'that', aquella: 'that', aquello: 'that',
  muy: 'very', más: 'more', menos: 'less', ya: 'already', todavía: 'still', aún: 'still', también: 'also', tampoco: 'neither',
  aquí: 'here', acá: 'here', allí: 'there', allá: 'there', ahí: 'there', hoy: 'today', ayer: 'yesterday', bien: 'well', mal: 'badly',
  tan: 'so', siempre: 'always', nunca: 'never', solo: 'only', sólo: 'only',
  qué: 'what', quién: 'who', quiénes: 'who', cuál: 'which', cuáles: 'which', cómo: 'how', dónde: 'where', cuándo: 'when',
  cuánto: 'how much', cuánta: 'how much', cuántos: 'how many', cuántas: 'how many', adónde: 'where to',
  todo: 'all', toda: 'all', todos: 'all', todas: 'all', nada: 'nothing', algo: 'something', alguien: 'someone', nadie: 'nobody',
  cada: 'each', otro: 'other', otra: 'other', otros: 'others', otras: 'others', mismo: 'same', misma: 'same',
  mucho: 'a lot', mucha: 'much', muchos: 'many', muchas: 'many', poco: 'a little', poca: 'little', pocos: 'few', pocas: 'few',
  hay: 'there is',
};

/** Phrases read as one: "lo que" is "what", not "it that". */
export const PHRASE_GLOSS = {
  'lo que': 'what', 'a veces': 'sometimes', 'por favor': 'please', 'de nuevo': 'again', 'otra vez': 'again', 'sin embargo': 'however',
  'por eso': "that's why", 'tal vez': 'maybe', 'a lo mejor': 'maybe', 'hay que': 'one has to', 'antes de': 'before', 'después de': 'after',
  'además de': 'besides', 'cerca de': 'near', 'lejos de': 'far from', 'dentro de': 'inside', 'fuera de': 'outside', 'acerca de': 'about',
  'en vez de': 'instead of', 'a través de': 'through', 'a pesar de': 'despite', 'por fin': 'finally', 'al final': 'in the end',
  'de repente': 'suddenly', 'por supuesto': 'of course', 'sobre todo': 'above all', 'ya no': 'no longer', 'todavía no': 'not yet',
  'a la vez': 'at the same time', 'de hecho': 'in fact', 'en cambio': 'on the other hand', 'por lo menos': 'at least',
  'al menos': 'at least', 'más o menos': 'more or less', 'ahora mismo': 'right now', 'cada vez': 'each time', 'de vez en cuando': 'now and then',
};

/** The object pronouns that can hang on the end of a verb (dámelo). */
export const CLITIC_GLOSS = { me: 'me', te: 'you', se: '(self)', nos: 'us', os: 'you', lo: 'it', la: 'her', los: 'them', las: 'them', le: 'to him/her', les: 'to them' };

/** Words before a noun: after them, "pago" is the payment, not "I pay". */
export const DETERMINERS = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'al', 'del', 'mi', 'mis', 'tu', 'tus', 'su', 'sus', 'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'esos', 'esas', 'aquel', 'aquella', 'nuestro', 'nuestra', 'nuestros', 'nuestras', 'cada', 'otro', 'otra', 'otros', 'otras', 'mucho', 'mucha', 'muchos', 'muchas']);

/** Words that already say who does it: after them, "yo tengo" is "I have", not "I I have". */
export const SUBJECT_PRONOUNS = new Set(['yo', 'tú', 'vos', 'él', 'ella', 'usted', 'nosotros', 'nosotras', 'vosotros', 'vosotras', 'ellos', 'ellas', 'ustedes']);

/** Before an infinitive: "a comer" is "to eat"; "sin comer" is "without eating". */
export const BEFORE_INFINITIVE = { a: 'to', para: 'to', de: 'ing', sin: 'ing', por: 'ing', en: 'ing', al: 'ing', 'antes de': 'ing', 'después de': 'ing', 'en vez de': 'ing', 'además de': 'ing', 'a pesar de': 'ing' };

const TENSE = { pres: 'present', pret: 'past', impf: 'past', fut: 'future', cond: 'conditional', sp: 'subjunctive', si: 'subjunctive', sis: 'subjunctive', sf: 'subjunctive', ia: 'command', in: 'command', ger: 'gerund', pp: 'participle', inf: 'infinitive' };
const PERSON = { '1s': '1s', '2s': '2s', '2v': '2s', '3s': '3s', '1p': '1p', '2p': '2p', '3p': '3p' };

/** "pret.1s" -> {tense: "past", person: "1s"}, for English. */
export function englishSlot(slot) {
  const [t, p] = String(slot || '').split('.');
  return { tense: TENSE[t] || 'infinitive', person: PERSON[p] || '3s' };
}

/**
 * The reading of a little word with two ("the|her"), from the words around it. next / prev:
 * {norm, pos, verb (a verb form), lemma}; before: the words just before, lower case. Returns one reading.
 */
export function pickReading(norm, readings, { next = null, prev = null, before = [] } = {}) {
  const [first, second] = readings.split('|');
  if (!second) {
    // "más alto que yo": than; "tengo que salir": to
    if (norm === 'que' && before.some((b) => b === 'más' || b === 'menos')) return 'than';
    if (norm === 'que' && prev && prev.lemma === 'tener' && next?.verb) return 'to';
    return first;
  }
  // la/lo/los/las: an object pronoun before a verb or at the end ("la vi", "dámela"), else "the"
  if (!next || next.verb) return second;
  return first;
}
