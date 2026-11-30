/**
 * The open thread in the browser's history (PRD 83, part A). Opening a
 * thread adds an entry. Closing it goes back to the entry it was opened
 * from, when it was opened from this same address with no thread open, so
 * there's no second entry just like that one to step back through (and
 * Forward opens the thread again); any other close replaces the entry.
 */

/** A history entry: its place in the tab's history, and its address. */
export type HistoryEntry = { index: number; href: string };

/** An address without its open thread, its search in a set order. */
export function withoutThread(href: string): string {
  const url = new URL(href, "http://editor.invalid");
  url.searchParams.delete("comment");
  url.searchParams.sort();
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * The entry a thread opened from `from` (with none open) is pushed as: the
 * one after it. Closing from there steps back.
 */
export const openedFrom = (from: HistoryEntry): HistoryEntry => ({
  index: from.index + 1,
  href: from.href,
});

/** Whether closing the thread at `now` goes back rather than replacing. */
export function closesBack(
  opened: HistoryEntry | null,
  now: HistoryEntry,
): boolean {
  return (
    !!opened &&
    opened.index === now.index &&
    withoutThread(opened.href) === withoutThread(now.href)
  );
}
