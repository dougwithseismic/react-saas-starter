import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import { appTables } from "./schema/app/index.js";
import * as schema from "./schema/index.js";

export type { SQL, SQLWrapper } from "drizzle-orm";
export {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  getTableColumns,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  max,
  min,
  ne,
  not,
  notInArray,
  notLike,
  or,
  sql,
  sum,
} from "drizzle-orm";
export type { AnyPgColumn } from "drizzle-orm/pg-core";
export {
  alias,
  getTableConfig,
  PgTable,
  pgTable,
  text,
} from "drizzle-orm/pg-core";
export {
  type AppTableInfo,
  appSchema,
  listAppTables,
  orgExtensionColumns,
  userExtensionColumns,
  validateAppTables,
} from "./schema/app/schema.js";
export { appTables, schema };
export type FullSchema = typeof schema & typeof appTables;
export type Database = NodePgDatabase<FullSchema> & { $client: Pool };
export function createDatabase(connectionString: string): {
  db: Database;
  pool: Pool;
} {
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
    query_timeout: 10_000,
  });
  return {
    db: drizzle<FullSchema>(pool, {
      schema: { ...schema, ...appTables } as FullSchema,
    }) as Database,
    pool,
  };
}
/** A transaction on the database, for helpers that write inside one. */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Listens on a Postgres channel with a connection of its own (the real-time
 * channel's fan-out, PRD 118). Reconnects a second after an error, and
 * calls `onReconnect` then, since notifications sent meanwhile are lost.
 * The connection is asked something every 30 seconds, so one a network
 * dropped without a word is noticed and replaced.
 */
export function listen(
  connectionString: string,
  channel: string,
  handlers: {
    onPayload: (payload: string) => void;
    onReconnect?: () => void;
    onError?: (error: unknown) => void;
  },
) {
  if (!/^[a-z_]+$/.test(channel)) throw new Error("Bad channel name");
  let client: Client | null = null;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  const retry = () => {
    clearInterval(ping);
    if (closed) return;
    client?.end().catch(() => {});
    client = null;
    clearTimeout(timer);
    timer = setTimeout(() => void connect(true), 1000);
    timer.unref?.();
  };
  async function connect(again: boolean) {
    const next = new Client({
      connectionString,
      keepAlive: true,
      connectionTimeoutMillis: 5_000,
      query_timeout: 10_000,
    });
    next.on("notification", (message) => {
      if (message.channel === channel && message.payload)
        handlers.onPayload(message.payload);
    });
    next.on("error", (error) => {
      handlers.onError?.(error);
      if (client === next) retry();
    });
    // The database closed it (a restart, an idle timeout): listen again.
    next.on("end", () => {
      if (client === next) retry();
    });
    try {
      await next.connect();
      await next.query(`LISTEN ${channel}`);
    } catch (error) {
      handlers.onError?.(error);
      next.end().catch(() => {});
      return retry();
    }
    if (closed) return void (await next.end().catch(() => {}));
    client = next;
    ping = setInterval(() => {
      next.query("select 1").catch((error) => {
        handlers.onError?.(error);
        if (client === next) retry();
      });
    }, 30_000);
    ping.unref?.();
    if (again) handlers.onReconnect?.();
  }
  const ready = connect(false);
  return {
    ready,
    async close() {
      closed = true;
      clearTimeout(timer);
      clearInterval(ping);
      await client?.end().catch(() => {});
      client = null;
    },
  };
}
