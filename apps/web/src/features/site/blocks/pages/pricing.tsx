/*
 * The pricing section, measured from the reference: a filling heading with
 * its label on the left, a row of two pills, three plan cards in a grey frame
 * (their button turns lime and its arrow turns as the card is hovered) and a
 * closing line with two buttons. The reference's pills switch monthly and
 * yearly prices; plans here are billed monthly only, so the pills state the
 * billing period and the trial instead of switching anything. One plan can
 * be highlighted with a label ("Most popular"): its card is outlined and its
 * button stays lime. The pricing-layout experiment template turns it on.
 *
 * A card names its billing plan ("plan": "team", or matched by its name when
 * it has none). Its price, unit, seat and project lines and trial line are
 * then filled in from billing.ts as it renders (pricingBindings), so the page
 * always says what billing charges; the editor shows them as set by billing.
 */
import {
  plans as billingPlans,
  planIds,
  pricingBindings,
} from "@repo/contracts";
import { ELink, EText, Line, Reveal } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { defineBlock } from "../../kit/ui";
import { cx, FillHead, Frame, PAD_Y, Section, WRAP } from "./shared";

type Link = { label?: string; href?: string };
export type PricingPlansProps = {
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
    cta?: Link;
    features?: { text?: string }[];
  }[];
  /** The highlighted plan, counted from 1; 0 or unset highlights none. */
  featured?: number;
  featuredLabel?: string;
  text?: string;
  primary?: Link;
  secondary?: Link;
};

function PricingPlansView({ plans = [], featured = 0 }: PricingPlansProps) {
  const odd = plans.length % 2 === 1;
  const bound = pricingBindings({ plans });
  return (
    <Section className={cx("bg-white", PAD_Y)}>
      <div className={WRAP}>
        <FillHead layout="split" />
        <div className="mt-12 grid grid-cols-[minmax(0,581fr)_minmax(0,779fr)] @max-[1280px]/page:flex @max-[810px]/page:mt-10 @max-[810px]/page:justify-center">
          <Reveal className="col-start-2 flex items-center gap-2">
            <EText
              path="period"
              className="t-sm flex h-[42px] items-center rounded-[85px] px-6"
              style={{ background: "var(--ink-2)", color: "#ffffff" }}
            />
            <span
              className="flex h-[42px] items-center gap-3 rounded-[85px] border bg-white pr-2 pl-6 @max-[810px]/page:gap-2"
              style={{ color: "var(--ink-2)", borderColor: "var(--line)" }}
            >
              <EText path="pill" className="t-sm" />
              <EText
                path="chip"
                className="t-tag rounded-[85px] px-2 py-1.5 @max-[810px]/page:py-[5px]"
                style={{ background: "var(--lime)", color: "var(--ink)" }}
              />
            </span>
          </Reveal>
        </div>
        <Reveal className="mt-8 @max-[810px]/page:mt-4">
          <Frame>
            <div className="grid grid-cols-3 gap-[2px] @max-[1280px]/page:grid-cols-2 @max-[810px]/page:grid-cols-1">
              {plans.map((plan, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: plans have no ids
                  key={i}
                  data-featured={featured === i + 1 || undefined}
                  className={cx(
                    "pages-price-card relative flex min-h-[594px] flex-col rounded-[2px] bg-white p-8 @max-[1280px]/page:min-h-[574px] @max-[810px]/page:min-h-[552px]",
                    odd &&
                      i === plans.length - 1 &&
                      "@max-[1280px]/page:col-span-2 @max-[810px]/page:col-span-1",
                  )}
                >
                  {featured === i + 1 && (
                    <EText
                      path="featuredLabel"
                      className="t-tag absolute top-8 right-8 rounded-[85px] px-2 py-1.5"
                      style={{ background: "var(--lime)", color: "var(--ink)" }}
                    />
                  )}
                  <EText path={`plans.${i}.name`} as="h3" className="t-h4" />
                  <EText
                    path={`plans.${i}.text`}
                    as="p"
                    multiline
                    className="t-body mt-3 min-h-[83px] max-w-[320px]"
                    style={{ color: "var(--muted)" }}
                  />
                  <p className="mt-4 flex items-baseline gap-2">
                    <EText
                      path={`plans.${i}.price`}
                      bound={bound[`plans.${i}.price`]}
                      className="t-h1"
                      style={{ lineHeight: 1.1 }}
                    />
                    <EText
                      path={`plans.${i}.unit`}
                      bound={bound[`plans.${i}.unit`]}
                      className="t-body"
                      style={{ color: "var(--deep)" }}
                    />
                  </p>
                  <ELink
                    path={`plans.${i}.cta`}
                    variant="dark"
                    className="pages-btn-full pages-btn-phone mt-[17px]"
                  />
                  <ul className="mt-[43px] flex flex-col">
                    {(plan.features ?? []).map((_, j) => {
                      const path = `plans.${i}.features.${j}.text`;
                      // A line billing says no longer applies (a trial on a
                      // plan without one) isn't shown.
                      if (bound[path] === "") return null;
                      return (
                        // biome-ignore lint/suspicious/noArrayIndexKey: features have no ids
                        <li key={j} className="flex flex-col">
                          {j > 0 && (
                            <Line className="-mx-[19px] mt-3 mb-[14px]" />
                          )}
                          <span className="flex items-center gap-3">
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 16 16"
                              width={16}
                              height={16}
                              className="flex-none"
                              style={{ color: "var(--deep)" }}
                            >
                              <path
                                d="M3 8.5l3.2 3L13 4.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                            <EText
                              path={path}
                              bound={bound[path]}
                              className="t-body"
                              style={{ color: "var(--muted)" }}
                            />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </Frame>
        </Reveal>
        <Reveal className="mx-auto mt-10 flex max-w-[640px] flex-col items-center gap-6 text-center @max-[810px]/page:mt-5 @max-[810px]/page:gap-4">
          <EText
            path="text"
            as="p"
            multiline
            className="t-lg @max-[810px]/page:text-[16px]"
            style={{ color: "var(--muted)" }}
          />
          <div className="flex flex-wrap justify-center gap-[15px] @max-[810px]/page:flex-col @max-[810px]/page:items-center @max-[810px]/page:gap-3">
            <ELink path="primary" variant="dark" className="pages-btn-phone" />
            <ELink
              path="secondary"
              variant="outline-dark"
              arrow={false}
              className="pages-btn-phone"
            />
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

const fields: Field[] = [
  { type: "text", key: "kicker", label: "Label" },
  { type: "text", key: "title", label: "Heading", multiline: true },
  { type: "text", key: "period", label: "Dark pill" },
  { type: "text", key: "pill", label: "White pill" },
  { type: "text", key: "chip", label: "Pill badge" },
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
      { type: "link", key: "cta", label: "Button" },
      {
        type: "list",
        key: "features",
        label: "Included",
        title: "text",
        fields: [{ type: "text", key: "text", label: "Text" }],
        make: () => ({ text: "Something included" }),
        max: 8,
      },
    ],
    make: () => ({
      name: "New plan",
      text: "Who this plan is for.",
      price: "$0",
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
  { type: "text", key: "text", label: "Text below", multiline: true },
  { type: "link", key: "primary", label: "Main button" },
  { type: "link", key: "secondary", label: "Second button" },
];

export const PricingPlans = defineBlock(PricingPlansView, {
  label: "Pricing plans",
  fields,
  bound: pricingBindings,
});
