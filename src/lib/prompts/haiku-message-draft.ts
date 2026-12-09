// DRAFT, written by Claude on 2026-12-08 for Terence to edit. Not tested, not his.
// Experiment only (variant "message"): APPENDED to his tested prompts in
// prompts/haiku.ts, which stay word for word. Off by default; the app does not use it.
//
// Idea (Terence's): the brief was too close to the entry. The analyst still reads
// the entry and names the tension, but the tension stays internal. What reaches
// the poet is a message: what someone who loves this person would want them to
// know. The poet also no longer sees hard_exclusions; the compiler still
// enforces them in code.

export const HAIKU_MESSAGE_PROMPT_VERSION = "blind-v1+message-draft1";

// Appended to HAIKU_ANALYST_PROMPT.
export const ANALYST_MESSAGE_ADDITION = `
 * Then decide the message: what someone who loves this person would want them to know this morning. It is not a summary of the entry and it does not mirror the entry's mood. Write it as a few plain words (for example: "gratitude and beauty", "you are allowed to rest", "she is still with you", "it will turn"). Sometimes the message is simply beauty, with no comment on the entry at all.
 * Choose sensory_palette materials that carry the message, not the mood of the entry.
 * The poet will see only the message, the sensory_palette and banned_abstract_words. The core_tension and hard_exclusions stay private.`;

// Appended to HAIKU_POET_PROMPT.
export const POET_MESSAGE_ADDITION = `
 * The brief's message is what the reader should be left with. Carry it only through images; never state it.`;
