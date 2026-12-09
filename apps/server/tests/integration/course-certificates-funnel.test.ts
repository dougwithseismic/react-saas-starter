import assert from "node:assert/strict";
import test from "node:test";
import {
  type CourseFunnel,
  type CourseProgress,
  certificateLimits,
  coursePageSlugs,
  type OwnCertificate,
  type PublicCertificate,
} from "@repo/contracts";
import { and, count, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createEventStore } from "../../src/modules/analytics/store.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

/*
 * A course proves itself (PRD 99, part B2), against a database: a
 * certificate is issued only to someone who finished, on a course that
 * gives them, and its public link (page JSON, PDF and image) says what the
 * certificate says and nothing private; an unknown or malformed link is a
 * 404 and a removed student's stops answering. Finishing means every lesson
 * published now, so a lesson added later holds a certificate back until
 * it's done (and unticking one doesn't); two first asks at once leave the
 * second's name on it; the longest name allowed is drawn whole. The
 * completion funnel counts a seeded course's students step by step, names
 * the lesson most of them stop at and follows the window; revenue counts
 * the subscriptions the course's own offer started. The course page is an A/B test target whose
 * enrolments convert, and course_funnel is a read-only agent tool.
 */

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const day = 86_400_000;

type Tree = Record<
  string,
  { type?: { resolvedName?: string }; props: Record<string, unknown> }
>;

