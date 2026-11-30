/*
 * Comparing page trees: shared by split tests' variant changes (the server's
 * experiments module) and page versions (page-versions.ts).
 */

/** Two JSON values are equal, whatever order their keys are in. */
export function sameTree(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  // A key set to undefined is the same as a missing key, as in JSON.
  const keys = (value: Record<string, unknown>) =>
    Object.keys(value).filter((key) => value[key] !== undefined);
  const leftKeys = keys(left);
  if (leftKeys.length !== keys(right).length) return false;
  return leftKeys.every(
    (key) => Object.hasOwn(right, key) && sameTree(left[key], right[key]),
  );
}

/**
 * Items of `b` not in a longest common subsequence with `a`: the ones that
 * moved, given both hold the same items.
 */
export function movedItems(a: string[], b: string[]): Set<string> {
  const table = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      (table[i] as number[])[j] =
        a[i] === b[j]
          ? ((table[i + 1] as number[])[j + 1] ?? 0) + 1
          : Math.max(
              (table[i + 1] as number[])[j] ?? 0,
              (table[i] as number[])[j + 1] ?? 0,
            );
  const kept = new Set<string>();
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      kept.add(a[i] as string);
      i++;
      j++;
    } else if (
      ((table[i + 1] as number[])[j] ?? 0) >=
      ((table[i] as number[])[j + 1] ?? 0)
    )
      i++;
    else j++;
  }
  return new Set(b.filter((id) => !kept.has(id)));
}
