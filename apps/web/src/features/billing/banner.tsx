import { type BillingSummary, billingRedirectSchema } from "@repo/contracts";
import { Button } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { post } from "../../lib/api";
import { sessionOptions } from "../auth/queries";
import { paymentProblem, usageAlert } from "./copy";
import { billingOptions, billingPath } from "./queries";

// Tells owners and admins of the active organisation that a payment failed,
// or that a meter is past 80% of its allowance (PRD 70), on every page
// except its Billing tab, which says it in place.
export function PaymentBanner() {
  const session = useQuery(sessionOptions);
  const onBilling = useRouterState({
    select: (state) => state.location.pathname.endsWith("/billing"),
  });
  const activeOrgId = session.data?.session.activeOrganizationId ?? "";
  const summary = useQuery({
    ...billingOptions(activeOrgId),
    retry: false,
  });
  const updateCard = useMutation({
    mutationFn: () =>
      post(`${billingPath(activeOrgId)}/portal`, billingRedirectSchema, {
        flow: "payment_method_update",
      }),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  if (onBilling || !summary.data) return null;
  return (
    <PaymentAlert
      summary={summary.data}
      onUpdatePaymentMethod={
        summary.data.enabled && summary.data.hasBillingAccount
          ? () => updateCard.mutate()
          : undefined
      }
      updatingPaymentMethod={updateCard.isPending}
    />
  );
}

export function PaymentAlert({
  summary,
  onUpdatePaymentMethod,
  updatingPaymentMethod = false,
}: {
  summary: BillingSummary;
  onUpdatePaymentMethod?: () => void;
  updatingPaymentMethod?: boolean;
}) {
  if (!summary.canManage) return null;
  if (summary.paymentFailed)
    return (
      <div className="billing-banner" role="alert">
        <p>{paymentProblem(summary)}</p>
        <div className="flex flex-wrap items-center gap-2">
          {onUpdatePaymentMethod && (
            <Button
              size="sm"
              loading={updatingPaymentMethod}
              onClick={onUpdatePaymentMethod}
            >
              Update payment method
            </Button>
          )}
          <Link to="/organisation/billing">Go to billing</Link>
        </div>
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
