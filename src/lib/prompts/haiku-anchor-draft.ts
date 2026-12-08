// DRAFT, written by Claude on 2026-12-08 for Terence to edit. Not tested, not his.
// Experiment only: these lines are APPENDED to his tested prompts in
// prompts/haiku.ts, which stay word for word. Off by default; the app does not use it.
//
// Idea: the poem should not only mirror the entry's mood. The analyst picks one
// anchor (a shift in perspective), and the turn after the cut moves toward it,
// shown through an image, never stated. Evidence, not promise.

export const HAIKU_ANCHOR_PROMPT_VERSION = "blind-v1+anchor-draft1";

export const ANCHORS = [
  "rest_is_part_of_it",
  "it_turns",
  "a_small_light_stays",
  "not_alone",
  "what_is_lost_is_carried",
  "already_enough",
  "a_door_opens",
  "stay_in_this",
] as const;

// Appended to HAIKU_ANALYST_PROMPT.
export const ANALYST_ANCHOR_ADDITION = `
 * Choose one anchor: the single shift in perspective the poem should offer this person. Pick it from this list:
   - rest_is_part_of_it: rest as part of a cycle (fallow field, low tide, winter)
   - it_turns: things change (weather clearing, a season changing)
   - a_small_light_stays: something small still holds (one lit window, an ember)
   - not_alone: company nearby (a second cup, another set of footprints)
   - what_is_lost_is_carried: what is gone is still kept (something worn smooth, still in hand)
   - already_enough: something is complete as it is (a full bowl, a finished row)
   - a_door_opens: a beginning (thaw, first green, an opened latch)
   - stay_in_this: a moment worth staying in (warm stone, slow light)
 * Choose sensory_palette materials that can carry the anchor, not only the mood of the entry.`;

// Appended to HAIKU_POET_PROMPT.
export const POET_ANCHOR_ADDITION = `
 * The image after the cut turns toward the anchor. Show it only through a physical thing already present in the scene: evidence, not promise. Nothing arriving later.
 * Keep the turn small: one ember, not a dawn; one green shoot, not a field in bloom.
 * Never name the anchor or any feeling.`;

// Enforced in code by the compiler, like the banned word list.
export const HOPE_CLICHES = [
  "sunrise", "sunrises", "rainbow", "rainbows", "blossom", "blossoms", "blossoming",
  "bloom", "blooms", "blooming", "phoenix", "butterfly", "butterflies",
];
// Phrase checked as a whole, not word by word.
export const HOPE_CLICHE_PHRASES = ["light at the end"];
