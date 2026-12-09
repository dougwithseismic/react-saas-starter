import assert from "node:assert/strict";
import test from "node:test";
import {
  type CourseStudents,
  coursePageSlugs,
  dayStartAfter,
  type OfflinePlan,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

/*
 * What a save for offline may fetch (PRD 137), against a database: the plan
 * answers only a signed-in member the course is open to, never the demo;
 * it lists the published lessons open to them now, a module's alone when
 * asked, each with its page's version; a lesson still on a timer is listed
 * apart and its page comes back sealed; a draft lesson isn't listed; a
 * draft course is a 404; and once their enrolment ends, the plan refuses.
 */

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const day = 86_400_000;

type Tree = Record<string, { props: Record<string, unknown> }>;

test("saving a course for offline: what the plan lets a member fetch", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const users: string[] = [];
  const courseIds: string[] = [];
  const systemPages: string[] = [];

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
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
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  // biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
  async function ok<T = any>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function signup(name: string) {
    const email = `${name}-${suffix}@example.com`;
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
  const words = (title: string) => `The words of ${title} ${suffix}`;
  const shown = async (path: string, cookie: string) =>
    JSON.stringify(
      (
        await ok(
          await call(
            "GET",
            `/api/pages?path=${encodeURIComponent(path)}`,
            cookie,
          ),
        )
      ).page.content,
    );

  try {
    const admin = await signup("offline-admin");
    const member = await signup("offline-member");
    const stranger = await signup("offline-stranger");
    const demo = await signup("offline-demo");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    // The shared read-only demo (PRD 106).
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, demo.id));

    const before = await db
      .select({ slug: schema.pages.slug })
      .from(schema.pages)
      .where(inArray(schema.pages.slug, Object.values(coursePageSlugs)));
    const had = new Set(before.map((row) => row.slug));
    await ok(await call("POST", "/api/admin/course-pages", admin.cookie));
    for (const slug of Object.values(coursePageSlugs))
      if (!had.has(slug)) systemPages.push(slug);

    // A paid course in two modules: Start has a lesson open at once and
    // one 3 days after enrolment; Grow has one lesson and one left a draft.
    const slug = `offline-${suffix}`;
    const created = await ok(
      await call("POST", "/api/admin/courses", admin.cookie, {
        title: "Take it with you",
        slug,
      }),
      201,
    );
    courseIds.push(created.id);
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
    const [start, grow] = outlined.modules as { id: string }[];
    assert.ok(start && grow);
    const add = async (
      moduleId: string,
      title: string,
      extra: Record<string, unknown> = {},
    ) =>
      (
        await ok(
          await call(
            "POST",
            `/api/admin/courses/${created.id}/lessons`,
            admin.cookie,
            { moduleId, title, minutes: 5, ...extra },
          ),
          201,
        )
      ).lesson as { id: string; pageId: string; slug: string };
    const first = await add(start.id, "Pack light");
    const later = await add(start.id, "Day three", {
      release: { after: "enrolment", days: 3 },
    });
    const growing = await add(grow.id, "Grow on the road");
    const unpublished = await add(grow.id, "Still a draft");
    for (const lesson of [first, later, growing]) {
      const page = await ok(
        await call("GET", `/api/admin/pages/${lesson.pageId}`, admin.cookie),
      );
      const content = structuredClone(page.content) as Tree;
      const article = Object.values(content).find(
        (node) => typeof node.props?.markdown === "string",
      );
      assert.ok(article);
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
    const plan = `/api/courses/${slug}/offline`;

    // A draft course has no plan, for anyone.
    assert.equal((await call("GET", plan, member.cookie)).status, 404);
    const current = await ok(
      await call("GET", `/api/admin/courses/${created.id}`, admin.cookie),
    );
    await ok(
      await call("PUT", `/api/admin/courses/${created.id}`, admin.cookie, {
        status: "published",
        access: { free: false, email: false, plans: ["pro"], feature: null },
        baseUpdatedAt: current.updatedAt,
      }),
    );

    // Signed out, a stranger without the course, and the demo: refused.
    assert.equal((await call("GET", plan)).status, 401);
    assert.equal((await call("GET", plan, stranger.cookie)).status, 403);
    assert.equal((await call("GET", plan, demo.cookie)).status, 403);
    assert.equal(
      (
        await call(
          "GET",
          `/api/courses/nothing-${suffix}/offline`,
          member.cookie,
        )
      ).status,
      404,
    );

    // An admin enrols the member, as of yesterday.
    const base = `/api/admin/courses/${created.id}`;
    await ok(
      await call("POST", `${base}/students`, admin.cookie, {
        email: member.email,
      }),
    );
    const enrolledAt = new Date(Date.now() - day);
    await db
      .update(schema.courseEnrolments)
      .set({ createdAt: enrolledAt, lastActiveAt: enrolledAt })
      .where(
        and(
          eq(schema.courseEnrolments.userId, member.id),
          eq(schema.courseEnrolments.courseId, created.id),
        ),
      );

    const response = await call("GET", plan, member.cookie);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const whole = await ok<OfflinePlan>(response);
    assert.deepEqual(whole.course, {
      id: created.id,
      slug,
      title: "Take it with you",
      path: `/courses/${slug}`,
    });
    assert.equal(whole.module, null);
    // The lessons open now, in order; the timed one apart, with its date;
    // the draft in neither.
    assert.deepEqual(
      whole.lessons.map((lesson) => [lesson.id, lesson.moduleId]),
      [
        [first.id, start.id],
        [growing.id, grow.id],
      ],
    );
    assert.deepEqual(whole.timed, [
      {
        id: later.id,
        title: "Day three",
        opensAt: new Date(dayStartAfter(enrolledAt.getTime(), 3)).toISOString(),
      },
    ]);
    assert.ok(
      ![...whole.lessons, ...whole.timed].some(
        (lesson) => lesson.id === unpublished.id,
      ),
    );
    // Each lesson's version is when its page was last published.
    const [published] = await db
      .select({ at: schema.pages.publishedAt })
      .from(schema.pages)
      .where(eq(schema.pages.id, first.pageId));
    assert.equal(whole.lessons[0]?.version, published?.at?.toISOString());
    assert.equal(whole.lessons[0]?.path, `/${first.slug}`);
    assert.equal(whole.lessons[0]?.quiz, null);

    // What a save then fetches through the pages API: the listed lessons
    // whole, the timed one sealed.
    for (const lesson of whole.lessons) {
      assert.match(
        await shown(lesson.path, member.cookie),
        new RegExp(words(lesson.title)),
      );
    }
    assert.doesNotMatch(
      await shown(`/${later.slug}`, member.cookie),
      new RegExp(words("Day three")),
    );

    // One module: its lessons alone. A module it doesn't have is a 404.
    const one = await ok<OfflinePlan>(
      await call("GET", `${plan}?module=${grow.id}`, member.cookie),
    );
    assert.deepEqual(one.module, { id: grow.id, title: "Grow" });
    assert.deepEqual(
      one.lessons.map((lesson) => lesson.id),
      [growing.id],
    );
    assert.deepEqual(one.timed, []);
    assert.equal(one.outline, whole.outline);
    assert.equal(
      (await call("GET", `${plan}?module=nope-${suffix}`, member.cookie))
        .status,
      404,
    );

    // Republishing a lesson changes its version; renaming one changes the
    // outline, so every saved copy's syllabus is fetched again.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${first.pageId}/publish`,
        admin.cookie,
      ),
    );
    const republished = await ok<OfflinePlan>(
      await call("GET", plan, member.cookie),
    );
    assert.notEqual(republished.lessons[0]?.version, whole.lessons[0]?.version);
    assert.equal(republished.lessons[1]?.version, whole.lessons[1]?.version);
    const page = await ok(
      await call("GET", `/api/admin/pages/${growing.pageId}`, admin.cookie),
    );
    await ok(
      await call("PATCH", `/api/admin/pages/${growing.pageId}`, admin.cookie, {
        title: "Grow anywhere",
        content: page.content,
      }),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${growing.pageId}/publish`,
        admin.cookie,
      ),
    );
    const renamed = await ok<OfflinePlan>(
      await call("GET", plan, member.cookie),
    );
    assert.notEqual(renamed.outline, whole.outline);

    // Their enrolment ends: the plan refuses, and a save asking again is
    // removed.
    const students = await ok<CourseStudents>(
      await call("GET", `${base}/students`, admin.cookie),
    );
    const row = students.students.find((one) => one.userId === member.id);
    assert.ok(row);
    await ok(
      await call("DELETE", `${base}/students/${row.enrolmentId}`, admin.cookie),
    );
    assert.equal((await call("GET", plan, member.cookie)).status, 403);
  } finally {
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
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
