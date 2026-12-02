import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { createDatabase, eq, schema } from "@repo/db";
import { createFeeds } from "../../src/modules/feeds/service.js";

// A build reads a feed's settings, builds, then writes. When an admin changes
// the settings in between, the change's own build is the newer one: the older
// build mustn't write over it. A row lock holds the older build at its write
// while the newer one lands, so the order is the same every run.
test("a build that read a feed's old settings doesn't write over a newer build", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const feeds = createFeeds(db, {
    siteName: async () => "Stale build test",
    origin: "http://localhost:4300",
  });
  const id = randomUUID();
  // Never built, with a hash no build makes: the build writes its files.
  await db.insert(schema.storeFeeds).values({
    id,
    name: `Stale build ${id.slice(0, 8)}`,
    token: randomBytes(16).toString("hex"),
    buildHash: "before",
  });
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select id from store_feeds where id = $1 for update", [
      id,
    ]);
    // Opening a never-built feed builds it: it reads the settings, then
    // waits at its write for the lock.
    const older = feeds.get(id);
    let waiting = false;
    for (let tries = 0; tries < 250 && !waiting; tries++) {
      const { rows } = await pool.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
         where wait_event_type = 'Lock'
           and query ilike 'update "store_feeds"%'`,
      );
      waiting = (rows[0]?.n ?? 0) > 0;
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    // The admin's change and its build land first.
    await client.query(
      `update store_feeds
          set rules = '{"tags":["sale"]}'::jsonb, updated_at = now(),
              built_at = now(), build_hash = 'newer'
        where id = $1`,
      [id],
    );
    await client.query("commit");
    assert.ok(waiting, "the older build waits at its write");
    await older;
    const [stored] = await db
      .select({ buildHash: schema.storeFeeds.buildHash })
      .from(schema.storeFeeds)
      .where(eq(schema.storeFeeds.id, id));
    assert.equal(stored?.buildHash, "newer");

    // With nothing in between, a build still writes.
    await db
      .update(schema.storeFeeds)
      .set({ builtAt: null, buildHash: "before" })
      .where(eq(schema.storeFeeds.id, id));
    await feeds.get(id);
    const [rebuilt] = await db
      .select({ buildHash: schema.storeFeeds.buildHash })
      .from(schema.storeFeeds)
      .where(eq(schema.storeFeeds.id, id));
    assert.notEqual(rebuilt?.buildHash, "before");
    assert.notEqual(rebuilt?.buildHash, "newer");
  } finally {
    client.release();
    await db.delete(schema.storeFeeds).where(eq(schema.storeFeeds.id, id));
    await pool.end();
  }
});
