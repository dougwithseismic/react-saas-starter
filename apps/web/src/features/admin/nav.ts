import {
  type AdminOverview,
  moduleForAdminPath,
  platformModules,
  type ResolvedPlatformModules,
} from "@repo/contracts";
import {
  Activity,
  Bell,
  BookA,
  BookOpen,
  Bot,
  Building2,
  CalendarClock,
  CalendarDays,
  ChartLine,
  ClipboardList,
  CodeXml,
  Coins,
  CreditCard,
  FileText,
  Flag,
  FlaskConical,
  Gift,
  Globe,
  GraduationCap,
  Handshake,
  Headset,
  HeartPulse,
  Images,
  Inbox,
  LayoutGrid,
  ListChecks,
  LockKeyhole,
  type LucideIcon,
  Mail,
  Map as MapIcon,
  MessageCircleQuestion,
  MessageSquareText,
  MessagesSquare,
  Newspaper,
  PanelsTopLeft,
  QrCode,
  Radio,
  ScrollText,
  Shapes,
  ShoppingBag,
  Star,
  Users,
  Webhook,
  Workflow,
} from "lucide-react";
import buyerWebApp from "../../app/extensions";

/** Counts that show only while something waits, as a warning. */
export const waitingCounts: readonly (keyof AdminOverview)[] = [
  "pendingProposals",
  "waitingComments",
  "supportOpen",
];

type Section = {
  to: string;
  label: string;
  icon: LucideIcon;
  count: keyof AdminOverview | null;
};

/**
 * All admin sidebar groups before module filtering (PRD 182).
 * The first group has no heading. ⌥1–9 follow this order.
 */
const allAdminGroups = [
  {
    label: null,
    sections: [
      { to: "/admin", label: "Overview", icon: LayoutGrid, count: null },
      { to: "/admin/setup", label: "Setup", icon: ListChecks, count: null },
    ],
  },
  {
    label: "Site",
    sections: [
      { to: "/admin/pages", label: "Pages", icon: FileText, count: "pages" },
      // Overlays (PRD 79, part C)
      {
        to: "/admin/overlays",
        label: "Overlays",
        icon: PanelsTopLeft,
        count: null,
      },
      // Media library (PRD 75)
      { to: "/admin/media", label: "Media", icon: Images, count: null },
      { to: "/admin/forms", label: "Forms", icon: ClipboardList, count: null },
      // Store (PRD 93)
      { to: "/admin/store", label: "Store", icon: ShoppingBag, count: null },
      // Courses (PRD 99)
      {
        to: "/admin/courses",
        label: "Courses",
        icon: GraduationCap,
        count: null,
      },
      // Events, for anyone or a space (PRD 147)
      {
        to: "/admin/events",
        label: "Events",
        icon: CalendarDays,
        count: null,
      },
      // Paid one-to-one sessions (PRD 153)
      {
        to: "/admin/bookings",
        label: "Bookings",
        icon: CalendarClock,
        count: null,
      },
      // Community (PRD 102)
      {
        to: "/admin/community",
        label: "Community",
        icon: MessagesSquare,
        count: null,
      },
      // Comments on lessons and posts (PRD 101); the count shows only
      // while some wait.
      {
        to: "/admin/comments",
        label: "Comments",
        icon: MessageSquareText,
        count: "waitingComments",
      },
      // Verified reviews (PRD 129)
      { to: "/admin/reviews", label: "Reviews", icon: Star, count: null },
      // Public roadmap & MRR-weighted feature voting (PRD 167)
      { to: "/admin/roadmap", label: "Roadmap", icon: MapIcon, count: null },
      {
        to: "/admin/experiments",
        label: "Experiments",
        icon: FlaskConical,
        count: null,
      },
      // The design workspace (PRD 107)
      { to: "/admin/design", label: "Design", icon: Shapes, count: null },
    ],
  },
  // What the site publishes for search and assistants.
  {
    label: "SEO",
    sections: [
      // Answers library (PRD 34)
      {
        to: "/admin/answers",
        label: "Answers",
        icon: MessageCircleQuestion,
        count: null,
      },
      // The glossary (PRD 96)
      { to: "/admin/glossary", label: "Glossary", icon: BookA, count: null },
    ],
  },
  {
    label: "Growth",
    sections: [
      {
        to: "/admin/analytics",
        label: "Analytics",
        icon: ChartLine,
        count: null,
      },
      // Who's on the site now (PRD 141); moves to Support with PRD 140.
      { to: "/admin/live", label: "Live", icon: Radio, count: null },
      { to: "/admin/audience", label: "Audience", icon: Inbox, count: null },
      // Newsletter (PRD 100).
      {
        to: "/admin/newsletter",
        label: "Newsletter",
        icon: Newspaper,
        count: null,
      },
      // Paywalls (PRD 94, part B): what's locked and what it earns.
      {
        to: "/admin/paywalls",
        label: "Paywalls",
        icon: LockKeyhole,
        count: null,
      },
      // Short links and QR codes (PRD 148).
      { to: "/admin/links", label: "Links", icon: QrCode, count: null },
      {
        to: "/admin/affiliates",
        label: "Affiliates",
        icon: Handshake,
        count: "affiliates",
      },
    ],
  },
  {
    label: "Customers",
    sections: [
      // Support chat (PRD 140); the count shows only while some are open.
      {
        to: "/admin/support",
        label: "Support",
        icon: Headset,
        count: "supportOpen",
      },
      // Customer health churn radar & in-app NPS (PRD 170)
      {
        to: "/admin/health",
        label: "Health",
        icon: HeartPulse,
        count: null,
      },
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
      // Credit / token wallet & prepaid top-up packs (PRD 169)
      { to: "/admin/credits", label: "Credits", icon: Coins, count: null },
      // Gift memberships (PRD 121)
      { to: "/admin/gifts", label: "Gifts", icon: Gift, count: null },
    ],
  },
  {
    label: "Settings",
    sections: [
      { to: "/admin/site", label: "Site settings", icon: Globe, count: null },
      // Every email, and the design they're drawn in (PRD 145, part A)
      {
        to: "/admin/email",
        label: "Emails",
        icon: Mail,
        count: null,
      },
      // Outbound webhooks (PRD 67)
      {
        to: "/admin/integrations",
        label: "Integrations",
        icon: Webhook,
        count: null,
      },
      // Hooks and guards in code (PRD 105)
      {
        to: "/admin/developers",
        label: "Developers",
        icon: CodeXml,
        count: null,
      },
      // Runtime feature flags & gradual rollouts (PRD 166)
      {
        to: "/admin/flags",
        label: "Flags",
        icon: Flag,
        count: null,
      },
      // Admin alerts (PRD 48)
      { to: "/admin/alerts", label: "Alerts", icon: Bell, count: null },
      // The public status page's checks and incidents (PRD 72)
      { to: "/admin/status", label: "Status", icon: Activity, count: null },
      // The weekly report and publish notices (PRD 82)
      {
        to: "/admin/automations",
        label: "Automations",
        icon: Workflow,
        count: null,
      },
      // Its count shows only while proposals wait for a decision.
      {
        to: "/admin/agents",
        label: "Agents",
        icon: Bot,
        count: "pendingProposals",
      },
      { to: "/admin/audit", label: "Audit", icon: ScrollText, count: null },
    ],
  },
] as const satisfies readonly {
  label: string | null;
  sections: readonly Section[];
}[];

