import assert from "node:assert/strict";
import test from "node:test";
import {
  type ComponentData,
  componentInstanceBlock,
  type PageContent,
  publishedCopy,
  sameTree,
  sampleComponentIds,
  showcaseForms,
  siteTemplate,
  starterPageContent,
  templateComponents,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { templatePoint } from "../../src/modules/pages/template-patch.js";
import { sampleStoreCleanup } from "./sample-store.js";

test("admins manage users and pages; everyone else is refused", {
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
  const installedSlugs: string[] = [];
  // The template adds the sample store to an empty one (PRD 98).
  const removeSamples = await sampleStoreCleanup(db);
  const organisationIds: string[] = [];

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
  // Accounts are made through Better Auth directly: the HTTP sign-up limit is
  // shared with the other suites running at the same time.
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
    const admin = await signup("admin");
    const member = await signup("member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    // Admin changes need a passkey sign-in in the last 15 minutes.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // Signed out, and signed in without the role, nothing admin opens.
    for (const path of [
      "/api/admin/overview",
      "/api/admin/users",
      "/api/admin/organisations",
      "/api/admin/subscriptions",
      "/api/admin/pages",
      "/api/admin/setup",
      "/api/admin/alerts",
      "/api/admin/page-rules",
    ]) {
      assert.equal((await call("GET", path)).status, 401, path);
      assert.equal((await call("GET", path, member.cookie)).status, 403, path);
    }
    assert.equal(
      (
        await call("PATCH", `/api/admin/users/${member.id}`, member.cookie, {
          role: "admin",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/pages", member.cookie, {
          title: "Nope",
          slug: `nope-${suffix}`,
        })
      ).status,
      403,
    );

    const overview = await ok(
      await call("GET", "/api/admin/overview", admin.cookie),
    );
    assert.ok(overview.users >= 2);
    assert.ok(overview.admins >= 1);

    // Search finds by email, escapes wildcards, and pages.
    const found = await ok(
      await call("GET", `/api/admin/users?q=member-${suffix}`, admin.cookie),
    );
    assert.deepEqual(
      found.users.map((user: { id: string }) => user.id),
      [member.id],
    );
    const wildcard = await ok(
      await call("GET", "/api/admin/users?q=%25%25%25", admin.cookie),
    );
    assert.equal(wildcard.total, 0);
    assert.equal(
      (await call("GET", "/api/admin/users?pageSize=500", admin.cookie)).status,
      400,
    );

    // Organisations show members and plan; subscriptions are read only.
    const created = await call(
      "POST",
      "/api/auth/organization/create",
      member.cookie,
      { name: "Acme", slug: `acme-${suffix}` },
    );
    assert.equal(created.status, 200, await created.clone().text());
    const organisationId = (await created.json()).id as string;
    organisationIds.push(organisationId);
    await db.insert(schema.subscriptions).values({
      id: `sub_${suffix}`,
      organizationId: organisationId,
      stripeCustomerId: `cus_${suffix}`,
      plan: "pro",
      status: "active",
      stripeEventAt: new Date(),
    });
    const organisations = await ok(
      await call(
        "GET",
        `/api/admin/organisations?q=acme-${suffix}`,
        admin.cookie,
      ),
    );
    assert.equal(organisations.total, 1);
    assert.equal(organisations.organisations[0].members, 1);
    assert.equal(organisations.organisations[0].plan, "pro");
    assert.equal(organisations.organisations[0].subscriptionStatus, "active");
    const subscriptionList = await ok(
      await call("GET", "/api/admin/subscriptions?q=Acme", admin.cookie),
    );
    assert.ok(
      subscriptionList.subscriptions.some(
        (row: { id: string }) => row.id === `sub_${suffix}`,
      ),
    );
    const memberDetail = await ok(
      await call("GET", `/api/admin/users/${member.id}`, admin.cookie),
    );
    assert.equal(memberDetail.memberships[0].organisationId, organisationId);
    assert.ok(memberDetail.activeSessions >= 1);

    // Roles: admins promote others but never change their own.
    const promoted = await ok(
      await call("PATCH", `/api/admin/users/${member.id}`, admin.cookie, {
        role: "admin",
      }),
    );
    assert.equal(promoted.role, "admin");
    assert.equal(
      (
        await call("PATCH", `/api/admin/users/${admin.id}`, admin.cookie, {
          role: "user",
        })
      ).status,
      409,
    );
    await ok(
      await call("PATCH", `/api/admin/users/${member.id}`, admin.cookie, {
        role: "user",
      }),
    );
    assert.equal(
      (await call("GET", "/api/admin/overview", member.cookie)).status,
      403,
    );
    assert.equal(
      (await call("GET", "/api/admin/users/missing-user", admin.cookie)).status,
      404,
    );

    // Pages: a draft is invisible to visitors until it is published.
    const slug = `launch-${suffix}`;
    const page = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Launch",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    assert.equal(page.status, "draft");
    assert.equal(page.hasUnpublishedChanges, true);
    assert.equal(page.content.ROOT.type.resolvedName, "Page");
    assert.equal((await call("GET", `/api/pages?path=/${slug}`)).status, 404);
    assert.equal(
      (
        await call("POST", "/api/admin/pages", admin.cookie, {
          title: "Taken",
          slug,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/pages", admin.cookie, {
          title: "Bad",
          slug: "Not A Slug",
        })
      ).status,
      400,
    );

    const published = await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    assert.equal(published.status, "published");
    assert.equal(published.hasUnpublishedChanges, false);
    const visible = await ok(await call("GET", `/api/pages?path=/${slug}`));
    assert.equal(visible.page.title, "Launch");

    // Draft edits stay out of the public page until the next publish.
    const content = starterPageContent("Launch");
    content.heading = {
      ...content.heading,
      props: { text: "Launch day", level: 1 },
    } as (typeof content)["heading"];
    const edited = await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        title: "Launch day",
        content,
      }),
    );
    assert.equal(edited.hasUnpublishedChanges, true);
    assert.equal(
      (await ok(await call("GET", `/api/pages?path=/${slug}`))).page.title,
      "Launch",
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const republished = await ok(await call("GET", `/api/pages?path=/${slug}`));
    assert.equal(republished.page.title, "Launch day");
    assert.equal(republished.page.content.heading.props.text, "Launch day");

    // Unsafe links and unknown components are refused.
    const unsafe = starterPageContent("Launch");
    unsafe.cta = {
      ...unsafe.cta,
      props: { label: "Click", href: "javascript:alert(1)" },
    } as (typeof unsafe)["cta"];
    assert.equal(
      (
        await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
          content: unsafe,
        })
      ).status,
      400,
    );
    const unknown = {
      ...starterPageContent("Launch"),
      evil: {
        type: { resolvedName: "Script" },
        props: {},
        nodes: [],
        parent: "ROOT",
      },
    };
    assert.equal(
      (
        await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
          content: unknown,
        })
      ).status,
      400,
    );

    // Pages can sit at nested addresses, but not under the app's own routes.
    const nested = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Nested",
        slug: `/guides-${suffix}/first/`,
      }),
      201,
    );
    pageIds.push(nested.id);
    assert.equal(nested.slug, `guides-${suffix}/first`);
    await ok(
      await call("POST", `/api/admin/pages/${nested.id}/publish`, admin.cookie),
    );
    assert.equal(
      (await ok(await call("GET", `/api/pages?path=/guides-${suffix}/first`)))
        .page.slug,
      `guides-${suffix}/first`,
    );
    for (const reserved of ["admin/pages-x", "api", "sign-in/more"])
      assert.equal(
        (
          await call("POST", "/api/admin/pages", admin.cookie, {
            title: "Reserved",
            slug: reserved,
          })
        ).status,
        400,
        reserved,
      );
    assert.equal(
      (await call("GET", "/api/pages?path=/not%20a%20path")).status,
      404,
    );

    // The site template installs once, published, with the shared parts.
    assert.equal(
      (await call("POST", "/api/admin/pages/template", member.cookie)).status,
      403,
    );
    const templateSlugs = siteTemplate.map((item) => item.slug);
    const formsBefore = await db
      .select({ id: schema.forms.id })
      .from(schema.forms)
      .where(
        inArray(
          schema.forms.id,
          showcaseForms.map((form) => form.id),
        ),
      );
    const installed = await ok(
      await call("POST", "/api/admin/pages/template", admin.cookie),
    );
    installedSlugs.push(...installed.created);
    assert.deepEqual(
      [...installed.created, ...installed.skipped].sort(),
      [...templateSlugs].sort(),
    );
    // Which template the site has, for the site patch (PRD 91).
    const [install] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "page.template_installed"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    assert.equal(install?.details.templatePoint, templatePoint);
    // With the sample components the template's pages are made of (PRD
    // 78, parts A2 and B3), published as the template has them; live, the
    // about page draws its cards, hero and Let's talk from them. This database is shared and keeps
    // its audit log, so whether this install or an earlier one added them
    // varies: tests/integration/sample-components.test.ts installs on a new
    // database and checks the adding.
    const samples = await db
      .select({
        id: schema.siteComponents.id,
        published: schema.siteComponents.published,
        deletedAt: schema.siteComponents.deletedAt,
      })
      .from(schema.siteComponents)
      .where(
        inArray(schema.siteComponents.id, Object.values(sampleComponentIds)),
      )
      .orderBy(schema.siteComponents.id);
    assert.deepEqual(
      samples.map((row) => [
        row.id,
        row.deletedAt,
        sameTree(
          row.published,
          publishedCopy(
            templateComponents.find((each) => each.id === row.id)
              ?.data as ComponentData,
          ),
        ),
      ]),
      Object.values(sampleComponentIds)
        .sort()
        .map((id) => [id, null, true]),
    );
    const shown = await ok(await call("GET", "/api/pages?path=/about"));
    const nodes = Object.values(shown.page.content as PageContent);
    assert.ok(
      !nodes.some((node) => node.type.resolvedName === componentInstanceBlock),
    );
    for (const words of [
      "Checked on the server",
      "Pages without a deploy",
      "The story behind\nthe WithSeismic Starter",
      "Ready to build your product\non the WithSeismic Starter?",
    ])
      assert.equal(
        nodes.filter(
          (node) => node.props.text === words || node.props.title === words,
        ).length,
        1,
        words,
      );
    // The showcases' forms (PRD 106) are in the audit log as the admin.
    const formsAdded = await db
      .select({ targetId: schema.auditLog.targetId })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "form.created"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    assert.deepEqual(
      formsAdded.map((row) => row.targetId).sort(),
      showcaseForms
        .filter((form) => !formsBefore.some((row) => row.id === form.id))
        .map((form) => form.id)
        .sort(),
    );
    const again = await ok(
      await call("POST", "/api/admin/pages/template", admin.cookie),
    );
    assert.deepEqual(again.created, []);
    const home = await ok(await call("GET", "/api/pages?path=/"));
    assert.equal(home.page.slug, "home");
    assert.equal(home.header?.slug, "site-header");
    assert.equal(home.footer?.slug, "site-footer");
    // The parts are not pages of their own.
    assert.equal(
      (await call("GET", "/api/pages?path=/site-header")).status,
      404,
    );
    // Their addresses stay theirs: the header can't move, and no page can
    // take the not-found page's.
    const parts = await ok(await call("GET", "/api/admin/pages", admin.cookie));
    const header = parts.pages.find(
      (item: { slug: string }) => item.slug === "site-header",
    );
    assert.ok(header);
    for (const [id, slug] of [
      [header.id, "masthead"],
      [page.id, "not-found"],
    ])
      assert.equal(
        (
          await call("PATCH", `/api/admin/pages/${id}`, admin.cookie, {
            slug,
          })
        ).status,
        400,
        slug,
      );

    await ok(
      await call("POST", `/api/admin/pages/${page.id}/unpublish`, admin.cookie),
    );
    assert.equal((await call("GET", `/api/pages?path=/${slug}`)).status, 404);
    const listed = await ok(
      await call("GET", "/api/admin/pages", admin.cookie),
    );
    assert.ok(listed.pages.some((item: { id: string }) => item.id === page.id));
    await ok(
      await call("DELETE", `/api/admin/pages/${page.id}`, admin.cookie),
      204,
    );
    assert.equal(
      (await call("GET", `/api/admin/pages/${page.id}`, admin.cookie)).status,
      404,
    );
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (installedSlugs.length)
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.slug, installedSlugs));
    if (organisationIds.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, organisationIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await removeSamples();
    await pool.end();
  }
});
