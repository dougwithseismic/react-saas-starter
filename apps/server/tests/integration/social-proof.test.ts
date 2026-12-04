import assert from "node:assert/strict";
import test from "node:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { overlayFolder, overlayStarterContent } from "@repo/contracts";
import { createDatabase, schema } from "@repo/db";
import type { AppEnv } from "../../src/lib/context.js";
import { createOverlays } from "../../src/modules/overlays/service.js";
import { socialProofRoutes } from "../../src/modules/proof/routes.js";
import { createSocialProof } from "../../src/modules/proof/service.js";
import { emptyDatabases } from "./databases.js";

/*
 * The Social proof block's counts (PRD 95, part B), against a database of
 * its own (the counts are of everyone): only verified sign-ups who aren't
 * banned, and organisations paying through a live subscription or a
 * running prepaid term; never the demo's sample people or organisations.
 * Below a floor the answer is null, above it rounded down, and kept a few
 * minutes.
 */

test("social proof counts real, verified sign-ups and paying customers only", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const made = await emptyDatabases([`starter_proof_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const { db, pool } = createDatabase(made.urls[0] as string);
  try {
    let clock = new Date("2026-12-03T12:00:00Z");
    const proof = createSocialProof(db, { now: () => clock });
    const later = () => {
      clock = new Date(clock.getTime() + 10 * 60_000);
    };
    // A new site: nothing to say.
    assert.deepEqual(await proof.get(), { signups: null, customers: null });

    const person = (
      id: string,
      extra: Partial<typeof schema.user.$inferInsert> = {},
    ) => ({
      id,
      name: id,
      email: `${id}@people.test`,
      emailVerified: true,
      ...extra,
    });
    await db.insert(schema.user).values([
      ...Array.from({ length: 123 }, (_, n) => person(`real_${n}`)),
      // Not counted: unverified, banned, and the demo's sample people.
      ...Array.from({ length: 30 }, (_, n) =>
        person(`unverified_${n}`, { emailVerified: false }),
      ),
      person("banned_1", { banned: true }),
      ...Array.from({ length: 50 }, (_, n) =>
        person(`sample_person_${n}`, { email: `sample${n}@people.example` }),
      ),
    ]);

    const org = (id: string) => ({
      id,
      name: id,
      slug: id.replaceAll("_", "-"),
    });
    const paying = Array.from({ length: 8 }, (_, n) => org(`paying_${n}`));
    const prepaid = Array.from({ length: 4 }, (_, n) => org(`prepaid_${n}`));
    const others = [
      "canceled_1",
      "free_1",
      "trialing_1",
      "expired_1",
      "revoked_1",
      "future_1",
      "sample_org_1",
      "sample_org_2",
    ].map(org);
    await db
      .insert(schema.organization)
      .values([...paying, ...prepaid, ...others]);
    const subscription = (
      organizationId: string,
      plan: string | null,
      status: string,
    ) => ({
      id: `sub_${organizationId}`,
      organizationId,
      stripeCustomerId: `cus_${organizationId}`,
      plan,
      status,
      stripeEventAt: clock,
    });
    await db
      .insert(schema.subscriptions)
      .values([
        ...paying.map((entry, n) =>
          subscription(
            entry.id,
            n % 2 ? "team" : "pro",
            n === 0 ? "past_due" : "active",
          ),
        ),
        subscription("canceled_1", "pro", "canceled"),
        subscription("free_1", "free", "active"),
        subscription("trialing_1", "pro", "trialing"),
        subscription("sample_org_1", "team", "active"),
      ]);
    const day = 86_400_000;
    const grant = (
      organizationId: string,
      startsIn: number,
      endsIn: number,
      revoked = false,
    ) => ({
      id: `grant_${organizationId}`,
      organizationId,
      plan: "pro",
      startsAt: new Date(clock.getTime() + startsIn * day),
      endsAt: new Date(clock.getTime() + endsIn * day),
      orderId: `order_${organizationId}`,
      orderItemId: `item_${organizationId}`,
      revokedAt: revoked ? clock : null,
    });
    await db.insert(schema.planGrants).values([
      ...prepaid.map((entry) => grant(entry.id, -10, 300)),
      // A paying organisation with a term too counts once.
      grant("paying_1", -10, 300),
      grant("expired_1", -400, -35),
      grant("revoked_1", -10, 300, true),
      grant("future_1", 5, 365),
      grant("sample_org_2", -10, 300),
    ]);

    // Kept: the same answer until a few minutes have passed.
    assert.deepEqual(await proof.get(), { signups: null, customers: null });
    later();
    assert.deepEqual(await proof.get(), { signups: 120, customers: 12 });

    // Under the customers' floor: no number for them.
    await db.delete(schema.planGrants);
    later();
    assert.deepEqual(await proof.get(), { signups: 120, customers: null });

    // The public route says the same, for anyone, and may be kept.
    const app = new OpenAPIHono<AppEnv>().route(
      "/api",
      socialProofRoutes(proof),
    );
    const response = await app.request("/api/site/proof");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "public, max-age=300");
    assert.deepEqual(await response.json(), { signups: 120, customers: null });

    // A link to a Social proof overlay opens it only while it has a count
    // to show, as a page carrying it does.
    const name = "join-the-others";
    const content = overlayStarterContent("social-proof");
    await db.insert(schema.pages).values({
      id: crypto.randomUUID(),
      slug: `${overlayFolder}/${name}`,
      title: "Join the others",
      content,
      published: { title: "Join the others", description: "", content },
      publishedAt: clock,
    });
    const overlays = createOverlays(db, {
      pages: {} as never,
      forms: {} as never,
      siteFacts: { socialProof: () => proof.get() },
    });
    assert.ok(await overlays.published(name));
    await db.delete(schema.user);
    later();
    overlays.forget();
    assert.equal(await overlays.published(name), null);
  } finally {
    await pool.end();
    await made.drop();
  }
});
