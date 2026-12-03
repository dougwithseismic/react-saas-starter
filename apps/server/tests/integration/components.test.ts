import assert from "node:assert/strict";
import test from "node:test";
import type {
  ComponentDeleted,
  ComponentList,
  PageContent,
  SiteComponent,
} from "@repo/contracts";
import { and, createDatabase, desc, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// Reusable components (PRD 78), against a database: only admins change
// them, a draft never reaches the live site, a publish changes every live
// page with an instance at once, and deleting one detaches every instance
// first, audited.
test("admins make, edit, publish, restore and delete components, and live pages render only what's published", {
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
  const componentIds: string[] = [];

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
  async function ok<T = unknown>(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }
  async function lastAudit(action: string, targetId: string) {
    const [row] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, action),
          eq(schema.auditLog.targetId, targetId),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    return row;
  }
  const node = (
    resolvedName: string,
    props: Record<string, unknown>,
    parent: string | null,
    nodes: string[] = [],
  ) => ({
    type: { resolvedName },
    isCanvas: nodes.length > 0 || resolvedName === "Page",
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });

  try {
    const admin = await signup("components-admin");
    const member = await signup("components-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // Visitors are asked to sign in; members are refused.
    for (const [method, path] of [
      ["GET", "/api/admin/components"],
      ["POST", "/api/admin/components"],
      ["GET", "/api/admin/components/x"],
      ["PATCH", "/api/admin/components/x"],
      ["POST", "/api/admin/components/x/publish"],
      ["DELETE", "/api/admin/components/x"],
      ["GET", "/api/admin/components/x/versions"],
      ["POST", "/api/admin/components/x/versions/y/restore"],
      ["POST", "/api/admin/components/x/presence"],
    ] as const) {
      const body = method === "GET" || method === "DELETE" ? undefined : {};
      assert.equal((await call(method, path, undefined, body)).status, 401);
      assert.equal(
        (await call(method, path, member.cookie, body)).status,
        403,
        `${method} ${path}`,
      );
    }

    // A page with a pricing card on it, published.
    const slug = `components-${suffix}`;
    const page = await ok<{ id: string; updatedAt: string }>(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Components",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    const cardTree = {
      ROOT: node("Page", {}, null, ["card"]),
      card: node("Stack", {}, "ROOT", ["title", "cta"]),
      title: node("Text", { text: "Starter", tag: "h3" }, "card"),
      cta: node(
        "Button",
        { label: "Buy", href: "/buy", variant: "dark" },
        "card",
      ),
    };

    // The card becomes a component, its title a prop. A second one by the
    // same name is refused, and so is a tree that holds a header.
    const created = await ok<SiteComponent>(
      await call("POST", "/api/admin/components", admin.cookie, {
        name: `Pricing card ${suffix}`,
        tree: cardTree,
        props: [
          {
            key: "title",
            label: "Title",
            kind: "text",
            layer: "title",
            prop: "text",
          },
        ],
      }),
      201,
    );
    componentIds.push(created.id);
    assert.equal(created.publishedAt, null);
    assert.equal(created.hasUnpublishedChanges, true);
    assert.equal(
      (await lastAudit("component.created", created.id))?.targetLabel,
      `Pricing card ${suffix}`,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/components", admin.cookie, {
          name: `pricing CARD ${suffix}`,
          tree: cardTree,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/components", admin.cookie, {
          name: `Header ${suffix}`,
          tree: {
            ROOT: node("Page", {}, null, ["nav"]),
            nav: node("SiteNav", {}, "ROOT"),
          },
        })
      ).status,
      400,
    );

    // The page holds an instance, by reference, with its own title.
    const instance = (variant: string | null = null) => ({
      ROOT: node("Page", {}, null, ["inst"]),
      inst: node(
        "ComponentInstance",
        {
          component: created.id,
          variant,
          values: { title: "Team" },
          overrides: [{ layer: "cta", prop: "label", value: "Talk to us" }],
        },
        "ROOT",
      ),
    });
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: instance(),
      }),
    );
    // An instance holding layers is refused.
    const holding = instance();
    holding.inst.nodes = ["title"];
    assert.equal(
      (
        await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
          content: { ...holding, title: node("Text", {}, "inst") },
        })
      ).status,
      400,
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const live = async () =>
      (
        await ok<{ page: { content: PageContent } }>(
          await call("GET", `/api/pages?path=/${slug}`),
        )
      ).page.content;
    // Unpublished, the component shows nothing on the live page.
    assert.deepEqual((await live()).ROOT?.nodes, []);
    assert.equal((await live()).inst, undefined);

    // Published, the live page has its layers, as plain ones: the main in
    // the instance's place, its title and override applied.
    const published = await ok<SiteComponent>(
      await call(
        "POST",
        `/api/admin/components/${created.id}/publish`,
        admin.cookie,
      ),
    );
    assert.ok(published.publishedAt);
    assert.equal(published.hasUnpublishedChanges, false);
    assert.ok(await lastAudit("component.published", created.id));
    let shown = await live();
    assert.equal(shown.inst?.type.resolvedName, "Stack");
    assert.deepEqual(shown.inst?.nodes, ["inst--title", "inst--cta"]);
    assert.equal(shown["inst--title"]?.props.text, "Team");
    assert.equal(shown["inst--cta"]?.props.label, "Talk to us");
    assert.equal(
      Object.values(shown).some(
        (layer) => layer.type.resolvedName === "ComponentInstance",
      ),
      false,
    );

    // The main's text colour changes in the draft: no live page changes
    // until it's published, and a stale save is refused.
    const recoloured = structuredClone(cardTree);
    (recoloured.title.props as Record<string, unknown>).style = {
      desktop: { color: "#ff0055" },
    };
    const edited = await ok<SiteComponent>(
      await call("PATCH", `/api/admin/components/${created.id}`, admin.cookie, {
        tree: recoloured,
        baseUpdatedAt: published.updatedAt,
      }),
    );
    assert.equal(edited.hasUnpublishedChanges, true);
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/components/${created.id}`,
          admin.cookie,
          { name: "Stale", baseUpdatedAt: published.updatedAt },
        )
      ).status,
      409,
    );
    shown = await live();
    assert.equal(shown["inst--title"]?.props.style, undefined);
    await ok(
      await call(
        "POST",
        `/api/admin/components/${created.id}/publish`,
        admin.cookie,
      ),
    );
    shown = await live();
    assert.deepEqual(shown["inst--title"]?.props.style, {
      desktop: { color: "#ff0055" },
    });
    assert.equal(shown["inst--title"]?.props.text, "Team", "its value stays");

    // A draft variant: the instance picks it, but live pages show Default
    // until the variant is published with the component.
    const withVariant = await ok<SiteComponent>(
      await call("PATCH", `/api/admin/components/${created.id}`, admin.cookie, {
        variants: [
          {
            id: "secondary",
            name: "Secondary",
            draft: true,
            note: "A lighter card for the comparison table",
            overrides: [
              { layer: "cta", prop: "variant", value: "light" },
              { layer: "title", prop: "text", value: "From the variant" },
            ],
          },
        ],
      }),
    );
    assert.equal(withVariant.variants[0]?.draft, true);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: instance("secondary"),
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    shown = await live();
    assert.equal(shown["inst--cta"]?.props.variant, "dark");
    // Publishing it with the page, from the page's publish.
    await ok(
      await call(
        "POST",
        `/api/admin/components/${created.id}/publish`,
        admin.cookie,
        { variants: ["secondary"] },
      ),
    );
    shown = await live();
    assert.equal(shown["inst--cta"]?.props.variant, "light");
    assert.equal(
      shown["inst--title"]?.props.text,
      "Team",
      "main, then the variant, then the instance's values",
    );

    // The page's publish can publish the component's changes with it.
    await ok(
      await call("PATCH", `/api/admin/components/${created.id}`, admin.cookie, {
        name: `Plan card ${suffix}`,
      }),
    );
    const changed = structuredClone(recoloured);
    (changed.cta.props as Record<string, unknown>).href = "/pricing";
    await ok(
      await call("PATCH", `/api/admin/components/${created.id}`, admin.cookie, {
        tree: changed,
      }),
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/pages/${page.id}/publish`,
          admin.cookie,
          { components: ["not-on-it"] },
        )
      ).status,
      400,
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie, {
        components: [created.id],
      }),
    );
    assert.equal((await live())["inst--cta"]?.props.href, "/pricing");
    const alongside = await lastAudit("component.published", created.id);
    assert.deepEqual(alongside?.details, { with: page.id });

    // The list says where it's used.
    const list = await ok<ComponentList>(
      await call("GET", "/api/admin/components", admin.cookie),
    );
    const listed = list.components.find((item) => item.id === created.id);
    assert.deepEqual(listed?.usage, [
      {
        id: page.id,
        title: "Components",
        path: `/${slug}`,
        instances: 1,
        variants: { secondary: 1 },
        // Each instance in the page's order, for the usage view (part B).
        instancesAt: [{ id: "inst", variant: "secondary" }],
        live: true,
      },
    ]);

    // Agents read components (admins only) and place one on a page they
    // import, checked against its props and variants.
    const run = async (tool: string, input: unknown, as = admin.cookie) => {
      const reply = await call("POST", `/api/agent/tools/${tool}`, as, {
        input,
      });
      return { status: reply.status, body: await reply.json() };
    };
    const tools = await run("list_components", {});
    assert.equal(tools.status, 200, JSON.stringify(tools.body));
    const told = tools.body.result.components.find(
      (item: { id: string }) => item.id === created.id,
    );
    assert.deepEqual(told.props, [
      { key: "title", label: "Title", kind: "text" },
    ]);
    assert.deepEqual(told.variants, [
      {
        id: "secondary",
        name: "Secondary",
        draft: false,
        note: "A lighter card for the comparison table",
        changes: 2,
      },
    ]);
    assert.deepEqual(told.usage, listed?.usage);
    assert.equal((await run("list_components", {}, member.cookie)).status, 403);
    const one = await run("get_component", { componentId: created.id });
    assert.equal(one.status, 200, JSON.stringify(one.body));
    assert.equal(one.body.result.component.tree.cta.props.href, "/pricing");
    assert.equal(
      (await run("get_component", { componentId: "not-a-component" })).status,
      404,
    );
    await ok(
      await call("PATCH", "/api/admin/agent-tools/import_page", admin.cookie, {
        mode: "on",
      }),
    );
    const importing = (props: Record<string, unknown>) =>
      run("import_page", {
        sourceUrl: `https://old-${suffix}.example/plans`,
        title: "Plans",
        slug: `plans-${suffix}`,
        sections: [{ block: "ComponentInstance", props }],
      });
    for (const [props, refusal] of [
      [{ component: "not-a-component" }, /no component "not-a-component"/],
      [{ component: created.id, variant: "tertiary" }, /no variant/],
      [{ component: created.id, values: { price: "£9" } }, /no prop "price"/],
      [{ component: created.id, values: { title: 9 } }, /"title" is text/],
    ] as const) {
      const refused = await importing(props);
      assert.equal(refused.status, 400, JSON.stringify(refused.body));
      assert.match(refused.body.error.message, refusal);
    }
    const imported = await importing({
      component: created.id,
      variant: "secondary",
      values: { title: "Pro" },
    });
    assert.equal(imported.status, 200, JSON.stringify(imported.body));
    pageIds.push(imported.body.result.page.id);
    const placed = await ok<{ content: PageContent }>(
      await call(
        "GET",
        `/api/admin/pages/${imported.body.result.page.id}`,
        admin.cookie,
      ),
    );
    const [placedId] = placed.content.ROOT?.nodes ?? [];
    assert.deepEqual(placed.content[placedId ?? ""]?.props, {
      component: created.id,
      variant: "secondary",
      values: { title: "Pro" },
      overrides: [],
    });

    // Versions: each publish is kept; restoring the first puts it in the
    // draft, and live pages wait for a publish.
    const { versions } = await ok<{
      versions: { id: string; number: number }[];
    }>(
      await call(
        "GET",
        `/api/admin/components/${created.id}/versions`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      versions.map((version) => version.number),
      [4, 3, 2, 1],
    );
    const first = versions.at(-1);
    assert.ok(first);
    const restored = await ok<SiteComponent>(
      await call(
        "POST",
        `/api/admin/components/${created.id}/versions/${first.id}/restore`,
        admin.cookie,
      ),
    );
    assert.equal(restored.tree.title?.props.style, undefined);
    assert.equal(restored.hasUnpublishedChanges, true);
    assert.deepEqual(
      (await lastAudit("component.version_restored", created.id))?.details,
      { version: 1 },
    );
    assert.equal((await live())["inst--cta"]?.props.href, "/pricing");

    // The soft lock's beat changes nothing worth recording.
    const beat = await ok<{ people: unknown[] }>(
      await call(
        "POST",
        `/api/admin/components/${created.id}/presence`,
        admin.cookie,
        { tab: "editor-tab-1", editing: true },
      ),
    );
    assert.deepEqual(beat.people, []);
    const [beatAudit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "admin.request"),
        ),
      );
    assert.equal(beatAudit, undefined);

    // A preview shows the component's draft.
    const link = await ok<{ token: string }>(
      await call(
        "POST",
        `/api/admin/pages/${page.id}/preview-links`,
        admin.cookie,
        { expiresInDays: 1 },
      ),
      201,
    );
    const preview = await ok<{ page: { content: PageContent } }>(
      await call("GET", `/api/preview/${link.token}`),
    );
    assert.equal(preview.page.content["inst--cta"]?.props.href, "/buy");
    // So do Admin → Design's previews and Compare's draft side; Compare's
    // live side shows what's published. None holds an instance of its own.
    const instancesIn = (content: PageContent) =>
      Object.values(content).filter(
        (node) => node.type.resolvedName === "ComponentInstance",
      );
    const designDraft = await ok<{ page: { content: PageContent } }>(
      await call(
        "GET",
        `/api/admin/design/pages/${page.id}/draft`,
        admin.cookie,
      ),
    );
    assert.equal(designDraft.page.content["inst--cta"]?.props.href, "/buy");
    assert.deepEqual(instancesIn(designDraft.page.content), []);
    for (const [side, href] of [
      ["draft", "/buy"],
      ["live", "/pricing"],
    ] as const) {
      const compared = await ok<{ page: { content: PageContent } }>(
        await call(
          "GET",
          `/api/admin/compare/pages/${page.id}/${side}`,
          admin.cookie,
        ),
      );
      assert.equal(compared.page.content["inst--cta"]?.props.href, href, side);
      assert.deepEqual(instancesIn(compared.page.content), [], side);
    }
    // A compare share link (PRD 110, part B) draws its sides the same way.
    const shared = await ok<{ token: string }>(
      await call(
        "POST",
        `/api/admin/compare/pages/${page.id}/links`,
        admin.cookie,
        { expiresInDays: 1, before: "live", after: "draft" },
      ),
      201,
    );
    for (const [slot, href] of [
      ["before", "/pricing"],
      ["after", "/buy"],
    ] as const) {
      const side = await ok<{ page: { content: PageContent } }>(
        await call("GET", `/api/preview/compare/${shared.token}/${slot}`),
      );
      assert.equal(side.page.content["inst--cta"]?.props.href, href, slot);
      assert.deepEqual(instancesIn(side.page.content), [], slot);
    }

    // Detach all and delete: the page's draft and live copy hold plain
    // layers that look the same, and it's audited with the pages touched.
    const before = await live();
    const deleted = await ok<ComponentDeleted>(
      await call("DELETE", `/api/admin/components/${created.id}`, admin.cookie),
    );
    assert.deepEqual(deleted, {
      pages: [
        { id: page.id, title: "Components" },
        { id: imported.body.result.page.id, title: "Plans" },
      ],
      instances: 2,
      elsewhere: { liveTests: 0, draftTests: 0, audiences: 0, templates: 0 },
      inside: [],
    });
    const audit = await lastAudit("component.deleted", created.id);
    assert.deepEqual(audit?.details, {
      instances: 2,
      pages: ["Components", "Plans"],
    });
    assert.equal(audit?.targetLabel, `Plan card ${suffix}`);
    assert.deepEqual(await live(), before);
    const [stored] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, page.id));
    const draft = stored?.content as PageContent;
    assert.equal(draft.inst?.type.resolvedName, "Stack");
    assert.equal(draft["inst--title"]?.props.text, "Team");
    assert.equal(
      (await call("GET", `/api/admin/components/${created.id}`, admin.cookie))
        .status,
      404,
    );
  } finally {
    await db
      .delete(schema.siteComponents)
      .where(inArray(schema.siteComponents.id, componentIds));
    await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, "import_page"));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
