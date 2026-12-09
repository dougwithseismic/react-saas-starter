/*
 * The pricing section, measured from the reference's pricing page: three
 * plan cards 20px apart on 8px corners (mint, near-black, rose by default),
 * each with its name and line, the price in the heading size beside its
 * unit, a dashed rule, a full-width button (orange on the dark card, dark on
 * the pastel ones) and a list of square-dotted lines. Under them a sky card
 * with a centred heading and one wide dark button. Cards slide in 0.2s
 * apart. One column below 992, where a card's price moves up under its
 * name, so a phone's first screen shows one. Under a page hero the section
 * drops its top padding, which would leave an empty band under the hero's
 * own (pages.css). One plan can be highlighted with a label
 * ("Most popular"): its card turns near-black and carries the label. The
 * pricing-layout experiment template turns it on.
 *
 * A card names its billing plan ("plan": "team", or matched by its name when
 * it has none). Its price, unit, seat and project lines and trial line are
 * then filled in from billing.ts as it renders (pricingBindings), so the page
 * always says what billing charges; the editor shows them as set by billing.
 * A plan that can be given (PRD 121) gets a "Give it as a gift" link under
 * its button once gifts are on sale. When a card's plan is sold yearly too
 * (PRD 125), a Monthly and Yearly switch sits above the cards; on Yearly,
 * those cards show the yearly price and what it saves.
 *
 * A paid plan's button that goes to sign-up goes on to the plan in Billing
 * instead, at the period the card shows: through sign-up when signed out
 * or in the read-only demo account, straight there when signed in. Billing
 * opens its checkout, or says why it can't (billing/plan-checkout.ts).
 * Anything else keeps the card's link.
 */
import {
  type BillingInterval,
  plans as billingPlans,
  currencySymbol,
  isReadOnly,
  type PaidPlanId,
  paidPlanIdSchema,
  planCurrency,
  planIds,
  planLineHref,
  planYearlySaving,
  pricingBindings,
  pricingCardPlan,
  pricingYearlyPlans,
  savingLabel,
} from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { sessionOptions } from "../../../auth/queries";
import {
  goesToSignUp,
  markCheckout,
  planCheckoutPath,
} from "../../../billing/plan-checkout";
import { billingPlansOptions } from "../../../billing/queries";
import { giftOffersOptions } from "../../../gifts/queries";
import { type Tone, toneField, toneOf } from "../../kit/brand";
import {
  type ButtonVariant,
  ELink,
  EText,
  Reveal,
  SiteLink,
  useEditing,
} from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { PeriodSwitch } from "../../kit/period";
import { defineBlock } from "../../kit/ui";
import { signUpHref } from "../../paywall/actions";
import { cx, Section, WRAP } from "./shared";

type Link = { label?: string; href?: string };
export type PricingPlansProps = {
  // The earlier design's heading and pills; kept so saved pages still open.
  kicker?: string;
  title?: string;
  period?: string;
  pill?: string;
  chip?: string;
  plans?: {
    /** The billing plan the card shows: a plan id, "none", or unset to match by name. */
    plan?: string;
    name?: string;
    text?: string;
    price?: string;
    unit?: string;
    /** The card's colour; by position when unset. */
    tone?: string;
    cta?: Link;
    /** "off": struck through, for something the plan leaves out. */
    features?: { text?: string; off?: boolean }[];
  }[];
  /** The highlighted plan, counted from 1; 0 or unset highlights none. */
  featured?: number;
  featuredLabel?: string;
  /** The sky card's heading under the plans. */
  ctaTitle?: string;
  /** A line under that heading. */
  text?: string;
  primary?: Link;
  secondary?: Link;
};

// The reference's order: mint, near-black, rose (then sky for a fourth).
const byPosition: Tone[] = ["mint", "dark", "rose", "sky"];
// With a highlighted plan the others stay pastel.
const pastels: Tone[] = ["mint", "rose", "sky", "lemon"];

function cardTone(
  tone: string | undefined,
  index: number,
  featured: number,
): Tone {
  if (tone) return toneOf(tone, "mint");
  if (featured > 0)
    return featured === index + 1 ? "dark" : (pastels[index] ?? "mint");
  return byPosition[index] ?? "mint";
}

/** "Give it as a gift", for a plan on sale as one; not in the editor. */
function GiftLink({ plan }: { plan: string | null }) {
  const editing = useEditing();
  const offers = useQuery({ ...giftOffersOptions, enabled: !editing });
  if (editing || !plan || !offers.data?.enabled) return null;
  if (!offers.data.plans.some((offer) => offer.plan === plan)) return null;
  return (
    <SiteLink href={`/gift?plan=${plan}`} className="pricing-gift-link t-body">
      Give it as a gift
    </SiteLink>
  );
}

/**
 * A paid plan's button, on to its checkout at the period shown. A link, so
 * it works before the page's code has loaded: signed out (or not known
 * yet), or in the read-only demo account, it signs up first; signed in it
 * goes straight to Billing. A click marks the checkout as this tab's, so
 * Billing opens it by itself (plan-checkout.ts). Clicked before the session
 * is known, it asks first, as a paywall's plan does.
 */
