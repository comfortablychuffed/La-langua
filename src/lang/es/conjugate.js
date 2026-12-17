// SPDX-License-Identifier: GPL-3.0-only
//
// Spanish verb conjugation. Follows Wiktionary's {{es-conj}}: an infinitive plus the stem
// changes written in the template (<ie>, <ue>, <i>, <ie-i>, <ue-u>, <í>, <ú>, <hue>, <ye>,
// variants such as <ie,+>), and the irregular verbs Wiktionary knows by name (ser, ir, tener
// and its compounds ...). The dictionary build checks the result against every verb form
// Wiktionary lists, so a mistake here shows up as a failed check, not as a wrong table.
//
// Slots: "<tense>.<person>" with tense pres (present), pret (preterite), impf (imperfect),
// fut (future), cond (conditional), sp (present subjunctive), si (imperfect subjunctive -ra),
// sis (imperfect subjunctive -se), sf (future subjunctive, archaic), ia (command); person
// 1s yo, 2s tú, 2v vos, 3s él/ella/usted, 1p nosotros, 2p vosotros, 3p ellos/ellas/ustedes.
// Also inf, ger (gerund), pp (participle) and pp.fs / pp.mp / pp.fp (its other endings).

export const PERSONS = ['1s', '2s', '2v', '3s', '1p', '2p', '3p'];
export const TENSES = ['pres', 'pret', 'impf', 'fut', 'cond', 'sp', 'si', 'sis', 'sf'];

const END = {
  ar: {
    pres: ['o', 'as', 'ás', 'a', 'amos', 'áis', 'an'],
    pret: ['é', 'aste', 'aste', 'ó', 'amos', 'asteis', 'aron'],
    impf: ['aba', 'abas', 'abas', 'aba', 'ábamos', 'abais', 'aban'],
    sp: ['e', 'es', 'és', 'e', 'emos', 'éis', 'en'],
    si: ['ara', 'aras', 'aras', 'ara', 'áramos', 'arais', 'aran'],
    sis: ['ase', 'ases', 'ases', 'ase', 'ásemos', 'aseis', 'asen'],
    sf: ['are', 'ares', 'ares', 'are', 'áremos', 'areis', 'aren'],
    ia2v: 'á',
    ger: 'ando',
    pp: 'ado',
  },
  er: {
    pres: ['o', 'es', 'és', 'e', 'emos', 'éis', 'en'],
    pret: ['í', 'iste', 'iste', 'ió', 'imos', 'isteis', 'ieron'],
    impf: ['ía', 'ías', 'ías', 'ía', 'íamos', 'íais', 'ían'],
    sp: ['a', 'as', 'ás', 'a', 'amos', 'áis', 'an'],
    si: ['iera', 'ieras', 'ieras', 'iera', 'iéramos', 'ierais', 'ieran'],
    sis: ['iese', 'ieses', 'ieses', 'iese', 'iésemos', 'ieseis', 'iesen'],
    sf: ['iere', 'ieres', 'ieres', 'iere', 'iéremos', 'iereis', 'ieren'],
    ia2v: 'é',
    ger: 'iendo',
    pp: 'ido',
  },
};
END.ir = { ...END.er, pres: ['o', 'es', 'ís', 'e', 'imos', 'ís', 'en'], ia2v: 'í' };

const FUT = ['é', 'ás', 'ás', 'á', 'emos', 'éis', 'án'];
const COND = ['ía', 'ías', 'ías', 'ía', 'íamos', 'íais', 'ían'];
// Preterite endings after a strong (irregular) stem: tuve, tuvo; dijeron after j.
const STRONG = ['e', 'iste', 'iste', 'o', 'imos', 'isteis', 'ieron'];

// Where the stem carries the stress (pienso, piense, piensa) ...
const STRESSED = { pres: ['1s', '2s', '3s', '3p'], sp: ['1s', '2s', '3s', '3p'] };
// ... and where -ir verbs such as pedir, sentir, dormir raise e to i and o to u.
const RAISED = { pret: ['3s', '3p'], sp: ['1p', '2p', '2v'], si: PERSONS, sis: PERSONS, sf: PERSONS };

const VOWELS = 'aeiouáéíóúü';
const isVowel = (c) => c !== undefined && VOWELS.includes(c);
const ACUTE = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' };
const PLAIN = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u' };
const stripAcute = (s) => s.replace(/[áéíóú]/g, (c) => PLAIN[c]);

// ---- stem changes ----------------------------------------------------------------------

function lastIndexOfAny(s, chars) {
  for (let i = s.length - 1; i >= 0; i--) if (chars.includes(s[i])) return i;
  return -1;
}

