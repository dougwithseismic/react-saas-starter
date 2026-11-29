import { type AdminOverview, isReadOnly, opensAdmin } from "@repo/contracts";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  PanelRow,
  PanelSection,
  SidePanel,
  TopBar,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  Outlet,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Bot,
  Building2,
  ChartLine,
  ChevronDown,
  ClipboardList,
  CreditCard,
  FileText,
  FlaskConical,
  Globe,
  Handshake,
  Images,
  Inbox,
  LayoutGrid,
  ListChecks,
  MessageCircleQuestion,
  ScrollText,
  Users,
  Webhook,
} from "lucide-react";
import { useEffect } from "react";
import { Loading } from "../../components/query-state";
import { useUiStore } from "../../stores/ui-store";
import { sessionOptions } from "../auth/queries";
import { overviewOptions } from "./queries";

export const adminSections = [
  { to: "/admin", label: "Overview", icon: LayoutGrid, count: null },
  { to: "/admin/setup", label: "Setup", icon: ListChecks, count: null },
  { to: "/admin/users", label: "Users", icon: Users, count: "users" },
  {
    to: "/admin/organisations",
    label: "Organisations",
    icon: Building2,
    count: "organisations",
  },
  {
    to: "/admin/subscriptions",
    label: "Subscriptions",
    icon: CreditCard,
    count: "activeSubscriptions",
  },
  { to: "/admin/pages", label: "Pages", icon: FileText, count: "pages" },
  // Media library (PRD 75)
  { to: "/admin/media", label: "Media", icon: Images, count: null },
  { to: "/admin/site", label: "Site settings", icon: Globe, count: null },
  // Admin alerts (PRD 48)
  { to: "/admin/alerts", label: "Alerts", icon: Bell, count: null },
  // Outbound webhooks (PRD 67)
  {
    to: "/admin/integrations",
    label: "Integrations",
    icon: Webhook,
    count: null,
  },
  // Answers library (PRD 34)
  {
    to: "/admin/answers",
    label: "Answers",
    icon: MessageCircleQuestion,
    count: null,
  },
  { to: "/admin/analytics", label: "Analytics", icon: ChartLine, count: null },
  { to: "/admin/audience", label: "Audience", icon: Inbox, count: null },
  { to: "/admin/forms", label: "Forms", icon: ClipboardList, count: null },
  {
    to: "/admin/experiments",
    label: "Experiments",
    icon: FlaskConical,
    count: null,
  },
  {
    to: "/admin/affiliates",
    label: "Affiliates",
    icon: Handshake,
    count: "affiliates",
  },
  { to: "/admin/docs", label: "Docs", icon: BookOpen, count: null },
  // Only shown while proposals wait for a decision.
  {
    to: "/admin/agents",
    label: "Agents",
    icon: Bot,
    count: "pendingProposals",
  },
  { to: "/admin/audit", label: "Audit", icon: ScrollText, count: null },
] as const satisfies readonly {
  to: string;
  label: string;
  icon: unknown;
  count: keyof AdminOverview | null;
}[];

function currentSection(pathname: string) {
  return (
    [...adminSections]
      .reverse()
      .find(
        (section) =>
          pathname === section.to || pathname.startsWith(`${section.to}/`),
      ) ?? adminSections[0]
  );
}

