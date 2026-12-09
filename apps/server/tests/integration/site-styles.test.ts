import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  defaultSiteStyles,
  type SiteStyles,
  type SiteStylesState,
} from "@repo/contracts";
import { and, createDatabase, desc, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createMedia } from "../../src/modules/media/service.js";
import { diskStorage } from "../../src/modules/media/storage.js";
import { createGoogleFonts } from "../../src/modules/site-styles/google-fonts.js";

// Site styles (PRD 77, part B), against a database: only admins change
// them, the draft stays off the live site until it's published, a Google
// font's files land in the media library, a save made on an older draft is
// refused, the Styles tab can ask where a colour is used, and a preview
// link shows the draft styles.

/** An app on the test database, with an admin and a member to call it. */
async function harness() {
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
  // The site's one row: put back as it was.
  const [before] = await db.select().from(schema.siteStyles);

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
  async function lastAudit(action: string, actorId: string) {
    const [row] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, action),
          eq(schema.auditLog.actorId, actorId),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    return row;
  }
  async function admins() {
    const admin = await signup("styles-admin");
    const member = await signup("styles-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    return { admin, member };
  }
  /** A new page, published, for the styles to show on. */
  async function newPage(cookie: string, title: string) {
    const slug = `${title.toLowerCase()}-${suffix}`;
    const page = await ok<{ id: string }>(
      await call("POST", "/api/admin/pages", cookie, { title, slug }),
      201,
    );
    pageIds.push(page.id);
    await ok(await call("POST", `/api/admin/pages/${page.id}/publish`, cookie));
    return { id: page.id, slug };
  }
  async function cleanUp() {
    await db.delete(schema.siteStyles);
    if (before) await db.insert(schema.siteStyles).values(before);
    await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
  return {
    env,
    db,
    auth,
    suffix,
    call,
    ok,
    lastAudit,
    admins,
    newPage,
    pageIds,
    cleanUp,
  };
}

test("admins edit the site's styles as a draft, publish them to every page and add Google fonts", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { env, db, suffix, call, ok, lastAudit, admins, pageIds, cleanUp } =
    await harness();
  const assets: string[] = [];
  const dir = await mkdtemp(join(tmpdir(), "site-styles-"));

  try {
    await db.delete(schema.siteStyles);
    const { admin, member } = await admins();

    for (const [method, path] of [
      ["GET", "/api/admin/site/styles"],
      ["GET", "/api/admin/site/styles/usage"],
      ["PUT", "/api/admin/site/styles"],
      ["POST", "/api/admin/site/styles/publish"],
      ["POST", "/api/admin/site/styles/discard"],
      ["POST", "/api/admin/site/fonts/google"],
    ] as const) {
      const body = method === "GET" ? undefined : {};
      assert.equal((await call(method, path, undefined, body)).status, 401);
      assert.equal(
        (await call(method, path, member.cookie, body)).status,
        403,
        `${method} ${path}`,
      );
    }

    // A site that never edited its styles: the template's, and nothing on
    // its pages.
    const fresh = await ok<SiteStylesState>(
      await call("GET", "/api/admin/site/styles", admin.cookie),
    );
    assert.deepEqual(fresh.draft, defaultSiteStyles);
    assert.equal(fresh.changed, false);
    assert.equal(fresh.publishedAt, null);
    const slug = `styled-${suffix}`;
    const page = await ok<{ id: string }>(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Styled",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const live = async () =>
      (
        await ok<{ site?: { styles?: SiteStyles } }>(
          await call("GET", `/api/pages?path=/${slug}`),
        )
      ).site?.styles;
    assert.equal(await live(), undefined);

    // The draft: Primary changes, and a font from anywhere but the library
    // is refused.
    const primary = (styles: SiteStyles) =>
      styles.colors.find((color) => color.id === "primary")?.light;
    const draft: SiteStyles = {
      ...fresh.draft,
      colors: fresh.draft.colors.map((color) =>
        color.id === "primary" ? { ...color, light: "#0055ff" } : color,
      ),
    };
    assert.equal(
      (
        await call("PUT", "/api/admin/site/styles", admin.cookie, {
          ...draft,
          fonts: [
            {
              id: "f-remote",
              family: "Remote",
              source: "google",
              faces: [
                { weight: 400, src: "https://fonts.gstatic.com/s/x.woff2" },
              ],
            },
          ],
        })
      ).status,
      400,
    );
    const saved = await ok<SiteStylesState>(
      await call("PUT", "/api/admin/site/styles", admin.cookie, draft),
    );
    assert.equal(primary(saved.draft), "#0055ff");
    assert.equal(primary(saved.published), "#2f6bff");
    assert.equal(saved.changed, true);
    assert.equal(await live(), undefined, "the draft isn't on the live site");
    assert.deepEqual(
      (await lastAudit("site.styles_saved", admin.id))?.details,
      { colors: draft.colors.length, text: draft.text.length, fonts: 0 },
    );

    // Published: on every page at once.
    const published = await ok<SiteStylesState>(
      await call("POST", "/api/admin/site/styles/publish", admin.cookie),
    );
    assert.equal(published.changed, false);
    assert.ok(published.publishedAt);
    assert.equal(primary((await live()) as SiteStyles), "#0055ff");
    assert.ok(await lastAudit("site.styles_published", admin.id));

    // A later draft, discarded: back to what visitors see.
    await ok(
      await call("PUT", "/api/admin/site/styles", admin.cookie, {
        ...draft,
        dark: true,
      }),
    );
    const discarded = await ok<SiteStylesState>(
      await call("POST", "/api/admin/site/styles/discard", admin.cookie),
    );
    assert.equal(discarded.draft.dark, false);
    assert.equal(primary(discarded.draft), "#0055ff");
    assert.equal(discarded.changed, false);
    assert.ok(await lastAudit("site.styles_discarded", admin.id));

    // Publishing the template's own styles again takes them off the pages.
    await ok(
      await call("PUT", "/api/admin/site/styles", admin.cookie, fresh.draft),
    );
    await ok(
      await call("POST", "/api/admin/site/styles/publish", admin.cookie),
    );
    assert.equal(await live(), undefined);

    // A family name that could break out of the stylesheet isn't asked for.
    assert.equal(
      (
        await call("POST", "/api/admin/site/fonts/google", admin.cookie, {
          family: "Anton&family=Evil",
          weights: [400],
        })
      ).status,
      400,
    );

    // A Google family, copied into the library with Google stubbed out.
    const media = createMedia(db, {
      storage: diskStorage(dir),
      secret: env.BETTER_AUTH_SECRET,
    });
    const woff2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0, 1, 0, 0, 9, 9]);
    const fonts = createGoogleFonts({
      media,
      fetch: async (input) =>
        String(input).startsWith("https://fonts.googleapis.com/")
          ? new Response(
              "/* latin */\n@font-face {\n  font-family: 'Anton';\n  font-style: normal;\n  font-weight: 400;\n  src: url(https://fonts.gstatic.com/s/anton/v25/latin.woff2) format('woff2');\n  unicode-range: U+0000-00FF;\n}",
            )
          : new Response(woff2),
    });
    const font = await fonts.add(admin.id, {
      family: "Anton",
      weights: [400],
      italic: false,
    });
    const [face] = font.faces;
    assert.match(face?.src ?? "", /^\/media\/[0-9a-f]{32}\/[\w.-]+\?v=/);
    const rows = await db
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.uploadedBy, admin.id));
    assets.push(...rows.map((row) => row.id));
    assert.deepEqual(
      rows.map((row) => [row.filename, row.folder, row.kind]),
      [["anton-400-latin.woff2", "Fonts", "font"]],
    );
    // The font goes into the draft like any other.
    const withFont = await ok<SiteStylesState>(
      await call("PUT", "/api/admin/site/styles", admin.cookie, {
        ...fresh.draft,
        fonts: [font],
        roles: { display: font.id, body: "" },
      }),
    );
    assert.equal(withFont.draft.roles.display, font.id);
    // The library knows the styles use the file, and keeps it.
    const used = await ok<{ usedOn: { id: string }[] }>(
      await call("GET", `/api/admin/media/${assets[0]}`, admin.cookie),
    );
    assert.deepEqual(
      used.usedOn.map((each) => each.id),
      ["site-styles"],
    );
    assert.equal(
      (await call("DELETE", `/api/admin/media/${assets[0]}`, admin.cookie))
        .status,
      409,
    );
  } finally {
    if (assets.length)
      await db
        .delete(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, assets));
    await cleanUp();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a save made on an older draft is refused, a colour's uses are found before it goes, and a preview link shows the draft styles", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, suffix, call, ok, admins, newPage, cleanUp } = await harness();
  const componentIds: string[] = [];
  try {
    await db.delete(schema.siteStyles);
    const { admin } = await admins();
    const fresh = await ok<SiteStylesState>(
      await call("GET", "/api/admin/site/styles", admin.cookie),
    );
    assert.equal(fresh.updatedAt, null);

    // Two colours of the site's own, one used and one not.
    const used = `c-${suffix.slice(0, 6)}`;
    const unused = `c-${suffix.slice(6, 12)}`;
    const draft: SiteStyles = {
      ...fresh.draft,
      colors: [
        ...fresh.draft.colors.map((color) =>
          color.id === "primary" ? { ...color, light: "#ff0055" } : color,
        ),
        { id: used, name: "Used", light: "#112233", dark: "" },
        { id: unused, name: "Unused", light: "#445566", dark: "" },
      ],
    };

    // The first save, made before there were any styles.
    const first = await ok<SiteStylesState>(
      await call("PUT", "/api/admin/site/styles", admin.cookie, {
        ...draft,
        baseUpdatedAt: null,
      }),
    );
    assert.ok(first.updatedAt);
    // Another admin's, made on the same nothing, comes second.
    const late = await call("PUT", "/api/admin/site/styles", admin.cookie, {
      ...fresh.draft,
      baseUpdatedAt: null,
    });
    assert.equal(late.status, 409);
    assert.equal(
      ((await late.json()) as { error: { code: string } }).error.code,
      "CONFLICT",
    );

    // Saves one after another, each on the last one's version.
    const second = await ok<SiteStylesState>(
      await call("PUT", "/api/admin/site/styles", admin.cookie, {
        ...draft,
        dark: true,
        baseUpdatedAt: first.updatedAt,
      }),
    );
    assert.ok(
      new Date(second.updatedAt ?? 0).getTime() >
        new Date(first.updatedAt).getTime(),
    );
    // One made on the first version is refused, and the draft kept.
    const stale = await call("PUT", "/api/admin/site/styles", admin.cookie, {
      ...draft,
      baseUpdatedAt: first.updatedAt,
    });
    assert.equal(stale.status, 409);
    const kept = await ok<SiteStylesState>(
      await call("GET", "/api/admin/site/styles", admin.cookie),
    );
    assert.equal(kept.draft.dark, true);
    assert.equal(kept.updatedAt, second.updatedAt);
    // A save that names no version is written, as before.
    const unchecked = await ok<SiteStylesState>(
      await call("PUT", "/api/admin/site/styles", admin.cookie, draft),
    );
    assert.equal(unchecked.draft.dark, false);
    assert.notEqual(unchecked.updatedAt, second.updatedAt);

    // Removing a colour: where each is used, drafts and live pages both.
    const drafted = await newPage(admin.cookie, "Drafted");
    const live = await newPage(admin.cookie, "Live");
    const withRef = (content: Record<string, unknown>, id: string) => ({
      ...content,
      ROOT: {
        ...(content.ROOT as Record<string, unknown>),
        props: {
          ...((content.ROOT as { props?: object }).props ?? {}),
          background: `var(--${id})`,
        },
      },
    });
    const [draftedRow] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, drafted.id));
    assert.ok(draftedRow);
    await db
      .update(schema.pages)
      .set({ content: withRef(draftedRow.content, used) })
      .where(eq(schema.pages.id, drafted.id));
    const [liveRow] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, live.id));
    assert.ok(liveRow?.published);
    await db
      .update(schema.pages)
      .set({
        published: {
          ...liveRow.published,
          content: withRef(liveRow.published.content, used),
        },
      })
      .where(eq(schema.pages.id, live.id));
    // A component uses it too; a deleted one isn't anywhere.
    const component = `cmp_${suffix}`;
    const gone = `cmp_${suffix}_gone`;
    componentIds.push(component, gone);
    const componentData = withRef(
      { ROOT: { type: "div", props: {}, nodes: [] } },
      used,
    ) as never;
    await db.insert(schema.siteComponents).values([
      { id: component, name: `Card ${suffix}`, draft: componentData },
      {
        id: gone,
        name: `Old card ${suffix}`,
        draft: componentData,
        deletedAt: new Date(),
      },
    ]);
    const usage = await ok<{
      colors: Record<string, { kind: string; id: string; path: string }[]>;
    }>(await call("GET", "/api/admin/site/styles/usage", admin.cookie));
    assert.deepEqual(
      usage.colors[used]?.map((place) => [place.kind, place.id, place.path]),
      [
        ["page", drafted.id, `/${drafted.slug}`],
        ["page", live.id, `/${live.slug}`],
        ["component", component, ""],
      ],
    );
    assert.equal(usage.colors[unused], undefined);

    // A preview link shows the draft styles; visitors still get none, as
    // nothing has been published.
    const link = await ok<{ token: string }>(
      await call(
        "POST",
        `/api/admin/pages/${drafted.id}/preview-links`,
        admin.cookie,
        {},
      ),
      201,
    );
    const preview = await ok<{ styles?: SiteStyles }>(
      await call("GET", `/api/preview/${link.token}`),
    );
    assert.equal(
      preview.styles?.colors.find((color) => color.id === "primary")?.light,
      "#ff0055",
    );
    assert.ok(preview.styles?.colors.some((color) => color.id === used));
    const visitors = await ok<{ site?: { styles?: SiteStyles } }>(
      await call("GET", `/api/pages?path=/${drafted.slug}`),
    );
    assert.equal(visitors.site?.styles, undefined);

    // Publishing leaves the draft's version where it was, so an admin
    // still editing carries on; discarding moves it.
    const published = await ok<SiteStylesState>(
      await call("POST", "/api/admin/site/styles/publish", admin.cookie),
    );
    assert.equal(published.updatedAt, unchecked.updatedAt);
    const afterPublish = await ok<SiteStylesState>(
      await call("PUT", "/api/admin/site/styles", admin.cookie, {
        ...draft,
        dark: true,
        baseUpdatedAt: published.updatedAt,
      }),
    );
    const discarded = await ok<SiteStylesState>(
      await call("POST", "/api/admin/site/styles/discard", admin.cookie),
    );
    assert.notEqual(discarded.updatedAt, afterPublish.updatedAt);
    assert.equal(
      (
        await call("PUT", "/api/admin/site/styles", admin.cookie, {
          ...draft,
          baseUpdatedAt: afterPublish.updatedAt,
        })
      ).status,
      409,
    );
  } finally {
    if (componentIds.length)
      await db
        .delete(schema.siteComponents)
        .where(inArray(schema.siteComponents.id, componentIds));
    await cleanUp();
  }
});
