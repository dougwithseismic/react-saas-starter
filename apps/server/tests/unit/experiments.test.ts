import assert from "node:assert/strict";
import test from "node:test";
import {
  deviceClass,
  experimentGoalSchema,
  experimentLimits,
  experimentVariantsInputSchema,
  type PageContent,
  pageContentSchema,
  referrerSource,
  toEventGoal,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { rateLimit } from "../../src/middleware/rate-limit.js";
import type {
  BillingTransaction,
  InvoicePaid,
} from "../../src/modules/billing/hooks.js";
import {
  copyName,
  createExperiments,
  linkGoal,
} from "../../src/modules/experiments/service.js";
import {
  type Arm,
  armResults,
  chances,
  chiSquareTail,
  chooseArm,
  sampleBeta,
  sampleGamma,
  sampleRatioPValue,
  seeded,
  uplift,
  warmingUp,
  wilson,
} from "../../src/modules/experiments/stats.js";
import {
  applySplitWinner,
  fieldLabel,
  mergeTrees,
  SplitTestError,
  sameTree,
  splitTestArmKeys,
  splitTestExperimentIds,
  treeChanges,
  withoutSplitTests,
} from "../../src/modules/experiments/tree.js";
import { isBot, visitorId } from "../../src/modules/experiments/visitor.js";

const close = (actual: number, expected: number, within = 1e-4) =>
  assert.ok(
    Math.abs(actual - expected) <= within,
    `${actual} is not within ${within} of ${expected}`,
  );

test("Wilson intervals match known values", () => {
  const half = wilson(50, 100);
  close(half.low, 0.4038, 1e-4);
  close(half.high, 0.5962, 1e-4);
  const none = wilson(0, 10);
  close(none.low, 0);
  close(none.high, 0.2775, 1e-4);
  const all = wilson(10, 10);
  close(all.low, 0.7225, 1e-4);
  close(all.high, 1);
  assert.deepEqual(wilson(0, 0), { low: 0, high: 0 });
});

test("uplift is relative to the control and undefined at a zero control", () => {
  close(uplift(0.12, 0.1) as number, 0.2);
  close(uplift(0.05, 0.1) as number, -0.5);
  assert.equal(uplift(0.1, 0), null);
});

test("the gamma and beta samplers have the right means", () => {
  const random = seeded(7);
  for (const shape of [0.5, 1, 3.5, 40]) {
    let total = 0;
    for (let i = 0; i < 20_000; i++) total += sampleGamma(shape, random);
    close(total / 20_000, shape, shape * 0.03);
  }
  let total = 0;
  for (let i = 0; i < 20_000; i++) total += sampleBeta(11, 91, random);
  close(total / 20_000, 11 / 102, 0.003);
});

test("the seeded generator repeats and stays in [0, 1)", () => {
  const a = seeded(42);
  const b = seeded(42);
  for (let i = 0; i < 1000; i++) {
    const value = a();
    assert.equal(value, b());
    assert.ok(value >= 0 && value < 1);
  }
});

test("chances to be best and to beat the control", () => {
  const equal = chances(
    [
      { visitors: 10_000, conversions: 1000 },
      { visitors: 10_000, conversions: 1000 },
    ],
    seeded(1),
  );
  close(equal.best[0] as number, 0.5, 0.03);
  assert.equal(equal.beatControl[0], null);
  close(equal.beatControl[1] as number, 0.5, 0.03);

  // About two standard errors apart: B beats A roughly 97% of the time.
  const apart = chances(
    [
      { visitors: 100, conversions: 10 },
      { visitors: 100, conversions: 20 },
    ],
    seeded(2),
  );
  const beat = apart.beatControl[1] as number;
  assert.ok(beat > 0.95 && beat < 0.99, String(beat));
  close((apart.best[0] as number) + (apart.best[1] as number), 1, 1e-9);
  // Deterministic for a seed.
  assert.deepEqual(
    chances(
      [
        { visitors: 50, conversions: 5 },
        { visitors: 50, conversions: 7 },
      ],
      seeded(3),
      2000,
    ),
    chances(
      [
        { visitors: 50, conversions: 5 },
        { visitors: 50, conversions: 7 },
      ],
      seeded(3),
      2000,
    ),
  );
});

const arms = (...values: [number, number, number][]): Arm[] =>
  values.map(([weight, visitors, conversions], index) => ({
    id: `v${index}`,
    weight,
    visitors,
    conversions,
  }));

test("split assigns by weight and never to a zero weight", () => {
  const random = seeded(11);
  const picks = { v0: 0, v1: 0, v2: 0 } as Record<string, number>;
  const options = arms([20, 0, 0], [0, 0, 0], [80, 0, 0]);
  for (let i = 0; i < 10_000; i++) {
    const arm = chooseArm(options, "split", random);
    picks[arm?.id as string] = (picks[arm?.id as string] ?? 0) + 1;
  }
  close((picks.v0 as number) / 10_000, 0.2, 0.02);
  assert.equal(picks.v1, 0);
  for (let i = 0; i < 100; i++)
    assert.equal(
      chooseArm(arms([0, 0, 0], [100, 0, 0]), "split", random)?.id,
      "v1",
    );
});

test("the bandit warms up by weight, then favours the winning arm", () => {
  const random = seeded(5);
  const min = experimentLimits.minVisitors;
  // B converts far better, but A has too few visitors yet: still 50/50.
  const warm = arms([50, min - 1, 1], [50, 500, 100]);
  assert.ok(warmingUp(warm));
  let b = 0;
  for (let i = 0; i < 10_000; i++)
    if (chooseArm(warm, "bandit", random)?.id === "v1") b++;
  close(b / 10_000, 0.5, 0.03);

  const ready = arms([50, 1000, 10], [50, 1000, 100]);
  assert.ok(!warmingUp(ready));
  b = 0;
  for (let i = 0; i < 10_000; i++)
    if (chooseArm(ready, "bandit", random)?.id === "v1") b++;
  assert.ok(b / 10_000 > 0.99, String(b));

  // Close arms share traffic; a zero weight arm gets none.
  const close3 = arms([40, 1000, 100], [40, 1000, 102], [20, 1000, 500]);
  const counts = [0, 0, 0];
  for (let i = 0; i < 10_000; i++) {
    const id = chooseArm(
      close3.map((arm, index) => (index === 2 ? { ...arm, weight: 0 } : arm)),
      "bandit",
      random,
    )?.id;
    const index = Number(id?.slice(1));
    counts[index] = (counts[index] ?? 0) + 1;
  }
  assert.equal(counts[2], 0);
  assert.ok(
    (counts[0] as number) > 2000 && (counts[1] as number) > 2000,
    String(counts),
  );
});

test("results report rates, uplift, shares and a winner past the thresholds", () => {
  const random = seeded(9);
  const split = armResults(arms([50, 1000, 100], [50, 1000, 150]), {
    allocation: "split",
    running: true,
    random,
  });
  const [control, variant] = split.arms;
  close(control?.rate as number, 0.1);
  assert.equal(control?.uplift, null);
  assert.equal(control?.beatControl, null);
  close(variant?.uplift as number, 0.5);
  assert.ok((variant?.best as number) > experimentLimits.winnerChance);
  assert.equal(variant?.share, 0.5);
  assert.equal(split.suggestedWinnerId, "v1");

  // The same rates with too few visitors suggest nothing.
  const early = armResults(arms([50, 60, 6], [50, 60, 30]), {
    allocation: "split",
    running: true,
    random,
  });
  assert.equal(early.suggestedWinnerId, null);

  // A tie suggests nothing, however many visitors.
  const tie = armResults(arms([50, 5000, 500], [50, 5000, 500]), {
    allocation: "split",
    running: true,
    random,
  });
  assert.equal(tie.suggestedWinnerId, null);

  // A running bandit past warm-up shares by chance to be best; otherwise by
  // weight.
  const bandit = armResults(arms([50, 1000, 100], [50, 1000, 150]), {
    allocation: "bandit",
    running: true,
    random,
  });
  close(bandit.arms[1]?.share as number, bandit.arms[1]?.best as number, 0.02);
  const paused = armResults(arms([30, 1000, 100], [70, 1000, 150]), {
    allocation: "bandit",
    running: false,
    random,
  });
  assert.deepEqual(
    paused.arms.map((arm) => arm.share),
    [0.3, 0.7],
  );
  const zero = armResults(arms([0, 0, 0], [0, 0, 0]), {
    allocation: "split",
    running: true,
    random,
  });
  assert.equal(zero.arms[1]?.uplift, null);
  assert.equal(zero.arms[0]?.rate, 0);
});

test("variant input needs keys in order and weights adding to 100", () => {
  const variant = (key: string, weight: number) => ({ key, name: key, weight });
  assert.ok(
    experimentVariantsInputSchema.safeParse([
      variant("a", 50),
      variant("b", 50),
    ]).success,
  );
  assert.ok(
    !experimentVariantsInputSchema.safeParse([
      variant("a", 50),
      variant("c", 50),
    ]).success,
  );
  assert.ok(
    !experimentVariantsInputSchema.safeParse([
      variant("a", 50),
      variant("b", 40),
    ]).success,
  );
  assert.ok(
    !experimentVariantsInputSchema.safeParse([variant("a", 100)]).success,
  );
});

function node(
  resolvedName: string,
  parent: string | null,
  nodes: string[] = [],
  extra: Record<string, unknown> = {},
) {
  return {
    type: { resolvedName },
    isCanvas: nodes.length > 0 || resolvedName === "SplitArm",
    props: {},
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
    ...extra,
  };
}

function splitPage(experimentId: string): PageContent {
  return pageContentSchema.parse({
    ROOT: node("Page", null, ["hero", "after"]),
    hero: node("Section", "ROOT", ["heading", "split", "tail"]),
    heading: node("Heading", "hero", [], { props: { text: "Hi", level: 1 } }),
    split: node("SplitTest", "hero", [], {
      props: { experimentId },
      linkedNodes: { "arm-a": "armA", "arm-b": "armB" },
    }),
    armA: node("SplitArm", "split", ["textA"], { props: { variantKey: "a" } }),
    textA: node("Text", "armA", [], { props: { text: "Control copy" } }),
    armB: node("SplitArm", "split", ["textB", "stackB"], {
      props: { variantKey: "b" },
    }),
    textB: node("Text", "armB", [], { props: { text: "New copy" } }),
    stackB: node("Stack", "armB", ["buttonB"]),
    buttonB: node("Button", "stackB", [], {
      props: { label: "Go", href: "/sign-up" },
    }),
    tail: node("Text", "hero", [], { props: { text: "Tail" } }),
    after: node("Section", "ROOT", []),
  });
}

test("applying a block winner puts its arm in place of the split test", () => {
  const content = splitPage("exp-1");
  assert.deepEqual(splitTestExperimentIds(content), ["exp-1"]);
  const result = applySplitWinner(content, "exp-1", "b");
  assert.ok(pageContentSchema.safeParse(result).success);
  assert.deepEqual(result.hero?.nodes, ["heading", "textB", "stackB", "tail"]);
  assert.equal(result.textB?.parent, "hero");
  assert.equal(result.stackB?.parent, "hero");
  assert.deepEqual(result.stackB?.nodes, ["buttonB"]);
  assert.equal(result.buttonB?.parent, "stackB");
  for (const gone of ["split", "armA", "armB", "textA"])
    assert.equal(result[gone], undefined, gone);
  assert.deepEqual(Object.keys(result).sort(), [
    "ROOT",
    "after",
    "buttonB",
    "heading",
    "hero",
    "stackB",
    "tail",
    "textB",
  ]);
  assert.deepEqual(splitTestExperimentIds(result), []);
  // The input is left alone.
  assert.ok(content.split);

  const control = applySplitWinner(content, "exp-1", "a");
  assert.deepEqual(control.hero?.nodes, ["heading", "textA", "tail"]);
  assert.equal(control.textA?.parent, "hero");
  assert.equal(control.stackB, undefined);
  assert.equal(control.buttonB, undefined);
});

test("applying a block winner refuses a page without its split test or arm", () => {
  const content = splitPage("exp-1");
  assert.throws(() => applySplitWinner(content, "exp-2", "b"), SplitTestError);
  assert.throws(() => applySplitWinner(content, "exp-1", "c"), SplitTestError);
});

test("a copy of a page keeps each split test's control and joins no test (PRD 80)", () => {
  const content = splitPage("exp-1");
  const copy = withoutSplitTests(content);
  assert.deepEqual(splitTestExperimentIds(copy), []);
  assert.deepEqual(copy.hero?.nodes, ["heading", "textA", "tail"]);
  assert.ok(pageContentSchema.safeParse(copy).success);
  // Without a control arm, the first arm; the input is left alone.
  const noControl = splitPage("exp-2");
  const split = noControl.split as NonNullable<PageContent[string]>;
  noControl.split = { ...split, linkedNodes: { "arm-b": "armB" } };
  assert.deepEqual(withoutSplitTests(noControl).hero?.nodes, [
    "heading",
    "textB",
    "stackB",
    "tail",
  ]);
  assert.ok(content.split);
  // One that can't be resolved (its section doesn't list it) stays, but
  // joins no test.
  const stray = splitPage("exp-3");
  const hero = stray.hero as NonNullable<PageContent[string]>;
  stray.hero = { ...hero, nodes: hero.nodes.filter((id) => id !== "split") };
  const kept = withoutSplitTests(stray);
  assert.ok(kept.split);
  assert.deepEqual(splitTestExperimentIds(kept), []);
  // A page without tests comes back as it was.
  const plain = withoutSplitTests(copy);
  assert.deepEqual(plain, copy);
});

test("bots and the visitor cookie", () => {
  for (const agent of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36",
    "facebookexternalhit/1.1",
    "Mozilla/5.0 (Linux; Android 11; moto g power) Chrome-Lighthouse",
    "curl/8.4.0",
    "",
    null,
  ])
    assert.ok(isBot(agent), String(agent));
  assert.ok(
    !isBot(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
    ),
  );
  const id = "0b7c4d2e-8f3a-4c1b-9d6e-5a4f3e2d1c0b";
  assert.equal(visitorId(`a=1; exp_vid=${id}`), id);
  assert.equal(visitorId("exp_vid=not-an-id"), null);
  assert.equal(visitorId(undefined), null);
});

