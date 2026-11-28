// Demo restaurant: "Zaika Ghar" (fictional), a North Indian restaurant in Bengaluru.

export const RESTAURANT = { name: 'Zaika Ghar', city: 'Bengaluru' };

export const OUTLETS = [
  { id: 'indiranagar', name: 'Indiranagar', deva: 'इंदिरानगर', aliases: ['indiranagar', 'indira nagar', 'indra nagar', 'indiranagr'] },
  { id: 'koramangala', name: 'Koramangala', deva: 'कोरमंगला', aliases: ['koramangala', 'kormangala', 'koramangla', 'kora mangala'] },
];

export const USERS = [
  { id: 'rajesh', name: 'Rajesh Agarwal', short: 'Rajesh', role: 'owner', outlet: null, pin: '1111', speaks: 'English + Hinglish', title: 'Rajesh sir', titleDeva: 'राजेश सर' },
  { id: 'priya', name: 'Priya Verma', short: 'Priya', role: 'manager', outlet: 'indiranagar', pin: '2222', speaks: 'Hinglish', title: "Priya ma'am", titleDeva: 'प्रिया मैम' },
  { id: 'imran', name: 'Imran Shaikh', short: 'Imran', role: 'cashier', outlet: 'indiranagar', pin: '3333', speaks: 'Fast Hindi' },
  { id: 'kiran', name: 'Kiran Thapa', short: 'Kiran', role: 'kitchen', outlet: 'indiranagar', pin: '4444', speaks: 'Hindi, Nepali accent' },
  { id: 'manjunath', name: 'Manjunath Gowda', short: 'Manjunath', role: 'inventory', outlet: 'koramangala', pin: '5555', speaks: 'Hindi with Kannada words' },
  { id: 'aman', name: 'Aman Singh', short: 'Aman', role: 'waiter', outlet: 'indiranagar', pin: '6666', speaks: 'Hinglish, whispers near guests' },
];

export const ROLE_LABELS = {
  owner: 'Owner',
  manager: 'Manager',
  cashier: 'Cashier',
  kitchen: 'Kitchen staff',
  inventory: 'Inventory staff',
  waiter: 'Waiter',
};

const ALL = ['stock_usage', 'wastage', 'stock_receipt', 'expense', 'order_add', 'order_remove', 'query'];
export const PERMISSIONS = {
  owner: ALL,
  manager: ALL,
  cashier: ['expense', 'query'],
  kitchen: ['stock_usage', 'wastage', 'query'],
  inventory: ['stock_receipt', 'stock_usage', 'wastage', 'query'],
  waiter: ['order_add', 'order_remove'],
};
export const QUERY_METRICS = {
  owner: ['sales', 'margin', 'expenses', 'cash', 'stock'],
  manager: ['sales', 'margin', 'expenses', 'cash', 'stock'],
  cashier: ['cash', 'sales', 'expenses'],
  kitchen: ['stock'],
  inventory: ['stock'],
  waiter: [],
};
// Expenses above this need manager approval.
export const EXPENSE_LIMITS = { cashier: 2000 };

export const UNIT_LABELS = {
  kg: { en: 'kg', hi: 'kilo', deva: 'किलो' },
  g: { en: 'g', hi: 'gram', deva: 'ग्राम' },
  l: { en: 'L', hi: 'litre', deva: 'लीटर' },
  ml: { en: 'ml', hi: 'ml', deva: 'एमएल' },
  pcs: { en: 'pcs', hi: 'piece', deva: 'पीस' },
  bunch: { en: 'bunch', hi: 'gaddi', deva: 'गड्डी' },
};

