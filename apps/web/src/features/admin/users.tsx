import type { UserRole } from "@repo/contracts";
import { adminUserDetailSchema } from "@repo/contracts";
import {
  Badge,
  Feedback,
  PanelRow,
  PanelSection,
  Segmented,
  SegmentedItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Building2 } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { sessionOptions } from "../auth/queries";
import { formatDate } from "../billing/copy";
import {
  EmptyRow,
  Fact,
  Inspector,
  ListToolbar,
  Pager,
  SelectableRow,
} from "./list";
import { adminKey, userOptions, usersOptions } from "./queries";

function UserInspector({ id, onClose }: { id: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const user = useQuery(userOptions(id));
  const session = useQuery(sessionOptions);
  const isSelf = session.data?.user.id === id;
  const setRole = useMutation({
    mutationFn: (role: UserRole) =>
      post(
        `/api/admin/users/${encodeURIComponent(id)}`,
        adminUserDetailSchema,
        { role },
        "PATCH",
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(userOptions(id).queryKey, data);
      void queryClient.invalidateQueries({ queryKey: adminKey });
    },
  });
  return (
    <Inspector title={user.data?.name ?? "User"} onClose={onClose}>
      {user.isError ? (
        <QueryError error={user.error} retry={() => user.refetch()} />
      ) : user.data ? (
        <>
          <PanelSection title="Details">
            <Fact label="Email">{user.data.email}</Fact>
            <Fact label="Verified">
              {user.data.emailVerified ? "Yes" : "Not yet"}
            </Fact>
            <Fact label="Joined">{formatDate(user.data.createdAt)}</Fact>
            <Fact label="Last seen">
              {user.data.lastSeenAt ? formatDate(user.data.lastSeenAt) : "—"}
            </Fact>
            <Fact label="Sessions">{user.data.activeSessions}</Fact>
          </PanelSection>
          <PanelSection title="Role">
            <div className="grid gap-2.5 pl-2.5">
              <Segmented
                type="single"
                aria-label="Role"
                value={user.data.role}
                disabled={isSelf || setRole.isPending}
                onValueChange={(value) => {
                  if (value && value !== user.data?.role)
                    setRole.mutate(value as UserRole);
                }}
              >
                <SegmentedItem value="user">User</SegmentedItem>
                <SegmentedItem value="viewer">Viewer</SegmentedItem>
                <SegmentedItem value="admin">Admin</SegmentedItem>
              </Segmented>
              {isSelf && (
                <p className="text-muted-foreground">
                  Ask another admin to change your role.
                </p>
              )}
              <Feedback error={setRole.error?.message} />
            </div>
          </PanelSection>
          <PanelSection title="Organisations">
            {user.data.memberships.length === 0 ? (
              <p className="pl-2.5 text-muted-foreground">
                Not in an organisation.
              </p>
            ) : (
              user.data.memberships.map((membership) => (
                <PanelRow
                  key={membership.organisationId}
                  icon={<Building2 />}
                  label={membership.name}
                  trailing={membership.role}
                  tabIndex={-1}
                />
              ))
            )}
          </PanelSection>
        </>
      ) : (
        <Loading />
      )}
    </Inspector>
  );
}

export default function AdminUsersPage() {
  const search = useSearch({ from: "/admin/users" });
  const navigate = useNavigate({ from: "/admin/users" });
  const users = useQuery(usersOptions(search));
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListToolbar
          title="Users"
          total={users.data?.total}
          search={search.q}
          onSearch={(q) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                q: q || undefined,
                page: undefined,
              }),
            })
          }
        />
        <div className="min-h-0 flex-1 overflow-auto">
          {users.isError ? (
            <div className="p-5">
              <QueryError error={users.error} retry={() => users.refetch()} />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead className="max-md:hidden">Organisations</TableHead>
                  <TableHead className="max-md:hidden">Joined</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.data?.users.length === 0 && (
                  <EmptyRow columns={5}>No users match.</EmptyRow>
                )}
                {users.data?.users.map((user) => (
                  <SelectableRow
                    key={user.id}
                    selected={search.selected === user.id}
                    onSelect={() =>
                      void navigate({
                        search: (prev) => ({ ...prev, selected: user.id }),
                      })
                    }
                  >
                    <TableCell>{user.name}</TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>
                      {user.role === "admin" ? (
                        <Badge variant="tint">Admin</Badge>
                      ) : user.role === "viewer" ? (
                        "Viewer"
                      ) : (
                        "User"
                      )}
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      {user.organisations}
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      {formatDate(user.createdAt)}
                    </TableCell>
                  </SelectableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        {users.data && (
          <Pager
            page={users.data.page}
            pageSize={users.data.pageSize}
            total={users.data.total}
            onPage={(page) =>
              void navigate({ search: (prev) => ({ ...prev, page }) })
            }
          />
        )}
      </div>
      {search.selected && (
        <UserInspector
          key={search.selected}
          id={search.selected}
          onClose={() =>
            void navigate({
              search: (prev) => ({ ...prev, selected: undefined }),
            })
          }
        />
      )}
    </div>
  );
}
