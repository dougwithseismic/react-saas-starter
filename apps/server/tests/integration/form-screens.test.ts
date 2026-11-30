import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import {
  defaultFormScreen,
  type FormDetail,
  type FormList,
  type FormResults,
  type FormSubmitResult,
  mediaPath,
  type OverlaySummary,
  overlayHref,
  type Page,
  type PageContent,
  type PublicForm,
  type SitePage,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// PRD 87, part A: a form's designed Thank you, Error and Closed screens
// save with the draft, go live with Publish, and reach visitors only then.

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

/** A Thank you screen with its own heading. */
function thanks(title: string): PageContent {
  return defaultFormScreen("success", {
    successTitle: title,
    successMessage: "",
    closedMessage: "",
  });
}

/** An app on the test database, with helpers to call it as anyone. */
function harness() {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];

  async function call(
    method: string,
    path: string,
    body?: unknown,
    cookie?: string,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: `198.51.100.${randomInt(1, 250)}`,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function account(name: string, role: "admin" | "viewer") {
    const response = await call("POST", "/api/auth/sign-up/email", {
      email: `${name}-${suffix}@example.com`,
      name,
      password: "correct-horse-battery-staple",
    });
    const result = await ok<{ user: { id: string } }>(response);
    users.push(result.user.id);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return cookie;
  }
  return { db, pool, suffix, users, call, ok, account };
}

test("form screens save with the draft, publish with the form and show visitors only what's live", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool, suffix, users, call, ok, account } = harness();
  const formIds: string[] = [];

  try {
    const boss = await account("screens-admin", "admin");
    const viewer = await account("screens-viewer", "viewer");

    // A new form has no designed screens: every one shows its default.
    const created = await ok<FormDetail>(
      await call(
        "POST",
        "/api/admin/forms",
        { name: `Screens ${suffix}`, template: "contact" },
        boss,
      ),
      201,
    );
    formIds.push(created.id);
    assert.deepEqual(created.screens, {});
    assert.equal(created.publishedScreens, null);
    const live = await ok<FormDetail>(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/publish`,
        undefined,
        boss,
      ),
    );
    // Publishing a form with no screens isn't an unpublished change later.
    assert.deepEqual(live.publishedScreens, {});
    assert.equal(live.unpublished, false);
    const first = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.slug}`),
    );
    assert.deepEqual(first.screens, {});
    assert.equal(first.full, false);

    // Designing the Thank you screen saves it to the draft only.
    const designed = thanks("Thanks, talk soon");
    const saved = await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { screens: { success: designed }, updatedAt: live.updatedAt },
        boss,
      ),
    );
    assert.deepEqual(saved.screens.success, designed);
    assert.deepEqual(saved.publishedScreens, {});
    assert.equal(saved.unpublished, true);
    // The definition is untouched by a screens save.
    assert.deepEqual(saved.draft, live.draft);
    const listed = await ok<FormList>(
      await call("GET", "/api/admin/forms", undefined, boss),
    );
    assert.equal(
      listed.forms.find((form) => form.id === created.id)?.unpublished,
      true,
    );
    // Visitors still see the live (default) screens.
    const beforePublish = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.id}`),
    );
    assert.deepEqual(beforePublish.screens, {});

    // A save based on an old copy is refused, as for the definition.
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/forms/${created.id}`,
          { screens: { success: thanks("Stale") }, updatedAt: live.updatedAt },
          boss,
        )
      ).status,
      409,
    );

    // Screens are checked like pages, and refuse what a form can't hold.
    const withForm: PageContent = {
      ...designed,
      ROOT: {
        ...designed.ROOT,
        nodes: [...(designed.ROOT?.nodes ?? []), "inner"],
      } as PageContent[string],
      inner: {
        type: { resolvedName: "Form" },
        isCanvas: false,
        props: { formId: created.id },
        nodes: [],
        linkedNodes: {},
        parent: "ROOT",
      },
    };
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/forms/${created.id}`,
          { screens: { error: withForm } },
          boss,
        )
      ).status,
      400,
    );
    const unsafe = structuredClone(designed);
    const link = Object.values(unsafe).find(
      (node) => node.type.resolvedName === "Button",
    );
    assert.ok(link);
    link.props.href = "javascript:alert(1)";
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/forms/${created.id}`,
          { screens: { success: unsafe } },
          boss,
        )
      ).status,
      400,
    );

    // A viewer can read the screens but not change them.
    const viewed = await ok<FormDetail>(
      await call("GET", `/api/admin/forms/${created.id}`, undefined, viewer),
    );
    assert.deepEqual(viewed.screens.success, designed);
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/forms/${created.id}`,
          { screens: { success: thanks("Viewer was here") } },
          viewer,
        )
      ).status,
      403,
    );

    // The save is in the audit log against the form.
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, created.id),
          eq(schema.auditLog.action, "form.updated"),
        ),
      );
    assert.ok(audited.length >= 1, "an audit row for the screens save");

    // Publish copies the screens with the definition.
    const published = await ok<FormDetail>(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/publish`,
        undefined,
        boss,
      ),
    );
    assert.deepEqual(published.publishedScreens?.success, designed);
    assert.equal(published.unpublished, false);
    const after = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.slug}`),
    );
    assert.deepEqual(after.screens.success, designed);
    assert.equal(after.screens.error, undefined);

    // A later draft screen stays unseen until the next Publish.
    await ok(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        {
          screens: {
            success: designed,
            closed: defaultFormScreen("closed", {
              successTitle: "",
              successMessage: "",
              closedMessage: "Back in January.",
            }),
          },
        },
        boss,
      ),
    );
    const stillLive = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.id}`),
    );
    assert.equal(stillLive.screens.closed, undefined);

    // Duplicating keeps the draft's screens.
    const copy = await ok<FormDetail>(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/duplicate`,
        undefined,
        boss,
      ),
      201,
    );
    formIds.push(copy.id);
    assert.deepEqual(copy.screens.success, designed);
    assert.ok(copy.screens.closed);
    assert.equal(copy.publishedScreens, null);

    // Over its daily cap, the live form reports itself full; answers past
    // it are still kept, as spam.
    const capped = structuredClone(published.draft);
    capped.settings.dailyCap = 1;
    await ok(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { draft: capped },
        boss,
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/publish`,
        undefined,
        boss,
      ),
    );
    const answers = {
      name: "Ada",
      email: `ada-${suffix}@example.com`,
      message: "Hello there, this is a message.",
    };
    const sent = await ok<FormSubmitResult>(
      await call("POST", `/api/forms/${created.slug}/submissions`, {
        answers,
        elapsedMs: 6000,
        nickname: "",
      }),
    );
    assert.ok(sent.ok && sent.id, JSON.stringify(sent));
    const full = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.id}`),
    );
    assert.equal(full.full, true);
    // That Publish took the draft's Closed screen live too.
    assert.ok(
      Object.values(full.screens.closed ?? {}).some(
        (node) => node.props.text === "Back in January.",
      ),
    );

    // Closed: not "full" (it's closed), and the screens are still there.
    await ok(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/close`,
        undefined,
        boss,
      ),
    );
    const closed = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.id}`),
    );
    assert.equal(closed.status, "closed");
    assert.equal(closed.full, false);
    assert.ok(closed.screens.closed, "the published Closed screen");
  } finally {
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});

/** A screen with more blocks under its root. */
function withBlocks(
  screen: PageContent,
  blocks: Record<string, { name: string; props: Record<string, unknown> }>,
): PageContent {
  const root = screen.ROOT as PageContent[string];
  const added = Object.fromEntries(
    Object.entries(blocks).map(([id, block]) => [
      id,
      {
        type: { resolvedName: block.name },
        isCanvas: false,
        props: block.props,
        nodes: [],
        linkedNodes: {},
        parent: "ROOT",
      },
    ]),
  ) as PageContent;
  return {
    ...screen,
    ...added,
    ROOT: { ...root, nodes: [...root.nodes, ...Object.keys(blocks)] },
  };
}

test("form screens: approvals, images, overlay links, retried sends, closed views and a bad stored screen", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool, suffix, users, call, ok, account } = harness();
  const formIds: string[] = [];
  const pageIds: string[] = [];
  const assetId = crypto.randomUUID().replaceAll("-", "");

  try {
    const boss = await account("screens-review", "admin");
    const created = await ok<FormDetail>(
      await call(
        "POST",
        "/api/admin/forms",
        { name: `Screens review ${suffix}`, template: "contact" },
        boss,
      ),
      201,
    );
    formIds.push(created.id);

    // An image in the library, and an overlay that opens only from a link.
    await db.insert(schema.mediaAssets).values({
      id: assetId,
      kind: "image",
      filename: "thanks.jpg",
      mime: "image/jpeg",
      bytes: 120_000,
      width: 1600,
      height: 900,
      alt: "A thank-you card",
      renditions: [
        { width: 320, height: 180, bytes: 9_000 },
        { width: 640, height: 360, bytes: 30_000 },
      ],
      revision: "r1",
    });
    const offer = await ok<OverlaySummary>(
      await call(
        "POST",
        "/api/admin/overlays",
        { title: `Thanks offer ${suffix}`, kind: "modal", starter: "blank" },
        boss,
      ),
      201,
    );
    pageIds.push(offer.id);
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${offer.id}/publish`,
        undefined,
        boss,
      ),
    );

    // A Thank you screen with the image, a link to the overlay and a case
    // study its client hasn't approved yet.
    const story = (approved: boolean) =>
      withBlocks(thanks("Thanks, here's a gift"), {
        pic: {
          name: "Image",
          props: { src: mediaPath(assetId, "original.jpg"), alt: "" },
        },
        cta: {
          name: "Button",
          props: { label: "See the offer", href: overlayHref(offer.name) },
        },
        story: {
          name: "CustomerStory",
          props: { client: "Acme", ...(approved ? { approved: true } : {}) },
        },
      });
    const saved = await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { screens: { success: story(false) } },
        boss,
      ),
    );

    // The library lists the form as using the image, though only a screen
    // shows it.
    const asset = await ok<{ usedOn: { type: string; id: string }[] }>(
      await call("GET", `/api/admin/media/${assetId}`, undefined, boss),
    );
    assert.deepEqual(
      asset.usedOn.map((use) => [use.type, use.id]),
      [["form", created.id]],
    );

    // Publish refuses the unapproved case study, as a page's Publish does.
    const refused = await call(
      "POST",
      `/api/admin/forms/${created.id}/publish`,
      undefined,
      boss,
    );
    assert.equal(refused.status, 409);
    assert.match(
      await refused.text(),
      /The case study on this page isn't approved by its client yet/,
    );
    const unchanged = await ok<FormDetail>(
      await call("GET", `/api/admin/forms/${created.id}`, undefined, boss),
    );
    assert.equal(unchanged.publishedScreens, null);
    assert.equal(unchanged.updatedAt, saved.updatedAt);
    await ok(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { screens: { success: story(true) } },
        boss,
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/publish`,
        undefined,
        boss,
      ),
    );

    // A page showing the form carries what its screens need: the image's
    // sizes, and the overlay the screen's link opens.
    const holder = await ok<Page>(
      await call(
        "POST",
        "/api/admin/pages",
        { title: "Gift", slug: `gift-${suffix}` },
        boss,
      ),
      201,
    );
    pageIds.push(holder.id);
    await ok(
      await call(
        "PATCH",
        `/api/admin/pages/${holder.id}`,
        {
          content: {
            ROOT: {
              type: { resolvedName: "Page" },
              isCanvas: true,
              props: {},
              nodes: ["form"],
            },
            form: {
              type: { resolvedName: "Form" },
              props: { formId: created.id },
              nodes: [],
              parent: "ROOT",
            },
          },
        },
        boss,
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${holder.id}/publish`,
        undefined,
        boss,
      ),
    );
    const site = await ok<SitePage>(
      await call("GET", `/api/pages?path=/gift-${suffix}`),
    );
    const entry = site.media?.[assetId];
    assert.ok(entry, "the page carries the screen's image");
    assert.match(entry.srcset, new RegExp(`/media/${assetId}/320\\.webp`));
    assert.ok(
      (site.overlays ?? []).some((overlay) => overlay.id === offer.id),
      "the page carries the overlay the screen opens",
    );

    // Try again after a lost reply sends the same attempt: it's stored once.
    const answers = {
      name: "Ada",
      email: `ada-${suffix}@example.com`,
      message: "Hello there, this is a message.",
    };
    const attempt = crypto.randomUUID();
    const send = (key: string) =>
      call("POST", `/api/forms/${created.slug}/submissions`, {
        answers,
        elapsedMs: 6000,
        nickname: "",
        attempt: key,
      });
    const first = await ok<FormSubmitResult>(await send(attempt));
    const again = await ok<FormSubmitResult>(await send(attempt));
    assert.ok(first.ok && first.id, JSON.stringify(first));
    assert.deepEqual(again, first);
    const stored = await db
      .select({ id: schema.formSubmissions.id })
      .from(schema.formSubmissions)
      .where(
        and(
          eq(schema.formSubmissions.formId, created.id),
          sql`${schema.formSubmissions.context}->>'attempt' = ${attempt}`,
        ),
      );
    assert.equal(stored.length, 1);
    // Two sends of one attempt at the same instant: one is stored, and both
    // answer with it.
    const racing = crypto.randomUUID();
    const [one, two] = await Promise.all([send(racing), send(racing)]);
    const raced = [
      await ok<FormSubmitResult>(one),
      await ok<FormSubmitResult>(two),
    ];
    assert.deepEqual(raced[0], raced[1]);
    const racedRows = await db
      .select({ id: schema.formSubmissions.id })
      .from(schema.formSubmissions)
      .where(
        and(
          eq(schema.formSubmissions.formId, created.id),
          sql`${schema.formSubmissions.context}->>'attempt' = ${racing}`,
        ),
      );
    assert.equal(racedRows.length, 1);
    const other = await ok<FormSubmitResult>(await send(crypto.randomUUID()));
    assert.ok(other.ok && other.id && other.id !== first.id);
    assert.equal(
      (await send("not-a-uuid")).status,
      400,
      "an attempt is a UUID",
    );

    // Views of the Closed screen count, and Results says how many.
    const now = new Date();
    await db.insert(schema.analyticsEvents).values([
      {
        id: crypto.randomUUID(),
        name: "form_viewed",
        source: "client",
        visitorId: crypto.randomUUID(),
        properties: { form: created.id },
        occurredAt: now,
      },
      {
        id: crypto.randomUUID(),
        name: "form_viewed",
        source: "client",
        visitorId: crypto.randomUUID(),
        properties: { form: created.id, closed: true },
        occurredAt: now,
      },
    ]);
    const results = await ok<FormResults>(
      await call(
        "GET",
        `/api/admin/forms/${created.id}/results?days=7`,
        undefined,
        boss,
      ),
    );
    assert.equal(results.views, 2);
    assert.equal(results.closedViews, 1);

    // One stored screen this version can't read shows its default; the
    // others are kept, and Publish takes only the good ones live.
    const good = thanks("Still here");
    await db
      .update(schema.forms)
      .set({ screens: { success: good, error: { ROOT: "broken" } } })
      .where(eq(schema.forms.id, created.id));
    const read = await ok<FormDetail>(
      await call("GET", `/api/admin/forms/${created.id}`, undefined, boss),
    );
    assert.deepEqual(read.screens, { success: good });
    assert.deepEqual(read.unreadableScreens, ["error"]);
    const republished = await ok<FormDetail>(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/publish`,
        undefined,
        boss,
      ),
    );
    assert.deepEqual(republished.publishedScreens, { success: good });
    const visible = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.id}`),
    );
    assert.deepEqual(visible.screens, { success: good });
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    await db
      .delete(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, assetId));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
