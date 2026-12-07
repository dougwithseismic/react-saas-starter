/*
 * A pricing card's plan, kept through sign-up into checkout (PRD 125): the
 * card's address, what the sign-up and onboarding pages read back from the
 * redirect, why Billing can or can't open that checkout on arrival, and
 * the tab's own mark that lets it open by itself.
 */
import {
  type BillingSubscription,
  type BillingSummary,
  entitlementsFor,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  checkoutBlocker,
  checkoutMarkLife,
  goesToSignUp,
  markCheckout,
  opensCheckout,
  pickedPlan,
  planCheckoutOf,
  planCheckoutPath,
  signUpFor,
  takeCheckoutMark,
} from "../src/features/billing/plan-checkout";

const summary = (overrides: Partial<BillingSummary> = {}): BillingSummary => ({
  enabled: true,
  organization: { id: "org_1", name: "Acme" },
  canManage: true,
  plan: "free",
  entitlements: entitlementsFor("free"),
  subscription: null,
  paymentFailed: false,
  hasBillingAccount: false,
  trialAvailable: true,
  purchasable: ["pro", "team"],
  checkoutPrices: [
    { plan: "pro", interval: "month" },
    { plan: "pro", interval: "year" },
    { plan: "team", interval: "month" },
  ],
  yearly: null,
  seats: {
    pricing: "flat",
    used: 1,
    invited: 0,
    limit: 1,
    enforced: true,
    paid: null,
    gaveUp: false,
    lastChange: null,
  },
  ...overrides,
});
const active: BillingSubscription = {
  plan: "pro",
  interval: "month",
  status: "active",
  cancelAtPeriodEnd: false,
  cancelAt: null,
  currentPeriodEnd: "2026-12-01T00:00:00.000Z",
  trialEnd: null,
  endedAt: null,
  cancellationReason: null,
  paymentFailedAt: null,
};

describe("a pricing card's checkout address", () => {
  it("is Billing with the plan, and the period only when yearly", () => {
    expect(planCheckoutPath("pro")).toBe("/organisation/billing?plan=pro");
    expect(planCheckoutPath("pro", "year")).toBe(
      "/organisation/billing?plan=pro&interval=year",
    );
    expect(signUpFor(planCheckoutPath("team", "year"))).toBe(
      "/sign-up?redirect=%2Forganisation%2Fbilling%3Fplan%3Dteam%26interval%3Dyear",
    );
  });

  it("replaces only a button that goes to sign-up", () => {
    expect(goesToSignUp("/sign-up")).toBe(true);
    expect(goesToSignUp("/sign-up?ref=x")).toBe(true);
    expect(goesToSignUp("/sign-up#top")).toBe(true);
    for (const href of [undefined, "", "/sign-upx", "/contact", "/sign-in"])
      expect(goesToSignUp(href), String(href)).toBe(false);
  });

  it("is read back from the redirect through sign-up and onboarding", () => {
    expect(
      planCheckoutOf("/organisation/billing?plan=pro&interval=year"),
    ).toEqual({ plan: "pro", interval: "year" });
    expect(planCheckoutOf("/organisation/billing?plan=team")).toEqual({
      plan: "team",
      interval: "month",
    });
    // A period it doesn't know is monthly, as Billing reads it.
    expect(
      planCheckoutOf("/organisation/billing?plan=pro&interval=weekly"),
    ).toEqual({ plan: "pro", interval: "month" });
    for (const redirect of [
      undefined,
      null,
      "",
      "/organisation/billing",
      "/organisation/billing?plan=free",
      "/organisation/members?plan=pro",
      "https://evil.example/organisation/billing?plan=pro",
      "//evil.example/organisation/billing?plan=pro",
      "/\t/evil.example/organisation/billing?plan=pro",
    ])
      expect(planCheckoutOf(redirect), String(redirect)).toBeNull();
  });

  it("names the plan as picked", () => {
    expect(pickedPlan("pro", "month")).toBe("Pro");
    expect(pickedPlan("team", "year")).toBe("Team, billed yearly");
  });
});