test("an arm at weight 0 is never best, compared or suggested", () => {
  const random = seeded(13);
  // c converts far better but takes no traffic.
  const results = armResults(
    arms([50, 500, 10], [50, 500, 15], [0, 500, 400]),
    {
      allocation: "split",
      running: true,
      random,
    },
  );
  const [a, b, c] = results.arms;
  assert.equal(c?.best, 0);
  assert.equal(c?.beatControl, null);
  assert.equal(c?.share, 0);
  close((a?.best as number) + (b?.best as number), 1, 1e-9);
  assert.notEqual(results.suggestedWinnerId, "v2");
  // Among the arms taking traffic, a clear leader is still suggested.
  const clear = armResults(arms([50, 500, 10], [50, 500, 60], [0, 500, 400]), {
    allocation: "bandit",
    running: true,
    random,
  });
  assert.equal(clear.suggestedWinnerId, "v1");
  assert.equal(clear.arms[2]?.share, 0);
  close(clear.arms[1]?.share as number, clear.arms[1]?.best as number);
  // A control at weight 0 leaves nothing to compare against.
  const noControl = armResults(arms([0, 0, 0], [50, 500, 10], [50, 500, 15]), {
    allocation: "split",
    running: true,
    random,
  });
  assert.deepEqual(
    noControl.arms.map((arm) => arm.beatControl),
    [null, null, null],
  );
  assert.equal(noControl.arms[0]?.best, 0);
});

