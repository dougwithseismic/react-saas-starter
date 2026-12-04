/*
 * The newsletter's blocks (PRD 100, parts A and C2), by the names pages store
 * (siteBlockNames in packages/contracts).
 */
import type { UserComponent } from "@craftjs/core";
import { NewsletterArchive } from "./archive";
import { NewsletterPost } from "./post";
import { NewsletterRecommendations } from "./recommendations";
import { NewsletterSignup } from "./signup";

export const newsletterBlockNames = [
  "NewsletterPost",
  "NewsletterArchive",
  "NewsletterSignup",
  "NewsletterRecommendations",
] as const;

export const newsletterBlocks: Record<
  (typeof newsletterBlockNames)[number],
  UserComponent<never>
> = {
  NewsletterPost: NewsletterPost as UserComponent<never>,
  NewsletterArchive: NewsletterArchive as UserComponent<never>,
  NewsletterSignup: NewsletterSignup as UserComponent<never>,
  NewsletterRecommendations: NewsletterRecommendations as UserComponent<never>,
};
