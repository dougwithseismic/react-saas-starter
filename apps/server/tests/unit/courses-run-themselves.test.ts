import assert from "node:assert/strict";
import test from "node:test";
import {
  dayStartAfter,
  type FormField,
  type FormQuiz,
  formQuizSchema,
  isReleased,
  lessonRelease,
  lessonReleasedFor,
  opensOn,
  quizAnswerIsRight,
  readReleaseRule,
  releaseAt,
  releaseDateWords,
  releaseRuleSchema,
  releaseWords,
  scorableQuiz,
  scoreQuiz,
  withheldAnswers,
} from "@repo/contracts";
import { readEnvironment } from "../../src/config/env.js";
import {
  createEmailSender,
  emailConfigured,
  emailFailureRetryable,
  missingEmailSettings,
} from "../../src/modules/auth/email.js";
import {
  courseReminderToken,
  readReminderToken,
} from "../../src/modules/courses/mail.js";

// PRD 99, part B1: timed release, quiz scoring and the course email's
// template, as the server and the browser share them.

const day = 86_400_000;
const now = Date.parse("2026-12-02T12:00:00.000Z");
const yesterday = new Date(now - day).toISOString();

test("a lesson opens days after enrolment, on a date, or after a cohort starts", () => {
  const clock = { enrolledAt: yesterday, cohortStartsAt: null };
  // No rule: open.
  assert.equal(releaseAt(null, clock, now), 0);
  assert.equal(isReleased(undefined, clock, now), true);
  // Three calendar days after enrolling at noon yesterday: midnight at
  // the start of the third day after, the day after tomorrow.
  const three = { after: "enrolment", days: 3 } as const;
  assert.equal(isReleased(three, clock, now), false);
  assert.equal(opensOn(three, clock, now), "2026-12-04T00:00:00.000Z");
  assert.equal(isReleased(three, clock, Date.parse("2026-12-04")), true);
  // Before they enrol, it counts from now.
  assert.equal(
    opensOn(three, { enrolledAt: null, cohortStartsAt: null }, now),
    "2026-12-05T00:00:00.000Z",
  );
  // On a date, for everyone.
  const date = { after: "date", at: "2026-12-25T00:00:00.000Z" } as const;
  assert.equal(isReleased(date, clock, now), false);
  assert.equal(opensOn(date, clock, now), "2026-12-25T00:00:00.000Z");
  // After a cohort starts: without a cohort, from when they enrolled.
  const cohort = { after: "cohort", days: 7 } as const;
  assert.equal(opensOn(cohort, clock, now), "2026-12-08T00:00:00.000Z");
  assert.equal(isReleased(cohort, clock, now), false);
  assert.equal(isReleased({ after: "cohort", days: 0 }, clock, now), true);
  const member = {
    enrolledAt: new Date(now - 10 * day).toISOString(),
    cohortStartsAt: new Date(now + day).toISOString(),
  };
  // With one, from its start, whenever they enrolled.
  assert.equal(opensOn(cohort, member, now), "2026-12-10T00:00:00.000Z");
  assert.equal(isReleased({ after: "cohort", days: 0 }, member, now), false);
  assert.equal(
    isReleased({ after: "cohort", days: 0 }, member, now + day),
    true,
  );
  // A lesson's own rule wins over its module's.
  assert.deepEqual(lessonRelease(null, three), three);
  assert.deepEqual(lessonRelease(date, three), date);
  assert.equal(lessonRelease(undefined, null), null);
});

