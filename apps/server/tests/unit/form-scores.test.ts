import assert from "node:assert/strict";
import test from "node:test";
import {
  checkAdminAnswers,
  checkFormAnswers,
  computeFormScores,
  defaultFormSettings,
  type FormDefinition,
  type FormField,
  formatFormValue,
  formDefinitionSchema,
  formFieldScore,
  formFollowUps,
  formScoreOptions,
  formTemplate,
  formVisibility,
  npsOf,
  otherAnswer,
  ratingPointLabel,
  ratingRange,
  ratingStyle,
  weekOf,
} from "@repo/contracts";

// PRD 95: rating styles, "Other" with a box, and the scores results show.

const one = (
  fields: Omit<FormField, "id">[],
  extra: Partial<FormDefinition["settings"]> = {},
): FormDefinition =>
  formDefinitionSchema.parse({
    steps: [
      {
        id: "s1",
        fields: fields.map((field, at) => ({ id: `f${at + 1}`, ...field })),
      },
    ],
    settings: { ...defaultFormSettings, ...extra },
  });

const heard: Omit<FormField, "id"> = {
  key: "heard",
  type: "radio",
  label: "How did you hear about us?",
  required: true,
  other: true,
  options: [
    { label: "Search engine", value: "search" },
    { label: "A friend or colleague", value: "friend" },
  ],
};

test("rating styles: their ranges, the words for each point, and the old look kept", () => {
  const base = { id: "f1", key: "r", type: "rating", label: "R" } as const;
  assert.equal(ratingStyle(base), "stars");
  assert.equal(ratingStyle({ ...base, min: 0, max: 10 }), "numbers");
  assert.deepEqual(ratingRange({ ...base, style: "thumbs", min: 3, max: 9 }), {
    min: 0,
    max: 1,
  });
  assert.deepEqual(ratingRange({ ...base, style: "faces", max: 10 }), {
    min: 1,
    max: 5,
  });
  assert.equal(
    ratingPointLabel({ ...base, style: "thumbs" }, 0),
    "Thumbs down",
  );
  assert.equal(
    ratingPointLabel({ ...base, style: "thumbs", highLabel: "Yes" }, 1),
    "Yes",
  );
  assert.equal(ratingPointLabel({ ...base, style: "faces" }, 3), "Neutral");
  assert.equal(
    ratingPointLabel({ ...base, min: 0, max: 10, lowLabel: "Not likely" }, 0),
    "0: Not likely",
  );
  assert.equal(ratingPointLabel({ ...base, min: 0, max: 10 }, 7), "7 of 10");
  assert.equal(formatFormValue({ ...base, style: "thumbs" }, 1), "Thumbs up");
  assert.equal(formatFormValue({ ...base, style: "faces" }, 5), "Very happy");
  assert.equal(formatFormValue({ ...base, min: 0, max: 10 }, 9), "9");
});

test("thumbs accept down (0) as an answer, faces only 1 to 5", () => {
  const definition = one([
    {
      key: "helpful",
      type: "rating",
      label: "Was this page helpful?",
      required: true,
      style: "thumbs",
    },
    { key: "mood", type: "rating", label: "How was it?", style: "faces" },
  ]);
  const down = checkFormAnswers(definition, { helpful: 0 });
  assert.ok(down.ok);
  assert.equal(down.values.helpful, 0);
  assert.equal(checkFormAnswers(definition, { helpful: 2 }).ok, false);
  assert.equal(checkFormAnswers(definition, { helpful: 1, mood: 0 }).ok, false);
  assert.equal(checkFormAnswers(definition, { helpful: 1, mood: 5 }).ok, true);
});

