/*
 * Copy edits an agent proposes for a site page (PRD 58). The agent reads
 * the page with get_page_text and sends new text for some of its sections'
 * fields with propose_page_edit. Nothing on the page changes: the edit
 * waits until an admin reviews it as a diff in the editor and accepts all,
 * some or none of it. Accepting writes the draft through the same
 * concurrency check as the editor's own saves.
 */
import { z } from "zod";
import { pageSchema } from "./pages.js";
import { sectionTestLimits } from "./section-tests.js";

export const pageEditLimits = {
  sections: 20,
  fields: sectionTestLimits.fields,
  text: sectionTestLimits.text,
  note: 500,
  // Pending and recently decided edits listed at once.
  list: 50,
} as const;

const fieldInput = z
  .object({
    key: z
      .string()
      .min(1)
      .max(300)
      .describe("A key from the section's fields in get_page_text"),
    text: z.string().max(pageEditLimits.text).describe("The new text"),
  })
  .strict();

export const pageEditInputSchema = z
  .object({
    pageId: z.string().min(1).max(200).describe("The page's id"),
    baseUpdatedAt: z
      .string()
      .datetime({ offset: true })
      .describe(
        "The baseUpdatedAt get_page_text returned, so a page that changed since you read it is caught",
      ),
    edits: z
      .array(
        z
          .object({
            sectionId: z
              .string()
              .min(1)
              .max(200)
              .describe("The section's id, from get_page_text's sections"),
            fields: z
              .array(fieldInput)
              .min(1)
              .max(pageEditLimits.fields)
              .describe(
                "Only the fields you change; the rest stay as they are",
              ),
          })
          .strict(),
      )
      .min(1)
      .max(pageEditLimits.sections),
    note: z
      .string()
      .trim()
      .min(1)
      .max(pageEditLimits.note)
      .describe(
        "One or two sentences for the person reviewing it: what you changed and why",
      ),
  })
  .strict();
export type PageEditInput = z.input<typeof pageEditInputSchema>;

export const pageEditFieldStatuses = [
  "pending",
  "accepted",
  "declined",
] as const;
export type PageEditFieldStatus = (typeof pageEditFieldStatuses)[number];

// pending: fields wait for a decision. accepted, partial (some fields
// accepted, the rest declined) and declined are final; replaced means the
// agent proposed a newer edit for the page before this one was decided.
export const pageEditStatuses = [
  "pending",
  "accepted",
  "partial",
  "declined",
  "replaced",
] as const;
export type PageEditStatus = (typeof pageEditStatuses)[number];

export const pageEditFieldSchema = z.object({
  key: z.string(),
  sectionId: z.string(),
  sectionLabel: z.string(),
  label: z.string(),
  // The text when the agent read the page, and the agent's text.
  before: z.string(),
  text: z.string(),
  // The draft's text now, while the edit is pending; null when the field
  // is gone. It differs from `before` when someone changed it since.
  current: z.string().nullable(),
  status: z.enum(pageEditFieldStatuses),
});
export type PageEditField = z.infer<typeof pageEditFieldSchema>;

const person = z
  .object({ id: z.string(), name: z.string(), email: z.string() })
  .nullable();

