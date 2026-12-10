import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  coursePageSlugs,
  sampleCourse,
  sampleCourseId,
  sampleLessonClip,
} from "@repo/contracts";
import {
  and,
  createDatabase,
  type Database,
  eq,
  inArray,
  schema,
  sql,
} from "@repo/db";
import { migrateDatabase } from "@repo/db/migrate";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createEventStore } from "../../src/modules/analytics/store.js";
import { createAnswers } from "../../src/modules/answers/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  describeSampleFreeLesson,
  formerFreeLesson,
  updateSampleFreeLesson,
} from "../../src/modules/courses/samples.js";
import { installSampleCourse } from "../../src/modules/courses/service.js";
import {
  describeSitePatch,
  runSitePatch,
} from "../../src/modules/pages/template-patch.js";
import { recordVersion } from "../../src/modules/pages/versions.js";
import { testIp } from "./client-ip.js";

/*
 * Courses (PRD 99, part A), against a database: Admin → Courses (admins
 * only, audited), lessons as pages in the course's folder, the course and
 * list pages, a lesson sealed on the server (its HTML, the page API) for
 * anyone the course isn't open to, a free preview open to all, enrolment
 * once, progress and resume, the course finished once, a plan that lapses,
 * free with email, a new address that moves the lessons, the sitemap, the
 * agent tools, and the sample course the site patch adds once.
 */

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

// A stand-in for the web app's render bundle: it reads the page as the real
// one does and writes out each Article's words, and where a lock sealed.
const renderEntry = `
export async function render({ url, fetch }) {
  const path = new URL(url, "http://site.invalid").pathname;
  const response = await fetch("/api/pages?path=" + encodeURIComponent(path));
  const body = await response.json();
  const out = [];
  for (const node of Object.values(body.page?.content ?? {})) {
    if (typeof node.props?.markdown === "string") out.push(node.props.markdown);
    if (node.props?.sealed) out.push("[sealed]");
  }
  return {
    status: response.status,
    html: "<main>" + out.join(" | ") + "</main>",
    head: { meta: [], links: [] },
    css: "",
    state: null,
    holdMain: false,
    siteMode: "live",
    locks: body.paywalled === true,
  };
}
`;

type Tree = Record<string, { props: Record<string, unknown> }>;