test("Other with a box: stored with what they typed, tidied, and read back", () => {
  const definition = one([heard]);
  const typed = checkFormAnswers(definition, {
    heard: "other:  A newsletter ",
  });
  assert.ok(typed.ok);
  assert.equal(typed.values.heard, "other:A newsletter");
  const bare = checkFormAnswers(definition, { heard: "other:   " });
  assert.ok(bare.ok);
  assert.equal(bare.values.heard, "other");
  // Too long is cut to the box's limit.
  const long = checkFormAnswers(definition, {
    heard: `other:${"x".repeat(400)}`,
  });
  assert.ok(long.ok);
  assert.equal(String(long.values.heard).length, "other:".length + 180);
  assert.equal(otherAnswer(" Podcast "), "other:Podcast");
  // Without Other on, it's not an option.
  const plain = one([{ ...heard, other: undefined }]);
  assert.equal(checkFormAnswers(plain, { heard: "other:Hi" }).ok, false);
  const field = definition.steps[0]?.fields[0];
  assert.ok(field);
  assert.equal(
    formatFormValue(field, "other:A newsletter"),
    "Other: A newsletter",
  );
  assert.equal(
    formatFormValue({ ...field, otherLabel: "Somewhere else" }, "other"),
    "Somewhere else",
  );
  assert.equal(formatFormValue(field, "friend"), "A friend or colleague");
  // Admins can type one in too.
  assert.ok(
    checkAdminAnswers(definition.steps[0]?.fields ?? [], {
      heard: "other:Radio",
    }).ok,
  );
});

test("Other on several choices: once, alongside the options", () => {
  const definition = one([
    { ...heard, key: "where", type: "checkboxes", required: false },
  ]);
  const both = checkFormAnswers(definition, {
    where: ["search", "other:Podcast"],
  });
  assert.ok(both.ok);
  assert.deepEqual(both.values.where, ["search", "other:Podcast"]);
  assert.equal(
    checkFormAnswers(definition, { where: ["other:a", "other:b"] }).ok,
    false,
  );
  const field = definition.steps[0]?.fields[0];
  assert.ok(field);
  assert.equal(
    formatFormValue(field, ["search", "other:Podcast"]),
    "Search engine, Other: Podcast",
  );
});

test("an option already valued 'other' can't sit beside Other", () => {
  const parsed = formDefinitionSchema.safeParse({
    steps: [
      {
        id: "s1",
        fields: [
          {
            ...heard,
            id: "f1",
            options: [
              ...(heard.options ?? []),
              { label: "Other", value: "other" },
            ],
          },
        ],
      },
    ],
    settings: defaultFormSettings,
  });
  assert.equal(parsed.success, false);
});

test("rules on Other match it whatever they typed", () => {
  const definition = one([
    heard,
    {
      key: "more",
      type: "text",
      label: "Where exactly?",
      showIf: {
        match: "all",
        conditions: [{ field: "f1", op: "equals", value: "other" }],
      },
    },
  ]);
  assert.ok(
    formVisibility(definition, { heard: "other:Radio" }).fields.has("f2"),
  );
  assert.ok(formVisibility(definition, { heard: "other" }).fields.has("f2"));
  assert.equal(
    formVisibility(definition, { heard: "search" }).fields.has("f2"),
    false,
  );
});

test("each question's score: found from its settings, or chosen, or off", () => {
  const rating = (extra: Partial<FormField>): FormField => ({
    id: "f1",
    key: "r",
    type: "rating",
    label: "R",
    ...extra,
  });
  assert.equal(formFieldScore(rating({ min: 0, max: 10 })), "nps");
  assert.equal(formFieldScore(rating({})), "csat");
  assert.equal(formFieldScore(rating({ style: "faces" })), "csat");
  assert.equal(formFieldScore(rating({ style: "thumbs" })), "thumbs");
  assert.equal(formFieldScore(rating({ min: 1, max: 10 })), "choices");
  assert.equal(formFieldScore(rating({ min: 0, max: 10, score: "off" })), null);
  assert.equal(
    formFieldScore(rating({ min: 0, max: 10, score: "choices" })),
    "choices",
  );
  // A score that doesn't suit it falls back to the one found.
  assert.equal(
    formFieldScore(rating({ min: 0, max: 10, score: "pmf" })),
    "nps",
  );
  const pmf: FormField = {
    id: "f2",
    key: "pmf",
    type: "radio",
    label: "How would you feel if you could no longer use it?",
    options: [
      { label: "Very disappointed", value: "very" },
      { label: "Somewhat disappointed", value: "somewhat" },
      { label: "Not disappointed", value: "not" },
    ],
  };
  assert.equal(formFieldScore(pmf), "pmf");
  assert.equal(formFieldScore({ ...pmf, options: heard.options }), "choices");
  assert.deepEqual(formScoreOptions({ ...pmf, type: "text" }), []);
});

