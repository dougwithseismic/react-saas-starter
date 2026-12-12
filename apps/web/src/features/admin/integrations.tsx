/*
 * Admin → Integrations (PRD 67): outbound webhooks. Each endpoint picks the
 * events it wants; deliveries are signed with its secret (shown once, when
 * it's made or rolled), retried for about a day and logged with every
 * attempt. The open delivery log is in the URL (?endpoint=).
 */
import {
  isReadOnly,
  type WebhookDelivery,
  type WebhookEndpoint,
  type WebhookEndpointCreated,
  type WebhookEvent,
  webhookDeliverySchema,
  webhookEndpointCreatedSchema,
  webhookEndpointCreateSchema,
  webhookEndpointSchema,
  webhookEventIds,
  webhookEvents,
  webhookLimits,
  webhookTestEvent,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  CheckboxField,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  KpiCard,
  KpiGrid,
  Segmented,
  SegmentedItem,
  SettingsCard,
  SettingsPage,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  Ellipsis,
  Plus,
  RotateCcw,
  ScrollText,
  Send,
  Webhook,
  X,
} from "lucide-react";
import { type FormEvent, useId, useMemo, useState } from "react";
import { QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { sessionOptions } from "../auth/queries";
import { formsOptions, useFormNames } from "../forms/api";
import { adminKey, webhookDeliveriesOptions, webhooksOptions } from "./queries";
import { SecretReveal } from "./webhook-secret";

const eventLabel = (type: string) =>
  type === webhookTestEvent
    ? "Test"
    : (webhookEvents[type as WebhookEvent]?.label ?? type);

const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
const nameOf = (endpoint: WebhookEndpoint) =>
  endpoint.description || host(endpoint.url);

const statusBadge = {
  delivered: { label: "Delivered", variant: "success" },
  pending: { label: "Retrying", variant: "warning" },
  failed: { label: "Failed", variant: "destructive" },
} as const;

function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ queryKey: [...adminKey, "webhooks"] });
}

