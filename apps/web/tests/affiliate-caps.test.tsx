// Commission caps (PRD 138) in the web app: the group form, the words on
// the dashboard and the admin pages, and the partner page's line.
import {
  type AdminAffiliateDetail,
  type AffiliateGroup,
  type AffiliateOverview,
  affiliateTerms,
  type Commission,
} from "@repo/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  capsFromForm,
  GroupForm,
  historyCaps,
} from "../src/features/admin/affiliate-groups";
import { CapsPanel } from "../src/features/admin/affiliate-growth";
import {
  capFact,
  capReason,
  capsCopy,
  capsLine,
  commissionLabel,
  monthCopy,
  termsLines,
} from "../src/features/affiliates/copy";
import { AffiliateDetails } from "../src/features/affiliates/page";
import { programCaps } from "../src/features/site/blocks/pages/program";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: unknown }) => children,
}));

const both = { currency: "gbp", perCustomer: 5000, perMonth: 40000 };
const monthOnly = { currency: "gbp", perCustomer: null, perMonth: 50000 };

const group = (overrides: Partial<AffiliateGroup> = {}): AffiliateGroup => ({
  id: "group_1",
  slug: "creators",
  name: "Creators",
  description: "",
  rate: null,
  cookieDays: null,
  applications: "review",
  landingPath: "/",
  maxLinks: 10,
  couponDiscount: null,
  isDefault: false,
  archivedAt: null,
  members: 0,
  joinLink: "http://localhost:4300/affiliates?group=creators",
  effective: { commissionPercent: 20, commissionMonths: 12, cookieDays: 60 },
  ...overrides,
});

const commission = (overrides: Partial<Commission> = {}): Commission => ({
  id: "commission_1",
  affiliateId: "affiliate_1",
  organizationId: "org_1",
  invoiceId: "in_1",
  currency: "gbp",
  amountPaid: 10000,
  tax: 0,
  base: 10000,
  rateBasisPoints: 2000,
  earned: 1000,
  amount: 1000,
  refunded: 0,
  status: "pending",
  tag: null,
  earnedAt: "2026-12-03T12:00:00.000Z",
  approvesAt: "2027-01-02T12:00:00.000Z",
  approvedAt: null,
  reversedAt: null,
  payoutId: null,
  paidAt: null,
  paidBy: null,
  cap: null,
  ...overrides,
});

describe("cap words", () => {
  it("say what the caps are, and nothing when there are none", () => {
    expect(capsLine(both)).toBe(
      "You can earn up to £50.00 from each customer you refer, and up to £400.00 a calendar month. A commission past either limit is cut to what's left of it.",
    );
    expect(capsLine(monthOnly)).toBe(
      "You can earn up to £500.00 a calendar month. A commission past the limit is cut to what's left of it.",
    );
    expect(capsLine(null)).toBeNull();
    expect(
      capsLine({ currency: "gbp", perCustomer: null, perMonth: null }),
    ).toBeNull();
    expect(capsCopy(both)).toBe(
      "capped at £50.00 a customer and £400.00 a month",
    );
    expect(capsCopy(undefined)).toBeNull();
  });

  it("put the caps in the terms only when there are some", () => {
    const lines = termsLines({ ...affiliateTerms, caps: monthOnly });
    expect(lines[2]).toMatch(/^You can earn up to £500.00 a calendar month/);
    expect(termsLines(affiliateTerms)).toHaveLength(lines.length - 1);
  });

  it("give the reason a cap cut a commission", () => {
    const month = { kind: "month" as const, limit: 50000, uncapped: 2000 };
    expect(capReason(month, "gbp")).toBe(
      "This month's limit of £500.00 was reached",
    );
    expect(
      capFact({ kind: "customer", limit: 5000, uncapped: 2000 }, "gbp"),
    ).toBe(
      "This customer's limit of £50.00 was reached; it would have been £20.00",
    );
    expect(commissionLabel({ status: "reversed", earned: 0, cap: month })).toBe(
      "Capped",
    );
    expect(
      commissionLabel({ status: "reversed", earned: 500, cap: null }),
    ).toBe("Reversed");
    expect(monthCopy("2026-12")).toBe("December 2026");
  });

  it("on the partner page only when the default group has a cap", () => {
    expect(programCaps(affiliateTerms)).toBeNull();
    expect(programCaps({ ...affiliateTerms, caps: both })).toBe(
      "Commission is capped at £50 from each customer you refer and £400 in a calendar month.",
    );
  });
});

