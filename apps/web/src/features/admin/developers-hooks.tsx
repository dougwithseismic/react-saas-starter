/*
 * Admin → Developers — Hooks, hook runs (DataTable, 10/page) and run details
 * (PRD 105, PRD 157).
 */
import {
  type AppEventName,
  type DevelopersOverview,
  type HookAttempt,
  type HookRun,
  type HookRunStatus,
  hookLimits,
  hookRunDetailSchema,
  hookTestResultSchema,
} from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  DialogDescription,
  DialogTitle,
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
import { CodeXml, RotateCcw, ScrollText, Send } from "lucide-react";
import { useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import {
  eventLabel,
  nextTry,
  outcomeBadge,
  ReplayButton,
  runBadge,
  seconds,
  statusLabels,
  useRefresh,
} from "./developers-shared";
import { developersOptions, hookRunOptions, hookRunsOptions } from "./queries";

const example = `// apps/server/src/app/index.ts
import { defineApp } from "../modules/hooks/index.js";

export default defineApp({
  hooks: {
    "user.signed_up": [
      async function welcome({ user }, ctx) {
        await ctx.email.send("welcome", user.email, { name: user.name });
      },
    ],
  },
});`;

function FirstHook() {
  return (
    <div className="grid gap-3 px-1 py-2">
      <div className="grid justify-items-center gap-1.5 text-center">
        <CodeXml aria-hidden className="size-5 text-(--fr-text-muted)" />
        <p className="text-foreground">No hooks yet</p>
        <p className="max-w-[56ch] text-(--fr-text-muted) leading-[1.6]">
          List a function under an event in{" "}
          <code className="font-mono text-[12px]">
            apps/server/src/app/index.ts
          </code>{" "}
          and restart the server. It runs after that thing happens, retried for
          about a day if it throws, and every run shows here.
        </p>
      </div>
      <pre className="overflow-x-auto rounded-lg border border-(--fr-card-border) bg-(--fr-input) p-2.5 font-mono text-[12px] text-foreground leading-[1.6]">
        {example}
      </pre>
      <p className="text-(--fr-text-muted) leading-[1.6]">
        Try it with{" "}
        <code className="font-mono text-[12px]">
          pnpm hooks:fire user.signed_up
        </code>
        . The file ships with examples (a welcome email, a Slack message on a
        first payment, a sign-up guard) switched off.{" "}
        <a className="text-foreground underline" href="/docs/hooks">
          Read the docs
        </a>
      </p>
    </div>
  );
}

function SendTest({ event, hooks }: { event: AppEventName; hooks: number }) {
  const refresh = useRefresh();
  const navigate = useNavigate({ from: "/admin/developers" });
  const send = useMutation({
    mutationFn: () =>
      post("/api/admin/developers/test", hookTestResultSchema, { event }),
    onSuccess: (result) => {
      void refresh();
      toast.success(
        `Test sent to ${hooks} ${hooks === 1 ? "hook" : "hooks"}: it shows as a test below`,
      );
      const [only] = result.runs;
      void navigate({
        search:
          result.runs.length === 1 && only
            ? { tab: "hooks", run: only.id }
            : { tab: "hooks", event },
      });
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={send.isPending}
      onClick={() => send.mutate()}
    >
      <Send /> Send a test event
    </Button>
  );
}

export function HooksCard({
  overview,
  readOnly,
}: {
  overview: DevelopersOverview;
  readOnly: boolean;
}) {
  const hooked = overview.events.filter((event) => event.hooks.length);
  return (
    <SettingsCard
      title="Hooks"
      description={`Your code, run after each event is saved. A hook that throws is tried ${hookLimits.attempts} times over about a day; use ctx.event.id to skip work already done.`}
    >
      {hooked.length === 0 ? (
        <FirstHook />
      ) : (
        <ul aria-label="Hooks by event" className="grid">
          {hooked.map((event) => (
            <li
              key={event.name}
              aria-label={event.label}
              className="grid gap-2 border-(--fr-card-border) border-b py-3 first:pt-0.5 last:border-b-0 last:pb-0.5"
            >
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2 sm:flex-nowrap">
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-[550] text-foreground">
                      {event.label}
                    </span>
                    <code className="font-mono text-(--fr-text-muted) text-[12px]">
                      {event.name}
                    </code>
                  </span>
                  <span className="text-(--fr-text-muted)">
                    {event.sentWhen}
                  </span>
                </div>
                {!readOnly && (
                  <SendTest event={event.name} hooks={event.hooks.length} />
                )}
              </div>
              <ul
                aria-label={`Hooks on ${event.name}`}
                className="grid gap-1.5"
              >
                {event.hooks.map((hook) => {
                  const badge = hook.lastRun
                    ? runBadge({
                        ...hook.lastRun,
                        running: false,
                        attemptCount: 1,
                      })
                    : null;
                  return (
                    <li
                      key={hook.name}
                      aria-label={hook.name}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-(--fr-input) px-2.5 py-2"
                    >
                      <code className="min-w-0 truncate font-mono font-[550] text-[12px] text-foreground">
                        {hook.name}
                      </code>
                      <span className="text-(--fr-text-muted)">
                        times out after {seconds(hook.timeoutMs)}
                      </span>
                      <span className="flex flex-wrap items-center gap-2 sm:ml-auto">
                        {hook.failures > 0 && (
                          <Link
                            to="/admin/developers"
                            search={{
                              tab: "hooks",
                              event: event.name,
                              status: "failed",
                            }}
                            className="text-destructive hover:underline"
                          >
                            {hook.failures} failed in{" "}
                            {hookLimits.failureWindowDays} days
                          </Link>
                        )}
                        {hook.lastRun && badge ? (
                          <Link
                            to="/admin/developers"
                            search={{ tab: "hooks", run: hook.lastRun.id }}
                            className="flex items-center gap-1.5 text-(--fr-text-muted) hover:text-foreground"
                          >
                            <Badge variant={badge.variant}>{badge.label}</Badge>
                            {relativeTime(hook.lastRun.at)}
                          </Link>
                        ) : (
                          <span className="text-(--fr-text-muted)">
                            Hasn't run yet
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <details className="group border-(--fr-card-border) border-t pt-2.5">
        <summary className="cursor-pointer text-(--fr-text-muted) hover:text-foreground">
          The {overview.events.length} events you can hook
        </summary>
        <ul aria-label="Events" className="mt-2 grid gap-2">
          {overview.events.map((event) => (
            <li key={event.name} className="grid gap-0.5">
              <span className="flex flex-wrap items-center gap-2">
                <code className="font-mono text-[12px] text-foreground">
                  {event.name}
                </code>
                {event.webhook && <Badge variant="outline">Webhook too</Badge>}
              </span>
              <span className="text-(--fr-text-muted)">{event.sentWhen}</span>
            </li>
          ))}
        </ul>
      </details>
    </SettingsCard>
  );
}

const runHelper = createDataTableColumnHelper<HookRun>();

export function RunsCard({ overview }: { overview: DevelopersOverview }) {
  const search = useSearch({ from: "/admin/developers" });
  const navigate = useNavigate({ from: "/admin/developers" });
  const runs = useQuery(
    hookRunsOptions({ event: search.event, status: search.status }),
  );
  const filtered = Boolean(search.event || search.status);

  const columns = useMemo(
    () => [
      runHelper.accessor("hook", {
        header: "Hook",
        cell: (info) => {
          const run = info.row.original;
          return (
            <Link
              to="/admin/developers"
              search={(prev) => ({ ...prev, run: run.id })}
              aria-label={`${run.hook} on ${run.event}`}
              onClick={(event) => event.stopPropagation()}
              className="flex flex-wrap items-center gap-1.5 text-foreground hover:underline"
            >
              <code className="font-mono font-[550] text-[12px]">
                {run.hook}
              </code>
              {run.test && <Badge variant="outline">Test</Badge>}
              {run.replay && <Badge variant="outline">Replay</Badge>}
            </Link>
          );
        },
      }),
      runHelper.accessor("event", {
        header: "Event",
        cell: (info) => (
          <span className="text-(--fr-text-muted)">
            {eventLabel(info.getValue())}
          </span>
        ),
      }),
      runHelper.accessor("attemptCount", {
        header: "Attempts",
        cell: (info) => {
          const run = info.row.original;
          const retry = nextTry(run);
          return (
            <span className="tabular-nums text-(--fr-text-muted)">
              {run.attemptCount}{" "}
              {run.attemptCount === 1 ? "attempt" : "attempts"}
              {retry ? ` · next ${retry}` : ""}
            </span>
          );
        },
      }),
      runHelper.accessor("createdAt", {
        header: "Started",
        cell: (info) => (
          <span className="tabular-nums text-(--fr-text-muted)">
            {relativeTime(info.getValue())}
          </span>
        ),
      }),
      runHelper.accessor("status", {
        header: "Status",
        cell: (info) => {
          const badge = runBadge(info.row.original);
          return <Badge variant={badge.variant}>{badge.label}</Badge>;
        },
      }),
    ],
    [],
  );

  const rows = runs.data?.runs ?? [];

  return (
    <SettingsCard
      title="Runs"
      description={`The latest ${hookLimits.recentRuns}, newest first, kept for ${hookLimits.retentionDays} days. Open one for its payload and every attempt.`}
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
          ariaLabel="Runs"
          searchPlaceholder="Search hook runs…"
          globalFilterFn={(run, query) =>
            run.hook.toLowerCase().includes(query) ||
            run.event.toLowerCase().includes(query) ||
            eventLabel(run.event).toLowerCase().includes(query) ||
            run.status.toLowerCase().includes(query)
          }
          onRowClick={(run) =>
            void navigate({ search: (prev) => ({ ...prev, run: run.id }) })
          }
          isRowSelected={(run) => search.run === run.id}
          toolbar={
            <>
              <Select
                value={search.event ?? "all"}
                onValueChange={(value) =>
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      tab: "hooks",
                      event:
                        value === "all" ? undefined : (value as AppEventName),
                    }),
                  })
                }
              >
                <SelectTrigger aria-label="Event" className="w-auto min-w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All events</SelectItem>
                  {overview.events.map((event) => (
                    <SelectItem key={event.name} value={event.name}>
                      {event.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={search.status ?? "all"}
                onValueChange={(value) =>
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      tab: "hooks",
                      status:
                        value === "all" ? undefined : (value as HookRunStatus),
                    }),
                  })
                }
              >
                <SelectTrigger aria-label="Status" className="w-auto min-w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any status</SelectItem>
                  {(Object.keys(statusLabels) as HookRunStatus[]).map(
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
                  ? "Try another event or status."
                  : "Each time a hook runs it shows here, with every attempt."
              }
            />
          }
        />
      )}
    </SettingsCard>
  );
}

function AttemptLine({
  attempt,
  latest,
}: {
  attempt: HookAttempt;
  latest: boolean;
}) {
  const badge = outcomeBadge[attempt.outcome];
  const frames = attempt.stack?.split("\n").slice(1).join("\n").trim();
  return (
    <li className="grid gap-1 py-2">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-[550] text-foreground">
          Attempt {attempt.attempt}
          {attempt.manual ? " (Retry now)" : ""}
        </span>
        <Badge variant={badge.variant}>{badge.label}</Badge>
        <span className="text-(--fr-text-muted)">
          {relativeTime(attempt.createdAt)} · {attempt.durationMs} ms
        </span>
      </span>
      {attempt.error && (
        <span className="break-words text-destructive">{attempt.error}</span>
      )}
      {frames && (
        <details open={latest}>
          <summary className="cursor-pointer text-(--fr-text-muted) hover:text-foreground">
            Stack trace
          </summary>
          <pre className="mt-1 max-h-40 overflow-auto rounded-md bg-(--fr-input) p-2 font-mono text-(--fr-text-muted) text-[11px] leading-[1.6]">
            {frames}
          </pre>
        </details>
      )}
    </li>
  );
}

export function RunDetail({
  runId,
  readOnly,
}: {
  runId: string;
  readOnly: boolean;
}) {
  const refresh = useRefresh();
  const queryClient = useQueryClient();
  const run = useQuery(hookRunOptions(runId));
  const overview = useQuery(developersOptions);
  const retry = useMutation({
    mutationFn: () =>
      post(
        `/api/admin/developers/runs/${encodeURIComponent(runId)}/retry`,
        hookRunDetailSchema,
        undefined,
      ),
    onSuccess: async (detail) => {
      const { queryKey } = hookRunOptions(runId);
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, detail);
      void refresh();
      toast.success("Running it again");
    },
    onError: (error) => toast.error(error.message),
  });
  if (run.isPending || run.isError)
    return (
      <>
        <DialogTitle className="sr-only">Hook run</DialogTitle>
        {run.isPending ? (
          <Loading />
        ) : (
          <QueryError error={run.error} retry={() => run.refetch()} />
        )}
      </>
    );
  const detail = run.data;
  const badge = runBadge(detail);
  const hooked = Boolean(
    overview.data?.events.find((event) => event.name === detail.event)?.hooks
      .length,
  );
  return (
    <div className="grid min-w-0 gap-3">
      <div className="grid gap-1">
        <DialogTitle className="flex flex-wrap items-center gap-2">
          <code className="font-mono">{detail.hook}</code>
          <Badge variant={badge.variant}>{badge.label}</Badge>
          {detail.test && <Badge variant="outline">Test</Badge>}
          {detail.replay && <Badge variant="outline">Replay</Badge>}
        </DialogTitle>
        <DialogDescription>
          On {eventLabel(detail.event)} ({detail.event}),{" "}
          {relativeTime(detail.occurredAt)}.
          {nextTry(detail) ? ` Tries again ${nextTry(detail)}.` : ""}
        </DialogDescription>
      </div>
      <div className="flex flex-wrap gap-2">
        {!readOnly && detail.canRetry && (
          <Button
            size="sm"
            loading={retry.isPending}
            onClick={() => retry.mutate()}
          >
            <RotateCcw /> Retry now
          </Button>
        )}
        {!readOnly && hooked && (
          <ReplayButton
            eventId={detail.eventId}
            event={detail.event}
            label="Replay event"
          />
        )}
        <Button size="sm" variant="ghost" asChild>
          <Link
            to="/admin/developers"
            search={(prev) => ({
              ...prev,
              run: undefined,
              log: detail.eventId,
            })}
          >
            <ScrollText /> Everything that read it
          </Link>
        </Button>
      </div>
      <section aria-label="Attempts" className="grid gap-1">
        <h3 className="font-[550] text-[13px] text-foreground">
          Attempts, newest first
        </h3>
        {detail.attempts.length ? (
          <ol className="grid divide-y divide-(--fr-card-border)">
            {[...detail.attempts].reverse().map((attempt, index) => (
              <AttemptLine
                key={attempt.id}
                attempt={attempt}
                latest={index === 0}
              />
            ))}
          </ol>
        ) : (
          <p className="text-(--fr-text-muted)">
            {detail.running ? "Running now…" : "Not tried yet."}
          </p>
        )}
      </section>
      <section aria-label="Payload" className="grid gap-1">
        <h3 className="font-[550] text-[13px] text-foreground">Payload</h3>
        {detail.payload ? (
          <pre className="max-h-72 overflow-auto rounded-lg border border-(--fr-card-border) bg-(--fr-input) p-2.5 font-mono text-[12px] text-foreground leading-[1.6]">
            {JSON.stringify(detail.payload, null, 2)}
          </pre>
        ) : (
          <p className="text-(--fr-text-muted)">
            Payloads and errors are shown to admins only.
          </p>
        )}
      </section>
    </div>
  );
}
