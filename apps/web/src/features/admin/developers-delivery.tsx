/*
 * Admin → Developers — Delivery log (DataTable, 10/page) and event detail
 * dialog (PRD 105, part B2; PRD 157).
 */
import {
  type AppEventName,
  type AutomationRunStatus,
  automationRecipes,
  type DevelopersOverview,
  hookLimits,
  isWebhookEvent,
  type OutboxDelivery,
  type OutboxEvent,
  type WebhookAttempt,
} from "@repo/contracts";
import {
  Badge,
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
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Inbox } from "lucide-react";
import { useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { relativeTime } from "../account/shared";
import {
  deliverySummary,
  eventLabel,
  nextTry,
  offersReplay,
  plural,
  ReplayButton,
  runBadge,
} from "./developers-shared";
import { outboxEventOptions, outboxOptions } from "./queries";

const outboxHelper = createDataTableColumnHelper<OutboxEvent>();

export function DeliveryLogCard({
  overview,
  readOnly,
}: {
  overview: DevelopersOverview;
  readOnly: boolean;
}) {
  const search = useSearch({ from: "/admin/developers" });
  const navigate = useNavigate({ from: "/admin/developers" });
  const events = useQuery(outboxOptions({ event: search.outbox }));
  const hooked = useMemo(
    () =>
      new Set(
        overview.events
          .filter((event) => event.hooks.length)
          .map((event) => event.name),
      ),
    [overview.events],
  );

  const columns = useMemo(
    () => [
      outboxHelper.accessor("name", {
        header: "Event",
        cell: (info) => {
          const event = info.row.original;
          return (
            <Link
              to="/admin/developers"
              search={(prev) => ({
                ...prev,
                run: undefined,
                log: event.id,
              })}
              onClick={(clickEvent) => clickEvent.stopPropagation()}
              aria-label={`${event.name} ${event.id}`}
              className="flex flex-wrap items-center gap-1.5 text-foreground hover:underline"
            >
              <span className="font-[550]">{eventLabel(event.name)}</span>
              <code className="font-mono text-(--fr-text-muted) text-[11px]">
                {event.name}
              </code>
              {event.test && <Badge variant="outline">Test</Badge>}
            </Link>
          );
        },
      }),
      outboxHelper.display({
        id: "summary",
        header: "Handled by",
        enableSorting: false,
        cell: (info) => {
          const event = info.row.original;
          return (
            <span className="text-(--fr-text-muted)">
              {deliverySummary(event)}
              {event.replays
                ? ` · ${plural(event.replays, "replay", "replays")}`
                : ""}
            </span>
          );
        },
      }),
      outboxHelper.accessor("occurredAt", {
        header: "Occurred",
        cell: (info) => (
          <span className="tabular-nums text-(--fr-text-muted)">
            {relativeTime(info.getValue())}
          </span>
        ),
      }),
      ...(readOnly
        ? []
        : [
            outboxHelper.display({
              id: "actions",
              header: "",
              enableSorting: false,
              cell: (info) => {
                const event = info.row.original;
                if (!offersReplay(event, hooked.has(event.name))) return null;
                return (
                  <ReplayButton
                    eventId={event.id}
                    event={event.name}
                    label="Replay"
                  />
                );
              },
            }),
          ]),
    ],
    [hooked, readOnly],
  );

  const rows = events.data?.events ?? [];

  return (
    <SettingsCard
      title="Delivery log"
      description={`The latest ${hookLimits.recentRuns} events your app raised, kept for ${hookLimits.retentionDays} days, and what read each one: your hooks, the webhooks in Integrations and the automations. Open one for every attempt. Replay one to send it again to what hears it now: its hooks run again and its integrations get it again, each marked as a replay, and the first ones stay as they were.`}
    >
      {events.isPending ? (
        <Loading />
      ) : events.isError ? (
        <QueryError error={events.error} retry={() => events.refetch()} />
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          pageSize={10}
          dense
          ariaLabel="Delivery log"
          searchPlaceholder="Search events…"
          globalFilterFn={(event, query) =>
            event.name.toLowerCase().includes(query) ||
            eventLabel(event.name).toLowerCase().includes(query) ||
            deliverySummary(event).toLowerCase().includes(query)
          }
          onRowClick={(event) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                run: undefined,
                log: event.id,
              }),
            })
          }
          isRowSelected={(event) => search.log === event.id}
          toolbar={
            <Select
              value={search.outbox ?? "all"}
              onValueChange={(value) =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    tab: "delivery",
                    outbox:
                      value === "all" ? undefined : (value as AppEventName),
                  }),
                })
              }
            >
              <SelectTrigger
                aria-label="Logged event"
                className="w-auto min-w-40"
              >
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
          }
          emptyState={
            <EmptyState
              icon={<Inbox aria-hidden />}
              title={search.outbox ? "No events match" : "No events yet"}
              description={
                search.outbox
                  ? "Try another event."
                  : "Each time something happens in your app, the event shows here with what read it."
              }
            />
          }
        />
      )}
    </SettingsCard>
  );
}

