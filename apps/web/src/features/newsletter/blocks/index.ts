/*
 * The newsletter's blocks (PRD 100, part A), by the names pages store
 * (siteBlockNames in packages/contracts).
 */
import type { UserComponent } from "@craftjs/core";
import { NewsletterArchive } from "./archive";
import { NewsletterPost } from "./post";
import { NewsletterSignup } from "./signup";

export const newsletterBlockNames = [
  "NewsletterPost",
  "NewsletterArchive",
  "NewsletterSignup",
] as const;

export const newsletterBlocks: Record<
  (typeof newsletterBlockNames)[number],
  UserComponent<never>
> = {
  NewsletterPost: NewsletterPost as UserComponent<never>,
  NewsletterArchive: NewsletterArchive as UserComponent<never>,
  NewsletterSignup: NewsletterSignup as UserComponent<never>,
};