test("the split test's arms are read from the tree", () => {
  const content = splitPage("exp-1");
  assert.deepEqual([...(splitTestArmKeys(content, "exp-1") ?? [])].sort(), [
    "a",
    "b",
  ]);
  assert.equal(splitTestArmKeys(content, "exp-2"), null);
  const broken = structuredClone(content);
  delete broken.armB;
  assert.deepEqual([...(splitTestArmKeys(broken, "exp-1") ?? [])], ["a"]);
});

test("the public limit counts per client address in fixed windows", async () => {
  let clock = 0;
  const app = new Hono();
  app.use("*", rateLimit({ limit: 3, windowMs: 1000, now: () => clock }));
  app.post("/x", (c) => c.text("ok"));
  app.onError((error, c) =>
    error instanceof HTTPException
      ? c.text(error.message, error.status)
      : c.text("boom", 500),
  );
  const hit = (ip?: string) =>
    app.request("/x", {
      method: "POST",
      headers: ip ? { [CLIENT_IP_HEADER]: ip } : {},
    });
  for (let i = 0; i < 3; i++) assert.equal((await hit("1.1.1.1")).status, 200);
  const limited = await hit("1.1.1.1");
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "1");
  assert.equal((await hit("2.2.2.2")).status, 200);
  for (let i = 0; i < 3; i++) assert.equal((await hit()).status, 200);
  assert.equal((await hit()).status, 429);
  clock = 1000;
  assert.equal((await hit("1.1.1.1")).status, 200);
});

