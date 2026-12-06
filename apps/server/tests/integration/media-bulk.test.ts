import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  demoClipId,
  type MediaAsset,
  type MediaBinEmptyResult,
  type MediaBulkDeleteCheck,
  type MediaBulkDeleteResult,
  type MediaBulkMoveResult,
  type MediaBulkRestoreResult,
  type MediaList,
  type MediaReplacePlan,
  type MediaReplaceUsesResult,
  type MediaSelection,
} from "@repo/contracts";
import {
  and,
  createDatabase,
  desc,
  eq,
  inArray,
  isNotNull,
  like,
  schema,
} from "@repo/db";
import sharp from "sharp";

// pg warns (once a process) when a query is sent on a client that's still
// running one: a transaction's reads must go one at a time.
const queuedQueries: string[] = [];
process.on("warning", (warning) => {
  if (/already executing a query/.test(warning.message))
    queuedQueries.push(warning.message);
});

import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { mediaRoutes } from "../../src/modules/media/routes.js";
import { createMedia } from "../../src/modules/media/service.js";
import { diskStorage } from "../../src/modules/media/storage.js";
import { describeSource } from "../../src/modules/media/usage-index.js";
import { mediaSources } from "../../src/modules/media/usage-sources.js";

// PRD 131, part A: many files at once. A bulk delete moves what nothing
// uses to the bin and keeps the rest, checked on the server at the time and
// again once they're in it; a binned file is still served, can be restored,
// and is removed 30 days on unless it's in use. The Used filter is worked
// out on the server too. Files are kept in a temporary folder.
const day = 24 * 60 * 60 * 1000;

const photo = (background: string) =>
  sharp({ create: { width: 40, height: 30, channels: 3, background } })
    .jpeg()
    .toBuffer();

