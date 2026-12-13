import { z } from "zod";
import { planIdSchema } from "./billing.js";
import { isSampleData } from "./sample-data.js";
import { siteExportPaths, siteZipPath } from "./site-export.js";

// "viewer" sees everything an admin sees and changes nothing: a shared demo
// account, or someone who only needs the reports. "content-editor" changes
// the words and pictures on the site's pages and nothing else (PRD 83, part
// B): see content-editor.ts.
export const userRoles = ["user", "viewer", "content-editor", "admin"] as const;
export const userRoleSchema = z.enum(userRoles);
export type UserRole = z.infer<typeof userRoleSchema>;

/**
 * Admins and viewers open the whole admin panel. A content editor opens
 * only its pages and media (`entersAdmin`), so this stays false for one.
 */
export function opensAdmin(role: string | null | undefined): boolean {
  return role === "admin" || role === "viewer";
}

/** The content-editor role: words and pictures on pages, nothing else. */
export function isContentEditor(role: string | null | undefined): boolean {
  return role === "content-editor";
}

/** Who gets into the admin panel at all, a content editor's part of it included. */
export function entersAdmin(role: string | null | undefined): boolean {
  return opensAdmin(role) || isContentEditor(role);
}

/**
 * The one drafts rule (PRD 156): drafts (and hidden or archived items) fill
 * for an admin only, on the live site and in the page editor's Previewing.
 * A content editor previews published items and the read-only demo viewer
 * the masked sample, so no draft reaches a shared account.
 */
export function fillsDrafts(role: string | null | undefined): boolean {
  return role === "admin";
}

/** Viewers can't change anything, their own account included. */
export function isReadOnly(role: string | null | undefined): boolean {
  return role === "viewer";
}

/**
 * Whether this user reads a row with this id whole (PRD 114): a read-only
 * account reads only the demo seed's rows and its own whole, and real
 * people masked. Everyone else reads every row whole.
 */
export function readsWhole(
  user: { id: string; role?: string | null } | null | undefined,
  id: string | null | undefined,
): boolean {
  if (!isReadOnly(user?.role)) return true;
  return isSampleData(id) || (Boolean(id) && id === user?.id);
}

// Said to the shared demo and to someone who only reads the reports alike.
export const readOnlyMessage =
  "This account is read-only, so you can look around but not change anything";

/**
 * Every CSV export, by whether it carries people (PRD 114). A file is read
 * whole, so the masking every other read gets can't reach it: an export of
 * people's details (subscribers, form answers, affiliates, an audit log) is
 * refused to a read-only account, and its button is off for one. One of the
 * site's own content or counts (the glossary, an overlay's daily results)
 * is a read like any page. Declare a new export here, under one or the
 * other; the demo privacy sweep fails on one that's in neither.
 */
export const csvExports = {
  people: [
    "/api/admin/audience/subscribers/export",
    "/api/admin/audience/enquiries/export",
    "/api/admin/forms/{formId}/submissions/export",
    // An event's attendees (PRD 147, part C1): names, emails and answers.
    "/api/admin/community/events/{eventId}/attendees.csv",
    "/api/admin/affiliates/commissions/export",
    "/api/admin/affiliates/statements/{month}/export",
    "/api/organizations/{organizationId}/audit.csv",
    // Every support conversation (PRD 143), a zip built off the request.
    "/api/admin/support/export",
    // The site's orders, customers, students and members (PRD 134), and
    // the zip of everything (part B), built off the request.
    ...Object.values(siteExportPaths),
    siteZipPath,
  ],
  content: [
    "/api/admin/glossary/export.csv",
    "/api/admin/overlays/{pageId}/results/export",
    // A course's revenue (PRD 135): dates, plans, amounts and lessons only.
    "/api/admin/courses/{courseId}/funnel/export",
    // Team members' names, masked for the demo like any read.
    "/api/admin/support/reports.csv",
    // Short links and their numbers (PRD 148, part B2): no one's details.
    "/api/admin/links/export.csv",
    // An event's report (PRD 147, part C3): counts and money, no buyer.
    "/api/admin/community/events/{eventId}/report.csv",
  ],
} as const;

const exportPattern = (path: string) =>
  new RegExp(
    `^${path
      .split(/\{[^}]+\}/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[^/]+")}$`,
  );
const peopleExports = csvExports.people.map(exportPattern);

