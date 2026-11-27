import { SettingsCard, SettingsPage } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Loading, QueryError } from "../../components/query-state";
import { overviewOptions } from "./queries";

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
        {overview.isPending ? (
          <Loading />
        ) : overview.isError ? (
          <QueryError error={overview.error} retry={() => overview.refetch()} />
        ) : (
          <>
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
          </>
        )}
      </SettingsPage>
    </div>
  );
}
