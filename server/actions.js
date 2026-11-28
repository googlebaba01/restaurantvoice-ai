// The command lifecycle. The parser (or optional LLM) only PROPOSES an action;
// everything here runs on the server: permissions, outlet scope, catalogue and
// unit checks, stock on hand, duplicates, unusual quantities, approval limits,
// confidence gating, and the confirm → save → undo trail.

import { EXPENSE_LIMITS, PERMISSIONS, QUERY_METRICS, USERS } from './catalogue.js';
import { llmEnabled, llmParse } from './llm.js';
import * as M from './metrics.js';
import { parse } from './nlu/parse.js';
import { inr, inrDeva, join, labels, num, say } from './replies.js';
import { balance, itemById, menuById, nextId, rebuildMatchers, round } from './state.js';
import * as T from './time.js';

export const LIMITS = {
  unheard: 0.6, // below this overall confidence: ask to repeat
  field: 0.75, // below this a field is never auto-filled
  duplicateMs: 2 * 60 * 1000,
  undoMs: 5 * 60 * 1000,
  unusualFactor: 3,
};

const STOCK = new Set(['stock_usage', 'wastage', 'stock_receipt']);
const OPEN = new Set(['awaiting_confirmation', 'needs_choice', 'needs_field']);
const INTENT_LABEL = {
  stock_usage: { en: 'Stock usage', hi: 'Stock usage', deva: 'स्टॉक यूसेज' },
  wastage: { en: 'Wastage', hi: 'Wastage', deva: 'वेस्टेज' },
  stock_receipt: { en: 'Receiving stock', hi: 'Stock receive', deva: 'स्टॉक रिसीव' },
  expense: { en: 'Expense entry', hi: 'Expense', deva: 'खर्चा' },
  order_add: { en: 'Table orders', hi: 'Table order', deva: 'टेबल ऑर्डर' },
  order_remove: { en: 'Table orders', hi: 'Table order', deva: 'टेबल ऑर्डर' },
  query: { en: 'Reports', hi: 'Report', deva: 'रिपोर्ट' },
};
const CHIP_INTENT = { stock_usage: 'Kitchen usage', wastage: 'Wastage', stock_receipt: 'Received' };

export class ActionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));
const ctx = (state) => state.matchers;
const replyLang = (cmd) => (cmd.lang === 'en' ? 'en' : 'hi');

function getOwnCommand(state, user, id) {
  const cmd = state.commands.get(id);
  if (!cmd || cmd.userId !== user.id) throw new ActionError(404, 'command not found');
  return cmd;
}

function outletFor(user, requested) {
  if (user.outlet) return user.outlet;
  return ['indiranagar', 'koramangala'].includes(requested) ? requested : 'indiranagar';
}

// ---------------------------------------------------------------- interpret

const MAX_QTY = 100000;
const MAX_AMOUNT = 10000000;
// User-supplied values: only numbers and numeric strings become numbers; anything else is NaN (→ 400).
const toNum = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN);
const isFiniteIn = (v, max) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max;

function validateInput(input) {
  const bad = (msg) => {
    throw new ActionError(400, msg);
  };
  if (input === null || typeof input !== 'object' || Array.isArray(input)) bad('body must be an object');
  if (input.transcript !== undefined && typeof input.transcript !== 'string') bad('transcript must be a string');
  if (input.confidence !== undefined && typeof input.confidence !== 'number') bad('confidence must be a number');
  if (input.pendingId !== undefined && input.pendingId !== null && typeof input.pendingId !== 'string') bad('pendingId must be a string');
  if (input.outletId !== undefined && typeof input.outletId !== 'string') bad('outletId must be a string');
  if (input.typed !== undefined && typeof input.typed !== 'boolean') bad('typed must be a boolean');
  if (input.signal !== undefined && (input.signal === null || typeof input.signal !== 'object')) bad('signal must be an object');
  if (input.alternatives !== undefined) {
    if (!Array.isArray(input.alternatives)) bad('alternatives must be an array');
    for (const a of input.alternatives) {
      if (!a || typeof a !== 'object' || typeof a.transcript !== 'string') bad('alternative.transcript must be a string');
      if (a.confidence !== undefined && typeof a.confidence !== 'number') bad('alternative.confidence must be a number');
    }
  }
}

// The new utterance's safety signals carry into the card it answers.
function absorbUtterance(pending, cmd, { numberAnswer = false } = {}) {
  pending.asrConfidence = Math.min(pending.asrConfidence, cmd.asrConfidence);
  pending.signal = { whisper: pending.signal.whisper || cmd.signal.whisper, noisy: pending.signal.noisy || cmd.signal.noisy };
  pending.typed = pending.typed && cmd.typed;
  // Only a reply that carries a new number replaces the evidence used to check that number.
  if (numberAnswer) pending.alternatives = cmd.alternatives;
}

const numberInfoOf = (n) => (n ? { value: n.value, alternates: n.alternates, confusable: n.confusable } : null);

// The LLM may propose an intent and catalogue ids, but numbers must come from the transcript.
export function reconcileLlmNumbers(fields, parsed) {
  const found = new Set(parsed.numbers.map((n) => n.value));
  const infoFor = (v) => numberInfoOf(parsed.numbers.find((n) => n.value === v));
  if (fields.quantity != null) fields.quantity = found.has(fields.quantity) ? fields.quantity : null;
  if (fields.quantity != null) fields.numberInfo = infoFor(fields.quantity);
  if (fields.amount != null) fields.amount = found.has(fields.amount) ? fields.amount : null;
  if (fields.amount != null) fields.numberInfo = infoFor(fields.amount);
  if (fields.tableNo != null) fields.tableNo = found.has(fields.tableNo) ? fields.tableNo : null;
  if (fields.lines) fields.lines = fields.lines.filter((l) => l.qty === 1 || found.has(l.qty));
  return fields;
}

