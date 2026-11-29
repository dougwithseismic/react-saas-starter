import assert from "node:assert/strict";
import test from "node:test";
import {
  banditOnlyProblem,
  experimentCreateSchema,
  experimentLimits,
  referrerHostOf,
} from "@repo/contracts";
import {
  type Arm,
  armResults,
  chances,
  chooseArm,
  chooseInContext,
  orderValuePrior,
  revenuePosterior,
  sampleRevenuePerVisitor,
  seeded,
} from "../../src/modules/experiments/stats.js";

// PRD 53: bandits that reward revenue, per audience.

const close = (actual: number, expected: number, within = 1e-4) =>
  assert.ok(
    Math.abs(actual - expected) <= within,
    `${actual} is not within ${within} of ${expected}`,
  );

// weight, visitors, conversions, payers, revenue (minor units)
const arms = (...values: [number, number, number, number, number][]): Arm[] =>
  values.map(([weight, visitors, conversions, payers, revenue], index) => ({
    id: `v${index}`,
    weight,
    visitors,
    conversions,
    payers,
    revenue,
  }));

const share = (
  pick: () => Arm | undefined,
  id: string,
  draws = 5000,
): number => {
  let hits = 0;
  for (let i = 0; i < draws; i++) if (pick()?.id === id) hits++;
  return hits / draws;
};

test("the order-value prior is the pooled mean, worth about one order", () => {
  assert.deepEqual(orderValuePrior(arms([50, 100, 0, 0, 0])), {
    shape: 2,
    rate: 1,
  });
  const prior = orderValuePrior(
    arms([50, 100, 0, 2, 2000], [50, 100, 0, 3, 8000]),
  );
  assert.equal(prior.shape, 2);
  assert.equal(prior.rate, 2000); // 10000 over 5 payers
});

test("the revenue posterior's mean tracks revenue per visitor", () => {
  const prior = { shape: 2, rate: 5000 };
  // 50 payers of 1000 visitors at 50.00 each: 2.50 a visitor.
  const posterior = revenuePosterior(
    { visitors: 1000, conversions: 0, payers: 50, revenue: 250_000 },
    prior,
  );
  assert.deepEqual(posterior.payment, [51, 951]);
  assert.deepEqual(posterior.order, [52, 255_000]);
  close(posterior.mean, (51 / 1002) * (255_000 / 51), 1e-9);
  close(posterior.mean, 250, 10);
  // Thompson draws average out at the mean.
  const random = seeded(3);
  let sum = 0;
  const draws = 20_000;
  for (let i = 0; i < draws; i++)
    sum += sampleRevenuePerVisitor(
      { visitors: 1000, conversions: 0, payers: 50, revenue: 250_000 },
      prior,
      random,
    );
  close(sum / draws, posterior.mean, posterior.mean * 0.03);
});

test("a revenue bandit follows paid amounts, not conversion counts", () => {
  // A converts more often, B's payers pay four times as much: B earns more
  // per visitor (40 × 20.00 = 800.00 against 60 × 5.00 = 300.00).
  const data = arms(
    [50, 1000, 60, 60, 60 * 500],
    [50, 1000, 40, 40, 40 * 2000],
  );
  const random = seeded(17);
  assert.ok(
    share(() => chooseArm(data, "bandit", random), "v0") > 0.95,
    "conversions favour A",
  );
  assert.ok(
    share(
      () =>
        chooseArm(
          data,
          "bandit",
          random,
          experimentLimits.minVisitors,
          "revenue",
        ),
      "v1",
    ) > 0.95,
    "revenue favours B",
  );
  const best = chances(data, random, 5000, 0, "revenue").best;
  assert.ok((best[1] as number) > 0.95, String(best));
  // Warming up still goes by weight, whatever the reward.
  const warm = arms([20, 10, 0, 0, 0], [80, 1000, 40, 40, 80_000]);
  close(
    share(
      () =>
        chooseArm(
          warm,
          "bandit",
          random,
          experimentLimits.minVisitors,
          "revenue",
        ),
      "v0",
    ),
    0.2,
    0.03,
  );
});

test("conversions behave exactly as before the reward option", () => {
  const data = arms([50, 1000, 100, 0, 0], [50, 1000, 120, 0, 0]);
  const plain = data.map(({ payers, revenue, ...arm }) => arm);
  const a = seeded(8);
  const b = seeded(8);
  for (let i = 0; i < 200; i++)
    assert.equal(
      chooseArm(data, "bandit", a, experimentLimits.minVisitors, "conversions")
        ?.id,
      chooseArm(plain, "bandit", b)?.id,
    );
  assert.deepEqual(
    chances(data, seeded(2), 2000),
    chances(plain, seeded(2), 2000, 0, "conversions"),
  );
});