test("the subscribe listener skips unpaid invoices and never fails the webhook", async () => {
  const warnings: unknown[] = [];
  const experiments = createExperiments({} as Database, {
    logger: { warn: (fields: unknown) => warnings.push(fields) },
  });
  const listener = experiments.hooks.invoicePaid?.[0];
  assert.ok(listener);
  let opened = 0;
  const tx = {
    async transaction() {
      opened++;
      throw new Error("database is down");
    },
  } as unknown as BillingTransaction;
  const event: InvoicePaid = {
    eventId: "evt_1",
    invoiceId: "in_1",
    organizationId: "org_1",
    stripeCustomerId: "cus_1",
    subscriptionId: "sub_1",
    plan: "pro",
    amountPaid: 0,
    tax: 0,
    currency: "usd",
    billingReason: "subscription_create",
    paidAt: new Date(),
  };
  const context = { afterCommit() {} };
  await listener({ ...event }, tx, context);
  assert.equal(opened, 0);
  await listener({ ...event, amountPaid: 1900 }, tx, context);
  assert.equal(opened, 1);
  assert.equal(warnings.length, 1);
});

test("chi-square tail matches known critical values", () => {
  // P(X >= x) for df 1, 2 and 7 at their 5%, 1% and 0.1% critical values.
  const cases: [number, number, number][] = [
    [3.841458820694124, 1, 0.05],
    [9.21034037197618, 2, 0.01],
    [24.321886347856854, 7, 0.001],
    [0, 3, 1],
  ];
  for (const [x, df, p] of cases)
    assert.ok(Math.abs(chiSquareTail(x, df) - p) < 1e-9, `${x} df ${df}`);
});

