/*
 * The A/B test sample-size and duration calculator: how many visitors a test
 * needs to find a given lift, and how long the page's traffic takes to bring
 * them. The statistics are the experiments' own (sampleSizePerVariant from
 * PRD 25: two-sided, 95% confidence, 80% power), so the tool and Admin →
 * Experiments agree. Pure: the result is a function of the URL's inputs.
 */
import { sampleSizePerVariant } from "@repo/contracts";
import { z } from "zod";
import { numberParam } from "./params";

export const sampleSizeLimits = {
  rate: { min: 0.1, max: 50, step: 0.1 },
  lift: { min: 1, max: 100, step: 1 },
  daily: { min: 10, max: 100_000, step: 10 },
  variants: { min: 2, max: 5, step: 1 },
} as const;

export const sampleSizeDefaults = {
  rate: 3,
  lift: 20,
  daily: 1_000,
  variants: 2,
} as const;

/** The inputs as the URL holds them; a bad or missing value is the default. */
export const sampleSizeSearch = z.object({
  rate: numberParam(sampleSizeLimits.rate, sampleSizeDefaults.rate),
  lift: numberParam(sampleSizeLimits.lift, sampleSizeDefaults.lift),
  daily: numberParam(sampleSizeLimits.daily, sampleSizeDefaults.daily, 0),
  variants: numberParam(
    sampleSizeLimits.variants,
    sampleSizeDefaults.variants,
    0,
  ),
});
export type SampleSizeInput = z.output<typeof sampleSizeSearch>;

/** How a duration reads: from "run it this sprint" to "too long to run". */
export type Pace = "quick" | "steady" | "long" | "too-long";

export type SampleSizeResult = {
  perVariant: number;
  total: number;
  days: number;
  /** Whole weeks to run, so every weekday is counted the same number of times. */
  weeks: number;
  pace: Pace;
  /** The smallest lift the same traffic can find in four weeks, or null if none. */
  liftInFourWeeks: number | null;
  /** Durations for other lifts, to show what a bolder change buys. */
  alternatives: { lift: number; days: number }[];
};

const fourWeeks = 28;
const alternativeLifts = [5, 10, 20, 30, 50];

function daysFor(input: SampleSizeInput, lift: number) {
  const perVariant = sampleSizePerVariant(input.rate / 100, lift / 100);
  if (perVariant === null) return null;
  return Math.ceil((perVariant * input.variants) / input.daily);
}

/** The smallest whole-percent lift whose test fits in `days`, or null. */
function smallestLift(input: SampleSizeInput, days: number) {
  // A bigger lift always needs fewer visitors, so the first that fits wins.
  const maxLift = Math.min(
    sampleSizeLimits.lift.max,
    Math.floor((100 / input.rate - 1) * 100) - 1,
  );
  let low = sampleSizeLimits.lift.min;
  let high = maxLift;
  if (high < low || (daysFor(input, high) ?? Infinity) > days) return null;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if ((daysFor(input, mid) ?? Infinity) <= days) high = mid;
    else low = mid + 1;
  }
  return low;
}

function paceOf(days: number): Pace {
  if (days <= 14) return "quick";
  if (days <= 42) return "steady";
  if (days <= 90) return "long";
  return "too-long";
}

/** Null when the rate and lift can't make a test (the lifted rate is 100% or more). */
export function computeSampleSize(
  input: SampleSizeInput,
): SampleSizeResult | null {
  const perVariant = sampleSizePerVariant(input.rate / 100, input.lift / 100);
  if (perVariant === null) return null;
  const total = perVariant * input.variants;
  const days = Math.max(1, Math.ceil(total / input.daily));
  return {
    perVariant,
    total,
    days,
    weeks: Math.max(1, Math.ceil(days / 7)),
    pace: paceOf(days),
    liftInFourWeeks: smallestLift(input, fourWeeks),
    alternatives: alternativeLifts.flatMap((lift) => {
      const days = daysFor(input, lift);
      return days === null ? [] : [{ lift, days: Math.max(1, days) }];
    }),
  };
}

const count = new Intl.NumberFormat("en-US");
export const formatCount = (value: number) => count.format(value);

/** "4 weeks", "1 week", "11 months": a duration as a person says it. */
export function durationLabel(days: number) {
  if (days > 120) {
    const months = Math.round(days / 30.4);
    return `${count.format(months)} months`;
  }
  const weeks = Math.max(1, Math.ceil(days / 7));
  return `${weeks} ${weeks === 1 ? "week" : "weeks"}`;
}

/** The result in one sentence, for the page and for booking notes. */
export function sampleSizeSummary(
  input: SampleSizeInput,
  result: SampleSizeResult | null,
) {
  if (!result)
    return `A ${input.rate}% conversion rate can't rise by ${input.lift}%: pick a smaller lift.`;
  const versions =
    input.variants === 2
      ? "Each version"
      : `Each of ${input.variants} versions`;
  return `${versions} needs ${count.format(result.perVariant)} visitors to spot a ${input.lift}% lift on a ${input.rate}% conversion rate. At ${count.format(input.daily)} visitors a day that's ${count.format(result.days)} ${result.days === 1 ? "day" : "days"}, so run it for ${durationLabel(result.days)}.`;
}