test("a contextual bandit steers each audience once it has enough data", () => {
  const min = experimentLimits.minVisitors;
  const random = seeded(23);
  // Overall, A wins; on phones B wins clearly.
  const overall = arms([50, 2000, 300, 0, 0], [50, 2000, 200, 0, 0]);
  const phones = arms([50, 400, 20, 0, 0], [50, 400, 80, 0, 0]);
  const steer = () => chooseInContext(overall, phones, "bandit", random);
  assert.equal(steer().from, "segment");
  assert.ok(share(() => steer().arm, "v1") > 0.95);

  // A thin audience splits by weight inside itself, whatever the whole
  // test says, so every arm gets enough of it to learn from.
  const thin = arms([30, min - 1, 0, 0, 0], [70, 400, 80, 0, 0]);
  const warming = () => chooseInContext(overall, thin, "bandit", random);
  assert.equal(warming().from, "segment");
  close(
    share(() => warming().arm, "v0"),
    0.3,
    0.03,
  );

  // No audience known, or a split test: the whole test decides.
  assert.equal(
    chooseInContext(overall, null, "bandit", random).from,
    "overall",
  );
  assert.equal(
    chooseInContext(overall, phones, "split", random).from,
    "overall",
  );

  // Revenue per audience: phones pay more on A even though B converts more.
  const phoneRevenue = arms(
    [50, 500, 20, 20, 20 * 4000],
    [50, 500, 40, 40, 40 * 500],
  );
  assert.ok(
    share(
      () =>
        chooseInContext(overall, phoneRevenue, "bandit", random, {
          reward: "revenue",
        }).arm,
      "v0",
    ) > 0.95,
  );
});

test("revenue results report revenue per visitor and rank arms by it", () => {
  const random = seeded(31);
  const { arms: results, suggestedWinnerId } = armResults(
    arms([50, 1000, 60, 60, 60 * 500], [50, 1000, 40, 40, 40 * 2000]),
    { allocation: "bandit", running: true, random, reward: "revenue" },
  );
  const [control, variant] = results;
  assert.equal(control?.revenue, 30_000);
  close(control?.revenuePerVisitor as number, 30);
  assert.equal(variant?.revenue, 80_000);
  close(variant?.revenuePerVisitor as number, 80);
  // The conversion rate is still the conversion rate...
  close(variant?.rate as number, 0.04);
  // ...but uplift, the chances and the winner are on revenue per visitor.
  close(variant?.uplift as number, 80 / 30 - 1);
  assert.ok((variant?.best as number) > 0.95);
  assert.ok((variant?.beatControl as number) > 0.95);
  assert.equal(suggestedWinnerId, "v1");
  close(variant?.share as number, variant?.best as number, 1e-9);

  // A conversions test leaves revenue out.
  const plain = armResults(arms([50, 10, 1, 0, 0], [50, 10, 2, 0, 0]), {
    allocation: "split",
    running: true,
    random,
  });
  assert.equal(plain.arms[0]?.revenue, undefined);
  assert.equal(plain.arms[0]?.revenuePerVisitor, undefined);
});

test("reward and context are bandit settings", () => {
  assert.equal(
    banditOnlyProblem({ allocation: "bandit", reward: "revenue" }),
    null,
  );
  assert.equal(banditOnlyProblem({ allocation: "split", context: null }), null);
  assert.match(
    banditOnlyProblem({ allocation: "split", reward: "revenue" }) ?? "",
    /bandit can reward revenue/,
  );
  assert.match(
    banditOnlyProblem({ allocation: "split", context: "device" }) ?? "",
    /per audience/,
  );
  const base = {
    name: "Pricing",
    kind: "page",
    pageId: "page_1",
    goal: { type: "subscribe" },
  };
  const parsed = experimentCreateSchema.parse(base);
  assert.equal(parsed.reward, "conversions");
  assert.equal(parsed.context, null);
  assert.ok(
    experimentCreateSchema.safeParse({
      ...base,
      allocation: "bandit",
      reward: "revenue",
      context: "source",
    }).success,
  );
  const refused = experimentCreateSchema.safeParse({
    ...base,
    reward: "revenue",
  });
  assert.ok(!refused.success);
  assert.ok(
    !experimentCreateSchema.safeParse({ ...base, context: "device" }).success,
  );
});

test("referrer hosts come from whole addresses or bare hosts", () => {
  assert.equal(
    referrerHostOf("https://www.google.com/search?q=x"),
    "www.google.com",
  );
  assert.equal(referrerHostOf("t.co"), "t.co");
  assert.equal(referrerHostOf(""), null);
  assert.equal(referrerHostOf("https://["), null);
});
