import {
  type BillingSummary,
  isReadOnly,
  isSampleData,
  managesOrganization,
  plans,
  sampleDataCopy,
} from "@repo/contracts";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  cn,
  EmptyState,
  Skeleton,
  tabTriggerClass,
  toast,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  Outlet,
  useRouteContext,
  useRouter,
  useRouterState,
  useSearch,
} from "@tanstack/react-router";
import {
  Building2,
  Code2,
  CreditCard,
  KeyRound,
  Plus,
  ScrollText,
  Settings2,
  UserPlus,
  Users,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { QueryError } from "../../components/query-state";
import { useUiStore } from "../../stores/ui-store";
import { friendlyAuthError } from "../auth/errors";
import { useSetActiveOrganisation } from "../auth/hooks";
import { organisationsOptions, sessionOptions } from "../auth/queries";
import { billingOptions } from "../billing/queries";
import { AppPage } from "../shell/app-shell";
import { OrganisationProvider } from "./context";
import { InvitationsCard } from "./invitations";
import { organisationOptions } from "./queries";
import { organisationSearch } from "./search";
import type { SwitchFailure } from "./switch";
import {
  type OrganisationTab,
  type OrganisationTabId,
  tabOf,
  visibleTabs,
} from "./tabs";

const icons: Record<OrganisationTabId, typeof Users> = {
  general: Settings2,
  members: Users,
  billing: CreditCard,
  sso: KeyRound,
  audit: ScrollText,
  api: Code2,
};

/** "Pro", "Pro trial · 9 days left", "Free"; null while billing is off. */
export function planBadge(summary: BillingSummary | undefined) {
  if (!summary?.enabled) return null;
  const name = plans[summary.plan].name;
  const subscription = summary.subscription;
  if (subscription?.status === "trialing" && subscription.trialEnd) {
    const days = Math.max(
      0,
      Math.ceil((Date.parse(subscription.trialEnd) - Date.now()) / 86_400_000),
    );
    return {
      label: `${name} trial · ${days === 1 ? "1 day" : `${days} days`} left`,
      variant: "warning" as const,
    };
  }
  return {
    label: name,
    variant: summary.plan === "free" ? ("neutral" as const) : ("tint" as const),
  };
}

function TabNav({
  tabs,
  current,
}: {
  tabs: readonly OrganisationTab[];
  current: OrganisationTabId | null;
}) {
  const nav = useRef<HTMLElement>(null);
  // On a phone the tabs scroll sideways; keep the open one in view.
  useEffect(() => {
    if (!current) return;
    nav.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);
  return (
    <nav
      ref={nav}
      aria-label="Organisation settings"
      className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
    >
      <div className="flex min-w-max items-center gap-0.5 border-(--fr-card-border) border-b pb-px">
        {tabs.map((tab) => {
          const Icon = icons[tab.id];
          return (
            <Link
              key={tab.id}
              to={tab.path}
              activeOptions={{ exact: true, includeSearch: false }}
              aria-current={tab.id === current ? "page" : undefined}
              className={cn(tabTriggerClass, "shrink-0")}
            >
              <Icon className="size-3.5" />
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

function SettingsSkeleton() {
  return (
    <main
      id="main-content"
      className="mx-auto grid w-full max-w-245 content-start gap-6 px-4 pt-8 pb-20 sm:px-8 lg:pt-12"
    >
      <span role="status" className="sr-only">
        Loading the organisation
      </span>
      <div className="flex items-center gap-3">
        <Skeleton className="size-14 rounded-[10px]" />
        <div className="grid gap-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3 w-28" />
        </div>
      </div>
      <Skeleton className="h-8 w-full max-w-120" />
      <Skeleton className="h-48 w-full" />
    </main>
  );
}

function CreateButton({ label = "Create your organisation" }) {
  const open = useUiStore((state) => state.setCreateOrganisationOpen);
  return (
    <Button onClick={() => open(true)}>
      <Plus /> {label}
    </Button>
  );
}

/** Someone with no organisation yet: create one, or join one they're invited to. */
function NoOrganisation() {
  return (
    <AppPage
      width="narrow"
      title="Organisation"
      description="Where your team, plan and settings live."
    >
      <InvitationsCard />
      <EmptyState
        icon={<Building2 />}
        title="Create your organisation"
        description="Organisations hold your team, billing and settings. Create one, then invite the people you work with."
        action={<CreateButton />}
      />
    </AppPage>
  );
}

/** A link to one of your organisations whose switch the server refused. */
function SwitchFailed({ name, message }: { name: string; message: string }) {
  const router = useRouter();
  return (
    <AppPage width="narrow" title="Organisation">
      <EmptyState
        icon={<Building2 />}
        title={`Couldn't open ${name}`}
        description={message}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => void router.invalidate()}>Try again</Button>
            <Button asChild variant="secondary">
              <Link to="/organisation" search={{}}>
                Stay where you are
              </Link>
            </Button>
          </div>
        }
      />
    </AppPage>
  );
}

function NotInOrganisation({ hasOwn }: { hasOwn: boolean }) {
  return (
    <AppPage width="narrow" title="Organisation">
      <EmptyState
        icon={<Building2 />}
        title="You're not in that organisation"
        description="The link is for an organisation you're not a member of. Ask one of its owners or admins to invite you."
        action={
          hasOwn ? (
            <Button asChild>
              <Link to="/organisation" search={{}}>
                Open your organisation
              </Link>
            </Button>
          ) : (
            <CreateButton />
          )
        }
      />
    </AppPage>
  );
}

/** No active organisation yet (rare: one is chosen on the way in). */
function PickOrganisation({
  organisations,
}: {
  organisations: { id: string; name: string; logo?: string | null }[];
}) {
  const setActive = useSetActiveOrganisation();
  return (
    <AppPage width="narrow" title="Organisation">
      <EmptyState
        icon={<Building2 />}
        title="Choose an organisation"
        description="Pick the one to open. You can switch any time from the top of the sidebar."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {organisations.map((org) => (
              <Button
                key={org.id}
                variant="secondary"
                loading={setActive.isPending && setActive.variables === org.id}
                onClick={() =>
                  setActive.mutate(org.id, {
                    onError: (error) => toast.error(friendlyAuthError(error)),
                  })
                }
              >
                <Avatar
                  name={org.name}
                  src={org.logo}
                  shape="square"
                  size="sm"
                />
                {org.name}
              </Button>
            ))}
          </div>
        }
      />
    </AppPage>
  );
}

/**
 * Organisation settings (PRD 90): the active organisation's name, plan and
 * team in the header, then its tabs, each its own address.
 */
export default function OrganisationLayout() {
  const search = organisationSearch.parse(useSearch({ strict: false }));
  const context = useRouteContext({ strict: false }) as {
    organisationSwitch?: SwitchFailure | null;
  };
  const session = useQuery(sessionOptions);
  const organisations = useQuery(organisationsOptions);
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const current = tabOf(pathname);
  const user = session.data?.user;
  const activeId = session.data?.session.activeOrganizationId ?? null;
  const listed = organisations.data?.find((org) => org.id === activeId);
  const detail = useQuery(organisationOptions(listed?.id));
  const billing = useQuery({
    ...billingOptions(listed?.id ?? ""),
    retry: false,
  });
  if (organisations.error)
    return (
      <AppPage title="Organisation">
        <QueryError
          error={organisations.error}
          retry={() => void organisations.refetch()}
        />
      </AppPage>
    );
  if (!user || !organisations.data) return <SettingsSkeleton />;
  if (search.organisationId) {
    const wanted = organisations.data.find(
      (org) => org.id === search.organisationId,
    );
    // You're in it, so the switch itself failed: say why, offer a retry.
    if (wanted)
      return (
        <SwitchFailed
          name={wanted.name}
          message={
            context.organisationSwitch?.organisationId === wanted.id
              ? context.organisationSwitch.message
              : "Something went wrong switching organisation."
          }
        />
      );
    return <NotInOrganisation hasOwn={organisations.data.length > 0} />;
  }
  if (organisations.data.length === 0) return <NoOrganisation />;
  if (!listed) return <PickOrganisation organisations={organisations.data} />;

  const organisation = detail.data;
  const role = organisation?.members.find(
    (member) => member.userId === user.id,
  )?.role;
  const readOnly = isReadOnly(user.role);
  const canManage = managesOrganization(role) && !readOnly;
  const plan = planBadge(billing.data);
  const members = organisation?.members.length;
  const name = organisation?.name ?? listed.name;
  return (
    <AppPage
      leading={
        <Avatar
          name={name}
          src={organisation?.logo ?? listed.logo}
          shape="square"
          size="xl"
        />
      }
      title={name}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {plan && <Badge variant={plan.variant}>{plan.label}</Badge>}
          {members !== undefined && (
            <span>{members === 1 ? "1 member" : `${members} members`}</span>
          )}
        </span>
      }
      actions={
        canManage && current !== "members" ? (
          <Button asChild variant="secondary">
            <Link to="/organisation/members" hash="invite">
              <UserPlus /> Invite people
            </Link>
          </Button>
        ) : null
      }
    >
      {(readOnly || isSampleData(listed.id)) && (
        <Alert tone="neutral">
          {readOnly &&
            "This is a read-only account: look at anything, but changes won't save. "}
          {isSampleData(listed.id) && sampleDataCopy.organization}
        </Alert>
      )}
      <div className="grid gap-5">
        <TabNav tabs={visibleTabs(role, current)} current={current} />
        {detail.error ? (
          <QueryError
            error={detail.error}
            retry={() => void detail.refetch()}
          />
        ) : !organisation ? (
          <div className="grid gap-4" role="status" aria-label="Loading">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          // Keyed by organisation, so a switch starts every tab afresh:
          // nothing typed for one organisation is saved to another.
          <OrganisationProvider
            key={organisation.id}
            value={{
              organisation,
              userId: user.id,
              role,
              canManage,
              isOwner: role === "owner",
              readOnly,
              billing: billing.data,
            }}
          >
            <Outlet />
          </OrganisationProvider>
        )}
      </div>
    </AppPage>
  );
}
