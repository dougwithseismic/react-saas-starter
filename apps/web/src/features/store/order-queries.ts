/*
 * The store's orders (PRD 93, part C): Admin → Store → Orders and an
 * order's page, the buyer's own orders in Account → Orders, and the store
 * funnel in Admin → Analytics.
 */
import {
  type AdminOrderListQuery,
  type AnalyticsWindow,
  accountOrderListSchema,
  accountOrderSchema,
  adminOrderInvoiceSchema,
  adminOrderListSchema,
  adminOrderSchema,
  type InvoiceBuyer,
  storeFunnelSchema,
  storeInvoiceSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api, post } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { queryString } from "./queries";

export const adminOrdersOptions = (query: AdminOrderListQuery) =>
  queryOptions({
    queryKey: ["admin-store-orders", query],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/orders${queryString(query)}`,
        adminOrderListSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

export const adminOrderOptions = (id: string) =>
  queryOptions({
    queryKey: ["admin-store-order", id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/orders/${encodeURIComponent(id)}`,
        adminOrderSchema,
        signal,
      ),
    retry: false,
  });

/** After an admin's change: the lists read again; the page has its answer. */
export function refreshOrders() {
  for (const key of ["admin-store-orders", "admin-store-order"])
    void queryClient.invalidateQueries({ queryKey: [key] });
}

export const accountOrdersOptions = queryOptions({
  queryKey: ["account-orders"],
  queryFn: ({ signal }) =>
    api("/api/account/orders", accountOrderListSchema, signal),
});

/** One of the buyer's orders, with fresh download links. */
export const accountOrderOptions = (id: string) =>
  queryOptions({
    queryKey: ["account-orders", id],
    queryFn: ({ signal }) =>
      api(
        `/api/account/orders/${encodeURIComponent(id)}`,
        accountOrderSchema,
        signal,
      ),
    retry: false,
    // The links inside expire; a page left open asks for new ones.
    staleTime: 10 * 60_000,
  });

export const storeFunnelOptions = (days: AnalyticsWindow) =>
  queryOptions({
    queryKey: ["admin", "analytics", "store", days],
    queryFn: ({ signal }) =>
      api(`/api/admin/analytics/store?days=${days}`, storeFunnelSchema, signal),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

/** An order's invoice by its signed link (PRD 147, part C3). */
export const invoiceOptions = (token: string) =>
  queryOptions({
    queryKey: ["store-invoice", token],
    queryFn: ({ signal }) =>
      api(
        `/api/store/invoices/${encodeURIComponent(token)}`,
        storeInvoiceSchema,
        signal,
      ),
    retry: false,
  });

/** Admin → Store → Orders: an order's invoice, issued as it opens. */
export const adminInvoiceOptions = (orderId: string) =>
  queryOptions({
    queryKey: ["admin-store-invoice", orderId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/store/orders/${encodeURIComponent(orderId)}/invoice`,
        adminOrderInvoiceSchema,
        signal,
      ),
  });

export const saveInvoiceBuyer = (orderId: string, buyer: InvoiceBuyer) =>
  post(
    `/api/admin/store/orders/${encodeURIComponent(orderId)}/invoice`,
    adminOrderInvoiceSchema,
    buyer,
    "PUT",
  );
