/*
 * First-party capture (PRD 31): every tracked event is queued and posted to
 * /api/events, our own table, whether or not PostHog is set up. The session
 * id lives in sessionStorage and rotates after 30 minutes without an event.
 * The `engagement` beat (PRD 141) is the exception: it goes straight to
 * /api/events/beat, on a budget of its own, in the session as it stands,
 * and never moves the session's idle clock, so a tab left open doesn't
 * stretch a visit. Once the session has gone idle, beats stop. A beat's
 * answer can say the team said hi from Admin → Live (part B): the support
 * bubble hears it through live-hello.ts.
 */
import {
  analyticsLimits,
  formClickIdKeys,
  type LiveBeat,
  liveBeatAnswerSchema,
  type UtmKey,
  utmKeys,
} from "@repo/contracts";
import {
  analyticsPath,
  type ClientAnalyticsPlugin,
  type EventProperties,
} from "./analytics-core";
import { postJson } from "./beacon";
import { helloWaiting } from "./live-hello";

type Queued = {
  name: string;
  at: number;
  sessionId: string;
  path: string;
  referrer?: string;
  properties: EventProperties;
};

const sessionKey = "analytics-session";
const flushMs = 5000;

export function sessionId(
  now = Date.now(),
  storage: Pick<Storage, "getItem" | "setItem"> | null = safeSessionStorage(),
) {
  const idle = analyticsLimits.sessionIdleMinutes * 60 * 1000;
  let current: { id: string; at: number } | null = null;
  try {
    current = JSON.parse(storage?.getItem(sessionKey) ?? "null");
  } catch {
    current = null;
  }
  const id =
    current && typeof current.id === "string" && now - current.at < idle
      ? current.id
      : crypto.randomUUID();
  try {
    storage?.setItem(sessionKey, JSON.stringify({ id, at: now }));
  } catch {
    /* Storage can be off; each event then starts a session of its own. */
  }
  return id;
}

/**
 * The session as it stands, without counting this as activity: its id
 * while it's live, null once it has gone 30 minutes without an event.
 */
export function currentSession(
  now = Date.now(),
  storage: Pick<Storage, "getItem"> | null = safeSessionStorage(),
) {
  const idle = analyticsLimits.sessionIdleMinutes * 60 * 1000;
  try {
    const current: unknown = JSON.parse(storage?.getItem(sessionKey) ?? "null");
    if (
      current &&
      typeof current === "object" &&
      "id" in current &&
      "at" in current &&
      typeof current.id === "string" &&
      typeof current.at === "number" &&
      now - current.at < idle
    )
      return current.id;
  } catch {
    /* Unreadable: no live session. */
  }
  return null;
}

function safeSessionStorage() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

type Sent = Omit<Queued, "at"> & { age: number };

export function send(events: Sent[], endpoint = "/api/events") {
  if (!events.length) return;
  postJson(endpoint, { events });
}

/**
 * The utm_* tags of a query string, and which ad network's click id it
 * carries (`click_id`: the parameter's name, never its value, so Analytics
 * → Ads can tell a Meta click without keeping the id), or null when it has
 * neither.
 */
export function campaignTags(query: string) {
  const params = new URLSearchParams(query);
  const tags: Partial<Record<UtmKey | "click_id", string>> = {};
  for (const key of utmKeys) {
    const value = params.get(key)?.trim();
    // A tag holding an email address is personal data: leave it out.
    if (value && !value.includes("@"))
      tags[key] = value.slice(0, analyticsLimits.text);
  }
  const clickId = formClickIdKeys.find((key) => params.get(key)?.trim());
  if (clickId) tags.click_id = clickId;
  return Object.keys(tags).length ? tags : null;
}

/**
 * Sends a beat and reads its answer: 200 says a hello waits for this
 * browser. Never a beacon, whose answer can't be read; a visible tab is
 * staying, so nothing is lost. Failures are dropped.
 */
export async function sendBeat(body: LiveBeat) {
  try {
    const response = await fetch("/api/events/beat", {
      method: "POST",
      body: JSON.stringify(body),
      credentials: "include",
      headers: { "Content-Type": "application/json" },
    });
    if (response.status !== 200) return;
    const answer = liveBeatAnswerSchema.safeParse(await response.json());
    if (answer.success && answer.data.hello) helloWaiting();
  } catch {
    // The next beat, a minute on.
  }
}

export function firstPartyPlugin(
  options: {
    send?: (events: Sent[]) => void;
    beat?: (body: LiveBeat) => void;
    session?: () => string | null;
    path?: () => string;
    referrer?: () => string;
    search?: () => string;
  } = {},
): ClientAnalyticsPlugin & { flush(): void } {
  const deliver = options.send ?? send;
  const beat = options.beat ?? ((body: LiveBeat) => void sendBeat(body));
  const live = options.session ?? (() => currentSession());
  const path = options.path ?? (() => analyticsPath(window.location.pathname));
  const referrer = options.referrer ?? (() => document.referrer);
  const search = options.search ?? (() => window.location.search);
  let queue: Queued[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  // document.referrer never changes in a single-page app: send it, and the
  // campaign tags of the address the visitor arrived on, with the first page
  // view only, so a later session isn't credited to them.
  let referred = false;

  function flush() {
    if (timer) clearTimeout(timer);
    timer = null;
    const batch = queue;
    queue = [];
    const now = Date.now();
    deliver(
      batch.map(({ at, ...event }) => ({
        ...event,
        age: Math.max(0, now - at),
      })),
    );
  }

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
    });
  }

  return {
    name: "first-party",
    flush,
    track(name, properties) {
      if (name === "engagement") {
        const session = live();
        if (session)
          beat({
            sessionId: session,
            path:
              typeof properties.path === "string" ? properties.path : path(),
          });
        return;
      }
      const event: Queued = {
        name,
        at: Date.now(),
        sessionId: sessionId(),
        path: typeof properties.path === "string" ? properties.path : path(),
        properties,
      };
      if (name === "page_viewed" && !referred) {
        referred = true;
        if (referrer()) event.referrer = referrer();
        const tags = campaignTags(search());
        if (tags) event.properties = { ...event.properties, ...tags };
      }
      queue.push(event);
      if (queue.length >= analyticsLimits.batch) flush();
      else timer ??= setTimeout(flush, flushMs);
    },
  };
}
