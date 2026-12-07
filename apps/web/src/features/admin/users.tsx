import type { AdminUserDetail, UserRole } from "@repo/contracts";
import {
  adminUserDetailSchema,
  impersonationMinutes,
  impersonationReasonMax,
  isReadOnly,
  isSampleData,
  readsWhole,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
  Field,
  Input,
  PanelRow,
  PanelSection,
  Segmented,
  SegmentedItem,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Building2, LogOut } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { post, remove } from "../../lib/api";
import { authClient, unwrap } from "../../lib/auth-client";
import { friendlyAuthError } from "../auth/errors";
import { sessionOptions } from "../auth/queries";
import { formatDate } from "../billing/copy";
import { FirstTouchSection } from "./first-touch";
import {
  EmptyRow,
  Fact,
  Inspector,
  ListToolbar,
  Pager,
  SelectableRow,
} from "./list";
import { adminKey, userOptions, usersOptions } from "./queries";
import { UserProfileSection } from "./user-profile";

const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const formatWhen = (value: string) => when.format(new Date(value));

/** "Chrome on macOS" from a user agent, enough to tell sessions apart. */
export function describeDevice(userAgent: string | null) {
  if (!userAgent) return "Unknown device";
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /Firefox\//.test(userAgent)
      ? "Firefox"
      : /Chrome\//.test(userAgent)
        ? "Chrome"
        : /Safari\//.test(userAgent)
          ? "Safari"
          : null;
  const system = /iPhone|iPad/.test(userAgent)
    ? "iOS"
    : /Android/.test(userAgent)
      ? "Android"
      : /Mac OS X/.test(userAgent)
        ? "macOS"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null;
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? "Unknown device";
}

const banLengths = [
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "", label: "Until lifted" },
] as const;

