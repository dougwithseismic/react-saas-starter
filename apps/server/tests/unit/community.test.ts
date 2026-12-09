import assert from "node:assert/strict";
import test from "node:test";
import {
  type AccessViewer,
  communityAddress,
  communityBodyProblem,
  communityBodyUnsafe,
  communityEmailTopicSchema,
  communityEmailTopicSentence,
  communityExcerpt,
  communityHref,
  communityLimits,
  communityMentions,
  communityMuteInputSchema,
  communityMuteNote,
  communityNotificationSentence,
  communityPathSchema,
  communityPostInputSchema,
  communityPreferencesInputSchema,
  communityReportInputSchema,
  mentionedMemberId,
  mentionMarkdown,
  slowModeLabel,
  spaceAccessSchema,
  spaceInputSchema,
  spaceLockText,
  spaceOpens,
  spaceSlugSchema,
  templateChat,
  templateCommunity,
} from "@repo/contracts";
import { describeCommunityChatSample } from "../../src/modules/community/chat-sample.js";
import {
  createLinkPreviewer,
  plainPreview,
  previewFromHtml,
} from "../../src/modules/community/link-preview.js";
import { describeCommunitySamples } from "../../src/modules/community/samples.js";

// The community's rules that need no database (PRD 102, parts A1 and A2):
// its addresses, who a space opens for and what unlocks it, mentions, what
// a body may hold, the bell's sentences, link previews, the sample spaces
// and posts with the site patch's line about them, and part A2's words and
// inputs: slow mode, mutes, reports, settings and email links.

const post = "0b5c2f4e-8a1d-4c3b-9e7f-1a2b3c4d5e6f";

test("community addresses: home, a space and a thread under the base", () => {
  assert.deepEqual(communityAddress("/community", "/community"), {
    view: "home",
  });
  assert.deepEqual(communityAddress("/community", "/community/"), {
    view: "home",
  });
  assert.deepEqual(communityAddress("/community", "/community/general?q=x"), {
    view: "space",
    space: "general",
  });
  assert.deepEqual(
    communityAddress("/community", `/community/general/${post}#reply-1`),
    { view: "post", space: "general", post },
  );
  // Moved to two parts in Site settings.
  assert.deepEqual(communityAddress("/club/talk", "/club/talk/wins"), {
    view: "space",
    space: "wins",
  });
  // Anything else isn't the community's.
  assert.equal(communityAddress("/community", "/communityx"), null);
  assert.equal(communityAddress("/community", "/blog/community"), null);
  assert.equal(communityAddress("/community", "/community/general/1"), null);
  assert.equal(
    communityAddress("/community", `/community/general/${post}/more`),
    null,
  );
  assert.equal(communityAddress("/community", "/community/Bad_Slug"), null);
  assert.equal(
    communityHref.post("/community", "general", post, "r1"),
    `/community/general/${post}#reply-r1`,
  );
});

test("the community's address is one or two parts the app doesn't use", () => {
  const parse = (value: string) => communityPathSchema.safeParse(value);
  assert.equal(parse("community").data, "/community");
  assert.equal(parse("/Club/Talk/").data, "/club/talk");
  // Reserved, except its own default.
  assert.equal(parse("/community").success, true);
  assert.equal(parse("/admin").success, false);
  assert.equal(parse("/feeds/x").success, false);
  assert.equal(parse("/a/b/c").success, false);
  assert.equal(parse("/two--hyphens").success, false);
  // Spaces can't take the addresses later parts use.
  assert.equal(spaceSlugSchema.safeParse("members").success, false);
  assert.equal(spaceSlugSchema.safeParse("Wins").data, "wins");
});

