// DRAFT, written by Claude on 2026-12-08 for Terence to edit. Not tested, not his.
// Experiment only (variant "turn"): APPENDED to his tested prompts in
// prompts/haiku.ts, which stay word for word. Off by default; the app does not use it.
//
// Idea (Terence's): acknowledge, then turn. "I hear you, and you have the right
// to feel that way", then "here's another way to think about it". Not every day
// is comfort: good days get beauty or lightness, and now and then a haiku should
// leave the reader curious. The poet never sees the entry, the tension or the
// exclusions; the compiler still enforces them in code. A crisis entry gets no haiku.

// draft2: code picks today_setting (variety comes from code, not from bans),
// and a crisis entry gets CRISIS_NOTE instead of a haiku.
// draft3: beauty is rarer and must be one specific moment, not a stock view.
// draft4 (Terence, 2026-12-09): the entry is now a word or a phrase, and each card is
// a haiku (home: the world, the moment, quiet) or, when the word calls for it, a
// senryu (people and everyday habits, with a gentle wink). The word decides.
// draft5 (Terence, 2026-12-09): the poet now sees the word. The input is "nothing too
// personal", so the blindness that protected long entries is no longer needed.
export const HAIKU_TURN_PROMPT_VERSION = "blind-v1+turn-draft5";

export const FORMS = ["haiku", "senryu"] as const;

// draft5 (Terence's idea): senryu get their own critic; haiku keep his tested critic.
// DRAFT, written by Claude for Terence to edit. Same shape as his critic.
export const SENRYU_CRITIC_PROMPT = `Score each candidate senryu (1–10) against three weighted criteria and select only the single highest-scoring winner:
 * First read (40%): Is it understood instantly, by anyone, with no puzzle or riddle? If you have to think, it loses.
 * Recognition (35%): Would the person who wrote today's word smile and think "that's me"? One small, true, everyday human moment, with a gentle, warm wink in line 3. Never mean, never a moral or lesson.
 * Plainness (25%): Plain everyday words and concrete details, no greeting-card lines.

Reply with only the number of the winning candidate.`;

// Code picks one at random per card and passes it to the analyst as today_setting.
export const SETTINGS = [
  "a city street", "the sea or a harbor", "a bus or a train", "a park or a garden",
  "a market or a corner shop", "a forest or a mountain trail", "a home", "the sky and the weather",
  "a rooftop or a balcony", "a river or a lake", "a night street", "a beach",
] as const;

// Sent instead of a haiku when the analyst flags a crisis. Plain on purpose. DRAFT for Terence to word.
export const CRISIS_NOTE = `Last night's page was a heavy one, so no poem today. Just this: we're glad you wrote it down, and glad you're here.

If it still feels that heavy, you don't have to carry it alone. Call or text 988, any hour, or tell someone you trust.

If you're in danger right now, call 911.`;

export const MODES = ["comfort", "lightness", "beauty", "wonder"] as const;

// Appended to HAIKU_ANALYST_PROMPT.
export const ANALYST_TURN_ADDITION = `
 * First decide crisis: true if the entry mentions wanting to die, suicidal thoughts, self-harm, or not wanting to be alive, even in passing or in the past. A crisis entry gets no haiku.
 * Choose the form. The entry may be only a word or a short phrase.
   - haiku (the default): the world and the present moment, quiet and reflective.
   - senryu: when the word is about people, oneself, or the small absurdities of an ordinary day. Human habits seen with a gentle wink or irony, never mean.
 * Choose the mode of this morning's haiku:
   - comfort: a hard day. Acknowledge it, then turn.
   - lightness: an ordinary or tired day. Something small, easy, a little funny.
   - beauty: a good day, now and then (on other good days, lightness). No comment on the entry at all; the whole poem is one specific moment worth noticing, never a stock view.
   - wonder: any day, now and then. An image that leaves the reader curious, even a little puzzled.
   Not every hard day needs comfort; lightness or wonder can answer one too.
 * Write seen: how the day felt, in a few plain general words, with nothing from the entry itself (for example: "a heavy, slow day", "a day that went right").
 * Write turn: another way to see it, or what to keep from it, in a few plain words, the way someone who loves this person would say it (for example: "rest is part of the work", "it will not always feel like this", "this was a good one, keep it"). It does not mirror the entry's mood.
 * Choose sensory_palette materials. haiku: from today_setting, things anyone could see or hear there that can carry the turn. senryu: from the everyday situation in the word itself, ignoring today_setting.
 * The poet will see the word itself, plus form, mode, seen, turn and sensory_palette. The core_tension and hard_exclusions stay private.`;

// Appended to HAIKU_POET_PROMPT.
export const POET_TURN_ADDITION = `
 * mode says what kind of haiku this is. comfort and lightness: lines 1 and 2 quietly carry seen, and after the cut line 3 turns toward turn. beauty: the whole poem is one scene, with no turn. wonder: an image that leaves the reader curious.
 * word is what the reader wrote today: a word or a short phrase.
 * form says haiku or senryu. haiku: answer the word through the world and the present moment, quiet; it need not name the word, and it carries seen and turn only through images, never stating them. senryu: find the small human moment inside the word that anyone would recognize; a person may speak ("I", "my", "we"); line 3 lands a gentle, warm wink, never mean. A senryu must be understood on the first read, by anyone, with no puzzle. Both keep the 5-7-5 and the cut.`;
