/*
 * Campaigns (PRD 145, part C): one email to a segment of people (PRD 123,
 * part B), now or at a set time, started from a template. A campaign is a
 * newsletter post of kind `campaign`, so it goes through the newsletter's
 * queue and its results are the newsletter's. It reaches only confirmed
 * newsletter subscribers: the people who agreed to marketing email.
 */
import { z } from "zod";
import {
  postCreateSchema,
  postStatuses,
  sendSummarySchema,
} from "./newsletter.js";

export const campaignCreateSchema = z.strictObject({
  title: postCreateSchema.shape.title,
  /** The segment it goes to; it can be picked later, before it's sent. */
  segmentId: z.string().min(1).max(200).nullable().default(null),
  /** A template's subject line, preview line and words. */
  start: postCreateSchema.shape.start,
});
export type CampaignCreate = z.infer<typeof campaignCreateSchema>;

const segmentRefSchema = z.object({ id: z.string(), name: z.string() });

export const campaignRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.enum(postStatuses),
  /** Null until one is picked, or once it's deleted. */
  segment: segmentRefSchema.nullable(),
  scheduledAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  send: sendSummarySchema.nullable(),
  /** Opens (privacy opens included), unique clickers and unsubscribes. */
  opens: z.number().int(),
  clicks: z.number().int(),
  unsubscribes: z.number().int(),
});
export type CampaignRow = z.infer<typeof campaignRowSchema>;

export const campaignListSchema = z.object({
  campaigns: z.array(campaignRowSchema),
});
export type CampaignList = z.infer<typeof campaignListSchema>;

/** Why someone in the segment is left out. */
export const leftOutReasons = [
  "not_subscribed",
  "unconfirmed",
  "unsubscribed",
  "suppressed",
] as const;
export type LeftOutReason = (typeof leftOutReasons)[number];
export const leftOutReasonLabels: Record<LeftOutReason, string> = {
  not_subscribed:
    "haven't agreed to marketing email: they have an account but don't subscribe to the newsletter",
  unconfirmed: "signed up but never confirmed their address",
  unsubscribed: "unsubscribed",
  suppressed: "whose address bounced, or who marked an email as spam",
};

/** How many a sample of who it reaches shows. */
export const campaignSampleSize = 10;

/** Who a campaign reaches now, and who in its segment it leaves out. */
export const campaignReachSchema = z.object({
  segment: segmentRefSchema.nullable(),
  /** Confirmed subscribers in the segment: exactly who it goes to now. */
  total: z.number().int(),
  /** The first few of them, by address, with an account's name. */
  sample: z.array(z.object({ email: z.string(), name: z.string().nullable() })),
  /** People in the segment it leaves out, by why; reasons with none left off. */
  leftOut: z.array(
    z.object({ reason: z.enum(leftOutReasons), count: z.number().int() }),
  ),
});
export type CampaignReach = z.infer<typeof campaignReachSchema>;
