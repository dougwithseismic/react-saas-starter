import type { BillingSummary } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { sessionOptions } from "../auth/queries";
import { paymentProblem, usageAlert } from "./copy";
import { billingOptions } from "./queries";

// Tells owners and admins of the active organisation that a payment failed,
// or that a meter is past 80% of its allowance (PRD 70), on every page
// except its Billing tab, which says it in place.
export function PaymentBanner() {
  const session = useQuery(sessionOptions);
  const onBilling = useRouterState({
    select: (state) => state.location.pathname.endsWith("/billing"),
  });
  const summary = useQuery({
    ...billingOptions(session.data?.session.activeOrganizationId ?? ""),
    retry: false,
  });
  if (onBilling || !summary.data) return null;
  return <PaymentAlert summary={summary.data} />;
}

export function PaymentAlert({ summary }: { summary: BillingSummary }) {
  if (!summary.canManage) return null;
  if (summary.paymentFailed)
    return (
      <div className="billing-banner" role="alert">
        <p>{paymentProblem(summary)}</p>
        <Link to="/organisation/billing">Go to billing</Link>
      </div>
    );
  const usage = usageAlert(summary);
  if (!usage) return null;
  return (
    <div
      className="billing-banner warning"
      role="status"
      data-testid="usage-banner"
    >
      <p>{usage}</p>
      <Link to="/organisation/billing">See usage</Link>
    </div>
  );
}
