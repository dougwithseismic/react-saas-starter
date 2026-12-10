/*
 * License keys' remote data (PRD 150, part A): Admin → Store → Licenses and
 * one key, an order's keys on its admin page, a product's setting, and the
 * buyer's keys on Account → Orders and the page after checkout. Part B: the
 * plans that give a key, and a workspace's key on Account → Billing.
 */
import {
  type AdminLicenseListQuery,
  adminLicenseListSchema,
  adminLicenseSchema,
  adminOrderLicensesSchema,
  buyerLicenseListSchema,
  licensePlanListSchema,
  licenseSettingSchema,
  workspaceLicenseAnswerSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { queryString } from "../store/queries";

const at = encodeURIComponent;

export const adminLicensesOptions = (query: AdminLicenseListQuery) =>
  queryOptions({
    queryKey: ["admin-licenses", query],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/licenses${queryString(query)}`,
        adminLicenseListSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

export const adminLicenseOptions = (id: string) =>
  queryOptions({
    queryKey: ["admin-license", id],
    queryFn: ({ signal }) =>
      api(`/api/admin/store/licenses/${at(id)}`, adminLicenseSchema, signal),
    retry: false,
  });

export const orderLicensesOptions = (orderId: string) =>
  queryOptions({
    queryKey: ["admin-order-licenses", orderId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/orders/${at(orderId)}/licenses`,
        adminOrderLicensesSchema,
        signal,
      ),
  });

export const productLicenseOptions = (productId: string) =>
  queryOptions({
    queryKey: ["admin-product-license", productId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/products/${at(productId)}/license`,
        licenseSettingSchema,
        signal,
      ),
  });

/** The signed-in buyer's keys from one of their orders. */
export const accountLicensesOptions = (orderId: string) =>
  queryOptions({
    queryKey: ["account-order-licenses", orderId],
    queryFn: ({ signal }) =>
      api(
        `/api/account/orders/${at(orderId)}/licenses`,
        buyerLicenseListSchema,
        signal,
      ),
    retry: false,
  });

/** The keys an order paid by this checkout made, for the page after it. */
export const sessionLicensesOptions = (sessionId: string) =>
  queryOptions({
    queryKey: ["session-licenses", sessionId],
    queryFn: ({ signal }) =>
      api(
        `/api/store/orders/session/${at(sessionId)}/licenses`,
        buyerLicenseListSchema,
        signal,
      ),
    retry: false,
  });

/** The paid plans and whether each gives a workspace a key (part B). */
export const licensePlansOptions = queryOptions({
  queryKey: ["admin-license-plans"],
  queryFn: ({ signal }) =>
    api("/api/admin/store/license-plans", licensePlanListSchema, signal),
});

/** A workspace's plan key, for Account → Billing (part B). */
export const workspaceLicenseOptions = (organizationId: string) =>
  queryOptions({
    queryKey: ["workspace-license", organizationId],
    queryFn: ({ signal }) =>
      api(
        `/api/organizations/${at(organizationId)}/billing/license`,
        workspaceLicenseAnswerSchema,
        signal,
      ),
  });

/** After an admin's change: the lists and an order's keys read again. */
export function refreshLicenses() {
  for (const key of [
    "admin-licenses",
    "admin-order-licenses",
    "admin-license-plans",
  ])
    void queryClient.invalidateQueries({ queryKey: [key] });
}
