/*
 * Admin → Developers — Jobs and Job runs (PRD 105, part B; PRD 157):
 * scheduled jobs in apps/server/src/app/index.ts with a TanStack DataTable
 * run log (10 rows per page, pagination, sorting, search, job/status filters
 * and inline error/stack disclosure).
 */
import {
  type AppJob,
  type JobRun,
  type JobRunStatus,
  jobLimits,
  jobRunSchema,
} from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { CalendarClock, Play, ScrollText, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { adminKey, jobRunsOptions, jobsOptions } from "./queries";

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;
const when = (at: string) =>
  new Date(at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

const statusBadge = {
  running: { label: "Running", variant: "tint" },
  succeeded: { label: "Succeeded", variant: "success" },
  failed: { label: "Failed", variant: "destructive" },
  timed_out: { label: "Timed out", variant: "destructive" },
} as const;

const statusLabels: Record<JobRunStatus, string> = {
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  timed_out: "Timed out",
};

const example = `// apps/server/src/app/index.ts
export default defineApp({
  jobs: {
    nightlyCleanup: {
      cron: "0 3 * * *", // every day at 03:00 UTC
      async run(ctx) {
        ctx.logger.info({ due: ctx.job.dueAt }, "Cleaning up");
      },
    },
  },
});`;

function FirstJob() {
  return (
    <div className="grid gap-3 px-1 py-2">
      <div className="grid justify-items-center gap-1.5 text-center">
        <CalendarClock aria-hidden className="size-5 text-(--fr-text-muted)" />
        <p className="text-foreground">No jobs yet</p>
        <p className="max-w-[56ch] text-(--fr-text-muted) leading-[1.6]">
          Give a function a cron schedule under <code>jobs</code> in{" "}
          <code className="font-mono text-[12px]">
            apps/server/src/app/index.ts
          </code>{" "}
          and restart the server. It runs once per due time across all your
          servers, and every run shows here.
        </p>
      </div>
      <pre className="overflow-x-auto rounded-lg border border-(--fr-card-border) bg-(--fr-input) p-2.5 font-mono text-[12px] text-foreground leading-[1.6]">
        {example}
      </pre>
      <p className="text-(--fr-text-muted) leading-[1.6]">
        Run one now with{" "}
        <code className="font-mono text-[12px]">
          pnpm jobs:run nightlyCleanup
        </code>
        . The file ships with an example (last week's sign-ups to Slack every
        Monday) switched off.
      </p>
    </div>
  );
}

function RunNow({ job, running }: { job: string; running: boolean }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: "/admin/developers" });
  const run = useMutation({
    mutationFn: () =>
      post(
        `/api/admin/developers/jobs/${encodeURIComponent(job)}/run`,
        jobRunSchema,
        undefined,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: [...adminKey, "developers", "jobs"],
      });
      void queryClient.invalidateQueries({
        queryKey: [...adminKey, "developers", "job-runs"],
      });
      toast.success(`Running ${job} now: it shows below, marked manual`);
      void navigate({
        search: (prev) => ({
          ...prev,
          tab: "jobs",
          job,
          jobStatus: undefined,
        }),
      });
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={running}
      loading={run.isPending}
      onClick={() => run.mutate()}
    >
      <Play /> Run now
    </Button>
  );
}

