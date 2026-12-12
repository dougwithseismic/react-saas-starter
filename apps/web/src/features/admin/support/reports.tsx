/*
 * Admin → Support → Reports (PRD 143, part B1): how the team did over the
 * last 7, 30 or 90 days. Conversations started, the first response and the
 * time to resolve (median and 90th percentile), ratings, each day on a
 * chart and each person in a table, the agent included; Download CSV gets
 * the same figures. The range is in the address (`?days=30`). The figures
 * all come from the server, and the read-only demo reads them too.
 * Under them, admins ask for a zip of every conversation (part B2).
 */
import {
  isReadOnly,
  type SupportReport,
  type SupportReportDays,
  type SupportReportPerson,
  type SupportReportRatings,
  type SupportReportTimes,
  supportReportDays,
  supportReportMinutes,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ChartLegend,
  cn,
  createDataTableColumnHelper,
  DataTable,
  Metric,
  Segmented,
  SegmentedItem,
  TrendChart,
  type TrendSeries,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Bot, ChevronLeft, Download } from "lucide-react";
import { Loading, QueryError } from "../../../components/query-state";
import { sessionOptions } from "../../auth/queries";
import { DataExportCard } from "../../data-export/card";
import { count, shortDay } from "../../experiments/queries";
import { ExportLink } from "../export-link";
import {
  supportExportPath,
  supportReportCsvHref,
  supportReportOptions,
} from "./reports-queries";

const rated = (ratings: SupportReportRatings) =>
  ratings.good + ratings.okay + ratings.bad;

const share = (value: number) => `${Math.round(value * 100)}%`;

/** A spread's hint: its 90th percentile, or what it means that there's none. */
const spread = (times: SupportReportTimes, none: string) =>
  times.count > 0 ? `90th percentile ${supportReportMinutes(times.p90)}` : none;

/** The range, and the clock its days and times are on. */
function clockLine(report: SupportReport) {
  const range = `${shortDay(report.from)} to ${shortDay(report.to)}.`;
  return report.officeHours
    ? `${range} Times count office hours only. Days and times are in ${report.timezone}.`
    : `${range} Times count every minute, as there are no office hours. Days and times are in ${report.timezone}.`;
}

function Totals({ report }: { report: SupportReport }) {
  const { ratings } = report;
  return (
    <section aria-label="Totals" className="grid min-w-0 gap-2.5">
      <div className="grid grid-cols-4 gap-2.5 max-lg:grid-cols-2">
        <Metric
          label="Conversations"
          value={count(report.conversations)}
          hint={
            report.notAnswered > 0
              ? `${count(report.notAnswered)} not answered yet`
              : undefined
          }
        />
        <Metric
          label="Median first response"
          value={supportReportMinutes(report.firstResponse.median)}
          hint={spread(report.firstResponse, "None answered yet")}
        />
        <Metric
          label="Median time to resolve"
          value={supportReportMinutes(report.resolve.median)}
          hint={spread(report.resolve, "None resolved yet")}
        />
        <Metric
          label="Ratings"
          value={
            ratings.goodShare === null
              ? "–"
              : `${share(ratings.goodShare)} good`
          }
          hint={
            rated(ratings) > 0
              ? `${count(ratings.good)} good · ${count(ratings.okay)} okay · ${count(ratings.bad)} bad`
              : "No ratings yet"
          }
        />
      </div>
      <p className="text-muted-foreground">{clockLine(report)}</p>
    </section>
  );
}

const dayLines = [
  { id: "started", name: "Started" },
  { id: "resolved", name: "Resolved" },
] as const;

function EachDay({ report }: { report: SupportReport }) {
  const series: TrendSeries[] = dayLines.map((line, index) => ({
    id: line.id,
    name: line.name,
    index,
    points: report.byDay.map((day) => ({
      x: shortDay(day.date),
      y: day[line.id],
    })),
  }));
  return (
    <section
      aria-labelledby="support-report-days"
      className="grid min-w-0 gap-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id="support-report-days" className="font-[550] text-foreground">
          Each day
        </h2>
        <ChartLegend items={series} />
      </div>
      <TrendChart
        label={`Conversations started and resolved each day, last ${report.days} days`}
        series={series}
        format={count}
        height={200}
        // Today is still under way.
        partial
        className="min-w-0"
      />
    </section>
  );
}

const personCol = createDataTableColumnHelper<SupportReportPerson>();