// Inventory items. "aliases" are what staff actually say, in Roman script.
// Kannada "eerulli" (onion) is deliberately missing: the demo teaches it live.
export const ITEMS = [
  { id: 'paneer', name: 'Paneer', hi: 'paneer', deva: 'पनीर', unit: 'kg', cost: 380, reorder: 5, aliases: ['paneer', 'panir', 'panner', 'paner', 'cottage cheese'] },
  { id: 'tomato', name: 'Tomato', hi: 'tamatar', deva: 'टमाटर', unit: 'kg', cost: 40, reorder: 8, aliases: ['tamatar', 'tamaatar', 'tamator', 'tomato', 'tomatoes', 'tometo'] },
  { id: 'onion', name: 'Onion', hi: 'pyaaz', deva: 'प्याज़', unit: 'kg', cost: 45, reorder: 10, aliases: ['pyaaz', 'pyaj', 'pyaz', 'piyaz', 'piaz', 'onion', 'onions', 'kanda', 'kaanda'] },
  { id: 'butter', name: 'Butter', hi: 'makkhan', deva: 'मक्खन', unit: 'kg', cost: 520, reorder: 2, aliases: ['butter', 'makkhan', 'makhan', 'maska', 'benne'] },
  { id: 'milk', name: 'Milk', hi: 'doodh', deva: 'दूध', unit: 'l', cost: 60, reorder: 10, aliases: ['doodh', 'dudh', 'milk', 'haalu', 'halu'] },
  { id: 'rice', name: 'Basmati rice', hi: 'chawal', deva: 'चावल', unit: 'kg', cost: 120, reorder: 10, aliases: ['chawal', 'chaawal', 'chaval', 'rice', 'basmati', 'basmati rice', 'akki'] },
  { id: 'atta', name: 'Atta', hi: 'aata', deva: 'आटा', unit: 'kg', cost: 45, reorder: 10, aliases: ['aata', 'atta', 'gehun ka aata', 'wheat flour', 'flour'] },
  { id: 'oil', name: 'Cooking oil', hi: 'tel', deva: 'तेल', unit: 'l', cost: 150, reorder: 5, aliases: ['tel', 'oil', 'cooking oil', 'refined', 'refined oil', 'enne'] },
  { id: 'coriander', name: 'Coriander', hi: 'dhaniya', deva: 'धनिया', unit: 'bunch', cost: 10, reorder: 10, aliases: ['dhaniya', 'dhania', 'kothmir', 'kothimbir', 'coriander', 'hara dhaniya', 'kottambari'] },
  { id: 'green_chilli', name: 'Green chilli', hi: 'hari mirch', deva: 'हरी मिर्च', unit: 'kg', cost: 80, reorder: 1, aliases: ['hari mirch', 'hari mirchi', 'green chilli', 'green chili', 'menasinakai'] },
  { id: 'cold_drink', name: 'Cold drink 300 ml', hi: 'cold drink', deva: 'कोल्ड ड्रिंक', unit: 'pcs', cost: 20, reorder: 24, packs: { crate: 24 }, aliases: ['cold drink', 'cold drinks', 'colddrink', 'soft drink', 'soda', 'thanda'] },
  { id: 'water', name: 'Mineral water 1 L', hi: 'paani ki bottle', deva: 'पानी की बोतल', unit: 'pcs', cost: 10, reorder: 24, packs: { crate: 12 }, aliases: ['paani ki bottle', 'water bottle', 'mineral water', 'paani', 'pani', 'neeru'] },
];

