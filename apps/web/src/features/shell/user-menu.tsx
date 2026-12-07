import { entersAdmin, isReadOnly } from "@repo/contracts";
import {
  Avatar,
  Badge,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Identity,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Check,
  ChevronsUpDown,
  CircleUser,
  Command,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  SunMoon,
} from "lucide-react";
import { useUiStore } from "../../stores/ui-store";
import { useSignOut, useSwitchAccount } from "../auth/hooks";
import { deviceSessionsOptions, sessionOptions } from "../auth/queries";
import { useChangelogNews } from "../changelog/queries";

type Theme = "system" | "light" | "dark";
export type MenuUser = {
  name: string;
  email: string;
  image?: string | null;
};
export type MenuAccount = MenuUser & { token: string; current: boolean };
export type UserMenuTarget = "account" | "security" | "admin" | "changelog";

/**
 * Everything about "me" in one place: who's signed in, their settings, the
 * theme, other accounts on this browser, and signing out.
 */
export function UserMenuView({
  user,
  accounts,
  theme,
  isAdmin,
  readOnly,
  news,
  onTheme,
  onNavigate,
  onCommand,
  onSwitch,
  onAddAccount,
  onSignOut,
  side = "top",
  className,
}: {
  user: MenuUser;
  accounts: MenuAccount[];
  theme: Theme;
  isAdmin?: boolean;
  readOnly?: boolean;
  news?: boolean;
  onTheme: (theme: Theme) => void;
  onNavigate: (target: UserMenuTarget) => void;
  onCommand: () => void;
  onSwitch: (token: string) => void;
  onAddAccount: () => void;
  onSignOut: () => void;
  side?: "top" | "bottom";
  className?: string;
}) {
  const others = accounts.filter((account) => !account.current);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "group flex h-11 w-full min-w-0 items-center gap-2.5 rounded-[10px] px-2 text-left outline-none transition-colors hover:bg-button focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-button",
          className,
        )}
      >
        <span className="relative">
          <Avatar name={user.name || user.email} src={user.image} size="md" />
          {news && (
            <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-tint ring-2 ring-panel">
              <span className="sr-only">New updates</span>
            </span>
          )}
        </span>
        <span className="grid min-w-0 flex-1 leading-[1.25]">
          <span className="truncate font-[550] text-foreground">
            {user.name || user.email}
          </span>
          <span className="truncate text-(--fr-text-muted) text-[11px]">
            {user.email}
          </span>
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-(--fr-text-muted) group-hover:text-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={side}
        align="start"
        className="w-(--radix-dropdown-menu-trigger-width) min-w-64"
      >
        <div className="px-2.5 pt-2 pb-2.5">
          <Identity
            name={user.name || user.email}
            detail={user.email}
            src={user.image}
            size="lg"
            trailing={
              readOnly ? <Badge variant="warning">Read-only</Badge> : null
            }
          />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onNavigate("account")}>
          <CircleUser />
          Account settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onNavigate("security")}>
          <ShieldCheck />
          Security
        </DropdownMenuItem>
        {isAdmin && (
          <DropdownMenuItem onSelect={() => onNavigate("admin")}>
            <Shield />
            Admin panel
          </DropdownMenuItem>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <SunMoon />
            Theme
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={theme}
              onValueChange={(value) => onTheme(value as Theme)}
            >
              <DropdownMenuRadioItem value="system">
                <Monitor />
                System
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light">
                <Sun />
                Light
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">
                <Moon />
                Dark
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onSelect={onCommand}>
          <Command />
          Command menu
          <DropdownMenuShortcut>⌘K</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onNavigate("changelog")}>
          <Sparkles />
          What's new
          {news && (
            <Badge variant="tint" className="ml-auto">
              New
            </Badge>
          )}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Switch account</DropdownMenuLabel>
        <DropdownMenuItem className="h-9" disabled>
          <Avatar name={user.name || user.email} src={user.image} size="sm" />
          <span className="min-w-0 flex-1 truncate text-(--fr-menu-text)">
            {user.email}
          </span>
          <Check className="text-tint" />
        </DropdownMenuItem>
        {others.map((account) => (
          <DropdownMenuItem
            key={account.token}
            className="h-9"
            onSelect={() => onSwitch(account.token)}
          >
            <Avatar
              name={account.name || account.email}
              src={account.image}
              size="sm"
            />
            <span className="min-w-0 flex-1 truncate">{account.email}</span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={onAddAccount}>
          <Plus />
          Add another account
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSignOut}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function UserMenu({ className }: { className?: string }) {
  const navigate = useNavigate();
  const session = useQuery(sessionOptions);
  const devices = useQuery(deviceSessionsOptions);
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  const openCommand = useUiStore((state) => state.setCommandOpen);
  const news = useChangelogNews();
  const signOut = useSignOut();
  const switchAccount = useSwitchAccount();
  const user = session.data?.user;
  if (!user) return null;
  const accounts: MenuAccount[] = (devices.data ?? []).map((device) => ({
    token: device.session.token,
    name: device.user.name,
    email: device.user.email,
    image: device.user.image,
    current: device.session.id === session.data?.session.id,
  }));
  return (
    <UserMenuView
      className={className}
      user={user}
      accounts={accounts}
      theme={theme}
      isAdmin={entersAdmin(user.role)}
      readOnly={isReadOnly(user.role)}
      news={news}
      onTheme={setTheme}
      onCommand={() => openCommand(true)}
      onNavigate={(target) => {
        if (target === "admin") void navigate({ to: "/admin" });
        else if (target === "changelog")
          void navigate({ to: "/$", params: { _splat: "changelog" } });
        else
          void navigate({
            to: "/account",
            search: { tab: target === "security" ? "security" : undefined },
          });
      }}
      onSwitch={(token) => switchAccount.mutate(token)}
      onAddAccount={() =>
        void navigate({ to: "/sign-in", search: { add: true } })
      }
      onSignOut={() => signOut.mutate()}
    />
  );
}