export async function interpret(state, user, input = {}) {
  const id = typeof input.commandId === 'string' && /^[\w-]{6,64}$/.test(input.commandId) ? input.commandId : nextId(state, 'cmd');
  validateInput(input);
  const existing = state.commands.get(id);
  if (existing) {
    // A retry of the same utterance returns the same result, but only to the same person.
    if (existing.userId !== user.id) throw new ActionError(409, 'commandId already used');
    return existing.status === 'reply' && existing.linkedTo ? state.commands.get(existing.linkedTo) : existing;
  }

  const now = T.now();
  const typed = !!input.typed;
  const transcript = String(input.transcript ?? '').slice(0, 500);
  const parsed = parse(transcript, ctx(state));
  const cmd = {
    id,
    ts: now,
    userId: user.id,
    outletId: outletFor(user, input.outletId),
    shift: T.shiftOf(now),
    transcript,
    roman: parsed.roman,
    lang: parsed.lang,
    asrConfidence: typed ? 1 : clamp01(input.confidence ?? 0.9),
    alternatives: Array.isArray(input.alternatives)
      ? input.alternatives.slice(0, 5).map((a) => ({ transcript: String(a?.transcript ?? '').slice(0, 500), confidence: clamp01(a?.confidence) }))
      : [],
    signal: { whisper: !!input.signal?.whisper, noisy: !!input.signal?.noisy },
    typed,
    parsedBy: 'rules',
    intent: parsed.intent,
    fields: { ...parsed.fields },
    heard: parsed.heard ?? {},
    resolved: {},
    history: [{ ts: now, event: 'heard', text: transcript }],
    status: 'new',
  };
  state.commands.set(id, cmd);

  if (!transcript.trim() || (!typed && cmd.asrConfidence < LIMITS.unheard)) {
    cmd.status = 'unheard';
    cmd.reply = say(replyLang(cmd), 'unheard');
    return cmd;
  }

  const pending = typeof input.pendingId === 'string' ? state.commands.get(input.pendingId) : null;
  const pendingOpen = pending && pending.userId === user.id && OPEN.has(pending.status);
  if (pendingOpen) {
    const handled = handlePendingReply(state, user, pending, cmd, parsed);
    if (handled) {
      cmd.status = 'reply';
      cmd.linkedTo = pending.id;
      cmd.reply = pending.reply;
      return pending;
    }
  }

  if (cmd.intent === 'unknown' && llmEnabled()) {
    const llm = await llmParse(cmd.roman, user).catch(() => null);
    if (llm) {
      cmd.parsedBy = 'llm';
      cmd.intent = llm.intent;
      cmd.fields = reconcileLlmNumbers(llm.fields, parsed);
    }
  }

  if (pendingOpen && cmd.intent !== 'unknown' && !['confirm', 'cancel', 'correction'].includes(cmd.intent)) {
    pending.status = 'superseded';
    pending.history.push({ ts: now, event: 'superseded', by: id });
  }
  evaluate(state, user, cmd);
  return cmd;
}

// A short utterance answering the open card: haan / nahi / "nahi, 600 tha" /
// a number for a choice / the missing field. Returns the pending command, or
// null when the utterance is a fresh command.
function handlePendingReply(state, user, pending, cmd, parsed) {
  const note = (event) => pending.history.push({ ts: cmd.ts, event, text: cmd.transcript, commandId: cmd.id });
  if (parsed.intent === 'confirm') {
    note('voice-confirm');
    if (pending.status !== 'awaiting_confirmation') {
      pending.reply = say(replyLang(pending), 'choose_first');
      return pending;
    }
    return confirmCommand(state, user, pending.id, { via: 'voice' });
  }
  if (parsed.intent === 'cancel') {
    note('voice-cancel');
    return cancelCommand(state, user, pending.id);
  }

  const numbers = parsed.numbers.map((n) => n.value);
  if (pending.status === 'needs_choice' && pending.choices) {
    const { field, options } = pending.choices;
    if (['number', 'table', 'line_qty', 'cost'].includes(field)) {
      const hit = options.find((o) => numbers.includes(o.value));
      if (hit) {
        note('voice-choice');
        absorbUtterance(pending, cmd);
        return chooseOption(state, user, pending.id, { field, value: hit.value, menuId: pending.choices.menuId });
      }
    } else if (field === 'itemId') {
      const item = parsed.fields.itemId ?? state.matchers.inventory.find(parsed.tokens)[0]?.id ?? null;
      if (item) {
        note('voice-choice');
        absorbUtterance(pending, cmd);
        return chooseOption(state, user, pending.id, { field, value: item });
      }
    } else if (field === 'intent' && STOCK.has(parsed.intent)) {
      note('voice-choice');
      absorbUtterance(pending, cmd);
      return chooseOption(state, user, pending.id, { field, value: parsed.intent });
    }
  }

  if (parsed.intent === 'correction') {
    note('voice-correction');
    absorbUtterance(pending, cmd, { numberAnswer: parsed.fields.number != null });
    applyCorrection(pending, parsed.fields, parsed.numbers[0], cmd.typed);
    evaluate(state, user, pending);
    return pending;
  }

  if (pending.status === 'needs_field') {
    const f = pending.fields;
    let filled = false;
    if (pending.intent === 'expense') {
      if (f.amount == null && numbers.length) {
        const n = parsed.numbers.reduce((a, b) => (b.value > a.value ? b : a));
        f.amount = n.value;
        f.numberInfo = numberInfoOf(n);
        filled = true;
      }
      if (!f.method && parsed.fields.method) {
        f.method = parsed.fields.method;
        filled = true;
      }
    } else if (STOCK.has(pending.intent) && f.quantity == null && parsed.numbers.length) {
      f.quantity = parsed.numbers[0].value;
      f.numberInfo = numberInfoOf(parsed.numbers[0]);
      if (parsed.fields.unit) f.unit = parsed.fields.unit;
      filled = true;
    } else if (pending.intent.startsWith('order_') && f.tableNo == null && numbers.length) {
      f.tableNo = numbers[0];
      f.tableInfo = numberInfoOf(parsed.numbers[0]);
      filled = true;
    }
    if (filled) {
      note('voice-fill');
      absorbUtterance(pending, cmd, { numberAnswer: parsed.numbers.length > 0 });
      pending.resolved.number = cmd.typed;
      pending.resolved.table = cmd.typed;
      evaluate(state, user, pending);
      return pending;
    }
  }
  return null;
}

