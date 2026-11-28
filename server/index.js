import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { CASH_FLOAT, EXPENSE_LIMITS, ITEMS, MENU, OUTLETS, RESTAURANT, ROLE_LABELS, SHIFT_LABELS, USERS, UNIT_LABELS } from './catalogue.js';
import * as A from './actions.js';
import { llmStatus } from './llm.js';
import * as M from './metrics.js';
import { createState, ledgerToday, userById, itemById } from './state.js';
import * as T from './time.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

T.initClock({ demo: (process.env.DEMO_CLOCK ?? 'on') !== 'off' });
let state = createState();
const sessions = new Map();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(here, '..', 'public'), { extensions: ['html'] }));

const auth = (req, res, next) => {
  const user = sessions.get(req.get('x-session') ?? '');
  if (!user) return res.status(401).json({ error: 'login required' });
  req.user = user;
  next();
};

function publicCommand(cmd) {
  if (!cmd) return null;
  return {
    id: cmd.id,
    ts: cmd.ts,
    status: cmd.status,
    intent: cmd.intent,
    transcript: cmd.transcript,
    roman: cmd.roman,
    lang: cmd.lang,
    asrConfidence: cmd.asrConfidence,
    signal: cmd.signal,
    typed: cmd.typed,
    parsedBy: cmd.parsedBy,
    fields: cmd.fields,
    chips: cmd.chips ?? [],
    choices: cmd.choices ?? null,
    requiresTap: !!cmd.requiresTap,
    needsApproval: !!cmd.needsApproval,
    flags: { duplicate: cmd.flags?.duplicate ?? null, unusual: !!cmd.flags?.unusual, insufficient: cmd.flags?.insufficient ?? null },
    reply: cmd.reply ?? null,
    answer: cmd.answer ?? null,
    summary: cmd.summary ?? null,
    alert: cmd.alert ?? null,
    undoUntil: cmd.undoUntil ?? null,
    now: T.now(),
  };
}

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req, res));
  } catch (err) {
    if (err instanceof A.ActionError) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'internal error' });
  }
};

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/bootstrap', (_req, res) => {
  res.json({
    restaurant: RESTAURANT,
    outlets: OUTLETS.map(({ id, name }) => ({ id, name })),
    users: USERS.map((u) => ({ id: u.id, name: u.name, short: u.short, role: u.role, roleLabel: ROLE_LABELS[u.role], outlet: u.outlet, speaks: u.speaks, demoPin: u.pin })),
    items: ITEMS.map((i) => ({ id: i.id, name: i.name, hi: i.hi, unit: i.unit, unitLabel: UNIT_LABELS[i.unit].en, reorder: i.reorder })),
    menu: MENU.map((m) => ({ id: m.id, name: m.name, price: m.price })),
    llm: llmStatus(),
    limits: { ...A.LIMITS, expense: EXPENSE_LIMITS, cashFloat: CASH_FLOAT },
    clock: { now: T.now(), label: T.formatTime(T.now()), demo: (process.env.DEMO_CLOCK ?? 'on') !== 'off' },
  });
});

app.post('/api/login', (req, res) => {
  const user = userById(String(req.body?.userId ?? ''));
  if (!user || String(req.body?.pin ?? '') !== user.pin) return res.status(401).json({ error: 'wrong PIN' });
  const token = crypto.randomUUID();
  sessions.set(token, user);
  res.json({ token, user: { id: user.id, name: user.name, short: user.short, role: user.role, roleLabel: ROLE_LABELS[user.role], outlet: user.outlet, speaks: user.speaks } });
});

app.post('/api/logout', auth, (req, res) => {
  sessions.delete(req.get('x-session'));
  res.json({ ok: true });
});