test("who a space opens for, and what unlocks it", () => {
  const out: AccessViewer = { signedIn: false, plans: [], staff: false };
  const free: AccessViewer = { signedIn: true, plans: ["free"], staff: false };
  const pro: AccessViewer = { signedIn: true, plans: ["pro"], staff: false };
  const team: AccessViewer = { signedIn: true, plans: ["team"], staff: false };
  const staff: AccessViewer = { signedIn: true, plans: [], staff: true };

  // Nobody signed out, ever: not even a space for everyone signed in.
  assert.equal(spaceOpens({ signedIn: true }, out), false);
  assert.equal(spaceOpens({ signedIn: true }, free), true);
  assert.equal(spaceOpens({ paid: true }, free), false);
  assert.equal(spaceOpens({ paid: true }, pro), true);
  assert.equal(spaceOpens({ plans: ["team"] }, pro), false);
  assert.equal(spaceOpens({ plans: ["team"] }, team), true);
  assert.equal(spaceOpens({ feature: "auditLog" }, pro), false);
  assert.equal(spaceOpens({ feature: "auditLog" }, team), true);
  // Staff and the space's moderators always; a rule this build can't read
  // opens for no one else.
  assert.equal(spaceOpens({ plans: ["team"] }, staff), true);
  assert.equal(
    spaceOpens({ plans: ["team"] }, free, { moderator: true }),
    true,
  );
  assert.equal(spaceOpens(null, pro), false);

  // A course space: enrolled, in a course that still opens for them.
  const course = { id: "c1", title: "Launch it", opens: true };
  const enrolled: AccessViewer = {
    ...free,
    courseClocks: {
      c1: {
        enrolledAt: new Date(0).toISOString(),
        cohortStartsAt: null,
        done: [],
      },
    },
  };
  assert.equal(spaceOpens({ course: "c1" }, free, { course }), false);
  assert.equal(spaceOpens({ course: "c1" }, enrolled, { course }), true);
  assert.equal(
    spaceOpens({ course: "c1" }, enrolled, {
      course: { ...course, opens: false },
    }),
    false,
  );
  assert.equal(spaceOpens({ course: "c1" }, enrolled, { course: null }), false);

  assert.equal(
    spaceLockText({ signedIn: true }, { signedIn: false }),
    "Sign in to read this space.",
  );
  assert.match(spaceLockText({ plans: ["team"] }, { signedIn: true }), /Team/);
  assert.equal(
    spaceLockText(
      { course: "c1" },
      { signedIn: true, courseTitle: "Launch it" },
    ),
    "For students of Launch it. Start the course to join in.",
  );
  // "Free with your email" is for pages: everyone here is signed in.
  assert.equal(spaceAccessSchema.safeParse({ email: true }).success, false);
  assert.equal(spaceAccessSchema.safeParse({ course: "c1" }).success, true);
});

test("mentions are links to a member, each counted once", () => {
  const ana = mentionMarkdown({ id: "u_ana", name: "Ana [admin]" });
  assert.equal(ana, "[@Ana admin](#member-u_ana)");
  assert.equal(mentionedMemberId("#member-u_ana"), "u_ana");
  assert.equal(mentionedMemberId("#member-"), null);
  assert.equal(mentionedMemberId("/members/u_ana"), null);
  assert.deepEqual(
    communityMentions(
      `Thanks ${ana} and [@Bo](#member-u_bo), again ${ana}. [docs](/docs)`,
    ),
    ["u_ana", "u_bo"],
  );
  // Mentions in code aren't mentions.
  assert.deepEqual(communityMentions("`[@Ana](#member-u_ana)`"), []);
});

test("what a body may hold, and how it reads in a card", () => {
  assert.equal(
    communityBodyProblem("Hello **there**, see [docs](/docs)."),
    null,
  );
  assert.equal(
    communityBodyProblem("![chart](https://example.com/chart.png)"),
    null,
  );
  assert.notEqual(communityBodyProblem("[x](javascript:alert(1))"), null);
  assert.notEqual(communityBodyProblem("![x](http://example.com/a.png)"), null);
  assert.equal(
    communityPostInputSchema.safeParse({ body: "   " }).success,
    false,
  );
  assert.equal(
    communityPostInputSchema.safeParse({
      body: "Hi",
      link: "http://example.com",
    }).success,
    false,
  );
  assert.equal(
    communityExcerpt("# Title\n\nFirst *line*.\n\nSecond line.", 18),
    "Title First line.…",
  );
});