function applyCorrection(cmd, fields, number, typed) {
  const f = cmd.fields;
  if (fields.itemId && STOCK.has(cmd.intent)) f.itemId = fields.itemId;
  if (fields.number != null) {
    if (cmd.intent === 'expense') f.amount = fields.number;
    else if (STOCK.has(cmd.intent)) {
      f.quantity = fields.number;
      if (fields.unit) f.unit = fields.unit;
    } else if (cmd.intent.startsWith('order_') && f.lines?.length) {
      f.lines[0].qty = fields.number;
      f.lines[0].numberInfo = numberInfoOf(number);
    }
    f.numberInfo = numberInfoOf(number);
    // A spoken correction is checked like any spoken number; only typed input is taken as exact.
    cmd.resolved.number = !!typed;
  }
}

// ---------------------------------------------------------------- evaluate

function setStatus(cmd, status, reply) {
  cmd.status = status;
  cmd.reply = reply;
  return cmd;
}

export function evaluate(state, user, cmd) {
  const lang = replyLang(cmd);
  cmd.flags = {};
  cmd.chips = [];
  cmd.choices = null;
  cmd.requiresTap = false;
  cmd.needsApproval = false;

  if (['confirm', 'cancel', 'correction'].includes(cmd.intent)) return setStatus(cmd, 'not_understood', say(lang, 'nothing_pending'));
  if (cmd.intent === 'unknown') return setStatus(cmd, 'not_understood', say(lang, 'not_understood'));

  if (cmd.intent === 'stock_unclear') {
    const allowed = [...STOCK].filter((i) => PERMISSIONS[user.role].includes(i));
    if (!allowed.length) return setStatus(cmd, 'rejected', say(lang, 'no_permission', { what: INTENT_LABEL.stock_usage }));
    const item = itemById(cmd.fields.itemId);
    cmd.choices = {
      field: 'intent',
      options: allowed.map((i) => ({ value: i, label: { stock_usage: 'Use hua', stock_receipt: 'Aaya (received)', wastage: 'Kharab (wastage)' }[i] })),
    };
    return setStatus(cmd, 'needs_choice', say(lang, 'stock_unclear', { q: num(cmd.fields.quantity), u: labels.unitL(cmd.fields.unit ?? item.unit), item: labels.itemL(item) }));
  }

  if (!PERMISSIONS[user.role].includes(cmd.intent)) {
    return setStatus(cmd, 'rejected', say(lang, 'no_permission', { what: INTENT_LABEL[cmd.intent] ?? INTENT_LABEL.query }));
  }
  if (cmd.intent === 'query') return answerQuery(state, user, cmd);
  if (STOCK.has(cmd.intent)) return evalStock(state, user, cmd);
  if (cmd.intent === 'expense') return evalExpense(state, user, cmd);
  if (cmd.intent === 'order_add' || cmd.intent === 'order_remove') return evalOrder(state, user, cmd);
  return setStatus(cmd, 'not_understood', say(lang, 'not_understood'));
}

// Confidence of a number field, and the values it might really be.
function numberCheck(state, cmd, value, { info = cmd.fields.numberInfo, extract = (p) => p.numbers[0]?.value, resolved = cmd.resolved.number } = {}) {
  info = info ?? { value, alternates: [], confusable: false };
  if (resolved) return { confidence: 1, options: [] };
  const options = new Set([value]);
  let confidence = cmd.asrConfidence;
  if (info.confusable) confidence *= 0.85;
  if (cmd.signal.noisy) confidence *= 0.9;
  let altDisagree = false;
  for (const alt of cmd.alternatives.slice(1)) {
    const p = parse(alt.transcript, ctx(state));
    const n = extract(p);
    if (n != null && n !== value) {
      altDisagree = true;
      options.add(n);
    }
  }
  if (altDisagree) confidence *= 0.8;
  if (confidence < LIMITS.field) for (const a of info.alternates ?? []) options.add(a);
  // Recogniser alternatives that disagree on the number always ask, whatever the confidence.
  // A sound-alike word alone (teen/tees) at high confidence is confirmed by the read-back instead.
  const ask = altDisagree || confidence < LIMITS.field;
  return { confidence: round(confidence), options: ask ? [...options] : [] };
}

function toBase(item, qty, unit) {
  if (qty == null || !(qty > 0)) return { ok: false };
  if (!unit) return { ok: true, qty };
  const u = item.unit;
  if (u === 'kg' && unit === 'kg') return { ok: true, qty };
  if (u === 'kg' && unit === 'g') return { ok: true, qty: qty / 1000 };
  if (u === 'l' && unit === 'l') return { ok: true, qty };
  if (u === 'l' && unit === 'ml') return { ok: true, qty: qty / 1000 };
  if (u === 'pcs' && ['pcs', 'bottle', 'packet', 'plate'].includes(unit)) return { ok: true, qty };
  if (u === 'pcs' && unit === 'dozen') return { ok: true, qty: qty * 12 };
  if (u === 'pcs' && unit === 'crate' && item.packs?.crate) return { ok: true, qty: qty * item.packs.crate };
  if (u === 'bunch' && ['bunch', 'pcs'].includes(unit)) return { ok: true, qty };
  return { ok: false };
}

function findDuplicate(state, cmd, match) {
  const now = T.now();
  for (const c of state.commands.values()) {
    if (c === cmd || c.userId !== cmd.userId || c.intent !== cmd.intent) continue;
    if (!['saved', 'pending_approval'].includes(c.status) || !c.savedAt || now - c.savedAt > LIMITS.duplicateMs) continue;
    if (match(c)) return Math.max(1, Math.round((now - c.savedAt) / 60000));
  }
  return null;
}

