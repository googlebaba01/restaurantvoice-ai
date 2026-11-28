// What the product says back. Every reply has three forms:
//   en   – shown and spoken in English when the user spoke English
//   hi   – Hinglish in Roman script, shown on screen
//   deva – Devanagari version of the same line, sent to the hi-IN voice so it
//          pronounces Hindi properly
// Replies stay short (≤15 words) because people are mid-task.

import { EXPENSE_CATEGORY_LABELS, METHOD_LABELS, OUTLETS, SHIFT_LABELS, UNIT_LABELS } from './catalogue.js';

export const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const inrDeva = (n) => `${Math.round(n).toLocaleString('en-IN')} रुपये`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const num = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

const unitL = (u) => UNIT_LABELS[u] ?? { en: u, hi: u, deva: u };
const itemL = (item) => ({ en: item.name, hi: item.hi, deva: item.deva });
const shiftL = (s) => SHIFT_LABELS[s] ?? SHIFT_LABELS.evening;
const outletL = (id) => {
  if (id === 'all') return { en: 'both outlets', hi: 'dono outlets', deva: 'दोनों आउटलेट' };
  const o = OUTLETS.find((x) => x.id === id);
  return { en: o?.name ?? id, hi: o?.name ?? id, deva: o?.deva ?? id };
};
const periodL = {
  today: { en: 'Today', hi: 'Aaj', deva: 'आज' },
  yesterday: { en: 'Yesterday', hi: 'Kal', deva: 'कल' },
  week: { en: 'This week', hi: 'Is hafte', deva: 'इस हफ़्ते' },
  shift: { en: 'This shift', hi: 'Is shift', deva: 'इस शिफ्ट' },
};

