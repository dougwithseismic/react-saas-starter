// Recommendations (PRD 100, part C2): other newsletters the creator vouches
// for, kept in Admin → Newsletter → Grow. Readers see them in the
// Newsletter recommendations block and after they subscribe, each link
// through this site's own address so its clicks are counted (people, not
// link scanners), then on to the newsletter.

import { z } from "zod";
import { isMarkdownImageSrc } from "./markdown.js";

export const recommendationLimits = {
  /** Recommendations a newsletter keeps. */
  count: 12,
  name: 80,
  description: 200,
  url: 500,
  /** Shown after someone subscribes. */
  afterSignup: 3,
} as const;

/** A newsletter's own address, https only. */
const recommendationUrlSchema = z
  .string()
  .trim()
  .max(recommendationLimits.url)
  .pipe(
    z.url({
      protocol: /^https$/,
      error: "Use the newsletter's https:// address",
    }),
  );

const imageSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (src) => src === "" || isMarkdownImageSrc(src),
    "Use an image from the media library or an https:// address",
  );

export const recommendationInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name the newsletter")
    .max(recommendationLimits.name),
  url: recommendationUrlSchema,
  description: z
    .string()
    .trim()
    .max(recommendationLimits.description)
    .default(""),
  image: imageSchema.default(""),
});
export type RecommendationInput = z.input<typeof recommendationInputSchema>;

/** A recommendation as Admin → Newsletter → Grow lists it. */
export const adminRecommendationSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  description: z.string(),
  image: z.string(),
  position: z.number().int(),
  /** Readers who clicked through, scanners left out. */
  clicks: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AdminRecommendation = z.infer<typeof adminRecommendationSchema>;

export const adminRecommendationListSchema = z.object({
  recommendations: z.array(adminRecommendationSchema),
  max: z.number().int(),
});

export const recommendationOrderSchema = z.object({
  ids: z.array(z.string().min(1).max(200)).max(recommendationLimits.count),
});

/** A recommendation as a reader sees it. */
export const publicRecommendationSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  image: z.string(),
  /** The newsletter's host, like example.com, shown under its name. */
  host: z.string(),
  /** Through this site, which counts the click. */
  href: z.string(),
});
export type PublicRecommendation = z.infer<typeof publicRecommendationSchema>;

export const publicRecommendationListSchema = z.object({
  recommendations: z.array(publicRecommendationSchema),
});

/** Where a reader's click goes first: counted here, then on. */
export const recommendationHref = (id: string) =>
  `/api/newsletter/recommendations/${encodeURIComponent(id)}/go`;

/** "example.com" from https://www.example.com/newsletter. */
export function recommendationHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
