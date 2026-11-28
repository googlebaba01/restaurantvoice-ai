# RestaurantVoice AI

**Bolo, aur restaurant chalao.** A voice-first operations app for Indian restaurants. Kitchen staff,
cashiers, store staff, waiters and managers record stock, expenses and table orders, and ask for
sales and cash figures, by **speaking Hindi, English or Hinglish**. It works in a noisy kitchen and
when someone whispers at a guest's table.

Built for **Build for Bharat** (Livelihoods and small business), Round 2 prototype.

## Run it (one command, no keys)

```bash
docker compose up --build
```

Open **http://localhost:3000** in **Chrome or Edge**. The app starts and works fully without a
`.env` file or any API key. Without Docker, use Node 20+: `npm install && npm start`.

The microphone works on `localhost` or https. If the mic is blocked, every flow also works from the
**Try saying** and **Simulate real conditions** buttons, or by typing.

## Demo logins

Everyone signs in with their own PIN; voice is never used to identify a person. The PINs are shown
on the login screen. You can also open `/?as=<id>` to sign straight in as that person.

| Person | Role | Outlet | Speaks | PIN |
|---|---|---|---|---|
| Rajesh (`rajesh`) | Owner | both | English + Hinglish | 1111 |
| Priya (`priya`) | Manager | Indiranagar | Hinglish | 2222 |
| Imran (`imran`) | Cashier | Indiranagar | fast Hindi | 3333 |
| Kiran (`kiran`) | Kitchen | Indiranagar | Hindi, Nepali accent | 4444 |
| Manjunath (`manjunath`) | Inventory | Koramangala | Hindi with Kannada words | 5555 |
| Aman (`aman`) | Waiter | Indiranagar | Hinglish, whispers | 6666 |

The demo restaurant is the fictional **Zaika Ghar** in Bengaluru, with 14 days of seeded sales,
stock and expense history. The demo clock is pinned to **7:30 pm IST (evening shift)** so every
viewer sees the same state; set `DEMO_CLOCK=off` to use real time. **Reset demo** reloads the data.

## Two-minute tour

1. **Kiran**: hold the mic and say *"Teen kilo paneer use hua"*.
   - The card reads back *"3 kilo paneer, kitchen usage, evening shift. Save karoon?"*
   - Say *"haan"*. Paneer drops below its 5 kg reorder level and a low-stock alert fires.
2. **Kiran → Simulate "Noisy kitchen: 3 or 30?"**: the app asks *"30 kilo ya 3 kilo pyaaz?"*
   instead of guessing.
3. **Imran**: *"650 rupaye petty cash se cleaning supplies ke liye diye"*.
   - Money needs a **tap**: saying "haan" only gets *"Is entry ke liye ✓ dabaiye"*.
   - Then say *"nahi, 600 tha"* and the amount is corrected by voice.
   - *"Teen hazaar paanch sau ka repair cash mein"* is over the ₹2,000 cashier limit, so it goes to
     Priya for approval.
4. **Aman → "Whisper at the table"**: a silent on-screen reply with a vibration, a tap to confirm,
   and table 6 updates.
5. **Manjunath**: *"Paanch kilo eerulli aaya"*. "Eerulli" is Kannada for onion and isn't in the
   catalogue yet. Pick Onion once; the app learns the word, and next time it matches directly.
6. **Rajesh**: *"Show today's sales and margin for both outlets"*. The answer comes back in English.
   Margin is always labelled an estimate and names the missing data.

Every command appears in the **Voice log**: the original transcript, the Roman transliteration,
language, confidence, the parsed action, and its history.

## How it handles real conditions

| Situation | What the app does |
|---|---|
| **Mixed language** | Hindi and English mixed in one sentence, in Devanagari or Roman script. Devanagari is transliterated to Hinglish Roman. A deterministic parser reads Hindi numbers and units: *chhe sau pachaas* = 650, *saadhe teen* = 3.5, *paav kilo* = 250 g, *peti* = 24 bottles. |
| **Accents** | Item names are matched by sound and spelling against aliases (*panir*, *pyaj*, *kanda*). A word the user corrects once is learned as a new alias. |
| **Noise** | Push-to-talk, plus a raw level meter that shows a **Noisy** badge. Below 0.6 overall confidence, the app asks the user to repeat or type. A number below 0.75 confidence is never auto-filled. Sound-alike numbers (*teen/tees*, *saat/saath*, *pachaas/pachpan*) and disagreeing n-best alternatives become a two-button choice. |
| **Misheard input** | A read-back before every save. A spoken correction (*"nahi, 600 tha"*) or a tap on a chip fixes it. Unusual quantities (more than 3× the daily average) and duplicates within 2 minutes are flagged. Undo within 5 minutes adds a reversal entry; nothing is deleted. |
| **Whispers** | A low-level input is flagged as **Whisper**. The reply is on screen with a vibration, never aloud, and a tap is required to confirm. |
| **Safety** | Per-person PIN login, and role permissions plus outlet scope enforced on the server. Money always needs a tap. Cashier expenses over ₹2,000 go to the manager. Requests are idempotent. Stock and audit logs are append-only. |

## What it depends on

- **Speech to text**: the browser Web Speech API (Chrome/Edge, `hi-IN` / `en-IN`, 5 alternatives).
  It is free, needs no key, and is replaceable: the server takes any transcript plus confidence and
  alternatives, so a cloud speech provider can be added behind the same API.
- **Spoken replies**: browser speech synthesis. Replies come in English, Hinglish (for the screen)
  and Devanagari (for the Hindi voice).
- **Understanding**: our own rule-based Hinglish parser (`server/nlu/`), which runs with no
  external service.
- **Optional AI fallback**: with `ANTHROPIC_API_KEY` set, sentences the rules can't place go to
  Claude (`claude-opus-5-5`, structured JSON output, server-side refusal fallback). The result is
  checked by the same server rules. Without a key, the UI shows *"AI fallback: key not set"*. If the
  AI is down or too costly, the core flows keep working on the rules.

## Develop

```bash
npm install
npm test          # 45 tests: numbers, transliteration, parser, end-to-end flows, review regressions
npm run dev       # http://localhost:3000, restarts on change
```

```
server/
  nlu/            translit.js (Devanagari → Roman), numbers.js (Hindi numbers), lexicon.js, match.js, parse.js
  actions.js      command lifecycle: validate → read back → confirm → save → undo; approvals; cash count
  replies.js      every reply in English / Hinglish / Devanagari
  metrics.js      dashboard and spoken-answer aggregates
  catalogue.js    demo restaurant, staff, permissions, items, menu
  seed.js         deterministic 14-day demo history
  llm.js          optional Claude fallback
public/           index.html, app.js (UI), voice.js (speech in/out + level meter), styles.css
test/             node:test suites
```

## Limits of this prototype

- No real POS integration yet; the "connect to your existing POS" path is the next step.
- Data lives in memory and resets on restart or with **Reset demo**.
- Browser speech recognition quality varies by device and needs an internet connection in Chrome.
- Only Hindi, English and Hinglish are supported, plus a few Kannada and Marathi item words.

MIT licensed.