test("courses: admin, lessons as pages, sealing, enrolment, progress and completion", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const template = createServer((request, response) => {
    if (request.url?.endsWith("index.html")) {
      response.setHeader("content-type", "text/html");
      response.end(
        '<!doctype html><html><head><title>Site</title></head><body><div id="root"></div></body></html>',
      );
    } else {
      response.setHeader("content-type", "application/json");
      response.end("{}");
    }
  });
  await new Promise<void>((resolve) =>
    template.listen(0, "127.0.0.1", resolve),
  );
  const port = (template.address() as AddressInfo).port;
  const bundle = mkdtempSync(join(tmpdir(), "courses-render-"));
  const entry = join(bundle, "entry-server.mjs");
  writeFileSync(entry, renderEntry);
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WEB_TEMPLATE_URL: `http://127.0.0.1:${port}`,
    WEB_SSR_ENTRY: entry,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const auth = createAuth(db, env);
  const events = createEventStore(db);
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    events,
  );
  const users: string[] = [];
  const orgs: string[] = [];
  const courseIds: string[] = [];
  const systemPages: string[] = [];
  const emails: string[] = [];

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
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
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signup(name: string) {
    const email = `${name}-${suffix}@example.com`;
    emails.push(email);
    const response = await auth.api.signUpEmail({
      body: { email, name, password: "correct-horse-battery-staple" },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string, email };
  }
  async function shown(path: string, cookie?: string) {
    const response = await call(
      "GET",
      `/api/pages?path=${encodeURIComponent(path)}`,
      cookie,
    );
    const body = await ok(response);
    return {
      body,
      tree: body.page.content as Tree,
      cache: response.headers.get("cache-control"),
      json: JSON.stringify(body.page.content),
    };
  }
  async function visit(path: string, cookie?: string) {
    const response = await call("GET", path, cookie, undefined, {
      "X-Render-Request": "1",
    });
    return {
      status: response.status,
      html: await response.text(),
      cache: response.headers.get("cache-control"),
    };
  }
  async function audits(targetId: string) {
    return db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, targetId));
  }
  async function eventsOf(userId: string, name: string) {
    await events.flush();
    return db
      .select()
      .from(schema.analyticsEvents)
      .where(
        and(
          eq(schema.analyticsEvents.userId, userId),
          eq(schema.analyticsEvents.name, name),
        ),
      );
  }
  const words = (title: string) => `The words of ${title} ${suffix}`;

  try {
    const admin = await signup("course-admin");
    const reader = await signup("course-reader");
    const member = await signup("course-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    // The member's workspace is on Pro.
    const workspace = await ok(
      await call("POST", "/api/auth/organization/create", member.cookie, {
        name: "Member's",
        slug: `member-${suffix}`,
      }),
    );
    orgs.push(workspace.id);
    await db.insert(schema.subscriptions).values({
      id: `sub_${suffix}`,
      organizationId: workspace.id,
      stripeCustomerId: `cus_${suffix}`,
      plan: "pro",
      status: "active",
      stripeEventAt: new Date(),
    });

    // The Course and Course list pages, if the site hasn't got them.
    const before = await db
      .select({ slug: schema.pages.slug })
      .from(schema.pages)
      .where(inArray(schema.pages.slug, Object.values(coursePageSlugs)));
    const had = new Set(before.map((row) => row.slug));
    // Admins only: signed out 401, a member 403.
    assert.equal((await call("GET", "/api/admin/courses")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/courses", reader.cookie)).status,
      403,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/courses", reader.cookie, {
          title: "Mine",
        })
      ).status,
      403,
    );
    const installed = await ok(
      await call("POST", "/api/admin/course-pages", admin.cookie),
    );
    assert.deepEqual(installed.pages, { course: true, list: true });
    for (const slug of Object.values(coursePageSlugs))
      if (!had.has(slug)) systemPages.push(slug);
    // A system page can't be deleted from Admin → Pages.
    const [coursePageRow] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, coursePageSlugs.course));
    assert.ok(coursePageRow);
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/pages/${coursePageRow.id}`,
          admin.cookie,
        )
      ).status,
      400,
    );

    // A draft course, with one module to start.
    const slug = `launch-${suffix}`;
    const created = await ok(
      await call("POST", "/api/admin/courses", admin.cookie, {
        title: "Launch it",
        slug,
      }),
      201,
    );
    courseIds.push(created.id);
    assert.equal(created.status, "draft");
    assert.equal(created.modules.length, 1);
    assert.deepEqual(created.access, {
      free: false,
      email: false,
      plans: [],
      feature: null,
      level: null,
    });
    assert.equal(
      (
        await call("POST", "/api/admin/courses", admin.cookie, {
          title: "Again",
          slug,
        })
      ).status,
      409,
    );
    assert.equal((await audits(created.id))[0]?.action, "course.created");

    // A second module, then three lessons: the first a free preview.
    const outlined = await ok(
      await call(
        "PUT",
        `/api/admin/courses/${created.id}/outline`,
        admin.cookie,
        {
          modules: [
            { id: created.modules[0].id, title: "Start", lessons: [] },
            { title: "Grow", lessons: [] },
          ],
        },
      ),
    );
    const [start, grow] = outlined.modules;
    const add = async (moduleId: string, title: string, preview = false) =>
      (
        await ok(
          await call(
            "POST",
            `/api/admin/courses/${created.id}/lessons`,
            admin.cookie,
            { moduleId, title, preview, minutes: 5 },
          ),
          201,
        )
      ).lesson as { id: string; pageId: string; slug: string; name: string };
    const intro = await add(start.id, "Welcome", true);
    const pick = await add(start.id, "Pick a customer");
    const loop = await add(grow.id, "Build a loop");
    assert.equal(intro.slug, `courses/${slug}/welcome`);
    assert.equal(pick.name, "pick-a-customer");
    const lessonAudit = await audits(pick.id);
    assert.equal(lessonAudit[0]?.action, "course.lesson_added");
    // Each lesson's page: written, then published.
    for (const lesson of [intro, pick, loop]) {
      const page = await ok(
        await call("GET", `/api/admin/pages/${lesson.pageId}`, admin.cookie),
      );
      const content = structuredClone(page.content) as Tree;
      const article = Object.values(content).find(
        (node) => typeof node.props?.markdown === "string",
      );
      assert.ok(article, "a lesson starts with an article");
      article.props.markdown = words(page.title);
      await ok(
        await call("PATCH", `/api/admin/pages/${lesson.pageId}`, admin.cookie, {
          content,
        }),
      );
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${lesson.pageId}/publish`,
          admin.cookie,
        ),
      );
    }
    // A lesson keeps its course's address: no rename, no move, no copy.
    const renamed = await call(
      "PATCH",
      `/api/admin/pages/${pick.pageId}`,
      admin.cookie,
      { slug: `elsewhere-${suffix}` },
    );
    assert.ok([400, 409].includes(renamed.status), String(renamed.status));
    // The page knows it's a lesson, for the editor.
    const pageLesson = await ok(
      await call("GET", `/api/admin/lesson-pages/${pick.pageId}`, admin.cookie),
    );
    assert.equal(pageLesson.course.id, created.id);
    assert.equal(pageLesson.module.title, "Start");
    assert.equal(
      await ok(
        await call(
          "GET",
          `/api/admin/lesson-pages/${coursePageRow.id}`,
          admin.cookie,
        ),
      ),
      null,
    );

    // A draft course isn't there for visitors; staff see a preview.
    assert.equal(
      (await call("GET", `/api/pages?path=/courses/${slug}`)).status,
      404,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/pages?path=${encodeURIComponent(`/${pick.slug}`)}`,
          reader.cookie,
        )
      ).status,
      404,
    );
    const draft = await shown(`/courses/${slug}`, admin.cookie);
    assert.equal(draft.body.course.preview, true);
    assert.equal(draft.cache, "private, no-store");
    // Not sold on its own: its price fields stay empty (PRD 156, part C1).
    assert.equal(draft.body.course.sale, null);
    // The demo viewer is a visitor to a draft course's page: its fields
    // fill for an admin only.
    const looker = await signup("course-looker");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, looker.id));
    // A content editor too.
    const wordsmith = await signup("course-wordsmith");
    await db
      .update(schema.user)
      .set({ role: "content-editor" })
      .where(eq(schema.user.id, wordsmith.id));
    const lessonPath = `/api/pages?path=${encodeURIComponent(`/${pick.slug}`)}`;
    for (const cookie of [looker.cookie, wordsmith.cookie]) {
      assert.equal(
        (await call("GET", `/api/pages?path=/courses/${slug}`, cookie)).status,
        404,
      );
      // Nor do they read its lessons: their titles, outline or words.
      assert.equal((await call("GET", lessonPath, cookie)).status, 404);
    }
    assert.equal((await call("GET", lessonPath, admin.cookie)).status, 200);

    // The page editor previews the Course page with any course, drafts
    // too (PRD 156, part C1). Only the admin side can ask.
    const previewPath = "/api/admin/course-pages/preview";
    for (const cookie of [undefined, reader.cookie])
      assert.ok(
        [401, 403].includes((await call("GET", previewPath, cookie)).status),
      );
    const designed = await ok(
      await call("GET", `${previewPath}?course=${slug}`, admin.cookie),
    );
    assert.equal(designed.shown?.course?.slug, slug);
    assert.equal(designed.shown?.preview, true);
    assert.equal(designed.shown?.sale, null);
    assert.equal(
      designed.items.find((item: { slug: string }) => item.slug === slug)
        ?.status,
      "draft",
    );
    // Its outline, never a lesson's words.
    assert.ok(designed.shown.course.totals.lessons > 0);
    assert.ok(!JSON.stringify(designed).includes(words("Pick a customer")));
    // Drafts are an admin's: the demo viewer and a content editor design
    // with published courses only, so this one is neither listed nor shown.
    const listsDraft = (preview: { items: { id: string }[] }) =>
      preview.items.some((item) => item.id === created.id);
    for (const cookie of [looker.cookie, wordsmith.cookie]) {
      const draftless = await ok(
        await call("GET", `${previewPath}?course=${slug}`, cookie),
      );
      assert.equal(draftless.shown, null);
      assert.equal(listsDraft(draftless), false);
      assert.ok(!JSON.stringify(draftless).includes("Launch it"));
      assert.ok(!JSON.stringify(draftless).includes(slug));
    }
    // Nor does the site's search find its published lessons.
    const searched = await ok(
      await call("GET", `/api/site/search?q=${encodeURIComponent("Welcome")}`),
    );
    assert.equal(
      searched.results.some(
        (result: { path: string }) => result.path === `/${intro.slug}`,
      ),
      false,
    );
    // Nor the public agent tool that lists the site's pages.
    const listedPaths = async () =>
      (
        await ok(
          await call("POST", "/api/agent/tools/list_site_pages", undefined, {
            input: {},
          }),
        )
      ).result.pages.map((page: { path: string }) => page.path) as string[];
    assert.equal((await listedPaths()).includes(`/${intro.slug}`), false);

    // Pro only, on the site. Adding lessons changed the course since the
    // outline was saved, so that copy is out of date.
    const current = await ok(
      await call("GET", `/api/admin/courses/${created.id}`, admin.cookie),
    );
    assert.notEqual(current.updatedAt, outlined.updatedAt);
    const published = await ok(
      await call("PUT", `/api/admin/courses/${created.id}`, admin.cookie, {
        status: "published",
        summary: "Ship your first loop.",
        access: { free: false, email: false, plans: ["pro"], feature: null },
        baseUpdatedAt: current.updatedAt,
      }),
    );
    assert.ok(published.publishedAt);
    // A save from an older copy is refused.
    const stale = await call(
      "PUT",
      `/api/admin/courses/${created.id}`,
      admin.cookie,
      { summary: "Old", baseUpdatedAt: outlined.updatedAt },
    );
    assert.equal(stale.status, 409);
    // Published, its lessons are listed (their titles are on its page).
    assert.equal((await listedPaths()).includes(`/${intro.slug}`), true);
    // A content editor now designs with it; the demo viewer sees it by id,
    // its name masked, and designs with the sample.
    const edited = await ok(
      await call("GET", `${previewPath}?course=${slug}`, wordsmith.cookie),
    );
    assert.equal(edited.shown?.course?.slug, slug);
    assert.ok(!JSON.stringify(edited).includes(words("Pick a customer")));
    const masked = await ok(
      await call("GET", `${previewPath}?course=${slug}`, looker.cookie),
    );
    assert.equal(masked.shown, null);
    assert.ok(!JSON.stringify(masked).includes("Launch it"));
    assert.ok(!JSON.stringify(masked).includes(slug));
    assert.equal(
      masked.items.find((item: { id: string }) => item.id === created.id)?.slug,
      created.id,
    );

    // A published page in the course's folder that no lesson owns (made
    // by another process, so this server's copy of the locks hasn't heard
    // of it) fails closed: staff alone, never open to everyone.
    const [pickRow] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, pick.pageId));
    assert.ok(pickRow?.published);
    const straySlug = `courses/${slug}/stray`;
    systemPages.push(straySlug);
    const strayWords = JSON.parse(
      JSON.stringify(pickRow.published).replaceAll(
        words("Pick a customer"),
        words("A stray page"),
      ),
    );
    await db.insert(schema.pages).values({
      id: crypto.randomUUID(),
      slug: straySlug,
      title: "A stray page",
      content: strayWords.content,
      published: strayWords,
      publishedAt: new Date(),
    });
    for (const cookie of [undefined, reader.cookie]) {
      const stray = await shown(`/${straySlug}`, cookie);
      assert.doesNotMatch(stray.json, new RegExp(words("A stray page")));
      assert.equal(stray.body.page.noindex, true);
    }
    assert.match(
      (await shown(`/${straySlug}`, admin.cookie)).json,
      new RegExp(words("A stray page")),
    );
    assert.equal((await listedPaths()).includes(`/${straySlug}`), false);
    await db.delete(schema.pages).where(eq(schema.pages.slug, straySlug));

    // The course page and the list: public, with the published outline.
    const course = await shown(`/courses/${slug}`);
    assert.equal(course.cache, "public, max-age=60");
    assert.equal(course.body.course.kind, "course");
    assert.equal(course.body.course.course.totals.lessons, 3);
    assert.equal(course.body.course.course.totals.previews, 1);
    assert.deepEqual(
      course.body.course.course.modules.map(
        (module: { title: string }) => module.title,
      ),
      ["Start", "Grow"],
    );
    const list = await shown("/courses");
    assert.ok(
      list.body.course.courses.some(
        (one: { slug: string }) => one.slug === slug,
      ),
    );

    // A preview lesson is open to everyone, kept like any page.
    const preview = await shown(`/${intro.slug}`);
    assert.match(preview.json, new RegExp(words("Welcome")));
    assert.equal(preview.cache, "public, max-age=60");
    assert.equal(preview.body.course.kind, "lesson");
    assert.equal(preview.body.course.lesson.id, intro.id);

    // Any other lesson is sealed on the server for anyone without Pro.
    for (const cookie of [undefined, reader.cookie]) {
      const sealed = await shown(`/${pick.slug}`, cookie);
      assert.doesNotMatch(sealed.json, new RegExp(words("Pick a customer")));
      const seal = Object.values(sealed.tree).find(
        (node) => node.props?.sealed,
      );
      assert.equal(seal?.props.course, created.id);
      assert.equal(sealed.body.paywalled, true);
      const html = await visit(`/${pick.slug}`, cookie);
      assert.doesNotMatch(html.html, new RegExp(words("Pick a customer")));
      assert.match(html.html, /\[sealed\]/);
    }
    assert.equal(
      (await shown(`/${pick.slug}`)).cache,
      "public, max-age=0, must-revalidate",
    );
    // The reader's progress says what opens it; their writes are refused.
    const readerProgress = await ok(
      await call("GET", `/api/courses/${slug}/progress`, reader.cookie),
    );
    assert.equal(readerProgress.state, "plan");
    assert.deepEqual(readerProgress.plans, ["pro"]);
    assert.equal(
      (
        await call(
          "POST",
          `/api/courses/lessons/${pick.id}/open`,
          reader.cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (await call("POST", `/api/courses/lessons/${pick.id}/open`)).status,
      401,
    );
    const signedOut = await ok(
      await call("GET", `/api/courses/${slug}/progress`),
    );
    assert.equal(signedOut.state, "sign-in");
    // The read-only demo anyone opens from a feature page (PRD 106) can't
    // keep progress, so it learns as a signed-out visitor: nothing for the
    // player to save, and so no save to refuse.
    const demo = await signup("course-demo");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, demo.id));
    assert.deepEqual(
      await ok(await call("GET", `/api/courses/${slug}/progress`, demo.cookie)),
      signedOut,
    );
    // Reading a preview saves their place but doesn't enrol them.
    const previewed = await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${intro.id}/progress`,
        reader.cookie,
        { seconds: 12 },
      ),
    );
    assert.equal(previewed.enrolled, false);
    assert.equal(previewed.positions[intro.id], 12);

    // The member: the lesson whole, for them alone.
    const open = await shown(`/${pick.slug}`, member.cookie);
    assert.match(open.json, new RegExp(words("Pick a customer")));
    assert.equal(open.cache, "private, no-store");
    const opened = await visit(`/${pick.slug}`, member.cookie);
    assert.match(opened.html, new RegExp(words("Pick a customer")));
    // Opening a lesson enrols them, once.
    const first = await ok(
      await call("POST", `/api/courses/lessons/${pick.id}/open`, member.cookie),
    );
    assert.equal(first.enrolled, true);
    assert.equal(first.state, "open");
    await ok(
      await call("POST", `/api/courses/lessons/${pick.id}/open`, member.cookie),
    );
    assert.equal((await eventsOf(member.id, "course.enrolled")).length, 1);
    const [enrolment] = await db
      .select()
      .from(schema.courseEnrolments)
      .where(eq(schema.courseEnrolments.userId, member.id));
    assert.equal(enrolment?.source, "plan");
    // Where the video was left: resume there.
    const moved = await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${pick.id}/progress`,
        member.cookie,
        { seconds: 42 },
      ),
    );
    assert.deepEqual(moved.resume, {
      lessonId: pick.id,
      path: `/${pick.slug}`,
      title: "Pick a customer",
      seconds: 42,
    });
    // Done with it: the next one is where to resume.
    const done = await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${pick.id}/progress`,
        member.cookie,
        { complete: true },
      ),
    );
    assert.deepEqual(done.completed, [pick.id]);
    assert.equal(done.resume.lessonId, loop.id);
    assert.equal(done.completedAt, null);
    for (const lesson of [intro, loop])
      await ok(
        await call(
          "PUT",
          `/api/courses/lessons/${lesson.id}/progress`,
          member.cookie,
          { complete: true },
        ),
      );
    const finished = await ok(
      await call("GET", `/api/courses/${slug}/progress`, member.cookie),
    );
    assert.equal(finished.completed.length, 3);
    assert.ok(finished.completedAt);
    // Finished again changes nothing.
    await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${loop.id}/progress`,
        member.cookie,
        { complete: true },
      ),
    );
    assert.equal((await eventsOf(member.id, "course.completed")).length, 1);
    assert.equal(
      (await eventsOf(member.id, "course.lesson_completed")).length,
      3,
    );
    // A lesson unticked: not finished until it's done again.
    const unticked = await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${loop.id}/progress`,
        member.cookie,
        { complete: false },
      ),
    );
    assert.equal(unticked.completed.length, 2);
    assert.equal(unticked.completedAt, null);
    const redone = await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${loop.id}/progress`,
        member.cookie,
        { complete: true },
      ),
    );
    assert.ok(redone.completedAt);
    // Counted once: unticking and ticking again sends nothing new.
    assert.equal((await eventsOf(member.id, "course.completed")).length, 1);
    assert.equal(
      (await eventsOf(member.id, "course.lesson_completed")).length,
      3,
    );

    // The plan lapses: sealed again, their progress kept for its return.
    await db
      .update(schema.subscriptions)
      .set({ status: "canceled", endedAt: new Date() })
      .where(eq(schema.subscriptions.id, `sub_${suffix}`));
    const lapsed = await shown(`/${pick.slug}`, member.cookie);
    assert.doesNotMatch(lapsed.json, new RegExp(words("Pick a customer")));
    const kept = await ok(
      await call("GET", `/api/courses/${slug}/progress`, member.cookie),
    );
    assert.equal(kept.state, "plan");
    assert.equal(kept.completed.length, 3);

    // An admin taking it is tracked, never granted it.
    await ok(
      await call("POST", `/api/courses/lessons/${pick.id}/open`, admin.cookie),
    );
    const [staff] = await db
      .select()
      .from(schema.courseEnrolments)
      .where(eq(schema.courseEnrolments.userId, admin.id));
    assert.equal(staff?.source, "staff");

    // Free with email: the account's address, double opt-in. A save of
    // the access alone leaves the details as they were.
    const emailOnly = await ok(
      await call("PUT", `/api/admin/courses/${created.id}`, admin.cookie, {
        access: { free: false, email: true, plans: [], feature: null },
      }),
    );
    assert.equal(emailOnly.summary, "Ship your first loop.");
    assert.equal(emailOnly.status, "published");
    // An account whose own address isn't verified proves nothing: signed
    // up with a confirmed subscriber's address, it still verifies first,
    // nothing is sent, and it isn't enrolled.
    const readerState = async () =>
      (
        await ok(
          await call("GET", `/api/courses/${slug}/progress`, reader.cookie),
        )
      ).state;
    await db.insert(schema.subscribers).values({
      id: crypto.randomUUID(),
      email: reader.email,
      status: "confirmed",
      source: "test",
      confirmTokenHash: crypto.randomUUID(),
      unsubscribeTokenHash: crypto.randomUUID(),
    });
    assert.equal(await readerState(), "verify");
    assert.doesNotMatch(
      (await shown(`/${pick.slug}`, reader.cookie)).json,
      new RegExp(words("Pick a customer")),
    );
    const unverified = await ok(
      await call("POST", `/api/courses/${slug}/join`, reader.cookie, {
        consent: "Email me the course and the newsletter.",
        elapsedMs: 5000,
      }),
    );
    assert.equal(unverified.state, "verify");
    const readerEnrolments = () =>
      db
        .select()
        .from(schema.courseEnrolments)
        .where(
          and(
            eq(schema.courseEnrolments.userId, reader.id),
            eq(schema.courseEnrolments.courseId, created.id),
          ),
        );
    assert.equal((await readerEnrolments()).length, 0);
    await db
      .delete(schema.subscribers)
      .where(eq(schema.subscribers.email, reader.email));
    const verify = (emailVerified: boolean) =>
      db
        .update(schema.user)
        .set({ emailVerified })
        .where(eq(schema.user.id, reader.id));
    await verify(true);
    assert.equal(await readerState(), "email");
    const sent = await ok(
      await call("POST", `/api/courses/${slug}/join`, reader.cookie, {
        consent: "Email me the course and the newsletter.",
        elapsedMs: 5000,
      }),
    );
    assert.equal(sent.state, "email-sent");
    assert.equal(
      (
        await ok(
          await call("GET", `/api/courses/${slug}/progress`, reader.cookie),
        )
      ).state,
      "email-sent",
    );
    // Still sealed until they confirm.
    assert.doesNotMatch(
      (await shown(`/${pick.slug}`, reader.cookie)).json,
      new RegExp(words("Pick a customer")),
    );
    await db
      .update(schema.subscribers)
      .set({ status: "confirmed" })
      .where(eq(schema.subscribers.email, reader.email));
    const confirmed = await ok(
      await call("GET", `/api/courses/${slug}/progress`, reader.cookie),
    );
    assert.equal(confirmed.state, "open");
    assert.match(
      (await shown(`/${pick.slug}`, reader.cookie)).json,
      new RegExp(words("Pick a customer")),
    );
    const joined = await ok(
      await call("POST", `/api/courses/${slug}/join`, reader.cookie, {
        consent: "Email me the course and the newsletter.",
      }),
    );
    assert.equal(joined.state, "open");
    // Opening a lesson enrols them by email; that grant, and the confirmed
    // address, hold only while the account's address is verified.
    await ok(
      await call("POST", `/api/courses/lessons/${pick.id}/open`, reader.cookie),
    );
    assert.equal((await readerEnrolments())[0]?.source, "email");
    await verify(false);
    assert.doesNotMatch(
      (await shown(`/${pick.slug}`, reader.cookie)).json,
      new RegExp(words("Pick a customer")),
    );
    assert.equal(await readerState(), "verify");
    await verify(true);

    // The sitemap lists the course, and the preview, not a locked lesson.
    await ok(
      await call("PUT", `/api/admin/courses/${created.id}`, admin.cookie, {
        access: { free: false, email: false, plans: ["pro"], feature: null },
      }),
    );
    const sitemap = await (await call("GET", "/sitemap.xml")).text();
    assert.match(sitemap, new RegExp(`/courses/${slug}<`));
    assert.match(sitemap, new RegExp(`/${intro.slug}<`));
    assert.doesNotMatch(sitemap, new RegExp(`/${pick.slug}<`));

    // A lesson renamed inline renames its page's draft; set as a preview.
    await ok(
      await call(
        "PUT",
        `/api/admin/courses/${created.id}/lessons/${loop.id}`,
        admin.cookie,
        { title: "Build a growth loop", preview: true },
      ),
    );
    const loopPage = await ok(
      await call("GET", `/api/admin/pages/${loop.pageId}`, admin.cookie),
    );
    assert.equal(loopPage.title, "Build a growth loop");

    // Every lesson exactly once, or the outline is refused.
    assert.equal(
      (
        await call(
          "PUT",
          `/api/admin/courses/${created.id}/outline`,
          admin.cookie,
          {
            modules: [
              { id: start.id, title: "Start", lessons: [intro.id] },
              { id: grow.id, title: "Grow", lessons: [loop.id] },
            ],
          },
        )
      ).status,
      409,
    );
    const reordered = await ok(
      await call(
        "PUT",
        `/api/admin/courses/${created.id}/outline`,
        admin.cookie,
        {
          modules: [
            { id: start.id, title: "Start", lessons: [pick.id, intro.id] },
            { id: grow.id, title: "Grow", lessons: [loop.id] },
          ],
        },
      ),
    );
    assert.deepEqual(
      reordered.modules[0].lessons.map((one: { id: string }) => one.id),
      [pick.id, intro.id],
    );
    assert.equal(
      (await audits(created.id)).some(
        (row) => row.action === "course.outline_updated",
      ),
      true,
    );

    // A new address moves the lessons; the old ones redirect.
    const newSlug = `ship-${suffix}`;
    await ok(
      await call("PUT", `/api/admin/courses/${created.id}`, admin.cookie, {
        slug: newSlug,
      }),
    );
    const followed = await ok(
      await call(
        "GET",
        `/api/pages/moved?path=${encodeURIComponent(`/${pick.slug}`)}`,
      ),
    );
    assert.equal(followed.to, `/courses/${newSlug}/pick-a-customer`);
    // The course's own old address follows it too.
    const courseMoved = await ok(
      await call("GET", `/api/pages/moved?path=/courses/${slug}`),
    );
    assert.equal(courseMoved.to, `/courses/${newSlug}`);
    assert.equal(
      (await shown(`/courses/${newSlug}/welcome`)).body.course.lesson.id,
      intro.id,
    );

    // The agent tools: reads for admins, writes off until turned on.
    const tool = (name: string, cookie: string, input: unknown = {}) =>
      call("POST", `/api/agent/tools/${name}`, cookie, { input });
    assert.equal((await tool("get_course", reader.cookie)).status, 403);
    const agentCourse = await ok(
      await tool("get_course", admin.cookie, { course: newSlug }),
    );
    assert.equal(agentCourse.result.modules[0].lessons.length, 2);
    assert.equal(
      (await tool("create_course", admin.cookie, { title: "Agent's" })).status,
      404,
    );
    for (const name of ["create_course", "add_lesson"])
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, admin.cookie, {
          enabled: true,
        }),
      );
    const agentCreated = await ok(
      await tool("create_course", admin.cookie, {
        title: `Agent's course ${suffix}`,
        summary: "Written by an agent.",
        modules: ["Start here", "Go further"],
      }),
    );
    courseIds.push(agentCreated.result.id);
    assert.deepEqual(
      agentCreated.result.modules.map((one: { title: string }) => one.title),
      ["Start here", "Go further"],
    );
    const agentLesson = await ok(
      await tool("add_lesson", admin.cookie, {
        courseId: agentCreated.result.id,
        moduleId: agentCreated.result.modules[1].id,
        title: "First steps",
      }),
    );
    assert.match(agentLesson.result.lesson.editor, /^\/admin\/pages\//);
    assert.equal(
      agentLesson.result.lesson.moduleId,
      agentCreated.result.modules[1].id,
    );
    assert.equal(
      (await audits(agentLesson.result.lesson.id))[0]?.action,
      "course.lesson_added",
    );

    // A lesson's chapters (PRD 128): set by an admin, sorted, on the page
    // for everyone; set again by an agent with times as it writes them.
    const lessonUrl = `/api/admin/courses/${created.id}/lessons/${intro.id}`;
    const chaptered = await ok(
      await call("PUT", lessonUrl, admin.cookie, {
        chapters: [
          { at: 135, title: "Pricing" },
          { at: 0, title: " Welcome " },
        ],
      }),
    );
    const chaptersOf = (course: {
      modules: { lessons: { id: string; chapters?: unknown }[] }[];
    }) =>
      course.modules
        .flatMap((module) => module.lessons)
        .find((one) => one.id === intro.id)?.chapters;
    const sorted = [
      { at: 0, title: "Welcome" },
      { at: 135, title: "Pricing" },
    ];
    assert.deepEqual(chaptersOf(chaptered), sorted);
    assert.deepEqual(
      (await shown(`/courses/${newSlug}/welcome`)).body.course.lesson.chapters,
      sorted,
    );
    // A lesson without chapters sends none.
    assert.equal(
      "chapters" in
        (await shown(`/courses/${newSlug}/pick-a-customer`, admin.cookie)).body
          .course.lesson,
      false,
    );
    for (const chapters of [
      [
        { at: 10, title: "One" },
        { at: 10, title: "Two" },
      ],
      [{ at: 5, title: "" }],
      [{ at: -1, title: "Before" }],
    ])
      assert.equal(
        (await call("PUT", lessonUrl, admin.cookie, { chapters })).status,
        400,
      );
    assert.equal(
      (await call("PUT", lessonUrl, reader.cookie, { chapters: [] })).status,
      403,
    );
    const setChapters = {
      course: newSlug,
      lessonId: intro.id,
      chapters: [
        { at: "1:02:03", title: "The long tail" },
        { at: 0, title: "Welcome" },
        { at: "2:15", title: "Pricing on value" },
      ],
    };
    assert.equal(
      (await tool("set_lesson_chapters", admin.cookie, setChapters)).status,
      404,
    );
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/set_lesson_chapters",
        admin.cookie,
        { enabled: true },
      ),
    );
    assert.equal(
      (await tool("set_lesson_chapters", reader.cookie, setChapters)).status,
      403,
    );
    const agentChapters = await ok(
      await tool("set_lesson_chapters", admin.cookie, setChapters),
    );
    assert.deepEqual(agentChapters.result.lesson.chapters, [
      { at: 0, title: "Welcome" },
      { at: 135, title: "Pricing on value" },
      { at: 3723, title: "The long tail" },
    ]);
    assert.equal(
      agentChapters.result.lesson.path,
      `/courses/${newSlug}/welcome`,
    );
    // The admin's save is in the audit log as sent; the agent's says how many.
    const chapterAudit = (await audits(intro.id)).find(
      (row) =>
        row.action === "course.lesson_updated" &&
        typeof (row.details as { chapters?: unknown } | null)?.chapters ===
          "number",
    );
    assert.equal(
      (chapterAudit?.details as { courseId?: string } | null)?.courseId,
      created.id,
    );
    assert.equal(
      (chapterAudit?.details as { chapters?: number } | null)?.chapters,
      3,
    );
    const twice = await tool("set_lesson_chapters", admin.cookie, {
      ...setChapters,
      chapters: [
        { at: "2:15", title: "One" },
        { at: 135, title: "Two" },
      ],
    });
    assert.equal(twice.status, 400);
    // An empty list takes them away.
    await ok(
      await tool("set_lesson_chapters", admin.cookie, {
        ...setChapters,
        chapters: [],
      }),
    );
    assert.equal(
      "chapters" in
        (await shown(`/courses/${newSlug}/welcome`)).body.course.lesson,
      false,
    );

    // A module with lessons can't be deleted out from under them.
    const [here, further] = agentCreated.result.modules as {
      id: string;
      title: string;
    }[];
    assert.ok(here && further);
    await assert.rejects(
      db
        .delete(schema.courseModules)
        .where(eq(schema.courseModules.id, further.id)),
    );
    // A lesson added while an outline drops its module: one of them wins,
    // and no page is left in the course's folder without its lesson.
    const [racing, dropping] = await Promise.all([
      call(
        "POST",
        `/api/admin/courses/${agentCreated.result.id}/lessons`,
        admin.cookie,
        { moduleId: further.id, title: "Racing" },
      ),
      call(
        "PUT",
        `/api/admin/courses/${agentCreated.result.id}/outline`,
        admin.cookie,
        {
          modules: [
            {
              id: here.id,
              title: here.title,
              lessons: [agentLesson.result.lesson.id],
            },
          ],
        },
      ),
    ]);
    assert.ok([201, 404].includes(racing.status), String(racing.status));
    assert.ok([200, 409].includes(dropping.status), String(dropping.status));
    assert.notEqual(racing.status === 201, dropping.status === 200);
    const [agentRow] = await db
      .select({ slug: schema.courses.slug })
      .from(schema.courses)
      .where(eq(schema.courses.id, agentCreated.result.id));
    const folder = await db
      .select({ page: schema.pages.id, lesson: schema.courseLessons.id })
      .from(schema.pages)
      .leftJoin(
        schema.courseLessons,
        eq(schema.courseLessons.pageId, schema.pages.id),
      )
      .where(
        sql`starts_with(${schema.pages.slug}, ${`courses/${agentRow?.slug}/`})`,
      );
    assert.ok(folder.length >= 1);
    assert.equal(
      folder.every((row) => row.lesson !== null),
      true,
    );

    // Deleting a lesson deletes its page; deleting the course, the rest.
    await ok(
      await call(
        "DELETE",
        `/api/admin/courses/${created.id}/lessons/${loop.id}`,
        admin.cookie,
      ),
    );
    const [gone] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, loop.pageId));
    assert.equal(gone, undefined);
    const removed = await ok(
      await call("DELETE", `/api/admin/courses/${created.id}`, admin.cookie),
    );
    assert.equal(removed.lessons, 2);
    const left = await db
      .select()
      .from(schema.pages)
      .where(inArray(schema.pages.id, [intro.pageId, pick.pageId]));
    assert.equal(left.length, 0);
    assert.equal(
      (await audits(created.id)).some((row) => row.action === "course.deleted"),
      true,
    );
  } finally {
    template.close();
    rmSync(bundle, { recursive: true, force: true });
    await db
      .delete(schema.agentToolSettings)
      .where(
        inArray(schema.agentToolSettings.name, [
          "create_course",
          "add_lesson",
          "set_lesson_chapters",
        ]),
      );
    if (courseIds.length) {
      const lessonPages = await db
        .select({ id: schema.courseLessons.pageId })
        .from(schema.courseLessons)
        .where(inArray(schema.courseLessons.courseId, courseIds));
      await db
        .delete(schema.courses)
        .where(inArray(schema.courses.id, courseIds));
      if (lessonPages.length)
        await db.delete(schema.pages).where(
          inArray(
            schema.pages.id,
            lessonPages.map((page) => page.id),
          ),
        );
    }
    if (systemPages.length)
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.slug, systemPages));
    if (emails.length)
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.email, emails));
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    // The audit log is append-only; its rows stay.
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});

