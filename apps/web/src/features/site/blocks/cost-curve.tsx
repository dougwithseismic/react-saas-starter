/*
 * CostCurve (PRD 115): what each platform costs a month at your sales. A
 * revenue slider moves a bar per platform (its plan price, plus its cut and
 * card fees, plus a fee on every order), cheapest first and ours in the
 * accent, with the yearly difference said in words. The formula, every
 * input and the sources sit under the chart, so the figures can be checked.
 * The server draws the bars as a real table at the default revenue, so it
 * reads without JavaScript; the slider appears once the page is running.
 */
import {
  type CostPlatform,
  costRows,
  currencyOf,
  currencyWords,
  formatMoney,
  formatPercent,
  yearlyDifference,
} from "@repo/contracts";
import { type CSSProperties, useEffect, useId, useState } from "react";
import { EText, Reveal, SiteLink, useEditing } from "../kit/editable";
import type { Field } from "../kit/fields";
import { defineBlock } from "../kit/ui";
import { Section } from "./pages/shared";
import { MarketingHead } from "./solutions";
import "./marketing.css";
import "./versus.css";

type Range = { min?: number; max?: number; step?: number; default?: number };
type SourceLink = { label?: string; href?: string; read?: string };
export type CostCurveProps = {
  kicker?: string;
  title?: string;
  text?: string;
  currency?: string;
  revenue?: Range;
  averageOrder?: number;
  platforms?: CostPlatform[];
  footnote?: string;
  sources?: SourceLink[];
};

const finite = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

/** The slider's bounds, tidied: min below max, a step that fits, a default inside. */
export function sliderRange(range: Range = {}) {
  const min = Math.max(0, finite(range.min, 1000));
  const max = Math.max(min + 1, finite(range.max, 50000));
  const step = Math.min(max - min, Math.max(1, finite(range.step, 1000)));
  const value = Math.min(max, Math.max(min, finite(range.default, min)));
  return { min, max, step, value };
}

/** "1 December 2026" from "2026-12-01"; anything else as it is. */
function readOn(iso = "") {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? new Date(`${iso}T00:00:00Z`)
    : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : iso;
}

