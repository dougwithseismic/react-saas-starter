/*
 * Self-serve organisation webhooks panel (PRD 164): CRUD endpoints, pick
 * subscribed events, toggle enabled, rotate signing secret (shown once), send
 * test ping, and inspect/retry recent deliveries in a 10/page DataTable.
 */
import {
  type OrgWebhookDelivery,
  type OrgWebhookEndpoint,
  type OrgWebhookEndpointCreated,
  type OrgWebhookEvent,
  orgWebhookDeleteSchema,
  orgWebhookDeliverySchema,
  orgWebhookEndpointCreatedSchema,
  orgWebhookEndpointCreateSchema,
  orgWebhookEndpointSchema,
  orgWebhookEventInfo,
  orgWebhookLimits,
  orgWebhookSecretSchema,
  orgWebhookSubscribableEvents,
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
  Field,
  Input,
  Panel,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Webhook,
} from "lucide-react";
import { type FormEvent, useId, useMemo, useState } from "react";
import { post, remove } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { CopyBlock } from "../account/tokens";
import {
  orgApiBasePath,
  orgApiKey,
  orgWebhookDeliveriesOptions,
} from "./queries";

const deliveryColumnHelper = createDataTableColumnHelper<OrgWebhookDelivery>();

const deliveryStatusBadge = {
  delivered: { label: "Delivered", variant: "success" },
  pending: { label: "Pending", variant: "warning" },
  failed: { label: "Failed", variant: "destructive" },
} as const;