/** Add or edit an endpoint: its address, a name and the events it wants. */
function EndpointForm({
  endpoint,
  onDone,
  onCancel,
}: {
  endpoint?: WebhookEndpoint;
  onDone: (created?: WebhookEndpointCreated) => void;
  onCancel: () => void;
}) {
  const urlId = useId();
  const nameId = useId();
  const refresh = useRefresh();
  const [url, setUrl] = useState(endpoint?.url ?? "");
  const [description, setDescription] = useState(endpoint?.description ?? "");
  const [events, setEvents] = useState<WebhookEvent[]>(
    endpoint?.events ?? [...webhookEventIds],
  );
  // form.submitted can hear every form or only some (PRD 74).
  const [formIds, setFormIds] = useState<string[]>(endpoint?.formIds ?? []);
  const [someForms, setSomeForms] = useState(Boolean(endpoint?.formIds.length));
  const hearsForms = events.includes("form.submitted");
  const forms = useQuery({
    ...formsOptions,
    enabled: hearsForms && someForms,
  });
  const [errors, setErrors] = useState<{
    url?: string;
    events?: string;
    forms?: string;
  }>({});
  const save = useMutation({
    mutationFn: (input: {
      url: string;
      description: string;
      events: WebhookEvent[];
      formIds: string[];
    }) =>
      endpoint
        ? post(
            `/api/admin/webhooks/${encodeURIComponent(endpoint.id)}`,
            webhookEndpointSchema,
            input,
            "PATCH",
          ).then(() => undefined)
        : post("/api/admin/webhooks", webhookEndpointCreatedSchema, input),
    onSuccess: (created) => {
      void refresh();
      if (endpoint) toast.success("Saved");
      onDone(created);
    },
    onError: (error) => setErrors({ url: error.message }),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (hearsForms && someForms && !formIds.length) {
      setErrors({ forms: "Pick a form, or choose every form" });
      return;
    }
    const parsed = webhookEndpointCreateSchema.safeParse({
      url,
      description,
      events,
      formIds: hearsForms && someForms ? formIds : [],
    });
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues)
        next[issue.path[0] === "events" ? "events" : "url"] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  };
  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label={endpoint ? "Edit webhook" : "New webhook"}
      className="grid gap-4"
    >
      <Field
        label="Endpoint address"
        htmlFor={urlId}
        error={errors.url}
        hint="The https:// address Zapier, Make or your server gave you."
      >
        <Input
          id={urlId}
          value={url}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder="https://hooks.zapier.com/hooks/catch/…"
          onChange={(event) => {
            setUrl(event.target.value);
            if (errors.url) setErrors({ ...errors, url: undefined });
          }}
        />
      </Field>
      <Field label="Name" htmlFor={nameId} hint="Optional, to tell them apart.">
        <Input
          id={nameId}
          value={description}
          maxLength={webhookLimits.description}
          autoComplete="off"
          placeholder="Zapier: new customers to HubSpot"
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      <fieldset className="grid gap-2.5">
        <legend className="mb-2 font-[550] text-foreground">Events</legend>
        {webhookEventIds.map((id) => (
          <CheckboxField
            key={id}
            label={webhookEvents[id].label}
            description={webhookEvents[id].description}
            checked={events.includes(id)}
            onCheckedChange={(on) => {
              setEvents(
                on === true
                  ? [...events, id]
                  : events.filter((entry) => entry !== id),
              );
              if (errors.events) setErrors({ ...errors, events: undefined });
            }}
          />
        ))}
        {errors.events && (
          <p role="alert" className="text-destructive">
            {errors.events}
          </p>
        )}
      </fieldset>
      {hearsForms && (
        <fieldset className="grid gap-2.5">
          <legend className="mb-2 font-[550] text-foreground">
            Which forms
          </legend>
          <Segmented
            type="single"
            aria-label="Which forms"
            value={someForms ? "some" : "all"}
            className="w-auto justify-self-start"
            onValueChange={(next) => {
              if (next) setSomeForms(next === "some");
              if (errors.forms) setErrors({ ...errors, forms: undefined });
            }}
          >
            <SegmentedItem value="all" className="whitespace-nowrap px-3">
              Every form
            </SegmentedItem>
            <SegmentedItem value="some" className="whitespace-nowrap px-3">
              Only these
            </SegmentedItem>
          </Segmented>
          {someForms &&
            (forms.data?.forms.length ? (
              <div className="grid max-h-48 gap-2 overflow-auto">
                {forms.data.forms.map((form) => (
                  <CheckboxField
                    key={form.id}
                    label={form.name}
                    checked={formIds.includes(form.id)}
                    onCheckedChange={(on) => {
                      setFormIds(
                        on === true
                          ? [...formIds, form.id]
                          : formIds.filter((entry) => entry !== form.id),
                      );
                      if (errors.forms)
                        setErrors({ ...errors, forms: undefined });
                    }}
                  />
                ))}
              </div>
            ) : (
              <p className="text-(--fr-text-muted)">
                {forms.isPending ? "Loading forms…" : "No forms yet."}
              </p>
            ))}
          {errors.forms && (
            <p role="alert" className="text-destructive">
              {errors.forms}
            </p>
          )}
        </fieldset>
      )}
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending}>
          {endpoint ? "Save" : "Add webhook"}
        </Button>
      </DialogFooter>
    </form>
  );
}

type Dialogs =
  | { kind: "create" }
  | { kind: "edit"; endpoint: WebhookEndpoint }
  | { kind: "secret"; secret: string; rolled: boolean }
  | null;

function lastDeliveryText(endpoint: WebhookEndpoint) {
  const last = endpoint.lastDelivery;
  if (!last) return "No deliveries yet";
  const code = last.statusCode ? ` · ${last.statusCode}` : "";
  const label = statusBadge[last.status].label;
  return `${label}${code} · ${eventLabel(last.eventType)} · ${relativeTime(last.at)}`;
}

/** Which forms a form.submitted webhook hears. */
function formScope(endpoint: WebhookEndpoint, names: Record<string, string>) {
  if (!endpoint.formIds.length) return "Forms: every form";
  const named = endpoint.formIds.map((id) => names[id]).filter(Boolean);
  if (named.length === endpoint.formIds.length && named.length <= 3)
    return `Forms: ${named.join(", ")}`;
  return `Forms: ${endpoint.formIds.length} picked`;
}

const endpointHelper = createDataTableColumnHelper<WebhookEndpoint>();

