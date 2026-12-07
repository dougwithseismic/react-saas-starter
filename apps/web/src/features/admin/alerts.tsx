/*
 * Admin → Alerts (PRD 48): where admin alerts go (a Slack incoming webhook
 * or any HTTPS webhook), which events go out, and what was sent. The server
 * keeps the webhook and only ever shows it masked.
 */
import {
  type AlertDelivery,
  type AlertEvent,
  type AlertSettings,
  type AlertTest,
  alertSettingsSchema,
  alertTestSchema,
  alertWebhookSchema,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  ConfirmAction,
  Field,
  Input,
  SettingsCard,
  SettingsPage,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, ExternalLink, RotateCcw, Send, Webhook } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { alertsOptions } from "./queries";

const slackGuide = "https://api.slack.com/messaging/webhooks";

function useSaveAlerts(success?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { webhookUrl?: string; muted?: AlertEvent[] }) =>
      post("/api/admin/alerts", alertSettingsSchema, input, "PUT"),
    onSuccess: (next) => {
      queryClient.setQueryData(alertsOptions.queryKey, next);
      if (success) toast.success(success);
    },
    onError: (error) => toast.error(error.message),
  });
}

function WebhookForm({
  onSaved,
  onCancel,
}: {
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useSaveAlerts("Saved. Send a test to check it arrives.");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = alertWebhookSchema.safeParse(value);
    if (!parsed.success || !parsed.data) {
      setError(
        parsed.success
          ? "Paste the webhook address"
          : (parsed.error.issues[0]?.message ?? "That address isn't valid"),
      );
      return;
    }
    save.mutate({ webhookUrl: parsed.data }, { onSuccess: onSaved });
  };
  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label="Webhook"
      className="grid gap-3"
    >
      <Field
        find="alert.webhook"
        label="Webhook address"
        htmlFor={id}
        error={error}
        hint={
          <>
            In Slack, add the Incoming Webhooks app and pick a channel.{" "}
            <a
              href={slackGuide}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5"
            >
              How <ExternalLink aria-hidden className="size-3" />
            </a>{" "}
            Any https:// webhook works too; it gets JSON.
          </>
        }
      >
        <Input
          id={id}
          value={value}
          autoFocus={Boolean(onCancel)}
          autoComplete="off"
          spellCheck={false}
          placeholder="https://hooks.slack.com/services/…"
          onChange={(event) => {
            setValue(event.target.value);
            if (error) setError(null);
          }}
        />
      </Field>
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={save.isPending}>
          Save
        </Button>
      </div>
    </form>
  );
}

function Destination({ settings }: { settings: AlertSettings }) {
  const [changing, setChanging] = useState(false);
  const [result, setResult] = useState<AlertTest | null>(null);
  const stop = useSaveAlerts("Alerts stopped. Nothing more will be sent.");
  const test = useMutation({
    mutationFn: () =>
      post("/api/admin/alerts/test", alertTestSchema, undefined),
    onSuccess: setResult,
    onError: (error) => toast.error(error.message),
  });
  const webhook = settings.webhook;
  if (!webhook || changing)
    return (
      <SettingsCard
        find="alert.webhook"
        title="Where alerts go"
        description="Alerts are off until there's somewhere to send them."
      >
        <WebhookForm
          onSaved={() => {
            setChanging(false);
            setResult(null);
          }}
          onCancel={webhook ? () => setChanging(false) : undefined}
        />
      </SettingsCard>
    );
  return (
    <SettingsCard find="alert.webhook" title="Where alerts go">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
          <Webhook aria-hidden />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="font-[550] text-foreground">
            {webhook.kind === "slack" ? "Slack" : "Webhook"}
          </span>
          <span
            title="Webhook address"
            className="truncate font-mono text-(--fr-text-muted) text-[12px]"
          >
            {webhook.masked}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            loading={test.isPending}
            onClick={() => test.mutate()}
          >
            <Send /> Send a test
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setChanging(true)}>
            Change
          </Button>
          <ConfirmAction
            title="Stop sending alerts?"
            description="The webhook is forgotten and nothing more is sent until you add one again."
            confirmLabel="Stop alerts"
            disabled={stop.isPending}
            onConfirm={() => stop.mutate({ webhookUrl: "" })}
          >
            Stop
          </ConfirmAction>
        </div>
      </div>
      {result &&
        (result.ok ? (
          <Alert tone="success" title="Test sent">
            Check the channel: a message saying alerts are working should be
            there.
          </Alert>
        ) : (
          <Alert tone="danger" title="The test didn't arrive">
            {result.error}. Check the address, or make a new webhook.
          </Alert>
        ))}
    </SettingsCard>
  );
}

