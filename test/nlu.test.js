import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findNumbers, readNumber } from '../server/nlu/numbers.js';
import { normalizeTranscript, parse, tokenize } from '../server/nlu/parse.js';
import { transliterate } from '../server/nlu/translit.js';
import { createState } from '../server/state.js';
import * as T from '../server/time.js';

T.initClock({ demo: true });
const ctx = createState().matchers;
const num = (text) => readNumber(tokenize(normalizeTranscript(text)), 0);

test('Hindi number phrases', () => {
  assert.equal(num('chhe sau pachaas').value, 650);
  assert.equal(num('teen hazaar paanch sau').value, 3500);
  assert.equal(num('saadhe teen').value, 3.5);
  assert.equal(num('sava do').value, 2.25);
  assert.equal(num('paune do').value, 1.75);
  assert.equal(num('dedh sau').value, 150);
  assert.equal(num('dhai').value, 2.5);
  assert.equal(num('paav').value, 0.25);
  assert.equal(num('saadhe teen sau').value, 350);
  assert.equal(num('ek lakh bees hazaar').value, 120000);
  assert.equal(num('twenty five').value, 25);
  assert.equal(num('3,500').value, 3500);
  assert.equal(num('sau').value, 100);
});

test('"do" is a number unless it is the verb', () => {
  assert.equal(num('do kilo').value, 2);
  const t = tokenize('save kar do');
  assert.equal(findNumbers(t).length, 0);
  assert.equal(findNumbers(tokenize('ke saath')).length, 0);
});

test('sound-alike numbers carry their alternate', () => {
  assert.deepEqual(num('tees kilo').alternates, [3]);
  assert.deepEqual(num('teen kilo').alternates, [30]);
  assert.deepEqual(num('saat').alternates, [60]);
  assert.deepEqual(num('pachpan').alternates, [50]);
  assert.equal(num('chaar').confusable, false);
});

test('Devanagari to Hinglish Roman', () => {
  assert.equal(transliterate('पनीर'), 'paneer');
  assert.equal(transliterate('कमरा'), 'kamra');
  assert.equal(transliterate('रखना'), 'rakhna');
  assert.equal(transliterate('हुआ'), 'hua');
  assert.equal(transliterate('पानी'), 'paani');
  assert.equal(transliterate('तीन'), 'teen');
  assert.equal(transliterate('तीस'), 'tees');
  assert.equal(transliterate('प्याज़'), 'pyaaz');
  assert.equal(transliterate('हज़ार'), 'hazaar');
  assert.equal(transliterate('हाँ'), 'haan');
  assert.equal(transliterate('३ किलो'), '3 kilo');
  assert.equal(transliterate('used 3 kg'), 'used 3 kg');
});

const p = (text) => parse(text, ctx);

test('stock usage, receipt, wastage', () => {
  let r = p('Teen kilo paneer use hua');
  assert.equal(r.intent, 'stock_usage');
  assert.equal(r.fields.itemId, 'paneer');
  assert.equal(r.fields.quantity, 3);
  assert.equal(r.fields.unit, 'kg');
  assert.equal(r.lang, 'hi-en');

  r = p('Supplier se 12 kg tamatar aaye');
  assert.equal(r.intent, 'stock_receipt');
  assert.equal(r.fields.itemId, 'tomato');
  assert.equal(r.fields.quantity, 12);
  assert.equal(r.fields.supplier, 'Supplier');

  r = p('Ek peti cold drink aayi');
  assert.equal(r.intent, 'stock_receipt');
  assert.equal(r.fields.itemId, 'cold_drink');
  assert.equal(r.fields.unit, 'crate');

  r = p('Do litre doodh kharab ho gaya');
  assert.equal(r.intent, 'wastage');
  assert.equal(r.fields.itemId, 'milk');
  assert.equal(r.fields.quantity, 2);
  assert.equal(r.fields.unit, 'l');

  r = p('Paav kilo hari mirch use hui');
  assert.equal(r.intent, 'stock_usage');
  assert.equal(r.fields.itemId, 'green_chilli');
  assert.equal(r.fields.quantity, 0.25);

  r = p('तीन किलो पनीर यूज़ हुआ');
  assert.equal(r.intent, 'stock_usage');
  assert.equal(r.fields.itemId, 'paneer');
  assert.equal(r.fields.quantity, 3);
  assert.equal(r.lang, 'hi');

  r = p('Kanda 5 kilo aaya');
  assert.equal(r.fields.itemId, 'onion');
});