const personColumns = [
  personCol.accessor("name", {
    header: "Name",
    cell: ({ row }) => {
      const person = row.original;
      return (
        <span
          ref={(node) => {
            const tr = node?.closest("tr");
            if (!tr) return;
            if (person.agent) tr.dataset.agent = "true";
            else delete tr.dataset.agent;
          }}
          className="flex min-w-0 items-center gap-1.5"
        >
          {person.agent && (
            <Bot aria-hidden className="size-3.5 shrink-0 text-tint" />
          )}
          <span className="truncate">{person.name}</span>
          {person.agent && <Badge variant="tint">Agent</Badge>}
        </span>
      );
    },
  }),
  personCol.accessor("conversations", {
    header: "Conversations",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  personCol.accessor("replies", {
    header: "Replies",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  personCol.accessor(
    (row) => row.firstResponseMedian ?? Number.POSITIVE_INFINITY,
    {
      id: "firstResponseMedian",
      header: "Median first response",
      cell: ({ row }) => (
        <span className="block text-right tabular-nums">
          {supportReportMinutes(row.original.firstResponseMedian)}
        </span>
      ),
    },
  ),
  personCol.accessor((row) => row.ratings.goodShare ?? -1, {
    id: "ratings",
    header: "Ratings",
    cell: ({ row }) => {
      const total = rated(row.original.ratings);
      return (
        <span className="tabular-nums">
          {total > 0
            ? `${count(row.original.ratings.good)} of ${count(total)} good`
            : "–"}
        </span>
      );
    },
  }),
];

function EachPerson({ report }: { report: SupportReport }) {
  return (
    <section
      aria-labelledby="support-report-people"
      className="grid min-w-0 gap-2.5"
    >
      <h2 id="support-report-people" className="font-[550] text-foreground">
        Each person
      </h2>
      <DataTable
        data={report.people}
        columns={personColumns}
        getRowId={(row) => row.id ?? "agent"}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Each person"
        emptyState="Nobody replied in this range."
      />
      <p className="text-muted-foreground">
        A person's conversations are those started in the range that they have
        now; the agent's are those it replied in. Their median first response
        counts the conversations where theirs was the first reply.
      </p>
    </section>
  );
}

function Report({
  report,
  stale,
}: {
  report: SupportReport;
  /** The last range's figures while the new one loads. */
  stale: boolean;
}) {
  const empty = report.conversations === 0 && rated(report.ratings) === 0;
  return (
    <div
      aria-busy={stale || undefined}
      // min-w-0 down the grids: the chart and the table are as wide as the
      // page, never wider; the table scrolls sideways inside itself.
      className={cn(
        "grid min-w-0 gap-8 transition-opacity",
        stale && "opacity-60",
      )}
    >
      {empty ? (
        <p role="status" className="py-10 text-center text-muted-foreground">
          No conversations in the last {report.days} days.
        </p>
      ) : (
        <>
          <Totals report={report} />
          <EachDay report={report} />
          <EachPerson report={report} />
        </>
      )}
    </div>
  );
}

export default function AdminSupportReportsPage() {
  const { days } = useSearch({ from: "/admin/support/reports" });
  const navigate = useNavigate({ from: "/admin/support/reports" });
  const report = useQuery(supportReportOptions(days));
  // Who's asking decides whether the export's state is read at all.
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-1 border-border border-b px-2.5">
        <Button variant="ghost" size="icon" asChild>
          <Link to="/admin/support" aria-label="Back to Support">
            <ChevronLeft />
          </Link>
        </Button>
        <h1 className="min-w-0 truncate font-[550] text-[12px] text-foreground">
          Support reports
        </h1>
        <div className="flex-1" />
        <ExportLink href={supportReportCsvHref(days)}>
          <Download />
          Download CSV
        </ExportLink>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-220 gap-6 px-5 pt-8 pb-20 max-sm:px-3 max-sm:pt-5">
          <Segmented
            type="single"
            aria-label="Range"
            value={String(days)}
            className="w-auto justify-self-start max-sm:w-full"
            onValueChange={(value) =>
              value &&
              navigate({
                search: (prev) => ({
                  ...prev,
                  days: Number(value) as SupportReportDays,
                }),
              })
            }
          >
            {supportReportDays.map((each) => (
              <SegmentedItem
                key={each}
                value={String(each)}
                className="whitespace-nowrap px-2.5"
              >
                Last {each} days
              </SegmentedItem>
            ))}
          </Segmented>
          {/* A failed refetch in the background keeps the figures. */}
          {report.data ? (
            <Report report={report.data} stale={report.isPlaceholderData} />
          ) : report.isError ? (
            <QueryError error={report.error} retry={() => report.refetch()} />
          ) : (
            <Loading />
          )}
          {/* Leaving with it (PRD 143): every conversation, not the range. */}
          <DataExportCard
            path={supportExportPath}
            title="Download all conversations"
            description={
              readOnly
                ? "Only admins can download every conversation."
                : "A zip of every conversation, from the first: contacts, messages with notes, ratings, and files listed by name. We email you when it's ready."
            }
            askLabel="Download all conversations"
            refused={!session.data || readOnly}
          />
        </div>
      </div>
    </div>
  );
}
