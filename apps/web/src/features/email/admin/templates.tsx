/*
 * Admin → Email → Templates (PRD 116, part B): every account email, whether
 * an admin's edit is what sends, and who changed it last. A row opens its
 * editor.
 */
import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Loading, QueryError } from "../../../components/query-state";
import { relativeTime } from "../../account/shared";
import { ClickableRow, ListToolbar } from "../../admin/list";
import { emailTemplatesOptions } from "../queries";

export default function AdminEmailTemplatesPage() {
  const list = useQuery(emailTemplatesOptions);
  const navigate = useNavigate();
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Emails" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {list.isError ? (
          <div className="p-5">
            <QueryError error={list.error} retry={() => list.refetch()} />
          </div>
        ) : !list.data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : (
          <>
            <p className="max-w-170 px-5 pt-4 pb-3 text-muted-foreground">
              Every account email shares one frame: your site's name on top and
              a footer saying why it came. Edit the words of each here; an email
              you haven't edited sends its template from the code.
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>Sends</TableHead>
                  <TableHead className="max-md:hidden">Changed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.templates.map((row) => (
                  <ClickableRow
                    key={row.kind}
                    onActivate={() =>
                      void navigate({
                        to: "/admin/email/templates/$kind",
                        params: { kind: row.kind },
                      })
                    }
                  >
                    <TableCell className="w-[55%] max-w-0">
                      <span className="grid min-w-0 gap-0.5">
                        <Link
                          to="/admin/email/templates/$kind"
                          params={{ kind: row.kind }}
                          className="truncate font-[550] text-foreground outline-none hover:underline focus-visible:underline"
                        >
                          {row.label}
                        </Link>
                        <span className="truncate text-(--fr-text-muted) text-[11px]">
                          {row.description}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell>
                      {row.edited ? (
                        <Badge variant="tint">Your edit</Badge>
                      ) : (
                        <Badge variant="neutral">Default</Badge>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground max-md:hidden">
                      {row.updatedAt
                        ? `${relativeTime(row.updatedAt)}${row.updatedBy ? ` by ${row.updatedBy}` : ""}`
                        : "Never"}
                    </TableCell>
                  </ClickableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </div>
    </div>
  );
}
