import { fileURLToPath } from "node:url";
import { createDatabase } from "@repo/db";
import { migrateDatabase } from "@repo/db/migrate";

/**
 * Drops a test database on a connection of its own without the pool's 10 s
 * timeouts: on a busy shared server a drop can take longer than that.
 */
export async function dropDatabase(
  pool: ReturnType<typeof createDatabase>["pool"],
  name: string,
) {
  const client = await pool.connect();
  try {
    await client.query("SET statement_timeout = 0");
    // pg reads a query's own `query_timeout`; its types don't list it.
    const drop = {
      text: `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`,
      query_timeout: 120_000,
    };
    await client.query(drop);
  } finally {
    // Not back into the pool with the timeout off.
    client.release(true);
  }
}

/**
 * New databases with the migrations run, the rest copied from the first
 * before anything's in it, and a way to drop them all; or null where the
 * test database's user can't create databases.
 */
export async function emptyDatabases(names: string[]) {
  const base = process.env.TEST_DATABASE_URL ?? "";
  const urlOf = (name: string) => {
    const url = new URL(base);
    url.pathname = `/${name}`;
    return url.toString();
  };
  const server = createDatabase(base);
  try {
    await server.pool.query(`CREATE DATABASE "${names[0]}"`);
  } catch (error) {
    await server.pool.end();
    if ((error as { code?: string }).code === "42501") return null;
    throw error;
  }
  const drop = async () => {
    for (const name of names) await dropDatabase(server.pool, name);
    await server.pool.end();
  };
  try {
    await migrateDatabase(
      urlOf(names[0] as string),
      fileURLToPath(
        new URL("../../../../packages/db/drizzle", import.meta.url),
      ),
    );
    for (const name of names.slice(1))
      await server.pool.query(
        `CREATE DATABASE "${name}" TEMPLATE "${names[0]}"`,
      );
  } catch (error) {
    await drop();
    throw error;
  }
  return { urls: names.map(urlOf), urlOf, drop };
}
