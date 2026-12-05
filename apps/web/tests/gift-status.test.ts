import type { GiftPurchase } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { giftStatus } from "../src/features/gifts/status";

const at = new Date("2026-12-04T12:00:00.000Z");
const gift = (changes: Partial<GiftPurchase> = {}): GiftPurchase => ({
  id: "gift_1",
  plan: "pro",
  months: 3,
  status: "paid",
  amount: 3600,
  currency: "gbp",
  recipientEmail: "ada@example.com",
  recipientName: null,
  fromName: "Sam",
  message: null,
  sendAt: "2026-12-04T09:00:00.000Z",
  sentAt: null,
  redeemedAt: null,
  redeemUrl: "https://example.com/gift/gift_1.sig",
  createdAt: "2026-12-04T09:00:00.000Z",
  ...changes,
});

// Where a gift is, as its giver sees it on /gifts (PRD 121).
describe("gift status", () => {
  it("says a payment is being confirmed, failed or never came", () => {
    expect(giftStatus(gift({ status: "pending" }), true, at).label).toBe(
      "Confirming payment",
    );
    expect(giftStatus(gift({ status: "failed" }), true, at).state).toBe(
      "failed",
    );
    expect(giftStatus(gift({ status: "expired" }), true, at).label).toBe(
      "Not paid",
    );
  });
  it("puts refunded and redeemed before anything about sending", () => {
    expect(
      giftStatus(
        gift({ status: "refunded", redeemedAt: at.toISOString() }),
        true,
        at,
      ).label,
    ).toBe("Refunded");
    expect(
      giftStatus(gift({ redeemedAt: at.toISOString() }), true, at).state,
    ).toBe("redeemed");
  });
  it("asks the giver to send the link while the site can't email", () => {
    expect(giftStatus(gift(), false, at).label).toBe("Send them the link");
  });
  it("says when an email went, will go, or is going", () => {
    expect(
      giftStatus(gift({ sentAt: at.toISOString() }), true, at).label,
    ).toMatch(/^Sent /);
    expect(
      giftStatus(gift({ sendAt: "2026-12-25T09:00:00.000Z" }), true, at).label,
    ).toMatch(/^Sends /);
    expect(giftStatus(gift(), true, at).label).toBe("Sending");
  });
});
