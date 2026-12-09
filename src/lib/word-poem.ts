// Word poem engine: a cheap listener, then a poet that never sees the word.
// See ./prompts/word-poem.ts for the prompts and why.
import Anthropic from "@anthropic-ai/sdk";
import { LISTENER_PROMPT, PLACES, POET_PROMPT, WORD_POEM_VERSION } from "./prompts/word-poem";
import { CRISIS_NOTE } from "./prompts/haiku-turn-draft";

export const LISTENER_MODEL = "claude-haiku-5-5";
export const POET_MODEL = "claude-opus-5-5";
export const WORD_POEM_LABEL = `${WORD_POEM_VERSION}, ${LISTENER_MODEL} listens, ${POET_MODEL} writes`;

export type WordPoemResult =
  | { ok: true; poem: string; crisis: boolean; brief: { underneath?: string; tone?: string; place?: string } }
  | { ok: false; error: string };

async function ask(client: Anthropic, model: string, system: string, content: string): Promise<string> {
  const response = await client.beta.messages.create({
    model,
    max_tokens: 8000,
    output_config: { effort: "low" },
    // Haiku has no server-side refusal fallback; Opus does.
    ...(model.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    system,
    messages: [{ role: "user", content }],
  });
  if (response.stop_reason === "refusal") throw new Error("refusal");
  return response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
}

export async function writeWordPoem(input: { word: string; recent?: string[]; apiKey?: string }): Promise<WordPoemResult> {
  const word = input.word.trim();
  if (!word) return { ok: false, error: "The entry is empty." };
  const client = new Anthropic({ apiKey: input.apiKey ?? process.env.JOURNAL_ANTHROPIC_KEY ?? process.env.ANTHROPIC_API_KEY });
  try {
    // Step 1: the word stops here.
    const heard = await ask(client, LISTENER_MODEL, LISTENER_PROMPT, word);
    if (/crisis:\s*yes/i.test(heard)) return { ok: true, poem: CRISIS_NOTE, crisis: true, brief: {} };
    const underneath = heard.match(/underneath:\s*(.+)/i)?.[1].trim();
    if (!underneath) return { ok: false, error: "The listener did not answer in the expected shape." };
    const tone = /tone:\s*playful/i.test(heard) ? "playful" : "gentle";

    // Step 2: the poet never sees the word.
    // Three random places, and the poet picks the one that fits: fresh, but no forced fits.
    const pool = [...PLACES];
    const places = Array.from({ length: 3 }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    const place = places.join("; ");
    const recent = (input.recent ?? []).slice(0, 30);
    const content =
      `underneath: ${underneath}\ntone: ${tone}\nwhere it happens, whichever of these fits best: ${place}\n\nRecent poems:\n` +
      (recent.length ? recent.map((p) => "- " + p.replace(/\s*\n\s*/g, " / ")).join("\n") : "(none yet)");
    const lines = (await ask(client, POET_MODEL, POET_PROMPT, content))
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 3) return { ok: false, error: "The poet did not write three lines." };
    return { ok: true, poem: lines.slice(-3).join("\n"), crisis: false, brief: { underneath, tone, place } };
  } catch (error) {
    if (error instanceof Error && error.message === "refusal") return { ok: false, error: "No poem could be written for this word." };
    if (error instanceof Anthropic.AuthenticationError) return { ok: false, error: "No working Anthropic API key." };
    if (error instanceof Anthropic.RateLimitError) return { ok: false, error: "Rate limited. Try again in a moment." };
    if (error instanceof Anthropic.APIError) return { ok: false, error: `API error ${error.status}: ${error.message}` };
    return { ok: false, error: String((error as Error)?.message ?? error) };
  }
}