test("release rules are checked, and read as the outline shows them", () => {
  assert.equal(
    releaseRuleSchema.safeParse({ after: "enrolment", days: 400 }).success,
    false,
  );
  assert.equal(
    releaseRuleSchema.safeParse({ after: "enrolment", days: 1.5 }).success,
    false,
  );
  assert.equal(
    releaseRuleSchema.safeParse({ after: "date", at: "soon" }).success,
    false,
  );
  // A stored rule that doesn't read is none: open, never stuck shut.
  assert.equal(readReleaseRule({ after: "never" }), null);
  assert.equal(readReleaseRule(null), null);
  assert.equal(releaseWords(null), "When they enrol");
  assert.equal(
    releaseWords({ after: "enrolment", days: 1 }),
    "1 day after enrolment",
  );
  assert.equal(
    releaseWords({ after: "cohort", days: 0 }),
    "When the cohort starts",
  );
  assert.equal(
    releaseWords({ after: "cohort", days: 14 }),
    "14 days after the cohort starts",
  );
  assert.equal(
    releaseWords(
      { after: "date", at: "2027-01-04T09:00:00.000Z" },
      { timeZone: "UTC" },
    ),
    "On 4 Jan 2027",
  );
  // In the reader's zone: late on the 4th in UTC is the 5th in Tokyo.
  const late = { after: "date", at: "2027-01-04T20:00:00.000Z" } as const;
  assert.equal(releaseWords(late, { timeZone: "Asia/Tokyo" }), "On 5 Jan 2027");
  assert.equal(releaseDateWords(late.at, "UTC"), "4 Jan 2027");
  // Agents get the moment itself.
  assert.equal(
    releaseWords(late, { isoDates: true }),
    "On 2027-01-04T20:00:00.000Z",
  );
});

test("days are calendar days in the site's time zone, across daylight saving", () => {
  // 23:30 on 1 Mar in New York (04:30 UTC on the 2nd): three days later is
  // midnight on 4 Mar there, 05:00 UTC.
  const lateEvening = Date.parse("2027-03-02T04:30:00.000Z");
  assert.equal(
    new Date(dayStartAfter(lateEvening, 3, "America/New_York")).toISOString(),
    "2027-03-04T05:00:00.000Z",
  );
  // The same moment in UTC is already the 2nd: midnight on the 5th.
  assert.equal(
    new Date(dayStartAfter(lateEvening, 3)).toISOString(),
    "2027-03-05T00:00:00.000Z",
  );
  // Across the clocks going forward (14 Mar 2027 in New York): midnight
  // on the 15th is 04:00 UTC, not 05:00.
  const before = Date.parse("2027-03-13T15:00:00.000Z");
  assert.equal(
    new Date(dayStartAfter(before, 2, "America/New_York")).toISOString(),
    "2027-03-15T04:00:00.000Z",
  );
  // A zone the runtime doesn't know reads as UTC.
  assert.equal(
    dayStartAfter(lateEvening, 3, "Nowhere/Special"),
    dayStartAfter(lateEvening, 3),
  );
  // A rule reads its days in the zone it's given.
  assert.equal(
    opensOn(
      { after: "enrolment", days: 1 },
      { enrolledAt: new Date(lateEvening).toISOString(), cohortStartsAt: null },
      lateEvening,
      "America/New_York",
    ),
    "2027-03-02T05:00:00.000Z",
  );
});

test("a completed lesson stays open, whatever its timer does next", () => {
  const rule = { after: "cohort", days: 7 } as const;
  const clock = {
    enrolledAt: yesterday,
    cohortStartsAt: new Date(now + 30 * day).toISOString(),
    done: ["done-lesson"],
  };
  assert.equal(lessonReleasedFor("done-lesson", rule, clock, now), true);
  assert.equal(lessonReleasedFor("other-lesson", rule, clock, now), false);
  assert.equal(lessonReleasedFor("other-lesson", null, clock, now), true);
});

const fields: FormField[] = [
  {
    id: "f1",
    key: "capital",
    type: "radio",
    label: "Capital of France?",
    options: [
      { value: "paris", label: "Paris" },
      { value: "lyon", label: "Lyon" },
    ],
  },
  {
    id: "f2",
    key: "primes",
    type: "checkboxes",
    label: "Which are prime?",
    options: [
      { value: "2", label: "Two" },
      { value: "3", label: "Three" },
      { value: "4", label: "Four" },
    ],
  },
  { id: "f3", key: "colour", type: "text", label: "Sky colour?" },
  { id: "f4", key: "sum", type: "number", label: "2 + 2?" },
  // No answer set: not scored.
  { id: "f5", key: "name", type: "text", label: "Your name" },
];
const quiz: FormQuiz = formQuizSchema.parse({
  enabled: true,
  passMark: 75,
  attempts: 2,
  answers: {
    f1: { correct: ["paris"], explanation: "Paris is." },
    f2: { correct: ["2", "3"] },
    f3: { correct: ["Blue", "light blue"] },
    f4: { correct: ["4"] },
  },
});

