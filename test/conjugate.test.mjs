// SPDX-License-Identifier: GPL-3.0-only
// The conjugation engine on verbs every learner meets. (The dictionary build also checks it
// against all of Wiktionary's verb forms; this is the quick, readable part.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { conjugate, syllables } from '../src/lang/es/conjugate.js';
import { formFor } from '../src/lang/es/index.js';

const P = ['1s', '2s', '3s', '1p', '3p'];
const row = (inf, spec, tense) => P.map((p) => formFor(conjugate(inf, spec), tense, p)).join(' ');

test('regular -ar, -er, -ir', () => {
  assert.equal(row('hablar', '', 'pres'), 'hablo hablas habla hablamos hablan');
  assert.equal(row('comer', '', 'pret'), 'comí comiste comió comimos comieron');
  assert.equal(row('vivir', '', 'impf'), 'vivía vivías vivía vivíamos vivían');
  assert.equal(row('hablar', '', 'fut'), 'hablaré hablarás hablará hablaremos hablarán');
  assert.equal(row('comer', '', 'cond'), 'comería comerías comería comeríamos comerían');
  assert.equal(row('vivir', '', 'sp'), 'viva vivas viva vivamos vivan');
  assert.equal(row('hablar', '', 'si'), 'hablara hablaras hablara habláramos hablaran');
  const c = conjugate('hablar');
  assert.deepEqual([c.forms['pres.2v'][0], c.forms['ia.2v'][0], c.forms['pres.2p'][0], c.forms['ia.2p'][0]], ['hablás', 'hablá', 'habláis', 'hablad']);
  assert.equal(c.forms.ger[0], 'hablando');
  assert.equal(c.forms.pp[0], 'hablado');
});

test('stem changes', () => {
  assert.equal(row('pensar', '{{es-conj|<ie>}}', 'pres'), 'pienso piensas piensa pensamos piensan');
  assert.equal(row('contar', '{{es-conj|<ue>}}', 'sp'), 'cuente cuentes cuente contemos cuenten');
  assert.equal(row('pedir', '{{es-conj|<i>}}', 'pret'), 'pedí pediste pidió pedimos pidieron');
  assert.equal(row('sentir', '{{es-conj|<ie-i>}}', 'sp'), 'sienta sientas sienta sintamos sientan');
  assert.equal(row('dormir', '{{es-conj|<ue-u>}}', 'pret'), 'dormí dormiste durmió dormimos durmieron');
  assert.equal(row('jugar', '{{es-conj|<ue>}}', 'sp'), 'juegue juegues juegue juguemos jueguen');
  assert.equal(row('seguir', '{{es-conj|<i>}}', 'pres'), 'sigo sigues sigue seguimos siguen');
  assert.equal(conjugate('dormir', '{{es-conj|<ue-u>}}').forms.ger[0], 'durmiendo');
  assert.equal(row('empezar', '{{es-conj|<ie>}}', 'sp'), 'empiece empieces empiece empecemos empiecen');
  assert.equal(row('enviar', '{{es-conj|<í>}}', 'pres'), 'envío envías envía enviamos envían');
  assert.equal(row('continuar', '{{es-conj|<ú>}}', 'pres'), 'continúo continúas continúa continuamos continúan');
  assert.equal(row('oler', '{{es-conj|<hue>}}', 'pres'), 'huelo hueles huele olemos huelen');
  assert.equal(row('adquirir', '{{es-conj|<ie>}}', 'pres'), 'adquiero adquieres adquiere adquirimos adquieren');
});

