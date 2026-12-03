import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { DesignTask, ReviewBoard, ShipSettings } from "@repo/contracts";
import { and, createDatabase, desc, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Ship (PRD 112, part B), against a database: Open a pull request makes
// one ship task for the admin's agent, from a board or from the code
// changes since the last ship, and only when there's code; the agent reads
// the bundle, writes a brief and reports the pull request's address, which
// the board shows (and the demo viewer doesn't). "Publish needs an approved
// review" refuses every publish but an approved board's, on the server.
// Files run one at a time, so the site-wide setting can't race ship.test.

test("ship: pull requests through the agent, the review bundle and brief, and publishing only approved reviews", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "ship-pr-media-"));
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
  const boardIds: string[] = [];
  const taskIds: string[] = [];
  const writers = ["update_design_task", "write_review_brief"];
  // The site's one settings row: put back as it was.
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
        [CLIENT_IP_HEADER]: ip,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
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
  async function audits(action: string, actorId: string) {
    return db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, action),
          eq(schema.auditLog.actorId, actorId),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt));
  }
  async function run(tool: string, input: unknown, cookie?: string) {
    const reply = await call("POST", `/api/agent/tools/${tool}`, cookie, {
      input,
    });
    return {
      status: reply.status,
      // biome-ignore lint/suspicious/noExplicitAny: a tool's result, read in asserts
      body: (await reply.json()) as any,
    };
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
  type Opened = { task: DesignTask; created: boolean };
  const openPullRequest = (cookie: string, body: unknown) =>
    call("POST", "/api/admin/design/ship/pull-request", cookie, body);

  try {
    const admin = await signup("Ship PR Admin", "admin");
    const viewer = await signup("Ship PR Viewer", "viewer");
    const member = await signup("Ship PR Member");

    // Signed out and members are refused; the viewer may read the setting
    // but not change it or ask for a pull request.
    const settingsPath = "/api/admin/design/ship/settings";
    assert.equal((await call("GET", settingsPath)).status, 401);
    assert.equal((await call("GET", settingsPath, member.cookie)).status, 403);
    for (const [method, path, body] of [
      ["PUT", settingsPath, { requireApproval: true }],
      ["POST", "/api/admin/design/ship/pull-request", {}],
    ] as const) {
      assert.equal((await call(method, path, undefined, body)).status, 401);
      for (const who of [member, viewer])
        assert.equal(
          (await call(method, path, who.cookie, body)).status,
          403,
          `${method} ${path}`,
        );
    }
    // Off unless an admin turns it on.
    assert.deepEqual(
      await ok<ShipSettings>(await call("GET", settingsPath, viewer.cookie)),
      { requireApproval: false },
    );

    // Code counts from the last ship: a board published just now leaves
    // none, so there's nothing for a pull request.
    const shippedId = crypto.randomUUID().replaceAll("-", "");
    boardIds.push(shippedId);
    await db.insert(schema.reviewBoards).values({
      id: shippedId,
      title: "Shipped before",
      changes: [],
      createdBy: admin.id,
      updatedBy: admin.id,
      publishedAt: new Date(),
      publishedBy: admin.id,
    });
    const empty = await openPullRequest(admin.cookie, {});
    assert.equal(empty.status, 409, await empty.clone().text());
    assert.match(
      ((await empty.json()) as { error: { message: string } }).error.message,
      /no code changes since the last ship/,
    );

    // A page never published: content for the boards.
    const page = await ok<{ id: string }>(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Ship PR page",
        slug: `ship-pr-${suffix}`,
      }),
      201,
    );
    pageIds.push(page.id);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: {
          ROOT: node("Page", {}, null, ["hello"]),
          hello: node("Text", { text: "Hello", tag: "p" }, "ROOT"),
        },
      }),
    );
    // A board with no code changes has nothing for a pull request either.
    const contentOnly = await ok<ReviewBoard>(
      await call("POST", "/api/admin/design/boards", admin.cookie, {
        title: "Content only",
        changes: [`page:${page.id}`],
      }),
      201,
    );
    boardIds.push(contentOnly.id);
    assert.deepEqual(contentOnly.code, []);
    assert.equal(contentOnly.pullRequest, null);
    assert.equal(
      (await openPullRequest(admin.cookie, { board: contentOnly.id })).status,
      409,
    );
    assert.equal(
      (await openPullRequest(admin.cookie, { board: "f".repeat(32) })).status,
      404,
    );

    // A design task's files on the agent's branch: a code change.
    const codeTaskId = crypto.randomUUID().replaceAll("-", "");
    taskIds.push(codeTaskId);
    const variantFile =
      "packages/ui/src/components/button.variants/compact.tsx";
    await db.insert(schema.designTasks).values({
      id: codeTaskId,
      target: "ui:Button",
      targetName: "Button",
      preset: "polish",
      count: 1,
      view: { widths: [1280], state: null, states: [], theme: "light" },
      status: "done",
      files: [{ path: variantFile, name: "Compact", note: "Tighter padding" }],
      createdBy: admin.id,
      updatedBy: admin.id,
      updatedAt: new Date(Date.now() + 1000),
    });

    // From Ship's menu: one task for the code since the last ship, and
    // asking again returns it rather than making another.
    const loose = await ok<Opened>(
      await openPullRequest(admin.cookie, { note: "Base it on release/next" }),
    );
    taskIds.push(loose.task.id);
    assert.equal(loose.created, true);
    assert.equal(loose.task.preset, "ship");
    assert.equal(loose.task.board, null);
    assert.equal(loose.task.target, null);
    assert.equal(loose.task.status, "open");
    assert.equal(loose.task.targetName, "Code changes");
    assert.equal(loose.task.text, "Base it on release/next");
    assert.equal(loose.task.prUrl, null);
    const again = await ok<Opened>(await openPullRequest(admin.cookie, {}));
    assert.equal(again.created, false);
    assert.equal(again.task.id, loose.task.id);
    const requested = await audits(
      "design_task.pull_request_requested",
      admin.id,
    );
    assert.deepEqual(
      requested
        .map((each) => `${each.targetId} ${JSON.stringify(each.details)}`)
        .sort(),
      [
        `${loose.task.id} {"board":null,"created":false}`,
        `${loose.task.id} {"board":null,"created":true}`,
      ],
    );

    // From a board with the code on it: its own task, which the board shows.
    const withCode = await ok<ReviewBoard>(
      await call("POST", "/api/admin/design/boards", admin.cookie, {
        title: "Compact button",
        brief: "A tighter button.",
        changes: [`page:${page.id}`],
      }),
      201,
    );
    boardIds.push(withCode.id);
    assert.deepEqual(
      withCode.code.map((each) => each.taskId),
      [codeTaskId],
    );
    const boardTask = await ok<Opened>(
      await openPullRequest(admin.cookie, {
        board: withCode.id,
        note: "Ask Sam to review",
      }),
    );
    taskIds.push(boardTask.task.id);
    assert.equal(boardTask.created, true);
    assert.notEqual(boardTask.task.id, loose.task.id);
    assert.equal(boardTask.task.board, withCode.id);
    assert.equal(boardTask.task.targetName, "Compact button");
    const waiting = await ok<ReviewBoard>(
      await call(
        "GET",
        `/api/admin/design/boards/${withCode.id}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      { ...waiting.pullRequest, updatedAt: undefined },
      {
        taskId: boardTask.task.id,
        status: "open",
        url: null,
        note: "",
        updatedAt: undefined,
      },
    );

    // The agent's side: admins only, and the writers are off until an
    // admin turns them on.
    const bundleInput = { taskId: boardTask.task.id };
    assert.equal((await run("get_review_bundle", bundleInput)).status, 401);
    for (const who of [member, viewer])
      assert.equal(
        (await run("get_review_bundle", bundleInput, who.cookie)).status,
        403,
      );
    assert.equal(
      (
        await run(
          "write_review_brief",
          { board: withCode.id, brief: "x" },
          admin.cookie,
        )
      ).status,
      404,
      "a writer is off by default",
    );
    for (const name of writers)
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, admin.cookie, {
          mode: "on",
        }),
      );

    const bundle = await run("get_review_bundle", bundleInput, admin.cookie);
    assert.equal(bundle.status, 200, JSON.stringify(bundle.body));
    const result = bundle.body.result;
    assert.equal(result.task.id, boardTask.task.id);
    assert.equal(result.task.text, "Ask Sam to review");
    assert.equal(result.board.id, withCode.id);
    assert.equal(result.board.stateLabel, "In review");
    assert.equal(
      result.board.link,
      `${env.APP_ORIGIN}/admin/design/boards/${withCode.id}`,
    );
    assert.deepEqual(
      result.code.map((each: { files: { path: string }[] }) => each.files),
      [[{ path: variantFile, name: "Compact", note: "Tighter padding" }]],
    );
    assert.equal(result.pullRequest.title, "Compact button");
    assert.match(result.pullRequest.body, /^A tighter button\./);
    assert.match(result.pullRequest.body, /> Ask Sam to review/);
    assert.match(result.pullRequest.body, /### Code changes/);
    assert.ok(result.pullRequest.body.includes(`\`${variantFile}\``));
    assert.match(result.pullRequest.body, /### Content on the board/);
    assert.match(result.next, /update_design_task/);
    // Without a board: the code since the last ship.
    const looseBundle = await run(
      "get_review_bundle",
      { taskId: loose.task.id },
      admin.cookie,
    );
    assert.equal(looseBundle.status, 200, JSON.stringify(looseBundle.body));
    assert.equal(looseBundle.body.result.board, null);
    assert.ok(looseBundle.body.result.since);
    assert.equal(
      looseBundle.body.result.pullRequest.title,
      "Design changes: Button",
    );
    // Another kind of task, or neither a task nor a board, is refused.
    const notShip = await run(
      "get_review_bundle",
      { taskId: codeTaskId },
      admin.cookie,
    );
    assert.equal(notShip.status, 400);
    assert.match(notShip.body.error.message, /get_component_context/);
    assert.equal(
      (await run("get_review_bundle", {}, admin.cookie)).status,
      400,
    );

    // The agent writes the brief: a new version, refused once it's stale.
    const brief = await run(
      "write_review_brief",
      { board: withCode.id, brief: "Tighter button padding.", version: 1 },
      admin.cookie,
    );
    assert.equal(brief.status, 200, JSON.stringify(brief.body));
    assert.equal(brief.body.result.board.version, 2);
    assert.equal(
      (
        await run(
          "write_review_brief",
          { board: withCode.id, brief: "Stale", version: 1 },
          admin.cookie,
        )
      ).status,
      409,
    );
    const [briefEntry] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "review_board.updated"),
          eq(schema.auditLog.targetId, withCode.id),
        ),
      );
    assert.equal(briefEntry?.actorId, admin.id);

    // The address: https only, and only on an Open a pull request task.
    const prUrl = "https://github.com/acme/site/pull/42";
    for (const [taskId, url, status] of [
      [boardTask.task.id, "http://github.com/acme/site/pull/42", 400],
      [boardTask.task.id, "javascript:alert(1)", 400],
      [codeTaskId, prUrl, 400],
    ] as const)
      assert.equal(
        (
          await run(
            "update_design_task",
            { taskId, status: "done", prUrl: url },
            admin.cookie,
          )
        ).status,
        status,
        `${taskId} ${url}`,
      );
    const reported = await run(
      "update_design_task",
      {
        taskId: boardTask.task.id,
        status: "done",
        note: "Opened it from design/compact-button",
        prUrl,
      },
      admin.cookie,
    );
    assert.equal(reported.status, 200, JSON.stringify(reported.body));
    assert.equal(reported.body.result.task.prUrl, prUrl);
    const linked = await ok<ReviewBoard>(
      await call(
        "GET",
        `/api/admin/design/boards/${withCode.id}`,
        admin.cookie,
      ),
    );
    assert.equal(linked.pullRequest?.url, prUrl);
    assert.equal(linked.pullRequest?.status, "done");
    assert.equal(
      linked.pullRequest?.note,
      "Opened it from design/compact-button",
    );
    // The demo viewer sees that there is one, not where or what it says.
    const seen = await ok<ReviewBoard>(
      await call(
        "GET",
        `/api/admin/design/boards/${withCode.id}`,
        viewer.cookie,
      ),
    );
    assert.equal(seen.pullRequest?.status, "done");
    assert.equal(seen.pullRequest?.url, null);
    assert.equal(seen.pullRequest?.note, hiddenInDemo);
    const viewerTasks = await ok<{ tasks: DesignTask[] }>(
      await call("GET", "/api/admin/design/tasks", viewer.cookie),
    );
    const viewerTask = viewerTasks.tasks.find(
      (each) => each.id === boardTask.task.id,
    );
    assert.equal(viewerTask?.prUrl, null);
    assert.equal(viewerTask?.note, hiddenInDemo);
    // The audit says one came, not where: the address names its owner, and
    // the task holds it. The viewer's audit log has it nowhere.
    const [updated] = await audits("design_task.updated", admin.id);
    assert.equal(updated?.targetId, boardTask.task.id);
    assert.deepEqual(updated?.details, {
      status: "done",
      prUrl: true,
      source: "api",
    });
    const viewerAudit = await call(
      "GET",
      "/api/admin/audit?pageSize=100",
      viewer.cookie,
    );
    assert.equal(viewerAudit.status, 200);
    assert.ok(!(await viewerAudit.text()).includes("acme/site/pull/42"));
    // With the board's task done, asking again makes a new one.
    const fresh = await ok<Opened>(
      await openPullRequest(admin.cookie, { board: withCode.id }),
    );
    taskIds.push(fresh.task.id);
    assert.equal(fresh.created, true);
    assert.equal(
      (
        await ok<ReviewBoard>(
          await call(
            "GET",
            `/api/admin/design/boards/${withCode.id}`,
            admin.cookie,
          ),
        )
      ).pullRequest?.taskId,
      fresh.task.id,
    );

    // Publish needs an approved review: every publish but an approved
    // board's is refused, on the server.
    const saved = await ok<ShipSettings>(
      await call("PUT", settingsPath, admin.cookie, { requireApproval: true }),
    );
    assert.deepEqual(saved, { requireApproval: true });
    assert.deepEqual(
      await ok<ShipSettings>(await call("GET", settingsPath, admin.cookie)),
      { requireApproval: true },
    );
    const [settingsEntry] = await audits("ship.settings_updated", admin.id);
    assert.deepEqual(settingsEntry?.details, { requireApproval: true });
    const publish = (body: unknown) =>
      call("POST", "/api/admin/design/ship/publish", admin.cookie, body);
    const loosePublish = await publish({ changes: [`page:${page.id}`] });
    assert.equal(loosePublish.status, 409);
    assert.match(
      ((await loosePublish.json()) as { error: { message: string } }).error
        .message,
      /publishes only approved reviews/,
    );
    const unapproved = await publish({ board: withCode.id, version: 2 });
    assert.equal(unapproved.status, 409);
    assert.match(
      ((await unapproved.json()) as { error: { message: string } }).error
        .message,
      /isn't approved yet: approve version 2 first/,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/design/boards/${withCode.id}/request-changes`,
        admin.cookie,
        { version: 2, comment: "Bigger" },
      ),
    );
    const sentBack = await publish({ board: withCode.id, version: 2 });
    assert.equal(sentBack.status, 409);
    assert.match(
      ((await sentBack.json()) as { error: { message: string } }).error.message,
      /has changes requested/,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/design/boards/${withCode.id}/approve`,
        admin.cookie,
        { version: 2 },
      ),
    );
    const published = await publish({ board: withCode.id, version: 2 });
    assert.equal(published.status, 200, await published.clone().text());
    const [live] = await db
      .select({ at: schema.pages.publishedAt })
      .from(schema.pages)
      .where(eq(schema.pages.id, page.id));
    assert.ok(live?.at, "the board's page went live");

    await ok(
      await call("PUT", settingsPath, admin.cookie, { requireApproval: false }),
    );
  } finally {
    if (taskIds.length)
      await db
        .delete(schema.designTasks)
        .where(inArray(schema.designTasks.id, taskIds));
    if (boardIds.length)
      await db
        .delete(schema.reviewBoards)
        .where(inArray(schema.reviewBoards.id, boardIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, writers));
    await db.delete(schema.siteSettings);
    if (settingsBefore.length)
      await db.insert(schema.siteSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(mediaDir, { recursive: true, force: true });
  }
});
