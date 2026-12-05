import assert from "node:assert/strict";
import test from "node:test";
import {
  communityBodyProblem,
  eventRoomMessageInputSchema,
  eventRoomSummary,
} from "@repo/contracts";

/*
 * An event's live room (PRD 118, part C): what a message may be, and the
 * room as the event's chat summary once it ends.
 */

const room = {
  pinned: null,
  questions: [],
  chat: [],
  attended: 0,
  timeZone: "Europe/London",
};

test("a chat message and a question have their own lengths", () => {
  const parse = (kind: string, body: string) =>
    eventRoomMessageInputSchema.safeParse({ kind, body }).success;
  assert.equal(parse("chat", "Hello"), true);
  assert.equal(parse("chat", "  "), false);
  assert.equal(parse("chat", "x".repeat(500)), true);
  assert.equal(parse("chat", "x".repeat(501)), false);
  assert.equal(parse("question", "x".repeat(300)), true);
  assert.equal(parse("question", "x".repeat(301)), false);
  // Control characters and bidi overrides go; line breaks and marks stay.
  const body = (raw: string) =>
    eventRoomMessageInputSchema.parse({ kind: "chat", body: raw }).body;
  assert.equal(body("a\u0000b\u0007c\u007fd"), "abcd");
  assert.equal(body("safe\u202Etxt.exe\u2066x\u2069"), "safetxt.exex");
  assert.equal(body("one\ntwo\u200F"), "one\ntwo\u200F");
  assert.equal(parse("chat", "\u202E\u0000 "), false);
  assert.equal(parse("poll", "Hi"), false);
});

test("an empty room makes no summary", () => {
  assert.equal(eventRoomSummary({ ...room, attended: 4 }), "");
});

test("the summary: who came, the pinned message, top questions, the chat", () => {
  const summary = eventRoomSummary({
    ...room,
    pinned: { name: "Host", body: "Slides: https://example.com/slides" },
    questions: [
      { name: "Ana", body: "Will it be recorded?", votes: 3, answered: true },
      { name: "Bo", body: "Pricing?", votes: 1, answered: false },
    ],
    chat: [
      { name: "Ana", body: "Hi all", at: "2026-12-05T19:01:00Z" },
      { name: "Bo", body: "Hello\nthere", at: "2026-12-05T19:02:00Z" },
    ],
    attended: 2,
  });
  assert.equal(
    summary,
    [
      "2 members came to the room: 2 questions and 2 chat messages.",
      "Pinned by the host: Slides: `https://example.com/slides`",
      "### Top questions\n\n1. Will it be recorded? (Ana, 3 votes, answered)\n2. Pricing? (Bo, 1 vote)",
      "### The chat\n\n- 19:01 Ana: Hi all\n- 19:02 Bo: Hello there",
    ].join("\n\n"),
  );
  assert.equal(communityBodyProblem(summary), null);
});

test("members' words never format, and break no rule", () => {
  const summary = eventRoomSummary({
    ...room,
    chat: [
      {
        name: "Eve <b>",
        body: "**bold** [x](javascript:alert(1)) ![i](http://x) | a | # h ~~s~~ `c` &amp;",
        at: "2026-12-05T19:00:00Z",
      },
    ],
    attended: 1,
  });
  assert.equal(communityBodyProblem(summary), null);
  assert.match(summary, /\\\*\\\*bold\\\*\\\*/);
  assert.match(summary, /\\\[x\\\]/);
  assert.match(summary, /Eve \\<b\\>/);
  assert.ok(!summary.includes("<b>"));
  // Addresses go in as code: nobody chose to link them here.
  const links = eventRoomSummary({
    ...room,
    chat: [
      {
        name: "Ana",
        body: "see http://x.com, www.y.com, x.www.z.com and https://www.ok.example.com/a_b",
        at: "2026-12-05T19:00:00Z",
      },
    ],
    attended: 1,
  });
  assert.equal(communityBodyProblem(links), null);
  assert.match(
    links,
    /see `http:\/\/x\.com,` `www\.y\.com,` x\.`www\.z\.com` and `https:\/\/www\.ok\.example\.com\/a_b`$/,
  );
});

test("a long chat is cut to fit, saying how much was left out", () => {
  const chat = Array.from({ length: 400 }, (_, n) => ({
    name: `Member ${n}`,
    body: `Message number ${n} ${"x".repeat(80)}`,
    at: "2026-12-05T19:00:00Z",
  }));
  const summary = eventRoomSummary(
    { ...room, chat, said: 2500, attended: 90 },
    { max: 5_000 },
  );
  assert.ok(summary.length <= 5_000);
  assert.match(
    summary,
    /^90 members came to the room: 0 questions and 2500 chat messages\./,
  );
  const kept = summary
    .split("\n")
    .filter((line) => line.startsWith("- ")).length;
  assert.ok(kept > 10 && kept < 400);
  assert.match(summary, new RegExp(`And ${2500 - kept} more messages\\.$`));
  // Formatting marks count against the community's limit too.
  const marked = eventRoomSummary({
    ...room,
    chat: Array.from({ length: 300 }, () => ({
      name: "Ana",
      body: "*_*_*_*_",
      at: "2026-12-05T19:00:00Z",
    })),
    attended: 1,
  });
  assert.equal(communityBodyProblem(marked), null);
  assert.match(marked, /more messages\.$/);
});