/** At the foot of the sidebar, under the groups. */
export const adminFoot = [
  { to: "/admin/docs", label: "Docs", icon: BookOpen, count: null },
] as const satisfies readonly Section[];

export type AdminSection = {
  readonly to: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly count: keyof AdminOverview | null;
};

export type AdminNavGroup = {
  readonly label: string | null;
  readonly sections: readonly AdminSection[];
};

/** True when an admin path belongs to Core or an enabled optional module. */
export function isAdminPathEnabled(
  pathname: string,
  modules: Pick<ResolvedPlatformModules, "enabled"> = platformModules,
): boolean {
  const owner = moduleForAdminPath(pathname);
  return owner === null || modules.enabled.has(owner);
}

/**
 * Filters sidebar groups to only enabled optional modules (dropping empty
 * groups) and appends buyer-registered `defineWebApp().adminPages` under an
 * "App" group when present (PRD 182, PRD 183).
 */
export function filterAdminGroups(
  modules: Pick<ResolvedPlatformModules, "enabled"> = platformModules,
  customPages: readonly {
    readonly slug: string;
    readonly label: string;
    readonly icon: LucideIcon;
  }[] = buyerWebApp.adminPages,
): readonly AdminNavGroup[] {
  const result: AdminNavGroup[] = [];
  for (const group of allAdminGroups) {
    const sections = group.sections.filter((section) =>
      isAdminPathEnabled(section.to, modules),
    );
    if (sections.length > 0) {
      result.push({ label: group.label, sections });
    }
  }
  if (customPages.length > 0) {
    result.push({
      label: "App",
      sections: customPages.map((page) => ({
        to: `/admin/app/${page.slug}`,
        label: page.label,
        icon: page.icon,
        count: null,
      })),
    });
  }
  return result;
}

/** Active admin sidebar groups, filtered by `packages/contracts/src/app/modules.ts`. */
export const adminGroups: readonly AdminNavGroup[] =
  filterAdminGroups(platformModules);

const overview: AdminSection = allAdminGroups[0].sections[0];

export const adminSections: readonly AdminSection[] = [
  ...adminGroups.flatMap((group): readonly AdminSection[] => group.sections),
  ...adminFoot,
];

/**
 * What a content editor (PRD 83, part B) sees of Admin: Pages and Media. The
 * server allows them the same and refuses the rest.
 */
export const contentEditorSections: readonly AdminSection[] =
  adminSections.filter(
    (section) => section.to === "/admin/pages" || section.to === "/admin/media",
  );

const longestFirst = [...adminSections].sort(
  (a, b) => b.to.length - a.to.length,
);

/** The section a path belongs to: the longest one it starts with. */
export function currentSection(pathname: string): AdminSection {
  return (
    longestFirst.find(
      (section) =>
        pathname === section.to || pathname.startsWith(`${section.to}/`),
    ) ?? overview
  );
}

/**
 * Site settings, one page each. `hash` is where each lived when site settings
 * was one long page, so old links still land on it.
 */
export const siteSettingsPages = [
  { to: "/admin/site", label: "General", hash: null },
  { to: "/admin/site/code", label: "Custom code", hash: "custom-code" },
  { to: "/admin/site/cookies", label: "Cookie banner", hash: "cookies" },
  { to: "/admin/site/languages", label: "Languages", hash: "languages" },
  { to: "/admin/site/countries", label: "Countries", hash: "countries" },
  { to: "/admin/site/redirects", label: "Redirects", hash: "redirects" },
  { to: "/admin/site/headers", label: "Response headers", hash: "headers" },
  { to: "/admin/site/files", label: "Files", hash: "files" },
  { to: "/admin/site/status", label: "Site status", hash: "status" },
  // Members' home (PRD 101): its address and where members land.
  { to: "/admin/site/members", label: "Members' home", hash: "members-home" },
  // The community's address (PRD 102)
  { to: "/admin/site/community", label: "Community", hash: null },
  // Everything the site owns as a zip, and the four lists (PRD 134)
  { to: "/admin/site/export", label: "Export", hash: null },
] as const;
