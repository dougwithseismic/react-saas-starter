/*
 * The affiliate program section for the partners page, in the reference's
 * how-it-works language: a centred heading with a line under it, four
 * pastel cards drawn from the program's live terms (rate, how long it lasts,
 * the cookie and payouts), the steps to join on grey cards with a numbered
 * dark tile, and a dark call-to-action card with the button to apply. The
 * numbers aren't editable text: they come from the default group's terms,
 * the same ones the server pays on, so the page can't promise a rate the
 * program doesn't pay. Until they load, the program's built-in terms show.
 */
import { affiliateTerms } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { programOptions } from "../../../affiliates/queries";
import { SectionHead } from "../../kit/brand";
import { ELink, EText, Reveal, useEditing } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { defineBlock } from "../../kit/ui";
import { cx, PAD_Y, Section, WRAP } from "./shared";

type Link = { label?: string; href?: string };
export type AffiliateProgramProps = {
  /** Earlier layouts' label over the heading; no longer shown. */
  kicker?: string;
  title?: string;
  /** The line under the heading. */
  intro?: string;
  steps?: { title?: string; text?: string }[];
  text?: string;
  primary?: Link;
};

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: amount % 100 === 0 ? 0 : 2,
  }).format(amount / 100);

// The terms as four short facts.
export function programFacts(terms = affiliateTerms) {
  const minimum = Object.entries(terms.payoutMinimums).find(
    ([, amount]) => amount > 0,
  );
  return [
    {
      value: `${terms.commissionPercent}%`,
      label: "of every payment a customer you refer makes, after tax",
    },
    {
      value:
        terms.commissionMonths === null
          ? "For life"
          : `${terms.commissionMonths} months`,
      label:
        terms.commissionMonths === null
          ? "for as long as each customer keeps paying"
          : "of commission from each customer's first payment",
    },
    {
      value: `${terms.cookieDays} days`,
      label: "for a visitor to sign up after following your link",
    },
    {
      value: "Monthly",
      label: minimum
        ? `payouts by bank transfer, PayPal or Wise, from ${money(minimum[1], minimum[0])}`
        : "payouts by bank transfer, PayPal or Wise",
    },
  ];
}

// The default group's caps (PRD 138) as one line under the facts; null when
// it has none, so the page only mentions a cap the program has.
export function programCaps(terms = affiliateTerms) {
  const caps = terms.caps;
  if (!caps) return null;
  const parts = [
    caps.perCustomer !== null &&
      `${money(caps.perCustomer, caps.currency)} from each customer you refer`,
    caps.perMonth !== null &&
      `${money(caps.perMonth, caps.currency)} in a calendar month`,
  ].filter(Boolean);
  return parts.length
    ? `Commission is capped at ${parts.join(" and ")}.`
    : null;
}

/** The timeline cards' fills, in the reference's order. */
const pastels = ["var(--sky)", "var(--mint)", "var(--rose)", "var(--lemon)"];

function AffiliateProgramView({
  steps = [],
  text,
  primary,
}: AffiliateProgramProps) {
  const enabled = useEditing();
  const program = useQuery({ ...programOptions({}), staleTime: 300_000 });
  const terms = program.data?.terms ?? affiliateTerms;
  const caps = programCaps(terms);
  return (
    <Section className={cx("bg-white", PAD_Y)}>
      <div className={WRAP}>
        <SectionHead title="title" text="intro" />
        <dl className="grid grid-cols-(--info-cols-4) gap-5">
          {programFacts(terms).map((fact, i) => (
            <Reveal
              key={fact.value}
              delay={Math.min(i, 3) * 0.2}
              className="flex min-h-[240px] flex-col justify-between gap-6 rounded-[4px] p-(--info-card-pad) @max-[810px]/page:min-h-0"
              style={{ background: pastels[i % 4], color: "var(--neutral)" }}
            >
              <dt className="t-h3">{fact.value}</dt>
              <dd className="t-body" style={{ color: "var(--dark-text)" }}>
                {fact.label}
              </dd>
            </Reveal>
          ))}
        </dl>
        {caps && (
          <p className="t-body mt-5" style={{ color: "var(--dark-text)" }}>
            {caps}
          </p>
        )}
        {steps.length > 0 && (
          <ol className="mt-5 grid grid-cols-(--info-cols-3) gap-5">
            {steps.map((_, i) => (
              <Reveal
                as="li"
                // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
                key={i}
                delay={Math.min(i, 3) * 0.2}
                className="flex flex-col items-start gap-6 rounded-[4px] bg-(--card) p-(--info-card-pad)"
                style={{ color: "var(--neutral)" }}
              >
                <span className="t-h5 flex size-14 flex-none items-center justify-center rounded-[4px] bg-(--neutral) text-(--off-white)">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="flex flex-col gap-2">
                  <EText path={`steps.${i}.title`} as="h3" className="t-h5" />
                  <EText
                    path={`steps.${i}.text`}
                    as="p"
                    multiline
                    className="t-body"
                    style={{ color: "var(--dark-text)" }}
                  />
                </div>
              </Reveal>
            ))}
          </ol>
        )}
        {(enabled || text || primary?.label) && (
          <Reveal className="mt-(--global-gap) flex flex-col items-center rounded-[8px] bg-(--neutral) px-6 py-(--info-cta-pad) text-center">
            <div className="flex w-full max-w-[600px] flex-col items-center gap-6">
              <EText
                path="text"
                as="h3"
                multiline
                className="t-h3"
                style={{ color: "var(--off-white)" }}
              />
              <div className="flex w-full max-w-[440px]">
                <ELink
                  path="primary"
                  variant="accent"
                  className="info-cta-btn"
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
  { type: "text", key: "title", label: "Heading", multiline: true },
  {
    type: "text",
    key: "intro",
    label: "Text under the heading",
    multiline: true,
  },
  {
    type: "list",
    key: "steps",
    label: "Steps",
    title: "title",
    fields: [
      { type: "text", key: "title", label: "Title" },
      { type: "text", key: "text", label: "Text", multiline: true },
    ],
    make: () => ({ title: "A step", text: "What happens in it." }),
    max: 6,
  },
  { type: "text", key: "text", label: "Call to action", multiline: true },
  { type: "link", key: "primary", label: "Button" },
];

export const AffiliateProgram = defineBlock(AffiliateProgramView, {
  label: "Affiliate programme",
  fields,
});
