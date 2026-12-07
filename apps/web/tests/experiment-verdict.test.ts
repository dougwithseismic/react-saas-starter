/*
 * A test's verdict when there's no winner to suggest agrees with its
 * status: a completed test is over, so it isn't "waiting" or "yet".
 */
import { experimentLimits } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { noWinnerCopy } from "../src/features/experiments/queries";

const leader = { name: "Shorter form", best: 0.81 };
const { minVisitors } = experimentLimits;

describe("a test's verdict without a winner", () => {
  it("is still to come while it runs", () => {
    expect(noWinnerCopy("running", 0, leader)).toBe(
      "No clear winner yet. Shorter form leads with a 81% chance to be best; a winner is suggested at 95%.",
    );
    expect(noWinnerCopy("paused", 2, leader)).toBe(
      `Waiting for data: 2 variants have fewer than ${minVisitors} visitors. A winner is suggested once every variant has ${minVisitors} and one is 95% likely to be best.`,
    );
  });

  it("is over once completed, never 'yet' or 'waiting'", () => {
    const done = noWinnerCopy("completed", 0, leader);
    expect(done).toBe(
      "No clear winner. No variant reached 95% likely to be best: Shorter form ended with 81%. You can still promote any variant with Promote.",
    );
    const short = noWinnerCopy("completed", 1, leader);
    expect(short).toBe(
      `No clear winner. It ended before every variant had ${minVisitors} visitors (1 had fewer), so no winner was suggested. You can still promote any variant with Promote.`,
    );
    for (const copy of [done, short, noWinnerCopy("completed", 0, undefined)])
      expect(copy).not.toMatch(/\byet\b|waiting|leads/i);
  });
});
