import {
  adminAffiliateDetailSchema,
  adminAffiliateListSchema,
  adminCommissionListSchema,
  affiliateDashboardSchema,
  affiliateOverviewSchema,
  applicationListSchema,
  type CommissionStatus,
  payoutListSchema,
  programOverviewSchema,
  statementSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const overviewOptions = queryOptions({
  queryKey: ["affiliates", "me"],
  queryFn: ({ signal }) =>
    api("/api/affiliates/me", affiliateOverviewSchema, signal),
});

export const dashboardOptions = queryOptions({
  queryKey: ["affiliates", "me", "dashboard"],
  queryFn: ({ signal }) =>
    api("/api/affiliates/me/dashboard", affiliateDashboardSchema, signal),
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
export const programOverviewOptions = queryOptions({
  queryKey: [...adminKey, "overview"],
  queryFn: ({ signal }) =>
    api(`${adminPath}/overview`, programOverviewSchema, signal),
});
export const affiliateDetailOptions = (affiliateId: string) =>
  queryOptions({
    queryKey: [...adminKey, "affiliate", affiliateId],
    queryFn: ({ signal }) =>
      api(
        `${adminPath}/${encodeURIComponent(affiliateId)}`,
        adminAffiliateDetailSchema,
        signal,
      ),
  });
