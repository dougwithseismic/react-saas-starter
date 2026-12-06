/*
 * The rewrite Replace everywhere makes (PRD 131), as patterns: each way the
 * first file is named in stored text, and what it becomes on the second.
 * Postgres applies them to rows (`regexp_replace`) and the server applies
 * them to an old version being restored (`rewriteText`), so a restored
 * version reads exactly as it would had it been there for the replace.
 * Nothing in a pattern is special to one of the two: character classes,
 * counts, `(?:…)`, `(?!…)` and `\1` in what it becomes.
 */

/** The file the first one's uses go to. */
export type RewriteTarget = {
  id: string;
  revision: string;
  /** Its own file's name, `original.<ext>`. */
  original: string;
  /** The widths of its WebP sizes, smallest first; none for a file served as it is. */
  widths: readonly number[];
  /** A video: its file loads from a bucket, as a size does. */
  video: boolean;
};

/**
 * The size a file answers with when asked for a width: that width when it
 * has it, else its widest size that isn't wider, else its smallest. `open`
 * in service.ts serves `/media/<id>/<width>.webp` by this rule, and a
 * bucket address, which names a stored file outright, is rewritten by it.
 */
export function answeringWidth(widths: readonly number[], asked: number) {
  return widths.filter((width) => width <= asked).at(-1) ?? widths[0];
}

const nines = (value: number, count: number) =>
  Number(`${String(value).slice(0, -count)}${"9".repeat(count)}`);
const zeros = (value: number, count: number) => value - (value % 10 ** count);

/**
 * A pattern for the whole numbers from `low` to `high`, written without
 * leading zeros: 640 to 959 is `6[4-9][0-9]|[7-8][0-9][0-9]|9[0-5][0-9]`.
 */
export function numberRange(low: number, high: number) {
  if (low > high) return "(?!)";
  // Where the range breaks into runs that share a length and a prefix.
  const stops = new Set([high]);
  for (
    let count = 1, stop = nines(low, count);
    low <= stop && stop <= high;
    count += 1, stop = nines(low, count)
  )
    stops.add(stop);
  for (
    let count = 1, stop = zeros(high + 1, count) - 1;
    low < stop && stop <= high;
    count += 1, stop = zeros(high + 1, count) - 1
  )
    stops.add(stop);
  const runs: string[] = [];
  let start = low;
  for (const stop of [...stops].sort((a, b) => a - b)) {
    const from = String(start);
    const to = String(stop);
    runs.push(
      [...from]
        .map((digit, at) =>
          digit === to[at] ? digit : `[${digit}-${to[at] as string}]`,
        )
        .join(""),
    );
    start = stop + 1;
  }
  return runs.join("|");
}

/** The widest number a size's file name can hold (`<width>.webp`, four digits). */
const widest = 9999;

/**
 * For each of a file's sizes, the widths it answers for (see
 * answeringWidth): from itself up to the next size, the smallest from 0.
 */
export function widthBands(widths: readonly number[]) {
  return widths.map(
    (width, at) =>
      [
        at === 0 ? 0 : width,
        (widths[at + 1] ?? widest + 1) - 1,
        width,
      ] as const,
  );
}

/**
 * What Replace everywhere writes when `fromId`'s uses go to `to`, in the
 * order it's applied:
 *
 * - its address, `/media/<id>/original.<ext>` with the `?v=` it was cached
 *   under, becomes the other file's address;
 * - a size, `/media/<id>/<width>.webp`, stays that width when the other
 *   file has sizes (one it doesn't have is answered with the nearest, as
 *   answeringWidth says), and is the other file's own address when it has
 *   none;
 * - a video's `media:<id>` becomes the other's;
 * - its place in a bucket, `<id>/<revision>/<width>.webp`, becomes the
 *   other file's current revision at the size that answers for that width,
 *   and `<id>/<revision>/original.<ext>` its largest size (a video: its
 *   file). Only when the other file has a bucket address to give: one
 *   served through /media for its headers (an SVG, a PDF) has none, so
 *   that form is left.
 *
 * `written` matches a row the rewrite changes, and `named` a row that
 * names the first file in any of these ways, written or not.
 */
export function mediaRewrite(fromId: string, to: RewriteTarget) {
  const cached = "(\\?v=[0-9a-f]{8})?";
  const original = `/media/${fromId}/original\\.[a-z0-9]{2,5}${cached}`;
  const sized = `/media/${fromId}/([0-9]{1,4})\\.webp${cached}`;
  const reference = `media:${fromId}(?![0-9a-f])`;
  // Its place in a bucket: the two real file names, nothing looser.
  const revision = `${fromId}/[0-9a-f]{8}/`;
  const stored = `${revision}(?:original\\.[a-z0-9]{2,5}|[0-9]{1,4}\\.webp)`;
  const address = `/media/${to.id}/${to.original}`;
  const key = (file: string) => `${to.id}/${to.revision}/${file}`;
  const largest = to.widths.at(-1);
  const inBucket = to.widths.length > 0 || to.video;
  const pairs: [pattern: string, into: string][] = [
    [original, address],
    [sized, to.widths.length ? `/media/${to.id}/\\1.webp` : address],
    [reference, `media:${to.id}`],
  ];
  if (inBucket) {
    for (const [low, high, width] of widthBands(to.widths))
      pairs.push([
        `${revision}(?:${numberRange(low, high)})\\.webp`,
        key(`${width}.webp`),
      ]);
    // Its own file, and a size written some other way (a leading zero).
    pairs.push([stored, key(largest ? `${largest}.webp` : to.original)]);
  }
  return {
    pairs,
    written: [original, sized, reference, ...(inBucket ? [stored] : [])]
      .map((pattern) => `(?:${pattern})`)
      .join("|"),
    named: `(/media/|media:)${fromId}|${revision}`,
  };
}

/** The same rewrite as `regexp_replace(…, 'g')` makes of each pair, in order. */
export function rewriteText(
  text: string,
  pairs: readonly (readonly [pattern: string, into: string])[],
) {
  let out = text;
  for (const [pattern, into] of pairs)
    out = out.replace(
      new RegExp(pattern, "g"),
      // Postgres writes a group as \1, JavaScript as $1.
      into.replace(/\\(\d)/g, "$$$1"),
    );
  return out;
}
