/*
 * Listing counts (PRD 113): each tools/list, server/discover and initialize
 * is counted here, in memory, and written every few seconds in one upsert,
 * so a flood of handshakes is a write every few seconds, not one each. What
 * was written is then handed on (`onWritten`), which is how listings reach
 * PostHog: one event per client and method a flush, with its count, never
 * one per request.
 *
 * Made-up names can't fill the table: a server counts up to 1,000 clients a
 * day by name, and one address can bring at most 5 of them; past either,
 * a client counts as "(other)", named as the daily rollup names them (under
 * its harness if it's a known one or keeps a client). The upkeep then keeps
 * each finished day's busiest 100 and folds the rest into "(other)"
 * (rollups.ts), so names sent first thing can't push out a busy client
 * that comes later.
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
/** New clients one address (an IPv6 one by its /64) can name a day. */
export const newNamesPerAddress = 5;
// When a refused batch is written a row at a time and this many fail in a
// row, the database is taken to be refusing them all; the rest are dropped.
const failuresMax = 3;
const knownHarnesses = new Set([
  ...harnessRules.map((rule) => rule.harness),
  unknownHarness,
]);
const { mcpListCounts } = schema;
export type ListingRow = typeof mcpListCounts.$inferSelect;

/**
 * Whether Postgres refused the statement, so none of it was written: an
 * error with a SQLSTATE, from a statement that runs on its own. Not a
 * timeout or a dropped connection (no SQLSTATE), a connection error (class
 * 08), a shutdown (57P) or an internal error (XX): those can come after the
 * commit, so what they interrupt is never written again.
 */
export function refused(error: unknown) {
  let at: unknown = error;
  for (let depth = 0; at && depth < 5; depth++) {
    const { code, severity, cause } = at as {
      code?: unknown;
      severity?: unknown;
      cause?: unknown;
    };
    if (typeof code === "string" && typeof severity === "string")
      return /^[0-9A-Z]{5}$/.test(code) && !/^(?:08|57P|XX)/.test(code);
    at = cause;
  }
  return false;
}

export function createListingCounts(
  db: Database,
  options: {
    now: () => Date;
    logger?: Pick<Logger, "warn">;
    // Told what each flush wrote, after it's written. Errors are logged.
    onWritten?: (rows: ListingRow[]) => Promise<void> | void;
  },
) {
  const pending = new Map<string, ListingRow>();
  // Today's clients counted by name, their harnesses, and how many each
  // address brought.
  let today = "";
  let clients = new Set<string>();
  let harnesses = new Set<string>();
  let brought = new Map<string, number>();
  let timer: NodeJS.Timeout | null = null;
  let writing: Promise<void> | null = null;

  function named(
    day: string,
    harness: string,
    version: string,
    address: string,
  ) {
    if (day !== today) {
      today = day;
      clients = new Set();
      harnesses = new Set();
      brought = new Map();
    }
    const id = clientId(harness, version);
    if (clients.has(id)) return [harness, version] as const;
    const already = brought.get(address) ?? 0;
    if (clients.size < listingNamesHeld && already < newNamesPerAddress) {
      clients.add(id);
      harnesses.add(harness);
      brought.set(address, already + 1);
      return [harness, version] as const;
    }
    return knownHarnesses.has(harness) || harnesses.has(harness)
      ? ([harness, mcpOtherName] as const)
      : ([mcpOtherName, ""] as const);
  }

  const write = (rows: ListingRow[]) =>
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
   * Writes a batch and returns what it wrote. A batch Postgres refused is
   * written a row at a time, so one bad row only loses its own count; one
   * that may have been written (a timeout, a lost reply) isn't tried again,
   * so a count is never added twice. It says so once.
   */
  async function writeBatch(rows: ListingRow[]): Promise<ListingRow[]> {
    try {
      await write(rows);
      return rows;
    } catch (error) {
      if (rows.length === 1 || !refused(error)) {
        warn(error, rows.length);
        return [];
      }
    }
    const written: ListingRow[] = [];
    let lost = 0;
    let inARow = 0;
    let last: unknown = null;
    for (const [index, row] of rows.entries()) {
      try {
        await write([row]);
        written.push(row);
        inARow = 0;
      } catch (error) {
        lost++;
        inARow++;
        last = error;
        if (inARow === failuresMax || !refused(error)) {
          lost += rows.length - index - 1;
          break;
        }
      }
    }
    if (lost) warn(last, lost);
    return written;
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
      const written = await writeBatch(rows);
      if (!written.length || !options.onWritten) continue;
      try {
        await options.onWritten(written);
      } catch (error) {
        options.logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Sending MCP listing counts failed",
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
    /**
     * Counts one listing by a caller at `address` (its /64 for IPv6).
     * Never waits and never throws.
     */
    count(harness: string, version: string, method: string, address = "") {
      const day = dayOf(options.now());
      // As Postgres will store them, so two that store the same are one row
      // before the upsert, which can't take the same key twice.
      const [kept, keptVersion] = named(
        day,
        wellFormed(harness),
        wellFormed(version),
        address,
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
