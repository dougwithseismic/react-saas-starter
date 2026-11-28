import { sampleSizePerVariant } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  bookingNotes,
  calUrl,
  fallbackHref,
} from "../src/features/site/blocks/book-call";
import { presentSearch } from "../src/features/tools/params";
import { toolBySlug, tools } from "../src/features/tools/registry";
import {
  computeRevenue,
  formatMoneyShort,
  newCustomersLabel,
  revenueSearch,
  revenueSummary,
} from "../src/features/tools/revenue";
import {
  computeSampleSize,
  durationLabel,
  sampleSizeSearch,
  sampleSizeSummary,
} from "../src/features/tools/sample-size";

describe("sample-size compute", () => {
  const input = sampleSizeSearch.parse({});

  it("uses the experiments' estimate and rounds the run up to whole weeks", () => {
    const result = computeSampleSize(input);
    expect(result?.perVariant).toBe(sampleSizePerVariant(0.03, 0.2));
    expect(result?.total).toBe((result?.perVariant ?? 0) * 2);
    expect(result?.days).toBe(28);
    expect(result?.weeks).toBe(4);
    expect(result?.pace).toBe("steady");
  });

  it("splits traffic across every version", () => {
    const two = computeSampleSize(input);
    const four = computeSampleSize({ ...input, variants: 4 });
    expect(four?.perVariant).toBe(two?.perVariant);
    expect(four?.days).toBeGreaterThan((two?.days ?? 0) * 1.9);
  });

  it("finds the smallest lift that fits in four weeks", () => {
    const result = computeSampleSize({ ...input, lift: 5 });
    const lift = result?.liftInFourWeeks ?? 0;
    expect(computeSampleSize({ ...input, lift })?.days).toBeLessThanOrEqual(28);
    expect(
      computeSampleSize({ ...input, lift: lift - 1 })?.days,
    ).toBeGreaterThan(28);
  });

  it("has no answer when the lifted rate passes 100%", () => {
    const impossible = { ...input, rate: 50, lift: 100 };
    expect(computeSampleSize(impossible)).toBeNull();
    expect(sampleSizeSummary(impossible, null)).toMatch(/pick a smaller lift/);
  });

  it("says the result in one sentence", () => {
    expect(sampleSizeSummary(input, computeSampleSize(input))).toBe(
      "Each version needs 13,914 visitors to spot a 20% lift on a 3% conversion rate. At 1,000 visitors a day that's 28 days, so run it for 4 weeks.",
    );
  });

  it("reads durations as weeks, then months", () => {
    expect(durationLabel(1)).toBe("1 week");
    expect(durationLabel(8)).toBe("2 weeks");
    expect(durationLabel(400)).toBe("13 months");
  });

  it("turns a mangled URL into a working input", () => {
    expect(
      sampleSizeSearch.parse({
        rate: "abc",
        lift: "500",
        daily: "12.7",
        variants: 9,
      }),
    ).toEqual({ rate: 3, lift: 100, daily: 13, variants: 5 });
    expect(sampleSizeSearch.parse({ rate: "" }).rate).toBe(3);
  });

  it("keeps only the inputs the address has, so a bare link stays bare", () => {
    expect(presentSearch(sampleSizeSearch, {})).toEqual({});
    expect(
      presentSearch(sampleSizeSearch, { daily: "250", lift: "x" }),
    ).toEqual({ daily: 250, lift: 20 });
  });
});

describe("revenue compute", () => {
  const input = revenueSearch.parse({});

  it("carries customers over month to month, less churn", () => {
    const result = computeRevenue(input);
    expect(result.newCustomers).toBe(200);
    expect(result.months).toHaveLength(12);
    expect(result.months[0]).toEqual({ month: 1, customers: 200, mrr: 5800 });
    expect(result.months[1]?.customers).toBe(390);
    expect(result.customers).toBe(1839);
    expect(result.mrr).toBeCloseTo(53_318, 0);
    expect(result.arr).toBeCloseTo(result.mrr * 12);
    expect(result.firstYear).toBeCloseTo(
      result.months.reduce((sum, month) => sum + month.mrr, 0),
      -2,
    );
  });

  it("levels off at the ceiling churn sets", () => {
    const result = computeRevenue(input);
    expect(result.ceiling).toBe(116_000);
    expect(result.mrr).toBeLessThan(result.ceiling ?? 0);
    expect(computeRevenue({ ...input, churn: 0 }).ceiling).toBeNull();
  });

  it("ranks the levers by the MRR they add", () => {
    const { levers } = computeRevenue(input);
    expect(levers.map((lever) => lever.lever)).toEqual([
      "price",
      "conversion",
      "churn",
    ]);
    expect(levers[0]?.to).toBe(35);
    const gains = levers.map((lever) => lever.gain);
    expect([...gains].sort((a, b) => b - a)).toEqual(gains);
  });

  it("drops a lever that can't move", () => {
    const levers = computeRevenue({ ...input, churn: 0 }).levers;
    expect(levers.some((lever) => lever.lever === "churn")).toBe(false);
  });

  it("says the result in one sentence", () => {
    expect(revenueSummary(input, computeRevenue(input))).toBe(
      "200 new customers a month at $29, losing 5% a month, gets you to 1,839 customers and $53,318 MRR after 12 months: $639,819 a year.",
    );
    expect(formatMoneyShort(53_318)).toBe("$53.3K");
    expect(formatMoneyShort(950)).toBe("$950");
    expect(formatMoneyShort(2.5)).toBe("$2.50");
    expect(formatMoneyShort(0)).toBe("$0");
  });

  it("counts new customers the way it rounds them", () => {
    expect(newCustomersLabel(0.1)).toBe("under 1 new customer");
    expect(newCustomersLabel(0.6)).toBe("1 new customer");
    expect(newCustomersLabel(200)).toBe("200 new customers");
  });
});

describe("registry", () => {
  it("gives every tool a headline, a sentence and a next step from its defaults", () => {
    for (const tool of tools) {
      const input = tool.search.parse({});
      const result = tool.compute(input);
      expect(toolBySlug(tool.slug)).toBe(tool);
      expect(tool.headline(input, result).value).not.toBe("");
      expect(tool.summary(input, result)).toMatch(/\.$/);
      expect(tool.next(input, result).primary.href).toMatch(/^\//);
    }
  });

  it("points a slow test at a bandit and a quick one at a test", () => {
    const tool = toolBySlug("ab-test-sample-size");
    if (!tool) throw new Error("missing tool");
    const slow = tool.search.parse({ daily: 10 });
    const quick = tool.search.parse({ daily: 100_000 });
    expect(tool.next(slow, tool.compute(slow)).title).not.toBe(
      tool.next(quick, tool.compute(quick)).title,
    );
  });
});

describe("booking", () => {
  it("adds the page the visitor booked from to the notes", () => {
    expect(bookingNotes("Result.", "https://x.test/tools/a")).toBe(
      "Result.\n\nBooked from https://x.test/tools/a",
    );
    expect(bookingNotes(undefined, "https://x.test/")).toBe(
      "Booked from https://x.test/",
    );
  });

  it("prefills Cal.com's notes and a mailto body", () => {
    expect(calUrl("https://cal.com/team/30min", "Hi & bye")).toBe(
      "https://cal.com/team/30min?notes=Hi+%26+bye",
    );
    expect(fallbackHref("mailto:a@b.test", "Hi & bye")).toBe(
      "mailto:a@b.test?body=Hi%20%26%20bye",
    );
    expect(fallbackHref("/contact", "Hi")).toBe("/contact");
  });
});
