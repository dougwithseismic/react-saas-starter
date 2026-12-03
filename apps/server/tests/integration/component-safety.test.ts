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
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createComponents } from "../../src/modules/components/service.js";
import { createPageSchedules } from "../../src/modules/pages/schedules.js";
import { createPages } from "../../src/modules/pages/service.js";

// Reusable components (PRD 78) where they meet the rest of the site: an
// editor open from before a delete, old page versions, schedules, split
// tests, audiences and templates, previews, and drafts that lose a layer for
// a moment. Nothing ever renders blank, and nothing is lost to an undo.
test("components survive deletes, restores, schedules and undos", {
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
  const titleProp = {
    key: "title",
    label: "Title",
    kind: "text",
    layer: "title",
    prop: "text",
  };
  const instance = (
    component: string,
    variant: string | null = null,
  ): PageContent =>
    ({
      ROOT: node("Page", {}, null, ["inst"]),
      inst: node(
        "ComponentInstance",
        { component, variant, values: { title: "Team" }, overrides: [] },
        "ROOT",
      ),
    }) as unknown as PageContent;
  const isInstance = (layer: { type: { resolvedName: string } } | undefined) =>
    layer?.type.resolvedName === "ComponentInstance";

  try {
    const signup = await auth.api.signUpEmail({
      body: {
        email: `component-safety-${suffix}@example.com`,
        name: "component-safety",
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
          props: [titleProp],
          ...extra,
        }),
        201,
      );
      componentIds.push(made.id);
      return made;
    };
    const publish = (id: string, body?: unknown) =>
      call("POST", `/api/admin/components/${id}/publish`, cookie, body);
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
    const stored = async (id: string) => {
      const [row] = await db
        .select()
        .from(schema.pages)
        .where(eq(schema.pages.id, id));
      assert.ok(row);
      return row;
    };
    const live = async (slug: string) =>
      (
        await ok<{ page: { content: PageContent } }>(
          await call("GET", `/api/pages?path=/${slug}`),
        )
      ).page.content;

    // Two creates with one name at once: the name is taken once (L6).
    const racing = await Promise.all(
      [1, 2].map(() =>
        call("POST", "/api/admin/components", cookie, {
          name: `Racing ${suffix}`,
          tree: cardTree(),
        }),
      ),
    );
    const statuses = racing.map((response) => response.status).sort();
    assert.deepEqual(statuses, [201, 409]);
    for (const response of racing)
      if (response.status === 201)
        componentIds.push(((await response.json()) as SiteComponent).id);

    // H3: a layer removed from the main, then put back (an undo), keeps
    // its props and every variant's settings for it; a publish while it's
    // gone drops them.
    const hero = await make("Hero", {
      props: [
        titleProp,
        {
          key: "label",
          label: "Button label",
          kind: "text",
          layer: "cta",
          prop: "label",
        },
      ],
      variants: [
        {
          id: "dark",
          name: "Dark",
          draft: false,
          overrides: [{ layer: "cta", prop: "variant", value: "light" }],
        },
      ],
    });
    const withoutCta = cardTree();
    withoutCta.card.nodes = ["title"];
    const { cta: _cta, ...gone } = withoutCta;
    const removed = await ok<SiteComponent>(
      await patch(hero.id, { tree: gone, baseUpdatedAt: hero.updatedAt }),
    );
    assert.deepEqual(
      removed.props.map((prop) => prop.key),
      ["title", "label"],
    );
    assert.equal(removed.variants[0]?.overrides.length, 1);
    const undone = await ok<SiteComponent>(
      await patch(hero.id, {
        tree: cardTree(),
        baseUpdatedAt: removed.updatedAt,
      }),
    );
    assert.deepEqual(
      undone.props.map((prop) => prop.key),
      ["title", "label"],
    );
    assert.deepEqual(undone.variants[0]?.overrides, [
      { layer: "cta", prop: "variant", value: "light" },
    ]);
    await ok(await patch(hero.id, { tree: gone }));
    const tidied = await ok<SiteComponent>(await publish(hero.id));
    assert.deepEqual(
      tidied.props.map((prop) => prop.key),
      ["title"],
    );
    assert.deepEqual(tidied.variants[0]?.overrides, []);

    // M1: restoring a version whose variant name a draft variant took
    // since renames the draft one; past the variant limit it's refused.
    const tones = await make("Tones", {
      variants: [{ id: "dark", name: "Dark", draft: false, overrides: [] }],
    });
    await ok(await publish(tones.id));
    const [toneVersion] = (
      await ok<{ versions: { id: string }[] }>(
        await call("GET", `/api/admin/components/${tones.id}/versions`, cookie),
      )
    ).versions;
    assert.ok(toneVersion);
    await ok(
      await patch(tones.id, {
        variants: [
          { id: "dark-again", name: "Dark", draft: true, overrides: [] },
        ],
      }),
    );
    const restoredTones = await ok<SiteComponent>(
      await call(
        "POST",
        `/api/admin/components/${tones.id}/versions/${toneVersion.id}/restore`,
        cookie,
      ),
    );
    assert.deepEqual(
      restoredTones.variants.map((variant) => [variant.id, variant.name]),
      [
        ["dark", "Dark"],
        ["dark-again", "Dark 2"],
      ],
    );
    await ok(
      await patch(tones.id, {
        variants: Array.from({ length: 20 }, (_, index) => ({
          id: `draft-${index}`,
          name: `Draft ${index}`,
          draft: true,
          overrides: [],
        })),
      }),
    );
    assert.match(
      await refused(
        await call(
          "POST",
          `/api/admin/components/${tones.id}/versions/${toneVersion.id}/restore`,
          cookie,
        ),
        400,
      ),
      /would give it 21 variants/,
    );

    // M9: a preview shows what "Publish page and component", the default,
    // would put live: the component's draft, with the draft variant the
    // page shows made ready as that publish makes it.
    const badge = await make("Badge", {
      variants: [
        {
          id: "loud",
          name: "Loud",
          draft: true,
          overrides: [{ layer: "cta", prop: "label", value: "Now!" }],
        },
      ],
    });
    const previewed = await makePage("Previewed", instance(badge.id, "loud"));
    const link = await ok<{ token: string }>(
      await call(
        "POST",
        `/api/admin/pages/${previewed.id}/preview-links`,
        cookie,
        { expiresInDays: 1 },
      ),
      201,
    );
    const preview = await ok<{ page: { content: PageContent } }>(
      await call("GET", `/api/preview/${link.token}`),
    );
    assert.equal(preview.page.content["inst--cta"]?.props.label, "Now!");
    assert.equal(preview.page.content["inst--title"]?.props.text, "Team");
    // Only shown: the component's draft keeps the variant a draft.
    const badgeNow = await ok<SiteComponent>(
      await call("GET", `/api/admin/components/${badge.id}`, cookie),
    );
    assert.equal(badgeNow.variants[0]?.draft, true);

    // M5: the list counts split tests, audiences and templates too; M4: a
    // delete detaches the drafts among them with the draft's look, so a
    // never-published component's layers aren't lost.
    const offer = await make("Offer");
    const tested = await makePage("Tested", instance(offer.id));
    const experimentId = crypto.randomUUID();
    experimentIds.push(experimentId);
    await db.insert(schema.experiments).values({
      id: experimentId,
      name: `Offer test ${suffix}`,
      kind: "page",
      status: "draft",
      allocation: "split",
      goal: { type: "event", event: "signup" },
      pageId: tested.id,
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
        name: "With the offer",
        weight: 50,
        content: instance(offer.id),
        base: instance(offer.id),
        position: 1,
      },
    ]);
    await db.insert(schema.pageRules).values({
      id: crypto.randomUUID(),
      pageId: tested.id,
      segment: "device",
      value: "mobile",
      content: instance(offer.id),
      label: "Phones",
    });
    const templateId = crypto.randomUUID();
    templateIds.push(templateId);
    await db.insert(schema.pageTemplates).values({
      id: templateId,
      name: `Offer template ${suffix}`,
      content: instance(offer.id),
      sections: [],
      settings: { headCode: "", noindex: false, inSiteSearch: true },
    });
    const listed = await ok<ComponentList>(
      await call("GET", "/api/admin/components", cookie),
    );
    assert.deepEqual(
      listed.components.find((item) => item.id === offer.id)?.elsewhere,
      { liveTests: 0, draftTests: 1, audiences: 1, templates: 1 },
    );
    const offerGone = await ok<ComponentDeleted>(
      await call("DELETE", `/api/admin/components/${offer.id}`, cookie),
    );
    assert.deepEqual(offerGone.elsewhere, {
      liveTests: 0,
      draftTests: 1,
      audiences: 1,
      templates: 1,
    });
    const [armB] = await db
      .select()
      .from(schema.experimentVariants)
      .where(
        and(
          eq(schema.experimentVariants.experimentId, experimentId),
          eq(schema.experimentVariants.key, "b"),
        ),
      );
    assert.ok(armB);
    const arm = armB.content as PageContent;
    assert.equal(arm.inst?.type.resolvedName, "Stack");
    assert.equal(arm["inst--title"]?.props.text, "Team");
    assert.equal((armB.base as PageContent)["inst--cta"]?.props.label, "Buy");
    const [rule] = await db
      .select()
      .from(schema.pageRules)
      .where(eq(schema.pageRules.pageId, tested.id));
    assert.ok(rule);
    assert.equal(
      (rule.content as PageContent)["inst--cta"]?.type.resolvedName,
      "Button",
    );
    const [template] = await db
      .select()
      .from(schema.pageTemplates)
      .where(eq(schema.pageTemplates.id, templateId));
    assert.equal(
      Object.values(template?.content as PageContent).some(isInstance),
      false,
    );
    // L7: its editor's heartbeat after the delete is a 404, not a 500.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/components/${offer.id}/presence`,
          cookie,
          {
            tab: "editor-tab-1",
            editing: true,
          },
        )
      ).status,
      404,
    );
    // Hidden from the list and the insert panel, but kept.
    assert.equal(
      (
        await ok<ComponentList>(
          await call("GET", "/api/admin/components", cookie),
        )
      ).components.some((item) => item.id === offer.id),
      false,
    );
    const [kept] = await db
      .select({ deletedAt: schema.siteComponents.deletedAt })
      .from(schema.siteComponents)
      .where(eq(schema.siteComponents.id, offer.id));
    assert.ok(kept?.deletedAt);

    // H1 and H2: a page with a published component, published, with a
    // version holding the instance. An editor opened before the delete is
    // refused; a save that doesn't say what it read gets plain layers; an
    // old version restored gets them too, as last published.
    const card = await make("Card");
    await ok(await publish(card.id));
    const home = await makePage("Home", instance(card.id));
    await ok(await call("POST", `/api/admin/pages/${home.id}/publish`, cookie));
    const opened = await stored(home.id);
    const [homeVersion] = await db
      .select({ id: schema.pageVersions.id })
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, home.id))
      .orderBy(desc(schema.pageVersions.number))
      .limit(1);
    assert.ok(homeVersion);
    const cardGone = await ok<ComponentDeleted>(
      await call("DELETE", `/api/admin/components/${card.id}`, cookie),
    );
    assert.deepEqual(cardGone.pages, [{ id: home.id, title: "Home" }]);
    const detached = await stored(home.id);
    assert.ok(detached.updatedAt > opened.updatedAt, "the page moved on");
    assert.equal(detached.updatedBy, adminId);
    // The stale tab's autosave, with the instance: refused.
    assert.match(
      await refused(
        await call("PATCH", `/api/admin/pages/${home.id}`, cookie, {
          content: instance(card.id),
          baseUpdatedAt: opened.updatedAt.toISOString(),
        }),
        409,
      ),
      /changed/i,
    );
    // Saved without a base: plain layers, as it last looked live.
    await ok(
      await call("PATCH", `/api/admin/pages/${home.id}`, cookie, {
        content: instance(card.id),
      }),
    );
    let draft = (await stored(home.id)).content as PageContent;
    assert.equal(draft.inst?.type.resolvedName, "Stack");
    assert.equal(draft["inst--title"]?.props.text, "Team");
    assert.equal(Object.values(draft).some(isInstance), false);
    // The version from before the delete: its preview shows what restoring
    // it gives, and restoring gives it.
    const versionShown = (
      await ok<{ content: PageContent }>(
        await call(
          "GET",
          `/api/admin/pages/${home.id}/versions/${homeVersion.id}`,
          cookie,
        ),
      )
    ).content;
    assert.equal(versionShown.inst?.type.resolvedName, "Stack");
    assert.equal(versionShown["inst--cta"]?.props.label, "Buy");
    assert.equal(Object.values(versionShown).some(isInstance), false);
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${home.id}/versions/${homeVersion.id}/restore`,
        cookie,
        {},
      ),
    );
    draft = (await stored(home.id)).content as PageContent;
    assert.equal(draft.inst?.type.resolvedName, "Stack");
    assert.equal(draft["inst--cta"]?.props.label, "Buy");
    assert.equal(Object.values(draft).some(isInstance), false);
    await ok(await call("POST", `/api/admin/pages/${home.id}/publish`, cookie));
    assert.equal((await live(home.slug))["inst--title"]?.props.text, "Team");

    // M7: a scheduled publish keeps the answer to "publish its components
    // too?" and does it when it runs, audited as the scheduler's.
    const banner = await make("Banner");
    const launch = await makePage("Launch", instance(banner.id));
    const schedule = `/api/admin/pages/${launch.id}/schedule`;
    const minutes = (n: number) => new Date(Date.now() + n * 60_000);
    assert.match(
      await refused(
        await call("PUT", schedule, cookie, {
          action: "publish",
          at: minutes(10).toISOString(),
          components: ["not-on-it"],
        }),
        400,
      ),
      /isn't on the page/,
    );
    const set = await ok<{ components: string[] }>(
      await call("PUT", schedule, cookie, {
        action: "publish",
        at: minutes(10).toISOString(),
        components: [banner.id],
      }),
    );
    assert.deepEqual(set.components, [banner.id]);
    // N9: moved without saying, it publishes the page alone; asked again,
    // it keeps what was chosen.
    const moved = await ok<{ components: string[] }>(
      await call("PUT", schedule, cookie, {
        action: "publish",
        at: minutes(12).toISOString(),
      }),
    );
    assert.deepEqual(moved.components, []);
    const asked = await ok<{ components: string[] }>(
      await call("PUT", schedule, cookie, {
        action: "publish",
        at: minutes(12).toISOString(),
        components: [banner.id],
      }),
    );
    assert.deepEqual(asked.components, [banner.id]);
    // H2: a scheduled page whose component is deleted before it runs.
    const ticker = await make("Ticker");
    await ok(await publish(ticker.id));
    const later = await makePage("Later", instance(ticker.id));
    await ok(
      await call("PUT", `/api/admin/pages/${later.id}/schedule`, cookie, {
        action: "publish",
        at: minutes(10).toISOString(),
        components: [ticker.id],
      }),
    );
    await ok(
      await call("DELETE", `/api/admin/components/${ticker.id}`, cookie),
    );
    // As if a copy holding the instance had slipped back into the draft.
    await db
      .update(schema.pages)
      .set({ content: instance(ticker.id) })
      .where(eq(schema.pages.id, later.id));
    const runner = createPageSchedules(db, {
      pages: createPages(db),
      components: createComponents(db),
      audit: createAudit(db),
      now: () => minutes(15),
    });
    const ran = await runner.run();
    assert.equal(ran.published, 2, JSON.stringify(ran));
    assert.equal(ran.failed, 0);
    const [bannerRow] = await db
      .select()
      .from(schema.siteComponents)
      .where(eq(schema.siteComponents.id, banner.id));
    assert.ok(bannerRow?.publishedAt, "the banner went live with it");
    const launched = await live(launch.slug);
    assert.equal(launched.inst?.type.resolvedName, "Stack");
    assert.equal(launched["inst--title"]?.props.text, "Team");
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "component.published"),
          eq(schema.auditLog.targetId, banner.id),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    assert.equal(audited?.actorId, adminId);
    assert.deepEqual(audited?.details, { with: launch.id, scheduled: true });
    const tickerPage = await live(later.slug);
    assert.equal(tickerPage.inst?.type.resolvedName, "Stack");
    assert.equal(tickerPage["inst--cta"]?.props.label, "Buy");
    assert.equal(Object.values(tickerPage).some(isInstance), false);
    assert.equal(
      Object.values((await stored(later.id)).content as PageContent).some(
        isInstance,
      ),
      false,
      "the draft has the layers too",
    );

    // M8: an agent translating a page translates the words its instances
    // show: a text prop's as the instance's value, the main's other words
    // as overrides, in the translation's copy only. The main stays shared.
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
    const quote = await make("Quote");
    await ok(await publish(quote.id));
    const global = await makePage("Global", instance(quote.id));
    await ok(
      await call("POST", `/api/admin/pages/${global.id}/publish`, cookie),
    );
    const tool = async (name: string, input: unknown) => {
      const response = await call("POST", `/api/agent/tools/${name}`, cookie, {
        input,
      });
      return {
        status: response.status,
        body: (await response.json()) as {
          result: {
            fields: { key: string; text: string }[];
            baseUpdatedAt: string | null;
          };
        },
      };
    };
    const read = await tool("get_page_text", {
      pageId: global.id,
      language: "fr",
    });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    assert.deepEqual(
      read.body.result.fields.map((field) => [field.key, field.text]),
      [
        ["@title", "Global"],
        ["inst:values.title", "Team"],
        ["inst--cta:label", "Buy"],
      ],
    );
    const saved = await tool("save_page_translation", {
      pageId: global.id,
      language: "fr",
      fields: [
        { key: "inst:values.title", text: "Équipe" },
        { key: "inst--cta:label", text: "Acheter" },
      ],
      baseUpdatedAt: null,
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const translations = `/api/admin/pages/${global.id}/translations`;
    const french = await ok<{ content: PageContent }>(
      await call("GET", `${translations}/fr`, cookie),
    );
    assert.deepEqual(french.content.inst?.props, {
      component: quote.id,
      variant: null,
      values: { title: "Équipe" },
      overrides: [{ layer: "cta", prop: "label", value: "Acheter" }],
    });
    await ok(await call("POST", `${translations}/fr/publish`, cookie));
    const shownFr = await live(`fr/${global.slug}`);
    assert.equal(shownFr["inst--title"]?.props.text, "Équipe");
    assert.equal(shownFr["inst--cta"]?.props.label, "Acheter");
    const shownEn = await live(global.slug);
    assert.equal(shownEn["inst--title"]?.props.text, "Team");
    assert.equal(shownEn["inst--cta"]?.props.label, "Buy");

    // A component's tree is a page's: its saves refuse a link the site
    // doesn't allow (PRD 97 part B), in the main or a variant, and so does
    // a page whose instance puts one in, each read as its layer reads it.
    const unsafe = "[Go](javascript:alert(1))";
    const linkRefused = /^A link can't go to a javascript: address/;
    const titled = (text: string, format?: string) => ({
      ...cardTree(),
      title: node(
        "Text",
        { text, tag: "h3", ...(format ? { format } : {}) },
        "card",
      ),
    });
    assert.match(
      await refused(
        await call("POST", "/api/admin/components", cookie, {
          name: `Unsafe ${suffix}`,
          tree: titled(unsafe, "markdown"),
        }),
        400,
      ),
      linkRefused,
    );
    const formatted = await make("Formatted", {
      tree: titled("**Starter**", "markdown"),
    });
    const variantWith = (override: Record<string, unknown>) => ({
      variants: [
        {
          id: "loud",
          name: "Loud",
          draft: true,
          overrides: [{ layer: "title", ...override }],
        },
      ],
    });
    assert.match(
      await refused(
        await patch(formatted.id, variantWith({ prop: "text", value: unsafe })),
        400,
      ),
      /^In the Loud variant, a link can't go to a javascript: address/,
    );
    // The same words in a plain text are words; a variant making them
    // Markdown makes them a link.
    const worded = await make("Worded", { tree: titled(unsafe) });
    assert.match(
      await refused(
        await patch(
          worded.id,
          variantWith({ prop: "format", value: "markdown" }),
        ),
        400,
      ),
      /^In the Loud variant, a link can't go/,
    );
    const placed = (
      component: string,
      props: Record<string, unknown>,
    ): PageContent =>
      ({
        ROOT: node("Page", {}, null, ["inst"]),
        inst: node(
          "ComponentInstance",
          { component, variant: null, values: {}, overrides: [], ...props },
          "ROOT",
        ),
      }) as unknown as PageContent;
    const holder = await makePage("Holder");
    const save = (content: PageContent) =>
      call("PATCH", `/api/admin/pages/${holder.id}`, cookie, { content });
    assert.match(
      await refused(
        await save(placed(formatted.id, { values: { title: unsafe } })),
        400,
      ),
      linkRefused,
    );
    assert.match(
      await refused(
        await save(
          placed(formatted.id, {
            overrides: [{ layer: "title", prop: "text", value: unsafe }],
          }),
        ),
        400,
      ),
      linkRefused,
    );
    await ok(await save(placed(formatted.id, { values: { title: "*Team*" } })));
    await ok(await save(placed(quote.id, { values: { title: unsafe } })));
    const placedKept = (await stored(holder.id)).content as PageContent;
    assert.deepEqual(placedKept.inst?.props.values, { title: unsafe });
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
