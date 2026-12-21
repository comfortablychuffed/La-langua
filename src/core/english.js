// SPDX-License-Identifier: GPL-3.0-only
//
// Just enough English grammar for a word-for-word reading of a sentence: "tengo" is "I have",
// "pagará" is "will pay", "años" is "years". Verbs get their person and tense, nouns their
// plural. The dictionary gives the base meaning ("to pay"); this bends it.

// base -> [past, past participle]
const IRREGULAR = {
  arise: ['arose', 'arisen'], awake: ['awoke', 'awoken'], be: ['was', 'been'], bear: ['bore', 'borne'], beat: ['beat', 'beaten'],
  become: ['became', 'become'], begin: ['began', 'begun'], bend: ['bent', 'bent'], bet: ['bet', 'bet'], bind: ['bound', 'bound'],
  bite: ['bit', 'bitten'], bleed: ['bled', 'bled'], blow: ['blew', 'blown'], break: ['broke', 'broken'], breed: ['bred', 'bred'],
  bring: ['brought', 'brought'], build: ['built', 'built'], burst: ['burst', 'burst'], buy: ['bought', 'bought'], cast: ['cast', 'cast'],
  catch: ['caught', 'caught'], choose: ['chose', 'chosen'], cling: ['clung', 'clung'], come: ['came', 'come'], cost: ['cost', 'cost'],
  creep: ['crept', 'crept'], cut: ['cut', 'cut'], deal: ['dealt', 'dealt'], dig: ['dug', 'dug'], do: ['did', 'done'],
  draw: ['drew', 'drawn'], drink: ['drank', 'drunk'], drive: ['drove', 'driven'], eat: ['ate', 'eaten'], fall: ['fell', 'fallen'],
  feed: ['fed', 'fed'], feel: ['felt', 'felt'], fight: ['fought', 'fought'], find: ['found', 'found'], flee: ['fled', 'fled'],
  fly: ['flew', 'flown'], forbid: ['forbade', 'forbidden'], freeze: ['froze', 'frozen'], get: ['got', 'gotten'], give: ['gave', 'given'],
  go: ['went', 'gone'], grind: ['ground', 'ground'], grow: ['grew', 'grown'], hang: ['hung', 'hung'], have: ['had', 'had'],
  hear: ['heard', 'heard'], hide: ['hid', 'hidden'], hit: ['hit', 'hit'], hold: ['held', 'held'], hurt: ['hurt', 'hurt'],
  keep: ['kept', 'kept'], kneel: ['knelt', 'knelt'], know: ['knew', 'known'], lay: ['laid', 'laid'], lead: ['led', 'led'],
  leave: ['left', 'left'], lend: ['lent', 'lent'], let: ['let', 'let'], lie: ['lay', 'lain'], light: ['lit', 'lit'],
  lose: ['lost', 'lost'], make: ['made', 'made'], mean: ['meant', 'meant'], meet: ['met', 'met'], pay: ['paid', 'paid'],
  prove: ['proved', 'proven'], put: ['put', 'put'], quit: ['quit', 'quit'], read: ['read', 'read'], ride: ['rode', 'ridden'],
  ring: ['rang', 'rung'], rise: ['rose', 'risen'], run: ['ran', 'run'], say: ['said', 'said'], see: ['saw', 'seen'],
  seek: ['sought', 'sought'], sell: ['sold', 'sold'], send: ['sent', 'sent'], set: ['set', 'set'], shake: ['shook', 'shaken'],
  shine: ['shone', 'shone'], shoot: ['shot', 'shot'], show: ['showed', 'shown'], shrink: ['shrank', 'shrunk'], shut: ['shut', 'shut'],
  sing: ['sang', 'sung'], sink: ['sank', 'sunk'], sit: ['sat', 'sat'], sleep: ['slept', 'slept'], slide: ['slid', 'slid'],
  speak: ['spoke', 'spoken'], spend: ['spent', 'spent'], spin: ['spun', 'spun'], spit: ['spat', 'spat'], split: ['split', 'split'],
  spread: ['spread', 'spread'], stand: ['stood', 'stood'], steal: ['stole', 'stolen'], stick: ['stuck', 'stuck'], sting: ['stung', 'stung'],
  strike: ['struck', 'struck'], swear: ['swore', 'sworn'], sweep: ['swept', 'swept'], swim: ['swam', 'swum'], swing: ['swung', 'swung'],
  take: ['took', 'taken'], teach: ['taught', 'taught'], tear: ['tore', 'torn'], tell: ['told', 'told'], think: ['thought', 'thought'],
  throw: ['threw', 'thrown'], understand: ['understood', 'understood'], wake: ['woke', 'woken'], wear: ['wore', 'worn'],
  win: ['won', 'won'], wind: ['wound', 'wound'], write: ['wrote', 'written'],
};
// verbs stressed on the last syllable double their final consonant: admitted, preferring
const STRESS_FINAL = new Set(['admit', 'commit', 'permit', 'omit', 'submit', 'emit', 'prefer', 'refer', 'confer', 'transfer', 'defer', 'deter', 'occur', 'incur', 'recur', 'control', 'patrol', 'regret', 'equip', 'compel', 'propel', 'expel', 'rebel', 'excel', 'upset']);
const PREFIXES = ['over', 'under', 'with', 'mis', 'out', 'fore', 'for', 're', 'up', 'be'];
const PLURAL = {
  man: 'men', woman: 'women', child: 'children', person: 'people', foot: 'feet', tooth: 'teeth', mouse: 'mice', goose: 'geese',
  ox: 'oxen', life: 'lives', wife: 'wives', knife: 'knives', leaf: 'leaves', half: 'halves', wolf: 'wolves', shelf: 'shelves',
  thief: 'thieves', loaf: 'loaves', potato: 'potatoes', tomato: 'tomatoes', hero: 'heroes', fish: 'fish', sheep: 'sheep',
  deer: 'deer', series: 'series', species: 'species', people: 'people',
};

