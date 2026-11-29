/*
 * An organisation's audit log (PRD 68), for its owners and admins: who
 * changed what and from where, filterable by person and action, and
 * exported as CSV. On a plan without it, what it records and the way to
 * upgrade.
 */
import {
  auditActionLabel,
  upgradeRequiredCode,
  type WorkspaceAuditEntry,
  workspaceAuditActions,
  workspaceAuditDays,
  workspaceAuditListSchema,
} from "@repo/contracts";
import {
  Button,
  Panel,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import {
  keepPreviousData,
  queryOptions,
  useQuery,
} from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { Loading, QueryError } from "../../components/query-state";
import { api } from "../../lib/api";
import { ApiError, authClient, unwrap } from "../../lib/auth-client";
import { type WorkspaceAuditSearch, workspaceAuditSearch } from "./search";

const auditPath = (organisationId: string) =>
  `/api/organizations/${encodeURIComponent(organisationId)}/audit`;
// The filters as a query string, "" for none.
function filterQuery({ actor, action, page }: WorkspaceAuditSearch) {
  const query = new URLSearchParams();
  if (actor) query.set("actor", actor);
  if (action) query.set("action", action);
  if (page) query.set("page", String(page));
  const text = query.toString();
  return text ? `?${text}` : "";
}
const auditOptions = (organisationId: string, search: WorkspaceAuditSearch) =>
  queryOptions({
    queryKey: ["organisation-audit", organisationId, search] as const,
    queryFn: ({ signal }) =>
      api(
        `${auditPath(organisationId)}${filterQuery(search)}`,
        workspaceAuditListSchema,
        signal,
      ),
    enabled: !!organisationId,
    placeholderData: keepPreviousData,
    // A refusal (not an admin, or no audit log on this plan) won't change
    // by asking again.
    retry: false,
  });

const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

// "member → admin" for changes that record both sides.
function change(details: Record<string, unknown>) {
  if (!("from" in details) || !("to" in details)) return null;
  const side = (value: unknown) =>
    value === null || value === undefined ? "none" : String(value);
  return `${side(details.from)} → ${side(details.to)}`;
}

export default function OrganisationAuditPage() {
  const { organisationId = "" } = useParams({ strict: false });
  const search = workspaceAuditSearch.parse(useSearch({ strict: false }));
  const navigate = useNavigate();
  const audit = useQuery(auditOptions(organisationId, search));
  const orgs = useQuery({
    queryKey: ["organisations"],
    queryFn: async ({ signal }) =>
      unwrap(await authClient.organization.list({ fetchOptions: { signal } })),
  });
  const name = orgs.data?.find((org) => org.id === organisationId)?.name;
  const filter = (next: Partial<WorkspaceAuditSearch>) =>
    void navigate({
      to: "/organisations/$organisationId/audit",
      params: { organisationId },
      search: { ...search, page: undefined, ...next },
    });
  const upgrade =
    audit.error instanceof ApiError && audit.error.code === upgradeRequiredCode;
  const data = audit.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const page = search.page ?? 1;
  return (
    <main id="main-content" className="page">
      <div className="page-title">
        <h1>Audit log</h1>
        <p>
          Who changed what at {name ?? "your organisation"}, when, and from
          where, for the last {workspaceAuditDays} days.
        </p>
        <Link to="/organisations" search={{ organisationId }}>
          Back to the organisation
        </Link>
      </div>
      {audit.isPending ? (
        <Loading />
      ) : upgrade ? (
        <Panel title="The audit log comes with the Team plan">
          <p className="text-[13px] text-muted-foreground leading-[1.55]">
            Upgrade to keep a record of every change to your organisation, with
            who made it, when and from which address, ready to export for a
            security review. It records:
          </p>
          <ul className="grid list-disc gap-1 pl-5 text-[13px] text-foreground sm:grid-cols-2">
            {workspaceAuditActions.map((action) => (
              <li key={action}>{auditActionLabel(action)}</li>
            ))}
          </ul>
          <div className="actions">
            <Link
              className="button"
              to="/organisations/$organisationId/billing"
              params={{ organisationId }}
            >
              Upgrade in billing
            </Link>
          </div>
        </Panel>
      ) : audit.error ? (
        <QueryError error={audit.error} retry={() => void audit.refetch()} />
      ) : (
        data && (
          <section className="panel">
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-48 flex-1">
                Person
                <select
                  value={search.actor ?? ""}
                  onChange={(event) =>
                    filter({ actor: event.target.value || undefined })
                  }
                >
                  <option value="">Everyone</option>
                  {data.actors.map((actor) => (
                    <option key={actor.id} value={actor.id}>
                      {actor.email}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-48 flex-1">
                Action
                <select
                  value={search.action ?? ""}
                  onChange={(event) =>
                    filter({
                      action: workspaceAuditSearch.shape.action.parse(
                        event.target.value || undefined,
                      ),
                    })
                  }
                >
                  <option value="">Every action</option>
                  {workspaceAuditActions.map((action) => (
                    <option key={action} value={action}>
                      {auditActionLabel(action)}
                    </option>
                  ))}
                </select>
              </label>
              <a
                className="button secondary"
                href={`${auditPath(organisationId)}.csv${filterQuery({ ...search, page: undefined })}`}
                download
              >
                Export CSV
              </a>
            </div>
            {data.entries.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">
                {search.actor || search.action
                  ? "Nothing matches these filters."
                  : "No changes yet. Invitations, role changes, single sign-on and plan changes show here as they happen."}
              </p>
            ) : (
              <Table aria-label="Audit log">
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Who</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>IP address</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.entries.map((entry) => (
                    <EntryRow key={entry.id} entry={entry} />
                  ))}
                </TableBody>
              </Table>
            )}
            {pages > 1 && (
              <div className="flex items-center justify-between gap-3 text-[13px] text-muted-foreground">
                <span>
                  Page {page} of {pages} · {data.total} changes
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() =>
                      filter({ page: page > 2 ? page - 1 : undefined })
                    }
                  >
                    Newer
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={page >= pages}
                    onClick={() => filter({ page: page + 1 })}
                  >
                    Older
                  </Button>
                </div>
              </div>
            )}
          </section>
        )
      )}
    </main>
  );
}

function EntryRow({ entry }: { entry: WorkspaceAuditEntry }) {
  const detail = change(entry.details);
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">
        <time dateTime={entry.createdAt}>
          {when.format(new Date(entry.createdAt))}
        </time>
      </TableCell>
      <TableCell title={entry.actorEmail}>{entry.actorEmail}</TableCell>
      <TableCell title={entry.action}>
        {auditActionLabel(entry.action)}
        {detail && (
          <span className="ml-1.5 text-muted-foreground">{detail}</span>
        )}
      </TableCell>
      <TableCell title={entry.targetLabel ?? entry.targetId ?? undefined}>
        {entry.targetLabel ?? entry.targetId ?? "—"}
      </TableCell>
      <TableCell title={entry.userAgent ?? undefined}>
        {entry.ipAddress ?? "—"}
      </TableCell>
    </TableRow>
  );
}