test("a quiz is scored against its answers, and only scored questions count", () => {
  assert.equal(
    quizAnswerIsRight(fields[1] as FormField, ["2", "3"], ["3", "2"]),
    true,
  );
  assert.equal(
    quizAnswerIsRight(fields[1] as FormField, ["2", "3"], ["2"]),
    false,
  );
  assert.equal(
    quizAnswerIsRight(fields[1] as FormField, ["2", "3"], ["2", "3", "4"]),
    false,
  );
  assert.equal(
    quizAnswerIsRight(
      fields[2] as FormField,
      ["Light blue"],
      "  LIGHT   blue ",
    ),
    true,
  );
  assert.equal(quizAnswerIsRight(fields[3] as FormField, ["4"], 4), true);
  assert.equal(quizAnswerIsRight(fields[3] as FormField, ["4"], "4"), true);
  assert.equal(
    quizAnswerIsRight(fields[0] as FormField, ["paris"], undefined),
    false,
  );

  const all = scoreQuiz(
    fields,
    quiz,
    {
      capital: "paris",
      primes: ["2", "3"],
      colour: "blue",
      sum: 4,
      name: "Sam",
    },
    1,
  );
  assert.equal(all.total, 4);
  assert.equal(all.right, 4);
  assert.equal(all.score, 100);
  assert.equal(all.passed, true);
  const three = scoreQuiz(
    fields,
    quiz,
    { capital: "paris", primes: ["2"], colour: "blue", sum: 4 },
    1,
  );
  assert.equal(three.score, 75);
  assert.equal(three.passed, true);
  const half = scoreQuiz(
    fields,
    quiz,
    { capital: "lyon", primes: ["2"], colour: "Blue", sum: 4 },
    1,
  );
  assert.equal(half.score, 50);
  assert.equal(half.passed, false);
  assert.equal(half.questions[0]?.explanation, "Paris is.");
  assert.equal(half.questions[0]?.answer, "Paris");
  assert.equal(half.questions[1]?.answer, "Two, Three");
  // A fail with tries left keeps the answers back, so a retake can't copy.
  const shown = withheldAnswers(half);
  assert.deepEqual(
    shown.questions.map((question) => question.answer),
    [null, null, null, null],
  );
  assert.equal(shown.questions[0]?.explanation, "Paris is.");
  // A pass, or the last try, shows them.
  assert.equal(withheldAnswers(all).questions[0]?.answer, "Paris");
  assert.equal(
    withheldAnswers({ ...half, attemptsLeft: 0 }).questions[0]?.answer,
    "Paris",
  );
});

test("a hidden question counts as wrong, and a quiz with nothing to score isn't one", () => {
  // A rule hid two questions, so they came back unanswered: wrong, not
  // left out, so hiding questions can't raise a score.
  const hidden = scoreQuiz(fields, quiz, { capital: "paris", sum: 4 }, 1);
  assert.equal(hidden.total, 4);
  assert.equal(hidden.right, 2);
  assert.equal(hidden.score, 50);
  assert.equal(hidden.passed, false);
  // A question with an answer set counts; one without doesn't.
  assert.equal(scorableQuiz(fields, quiz), quiz);
  const unmarked = formQuizSchema.parse({ ...quiz, answers: {} });
  assert.equal(scorableQuiz(fields, unmarked), null);
  // Quiz mode off: no quiz either.
  assert.equal(scorableQuiz(fields, { ...quiz, enabled: false }), null);
  assert.equal(scorableQuiz(fields, null), null);
  // Scored anyway, nothing passes.
  const empty = scoreQuiz(fields, { ...unmarked, passMark: 0 }, {}, 1);
  assert.equal(empty.total, 0);
  assert.equal(empty.passed, false);
});