function ImpersonateDialog({
  user,
  onClose,
}: {
  user: AdminUserDetail;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const start = useMutation({
    // Better Auth's own client method drops the reason; the audit log
    // reads it from the request.
    mutationFn: async () =>
      unwrap(
        await authClient.$fetch("/admin/impersonate-user", {
          method: "POST",
          body: { userId: user.id, reason: reason.trim() },
        }),
      ),
    // A full load, so nothing of the admin's own data stays in memory.
    onSuccess: () => window.location.assign("/dashboard"),
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    start.mutate();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogTitle>Impersonate {user.name}</DialogTitle>
          <DialogDescription>
            You'll use the app as {user.name} for up to {impersonationMinutes}{" "}
            minutes. Their password, email, passkeys, two-factor, billing and
            payouts stay off limits, and anything you change is recorded under
            your name.
          </DialogDescription>
          <Field label="Reason" hint="Kept in the audit log.">
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={impersonationReasonMax}
              rows={3}
              required
              placeholder="Checking the billing problem they reported"
            />
          </Field>
          {start.error && (
            <Alert tone="danger">{friendlyAuthError(start.error)}</Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={start.isPending}
              disabled={!reason.trim()}
            >
              Impersonate
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BanDialog({
  user,
  onClose,
  onDone,
}: {
  user: AdminUserDetail;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [days, setDays] = useState<string>("7");
  const ban = useMutation({
    mutationFn: async () =>
      unwrap(
        await authClient.admin.banUser({
          userId: user.id,
          banReason: reason.trim() || undefined,
          banExpiresIn: days ? Number(days) * 86_400 : undefined,
        }),
      ),
    onSuccess: () => {
      toast.success(`${user.name} is banned and signed out`);
      onDone();
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    ban.mutate();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogTitle>Ban {user.name}</DialogTitle>
          <DialogDescription>
            They're signed out everywhere and can't sign in until the ban ends
            or you lift it.
          </DialogDescription>
          <Field label="Reason" optional hint="Kept in the audit log.">
            <Input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={200}
              placeholder="Chargeback fraud"
            />
          </Field>
          <Field label="For how long">
            <Segmented
              type="single"
              aria-label="Ban length"
              value={days}
              onValueChange={(value) => {
                if (value !== undefined) setDays(value);
              }}
            >
              {banLengths.map((length) => (
                <SegmentedItem key={length.label} value={length.value}>
                  {length.label}
                </SegmentedItem>
              ))}
            </Segmented>
          </Field>
          {ban.error && (
            <Alert tone="danger">{friendlyAuthError(ban.error)}</Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger-solid"
              loading={ban.isPending}
            >
              Ban
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UserActions({
  user,
  onChanged,
}: {
  user: AdminUserDetail;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<"impersonate" | "ban" | "signOut" | null>(
    null,
  );
  const unban = useMutation({
    mutationFn: async () =>
      unwrap(await authClient.admin.unbanUser({ userId: user.id })),
    onSuccess: () => {
      toast.success(`${user.name} can sign in again`);
      onChanged();
    },
    onError: (error) => toast.error(friendlyAuthError(error)),
  });
  const signOut = useMutation({
    mutationFn: async () =>
      unwrap(await authClient.admin.revokeUserSessions({ userId: user.id })),
    onSuccess: () => {
      toast.success(`${user.name} is signed out everywhere`);
      onChanged();
    },
    onError: (error) => toast.error(friendlyAuthError(error)),
  });
  const canImpersonate = user.role !== "admin" && !user.banned;
  return (
    <PanelSection title="Actions">
      <div className="flex flex-wrap gap-2 pl-2.5">
        <Button
          variant="secondary"
          disabled={!canImpersonate}
          title={
            canImpersonate
              ? undefined
              : user.banned
                ? "Lift the ban to impersonate them"
                : "Admins can't be impersonated"
          }
          onClick={() => setOpen("impersonate")}
        >
          Impersonate
        </Button>
        {user.banned ? (
          <Button
            variant="secondary"
            loading={unban.isPending}
            onClick={() => unban.mutate()}
          >
            Lift ban
          </Button>
        ) : (
          <Button variant="danger" onClick={() => setOpen("ban")}>
            Ban…
          </Button>
        )}
        <Button
          variant="secondary"
          loading={signOut.isPending}
          disabled={user.sessions.length === 0}
          onClick={() => setOpen("signOut")}
        >
          Sign out everywhere
        </Button>
      </div>
      {open === "impersonate" && (
        <ImpersonateDialog user={user} onClose={() => setOpen(null)} />
      )}
      {open === "ban" && (
        <BanDialog
          user={user}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            onChanged();
          }}
        />
      )}
      <AlertDialog
        open={open === "signOut"}
        onOpenChange={(next) => !next && setOpen(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Sign {user.name} out everywhere?</AlertDialogTitle>
          <AlertDialogDescription>
            Every session ends, on every device. They can sign in again straight
            away.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => signOut.mutate()}>
              Sign out everywhere
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </PanelSection>
  );
}

function UserSessions({
  user,
  canAct,
  onChanged,
}: {
  user: AdminUserDetail;
  canAct: boolean;
  onChanged: (data: AdminUserDetail) => void;
}) {
  const end = useMutation({
    mutationFn: (sessionId: string) =>
      remove(
        `/api/admin/users/${encodeURIComponent(user.id)}/sessions/${encodeURIComponent(sessionId)}`,
        adminUserDetailSchema,
      ),
    onSuccess: (data) => {
      toast.success("Session ended");
      onChanged(data);
    },
    onError: (error) => toast.error(friendlyAuthError(error)),
  });
  return (
    <PanelSection title="Sessions">
      {user.sessions.length === 0 ? (
        <p className="pl-2.5 text-muted-foreground">Not signed in anywhere.</p>
      ) : (
        user.sessions.map((session) => (
          <div
            key={session.id}
            className="flex min-h-10 items-center gap-2.5 py-1 pl-2.5"
          >
            <div className="grid min-w-0 flex-1">
              <span className="flex items-center gap-1.5 truncate text-foreground">
                {describeDevice(session.userAgent)}
                {session.impersonatedBy && (
                  <Badge variant="warning">Impersonation</Badge>
                )}
              </span>
              <span className="truncate text-muted-foreground">
                {[session.ipAddress, `Active ${formatWhen(session.updatedAt)}`]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
            {canAct && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="End this session"
                title="End this session"
                loading={end.isPending && end.variables === session.id}
                onClick={() => end.mutate(session.id)}
              >
                <LogOut />
              </Button>
            )}
          </div>
        ))
      )}
    </PanelSection>
  );
}

/** What each role can do, under the role picker. */
const roleNotes: Record<UserRole, string> = {
  user: "Uses the app. Can't open Admin.",
  viewer: "Sees all of Admin, read only.",
  "content-editor":
    "Changes the words and pictures on pages and uploads media. No layout, styles, links' addresses, code, settings or users.",
  admin: "Everything, including other people's roles.",
};

function UserInspector({ id, onClose }: { id: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const user = useQuery(userOptions(id));
  const session = useQuery(sessionOptions);
  const isSelf = session.data?.user.id === id;
  const readOnly = isReadOnly(session.data?.user.role);
  const canAct = !readOnly && !isSelf;
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: adminKey });
  const update = (data: AdminUserDetail) => {
    queryClient.setQueryData(userOptions(id).queryKey, data);
    refresh();
  };
  const setRole = useMutation({
    mutationFn: (change: { role: UserRole; canPublish?: boolean }) =>
      post(
        `/api/admin/users/${encodeURIComponent(id)}`,
        adminUserDetailSchema,
        change,
        "PATCH",
      ),
    onSuccess: update,
  });
  const publishId = `can-publish-${id}`;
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
            <Fact label="Status">
              {user.data.banned ? (
                <span className="text-destructive">
                  {user.data.banExpires
                    ? `Banned until ${formatWhen(user.data.banExpires)}`
                    : "Banned"}
                </span>
              ) : (
                "Active"
              )}
            </Fact>
            {user.data.banned && user.data.banReason && (
              <Fact label="Ban reason">
                <span title={user.data.banReason}>{user.data.banReason}</span>
              </Fact>
            )}
            <Fact label="Two-factor">
              {user.data.twoFactorEnabled ? "On" : "Off"}
            </Fact>
            <Fact label="Passkeys">{user.data.passkeys}</Fact>
          </PanelSection>
          <PanelSection title="Role">
            <div className="grid gap-2.5 pl-2.5">
              <Segmented
                type="single"
                aria-label="Role"
                value={user.data.role}
                disabled={isSelf || readOnly || setRole.isPending}
                onValueChange={(value) => {
                  if (value && value !== user.data?.role)
                    setRole.mutate({ role: value as UserRole });
                }}
              >
                <SegmentedItem value="user">User</SegmentedItem>
                <SegmentedItem value="viewer">Viewer</SegmentedItem>
                {/* The longest name: room for it, from the others. */}
                <SegmentedItem
                  value="content-editor"
                  className="flex-[1.8] whitespace-nowrap"
                >
                  Content editor
                </SegmentedItem>
                <SegmentedItem value="admin">Admin</SegmentedItem>
              </Segmented>
              <p className="text-muted-foreground">
                {roleNotes[user.data.role]}
              </p>
              {/* A content editor publishes only when let (PRD 83, part B). */}
              {user.data.role === "content-editor" && (
                <div className="flex items-start gap-2.5">
                  <label htmlFor={publishId} className="grid flex-1 gap-0.5">
                    <span className="font-[550] text-foreground">
                      Can publish
                    </span>
                    <span className="text-(--fr-text-muted)">
                      Off: their changes wait as drafts for an admin to publish.
                    </span>
                  </label>
                  <Switch
                    id={publishId}
                    checked={user.data.canPublish}
                    disabled={isSelf || readOnly || setRole.isPending}
                    onCheckedChange={(canPublish) =>
                      setRole.mutate({ role: "content-editor", canPublish })
                    }
                  />
                </div>
              )}
              {isSelf && (
                <p className="text-muted-foreground">
                  Ask another admin to change your role.
                </p>
              )}
              <Feedback error={setRole.error?.message} />
            </div>
          </PanelSection>
          <UserProfileSection userId={id} canEdit={!readOnly} />
          {canAct && <UserActions user={user.data} onChanged={refresh} />}
          <UserSessions user={user.data} canAct={canAct} onChanged={update} />
          <FirstTouchSection subject={{ userId: id }} />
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
          {/* A read-only account's trail matches only the demo's own. */}
          {readsWhole(session.data?.user, id) && (
            <div className="p-2.5">
              <Button asChild variant="ghost" className="w-full justify-start">
                <Link to="/admin/audit" search={{ targetId: id }}>
                  Changes to this user
                </Link>
              </Button>
            </div>
          )}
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
                    <TableCell>
                      {user.name}
                      {isSampleData(user.id) && (
                        <SampleDataBadge className="ml-2" />
                      )}
                    </TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-1.5">
                        {user.role === "admin" ? (
                          <Badge variant="tint">Admin</Badge>
                        ) : user.role === "viewer" ? (
                          "Viewer"
                        ) : user.role === "content-editor" ? (
                          "Content editor"
                        ) : (
                          "User"
                        )}
                        {user.banned && (
                          <Badge variant="destructive">Banned</Badge>
                        )}
                      </span>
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
