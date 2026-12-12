import {
  type ApiSecurityEvent,
  type ApiSecurityEventType,
  type ApiSecurityPolicyUpdate,
  type ApiSecuritySurface,
  apiSecurityEventLabels,
  apiSecurityEventTypes,
  apiSecurityOverviewSchema,
  apiSecurityPolicySchema,
  apiSecuritySurfaceLabels,
  apiSecuritySurfaces,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  createDataTableColumnHelper,
  DataTable,
  KpiCard,
  KpiGrid,
  Panel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { api, post } from "../../lib/api";

const eventCol = createDataTableColumnHelper<ApiSecurityEvent>();
const ALL = "__all__";

function eventVariant(
  type: ApiSecurityEventType,
): "destructive" | "warning" | "neutral" | "tint" {
  if (
    type === "destructive_blocked" ||
    type === "kill_switch" ||
    type === "prompt_injection_flagged"
  ) {
    return "destructive";
  }
  if (type === "ip_blocked" || type === "rate_limited") return "warning";
  if (type === "surface_disabled") return "tint";
  return "neutral";
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdminSecuritySection({ readOnly }: { readOnly: boolean }) {
  const queryClient = useQueryClient();
  const [surface, setSurface] = useState<string>(ALL);
  const [eventType, setEventType] = useState<string>(ALL);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const queryKey = [
    "admin",
    "developers",
    "security",
    { surface, eventType, search, page, pageSize },
  ] as const;

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      if (surface !== ALL) params.set("surface", surface);
      if (eventType !== ALL) params.set("eventType", eventType);
      if (search.trim()) params.set("q", search.trim());
      return api(
        `/api/admin/developers/security?${params.toString()}`,
        apiSecurityOverviewSchema,
        signal,
      );
    },
  });

  const policyMutation = useMutation({
    mutationFn: (patch: ApiSecurityPolicyUpdate) =>
      post(
        "/api/admin/developers/security/policy",
        apiSecurityPolicySchema,
        patch,
        "PATCH",
      ),
    onSuccess: () => {
      toast.success("Security policy updated");
      void queryClient.invalidateQueries({
        queryKey: ["admin", "developers", "security"],
      });
    },
    onError: (err) => toast.error(err.message),
  });

  const columns = useMemo(
    () => [
      eventCol.accessor("createdAt", {
        header: "Time",
        cell: (info) => (
          <span className="whitespace-nowrap tabular-nums text-[12px]">
            {formatDateTime(info.getValue())}
          </span>
        ),
      }),
      eventCol.accessor("surface", {
        header: "Surface",
        cell: (info) => (
          <Badge variant="neutral">
            {apiSecuritySurfaceLabels[info.getValue()]}
          </Badge>
        ),
      }),
      eventCol.accessor("eventType", {
        header: "Event",
        cell: (info) => (
          <Badge variant={eventVariant(info.getValue())}>
            {apiSecurityEventLabels[info.getValue()]}
          </Badge>
        ),
      }),
      eventCol.accessor("pathOrTool", {
        header: "Route or tool",
        cell: ({ row }) => (
          <span className="font-mono text-[12px] text-foreground">
            {row.original.method ? `${row.original.method} ` : ""}
            {row.original.pathOrTool}
          </span>
        ),
      }),
      eventCol.accessor("keyPrefix", {
        header: "Key / IP hash",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-(--fr-text-muted)">
            {row.original.keyPrefix ? `${row.original.keyPrefix}…` : "—"}
            {row.original.ipHash ? ` · ${row.original.ipHash.slice(0, 8)}` : ""}
          </span>
        ),
      }),
      eventCol.accessor("detail", {
        header: "Detail",
        enableSorting: false,
        cell: (info) => (
          <span className="block max-w-72 truncate text-[12px] text-(--fr-text-muted)">
            {info.getValue() || "—"}
          </span>
        ),
      }),
    ],
    [],
  );

  if (query.isPending) return <Loading />;
  if (query.isError) {
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  }

  const { policy, stats, events, totalEvents } = query.data;
  const anyPaused =
    !policy.customerApiEnabled ||
    !policy.customerMcpEnabled ||
    !policy.adminApiKeysEnabled ||
    !policy.adminMcpKeysEnabled;

  const toggleRows: Array<{
    key: keyof ApiSecurityPolicyUpdate;
    label: string;
    description: string;
    checked: boolean;
  }> = [
    {
      key: "customerApiEnabled",
      label: "Customer REST API v1 (/api/v1/*)",
      description:
        "Allow organisations with an entitled plan to authenticate org_live_ keys against /api/v1/*.",
      checked: policy.customerApiEnabled,
    },
    {
      key: "customerMcpEnabled",
      label: "Customer MCP Server (/api/v1/mcp)",
      description:
        "Allow customer AI agents to connect to the isolated tenant-scoped MCP server.",
      checked: policy.customerMcpEnabled,
    },
    {
      key: "adminApiKeysEnabled",
      label: "Admin API keys on REST (/api/admin/*)",
      description:
        "Allow scoped adm_live_ keys to call /api/admin/* routes. Interactive admin sessions stay unaffected.",
      checked: policy.adminApiKeysEnabled,
    },
    {
      key: "adminMcpKeysEnabled",
      label: "Admin API keys on MCP (/api/mcp)",
      description:
        "Allow scoped adm_live_ keys with mcp:invoke to connect to Admin MCP.",
      checked: policy.adminMcpKeysEnabled,
    },
    {
      key: "requireApprovalForDestructiveMcp",
      label: "Require approval for destructive MCP tools",
      description:
        "Route destructive admin MCP tool calls from API keys into the human Approval Queue before executing.",
      checked: policy.requireApprovalForDestructiveMcp,
    },
  ];

  return (
    <div className="grid gap-5">
      <KpiGrid columns={4}>
        <KpiCard
          label="Security events (24h)"
          value={stats.blocked24h}
          tone={stats.blocked24h > 0 ? "warning" : "default"}
          hint="Blocked auth, scopes & IPs"
        />
        <KpiCard
          label="Rate limits hit (24h)"
          value={stats.rateLimited24h}
          hint="429 responses issued"
        />
        <KpiCard
          label="Active admin keys"
          value={stats.activeAdminKeys}
          hint="Scoped adm_live_ keys"
        />
        <KpiCard
          label="Active customer keys"
          value={stats.activeOrgKeys}
          hint="Tenant-pinned org_live_ keys"
        />
      </KpiGrid>

      {anyPaused && (
        <Alert tone="warning" title="One or more API / MCP surfaces are paused">
          Callers on paused surfaces immediately receive{" "}
          <code className="font-mono text-[12px]">503 SURFACE_DISABLED</code>{" "}
          until you re-enable them below.
        </Alert>
      )}

      <Panel title="API & MCP Guardrails and Surface Kill Switches">
        <p className="mb-3 text-[13px] text-(--fr-text-muted)">
          Pause any programmatic surface instantly during an incident. Only
          interactive admin browser sessions can change these controls — API
          keys can never weaken security policies.
        </p>
        <div className="grid divide-y divide-border">
          {toggleRows.map((row) => (
            <div
              key={row.key}
              className="flex items-center justify-between gap-4 py-3"
            >
              <div className="grid gap-0.5">
                <span className="font-[550] text-[13px] text-foreground">
                  {row.label}
                </span>
                <span className="text-[12px] text-(--fr-text-muted)">
                  {row.description}
                </span>
              </div>
              <Switch
                aria-label={row.label}
                checked={row.checked}
                disabled={readOnly || policyMutation.isPending}
                onCheckedChange={(checked) =>
                  policyMutation.mutate({ [row.key]: checked })
                }
              />
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="API & MCP Security Events">
        <DataTable
          data={events}
          columns={columns}
          getRowId={(row) => row.id}
          ariaLabel="API and MCP security events"
          loading={query.isFetching}
          searchValue={search}
          onSearchChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
          searchPlaceholder="Filter by path, tool, or key prefix..."
          manualPagination={{
            page,
            pageSize,
            total: totalEvents,
            onPageChange: setPage,
            onPageSizeChange: (size) => {
              setPageSize(size);
              setPage(1);
            },
          }}
          toolbar={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={surface}
                onValueChange={(next) => {
                  setSurface(next);
                  setPage(1);
                }}
              >
                <SelectTrigger
                  aria-label="Filter by surface"
                  className="w-auto min-w-36"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All surfaces</SelectItem>
                  {apiSecuritySurfaces.map((item: ApiSecuritySurface) => (
                    <SelectItem key={item} value={item}>
                      {apiSecuritySurfaceLabels[item]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={eventType}
                onValueChange={(next) => {
                  setEventType(next);
                  setPage(1);
                }}
              >
                <SelectTrigger
                  aria-label="Filter by event type"
                  className="w-auto min-w-44"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All event types</SelectItem>
                  {apiSecurityEventTypes.map((item: ApiSecurityEventType) => (
                    <SelectItem key={item} value={item}>
                      {apiSecurityEventLabels[item]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          }
          emptyState={
            <div className="grid justify-items-center gap-1.5 py-4">
              <ShieldCheck className="size-5 text-(--fr-text-muted)" />
              <span>No blocked API or MCP security events recorded.</span>
            </div>
          }
        />
      </Panel>
    </div>
  );
}
