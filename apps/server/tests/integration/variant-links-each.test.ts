import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  type ExperimentSegmentResults,
  experimentCreateSchema,
  type LinkDetail,
  type VariantLinks,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createExperiments } from "../../src/modules/experiments/service.js";

/** A seeded random, so Thompson sampling draws the same way every run. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// PRD 149, part B: a link and QR code per variant, and bandits that learn
// per link.
test("links for each variant, and a bandit that learns per link", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120_000,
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
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const experiments = createExperiments(db, { random: seeded(149) });
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const pages: string[] = [];
  let nextIp = 0;

  async function signup(name: string, role: "admin" | "user") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const id = (await response.json()).user.id as string;
    users.push(id);
    await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id };
  }
  function call(method: string, path: string, cookie?: string, body?: unknown) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: `198.51.100.${(nextIp++ % 200) + 20}`,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function page(slug: string, title: string) {
    const id = randomUUID();
    pages.push(id);
    await db.insert(schema.pages).values({
      id,
      slug,
      title,
      description: "",
      content: {},
      published: { title, description: "", content: {} },
      publishedAt: new Date(),
    });
    return id;
  }
  const goal = {
    type: "events" as const,
    match: "any" as const,
    events: [{ name: "subscribed" }],
  };

  try {
    const admin = await signup("each-admin", "admin");
    const member = await signup("each-member", "user");

    // ---- Links for each variant ----
    const slug = `flyer-${suffix}`;
    const flyerPage = await page(slug, "Flyer");
    const flyer = await experiments.create(
      admin.id,
      experimentCreateSchema.parse({
        name: "Flyer headline",
        kind: "page",
        pageId: flyerPage,
        goal,
      }),
    );
    await experiments.act(flyer.id, { action: "start" });
    const [control, other] = flyer.variants;
    assert.ok(control && other);
    const path = `/api/admin/links/variant-links?experimentId=${flyer.id}`;
    const make = () =>
      call("POST", "/api/admin/links/variant-links", admin.cookie, {
        experimentId: flyer.id,
      });

    // Admins only.
    assert.equal((await call("GET", path)).status, 401);
    assert.equal((await call("GET", path, member.cookie)).status, 403);
    assert.equal(
      (
        await call("POST", "/api/admin/links/variant-links", member.cookie, {
          experimentId: flyer.id,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "GET",
          "/api/admin/links/variant-links?experimentId=no-such-test",
          admin.cookie,
        )
      ).status,
      404,
    );

    const empty = await ok<VariantLinks>(await call("GET", path, admin.cookie));
    assert.equal(empty.destination, `/${slug}`);
    assert.equal(empty.problem, null);
    assert.deepEqual(
      empty.variants.map((row) => [row.key, row.name, row.link]),
      [
        ["a", control.name, null],
        ["b", other.name, null],
      ],
    );
    const byHand = await ok<LinkDetail>(
      await call("POST", "/api/admin/links", admin.cookie, {
        key: `cafe-poster-${suffix}`,
        destination: `/${slug}?from=poster`,
        pin: { experimentId: flyer.id, variantKey: "b" },
      }),
      201,
    );
    // Another page's link with the same pin can't exist, and a link that
    // leaves it to the test isn't a variant's.
    await ok<LinkDetail>(
      await call("POST", "/api/admin/links", admin.cookie, {
        key: `flyer-any-${suffix}`,
        destination: `/${slug}`,
      }),
      201,
    );

    const made = await ok<VariantLinks>(await make(), 201);
    const linkOf = (data: VariantLinks, key: string) =>
      data.variants.find((row) => row.key === key)?.link;
    assert.equal(linkOf(made, "b")?.id, byHand.link.id, "reused, not made");
    const a = linkOf(made, "a");
    assert.ok(a);
    assert.equal(a.key, `${slug}-a`);
    assert.equal(a.title, `Flyer · ${control.name}`);
    assert.equal(a.destination, `/${slug}`);
    assert.deepEqual(a.pin, { experimentId: flyer.id, variantKey: "a" });
    assert.deepEqual(a.utm, { campaign: slug, content: "variant-a" });
    assert.equal(a.url, `${env.APP_ORIGIN}/go/${slug}-a`);

    // Again: nothing new.
    const again = await ok<VariantLinks>(await make(), 200);
    assert.deepEqual(
      again.variants.map((row) => row.link?.id),
      made.variants.map((row) => row.link?.id),
    );

    // An archived link isn't the variant's, and a taken key gets a random
    // one instead.
    const [old] = await db
      .insert(schema.shortLinks)
      .values({
        id: randomUUID(),
        key: `${slug}-b`,
        destination: "/",
        createdBy: admin.id,
      })
      .returning();
    assert.ok(old);
    await db
      .update(schema.shortLinks)
      .set({ archivedAt: new Date() })
      .where(eq(schema.shortLinks.id, byHand.link.id));
    const remade = await ok<VariantLinks>(await make(), 201);
    const newB = linkOf(remade, "b");
    assert.ok(newB && newB.id !== byHand.link.id);
    assert.notEqual(newB.key, `${slug}-b`);
    assert.deepEqual(newB.pin, { experimentId: flyer.id, variantKey: "b" });

    // The numbers: people each link sent to its variant, and conversions.
    // Assigned through the service as a short link's token is.
    const sent: string[] = [];
    for (let i = 0; i < 3; i++) {
      const visitorId = randomUUID();
      sent.push(visitorId);
      const [assigned] = await experiments.assign({
        experimentIds: [flyer.id],
        visitorId,
        bot: false,
        admin: false,
        link: {
          linkId: a.id,
          pin: { experimentId: flyer.id, variantKey: "a" },
        },
      });
      assert.equal(assigned?.key, "a");
    }
    await db
      .update(schema.experimentAssignments)
      .set({ convertedAt: new Date() })
      .where(eq(schema.experimentAssignments.visitorId, sent[0] as string));
    const counted = await ok<VariantLinks>(
      await call("GET", path, admin.cookie),
    );
    const rowA = counted.variants.find((row) => row.key === "a");
    assert.equal(rowA?.visitors, 3);
    assert.equal(rowA?.conversions, 1);
    assert.equal(counted.variants.find((row) => row.key === "b")?.visitors, 0);

    // A completed test has no links to make.
    await experiments.act(flyer.id, {
      action: "complete",
      winnerVariantId: null,
    });
    const ended = await ok<VariantLinks>(await call("GET", path, admin.cookie));
    assert.match(ended.problem ?? "", /ended/);
    const refused = await make();
    assert.equal(refused.status, 422);
    assert.match(await refused.text(), /ended/);

    // ---- Learn per link ----
    const offerPage = await page(`offer-${suffix}`, "Offer");
    const offer = await experiments.create(
      admin.id,
      experimentCreateSchema.parse({
        name: "Offer, per link",
        kind: "page",
        pageId: offerPage,
        goal,
        allocation: "bandit",
        context: "link",
      }),
    );
    assert.equal(offer.context, "link");
    await experiments.act(offer.id, { action: "start" });
    const [offerA, offerB] = offer.variants;
    assert.ok(offerA && offerB);
    const poster = await ok<LinkDetail>(
      await call("POST", "/api/admin/links", admin.cookie, {
        key: `offer-poster-${suffix}`,
        title: "Offer poster",
        destination: `/offer-${suffix}`,
      }),
      201,
    );
    // The poster's people convert on B; everyone else's on A, and more of
    // them, so A leads overall.
    const seed = (
      variantId: string,
      visitors: number,
      conversions: number,
      linkId: string | null,
    ) =>
      Array.from({ length: visitors }, (_, index) => ({
        id: randomUUID(),
        experimentId: offer.id,
        variantId,
        visitorId: randomUUID(),
        linkId,
        convertedAt: index < conversions ? new Date() : null,
        assignedAt: new Date(),
      }));
    await db
      .insert(schema.experimentAssignments)
      .values([
        ...seed(offerA.id, 200, 10, poster.link.id),
        ...seed(offerB.id, 200, 100, poster.link.id),
        ...seed(offerA.id, 300, 150, null),
        ...seed(offerB.id, 300, 15, null),
      ]);
    const pick = async (linkId: string | null) => {
      const [assigned] = await experiments.assign({
        experimentIds: [offer.id],
        visitorId: randomUUID(),
        bot: false,
        admin: false,
        link: linkId ? { linkId, pin: null } : null,
      });
      return assigned?.key;
    };
    for (let i = 0; i < 5; i++) {
      assert.equal(await pick(poster.link.id), "b", "the poster's best");
      assert.equal(await pick(null), "a", "everyone else's best");
    }

    // Results by link: the poster's group by name, and the rest.
    const segments = await ok<ExperimentSegmentResults>(
      await call(
        "GET",
        `/api/admin/experiments/${offer.id}/segments?segment=link`,
        admin.cookie,
      ),
    );
    assert.equal(segments.segment, "link");
    assert.deepEqual(
      segments.groups.map((group) => [group.value, group.label]),
      [
        [poster.link.id, "Offer poster"],
        ["unknown", undefined],
      ],
    );
    const posterGroup = segments.groups[0];
    assert.equal(posterGroup?.leaderId, offerB.id);
    assert.equal(posterGroup?.visitors, 405);
    assert.equal(segments.groups[1]?.leaderId, offerA.id);

    // Pinned visitors never teach it: a pin to A on the poster doesn't
    // move the poster's group.
    await db
      .update(schema.shortLinks)
      .set({ pinExperimentId: offer.id, pinVariantKey: "a" })
      .where(eq(schema.shortLinks.id, poster.link.id));
    for (let i = 0; i < 3; i++) {
      const [assigned] = await experiments.assign({
        experimentIds: [offer.id],
        visitorId: randomUUID(),
        bot: false,
        admin: false,
        link: {
          linkId: poster.link.id,
          pin: { experimentId: offer.id, variantKey: "a" },
        },
      });
      assert.equal(assigned?.key, "a");
    }
    const after = await ok<ExperimentSegmentResults>(
      await call(
        "GET",
        `/api/admin/experiments/${offer.id}/segments?segment=link`,
        admin.cookie,
      ),
    );
    assert.equal(after.groups[0]?.visitors, 405);
    const [pinned] = await db
      .select({ value: sql<number>`count(*)`.mapWith(Number) })
      .from(schema.experimentAssignments)
      .where(
        and(
          eq(schema.experimentAssignments.experimentId, offer.id),
          eq(schema.experimentAssignments.pinned, true),
        ),
      );
    assert.equal(pinned?.value, 3);
  } finally {
    if (users.length)
      await db
        .delete(schema.shortLinks)
        .where(inArray(schema.shortLinks.createdBy, users));
    if (pages.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pages));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
