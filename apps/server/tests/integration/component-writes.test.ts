import assert from "node:assert/strict";
import test from "node:test";
import type {
  ComponentList,
  PageContent,
  SiteComponent,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  componentCleanupActor,
  createComponents,
} from "../../src/modules/components/service.js";
import { createPageTranslations } from "../../src/modules/pages/translations.js";

// Reusable components (PRD 78) written from more than one place at once: a
// page's publish readying a variant while the component's canvas is open,
// one variant's edit beside another's, a delete racing a save, the list's
// counts, translations of an instance that's full, and deleted components
// purged once nothing holds them.
test("component writes from several places stay consistent", {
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
  async function ok<T = unknown>(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }
  async function refused(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return ((await response.json()) as { error: { message: string } }).error
      .message;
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
  const cardTree = () => ({
    ROOT: node("Page", {}, null, ["card"]),
    card: node("Stack", {}, "ROOT", ["title", "cta"]),
    title: node("Text", { text: "Starter", tag: "h3" }, "card"),
    cta: node(
      "Button",
      { label: "Buy", href: "/buy", variant: "dark" },
      "card",
    ),
  });
  const instance = (
    component: string,
    variant: string | null = null,
    overrides: unknown[] = [],
  ): PageContent =>
    ({
      ROOT: node("Page", {}, null, ["inst"]),
      inst: node(
        "ComponentInstance",
        { component, variant, values: {}, overrides },
        "ROOT",
      ),
    }) as unknown as PageContent;
  const isInstance = (layer: { type: { resolvedName: string } } | undefined) =>
    layer?.type.resolvedName === "ComponentInstance";

  try {
    const signup = await auth.api.signUpEmail({
      body: {
        email: `component-writes-${suffix}@example.com`,
        name: "component-writes",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(signup.status, 200, await signup.clone().text());
    const adminId = (await signup.json()).user.id as string;
    users.push(adminId);
    const cookie = signup.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, adminId));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, adminId));

    const make = async (name: string, extra: Record<string, unknown> = {}) => {
      const made = await ok<SiteComponent>(
        await call("POST", "/api/admin/components", cookie, {
          name: `${name} ${suffix}`,
          tree: cardTree(),
          ...extra,
        }),
        201,
      );
      componentIds.push(made.id);
      return made;
    };
    const get = (id: string) =>
      call("GET", `/api/admin/components/${id}`, cookie).then((response) =>
        ok<SiteComponent>(response),
      );
    const patch = (id: string, body: unknown) =>
      call("PATCH", `/api/admin/components/${id}`, cookie, body);
    const makePage = async (title: string, content?: PageContent) => {
      const slug = `${title.toLowerCase().replaceAll(" ", "-")}-${suffix}`;
      const page = await ok<{ id: string; updatedAt: string }>(
        await call("POST", "/api/admin/pages", cookie, { title, slug }),
        201,
      );
      pageIds.push(page.id);
      if (!content) return { ...page, slug };
      const saved = await ok<{ id: string; updatedAt: string }>(
        await call("PATCH", `/api/admin/pages/${page.id}`, cookie, {
          content,
        }),
      );
      return { ...saved, slug };
    };
    const storedPage = async (id: string) => {
      const [row] = await db
        .select()
        .from(schema.pages)
        .where(eq(schema.pages.id, id));
      assert.ok(row);
      return row;
    };

    // N1: a page's publish that readies a variant moves the component's
    // updatedAt, so its canvas open from before gets a 409 rather than
    // writing the variant back to a draft.
    const pill = await make("Pill", {
      variants: [
        { id: "a", name: "A", draft: true, overrides: [] },
        { id: "b", name: "B", draft: true, overrides: [] },
      ],
    });
    const shows = await makePage("Shows A", instance(pill.id, "a"));
    await ok(
      await call("POST", `/api/admin/pages/${shows.id}/publish`, cookie, {
        components: [pill.id],
      }),
    );
    const published = await get(pill.id);
    assert.notEqual(published.updatedAt, pill.updatedAt);
    // By whoever published the page, by name.
    assert.equal(published.updatedBy, "component-writes");
    assert.deepEqual(
      published.variants.map((each) => [each.id, each.draft]),
      [
        ["a", false],
        ["b", true],
      ],
    );
    const stale = await patch(pill.id, {
      variants: pill.variants,
      baseUpdatedAt: pill.updatedAt,
    });
    assert.equal(stale.status, 409, await stale.clone().text());
    // One variant's change, from B's canvas, leaves A as the publish made
    // it, even without the base.
    const edited = await ok<SiteComponent>(
      await patch(pill.id, {
        variant: {
          id: "b",
          overrides: [{ layer: "cta", prop: "label", value: "Later" }],
        },
      }),
    );
    assert.deepEqual(
      edited.variants.map((each) => [each.id, each.draft, each.overrides]),
      [
        ["a", false, []],
        ["b", true, [{ layer: "cta", prop: "label", value: "Later" }]],
      ],
    );
    // Part of one deleted elsewhere is refused; a whole one is added,
    // moved, and removed.
    assert.match(
      await refused(
        await patch(pill.id, { variant: { id: "gone", draft: false } }),
        409,
      ),
      /deleted elsewhere/,
    );
    const added = await ok<SiteComponent>(
      await patch(pill.id, {
        variant: { id: "c", name: "C", overrides: [], draft: true, index: 0 },
      }),
    );
    assert.deepEqual(
      added.variants.map((each) => each.id),
      ["c", "a", "b"],
    );
    const removed = await ok<SiteComponent>(
      await patch(pill.id, { variant: { id: "c", remove: true } }),
    );
    assert.deepEqual(
      removed.variants.map((each) => each.id),
      ["a", "b"],
    );
    // A variant's change is checked as the whole draft is.
    assert.equal(
      (
        await patch(pill.id, {
          variant: { id: "a", name: "B" },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await patch(pill.id, {
          variants: removed.variants,
          variant: { id: "a", draft: true },
        })
      ).status,
      400,
    );

    // L12: the list's counts are read once and kept, and a page's save
    // clears them, so it never shows a page that stopped using it.
    const list = async () =>
      (
        await ok<ComponentList>(
          await call("GET", "/api/admin/components", cookie),
        )
      ).components.find((each) => each.id === chip.id);
    const chip = await make("Chip");
    const holder = await makePage("Holder", instance(chip.id));
    assert.deepEqual(
      (await list())?.usage.map((each) => each.id),
      [holder.id],
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${holder.id}`, cookie, {
        content: {
          ROOT: node("Page", {}, null, []),
        },
      }),
    );
    assert.deepEqual((await list())?.usage, []);

    // N3: a delete and a save from an editor open from before it, at once,
    // finish (no deadlock) with no instance left either way round.
    for (const round of [1, 2, 3]) {
      const doomed = await make(`Doomed ${round}`);
      await ok(
        await call(
          "POST",
          `/api/admin/components/${doomed.id}/publish`,
          cookie,
        ),
      );
      const racing = await makePage(`Racing ${round}`, instance(doomed.id));
      const responses: Response[] = await Promise.all([
        call("DELETE", `/api/admin/components/${doomed.id}`, cookie),
        call("PATCH", `/api/admin/pages/${racing.id}`, cookie, {
          content: instance(doomed.id),
        }),
      ]);
      for (const response of responses)
        assert.equal(response.status, 200, await response.clone().text());
      const content = (await storedPage(racing.id)).content as PageContent;
      assert.equal(Object.values(content).some(isInstance), false, `${round}`);
      assert.equal(content["inst--cta"]?.props.label, "Buy");
    }

    // N10 and H1: an agent's translation into an instance with as many
    // overrides as it can hold is refused, naming the field; a person's
    // save from a translation opened before an agent's is refused too.
    const translations = createPageTranslations(db, {
      languages: async () => ({ defaultLanguage: "en", languages: ["fr"] }),
      components: createComponents(db),
    });
    const quote = await make("Quote");
    await ok(
      await call("POST", `/api/admin/components/${quote.id}/publish`, cookie),
    );
    const full = Array.from({ length: 300 }, (_, index) => ({
      layer: "title",
      prop: `style.desktop.x${index}`,
      value: "1",
    }));
    const crowded = await makePage("Crowded");
    await db
      .update(schema.pages)
      .set({ content: instance(quote.id, null, full) })
      .where(eq(schema.pages.id, crowded.id));
    const read = await translations.text(crowded.id, "fr");
    assert.ok(read.fields.some((field) => field.key === "inst--cta:label"));
    await assert.rejects(
      translations.saveText(
        adminId,
        crowded.id,
        "fr",
        [{ key: "inst--cta:label", text: "Acheter" }],
        null,
      ),
      (error: unknown) =>
        error instanceof HTTPException &&
        error.status === 400 &&
        /inst--cta:label/.test(error.message) &&
        /300 overrides/.test(error.message),
    );
    const roomy = await makePage("Roomy", instance(quote.id));
    const first = await translations.saveText(
      adminId,
      roomy.id,
      "fr",
      [{ key: "inst--cta:label", text: "Acheter" }],
      null,
    );
    const opened = await translations.get(roomy.id, "fr");
    const again = await translations.saveText(
      adminId,
      roomy.id,
      "fr",
      [{ key: "inst--cta:label", text: "Achetez" }],
      opened.updatedAt,
    );
    assert.ok(first && again);
    await assert.rejects(
      translations.update(adminId, roomy.id, "fr", {
        content: opened.content,
        baseUpdatedAt: opened.updatedAt,
      }),
      (error: unknown) =>
        error instanceof HTTPException &&
        error.status === 409 &&
        (error.cause as { code?: string } | undefined)?.code === "CONFLICT",
    );
    const current = await translations.get(roomy.id, "fr");
    const saved = await translations.update(adminId, roomy.id, "fr", {
      title: "Citation",
      baseUpdatedAt: current.updatedAt,
    });
    assert.equal(saved.title, "Citation");
    // Without a base (an older client), the save goes through.
    await translations.update(adminId, roomy.id, "fr", { title: "Devis" });

    // N6: a component deleted over a week ago that nothing holds goes for
    // good, with its versions, audited as the cleanup; one a row still
    // holds, or deleted just now, stays.
    const old = await make("Old");
    await ok(
      await call("POST", `/api/admin/components/${old.id}/publish`, cookie),
    );
    const held = await make("Held");
    await ok(
      await call("POST", `/api/admin/components/${held.id}/publish`, cookie),
    );
    const recent = await make("Recent");
    for (const each of [old, held, recent])
      await ok(
        await call("DELETE", `/api/admin/components/${each.id}`, cookie),
      );
    const weekAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await db
      .update(schema.siteComponents)
      .set({ deletedAt: weekAgo })
      .where(inArray(schema.siteComponents.id, [old.id, held.id]));
    // As if a page draft still held one of Held's instances.
    const keeper = await makePage("Keeper");
    await db
      .update(schema.pages)
      .set({ content: instance(held.id) })
      .where(eq(schema.pages.id, keeper.id));
    const purged = await createComponents(db, {
      audit: createAudit(db),
    }).purge();
    assert.deepEqual(
      purged.filter((each) => componentIds.includes(each.id)),
      [{ id: old.id, name: old.name }],
    );
    const left = await db
      .select({ id: schema.siteComponents.id })
      .from(schema.siteComponents)
      .where(inArray(schema.siteComponents.id, [old.id, held.id, recent.id]));
    assert.deepEqual(
      left.map((row) => row.id).sort(),
      [held.id, recent.id].sort(),
    );
    const versions = await db
      .select()
      .from(schema.siteComponentVersions)
      .where(eq(schema.siteComponentVersions.componentId, old.id));
    assert.equal(versions.length, 0);
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "component.purged"),
          eq(schema.auditLog.targetId, old.id),
        ),
      );
    assert.equal(audited?.actorId, componentCleanupActor.actorId);
    assert.equal(audited?.targetLabel, old.name);
    // An instance of it met after that has nothing to become, and goes.
    const late = await makePage("Late", instance(old.id));
    assert.equal(
      Object.values((await storedPage(late.id)).content as PageContent).some(
        isInstance,
      ),
      false,
    );
  } finally {
    if (componentIds.length)
      await db
        .delete(schema.siteComponents)
        .where(inArray(schema.siteComponents.id, componentIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
