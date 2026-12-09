import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { lineSyllables, words } from "./syllables";
import {
  HAIKU_ANALYST_PROMPT,
  HAIKU_CRITIC_PROMPT,
  HAIKU_POET_PROMPT,
  HAIKU_PROMPT_VERSION,
  HAIKU_RETRY_HINT,
} from "./prompts/haiku";
import {
  ANALYST_ANCHOR_ADDITION,
  ANCHORS,
  HAIKU_ANCHOR_PROMPT_VERSION,
  HOPE_CLICHE_PHRASES,
  HOPE_CLICHES,
  POET_ANCHOR_ADDITION,
} from "./prompts/haiku-anchor-draft";
import {
  ANALYST_MESSAGE_ADDITION,
  HAIKU_MESSAGE_PROMPT_VERSION,
  POET_MESSAGE_ADDITION,
} from "./prompts/haiku-message-draft";
import {
  ANALYST_TURN_ADDITION,
  CRISIS_NOTE,
  FORMS,
  SENRYU_CRITIC_PROMPT,
  HAIKU_TURN_PROMPT_VERSION,
  MODES,
  POET_TURN_ADDITION,
  SETTINGS,
} from "./prompts/haiku-turn-draft";

// One model for the analyst and the poet. Start cheapest, move up only if the cards get worse:
// "claude-haiku-5-5" -> "claude-sonnet-5-5" -> "claude-opus-5-5".
export const MODEL = (typeof process !== "undefined" && process.env?.HAIKU_ENGINE_MODEL) || "claude-haiku-5-5"; // override only for tests
const ANALYST_MODEL = MODEL;
const POET_MODEL = MODEL;
// Haiku has no server-side refusal fallback; Sonnet and Opus do.
const fallback = (model: string) =>
  model.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
const CRITIC_MODEL = "claude-haiku-5-5"; // blueprint: "a fast critic model"

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic({ apiKey: process.env.JOURNAL_ANTHROPIC_KEY ?? process.env.ANTHROPIC_API_KEY }));

// ---- Stage 1: Silent Profile (shape from the blueprint) ----
export const SilentProfile = z.object({
  core_drivers: z.array(z.string()),
  taste_vector: z.object({
    saved_domains: z.array(z.string()),
    discarded_domains: z.array(z.string()),
    structural_preference: z.string(),
  }),
  milestone_count: z.number(),
});
export type SilentProfile = z.infer<typeof SilentProfile>;

export const EMPTY_PROFILE: SilentProfile = {
  core_drivers: [],
  taste_vector: { saved_domains: [], discarded_domains: [], structural_preference: "two_image_cut" },
  milestone_count: 0,
};

// ---- Stage 2: Blind Brief (shape from the blueprint) ----
const Brief = z.object({
  core_tension: z.string(),
  sensory_palette: z.array(z.string()),
  hard_exclusions: z.array(z.string()),
  banned_abstract_words: z.array(z.string()),
});
// Experiment only (variant "anchor"): the same brief plus one anchor from the draft list.
const BriefAnchor = Brief.extend({ anchor: z.enum(ANCHORS) });
// Experiment only (variant "message"): the same brief plus the message for the poet.
const BriefMessage = Brief.extend({ message: z.string() });
// Experiment only (variant "turn"): crisis flag, mode, and seen/turn for the poet.
const BriefTurn = Brief.extend({ crisis: z.boolean(), form: z.enum(FORMS), mode: z.enum(MODES), seen: z.string(), turn: z.string() });
export type Brief = z.infer<typeof Brief> & {
  anchor?: (typeof ANCHORS)[number];
  message?: string;
  crisis?: boolean;
  form?: (typeof FORMS)[number];
  mode?: (typeof MODES)[number];
  seen?: string;
  turn?: string;
  setting?: string;
};
export type Variant = "anchor" | "message" | "turn";

const ANALYST_ADDITION: Record<Variant, string> = {
  anchor: ANALYST_ANCHOR_ADDITION,
  message: ANALYST_MESSAGE_ADDITION,
  turn: ANALYST_TURN_ADDITION,
};
const POET_ADDITION: Record<Variant, string> = {
  anchor: POET_ANCHOR_ADDITION,
  message: POET_MESSAGE_ADDITION,
  turn: POET_TURN_ADDITION,
};
const BRIEF_SCHEMA = { anchor: BriefAnchor, message: BriefMessage, turn: BriefTurn };
const VERSION: Record<Variant, string> = {
  anchor: HAIKU_ANCHOR_PROMPT_VERSION,
  message: HAIKU_MESSAGE_PROMPT_VERSION,
  turn: HAIKU_TURN_PROMPT_VERSION,
};

