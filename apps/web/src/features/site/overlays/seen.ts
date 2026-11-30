/*
 * When this browser last showed each overlay (PRD 79, part C), and whether
 * it was answered: kept in this browser's storage, never in a cookie. The
 * runtime reads it before an automatic trigger and writes it as one shows;
 * a top banner's room (room.tsx) reads it as the page opens.
 */
import { overlayDue, type SiteOverlay } from "@repo/contracts";

type Seen = { at?: number; done?: boolean };
const storageKey = (id: string) => `site-overlay:${id}`;
// Kept here too, for browsers that refuse storage: then it holds until the
// tab reloads.
const memory = new Map<string, Seen>();
const thisVisit = new Set<string>();

export function readSeen(id: string) {
  let seen = memory.get(id) ?? {};
  let visit = thisVisit.has(id);
  try {
    const raw = localStorage.getItem(storageKey(id));
    if (raw) seen = { ...seen, ...(JSON.parse(raw) as Seen) };
    visit ||= sessionStorage.getItem(storageKey(id)) === "1";
  } catch {
    /* Storage is off: the memory above holds. */
  }
  return {
    at: typeof seen.at === "number" ? seen.at : null,
    thisVisit: visit,
    done: seen.done === true,
  };
}

export function writeSeen(id: string, change: Seen) {
  const { at, done } = readSeen(id);
  const next: Seen = {
    ...(at === null ? {} : { at }),
    ...(done ? { done } : {}),
    ...change,
  };
  memory.set(id, next);
  thisVisit.add(id);
  try {
    localStorage.setItem(storageKey(id), JSON.stringify(next));
    sessionStorage.setItem(storageKey(id), "1");
  } catch {
    /* Storage is off: the memory above holds. */
  }
}

/** Whether an automatic trigger may show it now. */
export function due(overlay: SiteOverlay) {
  const seen = readSeen(overlay.id);
  // Someone who sent its form isn't asked again.
  return !seen.done && overlayDue(overlay.settings.frequency, seen, Date.now());
}
