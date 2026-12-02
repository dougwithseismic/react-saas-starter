import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { comingSoonSlug, maintenanceSlug } from "@repo/contracts";
import { and, createDatabase, desc, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createSiteStatus } from "../../src/modules/site-status/service.js";

// Coming soon and maintenance mode (PRD 92), against a database: who
// switches it, what visitors and search engines get, what stays open, who
// sees the real site, the waitlist and the launch at a set time.
test("the site switches to coming soon or maintenance, and back, with everything else left open", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  // The web app's index.html, served as the web service would; there's no
  // render bundle, so pages render as the shell: the statuses and headers
  // are what's under test here, and the pages API the content.
  const template = createServer((request, response) => {
    if (request.url?.endsWith("index.html")) {
      response.setHeader("content-type", "text/html");
      response.end(
        '<!doctype html><html><head><title>Site</title></head><body><div id="root"></div></body></html>',
      );
    } else {
      response.setHeader("content-type", "application/json");
      response.end("{}");
    }
  });
  await new Promise<void>((resolve) =>
    template.listen(0, "127.0.0.1", resolve),
  );
  const port = (template.address() as AddressInfo).port;
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WEB_TEMPLATE_URL: `http://127.0.0.1:${port}`,
    WEB_SSR_ENTRY: "/nowhere/entry-server.js",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  // The service's clock moves on for the launch; nothing is cached.
  let shift = 0;
  const siteStatus = createSiteStatus(db, {
    audit: createAudit(db),
    now: () => new Date(Date.now() + shift),
    ttl: 0,
    timeZone: async () => "Europe/Berlin",
  });
  // What hooks would hear (site.status_changed, PRD 105 part B2).
  const statusChanges: { from: string; to: string }[] = [];
  siteStatus.onStatusChanged((change) => statusChanges.push(change));
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    siteStatus,
  );
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const pageIds: string[] = [];
  const filePaths: string[] = [];
  const emails: string[] = [];
  const [statusBefore] = await db.select().from(schema.siteStatus);
  const [toolBefore] = await db
    .select()
    .from(schema.agentToolSettings)
    .where(eq(schema.agentToolSettings.name, "set_site_status"));

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  /** A request from the web service's Caddy, for a page's HTML. */
  const visit = (path: string, cookie?: string) =>
    call("GET", path, cookie, undefined, { "X-Render-Request": "1" });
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
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    if (role) {
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    }
    return { cookie, id: result.user.id as string };
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }
  async function publishedPage(cookie: string, slug: string, title: string) {
    const page = await ok(
      await call("POST", "/api/admin/pages", cookie, { title, slug }),
      201,
    );
    pageIds.push(page.id);
    await ok(await call("POST", `/api/admin/pages/${page.id}/publish`, cookie));
    return page as { id: string; slug: string };
  }
  async function shown(path: string, cookie?: string, query = "") {
    const response = await call(
      "GET",
      `/api/pages?path=${encodeURIComponent(path)}${query}`,
      cookie,
    );
    return {
      status: response.status,
      cache: response.headers.get("cache-control"),
      body: (await response.json()) as {
        page: { slug: string; noindex?: boolean; shareImage?: string };
        header: unknown;
        footer: unknown;
        site?: { shareImage?: string };
        siteStatus?: { mode: string; timeZone: string; backBy: string | null };
      },
    };
  }
  async function publicStatus(cookie?: string, query = "") {
    return ok(await call("GET", `/api/site/status${query}`, cookie));
  }
  async function lastAudit(action: string) {
    const [row] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, action))
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    return row;
  }
  const setStatus = (cookie: string | undefined, body: unknown) =>
    call("PUT", "/api/admin/site/status", cookie, body);
  const inHours = (hours: number) =>
    new Date(Date.now() + hours * 3_600_000).toISOString();

  try {
    await db.delete(schema.siteStatus);
    const admin = await signup("status-admin", "admin");
    const viewer = await signup("status-viewer", "viewer");
    const member = await signup("status-member");
    const normal = await publishedPage(
      admin.cookie,
      `about-${suffix}`,
      "About",
    );
    const legal = await publishedPage(
      admin.cookie,
      `legal/terms-${suffix}`,
      "Terms",
    );
    const kept = await publishedPage(admin.cookie, `jobs-${suffix}`, "Jobs");
    const wellKnown = `/.well-known/status-${suffix}.txt`;
    const topFile = `/status-${suffix}.txt`;
    for (const path of [wellKnown, topFile]) {
      await ok(
        await call("PUT", "/api/admin/site/files", admin.cookie, {
          path,
          content: `file ${suffix}`,
        }),
      );
      filePaths.push(path);
    }

    // Live: everyone sees the site, and pages are kept briefly as usual.
    assert.deepEqual(await publicStatus(), { mode: "live", closed: false });
    const livePage = await visit(`/${normal.slug}`);
    assert.equal(livePage.status, 200);
    assert.equal(
      livePage.headers.get("cache-control"),
      "public, max-age=0, must-revalidate",
    );
    assert.equal((await shown(`/${normal.slug}`)).body.page.slug, normal.slug);
    // The system pages have no address of their own.
    assert.equal((await shown("/maintenance")).status, 404);
    assert.equal((await shown("/coming-soon")).status, 404);
    assert.equal((await shown(`/${comingSoonSlug}`)).status, 404);
    assert.equal((await shown(`/nothing-${suffix}`)).status, 404);
    // So an ordinary page can live at /coming-soon: it's listed, shown and
    // deleted like any other, and never stands in for the site.
    const namesake = await publishedPage(
      admin.cookie,
      "coming-soon",
      "Coming soon",
    );
    assert.equal((await shown("/coming-soon")).body.page.slug, "coming-soon");
    assert.ok(
      (await (await call("GET", "/sitemap.xml")).text()).includes(
        "/coming-soon</loc>",
      ),
    );

    // What's always open, as it answers while live.
    const open = [
      ["GET", "/dashboard"],
      ["GET", "/admin/site/status"],
      ["GET", "/api/auth/ok"],
      ["GET", "/api/auth/callback/github?code=x&state=y"],
      ["POST", "/api/billing/webhook"],
      ["GET", "/api/site/consent"],
      ["GET", wellKnown],
      ["GET", topFile],
      ["GET", "/robots.txt"],
      ["GET", "/sitemap.xml"],
      ["GET", `/${legal.slug}`],
    ] as const;
    const answer = async ([method, path]: (typeof open)[number]) => {
      const response = await call(method, path, undefined, undefined, {
        "X-Render-Request": "1",
      });
      return {
        status: response.status,
        retryAfter: response.headers.get("retry-after"),
        body: path.endsWith(".txt") ? await response.text() : null,
      };
    };
    const whileLive = new Map<string, Awaited<ReturnType<typeof answer>>>();
    for (const each of open) whileLive.set(each[1], await answer(each));
    assert.equal(whileLive.get(wellKnown)?.status, 200);
    assert.equal(whileLive.get(`/${legal.slug}`)?.status, 200);
    const robotsLive = await (await call("GET", "/robots.txt")).text();
    const sitemapResponse = await call("GET", "/sitemap.xml");
    assert.equal(
      sitemapResponse.headers.get("cache-control"),
      "public, max-age=300",
    );
    const sitemapLive = await sitemapResponse.text();
    assert.ok(sitemapLive.includes(`/${normal.slug}</loc>`));
    // The feeds and share cards, as they answer while live.
    const feeds = ["/answers/rss.xml", "/changelog/rss.xml"];
    const feedsLive = new Map<string, number>();
    for (const feed of feeds) {
      const response = await call("GET", feed);
      feedsLive.set(feed, response.status);
      assert.notEqual(response.status, 503, feed);
    }
    const cardLive = await call("GET", `/og/${normal.slug}.png`);
    assert.equal(cardLive.status, 200);
    assert.match(cardLive.headers.get("cache-control") ?? "", /^public/);

    // Only owners and admins switch it; the read-only demo sees it.
    assert.equal(
      (await setStatus(undefined, { mode: "maintenance" })).status,
      401,
    );
    assert.equal(
      (await setStatus(member.cookie, { mode: "maintenance" })).status,
      403,
    );
    assert.equal(
      (await setStatus(viewer.cookie, { mode: "maintenance" })).status,
      403,
    );
    const seen = await ok(
      await call("GET", "/api/admin/site/status", viewer.cookie),
    );
    assert.equal(seen.mode, "live");
    assert.equal(seen.timeZone, "Europe/Berlin");
    assert.ok(
      seen.open.some((page: { slug: string }) => page.slug === legal.slug),
    );
    assert.ok(
      !seen.open.some((page: { slug: string }) => page.slug === kept.slug),
    );
    assert.equal(
      (
        await setStatus(admin.cookie, {
          mode: "maintenance",
          launchAt: inHours(1),
        })
      ).status,
      400,
    );

    // Maintenance, back in two hours.
    const backBy = inHours(2);
    const switched = await ok(
      await setStatus(admin.cookie, { mode: "maintenance", backBy }),
    );
    assert.equal(switched.mode, "maintenance");
    assert.equal(switched.backBy, backBy);
    assert.equal(switched.changedBy, "status-admin");
    assert.deepEqual(
      statusChanges.map(({ from, to }) => [from, to]),
      [["live", "maintenance"]],
    );
    const changed = await lastAudit("site.status_changed");
    assert.equal(changed?.actorId, admin.id);
    assert.deepEqual(changed?.details, {
      from: "live",
      to: "maintenance",
      mode: "maintenance",
      backBy,
    });
    // Saving it again as it is changes nothing, so hooks hear nothing.
    await ok(await setStatus(admin.cookie, { mode: "maintenance", backBy }));
    assert.equal(statusChanges.length, 1, "a save that changes nothing");

    // Visitors get the maintenance page everywhere, with a 503 and when to
    // come back, kept by no one and never indexed.
    assert.deepEqual(await publicStatus(), {
      mode: "maintenance",
      closed: true,
    });
    for (const path of ["/", `/${normal.slug}`, `/nothing-${suffix}`]) {
      const response = await visit(path);
      assert.equal(response.status, 503, path);
      const retry = Number(response.headers.get("retry-after"));
      assert.ok(retry > 7100 && retry <= 7200, String(retry));
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.get("x-robots-tag"), "noindex");
      assert.match(await response.text(), /<div id="root">/);
      const page = await shown(path);
      assert.equal(page.status, 200, path);
      assert.equal(page.cache, "private, no-store");
      assert.equal(page.body.page.slug, maintenanceSlug);
      assert.equal(page.body.page.noindex, true);
      // Shared, it shows the site's image or the home card, never the card
      // of the page asked for.
      assert.equal(
        page.body.page.shareImage,
        page.body.site?.shareImage || "/og/home.png",
      );
      assert.equal(page.body.header, null);
      assert.equal(page.body.footer, null);
      assert.deepEqual(page.body.siteStatus, {
        mode: "maintenance",
        launchAt: null,
        backBy,
        timeZone: "Europe/Berlin",
      });
    }
    // The app, the API, sign-in, Stripe, files, robots and legal pages
    // answer as they did: no 503 leaks into any of them.
    for (const each of open) {
      const now = await answer(each);
      const before = whileLive.get(each[1]);
      assert.equal(now.status, before?.status, each[1]);
      assert.notEqual(now.status, 503, each[1]);
      assert.equal(now.retryAfter, null, each[1]);
      if (now.body !== null) assert.equal(now.body, before?.body, each[1]);
    }
    assert.equal(await (await call("GET", "/robots.txt")).text(), robotsLive);
    const sitemapClosed = await call("GET", "/sitemap.xml");
    assert.equal(await sitemapClosed.text(), sitemapLive);
    assert.equal(sitemapClosed.headers.get("cache-control"), "no-store");
    // The feeds are the site's: 503 with when to come back, kept by no one.
    for (const feed of feeds) {
      const response = await call("GET", feed);
      assert.equal(response.status, 503, feed);
      assert.ok(Number(response.headers.get("retry-after")) > 7100, feed);
      assert.equal(response.headers.get("cache-control"), "no-store", feed);
      assert.equal(response.headers.get("x-robots-tag"), "noindex", feed);
      const asAdmin = await call("GET", feed, admin.cookie);
      assert.equal(asAdmin.status, feedsLive.get(feed), feed);
      assert.equal(
        asAdmin.headers.get("cache-control"),
        "private, no-store",
        feed,
      );
    }
    // A closed page's card is missing, like one that doesn't exist, and the
    // home card is the site's own; none is kept.
    for (const path of [
      `/og/${normal.slug}.png`,
      `/og/nothing-${suffix}.png`,
    ]) {
      const card = await call("GET", path);
      assert.equal(card.status, 404, path);
      assert.equal(card.headers.get("cache-control"), "no-store", path);
    }
    const homeCard = await call("GET", "/og/home.png");
    assert.equal(homeCard.status, 200);
    assert.equal(homeCard.headers.get("content-type"), "image/png");
    assert.equal(homeCard.headers.get("cache-control"), "no-store");
    // A legal page shows as it is, kept by no one.
    const legalPage = await visit(`/${legal.slug}`);
    assert.equal(legalPage.headers.get("cache-control"), "no-store");
    assert.equal(legalPage.headers.get("x-robots-tag"), null);
    assert.equal((await shown(`/${legal.slug}`)).body.page.slug, legal.slug);
    // A well-known address with no file isn't a page.
    assert.equal((await visit(`/.well-known/none-${suffix}`)).status, 404);

    // Keep open: admins only, then it shows as it is.
    assert.equal((await visit(`/${kept.slug}`)).status, 503);
    const keepOpen = `/api/admin/pages/${kept.id}/keep-open`;
    assert.equal(
      (await call("PUT", keepOpen, viewer.cookie, { keepOpen: true })).status,
      403,
    );
    assert.deepEqual(
      await ok(await call("PUT", keepOpen, admin.cookie, { keepOpen: true })),
      { id: kept.id, slug: kept.slug, keepOpen: true },
    );
    assert.equal(
      (await lastAudit("page.keep_open_changed"))?.targetId,
      kept.id,
    );
    assert.equal((await visit(`/${kept.slug}`)).status, 200);
    assert.equal((await shown(`/${kept.slug}`)).body.page.slug, kept.slug);
    assert.ok(
      (
        await ok(await call("GET", "/api/admin/site/status", admin.cookie))
      ).open.some(
        (page: { slug: string; legal: boolean }) =>
          page.slug === kept.slug && !page.legal,
      ),
    );

    // Admins see the real site from their session; ?view=visitor shows
    // them what visitors see.
    for (const who of [admin]) {
      const real = await visit("/", who.cookie);
      assert.equal(real.status, 200);
      assert.equal(real.headers.get("cache-control"), "private, no-store");
      assert.equal(
        (await shown(`/${normal.slug}`, who.cookie)).body.page.slug,
        normal.slug,
      );
      assert.deepEqual(await publicStatus(who.cookie), {
        mode: "maintenance",
        closed: false,
      });
      assert.deepEqual(await publicStatus(who.cookie, "?view=visitor"), {
        mode: "maintenance",
        closed: true,
      });
      assert.equal((await visit("/?view=visitor", who.cookie)).status, 503);
      assert.equal(
        (await shown(`/${normal.slug}`, who.cookie, "&view=visitor")).body.page
          .slug,
        maintenanceSlug,
      );
    }
    // The read-only demo, which anyone can sign in as, and a signed-in
    // member are visitors.
    for (const who of [viewer, member]) {
      assert.equal((await visit("/", who.cookie)).status, 503);
      assert.equal(
        (await shown(`/${normal.slug}`, who.cookie)).body.page.slug,
        maintenanceSlug,
      );
      assert.deepEqual(await publicStatus(who.cookie), {
        mode: "maintenance",
        closed: true,
      });
    }

    // Whole-site preview links: admins make them, the token is kept only
    // as a hash, and the link lets a browser in until it's revoked.
    const links = "/api/admin/site/preview-links";
    assert.equal((await call("POST", links, viewer.cookie, {})).status, 403);
    assert.equal((await call("GET", links, member.cookie)).status, 403);
    const made = await ok(await call("POST", links, admin.cookie, {}), 201);
    const token = made.path.replace("/api/site/preview/", "");
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    const lasts = Date.parse(made.expiresAt) - Date.now();
    assert.ok(Math.abs(lasts - 7 * 86_400_000) < 60_000);
    const [stored] = await db
      .select()
      .from(schema.sitePreviewLinks)
      .where(eq(schema.sitePreviewLinks.id, made.id));
    assert.equal(
      stored?.tokenHash,
      createHash("sha256").update(token).digest("hex"),
    );
    assert.equal(
      (await lastAudit("site.preview_link_created"))?.actorId,
      admin.id,
    );
    assert.ok(
      !JSON.stringify(
        (await lastAudit("site.preview_link_created"))?.details,
      ).includes(token),
    );
    const opened = await call("GET", made.path);
    assert.equal(opened.status, 302);
    assert.equal(opened.headers.get("location"), "/");
    const setCookie = opened.headers.get("set-cookie") ?? "";
    assert.match(setCookie, /^site_preview=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    const previewCookie = setCookie.split(";")[0] as string;
    assert.equal((await visit("/", previewCookie)).status, 200);
    // The demo sees the real site with a preview link, as anyone does.
    assert.equal(
      (await visit("/", `${viewer.cookie}; ${previewCookie}`)).status,
      200,
    );
    assert.equal(
      (await shown(`/${normal.slug}`, previewCookie)).body.page.slug,
      normal.slug,
    );
    assert.deepEqual(await publicStatus(previewCookie), {
      mode: "maintenance",
      closed: false,
    });
    // A wrong token sets nothing.
    const wrong = await call("GET", `/api/site/preview/${"x".repeat(43)}`);
    assert.equal(wrong.status, 302);
    assert.equal(wrong.headers.get("set-cookie"), null);
    assert.equal(
      (await ok(await call("GET", links, viewer.cookie))).links.length >= 1,
      true,
    );
    assert.equal(
      (await call("DELETE", `${links}/${made.id}`, viewer.cookie)).status,
      403,
    );
    await ok(await call("DELETE", `${links}/${made.id}`, admin.cookie), 204);
    assert.equal(
      (await lastAudit("site.preview_link_revoked"))?.actorId,
      admin.id,
    );
    assert.equal((await visit("/", previewCookie)).status, 503);
    assert.equal(
      (await call("GET", made.path)).headers.get("set-cookie"),
      null,
    );

    // Coming soon, launching in an hour: the home page answers 200 and may
    // be listed; every other address shows it too, unlisted.
    const launchAt = inHours(1);
    await ok(await setStatus(admin.cookie, { mode: "coming-soon", launchAt }));
    const home = await visit("/");
    assert.equal(home.status, 200);
    assert.equal(home.headers.get("cache-control"), "no-store");
    assert.equal(home.headers.get("x-robots-tag"), null);
    assert.equal(home.headers.get("retry-after"), null);
    const other = await visit(`/${normal.slug}`);
    assert.equal(other.status, 200);
    assert.equal(other.headers.get("x-robots-tag"), "noindex");
    const homePage = await shown("/");
    assert.equal(homePage.body.page.slug, comingSoonSlug);
    assert.equal(homePage.body.page.noindex, false);
    assert.equal(homePage.body.siteStatus?.mode, "coming-soon");
    assert.equal((await shown(`/${normal.slug}`)).body.page.noindex, true);
    // Search engines hear of the home page only, with none of the real
    // pages' words; robots stand.
    const sitemapSoon = await call("GET", "/sitemap.xml");
    assert.equal(sitemapSoon.headers.get("cache-control"), "no-store");
    const sitemap = await sitemapSoon.text();
    assert.ok(sitemap.includes("<loc>http://localhost:4300/</loc>"));
    assert.ok(!sitemap.includes(`/${normal.slug}</loc>`));
    assert.equal(sitemap.match(/<loc>/g)?.length, 1);
    const llms = await (await call("GET", "/llms-full.txt")).text();
    assert.ok(!llms.includes(normal.slug));
    assert.equal(await (await call("GET", "/robots.txt")).text(), robotsLive);
    for (const each of open) {
      if (each[1] === "/sitemap.xml") continue;
      const now = await answer(each);
      assert.equal(now.status, whileLive.get(each[1])?.status, each[1]);
    }
    // Before launch, the feeds aren't out yet.
    for (const feed of feeds) {
      const response = await call("GET", feed);
      assert.equal(response.status, 404, feed);
      assert.equal(response.headers.get("cache-control"), "no-store", feed);
    }
    // The page at /coming-soon is one more page visitors can't see yet.
    assert.equal((await shown("/coming-soon")).body.page.slug, comingSoonSlug);

    // The waitlist signs up through the audience's own path, with its
    // consent line; without one, nobody is added.
    const waiting = `waiting-${suffix}@example.com`;
    emails.push(waiting);
    assert.equal(
      (
        await call("POST", "/api/audience/subscribe", undefined, {
          email: waiting,
          source: "waitlist",
          consent: "",
          elapsedMs: 4000,
          nickname: "",
        })
      ).status,
      400,
    );
    assert.deepEqual(
      await ok(
        await call("POST", "/api/audience/subscribe", undefined, {
          email: waiting,
          source: "waitlist",
          consent: "Email me when it opens.",
          page: "/",
          elapsedMs: 4000,
          nickname: "",
        }),
      ),
      { result: "sent" },
    );
    const [subscriber] = await db
      .select()
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, waiting));
    assert.equal(subscriber?.source, "waitlist");
    assert.equal(subscriber?.status, "pending");
    assert.equal(subscriber?.consentText, "Email me when it opens.");

    // Agent tools: the same role checks, recorded as the agent's.
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/set_site_status",
        admin.cookie,
        {
          enabled: true,
        },
      ),
    );
    const read = await ok(
      await call("POST", "/api/agent/tools/get_site_status", viewer.cookie, {
        input: {},
      }),
    );
    assert.equal(read.result.mode, "coming-soon");
    assert.equal(read.result.launchAt, launchAt);
    assert.match(read.result.launchLabel, / CET on | CEST on /);
    assert.notEqual(
      (
        await call("POST", "/api/agent/tools/set_site_status", viewer.cookie, {
          input: { mode: "live" },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call("POST", "/api/agent/tools/set_site_status", member.cookie, {
          input: { mode: "live" },
        })
      ).status,
      403,
    );
    assert.equal((await siteStatus.current()).mode, "coming-soon");

    // The launch time passes: one check takes the site live, as the admin
    // who set it, and a second does nothing.
    shift = 2 * 3_600_000;
    assert.equal(await siteStatus.launchDue(), true);
    assert.equal(await siteStatus.launchDue(), false);
    shift = 0;
    assert.deepEqual(await publicStatus(), { mode: "live", closed: false });
    const launched = await lastAudit("site.status_changed");
    assert.equal(launched?.actorId, admin.id);
    assert.deepEqual(launched?.details, {
      from: "coming-soon",
      to: "live",
      scheduled: true,
      launchAt,
    });
    const back = await visit(`/${normal.slug}`);
    assert.equal(back.status, 200);
    assert.equal(
      back.headers.get("cache-control"),
      "public, max-age=0, must-revalidate",
    );
    assert.ok(
      (await (await call("GET", "/sitemap.xml")).text()).includes(
        `/${normal.slug}</loc>`,
      ),
    );
    for (const feed of feeds)
      assert.equal((await call("GET", feed)).status, feedsLive.get(feed), feed);
    // The page at /coming-soon is its owner's again, and goes like any page.
    assert.equal((await shown("/coming-soon")).body.page.slug, "coming-soon");
    await ok(
      await call("DELETE", `/api/admin/pages/${namesake.id}`, admin.cookie),
      204,
    );
    assert.equal((await shown("/coming-soon")).status, 404);

    // An agent switches it to maintenance for an admin, and back.
    const byAgent = await ok(
      await call("POST", "/api/agent/tools/set_site_status", admin.cookie, {
        input: { mode: "maintenance" },
      }),
    );
    assert.equal(byAgent.result.mode, "maintenance");
    assert.equal((await visit("/")).status, 503);
    const agentAudit = await lastAudit("site.status_changed");
    assert.equal(agentAudit?.actorId, admin.id);
    assert.equal(
      (agentAudit?.details as { source?: string } | null)?.source,
      "agent",
    );
    // Going live by hand.
    const live = await ok(await setStatus(admin.cookie, { mode: "live" }));
    assert.equal(live.mode, "live");
    assert.equal(live.backBy, null);
    assert.equal((await visit("/")).status, 200);
    assert.equal((await shown("/maintenance")).status, 404);
  } finally {
    await db.delete(schema.siteStatus);
    if (statusBefore) await db.insert(schema.siteStatus).values(statusBefore);
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, "set_site_status"));
    if (toolBefore)
      await db.insert(schema.agentToolSettings).values(toolBefore);
    if (users.length)
      await db
        .delete(schema.sitePreviewLinks)
        .where(inArray(schema.sitePreviewLinks.createdBy, users));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (filePaths.length)
      await db
        .delete(schema.siteFiles)
        .where(inArray(schema.siteFiles.path, filePaths));
    if (emails.length)
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.email, emails));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await new Promise((resolve) => template.close(resolve));
  }
});

