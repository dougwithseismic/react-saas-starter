import assert from "node:assert/strict";
import test from "node:test";
import {
  type CourseProgress,
  coursePageSlugs,
  dayStartAfter,
  type FormDetail,
  type FormField,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import {
  courseReminderToken,
  createCourseMail,
  pruneCourseEmails,
} from "../../src/modules/courses/mail.js";
import { testIp } from "./client-ip.js";

/*
 * Course quizzes and reminders (PRD 99, part B1, after review), against a
 * database:
 * - a quiz is scored against every question with an answer set, a hidden
 *   one counting as wrong; signed-in tries skip the daily cap and the
 *   fill timer but not their limit, the per-person rate limit or the bot
 *   check, and a refused try is an error, never a thank-you;
 * - the right answers come only after a pass or the last try, and two
 *   tries at once can't both take the last one;
 * - a form that isn't a live quiz with something to score leaves its
 *   lesson ticked as usual, with the reason shown to admins;
 * - a lesson's quiz is fetched and taken only by someone the lesson is
 *   open to, so it can't be passed early;
 * - module and date rules through the API; a completed lesson never
 *   locks again; everyone in no cohort moves to one at once;
 * - course emails skip suppressed and unsubscribed addresses, reminders
 *   turn off from their own link, openings skip lessons already started,
 *   and a busy provider is tried again, three times at most.
 */

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const minute = 60_000;
const day = 86_400_000;

test("course quizzes, release rules, cohorts and reminders hold up", {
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
  const formIds: string[] = [];
  const systemPages: string[] = [];
  const emails: string[] = [];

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
    emails.push(email);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string, email };
  }

  try {
    const admin = await signup("qr-admin");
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

    // --- Forms ------------------------------------------------------------
    async function makeForm(
      name: string,
      fields: FormField[],
      quiz: unknown,
      settings: Record<string, unknown> = {},
    ) {
      const form = await ok<FormDetail>(
        await call("POST", "/api/admin/forms", admin.cookie, {
          name: `${name} ${suffix}`,
        }),
        201,
      );
      formIds.push(form.id);
      const draft = structuredClone(form.draft);
      const [step] = draft.steps;
      assert.ok(step);
      draft.steps = [{ ...step, fields }];
      draft.settings = { ...draft.settings, ...settings };
      await ok(
        await call("PATCH", `/api/admin/forms/${form.id}`, admin.cookie, {
          draft,
          ...(quiz ? { quiz } : {}),
          updatedAt: form.updatedAt,
        }),
      );
      await ok(
        await call("POST", `/api/admin/forms/${form.id}/publish`, admin.cookie),
      );
      return form;
    }
    const radio = (
      id: string,
      key: string,
      values: string[],
      extra: Partial<FormField> = {},
    ) =>
      ({
        id,
        key,
        type: "radio",
        label: `Question ${key}`,
        required: true,
        options: values.map((value) => ({ value, label: value.toUpperCase() })),
        ...extra,
      }) as FormField;

    // A: two questions, the second shown only when the first is "x". The
    // first's right answer is "y", so steering the rule to hide the
    // second can't make a full mark. Two tries; a daily cap of one.
    const formA = await makeForm(
      "Steered",
      [
        radio("q1", "first", ["x", "y"]),
        radio("q2", "second", ["m", "n"], {
          showIf: {
            match: "all",
            conditions: [{ field: "q1", op: "equals", value: "x" }],
          },
        }),
      ],
      {
        enabled: true,
        passMark: 100,
        attempts: 2,
        answers: {
          q1: { correct: ["y"], explanation: "Why not." },
          q2: { correct: ["m"] },
        },
      },
      { dailyCap: 1 },
    );
    // B: an ordinary form. C: quiz mode on, no right answer set.
    const formB = await makeForm(
      "Plain",
      [radio("p1", "pick", ["a", "b"])],
      null,
    );
    const formC = await makeForm(
      "Unmarked",
      [radio("c1", "pick", ["a", "b"])],
      { enabled: true, passMark: 50, attempts: null, answers: {} },
    );
    // E: the quiz of an open lesson and a later one. F: only a later one's.
    const simple = { enabled: true, passMark: 100, attempts: null };
    const formE = await makeForm("Shared", [radio("e1", "pick", ["a", "b"])], {
      ...simple,
      answers: { e1: { correct: ["a"] } },
    });
    const formF = await makeForm("Later", [radio("f1", "pick", ["a", "b"])], {
      ...simple,
      answers: { f1: { correct: ["a"] } },
    });
    // Nothing to score: not a quiz to visitors.
    const publicC = await ok(await call("GET", `/api/forms/${formC.id}`));
    assert.equal(publicC.quiz, null);

    // --- The course -------------------------------------------------------
    const slug = `quizzes-${suffix}`;
    const created = await ok(
      await call("POST", "/api/admin/courses", admin.cookie, {
        title: "Quizzes hold",
        slug,
      }),
      201,
    );
    courseIds.push(created.id);
    const base = `/api/admin/courses/${created.id}`;
    const m1 = created.modules[0].id as string;
    const add = async (moduleId: string, title: string, extra = {}) => {
      const added = (
        await ok(
          await call("POST", `${base}/lessons`, admin.cookie, {
            moduleId,
            title,
            ...extra,
          }),
          201,
        )
      ).lesson as { id: string; pageId: string };
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${added.pageId}/publish`,
          admin.cookie,
        ),
      );
      return added;
    };
    // A quiz lesson needs a form in quiz mode, on add and on change.
    const notQuiz = await call("POST", `${base}/lessons`, admin.cookie, {
      moduleId: m1,
      title: "Not a quiz",
      completeWhen: "quiz",
      quizFormId: formB.id,
    });
    assert.equal(notQuiz.status, 400);
    assert.match(await notQuiz.text(), /isn't a quiz/);
    const l1 = await add(m1, "Steered quiz", {
      completeWhen: "quiz",
      quizFormId: formA.id,
    });
    const l1b = await add(m1, "Shared quiz", {
      completeWhen: "quiz",
      quizFormId: formE.id,
    });
    const lc = await add(m1, "Unmarked quiz", {
      completeWhen: "quiz",
      quizFormId: formC.id,
    });
    const lt = await add(m1, "Ticked");
    const future = new Date(Date.now() + 10 * day).toISOString();
    const lFuture = await add(m1, "On a date", {
      release: { after: "date", at: future },
    });
    const lPast = await add(m1, "Was on a date", {
      release: {
        after: "date",
        at: new Date(Date.now() - 5 * day).toISOString(),
      },
    });
    assert.equal(
      (
        await call("PUT", `${base}/lessons/${lt.id}`, admin.cookie, {
          completeWhen: "quiz",
          quizFormId: formB.id,
        })
      ).status,
      400,
    );
    // Week two opens two days after enrolment: a module's rule.
    const outlined = await ok(await call("GET", base, admin.cookie));
    const withWeekTwo = await ok(
      await call("PUT", `${base}/outline`, admin.cookie, {
        modules: [
          {
            id: m1,
            title: outlined.modules[0].title,
            lessons: outlined.modules[0].lessons.map(
              (one: { id: string }) => one.id,
            ),
          },
          {
            title: "Week two",
            release: { after: "enrolment", days: 2 },
            lessons: [],
          },
        ],
      }),
    );
    const m2 = withWeekTwo.modules[1].id as string;
    assert.deepEqual(withWeekTwo.modules[1].release, {
      after: "enrolment",
      days: 2,
    });
    const l2 = await add(m2, "Shared later", {
      completeWhen: "quiz",
      quizFormId: formE.id,
    });
    const l3 = await add(m2, "Later quiz", {
      completeWhen: "quiz",
      quizFormId: formF.id,
    });
    const current = await ok(await call("GET", base, admin.cookie));
    await ok(
      await call("PUT", base, admin.cookie, {
        status: "published",
        access: { free: true, email: false, plans: [], feature: null },
        baseUpdatedAt: current.updatedAt,
      }),
    );
    const lessonOf = async (lessonId: string) => {
      const course = await ok(await call("GET", base, admin.cookie));
      return course.modules
        .flatMap((module: { lessons: unknown[] }) => module.lessons)
        .find((one: { id: string }) => one.id === lessonId);
    };
    // The admin sees why the unmarked quiz can't be taken.
    assert.match(
      (await lessonOf(lc.id)).quizProblem,
      /no question with a right answer set/,
    );
    assert.equal((await lessonOf(l1.id)).quizProblem, null);

    const student = await signup("qr-student");
    const other = await signup("qr-other");
    const racer = await signup("qr-racer");
    const spammer = await signup("qr-spammer");
    const open = async (who: { cookie: string }, lessonId: string) =>
      ok<CourseProgress>(
        await call("POST", `/api/courses/lessons/${lessonId}/open`, who.cookie),
      );
    const progressOf = async (who: { cookie: string }) =>
      ok<CourseProgress>(
        await call("GET", `/api/courses/${slug}/progress`, who.cookie),
      );
    for (const who of [student, other, racer, spammer]) await open(who, l1.id);

    // --- Release rules through the API -------------------------------------
    const [enrolment] = await db
      .select({ createdAt: schema.courseEnrolments.createdAt })
      .from(schema.courseEnrolments)
      .where(
        and(
          eq(schema.courseEnrolments.userId, student.id),
          eq(schema.courseEnrolments.courseId, created.id),
        ),
      );
    assert.ok(enrolment);
    const first = await progressOf(student);
    const weekTwo = new Date(
      dayStartAfter(enrolment.createdAt.getTime(), 2),
    ).toISOString();
    assert.equal(first.opensAt?.[l2.id], weekTwo);
    assert.equal(first.opensAt?.[l3.id], weekTwo);
    assert.equal(first.opensAt?.[lFuture.id], future);
    assert.equal(first.opensAt?.[lPast.id], undefined);
    assert.equal(first.opensAt?.[l1.id], undefined);
    // Each open quiz lesson's form, in the progress of those it's open
    // to; never a later lesson's, nor one that isn't a live quiz.
    assert.deepEqual(first.quizzes, {
      [l1.id]: formA.id,
      [l1b.id]: formE.id,
    });
    // The unmarked quiz's lesson is ticked as usual.
    await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${lc.id}/progress`,
        student.cookie,
        { complete: true },
      ),
    );

    // --- A lesson's quiz is its open lesson's ------------------------------
    const human = { nickname: "", elapsedMs: 0 };
    const tryQuiz = (
      formId: string,
      who: { cookie: string } | null,
      answers: Record<string, unknown>,
      extra = {},
    ) =>
      call("POST", `/api/forms/${formId}/submissions`, who?.cookie, {
        answers,
        ...human,
        ...extra,
      });
    // Signed out, or before the lesson opens: refused, fetch and send.
    assert.equal((await call("GET", `/api/forms/${formA.id}`)).status, 403);
    assert.equal(
      (await call("GET", `/api/forms/${formF.id}`, student.cookie)).status,
      403,
    );
    const early = await tryQuiz(formF.id, student, { pick: "a" });
    assert.equal(early.status, 403);
    assert.match(await early.text(), /opens with its lesson/);
    // Staff can always look.
    assert.equal(
      (await ok(await call("GET", `/api/forms/${formF.id}`, admin.cookie))).quiz
        ?.questions,
      1,
    );
    // Opening the later lesson early completes nothing.
    const openedEarly = await open(student, l3.id);
    assert.equal(openedEarly.completed.includes(l3.id), false);
    assert.equal(
      (
        await call(
          "PUT",
          `/api/courses/lessons/${l3.id}/progress`,
          student.cookie,
          { seconds: 5 },
        )
      ).status,
      403,
    );
    // The shared quiz, passed through its open lesson, completes that one
    // only; the later one waits for its own day.
    const fetched = await ok(
      await call("GET", `/api/forms/${formE.id}`, student.cookie),
    );
    assert.equal(fetched.quiz?.questions, 1);
    const shared = await ok(await tryQuiz(formE.id, student, { pick: "a" }));
    assert.equal(shared.quiz.passed, true);
    const afterShared = await progressOf(student);
    assert.equal(afterShared.completed.includes(l1b.id), true);
    assert.equal(afterShared.completed.includes(l2.id), false);
    assert.equal((await open(student, l2.id)).completed.includes(l2.id), false);
    // Its day comes: opening it now completes it, the quiz already passed.
    await db
      .update(schema.courseEnrolments)
      .set({ createdAt: new Date(Date.now() - 3 * day) })
      .where(
        and(
          eq(schema.courseEnrolments.userId, student.id),
          eq(schema.courseEnrolments.courseId, created.id),
        ),
      );
    assert.equal((await open(student, l2.id)).completed.includes(l2.id), true);

    // --- Scoring, tries and refusals ----------------------------------------
    // The page's form isn't "full" at the daily cap: quiz tries skip it.
    // A bot's try is refused outright, and isn't counted.
    const bot = await tryQuiz(
      formA.id,
      student,
      { first: "y" },
      {
        nickname: "bot",
      },
    );
    assert.equal(bot.status, 400);
    // A rule hid the second question: it counts as wrong. Sent at once
    // (no fill timer), and the try is the day's first.
    const one = await ok(await tryQuiz(formA.id, student, { first: "y" }));
    assert.equal(one.ok, true);
    assert.equal(one.quiz.total, 2);
    assert.equal(one.quiz.right, 1);
    assert.equal(one.quiz.score, 50);
    assert.equal(one.quiz.passed, false);
    assert.equal(one.quiz.attemptsLeft, 1);
    // Held back while a try is left.
    assert.deepEqual(
      one.quiz.questions.map(
        (question: { answer: unknown }) => question.answer,
      ),
      [null, null],
    );
    assert.equal(one.quiz.questions[0].explanation, "Why not.");
    // Past the daily cap of one, still scored; the form isn't closed.
    assert.equal(
      (await ok(await call("GET", `/api/forms/${formA.id}`, student.cookie)))
        .full,
      false,
    );
    const two = await ok(
      await tryQuiz(formA.id, student, { first: "x", second: "m" }),
    );
    assert.equal(two.quiz.score, 50);
    assert.equal(two.quiz.attemptsLeft, 0);
    // The last try shows the right answers, pass or fail.
    assert.deepEqual(
      two.quiz.questions.map(
        (question: { answer: unknown }) => question.answer,
      ),
      ["Y", "M"],
    );
    // Out of tries: refused with a reason, not thanked.
    const three = await tryQuiz(formA.id, student, { first: "y" });
    assert.equal(three.status, 409);
    assert.match(await three.text(), /tr(y|ies)/i);
    const standing = await ok(
      await call("GET", `/api/forms/${formA.id}/quiz`, student.cookie),
    );
    assert.equal(standing.attempts, 2);
    // Three at once, with two tries: two are scored, one is refused.
    const raced = await Promise.all(
      [1, 2, 3].map(() => tryQuiz(formA.id, racer, { first: "y" })),
    );
    assert.deepEqual(
      raced.map((response) => response.status).sort(),
      [200, 200, 409],
    );
    const tries = await db
      .select({ id: schema.formQuizAttempts.id })
      .from(schema.formQuizAttempts)
      .where(
        and(
          eq(schema.formQuizAttempts.formId, formA.id),
          eq(schema.formQuizAttempts.userId, racer.id),
        ),
      );
    assert.equal(tries.length, 2);
    // Thirty sends in ten minutes per person, wherever they send from.
    for (let n = 0; n < 30; n++) {
      const sent = await ok(await tryQuiz(formA.id, spammer, {}));
      assert.equal(sent.ok, false);
    }
    const limited = await tryQuiz(formA.id, spammer, {});
    assert.equal(limited.status, 429);
    assert.match(await limited.text(), /Too many tries/);
    // A closed form is no quiz: its lesson is ticked as usual, and the
    // admin is told why.
    await ok(
      await call("POST", `/api/admin/forms/${formA.id}/close`, admin.cookie),
    );
    assert.match((await lessonOf(l1.id)).quizProblem, /closed/);
    const ticked = await ok<CourseProgress>(
      await call(
        "PUT",
        `/api/courses/lessons/${l1.id}/progress`,
        other.cookie,
        { complete: true },
      ),
    );
    assert.equal(ticked.completed.includes(l1.id), true);
    assert.equal(ticked.quizzes?.[l1.id], undefined);

    // --- A completed lesson never locks again -------------------------------
    await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${lt.id}/progress`,
        student.cookie,
        { complete: true },
      ),
    );
    await ok(
      await call("PUT", `${base}/lessons/${lt.id}`, admin.cookie, {
        release: { after: "date", at: future },
      }),
    );
    const kept = await progressOf(student);
    assert.equal(kept.opensAt?.[lt.id], undefined);
    assert.equal(kept.completed.includes(lt.id), true);
    await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${lt.id}/progress`,
        student.cookie,
        { seconds: 30 },
      ),
    );
    // Someone who hadn't done it waits for the date.
    assert.equal((await progressOf(other)).opensAt?.[lt.id], future);
    assert.equal(
      (
        await call(
          "PUT",
          `/api/courses/lessons/${lt.id}/progress`,
          other.cookie,
          { seconds: 30 },
        )
      ).status,
      403,
    );

    // --- Everyone in no cohort, into one -------------------------------------
    const cohortless = (await ok(await call("GET", base, admin.cookie)))
      .withoutCohort as number;
    assert.ok(cohortless >= 4, `${cohortless} without a cohort`);
    const later = await ok(
      await call("POST", `${base}/cohorts`, admin.cookie, {
        name: "Later",
        startsAt: new Date(Date.now() + 3 * day).toISOString(),
      }),
    );
    const move = `${base}/cohorts/${later.id}/cohortless`;
    assert.equal((await call("POST", move, other.cookie)).status, 403);
    assert.equal((await call("POST", move)).status, 401);
    assert.equal(
      (
        await call(
          "POST",
          `${base}/cohorts/elsewhere-${suffix}/cohortless`,
          admin.cookie,
        )
      ).status,
      404,
    );
    const moved = await ok(await call("POST", move, admin.cookie));
    assert.equal(moved.moved, cohortless);
    assert.equal(
      (await ok(await call("GET", base, admin.cookie))).withoutCohort,
      0,
    );
    const [audited] = await db
      .select({
        action: schema.auditLog.action,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, later.id),
          eq(schema.auditLog.action, "course.students_moved"),
        ),
      );
    assert.ok(audited);
    assert.equal((audited.details as { moved?: number }).moved, cohortless);
    // Back out of it, so the emails below count from enrolment.
    await db
      .update(schema.courseEnrolments)
      .set({ cohortId: null })
      .where(eq(schema.courseEnrolments.courseId, created.id));

    // --- Course emails ------------------------------------------------------
    const control = await signup("qr-control");
    const optout = await signup("qr-optout");
    const suppressed = await signup("qr-suppressed");
    const unsubscribed = await signup("qr-unsubscribed");
    const longGone = await signup("qr-longgone");
    const opener = await signup("qr-opener");
    const finisher = await signup("qr-finisher");
    const doomed = await signup("qr-doomed");
    // The control is enrolled by an admin and never starts.
    await ok(
      await call("POST", `${base}/students`, admin.cookie, {
        email: control.email,
      }),
    );
    for (const who of [
      optout,
      suppressed,
      unsubscribed,
      longGone,
      opener,
      finisher,
      doomed,
    ])
      await open(who, l1b.id);
    await db.insert(schema.newsletterSuppressions).values({
      email: suppressed.email.toLowerCase(),
      reason: "bounce",
    });
    await db.insert(schema.subscribers).values({
      id: crypto.randomUUID(),
      email: unsubscribed.email.toLowerCase(),
      status: "unsubscribed",
      source: "test",
      confirmTokenHash: `confirm-${suffix}`,
      unsubscribeTokenHash: `unsubscribe-${suffix}`,
      unsubscribedAt: new Date(),
    });
    const enrolmentOf = async (userId: string) => {
      const [row] = await db
        .select({
          id: schema.courseEnrolments.id,
          remindersOffAt: schema.courseEnrolments.remindersOffAt,
        })
        .from(schema.courseEnrolments)
        .where(
          and(
            eq(schema.courseEnrolments.userId, userId),
            eq(schema.courseEnrolments.courseId, created.id),
          ),
        );
      assert.ok(row);
      return row;
    };
    const setEnrolment = async (
      userId: string,
      values: Partial<typeof schema.courseEnrolments.$inferInsert>,
    ) =>
      db
        .update(schema.courseEnrolments)
        .set(values)
        .where(
          and(
            eq(schema.courseEnrolments.userId, userId),
            eq(schema.courseEnrolments.courseId, created.id),
          ),
        );

    // Turning reminders off from the link: no sign-in, the token proves it.
    const optoutEnrolment = await enrolmentOf(optout.id);
    const token = courseReminderToken(
      env.BETTER_AUTH_SECRET,
      optoutEnrolment.id,
    );
    assert.equal(
      (
        await call("POST", "/api/courses/reminders", undefined, {
          token: "short",
        })
      ).status,
      400,
    );
    const forged = courseReminderToken(
      "another-secret-with-thirty-two-characters",
      optoutEnrolment.id,
    );
    assert.equal(
      (
        await call("POST", "/api/courses/reminders", undefined, {
          token: forged,
        })
      ).status,
      404,
    );
    const turnedOff = await call("POST", "/api/courses/reminders", undefined, {
      token,
    });
    assert.equal(turnedOff.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await ok(turnedOff), {
      course: "Quizzes hold",
      on: false,
    });
    assert.ok((await enrolmentOf(optout.id)).remindersOffAt);
    assert.deepEqual(
      await ok(
        await call("POST", "/api/courses/reminders", undefined, {
          token,
          on: true,
        }),
      ),
      { course: "Quizzes hold", on: true },
    );
    assert.equal((await enrolmentOf(optout.id)).remindersOffAt, null);
    await ok(
      await call("POST", "/api/courses/reminders", undefined, { token }),
    );

    // A quiet week for most; a month for one (switching the emails on
    // doesn't nudge everyone who ever went quiet).
    const quiet = new Date(Date.now() - 7.5 * day);
    for (const who of [control, optout, suppressed, unsubscribed])
      await setEnrolment(who.id, { lastActiveAt: quiet });
    await setEnrolment(longGone.id, {
      lastActiveAt: new Date(Date.now() - 30 * day),
    });
    // The opener enrolled two days and an hour ago, so week two opened an
    // hour ago; they'd already started one of its lessons.
    await setEnrolment(opener.id, {
      createdAt: new Date(Date.now() - 2 * day - 60 * minute),
    });
    await db.insert(schema.courseProgress).values({
      userId: opener.id,
      lessonId: l2.id,
      courseId: created.id,
      positionSeconds: 12,
    });

    const mine = new Set(emails);
    const sent: TransactionalEmail[] = [];
    const mail = createCourseMail(db, {
      send: async (message) => {
        if (mine.has(message.email)) sent.push(message);
      },
      ready: true,
      appOrigin: env.APP_ORIGIN,
      secret: env.BETTER_AUTH_SECRET,
    });
    await mail.tick();
    await mail.tick();
    const to = (who: { email: string }, subject?: RegExp) =>
      sent.filter(
        (message) =>
          message.email === who.email &&
          (!subject || subject.test(message.subject ?? "")),
      );
    // Suppressed and unsubscribed addresses get nothing, welcome included.
    assert.deepEqual(to(suppressed), []);
    assert.deepEqual(to(unsubscribed), []);
    // Welcomes are transactional: the opted-out still get theirs, with no
    // reminders link.
    const welcome = to(control, /^Welcome to Quizzes hold$/);
    assert.equal(welcome.length, 1);
    assert.equal(welcome[0]?.unsubscribeUrl, undefined);
    assert.equal(to(optout, /^Welcome/).length, 1);
    // Enrolled by an admin and never started: the "haven't started" nudge,
    // with its one-click link.
    const nudge = to(control, /^Your first lesson in Quizzes hold is waiting$/);
    assert.equal(nudge.length, 1);
    assert.match(nudge[0]?.body ?? "", /haven't started/);
    const link = nudge[0]?.unsubscribeUrl ?? "";
    assert.match(
      link,
      /^http:\/\/localhost:4300\/email\/course-reminders\?token=/,
    );
    // Reminders off: no nudge. A month away: no nudge.
    assert.equal(to(optout, /^(Pick up|Your first lesson)/).length, 0);
    assert.equal(to(longGone, /^(Pick up|Your first lesson)/).length, 0);
    // Week two opened for the opener: only the lesson they hadn't started.
    assert.deepEqual(
      to(opener, /^New lesson open/).map((message) => message.subject),
      ["New lesson open: Later quiz"],
    );
    assert.ok(to(opener, /^New lesson open/)[0]?.unsubscribeUrl);
    // The link in the email works.
    const linkToken = new URL(link).searchParams.get("token");
    assert.deepEqual(
      await ok(
        await call("POST", "/api/courses/reminders", undefined, {
          token: linkToken,
        }),
      ),
      { course: "Quizzes hold", on: false },
    );

    // --- A busy provider is tried again, three times at most ---------------
    await setEnrolment(finisher.id, { completedAt: new Date() });
    await setEnrolment(doomed.id, { completedAt: new Date() });
    let clock = Date.now() + 1_000;
    let finisherFailures = 2;
    const tried: { email: string; key?: string; subject?: string }[] = [];
    const busy = () =>
      Object.assign(new Error("The provider is busy"), { retryable: true });
    const flaky = createCourseMail(db, {
      send: async (message, options) => {
        if (!/^You finished/.test(message.subject ?? "")) return;
        if (message.email !== finisher.email && message.email !== doomed.email)
          return;
        tried.push({
          email: message.email,
          key: options?.idempotencyKey,
          subject: message.subject,
        });
        if (message.email === doomed.email) throw busy();
        if (finisherFailures-- > 0) throw busy();
      },
      ready: true,
      appOrigin: env.APP_ORIGIN,
      secret: env.BETTER_AUTH_SECRET,
      now: () => new Date(clock),
    });
    const claimOf = async (userId: string) => {
      const { id } = await enrolmentOf(userId);
      const [row] = await db
        .select()
        .from(schema.courseEmails)
        .where(
          and(
            eq(schema.courseEmails.enrolmentId, id),
            eq(schema.courseEmails.kind, "completed"),
          ),
        );
      assert.ok(row);
      return row;
    };
    const triesOf = (who: { email: string }) =>
      tried.filter((one) => one.email === who.email);
    await flaky.tick();
    assert.equal((await claimOf(finisher.id)).status, "retry");
    assert.equal((await claimOf(finisher.id)).tries, 1);
    // Not due yet: nothing more.
    await flaky.tick();
    assert.equal(triesOf(finisher).length, 1);
    clock += 6 * minute;
    await flaky.tick();
    assert.equal((await claimOf(finisher.id)).tries, 2);
    assert.equal((await claimOf(finisher.id)).status, "retry");
    clock += 21 * minute;
    await flaky.tick();
    const delivered = await claimOf(finisher.id);
    assert.equal(delivered.status, "sent");
    assert.equal(delivered.tries, 3);
    // The same words and key every time, so the provider sends it once.
    assert.equal(triesOf(finisher).length, 3);
    assert.deepEqual(
      [...new Set(triesOf(finisher).map((one) => one.key))],
      [`course-email-${delivered.id}`],
    );
    assert.equal(new Set(triesOf(finisher).map((one) => one.subject)).size, 1);
    // Three tries and no more.
    const given = await claimOf(doomed.id);
    assert.equal(given.status, "failed");
    assert.equal(given.tries, 3);
    clock += 60 * minute;
    await flaky.tick();
    assert.equal(triesOf(doomed).length, 3);

    // Claims are pruned after 180 days.
    await db
      .update(schema.courseEmails)
      .set({ createdAt: new Date(Date.now() - 181 * day) })
      .where(eq(schema.courseEmails.id, given.id));
    assert.ok((await pruneCourseEmails(db)) >= 1);
    const pruned = await db
      .select({ id: schema.courseEmails.id })
      .from(schema.courseEmails)
      .where(eq(schema.courseEmails.id, given.id));
    assert.equal(pruned.length, 0);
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
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    if (systemPages.length)
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.slug, systemPages));
    if (emails.length) {
      const lower = emails.map((email) => email.toLowerCase());
      await db
        .delete(schema.newsletterSuppressions)
        .where(inArray(schema.newsletterSuppressions.email, lower));
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.email, lower));
    }
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
