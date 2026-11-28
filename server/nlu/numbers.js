// Hindi / Hinglish / English number phrases → numbers, with no LLM involved.
// Handles "chhe sau pachaas" (650), "teen hazaar paanch sau" (3500),
// "saadhe teen" (3.5), "sava do" (2.25), "paune do" (1.75), "dedh sau" (150),
// "paav" (0.25), digits ("3,500" after normalisation), and English words.
// Flags sound-alike numbers (teen/tees = 3/30) so the app asks instead of guessing.

import { numKey } from './match.js';

const WORDS = [
  [0, 'shunya sunya zero'],
  [1, 'ek one'],
  [2, 'do two'],
  [3, 'teen tin three'],
  [4, 'char chaar four'],
  [5, 'paanch panch paach five'],
  [6, 'chhe chhah chah chheh che chhey six'],
  [7, 'saat sat seven'],
  [8, 'aath ath eight'],
  [9, 'nau nine'],
  [10, 'das dus ten'],
  [11, 'gyarah gyaarah gyara gyaara eleven'],
  [12, 'barah baarah bara baara twelve'],
  [13, 'terah thirteen'],
  [14, 'chaudah chauda fourteen'],
  [15, 'pandrah pandra pandhra fifteen'],
  [16, 'solah sola sixteen'],
  [17, 'satrah satra seventeen'],
  [18, 'atharah athara attharah eighteen'],
  [19, 'unnis unees unnees unis nineteen'],
  [20, 'bees bis twenty'],
  [21, 'ikkis ikkees'],
  [22, 'bais baais baees'],
  [23, 'teis teyis'],
  [24, 'chaubis chaubees chobis'],
  [25, 'pachchis pachis pachees pacchis'],
  [26, 'chhabbis chabbis chhabbees'],
  [27, 'sattais sattaees'],
  [28, 'atthais athais atthaees'],
  [29, 'untis untees unatis'],
  [30, 'tees tis thirty'],
  [31, 'iktis iktees ikattees'],
  [32, 'battis battees'],
  [33, 'taintis taintees tentis'],
  [34, 'chauntis chautees chautis'],
  [35, 'paintis paintees pentis'],
  [36, 'chhattis chattis chhattees'],
  [37, 'saintis saintees sentis'],
  [38, 'adtis adtees artis artees'],
  [39, 'untalis untaalees unchalis'],
  [40, 'chalis chaalees chaalis forty'],
  [41, 'iktalis iktaalees'],
  [42, 'bayalis bayaalees byalis'],
  [43, 'taintalis taintaalees tetalis'],
  [44, 'chavalis chavaalees chauvalis'],
  [45, 'paintalis paintaalees'],
  [46, 'chhiyalis chhiyaalees'],
  [47, 'saintalis saintaalees'],
  [48, 'adtalis adtaalees artalis'],
  [49, 'unchas unchaas'],
  [50, 'pachas pachaas fifty'],
  [51, 'ikyavan ikyaavan ekyavan'],
  [52, 'bavan baavan'],
  [53, 'tirpan trepan'],
  [54, 'chauvan chauwan'],
  [55, 'pachpan'],
  [56, 'chhappan chappan'],
  [57, 'sattavan sattaavan'],
  [58, 'atthavan atthaavan'],
  [59, 'unsath unsaath'],
  [60, 'saath sath sixty'],
  [61, 'iksath iksaath'],
  [62, 'basath baasath'],
  [63, 'tirsath tiresath'],
  [64, 'chausath chaunsath'],
  [65, 'painsath paisath'],
  [66, 'chhiyasath chhiyaasath'],
  [67, 'sadsath sarsath'],
  [68, 'adsath arsath'],
  [69, 'unhattar'],
  [70, 'sattar seventy'],
  [71, 'ikhattar'],
  [72, 'bahattar'],
  [73, 'tihattar'],
  [74, 'chauhattar'],
  [75, 'pachhattar pachattar'],
  [76, 'chhihattar'],
  [77, 'sathattar satattar'],
  [78, 'athhattar athattar'],
  [79, 'unyasi unasi unyaasi'],
  [80, 'assi asi eighty'],
  [81, 'ikyasi ikyaasi'],
  [82, 'bayasi bayaasi'],
  [83, 'tirasi tiraasi'],
  [84, 'chaurasi chauraasi'],
  [85, 'pachasi pachaasi'],
  [86, 'chhiyasi chhiyaasi'],
  [87, 'sattasi sataasi'],
  [88, 'atthasi athaasi'],
  [89, 'navasi navaasi nawasi'],
  [90, 'nabbe ninety'],
  [91, 'ikyanve ikyaanve'],
  [92, 'banve baanve'],
  [93, 'tiranve tiraanve'],
  [94, 'chauranve chauraanve'],
  [95, 'pachanve pachaanve'],
  [96, 'chhiyanve chhiyaanve'],
  [97, 'sattanve sattaanve'],
  [98, 'atthanve atthaanve'],
  [99, 'ninyanve ninyaanve'],
];