test("media library: select all, the Used filter, a bulk delete that bins the unused and keeps what's in use, the bin and restore, and bulk move", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "media-bulk-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: dir,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const assets: string[] = [];
  const pageId = `page-media-bulk-${suffix}`;
  const courseId = `course-media-bulk-${suffix}`;
  const postId = `post-media-bulk-${suffix}`;
  const spaceId = `space-media-bulk-${suffix}`;
  const welcomeId = `welcome-media-bulk-${suffix}`;
  const flowId = `flow-media-bulk-${suffix}`;
  const termId = `term-media-bulk-${suffix}`;
  const topicId = `topic-media-bulk-${suffix}`;
  const templateId = `template-media-bulk-${suffix}`;
  // The test database holds other tests' files: this folder is ours.
  const folder = `Bulk ${suffix}`;
  const inFolder = `folder=${encodeURIComponent(folder)}`;

  async function account(name: string, role?: "admin" | "viewer") {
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
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    if (role === "admin")
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.request(path, {
      method,
      headers: {
        origin: env.APP_ORIGIN,
        ...(body !== undefined && !(body instanceof Uint8Array)
          ? { "content-type": "application/json" }
          : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : {
            body:
              body instanceof Uint8Array
                ? (body as Uint8Array<ArrayBuffer>)
                : JSON.stringify(body),
          }),
    });
  const errorOf = async (response: Response) =>
    ((await response.json()) as { error: { code: string; message: string } })
      .error;
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  const stored = async () =>
    new Set(
      (await readdir(dir, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) =>
          join(entry.parentPath, entry.name)
            .slice(dir.length + 1)
            .slice(0, 32),
        ),
    );
  const tree = (src: string) => ({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      displayName: "Page",
      custom: {},
      hidden: false,
      nodes: ["image"],
      linkedNodes: {},
    },
    image: {
      type: { resolvedName: "Image" },
      isCanvas: false,
      props: { src, alt: "" },
      displayName: "Image",
      custom: {},
      parent: "ROOT",
      hidden: false,
      nodes: [],
      linkedNodes: {},
    },
  });

  try {
    const admin = await account("bulk-admin", "admin");
    const viewer = await account("bulk-viewer", "viewer");
    const member = await account("bulk-member");
    let shade = 0;
    const add = async (filename: string, fresh = false) => {
      shade += 1;
      const file = new Uint8Array(
        await photo(`#${(shade * 0x0c0c0c).toString(16).padStart(6, "0")}`),
      );
      const asset = await ok<MediaAsset>(
        await call(
          "POST",
          `/api/admin/media?filename=${encodeURIComponent(filename)}&${inFolder}`,
          admin.cookie,
          file,
          {
            "content-type": "application/octet-stream",
            "content-length": String(file.length),
          },
        ),
        201,
      );
      assets.push(asset.id);
      // A bulk delete keeps a file under a day old, so these are older:
      // each a second after the last, to keep the order they came in.
      if (!fresh)
        await db
          .update(schema.mediaAssets)
          .set({ createdAt: new Date(Date.now() - 3 * day + shade * 1000) })
          .where(eq(schema.mediaAssets.id, asset.id));
      return asset;
    };
    // Oldest first; lists come back newest first.
    const onPage = await add("on-page.jpg");
    const cover = await add("course-cover.jpg");
    const face = await add("profile.jpg");
    const posted = await add("community.jpg");
    const clip = await add("clip.jpg");
    const poster = await add("poster.jpg");
    const spare = await add("spare.jpg");
    const loose = await add("loose.jpg");
    const late = await add("late.jpg");
    const welcome = await add("welcome.jpg");
    const inFlow = await add("in-flow.jpg");
    const inTerm = await add("in-term.jpg");
    const inTopic = await add("in-topic.jpg");
    const inTemplate = await add("in-template.jpg");
    const others = [welcome, inFlow, inTerm, inTopic, inTemplate];

    await db.insert(schema.pages).values({
      id: pageId,
      slug: `media-bulk-${suffix}`,
      title: "About us",
      content: tree(onPage.url),
    });
    // Places the site's pages don't cover: a course's cover, a member's
    // profile photo (kept by id) and a picture in a community post.
    await db.insert(schema.courses).values({
      id: courseId,
      slug: `media-bulk-${suffix}`,
      title: "Selling well",
      cover: { src: cover.url, alt: "" },
    });
    await db.insert(schema.memberProfiles).values({
      userId: member.id,
      handle: `bulk-${suffix}`,
      avatarId: face.id,
    });
    await db.insert(schema.communitySpaces).values({
      id: spaceId,
      slug: `media-bulk-${suffix}`,
      name: "General",
      type: "discussion",
      access: {},
    });
    await db.insert(schema.communityPosts).values({
      id: postId,
      spaceId,
      authorId: member.id,
      title: "Look at this",
      body: `![](${posted.url})`,
    });
    // Markdown an admin writes outside pages: a welcome email, an
    // automation's email step, a glossary term, a topic, and a saved
    // page template.
    await db.insert(schema.newsletterWelcomeEmails).values({
      id: welcomeId,
      sequence: "welcome",
      step: 900 + Math.floor(Math.random() * 1_000_000),
      subject: "Welcome aboard",
      body: `Hello!\n\n![The team](${welcome.url})`,
    });
    await db.insert(schema.automationFlows).values({
      id: flowId,
      name: "Win back",
      trigger: { kind: "tag_added", tag: "lapsed" },
      conditions: [],
      steps: [
        {
          id: "s1",
          kind: "email",
          subject: "We miss you",
          body: `![](${inFlow.url})`,
        },
      ],
    } as typeof schema.automationFlows.$inferInsert);
    await db.insert(schema.glossaryTerms).values({
      id: termId,
      slug: `media-bulk-${suffix}`,
      name: "Churn",
      body: `![](${inTerm.url})`,
    } as typeof schema.glossaryTerms.$inferInsert);
    await db.insert(schema.topics).values({
      id: topicId,
      slug: `media-bulk-${suffix}`,
      name: "Pricing",
      description: `![](${inTopic.url})`,
    });
    await db.insert(schema.pageTemplates).values({
      id: templateId,
      name: "Landing",
      content: tree(inTemplate.url),
      sections: [],
      settings: {},
    } as unknown as typeof schema.pageTemplates.$inferInsert);
    // A file another file uses: clip.jpg stands in for a video with a poster.
    await db
      .update(schema.mediaAssets)
      .set({ posterId: poster.id })
      .where(eq(schema.mediaAssets.id, clip.id));

    const used = [onPage, cover, face, posted, poster, ...others].map(
      (each) => each.id,
    );
    const unused = [late, loose, spare, clip].map((each) => each.id);
    const bulkDelete = (ids: string[], cookie = admin.cookie) =>
      call("POST", "/api/admin/media/bulk/delete", cookie, { ids });
    const bulkMove = (ids: string[], to: string, cookie = admin.cookie) =>
      call("POST", "/api/admin/media/bulk/move", cookie, { ids, folder: to });
    const list = async (query: string) =>
      ok<MediaList>(
        await call(
          "GET",
          `/api/admin/media?${inFolder}&${query}`,
          admin.cookie,
        ),
      );
    const idsOf = (page: MediaList) => page.assets.map((asset) => asset.id);

    // Signed in as an admin, or refused: a viewer reads but changes nothing.
    assert.equal((await bulkDelete([spare.id], "")).status, 401);
    assert.equal((await bulkMove([spare.id], "x", "")).status, 401);
    for (const cookie of [viewer.cookie, member.cookie]) {
      assert.equal((await bulkDelete([spare.id], cookie)).status, 403);
      assert.equal((await bulkMove([spare.id], "x", cookie)).status, 403);
    }
    assert.equal(
      (await call("GET", `/api/admin/media/ids?${inFolder}`, member.cookie))
        .status,
      403,
    );
    assert.equal(
      (await call("GET", `/api/admin/media/ids?${inFolder}`, viewer.cookie))
        .status,
      200,
    );
    assert.equal((await stored()).has(spare.id), true);

    // What each place says uses the file, with where to edit it.
    const usedOn = async (id: string) =>
      (
        await ok<MediaAsset>(
          await call("GET", `/api/admin/media/${id}`, admin.cookie),
        )
      ).usedOn;
    assert.deepEqual(await usedOn(cover.id), [
      {
        type: "course",
        id: courseId,
        title: "Selling well (course)",
        path: "",
        edit: `/admin/courses/${courseId}`,
      },
    ]);
    assert.deepEqual(
      (await usedOn(face.id)).map((each) => [each.type, each.title]),
      [["member", `@bulk-${suffix}'s profile`]],
    );
    assert.deepEqual(
      (await usedOn(posted.id)).map((each) => [each.type, each.title]),
      [["community", "Look at this (community)"]],
    );
    // Each place names its row and where to change it.
    assert.deepEqual(await usedOn(welcome.id), [
      {
        type: "email",
        id: welcomeId,
        title: "Welcome aboard (newsletter welcome email)",
        path: "",
        edit: "/admin/newsletter/grow",
      },
    ]);
    assert.deepEqual(await usedOn(inFlow.id), [
      {
        type: "email",
        id: flowId,
        title: "Win back (automation)",
        path: "",
        edit: `/admin/automations/people/${flowId}`,
      },
    ]);
    assert.deepEqual(await usedOn(inTerm.id), [
      {
        type: "term",
        id: termId,
        title: "Churn (glossary)",
        path: "",
        edit: `/admin/glossary/${termId}/edit`,
      },
    ]);
    assert.deepEqual(
      (await usedOn(inTopic.id)).map((each) => each.title),
      ["Pricing (topic)"],
    );
    assert.deepEqual(
      (await usedOn(inTemplate.id)).map((each) => each.title),
      ["Landing (saved page template)"],
    );
    // Every source's own query runs: none has a column or a condition the
    // database refuses.
    for (const source of mediaSources(30).elsewhere)
      await describeSource(db, source, [spare.id], new Date());
    // A single delete refuses them too.
    assert.equal(
      (await call("DELETE", `/api/admin/media/${cover.id}`, admin.cookie))
        .status,
      409,
    );

    // The Used filter, worked out on the server and across pages.
    assert.deepEqual(idsOf(await list("used=unused")), unused);
    assert.deepEqual(idsOf(await list("used=used")).sort(), [...used].sort());
    const second = await list("used=unused&pageSize=2&page=2");
    assert.deepEqual(idsOf(second), unused.slice(2));
    assert.equal(second.total, unused.length);
    assert.equal((await list("used=unused&pageSize=2&page=9")).total, 4);
    assert.deepEqual(idsOf(await list("used=unused&q=loose")), [loose.id]);
    assert.equal((await list("")).total, 14);
    assert.equal(
      (await call("GET", `/api/admin/media?used=some`, admin.cookie)).status,
      400,
    );

    // Select all: every file the filters show, with whether it's in use.
    const everything = await ok<MediaSelection>(
      await call("GET", `/api/admin/media/ids?${inFolder}`, admin.cookie),
    );
    assert.equal(everything.total, 14);
    assert.deepEqual(
      everything.files
        .filter((file) => file.inUse)
        .map((file) => file.id)
        .sort(),
      [...used].sort(),
    );
    const selection = await ok<MediaSelection>(
      await call(
        "GET",
        `/api/admin/media/ids?${inFolder}&used=unused`,
        admin.cookie,
      ),
    );
    assert.deepEqual(selection, {
      files: unused.map((id) => ({ id, inUse: false })),
      total: 4,
    });

    // A request the routes don't take.
    assert.equal((await bulkDelete([])).status, 400);
    assert.equal((await bulkDelete(["../etc/passwd"])).status, 400);
    assert.equal(
      (
        await bulkDelete(
          Array.from({ length: 2001 }, (_, at) =>
            at.toString(16).padStart(32, "0"),
          ),
        )
      ).status,
      400,
    );
    assert.equal((await bulkMove([spare.id], "a/b")).status, 400);
    assert.equal(
      (
        await call("POST", "/api/admin/media/bulk/delete", admin.cookie, {
          ids: [cover.id],
          force: true,
        })
      ).status,
      400,
      "there is no delete anyway",
    );

    // A redirect that sends an address to a file keeps the file.
    const brochure = await add("brochure.jpg");
    const redirectId = `redirect-media-bulk-${suffix}`;
    await db.insert(schema.siteRedirects).values({
      id: redirectId,
      fromPath: `/brochure-${suffix}`,
      toPath: brochure.url,
    });
    assert.deepEqual(await usedOn(brochure.id), [
      {
        type: "site",
        id: `redirect:${redirectId}`,
        title: `The redirect from /brochure-${suffix}`,
        path: "",
        edit: "/admin/site/redirects",
      },
    ]);
    assert.deepEqual(
      (
        await ok<MediaBulkDeleteResult>(await bulkDelete([brochure.id]))
      ).kept.map((file) => file.why),
      ["used"],
    );
    await db
      .delete(schema.siteRedirects)
      .where(eq(schema.siteRedirects.id, redirectId));
    assert.deepEqual(
      (await ok<MediaBulkDeleteResult>(await bulkDelete([brochure.id])))
        .deleted,
      [brochure.id],
    );

    // When what the docs use can't be read, the routes answer 503 and
    // delete nothing.
    const blind = mediaRoutes(
      auth,
      createMedia(db, {
        storage: diskStorage(dir),
        secret: env.BETTER_AUTH_SECRET,
        usageCacheMs: 0,
        docVideos: () => {
          throw new Error("The docs can't be read");
        },
      }),
    );
    const blindly = (method: string, path: string, body?: unknown) =>
      blind.request(path, {
        method,
        headers: {
          origin: env.APP_ORIGIN,
          cookie: admin.cookie,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    for (const response of [
      await blindly("POST", "/api/admin/media/bulk/delete", {
        ids: [spare.id],
      }),
      await blindly("POST", "/api/admin/media/bulk/delete/check", {
        ids: [spare.id],
      }),
      await blindly("DELETE", `/api/admin/media/${spare.id}`),
      await blindly("GET", `/api/admin/media?${inFolder}&used=unused`),
      await blindly("GET", `/api/admin/media/ids?${inFolder}&used=unused`),
    ])
      assert.equal(response.status, 503, await response.clone().text());
    assert.equal(
      (await blindly("GET", `/api/admin/media?${inFolder}`)).status,
      200,
    );
    assert.equal((await stored()).has(spare.id), true);

    // Asked first, the server says what a delete would do: the poster
    // goes with its file, so neither counts as in use.
    const check = (ids: string[], cookie = admin.cookie) =>
      call("POST", "/api/admin/media/bulk/delete/check", cookie, { ids });
    assert.equal((await check([spare.id], viewer.cookie)).status, 403);
    assert.deepEqual(
      await ok<MediaBulkDeleteCheck>(
        await check([clip.id, poster.id, spare.id, onPage.id]),
      ),
      { deletable: 3, inUse: 1, recent: 0, missing: 0 },
    );
    assert.deepEqual(await ok<MediaBulkDeleteCheck>(await check([poster.id])), {
      deletable: 0,
      inUse: 1,
      recent: 0,
      missing: 0,
    });
    // A file uploaded in the last day is kept, used or not.
    const fresh = await add("fresh.jpg", true);
    const gone = "0123456789abcdef0123456789abcdef";
    assert.deepEqual(
      await ok<MediaBulkDeleteCheck>(await check([fresh.id, spare.id, gone])),
      { deletable: 1, inUse: 0, recent: 1, missing: 1 },
    );
    assert.deepEqual(
      await ok<MediaBulkDeleteResult>(await bulkDelete([fresh.id])),
      {
        deleted: [],
        kept: [
          { id: fresh.id, filename: "fresh.jpg", why: "recent", usedOn: [] },
        ],
        missing: [],
      },
    );
    assert.equal((await stored()).has(fresh.id), true);
    await db
      .delete(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, fresh.id));

    // A file that becomes used between the selection and the delete is
    // kept: the page took late.jpg after the browser listed it as unused.
    await db
      .update(schema.pages)
      .set({
        published: { title: "", description: "", content: tree(late.url) },
      })
      .where(eq(schema.pages.id, pageId));
    const result = await ok<MediaBulkDeleteResult>(
      await bulkDelete([
        ...selection.files.map((file) => file.id),
        ...used,
        gone,
      ]),
    );
    // Unused files go; so does the poster, used only by a file that goes.
    assert.deepEqual(
      [...result.deleted].sort(),
      [loose.id, spare.id, clip.id, poster.id].sort(),
    );
    assert.deepEqual(result.missing, [gone]);
    assert.deepEqual(result.kept.map((file) => file.filename).sort(), [
      "community.jpg",
      "course-cover.jpg",
      "in-flow.jpg",
      "in-template.jpg",
      "in-term.jpg",
      "in-topic.jpg",
      "late.jpg",
      "on-page.jpg",
      "profile.jpg",
      "welcome.jpg",
    ]);
    assert.ok(result.kept.every((file) => file.why === "used"));
    const keptOnPage = result.kept.find((file) => file.id === onPage.id);
    assert.deepEqual(keptOnPage?.usedOn, [
      {
        type: "page",
        id: pageId,
        title: "About us",
        path: `/media-bulk-${suffix}`,
        edit: `/admin/pages/${pageId}/edit`,
      },
    ]);
    assert.equal(
      result.kept.find((file) => file.id === late.id)?.usedOn[0]?.edit,
      `/admin/pages/${pageId}/edit`,
    );
    // Nothing was removed: every row is there, the binned ones marked, and
    // every stored file with them.
    const rows = await db
      .select({
        id: schema.mediaAssets.id,
        deletedAt: schema.mediaAssets.deletedAt,
      })
      .from(schema.mediaAssets)
      .where(inArray(schema.mediaAssets.id, [...used, ...unused]));
    assert.equal(rows.length, used.length + unused.length);
    assert.deepEqual(
      rows
        .filter((row) => row.deletedAt)
        .map((row) => row.id)
        .sort(),
      [...result.deleted].sort(),
    );
    const files = await stored();
    for (const id of result.deleted) assert.equal(files.has(id), true);
    // A binned file still answers at every address it had: the one pages
    // keep, its current file and its sizes.
    const binnedSpare = await ok<MediaAsset>(
      await call("GET", `/api/admin/media/${spare.id}`, admin.cookie),
    );
    assert.ok(binnedSpare.deletedAt);
    for (const address of [spare.url, spare.src, spare.thumb, poster.url])
      assert.equal((await call("GET", address)).status, 200, address);
    assert.equal((await call("GET", `/media/${spare.id}/40.webp`)).status, 200);
    // It's gone from the library, the picker's list (images, as the editor
    // asks) and the Unused filter, and it's in the bin.
    for (const query of ["", "kind=image&pageSize=24", "used=unused"])
      for (const id of result.deleted)
        assert.ok(!idsOf(await list(query)).includes(id), query);
    assert.ok(
      !(
        await ok<MediaSelection>(
          await call("GET", `/api/admin/media/ids?${inFolder}`, admin.cookie),
        )
      ).files.some((file) => result.deleted.includes(file.id)),
    );
    // (brochure.jpg went there earlier.)
    const bin = await list("binned=true");
    assert.deepEqual(
      idsOf(bin).sort(),
      [...result.deleted, brochure.id].sort(),
    );
    assert.ok(bin.assets.every((asset) => asset.deletedAt));
    assert.equal(bin.total, 5);
    assert.ok((bin.counts.binned ?? 0) >= 5);
    // Binned again, a file isn't in the library to bin.
    assert.deepEqual(await ok(await bulkDelete([spare.id])), {
      deleted: [],
      kept: [],
      missing: [spare.id],
    });

    // A binned file isn't deleted one at a time: it leaves the bin by
    // Restore or when its 30 days are up.
    const refused = await call(
      "DELETE",
      `/api/admin/media/${spare.id}`,
      admin.cookie,
    );
    assert.equal(refused.status, 409);
    assert.match((await errorOf(refused)).message, /is in the bin/);
    assert.equal((await stored()).has(spare.id), true);

    // The bin and Restore are the admin's: a member is refused both, and a
    // viewer can look and not restore.
    const restore = (ids: string[], cookie = admin.cookie) =>
      call("POST", "/api/admin/media/bulk/restore", cookie, { ids });
    assert.equal((await restore([spare.id], "")).status, 401);
    for (const cookie of [viewer.cookie, member.cookie])
      assert.equal((await restore([spare.id], cookie)).status, 403);
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/media?${inFolder}&binned=true`,
          member.cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/media?${inFolder}&binned=true`,
          viewer.cookie,
        )
      ).status,
      200,
    );
    // Restoring a file brings its companions back with it: clip.jpg and
    // the poster that went to the bin beside it.
    assert.deepEqual(
      await ok<MediaBulkRestoreResult>(await restore([clip.id, gone])),
      { restored: [clip.id, poster.id], missing: [gone] },
    );
    assert.deepEqual(
      idsOf(await list("binned=true")).sort(),
      [loose.id, spare.id, brochure.id].sort(),
    );
    assert.ok(idsOf(await list("")).includes(clip.id));
    assert.ok(idsOf(await list("")).includes(poster.id));
    assert.equal((await restore([clip.id])).status, 200);
    await ok(await restore([loose.id, spare.id]));
    assert.equal((await list("binned=true")).total, 1);
    // Back in the bin, for what follows.
    assert.deepEqual(
      (
        await ok<MediaBulkDeleteResult>(
          await bulkDelete([loose.id, spare.id, clip.id, poster.id]),
        )
      ).deleted.sort(),
      [loose.id, spare.id, clip.id, poster.id].sort(),
    );
    assert.equal((await call("GET", onPage.url)).status, 200);

    // A poster on its own is kept while its video stays.
    const still = await add("still.jpg");
    await db
      .update(schema.mediaAssets)
      .set({ posterId: still.id })
      .where(eq(schema.mediaAssets.id, onPage.id));
    const alone = await ok<MediaBulkDeleteResult>(
      await bulkDelete([still.id, onPage.id]),
    );
    assert.deepEqual(alone.deleted, []);
    assert.deepEqual(alone.kept.find((file) => file.id === still.id)?.usedOn, [
      {
        type: "media",
        id: onPage.id,
        title: "on-page.jpg (its poster)",
        path: "",
        edit: `/admin/media?selected=${onPage.id}`,
      },
    ]);

    // Move to a folder, and out of one.
    const elsewhere = `Moved ${suffix}`;
    assert.deepEqual(
      await ok<MediaBulkMoveResult>(
        await bulkMove([onPage.id, cover.id, gone], elsewhere),
      ),
      { moved: [onPage.id, cover.id], missing: [gone] },
    );
    const moved = await ok<MediaList>(
      await call(
        "GET",
        `/api/admin/media?folder=${encodeURIComponent(elsewhere)}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(idsOf(moved).sort(), [onPage.id, cover.id].sort());
    assert.equal(
      moved.folders.find((each) => each.name === elsewhere)?.count,
      2,
    );
    await ok(await bulkMove([cover.id], ""));
    assert.equal(
      (
        await ok<MediaAsset>(
          await call("GET", `/api/admin/media/${cover.id}`, admin.cookie),
        )
      ).folder,
      "",
    );

    // Taken off the page, the file goes on the next try.
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    assert.deepEqual(
      (await ok<MediaBulkDeleteResult>(await bulkDelete([late.id]))).deleted,
      [late.id],
    );

    // A read-only account's library leaves out members' files (PRD 114),
    // in Select all and under the Used filter too.
    const members = `${"f".repeat(20)}${suffix}`;
    await db.insert(schema.mediaAssets).values({
      id: members,
      kind: "image",
      filename: "members.jpg",
      mime: "image/jpeg",
      bytes: 10,
      revision: "00000000",
      folder,
      uploadedBy: member.id,
      createdAt: new Date(Date.now() - 3 * day),
    });
    assets.push(members);
    const idsFor = async (cookie: string, query = "") =>
      (
        await ok<MediaSelection>(
          await call("GET", `/api/admin/media/ids?${inFolder}${query}`, cookie),
        )
      ).files.map((file) => file.id);
    assert.ok((await idsFor(admin.cookie)).includes(members));
    assert.ok((await idsFor(admin.cookie, "&used=unused")).includes(members));
    assert.ok(!(await idsFor(viewer.cookie)).includes(members));
    assert.ok(!(await idsFor(viewer.cookie, "&used=unused")).includes(members));
    const viewed = await ok<MediaList>(
      await call(
        "GET",
        `/api/admin/media?${inFolder}&used=unused`,
        viewer.cookie,
      ),
    );
    assert.ok(!idsOf(viewed).includes(members));
    assert.ok((await idsFor(viewer.cookie)).includes(posted.id));

    // Replace everywhere and Empty the bin are the admin's too.
    const replaceWith = (id: string, other: string, cookie = admin.cookie) =>
      call("POST", `/api/admin/media/${id}/uses/replace`, cookie, {
        with: other,
      });
    for (const cookie of [viewer.cookie, member.cookie]) {
      assert.equal(
        (await replaceWith(cover.id, welcome.id, cookie)).status,
        403,
      );
      assert.equal(
        (await call("POST", "/api/admin/media/bin/empty", cookie)).status,
        403,
      );
      // The plan too: it names places a read-only account doesn't see.
      assert.equal(
        (
          await call(
            "GET",
            `/api/admin/media/${cover.id}/uses/replace?with=${welcome.id}`,
            cookie,
          )
        ).status,
        403,
      );
    }
    const planned = await ok<MediaReplacePlan>(
      await call(
        "GET",
        `/api/admin/media/${cover.id}/uses/replace?with=${welcome.id}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      planned.rewritten.map((usage) => usage.title),
      ["Selling well (course)"],
    );
    const swapped = await ok<MediaReplaceUsesResult>(
      await replaceWith(cover.id, welcome.id),
    );
    assert.equal(swapped.changed.length, 1);
    assert.deepEqual(swapped.left, []);
    assert.deepEqual(await usedOn(cover.id), []);
    assert.deepEqual(
      (await usedOn(welcome.id)).map((usage) => usage.type).sort(),
      ["course", "email"],
    );
    assert.equal((await replaceWith(cover.id, cover.id)).status, 400);
    // Empty the bin now: binned files go for good, stored files and all,
    // except one that's in use by then, which comes back and is reported.
    const comeback = await add("comeback.jpg");
    assert.deepEqual(
      (await ok<MediaBulkDeleteResult>(await bulkDelete([comeback.id])))
        .deleted,
      [comeback.id],
    );
    await db
      .update(schema.courses)
      .set({ cover: { src: comeback.url, alt: "" } })
      .where(eq(schema.courses.id, courseId));
    const binnedNow = idsOf(await list("binned=true"));
    assert.ok(binnedNow.includes(spare.id));
    // Asked until nothing is left, as the browser asks: a poster waits for
    // its video, which goes on the first request.
    let emptiedCount = 0;
    const cameBack: MediaBinEmptyResult["restored"] = [];
    for (let asks = 0; asks < 5; asks += 1) {
      const emptied = await ok<MediaBinEmptyResult>(
        await call("POST", "/api/admin/media/bin/empty", admin.cookie),
      );
      emptiedCount += emptied.purged;
      cameBack.push(...emptied.restored);
      assert.deepEqual(emptied.failed, []);
      if (!emptied.left) break;
      assert.ok(emptied.purged + emptied.restored.length > 0);
    }
    assert.deepEqual(
      cameBack.map((file) => [file.id, file.usedOn[0]?.title]),
      [[comeback.id, "Selling well (course)"]],
    );
    assert.ok(idsOf(await list("")).includes(comeback.id));
    assert.ok(emptiedCount >= binnedNow.length - 1);
    assert.equal((await list("binned=true")).total, 0);
    assert.equal((await stored()).has(spare.id), false);
    assert.equal((await call("GET", spare.url)).status, 404);

    // Both are in the audit log, saying which files.
    const log = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, admin.id))
      .orderBy(desc(schema.auditLog.createdAt));
    const deletes = log.filter((row) => row.action === "media.bulk_deleted");
    // A delete that binned nothing isn't recorded.
    assert.equal(deletes.length, 5);
    const first = deletes.at(-2)?.details as {
      deleted: { id: string; filename: string }[];
      kept: { id: string; filename: string }[];
    };
    assert.deepEqual(first.deleted.map((file) => file.filename).sort(), [
      "clip.jpg",
      "loose.jpg",
      "poster.jpg",
      "spare.jpg",
    ]);
    assert.equal(first.kept.length, 10);
    const restores = log.filter((row) => row.action === "media.bulk_restored");
    assert.deepEqual(
      restores.map((row) => (row.details as { files: string[] }).files.length),
      [2, 2],
    );
    assert.equal(
      log.find((row) => row.action === "media.uses_replaced")?.targetId,
      cover.id,
    );
    assert.ok(
      log.filter((row) => row.action === "media.bin_emptied").length >= 1,
    );
    const moves = log.filter((row) => row.action === "media.bulk_moved");
    assert.deepEqual(moves.at(-1)?.details, {
      folder: elsewhere,
      files: [onPage.id, cover.id],
    });
  } finally {
    await db
      .delete(schema.newsletterWelcomeEmails)
      .where(eq(schema.newsletterWelcomeEmails.id, welcomeId));
    await db
      .delete(schema.automationFlows)
      .where(eq(schema.automationFlows.id, flowId));
    await db
      .delete(schema.glossaryTerms)
      .where(eq(schema.glossaryTerms.id, termId));
    await db.delete(schema.topics).where(eq(schema.topics.id, topicId));
    await db
      .delete(schema.pageTemplates)
      .where(eq(schema.pageTemplates.id, templateId));
    await db
      .delete(schema.communityPosts)
      .where(eq(schema.communityPosts.id, postId));
    await db
      .delete(schema.communitySpaces)
      .where(eq(schema.communitySpaces.id, spaceId));
    await db.delete(schema.courses).where(eq(schema.courses.id, courseId));
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    if (assets.length)
      await db
        .delete(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, assets));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});

