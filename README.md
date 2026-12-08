# A journal that writes back

Write tonight. Wake up understanding yourself a little better.

## Status

**Letter lab** (`/lab`): write an entry, get a letter back, keep it or mark it "not one I'd keep" with a note. Kept letters live in your browser and can be exported as JSON for tuning the voice.

Each entry can get a **letter** or a **haiku** (toggle on the entry screen), so we can test which one resonates. Haikus are over generated (12 candidates), then filtered in code: exactly 5 7 5 using the CMU Pronouncing Dictionary (public domain, via `cmu-pronouncing-dictionary`) and a banned word list, then one is picked. Voices live in `src/lib/prompts/`.

The letter voice lives in `src/lib/prompts/letter.ts`. It is the product, so iterate there first and bump `LETTER_PROMPT_VERSION` on every change.

## Run locally

```bash
npm install
export ANTHROPIC_API_KEY=...   # from console.anthropic.com
npm run dev
```

Then open http://localhost:3000/lab.

## Planned stack

Next.js (web, later wrapped for Mac), Supabase for accounts and storage, Claude for letters, an overnight job that writes letters for the morning.
