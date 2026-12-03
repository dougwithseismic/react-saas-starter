import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type Annotation,
  type AnnotationClearResult,
  type AnnotationFixResult,
  type AnnotationList,
  type DesignManifest,
  mentionOf,
} from "@repo/contracts";
import { and, createDatabase, desc, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createNotesDigest } from "../../src/modules/annotations/digest.js";
import { createAnnotations } from "../../src/modules/annotations/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createDesignTasks } from "../../src/modules/design-tasks/service.js";
import { storageFromEnv } from "../../src/modules/media/storage.js";
import { createPageComments } from "../../src/modules/pages/comments.js";
import { testIp } from "./client-ip.js";

// Annotate, part B (PRD 111), against a database: notes on an app route's
// screen and on the Map's cards, Clear resolved (archived, never deleted)
// and the daily notes email, sent through a fake.

const manifest: DesignManifest = {
  version: 1,
  generatedAt: "2026-12-03T08:00:00.000Z",
  records: [
    {
      id: "ui:Button",
      kind: "ui",
      name: "Button",
      code: "Button",
      group: "Button",
      file: "packages/ui/src/components/button.tsx",
      line: 49,
      props: [],
      moreProps: 0,
      renders: [],
      uses: 174,
    },
    {
      id: "route:/admin/users",
      kind: "route",
      name: "/admin/users",
      code: "AdminUsersPage",
      group: "Admin",
      file: "apps/web/src/app/router.tsx",
      line: 900,
      path: "/admin/users",
      props: [],
      moreProps: 0,
      renders: [],
      uses: 0,
    },
  ],
};

