import { paywallResumeParam, samplePlanNote } from "@repo/contracts";
import {
  Alert,
  Avatar,
  Button,
  Card,
  Field,
  Input,
  ListRow,
  RadioCards,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Steps,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowRight,
  Building2,
  Check,
  Code2,
  Megaphone,
  Plus,
  Rocket,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { analytics } from "../../lib/analytics";
import { authClient, unwrap } from "../../lib/auth-client";
import { friendlyAuthError } from "../auth/errors";
import { useSetActiveOrganisation } from "../auth/hooks";
import { Logo } from "../auth/layout";
import {
  organisationsOptions,
  safeRedirect,
  sessionKey,
  sessionOptions,
} from "../auth/queries";
import { type OnboardingStep, onboardingSteps } from "../auth/search";
import { markCheckout, planCheckoutOf } from "../billing/plan-checkout";
import { billingPlansOptions } from "../billing/queries";
import { CreateOrganisationForm } from "../organisations/create";

const steps = ["About you", "Workspace", "Invite", "Done"];

const roles = [
  { value: "founder", label: "Founder", icon: <Rocket /> },
  { value: "engineering", label: "Engineering", icon: <Code2 /> },
  { value: "product", label: "Product or design", icon: <Sparkles /> },
  { value: "marketing", label: "Marketing or sales", icon: <Megaphone /> },
];

function StepFrame({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-6 animate-in-rise">
      <div className="grid gap-1.5">
        <h1 className="font-[600] text-[24px] text-foreground tracking-[-0.02em]">
          {title}
        </h1>
        {description && (
          <p className="text-[14px] text-muted-foreground leading-[1.5]">
            {description}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

/** Step 1: their name, and one question that shapes what they see first. */
function AboutYou({ onNext }: { onNext: () => void }) {
  const session = useQuery(sessionOptions);
  const client = useQueryClient();
  const nameId = useId();
  const [name, setName] = useState(session.data?.user.name ?? "");
  const [role, setRole] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (name.trim() && name.trim() !== session.data?.user.name)
        unwrap(await authClient.updateUser({ name: name.trim() }));
    },
    onSuccess: async () => {
      // The answer is a product signal, not personal data: it goes to
      // analytics as a category and nowhere else.
      analytics.track("onboarding_step_completed", {
        step: "about",
        role: role || "skipped",
      });
      await client.invalidateQueries({ queryKey: sessionKey });
      onNext();
    },
  });
  const first = name.trim().split(/\s+/)[0];
  return (
    <StepFrame
      title={first ? `Welcome, ${first}` : "Welcome"}
      description="Two quick questions and you're in. It takes under a minute."
    >
      <form
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        {save.error && (
          <Alert tone="danger">{friendlyAuthError(save.error)}</Alert>
        )}
        <Field label="What should we call you?" htmlFor={nameId}>
          <Input
            id={nameId}
            inputSize="lg"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            maxLength={100}
            required
            autoFocus
          />
        </Field>
        <Field label="What best describes your work?" optional>
          <RadioCards
            value={role}
            onValueChange={setRole}
            options={roles}
            columns={2}
          />
        </Field>
        <Button
          type="submit"
          size="lg"
          block
          loading={save.isPending}
          disabled={!name.trim()}
        >
          Continue
          <ArrowRight />
        </Button>
      </form>
    </StepFrame>
  );
}

/** Step 2: join a team that invited them, or start their own. */
function Workspace({ onNext }: { onNext: () => void }) {
  const session = useQuery(sessionOptions);
  const organisations = useQuery(organisationsOptions);
  const client = useQueryClient();
  const setActive = useSetActiveOrganisation();
  const invitations = useQuery({
    queryKey: ["invitations", "incoming"],
    queryFn: async ({ signal }) =>
      unwrap(
        await authClient.organization.listUserInvitations({
          fetchOptions: { signal },
        }),
      ),
    enabled: !!session.data?.user.emailVerified,
    retry: false,
  });
  const accept = useMutation({
    mutationFn: async (invitationId: string) =>
      unwrap(await authClient.organization.acceptInvitation({ invitationId })),
    onSuccess: async (data) => {
      analytics.track("onboarding_step_completed", {
        step: "workspace",
        choice: "joined",
      });
      await client.invalidateQueries();
      const id = data?.invitation.organizationId;
      if (id) {
        await setActive.mutateAsync(id);
        onNext();
      }
    },
  });
  const pending = (invitations.data ?? []).filter(
    (invite) => invite.status === "pending",
  );
  const existing = organisations.data ?? [];
  const firstName = session.data?.user.name.split(/\s+/)[0];
  return (
    <StepFrame
      title={pending.length ? "Join your team" : "Create your workspace"}
      description={
        pending.length
          ? "You've been invited. Join a workspace below, or start your own."
          : "A workspace holds your team, projects and billing. You can create more later."
      }
    >
      {accept.error && (
        <Alert tone="danger">{friendlyAuthError(accept.error)}</Alert>
      )}
      {(pending.length > 0 || existing.length > 0) && (
        <Card className="divide-y divide-(--fr-card-border) p-0">
          {pending.map((invite) => (
            <ListRow
              key={invite.id}
              leading={
                <Avatar
                  name={invite.organizationName ?? "Workspace"}
                  shape="square"
                  size="md"
                />
              }
              title={invite.organizationName ?? "A workspace"}
              description={`Invited you as ${invite.role}`}
              trailing={
                <Button
                  size="sm"
                  loading={accept.isPending && accept.variables === invite.id}
                  onClick={() => accept.mutate(invite.id)}
                >
                  Join
                </Button>
              }
            />
          ))}
          {existing.map((org) => (
            <ListRow
              key={org.id}
              leading={
                <Avatar
                  name={org.name}
                  src={org.logo}
                  shape="square"
                  size="md"
                />
              }
              title={org.name}
              description="You're already a member"
              trailing={
                <Button
                  size="sm"
                  variant="secondary"
                  loading={
                    setActive.isPending && setActive.variables === org.id
                  }
                  onClick={async () => {
                    await setActive.mutateAsync(org.id);
                    analytics.track("onboarding_step_completed", {
                      step: "workspace",
                      choice: "existing",
                    });
                    onNext();
                  }}
                >
                  Continue
                </Button>
              }
            />
          ))}
        </Card>
      )}
      {(pending.length > 0 || existing.length > 0) && (
        <p className="font-[550] text-(--fr-text-muted) text-[11px]">
          Or create a new workspace
        </p>
      )}
      <CreateOrganisationForm
        size="lg"
        submitLabel="Create workspace"
        defaultName={
          firstName && existing.length === 0 && pending.length === 0
            ? `${firstName}'s team`
            : ""
        }
        onCreated={async (organisation) => {
          analytics.track("onboarding_step_completed", {
            step: "workspace",
            choice: "created",
          });
          await setActive.mutateAsync(organisation.id);
          onNext();
        }}
      />
    </StepFrame>
  );
}

type Invite = { key: number; email: string; role: "member" | "admin" };

/** Step 3: bring the team. Products used together stick; skipping is fine. */
function InviteTeam({
  organisationId,
  onNext,
}: {
  organisationId: string;
  onNext: () => void;
}) {
  const [rows, setRows] = useState<Invite[]>([
    { key: 0, email: "", role: "member" },
    { key: 1, email: "", role: "member" },
  ]);
  const send = useMutation({
    mutationFn: async () => {
      const filled = rows.filter((row) => row.email.trim());
      const results = await Promise.allSettled(
        filled.map(async (row) =>
          unwrap(
            await authClient.organization.inviteMember({
              organizationId: organisationId,
              email: row.email.trim(),
              role: row.role,
            }),
          ),
        ),
      );
      const failed = results.filter((result) => result.status === "rejected");
      if (failed.length === filled.length && failed[0]?.status === "rejected")
        throw failed[0].reason;
      return { sent: filled.length - failed.length, failed: failed.length };
    },
    onSuccess: ({ sent, failed }) => {
      analytics.track("onboarding_step_completed", {
        step: "invite",
        invited: sent,
      });
      toast.success(
        `${sent} ${sent === 1 ? "invitation" : "invitations"} sent`,
        {
          description: failed
            ? `${failed} couldn't be sent. Try them again from Team.`
            : undefined,
        },
      );
      onNext();
    },
  });
  const filled = rows.some((row) => row.email.trim());
  return (
    <StepFrame
      title="Invite your team"
      description="Teams that invite a colleague in the first day get far more out of it. They'll get an email to join."
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (filled) send.mutate();
        }}
      >
        {send.error && (
          <Alert tone="danger">{friendlyAuthError(send.error)}</Alert>
        )}
        <div className="grid gap-2">
          {rows.map((row, index) => (
            <div key={row.key} className="flex gap-2">
              <Input
                inputSize="lg"
                type="email"
                aria-label={`Teammate ${index + 1} email`}
                placeholder="teammate@company.com"
                value={row.email}
                onChange={(event) =>
                  setRows(
                    rows.map((item) =>
                      item.key === row.key
                        ? { ...item, email: event.target.value }
                        : item,
                    ),
                  )
                }
                className="flex-1"
              />
              <Select
                value={row.role}
                onValueChange={(role: "member" | "admin") =>
                  setRows(
                    rows.map((item) =>
                      item.key === row.key ? { ...item, role } : item,
                    ),
                  )
                }
              >
                <SelectTrigger
                  aria-label={`Teammate ${index + 1} role`}
                  className="h-10 w-28"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
              {rows.length > 1 && (
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label={`Remove teammate ${index + 1}`}
                  onClick={() =>
                    setRows(rows.filter((item) => item.key !== row.key))
                  }
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
          {rows.length < 5 && (
            <Button
              variant="ghost"
              className="justify-self-start"
              onClick={() =>
                setRows([
                  ...rows,
                  {
                    key: Math.max(...rows.map((row) => row.key)) + 1,
                    email: "",
                    role: "member",
                  },
                ])
              }
            >
              <Plus /> Add another
            </Button>
          )}
        </div>
        <Button
          type="submit"
          size="lg"
          block
          loading={send.isPending}
          disabled={!filled}
        >
          Send invitations
        </Button>
        <Button
          variant="ghost"
          className="justify-self-center"
          onClick={() => {
            analytics.track("onboarding_step_completed", {
              step: "invite",
              invited: 0,
            });
            onNext();
          }}
        >
          I'll do this later
        </Button>
      </form>
    </StepFrame>
  );
}

/** Step 4: done. Mark onboarding finished and point at the first useful thing. */
function Done({ redirect }: { redirect?: string }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const finish = useMutation({
    mutationFn: async () =>
      unwrap(await authClient.updateUser({ onboardedAt: new Date() })),
    onSuccess: async () => {
      analytics.track("onboarding_completed");
      await client.invalidateQueries({ queryKey: sessionKey });
      const destination = new URL(
        safeRedirect(redirect),
        window.location.origin,
      );
      await navigate({
        to: destination.pathname,
        search: Object.fromEntries(destination.searchParams),
      });
    },
  });
  const next = [
    { icon: <Users />, text: "Your workspace is ready" },
    {
      icon: <Building2 />,
      text: "Switch workspaces any time from the top of the sidebar",
    },
    { icon: <Sparkles />, text: "Press ⌘K to jump anywhere" },
  ];
  return (
    <div className="grid justify-items-center gap-6 text-center animate-in-pop">
      <div className="relative flex size-16 items-center justify-center rounded-full bg-success-dimmed text-success">
        <span
          aria-hidden
          className="absolute inset-0 animate-ping rounded-full bg-success/20 [animation-iteration-count:2]"
        />
        <Check className="size-7" strokeWidth={2.5} />
      </div>
      <div className="grid gap-1.5">
        <h1 className="font-[600] text-[24px] text-foreground tracking-[-0.02em]">
          You're all set
        </h1>
        <p className="text-[14px] text-muted-foreground leading-[1.5]">
          Here's what's waiting for you.
        </p>
      </div>
      <ul className="grid w-full gap-2 text-left">
        {next.map((item) => (
          <li
            key={item.text}
            className="flex items-center gap-3 rounded-xl border border-(--fr-card-border) bg-card p-3 text-[13px] text-foreground [&_svg]:size-4 [&_svg]:text-tint"
          >
            {item.icon}
            {item.text}
          </li>
        ))}
      </ul>
      {finish.error && (
        <Alert tone="danger">{friendlyAuthError(finish.error)}</Alert>
      )}
      <Button
        size="lg"
        block
        loading={finish.isPending}
        onClick={() => finish.mutate()}
      >
        {/* Sent here from a page (a paywall's sign-up): back to it. */}
        {redirect && safeRedirect(redirect) === redirect
          ? "Back to where you were"
          : "Go to your dashboard"}
        <ArrowRight />
      </Button>
    </div>
  );
}

/**
 * Whether a safe `redirect` resumes a paywall's checkout (PRD 94), or a
 * pricing card's in Billing (PRD 125).
 */
function checkoutRedirect(redirect: string | undefined) {
  if (!redirect || safeRedirect(redirect) !== redirect) return null;
  const url = new URL(redirect, "http://site.invalid");
  return url.searchParams.has(paywallResumeParam) || planCheckoutOf(redirect)
    ? redirect
    : null;
}

/**
 * On the way to a plan's checkout: only the workspace it bills, named in
 * one step, then straight back to the page (or Billing), where checkout
 * picks up.
 * The rest of onboarding waits: they came to subscribe.
 */
function CheckoutWorkspace({ redirect }: { redirect: string }) {
  const session = useQuery(sessionOptions);
  const navigate = useNavigate();
  const client = useQueryClient();
  const setActive = useSetActiveOrganisation();
  const [error, setError] = useState<unknown>(null);
  const firstName = session.data?.user.name.split(/\s+/)[0];
  // A pricing card's plan that checkout doesn't sell (payments not
  // connected) waits in Billing, which says so: no promise of checkout.
  const picked = planCheckoutOf(redirect);
  const plans = useQuery(billingPlansOptions).data;
  const sold = plans?.sold;
  const toBilling = !!picked && !!sold && !sold.includes(picked.plan);
  return (
    <StepFrame
      title="Name your workspace"
      description={`${plans?.samples ? `${samplePlanNote} ` : ""}A plan is billed to a workspace: just you, or your team. Name it and you're on to ${toBilling ? "Billing" : "checkout"}.`}
    >
      {error !== null && (
        <Alert tone="danger">{friendlyAuthError(error)}</Alert>
      )}
      <CreateOrganisationForm
        size="lg"
        submitLabel={toBilling ? "Continue to Billing" : "Continue to checkout"}
        defaultName={firstName ? `${firstName}'s team` : ""}
        onCreated={async (organisation) => {
          setError(null);
          try {
            analytics.track("onboarding_step_completed", {
              step: "workspace",
              choice: "created",
            });
            await setActive.mutateAsync(organisation.id);
            if (!session.data?.user.onboardedAt)
              unwrap(await authClient.updateUser({ onboardedAt: new Date() }));
            await client.invalidateQueries({ queryKey: sessionKey });
            // This workspace is the one the plan bills: Billing opens its
            // checkout by itself.
            if (picked) markCheckout(picked.plan, picked.interval);
            const destination = new URL(redirect, window.location.origin);
            await navigate({
              to: destination.pathname,
              search: Object.fromEntries(destination.searchParams),
            });
          } catch (cause) {
            setError(cause);
          }
        }}
      />
    </StepFrame>
  );
}

export default function OnboardingPage() {
  const { redirect, step: requested = "about" } = useSearch({
    from: "/onboarding",
  });
  const navigate = useNavigate({ from: "/onboarding" });
  const session = useQuery(sessionOptions);
  const organisationId = session.data?.session.activeOrganizationId;
  // Inviting needs a workspace; without one, that step is the workspace step.
  const step =
    requested === "invite" && !organisationId ? "workspace" : requested;
  const go = (next: OnboardingStep) =>
    navigate({ search: (previous) => ({ ...previous, step: next }) });
  const current = onboardingSteps.indexOf(step);
  const checkout = checkoutRedirect(redirect);
  if (checkout)
    return (
      <div className="min-h-dvh bg-canvas">
        <header className="flex items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Logo />
        </header>
        <main
          id="main-content"
          className="mx-auto grid w-full max-w-115 px-5 pt-[8vh] pb-20"
        >
          <CheckoutWorkspace redirect={checkout} />
        </main>
      </div>
    );
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="flex items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <Logo />
        <Steps steps={steps} current={current} className="hidden sm:flex" />
        <span className="text-(--fr-text-muted) text-[12px] sm:hidden">
          Step {current + 1} of {steps.length}
        </span>
      </header>
      <main
        id="main-content"
        className="mx-auto grid w-full max-w-115 px-5 pt-[8vh] pb-20"
      >
        {step === "about" && <AboutYou onNext={() => go("workspace")} />}
        {step === "workspace" && <Workspace onNext={() => go("invite")} />}
        {step === "invite" && organisationId && (
          <InviteTeam
            organisationId={organisationId}
            onNext={() => go("done")}
          />
        )}
        {step === "done" && <Done redirect={redirect} />}
      </main>
    </div>
  );
}
