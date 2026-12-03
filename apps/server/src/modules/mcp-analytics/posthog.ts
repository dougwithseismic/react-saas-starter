/*
 * MCP events to PostHog (PRD 113), in PostHog's MCP Analytics format, so
 * its MCP dashboards fill without its wizard. Only with POSTHOG_PROJECT_KEY
 * set and the setting on; the call log is written first. Sending is fire
 * and forget through a bounded queue, worked through in batches: the
 * buyer's beforeSend (defineApp's `analytics`) sees each event first and
 * may change or drop it; one that throws or takes longer than 50 ms drops
 * the event and is logged once. Synchronous work in beforeSend can't be
 * cut off: it's timed, and its event dropped when it ran over, but the
 * server waited for it. So the queue gives beforeSend about 10 ms of each
 * turn of the event loop and lets requests run before it takes more.
 * posthog-node sends what's captured in batches too. A full queue drops
 * events rather than hold memory.
 */
import { PostHog } from "posthog-node";
import type { Logger } from "../../lib/logger.js";
import type { AppAnalytics, PostHogEvent } from "../hooks/define.js";

/** The part of posthog-node's client this uses, so tests can fake it. */
export type PostHogClient = {
  capture(message: {
    event: string;
    distinctId: string;
    properties: Record<string, unknown>;
    disableGeoip?: boolean;
  }): void;
  shutdown?(timeoutMs?: number): Promise<void>;
};

export const mcpEvents = {
  toolCall: "$mcp_tool_call",
  toolsList: "$mcp_tools_list",
  initialize: "$mcp_initialize",
  unknownTool: "$mcp_unknown_tool",
  // request_capability (part B).
  missingCapability: "$mcp_missing_capability",
  feedback: "$mcp_feedback",
} as const;

const queueLimit = 1000;
const beforeSendMs = 50;
// Events taken off the queue at once; their beforeSend calls wait together.
const batchSize = 50;
// beforeSend's synchronous time in one turn of the event loop, about: past
// it, the rest of the batch waits for the next turn.
const turnMs = 10;
const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

export function postHogClient(
  env: { POSTHOG_PROJECT_KEY?: string; POSTHOG_HOST?: string },
  logger?: Pick<Logger, "warn">,
): PostHogClient | null {
  if (!env.POSTHOG_PROJECT_KEY) return null;
  const client = new PostHog(env.POSTHOG_PROJECT_KEY, {
    host: env.POSTHOG_HOST ?? "https://us.i.posthog.com",
    requestTimeout: 10_000,
    disableGeoip: true,
    // A request per 50 events, or every 5 seconds.
    flushAt: 50,
    flushInterval: 5_000,
  });
  client.on("error", () =>
    logger?.warn({ provider: "posthog" }, "MCP analytics delivery failed"),
  );
  return client;
}

const isEvent = (value: unknown): value is PostHogEvent =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as PostHogEvent).event === "string" &&
  typeof (value as PostHogEvent).distinctId === "string" &&
  typeof (value as PostHogEvent).properties === "object" &&
  (value as PostHogEvent).properties !== null;

export function createPostHogSender(options: {
  client: PostHogClient | null;
  beforeSend?: AppAnalytics["beforeSend"];
  logger?: Pick<Logger, "warn">;
  timeoutMs?: number;
}) {
  const { client, beforeSend, logger } = options;
  const timeoutMs = options.timeoutMs ?? beforeSendMs;
  const queue: PostHogEvent[] = [];
  let draining: Promise<void> | null = null;
  const warned = new Set<string>();
  const warnOnce = (kind: string, message: string) => {
    if (warned.has(kind)) return;
    warned.add(kind);
    logger?.warn({ provider: "posthog", kind }, message);
  };

  async function scrub(event: PostHogEvent): Promise<PostHogEvent | null> {
    if (!beforeSend) return event;
    let timer: NodeJS.Timeout | undefined;
    const late = Symbol("late");
    try {
      // Called here, not in a promise, so its synchronous part is timed
      // alone: a timer can't fire while it runs.
      const started = performance.now();
      const returned = beforeSend(structuredClone(event));
      const took = performance.now() - started;
      if (took > timeoutMs) {
        warnOnce(
          "blocked",
          `analytics.beforeSend ran for ${Math.round(took)} ms without letting the server do anything else, so the MCP event was dropped; synchronous work there holds up every request`,
        );
        return null;
      }
      const result = await Promise.race([
        Promise.resolve(returned),
        new Promise<typeof late>((resolve) => {
          timer = setTimeout(() => resolve(late), timeoutMs - took);
          timer.unref?.();
        }),
      ]);
      if (result === late) {
        warnOnce(
          "late",
          `analytics.beforeSend took longer than ${timeoutMs} ms, so the MCP event was dropped`,
        );
        return null;
      }
      if (result === null) return null;
      if (!isEvent(result)) {
        warnOnce(
          "shape",
          "analytics.beforeSend returned something other than an event or null, so the MCP event was dropped",
        );
        return null;
      }
      return result;
    } catch {
      warnOnce(
        "threw",
        "analytics.beforeSend threw, so the MCP event was dropped",
      );
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function drain() {
    while (queue.length) {
      // scrub() runs beforeSend's synchronous part before it returns.
      const turn = performance.now();
      const batch: Promise<PostHogEvent | null>[] = [];
      while (
        queue.length &&
        batch.length < batchSize &&
        performance.now() - turn < turnMs
      )
        batch.push(scrub(queue.shift() as PostHogEvent));
      for (const final of await Promise.all(batch)) {
        if (!final) continue;
        try {
          client?.capture({ ...final, disableGeoip: true });
        } catch {
          warnOnce("capture", "MCP analytics delivery failed");
        }
      }
      await nextTurn();
    }
    draining = null;
  }

  return {
    enabled: client !== null,
    /** Queues an event; returns at once. */
    send(event: PostHogEvent) {
      if (!client) return;
      if (queue.length >= queueLimit) {
        warnOnce("full", "MCP analytics queue is full; events are dropped");
        return;
      }
      queue.push(event);
      draining ??= nextTurn().then(drain);
    },
    /** Drops what's queued (sending was turned off). */
    clear() {
      queue.length = 0;
    },
    /** Waits until every queued event has been handed to PostHog. */
    async flush() {
      while (draining) await draining;
    },
    async shutdown() {
      await this.flush();
      await client?.shutdown?.(5000);
    },
  };
}
