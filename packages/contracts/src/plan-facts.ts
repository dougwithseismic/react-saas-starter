// Plan facts on site pages. Site pages are stored rows, copied from the site
// template once, so a price written into their props would go stale the day
// billing.ts changes. Pages name plan facts instead, and they are filled in
// from `plans` whenever a page renders (the public page, the server render,
// the editor canvas, structured data and the llms text):
//
// - Text can hold a token: "{plan.team.price}" is "£8 a seat a month".
//   Fields are name, description, price (the label), yearly (the yearly
//   price's label, empty for a plan without one), amount, unit, seats,
//   projects and trialDays; "{plans.count}" is how many plans there are. Anything else in
//   braces is left as typed.
// - A PricingPlans card names its plan ("plan": "team"). Its price, unit,
//   seat and project lines and trial line then come from billing.ts. Cards
//   saved before plan ids existed are matched by name ("Team"), so stored
//   pages follow billing without a data migration; "plan": "none" opts a
//   card out. Its price and unit are the monthly price's, or the yearly
//   one's while the card shows yearly prices and checkout sells its plan
//   yearly (PRD 125).

import {
  type Plan,
  type PlanId,
  planIds,
  plans,
  priceParts,
} from "./billing.js";

const isPlanId = (value: unknown): value is PlanId =>
  typeof value === "string" && (planIds as readonly string[]).includes(value);

export const planFeatureLabels = {
  apiAccess: "API access",
  prioritySupport: "Priority support",
  auditLog: "Audit log",
} as const;

/** A plan's lines on a pricing card, worded from its billing.ts entry. */
export function planLines(plan: Plan) {
  const { seats, projects, features } = plan.entitlements;
  const perSeat = plan.pricing === "perSeat";
  return {
    seats:
      seats === null
        ? perSeat
          ? "Billed per seat"
          : "Unlimited seats"
        : perSeat
          ? `Billed per seat, up to ${seats}`
          : `${seats} ${seats === 1 ? "seat" : "seats"}`,
    projects:
      projects === null ? "Unlimited projects" : `Up to ${projects} projects`,
    features: features.map((feature) => planFeatureLabels[feature]),
    trial: plan.trialDays > 0 ? `${plan.trialDays}-day free trial` : null,
  };
}

const limit = (value: number | null) =>
  value === null ? "unlimited" : String(value);

function planFact(plan: Plan, field: string): string | undefined {
  switch (field) {
    case "name":
      return plan.name;
    case "description":
      return plan.description;
    case "price":
      return plan.price;
    case "yearly":
      return plan.yearlyPrice ?? "";
    case "amount":
      return priceParts(plan).amount;
    case "unit":
      return priceParts(plan).unit;
    case "seats":
      return limit(plan.entitlements.seats);
    case "projects":
      return limit(plan.entitlements.projects);
    case "trialDays":
      return String(plan.trialDays);
    default:
      return undefined;
  }
}

const tokenPattern = /\{plans\.count\}|\{plan\.(\w+)\.(\w+)\}/g;

/** Text with its plan tokens filled in from billing.ts. */
export function resolvePlanTokens(text: string): string {
  if (!text.includes("{plan")) return text;
  return text.replace(tokenPattern, (token, id?: string, field?: string) => {
    if (id === undefined) return String(planIds.length);
    const fact = isPlanId(id) ? planFact(plans[id], field ?? "") : undefined;
    return fact ?? token;
  });
}

/**
 * Stored words as the site renders them: plan tokens filled in, and an
 * Article's Markdown (`markdown`) trimmed first. The renderers and the
 * checks on links (a content editor's, `unsafeContentLink`) all read it, so
 * a token that fills in empty or a trimmed indent can't make a link appear
 * that the stored words didn't hold.
 */
export function shownWords(text: string, { markdown = false } = {}) {
  return resolvePlanTokens(markdown ? text.trim() : text);
}

/** Whether text holds a plan token. */
export const hasPlanTokens = (text: string) =>
  new RegExp(tokenPattern.source).test(text);

/** A PricingPlans card as stored; only the keys billing can fill. */
export type PricingCardInput = {
  plan?: unknown;
  name?: unknown;
  features?: unknown;
};

/**
 * The plan a pricing card shows: its own plan id, else the plan whose name
 * matches the card's (case-insensitive), else none. "none" unlinks it.
 */