function deliveryBadge(delivery: OutboxDelivery) {
  if (delivery.status === "delivered")
    return { label: "Delivered", variant: "success" } as const;
  if (delivery.status === "failed")
    return { label: "Failed", variant: "destructive" } as const;
  if (delivery.running) return { label: "Sending", variant: "tint" } as const;
  return delivery.attemptCount
    ? ({ label: "Retrying", variant: "warning" } as const)
    : ({ label: "Waiting", variant: "neutral" } as const);
}

const automationBadges: Record<
  AutomationRunStatus,
  { label: string; variant: "success" | "warning" | "destructive" | "neutral" }
> = {
  sent: { label: "Sent", variant: "success" },
  partial: { label: "Partly sent", variant: "warning" },
  failed: { label: "Failed", variant: "destructive" },
  skipped: { label: "Skipped", variant: "neutral" },
};

function DeliveryAttempt({ attempt }: { attempt: WebhookAttempt }) {
  const ok =
    attempt.statusCode !== null &&
    attempt.statusCode >= 200 &&
    attempt.statusCode < 300;
  return (
    <li className="grid gap-0.5 py-1.5">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-[550] text-foreground">
          Attempt {attempt.attempt}
          {attempt.manual ? " (redelivered)" : ""}
        </span>
        <Badge variant={ok ? "success" : "destructive"}>
          {attempt.statusCode ?? "No answer"}
        </Badge>
        <span className="text-(--fr-text-muted)">
          {relativeTime(attempt.createdAt)} · {attempt.durationMs} ms
        </span>
      </span>
      {attempt.error && (
        <span className="break-words text-destructive">{attempt.error}</span>
      )}
      {attempt.responseSnippet && (
        <code className="block truncate text-(--fr-text-muted) text-[12px]">
          {attempt.responseSnippet}
        </code>
      )}
    </li>
  );
}

const sectionTitle = "font-[550] text-[13px] text-foreground";

