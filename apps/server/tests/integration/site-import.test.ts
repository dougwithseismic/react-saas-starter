/*
 * Agents import an existing site (PRD 66) against a real database.
 * `import_page` is off until an admin turns it on, waits in Approval mode,
 * refuses a section that doesn't fit with the field to fix and a taken
 * address, and saves an unpublished page marked as imported. Once reviewed,
 * the old address can redirect to it in one step, answering 301 when the
 * page is published.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("agents import pages from an existing site as drafts", {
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
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const slugPrefix = `imported-${suffix}`;

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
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
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signUp(name: string, role: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `tests-${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    const signedUp = await response.json();
    users.push(signedUp.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, signedUp.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, signedUp.user.id));
    return { id: signedUp.user.id as string, cookie };
  }

  try {
    const admin = await signUp("admin", "admin");
    const viewer = await signUp("viewer", "viewer");
    const cookie = admin.cookie;
    const run = async (name: string, input: unknown, as = cookie) => {
      const reply = await call("POST", `/api/agent/tools/${name}`, as, {
        input,
      });
      return { status: reply.status, body: await reply.json() };
    };
    const setMode = (mode: string) =>
      call("PATCH", "/api/admin/agent-tools/import_page", cookie, {
        mode,
      }).then((reply) => ok(reply));
    const listed = async (as: string) =>
      (
        (await ok(await call("GET", "/api/agent/tools", as))) as {
          tools: { name: string }[];
        }
      ).tools.map((tool) => tool.name);

    const oldHost = `old-${suffix}.example`;
    const page = {
      sourceUrl: `https://${oldHost}/company/about-us/`,
      title: "About us",
      slug: `${slugPrefix}/about`,
      description: "Who we are.",
      sections: [
        {
          block: "PageHero",
          props: {
            variant: "kicker",
            image: { src: `https://${oldHost}/team.jpg`, alt: "The team" },
            kicker: "Company",
            title: "About us",
            text: "We help small teams ship.",
            cta: { label: "Work with us", href: `https://${oldHost}/contact` },
          },
        },
        {
          block: "FeatureGrid",
          props: {
            title: "What we value",
            items: [{ icon: "zap", title: "Speed", text: "We ship weekly." }],
          },
        },
        {
          block: "Article",
          props: {
            markdown: `## Our story\n\n![Office](https://${oldHost}/office.png)\n\n![Map](/wp-content/map.png)\n\nFounded in 2019.`,
          },
        },
      ],
    };

    // The catalogue is on (it reads); import_page is off and hidden.
    const blocks = await run("list_blocks", {});
    assert.equal(blocks.status, 200, JSON.stringify(blocks.body));
    assert.ok(
      blocks.body.result.blocks.some(
        (block: { name: string }) => block.name === "FeatureGrid",
      ),
    );
    assert.equal((await listed(cookie)).includes("import_page"), false);
    assert.equal((await run("import_page", page)).status, 404);

    // Approval: queued, nothing made until an admin approves.
    await setMode("approval");
    const queued = await run("import_page", page);
    assert.equal(queued.status, 200, JSON.stringify(queued.body));
    assert.equal(queued.body.result.status, "pending");
    const before = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(like(schema.pages.slug, `${slugPrefix}%`));
    assert.equal(before.length, 0);
    await ok(
      await call(
        "POST",
        `/api/admin/agent-tools/proposals/${queued.body.result.proposalId}/decline`,
        cookie,
        {},
      ),
    );

    // On: viewers still can't see or call it.
    await setMode("on");
    assert.equal((await listed(viewer.cookie)).includes("import_page"), false);
    assert.equal((await run("import_page", page, viewer.cookie)).status, 403);

    // A section that doesn't fit is refused with the field to fix.
    const misfit = await run("import_page", {
      ...page,
      sections: [
        page.sections[0],
        { block: "FeatureGrid", props: { items: [{ title: ["Speed"] }] } },
      ],
    });
    assert.equal(misfit.status, 400);
    assert.equal(misfit.body.error.code, "INVALID_INPUT");
    assert.match(
      misfit.body.error.message,
      /^sections\.1\.props\.items\.0\.title: FeatureGrid: /,
    );
    const unknownProp = await run("import_page", {
      ...page,
      sections: [{ block: "StatsRow", props: { heading: "Numbers" } }],
    });
    assert.equal(unknownProp.status, 400);
    assert.match(unknownProp.body.error.message, /sections\.0\.props.*heading/);

    // A valid import: an unpublished page, marked as imported.
    const imported = await run("import_page", page);
    assert.equal(imported.status, 200, JSON.stringify(imported.body));
    const result = imported.body.result;
    assert.equal(result.page.status, "draft");
    assert.equal(result.page.path, `/${page.slug}`);
    assert.equal(result.imagesOnOldSite, 3);
    assert.match(result.message, /isn't published/);
    const pageId = result.page.id as string;
    const listing = await ok(await call("GET", "/api/admin/pages", cookie));
    const summary = listing.pages.find(
      (entry: { id: string }) => entry.id === pageId,
    );
    assert.equal(summary.status, "draft");
    assert.equal(summary.importedFrom, page.sourceUrl);
    assert.equal(summary.draftedByAgent, true);
    const saved = await ok(
      await call("GET", `/api/admin/pages/${pageId}`, cookie),
    );
    assert.equal(saved.description, "Who we are.");
    assert.equal(saved.content.ROOT.props.nav, "transparent");
    // Links and images are kept as given.
    const text = JSON.stringify(saved.content);
    assert.ok(text.includes(`https://${oldHost}/team.jpg`));
    assert.ok(text.includes(`https://${oldHost}/contact`));
    // An image path on the old site is its full address there.
    assert.ok(text.includes(`https://${oldHost}/wp-content/map.png`));
    assert.equal(
      (await call("GET", `/api/pages?path=/${page.slug}`)).status,
      404,
    );

    // A taken address is refused; the existing page is untouched.
    const clash = await run("import_page", {
      ...page,
      title: "Another",
      sections: [{ block: "LetsTalk", props: { title: "Hi" } }],
    });
    assert.equal(clash.status, 409);
    assert.equal(clash.body.error.code, "CONFLICT");
    const after = await ok(
      await call("GET", `/api/admin/pages/${pageId}`, cookie),
    );
    assert.equal(after.title, "About us");
    assert.equal(after.updatedAt, saved.updatedAt);

    // An old address that redirects (a renamed page's) keeps working: the
    // import is refused and the redirect stays.
    const redirectedSlug = `${slugPrefix}/old-name`;
    await db
      .insert(schema.pageRedirects)
      .values({ fromPath: `/${redirectedSlug}`, pageId });
    const onRedirect = await run("import_page", {
      ...page,
      slug: redirectedSlug,
    });
    assert.equal(onRedirect.status, 409, JSON.stringify(onRedirect.body));
    assert.equal(onRedirect.body.error.code, "CONFLICT");
    assert.match(onRedirect.body.error.message, /redirects to "About us"/);
    const kept = await db
      .select({ pageId: schema.pageRedirects.pageId })
      .from(schema.pageRedirects)
      .where(eq(schema.pageRedirects.fromPath, `/${redirectedSlug}`));
    assert.deepEqual(kept, [{ pageId }]);

    // A non-ASCII old address, percent-encoded in the source URL.
    const umlaut = `über-uns-${suffix}`;
    const german = await run("import_page", {
      ...page,
      sourceUrl: `https://${oldHost}/${encodeURI(umlaut)}/`,
      title: "Über uns",
      slug: `${slugPrefix}/ueber-uns`,
    });
    assert.equal(german.status, 200, JSON.stringify(german.body));
    const germanId = german.body.result.page.id as string;

    // Off again: hidden and refused.
    await setMode("off");
    assert.equal((await listed(cookie)).includes("import_page"), false);
    assert.equal((await run("import_page", page)).status, 404);

    // After review: one step redirects the old address, live on publish.
    const redirected = await ok(
      await call("POST", `/api/admin/pages/${pageId}/import-redirect`, cookie),
    );
    assert.deepEqual(redirected, {
      from: "/company/about-us",
      to: `/${page.slug}`,
    });
    const moved = () =>
      call("GET", "/api/pages/moved?path=/company/about-us").then((reply) =>
        ok(reply),
      );
    assert.equal((await moved()).to, null);
    await ok(await call("POST", `/api/admin/pages/${pageId}/publish`, cookie));
    assert.equal((await moved()).to, `/${page.slug}`);
    const audit = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, pageId));
    assert.ok(
      audit.some((row) => row.action === "page.import_redirected"),
      JSON.stringify(audit),
    );
    // Saving the same redirect again is fine.
    await ok(
      await call("POST", `/api/admin/pages/${pageId}/import-redirect`, cookie),
    );

    // Stored decoded, the way the server's router reads the address: a full
    // load answers 301, and the app's moved lookup matches either spelling.
    assert.deepEqual(
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${germanId}/import-redirect`,
          cookie,
        ),
      ),
      { from: `/${umlaut}`, to: `/${slugPrefix}/ueber-uns` },
    );
    await ok(
      await call("POST", `/api/admin/pages/${germanId}/publish`, cookie),
    );
    const fullLoad = await app.request(`/${encodeURI(umlaut)}`, {
      headers: { "X-Render-Request": "1" },
    });
    assert.equal(fullLoad.status, 301);
    assert.equal(fullLoad.headers.get("location"), `/${slugPrefix}/ueber-uns`);
    for (const spelling of [`/${umlaut}`, `/${encodeURI(umlaut)}`]) {
      const reply = await ok(
        await call(
          "GET",
          `/api/pages/moved?path=${encodeURIComponent(spelling)}`,
        ),
      );
      assert.equal(reply.to, `/${slugPrefix}/ueber-uns`, spelling);
    }

    const importedPage = async (name: string, from: string) => {
      const made = await ok(
        await call("POST", "/api/admin/pages", cookie, {
          title: name,
          slug: `${slugPrefix}/${name}`,
        }),
        201,
      );
      await db
        .update(schema.pages)
        .set({ importedFrom: from })
        .where(eq(schema.pages.id, made.id));
      return made.id as string;
    };
    const redirectTo = (id: string) =>
      call("POST", `/api/admin/pages/${id}/import-redirect`, cookie);

    // Another page's redirect is never taken over.
    const twin = await importedPage("twin", page.sourceUrl);
    const takeover = await redirectTo(twin);
    assert.equal(takeover.status, 409);
    assert.match((await takeover.json()).error.message, /already redirects/);
    const still = await db
      .select({ pageId: schema.pageRedirects.pageId })
      .from(schema.pageRedirects)
      .where(eq(schema.pageRedirects.fromPath, "/company/about-us"));
    assert.deepEqual(still, [{ pageId }]);

    // A case-only difference is the page's own address, not another's.
    const cased = await importedPage(
      "cased",
      `https://${oldHost}/${slugPrefix}/Cased`,
    );
    assert.deepEqual(await ok(await redirectTo(cased)), {
      from: `/${slugPrefix}/Cased`,
      to: `/${slugPrefix}/cased`,
    });

    // The API's own paths never redirect.
    for (const path of ["health", "r/abc123", "openapi.json", "docs/api"]) {
      const api = await importedPage(
        `api-${path.replace(/\W/g, "-")}`,
        `https://${oldHost}/${path}`,
      );
      assert.equal((await redirectTo(api)).status, 409, path);
    }

    // A page at the old address, or the app's own paths, can't be taken.
    const own = await ok(
      await call("POST", "/api/admin/pages", cookie, {
        title: "Own",
        slug: `${slugPrefix}/own`,
      }),
      201,
    );
    await db
      .update(schema.pages)
      .set({ importedFrom: `https://${oldHost}/${slugPrefix}/own` })
      .where(eq(schema.pages.id, own.id));
    assert.equal(
      (await call("POST", `/api/admin/pages/${own.id}/import-redirect`, cookie))
        .status,
      409,
    );
    await db
      .update(schema.pages)
      .set({ importedFrom: `https://${oldHost}/admin/settings` })
      .where(eq(schema.pages.id, own.id));
    assert.equal(
      (await call("POST", `/api/admin/pages/${own.id}/import-redirect`, cookie))
        .status,
      409,
    );
    await db
      .update(schema.pages)
      .set({ importedFrom: null })
      .where(eq(schema.pages.id, own.id));
    assert.equal(
      (await call("POST", `/api/admin/pages/${own.id}/import-redirect`, cookie))
        .status,
      400,
    );
  } finally {
    await db
      .delete(schema.pageRedirects)
      .where(like(schema.pageRedirects.fromPath, "/company/about-us%"));
    await db
      .delete(schema.pageRedirects)
      .where(like(schema.pageRedirects.fromPath, `%${suffix}%`));
    await db
      .delete(schema.pages)
      .where(like(schema.pages.slug, `${slugPrefix}%`));
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, "import_page"));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