function CheckoutButton({
  path,
  variant,
  plan,
  interval,
}: {
  path: string;
  variant: ButtonVariant;
  plan: PaidPlanId;
  interval: BillingInterval;
}) {
  const session = useQuery(sessionOptions);
  const client = useQueryClient();
  const router = useRouter();
  const to = planCheckoutPath(plan, interval);
  const signUp = signUpHref(to);
  const where = (user: { role?: string | null } | null | undefined) =>
    user && !isReadOnly(user.role) ? to : signUp;
  return (
    <ELink
      path={path}
      variant={variant}
      className="pages-block-btn"
      href={where(session.data?.user)}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        markCheckout(plan, interval);
        if (!session.isPending) return;
        event.preventDefault();
        void client
          .ensureQueryData(sessionOptions)
          .catch(() => null)
          .then((known) => router.navigate({ href: where(known?.user) }));
      }}
    />
  );
}

function PricingPlansView({
  plans = [],
  featured = 0,
  ctaTitle,
  primary,
}: PricingPlansProps) {
  const enabled = useEditing();
  const [period, setPeriod] = useState<BillingInterval>("month");
  // Yearly is only chosen through the switch, which shows only when a
  // card's plan is sold yearly: by its label and by checkout.
  const sold = useQuery(billingPlansOptions).data?.yearly ?? [];
  const yearlyPlans = pricingYearlyPlans({ plans }, sold);
  // The period a plan's button buys: yearly where it's sold yearly.
  const periodOf = (plan: PaidPlanId): BillingInterval =>
    period === "year" && yearlyPlans.includes(plan) ? "year" : "month";
  /** The plan a paid card's sign-up button goes to in Billing instead. */
  const checkoutOf = (
    id: string | null,
    href: string | undefined,
  ): PaidPlanId | null => {
    const paid = paidPlanIdSchema.safeParse(id).data;
    return enabled || !paid || !goesToSignUp(href) ? null : paid;
  };
  const bound = pricingBindings(
    { plans },
    period === "year" ? yearlyPlans : [],
  );
  const showCta = enabled || Boolean(ctaTitle) || Boolean(primary?.label);
  return (
    <Section className="pages-price bg-white pt-(--pages-price-top) pb-(--section-gap)">
      <div className={WRAP}>
        {yearlyPlans.length > 0 && (
          <PeriodSwitch
            value={period}
            onChange={setPeriod}
            className="pages-price-period"
          />
        )}
        <div className="grid grid-cols-3 gap-5 @max-[992px]/page:grid-cols-1">
          {plans.map((plan, i) => {
            const tone = cardTone(plan.tone, i, featured);
            const dark = tone === "dark";
            const id = pricingCardPlan(plan);
            const checkout = checkoutOf(id, plan.cta?.href);
            const saving =
              period === "year" && id && yearlyPlans.includes(id)
                ? planYearlySaving(billingPlans[id])
                : null;
            return (
              <Reveal
                // biome-ignore lint/suspicious/noArrayIndexKey: plans have no ids
                key={i}
                delay={(i % 3) * 0.2}
                className="flex"
              >
                <div
                  data-tone={tone}
                  data-featured={featured === i + 1 || undefined}
                  className="pages-price-card"
                >
                  <div className="pages-price-top pages-price-head">
                    <div className="pages-price-intro">
                      <div className="flex items-start justify-between gap-3">
                        <EText
                          path={`plans.${i}.name`}
                          as="h3"
                          className="t-h4"
                          style={{
                            color: dark ? "var(--off-white)" : "var(--neutral)",
                          }}
                        />
                        {featured === i + 1 && (
                          <EText
                            path="featuredLabel"
                            className="t-tag mt-2 flex-none rounded-[4px] bg-(--primary) px-2 py-1 text-(--off-white)"
                          />
                        )}
                      </div>
                      <EText
                        path={`plans.${i}.text`}
                        as="p"
                        multiline
                        className="t-body"
                        style={{
                          color: dark
                            ? "var(--light-text)"
                            : "var(--dark-text)",
                        }}
                      />
                    </div>
                    <p className="pages-price-line flex flex-wrap items-end gap-1">
                      <EText
                        path={`plans.${i}.price`}
                        bound={bound[`plans.${i}.price`]}
                        className="t-h2 pages-price-amount"
                        style={{
                          color: dark ? "var(--off-white)" : "var(--neutral)",
                        }}
                      />
                      <EText
                        path={`plans.${i}.unit`}
                        bound={bound[`plans.${i}.unit`]}
                        className="t-body pages-price-unit"
                        style={{
                          color: dark
                            ? "var(--light-text)"
                            : "var(--dark-text)",
                        }}
                      />
                      {saving !== null && (
                        <span
                          className="t-tag pages-price-saving"
                          style={{
                            color: dark ? "var(--off-white)" : "var(--neutral)",
                          }}
                        >
                          {savingLabel(saving)}
                        </span>
                      )}
                    </p>
                  </div>
                  <div
                    aria-hidden="true"
                    className="pages-price-rule"
                    style={{
                      borderColor: dark
                        ? "var(--light-text)"
                        : "var(--neutral)",
                    }}
                  />
                  <div className="pages-price-top">
                    {checkout ? (
                      <CheckoutButton
                        path={`plans.${i}.cta`}
                        variant={dark ? "accent" : "dark"}
                        plan={checkout}
                        interval={periodOf(checkout)}
                      />
                    ) : (
                      <ELink
                        path={`plans.${i}.cta`}
                        variant={dark ? "accent" : "dark"}
                        className="pages-block-btn"
                      />
                    )}
                    <GiftLink plan={id} />
                    <ul
                      className="flex flex-col gap-2"
                      style={{
                        color: dark ? "var(--light-text)" : "var(--dark-text)",
                      }}
                    >
                      {(plan.features ?? []).map((feature, j) => {
                        const path = `plans.${i}.features.${j}.text`;
                        // A line billing says no longer applies (a trial on a
                        // plan without one) isn't shown.
                        if (bound[path] === "") return null;
                        // A line naming a feature links to it (PRD 91).
                        const href = feature.off
                          ? undefined
                          : planLineHref(bound[path] ?? feature.text);
                        return (
                          <li
                            // biome-ignore lint/suspicious/noArrayIndexKey: features have no ids
                            key={j}
                            className="flex items-start gap-3"
                          >
                            <span
                              aria-hidden="true"
                              className="mt-2 size-2 flex-none rounded-[2px]"
                              style={{
                                background: dark
                                  ? "var(--light-text)"
                                  : "var(--secondary)",
                              }}
                            />
                            {feature.off && (
                              <span className="sr-only">Not included: </span>
                            )}
                            {href ? (
                              <SiteLink
                                href={href}
                                className="pricing-feature-link"
                              >
                                <EText
                                  path={path}
                                  bound={bound[path]}
                                  className="t-body"
                                />
                              </SiteLink>
                            ) : (
                              <EText
                                path={path}
                                bound={bound[path]}
                                className={cx(
                                  "t-body",
                                  feature.off && "line-through",
                                )}
                              />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </Reveal>
            );
          })}
        </div>
        {showCta && (
          <Reveal className="pages-price-cta">
            <div className="pages-price-cta-wrap">
              <EText
                path="ctaTitle"
                as="h3"
                multiline
                className="t-h3"
                style={{ color: "var(--neutral)" }}
              />
              <EText
                path="text"
                as="p"
                multiline
                className="t-body max-w-[560px]"
                style={{ color: "var(--dark-text)" }}
              />
              <div className="flex w-full flex-wrap justify-center gap-2">
                <ELink
                  path="primary"
                  variant="dark"
                  className="pages-block-btn pages-price-cta-btn"
                />
                <ELink
                  path="secondary"
                  variant="outline-dark"
                  className="pages-block-btn pages-price-cta-btn"
                />
              </div>
            </div>
          </Reveal>
        )}
      </div>
    </Section>
  );
}

const fields: Field[] = [
  {
    type: "list",
    key: "plans",
    label: "Plans",
    title: "name",
    fields: [
      {
        type: "choice",
        key: "plan",
        label: "Billing plan",
        options: [
          ["__none", "Match name"],
          ...planIds.map((id): [string, string] => [id, billingPlans[id].name]),
          ["none", "Not linked"],
        ],
      },
      { type: "text", key: "name", label: "Name" },
      { type: "text", key: "text", label: "Description", multiline: true },
      { type: "text", key: "price", label: "Price" },
      { type: "text", key: "unit", label: "Per" },
      toneField(),
      { type: "link", key: "cta", label: "Button" },
      {
        type: "list",
        key: "features",
        label: "Included",
        title: "text",
        fields: [
          { type: "text", key: "text", label: "Text" },
          {
            type: "toggle",
            key: "off",
            label: "Not included (struck through)",
          },
        ],
        make: () => ({ text: "Something included" }),
        max: 8,
      },
    ],
    make: () => ({
      name: "New plan",
      text: "Who this plan is for.",
      price: `${currencySymbol(planCurrency)}0`,
      unit: "/month",
      cta: { label: "Get started", href: "/sign-up" },
      features: [{ text: "Something included" }],
    }),
    max: 4,
  },
  {
    type: "number",
    key: "featured",
    label: "Highlighted plan (0 for none)",
    min: 0,
    max: 4,
  },
  { type: "text", key: "featuredLabel", label: "Highlight label" },
  { type: "text", key: "ctaTitle", label: "Card heading", multiline: true },
  { type: "text", key: "text", label: "Card text", multiline: true },
  { type: "link", key: "primary", label: "Card button" },
  { type: "link", key: "secondary", label: "Second card button" },
];

export const PricingPlans = defineBlock(PricingPlansView, {
  label: "Pricing plans",
  fields,
  bound: pricingBindings,
});