function Events({ settings }: { settings: AlertSettings }) {
  const save = useSaveAlerts();
  const muted = settings.events
    .filter((event) => !event.on)
    .map((event) => event.id);
  return (
    <SettingsCard
      find="alert.events"
      title="What to send"
      description="New kinds of alert start on. Each moment is sent once."
    >
      <ul aria-label="Alert events" className="grid">
        {settings.events.map((event) => {
          const id = `alert-${event.id}`;
          return (
            <li
              key={event.id}
              className="flex items-center gap-3 border-(--fr-card-border) border-b py-2.5 first:pt-0.5 last:border-b-0 last:pb-0.5"
            >
              <label htmlFor={id} className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-[550] text-foreground">
                  {event.label}
                </span>
                <span className="text-(--fr-text-muted)">
                  {event.description}
                </span>
              </label>
              <Switch
                id={id}
                checked={event.on}
                disabled={save.isPending}
                onCheckedChange={(on) =>
                  save.mutate({
                    muted: on
                      ? muted.filter((entry) => entry !== event.id)
                      : [...muted, event.id],
                  })
                }
              />
            </li>
          );
        })}
      </ul>
    </SettingsCard>
  );
}

const statusBadge: Record<
  AlertDelivery["status"],
  { label: string; variant: "success" | "warning" | "destructive" }
> = {
  sent: { label: "Sent", variant: "success" },
  pending: { label: "Retrying", variant: "warning" },
  failed: { label: "Didn't send", variant: "destructive" },
};

function Deliveries({ settings }: { settings: AlertSettings }) {
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: (id: string) =>
      post(
        `/api/admin/alerts/deliveries/${encodeURIComponent(id)}/retry`,
        alertSettingsSchema,
        undefined,
      ),
    onSuccess: (next, id) => {
      queryClient.setQueryData(alertsOptions.queryKey, next);
      const delivery = next.deliveries.find((entry) => entry.id === id);
      if (delivery?.status === "sent") toast.success("Sent");
      else toast.error("It still didn't send; it'll keep trying.");
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <SettingsCard find="alert.deliveries" title="Recent alerts">
      {settings.deliveries.length === 0 ? (
        <div className="grid justify-items-center gap-1.5 px-4 py-6 text-center">
          <BellRing aria-hidden className="size-5 text-(--fr-text-muted)" />
          <p className="text-foreground">Nothing sent yet</p>
          <p className="max-w-[44ch] text-(--fr-text-muted) leading-[1.6]">
            Alerts show here as they go out, with any error from the webhook.
          </p>
        </div>
      ) : (
        <ul aria-label="Recent alerts" className="grid">
          {settings.deliveries.map((delivery) => {
            const badge = statusBadge[delivery.status];
            return (
              <li
                key={delivery.id}
                aria-label={delivery.title}
                className="flex flex-wrap items-start gap-x-3 gap-y-1.5 border-(--fr-card-border) border-b py-2.5 first:pt-0.5 last:border-b-0 last:pb-0.5 sm:flex-nowrap"
              >
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-[550] text-foreground">
                      {delivery.title}
                    </span>
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                  </span>
                  <span className="text-(--fr-text-muted)">
                    {delivery.status === "sent" && delivery.sentAt
                      ? `Sent ${relativeTime(delivery.sentAt)}`
                      : delivery.status === "pending"
                        ? `${delivery.attempts} ${delivery.attempts === 1 ? "try" : "tries"} so far · next ${relativeTime(delivery.nextAttemptAt)}`
                        : `Gave up after ${delivery.attempts} tries · ${relativeTime(delivery.createdAt)}`}
                  </span>
                  {delivery.status !== "sent" && delivery.lastError && (
                    <span className="text-destructive">
                      {delivery.lastError}
                    </span>
                  )}
                </div>
                {delivery.status === "failed" && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={retry.isPending && retry.variables === delivery.id}
                    onClick={() => retry.mutate(delivery.id)}
                  >
                    <RotateCcw /> Try again
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SettingsCard>
  );
}

export default function AdminAlertsPage() {
  const alerts = useQuery(alertsOptions);
  return (
    <div className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Alerts"
        description="Hear about the moments that need you, in Slack or wherever a webhook goes: a test ready to call, a new affiliate application, a failed payment."
      >
        {alerts.isPending ? (
          <Loading />
        ) : alerts.isError ? (
          <QueryError error={alerts.error} retry={() => alerts.refetch()} />
        ) : (
          <>
            {alerts.data.failed > 0 && (
              <Alert tone="warning" title="Some alerts didn't send">
                {alerts.data.failed === 1
                  ? "One alert gave up after five tries."
                  : `${alerts.data.failed} alerts gave up after five tries.`}{" "}
                Check the webhook, then try them again below.
              </Alert>
            )}
            <Destination settings={alerts.data} />
            <Events settings={alerts.data} />
            <Deliveries settings={alerts.data} />
          </>
        )}
      </SettingsPage>
    </div>
  );
}
