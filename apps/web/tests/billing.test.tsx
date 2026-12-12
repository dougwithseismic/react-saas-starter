import {
  type BillingInterval,
  type BillingSubscription,
  type BillingSummary,
  entitlementsFor,
  type MeterUsage,
} from "@repo/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, type ReactNode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { PaymentAlert } from "../src/features/billing/banner";
import { formatMoney, subscriptionStatus } from "../src/features/billing/copy";
import { BillingDetails } from "../src/features/billing/page";

const subscription = (
  overrides: Partial<BillingSubscription> = {},
): BillingSubscription => ({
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
  ...overrides,
});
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
const pro = (overrides: Partial<BillingSummary> = {}) =>
  summary({
    plan: "pro",
    entitlements: entitlementsFor("pro"),
    subscription: subscription(),
    hasBillingAccount: true,
    trialAvailable: false,
    ...overrides,
  });
const apiCalls = (overrides: Partial<MeterUsage> = {}): MeterUsage => ({
  meter: "apiCalls",
  name: "API calls",
  unit: "call",
  units: "calls",
  used: 8_000,
  included: 10_000,
  capped: true,
  level: "warning",
  overage: 0,
  overageCost: 0,
  price: null,
  projected: { used: 24_000, overageCost: 0 },
  currency: "GBP",
  periodStart: "2026-11-20T00:00:00.000Z",
  periodEnd: "2026-12-20T00:00:00.000Z",
  ...overrides,
});
function details(
  value: BillingSummary,
  invoices: ComponentProps<typeof BillingDetails>["invoices"] = {
    retry: vi.fn(),
  },
) {
  const onCheckout = vi.fn(),
    onPortal = vi.fn();
  render(
    <BillingDetails
      summary={value}
      invoices={invoices}
      onCheckout={onCheckout}
      onPortal={onPortal}
    />,
  );
  return { onCheckout, onPortal };
}
async function withRouter(ui: ReactNode) {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const router = createRouter({
    routeTree: createRootRoute({ component: () => ui }),
    history: createMemoryHistory(),
  });
  render(<RouterProvider router={router} />);
  await router.load();
}