export const pageEditSchema = z.object({
  id: z.string(),
  pageId: z.string(),
  page: z.object({
    title: z.string(),
    slug: z.string(),
    // Null for the header, footer and not-found page.
    path: z.string().nullable(),
  }),
  note: z.string(),
  status: z.enum(pageEditStatuses),
  // The draft's updatedAt the agent read (moved on by each accept here).
  baseUpdatedAt: z.string(),
  // The draft changed since then, so accepting asks first.
  stale: z.boolean(),
  fields: z.array(pageEditFieldSchema),
  user: person,
  decidedBy: person,
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PageEdit = z.infer<typeof pageEditSchema>;

export const pageEditListSchema = z.object({
  edits: z.array(pageEditSchema),
  // Edits waiting for a decision, across every page.
  pending: z.number().int(),
});
export type PageEditList = z.infer<typeof pageEditListSchema>;

export const pageEditListQuerySchema = z.object({
  pageId: z.string().min(1).max(200).optional(),
  status: z.enum(["pending", "decided"]).optional(),
  limit: z.coerce.number().int().min(1).max(pageEditLimits.list).default(20),
});

const keys = z
  .array(z.string().min(1).max(300))
  .min(1)
  .max(pageEditLimits.sections * pageEditLimits.fields);

export const pageEditAcceptSchema = z
  .object({
    // The fields to accept; every pending one when left out.
    keys: keys.optional(),
    // Accept although the page changed since the agent read it. Fields whose
    // text changed are still refused: nobody's words are overwritten.
    force: z.boolean().optional(),
  })
  .strict();
export type PageEditAccept = z.infer<typeof pageEditAcceptSchema>;

export const pageEditDeclineSchema = z
  .object({
    // The fields to decline; every pending one when left out.
    keys: keys.optional(),
  })
  .strict();
export type PageEditDecline = z.infer<typeof pageEditDeclineSchema>;

/** An accept or decline: the edit now, and the saved page after an accept. */
export const pageEditDecisionSchema = z.object({
  edit: pageEditSchema,
  page: pageSchema.nullable(),
});
export type PageEditDecision = z.infer<typeof pageEditDecisionSchema>;

/** What get_page_text tells an agent about editing a page's copy. */
export const pageEditInstructions = [
  "To edit the page's copy, send only the fields you change, by their keys, grouped by section, with the baseUpdatedAt you read, to propose_page_edit.",
  "Keep Markdown link and image addresses exactly as they are, and keep brand and product names.",
  'A field with format "markdown" is inline Markdown (**bold**, *italic*, `code`, [words](/address)): keep its marks where they still fit, and its links. Other fields are plain text, where asterisks and brackets show as typed.',
  "Nothing changes until a person reviews the edit in the editor and accepts it.",
].join(" ");

export type DiffPart = { kind: "same" | "added" | "removed"; text: string };

/**
 * The words that changed between two texts, for showing an edit: runs of
 * unchanged, removed and added text, whitespace kept with the word before
 * it. A longest-common-subsequence over words; long texts fall back to one
 * removed and one added run.
 */
export function wordDiff(before: string, after: string): DiffPart[] {
  if (before === after) return before ? [{ kind: "same", text: before }] : [];
  const split = (text: string) => text.match(/\s+|[^\s]+/g) ?? [];
  const a = split(before);
  const b = split(after);
  const parts: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  if (a.length * b.length > 250_000) {
    if (before) push("removed", before);
    if (after) push("added", after);
    return parts;
  }
  // lengths[i][j]: the longest common run of a[i..] and b[j..].
  const lengths = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      (lengths[i] as number[])[j] =
        a[i] === b[j]
          ? ((lengths[i + 1] as number[])[j + 1] as number) + 1
          : Math.max(
              (lengths[i + 1] as number[])[j] as number,
              (lengths[i] as number[])[j + 1] as number,
            );
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i] as string);
      i++;
      j++;
    } else if (
      ((lengths[i + 1] as number[])[j] as number) >=
      ((lengths[i] as number[])[j + 1] as number)
    )
      push("removed", a[i++] as string);
    else push("added", b[j++] as string);
  }
  while (i < a.length) push("removed", a[i++] as string);
  while (j < b.length) push("added", b[j++] as string);
  return tidy(parts);
}

/**
 * Folds a lone space between two changes into them, so "old words" → "new
 * words" reads as one removed and one added run, not a patchwork.
 */
function tidy(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  let removed = "";
  let added = "";
  const flush = () => {
    if (removed) out.push({ kind: "removed", text: removed });
    if (added) out.push({ kind: "added", text: added });
    removed = "";
    added = "";
  };
  parts.forEach((part, index) => {
    const next = parts[index + 1];
    if (part.kind === "removed") removed += part.text;
    else if (part.kind === "added") added += part.text;
    else if (
      /^\s+$/.test(part.text) &&
      (removed || added) &&
      next &&
      next.kind !== "same"
    ) {
      removed += part.text;
      added += part.text;
    } else {
      flush();
      out.push({ ...part });
    }
  });
  flush();
  return out;
}
