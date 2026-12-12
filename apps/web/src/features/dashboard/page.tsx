import { isReadOnly } from "@repo/contracts";
import {
  Alert,
  AvatarGroup,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  Checklist,
  type ChecklistItem,
  EmptyState,
  Progress,
  Skeleton,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  Blocks,
  CreditCard,
  Fingerprint,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { authClient, unwrap } from "../../lib/auth-client";
import { useUiStore } from "../../stores/ui-store";
import { friendlyAuthError } from "../auth/errors";
import {
  authMethodsOptions,
  organisationsOptions,
  passkeysOptions,
  sessionOptions,
} from "../auth/queries";
import { billingOptions, useBillingPlans } from "../billing/queries";
import { ActivationChecklist } from "../health/activation-checklist";
import { InvitationsCard } from "../organisations/invitations";
import { organisationOptions } from "../organisations/queries";
import { AppPage } from "../shell/app-shell";
import { seesDeveloperNotes } from "./developer";
import { planCardLine, planCardState } from "./plan-card";
import { WhatYouCanDo } from "./what-you-can-do";

function greeting() {
  const hour = new Date().getHours();
  return hour < 12
    ? "Good morning"
    : hour < 18
      ? "Good afternoon"
      : "Good evening";
}

function VerifyEmail({ email }: { email: string }) {
  const resend = useMutation({
    mutationFn: async () =>
      unwrap(
        await authClient.sendVerificationEmail({
          email,
          callbackURL: `${window.location.origin}/dashboard?verified=1`,
        }),
      ),
    onSuccess: () =>
      toast.success("Verification email sent", {
        description: `Check ${email}.`,
      }),
    onError: (error) => toast.error(friendlyAuthError(error)),
  });
  return (
    <Alert
      tone="warning"
      title="Verify your email"
      action={
        <Button
          size="sm"
          variant="secondary"
          loading={resend.isPending}
          onClick={() => resend.mutate()}
        >
          Resend email
        </Button>
      }
    >
      We sent a link to <b className="font-[550] text-foreground">{email}</b>.
      Verifying lets you accept invitations and keeps your account recoverable.
    </Alert>
  );
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/protected/dashboard" });
  const session = useQuery(sessionOptions);
  const organisations = useQuery(organisationsOptions);
  const passkeys = useQuery(passkeysOptions);
  const methods = useQuery(authMethodsOptions);
  const activeId = session.data?.session.activeOrganizationId;
  const organisation = useQuery(organisationOptions(activeId));
  const billing = useQuery({ ...billingOptions(activeId ?? ""), retry: false });
  const { samples } = useBillingPlans();
  const hidden = useUiStore((state) => state.checklistHidden);
  const hide = useUiStore((state) => state.hideChecklist);
  const createOrganisation = useUiStore(
    (state) => state.setCreateOrganisationOpen,
  );
  const toasted = useRef(false);
  useEffect(() => {
    if (search.verified && !toasted.current) {
      toasted.current = true;
      toast.success("Email verified", {
        description: "Thanks — your account is all set.",
      });
      void navigate({ to: "/dashboard", search: {}, replace: true });
    }
  }, [search.verified, navigate]);
  const user = session.data?.user;
  if (!user) return null;
  const members = organisation.data?.members ?? [];
  const invitations = (organisation.data?.invitations ?? []).filter(
    (invite) => invite.status === "pending",
  );
  const secured = !!user.twoFactorEnabled || (passkeys.data?.length ?? 0) > 0;
  const plan = billing.data;
  // Without a verification email configured there's nothing to ask for.
  const askToVerify = !user.emailVerified && !!methods.data?.emailVerification;
  const items: ChecklistItem[] = [
    { id: "account", title: "Create your account", done: true },
    ...(user.emailVerified || askToVerify
      ? [
          {
            id: "verify",
            title: "Verify your email",
            description: "Confirms it's you and lets you accept invitations.",
            done: user.emailVerified,
            onSelect: () => navigate({ to: "/account" }),
          },
        ]
      : []),
    {
      id: "workspace",
      title: "Create a workspace",
      description: "Where your team, projects and billing live.",
      done: (organisations.data?.length ?? 0) > 0,
      onSelect: () => createOrganisation(true),
    },
    {
      id: "invite",
      title: "Invite a teammate",
      description: "Work is better together, and it's free to add people.",
      done: members.length > 1 || invitations.length > 0,
      onSelect: () =>
        activeId
          ? navigate({ to: "/organisation/members", hash: "invite" })
          : createOrganisation(true),
    },
    {
      id: "secure",
      title: "Secure your account",
      description: "Add a passkey or two-factor authentication.",
      done: secured,
      onSelect: () => navigate({ to: "/account", search: { tab: "security" } }),
    },
    ...(plan?.enabled && plan.canManage
      ? [
          {
            id: "plan",
            title: plan.trialAvailable
              ? "Start your free trial"
              : "Choose a plan",
            description: "Unlock more seats, projects and support.",
            done: plan.plan !== "free",
            onSelect: () =>
              activeId && navigate({ to: "/organisation/billing" }),
          },
        ]
      : []),
  ];
  const allDone = items.every((item) => item.done);
  const showChecklist = !hidden.includes(user.id) && !allDone;
  // Seats only mean something once billing is on.
  const seats = plan?.enabled ? plan.entitlements.seats : undefined;
  const first = user.name.split(/\s+/)[0];
  const developer = seesDeveloperNotes(user.role);
  const planCard = planCardState(!!activeId, billing);
  return (
    <AppPage
      title={`${greeting()}, ${first}`}
      description={
        organisation.data
          ? `Here's what's happening in ${organisation.data.name}.`
          : "Here's where things stand."
      }
      actions={
        activeId && (
          <Button asChild variant="secondary">
            <Link to="/organisation/members" hash="invite">
              <Users /> Invite people
            </Link>
          </Button>
        )
      }
    >
      {askToVerify && !isReadOnly(user.role) && (
        <VerifyEmail email={user.email} />
      )}
      <InvitationsCard />
      {activeId ? (
        <ActivationChecklist
          organizationId={activeId}
          readOnly={isReadOnly(user.role)}
        />
      ) : (
        showChecklist && (
          <Checklist
            title="Get started"
            description="A few steps to get the most out of your workspace."
            items={items}
            action={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Hide the getting started list"
                onClick={() => hide(user.id)}
              >
                <X />
              </Button>
            }
          />
        )
      )}
      <WhatYouCanDo demo={samples} />
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader
            icon={<Users />}
            title="Team"
            description={organisation.data?.name ?? "No workspace yet"}
          />
          <CardContent className="grid gap-3">
            {organisation.isPending && activeId ? (
              <Skeleton className="h-8 w-32" />
            ) : (
              <div className="flex items-center justify-between gap-2">
                <AvatarGroup
                  people={members.map((member) => ({
                    name: member.user.name,
                    src: member.user.image,
                  }))}
                  max={5}
                  size="sm"
                />
                <span className="text-muted-foreground">
                  {typeof seats === "number"
                    ? `${members.length} of ${seats} seats`
                    : `${members.length} ${members.length === 1 ? "member" : "members"}`}
                  {invitations.length > 0 && ` · ${invitations.length} invited`}
                </span>
              </div>
            )}
            {typeof seats === "number" && (
              <Progress
                value={Math.min(
                  100,
                  (members.length / Math.max(1, seats)) * 100,
                )}
                label={`${members.length} of ${seats} seats used`}
              />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader
            icon={<CreditCard />}
            title="Plan"
            description={planCardLine[planCard]}
            action={
              plan?.enabled && (
                <Badge variant={plan.plan === "free" ? "outline" : "success"}>
                  {plan.plan}
                </Badge>
              )
            }
          />
          <CardContent className="grid gap-2">
            {plan?.subscription?.trialEnd && (
              <p className="text-muted-foreground">
                Trial ends{" "}
                {new Date(plan.subscription.trialEnd).toLocaleDateString()}
              </p>
            )}
            {planCard === "no-workspace" ? (
              <>
                <p className="text-muted-foreground">
                  A plan belongs to a workspace.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => createOrganisation(true)}
                >
                  Create a workspace
                </Button>
              </>
            ) : planCard === "loading" ? (
              <Skeleton className="h-8 w-32" />
            ) : planCard === "error" ? (
              <Button
                variant="outline"
                size="sm"
                className="justify-self-start"
                onClick={() => void billing.refetch()}
              >
                Try again
              </Button>
            ) : plan?.enabled && activeId ? (
              plan.canManage ? (
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="justify-self-start"
                >
                  <Link to="/organisation/billing">
                    {plan.plan === "free" ? "See plans" : "Manage billing"}
                  </Link>
                </Button>
              ) : (
                <p className="text-muted-foreground">
                  Owners and admins manage the plan.
                </p>
              )
            ) : (
              <p className="text-muted-foreground">
                {/* The fix is the site owner's; a buyer just learns why. */}
                {developer
                  ? "Add your payment provider keys to turn on billing."
                  : "You're on the free plan. Paid plans open here once the site connects payments."}
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader
            icon={secured ? <ShieldCheck /> : <Fingerprint />}
            title="Security"
            description={
              secured ? "Your account is protected" : "Add a second layer"
            }
            action={
              <Badge variant={secured ? "success" : "outline"}>
                {secured ? "On" : "Off"}
              </Badge>
            }
          />
          <CardContent className="grid gap-2">
            <p className="text-muted-foreground">
              {user.twoFactorEnabled ? "Two-factor on" : "Two-factor off"} ·{" "}
              {passkeys.data?.length ?? 0}{" "}
              {passkeys.data?.length === 1 ? "passkey" : "passkeys"}
            </p>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="justify-self-start"
            >
              <Link to="/account" search={{ tab: "security" }}>
                {secured ? "Review security" : "Secure your account"}
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
      {developer && (
        <Card className="border-dashed">
          <EmptyState
            icon={<Blocks />}
            title="Your product goes here"
            description="Auth, teams, billing and onboarding are done. Build the thing your customers came for in apps/web/src/features and add it to the sidebar. Only admins, and dev builds, see this note."
            action={
              <Button asChild>
                <Link to="/design-system">Browse the design system</Link>
              </Button>
            }
            secondary={
              user.role === "admin" && (
                <Button asChild variant="ghost">
                  <Link to="/admin/docs">Read the handbook</Link>
                </Button>
              )
            }
          />
        </Card>
      )}
    </AppPage>
  );
}