/** Applies one vowel change to a stem: ie, ue, i, u, í, ú, hue, ye. */
function changeStem(stem, kind) {
  let i;
  switch (kind) {
    case 'ie':
      i = lastIndexOfAny(stem, 'ei'); // pens -> piens; adquir -> adquier
      if (i < 0) return stem;
      return stem.slice(0, i) + 'ie' + stem.slice(i + 1);
    case 'ue':
      i = lastIndexOfAny(stem.replace(/[gq]u$/, (m) => m[0] + '_'), 'ou'); // cont -> cuent; jug -> jueg
      if (i < 0) return stem;
      // agorar -> agüero, avergonzar -> avergüenzo: the g keeps its sound
      if (stem[i - 1] === 'g') return stem.slice(0, i) + 'üe' + stem.slice(i + 1);
      return stem.slice(0, i) + 'ue' + stem.slice(i + 1);
    case 'hue':
      i = lastIndexOfAny(stem, 'o');
      return i < 0 ? stem : stem.slice(0, i) + 'hue' + stem.slice(i + 1);
    case 'ye':
      i = lastIndexOfAny(stem, 'e');
      return i < 0 ? stem : stem.slice(0, i) + 'ye' + stem.slice(i + 1);
    case 'i':
      i = lastIndexOfAny(stem, 'e');
      return i < 0 ? stem : stem.slice(0, i) + 'i' + stem.slice(i + 1);
    case 'u':
      i = lastIndexOfAny(stem, 'o');
      return i < 0 ? stem : stem.slice(0, i) + 'u' + stem.slice(i + 1);
    case 'í':
      i = lastIndexOfAny(stem, 'i');
      return i < 0 ? stem : stem.slice(0, i) + 'í' + stem.slice(i + 1);
    case 'ú':
      i = lastIndexOfAny(stem, 'u');
      return i < 0 ? stem : stem.slice(0, i) + 'ú' + stem.slice(i + 1);
    default:
      return stem;
  }
}

// ---- syllables and written accents ------------------------------------------------------

/** Number of syllables (vowel groups), the way Spanish spelling counts them. */
export function syllables(word) {
  // qu and gu before e/i: the u is silent, part of the consonant
  const w = word.toLowerCase().replace(/([qg])u(?=[eiéí])/g, '$1');
  const strong = (x) => 'aeoáéóíú'.includes(x); // accented í/ú stand alone like a, e, o
  let count = 0;
  let prev = null; // previous vowel in the current group
  for (let i = 0; i < w.length; i++) {
    let c = w[i];
    if (c === 'y') {
      // before a vowel y is a consonant (boyáis); otherwise a vowel like i (hoy, muy)
      if (isVowel(w[i + 1])) {
        prev = null;
        continue;
      }
      c = 'i';
    } else if (!isVowel(c)) {
      prev = null;
      continue;
    }
    if (prev === null || (strong(prev) && strong(c))) count++; // a new group, or a hiatus
    prev = c;
  }
  return Math.max(count, 1);
}

/** One-syllable verb forms are written without an accent (fie, fio, rio, hui, vio), except dé, sé. */
function monosyllable(form) {
  if (!/[áéíóú]/.test(form)) return form;
  if (form === 'dé' || form === 'sé') return form;
  return syllables(form) === 1 ? stripAcute(form) : form;
}

/** Writes the accent a prefixed one-syllable form needs: pre+vé, con+tén, pro+pón, pre+vió. */
function accentAfterPrefix(base) {
  if (/[áéíóú]/.test(base)) return base;
  if (syllables(base) !== 1) return base;
  if (!/[aeiouns]$/.test(base)) return base;
  // the stressed vowel of the group: a strong one if there is one, else the last
  const vowels = [...base].map((c, i) => [c, i]).filter(([c]) => 'aeiou'.includes(c));
  if (!vowels.length) return base;
  const strongOne = vowels.find(([c]) => 'aeo'.includes(c));
  const [c, i] = strongOne || vowels[vowels.length - 1];
  return base.slice(0, i) + ACUTE[c] + base.slice(i + 1);
}

// ---- stem + ending, with spelling changes -----------------------------------------------

/**
 * Joins a stem and an ending the way Spanish spells it: busqué, llegué, empecé, averigüé,
 * venzo, conozco, cojo, distingo, delinco, construyo, leyó, leíste, tañó.
 */