function finishReadback(cmd, readback) {
  const lang = replyLang(cmd);
  if (cmd.signal.whisper || cmd.parsedBy === 'llm') cmd.requiresTap = true;
  if (cmd.asrConfidence < LIMITS.field && !cmd.typed) cmd.requiresTap = true;
  const warning = cmd.flags.duplicate
    ? say(lang, 'duplicate', { mins: cmd.flags.duplicate })
    : cmd.flags.unusual
      ? cmd.flags.unusualReply
      : cmd.flags.insufficient != null
        ? cmd.flags.insufficientReply
        : null;
  const parts = [warning ?? readback];
  if (cmd.requiresTap) parts.push(say(lang, 'need_tap'));
  return setStatus(cmd, 'awaiting_confirmation', join(...parts));
}

function evalStock(state, user, cmd) {
  const lang = replyLang(cmd);
  const f = cmd.fields;
  const item = f.itemId ? itemById(f.itemId) : null;
  if (!item) {
    const heard = (cmd.heard?.item ?? '').trim();
    const scored = heard ? state.matchers.inventory.score(heard).filter((s) => s.score > 0.25).slice(0, 3) : [];
    const fallback = ['onion', 'tomato', 'paneer'].map((id) => ({ id }));
    const options = (scored.length ? scored : fallback).map((s) => {
      const it = itemById(s.id);
      return { value: it.id, label: it.name, sub: it.hi };
    });
    cmd.choices = { field: 'itemId', options, heard, allowAll: true };
    return setStatus(cmd, 'needs_choice', heard ? say(lang, 'unknown_item', { heard }) : say(lang, 'missing_item'));
  }
  const itemL = labels.itemL(item);
  if (f.quantity != null && !isFiniteIn(f.quantity, MAX_QTY)) f.quantity = null;
  if (f.quantity == null) {
    cmd.missing = ['quantity'];
    return setStatus(cmd, 'needs_field', say(lang, 'missing_quantity', { item: itemL }));
  }
  const conv = toBase(item, f.quantity, f.unit);
  if (!conv.ok) {
    f.quantity = null;
    f.unit = null;
    cmd.missing = ['quantity'];
    return setStatus(cmd, 'needs_field', say(lang, 'unit_mismatch', { item: itemL, u: labels.unitL(item.unit) }));
  }
  f.baseQty = round(conv.qty);
  const u = labels.unitL(item.unit);

  const check = numberCheck(state, cmd, f.quantity);
  if (check.options.length > 1) {
    cmd.choices = {
      field: 'number',
      options: check.options.map((v) => ({ value: v, label: `${num(v)} ${labels.unitL(f.unit ?? item.unit).en}` })),
    };
    const [a, b] = check.options;
    return setStatus(cmd, 'needs_choice', say(lang, 'number_choice', { a: num(a), b: num(b), u: labels.unitL(f.unit ?? item.unit), item: itemL }));
  }

  const avg = state.avgDailyUsage[cmd.outletId]?.[item.id] ?? 0;
  const limit = cmd.intent === 'stock_receipt' ? 5 * avg + 2 * item.reorder : Math.max(LIMITS.unusualFactor * avg, item.reorder);
  if (!cmd.resolved.unusualOk && f.baseQty > limit) {
    cmd.flags.unusual = true;
    cmd.flags.unusualReply = say(lang, 'unusual', { q: num(f.baseQty), u });
  }
  if (cmd.intent !== 'stock_receipt') {
    const bal = balance(state, cmd.outletId, item.id);
    if (f.baseQty > bal) {
      cmd.flags.insufficient = bal;
      cmd.flags.insufficientReply = say(lang, 'insufficient', { bal: num(bal), u, item: itemL });
    }
  }
  cmd.flags.duplicate = findDuplicate(state, cmd, (c) => c.fields.itemId === item.id && c.fields.baseQty === f.baseQty);

  cmd.chips = [
    { field: 'itemId', label: item.name, confidence: round(Math.min(cmd.asrConfidence, f.itemScore || 1)) },
    { field: 'quantity', label: `${num(f.baseQty)} ${u.en}`, confidence: f.unit ? check.confidence : Math.min(check.confidence, 0.7), note: f.unit ? null : 'unit assumed' },
    { field: 'intent', label: CHIP_INTENT[cmd.intent], confidence: 1 },
    { field: 'shift', label: `${labels.shiftL(cmd.shift).en} shift`, confidence: 1 },
  ];
  if (f.supplier) cmd.chips.push({ field: 'supplier', label: f.supplier, confidence: 0.9 });
  if (f.cost && !isFiniteIn(f.cost, MAX_AMOUNT)) f.cost = null;
  if (f.cost) {
    const costCheck = numberCheck(state, cmd, f.cost, { info: f.costInfo, resolved: cmd.resolved.cost, extract: (p) => p.fields?.cost });
    if (costCheck.options.length > 1) {
      cmd.chips = [];
      cmd.choices = { field: 'cost', options: costCheck.options.map((v) => ({ value: v, label: inr(v) })) };
      return setStatus(cmd, 'needs_choice', say(lang, 'amount_choice', { a: costCheck.options[0], b: costCheck.options[1] }));
    }
    cmd.chips.push({ field: 'cost', label: inr(f.cost), confidence: 0.9 });
    cmd.requiresTap = true; // money always needs a tap
  }
  if (Math.min(...cmd.chips.map((c) => c.confidence)) < LIMITS.field) cmd.requiresTap = true;

  return finishReadback(cmd, say(lang, `readback_${cmd.intent}`, { q: num(f.baseQty), u, item: itemL, shift: labels.shiftL(cmd.shift), supplier: f.supplier, cost: f.cost }));
}

function approverFor(outletId) {
  return USERS.find((u) => u.role === 'manager' && u.outlet === outletId) ?? USERS.find((u) => u.role === 'owner');
}

