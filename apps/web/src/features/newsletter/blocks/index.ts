/*
 * The newsletter's blocks (PRD 100, parts A and C2) and the Post blocks
 * (PRD 156, part B), by the names pages store (siteBlockNames in
 * packages/contracts).
 */
import type { UserComponent } from "@craftjs/core";
import { postPieceBlockNames } from "@repo/contracts";
import { NewsletterArchive } from "./archive";
import { PostAuthors, PostBody, PostComments, PostTopics } from "./pieces";
import { NewsletterPost } from "./post";
import { NewsletterRecommendations } from "./recommendations";
import { NewsletterSignup } from "./signup";

export const newsletterBlockNames = [
  "NewsletterPost",
  "NewsletterArchive",
  "NewsletterSignup",
  "NewsletterRecommendations",
  ...postPieceBlockNames,
] as const;

export const newsletterBlocks: Record<
  (typeof newsletterBlockNames)[number],
  UserComponent<never>
> = {
  NewsletterPost: NewsletterPost as UserComponent<never>,
  NewsletterArchive: NewsletterArchive as UserComponent<never>,
  NewsletterSignup: NewsletterSignup as UserComponent<never>,
  NewsletterRecommendations: NewsletterRecommendations as UserComponent<never>,
  PostAuthors: PostAuthors as UserComponent<never>,
  PostTopics: PostTopics as UserComponent<never>,
  PostBody: PostBody as UserComponent<never>,
  PostComments: PostComments as UserComponent<never>,
};