function join(stem, ending, v) {
  if (!ending) return stem;
  const e0 = ending[0];
  const front = e0 === 'e' || e0 === 'é';
  const back = e0 === 'a' || e0 === 'á' || e0 === 'o' || e0 === 'ó';
  if (v.cls === 'ar') {
    if (front) {
      if (stem.endsWith('gu')) return stem.slice(0, -2) + 'gü' + ending;
      if (stem.endsWith('c')) return stem.slice(0, -1) + 'qu' + ending;
      if (stem.endsWith('g')) return stem.slice(0, -1) + 'gu' + ending;
      if (stem.endsWith('z')) return stem.slice(0, -1) + 'c' + ending;
    }
    return stem + ending;
  }
  // -er and -ir
  if (back) {
    if (stem.endsWith('gu') && v.inf.endsWith('guir')) return stem.slice(0, -2) + 'g' + ending;
    if (stem.endsWith('qu')) return stem.slice(0, -2) + 'c' + ending;
    if (stem.endsWith('g')) return stem.slice(0, -1) + 'j' + ending;
    if (stem.endsWith('c') && !v.keepC && !stem.endsWith('sc')) {
      const before = stem[stem.length - 2];
      if (isVowel(before) && !v.noZC) return stem.slice(0, -1) + 'zc' + ending;
      return stem.slice(0, -1) + 'z' + ending;
    }
  }
  // -uir (not -guir, -quir) and argüir: y before a, e, o
  if (v.uir && /[uüú]$/.test(stem)) {
    const s = stem.replace(/ü$/, 'u');
    if (e0 === 'a' || e0 === 'e' || e0 === 'o' || e0 === 'á' || e0 === 'é' || e0 === 'ó') return s + 'y' + ending;
    if (e0 === 'i' && isVowel(ending[1])) return s + 'y' + ending.slice(1);
    return stem + ending;
  }
  // a stem ending in a vowel (leer, caer, roer, oír): leyó, leyendo; leíste, leído
  if (isVowel(stem[stem.length - 1]) && e0 === 'i' && !/[gq]u$/.test(stem)) {
    if (isVowel(ending[1])) return stem + 'y' + ending.slice(1);
    if (!/[uü]$/.test(stem)) return stem + 'í' + ending.slice(1);
  }
  // after ñ and ll the i of -ió, -ieron, -iendo disappears: tañó, bulló
  if ((stem.endsWith('ñ') || stem.endsWith('ll')) && e0 === 'i' && isVowel(ending[1])) {
    return stem + ending.slice(1);
  }
  return stem + ending;
}

// ---- verbs Wiktionary conjugates by name ------------------------------------------------
//
// Each entry: re matches the infinitive (group 1 is a prefix, as in con+tener); the fields
// say what differs from a regular verb:
//   vowel / raise   stem change where the stem is stressed / where -ir verbs raise it
//   yo              present yo form; the present subjunctive is built on it (tengo -> tenga)
//   sub             present subjunctive stem when it isn't the yo form's (sé -> sep-)
//   pret            strong preterite stem (tuv-), with endings e, iste, o, imos, isteis, ieron
//   pret3s          preterite él form when it differs (hizo)
//   fut             future and conditional stem (tendr-)
//   ia              tú command (ten); pp participle (puesto); ger gerund (yendo)
//   pres / pretAll / sp / impf   whole tenses written out, persons in PERSONS order
//   ia2v            vos command
//   keepC / noZC    -cer/-cir verbs that keep c (hacer) or change it to z (cocer: cuezo)
// Prefixed forms of one-syllable words get their accent written: contén, prevé, predijo.

