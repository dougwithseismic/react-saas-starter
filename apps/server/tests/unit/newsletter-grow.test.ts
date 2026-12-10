import assert from "node:assert/strict";
import test from "node:test";
import {
  type EmailPost,
  fillEmail,
  inPlaceNodeId,
  isDisposableEmail,
  mailboxOf,
  newsletterPageSlugs,
  overlayStarterDestinations,
  overlayStarterSettings,
  type PageContent,
  postInputSchema,
  postIssues,
  referralCodeSchema,
  referralParam,
  referralRewardInputSchema,
  siteTemplate,
  subjectTestSchema,
  templateContent,
  welcomeCampaign,
  welcomeCampaignLabel,
  welcomeEmailIds,
  welcomeEmailInputSchema,
  withInPlaceOverlays,
} from "@repo/contracts";
import { renderNewsletterEmail } from "@repo/emails";
import {
  pickWinner,
  splitForTest,
  testStateOf,
} from "../../src/modules/newsletter/subject-test.js";

// Growing the newsletter (PRD 100, part B): the parts that need no database.

const list = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    email: `reader-${index}@example.com`,
  }));

test("a subject test splits the same way every time, half the sample each", () => {
  const recipients = list(1000);
  const first = splitForTest("send-1", recipients, 20);
  const again = splitForTest("send-1", [...recipients].reverse(), 20);
  // 20% of 1000: 100 per subject, 800 held back for the winner.
  assert.equal(first.arm, 100);
  assert.equal(first.a.length, 100);
  assert.equal(first.b.length, 100);
  assert.equal(first.held.length, 800);
  // The order the list comes in changes nothing.
  assert.deepEqual(
    again.a.map((row) => row.email),
    first.a.map((row) => row.email),
  );
  assert.deepEqual(
    again.b.map((row) => row.email),
    first.b.map((row) => row.email),
  );
  // Everyone is in exactly one group.
  const seen = new Set(
    [...first.a, ...first.b, ...first.held].map((row) => row.email),
  );
  assert.equal(seen.size, 1000);
  // Another send splits another way.
  const other = splitForTest("send-2", recipients, 20);
  assert.notDeepEqual(
    other.a.map((row) => row.email),
    first.a.map((row) => row.email),
  );
  // Too few to split: no arm, everyone held (they get the first subject).
  const tiny = splitForTest("send-3", list(4), 20);
  assert.equal(tiny.arm, 0);
  assert.equal(tiny.held.length, 4);
});

test("the subject with more clickers wins; a tie keeps the first", () => {
  assert.equal(pickWinner({ a: 3, b: 4 }), "b");
  assert.equal(pickWinner({ a: 4, b: 3 }), "a");
  assert.equal(pickWinner({ a: 0, b: 0 }), "a");
  assert.equal(pickWinner({ a: 2, b: 2 }), "a");
});

test("a send's stored test reads back, and anything else is no test", () => {
  assert.equal(testStateOf(null), null);
  assert.equal(testStateOf({ arm: 3 }), null);
  assert.deepEqual(testStateOf({ sample: 20, waitHours: 4, arm: 10 }), {
    sample: 20,
    waitHours: 4,
    arm: 10,
    decideAt: null,
    winner: null,
    decidedAt: null,
    clickers: null,
    skipped: null,
  });
});

test("a subject test's limits and the post's checks before publishing", () => {
  assert.deepEqual(subjectTestSchema.parse({}), { sample: 20, waitHours: 4 });
  assert.equal(subjectTestSchema.safeParse({ sample: 60 }).success, false);
  assert.equal(subjectTestSchema.safeParse({ waitHours: 0 }).success, false);
  // A new post has no test.
  const parsed = postInputSchema.parse({ title: "Spring", slug: "spring" });
  assert.equal(parsed.subjectB, "");
  assert.equal(parsed.subjectTest, null);
  const base = {
    title: "Spring pricing",
    body: "Words",
    paidBody: "",
    access: null,
    subject: "",
  };
  assert.equal(postIssues(base), null);
  assert.match(
    postIssues({ ...base, subjectTest: { sample: 20, waitHours: 4 } }) ?? "",
    /second subject line/,
  );
  // The first subject falls back to the title; the same words twice is no test.
  assert.match(
    postIssues({
      ...base,
      subjectB: "spring PRICING",
      subjectTest: { sample: 20, waitHours: 4 },
    }) ?? "",
    /are the same/,
  );
  assert.equal(
    postIssues({
      ...base,
      subjectB: "What changed this spring",
      subjectTest: { sample: 20, waitHours: 4 },
    }),
    null,
  );
});

test("one mailbox, however it's written, can't refer itself", () => {
  assert.equal(mailboxOf("Ann.Lee+news@Gmail.com"), "annlee@gmail.com");
  assert.equal(mailboxOf("a.n.n.lee@googlemail.com"), "annlee@gmail.com");
  assert.equal(mailboxOf("ann+x@example.com"), "ann@example.com");
  // Dots matter outside Gmail.
  assert.notEqual(
    mailboxOf("ann.lee@example.com"),
    mailboxOf("annlee@example.com"),
  );
});

test("throwaway inboxes are spotted, subdomains too", () => {
  assert.equal(isDisposableEmail("someone@mailinator.com"), true);
  assert.equal(isDisposableEmail("someone@inbox.mailinator.com"), true);
  assert.equal(isDisposableEmail("SOMEONE@YOPMAIL.COM"), true);
  assert.equal(isDisposableEmail("someone@example.com"), false);
  assert.equal(isDisposableEmail("someone@notmailinator.com"), false);
});

