import { z } from "zod";

/* Custom code (PRD 80): site-wide and per page, on the live site only. */
export const siteCodeLimits = { code: 20_000 };

export const codeSchema = z.string().max(siteCodeLimits.code);

export const siteCodeInputSchema = z.object({
  headCode: codeSchema,
  bodyEndCode: codeSchema,
});
export type SiteCodeInput = z.infer<typeof siteCodeInputSchema>;
export const siteCodeSchema = siteCodeInputSchema.extend({
  updatedAt: z.string().nullable(),
});
export type SiteCode = z.infer<typeof siteCodeSchema>;

/**
 * The comments custom code sits between in a live page's HTML, so the
 * browser can find a page's head code and swap it on the next page.
 */
export const siteCodeMarkers = {
  siteHead: "site-code",
  pageHead: "page-code",
  siteBodyEnd: "site-code-end",
} as const;

/** What a live site page adds to its HTML. */
export const pageCodeSchema = z.object({
  siteHead: z.string(),
  siteBodyEnd: z.string(),
  pageHead: z.string(),
});
export type PageCode = z.infer<typeof pageCodeSchema>;
