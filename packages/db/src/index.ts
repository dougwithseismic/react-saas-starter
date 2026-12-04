import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema/index.js";

export type { SQL, SQLWrapper } from "drizzle-orm";
export {
  and,
  asc,
  count,
  desc,
  eq,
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
export { alias, getTableConfig, PgTable } from "drizzle-orm/pg-core";
export { schema };
export function createDatabase(connectionString: string) {
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
    query_timeout: 10_000,
  });
  return { db: drizzle(pool, { schema }), pool };
}
export type Database = ReturnType<typeof createDatabase>["db"];
/** A transaction on the database, for helpers that write inside one. */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