function evalExpense(state, user, cmd) {
  const lang = replyLang(cmd);
  const f = cmd.fields;
  f.category = f.category ?? 'misc';
  const missing = [];
  if (f.amount != null && !isFiniteIn(f.amount, MAX_AMOUNT)) f.amount = null;
  if (f.amount == null) missing.push('amount');
  if (!f.method) missing.push('method');
  cmd.missing = missing;
  if (missing.length === 2) return setStatus(cmd, 'needs_field', say(lang, 'missing_amount_method'));
  if (missing[0] === 'amount') return setStatus(cmd, 'needs_field', say(lang, 'missing_amount'));
  if (missing[0] === 'method') return setStatus(cmd, 'needs_field', say(lang, 'missing_method'));

  const check = numberCheck(state, cmd, f.amount);
  if (check.options.length > 1) {
    cmd.choices = { field: 'number', options: check.options.map((v) => ({ value: v, label: inr(v) })) };
    return setStatus(cmd, 'needs_choice', say(lang, 'amount_choice', { a: check.options[0], b: check.options[1] }));
  }
  const limit = EXPENSE_LIMITS[user.role];
  if (limit && f.amount > limit) {
    cmd.needsApproval = true;
    cmd.flags.approver = approverFor(cmd.outletId).id;
  }
  cmd.flags.duplicate = findDuplicate(state, cmd, (c) => c.fields.amount === f.amount && c.fields.category === f.category);
  cmd.requiresTap = true; // money always needs a tap
  const cat = labels.cat(f.category);
  cmd.chips = [
    { field: 'amount', label: inr(f.amount), confidence: check.confidence },
    { field: 'category', label: cat.en, confidence: f.category === 'misc' ? 0.7 : 1 },
    { field: 'method', label: labels.method(f.method).en, confidence: 1 },
    { field: 'shift', label: `${labels.shiftL(cmd.shift).en} shift`, confidence: 1 },
  ];
  if (cmd.needsApproval) cmd.chips.push({ field: 'approval', label: `Needs approval (over ${inr(limit)})`, confidence: 1, tone: 'warn' });
  return finishReadback(cmd, say(lang, 'readback_expense', { amount: inr(f.amount), amountDeva: inrDeva(f.amount), cat, method: labels.method(f.method) }));
}

function linesText(lines) {
  const parts = lines.map((l) => {
    const m = menuById(l.menuId);
    return { en: `${l.qty} ${m.name}`, hi: `${l.qty} ${m.name.toLowerCase()}`, deva: `${l.qty} ${m.deva}` };
  });
  return {
    en: parts.map((p) => p.en).join(' and '),
    hi: parts.map((p) => p.hi).join(' aur '),
    deva: parts.map((p) => p.deva).join(' और '),
  };
}

function evalOrder(state, user, cmd) {
  const lang = replyLang(cmd);
  const f = cmd.fields;
  if (f.tableNo == null || f.tableNo < 1 || f.tableNo > 12 || !Number.isInteger(f.tableNo)) {
    f.tableNo = null;
    cmd.missing = ['tableNo'];
    return setStatus(cmd, 'needs_field', say(lang, 'missing_table'));
  }
  if (f.lines?.length) {
    const merged = new Map();
    for (const l of f.lines) {
      const m = merged.get(l.menuId);
      if (m) {
        m.qty += l.qty;
        m.numberInfo = null; // a summed quantity is not one spoken number
        m.resolved = m.resolved && l.resolved;
      } else merged.set(l.menuId, { ...l });
    }
    f.lines = [...merged.values()];
  }
  if (!f.lines?.length || f.lines.some((l) => !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 50)) {
    cmd.missing = ['lines'];
    return setStatus(cmd, 'needs_field', say(lang, 'missing_lines'));
  }
  const tableCheck = numberCheck(state, cmd, f.tableNo, { info: f.tableInfo, extract: (p) => p.fields?.tableNo ?? p.numbers[0]?.value, resolved: cmd.resolved.table });
  const tables = tableCheck.options.filter((v) => Number.isInteger(v) && v >= 1 && v <= 12);
  if (tables.length > 1) {
    cmd.choices = { field: 'table', options: tables.map((v) => ({ value: v, label: `Table ${v}` })) };
    return setStatus(cmd, 'needs_choice', say(lang, 'table_choice', { a: tables[0], b: tables[1] }));
  }
  if (cmd.intent === 'order_remove') {
    const table = state.openOrders[cmd.outletId]?.[f.tableNo];
    const ok = f.lines.every((l) => (table?.lines.find((x) => x.menuId === l.menuId)?.qty ?? 0) >= l.qty);
    if (!ok) return setStatus(cmd, 'rejected', say(lang, 'not_on_table', { table: f.tableNo }));
  }
  const lineChecks = new Map(
    f.lines.map((l) => [l.menuId, numberCheck(state, cmd, l.qty, { info: l.numberInfo, resolved: !!l.resolved, extract: (p) => p.fields?.lines?.find((x) => x.menuId === l.menuId)?.qty ?? 1 })]),
  );
  const disputed = f.lines.find((l) => lineChecks.get(l.menuId).options.filter((v) => Number.isInteger(v) && v >= 1 && v <= 50).length > 1);
  if (disputed) {
    const opts = lineChecks.get(disputed.menuId).options.filter((v) => Number.isInteger(v) && v >= 1 && v <= 50);
    const dish = menuById(disputed.menuId);
    cmd.choices = { field: 'line_qty', menuId: disputed.menuId, options: opts.map((v) => ({ value: v, label: `${v} × ${dish.name}` })) };
    return setStatus(cmd, 'needs_choice', say(lang, 'qty_choice', { a: opts[0], b: opts[1], dish: { en: dish.name, hi: dish.name.toLowerCase(), deva: dish.deva } }));
  }
  const lineConfidence = (l) => Math.min(lineChecks.get(l.menuId).confidence, l.score ?? 1);
  cmd.chips = [
    { field: 'tableNo', label: `Table ${f.tableNo}`, confidence: tableCheck.confidence },
    ...f.lines.map((l) => ({ field: 'line', label: `${cmd.intent === 'order_remove' ? '−' : '+'}${l.qty} ${menuById(l.menuId).name}`, confidence: lineConfidence(l) })),
  ];
  if (Math.min(...cmd.chips.map((c) => c.confidence)) < LIMITS.field) cmd.requiresTap = true;
  return finishReadback(cmd, say(lang, `readback_${cmd.intent}`, { table: f.tableNo, lines: linesText(f.lines) }));
}

