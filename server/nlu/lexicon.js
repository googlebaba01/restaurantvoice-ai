// Keyword lexicon for Hindi / Hinglish / English / a few Kannada & Marathi words.
// Everything is compared by itemKey so spelling variants collapse.

import { itemKey } from './match.js';

const set = (words) => new Set(words.split(/\s+/).filter(Boolean).map(itemKey));

export const CONFIRM = set('haan haa ha han haanji haan ji yes yeah yep ok okay oke theek thik sahi bilkul confirm done save sev hanji');
export const CANCEL = set('nahi nahin naheen nai na no cancel kainsal mat rehne rehnedo chhodo chodo galat wrong stop');
export const QUERY = set('kitna kitni kitne kya kaun kaunsa konsa batao bata bataiye dikhao dikha show tell how what report hisab hisaab total status much');
export const USAGE = set('use used using yooz yuz yuj istemal istemaal lag laga lagaa lage lagi lagaya consume consumed nikala nikaala dala daala daali dali');
export const WASTAGE = set('kharab kharaab waste wasted wastage phenk phenka phenki fenk fenka gir gira giri jal jala jali sad sada sadi spoil spoiled phat phata fat fata bigad bigda expire expired');
// "aa" alone is handled in parse.js ("aa gaya"), because its key collides with English "a".
export const RECEIPT = set('aaya aaye aayi aai aae aya aye ayi aagaya aagaye mila mile mili received receive riseev risiv delivered delivery deliver supplier kharida kharide kharidi bought purchase purchased');
export const EXPENSE_VERBS = set('diya diye die di paid pay kharcha kharche kharch expense expenses bill bhara bhare chukaya chukaye bheja');
export const CURRENCY = set('rs rupaye rupaiye rupay rupees rupee rupiya inr rupe paisa paise');
export const ORDER_ADD = set('add aid lagao laga lagana dena de do laao lao jodo joro jod daalo extra aur bhejo');
export const ORDER_REMOVE = set('hatao hata hataiye remove nikalo nikal cancel wapas kam');
export const TABLE = set('table tebal tabel tablenumber tbl');

export const PAYMENT = [
  { method: 'petty_cash', phrases: ['petty cash', 'peti cash', 'peti kaish', 'petticash', 'pety cash', 'chhota cash'] },
  { method: 'upi', phrases: ['upi', 'u p i', 'yoopeeaai', 'yupiai', 'gpay', 'google pay', 'phonepe', 'phone pe', 'paytm', 'online'] },
  { method: 'card', phrases: ['card', 'kaard', 'debit card', 'credit card', 'swipe'] },
  { method: 'cash', phrases: ['cash', 'kaish', 'kesh', 'nakad', 'nagad', 'nakd', 'galla', 'galle'] },
];

export const EXPENSE_CATEGORIES = [
  { id: 'cleaning', phrases: ['cleaning supplies', 'cleaning', 'safai', 'saaf safai', 'phenyl', 'jhadu', 'pocha', 'detergent', 'harpic'] },
  { id: 'gas', phrases: ['gas cylinder', 'gas', 'gais', 'cylinder', 'silinder', 'silendar', 'lpg'] },
  { id: 'vegetables', phrases: ['sabzi', 'sabji', 'vegetables', 'vegetable', 'mandi', 'market'] },
  { id: 'repairs', phrases: ['repair', 'repairing', 'ripeyar', 'marammat', 'plumber', 'electrician', 'mistri'] },
  { id: 'staff_food', phrases: ['chai', 'chaay', 'tea', 'nashta', 'staff khana', 'staff food'] },
  { id: 'transport', phrases: ['auto', 'transport', 'rickshaw', 'tempo', 'bhada', 'kiraya', 'delivery charge', 'porter'] },
];

export const UNITS = new Map(
  [
    ['kg', 'kilo kg kgs kilogram kilograms kilu kilos'],
    ['g', 'gram grams gm gms graam'],
    ['l', 'litre liter litres liters ltr leetar litar lit'],
    ['ml', 'ml millilitre milliliter'],
    ['pcs', 'piece pieces pcs pc pis nag nug'],
    ['bottle', 'bottle bottles botal bottal'],
    ['packet', 'packet packets pack paket pkt'],
    ['dozen', 'dozen darjan dajan darzan'],
    ['crate', 'peti petti crate crates caret'],
    ['bunch', 'gaddi gaddiyan bunch bunches judi'],
    ['plate', 'plate plates pleet'],
  ].flatMap(([unit, words]) => words.split(' ').map((w) => [itemKey(w), unit])),
);
// Single letters only count as units right after a number ("3 l", "500 g").
export const SHORT_UNITS = new Map([['l', 'l'], ['g', 'g'], ['k', 'kg']]);

export const METRICS = [
  { metric: 'margin', phrases: ['margin', 'marjin', 'profit', 'munafa', 'fayda', 'faida', 'bachat'] },
  { metric: 'expenses', phrases: ['kharcha', 'kharche', 'expense', 'expenses', 'kharch'] },
  { metric: 'cash', phrases: ['cash', 'kaish', 'kesh', 'nakad', 'nagad', 'galla', 'galle', 'drawer'] },
  { metric: 'stock', phrases: ['stock', 'stok', 'maal', 'bacha', 'bachaa', 'bache', 'inventory', 'kam'] },
  { metric: 'sales', phrases: ['sale', 'sales', 'sel', 'bikri', 'bikree', 'revenue', 'kamai', 'dhandha', 'business', 'orders', 'order'] },
];

export const PERIODS = [
  { period: 'week', phrases: ['hafte', 'hafta', 'week', 'saptah', 'is hafte', 'this week'] },
  { period: 'yesterday', phrases: ['kal', 'yesterday', 'pichhle din'] },
  { period: 'shift', phrases: ['shift', 'is shift'] },
  { period: 'today', phrases: ['aaj', 'today', 'abhi', 'aj'] },
];

export const ALL_OUTLETS = set('dono both sab sabhi saare all outlets total');

// Words that never form part of an item name.
export const STOPWORDS = set(
  'hai hain hua hui hue huye ho gaya gayi gaye kar karo kiya kiye ke ki ka ko se me mein mai par pe pr aur ya bhi tha thi the ' +
    'ne liye lie wala wali wale abhi aaj kal ab the a an the of for to in on from is are was were we i my our it this that ' +
    'please plz ji sir madam maam bhai yaar ek kitchen dinner lunch shift supplier today used received paid add remove',
);
