import {
  type AdminCreditAdjustInput,
  adminCreditAdjustResponseSchema,
  adminCreditsOverviewSchema,
  type CreditTopUpPackId,
  creditLedgerPageSchema,
  creditSummarySchema,
  creditTopUpCheckoutResponseSchema,
} from "@repo/contracts";
import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { api, post } from "../../lib/api";

export const creditsPath = (organizationId: string) =>
  `/api/organizations/${encodeURIComponent(organizationId)}/credits`;

export const creditsKey = (organizationId: string) =>
  ["credits", organizationId] as const;

export const creditsOptions = (organizationId: string) =>
  queryOptions({
    queryKey: [...creditsKey(organizationId), "summary"],
    queryFn: ({ signal }) =>
      api(creditsPath(organizationId), creditSummarySchema, signal),
  });

export const creditsLedgerOptions = (
  organizationId: string,
  { limit = 25, offset = 0 }: { limit?: number; offset?: number } = {},
) =>
  queryOptions({
    queryKey: [...creditsKey(organizationId), "ledger", limit, offset],
    queryFn: ({ signal }) =>
      api(
        `${creditsPath(organizationId)}/ledger?limit=${limit}&offset=${offset}`,
        creditLedgerPageSchema,
        signal,
      ),
  });

export const adminCreditsKey = ["admin", "credits"] as const;

export const adminCreditsOptions = queryOptions({
  queryKey: adminCreditsKey,
  queryFn: ({ signal }) =>
    api("/api/admin/credits", adminCreditsOverviewSchema, signal),
});

export function useTopUpCredits(organizationId: string) {
  return useMutation({
    mutationFn: (packId: CreditTopUpPackId) =>
      post(
        `${creditsPath(organizationId)}/topup`,
        creditTopUpCheckoutResponseSchema,
        { packId },
      ),
    onSuccess: ({ url }) => {
      window.location.assign(url);
    },
  });
}

export function useAdjustCredits() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AdminCreditAdjustInput) =>
      post("/api/admin/credits/adjust", adminCreditAdjustResponseSchema, input),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: adminCreditsKey });
      void queryClient.invalidateQueries({
        queryKey: creditsKey(result.organizationId),
      });
    },
  });
}
