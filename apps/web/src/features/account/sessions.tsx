import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  ListRow,
  Skeleton,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Laptop, Plus, Smartphone, Users } from "lucide-react";
import { authClient, type Session, unwrap } from "../../lib/auth-client";
import { useSwitchAccount } from "../auth/hooks";
import { deviceSessionsOptions, sessionOptions } from "../auth/queries";
import { describeDevice, relativeTime, useAccountAction } from "./shared";

type User = Session["user"];

/** Other accounts signed in on this browser (multi-session). */
function AccountsCard({ user }: { user: User }) {
  const devices = useQuery(deviceSessionsOptions);
  const switchAccount = useSwitchAccount();
  const signOut = useAccountAction(
    async (sessionToken: string) =>
      unwrap(await authClient.multiSession.revoke({ sessionToken })),
    { success: "Signed out of that account" },
  );
  const others = (devices.data ?? []).filter(
    (item) => item.user.id !== user.id,
  );
  return (
    <Card>
      <CardHeader
        icon={<Users />}
        title="Accounts on this browser"
        description="Stay signed in to work and personal accounts and switch between them from your avatar."
        action={
          <Button asChild size="sm" variant="secondary">
            <Link to="/sign-in" search={{ add: true }}>
              <Plus /> Add account
            </Link>
          </Button>
        }
      />
      <CardContent>
        <div className="divide-y divide-(--fr-card-border) rounded-lg border border-(--fr-card-border)">
          <ListRow
            leading={<Avatar name={user.name} src={user.image} size="md" />}
            title={user.name}
            description={user.email}
            trailing={<Badge variant="success">Current</Badge>}
          />
          {others.map((item) => (
            <ListRow
              key={item.session.id}
              leading={
                <Avatar name={item.user.name} src={item.user.image} size="md" />
              }
              title={item.user.name}
              description={item.user.email}
              trailing={
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={
                      switchAccount.isPending &&
                      switchAccount.variables === item.session.token
                    }
                    onClick={() => switchAccount.mutate(item.session.token)}
                  >
                    Switch
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={
                      signOut.isPending &&
                      signOut.variables === item.session.token
                    }
                    onClick={() => signOut.mutate(item.session.token)}
                  >
                    Sign out
                  </Button>
                </div>
              }
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/** Every device signed in to this account, with a way to end each. */
function DevicesCard() {
  const session = useQuery(sessionOptions);
  const sessions = useQuery({
    queryKey: ["account", "sessions"],
    queryFn: async ({ signal }) =>
      unwrap(await authClient.listSessions({ fetchOptions: { signal } })),
  });
  const revoke = useAccountAction(
    async (token: string) => unwrap(await authClient.revokeSession({ token })),
    { success: "Device signed out" },
  );
  const revokeOthers = useAccountAction(
    async () => unwrap(await authClient.revokeOtherSessions()),
    { success: "Signed out of every other device" },
  );
  const currentId = session.data?.session.id;
  const list = [...(sessions.data ?? [])].sort((a, b) =>
    a.id === currentId
      ? -1
      : b.id === currentId
        ? 1
        : +new Date(b.updatedAt) - +new Date(a.updatedAt),
  );
  return (
    <Card>
      <CardHeader
        icon={<Laptop />}
        title="Signed-in devices"
        description="If you don't recognise a device, sign it out and change your password."
      />
      <CardContent>
        {sessions.isPending ? (
          <Skeleton className="h-24" />
        ) : (
          <div className="divide-y divide-(--fr-card-border) rounded-lg border border-(--fr-card-border)">
            {list.map((item) => {
              const device = describeDevice(item.userAgent);
              const current = item.id === currentId;
              return (
                <ListRow
                  key={item.id}
                  leading={
                    <span className="flex size-8 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
                      {device.mobile ? <Smartphone /> : <Laptop />}
                    </span>
                  }
                  title={
                    <span className="flex items-center gap-2">
                      {device.name}
                      {current && <Badge variant="success">This device</Badge>}
                    </span>
                  }
                  description={[
                    item.ipAddress,
                    current
                      ? "Active now"
                      : `Last active ${relativeTime(item.updatedAt)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  trailing={
                    !current && (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={
                          revoke.isPending && revoke.variables === item.token
                        }
                        onClick={() => revoke.mutate(item.token)}
                      >
                        Sign out
                      </Button>
                    )
                  }
                />
              );
            })}
          </div>
        )}
      </CardContent>
      {list.length > 1 && (
        <CardFooter
          hint={`${list.length - 1} other ${list.length === 2 ? "device" : "devices"}`}
        >
          <Button
            variant="danger"
            loading={revokeOthers.isPending}
            onClick={() => revokeOthers.mutate()}
          >
            Sign out of all other devices
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

export function SessionsTab({ user }: { user: User }) {
  return (
    <div className="grid gap-4">
      <AccountsCard user={user} />
      <DevicesCard />
    </div>
  );
}
