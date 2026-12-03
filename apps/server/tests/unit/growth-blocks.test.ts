import assert from "node:assert/strict";
import test from "node:test";
import {
  hasSocialProof,
  isRecentChange,
  latestChange,
  overlayNewsWindow,
  parseChangelog,
  plainChangelogText,
  planQuizQuestions,
  plans,
  recommendPlan,
  socialProofLine,
  socialProofReady,
  socialProofRound,
  socialProofShown,
} from "@repo/contracts";
import { withoutStaleFacts } from "../../src/modules/overlays/site.js";

/*
 * The growth blocks (PRD 95, part B): social proof that only ever says a
 * real, rounded-down count over a floor; the plan quiz worked out from
 * billing.ts; and What's new, whose overlay goes once the news is old.
 */

test("social proof rounds down to two figures and says nothing below the floor", () => {
  assert.equal(socialProofRound(87), 87);
  assert.equal(socialProofRound(100), 100);
  assert.equal(socialProofRound(1_234), 1_200);
  assert.equal(socialProofRound(56_789), 56_000);
  assert.equal(socialProofRound(-4), 0);
  assert.equal(socialProofShown("signups", 99), null);
  assert.equal(socialProofShown("signups", 154), 150);
  assert.equal(socialProofShown("customers", 9), null);
  assert.equal(socialProofShown("customers", 10), 10);
});

test("a social proof line fills in its count, or isn't there", () => {
  const props = {
    metric: "signups" as const,
    minimum: 100,
    text: "Join {count} people already using it.",
  };
  assert.equal(
    socialProofLine(props, { signups: 1_200, customers: null }),
    "Join 1,200+ people already using it.",
  );
  // No count yet, below the block's own minimum, or the other metric.
  assert.equal(socialProofLine(props, null), null);
  assert.equal(socialProofLine(props, { signups: null, customers: 40 }), null);
  assert.equal(
    socialProofLine(
      { ...props, minimum: 5_000 },
      { signups: 1_200, customers: null },
    ),
    null,
  );
  // A minimum below the floor doesn't lower it.
  assert.equal(
    socialProofLine(
      { ...props, minimum: 1 },
      { signups: 1_200, customers: null },
    ),
    "Join 1,200+ people already using it.",
  );
  assert.equal(
    socialProofLine(
      { metric: "customers", minimum: 10, text: "Trusted by {count} teams" },
      { signups: null, customers: 40 },
    ),
    "Trusted by 40+ teams",
  );
  assert.equal(
    socialProofLine(
      { ...props, text: "  " },
      { signups: 1_200, customers: null },
    ),
    null,
  );
});

test("the plan quiz asks what billing.ts's plans differ by", () => {
  const questions = planQuizQuestions();
  assert.deepEqual(
    questions.map((question) => [
      question.key,
      question.options.map((option) => option.label),
    ]),
    [
      ["seats", ["Just me", "2 to 5", "6 to 100", "More than 100"]],
      ["projects", ["Up to 3", "4 to 25", "More than 25"]],
      ["features", ["API access", "Priority support", "Audit log"]],
    ],
  );
  assert.equal(questions[2]?.multiple, true);
  // Plans that don't differ by something aren't asked about it.
  const same = [
    plans.pro,
    { ...plans.team, entitlements: plans.pro.entitlements },
  ];
  assert.deepEqual(
    planQuizQuestions(same).map((question) => question.key),
    ["features"],
  );
});

test("the plan quiz picks the cheapest plan that covers every answer", () => {
  assert.equal(recommendPlan({ seats: 1, projects: 3 })?.plan.id, "free");
  assert.equal(recommendPlan({ seats: 5 })?.plan.id, "pro");
  assert.equal(
    recommendPlan({ seats: 1, features: ["apiAccess"] })?.plan.id,
    "pro",
  );
  assert.equal(recommendPlan({ projects: 26 })?.plan.id, "team");
  assert.equal(recommendPlan({ features: ["auditLog"] })?.plan.id, "team");
  assert.equal(recommendPlan({})?.plan.id, "free");
  const pro = recommendPlan({
    seats: 5,
    projects: 25,
    features: ["apiAccess"],
  });
  assert.deepEqual(pro, {
    plan: plans.pro,
    fits: true,
    reasons: [
      "5 seats",
      "Up to 25 projects",
      "API access",
      "14-day free trial",
    ],
  });
  // More than any plan has: the biggest, saying it doesn't fit.
  const big = recommendPlan({ seats: 101 });
  assert.equal(big?.plan.id, "team");
  assert.equal(big?.fits, false);
  // A feature that isn't one asks nothing.
  assert.equal(recommendPlan({ features: ["teleport"] })?.plan.id, "free");
  assert.equal(recommendPlan({}, []), null);
});

const changelog = parseChangelog(`# Changelog

## 2026-11-20

### Older · Fixed
- Old.

## 2026-12-01

### Overlays can show the news · New
- A **What's new** corner reads [the changelog](/changelog) and \`links\` to it.
- Second point.
`);

