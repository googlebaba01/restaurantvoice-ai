# restaurantvoice-ai

Part of the **WisperFlow** workspace.

> Workspace context lives in the workspace root `AGENTS.md` and the workspace `Docs/` catalog.
> This file is a lean bootstrap with a **16,384-byte hard budget**: pointers, commands, and binding
> invariants only. No dated shipped-work narrative or latest-status lines.

## What this repository does

RestaurantVoice AI is a voice-first prototype for Indian restaurants. Staff record stock, expenses
and table orders, and ask for sales and cash figures, in Hindi, English or Hinglish. A rule-based
Hinglish parser proposes an action; the server validates it; the user confirms it; only then is it
saved. Built for the Build for Bharat hackathon. User-facing overview: `README.md`.

## Branching & deploys

- `main` is the working branch: branch → PR → squash merge into `main`; direct pushes to `main`
  stay forbidden.
- Judges start the app from `main` with `docker compose up --build`. It must start with no `.env`
  file and no keys, and serve the app on port 3000.
- There is no deploy pipeline yet. Any hosted live link is set up manually and needs the owner's
  approval.

## Key commands

```bash
npm install          # deps (express, @anthropic-ai/sdk)
npm test             # node:test, 22 tests
npm run dev          # http://localhost:3000 with --watch
docker compose up --build   # what judges run
```

## Stack

Node 20+ (container: node:22-alpine), Express 5, vanilla ES modules in `public/` (no build step),
the browser Web Speech API for speech in and out, and an optional `@anthropic-ai/sdk` fallback.

## Binding invariants and traps

- **The AI and the parser only propose.** Every save goes through `server/actions.js` checks:
  permissions, outlet scope, catalogue and units, stock, duplicates, unusual quantity, approval
  limit. Never write records from parser or LLM output directly.
- **Money, whispered and low-confidence entries need a tap.** A voice "haan" must not save them
  (`requiresTap`).
- **Numbers below 0.75 field confidence are never auto-filled.** Sound-alike numbers
  (`server/nlu/numbers.js` `CONFUSABLE`) become a choice.
- **Hindi number and unit parsing stays deterministic** (`numbers.js`, `lexicon.js`). Don't route
  numbers through the LLM.
- **The app must start without keys.** `llm.js` is the only file that touches an API key. With no
  key it reports "key not set" and the rest works.
- **Records are append-only.** Undo adds a reversal entry; nothing is deleted.
- Every reply in `server/replies.js` needs all three forms: `en`, `hi` (Roman Hinglish) and `deva`
  (Devanagari for the hi-IN voice).
- Words in the `server/nlu/numbers.js` tables must not collide after `numKey`: the module throws
  at load if two words map to different values.

## Docs

`README.md` covers running the app, the demo logins, the tour, and how it handles noise, accents,
mixed language, misheard input and whispers. Pending work is tracked in the workspace open tracker,
not here.
