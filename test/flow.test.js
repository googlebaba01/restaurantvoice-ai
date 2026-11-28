import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as A from '../server/actions.js';
import { balance, createState, userById } from '../server/state.js';
import * as T from '../server/time.js';

T.initClock({ demo: true });

let n = 0;
const say = (state, userId, transcript, extra = {}) =>
  A.interpret(state, userById(userId), { commandId: `test-${++n}-cmd`, transcript, confidence: 0.92, ...extra });

test('kitchen usage: read back, voice confirm, stock drops, low-stock alert', async () => {
  const s = createState();
  const before = balance(s, 'indiranagar', 'paneer');
  const cmd = await say(s, 'kiran', 'Teen kilo paneer use hua');
  assert.equal(cmd.status, 'awaiting_confirmation');
  assert.match(cmd.reply.text, /3 kilo paneer, kitchen usage, evening shift\. Save karoon\?/);
  assert.match(cmd.reply.speak, /पनीर/);
  const saved = await say(s, 'kiran', 'haan', { pendingId: cmd.id });
  assert.equal(saved.id, cmd.id);
  assert.equal(saved.status, 'saved');
  assert.equal(balance(s, 'indiranagar', 'paneer'), Math.round((before - 3) * 1000) / 1000);
  assert.equal(saved.alert.kind, 'low_stock');
  assert.match(saved.reply.text, /Paneer kam hai: sirf 3.5 kilo bacha/);
});

test('noisy number: asks 30 or 3 instead of guessing', async () => {
  const s = createState();
  const cmd = await say(s, 'kiran', 'tees kilo pyaaz use hua', { confidence: 0.62, signal: { noisy: true } });
  assert.equal(cmd.status, 'needs_choice');
  assert.deepEqual(cmd.choices.options.map((o) => o.value), [30, 3]);
  assert.match(cmd.reply.text, /30 kilo ya 3 kilo pyaaz\?/);
  const chosen = await say(s, 'kiran', 'teen', { pendingId: cmd.id });
  assert.equal(chosen.status, 'awaiting_confirmation');
  assert.equal(chosen.fields.quantity, 3);
});

test('n-best alternatives that disagree on a number also trigger the choice', async () => {
  const s = createState();
  const cmd = await say(s, 'kiran', '13 kilo tamatar use hua', {
    confidence: 0.8,
    alternatives: [{ transcript: '13 kilo tamatar use hua', confidence: 0.8 }, { transcript: '30 kilo tamatar use hua', confidence: 0 }],
  });
  assert.equal(cmd.status, 'needs_choice');
  assert.deepEqual(cmd.choices.options.map((o) => o.value).sort((a, b) => a - b), [13, 30]);
});

test('money needs a tap, not just "haan"; correction by voice', async () => {
  const s = createState();
  const cmd = await say(s, 'imran', '650 rupaye petty cash se cleaning supplies ke liye diye');
  assert.equal(cmd.status, 'awaiting_confirmation');
  assert.equal(cmd.requiresTap, true);
  const fixed = await say(s, 'imran', 'nahi, 600 tha', { pendingId: cmd.id });
  assert.equal(fixed.fields.amount, 600);
  assert.match(fixed.reply.text, /₹600 cleaning supplies, petty cash se/);
  const voice = await say(s, 'imran', 'haan', { pendingId: cmd.id });
  assert.equal(voice.status, 'awaiting_confirmation');
  assert.match(voice.reply.text, /✓ dabaiye/);
  const saved = A.confirmCommand(s, userById('imran'), cmd.id, { via: 'tap' });
  assert.equal(saved.status, 'saved');
  assert.equal(A.confirmCommand(s, userById('imran'), cmd.id, { via: 'tap' }).recordId, saved.recordId, 'confirm is idempotent');
  const dup = await say(s, 'imran', '600 rupaye petty cash se cleaning supplies');
  assert.equal(dup.flags.duplicate, 1);
  assert.match(dup.reply.text, /pehle save hui thi/);
});

