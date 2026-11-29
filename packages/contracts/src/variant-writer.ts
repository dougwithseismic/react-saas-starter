import { z } from "zod";

/**
 * AI-written test variants (PRD 52). The editor sends the text of a section,
 * field by field; the writer returns rewrites of the same fields, so layout,
 * links and images never change.
 */
export const variantWriterLimits = {
  fields: 40,
  text: 2000,
  label: 120,
  instruction: 300,
  variants: 4,
  // Generations per admin per hour; each one is a paid model call.
  perHour: 30,
} as const;

export const variantWriterFieldSchema = z
  .object({
    // Opaque to the writer: the editor's node id and prop, joined.
    key: z.string().min(1).max(200),
    // What the text is, e.g. "Hero heading" or "Button label".
    label: z.string().trim().min(1).max(variantWriterLimits.label),
    text: z.string().max(variantWriterLimits.text),
  })
  .strict();
export type VariantWriterField = z.infer<typeof variantWriterFieldSchema>;

export const variantWriterInputSchema = z
  .object({
    fields: z
      .array(variantWriterFieldSchema)
      .min(1, "Pick a section with some text")
      .max(variantWriterLimits.fields)
      .describe("The section's text, one entry per field, in reading order"),
    instruction: z
      .string()
      .trim()
      .max(variantWriterLimits.instruction)
      .default("")
      .describe(
        'How to rewrite it, e.g. "shorter" or "lead with the price"; empty for the writer\'s own ideas',
      ),
    count: z
      .number()
      .int()
      .min(1)
      .max(variantWriterLimits.variants)
      .default(3)
      .describe("How many rewrites to write"),
    page: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe("The page's title or path, for context"),
  })
  .strict();
export type VariantWriterInput = z.input<typeof variantWriterInputSchema>;

export const writtenVariantSchema = z.object({
  // A short name for the arm, e.g. "Price first".
  name: z.string(),
  // One sentence on what changed and why it might win.
  rationale: z.string(),
  // Every field that was sent, in the same order; unchanged ones repeat.
  fields: z.array(z.object({ key: z.string(), text: z.string() })),
});
export type WrittenVariant = z.infer<typeof writtenVariantSchema>;

export const writtenVariantsSchema = z.object({
  variants: z.array(writtenVariantSchema),
  model: z.string(),
});
export type WrittenVariants = z.infer<typeof writtenVariantsSchema>;