export function pricingCardPlan(card: PricingCardInput): PlanId | null {
  if (card.plan === "none") return null;
  if (isPlanId(card.plan)) return card.plan;
  const name = typeof card.name === "string" ? card.name.trim() : "";
  if (!name) return null;
  return (
    planIds.find((id) => plans[id].name.toLowerCase() === name.toLowerCase()) ??
    null
  );
}

/**
 * The plans a PricingPlans block's cards show that are sold yearly too: its
 * Monthly and Yearly switch shows when there's one (PRD 125). `sold` is
 * what checkout sells yearly (GET /api/billing/plans); a yearly label alone
 * isn't enough, since its Stripe price may not be set.
 */
export function pricingYearlyPlans(
  props: { plans?: unknown },
  sold: readonly PlanId[],
): PlanId[] {
  if (!Array.isArray(props.plans)) return [];
  return props.plans.flatMap((card) => {
    const id = pricingCardPlan((card ?? {}) as PricingCardInput);
    return id && plans[id].yearlyPrice !== null && sold.includes(id)
      ? [id]
      : [];
  });
}

// The lines the site template writes for a plan's limits and trial, in any
// version so far, so cards saved before plan ids follow billing too. A line
// worded differently is the admin's own and stays as written.
const lineKinds = {
  seats: /^(\d+ seats?|unlimited seats|billed per seat(, up to \d+)?)$/i,
  projects: /^(up to \d+ projects?|unlimited projects)$/i,
  trial: /^\d+-day free trial$/i,
} as const;

function lineKind(text: unknown) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  for (const [kind, pattern] of Object.entries(lineKinds))
    if (pattern.test(trimmed)) return kind as keyof typeof lineKinds;
  return null;
}

/**
 * What billing.ts fills on a PricingPlans block: prop paths ("plans.2.price")
 * and their live text. An empty string is a line that no longer applies (a
 * trial line on a plan without one); it isn't shown. Prices are monthly,
 * or yearly on the plans in `yearly` (those pricingYearlyPlans gave, while
 * the block shows Yearly).
 */
export function pricingBindings(
  props: { plans?: unknown },
  yearly: readonly PlanId[] = [],
): Record<string, string> {
  const bound: Record<string, string> = {};
  if (!Array.isArray(props.plans)) return bound;
  props.plans.forEach((raw, i) => {
    const card = (raw ?? {}) as PricingCardInput;
    const id = pricingCardPlan(card);
    if (!id) return;
    const plan = plans[id];
    const parts = priceParts(plan, yearly.includes(id) ? "year" : "month");
    const lines = planLines(plan);
    bound[`plans.${i}.price`] = parts.amount;
    bound[`plans.${i}.unit`] = parts.unit;
    if (!Array.isArray(card.features)) return;
    card.features.forEach((feature, j) => {
      const kind = lineKind((feature as { text?: unknown } | null)?.text);
      if (kind) bound[`plans.${i}.features.${j}.text`] = lines[kind] ?? "";
    });
  });
  return bound;
}

type Props = Record<string, unknown>;

function setAt(target: Props, path: string, value: string) {
  const keys = path.split(".");
  let node: unknown = target;
  for (const key of keys.slice(0, -1)) {
    if (!node || typeof node !== "object") return;
    node = (node as Props)[key];
  }
  const last = keys.at(-1);
  if (node && typeof node === "object" && last !== undefined)
    (node as Props)[last] = value;
}

function resolveDeep(value: unknown, depth = 0): unknown {
  if (depth > 10) return value;
  if (typeof value === "string") return resolvePlanTokens(value);
  if (Array.isArray(value)) return value.map((v) => resolveDeep(v, depth + 1));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, resolveDeep(v, depth + 1)]),
    );
  return value;
}

/**
 * A block's props as visitors see them: plan tokens filled in and, on a
 * PricingPlans block, the card fields billing owns. For readers of stored
 * content outside React (structured data, the llms text).
 */
export function livePlanProps(blockName: string, props: Props): Props {
  const live = resolveDeep(props) as Props;
  if (blockName !== "PricingPlans") return live;
  for (const [path, text] of Object.entries(pricingBindings(props)))
    setAt(live, path, text);
  if (Array.isArray(live.plans))
    live.plans = live.plans.map((card) => {
      const features = (card as { features?: unknown })?.features;
      return Array.isArray(features)
        ? {
            ...(card as Props),
            features: features.filter(
              (feature) => (feature as { text?: unknown })?.text !== "",
            ),
          }
        : card;
    });
  return live;
}