describe("whether Billing opens the picked checkout on arrival", () => {
  it("opens it at the picked period when checkout sells it", () => {
    expect(checkoutBlocker(summary(), "pro", "year")).toBeNull();
    expect(checkoutBlocker(summary(), "team", "month")).toBeNull();
    expect(opensCheckout(summary(), "pro", "year")).toBe(true);
  });

  it("never swaps the period: says so, and shows the plans", () => {
    expect(checkoutBlocker(summary(), "team", "year")).toBe(
      "Team isn't sold yearly here. Choose it below.",
    );
    expect(
      checkoutBlocker(
        summary({ checkoutPrices: [{ plan: "pro", interval: "year" }] }),
        "pro",
        "month",
      ),
    ).toBe("Pro isn't sold monthly here. Choose it below.");
    expect(
      checkoutBlocker(summary({ purchasable: ["pro"] }), "team", "month"),
    ).toBe("Team isn't for sale here yet.");
  });

  it("says why in the buyer's words when it can't", () => {
    expect(
      checkoutBlocker(
        summary({ enabled: false, purchasable: [] }),
        "pro",
        "year",
      ),
    ).toBe(
      "Payments aren't connected on this site yet, so Pro can't be bought here today.",
    );
    expect(checkoutBlocker(summary({ plan: "pro" }), "pro", "month")).toBe(
      "Acme is already on Pro.",
    );
    expect(checkoutBlocker(summary({ canManage: false }), "pro", "month")).toBe(
      "Only the workspace's owners and admins can change its plan.",
    );
    expect(
      checkoutBlocker(
        summary({ plan: "team", subscription: { ...active, plan: "team" } }),
        "pro",
        "month",
      ),
    ).toBe("To change plans, use Manage billing.");
  });

  it("never opens one for the read-only demo account", () => {
    expect(checkoutBlocker(summary(), "pro", "year", true)).toBe(
      "The demo account is read-only, so it can't buy a plan. Sign up to try one.",
    );
    expect(opensCheckout(summary(), "pro", "year", true)).toBe(false);
  });
});

/** A tab's sessionStorage, in memory. */
function tab(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, String(value));
    },
  };
}

describe("the tab's mark that Billing may open the checkout by itself", () => {
  const at = Date.parse("2026-12-07T10:00:00Z");

  it("is set by this tab's card or workspace step, and opens one checkout", () => {
    const storage = tab();
    markCheckout("pro", "year", storage, at);
    expect(takeCheckoutMark("pro", "year", storage, at + 5 * 60_000)).toBe(
      true,
    );
    // Used up: a reload, or the address bookmarked, asks with a button.
    expect(takeCheckoutMark("pro", "year", storage, at + 6 * 60_000)).toBe(
      false,
    );
  });

  it("isn't there for a link from an email or a bookmark", () => {
    expect(takeCheckoutMark("pro", "year", tab(), at)).toBe(false);
  });

  it("must be the same plan and period", () => {
    for (const [plan, interval] of [
      ["team", "year"],
      ["pro", "month"],
    ] as const) {
      const storage = tab();
      markCheckout("pro", "year", storage, at);
      expect(takeCheckoutMark(plan, interval, storage, at)).toBe(false);
      // A mismatch uses it up too.
      expect(takeCheckoutMark("pro", "year", storage, at)).toBe(false);
    }
  });

  it("goes stale after an hour, and ignores a mark from the future or garbage", () => {
    const stale = tab();
    markCheckout("pro", "month", stale, at);
    expect(takeCheckoutMark("pro", "month", stale, at + checkoutMarkLife)).toBe(
      false,
    );
    const ahead = tab();
    markCheckout("pro", "month", ahead, at + 60_000);
    expect(takeCheckoutMark("pro", "month", ahead, at)).toBe(false);
    const junk = tab();
    junk.setItem("plan-checkout", "{not json");
    expect(takeCheckoutMark("pro", "month", junk, at)).toBe(false);
    junk.setItem(
      "plan-checkout",
      JSON.stringify({ plan: "pro", interval: "month", at: "now" }),
    );
    expect(takeCheckoutMark("pro", "month", junk, at)).toBe(false);
  });

  it("asks with a button when storage is refused", () => {
    const refused = tab();
    refused.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    refused.getItem = () => {
      throw new Error("SecurityError");
    };
    expect(() => markCheckout("pro", "year", refused, at)).not.toThrow();
    expect(takeCheckoutMark("pro", "year", refused, at)).toBe(false);
    expect(takeCheckoutMark("pro", "year", null, at)).toBe(false);
  });
});
