/*
 * A "Bought a product" paywall's Buy (PRD 94, part C): it remembers the
 * page for the way back and the paywall for its results, in this tab.
 * Checkout reads the paywall as often as it starts; the order's page takes
 * the lot, once.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  paywallSale,
  rememberPaywallReturn,
  takePaywallReturn,
} from "../src/features/store/cart/paywall-return";

const back = { path: "/guide", title: "The guide" };
const sale = {
  paywall: "pw_1",
  path: "/guide",
  device: "desktop" as const,
  source: "search",
  products: ["prod_a"],
};

beforeEach(() => sessionStorage.clear());

describe("a paywall's sale, remembered for checkout", () => {
  it("is read as often as checkout starts, and taken with the way back", () => {
    rememberPaywallReturn(back, sale);
    expect(paywallSale()).toEqual(sale);
    expect(paywallSale()).toEqual(sale);
    expect(takePaywallReturn()).toEqual(back);
    expect(paywallSale()).toBeNull();
    expect(takePaywallReturn()).toBeNull();
  });

  it("adds a second product bought on the same paywall", () => {
    rememberPaywallReturn(back, sale);
    rememberPaywallReturn(back, { ...sale, products: ["prod_b"] });
    rememberPaywallReturn(back, { ...sale, products: ["prod_a"] });
    expect(paywallSale()?.products).toEqual(["prod_a", "prod_b"]);
    // Another paywall starts again.
    rememberPaywallReturn(back, {
      ...sale,
      paywall: "pw_2",
      products: ["prod_c"],
    });
    expect(paywallSale()).toMatchObject({
      paywall: "pw_2",
      products: ["prod_c"],
    });
  });

  it("is nothing when what's kept can't be read or isn't ours", () => {
    rememberPaywallReturn(back);
    expect(paywallSale()).toBeNull();
    expect(takePaywallReturn()).toEqual(back);
    sessionStorage.setItem(
      "paywall-return",
      JSON.stringify({ ...back, sale: { path: "//elsewhere", products: [] } }),
    );
    expect(paywallSale()).toBeNull();
    sessionStorage.setItem(
      "paywall-return",
      JSON.stringify({ path: "https://elsewhere.example", title: "x", sale }),
    );
    expect(paywallSale()).toBeNull();
    expect(takePaywallReturn()).toBeNull();
    sessionStorage.setItem("paywall-return", "{not json");
    expect(paywallSale()).toBeNull();
  });
});
