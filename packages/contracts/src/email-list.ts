/*
 * Admin → Emails as one list (PRD 146, part B): every email the product
 * sends, each with who it goes to, whether it's on and when it last went,
 * grouped by stream. Campaigns and Templates are views of it. Each row is
 * drawn live from `GET /api/admin/email/list/{id}/preview` and opens its
 * email where it's edited.
 */
import { z } from "zod";
import {
  emailSavedTemplateIdSchema,
  emailStarterKeys,
} from "./email-starters.js";
import { type EmailCatalogOther, emailKinds } from "./emails.js";
import { welcomeEmailIdSchema } from "./newsletter-grow.js";

/** The list's groups, in the order it shows them; each is also a view. */
export const emailListStreams = [
  "account",
  "newsletter",
  "campaigns",
  "automations",
  "templates",
] as const;
export type EmailListStream = (typeof emailListStreams)[number];
export const emailListStreamLabels: Record<
  EmailListStream,
  { label: string; description: string }
> = {
  account: {
    label: "Account emails",
    description:
      "Sent by the product when someone does something: resets a password, signs up, is invited, buys. One person, never marketing.",
  },
  newsletter: {
    label: "Newsletter",
    description:
      "Your posts, sent to subscribers when you publish them, and the welcome emails new subscribers get after they confirm.",
  },
  campaigns: {
    label: "Campaigns",
    description:
      "One email to a segment of people, sent when you press Send or at the time you set.",
  },
  automations: {
    label: "Automations",
    description:
      "Sent on their own when someone does what an automation waits for, and the reports your recipes send your admins.",
  },
  templates: {
    label: "Templates",
    description:
      "Never sent themselves: what new posts, campaigns and automation emails start from.",
  },
};

/**
 * A marketing email's note while sending's block holds it back to the
 * test list. Admin → Sending's alert says why and how to lift it, so the
 * list doesn't say it again.
 */
export const emailListBlockedNote =
  "Only your test list gets it until sending is set up";

/** The reports an automation recipe emails admins (`reports.*` in the catalog). */
export const emailListReports = [
  "reports.weekly-report",
  "reports.site-audit",
  "reports.publish-notification",
] as const satisfies readonly EmailCatalogOther[];

const rowId = z.string().min(1).max(200);

/** Where an email lives: what opens it, and what draws it. */
export const emailListRefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("account"), emailKind: z.enum(emailKinds) }),
  z.object({ kind: z.literal("report"), id: z.enum(emailListReports) }),
  z.object({ kind: z.literal("post"), postId: rowId }),
  z.object({ kind: z.literal("welcome"), welcomeId: welcomeEmailIdSchema }),
  z.object({ kind: z.literal("campaign"), campaignId: rowId }),
  z.object({
    kind: z.literal("flow"),
    flowId: rowId,
    stepId: rowId,
  }),
  z.object({ kind: z.literal("starter"), key: z.enum(emailStarterKeys) }),
  z.object({
    kind: z.literal("saved"),
    templateId: emailSavedTemplateIdSchema,
  }),
]);
export type EmailListRef = z.infer<typeof emailListRefSchema>;

/** Whether an email sends now, or where it is on its way out. */
export const emailListStates = [
  "on",
  "off",
  "draft",
  "scheduled",
  "sending",
  "paused",
  "sent",
  "starter",
  "saved",
] as const;
export type EmailListState = (typeof emailListStates)[number];
export const emailListStateLabels: Record<EmailListState, string> = {
  on: "On",
  off: "Off",
  draft: "Draft",
  scheduled: "Scheduled",
  sending: "Sending",
  paused: "Paused",
  sent: "Sent",
  starter: "Built in",
  saved: "Your team's",
};

/** What a post's or campaign's send did: who it went to, who opened and clicked. */
export const emailListResultsSchema = z.object({
  recipients: z.number().int(),
  /** Apple Mail's privacy opens included. */
  opens: z.number().int(),
  /** People who clicked a link, scanners left out. */
  clicks: z.number().int(),
});
export type EmailListResults = z.infer<typeof emailListResultsSchema>;

export const emailListItemSchema = z.object({
  /** Unique in the list, and its preview's id (`emailListId`). */
  id: z.string(),
  stream: z.enum(emailListStreams),
  ref: emailListRefSchema,
  /** What admins call it: a post's title, a kind's name, a step's subject. */
  name: z.string(),
  /** The subject line people see; empty while it has none. */
  subject: z.string(),
  /** Where it sits: an automation's name, a welcome email's place. */
  context: z.string(),
  /** Who it goes to, in words. */
  to: z.string(),
  state: z.enum(emailListStates),
  /** Why it's off, or why its send paused; or null. */
  note: z.string().nullable(),
  /** When a scheduled one goes. */
  scheduledAt: z.string().nullable(),
  /** When it last went to someone; null if never, or if not `logged`. */
  lastSentAt: z.string().nullable(),
  /** Whether each send is kept: not for account mail, nor templates. */
  logged: z.boolean(),
  /** When it last changed, so its preview redraws; null for code. */
  updatedAt: z.string().nullable(),
  /** An account email whose words an admin changed. */
  edited: z.boolean(),
  /** A post's or campaign's send, once it has gone; null for the rest. */
  results: emailListResultsSchema.nullable(),
});
export type EmailListItem = z.infer<typeof emailListItemSchema>;

export const emailListSchema = z.object({
  emails: z.array(emailListItemSchema),
  /** Newsletter posts past the newest the list shows (`emailListLimits.posts`). */
  morePosts: z.number().int(),
});
export type EmailList = z.infer<typeof emailListSchema>;

export const emailListLimits = { posts: 200 } as const;

/** An email's id in the list, from where it lives. */
export function emailListId(ref: EmailListRef): string {
  switch (ref.kind) {
    case "account":
      return `account.${ref.emailKind}`;
    case "report":
      return ref.id;
    case "post":
      return `post:${ref.postId}`;
    case "welcome":
      return `welcome:${ref.welcomeId}`;
    case "campaign":
      return `campaign:${ref.campaignId}`;
    case "flow":
      return `flow:${ref.flowId}:${ref.stepId}`;
    case "starter":
      return `starter:${ref.key}`;
    case "saved":
      return `saved:${ref.templateId}`;
  }
}

/** Where the email with this list id lives, or null for an id that isn't one. */
export function emailListRefOf(id: string): EmailListRef | null {
  const [head = "", ...rest] = id.split(":");
  const tail = rest.join(":");
  const ref = (() => {
    if (!rest.length) {
      if (id.startsWith("account."))
        return { kind: "account", emailKind: id.slice("account.".length) };
      return { kind: "report", id };
    }
    switch (head) {
      case "post":
        return { kind: "post", postId: tail };
      case "welcome":
        return { kind: "welcome", welcomeId: tail };
      case "campaign":
        return { kind: "campaign", campaignId: tail };
      case "flow": {
        const [flowId, stepId] = rest;
        return rest.length === 2 ? { kind: "flow", flowId, stepId } : null;
      }
      case "starter":
        return { kind: "starter", key: tail };
      case "saved":
        return { kind: "saved", templateId: tail };
      default:
        return null;
    }
  })();
  const parsed = emailListRefSchema.safeParse(ref);
  return parsed.success ? parsed.data : null;
}
