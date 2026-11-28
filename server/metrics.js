// Aggregates for dashboards and spoken answers.

import { CASH_FLOAT, ITEMS, MENU, OUTLETS, TABLES } from './catalogue.js';
import { expectedCash } from './seed.js';
import { ledgerToday, userById } from './state.js';
import * as T from './time.js';

const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0);
const MISSING_FOR_PROFIT = ['staff salaries', 'rent', 'electricity'];

export function periodRange(period, ms = T.now()) {
  const day = T.istDayStart(ms);
  if (period === 'yesterday') return [day - T.DAY, day];
  if (period === 'week') return [day - 6 * T.DAY, ms + 1];
  if (period === 'shift') return [T.shiftStart(ms), ms + 1];
  return [day, ms + 1];
}

function ingredientCost(lines) {
  let cost = 0;
  for (const line of lines) {
    const dish = MENU.find((m) => m.id === line.menuId);
    if (!dish) continue;
    cost += (dish.otherCost ?? 0) * line.qty;
    for (const [itemId, per] of Object.entries(dish.recipe)) {
      const item = ITEMS.find((i) => i.id === itemId);
      cost += per * line.qty * (item?.cost ?? 0);
    }
  }
  return cost;
}

export function salesSummary(state, outletIds, [from, to]) {
  const rows = state.sales.filter((s) => outletIds.includes(s.outletId) && s.ts >= from && s.ts < to);
  const total = sum(rows, (r) => r.total);
  const mix = { upi: 0, cash: 0, card: 0 };
  for (const r of rows) mix[r.method] += r.total;
  const perOutlet = outletIds.map((id) => {
    const o = rows.filter((r) => r.outletId === id);
    return { outletId: id, total: sum(o, (r) => r.total), orders: o.length };
  });
  return {
    total,
    orders: rows.length,
    aov: rows.length ? Math.round(total / rows.length) : 0,
    mix,
    mixPct: Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, total ? Math.round((v / total) * 100) : 0])),
    perOutlet,
    ingredientCost: Math.round(sum(rows, (r) => ingredientCost(r.lines))),
  };
}

export function expensesSummary(state, outletIds, [from, to]) {
  const rows = state.expenses.filter((e) => outletIds.includes(e.outletId) && e.status === 'saved' && e.ts >= from && e.ts < to);
  const byCategory = {};
  for (const e of rows) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount;
  return { total: sum(rows, (e) => e.amount), count: rows.length, byCategory };
}

export function marginEstimate(state, outletIds, range) {
  const s = salesSummary(state, outletIds, range);
  const e = expensesSummary(state, outletIds, range);
  const gross = s.total - s.ingredientCost - e.total;
  return {
    sales: s.total,
    ingredientCost: s.ingredientCost,
    expenses: e.total,
    estimate: gross,
    pct: s.total ? Math.round((gross / s.total) * 100) : 0,
    isEstimate: true,
    missing: MISSING_FOR_PROFIT,
  };
}

export function cashSummary(state, outletId, ms = T.now()) {
  const start = T.shiftStart(ms);
  const shift = T.shiftOf(ms);
  const cashSales = sum(state.sales.filter((s) => s.outletId === outletId && s.method === 'cash' && s.ts >= start && s.ts <= ms), (s) => s.total);
  const cashExpenses = sum(
    state.expenses.filter((e) => e.outletId === outletId && (e.method === 'cash' || e.method === 'petty_cash') && e.status === 'saved' && e.ts >= start && e.ts <= ms),
    (e) => e.amount,
  );
  const expected = expectedCash(state, outletId, start, ms + 1);
  const count = [...state.cashCounts].reverse().find((c) => c.outletId === outletId && c.dateKey === T.dateKey(ms) && c.shift === shift) ?? null;
  return {
    shift,
    shiftStart: start,
    float: CASH_FLOAT,
    cashSales,
    cashExpenses,
    expected,
    counted: count?.counted ?? null,
    variance: count ? count.counted - expected : null,
  };
}

export function lowStock(state, outletId) {
  return ledgerToday(state, outletId)
    .filter((r) => r.low)
    .map((r) => ({ itemId: r.itemId, closing: r.closing, reorder: ITEMS.find((i) => i.id === r.itemId).reorder }));
}

export function dailyTrend(state, outletIds, days = 7, ms = T.now()) {
  const today = T.istDayStart(ms);
  const out = [];
  for (let d = days - 1; d >= 0; d--) {
    const from = today - d * T.DAY;
    const to = d === 0 ? ms + 1 : from + T.DAY;
    const byOutlet = {};
    for (const id of outletIds) byOutlet[id] = sum(state.sales.filter((s) => s.outletId === id && s.ts >= from && s.ts < to), (s) => s.total);
    out.push({ dateKey: T.dateKey(from), weekday: T.istWeekday(from), isToday: d === 0, byOutlet, total: Object.values(byOutlet).reduce((a, b) => a + b, 0) });
  }
  return out;
}

export function tables(state, outletId) {
  const open = state.openOrders[outletId] ?? {};
  const list = [];
  for (let n = 1; n <= TABLES; n++) {
    const t = open[n];
    const lines = (t?.lines ?? []).filter((l) => l.qty > 0).map((l) => {
      const m = MENU.find((x) => x.id === l.menuId);
      return { menuId: l.menuId, name: m?.name ?? l.menuId, qty: l.qty, price: m?.price ?? 0 };
    });
    list.push({ tableNo: n, lines, total: sum(lines, (l) => l.qty * l.price), updatedAt: t?.updatedAt ?? null, highlight: t?.highlightUntil > T.now() });
  }
  return list;
}

export function recentMovements(state, outletId, limit = 40) {
  const dayStart = T.istDayStart(T.now());
  return state.movements
    .filter((m) => m.outletId === outletId && m.ts >= dayStart && m.type !== 'opening')
    .sort((a, b) => b.ts - a.ts)
    .slice(0, limit)
    .map((m) => ({ ...m, userName: userById(m.userId)?.short ?? null, time: T.formatTime(m.ts) }));
}

export function activity(state, outletIds, limit = 60) {
  return [...state.commands.values()]
    .filter((c) => outletIds.includes(c.outletId))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, limit)
    .map((c) => ({
      id: c.id,
      ts: c.ts,
      time: T.formatTime(c.ts),
      userName: userById(c.userId)?.short ?? c.userId,
      transcript: c.transcript,
      roman: c.roman,
      lang: c.lang,
      asrConfidence: c.asrConfidence,
      signal: c.signal,
      parsedBy: c.parsedBy,
      intent: c.intent,
      fields: c.fields,
      summary: c.summary ?? null,
      status: c.status,
      replyText: c.reply?.text ?? null,
      history: c.history ?? [],
    }));
}

export function pendingApprovals(state, outletIds) {
  return state.approvals
    .filter((a) => a.status === 'pending' && outletIds.includes(a.outletId))
    .map((a) => {
      const exp = state.expenses.find((e) => e.id === a.refId);
      return { ...a, requestedByName: userById(a.requestedBy)?.short, category: exp?.category, method: exp?.method, note: exp?.note, time: T.formatTime(a.ts) };
    });
}

export function allOutletIds() {
  return OUTLETS.map((o) => o.id);
}
