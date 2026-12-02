/*
 * Listing counts (PRD 113): each tools/list, server/discover and initialize
 * is counted here, in memory, and written every few seconds in one upsert,
 * so a flood of handshakes is a write every few seconds, not one each. A
 * server counts up to 1,000 clients a day by name; later ones count as
 * "(other)", named as the daily rollup names them (under their harness if
 * it's a known one or keeps a client), so made-up names can't fill the
 * table. The upkeep then keeps each finished day's busiest 100 and folds
 * the rest into "(other)" (rollups.ts), so 100 made-up names sent first
 * thing can't push out a busy client that comes later.
 */
import {
  harnessRules,
  mcpOtherName,
  unknownHarness,
  wellFormed,
} from "@repo/contracts";
import { type Database, schema, sql } from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import { clientId, dayOf } from "./rollups.js";

const flushMs = 5_000;
// Rows waiting past this are written at once.
const pendingMax = 200;
/**
 * Clients a server counts by name a day, ten times the 100 a day keeps:
 * the upkeep picks the busiest 100 of them once the day is over.
 */
export const listingNamesHeld = 1_000;
// When a batch fails, its rows are written one at a time; after this many
// fail in a row, the database is taken to be down and the rest are dropped.
const failuresMax = 3;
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
    if (clients.size < listingNamesHeld) {
      clients.add(id);
      harnesses.add(harness);
      return [harness, version] as const;
    }
    return knownHarnesses.has(harness) || harnesses.has(harness)
      ? ([harness, mcpOtherName] as const)
      : ([mcpOtherName, ""] as const);
  }

  const write = (rows: Row[]) =>
    db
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

  /**
   * Writes a batch. If the batch fails, its rows are written one at a time
   * so one bad row only loses its own count; it says so once.
   */
  async function writeBatch(rows: Row[]) {
    try {
      await write(rows);
      return;
    } catch (error) {
      if (rows.length === 1) return warn(error, 1);
    }
    let lost = 0;
    let inARow = 0;
    let last: unknown = null;
    for (const [index, row] of rows.entries()) {
      try {
        await write([row]);
        inARow = 0;
      } catch (error) {
        lost++;
        inARow++;
        last = error;
        if (inARow === failuresMax) {
          lost += rows.length - index - 1;
          break;
        }
      }
    }
    if (lost) warn(last, lost);
  }
  function warn(error: unknown, rows: number) {
    options.logger?.warn(
      { errorName: error instanceof Error ? error.name : "Error", rows },
      "Counting MCP listings failed",
    );
  }

  async function drain() {
    while (pending.size) {
      const rows = [...pending.values()];
      pending.clear();
      await writeBatch(rows);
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
      // As Postgres will store them, so two that store the same are one row
      // before the upsert, which can't take the same key twice.
      const [kept, keptVersion] = named(
        day,
        wellFormed(harness),
        wellFormed(version),
      );
      const name = wellFormed(method.slice(0, 40));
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
