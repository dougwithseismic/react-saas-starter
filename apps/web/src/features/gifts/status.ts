/*
 * Where a gift is, as its giver sees it on /gifts (PRD 121).
 */
import type { GiftPurchase } from "@repo/contracts";
import { formatDate } from "../billing/copy";

/** Where a gift is, for the person who gave it. */
export function giftStatus(
  gift: GiftPurchase,
  emails: boolean,
  at = new Date(),
) {
  if (gift.status === "pending")
    return { state: "waiting", label: "Confirming payment" } as const;
  if (gift.status === "failed")
    return { state: "failed", label: "Payment failed" } as const;
  if (gift.status === "expired")
    return { state: "failed", label: "Not paid" } as const;
  if (gift.status === "refunded")
    return { state: "refunded", label: "Refunded" } as const;
  if (gift.redeemedAt)
    return {
      state: "redeemed",
      label: `Redeemed ${formatDate(gift.redeemedAt)}`,
    } as const;
  if (gift.sentAt)
    return { state: "sent", label: `Sent ${formatDate(gift.sentAt)}` } as const;
  if (!emails)
    return { state: "waiting", label: "Send them the link" } as const;
  if (new Date(gift.sendAt) > at)
    return {
      state: "sent",
      label: `Sends ${formatDate(gift.sendAt)}`,
    } as const;
  return { state: "waiting", label: "Sending" } as const;
}