// The system pages can't be deleted, only edited.
test("the coming soon and maintenance pages can't be deleted", {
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
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  let userId: string | null = null;
  const made: string[] = [];
  try {
    const response = await auth.api.signUpEmail({
      body: {
        email: `system-pages-${suffix}@example.com`,
        name: "system-pages",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    const result = await response.json();
    userId = result.user.id as string;
    const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, userId));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, userId));
    const request = (method: string, path: string, body?: unknown) =>
      app.request(path, {
        method,
        headers: {
          "content-type": "application/json",
          origin: env.APP_ORIGIN,
          cookie,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    for (const slug of [comingSoonSlug, maintenanceSlug]) {
      // No page can be made at their slugs, so the template's are added
      // here when the database has none.
      assert.equal(
        (await request("POST", "/api/admin/pages", { title: slug, slug }))
          .status,
        400,
      );
      let [page] = await db
        .select({ id: schema.pages.id })
        .from(schema.pages)
        .where(eq(schema.pages.slug, slug));
      if (!page) {
        [page] = await db
          .insert(schema.pages)
          .values({
            id: crypto.randomUUID(),
            slug,
            title: slug,
            content: {
              ROOT: { type: { resolvedName: "Page" }, nodes: [], props: {} },
            },
          })
          .onConflictDoNothing({ target: schema.pages.slug })
          .returning({ id: schema.pages.id });
        if (page) made.push(page.id);
        else
          [page] = await db
            .select({ id: schema.pages.id })
            .from(schema.pages)
            .where(eq(schema.pages.slug, slug));
      }
      assert.ok(page, slug);
      const refused = await request("DELETE", `/api/admin/pages/${page.id}`);
      assert.equal(refused.status, 400, slug);
      assert.match(
        ((await refused.json()) as { error: { message: string } }).error
          .message,
        /can't be deleted/,
      );
      const still = await db
        .select({ id: schema.pages.id })
        .from(schema.pages)
        .where(and(eq(schema.pages.id, page.id), eq(schema.pages.slug, slug)));
      assert.equal(still.length, 1);
    }
  } finally {
    if (made.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, made));
    if (userId) await db.delete(schema.user).where(eq(schema.user.id, userId));
    await pool.end();
  }
});
