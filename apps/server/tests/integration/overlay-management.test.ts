import assert from "node:assert/strict";
import test from "node:test";
import {
  type AnalyticsOverview,
  type OverlayLinkers,
  type OverlayList,
  type OverlayRenameResult,
  type OverlayResults,
  type OverlaySettings,
  type OverlaySummary,
  type OverlayTestResult,
  overlayHref,
  overlayNamesIn,
  type Page,
  type SiteComponent,
  type SiteOverlay,
  type SitePage,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { windowDays } from "../../src/modules/analytics/metrics.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Managing overlays (PRD 88, part C), against a database: pause and resume
// change the live site without a publish, duplicate and rename keep links
// working, results count as Admin → Analytics counts, Test it makes a split
// test, and a translated page carries the overlay in its language.

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

test("admins pause, duplicate, rename, measure, test and translate overlays", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const pageIds: string[] = [];
  const experimentIds: string[] = [];
  const eventIds: string[] = [];
  const settingsBefore = await db.select().from(schema.siteSettings);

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
        "user-agent": browser,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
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

  try {
    const admin = await signup("manage-admin");
    const viewer = await signup("manage-viewer");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(inArray(schema.session.userId, [admin.id, viewer.id]));

    const getPage = (id: string) =>
      call("GET", `/api/admin/pages/${id}`, admin.cookie).then((response) =>
        ok<Page>(response),
      );
    async function saveSettings(
      id: string,
      change: (settings: OverlaySettings) => OverlaySettings,
    ) {
      const current = await getPage(id);
      const root = current.content.ROOT as { props: Record<string, unknown> };
      return call("PATCH", `/api/admin/pages/${id}`, admin.cookie, {
        content: {
          ...current.content,
          ROOT: {
            ...root,
            props: {
              ...root.props,
              overlay: change(root.props.overlay as OverlaySettings),
            },
          },
        },
      });
    }
    const publish = (id: string) =>
      call("POST", `/api/admin/pages/${id}/publish`, admin.cookie).then(
        (response) => ok(response),
      );

    // An overlay that opens by itself after 5 seconds, on every page.
    const overlay = await ok<OverlaySummary>(
      await call("POST", "/api/admin/overlays", admin.cookie, {
        starter: "blank-modal",
        title: `Spring sale ${suffix}`,
      }),
      201,
    );
    pageIds.push(overlay.id);
    assert.equal(overlay.settings?.paused, false);
    assert.equal(overlay.scheduledAt, null);
    // The blank modal's button goes to a page.
    assert.equal(overlay.goal, "convert");
    assert.deepEqual(overlay.week, { shows: 0, conversions: 0 });
    await ok(
      await saveSettings(overlay.id, (settings) => ({
        ...settings,
        triggers: { ...settings.triggers, delay: 5 },
      })),
    );

    // A draft can't pause: there's nothing live to stop.
    const early = await call(
      "POST",
      `/api/admin/overlays/${overlay.id}/pause`,
      admin.cookie,
      {},
    );
    assert.equal(early.status, 409);
    await publish(overlay.id);

    // Two pages: one links to it, one doesn't.
    async function page(name: string, content?: unknown) {
      const created = await ok<Page>(
        await call("POST", "/api/admin/pages", admin.cookie, {
          title: name,
          slug: `${name}-${suffix}`,
        }),
        201,
      );
      pageIds.push(created.id);
      if (content)
        await ok(
          await call("PATCH", `/api/admin/pages/${created.id}`, admin.cookie, {
            content,
          }),
        );
      await publish(created.id);
      return created;
    }
    const linkTo = (name: string) => ({
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: ["cta"],
      },
      cta: {
        type: { resolvedName: "Button" },
        props: { label: "See the sale", href: overlayHref(name) },
        nodes: [],
        parent: "ROOT",
      },
    });
    const linking = await page("manage-link", linkTo(overlay.name));
    const plain = await page("manage-plain");
    const site = (path: string) =>
      call("GET", `/api/pages?path=${encodeURIComponent(path)}`).then(
        (response) => ok<SitePage>(response),
      );
    const carried = async (path: string) =>
      (await site(path)).overlays?.find(
        (item: SiteOverlay) => item.id === overlay.id,
      );
    assert.equal((await carried(`/${plain.slug}`))?.targeted, true);

    // The overlays a link or an in-place spot asks for are read once for
    // a run of requests (a crawl of the docs, PRD 106): a change made
    // behind the admin's back shows after the next change in the admin.
    const named = () => call("GET", `/api/site/overlays/${overlay.name}`);
    assert.equal((await named()).status, 200);
    const [live] = await db
      .update(schema.pages)
      .set({ publishedAt: null })
      .where(eq(schema.pages.id, overlay.id))
      .returning({ publishedAt: schema.pages.publishedAt });
    assert.equal(live?.publishedAt, null);
    assert.equal((await named()).status, 200, "read once");
    await ok(
      await call("PATCH", `/api/admin/pages/${plain.id}`, admin.cookie, {
        title: "manage-plain",
      }),
    );
    assert.equal((await named()).status, 404, "read again after a change");
    await db
      .update(schema.pages)
      .set({ publishedAt: new Date() })
      .where(eq(schema.pages.id, overlay.id));
    await ok(
      await call("PATCH", `/api/admin/pages/${plain.id}`, admin.cookie, {
        title: "manage-plain",
      }),
    );
    assert.equal((await named()).status, 200);

    // Viewers read, never write.
    for (const [method, path, body] of [
      ["POST", `/api/admin/overlays/${overlay.id}/pause`, {}],
      ["POST", `/api/admin/overlays/${overlay.id}/resume`],
      ["POST", `/api/admin/overlays/${overlay.id}/duplicate`],
      ["PUT", `/api/admin/overlays/${overlay.id}/name`, { name: "x" }],
      ["POST", `/api/admin/overlays/${overlay.id}/test`],
    ] as const)
      assert.equal(
        (await call(method, path, viewer.cookie, body)).status,
        403,
        path,
      );
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/overlays/${overlay.id}/results`,
          viewer.cookie,
        )
      ).status,
      200,
    );

    // Pause: its automatic triggers stop on the live site at once, without
    // a publish; links to it still open it.
    const before = await getPage(overlay.id);
    const paused = await ok<OverlaySummary>(
      await call(
        "POST",
        `/api/admin/overlays/${overlay.id}/pause`,
        admin.cookie,
        {},
      ),
    );
    assert.equal(paused.settings?.paused, true);
    assert.equal(paused.settings?.pausedLinks, "open");
    assert.equal(paused.hasUnpublishedChanges, false);
    assert.equal(paused.updatedAt, before.updatedAt);
    assert.equal(await carried(`/${plain.slug}`), undefined);
    const onLink = await carried(`/${linking.slug}`);
    assert.equal(onLink?.targeted, false);
    assert.equal(onLink?.settings.paused, true);
    assert.equal(
      (await call("GET", `/api/site/overlays/${overlay.name}`)).status,
      200,
    );
    // An editor opened before the pause saves without undoing it.
    await ok(
      await saveSettings(overlay.id, (settings) => ({
        ...settings,
        paused: false,
        width: 520,
      })),
    );
    assert.equal(
      (
        (await getPage(overlay.id)).content.ROOT as unknown as {
          props: { overlay: OverlaySettings };
        }
      ).props.overlay.paused,
      true,
    );
    // Links off: nothing opens it.
    await ok(
      await call(
        "POST",
        `/api/admin/overlays/${overlay.id}/pause`,
        admin.cookie,
        { links: "off" },
      ),
    );
    assert.equal(await carried(`/${linking.slug}`), undefined);
    assert.equal(
      (await call("GET", `/api/site/overlays/${overlay.name}`)).status,
      404,
    );
    const listed = await ok<OverlayList>(
      await call("GET", "/api/admin/overlays", admin.cookie),
    );
    assert.equal(
      listed.overlays.find((item) => item.id === overlay.id)?.settings?.paused,
      true,
    );
    const resumed = await ok<OverlaySummary>(
      await call(
        "POST",
        `/api/admin/overlays/${overlay.id}/resume`,
        admin.cookie,
      ),
    );
    assert.equal(resumed.settings?.paused, false);
    assert.equal((await carried(`/${plain.slug}`))?.targeted, true);

    // Duplicate: a new draft of its own, not paused, under its own name.
    const copy = await ok<OverlaySummary>(
      await call(
        "POST",
        `/api/admin/overlays/${overlay.id}/duplicate`,
        admin.cookie,
      ),
      201,
    );
    pageIds.push(copy.id);
    assert.equal(copy.title, `Spring sale ${suffix} (copy)`);
    assert.equal(copy.status, "draft");
    assert.notEqual(copy.name, overlay.name);
    assert.equal(copy.settings?.triggers.delay, 5);
    assert.equal(copy.settings?.paused, false);

    // Change the link name: who links to it, then every draft follows. A
    // running page test's variant and an audience's content link to it
    // too: visitors see those with no publish step.
    const heroTest = `hero_${suffix}`;
    experimentIds.push(heroTest);
    await db.insert(schema.experiments).values({
      id: heroTest,
      name: `Hero test ${suffix}`,
      kind: "page",
      status: "running",
      allocation: "split",
      goal: { kind: "form" },
      pageId: plain.id,
      startedAt: new Date(),
    });
    const variantBefore = new Date("2026-01-01T00:00:00Z");
    await db.insert(schema.experimentVariants).values(
      ["a", "b"].map((key, position) => ({
        id: `${heroTest}-${key}`,
        experimentId: heroTest,
        key,
        name: key === "a" ? "Control" : "Variant B",
        weight: 50,
        content: key === "a" ? null : linkTo(overlay.name),
        position,
        updatedAt: variantBefore,
      })),
    );
    const ruleId = crypto.randomUUID();
    await db.insert(schema.pageRules).values({
      id: ruleId,
      pageId: plain.id,
      segment: "device",
      value: "phone",
      label: "Variant B",
      content: linkTo(overlay.name),
      experimentId: heroTest,
    });
    const linkingBefore = await getPage(linking.id);
    assert.equal(linkingBefore.hasUnpublishedChanges, false);
    const linkers = await ok<OverlayLinkers>(
      await call(
        "GET",
        `/api/admin/overlays/${overlay.id}/links`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      linkers.pages.map(({ id, draft, live, path }) => ({
        id,
        draft,
        live,
        path,
      })),
      [{ id: linking.id, draft: true, live: true, path: `/${linking.slug}` }],
    );
    assert.deepEqual(linkers.elsewhere, [
      {
        id: heroTest,
        kind: "test",
        title: `Hero test ${suffix} on manage-plain`,
      },
      {
        id: plain.id,
        kind: "audience",
        title: "manage-plain: Variant B for Phone",
      },
    ]);
    assert.equal(
      (
        await call(
          "PUT",
          `/api/admin/overlays/${overlay.id}/name`,
          admin.cookie,
          { name: copy.name },
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await call(
          "PUT",
          `/api/admin/overlays/${overlay.id}/name`,
          admin.cookie,
          { name: "Not A Name" },
        )
      ).status,
      400,
    );
    const newName = `sale-${suffix}`;
    const renamed = await ok<OverlayRenameResult>(
      await call(
        "PUT",
        `/api/admin/overlays/${overlay.id}/name`,
        admin.cookie,
        {
          name: newName,
        },
      ),
    );
    assert.equal(renamed.overlay.name, newName);
    assert.deepEqual(
      renamed.rewritten.map((item) => item.id),
      [linking.id],
    );
    assert.deepEqual(
      renamed.publish.map((item) => item.id),
      [linking.id],
    );
    assert.deepEqual(
      renamed.relinked.map((item) => [item.kind, item.id]),
      [
        ["test", heroTest],
        ["audience", plain.id],
      ],
    );
    // The rewrite is an edit like any other: the draft shows unpublished
    // changes, and an editor opened before it can't save the old name back.
    const relinked = await getPage(linking.id);
    assert.ok(overlayNamesIn([relinked.content]).has(newName));
    assert.ok(!overlayNamesIn([relinked.content]).has(overlay.name));
    assert.equal(relinked.hasUnpublishedChanges, true);
    assert.equal(relinked.updatedBy, admin.id);
    assert.ok(relinked.updatedAt > linkingBefore.updatedAt);
    assert.equal(
      (
        await call("PATCH", `/api/admin/pages/${linking.id}`, admin.cookie, {
          content: linkingBefore.content,
          baseUpdatedAt: linkingBefore.updatedAt,
        })
      ).status,
      409,
    );
    // The test's variant and the audience's content follow at once.
    const [variantAfter] = await db
      .select()
      .from(schema.experimentVariants)
      .where(eq(schema.experimentVariants.id, `${heroTest}-b`));
    assert.ok(overlayNamesIn([variantAfter?.content]).has(newName));
    assert.ok(!overlayNamesIn([variantAfter?.content]).has(overlay.name));
    assert.ok(
      (variantAfter?.updatedAt.getTime() ?? 0) > variantBefore.getTime(),
    );
    const [ruleAfter] = await db
      .select({ content: schema.pageRules.content })
      .from(schema.pageRules)
      .where(eq(schema.pageRules.id, ruleId));
    assert.ok(overlayNamesIn([ruleAfter?.content]).has(newName));
    assert.ok(!overlayNamesIn([ruleAfter?.content]).has(overlay.name));
    assert.equal(
      (await call("GET", `/api/site/overlays/${newName}`)).status,
      200,
    );
    await db
      .update(schema.experiments)
      .set({ status: "completed", endedAt: new Date() })
      .where(eq(schema.experiments.id, heroTest));

    // Applying a page test's winner copied before a pause keeps the pause:
    // only Pause and Resume change it.
    const unpaused = await getPage(overlay.id);
    const winnerTest = `winner_${suffix}`;
    experimentIds.push(winnerTest);
    await db.insert(schema.experiments).values({
      id: winnerTest,
      name: `Overlay words ${suffix}`,
      kind: "page",
      status: "completed",
      allocation: "split",
      goal: { kind: "form" },
      pageId: overlay.id,
      startedAt: new Date(),
      endedAt: new Date(),
    });
    const winnerRoot = unpaused.content.ROOT as unknown as {
      props: { overlay: OverlaySettings };
    };
    await db.insert(schema.experimentVariants).values(
      ["a", "b"].map((key, position) => ({
        id: `${winnerTest}-${key}`,
        experimentId: winnerTest,
        key,
        name: key === "a" ? "Control" : "Variant B",
        weight: 50,
        content:
          key === "a"
            ? null
            : {
                ...unpaused.content,
                ROOT: {
                  ...winnerRoot,
                  props: {
                    ...winnerRoot.props,
                    overlay: {
                      ...winnerRoot.props.overlay,
                      paused: false,
                      width: 480,
                    },
                  },
                },
              },
        position,
      })),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/overlays/${overlay.id}/pause`,
        admin.cookie,
        {},
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/experiments/${winnerTest}/apply`,
        admin.cookie,
        { variantId: `${winnerTest}-b` },
      ),
    );
    const applied = (
      (await getPage(overlay.id)).content.ROOT as unknown as {
        props: { overlay: OverlaySettings };
      }
    ).props.overlay;
    assert.equal(applied.width, 480);
    assert.equal(applied.paused, true);
    await ok(
      await call(
        "POST",
        `/api/admin/overlays/${overlay.id}/resume`,
        admin.cookie,
      ),
    );

    // Results: counted as Admin → Analytics counts, from the start of the
    // window's first UTC day.
    const overview = async () =>
      (
        await ok<AnalyticsOverview>(
          await call(
            "GET",
            "/api/admin/analytics/overview?days=7",
            admin.cookie,
          ),
        )
      ).events.find((row) => row.name === "overlay_shown")?.count ?? 0;
    const shownBefore = await overview();
    const start = new Date(`${windowDays(7)[0]}T00:00:00Z`);
    const event = (
      name: string,
      properties: Record<string, string>,
      at = new Date(),
      path: string | null = `/${plain.slug}`,
    ) => {
      const id = crypto.randomUUID();
      eventIds.push(id);
      return {
        id,
        name,
        source: "client",
        visitorId: `v-${suffix}`,
        sessionId: `s-${suffix}`,
        path,
        properties: { overlay: overlay.id, ...properties },
        occurredAt: at,
      };
    };
    await db.insert(schema.analyticsEvents).values([
      event("overlay_shown", {
        trigger: "delay",
        device: "desktop",
        source: "search",
      }),
      event("overlay_shown", {
        trigger: "delay",
        device: "phone",
        source: "direct",
      }),
      event(
        "overlay_shown",
        { trigger: "link", device: "desktop", source: "search" },
        start,
        `/${linking.slug}`,
      ),
      // Before the window: not counted, here or in Analytics.
      event(
        "overlay_shown",
        { trigger: "delay", device: "desktop", source: "search" },
        new Date(start.getTime() - 1000),
      ),
      event("overlay_closed", { how: "button" }),
      event("overlay_converted", {
        action: "link",
        trigger: "delay",
        device: "desktop",
        source: "search",
      }),
    ]);
    const results = await ok<OverlayResults>(
      await call(
        "GET",
        `/api/admin/overlays/${overlay.id}/results?days=7`,
        admin.cookie,
      ),
    );
    assert.equal((await overview()) - shownBefore, results.totals.shows);
    assert.deepEqual(results.totals, {
      shows: 3,
      closes: 1,
      conversions: 1,
      rate: 1 / 3,
    });
    assert.equal(results.daily.length, 7);
    assert.equal(
      results.daily.reduce((sum, day) => sum + day.shows, 0),
      3,
    );
    assert.deepEqual(results.triggers[0], {
      key: "delay",
      shows: 2,
      conversions: 1,
    });
    assert.deepEqual(
      results.pages.map((row) => [row.key, row.shows]),
      [
        [`/${plain.slug}`, 2],
        [`/${linking.slug}`, 1],
      ],
    );
    assert.deepEqual(
      results.devices.map((row) => [row.key, row.shows]),
      [
        ["desktop", 2],
        ["phone", 1],
      ],
    );
    assert.deepEqual(results.closes, [{ how: "button", closes: 1 }]);
    const csv = await call(
      "GET",
      `/api/admin/overlays/${overlay.id}/results/export?days=7`,
      admin.cookie,
    );
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type") ?? "", /text\/csv/);
    const lines = (await csv.text()).split("\r\n");
    assert.equal(
      lines[0],
      "Split,Value,Shows,Closes,Conversions,Conversion rate %",
    );
    assert.ok(lines.includes("Total,Last 7 days,3,1,1,33.3"));
    assert.ok(lines.includes("Trigger,delay,2,,1,50.0"));
    assert.ok(lines.includes("Closed by,button,,1,,"));
    // It's counts with no one in them, so a viewer downloads the same file
    // (PRD 114: only an export of people is refused them).
    const viewed = await call(
      "GET",
      `/api/admin/overlays/${overlay.id}/results/export?days=7`,
      viewer.cookie,
    );
    assert.equal(viewed.status, 200);
    assert.deepEqual((await viewed.text()).split("\r\n"), lines);
    const weekly = await ok<OverlayList>(
      await call("GET", "/api/admin/overlays", admin.cookie),
    );
    assert.deepEqual(
      weekly.overlays.find((item) => item.id === overlay.id)?.week,
      { shows: 3, conversions: 1 },
    );

    // Test it: its content becomes a draft split test with its own goal.
    const tested = await ok<OverlayTestResult>(
      await call(
        "POST",
        `/api/admin/overlays/${overlay.id}/test`,
        admin.cookie,
      ),
      201,
    );
    experimentIds.push(tested.experiment.id);
    const wrapped = await getPage(overlay.id);
    const root = wrapped.content.ROOT as { nodes: string[] };
    assert.equal(root.nodes.length, 1);
    const split = wrapped.content[root.nodes[0] ?? ""] as unknown as {
      type: { resolvedName: string };
      props: { experimentId: string };
    };
    assert.equal(split.type.resolvedName, "SplitTest");
    assert.equal(split.props.experimentId, tested.experiment.id);
    const [experiment] = await db
      .select()
      .from(schema.experiments)
      .where(eq(schema.experiments.id, tested.experiment.id));
    assert.equal(experiment?.kind, "block");
    assert.equal(experiment?.status, "draft");
    assert.equal(experiment?.pageId, overlay.id);
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/overlays/${overlay.id}/test`,
          admin.cookie,
        )
      ).status,
      409,
    );

    // Translations: a French page carries the overlay in French.
    await ok(
      await call("PUT", "/api/admin/site/languages", admin.cookie, {
        defaultLanguage: "en",
        languages: ["fr"],
      }),
    );
    async function translate(id: string, title: string, text?: string) {
      const translations = `/api/admin/pages/${id}/translations`;
      await ok(
        await call("POST", translations, admin.cookie, { language: "fr" }),
        201,
      );
      const source = await getPage(id);
      const content = text
        ? JSON.parse(
            JSON.stringify(source.content).replace(
              /"text":"[^"]*"/,
              `"text":"${text}"`,
            ),
          )
        : source.content;
      await ok(
        await call("PATCH", `${translations}/fr`, admin.cookie, {
          title,
          content,
        }),
      );
      await ok(await call("POST", `${translations}/fr/publish`, admin.cookie));
    }
    await publish(overlay.id);
    await translate(overlay.id, `Soldes ${suffix}`, "Bonjour");
    await translate(plain.id, "Simple");
    const french = await carried(`/fr/${plain.slug}`);
    assert.equal(french?.title, `Soldes ${suffix}`);
    assert.match(JSON.stringify(french?.content), /Bonjour/);
    assert.equal(french?.settings.triggers.delay, 5);
    const english = await carried(`/${plain.slug}`);
    assert.equal(english?.title, `Spring sale ${suffix}`);
    const byName = await ok<SiteOverlay>(
      await call("GET", `/api/site/overlays/${newName}?language=fr`),
    );
    assert.equal(byName.title, `Soldes ${suffix}`);

    // Every change is in the audit log.
    const audited = await db
      .select({
        action: schema.auditLog.action,
        targetId: schema.auditLog.targetId,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(
        inArray(schema.auditLog.targetId, [
          overlay.id,
          copy.id,
          tested.experiment.id,
        ]),
      );
    const actions = new Set(audited.map((row) => row.action));
    for (const action of [
      "overlay.paused",
      "overlay.resumed",
      "overlay.duplicated",
      "overlay.renamed",
      "overlay.test_created",
      "experiment.created",
    ])
      assert.ok(actions.has(action), action);
    const rename = audited.find((row) => row.action === "overlay.renamed");
    assert.equal(rename?.details.to, newName);
    assert.equal(rename?.details.from, overlay.name);
    const duplicated = audited.find(
      (row) => row.action === "overlay.duplicated",
    );
    assert.equal(duplicated?.targetId, copy.id);
    assert.equal(duplicated?.details.from, overlay.id);
  } finally {
    await db.delete(schema.siteSettings);
    if (settingsBefore.length)
      await db.insert(schema.siteSettings).values(settingsBefore);
    if (eventIds.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.id, eventIds));
    if (experimentIds.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, experimentIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});

