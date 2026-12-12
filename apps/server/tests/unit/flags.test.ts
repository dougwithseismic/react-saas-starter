import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateFlag,
  evaluateFlags,
  type FlagEvaluationTarget,
  flagKeySchema,
  flagRolloutBucket,
} from "@repo/contracts";

function makeFlag(
  overrides: Partial<FlagEvaluationTarget> = {},
): FlagEvaluationTarget {
  return {
    key: "new_editor",
    enabled: true,
    rolloutPercent: 100,
    plans: [],
    allowOrganizations: [],
    denyOrganizations: [],
    allowUsers: [],
    denyUsers: [],
    ...overrides,
  };
}

test("flagKeySchema accepts valid lowercase slugs and rejects invalid keys", () => {
  for (const valid of [
    "ab",
    "new_editor",
    "billing.v2",
    "beta-api-2026",
    "0flag",
  ]) {
    assert.equal(flagKeySchema.safeParse(valid).success, true, valid);
  }
  for (const invalid of [
    "",
    "a",
    "NewEditor",
    "-leading-dash",
    ".leading-dot",
    "_leading_underscore",
    "has space",
    "has/slash",
    "a".repeat(65),
  ]) {
    assert.equal(flagKeySchema.safeParse(invalid).success, false, invalid);
  }
});

test("kill switch (enabled: false) overrides allow lists, plans, and 100% rollout", () => {
  const flag = makeFlag({
    enabled: false,
    rolloutPercent: 100,
    allowUsers: ["user_vip"],
    allowOrganizations: ["org_vip"],
  });
  assert.equal(
    evaluateFlag(flag, {
      userId: "user_vip",
      organizationId: "org_vip",
      plan: "team",
    }),
    false,
  );
  assert.equal(evaluateFlag(flag, {}), false);
});

test("explicit deny overrides explicit allow, plan match, and 100% rollout", () => {
  const userDenied = makeFlag({
    enabled: true,
    rolloutPercent: 100,
    allowUsers: ["user_1"],
    allowOrganizations: ["org_1"],
    denyUsers: ["user_1"],
  });
  assert.equal(
    evaluateFlag(userDenied, {
      userId: "user_1",
      organizationId: "org_1",
      plan: "team",
    }),
    false,
  );

  const orgDenied = makeFlag({
    enabled: true,
    rolloutPercent: 100,
    allowUsers: ["user_1"],
    allowOrganizations: ["org_1"],
    denyOrganizations: ["org_1"],
  });
  assert.equal(
    evaluateFlag(orgDenied, {
      userId: "user_1",
      organizationId: "org_1",
      plan: "team",
    }),
    false,
  );
});

test("explicit allow bypasses plan targeting and 0% rollout", () => {
  const flag = makeFlag({
    enabled: true,
    rolloutPercent: 0,
    plans: ["team"],
    allowUsers: ["user_beta"],
    allowOrganizations: ["org_beta"],
  });

  assert.equal(evaluateFlag(flag, { userId: "user_beta", plan: "free" }), true);
  assert.equal(
    evaluateFlag(flag, { organizationId: "org_beta", plan: null }),
    true,
  );
  assert.equal(
    evaluateFlag(flag, {
      userId: "user_other",
      organizationId: "org_other",
      plan: "team",
    }),
    false,
  );
});

test("plan targeting requires a matching plan when non-empty", () => {
  const proOrTeam = makeFlag({
    enabled: true,
    rolloutPercent: 100,
    plans: ["pro", "team"],
  });
  assert.equal(evaluateFlag(proOrTeam, { plan: "pro" }), true);
  assert.equal(evaluateFlag(proOrTeam, { plan: "team" }), true);
  assert.equal(evaluateFlag(proOrTeam, { plan: "free" }), false);
  assert.equal(evaluateFlag(proOrTeam, { plan: null }), false);
  assert.equal(evaluateFlag(proOrTeam, {}), false);

  const allPlans = makeFlag({ enabled: true, rolloutPercent: 100, plans: [] });
  assert.equal(evaluateFlag(allPlans, {}), true);
  assert.equal(evaluateFlag(allPlans, { plan: "free" }), true);
});

test("deterministic percentage bucketing is stable, monotonic, and evenly distributed", () => {
  // Stable across repeated calls
  const bucketA = flagRolloutBucket("gradual_rollout", "org_42");
  assert.ok(bucketA >= 0 && bucketA <= 99);
  assert.equal(flagRolloutBucket("gradual_rollout", "org_42"), bucketA);

  // Monotonicity: once enabled at threshold = bucket + 1, stays enabled up to 100
  for (let pct = 0; pct <= 100; pct += 1) {
    const enabled = evaluateFlag(
      makeFlag({ key: "gradual_rollout", rolloutPercent: pct }),
      { organizationId: "org_42" },
    );
    assert.equal(enabled, bucketA < pct);
  }

  // Subject precedence: organizationId > userId > "anon"
  const orgBucket = flagRolloutBucket("subject_test", "org_10");
  const userBucket = flagRolloutBucket("subject_test", "user_10");
  const anonBucket = flagRolloutBucket("subject_test", "anon");
  assert.equal(
    evaluateFlag(
      makeFlag({ key: "subject_test", rolloutPercent: orgBucket + 1 }),
      { organizationId: "org_10", userId: "user_10" },
    ),
    true,
  );
  assert.equal(
    evaluateFlag(makeFlag({ key: "subject_test", rolloutPercent: orgBucket }), {
      organizationId: "org_10",
      userId: "user_10",
    }),
    false,
  );
  assert.equal(
    evaluateFlag(
      makeFlag({ key: "subject_test", rolloutPercent: userBucket + 1 }),
      { userId: "user_10" },
    ),
    true,
  );
  assert.equal(
    evaluateFlag(
      makeFlag({ key: "subject_test", rolloutPercent: anonBucket + 1 }),
      {},
    ),
    true,
  );

  // Uniformity across 1,000 sequential org IDs
  let enabledAt25 = 0;
  let enabledAt50 = 0;
  for (let i = 0; i < 1000; i += 1) {
    const ctx = { organizationId: `org_${i}` };
    if (
      evaluateFlag(makeFlag({ key: "rollout_dist", rolloutPercent: 25 }), ctx)
    )
      enabledAt25 += 1;
    if (
      evaluateFlag(makeFlag({ key: "rollout_dist", rolloutPercent: 50 }), ctx)
    )
      enabledAt50 += 1;
  }
  assert.ok(
    enabledAt25 >= 200 && enabledAt25 <= 300,
    `expected ~250 enabled at 25%, got ${enabledAt25}`,
  );
  assert.ok(
    enabledAt50 >= 450 && enabledAt50 <= 550,
    `expected ~500 enabled at 50%, got ${enabledAt50}`,
  );
});

test("evaluateFlags evaluates a list of flags into a key -> boolean map", () => {
  const result = evaluateFlags(
    [
      makeFlag({ key: "always_on", enabled: true, rolloutPercent: 100 }),
      makeFlag({ key: "killed", enabled: false, rolloutPercent: 100 }),
      makeFlag({ key: "pro_only", enabled: true, plans: ["pro"] }),
    ],
    { userId: "u1", plan: "free" },
  );
  assert.deepEqual(result, {
    always_on: true,
    killed: false,
    pro_only: false,
  });
});
