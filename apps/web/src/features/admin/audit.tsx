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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  PanelSection,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronDown, X } from "lucide-react";
import { QueryError } from "../../components/query-state";
import { sessionOptions } from "../auth/queries";
import {
  EmptyRow,
  Fact,
  Inspector,
  ListToolbar,
  Pager,
  SelectableRow,
} from "./list";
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

export default function AdminAuditPage() {
  const search = useSearch({ from: "/admin/audit" });
  const navigate = useNavigate({ from: "/admin/audit" });
  const { selected, ...filters } = search;
  const audit = useQuery(auditOptions(filters));
  const entry = audit.data?.entries.find((item) => item.id === selected);
  const filter = (next: Partial<AuditSearch>) =>
    void navigate({
      search: (prev) => ({ ...prev, ...next, page: undefined }),
    });
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListToolbar
          title="Audit"
          total={audit.data?.total}
          search={search.q}
          searchLabel="Search the audit log"
          onSearch={(q) => filter({ q: q || undefined })}
        >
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
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" className="gap-1 px-2">
                {search.action
                  ? auditActionLabel(search.action)
                  : "All actions"}
                <ChevronDown className="size-2! text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="max-h-[min(480px,70dvh)] w-64 overflow-y-auto"
            >
              <DropdownMenuRadioGroup
                value={search.action ?? ""}
                onValueChange={(value) =>
                  filter({ action: (value || undefined) as AuditAction })
                }
              >
                <DropdownMenuRadioItem value="">
                  All actions
                </DropdownMenuRadioItem>
                {groups.map((group) => (
                  <div key={group.label}>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
                    {actionIds
                      .filter((id) =>
                        group.prefix.some((prefix) => id.startsWith(prefix)),
                      )
                      .map((id) => (
                        <DropdownMenuRadioItem key={id} value={id}>
                          {auditActionLabel(id)}
                        </DropdownMenuRadioItem>
                      ))}
                  </div>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </ListToolbar>
        <div className="min-h-0 flex-1 overflow-auto">
          {audit.isError ? (
            <div className="p-5">
              <QueryError error={audit.error} retry={() => audit.refetch()} />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Who</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead className="max-md:hidden">Target</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {audit.data?.entries.length === 0 && (
                  <EmptyRow columns={4}>
                    {Object.values(filters).some(Boolean)
                      ? "Nothing matches."
                      : "No admin changes yet."}
                  </EmptyRow>
                )}
                {audit.data?.entries.map((item) => (
                  <SelectableRow
                    key={item.id}
                    selected={selected === item.id}
                    onSelect={() =>
                      void navigate({
                        search: (prev) => ({ ...prev, selected: item.id }),
                      })
                    }
                  >
                    <TableCell className="whitespace-nowrap">
                      {formatWhen(item.createdAt)}
                    </TableCell>
                    <TableCell>{item.actorEmail}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-1.5">
                        {auditActionLabel(item.action)}
                        {item.impersonatedUserId && (
                          <Badge variant="warning">Impersonating</Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      <Target entry={item} />
                    </TableCell>
                  </SelectableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        {audit.data && (
          <Pager
            page={audit.data.page}
            pageSize={audit.data.pageSize}
            total={audit.data.total}
            onPage={(page) =>
              void navigate({ search: (prev) => ({ ...prev, page }) })
            }
          />
        )}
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
