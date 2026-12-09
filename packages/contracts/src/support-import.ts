/*
 * Importing past support conversations (PRD 143, part B2): a CSV with one
 * row per message, from Admin → Support → Settings → Import.
 *
 * Route (admins only; content editors and the read-only demo get 403):
 * - `POST /api/admin/support/import` with `{ csv, dryRun }`. The dry run
 *   is the check: it says what importing would add and why any row can't
 *   be used, and writes nothing. Without it, the same file is imported.
 *
 * The shape (the columns, any order; a header's case, spaces and
 * underscores don't matter):
 * - `conversation`: the file's own name or number for a conversation. Its
 *   rows are put in time order, whatever order they're in.
 * - `time`: ISO 8601 with an offset (`2026-03-01T09:30:00Z`,
 *   `2026-03-01T10:30:00+01:00`), and not in the future.
 * - `from`: `customer`, `team` or `note` (the team's alone).
 * - `customer_email` and `customer_name`: who asked. A conversation's first
 *   row that has an email gives it; the contact is matched by email (an
 *   account's whose address is confirmed, or one an earlier import made)
 *   or else made. Never a visitor's: their address isn't checked.
 * - `teammate_email`: on a team or note row, the admin who wrote it; empty
 *   puts it under the admin importing the file.
 * - `words`: the message.
 * - `status`: `open`, `waiting` or `resolved`, from the conversation's
 *   last row that has one; `resolved` when none does.
 *
 * A conversation with a bad row is left out whole, so fixing the file and
 * importing it again brings it in complete. Each imported conversation is
 * keyed by its `conversation` value and customer email, so importing the
 * same file again adds nothing twice. One open conversation per contact:
 * an open one for a contact who already has one comes in resolved.
 */
import { z } from "zod";
import { supportLimits } from "./support.js";

export const supportImportLimits = {
  /** The file's characters. */
  bytes: 5 * 1024 * 1024,
  /** Rows (messages) in one file. */
  rows: 20_000,
  /** Bad rows the result lists by line; it counts them all. */
  bad: 200,
} as const;

/** Every column, in the order the sample file has them. */
export const supportImportColumns = [
  "conversation",
  "time",
  "from",
  "customer_email",
  "customer_name",
  "teammate_email",
  "words",
  "status",
] as const;
export type SupportImportColumn = (typeof supportImportColumns)[number];

/** Columns a file must have; the others may be left out. */
export const supportImportRequiredColumns = [
  "conversation",
  "time",
  "from",
  "customer_email",
  "words",
] as const satisfies readonly SupportImportColumn[];

/** `from`: whose message a row is. */
export const supportImportFroms = ["customer", "team", "note"] as const;
export type SupportImportFrom = (typeof supportImportFroms)[number];

/** `status`: what a conversation comes in as. */
export const supportImportStatuses = ["open", "waiting", "resolved"] as const;
export type SupportImportStatus = (typeof supportImportStatuses)[number];

/** Said of a file over `supportImportLimits.bytes`, wherever it's caught. */
export const supportImportTooLarge = `That file is over ${supportImportLimits.bytes / 1024 / 1024} MB: split it in two`;
/** Said of a file over `supportImportLimits.rows`. */
export const supportImportTooManyRows = `That file has over ${supportImportLimits.rows.toLocaleString("en-GB")} rows: split it in two`;

/** Why a row can't be used. */
export const supportImportReasons = [
  "conversation",
  "time",
  "from",
  "words",
  "teammate",
  "customer_email",
] as const;
export const supportImportReasonSchema = z.enum(supportImportReasons);
export type SupportImportReason = z.infer<typeof supportImportReasonSchema>;

/** A reason in words, for the check's list. */
export const supportImportReasonWords: Record<SupportImportReason, string> = {
  conversation: "No conversation value",
  time: "The time can't be read or is in the future: use ISO 8601 with an offset, like 2026-03-01T09:30:00Z",
  from: "From isn't customer, team or note",
  words: `The words are empty or over ${supportLimits.body.toLocaleString("en-GB")} characters`,
  teammate:
    "The teammate email isn't an admin's here: leave it empty to put it under your name",
  customer_email: "The conversation has no customer email",
};

export const supportImportInputSchema = z.strictObject({
  /** The file's text, read in the browser. */
  csv: z
    .string()
    .min(1, "Choose a file")
    .max(supportImportLimits.bytes, supportImportTooLarge),
  /** True: check the file and write nothing. */
  dryRun: z.boolean(),
});
export type SupportImportInput = z.infer<typeof supportImportInputSchema>;

export const supportImportBadRowSchema = z.object({
  /** The line the row starts on, the header being line 1. */
  line: z.number().int(),
  reason: supportImportReasonSchema,
});
export type SupportImportBadRow = z.infer<typeof supportImportBadRowSchema>;

/**
 * What a check would add, or what an import added: the same counts either
 * way, so the check is the import without the writing.
 */
export const supportImportResultSchema = z.object({
  /** True for the check: nothing was written. */
  dryRun: z.boolean(),
  /** Rows read, the header and blank lines left out. */
  rows: z.number().int(),
  /** Conversations added (or to add). */
  conversations: z.number().int(),
  /** Their messages: customers', the team's and notes. */
  messages: z.number().int(),
  contacts: z.object({
    /** People nobody had: a contact is made for each. */
    created: z.number().int(),
    /**
     * People found by email: an account's whose address is confirmed, or
     * one an earlier import made.
     */
    matched: z.number().int(),
  }),
  /** Conversations an earlier import added: skipped. */
  alreadyImported: z.number().int(),
  /**
   * Open or waiting in the file, but coming in resolved: their contact
   * already has an open conversation (one open at a time).
   */
  resolvedOneOpen: z.number().int(),
  /** Conversations left out because a row of theirs is bad. */
  leftOut: z.number().int(),
  /** Every bad row, counted. */
  badRows: z.number().int(),
  /** The first `supportImportLimits.bad` bad rows, by line. */
  bad: z.array(supportImportBadRowSchema),
});
export type SupportImportResult = z.infer<typeof supportImportResultSchema>;
