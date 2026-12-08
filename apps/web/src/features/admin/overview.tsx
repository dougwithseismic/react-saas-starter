import { type AdminLive, formatPrice, liveLimits } from "@repo/contracts";
import {
  cn,
  ProgressRing,
  SettingsCard,
  SettingsPage,
  Sparkline,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CalendarClock,
  ChevronRight,
  MessagesSquare,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { dashboardOptions } from "../experiments/queries";
import {
  Change,
  LiveDot,
  minuteTotals,
  runningTotal,
  unlistedPages,
} from "./live-charts";
import { liveOptions, overviewOptions, setupOptions } from "./queries";

const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

/** A headline figure on the Right now strip, with how today got there. */
function Figure({
  label,
  live,
  value,
  note,
  chart,
  to,
  search,
}: {
  label: string;
  live?: boolean;
  value: string;
  note: ReactNode;
  chart: ReactNode;
  to: string;
  search?: Record<string, string>;
}) {
  return (
    <Link
      to={to}
      search={search}
      className="flex min-w-0 flex-col gap-1 bg-card px-3.5 pt-3 pb-3.5 text-foreground no-underline hover:bg-button hover:no-underline"
    >
      <span className="flex items-center gap-1.5 text-muted-foreground">
        {live && <LiveDot />}
        {label}
      </span>
      <span className="truncate font-[550] text-[28px] tabular-nums leading-[1.15] tracking-[-0.02em]">
        {value}
      </span>
      <span className="flex min-h-5 min-w-0 items-start">{note}</span>
      {/* At the foot, so a note on two lines doesn't stagger the charts. */}
      <span className="mt-auto block pt-2">{chart}</span>
    </Link>
  );
}

/** Something going on now: an event, an incident, chats waiting. */
function Notice({
  icon: Icon,
  label,
  title,
  detail,
  to,
  warning,
}: {
  icon: typeof CalendarClock;
  label: string;
  title: string;
  detail: string;
  to: string;
  warning?: boolean;
}) {
  return (
    <Link
      to={to}
      className="flex min-w-0 items-center gap-3 bg-card px-3.5 py-2.5 text-foreground no-underline hover:bg-button hover:no-underline"
    >
      <span
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-lg",
          warning
            ? "bg-warning-dimmed text-warning"
            : "bg-tint-dimmed text-tint",
        )}
      >
        <Icon aria-hidden className="size-4" />
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="text-muted-foreground">{label}</span>
        <span className="truncate font-[550]">{title}</span>
      </span>
      <span className="shrink-0 text-muted-foreground max-sm:hidden">
        {detail}
      </span>
      <ChevronRight
        aria-hidden
        className="size-4 shrink-0 text-(--fr-text-muted)"
      />
    </Link>
  );
}

const amountIn = (sums: AdminLive["today"]["revenue"], currency: string) =>
  sums.find((sum) => sum.currency === currency)?.amount ?? 0;

/**
 * Right now (PRD 141): who's on the site, with the last half hour, and
 * today's sign-ups, orders and takings so far, counted as Admin →
 * Analytics counts them, beside yesterday by this time. Under them,
 * anything on now. Open chats join it with support (PRD 141, part B).
 */
