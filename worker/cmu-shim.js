// Stands in for "cmu-pronouncing-dictionary" inside the Worker, where the full
// dictionary (3.5 MB) is too big. syl.json holds only the words whose CMU syllable
// count differs from the vowel heuristic in src/lib/syllables.ts, so counts match
// the full dictionary exactly: an exception returns a fake pronunciation with that
// many vowel phonemes; every other word falls through to the same heuristic.
import groups from "./syl.json";

const counts = new Map();
for (const [n, words] of Object.entries(groups)) for (const w of words.split(" ")) counts.set(w, Number(n));

export const dictionary = new Proxy(
  {},
  { get: (_, w) => (typeof w === "string" && counts.has(w) ? Array(counts.get(w)).fill("AH0").join(" ") : undefined) },
);
