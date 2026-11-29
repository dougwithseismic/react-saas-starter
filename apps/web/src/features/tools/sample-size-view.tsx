/*
 * The sample-size calculator's inputs and the detail under its headline: the
 * visitors it takes, the test as weeks on a strip, and what a bolder change
 * would buy.
 */
import { ArrowRight, Check } from "lucide-react";
import type { CSSProperties } from "react";
import { Segmented, SliderField, Stat } from "./kit";
import type { ToolView, ToolViewProps } from "./registry";
import {
  durationLabel,
  formatCount,
  sampleSizeLimits as limits,
  type SampleSizeInput,
  type SampleSizeResult,
} from "./sample-size";

type Props = ToolViewProps<SampleSizeInput, SampleSizeResult | null>;

const variantOptions = [2, 3, 4, 5] as const;

function Inputs({ input, set }: Props) {
  return (
    <>
      <SliderField
        label="Conversion rate today"
        value={input.rate}
        range={limits.rate}
        log
        suffix="%"
        onChange={(rate) => set({ rate })}
        hint="The share of the page's visitors who do the thing you're testing."
      />
      <SliderField
        label="Smallest lift worth finding"
        value={input.lift}
        range={limits.lift}
        log
        suffix="%"
        onChange={(lift) => set({ lift })}
        hint={`Relative: ${input.lift}% on ${input.rate}% is ${formatRate(input.rate * (1 + input.lift / 100))}.`}
      />
      <SliderField
        label="Visitors a day to the page"
        value={input.daily}
        range={limits.daily}
        log
        onChange={(daily) => set({ daily })}
      />
      <Segmented
        label="Versions, the original included"
        value={input.variants as (typeof variantOptions)[number]}
        options={variantOptions}
        onChange={(variants) => set({ variants })}
        format={(value) => (value === 2 ? "A/B" : String(value))}
      />
    </>
  );
}

const formatRate = (rate: number) =>
  `${rate.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

/** Weeks of the test, a square per day: the days it needs, then the days that round it to whole weeks. */
function WeekStrip({ days, weeks }: { days: number; weeks: number }) {
  return (
    <figure className="flex flex-col gap-3">
      <div
        className="tools-weeks"
        style={{ "--weeks": weeks } as CSSProperties}
        role="img"
        aria-label={`${days} days of traffic, run as ${weeks} full ${weeks === 1 ? "week" : "weeks"}`}
      >
        {Array.from({ length: weeks }, (_, week) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: weeks are positions
          <div key={week} className="tools-week">
            {Array.from({ length: 7 }, (_, day) => {
              const index = week * 7 + day;
              return (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: days are positions
                  key={day}
                  className="tools-day"
                  data-on={index < days || undefined}
                  data-pad={index >= days || undefined}
                />
              );
            })}
          </div>
        ))}
      </div>
      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-1 t-sm text-(--muted)">
        <span className="flex items-center gap-2">
          <span aria-hidden className="tools-day size-3!" data-on />
          {formatCount(days)} {days === 1 ? "day" : "days"} of traffic
        </span>
        {weeks * 7 > days && (
          <span className="flex items-center gap-2">
            <span aria-hidden className="tools-day size-3!" data-pad />
            Rounded up to whole weeks, so every weekday counts the same
          </span>
        )}
      </figcaption>
    </figure>
  );
}

function Details({ input, result, set }: Props) {
  if (!result)
    return (
      <p className="t-lg text-(--muted)">
        A {input.rate}% rate lifted by {input.lift}% would pass 100%. Lower the
        lift, or check the rate.
      </p>
    );
  return (
    <div className="flex flex-col gap-12 @max-[768px]/page:gap-9">
      <div className="tools-stats">
        <Stat
          value={formatCount(result.perVariant)}
          label="visitors per version"
        />
        <Stat value={formatCount(result.total)} label="visitors in all" />
        <Stat
          value={formatCount(result.days)}
          label={result.days === 1 ? "day of traffic" : "days of traffic"}
        />
      </div>
      {result.weeks <= 16 && (
        <WeekStrip days={result.days} weeks={result.weeks} />
      )}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="t-h5">What a bolder change buys</h2>
          <p className="t-body text-(--muted)">
            Bigger changes show bigger lifts, and bigger lifts need fewer
            visitors. Pick one to try it.
          </p>
        </div>
        <div className="tools-rows">
          {result.alternatives.map((row) => {
            const current = row.lift === input.lift;
            return (
              <button
                key={row.lift}
                type="button"
                className="tools-row"
                aria-current={current || undefined}
                onClick={() => set({ lift: row.lift })}
              >
                <span className="t-body">
                  A {row.lift}% lift
                  {current && (
                    <span className="text-(--muted)"> · your setting</span>
                  )}
                </span>
                <span className="tools-row-cue">
                  {!current && (
                    <>
                      Try it <ArrowRight aria-hidden size={14} />
                    </>
                  )}
                </span>
                <span className="flex items-center gap-2 t-body tabular-nums">
                  {row.days <= 28 && (
                    <Check
                      aria-label="Fits in four weeks"
                      size={16}
                      className="text-(--primary)"
                    />
                  )}
                  {durationLabel(row.days)}
                </span>
              </button>
            );
          })}
        </div>
        {result.liftInFourWeeks !== null &&
          result.liftInFourWeeks > input.lift && (
            <p className="t-sm text-(--muted)">
              In four weeks your traffic can find a lift of{" "}
              {result.liftInFourWeeks}% or more.{" "}
              <button
                type="button"
                className="underline underline-offset-2 hover:text-(--ink)"
                onClick={() => set({ lift: result.liftInFourWeeks ?? 0 })}
              >
                Use {result.liftInFourWeeks}%
              </button>
            </p>
          )}
      </section>
      <p className="t-sm text-(--muted)">
        A two-sided test at 95% confidence and 80% power, the same estimate the
        starter's experiments show before a test starts.
      </p>
    </div>
  );
}

export const view: ToolView<SampleSizeInput, SampleSizeResult | null> = {
  Inputs,
  Details,
};
