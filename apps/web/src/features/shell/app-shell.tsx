import { entersAdmin, plans } from "@repo/contracts";
import { Button, cn, Kbd } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  createLink,
  Link,
  Outlet,
  useRouterState,
} from "@tanstack/react-router";
import {
  CircleUser,
  CreditCard,
  Gift,
  LayoutDashboard,
  LifeBuoy,
  type LucideIcon,
  Map as MapIcon,
  Menu,
  Search,
  Shield,
  Sparkles,
  Users,
  X,
  Zap,
} from "lucide-react";
import { type ComponentProps, type ReactNode, useEffect } from "react";
import { openLayer } from "../../lib/layers";
import { useUiStore } from "../../stores/ui-store";
import { sessionOptions } from "../auth/queries";
import { PaymentBanner } from "../billing/banner";
import { billingOptions } from "../billing/queries";
import { useChangelogNews } from "../changelog/queries";
import { isMac } from "../editor/shortcuts";
import { NpsPrompt } from "../health/nps-prompt";
import { NotificationBell } from "../notifications/bell";
import { useNotificationsStream } from "../notifications/queries";
import { useAppChat } from "../support/queries";
import { CommandMenu } from "./command-menu";
import { OrgSwitcher } from "./org-switcher";
import { UserMenu } from "./user-menu";

function NavAnchor({
  icon: Icon,
  children,
  trailing,
  ...props
}: ComponentProps<"a"> & { icon: LucideIcon; trailing?: ReactNode }) {
  // The drawer closes itself when the path changes (see AppShell).
  return (
    <a
      {...props}
      className="group flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-muted-foreground no-underline outline-none transition-colors hover:bg-button hover:text-foreground hover:no-underline focus-visible:ring-2 focus-visible:ring-ring data-[status=active]:bg-(--fr-panel-item-active) data-[status=active]:font-[550] data-[status=active]:text-foreground"
    >
      <Icon className="size-3.5 shrink-0 text-(--fr-text-muted) group-hover:text-foreground group-data-[status=active]:text-tint" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </a>
  );
}
// A router link (typed routes, active state) drawn as a sidebar item.
const NavItem = createLink(NavAnchor);

function NavHeading({ children }: { children: ReactNode }) {
  return (
    <p className="px-2.5 pt-4 pb-1 font-[550] text-(--fr-text-muted) text-[11px]">
      {children}
    </p>
  );
}

/** A nudge to upgrade for owners on the free plan, with the trial up front. */
function UpgradeCard({ organisationId }: { organisationId: string }) {
  const summary = useQuery({ ...billingOptions(organisationId), retry: false });
  const data = summary.data;
  if (!data?.enabled || data.plan !== "free" || !data.canManage) return null;
  const next = plans.pro;
  return (
    <div className="relative mx-0.5 mb-1 overflow-hidden rounded-xl border border-(--fr-card-border) bg-card p-3 shadow-card">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-10 -right-10 size-28 rounded-full bg-tint/15 blur-2xl"
      />
      <p className="flex items-center gap-1.5 font-[550] text-foreground">
        <Zap className="size-3.5 fill-tint text-tint" />
        Upgrade to {next?.name ?? "Pro"}
      </p>
      <p className="mt-1 text-[11px] text-muted-foreground leading-[1.5]">
        {data.trialAvailable && next?.trialDays
          ? `Try every ${next.name} feature free for ${next.trialDays} days. Cancel any time.`
          : "More members, more projects and priority support."}
      </p>
      <Button asChild size="sm" block className="mt-2.5">
        <Link to="/organisation/billing">
          {data.trialAvailable ? "Start free trial" : "See plans"}
        </Link>
      </Button>
    </div>
  );
}

/**
 * The signed-in app: organisation switcher on top, navigation, an upgrade
 * nudge and the user menu at the bottom. On small screens the sidebar is a
 * drawer behind the menu button.
 */
