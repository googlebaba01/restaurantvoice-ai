// In-memory state for the prototype. Reset re-seeds from scratch.

import { ITEMS, MENU, OUTLETS, USERS } from './catalogue.js';
import { buildMatcher } from './nlu/match.js';
import { seed } from './seed.js';
import * as T from './time.js';

export function createState() {
  const state = {
    seq: 0,
    sales: [],
    expenses: [],
    movements: [],
    openOrders: {},
    cashCounts: [],
    approvals: [],
    commands: new Map(),
    records: new Map(),
    learnedAliases: [],
    avgDailyUsage: {},
  };
  for (const o of OUTLETS) state.openOrders[o.id] = {};
  seed(state);
  rebuildMatchers(state);
  return state;
}

export function nextId(state, prefix) {
  state.seq += 1;
  return `${prefix}_${state.seq.toString(36)}`;
}

export function rebuildMatchers(state) {
  const learned = (id) => state.learnedAliases.filter((a) => a.itemId === id).map((a) => a.phrase);
  state.matchers = {
    inventory: buildMatcher(ITEMS.map((i) => ({ id: i.id, aliases: [...i.aliases, ...learned(i.id)] }))),
    menu: buildMatcher(MENU.map((m) => ({ id: m.id, aliases: m.aliases }))),
    outlets: OUTLETS.map((o) => ({ id: o.id, aliases: o.aliases })),
  };
}

export const userById = (id) => USERS.find((u) => u.id === id) ?? null;
export const itemById = (id) => ITEMS.find((i) => i.id === id) ?? null;
export const menuById = (id) => MENU.find((m) => m.id === id) ?? null;
export const outletById = (id) => OUTLETS.find((o) => o.id === id) ?? null;

// Signed effect of a movement on the stock balance.
export function signed(m) {
  if (m.type === 'receipt' || m.type === 'opening' || m.type === 'adjustment') return m.qty;
  return -m.qty;
}

export function balance(state, outletId, itemId, upTo = Infinity) {
  let b = 0;
  for (const m of state.movements) {
    if (m.outletId === outletId && m.itemId === itemId && m.ts < upTo) b += signed(m);
  }
  return round(b);
}

// Today's ledger per item: opening + receipts − usage − wastage ± adjustments = closing.
export function ledgerToday(state, outletId) {
  const dayStart = T.istDayStart(T.now());
  return ITEMS.map((item) => {
    const row = { itemId: item.id, opening: balance(state, outletId, item.id, dayStart), receipts: 0, usage: 0, wastage: 0, adjustments: 0 };
    for (const m of state.movements) {
      if (m.outletId !== outletId || m.itemId !== item.id || m.ts < dayStart) continue;
      if (m.type === 'receipt') row.receipts += m.qty;
      else if (m.type === 'usage') row.usage += m.qty;
      else if (m.type === 'wastage') row.wastage += m.qty;
      else if (m.type === 'adjustment') row.adjustments += m.qty;
    }
    for (const k of ['receipts', 'usage', 'wastage', 'adjustments']) row[k] = round(row[k]);
    row.closing = round(row.opening + row.receipts - row.usage - row.wastage + row.adjustments);
    row.low = row.closing < item.reorder;
    return row;
  });
}

export function round(v) {
  return Math.round(v * 1000) / 1000;
}