function CostCurveView({
  currency: currencyProp,
  revenue: range,
  averageOrder: averageProp,
  platforms = [],
  sources = [],
}: CostCurveProps) {
  const editing = useEditing();
  const id = useId();
  const currency = currencyOf(currencyProp);
  const { min, max, step, value: start } = sliderRange(range);
  const averageOrder = Math.max(0, finite(averageProp, 0));
  // Follows the default until the visitor moves it, so an edit shows.
  const [moved, setMoved] = useState<number | null>(null);
  const revenue = Math.min(max, Math.max(min, moved ?? start));
  // The slider needs the page running; without it the table stands alone.
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);

  const rows = costRows(platforms, revenue, averageOrder);
  const top = Math.max(1, ...rows.map((row) => row.cost));
  const money = (amount: number) => formatMoney(amount, currency);
  const sentence = yearlyDifference({
    platforms,
    revenue,
    averageOrder,
    currency,
  });
  const at = `${money(revenue)} a month in sales`;

  return (
    <Section className="mk-section bg-white">
      <div className="site-wrap">
        <MarketingHead />
        <Reveal>
          <div className="vs-cost">
            {(live || editing) && (
              <div className="vs-cost-control">
                <label htmlFor={`${id}-revenue`} className="t-h6">
                  Your sales a month
                </label>
                <output htmlFor={`${id}-revenue`} className="t-h4">
                  {money(revenue)}
                </output>
                <input
                  id={`${id}-revenue`}
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={revenue}
                  aria-valuetext={at}
                  onChange={(event) => setMoved(Number(event.target.value))}
                  className="vs-cost-slider"
                  style={
                    {
                      "--fill": `${((revenue - min) / (max - min)) * 100}%`,
                    } as CSSProperties
                  }
                />
                <span aria-hidden="true" className="vs-cost-ends t-sm">
                  <span>{money(min)}</span>
                  <span>{money(max)}</span>
                </span>
              </div>
            )}

            <table className="vs-cost-bars">
              <caption className="t-body">
                {`What each costs a month at ${at}`}
              </caption>
              <thead className="sr-only">
                <tr>
                  <th scope="col">Platform</th>
                  <th scope="col">Cost a month</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.index}
                    data-us={row.platform.us ? "" : undefined}
                    className="vs-cost-row"
                  >
                    <th scope="row" className="vs-cost-name">
                      <span className="t-h6">
                        {row.platform.name || "A platform"}
                      </span>
                      {row.platform.plan && (
                        <span className="t-sm vs-cost-plan">
                          {row.platform.plan}
                        </span>
                      )}
                    </th>
                    <td className="vs-cost-cell">
                      <span
                        aria-hidden="true"
                        className="vs-cost-bar"
                        style={
                          {
                            "--share": `${Math.max(2, (row.cost / top) * 100)}%`,
                          } as CSSProperties
                        }
                      />
                      <span className="t-h5 vs-cost-value">
                        {money(row.cost)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {sentence && (
              <p className="t-h5 vs-cost-sentence" aria-live="polite">
                {sentence}
              </p>
            )}
          </div>
        </Reveal>

        <div className="vs-cost-workings">
          <div>
            <h3 className="t-h6">How it's worked out</h3>
            <p className="t-body vs-cost-formula">
              <code>
                cost a month = plan price + sales × cut ÷ 100 + (sales ÷{" "}
                {formatMoney(averageOrder, currency, true)} average order) × fee
                per order
              </code>
            </p>
            <p className="t-sm vs-cost-currency">
              Amounts are in {currencyWords(currency)}.
            </p>
            <table className="vs-cost-inputs t-sm">
              <caption className="sr-only">The inputs</caption>
              <thead>
                <tr>
                  <th scope="col">Platform</th>
                  <th scope="col">Plan a month</th>
                  <th scope="col">Cut and card fees</th>
                  <th scope="col">Per order</th>
                </tr>
              </thead>
              <tbody>
                {platforms.map((platform, i) => (
                  <tr
                    // biome-ignore lint/suspicious/noArrayIndexKey: platforms have no ids
                    key={i}
                  >
                    <th scope="row">
                      {platform.name || "A platform"}
                      {platform.note && (
                        <span className="vs-cost-note">{platform.note}</span>
                      )}
                    </th>
                    <td>
                      {formatMoney(platform.monthly ?? 0, currency, true)}
                    </td>
                    <td>{formatPercent(platform.percent ?? 0)}</td>
                    <td>
                      {formatMoney(platform.perOrder ?? 0, currency, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <EText
              path="footnote"
              as="p"
              multiline
              className="t-sm vs-cost-footnote"
            />
          </div>
          {sources.length > 0 && (
            <div>
              <h3 className="t-h6">Sources</h3>
              <ul className="vs-cost-sources t-sm">
                {sources.map((source, i) => (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: sources have no ids
                    key={i}
                  >
                    {source.href ? (
                      <SiteLink href={source.href}>
                        {source.label || source.href}
                      </SiteLink>
                    ) : (
                      source.label
                    )}
                    {source.read && <span>, read {readOn(source.read)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}

const platformFields: Field[] = [
  { type: "text", key: "name", label: "Name" },
  { type: "text", key: "plan", label: "Plan" },
  {
    type: "number",
    key: "monthly",
    label: "Plan price a month",
    min: 0,
    max: 100000,
  },
  {
    type: "number",
    key: "percent",
    label: "Cut and card fees (%)",
    min: 0,
    max: 100,
  },
  {
    type: "number",
    key: "perOrder",
    label: "Fee per order",
    min: 0,
    max: 1000,
  },
  { type: "text", key: "note", label: "Note", multiline: true },
  { type: "toggle", key: "us", label: "This is us", labels: ["Yes", "No"] },
];

export const CostCurve = defineBlock(CostCurveView, {
  label: "Cost curve",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "text", key: "currency", label: "Currency (like USD)" },
    {
      type: "number",
      key: "revenue.min",
      label: "Sales from",
      min: 0,
      max: 100000000,
    },
    {
      type: "number",
      key: "revenue.max",
      label: "Sales up to",
      min: 1,
      max: 100000000,
    },
    {
      type: "number",
      key: "revenue.step",
      label: "Slider step",
      min: 1,
      max: 10000000,
    },
    {
      type: "number",
      key: "revenue.default",
      label: "Sales to start at",
      min: 0,
      max: 100000000,
    },
    {
      type: "number",
      key: "averageOrder",
      label: "Average order",
      min: 0,
      max: 1000000,
    },
    {
      type: "list",
      key: "platforms",
      label: "Platforms",
      title: "name",
      fields: platformFields,
      make: () => ({
        name: "A platform",
        plan: "Its cheapest plan",
        monthly: 0,
        percent: 0,
        perOrder: 0,
        note: "",
        us: false,
      }),
      max: 12,
    },
    { type: "text", key: "footnote", label: "Assumptions", multiline: true },
    {
      type: "list",
      key: "sources",
      label: "Sources",
      title: "label",
      fields: [
        { type: "text", key: "label", label: "Name" },
        { type: "href", key: "href", label: "Address" },
        { type: "text", key: "read", label: "Read on (YYYY-MM-DD)" },
      ],
      make: () => ({ label: "A source", href: "", read: "" }),
      max: 20,
    },
  ],
});
