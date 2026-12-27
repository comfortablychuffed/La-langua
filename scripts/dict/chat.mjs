// SPDX-License-Identifier: GPL-3.0-only
//
// Which Tatoeba sentences work as a text message from someone ("¿Ya pagaste la cuenta?"), for
// the text-style practice notifications. A sentence that's fine as a dictionary example can be
// odd, or alarming, when it arrives on your lock screen as a text: "Ella murió ayer", "Te amo",
// "Voy a matarte". So the ones picked here are short, everyday and written by a native speaker
// where possible; questions that ask you (tú) and things people say about themselves come first;
// and anything about violence, sex, romance, illness, drugs, insults or groups of people is
// left out, by its Spanish base words and by its English translation. Words used in Spain only
// (vosotros, coger, ordenador) are left out too, or come last.

import { fold } from '../../src/lang/es/text.js';

const set = (s) => new Set(s.trim().split(/\s+/));

// base words (without accents) that rule a sentence out as a text
const NOT_AS_TEXT = set(`
  matar asesinar asesino asesina asesinato homicidio homicida morir morirse muerte muerto muerta fallecer suicidio suicidar
  suicidarse suicida ahorcar ahorcarse ahogar ahogarse disparar disparo pistola arma rifle fusil escopeta bala bomba explosivo
  sangre sangrar sangriento cadaver tumba funeral entierro enterrar cementerio ataud violar violacion violador torturar tortura
  secuestrar secuestro secuestrador apunalar degollar estrangular envenenar veneno golpear paliza maltratar abusar abuso
  terrorista terrorismo atentado guerra ejecutar ejecucion verdugo esclavo esclavitud carcel prision preso arrestar detener
  crimen criminal delito robar ladron asaltar asalto victima herido herida herir odiar odio venganza vengarse amenaza amenazar
  infierno diablo demonio satan
  sexo sexual sexualmente follar coger cogerse puta puto prostituta prostitucion burdel pene vagina teta tetas pezon desnudo desnuda desnudar desnudarse
  orgasmo condon preservativo masturbarse porno pornografia erotico culo nalga trasero polla cono semen virgen virginidad cachondo
  excitar ereccion amante bragas sosten tanga
  mierda joder cabron pendejo chingar gilipollas imbecil idiota estupido estupidez tonto tonta bobo feo fea gordo gorda bastardo zorra perra
  maldito maldita maldecir carajo cagar mear pedo vomitar vomito inutil cobarde loser fracasado
  droga drogadicto cocaina heroina marihuana borracho borracha emborrachar emborracharse alcoholico alcoholismo
  amar amarse besar besarse beso enamorar enamorarse enamorado enamorada seducir casar casarse divorciar divorciarse divorcio
  boda matrimonio amorio infiel infidelidad novio novia embarazada embarazo embarazar aborto abortar parir amor corazon
  cancer sida tumor incendio incendiar terremoto accidente infarto coma epidemia virus hospital ambulancia operar operacion cirugia enfermedad enfermo enferma lepra
  discapacitado invalido retrasado loco loca locura demente psicopata
  judio judia musulman musulmana cristiano cristiana islam biblia coran dios jesus cristo ateo gitano gitana moro mora negro negra indio india
  raza racista racismo nazi fascista fascismo comunista comunismo homosexual gay lesbiana maricon marica travesti inmigrante refugiado
  presidente politico politica gobierno partido-politico elecciones dictador dictadura revolucion rey reina
`);
// Spain's words: understood in Mexico, but not how a text there would say it
const SPAIN = set(`
  ordenador movil zumo patata tio guay chaval vale gafas enfadar enfadarse enfadado aparcar aparcamiento conducir piso billete
  alquilar nevera grifo melocoton albaricoque judias bocadillo bolígrafo boligrafo chuleta frigorifico lavavajillas fregar mola molar
  currar curro cutre majo autobus coche ascensor camarero maleta acera echar jersey calcetin tarta
`);
// in the English translation: the same subjects, however the Spanish says it, and what a scam or
// a breakup would say
const NOT_AS_TEXT_EN = new RegExp(`\\b(${String.raw`
  kill\w*|murder\w*|die[ds]?|dying|dead|death|suicid\w*|corpse|funeral|bury|buried|grave|blood\w*|bleed\w*|shoot|shot|guns?|pistol|rifle|bomb\w*|
  weapon\w*|knife|stab\w*|rap(?:e|ed|ist)|tortur\w*|kidnap\w*|poison\w*|war|prison|jail|arrest\w*|criminal\w*|crime|thief|thieves|steal|stole|stolen|
  robb\w*|enem(?:y|ies)|attack\w*|army|soldiers?|violen\w*|victims?|abus\w*|beat (?:him|her|you|me)|threat\w*|revenge|hostage\w*|terroris\w*|slave\w*|
  sex\w*|naked|nude|fuck\w*|shit\w*|bitch\w*|whore|slut|dick|penis|vagina|breasts?|boobs?|ass|asshole|bastard|damn\w*|hell|devil|condoms?|underwear|panties|bra|
  sleep with|slept with|affair|cheat\w*|liars?|shut up|idiot\w*|stupid|fool\w*|dumb|ugly|fat|loser|coward|hate[sd]?|abandon\w*|lonely|leave me|dump(?:ed)? me|
  drug\w*|cocaine|heroin|drunk\w*|alcoholic|vomit\w*|puke\w*|pee|poop|piss\w*|fart\w*|diarrhea|
  undress\w*|shower\w*|bath|pants|(?:take|took|taking|taken|put) (?:off|on) (?:my|your|his|her) (?:clothes|shirt|dress)|clothes off|virgin\w*|sexy|seduc\w*|
  honey|darling|sweetheart|(?:you|i)(?:'re|'m| are| am) (?:so |very |really )?(?:beautiful|pretty|handsome|cute|attractive|hot)|how beautiful|(?:between|about) us|my place|in (?:my|your|his|her) arms|hold me|hug me|
  (?:my|your|his|her|our) (?:wife|husband|ex|fianc\w+)|danger\w*|police|cops?|scream\w*|the body|widow\w*|orphan\w*|punish\w*|help me!|gained weight|
  love you|loves? (?:me|him|her)|in love|kiss\w*|marr(?:y|ied|iage)|wedding|divorc\w*|pregnan\w*|abortion|boyfriend|girlfriend|lover|miss you|likes? me(?! to\b)|we're a couple|are a couple|
  cancer|aids|tumou?r|hospital|on fire|fires?|burn\w*|accident\w*|ambulance|earthquake\w*|flood\w*|emergency|surgery|disease|sick|ill|illness|crazy|insane|mad|
  jews?|jewish|muslims?|islam\w*|christian\w*|god|jesus|christ|bible|gypsy|gypsies|blacks?|race|racis\w*|nazis?|hitler|communis\w*|fascis\w*|gays?|lesbian\w*|homosexual\w*|
  president|government|politic\w*|election\w*|socialis\w*|capitalis\w*|troops?|military|devour\w*|bank account|credit card|password|passport|social security|esperanto|tatoeba
`.replace(/\s*\n\s*/g, '').replace(/\|$/, '')})\\b`, 'i');
const VOSOTROS = set('vosotros vosotras os vuestro vuestra vuestros vuestras');
const NOT_VOS = set(`
  más además atrás detrás jamás quizás estás demás compás tras después interés inglés francés japonés portugués través revés estrés cortés
  país maíz raíz parís anís holandés escocés irlandés danés finlandés tailandés vietnamés libanés marqués burgués mes ciprés arnés
  cinés pies tés cafés bebés papás mamás sofás menús colibrís esquís
`);
const YOU = set('tu tus te ti contigo');
const ME = set('yo me mi mis conmigo nos nosotros nosotras nuestro nuestra nuestros nuestras');
// names in the examples are mostly Tom and Mary: fine in a dictionary, odd in a text
const NAME = /\b(Tom|Mary|María|Marie|John|Juan|Jim|Bob|Ken|Bill|Jack|Mike|Ann|Anne|Jane|Lucy|Nancy|Betty|Paul|Peter|George|Mark|Kate|Linda|Alice|Emily|Yumi|Taro|Boston|Londres|Tokio|Japón|Australia|Alemania|Francia|Inglaterra)\b/;

