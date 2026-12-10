/*
 * What this browser knows about its visits, for overlay rules (PRD 88,
 * part B): its visit number, this visit's pages, start, referrer and UTM
 * tags, the forms it has sent (and when, PRD 95 part B) and the test
 * variants it's in. Kept in this
 * browser's storage: the rules are decided here. Only a checkout sends
 * anything, this visit's referrer and campaign tags, for where its sales
 * came from (PRD 147, part C3).
 * Small, in the page's own code, so every page view counts even when no
 * overlay loads.
 *
 * A visit is the usual one: it ends after half an hour without a page
 * view, and every tab shares it (localStorage). A top banner's room
 * (overlays/room.tsx) reads the same record before the first paint.
 */
import type { CheckoutVisit } from "@repo/contracts";

type Visit = {
  id: string;
  start: number;
  /** The last page view: half an hour after it, the next starts a visit. */
  lastActive: number;
  pages: number;
  referrer: string | null;
  utm: Record<string, string>;
};

/** A visit ends after this long without a page view. */
export const visitTimeout = 30 * 60_000;

export const visitKeys = {
  visit: "site-visit",
  visits: "site-visits",
  seed: "site-seed",
  forms: "site-forms-sent",
  formsAt: "site-forms-sent-at",
  variants: "site-variants",
} as const;
const keys = visitKeys;
// For browsers that refuse storage: then each tab keeps its own until it
// reloads.
const memory = new Map<string, string>();

function read(key: string) {
  try {
    const value = localStorage.getItem(key);
    if (value !== null) return value;
  } catch {
    /* Storage is off: memory holds until the tab reloads. */
  }
  return memory.get(key) ?? null;
}
function write(key: string, value: string) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Storage is off: memory holds. */
  }
}
function json<T>(key: string, fallback: T): T {
  try {
    const raw = read(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** The visit under way, or null when the last one has run out. */
function current(now = Date.now()): Visit | null {
  const visit = json<Visit | null>(keys.visit, null);
  return visit &&
    typeof visit.id === "string" &&
    typeof visit.lastActive === "number" &&
    now - visit.lastActive < visitTimeout
    ? visit
    : null;
}

/** The visit a checkout starts in, as the order keeps it (PRD 147, part C3). */
export function checkoutVisit(): CheckoutVisit {
  const visit = current();
  const utm: CheckoutVisit["utm"] = {};
  // Kept as `source`, sent as `utm_source`.
  for (const key of utmKeys) {
    const value = visit?.utm[key];
    if (typeof value === "string" && value) utm[`utm_${key}`] = value;
  }
  return { referrer: visit?.referrer?.slice(0, 2000) ?? null, utm };
}

/** This visit's id, or null when the last one has run out. */
export function visitId() {
  return current()?.id ?? null;
}

const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Math.random()}`.slice(2, 14);
const utmKeys = ["source", "medium", "campaign"] as const;
// The page this tab last counted, so a re-render doesn't count it twice.
let counted: string | null = null;

/** A new visit was counted (the install prompt waits for the third). */
export const visitStartedEvent = "site:visit-started";

/**
 * Counts a page view: the first after half an hour without one starts a
 * visit (and counts it), keeping where it came from. Called by the site
 * page as each page shows.
 */
export function noteVisit(path: string) {
  if (typeof window === "undefined") return;
  const now = Date.now();
  const visit = current(now);
  if (visit && counted === path) return;
  counted = path;
  if (visit) {
    write(
      keys.visit,
      JSON.stringify({
        ...visit,
        pages: visit.pages + 1,
        lastActive: now,
      } satisfies Visit),
    );
    return;
  }
  let referrer: string | null = null;
  try {
    const host = document.referrer ? new URL(document.referrer).hostname : "";
    referrer = host && host !== window.location.hostname ? host : null;
  } catch {
    referrer = null;
  }
  const params = new URLSearchParams(window.location.search);
  const utm: Record<string, string> = {};
  for (const key of utmKeys) {
    const value = params.get(`utm_${key}`);
    if (value) utm[key] = value.slice(0, 120);
  }
  write(
    keys.visit,
    JSON.stringify({
      id: newId(),
      start: now,
      lastActive: now,
      pages: 1,
      referrer,
      utm,
    } satisfies Visit),
  );
  const visits = Number(read(keys.visits)) || 0;
  write(keys.visits, String(visits + 1));
  datePastForms(now);
  window.dispatchEvent(new Event(visitStartedEvent));
}

/**
 * Forms sent before their times were kept get today's, so "in the last N
 * days" counts them from now rather than never.
 */
function datePastForms(now: number) {
  const at = json<Record<string, number>>(keys.formsAt, {});
  const undated = json<string[]>(keys.forms, []).filter((id) => !(id in at));
  if (!undated.length) return;
  for (const id of undated) at[id] = now;
  write(keys.formsAt, JSON.stringify(at));
}

/** This browser's own number for overlays' "Share of visitors". */
function seed() {
  let value = read(keys.seed);
  if (!value) {
    value = newId();
    write(keys.seed, value);
  }
  return value;
}

/** This browser's visit, as overlay rules read it. */
export function visitFacts() {
  const now = Date.now();
  const visit = current(now);
  return {
    visit: Math.max(1, Number(read(keys.visits)) || 1),
    pagesThisVisit: visit?.pages ?? 1,
    secondsOnSite: visit ? Math.max(0, (now - visit.start) / 1000) : 0,
    visitStart: visit?.start ?? now,
    referrer: visit?.referrer ?? null,
    utm: visit?.utm ?? {},
    formsSent: json<string[]>(keys.forms, []),
    formsSentAt: json<Record<string, number>>(keys.formsAt, {}),
    variants: json<Record<string, string>>(keys.variants, {}),
    seed: seed(),
  };
}

/** The event a sent form dispatches, for overlays opened by one. */
export const formSentEvent = "site:form-sent";

/** A form on the site was sent: remembered with when, and told to overlays. */
export function noteFormSent(formId: string) {
  const sent = json<string[]>(keys.forms, []);
  const kept = sent.includes(formId) ? sent : [...sent, formId].slice(-100);
  if (kept !== sent) write(keys.forms, JSON.stringify(kept));
  const now = Date.now();
  const at = {
    ...json<Record<string, number>>(keys.formsAt, {}),
    [formId]: now,
  };
  // Times only for the forms still remembered.
  write(
    keys.formsAt,
    JSON.stringify(Object.fromEntries(kept.map((id) => [id, at[id] ?? now]))),
  );
  window.dispatchEvent(new CustomEvent(formSentEvent, { detail: { formId } }));
}

/** The split-test variants this browser was given, by test id. */
export function noteVariants(
  assignments: readonly { experimentId: string; key: string }[],
) {
  if (!assignments.length) return;
  const variants = json<Record<string, string>>(keys.variants, {});
  for (const { experimentId, key } of assignments) variants[experimentId] = key;
  write(keys.variants, JSON.stringify(variants));
}
