/*
 * Admin → Developers (PRD 105): the hooks, guards and jobs written in
 * apps/server/src/app/index.ts, and how each run went. The code is the
 * developer's, so nothing here edits it: admins send a test event, retry a
 * failed run, replay an event from the outbox or run a job now; viewers
 * read it all but payloads and errors. The open run and the lists' filters
 * are in the URL (?run=, ?event=, ?status=, ?outbox=, ?job=, ?jobStatus=).
 */
import {
  type AppEventName,
  appEvents,
  type DevelopersOverview,
  type HookAttempt,
  type HookRun,
  type HookRunStatus,
  hookLimits,
  hookReplayResultSchema,
  hookRunDetailSchema,
  hookTestResultSchema,
  isReadOnly,
  type OutboxEvent,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  SettingsPage,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  CodeXml,
  History,
  Inbox,
  RotateCcw,
  ScrollText,
  Send,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { sessionOptions } from "../auth/queries";
import { JobsSection } from "./developers-jobs";
import {
  adminKey,
  developersOptions,
  hookRunOptions,
  hookRunsOptions,
  outboxOptions,
} from "./queries";

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;
const eventLabel = (name: AppEventName) => appEvents[name]?.label ?? name;

function runBadge(run: Pick<HookRun, "status" | "running" | "attemptCount">) {
  if (run.running) return { label: "Running", variant: "tint" } as const;
  if (run.status === "succeeded")
    return { label: "Succeeded", variant: "success" } as const;
  if (run.status === "failed")
    return { label: "Failed", variant: "destructive" } as const;
  return run.attemptCount
    ? ({ label: "Retrying", variant: "warning" } as const)
    : ({ label: "Waiting", variant: "neutral" } as const);
}

/** When a run that failed tries again by its schedule, or null. */
const nextTry = (
  run: Pick<HookRun, "status" | "running" | "attemptCount" | "nextAttemptAt">,
) =>
  run.status === "pending" &&
  !run.running &&
  run.nextAttemptAt &&
  run.attemptCount
    ? relativeTime(run.nextAttemptAt)
    : null;

const outcomeBadge = {
  succeeded: { label: "Succeeded", variant: "success" },
  failed: { label: "Threw", variant: "destructive" },
  timed_out: { label: "Timed out", variant: "destructive" },
} as const;

const statusLabels: Record<HookRunStatus, string> = {
  pending: "Waiting or retrying",
  succeeded: "Succeeded",
  failed: "Failed",
};

/** The overview, the runs lists and the outbox; an open run polls itself. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: developersOptions.queryKey,
        exact: true,
      }),
      queryClient.invalidateQueries({
        queryKey: [...adminKey, "developers", "runs"],
      }),
      queryClient.invalidateQueries({
        queryKey: [...adminKey, "developers", "outbox"],
      }),
    ]);
}

/**
 * Replays an event to the hooks registered for it now: a new run each,
 * marked as a replay. The first runs stay as they were; no webhook goes.
 */
function useReplay(eventId: string) {
  const refresh = useRefresh();
  const navigate = useNavigate({ from: "/admin/developers" });
  return useMutation({
    mutationFn: () =>
      post(
        `/api/admin/developers/events/${encodeURIComponent(eventId)}/replay`,
        hookReplayResultSchema,
        undefined,
      ),
    onSuccess: (result) => {
      void refresh();
      const hooks = result.runs.length;
      toast.success(
        `Replayed to ${hooks} ${hooks === 1 ? "hook" : "hooks"}: ${hooks === 1 ? "it shows" : "they show"} as a replay`,
      );
      const [only] = result.runs;
      void navigate({
        search: (prev) =>
          hooks === 1 && only
            ? { ...prev, run: only.id }
            : {
                ...prev,
                run: undefined,
                event: only?.event,
                status: undefined,
              },
      });
    },
    onError: (error) => toast.error(error.message),
  });
}

const listNames = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/**
 * Replay, after a confirmation naming the hooks that will run and saying
 * that what they do happens again; plainly so for an event raised once.
 */
function ReplayButton({
  eventId,
  event,
  once,
  hooks,
  label,
}: {
  eventId: string;
  event: AppEventName;
  once: boolean;
  hooks: string[];
  label: string;
}) {
  const replay = useReplay(eventId);
  const [open, setOpen] = useState(false);
  const many = hooks.length === 1 ? "hook" : "hooks";
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className="justify-self-start"
        loading={replay.isPending}
        onClick={() => setOpen(true)}
      >
        <History /> {label}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogTitle>Replay “{eventLabel(event)}”?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="grid gap-2">
              <p>
                It runs again in {hooks.length === 1 ? "the" : "these"} {many}{" "}
                registered for it now:{" "}
                <code className="font-mono text-[12px]">
                  {listNames(hooks)}
                </code>
                , each as a new run marked as a replay.
              </p>
              <p>
                Whatever they do happens again: emails are sent again and other
                services are called again. Webhooks aren't sent again.
              </p>
              {once && (
                <p className="font-[550] text-foreground">
                  Your app raises {event} only once for the same thing (an
                  organisation's first payment, an order's payment), so its
                  hooks may count on running once for it. A replay runs them
                  again anyway.
                </p>
              )}
              <p>
                An event can be replayed {hookLimits.replaysPerEvent} times, one
                replay at a time.
              </p>
            </div>
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => replay.mutate()}>
              Replay to {hooks.length} {many}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const tally = (runs: OutboxEvent["runs"]) =>
  [
    runs.succeeded && `${runs.succeeded} succeeded`,
    runs.failed && `${runs.failed} failed`,
    runs.pending && `${runs.pending} waiting or retrying`,
  ]
    .filter(Boolean)
    .join(" · ") || "No hook ran on it";

/** The outbox: every event the app raised lately, to replay one. */
function OutboxCard({
  overview,
  readOnly,
}: {
  overview: DevelopersOverview;
  readOnly: boolean;
}) {
  const search = useSearch({ from: "/admin/developers" });
  const navigate = useNavigate({ from: "/admin/developers" });
  const events = useQuery(outboxOptions({ event: search.outbox }));
  const hooked = new Map(
    overview.events
      .filter((event) => event.hooks.length)
      .map((event) => [event.name, event.hooks.map((hook) => hook.name)]),
  );
  return (
    <SettingsCard
      title="Events"
      description={`The latest ${hookLimits.recentRuns} events your app raised, hooked or not, kept for ${hookLimits.retentionDays} days. Replay one to run the hooks registered for it now again: each makes a new run marked as a replay, the first runs stay as they were, and no webhook is sent again. What the hooks do (an email, a call to another service) happens again.`}
    >
      <div className="flex flex-wrap gap-2">
        <Select
          value={search.outbox ?? "all"}
          onValueChange={(value) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                outbox: value === "all" ? undefined : (value as AppEventName),
              }),
            })
          }
        >
          <SelectTrigger aria-label="Outbox event" className="w-auto min-w-40">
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
      </div>
      {events.isPending ? (
        <Loading />
      ) : events.isError ? (
        <QueryError error={events.error} retry={() => events.refetch()} />
      ) : events.data.events.length === 0 ? (
        <EmptyState
          icon={<Inbox aria-hidden />}
          title={search.outbox ? "No events match" : "No events yet"}
          description={
            search.outbox
              ? "Try another event."
              : "Each time something happens in your app, the event shows here."
          }
        />
      ) : (
        <ul aria-label="Outbox" className="grid">
          {events.data.events.map((event) => (
            <li
              key={event.id}
              aria-label={`${event.name} ${event.id}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-(--fr-card-border) border-b py-2 last:border-b-0"
            >
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-[550] text-foreground">
                    {eventLabel(event.name)}
                  </span>
                  <code className="font-mono text-(--fr-text-muted) text-[12px]">
                    {event.name}
                  </code>
                  {event.test && <Badge variant="outline">Test</Badge>}
                </span>
                <span className="text-(--fr-text-muted)">
                  {relativeTime(event.occurredAt)} · {tally(event.runs)}
                  {event.replays
                    ? ` · replayed to ${event.replays} ${event.replays === 1 ? "run" : "runs"}`
                    : ""}
                </span>
              </span>
              {!readOnly && hooked.has(event.name) && (
                <ReplayButton
                  eventId={event.id}
                  event={event.name}
                  once={event.once}
                  hooks={hooked.get(event.name) ?? []}
                  label="Replay"
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}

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

/** No hook yet: what one looks like and how to try it. */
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
        search: result.runs.length === 1 && only ? { run: only.id } : { event },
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

function HooksCard({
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
                            search={{ event: event.name, status: "failed" }}
                            className="text-destructive hover:underline"
                          >
                            {hook.failures} failed in{" "}
                            {hookLimits.failureWindowDays} days
                          </Link>
                        )}
                        {hook.lastRun && badge ? (
                          <Link
                            to="/admin/developers"
                            search={{ run: hook.lastRun.id }}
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

function GuardsCard({ overview }: { overview: DevelopersOverview }) {
  return (
    <SettingsCard
      title="Guards"
      description={`Your code, asked before the change. It can say no with a message the person sees. A guard that throws or takes over ${seconds(hookLimits.guardTimeoutMs)} says no too, with a plain "try again shortly": a broken gate stays shut.`}
    >
      <ul aria-label="Guards" className="grid">
        {overview.guards.map((guard) => (
          <li
            key={guard.name}
            aria-label={guard.label}
            className="grid gap-1.5 border-(--fr-card-border) border-b py-3 first:pt-0.5 last:border-b-0 last:pb-0.5"
          >
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
                <ShieldCheck aria-hidden />
              </span>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-[550] text-foreground">
                    {guard.label}
                  </span>
                  <code className="font-mono text-(--fr-text-muted) text-[12px]">
                    {guard.name}
                  </code>
                  <Badge variant={guard.registered ? "success" : "neutral"}>
                    {guard.registered ? "On" : "None"}
                  </Badge>
                </span>
                <span className="text-(--fr-text-muted)">
                  Given{" "}
                  <code className="font-mono text-[12px]">{`{ ${guard.input} }`}</code>
                </span>
                {(guard.registered ||
                  guard.refusals > 0 ||
                  guard.failures > 0) && (
                  <span className="text-(--fr-text-muted)">
                    In the last {hookLimits.failureWindowDays} days:{" "}
                    {guard.refusals} refused
                    {guard.failures ? (
                      <span className="text-destructive">
                        , {guard.failures} failed
                      </span>
                    ) : null}
                  </span>
                )}
              </div>
            </div>
            {guard.recent.length > 0 && (
              <details className="sm:pl-11">
                <summary className="cursor-pointer text-(--fr-text-muted) hover:text-foreground">
                  Latest refusals
                </summary>
                <ol className="mt-1 grid divide-y divide-(--fr-card-border)">
                  {guard.recent.map((refusal) => (
                    <li key={refusal.id} className="grid gap-0.5 py-1.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            refusal.outcome === "failed"
                              ? "destructive"
                              : "neutral"
                          }
                        >
                          {refusal.outcome === "failed" ? "Failed" : "Refused"}
                        </Badge>
                        <span className="text-foreground">
                          “{refusal.message}”
                        </span>
                        <span className="text-(--fr-text-muted)">
                          {relativeTime(refusal.createdAt)} ·{" "}
                          {refusal.durationMs} ms
                        </span>
                      </span>
                      {refusal.error && (
                        <span className="text-destructive">
                          {refusal.error}
                        </span>
                      )}
                      {refusal.input && (
                        <code className="block truncate text-(--fr-text-muted) text-[12px]">
                          {JSON.stringify(refusal.input)}
                        </code>
                      )}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}

function RunsCard({ overview }: { overview: DevelopersOverview }) {
  const search = useSearch({ from: "/admin/developers" });
  const navigate = useNavigate({ from: "/admin/developers" });
  const runs = useQuery(
    hookRunsOptions({ event: search.event, status: search.status }),
  );
  const filtered = Boolean(search.event || search.status);
  return (
    <SettingsCard
      title="Runs"
      description={`The latest ${hookLimits.recentRuns}, newest first, kept for ${hookLimits.retentionDays} days. Open one for its payload and every attempt.`}
    >
      <div className="flex flex-wrap gap-2">
        <Select
          value={search.event ?? "all"}
          onValueChange={(value) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                event: value === "all" ? undefined : (value as AppEventName),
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
                status: value === "all" ? undefined : (value as HookRunStatus),
              }),
            })
          }
        >
          <SelectTrigger aria-label="Status" className="w-auto min-w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any status</SelectItem>
            {(Object.keys(statusLabels) as HookRunStatus[]).map((status) => (
              <SelectItem key={status} value={status}>
                {statusLabels[status]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {runs.isPending ? (
        <Loading />
      ) : runs.isError ? (
        <QueryError error={runs.error} retry={() => runs.refetch()} />
      ) : runs.data.runs.length === 0 ? (
        <EmptyState
          icon={<ScrollText aria-hidden />}
          title={filtered ? "No runs match" : "No runs yet"}
          description={
            filtered
              ? "Try another event or status."
              : "Each time a hook runs it shows here, with every attempt."
          }
        />
      ) : (
        <ul aria-label="Runs" className="grid">
          {runs.data.runs.map((run) => {
            const badge = runBadge(run);
            return (
              <li
                key={run.id}
                className="border-(--fr-card-border) border-b last:border-b-0"
              >
                <Link
                  to="/admin/developers"
                  search={(prev) => ({ ...prev, run: run.id })}
                  aria-label={`${run.hook} on ${run.event}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-1 py-2 hover:bg-(--fr-input)"
                >
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <code className="font-mono font-[550] text-[12px] text-foreground">
                        {run.hook}
                      </code>
                      <span className="text-(--fr-text-muted)">
                        on {eventLabel(run.event)}
                      </span>
                      {run.test && <Badge variant="outline">Test</Badge>}
                      {run.replay && <Badge variant="outline">Replay</Badge>}
                    </span>
                    <span className="text-(--fr-text-muted)">
                      {relativeTime(run.createdAt)} · {run.attemptCount}{" "}
                      {run.attemptCount === 1 ? "attempt" : "attempts"}
                      {nextTry(run) ? ` · next ${nextTry(run)}` : ""}
                    </span>
                  </span>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </Link>
              </li>
            );
          })}
        </ul>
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
  // The stack's first line repeats the error shown above it.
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

function RunDetail({ runId, readOnly }: { runId: string; readOnly: boolean }) {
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
      // The answer is the run as it now stands (a read already on its way
      // would bring the run as it was); the lists catch up.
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
  const hooks =
    overview.data?.events
      .find((event) => event.name === detail.event)
      ?.hooks.map((hook) => hook.name) ?? [];
  const hooked = hooks.length > 0;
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
      {!readOnly && (detail.canRetry || hooked) && (
        <div className="flex flex-wrap gap-2">
          {detail.canRetry && (
            <Button
              size="sm"
              loading={retry.isPending}
              onClick={() => retry.mutate()}
            >
              <RotateCcw /> Retry now
            </Button>
          )}
          {hooked && (
            <ReplayButton
              eventId={detail.eventId}
              event={detail.event}
              once={detail.once}
              hooks={hooks}
              label="Replay event"
            />
          )}
        </div>
      )}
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

export default function AdminDevelopersPage() {
  const overview = useQuery(developersOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const search = useSearch({ from: "/admin/developers" });
  const navigate = useNavigate({ from: "/admin/developers" });
  return (
    <div className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Developers"
        description="Run your own code when things happen or on a schedule: a welcome email on sign-up, a Slack message on a first payment, a rule for who may sign up, a nightly clean-up. Hooks, guards and jobs live in your code; every run shows here."
      >
        {overview.isPending ? (
          <Loading />
        ) : overview.isError ? (
          <QueryError error={overview.error} retry={() => overview.refetch()} />
        ) : (
          <>
            <HooksCard overview={overview.data} readOnly={readOnly} />
            <RunsCard overview={overview.data} />
            <GuardsCard overview={overview.data} />
            <JobsSection readOnly={readOnly} />
            <OutboxCard overview={overview.data} readOnly={readOnly} />
          </>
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
    </div>
  );
}
