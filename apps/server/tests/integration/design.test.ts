import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type DesignManifest,
  designDraftSchema,
  designManifestSchema,
  designPagesResponseSchema,
  siteParts,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

type Called = {
  ok: boolean;
  result?: {
    counts: Record<string, number>;
    records: {
      id: string;
      file: string;
      line: number;
      uses?: number;
      usedOn?: string[];
      usedBy?: string[];
    }[];
    pages: { path: string; blocks: Record<string, number>; locked: boolean }[];
  };
  error?: { code: string; message: string };
};

// A manifest as the build writes it, small enough to compare whole.
const fixture: DesignManifest = {
  version: 1,
  generatedAt: "2026-12-02T08:00:00.000Z",
  records: [
    {
      id: "route:/pricing-preview",
      kind: "route",
      name: "/pricing-preview",
      code: "PricingPreview",
      group: "Site and public",
      file: "apps/web/src/app/router.tsx",
      line: 12,
      props: [],
      moreProps: 0,
      path: "/pricing-preview",
      parent: "route:__root__",
      module: "apps/web/src/features/site/page.tsx",
      renders: ["feature:ListToolbar", "ui:Button"],
      uses: 0,
    },
    {
      id: "block:PricingPlans",
      kind: "block",
      name: "Pricing plans",
      code: "PricingPlans",
      group: "Site sections",
      file: "apps/web/src/features/site/blocks/pages/pricing.tsx",
      line: 336,
      props: [{ name: "title", type: "string", optional: true }],
      moreProps: 0,
      renders: [],
      uses: 0,
    },
    {
      id: "ui:Button",
      kind: "ui",
      name: "Button",
      code: "Button",
      group: "Button",
      file: "packages/ui/src/components/button.tsx",
      line: 49,
      props: [{ name: "variant", type: '"primary" | "ghost"', optional: true }],
      moreProps: 280,
      renders: [],
      uses: 174,
    },
    {
      id: "feature:ListToolbar",
      kind: "feature",
      name: "ListToolbar",
      code: "ListToolbar",
      group: "Admin",
      file: "apps/web/src/features/admin/list.tsx",
      line: 12,
      props: [{ name: "title", type: "string", optional: false }],
      moreProps: 0,
      renders: [],
      uses: 25,
    },
  ],
};

