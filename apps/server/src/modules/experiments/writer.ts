/*
 * Writes test variants of a section's text with Claude (PRD 52). The key
 * stays on the server; the editor and agents reach this through the
 * write_variants tool. Only text comes back, keyed like the input, so a
 * rewrite can't move, add or drop anything.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  type VariantWriterInput,
  variantWriterInputSchema,
  variantWriterLimits,
  type WrittenVariant,
  type WrittenVariants,
  writtenVariantsSchema,
} from "@repo/contracts";
import type { z } from "zod";

export const defaultWriterModel = "claude-opus-5-5";

/** The provider couldn't be used: a refused key, or it's busy or down. */
export class WriterUnavailable extends Error {}

export type VariantWriter = {
  model: string;
  write(input: VariantWriterInput): Promise<WrittenVariants>;
};

// What the model returns; checked against the input afterwards.
const draftSchema = writtenVariantsSchema.pick({ variants: true });
type Draft = z.infer<typeof draftSchema>;

const system = `You write A/B test variants for a SaaS marketing site.

You get one section's text as fields in reading order. Each variant rewrites
those same fields to test one clear idea against the original: a sharper
promise, a different angle, a number, less friction. Make each variant test a
different idea, so the result teaches something.

Rules:
- Return every field you were given, with the same key, in the same order.
  Repeat a field unchanged when the idea doesn't need it changed.
- Keep each field about as long as the original, and keep its role: a heading
  stays a heading, a button label stays a short action.
- Keep facts as they are. Don't invent numbers, customers, prices or claims
  that aren't in the original text.
- Write in the original's language and voice. Plain words, no hype.
- Name each variant in two to four words, and give a one-sentence rationale.`;

function prompt(input: z.output<typeof variantWriterInputSchema>) {
  return [
    input.page ? `Page: ${input.page}` : null,
    `Write ${input.count} variant${input.count === 1 ? "" : "s"}.`,
    input.instruction
      ? `The admin asked for: ${input.instruction}`
      : "Choose the ideas most likely to lift sign-ups.",
    "Fields:",
    JSON.stringify(input.fields),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Keeps what the model returned honest: only keys that were sent, each
 * once, in the input's order; a missing or empty field keeps its original
 * text. Variants that change nothing are dropped.
 */
export function settle(
  input: z.output<typeof variantWriterInputSchema>,
  draft: Draft,
): WrittenVariant[] {
  const original = new Map(input.fields.map((field) => [field.key, field]));
  const variants: WrittenVariant[] = [];
  // Names become arm names next to "Control", so each must be distinct.
  const taken = new Set(["control"]);
  for (const variant of draft.variants.slice(0, input.count)) {
    const written = new Map(
      variant.fields
        .filter((field) => original.has(field.key))
        .map((field) => [field.key, field.text.trim()]),
    );
    const fields = input.fields.map(({ key, text }) => ({
      key,
      text: (written.get(key) || text).slice(0, variantWriterLimits.text),
    }));
    if (
      fields.every((field, index) => field.text === input.fields[index]?.text)
    )
      continue;
    let name = variant.name.trim().slice(0, 56);
    if (!name || taken.has(name.toLowerCase()))
      name = `${name || "Variant"} ${variants.length + 2}`.trim();
    taken.add(name.toLowerCase());
    variants.push({
      name,
      rationale: variant.rationale.trim().slice(0, 300),
      fields,
    });
  }
  return variants;
}

/** The Anthropic writer. `client` is for tests; production builds its own. */
export function createVariantWriter(options: {
  apiKey: string;
  model?: string;
  client?: Anthropic;
}): VariantWriter {
  const model = options.model ?? defaultWriterModel;
  const client = options.client ?? new Anthropic({ apiKey: options.apiKey });
  return {
    model,
    async write(raw) {
      const input = variantWriterInputSchema.parse(raw);
      const response = await client.beta.messages
        .parse({
          model,
          max_tokens: 16000,
          // A declined request is retried on the fallback the API picks.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: {
            effort: "medium",
            format: betaZodOutputFormat(draftSchema),
          },
          system,
          messages: [{ role: "user", content: prompt(input) }],
        })
        .catch((error: unknown) => {
          if (!(error instanceof Anthropic.APIError)) throw error;
          throw new WriterUnavailable(
            error.status === 401 || error.status === 403
              ? "Anthropic refused the API key. Check ANTHROPIC_API_KEY on the server."
              : error.status === 400 || error.status === 404
                ? `Anthropic didn't accept the request for ${model}. Check ANTHROPIC_MODEL on the server.`
                : "Anthropic is busy right now. Try again in a minute.",
          );
        });
      if (response.stop_reason === "refusal" || !response.parsed_output)
        return { variants: [], model: response.model };
      return {
        variants: settle(input, response.parsed_output),
        model: response.model,
      };
    },
  };
}
