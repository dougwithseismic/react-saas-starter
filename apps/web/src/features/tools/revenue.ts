/*
 * The SaaS revenue calculator: monthly visitors convert into paying
 * customers at one price, a share of customers cancel each month, and the
 * rest carry over. It projects twelve months of MRR, the ceiling churn levels
 * it off at, and which lever moves month twelve the most. Pure: the result is
 * a function of the URL's inputs.
 */
import { z } from "zod";
import { numberParam } from "./params";

export const revenueLimits = {
  price: { min: 1, max: 2_000, step: 1 },
  visitors: { min: 100, max: 1_000_000, step: 100 },
  conversion: { min: 0.1, max: 20, step: 0.1 },
  churn: { min: 0, max: 30, step: 0.1 },
} as const;

export const revenueDefaults = {
  price: 29,
  visitors: 10_000,
  conversion: 2,
  churn: 5,
} as const;

export const revenueSearch = z.object({
  price: numberParam(revenueLimits.price, revenueDefaults.price),
  visitors: numberParam(revenueLimits.visitors, revenueDefaults.visitors, 0),
  conversion: numberParam(revenueLimits.conversion, revenueDefaults.conversion),
  churn: numberParam(revenueLimits.churn, revenueDefaults.churn),
});
export type RevenueInput = z.output<typeof revenueSearch>;

export type Lever = "price" | "conversion" | "churn";

export type RevenueResult = {
  /** New paying customers a month. */
  newCustomers: number;
  /** Month 1 to 12: customers and MRR at the end of each month. */
  months: { month: number; customers: number; mrr: number }[];
  mrr: number;
  arr: number;
  customers: number;
  /** Revenue collected over the twelve months. */
  firstYear: number;
  /** The MRR churn levels growth off at, or null with no churn. */
  ceiling: number | null;
  /** MRR lost to churn by month twelve. */
  lostToChurn: number;
  /** Each lever improved by a fifth, best first, with the MRR it adds by month twelve. */
  levers: { lever: Lever; to: number; gain: number }[];
};

const horizon = 12;
const improvement = 0.2;

function project(input: RevenueInput) {
  const added = (input.visitors * input.conversion) / 100;
  const kept = 1 - input.churn / 100;
  let customers = 0;
  return Array.from({ length: horizon }, (_, i) => {
    customers = customers * kept + added;
    return { month: i + 1, customers, mrr: customers * input.price };
  });
}

const finalMrr = (input: RevenueInput) => project(input).at(-1)?.mrr ?? 0;
const round = (value: number, digits: number) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

/** The input a lever moves to when improved by a fifth, kept in range. */
function improved(input: RevenueInput, lever: Lever): number {
  if (lever === "price")
    return Math.min(revenueLimits.price.max, Math.round(input.price * 1.2));
  if (lever === "conversion")
    return Math.min(
      revenueLimits.conversion.max,
      round(input.conversion * (1 + improvement), 2),
    );
  return round(input.churn * (1 - improvement), 2);
}

export function computeRevenue(input: RevenueInput): RevenueResult {
  const months = project(input);
  const last = months.at(-1) ?? { customers: 0, mrr: 0 };
  const newCustomers = (input.visitors * input.conversion) / 100;
  const withoutChurn = newCustomers * horizon * input.price;
  const levers = (["price", "conversion", "churn"] as const)
    .map((lever) => {
      const to = improved(input, lever);
      return {
        lever,
        to,
        gain: finalMrr({ ...input, [lever]: to }) - last.mrr,
      };
    })
    .filter((lever) => lever.gain > 0.5)
    .sort((a, b) => b.gain - a.gain);
  return {
    newCustomers,
    months: months.map((month) => ({
      ...month,
      customers: Math.round(month.customers),
    })),
    mrr: last.mrr,
    arr: last.mrr * 12,
    customers: Math.round(last.customers),
    firstYear: months.reduce((sum, month) => sum + month.mrr, 0),
    ceiling:
      input.churn > 0
        ? (newCustomers / (input.churn / 100)) * input.price
        : null,
    lostToChurn: withoutChurn - last.mrr,
    levers,
  };
}

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const cents = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});
const compactMoney = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** "$53,281". */
export const formatMoney = (value: number) => money.format(value);
/** "$53.3K", for axes and tight spots. */
export const formatMoneyShort = (value: number) => {
  if (value > 0 && value < 10) return cents.format(value);
  return value < 10_000 ? money.format(value) : compactMoney.format(value);
};
export const formatWhole = (value: number) => count.format(value);

/** "200 new customers", "1 new customer", "under 1 new customer". */
export function newCustomersLabel(value: number) {
  const rounded = Math.round(value);
  if (rounded < 1) return "under 1 new customer";
  return `${count.format(rounded)} new ${rounded === 1 ? "customer" : "customers"}`;
}

/** The result in one sentence, for the page and for booking notes. */
export function revenueSummary(input: RevenueInput, result: RevenueResult) {
  const churn =
    input.churn > 0 ? `, losing ${input.churn}% a month` : " with no churn";
  return `${newCustomersLabel(result.newCustomers)} a month at ${formatMoney(input.price)}${churn}, gets you to ${formatWhole(result.customers)} customers and ${formatMoney(result.mrr)} MRR after 12 months: ${formatMoney(result.arr)} a year.`;
}
