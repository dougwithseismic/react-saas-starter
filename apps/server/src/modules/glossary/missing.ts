/*
 * Terms the site uses but the glossary doesn't define (PRD 96), for the
 * find_missing_terms agent tool. A plain heuristic, no model: acronyms
 * ("MRR", "APIs"), runs of capitalised words ("Customer Lifetime Value")
 * and two- or three-word phrases ("sample size") that come up often enough,
 * stopwords trimmed, minus every name and alias the glossary already has.
 * Each comes back with how often and where it appears and a sentence that
 * uses it, so an agent can decide whether it's worth a definition.
 */
import { termKey } from "@repo/contracts";

export type MissingTermDocument = { path: string; title: string; text: string };

export type MissingTerm = {
  /** As the site writes it most often. */
  phrase: string;
  kind: "acronym" | "name" | "phrase";
  /** Mentions across every document. */
  count: number;
  /** Documents that mention it. */
  documents: number;
  /** The documents that mention it most, up to five. */
  foundIn: { path: string; title: string; count: number }[];
  /** A sentence that uses it. */
  example: string;
};

const stopwords = new Set(
  `a about above after again against all also am an and any are aren't as at be because been before being below between both but by can can't cannot could did didn't do does doesn't doing don't down during each either else even ever every few first for from further get gets getting got had has hasn't have haven't having he her here here's hers him his how how's however i i'm if in into is isn't it it's its itself just last later least less let let's like lot lots made make makes many may me might more most much must my need needs new next no nor not now of off often on once one only onto or other others our ours out over own per perhaps rather really same say says see seen several she should shouldn't since so some something soon still such than that that's the their theirs them then there there's these they they're thing things this those though through thus to too two under until up upon us use used uses using very via was wasn't way ways we we're well were weren't what what's when where where's whether which while who who's whom why why's will with within without won't would wouldn't yes yet you you'll you're your yours yourself
  click clicks page pages site sites button buttons link links open opens show shows want wants go goes going take takes put puts set sets day days week weeks month months year years time times people person example examples part parts kind kinds sure right left top bottom back front`
    .split(/\s+/)
    .filter(Boolean),
);

// Short capitals that aren't terms.
const notAcronyms = new Set([
  "OK",
  "AM",
  "PM",
  "US",
  "UK",
  "EU",
  "TL",
  "DR",
  "FYI",
  "ETA",
  "NB",
  "PS",
  "II",
  "III",
  "IV",
]);

type Tally = {
  key: string;
  count: number;
  byDoc: Map<string, { path: string; title: string; count: number }>;
  casings: Map<string, number>;
  kinds: Map<MissingTerm["kind"], number>;
  example: string;
};

const wordPattern = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