function answerQuery(state, user, cmd) {
  const lang = replyLang(cmd);
  const f = cmd.fields;
  const allowed = QUERY_METRICS[user.role] ?? [];
  const metrics = (f.metrics ?? ['sales']).filter((m) => allowed.includes(m));
  if (!metrics.length) return setStatus(cmd, 'rejected', say(lang, 'q_not_allowed'));

  const isOwner = user.role === 'owner';
  let outlet = f.outlet;
  if (!isOwner || !outlet) outlet = isOwner ? (metrics.some((m) => ['cash', 'stock'].includes(m)) ? cmd.outletId : 'all') : user.outlet;
  const ids = outlet === 'all' ? M.allOutletIds() : [outlet];
  const single = outlet === 'all' ? cmd.outletId : outlet;
  const period = f.period ?? 'today';
  const range = M.periodRange(period);
  const replies = [];
  const data = {};

  for (const metric of metrics) {
    if (metric === 'sales') {
      const s = M.salesSummary(state, ids, range);
      data.sales = s;
      if (outlet === 'all') {
        const split = {
          en: s.perOutlet.map((p) => `${labels.outletL(p.outletId).en} ${inr(p.total)}`).join(', '),
          hi: s.perOutlet.map((p) => `${labels.outletL(p.outletId).hi} ${inr(p.total)}`).join(', '),
          deva: s.perOutlet.map((p) => `${labels.outletL(p.outletId).deva} ${inrDeva(p.total)}`).join(', '),
        };
        replies.push(say(lang, 'q_sales_all', { period: labels.periodL[period], total: s.total, orders: s.orders, split }));
      } else {
        replies.push(say(lang, 'q_sales_one', { period: labels.periodL[period], outlet: labels.outletL(outlet), total: s.total, orders: s.orders, upi: s.mixPct.upi }));
      }
    } else if (metric === 'margin') {
      const m = M.marginEstimate(state, ids, range);
      data.margin = m;
      replies.push(say(lang, 'q_margin', { pct: m.pct }));
    } else if (metric === 'expenses') {
      const e = M.expensesSummary(state, ids, range);
      data.expenses = e;
      replies.push(say(lang, 'q_expenses', { period: labels.periodL[period], outlet: labels.outletL(outlet), total: e.total }));
    } else if (metric === 'cash') {
      const c = M.cashSummary(state, single);
      data.cash = c;
      replies.push(say(lang, 'q_cash', { shift: labels.shiftL(c.shift), cashSales: c.cashSales, expected: c.expected }));
    } else if (metric === 'stock') {
      if (f.itemId) {
        const item = itemById(f.itemId);
        const bal = balance(state, single, item.id);
        data.stock = { itemId: item.id, balance: bal };
        replies.push(say(lang, 'q_item', { item: labels.itemL(item), bal: num(bal), u: labels.unitL(item.unit) }));
      } else {
        const low = M.lowStock(state, single);
        data.lowStock = low;
        if (!low.length) replies.push(say(lang, 'q_low_none'));
        else {
          const fmt = (k) => low.map((l) => {
            const it = itemById(l.itemId);
            return `${k === 'deva' ? it.deva : k === 'hi' ? it.name : it.name} ${num(l.closing)} ${labels.unitL(it.unit)[k === 'deva' ? 'deva' : 'en']}`;
          }).join(', ');
          replies.push(say(lang, 'q_low', { list: { en: fmt('en'), hi: fmt('hi'), deva: fmt('deva') } }));
        }
      }
    }
  }
  cmd.answer = { metrics, outlet, period, data };
  cmd.summary = `Question · ${metrics.join(' + ')} · ${outlet === 'all' ? 'both outlets' : outlet}`;
  return setStatus(cmd, 'answered', join(...replies));
}

// ---------------------------------------------------------------- confirm / cancel / choose / edit / undo

