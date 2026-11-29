import assert from "node:assert/strict";
import test from "node:test";
import {
  type ExperimentDashboard,
  experimentFlagDigest,
} from "@repo/contracts";
import { createDatabase, eq, schema } from "@repo/db";
import { readEnvironment } from "../../src/config/env.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createFlagDigest } from "../../src/modules/experiments/digest.js";

test("the flag email lists flagged tests, most urgent first", () => {
  assert.equal(experimentFlagDigest([{ name: "Hero", flags: [] }]), null);
  assert.deepEqual(
    experimentFlagDigest([{ name: "Hero", flags: ["winner"] }]),
    { subject: "“Hero” needs a decision", body: "Hero: Ready to call" },
  );
  assert.deepEqual(
    experimentFlagDigest([
      { name: "Pricing", flags: ["stale"] },
      { name: "Hero", flags: [] },
      { name: "CTA", flags: ["winner", "srm"] },
    ]),
    {
      subject: "2 tests need a decision",
      body: "CTA: Traffic split is off, Ready to call\nPricing: No clear winner",
    },
  );
});

test("the flag email goes to admins once a day, from 08:00 UTC", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const base = {
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    LOOPS_API_KEY: "loops-test-key",
  };
  const env = readEnvironment({
    ...base,
    LOOPS_AFFILIATE_TEMPLATE_ID: "affiliate-template",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().slice(0, 8);
  const ids = [`digest_admin_${suffix}`, `digest_user_${suffix}`];
  try {
    await db
      .delete(schema.jobRuns)
      .where(eq(schema.jobRuns.name, "experiment-flags"));
    await db.insert(schema.user).values([
      {
        id: ids[0] as string,
        name: "Ada",
        email: `ada-${suffix}@example.test`,
        role: "admin",
      },
      { id: ids[1] as string, name: "Bo", email: `bo-${suffix}@example.test` },
    ]);
    let flagged = true;
    const experiments = {
      async dashboard() {
        return {
          experiments: [{ name: "Hero", flags: flagged ? ["winner"] : [] }],
        } as unknown as ExperimentDashboard;
      },
    };
    const sent: TransactionalEmail[] = [];
    const logger = { warn() {}, info() {} };
    const digest = createFlagDigest(db, env, {
      experiments,
      sendEmail: async (message) => {
        sent.push(message);
      },
      logger,
    });
    const at = (iso: string) => new Date(iso);
    const mine = () =>
      sent.filter((each) => each.email.endsWith(`${suffix}@example.test`));

    // Before 08:00 nothing goes; at 08:00 it goes once, to admins only.
    assert.equal(await digest.run(at("2026-11-29T07:59:00Z")), "not-due");
    assert.equal(await digest.run(at("2026-11-29T08:05:00Z")), "sent");
    assert.equal(await digest.run(at("2026-11-29T15:00:00Z")), "not-due");
    assert.deepEqual(
      mine().map(({ kind, name, subject, url }) => ({
        kind,
        name,
        subject,
        url,
      })),
      [
        {
          kind: "notice",
          name: "Ada",
          subject: "“Hero” needs a decision",
          url: "http://localhost:4300/admin/experiments",
        },
      ],
    );

    // A second process claiming the same day gets nothing to do.
    const other = createFlagDigest(db, env, {
      experiments,
      sendEmail: async (message) => {
        sent.push(message);
      },
      logger,
    });
    assert.equal(await other.run(at("2026-11-29T09:00:00Z")), "not-due");

    // The next day it goes again, and a day with no flags sends nothing.
    assert.equal(await digest.run(at("2026-11-30T08:00:00Z")), "sent");
    flagged = false;
    assert.equal(await digest.run(at("2026-12-01T08:00:00Z")), "nothing");
    assert.equal(mine().length, 2);

    // Without a template the email is off.
    const off = createFlagDigest(db, readEnvironment(base), {
      experiments,
      sendEmail: async () => {},
      logger,
    });
    assert.equal(await off.run(at("2026-12-02T08:00:00Z")), "off");
  } finally {
    await db
      .delete(schema.jobRuns)
      .where(eq(schema.jobRuns.name, "experiment-flags"));
    for (const id of ids)
      await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  }
});