test("a body nested too deeply is refused before it can take a thread down", () => {
  const limit = communityLimits.nesting;
  const tooDeep = /nested too deeply/;
  // Quotes and lists go `limit` deep, however they're written.
  assert.equal(communityBodyProblem(`${"> ".repeat(limit)}deep`), null);
  assert.match(
    communityBodyProblem(`${"> ".repeat(limit + 1)}deep`) ?? "",
    tooDeep,
  );
  assert.match(
    communityBodyProblem(`${">".repeat(limit + 1)}x`) ?? "",
    tooDeep,
  );
  assert.match(
    communityBodyProblem(`${"- ".repeat(limit + 1)}item`) ?? "",
    tooDeep,
  );
  assert.match(
    communityBodyProblem(
      Array.from(
        { length: limit + 2 },
        (_, depth) => `${"  ".repeat(depth)}- level ${depth}`,
      ).join("\n"),
    ) ?? "",
    tooDeep,
  );
  assert.match(
    communityBodyProblem(`${"> 1. ".repeat(6)}mixed`) ?? "",
    tooDeep,
  );
  // Thousands deep overflows the Markdown parser's stack: refused, never
  // thrown, and nothing reads it as mentions or a card's excerpt.
  for (const depth of [5000, 9000]) {
    const body = `${">".repeat(depth)}[@Ana](#member-u_ana)`;
    assert.doesNotThrow(() => communityBodyProblem(body));
    assert.match(communityBodyProblem(body) ?? "", tooDeep);
    assert.doesNotThrow(() => communityMentions(body));
    assert.doesNotThrow(() => communityExcerpt(body, 80));
  }
  // A rule of stars isn't a list, and plain text isn't nested.
  assert.equal(
    communityBodyProblem(`Above\n\n${"*".repeat(13)}\n\nBelow`),
    null,
  );
  assert.equal(communityBodyProblem("Plain words.\n\nMore of them."), null);
});

test("a body with thousands of formatting marks is refused", () => {
  const limit = communityLimits.marks;
  // Emphasis parses in time that grows with the square of its marks.
  const marked = `${"*_".repeat(limit / 2 + 1)}x${"_*".repeat(limit / 2 + 1)}`;
  assert.match(communityBodyProblem(marked) ?? "", /formatting marks/);
  assert.equal(communityBodyProblem(`${"**bold** ".repeat(50)}`), null);
  // Marks in a code block are code, not formatting.
  const code = `\`\`\`\n${"*".repeat(limit + 10)}\n\`\`\``;
  assert.equal(communityBodyProblem(code), null);
});

test("the browser skips parsing a body past the limits, by a line scan alone", () => {
  // A body saved before the limits is never handed to the parser.
  assert.equal(communityBodyUnsafe(`${">".repeat(20_000)}deep`), true);
  assert.equal(communityBodyUnsafe("*_".repeat(communityLimits.marks)), true);
  // Anything the server would take is drawn as usual.
  assert.equal(
    communityBodyUnsafe(`${"> ".repeat(communityLimits.nesting)}deep`),
    false,
  );
  assert.equal(communityBodyUnsafe("Thanks **Bo**, [a link](/docs)."), false);
});

test("the bell's sentences name who did it and how many others", () => {
  assert.equal(
    communityNotificationSentence({
      kind: "mention",
      actors: ["Ana"],
      count: 1,
    }),
    "Ana mentioned you",
  );
  assert.equal(
    communityNotificationSentence({
      kind: "reaction",
      actors: ["Ana", "Bo"],
      count: 2,
    }),
    "Ana and Bo reacted to your post",
  );
  assert.equal(
    communityNotificationSentence({
      kind: "reaction",
      actors: ["Ana", "Bo", "Cy"],
      count: 5,
    }),
    "Ana and 4 others reacted to your post",
  );
  assert.equal(
    communityNotificationSentence({ kind: "reply", actors: [], count: 1 }),
    "Someone replied to you",
  );
});

test("a link preview reads Open Graph first, and refuses private addresses", async () => {
  const html = `<html><head>
    <title>Plain title</title>
    <meta property="og:title" content="Ship it &amp; see">
    <meta name="description" content="  The   long
      description ">
    <meta property="og:site_name" content="Example">
  </head></html>`;
  assert.deepEqual(previewFromHtml("https://www.example.com/a", html), {
    url: "https://www.example.com/a",
    site: "Example",
    title: "Ship it & see",
    description: "The long description",
  });
  assert.deepEqual(
    previewFromHtml("https://www.example.com/a", "<title>Only</title>"),
    {
      url: "https://www.example.com/a",
      site: "example.com",
      title: "Only",
      description: null,
    },
  );
  // A member can't make the server read its own network: the guard refuses
  // before any connection, and the preview is just the address.
  const preview = createLinkPreviewer();
  assert.deepEqual(
    await preview("https://127.0.0.1/admin"),
    plainPreview("https://127.0.0.1/admin"),
  );
  assert.deepEqual(
    await preview("https://[::1]/"),
    plainPreview("https://[::1]/"),
  );
});

