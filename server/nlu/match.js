// Spelling/phonetic keys and fuzzy matching for Hinglish words.
//
// Two key levels:
//  - numKey: light normalisation (vowel length, doubled letters, spelling variants).
//    Safe for number words, where aspirates matter (saat = 7, saath = 60).
//  - itemKey: numKey plus aspirate/sibilant folding, for item names where speakers
//    and recognisers vary a lot (dhaniya / dania, makkhan / makhan).

export function numKey(word) {
  let w = String(word).toLowerCase().replace(/[^a-z0-9.]/g, '');
  w = w
    .replace(/chh/g, 'ch')
    .replace(/chch/g, 'ch')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/ee/g, 'i')
    .replace(/ii/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/uu/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/([a-z])\1+/g, '$1');
  return w;
}

export function itemKey(phrase) {
  let w = numKey(String(phrase).replace(/\s+/g, ''));
  w = w
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/jh/g, 'j')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/ph/g, 'f')
    .replace(/bh/g, 'b')
    .replace(/sh/g, 's')
    .replace(/ck/g, 'k')
    .replace(/q/g, 'k')
    .replace(/iya/g, 'ia')
    .replace(/([a-z])\1+/g, '$1');
  return w;
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

export function similarity(a, b) {
  const max = Math.max(a.length, b.length);
  if (!max) return 1;
  return 1 - levenshtein(a, b) / max;
}

// Build a matcher over catalogue entries: [{ id, aliases: [...] }].
// Returns best matches for n-grams of the token list.
export function buildMatcher(entries) {
  const index = [];
  for (const entry of entries) {
    for (const alias of entry.aliases) {
      const words = alias.toLowerCase().split(/\s+/).filter(Boolean);
      index.push({ id: entry.id, alias, n: words.length, key: itemKey(alias) });
    }
  }
  return {
    // Best entry for an exact phrase (used for suggestions and learned aliases).
    score(phrase) {
      const key = itemKey(phrase);
      const best = new Map();
      for (const row of index) {
        const s = similarity(key, row.key);
        if (!best.has(row.id) || best.get(row.id) < s) best.set(row.id, s);
      }
      return [...best.entries()]
        .map(([id, s]) => ({ id, score: s }))
        .sort((x, y) => y.score - x.score);
    },
    // Scan tokens; return non-overlapping matches, longest/best first.
    find(tokens, { skip = new Set(), threshold = 0.8 } = {}) {
      const candidates = [];
      for (let i = 0; i < tokens.length; i++) {
        if (skip.has(i)) continue;
        for (let n = 3; n >= 1; n--) {
          if (i + n > tokens.length) continue;
          let blocked = false;
          for (let k = i; k < i + n; k++) if (skip.has(k)) blocked = true;
          if (blocked) continue;
          const phrase = tokens.slice(i, i + n).join(' ');
          const key = itemKey(phrase);
          if (key.length < 3) continue;
          for (const row of index) {
            const s = similarity(key, row.key);
            // Short words must match exactly: "do"/"dal" style collisions are costly.
            const needed = key.length <= 4 ? 1 : threshold;
            if (s >= needed) candidates.push({ id: row.id, start: i, end: i + n, score: s, alias: row.alias, phrase });
          }
        }
      }
      candidates.sort((a, b) => b.score - a.score || (b.end - b.start) - (a.end - a.start));
      const taken = new Set();
      const out = [];
      for (const c of candidates) {
        let overlap = false;
        for (let k = c.start; k < c.end; k++) if (taken.has(k)) overlap = true;
        if (overlap) continue;
        for (let k = c.start; k < c.end; k++) taken.add(k);
        out.push(c);
      }
      return out.sort((a, b) => a.start - b.start);
    },
  };
}