test("the bin: a file put to use while it's binned comes back, the docs must be readable, demo clips by key, the purge, and the queue of stored files", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "media-bulk-service-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: dir,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const folder = `Bulk service ${suffix}`;
  const pageIds = [1, 2, 3, 4].map(
    (n) => `page-media-bulk-service-${n}-${suffix}`,
  );
  const sendId = `send-media-bulk-service-${suffix}`;
  const topicId = `topic-media-bulk-service-${suffix}`;
  const editId = `edit-media-bulk-service-${suffix}`;
  const postId = `post-media-bulk-service-${suffix}`;
  const answerId = `answer-media-bulk-service-${suffix}`;
  const base = { storage: diskStorage(dir), secret: env.BETTER_AUTH_SECRET };
  const content = (id: string) => ({
    ROOT: { props: { src: `/media/${id}/original.jpg` } },
  });
  let made = 0;
  // Rows without stored files, three days old: old enough to delete.
  const rows = async (
    count: number,
    change: {
      posterId?: string;
      captionsId?: string;
      alternateId?: string;
      renditions?: { width: number; height: number; bytes: number }[];
    } = {},
  ) => {
    const values = Array.from({ length: count }, () => {
      made += 1;
      return {
        id: randomUUID().replaceAll("-", ""),
        kind: "image",
        filename: `file-${made}.jpg`,
        mime: "image/jpeg",
        bytes: 10,
        revision: "00000000",
        folder,
        createdAt: new Date(Date.now() - 3 * day + made * 1000),
        ...change,
      };
    });
    await db.insert(schema.mediaAssets).values(values);
    return values.map((value) => value.id);
  };
  const left = async (ids: string[]) =>
    (
      await db
        .select({ id: schema.mediaAssets.id })
        .from(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, ids))
    ).map((row) => row.id);
  const binnedOf = async (ids: string[]) =>
    (
      await db
        .select({ id: schema.mediaAssets.id })
        .from(schema.mediaAssets)
        .where(
          and(
            inArray(schema.mediaAssets.id, ids),
            isNotNull(schema.mediaAssets.deletedAt),
          ),
        )
    )
      .map((row) => row.id)
      .sort();
  const status = (code: number) => (error: unknown) =>
    (error as { status?: number }).status === code;
  const query = { folder, missingAlt: false, page: 1, pageSize: 200 };

  try {
    // Put on a page after the delete looked and while its files went to
    // the bin: it looks again, and that file comes straight back out.
    const [a, b, c] = (await rows(3)) as [string, string, string];
    let looks = 0;
    const racing = createMedia(db, {
      ...base,
      usageCacheMs: 0,
      afterBulkBin: async (ids) => {
        looks += 1;
        assert.deepEqual([...ids].sort(), [a, b, c].sort());
        assert.deepEqual(await binnedOf([a, b, c]), [a, b, c].sort());
        await db.insert(schema.pages).values({
          id: pageIds[0] as string,
          slug: `media-bulk-service-1-${suffix}`,
          title: "Launch",
          content: content(b),
        });
      },
    });
    const raced = await racing.removeMany([a, b, c]);
    assert.equal(looks, 1);
    assert.deepEqual(raced.deleted, [a, c]);
    assert.deepEqual(
      raced.kept.map((file) => [file.id, file.why, file.usedOn[0]?.title]),
      [[b, "used", "Launch"]],
    );
    assert.deepEqual((await left([a, b, c])).sort(), [a, b, c].sort());
    assert.deepEqual(await binnedOf([a, b, c]), [a, c].sort());

    // What the docs use can't be read: deletes and the Unused filter refuse
    // (503) rather than count the docs' files as unused. A plain list works.
    const [d, inDocs] = (await rows(2)) as [string, string];
    const blind = createMedia(db, {
      ...base,
      usageCacheMs: 0,
      docVideos: () => {
        throw new Error("The docs can't be read");
      },
    });
    await assert.rejects(blind.removeMany([d]), status(503));
    await assert.rejects(blind.remove(d), status(503));
    await assert.rejects(blind.checkMany([d]), status(503));
    await assert.rejects(blind.list({ ...query, used: "unused" }), status(503));
    await assert.rejects(
      blind.selection({ folder, missingAlt: false, used: "unused" }),
      status(503),
    );
    assert.deepEqual(await left([d]), [d]);
    assert.equal((await blind.list(query)).total, 3);
    // Readable, a doc's video is in use.
    const reading = createMedia(db, {
      ...base,
      usageCacheMs: 0,
      docVideos: () => [
        { slug: "media", title: "Media", path: "/docs/media", ids: [inDocs] },
      ],
    });
    const docs = await reading.removeMany([d, inDocs]);
    assert.deepEqual(docs.deleted, [d]);
    assert.deepEqual(
      docs.kept.map((file) => [file.id, file.usedOn[0]?.type]),
      [[inDocs, "doc"]],
    );

    // Well over 200 files in one request, a poster first and its video
    // last: both go, whatever the order.
    const [poster] = (await rows(1)) as [string];
    const many = await rows(450);
    const [video] = (await rows(1, { posterId: poster })) as [string];
    const all = [poster, ...many, video];
    const plain = createMedia(db, { ...base, usageCacheMs: 0 });
    assert.deepEqual(await plain.checkMany(all), {
      deletable: 452,
      inUse: 0,
      recent: 0,
      missing: 0,
    });
    const big = await plain.removeMany(all);
    assert.equal(big.deleted.length, 452);
    assert.deepEqual(big.kept, []);
    assert.equal((await binnedOf(all)).length, 452);

    // A poster that's also in a page's head code: its video hides nothing,
    // so the video goes and the poster stays, under the page's name.
    const [inHead] = (await rows(1)) as [string];
    const [clip] = (await rows(1, { posterId: inHead })) as [string];
    await db.insert(schema.pages).values({
      id: pageIds[2] as string,
      slug: `media-bulk-service-3-${suffix}`,
      title: "Head code",
      content: {},
      headCode: `<link rel="preload" as="image" href="/media/${inHead}/original.jpg">`,
    });
    assert.deepEqual(await plain.checkMany([clip, inHead]), {
      deletable: 1,
      inUse: 1,
      recent: 0,
      missing: 0,
    });
    const headed = await plain.removeMany([clip, inHead]);
    assert.deepEqual(headed.deleted, [clip]);
    assert.deepEqual(
      headed.kept.map((file) => [file.id, file.why, file.usedOn]),
      [
        [
          inHead,
          "used",
          [
            {
              type: "page",
              // A place of its own, beside the page.
              id: `${pageIds[2]}:code`,
              title: "Head code: custom code",
              path: `/media-bulk-service-3-${suffix}`,
              edit: `/admin/pages/${pageIds[2]}/edit`,
            },
          ],
        ],
      ],
    );

    // A bucket's public address, pasted into a page: the file's place in
    // storage names it, whatever the host.
    const [inBucket] = (await rows(1)) as [string];
    await db
      .update(schema.pages)
      .set({
        content: {
          ROOT: {
            props: {
              html: `<img src="https://cdn.example.com/${inBucket}/00000000/1280.webp">`,
            },
          },
        },
      })
      .where(eq(schema.pages.id, pageIds[2] as string));
    const bucket = await plain.removeMany([inBucket]);
    assert.deepEqual(bucket.deleted, []);
    assert.equal(bucket.kept[0]?.usedOn[0]?.title, "A page");
    assert.ok(
      !(await plain.list({ ...query, used: "unused" })).assets.some(
        (asset) => asset.id === inBucket,
      ),
    );

    // A newsletter still being sent renders from its own copy of the post;
    // one that has gone is history.
    const [inSend] = (await rows(1)) as [string];
    await db.insert(schema.newsletterSends).values({
      id: sendId,
      status: "paused",
      segment: {},
      content: { cover: { src: `/media/${inSend}/original.jpg` } },
    } as typeof schema.newsletterSends.$inferInsert);
    const sending = await plain.removeMany([inSend]);
    assert.deepEqual(
      sending.kept.map((file) => file.usedOn[0]?.title),
      ["A newsletter paused part-way"],
    );
    await db
      .update(schema.newsletterSends)
      .set({ status: "sent" })
      .where(eq(schema.newsletterSends.id, sendId));
    assert.deepEqual((await plain.removeMany([inSend])).deleted, [inSend]);

    // A demo clip is named by its feature's key, never by its file: on a
    // block ("demo": "key") and in Markdown (::video{demo="key"}). The clip
    // and its poster are in use either way.
    const keys = [`bulk${suffix}a`, `bulk${suffix}b`];
    const clips = keys.map((key) => demoClipId(key));
    const [still] = (await rows(1)) as [string];
    await db.insert(schema.mediaAssets).values(
      clips.map((id, at) => ({
        id,
        kind: "video",
        filename: `${keys[at]}.mp4`,
        mime: "video/mp4",
        bytes: 10,
        revision: "00000000",
        folder,
        createdAt: new Date(Date.now() - 3 * day),
        posterId: at === 0 ? still : null,
      })),
    );
    await db.insert(schema.pages).values({
      id: pageIds[3] as string,
      slug: `media-bulk-service-4-${suffix}`,
      title: "Features",
      content: { ROOT: { props: { demo: keys[0] } } },
    });
    await db.insert(schema.topics).values({
      id: topicId,
      slug: `media-bulk-service-${suffix}`,
      name: "Demos",
      description: `Watch it:\n\n::video{demo="${keys[1]}"}`,
    });
    assert.deepEqual(await plain.checkMany([...clips, still]), {
      deletable: 0,
      inUse: 3,
      recent: 0,
      missing: 0,
    });
    const demos = await plain.removeMany([...clips, still]);
    assert.deepEqual(demos.deleted, []);
    assert.deepEqual(
      demos.kept.map((file) => file.usedOn.map((usage) => usage.title)),
      [["A page"], ["Demos (topic)"], [`${keys[0]}.mp4 (its poster)`]],
    );
    const unusedNow = (await plain.list({ ...query, used: "unused" })).assets;
    for (const id of [...clips, still])
      assert.ok(!unusedNow.some((asset) => asset.id === id));
    // The single delete reads only what could name the file, demo keys
    // included.
    await assert.rejects(plain.remove(clips[1] as string), status(409));

    // The purge: 30 days in the bin and a file goes for good, unless it's
    // in use by then, when it comes back to the library instead. A file
    // binned more recently is left alone.
    const [old, usedSince, recent] = (await rows(3)) as [
      string,
      string,
      string,
    ];
    const binnedAt = (id: string, days: number) =>
      db
        .update(schema.mediaAssets)
        .set({ deletedAt: new Date(Date.now() - days * day) })
        .where(eq(schema.mediaAssets.id, id));
    await binnedAt(old, 31);
    await binnedAt(usedSince, 31);
    await binnedAt(recent, 5);
    await db
      .update(schema.pages)
      .set({ content: content(usedSince) })
      .where(eq(schema.pages.id, pageIds[0] as string));
    const emptied = await plain.purgeBin();
    assert.deepEqual(
      emptied.purged.map((file) => file.id),
      [old],
    );
    assert.deepEqual(
      emptied.restored.map((file) => [file.id, file.usedOn[0]?.title]),
      [[usedSince, "Launch"]],
    );
    assert.deepEqual(
      (await left([old, usedSince, recent])).sort(),
      [usedSince, recent].sort(),
    );
    assert.deepEqual(await binnedOf([old, usedSince, recent]), [recent]);
    // Nothing left that's due.
    assert.deepEqual(await plain.purgeBin(), {
      purged: [],
      restored: [],
      errors: [],
      left: 0,
      failed: null,
    });

    // A video in the bin still holds its poster. Binned together 31 days
    // ago: a video a page uses comes back with its poster; a video nothing
    // uses goes, and its poster waits for the run after.
    const [heldPoster, freePoster] = (await rows(2)) as [string, string];
    const [usedVideo] = (await rows(1, { posterId: heldPoster })) as [string];
    const [freeVideo] = (await rows(1, { posterId: freePoster })) as [string];
    for (const id of [heldPoster, freePoster, usedVideo, freeVideo])
      await binnedAt(id, 31);
    await db
      .update(schema.pages)
      .set({ content: content(usedVideo) })
      .where(eq(schema.pages.id, pageIds[0] as string));
    const firstRun = await plain.purgeBin();
    assert.deepEqual(
      firstRun.purged.map((file) => file.id),
      [freeVideo],
    );
    assert.deepEqual(
      firstRun.restored.map((file) => [file.id, file.with]),
      [[usedVideo, [heldPoster]]],
    );
    assert.deepEqual(
      (await left([heldPoster, freePoster, usedVideo, freeVideo])).sort(),
      [heldPoster, freePoster, usedVideo].sort(),
    );
    assert.deepEqual(await binnedOf([heldPoster, usedVideo, freePoster]), [
      freePoster,
    ]);
    assert.equal(
      (
        await db
          .select()
          .from(schema.mediaAssets)
          .where(eq(schema.mediaAssets.id, usedVideo))
      )[0]?.posterId,
      heldPoster,
    );
    assert.deepEqual(
      (await plain.purgeBin()).purged.map((file) => file.id),
      [freePoster],
    );

    // The same hold, straight away: a poster whose video is in the bin
    // can't be deleted on its own, binned or not, and Restore brings the
    // pair back whole.
    const [binnedPoster, libraryPoster] = (await rows(2)) as [string, string];
    const [pairVideo] = (await rows(1, { posterId: binnedPoster })) as [string];
    const [loneVideo] = (await rows(1, { posterId: libraryPoster })) as [
      string,
    ];
    assert.deepEqual(
      (await plain.removeMany([pairVideo, binnedPoster, loneVideo])).deleted,
      [pairVideo, binnedPoster, loneVideo],
    );
    await assert.rejects(plain.remove(binnedPoster), status(409));
    await assert.rejects(plain.remove(libraryPoster), status(409));
    assert.deepEqual(
      (await left([binnedPoster, libraryPoster])).sort(),
      [binnedPoster, libraryPoster].sort(),
    );
    // A poster in the library can follow its binned video to the bin.
    assert.deepEqual(await plain.checkMany([libraryPoster]), {
      deletable: 1,
      inUse: 0,
      recent: 0,
      missing: 0,
    });
    assert.deepEqual((await plain.restoreMany([pairVideo])).restored, [
      pairVideo,
      binnedPoster,
    ]);
    // Binned files aren't moved, or deleted one at a time.
    assert.deepEqual(await plain.moveMany([loneVideo], "Elsewhere"), {
      moved: [],
      missing: [loneVideo],
    });
    await assert.rejects(plain.remove(loneVideo), status(409));

    // The bulk re-check: a video put on a page while it and its poster
    // went to the bin comes back, and its poster with it.
    const [backPoster] = (await rows(1)) as [string];
    const [backVideo] = (await rows(1, { posterId: backPoster })) as [string];
    const together = await createMedia(db, {
      ...base,
      usageCacheMs: 0,
      afterBulkBin: async () => {
        await db
          .update(schema.pages)
          .set({ content: content(backVideo) })
          .where(eq(schema.pages.id, pageIds[0] as string));
      },
    }).removeMany([backPoster, backVideo]);
    assert.deepEqual(together.deleted, []);
    assert.deepEqual(await binnedOf([backPoster, backVideo]), []);

    // A video with all three companions (the other format links one way):
    // in use, it comes back with every one of them; unused, it goes first
    // and they follow on the next run.
    const fullSet = async () => {
      const [posterOf, captionsOf, webm] = (await rows(3)) as [
        string,
        string,
        string,
      ];
      const [video] = (await rows(1, {
        posterId: posterOf,
        captionsId: captionsOf,
        alternateId: webm,
      })) as [string];
      const all = [posterOf, captionsOf, webm, video];
      for (const id of all) await binnedAt(id, 31);
      return { video, companions: [posterOf, captionsOf, webm], all };
    };
    const inUseSet = await fullSet();
    const unusedSet = await fullSet();
    await db
      .update(schema.pages)
      .set({ content: content(inUseSet.video) })
      .where(eq(schema.pages.id, pageIds[0] as string));
    const setRun = await plain.purgeBin();
    assert.deepEqual(
      setRun.restored.map((file) => [file.id, [...file.with].sort()]),
      [[inUseSet.video, [...inUseSet.companions].sort()]],
    );
    assert.deepEqual(await binnedOf(inUseSet.all), []);
    assert.deepEqual(
      setRun.purged.map((file) => file.id),
      [unusedSet.video],
    );
    assert.deepEqual(
      (await left(unusedSet.all)).sort(),
      [...unusedSet.companions].sort(),
    );
    assert.deepEqual(
      (await plain.purgeBin()).purged.map((file) => file.id).sort(),
      [...unusedSet.companions].sort(),
    );

    // Two videos that are each other's other format hold each other. They
    // go as one, or come back as one.
    const mutual = async () => {
      const [mp4, webm] = (await rows(2)) as [string, string];
      for (const [id, other] of [
        [mp4, webm],
        [webm, mp4],
      ] as const)
        await db
          .update(schema.mediaAssets)
          .set({
            alternateId: other,
            deletedAt: new Date(Date.now() - 31 * day),
          })
          .where(eq(schema.mediaAssets.id, id));
      return [mp4, webm] as const;
    };
    const goes = await mutual();
    const stays = await mutual();
    await db
      .update(schema.pages)
      .set({ content: content(stays[1]) })
      .where(eq(schema.pages.id, pageIds[0] as string));
    const pairs = await plain.purgeBin();
    assert.deepEqual(
      pairs.purged.map((file) => file.id).sort(),
      [...goes].sort(),
    );
    assert.deepEqual(await left([...goes]), []);
    assert.deepEqual(await binnedOf([...stays]), []);
    assert.equal(pairs.restored.length, 1);
    assert.deepEqual(
      [pairs.restored[0]?.id, ...(pairs.restored[0]?.with ?? [])].sort(),
      [...stays].sort(),
    );

    // A file whose removal can't be recorded (the audit log refuses) is
    // still removed, said as that, and the run goes on to the next.
    const [bad, good] = (await rows(2)) as [string, string];
    await binnedAt(bad, 33);
    await binnedAt(good, 32);
    const skipped = await plain.purgeBin({
      onPurged: (file) => {
        if (file.id === bad) throw new Error("The audit log said no");
      },
    });
    assert.deepEqual(
      skipped.errors.map((error) => [error.id, error.message]),
      [[bad, "Done, but not recorded: The audit log said no"]],
    );
    assert.deepEqual(await left([bad]), []);
    assert.equal(skipped.failed, null);
    assert.deepEqual(await left([good]), []);

    // A file restored while the purge runs is left: the delete only takes
    // a row still binned before the cutoff.
    const [racer] = (await rows(1)) as [string];
    await binnedAt(racer, 31);
    const racingPurge = await createMedia(db, {
      ...base,
      usageCacheMs: 0,
      // The purge reads usage, and the docs with it, just before it deletes.
      docVideos: async () => {
        await db
          .update(schema.mediaAssets)
          .set({ deletedAt: null })
          .where(eq(schema.mediaAssets.id, racer));
        return [];
      },
    }).purgeBin();
    assert.deepEqual(racingPurge.purged, []);
    assert.deepEqual(await left([racer]), [racer]);
    assert.deepEqual(await binnedOf([racer]), []);

    // A usage read that fails part-way stops the run; what went before it
    // is already recorded.
    const [firstDue, secondDue] = (await rows(2)) as [string, string];
    await binnedAt(firstDue, 33);
    await binnedAt(secondDue, 32);
    let reads = 0;
    const recorded: string[] = [];
    const halted = await createMedia(db, {
      ...base,
      usageCacheMs: 0,
      docVideos: () => {
        reads += 1;
        if (reads > 1) throw new Error("The docs can't be read");
        return [];
      },
    }).purgeBin({ onPurged: (file) => void recorded.push(file.id) });
    assert.deepEqual(recorded, [firstDue]);
    assert.deepEqual(
      halted.purged.map((file) => file.id),
      [firstDue],
    );
    assert.ok(halted.failed);
    assert.deepEqual(await binnedOf([secondDue]), [secondDue]);
    await plain.purgeBin();

    const queued = async (id: string) =>
      (
        await db
          .select()
          .from(schema.mediaRemovals)
          .where(eq(schema.mediaRemovals.key, `${id}/00000000/original.jpg`))
      ).map((row) => row.attempts);
    assert.deepEqual(await queued(old), []);

    // A store that refuses: the row still goes, and its files wait in a
    // queue the sweep empties, a quarter of an hour on.
    const [z, alive] = (await rows(2)) as [string, string];
    let refusing = true;
    const asked: string[] = [];
    const storage = {
      ...base.storage,
      remove: async (keys: string[]) => {
        asked.push(...keys);
        if (refusing) throw new Error("The bucket said no");
        return base.storage.remove(keys);
      },
    };
    const flaky = createMedia(db, { ...base, storage, usageCacheMs: 0 });
    await flaky.remove(z);
    assert.deepEqual(await left([z]), []);
    assert.deepEqual(await queued(z), [1]);
    // A queued key whose file and revision have a row is live (a demo clip
    // published again gets the same ones): it's never removed.
    await db.insert(schema.mediaRemovals).values({
      key: `${alive}/00000000/original.jpg`,
      createdAt: new Date(Date.now() - day),
    });
    // Under a quarter of an hour old, a queued file is a delete in flight.
    refusing = false;
    asked.length = 0;
    await flaky.sweep();
    assert.deepEqual(await queued(z), [1]);
    assert.deepEqual(await queued(alive), []);
    assert.deepEqual(asked, []);
    await createMedia(db, {
      ...base,
      storage,
      now: () => new Date(Date.now() + 20 * 60 * 1000),
    }).sweep();
    assert.deepEqual(await queued(z), []);
    assert.deepEqual(asked, [`${z}/00000000/original.jpg`]);

    // Each key is looked at once more just before it goes: a file that
    // came back while the batch was being removed is left. (Eight go at a
    // time, so the ninth is reached after the first has gone.)
    const queue = Array.from({ length: 9 }, () =>
      randomUUID().replaceAll("-", ""),
    );
    await db.insert(schema.mediaRemovals).values(
      queue.map((id, at) => ({
        key: `${id}/00000000/original.jpg`,
        createdAt: new Date(Date.now() - day + at * 1000),
      })),
    );
    let revived: Promise<unknown> | null = null;
    const taken: string[] = [];
    const reviving = {
      ...base.storage,
      remove: async (keys: string[]) => {
        taken.push(...keys);
        // Before any of the first eight is done, the ninth's file is back.
        // (Run once: a query builder runs again each time it's awaited.)
        revived ??= (async () => {
          await db.insert(schema.mediaAssets).values({
            id: queue[8] as string,
            kind: "image",
            filename: "back.jpg",
            mime: "image/jpeg",
            bytes: 10,
            revision: "00000000",
            folder,
          });
        })();
        await revived;
        return base.storage.remove(keys);
      },
    };
    await createMedia(db, { ...base, storage: reviving }).sweep();
    for (const id of queue.slice(0, 8))
      assert.ok(taken.includes(`${id}/00000000/original.jpg`));
    assert.ok(!taken.includes(`${queue[8]}/00000000/original.jpg`));
    for (const id of queue) assert.deepEqual(await queued(id), []);

    // The least tried keys go first, so one the store keeps refusing
    // doesn't hold up the rest: of 501 queued, the one tried five times
    // is the one left for the next run.
    const many501 = Array.from({ length: 500 }, () =>
      randomUUID().replaceAll("-", ""),
    );
    const tried = randomUUID().replaceAll("-", "");
    await db.insert(schema.mediaRemovals).values([
      {
        key: `${tried}/00000000/original.jpg`,
        attempts: 5,
        createdAt: new Date(Date.now() - 2 * day),
      },
      ...many501.map((id) => ({
        key: `${id}/00000000/original.jpg`,
        createdAt: new Date(Date.now() - day),
      })),
    ]);
    await plain.sweep();
    assert.deepEqual(await queued(tried), [5]);
    assert.deepEqual(await queued(many501[0] as string), []);
    assert.deepEqual(await queued(many501[499] as string), []);
    await plain.sweep();
    assert.deepEqual(await queued(tried), []);

    // Replace everywhere: one file's uses given to another of the same
    // kind. A page's draft and published copy, a topic's Markdown and a
    // video's poster are rewritten; a newsletter being sent is left for the
    // admin, and named.
    const [was, now_] = (await rows(2)) as [string, string];
    const [playing] = (await rows(1, { posterId: was })) as [string];
    const replacePage = `page-media-bulk-service-replace-${suffix}`;
    pageIds.push(replacePage);
    await db.insert(schema.pages).values({
      id: replacePage,
      slug: `media-bulk-service-replace-${suffix}`,
      title: "Replace me",
      content: {
        ROOT: { props: { src: `/media/${was}/original.jpg?v=00000000` } },
      },
      published: {
        title: "Replace me",
        description: "",
        content: { ROOT: { props: { src: `/media/${was}/640.webp` } } },
      },
    });
    // In prose too, with the full stop that ends the sentence left alone.
    await db
      .update(schema.topics)
      .set({
        description: `![The team](/media/${was}/original.jpg) and more: see /media/${was}/original.jpg.`,
      })
      .where(eq(schema.topics.id, topicId));
    // By its place in a bucket, in a page's head code.
    await db
      .update(schema.pages)
      .set({
        headCode: `<link rel="preload" as="image" href="https://cdn.example.com/media/${was}/00000000/1280.webp">`,
      })
      .where(eq(schema.pages.id, replacePage));
    // Kept by id, as a podcast episode's audio: not rewritten, and said so.
    await db.insert(schema.newsletterPosts).values({
      id: postId,
      slug: `media-bulk-service-${suffix}`,
      title: "Episode one",
      episode: { audioId: was },
    } as typeof schema.newsletterPosts.$inferInsert);
    const pageBefore = (
      await db
        .select()
        .from(schema.pages)
        .where(eq(schema.pages.id, replacePage))
    )[0];
    await db
      .update(schema.newsletterSends)
      .set({
        status: "paused",
        content: { cover: { src: `/media/${was}/original.jpg` } },
      })
      .where(eq(schema.newsletterSends.id, sendId));
    const plan = await plain.replacePlan(was, now_);
    assert.deepEqual(
      plan.rewritten.map((usage) => usage.title).sort(),
      [
        "Demos (topic)",
        "Replace me",
        "file-" + (made - 0) + ".jpg (its poster)",
      ].sort(),
    );
    // The page is in both lists: its pictures change, and its head code
    // keeps the first file's place in the bucket, which a file without
    // sizes can't take (it's served from /media, not the bucket). What's
    // left is named for where it is.
    assert.deepEqual(plan.manual.map((usage) => usage.title).sort(), [
      "A newsletter paused part-way",
      "Episode one (episode)",
      "Replace me: custom code",
    ]);
    assert.deepEqual(plan.blocked, []);
    // Tried, and undone: nothing has changed yet.
    assert.deepEqual(
      (
        await db
          .select()
          .from(schema.pages)
          .where(eq(schema.pages.id, replacePage))
      )[0],
      pageBefore,
    );
    // The replace does exactly what the plan said, place for place.
    const replaced = await plain.replaceUses(was, now_);
    const places = (usages: { type: string; id: string }[]) =>
      usages.map((usage) => `${usage.type}:${usage.id}`).sort();
    assert.deepEqual(places(replaced.changed), places(plan.rewritten));
    assert.deepEqual(places(replaced.left), places(plan.manual));
    assert.equal(replaced.changed.length, 3);
    const [page] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, replacePage));
    const address = `/media/${now_}/original.jpg`;
    assert.deepEqual(page?.content, { ROOT: { props: { src: address } } });
    assert.equal(page?.headCode, pageBefore?.headCode);
    // It counts as saved, so an editor opened before it is refused its
    // save. This page was never published, so it has no published date
    // to move.
    assert.ok(
      (page?.updatedAt.getTime() ?? 0) > (pageBefore?.updatedAt.getTime() ?? 0),
    );
    assert.equal(page?.publishedAt, null);
    assert.deepEqual(
      (page?.published as { content: unknown } | undefined)?.content,
      { ROOT: { props: { src: address } } },
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.topics)
          .where(eq(schema.topics.id, topicId))
      )[0]?.description,
      `![The team](${address}) and more: see ${address}.`,
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.mediaAssets)
          .where(eq(schema.mediaAssets.id, playing))
      )[0]?.posterId,
      now_,
    );
    // The file it replaced is free once the send has gone and the episode
    // has another file.
    await db
      .update(schema.newsletterSends)
      .set({ status: "sent" })
      .where(eq(schema.newsletterSends.id, sendId));
    await db
      .delete(schema.newsletterPosts)
      .where(eq(schema.newsletterPosts.id, postId));
    // What only the head code names is nothing to change, and by hand:
    // the page by name, with its editor, in the plan and in Used on.
    const headOnly = await plain.replacePlan(was, now_);
    assert.deepEqual(headOnly.rewritten, []);
    assert.deepEqual(
      headOnly.manual.map((usage) => [usage.type, usage.title, usage.edit]),
      [["page", "Replace me: custom code", `/admin/pages/${replacePage}/edit`]],
    );
    assert.deepEqual(
      (await plain.get(was)).usedOn.map((usage) => usage.title),
      ["Replace me: custom code"],
    );
    await db
      .update(schema.pages)
      .set({ headCode: "" })
      .where(eq(schema.pages.id, replacePage));
    assert.deepEqual(await plain.replacePlan(was, now_), {
      rewritten: [],
      manual: [],
      blocked: [],
    });
    // Refused: itself, another kind, a file in the bin, and while an
    // agent's edit of a page that uses it waits for review.
    await assert.rejects(plain.replaceUses(now_, now_), status(400));
    await assert.rejects(
      plain.replaceUses(now_, clips[0] as string),
      status(409),
    );
    await assert.rejects(plain.replaceUses(now_, "0".repeat(32)), status(404));
    const [binnedTarget, privateTarget] = (await rows(2)) as [string, string];
    await binnedAt(binnedTarget, 1);
    await assert.rejects(plain.replaceUses(now_, binnedTarget), status(409));
    // A private file (a member's) can't take its place: pages would hold an
    // address that doesn't open.
    await db
      .update(schema.mediaAssets)
      .set({ visibility: "private" })
      .where(eq(schema.mediaAssets.id, privateTarget));
    await assert.rejects(plain.replaceUses(now_, privateTarget), status(409));
    await assert.rejects(plain.replacePlan(now_, privateTarget), status(409));
    // An agent's revision of an answer, kept on the answer, refuses it
    // like an agent's page edit: rewriting it would strand the revision.
    await db.insert(schema.answers).values({
      id: answerId,
      slug: `media-bulk-service-${suffix}`,
      question: "What changed?",
      agentRevision: { body: `![](${address})` },
    } as typeof schema.answers.$inferInsert);
    const revised = await plain.replacePlan(now_, was);
    assert.deepEqual(revised.rewritten, []);
    assert.equal(revised.blocked.length, 1);
    await assert.rejects(plain.replaceUses(now_, was), status(409));
    await db.delete(schema.answers).where(eq(schema.answers.id, answerId));
    await db.insert(schema.pageEdits).values({
      id: editId,
      pageId: replacePage,
      status: "pending",
      note: "Swap the picture",
      fields: [
        {
          key: "src",
          sectionId: "ROOT",
          sectionLabel: "Page",
          label: "Image",
          before: address,
          text: address,
          status: "pending",
        },
      ],
      baseUpdatedAt: new Date(),
    } as typeof schema.pageEdits.$inferInsert);
    const waiting = await plain.replacePlan(now_, was);
    assert.equal(waiting.blocked.length, 1);
    await assert.rejects(plain.replaceUses(now_, was), status(409));
    assert.deepEqual(
      (
        await db
          .select()
          .from(schema.pages)
          .where(eq(schema.pages.id, replacePage))
      )[0]?.content,
      { ROOT: { props: { src: address } } },
    );
    await db.delete(schema.pageEdits).where(eq(schema.pageEdits.id, editId));

    // A size stays that size, and a place in the bucket becomes the other
    // file's, when the other file has sizes. A file name the bucket never
    // holds is left alone, so the place is in both lists: changed, and
    // still to change by hand.
    const [first] = (await rows(1)) as [string];
    const [sizedTo] = (await rows(1, {
      renditions: [
        { width: 640, height: 480, bytes: 10 },
        { width: 1280, height: 960, bytes: 20 },
      ],
    })) as [string];
    const actorId = `user-media-bulk-service-${suffix}`;
    await db.insert(schema.user).values({
      id: actorId,
      name: "Replacer",
      email: `replacer-${suffix}@example.com`,
    } as typeof schema.user.$inferInsert);
    const partPage = `page-media-bulk-service-part-${suffix}`;
    const loosePage = `page-media-bulk-service-loose-${suffix}`;
    const wordsPage = `page-media-bulk-service-words-${suffix}`;
    pageIds.push(partPage, loosePage, wordsPage);
    const loose = `<!-- ${first}/00000000/notes.txt -->`;
    await db.insert(schema.pages).values([
      {
        id: partPage,
        slug: `media-bulk-service-part-${suffix}`,
        title: "In part",
        content: {
          ROOT: {
            props: {
              src: `/media/${first}/640.webp?v=00000000`,
              big: `/media/${first}/original.jpg`,
            },
          },
        },
        headCode: `<link href="https://cdn.example.com/media/${first}/00000000/1280.webp">${loose}`,
      },
      // Named only in a way that isn't written: the row isn't touched.
      {
        id: loosePage,
        slug: `media-bulk-service-loose-${suffix}`,
        title: "Loose",
        content: { ROOT: { props: {} } },
        headCode: loose,
      },
      // Left in a column nothing names (its description): still the page.
      {
        id: wordsPage,
        slug: `media-bulk-service-words-${suffix}`,
        title: "In words",
        description: `See ${first}/00000000/notes.txt`,
        content: { ROOT: { props: { src: `/media/${first}/original.jpg` } } },
      },
    ]);
    const inPart = await plain.replacePlan(first, sizedTo);
    // The page's head code is a place of its own: its bucket address
    // changes and its comment doesn't, so it's in both lists too.
    assert.deepEqual(inPart.rewritten.map((usage) => usage.title).sort(), [
      "In part",
      "In part: custom code",
      "In words",
    ]);
    assert.deepEqual(inPart.manual.map((usage) => usage.title).sort(), [
      "In part: custom code",
      "In words",
      "Loose: custom code",
    ]);
    const sizedResult = await plain.replaceUses(first, sizedTo, actorId);
    assert.deepEqual(places(sizedResult.changed), places(inPart.rewritten));
    assert.deepEqual(places(sizedResult.left), places(inPart.manual));
    const pagesNow = await db
      .select()
      .from(schema.pages)
      .where(inArray(schema.pages.id, [partPage, loosePage]));
    const part = pagesNow.find((row) => row.id === partPage);
    assert.deepEqual(part?.content, {
      ROOT: {
        props: {
          src: `/media/${sizedTo}/640.webp`,
          big: `/media/${sizedTo}/original.jpg`,
        },
      },
    });
    assert.equal(
      part?.headCode,
      `<link href="https://cdn.example.com/media/${sizedTo}/00000000/1280.webp">${loose}`,
    );
    // Who changed it is kept on the rows that changed, and only those.
    assert.equal(part?.updatedBy, actorId);
    assert.equal(pagesNow.find((row) => row.id === loosePage)?.updatedBy, null);
    await db
      .delete(schema.pages)
      .where(inArray(schema.pages.id, [partPage, loosePage, wordsPage]));
    await db.delete(schema.user).where(eq(schema.user.id, actorId));
    assert.deepEqual(
      queuedQueries,
      [],
      "a transaction's queries go one at a time",
    );

    // Empty the bin now: the same check as the purge, whatever a file's
    // age. One in use comes back; the rest go for good.
    // (What this test binned so far is cleared first: it empties the
    // oldest hundred.)
    await db
      .delete(schema.mediaAssets)
      .where(
        and(
          eq(schema.mediaAssets.folder, folder),
          isNotNull(schema.mediaAssets.deletedAt),
        ),
      );
    const [emptied1, keptBack] = (await rows(2)) as [string, string];
    await binnedAt(emptied1, 0);
    await binnedAt(keptBack, 0);
    await db
      .update(schema.pages)
      .set({ content: content(keptBack) })
      .where(eq(schema.pages.id, pageIds[0] as string));
    const cleared = await plain.emptyBin(100);
    assert.ok(cleared.purged.some((file) => file.id === emptied1));
    assert.deepEqual(
      cleared.restored.map((file) => [file.id, file.usedOn[0]?.title]),
      [[keptBack, "Launch"]],
    );
    assert.equal(cleared.left, 0);
    assert.deepEqual(await left([emptied1, keptBack]), [keptBack]);
    assert.deepEqual(await binnedOf([keptBack]), []);

    // Out of time, the run stops and says what's left for the next one.
    const slow = await rows(3);
    for (const id of slow) await binnedAt(id, 0);
    const short = await plain.purgeBin({
      limit: 100,
      all: true,
      budgetMs: 25,
      onPurged: () => new Promise((resolve) => setTimeout(resolve, 60)),
    });
    assert.ok(short.purged.length < 3, "stopped before the last");
    assert.equal(short.left, 3 - short.purged.length);
    assert.equal((await binnedOf(slow)).length, short.left);
    assert.equal((await plain.emptyBin(100)).left, 0);
    assert.deepEqual(await left(slow), []);

    // A list whose reading is old waits a moment for a new one, so its
    // marks are right the first time.
    const [f] = (await rows(1)) as [string];
    const marksOf = (media: ReturnType<typeof createMedia>) => async () => {
      const page = await media.list(query);
      return [
        page.assets.find((asset) => asset.id === f)?.usedOn.length,
        page.usageBehind ?? false,
      ];
    };
    const patient = createMedia(db, { ...base, usageCacheMs: 1 });
    assert.deepEqual(await marksOf(patient)(), [0, false]);
    // Given no time to wait, it shows the reading it has, says the marks
    // are behind, and reads again behind the answer.
    const hurried = createMedia(db, {
      ...base,
      usageCacheMs: 1,
      usageWaitMs: 0,
    });
    assert.deepEqual(await marksOf(hurried)(), [0, false]);
    await db
      .update(schema.pages)
      .set({ content: content(f) })
      .where(eq(schema.pages.id, pageIds[2] as string));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(await marksOf(patient)(), [1, false]);
    assert.deepEqual(await marksOf(hurried)(), [0, true]);
    for (
      let tries = 0;
      tries < 50 && (await marksOf(hurried)())[0] === 0;
      tries += 1
    )
      await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await marksOf(hurried)())[0], 1, "read again behind it");

    // Lists and the Unused filter share one reading of what's used for a
    // while; a delete never does.
    const [e] = (await rows(1)) as [string];
    const keeping = createMedia(db, { ...base, usageCacheMs: 60_000 });
    const unused = async () =>
      (await keeping.list({ ...query, used: "unused" })).assets.map(
        (asset) => asset.id,
      );
    assert.ok((await unused()).includes(e));
    await db.insert(schema.pages).values({
      id: pageIds[1] as string,
      slug: `media-bulk-service-2-${suffix}`,
      title: "Pricing",
      content: content(e),
    });
    assert.ok((await unused()).includes(e), "the kept reading is behind");
    const late = await keeping.removeMany([e]);
    assert.deepEqual(late.deleted, []);
    assert.equal(late.kept[0]?.usedOn[0]?.title, "Pricing");
    assert.ok(
      !(await plain.list({ ...query, used: "unused" })).assets.some(
        (asset) => asset.id === e,
      ),
    );

    // A reading under way when something changes what's used isn't kept:
    // it began before the change, so the next look reads again.
    const [g] = (await rows(1)) as [string];
    let release = () => {};
    let held = false;
    const behind = createMedia(db, {
      ...base,
      usageCacheMs: 60_000,
      usageWaitMs: 5_000,
      // The docs hold the first reading open; the tables are read by then.
      docVideos: async () => {
        if (!held) {
          held = true;
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
        return [];
      },
    });
    const unusedIn = async (media: ReturnType<typeof createMedia>) =>
      (await media.list({ ...query, used: "unused" })).assets.map(
        (asset) => asset.id,
      );
    const early = unusedIn(behind);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await db
      .update(schema.pages)
      .set({ content: content(g) })
      .where(eq(schema.pages.id, pageIds[3] as string));
    // A write through the library drops what's kept.
    await behind.restoreMany([g]);
    release();
    assert.ok((await early).includes(g), "read before the page used it");
    assert.ok(!(await unusedIn(behind)).includes(g), "and not kept");
  } finally {
    await db.delete(schema.pageEdits).where(eq(schema.pageEdits.id, editId));
    await db.delete(schema.answers).where(eq(schema.answers.id, answerId));
    await db
      .delete(schema.newsletterPosts)
      .where(eq(schema.newsletterPosts.id, postId));
    await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    await db
      .delete(schema.newsletterSends)
      .where(eq(schema.newsletterSends.id, sendId));
    await db.delete(schema.topics).where(eq(schema.topics.id, topicId));
    await db
      .delete(schema.mediaRemovals)
      .where(like(schema.mediaRemovals.key, "%/00000000/original.jpg"));
    await db
      .delete(schema.mediaAssets)
      .where(eq(schema.mediaAssets.folder, folder));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});
