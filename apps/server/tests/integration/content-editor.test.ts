import assert from "node:assert/strict";
import test from "node:test";
import {
  contentEditorCode,
  contentEditorMessage,
  contentEditorPublishMessage,
  type PageContent,
  readOnlyMessage,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { contentEditorMay } from "../../src/middleware/content-editor.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// PRD 83, part B: a content editor changes the words and pictures on pages,
// publishes when an admin let them, and gets nothing else in Admin. The
// page diff itself is unit-tested in tests/unit/content-editor.test.ts.

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Content = Record<string, { props: Record<string, any>; nodes: string[] }>;

test("a content editor changes words and pictures, and nothing else in Admin", {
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
  async function signup(name: string, role?: string) {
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
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    return { cookie, id: result.user.id as string };
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }
  /** A refusal for a content editor: 403 with its code and a plain message. */
  async function refused(response: Response, message?: RegExp | string) {
    const text = await response.clone().text();
    assert.equal(response.status, 403, text);
    const body = JSON.parse(text);
    const error = body.error ?? body;
    assert.equal(error.code, contentEditorCode, text);
    if (typeof message === "string") assert.equal(error.message, message);
    else if (message) assert.match(error.message, message);
    return error.message as string;
  }

  try {
    const admin = await signup("admin", "admin");
    const editor = await signup("editor", "content-editor");
    const member = await signup("member");
    const viewer = await signup("viewer", "viewer");
    // Admin changes need a passkey sign-in in the last 15 minutes; a
    // content editor's don't (their changes are held to the allow-list).
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // A page with a hero: a heading, a paragraph, a button and a picture.
    const created = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Launch",
        slug: `launch-${suffix}`,
      }),
      201,
    );
    pageIds.push(created.id);
    const pagePath = `/api/admin/pages/${created.id}`;
    const start = structuredClone(created.content) as Content;
    (start.hero as Content[string]).nodes.push("picture");
    start.picture = {
      type: { resolvedName: "Image" },
      isCanvas: false,
      props: { src: "https://example.com/one.png", alt: "The editor" },
      displayName: "Image",
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "hero",
    } as unknown as Content[string];
    await ok(await call("PATCH", pagePath, admin.cookie, { content: start }));

    const draft = async () =>
      (await ok(await call("GET", pagePath, editor.cookie))) as {
        content: Content;
        updatedAt: string;
      };
    const save = async (change: (content: Content) => void) => {
      const { content } = await draft();
      change(content);
      return call("PATCH", pagePath, editor.cookie, {
        content: content as unknown as PageContent,
      });
    };

    // The pages list and a page open.
    const list = await ok(await call("GET", "/api/admin/pages", editor.cookie));
    assert.ok(
      list.pages.some((page: { id: string }) => page.id === created.id),
    );

    // A text change and an image change are saved.
    const words = await ok(
      await save((content) => {
        (content.heading as Content[string]).props.text = "Launch day";
        (content.cta as Content[string]).props.label = "Join us";
      }),
    );
    assert.equal(words.content.heading.props.text, "Launch day");
    assert.equal(words.content.cta.props.label, "Join us");
    const picture = await ok(
      await save((content) => {
        (content.picture as Content[string]).props.src =
          "https://example.com/two.png";
        (content.picture as Content[string]).props.alt = "The launch";
      }),
    );
    assert.equal(
      picture.content.picture.props.src,
      "https://example.com/two.png",
    );
    assert.equal(picture.content.picture.props.alt, "The launch");
    // Recorded in the audit log under the editor's name.
    const [saved] = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, editor.id),
          eq(schema.auditLog.targetId, created.id),
        ),
      );
    assert.equal(saved?.action, "page.updated");

    // Layout, styles and structure are refused, and the draft stays.
    await refused(
      await save((content) => {
        (content.hero as Content[string]).props.style.desktop.paddingTop = 8;
      }),
      "Content editors can change words and pictures only, so you can't change a layer's layout (Section).",
    );
    await refused(
      await save((content) => {
        (content.hero as Content[string]).props.style.desktop.background =
          "#000000";
      }),
      /styles/,
    );
    await refused(
      await save((content) => {
        (content.heading as Content[string]).props.preset = "h2";
      }),
      /styles/,
    );
    await refused(
      await save((content) => {
        (content.cta as Content[string]).props.href = "https://example.com";
      }),
      /where links go/,
    );
    await refused(
      await save((content) => {
        const hero = content.hero as Content[string];
        hero.nodes = [...hero.nodes].reverse();
      }),
      /move or reorder layers/,
    );
    await refused(
      await save((content) => {
        const hero = content.hero as Content[string];
        hero.nodes = hero.nodes.filter((id) => id !== "intro");
        delete content.intro;
      }),
      /remove layers/,
    );
    await refused(
      await save((content) => {
        const hero = content.hero as Content[string];
        hero.nodes.push("extra");
        content.extra = {
          ...structuredClone(content.intro as Content[string]),
          props: { text: "More" },
        };
      }),
      /add layers/,
    );
    // The page's settings and code are an admin's.
    for (const body of [
      { title: "Renamed" },
      { slug: `moved-${suffix}` },
      { description: "New description" },
      { noindex: true },
      { shareImage: "https://example.com/share.png" },
    ])
      await refused(
        await call("PATCH", pagePath, editor.cookie, body),
        /the page's settings/,
      );
    await refused(
      await call("PATCH", pagePath, editor.cookie, {
        headCode: "<meta name=x>",
      }),
      /change code/,
    );
    const after = await draft();
    assert.equal(
      (after.content.hero as Content[string]).props.style.desktop.paddingTop,
      132,
    );
    assert.equal(after.content.extra, undefined);

    // An admin's saves aren't held to it.
    await ok(
      await call("PATCH", pagePath, admin.cookie, {
        content: (() => {
          const content = structuredClone(after.content);
          (content.hero as Content[string]).props.style.desktop.paddingTop = 96;
          return content;
        })(),
      }),
    );

    // Publishing needs an admin's say-so.
    await refused(
      await call("POST", `${pagePath}/publish`, editor.cookie),
      contentEditorPublishMessage,
    );
    const granted = await ok(
      await call("PATCH", `/api/admin/users/${editor.id}`, admin.cookie, {
        role: "content-editor",
        canPublish: true,
      }),
    );
    assert.equal(granted.role, "content-editor");
    assert.equal(granted.canPublish, true);
    const [roleChange] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "user.role_changed"),
          eq(schema.auditLog.targetId, editor.id),
        ),
      );
    assert.deepEqual(roleChange?.details, {
      from: "content-editor",
      to: "content-editor",
      canPublishFrom: false,
      canPublishTo: true,
    });
    // Its forms and components aren't theirs to publish with it.
    await refused(
      await call("POST", `${pagePath}/publish`, editor.cookie, {
        forms: ["form-1"],
      }),
      /forms and components/,
    );
    const published = await ok(
      await call("POST", `${pagePath}/publish`, editor.cookie),
    );
    assert.ok(published.publishedAt);
    // Left out, the switch stays as it was; another role turns it off.
    const kept = await ok(
      await call("PATCH", `/api/admin/users/${editor.id}`, admin.cookie, {
        role: "content-editor",
      }),
    );
    assert.equal(kept.canPublish, true);
    const asViewer = await ok(
      await call("PATCH", `/api/admin/users/${editor.id}`, admin.cookie, {
        role: "viewer",
      }),
    );
    assert.equal(asViewer.canPublish, false);
    await ok(
      await call("PATCH", `/api/admin/users/${editor.id}`, admin.cookie, {
        role: "content-editor",
      }),
    );
    await refused(
      await call("POST", `${pagePath}/publish`, editor.cookie),
      contentEditorPublishMessage,
    );

    // Everything else in Admin is refused: site styles, custom code,
    // settings, users and billing by name, then every admin route there
    // is, whatever it is, unless it's on the list.
    for (const [method, path, body] of [
      ["PUT", "/api/admin/site/styles", { colors: [] }],
      ["POST", "/api/admin/site/styles/publish", {}],
      ["PUT", "/api/admin/site/code", { head: "", body: "" }],
      ["PUT", "/api/admin/site/settings", { name: "Mine" }],
      ["PATCH", `/api/admin/users/${member.id}`, { role: "admin" }],
      ["PATCH", `/api/admin/users/${editor.id}`, { canPublish: true }],
      ["GET", "/api/admin/users", undefined],
      ["GET", "/api/admin/subscriptions", undefined],
      ["GET", "/api/admin/overview", undefined],
      ["POST", "/api/admin/pages", { title: "New", slug: `new-${suffix}` }],
      ["DELETE", pagePath, undefined],
      ["POST", `${pagePath}/duplicate`, {}],
      ["POST", `${pagePath}/unpublish`, {}],
      ["PUT", `${pagePath}/password`, { password: "secret-words" }],
      ["GET", `${pagePath}/versions`, undefined],
      ["POST", `${pagePath}/comments`, { body: "Hi", anchor: null }],
      ["POST", "/api/admin/media/bulk/delete", { ids: [] }],
      [
        "POST",
        "/api/auth/admin/set-role",
        { userId: editor.id, role: "admin" },
      ],
      ["GET", "/api/auth/admin/list-users", undefined],
      ["POST", "/api/auth/admin/impersonate-user", { userId: member.id }],
    ] as const)
      await refused(
        await call(method, path, editor.cookie, body),
        contentEditorMessage,
      );
    assert.equal(
      (
        await db
          .select({ role: schema.user.role })
          .from(schema.user)
          .where(eq(schema.user.id, editor.id))
      )[0]?.role,
      "content-editor",
    );

    const document = await (await app.request("/openapi.json")).json();
    const routes: [string, string][] = [];
    for (const [path, item] of Object.entries(
      document.paths as Record<string, Record<string, unknown>>,
    ))
      for (const method of ["get", "post", "put", "patch", "delete"])
        if (item[method] && path.startsWith("/api/admin/"))
          routes.push([
            method.toUpperCase(),
            path.replace(/\{[^}]+\}/g, "id-1"),
          ]);
    assert.ok(routes.length > 300, `only ${routes.length} admin routes`);
    let open = 0;
    for (const [method, path] of routes) {
      if (contentEditorMay(method, path)) {
        open++;
        continue;
      }
      const body = method === "GET" ? undefined : {};
      const response = await call(method, path, editor.cookie, body);
      assert.equal(response.status, 403, `${method} ${path}`);
      // And a signed-in member gets nothing in Admin, the editor's routes
      // included.
      assert.equal(
        (await call(method, path, member.cookie, body)).status,
        403,
        `${method} ${path} (member)`,
      );
    }
    // The list is short: pages, presence, comments read, media, and what
    // the canvas reads.
    assert.ok(open < 25, `${open} admin routes open to a content editor`);
    for (const path of [
      "/api/admin/pages",
      pagePath,
      "/api/admin/media",
      "/api/admin/page-presence",
    ])
      assert.equal(
        (await call("GET", path, member.cookie)).status,
        403,
        `${path} (member)`,
      );

    // The read-only demo account is as it was: it reads, and changes
    // nothing.
    await ok(await call("GET", pagePath, viewer.cookie));
    const viewerSave = await call("PATCH", pagePath, viewer.cookie, {
      title: "Nope",
    });
    assert.equal(viewerSave.status, 403);
    assert.equal((await viewerSave.json()).error.message, readOnlyMessage);
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