test('spelling changes', () => {
  assert.equal(formFor(conjugate('buscar'), 'pret', '1s'), 'busqué');
  assert.equal(formFor(conjugate('llegar'), 'pret', '1s'), 'llegué');
  assert.equal(formFor(conjugate('averiguar'), 'pret', '1s'), 'averigüé');
  assert.equal(formFor(conjugate('conocer'), 'pres', '1s'), 'conozco');
  assert.equal(formFor(conjugate('vencer'), 'pres', '1s'), 'venzo');
  assert.equal(formFor(conjugate('coger'), 'pres', '1s'), 'cojo');
  assert.equal(formFor(conjugate('distinguir'), 'pres', '1s'), 'distingo');
  assert.equal(row('construir', '', 'pres'), 'construyo construyes construye construimos construyen');
  assert.equal(row('leer', '', 'pret'), 'leí leíste leyó leímos leyeron');
  assert.equal(conjugate('leer').forms.ger[0], 'leyendo');
  assert.equal(formFor(conjugate('tañer'), 'pret', '3s'), 'tañó');
  assert.equal(row('reír', '{{es-conj|<í>}}', 'pret'), 'reí reíste rio reímos rieron');
  assert.equal(row('huir', '', 'pret'), 'hui huiste huyó huimos huyeron');
});

test('irregular verbs (the stems in the conjugation decks)', () => {
  assert.equal(row('ser', '', 'pres'), 'soy eres es somos son');
  assert.equal(row('ir', '', 'pres'), 'voy vas va vamos van');
  assert.equal(row('ir', '', 'impf'), 'iba ibas iba íbamos iban');
  assert.equal(row('estar', '', 'pret'), 'estuve estuviste estuvo estuvimos estuvieron');
  assert.equal(row('tener', '', 'pret'), 'tuve tuviste tuvo tuvimos tuvieron');
  assert.equal(row('hacer', '', 'pret'), 'hice hiciste hizo hicimos hicieron');
  assert.equal(row('venir', '', 'pret'), 'vine viniste vino vinimos vinieron');
  assert.equal(row('poner', '', 'pret'), 'puse pusiste puso pusimos pusieron');
  assert.equal(row('decir', '', 'pret'), 'dije dijiste dijo dijimos dijeron');
  assert.equal(row('traer', '', 'pret'), 'traje trajiste trajo trajimos trajeron');
  assert.equal(row('poder', '', 'pret'), 'pude pudiste pudo pudimos pudieron');
  assert.equal(row('querer', '', 'pret'), 'quise quisiste quiso quisimos quisieron');
  assert.equal(row('saber', '', 'pret'), 'supe supiste supo supimos supieron');
  assert.equal(row('andar', '', 'pret'), 'anduve anduviste anduvo anduvimos anduvieron');
  assert.equal(row('conducir', '', 'pret'), 'conduje condujiste condujo condujimos condujeron');
  assert.equal(row('dar', '', 'pret'), 'di diste dio dimos dieron');
  assert.equal(row('ver', '', 'pret'), 'vi viste vio vimos vieron');
  assert.equal(row('tener', '', 'fut'), 'tendré tendrás tendrá tendremos tendrán');
  assert.equal(row('decir', '', 'cond'), 'diría dirías diría diríamos dirían');
  assert.equal(row('haber', '', 'sp'), 'haya hayas haya hayamos hayan');
  assert.equal(row('saber', '', 'sp'), 'sepa sepas sepa sepamos sepan');
  assert.equal(row('caber', '', 'pres'), 'quepo cabes cabe cabemos caben');
  assert.equal(row('oír', '', 'pres'), 'oigo oyes oye oímos oyen');
  assert.equal(row('salir', '', 'fut'), 'saldré saldrás saldrá saldremos saldrán');
  assert.equal(row('ser', '', 'si'), 'fuera fueras fuera fuéramos fueran');
  assert.deepEqual(['tener', 'poner', 'hacer', 'decir', 'salir', 'venir', 'ir', 'ser'].map((v) => formFor(conjugate(v), 'ia', '2s')), ['ten', 'pon', 'haz', 'di', 'sal', 'ven', 've', 'sé']);
  assert.deepEqual(['hacer', 'decir', 'poner', 'ver', 'escribir', 'abrir', 'volver', 'morir', 'romper', 'resolver'].map((v) => conjugate(v).forms.pp[0]), ['hecho', 'dicho', 'puesto', 'visto', 'escrito', 'abierto', 'vuelto', 'muerto', 'roto', 'resuelto']);
});

