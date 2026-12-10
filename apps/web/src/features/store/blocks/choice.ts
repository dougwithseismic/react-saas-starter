/*
 * The options picked for a product (PRD 156, part A1), shared by the
 * blocks that show it: the Buy box (or Product details) picks, the Gallery
 * shows the picked combination's picture, the Price its price and the
 * Stock how many are left. A product's page starts at the variant in its
 * address (`?variant=`), else the first in stock.
 *
 * A choice lasts while something on the page shows its product: once the
 * last block showing it is gone (the visitor went to another page), it's
 * forgotten, so coming back starts at the address's variant again. Only
 * the browser picks, so the server, which renders every visitor's page,
 * always reads the start.
 */
import { type PublicProduct, productBuyLinks } from "@repo/contracts";
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import type { BundlePicks } from "./bundle";
import { choose, firstChoice, variantFor } from "./summary";

type Choice = {
  chosen: (string | undefined)[];
  quantity: number;
  /** A bundle's picks: its item's id → the variant chosen. */
  picks: BundlePicks;
};

const choices = new Map<string, Choice>();
/** The blocks showing each product, by its id. */
const listeners = new Map<string, Set<() => void>>();

function subscribeTo(id: string, listener: () => void) {
  const set = listeners.get(id) ?? new Set();
  set.add(listener);
  listeners.set(id, set);
  return () => {
    set.delete(listener);
    if (set.size) return;
    // After this render's other blocks have subscribed (a block redrawn,
    // React's second mount in development), so only a product nothing
    // shows any more is forgotten.
    setTimeout(() => {
      if (listeners.get(id)?.size) return;
      listeners.delete(id);
      choices.delete(id);
    }, 0);
  };
}

/** Picks something for a product, for every block that shows it. */
function shareChoice(
  product: PublicProduct,
  patch: Partial<Choice>,
  start: Choice,
) {
  choices.set(product.id, { ...(choices.get(product.id) ?? start), ...patch });
  for (const listener of listeners.get(product.id) ?? []) listener();
}

/** The variant asked for in the address: `?variant=`. */
export const useAskedVariant = () =>
  useRouterState({
    select: (state) =>
      new URLSearchParams(state.location.searchStr).get("variant"),
  });

/**
 * What's picked for a product: its options' values, the variant they make
 * (undefined while one has none), the quantity and a bundle's picks.
 */
export function useProductChoice(product: PublicProduct) {
  const asked = useAskedVariant();
  const id = product.id;
  const subscribe = useCallback(
    (listener: () => void) => subscribeTo(id, listener),
    [id],
  );
  const saved = useSyncExternalStore(
    subscribe,
    () => choices.get(id),
    () => undefined,
  );
  const start: Choice = saved ?? {
    chosen: firstChoice(product, asked),
    quantity: 1,
    picks: {},
  };
  return {
    ...start,
    variant: variantFor(product, start.chosen),
    set: (patch: Partial<Choice>) => shareChoice(product, patch, start),
  };
}

/**
 * Picks an option's value for every block showing the product; on the
 * product's own page (`ownPage`) the address keeps the combination, for
 * sharing.
 */
export function usePickOption(
  product: PublicProduct,
  choice: Pick<ReturnType<typeof useProductChoice>, "chosen" | "set">,
  ownPage: boolean,
) {
  const router = useRouter();
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (index: number, value: string) => {
    const next = choose(product, choice.chosen, index, value);
    choice.set({ chosen: next });
    const found = variantFor(product, next);
    if (!ownPage || !found || product.variants.length < 2) return;
    const params = new URLSearchParams(search);
    params.set("variant", found.id);
    void router.navigate({
      href: `${pathname}?${params}`,
      replace: true,
      resetScroll: false,
      viewTransition: false,
    });
  };
}

type BuyLink = "addToCart" | "buyNow";
const answering = new Set<(how: BuyLink, from: HTMLElement) => void>();

/**
 * Which of the buy links a link is: `#add-to-cart` or `#buy-now` on this
 * page. A link to another page ending in one is just a link.
 */
function buyLinkOf(target: EventTarget | null) {
  const link =
    target instanceof Element ? target.closest<HTMLAnchorElement>("a") : null;
  if (!link) return null;
  const to = new URL(link.href, window.location.href);
  if (
    to.origin !== window.location.origin ||
    to.pathname !== window.location.pathname
  )
    return null;
  const how =
    to.hash === productBuyLinks.addToCart
      ? "addToCart"
      : to.hash === productBuyLinks.buyNow
        ? "buyNow"
        : null;
  return how ? { link, how: how as BuyLink } : null;
}

function onClick(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0) return;
  // A new tab or window is the browser's, as with any link.
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const found = buyLinkOf(event.target);
  // The page's own product's box answers (any of them: they share what's
  // picked).
  const act = [...answering.values()].at(-1);
  if (!found || !act) return;
  event.preventDefault();
  act(found.how, found.link);
}

/**
 * Makes the page's Add to cart and Buy now links (`{product.addToCart}`,
 * `{product.buyNow}`, PRD 156) act as the buttons of `box`, the page's own
 * product's Buy box or Product details: what's picked goes in, or, with
 * something still to pick, the box comes into view to pick it. Only while
 * `on`: never in the editor, where links stay put, nor for a box showing
 * another product.
 */
export function useBuyLinks(
  on: boolean,
  {
    available,
    put,
    box,
  }: {
    available: boolean;
    put: (how: "add" | "buy", from: HTMLElement) => Promise<void>;
    box: RefObject<HTMLElement | null>;
  },
) {
  const latest = useRef({ available, put });
  latest.current = { available, put };
  useEffect(() => {
    if (!on) return;
    const answer = (how: BuyLink, from: HTMLElement) => {
      if (latest.current.available) {
        void latest.current.put(how === "buyNow" ? "buy" : "add", from);
        return;
      }
      box.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      box.current
        ?.querySelector<HTMLElement>("input, select")
        ?.focus({ preventScroll: true });
    };
    answering.add(answer);
    // Added once: the same listener again changes nothing.
    document.addEventListener("click", onClick);
    return () => {
      answering.delete(answer);
      if (!answering.size) document.removeEventListener("click", onClick);
    };
  }, [on, box]);
}
