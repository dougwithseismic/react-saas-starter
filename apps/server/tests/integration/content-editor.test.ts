import assert from "node:assert/strict";
import test from "node:test";
import {
  contentEditorAdminPublishMessage,
  contentEditorCode,
  contentEditorMessage,
  contentEditorPublishMessage,
  type PageContent,
  readOnlyMessage,
} from "@repo/contracts";
import { and, createDatabase, desc, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { contentEditorMay } from "../../src/middleware/content-editor.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { CookieJar } from "../fixtures/passkey.js";

// PRD 83, part B: a content editor changes the words and pictures on pages,
// publishes when an admin let them, and gets nothing else in Admin. The
// page diff itself is unit-tested in tests/unit/content-editor.test.ts.

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Content = Record<string, { props: Record<string, any>; nodes: string[] }>;
type Layer = Content[string];

/** The app, people in it, a page with a picture, and calls to make. */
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
  const mediaIds: string[] = [];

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
  /**
   * A file in the media library (an image unless it's a PDF), and its
   * address as the picker sets it.
   */
  async function libraryFile(
    options: {
      binned?: boolean;
      private?: boolean;
      pdf?: boolean;
      folder?: string;
    } = {},
  ) {
    const id = crypto.randomUUID().replaceAll("-", "");
    const file = options.pdf ? "original.pdf" : "original.webp";
    await db.insert(schema.mediaAssets).values({
      id,
      kind: options.pdf ? "document" : "image",
      filename: `${id}.${options.pdf ? "pdf" : "png"}`,
      mime: options.pdf ? "application/pdf" : "image/webp",
      bytes: 100,
      revision: "1",
      ...(options.folder ? { folder: options.folder } : {}),
      ...(options.private ? { visibility: "private" } : {}),
      ...(options.binned ? { deletedAt: new Date() } : {}),
    });
    mediaIds.push(id);
    return `/media/${id}/${file}`;
  }

  const admin = await signup("admin", "admin");
  const editor = await signup("editor", "content-editor");
  // Admin changes need a passkey sign-in in the last 15 minutes; a content
  // editor's don't (their changes are held to the allow-list).
  await db
    .update(schema.session)
    .set({ passkeyVerifiedAt: new Date() })
    .where(eq(schema.session.userId, admin.id));

  /**
   * A page with a hero: a heading, a paragraph, a button and a picture
   * from another site (an admin may use one), and its draft's helpers.
   */
  async function page(name: string) {
    const created = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: name,
        slug: `${name.toLowerCase()}-${suffix}`,
      }),
      201,
    );
    pageIds.push(created.id);
    const path = `/api/admin/pages/${created.id}`;
    const start = structuredClone(created.content) as Content;
    (start.hero as Layer).nodes.push("picture");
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
    } as unknown as Layer;
    await ok(await call("PATCH", path, admin.cookie, { content: start }));
    const draft = async (cookie = editor.cookie) =>
      (await ok(await call("GET", path, cookie))) as {
        content: Content;
        updatedAt: string;
        status: string;
        hasUnpublishedChanges: boolean;
        draftedByAgent: boolean;
      };
    /** Saves the draft with a change, as `cookie` (the editor's). */
    const save = async (
      change: (content: Content) => void,
      cookie = editor.cookie,
    ) => {
      const { content } = await draft(cookie);
      change(content);
      return call("PATCH", path, cookie, {
        content: content as unknown as PageContent,
      });
    };
    return { id: created.id as string, path, draft, save };
  }

  return {
    db,
    pool,
    app,
    suffix,
    call,
    signup,
    ok,
    refused,
    libraryFile,
    admin,
    editor,
    page,
    async cleanup() {
      if (pageIds.length)
        await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
      if (mediaIds.length)
        await db
          .delete(schema.mediaAssets)
          .where(inArray(schema.mediaAssets.id, mediaIds));
      if (users.length)
        await db.delete(schema.user).where(inArray(schema.user.id, users));
      await pool.end();
    },
  };
}