// The blueprint's banned_abstract_words, always enforced on top of the analyst's list.
const BASE_BANNED = [
  "authentic", "truth", "fear", "hope", "peace", "soul", "heart",
  "shadow", "whisper", "journey", "healing", "silence", "mask",
];

const STOPWORDS = new Set(["a", "an", "the", "of", "and", "or", "to", "in", "on", "at", "my", "her", "his", "their"]);

export type Candidate = { lines: [string, string, string]; text: string };

function text(response: Anthropic.Beta.BetaMessage) {
  if (response.stop_reason === "refusal") throw new Error("refusal");
  return response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
}

async function analyze(entry: string, profile: SilentProfile, variant?: Variant, setting?: string): Promise<Brief> {
  const input = { silent_profile: profile, journal_entry: entry, ...(setting ? { today_setting: setting } : {}) };
  const response = await getClient().beta.messages.parse({
    model: ANALYST_MODEL,
    max_tokens: 16000,
    ...fallback(ANALYST_MODEL),
    system: variant ? HAIKU_ANALYST_PROMPT + ANALYST_ADDITION[variant] : HAIKU_ANALYST_PROMPT,
    output_config: { format: betaZodOutputFormat(variant ? BRIEF_SCHEMA[variant] : Brief) },
    messages: [{ role: "user", content: JSON.stringify(input, null, 2) }],
  });
  if (response.stop_reason === "refusal") throw new Error("refusal");
  if (!response.parsed_output) throw new Error("The analyst did not return a valid brief.");
  return setting ? { ...response.parsed_output, setting } : response.parsed_output;
}

async function compose(brief: Brief, retry: boolean, variant?: Variant, word?: string): Promise<string> {
  // Variant "message": the poet sees only the message, palette and banned words.
  // Variant "turn": the word itself, form, mode, seen, turn, palette, and only the base banned words
  // (the analyst's own list can name the tension; the compiler still enforces it).
  const forPoet =
    variant === "message"
      ? { message: brief.message, sensory_palette: brief.sensory_palette, banned_abstract_words: brief.banned_abstract_words }
      : variant === "turn"
        ? { word, form: brief.form, mode: brief.mode, seen: brief.seen, turn: brief.turn, sensory_palette: brief.sensory_palette, banned_abstract_words: BASE_BANNED }
        : brief;
  const content = JSON.stringify(forPoet, null, 2) + (retry ? `\n\n${HAIKU_RETRY_HINT}` : "");
  const response = await getClient().beta.messages.create({
    model: POET_MODEL,
    max_tokens: 16000,
    ...fallback(POET_MODEL),
    system: variant ? HAIKU_POET_PROMPT + POET_ADDITION[variant] : HAIKU_POET_PROMPT,
    messages: [{ role: "user", content }],
  });
  return text(response);
}

export function parseCandidates(raw: string): string[][] {
  return raw
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .split("\n")
        // Drop number labels on their own line, plain or markdown ("1.", "**1**", "**1.**").
        .filter((l) => !/^[\s*_#]*\d+[.)]?[\s*_]*$/.test(l))
        .map((l) => l.replace(/^\s*(?:\d+[.)]\s*)/, "").trim())
        .filter(Boolean),
    )
    .filter((lines) => lines.length > 0);
}

// ---- Stage 3 compiler: deterministic gates, no LLM ----
export function compile(
  blocks: string[][],
  brief: Pick<Brief, "hard_exclusions" | "banned_abstract_words">,
  extra: { words: string[]; phrases: string[] } = { words: [], phrases: [] },
) {
  const banned = new Set(
    [...BASE_BANNED, ...brief.banned_abstract_words, ...brief.hard_exclusions, ...extra.words]
      .flatMap((w) => words(w))
      .filter((w) => !STOPWORDS.has(w)),
  );
  const pass: Candidate[] = [];
  const rejected: { text: string; reason: string }[] = [];
  for (const b of blocks) {
    const t = b.join("\n");
    // Structural check: exactly 3 lines.
    if (b.length !== 3) {
      rejected.push({ text: t, reason: `${b.length} lines` });
      continue;
    }
    // Banned token gate.
    const joined = words(b.join(" ")).join(" ");
    const hit = [
      ...b.flatMap((l) => words(l).filter((w) => banned.has(w))),
      ...extra.phrases.filter((p) => ` ${joined} `.includes(` ${p} `)),
    ];
    if (hit.length) {
      rejected.push({ text: t, reason: `banned: ${hit.join(", ")}` });
      continue;
    }
    // Syllable gate: strictly 5-7-5.
    const counts = b.map(lineSyllables);
    if (counts[0] !== 5 || counts[1] !== 7 || counts[2] !== 5) {
      rejected.push({ text: t, reason: `syllables ${counts.join("-")}` });
      continue;
    }
    // Structural check: a natural cut (—, comma or colon) between line 2 and line 3.
    if (!/[—–\-,:;]\s*$/.test(b[1]) && !/^\s*[—–]/.test(b[2])) {
      rejected.push({ text: t, reason: "no cut between line 2 and 3" });
      continue;
    }
    pass.push({ lines: [b[0], b[1], b[2]], text: t });
  }
  return { pass, rejected };
}

