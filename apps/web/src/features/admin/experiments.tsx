import {
  type ExperimentInsight,
  type ExperimentStatus,
  type ExperimentSummary,
  experimentLimits,
  isSampleData,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ChanceMeter,
  cn,
  createDataTableColumnHelper,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Feedback,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SeriesSwatch,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  ExternalLink,
  FlaskConical,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  Trophy,
  Wand2,
} from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { relativeTime } from "../account/shared";
import {
  CompleteDialog,
  DeleteExperimentDialog,
  StartAnywayDialog,
  startNeedsCheck,
  useExperimentMutations,
} from "../experiments/actions";
import {
  DashboardMetrics,
  flagOrder,
  flagTitle,
  LiveTests,
  NeedsDecision,
} from "../experiments/dashboard";
import { Opportunities } from "../experiments/opportunities";
import {
  count,
  dashboardOptions,
  durationCopy,
  experimentOptions,
  keyIndex,
  percent,
  scheduleCopy,
  signedPercent,
  statusCopy,
} from "../experiments/queries";
import { useTestPath } from "../experiments/test-path";
import { ListToolbar } from "./list";
import type { ExperimentSortKey } from "./search";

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

const MOBILE_PAGE_SIZE = 10;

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

/** The most urgent decision a test needs, in words. */
function FlagBadge({ test }: { test: ExperimentInsight }) {
  const flags = flagOrder.filter((flag) => test.flags.includes(flag));
  const first = flags[0];
  if (!first) return null;
  return (
    <Badge
      variant={
        first === "srm" ? "warning" : first === "winner" ? "tint" : "neutral"
      }
      title={flags.map((flag) => flagTitle[flag]).join(" · ")}
      className="shrink-0 whitespace-nowrap"
    >
      {flagTitle[first]}
      {flags.length > 1 && ` +${flags.length - 1}`}
    </Badge>
  );
}

// A started test still short of the sample it needs before it can be
// called.
const sampling = (test: ExperimentInsight) =>
  (test.status === "running" || test.status === "paused") && test.progress < 1;

function SampleMeter({
  test,
  className,
}: {
  test: ExperimentInsight;
  className?: string;
}) {
  return (
    <span
      className={cn("block", className)}
      title={`${percent(test.progress, 0)} of the minimum sample: ${count(experimentLimits.minVisitors)} visitors in every variant`}
    >
      <ChanceMeter
        label={`Sample collected for ${test.name}`}
        value={test.progress}
        neutral
        className="h-1"
      />
    </span>
  );
}

function ChanceCell({ test }: { test: ExperimentInsight }) {
  if (!test.leader || test.status === "draft")
    return <span className="text-(--fr-text-muted)">—</span>;
  return (
    <span className="flex items-center gap-2">
      <ChanceMeter
        label={`Chance ${test.leader.name} is best`}
        value={test.leader.best}
        threshold={experimentLimits.winnerChance}
        index={keyIndex(test.leader.key)}
      />
      <span className="w-8 shrink-0 text-right tabular-nums">
        {percent(test.leader.best, 0)}
      </span>
    </span>
  );
}

type SortDir = "asc" | "desc";

const sortLabel: Record<ExperimentSortKey, string> = {
  name: "Name",
  page: "Page",
  status: "Status",
  best: "Chance best",
  visitors: "Visitors",
  rate: "Conversion",
  duration: "Duration",
  updated: "Updated",
};

// Live tests first, finished ones last.
const statusOrder: Record<ExperimentStatus, number> = {
  running: 0,
  paused: 1,
  draft: 2,
  completed: 3,
};

const elapsed = (test: ExperimentInsight) =>
  test.startedAt
    ? (test.endedAt ? Date.parse(test.endedAt) : Date.now()) -
      Date.parse(test.startedAt)
    : null;

// What each column sorts by; null (nothing to show yet) always sorts last.
const sortValue: Record<
  ExperimentSortKey,
  (test: ExperimentInsight) => string | number | null
> = {
  name: (test) => test.name,
  page: (test) => test.pageTitle,
  status: (test) => statusOrder[test.status],
  best: (test) =>
    test.leader && test.status !== "draft" ? test.leader.best : null,
  visitors: (test) => test.visitors,
  rate: (test) => (test.visitors ? test.conversions / test.visitors : null),
  duration: elapsed,
  updated: (test) => Date.parse(test.updatedAt),
};

