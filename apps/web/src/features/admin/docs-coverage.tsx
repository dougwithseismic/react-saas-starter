/*
 * Admin → Docs → Coverage (PRD 117): what the public docs cover of each
 * registry the code has (features, screens, settings, agent tools, API areas
 * and server settings), what no doc covers, and the docs whose sources
 * changed on main after them. The kind on show is in the address.
 */
import {
  type DocsCoverage,
  type DocsCoverageKind,
  docPath,
  docsCoverageKindInfo,
  docsCoversField,
} from "@repo/contracts";
import { Badge, cn, createDataTableColumnHelper, DataTable } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { formatDay } from "../answers/format";
import { DocsTabs } from "./docs-tabs";
import { ListToolbar, Tile } from "./list";
import { docsCoverageOptions } from "./queries";

const dayOf = (iso: string | null) => (iso ? formatDay(iso) : "—");
const percent = (covered: number, total: number) =>
  total ? Math.round((covered / total) * 100) : 100;

function Kinds({
  report,
  current,
}: {
  report: DocsCoverage;
  current: DocsCoverageKind;
}) {
  return (
    <div className="grid grid-cols-6 gap-2.5 max-2xl:grid-cols-3 max-sm:grid-cols-2">
      {report.kinds.map((each) => (
        <Link
          key={each.kind}
          to="/admin/docs/coverage"
          search={{ kind: each.kind }}
          aria-current={each.kind === current ? "true" : undefined}
          className={cn(
            "rounded-(--fr-radius) outline-offset-2",
            each.kind === current && "ring-1 ring-(--fr-text-muted)",
          )}
        >
          <Tile
            label={docsCoverageKindInfo[each.kind].label}
            value={`${each.covered} of ${each.total}`}
            hint={
              each.uncovered.length
                ? `${percent(each.covered, each.total)}% · ${each.uncovered.length} to cover`
                : "All covered"
            }
          />
        </Link>
      ))}
    </div>
  );
}

type UncoveredItem = DocsCoverage["kinds"][number]["uncovered"][number];
const uncoveredCol = createDataTableColumnHelper<UncoveredItem>();

function Uncovered({
  report,
  kind,
}: {
  report: DocsCoverage;
  kind: DocsCoverageKind;
}) {
  const entry = report.kinds.find((each) => each.kind === kind);
  const info = docsCoverageKindInfo[kind];
  const uncovered = entry?.uncovered ?? [];
  const grouped = uncovered.some((item) => item.group);
  const named = uncovered.some((item) => item.label !== item.key);

  const columns = useMemo(
    () => [
      uncoveredCol.accessor("key", {
        header: "Key",
        cell: (infoCell) => (
          <code className="font-mono text-[11px] text-foreground">
            {infoCell.getValue()}
          </code>
        ),
      }),
      ...(named
        ? [
            uncoveredCol.accessor("label", {
              header: "Name",
              cell: ({ row }) =>
                row.original.label === row.original.key
                  ? ""
                  : row.original.label,
            }),
          ]
        : []),
      ...(grouped
        ? [
            uncoveredCol.accessor("group", {
              header: "Group",
              cell: (infoCell) => infoCell.getValue() ?? "—",
            }),
          ]
        : []),
    ],
    [named, grouped],
  );

  if (!entry) return null;
  return (
    <section
      aria-label={`${info.label} no doc covers`}
      className="grid gap-3 px-5 pb-5 max-sm:px-3"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="font-[550] text-foreground">
          {info.label} no doc covers
        </h2>
        <span className="text-(--fr-text-muted)">
          {info.text} A doc covers one by naming it on its{" "}
          <code className="font-mono text-[11px]">{docsCoversField(kind)}</code>{" "}
          line.
          {entry.baseline !== null &&
            ` The check holds ${entry.baseline} covered.`}
        </span>
      </div>
      <DataTable
        data={uncovered}
        columns={columns}
        getRowId={(item) => item.key}
        ariaLabel={`${info.label} no doc covers`}
        pageSize={10}
        hideFooterWhenSinglePage
        searchPlaceholder={
          uncovered.length > 0
            ? `Search uncovered ${info.label.toLowerCase()}…`
            : undefined
        }
        globalFilterFn={(row, query) =>
          row.key.toLowerCase().includes(query) ||
          row.label.toLowerCase().includes(query) ||
          (row.group ?? "").toLowerCase().includes(query)
        }
        emptyState={`Every one of the ${entry.total} has a doc.`}
      />
    </section>
  );
}

