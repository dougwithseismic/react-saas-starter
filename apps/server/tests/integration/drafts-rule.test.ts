import assert from "node:assert/strict";
import test from "node:test";
import { eventPageSlugs, storePageSlugs } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

/*
 * The one drafts rule (PRD 156), against a database: drafts fill for an
 * admin only. The read-only demo viewer never reads a draft on the live
 * site, nor in the page editor's Previewing; a content editor previews
 * published items only; an admin still gets drafts. Events on the site and
 * in Previewing, a draft newsletter post's poll, and the store's products
 * in Previewing.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const hour = 60 * 60_000;
const day = 24 * hour;

test("drafts fill for an admin only", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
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
  const eventIds: string[] = [];
  const postIds: string[] = [];
  const productIds: string[] = [];
  const installed: string[] = [];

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
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signup(name: string, role?: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name: `${name} ${suffix}`,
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
  /** Installs a module's system pages, keeping the ones this test added. */
  async function install(path: string, slugs: string[]) {
    const pagesOf = () =>
      db
        .select({ id: schema.pages.id })
        .from(schema.pages)
        .where(inArray(schema.pages.slug, slugs));
    const before = await pagesOf();
    await ok(await call("POST", path, admin.cookie));
    installed.push(
      ...(await pagesOf())
        .map((row) => row.id)
        .filter((id) => !before.some((had) => had.id === id)),
    );
  }
  /** The status of an address on the live site, as the page route has it. */
  const siteStatus = async (path: string, cookie?: string) =>
    (await call("GET", `/api/pages?path=${encodeURIComponent(path)}`, cookie))
      .status;

  const admin = await signup("admin", "admin");
  const viewer = await signup("viewer", "viewer");
  const editor = await signup("editor", "content-editor");
  // Admin changes need a passkey sign-in in the last 15 minutes.
  await db
    .update(schema.session)
    .set({ passkeyVerifiedAt: new Date() })
    .where(eq(schema.session.userId, admin.id));

  try {
    await t.test(
      "events: a draft is an admin's, on the site and in Previewing",
      async () => {
        await install("/api/admin/event-pages", Object.values(eventPageSlugs));
        const make = async (slug: string, published: boolean) => {
          const made = await ok(
            await call("POST", "/api/admin/community/events", admin.cookie, {
              audience: "anyone",
              title: `Night ${slug}`,
              slug,
              published,
              startsAt: new Date(Date.now() + 3 * day).toISOString(),
              endsAt: new Date(Date.now() + 3 * day + 2 * hour).toISOString(),
              timeZone: "Europe/London",
              place: "online",
              meetingUrl: "https://meet.example.com/room",
            }),
            201,
          );
          eventIds.push(made.id);
          return made as Json;
        };
        const open = await make(`open-${suffix}`, true);
        const draft = await make(`draft-${suffix}`, false);

        // The live site: the demo viewer and a content editor get the
        // visitors' 404, the event's data and its page alike.
        for (const who of [viewer, editor]) {
          assert.equal(
            (await call("GET", `/api/events/${draft.slug}`, who.cookie)).status,
            404,
          );
          assert.equal(
            await siteStatus(`/events/${draft.slug}`, who.cookie),
            404,
          );
        }
        await ok(await call("GET", `/api/events/${draft.slug}`, admin.cookie));
        assert.equal(
          await siteStatus(`/events/${draft.slug}`, admin.cookie),
          200,
        );
        assert.equal(
          await siteStatus(`/events/${open.slug}`, viewer.cookie),
          200,
        );

        // Previewing: a content editor lists and opens published events only;
        // asked for a draft, it's shown a published one.
        const preview = "/api/admin/event-pages/preview";
        const asEditor = await ok(
          await call("GET", `${preview}?event=${draft.slug}`, editor.cookie),
        );
        assert.ok(asEditor.events.every((event: Json) => event.published));
        assert.ok(
          !asEditor.events.some((event: Json) => event.slug === draft.slug),
        );
        assert.notEqual(asEditor.shown?.event.id, draft.id);
        assert.equal(asEditor.hidden, true);
        assert.ok(!JSON.stringify(asEditor).includes(draft.slug));
        const opened = await ok(
          await call("GET", `${preview}?event=${open.slug}`, editor.cookie),
        );
        assert.equal(opened.shown?.event.id, open.id);
        assert.equal(opened.hidden, undefined);
        // The demo viewer: no draft listed, the sample shown, and the asked
        // draft marked hidden so a block pinned to it doesn't say it's gone.
        const asViewer = await ok(
          await call("GET", `${preview}?event=${draft.slug}`, viewer.cookie),
        );
        assert.ok(
          !asViewer.events.some((event: Json) => event.slug === draft.slug),
        );
        assert.equal(asViewer.shown, null);
        assert.equal(asViewer.hidden, true);
        assert.ok(!JSON.stringify(asViewer).includes(draft.slug));
        // A real published event masked for the viewer is hidden too; an
        // address with no event isn't.
        const viewerOpen = await ok(
          await call("GET", `${preview}?event=${open.slug}`, viewer.cookie),
        );
        assert.equal(viewerOpen.shown, null);
        assert.equal(viewerOpen.hidden, true);
        const viewerMissing = await ok(
          await call(
            "GET",
            `${preview}?event=no-such-event-${suffix}`,
            viewer.cookie,
          ),
        );
        assert.equal(viewerMissing.hidden, undefined);
        // An admin still previews with the draft.
        const asAdmin = await ok(
          await call("GET", `${preview}?event=${draft.slug}`, admin.cookie),
        );
        assert.equal(asAdmin.shown?.event.id, draft.id);
        assert.equal(asAdmin.hidden, undefined);
        assert.ok(
          asAdmin.events.some((event: Json) => event.slug === draft.slug),
        );
      },
    );

    await t.test("newsletter: a draft post's poll is an admin's", async () => {
      const created = await ok(
        await call("POST", "/api/admin/newsletter/posts", admin.cookie, {
          title: `Draft notes ${suffix}`,
        }),
        201,
      );
      postIds.push(created.id);
      await ok(
        await call(
          "PUT",
          `/api/admin/newsletter/posts/${created.id}`,
          admin.cookie,
          {
            baseUpdatedAt: created.updatedAt,
            body: "Not out yet.",
            poll: {
              question: `Which plan ${suffix}?`,
              answers: [{ label: "Free" }, { label: "Team" }],
              multiple: false,
              closesAt: null,
              results: "voters",
              anonymous: false,
            },
          },
        ),
      );
      const pollPath = `/api/newsletter/posts/${created.id}/poll`;
      for (const who of [viewer, editor])
        assert.equal((await call("GET", pollPath, who.cookie)).status, 404);
      const preview = await ok(await call("GET", pollPath, admin.cookie));
      assert.equal(preview.question, `Which plan ${suffix}?`);
      // Previewing: a content editor designs with published posts only.
      const asEditor = await ok(
        await call(
          "GET",
          `/api/admin/newsletter/page-preview?post=${created.slug}`,
          editor.cookie,
        ),
      );
      assert.equal(asEditor.shown, null);
      assert.ok(!asEditor.items.some((item: Json) => item.id === created.id));
    });

    await t.test(
      "store: Previewing a product page lists products on sale",
      async () => {
        await install(
          "/api/admin/store/pages",
          Object.values(storePageSlugs) as string[],
        );
        const product = async (name: string, active: boolean) => {
          const slug = `${name}-${suffix}`;
          const made = await ok(
            await call("POST", "/api/admin/store/products", admin.cookie, {
              title: `${name} ${suffix}`,
              slug,
            }),
            201,
          );
          productIds.push(made.id);
          if (active)
            await ok(
              await call(
                "PUT",
                `/api/admin/store/products/${made.id}`,
                admin.cookie,
                {
                  title: `${name} ${suffix}`,
                  slug,
                  status: "active",
                  media: [{ src: "/media/tee.webp", alt: "A tee" }],
                  price: 2500,
                },
              ),
            );
          return { id: made.id as string, slug };
        };
        const onSale = await product("tee", true);
        const draft = await product("mug", false);

        for (const who of [viewer, editor])
          assert.equal(
            await siteStatus(`/products/${draft.slug}`, who.cookie),
            404,
          );
        assert.equal(
          await siteStatus(`/products/${draft.slug}`, admin.cookie),
          200,
        );

        const preview = "/api/admin/store/page-preview?kind=product";
        const asEditor = await ok(
          await call("GET", `${preview}&slug=${draft.slug}`, editor.cookie),
        );
        assert.equal(asEditor.shown, null);
        assert.ok(
          asEditor.items.every((item: Json) => item.status === "active"),
        );
        assert.ok(!asEditor.items.some((item: Json) => item.id === draft.id));
        const opened = await ok(
          await call("GET", `${preview}&slug=${onSale.slug}`, editor.cookie),
        );
        assert.equal(opened.shown?.product?.id, onSale.id);
        const asViewer = await ok(
          await call("GET", `${preview}&slug=${draft.slug}`, viewer.cookie),
        );
        assert.equal(asViewer.shown, null);
        assert.ok(!asViewer.items.some((item: Json) => item.id === draft.id));
        const asAdmin = await ok(
          await call("GET", `${preview}&slug=${draft.slug}`, admin.cookie),
        );
        assert.equal(asAdmin.shown?.product?.id, draft.id);
        assert.ok(asAdmin.items.some((item: Json) => item.id === draft.id));
      },
    );
  } finally {
    if (eventIds.length)
      await db
        .delete(schema.communityEvents)
        .where(inArray(schema.communityEvents.id, eventIds));
    if (postIds.length)
      await db
        .delete(schema.newsletterPosts)
        .where(inArray(schema.newsletterPosts.id, postIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    if (installed.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, installed));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
