// Transcript → proposed action. Rule-based and deterministic, so the core flow
// works with no API key. The LLM fallback (server/llm.js) only handles
// sentences this parser cannot place, and its output goes through the same
// server-side validation.

import { transliterate, hasDevanagari } from './translit.js';
import { findNumbers, readNumber } from './numbers.js';
import { itemKey } from './match.js';
import * as L from './lexicon.js';

const EN_WORDS = new Set(
  'show today todays sales sale margin for both outlets outlet used use received receive paid add remove table cash how much what is the stock low expenses expense week this yesterday please record of and to from supplier kitchen usage wastage wasted bottle bottles crate kg litre liters litres pieces confirm yes no cancel ok okay tell me left orders order profit'
    .split(' ')
    .map(itemKey),
);
const HI_WORDS = new Set(
  'hai hua hui hue gaya gayi kitna kitni kitne aaj kal dono se ke ki ka ko mein me pe par aur ya batao bata karo kiya diye diya aaye aaya aayi haan nahi nahin theek kharab kharcha bacha kam sab rupaye ho tha thi raha rahi wala liye hafte'
    .split(' ')
    .map(itemKey),
);

const SERVING = new Set(['plate', 'plates', 'pleet', 'plet', 'glass', 'glasses', 'gilaas', 'gilas', 'glaas', 'bowl', 'katori', 'cup', 'kap', 'piece', 'pieces', 'pees', 'serving', 'full', 'half'].map(itemKey));

export function normalizeTranscript(text) {
  let s = transliterate(String(text ?? ''));
  s = s.replace(/₹\s*/g, ' rs ');
  s = s.toLowerCase();
  s = s.replace(/(\d),(?=\d)/g, '$1');
  s = s.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2');
  s = s.replace(/[^a-z0-9.\s]/g, ' ');
  s = s.replace(/(^|[^\d])\.|\.(?!\d)/g, '$1 ');
  return s.replace(/\s+/g, ' ').trim();
}

export function tokenize(s) {
  return s ? s.split(' ') : [];
}

export function detectLanguage(original, tokens) {
  let en = 0;
  let hi = 0;
  for (const t of tokens) {
    const k = itemKey(t);
    if (EN_WORDS.has(k)) en++;
    else if (HI_WORDS.has(k)) hi++;
  }
  if (hasDevanagari(original)) return en > 0 ? 'hi-en' : 'hi';
  if (en > 0 && hi === 0) return 'en';
  if (hi > 0 && en === 0) return 'hi';
  return 'hi-en';
}

function phraseHit(tokens, phrases) {
  for (const phrase of phrases) {
    const key = itemKey(phrase);
    const n = phrase.trim().split(/\s+/).length;
    for (let i = 0; i + n <= tokens.length; i++) {
      if (itemKey(tokens.slice(i, i + n).join(' ')) === key) return { start: i, end: i + n };
    }
  }
  return null;
}

function firstPhraseGroup(tokens, groups, field) {
  let best = null;
  for (const g of groups) {
    const hit = phraseHit(tokens, g.phrases);
    if (hit && (!best || hit.start < best.hit.start)) best = { value: g[field], hit };
  }
  return best;
}

function unitAt(tokens, i) {
  if (i >= tokens.length) return null;
  const k = itemKey(tokens[i]);
  if (L.UNITS.has(k)) return { unit: L.UNITS.get(k), index: i };
  if (L.SHORT_UNITS.has(tokens[i])) return { unit: L.SHORT_UNITS.get(tokens[i]), index: i };
  return null;
}

function keySetIndexes(keys, set) {
  const out = [];
  keys.forEach((k, i) => {
    if (set.has(k)) out.push(i);
  });
  return out;
}

