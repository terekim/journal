import Anthropic from "@anthropic-ai/sdk";
import { lineSyllables, words } from "./syllables";
import type { LetterResult, ThreadTurn } from "./letter";
import { HAIKU_PROMPT_VERSION, HAIKU_POET_PROMPT, HAIKU_PICKER_PROMPT } from "./prompts/haiku";

const MODEL = "claude-opus-5-5";

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

// Words that make a haiku read like a greeting card. Rejected in code, not by asking nicely.
const BANNED = new Set([
  "authentic", "truth", "fear", "hope", "peace", "soul", "heart", "shadow", "shadows",
  "whisper", "whispers", "journey", "healing", "silence", "mask", "dreams", "dream",
  "love", "forever", "eternal", "destiny", "tears", "broken", "wounds", "grace",
]);

export type Candidate = { lines: [string, string, string]; text: string };

function parse(raw: string): string[][] {
  return raw
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .split("\n")
        .map((l) => l.replace(/^\s*(?:\d+[.)]\s*)/, "").trim())
        .filter(Boolean),
    )
    .filter((lines) => lines.length === 3);
}

export function gate(blocks: string[][]): { pass: Candidate[]; rejected: number } {
  const pass: Candidate[] = [];
  for (const b of blocks) {
    const [a, m, c] = b;
    const counts = [lineSyllables(a), lineSyllables(m), lineSyllables(c)];
    if (counts[0] !== 5 || counts[1] !== 7 || counts[2] !== 5) continue;
    if (b.some((l) => words(l).some((w) => BANNED.has(w)))) continue;
    pass.push({ lines: [a, m, c], text: b.join("\n") });
  }
  return { pass, rejected: blocks.length - pass.length };
}

function transcript(entry: string, thread: ThreadTurn[]) {
  const parts = [`<entry>\n${entry}\n</entry>`];
  for (const t of thread) {
    parts.push(
      t.role === "letter" ? `<your_haiku>\n${t.text}\n</your_haiku>` : `<their_reply>\n${t.text}\n</their_reply>`,
    );
  }
  return parts.join("\n\n");
}

async function generate(content: string, hint: string): Promise<string> {
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "high" },
    system: HAIKU_POET_PROMPT,
    messages: [{ role: "user", content: content + hint }],
  });
  if (response.stop_reason === "refusal") throw new Error("refusal");
  return response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
}

async function pick(content: string, candidates: Candidate[]): Promise<Candidate> {
  if (candidates.length === 1) return candidates[0];
  const list = candidates.map((c, i) => `${i + 1}.\n${c.text}`).join("\n\n");
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium" },
    system: HAIKU_PICKER_PROMPT,
    messages: [{ role: "user", content: `${content}\n\n<candidates>\n${list}\n</candidates>` }],
  });
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const n = parseInt(text.match(/\d+/)?.[0] ?? "1", 10);
  return candidates[n - 1] ?? candidates[0];
}

export async function writeHaiku(input: {
  entry: string;
  thread?: ThreadTurn[];
}): Promise<LetterResult> {
  const entry = input.entry.trim();
  if (!entry) return { ok: false, error: "The entry is empty.", status: 400 };
  const content = transcript(entry, input.thread ?? []);

  try {
    // Over generate, filter in code, retry once with explicit counting help.
    let raw = await generate(content, "");
    let { pass } = gate(parse(raw));
    if (pass.length === 0) {
      raw = await generate(
        content,
        "\n\nYour last batch failed the syllable count. Count every line aloud, one beat per syllable. Lines must be exactly 5, 7 and 5.",
      );
      ({ pass } = gate(parse(raw)));
    }
    if (pass.length === 0) {
      return { ok: false, error: "No haiku passed the 5 7 5 check. Try again.", status: 502 };
    }
    const winner = await pick(content, pass);
    return { ok: true, letter: winner.text, promptVersion: HAIKU_PROMPT_VERSION };
  } catch (error) {
    if (error instanceof Error && error.message === "refusal") {
      return { ok: false, error: "No haiku could be written for this entry.", status: 422 };
    }
    if (error instanceof Anthropic.AuthenticationError) {
      return { ok: false, error: "No working Anthropic API key. Set ANTHROPIC_API_KEY.", status: 500 };
    }
    if (error instanceof Anthropic.RateLimitError) {
      return { ok: false, error: "Rate limited. Try again in a moment.", status: 429 };
    }
    if (error instanceof Anthropic.APIError) {
      return { ok: false, error: `API error ${error.status}: ${error.message}`, status: 502 };
    }
    if (error instanceof Error && /api key|apiKey|authToken/i.test(error.message)) {
      return { ok: false, error: "No Anthropic API key found. Set ANTHROPIC_API_KEY.", status: 500 };
    }
    throw error;
  }
}