const ENGLISH = new Set(
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety'
    .split(' ')
    .map(numKey),
);
const ENGLISH_TENS = new Set(['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'].map(numKey));

export const SMALL = new Map();
for (const [value, variants] of WORDS) {
  for (const v of variants.split(' ')) {
    const key = numKey(v);
    if (SMALL.has(key) && SMALL.get(key) !== value) {
      throw new Error(`number word collision: ${v} (${value}) vs ${SMALL.get(key)}`);
    }
    SMALL.set(key, value);
  }
}

const FRACTIONS = new Map();
for (const [value, variants] of [
  [1.5, 'dedh deddh derh'],
  [2.5, 'dhai dhaai adhai'],
  [0.5, 'aadha aadhaa adha aadhe adhe half'],
  [0.25, 'paav pav paaw quarter'],
]) {
  for (const v of variants.split(' ')) FRACTIONS.set(numKey(v), value);
}

const MODIFIERS = new Map();
for (const [value, variants] of [
  [0.5, 'saadhe sadhe saade sade saarhe sarhe'],
  [0.25, 'sava savaa sawa'],
  [-0.25, 'paune pone paunay'],
]) {
  for (const v of variants.split(' ')) MODIFIERS.set(numKey(v), value);
}

const MULTIPLIERS = new Map([
  [numKey('sau'), 100],
  [numKey('hundred'), 100],
  [numKey('so'), 100], // only after a number ("teen so")
  [numKey('hazaar'), 1000],
  [numKey('hazar'), 1000],
  [numKey('hajar'), 1000],
  [numKey('thousand'), 1000],
  [numKey('lakh'), 100000],
  [numKey('lac'), 100000],
  [numKey('lakhs'), 100000],
]);
const NEEDS_LEFT = new Set([numKey('so')]);

// "do" is also the verb "give" (kar do, de do). Treat it as 2 only when it is not
// right after a verb stem and not the last word.
const VERB_BEFORE_DO = new Set(
  'kar karo de bata rakh likh daal dal bhej hata laga dikha save add jod nikal bana check chala cancel'
    .split(' ')
    .map(numKey),
);

// Sound-alike pairs that a noisy kitchen can swap. Keys are numKeys.
const CONFUSABLE = new Map(
  [
    ['teen', 'tees'], ['tees', 'teen'],
    ['saat', 'saath'], ['saath', 'saat'],
    ['pachaas', 'pachpan'], ['pachpan', 'pachaas'],
    ['thirteen', 'thirty'], ['thirty', 'thirteen'],
    ['fourteen', 'forty'], ['forty', 'fourteen'],
    ['fifteen', 'fifty'], ['fifty', 'fifteen'],
    ['sixteen', 'sixty'], ['sixty', 'sixteen'],
    ['seventeen', 'seventy'], ['seventy', 'seventeen'],
    ['eighteen', 'eighty'], ['eighty', 'eighteen'],
    ['nineteen', 'ninety'], ['ninety', 'nineteen'],
  ].map(([a, b]) => [numKey(a), b]),
);

const DIGITS_RE = /^\d+(\.\d+)?$/;
const CONNECTORS = new Set(['and', 'aur'].map(numKey));
const POINT = new Set(['point', 'dot', 'dashamlav'].map(numKey));
const isDigitWord = (t) => {
  if (t === undefined) return false;
  const v = /^\d$/.test(t) ? Number(t) : SMALL.get(numKey(t));
  return Number.isInteger(v) && v >= 0 && v <= 9;
};

export function atomValue(token) {
  if (DIGITS_RE.test(token)) return Number(token);
  const key = numKey(token);
  if (SMALL.has(key)) return SMALL.get(key);
  if (FRACTIONS.has(key)) return FRACTIONS.get(key);
  return null;
}

export function isNumberToken(tokens, i) {
  return readNumber(tokens, i) !== null;
}

function isVerbDo(tokens, j) {
  if (numKey(tokens[j]) !== 'do') return false;
  if (j === tokens.length - 1) return true;
  return j > 0 && VERB_BEFORE_DO.has(numKey(tokens[j - 1]));
}

