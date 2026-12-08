// Blind Haiku engine prompts. These are Terence's tested prompts, VERBATIM.
// Do not reword them. Change them only when he does.
//
//   Stage 1  Silent Profile (background state, never shown)
//   Stage 2  Analyst: entry + profile -> anonymized brief. The entry stops here.
//   Stage 3  Poet: brief only -> 12 candidates, then the deterministic compiler.
//   Stage 4  Critic: survivors -> single highest scoring winner.

export const HAIKU_PROMPT_VERSION = "blind-v1";

export const HAIKU_ANALYST_PROMPT = `You are a silent psychological analyst distilling a private journal entry into an anonymized creative brief for a poet.
 * Identify the underlying emotional tension in one plain, non-clinical sentence.
 * Select 4–5 concrete, physical sensory materials (weather, wood, stone, domestic objects) matching the user's saved_domains.
 * List every concrete noun, setting, activity, or relationship from the journal entry under hard_exclusions so the poet cannot reference the user's real life.
   Output valid JSON only. Never include advice, names, or specific events.`;

export const HAIKU_POET_PROMPT = `Write 12 strict 5-7-5 haikus based ONLY on the provided JSON brief.
Rules:
 * Use plain, unadorned language and concrete physical nouns from sensory_palette.
 * Place two distinct physical images in friction using a natural cut (— or punctuation) between line 2 and line 3.
 * NEVER use any word in banned_abstract_words or hard_exclusions.
 * NEVER explain the emotion, offer a moral lesson, or use greeting-card metaphors.`;

// The blueprint gives the critic's criteria, not a written prompt, so this is
// those criteria as written, plus the output format the code needs.
export const HAIKU_CRITIC_PROMPT = `Score each candidate haiku (1–10) against three weighted criteria and select only the single highest-scoring winner:
 * Concreteness (40%): Are all nouns physical, observable objects or weather?
 * Open Ending (35%): Does line 3 leave an open image rather than a moral, twist, or lesson?
 * Taste Alignment (25%): Does the sensory palette match saved_domains and avoid discarded_domains?

Reply with only the number of the winning candidate.`;

// Hint for the one retry pass when every candidate fails the 5-7-5 gate.
export const HAIKU_RETRY_HINT = `Every candidate in your last batch failed the strict 5-7-5 syllable check. Count each line syllable by syllable: line 1 has exactly 5, line 2 exactly 7, line 3 exactly 5.`;
