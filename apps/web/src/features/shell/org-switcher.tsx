import {
  Avatar,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Skeleton,
  toast,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, ChevronsUpDown, Plus, Settings, UserPlus } from "lucide-react";
import { useUiStore } from "../../stores/ui-store";
import { friendlyAuthError } from "../auth/errors";
import { useSetActiveOrganisation } from "../auth/hooks";
import { organisationsOptions, sessionOptions } from "../auth/queries";
import { billingOptions } from "../billing/queries";
import { CreateOrganisationDialog } from "../organisations/create";
import { roleLabel } from "../organisations/invitations";
import {
  useIncomingInvitations,
  useInvitationActions,
} from "../organisations/queries";

export type OrgOption = {
  id: string;
  name: string;
  slug: string;
  logo?: string | null;
};
/** An invitation to another organisation, shown with Join and Decline. */
export type OrgInvitation = {
  id: string;
  organizationName: string;
  role: string;
};

/**
 * The organisation switcher as a view: the current organisation and its plan
 * on the trigger, every other one a click away, invitations to join others,
 * and creating one at the end.
 */
export function OrgSwitcherMenu({
  organisations,
  activeId,
  plan,
  invitations = [],
  onSelect,
  onCreate,
  onSettings,
  onInvite,
  onJoin,
  onDecline,
  className,
}: {
  organisations: OrgOption[];
  activeId: string | null;
  plan?: string | null;
  invitations?: OrgInvitation[];
  onSelect: (id: string) => void;
  onCreate: () => void;
  onSettings: () => void;
  onInvite: () => void;
  onJoin?: (invitation: OrgInvitation) => void;
  onDecline?: (invitation: OrgInvitation) => void;
  className?: string;
}) {
  const active = organisations.find((org) => org.id === activeId);
  const waiting = invitations.length;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "group flex h-11 w-full min-w-0 items-center gap-2.5 rounded-[10px] px-2 text-left outline-none transition-colors hover:bg-button focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-button",
          className,
        )}
      >
        {active ? (
          <Avatar
            name={active.name}
            src={active.logo}
            shape="square"
            size="md"
          />
        ) : (
          <span className="flex size-7 items-center justify-center rounded-[6px] border border-(--fr-card-border) border-dashed text-(--fr-text-muted)">
            <Plus className="size-3" />
          </span>
        )}
        <span className="grid min-w-0 flex-1 leading-[1.25]">
          <span className="truncate font-[550] text-[13px] text-foreground">
            {active?.name ?? "Choose an organisation"}
          </span>
          <span className="truncate text-(--fr-text-muted) text-[11px]">
            {active
              ? (plan ?? `${window.location.host}/${active.slug}`)
              : "No organisation selected"}
          </span>
        </span>
        {waiting > 0 && (
          <span className="flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-tint px-1 font-[550] text-[10px] text-white tabular-nums">
            {waiting}
            <span className="sr-only">
              {waiting === 1 ? " invitation" : " invitations"}
            </span>
          </span>
        )}
        <ChevronsUpDown className="size-3.5 shrink-0 text-(--fr-text-muted) group-hover:text-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-(--radix-dropdown-menu-trigger-width) min-w-60"
      >
        <DropdownMenuLabel>Organisations</DropdownMenuLabel>
        {organisations.map((org) => (
          <DropdownMenuItem
            key={org.id}
            onSelect={() => org.id !== activeId && onSelect(org.id)}
            className="h-9"
          >
            <Avatar name={org.name} src={org.logo} shape="square" size="sm" />
            <span className="min-w-0 flex-1 truncate">{org.name}</span>
            {org.id === activeId && <Check className="text-tint" />}
          </DropdownMenuItem>
        ))}
        {organisations.length === 0 && (
          <p className="px-2.5 pb-2 text-(--fr-text-muted)">
            You're not in an organisation yet.
          </p>
        )}
        {waiting > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>
              {waiting === 1 ? "Invitation" : `Invitations (${waiting})`}
            </DropdownMenuLabel>
            {invitations.map((invitation) => (
              <div
                key={invitation.id}
                className="grid gap-1 px-1 pb-1.5"
                data-testid="switcher-invitation"
              >
                <div className="flex min-w-0 items-center gap-2.5 px-1.5 pt-0.5">
                  <Avatar
                    name={invitation.organizationName}
                    shape="square"
                    size="sm"
                  />
                  <span className="grid min-w-0 flex-1 leading-[1.25]">
                    <span className="truncate text-foreground">
                      {invitation.organizationName}
                    </span>
                    <span className="truncate text-(--fr-text-muted) text-[11px]">
                      Invited as {roleLabel(invitation.role).toLowerCase()}
                    </span>
                  </span>
                </div>
                <div className="flex gap-1 pl-8.5">
                  <DropdownMenuItem
                    className="h-7 flex-1 justify-center bg-tint font-[550] text-white focus:bg-tint/90 focus:text-white data-highlighted:bg-tint/90 data-highlighted:text-white"
                    aria-label={`Join ${invitation.organizationName}`}
                    onSelect={() => onJoin?.(invitation)}
                  >
                    Join
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="h-7 flex-1 justify-center"
                    aria-label={`Decline the invitation to ${invitation.organizationName}`}
                    onSelect={() => onDecline?.(invitation)}
                  >
                    Decline
                  </DropdownMenuItem>
                </div>
              </div>
            ))}
          </>
        )}
        <DropdownMenuSeparator />
        {active && (
          <>
            <DropdownMenuItem onSelect={onInvite}>
              <UserPlus />
              Invite people
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onSettings}>
              <Settings />
              Organisation settings
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={onCreate}>
          <Plus />
          Create organisation
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function OrgSwitcher({ className }: { className?: string }) {
  const navigate = useNavigate();
  const session = useQuery(sessionOptions);
  const organisations = useQuery(organisationsOptions);
  const activeId = session.data?.session.activeOrganizationId ?? null;
  const billing = useQuery({ ...billingOptions(activeId ?? ""), retry: false });
  const invitations = useIncomingInvitations();
  const { join, decline } = useInvitationActions();
  const setActive = useSetActiveOrganisation();
  // Opened from here, the command menu and the empty organisation page.
  const creating = useUiStore((state) => state.createOrganisationOpen);
  const setCreating = useUiStore((state) => state.setCreateOrganisationOpen);
  const open = invitations.data ?? [];
  const summary = billing.data;
  const plan = summary?.enabled
    ? `${summary.plan.charAt(0).toUpperCase()}${summary.plan.slice(1)} plan`
    : null;
  const byId = (invitation: OrgInvitation) =>
    open.find((each) => each.id === invitation.id);
  return (
    <>
      {organisations.isPending ? (
        <div className="flex h-11 items-center gap-2.5 px-2">
          <Skeleton className="size-7 rounded-[6px]" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-2.5 w-24" />
            <Skeleton className="h-2 w-16" />
          </div>
        </div>
      ) : (
        <OrgSwitcherMenu
          className={className}
          organisations={organisations.data ?? []}
          activeId={activeId}
          plan={plan}
          invitations={open}
          onSelect={(id) =>
            setActive.mutate(id, {
              onError: (error) => toast.error(friendlyAuthError(error)),
            })
          }
          onCreate={() => setCreating(true)}
          onSettings={() => navigate({ to: "/organisation" })}
          onInvite={() =>
            navigate({ to: "/organisation/members", hash: "invite" })
          }
          onJoin={(invitation) => {
            const found = byId(invitation);
            if (found) join.mutate(found);
          }}
          onDecline={(invitation) => {
            const found = byId(invitation);
            if (found) decline.mutate(found);
          }}
        />
      )}
      <CreateOrganisationDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={async (created) => {
          await setActive.mutateAsync(created.id);
          toast.success(`${created.name} is ready. Invite your team next.`);
          // A new organisation's next step is its team.
          await navigate({ to: "/organisation/members", hash: "invite" });
        }}
      />
    </>
  );
}
