import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Field,
  Input,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Mail, Trash2, UserRound } from "lucide-react";
import { useId, useState } from "react";
import { analytics } from "../../lib/analytics";
import { authClient, type Session, unwrap } from "../../lib/auth-client";
import { authMethodsOptions, linkedAccountsOptions } from "../auth/queries";
import { PasswordPrompt, useAccountAction } from "./shared";

type User = Session["user"];

function ProfileCard({ user }: { user: User }) {
  const nameId = useId();
  const [name, setName] = useState(user.name);
  const save = useAccountAction(
    async () => unwrap(await authClient.updateUser({ name: name.trim() })),
    { success: "Profile saved" },
  );
  const changed = name.trim() !== user.name && name.trim().length > 0;
  return (
    <Card>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (changed) save.mutate();
        }}
      >
        <CardHeader
          icon={<UserRound />}
          title="Profile"
          description="How you appear to teammates in shared workspaces."
        />
        <CardContent className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
          <Avatar name={name || user.name} src={user.image} size="xl" />
          <Field label="Name" htmlFor={nameId}>
            <Input
              id={nameId}
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              maxLength={100}
              required
            />
          </Field>
        </CardContent>
        <CardFooter hint="Your photo comes from Google or GitHub when you sign in with them.">
          <Button type="submit" loading={save.isPending} disabled={!changed}>
            Save
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function EmailCard({ user }: { user: User }) {
  const emailId = useId();
  const [email, setEmail] = useState("");
  // Only offer a verification email when the server can send one.
  const canVerify = !!useQuery(authMethodsOptions).data?.emailVerification;
  const verify = useAccountAction(
    async () =>
      unwrap(
        await authClient.sendVerificationEmail({
          email: user.email,
          callbackURL: `${window.location.origin}/dashboard?verified=1`,
        }),
      ),
    { success: `Verification email sent to ${user.email}` },
  );
  const change = useAccountAction(
    async () =>
      unwrap(
        await authClient.changeEmail({
          newEmail: email.trim(),
          callbackURL: `${window.location.origin}/account`,
        }),
      ),
    {
      success: "Check your inbox to confirm the change",
      onSuccess: () => setEmail(""),
    },
  );
  return (
    <Card>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (email.trim()) change.mutate();
        }}
      >
        <CardHeader
          icon={<Mail />}
          title="Email address"
          description="Where we send sign-in links, invitations and receipts."
          action={
            user.emailVerified ? (
              <Badge variant="success">
                <BadgeCheck className="size-3" /> Verified
              </Badge>
            ) : (
              <Badge variant="outline">Not verified</Badge>
            )
          }
        />
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-(--fr-input) px-3 py-2.5">
            <span className="font-[550] text-foreground">{user.email}</span>
            {!user.emailVerified && canVerify && (
              <Button
                size="sm"
                variant="tinted"
                loading={verify.isPending}
                onClick={() => verify.mutate()}
              >
                Send verification email
              </Button>
            )}
          </div>
          <Field
            label="Change email"
            htmlFor={emailId}
            hint="We'll email the new address to confirm it before switching."
          >
            <Input
              id={emailId}
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="new@company.com"
              autoComplete="email"
            />
          </Field>
        </CardContent>
        <CardFooter>
          <Button
            type="submit"
            variant="secondary"
            loading={change.isPending}
            disabled={!email.trim()}
          >
            Change email
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function DeleteAccountCard() {
  const accounts = useQuery(linkedAccountsOptions);
  const hasPassword = accounts.data?.some(
    (account) => account.providerId === "credential",
  );
  const [open, setOpen] = useState(false);
  const signedOut = () => {
    analytics.track("account_deleted");
    analytics.reset();
    window.location.assign("/sign-in");
  };
  const remove = useAccountAction(
    async () => unwrap(await authClient.deleteUser({})),
    {
      onSuccess: signedOut,
    },
  );
  return (
    <Card className="border-destructive/30">
      <CardHeader
        icon={<Trash2 />}
        title="Delete account"
        description="Permanently delete your account and personal data. Transfer or leave workspaces you own first. This can't be undone."
      />
      <CardFooter>
        <Button
          variant="danger"
          onClick={() => (hasPassword ? setOpen(true) : remove.mutate())}
          loading={remove.isPending}
        >
          Delete account
        </Button>
      </CardFooter>
      <PasswordPrompt
        open={open}
        onOpenChange={setOpen}
        tone="danger"
        title="Delete your account?"
        description="This permanently removes your account and signs you out everywhere. It can't be undone."
        confirmLabel="Delete my account"
        onConfirm={async (password) => {
          unwrap(await authClient.deleteUser({ password }));
          signedOut();
        }}
      />
    </Card>
  );
}

export function ProfileTab({ user }: { user: User }) {
  return (
    <div className="grid gap-4">
      <ProfileCard user={user} />
      <EmailCard user={user} />
      <DeleteAccountCard />
    </div>
  );
}
