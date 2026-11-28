import { adminSecurityCodes } from "@repo/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CheckboxField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Field,
  GitHubIcon,
  GoogleIcon,
  Input,
  ListRow,
  PasskeyIcon,
  PasswordInput,
  PasswordStrength,
  Skeleton,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  KeyRound,
  Link2,
  Pencil,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { authClient, type Session, unwrap } from "../../lib/auth-client";
import { requestStepUp } from "../../lib/step-up";
import {
  authMethodsOptions,
  linkedAccountsOptions,
  passkeysOptions,
} from "../auth/queries";
import { PasswordPrompt, relativeTime, useAccountAction } from "./shared";
import { BackupCodes, EnableTwoFactorDialog } from "./two-factor";

type User = Session["user"];
const minPassword = 12;

function PasswordCard({
  user,
  hasPassword,
}: {
  user: User;
  hasPassword: boolean;
}) {
  const currentId = useId();
  const nextId = useId();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [signOutOthers, setSignOutOthers] = useState(true);
  const change = useAccountAction(
    async () =>
      unwrap(
        await authClient.changePassword({
          currentPassword: current,
          newPassword: next,
          revokeOtherSessions: signOutOthers,
        }),
      ),
    {
      success: "Password changed",
      onSuccess: () => {
        setCurrent("");
        setNext("");
      },
    },
  );
  // Accounts made with Google, GitHub or a link have no password. A reset
  // link adds one.
  const setLink = useAccountAction(
    async () =>
      unwrap(
        await authClient.requestPasswordReset({
          email: user.email,
          redirectTo: `${window.location.origin}/reset-password`,
        }),
      ),
    { success: `We sent a link to ${user.email} to set your password` },
  );
  if (!hasPassword)
    return (
      <Card>
        <CardHeader
          icon={<KeyRound />}
          title="Password"
          description="You sign in without a password. Add one to sign in with your email and to turn on two-factor."
        />
        <CardFooter>
          <Button
            variant="secondary"
            loading={setLink.isPending}
            onClick={() => setLink.mutate()}
          >
            Email me a link to set a password
          </Button>
        </CardFooter>
      </Card>
    );
  return (
    <Card>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (current && next.length >= minPassword) change.mutate();
        }}
      >
        <CardHeader
          icon={<KeyRound />}
          title="Password"
          description="Use 12 or more characters. A short phrase is easiest to remember."
        />
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Current password" htmlFor={currentId}>
            <PasswordInput
              id={currentId}
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              autoComplete="current-password"
            />
          </Field>
          <Field label="New password" htmlFor={nextId}>
            <PasswordInput
              id={nextId}
              value={next}
              onChange={(event) => setNext(event.target.value)}
              autoComplete="new-password"
            />
            <PasswordStrength password={next} minLength={minPassword} />
          </Field>
          <CheckboxField
            className="sm:col-span-2"
            checked={signOutOthers}
            onCheckedChange={(value) => setSignOutOthers(value === true)}
            label="Sign out of other devices"
          />
        </CardContent>
        <CardFooter>
          <Button
            type="submit"
            loading={change.isPending}
            disabled={!current || next.length < minPassword}
          >
            Change password
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function TwoFactorCard({
  user,
  hasPassword,
}: {
  user: User;
  hasPassword: boolean;
}) {
  const [enabling, setEnabling] = useState(false);
  const [disabling, setDisabling] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  // Refreshes the session (and other tabs) after a change, with a toast.
  const refresh = useAccountAction(async (message: string) => message, {
    success: (message) => message,
  });
  const enabled = !!user.twoFactorEnabled;
  return (
    <Card>
      <CardHeader
        icon={<Smartphone />}
        title="Two-factor authentication"
        description="A code from your authenticator app when you sign in with your password, so a leaked password alone can't get in."
        action={
          <Badge variant={enabled ? "success" : "outline"}>
            {enabled ? "On" : "Off"}
          </Badge>
        }
      />
      <CardFooter
        hint={
          !hasPassword ? "Set a password first to turn this on." : undefined
        }
      >
        {enabled ? (
          <>
            <Button variant="secondary" onClick={() => setRegenerating(true)}>
              New backup codes
            </Button>
            <Button variant="danger" onClick={() => setDisabling(true)}>
              Turn off
            </Button>
          </>
        ) : (
          <Button disabled={!hasPassword} onClick={() => setEnabling(true)}>
            Turn on
          </Button>
        )}
      </CardFooter>
      <EnableTwoFactorDialog
        open={enabling}
        onOpenChange={setEnabling}
        onEnabled={() => refresh.mutate("Two-factor authentication is on")}
      />
      <PasswordPrompt
        open={disabling}
        onOpenChange={setDisabling}
        tone="danger"
        title="Turn off two-factor?"
        description="Signing in will only need your password. You can turn it back on any time."
        confirmLabel="Turn off"
        onConfirm={async (password) => {
          unwrap(await authClient.twoFactor.disable({ password }));
          refresh.mutate("Two-factor authentication is off");
        }}
      />
      <PasswordPrompt
        open={regenerating}
        onOpenChange={setRegenerating}
        title="Make new backup codes?"
        description="Your old codes stop working straight away."
        confirmLabel="Make new codes"
        onConfirm={async (password) => {
          const result = unwrap(
            await authClient.twoFactor.generateBackupCodes({ password }),
          );
          setCodes(result?.backupCodes ?? []);
        }}
      />
      <Dialog open={!!codes} onOpenChange={(open) => !open && setCodes(null)}>
        <DialogContent className="max-w-100">
          <div className="grid gap-4">
            <div className="grid gap-1">
              <DialogTitle>Your new backup codes</DialogTitle>
              <DialogDescription>
                Save these now. We won't show them again.
              </DialogDescription>
            </div>
            {codes && <BackupCodes codes={codes} />}
            <DialogFooter>
              <Button onClick={() => setCodes(null)}>Done</Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function RenamePasskey({
  id,
  name,
  onClose,
}: {
  id: string;
  name: string;
  onClose: () => void;
}) {
  const inputId = useId();
  const [value, setValue] = useState(name);
  const rename = useAccountAction(
    async () =>
      unwrap(
        await authClient.passkey.updatePasskey({ id, name: value.trim() }),
      ),
    { success: "Passkey renamed", onSuccess: onClose },
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-90">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (value.trim()) rename.mutate();
          }}
        >
          <DialogTitle>Rename passkey</DialogTitle>
          <Field label="Name" htmlFor={inputId}>
            <Input
              id={inputId}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              maxLength={60}
              autoFocus
            />
          </Field>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={rename.isPending}
              disabled={!value.trim()}
            >
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PasskeysCard() {
  const passkeys = useQuery(passkeysOptions);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(
    null,
  );
  const add = useAccountAction(
    async () => {
      let result = await authClient.passkey.addPasskey({});
      // An admin adding another passkey confirms with one they have first;
      // the ceremony then starts again, since its challenge is spent.
      if (
        result?.error &&
        "code" in result.error &&
        result.error.code === adminSecurityCodes.passkeyRequired &&
        (await requestStepUp(adminSecurityCodes.passkeyRequired))
      )
        result = await authClient.passkey.addPasskey({});
      // The browser prompt closed: not an error worth a red toast.
      if (
        result?.error &&
        /cancel|abort|not allowed/i.test(result.error.message ?? "")
      )
        return false;
      unwrap(
        result ?? {
          data: null,
          error: { message: "The passkey couldn't be added" },
        },
      );
      return true;
    },
    { success: (added) => (added ? "Passkey added" : "Passkey not added") },
  );
  const remove = useAccountAction(
    async (id: string) =>
      unwrap(await authClient.passkey.deletePasskey({ id })),
    { success: "Passkey removed" },
  );
  return (
    <Card>
      <CardHeader
        icon={<PasskeyIcon />}
        title="Passkeys"
        description="Sign in with Face ID, Touch ID, Windows Hello or a security key. Faster than a password and can't be phished."
        action={
          (passkeys.data?.length ?? 0) > 0 && (
            <Button
              size="sm"
              variant="secondary"
              loading={add.isPending}
              onClick={() => add.mutate()}
            >
              Add passkey
            </Button>
          )
        }
      />
      <CardContent>
        {passkeys.isPending ? (
          <Skeleton className="h-12" />
        ) : passkeys.data?.length ? (
          <div className="divide-y divide-(--fr-card-border) rounded-lg border border-(--fr-card-border)">
            {passkeys.data.map((passkey) => (
              <ListRow
                key={passkey.id}
                leading={
                  <span className="flex size-8 items-center justify-center rounded-lg bg-(--fr-input) [&_svg]:size-4">
                    <PasskeyIcon />
                  </span>
                }
                title={passkey.name || "Passkey"}
                description={`Added ${relativeTime(passkey.createdAt)}${passkey.backedUp ? " · Synced" : ""}`}
                trailing={
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Rename ${passkey.name || "passkey"}`}
                      onClick={() =>
                        setRenaming({
                          id: passkey.id,
                          name: passkey.name ?? "",
                        })
                      }
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${passkey.name || "passkey"}`}
                      loading={
                        remove.isPending && remove.variables === passkey.id
                      }
                      onClick={() => remove.mutate(passkey.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                }
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<PasskeyIcon />}
            title="No passkeys yet"
            description="Add one on this device and sign in with a glance or a touch next time."
            action={
              <Button loading={add.isPending} onClick={() => add.mutate()}>
                Add a passkey
              </Button>
            }
            className="py-6"
          />
        )}
      </CardContent>
      {renaming && (
        <RenamePasskey {...renaming} onClose={() => setRenaming(null)} />
      )}
    </Card>
  );
}

const providerInfo: Record<string, { label: string; icon: ReactNode }> = {
  google: { label: "Google", icon: <GoogleIcon /> },
  github: { label: "GitHub", icon: <GitHubIcon /> },
};

function ConnectedAccountsCard() {
  const methods = useQuery(authMethodsOptions);
  const accounts = useQuery(linkedAccountsOptions);
  const link = useAccountAction(async (provider: string) =>
    unwrap(
      await authClient.linkSocial({
        provider,
        callbackURL: `${window.location.origin}/account?tab=security`,
      }),
    ),
  );
  const unlink = useAccountAction(
    async ({ accountId }: { providerId: string; accountId: string }) =>
      unwrap(await authClient.unlinkAccount({ accountId })),
    { success: "Account disconnected" },
  );
  const providers = methods.data?.social ?? [];
  if (!providers.length) return null;
  return (
    <Card>
      <CardHeader
        icon={<Link2 />}
        title="Connected accounts"
        description="Sign in with these instead of a password."
      />
      <CardContent>
        <div className="divide-y divide-(--fr-card-border) rounded-lg border border-(--fr-card-border)">
          {providers.map((provider) => {
            const account = accounts.data?.find(
              (item) => item.providerId === provider,
            );
            const info = providerInfo[provider] ?? {
              label: provider,
              icon: <Link2 />,
            };
            return (
              <ListRow
                key={provider}
                leading={
                  <span className="flex size-8 items-center justify-center rounded-lg bg-(--fr-input) [&_svg]:size-4">
                    {info.icon}
                  </span>
                }
                title={info.label}
                description={
                  account
                    ? `Connected ${relativeTime(account.createdAt)}`
                    : "Not connected"
                }
                trailing={
                  account ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={
                        unlink.isPending &&
                        unlink.variables?.providerId === provider
                      }
                      onClick={() =>
                        unlink.mutate({
                          providerId: provider,
                          accountId: account.accountId,
                        })
                      }
                    >
                      Disconnect
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={link.isPending && link.variables === provider}
                      onClick={() => link.mutate(provider)}
                    >
                      Connect
                    </Button>
                  )
                }
              />
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

export function SecurityTab({ user }: { user: User }) {
  const accounts = useQuery(linkedAccountsOptions);
  const methods = useQuery(authMethodsOptions);
  const hasPassword = !!accounts.data?.some(
    (account) => account.providerId === "credential",
  );
  if (accounts.isPending) return <Skeleton className="h-60" />;
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3 rounded-xl border border-(--fr-card-border) bg-card p-4 shadow-card">
        <span className="flex size-9 items-center justify-center rounded-full bg-success-dimmed text-success">
          <ShieldCheck className="size-4.5" />
        </span>
        <div className="grid gap-0.5">
          <p className="font-[550] text-foreground">
            {user.twoFactorEnabled
              ? "Your account has two layers of protection"
              : "Add a second layer of protection"}
          </p>
          <p className="text-muted-foreground">
            Passkeys and two-factor stop someone with your password from getting
            in.
          </p>
        </div>
      </div>
      <PasswordCard user={user} hasPassword={hasPassword} />
      {methods.data?.passkey !== false && <PasskeysCard />}
      {methods.data?.twoFactor !== false && (
        <TwoFactorCard user={user} hasPassword={hasPassword} />
      )}
      <ConnectedAccountsCard />
    </div>
  );
}
