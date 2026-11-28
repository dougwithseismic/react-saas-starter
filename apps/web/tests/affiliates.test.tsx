import {
  type AffiliateOverview,
  affiliateTerms,
  type Commission,
} from "@repo/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  formatMoney,
  previousMonth,
  termsLines,
} from "../src/features/affiliates/copy";
import { AffiliateDetails } from "../src/features/affiliates/page";
import {
  captureReferral,
  sendReferralVisit,
} from "../src/features/affiliates/referral";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("referral links", () => {
  function setup(href: string, accepted = true) {
    const history = { state: { key: "k" }, replaceState: vi.fn() };
    const send = vi.fn().mockResolvedValue(accepted);
    const track = vi.fn();
    const code = captureReferral({ location: { href }, history, send, track });
    return { code, history, send, track };
  }

  it("records the visit and takes ref out of the address", async () => {
    const { code, history, send, track } = setup(
      "http://localhost:4300/sign-up?plan=pro&ref=Ada-1f2e3d#top",
    );
    expect(code).toBe("Ada-1f2e3d");
    expect(history.replaceState).toHaveBeenCalledWith(
      { key: "k" },
      "",
      "/sign-up?plan=pro#top",
    );
    expect(send).toHaveBeenCalledWith("Ada-1f2e3d");
    await flush();
    expect(track).toHaveBeenCalledWith("affiliate_referral_visit");
  });

  it("tracks nothing when the code isn't a live affiliate's", async () => {
    const { track } = setup("http://localhost:4300/?ref=nobody", false);
    await flush();
    expect(track).not.toHaveBeenCalled();
  });

  it("leaves addresses without ref alone and ignores empty codes", () => {
    const plain = setup("http://localhost:4300/account?tab=1");
    expect(plain.code).toBeNull();
    expect(plain.history.replaceState).not.toHaveBeenCalled();
    const empty = setup("http://localhost:4300/?ref=");
    expect(empty.code).toBeNull();
    expect(empty.history.replaceState).toHaveBeenCalledWith(
      { key: "k" },
      "",
      "/",
    );
    expect(empty.send).not.toHaveBeenCalled();
  });

  it("posts the code to the server", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ accepted: true }));
    await expect(sendReferralVisit("ada-1f2e3d")).resolves.toBe(true);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("/api/affiliates/visits");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ code: "ada-1f2e3d" }));
  });
});

describe("terms", () => {
  it("say the rate, the months, the cookie, the window and the minimum", () => {
    const lines = termsLines(affiliateTerms);
    expect(lines[0]).toBe(
      "20% of what each customer you refer pays, after tax.",
    );
    expect(lines[1]).toBe(
      "For the first 12 months after the customer's first payment.",
    );
    expect(lines.join(" ")).toContain("60 days");
    expect(lines.join(" ")).toContain("30 days");
    expect(lines.join(" ")).toMatch(/\$50\.00/);
    expect(termsLines({ ...affiliateTerms, commissionMonths: null })[1]).toBe(
      "For as long as the customer keeps paying.",
    );
  });

  it("show amounts in the units Stripe counts", () => {
    // Stripe sends ISK with two decimals that are always 00.
    expect(formatMoney(50000, "isk")).toMatch(/\b500\b/);
    expect(formatMoney(50000, "isk")).not.toMatch(/50,000/);
    expect(formatMoney(8400, "jpy")).toMatch(/8,400/);
    expect(formatMoney(8400, "usd")).toBe("$84.00");
  });

  it("default the statement to last month", () => {
    expect(previousMonth("2026-11")).toBe("2026-10");
    expect(previousMonth("2027-01")).toBe("2026-12");
  });
});