app.post('/api/voice', auth, wrap(async (req) => publicCommand(await A.interpret(state, req.user, req.body ?? {}))));
app.post('/api/commands/:id/confirm', auth, wrap((req) => publicCommand(A.confirmCommand(state, req.user, req.params.id, { via: req.body?.via === 'voice' ? 'voice' : 'tap' }))));
app.post('/api/commands/:id/cancel', auth, wrap((req) => publicCommand(A.cancelCommand(state, req.user, req.params.id))));
app.post('/api/commands/:id/choose', auth, wrap((req) => publicCommand(A.chooseOption(state, req.user, req.params.id, req.body ?? {}))));
app.post('/api/commands/:id/edit', auth, wrap((req) => publicCommand(A.editField(state, req.user, req.params.id, req.body ?? {}))));
app.post('/api/commands/:id/undo', auth, wrap((req) => publicCommand(A.undoCommand(state, req.user, req.params.id))));
app.post('/api/approvals/:id', auth, wrap((req) => A.decideApproval(state, req.user, req.params.id, req.body?.decision)));
app.post('/api/cash-count', auth, wrap((req) => A.recordCashCount(state, req.user, req.body?.amount)));

app.post('/api/reset', (_req, res) => {
  T.initClock({ demo: (process.env.DEMO_CLOCK ?? 'on') !== 'off' });
  state = createState();
  res.json({ ok: true });
});

app.get('/api/dashboard', auth, wrap((req) => buildDashboard(req.user, String(req.query.outlet ?? ''))));

function itemRow(row) {
  const item = itemById(row.itemId);
  return { ...row, name: item.name, hi: item.hi, unit: UNIT_LABELS[item.unit].en, reorder: item.reorder };
}

function buildDashboard(user, requestedOutlet) {
  const now = T.now();
  const outlet = user.outlet ?? (OUTLETS.some((o) => o.id === requestedOutlet) ? requestedOutlet : 'indiranagar');
  const all = M.allOutletIds();
  const role = user.role;
  const today = M.periodRange('today', now);
  const week = M.periodRange('week', now);
  const views = {};

  if (role === 'owner') {
    views.owner = {
      today: M.salesSummary(state, all, today),
      week: M.salesSummary(state, all, week),
      trend: M.dailyTrend(state, all, 7, now),
      expensesToday: M.expensesSummary(state, all, today),
      marginToday: M.marginEstimate(state, all, today),
      marginWeek: M.marginEstimate(state, all, week),
      perOutlet: OUTLETS.map((o) => ({ outletId: o.id, name: o.name, today: M.salesSummary(state, [o.id], today), margin: M.marginEstimate(state, [o.id], today) })),
    };
  }
  if (role === 'owner' || role === 'manager') {
    views.manager = {
      sales: M.salesSummary(state, [outlet], today),
      cash: M.cashSummary(state, outlet, now),
      lowStock: M.lowStock(state, outlet).map(itemRow),
      approvals: M.pendingApprovals(state, role === 'owner' ? all : [outlet]),
      activeTables: M.tables(state, outlet).filter((t) => t.lines.length).length,
      cashHistory: state.cashCounts.filter((c) => c.outletId === outlet).slice(-6).reverse().map((c) => ({ ...c, variance: c.counted - c.expected, shiftLabel: SHIFT_LABELS[c.shift].en })),
    };
  }
  if (role === 'cashier') {
    const start = T.istDayStart(now);
    views.cashier = {
      cash: M.cashSummary(state, outlet, now),
      limit: EXPENSE_LIMITS.cashier,
      expensesToday: state.expenses
        .filter((e) => e.outletId === outlet && e.ts >= start && e.status !== 'reversal')
        .sort((a, b) => b.ts - a.ts)
        .map((e) => ({ ...e, time: T.formatTime(e.ts), userName: userById(e.userId)?.short })),
    };
  }
  if (['owner', 'manager', 'kitchen', 'inventory'].includes(role)) {
    views.inventory = { ledger: ledgerToday(state, outlet).map(itemRow), movements: M.recentMovements(state, outlet).map((m) => ({ ...m, itemName: itemById(m.itemId)?.name, unit: UNIT_LABELS[itemById(m.itemId)?.unit]?.en })) };
  }
  if (['owner', 'manager', 'waiter'].includes(role)) {
    views.orders = { tables: M.tables(state, outlet) };
  }
  views.activity = { commands: M.activity(state, role === 'owner' ? all : [outlet]) };

  return {
    now,
    clock: T.formatTime(now),
    shift: { id: T.shiftOf(now), ...SHIFT_LABELS[T.shiftOf(now)] },
    outlet: { id: outlet, name: OUTLETS.find((o) => o.id === outlet).name },
    views,
  };
}

app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`RestaurantVoice AI running on http://localhost:${PORT}  (${llmStatus().message})`);
});
