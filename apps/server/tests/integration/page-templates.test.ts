import assert from "node:assert/strict";
import test from "node:test";
import { pageTemplateLimits } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// Page templates (PRD 80, part H), against a database.
test("a page saved as a template starts new pages, and only admins manage templates", {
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
  const pageIds: string[] = [];
  const templateIds: string[] = [];

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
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
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }

  try {
    const admin = await signup("template-admin");
    const member = await signup("template-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const content = {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: ["hero", "pricing", "secret"],
      },
      hero: {
        type: { resolvedName: "Heading" },
        props: { text: `Launch ${suffix}`, level: 1 },
        nodes: [],
        parent: "ROOT",
        custom: { displayName: "Hero" },
      },
      pricing: {
        type: { resolvedName: "Heading" },
        props: { text: "Plans", level: 2 },
        nodes: [],
        parent: "ROOT",
      },
      secret: {
        type: { resolvedName: "Heading" },
        props: { text: "Hidden", level: 2 },
        nodes: [],
        parent: "ROOT",
        hidden: true,
      },
    };
    const source = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Launch page",
        slug: `launch-${suffix}`,
      }),
      201,
    );
    pageIds.push(source.id);
    await ok(
      await call("PATCH", `/api/admin/pages/${source.id}`, admin.cookie, {
        content,
        description: "Only for this page",
        headCode: '<meta name="launch" content="1">',
        shareImage: "/launch.png",
        noindex: true,
        inSiteSearch: false,
      }),
    );
    await ok(
      await call(
        "PUT",
        `/api/admin/pages/${source.id}/password`,
        admin.cookie,
        {
          password: `template-pass-${suffix}`,
        },
      ),
    );

    // Only admins see or change templates.
    assert.equal(
      (await call("GET", "/api/admin/page-templates", member.cookie)).status,
      403,
    );
    assert.equal((await call("GET", "/api/admin/page-templates")).status, 401);
    assert.equal(
      (
        await call("POST", "/api/admin/page-templates", member.cookie, {
          pageId: source.id,
        })
      ).status,
      403,
    );

    // Refused: no such page, a name too long, the header.
    assert.equal(
      (
        await call("POST", "/api/admin/page-templates", admin.cookie, {
          pageId: `missing-${suffix}`,
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/page-templates", admin.cookie, {
          pageId: source.id,
          name: "x".repeat(pageTemplateLimits.name + 1),
        })
      ).status,
      400,
    );
    const headerId = crypto.randomUUID();
    const [existingHeader] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, "site-header"));
    if (!existingHeader) {
      await db.insert(schema.pages).values({
        id: headerId,
        slug: "site-header",
        title: "Header",
        content: {},
      });
      pageIds.push(headerId);
    }
    assert.equal(
      (
        await call("POST", "/api/admin/page-templates", admin.cookie, {
          pageId: existingHeader?.id ?? headerId,
        })
      ).status,
      400,
    );

    // Named for the page by default, with its visible sections.
    const saved = await ok(
      await call("POST", "/api/admin/page-templates", admin.cookie, {
        pageId: source.id,
      }),
      201,
    );
    templateIds.push(saved.id);
    assert.equal(saved.name, "Launch page");
    assert.equal(saved.description, "");
    assert.deepEqual(saved.sections, ["Hero", "Heading"]);
    const listed = await ok(
      await call("GET", "/api/admin/page-templates", admin.cookie),
    );
    assert.equal(listed.templates[0].id, saved.id, "newest first");
    const [row] = await db
      .select()
      .from(schema.pageTemplates)
      .where(eq(schema.pageTemplates.id, saved.id));
    assert.deepEqual(row?.settings, {
      headCode: '<meta name="launch" content="1">',
      noindex: true,
      inSiteSearch: false,
    });
    assert.ok(!JSON.stringify(row).includes("template-pass"), "no password");
    assert.ok(!JSON.stringify(row).includes("launch.png"), "no share image");

    // A title longer than a template's name is cut to fit.
    const longTitle = `${"Spring launch ".repeat(9)}end`;
    const long = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: longTitle,
        slug: `long-${suffix}`,
      }),
      201,
    );
    pageIds.push(long.id);
    const longSaved = await ok(
      await call("POST", "/api/admin/page-templates", admin.cookie, {
        pageId: long.id,
      }),
      201,
    );
    templateIds.push(longSaved.id);
    assert.equal(
      longSaved.name,
      longTitle.slice(0, pageTemplateLimits.name).trim(),
    );

    // Later edits to the page leave the template as it was.
    await ok(
      await call("PATCH", `/api/admin/pages/${source.id}`, admin.cookie, {
        content: { ...content, ROOT: { ...content.ROOT, nodes: ["pricing"] } },
      }),
    );

    // A new page starts from it: its content and settings, its own
    // address, no password, a draft.
    const started = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Second launch",
        slug: `second-${suffix}`,
        templateId: saved.id,
      }),
      201,
    );
    pageIds.push(started.id);
    assert.equal(started.title, "Second launch");
    assert.equal(started.slug, `second-${suffix}`);
    assert.equal(started.status, "draft");
    assert.equal(started.passwordProtected, false);
    assert.equal(started.description, "");
    assert.equal(started.shareImage, "");
    assert.equal(started.headCode, '<meta name="launch" content="1">');
    assert.equal(started.noindex, true);
    assert.equal(started.inSiteSearch, false);
    assert.deepEqual(started.content.ROOT.nodes, ["hero", "pricing", "secret"]);
    assert.equal(started.content.hero.props.text, `Launch ${suffix}`);

    // Renamed and described; nothing to change is refused.
    const renamed = await ok(
      await call(
        "PATCH",
        `/api/admin/page-templates/${saved.id}`,
        admin.cookie,
        { name: "  Launch layout  ", description: "For product launches" },
      ),
    );
    assert.equal(renamed.name, "Launch layout");
    assert.equal(renamed.description, "For product launches");
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/page-templates/${saved.id}`,
          admin.cookie,
          {},
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/page-templates/missing-${suffix}`,
          admin.cookie,
          { name: "Nope" },
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/page-templates/${saved.id}`,
          member.cookie,
          { name: "Mine" },
        )
      ).status,
      403,
    );

    // At most fifty.
    const [counted] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.pageTemplates);
    const room = pageTemplateLimits.count - (counted?.count ?? 0);
    const fillers = Array.from({ length: Math.max(room, 0) }, (_, at) => ({
      id: `filler-${suffix}-${at}`,
      name: `Filler ${at}`,
      content: {},
      sections: [],
      settings: { headCode: "", noindex: false, inSiteSearch: true },
    }));
    if (fillers.length) {
      await db.insert(schema.pageTemplates).values(fillers);
      templateIds.push(...fillers.map((filler) => filler.id));
    }
    const full = await call("POST", "/api/admin/page-templates", admin.cookie, {
      pageId: source.id,
    });
    assert.equal(full.status, 409, await full.clone().text());
    assert.match((await full.json()).error.message, /Delete one/);
    if (fillers.length)
      await db.delete(schema.pageTemplates).where(
        inArray(
          schema.pageTemplates.id,
          fillers.map((filler) => filler.id),
        ),
      );

    // Deleted, it's gone; pages started from it stay.
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/page-templates/${saved.id}`,
          member.cookie,
        )
      ).status,
      403,
    );
    await ok(
      await call(
        "DELETE",
        `/api/admin/page-templates/${saved.id}`,
        admin.cookie,
      ),
      204,
    );
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/page-templates/${saved.id}`,
          admin.cookie,
        )
      ).status,
      404,
    );
    const gone = await call("POST", "/api/admin/pages", admin.cookie, {
      title: "Third launch",
      slug: `third-${suffix}`,
      templateId: saved.id,
    });
    assert.equal(gone.status, 404, await gone.clone().text());
    const [third] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, `third-${suffix}`));
    assert.equal(third, undefined, "no page made");
    assert.equal(
      (await call("GET", `/api/admin/pages/${started.id}`, admin.cookie))
        .status,
      200,
    );

    // Every change is audited.
    const actions = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          inArray(schema.auditLog.action, [
            "page.template_saved",
            "page.template_updated",
            "page.template_deleted",
          ]),
        ),
      );
    assert.deepEqual([...new Set(actions.map((item) => item.action))].sort(), [
      "page.template_deleted",
      "page.template_saved",
      "page.template_updated",
    ]);
  } finally {
    if (templateIds.length)
      await db
        .delete(schema.pageTemplates)
        .where(inArray(schema.pageTemplates.id, templateIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