test("the sample community: spaces and posts an admin could have made, and the patch's line", () => {
  const { spaces, posts } = templateCommunity;
  assert.deepEqual(
    spaces.map((space) => [space.slug, space.type]),
    [
      ["announcements", "announcements"],
      ["introductions", "discussion"],
      ["questions", "discussion"],
    ],
  );
  for (const { id, ...input } of spaces) {
    // Marked as samples, and valid as Admin → Community's own.
    assert.ok(id.startsWith("sample_space_"), id);
    const check = spaceInputSchema.safeParse(input);
    assert.ok(check.success, `${input.slug}: ${check.error?.message}`);
  }
  // A welcome post, pinned, in Announcements, and a starter thread in each
  // of the others.
  assert.deepEqual(
    posts.map((post) => [post.spaceId, post.pinned]),
    spaces.map((space, index) => [space.id, index === 0]),
  );
  for (const post of posts) {
    assert.equal(communityBodyProblem(post.body), null, post.title);
    assert.ok(
      communityPostInputSchema.safeParse({ title: post.title, body: post.body })
        .success,
      post.title,
    );
    // Its id makes a thread's address.
    assert.deepEqual(
      communityAddress("/community", `/community/questions/${post.id}`),
      { view: "post", space: "questions", post: post.id },
    );
  }
  assert.equal(new Set(posts.map((post) => post.id)).size, posts.length);

  const added = { added: { spaces: 3, posts: 3 }, reason: null } as const;
  assert.equal(
    describeCommunitySamples({ ...added, author: "Avery Chen" }, true),
    "Community: added 3 sample spaces, a welcome post and 2 starter threads, posted by Avery Chen. Admin → Community can change them.",
  );
  assert.equal(
    describeCommunitySamples({ ...added, author: "Avery Chen" }, false),
    "Community: adds 3 sample spaces, a welcome post and 2 starter threads, posted by Avery Chen. Admin → Community can change them.",
  );
  assert.equal(
    describeCommunitySamples(
      { added: { spaces: 3, posts: 0 }, author: null, reason: null },
      true,
    ),
    "Community: added 3 sample spaces, without the welcome post and starter threads, because the site has no admin yet to post them. Admin → Community can change them.",
  );
  assert.equal(
    describeCommunitySamples(
      { added: null, author: null, reason: "they were added before" },
      true,
    ),
    "Community: no sample spaces added, because they were added before.",
  );
});

test("the sample chat: a chat space an admin could have made, short messages in a thread, and the patch's line", () => {
  const { space, message, thread } = templateChat;
  const { id, ...input } = space;
  assert.ok(id.startsWith("sample_space_"), id);
  assert.equal(input.type, "chat");
  const check = spaceInputSchema.safeParse(input);
  assert.ok(check.success, `${input.slug}: ${check.error?.message}`);
  // Its address is free beside the sample spaces.
  assert.ok(
    !templateCommunity.spaces.some(
      (each) => each.id === id || each.slug === space.slug,
    ),
  );
  const lines = [message, ...thread];
  for (const line of lines) {
    // A chat message: no title, within the chat's limit, and a safe body.
    assert.equal(communityBodyProblem(line.body), null, line.id);
    assert.ok(line.body.length <= communityLimits.chatMessage, line.id);
    // Its id makes a thread's address.
    assert.deepEqual(
      communityAddress("/community", `/community/${space.slug}/${line.id}`),
      { view: "post", space: space.slug, post: line.id },
    );
  }
  assert.equal(new Set(lines.map((line) => line.id)).size, lines.length);
  // The message first, then its replies, oldest first.
  assert.deepEqual(
    lines.map((line) => line.minutesAgo),
    [...lines.map((line) => line.minutesAgo)].sort((a, b) => b - a),
  );

  assert.equal(
    describeCommunityChatSample(
      {
        added: { space: "Lounge", replies: 2 },
        author: "Avery Chen",
        reason: null,
      },
      false,
    ),
    "Chat: adds a sample chat space, Lounge, with a welcome message and a thread of 2 replies under it, posted by Avery Chen. Admin → Community can change it.",
  );
  assert.equal(
    describeCommunityChatSample(
      { added: null, author: null, reason: "it was added before" },
      true,
    ),
    "Chat: no sample chat space added, because it was added before.",
  );
});

