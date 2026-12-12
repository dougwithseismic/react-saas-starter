import assert from "node:assert/strict";
import test from "node:test";
import {
  activationSteps,
  computeHealthScore,
  computeNpsSummary,
  type HealthSignals,
  npsCategoryOf,
} from "@repo/contracts";

function baseSignals(overrides: Partial<HealthSignals> = {}): HealthSignals {
  return {
    memberCount: 3,
    activeUsers7d: 3,
    activeUsers30d: 3,
    activationPercent: 80,
    plan: "pro",
    subscriptionStatus: "active",
    hasActiveDunning: false,
    recentlyCancelled: false,
    seatLimit: 5,
    apiCallsUsed: 1_000,
    apiCallsIncluded: 10_000,
    openSupportCount: 0,
    latestNpsScore: null,
    ...overrides,
  };
}

test("activationSteps exposes the canonical 5 onboarding steps", () => {
  assert.deepEqual(
    activationSteps.map((s) => s.key),
    [
      "verify_email",
      "invite_teammate",
      "choose_plan",
      "create_api_key",
      "vote_roadmap",
    ],
  );
  for (const step of activationSteps) {
    assert.ok(step.title.length > 0);
    assert.ok(step.href.startsWith("/"));
    assert.ok(step.ctaLabel.length > 0);
  }
});

test("computeHealthScore is pure, deterministic, and scores healthy paid workspaces high", () => {
  const signals = baseSignals({ latestNpsScore: 10 });
  const a = computeHealthScore(signals);
  const b = computeHealthScore(signals);
  assert.deepEqual(a, b);
  assert.equal(a.band, "healthy");
  assert.equal(a.score, 100);
  assert.equal(a.expansionReady, false);
  assert.ok(a.factors.some((f) => f.key === "billing_active"));
  assert.ok(a.factors.some((f) => f.key === "nps_promoter"));
});

test("computeHealthScore flags expansionReady on >=80% seat or API usage only while healthy", () => {
  const seatPressured = computeHealthScore(
    baseSignals({ memberCount: 4, seatLimit: 5 }),
  );
  assert.equal(seatPressured.band, "healthy");
  assert.equal(seatPressured.expansionReady, true);
  assert.ok(seatPressured.factors.some((f) => f.key === "expansion_seats"));

  const apiPressured = computeHealthScore(
    baseSignals({
      memberCount: 2,
      seatLimit: 5,
      apiCallsUsed: 8_500,
      apiCallsIncluded: 10_000,
    }),
  );
  assert.equal(apiPressured.band, "healthy");
  assert.equal(apiPressured.expansionReady, true);
  assert.ok(apiPressured.factors.some((f) => f.key === "expansion_usage"));

  // Solo free account (1/1 seat) should not trigger false-positive expansionReady
  const soloFree = computeHealthScore(
    baseSignals({
      plan: "free",
      subscriptionStatus: null,
      memberCount: 1,
      activeUsers7d: 1,
      activeUsers30d: 1,
      seatLimit: 1,
      apiCallsUsed: 0,
      apiCallsIncluded: 0,
    }),
  );
  assert.equal(soloFree.band, "healthy");
  assert.equal(soloFree.expansionReady, false);

  // Unhealthy org at 100% seats is NOT expansionReady
  const unhealthyPressured = computeHealthScore(
    baseSignals({
      memberCount: 5,
      seatLimit: 5,
      activeUsers7d: 0,
      activeUsers30d: 0,
      hasActiveDunning: true,
      subscriptionStatus: "past_due",
    }),
  );
  assert.notEqual(unhealthyPressured.band, "healthy");
  assert.equal(unhealthyPressured.expansionReady, false);
});

test("computeHealthScore classifies at-risk and critical churn scenarios", () => {
  const atRisk = computeHealthScore(
    baseSignals({
      activeUsers7d: 0,
      activeUsers30d: 1,
      activationPercent: 40,
      plan: "free",
      subscriptionStatus: null,
      openSupportCount: 1,
      seatLimit: 1,
      apiCallsIncluded: 0,
    }),
  );
  assert.equal(atRisk.band, "at_risk");
  assert.ok(atRisk.score >= 45 && atRisk.score < 70);

  const critical = computeHealthScore(
    baseSignals({
      activeUsers7d: 0,
      activeUsers30d: 0,
      activationPercent: 20,
      subscriptionStatus: "past_due",
      hasActiveDunning: true,
      openSupportCount: 3,
      latestNpsScore: 2,
    }),
  );
  assert.equal(critical.band, "critical");
  assert.equal(critical.score, 0);
  assert.equal(critical.expansionReady, false);
  assert.ok(critical.factors.some((f) => f.key === "inactive_30d"));
  assert.ok(critical.factors.some((f) => f.key === "billing_failing"));
  assert.ok(critical.factors.some((f) => f.key === "support_backlog"));
  assert.ok(critical.factors.some((f) => f.key === "nps_detractor"));
});

test("computeHealthScore penalises recently cancelled subscriptions", () => {
  const cancelled = computeHealthScore(
    baseSignals({
      activeUsers7d: 0,
      activeUsers30d: 1,
      activationPercent: 40,
      subscriptionStatus: "canceled",
      recentlyCancelled: true,
    }),
  );
  assert.equal(cancelled.band, "critical");
  assert.ok(cancelled.factors.some((f) => f.key === "billing_cancelled"));
});

test("computeNpsSummary and npsCategoryOf compute exact NPS metrics", () => {
  assert.deepEqual(computeNpsSummary([]), {
    nps: null,
    total: 0,
    promoters: 0,
    passives: 0,
    detractors: 0,
  });

  assert.equal(npsCategoryOf(10), "promoter");
  assert.equal(npsCategoryOf(9), "promoter");
  assert.equal(npsCategoryOf(8), "passive");
  assert.equal(npsCategoryOf(7), "passive");
  assert.equal(npsCategoryOf(6), "detractor");
  assert.equal(npsCategoryOf(0), "detractor");

  // 2 promoters, 1 passive, 1 detractor -> (2 - 1) / 4 = +25
  assert.deepEqual(computeNpsSummary([10, 9, 8, 4]), {
    nps: 25,
    total: 4,
    promoters: 2,
    passives: 1,
    detractors: 1,
  });

  // All detractors -> -100
  assert.deepEqual(computeNpsSummary([0, 3, 6]), {
    nps: -100,
    total: 3,
    promoters: 0,
    passives: 0,
    detractors: 3,
  });

  // Ignores out-of-range invalid numbers
  assert.deepEqual(computeNpsSummary([-1, 10, 11, Number.NaN]), {
    nps: 100,
    total: 1,
    promoters: 1,
    passives: 0,
    detractors: 0,
  });
});