test("sample ratio mismatch flags a split that doesn't match the weights", () => {
  const arm = (weight: number, visitors: number) => ({ weight, visitors });
  // 5000/5000 against 50/50 is exactly right.
  assert.equal(sampleRatioPValue([arm(50, 5000), arm(50, 5000)]), 1);
  // 5100/4900 is ordinary noise at this size.
  const noise = sampleRatioPValue([arm(50, 5100), arm(50, 4900)]) ?? 0;
  assert.ok(noise > 0.04 && noise < 0.05);
  // 5300/4700 is broken assignment.
  assert.ok((sampleRatioPValue([arm(50, 5300), arm(50, 4700)]) ?? 1) < 1e-8);
  // Unequal weights are what's expected, not a mismatch.
  const weighted = sampleRatioPValue([arm(20, 2010), arm(80, 7990)]) ?? 0;
  assert.ok(weighted > 0.5);
  // An arm at weight 0 is left out.
  assert.equal(sampleRatioPValue([arm(50, 500), arm(50, 500), arm(0, 0)]), 1);
  // Nothing to test with one live arm or no visitors.
  assert.equal(sampleRatioPValue([arm(100, 50), arm(0, 0)]), null);
  assert.equal(sampleRatioPValue([arm(50, 0), arm(50, 0)]), null);
});

test("event goals: older goals map to registered events, and button links to stored addresses", () => {
  assert.deepEqual(toEventGoal({ type: "click", value: "/sign-up" }), {
    type: "events",
    match: "any",
    events: [
      {
        name: "link_clicked",
        filter: { op: "starts_with", value: "/sign-up" },
      },
    ],
  });
  assert.deepEqual(toEventGoal({ type: "visit", value: "/pricing" }).events, [
    { name: "page_viewed", filter: { op: "equals", value: "/pricing" } },
  ]);
  assert.deepEqual(toEventGoal({ type: "signup" }).events, [
    { name: "account.created" },
  ]);
  assert.deepEqual(toEventGoal({ type: "subscribe" }).events, [
    { name: "billing.subscribed" },
  ]);
  assert.equal(
    experimentGoalSchema.safeParse({
      type: "events",
      match: "any",
      events: [{ name: "signed_out" }],
    }).success,
    false,
    "only goal events",
  );
  assert.equal(linkGoal("/sign-up?plan=pro#top"), "/sign-up");
  assert.equal(
    linkGoal("https://example.com/docs?x=1"),
    "https://example.com/docs",
  );
  assert.equal(linkGoal("mailto:hi@example.com"), "mailto:");
  // Addresses on this site become paths, as clicks on them are stored.
  const site = "https://starter.example.com";
  assert.equal(linkGoal(`${site}/sign-up?x=1`, site), "/sign-up");
  assert.equal(linkGoal("pricing", site), "/pricing");
  assert.equal(linkGoal("#plans", site), "/");
});