test("courses prove themselves: certificates, the funnel, revenue, tests and the agent tool", {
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
  const courseIds: string[] = [];
  const systemPages: string[] = [];
  const experimentIds: string[] = [];
  const eventIds: string[] = [];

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
    return { cookie, id: result.user.id as string, email, name };
  }

  try {
    const admin = await signup("b2-admin");
    const finisher = await signup("b2-finisher");
    const second = await signup("b2-second");
    const third = await signup("b2-third");
    const opener = await signup("b2-opener");
    const added = await signup("b2-added");
    const visitor = await signup("b2-visitor");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const before = await db
      .select({ slug: schema.pages.slug })
      .from(schema.pages)
      .where(inArray(schema.pages.slug, Object.values(coursePageSlugs)));
    const had = new Set(before.map((row) => row.slug));
    await ok(await call("POST", "/api/admin/course-pages", admin.cookie));
    for (const slug of Object.values(coursePageSlugs))
      if (!had.has(slug)) systemPages.push(slug);

    // The course: free, three lessons, certificates off to begin with.
    const slug = `proves-${suffix}`;
    const created = await ok(
      await call("POST", "/api/admin/courses", admin.cookie, {
        title: "Proves itself",
        slug,
      }),
      201,
    );
    courseIds.push(created.id);
    assert.equal(created.certificates, false);
    const moduleId = created.modules[0].id;
    const add = async (title: string) =>
      (
        await ok(
          await call(
            "POST",
            `/api/admin/courses/${created.id}/lessons`,
            admin.cookie,
            { moduleId, title, minutes: 10 },
          ),
          201,
        )
      ).lesson as { id: string; pageId: string; slug: string };
    const one = await add("Lesson one");
    const two = await add("Lesson two");
    const three = await add("Lesson three");
    for (const lesson of [one, two, three])
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${lesson.pageId}/publish`,
          admin.cookie,
        ),
      );
    const draft = await ok(
      await call("GET", `/api/admin/courses/${created.id}`, admin.cookie),
    );
    await ok(
      await call("PUT", `/api/admin/courses/${created.id}`, admin.cookie, {
        status: "published",
        access: { free: true, email: false, plans: [], feature: null },
        baseUpdatedAt: draft.updatedAt,
      }),
    );

    const open = (lessonId: string, cookie: string) =>
      call("POST", `/api/courses/lessons/${lessonId}/open`, cookie);
    const complete = (lessonId: string, cookie: string) =>
      call("PUT", `/api/courses/lessons/${lessonId}/progress`, cookie, {
        complete: true,
      });
    // The finisher does all three; two more do the first; one opens it
    // and stops; one is added by the admin and never starts; the admin
    // takes it too (staff, never counted).
    for (const lesson of [one, two, three]) {
      await ok(await open(lesson.id, finisher.cookie));
      await ok(await complete(lesson.id, finisher.cookie));
    }
    for (const student of [second, third]) {
      await ok(await open(one.id, student.cookie));
      await ok(await complete(one.id, student.cookie));
    }
    await ok(await open(one.id, opener.cookie));
    await ok(
      await call(
        "POST",
        `/api/admin/courses/${created.id}/students`,
        admin.cookie,
        { email: added.email },
      ),
    );
    await ok(await open(one.id, admin.cookie));
    await ok(await complete(one.id, admin.cookie));

    // --- Certificates --------------------------------------------------
    const issue = (cookie?: string, body: unknown = {}) =>
      call("POST", `/api/courses/${slug}/certificate`, cookie, body);
    // Signed out: sign in. Off on the course: refused even to the finisher.
    assert.equal((await issue()).status, 401);
    assert.equal((await issue(finisher.cookie)).status, 403);
    const current = await ok(
      await call("GET", `/api/admin/courses/${created.id}`, admin.cookie),
    );
    // Only an admin turns them on, and it's audited.
    assert.equal(
      (
        await call("PUT", `/api/admin/courses/${created.id}`, second.cookie, {
          certificates: true,
        })
      ).status,
      403,
    );
    const turnedOn = await ok(
      await call("PUT", `/api/admin/courses/${created.id}`, admin.cookie, {
        certificates: true,
        baseUpdatedAt: current.updatedAt,
      }),
    );
    assert.equal(turnedOn.certificates, true);
    const [audited] = await db
      .select({ n: count() })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, created.id),
          eq(schema.auditLog.action, "course.updated"),
        ),
      );
    assert.ok((audited?.n ?? 0) >= 1);
    // Not finished: not yet. Never enrolled: not yet either.
    const unfinished = await issue(second.cookie);
    assert.equal(unfinished.status, 409);
    assert.equal((await issue(visitor.cookie)).status, 409);
    assert.equal(
      (
        await call(
          "POST",
          `/api/courses/nope-${suffix}/certificate`,
          finisher.cookie,
          {},
        )
      ).status,
      404,
    );
    // Finished: issued with the account's name, once.
    const issued = await ok<OwnCertificate>(await issue(finisher.cookie));
    assert.equal(issued.name, finisher.name);
    assert.match(issued.id, /^[A-Za-z0-9_-]{22}$/);
    const again = await ok<OwnCertificate>(await issue(finisher.cookie));
    assert.equal(again.id, issued.id);
    // A blank name is refused; another name changes it on the same link.
    assert.equal((await issue(finisher.cookie, { name: "  " })).status, 400);
    const renamed = await ok<OwnCertificate>(
      await issue(finisher.cookie, { name: "Ada Lovelace" }),
    );
    assert.equal(renamed.id, issued.id);
    assert.equal(renamed.name, "Ada Lovelace");
    // It's in their progress, and only theirs.
    const progress = await ok<CourseProgress>(
      await call("GET", `/api/courses/${slug}/progress`, finisher.cookie),
    );
    assert.deepEqual(progress.certificate, renamed);
    const others = await ok<CourseProgress>(
      await call("GET", `/api/courses/${slug}/progress`, second.cookie),
    );
    assert.equal(others.certificate ?? null, null);

    // The public link: what it says, and nothing private.
    const shown = await call("GET", `/api/certificates/${issued.id}`);
    const certificate = await ok<PublicCertificate>(shown);
    assert.match(shown.headers.get("x-robots-tag") ?? "", /noindex/);
    assert.equal(certificate.name, "Ada Lovelace");
    assert.equal(certificate.course.title, "Proves itself");
    assert.equal(certificate.course.path, `/courses/${slug}`);
    assert.equal(certificate.lessons, 3);
    assert.equal(certificate.minutes, 30);
    assert.equal(certificate.site.url, env.APP_ORIGIN);
    const publicJson = JSON.stringify(certificate);
    for (const secret of [
      finisher.email,
      finisher.id,
      created.id,
      "email",
      "userId",
      "enrolment",
    ])
      assert.ok(!publicJson.includes(secret), `leaks ${secret}`);
    const [enrolmentRow] = await db
      .select({ id: schema.courseEnrolments.id })
      .from(schema.courseEnrolments)
      .where(
        and(
          eq(schema.courseEnrolments.userId, finisher.id),
          eq(schema.courseEnrolments.courseId, created.id),
        ),
      );
    assert.ok(enrolmentRow);
    assert.ok(!publicJson.includes(enrolmentRow.id));
    // The PDF and the image, cached by ETag.
    const pdf = await call("GET", `/api/certificates/${issued.id}/pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
    const pdfBytes = Buffer.from(await pdf.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString("latin1"), "%PDF-");
    assert.ok(!pdfBytes.toString("latin1").includes(finisher.email));
    const etag = pdf.headers.get("etag");
    assert.ok(etag);
    const unchanged = await call(
      "GET",
      `/api/certificates/${issued.id}/pdf`,
      undefined,
      undefined,
      { "if-none-match": etag },
    );
    assert.equal(unchanged.status, 304);
    const image = await call("GET", `/api/certificates/${issued.id}/image`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/png");
    const png = Buffer.from(await image.arrayBuffer());
    assert.deepEqual(
      [...png.subarray(0, 8)],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    );
    // Drawn already, so asking again doesn't count against the address's
    // limit of 30 drawings a minute: a widely shared link keeps answering
    // link previews.
    for (let n = 0; n < 35; n++)
      assert.equal(
        (
          await call(
            "GET",
            `/api/certificates/${issued.id}/image`,
            undefined,
            undefined,
            { [CLIENT_IP_HEADER]: "192.0.2.77" },
          )
        ).status,
        200,
      );
    // An unknown link, a malformed one, and their files: all 404.
    const unknown = "A".repeat(22);
    for (const path of [
      `/api/certificates/${unknown}`,
      `/api/certificates/${unknown}/pdf`,
      `/api/certificates/${unknown}/image`,
      "/api/certificates/not-a-certificate",
      `/api/certificates/${issued.id.slice(0, 21)}`,
      `/api/certificates/${issued.id}x/pdf`,
    ])
      assert.equal((await call("GET", path)).status, 404, path);

    // --- The completion funnel -------------------------------------------
    const funnelPath = `/api/admin/courses/${created.id}/funnel`;
    assert.equal((await call("GET", funnelPath)).status, 401);
    assert.equal((await call("GET", funnelPath, second.cookie)).status, 403);
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/courses/missing-${suffix}/funnel`,
          admin.cookie,
        )
      ).status,
      404,
    );
    // A window that isn't one of the three reads as 30 days, as Admin →
    // Analytics reads it.
    const odd = await ok<CourseFunnel>(
      await call("GET", `${funnelPath}?days=12`, admin.cookie),
    );
    assert.equal(odd.days, 30);
    const funnel = await ok<CourseFunnel>(
      await call("GET", funnelPath, admin.cookie),
    );
    const numbers = (data: CourseFunnel) =>
      data.steps.map((step) => [step.label, step.people, step.dropped]);
    assert.equal(funnel.days, null);
    assert.equal(funnel.since, null);
    assert.deepEqual(numbers(funnel), [
      ["Enrolled", 5, 0],
      ["Started", 4, 1],
      ["Lesson one", 3, 1],
      ["Lesson two", 1, 2],
      ["Lesson three", 1, 0],
      ["Completed", 1, 0],
    ]);
    assert.deepEqual(
      funnel.steps.map((step) => step.lessonId),
      [null, null, one.id, two.id, three.id, null],
    );
    assert.equal(funnel.steps[2]?.share, 3 / 5);
    // Most people stop at lesson two: 2 of the 3 who did lesson one.
    assert.deepEqual(funnel.dropOff, {
      lessonId: two.id,
      label: "Lesson two",
      dropped: 2,
      share: 2 / 3,
    });
    assert.equal(funnel.completion, 1 / 5);
    assert.equal(funnel.certificates, 1);
    assert.deepEqual(funnel.revenue.students, {
      plan: 0,
      free: 4,
      email: 0,
      admin: 1,
      purchase: 0,
    });
    assert.equal(funnel.revenue.subscriptions, 0);
    assert.deepEqual(funnel.revenue.mrr, []);

    // The window follows when people enrolled: one of them, 40 days ago.
    await db
      .update(schema.courseEnrolments)
      .set({ createdAt: new Date(Date.now() - 40 * day) })
      .where(
        and(
          eq(schema.courseEnrolments.userId, third.id),
          eq(schema.courseEnrolments.courseId, created.id),
        ),
      );
    const recent = await ok<CourseFunnel>(
      await call("GET", `${funnelPath}?days=30`, admin.cookie),
    );
    assert.equal(recent.days, 30);
    assert.ok(recent.since);
    assert.deepEqual(numbers(recent), [
      ["Enrolled", 4, 0],
      ["Started", 3, 1],
      ["Lesson one", 2, 1],
      ["Lesson two", 1, 1],
      ["Lesson three", 1, 0],
      ["Completed", 1, 0],
    ]);
    // A tie goes to the earlier lesson.
    assert.equal(recent.dropOff?.lessonId, one.id);
    assert.equal(recent.dropOff?.share, 1 / 3);

    // --- Revenue -----------------------------------------------------------
    // What the paywall's checkout records from Stripe's webhook, inserted
    // as the webhook would leave it (tests never call Stripe): two from
    // this course's offer (one a trial), one long ago, one on another
    // course, and an offer seen but not taken.
    const conversion = (
      path: string,
      properties: Record<string, string | number | boolean>,
      daysAgo: number,
      name = "paywall_converted",
    ) => {
      const id = crypto.randomUUID();
      eventIds.push(id);
      return {
        id,
        name,
        source: "server",
        userId: finisher.id,
        properties: { paywall: `pw-${suffix}`, path, ...properties },
        occurredAt: new Date(Date.now() - daysAgo * day),
      };
    };
    // A course's address counts only what was recorded there while it was
    // the course's (PRD 135), so the course was made before all of these.
    await db
      .update(schema.courses)
      .set({ createdAt: new Date(Date.now() - 90 * day) })
      .where(eq(schema.courses.id, created.id));
    await db
      .insert(schema.analyticsEvents)
      .values([
        conversion(
          `/courses/${slug}`,
          { currency: "usd", amount: 1500, trial: false },
          2,
        ),
        conversion(
          `/courses/${slug}/lesson-two`,
          { currency: "usd", amount: 0, trial: true },
          1,
        ),
        conversion(
          `/courses/${slug}`,
          { currency: "eur", amount: 900, trial: false },
          60,
        ),
        conversion(
          `/courses/${slug}-other`,
          { currency: "usd", amount: 5000, trial: false },
          1,
        ),
        conversion(`/courses/${slug}`, {}, 1, "paywall_shown"),
      ]);
    const earned = await ok<CourseFunnel>(
      await call("GET", funnelPath, admin.cookie),
    );
    assert.equal(earned.revenue.subscriptions, 3);
    assert.equal(earned.revenue.trials, 1);
    assert.deepEqual(earned.revenue.mrr, [
      { currency: "usd", amount: 1500 },
      { currency: "eur", amount: 900 },
    ]);
    const earnedRecently = await ok<CourseFunnel>(
      await call("GET", `${funnelPath}?days=30`, admin.cookie),
    );
    assert.equal(earnedRecently.revenue.subscriptions, 2);
    assert.equal(earnedRecently.revenue.trials, 1);
    assert.deepEqual(earnedRecently.revenue.mrr, [
      { currency: "usd", amount: 1500 },
    ]);

    // --- course_funnel: read only ----------------------------------------
    const tools = await ok<{
      tools: { name: string; writes: boolean; enabled: boolean }[];
    }>(await call("GET", "/api/admin/agent-tools", admin.cookie));
    const listed = tools.tools.find((tool) => tool.name === "course_funnel");
    assert.equal(listed?.writes, false);
    assert.equal(listed?.enabled, true);
    const tool = (cookie: string, input: unknown) =>
      call("POST", "/api/agent/tools/course_funnel", cookie, { input });
    assert.equal((await tool(second.cookie, { course: slug })).status, 403);
    const snapshot = async () => {
      const [courseRow] = await db
        .select({ updatedAt: schema.courses.updatedAt })
        .from(schema.courses)
        .where(eq(schema.courses.id, created.id));
      const tally = async (
        table:
          | typeof schema.courseEnrolments
          | typeof schema.courseCertificates
          | typeof schema.courseProgress,
      ) =>
        (
          await db
            .select({ n: count() })
            .from(table)
            .where(eq(table.courseId, created.id))
        )[0]?.n;
      const [audits] = await db
        .select({ n: count() })
        .from(schema.auditLog)
        .where(eq(schema.auditLog.targetId, created.id));
      return {
        updatedAt: courseRow?.updatedAt.toISOString(),
        enrolments: await tally(schema.courseEnrolments),
        certificates: await tally(schema.courseCertificates),
        progress: await tally(schema.courseProgress),
        audits: audits?.n,
      };
    };
    const beforeTool = await snapshot();
    const bySlug = await ok(await tool(admin.cookie, { course: slug }));
    assert.equal(bySlug.result.course.id, created.id);
    assert.equal(
      bySlug.result.course.analytics,
      `/admin/courses/${created.id}?tab=analytics`,
    );
    assert.deepEqual(bySlug.result.steps, earned.steps);
    assert.deepEqual(bySlug.result.dropOff, earned.dropOff);
    assert.deepEqual(bySlug.result.revenue, earned.revenue);
    const byId = await ok(
      await tool(admin.cookie, { course: created.id, days: 30 }),
    );
    assert.deepEqual(byId.result.steps, earnedRecently.steps);
    assert.equal(
      (await tool(admin.cookie, { course: `nope-${suffix}` })).status,
      404,
    );
    assert.equal(
      (await tool(admin.cookie, { course: slug, days: 12 })).status,
      400,
    );
    assert.deepEqual(await snapshot(), beforeTool);

    // --- A lesson published after they finished ------------------------------
    // Late does the three lessons, then a fourth is published: finishing
    // once isn't enough, it's every lesson published now.
    const late = await signup("b2-late");
    for (const lesson of [one, two, three]) {
      await ok(await open(lesson.id, late.cookie));
      await ok(await complete(lesson.id, late.cookie));
    }
    const four = await add("Lesson four");
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${four.pageId}/publish`,
        admin.cookie,
      ),
    );
    const progressFor = async (cookie: string) =>
      ok<CourseProgress>(
        await call("GET", `/api/courses/${slug}/progress`, cookie),
      );
    assert.equal((await progressFor(late.cookie)).everyLessonDone, false);
    const refused = await issue(late.cookie);
    assert.equal(refused.status, 409);
    assert.match(
      await refused.text(),
      /Finish every lesson to get the certificate/,
    );
    // The finisher's certificate stays, but no one has finished the course
    // as it is now, so the funnel's Completed is no one.
    assert.equal(
      (await ok<OwnCertificate>(await issue(finisher.cookie))).id,
      issued.id,
    );
    assert.equal((await progressFor(finisher.cookie)).everyLessonDone, false);
    const stepOf = (data: CourseFunnel, label: string) =>
      data.steps.find((step) => step.label === label)?.people;
    const longer = await ok<CourseFunnel>(
      await call("GET", funnelPath, admin.cookie),
    );
    assert.equal(stepOf(longer, "Lesson four"), 0);
    assert.equal(stepOf(longer, "Completed"), 0);
    assert.equal(longer.certificates, 1);
    // Done, then a lesson unticked: a lesson counts the first time, so
    // the certificate is theirs, with four lessons and the day of the last.
    await ok(await open(four.id, late.cookie));
    await ok(await complete(four.id, late.cookie));
    await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${two.id}/progress`,
        late.cookie,
        { complete: false },
      ),
    );
    const lateProgress = await progressFor(late.cookie);
    assert.equal(lateProgress.everyLessonDone, true);
    assert.ok(!lateProgress.completed.includes(two.id));
    const lateCertificate = await ok<OwnCertificate>(await issue(late.cookie));
    const lateShown = await ok<PublicCertificate>(
      await call("GET", `/api/certificates/${lateCertificate.id}`),
    );
    assert.equal(lateShown.lessons, 4);
    assert.equal(lateShown.minutes, 40);
    const [lastDone] = await db
      .select({ at: schema.courseProgress.firstCompletedAt })
      .from(schema.courseProgress)
      .where(
        and(
          eq(schema.courseProgress.userId, late.id),
          eq(schema.courseProgress.lessonId, four.id),
        ),
      );
    assert.equal(lateShown.completedAt, lastDone?.at?.toISOString());
    assert.equal(
      stepOf(
        await ok<CourseFunnel>(await call("GET", funnelPath, admin.cookie)),
        "Completed",
      ),
      1,
    );
    // The longest name allowed goes on it whole, and is drawn.
    const longest = `${"Ada Lovelace King ".repeat(7).slice(0, 119)}X`;
    assert.equal(longest.length, certificateLimits.name);
    assert.equal(
      (await ok<OwnCertificate>(await issue(late.cookie, { name: longest })))
        .name,
      longest,
    );
    assert.equal(
      (
        await ok<PublicCertificate>(
          await call("GET", `/api/certificates/${lateCertificate.id}`),
        )
      ).name,
      longest,
    );
    for (const kind of ["image", "pdf"]) {
      const file = await call(
        "GET",
        `/api/certificates/${lateCertificate.id}/${kind}`,
      );
      assert.equal(file.status, 200, kind);
      assert.ok((await file.arrayBuffer()).byteLength > 1000, kind);
    }

    // --- Two first asks at once: the second's name stands --------------------
    // Second finishes the course as it is now. Their ask is held at its
    // insert while another one (inserted here, not yet committed) issues
    // the certificate; once that commits, the held ask renames it, as
    // asking again with a name does, rather than answer with a name it
    // didn't ask for.
    for (const lesson of [two, three, four]) {
      await ok(await open(lesson.id, second.cookie));
      await ok(await complete(lesson.id, second.cookie));
    }
    const [secondEnrolment] = await db
      .select({ id: schema.courseEnrolments.id })
      .from(schema.courseEnrolments)
      .where(
        and(
          eq(schema.courseEnrolments.userId, second.id),
          eq(schema.courseEnrolments.courseId, created.id),
        ),
      );
    assert.ok(secondEnrolment);
    const raceId = Buffer.from(
      crypto.getRandomValues(new Uint8Array(16)),
    ).toString("base64url");
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(
        `insert into course_certificates (id, enrolment_id, course_id, name,
           course_title, teachers, lessons, minutes, completed_at, issued_at)
         values ($1, $2, $3, 'First Name', 'Proves itself', '[]'::jsonb, 4,
           40, now(), now())`,
        [raceId, secondEnrolment.id, created.id],
      );
      const held = issue(second.cookie, { name: "Second Name" });
      let waiting = false;
      for (let tries = 0; tries < 200 && !waiting; tries++) {
        const { rows } = await pool.query<{ n: number }>(
          `select count(*)::int as n from pg_stat_activity
           where wait_event_type = 'Lock'
             and query ilike 'insert into "course_certificates"%'`,
        );
        waiting = (rows[0]?.n ?? 0) > 0;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await client.query("commit");
      assert.ok(waiting, "the second ask waits at its insert");
      const answered = await ok<OwnCertificate>(await held);
      assert.equal(answered.id, raceId);
      assert.equal(answered.name, "Second Name");
    } finally {
      client.release();
    }

    // --- A removed student's certificate stops answering -------------------
    await ok(
      await call(
        "DELETE",
        `/api/admin/courses/${created.id}/students/${enrolmentRow.id}`,
        admin.cookie,
      ),
    );
    assert.equal(
      (await call("GET", `/api/certificates/${issued.id}`)).status,
      404,
    );

    // --- The course page as an A/B test target -------------------------------
    const [coursePage] = await db
      .select({ id: schema.pages.id, published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.slug, coursePageSlugs.course));
    assert.ok(coursePage?.published);
    const experiment = await ok<{
      id: string;
      variants: { id: string; key: string; content: Tree | null }[];
    }>(
      await call("POST", "/api/admin/experiments", admin.cookie, {
        name: `Course page ${suffix}`,
        kind: "page",
        pageId: coursePage.id,
        goal: {
          type: "events",
          match: "any",
          events: [{ name: "course.enrolled" }],
        },
      }),
      201,
    );
    experimentIds.push(experiment.id);
    const [control, variant] = experiment.variants;
    assert.ok(control && variant?.content);
    const content = structuredClone(variant.content);
    const outcomes = Object.values(content).find(
      (node) => node.type?.resolvedName === "CourseOutcomes",
    );
    assert.ok(outcomes);
    outcomes.props.heading = `What you'll walk away with ${suffix}`;
    await ok(
      await call(
        "PATCH",
        `/api/admin/experiments/${experiment.id}`,
        admin.cookie,
        {
          variants: [
            { ...control, content: undefined },
            { ...variant, content },
          ],
        },
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/experiments/${experiment.id}/action`,
        admin.cookie,
        { action: "start" },
      ),
    );
    // Every course's address runs it.
    const page = await ok<{ experiments: string[] }>(
      await call(
        "GET",
        `/api/pages?path=${encodeURIComponent(`/courses/${slug}`)}`,
      ),
    );
    assert.deepEqual(page.experiments, [experiment.id]);
    // A visitor's enrolment is the goal: assigned, then enrolled, converted.
    const assigned = await call(
      "POST",
      "/api/experiments/assign",
      visitor.cookie,
      { experimentIds: [experiment.id] },
    );
    const assignment = await ok<{
      assignments: { experimentId: string; key: string }[];
    }>(assigned);
    assert.equal(assignment.assignments[0]?.experimentId, experiment.id);
    const vid = assigned.headers
      .get("set-cookie")
      ?.match(/exp_vid=([^;]+)/)?.[1];
    assert.ok(vid);
    await ok(await open(one.id, `${visitor.cookie}; exp_vid=${vid}`));
    await events.flush();
    let converted: Date | null = null;
    for (let tries = 0; tries < 20 && !converted; tries++) {
      const [row] = await db
        .select({ convertedAt: schema.experimentAssignments.convertedAt })
        .from(schema.experimentAssignments)
        .where(
          and(
            eq(schema.experimentAssignments.experimentId, experiment.id),
            eq(schema.experimentAssignments.visitorId, vid),
          ),
        );
      converted = row?.convertedAt ?? null;
      if (!converted) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(converted, "enrolling converts the course page's test");
  } finally {
    await events.flush();
    if (experimentIds.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, experimentIds));
    if (eventIds.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.id, eventIds));
    if (users.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.userId, users));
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
            lessonPages.map((row) => row.id),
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
