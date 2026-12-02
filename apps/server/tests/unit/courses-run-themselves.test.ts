import assert from "node:assert/strict";
import test from "node:test";
import {
  type FormField,
  type FormQuiz,
  formQuizSchema,
  isReleased,
  lessonRelease,
  opensOn,
  quizAnswerIsRight,
  readReleaseRule,
  releaseAt,
  releaseRuleSchema,
  releaseWords,
  scoreQuiz,
  withheldAnswers,
} from "@repo/contracts";
import { readEnvironment } from "../../src/config/env.js";
import {
  createEmailSender,
  emailConfigured,
  missingEmailSettings,
} from "../../src/modules/auth/email.js";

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
  // Three days after enrolling yesterday: two days from now.
  const three = { after: "enrolment", days: 3 } as const;
  assert.equal(isReleased(three, clock, now), false);
  assert.equal(
    opensOn(three, clock, now),
    new Date(now + 2 * day).toISOString(),
  );
  assert.equal(isReleased(three, clock, now + 2 * day), true);
  // Before they enrol, it counts from now.
  assert.equal(
    opensOn(three, { enrolledAt: null, cohortStartsAt: null }, now),
    new Date(now + 3 * day).toISOString(),
  );
  // On a date, for everyone.
  const date = { after: "date", at: "2026-12-25T00:00:00.000Z" } as const;
  assert.equal(isReleased(date, clock, now), false);
  assert.equal(opensOn(date, clock, now), "2026-12-25T00:00:00.000Z");
  // After a cohort starts: without a cohort, it waits (no date).
  const cohort = { after: "cohort", days: 7 } as const;
  assert.equal(releaseAt(cohort, clock, now), null);
  assert.equal(opensOn(cohort, clock, now), null);
  assert.equal(isReleased(cohort, clock, now), false);
  const member = { enrolledAt: yesterday, cohortStartsAt: yesterday };
  assert.equal(
    opensOn(cohort, member, now),
    new Date(now + 6 * day).toISOString(),
  );
  assert.equal(isReleased({ after: "cohort", days: 0 }, member, now), true);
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
    releaseWords({ after: "date", at: "2027-01-04T09:00:00.000Z" }),
    "On 4 Jan 2027",
  );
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
