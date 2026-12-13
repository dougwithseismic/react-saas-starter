import assert from "node:assert/strict";
import test from "node:test";
import {
  adminSubscriptionListSchema,
  revenueReportSchema,
} from "@repo/contracts";
import {
  sampleAdminSubscriptions,
  sampleRevenueReport,
} from "../../src/modules/analytics/sample-revenue.js";

test("sampleRevenueReport matches revenueReportSchema and honors months & plan filters", () => {
  const now = new Date("2026-12-13T12:00:00.000Z");
  const full = sampleRevenueReport({ months: 12, now });
  const parsed = revenueReportSchema.parse(full);
  assert.equal(parsed.sample, true);
  assert.equal(parsed.currency, "GBP");
  assert.equal(parsed.series.length, 12);
  assert.ok(parsed.now.mrr > 0);
  assert.equal(parsed.now.arr, parsed.now.mrr * 12);
  assert.equal(parsed.plans.length, 2);
  assert.ok(parsed.changes.length > 0);

  const proOnly = sampleRevenueReport({ months: 6, plan: "pro", now });
  assert.equal(proOnly.series.length, 6);
  assert.equal(proOnly.plan, "pro");
  assert.ok(proOnly.changes.every((c) => c.plan === "pro"));
  assert.ok(proOnly.now.mrr < full.now.mrr);
});

test("sampleAdminSubscriptions matches adminSubscriptionListSchema and supports search", () => {
  const now = new Date("2026-12-13T12:00:00.000Z");
  const list = adminSubscriptionListSchema.parse(
    sampleAdminSubscriptions({ page: 1, pageSize: 50 }, now),
  );
  assert.equal(list.sample, true);
  assert.equal(list.total, 8);
  assert.equal(list.subscriptions.length, 8);

  const searched = sampleAdminSubscriptions(
    { page: 1, pageSize: 50, q: "northwind" },
    now,
  );
  assert.equal(searched.total, 1);
  assert.equal(searched.subscriptions[0]?.organisationName, "Northwind Studio");
});
