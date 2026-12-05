import assert from "node:assert/strict";
import test from "node:test";
import {
  currencySymbol,
  livePlanProps,
  pageText,
  planCurrency,
  planIds,
  planLines,
  plans,
  pricingBindings,
  pricingCardPlan,
  pricingYearlyPlans,
  resolvePlanTokens,
  siteTemplate,
  templateContent,
  textFields,
} from "@repo/contracts";

test("plan tokens fill in from billing.ts and leave anything else as typed", () => {
  assert.equal(
    resolvePlanTokens(
      "Team is {plan.team.price} ({plan.team.amount}{plan.team.unit}) for up to {plan.team.seats} seats, {plan.team.projects} projects.",
    ),
    "Team is £8 a seat a month (£8/seat/month) for up to 100 seats, unlimited projects.",
  );
  assert.equal(
    resolvePlanTokens(
      "{plans.count} plans; {plan.pro.name} has a {plan.pro.trialDays}-day trial",
    ),
    "3 plans; Pro has a 14-day trial",
  );
  // Unknown plans and fields, and other braces, stay as they are.
  assert.equal(
    resolvePlanTokens("{plan.gold.price} {plan.team.colour} {brand}"),
    "{plan.gold.price} {plan.team.colour} {brand}",
  );
});

test("a pricing card follows its plan id, or the plan its name matches", () => {
  assert.equal(pricingCardPlan({ plan: "pro", name: "Starter" }), "pro");
  assert.equal(pricingCardPlan({ name: " team " }), "team");
  assert.equal(pricingCardPlan({ name: "TEAM" }), "team");
  assert.equal(pricingCardPlan({ name: "Enterprise" }), null);
  assert.equal(pricingCardPlan({ plan: "none", name: "Team" }), null);
});

// The Team card as a page installed before per-seat billing (PRD 63) saved it.
const storedTeam = {
  name: "Team",
  text: "For growing teams that need more control.",
  price: "$49",
  unit: "/month",
  features: [
    { text: "25 seats" },
    { text: "Unlimited projects" },
    { text: "Priority support" },
    { text: "14-day free trial" },
    { text: "Our own line" },
  ],
};

test("a stored card without a plan id shows billing.ts's price and limits", () => {
  assert.deepEqual(pricingBindings({ plans: [storedTeam] }), {
    "plans.0.price": "£8",
    "plans.0.unit": "/seat/month",
    "plans.0.features.0.text": "Billed per seat, up to 100",
    "plans.0.features.1.text": "Unlimited projects",
    "plans.0.features.3.text": "14-day free trial",
  });
  const live = livePlanProps("PricingPlans", { plans: [storedTeam] }) as {
    plans: (typeof storedTeam)[];
  };
  assert.equal(live.plans[0]?.price, "£8");
  assert.equal(live.plans[0]?.unit, "/seat/month");
  assert.deepEqual(
    live.plans[0]?.features.map((feature) => feature.text),
    [
      "Billed per seat, up to 100",
      "Unlimited projects",
      "Priority support",
      "14-day free trial",
      "Our own line",
    ],
  );
  // The stored props are left as they are.
  assert.equal(storedTeam.price, "$49");
  // An unlinked card keeps everything it says.
  assert.deepEqual(
    pricingBindings({ plans: [{ ...storedTeam, plan: "none" }] }),
    {},
  );
});

test("a plan without a trial drops a stored trial line", () => {
  assert.equal(planLines({ ...plans.pro, trialDays: 0 }).trial, null);
  assert.deepEqual(
    pricingBindings({
      plans: [{ name: "Free", features: [{ text: "14-day free trial" }] }],
    })["plans.0.features.0.text"],
    "",
  );
  const live = livePlanProps("PricingPlans", {
    plans: [{ name: "Free", features: [{ text: "14-day free trial" }] }],
  }) as { plans: { features: unknown[] }[] };
  assert.deepEqual(live.plans[0]?.features, []);
});

const template = (slug: string) => {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  assert.ok(page, slug);
  return templateContent(page) as Record<
    string,
    { type: { resolvedName: string }; props: Record<string, unknown> }
  >;
};

test("the template's pricing cards name their plans and agree with billing.ts", () => {
  const pricing = Object.values(template("pricing")).find(
    (node) => node.type.resolvedName === "PricingPlans",
  );
  const cards = pricing?.props.plans as { plan: string }[];
  assert.deepEqual(
    cards.map((card) => card.plan),
    ["free", "pro", "team"],
  );
  const live = livePlanProps("PricingPlans", pricing?.props ?? {});
  assert.deepEqual(live.plans, pricing?.props.plans);
});

test("template text names plan facts as tokens, filled in for readers", () => {
  // The questions row lives on the pricing page (and features and partners).
  const pricing = template("pricing");
  const faq = Object.values(pricing).find(
    (node) => node.type.resolvedName === "FaqList",
  );
  const items = (faq?.props.items ?? []) as { answer: string }[];
  const answer = items[1]?.answer;
  assert.equal(
    answer,
    "Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file.",
  );
  const text = pageText(pricing as never);
  assert.match(
    text,
    /Free at £0, Pro at £15 a month and Team at £8 a seat a month, as an example\./,
  );
  assert.doesNotMatch(text, /\{plans?\./);
  // Translators get the token itself, to keep.
  assert.ok(
    textFields(pricing as never).some((field) =>
      field.text.includes("{plan.team.price}"),
    ),
  );
});

test("every plan's price is written in the plans' currency", () => {
  // Admin → Store's settings compare the shop's currency with this one, so
  // a label in another currency would say the site shows one when it doesn't.
  for (const id of planIds)
    assert.ok(
      plans[id].price.startsWith(currencySymbol(planCurrency)),
      `${id}: ${plans[id].price} isn't in ${planCurrency}`,
    );
});

test("a pricing card shows its plan's yearly price on Yearly, where it has one", () => {
  const cards = [
    { plan: "free" },
    { plan: "pro" },
    { name: "Team" },
    { plan: "none" },
  ];
  const sold = ["pro", "team"] as const;
  assert.deepEqual(pricingYearlyPlans({ plans: cards }, sold), ["pro", "team"]);
  assert.deepEqual(pricingYearlyPlans({ plans: [{ plan: "free" }] }, sold), []);
  // A yearly label isn't enough: checkout has to sell the plan yearly.
  assert.deepEqual(pricingYearlyPlans({ plans: cards }, []), []);
  assert.deepEqual(pricingYearlyPlans({ plans: cards }, ["team"]), ["team"]);
  assert.equal(
    pricingBindings({ plans: cards }, ["team"])["plans.1.unit"],
    "/month",
  );
  const yearly = pricingBindings({ plans: cards }, sold);
  assert.equal(yearly["plans.0.price"], "£0");
  assert.equal(yearly["plans.0.unit"], "/month");
  assert.equal(yearly["plans.1.price"], "£150");
  assert.equal(yearly["plans.1.unit"], "/year");
  assert.equal(yearly["plans.2.price"], "£80");
  assert.equal(yearly["plans.2.unit"], "/seat/year");
  assert.equal(yearly["plans.3.price"], undefined);
  // Monthly unless asked.
  assert.equal(pricingBindings({ plans: cards })["plans.1.unit"], "/month");
});
