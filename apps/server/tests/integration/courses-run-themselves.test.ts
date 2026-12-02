import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type CourseProgress,
  type CourseStudents,
  coursePageSlugs,
  dayStartAfter,
  type FormDetail,
  type PublicForm,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createCourseMail } from "../../src/modules/courses/mail.js";
import { testIp } from "./client-ip.js";

/*
 * A course that runs itself (PRD 99, part B1), against a database: a
 * lesson that opens days after enrolment is sealed (the page API and the
 * server render) and says when it opens; cohort-timed lessons open for the
 * cohort's members only; a lesson completed by its quiz stays open after
 * a fail and completes on a pass, scored on the server with no answers in
 * the page; the Students and cohort routes are admins' only; and the
 * course emails go once each, however many runs or servers tick.
 */

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const day = 86_400_000;

// The web app's render bundle, as in courses.test.ts: each Article's words.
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

test("courses run themselves: timed release, cohorts, quizzes, students and emails", {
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
  const bundle = mkdtempSync(join(tmpdir(), "courses-b1-render-"));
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
  const app = createApp(db, auth, env);
  const users: string[] = [];
  const courseIds: string[] = [];
  const formIds: string[] = [];
  const systemPages: string[] = [];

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
  // Untyped by default, as courses.test.ts reads its answers.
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
  async function shown(path: string, cookie?: string) {
    const body = await ok(
      await call("GET", `/api/pages?path=${encodeURIComponent(path)}`, cookie),
    );
    return { body, json: JSON.stringify(body.page.content) };
  }
  async function visit(path: string, cookie?: string) {
    const response = await call("GET", path, cookie, undefined, {
      "X-Render-Request": "1",
    });
    return response.text();
  }
  const words = (title: string) => `The words of ${title} ${suffix}`;

  try {
    const admin = await signup("b1-admin");
    const early = await signup("b1-early");
    const member = await signup("b1-member");
    const loner = await signup("b1-loner");
    const joiner = await signup("b1-joiner");
    const quizzer = await signup("b1-quizzer");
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

    // The quiz: one question, its answer and explanation kept apart.
    const form = await ok<FormDetail>(
      await call("POST", "/api/admin/forms", admin.cookie, {
        name: `Quiz ${suffix}`,
      }),
      201,
    );
    formIds.push(form.id);
    const draft = structuredClone(form.draft);
    const [firstStep] = draft.steps;
    assert.ok(firstStep);
    draft.steps = [
      {
        ...firstStep,
        fields: [
          {
            id: "q1",
            key: "sum",
            type: "radio",
            label: "What is two plus two?",
            required: true,
            options: [
              { value: "four", label: "Four" },
              { value: "five", label: "Five" },
            ],
          },
        ],
      },
    ];
    const explanation = `Count them ${suffix}`;
    const quizzed = await ok<FormDetail>(
      await call("PATCH", `/api/admin/forms/${form.id}`, admin.cookie, {
        draft,
        quiz: {
          enabled: true,
          passMark: 100,
          attempts: 3,
          answers: { q1: { correct: ["four"], explanation } },
        },
        updatedAt: form.updatedAt,
      }),
    );
    assert.equal(quizzed.quiz?.enabled, true);
    // A member can't read or change it.
    assert.equal(
      (await call("GET", `/api/admin/forms/${form.id}`, early.cookie)).status,
      403,
    );
    await ok(
      await call("POST", `/api/admin/forms/${form.id}/publish`, admin.cookie),
    );
    // The form's summary says it's a quiz, for the lesson picker.
    const listed = await ok(
      await call("GET", "/api/admin/forms", admin.cookie),
    );
    assert.equal(
      listed.forms.find((one: { id: string }) => one.id === form.id)?.quiz,
      true,
    );
    // Visitors get the questions, the pass mark and tries; never the answers.
    const publicForm = await ok<PublicForm>(
      await call("GET", `/api/forms/${form.slug}`),
    );
    assert.deepEqual(publicForm.quiz, {
      passMark: 100,
      attempts: 3,
      questions: 1,
    });
    const publicJson = JSON.stringify(publicForm);
    assert.doesNotMatch(publicJson, new RegExp(explanation));
    assert.doesNotMatch(publicJson, /"correct"/);
    assert.doesNotMatch(publicJson, /"answers"/);

    // The course: free, one lesson open at once, one 3 days after
    // enrolment, one when the cohort starts, one completed by the quiz.
    const slug = `runs-${suffix}`;
    const created = await ok(
      await call("POST", "/api/admin/courses", admin.cookie, {
        title: "Runs itself",
        slug,
      }),
      201,
    );
    courseIds.push(created.id);
    const moduleId = created.modules[0].id;
    const add = async (title: string, extra: Record<string, unknown> = {}) =>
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
    const first = await add("Day one");
    const third = await add("Day three", {
      release: { after: "enrolment", days: 3 },
    });
    const cohortLesson = await add("Cohort week", {
      release: { after: "cohort", days: 0 },
    });
    // A quiz lesson needs its form.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/courses/${created.id}/lessons`,
          admin.cookie,
          { moduleId, title: "No quiz", completeWhen: "quiz" },
        )
      ).status,
      400,
    );
    const quizLesson = await add("Check yourself", {
      completeWhen: "quiz",
      quizFormId: form.id,
    });
    for (const lesson of [first, third, cohortLesson, quizLesson]) {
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
    const current = await ok(
      await call("GET", `/api/admin/courses/${created.id}`, admin.cookie),
    );
    await ok(
      await call("PUT", `/api/admin/courses/${created.id}`, admin.cookie, {
        status: "published",
        access: { free: true, email: false, plans: [], feature: null },
        baseUpdatedAt: current.updatedAt,
      }),
    );
    const timed = await ok(
      await call("GET", `/api/admin/courses/${created.id}`, admin.cookie),
    );
    const lessonsById = Object.fromEntries(
      timed.modules[0].lessons.map((one: { id: string }) => [one.id, one]),
    );
    assert.deepEqual(lessonsById[third.id].release, {
      after: "enrolment",
      days: 3,
    });
    assert.equal(lessonsById[quizLesson.id].completeWhen, "quiz");
    assert.equal(lessonsById[quizLesson.id].quizFormId, form.id);

    // --- Admins only ------------------------------------------------------
    const base = `/api/admin/courses/${created.id}`;
    const notAdmin: [string, string, unknown?][] = [
      ["GET", `${base}/students`],
      ["POST", `${base}/students`, { email: early.email }],
      ["PUT", `${base}/students/whoever`, { cohortId: null }],
      ["DELETE", `${base}/students/whoever`],
      [
        "POST",
        `${base}/cohorts`,
        { name: "Nope", startsAt: new Date().toISOString() },
      ],
      ["PUT", `${base}/cohorts/whatever`, { name: "Nope" }],
      ["DELETE", `${base}/cohorts/whatever`],
    ];
    for (const [method, path, body] of notAdmin) {
      assert.equal(
        (await call(method, path, early.cookie, body)).status,
        403,
        `${method} ${path} as a member`,
      );
      assert.equal(
        (await call(method, path, undefined, body)).status,
        401,
        `${method} ${path} signed out`,
      );
    }

    // --- Timed release ------------------------------------------------------
    // The early student enrolled yesterday.
    await ok(
      await call("POST", `/api/courses/lessons/${first.id}/open`, early.cookie),
    );
    const enrolledAt = new Date(Date.now() - day);
    await db
      .update(schema.courseEnrolments)
      .set({ createdAt: enrolledAt, lastActiveAt: enrolledAt })
      .where(
        and(
          eq(schema.courseEnrolments.userId, early.id),
          eq(schema.courseEnrolments.courseId, created.id),
        ),
      );
    const earlyProgress = await ok<CourseProgress>(
      await call("GET", `/api/courses/${slug}/progress`, early.cookie),
    );
    assert.equal(earlyProgress.state, "open");
    // "Opens on" the start of the third calendar day (in the site's time
    // zone, UTC here) after the one they enrolled on.
    assert.equal(
      earlyProgress.opensAt?.[third.id],
      new Date(dayStartAfter(enrolledAt.getTime(), 3)).toISOString(),
    );
    // Not in a cohort: the cohort's timer counts from when they enrolled,
    // so its day 0 is open.
    assert.equal(earlyProgress.opensAt?.[cohortLesson.id], undefined);
    assert.equal(earlyProgress.opensAt?.[first.id], undefined);
    // Its content is in none of the page API, the server render or writes.
    const sealedPage = await shown(`/${third.slug}`, early.cookie);
    assert.doesNotMatch(sealedPage.json, new RegExp(words("Day three")));
    assert.equal(sealedPage.body.paywalled, true);
    const sealedHtml = await visit(`/${third.slug}`, early.cookie);
    assert.doesNotMatch(sealedHtml, new RegExp(words("Day three")));
    assert.match(sealedHtml, /\[sealed\]/);
    const refused = await call(
      "PUT",
      `/api/courses/lessons/${third.id}/progress`,
      early.cookie,
      { complete: true },
    );
    assert.equal(refused.status, 403);
    // In neutral words: the browser shows the date in the viewer's zone.
    assert.match(await refused.text(), /isn't open to you yet/i);
    // The open lesson is whole.
    assert.match(
      (await shown(`/${first.slug}`, early.cookie)).json,
      new RegExp(words("Day one")),
    );
    // Staff never wait.
    assert.match(
      (await shown(`/${third.slug}`, admin.cookie)).json,
      new RegExp(words("Day three")),
    );
    // Four days in, it's open.
    const longAgo = new Date(Date.now() - 4 * day);
    await db
      .update(schema.courseEnrolments)
      .set({ createdAt: longAgo })
      .where(eq(schema.courseEnrolments.userId, early.id));
    assert.match(
      (await shown(`/${third.slug}`, early.cookie)).json,
      new RegExp(words("Day three")),
    );
    const later = await ok<CourseProgress>(
      await call("GET", `/api/courses/${slug}/progress`, early.cookie),
    );
    assert.equal(later.opensAt?.[third.id], undefined);
    // For the emails below: enrolled three days and an hour ago, so the
    // lesson opened an hour ago.
    await db
      .update(schema.courseEnrolments)
      .set({ createdAt: new Date(Date.now() - 3 * day - 3_600_000) })
      .where(eq(schema.courseEnrolments.userId, early.id));

    // --- Cohorts --------------------------------------------------------------
    const spring = await ok(
      await call("POST", `${base}/cohorts`, admin.cookie, {
        name: "Spring",
        startsAt: new Date(Date.now() - day).toISOString(),
      }),
    );
    const autumn = await ok(
      await call("POST", `${base}/cohorts`, admin.cookie, {
        name: "Autumn",
        startsAt: new Date(Date.now() + 5 * day).toISOString(),
      }),
    );
    // An admin enrols the member into Spring by email.
    assert.equal(
      (
        await call("POST", `${base}/students`, admin.cookie, {
          email: `nobody-${suffix}@example.com`,
        })
      ).status,
      404,
    );
    await ok(
      await call("POST", `${base}/students`, admin.cookie, {
        email: member.email,
        cohortId: spring.id,
      }),
    );
    // The loner opens the course themselves: no cohort takes enrolments.
    await ok(
      await call("POST", `/api/courses/lessons/${first.id}/open`, loner.cookie),
    );
    // Spring's member has the cohort's lesson; so does the loner, whose
    // timer counts from when they enrolled (today, day 0).
    assert.match(
      (await shown(`/${cohortLesson.slug}`, member.cookie)).json,
      new RegExp(words("Cohort week")),
    );
    assert.match(
      (await shown(`/${cohortLesson.slug}`, loner.cookie)).json,
      new RegExp(words("Cohort week")),
    );
    const memberProgress = await ok<CourseProgress>(
      await call("GET", `/api/courses/${slug}/progress`, member.cookie),
    );
    assert.equal(memberProgress.cohort?.id, spring.id);
    assert.equal(memberProgress.opensAt?.[cohortLesson.id], undefined);
    // Moved into Autumn, the loner's lesson opens on Autumn's start.
    const students = await ok<CourseStudents>(
      await call("GET", `${base}/students`, admin.cookie),
    );
    const lonerRow = students.students.find((one) => one.userId === loner.id);
    assert.ok(lonerRow);
    assert.equal(lonerRow.cohortId, null);
    await ok(
      await call(
        "PUT",
        `${base}/students/${lonerRow.enrolmentId}`,
        admin.cookie,
        { cohortId: autumn.id },
      ),
    );
    const lonerProgress = await ok<CourseProgress>(
      await call("GET", `/api/courses/${slug}/progress`, loner.cookie),
    );
    assert.equal(lonerProgress.opensAt?.[cohortLesson.id], autumn.startsAt);
    assert.doesNotMatch(
      (await shown(`/${cohortLesson.slug}`, loner.cookie)).json,
      new RegExp(words("Cohort week")),
    );
    assert.doesNotMatch(
      await visit(`/${cohortLesson.slug}`, loner.cookie),
      new RegExp(words("Cohort week")),
    );
    // Another course's cohort can't be used here.
    assert.equal(
      (
        await call(
          "PUT",
          `${base}/students/${lonerRow.enrolmentId}`,
          admin.cookie,
          { cohortId: `elsewhere-${suffix}` },
        )
      ).status,
      404,
    );
    // A cohort taking new enrolments gets the next person who opens it.
    const summer = await ok(
      await call("POST", `${base}/cohorts`, admin.cookie, {
        name: "Summer",
        startsAt: new Date(Date.now() - 2 * day).toISOString(),
        enrolling: true,
      }),
    );
    await ok(
      await call(
        "POST",
        `/api/courses/lessons/${first.id}/open`,
        joiner.cookie,
      ),
    );
    const [joined] = await db
      .select({ cohortId: schema.courseEnrolments.cohortId })
      .from(schema.courseEnrolments)
      .where(eq(schema.courseEnrolments.userId, joiner.id));
    assert.equal(joined?.cohortId, summer.id);
    // Filtered by cohort, and by search.
    const inAutumn = await ok<CourseStudents>(
      await call("GET", `${base}/students?cohort=${autumn.id}`, admin.cookie),
    );
    assert.deepEqual(
      inAutumn.students.map((one) => one.userId),
      [loner.id],
    );
    const inNone = await ok<CourseStudents>(
      await call("GET", `${base}/students?cohort=none`, admin.cookie),
    );
    assert.deepEqual(
      inNone.students.map((one) => one.userId),
      [early.id],
    );
    const searched = await ok<CourseStudents>(
      await call("GET", `${base}/students?q=b1-member`, admin.cookie),
    );
    assert.deepEqual(
      searched.students.map((one) => one.userId),
      [member.id],
    );
    // Deleting a cohort keeps its students, in none.
    const afterDelete = await ok(
      await call("DELETE", `${base}/cohorts/${autumn.id}`, admin.cookie),
    );
    assert.equal(
      afterDelete.cohorts.some((one: { id: string }) => one.id === autumn.id),
      false,
    );
    const [lonerAfter] = await db
      .select({ cohortId: schema.courseEnrolments.cohortId })
      .from(schema.courseEnrolments)
      .where(eq(schema.courseEnrolments.userId, loner.id));
    assert.equal(lonerAfter?.cohortId, null);
    // Each write is in the audit log.
    const memberRow = students.students.find((one) => one.userId === member.id);
    assert.ok(memberRow);
    const audited = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(
        inArray(schema.auditLog.targetId, [
          spring.id,
          autumn.id,
          summer.id,
          memberRow.enrolmentId,
          lonerRow.enrolmentId,
        ]),
      );
    const actions = new Set(audited.map((row) => row.action));
    for (const action of [
      "course.cohort_created",
      "course.cohort_deleted",
      "course.student_enrolled",
      "course.student_updated",
    ])
      assert.ok(actions.has(action), `${action} in ${[...actions]}`);

    // --- The quiz completes its lesson ----------------------------------------
    // Signed out, a quiz can't be taken.
    const human = { elapsedMs: 6000, nickname: "" };
    assert.equal(
      (
        await call("POST", `/api/forms/${form.id}/submissions`, undefined, {
          answers: { sum: "four" },
          ...human,
        })
      ).status,
      401,
    );
    await ok(
      await call(
        "POST",
        `/api/courses/lessons/${quizLesson.id}/open`,
        quizzer.cookie,
      ),
    );
    // Its tick is refused: only the quiz completes it.
    assert.equal(
      (
        await call(
          "PUT",
          `/api/courses/lessons/${quizLesson.id}/progress`,
          quizzer.cookie,
          { complete: true },
        )
      ).status,
      409,
    );
    const failed = await ok(
      await call("POST", `/api/forms/${form.id}/submissions`, quizzer.cookie, {
        answers: { sum: "five" },
        ...human,
      }),
    );
    assert.equal(failed.quiz.passed, false);
    assert.equal(failed.quiz.score, 0);
    assert.equal(failed.quiz.attemptsLeft, 2);
    assert.equal(failed.quiz.questions[0].explanation, explanation);
    // The right answer is held back while they can still retake it.
    assert.equal(failed.quiz.questions[0].answer, null);
    const afterFail = await ok<CourseProgress>(
      await call("GET", `/api/courses/${slug}/progress`, quizzer.cookie),
    );
    assert.equal(afterFail.completed.includes(quizLesson.id), false);
    const standing = await ok(
      await call("GET", `/api/forms/${form.id}/quiz`, quizzer.cookie),
    );
    assert.deepEqual(standing, {
      signedIn: true,
      attempts: 1,
      attemptsLeft: 2,
      passed: false,
      best: 0,
    });
    const passed = await ok(
      await call("POST", `/api/forms/${form.id}/submissions`, quizzer.cookie, {
        answers: { sum: "four" },
        ...human,
      }),
    );
    assert.equal(passed.quiz.passed, true);
    assert.equal(passed.quiz.score, 100);
    assert.equal(passed.quiz.questions[0].answer, "Four");
    const afterPass = await ok<CourseProgress>(
      await call("GET", `/api/courses/${slug}/progress`, quizzer.cookie),
    );
    assert.equal(afterPass.completed.includes(quizLesson.id), true);
    // The Students tab shows the result.
    const withQuiz = await ok<CourseStudents>(
      await call("GET", `${base}/students`, admin.cookie),
    );
    assert.deepEqual(withQuiz.quizLessons, [
      { id: quizLesson.id, title: "Check yourself" },
    ]);
    const quizRow = withQuiz.students.find((one) => one.userId === quizzer.id);
    assert.deepEqual(quizRow?.quizzes, [
      { lessonId: quizLesson.id, best: 100, passed: true, attempts: 2 },
    ]);
    assert.equal(quizRow?.done, 1);

    // --- Course emails --------------------------------------------------------
    const mine = new Set([
      early.email,
      member.email,
      loner.email,
      joiner.email,
      quizzer.email,
    ]);
    const sent: TransactionalEmail[] = [];
    const send = async (message: TransactionalEmail) => {
      if (mine.has(message.email)) sent.push(message);
    };
    // With no provider set up, nothing is claimed or sent.
    const off = createCourseMail(db, {
      send,
      ready: false,
      appOrigin: env.APP_ORIGIN,
      secret: env.BETTER_AUTH_SECRET,
    });
    assert.deepEqual(await off.tick(), { sent: 0, failed: 0, skipped: 0 });
    const enrolmentIds = (
      await db
        .select({ id: schema.courseEnrolments.id })
        .from(schema.courseEnrolments)
        .where(eq(schema.courseEnrolments.courseId, created.id))
    ).map((row) => row.id);
    const claims = () =>
      db
        .select()
        .from(schema.courseEmails)
        .where(inArray(schema.courseEmails.enrolmentId, enrolmentIds));
    assert.equal((await claims()).length, 0);
    assert.equal(sent.length, 0);
    // Two servers tick at once, then one ticks again.
    const one = createCourseMail(db, {
      send,
      ready: true,
      appOrigin: env.APP_ORIGIN,
      secret: env.BETTER_AUTH_SECRET,
    });
    const two = createCourseMail(db, {
      send,
      ready: true,
      appOrigin: env.APP_ORIGIN,
      secret: env.BETTER_AUTH_SECRET,
    });
    await Promise.all([one.tick(), two.tick()]);
    await one.tick();
    const to = (email: string, subject: RegExp) =>
      sent.filter(
        (message) =>
          message.email === email && subject.test(message.subject ?? ""),
      );
    // The early student's 3-day lesson opened an hour ago: one email.
    const opened = to(early.email, /^New lesson open: Day three$/);
    assert.equal(opened.length, 1);
    assert.equal(opened[0]?.kind, "course");
    assert.equal(opened[0]?.url, `${env.APP_ORIGIN}/${third.slug}`);
    // They enrolled three days ago: no welcome now.
    assert.equal(to(early.email, /^Welcome/).length, 0);
    // Everyone who enrolled today: one welcome each.
    for (const email of [
      member.email,
      loner.email,
      joiner.email,
      quizzer.email,
    ])
      assert.equal(to(email, /^Welcome to Runs itself$/).length, 1, email);
    // Spring started yesterday, before the member enrolled today: their
    // cohort lesson was open on arrival, so no opening email.
    assert.equal(to(member.email, /^New lesson open/).length, 0);
    const before2 = sent.length;
    await Promise.all([one.tick(), two.tick()]);
    assert.equal(sent.length, before2);

    // A quiet week: one nudge, once per spell.
    // Away a week and a half day: inside the day after the week is up.
    const quiet = new Date(Date.now() - 7.5 * day);
    await db
      .update(schema.courseEnrolments)
      .set({ lastActiveAt: quiet })
      .where(eq(schema.courseEnrolments.userId, loner.id));
    await Promise.all([one.tick(), two.tick()]);
    await one.tick();
    const nudged = to(loner.email, /^Pick up Runs itself/);
    assert.equal(nudged.length, 1);
    // The first open lesson they have not done.
    assert.match(nudged[0]?.body ?? "", /Next up: Day one\./);
    // They came back, then went quiet again: a new spell, a new nudge.
    await db
      .update(schema.courseEmails)
      .set({ createdAt: new Date(Date.now() - 20 * day) })
      .where(
        and(
          inArray(schema.courseEmails.enrolmentId, enrolmentIds),
          eq(schema.courseEmails.kind, "nudge"),
        ),
      );
    await db
      .update(schema.courseEnrolments)
      .set({ lastActiveAt: new Date(Date.now() - 7.25 * day) })
      .where(eq(schema.courseEnrolments.userId, loner.id));
    await one.tick();
    await one.tick();
    assert.equal(to(loner.email, /^Pick up Runs itself/).length, 2);

    // Finishing the course: one completion email.
    await db
      .update(schema.courseEnrolments)
      .set({ completedAt: new Date() })
      .where(eq(schema.courseEnrolments.userId, quizzer.id));
    await Promise.all([one.tick(), two.tick()]);
    await one.tick();
    assert.equal(to(quizzer.email, /^You finished Runs itself$/).length, 1);

    // A send that fails is marked and never tried again.
    const failing = createCourseMail(db, {
      send: async () => {
        throw new Error("down");
      },
      ready: true,
      appOrigin: env.APP_ORIGIN,
      secret: env.BETTER_AUTH_SECRET,
    });
    await db
      .update(schema.courseEnrolments)
      .set({ completedAt: new Date() })
      .where(eq(schema.courseEnrolments.userId, joiner.id));
    const failedRun = await failing.tick();
    assert.ok(failedRun.failed >= 1);
    await one.tick();
    assert.equal(to(joiner.email, /^You finished/).length, 0);
    const statuses = (await claims()).map((row) => row.status);
    assert.ok(statuses.includes("failed"));
    assert.ok(!statuses.includes("claimed"));
  } finally {
    template.close();
    rmSync(bundle, { recursive: true, force: true });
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
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    if (systemPages.length)
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.slug, systemPages));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