const T = {
  readback_stock_usage: (p) => ({
    en: `${p.q} ${p.u.en} ${p.item.en}, kitchen usage, ${p.shift.en.toLowerCase()} shift. Confirm?`,
    hi: `${p.q} ${p.u.hi} ${p.item.hi}, kitchen usage, ${p.shift.hi} shift. Save karoon?`,
    deva: `${p.q} ${p.u.deva} ${p.item.deva}, किचन में इस्तेमाल, ${p.shift.deva} शिफ्ट। सेव करूँ?`,
  }),
  readback_wastage: (p) => ({
    en: `${p.q} ${p.u.en} ${p.item.en} as wastage. Confirm?`,
    hi: `${p.q} ${p.u.hi} ${p.item.hi} wastage mein. Save karoon?`,
    deva: `${p.q} ${p.u.deva} ${p.item.deva} वेस्टेज में। सेव करूँ?`,
  }),
  readback_stock_receipt: (p) => ({
    en: `Received ${p.q} ${p.u.en} ${p.item.en}${p.cost ? ` for ${inr(p.cost)}` : ''}${p.supplier ? ` from ${p.supplier}` : ''}. Confirm?`,
    hi: `${p.q} ${p.u.hi} ${p.item.hi} receive${p.cost ? `, ${inr(p.cost)} mein` : ''}${p.supplier ? `, ${p.supplier} se` : ''}. Save karoon?`,
    deva: `${p.q} ${p.u.deva} ${p.item.deva} आया${p.cost ? `, ${inrDeva(p.cost)} में` : ''}${p.supplier ? `, ${p.supplier} से` : ''}। सेव करूँ?`,
  }),
  readback_expense: (p) => ({
    en: `${p.amount} ${p.cat.en}, paid by ${p.method.en}. Confirm?`,
    hi: `${p.amount} ${p.cat.hi}, ${p.method.hi} se. Save karoon?`,
    deva: `${p.amountDeva} ${p.cat.deva}, ${p.method.deva} से। सेव करूँ?`,
  }),
  readback_order_add: (p) => ({
    en: `Add ${p.lines.en} to table ${p.table}?`,
    hi: `Table ${p.table} pe ${p.lines.hi} add karoon?`,
    deva: `टेबल ${p.table} पर ${p.lines.deva} जोड़ूँ?`,
  }),
  readback_order_remove: (p) => ({
    en: `Remove ${p.lines.en} from table ${p.table}?`,
    hi: `Table ${p.table} se ${p.lines.hi} hataoon?`,
    deva: `टेबल ${p.table} से ${p.lines.deva} हटाऊँ?`,
  }),
  need_tap: () => ({ en: 'Please tap ✓ to confirm this one.', hi: 'Is entry ke liye ✓ dabaiye.', deva: 'इस एंट्री के लिए सही का बटन दबाइए।' }),
  saved_stock: (p) => ({
    en: `Saved. ${p.item.en} left: ${p.bal} ${p.u.en}.`,
    hi: `Save ho gaya. ${cap(p.item.hi)} bacha: ${p.bal} ${p.u.hi}.`,
    deva: `सेव हो गया। ${p.item.deva} बचा: ${p.bal} ${p.u.deva}।`,
  }),
  saved_short: () => ({ en: 'Saved.', hi: 'Save ho gaya.', deva: 'सेव हो गया।' }),
  low_stock: (p) => ({
    en: `${p.item.en} is low: only ${p.bal} ${p.u.en} left.`,
    hi: `${cap(p.item.hi)} kam hai: sirf ${p.bal} ${p.u.hi} bacha.`,
    deva: `${p.item.deva} कम है: सिर्फ़ ${p.bal} ${p.u.deva} बचा।`,
  }),
  needs_review: () => ({ en: 'Saved for manager review.', hi: 'Manager review ke liye save kiya.', deva: 'मैनेजर रिव्यू के लिए सेव किया।' }),
  saved_expense: (p) => ({ en: `Saved ${p.amount} expense.`, hi: `${p.amount} ka kharcha save ho gaya.`, deva: `${p.amountDeva} का खर्चा सेव हो गया।` }),
  saved_order: (p) => ({ en: `Table ${p.table} updated.`, hi: `Table ${p.table} update ho gaya.`, deva: `टेबल ${p.table} अपडेट हो गया।` }),
  pending_approval: (p) => ({
    en: `Over your ${p.limit} limit. Sent to ${p.approver.en} for approval.`,
    hi: `Limit se zyada hai. ${p.approver.hi} ko approval bheja.`,
    deva: `लिमिट से ज़्यादा है। ${p.approver.deva} को अप्रूवल भेजा।`,
  }),
  cancelled: () => ({ en: 'Cancelled.', hi: 'Theek hai, cancel kar diya.', deva: 'ठीक है, कैंसल कर दिया।' }),
  missing_amount: () => ({ en: 'How much, in rupees?', hi: 'Kitne rupaye?', deva: 'कितने रुपये?' }),
  missing_method: () => ({ en: 'Cash or UPI?', hi: 'Cash ya UPI?', deva: 'कैश या यूपीआई?' }),
  missing_amount_method: () => ({ en: 'How much, and cash or UPI?', hi: 'Kitne rupaye, aur cash ya UPI?', deva: 'कितने रुपये, और कैश या यूपीआई?' }),
  missing_quantity: (p) => ({ en: `How much ${p.item.en}?`, hi: `Kitna ${p.item.hi}?`, deva: `कितना ${p.item.deva}?` }),
  missing_table: () => ({ en: 'Which table?', hi: 'Kaun sa table?', deva: 'कौन सा टेबल?' }),
  missing_item: () => ({ en: 'Which item?', hi: 'Kaun sa item?', deva: 'कौन सा आइटम?' }),
  nothing_pending: () => ({ en: "There's nothing waiting for confirmation.", hi: 'Abhi koi entry pending nahi hai.', deva: 'अभी कोई एंट्री पेंडिंग नहीं है।' }),
  not_allowed_now: () => ({ en: 'This entry can no longer be undone.', hi: 'Yeh entry ab undo nahi ho sakti.', deva: 'यह एंट्री अब अनडू नहीं हो सकती।' }),
  missing_lines: () => ({ en: 'What should I add?', hi: 'Kya add karna hai?', deva: 'क्या जोड़ना है?' }),
  stock_unclear: (p) => ({
    en: `${p.q} ${p.u.en} ${p.item.en}: used, received or wasted?`,
    hi: `${p.q} ${p.u.hi} ${p.item.hi}: use hua, aaya, ya kharab?`,
    deva: `${p.q} ${p.u.deva} ${p.item.deva}: इस्तेमाल हुआ, आया, या खराब?`,
  }),
  number_choice: (p) => ({
    en: `${p.a} or ${p.b} ${p.u.en} ${p.item.en}?`,
    hi: `${p.a} ${p.u.hi} ya ${p.b} ${p.u.hi} ${p.item.hi}?`,
    deva: `${p.a} ${p.u.deva} या ${p.b} ${p.u.deva} ${p.item.deva}?`,
  }),
  qty_choice: (p) => ({ en: `${p.a} or ${p.b} ${p.dish.en}?`, hi: `${p.a} ya ${p.b} ${p.dish.hi}?`, deva: `${p.a} या ${p.b} ${p.dish.deva}?` }),
  table_choice: (p) => ({ en: `Table ${p.a} or table ${p.b}?`, hi: `Table ${p.a} ya table ${p.b}?`, deva: `टेबल ${p.a} या टेबल ${p.b}?` }),
  amount_choice: (p) => ({ en: `${inr(p.a)} or ${inr(p.b)}?`, hi: `${inr(p.a)} ya ${inr(p.b)}?`, deva: `${inrDeva(p.a)} या ${inrDeva(p.b)}?` }),
  unusual: (p) => ({
    en: `${p.q} ${p.u.en} is far more than usual. Is that right?`,
    hi: `${p.q} ${p.u.hi} normal se bahut zyada hai. Sahi hai?`,
    deva: `${p.q} ${p.u.deva} नॉर्मल से बहुत ज़्यादा है। सही है?`,
  }),
  insufficient: (p) => ({
    en: `Records show only ${p.bal} ${p.u.en} ${p.item.en}. Save anyway for review?`,
    hi: `Record mein sirf ${p.bal} ${p.u.hi} ${p.item.hi} hai. Phir bhi save karoon?`,
    deva: `रिकॉर्ड में सिर्फ़ ${p.bal} ${p.u.deva} ${p.item.deva} है। फिर भी सेव करूँ?`,
  }),
  duplicate: (p) => ({
    en: `This was saved ${p.mins} min ago. Save it again?`,
    hi: `Yeh entry ${p.mins} minute pehle save hui thi. Dobara karoon?`,
    deva: `यह एंट्री ${p.mins} मिनट पहले सेव हुई थी। दोबारा करूँ?`,
  }),
  no_permission: (p) => ({
    en: `${p.what.en} isn't part of your role.`,
    hi: `${p.what.hi} aapke role mein nahi hai.`,
    deva: `${p.what.deva} आपके रोल में नहीं है।`,
  }),
  unknown_item: (p) => ({
    en: `"${p.heard}" isn't in the catalogue. Did you mean one of these?`,
    hi: `"${p.heard}" catalogue mein nahi mila. Inmein se koi?`,
    deva: `${p.heard} कैटलॉग में नहीं मिला। इनमें से कोई?`,
  }),
  unheard: () => ({
    en: "Couldn't hear clearly. Please say it again, or type it.",
    hi: 'Awaaz saaf nahi aayi. Dobara boliye, ya type kijiye.',
    deva: 'आवाज़ साफ़ नहीं आई। दोबारा बोलिए, या टाइप कीजिए।',
  }),
  not_understood: () => ({
    en: "Sorry, I didn't get that. Try: 'used 3 kg paneer'.",
    hi: "Samajh nahi aaya. Aise boliye: 'teen kilo paneer use hua'.",
    deva: 'समझ नहीं आया। ऐसे बोलिए: तीन किलो पनीर यूज़ हुआ।',
  }),
  alias_learned: (p) => ({
    en: `Got it: "${p.heard}" means ${p.item.en} from now on.`,
    hi: `Theek hai, "${p.heard}" ab ${p.item.hi} hai.`,
    deva: `ठीक है, ${p.heard} अब ${p.item.deva} है।`,
  }),
  undone: () => ({ en: 'Undone. A reversal entry was added.', hi: 'Undo ho gaya, reversal entry ban gayi.', deva: 'अनडू हो गया, रिवर्सल एंट्री बन गई।' }),
  choose_first: () => ({ en: 'Please pick one of the options first.', hi: 'Pehle ek option chuniye.', deva: 'पहले एक विकल्प चुनिए।' }),
  not_on_table: (p) => ({
    en: `Table ${p.table} doesn't have that item.`,
    hi: `Table ${p.table} pe yeh item nahi hai.`,
    deva: `टेबल ${p.table} पर यह आइटम नहीं है।`,
  }),
  unit_mismatch: (p) => ({
    en: `${p.item.en} is counted in ${p.u.en}. How much?`,
    hi: `${p.item.hi} ${p.u.hi} mein hota hai. Kitna?`,
    deva: `${p.item.deva} ${p.u.deva} में होता है। कितना?`,
  }),
  q_sales_one: (p) => ({
    en: `${p.period.en} ${p.outlet.en}: ${inr(p.total)}, ${p.orders} orders, ${p.upi}% UPI.`,
    hi: `${p.period.hi} ${p.outlet.hi}: ${inr(p.total)}, ${p.orders} orders, UPI ${p.upi}%.`,
    deva: `${p.period.deva} ${p.outlet.deva}: ${inrDeva(p.total)}, ${p.orders} ऑर्डर, यूपीआई ${p.upi} प्रतिशत।`,
  }),
  q_sales_all: (p) => ({
    en: `${p.period.en}, both outlets: ${inr(p.total)}, ${p.orders} orders. ${p.split.en}.`,
    hi: `${p.period.hi} dono outlets: ${inr(p.total)}, ${p.orders} orders. ${p.split.hi}.`,
    deva: `${p.period.deva} दोनों आउटलेट: ${inrDeva(p.total)}, ${p.orders} ऑर्डर। ${p.split.deva}।`,
  }),
  q_margin: (p) => ({
    en: `Estimated margin ${p.pct}%; salaries, rent and electricity aren't recorded.`,
    hi: `Margin lagbhag ${p.pct}% — estimate hai; salary, rent, bijli ka data nahi hai.`,
    deva: `मार्जिन लगभग ${p.pct} प्रतिशत, यह अनुमान है; सैलरी, किराया, बिजली का डेटा नहीं है।`,
  }),
  q_cash: (p) => ({
    en: `${p.shift.en} shift: ${inr(p.cashSales)} cash sales; ${inr(p.expected)} should be in the drawer.`,
    hi: `${p.shift.hi} shift: cash sale ${inr(p.cashSales)}, galle mein ${inr(p.expected)} hona chahiye.`,
    deva: `${p.shift.deva} शिफ्ट: कैश सेल ${inrDeva(p.cashSales)}, गल्ले में ${inrDeva(p.expected)} होने चाहिए।`,
  }),
  q_expenses: (p) => ({
    en: `${p.period.en}, ${p.outlet.en} expenses: ${inr(p.total)}.`,
    hi: `${p.period.hi} ${p.outlet.hi} ka kharcha: ${inr(p.total)}.`,
    deva: `${p.period.deva} ${p.outlet.deva} का खर्चा: ${inrDeva(p.total)}।`,
  }),
  q_low_none: () => ({ en: 'All stock is above reorder level.', hi: 'Sab stock theek hai.', deva: 'सब स्टॉक ठीक है।' }),
  q_low: (p) => ({ en: `Low stock: ${p.list.en}.`, hi: `Kam stock: ${p.list.hi}.`, deva: `कम स्टॉक: ${p.list.deva}।` }),
  q_item: (p) => ({ en: `${p.item.en}: ${p.bal} ${p.u.en} left.`, hi: `${cap(p.item.hi)}: ${p.bal} ${p.u.hi} bacha hai.`, deva: `${p.item.deva}: ${p.bal} ${p.u.deva} बचा है।` }),
  q_not_allowed: () => ({ en: "That report isn't part of your role.", hi: 'Yeh report aapke role mein nahi hai.', deva: 'यह रिपोर्ट आपके रोल में नहीं है।' }),
};

export function say(lang, key, params = {}) {
  const t = T[key](params);
  return lang === 'en'
    ? { text: t.en, speak: t.en, voiceLang: 'en-IN', key }
    : { text: t.hi, speak: t.deva, voiceLang: 'hi-IN', key };
}

export function join(...replies) {
  const parts = replies.filter(Boolean);
  return {
    text: parts.map((r) => r.text).join(' '),
    speak: parts.map((r) => r.speak).join(' '),
    voiceLang: parts[0]?.voiceLang ?? 'hi-IN',
    key: parts.map((r) => r.key).join('+'),
  };
}

export const labels = { unitL, itemL, shiftL, outletL, periodL, cat: (c) => EXPENSE_CATEGORY_LABELS[c] ?? EXPENSE_CATEGORY_LABELS.misc, method: (m) => METHOD_LABELS[m] };
export { inrDeva };
