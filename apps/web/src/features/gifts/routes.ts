/*
 * The gift pages (PRD 121): /gift to buy one, /gifts for the giver's own,
 * and /gift/<token>, the link the recipient redeems. The server sends them
 * the plain shell (the link is a secret, the rest a person's own), so each
 * loader fetches the site's frame and the page's data for one draw.
 */
import { giftMonthsSchema, paidPlanIdSchema } from "@repo/contracts";
import { z } from "zod";
import { queryClient } from "../../lib/query-client";
import { loadCartChrome } from "../store/cart/routes";
import { giftOffersOptions, giftViewOptions, myGiftsOptions } from "./queries";

export const giftBuySearch = z.object({
  plan: paidPlanIdSchema.optional().catch(undefined),
  months: z.coerce.number().pipe(giftMonthsSchema).optional().catch(undefined),
});
export type GiftBuySearch = z.infer<typeof giftBuySearch>;

export const myGiftsSearch = z.object({
  /** Set by Stripe's return: the gift just bought, thanked for. */
  gift: z.string().max(64).optional().catch(undefined),
});

/** The frame and what can be given. */
export async function loadGiftBuy() {
  await Promise.all([
    loadCartChrome(),
    queryClient.ensureQueryData(giftOffersOptions).catch(() => null),
  ]);
}

/** The frame and the giver's gifts. */
export async function loadMyGifts() {
  await Promise.all([
    loadCartChrome(),
    queryClient.ensureQueryData(myGiftsOptions).catch(() => null),
  ]);
}

/** The frame and the gift; the page says so itself if the link doesn't hold. */
export async function loadGiftView(token: string) {
  await Promise.all([
    loadCartChrome(),
    queryClient.ensureQueryData(giftViewOptions(token)).catch(() => null),
  ]);
}
