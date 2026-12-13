/*
 * Admin → Developers (PRD 105, PRD 157): tabbed developer console for hooks,
 * scheduled jobs, delivery log, guards, custom agent tools and page-editor
 * blocks written in apps/server/src/app/index.ts. Runs and delivery logs use
 * the shared TanStack DataTable (10 rows per page). Every deep link (?tab=,
 * ?run=, ?log=, ?event=, ?status=, ?outbox=, ?job=, ?jobStatus=) works
 * directly and selects the matching tab automatically.
 */
import { isReadOnly } from "@repo/contracts";
import {
  Badge,
  Dialog,
  DialogContent,
  SettingsPage,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Loading, QueryError } from "../../components/query-state";
import { sessionOptions } from "../auth/queries";
import { AdminApiKeysSection } from "./developers-api-keys";
import { BlocksCard } from "./developers-blocks";
import { DeliveryLogCard, EventDetail } from "./developers-delivery";
import { GuardsCard } from "./developers-guards";
import { HooksCard, RunDetail, RunsCard } from "./developers-hooks";
import { JobsSection } from "./developers-jobs";
import { PlatformSection } from "./developers-platform";
import { AdminSecuritySection } from "./developers-security";
import { ToolsCard } from "./developers-tools";
import { WorkersSection } from "./developers-workers";
import {
  adminApiKeysOptions,
  developersOptions,
  jobsOptions,
  platformOverviewOptions,
  workersOptions,
} from "./queries";
import type { DeveloperTab } from "./search";

function resolveTab(search: {
  tab?: DeveloperTab;
  job?: string;
  jobStatus?: string;
  outbox?: string;
  log?: string;
}): DeveloperTab {
  if (search.tab) return search.tab;
  if (search.job || search.jobStatus) return "jobs";
  if (search.outbox || search.log) return "delivery";
  return "hooks";
}

export default function AdminDevelopersPage() {
  const overview = useQuery(developersOptions);
  const jobs = useQuery(jobsOptions);
  const workers = useQuery(workersOptions);
  const adminKeys = useQuery(adminApiKeysOptions);
  const platform = useQuery(platformOverviewOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const search = useSearch({ from: "/admin/developers" });
  const navigate = useNavigate({ from: "/admin/developers" });
  const tab = resolveTab(search);

  const hookCount = overview.data
    ? overview.data.events.reduce((sum, event) => sum + event.hooks.length, 0)
    : null;
  const jobCount = jobs.data ? jobs.data.jobs.length : null;
  const workerCount = workers.data ? workers.data.workers.length : null;
  const failingWorkers = workers.data
    ? workers.data.workers.filter((w) => Boolean(w.lastError)).length
    : 0;
  const activeGuardCount = overview.data
    ? overview.data.guards.filter((guard) => guard.registered).length
    : null;
  const extensionCount = overview.data
    ? overview.data.tools.length + overview.data.blocks.length
    : null;
  const activeKeyCount = adminKeys.data
    ? adminKeys.data.keys.filter((k) => k.status === "active").length
    : null;

  return (
    <div className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Developers"
        description="Run your own code when things happen or on a schedule, or give your AI agents tools and editor blocks of your own. Hooks, guards, jobs, tools and blocks live in your code; every run and event shows here."
      >
        {overview.isPending ? (
          <Loading />
        ) : overview.isError ? (
          <QueryError error={overview.error} retry={() => overview.refetch()} />
        ) : (
          <Tabs
            value={tab}
            onValueChange={(next) =>
              void navigate({
                search: (prev) => ({ ...prev, tab: next as DeveloperTab }),
              })
            }
          >
            <TabsList className="mb-1 flex w-full flex-wrap justify-start gap-1">
              <TabsTrigger value="hooks" className="gap-1.5">
                Hooks
                {hookCount !== null && hookCount > 0 && (
                  <Badge variant="neutral">{hookCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="jobs" className="gap-1.5">
                Jobs
                {jobCount !== null && jobCount > 0 && (
                  <Badge variant="neutral">{jobCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="workers" className="gap-1.5">
                Workers
                {failingWorkers > 0 ? (
                  <Badge variant="destructive">{failingWorkers}</Badge>
                ) : (
                  workerCount !== null &&
                  workerCount > 0 && (
                    <Badge variant="neutral">{workerCount}</Badge>
                  )
                )}
              </TabsTrigger>
              <TabsTrigger value="delivery">Delivery log</TabsTrigger>
              <TabsTrigger value="guards" className="gap-1.5">
                Guards
                {activeGuardCount !== null && activeGuardCount > 0 && (
                  <Badge variant="neutral">{activeGuardCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="extensions" className="gap-1.5">
                Tools & blocks
                {extensionCount !== null && extensionCount > 0 && (
                  <Badge variant="neutral">{extensionCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="api-keys" className="gap-1.5">
                API Keys
                {activeKeyCount !== null && activeKeyCount > 0 && (
                  <Badge variant="neutral">{activeKeyCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="security">Security</TabsTrigger>
              <TabsTrigger value="platform" className="gap-1.5">
                Platform
                {platform.data && (
                  <Badge variant="neutral">
                    {platform.data.optionalEnabled}/
                    {platform.data.optionalTotal}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>

            <div className="mt-4 grid gap-5">
              {tab === "hooks" && (
                <>
                  <HooksCard overview={overview.data} readOnly={readOnly} />
                  <RunsCard overview={overview.data} />
                </>
              )}
              {tab === "jobs" && <JobsSection readOnly={readOnly} />}
              {tab === "workers" && <WorkersSection />}
              {tab === "delivery" && (
                <DeliveryLogCard overview={overview.data} readOnly={readOnly} />
              )}
              {tab === "guards" && <GuardsCard overview={overview.data} />}
              {tab === "extensions" && (
                <>
                  <ToolsCard tools={overview.data.tools} />
                  <BlocksCard blocks={overview.data.blocks} />
                </>
              )}
              {tab === "api-keys" && (
                <AdminApiKeysSection readOnly={readOnly} />
              )}
              {tab === "security" && (
                <AdminSecuritySection readOnly={readOnly} />
              )}
              {tab === "platform" && <PlatformSection />}
            </div>
          </Tabs>
        )}
      </SettingsPage>
      <Dialog
        open={Boolean(search.run)}
        onOpenChange={(open) => {
          if (!open)
            void navigate({ search: (prev) => ({ ...prev, run: undefined }) });
        }}
      >
        <DialogContent className="max-w-[640px]">
          {search.run && (
            <RunDetail
              key={search.run}
              runId={search.run}
              readOnly={readOnly}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(search.log && !search.run)}
        onOpenChange={(open) => {
          if (!open)
            void navigate({ search: (prev) => ({ ...prev, log: undefined }) });
        }}
      >
        <DialogContent className="max-w-[640px]">
          {search.log && !search.run && (
            <EventDetail
              key={search.log}
              eventId={search.log}
              readOnly={readOnly}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