/** Whether a path (or a link's href, query and all) is an export of people. */
export function exportsPeople(href: string): boolean {
  const path = href.split(/[?#]/)[0] ?? "";
  return peopleExports.some((pattern) => pattern.test(path));
}

/**
 * Admin changes need a passkey sign-in this recent. Better Auth marks the
 * session a passkey opens (`session.passkeyVerifiedAt`); the server refuses
 * admin writes from an older one.
 */
export const adminStepUpMinutes = 15;
export const adminSecurityCodes = {
  // The admin has a passkey but hasn't used it in the last few minutes.
  passkeyRequired: "PASSKEY_REQUIRED",
  // The admin has no passkey yet, so they add one first.
  passkeySetupRequired: "PASSKEY_SETUP_REQUIRED",
  // The session is an impersonation and the write would change the user's
  // sign-in, billing, or delete something.
  impersonating: "IMPERSONATING",
} as const;
export const adminSecurityMessages = {
  passkeyRequired: "Confirm it's you with your passkey to make admin changes",
  passkeySetupRequired: "Add a passkey to your account to make admin changes",
  impersonating:
    "Stop impersonating to change this account's sign-in, billing or organisations",
} as const;

/** An impersonation lasts an hour, then the session expires. */
export const impersonationMinutes = 60;
export const impersonationReasonMax = 500;
export const impersonationInputSchema = z.object({
  userId: z.string().min(1).max(200),
  // Why the admin is acting as this user, kept in the audit log.
  reason: z.string().trim().max(impersonationReasonMax).optional(),
});

export const adminListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export type AdminListQuery = z.infer<typeof adminListQuerySchema>;

const paged = {
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
};

export const adminOverviewSchema = z.object({
  users: z.number().int(),
  admins: z.number().int(),
  newUsers30d: z.number().int(),
  organisations: z.number().int(),
  activeSubscriptions: z.number().int(),
  pastDueSubscriptions: z.number().int(),
  affiliates: z.number().int(),
  pendingApplications: z.number().int(),
  // Agents' calls waiting for an admin's approval (PRD 51), plus page edits
  // waiting for review in the editor (PRD 58).
  pendingProposals: z.number().int().default(0),
  // Comments held for approval or reported (PRD 101, part B).
  waitingComments: z.number().int().default(0),
  // Support conversations waiting on the team (PRD 140).
  supportOpen: z.number().int().default(0),
  pages: z.number().int(),
  publishedPages: z.number().int(),
});
export type AdminOverview = z.infer<typeof adminOverviewSchema>;

export const adminUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  role: userRoleSchema,
  // Whether a content editor may publish what they change (PRD 83, part B).
  // Only meaningful for that role; off until an admin turns it on.
  canPublish: z.boolean().default(false),
  banned: z.boolean(),
  organisations: z.number().int(),
  createdAt: z.string(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const adminUserListSchema = z.object({
  users: z.array(adminUserSchema),
  ...paged,
});

export const adminUserDetailSchema = adminUserSchema.extend({
  memberships: z.array(
    z.object({
      organisationId: z.string(),
      name: z.string(),
      slug: z.string(),
      role: z.string(),
    }),
  ),
  activeSessions: z.number().int(),
  lastSeenAt: z.string().nullable(),
  banReason: z.string().nullable(),
  // Null with `banned` means the ban never ends.
  banExpires: z.string().nullable(),
  twoFactorEnabled: z.boolean(),
  passkeys: z.number().int(),
  // Unexpired sessions, newest first. Never the token. Address and browser
  // are null for read-only accounts.
  sessions: z.array(
    z.object({
      id: z.string(),
      createdAt: z.string(),
      updatedAt: z.string(),
      expiresAt: z.string(),
      ipAddress: z.string().nullable(),
      userAgent: z.string().nullable(),
      // The admin acting as this user in that session.
      impersonatedBy: z.string().nullable(),
    }),
  ),
});
export type AdminUserDetail = z.infer<typeof adminUserDetailSchema>;

// `canPublish` left out keeps what the user had.
export const adminRoleInputSchema = z.object({
  role: userRoleSchema,
  canPublish: z.boolean().optional(),
});

export const adminOrganisationSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  members: z.number().int(),
  plan: planIdSchema.nullable(),
  subscriptionStatus: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminOrganisation = z.infer<typeof adminOrganisationSchema>;

export const adminOrganisationListSchema = z.object({
  organisations: z.array(adminOrganisationSchema),
  ...paged,
});

export const adminSubscriptionSchema = z.object({
  id: z.string(),
  organisationId: z.string(),
  organisationName: z.string(),
  plan: planIdSchema.nullable(),
  status: z.string(),
  cancelAtPeriodEnd: z.boolean(),
  currentPeriodEnd: z.string().nullable(),
  paymentFailedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminSubscription = z.infer<typeof adminSubscriptionSchema>;

export const adminSubscriptionListSchema = z.object({
  subscriptions: z.array(adminSubscriptionSchema),
  sample: z.boolean().optional(),
  ...paged,
});
export type AdminSubscriptionList = z.infer<typeof adminSubscriptionListSchema>;