test("NPS from the feedback template: 40, by week, with follow-ups grouped", () => {
  const definition = formTemplate("feedback").definition();
  const score = definition.steps[0]?.fields[0];
  assert.ok(score);
  assert.deepEqual(
    formFollowUps(definition, score).map((field) => field.key),
    ["improve", "love"],
  );
  const now = new Date("2026-12-01T12:00:00Z");
  const at = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const answers: [number, number, string?][] = [
    [10, 1],
    [10, 2],
    [9, 3, "Love the editor"],
    [9, 8],
    [10, 9],
    [9, 10],
    [8, 1, "Faster pages"],
    [7, 2],
    [3, 3, "More templates"],
    [0, 9, "It kept crashing"],
  ];
  const [nps] = computeFormScores(
    definition,
    answers.map(([value, days, text]) => ({
      answers: {
        score: value,
        ...(text ? { [value >= 9 ? "love" : "improve"]: text } : {}),
      },
      createdAt: at(days),
      page: "/pricing",
    })),
    { since: at(30), now },
  );
  assert.ok(nps && nps.type === "nps");
  assert.equal(nps.score, 40);
  assert.equal(nps.answers, 10);
  assert.equal(npsOf(6, 2, 2), 40);
  assert.equal(npsOf(0, 0, 0), null);
  // Weeks from the window's start to now, Mondays, oldest first.
  assert.equal(nps.weeks[0]?.week, weekOf(at(30)));
  assert.equal(nps.weeks.at(-1)?.week, "2026-11-30");
  assert.equal(
    nps.weeks.reduce((sum, week) => sum + week.answers, 0),
    10,
  );
  const improve = nps.followUps.find((item) => item.field === "improve");
  assert.deepEqual(
    improve?.groups.map((group) => [group.key, group.count]),
    [
      ["passives", 1],
      ["detractors", 2],
    ],
  );
  // Newest first.
  assert.deepEqual(
    improve?.groups[1]?.answers.map((answer) => answer.text),
    ["More templates", "It kept crashing"],
  );
});

test("CSAT, PMF, thumbs by page, and choices with what Other said", () => {
  const definition = one([
    { key: "csat", type: "rating", label: "How was it?", style: "faces" },
    {
      key: "pmf",
      type: "radio",
      label: "How would you feel if you could no longer use it?",
      options: [
        { label: "Very disappointed", value: "very-disappointed" },
        { label: "Somewhat disappointed", value: "somewhat-disappointed" },
        { label: "Not disappointed", value: "not-disappointed" },
      ],
    },
    { key: "helpful", type: "rating", label: "Helpful?", style: "thumbs" },
    heard,
  ]);
  const rows = [
    ["/docs/a", 5, "very-disappointed", 1, "search"],
    ["/docs/a", 4, "very-disappointed", 0, "other:A podcast"],
    ["/docs/b", 2, "not-disappointed", 0, "friend"],
    ["/docs/a", 3, "somewhat-disappointed", 1, "other"],
    [null, 5, "somewhat-disappointed", 1, "search"],
  ] as const;
  const scores = computeFormScores(
    definition,
    rows.map(([page, csat, pmf, helpful, heardFrom], at) => ({
      answers: { csat, pmf, helpful, heard: heardFrom },
      createdAt: new Date(Date.UTC(2026, 10, 20 + at)),
      page,
    })),
    { since: new Date("2026-11-01T00:00:00Z"), now: new Date("2026-12-01") },
  );
  const of = <T extends string>(type: T) =>
    scores.find((score) => score.type === type);
  const csat = of("csat");
  assert.ok(csat && csat.type === "csat");
  assert.equal(csat.score, 3 / 5);
  assert.equal(csat.average, 3.8);
  assert.deepEqual(
    csat.counts.map((item) => [item.label, item.count]),
    [
      ["Very unhappy", 0],
      ["Unhappy", 1],
      ["Neutral", 1],
      ["Happy", 1],
      ["Very happy", 2],
    ],
  );
  const pmf = of("pmf");
  assert.ok(pmf && pmf.type === "pmf");
  assert.equal(pmf.score, 2 / 5);
  assert.equal(pmf.veryValue, "very-disappointed");
  assert.equal(pmf.benchmark, 0.4);
  const thumbs = of("thumbs");
  assert.ok(thumbs && thumbs.type === "thumbs");
  assert.equal(thumbs.score, 3 / 5);
  assert.deepEqual(thumbs.pages, [
    { page: "/docs/a", up: 2, down: 1 },
    { page: "/docs/b", up: 0, down: 1 },
  ]);
  const choices = of("choices");
  assert.ok(choices && choices.type === "choices");
  assert.equal(choices.multiple, false);
  assert.deepEqual(
    choices.counts.map((item) => [item.value, item.count]),
    [
      ["search", 2],
      ["friend", 1],
    ],
  );
  assert.equal(choices.other?.count, 2);
  assert.deepEqual(
    choices.other?.answers.map((answer) => answer.text),
    ["A podcast"],
  );
  // Not keyed heard_from: no comparison with what was tracked.
  assert.equal(choices.tracked, undefined);
});

