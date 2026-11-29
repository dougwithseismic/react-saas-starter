/*
 * The portfolio of tests at the top of Admin → Experiments: headline numbers,
 * what needs a decision, and a card per live test. Everything here comes
 * from the dashboard endpoint; the browser does no statistics.
 */
import {
  dashboardLimits,
  type ExperimentDashboard,
  type ExperimentFlag,
  type ExperimentInsight,
  experimentFlagOrder,
  experimentFlagTitle,
  experimentLimits,
} from "@repo/contracts";
import { Badge, ChanceMeter, cn, SeriesSwatch, Sparkline } from "@repo/ui";
import { Link } from "@tanstack/react-router";
import {
  AlarmClockOff,
  ArrowRight,
  CalendarCheck,
  Hourglass,
  PencilLine,
  Scale,
  Trophy,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  count,
  durationCopy,
  keyIndex,
  percent,
  scheduleTime,
  shortDay,
  signedPercent,
} from "./queries";

const daysSince = (date: string | null) =>
  date ? Math.floor((Date.now() - Date.parse(date)) / 864e5) : 0;

function Tile({
  label,
  value,
  hint,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1 rounded-(--fr-radius) bg-(--fr-input) px-3 pt-2.5 pb-3">
      <span className="text-(--fr-text-muted)">{label}</span>
      <span className="truncate font-[550] text-[18px] text-foreground tabular-nums leading-6">
        {value}
      </span>
      {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
      {children && <div className="pt-2">{children}</div>}
    </div>
  );
}

export function DashboardMetrics({ data }: { data: ExperimentDashboard }) {
  const visitors = data.activity.reduce((sum, day) => sum + day.visitors, 0);
  const conversions = data.activity.reduce(
    (sum, day) => sum + day.conversions,
    0,
  );
  const labels = data.days.map(shortDay);
  const { draft, paused, running } = data.counts;
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      <Tile
        label="Running"
        value={count(running ?? 0)}
        hint={`${count(paused ?? 0)} paused · ${count(draft ?? 0)} draft${draft === 1 ? "" : "s"}`}
      />
      <Tile
        label="Visitors in tests"
        value={count(visitors)}
        hint={`Last ${dashboardLimits.days} days`}
      >
        <Sparkline
          label={`Visitors entering a test each day, last ${dashboardLimits.days} days`}
          values={data.activity.map((day) => day.visitors)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Conversions"
        value={count(conversions)}
        hint="Across every goal"
      >
        <Sparkline
          label={`Conversions each day, last ${dashboardLimits.days} days`}
          values={data.activity.map((day) => day.conversions)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Shipped a variant"
        value={
          data.record.completed
            ? `${count(data.record.shipped)} of ${count(data.record.completed)}`
            : "—"
        }
        hint={
          data.record.completed
            ? `${percent(data.record.shipped / data.record.completed, 0)} of finished tests beat the control`
            : "No finished tests yet"
        }
      />
    </div>
  );
}

/** Flags by urgency: a broken split first, idle drafts last. */
export const flagOrder = experimentFlagOrder;

export const flagTitle = experimentFlagTitle;

function flagCopy(flag: ExperimentFlag, test: ExperimentInsight) {
  switch (flag) {
    case "winner": {
      const leader = test.leader;
      return {
        icon: Trophy,
        title: flagTitle.winner,
        detail: leader
          ? `${leader.name} is ${percent(leader.best, 0)} likely to be best${
              leader.uplift === null
                ? ""
                : `, ${signedPercent(leader.uplift)} against the control`
            }. Complete the test to ship it.`
          : "One variant is clearly ahead. Complete the test to ship it.",
      };
    }
    case "srm":
      return {
        icon: Scale,
        title: flagTitle.srm,
        detail: `Visitors don't match the weights (p ${
          (test.srmPValue ?? 0) < 0.0001
            ? "< 0.0001"
            : `= ${(test.srmPValue ?? 0).toFixed(4)}`
        }). Redirects, caching or a broken variant usually cause this; fix it before trusting the results.`,
      };
    case "stale":
      return {
        icon: Hourglass,
        title: flagTitle.stale,
        detail: `Running for ${daysSince(test.startedAt)} days without a winner. The difference may be too small to detect; consider ending it and testing something bolder.`,
      };
    case "late":
      return {
        icon: AlarmClockOff,
        title: flagTitle.late,
        detail: `It was set to start ${test.startsAt ? scheduleTime(test.startsAt) : "earlier"}, but couldn't: publish the page (and, for a block test, every arm), or end the other test on it. It starts on its own once it can.`,
      };
    case "ended":
      return {
        icon: CalendarCheck,
        title: flagTitle.ended,
        detail: `Paused at ${test.endsAt ? scheduleTime(test.endsAt) : "its scheduled stop"}, as planned. Complete it with a winner, or resume it to keep counting.`,
      };
    case "idle":
      return {
        icon: PencilLine,
        title: flagTitle.idle,
        detail: `Untouched for ${daysSince(test.updatedAt)} days. Finish and start it, or delete it.`,
      };
  }
}

export function NeedsDecision({ tests }: { tests: ExperimentInsight[] }) {
  const items = flagOrder.flatMap((flag) =>
    tests
      .filter((test) => test.flags.includes(flag))
      .map((test) => ({ flag, test })),
  );
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="needs-decision" className="grid gap-2.5">
      <h2
        id="needs-decision"
        className="flex items-center gap-2 font-[550] text-foreground"
      >
        Needs a decision
        <Badge variant="count">{items.length}</Badge>
      </h2>
      <ul className="grid overflow-hidden rounded-(--fr-radius) border border-border">
        {items.map(({ flag, test }) => {
          const copy = flagCopy(flag, test);
          const Icon = copy.icon;
          return (
            <li
              key={`${flag}-${test.id}`}
              className="border-border border-b last:border-b-0"
            >
              <Link
                to="/admin/experiments/$experimentId"
                params={{ experimentId: test.id }}
                className="group flex items-start gap-3 px-3 py-2.5 text-foreground no-underline hover:bg-button hover:no-underline"
              >
                <Icon
                  aria-hidden
                  className={cn(
                    "mt-0.5 size-3.5 shrink-0",
                    flag === "srm"
                      ? "text-(--fr-warning)"
                      : flag === "winner"
                        ? "text-tint"
                        : "text-(--fr-text-muted)",
                  )}
                />
                <span className="grid min-w-0 flex-1 gap-0.5 leading-[1.6]">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <strong className="font-[550]">{copy.title}</strong>
                    <span className="truncate text-muted-foreground">
                      {test.name} · {test.pageTitle}
                    </span>
                  </span>
                  <span className="text-muted-foreground">{copy.detail}</span>
                </span>
                <ArrowRight
                  aria-hidden
                  className="mt-0.5 size-3.5 shrink-0 text-(--fr-text-muted) opacity-0 transition-opacity group-hover:opacity-100"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function LiveCard({ test, days }: { test: ExperimentInsight; days: string[] }) {
  const leader = test.leader;
  const index = leader ? keyIndex(leader.key) : 0;
  const rate = test.visitors ? test.conversions / test.visitors : null;
  return (
    <Link
      to="/admin/experiments/$experimentId"
      params={{ experimentId: test.id }}
      className="grid content-start gap-3 rounded-(--fr-radius-card) border border-border bg-(--fr-card) p-3 text-foreground no-underline shadow-(--fr-card-shadow) transition-colors hover:border-(--fr-input-border-active) hover:no-underline"
    >
      <div className="grid gap-0.5">
        <span className="flex items-center gap-2">
          <span className="truncate font-[550]">{test.name}</span>
          {test.allocation === "bandit" && (
            <Badge variant="label">Bandit</Badge>
          )}
          <span className="flex-1" />
          {test.status === "paused" && <Badge variant="warning">Paused</Badge>}
        </span>
        <span className="truncate text-(--fr-text-muted)">
          {test.pageTitle} · {test.kind === "block" ? "one section" : "page"}
        </span>
      </div>

      {leader ? (
        <div className="grid gap-1.5">
          <span className="flex items-center gap-1.5">
            <SeriesSwatch index={index} />
            <span className="truncate">
              {leader.uplift === null
                ? "The control leads"
                : `${leader.name} leads`}
            </span>
            <span className="flex-1" />
            {leader.uplift !== null && (
              <span className="tabular-nums">
                {signedPercent(leader.uplift)}
              </span>
            )}
          </span>
          <ChanceMeter
            label={`Chance ${leader.name} is best`}
            value={leader.best}
            threshold={experimentLimits.winnerChance}
            index={index}
          />
          <span className="text-(--fr-text-muted) tabular-nums">
            {percent(leader.best, 0)} likely best · needs{" "}
            {percent(experimentLimits.winnerChance, 0)}
          </span>
        </div>
      ) : (
        <span className="text-(--fr-text-muted) leading-[1.6]">
          {test.visitors === 0
            ? "Waiting for the first visitor."
            : "Too early to tell: every variant needs visitors before one can lead."}
        </span>
      )}

      <div className="grid gap-1.5">
        <span className="flex items-center justify-between text-(--fr-text-muted)">
          <span>Sample</span>
          <span className="tabular-nums">
            {test.progress >= 1
              ? "Enough to call"
              : `${percent(test.progress, 0)} of ${experimentLimits.minVisitors} per variant`}
          </span>
        </span>
        <ChanceMeter label="Sample collected" value={test.progress} neutral />
      </div>

      <Sparkline
        label={`Visitors entering ${test.name} each day`}
        values={test.trend}
        labels={days.map(shortDay)}
        height={28}
        neutral
      />

      <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-(--fr-text-muted) tabular-nums">
        <span>
          {count(test.visitors)} visitor{test.visitors === 1 ? "" : "s"}
        </span>
        <span>{rate === null ? "—" : percent(rate)} converted</span>
        <span>{durationCopy(test.startedAt, test.endedAt)}</span>
      </span>
    </Link>
  );
}

export function LiveTests({ data }: { data: ExperimentDashboard }) {
  const live = data.experiments
    .filter((test) => test.status === "running" || test.status === "paused")
    .sort(
      (a, b) =>
        Number(b.status === "running") - Number(a.status === "running") ||
        b.visitors - a.visitors,
    );
  if (live.length === 0) return null;
  return (
    <section aria-labelledby="live-tests" className="grid gap-2.5">
      <h2
        id="live-tests"
        className="flex items-center gap-2 font-[550] text-foreground"
      >
        Live now
        <Badge variant="count">{live.length}</Badge>
      </h2>
      <div className="grid grid-cols-3 gap-2.5 max-xl:grid-cols-2 max-md:grid-cols-1">
        {live.map((test) => (
          <LiveCard key={test.id} test={test} days={data.days} />
        ))}
      </div>
    </section>
  );
}
