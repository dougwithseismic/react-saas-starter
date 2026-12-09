/*
 * History, comments and share links on emails (PRD 146, part C), on the
 * page machinery: every email has a key, its versions are compared block by
 * block as a page's are (`pageVersionDiff`), its comments are the editor's
 * threads and its share links the pages' preview links, each pointed at
 * the email instead of a page.
 */
import { z } from "zod";
import { type EmailTree, emailTreeSchema } from "./email-builder.js";
import {
  type PageVersionChanges,
  pageVersionChangesSchema,
  pageVersionDiff,
  versionChanges,
  versionSummary,
} from "./page-versions.js";

/**
 * Which email: a newsletter post or campaign, a saved template, an
 * automation's email step, or an account email by its kind.
 */
export const emailKeyKinds = [
  "post",
  "template",
  "automation",
  "account",
] as const;
export type EmailKeyKind = (typeof emailKeyKinds)[number];

export const emailKeySchema = z
  .string()
  .max(200)
  .regex(
    /^(post|template|automation|account):[A-Za-z0-9_-]+(:[A-Za-z0-9_-]+)?$/,
    "That isn't an email",
  );
export type EmailKey = z.infer<typeof emailKeySchema>;

/** An email's key, from its kind and ids. */
export const emailKey = (kind: EmailKeyKind, ...ids: string[]) =>
  `${kind}:${ids.join(":")}`;

/** A key's kind and ids, or null when it isn't one. */
export function parseEmailKey(
  key: string,
): { kind: EmailKeyKind; ids: string[] } | null {
  if (!emailKeySchema.safeParse(key).success) return null;
  const [kind, ...ids] = key.split(":");
  return { kind: kind as EmailKeyKind, ids };
}

/**
 * An email's key rather than a page's id, where both reach the same
 * comment and share-link screens: a key always holds a colon, and a
 * page's id never does.
 */
export const isEmailKey = (id: string) => parseEmailKey(id) !== null;

/* Versions ---------------------------------------------------------------- */

/** Versions kept per email; older ones go as new ones come. */
export const emailVersionLimits = {
  keep: 100,
  /** Saves by one person within this long of the last are one version. */
  coalesceMinutes: 10,
};

/** What made a version: the editor's saves, or the email going out. */
export const emailVersionEvents = [
  "saved",
  "published",
  "sent",
  "restored",
] as const;
export type EmailVersionEvent = (typeof emailVersionEvents)[number];

/** An email as a version keeps it. */
export const emailVersionSnapshotSchema = z.object({
  design: z.record(z.string(), z.unknown()).nullable(),
  subject: z.string(),
  preheader: z.string(),
});
export type EmailVersionSnapshot = {
  design: EmailTree | null;
  subject: string;
  preheader: string;
};

/** What changed from one copy of an email to the next, as a page's. */
export function emailVersionChanges(
  before: EmailVersionSnapshot | null,
  after: EmailVersionSnapshot,
): PageVersionChanges {
  if (!before)
    return { ...versionChanges({ blocks: [], fields: [] }), first: true };
  const as = (snapshot: EmailVersionSnapshot) => ({
    title: snapshot.subject,
    description: snapshot.preheader,
    content: (snapshot.design ?? {}) as Record<string, unknown>,
  });
  return versionChanges(pageVersionDiff(as(before), as(after)));
}

const eventWords: Record<EmailVersionEvent, string> = {
  saved: "Saved",
  published: "Published",
  sent: "Sent",
  restored: "Restored",
};

/** A version's line: "Changed 2 blocks, subject". */
export function emailVersionSummary(
  changes: PageVersionChanges,
  event: EmailVersionEvent,
) {
  return versionSummary(changes, {
    labels: { title: "subject", description: "preview line" },
    first: event === "saved" ? "First saved copy" : eventWords[event],
    same: `${eventWords[event]}, no changes`,
  });
}

export const emailVersionSummarySchema = z.object({
  id: z.string(),
  number: z.number().int(),
  event: z.enum(emailVersionEvents),
  changes: pageVersionChangesSchema,
  summary: z.string(),
  author: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
  /** A version made of saves is kept up to date until it's sealed. */
  updatedAt: z.string(),
});
export type EmailVersionSummary = z.infer<typeof emailVersionSummarySchema>;

export const emailVersionListSchema = z.object({
  versions: z.array(emailVersionSummarySchema),
  keep: z.number().int(),
});
export type EmailVersionList = z.infer<typeof emailVersionListSchema>;

/** One version, its copy and the copy drawn as it would arrive. */
export const emailVersionSchema = emailVersionSummarySchema.extend({
  snapshot: emailVersionSnapshotSchema,
  html: z.string(),
});
export type EmailVersion = z.infer<typeof emailVersionSchema>;

/** Restores a version into the email's draft (never straight out). */
export const emailVersionRestoredSchema = z.object({ updatedAt: z.string() });

/* Agent tools and the editor: an email's design, read and written ------- */

/** An email as the design tools read it. */
export const editableEmailSchema = z.object({
  key: emailKeySchema,
  name: z.string(),
  /** Its blocks; null for a post written in Markdown. */
  design: emailTreeSchema.nullable(),
  subject: z.string(),
  preheader: z.string(),
  updatedAt: z.string(),
  /** Why nothing in it may change now (sent, on), or null. */
  readOnly: z.string().nullable(),
});
export type EditableEmail = z.infer<typeof editableEmailSchema>;

/* Share links -------------------------------------------------------------- */

/** An email as a share link shows it, to anyone with the link. */
export const emailPreviewOpenedSchema = z.object({
  name: z.string(),
  subject: z.string(),
  preheader: z.string(),
  html: z.string(),
  expiresAt: z.string(),
});
export type EmailPreviewOpened = z.infer<typeof emailPreviewOpenedSchema>;
