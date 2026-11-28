/*
 * The revenue calculator's inputs and the detail under its headline: twelve
 * months of MRR as columns, with the ceiling churn levels it off at, and the
 * three levers, each moved by a fifth, best first.
 */
import { ArrowRight } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { SliderField, Stat } from "./kit";
import type { ToolView, ToolViewProps } from "./registry";
import {
  formatMoney,
  formatMoneyShort,
  formatWhole,
  type Lever,
  revenueLimits as limits,
  newCustomersLabel,
  type RevenueInput,
  type RevenueResult,
} from "./revenue";

type Props = ToolViewProps<RevenueInput, RevenueResult>;

function Inputs({ input, set }: Props) {
  const added = (input.visitors * input.conversion) / 100;
  return (
    <>
      <SliderField
        label="Price a month"
        value={input.price}
        range={limits.price}
        log
        prefix="$"
        onChange={(price) => set({ price })}
      />
      <SliderField
        label="Visitors a month"
        value={input.visitors}
        range={limits.visitors}
        log
        onChange={(visitors) => set({ visitors })}
      />
      <SliderField
        label="Visitors who become customers"
        value={input.conversion}
        range={limits.conversion}
        log
        suffix="%"
        onChange={(conversion) => set({ conversion })}
        hint={`${newCustomersLabel(added)} a month.`}
      />
      <SliderField
        label="Customers who cancel each month"
        value={input.churn}
        range={limits.churn}
        suffix="%"
        onChange={(churn) => set({ churn })}
        hint="3–7% a month is common for small-business software."
      />
    </>
  );
}

/** The top of the y axis: the first round number at or above the value. */
function niceMax(value: number) {
  if (value <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(value));
  for (const factor of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10])
    if (factor * step >= value) return factor * step;
  return 10 * step;
}

/**
 * Columns of MRR by month on one baseline. Hovering or focusing a month
 * shows its MRR and customers; the ceiling is a dashed line when it's close
 * enough to read against the columns.
 */