export function EventDetail({
  eventId,
  readOnly,
}: {
  eventId: string;
  readOnly: boolean;
}) {
  const event = useQuery(outboxEventOptions(eventId));
  if (event.isPending || event.isError)
    return (
      <>
        <DialogTitle className="sr-only">Event</DialogTitle>
        {event.isPending ? (
          <Loading />
        ) : (
          <QueryError error={event.error} retry={() => event.refetch()} />
        )}
      </>
    );
  const detail = event.data;
  const { hooks, refusal } = detail.replay;
  const hears = offersReplay(detail, hooks.length > 0);
  return (
    <div className="grid min-w-0 gap-3">
      <div className="grid gap-1">
        <DialogTitle className="flex flex-wrap items-center gap-2">
          {eventLabel(detail.name)}
          <code className="font-mono font-normal text-(--fr-text-muted) text-[12px]">
            {detail.name}
          </code>
          {detail.test && <Badge variant="outline">Test</Badge>}
        </DialogTitle>
        <DialogDescription>
          Raised {relativeTime(detail.occurredAt)} ·{" "}
          {deliverySummary({
            ...detail,
            automations: detail.automations.length,
          })}
          {detail.replays
            ? ` · ${plural(detail.replays, "replay", "replays")}`
            : ""}
        </DialogDescription>
      </div>
      {!readOnly &&
        (hears ? (
          <ReplayButton
            eventId={detail.id}
            event={detail.name}
            label="Replay event"
          />
        ) : (
          refusal && <p className="text-(--fr-text-muted)">{refusal}.</p>
        ))}
      <section aria-label="Hooks" className="grid gap-1">
        <h3 className={sectionTitle}>Hooks</h3>
        {detail.hooks.length ? (
          <ul className="grid divide-y divide-(--fr-card-border)">
            {detail.hooks.map((run) => {
              const badge = runBadge(run);
              return (
                <li key={run.id}>
                  <Link
                    to="/admin/developers"
                    search={(prev) => ({
                      ...prev,
                      log: undefined,
                      run: run.id,
                    })}
                    aria-label={`${run.hook} run`}
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-1 py-1.5 hover:bg-(--fr-input)"
                  >
                    <code className="min-w-0 truncate font-mono font-[550] text-[12px] text-foreground">
                      {run.hook}
                    </code>
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                    {run.replay && <Badge variant="outline">Replay</Badge>}
                    <span className="text-(--fr-text-muted)">
                      {plural(run.attemptCount, "attempt", "attempts")}
                      {nextTry(run) ? ` · next ${nextTry(run)}` : ""}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-(--fr-text-muted)">No hook ran on it.</p>
        )}
      </section>
      <section aria-label="Webhooks" className="grid gap-1">
        <h3 className={sectionTitle}>Webhooks</h3>
        {detail.webhooks.length ? (
          <ul className="grid divide-y divide-(--fr-card-border)">
            {detail.webhooks.map((delivery) => {
              const badge = deliveryBadge(delivery);
              return (
                <li
                  key={delivery.id}
                  aria-label={`Delivery to ${delivery.endpoint}`}
                  className="grid gap-1 px-1 py-1.5"
                >
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-0 break-all font-[550] text-foreground">
                      {delivery.endpoint}
                    </span>
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                    {delivery.replay && <Badge variant="outline">Replay</Badge>}
                  </span>
                  <span className="text-(--fr-text-muted)">
                    {relativeTime(delivery.createdAt)} ·{" "}
                    {plural(delivery.attempts.length, "attempt", "attempts")}
                    {delivery.status === "pending" &&
                    !delivery.running &&
                    delivery.nextAttemptAt &&
                    delivery.attemptCount
                      ? ` · next ${relativeTime(delivery.nextAttemptAt)}`
                      : ""}{" "}
                    ·{" "}
                    <Link
                      to="/admin/integrations"
                      search={{ endpoint: delivery.endpointId }}
                      className="text-foreground underline-offset-2 hover:underline"
                    >
                      Its deliveries
                    </Link>
                  </span>
                  {delivery.attempts.length > 0 && (
                    <details>
                      <summary className="cursor-pointer text-(--fr-text-muted) hover:text-foreground">
                        Attempts
                      </summary>
                      <ol className="grid divide-y divide-(--fr-card-border)">
                        {delivery.attempts.map((attempt) => (
                          <DeliveryAttempt key={attempt.id} attempt={attempt} />
                        ))}
                      </ol>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-(--fr-text-muted)">
            {!isWebhookEvent(detail.name)
              ? "Integrations can't subscribe to this event."
              : detail.test
                ? "Integrations never get a test event."
                : "No integration was subscribed to it."}
          </p>
        )}
      </section>
      <section aria-label="Automations" className="grid gap-1">
        <h3 className={sectionTitle}>Automations</h3>
        {detail.automations.length ? (
          <ul className="grid divide-y divide-(--fr-card-border)">
            {detail.automations.map((run) => {
              const badge = automationBadges[run.status];
              return (
                <li
                  key={run.id}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 py-1.5"
                >
                  <Link
                    to="/admin/automations"
                    search={{ recipe: run.recipe }}
                    className="font-[550] text-foreground hover:underline"
                  >
                    {automationRecipes[run.recipe].label}
                  </Link>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                  <span className="min-w-0 text-(--fr-text-muted)">
                    {relativeTime(run.createdAt)} · {run.summary}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-(--fr-text-muted)">No automation ran on it.</p>
        )}
      </section>
      <section aria-label="Payload" className="grid gap-1">
        <h3 className={sectionTitle}>Payload</h3>
        {detail.payload ? (
          <pre className="max-h-72 overflow-auto rounded-lg border border-(--fr-card-border) bg-(--fr-input) p-2.5 font-mono text-[12px] text-foreground leading-[1.6]">
            {JSON.stringify(detail.payload, null, 2)}
          </pre>
        ) : (
          <p className="text-(--fr-text-muted)">
            Payloads, errors and answers are shown to admins only.
          </p>
        )}
      </section>
    </div>
  );
}