test("a content editor changes words and pictures, and nothing else in Admin", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const {
    db,
    app,
    suffix,
    call,
    signup,
    ok,
    refused,
    libraryFile,
    admin,
    editor,
    page,
    cleanup,
  } = await harness();
  try {
    const member = await signup("member");
    const viewer = await signup("viewer", "viewer");
    const launch = await page("Launch");
    const created = { id: launch.id };
    const pagePath = launch.path;
    const { draft, save } = launch;

    // The pages list and a page open.
    const list = await ok(await call("GET", "/api/admin/pages", editor.cookie));
    assert.ok(
      list.pages.some((page: { id: string }) => page.id === created.id),
    );
    // The command bar finds them pages, and only pages: the people whose
    // emails hold the same word are an admin's to find.
    const search = `/api/admin/search?q=${suffix}`;
    const everything = await ok(await call("GET", search, admin.cookie));
    assert.ok(
      everything.groups.some(
        (group: { kind: string }) => group.kind === "people",
      ),
    );
    const found = await ok(await call("GET", search, editor.cookie));
    assert.deepEqual(
      found.groups.map((group: { kind: string }) => group.kind),
      ["pages"],
    );
    assert.deepEqual(
      found.groups[0].hits.map((hit: { id: string }) => hit.id),
      [created.id],
    );
    assert.equal((await call("GET", search, member.cookie)).status, 403);

    // A text change and an image change are saved.
    const words = await ok(
      await save((content) => {
        (content.heading as Content[string]).props.text = "Launch day";
        (content.cta as Content[string]).props.label = "Join us";
      }),
    );
    assert.equal(words.content.heading.props.text, "Launch day");
    assert.equal(words.content.cta.props.label, "Join us");
    const two = await libraryFile();
    const picture = await ok(
      await save((content) => {
        (content.picture as Content[string]).props.src = two;
        (content.picture as Content[string]).props.alt = "The launch";
      }),
    );
    assert.equal(picture.content.picture.props.src, two);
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
      /can't change where a link goes/,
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

    // Publishing needs an admin's say-so, and a page that's live.
    await refused(
      await call("POST", `${pagePath}/publish`, editor.cookie),
      contentEditorPublishMessage,
    );
    await ok(await call("POST", `${pagePath}/publish`, admin.cookie));
    await ok(
      await save((content) => {
        (content.heading as Content[string]).props.text = "Launch week";
      }),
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
    assert.equal(published.hasUnpublishedChanges, false);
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
      // A file's original keeps its metadata, like where a photo was taken.
      ["GET", `/api/admin/media/${two.split("/")[2]}/original`, undefined],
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
    // the canvas reads (each data source's preview, PRD 156 & 159, adds a GET).
    assert.ok(open < 33, `${open} admin routes open to a content editor`);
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
    await cleanup();
  }
});