function RightNow() {
  const live = useQuery({
    ...liveOptions,
    refetchInterval: liveLimits.stripRefreshMs,
  });
  if (live.isPending) return null;
  if (live.isError)
    return (
      <SettingsCard title="Right now">
        <QueryError error={live.error} retry={() => live.refetch()} />
      </SettingsCard>
    );
  const {
    visitors,
    unlistedTabs,
    today,
    yesterday,
    trend,
    event,
    incident,
    openChats,
  } = live.data;
  const minutes = minuteTotals(trend.minutes);
  const signUps = runningTotal(trend.hours, (hour) => hour.signUps);
  const orders = runningTotal(trend.hours, (hour) => hour.orders);
  // Takings in the currency that took most today (else yesterday); any
  // others are named under it.
  const currency =
    today.revenue[0]?.currency ?? yesterday.revenue[0]?.currency ?? null;
  const takings = currency
    ? runningTotal(trend.hours, (hour) => amountIn(hour.revenue, currency))
    : null;
  const others = today.revenue.filter((sum) => sum.currency !== currency);
  const money = (amount: number) =>
    currency ? formatPrice(amount, currency) : amount.toLocaleString();
  const notices = [
    // Conversations waiting on the team (PRD 141, part B); none, no notice.
    openChats !== null && openChats > 0 && (
      <Notice
        key="chats"
        icon={MessagesSquare}
        label="Open chats"
        title={
          openChats === 1
            ? "1 conversation waiting"
            : `${openChats.toLocaleString()} conversations waiting`
        }
        detail="Reply"
        to="/admin/support"
      />
    ),
    event && (
      <Notice
        key="event"
        icon={CalendarClock}
        label="On now"
        title={event.title}
        detail={`Until ${time.format(new Date(event.endsAt))}`}
        to="/admin/community"
      />
    ),
    incident && (
      <Notice
        key="incident"
        icon={TriangleAlert}
        label="Open incident"
        title={incident.title}
        detail={`${incident.impact} · ${incident.status}`}
        to="/admin/status"
        warning
      />
    ),
  ].filter(Boolean);
  return (
    <section aria-label="Right now" className="grid gap-2.5">
      <div className="flex items-center gap-2">
        <h2 className="font-[550] text-[13px] text-foreground">Right now</h2>
        <Link
          to="/admin/live"
          className="ml-auto inline-flex items-center gap-0.5 text-muted-foreground no-underline hover:text-foreground hover:no-underline"
        >
          Open Live
          <ChevronRight aria-hidden className="size-3.5" />
        </Link>
      </div>
      <div className="grid gap-px overflow-hidden rounded-xl border border-(--fr-card-border) bg-(--fr-card-border) shadow-card">
        <div className="grid grid-cols-4 gap-px max-md:grid-cols-2">
          <Figure
            label="On the site"
            live
            value={visitors.toLocaleString()}
            to="/admin/live"
            note={
              <span className="text-(--fr-text-muted)">
                {unlistedTabs
                  ? `+ ${unlistedPages(unlistedTabs)}`
                  : `In the last ${liveLimits.nowMinutes} minutes`}
              </span>
            }
            chart={
              <Sparkline
                label={`On the site each minute, the last ${liveLimits.trendMinutes} minutes`}
                values={minutes.values}
                labels={minutes.labels}
              />
            }
          />
          <Figure
            label="Sign-ups today"
            value={today.signUps.toLocaleString()}
            to="/admin/analytics"
            note={
              <Change today={today.signUps} yesterday={yesterday.signUps} />
            }
            chart={
              <Sparkline
                label="Sign-ups so far today"
                values={signUps.values}
                labels={signUps.labels}
              />
            }
          />
          <Figure
            label="Orders today"
            value={today.orders.toLocaleString()}
            to="/admin/analytics"
            search={{ view: "store" }}
            note={<Change today={today.orders} yesterday={yesterday.orders} />}
            chart={
              <Sparkline
                label="Orders so far today"
                values={orders.values}
                labels={orders.labels}
              />
            }
          />
          <Figure
            label="Takings today"
            value={currency ? money(amountIn(today.revenue, currency)) : "—"}
            to="/admin/analytics"
            search={{ view: "store" }}
            note={
              currency ? (
                others.length ? (
                  <span className="truncate text-(--fr-text-muted)">
                    {others
                      .map(
                        (sum) => `+ ${formatPrice(sum.amount, sum.currency)}`,
                      )
                      .join(" ")}
                  </span>
                ) : (
                  <Change
                    today={amountIn(today.revenue, currency)}
                    yesterday={amountIn(yesterday.revenue, currency)}
                    format={money}
                  />
                )
              ) : (
                <span className="text-(--fr-text-muted)">No takings yet</span>
              )
            }
            chart={
              <Sparkline
                label="Takings so far today"
                values={takings?.values ?? signUps.values.map(() => 0)}
                labels={takings?.labels ?? signUps.labels}
                format={money}
              />
            }
          />
        </div>
        {notices}
      </div>
    </section>
  );
}

