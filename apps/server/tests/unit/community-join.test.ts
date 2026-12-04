import assert from "node:assert/strict";
import test from "node:test";
import {
  communityNotificationSentence,
  directoryFieldFilterPairs,
  type JoinQuestion,
  joinAnswersFor,
  joinLockText,
  joinOff,
  joinSettingsSchema,
  profileFieldInputSchema,
  profileFieldProblem,
  readJoinSettings,
} from "@repo/contracts";
import { matchRule } from "../../src/modules/audit/actions.js";
import { joinStateOf, lockOf } from "../../src/modules/community/service.js";

// Questions before joining and profile fields (PRD 124, part A): what can
// be saved, how answers are checked, where someone stands with a request,
// what a locked space says, and the audit rules.

const day = 24 * 60 * 60_000;
const questions: JoinQuestion[] = [
  {
    id: "why",
    label: "What brings you here?",
    kind: "text",
    options: [],
    required: true,
  },
  {
    id: "stage",
    label: "Where are you at?",
    kind: "choice",
    options: ["Idea", "Selling"],
    required: false,
  },
];

test("join settings: what can be saved, and a stored value read", () => {
  assert.ok(joinSettingsSchema.safeParse({ on: true, questions }).success);
  const bad = (question: Partial<JoinQuestion>) =>
    joinSettingsSchema.safeParse({
      on: true,
      questions: [{ ...questions[1], ...question }],
    }).success;
  assert.equal(bad({ options: ["Only"] }), false, "a list needs two");
  assert.equal(bad({ options: ["Idea", "idea"] }), false, "each once");
  assert.equal(bad({ kind: "text" }), false, "a written answer has no list");
  assert.equal(bad({ label: "Two\nlines" }), false);
  assert.equal(bad({ id: "Not An Id" }), false);
  assert.equal(
    joinSettingsSchema.safeParse({
      on: true,
      questions: [questions[0], questions[0]],
    }).success,
    false,
    "ids are unique",
  );
  assert.equal(
    joinSettingsSchema.safeParse({
      on: true,
      questions: Array.from({ length: 6 }, (_, index) => ({
        ...questions[0],
        id: `q${index}`,
      })),
    }).success,
    false,
    "five at most",
  );
  // Nothing saved is off; what can't be read still asks, with no questions.
  assert.deepEqual(readJoinSettings(null), joinOff);
  assert.deepEqual(readJoinSettings(undefined), joinOff);
  assert.deepEqual(readJoinSettings({ on: true, questions }), {
    on: true,
    questions,
  });
  assert.deepEqual(readJoinSettings({ on: "yes" }), {
    on: true,
    questions: [],
  });
});

test("answers to join: required ones, a list's, in the questions' order", () => {
  assert.deepEqual(joinAnswersFor(questions, { answers: [] }), {
    problem: 'Answer "What brings you here?"',
  });
  assert.deepEqual(
    joinAnswersFor(questions, {
      answers: [{ questionId: "why", answer: "   " }],
    }),
    { problem: 'Answer "What brings you here?"' },
  );
  assert.deepEqual(
    joinAnswersFor(questions, {
      answers: [
        { questionId: "why", answer: "To learn" },
        { questionId: "stage", answer: "Retired" },
      ],
    }),
    { problem: 'Choose an answer to "Where are you at?"' },
  );
  assert.deepEqual(
    joinAnswersFor(questions, {
      answers: [
        { questionId: "gone", answer: "Left out" },
        { questionId: "stage", answer: "Selling" },
        { questionId: "why", answer: " To learn " },
      ],
    }),
    {
      answers: [
        {
          questionId: "why",
          label: "What brings you here?",
          answer: "To learn",
        },
        { questionId: "stage", label: "Where are you at?", answer: "Selling" },
      ],
    },
  );
  // An optional one left blank isn't kept.
  assert.deepEqual(
    joinAnswersFor(questions, {
      answers: [{ questionId: "why", answer: "Hi" }],
    }),
    {
      answers: [
        { questionId: "why", label: "What brings you here?", answer: "Hi" },
      ],
    },
  );
});

test("where someone stands: in, waiting, declined for a week, or asked", () => {
  const at = new Date("2026-12-04T12:00:00Z");
  const on = { on: true, questions };
  const row = (
    status: string,
    more: { spaceId?: string | null; decidedAt?: Date | null } = {},
  ) => ({
    spaceId: more.spaceId ?? null,
    status,
    createdAt: new Date(at.getTime() - 10 * day),
    decidedAt: more.decidedAt ?? null,
  });
  // It doesn't ask: nothing to show.
  assert.equal(joinStateOf(joinOff, [], null, at), null);
  // It asks, and they haven't: the questions.
  assert.deepEqual(joinStateOf(on, [], null, at), {
    questions,
    status: "none",
    askedAt: null,
    retryAt: null,
  });
  // In: nothing to show, whatever else there is.
  assert.equal(
    joinStateOf(on, [row("declined"), row("approved")], null, at),
    null,
  );
  // Waiting.
  assert.equal(joinStateOf(on, [row("pending")], null, at)?.status, "pending");
  // Declined two days ago: they ask again five days on.
  const declined = joinStateOf(
    on,
    [row("declined", { decidedAt: new Date(at.getTime() - 2 * day) })],
    null,
    at,
  );
  assert.equal(declined?.status, "declined");
  assert.equal(
    declined?.retryAt,
    new Date(at.getTime() + 5 * day).toISOString(),
  );
  // Declined over a week ago: they can ask again.
  assert.equal(
    joinStateOf(
      on,
      [row("declined", { decidedAt: new Date(at.getTime() - 8 * day) })],
      null,
      at,
    )?.status,
    "none",
  );
  // A space's request doesn't count for the community, nor the other way.
  assert.equal(
    joinStateOf(on, [row("approved", { spaceId: "s1" })], null, at)?.status,
    "none",
  );
  assert.equal(joinStateOf(on, [row("approved")], "s1", at)?.status, "none");
  assert.equal(
    joinStateOf(on, [row("approved", { spaceId: "s1" })], "s1", at),
    null,
  );
});