export function WebhooksPanel({
  organizationId,
  endpoints,
  entitled,
  canManage,
}: {
  organizationId: string;
  endpoints: OrgWebhookEndpoint[];
  entitled: boolean;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<OrgWebhookEndpoint | undefined>(
    undefined,
  );
  const [secretReveal, setSecretReveal] = useState<{
    secret: string;
    rotated: boolean;
  } | null>(null);
  const [deleting, setDeleting] = useState<OrgWebhookEndpoint | null>(null);
  const [rotating, setRotating] = useState<OrgWebhookEndpoint | null>(null);
  const [selectedEndpointId, setSelectedEndpointId] = useState<string>("");

  const deliveriesQuery = useQuery(
    orgWebhookDeliveriesOptions(
      organizationId,
      selectedEndpointId || undefined,
    ),
  );

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: orgApiKey(organizationId) });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      post(
        `${orgApiBasePath(organizationId)}/webhooks/${encodeURIComponent(id)}`,
        orgWebhookEndpointSchema,
        { enabled },
        "PATCH",
      ),
    onSuccess: (updated) => {
      void refresh();
      toast.success(updated.enabled ? "Endpoint enabled" : "Endpoint paused");
    },
    onError: (error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (endpointId: string) =>
      remove(
        `${orgApiBasePath(organizationId)}/webhooks/${encodeURIComponent(endpointId)}`,
        orgWebhookDeleteSchema,
      ),
    onSuccess: () => {
      if (deleting && selectedEndpointId === deleting.id)
        setSelectedEndpointId("");
      void refresh();
      toast.success("Webhook endpoint deleted");
      setDeleting(null);
    },
    onError: (error) => toast.error(error.message),
  });

  const rotateMutation = useMutation({
    mutationFn: (endpointId: string) =>
      post(
        `${orgApiBasePath(organizationId)}/webhooks/${encodeURIComponent(endpointId)}/rotate-secret`,
        orgWebhookSecretSchema,
        {},
      ),
    onSuccess: (result) => {
      void refresh();
      setRotating(null);
      setSecretReveal({ secret: result.secret, rotated: true });
    },
    onError: (error) => toast.error(error.message),
  });

  const testPingMutation = useMutation({
    mutationFn: (endpointId: string) =>
      post(
        `${orgApiBasePath(organizationId)}/webhooks/${encodeURIComponent(endpointId)}/test`,
        orgWebhookDeliverySchema,
        {},
      ),
    onSuccess: (delivery) => {
      void refresh();
      if (delivery.status === "delivered")
        toast.success(
          `Test ping delivered (${delivery.responseStatus ?? 200})`,
        );
      else toast.error(delivery.error ?? "Test ping failed");
    },
    onError: (error) => toast.error(error.message),
  });

  const retryMutation = useMutation({
    mutationFn: (delivery: OrgWebhookDelivery) =>
      post(
        `${orgApiBasePath(organizationId)}/webhooks/${encodeURIComponent(delivery.endpointId)}/deliveries/${encodeURIComponent(delivery.id)}/retry`,
        orgWebhookDeliverySchema,
        {},
      ),
    onSuccess: (delivery) => {
      void refresh();
      if (delivery.status === "delivered")
        toast.success(`Delivery succeeded (${delivery.responseStatus ?? 200})`);
      else toast.error(delivery.error ?? "Retry failed");
    },
    onError: (error) => toast.error(error.message),
  });

  const endpointById = useMemo(
    () => new Map(endpoints.map((ep) => [ep.id, ep])),
    [endpoints],
  );

  const deliveryColumns = useMemo(
    () => [
      deliveryColumnHelper.accessor("event", {
        header: "Event",
        cell: ({ row }) => (
          <div className="grid gap-0.5">
            <span className="font-mono text-[12px] text-foreground">
              {row.original.event}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {row.original.eventId}
            </span>
          </div>
        ),
      }),
      deliveryColumnHelper.accessor("endpointId", {
        header: "Endpoint",
        cell: ({ getValue }) => {
          const ep = endpointById.get(getValue());
          return (
            <span className="max-w-52 truncate text-[13px] text-muted-foreground">
              {ep ? ep.description || ep.url : getValue()}
            </span>
          );
        },
      }),
      deliveryColumnHelper.accessor("status", {
        header: "Status",
        cell: ({ row }) => {
          const badge = deliveryStatusBadge[row.original.status];
          return (
            <div className="grid gap-0.5">
              <div className="flex items-center gap-1.5">
                <Badge variant={badge.variant}>{badge.label}</Badge>
                {row.original.responseStatus !== null && (
                  <span className="font-mono text-[12px] text-muted-foreground">
                    {row.original.responseStatus}
                  </span>
                )}
              </div>
              {row.original.error && (
                <span className="max-w-60 truncate text-[12px] text-destructive">
                  {row.original.error}
                </span>
              )}
            </div>
          );
        },
      }),
      deliveryColumnHelper.accessor("attempts", {
        header: "Attempts",
        cell: ({ getValue }) => (
          <span className="text-muted-foreground">{getValue()}</span>
        ),
      }),
      deliveryColumnHelper.accessor("createdAt", {
        header: "When",
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap text-muted-foreground">
            {relativeTime(getValue())}
          </span>
        ),
      }),
      deliveryColumnHelper.display({
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="secondary"
              disabled={!canManage || !entitled}
              loading={
                retryMutation.isPending &&
                retryMutation.variables?.id === row.original.id
              }
              onClick={() => retryMutation.mutate(row.original)}
            >
              <RotateCcw className="size-3.5" />
              Retry
            </Button>
          </div>
        ),
      }),
    ],
    [canManage, entitled, endpointById, retryMutation],
  );

  return (
    <div className="grid gap-5">
      <Panel title="Webhooks">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-muted-foreground">
            Receive signed HTTPS POST notifications when organisation events
            happen. Payloads are signed with HMAC-SHA256 in{" "}
            <code>X-Webhook-Signature</code>.
          </p>
          {entitled && (
            <Button
              size="sm"
              disabled={!canManage}
              onClick={() => {
                setEditing(undefined);
                setFormOpen(true);
              }}
            >
              <Plus className="size-3.5" />
              Add endpoint
            </Button>
          )}
        </div>
        {endpoints.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-border border-dashed px-6 py-8 text-center">
            <Webhook className="size-6 text-muted-foreground" />
            <p className="font-[550] text-foreground">No webhook endpoints</p>
            <p className="max-w-md text-[13px] text-muted-foreground">
              Add a public <code>https://</code> endpoint to listen for member,
              billing, and API key events in real time.
            </p>
            {entitled && (
              <Button
                size="sm"
                className="mt-1"
                disabled={!canManage}
                onClick={() => {
                  setEditing(undefined);
                  setFormOpen(true);
                }}
              >
                <Plus className="size-3.5" />
                Add endpoint
              </Button>
            )}
          </div>
        ) : (
          <div className="grid gap-3">
            {endpoints.map((endpoint) => (
              <div
                key={endpoint.id}
                className="grid gap-3 rounded-lg border border-border bg-card p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="grid min-w-0 gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-[550] text-foreground">
                        {endpoint.description || endpoint.url}
                      </span>
                      <Badge variant={endpoint.enabled ? "success" : "neutral"}>
                        {endpoint.enabled ? "Active" : "Paused"}
                      </Badge>
                    </div>
                    {endpoint.description && (
                      <code className="truncate font-mono text-[12px] text-muted-foreground">
                        {endpoint.url}
                      </code>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {endpoint.events.map((event) => (
                        <Badge key={event} variant="neutral">
                          {event}
                        </Badge>
                      ))}
                      <span className="ml-1 font-mono text-[12px] text-muted-foreground">
                        {endpoint.secretHint}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Switch
                      aria-label={`Toggle ${endpoint.description || endpoint.url}`}
                      checked={endpoint.enabled}
                      disabled={!canManage || !entitled}
                      onCheckedChange={(enabled) =>
                        toggleMutation.mutate({ id: endpoint.id, enabled })
                      }
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!canManage || !entitled}
                      loading={
                        testPingMutation.isPending &&
                        testPingMutation.variables === endpoint.id
                      }
                      onClick={() => testPingMutation.mutate(endpoint.id)}
                    >
                      <Send className="size-3.5" />
                      Send test ping
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!canManage || !entitled}
                      onClick={() => setRotating(endpoint)}
                    >
                      <RefreshCw className="size-3.5" />
                      Rotate secret
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!canManage || !entitled}
                      onClick={() => {
                        setEditing(endpoint);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="size-3.5" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!canManage}
                      onClick={() => setDeleting(endpoint)}
                    >
                      <Trash2 className="size-3.5" />
                      Delete
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Recent deliveries">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-muted-foreground">
            Latest outbound webhook delivery attempts with HTTP status and
            manual retry.
          </p>
          {endpoints.length > 0 && (
            <select
              aria-label="Filter deliveries by endpoint"
              value={selectedEndpointId}
              onChange={(event) => setSelectedEndpointId(event.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-[13px] text-foreground"
            >
              <option value="">All endpoints</option>
              {endpoints.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {ep.description || ep.url}
                </option>
              ))}
            </select>
          )}
        </div>
        <DataTable
          data={deliveriesQuery.data?.deliveries ?? []}
          columns={deliveryColumns}
          getRowId={(row) => row.id}
          pageSize={10}
          emptyState="No webhook deliveries yet. Send a test ping or trigger a subscribed event."
        />
      </Panel>

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(undefined);
        }}
      >
        <DialogContent>
          <EndpointForm
            organizationId={organizationId}
            endpoint={editing}
            onDone={(created) => {
              void refresh();
              setFormOpen(false);
              setEditing(undefined);
              if (created)
                setSecretReveal({ secret: created.secret, rotated: false });
            }}
            onCancel={() => {
              setFormOpen(false);
              setEditing(undefined);
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(secretReveal)}
        onOpenChange={(open) => {
          if (!open) setSecretReveal(null);
        }}
      >
        <DialogContent>
          <DialogTitle>Copy signing secret now</DialogTitle>
          <DialogDescription>
            {secretReveal?.rotated
              ? "The previous signing secret has stopped working immediately."
              : "Every webhook POST carries an X-Webhook-Signature header signed with this secret."}
          </DialogDescription>
          <div className="grid gap-3">
            <Alert tone="warning" title="Shown once only">
              Save this secret now. If you lose it, rotate the secret to
              generate a new one.
            </Alert>
            {secretReveal && (
              <CopyBlock
                value={secretReveal.secret}
                label="Copy webhook signing secret"
              />
            )}
            <p className="text-[13px] text-muted-foreground leading-[1.55]">
              Verify <code>X-Webhook-Signature: t=…,v1=…</code> by computing
              HMAC-SHA256 of <code>t.body</code> with this secret.
            </p>
          </div>
          <DialogFooter>
            <Button onClick={() => setSecretReveal(null)}>
              I've copied it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(rotating)}
        onOpenChange={(open) => {
          if (!open) setRotating(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Rotate signing secret?</AlertDialogTitle>
          <AlertDialogDescription>
            A new signing secret will be generated immediately for{" "}
            <code>{rotating?.url}</code>, invalidating the old one.
          </AlertDialogDescription>
          <DialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={rotateMutation.isPending}
              onClick={() => {
                if (rotating) rotateMutation.mutate(rotating.id);
              }}
            >
              Rotate secret
            </AlertDialogAction>
          </DialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Delete webhook endpoint?</AlertDialogTitle>
          <AlertDialogDescription>
            <code>{deleting?.url}</code> will stop receiving events and its
            delivery history will be deleted.
          </AlertDialogDescription>
          <DialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleting) deleteMutation.mutate(deleting.id);
              }}
            >
              Delete endpoint
            </AlertDialogAction>
          </DialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function EndpointForm({
  organizationId,
  endpoint,
  onDone,
  onCancel,
}: {
  organizationId: string;
  endpoint?: OrgWebhookEndpoint;
  onDone: (created?: OrgWebhookEndpointCreated) => void;
  onCancel: () => void;
}) {
  const urlId = useId();
  const descId = useId();
  const [url, setUrl] = useState(endpoint?.url ?? "");
  const [description, setDescription] = useState(endpoint?.description ?? "");
  const [events, setEvents] = useState<OrgWebhookEvent[]>(
    endpoint?.events ?? [...orgWebhookSubscribableEvents],
  );
  const [errors, setErrors] = useState<{ url?: string; events?: string }>({});

  const saveMutation = useMutation({
    mutationFn: (input: {
      url: string;
      description: string;
      events: OrgWebhookEvent[];
    }) =>
      endpoint
        ? post(
            `${orgApiBasePath(organizationId)}/webhooks/${encodeURIComponent(endpoint.id)}`,
            orgWebhookEndpointSchema,
            input,
            "PATCH",
          ).then(() => undefined)
        : post(
            `${orgApiBasePath(organizationId)}/webhooks`,
            orgWebhookEndpointCreatedSchema,
            input,
          ),
    onSuccess: (created) => {
      toast.success(endpoint ? "Webhook updated" : "Webhook endpoint added");
      onDone(created);
    },
    onError: (error) => setErrors({ url: error.message }),
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = orgWebhookEndpointCreateSchema.safeParse({
      url,
      description,
      events,
    });
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues)
        next[issue.path[0] === "events" ? "events" : "url"] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    saveMutation.mutate(parsed.data);
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-label={endpoint ? "Edit webhook endpoint" : "Add webhook endpoint"}
      className="grid gap-4"
    >
      <DialogTitle>
        {endpoint ? "Edit webhook endpoint" : "Add webhook endpoint"}
      </DialogTitle>
      <DialogDescription>
        Deliveries are sent as signed JSON POST requests over HTTPS.
      </DialogDescription>
      <Field
        label="Endpoint URL"
        htmlFor={urlId}
        error={errors.url}
        hint="Use a public https:// address."
      >
        <Input
          id={urlId}
          value={url}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder="https://api.example.com/webhooks"
          onChange={(event) => {
            setUrl(event.target.value);
            if (errors.url) setErrors({ ...errors, url: undefined });
          }}
        />
      </Field>
      <Field
        label="Description"
        htmlFor={descId}
        hint="Optional label to tell endpoints apart."
      >
        <Input
          id={descId}
          value={description}
          maxLength={orgWebhookLimits.descriptionMax}
          placeholder="Billing & membership sync"
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="mb-1 font-[550] text-foreground">
          Subscribed events
        </legend>
        {orgWebhookSubscribableEvents.map((id) => (
          <CheckboxField
            key={id}
            label={orgWebhookEventInfo[id].label}
            description={orgWebhookEventInfo[id].description}
            checked={events.includes(id)}
            onCheckedChange={(checked) => {
              setEvents(
                checked === true
                  ? [...events, id]
                  : events.filter((entry) => entry !== id),
              );
              if (errors.events) setErrors({ ...errors, events: undefined });
            }}
          />
        ))}
        {errors.events && (
          <p role="alert" className="text-[13px] text-destructive">
            {errors.events}
          </p>
        )}
      </fieldset>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={saveMutation.isPending}>
          {endpoint ? "Save changes" : "Add endpoint"}
        </Button>
      </DialogFooter>
    </form>
  );
}