// Words read A to Z first; numbers and dates biggest or newest first.
const firstDir: Record<ExperimentSortKey, SortDir> = {
  name: "asc",
  page: "asc",
  status: "asc",
  best: "desc",
  visitors: "desc",
  rate: "desc",
  duration: "desc",
  updated: "desc",
};

export function sortExperiments(
  tests: ExperimentInsight[],
  key: ExperimentSortKey,
  dir: SortDir,
) {
  const value = sortValue[key];
  const sign = dir === "asc" ? 1 : -1;
  return [...tests].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    if (left === null || right === null) {
      if (left !== right) return left === null ? 1 : -1;
    } else if (left !== right) {
      return (
        sign *
        (typeof left === "string" && typeof right === "string"
          ? left.localeCompare(right, "en-GB", { sensitivity: "base" })
          : Number(left) - Number(right))
      );
    }
    // Ties: the most recently changed first.
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
}

type RowAction = {
  type:
    | "start"
    | "pause"
    | "resume"
    | "complete"
    | "apply"
    | "duplicate"
    | "delete";
  test: ExperimentInsight;
};

// Menu clicks and keys bubble through the portal to the row; keep them off
// it so choosing an item doesn't also open the test.
const stop = (event: MouseEvent | KeyboardEvent) => event.stopPropagation();