export function parse(text, ctx) {
  const roman = normalizeTranscript(text);
  const tokens = tokenize(roman);
  const keys = tokens.map(itemKey);
  const lang = detectLanguage(text, tokens);
  const has = (set) => keys.some((k) => set.has(k));
  const result = { roman, tokens, lang, intent: 'unknown', fields: {}, missing: [], numbers: [], heard: {} };
  if (!tokens.length) return result;

  const numbers = findNumbers(tokens);
  result.numbers = numbers;
  const skip = new Set();
  for (const n of numbers) for (let k = n.start; k < n.end; k++) skip.add(k);
  const unitIdx = new Map();
  for (const n of numbers) {
    const u = unitAt(tokens, n.end);
    if (u) {
      unitIdx.set(n, u);
      skip.add(u.index);
    }
  }
  keys.forEach((k, i) => {
    if (L.STOPWORDS.has(k) || L.UNITS.has(k)) skip.add(i);
  });

  const receiptWord =
    has(L.RECEIPT) || tokens.some((t, i) => t === 'aa' && /^(gaya|gaye|gayi|gai)$/.test(tokens[i + 1] ?? ''));
  const wastageWord = has(L.WASTAGE);
  const usageWord = has(L.USAGE);
  const queryWord = has(L.QUERY);
  const cancelFirst = L.CANCEL.has(keys[0]);
  const confirmWord = has(L.CONFIRM);
  const tableAt = keys.findIndex((k) => L.TABLE.has(k));

  const payment = firstPhraseGroup(tokens, L.PAYMENT, 'method');
  if (payment) for (let k = payment.hit.start; k < payment.hit.end; k++) skip.add(k);
  const category = firstPhraseGroup(tokens, L.EXPENSE_CATEGORIES, 'id');
  if (category) for (let k = category.hit.start; k < category.hit.end; k++) skip.add(k);
  const currencyIdx = keySetIndexes(keys, L.CURRENCY);
  for (const i of currencyIdx) skip.add(i);

  // ---- Orders: "table 6 pe do cold drink add karo"
  if (tableAt >= 0) {
    let tableNo = null;
    let after = tableAt + 1;
    if (after < tokens.length && /^(number|no|nambar|num|nr)$/.test(tokens[after])) after++;
    const tn = readNumber(tokens, after);
    if (tn) tableNo = tn.value;
    const orderSkip = new Set(skip);
    orderSkip.add(tableAt);
    if (tn) for (let k = tn.start; k < tn.end; k++) orderSkip.add(k);
    const lines = [];
    for (const m of ctx.menu.find(tokens, { skip: orderSkip })) {
      let qty = 1;
      let numberInfo = null;
      // The quantity is the closest number before the dish, allowing a serving word in between
      // ("2 plates dal makhani", "do glass chaas").
      const before = numbers
        .filter((n) => n.end <= m.start && m.start - n.end <= 2 && (!tn || n.start !== tn.start))
        .filter((n) => tokens.slice(n.end, m.start).every((w) => SERVING.has(itemKey(w)) || L.UNITS.has(itemKey(w))))
        .pop();
      if (before) {
        qty = before.value;
        numberInfo = { value: before.value, alternates: before.alternates, confusable: before.confusable };
      }
      lines.push({ menuId: m.id, qty, score: m.score, numberInfo });
    }
    result.intent = has(L.ORDER_REMOVE) ? 'order_remove' : 'order_add';
    result.fields = { tableNo, lines, tableInfo: tn ? { value: tn.value, alternates: tn.alternates, confusable: tn.confusable } : null };
    if (tableNo === null) result.missing.push('tableNo');
    if (!lines.length) result.missing.push('lines');
    return result;
  }

  const items = ctx.inventory.find(tokens, { skip });
  const item = items[0] ?? null;

  // ---- Short replies to a pending card: haan / nahi / "nahi, 600 tha"
  if (tokens.length <= 6 && cancelFirst) {
    if (numbers.length || item) {
      result.intent = 'correction';
      const n = numbers[0];
      if (n) {
        result.fields.number = n.value;
        const u = unitIdx.get(n);
        if (u) result.fields.unit = u.unit;
      }
      if (item) result.fields.itemId = item.id;
      return result;
    }
    result.intent = 'cancel';
    return result;
  }
  if (tokens.length <= 5 && confirmWord && !numbers.length && !item && !queryWord) {
    result.intent = 'confirm';
    return result;
  }

  // ---- Questions: "aaj kitni sale hui?", "show today's sales and margin"
  if (queryWord) {
    const metrics = [];
    for (const g of L.METRICS) if (phraseHit(tokens, g.phrases)) metrics.push(g.metric);
    const period = firstPhraseGroup(tokens, L.PERIODS, 'period')?.value ?? 'today';
    let outlet = null;
    if (has(L.ALL_OUTLETS)) outlet = 'all';
    for (const o of ctx.outlets) if (phraseHit(tokens, o.aliases)) outlet = o.id;
    if (item && !metrics.includes('stock')) metrics.unshift('stock');
    if (!metrics.length) metrics.push('sales');
    result.intent = 'query';
    result.fields = { metrics, period, outlet, itemId: item?.id ?? null };
    return result;
  }

  // ---- Stock: needs an item (or a stock verb) and a quantity
  const stockVerb = wastageWord || receiptWord || usageWord;
  const money = currencyIdx.length > 0;
  const expenseSignal = money || has(L.EXPENSE_VERBS) || category || payment;

  if (item || (stockVerb && !expenseSignal)) {
    const qtyNum = pickQuantity(numbers, item, unitIdx, currencyIdx);
    const fields = { itemId: item?.id ?? null, itemScore: item?.score ?? 0 };
    if (qtyNum) {
      fields.quantity = qtyNum.value;
      fields.unit = unitIdx.get(qtyNum)?.unit ?? null;
      fields.numberInfo = { value: qtyNum.value, alternates: qtyNum.alternates, confusable: qtyNum.confusable };
    }
    const costNum = numbers.find((n) => currencyIdx.includes(n.end) || currencyIdx.includes(n.start - 1));
    if (costNum && costNum !== qtyNum) {
      fields.cost = costNum.value;
      fields.costInfo = { value: costNum.value, alternates: costNum.alternates, confusable: costNum.confusable };
    }
    if (receiptWord) {
      const se = tokens.findIndex((t) => t === 'se');
      if (se > 0) {
        const name = [];
        for (let k = Math.max(0, se - 3); k < se; k++) {
          if (!skip.has(k) && !(item && k >= item.start && k < item.end)) name.push(tokens[k]);
        }
        if (!name.length && keys.slice(0, se).includes(itemKey('supplier'))) name.push('supplier');
        if (name.length) fields.supplier = name.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
      }
    }
    if (wastageWord) {
      result.intent = 'wastage';
      fields.reason = tokens.find((t, i) => L.WASTAGE.has(keys[i])) ?? 'wastage';
    } else if (receiptWord) result.intent = 'stock_receipt';
    else if (usageWord) result.intent = 'stock_usage';
    else if (item && qtyNum && !expenseSignal) result.intent = 'stock_unclear';
    if (result.intent !== 'unknown') {
      if (!item) {
        result.missing.push('itemId');
        const leftover = tokens.filter((_, i) => !skip.has(i) && !L.USAGE.has(keys[i]) && !L.RECEIPT.has(keys[i]) && !L.WASTAGE.has(keys[i]));
        result.heard.item = leftover.join(' ');
      }
      if (!qtyNum) result.missing.push('quantity');
      result.fields = fields;
      return result;
    }
  }

  // ---- Expense: "650 rupaye petty cash se cleaning supplies ke liye diye"
  if (expenseSignal && (money || numbers.length || has(L.EXPENSE_VERBS) || category)) {
    let amount = null;
    let amountNum = null;
    for (const n of numbers) {
      if (currencyIdx.includes(n.end) || currencyIdx.includes(n.start - 1)) {
        amountNum = n;
        break;
      }
    }
    if (!amountNum && numbers.length) amountNum = numbers.reduce((a, b) => (b.value > a.value ? b : a));
    if (amountNum) amount = amountNum.value;
    result.intent = 'expense';
    result.fields = {
      amount,
      method: payment?.value ?? null,
      category: category?.value ?? 'misc',
      numberInfo: amountNum ? { value: amountNum.value, alternates: amountNum.alternates, confusable: amountNum.confusable } : null,
    };
    if (amount === null) result.missing.push('amount');
    if (!payment) result.missing.push('method');
    return result;
  }

  if (confirmWord && tokens.length <= 6) result.intent = 'confirm';
  return result;
}

function pickQuantity(numbers, item, unitIdx, currencyIdx) {
  const candidates = numbers.filter((n) => !currencyIdx.includes(n.end) && !currencyIdx.includes(n.start - 1));
  if (!candidates.length) return null;
  const withUnit = candidates.filter((n) => unitIdx.has(n));
  const pool = withUnit.length ? withUnit : candidates;
  if (!item) return pool[0];
  const before = pool.filter((n) => n.end <= item.start);
  if (before.length) return before[before.length - 1];
  return pool[0];
}