test("What's new reads the newest entry, recent within its window", () => {
  const latest = latestChange(changelog);
  assert.equal(latest?.date, "2026-12-01");
  assert.equal(latest?.entry.title, "Overlays can show the news");
  assert.equal(latestChange({ days: [] }), null);
  const now = Date.parse("2026-12-03T12:00:00Z");
  assert.equal(isRecentChange("2026-12-01", 7, now), true);
  assert.equal(isRecentChange("2026-11-20", 7, now), false);
  assert.equal(isRecentChange("2026-11-20", 14, now), true);
  assert.equal(isRecentChange("2020-01-01", 0, now), true);
  assert.equal(isRecentChange("not a date", 7, now), false);
  assert.equal(
    plainChangelogText(
      "A **What's new** corner reads [the changelog](/changelog) and `links` to it, _gently_.",
    ),
    "A What's new corner reads the changelog and links to it, gently.",
  );
  assert.equal(
    plainChangelogText("snake_case_name stays"),
    "snake_case_name stays",
  );
});

const news = (within?: number) => ({
  ROOT: { type: { resolvedName: "Overlay" }, props: {} },
  n1: {
    type: { resolvedName: "LatestChange" },
    props: within === undefined ? {} : { within },
  },
});

test("an overlay with What's new goes once the news is older than its window", async () => {
  assert.equal(overlayNewsWindow(news(7)), 7);
  assert.equal(overlayNewsWindow(news()), 30);
  assert.equal(overlayNewsWindow(news(0)), null);
  assert.equal(
    overlayNewsWindow({ a: { type: { resolvedName: "Text" } } }),
    null,
  );
  assert.equal(overlayNewsWindow(null), null);

  const rows = [
    { slug: "overlays/plain", published: { content: {} } },
    { slug: "overlays/week", published: { content: news(7) } },
    { slug: "overlays/month", published: { content: news(30) } },
    { slug: "overlays/always", published: { content: news(0) } },
  ];
  const now = new Date("2026-12-03T12:00:00Z");
  const slugs = async (newestChange?: () => Promise<string | null>) =>
    (await withoutStaleFacts(rows, { newestChange }, now)).map(
      (row) => row.slug,
    );
  assert.deepEqual(await slugs(async () => "2026-12-01"), [
    "overlays/plain",
    "overlays/week",
    "overlays/month",
    "overlays/always",
  ]);
  assert.deepEqual(await slugs(async () => "2026-11-20"), [
    "overlays/plain",
    "overlays/month",
    "overlays/always",
  ]);
  // No changelog, or one that can't be read: none with a window.
  assert.deepEqual(await slugs(async () => null), [
    "overlays/plain",
    "overlays/always",
  ]);
  assert.deepEqual(
    await slugs(async () => {
      throw new Error("unreadable");
    }),
    ["overlays/plain", "overlays/always"],
  );
  // Without a changelog to ask, nothing's left out.
  assert.equal((await slugs()).length, 4);
  // Not asked when no overlay has a window.
  let asked = 0;
  await withoutStaleFacts(
    rows.slice(0, 1),
    {
      newestChange: async () => {
        asked++;
        return null;
      },
      socialProof: async () => {
        asked++;
        return { signups: 1_000, customers: 50 };
      },
    },
    now,
  );
  assert.equal(asked, 0);
});

const proofIn = (props: Record<string, unknown>) => ({
  ROOT: { type: { resolvedName: "Overlay" }, props: {} },
  p1: { type: { resolvedName: "SocialProof" }, props },
});

test("an overlay with Social proof waits for its count", async () => {
  assert.equal(hasSocialProof(proofIn({})), true);
  assert.equal(hasSocialProof(news(7)), false);
  assert.equal(socialProofReady(news(7), null), true);
  assert.equal(
    socialProofReady(proofIn({}), { signups: 100, customers: null }),
    true,
  );
  assert.equal(
    socialProofReady(proofIn({}), { signups: null, customers: 40 }),
    false,
  );
  assert.equal(
    socialProofReady(proofIn({ metric: "customers" }), {
      signups: null,
      customers: 40,
    }),
    true,
  );

  const rows = [
    { slug: "overlays/plain", published: { content: {} } },
    { slug: "overlays/people", published: { content: proofIn({}) } },
    {
      slug: "overlays/teams",
      published: { content: proofIn({ metric: "customers", minimum: 50 }) },
    },
    { slug: "overlays/news", published: { content: news(7) } },
  ];
  const now = new Date("2026-12-03T12:00:00Z");
  const slugs = async (facts: Parameters<typeof withoutStaleFacts>[1]) =>
    (await withoutStaleFacts(rows, facts, now)).map((row) => row.slug);
  assert.deepEqual(
    await slugs({
      socialProof: async () => ({ signups: 1_200, customers: 40 }),
      newestChange: async () => "2026-12-02",
    }),
    ["overlays/plain", "overlays/people", "overlays/news"],
  );
  assert.deepEqual(
    await slugs({
      socialProof: async () => ({ signups: null, customers: 60 }),
    }),
    ["overlays/plain", "overlays/teams", "overlays/news"],
  );
  assert.deepEqual(
    await slugs({
      socialProof: async () => {
        throw new Error("no database");
      },
    }),
    ["overlays/plain", "overlays/news"],
  );
});