test('unknown items keep what was heard', () => {
  let r = p('Paanch kilo eerulli aaya');
  assert.equal(r.intent, 'stock_receipt');
  assert.equal(r.fields.itemId, null);
  assert.equal(r.heard.item, 'eerulli');
  r = p('do kilo shimla mirch use hui');
  assert.equal(r.fields.itemId, null);
  assert.equal(r.heard.item, 'shimla mirch');
});

test('quantity with no verb asks what happened', () => {
  assert.equal(p('3 kilo paneer').intent, 'stock_unclear');
});

test('expenses', () => {
  let r = p('650 rupaye petty cash se cleaning supplies ke liye diye');
  assert.equal(r.intent, 'expense');
  assert.equal(r.fields.amount, 650);
  assert.equal(r.fields.method, 'petty_cash');
  assert.equal(r.fields.category, 'cleaning');

  r = p('Chhe sau pachaas rupaye petty cash se cleaning supplies');
  assert.equal(r.fields.amount, 650);

  r = p('Gas cylinder 1800 UPI se');
  assert.equal(r.intent, 'expense');
  assert.equal(r.fields.amount, 1800);
  assert.equal(r.fields.method, 'upi');
  assert.equal(r.fields.category, 'gas');

  r = p('Teen hazaar paanch sau ka repair cash mein');
  assert.equal(r.fields.amount, 3500);
  assert.equal(r.fields.method, 'cash');
  assert.equal(r.fields.category, 'repairs');

  r = p('Gas ka paisa diya');
  assert.equal(r.intent, 'expense');
  assert.deepEqual(r.missing.sort(), ['amount', 'method']);
});

test('table orders', () => {
  let r = p('Table 6 pe do cold drink add karo');
  assert.equal(r.intent, 'order_add');
  assert.equal(r.fields.tableNo, 6);
  assert.deepEqual(r.fields.lines.map((l) => [l.menuId, l.qty]), [['cold_drink', 2]]);

  r = p('Table 4 se ek butter naan hatao');
  assert.equal(r.intent, 'order_remove');
  assert.deepEqual(r.fields.lines.map((l) => [l.menuId, l.qty]), [['butter_naan', 1]]);

  r = p('Table 2 pe ek dal makhani aur do butter naan');
  assert.deepEqual(r.fields.lines.map((l) => [l.menuId, l.qty]), [['dal_makhani', 1], ['butter_naan', 2]]);
});

test('questions', () => {
  let r = p('Aaj dono outlets ki sale batao');
  assert.equal(r.intent, 'query');
  assert.deepEqual(r.fields.metrics, ['sales']);
  assert.equal(r.fields.outlet, 'all');

  r = p("Show today's sales and margin for both outlets");
  assert.equal(r.lang, 'en');
  assert.deepEqual(r.fields.metrics.sort(), ['margin', 'sales']);

  assert.deepEqual(p('Evening shift mein kitna cash aaya?').fields.metrics, ['cash']);
  assert.deepEqual(p('Kaun sa stock kam hai?').fields.metrics, ['stock']);
  r = p('Paneer kitna bacha hai');
  assert.equal(r.fields.itemId, 'paneer');
  r = p('Is hafte Koramangala ka kharcha kitna hai?');
  assert.deepEqual(r.fields.metrics, ['expenses']);
  assert.equal(r.fields.period, 'week');
  assert.equal(r.fields.outlet, 'koramangala');
});

test('short replies', () => {
  assert.equal(p('haan').intent, 'confirm');
  assert.equal(p('theek hai').intent, 'confirm');
  assert.equal(p('nahi').intent, 'cancel');
  let r = p('nahi, 600 tha');
  assert.equal(r.intent, 'correction');
  assert.equal(r.fields.number, 600);
  r = p('nahi do kilo');
  assert.equal(r.fields.number, 2);
  assert.equal(r.fields.unit, 'kg');
});