const IRREGULAR = [
  {
    re: /^()ser$/,
    pres: ['soy', 'eres', 'sos', 'es', 'somos', 'sois', 'son'],
    pretAll: ['fui', 'fuiste', 'fuiste', 'fue', 'fuimos', 'fuisteis', 'fueron'],
    impf: ['era', 'eras', 'eras', 'era', 'éramos', 'erais', 'eran'],
    sp: ['sea', 'seas', 'seás', 'sea', 'seamos', 'seáis', 'sean'],
    pretStem: 'fu',
    ia: 'sé',
    ia2v: 'sé',
  },
  {
    re: /^()ir$/,
    pres: ['voy', 'vas', 'vas', 'va', 'vamos', 'vais', 'van'],
    pretAll: ['fui', 'fuiste', 'fuiste', 'fue', 'fuimos', 'fuisteis', 'fueron'],
    impf: ['iba', 'ibas', 'ibas', 'iba', 'íbamos', 'ibais', 'iban'],
    sp: ['vaya', 'vayas', 'vayás', 'vaya', 'vayamos', 'vayáis', 'vayan'],
    pretStem: 'fu',
    ia: 've',
    ia2v: 'andá',
    ia1p: ['vamos', 'vayamos'],
    ger: 'yendo',
  },
  {
    re: /^()estar$/,
    pres: ['estoy', 'estás', 'estás', 'está', 'estamos', 'estáis', 'están'],
    sp: ['esté', 'estés', 'estés', 'esté', 'estemos', 'estéis', 'estén'],
    pret: 'estuv',
    ia: 'está',
  },
  {
    re: /^()haber$/,
    pres: ['he', 'has', 'has', ['ha', 'hay'], 'hemos', 'habéis', 'han'],
    sp: ['haya', 'hayas', 'hayás', 'haya', 'hayamos', 'hayáis', 'hayan'],
    pret: 'hub',
    fut: 'habr',
    ia: 'he',
  },
  {
    re: /^()dar$/,
    pres: ['doy', 'das', 'das', 'da', 'damos', 'dais', 'dan'],
    pretAll: ['di', 'diste', 'diste', 'dio', 'dimos', 'disteis', 'dieron'],
    sp: ['dé', 'des', 'des', 'dé', 'demos', 'deis', 'den'],
    pretStem: 'd',
    ia: 'da',
    ia2v: 'da',
  },
  {
    re: /^(pre|entre|re|ante|tras)?ver$/,
    pres: ['veo', 'ves', 'ves', 've', 'vemos', 'veis', 'ven'],
    pretAll: ['vi', 'viste', 'viste', 'vio', 'vimos', 'visteis', 'vieron'],
    impf: ['veía', 'veías', 'veías', 'veía', 'veíamos', 'veíais', 'veían'],
    sp: ['vea', 'veas', 'veás', 'vea', 'veamos', 'veáis', 'vean'],
    pretStem: 'v',
    ia: 've',
    ia2v: 've',
    pp: 'visto',
  },
  { re: /^(.*)tener$/, vowel: 'ie', yo: 'tengo', pret: 'tuv', fut: 'tendr', ia: 'ten' },
  { re: /^(.*)poner$/, yo: 'pongo', pret: 'pus', fut: 'pondr', ia: 'pon', pp: 'puesto' },
  { re: /^(.*)venir$/, vowel: 'ie', raise: 'i', yo: 'vengo', pret: 'vin', fut: 'vendr', ia: 'ven' },
  { re: /^(des|re|contra)?hacer$/, yo: 'hago', pret: 'hic', pret3s: 'hizo', fut: 'har', ia: 'haz', pp: 'hecho', keepC: true },
  // satisfacer, licuefacer, rarefacer, and the old facer
  { re: /^(.*)facer$/, yo: 'fago', pret: 'fic', pret3s: 'fizo', fut: 'far', ia: ['faz', 'face'], pp: 'fecho', keepC: true },
  { re: /^(?:ben|mal)decir$/, bendecir: true },
  { re: /^(pre|contra|des)decir$/, vowel: 'i', raise: 'i', yo: 'digo', pret: 'dij', fut: ['dir', 'decir'], ia: 'dice', pp: 'dicho', keepC: true },
  { re: /^(.*)decir$/, vowel: 'i', raise: 'i', yo: 'digo', pret: 'dij', fut: 'dir', ia: 'di', pp: 'dicho', keepC: true },
  { re: /^(.*)traer$/, yo: 'traigo', pret: 'traj' },
  { re: /^(|de|re)caer$/, yo: 'caigo' },
  { re: /^()raer$/, yo: ['raigo', 'rayo'] },
  { re: /^(cor)?roer$/, yo: ['roo', 'roigo', 'royo'] },
  {
    re: /^(.*)oír$/,
    pres: ['oigo', 'oyes', 'oís', 'oye', 'oímos', 'oís', 'oyen'],
    yo: 'oigo',
    ia: 'oye',
  },
  { re: /^(re)?saber$/, yo: 'sé', sub: 'sep', pret: 'sup', fut: 'sabr' },
  { re: /^()caber$/, yo: 'quepo', pret: 'cup', fut: 'cabr' },
  { re: /^(mal|bien|des)?querer$/, vowel: 'ie', pret: 'quis', fut: 'querr' },
  { re: /^()poder$/, vowel: 'ue', pret: 'pud', fut: 'podr', ger: 'pudiendo' },
  { re: /^(equi|pre)?valer$/, yo: 'valgo', fut: 'valdr', ia: ['val', 'vale'] },
  { re: /^(sobre|re)?salir$/, yo: 'salgo', fut: 'saldr', ia: 'sal' },
  { re: /^(des)?andar$/, pret: 'anduv' },
  { re: /^(.*)ducir$/, pret: 'duj' },
  { re: /^(.*)volver$/, vowel: 'ue', pp: 'vuelto' },
  { re: /^(.*)solver$/, vowel: 'ue', pp: 'suelto' },
  { re: /^(.*)scribir$/, pp: 'scrito' },
  { re: /^(re|entre)?abrir$/, pp: 'abierto' },
  { re: /^(.*)cubrir$/, pp: 'cubierto' },
  { re: /^(co|cor)?romper$/, pp: ['roto', 'rompido'] },
  { re: /^(re)?imprimir$/, pp: ['impreso', 'imprimido'] },
  { re: /^(pro)veer$/, pp: ['visto', 'veído'] },
  { re: /^(.*)morir$/, vowel: 'ue', raise: 'u', pp: 'muerto' },
  { re: /^(des)?asir$/, yo: 'asgo' },
  { re: /^(.*)cocer$/, vowel: 'ue', noZC: true },
  { re: /^(re)?mecer$/, noZC: true },
  { re: /^()soler$/, vowel: 'ue' },
  { re: /^(re)?elegir$/, vowel: 'i', pp: ['elegido', 'electo'] },
  { re: /^(re)?erguir$/, variants: [['i'], ['ye', 'i']] },
  { re: /^(ad|sub)?yacer$/, yo: ['yazco', 'yazgo', 'yago'], ia: ['yace', 'yaz'] },
];