test("a variant is unchanged only when its tree matches the page, in any key order", () => {
  const page = {
    ROOT: {
      type: { resolvedName: "Container" },
      props: { padding: 20, tag: "main" },
      nodes: ["a", "b"],
      linkedNodes: {},
    },
    a: { type: { resolvedName: "Text" }, props: { text: "Hello" }, nodes: [] },
  };
  const reordered = {
    a: { nodes: [], props: { text: "Hello" }, type: { resolvedName: "Text" } },
    ROOT: {
      linkedNodes: {},
      nodes: ["a", "b"],
      props: { tag: "main", padding: 20, hidden: undefined },
      type: { resolvedName: "Container" },
    },
  };
  assert.equal(sameTree(page, reordered), true);
  assert.equal(sameTree(page, structuredClone(page)), true);
  const edited = structuredClone(page);
  edited.a.props.text = "Hi";
  assert.equal(sameTree(page, edited), false);
  const moved = structuredClone(page);
  moved.ROOT.nodes = ["b", "a"];
  assert.equal(sameTree(page, moved), false, "array order counts");
  assert.equal(sameTree({ a: [] }, { a: {} }), false);
  assert.equal(sameTree({ a: null }, { a: {} }), false);
  assert.equal(sameTree({ a: 1 }, { a: 1, b: 2 }), false);
});

test("a copy's name says it is a copy and stays within the limit", () => {
  assert.equal(copyName("Shorter headline"), "Shorter headline (copy)");
  const long = copyName("x".repeat(experimentLimits.name));
  assert.equal(long.length, experimentLimits.name);
  assert.ok(long.endsWith(" (copy)"));
});

// A page with a hero (heading and button) and an FAQ, for diffs and merges.
function landing(): PageContent {
  return pageContentSchema.parse({
    ROOT: node("Page", null, ["hero", "faq"]),
    hero: node("Section", "ROOT", ["heading", "button"], {
      displayName: "Hero",
    }),
    heading: node("Heading", "hero", [], {
      props: { text: "<b>Ship</b> faster", level: 1 },
    }),
    button: node("Button", "hero", [], {
      props: { label: "Start", href: "/sign-up" },
    }),
    faq: node("Section", "ROOT", ["q1"], {
      displayName: "FAQ list",
      props: {
        items: [
          { question: "Cost?", answer: "Free" },
          { question: "Stripe?", answer: "Optional" },
        ],
      },
    }),
    q1: node("Text", "faq", [], { props: { text: "Questions" } }),
  });
}

test("a variant's edits read as words, outermost blocks only", () => {
  const base = landing();
  assert.deepEqual(treeChanges(base, structuredClone(base)), []);
  const next = structuredClone(base);
  (next.heading as PageContent[string]).props.text = "Launch in a weekend";
  (next.faq as PageContent[string]).props.items = [
    { question: "Cost?", answer: "Free" },
    { question: "Stripe?", answer: "Not needed" },
  ];
  (next.button as PageContent[string]).hidden = true;
  next.ROOT = { ...(next.ROOT as PageContent[string]), nodes: ["faq", "hero"] };
  // A new block with a child: one change, not two.
  next.extra = node("Stack", "hero", ["inner"]) as PageContent[string];
  next.inner = node("Text", "extra", [], {
    props: { text: "x" },
  }) as PageContent[string];
  (next.hero as PageContent[string]).nodes = ["heading", "button", "extra"];
  delete next.q1;
  (next.faq as PageContent[string]).nodes = [];
  // Swapping two blocks reads as one of them moving.
  assert.deepEqual(treeChanges(base, next), [
    {
      kind: "edited",
      block: "FAQ list",
      field: "Items 2 › Answer",
      from: "Optional",
      to: "Not needed",
    },
    { kind: "moved", block: "Hero" },
    {
      kind: "edited",
      block: "Heading",
      field: "Text",
      from: "Ship faster",
      to: "Launch in a weekend",
    },
    { kind: "hidden", block: "Button" },
    { kind: "added", block: "Stack" },
    { kind: "removed", block: "Text" },
  ]);
  assert.equal(fieldLabel(["cta", "href"]), "Button › Link");
  assert.equal(fieldLabel(["featuredLabel"]), "Featured label");
});