// The sample course on a new, empty database: the site patch adds it once,
// published, with its teacher from the answers library and its free lesson
// as the template has it (a place for its own clip, the worked examples, no
// chapters); again, nothing; and once an admin deletes it, it stays
// deleted. A site that had the course before gets the free lesson's worked
// examples once, only while the lesson is as the template or PRD 128's step
// left it (not saved since, still free, no chapters but the course tour's),
// with its old copy kept as a version and the tour's chapters cleared.
test("the site patch adds the sample course to a site without courses, once, and the free lesson's worked examples to one that had it", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const name = `courses_sample_${suffix}`;
  const base = process.env.TEST_DATABASE_URL ?? "";
  const url = new URL(base);
  url.pathname = `/${name}`;
  const server = createDatabase(base);
  try {
    await server.pool.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    await server.pool.end();
    if ((error as { code?: string }).code === "42501")
      return t.skip("the test database's user can't create databases");
    throw error;
  }
  try {
    await migrateDatabase(
      url.toString(),
      fileURLToPath(
        new URL("../../../../packages/db/drizzle", import.meta.url),
      ),
    );
    const fresh = createDatabase(url.toString());
    try {
      const { db } = fresh;
      const answers = async (tx: unknown) =>
        (await createAnswers(tx as Database).installTemplate(null)).created;
      const courses = (tx: unknown, options: { apply: boolean; at: Date }) =>
        installSampleCourse(tx as Database, { actorId: null, ...options });
      // The free lesson's worked examples, as the site patch runs them.
      const freeLesson = async (
        tx: unknown,
        options: { apply: boolean; at: Date },
      ) =>
        describeSampleFreeLesson(
          await updateSampleFreeLesson(tx as Database, options),
          options.apply,
        );
      const path = `/courses/${sampleCourse.slug}`;
      const dry = await runSitePatch(db, {
        apply: false,
        answers,
        courses,
        lessons: freeLesson,
      });
      assert.deepEqual(dry.courses, [path]);
      // The course comes with it, so there's nothing to say about it.
      assert.equal(dry.lessons, undefined);
      assert.match(
        describeSitePatch(dry.actions, { apply: false, ...dry }),
        /sample course would be added/,
      );
      assert.equal((await db.select().from(schema.courses)).length, 0);
      const applied = await runSitePatch(db, {
        apply: true,
        answers,
        courses,
        lessons: freeLesson,
      });
      assert.deepEqual(applied.courses, [path]);
      assert.equal(applied.lessons, undefined);
      const [row] = await db.select().from(schema.courses);
      assert.equal(row?.id, sampleCourseId);
      assert.equal(row?.status, "published");
      // Its teacher, from the answers library.
      const [teacher] = await db
        .select({ id: schema.authors.id })
        .from(schema.authors)
        .where(eq(schema.authors.slug, sampleCourse.teacher));
      assert.deepEqual(row?.teachers, [teacher?.id]);
      const lessons = await db.select().from(schema.courseLessons);
      const count = sampleCourse.modules.flatMap((one) => one.lessons).length;
      assert.equal(lessons.length, count);
      const pages = await db
        .select({ slug: schema.pages.slug, at: schema.pages.publishedAt })
        .from(schema.pages)
        .where(
          inArray(
            schema.pages.id,
            lessons.map((lesson) => lesson.pageId),
          ),
        );
      assert.equal(pages.length, count);
      for (const page of pages) assert.ok(page.at, page.slug);
      // Each lesson's page starts its history.
      const versions = await db
        .select({ id: schema.pageVersions.id })
        .from(schema.pageVersions)
        .where(
          inArray(
            schema.pageVersions.pageId,
            lessons.map((lesson) => lesson.pageId),
          ),
        );
      assert.equal(versions.length, count);
      // No lesson has chapters: none has a clip recorded yet, the free one
      // included.
      const template = sampleCourse.modules[0]?.lessons[0];
      const free = lessons.find((one) => one.id === template?.id);
      assert.ok(free && template);
      assert.equal(free.minutes, template.minutes);
      for (const lesson of lessons) assert.deepEqual(lesson.chapters, []);
      // The template's Course and Course list pages came with the patch.
      const system = await db
        .select({ slug: schema.pages.slug })
        .from(schema.pages)
        .where(inArray(schema.pages.slug, Object.values(coursePageSlugs)));
      assert.equal(system.length, 2);
      // In the audit log, as the site patch.
      const [entry] = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "course.created"));
      assert.equal(entry?.actorId, "site-patch");

      // Again: nothing to add, and the free lesson is the template's.
      const again = await runSitePatch(db, {
        apply: true,
        answers,
        courses,
        lessons: freeLesson,
      });
      assert.deepEqual(again.courses, []);
      assert.match(again.lessons ?? "", /it has the worked examples already/);
      assert.equal((await db.select().from(schema.courses)).length, 1);

      // A site that had the course before: its free lesson plays the
      // courses clip as a tour of the course, with its five chapters, as
      // the template or PRD 128's step left it.
      const tourCopy = {
        title: template.title,
        description: "A tour of the course page.",
        content: { ROOT: { type: { resolvedName: "Page" }, nodes: [] } },
      };
      const added = new Date("2026-12-01T09:00:00.000Z");
      const pageId = free.pageId;
      const asAdded = async (updatedAt = added) => {
        await db
          .update(schema.pages)
          .set({
            ...tourCopy,
            published: tourCopy,
            createdAt: added,
            updatedAt,
            updatedBy: null,
          })
          .where(eq(schema.pages.id, pageId));
        await db
          .update(schema.courseLessons)
          .set({
            preview: true,
            minutes: formerFreeLesson.minutes,
            chapters: formerFreeLesson.chapters,
          })
          .where(eq(schema.courseLessons.id, free.id));
      };
      const lessonLine = async () =>
        (await runSitePatch(db, { apply: false, answers, lessons: freeLesson }))
          .lessons ?? "";
      // As the template added it, a dry run would change it.
      await asAdded();
      assert.match(
        await lessonLine(),
        /gives the free lesson "Pick the customer you can win first" its worked examples and a place for its own clip, in place of the course tour and its 5 chapters/,
      );
      // Saved since it was added: the owner's.
      await asAdded(new Date(added.getTime() + 60_000));
      assert.match(
        await lessonLine(),
        /left as it is, because the sample lesson has been edited since it was added/,
      );
      // Paid since: the owner's too.
      await asAdded();
      await db
        .update(schema.courseLessons)
        .set({ preview: false })
        .where(eq(schema.courseLessons.id, free.id));
      assert.match(await lessonLine(), /isn't a free preview any more/);
      // Chapters an admin gave it: the owner's.
      await asAdded();
      await db
        .update(schema.courseLessons)
        .set({ chapters: [{ at: 0, title: "Welcome" }] })
        .where(eq(schema.courseLessons.id, free.id));
      assert.match(await lessonLine(), /has chapters of its own/);
      // A site PRD 128's step never reached: the old copy, no chapters.
      await asAdded();
      await db
        .update(schema.courseLessons)
        .set({ chapters: [] })
        .where(eq(schema.courseLessons.id, free.id));
      const plain = await lessonLine();
      assert.match(
        plain,
        /gives the free lesson "Pick the customer you can win first" its worked examples and a place for its own clip \(its old copy kept as a version\)/,
      );
      assert.doesNotMatch(plain, /course tour/);
      // As PRD 128's step left it: written by nobody, when its audit entry
      // says, its copy kept as a version. Saved at any other time, it's the
      // owner's.
      const video = new Date("2026-12-03T10:00:00.000Z");
      await asAdded(video);
      assert.match(await lessonLine(), /edited since it was added/);
      await db.transaction((tx) =>
        recordVersion(
          tx,
          {
            id: pageId,
            slug: template.slug,
            published: {
              title: template.title,
              description: template.description,
              content: template.content,
            },
            publishedAt: added,
          },
          tourCopy,
          { actorId: null, at: video },
        ),
      );
      await db.insert(schema.auditLog).values({
        id: crypto.randomUUID(),
        createdAt: video,
        actorId: "site-patch",
        actorEmail: "Site patch",
        action: "course.sample_lesson_video_added",
        targetType: "course",
        targetId: sampleCourseId,
        targetLabel: template.title,
        details: { sitePatch: true, lesson: free.id, page: pageId },
      });
      // Published or locked since by an admin names them without moving its
      // updated time: its words are still as PRD 128's step left them.
      const publisher = crypto.randomUUID();
      await db.insert(schema.user).values({
        id: publisher,
        name: "Publisher",
        email: `publisher-${publisher}@example.com`,
      });
      await db
        .update(schema.pages)
        .set({ updatedBy: publisher })
        .where(eq(schema.pages.id, pageId));
      const would = await runSitePatch(db, {
        apply: false,
        answers,
        lessons: freeLesson,
      });
      assert.match(
        describeSitePatch(would.actions, { apply: false, ...would }),
        /Courses: gives the free lesson "Pick the customer you can win first" its worked examples/,
      );
      // A dry run writes nothing.
      const [untouched] = await db
        .select({ chapters: schema.courseLessons.chapters })
        .from(schema.courseLessons)
        .where(eq(schema.courseLessons.id, free.id));
      assert.deepEqual(untouched?.chapters, formerFreeLesson.chapters);
      const versionsBefore = await db
        .select({ id: schema.pageVersions.id })
        .from(schema.pageVersions)
        .where(eq(schema.pageVersions.pageId, pageId));
      const gave = await runSitePatch(db, {
        apply: true,
        answers,
        lessons: freeLesson,
      });
      await db.delete(schema.user).where(eq(schema.user.id, publisher));
      assert.match(
        gave.lessons ?? "",
        /gave the free lesson .* in place of the course tour and its 5 chapters \(its old copy kept as a version\)/,
      );
      const [patched] = await db
        .select({
          chapters: schema.courseLessons.chapters,
          minutes: schema.courseLessons.minutes,
          content: schema.pages.content,
          published: schema.pages.published,
          description: schema.pages.description,
        })
        .from(schema.courseLessons)
        .innerJoin(
          schema.pages,
          eq(schema.pages.id, schema.courseLessons.pageId),
        )
        .where(eq(schema.courseLessons.id, free.id));
      assert.deepEqual(patched?.chapters, []);
      assert.equal(patched?.minutes, template.minutes);
      assert.equal(patched?.description, template.description);
      assert.deepEqual(patched?.content, template.content);
      assert.deepEqual(patched?.published?.content, template.content);
      // Its own clip's place, the tour gone.
      const demos = Object.values(patched?.content ?? {}).map(
        (node) => (node as { props?: { demo?: string } }).props?.demo,
      );
      assert.ok(demos.includes(sampleLessonClip(template.name)));
      assert.ok(!demos.includes("courses"));
      // The old copy is in its history to restore, the new one after it.
      const history = await db
        .select({ snapshot: schema.pageVersions.snapshot })
        .from(schema.pageVersions)
        .where(eq(schema.pageVersions.pageId, pageId))
        .orderBy(schema.pageVersions.number);
      assert.equal(history.length, versionsBefore.length + 1);
      assert.deepEqual(history.at(-2)?.snapshot, tourCopy);
      assert.deepEqual(history.at(-1)?.snapshot.content, template.content);
      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "course.sample_free_lesson_updated"));
      assert.equal(audits.length, 1);
      assert.equal(audits[0]?.actorId, "site-patch");
      assert.equal(audits[0]?.targetId, sampleCourseId);
      assert.equal(audits[0]?.details.chaptersCleared, 5);
      // Again: it's the template's now.
      assert.match(await lessonLine(), /it was updated before/);
      // Once: put back as it was, it isn't changed again.
      await asAdded();
      assert.match(await lessonLine(), /it was updated before/);
      await runSitePatch(db, { apply: true, answers, lessons: freeLesson });
      assert.equal(
        (
          await db
            .select({ id: schema.auditLog.id })
            .from(schema.auditLog)
            .where(
              eq(schema.auditLog.action, "course.sample_free_lesson_updated"),
            )
        ).length,
        1,
      );

      // An admin deletes it: it isn't added back.
      await db.delete(schema.courses);
      await db.insert(schema.auditLog).values({
        id: crypto.randomUUID(),
        actorId: `admin_${suffix}`,
        actorEmail: "admin@example.test",
        action: "course.deleted",
        targetType: "course",
        targetId: sampleCourseId,
      });
      await db.delete(schema.pages).where(
        inArray(
          schema.pages.id,
          lessons.map((lesson) => lesson.pageId),
        ),
      );
      const after = await runSitePatch(db, { apply: false, answers, courses });
      assert.deepEqual(after.courses, []);
    } finally {
      await fresh.pool.end();
    }
  } finally {
    await server.pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await server.pool.end();
  }
});
