/*
 * The link box's order (PRD 97): best match first, whichever list it came
 * from. A title that is what was typed beats one that starts with it, which
 * beats a word that starts with it, then a title that has it somewhere; a
 * place found only by its address or its text comes last. For the same
 * match, places on the site come before this text's own headings, so "pric"
 * offers the Pricing page before a "Pricing" heading.
 */

/** Lower case, accents off, so "Café" matches "cafe". */
const fold = (text: string) =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** How well a title matches what was typed: 0 is best, 4 means not in the title. */
export function matchQuality(title: string, query: string): number {
  const t = fold(title);
  const q = fold(query).replace(/^#/, "");
  if (!q) return 4;
  if (t === q) return 0;
  if (t.startsWith(q)) return 1;
  const titleWords = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const queryWords = q.split(/\s+/).filter(Boolean);
  if (
    queryWords.every((word) =>
      titleWords.some((titleWord) => titleWord.startsWith(word)),
    )
  )
    return 2;
  if (t.includes(q) || queryWords.every((word) => t.includes(word))) return 3;
  return 4;
}

/**
 * Places in the order the link box lists them: by `matchQuality`, then by
 * `tier` (the site's places 0, this text's headings 1), then as they came.
 */
export function rankLinks<T extends { title: string }>(
  query: string,
  lists: readonly { tier: number; items: readonly T[] }[],
): T[] {
  return lists
    .flatMap(({ tier, items }) =>
      items.map((item, index) => ({
        item,
        tier,
        index,
        quality: matchQuality(item.title, query),
      })),
    )
    .sort(
      (a, b) => a.quality - b.quality || a.tier - b.tier || a.index - b.index,
    )
    .map(({ item }) => item);
}