test("referral codes, rewards and welcome emails are checked", () => {
  assert.equal(referralCodeSchema.safeParse("abc23xyz9k").success, true);
  assert.equal(referralCodeSchema.safeParse("ab").success, false);
  assert.equal(
    referralCodeSchema.safeParse("<script>alert(1)</script>").success,
    false,
  );
  // Each kind needs its own field.
  assert.equal(
    referralRewardInputSchema.safeParse({
      referrals: 3,
      kind: "coupon",
      title: "A month of Pro",
    }).success,
    false,
  );
  assert.equal(
    referralRewardInputSchema.safeParse({
      referrals: 3,
      kind: "coupon",
      title: "A month of Pro",
      code: "FRIEND-MONTH",
    }).success,
    true,
  );
  assert.equal(
    referralRewardInputSchema.safeParse({
      referrals: 0,
      kind: "thanks",
      title: "Thanks",
    }).success,
    false,
  );
  // A welcome email is turned on only once it's written.
  assert.equal(
    welcomeEmailInputSchema.safeParse({
      enabled: true,
      delayDays: 0,
      subject: "",
      preheader: "",
      body: "",
    }).success,
    false,
  );
  assert.equal(
    welcomeEmailInputSchema.safeParse({
      enabled: false,
      delayDays: 0,
      subject: "",
      preheader: "",
      body: "",
    }).success,
    true,
  );
});

test("welcome emails carry their own campaign, never a post's", () => {
  assert.deepEqual(welcomeEmailIds, [
    "welcome-1",
    "welcome-2",
    "welcome-3",
    "paid-1",
    "paid-2",
    "paid-3",
  ]);
  assert.equal(welcomeCampaign("welcome-2"), "welcome:2");
  assert.equal(welcomeCampaignLabel("welcome:2"), "Welcome email 2");
  assert.equal(welcomeCampaignLabel("paid:1"), "Paid welcome email 1");
  assert.equal(welcomeCampaignLabel("spring-pricing"), null);
  assert.equal(welcomeCampaignLabel("welcome:4"), null);
});

test("the friend starter shows only on a referral link and signs up to the newsletter", () => {
  const settings = overlayStarterSettings("sent-by-a-friend");
  assert.equal(settings.kind, "corner");
  // The rule's key is the referral link's own parameter.
  assert.deepEqual(settings.audience, {
    match: "all",
    conditions: [
      {
        type: "query",
        key: referralParam,
        op: "present",
        value: "",
        not: false,
      },
    ],
  });
  assert.deepEqual(overlayStarterDestinations("sent-by-a-friend"), [
    { kind: "newsletter", field: "consent" },
  ]);
});

test("a newsletter post's block counts as the page's article", () => {
  const node = (name: string, nodes: string[] = []) => ({
    type: { resolvedName: name },
    isCanvas: nodes.length > 0,
    props: {},
    displayName: name,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent: "ROOT",
  });
  const page = {
    ROOT: { ...node("Page", ["post", "more"]), parent: null },
    post: node("NewsletterPost"),
    more: node("Section"),
  } as unknown as PageContent;
  const placed = withInPlaceOverlays(page, [{ id: "a", at: "article" }]);
  assert.deepEqual(placed.ROOT?.nodes, ["post", inPlaceNodeId("a"), "more"]);
});

test("on the template's Post page an overlay sits after the post, before the signup and its comments (PRD 156, part B)", () => {
  const template = siteTemplate.find(
    (entry) => entry.slug === newsletterPageSlugs.post,
  );
  assert.ok(template);
  const page = templateContent(template) as PageContent;
  const placed = withInPlaceOverlays(page, [{ id: "a", at: "article" }]);
  const names = (placed.ROOT?.nodes ?? []).map((id) => {
    const node = placed[id] as {
      type?: { resolvedName?: string };
      displayName?: string;
      props?: { overlay?: string };
      nodes?: string[];
    };
    const inner = placed[node.nodes?.[0] ?? ""] as
      | { type?: { resolvedName?: string } }
      | undefined;
    return node.props?.overlay
      ? "overlay"
      : node.type?.resolvedName === "Section"
        ? `Section > ${inner?.type?.resolvedName}`
        : node.type?.resolvedName;
  });
  assert.deepEqual(names, [
    "Section > Stack",
    "overlay",
    "NewsletterSignup",
    "Section > PostComments",
  ]);
});

test("“Refer a friend” is in the footer only while referrals are on", async () => {
  const post: EmailPost = {
    title: "Welcome",
    subtitle: "",
    cover: null,
    body: "Glad you're here.",
    paidBody: "",
    access: null,
    preheader: "",
    authors: [],
  };
  const frame = {
    siteName: "Fieldnotes",
    origin: "https://example.com",
    webUrl: null,
    upgradeUrl: "https://example.com/pricing",
    postalAddress: "1 Harbour Row, Leith, EH6 6LX",
  };
  const off = await renderNewsletterEmail(post, "full", frame);
  assert.ok(!off.html.includes("Refer a friend"));
  assert.ok(!off.text.includes("Refer a friend"));
  // No blank line left where it would be.
  assert.ok(off.text.includes("EH6 6LX\nManage what you get"));
  const on = await renderNewsletterEmail(post, "full", {
    ...frame,
    referrals: true,
  });
  assert.ok(on.html.includes("Refer a friend"));
  const filled = fillEmail(on, {
    link: () => "https://example.com/",
    vote: () => "https://example.com/email/poll?test=1",
    unsubscribe: "https://example.com/email/unsubscribe?token=t",
    preferences: "https://example.com/email/preferences?token=t",
    referrals: "https://example.com/email/referrals?token=t",
    pixel: "",
  });
  assert.ok(!filled.html.includes("%%"));
  assert.ok(filled.html.includes("/email/referrals?token=t"));
  assert.ok(
    filled.text.includes(
      "Refer a friend: https://example.com/email/referrals?token=t",
    ),
  );
});
