// Optional AI fallback for sentences the rule-based parser cannot place.
// It runs only when ANTHROPIC_API_KEY is set; without a key the app works fully
// on the rule-based parser and the UI shows "AI fallback: key not set".
// The model only PROPOSES an intent + fields; the same server-side checks run after it.

import { EXPENSE_CATEGORY_LABELS, ITEMS, MENU } from './catalogue.js';

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-5-5';
let clientPromise = null;

export function llmEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function llmStatus() {
  return llmEnabled()
    ? { enabled: true, model: MODEL, message: `AI fallback on (${MODEL})` }
    : { enabled: false, model: null, message: 'AI fallback: key not set (rule-based parser only)' };
}

async function client() {
  clientPromise ??= import('@anthropic-ai/sdk').then(({ default: Anthropic }) => new Anthropic());
  return clientPromise;
}

const SCHEMA = {
  type: 'object',
  properties: {
    intent: { type: 'string', enum: ['stock_usage', 'wastage', 'stock_receipt', 'expense', 'order_add', 'order_remove', 'query', 'unknown'] },
    item_id: { type: 'string', enum: ['none', ...ITEMS.map((i) => i.id)] },
    quantity: { type: 'number', description: '0 when not said' },
    unit: { type: 'string', enum: ['none', 'kg', 'g', 'l', 'ml', 'pcs', 'crate', 'dozen', 'bunch'] },
    amount_inr: { type: 'number', description: '0 when not said' },
    method: { type: 'string', enum: ['none', 'cash', 'petty_cash', 'upi', 'card'] },
    category: { type: 'string', enum: Object.keys(EXPENSE_CATEGORY_LABELS) },
    table_no: { type: 'integer', description: '0 when not said' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: { menu_id: { type: 'string', enum: MENU.map((m) => m.id) }, qty: { type: 'integer' } },
        required: ['menu_id', 'qty'],
        additionalProperties: false,
      },
    },
    metrics: { type: 'array', items: { type: 'string', enum: ['sales', 'margin', 'expenses', 'cash', 'stock'] } },
    period: { type: 'string', enum: ['today', 'yesterday', 'week', 'shift'] },
    outlet: { type: 'string', enum: ['default', 'all', 'indiranagar', 'koramangala'] },
  },
  required: ['intent', 'item_id', 'quantity', 'unit', 'amount_inr', 'method', 'category', 'table_no', 'lines', 'metrics', 'period', 'outlet'],
  additionalProperties: false,
};

const SYSTEM = [
  'You turn one short spoken sentence from Indian restaurant staff into a structured action.',
  'Speech may be Hindi, English or Hinglish (mixed), transliterated to Roman script, and may contain Kannada or Marathi item words.',
  'Choose exactly one intent. Use "unknown" if the sentence is not a stock, expense, table-order or report request.',
  'Hindi numbers: dedh=1.5, dhai=2.5, saadhe X=X+0.5, sava X=X+0.25, paune X=X-0.25, paav=0.25, sau=100, hazaar=1000. peti=crate.',
  `Inventory items (id: name): ${ITEMS.map((i) => `${i.id}: ${i.name}`).join('; ')}.`,
  `Menu items (id: name): ${MENU.map((m) => `${m.id}: ${m.name}`).join('; ')}.`,
  'Use 0, "none" or an empty list for anything the speaker did not say. Never invent quantities or amounts.',
].join('\n');

// Returns { intent, fields } in the parser's shape, or null.
export async function llmParse(romanText) {
  if (!llmEnabled()) return null;
  const anthropic = await client();
  const response = await anthropic.beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: romanText }],
  });
  if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') return null;
  const block = response.content.find((b) => b.type === 'text');
  if (!block) return null;
  let out;
  try {
    out = JSON.parse(block.text);
  } catch {
    return null;
  }
  return toParserShape(out);
}

export function toParserShape(out) {
  const intent = out.intent;
  if (!intent || intent === 'unknown') return null;
  const fields = {};
  if (['stock_usage', 'wastage', 'stock_receipt'].includes(intent)) {
    fields.itemId = out.item_id && out.item_id !== 'none' ? out.item_id : null;
    fields.itemScore = 0.8;
    fields.quantity = out.quantity > 0 ? out.quantity : null;
    fields.unit = out.unit && out.unit !== 'none' ? out.unit : null;
  } else if (intent === 'expense') {
    fields.amount = out.amount_inr > 0 ? out.amount_inr : null;
    fields.method = out.method && out.method !== 'none' ? out.method : null;
    fields.category = out.category ?? 'misc';
  } else if (intent === 'order_add' || intent === 'order_remove') {
    fields.tableNo = out.table_no > 0 ? out.table_no : null;
    fields.lines = (out.lines ?? []).filter((l) => l.qty > 0).map((l) => ({ menuId: l.menu_id, qty: l.qty, score: 0.8 }));
  } else if (intent === 'query') {
    fields.metrics = out.metrics?.length ? out.metrics : ['sales'];
    fields.period = out.period ?? 'today';
    fields.outlet = out.outlet === 'default' ? null : out.outlet;
    fields.itemId = out.item_id && out.item_id !== 'none' ? out.item_id : null;
  }
  return { intent, fields };
}