test('over-limit expense goes to the manager for approval', async () => {
  const s = createState();
  const cmd = await say(s, 'imran', 'Teen hazaar paanch sau ka repair cash mein');
  assert.equal(cmd.needsApproval, true);
  const done = A.confirmCommand(s, userById('imran'), cmd.id, { via: 'tap' });
  assert.equal(done.status, 'pending_approval');
  assert.match(done.reply.text, /Priya ma'am ko approval bheja/);
  const apv = s.approvals.find((a) => a.commandId === cmd.id);
  assert.throws(() => A.decideApproval(s, userById('kiran'), apv.id, 'approve'), /only managers/);
  A.decideApproval(s, userById('priya'), apv.id, 'approve');
  assert.equal(s.expenses.find((e) => e.id === done.recordId).status, 'saved');
  assert.equal(s.commands.get(cmd.id).status, 'saved');
});

test('missing fields are asked for, then filled by voice', async () => {
  const s = createState();
  const cmd = await say(s, 'imran', 'Gas ka paisa diya');
  assert.equal(cmd.status, 'needs_field');
  assert.equal(cmd.reply.text, 'Kitne rupaye, aur cash ya UPI?');
  const filled = await say(s, 'imran', '1800 UPI', { pendingId: cmd.id });
  assert.equal(filled.status, 'awaiting_confirmation');
  assert.equal(filled.fields.amount, 1800);
  assert.equal(filled.fields.method, 'upi');
});

test('role permissions are enforced on the server', async () => {
  const s = createState();
  const cmd = await say(s, 'aman', '500 rupaye ka expense likho cash');
  assert.equal(cmd.status, 'rejected');
  assert.match(cmd.reply.text, /aapke role mein nahi hai/);
});

test('whispered table order: quiet card, tap required, table updates', async () => {
  const s = createState();
  const cmd = await say(s, 'aman', 'Table 6 pe do cold drink add karo', { signal: { whisper: true } });
  assert.equal(cmd.requiresTap, true);
  const done = A.confirmCommand(s, userById('aman'), cmd.id, { via: 'tap' });
  assert.equal(done.status, 'saved');
  assert.equal(s.openOrders.indiranagar[6].lines.find((l) => l.menuId === 'cold_drink').qty, 2);
});

test('unknown Kannada word: pick the item once, it is learned', async () => {
  const s = createState();
  const cmd = await say(s, 'manjunath', 'Paanch kilo eerulli aaya');
  assert.equal(cmd.status, 'needs_choice');
  assert.equal(cmd.choices.field, 'itemId');
  const chosen = A.chooseOption(s, userById('manjunath'), cmd.id, { field: 'itemId', value: 'onion' });
  assert.match(chosen.reply.text, /"eerulli" ab pyaaz hai/);
  assert.equal(chosen.status, 'awaiting_confirmation');
  const again = await say(s, 'manjunath', 'Do kilo eerulli aaya');
  assert.equal(again.fields.itemId, 'onion');
  assert.equal(again.status, 'awaiting_confirmation');
});

test('unusual quantity and undo with a reversal entry', async () => {
  const s = createState();
  const big = await say(s, 'kiran', '30 kilo paneer use hua');
  assert.equal(big.flags.unusual, true);
  assert.match(big.reply.text, /normal se bahut zyada hai/);

  const before = balance(s, 'koramangala', 'tomato');
  const cmd = await say(s, 'manjunath', 'Supplier se 12 kg tamatar aaye');
  A.confirmCommand(s, userById('manjunath'), cmd.id, { via: 'tap' });
  assert.equal(balance(s, 'koramangala', 'tomato'), Math.round((before + 12) * 1000) / 1000);
  const undone = A.undoCommand(s, userById('manjunath'), cmd.id);
  assert.equal(undone.status, 'reversed');
  assert.equal(balance(s, 'koramangala', 'tomato'), before);
  assert.ok(s.movements.some((m) => m.reversalOf));
});

test('low confidence asks to repeat; owner question gets an English answer', async () => {
  const s = createState();
  const unheard = await say(s, 'kiran', 'kuch kuch', { confidence: 0.4 });
  assert.equal(unheard.status, 'unheard');
  assert.equal(unheard.reply.text, 'Awaaz saaf nahi aayi. Dobara boliye, ya type kijiye.');

  const q = await say(s, 'rajesh', "Show today's sales and margin for both outlets");
  assert.equal(q.status, 'answered');
  assert.equal(q.reply.voiceLang, 'en-IN');
  assert.match(q.reply.text, /both outlets: ₹[\d,]+, \d+ orders/);
  assert.match(q.reply.text, /Estimated margin -?\d+%/);
});