function irregular(v) {
  if (IRREGULAR[v]) return IRREGULAR[v];
  for (const p of PREFIXES) {
    if (v.length > p.length + 1 && v.startsWith(p) && IRREGULAR[v.slice(p.length)]) return IRREGULAR[v.slice(p.length)].map((x) => p + x);
  }
  return null;
}
function doubles(v) {
  return STRESS_FINAL.has(v) || (/^[^aeiou]*[aeiou][bdgklmnprtv]$/.test(v) && v.length <= 4);
}

/** "pay" -> "pays", "go" -> "goes", "try" -> "tries". */
export function thirdPerson(v) {
  if (v === 'be') return 'is';
  if (v === 'have') return 'has';
  if (/(s|x|z|ch|sh|o)$/.test(v)) return `${v}es`;
  if (/[^aeiou]y$/.test(v)) return `${v.slice(0, -1)}ies`;
  return `${v}s`;
}

/** "pay" -> "paid", "stop" -> "stopped", "carry" -> "carried". */
export function past(v) {
  const irr = irregular(v);
  if (irr) return irr[0];
  if (/e$/.test(v)) return `${v}d`;
  if (/[^aeiou]y$/.test(v)) return `${v.slice(0, -1)}ied`;
  if (doubles(v)) return `${v}${v.slice(-1)}ed`;
  return `${v}ed`;
}

export function participle(v) {
  const irr = irregular(v);
  return irr ? irr[1] : past(v);
}

/** "make" -> "making", "die" -> "dying", "stop" -> "stopping". */
export function gerund(v) {
  if (v === 'be') return 'being';
  if (/ie$/.test(v)) return `${v.slice(0, -2)}ying`;
  if (/[^e]e$/.test(v) && !/(ee|oe|ye)$/.test(v) && v.length > 2) return `${v.slice(0, -1)}ing`;
  if (doubles(v)) return `${v}${v.slice(-1)}ing`;
  return `${v}ing`;
}

/** "year" -> "years", "glass ceiling" -> "glass ceilings". */
export function plural(noun) {
  const parts = String(noun || '').split(' ');
  const last = parts.pop();
  if (!last) return noun;
  let p;
  if (PLURAL[last]) p = PLURAL[last];
  else if (/(s|x|z|ch|sh)$/.test(last)) p = `${last}es`;
  else if (/[^aeiou]y$/.test(last)) p = `${last.slice(0, -1)}ies`;
  else p = `${last}s`;
  return [...parts, p].join(' ');
}

const PRONOUN = { '1s': 'I', '2s': 'you', '1p': 'we', '2p': 'you', '3s': '', '3p': '' };
const BE_PRESENT = { '1s': 'am', '3s': 'is' };

/**
 * A verb meaning ("to pay", "to be worthwhile") in a tense and person:
 * {tense: present|past|future|conditional|subjunctive|command|gerund|participle|infinitive,
 *  person: 1s|2s|3s|1p|2p|3p}. pronoun: say who (I, you, we), as Spanish leaves it out.
 * Returns "I pay", "will pay", "paid", "to pay"...
 */
export function verbPhrase(meaning, { tense = 'infinitive', person = '3s', pronoun = true } = {}) {
  const words = String(meaning || '')
    .trim()
    .replace(/^to\s+/, '')
    .split(' ');
  const v = (words.shift() || '').toLowerCase();
  if (!v) return '';
  const rest = words.length ? ` ${words.join(' ')}` : '';
  let form;
  switch (tense) {
    case 'present':
      form = v === 'be' ? BE_PRESENT[person] || 'are' : person === '3s' ? thirdPerson(v) : v;
      break;
    case 'past':
      form = v === 'be' ? (person === '1s' || person === '3s' ? 'was' : 'were') : past(v);
      break;
    case 'future':
      form = `will ${v}`;
      break;
    case 'conditional':
      form = `would ${v}`;
      break;
    case 'subjunctive':
      form = v;
      break;
    case 'command':
      return `${v}${rest}!`;
    case 'gerund':
      return `${gerund(v)}${rest}`;
    case 'participle':
      return `${participle(v)}${rest}`;
    default:
      return `to ${v}${rest}`;
  }
  const who = pronoun ? PRONOUN[person] || '' : '';
  return `${who ? `${who} ` : ''}${form}${rest}`;
}
