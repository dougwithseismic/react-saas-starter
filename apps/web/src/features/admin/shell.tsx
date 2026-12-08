import { isContentEditor, isReadOnly, opensAdmin } from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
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
  Kbd,
  PanelRow,
  SidePanel,
  TopBar,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  type LinkOptions,
  Navigate,
  Outlet,
  useLinkProps,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import {
  AppWindow,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Search,
} from "lucide-react";
import {
  type AnchorHTMLAttributes,
  type ForwardedRef,
  useEffect,
  useState,
} from "react";
import { Loading } from "../../components/query-state";
import { isMac } from "../../lib/platform";
import { useHydrated } from "../../lib/ssr";
import { useUiStore } from "../../stores/ui-store";
import { useLandOnSetting } from "../admin-search/land";
import { sessionOptions } from "../auth/queries";
import { InboxButton } from "../design/annotate/inbox";
import { CommandMenu } from "../shell/command-menu";
import { SiteStatusBar } from "../site-status/admin-bar";
import {
  type AdminSection,
  adminFoot,
  adminGroups,
  adminSections,
  contentEditorSections,
  currentSection,
  siteSettingsPages,
  waitingCounts,
} from "./nav";
import { overviewOptions } from "./queries";
import { useTeamHere } from "./team-here";

// Framer's mode menu (Canvas, CMS, …), here switching admin sections.
function ModeMenu({
  label,
  writer,
  sections,
}: {
  label: string;
  writer: boolean;
  /** The role's sections, in the order ⌥1–9 switch to them. */
  sections: readonly AdminSection[];
}) {
  const navigate = useNavigate();
  const ui = useUiStore();
  const groups = writer
    ? [{ label: null, sections: contentEditorSections }]
    : adminGroups;
  const foot = writer ? [] : adminFoot;
  const item = (section: AdminSection) => {
    if (section.to === "/admin/site")
      return (
        <DropdownMenuSub key={section.to}>
          <DropdownMenuSubTrigger>{section.label}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {siteSettingsPages.map((page) => (
              <DropdownMenuItem
                key={page.to}
                onSelect={() => void navigate({ to: page.to })}
              >
                {page.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      );
    const index = sections.indexOf(section);
    return (
      <DropdownMenuItem
        key={section.to}
        onSelect={() => void navigate({ to: section.to })}
      >
        {section.label}
        {index < 9 && <DropdownMenuShortcut>⌥{index + 1}</DropdownMenuShortcut>}
      </DropdownMenuItem>
    );
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className="gap-1 px-2">
          {label}
          <ChevronDown className="size-2! text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-55">
        {groups.map((group) => (
          <DropdownMenuGroup key={group.label ?? "top"}>
            {group.label && <DropdownMenuSeparator />}
            {group.label && (
              <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
            )}
            {group.sections.map(item)}
          </DropdownMenuGroup>
        ))}
        <DropdownMenuSeparator />
        {foot.map(item)}
        {foot.length > 0 && <DropdownMenuSeparator />}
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
// every call and refuses a viewer's changes. A content editor (PRD 83, part
// B) gets in only where `contentEditors` says so: the admin shell, which
// shows them Pages and Media, and the page editor. `search` brings the
// admin's ⌘K and `?find=` to a full-window view outside the shell (an
// editor).
export function AdminGate({
  children,
  contentEditors = false,
  search = false,
}: {
  children: React.ReactNode;
  contentEditors?: boolean;
  search?: boolean;
}) {
  const session = useQuery(sessionOptions);
  if (session.isPending) return <Loading />;
  const role = session.data?.user.role;
  if (!(contentEditors && isContentEditor(role)) && !opensAdmin(role))
    return <AdminRefusal />;
  if (!search) return children;
  return (
    <>
      {children}
      <AdminSearch />
    </>
  );
}

function AdminSearch() {
  useLandOnSetting();
  return <CommandMenu />;
}

/** What a content editor sees in place of a section their role can't use. */
function ContentEditorRefusal() {
  return (
    <div className="grid flex-1 place-content-center gap-2.5 p-6 text-center">
      <h1 className="font-[550] text-[16px]">Not part of your role</h1>
      <p className="max-w-90 text-muted-foreground">
        As a content editor you can change the words and pictures on pages, and
        add pictures to the media library.
      </p>
      <Link to="/admin/pages" className="mx-auto">
        Go to Pages
      </Link>
    </div>
  );
}

/** What a content editor's role allows, said once under the top bar. */
function ContentEditorNote({ canPublish }: { canPublish: boolean }) {
  return (
    <p
      role="status"
      className="border-b px-3 py-1.5 text-center text-muted-foreground"
    >
      You're a content editor: change the words and pictures on pages
      {canPublish
        ? ", and publish them."
        : ". Your changes save as drafts for an admin to publish."}
    </p>
  );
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

/**
 * A section's count, or a warning while something waits (agents'
 * proposals, comments to moderate).
 */
function SectionCount({ section }: { section: AdminSection }) {
  const session = useQuery(sessionOptions);
  // A content editor can't read the overview's counts.
  const overview = useQuery({
    ...overviewOptions,
    enabled: !isContentEditor(session.data?.user.role),
  });
  const value = section.count ? overview.data?.[section.count] : null;
  const waiting = !!section.count && waitingCounts.includes(section.count);
  if (value == null || (waiting && !value)) return null;
  return (
    <Badge
      variant={waiting ? "warning" : "count"}
      className={waiting ? undefined : "text-muted-foreground"}
    >
      {value}
    </Badge>
  );
}

/**
 * A sidebar link that says it's the current page only when the sidebar does.
 * The router's own Link also marks every parent of the open page, so Overview
 * and Site settings would claim to be current on every page under them.
 */
function RowLink({
  to,
  current,
  ref,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: LinkOptions["to"];
  current: boolean;
  ref?: ForwardedRef<Element>;
}) {
  const link = useLinkProps({ to }, ref);
  return (
    <a
      {...link}
      {...rest}
      aria-current={current ? "page" : undefined}
      data-status={undefined}
    />
  );
}

function SectionRow({
  section,
  active,
  ...expand
}: {
  section: AdminSection;
  active: boolean;
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
}) {
  const Icon = section.icon;
  return (
    <PanelRow
      asChild
      active={active}
      icon={<Icon />}
      label={section.label}
      trailing={<SectionCount section={section} />}
      {...expand}
    >
      <RowLink to={section.to} current={active} />
    </PanelRow>
  );
}

/** Site settings, opened into its pages while one of them is showing. */
function SiteSettingsRow({
  section,
  pathname,
  current,
}: {
  section: AdminSection;
  pathname: string;
  current: boolean;
}) {
  const [toggled, setToggled] = useState<boolean | null>(null);
  // Arriving at or leaving site settings resets a manual open or close.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on arrival
  useEffect(() => setToggled(null), [current]);
  const open = toggled ?? current;
  return (
    <>
      <SectionRow
        section={section}
        active={current && !open}
        expandable
        expanded={open}
        onToggle={() => setToggled(!open)}
      />
      {open &&
        siteSettingsPages.map((page) => (
          <PanelRow
            key={page.to}
            asChild
            depth={1}
            active={pathname === page.to}
            label={page.label}
          >
            <RowLink to={page.to} current={pathname === page.to} />
          </PanelRow>
        ))}
    </>
  );
}

/**
 * The admin sidebar: sections in groups that fold away (remembered in this
 * browser), Docs and the way back at the foot. A folded group still shows
 * the section you're in, and a waiting count.
 */
function AdminNav({
  pathname,
  active,
  writer,
}: {
  pathname: string;
  active: AdminSection;
  writer: boolean;
}) {
  // Folds live in this browser, so the server's HTML draws every group open.
  const hydrated = useHydrated();
  const stored = useUiStore((state) => state.adminFolded);
  const folded = hydrated ? stored : [];
  const toggle = useUiStore((state) => state.toggleAdminGroup);
  const row = (section: AdminSection) =>
    section.to === "/admin/site" ? (
      <SiteSettingsRow
        key={section.to}
        section={section}
        pathname={pathname}
        current={active === section}
      />
    ) : (
      <SectionRow
        key={section.to}
        section={section}
        active={active === section}
      />
    );
  // A content editor's two sections, without groups or the foot's Docs.
  if (writer)
    return (
      <>
        <nav aria-label="Admin sections" className="grid pb-2.5">
          {contentEditorSections.map(row)}
        </nav>
        <div className="mt-auto grid border-border border-t py-2.5">
          <PanelRow asChild icon={<ArrowLeft />} label="Back to the app">
            <Link to="/account" />
          </PanelRow>
        </div>
      </>
    );
  return (
    <>
      <nav aria-label="Admin sections" className="grid pb-2.5">
        {adminGroups.map((group) => {
          const sections: readonly AdminSection[] = group.sections;
          if (!group.label)
            return <div key={sections[0]?.to}>{sections.map(row)}</div>;
          const label = group.label;
          const open = !folded.includes(label);
          const id = `admin-group-${label.toLowerCase()}`;
          const shown = open
            ? sections
            : sections.filter((section) => section === active);
          const waiting = open
            ? undefined
            : sections.find(
                (section) =>
                  !!section.count &&
                  waitingCounts.includes(section.count) &&
                  section !== active,
              );
          return (
            <div key={label} className="grid pt-3">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={id}
                onClick={() => toggle(label)}
                className="flex h-7 items-center gap-1.5 rounded-md pr-2.5 pl-1.25 font-[550] text-(--fr-text-muted) text-[11px] outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex-1 text-left">{label}</span>
                {waiting && <SectionCount section={waiting} />}
                <ChevronRight
                  aria-hidden
                  className={cn(
                    "size-2.5 transition-transform duration-(--duration-fast)",
                    open && "rotate-90",
                  )}
                  strokeWidth={2.5}
                />
              </button>
              <div id={id} className="grid">
                {shown.map(row)}
              </div>
            </div>
          );
        })}
      </nav>
      <div className="mt-auto grid border-border border-t py-2.5">
        {adminFoot.map(row)}
        <PanelRow asChild icon={<ArrowLeft />} label="Back to the app">
          <Link to="/account" />
        </PanelRow>
      </div>
    </>
  );
}

/** Opens the command bar (PRD 139); on a phone, just the magnifier. */
function SearchButton() {
  const openCommand = useUiStore((state) => state.setCommandOpen);
  const mac = isMac();
  return (
    <Button
      variant="ghost"
      aria-label="Search"
      aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
      onClick={() => openCommand(true)}
      className="gap-1.5 text-muted-foreground max-sm:w-7.5 max-sm:px-0"
    >
      <Search aria-hidden />
      <span className="max-sm:hidden">Search</span>
      <Kbd className="ml-0.5 max-sm:hidden">{mac ? "⌘K" : "Ctrl K"}</Kbd>
    </Button>
  );
}

export function AdminShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const session = useQuery(sessionOptions);
  const role = session.data?.user.role;
  const readOnly = isReadOnly(role);
  // A content editor (PRD 83, part B) sees Pages and Media only.
  const writer = isContentEditor(role);
  const sections = writer ? contentEditorSections : adminSections;
  const section = currentSection(pathname);
  const allowed = !writer || contentEditorSections.includes(section);
  useLandOnSetting();
  // An admin here counts for the chat bubble's "We're here" (PRD 141, B).
  useTeamHere(role === "admin");

  // ⌥1–9 switch to the first nine sections, as ⌥1–5 switch modes in Framer.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!event.altKey || event.metaKey || event.ctrlKey) return;
      const index = Number(event.code.replace("Digit", "")) - 1;
      const target = sections[index];
      if (!target) return;
      event.preventDefault();
      void navigate({ to: target.to });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, sections]);

  // A content editor's Admin opens on Pages.
  if (writer && pathname.replace(/\/$/, "") === "/admin")
    return <Navigate to="/admin/pages" replace />;

  return (
    <div className="flex h-dvh flex-col bg-panel text-foreground">
      <TopBar
        start={
          <ModeMenu
            label={allowed ? section.label : "Admin"}
            writer={writer}
            sections={sections}
          />
        }
        center={
          <span className="flex items-center gap-2 truncate">
            {/* On a phone the name is cut short, so the badge stays clear
                of the search and inbox buttons beside it. */}
            <span className="truncate max-sm:max-w-21">
              WithSeismic Starter
            </span>
            <Badge
              variant="label"
              className="h-4.5 rounded-sm bg-button px-1.25 text-muted-foreground"
            >
              {readOnly ? "Read-only" : writer ? "Content editor" : "Admin"}
            </Badge>
          </span>
        }
        end={
          <span className="flex items-center gap-1">
            <SearchButton />
            {!writer && <InboxButton />}
            {/* On a phone, an icon: the inbox beside it needs the room. */}
            <Button
              asChild
              variant="secondary"
              className="max-sm:w-7.5 max-sm:px-0"
            >
              <Link to="/account">
                <AppWindow className="sm:hidden" aria-hidden />
                <span className="max-sm:sr-only">Open app</span>
              </Link>
            </Button>
          </span>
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
      {writer && (
        <ContentEditorNote canPublish={!!session.data?.user.canPublish} />
      )}
      {!writer && <SiteStatusBar />}
      <div className="flex min-h-0 flex-1">
        <SidePanel className="pt-2.5 max-[809px]:hidden" aria-label="Admin">
          <AdminNav pathname={pathname} active={section} writer={writer} />
        </SidePanel>
        <main id="main-content" className="flex min-w-0 flex-1 flex-col">
          {allowed ? <Outlet /> : <ContentEditorRefusal />}
        </main>
      </div>
      <CommandMenu />
    </div>
  );
}