function MrrChart({ result }: { result: RevenueResult }) {
  const [active, setActive] = useState<number | null>(null);
  const top = Math.max(...result.months.map((month) => month.mrr));
  const showCeiling =
    result.ceiling !== null && result.ceiling > 0 && result.ceiling <= top * 2;
  const max = niceMax(Math.max(top, showCeiling ? (result.ceiling ?? 0) : 0));
  const ticks = [0, max / 2, max];
  const pct = (value: number) => `${(value / max) * 100}%`;
  const shown = active === null ? null : result.months[active];
  return (
    <figure className="flex flex-col gap-4">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="t-h5">MRR, month by month</span>
        <span className="t-sm text-(--muted)">
          Customers carried over, plus the month's new ones
        </span>
      </figcaption>
      <div className="grid grid-cols-[52px_minmax(0,1fr)] gap-x-3">
        <div className="relative h-[260px] @max-[810px]/page:h-[200px]">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 translate-y-1/2 t-tag text-(--muted) tabular-nums"
              style={{ bottom: pct(tick) }}
            >
              {formatMoneyShort(tick)}
            </span>
          ))}
        </div>
        <div
          className="relative h-[260px] @max-[810px]/page:h-[200px]"
          onPointerLeave={() => setActive(null)}
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              aria-hidden
              className="absolute inset-x-0 h-px"
              style={{
                bottom: pct(tick),
                background: tick === 0 ? "var(--fog)" : "var(--line)",
              }}
            />
          ))}
          {showCeiling && result.ceiling !== null && (
            <div
              className="pointer-events-none absolute inset-x-0 z-[1]"
              style={{ bottom: pct(result.ceiling) }}
            >
              <span
                aria-hidden
                className="block h-0 border-(--muted) border-t border-dashed"
              />
              <span className="absolute right-0 bottom-1.5 rounded-[2px] bg-white/90 px-1.5 t-tag text-(--muted)">
                Churn levels off at {formatMoneyShort(result.ceiling)}
              </span>
            </div>
          )}
          <div className="absolute inset-0 grid grid-cols-12">
            {result.months.map((month, i) => (
              <button
                key={month.month}
                type="button"
                aria-label={`Month ${month.month}: ${formatMoney(month.mrr)} MRR, ${formatWhole(month.customers)} customers`}
                className="group relative flex h-full items-end justify-center"
                style={
                  {
                    background:
                      active === i ? "var(--line-soft)" : "transparent",
                  } as CSSProperties
                }
                onPointerEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                <span
                  aria-hidden
                  className="block w-[min(24px,60%)] rounded-t-[4px] transition-[height] duration-300 ease-(--ease-tween) motion-reduce:transition-none"
                  style={{
                    height: pct(month.mrr),
                    minHeight: month.mrr > 0 ? 2 : 0,
                    background: "var(--chart-1)",
                  }}
                />
                {i === result.months.length - 1 && active === null && (
                  <span
                    className="absolute right-1/2 translate-x-1/2 -translate-y-1.5 whitespace-nowrap t-sm tabular-nums"
                    style={{ bottom: pct(month.mrr) }}
                  >
                    {formatMoneyShort(month.mrr)}
                  </span>
                )}
              </button>
            ))}
          </div>
          {shown && active !== null && (
            <div
              role="tooltip"
              className="pointer-events-none absolute z-[2] grid w-[176px] gap-1 rounded-[4px] bg-(--ink-2) p-3 text-white shadow-[0_8px_24px_#0b242740]"
              style={{
                bottom: `calc(${pct(shown.mrr)} + 12px)`,
                left: `clamp(0px, calc(${((active + 0.5) / 12) * 100}% - 88px), calc(100% - 176px))`,
              }}
            >
              <span className="t-tag opacity-70">Month {shown.month}</span>
              <span className="flex justify-between gap-2 t-sm">
                <span>MRR</span>
                <span className="tabular-nums">{formatMoney(shown.mrr)}</span>
              </span>
              <span className="flex justify-between gap-2 t-sm">
                <span>Customers</span>
                <span className="tabular-nums">
                  {formatWhole(shown.customers)}
                </span>
              </span>
            </div>
          )}
        </div>
        <span />
        <div className="grid grid-cols-12 pt-2">
          {result.months.map((month) => (
            <span
              key={month.month}
              className="text-center t-tag text-(--muted) tabular-nums"
            >
              {month.month}
            </span>
          ))}
        </div>
      </div>
      <details className="group t-sm">
        <summary className="cursor-pointer text-(--muted) hover:text-(--ink)">
          See the numbers
        </summary>
        <table className="mt-3 w-full text-left tabular-nums">
          <thead className="text-(--muted)">
            <tr>
              <th className="py-1.5 font-normal">Month</th>
              <th className="py-1.5 text-right font-normal">Customers</th>
              <th className="py-1.5 text-right font-normal">MRR</th>
            </tr>
          </thead>
          <tbody>
            {result.months.map((month) => (
              <tr key={month.month} className="border-(--line) border-t">
                <td className="py-1.5">{month.month}</td>
                <td className="py-1.5 text-right">
                  {formatWhole(month.customers)}
                </td>
                <td className="py-1.5 text-right">{formatMoney(month.mrr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function leverText(lever: Lever, input: RevenueInput, to: number) {
  if (lever === "price")
    return `Raise the price from ${formatMoney(input.price)} to ${formatMoney(to)}`;
  if (lever === "conversion")
    return `Convert ${to}% of visitors, not ${input.conversion}%`;
  return `Cut churn from ${input.churn}% to ${to}%`;
}

function Details({ input, result, set }: Props) {
  return (
    <div className="flex flex-col gap-12 @max-[810px]/page:gap-9">
      <div className="tools-stats">
        <Stat value={formatMoneyShort(result.arr)} label="run rate a year" />
        <Stat
          value={formatWhole(result.customers)}
          label="customers at month 12"
        />
        <Stat
          value={formatMoneyShort(result.firstYear)}
          label="collected in year one"
        />
      </div>
      <MrrChart result={result} />
      {result.ceiling !== null && (
        <p className="t-body text-(--muted)">
          Growth slows as churn catches up: at {formatMoney(result.ceiling)} MRR
          the customers who leave each month equal the ones who join. By month
          12, churn has cost {formatMoney(result.lostToChurn)} of MRR.
        </p>
      )}
      {result.levers.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="t-h5">Your levers, each moved by a fifth</h2>
            <p className="t-body text-(--muted)">
              The MRR each adds by month 12. Pick one to apply it.
            </p>
          </div>
          <div className="tools-rows">
            {result.levers.map((row, i) => (
              <button
                key={row.lever}
                type="button"
                className="tools-row"
                onClick={() => set({ [row.lever]: row.to })}
              >
                <span className="t-body">
                  {leverText(row.lever, input, row.to)}
                  {i === 0 && result.levers.length > 1 && (
                    <span className="ml-2 inline-block rounded-[1px] bg-(--lime) px-1.5 py-0.5 align-middle t-tag">
                      Biggest
                    </span>
                  )}
                </span>
                <span className="tools-row-cue">
                  Apply <ArrowRight aria-hidden size={14} />
                </span>
                <span className="t-body tabular-nums">
                  +{formatMoney(row.gain)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      <p className="t-sm text-(--muted)">
        A simple model: steady traffic, one price, and the same share of
        customers cancelling every month. Real months wobble; the shape holds.
      </p>
    </div>
  );
}

export const view: ToolView<RevenueInput, RevenueResult> = { Inputs, Details };
