/*
 * Admin → Health (/admin/health, PRD 170): Customer health score churn radar,
 * expansion readiness signals, and in-app pulse NPS feedback table.
 */
import {
  type HealthBand,
  healthBandLabels,
  type NpsResponseItem,
  type WorkspaceHealthItem,
} from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
  Progress,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  HeartPulse,
  MessageSquareHeart,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { problemOf } from "../../../lib/api";
import { useReadOnly } from "../../admin/export-link";
import { ListToolbar } from "../../admin/list";
import {
  adminHealthKey,
  adminHealthOptions,
  refreshAdminHealth,
} from "../queries";

type BandFilter = "all" | HealthBand | "expansion";
type NpsFilter = "all" | "promoter" | "passive" | "detractor";

const bandVariant: Record<HealthBand, "success" | "warning" | "destructive"> = {
  healthy: "success",
  at_risk: "warning",
  critical: "destructive",
};

const impactVariant = {
  positive: "success",
  warning: "warning",
  negative: "destructive",
} as const;

const npsCategoryVariant = {
  promoter: "success",
  passive: "neutral",
  detractor: "destructive",
} as const;

const npsCategoryLabel = {
  promoter: "Promoter",
  passive: "Passive",
  detractor: "Detractor",
} as const;

const workspaceCol = createDataTableColumnHelper<WorkspaceHealthItem>();
const npsCol = createDataTableColumnHelper<NpsResponseItem>();

