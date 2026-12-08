/*
 * The real-time stream (PRD 118, part A): `GET /api/realtime`, Server-Sent
 * Events for the signed-in person. See hub.ts for how events reach it and
 * packages/contracts/src/realtime.ts for what it sends.
 */
import { isReadOnly, realtimeHeartbeatMs } from "@repo/contracts";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import type { AppEnv } from "../../lib/context.js";
import { requestSession } from "../../lib/request-session.js";
import type { Auth } from "../auth/auth.js";
import { type Realtime, type RealtimeEvent, realtimeLimits } from "./hub.js";

/** The Last-Event-ID a reconnecting browser sends, if it's one of ours. */
function lastEventIdOf(value: string | undefined) {
  if (!value || !/^\d{1,15}$/.test(value)) return null;
  return Number(value);
}

// How long a browser waits before reconnecting on its own, spread over a
// few seconds so a restart that drops every stream isn't met by every tab
// at once (each fetches what's on screen when it's back).
const reconnectMs = () => 1_000 + Math.floor(Math.random() * 9_000);

/**
 * Someone signed out who may still listen: a support visitor (PRD 140),
 * known by their signed cookie. `id` is who they are on the channel.
 */
export type RealtimeGuest = {
  of(c: Context<AppEnv>): Promise<string | null>;
  /** Checked each beat, in place of the session. */
  still(id: string): Promise<boolean>;
};

export function realtimeRoutes(
  auth: Auth,
  realtime: Realtime,
  {
    heartbeatMs = realtimeHeartbeatMs,
    guest,
  }: { heartbeatMs?: number; guest?: RealtimeGuest } = {},
) {
  // Tabs on their way in, per person, counted with the open ones from the
  // check on: requests at the same moment can't all get past the limit
  // while the first awaits its topics.
  const arriving = new Map<string, number>();
  return new Hono<AppEnv>().get("/realtime", async (c) => {
    const session = await requestSession(c, auth);
    const guestId = session ? null : ((await guest?.of(c)) ?? null);
    if (!session && !guestId)
      throw new HTTPException(401, { message: "Sign in to continue" });
    const role = session ? (session.user.role ?? "user") : "visitor";
    const person = {
      id: session ? session.user.id : (guestId as string),
      role,
      readOnly: isReadOnly(role),
    };
    const tabs = realtime.streamsOf(person.id) + (arriving.get(person.id) ?? 0);
    if (tabs >= realtimeLimits.perPerson)
      throw new HTTPException(429, {
        message: "Too many tabs are listening. Close one and try again.",
      });
    arriving.set(person.id, (arriving.get(person.id) ?? 0) + 1);
    let arrived = false;
    const arrive = () => {
      if (arrived) return;
      arrived = true;
      const left = (arriving.get(person.id) ?? 1) - 1;
      if (left > 0) arriving.set(person.id, left);
      else arriving.delete(person.id);
    };
    const asked = (c.req.query("topics") ?? "")
      .split(",")
      .map((topic) => topic.trim())
      .filter(Boolean);
    let topics: string[];
    try {
      topics = await realtime.allowed(person, asked);
    } catch (error) {
      arrive();
      throw error;
    }
    const lastEventId = lastEventIdOf(
      c.req.header("last-event-id") ?? c.req.query("lastEventId"),
    );
    const headers = c.req.raw.headers;
    const response = streamSSE(c, async (stream) => {
      let done: () => void = () => {};
      const finished = new Promise<void>((resolve) => {
        done = resolve;
      });
      // Writes go out in order; a stream too slow to keep up is closed,
      // and catches up from Last-Event-ID when it reconnects.
      let queue = Promise.resolve();
      let waiting = 0;
      const write = (event: RealtimeEvent) => {
        if (waiting >= realtimeLimits.backlog) return done();
        waiting++;
        queue = queue
          .then(() =>
            stream.writeSSE({
              event: event.type,
              data: JSON.stringify({ topic: event.topic, data: event.data }),
              ...(event.id !== undefined ? { id: String(event.id) } : {}),
              ...(event.type === "ready" ? { retry: reconnectMs() } : {}),
            }),
          )
          .catch(() => done())
          .finally(() => {
            waiting--;
          });
      };
      stream.onAbort(done);
      // Open, or failed to: either way it's no longer on its way in.
      const handle = await realtime
        .open({ person, topics, lastEventId, write, end: done })
        .finally(arrive);
      // A comment keeps the connection open through proxies; each beat the
      // session and the topics are checked again.
      const beat = setInterval(() => {
        queue = queue
          .then(() => stream.write(": ping\n\n"))
          .then(
            () => {},
            () => done(),
          );
        void (async () => {
          if (guestId) {
            if (!(await guest?.still(guestId))) return done();
          } else {
            const still = await auth.api.getSession({ headers });
            if (!still || still.user.id !== person.id) return done();
          }
          topics = await realtime.allowed(person, topics);
          handle.keep(topics);
          // A check that fails ends the stream rather than keep topics it
          // couldn't check again; the browser reconnects and catches up.
        })().catch(() => done());
      }, heartbeatMs);
      try {
        await finished;
      } finally {
        clearInterval(beat);
        handle.close();
      }
    });
    // Proxies and CDNs pass it on as it's written: none compress or hold
    // it. After streamSSE, which sets its own Cache-Control, on both the
    // context (Hono copies its headers onto the response) and the response.
    for (const [name, value] of [
      ["Cache-Control", "no-cache, no-transform"],
      ["X-Accel-Buffering", "no"],
    ] as const) {
      c.header(name, value);
      response.headers.set(name, value);
    }
    return response;
  });
}