describe("the caps a group form sends", () => {
  it("leaves caps out when none were set and none are typed", () => {
    expect(capsFromForm("", " ", null)).toEqual({});
    expect(capsFromForm("", "", undefined)).toEqual({});
  });

  it("sends typed amounts in pence, blank as no cap", () => {
    expect(capsFromForm("50", "", null)).toEqual({
      caps: { perCustomer: 5000, perMonth: null },
    });
    expect(capsFromForm("", "1,250.50", null)).toEqual({
      caps: { perCustomer: null, perMonth: 125050 },
    });
  });

  it("removes caps a group had when both are cleared", () => {
    expect(capsFromForm("", "", both)).toEqual({ caps: null });
  });

  it("refuses 0, a minus and what isn't an amount", () => {
    expect(capsFromForm("0", "", null)).toEqual({
      problem:
        "Cap per referred customer: leave it blank for no cap, or above 0",
    });
    expect(capsFromForm("", "-5", null)).toEqual({
      problem: "Cap per month: Enter an amount, like 12.50",
    });
    expect(capsFromForm("12.345", "", null)).toMatchObject({
      problem: expect.stringMatching(/^Cap per referred customer/),
    });
  });

  it("sends caps from the form and fills it from the group", async () => {
    const onSubmit = vi.fn();
    const { unmount } = render(
      <GroupForm busy={false} submitLabel="Make group" onSubmit={onSubmit} />,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Name"), "Partners");
    await user.type(screen.getByLabelText(/^Slug/), "partners");
    await user.type(screen.getByLabelText(/Cap per referred customer/), "30");
    await user.type(screen.getByLabelText(/Cap per month/), "40");
    await user.click(screen.getByRole("button", { name: "Make group" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Partners",
        caps: { perCustomer: 3000, perMonth: 4000 },
      }),
    );
    unmount();

    const onSave = vi.fn();
    render(
      <GroupForm
        group={group({ caps: both })}
        busy={false}
        submitLabel="Save group"
        onSubmit={onSave}
      />,
    );
    expect(screen.getByLabelText(/Cap per referred customer/)).toHaveValue(
      "50.00",
    );
    expect(screen.getByLabelText(/Cap per month/)).toHaveValue("400.00");
    await user.clear(screen.getByLabelText(/Cap per month/));
    await user.type(screen.getByLabelText(/Cap per month/), "0");
    await user.click(screen.getByRole("button", { name: "Save group" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Cap per month: leave it blank for no cap, or above 0",
    );
    expect(onSave).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText(/Cap per month/));
    await user.clear(screen.getByLabelText(/Cap per referred customer/));
    await user.click(screen.getByRole("button", { name: "Save group" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ caps: null }),
    );
  });

  it("names the caps in the rate history, and when they went", () => {
    expect(historyCaps(both, null)).toBe(
      "Capped at £50.00 a customer and £400.00 a month",
    );
    expect(historyCaps(null, both)).toBe("No caps");
    expect(historyCaps(null, null)).toBeNull();
  });
});

describe("a capped commission", () => {
  it("shows the affiliate why, and what it would have been", () => {
    const overview: AffiliateOverview = {
      terms: { ...affiliateTerms, caps: both },
      affiliate: null,
      stats: null,
      commissions: [
        commission({
          id: "cut",
          cap: { kind: "customer", limit: 5000, uncapped: 2000 },
        }),
        commission({
          id: "nothing",
          earned: 0,
          amount: 0,
          status: "reversed",
          reversedAt: "2026-12-03T12:00:00.000Z",
          cap: { kind: "month", limit: 40000, uncapped: 2000 },
        }),
      ],
    };
    render(
      <AffiliateDetails
        overview={overview}
        program={undefined}
        onApply={vi.fn()}
        onSavePayout={vi.fn()}
      />,
    );
    expect(
      screen.getByText(/up to £50.00 from each customer you refer/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "This customer's limit of £50.00 was reached; it would have been £20.00",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "This month's limit of £400.00 was reached; it would have been £20.00",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Capped · earned/)).toBeInTheDocument();
  });
});

describe("an affiliate's caps in admin", () => {
  const detail = (
    overrides: Partial<AdminAffiliateDetail> = {},
  ): AdminAffiliateDetail => ({
    affiliate: {
      id: "affiliate_1",
      userId: "user_1",
      name: "Ada",
      email: "ada@example.com",
      status: "approved",
      code: "ada-1f2e3d",
      link: "http://localhost:4300/?ref=ada-1f2e3d",
      website: null,
      pitch: "A newsletter.",
      payoutMethod: "wise",
      appliedAt: "2026-09-01T00:00:00.000Z",
      decidedAt: "2026-09-02T00:00:00.000Z",
      group: { id: "group_1", slug: "partners", name: "Partners" },
      stats: {
        visits: 0,
        signups: 0,
        customers: 0,
        earnings: [],
        lastEarnedAt: null,
      },
      commissionPercent: 20,
      customRate: false,
      openFlags: 0,
    },
    rate: {
      commissionPercent: 20,
      commissionMonths: null,
      custom: false,
      source: "group",
      changedAt: null,
      changedBy: null,
    },
    rateHistory: [],
    flags: [],
    tags: [],
    links: [],
    ...overrides,
  });

  it("shows nothing without caps or capped commissions", () => {
    const { container } = render(<CapsPanel detail={detail()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the room left this month and on each customer", () => {
    render(
      <CapsPanel
        detail={detail({
          caps: both,
          capRoom: {
            currency: "gbp",
            month: "2026-12",
            perMonth: { limit: 40000, earned: 35000, left: 5000 },
            customers: [
              {
                customer: { id: "user_lee", name: "Lee" },
                limit: 5000,
                earned: 5000,
                left: 0,
              },
              {
                customer: { id: "user_mo", name: "Mo" },
                limit: 5000,
                earned: 1200,
                left: 3800,
              },
            ],
          },
          capped: [
            commission({
              earned: 500,
              amount: 500,
              cap: { kind: "customer", limit: 5000, uncapped: 2000 },
            }),
          ],
        })}
      />,
    );
    expect(
      screen.getByText(
        "Partners: capped at £50.00 a customer and £400.00 a month.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "December 2026: £350.00 earned of £400.00, £50.00 left.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Lee")).toBeInTheDocument();
    expect(
      screen.getByText("£50.00 earned of £50.00 · £0.00 left"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("£12.00 earned of £50.00 · £38.00 left"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /This customer's limit of £50.00 was reached; it would have been £20.00/,
      ),
    ).toBeInTheDocument();
  });
});