test("annotations, part B: app routes and the Map, Clear resolved, the notes email", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "annotations-b-media-"));
  const manifestDir = mkdtempSync(join(tmpdir(), "annotations-b-manifest-"));
  const manifestFile = join(manifestDir, "design-manifest.json");
  writeFileSync(manifestFile, JSON.stringify(manifest));
  const base = {
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: mediaDir,
    DESIGN_MANIFEST: manifestFile,
  };
  const env = readEnvironment(base);
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const ip = testIp();
  const users: string[] = [];
  const noteIds: string[] = [];
  const taskIds: string[] = [];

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
        email: `${name}-${suffix}@example.com`,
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
    return {
      cookie,
      id: result.user.id as string,
      name,
      email: `${name}-${suffix}@example.com`,
    };
  }
  async function ok<T = unknown>(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }
  const pin = (view: string, name: string, path = "0.1") => ({
    state: null,
    width: 1280,
    theme: "light",
    element: { name, path },
    x: 0.5,
    y: 0.25,
    frameX: 320,
    frameY: 180,
    view,
  });
  const create = async (cookie: string, body: unknown) => {
    const note = await ok<Annotation>(
      await call("POST", "/api/admin/design/annotations", cookie, body),
      201,
    );
    noteIds.push(note.id);
    return note;
  };
  const list = (cookie: string, component?: string) =>
    call(
      "GET",
      `/api/admin/design/annotations${component ? `?component=${encodeURIComponent(component)}` : ""}`,
      cookie,
    ).then((response) => ok<AnnotationList>(response));
  const route = "route:/admin/users";

  try {
    await db
      .delete(schema.jobRuns)
      .where(eq(schema.jobRuns.name, "annotation-digest"));
    const admin = await signup("notes-b-admin", "admin");
    const other = await signup("notes-b-other", "admin");
    const viewer = await signup("notes-b-viewer", "viewer");
    const member = await signup("notes-b-member");

    // Clear resolved: signed out asked to sign in, a member and the
    // read-only account refused.
    const clear = "/api/admin/design/annotations/clear-resolved";
    assert.equal((await call("POST", clear, undefined, {})).status, 401);
    assert.equal((await call("POST", clear, member.cookie, {})).status, 403);
    assert.equal((await call("POST", clear, viewer.cookie, {})).status, 403);

    // An app route is pinned on its screen or on the Map, never in the
    // workshop; a component never as a page. A route with a parameter
    // can't be drawn alone, and one the manifest doesn't have isn't there.
    const refused: [unknown, number][] = [
      [{ component: route, pin: pin("workshop", "Button"), body: "x" }, 400],
      [{ component: "ui:Button", pin: pin("page", "Button"), body: "x" }, 400],
      [
        {
          component: "route:/admin/users/$userId",
          pin: pin("page", "Button"),
          body: "x",
        },
        400,
      ],
      [
        { component: "route:/nowhere", pin: pin("page", "Button"), body: "x" },
        404,
      ],
      [{ component: route, pin: pin("page", "Ask Margot"), body: "x" }, 400],
    ];
    for (const [body, status] of refused)
      assert.equal(
        (
          await call(
            "POST",
            "/api/admin/design/annotations",
            admin.cookie,
            body,
          )
        ).status,
        status,
        JSON.stringify(body),
      );

    // A note on the users screen's button, mentioning the other admin.
    const onPage = await create(admin.cookie, {
      component: route,
      pin: pin("page", "Button"),
      body: `${mentionOf(other.id)} the button wraps at 1280`,
    });
    assert.equal(onPage.component, route);
    assert.equal(onPage.componentName, "/admin/users");
    assert.equal(onPage.pin.view, "page");
    // On the Map: the route's card, and the Button's, by its name.
    const onMapRoute = await create(admin.cookie, {
      component: route,
      pin: pin("map", "/admin/users", ""),
      body: "Too dense",
    });
    assert.equal(onMapRoute.pin.view, "map");
    const onMapButton = await create(admin.cookie, {
      component: "ui:Button",
      pin: pin("map", "Button", ""),
      body: "Check the focus ring",
    });
    assert.equal((await list(viewer.cookie, route)).counts.open, 2);
    // The Map reads only the notes pinned on it, every node's.
    const onMap = await ok<AnnotationList>(
      await call(
        "GET",
        "/api/admin/design/annotations?view=map",
        viewer.cookie,
      ),
    );
    const mapIds = onMap.annotations.map((note) => note.id);
    assert.ok(
      mapIds.includes(onMapRoute.id) && mapIds.includes(onMapButton.id),
    );
    assert.ok(!mapIds.includes(onPage.id));
    assert.ok(onMap.annotations.every((note) => note.pin.view === "map"));

    // Fix with agent takes the Button's note, not the route's: the agent
    // reads those with list_annotations.
    assert.equal(
      (
        await call("POST", "/api/admin/design/annotations/fix", admin.cookie, {
          ids: [onPage.id],
        })
      ).status,
      400,
    );
    const fixed = await ok<AnnotationFixResult>(
      await call("POST", "/api/admin/design/annotations/fix", admin.cookie, {
        ids: [onMapButton.id],
      }),
    );
    assert.equal(fixed.tasks, 1);
    taskIds.push(fixed.annotations[0]?.task?.id ?? "");

    // The notes email: the other admin's unread mention and the note the
    // agent says is fixed; the admin, not mentioned, gets the ready note.
    // Everything moved at 08:00 today, so the runs below are the same at
    // any time of day.
    const today = new Date();
    const at = (hours: number) => {
      const when = new Date(today);
      when.setUTCHours(hours, 0, 0, 0);
      return when;
    };
    await db
      .update(schema.pageCommentThreads)
      .set({ fixedAt: at(8), lastActivityAt: at(8) })
      .where(eq(schema.pageCommentThreads.id, onMapButton.id));
    await db
      .update(schema.pageComments)
      .set({ createdAt: at(8) })
      .where(inArray(schema.pageComments.threadId, noteIds));
    const sent: TransactionalEmail[] = [];
    const mail = readEnvironment({
      ...base,
      LOOPS_API_KEY: "loops-test-key",
      LOOPS_AFFILIATE_TEMPLATE_ID: "affiliate-template",
    });
    const annotations = createAnnotations(db, {
      comments: createPageComments(db, mail, {
        sendEmail: async () => {},
      }),
      tasks: createDesignTasks(db, storageFromEnv(mail)),
    });
    const logger = { warn() {}, info() {} };
    const digest = createNotesDigest(db, mail, {
      annotations,
      sendEmail: async (message) => {
        sent.push(message);
      },
      logger,
    });
    const mine = (email: string) =>
      sent.filter((message) => message.email === email);
    // Off without the notice email set up; not before 08:00 UTC.
    assert.equal(
      await createNotesDigest(db, env, {
        annotations,
        sendEmail: async () => {},
        logger,
      }).run(at(9)),
      "off",
    );
    assert.equal(await digest.run(at(7)), "not-due");
    assert.equal(await digest.run(at(9)), "sent");
    const toOther = mine(other.email);
    assert.equal(toOther.length, 1);
    assert.equal(toOther[0]?.kind, "notice");
    assert.match(toOther[0]?.subject ?? "", /unread mention/);
    assert.match(toOther[0]?.body ?? "", /Mentions you haven't read/);
    assert.match(
      toOther[0]?.body ?? "",
      new RegExp(`note=${onPage.id}`),
      "the mention links its note",
    );
    assert.match(toOther[0]?.body ?? "", /Ready to review/);
    assert.match(
      toOther[0]?.body ?? "",
      /view=map/,
      "a note on the Map links the Map",
    );
    const toAdmin = mine(admin.email);
    assert.equal(toAdmin.length, 1);
    assert.doesNotMatch(toAdmin[0]?.body ?? "", /Mentions you haven't read/);
    assert.equal(mine(viewer.email).length, 0, "the viewer gets none");
    assert.equal(mine(member.email).length, 0, "a member gets none");
    // Once a day: again today is not due, and tomorrow with nothing new
    // since, nothing goes.
    assert.equal(await digest.run(at(10)), "not-due");
    const tomorrow = new Date(at(9).getTime() + 24 * 60 * 60 * 1000);
    await digest.run(tomorrow);
    assert.equal(
      mine(other.email).length + mine(admin.email).length,
      2,
      "nothing moved, so neither admin gets another",
    );

    // Clear resolved: resolved notes leave the list and its counts,
    // audited, and nothing is deleted.
    await ok(
      await call(
        "POST",
        `/api/admin/design/annotations/${onMapRoute.id}/resolve`,
        admin.cookie,
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/design/annotations/${onMapButton.id}/resolve`,
        admin.cookie,
      ),
    );
    assert.deepEqual((await list(admin.cookie, route)).counts, {
      open: 1,
      resolved: 1,
    });
    const cleared = await ok<AnnotationClearResult>(
      await call("POST", clear, admin.cookie, { component: route }),
    );
    assert.equal(cleared.cleared, 1);
    const after = await list(admin.cookie, route);
    assert.deepEqual(after.counts, { open: 1, resolved: 0 });
    assert.deepEqual(
      after.annotations.map((note) => note.id),
      [onPage.id],
    );
    // The Button's resolved note is still listed: only the route's went.
    assert.equal((await list(admin.cookie, "ui:Button")).counts.resolved, 1);
    const [entry] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "annotation.cleared"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    assert.ok(entry, "Clear resolved is audited");
    assert.deepEqual(entry.details, { component: route, cleared: 1 });
    // Kept, archived by the admin; out of reach as if it were gone.
    const [kept] = await db
      .select()
      .from(schema.pageCommentThreads)
      .where(eq(schema.pageCommentThreads.id, onMapRoute.id));
    assert.ok(kept?.archivedAt);
    assert.equal(kept?.archivedBy, admin.id);
    for (const path of ["reopen", "replies"])
      assert.equal(
        (
          await call(
            "POST",
            `/api/admin/design/annotations/${onMapRoute.id}/${path}`,
            admin.cookie,
            path === "replies" ? { body: "Hello?" } : undefined,
          )
        ).status,
        404,
        path,
      );
    // With no component, every resolved note goes; again, none.
    const all = await ok<AnnotationClearResult>(
      await call("POST", clear, admin.cookie, {}),
    );
    assert.ok(all.cleared >= 1);
    assert.equal((await list(admin.cookie, "ui:Button")).counts.resolved, 0);
    assert.equal(
      (
        await ok<AnnotationClearResult>(
          await call("POST", clear, admin.cookie, { component: route }),
        )
      ).cleared,
      0,
    );
  } finally {
    if (noteIds.length)
      await db
        .delete(schema.pageCommentThreads)
        .where(inArray(schema.pageCommentThreads.id, noteIds));
    const tasks = taskIds.filter(Boolean);
    if (tasks.length)
      await db
        .delete(schema.designTasks)
        .where(inArray(schema.designTasks.id, tasks));
    await db
      .delete(schema.jobRuns)
      .where(eq(schema.jobRuns.name, "annotation-digest"));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(mediaDir, { recursive: true, force: true });
    await rm(manifestDir, { recursive: true, force: true });
  }
});
