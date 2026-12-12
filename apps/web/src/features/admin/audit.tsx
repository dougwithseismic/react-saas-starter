import {
  type AuditAction,
  type AuditEntry,
  auditActionLabel,
  auditActions,
  readsWhole,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Combobox,
  type ComboboxOption,
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
  PanelSection,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ScrollText, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { QueryError } from "../../components/query-state";
import { sessionOptions } from "../auth/queries";
import { Fact, Inspector, ListToolbar } from "./list";
import { auditOptions } from "./queries";
import type { AuditSearch } from "./search";

const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const formatWhen = (value: string) => when.format(new Date(value));

// The action menu, grouped by what the actions change.
const groups: { label: string; prefix: string[] }[] = [
  { label: "Users", prefix: ["user.", "impersonation."] },
  { label: "Organisations", prefix: ["organization."] },
  { label: "Pages and site", prefix: ["page.", "site."] },
  { label: "Experiments", prefix: ["experiment."] },
  { label: "Affiliates", prefix: ["affiliate"] },
  { label: "Agent tools", prefix: ["agent_tool."] },
  { label: "Audience", prefix: ["subscriber.", "enquiry.", "download."] },
  { label: "Other", prefix: ["admin."] },
];
const actionIds = Object.keys(auditActions) as AuditAction[];

const actionOptions: ComboboxOption[] = [
  { value: "", label: "All actions" },
  ...groups.flatMap((group) =>
    actionIds
      .filter((id) => group.prefix.some((prefix) => id.startsWith(prefix)))
      .map((id) => ({
        value: id,
        label: auditActionLabel(id),
        description: id,
        group: group.label,
        keywords: [id, group.label],
      })),
  ),
];

function detailValue(value: unknown) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function Target({ entry }: { entry: AuditEntry }) {
  if (!entry.targetType) return <>—</>;
  return <>{entry.targetLabel ?? entry.targetId ?? entry.targetType}</>;
}

function EntryInspector({
  entry,
  onClose,
  onFilter,
}: {
  entry: AuditEntry;
  onClose: () => void;
  onFilter: (search: Partial<AuditSearch>) => void;
}) {
  const details = Object.entries(entry.details);
  const session = useQuery(sessionOptions);
  // A read-only account's trail matches only the demo's own rows (PRD 114),
  // so it isn't offered one for a real person.
  const trail = (id: string | null) =>
    Boolean(id) && readsWhole(session.data?.user, id);
  return (
    <Inspector title={auditActionLabel(entry.action)} onClose={onClose}>
      <PanelSection title="What happened">
        <Fact label="When">{formatWhen(entry.createdAt)}</Fact>
        <Fact label="Who">{entry.actorEmail}</Fact>
        {entry.impersonatedUserId && (
          <Fact label="Acting as">
            <Target entry={entry} />
          </Fact>
        )}
        <Fact label="Action">{entry.action}</Fact>
        {entry.targetType && (
          <>
            <Fact label="Target">
              <Target entry={entry} />
            </Fact>
            <Fact label="Kind">{entry.targetType}</Fact>
            {entry.targetId && <Fact label="Id">{entry.targetId}</Fact>}
          </>
        )}
      </PanelSection>
      {details.length > 0 && (
        <PanelSection title="Details">
          {details.map(([key, value]) => (
            <Fact key={key} label={key}>
              <span title={detailValue(value)}>{detailValue(value)}</span>
            </Fact>
          ))}
        </PanelSection>
      )}
      <PanelSection title="Request">
        <Fact label="Address">{entry.ipAddress ?? "—"}</Fact>
        <Fact label="Browser">
          <span title={entry.userAgent ?? undefined}>
            {entry.userAgent ?? "—"}
          </span>
        </Fact>
        <Fact label="Request id">{entry.requestId ?? "—"}</Fact>
        {entry.organizationId && (
          <Fact label="Organisation">{entry.organizationId}</Fact>
        )}
      </PanelSection>
      <div className="grid gap-1 p-2.5">
        {trail(entry.targetId) && (
          <Button
            variant="ghost"
            className="justify-start"
            onClick={() =>
              onFilter({
                targetId: entry.targetId ?? undefined,
                targetType: undefined,
                action: undefined,
                actorId: undefined,
              })
            }
          >
            Everything done to this {entry.targetType ?? "record"}
          </Button>
        )}
        {trail(entry.actorId) && (
          <Button
            variant="ghost"
            className="justify-start"
            onClick={() =>
              onFilter({
                actorId: entry.actorId,
                targetId: undefined,
                targetType: undefined,
                action: undefined,
              })
            }
          >
            Everything this admin did
          </Button>
        )}
      </div>
    </Inspector>
  );
}

function FilterChip({
  label,
  onClear,
}: {
  label: string;
  onClear: () => void;
}) {
  return (
    <Badge variant="label" className="h-6 gap-1 rounded-sm bg-button pr-0.5">
      <span className="max-w-40 truncate">{label}</span>
      <button
        type="button"
        aria-label={`Clear ${label}`}
        onClick={onClear}
        className="flex size-4.5 items-center justify-center rounded-sm text-(--fr-text-muted) hover:bg-button-hover hover:text-foreground"
      >
        <X className="size-2.5" />
      </button>
    </Badge>
  );
}

const auditCol = createDataTableColumnHelper<AuditEntry>();

export default function AdminAuditPage() {
  const search = useSearch({ from: "/admin/audit" });
  const navigate = useNavigate({ from: "/admin/audit" });
  const { selected, ...filters } = search;
  const audit = useQuery(auditOptions(filters));
  const entry = audit.data?.entries.find((item) => item.id === selected);
  const filter = useCallback(
    (next: Partial<AuditSearch>) =>
      void navigate({
        search: (prev) => ({ ...prev, ...next, page: undefined }),
      }),
    [navigate],
  );
  const [queryInput, setQueryInput] = useState(search.q ?? "");

  useEffect(() => {
    setQueryInput(search.q ?? "");
  }, [search.q]);

  useEffect(() => {
    const trimmed = queryInput.trim();
    if (trimmed === (search.q ?? "")) return;
    if (!trimmed) {
      filter({ q: undefined });
      return;
    }
    const timer = setTimeout(() => {
      filter({ q: trimmed });
    }, 250);
    return () => clearTimeout(timer);
  }, [queryInput, search.q, filter]);

  const columns = useMemo(
    () => [
      auditCol.accessor("createdAt", {
        header: "When",
        cell: (info) => (
          <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
            {formatWhen(info.getValue())}
          </span>
        ),
      }),
      auditCol.accessor("actorEmail", {
        header: "Who",
        cell: (info) => (
          <span className="font-[550] text-foreground">{info.getValue()}</span>
        ),
      }),
      auditCol.accessor("action", {
        header: "Action",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="flex items-center gap-1.5">
              <span>{auditActionLabel(item.action)}</span>
              {item.impersonatedUserId && (
                <Badge variant="warning">Impersonating</Badge>
              )}
            </span>
          );
        },
      }),
      auditCol.accessor(
        (row) => row.targetLabel ?? row.targetId ?? row.targetType ?? "",
        {
          id: "target",
          header: "Target",
          cell: ({ row }) => (
            <span className="text-(--fr-text-muted)">
              <Target entry={row.original} />
            </span>
          ),
        },
      ),
    ],
    [],
  );

  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListToolbar title="Audit" total={audit.data?.total} />
        <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
          <div className="grid gap-4">
            {audit.isError ? (
              <QueryError error={audit.error} retry={() => audit.refetch()} />
            ) : (
              <DataTable
                data={audit.data?.entries ?? []}
                columns={columns}
                getRowId={(item) => item.id}
                ariaLabel="Audit log"
                searchPlaceholder="Search the audit log…"
                searchLabel="Search the audit log"
                searchValue={queryInput}
                onSearchChange={setQueryInput}
                loading={audit.isPending || audit.isFetching}
                toolbar={
                  <>
                    {search.targetId && (
                      <FilterChip
                        label={`Target ${search.targetId}`}
                        onClear={() => filter({ targetId: undefined })}
                      />
                    )}
                    {search.actorId && (
                      <FilterChip
                        label={`Admin ${search.actorId}`}
                        onClear={() => filter({ actorId: undefined })}
                      />
                    )}
                    <Combobox
                      options={actionOptions}
                      value={search.action ?? ""}
                      onValueChange={(value) =>
                        filter({
                          action: (value || undefined) as AuditAction,
                        })
                      }
                      placeholder="All actions"
                      searchPlaceholder="Search actions…"
                      emptyText="No actions match."
                      ariaLabel="Filter by action"
                      clearable
                      align="end"
                      className="w-56"
                      contentClassName="w-72"
                    />
                  </>
                }
                manualPagination={
                  audit.data
                    ? {
                        page: audit.data.page,
                        total: audit.data.total,
                        pageSize: audit.data.pageSize,
                        onPageChange: (page) =>
                          void navigate({
                            search: (prev) => ({ ...prev, page }),
                          }),
                      }
                    : undefined
                }
                onRowClick={(item) =>
                  void navigate({
                    search: (prev) => ({ ...prev, selected: item.id }),
                  })
                }
                isRowSelected={(item) => selected === item.id}
                emptyState={
                  <EmptyState
                    icon={<ScrollText className="size-5" />}
                    title={
                      hasFilters ? "Nothing matches." : "No admin changes yet."
                    }
                    description={
                      hasFilters
                        ? "Try clearing a filter or broadening your search."
                        : "Administrative changes are recorded here automatically."
                    }
                  />
                }
              />
            )}
          </div>
        </div>
      </div>
      {entry && (
        <EntryInspector
          key={entry.id}
          entry={entry}
          onClose={() =>
            void navigate({
              search: (prev) => ({ ...prev, selected: undefined }),
            })
          }
          onFilter={(next) => filter({ ...next, selected: undefined })}
        />
      )}
    </div>
  );
}
