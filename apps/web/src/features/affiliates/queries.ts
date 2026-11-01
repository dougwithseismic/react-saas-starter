import {
  adminAffiliateListSchema,
  adminCommissionListSchema,
  affiliateOverviewSchema,
  applicationListSchema,
  type CommissionStatus,
  payoutListSchema,
  statementSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const overviewOptions = queryOptions({
  queryKey: ["affiliates", "me"],
  queryFn: ({ signal }) =>
    api("/api/affiliates/me", affiliateOverviewSchema, signal),
});

export const adminPath = "/api/admin/affiliates";
export const adminKey = ["affiliates", "admin"] as const;
export const applicationsOptions = queryOptions({
  queryKey: [...adminKey, "applications"],
  queryFn: async ({ signal }) =>
    (await api(`${adminPath}/applications`, applicationListSchema, signal))
      .applications,
});
export const affiliatesOptions = queryOptions({
  queryKey: [...adminKey, "affiliates"],
  queryFn: async ({ signal }) =>
    (await api(adminPath, adminAffiliateListSchema, signal)).affiliates,
});
export const commissionsOptions = (status?: CommissionStatus) =>
  queryOptions({
    queryKey: [...adminKey, "commissions", status ?? "all"],
    queryFn: async ({ signal }) =>
      (
        await api(
          `${adminPath}/commissions${status ? `?status=${status}` : ""}`,
          adminCommissionListSchema,
          signal,
        )
      ).commissions,
  });
export const statementPath = (month: string) =>
  `${adminPath}/statements/${month}`;
export const statementOptions = (month: string) =>
  queryOptions({
    queryKey: [...adminKey, "statement", month],
    queryFn: ({ signal }) => api(statementPath(month), statementSchema, signal),
  });
export const payoutsOptions = queryOptions({
  queryKey: [...adminKey, "payouts"],
  queryFn: async ({ signal }) =>
    (await api(`${adminPath}/payouts`, payoutListSchema, signal)).payouts,
});
