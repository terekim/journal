# A journal that writes back

Write tonight. Wake up understanding yourself a little better.

## Status

**Letter lab** (`/lab`): write an entry, get a letter back, keep it or mark it "not one I'd keep" with a note. Kept letters live in your browser and can be exported as JSON for tuning the voice.

The voice lives in `src/lib/prompts/letter.ts`. It is the product, so iterate there first and bump `LETTER_PROMPT_VERSION` on every change.

## Run locally

```bash
npm install
export ANTHROPIC_API_KEY=...   # from console.anthropic.com
npm run dev
```

Then open http://localhost:3000/lab.

## Planned stack

Next.js (web, later wrapped for Mac), Supabase for accounts and storage, Claude for letters, an overnight job that writes letters for the morning.