/** Shown while Admin → Setup has something left that's needed. */
function SetupLink() {
  const setup = useQuery(setupOptions);
  if (!setup.data?.missing) return null;
  const { done, missing, items } = setup.data;
  return (
    <Link
      to="/admin/setup"
      className="flex items-center gap-3 rounded-xl border border-(--fr-card-border) bg-card p-3.25 text-foreground no-underline shadow-card hover:bg-button hover:no-underline"
    >
      <ProgressRing
        value={(done / Math.max(items.length, 1)) * 100}
        size={36}
        label={`${done} of ${items.length} set up`}
      />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="font-[550]">
          {missing === 1
            ? "Finish setting up: one thing left"
            : `Finish setting up: ${missing} things left`}
        </span>
        <span className="truncate text-(--fr-text-muted)">
          {items
            .filter((item) => item.status === "missing")
            .map((item) => item.title)
            .join(", ")}
        </span>
      </span>
      <ChevronRight aria-hidden className="size-4 text-(--fr-text-muted)" />
    </Link>
  );
}

function ExperimentsCard() {
  const dashboard = useQuery(dashboardOptions);
  if (!dashboard.data) return null;
  const { counts, experiments, activity, days } = dashboard.data;
  const ready = experiments.filter((test) =>
    test.flags.includes("winner"),
  ).length;
  const attention = experiments.filter((test) => test.flags.length > 0).length;
  return (
    <SettingsCard
      title="Experiments"
      className="grid-cols-3 max-sm:grid-cols-1"
    >
      <Stat
        label="Running"
        value={counts.running ?? 0}
        to="/admin/experiments"
        hint={`${counts.paused ?? 0} paused`}
      />
      <Stat
        label="Ready to call"
        value={ready}
        to="/admin/experiments"
        hint={
          attention > ready
            ? `${attention} need a decision in all`
            : ready
              ? "A variant is clearly ahead"
              : "Nothing to decide yet"
        }
      />
      <Stat
        label="Visitors in tests"
        value={activity.reduce((sum, day) => sum + day.visitors, 0)}
        to="/admin/experiments"
        hint={`Last ${days.length} days`}
      />
    </SettingsCard>
  );
}

function Stat({
  label,
  value,
  to,
  hint,
}: {
  label: string;
  value: number;
  to: string;
  hint?: string;
}) {
  return (
    <Link
      to={to}
      className="grid gap-1 rounded-md p-2.5 text-foreground no-underline hover:bg-button hover:no-underline"
    >
      <span className="text-muted-foreground">{label}</span>
      <span className="font-[550] text-[20px] tabular-nums leading-tight">
        {value.toLocaleString()}
      </span>
      {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
    </Link>
  );
}

export default function AdminOverviewPage() {
  const overview = useQuery(overviewOptions);
  return (
    <div className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Overview"
        description="Everyone and everything in the product, at a glance."
      >
        <RightNow />
        {overview.isPending ? (
          <Loading />
        ) : overview.isError ? (
          <QueryError error={overview.error} retry={() => overview.refetch()} />
        ) : (
          <>
            <SetupLink />
            <SettingsCard
              title="People"
              className="grid-cols-3 max-sm:grid-cols-1"
            >
              <Stat
                label="Users"
                value={overview.data.users}
                to="/admin/users"
                hint={`${overview.data.newUsers30d} new in 30 days`}
              />
              <Stat
                label="Admins"
                value={overview.data.admins}
                to="/admin/users"
              />
              <Stat
                label="Organisations"
                value={overview.data.organisations}
                to="/admin/organisations"
              />
            </SettingsCard>
            <SettingsCard
              title="Revenue"
              className="grid-cols-3 max-sm:grid-cols-1"
            >
              <Stat
                label="Paying or trialling"
                value={overview.data.activeSubscriptions}
                to="/admin/subscriptions"
              />
              <Stat
                label="Payment failing"
                value={overview.data.pastDueSubscriptions}
                to="/admin/subscriptions"
                hint="Stripe is retrying"
              />
              <Stat
                label="Affiliates"
                value={overview.data.affiliates}
                to="/admin/affiliates"
                hint={`${overview.data.pendingApplications} waiting for a decision`}
              />
            </SettingsCard>
            <SettingsCard
              title="Content"
              className="grid-cols-3 max-sm:grid-cols-1"
            >
              <Stat
                label="Pages"
                value={overview.data.pages}
                to="/admin/pages"
              />
              <Stat
                label="Published"
                value={overview.data.publishedPages}
                to="/admin/pages"
              />
            </SettingsCard>
            <ExperimentsCard />
          </>
        )}
      </SettingsPage>
    </div>
  );
}
