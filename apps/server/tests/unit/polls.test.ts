import assert from "node:assert/strict";
import test from "node:test";
import {
  blankPoll,
  type EmailPost,
  emailSlots,
  fillEmail,
  type Poll,
  paywallBreakLine,
  pollClosed,
  pollClosingText,
  pollEditLosses,
  pollInputSchema,
  pollSettingsOf,
  pollShare,
  settlePoll,
} from "@repo/contracts";
import { renderNewsletterEmail } from "@repo/emails";

/*
 * Polls (PRD 120) as the contracts have them: what a poll may be, how an
 * edit keeps answers' ids (and so their votes) and what it costs, the
 * closing time, and the poll in a newsletter email as one signed link per
 * answer.
 */

const input = (more: Record<string, unknown> = {}) =>
  pollInputSchema.parse({
    question: "Which plan are you on?",
    answers: [{ label: "Free" }, { label: "Team" }],
    ...more,
  });

test("a poll: a question, two to ten answers, each once, on one line", () => {
  const poll = input();
  assert.equal(poll.multiple, false);
  assert.equal(poll.closesAt, null);
  assert.equal(poll.results, "voters");
  assert.equal(poll.anonymous, false);
  const refused = (more: Record<string, unknown>) =>
    pollInputSchema.safeParse({
      question: "Which plan are you on?",
      answers: [{ label: "Free" }, { label: "Team" }],
      ...more,
    }).success;
  assert.equal(refused({ question: "  " }), false);
  assert.equal(refused({ question: "Line one\nline two" }), false);
  assert.equal(refused({ answers: [{ label: "Only" }] }), false);
  assert.equal(
    refused({
      answers: Array.from({ length: 11 }, (_, n) => ({ label: `A${n}` })),
    }),
    false,
  );
  assert.equal(
    refused({ answers: [{ label: "Free" }, { label: "free" }] }),
    false,
  );
  assert.equal(
    refused({
      answers: [
        { id: "a1", label: "Free" },
        { id: "a1", label: "Team" },
      ],
    }),
    false,
  );
  assert.equal(
    refused({
      answers: [{ id: "no spaces", label: "Free" }, { label: "Team" }],
    }),
    false,
  );
  assert.equal(refused({ extra: true }), false);
  assert.equal(refused({ closesAt: "tomorrow" }), false);
  // A new poll in an editor isn't one yet: its answers are still to write.
  assert.equal(pollInputSchema.safeParse(blankPoll()).success, false);
});

test("an edit keeps the poll's id and each named answer's, never another's", () => {
  const first = settlePoll(input(), null);
  assert.match(first.id, /^[a-f0-9]{12}$/);
  const [free, team] = first.answers;
  assert.ok(free && team);
  assert.notEqual(free.id, team.id);
  const edited = settlePoll(
    input({
      answers: [
        { id: team.id, label: "Team (renamed)" },
        { id: "someone-elses", label: "Pro" },
      ],
    }),
    first,
  );
  assert.equal(edited.id, first.id);
  assert.deepEqual(edited.answers[0], { id: team.id, label: "Team (renamed)" });
  assert.notEqual(edited.answers[1]?.id, "someone-elses");
  // What it costs the votes: the answer taken away.
  assert.deepEqual(pollEditLosses(first, edited), {
    all: false,
    answers: [free.id],
  });
  // Several each to one each, a removed poll, a new one: every vote.
  const several = settlePoll(input({ multiple: true }), null);
  assert.equal(
    pollEditLosses(several, settlePoll(pollSettingsOf(several), several)).all,
    false,
  );
  assert.equal(
    pollEditLosses(
      several,
      settlePoll({ ...pollSettingsOf(several), multiple: false }, several),
    ).all,
    true,
  );
  assert.equal(pollEditLosses(first, null).all, true);
  assert.equal(pollEditLosses(first, settlePoll(input(), null)).all, true);
  assert.deepEqual(pollEditLosses(null, first), { all: false, answers: [] });
  // An editor holds a kept poll with its ids, so saving it as it is loses nothing.
  assert.deepEqual(
    pollEditLosses(first, settlePoll(pollSettingsOf(first), first)),
    { all: false, answers: [] },
  );
});

