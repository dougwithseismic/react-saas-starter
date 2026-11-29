/*
 * Comparison pages (PRD 37), in the reference's pricing-page language:
 * "X vs Y" as a feature matrix whose two columns are plan cards (ours
 * near-black, theirs whitesmoke) with honest verdicts per row and who should
 * pick which, and "alternatives to Y" as ranked plan cards with what each
 * option is best for. Both stay whole in the editor (no preset): the matrix
 * filters itself on the published page.
 */
import { Check, Minus, X } from "lucide-react";
import { useState } from "react";
import type { Tone } from "../kit/brand";
import { ELink, EText, Reveal, useEditing } from "../kit/editable";
import type { Field } from "../kit/fields";
import { defineBlock } from "../kit/ui";
import { Section } from "./pages/shared";
import { MarketingHead } from "./solutions";

type Verdict = "yes" | "partly" | "no";
const verdictOptions: [Verdict, string][] = [
  ["yes", "Yes"],
  ["partly", "Partly"],
  ["no", "No"],
];
const score = { yes: 2, partly: 1, no: 0 } as const;
const verdictOf = (value: unknown): Verdict =>
  value === "yes" || value === "partly" ? value : "no";

type Row = {
  feature?: string;
  note?: string;
  us?: Verdict;
  usText?: string;
  them?: Verdict;
  themText?: string;
};
export type ComparisonProps = {
  kicker?: string;
  title?: string;
  text?: string;
  us?: string;
  them?: string;
  rows?: Row[];
  picks?: { title?: string; text?: string }[];
};

/** Rows where the two sides differ, and how many each side leads. */
/** "The starter is ahead on 8, Building it yourself on 2. The other one is the same on both." */
export function differSummary(
  us: string,
  them: string,
  counts: { differ: number; ours: number; theirs: number },
  total: number,
) {
  if (!counts.differ) return "They're the same on every row.";
  const leads = [
    counts.ours ? `${us} is ahead on ${counts.ours}` : "",
    counts.theirs
      ? `${counts.ours ? them : `${them} is ahead`} on ${counts.theirs}`
      : "",
  ]
    .filter(Boolean)
    .join(", ");
  const same = total - counts.differ;
  const rest =
    same === 0
      ? ""
      : same === 1
        ? " The other one is the same on both."
        : ` The other ${same} are the same on both.`;
  return `${leads}.${rest}`;
}

export function tally(rows: Row[]) {
  let ours = 0;
  let theirs = 0;
  for (const row of rows) {
    const diff = score[verdictOf(row.us)] - score[verdictOf(row.them)];
    if (diff > 0) ours++;
    if (diff < 0) theirs++;
  }
  return { differ: ours + theirs, ours, theirs };
}

function Mark({ verdict }: { verdict: Verdict }) {
  const Icon = { yes: Check, partly: Minus, no: X }[verdict];
  return (
    <span aria-hidden className="mk-mark" data-verdict={verdict}>
      <Icon size={15} strokeWidth={2.5} />
    </span>
  );
}

function Cell({
  base,
  side,
  verdict,
  text,
}: {
  base: string;
  side: "us" | "them";
  verdict: Verdict;
  /** Custom words for the verdict, like "You write it". */
  text?: string;
}) {
  const editing = useEditing();
  const label = verdictOptions.find(([value]) => value === verdict)?.[1];
  return (
    <td data-side={side}>
      <Mark verdict={verdict} />
      {editing || text ? (
        <>
          <span className="sr-only">{label}:</span>
          <EText
            path={`${base}.${side}Text`}
            className="t-body"
            placeholder={label}
          />
        </>
      ) : (
        <span className="t-body">{label}</span>
      )}
    </td>
  );
}

/** The pricing page's card fills: ours near-black, the others pastel. */
const planTones: Tone[] = ["mint", "rose", "sky", "lemon", "peach", "lilac"];

