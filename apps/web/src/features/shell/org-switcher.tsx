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
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, ChevronsUpDown, Plus, Settings, UserPlus } from "lucide-react";
import { useState } from "react";
import { useSetActiveOrganisation } from "../auth/hooks";
import { organisationsOptions, sessionOptions } from "../auth/queries";
import { billingOptions } from "../billing/queries";
import { CreateOrganisationDialog } from "../organisations/create";

export type OrgOption = {
  id: string;
  name: string;
  slug: string;
  logo?: string | null;
};

/**
 * The organisation switcher as a view: the current organisation and its plan
 * on the trigger, every other one a click away, and creating one at the end.
 */
export function OrgSwitcherMenu({
  organisations,
  activeId,
  plan,
  onSelect,
  onCreate,
  onSettings,
  onInvite,
  className,
}: {
  organisations: OrgOption[];
  activeId: string | null;
  plan?: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onSettings: () => void;
  onInvite: () => void;
  className?: string;
}) {
  const active = organisations.find((org) => org.id === activeId);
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
  const setActive = useSetActiveOrganisation();
  const [creating, setCreating] = useState(false);
  if (organisations.isPending)
    return (
      <div className="flex h-11 items-center gap-2.5 px-2">
        <Skeleton className="size-7 rounded-[6px]" />
        <div className="grid flex-1 gap-1.5">
          <Skeleton className="h-2.5 w-24" />
          <Skeleton className="h-2 w-16" />
        </div>
      </div>
    );
  const summary = billing.data;
  const plan = summary?.enabled
    ? `${summary.plan.charAt(0).toUpperCase()}${summary.plan.slice(1)} plan`
    : null;
  return (
    <>
      <OrgSwitcherMenu
        className={className}
        organisations={organisations.data ?? []}
        activeId={activeId}
        plan={plan}
        onSelect={(id) => setActive.mutate(id)}
        onCreate={() => setCreating(true)}
        onSettings={() =>
          navigate({
            to: "/organisations",
            search: { organisationId: activeId ?? undefined },
          })
        }
        onInvite={() =>
          navigate({
            to: "/organisations",
            search: { organisationId: activeId ?? undefined },
            hash: "invite",
          })
        }
      />
      <CreateOrganisationDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={async (created) => {
          await setActive.mutateAsync(created.id);
          await navigate({ to: "/dashboard" });
        }}
      />
    </>
  );
}
