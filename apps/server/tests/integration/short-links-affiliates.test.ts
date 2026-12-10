/*
 * PRD 148, part C2: affiliates' links in Admin → Links. Each approved
 * affiliate's main link (/r/<code>) and named links (/r/<key>) are kept
 * with the short links, read-only, with their clicks, scans, revenue and QR
 * code; /r/ answers as it always has (location, referral cookie, headers)
 * and its visits are counted by /go/'s rules. A read-only account sees only
 * the demo's sample affiliate's. Nothing here calls Stripe or Resend.
 */
import assert from "node:assert/strict";
import test from "node:test";
import type {
  LinkDetail,
  LinksReport,
  ShortLink,
  ShortLinkList,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { decodeQR } from "qr/decode.js";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createLinks } from "../../src/modules/links/service.js";

const browser =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

test("short links, part C2: affiliates' links in Admin → Links", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120_000,
}, async () => {
  const site = "http://localhost:4300";
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: site,
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const links = createLinks(db, { origin: env.APP_ORIGIN });
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
  const users: string[] = [];
  const orders: string[] = [];
  const groupId = `c2_group_${suffix}`;
  const ids = {
    rosa: `c2_aff_${suffix}`,
    rosaLink: `c2_al_${suffix}`,
    pending: `c2_pending_${suffix}`,
    pendingLink: `c2_pending_al_${suffix}`,
    late: `c2_late_${suffix}`,
    sample: `sample_c2_aff_${suffix}`,
  };
  const keys = {
    rosa: `rosa-${suffix}`,
    rosaLink: `rosa-spring-${suffix}`,
    pendingLink: `pending-${suffix}`,
    late: `late-${suffix}`,
    sample: `northwind-${suffix}`,
  };
  const shortHost = `go-${suffix}.example.test`;
  let nextIp = 0;

  async function signup(name: string, role?: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name.replaceAll(" ", ".").toLowerCase()}-${suffix}@example.com`,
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
      redirect: "manual",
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
  const tool = (name: string, cookie: string, input: unknown = {}) =>
    call("POST", `/api/agent/tools/${name}`, cookie, { input });
  /** A visit through a link, as a phone (or a bot) makes it. */
  function visit(
    path: string,
    { cookie, agent = browser }: { cookie?: string; agent?: string } = {},
  ) {
    return app.request(path, {
      redirect: "manual",
      headers: {
        "user-agent": agent,
        referer: "https://www.instagram.com/p/abc",
        [CLIENT_IP_HEADER]: `198.51.100.${(nextIp++ % 200) + 20}`,
        ...(cookie ? { cookie } : {}),
      },
    });
  }
  async function clicksOf(linkId: string) {
    return db
      .select()
      .from(schema.shortLinkClicks)
      .where(eq(schema.shortLinkClicks.linkId, linkId));
  }
  /** Clicks are kept in the background: wait for them. */
  async function eventuallyClicks(linkId: string, count: number) {
    for (let tries = 0; tries < 100; tries++) {
      const rows = await clicksOf(linkId);
      if (rows.length >= count) return rows;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.fail(`expected ${count} clicks on ${linkId}`);
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 250));
  const list = async (cookie: string, query = "") =>
    ok<ShortLinkList>(
      await call("GET", `/api/admin/links?q=${suffix}${query}`, cookie),
    );
  const byKey = (links: ShortLink[], key: string) => {
    const found = links.find((link) => link.key === key);
    assert.ok(found, `${key} is listed`);
    return found;
  };

  try {
    const admin = await signup("c2 admin", "admin");
    const viewer = await signup("c2 viewer", "viewer");
    const rosa = await signup(`Rosa Fairweather ${suffix}`);
    const pending = await signup(`Pat Pending ${suffix}`);
    const late = await signup(`Lena Late ${suffix}`);
    const sample = await signup(`Northwind Sample ${suffix}`);
    const member = await signup("c2 member");

    await db.insert(schema.affiliateGroups).values({
      id: groupId,
      slug: `c2-${suffix}`,
      name: "Part C2",
      landingPath: "/join-us",
    });
    const affiliate = (
      id: string,
      userId: string,
      status: "approved" | "applied",
      code: string | null,
    ) => ({
      id,
      userId,
      status,
      code,
      pitch: "",
      groupId,
      payoutMethod: "paypal" as const,
      payoutDetails: "",
    });
    await db
      .insert(schema.affiliates)
      .values([
        affiliate(ids.rosa, rosa.id, "approved", keys.rosa),
        affiliate(ids.pending, pending.id, "applied", null),
        affiliate(ids.sample, sample.id, "approved", keys.sample),
      ]);
    await db.insert(schema.affiliateLinks).values([
      {
        id: ids.rosaLink,
        affiliateId: ids.rosa,
        key: keys.rosaLink,
        destination: "/pricing",
      },
      {
        id: ids.pendingLink,
        affiliateId: ids.pending,
        key: keys.pendingLink,
        destination: "/pricing",
      },
    ]);
    const menu = await ok<LinkDetail>(
      await call("POST", "/api/admin/links", admin.cookie, {
        key: `menu-${suffix}`,
        destination: "/menu",
      }),
      201,
    );

    // --- Listed with the short links -------------------------------------
    const all = await list(admin.cookie);
    const main = byKey(all.links, keys.rosa);
    const named = byKey(all.links, keys.rosaLink);
    const sampleLink = byKey(all.links, keys.sample);
    assert.ok(!all.links.some((link) => link.key === keys.pendingLink));
    assert.equal(byKey(all.links, `menu-${suffix}`).affiliate, null);
    assert.deepEqual(main.affiliate, {
      id: ids.rosa,
      name: `Rosa Fairweather ${suffix}`,
      main: true,
    });
    assert.deepEqual(named.affiliate, {
      id: ids.rosa,
      name: `Rosa Fairweather ${suffix}`,
      main: false,
    });
    assert.equal(main.url, `${site}/r/${keys.rosa}`);
    assert.equal(main.qrUrl, `${site}/r/${keys.rosa}?qr`);
    assert.equal(main.destination, "/join-us");
    assert.equal(named.url, `${site}/r/${keys.rosaLink}`);
    assert.equal(named.destination, "/pricing");
    assert.equal(named.title, "");
    assert.equal(named.health.state, "unchecked");
    assert.equal(sampleLink.affiliate?.id, ids.sample);
    assert.ok((all.counts.affiliates ?? 0) >= 3);
    // A list read twice doesn't make them twice.
    await list(admin.cookie);
    const [{ mirrors }] = (
      await db.execute<{ mirrors: number }>(
        sql`select count(*)::int as mirrors from short_links
          where subject_id in (${ids.rosa}, ${ids.rosaLink}, ${ids.sample})`,
      )
    ).rows as [{ mirrors: number }];
    assert.equal(mirrors, 3);

    // Filtered to them, or to the site's own; found by the affiliate's name.
    const theirs = await list(admin.cookie, "&kind=affiliates");
    assert.ok(theirs.links.every((link) => link.affiliate));
    assert.ok(theirs.links.some((link) => link.key === keys.rosaLink));
    const own = await list(admin.cookie, "&kind=links");
    assert.deepEqual(
      own.links.map((link) => link.key),
      [`menu-${suffix}`],
    );
    const found = await ok<ShortLinkList>(
      await call(
        "GET",
        `/api/admin/links?q=${encodeURIComponent(`fairweather ${suffix}`)}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(found.links.map((link) => link.key).sort(), [
      keys.rosa,
      keys.rosaLink,
    ]);

    // --- /r/ answers as before, and its visits are counted ----------------
    const first = await visit(`/r/${keys.rosaLink}`);
    assert.equal(first.status, 302);
    assert.equal(first.headers.get("location"), `${site}/pricing`);
    assert.equal(first.headers.get("cache-control"), "no-store");
    const cookies = first.headers.get("set-cookie") ?? "";
    // The referral cookie first, as it always was; the visitor's id after.
    assert.match(cookies.split(";")[0] ?? "", /^affiliate_ref=/);
    const visitor = /exp_vid=([^;]+)/.exec(cookies)?.[1];
    assert.ok(visitor, cookies);
    assert.ok(cookies.indexOf("exp_vid=") > cookies.indexOf("affiliate_ref="));
    const [click] = await eventuallyClicks(named.id, 1);
    assert.equal(click?.kind, "click");
    assert.equal(click?.referrer, "instagram.com");
    assert.equal(click?.device, "phone");
    assert.equal(click?.visitorId, visitor);
    // The QR code's address is a scan.
    const scanned = await visit(`/r/${keys.rosa}?qr`);
    assert.equal(scanned.headers.get("location"), `${site}/join-us`);
    const [scan] = await eventuallyClicks(main.id, 1);
    assert.equal(scan?.kind, "scan");
    // A member's visit carries who they are, for attribution.
    await visit(`/r/${keys.rosaLink}`, { cookie: member.cookie });
    const withMember = await eventuallyClicks(named.id, 2);
    assert.ok(withMember.some((row) => row.userId === member.id));

    // Not counted: bots and link previews, signed-in admins, an unknown key,
    // and the demo's sample affiliate (whose link counts nothing).
    const bot = await visit(`/r/${keys.rosaLink}`, {
      agent: "facebookexternalhit/1.1",
    });
    assert.equal(bot.headers.get("location"), `${site}/pricing`);
    assert.equal(bot.headers.get("set-cookie"), null);
    await visit(`/r/${keys.rosaLink}`, { cookie: admin.cookie });
    const nobody = await visit(`/r/nobody-${suffix}`);
    assert.equal(nobody.headers.get("location"), `${site}/`);
    assert.doesNotMatch(nobody.headers.get("set-cookie") ?? "", /exp_vid/);
    await visit(`/r/${keys.sample}`);
    await settle();
    assert.equal((await clicksOf(named.id)).length, 2);
    assert.equal((await clicksOf(sampleLink.id)).length, 0);
    const [{ strays }] = (
      await db.execute<{ strays: number }>(
        sql`select count(*)::int as strays from short_links
          where key = ${`nobody-${suffix}`}`,
      )
    ).rows as [{ strays: number }];
    assert.equal(strays, 0);

    // An affiliate approved since the last sync: the first visit makes
    // their link here, and counts.
    await db
      .insert(schema.affiliates)
      .values(affiliate(ids.late, late.id, "approved", keys.late));
    await visit(`/r/${keys.late}`);
    let lateId: string | undefined;
    for (let tries = 0; tries < 100 && !lateId; tries++) {
      const [row] = await db
        .select({ id: schema.shortLinks.id })
        .from(schema.shortLinks)
        .where(eq(schema.shortLinks.key, keys.late));
      lateId = row?.id;
      if (!lateId) await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.ok(lateId, "the first visit made the link");
    await eventuallyClicks(lateId, 1);

    // Revenue: the visitor's order within 30 days of the click.
    const orderId = `ord_c2_${suffix}`;
    orders.push(orderId);
    await db.insert(schema.storeOrders).values({
      id: orderId,
      status: "paid",
      visitorId: visitor,
      currency: "gbp",
      subtotal: 2400,
      total: 2400,
      amountRefunded: 0,
      paidAt: new Date(),
    });
    const counted = await list(admin.cookie);
    const namedNow = byKey(counted.links, keys.rosaLink);
    assert.equal(namedNow.recent.clicks, 2);
    assert.deepEqual(namedNow.recent.revenue, [
      { currency: "GBP", amount: 2400 },
    ]);
    assert.equal(byKey(counted.links, keys.rosa).recent.scans, 1);
    const stats = await ok<{ totals: { clicks: number; scans: number } }>(
      await call("GET", `/api/admin/links/${named.id}/stats`, admin.cookie),
    );
    assert.equal(stats.totals.clicks, 2);

    // /go/ doesn't answer to an affiliate's key: it's theirs, at /r/.
    assert.equal((await visit(`/go/${keys.rosaLink}`)).status, 404);
    assert.equal((await visit(`/go/${keys.rosa}`)).status, 404);

    // --- Read-only here -----------------------------------------------------
    for (const [method, path, body] of [
      ["PATCH", `/api/admin/links/${named.id}`, { title: "Mine now" }],
      ["PATCH", `/api/admin/links/${named.id}`, { destination: "/menu" }],
      ["PATCH", `/api/admin/links/${named.id}`, { archived: true }],
      [
        "POST",
        `/api/admin/links/${named.id}/swaps`,
        {
          at: new Date(Date.now() + 3_600_000).toISOString(),
          destination: "/menu",
        },
      ],
    ] as const) {
      const refused = await call(method, path, admin.cookie, body);
      assert.equal(refused.status, 409, `${method} ${path}`);
      assert.match(await refused.text(), /Admin → Affiliates/);
    }
    const unchanged = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${named.id}`, admin.cookie),
    );
    assert.equal(unchanged.link.destination, "/pricing");
    assert.equal(unchanged.link.affiliate?.id, ids.rosa);
    assert.ok(
      !(await links.destinationsToCheck()).some((row) => row.id === named.id),
      "the health check leaves affiliates' links alone",
    );

    // --- Its QR code, at /r/ ------------------------------------------------
    const png = await call(
      "GET",
      `/api/admin/links/${named.id}/qr.png?size=1024`,
      admin.cookie,
    );
    assert.equal(png.status, 200);
    assert.match(
      png.headers.get("content-disposition") ?? "",
      new RegExp(`r-${keys.rosaLink}-1024\\.png`),
    );
    const { data, info } = await sharp(Buffer.from(await png.arrayBuffer()))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(
      decodeQR({
        width: info.width,
        height: info.height,
        data: new Uint8Array(data),
      }),
      `${site}/r/${keys.rosaLink}?qr`,
    );
    const svg = await call(
      "GET",
      `/api/admin/links/${named.id}/qr.svg?download`,
      admin.cookie,
    );
    assert.equal(svg.status, 200);
    assert.match(
      svg.headers.get("content-disposition") ?? "",
      new RegExp(`r-${keys.rosaLink}\\.svg`),
    );
    const qr = await ok<{ result: { encodes: string; url: string } }>(
      await tool("get_link_qr_code", admin.cookie, { link: keys.rosaLink }),
    );
    assert.equal(qr.result.encodes, `${site}/r/${keys.rosaLink}?qr`);

    // --- Analytics → Links names them ---------------------------------------
    const today = new Date().toISOString().slice(0, 10);
    await db
      .insert(schema.shortLinkDays)
      .values([
        { linkId: named.id, day: today, clicks: 50_000, uniqueClicks: 1 },
        { linkId: sampleLink.id, day: today, clicks: 49_999, uniqueClicks: 1 },
      ])
      .onConflictDoUpdate({
        target: [schema.shortLinkDays.linkId, schema.shortLinkDays.day],
        set: { clicks: sql`excluded.clicks` },
      });
    const report = await ok<LinksReport>(
      await call("GET", "/api/admin/analytics/links?days=30", admin.cookie),
    );
    const reported = report.byClicks.find((row) => row.id === named.id);
    assert.equal(reported?.affiliate?.name, `Rosa Fairweather ${suffix}`);
    assert.equal(
      report.byClicks.find((row) => row.id === menu.link.id)?.affiliate ?? null,
      null,
    );

    // --- A read-only account sees the demo's sample affiliate's alone -------
    const seen = await list(viewer.cookie);
    assert.ok(!seen.links.some((link) => link.affiliate?.id === ids.rosa));
    assert.ok(seen.links.some((link) => link.id === sampleLink.id));
    assert.ok(seen.links.some((link) => link.id === menu.link.id));
    const seenTheirs = await list(viewer.cookie, "&kind=affiliates");
    assert.ok(
      seenTheirs.links.every((link) => link.affiliate?.id !== ids.rosa),
    );
    assert.ok(
      !(
        await ok<ShortLinkList>(
          await call(
            "GET",
            `/api/admin/links?q=fairweather&archived=false`,
            viewer.cookie,
          ),
        )
      ).links.some((link) => link.affiliate?.id === ids.rosa),
    );
    for (const path of [
      `/api/admin/links/${named.id}`,
      `/api/admin/links/${named.id}/stats`,
      `/api/admin/links/${named.id}/qr.svg`,
      `/api/admin/links/${named.id}/qr.png`,
      `/api/admin/links/${main.id}/qr.pdf`,
    ])
      assert.equal(
        (await call("GET", path, viewer.cookie)).status,
        404,
        `${path} is hidden from a viewer`,
      );
    const sampleDetail = await ok<LinkDetail>(
      await call("GET", `/api/admin/links/${sampleLink.id}`, viewer.cookie),
    );
    assert.equal(sampleDetail.link.affiliate?.id, ids.sample);
    const viewerReport = await ok<LinksReport>(
      await call("GET", "/api/admin/analytics/links?days=30", viewer.cookie),
    );
    assert.ok(!viewerReport.byClicks.some((row) => row.id === named.id));
    assert.ok(viewerReport.byClicks.some((row) => row.id === sampleLink.id));
    assert.doesNotMatch(JSON.stringify(viewerReport), /Fairweather/);
    // The tools are the same.
    const listed = await ok<{ result: { links: { id: string }[] } }>(
      await tool("list_links", viewer.cookie, { kind: "affiliates" }),
    );
    assert.ok(!listed.result.links.some((link) => link.id === named.id));
    assert.doesNotMatch(JSON.stringify(listed), /Fairweather/);
    for (const name of ["get_link_stats", "get_link_qr_code"])
      for (const ref of [named.id, keys.rosaLink])
        assert.equal(
          (await tool(name, viewer.cookie, { link: ref })).status,
          404,
          `${name} ${ref}`,
        );
    assert.equal(
      (await tool("get_link_stats", viewer.cookie, { link: sampleLink.id }))
        .status,
      200,
    );
    // The export is the site's own links, for anyone.
    const csv = await call("GET", "/api/admin/links/export.csv", admin.cookie);
    const exported = await csv.text();
    assert.match(exported, new RegExp(`menu-${suffix}`));
    assert.doesNotMatch(exported, new RegExp(keys.rosaLink));
    assert.doesNotMatch(exported, new RegExp(keys.sample));

    // --- In step with Admin → Affiliates ------------------------------------
    // Where they go follows the affiliate's link and their group.
    await db
      .update(schema.affiliateLinks)
      .set({ destination: "/features" })
      .where(eq(schema.affiliateLinks.id, ids.rosaLink));
    await db
      .update(schema.affiliateGroups)
      .set({ landingPath: "/welcome" })
      .where(eq(schema.affiliateGroups.id, groupId));
    const moved = await list(admin.cookie);
    assert.equal(byKey(moved.links, keys.rosaLink).destination, "/features");
    assert.equal(byKey(moved.links, keys.rosa).destination, "/welcome");

    // Suspended, their links stop working: archived here, numbers kept, and
    // a visit no longer counts.
    await db
      .update(schema.affiliates)
      .set({ status: "suspended" })
      .where(eq(schema.affiliates.id, ids.rosa));
    const suspended = await list(admin.cookie);
    assert.ok(!suspended.links.some((link) => link.affiliate?.id === ids.rosa));
    const archived = await list(admin.cookie, "&archived=true");
    const archivedNamed = byKey(archived.links, keys.rosaLink);
    assert.equal(archivedNamed.id, named.id);
    assert.equal(archivedNamed.archived, true);
    assert.ok(archivedNamed.total >= 2);
    const home = await visit(`/r/${keys.rosaLink}`);
    assert.equal(home.headers.get("location"), `${site}/`);
    await settle();
    assert.equal((await clicksOf(named.id)).length, 2);

    // Approved again, the same links come back.
    await db
      .update(schema.affiliates)
      .set({ status: "approved" })
      .where(eq(schema.affiliates.id, ids.rosa));
    const back = await list(admin.cookie);
    assert.equal(byKey(back.links, keys.rosaLink).id, named.id);
    assert.equal(byKey(back.links, keys.rosa).id, main.id);

    // A named link deleted: archived here; the main link stays.
    await db
      .update(schema.affiliateLinks)
      .set({ deletedAt: new Date() })
      .where(eq(schema.affiliateLinks.id, ids.rosaLink));
    const deleted = await list(admin.cookie);
    assert.ok(!deleted.links.some((link) => link.id === named.id));
    assert.ok(deleted.links.some((link) => link.id === main.id));

    // --- The short domain still sends an affiliate's key to /r/ -------------
    await db.delete(schema.shortLinkDomains);
    await db.insert(schema.shortLinkDomains).values({
      host: shortHost,
      state: "live",
      liveAt: new Date(),
    });
    const onDomain = createApp(db, auth, env);
    for (const key of [keys.rosa, `menu-${suffix}`]) {
      const answer = await onDomain.request(`http://${shortHost}/${key}`, {
        redirect: "manual",
      });
      assert.equal(
        answer.headers.get("location"),
        key === keys.rosa ? `${site}/r/${key}` : `${site}/go/${key}`,
        key,
      );
    }
  } finally {
    await db.delete(schema.shortLinkDomains);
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
    await db
      .delete(schema.affiliates)
      .where(inArray(schema.affiliates.id, Object.values(ids)));
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, groupId));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