test('compounds of irregular verbs keep their accents', () => {
  assert.equal(formFor(conjugate('contener'), 'ia', '2s'), 'contén');
  assert.equal(formFor(conjugate('suponer'), 'pres', '1s'), 'supongo');
  assert.equal(formFor(conjugate('suponer'), 'ia', '2s'), 'supón');
  assert.equal(row('prever', '', 'pres'), 'preveo prevés prevé prevemos prevén');
  assert.equal(formFor(conjugate('satisfacer'), 'pret', '3s'), 'satisfizo');
  assert.equal(formFor(conjugate('predecir'), 'ia', '2s'), 'predice');
  assert.equal(formFor(conjugate('bendecir'), 'fut', '1s'), 'bendeciré');
});

test('built tenses', () => {
  const c = conjugate('hablar');
  assert.equal(formFor(c, 'perf', '1s'), 'he hablado');
  assert.equal(formFor(c, 'perf', '3s'), 'ha hablado');
  assert.equal(formFor(c, 'plup', '1p'), 'habíamos hablado');
  assert.equal(formFor(c, 'prog', '1s'), 'estoy hablando');
  assert.equal(formFor(c, 'in', '2s'), 'no hables');
  assert.equal(formFor(c, 'ia', '1s'), null);
});

test('idioms and reflexive verbs conjugate the verb inside', () => {
  const a = conjugate('acordarse', '{{es-conj|<ue>}}');
  assert.equal(a.reflexive, true);
  assert.equal(a.forms['pres.1s'][0], 'acuerdo');
  const b = conjugate('arreglárselas');
  assert.equal(b.inf, 'arreglar');
  assert.equal(b.objectPron, 'las');
});

test('syllables', () => {
  assert.equal(syllables('fie'), 1);
  assert.equal(syllables('raí'), 2);
  assert.equal(syllables('boyáis'), 2);
});

test('reflexive verbs and idioms carry their pronouns, commands with the right accents', async () => {
  const L = await import('../src/lang/es/index.js');
  const cell = (inf, spec, slot) => L.formFor(L.conjugate(inf, spec), ...slot.split('.'));
  assert.equal(cell('quedarse', '', 'pres.1s'), 'me quedo');
  assert.equal(cell('quedarse', '', 'ia.2s'), 'quédate');
  assert.equal(cell('quedarse', '', 'ia.1p'), 'quedémonos');
  assert.equal(cell('quedarse', '', 'ia.2p'), 'quedaos');
  assert.equal(cell('quedarse', '', 'ia.3p'), 'quédense');
  assert.equal(cell('quedarse', '', 'in.2s'), 'no te quedes');
  assert.equal(cell('quedarse', '', 'perf.1s'), 'me he quedado');
  assert.equal(cell('irse', '', 'ia.2s'), 'vete');
  assert.equal(cell('irse', '', 'ia.2p'), 'idos');
  assert.equal(cell('irse', '', 'ia.1p'), 'vámonos');
  assert.equal(cell('vestirse', '{{es-conj|<i>}}', 'ia.2p'), 'vestíos');
  assert.equal(cell('reírse', '', 'ia.2s'), 'ríete');
  assert.equal(cell('pagarla', '', 'pres.1s'), 'la pago');
  assert.equal(cell('pagarla', '', 'ia.2s'), 'págala');
  assert.equal(cell('arreglárselas', '', 'pres.1s'), 'me las arreglo');
  assert.equal(L.attachPronouns('da', ['me', 'lo'], '2s'), 'dámelo');
  assert.equal(L.attachPronouns('dé', ['me'], '3s'), 'deme');
  assert.equal(L.attachPronouns('demos', ['se', 'lo'], '1p'), 'démoselo');
  assert.equal(L.attachPronouns('di', ['me'], '2s'), 'dime');
  // plain verbs are unchanged
  assert.equal(cell('quedar', '', 'ia.2s'), 'queda');
  assert.equal(cell('dar', '', 'in.2s'), 'no des');
});