test("a variant's edits replay on a newer page, keeping its own on a clash", () => {
  const base = landing();
  // The variant: a new headline and a block added after the button.
  const ours = structuredClone(base);
  (ours.heading as PageContent[string]).props.text = "Launch in a weekend";
  (ours.button as PageContent[string]).props.label = "Try it";
  ours.note = node("Text", "hero", [], {
    props: { text: "No card needed" },
  }) as PageContent[string];
  (ours.hero as PageContent[string]).nodes = ["heading", "button", "note"];
  // The page since: a new FAQ answer, a new link on the button, the same
  // button label changed differently, and a block added at the top.
  const theirs = structuredClone(base);
  (theirs.faq as PageContent[string]).props.items = [
    { question: "Cost?", answer: "From $0" },
    { question: "Stripe?", answer: "Optional" },
  ];
  (theirs.button as PageContent[string]).props.href = "/start";
  (theirs.button as PageContent[string]).props.label = "Get going";
  theirs.banner = node("Text", "hero", [], {
    props: { text: "New!" },
  }) as PageContent[string];
  (theirs.hero as PageContent[string]).nodes = ["banner", "heading", "button"];

  const { content, conflicts } = mergeTrees(base, ours, theirs);
  assert.equal(conflicts, 1, "the button label changed on both sides");
  assert.equal(content.heading?.props.text, "Launch in a weekend");
  assert.deepEqual(content.button?.props, { label: "Try it", href: "/start" });
  assert.deepEqual(
    (content.faq?.props.items as { answer: string }[] | undefined)?.map(
      (i) => i.answer,
    ),
    ["From $0", "Optional"],
  );
  assert.deepEqual(content.hero?.nodes, [
    "banner",
    "heading",
    "button",
    "note",
  ]);
  assert.equal(content.note?.parent, "hero");

  // Nothing of ours: the newer page as it is.
  assert.ok(sameTree(mergeTrees(base, base, theirs).content, theirs));
  // Ours removed a block the page since edited: it stays removed, and
  // nothing points at it.
  const removed = structuredClone(base);
  delete removed.q1;
  (removed.faq as PageContent[string]).nodes = [];
  const edited = structuredClone(base);
  (edited.q1 as PageContent[string]).props.text = "Ask us";
  const merged = mergeTrees(base, removed, edited);
  assert.equal(merged.content.q1, undefined);
  assert.deepEqual(merged.content.faq?.nodes, []);
  assert.equal(merged.conflicts, 1);
  // Ours moved the FAQ above the hero while the page only added a block:
  // the move survives.
  const moved = structuredClone(base);
  (moved.ROOT as PageContent[string]).nodes = ["faq", "hero"];
  const added = structuredClone(base);
  added.tail = node("Section", "ROOT") as PageContent[string];
  (added.ROOT as PageContent[string]).nodes = ["hero", "faq", "tail"];
  assert.deepEqual(mergeTrees(base, moved, added).content.ROOT?.nodes, [
    "faq",
    "hero",
    "tail",
  ]);
});

test("device classes come from the user agent, tablets before phones", () => {
  const iphone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  const ipad =
    "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  const pixel =
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
  const galaxyTab =
    "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
  const mac =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
  assert.equal(deviceClass(iphone), "phone");
  assert.equal(deviceClass(pixel), "phone");
  assert.equal(deviceClass(ipad), "tablet");
  assert.equal(deviceClass(galaxyTab), "tablet");
  assert.equal(deviceClass(mac), "desktop");
  assert.equal(deviceClass(null), "desktop");
});

test("first visits are grouped by the referring host", () => {
  assert.equal(referrerSource(null), "direct");
  assert.equal(referrerSource(""), "direct");
  assert.equal(referrerSource("www.google.com"), "search");
  assert.equal(referrerSource("google.co.uk"), "search");
  assert.equal(referrerSource("duckduckgo.com"), "search");
  assert.equal(referrerSource("search.brave.com"), "search");
  assert.equal(referrerSource("t.co"), "social");
  assert.equal(referrerSource("www.linkedin.com"), "social");
  assert.equal(referrerSource("news.ycombinator.com"), "social");
  assert.equal(referrerSource("old.reddit.com"), "social");
  assert.equal(referrerSource("example.com"), "other");
  // A look-alike host isn't a search engine.
  assert.equal(referrerSource("notgoogle.com"), "other");
});
