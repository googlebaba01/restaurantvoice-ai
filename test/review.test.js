// Regression tests for the Cross-agent (Codex) review findings, one case per finding.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as A from '../server/actions.js';
import { parse } from '../server/nlu/parse.js';
import { balance, createState, userById } from '../server/state.js';
import * as T from '../server/time.js';

T.initClock({ demo: true });
let n = 0;
const say = (state, userId, transcript, extra = {}) =>
  A.interpret(state, userById(userId), { commandId: `review-${++n}-cmd`, transcript, confidence: 0.95, ...extra });
const tap = (s, userId, id) => A.confirmCommand(s, userById(userId), id, { via: 'tap' });

test('#1 English connectors and spoken decimals are read whole', async () => {
  const s = createState();
  const exp = await say(s, 'imran', 'Two thousand and five hundred rupees cash for repair');
  assert.equal(exp.fields.amount, 2500);
  assert.equal(exp.needsApproval, true);
  assert.equal(parse('do hazaar aur paanch sau rupaye cash', s.matchers).fields.amount, 2500);
  assert.equal(parse('Two point five kilo paneer used', s.matchers).fields.quantity, 2.5);
  assert.equal(parse('do point paanch kilo paneer use hua', s.matchers).fields.quantity, 2.5);
});

test('#2 disagreeing recogniser alternatives always ask, even at high confidence', async () => {
  const s = createState();
  const a = await say(s, 'kiran', '2 kilo tamatar use hua', { alternatives: [{ transcript: '2 kilo tamatar use hua', confidence: 0.95 }, { transcript: '4 kilo tamatar use hua', confidence: 0 }] });
  assert.equal(a.status, 'needs_choice');
  const b = await say(s, 'kiran', 'teen kilo paneer use hua', { alternatives: [{ transcript: 'teen kilo paneer use hua', confidence: 0.95 }, { transcript: 'tees kilo paneer use hua', confidence: 0 }] });
  assert.deepEqual(b.choices.options.map((o) => o.value).sort((x, y) => x - y), [3, 30]);
  // Deliberate: a sound-alike word alone at high confidence is confirmed by the explicit read-back.
  const c = await say(s, 'kiran', 'teen kilo paneer use hua');
  assert.equal(c.status, 'awaiting_confirmation');
  assert.match(c.reply.text, /^3 kilo paneer/);
});

test('#3 table numbers and order quantities are number-checked too', async () => {
  const s = createState();
  const low = await say(s, 'aman', 'Table 6 pe teen cold drink add karo', { confidence: 0.65 });
  assert.equal(low.requiresTap, true);
  assert.ok(low.chips.find((c) => c.field === 'line').confidence < 0.75);
  const alt = await say(s, 'aman', 'Table 6 pe do cold drink add karo', {
    alternatives: [{ transcript: 'Table 6 pe do cold drink add karo', confidence: 0.95 }, { transcript: 'Table 9 pe do cold drink add karo', confidence: 0 }],
  });
  assert.equal(alt.status, 'needs_choice');
  assert.equal(alt.choices.field, 'table');
  const chosen = A.chooseOption(s, userById('aman'), alt.id, { field: 'table', value: 9 });
  assert.equal(chosen.fields.tableNo, 9);
});

test('#4 a spoken correction carries its own confidence and whisper flag', async () => {
  const s = createState();
  const cmd = await say(s, 'kiran', '2 kilo paneer use hua');
  assert.equal(cmd.requiresTap, false);
  const fixed = await say(s, 'kiran', 'nahi 4 tha', { pendingId: cmd.id, confidence: 0.61, signal: { whisper: true } });
  assert.equal(fixed.fields.quantity, 4);
  assert.equal(fixed.requiresTap, true);
  const voice = await say(s, 'kiran', 'haan', { pendingId: cmd.id });
  assert.equal(voice.status, 'awaiting_confirmation', 'voice "haan" must not save it');
});

test('#5 confirm re-checks stock and duplicates against the live state', async () => {
  const s = createState();
  const first = await say(s, 'kiran', '4 kilo paneer use hua');
  const second = await say(s, 'kiran', '4 kilo paneer use hua');
  assert.equal(tap(s, 'kiran', first.id).status, 'saved');
  const again = tap(s, 'kiran', second.id);
  assert.equal(again.status, 'awaiting_confirmation', 'new warnings need a fresh confirmation');
  assert.ok(again.flags.duplicate || again.flags.insufficient != null);
  const saved = tap(s, 'kiran', second.id);
  assert.equal(saved.status, 'saved');
  const mv = s.movements.find((m) => m.id === saved.recordId);
  assert.equal(mv.status, 'needs_review');
});

