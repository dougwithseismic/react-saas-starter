/*
 * Shared helpers and replay controls for Admin → Developers (PRD 105, PRD 157).
 */
import {
  type AppEventName,
  appEvents,
  type HookReplayRequest,
  type HookRun,
  type HookRunStatus,
  hookLimits,
  hookReplayResultSchema,
  type OutboxEvent,
  type OutboxEventDetail,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { History } from "lucide-react";
import { useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { adminKey, developersOptions, outboxEventOptions } from "./queries";

export const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;
export const eventLabel = (name: AppEventName) =>
  appEvents[name]?.label ?? name;

export function runBadge(
  run: Pick<HookRun, "status" | "running" | "attemptCount">,
) {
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
export const nextTry = (
  run: Pick<HookRun, "status" | "running" | "attemptCount" | "nextAttemptAt">,
) =>
  run.status === "pending" &&
  !run.running &&
  run.nextAttemptAt &&
  run.attemptCount
    ? relativeTime(run.nextAttemptAt)
    : null;

export const outcomeBadge = {
  succeeded: { label: "Succeeded", variant: "success" },
  failed: { label: "Threw", variant: "destructive" },
  timed_out: { label: "Timed out", variant: "destructive" },
} as const;

export const statusLabels: Record<HookRunStatus, string> = {
  pending: "Waiting or retrying",
  succeeded: "Succeeded",
  failed: "Failed",
};

/** The overview, the runs lists and the outbox; an open run polls itself. */
export function useRefresh() {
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

export const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** "1 hook and 2 integrations": what a replay reaches. */
export const reach = (hooks: number, integrations: number) =>
  [
    hooks && plural(hooks, "hook", "hooks"),
    integrations && plural(integrations, "integration", "integrations"),
  ]
    .filter(Boolean)
    .join(" and ") || "nothing";

const listNames = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const counted = (label: string, parts: [number, string][]) => {
  const said = parts.filter(([n]) => n).map(([n, what]) => `${n} ${what}`);
  return said.length ? `${label} ${said.join(", ")}` : null;
};

/** What read an event: its hooks' runs, its deliveries, its automations. */
export const deliverySummary = (
  event: Pick<OutboxEvent, "runs" | "deliveries" | "automations">,
) =>
  [
    counted("Hooks:", [
      [event.runs.succeeded, "succeeded"],
      [event.runs.failed, "failed"],
      [event.runs.pending, "waiting or retrying"],
    ]),
    counted("Webhooks:", [
      [event.deliveries.delivered, "delivered"],
      [event.deliveries.failed, "failed"],
      [event.deliveries.pending, "waiting or retrying"],
    ]),
    event.automations
      ? plural(event.automations, "automation", "automations")
      : null,
  ]
    .filter(Boolean)
    .join(" · ") || "No hook, webhook or automation ran on it";

const deliveredCount = (event: Pick<OutboxEvent, "deliveries">) =>
  event.deliveries.pending +
  event.deliveries.delivered +
  event.deliveries.failed;

/**
 * Whether the log offers Replay: a hook is registered for the event now,
 * or an integration got it (only those can get it again). The list and the
 * event's dialog use this one rule; the confirmation says when the server
 * won't (an integration turned off since, a limit).
 */
export const offersReplay = (
  event: Pick<OutboxEvent, "deliveries">,
  hooked: boolean,
) => hooked || deliveredCount(event) > 0;

function useReplay(eventId: string) {
  const refresh = useRefresh();
  const navigate = useNavigate({ from: "/admin/developers" });
  return useMutation({
    mutationFn: (confirmed: HookReplayRequest) =>
      post(
        `/api/admin/developers/events/${encodeURIComponent(eventId)}/replay`,
        hookReplayResultSchema,
        confirmed,
      ),
    onSuccess: (result) => {
      void refresh();
      const hooks = result.runs.length;
      const sent = result.deliveries;
      toast.success(
        `Replayed to ${reach(hooks, sent)}: ${hooks + sent === 1 ? "it shows" : "they show"} as a replay`,
      );
      const [only] = result.runs;
      void navigate({
        search: (prev) =>
          prev.log || sent
            ? { ...prev, run: undefined, log: eventId }
            : hooks === 1 && only
              ? { ...prev, run: only.id }
              : {
                  ...prev,
                  tab: "hooks",
                  run: undefined,
                  event: only?.event,
                  status: undefined,
                },
      });
    },
    onError: (error) => {
      toast.error(error.message);
      void refresh();
    },
  });
}

function ReplayPlan({ detail }: { detail: OutboxEventDetail }) {
  const { hooks, webhooks, refusal } = detail.replay;
  if (refusal) return <p className="text-foreground">{refusal}.</p>;
  return (
    <>
      {hooks.length > 0 && (
        <p>
          It runs again in {hooks.length === 1 ? "the hook" : "the hooks"}{" "}
          registered for it now:{" "}
          <code className="font-mono text-[12px]">{listNames(hooks)}</code>,
          each as a new run marked as a replay. Whatever they do happens again:
          emails are sent again and other services are called again.
        </p>
      )}
      {webhooks.length > 0 && (
        <>
          <p>
            {webhooks.length === 1
              ? "This integration gets it again, as a new delivery"
              : "These integrations get it again, each as a new delivery"}{" "}
            marked as a replay:
          </p>
          <ul
            aria-label="Integrations that get it again"
            className="grid list-disc gap-0.5 pl-5"
          >
            {webhooks.map((each) => (
              <li key={each.id} className="break-all text-foreground">
                {each.endpoint}
              </li>
            ))}
          </ul>
          <p>
            It's the same event with the same id, so a receiver that skips
            events it has already seen will skip it.
          </p>
        </>
      )}
      {detail.once && (
        <p className="font-[550] text-foreground">
          Your app raises {detail.name} only once for the same thing (an
          organisation's first payment, an order's payment), so{" "}
          {hooks.length ? "its hooks" : "what hears it"} may count on{" "}
          {hooks.length ? "running" : "getting it"} once for it. A replay{" "}
          {hooks.length ? "runs them" : "sends it"} again anyway.
        </p>
      )}
      {detail.automations.length > 0 && (
        <p>Automations, like the publish notification, don't run again.</p>
      )}
      <p>
        An event can be replayed {hookLimits.replaysPerEvent} times, one replay
        at a time.
      </p>
    </>
  );
}

/**
 * Replay, after a confirmation naming the hooks that will run and the
 * integrations that will get it, and saying that what they do happens
 * again; plainly so for an event raised once.
 */
export function ReplayButton({
  eventId,
  event,
  label,
}: {
  eventId: string;
  event: AppEventName;
  label: string;
}) {
  const replay = useReplay(eventId);
  const [open, setOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(0);
  const plan = useQuery({
    ...outboxEventOptions(eventId),
    enabled: open,
    staleTime: 0,
  });
  const detail =
    plan.data && plan.dataUpdatedAt >= openedAt ? plan.data : undefined;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className="justify-self-start"
        loading={replay.isPending}
        onClick={(clickEvent) => {
          clickEvent.stopPropagation();
          setOpenedAt(Date.now());
          setOpen(true);
          void plan.refetch();
        }}
      >
        <History /> {label}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogTitle>Replay “{eventLabel(event)}”?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="grid gap-2">
              {plan.isError && !plan.isFetching ? (
                <QueryError error={plan.error} retry={() => plan.refetch()} />
              ) : detail ? (
                <ReplayPlan detail={detail} />
              ) : (
                <Loading />
              )}
            </div>
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {detail && !detail.replay.refusal && (
              <AlertDialogAction
                onClick={() =>
                  replay.mutate({
                    hooks: detail.replay.hooks,
                    endpoints: detail.replay.webhooks.map((each) => each.id),
                  })
                }
              >
                Replay to{" "}
                {reach(
                  detail.replay.hooks.length,
                  detail.replay.webhooks.length,
                )}
              </AlertDialogAction>
            )}
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
