import { commerceAuditRules } from "./actions-commerce.js";
import { communityEventsAuditRules } from "./actions-community-events.js";
import { emailNewsletterAuditRules } from "./actions-email-newsletter.js";
import { growthContentAuditRules } from "./actions-growth-content.js";
import { platformAuditRules } from "./actions-platform.js";
import type { AuditRule } from "./actions-shared.js";
import { siteAuditRules } from "./actions-site.js";

export type {
  AuditRule,
  OrganizationSource,
  TargetSource,
} from "./actions-shared.js";

export const auditRules: AuditRule[] = [
  ...siteAuditRules,
  ...commerceAuditRules,
  ...emailNewsletterAuditRules,
  ...platformAuditRules,
  ...growthContentAuditRules,
  ...communityEventsAuditRules,
];

// Writes that change nothing worth recording, even while impersonating:
// signing in and out, switching session or organisation, analytics and
// experiment bookkeeping, and the conversion query (a read sent as POST).
export const notChanges = [
  /^\/api\/auth\/sign-in\//,
  /^\/api\/auth\/sign-out$/,
  /^\/api\/auth\/multi-session\//,
  /^\/api\/auth\/organization\/set-active$/,
  /^\/api\/auth\/passkey\/verify-authentication$/,
  /^\/api\/auth\/two-factor\/verify-/,
  /^\/api\/auth\/admin\/has-permission$/,
  /^\/api\/events$/,
  /^\/api\/experiments\/(assign|convert)$/,
  /^\/api\/affiliates\/visits$/,
  /^\/api\/admin\/analytics\/conversion$/,
  // A course import's dry run (PRD 99, part C2) writes nothing.
  /^\/api\/admin\/course-imports\/check$/,
  // An email template draft's preview (PRD 116, part B) writes nothing.
  /^\/api\/admin\/email\/templates\/[^/]+\/preview$/,
  // The email design's preview and the post editor's email (PRD 145).
  /^\/api\/admin\/email\/design\/preview$/,
  /^\/api\/admin\/newsletter\/email-preview$/,
  // An automation email's preview in Design (PRD 146).
  /^\/api\/admin\/automations\/email-preview$/,
  // The email editor's cards (PRD 146), looked up to draw them.
  /^\/api\/admin\/email\/cards$/,
  // An account email's draft drawn, and unread marks on an email's
  // comments (PRD 146, part C).
  /^\/api\/admin\/email\/templates\/[^/]+\/design\/preview$/,
  /^\/api\/admin\/emails\/[^/]+\/comments\/read$/,
  // A message to an event's attendees (PRD 147, part C2): who it would
  // reach, and its design drawn. Neither writes.
  /^\/api\/admin\/events\/[^/]+\/messages\/(reach|preview)$/,
  // A newsletter import's dry run (PRD 100, part C1) writes nothing.
  /^\/api\/admin\/newsletter\/imports\/check$/,
  // A glossary import's preview (PRD 96, part B) writes nothing.
  /^\/api\/admin\/glossary\/import\/preview$/,
  // The page editor's heartbeat and unread marks (PRD 83).
  /^\/api\/admin\/pages\/[^/]+\/presence(\/[^/]+)?$/,
  /^\/api\/admin\/pages\/[^/]+\/comments\/read$/,
  // Unread marks on notes (PRD 111), as on page comments.
  /^\/api\/admin\/design\/annotations\/read$/,
  // The team's read mark and typing signals on a support conversation
  // (PRD 140), and a file waiting to go with a reply (part B2): the reply
  // is recorded, with how many files it sent.
  /^\/api\/admin\/support\/conversations\/[^/]+\/(read|typing)$/,
  /^\/api\/admin\/support\/attachments$/,
  // An admin's open admin saying so, for the bubble's "We're here" (PRD
  // 141, part B).
  /^\/api\/admin\/support\/here$/,
  // A component's soft lock (PRD 78), as a page's.
  /^\/api\/admin\/components\/[^/]+\/presence(\/[^/]+)?$/,
  // An event's live room's heartbeat (PRD 118, part C), which writes
  // nothing while an admin acts as someone.
  /^\/api\/community\/events\/[^/]+\/room\/presence$/,
  // Agent tool calls: write tools are recorded by the agent tools service.
  /^\/api\/agent\/tools\//,
  /^\/api\/mcp$/,
];

type Compiled = AuditRule & { pattern: RegExp; params: string[] };
const compiled: Compiled[] = auditRules.map((rule) => {
  const params: string[] = [];
  const source = rule.path.replace(/\{([^}]+)\}/g, (_, name: string) => {
    params.push(name);
    return "([^/]+)";
  });
  return { ...rule, pattern: new RegExp(`^${source}$`), params };
});

/** The rule for a request, with its path parameters, or null. */
export function matchRule(
  method: string,
  path: string,
): { rule: AuditRule; params: Record<string, string> } | null {
  for (const rule of compiled) {
    if (rule.method !== method) continue;
    const found = rule.pattern.exec(path);
    if (!found) continue;
    const params: Record<string, string> = {};
    rule.params.forEach((name, index) => {
      params[name] = decodeURIComponent(found[index + 1] ?? "");
    });
    return { rule, params };
  }
  return null;
}

// A webhook address carries its own credential (Slack's does), so it goes too.
const secret = /password|token|secret|payout_?details|webhook_?url/i;
// Custom code (PRD 80) can carry a pixel's or a widget's key: noted only.
const noted = /^(headCode|bodyEndCode)$/;
const maxString = 200;
const maxJson = 500;

/**
 * The request body as the audit log keeps it: scalar values (long strings
 * cut), small objects as they are, large ones (page content) only noted, and
 * anything that looks like a credential dropped.
 */
export function summarizeBody(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  const summary: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (secret.test(key)) continue;
    if (noted.test(key)) summary[key] = "(changed)";
    else if (typeof value === "string")
      summary[key] =
        value.length > maxString ? `${value.slice(0, maxString)}…` : value;
    else if (
      value === null ||
      typeof value === "number" ||
      typeof value === "boolean"
    )
      summary[key] = value;
    else if (typeof value === "object") {
      // Credentials nested in an object are dropped too.
      const json = JSON.stringify(value, (name, inner) =>
        name && secret.test(name) ? undefined : inner,
      );
      summary[key] = json.length > maxJson ? "(changed)" : JSON.parse(json);
    }
  }
  return summary;
}