function RowActions({
  test,
  onAction,
}: {
  test: ExperimentInsight;
  onAction: (action: RowAction) => void;
}) {
  const [open, setOpen] = useState(false);
  const pageDraft = test.status === "draft" && test.kind === "page";
  // A page draft's variants, to offer each one's editor; fetched on open.
  const detail = useQuery({
    ...experimentOptions(test.id),
    enabled: open && pageDraft,
  });
  const live = test.status === "running" || test.status === "paused";
  const shown = useTestPath([test.pageSlug]);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Actions for ${test.name}`}
          onClick={stop}
          onKeyDown={stop}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-52"
        onClick={stop}
        onKeyDown={stop}
      >
        {pageDraft && (
          <>
            <DropdownMenuLabel>Build</DropdownMenuLabel>
            {detail.isPending ? (
              <DropdownMenuItem disabled>Loading variants…</DropdownMenuItem>
            ) : (
              detail.data?.variants.slice(1).map((variant) => (
                <DropdownMenuItem key={variant.id} asChild>
                  <Link
                    to="/admin/experiments/$experimentId/variants/$variantId/edit"
                    params={{ experimentId: test.id, variantId: variant.id }}
                  >
                    <Pencil />
                    Edit {variant.name}
                    {variant.changed === false ? (
                      <span className="ml-auto text-(--fr-warning)">
                        Not changed
                      </span>
                    ) : variant.stale ? (
                      <span className="ml-auto text-(--fr-warning)">
                        Page changed
                      </span>
                    ) : null}
                  </Link>
                </DropdownMenuItem>
              ))
            )}
            <DropdownMenuSeparator />
          </>
        )}
        {test.status === "draft" && test.kind === "block" && (
          <>
            <DropdownMenuItem asChild>
              <Link
                to="/admin/pages/$pageId/edit"
                params={{ pageId: test.pageId }}
              >
                <Pencil />
                Build arms in the page editor
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {test.status === "draft" && (
          <DropdownMenuItem
            disabled={pageDraft && detail.isPending}
            onSelect={() => onAction({ type: "start", test })}
          >
            <Play />
            Start test
          </DropdownMenuItem>
        )}
        {test.status === "running" && (
          <DropdownMenuItem onSelect={() => onAction({ type: "pause", test })}>
            <Pause />
            Pause
          </DropdownMenuItem>
        )}
        {test.status === "paused" && (
          <DropdownMenuItem onSelect={() => onAction({ type: "resume", test })}>
            <Play />
            Resume
          </DropdownMenuItem>
        )}
        {live && (
          <DropdownMenuItem
            onSelect={() => onAction({ type: "complete", test })}
          >
            <Trophy />
            Complete…
          </DropdownMenuItem>
        )}
        {test.status === "completed" && test.winnerVariantId && (
          <DropdownMenuItem onSelect={() => onAction({ type: "apply", test })}>
            <Wand2 />
            Apply winner to page
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <a href={shown.path(test.pageSlug)} target="_blank" rel="noreferrer">
            <ExternalLink />
            View page
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link
            to="/admin/experiments/$experimentId/compare"
            params={{ experimentId: test.id }}
          >
            <Columns2 />
            Compare variants
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => onAction({ type: "duplicate", test })}
        >
          <Copy />
          Duplicate
        </DropdownMenuItem>
        {!live && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => onAction({ type: "delete", test })}
            >
              <Trash2 />
              Delete…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A test as a card, for widths too narrow for the table. */
function TestCard({
  test,
  onAction,
}: {
  test: ExperimentInsight;
  onAction: (action: RowAction) => void;
}) {
  const started = test.status !== "draft";
  return (
    <li className="relative flex items-start gap-2 border-border border-b py-3 pr-2.5 pl-5 hover:bg-button">
      <div className="grid min-w-0 flex-1 gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {/* The link covers the card, so a tap anywhere opens the test. */}
          <Link
            to="/admin/experiments/$experimentId"
            params={{ experimentId: test.id }}
            className="min-w-0 truncate font-[550] text-foreground no-underline after:absolute after:inset-0 hover:underline"
          >
            {test.name}
          </Link>
          <ExperimentStatusBadge status={test.status} />
          {isSampleData(test.id) && <SampleDataBadge />}
          {test.allocation === "bandit" && (
            <Badge variant="label">Bandit</Badge>
          )}
          <FlagBadge test={test} />
        </div>
        <span className="truncate text-muted-foreground">
          {test.pageTitle}
          <span className="ml-1.5 text-(--fr-text-muted)">
            {test.kind === "block" ? "section" : "page"}
          </span>
        </span>
        {started && test.leader && (
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,9rem)] items-center gap-3">
            <LeaderCell test={test} />
            <ChanceCell test={test} />
          </div>
        )}
        <dl className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground tabular-nums">
          <div className="flex gap-1">
            <dt className="sr-only">Visitors</dt>
            <dd>
              {count(test.visitors)} visitor{test.visitors === 1 ? "" : "s"}
            </dd>
          </div>
          {test.visitors > 0 && (
            <div className="flex gap-1">
              <dt className="sr-only">Conversion</dt>
              <dd>{percent(test.conversions / test.visitors)} convert</dd>
            </div>
          )}
          {test.startedAt && (
            <div className="flex gap-1">
              <dt className="sr-only">Duration</dt>
              <dd>{durationCopy(test.startedAt, test.endedAt)}</dd>
            </div>
          )}
          {scheduleCopy(test) && (
            <div className="flex gap-1">
              <dt className="sr-only">Schedule</dt>
              <dd>{scheduleCopy(test)}</dd>
            </div>
          )}
          <div className="flex gap-1">
            <dt className="sr-only">Updated</dt>
            <dd>Updated {relativeTime(test.updatedAt)}</dd>
          </div>
        </dl>
        {sampling(test) && (
          <span className="flex items-center gap-2 text-(--fr-text-muted)">
            <SampleMeter test={test} className="w-24 shrink-0" />
            <span className="tabular-nums">
              {percent(test.progress, 0)} of the sample
            </span>
          </span>
        )}
      </div>
      <div className="relative">
        <RowActions test={test} onAction={onAction} />
      </div>
    </li>
  );
}

const columnHelper = createDataTableColumnHelper<ExperimentInsight>();

export default function AdminExperimentsPage() {
  const search = useSearch({ from: "/admin/experiments" });
  const navigate = useNavigate({ from: "/admin/experiments" });
  const dashboard = useQuery(dashboardOptions);
  const data = dashboard.data;
  const all = data?.experiments ?? [];
  const term = search.q?.toLowerCase() ?? "";
  const status = search.status ?? "all";
  const sort = search.sort ?? "updated";
  const dir = search.dir ?? firstDir[sort];
  const filtered = useMemo(
    () =>
      all.filter(
        (experiment) =>
          (status === "all" || experiment.status === status) &&
          (!term ||
            experiment.name.toLowerCase().includes(term) ||
            experiment.pageTitle.toLowerCase().includes(term) ||
            experiment.pageSlug.toLowerCase().includes(term)),
      ),
    [all, status, term],
  );
  const experiments = useMemo(
    () => sortExperiments(filtered, sort, dir),
    [filtered, sort, dir],
  );
  const mobileFilterKey = `${status}:${term}:${sort}:${dir}`;
  const [mobilePaging, setMobilePaging] = useState({
    key: mobileFilterKey,
    page: 0,
  });
  const mobilePage =
    mobilePaging.key === mobileFilterKey ? mobilePaging.page : 0;
  const setMobilePage = (updater: (page: number) => number) =>
    setMobilePaging((prev) => ({
      key: mobileFilterKey,
      page: updater(prev.key === mobileFilterKey ? prev.page : 0),
    }));
  const mobilePageCount = Math.max(
    1,
    Math.ceil(experiments.length / MOBILE_PAGE_SIZE),
  );
  const safeMobilePage = Math.min(mobilePage, mobilePageCount - 1);
  const mobileSlice = experiments.slice(
    safeMobilePage * MOBILE_PAGE_SIZE,
    (safeMobilePage + 1) * MOBILE_PAGE_SIZE,
  );

  const onSort = (column: ExperimentSortKey) => {
    const next: SortDir =
      column === sort ? (dir === "asc" ? "desc" : "asc") : firstDir[column];
    const fallback = column === "updated" && next === firstDir.updated;
    void navigate({
      search: (prev) => ({
        ...prev,
        sort: fallback ? undefined : column,
        dir: fallback || next === firstDir[column] ? undefined : next,
      }),
      replace: true,
    });
  };
  const emptyCopy = term
    ? "No experiments match."
    : `No ${tabs.find((tab) => tab.value === status)?.label.toLowerCase()} experiments.`;
  const open = useCallback(
    (id: string) =>
      void navigate({
        to: "/admin/experiments/$experimentId",
        params: { experimentId: id },
      }),
    [navigate],
  );
  const { act, apply, duplicate, destroy, error } = useExperimentMutations({
    onDuplicated: (copy) => open(copy.id),
  });
  const [dialog, setDialog] = useState<RowAction | null>(null);
  // Complete and start need the variants; the row menu has usually fetched
  // them already.
  const target = useQuery({
    ...experimentOptions(dialog?.test.id ?? ""),
    enabled: dialog?.type === "complete" || dialog?.type === "start",
  });
  const close = () => setDialog(null);
  const onAction = useCallback(
    (action: RowAction) => {
      const { id } = action.test;
      switch (action.type) {
        case "pause":
        case "resume":
          return act.mutate({ id, action: { action: action.type } });
        case "apply":
          return apply.mutate(id);
        case "duplicate":
          return duplicate.mutate(id);
        case "start":
          // Only a page test can have a variant that is still the page.
          if (action.test.kind !== "page")
            return act.mutate({ id, action: { action: "start" } });
          return setDialog(action);
        default:
          setDialog(action);
      }
    },
    [act, apply, duplicate],
  );

  const columns = useMemo(
    () => [
      columnHelper.accessor((row) => row.name, {
        id: "name",
        header: "Name",
        sortDescFirst: false,
        cell: ({ row }) => {
          const experiment = row.original;
          return (
            <span className="flex items-center gap-2">
              <Link
                to="/admin/experiments/$experimentId"
                params={{ experimentId: experiment.id }}
                onClick={stop}
                className="truncate text-inherit no-underline hover:underline"
              >
                {experiment.name}
              </Link>
              {isSampleData(experiment.id) && <SampleDataBadge />}
              {experiment.allocation === "bandit" && (
                <Badge variant="label">Bandit</Badge>
              )}
              <FlagBadge test={experiment} />
            </span>
          );
        },
      }),
      columnHelper.accessor((row) => row.pageTitle, {
        id: "page",
        header: "Page",
        sortDescFirst: false,
        cell: ({ row }) => {
          const experiment = row.original;
          return (
            <span>
              {experiment.pageTitle}
              <span className="ml-1.5 text-(--fr-text-muted)">
                {experiment.kind === "block" ? "section" : "page"}
              </span>
            </span>
          );
        },
      }),
      columnHelper.accessor((row) => statusOrder[row.status], {
        id: "status",
        header: "Status",
        sortDescFirst: false,
        cell: ({ row }) => (
          <ExperimentStatusBadge status={row.original.status} />
        ),
      }),
      columnHelper.display({
        id: "leader",
        header: "Leader",
        enableSorting: false,
        cell: ({ row }) => <LeaderCell test={row.original} />,
      }),
      columnHelper.accessor(
        (row) =>
          row.leader && row.status !== "draft" ? row.leader.best : undefined,
        {
          id: "best",
          header: "Chance best",
          sortDescFirst: true,
          sortUndefined: "last",
          cell: ({ row }) => <ChanceCell test={row.original} />,
        },
      ),
      columnHelper.accessor((row) => row.visitors, {
        id: "visitors",
        header: "Visitors",
        sortDescFirst: true,
        cell: ({ row }) => {
          const experiment = row.original;
          return (
            <div className="text-right tabular-nums">
              {count(experiment.visitors)}
              {sampling(experiment) && (
                <SampleMeter test={experiment} className="mt-1 ml-auto w-14" />
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor(
        (row) => (row.visitors ? row.conversions / row.visitors : undefined),
        {
          id: "rate",
          header: "Conversion",
          sortDescFirst: true,
          sortUndefined: "last",
          cell: ({ row }) => {
            const experiment = row.original;
            return (
              <div className="text-right tabular-nums">
                {experiment.visitors
                  ? percent(experiment.conversions / experiment.visitors)
                  : "—"}
              </div>
            );
          },
        },
      ),
      columnHelper.accessor((row) => elapsed(row) ?? undefined, {
        id: "duration",
        header: "Duration",
        sortDescFirst: true,
        sortUndefined: "last",
        cell: ({ row }) => {
          const experiment = row.original;
          return (
            <div className="text-right tabular-nums">
              {experiment.status === "draft" && experiment.startsAt
                ? scheduleCopy(experiment)
                : durationCopy(experiment.startedAt, experiment.endedAt)}
              {experiment.status === "running" && experiment.endsAt && (
                <span className="block text-(--fr-text-muted)">
                  {scheduleCopy(experiment)}
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor((row) => Date.parse(row.updatedAt), {
        id: "updated",
        header: "Updated",
        sortDescFirst: true,
        cell: ({ row }) => {
          const experiment = row.original;
          return (
            <div
              className="text-right text-muted-foreground"
              title={new Date(experiment.updatedAt).toLocaleString("en-GB")}
            >
              {relativeTime(experiment.updatedAt)}
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <RowActions test={row.original} onAction={onAction} />
          </div>
        ),
      }),
    ],
    [onAction],
  );

  // A page test starts at once unless a variant is still the page or shows
  // an old copy of it; then the dialog asks first. If the variants can't be
  // read, the server's own checks still apply.
  const needsCheck =
    dialog?.type === "start" &&
    target.data?.id === dialog.test.id &&
    startNeedsCheck(target.data);
  const { mutate: startTest } = act;
  const checked =
    dialog?.type === "start" &&
    (target.isError || (target.data?.id === dialog.test.id && !needsCheck));
  useEffect(() => {
    if (!checked || !dialog) return;
    setDialog(null);
    startTest({ id: dialog.test.id, action: { action: "start" } });
  }, [checked, dialog, startTest]);

  const initialSorting = useMemo(
    () => [{ id: sort, desc: dir === "desc" }],
    [sort, dir],
  );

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
          <>
            <div className="grid gap-6 p-5 empty:hidden">
              <Opportunities hideEmpty />
            </div>
            <EmptyState />
          </>
        ) : (
          <>
            <div className="grid gap-6 p-5">
              <DashboardMetrics data={data} />
              <NeedsDecision tests={all} />
              <Opportunities />
              <LiveTests data={data} />
            </div>
            <section aria-label="All tests" className="border-border border-t">
              <div
                data-tour="experiments-list"
                className="flex flex-wrap items-center gap-2.5 px-5 py-2.5"
              >
                <h2 className="font-[550] text-foreground">All tests</h2>
                <div className="flex-1" />
                <Segmented
                  type="single"
                  aria-label="Status"
                  value={status}
                  className="w-full whitespace-nowrap sm:w-auto sm:max-w-full sm:overflow-x-auto"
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
                      className="flex-auto px-1 sm:shrink-0 sm:flex-none sm:px-2.5"
                    >
                      <span className="truncate">{tab.label}</span>
                      <span className="text-(--fr-text-muted) tabular-nums">
                        {tab.value === "all"
                          ? all.length
                          : (data.counts[tab.value] ?? 0)}
                      </span>
                    </SegmentedItem>
                  ))}
                </Segmented>
              </div>
              <div className="flex items-center gap-1.5 px-5 pb-2.5 md:hidden">
                <span className="text-muted-foreground">Sort by</span>
                <Select
                  value={sort}
                  onValueChange={(value) => onSort(value as ExperimentSortKey)}
                >
                  <SelectTrigger
                    aria-label="Sort by"
                    className="w-auto min-w-28"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(sortLabel) as ExperimentSortKey[]).map(
                      (key) => (
                        <SelectItem key={key} value={key}>
                          {sortLabel[key]}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={
                    dir === "asc"
                      ? "Ascending; sort descending"
                      : "Descending; sort ascending"
                  }
                  onClick={() => onSort(sort)}
                >
                  {dir === "asc" ? <ArrowUp /> : <ArrowDown />}
                </Button>
              </div>
              {(error || apply.isSuccess) && (
                <div className="px-5 pb-2.5">
                  <Feedback
                    error={error}
                    notice={
                      !error && apply.isSuccess
                        ? "The winner is now the page's draft. Open the page to review and publish it."
                        : null
                    }
                  />
                </div>
              )}
              <div className="md:hidden">
                <ul aria-label="Tests" className="border-border border-t">
                  {mobileSlice.length === 0 && (
                    <li className="px-5 py-8 text-center text-muted-foreground">
                      {emptyCopy}
                    </li>
                  )}
                  {mobileSlice.map((experiment) => (
                    <TestCard
                      key={experiment.id}
                      test={experiment}
                      onAction={onAction}
                    />
                  ))}
                </ul>
                {mobilePageCount > 1 && (
                  <div className="flex items-center justify-between gap-2 px-5 py-3 text-(--fr-text-muted) text-[12px]">
                    <span className="tabular-nums">
                      Page {safeMobilePage + 1} of {mobilePageCount}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={safeMobilePage === 0}
                        onClick={() =>
                          setMobilePage((page) => Math.max(0, page - 1))
                        }
                      >
                        <ChevronLeft /> Previous
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={safeMobilePage >= mobilePageCount - 1}
                        onClick={() =>
                          setMobilePage((page) =>
                            Math.min(mobilePageCount - 1, page + 1),
                          )
                        }
                      >
                        Next <ChevronRight />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
              <div className="px-5 pb-5 max-md:hidden">
                <DataTable
                  ariaLabel="Experiments"
                  data={filtered}
                  columns={columns}
                  getRowId={(row) => row.id}
                  pageSize={10}
                  initialSorting={initialSorting}
                  searchPlaceholder="Filter tests or pages…"
                  searchLabel="Filter tests"
                  globalFilterFn={(row, query) =>
                    row.name.toLowerCase().includes(query) ||
                    row.pageTitle.toLowerCase().includes(query) ||
                    row.pageSlug.toLowerCase().includes(query)
                  }
                  emptyState={emptyCopy}
                  onRowClick={(row) => open(row.id)}
                />
              </div>
            </section>
          </>
        )}
      </div>
      {dialog?.type === "complete" && target.data && (
        <CompleteDialog
          experiment={target.data}
          suggested={dialog.test.suggestedWinnerId}
          open
          onOpenChange={(next) => !next && close()}
          pending={act.isPending}
          onComplete={(winnerVariantId) =>
            act.mutate(
              {
                id: dialog.test.id,
                action: { action: "complete", winnerVariantId },
              },
              { onSuccess: close },
            )
          }
        />
      )}
      <StartAnywayDialog
        experiment={target.data}
        open={needsCheck}
        onOpenChange={(next) => !next && close()}
        onStart={() => {
          if (dialog)
            act.mutate({ id: dialog.test.id, action: { action: "start" } });
          close();
        }}
      />
      <DeleteExperimentDialog
        name={dialog?.test.name ?? ""}
        open={dialog?.type === "delete"}
        onOpenChange={(next) => !next && close()}
        onDelete={() => {
          if (dialog) destroy.mutate(dialog.test.id);
          close();
        }}
      />
    </div>
  );
}