test("How did you hear about us? beside the source tracked for each visit (part B)", () => {
  const definition = one([{ ...heard, key: "heard_from" }]);
  const rows = [
    ["search", "search"],
    ["search", "direct"],
    ["friend", "direct"],
    ["friend", "social"],
    ["friend", "direct"],
    ["other:A podcast", "direct"],
    ["search", null],
  ] as const;
  const [score] = computeFormScores(
    definition,
    rows.map(([answer, tracked], at) => ({
      answers: { heard_from: answer },
      createdAt: new Date(Date.UTC(2026, 10, 20 + at)),
      page: null,
      tracked,
    })),
    { since: new Date("2026-11-01T00:00:00Z"), now: new Date("2026-12-01") },
  );
  assert.ok(score?.type === "choices" && score.tracked);
  assert.deepEqual(
    score.tracked.rows.map((row) => [
      row.value,
      row.count,
      row.sources.map((entry) => `${entry.source} ${entry.count}`),
    ]),
    [
      ["search", 2, ["search 1", "direct 1"]],
      ["friend", 3, ["direct 2", "social 1"]],
      ["other", 1, ["direct 1"]],
    ],
  );
  assert.equal(score.tracked.direct, 4);
  // A form that keeps only its answers keeps no visit to read.
  assert.equal(score.tracked.untracked, 1);
  // Several choices: each picked counts the visit's source once.
  const many = one([
    {
      ...heard,
      key: "heard_from",
      type: "checkboxes",
      required: false,
    },
  ]);
  const [both] = computeFormScores(
    many,
    [
      {
        answers: { heard_from: ["search", "friend"] },
        createdAt: new Date("2026-11-20T00:00:00Z"),
        page: null,
        tracked: "email",
      },
    ],
    { since: new Date("2026-11-01T00:00:00Z"), now: new Date("2026-12-01") },
  );
  assert.ok(both?.type === "choices" && both.tracked);
  assert.deepEqual(
    both.tracked.rows.map((row) => row.count),
    [1, 1, 0],
  );
  assert.equal(both.tracked.direct, 0);
});

test("NPS rounds half away from zero, so a small negative score isn't flattered", () => {
  // 2 promoters, 3 passives and 3 detractors: -12.5; the mirror, +12.5.
  assert.equal(npsOf(2, 3, 3), -13);
  assert.equal(npsOf(3, 3, 2), 13);
  assert.ok(Object.is(npsOf(1, 0, 1), 0));
});

test("answers outside the question's scale now are left out, and counted", () => {
  // A live 0–10 question switched to faces: old 0s and 6–10s no longer fit.
  const definition = one([
    { key: "how", type: "rating", label: "How was it?", style: "faces" },
  ]);
  const now = new Date("2026-12-01T12:00:00Z");
  const [csat] = computeFormScores(
    definition,
    [5, 4, 2, 9, 10, 0, 3.5].map((value) => ({
      answers: { how: value },
      createdAt: now,
      page: null,
    })),
    { since: new Date(now.getTime() - 7 * 86_400_000), now },
  );
  assert.ok(csat && csat.type === "csat");
  assert.equal(csat.answers, 3);
  assert.equal(csat.outside, 4);
  assert.equal(csat.satisfied, 2);
  assert.equal(csat.average, 3.7);
  // Thumbs: only 0 and 1 count.
  const [thumbs] = computeFormScores(
    one([{ key: "up", type: "rating", label: "Helpful?", style: "thumbs" }]),
    [1, 0, 1, 7].map((value) => ({
      answers: { up: value },
      createdAt: now,
      page: "/docs",
    })),
    { since: new Date(now.getTime() - 7 * 86_400_000), now },
  );
  assert.ok(thumbs && thumbs.type === "thumbs");
  assert.deepEqual([thumbs.up, thumbs.down, thumbs.outside], [2, 1, 1]);
});
