// Deterministic demo data: 14 days of history plus today up to the demo clock.

import { CASH_FLOAT, ITEMS, MENU, OUTLETS } from './catalogue.js';
import * as T from './time.js';

function rng(seedValue) {
  let a = seedValue >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Relative popularity of each dish (portions per order line pick).
const POPULARITY = { pbm: 22, dal_makhani: 18, butter_naan: 30, roti: 20, biryani: 14, jeera_rice: 10, chaas: 12, cold_drink: 18, water: 14, gulab_jamun: 9, thali: 12, papad: 8 };

function pickDish(r) {
  const total = Object.values(POPULARITY).reduce((a, b) => a + b, 0);
  let x = r() * total;
  for (const [id, w] of Object.entries(POPULARITY)) {
    x -= w;
    if (x <= 0) return id;
  }
  return 'pbm';
}

// Minutes after midnight IST: lunch 12:00–15:30 (40%), dinner 19:00–22:45 (60%).
function pickMinute(r) {
  return r() < 0.4 ? 720 + Math.floor(r() * 210) : 1140 + Math.floor(r() * 225);
}

// Demo-critical balances right now (outlet → item → quantity).
const TARGET_NOW = {
  indiranagar: { paneer: 6.5, butter: 1.6, coriander: 7 },
  koramangala: { onion: 9 },
};

export function seed(state) {
  const r = rng(20261128);
  const now = T.now();
  const today = T.istDayStart(now);
  const id = (p) => {
    state.seq += 1;
    return `${p}_${state.seq.toString(36)}`;
  };

  for (const outlet of OUTLETS) {
    const scale = outlet.id === 'indiranagar' ? 1 : 0.82;
    const usageByDay = {};

    for (let d = 14; d >= 0; d--) {
      const day = today - d * T.DAY;
      const weekend = [0, 6].includes(T.istWeekday(day));
      const orderCount = Math.round((95 + r() * 30) * scale * (weekend ? 1.25 : 1));
      const usage = { morning: {}, evening: {} };
      for (let o = 0; o < orderCount; o++) {
        const ts = day + pickMinute(r) * 60 * 1000;
        if (ts > now) continue;
        const lineCount = 1 + Math.floor(r() * 3.2);
        const lines = [];
        for (let l = 0; l < lineCount; l++) {
          const menuId = pickDish(r);
          const breads = menuId === 'butter_naan' || menuId === 'roti';
          const qty = breads ? 2 + Math.floor(r() * 3) : 1 + (r() < 0.25 ? 1 : 0);
          const dish = MENU.find((m) => m.id === menuId);
          lines.push({ menuId, qty, price: dish.price });
          for (const [itemId, per] of Object.entries(dish.recipe)) {
            const shift = T.shiftOf(ts);
            usage[shift][itemId] = (usage[shift][itemId] ?? 0) + per * qty;
          }
        }
        const total = lines.reduce((a, x) => a + x.qty * x.price, 0);
        const p = r();
        const method = p < 0.6 ? 'upi' : p < 0.88 ? 'cash' : 'card';
        state.sales.push({ id: id('sale'), ts, dateKey: T.dateKey(ts), outletId: outlet.id, shift: T.shiftOf(ts), lines, total, method });
      }
      usageByDay[d] = usage;
    }

    // Average daily usage over the 14 complete days.
    const avg = {};
    for (const item of ITEMS) {
      let sum = 0;
      for (let d = 1; d <= 14; d++) sum += (usageByDay[d].morning[item.id] ?? 0) + (usageByDay[d].evening[item.id] ?? 0);
      avg[item.id] = Math.round((sum / 14) * 1000) / 1000;
    }
    state.avgDailyUsage[outlet.id] = avg;

    // Stock ledger: opening stock 15 days ago, a morning delivery up to ~2.2 days
    // of stock, and usage recorded at each shift end.
    for (const item of ITEMS) {
      const target = Math.max(item.reorder * 1.5, avg[item.id] * 2.2);
      let bal = round(target);
      state.movements.push({ id: id('mv'), ts: today - 15 * T.DAY, outletId: outlet.id, itemId: item.id, type: 'opening', qty: bal, source: 'seed', userId: null, status: 'saved' });
      for (let d = 14; d >= 0; d--) {
        const day = today - d * T.DAY;
        const deliveryTs = day + 9.5 * 60 * 60 * 1000;
        const isToday = d === 0;
        let receipt = round(Math.max(0, target - bal));
        let adjustment = 0;
        const usedMorning = round(usageByDay[d].morning[item.id] ?? 0);
        const evStart = day + 16 * 60 * 60 * 1000;
        const usedEvening = round(usageByDay[d].evening[item.id] ?? 0);
        if (isToday && TARGET_NOW[outlet.id]?.[item.id] !== undefined) {
          const needed = round(TARGET_NOW[outlet.id][item.id] + usedMorning + usedEvening - bal);
          receipt = Math.max(0, needed);
          adjustment = Math.min(0, needed);
        }
        if (adjustment < 0) {
          state.movements.push({ id: id('mv'), ts: deliveryTs - 30 * 60 * 1000, outletId: outlet.id, itemId: item.id, type: 'adjustment', qty: adjustment, source: 'seed', userId: 'priya', note: 'Morning stock count', status: 'saved' });
          bal += adjustment;
        }
        if (receipt > 0) {
          state.movements.push({ id: id('mv'), ts: deliveryTs, outletId: outlet.id, itemId: item.id, type: 'receipt', qty: receipt, source: 'seed', userId: outlet.id === 'koramangala' ? 'manjunath' : 'kiran', supplier: 'Daily supplier', status: 'saved' });
          bal += receipt;
        }
        if (usedMorning > 0) {
          state.movements.push({ id: id('mv'), ts: day + 15.9 * 60 * 60 * 1000, outletId: outlet.id, itemId: item.id, type: 'usage', qty: usedMorning, source: 'seed', userId: 'kiran', status: 'saved' });
          bal -= usedMorning;
        }
        if (usedEvening > 0) {
          const ts = isToday ? Math.min(now - 5 * 60 * 1000, evStart + 2 * 60 * 60 * 1000) : day + 22.9 * 60 * 60 * 1000;
          state.movements.push({ id: id('mv'), ts, outletId: outlet.id, itemId: item.id, type: 'usage', qty: usedEvening, source: 'seed', userId: 'kiran', status: 'saved' });
          bal -= usedEvening;
        }
        bal = round(bal);
      }
    }

    // Expenses: market vegetables, staff tea, gas, cleaning.
    for (let d = 14; d >= 0; d--) {
      const day = today - d * T.DAY;
      const add = (hour, amount, method, category, note, userId = 'imran') => {
        const ts = day + hour * 60 * 60 * 1000;
        if (ts > now) return;
        state.expenses.push({ id: id('exp'), ts, dateKey: T.dateKey(ts), outletId: outlet.id, shift: T.shiftOf(ts), amount, method, category, note, userId, status: 'saved', source: 'seed' });
      };
      add(10.3, Math.round((800 + r() * 700) / 10) * 10, 'cash', 'vegetables', 'Market sabzi');
      add(11.2, Math.round((150 + r() * 100) / 10) * 10, 'petty_cash', 'staff_food', 'Staff chai-nashta');
      if (d % 4 === 1) add(12.5, 1800, 'upi', 'gas', 'Commercial gas cylinder');
      if (d % 3 === 0) add(17.2, Math.round((300 + r() * 400) / 10) * 10, 'petty_cash', 'cleaning', 'Cleaning supplies');
    }

    // Cash counts for past shifts (small, realistic variances).
    for (let d = 14; d >= 0; d--) {
      for (const shift of ['morning', 'evening']) {
        const day = today - d * T.DAY;
        const end = day + (shift === 'morning' ? 16 : 23) * 60 * 60 * 1000;
        if (end > now) continue;
        const expected = expectedCash(state, outlet.id, day + (shift === 'morning' ? 10 : 16) * 60 * 60 * 1000, end);
        const variance = r() < 0.55 ? 0 : -Math.round(r() * 30) * 10;
        state.cashCounts.push({ id: id('cc'), ts: end, outletId: outlet.id, dateKey: T.dateKey(day), shift, expected, counted: expected + variance, userId: 'priya' });
      }
    }
  }

  // Open tables right now at Indiranagar.
  state.openOrders.indiranagar = {
    3: { lines: [{ menuId: 'thali', qty: 2 }, { menuId: 'chaas', qty: 2 }], updatedAt: now - 12 * 60 * 1000, updatedBy: 'aman' },
    6: { lines: [{ menuId: 'dal_makhani', qty: 1 }, { menuId: 'butter_naan', qty: 2 }, { menuId: 'pbm', qty: 1 }], updatedAt: now - 6 * 60 * 1000, updatedBy: 'aman' },
    9: { lines: [{ menuId: 'biryani', qty: 1 }], updatedAt: now - 3 * 60 * 1000, updatedBy: 'aman' },
  };
  state.openOrders.koramangala = {
    2: { lines: [{ menuId: 'pbm', qty: 1 }, { menuId: 'roti', qty: 4 }], updatedAt: now - 9 * 60 * 1000, updatedBy: null },
  };

  // One pending approval from earlier in the shift, so the manager view is not empty.
  const pendingTs = now - 40 * 60 * 1000;
  const exp = { id: id('exp'), ts: pendingTs, dateKey: T.dateKey(pendingTs), outletId: 'indiranagar', shift: T.shiftOf(pendingTs), amount: 2400, method: 'cash', category: 'repairs', note: 'Plumber: kitchen sink', userId: 'imran', status: 'pending_approval', source: 'voice' };
  state.expenses.push(exp);
  state.approvals.push({ id: id('apv'), ts: pendingTs, kind: 'expense', refId: exp.id, outletId: 'indiranagar', requestedBy: 'imran', amount: 2400, status: 'pending', reason: 'Over ₹2,000 cashier limit' });

  // A few earlier voice commands, so the activity log shows real history.
  const past = [
    { mins: 95, userId: 'kiran', transcript: 'दो किलो प्याज़ यूज़ हुआ', roman: 'do kilo pyaaz yooz hua', lang: 'hi', intent: 'stock_usage', summary: '2 kg Onion · kitchen usage', confidence: 0.91 },
    { mins: 70, userId: 'imran', transcript: 'chai ke liye 200 rupaye petty cash se', roman: 'chai ke liye 200 rupaye petty cash se', lang: 'hi-en', intent: 'expense', summary: '₹200 staff tea/snacks · petty cash', confidence: 0.88 },
    { mins: 40, userId: 'imran', transcript: 'plumber ko 2400 cash mein diye sink ke liye', roman: 'plumber ko 2400 cash mein diye sink ke liye', lang: 'hi-en', intent: 'expense', summary: '₹2,400 repairs · cash · pending approval', confidence: 0.86, status: 'pending_approval' },
    { mins: 18, userId: 'aman', transcript: 'table 9 pe ek veg biryani', roman: 'table 9 pe ek veg biryani', lang: 'hi-en', intent: 'order_add', summary: 'Table 9 · +1 Veg Biryani', confidence: 0.9, whisper: true },
  ];
  for (const p of past) {
    const cid = id('cmd');
    const user = p.userId;
    state.commands.set(cid, {
      id: cid, ts: now - p.mins * 60 * 1000, userId: user, outletId: 'indiranagar', shift: T.shiftOf(now - p.mins * 60 * 1000),
      transcript: p.transcript, roman: p.roman, lang: p.lang, asrConfidence: p.confidence, signal: { whisper: !!p.whisper, noisy: false },
      parsedBy: 'rules', intent: p.intent, fields: {}, summary: p.summary, status: p.status ?? 'saved', seeded: true,
      history: [{ ts: now - p.mins * 60 * 1000, event: 'saved' }],
    });
  }
}

export function expectedCash(state, outletId, from, to) {
  let cash = CASH_FLOAT;
  for (const s of state.sales) if (s.outletId === outletId && s.method === 'cash' && s.ts >= from && s.ts < to) cash += s.total;
  for (const e of state.expenses) {
    if (e.outletId === outletId && (e.method === 'cash' || e.method === 'petty_cash') && e.status === 'saved' && e.ts >= from && e.ts < to) cash -= e.amount;
  }
  return cash;
}

function round(v) {
  return Math.round(v * 1000) / 1000;
}