// Reusable components (PRD 78) and overlays: a link to an overlay inside a
// component follows a rename, published copy and draft alike, and an
// overlay opened by its link shows a component's published layers, never
// the instance; its preview shows the components' drafts.
test("an overlay rename reaches inside components, and an overlay opened by link shows their layers", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const pageIds: string[] = [];
  const componentIds: string[] = [];

  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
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
    const response = await auth.api.signUpEmail({
      body: {
        email: `overlay-components-${suffix}@example.com`,
        name: "overlay-components",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const adminId = ((await response.json()) as { user: { id: string } }).user
      .id;
    users.push(adminId);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, adminId));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, adminId));

    // A live overlay, and a published card whose button opens it.
    const overlay = await ok<OverlaySummary>(
      await call("POST", "/api/admin/overlays", cookie, {
        starter: "blank-modal",
        title: `Card sale ${suffix}`,
      }),
      201,
    );
    pageIds.push(overlay.id);
    await ok(
      await call("POST", `/api/admin/pages/${overlay.id}/publish`, cookie),
    );
    const name = `Sale card ${suffix}`;
    const cardTree = (title: string, href: string) => ({
      ROOT: node("Page", {}, null, ["card"]),
      card: node("Stack", {}, "ROOT", ["title", "cta"]),
      title: node("Text", { text: title, tag: "h3" }, "card"),
      cta: node(
        "Button",
        { label: "See the sale", href, variant: "dark" },
        "card",
      ),
    });
    const card = await ok<SiteComponent>(
      await call("POST", "/api/admin/components", cookie, {
        name,
        tree: cardTree("Spring sale", overlayHref(overlay.name)),
      }),
      201,
    );
    componentIds.push(card.id);
    const published = await ok<SiteComponent>(
      await call("POST", `/api/admin/components/${card.id}/publish`, cookie),
    );
    assert.equal(published.hasUnpublishedChanges, false);

    // Renamed: the card's live copy links by the new name at once, and its
    // draft as an edit, so an editor opened before it can't save the old
    // name back.
    const newName = `renamed-sale-${suffix}`;
    const renamed = await ok<OverlayRenameResult>(
      await call("PUT", `/api/admin/overlays/${overlay.id}/name`, cookie, {
        name: newName,
      }),
    );
    assert.deepEqual(renamed.rewritten, [
      { id: card.id, title: `${name} (component)` },
    ]);
    assert.deepEqual(renamed.publish, []);
    const [row] = await db
      .select()
      .from(schema.siteComponents)
      .where(eq(schema.siteComponents.id, card.id));
    assert.ok(row);
    for (const copy of [row.draft, row.published]) {
      assert.ok(overlayNamesIn([copy]).has(newName));
      assert.ok(!overlayNamesIn([copy]).has(overlay.name));
    }
    assert.equal(row.updatedBy, adminId);
    assert.ok(row.updatedAt.getTime() > Date.parse(published.updatedAt));
    const relinked = await ok<SiteComponent>(
      await call("GET", `/api/admin/components/${card.id}`, cookie),
    );
    assert.equal(relinked.hasUnpublishedChanges, false);
    assert.equal(
      (
        await call("PATCH", `/api/admin/components/${card.id}`, cookie, {
          name: `${name} stale`,
          baseUpdatedAt: published.updatedAt,
        })
      ).status,
      409,
    );

    // The overlay holds the card, published: opened by its link, it has
    // the card's layers in the instance's place.
    const current = await ok<Page>(
      await call("GET", `/api/admin/pages/${overlay.id}`, cookie),
    );
    const content = structuredClone(current.content) as Record<
      string,
      { nodes?: string[] }
    >;
    content.ROOT?.nodes?.push("inst");
    content.inst = node(
      "ComponentInstance",
      { component: card.id, values: {}, overrides: [] },
      "ROOT",
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${overlay.id}`, cookie, {
        content,
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${overlay.id}/publish`, cookie),
    );
    const linked = await ok<SiteOverlay>(
      await call("GET", `/api/site/overlays/${newName}`),
    );
    assert.equal(linked.content.inst?.type.resolvedName, "Stack");
    assert.equal(linked.content["inst--title"]?.props.text, "Spring sale");
    assert.equal(linked.content["inst--cta"]?.props.href, overlayHref(newName));
    assert.ok(
      !Object.values(linked.content).some(
        (layer) => layer.type.resolvedName === "ComponentInstance",
      ),
    );

    // The card's draft changes: the overlay's preview shows it, the live
    // overlay doesn't until the card is published.
    await ok(
      await call("PATCH", `/api/admin/components/${card.id}`, cookie, {
        tree: cardTree("Summer sale", overlayHref(newName)),
        baseUpdatedAt: relinked.updatedAt,
      }),
    );
    const preview = await ok<SiteOverlay>(
      await call("GET", `/api/admin/overlays/${overlay.id}/preview`, cookie),
    );
    assert.equal(preview.content["inst--title"]?.props.text, "Summer sale");
    assert.ok(
      !Object.values(preview.content).some(
        (layer) => layer.type.resolvedName === "ComponentInstance",
      ),
    );
    const still = await ok<SiteOverlay>(
      await call("GET", `/api/site/overlays/${newName}`),
    );
    assert.equal(still.content["inst--title"]?.props.text, "Spring sale");
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (componentIds.length)
      await db
        .delete(schema.siteComponents)
        .where(inArray(schema.siteComponents.id, componentIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
