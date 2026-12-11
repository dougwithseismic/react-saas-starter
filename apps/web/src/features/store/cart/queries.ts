/*
 * The cart and checkout's remote data (PRD 93, part B). The cart lives on
 * the server; every change answers with the whole cart, which replaces the
 * cached one, so the drawer, the header's count and the cart page agree.
 */
import {
  type BundleChoices,
  type Cart,
  type CartChange,
  type CheckoutStart,
  cartChangeSchema,
  cartSchema,
  checkoutInfoSchema,
  checkoutSessionSchema,
  minorToMajor,
  publicOrderSchema,
} from "@repo/contracts";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { analytics } from "../../../lib/analytics";
import { pushDataLayerEvent } from "../../../lib/analytics-datalayer";
import { api, post, remove } from "../../../lib/api";
import { metaEventId, trackMeta } from "../../feeds/pixel";
import { onCartHint, readCartHint, writeCartHint } from "./hints";

export const cartKey = ["store-cart"] as const;

// --- The header's count, before the cart has loaded --------------------------

export function useCartHint() {
  return useSyncExternalStore(onCartHint, readCartHint, () => 0);
}

// --- The cart ----------------------------------------------------------------

export const cartOptions = queryOptions({
  queryKey: cartKey,
  queryFn: async ({ signal }) => {
    const cart = await api("/api/store/cart", cartSchema, signal);
    writeCartHint(cart.count);
    return cart;
  },
  staleTime: 30_000,
});

/** The cart, loaded only when `enabled` (the drawer is open, or it has items). */
export const useCart = (enabled = true) =>
  useQuery({ ...cartOptions, enabled });

/** Changes to the cart: each answers with the cart, which replaces the cache. */
export function useCartActions() {
  const client = useQueryClient();
  const settle = (cart: Cart) => {
    client.setQueryData(cartKey, cart);
    writeCartHint(cart.count);
  };
  const add = useMutation({
    mutationFn: (input: {
      variantId: string;
      quantity: number;
      choices?: BundleChoices;
    }) => post("/api/store/cart/items", cartChangeSchema, input),
    onSuccess: (change: CartChange, input) => {
      settle(change.cart);
      // Meta's AddToCart (PRD 103) + GTM dataLayer with shared event_id (PRD 162).
      const added = change.cart.lines.find(
        (each) => each.variantId === input.variantId,
      );
      if (added) {
        const eventId = metaEventId();
        const quantity = Math.min(Math.max(input.quantity, 1), 99);
        const value = minorToMajor(
          added.unitPrice * quantity,
          change.cart.currency,
        );
        pushDataLayerEvent(
          "store.added_to_cart",
          {
            product: added.productId,
            variant: added.variantId,
            quantity,
            amount: added.unitPrice * quantity,
            currency: change.cart.currency,
          },
          {
            eventId,
            allowed: analytics.sending(),
            ecommerce: {
              currency: change.cart.currency.toUpperCase(),
              ...(value !== undefined ? { value } : {}),
              items: [
                {
                  item_id: added.variantId,
                  item_name: added.title,
                  ...(added.variantTitle
                    ? { item_variant: added.variantTitle }
                    : {}),
                  ...(minorToMajor(added.unitPrice, change.cart.currency) !==
                  undefined
                    ? {
                        price: minorToMajor(
                          added.unitPrice,
                          change.cart.currency,
                        ),
                      }
                    : {}),
                  quantity,
                },
              ],
            },
          },
        );
        void trackMeta({
          name: "AddToCart",
          eventId,
          variantId: input.variantId,
          quantity,
          pageUrl: window.location.href,
        });
      }
    },
  });
  const setQuantity = useMutation({
    mutationFn: ({
      variantId,
      quantity,
      choices,
    }: {
      variantId: string;
      quantity: number;
      /** A bundle line's picks, changed in the cart. */
      choices?: BundleChoices;
    }) =>
      quantity === 0
        ? remove(
            `/api/store/cart/items/${encodeURIComponent(variantId)}`,
            cartChangeSchema,
          )
        : post(
            `/api/store/cart/items/${encodeURIComponent(variantId)}`,
            cartChangeSchema,
            { quantity, ...(choices ? { choices } : {}) },
            "PATCH",
          ),
    onSuccess: (change) => settle(change.cart),
  });
  const note = useMutation({
    mutationFn: (text: string) =>
      post("/api/store/cart/note", cartSchema, { note: text }, "PUT"),
    onSuccess: settle,
  });
  const fix = useMutation({
    mutationFn: () => post("/api/store/cart/fix", cartSchema),
    onSuccess: settle,
  });
  // The server checks a typed code against the store's own; a refusal is
  // an error whose message says why (unknown, expired, used up, too small).
  const applyCode = useMutation({
    mutationFn: (code: string) =>
      post("/api/store/cart/discount", cartSchema, { code }, "PUT"),
    onSuccess: settle,
  });
  const removeCode = useMutation({
    mutationFn: () => remove("/api/store/cart/discount", cartSchema),
    onSuccess: settle,
  });
  // Checkout's order bump (PRD 126, part A1): one tick box, one line.
  const bump = useMutation({
    mutationFn: (added: boolean) =>
      post("/api/store/cart/bump", cartSchema, { added }, "PUT"),
    onSuccess: settle,
  });
  // Paying in instalments (PRD 126), or in full.
  const instalments = useMutation({
    mutationFn: (chosen: boolean) =>
      post("/api/store/cart/instalments", cartSchema, { chosen }, "PUT"),
    onSuccess: settle,
  });
  return {
    add,
    setQuantity,
    note,
    fix,
    applyCode,
    removeCode,
    bump,
    instalments,
    settle,
  };
}

// --- Checkout ----------------------------------------------------------------

export const checkoutInfoOptions = queryOptions({
  queryKey: ["store-checkout"],
  queryFn: ({ signal }) =>
    api("/api/store/checkout", checkoutInfoSchema, signal),
  staleTime: 5 * 60_000,
});

export const startCheckout = (input: CheckoutStart) =>
  post("/api/store/checkout", checkoutSessionSchema, input);

/** The order a checkout session paid for; pending until Stripe's webhook says paid. */
export const orderOptions = (sessionId: string) =>
  queryOptions({
    queryKey: ["store-order", sessionId],
    queryFn: ({ signal }) =>
      api(
        `/api/store/orders/session/${encodeURIComponent(sessionId)}`,
        publicOrderSchema,
        signal,
      ),
    retry: false,
  });
