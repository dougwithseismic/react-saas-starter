/*
 * Gift memberships (PRD 121): what can be given, the giver's gifts, a
 * gift's link, and Admin → Gifts. Buying and redeeming are mutations on
 * the pages.
 */
import {
  type AdminListQuery,
  adminGiftListSchema,
  giftOffersSchema,
  giftPurchaseListSchema,
  giftViewSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const giftsKey = ["gifts"] as const;

/** The plans that can be given and each term's price; off while billing is. */
export const giftOffersOptions = queryOptions({
  queryKey: [...giftsKey, "offers"] as const,
  queryFn: ({ signal }) => api("/api/gifts/offers", giftOffersSchema, signal),
  staleTime: 60_000,
  retry: false,
});

/** The signed-in person's gifts, each paid one with its link. */
export const myGiftsOptions = queryOptions({
  queryKey: [...giftsKey, "mine"] as const,
  queryFn: ({ signal }) =>
    api("/api/gifts/mine", giftPurchaseListSchema, signal),
});

/** A gift as its link shows it. */
export const giftViewOptions = (token: string) =>
  queryOptions({
    queryKey: [...giftsKey, "view", token] as const,
    queryFn: ({ signal }) =>
      api(
        `/api/gifts/redeem/${encodeURIComponent(token)}`,
        giftViewSchema,
        signal,
      ),
    retry: false,
  });

/** Admin → Gifts. */
export const adminGiftsOptions = (query: Pick<AdminListQuery, "q" | "page">) =>
  queryOptions({
    queryKey: ["admin", "gifts", query] as const,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ page: String(query.page) });
      if (query.q) params.set("q", query.q);
      return api(`/api/admin/gifts?${params}`, adminGiftListSchema, signal);
    },
  });
