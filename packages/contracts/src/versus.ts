/*
 * The starter against the platforms people use today (PRD 115): what the
 * comparison pages' blocks share with the template that builds them. The
 * ownership grid's topics, and the cost chart's maths: what a platform
 * costs a month at a revenue, and the yearly difference said in words.
 * Read by the published page, so it holds no copy beyond the topic names.
 */

/** What you rent on their platform and own here, one row each (OwnVsRent). */
export const ownTopics = [
  "code",
  "members",
  "payments",
  "domain",
  "roadmap",
  "design",
  "leaving",
] as const;
export type OwnTopic = (typeof ownTopics)[number];

export const ownTopicLabels: Record<OwnTopic, string> = {
  code: "The code",
  members: "Members and their data",
  payments: "Payments",
  domain: "Domain and sending reputation",
  roadmap: "The roadmap",
  design: "The design",
  leaving: "Leaving",
};

export const isOwnTopic = (value: unknown): value is OwnTopic =>
  (ownTopics as readonly unknown[]).includes(value);

/** One platform's published prices, as the cost chart takes them (CostCurve). */
export type CostPlatform = {
  name?: string;
  /** The plan the figures are for, like "Basic, billed yearly". */
  plan?: string;
  /** The plan's price a month. */
  monthly?: number;
  /** The platform's cut and card fees, in percent of revenue. */
  percent?: number;
  /** A fee per order, like a card's 30¢. */
  perOrder?: number;
  note?: string;
  /** This is us: the row the chart highlights and measures the others from. */
  us?: boolean;
};

const amount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;

/**
 * A platform's cost a month at `revenue` a month in sales: its plan price,
 * plus its percentage of the revenue, plus its per-order fee on every order
 * (revenue ÷ the average order).
 */
export function platformCost(
  platform: CostPlatform,
  revenue: number,
  averageOrder: number,
): number {
  const sales = amount(revenue);
  const average = amount(averageOrder);
  const orders = average ? sales / average : 0;
  return (
    amount(platform.monthly) +
    (sales * amount(platform.percent)) / 100 +
    orders * amount(platform.perOrder)
  );
}

export type CostRow = { index: number; platform: CostPlatform; cost: number };

/**
 * Every platform's cost at `revenue`, cheapest first (ties keep their
 * order). Each is rounded to a whole unit once, here, as its bar shows it,
 * so the yearly difference in words is the bars' difference.
 */
export function costRows(
  platforms: CostPlatform[],
  revenue: number,
  averageOrder: number,
): CostRow[] {
  return platforms
    .map((platform, index) => ({
      index,
      platform,
      cost: Math.round(platformCost(platform, revenue, averageOrder)),
    }))
    .sort((a, b) => a.cost - b.cost || a.index - b.index);
}

/** The currency code to format in: three letters, else US dollars. */
export const currencyOf = (value: unknown) =>
  typeof value === "string" && /^[A-Z]{3}$/.test(value.trim())
    ? value.trim()
    : "USD";

/**
 * An amount as money, in US English so the server and every browser write
 * it alike: whole units, or cents when it has them and `cents` is on.
 */
export function formatMoney(value: number, currency = "USD", cents = false) {
  const fraction = cents && Math.round(value * 100) % 100 !== 0 ? 2 : 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currencyOf(currency),
      minimumFractionDigits: fraction,
      maximumFractionDigits: fraction,
    }).format(value);
  } catch {
    return `${currencyOf(currency)} ${value.toFixed(fraction)}`;
  }
}

/** "3.6%": a percentage with at most two decimals. */
export const formatPercent = (value: number) =>
  `${Number(amount(value).toFixed(2))}%`;

/**
 * The yearly difference between our cost and the others' at `revenue`, in
 * a sentence: against the one other platform, or against the dearest and
 * the cheapest of several. Empty without us or without another platform.
 */
export function yearlyDifference({
  platforms,
  revenue,
  averageOrder,
  currency = "USD",
}: {
  platforms: CostPlatform[];
  revenue: number;
  averageOrder: number;
  currency?: string;
}): string {
  const rows = costRows(platforms, revenue, averageOrder);
  const ours = rows.find((row) => row.platform.us);
  const others = rows.filter((row) => !row.platform.us);
  const cheapest = others[0];
  const dearest = others[others.length - 1];
  if (!ours || !cheapest || !dearest) return "";
  const money = (value: number) => formatMoney(value, currency);
  const at = `At ${money(amount(revenue))} a month in sales`;
  const name = (row: CostRow) => row.platform.name?.trim() || "the other";
  /** "$1,476 a year less here than on Kajabi" */
  const versus = (row: CostRow, here: boolean) => {
    // The bars' costs, whole already: twelve times their difference.
    const yearly = (row.cost - ours.cost) * 12;
    if (yearly === 0)
      return `the same${here ? " here" : ""} as on ${name(row)}`;
    return `${money(Math.abs(yearly))}${here ? " a year" : ""} ${yearly > 0 ? "less" : "more"}${here ? " here" : ""} than on ${name(row)}`;
  };
  if (cheapest === dearest || cheapest.cost === dearest.cost)
    return `${at}, you'd pay ${versus(dearest, true)}.`;
  return `${at}, you'd pay ${versus(dearest, true)}, the dearest, and ${versus(cheapest, false)}, the cheapest of the others.`;
}