test("what a locked space says: banned, the community's, the space's, its rule", () => {
  const space = {
    access: { signedIn: true },
    courseTitle: null,
    join: null,
  } as Parameters<typeof lockOf>[1];
  const asked = {
    questions,
    status: "none" as const,
    askedAt: null,
    retryAt: null,
  };
  const person = { id: "u1" } as Parameters<typeof lockOf>[0]["person"];
  assert.match(
    lockOf({ banned: false, person, join: asked }, { ...space, join: asked }),
    /^Ask to join the community/,
  );
  assert.match(
    lockOf({ banned: false, person, join: null }, { ...space, join: asked }),
    /^Ask to join this space/,
  );
  assert.doesNotMatch(
    lockOf({ banned: true, person, join: asked }, space),
    /join/i,
  );
  assert.match(
    joinLockText({ status: "pending", retryAt: null }, "space"),
    /waiting for approval/,
  );
  assert.equal(
    joinLockText(
      { status: "declined", retryAt: "2026-12-11T12:00:00.000Z" },
      "community",
    ),
    "Your request to join the community wasn't approved. You can ask again from 11 December.",
  );
});

test("the bell's line for a decision", () => {
  const note = {
    id: "n1",
    kind: "join" as const,
    detail: "join_approved" as const,
    space: "",
    actors: [],
    count: 1,
    title: "",
    excerpt: "",
    href: "/community",
    read: false,
    createdAt: "2026-12-04T12:00:00.000Z",
  } as unknown as Parameters<typeof communityNotificationSentence>[0];
  assert.equal(
    communityNotificationSentence(note),
    "You're in: your request to join the community was approved",
  );
  assert.equal(
    communityNotificationSentence({
      ...note,
      detail: "join_declined",
      space: "Club",
    }),
    "Your request to join Club wasn't approved",
  );
});

test("profile fields: what can be saved, and members' answers checked", () => {
  assert.ok(
    profileFieldInputSchema.safeParse({ label: "What I do", kind: "text" })
      .success,
  );
  assert.equal(
    profileFieldInputSchema.safeParse({
      label: "Stage",
      kind: "choice",
      options: ["Only"],
    }).success,
    false,
  );
  assert.equal(
    profileFieldInputSchema.safeParse({
      label: "Site",
      kind: "link",
      options: ["A", "B"],
    }).success,
    false,
    "only a list has answers",
  );
  const stage = {
    label: "Stage",
    kind: "choice" as const,
    options: ["Idea", "Selling"],
  };
  assert.equal(profileFieldProblem(stage, "Idea"), null);
  assert.equal(
    profileFieldProblem(stage, "idea"),
    "Stage: choose one of the answers",
  );
  const shop = { label: "Shop", kind: "link" as const, options: [] };
  assert.equal(profileFieldProblem(shop, "https://ana.example/shop"), null);
  assert.match(
    profileFieldProblem(shop, "http://ana.example") ?? "",
    /^Shop: /,
  );
  assert.match(
    profileFieldProblem(shop, "javascript:alert(1)") ?? "",
    /^Shop: /,
  );
  const what = { label: "What I do", kind: "text" as const, options: [] };
  assert.equal(profileFieldProblem(what, "Pottery"), null);
  assert.match(profileFieldProblem(what, "Two\nlines") ?? "", /^What I do: /);
  assert.match(
    profileFieldProblem(what, "x".repeat(500)) ?? "",
    /^What I do: /,
  );
});

test("the directory's field filters: the id, then everything after the colon", () => {
  assert.deepEqual(directoryFieldFilterPairs(["f1:Selling", "f2:a:b"]), [
    { fieldId: "f1", value: "Selling" },
    { fieldId: "f2", value: "a:b" },
  ]);
});

test("the audit rules: admins' changes to fields, and decisions on requests", () => {
  assert.equal(
    matchRule("POST", "/api/admin/members/profile-fields")?.rule.action,
    "profile_field.created",
  );
  assert.equal(
    matchRule("PATCH", "/api/admin/members/profile-fields/f1")?.rule.action,
    "profile_field.updated",
  );
  assert.equal(
    matchRule("DELETE", "/api/admin/members/profile-fields/f1")?.rule.action,
    "profile_field.deleted",
  );
  assert.equal(
    matchRule("PUT", "/api/admin/members/profile-fields/order")?.rule.action,
    "profile_field.reordered",
  );
  assert.equal(matchRule("GET", "/api/admin/members/profile-fields"), null);
  assert.equal(
    matchRule("POST", "/api/community/join-requests/r1/approve")?.rule.action,
    "community.join_approved",
  );
  assert.equal(
    matchRule("POST", "/api/community/join-requests/r1/decline")?.rule.action,
    "community.join_declined",
  );
  // Asking isn't an admin action.
  assert.equal(matchRule("POST", "/api/community/join"), null);
});
