import { entersAdmin } from "@repo/contracts";
import {
  Avatar,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  Kbd,
  toast,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Building2,
  CircleUser,
  CreditCard,
  Gift,
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Plus,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import { useEffect } from "react";
import { useUiStore } from "../../stores/ui-store";
import { friendlyAuthError } from "../auth/errors";
import { useSetActiveOrganisation, useSignOut } from "../auth/hooks";
import { organisationsOptions, sessionOptions } from "../auth/queries";

/** ⌘K / Ctrl+K anywhere in the app: go somewhere, switch, or act. */
export function CommandMenu() {
  const open = useUiStore((state) => state.commandOpen);
  const setOpen = useUiStore((state) => state.setCommandOpen);
  const setTheme = useUiStore((state) => state.setTheme);
  const setCreateOrganisationOpen = useUiStore(
    (state) => state.setCreateOrganisationOpen,
  );
  const navigate = useNavigate();
  const session = useQuery(sessionOptions);
  const organisations = useQuery({ ...organisationsOptions, enabled: open });
  const setActive = useSetActiveOrganisation();
  const signOut = useSignOut();
  const activeId = session.data?.session.activeOrganizationId;
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen(!useUiStore.getState().commandOpen);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);
  function run(action: () => unknown) {
    setOpen(false);
    void action();
  }
  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search pages, organisations and actions…" />
      <CommandList>
        <CommandEmpty>Nothing matches that.</CommandEmpty>
        <CommandGroup heading="Go to">
          <CommandItem
            onSelect={() => run(() => navigate({ to: "/dashboard" }))}
          >
            <LayoutDashboard />
            Dashboard
          </CommandItem>
          <CommandItem
            keywords={["settings", "logo", "name"]}
            onSelect={() => run(() => navigate({ to: "/organisation" }))}
          >
            <Building2 />
            Organisation settings
          </CommandItem>
          <CommandItem
            onSelect={() =>
              run(() => navigate({ to: "/organisation/members" }))
            }
          >
            <Users />
            Team and members
          </CommandItem>
          {activeId && (
            <CommandItem
              onSelect={() =>
                run(() => navigate({ to: "/organisation/billing" }))
              }
            >
              <CreditCard />
              Billing and plans
            </CommandItem>
          )}
          <CommandItem onSelect={() => run(() => navigate({ to: "/account" }))}>
            <CircleUser />
            Account settings
          </CommandItem>
          <CommandItem
            keywords={["2fa", "passkey", "password", "two-factor"]}
            onSelect={() =>
              run(() =>
                navigate({ to: "/account", search: { tab: "security" } }),
              )
            }
          >
            <ShieldCheck />
            Security
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => navigate({ to: "/affiliates" }))}
          >
            <Gift />
            Refer and earn
          </CommandItem>
          <CommandItem
            onSelect={() =>
              run(() => navigate({ to: "/$", params: { _splat: "changelog" } }))
            }
          >
            <Sparkles />
            What's new
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => navigate({ to: "/design-system" }))}
          >
            <Palette />
            Design system
          </CommandItem>
          {entersAdmin(session.data?.user.role) && (
            <CommandItem onSelect={() => run(() => navigate({ to: "/admin" }))}>
              <Shield />
              Admin panel
            </CommandItem>
          )}
        </CommandGroup>
        {(organisations.data?.length ?? 0) > 1 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Switch organisation">
              {organisations.data
                ?.filter((org) => org.id !== activeId)
                .map((org) => (
                  <CommandItem
                    key={org.id}
                    value={`switch ${org.name} ${org.slug}`}
                    onSelect={() =>
                      run(() =>
                        setActive
                          .mutateAsync(org.id)
                          .catch((error) =>
                            toast.error(friendlyAuthError(error)),
                          ),
                      )
                    }
                  >
                    <Avatar
                      name={org.name}
                      src={org.logo}
                      shape="square"
                      size="xs"
                    />
                    {org.name}
                  </CommandItem>
                ))}
            </CommandGroup>
          </>
        )}
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem
            onSelect={() =>
              run(() =>
                navigate({ to: "/organisation/members", hash: "invite" }),
              )
            }
          >
            <Plus />
            Invite people
          </CommandItem>
          <CommandItem
            value="organisation create new"
            onSelect={() => run(() => setCreateOrganisationOpen(true))}
          >
            <Building2 />
            Create organisation
          </CommandItem>
          <CommandItem
            value="theme light"
            onSelect={() => run(() => setTheme("light"))}
          >
            <Sun />
            Light theme
          </CommandItem>
          <CommandItem
            value="theme dark"
            onSelect={() => run(() => setTheme("dark"))}
          >
            <Moon />
            Dark theme
          </CommandItem>
          <CommandItem
            value="theme system"
            onSelect={() => run(() => setTheme("system"))}
          >
            <Monitor />
            System theme
          </CommandItem>
          <CommandItem onSelect={() => run(() => signOut.mutate())}>
            <LogOut />
            Sign out
          </CommandItem>
        </CommandGroup>
      </CommandList>
      <div className="flex items-center gap-3 border-(--fr-menu-separator) border-t px-4 py-2 text-(--fr-text-muted) text-[11px]">
        <span className="flex items-center gap-1">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> to move
        </span>
        <span className="flex items-center gap-1">
          <Kbd>↵</Kbd> to open
        </span>
        <span className="ml-auto flex items-center gap-1">
          <Kbd>esc</Kbd> to close
        </span>
      </div>
    </CommandDialog>
  );
}
