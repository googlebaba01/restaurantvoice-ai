// Devanagari → Roman (Hinglish style) transliteration with schwa deletion.
// Browser speech recognition in hi-IN mostly returns Devanagari; staff read and
// type Hinglish in Roman script, so everything is shown and matched in Roman.

const VOWELS = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo',
  'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऍ': 'e',
};
const MATRAS = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
};
const CONSONANTS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'ळ': 'l', 'व': 'v',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  // Precomposed nukta letters.
  'क़': 'k', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y',
};
// Consonant + combining nukta.
const NUKTA_FORMS = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'ज': 'z', 'ड': 'r', 'ढ': 'rh', 'फ': 'f', 'य': 'y' };
const NUKTA = '़';
const HALANT = '्';
const NASALS = new Set(['ं', 'ँ']);
const VISARGA = 'ः';
const DEVANAGARI_DIGITS = '०१२३४५६७८९';
const DEVANAGARI_RE = /[ऀ-ॿ]/;

export function hasDevanagari(text) {
  return DEVANAGARI_RE.test(String(text));
}

function translitWord(word) {
  const units = [];
  const chars = [...word];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const last = units[units.length - 1];
    if (CONSONANTS[ch] !== undefined) {
      let c = CONSONANTS[ch];
      if (chars[i + 1] === NUKTA) {
        c = NUKTA_FORMS[ch] ?? c;
        i++;
      }
      units.push({ c, v: null, tail: '' });
    } else if (MATRAS[ch] !== undefined) {
      if (last && last.c && last.v === null) last.v = MATRAS[ch];
      else units.push({ c: '', v: MATRAS[ch], tail: '' });
    } else if (ch === HALANT) {
      if (last && last.c) last.v = '';
    } else if (VOWELS[ch] !== undefined) {
      units.push({ c: '', v: VOWELS[ch], tail: '' });
    } else if (NASALS.has(ch) || ch === VISARGA) {
      const t = ch === VISARGA ? 'h' : 'n';
      if (last && last.raw === undefined) {
        if (last.v === null) last.v = 'a';
        last.tail += t;
      }
    } else if (ch === NUKTA) {
      // Stray nukta: ignore.
    } else if (DEVANAGARI_DIGITS.includes(ch)) {
      units.push({ raw: String(DEVANAGARI_DIGITS.indexOf(ch)) });
    } else if (ch === '।' || ch === '॥') {
      units.push({ raw: '.' });
    } else {
      units.push({ raw: ch });
    }
  }

  const letters = units.filter((u) => u.raw === undefined);
  const isCons = (u) => u && u.raw === undefined && u.c !== '';
  const keepsVowel = (u) => u && u.raw === undefined && u.v !== '';

  // Word-final schwa is silent: पनीर → paneer, not paneera.
  if (letters.length > 1) {
    const end = letters[letters.length - 1];
    if (isCons(end) && end.v === null && !end.tail) end.v = '';
  }
  // Medial schwa deletion: V C(a) C V → V C C V  (कमरा → kamra, रखना → rakhna).
  for (let i = 1; i < letters.length - 1; i++) {
    const u = letters[i];
    if (isCons(u) && u.v === null && !u.tail && keepsVowel(letters[i - 1])) {
      const next = letters[i + 1];
      if (isCons(next) && keepsVowel(next)) {
        u.v = '';
        i++;
      }
    }
  }

  let out = units
    .map((u) => (u.raw !== undefined ? u.raw : u.c + (u.v === null ? 'a' : u.v) + u.tail))
    .join('');
  // Hinglish spelling habits for word endings: हुआ → hua, पानी → paani, आलू → aalu.
  if (out.length > 2) out = out.replace(/aa$/, 'a').replace(/ee$/, 'i').replace(/oo$/, 'u');
  return out;
}

export function transliterate(text) {
  return String(text)
    .split(/(\s+)/)
    .map((part) => (DEVANAGARI_RE.test(part) ? translitWord(part) : part))
    .join('');
}
