import {
  adminAffiliateDetailSchema,
  adminAffiliateListSchema,
  adminCommissionListSchema,
  affiliateDashboardSchema,
  affiliateOverviewSchema,
  applicationListSchema,
  type CommissionQuery,
  groupDetailSchema,
  groupListSchema,
  inviteListSchema,
  payoutListSchema,
  programOverviewSchema,
  publicProgramSchema,
  statementSchema,
} from "@repo/contracts";
import {
  hashKey,
  keepPreviousData,
  type QueryClient,
  type QueryKey,
  queryOptions,
} from "@tanstack/react-query";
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
// After an admin change whose answer is already cached under `fresh`: every
// other admin view may have changed with it, so they're fetched again.
export function refreshAdminExcept(client: QueryClient, fresh: QueryKey) {
  const skip = hashKey(fresh);
  return client.invalidateQueries({
    queryKey: adminKey,
    predicate: (query) => query.queryHash !== skip,
  });
}
// ?group= narrows a list to one group's affiliates.
const inGroup = (groupId?: string) =>
  groupId ? `?group=${encodeURIComponent(groupId)}` : "";
export const applicationsOptions = (groupId?: string) =>
  queryOptions({
    queryKey: [...adminKey, "applications", groupId ?? "all"],
    queryFn: async ({ signal }) =>
      (
        await api(
          `${adminPath}/applications${inGroup(groupId)}`,
          applicationListSchema,
          signal,
        )
      ).applications,
  });
export const affiliatesOptions = (groupId?: string) =>
  queryOptions({
    queryKey: [...adminKey, "affiliates", groupId ?? "all"],
    queryFn: async ({ signal }) =>
      (
        await api(
          `${adminPath}${inGroup(groupId)}`,
          adminAffiliateListSchema,
          signal,
        )
      ).affiliates,
  });
// The commissions table's query string (PRD 86), shared by the list and its
// CSV export.
export function commissionQueryString(query: CommissionQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === "") continue;
    params.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}
export const commissionsOptions = (query: CommissionQuery) =>
  queryOptions({
    queryKey: [...adminKey, "commissions", query],
    queryFn: ({ signal }) =>
      api(
        `${adminPath}/commissions${commissionQueryString(query)}`,
        adminCommissionListSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });
export const commissionsExportUrl = (query: CommissionQuery) => {
  const { page: _page, pageSize: _size, ...rest } = query;
  return `${adminPath}/commissions/export${commissionQueryString(rest)}`;
};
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

// The program as a join link or an invite shows it, before applying.
export const programOptions = (query: { group?: string; invite?: string }) => {
  const params = new URLSearchParams();
  if (query.invite) params.set("invite", query.invite);
  else if (query.group) params.set("group", query.group);
  const qs = params.toString();
  return queryOptions({
    queryKey: ["affiliates", "program", qs],
    queryFn: ({ signal }) =>
      api(
        `/api/affiliates/program${qs ? `?${qs}` : ""}`,
        publicProgramSchema,
        signal,
      ),
  });
};
export const ownLinksPath = "/api/affiliates/me/links";
export const ownCouponsPath = "/api/affiliates/me/coupons";

export const groupsOptions = queryOptions({
  queryKey: [...adminKey, "groups"],
  queryFn: async ({ signal }) =>
    (await api(`${adminPath}/groups`, groupListSchema, signal)).groups,
});
export const groupPath = (groupId: string) =>
  `${adminPath}/groups/${encodeURIComponent(groupId)}`;
export const groupDetailOptions = (groupId: string) =>
  queryOptions({
    queryKey: [...adminKey, "group", groupId],
    queryFn: ({ signal }) => api(groupPath(groupId), groupDetailSchema, signal),
  });
export const invitesOptions = queryOptions({
  queryKey: [...adminKey, "invites"],
  queryFn: async ({ signal }) =>
    (await api(`${adminPath}/invites`, inviteListSchema, signal)).invites,
});
export const affiliateLinksPath = (affiliateId: string) =>
  `${adminPath}/${encodeURIComponent(affiliateId)}/links`;
export const affiliateCouponsPath = (affiliateId: string) =>
  `${adminPath}/${encodeURIComponent(affiliateId)}/coupons`;