test("a content editor's words keep their links, their pictures come from the library, and only words go live", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const {
    db,
    call,
    signup,
    ok,
    refused,
    libraryFile,
    admin,
    editor,
    page,
    cleanup,
  } = await harness();
  try {
    const { id, path, draft, save } = await page("Guide");
    // The admin writes formatted words with a link, an article with one,
    // and adds a gated download, whose file is named by its slug.
    await ok(
      await save((content) => {
        const intro = content.intro as Layer;
        intro.props.text = "Read [the guide](/guide) first.";
        intro.props.format = "markdown";
        (content.hero as Layer).nodes.push("article");
        content.article = {
          type: { resolvedName: "Article" },
          isCanvas: false,
          props: {
            title: "The guide",
            markdown: "Read [the guide](https://good.test) first.",
          },
          displayName: "Article",
          custom: {},
          hidden: false,
          nodes: [],
          linkedNodes: {},
          parent: "hero",
        } as unknown as Layer;
        (content.hero as Layer).nodes.push("gate");
        content.gate = {
          type: { resolvedName: "GatedDownload" },
          isCanvas: false,
          props: { title: "Get the guide", download: "guide", button: "Send" },
          displayName: "Gated download",
          custom: {},
          hidden: false,
          nodes: [],
          linkedNodes: {},
          parent: "hero",
        } as unknown as Layer;
      }, admin.cookie),
    );

    /* Links in the words ---------------------------------------------------- */

    // The link's words change; where it goes doesn't, and none is added.
    const words = await ok(
      await save((content) => {
        (content.intro as Layer).props.text = "Read [our guide](/guide) first.";
      }),
    );
    assert.equal(
      words.content.intro.props.text,
      "Read [our guide](/guide) first.",
    );
    for (const text of [
      "Read [our guide](https://evil.test/guide) first.",
      "Read [our guide](/guide) or [this](/elsewhere).",
      "Read [our guide](/guide), <https://evil.test>.",
      'Read <a href="https://evil.test">this</a>.',
    ])
      await refused(
        await save((content) => {
          (content.intro as Layer).props.text = text;
        }),
        "Content editors can change words and pictures only, so you can't change where a link goes (Text).",
      );
    // An article's Markdown is read as the site renders it (GFM): an
    // address after a digit, a www. one, and a reference defined on the
    // next line or in a quote are new links, and so is a tracking picture.
    await ok(
      await save((content) => {
        (content.article as Layer).props.markdown =
          "Read [our guide](https://good.test) first.";
      }),
    );
    // And as it shows, plan tokens filled in and trimmed: a token that
    // fills in empty joins a link, an indent trimmed away makes a
    // definition. A token that fills in with words is still words.
    const empty = "{plan.free.yearly}";
    await ok(
      await save((content) => {
        (content.article as Layer).props.markdown =
          "Read [our guide](https://good.test) first, from {plan.team.price}.";
      }),
    );
    await refused(
      await save((content) => {
        (content.intro as Layer).props.text =
          `Read [our guide](/guide) first. [Offer]${empty}(https:${empty}//evil.test/x)`;
      }),
      "Content editors can change words and pictures only, so you can't change where a link goes (Text).",
    );
    for (const markdown of [
      "Read [our guide](https://good.test) first. 1https://evil.test",
      "Read [our guide](https://good.test) first. _www.evil.test_",
      "Read [our guide][1] first.\n\n[1]:\n//evil.test/x",
      "Read [our guide][1] first.\n\n> [1]: //evil.test/x",
      "Read [our guide](https://good.test) first. ![x][1]\n\n[1]:\n//tracker.test/p.gif",
      `Read [our guide](https://good.test) first. ![x]${empty}(https:${empty}//evil.test/p.gif)`,
      "    [a]: //tracker.test/p.gif\n\nRead [our guide](https://good.test) first. ![a]",
    ])
      await refused(
        await save((content) => {
          (content.article as Layer).props.markdown = markdown;
        }),
        "Content editors can change words and pictures only, so you can't change where a link goes (Article).",
      );
    // Whether the words are formatted stays as stored.
    for (const format of [undefined, "plain"])
      await refused(
        await save((content) => {
          const props = (content.intro as Layer).props;
          if (format === undefined) delete props.format;
          else props.format = format;
        }),
        /change a layer's settings/,
      );

    /* Nothing added, words stay words --------------------------------------- */

    const picture = await libraryFile();
    for (const change of [
      // A picture where there was none, a key of their own, alt text taken
      // away.
      (content: Content) => {
        (content.hero as Layer).props.image = { src: picture, alt: "Sky" };
      },
      (content: Content) => {
        (content.heading as Layer).props.subtitle = "New";
      },
      (content: Content) => {
        delete (content.picture as Layer).props.alt;
      },
    ])
      await refused(
        await save(change),
        /add or remove a layer's words or pictures|settings/,
      );
    for (const value of [["Guide"], { text: "Guide" }, 5])
      await refused(
        await save((content) => {
          (content.heading as Layer).props.text = value;
        }),
        /settings/,
      );

    /* A download's slug ------------------------------------------------------ */

    await ok(
      await save((content) => {
        (content.gate as Layer).props.title = "Get our guide";
      }),
    );
    await refused(
      await save((content) => {
        (content.gate as Layer).props.download = "price-list";
      }),
      /settings/,
    );

    /* Pictures from the library --------------------------------------------- */

    // (A script, data or protocol-relative address is refused for
    // everyone, as an unsafe link.)
    const binned = await libraryFile({ binned: true });
    const hidden = await libraryFile({ private: true });
    const pdf = await libraryFile({ pdf: true });
    for (const src of [
      "https://evil.test/one.png",
      `https://evil.test${picture}`,
      // Shaped like the library's, but not one of its files.
      `/media/${"0".repeat(32)}/original.webp`,
      binned,
      hidden,
      // A public file, but not a picture.
      pdf,
    ])
      await refused(
        await save((content) => {
          (content.picture as Layer).props.src = src;
        }),
        /so you can't use a picture from outside the media library/,
      );
    const chosen = await ok(
      await save((content) => {
        (content.picture as Layer).props.src = picture;
      }),
    );
    assert.equal(chosen.content.picture.props.src, picture);
    // The address from another site an admin set stays when they change
    // something else (it isn't theirs to put back, either).
    await ok(
      await save((content) => {
        (content.picture as Layer).props.src = "https://example.com/one.png";
      }, admin.cookie),
    );
    await ok(
      await save((content) => {
        (content.picture as Layer).props.alt = "The guide";
      }),
    );

    /* What the library shows them -------------------------------------------- */

    // The public files outside the bin, which a picture may be: not a
    // member's private profile photo (or a signed link to it), and not the
    // bin. An admin sees them all.
    const face = await libraryFile({ private: true, folder: "Profiles" });
    const idOf = (src: string) => src.split("/")[2] ?? "";
    const [publicId, binnedId, hiddenId, faceId] = [
      picture,
      binned,
      hidden,
      face,
    ].map(idOf) as [string, string, string, string];
    for (const [who, cookie] of [
      ["editor", editor.cookie],
      ["admin", admin.cookie],
    ] as const) {
      const all = who === "admin";
      const listed = async (query: string, id: string) =>
        (
          (await ok(await call("GET", `/api/admin/media?${query}`, cookie)))
            .assets as { id: string }[]
        ).some((asset) => asset.id === id);
      assert.equal(await listed(`q=${publicId}`, publicId), true, who);
      assert.equal(await listed(`folder=Profiles&q=${faceId}`, faceId), all);
      assert.equal(await listed(`q=${hiddenId}`, hiddenId), all, who);
      assert.equal(await listed(`binned=true&q=${binnedId}`, binnedId), all);
      const selected = async (query: string, id: string) =>
        (
          (await ok(await call("GET", `/api/admin/media/ids?${query}`, cookie)))
            .files as { id: string }[]
        ).some((file) => file.id === id);
      assert.equal(await selected(`q=${publicId}`, publicId), true, who);
      assert.equal(await selected(`q=${faceId}`, faceId), all, who);
      assert.equal(await selected(`binned=true&q=${binnedId}`, binnedId), all);
      assert.equal(
        (await call("GET", `/api/admin/media/${publicId}`, cookie)).status,
        200,
      );
      for (const id of [faceId, hiddenId, binnedId])
        assert.equal(
          (await call("GET", `/api/admin/media/${id}`, cookie)).status,
          all ? 200 : 404,
          `${who} ${id}`,
        );
      const manifest = await ok(
        await call(
          "GET",
          `/api/admin/media/manifest?ids=${publicId},${binnedId}`,
          cookie,
        ),
      );
      assert.ok(manifest[publicId], who);
      assert.equal(Boolean(manifest[binnedId]), all, who);
    }

    /* A draft that moved underneath ------------------------------------------ */

    // A save from an editor opened before someone else's is a conflict,
    // whatever it changes, not a refusal of their change.
    const stale = await draft();
    await ok(
      await save((content) => {
        (content.heading as Layer).props.text = "Guide, again";
      }, admin.cookie),
    );
    const conflict = await call("PATCH", path, editor.cookie, {
      content: (() => {
        const content = structuredClone(stale.content);
        (content.hero as Layer).props.style.desktop.paddingTop = 8;
        return content;
      })(),
      baseUpdatedAt: stale.updatedAt,
    });
    assert.equal(conflict.status, 409, await conflict.clone().text());
    assert.equal((await conflict.json()).error.code, "CONFLICT");

    /* Publishing: only words and pictures away from the live page ----------- */

    await ok(
      await call("PATCH", `/api/admin/users/${editor.id}`, admin.cookie, {
        role: "content-editor",
        canPublish: true,
      }),
    );
    const publish = () => call("POST", `${path}/publish`, editor.cookie);
    // Never published: an admin's to put live.
    await refused(await publish(), contentEditorAdminPublishMessage);
    await ok(await call("POST", `${path}/publish`, admin.cookie));
    // Their words go live.
    await ok(
      await save((content) => {
        (content.heading as Layer).props.text = "The guide";
        (content.picture as Layer).props.src = picture;
      }),
    );
    const live = await ok(await publish());
    assert.equal(live.hasUnpublishedChanges, false);
    // An admin's layout change since, under their words, stays an admin's
    // to publish, and so does a new title.
    await ok(
      await save((content) => {
        (content.hero as Layer).props.style.desktop.paddingTop = 64;
      }, admin.cookie),
    );
    await ok(
      await save((content) => {
        (content.heading as Layer).props.text = "The whole guide";
      }),
    );
    await refused(await publish(), contentEditorAdminPublishMessage);
    await ok(await call("POST", `${path}/publish`, admin.cookie));
    await ok(await call("PATCH", path, admin.cookie, { title: "Guide (new)" }));
    await refused(await publish(), contentEditorAdminPublishMessage);
    await ok(await call("POST", `${path}/publish`, admin.cookie));
    // An agent's draft stays the agent's, under their words too.
    await db
      .update(schema.pages)
      .set({ agentDraftedAt: new Date(), updatedAt: new Date() })
      .where(eq(schema.pages.id, id));
    await ok(
      await save((content) => {
        (content.heading as Layer).props.text = "The guide, by an agent";
      }),
    );
    assert.equal((await draft()).draftedByAgent, true);
    await refused(await publish(), contentEditorAdminPublishMessage);
    // The refusal kept the live page as it was.
    const [row] = await db
      .select({ published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.id, id));
    assert.equal(
      (row?.published?.content as Content | undefined)?.heading?.props.text,
      "The whole guide",
    );

    /* Roles and impersonating ------------------------------------------------ */

    // Another role turns the switch off, and the audit entry says so.
    await ok(
      await call("PATCH", `/api/admin/users/${editor.id}`, admin.cookie, {
        role: "viewer",
      }),
    );
    const changes = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "user.role_changed"),
          eq(schema.auditLog.targetId, editor.id),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt));
    assert.deepEqual(changes[0]?.details, {
      from: "content-editor",
      to: "viewer",
      canPublishFrom: true,
      canPublishTo: false,
    });
    await ok(
      await call("PATCH", `/api/admin/users/${editor.id}`, admin.cookie, {
        role: "content-editor",
      }),
    );
    // Better Auth's own role change is refused, an admin's too: roles
    // change through the route above.
    const member = await signup("member");
    const setRole = await call(
      "POST",
      "/api/auth/admin/set-role",
      admin.cookie,
      {
        userId: member.id,
        role: "admin",
      },
    );
    assert.equal(setRole.status, 403, await setRole.clone().text());
    // An admin acting as a content editor is one, and can stop.
    const impersonated = await call(
      "POST",
      "/api/auth/admin/impersonate-user",
      admin.cookie,
      { userId: editor.id },
    );
    assert.equal(impersonated.status, 200, await impersonated.clone().text());
    const jar = new CookieJar(impersonated);
    await refused(
      await call("GET", "/api/admin/users", jar.header()),
      contentEditorMessage,
    );
    const stopped = jar.take(
      await call("POST", "/api/auth/admin/stop-impersonating", jar.header()),
    );
    assert.equal(stopped.status, 200, await stopped.clone().text());
    const back = await ok(
      await call("GET", "/api/auth/get-session", jar.header()),
    );
    assert.equal(back.user.id, admin.id);
    assert.equal(back.session.impersonatedBy ?? null, null);
    // Without an impersonation, it's refused like the rest.
    await refused(
      await call("POST", "/api/auth/admin/stop-impersonating", editor.cookie),
      contentEditorMessage,
    );
  } finally {
    await cleanup();
  }
});
