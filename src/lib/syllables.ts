import { dictionary } from "cmu-pronouncing-dictionary";

// Syllables = vowel phonemes (they end in a stress digit) in the CMU entry.
// CMU is the authority. Unknown words fall back to a vowel cluster heuristic.
// Known wobble: words like "fire" or "hour" can be said in one or two beats,
// CMU says two. We follow CMU so the gate is deterministic.

function heuristic(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function wordSyllables(word: string): number {
  const w = word.toLowerCase().replace(/^'+|'+$/g, "");
  const pron = dictionary[w];
  if (pron) return pron.split(" ").filter((p) => /\d$/.test(p)).length;
  return heuristic(w);
}

export function words(line: string): string[] {
  // Keep apostrophes inside words, split hyphenated compounds into parts.
  return line.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
}

export function lineSyllables(line: string): number {
  return words(line).reduce((n, w) => n + wordSyllables(w), 0);
}
