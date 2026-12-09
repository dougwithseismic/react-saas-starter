import assert from "node:assert/strict";
import test from "node:test";
import type {
  LinkDetail,
  LinkStats,
  LinksReport,
  ShortLinkList,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { decodeQR } from "qr/decode.js";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { weeklyReport } from "../../src/modules/automations/report.js";
import { checkLinkHealth } from "../../src/modules/links/health.js";
import { createLinks } from "../../src/modules/links/service.js";

const browser =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const minute = 60_000;

test("short links: redirect, count, swap, expire, attribute and draw", {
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
  // The server's own instance, as its minute tick and daily check use.
  const links = createLinks(db, { origin: env.APP_ORIGIN });
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const orders: string[] = [];
  let nextIp = 0;

  async function signup(name: string) {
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
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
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
  /** A visit to a short link, as a phone (or a bot) makes it. */
  function visit(
    path: string,
    { cookie, agent = browser }: { cookie?: string; agent?: string } = {},
  ) {
    return app.request(path, {
      headers: {
        "user-agent": agent,
        referer: "https://www.instagram.com/p/abc",
        [CLIENT_IP_HEADER]: `203.0.113.${(nextIp++ % 200) + 20}`,
        ...(cookie ? { cookie } : {}),
      },
    });
  }
  const visitorOf = (response: Response) =>
    /exp_vid=([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1];
  /** Clicks are kept in the background: wait for them. */
  async function clicksOf(linkId: string, count: number) {
    for (let tries = 0; tries < 100; tries++) {
      const rows = await db
        .select()
        .from(schema.shortLinkClicks)
        .where(eq(schema.shortLinkClicks.linkId, linkId));
      if (rows.length >= count) return rows;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.fail(`expected ${count} clicks on ${linkId}`);
  }
  async function order(input: {
    visitorId: string;
    total: number;
    refunded?: number;
    paidAt?: Date;
  }) {
    const id = `ord_links_${suffix}_${orders.length}`;
    orders.push(id);
    const refunded = input.refunded ?? 0;
    await db.insert(schema.storeOrders).values({
      id,
      status:
        refunded >= input.total
          ? "refunded"
          : refunded
            ? "partially_refunded"
            : "paid",
      visitorId: input.visitorId,
      currency: "gbp",
      subtotal: input.total,
      total: input.total,
      amountRefunded: refunded,
      paidAt: input.paidAt ?? new Date(),
      refundedAt: refunded ? new Date() : null,
    });
  }

  try {
    const admin = await signup("links-admin");
    const member = await signup("links-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // Only admins open Admin → Links.
    assert.equal((await call("GET", "/api/admin/links")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/links", member.cookie)).status,
      403,
    );

    const key = `spring-${suffix}`;
    const made = await ok<LinkDetail>(
      await call("POST", "/api/admin/links", admin.cookie, {
        key,
        title: "Spring menu",
        destination: "/menu",
        utm: { content: "table-card" },
        tags: ["Print"],
      }),
      201,
    );
    const linkId = made.link.id;
    assert.equal(made.link.url, `${env.APP_ORIGIN}/go/${key}`);
    assert.equal(made.link.qrUrl, `${env.APP_ORIGIN}/go/${key}?qr`);
    assert.equal(
      made.link.finalUrl,
      `${env.APP_ORIGIN}/menu?utm_source=link&utm_medium=short-link&utm_campaign=${key}&utm_content=table-card`,
    );
    assert.equal(made.history[0]?.source, "created");
    // Keys are unique, across short links and affiliate links alike.
    assert.equal(
      (
        await call("POST", "/api/admin/links", admin.cookie, {
          key,
          destination: "/",
        })
      ).status,
      409,
    );
    assert.equal(await links.keyTaken(key), true);
    // A random key when none is given.
    const random = await ok<LinkDetail>(
      await call("POST", "/api/admin/links", admin.cookie, {
        destination: "https://shop.example.org/spring",
        tags: ["Print", "Shop"],
      }),
      201,
    );
    assert.match(random.link.key, /^[a-z0-9]{6}$/);

    // A visit: a 302 that's never cached, and a click kept.
    const first = await visit(`/go/${key}`);
    assert.equal(first.status, 302);
    assert.equal(first.headers.get("cache-control"), "no-store");
    // A page of the site also gets the link's token (PRD 149).
    const location = new URL(first.headers.get("location") ?? "", "http://x");
    assert.match(location.searchParams.get("lt") ?? "", /^[\w-]+\.[\w-]{22}$/);
    location.searchParams.delete("lt");
    assert.equal(
      `${location.pathname}${location.search}`,
      `/menu?utm_source=link&utm_medium=short-link&utm_campaign=${key}&utm_content=table-card`,
    );
    const visitor = visitorOf(first);
    assert.ok(visitor, "a visitor cookie is set");
    // A scan, from the same phone.
    const scan = await visit(`/go/${key}?qr`, {
      cookie: `exp_vid=${visitor}`,
    });
    assert.equal(scan.status, 302);
    assert.match(
      scan.headers.get("location") ?? "",
      /utm_source=qr&utm_medium=qr/,
    );
    const kept = await clicksOf(linkId, 2);
    assert.deepEqual(kept.map((click) => click.kind).sort(), ["click", "scan"]);
    assert.ok(kept.every((click) => click.visitorId === visitor));
    assert.ok(kept.every((click) => click.referrer === "instagram.com"));
    assert.ok(kept.every((click) => click.device === "phone"));
    assert.equal(kept.filter((click) => click.first).length, 1);

    // Bots and link previews are sent on, not counted.
    for (const agent of [
      "facebookexternalhit/1.1",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    ]) {
      const bot = await visit(`/go/${key}`, { agent });
      assert.equal(bot.status, 302, agent);
      assert.equal(bot.headers.get("cache-control"), "no-store");
    }
    // A signed-in admin's own clicks aren't counted either.
    assert.equal(
      (await visit(`/go/${key}`, { cookie: admin.cookie })).status,
      302,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal((await clicksOf(linkId, 2)).length, 2);

    // An unknown key is a 404 page, also never cached.
    const missing = await visit(`/go/nothing-${suffix}`);
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get("cache-control"), "no-store");
    assert.match(await missing.text(), /doesn't go anywhere/);

    // Changing where it goes: kept in history, and the same address follows.
    const moved = await ok<LinkDetail>(
      await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
        destination: "/winter-menu",
      }),
    );
    assert.equal(moved.history[0]?.source, "edit");
    assert.equal(moved.history[0]?.from, "/menu");
    assert.equal(moved.history[0]?.to, "/winter-menu");
    assert.match(
      (await visit(`/go/${key}`)).headers.get("location") ?? "",
      /^\/winter-menu\?/,
    );
    // Its key is fixed once it's been used: printed codes hold it.
    assert.equal(
      (
        await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
          key: `other-${suffix}`,
        })
      ).status,
      409,
    );
    // Restoring an earlier change sends it back, as a change of its own.
    const created = moved.history.find((change) => change.source === "created");
    assert.ok(created);
    const restored = await ok<LinkDetail>(
      await call(
        "POST",
        `/api/admin/links/${linkId}/history/${created.id}/restore`,
        admin.cookie,
      ),
    );
    assert.equal(restored.link.destination, "/menu");
    assert.equal(restored.history[0]?.source, "restore");

    // A scheduled swap: refused in the past, applied when it's due.
    assert.equal(
      (
        await call("POST", `/api/admin/links/${linkId}/swaps`, admin.cookie, {
          at: new Date(Date.now() - minute).toISOString(),
          destination: "/summer-menu",
        })
      ).status,
      422,
    );
    const due = new Date(Date.now() + 2 * minute);
    const scheduled = await ok<LinkDetail>(
      await call("POST", `/api/admin/links/${linkId}/swaps`, admin.cookie, {
        at: due.toISOString(),
        destination: "/summer-menu",
      }),
      201,
    );
    assert.equal(scheduled.swaps.length, 1);
    assert.equal(await links.applySwaps(new Date()), 0);
    assert.match(
      (await visit(`/go/${key}`)).headers.get("location") ?? "",
      /^\/menu\?/,
    );
    assert.equal(await links.applySwaps(new Date(due.getTime() + minute)), 1);
    // Applied once only, whichever replica gets there.
    assert.equal(await links.applySwaps(new Date(due.getTime() + minute)), 0);
    assert.match(
      (await visit(`/go/${key}`)).headers.get("location") ?? "",
      /^\/summer-menu\?/,
    );
    const swapped = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${linkId}`, admin.cookie),
    );
    assert.equal(swapped.history[0]?.source, "schedule");
    // Only swaps still to come are listed.
    assert.equal(swapped.swaps.length, 0);

    // Attribution: an order by the same visitor counts, net of refunds; an
    // order before the click, or by someone else, doesn't.
    await order({ visitorId: visitor, total: 5000, refunded: 1500 });
    await order({
      visitorId: visitor,
      total: 9900,
      paidAt: new Date(Date.now() - 2 * 24 * 60 * minute),
    });
    await order({ visitorId: `someone-${suffix}`, total: 7000 });
    const stats = await ok<LinkStats>(
      await call(
        "GET",
        `/api/admin/links/${linkId}/stats?range=30d`,
        admin.cookie,
      ),
    );
    assert.equal(stats.conversions.orders, 1);
    assert.deepEqual(stats.conversions.revenue, [
      { currency: "GBP", amount: 3500 },
    ]);
    assert.ok(stats.totals.clicks >= 1);
    assert.equal(stats.totals.scans, 1);
    assert.ok(stats.referrers.some((row) => row.name === "instagram.com"));
    // A full refund: the order still came from the link, worth nothing.
    await order({ visitorId: visitor, total: 2000, refunded: 2000 });
    const refunded = await ok<LinkStats>(
      await call(
        "GET",
        `/api/admin/links/${linkId}/stats?range=all`,
        admin.cookie,
      ),
    );
    assert.equal(refunded.conversions.orders, 2);
    assert.deepEqual(refunded.conversions.revenue, [
      { currency: "GBP", amount: 3500 },
    ]);

    // Last click wins: the same visitor follows another link, then buys.
    const later = await visit(`/go/${random.link.key}`, {
      cookie: `exp_vid=${visitor}`,
    });
    assert.equal(later.status, 302);
    assert.equal(
      later.headers.get("location"),
      "https://shop.example.org/spring",
    );
    await clicksOf(random.link.id, 1);
    await order({
      visitorId: visitor,
      total: 1200,
      paidAt: new Date(Date.now() + 1000),
    });
    const other = await ok<LinkStats>(
      await call(
        "GET",
        `/api/admin/links/${random.link.id}/stats?range=30d`,
        admin.cookie,
      ),
    );
    assert.equal(other.conversions.orders, 1);
    assert.deepEqual(other.conversions.revenue, [
      { currency: "GBP", amount: 1200 },
    ]);
    const report = await ok<LinksReport>(
      await call("GET", "/api/admin/analytics/links?days=30", admin.cookie),
    );
    assert.ok(report.byClicks.some((row) => row.id === linkId));
    assert.equal(report.byRevenue[0]?.id !== undefined, true);

    // The list: 30-day counts and revenue, tags, search and archived.
    const list = await ok<ShortLinkList>(
      await call("GET", `/api/admin/links?q=${suffix}`, admin.cookie),
    );
    const listed = list.links.find((row) => row.id === linkId);
    assert.ok(listed);
    assert.equal(listed.recent.scans, 1);
    assert.ok(listed.recent.clicks >= 1);
    assert.ok(list.tags.includes("Print"));
    const shop = await ok<ShortLinkList>(
      await call("GET", "/api/admin/links?tag=Shop", admin.cookie),
    );
    assert.ok(shop.links.every((row) => row.tags.includes("Shop")));

    // Expiry: after its last allowed click it goes to its fallback.
    const total = (
      await db
        .select({ total: schema.shortLinks.total })
        .from(schema.shortLinks)
        .where(eq(schema.shortLinks.id, linkId))
    )[0]?.total;
    assert.ok(total);
    const expiring = await ok<LinkDetail>(
      await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
        maxClicks: total,
        fallback: "/sold-out",
      }),
    );
    assert.equal(expiring.link.expired, true);
    assert.match(
      (await visit(`/go/${key}`)).headers.get("location") ?? "",
      /^\/sold-out\?/,
    );
    await ok(
      await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
        maxClicks: null,
        expiresAt: new Date(Date.now() - minute).toISOString(),
        fallback: null,
      }),
    );
    assert.match(
      (await visit(`/go/${key}`)).headers.get("location") ?? "",
      /^\/\?/,
    );
    // Archived links still redirect: printed codes keep working.
    await ok(
      await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
        expiresAt: null,
        archived: true,
      }),
    );
    assert.equal((await visit(`/go/${key}`)).status, 302);
    const archived = await ok<ShortLinkList>(
      await call(
        "GET",
        `/api/admin/links?q=${suffix}&archived=true`,
        admin.cookie,
      ),
    );
    assert.ok(archived.links.some((row) => row.id === linkId));

    // The QR code: an SVG, a PNG that decodes as the scan address, a PDF.
    const svg = await call(
      "GET",
      `/api/admin/links/${linkId}/qr.svg`,
      admin.cookie,
    );
    assert.equal(svg.status, 200);
    assert.match(svg.headers.get("content-type") ?? "", /image\/svg\+xml/);
    const png = await call(
      "GET",
      `/api/admin/links/${linkId}/qr.png?size=1024`,
      admin.cookie,
    );
    assert.equal(png.status, 200);
    const { data, info } = await sharp(Buffer.from(await png.arrayBuffer()))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(info.width, 1024);
    assert.equal(
      decodeQR({
        width: info.width,
        height: info.height,
        data: new Uint8Array(data),
      }),
      `${env.APP_ORIGIN}/go/${key}?qr`,
    );
    const pdf = await call(
      "GET",
      `/api/admin/links/${linkId}/qr.pdf?paper=a5`,
      admin.cookie,
    );
    assert.equal(pdf.status, 200);
    assert.equal(
      Buffer.from(await pdf.arrayBuffer())
        .subarray(0, 5)
        .toString(),
      "%PDF-",
    );
    // A design that won't scan isn't saved; the preview says why.
    assert.equal(
      (
        await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
          qr: { color: "#eeeeee" },
        })
      ).status,
      422,
    );
    const preview = await ok<{ svg: string; problems: string[] }>(
      await call(
        "GET",
        `/api/admin/links/qr-preview?key=${key}&color=%23eeeeee`,
        admin.cookie,
      ),
    );
    assert.ok(preview.problems.length > 0);
    await ok(
      await call("PATCH", `/api/admin/links/${linkId}`, admin.cookie, {
        qr: { dots: "dots", eyes: "circle", frame: "Scan for the menu" },
      }),
    );

    // Health: a page elsewhere that answers 404, and a page of the site
    // that isn't published, are flagged once, with an alert.
    const broken = await ok<LinkDetail>(
      await call("POST", "/api/admin/links", admin.cookie, {
        key: `gone-${suffix}`,
        destination: `/not-a-page-${suffix}`,
      }),
      201,
    );
    const alerted: string[] = [];
    const checked = await checkLinkHealth(links, {
      probe: async (url) =>
        url.startsWith("https://shop.example.org")
          ? { status: "broken", code: 404 }
          : { status: "ok" },
      alerts: {
        async enqueue(event, alert) {
          alerted.push(`${event}:${alert.url}`);
        },
      },
    });
    assert.ok(checked.broken >= 2);
    assert.ok(alerted.includes(`link.broken:/admin/links/${broken.link.id}`));
    assert.ok(alerted.includes(`link.broken:/admin/links/${random.link.id}`));
    const flagged = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${broken.link.id}`, admin.cookie),
    );
    assert.equal(flagged.link.health.state, "broken");
    assert.equal(flagged.link.health.reason, "Not published");
    // Checked again, a link already broken doesn't alert twice.
    alerted.length = 0;
    await checkLinkHealth(links, {
      probe: async () => ({ status: "broken", code: 404 }),
      alerts: {
        async enqueue(event, alert) {
          alerted.push(`${event}:${alert.url}`);
        },
      },
    });
    assert.ok(!alerted.includes(`link.broken:/admin/links/${broken.link.id}`));
    // The weekly email lists them.
    const week = await weeklyReport(db, new Date());
    assert.ok(week.brokenLinks?.some((row) => row.key === `gone-${suffix}`));
  } finally {
    await db
      .delete(schema.shortLinks)
      .where(
        sql`${schema.shortLinks.key} like ${`%${suffix}%`} or ${schema.shortLinks.createdBy} in (${sql.join(
          users.length ? users.map((id) => sql`${id}`) : [sql`''`],
          sql`, `,
        )})`,
      );
    if (orders.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orders));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