// bendecir, maldecir: like decir, but the future and participle are regular
const BENDECIR = { vowel: 'i', raise: 'i', yo: 'digo', pret: 'dij', ia: 'dice', keepC: true };

function findIrregular(inf) {
  for (const def of IRREGULAR) {
    const m = def.re.exec(inf);
    if (!m) continue;
    if (def.bendecir) {
      // ben/mal (+ des): the prefix is everything before "decir"
      return { def: BENDECIR, prefix: inf.slice(0, -'decir'.length) };
    }
    return { def, prefix: m[1] || '' };
  }
  return null;
}

// ---- reading the template -----------------------------------------------------------------

/**
 * "<ie>" -> [["ie"]]; "<ie,+>" -> [["ie"], []]; "<ie-i>" -> [["ie","i"]];
 * "<ye[Spain],+[Latin America]>" -> variants in the order Latin America uses first.
 * Also flags such as only3s, only3sp, no_pres_stressed.
 */
export function parseSpec(spec) {
  const out = { variants: [[]], only: null, noPresStressed: false, explicit: false };
  if (!spec) return out;
  // one template, or several when a verb has more than one entry (aforar: regular and <ue>)
  const templates = spec.includes('{{') ? spec.match(/\{\{es-conj[^}]*\}\}/g) || [] : [spec];
  const variants = [];
  const lat = [];
  let sawPlain = false;
  for (const t of templates) {
    const m = /<([^>]*)>/.exec(t);
    if (!m) {
      sawPlain = true;
      continue;
    }
    out.explicit = true;
    parseParts(m[1], variants, lat, out);
  }
  const all = [...lat, ...variants];
  if (sawPlain && all.length && !all.some((v) => !v.length)) all.push([]);
  out.variants = all.length ? all : [[]];
  return out;
}

function parseParts(text, variants, lat, out) {
  const parts = text.split(',').map((s) => s.trim()).filter(Boolean);
  for (let p of parts) {
    const region = /\[([^\]]*)\]/.exec(p);
    p = p.replace(/\[[^\]]*\]/g, '').trim();
    const pieces = p.split('.').map((s) => s.trim());
    const changes = [];
    for (const piece of pieces) {
      if (piece === 'only3s') out.only = ['3s'];
      else if (piece === 'only3sp') out.only = ['3s', '3p'];
      else if (piece === 'no_pres_stressed') out.noPresStressed = true;
      else if (piece === '+' || piece === '') continue;
      else changes.push(...piece.split('-'));
    }
    if (!pieces.some((x) => ['only3s', 'only3sp', 'no_pres_stressed'].includes(x)) || changes.length || p === '+') {
      const v = changes;
      if (region && /latin/i.test(region[1])) lat.push(v);
      else variants.push(v);
    }
  }
}

// ---- conjugating ----------------------------------------------------------------------------

function addForm(forms, slot, form) {
  if (!form) return;
  const list = forms[slot] || (forms[slot] = []);
  if (!list.includes(form)) list.push(form);
}

/**
 * Conjugates one verb. spec: the {{es-conj}} template text or just "<ie>"; empty for a
 * regular verb. Returns { inf, base, reflexive, cls, irregular, forms: {slot: [forms]} }.
 */