test('#6 a receipt with a rupee cost needs a tap', async () => {
  const s = createState();
  const cmd = await say(s, 'manjunath', '5 kilo tamatar 500 rupaye mein aaya');
  assert.equal(cmd.fields.cost, 500);
  assert.equal(cmd.requiresTap, true);
  const voice = await say(s, 'manjunath', 'haan', { pendingId: cmd.id });
  assert.equal(voice.status, 'awaiting_confirmation');
});

test("#7 a commandId cannot return another person's result", async () => {
  const s = createState();
  await A.interpret(s, userById('rajesh'), { commandId: 'shared-id-0001', transcript: 'Aaj dono outlets ki sale batao', confidence: 0.95 });
  await assert.rejects(A.interpret(s, userById('manjunath'), { commandId: 'shared-id-0001', transcript: 'x' }), /already used/);
});

test('#8 order undo is exact or refused', async () => {
  const s = createState();
  const add = await say(s, 'aman', 'Table 4 pe do cold drink add karo');
  tap(s, 'aman', add.id);
  const rm = await say(s, 'aman', 'Table 4 se do cold drink hatao');
  tap(s, 'aman', rm.id);
  const qty = () => s.openOrders.indiranagar[4]?.lines.find((l) => l.menuId === 'cold_drink')?.qty ?? 0;
  assert.equal(qty(), 0);
  const refused = A.undoCommand(s, userById('aman'), add.id);
  assert.equal(refused.status, 'saved', 'cannot undo an add whose items were already removed');
  assert.equal(qty(), 0);
  A.undoCommand(s, userById('aman'), rm.id);
  assert.equal(qty(), 2);
});

test('#9 non-finite or out-of-range numbers are rejected on every path', async () => {
  const s = createState();
  const cmd = await say(s, 'manjunath', 'tees kilo pyaaz aaya', { confidence: 0.6 });
  assert.equal(cmd.status, 'needs_choice');
  assert.throws(() => A.chooseOption(s, userById('manjunath'), cmd.id, { field: 'number', value: 'Infinity' }), /invalid number/);
  assert.throws(() => A.editField(s, userById('manjunath'), cmd.id, { field: 'quantity', value: 1e12 }), /invalid number/);
  assert.equal(balance(s, 'koramangala', 'onion') < 1e6, true);
});

test('#10 order quantities survive serving words and Devanagari dish names', () => {
  const s = createState();
  let r = parse('Table 6 pe 2 plates dal makhani add karo', s.matchers);
  assert.deepEqual(r.fields.lines.map((l) => [l.menuId, l.qty]), [['dal_makhani', 2]]);
  r = parse('टेबल छह पर दो बटर नान जोड़ो', s.matchers);
  assert.equal(r.fields.tableNo, 6);
  assert.deepEqual(r.fields.lines.map((l) => [l.menuId, l.qty]), [['butter_naan', 2]]);
});

test('#11 AI-fallback numbers must appear in the transcript', () => {
  const s = createState();
  const parsed = parse('kuch tamatar aaya 5', s.matchers);
  const ok = A.reconcileLlmNumbers({ itemId: 'tomato', quantity: 5 }, parsed);
  assert.equal(ok.quantity, 5);
  const invented = A.reconcileLlmNumbers({ itemId: 'tomato', quantity: 50 }, parsed);
  assert.equal(invented.quantity, null);
  const lines = A.reconcileLlmNumbers({ tableNo: 7, lines: [{ menuId: 'roti', qty: 3 }] }, parse('table pe roti', s.matchers));
  assert.equal(lines.tableNo, null);
  assert.equal(lines.lines.length, 0);
});

test('#14 "kaish" (Devanagari cash) is a cash question', () => {
  const s = createState();
  assert.deepEqual(parse('आज कैश कितना है', s.matchers).fields.metrics, ['cash']);
  assert.deepEqual(parse('aaj kaish kitna hai', s.matchers).fields.metrics, ['cash']);
});

test('#16 malformed fields return 400, not a crash', async () => {
  const s = createState();
  await assert.rejects(A.interpret(s, userById('kiran'), { transcript: { toString: null } }), (e) => e.status === 400);
  await assert.rejects(A.interpret(s, userById('kiran'), { transcript: 'haan', confidence: {} }), (e) => e.status === 400);
  await assert.rejects(A.interpret(s, userById('kiran'), { transcript: 'haan', alternatives: [{ transcript: 5 }] }), (e) => e.status === 400);
});
