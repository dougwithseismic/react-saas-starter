import {
  newsletterImportKinds,
  newsletterImportPlatforms,
  postStatuses,
  siteLanguageCodeSchema,
  welcomeEmailIdSchema,
} from "@repo/contracts";
import { z } from "zod";

/** Admin → Newsletter keeps its search, status tab and page in the URL. */
export const newsletterPostsSearch = z.object({
  q: z.string().max(100).optional().catch(undefined),
  status: z.enum(postStatuses).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});
export type NewsletterPostsSearch = z.infer<typeof newsletterPostsSearch>;

/** The editor's right-hand panel, and what its preview shows. */
export const postPanels = [
  "settings",
  "preview",
  "translations",
  "results",
] as const;
export type PostPanel = (typeof postPanels)[number];
export const newsletterPostSearch = z.object({
  panel: z.enum(postPanels).optional().catch(undefined),
  view: z.enum(["email", "web"]).optional().catch(undefined),
  /** The email's free copy (stops at the paywall break) or the whole post. */
  copy: z.enum(["full", "free"]).optional().catch(undefined),
  /** The translation open in the Translations panel (part C2). */
  language: siteLanguageCodeSchema.optional().catch(undefined),
});
export type NewsletterPostSearch = z.infer<typeof newsletterPostSearch>;

/** Admin → Newsletter → Sending: the suppressions list's page. */
export const newsletterSendingSearch = z.object({
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});

/** Admin → Newsletter → Grow: the welcome email open in its editor. */
export const newsletterGrowSearch = z.object({
  email: welcomeEmailIdSchema.optional().catch(undefined),
});
export type NewsletterGrowSearch = z.infer<typeof newsletterGrowSearch>;

/** Admin → Newsletter → Import (part C1): where from, and what. */
export const newsletterImportSearch = z.object({
  platform: z.enum(newsletterImportPlatforms).optional().catch(undefined),
  kind: z.enum(newsletterImportKinds).optional().catch(undefined),
});
export type NewsletterImportSearch = z.infer<typeof newsletterImportSearch>;

/** The "Manage what you get" link in every email carries its token. */
export const newsletterPreferencesSearch = z.object({
  token: z.string().max(200).optional().catch(undefined),
});
