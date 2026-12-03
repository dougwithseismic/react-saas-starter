import assert from "node:assert/strict";
import test from "node:test";
import { mcpAnalyticsLimits, sampleDataPrefix } from "@repo/contracts";
import {
  type SampleCall,
  sampleCallerOf,
  sampleCallsBetween,
  sampleCallsOn,
  sampleListingsPerSession,
} from "../../src/modules/mcp-analytics/samples.js";

// Sample agent activity (PRD 113, part A2): the generator alone. Adding,
// topping up and removing it are tested against a database in
// tests/integration/mcp-analytics-samples.test.ts.
const dayMs = 86_400_000;
const monday = Date.parse("2026-11-30T00:00:00Z");

test("each day's sample calls are the same whenever they're made", () => {
  // Pinned: a change to what the generator makes must change its version
  // (v1 in the ids), so a site's calls are never a mix of two generators.
  const day = sampleCallsOn(monday);
  assert.equal(day.length, 78);
  assert.deepEqual(
    (({ id, tool, harness, callerKey, createdAt, durationMs, argKeys }) => ({
      id,
      tool,
      harness,
      callerKey,
      createdAt: createdAt.toISOString(),
      durationMs,
      argKeys,
    }))(day[0] as SampleCall),
    {
      id: "sample_mcp_v1_20261130_0000",
      tool: "get_page_text",
      harness: "VS Code",
      callerKey: "u:sample_user_lena",
      createdAt: "2026-11-30T17:08:53.954Z",
      durationMs: 114,
      argKeys: ["path"],
    },
  );
  assert.notDeepEqual(day, sampleCallsOn(monday + dayMs));
  // A month of them: ids unique, made-up, versioned and dated by their day.
  const month = sampleCallsBetween(
    monday - (mcpAnalyticsLimits.rawDays - 1) * dayMs,
    monday + dayMs,
  );
  assert.equal(month.length, 2014);
  assert.equal(month.filter((row) => !row.ok).length, 98);
  assert.equal(new Set(month.map((row) => row.id)).size, month.length);
  for (const row of month) {
    const stamp = row.createdAt.toISOString().slice(0, 10).replaceAll("-", "");
    assert.ok(
      row.id?.startsWith(`${sampleDataPrefix}mcp_v1_${stamp}_`),
      row.id,
    );
  }
});

test("sample calls come from sample people and visitors, through known clients", () => {
  const week = sampleCallsBetween(monday, monday + 7 * dayMs);
  const harnesses = new Set(week.map((row) => row.harness));
  assert.deepEqual(
    [...harnesses].sort(),
    ["ChatGPT", "Claude Code", "Cursor", "VS Code"],
    "no caller-supplied names",
  );
  for (const row of week) {
    // Never a real account: the caller is a sample person or a visitor.
    assert.equal(row.userId, null);
    const person = sampleCallerOf(row.callerKey);
    if (row.callerKey.startsWith("u:")) {
      assert.ok(person?.id.startsWith(sampleDataPrefix), row.callerKey);
      assert.ok(person?.email.endsWith("@northwind.example"));
      assert.equal(row.audience, "admin");
    } else {
      assert.match(row.callerKey, /^n:sample_visitor_[abc]$/);
      assert.equal(person, null);
    }
    // Every call belongs to a session, named or derived, keyed as a
    // sample's, so the read-only demo reads it whole (PRD 114).
    assert.match(row.sessionKey ?? "", /^[cd]:sample_/);
  }
  // Some fail, a few as Cursor asking for a tool there isn't.
  assert.ok(week.some((row) => !row.ok));
  assert.ok(
    week.some(
      (row) => row.tool === "create_page" && row.errorType === "unknown_tool",
    ),
  );
  // A real caller is no one's sample.
  assert.equal(sampleCallerOf("u:user_real"), null);
  assert.equal(sampleCallerOf(null), null);
  assert.equal(sampleListingsPerSession("Claude Code"), 1);
  assert.equal(sampleListingsPerSession("Cursor"), 2);
});

test("sample calls stay inside their day, quieter at the weekend, and cut where asked", () => {
  let weekdays = 0;
  let weekends = 0;
  for (let index = 0; index < 28; index++) {
    const start = monday - index * dayMs;
    const rows = sampleCallsOn(start);
    for (const row of rows) {
      const time = row.createdAt.getTime();
      assert.ok(time >= start && time < start + dayMs);
    }
    const weekday = new Date(start).getUTCDay();
    if (weekday === 0 || weekday === 6) weekends += rows.length / 8;
    else weekdays += rows.length / 20;
  }
  assert.ok(weekends < weekdays * 0.7, `${weekends} against ${weekdays}`);
  // Up to now: the rest of today comes as the day goes.
  const noon = monday + dayMs / 2;
  const morning = sampleCallsBetween(monday, noon);
  assert.ok(morning.every((row) => row.createdAt.getTime() < noon));
  assert.deepEqual(
    morning,
    sampleCallsOn(monday).filter((row) => row.createdAt.getTime() < noon),
  );
});
