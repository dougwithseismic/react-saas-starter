/**
 * The command bar's matching (PRD 139): every word typed must match a word
 * of the row's name, its other names or its place, at its start, inside it,
 * or with a slip or two ("cokie", "redirct"). Rows score by where their
 * words matched, their name counting most.
 */

/** Lower case, accents off, punctuation as spaces. */
function normalise(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function wordsOf(value: string): string[] {
  const text = normalise(value);
  return text ? text.split(" ") : [];
}

/** The slips a typed word may have: none when short, one, then two. */
function slipsFor(length: number) {
  return length < 4 ? 0 : length < 8 ? 1 : 2;
}

/**
 * Edits between a typed word and how a word starts (optimal string
 * alignment: a swapped pair of letters is one edit), or Infinity past `max`.
 */
function distance(typed: string, word: string, max: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (
    let length = Math.max(1, typed.length - max);
    length <= Math.min(word.length, typed.length + max);
    length++
  ) {
    const target = word.slice(0, length);
    const rows = typed.length + 1;
    const cols = target.length + 1;
    const d: number[][] = Array.from({ length: rows }, (_, i) =>
      Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
    );
    let over = false;
    for (let i = 1; i < rows && !over; i++) {
      let rowBest = Number.POSITIVE_INFINITY;
      for (let j = 1; j < cols; j++) {
        const cost = typed[i - 1] === target[j - 1] ? 0 : 1;
        const row = d[i] as number[];
        const above = d[i - 1] as number[];
        let value = Math.min(
          (above[j] as number) + 1,
          (row[j - 1] as number) + 1,
          (above[j - 1] as number) + cost,
        );
        if (
          i > 1 &&
          j > 1 &&
          typed[i - 1] === target[j - 2] &&
          typed[i - 2] === target[j - 1]
        )
          value = Math.min(
            value,
            ((d[i - 2] as number[])[j - 2] as number) + 1,
          );
        row[j] = value;
        rowBest = Math.min(rowBest, value);
      }
      // Every way through is already past the slips allowed.
      if (rowBest > max) over = true;
    }
    if (!over)
      best = Math.min(best, (d[rows - 1] as number[])[cols - 1] as number);
  }
  return best <= max ? best : Number.POSITIVE_INFINITY;
}

/**
 * Words repeat across rows ("site", "settings", "email"), so each typed
 * word is scored against each word once, while it's being typed.
 */
const seen = new Map<string, Map<string, number>>();

function wordScore(typed: string, word: string): number {
  let scores = seen.get(typed);
  if (!scores) {
    if (seen.size > 64) seen.clear();
    scores = new Map();
    seen.set(typed, scores);
  }
  let value = scores.get(word);
  if (value === undefined) {
    value = matchWord(typed, word);
    scores.set(word, value);
  }
  return value;
}

/** How well one typed word matches one word: 0 for no match, up to 1. */
function matchWord(typed: string, word: string): number {
  if (word === typed) return 1;
  if (word.startsWith(typed)) return 0.9;
  if (typed.length >= 3 && word.includes(typed)) return 0.6;
  const max = slipsFor(typed.length);
  if (!max) return 0;
  const slips = distance(typed, word, max);
  if (!Number.isFinite(slips)) return 0;
  return 0.55 - slips * 0.1;
}

/** What a row is matched on, already split into words. */
export type Searchable = {
  label: string[];
  /** Other names for it: synonyms, the old words people use. */
  words: string[];
  /** Where it is: its groups and page. */
  trail: string[];
};

export function searchable(entry: {
  label: string;
  words?: readonly string[];
  trail?: readonly string[];
}): Searchable {
  return {
    label: wordsOf(entry.label),
    words: (entry.words ?? []).flatMap(wordsOf),
    trail: (entry.trail ?? []).flatMap(wordsOf),
  };
}

const weights = { label: 1, words: 0.85, trail: 0.5 } as const;

/**
 * A row's score for what was typed, or 0 when any typed word doesn't match.
 * The whole name starting with what was typed scores highest of all.
 */
export function score(query: string, row: Searchable): number {
  return scoreTyped(wordsOf(query), row);
}

function scoreTyped(typed: string[], row: Searchable): number {
  if (!typed.length) return 0;
  let total = 0;
  for (const word of typed) {
    let best = 0;
    for (const field of ["label", "words", "trail"] as const) {
      for (const candidate of row[field]) {
        const value = wordScore(word, candidate) * weights[field];
        if (value > best) best = value;
      }
    }
    if (!best) return 0;
    total += best;
  }
  let result = total / typed.length;
  const label = row.label.join(" ");
  const phrase = typed.join(" ");
  if (label === phrase) result += 0.5;
  else if (label.startsWith(phrase)) result += 0.3;
  return result;
}

/** The rows that match with their scores, best first; ties keep their order. */
export function matches<T>(
  query: string,
  rows: readonly T[],
  of: (row: T) => Searchable,
) {
  const typed = wordsOf(query);
  return rows
    .map((row, index) => ({ row, index, value: scoreTyped(typed, of(row)) }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value || a.index - b.index);
}

/** The rows that match, best first; ties keep their order. */
export function rank<T>(
  query: string,
  rows: readonly T[],
  of: (row: T) => Searchable,
): T[] {
  return matches(query, rows, of).map((item) => item.row);
}
