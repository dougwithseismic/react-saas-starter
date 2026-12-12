import {
  type PaymentProviderEventItem,
  type PaymentProviderStatus,
  paymentProviderMeta,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
  KpiCard,
  KpiGrid,
  SettingsCard,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Globe2, ShieldCheck, Webhook } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { formatDate } from "../billing/copy";
import { paymentProvidersOptions } from "./queries";

const providerCol = createDataTableColumnHelper<PaymentProviderStatus>();
const eventCol = createDataTableColumnHelper<PaymentProviderEventItem>();

function CopyPathButton({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fullUrl =
    typeof window !== "undefined" ? `${window.location.origin}${path}` : path;

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  return (
    <div className="flex items-center gap-1.5">
      <code className="rounded bg-(--fr-surface-subtle) px-1.5 py-0.5 font-mono text-xs text-foreground">
        {path}
      </code>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 w-6 p-0"
        aria-label={`Copy webhook URL ${path}`}
        onClick={() => {
          if (!navigator.clipboard?.writeText) return;
          void navigator.clipboard
            .writeText(fullUrl)
            .then(() => {
              setCopied(true);
              if (timerRef.current) clearTimeout(timerRef.current);
              timerRef.current = setTimeout(() => setCopied(false), 1800);
            })
            .catch(() => undefined);
        }}
      >
        {copied ? (
          <Check aria-hidden className="size-3.5 text-emerald-600" />
        ) : (
          <Copy aria-hidden className="size-3.5" />
        )}
      </Button>
    </div>
  );
}

export function PaymentProvidersPanel() {
  const overview = useQuery(paymentProvidersOptions);

  const providerColumns = useMemo(
    () => [
      providerCol.accessor("name", {
        header: "Provider",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-[550] text-foreground">{item.name}</span>
                {item.active && <Badge variant="success">Active</Badge>}
                {item.isMerchantOfRecord ? (
                  <Badge variant="tint">MoR</Badge>
                ) : (
                  <Badge variant="outline">Direct</Badge>
                )}
              </div>
              <span className="max-w-[340px] text-xs text-(--fr-text-muted)">
                {item.description}
              </span>
            </div>
          );
        },
      }),
      providerCol.accessor("configured", {
        header: "Status",
        cell: ({ row }) => {
          const item = row.original;
          return item.configured ? (
            <Badge variant="success">Configured</Badge>
          ) : (
            <div className="flex flex-col gap-1">
              <Badge variant="neutral">Not configured</Badge>
              {item.missingEnvVars.length > 0 && (
                <span
                  className="max-w-[200px] truncate font-mono text-[11px] text-(--fr-text-muted)"
                  title={item.missingEnvVars.join(", ")}
                >
                  Needs {item.missingEnvVars.join(", ")}
                </span>
              )}
            </div>
          );
        },
      }),
      providerCol.accessor("handlesGlobalTax", {
        header: "Tax & disputes",
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          return item.isMerchantOfRecord ? (
            <div className="flex flex-wrap gap-1">
              <Badge variant="outline">Global tax</Badge>
              <Badge variant="outline">Disputes</Badge>
            </div>
          ) : (
            <span className="text-xs text-(--fr-text-muted)">
              Optional Stripe Tax
            </span>
          );
        },
      }),
      providerCol.accessor("webhookPath", {
        header: "Webhook endpoint",
        enableSorting: false,
        cell: (info) => <CopyPathButton path={info.getValue()} />,
      }),
      providerCol.accessor("activeSubscriptions", {
        header: "Active subs",
        cell: (info) => (
          <span className="tabular-nums font-medium">{info.getValue()}</span>
        ),
      }),
      providerCol.accessor("events24h", {
        header: "Events (24h)",
        cell: (info) => (
          <span className="tabular-nums text-(--fr-text-muted)">
            {info.getValue()}
          </span>
        ),
      }),
    ],
    [],
  );

  const eventColumns = useMemo(
    () => [
      eventCol.accessor("provider", {
        header: "Provider",
        cell: (info) => {
          const id = info.getValue();
          return (
            <Badge variant="outline">
              {paymentProviderMeta[id]?.shortName ?? id}
            </Badge>
          );
        },
      }),
      eventCol.accessor("eventType", {
        header: "Event",
        cell: (info) => (
          <code className="font-mono text-xs text-foreground">
            {info.getValue()}
          </code>
        ),
      }),
      eventCol.accessor("status", {
        header: "Status",
        cell: (info) => {
          const status = info.getValue();
          const variant =
            status === "applied"
              ? "success"
              : status === "failed"
                ? "destructive"
                : "neutral";
          return <Badge variant={variant}>{status}</Badge>;
        },
      }),
      eventCol.accessor("summary", {
        header: "Summary",
        enableSorting: false,
        cell: (info) => (
          <span className="block max-w-[320px] truncate text-(--fr-text-muted)">
            {info.getValue() || "—"}
          </span>
        ),
      }),
      eventCol.accessor("receivedAt", {
        header: "Received",
        cell: (info) => (
          <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
            {formatDate(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );

  if (overview.isPending) {
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  }
  if (overview.isError) {
    return (
      <div className="p-5">
        <QueryError error={overview.error} retry={() => overview.refetch()} />
      </div>
    );
  }

  const data = overview.data;
  const activeMeta = paymentProviderMeta[data.activeProvider];
  const configuredCount = data.providers.filter((p) => p.configured).length;

  return (
    <div className="grid gap-5 p-5 max-sm:p-3">
      <KpiGrid columns={4}>
        <KpiCard
          label="Active provider"
          value={activeMeta.shortName}
          hint={data.merchantOfRecordActive ? "Merchant of Record" : "Direct"}
          tone={data.merchantOfRecordActive ? "success" : "default"}
        />
        <KpiCard
          label="Global tax & disputes"
          value={
            data.merchantOfRecordActive ? "Handled by MoR" : "Self-managed"
          }
          hint={
            data.managedPaymentsEnabled
              ? "Stripe Managed Payments on"
              : "Switch via PAYMENT_PROVIDER"
          }
          tone={data.merchantOfRecordActive ? "tint" : "default"}
        />
        <KpiCard
          label="Configured providers"
          value={`${configuredCount} / ${data.providers.length}`}
          hint="Env credentials ready"
        />
        <KpiCard
          label="MoR webhook events (24h)"
          value={data.totalEvents24h}
          hint="Normalized & deduplicated"
        />
      </KpiGrid>

      <Alert tone="info">
        Switch providers at any time by setting{" "}
        <code className="font-mono text-xs">PAYMENT_PROVIDER</code> (
        <code className="font-mono text-xs">stripe</code>,{" "}
        <code className="font-mono text-xs">stripe_managed</code>,{" "}
        <code className="font-mono text-xs">paddle</code>,{" "}
        <code className="font-mono text-xs">lemonsqueezy</code>, or{" "}
        <code className="font-mono text-xs">whop</code>) or enabling{" "}
        <code className="font-mono text-xs">STRIPE_MANAGED_PAYMENTS=on</code>.
        All webhook endpoints verify provider signatures and normalize events
        into the same subscription, credit, and affiliate ledgers.
      </Alert>

      <SettingsCard
        title="Payment providers & Merchant of Record"
        description="Direct Stripe or turnkey Merchant of Record options. Physical store carts and instalments automatically fall back to standard Stripe when Stripe Managed Payments is enabled."
      >
        <DataTable
          columns={providerColumns}
          data={data.providers}
          getRowId={(row) => row.id}
          ariaLabel="Payment providers"
          searchPlaceholder="Filter providers…"
        />
      </SettingsCard>

      <SettingsCard
        title="Recent provider webhook events"
        description="Idempotent webhook deliveries received across Paddle, Lemon Squeezy, and Whop endpoints."
      >
        {data.recentEvents.length === 0 ? (
          <EmptyState
            icon={<Webhook aria-hidden className="size-5" />}
            title="No MoR webhook events yet"
            description="When Paddle, Lemon Squeezy, or Whop delivers a signed webhook, its normalized result appears here."
          />
        ) : (
          <DataTable
            columns={eventColumns}
            data={data.recentEvents}
            getRowId={(row) => row.id}
            ariaLabel="Recent provider webhook events"
            searchPlaceholder="Search provider events…"
          />
        )}
      </SettingsCard>

      <div className="flex items-center gap-2 text-xs text-(--fr-text-muted)">
        {data.merchantOfRecordActive ? (
          <ShieldCheck aria-hidden className="size-4 text-emerald-600" />
        ) : (
          <Globe2 aria-hidden className="size-4" />
        )}
        <span>
          Webhooks are the single writer of subscription state across all
          providers. Configure the provider&apos;s signing secret before
          directing live traffic.
        </span>
      </div>
    </div>
  );
}
