/*
 * Listing counts (PRD 113): each tools/list, server/discover and initialize
 * is counted here, in memory, and written every few seconds in one upsert,
 * so a flood of handshakes is a write every few seconds, not one each. A
 * server counts the first 100 clients it sees a day by name; later ones
 * count as "(other)", named as the daily rollup names them (under their
 * harness if it's a known one or keeps a client), so made-up names can't
 * fill the table. The upkeep then keeps each day's busiest 100
 * (rollups.ts).
 */
import {
  harnessRules,
  mcpAnalyticsLimits,
  mcpOtherName,
  unknownHarness,
} from "@repo/contracts";
import { type Database, schema, sql } from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import { clientId, dayOf } from "./rollups.js";

const flushMs = 5_000;
// Rows waiting past this are written at once.
const pendingMax = 200;
const knownHarnesses = new Set([
  ...harnessRules.map((rule) => rule.harness),
  unknownHarness,
]);
const { mcpListCounts } = schema;
type Row = typeof mcpListCounts.$inferSelect;

export function createListingCounts(
  db: Database,
  options: { now: () => Date; logger?: Pick<Logger, "warn"> },
) {
  const pending = new Map<string, Row>();
  // Today's clients counted by name, and their harnesses.
  let today = "";
  let clients = new Set<string>();
  let harnesses = new Set<string>();
  let timer: NodeJS.Timeout | null = null;
  let writing: Promise<void> | null = null;

  function named(day: string, harness: string, version: string) {
    if (day !== today) {
      today = day;
      clients = new Set();
      harnesses = new Set();
    }
    const id = clientId(harness, version);
    if (clients.has(id)) return [harness, version] as const;
    if (clients.size < mcpAnalyticsLimits.namesKept) {
      clients.add(id);
      harnesses.add(harness);
      return [harness, version] as const;
    }
    return knownHarnesses.has(harness) || harnesses.has(harness)
      ? ([harness, mcpOtherName] as const)
      : ([mcpOtherName, ""] as const);
  }

  async function drain() {
    while (pending.size) {
      const rows = [...pending.values()];
      pending.clear();
      try {
        await db
          .insert(mcpListCounts)
          .values(rows)
          .onConflictDoUpdate({
            target: [
              mcpListCounts.day,
              mcpListCounts.harness,
              mcpListCounts.clientVersion,
              mcpListCounts.method,
            ],
            set: { count: sql`${mcpListCounts.count} + excluded.count` },
          });
      } catch (error) {
        options.logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Counting MCP listings failed",
        );
      }
    }
  }

  /** Writes what's counted; one write at a time. */
  function flush(): Promise<void> {
    if (timer) clearTimeout(timer);
    timer = null;
    writing ??= drain().finally(() => {
      writing = null;
    });
    return writing;
  }

  return {
    /** Counts one listing. Never waits and never throws. */
    count(harness: string, version: string, method: string) {
      const day = dayOf(options.now());
      const [kept, keptVersion] = named(day, harness, version);
      const name = method.slice(0, 40);
      const key = `${day}\n${clientId(kept, keptVersion)}\n${name}`;
      const row = pending.get(key);
      if (row) row.count++;
      else
        pending.set(key, {
          day,
          harness: kept,
          clientVersion: keptVersion,
          method: name,
          count: 1,
        });
      if (pending.size >= pendingMax) void flush();
      if (pending.size && !timer) {
        timer = setTimeout(() => void flush(), flushMs);
        timer.unref?.();
      }
    },
    flush,
  };
}