function isWithSaath(tokens, j) {
  return numKey(tokens[j]) === 'sath' && j > 0 && ['ke', 'k', 'unke', 'iske'].includes(numKey(tokens[j - 1]));
}

// Read the number phrase starting at tokens[i]. Returns
// { value, start, end, alternates: [value], confusable: bool } or null.
export function readNumber(tokens, i, { _noAlternates = false } = {}) {
  let j = i;
  let mod = 0;
  const firstKey = tokens[j] !== undefined ? numKey(tokens[j]) : '';
  if (MODIFIERS.has(firstKey) && j + 1 < tokens.length) {
    const nk = numKey(tokens[j + 1]);
    if (atomValue(tokens[j + 1]) !== null || (MULTIPLIERS.has(nk) && !NEEDS_LEFT.has(nk))) {
      mod = MODIFIERS.get(firstKey);
      j++;
    }
  }

  let total = 0;
  let current = null;
  let lastKind = null;
  let lastKey = null;
  let consumed = 0;
  let invalid = false;
  const confusableAt = [];

  for (; j < tokens.length; j++) {
    const t = tokens[j];
    const k = numKey(t);
    const atom = atomValue(t);
    // "do hazaar aur paanch sau", "two thousand and five hundred": a connector inside one number.
    if (CONNECTORS.has(k) && lastKind === 'mult' && j + 1 < tokens.length && atomValue(tokens[j + 1]) !== null) continue;
    // A decimal after a multiplier is ambiguous: consume it and mark the phrase unusable.
    if (POINT.has(k) && lastKind === 'mult') {
      invalid = true;
      while (isDigitWord(tokens[j + 1])) j++;
      consumed++;
      continue;
    }
    // Spoken decimals: "two point five", "do point paanch".
    if (POINT.has(k) && lastKind === 'atom' && Number.isInteger(current) && isDigitWord(tokens[j + 1])) {
      let scale = 0.1;
      let frac = 0;
      while (isDigitWord(tokens[j + 1])) {
        frac += atomValue(tokens[j + 1]) * scale;
        scale /= 10;
        j++;
      }
      current = round(current + frac);
      consumed++;
      continue;
    }
    if (atom !== null) {
      const afterModifier = consumed === 0 && mod !== 0; // "paune do" = 1.75, never the verb
      if ((!afterModifier && isVerbDo(tokens, j)) || isWithSaath(tokens, j)) break;
      if (lastKind === 'atom') {
        if (ENGLISH_TENS.has(lastKey) && ENGLISH.has(k) && atom > 0 && atom < 10) {
          current += atom;
          lastKey = k;
          consumed++;
          continue;
        }
        break;
      }
      if (lastKind === 'mult' && current !== null) current += atom;
      else current = atom + (consumed === 0 ? mod : 0);
      if (CONFUSABLE.has(k)) confusableAt.push(j);
      lastKind = 'atom';
      lastKey = k;
      consumed++;
      continue;
    }
    if (MULTIPLIERS.has(k)) {
      if (NEEDS_LEFT.has(k) && lastKind !== 'atom') break;
      const m = MULTIPLIERS.get(k);
      const base = current ?? 1 + mod;
      if (m === 100) {
        if (lastKind === 'mult' && current !== null && current >= 100) break;
        current = base * 100;
      } else {
        total += base * m;
        current = null;
      }
      lastKind = 'mult';
      lastKey = k;
      consumed++;
      continue;
    }
    break;
  }

  if (consumed === 0) return null;
  const value = round(total + (current ?? 0));
  const result = { value, start: i, end: j, alternates: [], confusable: confusableAt.length > 0, invalid };

  if (!_noAlternates) {
    for (const at of confusableAt) {
      const swapped = tokens.slice();
      swapped[at] = CONFUSABLE.get(numKey(tokens[at]));
      const alt = readNumber(swapped, i, { _noAlternates: true });
      if (alt && alt.value !== value && !result.alternates.includes(alt.value)) result.alternates.push(alt.value);
    }
  }
  return result;
}

// All number phrases in a token list, left to right.
export function findNumbers(tokens) {
  const found = [];
  for (let i = 0; i < tokens.length; i++) {
    const n = readNumber(tokens, i);
    if (n) {
      if (!n.invalid) found.push(n); // an unusable phrase is skipped whole, never read in pieces
      i = n.end - 1;
    }
  }
  return found;
}

function round(v) {
  return Math.round(v * 1000) / 1000;
}
