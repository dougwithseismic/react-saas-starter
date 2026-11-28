/*
 * The affiliate program section for the partners page: a filling heading,
 * four terms cards drawn from the program's live terms (rate, how long it
 * lasts, the cookie and payouts), the steps to join and a button to apply.
 * The numbers aren't editable text: they come from the default group's terms,
 * the same ones the server pays on, so the page can't promise a rate the
 * program doesn't pay. Until they load, the program's built-in terms show.
 */
import { affiliateTerms } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { programOptions } from "../../../affiliates/queries";
import { ELink, EText, Reveal } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { defineBlock } from "../../kit/ui";
import { FillHead, Frame, PAD_Y, Section, WRAP } from "./shared";

type Link = { label?: string; href?: string };
export type AffiliateProgramProps = {
  kicker?: string;
  title?: string;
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

function AffiliateProgramView({ steps = [] }: AffiliateProgramProps) {
  const program = useQuery({ ...programOptions({}), staleTime: 300_000 });
  const terms = program.data?.terms ?? affiliateTerms;
  return (
    <Section className={`bg-white ${PAD_Y}`}>
      <div className={WRAP}>
        <FillHead layout="split" />
        <Reveal className="mt-12 @max-[810px]/page:mt-8">
          <Frame>
            <dl className="grid grid-cols-4 gap-[2px] @max-[1280px]/page:grid-cols-2 @max-[810px]/page:grid-cols-1">
              {programFacts(terms).map((fact) => (
                <div
                  key={fact.value}
                  className="flex min-h-[200px] flex-col justify-between gap-6 rounded-[2px] bg-white p-8 @max-[1280px]/page:p-6"
                >
                  <dt className="t-h3" style={{ color: "var(--ink)" }}>
                    {fact.value}
                  </dt>
                  <dd className="t-body" style={{ color: "var(--muted)" }}>
                    {fact.label}
                  </dd>
                </div>
              ))}
            </dl>
          </Frame>
        </Reveal>
        {steps.length > 0 && (
          <ol className="mt-16 grid grid-cols-3 gap-8 @max-[1280px]/page:grid-cols-1 @max-[810px]/page:mt-10 @max-[810px]/page:gap-6">
            {steps.map((_, i) => (
              <Reveal
                as="li"
                // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
                key={i}
                className="flex flex-col gap-3 border-t pt-6"
                style={{ borderColor: "var(--line)" }}
              >
                <span className="t-tag" style={{ color: "var(--muted)" }}>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <EText path={`steps.${i}.title`} as="h3" className="t-h4" />
                <EText
                  path={`steps.${i}.text`}
                  as="p"
                  multiline
                  className="t-body"
                  style={{ color: "var(--muted)" }}
                />
              </Reveal>
            ))}
          </ol>
        )}
        <Reveal className="mx-auto mt-16 flex max-w-[640px] flex-col items-center gap-6 text-center @max-[810px]/page:mt-10 @max-[810px]/page:gap-4">
          <EText
            path="text"
            as="p"
            multiline
            className="t-lg @max-[810px]/page:text-[16px]"
            style={{ color: "var(--muted)" }}
          />
          <ELink path="primary" variant="dark" className="pages-btn-phone" />
        </Reveal>
      </div>
    </Section>
  );
}

const fields: Field[] = [
  { type: "text", key: "kicker", label: "Label" },
  { type: "text", key: "title", label: "Heading", multiline: true },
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
  { type: "text", key: "text", label: "Text below", multiline: true },
  { type: "link", key: "primary", label: "Button" },
];

export const AffiliateProgram = defineBlock(AffiliateProgramView, {
  label: "Affiliate program",
  fields,
});