// otherCost: masala, cream, ghee and cooking gas per plate (₹), not tracked as stock items.
export const MENU = [
  { id: 'pbm', name: 'Paneer Butter Masala', deva: 'पनीर बटर मसाला', price: 280, otherCost: 30, aliases: ['paneer butter masala', 'paneer batar masala', 'butter paneer', 'paneer masala', 'pbm'], recipe: { paneer: 0.15, butter: 0.02, tomato: 0.12, onion: 0.05, oil: 0.015, milk: 0.03, coriander: 0.05 } },
  { id: 'dal_makhani', name: 'Dal Makhani', deva: 'दाल मखनी', price: 220, otherCost: 28, aliases: ['dal makhani', 'daal makhani', 'makhani dal', 'dal'], recipe: { butter: 0.02, milk: 0.03, tomato: 0.06, onion: 0.03, oil: 0.01 } },
  { id: 'butter_naan', name: 'Butter Naan', deva: 'बटर नान', price: 50, otherCost: 6, aliases: ['butter naan', 'butter nan', 'batar naan', 'batar nan', 'naan', 'nan'], recipe: { atta: 0.09, butter: 0.01 } },
  { id: 'roti', name: 'Tandoori Roti', deva: 'तंदूरी रोटी', price: 30, otherCost: 3, aliases: ['tandoori roti', 'roti', 'rotis', 'chapati'], recipe: { atta: 0.07 } },
  { id: 'biryani', name: 'Veg Biryani', deva: 'वेज बिरयानी', price: 240, otherCost: 38, aliases: ['veg biryani', 'biryani', 'biriyani', 'biriani'], recipe: { rice: 0.15, onion: 0.06, oil: 0.02, tomato: 0.04, coriander: 0.05, green_chilli: 0.005 } },
  { id: 'jeera_rice', name: 'Jeera Rice', deva: 'जीरा राइस', price: 160, otherCost: 12, aliases: ['jeera rice', 'jira rice', 'zeera rice'], recipe: { rice: 0.13, oil: 0.01 } },
  { id: 'chaas', name: 'Masala Chaas', deva: 'मसाला छाछ', price: 60, otherCost: 6, aliases: ['masala chaas', 'chaas', 'chhach', 'buttermilk'], recipe: { milk: 0.2, coriander: 0.02 } },
  { id: 'cold_drink', name: 'Cold Drink', deva: 'कोल्ड ड्रिंक', price: 40, otherCost: 0, aliases: ['cold drink', 'cold drinks', 'kold drink', 'soft drink', 'soda'], recipe: { cold_drink: 1 } },
  { id: 'water', name: 'Mineral Water', deva: 'पानी की बोतल', price: 30, otherCost: 0, aliases: ['water bottle', 'mineral water', 'paani', 'pani', 'water'], recipe: { water: 1 } },
  { id: 'gulab_jamun', name: 'Gulab Jamun', deva: 'गुलाब जामुन', price: 80, otherCost: 14, aliases: ['gulab jamun', 'gulabjamun', 'jamun'], recipe: { milk: 0.05, oil: 0.02 } },
  { id: 'thali', name: 'Veg Thali', deva: 'वेज थाली', price: 260, otherCost: 45, aliases: ['veg thali', 'thali'], recipe: { rice: 0.1, atta: 0.07, paneer: 0.06, tomato: 0.06, onion: 0.05, oil: 0.02, butter: 0.01 } },
  { id: 'papad', name: 'Masala Papad', deva: 'मसाला पापड़', price: 60, otherCost: 8, aliases: ['masala papad', 'papad', 'papadum'], recipe: { onion: 0.03, tomato: 0.03, green_chilli: 0.002 } },
];

export const EXPENSE_CATEGORY_LABELS = {
  cleaning: { en: 'cleaning supplies', hi: 'cleaning supplies', deva: 'क्लीनिंग सप्लाई' },
  gas: { en: 'gas cylinder', hi: 'gas cylinder', deva: 'गैस सिलेंडर' },
  vegetables: { en: 'vegetables', hi: 'sabzi', deva: 'सब्ज़ी' },
  repairs: { en: 'repairs', hi: 'repair', deva: 'रिपेयर' },
  staff_food: { en: 'staff tea/snacks', hi: 'staff chai-nashta', deva: 'स्टाफ चाय-नाश्ता' },
  transport: { en: 'transport', hi: 'transport', deva: 'ट्रांसपोर्ट' },
  misc: { en: 'misc', hi: 'misc', deva: 'दूसरा खर्च' },
};

export const METHOD_LABELS = {
  cash: { en: 'cash', hi: 'cash', deva: 'कैश' },
  petty_cash: { en: 'petty cash', hi: 'petty cash', deva: 'पेटी कैश' },
  upi: { en: 'UPI', hi: 'UPI', deva: 'यूपीआई' },
  card: { en: 'card', hi: 'card', deva: 'कार्ड' },
};

export const SHIFT_LABELS = {
  morning: { en: 'Morning', hi: 'morning', deva: 'मॉर्निंग', hours: '10:00–16:00' },
  evening: { en: 'Evening', hi: 'evening', deva: 'ईवनिंग', hours: '16:00–23:00' },
};

export const CASH_FLOAT = 5000;
export const TABLES = 12;