test("only a busy or silent email provider is tried again", async () => {
  const env = readEnvironment({
    DATABASE_URL: "postgres://localhost/test",
    BETTER_AUTH_SECRET: "a".repeat(32),
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    LOOPS_API_KEY: "test-key",
    LOOPS_COURSE_TEMPLATE_ID: "course",
  });
  const message = {
    kind: "course" as const,
    email: "student@example.com",
    name: "Sam",
    subject: "Pick up Launch it",
    body: "Next up: Week 2.",
    url: "https://example.com/week-2",
    unsubscribeUrl: "https://example.com/email/course-reminders?token=abc",
  };
  const failure = async (transport: typeof fetch) => {
    try {
      await createEmailSender(env, transport)(message, {
        idempotencyKey: "course-email-1",
      });
    } catch (error) {
      return error;
    }
    assert.fail("the send should have failed");
  };
  const answering = (status: number) =>
    (async () => new Response("{}", { status })) as typeof fetch;
  assert.equal(emailFailureRetryable(await failure(answering(429))), true);
  assert.equal(emailFailureRetryable(await failure(answering(503))), true);
  assert.equal(
    emailFailureRetryable(
      await failure((async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch),
    ),
    true,
  );
  // A refusal fails the same way every time.
  assert.equal(emailFailureRetryable(await failure(answering(400))), false);
  assert.equal(emailFailureRetryable(new Error("down")), false);
  // The key and the reminders link reach Loops.
  let sent: { headers: Headers; body: Record<string, unknown> } | null = null;
  await createEmailSender(env, (async (_url, options) => {
    sent = {
      headers: new Headers(options?.headers),
      body: JSON.parse(String(options?.body)),
    };
    return Response.json({ success: true });
  }) as typeof fetch)(message, { idempotencyKey: "course-email-1" });
  assert.ok(sent);
  const { headers, body } = sent as {
    headers: Headers;
    body: { dataVariables: Record<string, unknown> };
  };
  assert.equal(headers.get("idempotency-key"), "course-email-1");
  assert.equal(body.dataVariables.unsubscribeUrl, message.unsubscribeUrl);
});

test("a reminders link names its enrolment and can't be forged", () => {
  const secret = "s".repeat(32);
  const token = courseReminderToken(secret, "enrolment-1");
  assert.equal(readReminderToken(secret, token), "enrolment-1");
  // Another secret, another enrolment, or a cut-short token: none.
  assert.equal(readReminderToken("t".repeat(32), token), null);
  assert.equal(
    readReminderToken(secret, token.replace("enrolment-1", "enrolment-2")),
    null,
  );
  assert.equal(readReminderToken(secret, token.slice(0, -2)), null);
  assert.equal(readReminderToken(secret, "no-dot-here"), null);
  assert.equal(readReminderToken(secret, ".abc"), null);
});

test("course emails use their own template and stay optional", async () => {
  const env = readEnvironment({
    DATABASE_URL: "postgres://localhost/test",
    BETTER_AUTH_SECRET: "a".repeat(32),
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    LOOPS_API_KEY: "test-key",
    LOOPS_RESET_PASSWORD_TEMPLATE_ID: "reset",
    LOOPS_VERIFY_EMAIL_TEMPLATE_ID: "verify",
    LOOPS_INVITATION_TEMPLATE_ID: "invite",
    // Other templates don't stand in for it.
    LOOPS_NOTICE_TEMPLATE_ID: "notice",
  });
  const message = {
    kind: "course" as const,
    email: "student@example.com",
    name: "Sam",
    subject: "New lesson open: Week 2",
    body: "Week 2, in Launch it, is open now.",
    url: "https://example.com/courses/launch/week-2",
  };
  const requests: Record<string, unknown>[] = [];
  const transport = (async (_url, options) => {
    requests.push(JSON.parse(String(options?.body)));
    return Response.json({ success: true });
  }) as typeof fetch;
  // Unset: not configured, refused, and a bare deploy doesn't report it.
  assert.equal(emailConfigured(env, "course"), false);
  await assert.rejects(
    createEmailSender(env, transport)(message),
    /not configured/,
  );
  assert.deepEqual(missingEmailSettings(env), []);
  const configured = { ...env, LOOPS_COURSE_TEMPLATE_ID: "course" };
  assert.equal(emailConfigured(configured, "course"), true);
  await createEmailSender(configured, transport)(message);
  assert.deepEqual(requests, [
    {
      transactionalId: "course",
      email: "student@example.com",
      addToAudience: false,
      dataVariables: {
        url: message.url,
        name: "Sam",
        subject: message.subject,
        body: message.body,
      },
    },
  ]);
});
