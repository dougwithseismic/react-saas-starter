import {
  type ExperimentInsight,
  type ExperimentStatus,
  type ExperimentSummary,
  experimentLimits,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ChanceMeter,
  Segmented,
  SegmentedItem,
  SeriesSwatch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { FlaskConical, Plus } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import {
  DashboardMetrics,
  LiveTests,
  NeedsDecision,
} from "../experiments/dashboard";
import {
  count,
  dashboardOptions,
  durationCopy,
  keyIndex,
  percent,
  signedPercent,
  statusCopy,
} from "../experiments/queries";
import { EmptyRow, ListToolbar, SelectableRow } from "./list";

export function ExperimentStatusBadge({
  status,
}: {
  status: ExperimentSummary["status"];
}) {
  const variant =
    status === "running"
      ? "tint"
      : status === "paused"
        ? "warning"
        : status === "completed"
          ? "component"
          : "neutral";
  return <Badge variant={variant}>{statusCopy[status]}</Badge>;
}

export const selectClass =
  "h-7.5 w-full min-w-0 rounded-md border border-transparent bg-input px-[5px] text-(--fr-input-text) outline-none focus:border-(--fr-input-border-active)";

function NewExperimentButton() {
  return (
    <Button asChild>
      <Link to="/admin/experiments/new">
        <Plus />
        New experiment
      </Link>
    </Button>
  );
}

const tabs: { value: ExperimentStatus | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "running", label: "Running" },
  { value: "draft", label: "Drafts" },
  { value: "paused", label: "Paused" },
  { value: "completed", label: "Completed" },
];

function EmptyState() {
  return (
    <div className="mx-auto grid max-w-[420px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <FlaskConical className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Find out what converts
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        Test a whole page or one section against variants you build in the
        editor. Visitors are split on the server before the page renders, and
        sign-ups and first payments count as well as clicks.
      </p>
      <NewExperimentButton />
    </div>
  );
}

function LeaderCell({ test }: { test: ExperimentInsight }) {
  const leader = test.leader;
  if (!leader) return <span className="text-(--fr-text-muted)">—</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <SeriesSwatch index={keyIndex(leader.key)} />
      <span className="truncate">{leader.name}</span>
      {leader.uplift !== null && (
        <span className="text-muted-foreground tabular-nums">
          {signedPercent(leader.uplift)}
        </span>
      )}
    </span>
  );
}

export default function AdminExperimentsPage() {
  const search = useSearch({ from: "/admin/experiments" });
  const navigate = useNavigate({ from: "/admin/experiments" });
  const dashboard = useQuery(dashboardOptions);
  const data = dashboard.data;
  const all = data?.experiments ?? [];
  const term = search.q?.toLowerCase() ?? "";
  const status = search.status ?? "all";
  const experiments = all.filter(
    (experiment) =>
      (status === "all" || experiment.status === status) &&
      (!term ||
        experiment.name.toLowerCase().includes(term) ||
        experiment.pageTitle.toLowerCase().includes(term)),
  );
  const open = (id: string) =>
    void navigate({
      to: "/admin/experiments/$experimentId",
      params: { experimentId: id },
    });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Experiments"
        total={data?.experiments.length}
        search={search.q}
        onSearch={(q) =>
          void navigate({ search: (prev) => ({ ...prev, q: q || undefined }) })
        }
      >
        <NewExperimentButton />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        {dashboard.isError ? (
          <div className="p-5">
            <QueryError
              error={dashboard.error}
              retry={() => dashboard.refetch()}
            />
          </div>
        ) : dashboard.isPending ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : !data || all.length === 0 ? (
          <EmptyState />
        ) : (
          <>
            <div className="grid gap-6 p-5">
              <DashboardMetrics data={data} />
              <NeedsDecision tests={all} />
              <LiveTests data={data} />
            </div>
            <section aria-label="All tests" className="border-border border-t">
              <div className="flex flex-wrap items-center gap-2.5 px-5 py-2.5">
                <h2 className="font-[550] text-foreground">All tests</h2>
                <div className="flex-1" />
                <Segmented
                  type="single"
                  aria-label="Status"
                  value={status}
                  className="w-auto max-w-full overflow-x-auto whitespace-nowrap"
                  onValueChange={(value) =>
                    value &&
                    void navigate({
                      search: (prev) => ({
                        ...prev,
                        status:
                          value === "all"
                            ? undefined
                            : (value as ExperimentStatus),
                      }),
                    })
                  }
                >
                  {tabs.map((tab) => (
                    <SegmentedItem
                      key={tab.value}
                      value={tab.value}
                      className="shrink-0 px-2.5"
                    >
                      {tab.label}
                      <span className="text-(--fr-text-muted) tabular-nums">
                        {tab.value === "all"
                          ? all.length
                          : (data.counts[tab.value] ?? 0)}
                      </span>
                    </SegmentedItem>
                  ))}
                </Segmented>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead className="max-md:hidden">Page</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="max-lg:hidden">Leader</TableHead>
                    <TableHead className="w-36 max-xl:hidden">
                      Chance best
                    </TableHead>
                    <TableHead className="text-right">Visitors</TableHead>
                    <TableHead className="text-right max-md:hidden">
                      Conversion
                    </TableHead>
                    <TableHead className="text-right max-lg:hidden">
                      Duration
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {experiments.length === 0 && (
                    <EmptyRow columns={8}>
                      {term
                        ? "No experiments match."
                        : `No ${tabs.find((tab) => tab.value === status)?.label.toLowerCase()} experiments.`}
                    </EmptyRow>
                  )}
                  {experiments.map((experiment) => (
                    <SelectableRow
                      key={experiment.id}
                      selected={false}
                      onSelect={() => open(experiment.id)}
                      onDoubleClick={() => open(experiment.id)}
                    >
                      <TableCell>
                        <span className="flex items-center gap-2">
                          {experiment.name}
                          {experiment.allocation === "bandit" && (
                            <Badge variant="label">Bandit</Badge>
                          )}
                          {experiment.flags.length > 0 && (
                            <span
                              role="img"
                              aria-label="Needs a decision"
                              title="Needs a decision"
                              className="size-1.5 shrink-0 rounded-full bg-(--fr-warning)"
                            />
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="max-md:hidden">
                        {experiment.pageTitle}
                        <span className="ml-1.5 text-(--fr-text-muted)">
                          {experiment.kind === "block" ? "section" : "page"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <ExperimentStatusBadge status={experiment.status} />
                      </TableCell>
                      <TableCell className="max-lg:hidden">
                        <LeaderCell test={experiment} />
                      </TableCell>
                      <TableCell className="max-xl:hidden">
                        {experiment.leader && experiment.status !== "draft" ? (
                          <span className="flex items-center gap-2">
                            <ChanceMeter
                              label={`Chance ${experiment.leader.name} is best`}
                              value={experiment.leader.best}
                              threshold={experimentLimits.winnerChance}
                              index={keyIndex(experiment.leader.key)}
                            />
                            <span className="w-8 shrink-0 text-right tabular-nums">
                              {percent(experiment.leader.best, 0)}
                            </span>
                          </span>
                        ) : (
                          <span className="text-(--fr-text-muted)">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(experiment.visitors)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums max-md:hidden">
                        {experiment.visitors
                          ? percent(
                              experiment.conversions / experiment.visitors,
                            )
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums max-lg:hidden">
                        {durationCopy(experiment.startedAt, experiment.endedAt)}
                      </TableCell>
                    </SelectableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