export function AppShell() {
  const session = useQuery(sessionOptions);
  const open = useUiStore((state) => state.navigationOpen);
  const toggle = useUiStore((state) => state.toggleNavigation);
  const close = useUiStore((state) => state.closeNavigation);
  const openCommand = useUiStore((state) => state.setCommandOpen);
  const news = useChangelogNews();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const activeId = session.data?.session.activeOrganizationId ?? null;
  const role = session.data?.user.role;
  // Billing is for owners and admins: hidden once billing says you're neither.
  const billing = useQuery({ ...billingOptions(activeId ?? ""), retry: false });
  const managesBilling = billing.data?.canManage ?? true;
  // Support (PRD 140, part B1) is there while Chat in the app is on.
  const appChat = useAppChat(session.data?.user.id);
  // Live notification updates over SSE (PRD 168, Part A).
  useNotificationsStream(session.data?.user.id);
  // Close the drawer when the page changes (back button included).
  // biome-ignore lint/correctness/useExhaustiveDependencies: on navigation
  useEffect(() => close(), [pathname, close]);
  // Escape closes it, unless something opened over it takes the Escape.
  useEffect(
    () => (open ? openLayer({ name: "navigation", close }) : undefined),
    [open, close],
  );
  const mac = isMac();
  return (
    <div className="min-h-dvh bg-canvas lg:grid lg:grid-cols-[260px_minmax(0,1fr)]">
      {open && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={close}
          className="fixed inset-0 z-30 bg-black/40 animate-in-fade lg:hidden"
        />
      )}
      <aside
        aria-label="Sidebar"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[min(290px,86vw)] flex-col border-border border-r bg-panel transition-transform duration-(--duration-base) ease-(--ease-out) lg:sticky lg:top-0 lg:z-auto lg:h-dvh lg:w-auto lg:translate-x-0",
          open ? "translate-x-0 shadow-popover" : "-translate-x-full",
        )}
      >
        <div className="flex items-center gap-1 p-2">
          <OrgSwitcher className="flex-1" />
          <NotificationBell className="hidden lg:inline-flex" />
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="Close navigation"
            onClick={close}
          >
            <X />
          </Button>
        </div>
        <div className="px-2">
          <button
            type="button"
            onClick={() => openCommand(true)}
            className="flex h-8 w-full items-center gap-2 rounded-lg border border-(--fr-card-border) bg-(--fr-input) px-2.5 text-(--fr-text-muted) outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Search className="size-3.5" />
            <span className="flex-1 text-left">Search or jump to…</span>
            <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>
            <Kbd className="-ml-1">K</Kbd>
          </button>
        </div>
        <nav
          aria-label="Main navigation"
          className="grid gap-px overflow-y-auto px-2 pt-2"
        >
          <NavItem icon={LayoutDashboard} to="/dashboard">
            Dashboard
          </NavItem>
          <NavItem
            icon={Users}
            to="/organisation/members"
            activeOptions={{ includeSearch: false }}
          >
            Team
          </NavItem>
          {activeId && managesBilling && (
            <NavItem
              icon={CreditCard}
              to="/organisation/billing"
              activeOptions={{ includeSearch: false }}
            >
              Billing
            </NavItem>
          )}
          <NavHeading>You</NavHeading>
          <NavItem
            icon={CircleUser}
            to="/account"
            activeOptions={{ exact: true, includeSearch: false }}
          >
            Account
          </NavItem>
          {appChat && (
            <NavItem
              icon={LifeBuoy}
              to="/account/support"
              activeOptions={{ includeSearch: false }}
            >
              Support
            </NavItem>
          )}
          <NavItem icon={Gift} to="/affiliates">
            Refer and earn
          </NavItem>
          {entersAdmin(role) && (
            <NavItem icon={Shield} to="/admin">
              Admin
            </NavItem>
          )}
          <NavItem icon={MapIcon} to="/roadmap">
            Roadmap
          </NavItem>
          <NavItem
            icon={Sparkles}
            to="/$"
            params={{ _splat: "changelog" }}
            trailing={
              news ? (
                <span className="size-1.5 rounded-full bg-tint">
                  <span className="sr-only">(new)</span>
                </span>
              ) : null
            }
          >
            What's new
          </NavItem>
        </nav>
        <div className="mt-auto grid gap-1 p-2">
          {activeId && <UpgradeCard organisationId={activeId} />}
          <UserMenu />
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-border border-b bg-panel/85 px-3 backdrop-blur lg:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open navigation"
            aria-expanded={open}
            onClick={toggle}
          >
            <Menu className="size-4!" />
          </Button>
          <span className="font-[550] text-[13px] text-foreground">
            WithSeismic Starter
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto"
            aria-label="Search"
            onClick={() => openCommand(true)}
          >
            <Search className="size-4!" />
          </Button>
          <NotificationBell />
        </header>
        <PaymentBanner />
        <Outlet />
      </div>
      <CommandMenu />
      <NpsPrompt
        userId={session.data?.user.id}
        role={role}
        organizationId={activeId}
      />
    </div>
  );
}

/** The frame of a page in the app: title, description, actions, content. */
export function AppPage({
  title,
  description,
  actions,
  leading,
  children,
  width = "default",
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Before the title, such as an organisation's logo. */
  leading?: ReactNode;
  children: ReactNode;
  width?: "narrow" | "default" | "wide";
  className?: string;
}) {
  return (
    <main
      id="main-content"
      className={cn(
        "mx-auto grid w-full content-start gap-6 px-4 pt-8 pb-20 sm:px-8 lg:pt-12",
        { narrow: "max-w-180", default: "max-w-245", wide: "max-w-300" }[width],
        className,
      )}
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {leading}
          <div className="grid min-w-0 gap-1">
            <h1 className="break-words font-[600] text-[22px] text-foreground tracking-[-0.01em]">
              {title}
            </h1>
            {description && (
              <p className="max-w-150 text-[13px] text-muted-foreground leading-[1.55]">
                {description}
              </p>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </main>
  );
}
