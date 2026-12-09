import { z } from "zod";

// Export your data (PRD 71): a zip of everything held about a person
// (Account → Privacy), or of an organisation's records (its owners, from
// workspace settings). It's built off the request path, kept for a day and
// then deleted.
export const dataExportLimits = {
  // How long the file lasts after it's asked for.
  hours: 24,
  // Exports one person, or one organisation, may ask for in a day.
  perDay: 3,
} as const;

/**
 * Whose data: a person's own, an organisation's, (PRD 143) every support
 * conversation, for an admin, or (PRD 134, part B) everything the site
 * owns, for its admins. One of each is built at a time: per person, per
 * organisation, and one support export and one site export for the whole
 * site.
 */
export const dataExportKinds = [
  "account",
  "organization",
  "support",
  "site",
] as const;
export type DataExportKind = (typeof dataExportKinds)[number];

export const dataExportStatuses = [
  "pending",
  "building",
  "ready",
  "failed",
] as const;
export type DataExportStatus = (typeof dataExportStatuses)[number];

export const dataExportSchema = z.object({
  id: z.string(),
  status: z.enum(dataExportStatuses),
  createdAt: z.string(),
  // After this the file is gone, whatever its status.
  expiresAt: z.string(),
  readyAt: z.string().nullable(),
  // The zip's size and name once it's ready.
  bytes: z.number().int().nullable(),
  fileName: z.string().nullable(),
  // Why it couldn't be built, when it failed.
  error: z.string().nullable(),
  // Where the signed-in person downloads it, once it's ready.
  downloadUrl: z.string().nullable(),
  // Who asked for it, by name, on an export its admins share (the site's
  // zip, PRD 134): they get the email. Left out on everyone else's.
  requestedBy: z.string().nullable().optional(),
});
export type DataExport = z.infer<typeof dataExportSchema>;

export const dataExportStateSchema = z.object({
  // The newest export that hasn't expired, or null.
  export: dataExportSchema.nullable(),
  // How many more may be asked for today.
  remaining: z.number().int().min(0),
  // Whether the "ready" email can be sent, so the page can say so.
  emails: z.boolean(),
});
export type DataExportState = z.infer<typeof dataExportStateSchema>;

/** Whether an export is still being built, so the page should keep asking. */
export function dataExportBuilding(value: Pick<DataExport, "status"> | null) {
  return value?.status === "pending" || value?.status === "building";
}