function Stale({ report }: { report: DocsCoverage }) {
  return (
    <section aria-label="Stale docs" className="border-border border-t">
      <div className="flex flex-wrap items-center gap-2.5 px-5 py-2.5">
        <h2 className="font-[550] text-foreground">Stale docs</h2>
        <Badge variant="count">{report.stale.length}</Badge>
        <span className="text-(--fr-text-muted)">
          Docs whose sources changed on main after the doc did, as of{" "}
          {dayOf(report.staleAsOf)}. The stalest first.
        </span>
      </div>
      {report.stale.length === 0 ? (
        <p className="px-5 pb-5 text-muted-foreground">
          No doc is behind its sources.
        </p>
      ) : (
        <ul className="grid gap-3 px-5 pb-5">
          {report.stale.map((page) => (
            <li
              key={page.slug}
              className="grid gap-1.5 rounded-(--fr-radius) bg-(--fr-input) px-3 py-2.5"
            >
              <span className="flex flex-wrap items-baseline gap-2">
                <a
                  href={docPath(page.slug)}
                  className="font-[550] text-foreground hover:underline"
                >
                  {page.title}
                </a>
                <span className="text-(--fr-text-muted)">
                  last changed {dayOf(page.updatedAt)}
                </span>
              </span>
              <ul className="grid gap-1">
                {page.changes.map((change) => (
                  <li
                    key={`${change.commit ?? "branch"}-${change.date}`}
                    className="text-muted-foreground"
                  >
                    <span className="tabular-nums">{dayOf(change.date)}</span>
                    {" · "}
                    {change.line}
                    <span className="block truncate font-mono text-(--fr-text-muted) text-[11px]">
                      {change.files.join(", ")}
                      {change.more ? ` and ${change.more} more` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Problems({ report }: { report: DocsCoverage }) {
  if (!report.problems.length && !report.undeclared.length) return null;
  return (
    <section aria-label="Problems" className="border-border border-t">
      <div className="flex items-center gap-2.5 px-5 py-2.5">
        <h2 className="font-[550] text-foreground">Needs a look</h2>
      </div>
      <ul className="grid gap-1.5 px-5 pb-5 text-muted-foreground">
        {report.problems.map((problem) => (
          <li key={`${problem.slug}-${problem.kind}`}>
            <a
              href={docPath(problem.slug)}
              className="text-foreground hover:underline"
            >
              {problem.title}
            </a>{" "}
            names {problem.kind === "sources" ? "sources" : "keys"} that aren't
            there:{" "}
            <code className="font-mono text-[11px]">
              {problem.keys.join(", ")}
            </code>
          </li>
        ))}
        {report.undeclared.map((doc) => (
          <li key={doc.slug}>
            <a
              href={docPath(doc.slug)}
              className="text-foreground hover:underline"
            >
              {doc.title}
            </a>{" "}
            declares nothing it covers.
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function AdminDocsCoveragePage() {
  const search = useSearch({ strict: false }) as { kind?: DocsCoverageKind };
  const report = useQuery(docsCoverageOptions);
  const data = report.data;
  // The kind asked for, or the first with something to cover.
  const kind =
    search.kind ??
    data?.kinds.find((each) => each.uncovered.length)?.kind ??
    "features";
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Docs" titleOnPhones={false}>
        <DocsTabs current="coverage" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        {report.isError ? (
          <div className="p-5">
            <QueryError error={report.error} retry={() => report.refetch()} />
          </div>
        ) : !data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : (
          <>
            <div className="grid gap-2.5 p-5">
              <p className="text-muted-foreground">
                The public docs at{" "}
                <a href="/docs" className="text-foreground hover:underline">
                  /docs
                </a>
                : {data.pages} docs, last changed {dayOf(data.updatedAt)}.
              </p>
              <Kinds report={data} current={kind} />
            </div>
            <Uncovered report={data} kind={kind} />
            <Stale report={data} />
            <Problems report={data} />
          </>
        )}
      </div>
    </div>
  );
}
