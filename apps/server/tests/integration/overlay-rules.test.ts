import assert from "node:assert/strict";
import test from "node:test";
import {
  type OverlayRules,
  type OverlaySettings,
  type OverlaySummary,
  overlayStarterContent,
  type Page,
  type SiteOverlay,
  type SitePage,
  type SiteVisitor,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { overlayRoutes } from "../../src/modules/overlays/routes.js";
import type { Overlays } from "../../src/modules/overlays/service.js";
import { testIp } from "./client-ip.js";

// Overlay targeting (PRD 88, part B), against a database: admins set the
// priority order and quiet time (viewers read them), the site's time zone
// comes from Site settings, each change is audited, a published overlay
// can be fetched by name for a link on a page that doesn't carry it, a
// page carries an overlay only where its rule's pages allow, and the
// visitor endpoint answers with flags only, never cached.

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

test("overlay priority, quiet time, links by name and the visitor's flags", {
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
  const formIds: string[] = [];
  // The site's settings row as other tests left it, put back at the end.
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
    const admin = await signup("rules-admin");
    const member = await signup("rules-member");
    const viewer = await signup("rules-viewer");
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
      .where(eq(schema.session.userId, admin.id));

    // Admins and viewers read the rules; only admins change them.
    const rulesPath = "/api/admin/overlays/rules";
    assert.equal((await call("GET", rulesPath)).status, 401);
    assert.equal((await call("GET", rulesPath, member.cookie)).status, 403);
    const read = await ok<OverlayRules>(
      await call("GET", rulesPath, viewer.cookie),
    );
    assert.ok(["off", "visit", "minutes"].includes(read.quiet));
    for (const someone of [member, viewer]) {
      assert.equal(
        (
          await call("PUT", rulesPath, someone.cookie, {
            quiet: "visit",
            minutes: 10,
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await call("PUT", "/api/admin/overlays/order", someone.cookie, {
            order: [],
          })
        ).status,
        403,
      );
    }

    // Quiet time: validated, saved, read back.
    for (const body of [
      { quiet: "sometimes", minutes: 10 },
      { quiet: "minutes", minutes: 0 },
      { quiet: "minutes", minutes: 100_000 },
    ])
      assert.equal(
        (await call("PUT", rulesPath, admin.cookie, body)).status,
        400,
        JSON.stringify(body),
      );
    const quiet = await ok<OverlayRules>(
      await call("PUT", rulesPath, admin.cookie, {
        quiet: "minutes",
        minutes: 15,
      }),
    );
    assert.equal(quiet.quiet, "minutes");
    assert.equal(quiet.minutes, 15);
    assert.ok(quiet.updatedAt);

    // The site's time zone, from Site settings → General.
    const settingsPath = "/api/admin/site/settings";
    const current = await ok<Record<string, unknown>>(
      await call("GET", settingsPath, admin.cookie),
    );
    const base = {
      name: current.name,
      summary: current.summary,
      shareImage: current.shareImage,
      robots: current.robots,
      googleVerification: current.googleVerification,
    };
    assert.equal(
      (
        await call("PUT", settingsPath, admin.cookie, {
          ...base,
          timeZone: "Mars/Olympus",
        })
      ).status,
      400,
    );
    const zoned = await ok<{ timeZone: string }>(
      await call("PUT", settingsPath, admin.cookie, {
        ...base,
        timeZone: "Europe/Berlin",
      }),
    );
    assert.equal(zoned.timeZone, "Europe/Berlin");
    // Left out, it stays as it is.
    await ok(await call("PUT", settingsPath, admin.cookie, base));
    assert.equal(
      (await ok<OverlayRules>(await call("GET", rulesPath, admin.cookie)))
        .timeZone,
      "Europe/Berlin",
    );

    // Three overlays, in the order they were made; then put in priority.
    async function overlay(name: string, starter: string) {
      const made = await ok<OverlaySummary>(
        await call("POST", "/api/admin/overlays", admin.cookie, {
          title: `${name} ${suffix}`,
          starter,
        }),
        201,
      );
      pageIds.push(made.id);
      const draft = await ok<Page>(
        await call("GET", `/api/admin/pages/${made.id}`, admin.cookie),
      );
      for (const node of Object.values(draft.content)) {
        const formId = (node as { props?: { formId?: string } }).props?.formId;
        if (formId) formIds.push(formId);
      }
      return made;
    }
    const first = await overlay("First", "top-bar");
    const second = await overlay("Second", "blank-modal");
    const third = await overlay("Third", "blank-drawer");
    const ours = (list: OverlaySummary[]) =>
      list
        .map((item) => item.id)
        .filter((id) => [first.id, second.id, third.id].includes(id));
    const orderPath = "/api/admin/overlays/order";
    assert.equal(
      (
        await call("PUT", orderPath, admin.cookie, {
          order: [third.id, `missing-${suffix}`],
        })
      ).status,
      400,
    );
    const ordered = await ok<OverlayRules>(
      await call("PUT", orderPath, admin.cookie, {
        order: [third.id, first.id],
      }),
    );
    // Every overlay, highest first: the ones put in order, then the rest.
    assert.deepEqual(
      ordered.order.filter((id) =>
        [first.id, second.id, third.id].includes(id),
      ),
      [third.id, first.id, second.id],
    );
    const listed = await ok<{ overlays: OverlaySummary[] }>(
      await call("GET", "/api/admin/overlays", viewer.cookie),
    );
    // Ordered ones first, then the rest, oldest first.
    assert.deepEqual(ours(listed.overlays), [third.id, first.id, second.id]);

    // Both changes are in the audit log.
    const audited = await db
      .select({
        action: schema.auditLog.action,
        actorId: schema.auditLog.actorId,
      })
      .from(schema.auditLog)
      .where(
        inArray(schema.auditLog.action, [
          "overlay.reordered",
          "overlay.rules_updated",
        ]),
      );
    for (const action of ["overlay.reordered", "overlay.rules_updated"])
      assert.ok(
        audited.some(
          (row) => row.action === action && row.actorId === admin.id,
        ),
        action,
      );

    // A link on a page that doesn't carry it fetches it by name: published
    // only, cached for a minute.
    const byName = (name: string) =>
      call("GET", `/api/site/overlays/${encodeURIComponent(name)}`);
    assert.equal((await byName(first.name)).status, 404);
    assert.equal((await byName(`missing-${suffix}`)).status, 404);

    // Only on its own page: a page condition in its rule.
    const target = await ok<Page>(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Target",
        slug: `target-${suffix}`,
      }),
      201,
    );
    pageIds.push(target.id);
    const other = await ok<Page>(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Other",
        slug: `other-${suffix}`,
      }),
      201,
    );
    pageIds.push(other.id);
    for (const page of [target, other])
      await ok(
        await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
      );
    const draft = await ok<Page>(
      await call("GET", `/api/admin/pages/${first.id}`, admin.cookie),
    );
    const root = draft.content.ROOT as unknown as {
      props: { overlay: OverlaySettings };
    };
    const settings: OverlaySettings = {
      ...root.props.overlay,
      triggers: { ...root.props.overlay.triggers, load: true, delay: null },
      audience: {
        match: "all",
        conditions: [
          { type: "page", op: "is", not: false, values: [`/target-${suffix}`] },
          { type: "signedIn", not: true },
        ],
      },
    };
    // A rule that can't be read is refused.
    const refused = await call(
      "PATCH",
      `/api/admin/pages/${first.id}`,
      admin.cookie,
      {
        content: {
          ...draft.content,
          ROOT: {
            ...root,
            props: {
              ...root.props,
              overlay: {
                ...settings,
                audience: {
                  match: "all",
                  conditions: [{ type: "page", op: "is", values: ["nope"] }],
                },
              },
            },
          },
        },
      },
    );
    assert.equal(refused.status, 400);
    await ok(
      await call("PATCH", `/api/admin/pages/${first.id}`, admin.cookie, {
        content: {
          ...draft.content,
          ROOT: { ...root, props: { ...root.props, overlay: settings } },
        },
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${first.id}/publish`, admin.cookie),
    );
    const fetched = await byName(first.name);
    assert.equal(fetched.status, 200);
    assert.equal(fetched.headers.get("cache-control"), "public, max-age=60");
    const fetchedOverlay = (await fetched.json()) as SiteOverlay;
    assert.equal(fetchedOverlay.id, first.id);
    assert.equal(fetchedOverlay.targeted, false);
    // Its place among the published ones goes with it.
    assert.equal(typeof fetchedOverlay.priority, "number");
    const carried = async (slug: string) =>
      (
        (await ok<SitePage>(await call("GET", `/api/pages?path=/${slug}`)))
          .overlays ?? []
      ).map((item) => item.id);
    assert.ok((await carried(`target-${suffix}`)).includes(first.id));
    assert.ok(!(await carried(`other-${suffix}`)).includes(first.id));

    // An overlay published before part B (PRD 88, part A), as a live site
    // has them: settings with no rule. It's for everyone, on every page its
    // pages allow, as before; it reads, orders and opens by name like any.
    const partA = {
      kind: "corner",
      position: "bottom-right",
      width: 360,
      phone: "same",
      pages: { show: "all", include: [], exclude: [] },
      triggers: { exitIntent: false, delay: null, scroll: 50, countries: [] },
      frequency: { cap: "days", days: 14 },
      afterSubmit: "success",
      closeAfter: 2,
      redirectTo: null,
    };
    const blank = overlayStarterContent("blank-modal", { title: "Free guide" });
    const legacyContent = {
      ...blank,
      ROOT: {
        ...blank.ROOT,
        props: { ...(blank.ROOT?.props ?? {}), overlay: partA },
      },
    };
    const legacy = {
      id: `page_free_guide_${suffix}`,
      name: `free-guide-${suffix}`,
    };
    await db.insert(schema.pages).values({
      id: legacy.id,
      slug: `overlays/${legacy.name}`,
      title: "Free guide",
      content: legacyContent,
      published: {
        title: "Free guide",
        description: "",
        content: legacyContent,
      },
      publishedAt: new Date(),
    });
    pageIds.push(legacy.id);
    const everywhere = (
      (
        await ok<SitePage>(
          await call("GET", `/api/pages?path=/other-${suffix}`),
        )
      ).overlays ?? []
    ).find((item) => item.id === legacy.id);
    assert.equal(everywhere?.targeted, true);
    assert.deepEqual(everywhere?.settings.audience, {
      match: "all",
      conditions: [],
    });
    assert.equal(everywhere?.settings.triggers.scroll, 50);
    assert.equal(everywhere?.settings.frequency.days, 14);
    // An overlay found by name is read again after a change in the admin
    // (they're kept for a run of requests), not one written straight to
    // the database as this one was.
    await ok(
      await call("PATCH", `/api/admin/pages/${other.id}`, admin.cookie, {
        title: "Other",
      }),
    );
    assert.equal((await byName(legacy.name)).status, 200);
    assert.ok(
      (
        await ok<OverlayRules>(await call("GET", rulesPath, viewer.cookie))
      ).order.includes(legacy.id),
    );
    await ok(await call("GET", `/api/admin/pages/${legacy.id}`, viewer.cookie));

    // What only the server knows: flags, never cached, never who they are.
    const visitor = await call("GET", "/api/site/visitor");
    assert.equal(visitor.headers.get("cache-control"), "private, no-store");
    const anonymous = (await visitor.json()) as SiteVisitor;
    assert.deepEqual(
      { ...anonymous, country: null, countryHeader: false },
      {
        country: null,
        countryHeader: false,
        signedIn: false,
        plan: null,
        trial: false,
        // The store's (PRD 95, part C): no order, and no zones that ship free.
        ordered: false,
        freeDelivery: null,
      },
    );
    const signedIn = await ok<SiteVisitor>(
      await call("GET", "/api/site/visitor", member.cookie),
    );
    assert.equal(signedIn.signedIn, true);
    assert.deepEqual(Object.keys(signedIn).sort(), [
      "country",
      "countryHeader",
      "freeDelivery",
      "ordered",
      "plan",
      "signedIn",
      "trial",
    ]);
    // With a country header set, the country comes from it.
    const routes = overlayRoutes(
      auth,
      {
        account: async () => ({ signedIn: false, plan: null, trial: false }),
        shopper: async () => ({ ordered: false, freeDelivery: null }),
      } as unknown as Overlays,
      { countryHeader: async () => "cf-ipcountry" },
    );
    const withHeader = (await (
      await routes.request("/site/visitor", {
        headers: { "cf-ipcountry": "de" },
      })
    ).json()) as SiteVisitor;
    assert.equal(withHeader.country, "DE");
    assert.equal(withHeader.countryHeader, true);
    const noHeader = overlayRoutes(
      auth,
      {
        account: async () => ({ signedIn: false, plan: null, trial: false }),
        shopper: async () => ({ ordered: false, freeDelivery: null }),
      } as unknown as Overlays,
      { countryHeader: async () => "" },
    );
    const unknown = (await (
      await noHeader.request("/site/visitor", {
        headers: { "cf-ipcountry": "de" },
      })
    ).json()) as SiteVisitor;
    assert.equal(unknown.country, null);
    assert.equal(unknown.countryHeader, false);
  } finally {
    // The site's settings go back to how they were: other tests read them.
    await db.delete(schema.siteSettings);
    if (settingsBefore.length)
      await db.insert(schema.siteSettings).values(settingsBefore);
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