describe("billing page", () => {
  it("shows owners seats used against a flat plan's limit", () => {
    details(
      pro({
        seats: {
          pricing: "flat",
          used: 4,
          invited: 1,
          limit: 5,
          enforced: true,
          paid: null,
          gaveUp: false,
          lastChange: null,
        },
      }),
    );
    expect(screen.getByText("4 of 5 seats used")).toBeVisible();
    expect(screen.getByText(/1 open invitation holds a seat/)).toBeVisible();
    expect(screen.getByText(/Every seat is taken/)).toBeVisible();
  });
  it("shows seats used and paid on a per-seat plan, with a change on its way", () => {
    details(
      pro({
        plan: "team",
        entitlements: entitlementsFor("team"),
        subscription: subscription({ plan: "team" }),
        seats: {
          pricing: "perSeat",
          used: 4,
          invited: 0,
          limit: 100,
          enforced: true,
          paid: 3,
          gaveUp: false,
          lastChange: {
            seats: 4,
            state: "requested",
            at: "2026-11-29T10:00:00.000Z",
          },
        },
      }),
    );
    expect(screen.getByText("4 seats used · 3 paid")).toBeVisible();
    expect(
      screen.getByText(/A change to 4 seats has gone to your billing provider/),
    ).toBeVisible();
    expect(screen.queryByText(/Every seat is taken/)).toBeNull();
  });
  it("shows a failed seat change on a flat plan, and says plainly when billing gave up", () => {
    const flat = {
      pricing: "flat" as const,
      used: 2,
      invited: 0,
      limit: 5,
      enforced: true,
      paid: null,
      gaveUp: false,
      lastChange: {
        seats: 1,
        state: "failed" as const,
        at: "2026-11-29T10:00:00.000Z",
      },
    };
    const { unmount } = render(
      <BillingDetails
        summary={pro({ seats: flat })}
        invoices={{ retry: vi.fn() }}
        onCheckout={vi.fn()}
        onPortal={vi.fn()}
      />,
    );
    expect(screen.getByText(/didn't take the change to 1 seat/)).toBeVisible();
    unmount();
    details(pro({ seats: { ...flat, gaveUp: true } }));
    expect(
      screen.getByText(
        /couldn't update your seats with your billing provider after several tries/,
      ),
    ).toBeVisible();
    expect(screen.queryByText(/It's sent again shortly/)).toBeNull();
  });
  it("says seat changes are only recorded while billing is off", () => {
    details(
      summary({
        enabled: false,
        purchasable: [],
        seats: {
          pricing: "flat",
          used: 3,
          invited: 0,
          limit: 1,
          enforced: false,
          paid: null,
          gaveUp: false,
          lastChange: null,
        },
      }),
    );
    expect(screen.getByText(/invitations aren't limited/)).toBeVisible();
    expect(screen.queryByText(/Every seat is taken/)).toBeNull();
  });
  it("lets an owner or admin start Checkout, with a trial on the first subscription", async () => {
    const { onCheckout } = details(summary());
    expect(screen.getByRole("article", { name: "Free" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Try Pro free for 14 days" }),
    );
    expect(onCheckout).toHaveBeenCalledWith("pro", "month");
    expect(
      screen.getByRole("button", { name: "Try Team free for 14 days" }),
    ).toBeEnabled();
    // No Stripe customer yet, so there is nothing to manage.
    expect(screen.queryByRole("button", { name: "Manage billing" })).toBeNull();
  });
  it("offers to keep a prepaid plan in its last week, billed from its end", async () => {
    const endsAt = new Date(Date.now() + 5 * 864e5).toISOString();
    const prepaid = (renewable: boolean) =>
      summary({
        plan: "pro",
        entitlements: entitlementsFor("pro"),
        prepaid: { plan: "pro", endsAt, renewable },
      });
    const { onCheckout } = details(prepaid(true));
    await userEvent.click(
      screen.getByRole("button", { name: /^Keep Pro after / }),
    );
    expect(onCheckout).toHaveBeenCalledWith("pro", "month");
    expect(screen.getByText(/^Nothing is charged until/)).toBeInTheDocument();
  });
  it("doesn't offer to keep a prepaid plan before its last week", () => {
    details(
      summary({
        plan: "pro",
        entitlements: entitlementsFor("pro"),
        prepaid: {
          plan: "pro",
          endsAt: new Date(Date.now() + 30 * 864e5).toISOString(),
          renewable: false,
        },
      }),
    );
    expect(screen.queryByRole("button", { name: /^Keep Pro/ })).toBeNull();
  });
  it("shows a member the plan but no way to change it", () => {
    details(pro({ canManage: false }));
    expect(screen.getByText("Pro", { selector: ".plan-name" })).toBeVisible();
    expect(
      screen.getByText("Only owners and admins can change the plan."),
    ).toBeVisible();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("heading", { name: "Invoices" })).toBeNull();
  });
  it("sends plan changes on a live subscription to the portal", async () => {
    const { onPortal, onCheckout } = details(pro(), {
      data: [
        {
          id: "in_1",
          number: "ACME-0001",
          status: "paid",
          total: 1900,
          amountPaid: 1900,
          currency: "usd",
          createdAt: "2026-11-01T00:00:00.000Z",
          hostedInvoiceUrl: "https://invoice.stripe.com/i/test",
          invoicePdf: null,
        },
      ],
      retry: vi.fn(),
    });
    const team = screen.getByRole("article", { name: "Team" });
    expect(within(team).queryByRole("button")).toBeNull();
    expect(
      screen.getByText(/To switch plans, use Manage billing/),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Manage billing" }),
    );
    expect(onPortal).toHaveBeenCalledOnce();
    expect(onCheckout).not.toHaveBeenCalled();
    expect(screen.getByText(/19\.00/)).toBeVisible();
    expect(screen.getByText(/ACME-0001 · Paid/)).toBeVisible();
    expect(screen.getByRole("link", { name: "View" })).toHaveAttribute(
      "href",
      "https://invoice.stripe.com/i/test",
    );
  });
  it("tells admins a payment failed and how to fix it", async () => {
    const { onPortal } = details(
      pro({
        paymentFailed: true,
        subscription: subscription({ status: "past_due" }),
      }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "A payment for Acme failed. Update the card to keep Pro",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Update payment method" }),
    );
    expect(onPortal).toHaveBeenCalledOnce();
  });
  it("says why a cancelled subscription ended", () => {
    const ended = summary({
      subscription: subscription({
        status: "canceled",
        endedAt: "2026-12-01T00:00:00.000Z",
        cancellationReason: "payment_failed",
      }),
      hasBillingAccount: true,
      trialAvailable: false,
    });
    details(ended);
    expect(subscriptionStatus(ended)).toMatch(
      /^The subscription ended on .+ because a payment failed\.$/,
    );
    expect(screen.getByText(subscriptionStatus(ended))).toBeVisible();
    expect(screen.getByRole("button", { name: "Choose Pro" })).toBeVisible();
  });
  it("says billing is switched off and offers nothing to buy without payment provider keys", () => {
    details(summary({ enabled: false, purchasable: [] }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Billing is switched off because the server has no payment provider keys configured.",
    );
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
  it("marks a plan with no Stripe price as not available", () => {
    details(summary({ purchasable: ["pro"] }));
    expect(
      within(screen.getByRole("article", { name: "Team" })).getByText(
        "Not available yet.",
      ),
    ).toBeVisible();
  });
  it("formats amounts in the currency's smallest unit", () => {
    expect(formatMoney(1900, "usd")).toMatch(/19\.00/);
    expect(formatMoney(1900, "jpy")).toMatch(/1,900/);
    expect(formatMoney(1900, "jpy")).not.toMatch(/19\.00/);
  });
});

describe("monthly or yearly", () => {
  const yearly = (
    overrides: Partial<NonNullable<BillingSummary["yearly"]>> = {},
  ): BillingSummary["yearly"] => ({
    monthlyAmount: 1500,
    yearlyAmount: 15000,
    currency: "gbp",
    quantity: 1,
    saving: 16,
    offer: null,
    ...overrides,
  });
  function yearlyDetails(
    value: BillingSummary,
    props: Partial<ComponentProps<typeof BillingDetails>> = {},
  ) {
    const onCheckout = vi.fn(),
      onYearly = vi.fn(),
      onDismissOffer = vi.fn();
    function Page() {
      const [interval, setInterval] = useState<BillingInterval>("month");
      return (
        <BillingDetails
          summary={value}
          invoices={{ retry: vi.fn() }}
          interval={interval}
          onInterval={setInterval}
          onCheckout={onCheckout}
          onPortal={vi.fn()}
          onYearly={onYearly}
          onDismissOffer={onDismissOffer}
          {...props}
        />
      );
    }
    render(<Page />);
    return { onCheckout, onYearly, onDismissOffer };
  }

  it("offers Monthly and Yearly where checkout sells both, with the saving", async () => {
    const { onCheckout } = yearlyDetails(
      summary({
        checkoutPrices: [
          { plan: "pro", interval: "month" },
          { plan: "pro", interval: "year" },
          { plan: "team", interval: "month" },
        ],
      }),
    );
    const proCard = screen.getByRole("article", { name: "Pro" });
    const teamCard = screen.getByRole("article", { name: "Team" });
    expect(within(proCard).getByText("£15 a month")).toBeVisible();
    expect(within(proCard).queryByText(/^Save/)).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Yearly" }));
    expect(within(proCard).getByText("£150 a year")).toBeVisible();
    expect(within(proCard).getByText("Save 16%")).toBeVisible();
    await userEvent.click(
      within(proCard).getByRole("button", { name: "Try Pro free for 14 days" }),
    );
    expect(onCheckout).toHaveBeenCalledWith("pro", "year");
    // Team has no yearly price here: its monthly one, said so.
    expect(within(teamCard).getByText("£8 a seat a month")).toBeVisible();
    expect(within(teamCard).getByText("Paid monthly only.")).toBeVisible();
    await userEvent.click(within(teamCard).getByRole("button"));
    expect(onCheckout).toHaveBeenLastCalledWith("team", "month");
  });
  it("shows no Monthly and Yearly switch when checkout sells one period", () => {
    yearlyDetails(summary());
    expect(screen.queryByRole("radio", { name: "Yearly" })).toBeNull();
  });
  it("offers Switch to yearly at Stripe's prices, and says what it charges", async () => {
    const { onYearly } = yearlyDetails(pro({ yearly: yearly() }));
    expect(screen.getByText("Pay yearly and save 16%.")).toBeVisible();
    expect(
      screen.getByText(
        /^£150(\.00)? a year, against £180(\.00)? for twelve months paid monthly\.$/,
      ),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Switch to yearly" }),
    );
    const dialog = screen.getByRole("alertdialog");
    expect(
      within(dialog).getByText(
        /^Acme's Pro moves to £150(\.00)? a year, starting today\. Your payment provider credits the unused part of this month/,
      ),
    ).toBeVisible();
    expect(onYearly).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Switch to yearly" }),
    );
    expect(onYearly).toHaveBeenCalledOnce();
  });
  it("counts every seat on a per-seat plan, and keeps a trial", async () => {
    yearlyDetails(
      pro({
        plan: "team",
        subscription: subscription({
          plan: "team",
          status: "trialing",
          trialEnd: "2026-12-10T00:00:00.000Z",
        }),
        yearly: yearly({
          monthlyAmount: 800,
          yearlyAmount: 8000,
          quantity: 6,
        }),
      }),
    );
    expect(
      screen.getByText(/^£480(\.00)? a year for 6 seats, against £576(\.00)?/),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Switch to yearly" }),
    );
    expect(
      within(screen.getByRole("alertdialog")).getByText(
        /The free trial carries on, and the first yearly payment is taken when it ends on /,
      ),
    ).toBeVisible();
  });
  it("makes the offer before a renewal, and Not now puts it away", async () => {
    const { onDismissOffer } = yearlyDetails(
      pro({
        yearly: yearly({
          offer: { id: "offer_1", renewsAt: "2026-12-01T00:00:00.000Z" },
        }),
      }),
    );
    expect(
      screen.getByText(/^Pro renews on .+\. Pay yearly and save 16%\.$/),
    ).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(onDismissOffer).toHaveBeenCalledWith("offer_1");
  });
  it("offers no switch while Stripe confirms one, or to members", () => {
    yearlyDetails(pro({ yearly: yearly() }), { switching: true });
    expect(
      screen.queryByRole("button", { name: "Switch to yearly" }),
    ).toBeNull();
    cleanup();
    yearlyDetails(pro({ canManage: false, yearly: yearly() }));
    expect(
      screen.queryByRole("button", { name: "Switch to yearly" }),
    ).toBeNull();
  });
  it("says a subscription is paid yearly", () => {
    expect(
      subscriptionStatus(
        pro({ subscription: subscription({ interval: "year" }) }),
      ),
    ).toMatch(/^Paid yearly\. Renews on /);
    expect(subscriptionStatus(pro())).toMatch(/^Renews on /);
  });
});

describe("usage", () => {
  it("shows a capped meter against what's included, with a warning at 80%", () => {
    details(pro({ usage: [apiCalls()] }));
    const meter = screen.getByTestId("usage-apiCalls");
    expect(within(meter).getByText("8,000 of 10,000 calls used")).toBeVisible();
    expect(within(meter).getByRole("progressbar")).toBeVisible();
    expect(within(meter).getByRole("status")).toHaveTextContent(
      "80% of what Pro includes is used.",
    );
    expect(meter).toHaveTextContent(
      "Pro includes 10,000 calls a billing period. Past that they're refused until it starts again.",
    );
    expect(meter).toHaveTextContent(
      /At this rate, the limit is reached before/,
    );
    expect(meter).toHaveTextContent(/The count starts again on/);
  });
  it("names the plan that lifts a used-up cap", () => {
    details(
      pro({
        usage: [
          apiCalls({ used: 10_000, level: "exhausted", projected: null }),
        ],
      }),
    );
    expect(
      within(screen.getByTestId("usage-apiCalls")).getByRole("status"),
    ).toHaveTextContent(
      /Upgrade to Team in Billing for 100,000 calls a period/,
    );
  });
  it("shows what's past the included amount on a pay-as-you-go plan", () => {
    details(
      pro({
        plan: "team",
        entitlements: entitlementsFor("team"),
        usage: [
          apiCalls({
            used: 150_000,
            included: 100_000,
            capped: false,
            level: "exhausted",
            overage: 50_000,
            overageCost: 2_500,
            price: { amount: 50, per: 1000 },
            projected: { used: 450_000, overageCost: 17_500 },
          }),
        ],
      }),
    );
    const meter = screen.getByTestId("usage-apiCalls");
    expect(meter).toHaveTextContent("150,000 of 100,000 calls used");
    expect(meter).toHaveTextContent(
      /Team includes 100,000 calls a billing period, then £0\.50 per 1,000 calls\./,
    );
    expect(meter).toHaveTextContent(
      /50,000 calls past what's included so far: £25\.00 on the next invoice\./,
    );
    expect(meter).toHaveTextContent(
      /about 450,000 calls by .*: £175\.00 on top/,
    );
    expect(meter).toHaveTextContent("More is billed as you go.");
  });
  it("warns of nothing and refuses nothing while billing is off", () => {
    details(
      pro({
        enabled: false,
        usage: [apiCalls({ used: 12_000, level: "ok", capped: false })],
      }),
    );
    const meter = screen.getByTestId("usage-apiCalls");
    expect(meter).toHaveTextContent("12,000 of 10,000 calls used");
    expect(within(meter).queryByRole("status")).toBeNull();
    expect(meter).not.toHaveTextContent(/refused|limit/);
  });
  it("leaves the panel out when no plan meter applies", () => {
    details(pro({ usage: [] }));
    expect(screen.queryByText("Usage")).toBeNull();
  });
});

describe("payment banner", () => {
  it("warns owners and admins when a meter passes 80%", async () => {
    await withRouter(<PaymentAlert summary={pro({ usage: [apiCalls()] })} />);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Acme has used 80% of its api calls this billing period.",
    );
    expect(screen.getByRole("link", { name: "See usage" })).toHaveAttribute(
      "href",
      "/organisation/billing",
    );
  });
  it("keeps usage warnings from members", async () => {
    await withRouter(
      <>
        <PaymentAlert
          summary={pro({ usage: [apiCalls()], canManage: false })}
        />
        <p>Page</p>
      </>,
    );
    expect(await screen.findByText("Page")).toBeVisible();
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("links owners and admins to billing when a payment failed", async () => {
    await withRouter(<PaymentAlert summary={pro({ paymentFailed: true })} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A payment for Acme failed.",
    );
    expect(screen.getByRole("link", { name: "Go to billing" })).toHaveAttribute(
      "href",
      "/organisation/billing",
    );
  });
  it("stays hidden from members and when payments are fine", async () => {
    await withRouter(
      <>
        <PaymentAlert
          summary={pro({ paymentFailed: true, canManage: false })}
        />
        <PaymentAlert summary={pro()} />
        <p>Page</p>
      </>,
    );
    expect(await screen.findByText("Page")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