function JobsCard({ jobs, readOnly }: { jobs: AppJob[]; readOnly: boolean }) {
  return (
    <SettingsCard
      title="Jobs"
      description="Your code, run on a schedule, once per due time across all your servers. A job that throws runs again at its next due time, never sooner. One that fell due while every server was down runs once when one starts, and one still going at its next due time runs once, late, when it ends."
    >
      {jobs.length === 0 ? (
        <FirstJob />
      ) : (
        <ul aria-label="Jobs" className="grid">
          {jobs.map((job) => {
            const last = job.lastRun ? statusBadge[job.lastRun.status] : null;
            return (
              <li
                key={job.name}
                aria-label={job.name}
                className="grid gap-2 border-(--fr-card-border) border-b py-3 first:pt-0.5 last:border-b-0 last:pb-0.5"
              >
                <div className="flex flex-wrap items-start gap-x-3 gap-y-2 sm:flex-nowrap">
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <code className="min-w-0 break-all font-mono font-[550] text-[12px] text-foreground">
                        {job.name}
                      </code>
                      <code className="font-mono text-(--fr-text-muted) text-[12px]">
                        {job.cron}
                      </code>
                      {job.running && <Badge variant="tint">Running</Badge>}
                    </span>
                    <span className="text-foreground">{job.schedule}</span>
                    {job.scheduleMismatch ? (
                      <span
                        role="status"
                        className="flex items-start gap-1.5 text-(--fr-warning)"
                      >
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                        <span>
                          The database has another server's schedule for this
                          job,{" "}
                          <code className="font-mono text-[12px]">
                            {job.scheduleMismatch.cron}
                          </code>{" "}
                          ({job.scheduleMismatch.timeZone}), from an older or
                          newer deploy. This server doesn't run it until it
                          writes its own back, within{" "}
                          {jobLimits.scheduleHealMs / 60_000} minutes if no
                          server writes the other again.
                        </span>
                      </span>
                    ) : (
                      <span className="text-(--fr-text-muted)">
                        Next{" "}
                        {job.nextRunAt
                          ? `${relativeTime(job.nextRunAt)} (${when(job.nextRunAt)})`
                          : "once a server has started"}{" "}
                        · times out after {seconds(job.timeoutMs)}
                      </span>
                    )}
                  </div>
                  {!readOnly && <RunNow job={job.name} running={job.running} />}
                </div>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {job.lastRun && last ? (
                    <Link
                      to="/admin/developers"
                      search={(prev) => ({
                        ...prev,
                        tab: "jobs",
                        job: job.name,
                      })}
                      className="flex items-center gap-1.5 text-(--fr-text-muted) hover:text-foreground"
                    >
                      Last run
                      <Badge variant={last.variant}>{last.label}</Badge>
                      {job.lastRun.manual && (
                        <Badge variant="outline">Manual</Badge>
                      )}
                      {relativeTime(job.lastRun.at)}
                    </Link>
                  ) : (
                    <span className="text-(--fr-text-muted)">
                      Hasn't run yet
                    </span>
                  )}
                  {job.failures > 0 && (
                    <Link
                      to="/admin/developers"
                      search={(prev) => ({
                        ...prev,
                        tab: "jobs",
                        job: job.name,
                        jobStatus: "failed",
                      })}
                      className="text-destructive hover:underline"
                    >
                      {job.failures} failed in {jobLimits.failureWindowDays}{" "}
                      days
                    </Link>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </SettingsCard>
  );
}

const jobRunHelper = createDataTableColumnHelper<JobRun>();

function JobRunDetailRow({
  run,
  readOnly,
}: {
  run: JobRun;
  readOnly: boolean;
}) {
  const frames = run.stack?.split("\n").slice(1).join("\n").trim();
  const failed = run.status === "failed" || run.status === "timed_out";
  if (!run.error && !frames && !run.stillGoing && !(failed && readOnly)) {
    return null;
  }
  return (
    <div className="grid gap-1 pt-1">
      {run.error && (
        <span className="break-words text-destructive">{run.error}</span>
      )}
      {frames && (
        <details>
          <summary className="cursor-pointer text-(--fr-text-muted) hover:text-foreground">
            Stack trace
          </summary>
          <pre className="mt-1 max-h-40 overflow-auto rounded-md bg-(--fr-input) p-2 font-mono text-(--fr-text-muted) text-[11px] leading-[1.6]">
            {frames}
          </pre>
        </details>
      )}
      {run.stillGoing && (
        <span className="text-(--fr-text-muted)">
          Its code is still going past the time limit, so the job stays held and
          nothing starts a second copy until it ends.
        </span>
      )}
      {failed && readOnly && (
        <span className="text-(--fr-text-muted)">
          Errors are shown to admins only.
        </span>
      )}
    </div>
  );
}

function JobRunsCard({
  jobs,
  readOnly,
}: {
  jobs: AppJob[];
  readOnly: boolean;
}) {
  const search = useSearch({ from: "/admin/developers" });
  const navigate = useNavigate({ from: "/admin/developers" });
  const runs = useQuery(
    jobRunsOptions({ job: search.job, status: search.jobStatus }),
  );
  const filtered = Boolean(search.job || search.jobStatus);

  const columns = useMemo(
    () => [
      jobRunHelper.accessor("job", {
        header: "Job",
        cell: (info) => {
          const run = info.row.original;
          return (
            <span className="flex flex-wrap items-center gap-1.5">
              <code className="font-mono font-[550] text-[12px] text-foreground">
                {run.job}
              </code>
              {run.manual && <Badge variant="outline">Manual</Badge>}
              {run.stillGoing && <Badge variant="tint">Still going</Badge>}
            </span>
          );
        },
      }),
      jobRunHelper.accessor("startedAt", {
        header: "Started",
        cell: (info) => {
          const run = info.row.original;
          return (
            <span className="tabular-nums text-(--fr-text-muted)">
              {relativeTime(run.startedAt)}
              {run.manual ? "" : ` · due ${when(run.dueAt)}`}
            </span>
          );
        },
      }),
      jobRunHelper.accessor("durationMs", {
        header: "Duration",
        cell: (info) => {
          const value = info.getValue();
          return (
            <span className="tabular-nums text-(--fr-text-muted)">
              {value !== null ? `${value} ms` : "—"}
            </span>
          );
        },
      }),
      jobRunHelper.accessor("status", {
        header: "Status",
        cell: (info) => {
          const badge = statusBadge[info.getValue()];
          return <Badge variant={badge.variant}>{badge.label}</Badge>;
        },
      }),
    ],
    [],
  );

  const rows = runs.data?.runs ?? [];

  return (
    <SettingsCard
      title="Job runs"
      description={`The latest ${jobLimits.recentRuns}, newest first, kept for ${jobLimits.retentionDays} days. Showing 10 per page; manual runs came from Run now or pnpm jobs:run.`}
    >
      {runs.isPending ? (
        <Loading />
      ) : runs.isError ? (
        <QueryError error={runs.error} retry={() => runs.refetch()} />
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          pageSize={10}
          dense
          ariaLabel="Job runs"
          searchPlaceholder="Search job runs…"
          globalFilterFn={(run, query) =>
            run.job.toLowerCase().includes(query) ||
            run.status.toLowerCase().includes(query) ||
            (run.error?.toLowerCase().includes(query) ?? false)
          }
          renderSubRow={(run) => {
            const detail = JobRunDetailRow({ run, readOnly });
            return detail;
          }}
          toolbar={
            <>
              <Select
                value={search.job ?? "all"}
                onValueChange={(value) =>
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      tab: "jobs",
                      job: value === "all" ? undefined : value,
                    }),
                  })
                }
              >
                <SelectTrigger aria-label="Job" className="w-auto min-w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All jobs</SelectItem>
                  {jobs.map((job) => (
                    <SelectItem key={job.name} value={job.name}>
                      {job.name}
                    </SelectItem>
                  ))}
                  {search.job &&
                    !jobs.some((job) => job.name === search.job) && (
                      <SelectItem value={search.job}>{search.job}</SelectItem>
                    )}
                </SelectContent>
              </Select>
              <Select
                value={search.jobStatus ?? "all"}
                onValueChange={(value) =>
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      tab: "jobs",
                      jobStatus:
                        value === "all" ? undefined : (value as JobRunStatus),
                    }),
                  })
                }
              >
                <SelectTrigger
                  aria-label="Job status"
                  className="w-auto min-w-36"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any status</SelectItem>
                  {(Object.keys(statusLabels) as JobRunStatus[]).map(
                    (status) => (
                      <SelectItem key={status} value={status}>
                        {statusLabels[status]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </>
          }
          emptyState={
            <EmptyState
              icon={<ScrollText aria-hidden />}
              title={filtered ? "No runs match" : "No runs yet"}
              description={
                filtered
                  ? "Try another job or status."
                  : "Each time a job runs it shows here, with how long it took and any error."
              }
            />
          }
        />
      )}
    </SettingsCard>
  );
}

/** Jobs and their run log, mounted on Admin → Developers (Jobs tab). */
export function JobsSection({ readOnly }: { readOnly: boolean }) {
  const jobs = useQuery(jobsOptions);
  if (jobs.isPending) return <Loading />;
  if (jobs.isError)
    return <QueryError error={jobs.error} retry={() => jobs.refetch()} />;
  return (
    <>
      <JobsCard jobs={jobs.data.jobs} readOnly={readOnly} />
      <JobRunsCard jobs={jobs.data.jobs} readOnly={readOnly} />
    </>
  );
}