test("the settings and the queue have their own addresses, which no space can take", () => {
  assert.deepEqual(communityAddress("/community", "/community/settings"), {
    view: "settings",
  });
  assert.deepEqual(communityAddress("/club/talk", "/club/talk/moderation/"), {
    view: "moderation",
  });
  assert.equal(communityHref.settings("/club/talk"), "/club/talk/settings");
  assert.equal(communityHref.moderation("/community"), "/community/moderation");
  for (const slug of ["settings", "moderation"])
    assert.equal(spaceSlugSchema.safeParse(slug).success, false);
});

test("part A2's words: slow mode, mutes, outcomes and what an email link turns off", () => {
  assert.equal(slowModeLabel(0), "Off");
  assert.equal(slowModeLabel(30), "30 seconds");
  assert.equal(slowModeLabel(60), "1 minute");
  assert.equal(slowModeLabel(900), "15 minutes");
  assert.equal(slowModeLabel(3600), "1 hour");

  assert.equal(
    communityMuteNote("Questions", "2026-12-04T09:00:00.000Z"),
    "A moderator muted you in Questions until 4 Dec. You can still read.",
  );
  assert.equal(
    communityMuteNote(null, null),
    "A moderator muted you in this community. You can still read.",
  );

  // An outcome never names the moderator, whoever is in `actors`.
  const outcome = communityNotificationSentence({
    kind: "outcome",
    detail: "report_dismissed",
    actors: ["Mo"],
    count: 1,
  });
  assert.equal(outcome, "A moderator checked your report and left the post up");
  assert.equal(
    communityNotificationSentence({
      kind: "post",
      actors: ["Ana"],
      count: 1,
      space: "Questions",
    }),
    "Ana posted in Questions",
  );

  assert.equal(communityEmailTopicSentence("digest"), "the community digest");
  assert.equal(
    communityEmailTopicSentence("space:abc", "Wins"),
    "emails about new posts in Wins",
  );
  assert.equal(
    communityEmailTopicSentence("space:abc", null),
    "emails about new posts in that space",
  );
  assert.equal(
    communityEmailTopicSchema.safeParse("space:abc_1").success,
    true,
  );
  for (const bad of ["all", "space:", "space:a/b", "digest "])
    assert.equal(communityEmailTopicSchema.safeParse(bad).success, false);
});

test("part A2's inputs: a report, a mute and a settings change", () => {
  assert.deepEqual(communityReportInputSchema.parse({ reason: "spam" }), {
    reason: "spam",
    note: "",
  });
  assert.equal(
    communityReportInputSchema.safeParse({ reason: "rude" }).success,
    false,
  );
  assert.equal(
    communityReportInputSchema.safeParse({ reason: "other", by: "u_1" })
      .success,
    false,
  );

  const mute = { userId: "u_1", spaceId: null, reason: "" };
  assert.equal(
    communityMuteInputSchema.safeParse({ ...mute, days: 7 }).success,
    true,
  );
  assert.equal(
    communityMuteInputSchema.safeParse({ ...mute, days: null }).success,
    true,
  );
  assert.equal(
    communityMuteInputSchema.safeParse({ ...mute, days: 5 }).success,
    false,
  );

  assert.equal(
    communityPreferencesInputSchema.safeParse({
      email: { digest: "daily" },
      spaces: [{ id: "space_1", email: "none" }],
    }).success,
    true,
  );
  assert.equal(
    communityPreferencesInputSchema.safeParse({ email: { digest: "hourly" } })
      .success,
    false,
  );
  assert.equal(
    communityPreferencesInputSchema.safeParse({ sending: true }).success,
    false,
  );
});
