/*
 * What this browser has seen of each overlay (PRD 79, part C; PRD 88): when
 * it last opened by itself and in which visit, whether its form was sent
 * or a link in it followed, and how often and when it was closed. Kept in
 * this browser's storage, never in a cookie. The runtime reads it before an
 * automatic trigger and writes it as one shows; a top banner's room
 * (room.tsx) reads it as the page opens. Quiet time (PRD 88, part B) keeps
 * when an overlay last opened by itself, in which visit, and which one.
 * "This visit" is lib/visit.ts's: every tab shares it, and it ends after
 * half an hour without a page view. A teaser (PRD 88, part C) keeps the
 * visit it was closed in without being acted on, and the visit a visitor
 * hid its teaser in: it shows for the rest of that visit.
 */
import type {
  OverlayHistory,
  OverlaySiteRules,
  SiteOverlay,
} from "@repo/contracts";
import { overlayDue } from "@repo/contracts";
import { visitId } from "../../../lib/visit";

type Seen = {
  at?: number;
  /** The visit it last opened by itself in. */
  visit?: string;
  done?: boolean;
  acted?: boolean;
  closes?: number;
  closedAt?: number;
  /** The visit it was closed in without being acted on: its teaser shows. */
  teaser?: string;
  /** The visit its teaser was hidden in. */
  teaserHidden?: string;
};
type Quiet = { at?: number; visit?: string; overlay?: string };

export const seenKey = (id: string) => `site-overlay:${id}`;
export const quietKey = "site-overlays:quiet";
// Kept here too, for browsers that refuse storage: then it holds until the
// tab reloads.
const memory = new Map<string, Seen>();
let quietMemory: Quiet = {};

function stored<T extends object>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    const value: unknown = raw ? JSON.parse(raw) : null;
    return value && typeof value === "object" ? (value as T) : null;
  } catch {
    /* Storage is off, or it isn't ours: the memory holds. */
    return null;
  }
}

function raw(id: string): Seen {
  return { ...memory.get(id), ...stored<Seen>(seenKey(id)) };
}

export function readSeen(id: string): OverlayHistory {
  const seen = raw(id);
  const visit = visitId();
  return {
    at: typeof seen.at === "number" ? seen.at : null,
    thisVisit: visit !== null && seen.visit === visit,
    done: seen.done === true,
    acted: seen.acted === true || seen.done === true,
    closes: typeof seen.closes === "number" ? seen.closes : 0,
    closedAt: typeof seen.closedAt === "number" ? seen.closedAt : null,
  };
}

function store(id: string, next: Seen) {
  memory.set(id, next);
  try {
    localStorage.setItem(seenKey(id), JSON.stringify(next));
  } catch {
    /* Storage is off: the memory above holds. */
  }
}

/** It opened by itself (`at`, in this visit), or its form was sent (`done`). */
export function writeSeen(id: string, change: Pick<Seen, "at" | "done">) {
  const visit = change.at === undefined ? null : visitId();
  store(id, { ...raw(id), ...change, ...(visit && { visit }) });
}

/** A visitor closed it (not after sending its form). */
export function noteClosed(id: string) {
  const before = raw(id);
  store(id, {
    ...before,
    closes: (typeof before.closes === "number" ? before.closes : 0) + 1,
    closedAt: Date.now(),
  });
}

/** It closed without being acted on: its teaser shows for this visit. */
export function noteTeaser(id: string) {
  const visit = visitId();
  if (visit) store(id, { ...raw(id), teaser: visit });
}

/** A visitor hid its teaser: gone for this visit. */
export function hideTeaser(id: string) {
  const visit = visitId();
  if (visit) store(id, { ...raw(id), teaserHidden: visit });
}

/**
 * Whether its teaser shows: closed in this visit without being acted on,
 * not hidden, and nothing sent or followed since.
 */
export function teaserDue(id: string) {
  const seen = raw(id);
  const visit = visitId();
  return (
    visit !== null &&
    seen.teaser === visit &&
    seen.teaserHidden !== visit &&
    seen.acted !== true &&
    seen.done !== true
  );
}

/** A visitor acted on it: sent its form or followed a link in it. */
export function noteActed(id: string) {
  store(id, { ...raw(id), acted: true });
}

/**
 * When an overlay last opened by itself here, whether in this visit, and
 * which one.
 */
export function readQuiet() {
  const quiet = { ...quietMemory, ...stored<Quiet>(quietKey) };
  const visit = visitId();
  return {
    lastAt: typeof quiet.at === "number" ? quiet.at : null,
    thisVisit: visit !== null && quiet.visit === visit,
    lastId: typeof quiet.overlay === "string" ? quiet.overlay : null,
  };
}

/** An overlay opened by itself: quiet time starts now. */
export function noteQuiet(overlayId: string) {
  const visit = visitId();
  quietMemory = { at: Date.now(), overlay: overlayId, ...(visit && { visit }) };
  try {
    localStorage.setItem(quietKey, JSON.stringify(quietMemory));
  } catch {
    /* Storage is off: memory holds. */
  }
}

/** Whether the site's quiet time lets an overlay open by itself now. */
export function quietLets(
  site: Pick<OverlaySiteRules, "quiet" | "minutes"> | undefined,
  now = Date.now(),
) {
  if (!site || site.quiet === "off") return true;
  const quiet = readQuiet();
  if (site.quiet === "visit") return !quiet.thisVisit;
  return quiet.lastAt === null || now - quiet.lastAt >= site.minutes * 60_000;
}

/** Whether how often it shows lets an automatic trigger show it now. */
export function due(overlay: SiteOverlay) {
  const seen = readSeen(overlay.id);
  const { frequency } = overlay.settings;
  const now = Date.now();
  if (frequency.stopWhen !== "never" && seen.done) return false;
  if (frequency.stopWhen === "acted" && seen.acted) return false;
  if (frequency.closes !== null && seen.closes >= frequency.closes)
    return false;
  if (
    frequency.closeWait !== null &&
    seen.closedAt !== null &&
    now - seen.closedAt < frequency.closeWait * 86_400_000
  )
    return false;
  return overlayDue(frequency, seen, now);
}
