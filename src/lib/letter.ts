import Anthropic from "@anthropic-ai/sdk";
import { LETTER_PROMPT_VERSION, LETTER_SYSTEM_PROMPT } from "./prompts/letter";

export const LETTER_MODEL = "claude-opus-5-5";

export type LetterResult =
  | { ok: true; letter: string; promptVersion: string }
  | { ok: false; error: string; status: number };

let client: Anthropic | null = null;
function getClient() {
  client ??= new Anthropic();
  return client;
}

export async function writeLetter(input: {
  entry: string;
  name?: string;
  writtenAt?: string;
}): Promise<LetterResult> {
  const entry = input.entry.trim();
  if (!entry) return { ok: false, error: "The entry is empty.", status: 400 };

  const name = input.name?.trim();
  const header = [
    name ? `Their name: ${name}` : "Their name: not given",
    input.writtenAt ? `Written: ${input.writtenAt}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const response = await getClient().beta.messages.create({
      model: LETTER_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high" },
      system: LETTER_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `${header}\n\n<entry>\n${entry}\n</entry>`,
        },
      ],
    });

    if (response.stop_reason === "refusal") {
      return {
        ok: false,
        error: "No letter could be written for this entry.",
        status: 422,
      };
    }

    const letter = response.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("")
      .trim();

    if (!letter) return { ok: false, error: "The letter came back empty.", status: 502 };
    return { ok: true, letter, promptVersion: LETTER_PROMPT_VERSION };
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      return {
        ok: false,
        error: "No working Anthropic API key. Set ANTHROPIC_API_KEY.",
        status: 500,
      };
    }
    if (error instanceof Anthropic.RateLimitError) {
      return { ok: false, error: "Rate limited. Try again in a moment.", status: 429 };
    }
    if (error instanceof Anthropic.APIError) {
      return { ok: false, error: `API error ${error.status}: ${error.message}`, status: 502 };
    }
    if (error instanceof Error && /api key|apiKey|authToken/i.test(error.message)) {
      return {
        ok: false,
        error: "No Anthropic API key found. Set ANTHROPIC_API_KEY.",
        status: 500,
      };
    }
    throw error;
  }
}