const commission = (overrides: Partial<Commission> = {}): Commission => ({
  id: "commission_1",
  affiliateId: "affiliate_1",
  organizationId: "org_1",
  invoiceId: "in_1",
  currency: "usd",
  amountPaid: 12000,
  tax: 2000,
  base: 10000,
  rateBasisPoints: 2000,
  earned: 2000,
  amount: 2000,
  refunded: 0,
  status: "paid",
  earnedAt: "2026-09-10T12:00:00.000Z",
  approvesAt: "2026-10-10T12:00:00.000Z",
  approvedAt: "2026-10-10T12:00:00.000Z",
  reversedAt: null,
  payoutId: "payout_1",
  paidAt: "2026-11-02T09:00:00.000Z",
  paidBy: { id: "user_admin", name: "Grace" },
  tag: null,
  ...overrides,
});
const overview = (
  overrides: Partial<AffiliateOverview> = {},
): AffiliateOverview => ({
  terms: affiliateTerms,
  affiliate: null,
  stats: null,
  commissions: [],
  ...overrides,
});
const approved: NonNullable<AffiliateOverview["affiliate"]> = {
  id: "affiliate_1",
  status: "approved",
  code: "ada-1f2e3d",
  link: "http://localhost:4300/?ref=ada-1f2e3d",
  website: null,
  pitch: "A newsletter for bookkeepers.",
  payoutMethod: "wise",
  payoutDetails: "ada@example.com",
  appliedAt: "2026-09-01T00:00:00.000Z",
  decidedAt: "2026-09-02T00:00:00.000Z",
  group: { id: "default", slug: "default", name: "Everyone" },
  shortLink: "http://localhost:4300/r/ada-1f2e3d",
};

describe("the affiliate page", () => {
  it("checks an application before sending it", async () => {
    const onApply = vi.fn();
    render(
      <AffiliateDetails
        overview={overview()}
        onApply={onApply}
        onSavePayout={vi.fn()}
      />,
    );
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Apply to the program" }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Say how you'll share it",
    );
    expect(onApply).not.toHaveBeenCalled();
    await user.type(
      screen.getByLabelText("How will you share it?"),
      "A newsletter for bookkeepers.",
    );
    await user.selectOptions(screen.getByLabelText("Payout method"), "wise");
    await user.type(screen.getByLabelText("Payout details"), "ada@example.com");
    await user.click(
      screen.getByRole("button", { name: "Apply to the program" }),
    );
    expect(onApply).toHaveBeenCalledWith({
      website: "",
      pitch: "A newsletter for bookkeepers.",
      payoutMethod: "wise",
      payoutDetails: "ada@example.com",
    });
  });

  it("shows an approved affiliate their link, numbers and payouts", () => {
    render(
      <AffiliateDetails
        overview={overview({
          affiliate: approved,
          stats: {
            visits: 41,
            signups: 6,
            customers: 2,
            earnings: [
              { currency: "usd", pending: 1500, approved: 0, paid: 2000 },
            ],
            lastEarnedAt: "2026-10-01T00:00:00.000Z",
          },
          commissions: [commission()],
        })}
        onApply={vi.fn()}
        onSavePayout={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("Link to share")).toHaveValue(
      "http://localhost:4300/r/ada-1f2e3d",
    );
    expect(screen.getByText("Group: Everyone")).toBeInTheDocument();
    expect(screen.getByText("41")).toBeInTheDocument();
    expect(screen.getByText("Paying customers")).toBeInTheDocument();
    expect(screen.getByText("$15.00")).toBeInTheDocument();
    expect(screen.getByText(/by Grace/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Apply to the program" }),
    ).toBeNull();
    expect(screen.getByLabelText("Payout details")).toHaveValue(
      "ada@example.com",
    );
  });

  it("tells someone waiting for a decision where they stand", () => {
    render(
      <AffiliateDetails
        overview={overview({
          affiliate: {
            ...approved,
            status: "applied",
            code: null,
            link: null,
            shortLink: null,
          },
          stats: {
            visits: 0,
            signups: 0,
            customers: 0,
            earnings: [],
            lastEarnedAt: null,
          },
        })}
        onApply={vi.fn()}
        onSavePayout={vi.fn()}
      />,
    );
    expect(screen.getByText("Waiting for a decision")).toBeInTheDocument();
    expect(screen.queryByLabelText("Link to share")).toBeNull();
    expect(screen.queryByText("Your numbers")).toBeNull();
  });
});
