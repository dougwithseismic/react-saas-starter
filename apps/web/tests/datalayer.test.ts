/*
 * Unit tests for GTM window.dataLayer plugin, GA4 Enhanced Ecommerce payload
 * mapping, shared event_id generation, and Google Consent Mode v2 (PRD 162A).
 */
import {
  consentModePayload,
  minorToMajor,
  toConversionEvent,
  toDataLayerEvent,
} from "@repo/contracts";
import { describe, expect, it, vi } from "vitest";
import { createClientAnalytics } from "../src/lib/analytics-core";
import {
  type DataLayerWindow,
  dataLayerPlugin,
  pushConsentMode,
  pushDataLayerEvent,
} from "../src/lib/analytics-datalayer";

function fakeWindow(): DataLayerWindow {
  return {
    location: {
      pathname: "/pricing",
      href: "https://starter.withseismic.com/pricing",
    },
  } as unknown as DataLayerWindow;
}

describe("Google Consent Mode v2 payload", () => {
  it("maps analytics & marketing flags cleanly", () => {
    expect(consentModePayload({ analytics: false, marketing: false })).toEqual({
      analytics_storage: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      functionality_storage: "granted",
      security_storage: "granted",
    });
    expect(consentModePayload({ analytics: true, marketing: true })).toEqual({
      analytics_storage: "granted",
      ad_storage: "granted",
      ad_user_data: "granted",
      ad_personalization: "granted",
      functionality_storage: "granted",
      security_storage: "granted",
    });
  });

  it("pushes consent default/update to window.dataLayer or window.gtag", () => {
    const win = fakeWindow();
    pushConsentMode("default", { analytics: false, marketing: false }, win);
    expect(win.dataLayer).toHaveLength(1);
    expect(win.dataLayer?.[0]).toEqual([
      "consent",
      "default",
      consentModePayload({ analytics: false, marketing: false }),
    ]);

    const gtag = vi.fn();
    win.gtag = gtag;
    pushConsentMode("update", { analytics: true, marketing: true }, win);
    expect(gtag).toHaveBeenCalledWith(
      "consent",
      "update",
      consentModePayload({ analytics: true, marketing: true }),
    );
  });
});

describe("toDataLayerEvent and toConversionEvent", () => {
  it("converts minor units to major decimals", () => {
    expect(minorToMajor(2900, "gbp")).toBe(29);
    expect(minorToMajor(1500, "jpy")).toBe(1500);
    expect(minorToMajor(null, "gbp")).toBeUndefined();
  });

  it("maps store, SaaS, booking, event, and soft events cleanly", () => {
    const viewItem = toDataLayerEvent(
      "store.product_viewed",
      { product: "prd_1", variant: "var_1", amount: 2900, currency: "gbp" },
      { eventId: "evt_1" },
    );
    expect(viewItem.resetEcommerce).toBe(true);
    expect(viewItem.payload.event).toBe("view_item");
    expect(viewItem.payload.starter_event).toBe("store.product_viewed");
    expect(viewItem.payload.event_id).toBe("evt_1");
    expect(viewItem.payload.ecommerce).toEqual({
      currency: "GBP",
      value: 29,
      items: [
        { item_id: "prd_1", item_variant: "var_1", price: 29, quantity: 1 },
      ],
    });

    const trial = toDataLayerEvent(
      "billing.subscribed",
      { plan: "pro", amount: 1500, currency: "gbp", trial: true },
      { eventId: "evt_trial" },
    );
    expect(trial.payload.event).toBe("start_trial");
    expect(toConversionEvent("billing.subscribed", { trial: true })).toBe(
      "StartTrial",
    );
    expect(toConversionEvent("billing.subscribed", { trial: false })).toBe(
      "Subscribe",
    );
    expect(toConversionEvent("booking.booked", {})).toBe("Schedule");
    expect(toConversionEvent("form.submitted", {})).toBe("Lead");
    expect(toConversionEvent("event.registered", {})).toBe(
      "CompleteRegistration",
    );
    expect(toConversionEvent("site_searched", {})).toBe("Search");
  });
});

describe("dataLayerPlugin", () => {
  it("pushes ecommerce reset before ecommerce events and skips engagement beats", () => {
    const win = fakeWindow();
    const client = createClientAnalytics([dataLayerPlugin(win)], () => true);

    client.track("engagement", { path: "/pricing" });
    expect(win.dataLayer).toBeUndefined();

    client.track("store.product_viewed", {
      product: "prd_kit",
      amount: 4900,
      currency: "gbp",
    });
    expect(win.dataLayer).toHaveLength(2);
    expect(win.dataLayer?.[0]).toEqual({ ecommerce: null });
    expect(win.dataLayer?.[1]).toMatchObject({
      event: "view_item",
      starter_event: "store.product_viewed",
      ecommerce: { currency: "GBP", value: 49 },
    });

    client.track("site_searched", { q: "stripe", results: 4 });
    expect(win.dataLayer?.[2]).toMatchObject({
      event: "search",
      search_term: "stripe",
      results: 4,
    });
  });

  it("suppresses pushes when paused or tracking is disallowed", () => {
    const win = fakeWindow();
    const client = createClientAnalytics([dataLayerPlugin(win)], () => true);
    client.pause(true);
    client.track("page_viewed", { path: "/" });
    expect(win.dataLayer).toBeUndefined();

    expect(
      pushDataLayerEvent(
        "store.purchased",
        { order: "ord_1", amount: 2900, currency: "gbp" },
        { allowed: false, win },
      ),
    ).toBeNull();
    expect(win.dataLayer).toBeUndefined();
  });
});
