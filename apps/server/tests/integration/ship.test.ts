import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  PageContent,
  ReviewBoard,
  ShipChangeSet,
  ShipPublishResult,
  SiteComponent,
  SiteStyles,
  SiteStylesState,
} from "@repo/contracts";
import { and, createDatabase, desc, eq, inArray, schema } from "@repo/db";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Ship (PRD 112, part A), against a database: the change set is what's
// changed since the last ship; a review board keeps private screenshots
// and an approval covers one version only, while every draft still
// matches; Publish goes through each part's own publish (versions,
// schedules, audit). The read-only demo viewer can look, with people
// masked, and can't create, decide or publish; members and signed-out
// callers are refused everywhere.

const png = (width: number, height: number, background = "#3366cc") =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();

test("ship: change sets, review boards with private screenshots, approval per version, and Publish through each part's own", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "ship-media-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: mediaDir,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const ip = testIp();
  const users: string[] = [];
  const pageIds: string[] = [];
  const componentIds: string[] = [];
  const boardIds: string[] = [];
  const threadIds: string[] = [];
  // The site's one styles row: put back as it was.
  const [stylesBefore] = await db.select().from(schema.siteStyles);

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
        [CLIENT_IP_HEADER]: ip,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  /** One change's screenshots, as the board's view sends them. */
  async function upload(
    boardId: string,
    index: number,
    version: number,
    shots: { side: "before" | "after"; width: 390 | 768 | 1280 }[],
    cookie?: string,
  ) {
    const form = new FormData();
    form.set("shots", JSON.stringify(shots));
    for (const shot of shots)
      form.append(
        "shot",
        new Blob([new Uint8Array(await png(shot.width, 300))], {
          type: "image/png",
        }),
        "shot.png",
      );
    return app.request(
      `/api/admin/design/boards/${boardId}/changes/${index}/shots?version=${version}`,
      {
        method: "POST",
        headers: {
          origin: env.APP_ORIGIN,
          [CLIENT_IP_HEADER]: ip,
          ...(cookie ? { cookie } : {}),
        },
        body: form,
      },
    );
  }
  async function signup(name: string, role?: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name.toLowerCase().replaceAll(" ", "-")}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    if (role) {
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    }
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  async function ok<T = unknown>(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }
  async function audits(action: string, targetId: string) {
    return db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, action),
          eq(schema.auditLog.targetId, targetId),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt));
  }
  const storedFiles = async () =>
    (
      await readdir(join(mediaDir, "design"), { recursive: true }).catch(
        () => [],
      )
    ).filter((name) => String(name).endsWith(".webp"));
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
  const card = (title: string) => ({
    ROOT: node("Page", {}, null, ["card"]),
    card: node("Stack", {}, "ROOT", ["title"]),
    title: node("Text", { text: title, tag: "h3" }, "card"),
  });
  const pageContent = (text: string) => ({
    ROOT: node("Page", {}, null, ["hello"]),
    hello: node("Text", { text, tag: "p" }, "ROOT"),
  });

  try {
    const admin = await signup("Ship Admin", "admin");
    const viewer = await signup("Ship Viewer", "viewer");
    const member = await signup("Ship Member");
    const anyBoard = "0".repeat(32);

    // Signed out and members are refused everywhere; the viewer may read
    // but not create, decide, take screenshots or publish.
    const reads = [
      "/api/admin/design/ship/changes",
      "/api/admin/design/boards",
      `/api/admin/design/boards/${anyBoard}`,
      `/api/admin/design/boards/${anyBoard}/shots/0-after-390.webp`,
    ];
    for (const path of reads) {
      assert.equal((await call("GET", path)).status, 401, path);
      assert.equal((await call("GET", path, member.cookie)).status, 403, path);
    }
    const writes: [string, string, unknown][] = [
      [
        "POST",
        "/api/admin/design/boards",
        { title: "No", changes: ["styles"] },
      ],
      ["PATCH", `/api/admin/design/boards/${anyBoard}`, {}],
      ["POST", `/api/admin/design/boards/${anyBoard}/approve`, { version: 1 }],
      [
        "POST",
        `/api/admin/design/boards/${anyBoard}/request-changes`,
        { version: 1, comment: "No" },
      ],
      ["POST", "/api/admin/design/ship/publish", { changes: ["styles"] }],
    ];
    for (const [method, path, body] of writes) {
      assert.equal((await call(method, path, undefined, body)).status, 401);
      for (const who of [member, viewer])
        assert.equal(
          (await call(method, path, who.cookie, body)).status,
          403,
          `${method} ${path}`,
        );
    }
    for (const who of [member, viewer])
      assert.equal(
        (
          await upload(
            anyBoard,
            0,
            1,
            [{ side: "after", width: 390 }],
            who.cookie,
          )
        ).status,
        403,
      );

    // A component, published, then its draft changed (as Apply leaves it).
    const component = await ok<SiteComponent>(
      await call("POST", "/api/admin/components", admin.cookie, {
        name: `Ship card ${suffix}`,
        tree: card("Starter"),
      }),
      201,
    );
    componentIds.push(component.id);
    await ok(
      await call(
        "POST",
        `/api/admin/components/${component.id}/publish`,
        admin.cookie,
      ),
    );
    await ok(
      await call(
        "PATCH",
        `/api/admin/components/${component.id}`,
        admin.cookie,
        { tree: card("Starter, now cheaper") },
      ),
    );
    // Its live side for the review board's before: the published main.
    const liveSide = await ok<{ kind: string; page: { content: PageContent } }>(
      await call(
        "GET",
        `/api/admin/compare/components/${component.id}/live`,
        admin.cookie,
      ),
    );
    assert.equal(liveSide.kind, "live");
    assert.ok(
      JSON.stringify(liveSide.page.content).includes('"Starter"'),
      "the live side draws the published main",
    );
    assert.ok(!JSON.stringify(liveSide.page.content).includes("cheaper"));

    // A published page with a new draft, and a page never published.
    const slug = `ship-${suffix}`;
    const page = await ok<{ id: string }>(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Ship page",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: pageContent("Hello"),
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: pageContent("Hello, again"),
      }),
    );
    const fresh = await ok<{ id: string }>(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Ship fresh",
        slug: `ship-fresh-${suffix}`,
      }),
      201,
    );
    pageIds.push(fresh.id);

    // A note on the component, resolved: it rides along.
    const threadId = `ship-note-${suffix}`;
    threadIds.push(threadId);
    await db.insert(schema.pageCommentThreads).values({
      id: threadId,
      component: `component:${component.id}`,
      pin: {
        state: null,
        width: 1280,
        theme: "light",
        element: { name: "Text", path: "0.0" },
        view: "workshop",
        name: component.name,
      },
      x: 0.5,
      y: 0.5,
      pageX: 10,
      pageY: 10,
      breakpoint: "desktop",
      resolvedAt: new Date(),
      resolvedBy: admin.id,
    });
    await db.insert(schema.pageComments).values({
      id: `${threadId}-1`,
      threadId,
      authorId: admin.id,
      body: `Make the price bigger <@${viewer.id}>`,
    });

    const set = await ok<ShipChangeSet>(
      await call("GET", "/api/admin/design/ship/changes", admin.cookie),
    );
    const byRef = new Map(set.content.map((each) => [each.ref, each]));
    const componentChange = byRef.get(`component:${component.id}`);
    assert.equal(componentChange?.live, true);
    assert.equal(componentChange?.label, component.name);
    const pageChange = byRef.get(`page:${page.id}`);
    assert.equal(pageChange?.live, true);
    assert.equal(pageChange?.detail, `/${slug}`);
    assert.equal(byRef.get(`page:${fresh.id}`)?.live, false);
    // Components come before pages, the order they publish in.
    assert.ok(
      set.content.findIndex((each) => each.ref === componentChange?.ref) <
        set.content.findIndex((each) => each.ref === pageChange?.ref),
    );
    const note = set.notes.find((each) => each.id === threadId);
    assert.equal(note?.text, "Make the price bigger @someone");
    assert.equal(note?.part, "Text");
    assert.match(note?.path ?? "", /panel=notes/);
    // The viewer sees the change set with the note's words hidden.
    const viewerSet = await ok<ShipChangeSet>(
      await call("GET", "/api/admin/design/ship/changes", viewer.cookie),
    );
    assert.equal(
      viewerSet.notes.find((each) => each.id === threadId)?.text,
      hiddenInDemo,
    );

    // Submit for review: version 1, in review, the component first.
    const created = await ok<ReviewBoard>(
      await call("POST", "/api/admin/design/boards", admin.cookie, {
        title: "Cheaper starter",
        brief: "The starter card's price, and the page that shows it.",
        changes: [`page:${page.id}`, `component:${component.id}`],
      }),
      201,
    );
    boardIds.push(created.id);
    assert.equal(created.version, 1);
    assert.equal(created.state, "in_review");
    assert.deepEqual(
      created.changes.map((each) => each.ref),
      [`component:${component.id}`, `page:${page.id}`],
    );
    assert.ok(created.changes.every((each) => each.status === "same"));
    assert.ok(created.notes.some((each) => each.id === threadId));
    assert.equal(created.createdBy?.name, "Ship Admin");
    const [createdEntry] = await audits("review_board.created", created.id);
    assert.equal(createdEntry?.actorId, admin.id);
    assert.equal(createdEntry?.targetLabel, "Cheaper starter");
    assert.ok(
      !JSON.stringify(createdEntry?.details).includes("price, and the page"),
      "the brief isn't copied into the audit log",
    );
    // A change with nothing to publish can't go on a board.
    assert.equal(
      (
        await call("POST", "/api/admin/design/boards", admin.cookie, {
          title: "Nothing",
          changes: [`page:does-not-exist-${suffix}`],
        })
      ).status,
      409,
    );

    // Screenshots: kept privately as WebP, read only through the admin API.
    const shot = await ok<ReviewBoard>(
      await upload(
        created.id,
        0,
        1,
        [
          { side: "before", width: 390 },
          { side: "after", width: 390 },
          { side: "after", width: 1280 },
        ],
        admin.cookie,
      ),
    );
    assert.deepEqual(
      shot.changes[0]?.shots.map((each) => `${each.side}-${each.width}`),
      ["before-390", "after-390", "after-1280"],
    );
    assert.equal((await storedFiles()).length, 3);
    const url = shot.changes[0]?.shots[1]?.url ?? "";
    assert.match(
      url,
      new RegExp(
        `^/api/admin/design/boards/${created.id}/shots/0-after-390\\.webp\\?v=[0-9a-f]{8}$`,
      ),
    );
    for (const who of [admin, viewer]) {
      const file = await call("GET", url, who.cookie);
      assert.equal(file.status, 200);
      assert.equal(file.headers.get("content-type"), "image/webp");
      assert.equal(file.headers.get("cache-control"), "private, no-store");
      assert.equal(file.headers.get("x-content-type-options"), "nosniff");
      await file.arrayBuffer();
    }
    assert.equal((await call("GET", url)).status, 401);
    assert.equal((await call("GET", url, member.cookie)).status, 403);
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/design/boards/${created.id}/shots/..%2F..%2Fsecret`,
          admin.cookie,
        )
      ).status,
      404,
    );
    // The same side and width again replaces the one before, at a new
    // address.
    const retaken = await ok<ReviewBoard>(
      await upload(
        created.id,
        0,
        1,
        [{ side: "after", width: 390 }],
        admin.cookie,
      ),
    );
    assert.equal((await storedFiles()).length, 3);
    assert.notEqual(retaken.changes[0]?.shots[1]?.url, url);
    // A version the board isn't at, or a before for what was never live.
    assert.equal(
      (
        await upload(
          created.id,
          0,
          2,
          [{ side: "after", width: 390 }],
          admin.cookie,
        )
      ).status,
      409,
    );
    const freshBoard = await ok<ReviewBoard>(
      await call("POST", "/api/admin/design/boards", admin.cookie, {
        title: "Fresh page",
        changes: [`page:${fresh.id}`],
      }),
      201,
    );
    boardIds.push(freshBoard.id);
    assert.equal(
      (
        await upload(
          freshBoard.id,
          0,
          1,
          [{ side: "before", width: 390 }],
          admin.cookie,
        )
      ).status,
      400,
    );
    const [shotsEntry] = await audits(
      "review_board.screenshots_added",
      created.id,
    );
    assert.deepEqual(shotsEntry?.details, {
      version: 1,
      change: `component:${component.id}`,
      shots: ["after-390"],
    });

    // Approve version 1, as the viewer sees it: initials, words hidden.
    const approved = await ok<ReviewBoard>(
      await call(
        "POST",
        `/api/admin/design/boards/${created.id}/approve`,
        admin.cookie,
        { version: 1, comment: "Looks right to me" },
      ),
    );
    assert.equal(approved.state, "approved");
    assert.equal(approved.decisions[0]?.by?.name, "Ship Admin");
    assert.equal(approved.decisions[0]?.comment, "Looks right to me");
    const seen = await ok<ReviewBoard>(
      await call(
        "GET",
        `/api/admin/design/boards/${created.id}`,
        viewer.cookie,
      ),
    );
    assert.equal(seen.state, "approved");
    assert.equal(seen.createdBy?.name, "S. A.");
    assert.equal(seen.decisions[0]?.by?.name, "S. A.");
    assert.equal(seen.decisions[0]?.comment, hiddenInDemo);
    assert.equal(
      seen.notes.find((each) => each.id === threadId)?.text,
      hiddenInDemo,
    );
    assert.equal(seen.brief, created.brief);
    const viewerList = await ok<{ boards: ReviewBoard[] }>(
      await call("GET", "/api/admin/design/boards", viewer.cookie),
    );
    assert.equal(
      viewerList.boards.find((each) => each.id === created.id)?.createdBy?.name,
      "S. A.",
    );
    assert.equal((await audits("review_board.approved", created.id)).length, 1);

    // The page's draft moves: Changed since approval, and it can't be
    // approved again until a new version shows the draft as it is.
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: pageContent("Hello, a third time"),
      }),
    );
    const moved = await ok<ReviewBoard>(
      await call("GET", `/api/admin/design/boards/${created.id}`, admin.cookie),
    );
    assert.equal(moved.state, "changed");
    assert.equal(moved.changes[1]?.status, "changed");
    assert.equal(moved.changes[0]?.status, "same");
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/design/boards/${created.id}/approve`,
          admin.cookie,
          { version: 1 },
        )
      ).status,
      409,
    );

    // Version 2 with the drafts as they are now: the approval of version 1
    // doesn't carry over; the component's screenshots (same draft) stay.
    const second = await ok<ReviewBoard>(
      await call(
        "PATCH",
        `/api/admin/design/boards/${created.id}`,
        admin.cookie,
        {},
      ),
    );
    assert.equal(second.version, 2);
    assert.equal(second.state, "changed");
    assert.ok(second.changes.every((each) => each.status === "same"));
    assert.equal(second.changes[0]?.shots.length, 3);
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/design/boards/${created.id}/approve`,
          admin.cookie,
          { version: 1 },
        )
      ).status,
      409,
      "an approval names the version it's for",
    );
    const approvedTwo = await ok<ReviewBoard>(
      await call(
        "POST",
        `/api/admin/design/boards/${created.id}/approve`,
        admin.cookie,
        { version: 2 },
      ),
    );
    assert.equal(approvedTwo.state, "approved");

    // A new brief is a new version too: approval needed again.
    const third = await ok<ReviewBoard>(
      await call(
        "PATCH",
        `/api/admin/design/boards/${created.id}`,
        admin.cookie,
        { brief: "Now with the third hello." },
      ),
    );
    assert.equal(third.version, 3);
    assert.equal(third.state, "changed");
    assert.equal(third.brief, "Now with the third hello.");

    // Request changes says what should change.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/design/boards/${created.id}/request-changes`,
          admin.cookie,
          { version: 3, comment: " " },
        )
      ).status,
      400,
    );
    const requested = await ok<ReviewBoard>(
      await call(
        "POST",
        `/api/admin/design/boards/${created.id}/request-changes`,
        admin.cookie,
        { version: 3, comment: "Bigger price, please" },
      ),
    );
    assert.equal(requested.state, "changes_requested");
    assert.equal(
      (await audits("review_board.changes_requested", created.id)).length,
      1,
    );
    assert.equal(
      (
        await ok<ReviewBoard>(
          await call(
            "POST",
            `/api/admin/design/boards/${created.id}/approve`,
            admin.cookie,
            { version: 3 },
          ),
        )
      ).state,
      "approved",
    );

    // The list shows boards by their screenshots.
    const list = await ok<{
      boards: { id: string; state: string; covers: string[] }[];
    }>(await call("GET", "/api/admin/design/boards", admin.cookie));
    const listed = list.boards.find((each) => each.id === created.id);
    assert.equal(listed?.state, "approved");
    assert.equal(listed?.covers.length, 1);
    assert.ok(
      listed?.covers[0]?.startsWith(
        `/api/admin/design/boards/${created.id}/shots/0-after-1280.webp?v=`,
      ),
    );

    // A scheduled publish of the page, which publishing now replaces.
    await ok(
      await call("PUT", `/api/admin/pages/${page.id}/schedule`, admin.cookie, {
        action: "publish",
        at: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    );
    const versionsBefore = await db
      .select({ id: schema.pageVersions.id })
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, page.id));

    // Publish the board through each part's own publish, at the version
    // the publisher looked at.
    assert.equal(
      (
        await call("POST", "/api/admin/design/ship/publish", admin.cookie, {
          board: created.id,
          version: 2,
        })
      ).status,
      409,
      "a publish names the version it's for",
    );
    const published = await ok<ShipPublishResult>(
      await call("POST", "/api/admin/design/ship/publish", admin.cookie, {
        board: created.id,
        version: 3,
      }),
    );
    assert.equal(published.board.state, "published");
    assert.deepEqual(published.skipped, []);
    assert.deepEqual(published.board.published?.done, [
      `component:${component.id}`,
      `page:${page.id}`,
    ]);
    assert.equal(published.board.published?.by?.name, "Ship Admin");
    const live = await ok<{ page: { content: PageContent } }>(
      await call("GET", `/api/pages?path=/${slug}`),
    );
    assert.equal(live.page.content.hello?.props.text, "Hello, a third time");
    const versionsAfter = await db
      .select({ id: schema.pageVersions.id })
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, page.id));
    assert.equal(versionsAfter.length, versionsBefore.length + 1);
    const schedules = await db
      .select()
      .from(schema.pageSchedules)
      .where(eq(schema.pageSchedules.pageId, page.id));
    assert.equal(schedules.length, 0, "the scheduled publish is replaced");
    const componentRow = await ok<SiteComponent>(
      await call("GET", `/api/admin/components/${component.id}`, admin.cookie),
    );
    assert.equal(componentRow.hasUnpublishedChanges, false);
    const [shipEntry] = await audits("review_board.published", created.id);
    assert.ok(shipEntry);
    assert.deepEqual((shipEntry.details as { published: string[] }).published, [
      `component:${component.id}`,
      `page:${page.id}`,
    ]);
    assert.equal(
      (shipEntry.details as { schedulesCleared: unknown[] }).schedulesCleared
        .length,
      1,
    );
    const [pageEntry] = await audits("page.published", page.id);
    assert.deepEqual(pageEntry?.details, { fromBoard: created.id });
    const [componentEntry] = await audits("component.published", component.id);
    assert.deepEqual(componentEntry?.details, { fromBoard: created.id });

    // Once published, a board takes nothing more.
    for (const [method, path, body] of [
      [
        "POST",
        "/api/admin/design/ship/publish",
        { board: created.id, version: 3 },
      ],
      ["PATCH", `/api/admin/design/boards/${created.id}`, {}],
      [
        "POST",
        `/api/admin/design/boards/${created.id}/approve`,
        { version: 3 },
      ],
    ] as const)
      assert.equal(
        (await call(method, path, admin.cookie, body)).status,
        409,
        `${method} ${path}`,
      );
    // Published since: the fresh page's board shows its own change still
    // waiting, and the note now counts as shipped.
    const after = await ok<ShipChangeSet>(
      await call("GET", "/api/admin/design/ship/changes", admin.cookie),
    );
    assert.ok(!after.content.some((each) => each.ref === `page:${page.id}`));
    assert.ok(!after.notes.some((each) => each.id === threadId));
    assert.ok(after.since);

    // Publish without a review: the site's styles and the fresh page, kept
    // as a board; something already live is skipped.
    const state = await ok<SiteStylesState>(
      await call("GET", "/api/admin/site/styles", admin.cookie),
    );
    const draft: SiteStyles = {
      ...state.draft,
      colors: state.draft.colors.map((color) =>
        color.id === "primary" ? { ...color, light: "#0a7d55" } : color,
      ),
    };
    await ok(await call("PUT", "/api/admin/site/styles", admin.cookie, draft));
    const withStyles = await ok<ShipChangeSet>(
      await call("GET", "/api/admin/design/ship/changes", admin.cookie),
    );
    assert.equal(
      withStyles.content.find((each) => each.ref === "styles")?.kind,
      "styles",
    );
    const direct = await ok<ShipPublishResult>(
      await call("POST", "/api/admin/design/ship/publish", admin.cookie, {
        changes: ["styles", `page:${fresh.id}`, `page:${page.id}`],
      }),
    );
    boardIds.push(direct.board.id);
    assert.equal(direct.board.review, false);
    assert.equal(direct.board.state, "published");
    assert.deepEqual(direct.skipped, [`page:${page.id}`]);
    assert.deepEqual(direct.board.published?.done, [
      "styles",
      `page:${fresh.id}`,
    ]);
    const styled = await ok<SiteStylesState>(
      await call("GET", "/api/admin/site/styles", admin.cookie),
    );
    assert.equal(styled.changed, false);
    assert.equal(
      styled.published.colors.find((color) => color.id === "primary")?.light,
      "#0a7d55",
    );
    const [stylesEntry] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "site.styles_published"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    assert.deepEqual(stylesEntry?.details, { fromBoard: direct.board.id });
    // The fresh page's own board now has nothing to publish.
    const freshNow = await ok<ReviewBoard>(
      await call(
        "GET",
        `/api/admin/design/boards/${freshBoard.id}`,
        admin.cookie,
      ),
    );
    assert.equal(freshNow.changes[0]?.status, "published");
    // Nothing left: refused, and its board has nothing to update to.
    assert.equal(
      (
        await call("POST", "/api/admin/design/ship/publish", admin.cookie, {
          changes: [`page:${page.id}`],
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/design/boards/${freshBoard.id}`,
          admin.cookie,
          {},
        )
      ).status,
      409,
    );

    // A board whose page shows a draft variant of its component, and a
    // page that's published elsewhere after it's made.
    await ok(
      await call(
        "PATCH",
        `/api/admin/components/${component.id}`,
        admin.cookie,
        {
          tree: card("Starter, cheaper still"),
          variants: [
            {
              id: "lighter",
              name: "Lighter",
              draft: true,
              overrides: [
                { layer: "title", prop: "text", value: "From the variant" },
              ],
            },
          ],
        },
      ),
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: {
          ROOT: node("Page", {}, null, ["inst"]),
          inst: node(
            "ComponentInstance",
            {
              component: component.id,
              variant: "lighter",
              values: {},
              overrides: [],
            },
            "ROOT",
          ),
        },
      }),
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${fresh.id}`, admin.cookie, {
        content: pageContent("Fresh, again"),
      }),
    );
    const lighter = await ok<ReviewBoard>(
      await call("POST", "/api/admin/design/boards", admin.cookie, {
        title: "Lighter card",
        changes: [
          `component:${component.id}`,
          `page:${page.id}`,
          `page:${fresh.id}`,
        ],
      }),
      201,
    );
    boardIds.push(lighter.id);
    await ok(
      await call("POST", `/api/admin/pages/${fresh.id}/publish`, admin.cookie),
    );
    // Update board lets go of what was published elsewhere, and keeps the
    // rest.
    const lighterTwo = await ok<ReviewBoard>(
      await call(
        "PATCH",
        `/api/admin/design/boards/${lighter.id}`,
        admin.cookie,
        { title: "Lighter card, again" },
      ),
    );
    assert.equal(lighterTwo.version, 2);
    assert.deepEqual(
      lighterTwo.changes.map((each) => each.ref),
      [`component:${component.id}`, `page:${page.id}`],
    );
    // Two publishes at once: one goes live, once; the other is refused.
    const pageVersions = async () =>
      (
        await db
          .select({ id: schema.pageVersions.id })
          .from(schema.pageVersions)
          .where(eq(schema.pageVersions.pageId, page.id))
      ).length;
    const versionsThen = await pageVersions();
    const racing = await Promise.all(
      [0, 1].map(() =>
        call("POST", "/api/admin/design/ship/publish", admin.cookie, {
          board: lighter.id,
          version: 2,
        }),
      ),
    );
    assert.deepEqual(racing.map((each) => each.status).sort(), [200, 409]);
    assert.equal(await pageVersions(), versionsThen + 1);
    // The component went live with the variant its page shows.
    const lighterLive = await ok<SiteComponent>(
      await call("GET", `/api/admin/components/${component.id}`, admin.cookie),
    );
    assert.equal(lighterLive.hasUnpublishedChanges, false);
    assert.equal(
      lighterLive.variants.find((each) => each.id === "lighter")?.draft,
      false,
    );
    const shown = await ok<{ page: { content: PageContent } }>(
      await call("GET", `/api/pages?path=/${slug}`),
    );
    assert.ok(JSON.stringify(shown.page.content).includes("From the variant"));
  } finally {
    if (boardIds.length)
      await db
        .delete(schema.reviewBoards)
        .where(inArray(schema.reviewBoards.id, boardIds));
    if (threadIds.length)
      await db
        .delete(schema.pageCommentThreads)
        .where(inArray(schema.pageCommentThreads.id, threadIds));
    await db
      .delete(schema.siteComponents)
      .where(inArray(schema.siteComponents.id, componentIds));
    await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    await db.delete(schema.siteStyles);
    if (stylesBefore) await db.insert(schema.siteStyles).values(stylesBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(mediaDir, { recursive: true, force: true });
  }
});
