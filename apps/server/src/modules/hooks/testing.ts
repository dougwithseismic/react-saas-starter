/*
 * fireAppEvent (PRD 105): runs an event's hooks in your own tests, without
 * a server or the outbox. The payload is checked against the event's
 * schema; email and analytics are recorded instead of sent. It resolves
 * with what the hooks did and rejects with the first hook's error.
 *
 *   const { emails } = await fireAppEvent(app, "user.signed_up", payload);
 *   assert.equal(emails[0]?.to, "ada@example.com");
 */
import { randomUUID } from "node:crypto";
import {
  type AppEventName,
  type AppEventPayload,
  entitlementsFor,
  parseAppEventPayload,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import pino from "pino";
import type { App, HookContext } from "./define.js";
import { attemptTask, type Outcome } from "./run.js";

export type FiredEvent = {
  results: ({ hook: string } & Outcome)[];
  emails: {
    template: string;
    to: string;
    data: Record<string, string | number | boolean>;
  }[];
  tracked: {
    event: string;
    properties: Record<string, unknown>;
    userId: string | null;
  }[];
};

export async function fireAppEvent<N extends AppEventName>(
  app: App,
  name: N,
  payload: AppEventPayload<N>,
  {
    db,
    entitlements = async () => entitlementsFor("free"),
    attempt = 1,
    test = true,
  }: {
    /** Your test database, for hooks that read or write it. */
    db?: Database;
    entitlements?: HookContext["entitlements"];
    attempt?: number;
    test?: boolean;
  } = {},
): Promise<FiredEvent> {
  const parsed = parseAppEventPayload(name, payload);
  if (!parsed.success)
    throw new Error(
      `That payload isn't a ${name}: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "payload"} ${issue.message}`)
        .join("; ")}`,
    );
  const fired: FiredEvent = { results: [], emails: [], tracked: [] };
  const event = { id: `aev_${randomUUID()}`, name, occurredAt: new Date() };
  for (const hook of app.forEvent(name)) {
    const result = await attemptTask(
      (signal) =>
        hook.run(parsed.data, {
          db: db ?? (missingDb as unknown as Database),
          logger: pino({ enabled: false }),
          email: {
            async send(template, to, data = {}) {
              fired.emails.push({ template, to, data });
            },
          },
          track(tracked, properties = {}, userId = null) {
            fired.tracked.push({ event: tracked, properties, userId });
          },
          entitlements,
          event: { ...event, attempt, test, replay: false },
          signal,
        }),
      hook.timeoutMs,
    );
    const { outcome, durationMs, error, stack, thrown } = result;
    fired.results.push({ hook: hook.name, outcome, durationMs, error, stack });
    if (outcome !== "succeeded") throw thrown;
  }
  return fired;
}

/** A hook that reads the database needs `db` passed in. */
const missingDb = new Proxy(
  {},
  {
    get() {
      throw new Error(
        "Pass { db } to fireAppEvent for a hook that uses ctx.db",
      );
    },
  },
);