export function confirmCommand(state, user, id, { via = 'tap' } = {}) {
  const cmd = getOwnCommand(state, user, id);
  const lang = replyLang(cmd);
  if (['saved', 'pending_approval'].includes(cmd.status)) return cmd; // idempotent
  if (cmd.status !== 'awaiting_confirmation') {
    cmd.reply = say(lang, cmd.status === 'needs_choice' || cmd.status === 'needs_field' ? 'choose_first' : 'nothing_pending');
    return cmd;
  }
  const warnings = (c) => JSON.stringify([!!c.flags?.duplicate, !!c.flags?.unusual, c.flags?.insufficient != null, !!c.needsApproval]);
  const before = warnings(cmd);
  evaluate(state, user, cmd);
  if (cmd.status !== 'awaiting_confirmation' || warnings(cmd) !== before) {
    cmd.history.push({ ts: T.now(), event: 'rechecked-before-save' });
    return cmd; // stock, duplicates or limits changed since the read-back: confirm again
  }
  if (cmd.requiresTap && via !== 'tap') {
    cmd.reply = say(lang, 'need_tap');
    return cmd;
  }
  const now = T.now();
  const f = cmd.fields;
  if (STOCK.has(cmd.intent)) {
    const item = itemById(f.itemId);
    const type = { stock_usage: 'usage', wastage: 'wastage', stock_receipt: 'receipt' }[cmd.intent];
    const mv = {
      id: nextId(state, 'mv'), ts: now, outletId: cmd.outletId, itemId: item.id, type, qty: f.baseQty, source: 'voice', userId: user.id,
      commandId: cmd.id, supplier: f.supplier ?? null, cost: f.cost ?? null, status: cmd.flags.insufficient != null ? 'needs_review' : 'saved',
    };
    state.movements.push(mv);
    cmd.recordId = mv.id;
    const bal = balance(state, cmd.outletId, item.id);
    const u = labels.unitL(item.unit);
    const low = bal < item.reorder && cmd.intent !== 'stock_receipt';
    const parts = low
      ? [say(lang, 'saved_short'), say(lang, 'low_stock', { item: labels.itemL(item), bal: num(bal), u })]
      : [say(lang, 'saved_stock', { item: labels.itemL(item), bal: num(bal), u })];
    if (mv.status === 'needs_review') parts.push(say(lang, 'needs_review'));
    cmd.alert = low ? { kind: 'low_stock', itemId: item.id, balance: bal, reorder: item.reorder } : null;
    cmd.status = 'saved';
    cmd.reply = join(...parts);
    cmd.summary = `${num(f.baseQty)} ${u.en} ${item.name} · ${CHIP_INTENT[cmd.intent].toLowerCase()}`;
  } else if (cmd.intent === 'expense') {
    const exp = {
      id: nextId(state, 'exp'), ts: now, dateKey: T.dateKey(now), outletId: cmd.outletId, shift: cmd.shift, amount: f.amount, method: f.method,
      category: f.category, note: cmd.roman, userId: user.id, status: cmd.needsApproval ? 'pending_approval' : 'saved', source: 'voice', commandId: cmd.id,
    };
    state.expenses.push(exp);
    cmd.recordId = exp.id;
    if (cmd.needsApproval) {
      const approver = USERS.find((u) => u.id === cmd.flags.approver);
      state.approvals.push({ id: nextId(state, 'apv'), ts: now, kind: 'expense', refId: exp.id, outletId: cmd.outletId, requestedBy: user.id, amount: f.amount, status: 'pending', reason: `Over ${inr(EXPENSE_LIMITS[user.role])} ${user.role} limit`, commandId: cmd.id });
      cmd.status = 'pending_approval';
      cmd.reply = say(lang, 'pending_approval', { limit: inr(EXPENSE_LIMITS[user.role]), approver: { en: approver.title ?? approver.short, hi: approver.title ?? approver.short, deva: approver.titleDeva ?? approver.short } });
    } else {
      cmd.status = 'saved';
      cmd.reply = say(lang, 'saved_expense', { amount: inr(f.amount), amountDeva: inrDeva(f.amount) });
    }
    cmd.summary = `${inr(f.amount)} ${labels.cat(f.category).en} · ${labels.method(f.method).en}${cmd.needsApproval ? ' · pending approval' : ''}`;
  } else if (cmd.intent === 'order_add' || cmd.intent === 'order_remove') {
    const tables = state.openOrders[cmd.outletId];
    const table = (tables[f.tableNo] ??= { lines: [] });
    cmd.applied = [];
    for (const l of f.lines) {
      const line = table.lines.find((x) => x.menuId === l.menuId);
      if (cmd.intent === 'order_add') {
        if (line) line.qty += l.qty;
        else table.lines.push({ menuId: l.menuId, qty: l.qty });
        cmd.applied.push({ menuId: l.menuId, delta: l.qty });
      } else if (line) {
        const removed = Math.min(line.qty, l.qty);
        line.qty -= removed;
        cmd.applied.push({ menuId: l.menuId, delta: -removed });
      }
    }
    table.lines = table.lines.filter((x) => x.qty > 0);
    table.updatedAt = now;
    table.updatedBy = user.id;
    table.highlightUntil = now + 8000;
    cmd.recordId = `table_${cmd.outletId}_${f.tableNo}`;
    cmd.status = 'saved';
    cmd.reply = say(lang, 'saved_order', { table: f.tableNo });
    cmd.summary = `Table ${f.tableNo} · ${f.lines.map((l) => `${cmd.intent === 'order_add' ? '+' : '−'}${l.qty} ${menuById(l.menuId).name}`).join(', ')}`;
  } else {
    cmd.reply = say(lang, 'nothing_pending');
    return cmd;
  }
  cmd.savedAt = now;
  cmd.undoUntil = now + LIMITS.undoMs;
  cmd.history.push({ ts: now, event: `confirmed-${via}` });
  return cmd;
}

export function cancelCommand(state, user, id) {
  const cmd = getOwnCommand(state, user, id);
  if (OPEN.has(cmd.status)) {
    cmd.status = 'cancelled';
    cmd.reply = say(replyLang(cmd), 'cancelled');
    cmd.history.push({ ts: T.now(), event: 'cancelled' });
  }
  return cmd;
}

export function chooseOption(state, user, id, { field, value, menuId } = {}) {
  const cmd = getOwnCommand(state, user, id);
  const lang = replyLang(cmd);
  if (!OPEN.has(cmd.status)) return cmd;
  let learned = null;
  if (field === 'number') {
    const v = toNum(value);
    if (!isFiniteIn(v, cmd.intent === 'expense' ? MAX_AMOUNT : MAX_QTY)) throw new ActionError(400, 'invalid number');
    if (cmd.intent === 'expense') cmd.fields.amount = v;
    else cmd.fields.quantity = v;
    cmd.resolved.number = true;
  } else if (field === 'itemId') {
    const item = itemById(value);
    if (!item) throw new ActionError(400, 'unknown item');
    cmd.fields.itemId = item.id;
    cmd.fields.itemScore = 1;
    const heard = (cmd.choices?.heard ?? cmd.heard?.item ?? '').trim();
    if (heard && heard.length >= 3 && !item.aliases.includes(heard)) {
      state.learnedAliases.push({ itemId: item.id, phrase: heard, by: user.id, ts: T.now() });
      rebuildMatchers(state);
      learned = say(lang, 'alias_learned', { heard, item: labels.itemL(item) });
    }
  } else if (field === 'intent') {
    if (!STOCK.has(value)) throw new ActionError(400, 'invalid intent');
    cmd.intent = value;
  } else if (field === 'line_qty') {
    const v = toNum(value);
    const line = cmd.fields.lines?.find((l) => l.menuId === menuId);
    if (!line || !Number.isInteger(v) || v < 1 || v > 50) throw new ActionError(400, 'invalid quantity');
    line.qty = v;
    line.resolved = true;
  } else if (field === 'cost') {
    const v = toNum(value);
    if (!isFiniteIn(v, MAX_AMOUNT)) throw new ActionError(400, 'invalid number');
    cmd.fields.cost = v;
    cmd.resolved.cost = true;
  } else if (field === 'table') {
    const v = toNum(value);
    if (!Number.isInteger(v) || v < 1 || v > 12) throw new ActionError(400, 'invalid table');
    cmd.fields.tableNo = v;
    cmd.resolved.table = true;
  } else if (field === 'unusual') {
    cmd.resolved.unusualOk = true;
  } else {
    throw new ActionError(400, 'invalid field');
  }
  cmd.history.push({ ts: T.now(), event: `chose-${field}`, value });
  evaluate(state, user, cmd);
  if (learned) cmd.reply = join(learned, cmd.reply);
  return cmd;
}

