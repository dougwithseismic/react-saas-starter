/*
 * The pieces Admin → Live and the Right now strip draw with (PRD 141): the
 * pulse beside "now", today set beside yesterday, the half hour's columns
 * and a ranked list. Marks are thin, the grid recessive, and text wears
 * text colours; the series' fill carries who's who.
 */
import type { LiveHour, LiveMinute } from "@repo/contracts";
import { cn } from "@repo/ui";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { useState } from "react";

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const utcHour = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

/** A green dot that breathes: this figure is live. */
export function LiveDot({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("relative inline-flex size-2", className)}>
      <span className="absolute inline-flex size-full rounded-full bg-success opacity-50 motion-safe:animate-ping" />
      <span className="relative inline-flex size-2 rounded-full bg-success" />
    </span>
  );
}

/** "Up 3 on yesterday": today so far beside yesterday by this time. */
export function Change({
  today,
  yesterday,
  format = (value) => value.toLocaleString(),
}: {
  today: number;
  yesterday: number;
  format?: (value: number) => string;
}) {
  const change = today - yesterday;
  const Icon = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus;
  return (
    <span
      className="inline-flex min-w-0 items-start gap-1 text-(--fr-text-muted)"
      title={`Yesterday by this time: ${format(yesterday)}`}
    >
      <Icon
        aria-hidden
        className={cn("mt-0.5 size-3.5 shrink-0", change > 0 && "text-success")}
      />
      <span>
        {change > 0
          ? `Up ${format(change)} on yesterday`
          : change < 0
            ? `Down ${format(-change)} on yesterday`
            : "Level with yesterday"}
      </span>
    </span>
  );
}

/**
 * A running total through today's hours, from nothing at midnight (UTC)
 * to now, with the hours' names for the sparkline's readout.
 */
export function runningTotal(
  hours: LiveHour[],
  pick: (hour: LiveHour) => number,
) {
  let total = 0;
  const values = [0];
  const labels = ["Midnight UTC"];
  hours.forEach((hour, index) => {
    total += pick(hour);
    values.push(total);
    const end = new Date(Date.parse(hour.at) + 3_600_000);
    labels.push(
      index === hours.length - 1 ? "Now" : `By ${utcHour.format(end)} UTC`,
    );
  });
  return { values, labels };
}

/** Everyone on the site at each minute, and the minutes' names. */
export function minuteTotals(minutes: LiveMinute[]) {
  return {
    values: minutes.map((minute) => minute.listed + minute.unlisted),
    labels: minutes.map((minute, index) =>
      index === minutes.length - 1 ? "Now" : clock.format(new Date(minute.at)),
    ),
  };
}

/**
 * A round top for the axis, with a whole number halfway: 4, 6, 8, 10,
 * 12, 20, 30, 40…, never far above the peak.
 */
export function axisTop(value: number) {
  if (value <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(value));
  for (const factor of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const top = factor * step;
    if (top >= value && Number.isInteger(top / 2)) return top;
  }
  return 10 * step;
}

const people = (count: number) =>
  count === 1 ? "1 visitor" : `${count.toLocaleString()} visitors`;

/**
 * The last half hour a minute at a time: listed visitors at the foot of
 * each column, those counted only (no yes to cookies) stacked on top.
 * Hovering or tapping a column reads it out beside it.
 */