function EndpointsTable({
  endpoints,
  loading,
  openId,
  readOnly,
  onCreate,
  onEdit,
  onSecret,
}: {
  endpoints: WebhookEndpoint[];
  loading: boolean;
  openId?: string;
  /** A viewer: the address comes masked and nothing can be changed. */
  readOnly: boolean;
  onCreate: () => void;
  onEdit: (endpoint: WebhookEndpoint) => void;
  onSecret: (secret: string) => void;
}) {
  const refresh = useRefresh();
  const navigate = useNavigate({ from: "/admin/integrations" });
  const formNames = useFormNames(
    endpoints.some((endpoint) => endpoint.formIds.length > 0),
  );
  const [confirm, setConfirm] = useState<{
    kind: "roll" | "delete";
    endpoint: WebhookEndpoint;
  } | null>(null);

  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      post(
        `/api/admin/webhooks/${encodeURIComponent(id)}`,
        webhookEndpointSchema,
        { enabled },
        "PATCH",
      ),
    onSuccess: (next) => {
      void refresh();
      toast.success(next.enabled ? "Turned on" : "Turned off");
    },
    onError: (error) => toast.error(error.message),
  });

  const test = useMutation({
    mutationFn: (id: string) =>
      post(
        `/api/admin/webhooks/${encodeURIComponent(id)}/test`,
        webhookDeliverySchema,
        undefined,
      ),
    onSuccess: (delivery, id) => {
      void refresh();
      const attempt = delivery.attempts.at(-1);
      if (delivery.status === "delivered")
        toast.success(`Test delivered (${attempt?.statusCode ?? "ok"})`);
      else toast.error(attempt?.error ?? "The test didn't arrive");
      void navigate({ search: { endpoint: id } });
    },
    onError: (error) => toast.error(error.message),
  });

  const roll = useMutation({
    mutationFn: (id: string) =>
      post(
        `/api/admin/webhooks/${encodeURIComponent(id)}/secret`,
        webhookEndpointCreatedSchema,
        undefined,
      ),
    onSuccess: (next) => {
      void refresh();
      onSecret(next.secret);
    },
    onError: (error) => toast.error(error.message),
  });

  const drop = useMutation({
    mutationFn: (id: string) =>
      remove(`/api/admin/webhooks/${encodeURIComponent(id)}`),
    onSuccess: (_result, id) => {
      void refresh();
      toast.success("Webhook deleted");
      if (openId === id) void navigate({ search: {} });
    },
    onError: (error) => toast.error(error.message),
  });

  const columns = useMemo(
    () => [
      endpointHelper.accessor((row) => nameOf(row), {
        id: "name",
        header: "Endpoint",
        cell: ({ row }) => {
          const endpoint = row.original;
          const name = nameOf(endpoint);
          return (
            <div className="flex min-w-0 max-w-80 items-start gap-2.5 py-0.5">
              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-(--fr-input) text-muted-foreground [&_svg]:size-3.5">
                <Webhook aria-hidden />
              </span>
              <div className="grid min-w-0 gap-0.5">
                <span className="truncate font-[550] text-foreground">
                  {name}
                </span>
                <span
                  title={endpoint.url}
                  className="truncate font-mono text-(--fr-text-muted) text-[11px]"
                >
                  {endpoint.url}
                </span>
                {endpoint.events.includes("form.submitted") && (
                  <span className="text-(--fr-text-muted) text-[11px]">
                    {formScope(endpoint, formNames)}
                  </span>
                )}
              </div>
            </div>
          );
        },
      }),
      endpointHelper.accessor("enabled", {
        header: "Status",
        cell: ({ row }) => {
          const endpoint = row.original;
          const name = nameOf(endpoint);
          return (
            <div className="flex items-center gap-2">
              {!readOnly && (
                <Switch
                  aria-label={`Send to ${name}`}
                  checked={endpoint.enabled}
                  disabled={
                    toggle.isPending && toggle.variables?.id === endpoint.id
                  }
                  onCheckedChange={(enabled) =>
                    toggle.mutate({ id: endpoint.id, enabled })
                  }
                />
              )}
              {endpoint.enabled ? (
                <Badge variant="success">On</Badge>
              ) : (
                <Badge
                  variant={endpoint.disabledReason ? "destructive" : "neutral"}
                >
                  Off
                </Badge>
              )}
            </div>
          );
        },
      }),
      endpointHelper.accessor(
        (row) => row.events.map((event) => eventLabel(event)).join(", "),
        {
          id: "events",
          header: "Events",
          enableSorting: false,
          cell: ({ row }) => (
            <div className="flex max-w-72 flex-wrap items-center gap-1">
              {row.original.events.map((event) => (
                <Badge key={event} variant="outline">
                  {eventLabel(event)}
                </Badge>
              ))}
            </div>
          ),
        },
      ),
      endpointHelper.accessor((row) => row.lastDelivery?.at ?? "", {
        id: "lastDelivery",
        header: "Last delivery",
        cell: ({ row }) => (
          <span className="whitespace-normal text-(--fr-text-muted) text-[12px]">
            {lastDeliveryText(row.original)}
          </span>
        ),
      }),
      endpointHelper.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const endpoint = row.original;
          const name = nameOf(endpoint);
          const isOpen = endpoint.id === openId;
          return (
            <div className="flex items-center justify-end gap-1.5">
              {!readOnly && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={test.isPending && test.variables === endpoint.id}
                  onClick={() => test.mutate(endpoint.id)}
                >
                  <Send /> Send a test
                </Button>
              )}
              <Button
                size="sm"
                variant={isOpen ? "secondary" : "ghost"}
                asChild
              >
                <Link
                  to="/admin/integrations"
                  search={isOpen ? {} : { endpoint: endpoint.id }}
                  aria-current={isOpen ? "true" : undefined}
                >
                  <ScrollText /> {isOpen ? "Hide deliveries" : "Deliveries"}
                </Link>
              </Button>
              {!readOnly && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`More for ${name}`}
                    >
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => onEdit(endpoint)}>
                      Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => setConfirm({ kind: "roll", endpoint })}
                    >
                      Roll secret
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive"
                      onSelect={() => setConfirm({ kind: "delete", endpoint })}
                    >
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          );
        },
      }),
    ],
    [formNames, openId, readOnly, toggle, test, onEdit],
  );

  const confirmName = confirm ? nameOf(confirm.endpoint) : "";

  return (
    <>
      <DataTable
        data={endpoints}
        columns={columns}
        getRowId={(endpoint) => endpoint.id}
        pageSize={10}
        loading={loading}
        ariaLabel="Webhooks"
        searchPlaceholder={
          endpoints.length > 0 ? "Search webhooks…" : undefined
        }
        searchLabel="Search webhooks"
        globalFilterFn={(endpoint, query) =>
          nameOf(endpoint).toLowerCase().includes(query) ||
          endpoint.url.toLowerCase().includes(query) ||
          endpoint.events.some((event) =>
            eventLabel(event).toLowerCase().includes(query),
          ) ||
          lastDeliveryText(endpoint).toLowerCase().includes(query)
        }
        isRowSelected={(endpoint) => endpoint.id === openId}
        renderSubRow={(endpoint) =>
          endpoint.disabledReason ? (
            <Alert tone="danger" title="Turned off">
              {endpoint.disabledReason}. Fix the endpoint, send a test, then
              turn it back on.
            </Alert>
          ) : null
        }
        emptyState={
          <EmptyState
            icon={<Webhook aria-hidden className="size-5" />}
            title="No webhooks yet"
            description="In Zapier, start a Zap with Webhooks by Zapier → Catch Hook; in Make, add a Webhooks → Custom webhook. Paste the address it gives you here and pick the events to send."
            action={
              !readOnly ? (
                <Button size="sm" variant="secondary" onClick={onCreate}>
                  <Plus /> Add your first webhook
                </Button>
              ) : undefined
            }
          />
        }
      />
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(next) => !next && setConfirm(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>
            {confirm?.kind === "roll"
              ? `Roll the secret for “${confirmName}”?`
              : `Delete “${confirmName}”?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {confirm?.kind === "roll"
              ? "Deliveries are signed with a new secret straight away; anything checking the old one will reject them until you update it."
              : "Nothing more is sent to it and its delivery log is deleted. This can't be undone."}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!confirm) return;
                if (confirm.kind === "roll") roll.mutate(confirm.endpoint.id);
                else drop.mutate(confirm.endpoint.id);
              }}
            >
              {confirm?.kind === "roll" ? "Roll secret" : "Delete webhook"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function AttemptLine({
  attempt,
}: {
  attempt: WebhookDelivery["attempts"][number];
}) {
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
        <span className="text-destructive">{attempt.error}</span>
      )}
      {attempt.responseSnippet && (
        <code className="block truncate text-(--fr-text-muted) text-[12px]">
          {attempt.responseSnippet}
        </code>
      )}
    </li>
  );
}

const deliveryHelper = createDataTableColumnHelper<WebhookDelivery>();

function Deliveries({
  endpoint,
  readOnly,
}: {
  endpoint: WebhookEndpoint;
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const deliveries = useQuery(webhookDeliveriesOptions(endpoint.id));
  const redeliver = useMutation({
    mutationFn: (id: string) =>
      post(
        `/api/admin/webhooks/${encodeURIComponent(endpoint.id)}/deliveries/${encodeURIComponent(id)}/redeliver`,
        webhookDeliverySchema,
        undefined,
      ),
    onSuccess: (delivery) => {
      void queryClient.invalidateQueries({
        queryKey: [...adminKey, "webhooks"],
      });
      if (delivery.status === "delivered") toast.success("Delivered");
      else toast.error(delivery.attempts.at(-1)?.error ?? "It didn't arrive");
    },
    onError: (error) => toast.error(error.message),
  });

  const columns = useMemo(
    () => [
      deliveryHelper.accessor("eventType", {
        header: "Event",
        cell: (info) => {
          const delivery = info.row.original;
          return (
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="font-[550] text-foreground">
                {eventLabel(delivery.eventType)}
              </span>
              {delivery.replay && <Badge variant="outline">Replay</Badge>}
            </span>
          );
        },
      }),
      deliveryHelper.accessor("status", {
        header: "Status",
        cell: (info) => {
          const badge = statusBadge[info.getValue()];
          return <Badge variant={badge.variant}>{badge.label}</Badge>;
        },
      }),
      deliveryHelper.accessor("createdAt", {
        header: "Sent",
        cell: (info) => {
          const delivery = info.row.original;
          return (
            <span className="tabular-nums text-(--fr-text-muted)">
              {relativeTime(delivery.createdAt)} · {delivery.attempts.length}{" "}
              {delivery.attempts.length === 1 ? "attempt" : "attempts"}
              {delivery.nextAttemptAt
                ? ` · next ${relativeTime(delivery.nextAttemptAt)}`
                : ""}
            </span>
          );
        },
      }),
      ...(readOnly
        ? []
        : [
            deliveryHelper.display({
              id: "actions",
              header: "",
              enableSorting: false,
              cell: (info) => {
                const delivery = info.row.original;
                return (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={
                      redeliver.isPending && redeliver.variables === delivery.id
                    }
                    onClick={() => redeliver.mutate(delivery.id)}
                  >
                    <RotateCcw /> Redeliver
                  </Button>
                );
              },
            }),
          ]),
    ],
    [readOnly, redeliver],
  );

  return (
    <SettingsCard
      title={`Deliveries to ${nameOf(endpoint)}`}
      description="The latest 50, newest first, showing 10 per page. A failed delivery is tried 8 times over about a day. An event replayed from Admin → Developers shows again, marked Replay."
    >
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" asChild>
          <Link to="/admin/integrations" search={{}}>
            <X /> Close
          </Link>
        </Button>
      </div>
      {deliveries.isError ? (
        <QueryError
          error={deliveries.error}
          retry={() => deliveries.refetch()}
        />
      ) : (
        <DataTable
          data={deliveries.data?.deliveries ?? []}
          columns={columns}
          getRowId={(row) => row.id}
          pageSize={10}
          dense
          loading={deliveries.isPending || deliveries.isFetching}
          ariaLabel="Deliveries"
          searchPlaceholder="Search deliveries…"
          globalFilterFn={(delivery, query) =>
            eventLabel(delivery.eventType).toLowerCase().includes(query) ||
            delivery.eventType.toLowerCase().includes(query) ||
            delivery.status.toLowerCase().includes(query)
          }
          emptyState={
            <EmptyState
              icon={<ScrollText aria-hidden className="size-5" />}
              title="Nothing sent yet"
              description="Send a test, or wait for one of its events. Each delivery shows here with every attempt."
            />
          }
          renderSubRow={(delivery) => (
            <details
              data-delivery-details={eventLabel(delivery.eventType)}
              className="group pt-1"
            >
              <summary className="cursor-pointer text-(--fr-text-muted) hover:text-foreground">
                Attempts and payload
              </summary>
              <ol
                aria-label="Attempts"
                className="mt-1 grid divide-y divide-(--fr-card-border)"
              >
                {delivery.attempts.map((attempt) => (
                  <AttemptLine key={attempt.id} attempt={attempt} />
                ))}
              </ol>
              <pre className="mt-2 max-h-60 overflow-auto rounded-lg border border-(--fr-card-border) bg-(--fr-input) p-2.5 font-mono text-[12px] text-foreground leading-[1.6]">
                {JSON.stringify(delivery.payload, null, 2)}
              </pre>
            </details>
          )}
        />
      )}
    </SettingsCard>
  );
}

export default function AdminIntegrationsPage() {
  const webhooks = useQuery(webhooksOptions);
  const session = useQuery(sessionOptions);
  // Viewers get masked addresses from the API and no way to change them.
  const readOnly = isReadOnly(session.data?.user.role);
  const search = useSearch({ from: "/admin/integrations" });
  const [dialog, setDialog] = useState<Dialogs>(null);
  const endpoints = webhooks.data?.endpoints ?? [];
  const open = endpoints.find((endpoint) => endpoint.id === search.endpoint);
  const full = endpoints.length >= webhookLimits.endpoints;
  return (
    <div className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Integrations"
        description="Send sign-ups, first payments, finished tests, enquiries and approved affiliates to Zapier, Make or your own server as they happen. Every delivery is signed, retried if it fails, and logged here."
        actions={
          endpoints.length > 0 &&
          !full &&
          !readOnly && (
            <Button size="sm" onClick={() => setDialog({ kind: "create" })}>
              <Plus /> Add webhook
            </Button>
          )
        }
      >
        {webhooks.isError ? (
          <QueryError error={webhooks.error} retry={() => webhooks.refetch()} />
        ) : (
          <>
            {endpoints.length > 0 && (
              <KpiGrid columns={3}>
                <KpiCard
                  label="Endpoints"
                  value={`${endpoints.length} / ${webhookLimits.endpoints}`}
                  hint="Outbound webhook targets"
                />
                <KpiCard
                  label="Active"
                  value={
                    endpoints.filter((endpoint) => endpoint.enabled).length
                  }
                  hint={`${endpoints.filter((endpoint) => !endpoint.enabled).length} paused`}
                  tone="success"
                />
                <KpiCard
                  label="Last delivery failing"
                  value={
                    endpoints.filter(
                      (endpoint) => endpoint.lastDelivery?.status === "failed",
                    ).length
                  }
                  hint="Endpoints needing attention"
                  tone={
                    endpoints.some(
                      (endpoint) => endpoint.lastDelivery?.status === "failed",
                    )
                      ? "destructive"
                      : "default"
                  }
                />
              </KpiGrid>
            )}
            <SettingsCard title="Webhooks">
              <EndpointsTable
                endpoints={endpoints}
                loading={webhooks.isPending || webhooks.isFetching}
                openId={open?.id}
                readOnly={readOnly}
                onCreate={() => setDialog({ kind: "create" })}
                onEdit={(endpoint) => setDialog({ kind: "edit", endpoint })}
                onSecret={(secret) =>
                  setDialog({ kind: "secret", secret, rolled: true })
                }
              />
            </SettingsCard>
            {open && (
              <Deliveries key={open.id} endpoint={open} readOnly={readOnly} />
            )}
          </>
        )}
      </SettingsPage>
      <Dialog
        open={dialog !== null}
        onOpenChange={(next) => {
          // The secret stays up until it's been copied.
          if (!next && dialog?.kind !== "secret") setDialog(null);
        }}
      >
        <DialogContent className="max-w-[480px]">
          <div className="grid gap-1">
            <DialogTitle>
              {dialog?.kind === "edit"
                ? "Edit webhook"
                : dialog?.kind === "secret"
                  ? dialog.rolled
                    ? "New signing secret"
                    : "Webhook added"
                  : "Add a webhook"}
            </DialogTitle>
            <DialogDescription>
              {dialog?.kind === "secret"
                ? "Keep it with the code that receives the webhooks."
                : "Events are POSTed as JSON to this address as they happen."}
            </DialogDescription>
          </div>
          {dialog?.kind === "secret" ? (
            <SecretReveal
              secret={dialog.secret}
              rolled={dialog.rolled}
              onDone={() => setDialog(null)}
            />
          ) : dialog ? (
            <EndpointForm
              endpoint={dialog.kind === "edit" ? dialog.endpoint : undefined}
              onCancel={() => setDialog(null)}
              onDone={(created) =>
                setDialog(
                  created
                    ? { kind: "secret", secret: created.secret, rolled: false }
                    : null,
                )
              }
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
