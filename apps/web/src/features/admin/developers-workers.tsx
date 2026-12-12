/*
 * Admin → Developers — Background Workers (PRD 163): live health snapshot of
 * every periodic server task registered on the server's `TaskScheduler`
 * (intervals, run counts, durations, error counts and last failure).
 */
import type { BackgroundWorker } from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
  SettingsCard,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Activity, RefreshCw, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { relativeTime } from "../account/shared";
import { workersOptions } from "./queries";

function formatInterval(ms: number) {
  if (ms >= 24 * 60 * 60 * 1000)
    return `${Math.round(ms / (24 * 60 * 60 * 1000))} d`;
  if (ms >= 60 * 60 * 1000) return `${Math.round(ms / (60 * 60 * 1000))} h`;
  if (ms >= 60 * 1000) return `${Math.round(ms / (60 * 1000))} m`;
  return `${Math.round(ms / 1000)} s`;
}

function statusOf(worker: BackgroundWorker) {
  if (worker.running) return { label: "Running", variant: "tint" as const };
  if (worker.lastError)
    return { label: "Failing", variant: "destructive" as const };
  if (worker.runCount === 0)
    return { label: "Idle", variant: "neutral" as const };
  return { label: "Healthy", variant: "success" as const };
}

const col = createDataTableColumnHelper<BackgroundWorker>();

export function WorkersSection() {
  const query = useQuery(workersOptions);

  const columns = useMemo(
    () => [
      col.accessor("name", {
        header: "Worker",
        cell: (info) => (
          <span className="font-mono text-[12px] text-foreground">
            {info.getValue()}
          </span>
        ),
      }),
      col.display({
        id: "status",
        header: "Status",
        cell: ({ row }) => {
          const badge = statusOf(row.original);
          return <Badge variant={badge.variant}>{badge.label}</Badge>;
        },
      }),
      col.accessor("intervalMs", {
        header: "Interval",
        cell: (info) => (
          <span className="text-(--fr-text-muted) tabular-nums">
            Every {formatInterval(info.getValue())}
          </span>
        ),
      }),
      col.accessor("runCount", {
        header: "Runs",
        cell: (info) => (
          <span className="tabular-nums">
            {info.getValue().toLocaleString()}
          </span>
        ),
      }),
      col.accessor("errorCount", {
        header: "Errors",
        cell: (info) => {
          const count = info.getValue();
          return count > 0 ? (
            <span className="inline-flex items-center gap-1 font-medium text-destructive tabular-nums">
              <TriangleAlert aria-hidden className="size-3.5" />
              {count.toLocaleString()}
            </span>
          ) : (
            <span className="text-(--fr-text-muted) tabular-nums">0</span>
          );
        },
      }),
      col.accessor("lastDurationMs", {
        header: "Last duration",
        cell: (info) => {
          const ms = info.getValue();
          return (
            <span className="text-(--fr-text-muted) tabular-nums">
              {ms === null ? "—" : `${ms} ms`}
            </span>
          );
        },
      }),
      col.accessor("lastRunAt", {
        header: "Last run",
        cell: (info) => {
          const at = info.getValue();
          return (
            <span className="text-(--fr-text-muted)">
              {at ? relativeTime(at) : "Not yet"}
            </span>
          );
        },
      }),
      col.accessor("lastError", {
        header: "Last error",
        enableSorting: false,
        cell: (info) => {
          const message = info.getValue();
          return message ? (
            <span
              className="block max-w-[260px] truncate font-mono text-[11px] text-destructive"
              title={message}
            >
              {message}
            </span>
          ) : (
            <span className="text-(--fr-text-muted)">—</span>
          );
        },
      }),
    ],
    [],
  );

  const workers = query.data?.workers ?? [];
  const failingCount = workers.filter((w) => Boolean(w.lastError)).length;

  return (
    <SettingsCard
      title="Background workers"
      description="Periodic sweeps, queues and pruners running inside this API process. Every worker is overlap-guarded and stopped cleanly on shutdown; refreshes every 15 seconds."
    >
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : workers.length === 0 ? (
        <EmptyState
          icon={<Activity aria-hidden className="size-5" />}
          title="No background workers reported"
          description="Workers register when the API process starts through apps/server/src/index.ts."
        />
      ) : (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-(--fr-text-muted)">
            <div className="flex flex-wrap items-center gap-2">
              <span>{workers.length} active workers</span>
              <span>·</span>
              {failingCount > 0 ? (
                <Badge variant="destructive">{failingCount} failing</Badge>
              ) : (
                <Badge variant="success">All healthy</Badge>
              )}
            </div>
            <Button
              size="sm"
              variant="secondary"
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw /> Refresh
            </Button>
          </div>
          <DataTable
            columns={columns}
            data={workers}
            searchPlaceholder="Search workers…"
          />
        </div>
      )}
    </SettingsCard>
  );
}