test("closing: past the time it's closed, and the time is said", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const at = (iso: string | null) => ({ closesAt: iso });
  assert.equal(pollClosed(at(null), now), false);
  assert.equal(pollClosed(at("2026-12-04T12:00:00Z"), now), true);
  assert.equal(pollClosed(at("2026-12-04T12:00:01Z"), now), false);
  assert.equal(pollClosingText(at(null), { now }), null);
  assert.equal(pollClosingText(at("2026-12-04T11:00:00Z"), { now }), "Closed");
  assert.equal(
    pollClosingText(at("2026-12-05T18:00:00Z"), { now, timeZone: "UTC" }),
    "Closes Sat 5 Dec, 18:00 UTC",
  );
  assert.equal(pollShare(1, 3), 33);
  assert.equal(pollShare(0, 0), 0);
});

test("the email's poll: one signed link per answer, in both copies", async () => {
  const poll: Poll = settlePoll(
    input({ answers: [{ label: "Free & easy" }, { label: "Team" }] }),
    null,
  );
  const post: EmailPost = {
    title: "Spring pricing notes",
    subtitle: "",
    cover: null,
    body: "We raised the Team plan by a pound.",
    paidBody: "Members-only numbers.",
    access: { rule: { paid: true }, paywall: null },
    preheader: "",
    authors: [],
    poll,
  };
  const frame = {
    siteName: "Fieldnotes",
    origin: "https://example.com",
    webUrl: null,
    upgradeUrl: "https://example.com/pricing",
    postalAddress: "1 Harbour Row, Leith, EH6 6LX",
  };
  for (const copy of ["free", "full"] as const) {
    const rendered = await renderNewsletterEmail(post, copy, frame);
    assert.ok(rendered.html.includes(emailSlots.vote(0)));
    assert.ok(rendered.html.includes(emailSlots.vote(1)));
    assert.ok(rendered.html.includes("Free &amp; easy"));
    // Votes aren't tracked links.
    assert.equal(
      rendered.links.some((link) => link.includes("/email/poll")),
      false,
    );
    const filled = fillEmail(rendered, {
      link: (index) => `https://example.com/l/d1.${index}.sig`,
      vote: (index) =>
        `https://example.com/email/poll?token=d1.${poll.answers[index]?.id}.sig`,
      unsubscribe: "https://example.com/email/unsubscribe?token=t",
      preferences: "https://example.com/email/preferences?token=t",
      pixel: "https://example.com/l/o/d1.sig.gif",
    });
    assert.ok(!filled.html.includes("%%"));
    assert.ok(
      filled.html.includes(
        `https://example.com/email/poll?token=d1.${poll.answers[1]?.id}.sig`,
      ),
    );
  }
  // The poll comes after what each copy reads: before the free copy's
  // paywall break, after the full copy's paid part.
  const free = (await renderNewsletterEmail(post, "free", frame)).html;
  assert.ok(
    free.indexOf("Which plan are you on?") < free.indexOf(paywallBreakLine),
  );
  const full = (await renderNewsletterEmail(post, "full", frame)).html;
  assert.ok(
    full.indexOf("Members-only numbers") <
      full.indexOf("Which plan are you on?"),
  );
  // A closing time is said in UTC, named.
  const closing = await renderNewsletterEmail(
    { ...post, poll: { ...poll, closesAt: "2099-12-05T18:00:00Z" } },
    "full",
    frame,
  );
  assert.match(closing.html, /Closes \w{3} 5 Dec, 18:00 UTC/);
  // Sent after it closed, it doesn't ask for a vote.
  const closed = (
    await renderNewsletterEmail(
      { ...post, poll: { ...poll, closesAt: "2020-01-01T00:00:00Z" } },
      "full",
      frame,
    )
  ).html;
  assert.ok(closed.includes("This poll has closed."));
  assert.ok(!closed.includes("Click an answer to vote"));
  // No poll, no slots.
  const none = await renderNewsletterEmail(
    { ...post, poll: null },
    "full",
    frame,
  );
  assert.ok(!none.html.includes("%%VOTE_"));
});
