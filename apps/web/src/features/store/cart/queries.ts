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
  publicOrderSchema,
} from "@repo/contracts";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { api, post, remove } from "../../../lib/api";
import { metaEventId, trackMeta } from "../../feeds/pixel";

export const cartKey = ["store-cart"] as const;

// --- The header's count, before the cart has loaded --------------------------

/*
 * The cart's count, remembered in this browser so a visitor who has never
 * added anything costs no request per page, and the header's button shows
 * at once for one who has. The cart itself always comes from the server.
 */
const hintKey = "store-cart-count";
const hintListeners = new Set<() => void>();
function readHint() {
  try {
    return Number(window.localStorage.getItem(hintKey)) || 0;
  } catch {
    return 0;
  }
}
function writeHint(count: number) {
  try {
    if (count > 0) window.localStorage.setItem(hintKey, String(count));
    else window.localStorage.removeItem(hintKey);
  } catch {
    // Private mode: the header learns the count from the cart instead.
  }
  for (const listener of hintListeners) listener();
}
export function useCartHint() {
  return useSyncExternalStore(
    (listener) => {
      hintListeners.add(listener);
      const onStorage = (event: StorageEvent) => {
        if (event.key === hintKey) listener();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        hintListeners.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
    readHint,
    () => 0,
  );
}

// --- The cart ----------------------------------------------------------------

export const cartOptions = queryOptions({
  queryKey: cartKey,
  queryFn: async ({ signal }) => {
    const cart = await api("/api/store/cart", cartSchema, signal);
    writeHint(cart.count);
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
    writeHint(cart.count);
  };
  const add = useMutation({
    mutationFn: (input: {
      variantId: string;
      quantity: number;
      choices?: BundleChoices;
    }) => post("/api/store/cart/items", cartChangeSchema, input),
    onSuccess: (change: CartChange, input) => {
      settle(change.cart);
      // Meta's AddToCart (PRD 103), when it went in.
      if (change.cart.lines.some((each) => each.variantId === input.variantId))
        void trackMeta({
          name: "AddToCart",
          eventId: metaEventId(),
          variantId: input.variantId,
          quantity: Math.min(Math.max(input.quantity, 1), 99),
          pageUrl: window.location.href,
        });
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
  return { add, setQuantity, note, fix, applyCode, removeCode, settle };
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