// ---- Stage 4: critic & taste reranker ----
async function critique(brief: Brief, profile: SilentProfile, candidates: Candidate[], word?: string): Promise<Candidate> {
  if (candidates.length === 1) return candidates[0];
  // Variant "turn": a senryu goes to its own critic, which also sees the word.
  const senryu = brief.form === "senryu";
  const list = candidates.map((c, i) => `${i + 1}.\n${c.text}`).join("\n\n");
  const content = `${JSON.stringify(
    {
      ...(senryu ? { word } : {}),
      sensory_palette: brief.sensory_palette,
      saved_domains: profile.taste_vector.saved_domains,
      discarded_domains: profile.taste_vector.discarded_domains,
    },
    null,
    2,
  )}\n\nCandidates:\n\n${list}`;
  const response = await getClient().beta.messages.create({
    model: CRITIC_MODEL,
    max_tokens: 4000,
    system: senryu ? SENRYU_CRITIC_PROMPT : HAIKU_CRITIC_PROMPT,
    messages: [{ role: "user", content }],
  });
  const n = parseInt(text(response).match(/\d+/)?.[0] ?? "1", 10);
  return candidates[n - 1] ?? candidates[0];
}

export type HaikuResult =
  | { ok: true; letter: string; promptVersion: string; brief: Brief; survivors: number; crisis?: true }
  | { ok: false; error: string; status: number; brief?: Brief };

export async function writeHaiku(input: {
  entry: string;
  profile?: SilentProfile;
  variant?: Variant;
  setting?: string;
}): Promise<HaikuResult> {
  const entry = input.entry.trim();
  if (!entry) return { ok: false, error: "The entry is empty.", status: 400 };
  const profile = input.profile ?? EMPTY_PROFILE;

  try {
    // Stage 2: the raw entry stops here.
    const { variant } = input;
    // Variant "turn": code picks the setting the palette comes from.
    const setting =
      variant === "turn" ? (input.setting ?? SETTINGS[Math.floor(Math.random() * SETTINGS.length)]) : undefined;
    const brief = await analyze(entry, profile, variant, setting);
    // Variant "turn": a crisis entry gets a plain note instead of a haiku.
    if (variant === "turn" && brief.crisis) {
      return { ok: true, letter: CRISIS_NOTE, promptVersion: VERSION[variant], brief, survivors: 0, crisis: true };
    }
    const extra = variant === "anchor" ? { words: HOPE_CLICHES, phrases: HOPE_CLICHE_PHRASES } : undefined;

    // Stage 3: over generate, then compile. One retry with syllable hints.
    // Variant "turn": the poet sees the word, so the entry's own nouns are no longer banned.
    const gate = variant === "turn" ? { ...brief, hard_exclusions: [] } : brief;
    const word = variant === "turn" ? entry : undefined;
    let { pass } = compile(parseCandidates(await compose(brief, false, variant, word)), gate, extra);
    if (pass.length === 0) ({ pass } = compile(parseCandidates(await compose(brief, true, variant, word)), gate, extra));
    if (pass.length === 0) {
      return { ok: false, error: "No haiku passed the 5-7-5 compiler, even after a retry.", status: 502 };
    }

    // Stage 4.
    const winner = await critique(brief, profile, pass, word);
    const promptVersion = variant ? VERSION[variant] : HAIKU_PROMPT_VERSION;
    return { ok: true, letter: winner.text, promptVersion, brief, survivors: pass.length };
  } catch (error) {
    if (error instanceof Error && error.message === "refusal") {
      return { ok: false, error: "No haiku could be written for this entry.", status: 422 };
    }
    if (error instanceof Anthropic.AuthenticationError) {
      return { ok: false, error: "No working Anthropic API key. Set JOURNAL_ANTHROPIC_KEY or ANTHROPIC_API_KEY.", status: 500 };
    }
    if (error instanceof Anthropic.RateLimitError) {
      return { ok: false, error: "Rate limited. Try again in a moment.", status: 429 };
    }
    if (error instanceof Anthropic.APIError) {
      return { ok: false, error: `API error ${error.status}: ${error.message}`, status: 502 };
    }
    if (error instanceof Error && /api key|apiKey|authToken/i.test(error.message)) {
      return { ok: false, error: "No Anthropic API key found. Set JOURNAL_ANTHROPIC_KEY or ANTHROPIC_API_KEY.", status: 500 };
    }
    throw error;
  }
}