export function conjugate(infinitive, spec = '') {
  let inf = String(infinitive).trim().toLowerCase();
  let reflexive = false;
  let objectPron = '';
  // an idiom with a pronoun attached (pagarla, arreglárselas, jugársela): conjugate the verb
  const obj = /^(.+?(?:ar|er|ir|ír))(se)?(me|te|nos|os|lo|la|los|las|le|les)$/.exec(inf.replace(/[áé](?=rse|r(?:me|te|nos|os|lo|la|los|las|le|les)$)/, (c) => PLAIN[c]));
  if (obj && inf.length > 5) {
    inf = obj[1];
    reflexive = !!obj[2];
    objectPron = obj[3];
  } else if (/(ar|er|ir|ír)se$/.test(inf) && inf.length >= 4) {
    // a reflexive infinitive (acordarse, irse): conjugate the verb itself
    inf = inf.slice(0, -2);
    reflexive = true;
  }
  const tplVerb = /\{\{es-conj\|([^|}<]+)/.exec(spec || '');
  if (tplVerb && /(ar|er|ir|ír)se$/.test(tplVerb[1].trim())) reflexive = true;

  const parsed = parseSpec(spec);
  const irr = findIrregular(inf);
  const forms = {};
  // verbs Wiktionary knows by name may come with their own variants (erguir: irgo, yergo)
  const variants = !parsed.explicit && irr && irr.def.variants ? irr.def.variants : parsed.variants;
  for (const changes of variants) conjugateVariant(inf, changes, irr, forms);
  if (parsed.noPresStressed) {
    // defective verbs such as abolir: no forms where the stem would carry the stress
    for (const p of STRESSED.pres) delete forms[`pres.${p}`];
    for (const p of PERSONS) delete forms[`sp.${p}`];
    for (const p of ['2s', '3s', '1p', '3p']) delete forms[`ia.${p}`];
  }
  return {
    inf,
    base: inf,
    reflexive,
    // the pronoun of an idiom such as pagarla ("la paga"), shown before each form
    objectPron,
    cls: classOf(inf),
    irregular: !!(irr && !irr.def.noZC),
    spec: spec || '',
    // weather verbs and the like (llover, acontecer): used in these persons only
    only: parsed.only,
    forms,
  };
}

function classOf(inf) {
  if (inf.endsWith('ar')) return 'ar';
  if (inf.endsWith('er')) return 'er';
  return 'ir'; // -ir and -ír
}

function conjugateVariant(inf, changes, irr, forms) {
  const cls = classOf(inf);
  const def = irr ? irr.def : {};
  const prefix = irr ? irr.prefix : '';
  const E = END[cls];
  const eir = /eír$/.test(inf); // reír, sonreír, freír: e -> i, río
  let stem = inf.slice(0, -2);
  if (inf.endsWith('ír')) stem = inf.slice(0, -2); // oír -> o, reír -> re
  const v = {
    inf,
    cls,
    uir: cls === 'ir' && /[uü]ir$/.test(stripAcute(inf)) && !/[gq]uir$/.test(inf),
    keepC: !!def.keepC,
    noZC: !!def.noZC,
  };

  // stem changes from the template, or from the irregular entry
  let stressedKind = null;
  let raisedKind = null;
  let accentKind = null;
  for (const c of changes) {
    if (c === 'ie' || c === 'ue' || c === 'hue' || c === 'ye') stressedKind = c;
    else if (c === 'i') (stressedKind ? (raisedKind = 'i') : ((stressedKind = 'i'), (raisedKind = 'i')));
    else if (c === 'u') raisedKind = 'u';
    else if (c === 'í' || c === 'ú') accentKind = c;
  }
  if (!changes.length && def.vowel) {
    stressedKind = def.vowel;
    if (def.raise) raisedKind = def.raise;
    if (def.vowel === 'i') raisedKind = 'i';
  }
  if (eir) {
    // reír: río, ríes; rio, rieron; riendo
    stressedKind = null;
    accentKind = null;
    raisedKind = 'i';
  }
  // the -ir raising: i for <i> and <ie-i>, u for <ue-u>
  const raisedStem = raisedKind && cls === 'ir' ? changeStem(stem, raisedKind) : stem;
  const stressedStem = (() => {
    let s = stem;
    if (eir) return stem.slice(0, -1) + 'í';
    if (stressedKind) s = changeStem(s, stressedKind);
    if (accentKind) s = changeStem(s, accentKind);
    return s;
  })();

  const P = PERSONS;
  const stemFor = (tense, person) => {
    if (STRESSED[tense] && STRESSED[tense].includes(person)) {
      if (eir && tense === 'sp') return stem.slice(0, -1) + 'í';
      return stressedStem;
    }
    if (RAISED[tense] && RAISED[tense].includes(person) && raisedKind && cls === 'ir') {
      return raisedStem;
    }
    return stem;
  };

  const pre = (s) => {
    if (!prefix) return s;
    return prefix + accentAfterPrefix(s.slice(prefix.length));
  };
  // A form built from the irregular entry's own words (tengo, tuv-) gets the prefix added.
  const withPrefix = (base) => (base == null ? base : prefix + base);

  // eír verbs join without the y/í rules: ri + ó, ri + eron
  const joinE = (s, ending) => {
    if (eir) {
      if (ending[0] === 'i' && isVowel(ending[1])) return s.replace(/í$/, 'i') + ending.slice(1);
      if (ending[0] === 'i' || ending[0] === 'í') return s.replace(/í$/, 'i').replace(/i$/, '') + 'í' + ending.slice(1);
      return s + ending;
    }
    return join(s, ending, v);
  };

  // present
  for (let i = 0; i < 7; i++) {
    const p = P[i];
    let f;
    if (def.pres) f = def.pres[i];
    else if (p === '1s' && def.yo) f = [].concat(def.yo);
    else {
      let s = stemFor('pres', p);
      if (eir && STRESSED.pres.includes(p)) s = stem.slice(0, -1) + 'í';
      f = joinE(s, E.pres[i]);
    }
    for (const x of [].concat(f)) addForm(forms, `pres.${p}`, def.pres || (p === '1s' && def.yo) ? pre(withPrefix(x)) : monosyllable(x));

  }

  // preterite
  for (let i = 0; i < 7; i++) {
    const p = P[i];
    let f;
    if (def.pretAll) f = pre(withPrefix(def.pretAll[i]));
    else if (def.pret) {
      if (p === '3s' && def.pret3s) f = withPrefix(def.pret3s);
      else {
        let ending = STRONG[i];
        if (p === '3p' && def.pret.endsWith('j')) ending = 'eron'; // dijeron, trajeron
        f = withPrefix(def.pret) + ending;
      }
    } else f = monosyllable(joinE(stemFor('pret', p), E.pret[i]));
    addForm(forms, `pret.${p}`, f);
  }
  // the stem the imperfect and future subjunctive are built on: the preterite ellos form
  const pret3p = forms['pret.3p'][0];
  const subjImpfStem = pret3p.slice(0, -4); // tuvie|ron, pidie|ron, fue|ron -> remove "ron" + 1
  const pretBase = pret3p.replace(/ron$/, ''); // tuvie, pidie, fue, dije, leye, dieron->die

  // imperfect
  for (let i = 0; i < 7; i++) {
    const p = P[i];
    const f = def.impf ? pre(withPrefix(def.impf[i])) : joinE(stem, E.impf[i]);
    addForm(forms, `impf.${p}`, f);
  }

  // future and conditional
  const futStems = def.fut ? [].concat(def.fut).map((s) => withPrefix(s)) : [stripAcute(inf)];
  for (const fs of futStems) {
    for (let i = 0; i < 7; i++) {
      addForm(forms, `fut.${P[i]}`, fs + FUT[i]);
      addForm(forms, `cond.${P[i]}`, fs + COND[i]);
    }
  }

  // present subjunctive
  for (let i = 0; i < 7; i++) {
    const p = P[i];
    let f;
    if (def.sp) f = pre(withPrefix(def.sp[i]));
    else if (def.sub || def.yo) {
      // built on the yo form: tengo -> tenga, quepo -> quepa; saber has its own (sep-)
      const subStems = def.sub ? [].concat(def.sub) : [].concat(def.yo).map((y) => y.replace(/o$/, ''));
      f = subStems.map((st) => withPrefix(st) + E.sp[i]);
    } else {
      let s = stemFor('sp', p);
      f = monosyllable(joinE(s, E.sp[i]));
    }
    for (const x of [].concat(f)) addForm(forms, `sp.${p}`, x);
  }

  // imperfect and future subjunctive: from the preterite ellos form (tuvieron -> tuviera)
  for (let i = 0; i < 7; i++) {
    const p = P[i];
    const accent = p === '1p';
    const base = pretBase; // e.g. tuvie, hablaro? no: hablaron -> habla
    const mk = (suffixes) => {
      // hablaron -> habla + ra; tuvieron -> tuvie + ra; nosotros: hablá + ramos, tuvié + ramos
      let b = base;
      if (accent) b = accentLast(b);
      return b + suffixes[i];
    };
    addForm(forms, `si.${p}`, monosyllable(mk(['ra', 'ras', 'ras', 'ra', 'ramos', 'rais', 'ran'])));
    addForm(forms, `sis.${p}`, monosyllable(mk(['se', 'ses', 'ses', 'se', 'semos', 'seis', 'sen'])));
    addForm(forms, `sf.${p}`, monosyllable(mk(['re', 'res', 'res', 're', 'remos', 'reis', 'ren'])));
  }
  void subjImpfStem;

  // commands
  const iaList = def.ia ? [].concat(def.ia) : null;
  if (iaList) for (const x of iaList) addForm(forms, 'ia.2s', pre(withPrefix(x)));
  else for (const x of forms['pres.3s']) if (x !== 'hay') addForm(forms, 'ia.2s', x);
  if (def.ia2v) addForm(forms, 'ia.2v', pre(withPrefix(def.ia2v)));
  else addForm(forms, 'ia.2v', monosyllable(joinE(stem, E.ia2v)));
  for (const x of forms['sp.3s']) addForm(forms, 'ia.3s', x);
  if (def.ia1p) for (const x of def.ia1p) addForm(forms, 'ia.1p', pre(withPrefix(x)));
  else for (const x of forms['sp.1p']) addForm(forms, 'ia.1p', x);
  addForm(forms, 'ia.2p', stripAcuteR(inf).replace(/r$/, 'd'));
  for (const x of forms['sp.3p']) addForm(forms, 'ia.3p', x);

  // gerund and participle
  const ger = def.ger
    ? withPrefix(def.ger)
    : joinE(raisedKind && cls === 'ir' ? raisedStem : stem, E.ger);
  addForm(forms, 'ger', ger);
  addForm(forms, 'inf', inf);
  const pps = def.pp ? [].concat(def.pp).map((x) => withPrefix(x)) : [joinE(stem, E.pp)];
  for (const pp of pps) {
    addForm(forms, 'pp', pp);
    const root = pp.slice(0, -1);
    addForm(forms, 'pp.fs', root + 'a');
    addForm(forms, 'pp.mp', root + 'os');
    addForm(forms, 'pp.fp', root + 'as');
  }
}

/** ellos -ieron/-aron base + accent for nosotros: habla -> hablá, tuvie -> tuvié. */
function accentLast(b) {
  if (/[áéíóú]/.test(b)) return b;
  const i = lastIndexOfAny(b, 'aeiou');
  if (i < 0) return b;
  return b.slice(0, i) + ACUTE[b[i]] + b.slice(i + 1);
}

/** reír -> reid, oír -> oid: the vosotros command keeps the accent on í (reíd, oíd). */
function stripAcuteR(inf) {
  return inf;
}

/** Every form of a conjugation with the slots it fills: [{form, slots: [...]}]. */
export function formList(conj) {
  const map = new Map();
  for (const [slot, list] of Object.entries(conj.forms)) {
    for (const f of list) {
      if (!map.has(f)) map.set(f, []);
      map.get(f).push(slot);
    }
  }
  return [...map].map(([form, slots]) => ({ form, slots }));
}

// ---- compound tenses (built from haber and the participle) --------------------------------

export const COMPOUND = {
  perf: { aux: 'pres', label: 'present perfect' },
  plup: { aux: 'impf', label: 'past perfect' },
  futp: { aux: 'fut', label: 'future perfect' },
  condp: { aux: 'cond', label: 'conditional perfect' },
  spp: { aux: 'sp', label: 'present perfect subjunctive' },
  sip: { aux: 'si', label: 'past perfect subjunctive' },
};

let haberCache = null;

/** "he hablado": the compound tense for one person, or null. */
export function compound(conj, tense, person) {
  const c = COMPOUND[tense];
  if (!c) return null;
  if (!haberCache) haberCache = conjugate('haber');
  const aux = haberCache.forms[`${c.aux}.${person}`];
  const pp = conj.forms.pp;
  if (!aux || !pp) return null;
  const a = person === '3s' && c.aux === 'pres' ? 'ha' : aux[0];
  return `${a} ${pp[0]}`;
}

/** "estoy hablando": present progressive for one person. */
let estarCache = null;
export function progressive(conj, person) {
  if (!estarCache) estarCache = conjugate('estar');
  const aux = estarCache.forms[`pres.${person}`];
  const ger = conj.forms.ger;
  if (!aux || !ger) return null;
  return `${aux[0]} ${ger[0]}`;
}