export function MinuteChart({
  minutes,
  height = 132,
  className,
}: {
  minutes: LiveMinute[];
  height?: number;
  className?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = minutes.map((minute) => minute.listed + minute.unlisted);
  const peak = Math.max(0, ...totals);
  const top = axisTop(peak);
  const counted = minutes.some((minute) => minute.unlisted > 0);
  const last = minutes.length - 1;
  const shown = hover === null ? null : minutes[hover];
  const span = minutes.length;
  const dim = (index: number) => hover !== null && hover !== index;
  return (
    <div className={cn("grid min-w-0 gap-2", className)}>
      {counted && (
        <div className="flex items-center gap-3 text-(--fr-text-muted) text-[11px]">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-[2px] bg-tint" />
            Listed
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-[2px] bg-tint/35" />
            Counted only
          </span>
        </div>
      )}
      <div className="relative" style={{ height }}>
        {/* Gridlines at half and the top, labelled in the gutter. */}
        {[top, top / 2].map((tick) => (
          <div
            key={tick}
            aria-hidden
            className="absolute right-7 left-0 border-(--border) border-t border-dashed"
            style={{ bottom: `${(tick / top) * 100}%` }}
          >
            <span className="absolute left-full -translate-y-1/2 pl-1.5 text-(--fr-text-muted) text-[10px] tabular-nums leading-none">
              {tick.toLocaleString()}
            </span>
          </div>
        ))}
        <div className="absolute inset-y-0 right-7 left-0">
          <div
            role="img"
            aria-label={`On the site each minute, the last ${span} minutes: ${people(totals[last] ?? 0)} now, ${people(peak)} at the most.`}
            className="absolute inset-0 flex items-end gap-0.5 border-(--border) border-b"
            onPointerLeave={(event) => {
              // A tap leaves the readout up until the next one.
              if (event.pointerType !== "touch") setHover(null);
            }}
          >
            {minutes.map((minute, index) => (
              <div
                key={minute.at}
                aria-hidden
                data-minute={index}
                className="flex h-full min-w-0 flex-1 cursor-default flex-col-reverse gap-0.5"
                onPointerEnter={() => setHover(index)}
                onPointerDown={() => setHover(index)}
              >
                {minute.listed > 0 && (
                  <span
                    className={cn(
                      "block w-full rounded-t-[3px] bg-tint transition-[height,opacity] duration-500",
                      minute.unlisted > 0 && "rounded-t-none",
                      dim(index) && "opacity-40",
                    )}
                    style={{ height: `${(minute.listed / top) * 100}%` }}
                  />
                )}
                {minute.unlisted > 0 && (
                  <span
                    className={cn(
                      "block w-full rounded-t-[3px] bg-tint/35 transition-[height,opacity] duration-500",
                      dim(index) && "opacity-40",
                    )}
                    style={{ height: `${(minute.unlisted / top) * 100}%` }}
                  />
                )}
                {minute.listed + minute.unlisted === 0 && (
                  // Nobody: a stub on the baseline, so the minute still shows.
                  <span className="block h-0.5 w-full rounded-full bg-(--fr-input)" />
                )}
              </div>
            ))}
          </div>
          {shown && hover !== null && (
            <div
              data-readout
              className="pointer-events-none absolute top-0 z-10 grid gap-0.5 whitespace-nowrap rounded-md bg-(--fr-panel) px-2 py-1.5 text-foreground shadow-(--fr-card-shadow)"
              // Beside the column, on whichever side has the room.
              style={
                hover < span / 2
                  ? { left: `calc(${((hover + 1) / span) * 100}% + 6px)` }
                  : { right: `calc(${((span - hover) / span) * 100}% + 6px)` }
              }
            >
              <span className="text-(--fr-text-muted)">
                {hover === last ? "Now" : clock.format(new Date(shown.at))}
              </span>
              <span className="font-[550] tabular-nums">
                {people(shown.listed + shown.unlisted)}
              </span>
              {counted && (
                <span className="text-(--fr-text-muted) tabular-nums">
                  {shown.listed.toLocaleString()} listed ·{" "}
                  {shown.unlisted.toLocaleString()} counted only
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="mr-7 flex items-center justify-between gap-3 text-(--fr-text-muted) text-[11px]">
        <span>{span} min ago</span>
        <span>Now</span>
      </div>
    </div>
  );
}

export type Ranked = { key: string; label: string; value: number };

/** Count what `rows` share (a page, a source), most first. */
export function rank<T>(
  rows: T[],
  pick: (row: T) => string | null,
  name: (key: string) => string = (key) => key,
): Ranked[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = pick(row);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .map(([key, value]) => ({ key, label: name(key), value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

/**
 * The top few of a ranking, each with a bar against the leader's and its
 * share of `of` beside the count.
 */
export function RankList({
  title,
  items,
  of,
  limit = 5,
  mono,
  empty,
}: {
  title: string;
  items: Ranked[];
  of: number;
  limit?: number;
  mono?: boolean;
  empty: string;
}) {
  const rest = items.length - limit;
  const leader = Math.max(1, items[0]?.value ?? 0);
  return (
    <section aria-label={title} className="grid content-start gap-2.5 p-4">
      <h3 className="font-[550] text-foreground">{title}</h3>
      {items.length === 0 ? (
        <p className="text-(--fr-text-muted)">{empty}</p>
      ) : (
        <ol className="grid gap-2.5">
          {items.slice(0, limit).map((item) => (
            <li key={item.key} className="grid gap-1">
              <span className="flex min-w-0 items-baseline gap-3">
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-foreground",
                    mono && "font-mono text-[12px]",
                  )}
                  title={item.label}
                >
                  {item.label}
                </span>
                <span className="shrink-0 tabular-nums text-foreground">
                  {item.value.toLocaleString()}
                  <span className="ml-2 inline-block w-9 text-right text-(--fr-text-muted)">
                    {Math.round((item.value / Math.max(1, of)) * 100)}%
                  </span>
                </span>
              </span>
              <span
                aria-hidden
                className="block h-1.5 overflow-hidden rounded-full bg-(--fr-input)"
              >
                <span
                  className="block h-full rounded-full bg-tint transition-[width] duration-500"
                  style={{ width: `${(item.value / leader) * 100}%` }}
                />
              </span>
            </li>
          ))}
        </ol>
      )}
      {rest > 0 && (
        <span className="text-(--fr-text-muted)">
          {rest === 1 ? "1 more" : `${rest.toLocaleString()} more`}
        </span>
      )}
    </section>
  );
}
