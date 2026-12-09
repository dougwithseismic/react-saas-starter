import assert from "node:assert/strict";
import test from "node:test";
import type { LinkDetail, RotationResults, ShareLink } from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createLinks } from "../../src/modules/links/service.js";

const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const mac =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

/** Seeded draws, so the bandit's sampling is the same on every run. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("short links, part B: share, follow, devices, cards and rotation", {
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
  const links = createLinks(db, { origin: env.APP_ORIGIN });
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const pages: string[] = [];
  const events: string[] = [];
  let nextIp = 0;

  async function signup(name: string, role?: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    const id = result.user.id as string;
    users.push(id);
    if (role) {
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, id));
    }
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
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  function visit(path: string, agent = iphone) {
    return app.request(path, {
      headers: {
        "user-agent": agent,
        [CLIENT_IP_HEADER]: `198.51.100.${(nextIp++ % 200) + 20}`,
      },
    });
  }
  const located = async (path: string, agent?: string) =>
    (await visit(path, agent)).headers.get("location") ?? "";
  async function page(slug: string, title: string) {
    const id = crypto.randomUUID();
    pages.push(id);
    await db.insert(schema.pages).values({
      id,
      slug,
      title,
      description: `About ${title}`,
      content: {},
      published: { title, description: `About ${title}`, content: {} },
      publishedAt: new Date(),
    });
    return id;
  }
  /** Waits for something the redirect does in the background. */
  async function eventually<T>(
    read: () => Promise<T>,
    done: (value: T) => boolean,
  ) {
    for (let tries = 0; tries < 100; tries++) {
      const value = await read();
      if (done(value)) return value;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.fail("it never happened");
  }

  try {
    const admin = await signup("share-admin", "admin");
    const viewer = await signup("share-viewer", "viewer");
    const member = await signup("share-member");
    const slug = `spring-${suffix}`;
    const pageId = await page(slug, "Spring menu");
    const subject = { kind: "page", id: pageId };

    // Before it has one: the viewer reads nothing, and can't make one.
    const none = await ok<ShareLink>(
      await call(
        "GET",
        `/api/admin/links/share?kind=page&id=${pageId}`,
        viewer.cookie,
      ),
    );
    assert.equal(none.link, null);
    assert.equal(none.subject.path, `/${slug}`);
    assert.equal(
      (await call("POST", "/api/admin/links/share", viewer.cookie, subject))
        .status,
      403,
    );
    assert.equal(
      (await call("POST", "/api/admin/links/share", member.cookie, subject))
        .status,
      403,
    );

    // Share makes it once: the slug as the key, the title, the campaign.
    const made = await ok<ShareLink>(
      await call("POST", "/api/admin/links/share", admin.cookie, subject),
      201,
    );
    assert.ok(made.link);
    const linkId = made.link.id;
    assert.equal(made.link.key, slug);
    assert.equal(made.link.title, "Spring menu");
    assert.equal(made.link.destination, `/${slug}`);
    assert.deepEqual(made.link.utm, { campaign: slug });
    assert.deepEqual(made.link.follows, {
      kind: "page",
      id: pageId,
      title: "Spring menu",
      path: `/${slug}`,
    });
    const again = await ok<ShareLink>(
      await call("POST", "/api/admin/links/share", admin.cookie, subject),
    );
    assert.equal(again.link?.id, linkId);
    const read = await ok<ShareLink>(
      await call(
        "GET",
        `/api/admin/links/share?kind=page&id=${pageId}`,
        viewer.cookie,
      ),
    );
    assert.equal(read.link?.id, linkId);
    // A second page with the same last part gets a random key instead.
    const twin = await page(`menus/${slug}`, "Another spring menu");
    const other = await ok<ShareLink>(
      await call("POST", "/api/admin/links/share", admin.cookie, {
        kind: "page",
        id: twin,
      }),
      201,
    );
    assert.match(other.link?.key ?? "", /^[a-z0-9]{6}$/);
    assert.equal(other.link?.destination, `/menus/${slug}`);
    // Nothing to share: a missing thing, or a page with no address.
    assert.equal(
      (
        await call("POST", "/api/admin/links/share", admin.cookie, {
          kind: "product",
          id: `nothing-${suffix}`,
        })
      ).status,
      404,
    );

    // The page moves: the link follows it at once, then keeps the new address.
    await db
      .update(schema.pages)
      .set({ slug: `summer-${suffix}` })
      .where(eq(schema.pages.id, pageId));
    assert.match(
      await located(`/go/${slug}`),
      new RegExp(`^/summer-${suffix}\\?`),
    );
    const followed = await eventually(
      () =>
        call("GET", `/api/admin/links/${linkId}`, admin.cookie).then(
          (response) => ok<LinkDetail>(response),
        ),
      (detail) => detail.link.destination === `/summer-${suffix}`,
    );
    assert.equal(followed.history[0]?.source, "follow");
    assert.equal(followed.history[0]?.from, `/${slug}`);
    assert.equal(followed.link.follows?.path, `/summer-${suffix}`);

    // A device's own destination; computers still get the page.
    const targeted = await ok<LinkDetail>(
      await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
        targets: { ios: "https://apps.apple.com/app/id1", android: "" },
      }),
    );
    assert.deepEqual(targeted.link.targets, {
      ios: "https://apps.apple.com/app/id1",
    });
    // An address elsewhere gets only the tags the link has: its campaign.
    assert.equal(
      await located(`/go/${slug}`, iphone),
      `https://apps.apple.com/app/id1?utm_campaign=${slug}`,
    );
    assert.match(await located(`/go/${slug}`, mac), /^\/summer-/);
    assert.equal(
      (
        await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
          targets: { android: "javascript:alert(1)" },
        })
      ).status,
      400,
    );
    // The viewer reads but can't change it.
    assert.equal(
      (
        await call("PATCH", `/api/admin/links/${linkId}`, viewer.cookie, {
          targets: {},
        })
      ).status,
      403,
    );
    await ok(
      await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
        targets: {},
      }),
    );

    // Share cards: none of its own, so social apps get the redirect too.
    const facebook = "facebookexternalhit/1.1";
    assert.equal((await visit(`/go/${slug}`, facebook)).status, 302);
    await ok(
      await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
        preview: { title: "Summer <menu>", image: "/media/abc/summer.png" },
      }),
    );
    const card = await visit(`/go/${slug}`, facebook);
    assert.equal(card.status, 200);
    assert.equal(card.headers.get("cache-control"), "no-store");
    const html = await card.text();
    assert.match(html, /property="og:title" content="Summer &lt;menu&gt;"/);
    // The page's own description fills the empty field.
    assert.match(html, /property="og:description" content="About Spring menu"/);
    assert.match(
      html,
      new RegExp(`og:image" content="${env.APP_ORIGIN}/media/abc/summer.png"`),
    );
    assert.match(
      html,
      new RegExp(`og:url" content="${env.APP_ORIGIN}/go/${slug}"`),
    );
    assert.match(html, new RegExp(`url=${env.APP_ORIGIN}/summer-${suffix}\\?`));
    // Search engines and people still get the redirect.
    assert.equal(
      (
        await visit(
          `/go/${slug}`,
          "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        )
      ).status,
      302,
    );
    assert.equal((await visit(`/go/${slug}`)).status, 302);
    assert.equal(
      (
        await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
          preview: { image: "http://insecure.example.org/a.png" },
        })
      ).status,
      400,
    );

    // Rotation: refused without a second destination; on, each visit an arm.
    assert.equal(
      (
        await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
          rotation: { on: true },
        })
      ).status,
      400,
    );
    const rotating = await ok<LinkDetail>(
      await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
        rotation: {
          on: true,
          weight: 50,
          arms: [{ key: "b", destination: "/menu-b", weight: 50 }],
        },
      }),
    );
    assert.equal(rotating.link.rotation.on, true);
    const seen = new Set<string>();
    for (let at = 0; at < 30; at++)
      seen.add((await located(`/go/${slug}`, mac)).split("?")[0] ?? "");
    assert.deepEqual([...seen].sort(), ["/menu-b", `/summer-${suffix}`]);
    const clicks = await eventually(
      () =>
        db
          .select({ arm: schema.shortLinkClicks.arm })
          .from(schema.shortLinkClicks)
          .where(eq(schema.shortLinkClicks.linkId, linkId)),
      (rows) => rows.filter((row) => row.arm).length >= 30,
    );
    assert.deepEqual(
      [...new Set(clicks.map((row) => row.arm).filter(Boolean))].sort(),
      ["a", "b"],
    );
    const results = await ok<RotationResults>(
      await call("GET", `/api/admin/links/${linkId}/rotation`, viewer.cookie),
    );
    assert.equal(results.on, true);
    assert.deepEqual(
      results.arms.map((arm) => arm.key),
      ["a", "b"],
    );
    assert.equal(
      results.arms.reduce((sum, arm) => sum + arm.visitors, 0),
      30,
    );
    assert.equal(results.winner, null);

    // A bandit learns from the goal: b converts far more, so it gets more.
    await ok(
      await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
        rotation: {
          on: true,
          allocation: "bandit",
          weight: 50,
          arms: [{ key: "b", destination: "/menu-b", weight: 50 }],
          goal: { match: "any", events: [{ name: "account.created" }] },
        },
      }),
    );
    const start = new Date();
    for (const arm of ["a", "b"] as const)
      for (let at = 0; at < 120; at++) {
        const visitorId = `vis_${arm}_${at}_${suffix}`;
        await db.insert(schema.shortLinkClicks).values({
          id: crypto.randomUUID(),
          linkId,
          at: new Date(start.getTime() + 1000),
          kind: "click",
          visitorId,
          visitorKey: `v:${visitorId}`,
          arm,
        });
        if (at < (arm === "b" ? 60 : 6)) {
          const id = crypto.randomUUID();
          events.push(id);
          await db.insert(schema.analyticsEvents).values({
            id,
            name: "account.created",
            source: "server",
            visitorId,
            occurredAt: new Date(start.getTime() + 5000),
          });
        }
      }
    await links.updateRotations(seeded(7));
    const [learned] = await db
      .select({ shares: schema.shortLinks.rotationShares })
      .from(schema.shortLinks)
      .where(eq(schema.shortLinks.id, linkId));
    assert.ok(learned?.shares, "the bandit wrote its shares");
    assert.ok(
      (learned.shares.b ?? 0) > (learned.shares.a ?? 0),
      JSON.stringify(learned.shares),
    );
    const leading = await ok<RotationResults>(
      await call("GET", `/api/admin/links/${linkId}/rotation`, admin.cookie),
    );
    assert.equal(leading.winner, "b");
    assert.equal(leading.arms[1]?.conversions, 60);

    // Picking the winner: the link goes there, stops rotating, and says so.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/links/${linkId}/rotation/winner`,
          viewer.cookie,
          { arm: "b" },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/links/${linkId}/rotation/winner`,
          admin.cookie,
          { arm: "e" },
        )
      ).status,
      422,
    );
    const won = await ok<LinkDetail>(
      await call(
        "POST",
        `/api/admin/links/${linkId}/rotation/winner`,
        admin.cookie,
        { arm: "b" },
      ),
    );
    assert.equal(won.link.destination, "/menu-b");
    assert.equal(won.link.rotation.on, false);
    assert.equal(won.history[0]?.source, "winner");
    // Sent somewhere other than its page, it stops following it.
    assert.equal(won.link.follows, null);
    assert.match(await located(`/go/${slug}`, mac), /^\/menu-b\?/);

    // Left to itself, the tick sends everyone to a clear winner.
    const auto = await ok<ShareLink>(
      await call("POST", "/api/admin/links/share", admin.cookie, subject),
      201,
    );
    assert.ok(auto.link);
    assert.notEqual(auto.link.id, linkId, "a new link: the old one moved on");
    await ok(
      await call("PATCH", `/api/admin/links/${auto.link.id}`, admin.cookie, {
        rotation: {
          on: true,
          autoPick: true,
          arms: [{ key: "c", destination: "/menu-c", weight: 50 }],
        },
      }),
    );
    for (const arm of ["a", "c"] as const)
      for (let at = 0; at < 110; at++) {
        const visitorId = `auto_${arm}_${at}_${suffix}`;
        await db.insert(schema.shortLinkClicks).values({
          id: crypto.randomUUID(),
          linkId: auto.link.id,
          at: new Date(Date.now() + 1000),
          kind: "click",
          visitorId,
          visitorKey: `v:${visitorId}`,
          arm,
        });
        if (at < (arm === "c" ? 70 : 4)) {
          const id = crypto.randomUUID();
          events.push(id);
          await db.insert(schema.analyticsEvents).values({
            id,
            name: "account.created",
            source: "server",
            visitorId,
            occurredAt: new Date(Date.now() + 5000),
          });
        }
      }
    const tick = await links.updateRotations(seeded(11));
    assert.ok(tick.picked >= 1);
    const picked = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${auto.link.id}`, admin.cookie),
    );
    assert.equal(picked.link.destination, "/menu-c");
    assert.equal(picked.link.rotation.on, false);
    assert.equal(picked.history[0]?.source, "winner");
    assert.equal(picked.history[0]?.by, null);
  } finally {
    await db
      .delete(schema.shortLinks)
      .where(
        sql`${schema.shortLinks.key} like ${`%${suffix}%`} or ${schema.shortLinks.createdBy} in (${sql.join(
          users.length ? users.map((id) => sql`${id}`) : [sql`''`],
          sql`, `,
        )})`,
      );
    if (events.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.id, events));
    if (pages.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pages));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