// Framer's mode menu (Canvas, CMS, …), here switching admin sections.
function ModeMenu({ label }: { label: string }) {
  const navigate = useNavigate();
  const ui = useUiStore();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className="gap-1 px-2">
          {label}
          <ChevronDown className="size-2! text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-55">
        {adminSections.map((section, index) => (
          <DropdownMenuItem
            key={section.to}
            onSelect={() => void navigate({ to: section.to })}
          >
            {section.label}
            {index < 9 && (
              <DropdownMenuShortcut>⌥{index + 1}</DropdownMenuShortcut>
            )}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Theme</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={ui.theme}
              onValueChange={(value) =>
                ui.setTheme(value as "system" | "light" | "dark")
              }
            >
              <DropdownMenuRadioItem value="system">
                System
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void navigate({ to: "/account" })}>
          Back to the app
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AdminRefusal() {
  return (
    <main
      id="main-content"
      className="grid h-dvh place-content-center gap-2.5 bg-panel text-center"
    >
      <h1 className="font-[550] text-[16px]">Admins only</h1>
      <p className="text-muted-foreground">
        Your account can't open the admin panel.
      </p>
      <Link to="/account" className="mx-auto">
        Back to your account
      </Link>
    </main>
  );
}

// The admin and viewer roles decide who sees this; the server checks it on
// every call and refuses a viewer's changes.
export function AdminGate({ children }: { children: React.ReactNode }) {
  const session = useQuery(sessionOptions);
  if (session.isPending) return <Loading />;
  if (!opensAdmin(session.data?.user.role)) return <AdminRefusal />;
  return children;
}

/** Starts the demo tour (PRD 56), or picks it up where it was left. */
function TourLink() {
  const touring = useRouterState({
    select: (state) =>
      "tour" in state.location.search && !!state.location.search.tour,
  });
  const resume = useUiStore((state) => state.tourResume);
  if (touring) return null;
  return (
    <Link
      to="."
      search={(prev) => ({ ...prev, tour: resume ?? "edit" })}
      className="font-[550] text-tint underline-offset-4 hover:underline"
    >
      {resume ? "Resume the tour" : "Take the tour"}
    </Link>
  );
}

export function AdminShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const overview = useQuery(overviewOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const section = currentSection(pathname);

  // ⌥1–9 switch to the first nine sections, as ⌥1–5 switch modes in Framer.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!event.altKey || event.metaKey || event.ctrlKey) return;
      const index = Number(event.code.replace("Digit", "")) - 1;
      const target = adminSections[index];
      if (!target) return;
      event.preventDefault();
      void navigate({ to: target.to });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  return (
    <div className="flex h-dvh flex-col bg-panel text-foreground">
      <TopBar
        start={<ModeMenu label={section.label} />}
        center={
          <span className="flex items-center gap-2 truncate">
            <span className="truncate">React SaaS Starter</span>
            <Badge
              variant="label"
              className="h-4.5 rounded-sm bg-button px-1.25 text-muted-foreground"
            >
              {readOnly ? "Read-only" : "Admin"}
            </Badge>
          </span>
        }
        end={
          <Button asChild variant="secondary">
            <Link to="/account">Open app</Link>
          </Button>
        }
      />
      {readOnly && (
        <p
          role="status"
          className="border-b px-3 py-1.5 text-center text-muted-foreground"
        >
          This is a read-only account: look at anything, but changes won't save.{" "}
          <TourLink />
        </p>
      )}
      <div className="flex min-h-0 flex-1">
        <SidePanel className="pt-2.5 max-[809px]:hidden" aria-label="Admin">
          <PanelSection
            title="Manage"
            className="[&>div:first-child]:border-t-0"
          >
            <nav aria-label="Admin sections" className="grid">
              {adminSections.map((item) => {
                const Icon = item.icon;
                const value = item.count ? overview.data?.[item.count] : null;
                const waiting = item.count === "pendingProposals";
                const count = waiting && !value ? null : value;
                return (
                  <PanelRow
                    key={item.to}
                    asChild
                    active={item.to === section.to}
                    icon={<Icon />}
                    label={item.label}
                    trailing={
                      count != null ? (
                        <Badge
                          variant={waiting ? "warning" : "count"}
                          className={
                            waiting ? undefined : "text-muted-foreground"
                          }
                        >
                          {count}
                        </Badge>
                      ) : undefined
                    }
                  >
                    <Link
                      to={item.to}
                      aria-current={item.to === section.to ? "page" : undefined}
                    />
                  </PanelRow>
                );
              })}
            </nav>
          </PanelSection>
          <PanelSection title="Account">
            <PanelRow asChild icon={<ArrowLeft />} label="Back to the app">
              <Link to="/account" />
            </PanelRow>
          </PanelSection>
        </SidePanel>
        <main id="main-content" className="flex min-w-0 flex-1 flex-col">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
