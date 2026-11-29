import assert from "node:assert/strict";
import test from "node:test";
import { experimentCreateSchema } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { readEnvironment } from "../../src/config/env.js";
import { createExperiments } from "../../src/modules/experiments/service.js";

// Results by device and by first-visit source (PRD 44): each group is
// computed like the whole test, and a thin group says it can't be read yet.
test("results split by device and source", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const experiments = createExperiments(db);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const pageId = `page-${suffix}`;
  const userId = `user-${suffix}`;
  const visitors: string[] = [];
  let experimentId = "";

  try {
    await db.insert(schema.user).values({
      id: userId,
      name: "Ada",
      email: `ada-${suffix}@example.test`,
      role: "admin",
    });
    await db.insert(schema.pages).values({
      id: pageId,
      slug: `segments-${suffix}`,
      title: "Segments",
      content: {},
      published: { title: "Segments", description: "", content: {} },
      publishedAt: new Date(),
    });
    const created = await experiments.create(
      userId,
      experimentCreateSchema.parse({
        name: "Segments",
        kind: "page",
        pageId,
        goal: {
          type: "events",
          match: "any",
          events: [{ name: "subscribed" }],
        },
      }),
    );
    experimentId = created.id;
    await experiments.act(experimentId, { action: "start" });

    // 240 desktop visitors from search, 30 phones from social, 6 old
    // assignments with no device and no first visit.
    const assign = async (device: string | null, referrer?: string | null) => {
      const visitorId = crypto.randomUUID();
      visitors.push(visitorId);
      await experiments.assign({
        experimentIds: [experimentId],
        visitorId,
        bot: false,
        admin: false,
        device,
      });
      if (referrer !== undefined)
        await db.insert(schema.firstTouches).values({
          visitorId,
          landingPath: "/",
          referrer,
          firstSeenAt: new Date(),
        });
      return visitorId;
    };
    const desktop: string[] = [];
    for (let i = 0; i < 240; i++)
      desktop.push(await assign("desktop", "www.google.com"));
    for (let i = 0; i < 30; i++) await assign("phone", "t.co");
    const old: string[] = [];
    for (let i = 0; i < 6; i++) old.push(await assign(null));
    // Assignments from before PRD 53 have no stored source either.
    await db
      .update(schema.experimentAssignments)
      .set({ source: null })
      .where(inArray(schema.experimentAssignments.visitorId, old));
    // A third of desktop visitors convert.
    await db
      .update(schema.experimentAssignments)
      .set({ convertedAt: new Date() })
      .where(
        and(
          eq(schema.experimentAssignments.experimentId, experimentId),
          inArray(
            schema.experimentAssignments.visitorId,
            desktop.filter((_, i) => i % 3 === 0),
          ),
        ),
      );

    const byDevice = await experiments.segments(experimentId, "device");
    assert.deepEqual(
      byDevice.groups.map((group) => [group.value, group.visitors]),
      [
        ["desktop", 240],
        ["phone", 30],
        ["unknown", 6],
      ],
    );
    const desk = byDevice.groups[0];
    assert.equal(desk?.conversions, 80);
    assert.equal(desk?.variants.length, 2);
    assert.equal(
      desk?.variants.reduce((sum, arm) => sum + arm.visitors, 0),
      240,
    );
    // Each arm's chance to be best is still a probability over the group.
    const best = desk?.variants.reduce((sum, arm) => sum + arm.best, 0) ?? 0;
    assert.ok(Math.abs(best - 1) < 0.01);
    // Phones have too few visitors per arm to read.
    assert.equal(byDevice.groups[1]?.readable, false);

    const bySource = await experiments.segments(experimentId, "source");
    assert.deepEqual(
      bySource.groups.map((group) => [group.value, group.visitors]),
      [
        ["search", 240],
        ["social", 30],
        ["unknown", 6],
      ],
    );

    await assert.rejects(
      experiments.segments("missing", "device"),
      (error: { status?: number }) => error.status === 404,
    );
  } finally {
    if (visitors.length)
      await db
        .delete(schema.firstTouches)
        .where(inArray(schema.firstTouches.visitorId, visitors));
    if (experimentId)
      await db
        .delete(schema.experiments)
        .where(eq(schema.experiments.id, experimentId));
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    await db.delete(schema.user).where(eq(schema.user.id, userId));
    await pool.end();
  }
});
