import {
  billingPlansSchema,
  billingSummarySchema,
  invoiceListSchema,
} from "@repo/contracts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const billingPath = (organisationId: string) =>
  `/api/organizations/${encodeURIComponent(organisationId)}/billing`;
export const billingKey = (organisationId: string) =>
  ["billing", organisationId] as const;
export const billingOptions = (organisationId: string) =>
  queryOptions({
    queryKey: billingKey(organisationId),
    queryFn: ({ signal }) =>
      api(billingPath(organisationId), billingSummarySchema, signal),
    enabled: !!organisationId,
  });
export const invoicesOptions = (organisationId: string) =>
  queryOptions({
    queryKey: [...billingKey(organisationId), "invoices"] as const,
    queryFn: async ({ signal }) =>
      (
        await api(
          `${billingPath(organisationId)}/invoices`,
          invoiceListSchema,
          signal,
        )
      ).invoices,
  });
// The plans checkout sells, and those it sells yearly (PRD 125), for the
// site's pricing cards and paywalls: a plan with a yearly label but no
// yearly Stripe price isn't sold yearly.
export const billingPlansOptions = queryOptions({
  queryKey: ["billing-plans"] as const,
  queryFn: ({ signal }) =>
    api("/api/billing/plans", billingPlansSchema, signal),
  staleTime: 5 * 60_000,
});

/**
 * Whether the plans are the starter demo's samples (`samples`, the server
 * has DEMO_EMAIL set). False until known, and on any other site.
 */
export function useSamplePlans(enabled = true) {
  return useQuery({ ...billingPlansOptions, enabled }).data?.samples === true;
}