export function editField(state, user, id, { field, value } = {}) {
  const cmd = getOwnCommand(state, user, id);
  if (!OPEN.has(cmd.status)) return cmd;
  const f = cmd.fields;
  if (field === 'quantity' || field === 'amount') {
    const v = toNum(value);
    if (!isFiniteIn(v, field === 'amount' ? MAX_AMOUNT : MAX_QTY)) throw new ActionError(400, 'invalid number');
    if (field === 'amount') f.amount = v;
    else f.quantity = v;
    cmd.resolved.number = true;
  } else if (field === 'method') {
    if (!['cash', 'petty_cash', 'upi', 'card'].includes(value)) throw new ActionError(400, 'invalid method');
    f.method = value;
  } else if (field === 'itemId') {
    return chooseOption(state, user, id, { field, value });
  } else if (field === 'tableNo') {
    const v = toNum(value);
    if (!Number.isInteger(v) || v < 1 || v > 12) throw new ActionError(400, 'invalid table');
    f.tableNo = v;
    cmd.resolved.table = true;
  } else {
    throw new ActionError(400, 'invalid field');
  }
  cmd.history.push({ ts: T.now(), event: `edited-${field}`, value });
  evaluate(state, user, cmd);
  return cmd;
}

export function undoCommand(state, user, id) {
  const cmd = state.commands.get(id);
  if (!cmd) throw new ActionError(404, 'command not found');
  const canManage = ['owner', 'manager'].includes(user.role) && (user.role === 'owner' || user.outlet === cmd.outletId);
  if (cmd.userId !== user.id && !canManage) throw new ActionError(403, 'not allowed');
  const lang = replyLang(cmd);
  const now = T.now();
  if (!['saved', 'pending_approval'].includes(cmd.status) || !cmd.undoUntil || now > cmd.undoUntil) {
    cmd.reply = say(lang, 'not_allowed_now');
    return cmd;
  }
  const f = cmd.fields;
  if (STOCK.has(cmd.intent)) {
    const original = state.movements.find((m) => m.id === cmd.recordId);
    if (original) {
      original.status = 'reversed';
      state.movements.push({ ...original, id: nextId(state, 'mv'), ts: now, qty: -original.qty, source: 'reversal', reversalOf: original.id, userId: user.id, status: 'saved' });
    }
  } else if (cmd.intent === 'expense') {
    const exp = state.expenses.find((e) => e.id === cmd.recordId);
    if (exp) {
      exp.status = 'reversed';
      state.expenses.push({ ...exp, id: nextId(state, 'exp'), ts: now, amount: -exp.amount, status: 'reversal', reversalOf: exp.id, userId: user.id });
      const apv = state.approvals.find((a) => a.refId === exp.id && a.status === 'pending');
      if (apv) apv.status = 'withdrawn';
    }
  } else if (cmd.intent.startsWith('order_')) {
    const table = (state.openOrders[cmd.outletId][f.tableNo] ??= { lines: [] });
    const applied = cmd.applied ?? [];
    const qtyOf = (menuId) => table.lines.find((x) => x.menuId === menuId)?.qty ?? 0;
    // Refuse rather than half-undo: the table changed since, so this exact change can't be reversed.
    if (applied.some((a) => qtyOf(a.menuId) - a.delta < 0)) {
      cmd.reply = say(lang, 'not_allowed_now');
      return cmd;
    }
    for (const a of applied) {
      const line = table.lines.find((x) => x.menuId === a.menuId);
      if (line) line.qty -= a.delta;
      else table.lines.push({ menuId: a.menuId, qty: -a.delta });
    }
    table.lines = table.lines.filter((x) => x.qty > 0);
    table.updatedAt = now;
  }
  cmd.status = 'reversed';
  cmd.history.push({ ts: now, event: 'undone', by: user.id });
  cmd.reply = say(lang, 'undone');
  return cmd;
}

export function decideApproval(state, user, approvalId, decision) {
  if (!['owner', 'manager'].includes(user.role)) throw new ActionError(403, 'only managers approve');
  const apv = state.approvals.find((a) => a.id === approvalId);
  if (!apv) throw new ActionError(404, 'approval not found');
  if (user.role === 'manager' && user.outlet !== apv.outletId) throw new ActionError(403, 'other outlet');
  if (apv.status !== 'pending') return apv;
  if (!['approve', 'reject'].includes(decision)) throw new ActionError(400, 'invalid decision');
  apv.status = decision === 'approve' ? 'approved' : 'rejected';
  apv.decidedBy = user.id;
  apv.decidedAt = T.now();
  const exp = state.expenses.find((e) => e.id === apv.refId);
  if (exp) exp.status = decision === 'approve' ? 'saved' : 'rejected';
  const cmd = [...state.commands.values()].find((c) => c.recordId === apv.refId || c.id === apv.commandId);
  if (cmd) {
    cmd.status = decision === 'approve' ? 'saved' : 'rejected';
    cmd.history.push({ ts: T.now(), event: `approval-${apv.status}`, by: user.id });
  }
  return apv;
}

export function recordCashCount(state, user, amount) {
  if (!['owner', 'manager'].includes(user.role)) throw new ActionError(403, 'only managers count cash');
  const v = toNum(amount);
  if (!Number.isFinite(v) || v < 0 || v > 1e8) throw new ActionError(400, 'invalid amount');
  const outletId = user.outlet ?? 'indiranagar';
  const now = T.now();
  const c = M.cashSummary(state, outletId, now);
  const entry = { id: nextId(state, 'cc'), ts: now, outletId, dateKey: T.dateKey(now), shift: c.shift, expected: c.expected, counted: v, userId: user.id };
  state.cashCounts.push(entry);
  return { ...entry, variance: v - c.expected };
}
