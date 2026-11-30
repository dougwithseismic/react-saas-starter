import assert from "node:assert/strict";
import test from "node:test";
import {
  commentAnchorSchema,
  commentParts,
  commentText,
  decodeMentions,
  encodeMentions,
  mentionedIds,
  pageCommentReadSchema,
} from "@repo/contracts";

// Comment text (PRD 83, part A): mentions as tokens, links, and back.

test("mentions are stored as tokens, longest names first, and found once each", () => {
  const ada = { id: "user_ada", name: "Ada" };
  const lovelace = { id: "user_al", name: "Ada Lovelace" };
  const body = encodeMentions("@Ada Lovelace and @Ada, and @Adam stays text", [
    ada,
    lovelace,
  ]);
  assert.equal(body, "<@user_al> and <@user_ada>, and @Adam stays text");
  assert.deepEqual(mentionedIds(`${body} <@user_ada>`), [
    "user_al",
    "user_ada",
  ]);
  // Names with pattern characters are matched literally.
  assert.equal(
    encodeMentions("hi @J.R. (Bob)", [{ id: "user_jr", name: "J.R. (Bob)" }]),
    "hi <@user_jr>",
  );
});

test("a stored comment goes back into the composer with who it mentions", () => {
  const people = [
    { id: "user_ada", name: "Ada Lovelace" },
    { id: "user_lin", name: "Lin Park" },
  ];
  assert.deepEqual(
    decodeMentions("<@user_lin> and <@user_lin>, <@user_gone>", people),
    {
      text: "@Lin Park and @Lin Park, @someone",
      picked: [{ id: "user_lin", name: "Lin Park" }],
    },
  );
  const { text, picked } = decodeMentions("Ask <@user_ada>", people);
  assert.equal(encodeMentions(text, picked), "Ask <@user_ada>");
  // Someone who's no longer an admin comes back as words, not a mention.
  const later = decodeMentions("Ask <@user_ada> and <@user_mo>", people, [
    { id: "user_mo", name: "Mo" },
  ]);
  assert.deepEqual(later, {
    text: "Ask @Ada Lovelace and @Mo",
    picked: [{ id: "user_ada", name: "Ada Lovelace" }],
  });
  assert.equal(
    encodeMentions(later.text, later.picked),
    "Ask <@user_ada> and @Mo",
  );
});

test("a read names each thread and the newest comment shown, as a time", () => {
  const seen = "2026-11-30T10:00:00.000Z";
  assert.equal(
    pageCommentReadSchema.safeParse({ threads: [{ id: "t1", seen }] }).success,
    true,
  );
  for (const bad of [
    { threads: [] },
    { threadIds: ["t1"] },
    { threads: [{ id: "t1", seen: "yesterday" }] },
    { threads: [{ id: "", seen }] },
    {
      threads: Array.from({ length: 201 }, (_, index) => ({
        id: `t${index}`,
        seen,
      })),
    },
  ])
    assert.equal(
      pageCommentReadSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad).slice(0, 80),
    );
});

test("comment parts keep text, mentions and only safe links", () => {
  assert.deepEqual(
    commentParts(
      "See https://example.com/a?b=1. Ask <@user_lin>\njavascript:alert(1)",
    ),
    [
      { kind: "text", text: "See " },
      {
        kind: "link",
        href: "https://example.com/a?b=1",
        text: "https://example.com/a?b=1",
      },
      { kind: "text", text: ". Ask " },
      { kind: "mention", id: "user_lin" },
      { kind: "text", text: "\njavascript:alert(1)" },
    ],
  );
  assert.deepEqual(commentParts("<b>hi</b>"), [
    { kind: "text", text: "<b>hi</b>" },
  ]);
  assert.equal(
    commentText("Thanks <@user_lin>, <@user_gone>", { user_lin: "Lin Park" }),
    "Thanks @Lin Park, @someone",
  );
});

test("a pin's anchor stays in range and names a known breakpoint", () => {
  const anchor = {
    nodeId: "heading",
    x: 0.5,
    y: 1,
    pageX: 300,
    pageY: 200,
    breakpoint: "tablet",
  };
  assert.equal(commentAnchorSchema.safeParse(anchor).success, true);
  assert.equal(
    commentAnchorSchema.safeParse({ ...anchor, nodeId: null }).success,
    true,
  );
  for (const bad of [
    { x: 1.5 },
    { pageX: -1 },
    { breakpoint: "watch" },
    { nodeId: "a b" },
  ])
    assert.equal(
      commentAnchorSchema.safeParse({ ...anchor, ...bad }).success,
      false,
      JSON.stringify(bad),
    );
});