function ComparisonView({
  us = "Us",
  them = "Them",
  rows = [],
  picks = [],
}: ComparisonProps) {
  const editing = useEditing();
  const [onlyDiff, setOnlyDiff] = useState(false);
  const counts = tally(rows);
  const visible = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        editing || !onlyDiff || verdictOf(row.us) !== verdictOf(row.them),
    );
  const choices: [boolean, string][] = [
    [false, `All ${rows.length}`],
    [true, `Where they differ (${counts.differ})`],
  ];

  return (
    <Section className="mk-section bg-white">
      <div className="site-wrap">
        <MarketingHead>
          {!editing && counts.differ > 0 && counts.differ < rows.length && (
            <fieldset className="mk-switch">
              <legend className="sr-only">Rows to show</legend>
              {choices.map(([value, label]) => (
                <button
                  key={String(value)}
                  type="button"
                  aria-pressed={onlyDiff === value}
                  onClick={() => setOnlyDiff(value)}
                  className="t-h6"
                >
                  {label}
                </button>
              ))}
            </fieldset>
          )}
        </MarketingHead>

        <Reveal>
          <table
            aria-label={`${us} compared with ${them}`}
            className="mk-matrix"
          >
            <thead className="contents">
              <tr className="contents">
                <th scope="col" data-feature="" className="t-h6">
                  <span style={{ color: "var(--disable)" }}>Feature</span>
                </th>
                <th scope="col" data-side="us">
                  <EText path="us" placeholder="Us" className="t-h4" />
                </th>
                <th scope="col" data-side="them">
                  <EText path="them" placeholder="Them" className="t-h4" />
                </th>
              </tr>
            </thead>
            <tbody className="contents">
              {visible.map(({ row, index }) => {
                const base = `rows.${index}`;
                return (
                  <tr key={base} className="contents">
                    <th scope="row" data-feature="">
                      <EText path={`${base}.feature`} className="t-h6" />
                      <EText
                        path={`${base}.note`}
                        as="p"
                        multiline
                        className="t-body"
                        placeholder="Add a note"
                      />
                    </th>
                    <Cell
                      base={base}
                      side="us"
                      verdict={verdictOf(row.us)}
                      text={row.usText}
                    />
                    <Cell
                      base={base}
                      side="them"
                      verdict={verdictOf(row.them)}
                      text={row.themText}
                    />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Reveal>
        {!editing && onlyDiff && (
          <p
            className="t-body mt-6 text-center"
            style={{ color: "var(--disable)" }}
          >
            {differSummary(us, them, counts, rows.length)}
          </p>
        )}

        {picks.length > 0 && (
          <div className="mk-plans mt-(--global-gap)" data-count={picks.length}>
            {picks.map((_, i) => (
              <Reveal
                // biome-ignore lint/suspicious/noArrayIndexKey: picks have no ids
                key={i}
                delay={i * 0.1}
                className="flex"
              >
                <div
                  className="mk-plan w-full"
                  data-plan={i === 0 ? "dark" : undefined}
                  style={{
                    background: i === 0 ? "var(--neutral)" : "var(--rose)",
                  }}
                >
                  <div className="mk-plan-part">
                    <EText path={`picks.${i}.title`} as="h3" className="t-h4" />
                  </div>
                  <div className="mk-plan-part">
                    <EText
                      path={`picks.${i}.text`}
                      as="p"
                      multiline
                      className="t-lg mk-plan-text"
                    />
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}

const rowFields: Field[] = [
  { type: "text", key: "feature", label: "Feature" },
  { type: "text", key: "note", label: "Note", multiline: true },
  { type: "choice", key: "us", label: "Ours", options: verdictOptions },
  { type: "text", key: "usText", label: "Ours, in words (optional)" },
  { type: "choice", key: "them", label: "Theirs", options: verdictOptions },
  { type: "text", key: "themText", label: "Theirs, in words (optional)" },
];

export const Comparison = defineBlock(ComparisonView, {
  label: "Comparison",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "text", key: "us", label: "Our column" },
    { type: "text", key: "them", label: "Their column" },
    {
      type: "list",
      key: "rows",
      label: "Rows",
      title: "feature",
      fields: rowFields,
      make: () => ({ feature: "A feature", note: "", us: "yes", them: "no" }),
      max: 30,
    },
    {
      type: "list",
      key: "picks",
      label: "Who should pick which",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Heading" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({ title: "Choose us if…", text: "Who this is for." }),
      max: 2,
    },
  ],
});

type Option = {
  name?: string;
  bestFor?: string;
  text?: string;
  link?: { label?: string; href?: string };
  ours?: boolean;
};
export type AlternativesProps = {
  kicker?: string;
  title?: string;
  text?: string;
  items?: Option[];
};

function AlternativesView({ items = [] }: AlternativesProps) {
  let pastel = 0;
  return (
    <Section className="mk-section bg-white">
      <div className="site-wrap">
        <MarketingHead />
        <ol className="mk-plans" data-count={items.length === 4 ? 2 : 3}>
          {items.map((item, i) => {
            const fill = item.ours
              ? undefined
              : planTones[pastel++ % planTones.length];
            return (
              <Reveal
                as="li"
                // biome-ignore lint/suspicious/noArrayIndexKey: options have no ids
                key={i}
                delay={0.1 * (i % 3)}
                className="flex"
              >
                <div
                  className="mk-plan w-full"
                  data-plan={item.ours ? "dark" : undefined}
                  style={{
                    background: fill ? `var(--${fill})` : "var(--neutral)",
                  }}
                >
                  <div className="mk-plan-part">
                    <div className="mk-plan-head">
                      <span
                        aria-hidden
                        className="t-h6 tabular-nums"
                        style={{
                          color: item.ours
                            ? "var(--light-text)"
                            : "var(--disable)",
                        }}
                      >
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      {item.ours && (
                        <span className="t-h6 mk-tag">That's us</span>
                      )}
                    </div>
                    <EText path={`items.${i}.name`} as="h3" className="t-h4" />
                    <EText
                      path={`items.${i}.bestFor`}
                      as="p"
                      className="t-body mk-plan-sub"
                    />
                  </div>
                  <div className="mk-plan-part">
                    <EText
                      path={`items.${i}.text`}
                      as="p"
                      multiline
                      className="t-body mk-plan-text"
                    />
                    <ELink
                      path={`items.${i}.link`}
                      variant={item.ours ? "accent" : "dark"}
                      className="mk-btn"
                    />
                  </div>
                </div>
              </Reveal>
            );
          })}
        </ol>
      </div>
    </Section>
  );
}

export const Alternatives = defineBlock(AlternativesView, {
  label: "Alternatives",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "list",
      key: "items",
      label: "Options",
      title: "name",
      fields: [
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "bestFor", label: "Best for" },
        { type: "text", key: "text", label: "Text", multiline: true },
        { type: "link", key: "link", label: "Link" },
        { type: "toggle", key: "ours", label: "This is us" },
      ],
      make: () => ({
        name: "An option",
        bestFor: "Best for…",
        text: "What it's like to use.",
        link: { label: "", href: "" },
        ours: false,
      }),
      max: 12,
    },
  ],
});