/** The words of a sentence with their positions. */
function wordsOf(sentence: string) {
  return [...sentence.matchAll(wordPattern)].map((match) => ({
    text: match[0].replace(/['’]s$/, ""),
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
}

const isStop = (word: string) => stopwords.has(word.toLowerCase());
const capitalised = (word: string) => /^\p{Lu}/u.test(word);
const lowerWord = (word: string) => /^[a-z][a-z-]{2,}$/.test(word);

/** "APIs" is "API"; "MRR" stays. Null when it isn't an acronym. */
function acronym(word: string) {
  const base = /^[A-Z][A-Z0-9]+s$/.test(word) ? word.slice(0, -1) : word;
  if (!/^[A-Z][A-Z0-9]{1,6}$/.test(base)) return null;
  if ((base.match(/[A-Z]/g) ?? []).length < 2) return null;
  return notAcronyms.has(base) ? null : base;
}

export function findMissingTerms(
  documents: readonly MissingTermDocument[],
  defined: readonly string[],
  { limit = 20, minCount = 2 }: { limit?: number; minCount?: number } = {},
): MissingTerm[] {
  const known = [...new Set(defined.map(termKey))].filter(Boolean);
  const knownSet = new Set(known);
  const tallies = new Map<string, Tally>();

  const add = (
    phrase: string,
    kind: MissingTerm["kind"],
    doc: MissingTermDocument,
    sentence: string,
  ) => {
    const key = termKey(phrase);
    if (!key) return;
    let tally = tallies.get(key);
    if (!tally) {
      tally = {
        key,
        count: 0,
        byDoc: new Map(),
        casings: new Map(),
        kinds: new Map(),
        example: sentence.trim().replace(/\s+/g, " ").slice(0, 240),
      };
      tallies.set(key, tally);
    }
    tally.count += 1;
    const seen = tally.byDoc.get(doc.path);
    if (seen) seen.count += 1;
    else
      tally.byDoc.set(doc.path, { path: doc.path, title: doc.title, count: 1 });
    tally.casings.set(phrase, (tally.casings.get(phrase) ?? 0) + 1);
    tally.kinds.set(kind, (tally.kinds.get(kind) ?? 0) + 1);
  };

  for (const doc of documents) {
    for (const sentence of doc.text.split(/(?<=[.!?:;])\s+|\n+/)) {
      const words = wordsOf(sentence);
      // Words next to each other: nothing but spaces between them.
      const joined = (a: number, b: number) =>
        /^[ \t]+$/.test(
          sentence.slice(words[a]?.end ?? 0, words[b]?.start ?? 0),
        );
      for (const word of words) {
        const found = acronym(word.text);
        if (found) add(found, "acronym", doc, sentence);
      }
      // Runs of capitalised words, stopwords trimmed from either end.
      let at = 0;
      while (at < words.length) {
        if (!capitalised(words[at]?.text ?? "")) {
          at += 1;
          continue;
        }
        let end = at;
        while (
          end + 1 < words.length &&
          capitalised(words[end + 1]?.text ?? "") &&
          joined(end, end + 1)
        )
          end += 1;
        let first = at;
        let last = end;
        while (first <= last && isStop(words[first]?.text ?? "")) first += 1;
        while (last >= first && isStop(words[last]?.text ?? "")) last -= 1;
        const run = words.slice(first, last + 1).map((word) => word.text);
        if (
          run.length >= 2 &&
          run.length <= 5 &&
          !run.every((word) => acronym(word))
        )
          add(run.join(" "), "name", doc, sentence);
        at = end + 1;
      }
      // Two- and three-word phrases in lower case, no stopwords. A sentence's
      // own capital doesn't count: "Sample size matters" has "sample size".
      const plain = words.map((word, index) =>
        index === 0 && /^\p{Lu}\p{Ll}/u.test(word.text)
          ? word.text.charAt(0).toLowerCase() + word.text.slice(1)
          : word.text,
      );
      for (let start = 0; start < words.length; start++)
        for (const size of [2, 3]) {
          const span = plain.slice(start, start + size);
          if (span.length < size) continue;
          if (!span.every((word) => lowerWord(word) && !isStop(word))) continue;
          let adjacent = true;
          for (let index = start; index < start + size - 1; index++)
            if (!joined(index, index + 1)) adjacent = false;
          if (adjacent) add(span.join(" "), "phrase", doc, sentence);
        }
    }
  }

  const containsKnown = (key: string) =>
    known.some(
      (name) => name.includes(" ") && ` ${key} `.includes(` ${name} `),
    );
  const ranked = [...tallies.values()]
    .map((tally) => {
      const kind = [...tally.kinds].sort((a, b) => b[1] - a[1])[0]?.[0] as
        | MissingTerm["kind"]
        | undefined;
      return { tally, kind: kind ?? "phrase" };
    })
    .filter(({ tally, kind }) => {
      if (knownSet.has(tally.key) || containsKnown(tally.key)) return false;
      const documentsWith = tally.byDoc.size;
      if (kind === "phrase")
        return tally.count >= Math.max(minCount, 3) && documentsWith >= 2;
      return tally.count >= minCount;
    });
  // A shorter phrase found mostly inside a longer one is the longer one's.
  const kept = ranked.filter(
    ({ tally }) =>
      !ranked.some(
        (other) =>
          other.tally.key !== tally.key &&
          other.tally.key.split(" ").length > tally.key.split(" ").length &&
          ` ${other.tally.key} `.includes(` ${tally.key} `) &&
          other.tally.count >= tally.count * 0.75,
      ),
  );
  return kept
    .sort(
      (a, b) =>
        b.tally.byDoc.size - a.tally.byDoc.size ||
        b.tally.count - a.tally.count ||
        a.tally.key.localeCompare(b.tally.key),
    )
    .slice(0, limit)
    .map(({ tally, kind }) => ({
      phrase:
        [...tally.casings].sort(
          (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
        )[0]?.[0] ?? tally.key,
      kind,
      count: tally.count,
      documents: tally.byDoc.size,
      foundIn: [...tally.byDoc.values()]
        .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))
        .slice(0, 5),
      example: tally.example,
    }));
}
