/*
 * Comparison pages (PRD 37): "X vs Y" as a feature matrix with honest
 * verdicts per row and who should pick which, and "alternatives to Y" as a
 * ranked list with what each option is best for. Both stay whole in the
 * editor (no preset): the matrix filters itself on the published page.
 */
import { Check, Minus, X } from "lucide-react";
import { useState } from "react";
import { ELink, EText, Reveal, useEditing } from "../kit/editable";
import type { Field } from "../kit/fields";
import { defineBlock, Kicker } from "../kit/ui";
import { Chip, cx, Frame, PAD_Y, Section, WRAP } from "./pages/shared";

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
    <span
      aria-hidden
      className="grid size-7 shrink-0 place-items-center rounded-full"
      style={
        verdict === "yes"
          ? { background: "var(--lime)", color: "var(--ink)" }
          : verdict === "partly"
            ? { background: "var(--fog)", color: "var(--ink)" }
            : {
                boxShadow: "inset 0 0 0 1px var(--line)",
                color: "var(--muted)",
              }
      }
    >
      <Icon size={15} strokeWidth={2.5} />
    </span>
  );
}

function Cell({
  base,
  side,
  verdict,
  text,
  ours,
}: {
  base: string;
  side: "us" | "them";
  verdict: Verdict;
  /** Custom words for the verdict, like "You write it". */
  text?: string;
  ours?: boolean;
}) {
  const editing = useEditing();
  const label = verdictOptions.find(([value]) => value === verdict)?.[1];
  return (
    <td
      className="flex items-center gap-3 px-6 py-5 @max-[810px]/page:px-4 @max-[810px]/page:py-4"
      style={{ background: ours ? "var(--mint)" : "#fff" }}
    >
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
  const head =
    "t-sm px-6 py-4 text-left font-medium @max-[810px]/page:px-4 @max-[810px]/page:py-3";
  const choices: [boolean, string][] = [
    [false, `All ${rows.length}`],
    [true, `Where they differ (${counts.differ})`],
  ];

  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-10 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-6">
          <div className="flex max-w-[760px] flex-col gap-5">
            <Kicker path="kicker" />
            <EText path="title" as="h2" multiline className="t-h2" />
            <EText
              path="text"
              as="p"
              multiline
              className="t-lg"
              style={{ color: "var(--muted)" }}
            />
          </div>
          {!editing && counts.differ > 0 && counts.differ < rows.length && (
            <fieldset
              className="flex justify-self-end rounded-full p-1 @max-[810px]/page:justify-self-start"
              style={{ boxShadow: "inset 0 0 0 1px var(--line)" }}
            >
              <legend className="sr-only">Rows to show</legend>
              {choices.map(([value, label]) => (
                <button
                  key={String(value)}
                  type="button"
                  aria-pressed={onlyDiff === value}
                  onClick={() => setOnlyDiff(value)}
                  className="t-sm rounded-full px-4 py-2 transition-colors"
                  style={
                    onlyDiff === value
                      ? { background: "var(--deep)", color: "#fff" }
                      : { color: "var(--muted)" }
                  }
                >
                  {label}
                </button>
              ))}
            </fieldset>
          )}
        </div>

        <Reveal className="mt-12 @max-[810px]/page:mt-8">
          <Frame>
            <table
              aria-label={`${us} compared with ${them}`}
              className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] gap-[2px] @max-[810px]/page:grid-cols-2"
            >
              <thead className="contents">
                <tr className="contents">
                  <th
                    scope="col"
                    className={cx(head, "bg-white @max-[810px]/page:hidden")}
                    style={{ color: "var(--muted)" }}
                  >
                    Feature
                  </th>
                  <th
                    scope="col"
                    className={cx(head, "rounded-t-[2px]")}
                    style={{ background: "var(--deep)", color: "var(--lime)" }}
                  >
                    <EText path="us" placeholder="Us" />
                  </th>
                  <th
                    scope="col"
                    className={cx(head, "rounded-t-[2px] bg-white")}
                    style={{ color: "var(--ink)" }}
                  >
                    <EText path="them" placeholder="Them" />
                  </th>
                </tr>
              </thead>
              <tbody className="contents">
                {visible.map(({ row, index }) => {
                  const base = `rows.${index}`;
                  return (
                    <tr key={base} className="contents">
                      <th
                        scope="row"
                        className="flex flex-col justify-center gap-1 bg-white px-6 py-5 text-left font-normal @max-[810px]/page:col-span-2 @max-[810px]/page:px-4 @max-[810px]/page:pt-4 @max-[810px]/page:pb-2"
                      >
                        <EText
                          path={`${base}.feature`}
                          className="t-body font-medium"
                        />
                        <EText
                          path={`${base}.note`}
                          as="p"
                          multiline
                          className="t-sm"
                          placeholder="Add a note"
                          style={{ color: "var(--muted)" }}
                        />
                      </th>
                      <Cell
                        base={base}
                        side="us"
                        verdict={verdictOf(row.us)}
                        text={row.usText}
                        ours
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
          </Frame>
        </Reveal>
        {!editing && onlyDiff && (
          <p className="t-sm mt-4" style={{ color: "var(--muted)" }}>
            {differSummary(us, them, counts, rows.length)}
          </p>
        )}

        {picks.length > 0 && (
          <div className="mt-12 grid grid-cols-2 gap-5 @max-[810px]/page:mt-8 @max-[810px]/page:grid-cols-1">
            {picks.map((_, i) => (
              <Reveal
                // biome-ignore lint/suspicious/noArrayIndexKey: picks have no ids
                key={i}
                delay={i * 0.08}
                className="flex flex-col gap-3 rounded-[4px] p-8 @max-[810px]/page:p-6"
                style={
                  i === 0
                    ? { background: "var(--deep)", color: "#fff" }
                    : { background: "var(--paper)", color: "var(--ink)" }
                }
              >
                <EText path={`picks.${i}.title`} as="h3" className="t-h5" />
                <EText
                  path={`picks.${i}.text`}
                  as="p"
                  multiline
                  className="t-body"
                  style={{ color: i === 0 ? "#ffffffb3" : "var(--muted)" }}
                />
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
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        <div className="flex max-w-[760px] flex-col gap-5">
          <Kicker path="kicker" />
          <EText path="title" as="h2" multiline className="t-h2" />
          <EText
            path="text"
            as="p"
            multiline
            className="t-lg"
            style={{ color: "var(--muted)" }}
          />
        </div>
        <Reveal className="mt-12 @max-[810px]/page:mt-8">
          <Frame>
            <ol className="flex flex-col gap-[2px]">
              {items.map((item, i) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: options have no ids
                  key={i}
                  className="grid grid-cols-[72px_minmax(0,1fr)_minmax(0,1.3fr)] items-start gap-x-8 gap-y-3 rounded-[2px] px-6 py-8 @max-[1280px]/page:grid-cols-[56px_minmax(0,1fr)] @max-[810px]/page:grid-cols-1 @max-[810px]/page:px-5 @max-[810px]/page:py-6"
                  style={{ background: item.ours ? "var(--mint)" : "#fff" }}
                >
                  <span
                    aria-hidden
                    className="t-h4 tabular-nums @max-[810px]/page:hidden"
                    style={{ color: item.ours ? "var(--ink)" : "var(--fog)" }}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="flex flex-col items-start gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <EText
                        path={`items.${i}.name`}
                        as="h3"
                        className="t-h4"
                      />
                      {item.ours && (
                        <span
                          className="t-tag rounded-[1px] px-1.5 py-1 leading-[1.2]"
                          style={{
                            background: "var(--lime)",
                            color: "var(--ink)",
                          }}
                        >
                          That's us
                        </span>
                      )}
                    </div>
                    <Chip path={`items.${i}.bestFor`} />
                  </div>
                  <div className="flex flex-col items-start gap-4 @max-[1280px]/page:col-start-2 @max-[810px]/page:col-start-1">
                    <EText
                      path={`items.${i}.text`}
                      as="p"
                      multiline
                      className="t-body"
                      style={{ color: "var(--muted)" }}
                    />
                    <ELink
                      path={`items.${i}.link`}
                      className="t-body font-medium underline underline-offset-4"
                    />
                  </div>
                </li>
              ))}
            </ol>
          </Frame>
        </Reveal>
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