function formatTimestamp(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export default function AdminHealthPage() {
  const readOnly = useReadOnly();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const search = useSearch({ from: "/admin/health" });
  const activeTab = search.tab === "nps" ? "nps" : "radar";

  const health = useQuery(adminHealthOptions);

  const [bandFilter, setBandFilter] = useState<BandFilter>("all");
  const [npsFilter, setNpsFilter] = useState<NpsFilter>("all");

  const refreshMutation = useMutation({
    mutationFn: () => refreshAdminHealth(),
    onSuccess: async (result) => {
      toast.success(
        `Refreshed health scores for ${result.refreshed} ${result.refreshed === 1 ? "workspace" : "workspaces"}.`,
      );
      await queryClient.invalidateQueries({ queryKey: adminHealthKey });
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  const filteredWorkspaces = useMemo(() => {
    const rows = health.data?.workspaces ?? [];
    if (bandFilter === "all") return rows;
    if (bandFilter === "expansion") {
      return rows.filter((row) => row.expansionReady);
    }
    return rows.filter((row) => row.band === bandFilter);
  }, [health.data?.workspaces, bandFilter]);

  const filteredResponses = useMemo(() => {
    const rows = health.data?.responses ?? [];
    if (npsFilter === "all") return rows;
    return rows.filter((row) => row.category === npsFilter);
  }, [health.data?.responses, npsFilter]);

  const workspaceColumns = useMemo(
    () => [
      workspaceCol.accessor("organizationName", {
        header: "Workspace",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="grid min-w-0 max-w-64 gap-0.5 py-0.5">
              <div className="flex items-center gap-1.5">
                <Link
                  to="/admin/organisations"
                  className="truncate font-[550] text-foreground hover:underline"
                >
                  {item.organizationName}
                </Link>
                <Badge variant="outline" className="capitalize">
                  {item.plan}
                </Badge>
              </div>
              <span className="truncate text-[11px] text-muted-foreground">
                {item.organizationSlug} · {item.metrics.memberCount}{" "}
                {item.metrics.memberCount === 1 ? "member" : "members"} ·{" "}
                {item.metrics.activeUsers7d} active (7d)
              </span>
            </div>
          );
        },
      }),
      workspaceCol.accessor("score", {
        header: "Health score",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="grid w-36 gap-1">
              <div className="flex items-center justify-between text-[12px] tabular-nums">
                <span className="font-[600] text-foreground">
                  {item.score}
                  <span className="font-normal text-muted-foreground">
                    /100
                  </span>
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {item.metrics.activationPercent}% setup
                </span>
              </div>
              <Progress
                value={item.score}
                label={`Health score ${item.score} out of 100`}
              />
            </div>
          );
        },
      }),
      workspaceCol.accessor("band", {
        header: "Status",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={bandVariant[item.band]}>
                {healthBandLabels[item.band]}
              </Badge>
              {item.expansionReady && (
                <Badge variant="tint" className="gap-1">
                  <TrendingUp className="size-2.5" aria-hidden />
                  Expansion ready
                </Badge>
              )}
            </div>
          );
        },
      }),
      workspaceCol.display({
        id: "factors",
        header: "Top signals",
        cell: ({ row }) => {
          const factors = row.original.factors.slice(0, 3);
          if (factors.length === 0) {
            return (
              <span className="text-[12px] text-muted-foreground">
                Neutral baseline
              </span>
            );
          }
          return (
            <div className="flex flex-wrap gap-1">
              {factors.map((factor) => (
                <Badge
                  key={factor.key}
                  variant={impactVariant[factor.impact]}
                  title={factor.detail}
                >
                  {factor.label}
                </Badge>
              ))}
            </div>
          );
        },
      }),
    ],
    [],
  );

  const npsColumns = useMemo(
    () => [
      npsCol.accessor("score", {
        header: "Score",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center gap-2">
              <Badge
                variant={npsCategoryVariant[item.category]}
                className="tabular-nums"
              >
                {item.score}/10
              </Badge>
              <span className="text-[12px] text-muted-foreground">
                {npsCategoryLabel[item.category]}
              </span>
            </div>
          );
        },
      }),
      npsCol.accessor("comment", {
        header: "Comment",
        cell: (info) => {
          const text = info.getValue();
          return text ? (
            <p className="max-w-96 text-[12px] text-foreground leading-[1.45]">
              {text}
            </p>
          ) : (
            <span className="text-[12px] text-muted-foreground">
              No comment
            </span>
          );
        },
      }),
      npsCol.accessor("userName", {
        header: "Customer",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="grid gap-0.5">
              <span className="font-[550] text-[12px] text-foreground">
                {item.userName}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {item.userEmail}
              </span>
            </div>
          );
        },
      }),
      npsCol.accessor("organizationName", {
        header: "Workspace",
        cell: (info) =>
          info.getValue() ? (
            <span className="text-[12px] text-foreground">
              {info.getValue()}
            </span>
          ) : (
            <span className="text-[12px] text-muted-foreground">—</span>
          ),
      }),
      npsCol.accessor("createdAt", {
        header: "Submitted",
        cell: (info) => (
          <span className="whitespace-nowrap text-[12px] text-muted-foreground tabular-nums">
            {formatTimestamp(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );

  const summary = health.data?.summary;
  const npsScore = summary?.npsSummary.nps ?? null;
  const npsDisplay =
    npsScore === null ? "—" : npsScore > 0 ? `+${npsScore}` : String(npsScore);

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListToolbar title="Customer health" total={summary?.totalWorkspaces}>
        <Button
          size="sm"
          variant="secondary"
          disabled={readOnly || refreshMutation.isPending}
          title={
            readOnly
              ? "This account is read-only and cannot trigger a score refresh."
              : undefined
          }
          onClick={() => refreshMutation.mutate()}
        >
          <RefreshCw
            className={refreshMutation.isPending ? "animate-spin" : undefined}
          />
          {refreshMutation.isPending ? "Refreshing…" : "Refresh scores"}
        </Button>
      </ListToolbar>

      {summary && (
        <dl
          className="grid grid-cols-2 gap-px border-border border-b bg-border sm:grid-cols-4"
          aria-label="Customer health summary"
        >
          <div className="bg-background px-5 py-3">
            <dt className="text-[11px] text-muted-foreground">
              Average health
            </dt>
            <dd className="flex flex-wrap items-baseline gap-2">
              <span className="font-[600] text-[18px] text-foreground tabular-nums">
                {summary.avgScore !== null ? `${summary.avgScore}/100` : "—"}
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {summary.healthyCount} healthy
              </span>
            </dd>
          </div>
          <div className="bg-background px-5 py-3">
            <dt className="text-[11px] text-muted-foreground">
              At-risk &amp; critical
            </dt>
            <dd className="flex flex-wrap items-baseline gap-2">
              <span className="font-[600] text-[18px] text-foreground tabular-nums">
                {summary.atRiskCount + summary.criticalCount}
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {summary.criticalCount} critical · {summary.atRiskCount} at risk
              </span>
            </dd>
          </div>
          <div className="bg-background px-5 py-3">
            <dt className="text-[11px] text-muted-foreground">
              Expansion ready
            </dt>
            <dd className="flex flex-wrap items-baseline gap-2">
              <span className="font-[600] text-[18px] text-foreground tabular-nums">
                {summary.expansionReadyCount}
              </span>
              <span className="text-[11px] text-muted-foreground">
                healthy near limit
              </span>
            </dd>
          </div>
          <div className="bg-background px-5 py-3">
            <dt className="text-[11px] text-muted-foreground">NPS</dt>
            <dd className="flex flex-wrap items-baseline gap-2">
              <span className="font-[600] text-[18px] text-foreground tabular-nums">
                {npsDisplay}
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {summary.npsSummary.total}{" "}
                {summary.npsSummary.total === 1 ? "response" : "responses"}
              </span>
            </dd>
          </div>
        </dl>
      )}

      <div className="border-border border-b px-5 pt-2">
        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            void navigate({
              to: "/admin/health",
              search: value === "nps" ? { tab: "nps" } : {},
              replace: true,
            });
          }}
        >
          <TabsList className="justify-start gap-1">
            <TabsTrigger value="radar">Churn radar</TabsTrigger>
            <TabsTrigger value="nps">NPS feedback</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-5">
        {health.isLoading ? (
          <Loading />
        ) : health.isError ? (
          <QueryError error={health.error} retry={() => health.refetch()} />
        ) : activeTab === "radar" ? (
          <DataTable
            data={filteredWorkspaces}
            columns={workspaceColumns}
            getRowId={(row) => row.organizationId}
            pageSize={10}
            ariaLabel="Workspace health scores"
            searchPlaceholder="Search workspace, plan or signal…"
            searchLabel="Search workspaces"
            globalFilterFn={(row, query) =>
              row.organizationName.toLowerCase().includes(query) ||
              row.organizationSlug.toLowerCase().includes(query) ||
              row.plan.toLowerCase().includes(query) ||
              healthBandLabels[row.band].toLowerCase().includes(query) ||
              row.factors.some((factor) =>
                factor.label.toLowerCase().includes(query),
              )
            }
            toolbar={
              <Select
                value={bandFilter}
                onValueChange={(value) => setBandFilter(value as BandFilter)}
              >
                <SelectTrigger
                  aria-label="Filter by health band"
                  className="h-8 w-44 text-[12px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All workspaces</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                  <SelectItem value="at_risk">At risk</SelectItem>
                  <SelectItem value="healthy">Healthy</SelectItem>
                  <SelectItem value="expansion">Expansion ready</SelectItem>
                </SelectContent>
              </Select>
            }
            emptyState={
              <EmptyState
                icon={<HeartPulse className="size-5" />}
                title="No workspaces match this filter"
                description="Workspaces appear here automatically as teams sign up and use the product."
              />
            }
          />
        ) : (
          <DataTable
            data={filteredResponses}
            columns={npsColumns}
            getRowId={(row) => row.id}
            pageSize={10}
            ariaLabel="NPS feedback responses"
            searchPlaceholder="Search comment, customer or workspace…"
            searchLabel="Search NPS feedback"
            globalFilterFn={(row, query) =>
              (row.comment ?? "").toLowerCase().includes(query) ||
              row.userName.toLowerCase().includes(query) ||
              row.userEmail.toLowerCase().includes(query) ||
              (row.organizationName ?? "").toLowerCase().includes(query) ||
              npsCategoryLabel[row.category].toLowerCase().includes(query)
            }
            toolbar={
              <Select
                value={npsFilter}
                onValueChange={(value) => setNpsFilter(value as NpsFilter)}
              >
                <SelectTrigger
                  aria-label="Filter by NPS category"
                  className="h-8 w-40 text-[12px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All responses</SelectItem>
                  <SelectItem value="promoter">Promoters (9–10)</SelectItem>
                  <SelectItem value="passive">Passives (7–8)</SelectItem>
                  <SelectItem value="detractor">Detractors (0–6)</SelectItem>
                </SelectContent>
              </Select>
            }
            emptyState={
              <EmptyState
                icon={<MessageSquareHeart className="size-5" />}
                title="No NPS responses yet"
                description="Signed-in customers are gently prompted in-app every 90 days; their scores and comments show up here."
              />
            }
          />
        )}
      </div>
    </div>
  );
}
