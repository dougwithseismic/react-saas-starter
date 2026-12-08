import { formatPrice, liveLimits } from "@repo/contracts";
import { ProgressRing, SettingsCard, SettingsPage } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { dashboardOptions } from "../experiments/queries";
import { liveOptions, overviewOptions, setupOptions } from "./queries";

const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

/**
 * Right now (PRD 141): who's on the site, today's sign-ups, orders and
 * takings counted as Admin → Analytics counts them, and anything on now.
 * Open chats join it with support (PRD 141, part B).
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
  const { visitors, unlisted, today, event, incident, openChats } = live.data;
  return (
    <SettingsCard title="Right now" className="grid-cols-3 max-sm:grid-cols-1">
      <Stat
        label="On the site"
        value={visitors}
        to="/admin/live"
        hint={
          unlisted
            ? `${unlisted.toLocaleString()} not listed (no yes to cookies)`
            : `In the last ${liveLimits.nowMinutes} minutes`
        }
      />
      {openChats !== null && (
        <Stat label="Open chats" value={openChats} to="/admin" />
      )}
      <Stat
        label="Signed up today"
        value={today.signUps}
        to="/admin/analytics"
        hint="Since midnight UTC"
      />
      <Stat
        label="Orders today"
        value={today.orders}
        to="/admin/analytics"
        search={{ view: "store" }}
        hint={
          today.revenue.length
            ? today.revenue
                .map((sum) => formatPrice(sum.amount, sum.currency))
                .join(" + ")
            : "No takings yet"
        }
      />
      {event && (
        <Stat
          label="On now"
          value={event.title}
          to="/admin/community"
          hint={`Until ${time.format(new Date(event.endsAt))}`}
        />
      )}
      {incident && (
        <Stat
          label="Open incident"
          value={incident.title}
          to="/admin/status"
          hint={`${incident.impact} · ${incident.status}`}
        />
      )}
    </SettingsCard>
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
  search,
  hint,
}: {
  label: string;
  value: number | string;
  to: string;
  search?: Record<string, string>;
  hint?: string;
}) {
  return (
    <Link
      to={to}
      search={search}
      className="grid min-w-0 gap-1 rounded-md p-2.5 text-foreground no-underline hover:bg-button hover:no-underline"
    >
      <span className="text-muted-foreground">{label}</span>
      {typeof value === "number" ? (
        <span className="font-[550] text-[20px] tabular-nums leading-tight">
          {value.toLocaleString()}
        </span>
      ) : (
        // A title (an event, an incident) wraps to two lines at most.
        <span className="line-clamp-2 font-[550] text-[15px] leading-snug">
          {value}
        </span>
      )}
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
