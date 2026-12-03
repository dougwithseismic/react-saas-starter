import assert from "node:assert/strict";
import test from "node:test";
import {
  type ComponentList,
  overlayHref,
  type PageContent,
  type SiteComponent,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  componentCleanupActor,
  createComponents,
} from "../../src/modules/components/service.js";
import { createPageSchedules } from "../../src/modules/pages/schedules.js";
import { createPages } from "../../src/modules/pages/service.js";
import { createPageTranslations } from "../../src/modules/pages/translations.js";

// Reusable components (PRD 78) written from more than one place at once: a
// page's publish readying a variant while the component's canvas is open,
// one variant's edit beside another's, a delete racing a save, publishes of
// one component at once, the list's counts, translations of an instance
// that's full, and deleted components purged once nothing holds them.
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
  const experimentIds: string[] = [];
  const templateIds: string[] = [];
  const settingsBefore = await db.select().from(schema.siteSettings);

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
  const pair = (first: string, second: string): PageContent =>
    ({
      ROOT: node("Page", {}, null, ["one", "two"]),
      one: node(
        "ComponentInstance",
        { component: first, variant: null, values: {}, overrides: [] },
        "ROOT",
      ),
      two: node(
        "ComponentInstance",
        { component: second, variant: null, values: {}, overrides: [] },
        "ROOT",
      ),
    }) as unknown as PageContent;
  const isInstance = (layer: { type: { resolvedName: string } } | undefined) =>
    layer?.type.resolvedName === "ComponentInstance";
  const isConflict = (error: unknown) =>
    error instanceof HTTPException &&
    error.status === 409 &&
    (error.cause as { code?: string } | undefined)?.code === "CONFLICT";
  const minutes = (n: number) => new Date(Date.now() + n * 60_000);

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
    // And an agent's write clears them too.
    await ok(
      await call("PUT", "/api/admin/site/languages", cookie, {
        defaultLanguage: "en",
        languages: ["fr"],
      }),
    );
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/save_page_translation",
        cookie,
        { mode: "on" },
      ),
    );
    const tagged = await makePage("Tagged", instance(chip.id));
    assert.deepEqual(
      (await list())?.usage.map((each) => each.id),
      [tagged.id],
    );
    // Behind the kept counts' back, as another server's write would be.
    await db
      .update(schema.pages)
      .set({ content: { ROOT: node("Page", {}, null, []) } as PageContent })
      .where(eq(schema.pages.id, tagged.id));
    assert.deepEqual(
      (await list())?.usage.map((each) => each.id),
      [tagged.id],
      "kept",
    );
    const translated = await call(
      "POST",
      "/api/agent/tools/save_page_translation",
      cookie,
      {
        input: {
          pageId: tagged.id,
          language: "fr",
          fields: [{ key: "@title", text: "Étiqueté" }],
          baseUpdatedAt: null,
        },
      },
    );
    assert.equal(translated.status, 200, await translated.clone().text());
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

    // R1: publishes that publish one component, at once, all go through:
    // two pages' publishes of it, crossed ones (each publishing what the
    // other only shows), and a page's publish beside a scheduled one.
    const shared = await make("Shared", {
      variants: [{ id: "a", name: "A", draft: true, overrides: [] }],
    });
    const other = await make("Other");
    const firstPage = await makePage("First", instance(shared.id, "a"));
    const secondPage = await makePage("Second", instance(shared.id));
    const crossA = await makePage("Cross A", pair(shared.id, other.id));
    const crossB = await makePage("Cross B", pair(shared.id, other.id));
    const publishPage = (id: string, parts: string[]) =>
      call("POST", `/api/admin/pages/${id}/publish`, cookie, {
        components: parts,
      });
    const scheduledPage = await makePage("Scheduled", instance(shared.id));
    const runner = createPageSchedules(db, {
      pages: createPages(db),
      components: createComponents(db),
      audit: createAudit(db),
      now: () => minutes(10),
    });
    for (const round of [1, 2, 3]) {
      const both = await Promise.all([
        publishPage(firstPage.id, [shared.id]),
        publishPage(secondPage.id, [shared.id]),
      ]);
      const crossed = await Promise.all([
        publishPage(crossA.id, [shared.id]),
        publishPage(crossB.id, [other.id]),
      ]);
      for (const response of [...both, ...crossed])
        assert.equal(
          response.status,
          200,
          `${round}: ${await response.clone().text()}`,
        );
      await ok(
        await call(
          "PUT",
          `/api/admin/pages/${scheduledPage.id}/schedule`,
          cookie,
          {
            action: "publish",
            at: minutes(5).toISOString(),
            components: [shared.id],
          },
        ),
      );
      const [clicked, ran] = await Promise.all([
        publishPage(firstPage.id, [shared.id]),
        runner.run(),
      ]);
      assert.equal(clicked.status, 200, await clicked.clone().text());
      assert.deepEqual(
        { failed: ran.failed, errors: ran.errors },
        { failed: 0, errors: 0 },
        `${round}`,
      );
      assert.ok(ran.published >= 1, `${round}`);
      const [left] = await db
        .select({ id: schema.pageSchedules.id })
        .from(schema.pageSchedules)
        .where(eq(schema.pageSchedules.pageId, scheduledPage.id));
      assert.equal(left, undefined, `${round}: the schedule ran`);
    }
    assert.equal((await get(shared.id)).variants[0]?.draft, false);

    // R3: a draft test's variants saved while a component they hold is
    // deleted, at once, both go through, and the variant keeps its layers.
    for (const round of [1, 2, 3]) {
      const offer = await make(`Offer ${round}`);
      await ok(
        await call("POST", `/api/admin/components/${offer.id}/publish`, cookie),
      );
      const tested = await makePage(`Tested ${round}`, instance(offer.id));
      const experimentId = crypto.randomUUID();
      experimentIds.push(experimentId);
      await db.insert(schema.experiments).values({
        id: experimentId,
        name: `Offer test ${round} ${suffix}`,
        kind: "page",
        status: "draft",
        allocation: "split",
        goal: { type: "event", event: "signup" },
        pageId: tested.id,
      });
      const [control, arm] = [crypto.randomUUID(), crypto.randomUUID()];
      await db.insert(schema.experimentVariants).values([
        {
          id: control,
          experimentId,
          key: "a",
          name: "Original",
          weight: 50,
          position: 0,
        },
        {
          id: arm,
          experimentId,
          key: "b",
          name: "With the offer",
          weight: 50,
          content: instance(offer.id),
          base: instance(offer.id),
          position: 1,
        },
      ]);
      const responses: Response[] = await Promise.all([
        call("DELETE", `/api/admin/components/${offer.id}`, cookie),
        call("PATCH", `/api/admin/experiments/${experimentId}`, cookie, {
          variants: [
            { id: control, key: "a", name: "Original", weight: 50 },
            {
              id: arm,
              key: "b",
              name: "With the offer",
              weight: 50,
              content: instance(offer.id),
            },
          ],
        }),
      ]);
      for (const response of responses)
        assert.equal(response.status, 200, await response.clone().text());
      const [saved] = await db
        .select({ content: schema.experimentVariants.content })
        .from(schema.experimentVariants)
        .where(eq(schema.experimentVariants.id, arm));
      const tree = saved?.content as PageContent;
      assert.equal(Object.values(tree).some(isInstance), false, `${round}`);
      assert.equal(tree["inst--cta"]?.props.label, "Buy");
    }

    // S2: a page deleted while a component its translation and split test
    // hold is deleted, at once, both go through: the page's delete takes
    // its translations before its variants, as the component's does.
    for (const round of [1, 2, 3, 4, 5]) {
      const shared = await make(`Shared ${round}`);
      await ok(
        await call(
          "POST",
          `/api/admin/components/${shared.id}/publish`,
          cookie,
        ),
      );
      const doomed = await makePage(`Doomed ${round}`);
      await db.insert(schema.pageTranslations).values({
        pageId: doomed.id,
        language: "fr",
        title: `Condamnée ${round}`,
        content: instance(shared.id),
      });
      const experimentId = crypto.randomUUID();
      experimentIds.push(experimentId);
      await db.insert(schema.experiments).values({
        id: experimentId,
        name: `Doomed test ${round} ${suffix}`,
        kind: "page",
        status: "draft",
        allocation: "split",
        goal: { type: "event", event: "signup" },
        pageId: doomed.id,
      });
      await db.insert(schema.experimentVariants).values([
        {
          id: crypto.randomUUID(),
          experimentId,
          key: "a",
          name: "Original",
          weight: 50,
          position: 0,
        },
        {
          id: crypto.randomUUID(),
          experimentId,
          key: "b",
          name: "With it",
          weight: 50,
          content: instance(shared.id),
          base: instance(shared.id),
          position: 1,
        },
      ]);
      await db.insert(schema.pageRules).values({
        id: crypto.randomUUID(),
        pageId: doomed.id,
        segment: "device",
        value: "phone",
        content: instance(shared.id),
        label: "With it",
        experimentId,
      });
      const responses: Response[] = await Promise.all([
        call("DELETE", `/api/admin/components/${shared.id}`, cookie),
        call("DELETE", `/api/admin/pages/${doomed.id}`, cookie),
      ]);
      for (const response of responses)
        assert.ok(response.ok, `${round}: ${await response.clone().text()}`);
      const [gone] = await db
        .select({ id: schema.pages.id })
        .from(schema.pages)
        .where(eq(schema.pages.id, doomed.id));
      assert.equal(gone, undefined, `${round}`);
    }
    // And while an overlay its translation and split test link to is
    // renamed, which takes the same rows in the same order. The rename is
    // held at a component that links to it (after the translation, before
    // the variant) until the delete is waiting too.
    const opensIt = (name: string) =>
      ({
        ROOT: node("Page", {}, null, ["cta"]),
        cta: node(
          "Button",
          { label: "See the sale", href: overlayHref(name) },
          "ROOT",
        ),
      }) as unknown as PageContent;
    const waitingOnLocks = async (count: number) => {
      for (let tries = 0; tries < 200; tries++) {
        const { rows } = await db.execute<{ waiting: number }>(
          sql`select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
        );
        if ((rows[0]?.waiting ?? 0) >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.fail(`${count} waiting on a lock`);
    };
    for (const round of [1, 2]) {
      const sale = await ok<{ id: string; name: string }>(
        await call("POST", "/api/admin/overlays", cookie, {
          starter: "blank-modal",
          title: `Sale ${round} ${suffix}`,
        }),
        201,
      );
      pageIds.push(sale.id);
      const banner = await make(`Banner ${round}`, {
        tree: {
          ...cardTree(),
          cta: node(
            "Button",
            { label: "See the sale", href: overlayHref(sale.name) },
            "card",
          ),
        },
      });
      const doomed = await makePage(`Doomed link ${round}`);
      await db.insert(schema.pageTranslations).values({
        pageId: doomed.id,
        language: "fr",
        title: `Condamnée ${round}`,
        content: opensIt(sale.name),
      });
      const experimentId = crypto.randomUUID();
      experimentIds.push(experimentId);
      await db.insert(schema.experiments).values({
        id: experimentId,
        name: `Doomed link test ${round} ${suffix}`,
        kind: "page",
        status: "draft",
        allocation: "split",
        goal: { type: "event", event: "signup" },
        pageId: doomed.id,
      });
      await db.insert(schema.experimentVariants).values({
        id: crypto.randomUUID(),
        experimentId,
        key: "b",
        name: "With the sale",
        weight: 50,
        content: opensIt(sale.name),
        base: opensIt(sale.name),
        position: 1,
      });
      await db.insert(schema.pageRules).values({
        id: crypto.randomUUID(),
        pageId: doomed.id,
        segment: "device",
        value: "phone",
        content: opensIt(sale.name),
        label: "With the sale",
        experimentId,
      });
      const calls = await db.transaction(async (tx) => {
        await tx
          .select({ id: schema.siteComponents.id })
          .from(schema.siteComponents)
          .where(eq(schema.siteComponents.id, banner.id))
          .for("update");
        const renaming = call(
          "PUT",
          `/api/admin/overlays/${sale.id}/name`,
          cookie,
          { name: `${sale.name}-renamed` },
        );
        await waitingOnLocks(1);
        const deleting = call(
          "DELETE",
          `/api/admin/pages/${doomed.id}`,
          cookie,
        );
        await waitingOnLocks(2);
        return [renaming, deleting];
      });
      for (const response of await Promise.all(calls))
        assert.ok(response.ok, `${round}: ${await response.clone().text()}`);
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

    // R2: a canvas opened before an agent's save can't publish the draft
    // unseen, save its title over it, or save its old tree; with the
    // agent's draft loaded, it publishes, and the draft doesn't move.
    const canvas = await translations.get(roomy.id, "fr");
    await translations.saveText(
      adminId,
      roomy.id,
      "fr",
      [{ key: "inst--cta:label", text: "Commander" }],
      canvas.updatedAt,
    );
    await assert.rejects(
      translations.publish(adminId, roomy.id, "fr", {
        baseUpdatedAt: canvas.updatedAt,
      }),
      isConflict,
    );
    assert.equal((await translations.get(roomy.id, "fr")).publishedAt, null);
    await assert.rejects(
      translations.update(adminId, roomy.id, "fr", {
        title: "Vieux",
        baseUpdatedAt: canvas.updatedAt,
      }),
      isConflict,
    );
    await assert.rejects(
      translations.update(adminId, roomy.id, "fr", {
        content: canvas.content,
        baseUpdatedAt: canvas.updatedAt,
      }),
      isConflict,
    );
    const reloaded = await translations.get(roomy.id, "fr");
    const live = await translations.publish(adminId, roomy.id, "fr", {
      baseUpdatedAt: reloaded.updatedAt,
    });
    assert.equal(live.updatedAt, reloaded.updatedAt);
    assert.ok(live.publishedAt);

    // R5: a publish waits for a save holding the translation, then
    // publishes what it saved, and the draft keeps it.
    const pageTranslation = and(
      eq(schema.pageTranslations.pageId, roomy.id),
      eq(schema.pageTranslations.language, "fr"),
    );
    const meanwhile = instance(quote.id, null, [
      { layer: "cta", prop: "label", value: "Pendant" },
    ]);
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let taken = () => {};
    const holding = new Promise<void>((resolve) => {
      taken = resolve;
    });
    const saving = db.transaction(async (tx) => {
      await tx
        .select({ pageId: schema.pageTranslations.pageId })
        .from(schema.pageTranslations)
        .where(pageTranslation)
        .for("update");
      taken();
      await released;
      await tx
        .update(schema.pageTranslations)
        .set({ title: "Pendant", content: meanwhile, updatedAt: new Date() })
        .where(pageTranslation);
    });
    await holding;
    const publishing = translations.publish(adminId, roomy.id, "fr");
    await new Promise((resolve) => setTimeout(resolve, 200));
    release();
    await saving;
    const after = await publishing;
    assert.equal(after.title, "Pendant");
    assert.deepEqual(after.content, meanwhile);
    const [stored] = await db
      .select({ published: schema.pageTranslations.published })
      .from(schema.pageTranslations)
      .where(pageTranslation);
    assert.equal(stored?.published?.title, "Pendant");
    assert.deepEqual(stored?.published?.content, meanwhile);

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
    const purger = createComponents(db, { audit: createAudit(db) });
    const purged = await purger.purge();
    assert.ok(purged);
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
    // R6: a save holding an instance of it after that (an editor tab
    // open from before) is refused, asking for a reload, and changes
    // nothing: the instance has no layers left to become.
    const late = await makePage("Late", cardTree() as unknown as PageContent);
    const before = await storedPage(late.id);
    const refusedSave = await call(
      "PATCH",
      `/api/admin/pages/${late.id}`,
      cookie,
      {
        content: instance(old.id),
      },
    );
    assert.equal(refusedSave.status, 409, await refusedSave.clone().text());
    const lateError = (
      (await refusedSave.json()) as { error: { code: string; message: string } }
    ).error;
    assert.equal(lateError.code, "CONFLICT");
    assert.equal(
      lateError.message,
      `There's no component ${old.id}: it was deleted for good, or never existed. Reload to get what's saved and make your change again, or take out its instance.`,
    );
    assert.deepEqual((await storedPage(late.id)).content, before.content);
    // S4: one that never existed (an agent's mistyped id) is refused the
    // same way, named, and not told it was there when the tab opened.
    const madeUp = [crypto.randomUUID(), crypto.randomUUID()];
    const madeUpError = (
      (await (
        await call("PATCH", `/api/admin/pages/${late.id}`, cookie, {
          content: pair(madeUp[0] as string, madeUp[1] as string),
        })
      ).json()) as { error: { code: string; message: string } }
    ).error;
    assert.equal(madeUpError.code, "CONFLICT");
    assert.match(
      madeUpError.message,
      /^There are no components \S+, \S+: they were deleted for good, or never existed\./,
    );
    for (const id of madeUp) assert.ok(madeUpError.message.includes(id), id);
    assert.doesNotMatch(madeUpError.message, /since you opened/);
    assert.deepEqual((await storedPage(late.id)).content, before.content);
    await assert.rejects(
      translations.update(adminId, roomy.id, "fr", {
        content: instance(old.id),
      }),
      isConflict,
    );

    // R6: a save that still holds a deleted component's instance (a tab
    // open from before the delete) is kept as layers, and holds off the
    // purge for a week from then.
    const lingering = await make("Lingering");
    await ok(
      await call(
        "POST",
        `/api/admin/components/${lingering.id}/publish`,
        cookie,
      ),
    );
    const open = await makePage("Open", instance(lingering.id));
    await ok(
      await call("DELETE", `/api/admin/components/${lingering.id}`, cookie),
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${open.id}`, cookie, {
        content: instance(lingering.id),
      }),
    );
    assert.equal(
      Object.values((await storedPage(open.id)).content as PageContent).some(
        isInstance,
      ),
      false,
    );
    const seen = await db
      .select()
      .from(schema.siteComponentPresence)
      .where(eq(schema.siteComponentPresence.componentId, lingering.id));
    assert.deepEqual(
      seen.map((row) => [row.userId, row.tab]),
      [[adminId, "save"]],
    );
    await db
      .update(schema.siteComponents)
      .set({ deletedAt: weekAgo })
      .where(eq(schema.siteComponents.id, lingering.id));
    const lingered = await purger.purge();
    assert.equal(
      lingered?.some((each) => each.id === lingering.id),
      false,
      "seen this week",
    );
    const [marked] = await db
      .select({ checked: schema.siteComponents.purgeCheckedAt })
      .from(schema.siteComponents)
      .where(eq(schema.siteComponents.id, lingering.id));
    assert.ok(marked?.checked, "marked as looked at");
    // Last seen over a week ago, and looked at over a day ago: it goes.
    await db
      .update(schema.siteComponentPresence)
      .set({ seenAt: weekAgo })
      .where(eq(schema.siteComponentPresence.componentId, lingering.id));
    await db
      .update(schema.siteComponents)
      .set({ purgeCheckedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
      .where(eq(schema.siteComponents.id, lingering.id));
    assert.deepEqual(
      (await purger.purge())?.filter((each) => each.id === lingering.id),
      [{ id: lingering.id, name: lingering.name }],
    );

    // R4: a run looks at the oldest deleted first, `limit` at most; one
    // still held is marked and left for a day, so the next run gets to the
    // rest; and while another run holds the lock, a run does nothing.
    const days = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
    const kept = await make("Kept");
    const goneFirst = await make("Gone first");
    const goneNext = await make("Gone next");
    for (const each of [kept, goneFirst, goneNext])
      await ok(
        await call("DELETE", `/api/admin/components/${each.id}`, cookie),
      );
    for (const [each, age] of [
      [kept, 400],
      [goneFirst, 399],
      [goneNext, 398],
    ] as const)
      await db
        .update(schema.siteComponents)
        .set({ deletedAt: days(age) })
        .where(eq(schema.siteComponents.id, each.id));
    const shelf = await makePage("Shelf");
    await db
      .update(schema.pages)
      .set({ content: instance(kept.id) })
      .where(eq(schema.pages.id, shelf.id));
    // One at a time: the held one first, then, it being marked, the
    // others in turn.
    assert.deepEqual(await purger.purge({ limit: 1 }), []);
    assert.deepEqual(await purger.purge({ limit: 1 }), [
      { id: goneFirst.id, name: goneFirst.name },
    ]);
    assert.deepEqual(await purger.purge({ limit: 1 }), [
      { id: goneNext.id, name: goneNext.name },
    ]);
    assert.deepEqual(await purger.purge({ limit: 1 }), []);
    const [keptRow] = await db
      .select({ checked: schema.siteComponents.purgeCheckedAt })
      .from(schema.siteComponents)
      .where(eq(schema.siteComponents.id, kept.id));
    assert.ok(keptRow?.checked);
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(78, hashtext('component-purge'))`,
      );
      assert.equal(await purger.purge(), null);
    });

    // S1: one whose purge fails is logged and marked, so it's left a day
    // and can't hold up the rest; the run goes on to them, each audited as
    // it goes.
    const logged: unknown[][] = [];
    const watched = createComponents(db, {
      audit: createAudit(db),
      logger: {
        error: (...args: unknown[]) => {
          logged.push(args);
        },
      } as never,
    });
    const firstOut = await make("First out");
    const stuck = await make("Stuck");
    const lastOut = await make("Last out");
    for (const [each, age] of [
      [firstOut, 702],
      [stuck, 701],
      [lastOut, 700],
    ] as const) {
      await ok(
        await call("DELETE", `/api/admin/components/${each.id}`, cookie),
      );
      await db
        .update(schema.siteComponents)
        .set({ deletedAt: days(age) })
        .where(eq(schema.siteComponents.id, each.id));
    }
    const failing = `component_purge_fails_${suffix}`;
    await db.execute(
      sql.raw(
        `create function ${failing}() returns trigger language plpgsql as $$ begin raise exception 'the purge fails here'; end $$`,
      ),
    );
    await db.execute(
      sql.raw(
        `create trigger ${failing} before delete on site_components for each row when (old.id = '${stuck.id}') execute function ${failing}()`,
      ),
    );
    try {
      assert.deepEqual(await watched.purge({ limit: 3 }), [
        { id: firstOut.id, name: firstOut.name },
        { id: lastOut.id, name: lastOut.name },
      ]);
    } finally {
      await db.execute(
        sql.raw(`drop trigger if exists ${failing} on site_components`),
      );
      await db.execute(sql.raw(`drop function if exists ${failing}()`));
    }
    assert.deepEqual(
      logged.map((args) => (args[0] as { componentId?: string }).componentId),
      [stuck.id],
    );
    const cleanups = await db
      .select({ id: schema.auditLog.targetId })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "component.purged"),
          inArray(schema.auditLog.targetId, [
            firstOut.id,
            stuck.id,
            lastOut.id,
          ]),
        ),
      );
    assert.deepEqual(
      cleanups.map((row) => row.id).sort(),
      [firstOut.id, lastOut.id].sort(),
    );
    const [stuckRow] = await db
      .select({ checked: schema.siteComponents.purgeCheckedAt })
      .from(schema.siteComponents)
      .where(eq(schema.siteComponents.id, stuck.id));
    assert.ok(stuckRow?.checked, "marked as looked at");
    // Left today; a day on, with nothing failing, it goes.
    assert.deepEqual(await watched.purge({ limit: 3 }), []);
    await db
      .update(schema.siteComponents)
      .set({ purgeCheckedAt: days(2) })
      .where(eq(schema.siteComponents.id, stuck.id));
    assert.deepEqual(await watched.purge({ limit: 3 }), [
      { id: stuck.id, name: stuck.name },
    ]);

    // S1: one run's scan of each kind of row finds every one still held,
    // whichever kind holds it, and only the free one goes.
    const holdouts = {
      version: await make("In a version"),
      translation: await make("In a translation"),
      template: await make("In a template"),
      variant: await make("In a variant"),
      audience: await make("In an audience"),
      published: await make("Published"),
      free: await make("Free"),
    };
    let age = 810;
    for (const each of Object.values(holdouts)) {
      await ok(
        await call("DELETE", `/api/admin/components/${each.id}`, cookie),
      );
      await db
        .update(schema.siteComponents)
        .set({ deletedAt: days(age--) })
        .where(eq(schema.siteComponents.id, each.id));
    }
    const host = await makePage("Host");
    await db
      .update(schema.pages)
      .set({
        published: {
          title: "Host",
          description: "",
          content: instance(holdouts.published.id),
        },
      })
      .where(eq(schema.pages.id, host.id));
    await db.insert(schema.pageVersions).values({
      id: crypto.randomUUID(),
      pageId: host.id,
      number: 1,
      slug: host.slug,
      snapshot: {
        title: "Host",
        description: "",
        content: instance(holdouts.version.id),
      },
      changes: { added: 0, changed: 0, removed: 0, moved: 0, fields: [] },
    });
    await db.insert(schema.pageTranslations).values({
      pageId: host.id,
      language: "de",
      title: "Gastgeber",
      content: cardTree(),
      published: {
        title: "Gastgeber",
        description: "",
        content: instance(holdouts.translation.id),
      },
    });
    const templateId = crypto.randomUUID();
    templateIds.push(templateId);
    await db.insert(schema.pageTemplates).values({
      id: templateId,
      name: `Holding ${suffix}`,
      content: instance(holdouts.template.id),
      sections: [],
      settings: { headCode: "", noindex: false, inSiteSearch: true },
    });
    const hostTest = crypto.randomUUID();
    experimentIds.push(hostTest);
    await db.insert(schema.experiments).values({
      id: hostTest,
      name: `Host test ${suffix}`,
      kind: "page",
      status: "draft",
      allocation: "split",
      goal: { type: "event", event: "signup" },
      pageId: host.id,
    });
    await db.insert(schema.experimentVariants).values({
      id: crypto.randomUUID(),
      experimentId: hostTest,
      key: "b",
      name: "Copied",
      weight: 50,
      base: instance(holdouts.variant.id),
      position: 1,
    });
    await db.insert(schema.pageRules).values({
      id: crypto.randomUUID(),
      pageId: host.id,
      segment: "device",
      value: "tablet",
      content: instance(holdouts.audience.id),
      label: "Tablets",
    });
    assert.deepEqual(await watched.purge({ limit: 7 }), [
      { id: holdouts.free.id, name: holdouts.free.name },
    ]);
    const checked = await db
      .select({
        id: schema.siteComponents.id,
        checked: schema.siteComponents.purgeCheckedAt,
      })
      .from(schema.siteComponents)
      .where(
        inArray(
          schema.siteComponents.id,
          Object.values(holdouts).map((each) => each.id),
        ),
      );
    assert.equal(checked.length, 6);
    for (const row of checked) assert.ok(row.checked, row.id);
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, "save_page_translation"));
    await db.delete(schema.siteSettings);
    if (settingsBefore.length)
      await db.insert(schema.siteSettings).values(settingsBefore);
    if (experimentIds.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, experimentIds));
    if (templateIds.length)
      await db
        .delete(schema.pageTemplates)
        .where(inArray(schema.pageTemplates.id, templateIds));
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