/** Speaks to "vosotros" (os, vuestro, queréis, venid): Spain's, which a learner of Mexican Spanish only recognizes. */
export function isVosotros(s) {
  if (fold(s.es).split(/[^a-zñ]+/).some((w) => VOSOTROS.has(w))) return true;
  return s.tags.some((t) => t.pos === 'v' && (/(áis|éis|ís|steis)$/.test(t.form) || (/r(se)?$/.test(t.lemma) && t.form.replace(/(me|te|le|lo|la|nos|les|los|las|se){0,2}$/, '') === t.lemma.replace(/r(se)?$/, 'd'))));
}
/** Has someone's (or a place's) name in it. */
export function hasName(s) {
  return NAME.test(s.es) || /[^.?!¿¡]\s+[¿¡]?[A-ZÁÉÍÓÚÑ][a-zñáéíóú]/.test(s.es) || s.tags.some((t) => t.pos === 'prop');
}

/**
 * How well a sentence works as a text: {q: a question?, cost (lower is better)}, or null when
 * it doesn't. s: {es, en, esLevel, enLevel, tags}; n: its number of words; hardest: the rank of
 * its rarest word (the word being practiced left out); slotsOf(tag): the persons of a verb form
 * (["2s"]), when known.
 */
export function asText(s, { n, hardest, slotsOf = () => [] }) {
  const es = s.es;
  if (n < 3 || n > 12 || es.length > 80) return null;
  // one line someone would type: no quotes, dashes, lists or numbers in the text
  if (/["“”«»—–;:()[\]/…\d]|\.\.|-\s/.test(es)) return null;
  if (!/[.?!]$/.test(es)) return null;
  if ((es.match(/[.?!]/g) || []).length > 2) return null;
  if (NOT_AS_TEXT_EN.test(s.en)) return null;
  const low = fold(es);
  const words = low.split(/[^a-zñ]+/).filter(Boolean);
  if (isVosotros(s) || words.some((w) => w === 'vos' || w === 'sos')) return null;
  // vos forms (¿querés?, tenés) the tags miss: an accented last syllable that isn't another word
  if ((es.toLowerCase().match(/[a-zñáéíóú]+(?:és|ís|[^r]ás)(?![a-zñáéíóú])/g) || []).some((w) => !NOT_VOS.has(w))) return null;
  let spain = false;
  let you = words.some((w) => YOU.has(w));
  let me = words.some((w) => ME.has(w));
  let third = false;
  let bookish = false;
  for (const t of s.tags) {
    const lemma = fold(t.lemma);
    if (NOT_AS_TEXT.has(lemma) || NOT_AS_TEXT.has(fold(t.form))) return null;
    if (SPAIN.has(lemma)) spain = true;
    if (t.pos === 'v') {
      if (/(ase|ases|asen|iese|ieses|iesen|ásemos|iésemos)$/.test(t.form) && !/(ar|er|ir)se$/.test(t.form)) bookish = true; // hablase: hablara there
      const p = slotsOf(t);
      if (p.length && p.every((x) => x === '2v' || x === '2p')) return null; // vos (tenés), vosotros
      if (p.includes('2s')) you = true;
      else if (p.includes('1s') || p.includes('1p')) me = true;
      else if (p.length) third = true;
    }
  }
  const q = /\?$/.test(es);
  // a question should ask you something; "¿Qué hora es?" is fine too, just after those
  const talk = q ? (you ? -3000 : me ? -500 : 1500) : me ? -2500 : you ? -1200 : third ? 1800 : 600;
  const cost =
    Math.min(hardest, 20000) +
    talk +
    (n > 8 ? (n - 8) * 1200 : 0) +
    (n < 4 ? 1500 : 0) +
    (s.esLevel >= 5 ? 0 : 3500) +
    (s.enLevel >= 5 ? 0 : 800) +
    (spain ? 6000 : 0) +
    (hasName(s) ? 7000 : 0) +
    (bookish ? 2500 : 0) +
    (/\b(él|ella|ellos|ellas)\b/i.test(es) ? 1200 : 0) +
    (/\b(usted|ustedes)\b/i.test(es) ? 1500 : 0);
  return { q, cost };
}

/** A text costing more than this is too hard or too odd to send. */
export const TEXT_MAX_COST = 16000;
/** How much two texts may share: with this part of the shorter one's words in common, they're the same text. */
export const TOO_ALIKE = 0.7;
/** Texts kept for each word: this many questions, and this many comments. */
export const TEXTS_EACH = 4;
/** ... for words at most this rare. */
export const TEXT_RANK = 25000;
