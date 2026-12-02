import {
  type AdminAffiliateDetail,
  type AffiliateDashboard,
  type AffiliateFlag,
  type AffiliateOverview,
  affiliateTerms,
} from "@repo/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  AffiliateDetailView,
  FlagRow,
} from "../src/features/admin/affiliate-growth";
import { formatDate } from "../src/features/affiliates/copy";
import { buildLink, percentOf } from "../src/features/affiliates/dashboard";
import { AffiliateDetails } from "../src/features/affiliates/page";
import { captureReferral } from "../src/features/affiliates/referral";
import { programFacts } from "../src/features/site/blocks/pages/program";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: unknown }) => children,
}));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useMutation: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  // Panels that load their own data (coupon codes) stay empty here.
  useQuery: () => ({ data: undefined }),
}));

const days = ["2026-11-26", "2026-11-27", "2026-11-28"];
const dashboard = (
  overrides: Partial<AffiliateDashboard> = {},
): AffiliateDashboard => ({
  days,
  visits: { total: 40, values: [10, 10, 20] },
  signups: { total: 4, values: [1, 1, 2] },
  customers: { total: 1, values: [0, 0, 1] },
  earnings: [{ currency: "usd", total: 2000, values: [0, 0, 2000] }],
  conversion: { visitToSignup: 0.1, signupToPaid: 0.25 },
  balances: [{ currency: "usd", pending: 2000, approved: 500, paid: 0 }],
  nextPayoutAt: "2026-12-01T00:00:00.000Z",
  rate: {
    commissionPercent: 30,
    commissionMonths: null,
    custom: true,
    source: "affiliate",
    changedAt: "2026-11-01T00:00:00.000Z",
    changedBy: { id: "admin", name: "Grace" },
  },
  tags: [
    {
      tag: "newsletter",
      visits: 30,
      signups: 3,
      customers: 1,
      earnings: [{ currency: "usd", amount: 2000 }],
    },
    { tag: null, visits: 10, signups: 1, customers: 0, earnings: [] },
  ],
  pages: [
    { path: "/", title: "Home" },
    { path: "/pricing", title: "Pricing" },
  ],
  notifications: { decisions: true, commissions: true, payouts: false },
  group: { id: "default", slug: "default", name: "Everyone" },
  links: [],
  maxLinks: 10,
  ...overrides,
});
const overview: AffiliateOverview = {
  terms: affiliateTerms,
  affiliate: {
    id: "affiliate_1",
    status: "approved",
    code: "ada-1f2e3d",
    link: "http://localhost:4300/?ref=ada-1f2e3d",
    website: null,
    pitch: "A newsletter.",
    payoutMethod: "wise",
    payoutDetails: "ada@example.com",
    appliedAt: "2026-09-01T00:00:00.000Z",
    decidedAt: "2026-09-02T00:00:00.000Z",
    group: { id: "default", slug: "default", name: "Everyone" },
    shortLink: "http://localhost:4300/r/ada-1f2e3d",
  },
  stats: null,
  commissions: [],
};

describe("campaign tags in links", () => {
  it("send the tag with the visit and take it out of the address", () => {
    const history = { state: null, replaceState: vi.fn() };
    const send = vi.fn().mockResolvedValue(true);
    captureReferral({
      location: {
        href: "http://localhost:4300/pricing?ref=ada&via=newsletter",
      },
      history,
      send,
      track: vi.fn(),
    });
    expect(send).toHaveBeenCalledWith("ada", "newsletter");
    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/pricing");
  });

  it("build a link for a page and drop a bad tag", () => {
    const origin = "http://localhost:4300";
    expect(buildLink(origin, "/pricing", "ada", "Spring-27")).toBe(
      "http://localhost:4300/pricing?ref=ada&via=spring-27",
    );
    expect(buildLink(origin, "/", "ada", "two words")).toBe(
      "http://localhost:4300/?ref=ada",
    );
    expect(percentOf(0.125)).toBe("12.5%");
    expect(percentOf(null)).toBe("—");
  });
});

describe("the affiliate dashboard", () => {
  it("shows the 30-day numbers, conversion, balance and rate", () => {
    render(
      <AffiliateDetails
        overview={overview}
        dashboard={dashboard()}
        onApply={vi.fn()}
        onSavePayout={vi.fn()}
      />,
    );
    expect(screen.getByText("Last 3 days")).toBeInTheDocument();
    expect(screen.getByText("40")).toBeInTheDocument();
    expect(screen.getByText("10%")).toBeInTheDocument();
    expect(screen.getByText("25%")).toBeInTheDocument();
    expect(screen.getByText("$5.00")).toBeInTheDocument();
    expect(screen.getByText(/Next payout/)).toHaveTextContent(
      formatDate("2026-12-01T00:00:00.000Z"),
    );
    expect(screen.getByText(/Your rate: 30%/)).toHaveTextContent(
      "agreed for you",
    );
    const table = screen.getByRole("table");
    expect(within(table).getByText("newsletter")).toBeInTheDocument();
    expect(within(table).getByText("No tag")).toBeInTheDocument();
  });

  it("builds a tagged link to a landing page", async () => {
    render(
      <AffiliateDetails
        overview={overview}
        dashboard={dashboard()}
        onApply={vi.fn()}
        onSavePayout={vi.fn()}
      />,
    );
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Landing page"), "/pricing");
    await user.type(screen.getByLabelText(/Campaign tag/), "newsletter");
    expect(screen.getByLabelText("Link to share")).toHaveValue(
      "http://localhost:4300/pricing?ref=ada-1f2e3d&via=newsletter",
    );
    await user.type(screen.getByLabelText(/Campaign tag/), " x");
    expect(screen.getByRole("alert")).toHaveTextContent("lowercase letters");
    expect(
      screen.getByRole("button", { name: "Copy this link" }),
    ).toBeDisabled();
  });

  it("turns an email off", async () => {
    const onNotifications = vi.fn();
    render(
      <AffiliateDetails
        overview={overview}
        dashboard={dashboard()}
        onApply={vi.fn()}
        onSavePayout={vi.fn()}
        onNotifications={onNotifications}
      />,
    );
    await userEvent
      .setup()
      .click(screen.getByLabelText("When I earn a commission"));
    expect(onNotifications).toHaveBeenCalledWith({
      decisions: true,
      commissions: false,
      payouts: false,
    });
  });
});