test("Admin → Design: admins and the demo account read it; members are refused", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = mkdtempSync(join(tmpdir(), "design-manifest-"));
  const file = join(dir, "design-manifest.json");
  writeFileSync(file, JSON.stringify(fixture));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    DESIGN_MANIFEST: file,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const pageIds: string[] = [];
  const request = (
    path: string,
    cookie?: string,
    init: { method?: string; body?: unknown } = {},
  ) =>
    app.request(path, {
      method: init.method ?? "GET",
      headers: {
        origin: env.APP_ORIGIN,
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  const tool = async (input: unknown, cookie?: string) => {
    const response = await request("/api/agent/tools/get_design_map", cookie, {
      method: "POST",
      body: { input },
    });
    return { status: response.status, body: (await response.json()) as Called };
  };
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
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }

  try {
    const admin = await signup("design-admin", "admin");
    // The read-only demo account is a viewer.
    const demo = await signup("design-demo", "viewer");
    const member = await signup("design-member");

    // A pricing page that uses one block twice, locked to members and in
    // a running experiment.
    const slug = `pricing-${suffix}`;
    const pageId = crypto.randomUUID();
    pageIds.push(pageId);
    const content = {
      ROOT: {
        type: { resolvedName: "Page" },
        props: {},
        nodes: ["hero", "a", "b"],
      },
      hero: {
        type: { resolvedName: "PageHero" },
        // Where it links, for the Map's "links to" edges (PRD 107, part C).
        props: {
          buttons: [{ label: "Start", href: "/Sign-Up?plan=pro" }],
          format: "markdown",
          text: "See [our plans](/plans#team) or [the docs](https://docs.example.com).",
        },
        nodes: [],
        parent: "ROOT",
      },
      a: {
        type: { resolvedName: "PricingPlans" },
        props: {},
        nodes: [],
        parent: "ROOT",
      },
      b: {
        type: { resolvedName: "PricingPlans" },
        props: {},
        nodes: [],
        parent: "ROOT",
        custom: { displayName: "Team plans" },
      },
    };
    await db.insert(schema.pages).values({
      id: pageId,
      slug,
      title: "Pricing",
      content,
      published: { title: "Pricing", description: "", content },
      publishedAt: new Date(),
      access: { rule: { signedIn: true }, paywall: null, visible: 1 },
    });
    await db.insert(schema.experiments).values({
      id: crypto.randomUUID(),
      name: "Pricing headline",
      kind: "page",
      status: "running",
      allocation: "split",
      goal: { type: "event", event: "signup" },
      pageId,
    });

    for (const path of [
      "/api/admin/design/manifest",
      "/api/admin/design/pages",
    ]) {
      assert.equal((await request(path)).status, 401, path);
      const refused = await request(path, member.cookie);
      assert.equal(refused.status, 403, path);
      assert.equal(
        ((await refused.json()) as { error: { message: string } }).error
          .message,
        "Only admins can open the admin panel",
      );
      assert.equal((await request(path, demo.cookie)).status, 200, path);
    }

    // The manifest is served as the build wrote it: paths and lines, no
    // file contents.
    const served = await request("/api/admin/design/manifest", admin.cookie);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("cache-control"), "no-store");
    assert.deepEqual(designManifestSchema.parse(await served.json()), fixture);

    const { pages } = designPagesResponseSchema.parse(
      await (await request("/api/admin/design/pages", admin.cookie)).json(),
    );
    const pricing = pages.find((page) => page.slug === slug);
    assert.ok(pricing, "the pricing page is listed");
    assert.equal(pricing.path, `/${slug}`);
    assert.equal(pricing.status, "published");
    assert.equal(pricing.locked, true);
    assert.equal(pricing.experiments, 1);
    assert.deepEqual(
      pricing.nodes.map((node) => [node.block, node.depth]),
      [
        ["Page", 0],
        ["PageHero", 1],
        ["PricingPlans", 1],
        ["PricingPlans", 1],
      ],
    );
    assert.equal(pricing.nodes[3]?.label, "Team plans");
    // Postgres keeps jsonb keys in its own order, so the order is its.
    assert.deepEqual([...(pricing.links ?? [])].sort(), ["/plans", "/sign-up"]);

    // get_design_map follows the same rule.
    const anonymous = await tool({});
    assert.equal(anonymous.status, 401);
    const refusedTool = await tool({}, member.cookie);
    assert.equal(refusedTool.status, 403);
    assert.equal(refusedTool.body.ok, false);
    const viewed = await tool({ q: "PricingPlans" }, demo.cookie);
    assert.equal(viewed.status, 200, JSON.stringify(viewed.body));
    assert.deepEqual(viewed.body.result?.counts, {
      route: 1,
      block: 1,
      ui: 1,
      feature: 1,
    });
    const block = viewed.body.result?.records.find(
      (record) => record.id === "block:PricingPlans",
    );
    assert.equal(
      block?.file,
      "apps/web/src/features/site/blocks/pages/pricing.tsx",
    );
    assert.ok(block?.usedOn?.includes(`/${slug}`));
    const listed = viewed.body.result?.pages.find(
      (page) => page.path === `/${slug}`,
    );
    assert.deepEqual(listed?.blocks, { Page: 1, PageHero: 1, PricingPlans: 2 });
    const button = await tool({ q: "Button", kind: "ui" }, admin.cookie);
    assert.equal(button.status, 200);
    assert.deepEqual(button.body.result?.records[0]?.usedBy, [
      "/pricing-preview",
    ]);
    // A feature component (PRD 108, part C1): its uses and the screens using it.
    const toolbar = await tool({ q: "List", kind: "feature" }, admin.cookie);
    assert.equal(toolbar.status, 200);
    assert.deepEqual(
      toolbar.body.result?.records.map((record) => [
        record.id,
        record.uses,
        record.usedBy,
      ]),
      [["feature:ListToolbar", 25, ["/pricing-preview"]]],
    );

    // One page's draft, for the live previews and the page map (part B):
    // the draft, not what's live, between the header's and footer's drafts.
    const draftPath = `/api/admin/design/pages/${pageId}/draft`;
    assert.equal((await request(draftPath)).status, 401);
    const refusedDraft = await request(draftPath, member.cookie);
    assert.equal(refusedDraft.status, 403);
    assert.equal((await request(draftPath, demo.cookie)).status, 200);
    const [existingHeader] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, siteParts.header));
    if (!existingHeader) {
      const headerId = crypto.randomUUID();
      pageIds.push(headerId);
      const nav = {
        ROOT: { type: { resolvedName: "Page" }, props: {}, nodes: ["nav"] },
        nav: {
          type: { resolvedName: "SiteNav" },
          props: {},
          nodes: [],
          parent: "ROOT",
        },
      };
      await db.insert(schema.pages).values({
        id: headerId,
        slug: siteParts.header,
        title: "Header",
        content: nav,
      });
    }
    const drafted = {
      ...content,
      ROOT: { ...content.ROOT, nodes: ["hero", "a", "b", "draft"] },
      draft: {
        type: { resolvedName: "Text" },
        props: { text: "Only in the draft" },
        nodes: [],
        parent: "ROOT",
      },
    };
    await db
      .update(schema.pages)
      .set({ content: drafted })
      .where(eq(schema.pages.id, pageId));
    const draftResponse = await request(draftPath, admin.cookie);
    assert.equal(draftResponse.status, 200);
    assert.equal(
      draftResponse.headers.get("cache-control"),
      "private, no-store",
    );
    const draft = designDraftSchema.parse(await draftResponse.json());
    assert.equal(draft.page.slug, slug);
    assert.equal(draft.page.noindex, true);
    assert.deepEqual(draft.page.content, drafted);
    assert.equal(draft.header?.slug, siteParts.header);
    const unknown = await request(
      `/api/admin/design/pages/${crypto.randomUUID()}/draft`,
      admin.cookie,
    );
    assert.equal(unknown.status, 404);

    // No route serves a file's contents, but the code dock (PRD 108, part
    // B), below: a development server's, for an admin on this machine, and
    // only a file in an app's or a package's src folder. The production
    // build has no such route (tsdown.config.ts fails if it does).
    for (const path of [
      "/api/admin/design/file/apps/web/src/app/router.tsx",
      "/design-manifest.json",
    ])
      assert.notEqual((await request(path, admin.cookie)).status, 200, path);
    const source = (file: string, cookie: string, ip = "127.0.0.1") =>
      app.request(
        `http://localhost:4300/api/admin/design/source?file=${encodeURIComponent(file)}`,
        { headers: { cookie, "x-kestrel-client-ip": ip } },
      );
    const router = "apps/web/src/app/router.tsx";
    const read = await source(router, admin.cookie);
    assert.equal(read.status, 200);
    assert.match(
      ((await read.json()) as { text: string }).text,
      /createRouter|routeTree/,
    );
    assert.equal((await source(router, member.cookie)).status, 403);
    assert.equal((await source(router, demo.cookie)).status, 403);
    assert.equal(
      (await source(router, admin.cookie, "203.0.113.9")).status,
      403,
    );
    for (const file of [
      "apps/server/.env",
      "apps/web/src/../../server/.env",
      "../../../etc/passwd",
      "package.json",
    ])
      assert.equal((await source(file, admin.cookie)).status, 404, file);
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Admin → Design answers 503 when the manifest hasn't been built", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    DESIGN_MANIFEST: join(tmpdir(), `missing-${crypto.randomUUID()}.json`),
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  let userId: string | undefined;
  try {
    const response = await auth.api.signUpEmail({
      body: {
        email: `design-unbuilt-${suffix}@example.com`,
        name: "Design unbuilt",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    const result = await response.json();
    userId = result.user.id as string;
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, userId));
    const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
    const served = await app.request("/api/admin/design/manifest", {
      headers: { origin: env.APP_ORIGIN, cookie },
    });
    assert.equal(served.status, 503);
    assert.match(
      ((await served.json()) as { error: { message: string } }).error.message,
      /pnpm design:manifest/,
    );
  } finally {
    if (userId) await db.delete(schema.user).where(eq(schema.user.id, userId));
    await pool.end();
  }
});
