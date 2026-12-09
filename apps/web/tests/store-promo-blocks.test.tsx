/*
 * The store's overlay blocks (PRD 95, part C): Free delivery says the
 * offer, then what's left with a bar, from the visitor's free delivery and
 * their cart, and nothing where no rate ships free; in the editors it shows
 * the store's own amount or says what's missing. Discount code shows the
 * code the server added, copies it and says its terms; in the editors it
 * looks the code up in Store → Discounts and says when it doesn't work.
 */
import { Editor, Frame } from "@craftjs/core";
import type { Discount, PageContent, PublicDiscount } from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SiteContext } from "../src/features/site/kit/editable";
import { visitorOptions } from "../src/features/site/overlays/facts";
import { resolver } from "../src/features/site/resolver";
import { cartKey } from "../src/features/store/cart/queries";
import {
  adminDiscountsOptions,
  storeOverviewOptions,
} from "../src/features/store/queries";

window.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;
window.matchMedia ??= ((query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList) as typeof window.matchMedia;

const node = (name: string, props: Record<string, unknown>) => ({
  type: { resolvedName: name },
  isCanvas: false,
  props,
  displayName: name,
  custom: {},
  hidden: false,
  nodes: [],
  linkedNodes: {},
  parent: "ROOT",
});

function draw(
  name: string,
  props: Record<string, unknown>,
  {
    editing = false,
    seed = () => {},
  }: { editing?: boolean; seed?: (client: QueryClient) => void } = {},
) {
  const content = {
    ROOT: {
      ...node("Stack", {}),
      isCanvas: true,
      nodes: ["block"],
      parent: null,
    },
    block: node(name, props),
  } as unknown as PageContent;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  seed(client);
  return render(
    <QueryClientProvider client={client}>
      <SiteContext.Provider value={{ nav: "light", part: true, overlay: true }}>
        <Editor resolver={resolver} enabled={editing}>
          <Frame data={JSON.stringify(content)} />
        </Editor>
      </SiteContext.Provider>
    </QueryClientProvider>,
  );
}

const visitor =
  (freeDelivery: { amount: number; currency: string } | null) =>
  (client: QueryClient) =>
    client.setQueryData(visitorOptions.queryKey, {
      country: null,
      countryHeader: false,
      signedIn: false,
      plan: null,
      trial: false,
      ordered: false,
      freeDelivery,
    } as never);

beforeEach(() => {
  // Nothing goes to the network: what a block needs is in the cache.
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise(() => {})),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("Free delivery", () => {
  it("offers the amount where they are, before anything's in the cart", () => {
    const { container } = draw(
      "FreeDelivery",
      {},
      { seed: visitor({ amount: 5000, currency: "GBP" }) },
    );
    expect(container.textContent).toContain(
      "Free delivery on orders over £50.00",
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("says what's left of their cart, with a bar", () => {
    window.localStorage.setItem("store-cart-count", "2");
    const { container } = draw(
      "FreeDelivery",
      {},
      {
        seed: (client) => {
          visitor({ amount: 5000, currency: "GBP" })(client);
          client.setQueryData(cartKey, {
            count: 2,
            subtotal: 3500,
            currency: "GBP",
          } as never);
        },
      },
    );
    expect(container.textContent).toContain(
      "You're £15.00 away from free delivery",
    );
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
      "70",
    );
  });

  it("shows nothing where no rate ships free, or with nothing to say", () => {
    expect(
      draw("FreeDelivery", {}, { seed: visitor(null) }).container.querySelector(
        ".site-free-delivery",
      ),
    ).toBeNull();
    expect(
      draw(
        "FreeDelivery",
        { offer: "" },
        { seed: visitor({ amount: 5000, currency: "GBP" }) },
      ).container.querySelector(".site-free-delivery"),
    ).toBeNull();
  });

  it("in the editors, shows the store's amount, or says where to set one", () => {
    const zone = (country: string, freeOver: number | null) => ({
      name: country,
      countries: [country],
      rates: [{ name: "Standard", amount: 495, freeOver }],
    });
    const store =
      (...zones: ReturnType<typeof zone>[]) =>
      (client: QueryClient) =>
        client.setQueryData(storeOverviewOptions.queryKey, {
          settings: { currency: "GBP", shippingZones: zones },
        } as never);
    expect(
      draw(
        "FreeDelivery",
        {},
        { editing: true, seed: store(zone("GB", 4000), zone("FR", 6000)) },
      ).container.textContent,
    ).toContain("Free delivery on orders over £60.00");
    // Not everywhere: the lowest a zone has, as a visitor there sees it.
    expect(
      draw(
        "FreeDelivery",
        {},
        {
          editing: true,
          seed: store(zone("GB", 4000), zone("FR", 3000), zone("US", null)),
        },
      ).container.textContent,
    ).toContain("Free delivery on orders over £30.00");
    expect(
      draw("FreeDelivery", {}, { editing: true, seed: store(zone("GB", null)) })
        .container.textContent,
    ).toContain(
      "Set a free-over amount on a rate in Store → Settings → Checkout",
    );
    // The gallery's sample, never the store's.
    expect(
      draw("FreeDelivery", { sample: { amount: 5000, currency: "GBP" } })
        .container.textContent,
    ).toContain("Free delivery on orders over £50.00");
  });
});

const sold: PublicDiscount = {
  code: "WELCOME15",
  kind: "percent",
  value: 15,
  currency: "GBP",
  minimum: 3000,
  expiresAt: null,
};

describe("Discount code", () => {
  it("shows the code the server added, copies it and says its terms", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const { container } = draw("DiscountCode", {
      code: "WELCOME15",
      copyLabel: "Copy code",
      discount: sold,
    });
    expect(container.querySelector("code")?.textContent).toBe("WELCOME15");
    expect(container.textContent).toContain("15% off orders over £30.00");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    });
    expect(writeText).toHaveBeenCalledWith("WELCOME15");
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("WELCOME15 copied");
  });

  it("shows nothing on the site without a code that works", () => {
    expect(
      draw("DiscountCode", { code: "WELCOME15" }).container.querySelector(
        ".site-discount-code",
      ),
    ).toBeNull();
  });

  it("in the editors, looks the code up and says when it doesn't work", () => {
    const discount = (more: Partial<Discount>): Discount => ({
      id: "d1",
      code: "WELCOME15",
      kind: "percent",
      value: 15,
      currency: null,
      minimum: null,
      maxRedemptions: null,
      expiresAt: null,
      active: true,
      used: 0,
      event: null,
      tiers: [],
      createdAt: "2026-12-01T00:00:00.000Z",
      ...more,
    });
    const list =
      (discounts: Discount[], promotionCodes = true) =>
      (client: QueryClient) =>
        client.setQueryData(adminDiscountsOptions.queryKey, {
          discounts,
          promotionCodes,
          enabled: true,
        } as never);
    const on = draw(
      "DiscountCode",
      { code: "WELCOME15" },
      { editing: true, seed: list([discount({})]) },
    ).container.textContent;
    expect(on).toContain("WELCOME15");
    expect(on).toContain("15% off");
    expect(on).not.toContain("visitors don't see");
    expect(
      draw(
        "DiscountCode",
        { code: "WELCOME15" },
        { editing: true, seed: list([discount({ active: false })]) },
      ).container.textContent,
    ).toContain(
      "This code is switched off in Store → Discounts, so visitors don't see this overlay.",
    );
    expect(
      draw(
        "DiscountCode",
        { code: "WELCOME15" },
        { editing: true, seed: list([discount({})], false) },
      ).container.textContent,
    ).toContain("Discount codes are off in Store → Settings → Checkout");
    expect(
      draw(
        "DiscountCode",
        { code: "WELCOME15" },
        {
          editing: true,
          seed: list([discount({ maxRedemptions: 3, used: 3 })]),
        },
      ).container.textContent,
    ).toContain("This code has been used as many times as it can be");
    // An amount made before the store's currency changed: the cart refuses it.
    expect(
      draw(
        "DiscountCode",
        { code: "WELCOME15" },
        {
          editing: true,
          seed: (client) => {
            list([discount({ kind: "amount", value: 500, currency: "USD" })])(
              client,
            );
            client.setQueryData(storeOverviewOptions.queryKey, {
              settings: { currency: "GBP", shippingZones: [] },
            } as never);
          },
        },
      ).container.textContent,
    ).toContain("This code is in another currency than the store's");
    expect(
      draw(
        "DiscountCode",
        { code: "GONE" },
        { editing: true, seed: list([discount({})]) },
      ).container.textContent,
    ).toContain("There's no code called GONE");
    expect(
      draw("DiscountCode", { code: "" }, { editing: true }).container
        .textContent,
    ).toContain("Choose a code from Store → Discounts");
  });
});