const flag = (overrides: Partial<AffiliateFlag> = {}): AffiliateFlag => ({
  id: "flag_1",
  kind: "email_match",
  status: "open",
  reason: "The customer's email is the affiliate's own mailbox",
  affiliate: { id: "affiliate_1", name: "Ada" },
  organizationId: "org_1",
  organizationName: "Acme",
  order: null,
  raisedAt: "2026-11-20T00:00:00.000Z",
  resolvedAt: null,
  resolvedBy: null,
  ...overrides,
});

describe("flags", () => {
  it("can be dismissed, or reversed after a confirmation", async () => {
    const onResolve = vi.fn();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<FlagRow flag={flag()} busy={false} onResolve={onResolve} />);
    expect(screen.getByText(/referred Acme/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^Dismiss/ }));
    await user.click(screen.getByRole("button", { name: /^Reverse/ }));
    expect(onResolve.mock.calls).toEqual([["dismiss"], ["reverse"]]);
  });

  it("on a course sale name its order, and can be reversed", async () => {
    const onResolve = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(
      <FlagRow
        flag={flag({
          organizationId: null,
          organizationName: null,
          order: { id: "order_1", number: 1042 },
        })}
        busy={false}
        onResolve={onResolve}
      />,
    );
    expect(screen.getByText(/a course sale, order #1042/)).toBeInTheDocument();
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /^Reverse/ }));
    expect(confirm).toHaveBeenCalledWith(
      expect.stringMatching(/^Reverse this course sale\?/),
    );
    expect(onResolve).toHaveBeenCalledWith("reverse");
  });

  it("about the affiliate as a whole can only be dismissed", () => {
    render(
      <FlagRow
        flag={flag({
          kind: "refund_rate",
          organizationId: null,
          organizationName: null,
        })}
        busy={false}
        onResolve={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /^Reverse/ })).toBeNull();
  });

  it("once resolved say who resolved them", () => {
    render(
      <FlagRow
        flag={flag({
          status: "dismissed",
          resolvedAt: "2026-11-21T00:00:00.000Z",
          resolvedBy: { id: "admin", name: "Grace" },
        })}
        busy={false}
        onResolve={vi.fn()}
      />,
    );
    expect(screen.getByText(/dismissed .* by Grace/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

// The detail view's other controls, unused here.
const detailHandlers = {
  groups: [],
  onMove: () => {},
  links: { onCreate: () => {}, onUpdate: () => {}, onDelete: () => {} },
};

describe("an affiliate's custom rate", () => {
  const detail: AdminAffiliateDetail = {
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
      group: { id: "default", slug: "default", name: "Everyone" },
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
      commissionMonths: 12,
      custom: false,
      source: "program",
      changedAt: null,
      changedBy: null,
    },
    rateHistory: [],
    flags: [],
    tags: [],
    links: [],
  };

  it("is saved from the form, with blank months meaning for life", async () => {
    const onSaveRate = vi.fn();
    render(
      <AffiliateDetailView
        detail={detail}
        onSaveRate={onSaveRate}
        {...detailHandlers}
      />,
    );
    expect(
      screen.getByText("Always on the program's terms."),
    ).toBeInTheDocument();
    const user = userEvent.setup();
    const percent = screen.getByLabelText("Percent of each payment");
    await user.clear(percent);
    await user.type(percent, "35");
    await user.clear(screen.getByLabelText(/Months per customer/));
    await user.click(screen.getByRole("button", { name: "Save rate" }));
    expect(onSaveRate).toHaveBeenCalledWith({
      commissionPercent: 35,
      commissionMonths: null,
    });
  });

  it("shows who set it and goes back to the program's terms", async () => {
    const onSaveRate = vi.fn();
    render(
      <AffiliateDetailView
        detail={{
          ...detail,
          rate: {
            commissionPercent: 35,
            commissionMonths: null,
            custom: true,
            source: "affiliate",
            changedAt: "2026-11-10T00:00:00.000Z",
            changedBy: { id: "admin", name: "Grace" },
          },
          rateHistory: [
            {
              id: "change_1",
              rate: { commissionPercent: 35, commissionMonths: null },
              changedAt: "2026-11-10T00:00:00.000Z",
              changedBy: { id: "admin", name: "Grace" },
            },
          ],
        }}
        onSaveRate={onSaveRate}
        {...detailHandlers}
      />,
    );
    expect(screen.getAllByText(/by Grace/).length).toBeGreaterThan(0);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Drop their own rate" }));
    expect(onSaveRate).toHaveBeenCalledWith(null);
  });
});

describe("the program page", () => {
  it("states the live terms", () => {
    const facts = programFacts(affiliateTerms);
    expect(facts.map((fact) => fact.value)).toEqual([
      `${affiliateTerms.commissionPercent}%`,
      `${affiliateTerms.commissionMonths} months`,
      `${affiliateTerms.cookieDays} days`,
      "Monthly",
    ]);
    expect(
      programFacts({ ...affiliateTerms, commissionMonths: null })[1]?.value,
    ).toBe("For life");
  });
});
